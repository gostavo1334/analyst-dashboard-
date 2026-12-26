import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'node:path';
import fs from 'node:fs';
import { config } from './config.js';
import { authRouter } from './routes/authRoutes.js';
import { dashboardRouter } from './routes/dashboardRoutes.js';
import { uiApiRouter } from './routes/uiApiRoutes.js';
import { supabaseAuthRouter } from './routes/supabaseAuthRoutes.js';
import { requireSupabaseAuth, resolveSupabaseUser } from './middleware/supabaseAuth.js';
import { snapshotStore } from './store/snapshotStore.js';
import { tokenStore } from './store/tokenStore.js';
import { getSchedulerStatus, startExportScheduler } from './services/scheduler.js';
import { getSsoStatus } from './services/metfoneSso.js';
import { getTodayDate } from './utils/date.js';

const app = express();
app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: false,
  }),
);
app.use(cors());
app.use(express.json({ limit: '25mb' }));

// Health check (used by Railway healthcheck)
app.get('/health', (_req, res) => {
  const st = snapshotStore.status();
  res.json({
    ok: true,
    service: 'metfone-express-dashboard-api',
    today: getTodayDate(),
    timezone: config.timezone,
    snapshots: st.storedFiles.map((f) => f.file),
    excelFiles: st.excelFiles,
    scheduler: getSchedulerStatus(),
    ssoAutoRenew: getSsoStatus(),
  });
});

// Supabase Auth API routes (login / logout / me)
app.use('/auth', supabaseAuthRouter);

// Login portal page (redirects to / if already signed in)
app.get('/login', async (req, res) => {
  const user = await resolveSupabaseUser(req, res).catch(() => null);
  if (user) {
    res.redirect(302, '/');
    return;
  }
  const loginHtml = path.join(config.publicDir, 'login.html');
  if (fs.existsSync(loginHtml)) {
    res.sendFile(loginHtml);
    return;
  }
  res.status(404).send('Login page not found.');
});

// Admin routes: manage encrypted Bearer tokens & API keys (requires X-Admin-Key)
app.use('/api/admin', authRouter);

// External API routes: API-key protected (requires X-API-Key)
app.use('/api/dashboard', dashboardRouter);

// Same-origin BFF routes for the dashboard (requires valid Supabase login session)
app.use('/ui-api', requireSupabaseAuth('json'), uiApiRouter);

// Serve the comprehensive Metfone Express Business Dashboard at / (requires Supabase login)
app.get(['/', '/dashboard.html'], requireSupabaseAuth('redirect'), (_req, res) => {
  const liveHtml = path.join(config.publicDir, 'dashboard.html');
  if (fs.existsSync(liveHtml)) {
    res.sendFile(liveHtml);
    return;
  }
  res.status(404).send('Dashboard frontend not built yet.');
});

// Static assets under public/ (dashboard.html is already gated above)
app.use(express.static(config.publicDir));

// Sync INITIAL_BEARER_TOKEN from Railway env var into encrypted store on boot
if (config.initialBearerToken) {
  const existing = tokenStore.list();
  if (existing.length === 0) {
    const seeded = tokenStore.create({
      name: 'Metfone Express TMS',
      upstreamUrl: config.upstreamExportUrl,
      token: config.initialBearerToken,
      isDefault: true,
    });
    console.log(`[bootstrap] Encrypted & stored initial Bearer token (${seeded.record.id}, ${seeded.record.tokenPreview}).`);
  } else {
    const def = existing.find((t) => t.isDefault) || existing[0];
    const updated = tokenStore.rotate(def.id, {
      token: config.initialBearerToken,
      upstreamUrl: config.upstreamExportUrl,
      isDefault: true,
    });
    console.log(`[bootstrap] Synced Bearer token from INITIAL_BEARER_TOKEN (${updated?.record.id}, ${updated?.record.tokenPreview}).`);
  }
}

// Startup retention sweep + hourly cleanup
const startupSweep = snapshotStore.runRetentionSweep();
if (startupSweep.deleted.length > 0) {
  console.log(`[retention] Deleted expired snapshots on startup: ${startupSweep.deleted.join(', ')}`);
}

setInterval(() => {
  const sweep = snapshotStore.runRetentionSweep();
  if (sweep.deleted.length > 0) {
    console.log(`[retention] Auto-deleted expired snapshots: ${sweep.deleted.join(', ')}`);
  }
}, 60 * 60 * 1000).unref();

app.listen(config.port, '0.0.0.0', () => {
  console.log(`Metfone Express Dashboard API running on http://0.0.0.0:${config.port}`);
  console.log(`Data directory: ${config.dataDir}`);
  console.log(`Timezone: ${config.timezone} | Today: ${getTodayDate()}`);
  if (config.usingDefaultAdminKey) {
    console.warn('[security] Using default ADMIN_MASTER_KEY. Set ADMIN_MASTER_KEY in env for production.');
  }
  if (config.usingDefaultEncKey) {
    console.warn('[security] Using derived dev TOKEN_ENCRYPTION_KEY. Set 64-hex TOKEN_ENCRYPTION_KEY in env for production.');
  }
  const sso = getSsoStatus();
  if (sso.configured) {
    console.log(`[sso] Metfone Express automatic Bearer token renewal enabled (mode: ${sso.mode}).`);
  }
  startExportScheduler();
});
