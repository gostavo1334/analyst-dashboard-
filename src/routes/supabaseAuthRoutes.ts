import { Router } from 'express';
import {
  clearAuthCookies,
  createSupabaseAuthClient,
  isSupabaseConfigured,
  resolveSupabaseUser,
  setAuthCookies,
} from '../middleware/supabaseAuth.js';

export const supabaseAuthRouter = Router();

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

  try {
    const supabase = createSupabaseAuthClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });

    if (error || !data.session || !data.user) {
      res.status(401).json({
        error: 'InvalidCredentials',
        message: error?.message || 'Invalid email or password.',
      });
      return;
    }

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
