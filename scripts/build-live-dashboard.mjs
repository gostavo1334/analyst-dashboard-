import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const htmlFile = fs
  .readdirSync(rootDir)
  .find((f) => f.endsWith('.html') && f.toLowerCase().includes('dashboard'));

if (!htmlFile) {
  console.error('Could not find source dashboard HTML file in project root.');
  process.exit(1);
}

const sourcePath = path.join(rootDir, htmlFile);
const html = fs.readFileSync(sourcePath, 'utf8');

const scriptRegex = /<script([^>]*)>([\s\S]*?)<\/script>/gi;
const scripts = [...html.matchAll(scriptRegex)];

if (scripts.length < 3) {
  console.error(`Expected 3 <script> tags in source HTML, found ${scripts.length}.`);
  process.exit(1);
}

const appScriptBody = scripts[1][2];

const authOverlayStyles = `
/* Live API Auth Overlay & Bar */
#mfe-auth-overlay {
  position: fixed; inset: 0; z-index: 9999;
  background: rgba(15, 23, 42, 0.72); backdrop-filter: blur(4px);
  display: flex; align-items: center; justify-content: center; padding: 16px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}
#mfe-auth-card {
  width: 100%; max-width: 440px; background: #fff; color: #0f172a;
  border-radius: 14px; padding: 24px; box-shadow: 0 20px 50px rgba(0,0,0,0.28);
}
#mfe-auth-card h2 { margin: 0 0 6px; font-size: 18px; }
#mfe-auth-card p { margin: 0 0 16px; font-size: 13px; color: #475569; line-height: 1.45; }
#mfe-auth-card label { display: block; font-size: 12px; font-weight: 600; margin: 10px 0 4px; color: #334155; }
#mfe-auth-card input {
  width: 100%; box-sizing: border-box; padding: 10px 12px; font-size: 13px;
  background: #f8fafc; color: #0f172a;
  border: 1px solid #cbd5e1; border-radius: 8px; font-family: ui-monospace, monospace;
}
#mfe-auth-card button {
  margin-top: 14px; width: 100%; padding: 10px 14px; border: 0; border-radius: 8px;
  background: #e11d48; color: #fff; font-weight: 600; font-size: 14px; cursor: pointer;
}
#mfe-auth-card button:disabled { opacity: 0.6; cursor: wait; }
#mfe-auth-err { margin-top: 10px; font-size: 12px; color: #be123c; min-height: 16px; }
#mfe-live-bar {
  position: fixed; bottom: 14px; right: 14px; z-index: 9000;
  display: none; align-items: center; gap: 8px; padding: 7px 12px;
  background: #0f172a; color: #f8fafc; border-radius: 999px; font-size: 12px;
  box-shadow: 0 8px 24px rgba(0,0,0,0.22);
}
#mfe-live-bar button {
  background: #334155; color: #fff; border: 0; border-radius: 999px;
  padding: 4px 10px; font-size: 11px; cursor: pointer;
}
#mfe-live-bar button:hover { background: #475569; }
@media print { #mfe-live-bar, #mfe-auth-overlay { display: none !important; } }
`;

const liveLoaderHtml = `
<div id="mfe-auth-overlay">
  <div id="mfe-auth-card">
    <h2>Metfone Express — Live Dashboard</h2>
    <p>Enter your API key to load today's snapshot from the API server (yesterday's data is automatically purged on daily sync).</p>
    <label for="mfe-api-base">API Server URL</label>
    <input id="mfe-api-base" type="text" placeholder="http://localhost:3000" />
    <label for="mfe-api-key">API Key (X-API-Key)</label>
    <input id="mfe-api-key" type="password" placeholder="mfe_live_..." autocomplete="off" />
    <button id="mfe-connect-btn">Connect &amp; Load Today's Data</button>
    <div id="mfe-auth-err"></div>
  </div>
</div>
<div id="mfe-live-bar">
  <span id="mfe-live-status">Live</span>
  <button id="mfe-sync-btn" title="Pull today's export from upstream system">Sync Today</button>
  <button id="mfe-key-btn" title="Change API key">API Key</button>
</div>
`;

const loaderScript = `
(function () {
  const LS_KEY = 'mfe_dashboard_api_key';
  const LS_BASE = 'mfe_dashboard_api_base';
  const overlay = document.getElementById('mfe-auth-overlay');
  const baseInput = document.getElementById('mfe-api-base');
  const keyInput = document.getElementById('mfe-api-key');
  const btn = document.getElementById('mfe-connect-btn');
  const errEl = document.getElementById('mfe-auth-err');
  const liveBar = document.getElementById('mfe-live-bar');
  const liveStatus = document.getElementById('mfe-live-status');
  const syncBtn = document.getElementById('mfe-sync-btn');
  const keyBtn = document.getElementById('mfe-key-btn');

  const defaultBase = window.location.origin.startsWith('http') ? window.location.origin : 'http://localhost:3000';
  baseInput.value = localStorage.getItem(LS_BASE) || defaultBase;
  keyInput.value = localStorage.getItem(LS_KEY) || '';

  async function loadDashboard(base, apiKey) {
    errEl.textContent = '';
    btn.disabled = true;
    btn.textContent = 'Loading today\\'s snapshot...';
    try {
      const url = base.replace(/\\/+$/, '') + '/api/dashboard/data';
      const res = await fetch(url, { headers: { 'X-API-Key': apiKey } });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.message || ('HTTP ' + res.status));
      }
      localStorage.setItem(LS_BASE, base.replace(/\\/+$/, ''));
      localStorage.setItem(LS_KEY, apiKey);
      overlay.style.display = 'none';
      liveBar.style.display = 'flex';
      liveStatus.textContent = 'Snapshot: ' + json.snapshotDate + ' (' + json.source + ')';
      window.__mountDashboard(json.data);
    } catch (e) {
      errEl.textContent = e && e.message ? e.message : 'Failed to load dashboard data.';
      overlay.style.display = 'flex';
    } finally {
      btn.disabled = false;
      btn.textContent = 'Connect & Load Today\\'s Data';
    }
  }

  btn.addEventListener('click', () => {
    const base = baseInput.value.trim() || defaultBase;
    const apiKey = keyInput.value.trim();
    if (!apiKey) {
      errEl.textContent = 'Please enter an API key.';
      return;
    }
    loadDashboard(base, apiKey);
  });

  keyInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') btn.click();
  });

  keyBtn.addEventListener('click', () => {
    overlay.style.display = 'flex';
  });

  syncBtn.addEventListener('click', async () => {
    const base = localStorage.getItem(LS_BASE) || defaultBase;
    const apiKey = localStorage.getItem(LS_KEY) || '';
    if (!apiKey) return;
    syncBtn.disabled = true;
    syncBtn.textContent = 'Syncing...';
    try {
      const res = await fetch(base + '/api/dashboard/sync', {
        method: 'POST',
        headers: { 'X-API-Key': apiKey, 'Content-Type': 'application/json' },
        body: '{}',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || ('HTTP ' + res.status));
      window.location.reload();
    } catch (e) {
      alert('Sync failed: ' + (e && e.message ? e.message : 'Unknown error'));
    } finally {
      syncBtn.disabled = false;
      syncBtn.textContent = 'Sync Today';
    }
  });

  // Auto-connect if API key is already saved
  if (keyInput.value.trim()) {
    loadDashboard(baseInput.value.trim() || defaultBase, keyInput.value.trim());
  }
})();
`;

// Rebuild HTML:
// 1. Inject overlay styles before </style>
// 2. Replace the 3 original <script> blocks with the live overlay, mounted app function, and loader script
let outHtml = html.replace('</style>', `${authOverlayStyles}\n</style>`);

const firstScriptStart = outHtml.indexOf('<script');
const bodyEnd = outHtml.lastIndexOf('</body>');

const prefix = outHtml.slice(0, firstScriptStart);
const suffix = outHtml.slice(bodyEnd);

const rebuilt = `${prefix}
${liveLoaderHtml}
<script>
window.__mountDashboard = function (DATA) {
${appScriptBody}
boot();
};
</script>
<script>
${loaderScript}
</script>
${suffix}`;

const publicDir = path.join(rootDir, 'public');
fs.mkdirSync(publicDir, { recursive: true });
const outPath = path.join(publicDir, 'dashboard.html');
fs.writeFileSync(outPath, rebuilt, 'utf8');

const origMB = (fs.statSync(sourcePath).size / (1024 * 1024)).toFixed(2);
const liveKB = (fs.statSync(outPath).size / 1024).toFixed(1);
console.log(`Built ${outPath} (${liveKB} KB, stripped from ${origMB} MB static HTML).`);
