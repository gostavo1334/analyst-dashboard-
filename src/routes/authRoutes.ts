import { Router } from 'express';
import { requireAdmin } from '../middleware/adminAuth.js';
import { tokenStore } from '../store/tokenStore.js';
import { apiKeyStore } from '../store/apiKeyStore.js';
import type { ApiKeyScope } from '../types.js';

export const authRouter = Router();

authRouter.use(requireAdmin);

/* ---------- Bearer Token Store (Upstream System Tokens) ---------- */

authRouter.get('/bearer-tokens', (_req, res) => {
  res.json({ tokens: tokenStore.list() });
});

authRouter.post('/bearer-tokens', (req, res) => {
  const { name, upstreamUrl, token, isDefault, expiresAt } = req.body ?? {};
  if (!name || typeof name !== 'string') {
    res.status(400).json({ error: 'BadRequest', message: '`name` is required.' });
    return;
  }

  const result = tokenStore.create({
    name,
    upstreamUrl,
    token,
    isDefault,
    expiresAt,
  });

  res.status(201).json({
    message: 'Bearer token encrypted and stored.',
    bearerToken: result.record,
    ...(result.generatedToken
      ? {
          generatedToken: result.generatedToken,
          warning: 'Save this generated token now — it will not be shown again.',
        }
      : {}),
  });
});

authRouter.put('/bearer-tokens/:id', (req, res) => {
  const { token, upstreamUrl, expiresAt, isDefault } = req.body ?? {};
  const result = tokenStore.rotate(req.params.id, { token, upstreamUrl, expiresAt, isDefault });
  if (!result) {
    res.status(404).json({ error: 'NotFound', message: 'Bearer token not found.' });
    return;
  }
  res.json({
    message: 'Bearer token updated.',
    bearerToken: result.record,
    ...(result.generatedToken ? { generatedToken: result.generatedToken } : {}),
  });
});

authRouter.delete('/bearer-tokens/:id', (req, res) => {
  const ok = tokenStore.remove(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'NotFound', message: 'Bearer token not found.' });
    return;
  }
  res.json({ message: 'Bearer token deleted.' });
});

/* ---------- API Key Management (Clients / Dashboard Access) ---------- */

authRouter.get('/api-keys', (_req, res) => {
  res.json({ apiKeys: apiKeyStore.list() });
});

authRouter.post('/api-keys', (req, res) => {
  const { name, scopes, bearerTokenId, expiresAt } = req.body ?? {};
  if (!name || typeof name !== 'string') {
    res.status(400).json({ error: 'BadRequest', message: '`name` is required.' });
    return;
  }

  const validScopes: ApiKeyScope[] = ['read:dashboard', 'export:today', 'sync:today'];
  const parsedScopes = Array.isArray(scopes)
    ? scopes.filter((s): s is ApiKeyScope => validScopes.includes(s))
    : undefined;

  const result = apiKeyStore.create({
    name,
    scopes: parsedScopes,
    bearerTokenId,
    expiresAt,
  });

  res.status(201).json({
    message: 'API key created. Store it safely — the raw key is only shown once.',
    apiKey: result.apiKey,
    record: result.record,
  });
});

authRouter.post('/api-keys/:id/revoke', (req, res) => {
  const ok = apiKeyStore.revoke(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'NotFound', message: 'API key not found.' });
    return;
  }
  res.json({ message: 'API key revoked.' });
});

authRouter.delete('/api-keys/:id', (req, res) => {
  const ok = apiKeyStore.remove(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'NotFound', message: 'API key not found.' });
    return;
  }
  res.json({ message: 'API key deleted.' });
});
