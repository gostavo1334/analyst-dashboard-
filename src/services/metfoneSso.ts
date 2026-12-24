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

interface TokenEndpointResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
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
    mode: hasPassword && hasRefresh ? 'refresh_token+password' : hasPassword ? 'password' : hasRefresh ? 'refresh_token' : 'manual',
    lastRenewedAt,
    lastRenewalGrant,
    lastError: lastRenewalError,
  };
}

async function callKeycloakTokenEndpoint(params: Record<string, string>): Promise<{
  ok: boolean;
  status: number;
  data: TokenEndpointResponse;
}> {
  const body = new URLSearchParams({
    client_id: config.metfoneSsoClientId,
    ...params,
  });
  if (config.metfoneSsoClientSecret) {
    body.set('client_secret', config.metfoneSsoClientSecret);
  }

  const res = await fetch(config.metfoneSsoUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    },
    body: body.toString(),
  });

  const text = await res.text().catch(() => '');
  let data: TokenEndpointResponse = {};
  try {
    data = JSON.parse(text) as TokenEndpointResponse;
  } catch {
    data = { error: 'InvalidResponse', error_description: text.slice(0, 200) };
  }
  return { ok: res.ok && Boolean(data.access_token), status: res.status, data };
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

  // 1. Try refresh_token first (stored encrypted refresh token, or METFONE_REFRESH_TOKEN env var)
  const refreshToken = readStoredRefreshToken() || config.metfoneRefreshToken;
  if (refreshToken) {
    const res = await callKeycloakTokenEndpoint({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });
    if (res.ok && res.data.access_token) {
      if (res.data.refresh_token) {
        saveStoredRefreshToken(res.data.refresh_token);
      }
      lastRenewedAt = new Date().toISOString();
      lastRenewalGrant = 'refresh_token';
      lastRenewalError = null;
      const saved = saveNewAccessToken(res.data.access_token, bearerTokenId);
      console.log(`[sso] Renewed Metfone Bearer token via refresh_token (${saved.id}).`);
      return saved;
    }
    errors.push(
      `refresh_token (${res.status}): ${res.data.error_description || res.data.error || 'failed'}`,
    );
    clearStoredRefreshToken();
  }

  // 2. Fall back to password grant using METFONE_USERNAME + METFONE_PASSWORD
  if (config.metfoneUsername && config.metfonePassword) {
    const res = await callKeycloakTokenEndpoint({
      grant_type: 'password',
      username: config.metfoneUsername,
      password: config.metfonePassword,
    });

    if (res.ok && res.data.access_token) {
      if (res.data.refresh_token) {
        saveStoredRefreshToken(res.data.refresh_token);
      }
      lastRenewedAt = new Date().toISOString();
      lastRenewalGrant = 'password';
      lastRenewalError = null;
      const saved = saveNewAccessToken(res.data.access_token, bearerTokenId);
      console.log(`[sso] Renewed Metfone Bearer token via password grant (${saved.id}).`);
      return saved;
    }
    errors.push(
      `password (${res.status}): ${res.data.error_description || res.data.error || 'failed'}`,
    );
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
 * Returns a valid Bearer token, automatically renewing it via Metfone Keycloak SSO
 * if it is missing, expired, expiring within 10 minutes, or `forceRefresh` is true.
 */
export async function ensureActiveBearerToken(
  bearerTokenId?: string,
  opts: { forceRefresh?: boolean } = {},
): Promise<{ id: string; name: string; upstreamUrl: string; token: string }> {
  if (!opts.forceRefresh) {
    const existing = tokenStore.resolveSecret(bearerTokenId);
    if (existing && (!isSsoAutoRenewConfigured() || !isTokenExpiringSoon(existing.id))) {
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
