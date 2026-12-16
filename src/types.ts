export type ApiKeyScope = 'read:dashboard' | 'export:today' | 'sync:today';

export interface EncryptedBlob {
  iv: string;
  authTag: string;
  ciphertext: string;
}

export interface BearerTokenRecord {
  id: string;
  name: string;
  upstreamUrl: string;
  tokenPreview: string;
  encryptedToken: EncryptedBlob;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
  expiresAt?: string;
}

export interface BearerTokenPublic {
  id: string;
  name: string;
  upstreamUrl: string;
  tokenPreview: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
  expiresAt?: string;
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  prefix: string;
  keyHash: string;
  scopes: ApiKeyScope[];
  bearerTokenId?: string;
  active: boolean;
  createdAt: string;
  lastUsedAt?: string;
  expiresAt?: string;
}

export interface ApiKeyPublic {
  id: string;
  name: string;
  prefix: string;
  scopes: ApiKeyScope[];
  bearerTokenId?: string;
  active: boolean;
  createdAt: string;
  lastUsedAt?: string;
  expiresAt?: string;
}

export interface DashboardData {
  meta: {
    generated: string;
    first_day: string;
    last_day: string;
    cut_dom: number;
    newc_after_last_day: number;
    rows: number;
    n_with_ref: number;
    vat: number;
    cost: Record<string, unknown>;
    tier_label: string[];
    snaps: Array<Record<string, unknown>>;
    recon: Record<string, unknown>;
    files: Record<string, string[]>;
    [key: string]: unknown;
  };
  months: string[];
  days: string[];
  dayM: number[];
  br: Array<{ c: string; n: string; z: number }>;
  prov: Array<{ c: string; n: string; z: number; p: string }>;
  ch: string[];
  svc: string[];
  vasc: string[];
  pay: string[];
  src: string[];
  cargo: string[];
  wb: string[];
  status: string[];
  core: number[][];
  pft: number[][];
  svcT: number[][];
  payT: number[][];
  srcT: number[][];
  cargoT: number[][];
  wbT: number[][];
  vasT: number[][];
  tod: number[][];
  lane: number[][];
  provT: number[][];
  outlets: unknown[][];
  custbm: number[][];
  top: unknown[][];
  newc: number[][];
  refs: unknown[][];
  cx: number[][];
  ag: unknown[][];
  stat: number[][];
  watch: Record<string, unknown>;
  [key: string]: unknown;
}

export interface DailySnapshotEnvelope {
  snapshotDate: string; // YYYY-MM-DD (today)
  savedAt: string;
  source: 'upstream-sync' | 'manual-push' | 'html-seed';
  bearerTokenId?: string;
  todayOnlyRows?: number;
  data: DashboardData;
}
