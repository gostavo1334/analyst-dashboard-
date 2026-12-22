import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const htmlFile = fs
  .readdirSync(rootDir)
  .filter((f) => f.endsWith('.html') && f.toLowerCase().includes('dashboard'))
  .sort()
  .reverse()[0];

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

const liveStyles = `
/* Live NOC Sync Bar & Loading Overlay */
#mfe-loading-overlay {
  position: fixed; inset: 0; z-index: 9999;
  background: rgba(15, 23, 42, 0.55); backdrop-filter: blur(4px);
  display: flex; align-items: center; justify-content: center; padding: 16px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}
#mfe-loading-card {
  width: 100%; max-width: 420px; background: #fff; color: #0f172a;
  border-radius: 14px; padding: 24px; box-shadow: 0 20px 50px rgba(0,0,0,0.24);
  text-align: center;
}
#mfe-loading-card h2 { margin: 0 0 8px; font-size: 17px; }
#mfe-loading-card p { margin: 0; font-size: 13px; color: #475569; line-height: 1.5; }
#mfe-loading-err { margin-top: 12px; font-size: 12px; color: #be123c; }
#mfe-live-bar {
  position: fixed; bottom: 14px; right: 14px; z-index: 9000;
  display: none; align-items: center; gap: 8px; padding: 7px 12px;
  background: #0f172a; color: #f8fafc; border-radius: 999px; font-size: 12px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  box-shadow: 0 8px 24px rgba(0,0,0,0.25);
}
#mfe-live-dot {
  width: 8px; height: 8px; border-radius: 50%; background: #22c55e; flex-shrink: 0;
}
#mfe-live-bar button, #mfe-live-bar a {
  background: #334155; color: #fff; border: 0; border-radius: 999px;
  padding: 4px 10px; font-size: 11px; cursor: pointer; text-decoration: none;
  font-weight: 500;
}
#mfe-live-bar button:hover, #mfe-live-bar a:hover { background: #475569; }
#mfe-live-bar button:disabled { opacity: 0.6; cursor: wait; }
#mfe-live-sync-btn { background: #e11d48 !important; }
#mfe-live-sync-btn:hover { background: #be123c !important; }
@media print { #mfe-live-bar, #mfe-loading-overlay { display: none !important; } }
`;

const liveLoaderHtml = `
<div id="mfe-loading-overlay">
  <div id="mfe-loading-card">
    <h2>Metfone Express — Business Dashboard</h2>
    <p id="mfe-loading-msg">Loading live Month-to-Date &amp; historical data...</p>
    <div id="mfe-loading-err"></div>
  </div>
</div>
<div id="mfe-live-bar">
  <span id="mfe-live-dot"></span>
  <span id="mfe-live-status">Live</span>
  <span id="mfe-live-countdown" style="opacity:.85;font-variant-numeric:tabular-nums"></span>
  <button id="mfe-live-sync-btn" title="Pull latest Pickup, Delivery & New Customers from Metfone Express">Sync Now</button>
  <a href="/simple" title="Open minimalist Pickup/Delivery summary view">Simple View</a>
</div>
`;

const loaderScript = `
(function () {
  const overlay = document.getElementById('mfe-loading-overlay');
  const msgEl = document.getElementById('mfe-loading-msg');
  const errEl = document.getElementById('mfe-loading-err');
  const liveBar = document.getElementById('mfe-live-bar');
  const liveStatus = document.getElementById('mfe-live-status');
  const countdownEl = document.getElementById('mfe-live-countdown');
  const syncBtn = document.getElementById('mfe-live-sync-btn');

  let nextRunAt = null;
  let autoReloadedFor = null;

  function fmtCountdown(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  setInterval(() => {
    if (!nextRunAt) return;
    const rem = new Date(nextRunAt).getTime() - Date.now();
    if (rem > 0) {
      countdownEl.textContent = '· Next NOC ' + fmtCountdown(rem);
    } else {
      countdownEl.textContent = '· Refreshing...';
      if (rem <= -8000 && autoReloadedFor !== nextRunAt) {
        autoReloadedFor = nextRunAt;
        window.location.reload();
      }
    }
  }, 1000);

  async function loadDashboard() {
    errEl.textContent = '';
    try {
      const res = await fetch('/ui-api/full-data');
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.message || ('HTTP ' + res.status));
      }
      overlay.style.display = 'none';
      liveBar.style.display = 'flex';
      const liveMeta = json.live || {};
      const asof = liveMeta.asof || (json.data && json.data.meta && json.data.meta.last_day) || '';
      liveStatus.textContent = liveMeta.merged
        ? 'Live · ' + asof
        : 'Base · ' + asof;
      if (json.scheduler && json.scheduler.nextRunAt) {
        nextRunAt = json.scheduler.nextRunAt;
      }
      window.__mountDashboard(json.data);
    } catch (e) {
      msgEl.textContent = 'Could not load dashboard data.';
      errEl.textContent = e && e.message ? e.message : 'Unknown error';
    }
  }

  syncBtn.addEventListener('click', async () => {
    syncBtn.disabled = true;
    syncBtn.textContent = 'Syncing...';
    try {
      const res = await fetch('/ui-api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || ('HTTP ' + res.status));
      window.location.reload();
    } catch (e) {
      alert('Sync failed: ' + (e && e.message ? e.message : 'Unknown error'));
    } finally {
      syncBtn.disabled = false;
      syncBtn.textContent = 'Sync Now';
    }
  });

  loadDashboard();
})();
`;

let outHtml = html.replace('</style>', `${liveStyles}\n</style>`);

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
console.log(`Built ${outPath} from ${htmlFile} (${liveKB} KB, stripped from ${origMB} MB static HTML).`);
