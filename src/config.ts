import path from 'node:path';
import crypto from 'node:crypto';
import dotenv from 'dotenv';

dotenv.config();

const ROOT_DIR = process.cwd();

function resolveEncryptionKey(): Buffer {
  const hex = process.env.TOKEN_ENCRYPTION_KEY?.trim();
  if (hex && /^[0-9a-fA-F]{64}$/.test(hex)) {
    return Buffer.from(hex, 'hex');
  }
  // Fallback deterministic key for local dev only (warn at startup)
  const fallbackSeed = process.env.ADMIN_MASTER_KEY || 'dev-only-metfone-express-key';
  return crypto.createHash('sha256').update(fallbackSeed).digest();
}

const dataDir = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(ROOT_DIR, 'data');

export const config = {
  port: Number(process.env.PORT || 3000),
  timezone: process.env.APP_TIMEZONE || 'Asia/Phnom_Penh',
  adminMasterKey: process.env.ADMIN_MASTER_KEY || 'change-me-admin-master-key-32chars',
  usingDefaultAdminKey: !process.env.ADMIN_MASTER_KEY,
  usingDefaultEncKey: !(process.env.TOKEN_ENCRYPTION_KEY && /^[0-9a-fA-F]{64}$/.test(process.env.TOKEN_ENCRYPTION_KEY.trim())),
  encryptionKey: resolveEncryptionKey(),
  upstreamExportUrl: process.env.UPSTREAM_EXPORT_URL || 'https://gw-express.metfone.com.kh',
  initialBearerToken: (process.env.INITIAL_BEARER_TOKEN || '').trim(),
  metfoneSsoUrl: (() => {
    const raw = (process.env.METFONE_SSO_URL || '').trim();
    if (!raw || raw.includes('sso1-express.metfone.com.kh')) {
      return 'https://gw-express.metfone.com.kh/vtp-user/api/v1/tokens';
    }
    return raw;
  })(),
  metfoneTenantCode: (process.env.METFONE_TENANT_CODE || 'VTP_CAM').trim(),
  metfoneSsoClientId: (process.env.METFONE_SSO_CLIENT_ID || 'TMS_ANDROID').trim(),
  metfoneSsoClientSecret: (process.env.METFONE_SSO_CLIENT_SECRET || '').trim(),
  metfoneUsername: (process.env.METFONE_USERNAME || '').trim(),
  metfonePassword: process.env.METFONE_PASSWORD || '',
  metfoneRefreshToken: (process.env.METFONE_REFRESH_TOKEN || '').trim(),
  syncIntervalMinutes: Math.max(1, Number(process.env.SYNC_INTERVAL_MINUTES || 30)),
  syncOnStartup: process.env.SYNC_ON_STARTUP !== 'false',
  supabaseUrl: (process.env.SUPABASE_URL || '').trim(),
  supabasePublishableKey: (process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || '').trim(),
  isProduction: process.env.NODE_ENV === 'production',
  rootDir: ROOT_DIR,
  dataDir,
  authDir: path.join(dataDir, 'auth'),
  snapshotsDir: path.join(dataDir, 'snapshots'),
  exportsDir: path.join(dataDir, 'exports'),
  publicDir: path.join(ROOT_DIR, 'public'),
  reactDistDir: path.join(ROOT_DIR, 'dashboard-react', 'dist'),
};
