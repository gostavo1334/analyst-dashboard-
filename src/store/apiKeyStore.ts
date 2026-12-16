import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import type { ApiKeyPublic, ApiKeyRecord, ApiKeyScope } from '../types.js';
import { generateApiKey, hashApiKey, newId, safeEqualHex } from '../utils/crypto.js';

const KEYS_FILE = path.join(config.authDir, 'api-keys.json');
const DEFAULT_SCOPES: ApiKeyScope[] = ['read:dashboard', 'export:today', 'sync:today'];

function ensureFile(): void {
  fs.mkdirSync(config.authDir, { recursive: true });
  if (!fs.existsSync(KEYS_FILE)) {
    fs.writeFileSync(KEYS_FILE, JSON.stringify([], null, 2), { mode: 0o600 });
  }
}

function readAll(): ApiKeyRecord[] {
  ensureFile();
  return JSON.parse(fs.readFileSync(KEYS_FILE, 'utf8')) as ApiKeyRecord[];
}

function writeAll(records: ApiKeyRecord[]): void {
  ensureFile();
  fs.writeFileSync(KEYS_FILE, JSON.stringify(records, null, 2), { mode: 0o600 });
}

function toPublic(rec: ApiKeyRecord): ApiKeyPublic {
  return {
    id: rec.id,
    name: rec.name,
    prefix: rec.prefix,
    scopes: rec.scopes,
    bearerTokenId: rec.bearerTokenId,
    active: rec.active,
    createdAt: rec.createdAt,
    lastUsedAt: rec.lastUsedAt,
    expiresAt: rec.expiresAt,
  };
}

export const apiKeyStore = {
  list(): ApiKeyPublic[] {
    return readAll().map(toPublic);
  },

  create(input: {
    name: string;
    scopes?: ApiKeyScope[];
    bearerTokenId?: string;
    expiresAt?: string;
  }): { record: ApiKeyPublic; apiKey: string } {
    const records = readAll();
    const { rawKey, prefix, keyHash } = generateApiKey();
    const record: ApiKeyRecord = {
      id: newId('ak'),
      name: input.name.trim(),
      prefix,
      keyHash,
      scopes: input.scopes?.length ? input.scopes : DEFAULT_SCOPES,
      bearerTokenId: input.bearerTokenId,
      active: true,
      createdAt: new Date().toISOString(),
      expiresAt: input.expiresAt,
    };
    records.push(record);
    writeAll(records);
    return { record: toPublic(record), apiKey: rawKey };
  },

  revoke(id: string): boolean {
    const records = readAll();
    const target = records.find((r) => r.id === id);
    if (!target) return false;
    target.active = false;
    writeAll(records);
    return true;
  },

  remove(id: string): boolean {
    const records = readAll();
    const next = records.filter((r) => r.id !== id);
    if (next.length === records.length) return false;
    writeAll(next);
    return true;
  },

  verify(rawKey: string, requiredScope?: ApiKeyScope): ApiKeyPublic | null {
    const records = readAll();
    const incomingHash = hashApiKey(rawKey.trim());
    const match = records.find((r) => r.active && safeEqualHex(r.keyHash, incomingHash));
    if (!match) return null;
    if (match.expiresAt && new Date(match.expiresAt).getTime() < Date.now()) {
      return null;
    }
    if (requiredScope && !match.scopes.includes(requiredScope)) {
      return null;
    }
    match.lastUsedAt = new Date().toISOString();
    writeAll(records);
    return toPublic(match);
  },
};
