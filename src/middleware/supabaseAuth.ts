import type { NextFunction, Request, Response } from 'express';
import { createClient } from '@supabase/supabase-js';
import { config } from '../config.js';

export const ACCESS_COOKIE = 'sb_access_token';
export const REFRESH_COOKIE = 'sb_refresh_token';

export interface SupabaseAuthUser {
  id: string;
  email: string;
}

declare global {
  namespace Express {
    interface Request {
      supabaseUser?: SupabaseAuthUser;
    }
  }
}

export function isSupabaseConfigured(): boolean {
  return Boolean(config.supabaseUrl && config.supabasePublishableKey);
}

export function createSupabaseAuthClient() {
  return createClient(config.supabaseUrl, config.supabasePublishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isSecureRequest(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return config.isProduction || req.secure || proto === 'https';
}

export function setAuthCookies(
  req: Request,
  res: Response,
  accessToken: string,
  refreshToken: string,
  expiresInSec = 3600,
): void {
  const secure = isSecureRequest(req);
  res.cookie(ACCESS_COOKIE, accessToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: Math.max(60, expiresInSec) * 1000,
  });
  res.cookie(REFRESH_COOKIE, refreshToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
  });
}

export function clearAuthCookies(req: Request, res: Response): void {
  const secure = isSecureRequest(req);
  const opts = { httpOnly: true, sameSite: 'lax' as const, secure, path: '/' };
  res.clearCookie(ACCESS_COOKIE, opts);
  res.clearCookie(REFRESH_COOKIE, opts);
}

/**
 * Verifies the user's Supabase session from HttpOnly cookies.
 * Automatically refreshes expired access tokens using the refresh cookie when possible.
 */
export async function resolveSupabaseUser(
  req: Request,
  res: Response,
): Promise<SupabaseAuthUser | null> {
  if (!isSupabaseConfigured()) return null;

  const cookies = parseCookies(req);
  const accessToken = cookies[ACCESS_COOKIE];
  const refreshToken = cookies[REFRESH_COOKIE];

  if (!accessToken && !refreshToken) return null;

  const supabase = createSupabaseAuthClient();

  if (accessToken) {
    const { data, error } = await supabase.auth.getUser(accessToken);
    if (!error && data.user) {
      return {
        id: data.user.id,
        email: data.user.email || '',
      };
    }
  }

  if (refreshToken) {
    const { data, error } = await supabase.auth.refreshSession({ refresh_token: refreshToken });
    if (!error && data.session && data.user) {
      setAuthCookies(
        req,
        res,
        data.session.access_token,
        data.session.refresh_token,
        data.session.expires_in,
      );
      return {
        id: data.user.id,
        email: data.user.email || '',
      };
    }
    clearAuthCookies(req, res);
  }

  return null;
}

/**
 * Protects dashboard pages ('redirect' -> /login) and BFF APIs ('json' -> 401).
 * Fails closed if Supabase is not configured.
 */
export function requireSupabaseAuth(mode: 'redirect' | 'json') {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!isSupabaseConfigured()) {
        if (mode === 'json') {
          res.status(503).json({
            error: 'AuthNotConfigured',
            message: 'Supabase authentication is not configured on the server.',
          });
        } else {
          res.redirect(302, '/login?error=unconfigured');
        }
        return;
      }

      const user = await resolveSupabaseUser(req, res);
      if (!user) {
        if (mode === 'json') {
          res.status(401).json({
            error: 'Unauthorized',
            message: 'Please sign in to access the dashboard.',
          });
        } else {
          res.redirect(302, '/login');
        }
        return;
      }

      req.supabaseUser = user;
      next();
    } catch {
      if (mode === 'json') {
        res.status(401).json({ error: 'Unauthorized', message: 'Session verification failed.' });
      } else {
        res.redirect(302, '/login');
      }
    }
  };
}
