import { Router, type Request } from 'express';
import {
  clearAuthCookies,
  createSupabaseAuthClient,
  isSupabaseConfigured,
  resolveSupabaseUser,
  setAuthCookies,
} from '../middleware/supabaseAuth.js';

export const supabaseAuthRouter = Router();

const MAX_FAILED_ATTEMPTS = 5;
const BLOCK_DURATION_MS = 30 * 60 * 1000; // 30 minutes
const ATTEMPT_WINDOW_MS = 30 * 60 * 1000; // reset stale failure count after 30 minutes of inactivity

interface AttemptRecord {
  count: number;
  lastAttemptAt: number;
  blockedUntil: number;
}

const attemptsByKey = new Map<string, AttemptRecord>();

// Periodic cleanup of expired rate-limit entries
setInterval(() => {
  const now = Date.now();
  for (const [key, rec] of attemptsByKey.entries()) {
    const expiredBlock = rec.blockedUntil > 0 && rec.blockedUntil <= now;
    const staleAttempts = rec.blockedUntil === 0 && now - rec.lastAttemptAt > ATTEMPT_WINDOW_MS;
    if (expiredBlock || staleAttempts) {
      attemptsByKey.delete(key);
    }
  }
}, 5 * 60 * 1000).unref();

function getClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function getRateLimitKeys(req: Request, email: string): string[] {
  const keys = [`ip:${getClientIp(req)}`];
  const normEmail = email.trim().toLowerCase();
  if (normEmail) keys.push(`email:${normEmail}`);
  return keys;
}

function getActiveBlockRemainingMs(keys: string[], now: number): number {
  let maxRemaining = 0;
  for (const key of keys) {
    const rec = attemptsByKey.get(key);
    if (!rec) continue;
    if (rec.blockedUntil > now) {
      maxRemaining = Math.max(maxRemaining, rec.blockedUntil - now);
    } else if (rec.blockedUntil > 0 && rec.blockedUntil <= now) {
      attemptsByKey.delete(key);
    } else if (now - rec.lastAttemptAt > ATTEMPT_WINDOW_MS) {
      attemptsByKey.delete(key);
    }
  }
  return maxRemaining;
}

function recordFailedAttempt(keys: string[], now: number): { blocked: boolean; remainingAttempts: number } {
  let maxCount = 0;
  let blocked = false;
  for (const key of keys) {
    const prev = attemptsByKey.get(key);
    const isFresh = prev && prev.blockedUntil === 0 && now - prev.lastAttemptAt <= ATTEMPT_WINDOW_MS;
    const count = isFresh ? prev.count + 1 : 1;
    const blockedUntil = count >= MAX_FAILED_ATTEMPTS ? now + BLOCK_DURATION_MS : 0;
    attemptsByKey.set(key, { count, lastAttemptAt: now, blockedUntil });
    if (count > maxCount) maxCount = count;
    if (blockedUntil > 0) blocked = true;
  }
  return {
    blocked,
    remainingAttempts: Math.max(0, MAX_FAILED_ATTEMPTS - maxCount),
  };
}

function clearFailedAttempts(keys: string[]): void {
  for (const key of keys) {
    attemptsByKey.delete(key);
  }
}

function formatRemaining(ms: number): string {
  const totalSec = Math.max(1, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins > 0 && secs > 0) return `${mins}m ${secs}s`;
  if (mins > 0) return `${mins}m`;
  return `${secs}s`;
}

supabaseAuthRouter.post('/login', async (req, res) => {
  if (!isSupabaseConfigured()) {
    res.status(503).json({
      error: 'AuthNotConfigured',
      message: 'Supabase Auth is not configured. Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY.',
    });
    return;
  }

  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    res.status(400).json({ error: 'BadRequest', message: 'Email and password are required.' });
    return;
  }

  const now = Date.now();
  const keys = getRateLimitKeys(req, email);
  const blockedRemainingMs = getActiveBlockRemainingMs(keys, now);
  if (blockedRemainingMs > 0) {
    const retryAfterSeconds = Math.ceil(blockedRemainingMs / 1000);
    res.setHeader('Retry-After', String(retryAfterSeconds));
    res.status(429).json({
      error: 'TooManyRequests',
      retryAfterSeconds,
      message: `Too many failed login attempts. Account/IP is blocked for ${formatRemaining(blockedRemainingMs)}.`,
    });
    return;
  }

  try {
    const supabase = createSupabaseAuthClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });

    if (error || !data.session || !data.user) {
      const { blocked, remainingAttempts } = recordFailedAttempt(keys, Date.now());
      if (blocked) {
        const retryAfterSeconds = Math.ceil(BLOCK_DURATION_MS / 1000);
        res.setHeader('Retry-After', String(retryAfterSeconds));
        res.status(429).json({
          error: 'TooManyRequests',
          retryAfterSeconds,
          message: `Too many failed login attempts (${MAX_FAILED_ATTEMPTS}/${MAX_FAILED_ATTEMPTS}). Blocked for 30 minutes.`,
        });
        return;
      }

      res.status(401).json({
        error: 'InvalidCredentials',
        remainingAttempts,
        message: `${error?.message || 'Invalid email or password.'} (${remainingAttempts} ${remainingAttempts === 1 ? 'attempt' : 'attempts'} remaining before 30-minute block)`,
      });
      return;
    }

    clearFailedAttempts(keys);

    setAuthCookies(
      req,
      res,
      data.session.access_token,
      data.session.refresh_token,
      data.session.expires_in,
    );

    res.json({
      ok: true,
      user: {
        id: data.user.id,
        email: data.user.email || '',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Login failed.';
    res.status(500).json({ error: 'AuthError', message });
  }
});

supabaseAuthRouter.post('/logout', (req, res) => {
  clearAuthCookies(req, res);
  res.json({ ok: true });
});

supabaseAuthRouter.get('/me', async (req, res) => {
  const user = await resolveSupabaseUser(req, res);
  if (!user) {
    res.status(401).json({ authenticated: false });
    return;
  }
  res.json({ authenticated: true, user });
});
