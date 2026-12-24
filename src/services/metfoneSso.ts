import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { tokenStore } from '../store/tokenStore.js';
import { decryptSecret, encryptSecret } from '../utils/crypto.js';
import type { EncryptedBlob } from '../types.js';

const REFRESH_FILE = path.join(config.authDir, 'sso-refresh.json');
const EXPIRY_BUFFER_MS = 10 * 60 * 1000; // renew 10 minutes before 24h expiry

interface StoredRefreshRecord {
  encryptedRefreshToken: EncryptedBlob;
  updatedAt: string;
}

interface VtpTokenResponse {
  accessToken?: string;
  refreshToken?: string;
  access_token?: string;
  refresh_token?: string;
  message?: string;
  reason?: string;
  error?: string;
}

let inflightRenewal: Promise<{ id: string; name: string; upstreamUrl: string; token: string }> | null = null;
let lastRenewedAt: string | null = null;
let lastRenewalError: string | null = null;
let lastRenewalGrant: 'refresh_token' | 'password' | null = null;

function readStoredRefreshToken(): string | null {
  try {
    if (!fs.existsSync(REFRESH_FILE)) return null;
    const raw = JSON.parse(fs.readFileSync(REFRESH_FILE, 'utf8')) as StoredRefreshRecord;
    if (!raw?.encryptedRefreshToken) return null;
    return decryptSecret(raw.encryptedRefreshToken);
  } catch {
    return null;
  }
}

function saveStoredRefreshToken(refreshToken: string): void {
  fs.mkdirSync(config.authDir, { recursive: true });
  const record: StoredRefreshRecord = {
    encryptedRefreshToken: encryptSecret(refreshToken),
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(REFRESH_FILE, JSON.stringify(record, null, 2), { mode: 0o600 });
}

function clearStoredRefreshToken(): void {
  try {
    if (fs.existsSync(REFRESH_FILE)) fs.unlinkSync(REFRESH_FILE);
  } catch {
    // ignore
  }
}

function hasTenantClaim(jwt: string): boolean {
  const parts = jwt.split('.');
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as Record<string, unknown>;
    return Boolean(payload['cth-tenant-code']);
  } catch {
    return false;
  }
}

export function isSsoAutoRenewConfigured(): boolean {
  return Boolean(
    (config.metfoneUsername && config.metfonePassword) ||
      config.metfoneRefreshToken ||
      readStoredRefreshToken(),
  );
}

export function getSsoStatus() {
  const hasPassword = Boolean(config.metfoneUsername && config.metfonePassword);
  const hasRefresh = Boolean(config.metfoneRefreshToken || readStoredRefreshToken());
  return {
    configured: hasPassword || hasRefresh,
    mode:
      hasPassword && hasRefresh
        ? 'refresh_token+password'
        : hasPassword
          ? 'password'
          : hasRefresh
            ? 'refresh_token'
            : 'manual',
    lastRenewedAt,
    lastRenewalGrant,
    lastError: lastRenewalError,
  };
}

async function callVtpTokensEndpoint(
  method: 'POST' | 'PUT',
  payload: Record<string, string>,
): Promise<{
  ok: boolean;
  status: number;
  accessToken?: string;
  refreshToken?: string;
  errorMessage?: string;
}> {
  const res = await fetch(config.metfoneSsoUrl, {
    method,
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/plain, */*',
      'accept-language': 'en-US',
      'bms-domain-type': 'GLO_EXP',
      origin: 'https://mfenoc.metfone.com.kh',
      referer: 'https://mfenoc.metfone.com.kh/',
      'x-client-id': config.metfoneSsoClientId,
    },
    body: JSON.stringify({
      ...payload,
      tenantCode: config.metfoneTenantCode,
    }),
  });

  const text = await res.text().catch(() => '');
  let data: VtpTokenResponse = {};
  try {
    data = JSON.parse(text) as VtpTokenResponse;
  } catch {
    data = { message: text.slice(0, 200) };
  }

  const accessToken = data.accessToken || data.access_token;
  const refreshToken = data.refreshToken || data.refresh_token;
  return {
    ok: res.ok && Boolean(accessToken),
    status: res.status,
    accessToken,
    refreshToken,
    errorMessage: data.reason || data.message || data.error || `HTTP ${res.status}`,
  };
}

function saveNewAccessToken(
  accessToken: string,
  bearerTokenId?: string,
): { id: string; name: string; upstreamUrl: string; token: string } {
  const existing = tokenStore.list();
  const target =
    (bearerTokenId ? existing.find((t) => t.id === bearerTokenId) : null) ||
    existing.find((t) => t.isDefault) ||
    existing[0];

  if (target) {
    tokenStore.rotate(target.id, {
      token: accessToken,
      upstreamUrl: target.upstreamUrl || config.upstreamExportUrl,
      isDefault: true,
    });
    const resolved = tokenStore.resolveSecret(target.id);
    if (resolved) return resolved;
  }

  const created = tokenStore.create({
    name: 'Metfone Express TMS (SSO Auto-Renew)',
    upstreamUrl: config.upstreamExportUrl,
    token: accessToken,
    isDefault: true,
  });
  const resolved = tokenStore.resolveSecret(created.record.id);
  if (!resolved) {
    throw new Error('Failed to resolve newly renewed Bearer token.');
  }
  return resolved;
}

async function performRenewal(bearerTokenId?: string): Promise<{
  id: string;
  name: string;
  upstreamUrl: string;
  token: string;
}> {
  const errors: string[] = [];

  // 1. Try PUT /vtp-user/api/v1/tokens with stored refreshToken
  const refreshToken = readStoredRefreshToken() || config.metfoneRefreshToken;
  if (refreshToken) {
    const res = await callVtpTokensEndpoint('PUT', { refreshToken });
    if (res.ok && res.accessToken && hasTenantClaim(res.accessToken)) {
      if (res.refreshToken) saveStoredRefreshToken(res.refreshToken);
      lastRenewedAt = new Date().toISOString();
      lastRenewalGrant = 'refresh_token';
      lastRenewalError = null;
      const saved = saveNewAccessToken(res.accessToken, bearerTokenId);
      console.log(`[sso] Renewed Metfone Bearer token via refreshToken (${saved.id}).`);
      return saved;
    }
    errors.push(`refreshToken (${res.status}): ${res.errorMessage || 'missing tenant claim'}`);
    clearStoredRefreshToken();
  }

  // 2. Fall back to POST /vtp-user/api/v1/tokens with username + password + tenantCode
  if (config.metfoneUsername && config.metfonePassword) {
    const res = await callVtpTokensEndpoint('POST', {
      username: config.metfoneUsername,
      password: config.metfonePassword,
    });
    if (res.ok && res.accessToken && hasTenantClaim(res.accessToken)) {
      if (res.refreshToken) saveStoredRefreshToken(res.refreshToken);
      lastRenewedAt = new Date().toISOString();
      lastRenewalGrant = 'password';
      lastRenewalError = null;
      const saved = saveNewAccessToken(res.accessToken, bearerTokenId);
      console.log(`[sso] Renewed Metfone Bearer token via NOC login (${saved.id}).`);
      return saved;
    }
    errors.push(`login (${res.status}): ${res.errorMessage || 'missing tenant claim'}`);
  }

  const message =
    errors.length > 0
      ? `Metfone SSO auto-renewal failed: ${errors.join(' | ')}`
      : 'No active (unexpired) Bearer token found and Metfone SSO auto-renewal is not configured.';
  lastRenewalError = message;
  throw new Error(message);
}

function isTokenExpiringSoon(bearerTokenId?: string): boolean {
  const list = tokenStore.list();
  const target =
    (bearerTokenId ? list.find((t) => t.id === bearerTokenId) : null) ||
    list.find((t) => t.isDefault) ||
    list[0];
  if (!target?.expiresAt) return false;
  return new Date(target.expiresAt).getTime() - Date.now() <= EXPIRY_BUFFER_MS;
}

/**
 * Returns a valid Bearer token (with cth-tenant-code claim), automatically renewing via
 * Metfone Express /vtp-user/api/v1/tokens if missing, expired, missing tenant claim,
 * expiring within 10 minutes, or `forceRefresh` is true.
 */
export async function ensureActiveBearerToken(
  bearerTokenId?: string,
  opts: { forceRefresh?: boolean } = {},
): Promise<{ id: string; name: string; upstreamUrl: string; token: string }> {
  if (!opts.forceRefresh) {
    const existing = tokenStore.resolveSecret(bearerTokenId);
    if (
      existing &&
      hasTenantClaim(existing.token) &&
      (!isSsoAutoRenewConfigured() || !isTokenExpiringSoon(existing.id))
    ) {
      return existing;
    }
  }

  if (!isSsoAutoRenewConfigured()) {
    const existing = tokenStore.resolveSecret(bearerTokenId);
    if (existing && !opts.forceRefresh) return existing;
    throw new Error(
      'No active (unexpired) Bearer token found. Store or rotate one via /api/admin/bearer-tokens, or configure METFONE_USERNAME & METFONE_PASSWORD for automatic renewal.',
    );
  }

  if (!inflightRenewal) {
    inflightRenewal = performRenewal(bearerTokenId).finally(() => {
      inflightRenewal = null;
    });
  }
  return inflightRenewal;
}
