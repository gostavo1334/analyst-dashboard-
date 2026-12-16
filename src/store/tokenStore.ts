import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import type { BearerTokenPublic, BearerTokenRecord } from '../types.js';
import {
  decryptSecret,
  encryptSecret,
  generateBearerToken,
  maskToken,
  newId,
} from '../utils/crypto.js';

const TOKENS_FILE = path.join(config.authDir, 'bearer-tokens.json');

function ensureFile(): void {
  fs.mkdirSync(config.authDir, { recursive: true });
  if (!fs.existsSync(TOKENS_FILE)) {
    fs.writeFileSync(TOKENS_FILE, JSON.stringify([], null, 2), { mode: 0o600 });
  }
}

function readAll(): BearerTokenRecord[] {
  ensureFile();
  const raw = fs.readFileSync(TOKENS_FILE, 'utf8');
  return JSON.parse(raw) as BearerTokenRecord[];
}

function writeAll(records: BearerTokenRecord[]): void {
  ensureFile();
  fs.writeFileSync(TOKENS_FILE, JSON.stringify(records, null, 2), { mode: 0o600 });
}

function toPublic(rec: BearerTokenRecord): BearerTokenPublic {
  return {
    id: rec.id,
    name: rec.name,
    upstreamUrl: rec.upstreamUrl,
    tokenPreview: rec.tokenPreview,
    isDefault: rec.isDefault,
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
    expiresAt: rec.expiresAt,
  };
}

function stripBearerPrefix(raw: string): string {
  return raw
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim()
    .replace(/^Bearer\s+/i, '')
    .replace(/\s+/g, '')
    .trim();
}

function extractJwtExpiry(token: string): string | undefined {
  const parts = token.split('.');
  if (parts.length !== 3) return undefined;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as { exp?: number };
    if (typeof payload.exp === 'number') {
      return new Date(payload.exp * 1000).toISOString();
    }
  } catch {
    // non-JWT token
  }
  return undefined;
}

export const tokenStore = {
  list(): BearerTokenPublic[] {
    return readAll().map(toPublic);
  },

  create(input: {
    name: string;
    upstreamUrl?: string;
    token?: string;
    isDefault?: boolean;
    expiresAt?: string;
  }): { record: BearerTokenPublic; generatedToken?: string } {
    const records = readAll();
    const cleaned = input.token ? stripBearerPrefix(input.token) : '';
    const rawToken = cleaned || generateBearerToken();
    const wasGenerated = !cleaned;
    const now = new Date().toISOString();
    const makeDefault = input.isDefault ?? records.length === 0;
    const expiresAt = input.expiresAt || extractJwtExpiry(rawToken);

    if (makeDefault) {
      for (const r of records) r.isDefault = false;
    }

    const record: BearerTokenRecord = {
      id: newId('bt'),
      name: input.name.trim(),
      upstreamUrl: (input.upstreamUrl || config.upstreamExportUrl || '').trim(),
      tokenPreview: maskToken(rawToken),
      encryptedToken: encryptSecret(rawToken),
      isDefault: makeDefault,
      createdAt: now,
      updatedAt: now,
      expiresAt,
    };

    records.push(record);
    writeAll(records);

    return {
      record: toPublic(record),
      ...(wasGenerated ? { generatedToken: rawToken } : {}),
    };
  },

  rotate(
    id: string,
    input: { token?: string; upstreamUrl?: string; expiresAt?: string; isDefault?: boolean },
  ): { record: BearerTokenPublic; generatedToken?: string } | null {
    const records = readAll();
    const target = records.find((r) => r.id === id);
    if (!target) return null;

    let generatedToken: string | undefined;
    if (input.token !== undefined) {
      const cleaned = stripBearerPrefix(input.token);
      const nextToken = cleaned || generateBearerToken();
      if (!cleaned) generatedToken = nextToken;
      target.encryptedToken = encryptSecret(nextToken);
      target.tokenPreview = maskToken(nextToken);
      if (!input.expiresAt) {
        target.expiresAt = extractJwtExpiry(nextToken);
      }
    }
    if (input.upstreamUrl !== undefined) {
      target.upstreamUrl = input.upstreamUrl.trim();
    }
    if (input.expiresAt !== undefined) {
      target.expiresAt = input.expiresAt;
    }
    if (input.isDefault === true) {
      for (const r of records) r.isDefault = r.id === id;
    }
    target.updatedAt = new Date().toISOString();

    writeAll(records);
    return { record: toPublic(target), ...(generatedToken ? { generatedToken } : {}) };
  },

  remove(id: string): boolean {
    const records = readAll();
    const next = records.filter((r) => r.id !== id);
    if (next.length === records.length) return false;
    if (next.length > 0 && !next.some((r) => r.isDefault)) {
      next[0].isDefault = true;
    }
    writeAll(next);
    return true;
  },

  resolveSecret(id?: string): { id: string; name: string; upstreamUrl: string; token: string } | null {
    const records = readAll();
    const target = id ? records.find((r) => r.id === id) : records.find((r) => r.isDefault) || records[0];
    if (!target) return null;
    if (target.expiresAt && new Date(target.expiresAt).getTime() < Date.now()) {
      return null;
    }
    return {
      id: target.id,
      name: target.name,
      upstreamUrl: target.upstreamUrl,
      token: decryptSecret(target.encryptedToken),
    };
  },
};
