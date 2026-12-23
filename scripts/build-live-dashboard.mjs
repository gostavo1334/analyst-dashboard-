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

let appScriptBody = scripts[1][2];

function replaceOrThrow(src, target, replacement, label) {
  if (!src.includes(target)) {
    throw new Error(`Expected snippet not found for "${label}"`);
  }
  return src.replace(target, replacement);
}

// Support MTD-through-Yesterday (1st of month -> yesterday, excluding today's partial day)
// for Overview, Trends, Price & Discount, Branches & Areas, Channels & Outlets, Products & Services, Customers
appScriptBody = replaceOrThrow(
  appScriptBody,
  `const ST = {months: new Set(rangeArr(DEF_RANGE[0], DEF_RANGE[1])), b: -1, ch: -1, inc: true, cvt: false, tab: 'today', metric: 'orders'};`,
  `const ST = {months: new Set(rangeArr(DEF_RANGE[0], DEF_RANGE[1])), b: -1, ch: -1, inc: true, cvt: false, tab: 'today', metric: 'orders', yesterday: false};
const _YEST_TABS = new Set(['overview', 'trend', 'profit', 'geo', 'channel', 'product', 'customer']);
const _YEST_KEYS = ['core', 'svcT', 'payT', 'srcT', 'cargoT', 'wbT', 'vasT', 'tod', 'lane', 'provT', 'nco', 'newc'];
const _ORIG_TABLES = {};
_YEST_KEYS.forEach(k => { _ORIG_TABLES[k] = D[k]; });
function applyYesterdayTables(on) {
  if (on && D.yest && D.yest.core && D.yest.core.length) {
    const ym = D.yest.mIdx;
    // Keep prior months (0..ym-1) intact for MoM comparisons & trend charts, and replace current month (ym) with 1st -> yesterday
    D.core = _ORIG_TABLES.core.filter(r => D.dayM[r[0]] !== ym).concat(D.yest.core);
    _YEST_KEYS.forEach(k => {
      if (k === 'core' || !D.yest[k]) return;
      D[k] = _ORIG_TABLES[k].filter(r => r[0] !== ym).concat(D.yest[k]);
    });
  } else {
    _YEST_KEYS.forEach(k => { D[k] = _ORIG_TABLES[k]; });
  }
  _memo.clear();
}
function selectYesterdayFilter() {
  ST.yesterday = true;
  if (typeof TDV !== 'undefined') TDV.day = D.yest ? D.yest.dayIdx : Math.max(0, tdToday() - 1);
  applyYesterdayTables(true);
  if (D.yest && typeof D.yest.mIdx === 'number') ST.months = new Set([D.yest.mIdx]);
  renderAll();
}`,
  'ST yesterday state + MTD-through-yesterday table swapper',
);

// When clicking Overview, Trends, Price & Discount, Branches & Areas, Channels & Outlets, Products & Services, Customers,
// automatically show start of current month -> yesterday (excluding today's partial day)
appScriptBody = replaceOrThrow(
  appScriptBody,
  `onclick: () => { ST.tab = t.id; renderAll(); window.scrollTo({top: 0}); }`,
  `onclick: () => { ST.tab = t.id; if (_YEST_TABS.has(t.id) && D.yest && D.yest.core && D.yest.core.length) { ST.yesterday = true; applyYesterdayTables(true); ST.months = new Set([D.yest.mIdx]); } renderAll(); window.scrollTo({top: 0}); }`,
  'Auto-apply MTD through yesterday when selecting the 7 analytical tabs',
);

// Replace "3 tháng gần nhất" (Last 3 months) preset pill with "Hôm qua" (Yesterday)
appScriptBody = replaceOrThrow(
  appScriptBody,
  `const PRE = [[NM - 1, NM - 1, PARTIAL_LAST ? 'Tháng mới nhất (đến ' + LAST_DM + ')' : 'Tháng mới nhất'], [Math.max(0, NM - 3), NM - 1, '3 tháng gần nhất'], [2, NM - 1, 'Từ T7 (ổn định)'], [1, NM - 1, 'Từ khai trương (T6)'], [0, NM - 1, 'Lũy kế từ đầu']];\n  const presets = h('div', {class: 'fg', id: 'fgP'}, PRE.map(x => h('button', {class: 'pill', 'data-a': x[0], 'data-b': x[1], onclick: () => setRange(x[0], x[1])}, x[2])));`,
  `const PRE = [[NM - 1, NM - 1, PARTIAL_LAST ? 'Tháng mới nhất (đến ' + LAST_DM + ')' : 'Tháng mới nhất'], [-1, -1, 'Hôm qua'], [2, NM - 1, 'Từ T7 (ổn định)'], [1, NM - 1, 'Từ khai trương (T6)'], [0, NM - 1, 'Lũy kế từ đầu']];\n  const presets = h('div', {class: 'fg', id: 'fgP'}, PRE.map(x => x[0] === -1 ? h('button', {class: 'pill', 'data-yesterday': '1', onclick: () => selectYesterdayFilter()}, x[2]) : h('button', {class: 'pill', 'data-a': x[0], 'data-b': x[1], onclick: () => setRange(x[0], x[1])}, x[2])));`,
  'PRE presets -> Yesterday',
);

appScriptBody = replaceOrThrow(
  appScriptBody,
  `document.querySelectorAll('#fgP .pill').forEach(c => c.classList.toggle('on', +c.dataset.a === ms[0] && +c.dataset.b === ms[ms.length - 1]));`,
  `const _isYest = !!ST.yesterday;\n  document.querySelectorAll('#fgP .pill').forEach(c => c.classList.toggle('on', c.dataset.yesterday ? _isYest : (!_isYest && +c.dataset.a === ms[0] && +c.dataset.b === ms[ms.length - 1])));`,
  'syncShell Yesterday active state',
);

appScriptBody = replaceOrThrow(
  appScriptBody,
  `ST.months = new Set(rangeArr(a, b)); renderAll();`,
  `if (ST.yesterday) { ST.yesterday = false; applyYesterdayTables(false); }\n  if (typeof TDV !== 'undefined') TDV.day = -1;\n  ST.months = new Set(rangeArr(a, b)); renderAll();`,
  'setRange resets Yesterday selection',
);

appScriptBody = replaceOrThrow(
  appScriptBody,
  `"3 tháng gần nhất": ["Last 3 months", "3 ខែចុងក្រោយ"]`,
  `"3 tháng gần nhất": ["Last 3 months", "3 ខែចុងក្រោយ"], "Hôm qua": ["Yesterday", "ម្សិលមិញ"], "So sánh ngày & lũy kế": ["Day & cumulative comparisons", "ប្រៀបធៀបថ្ងៃ និងសរុប"]`,
  'i18n Yesterday translation',
);

// Defensively clamp existing-customer orders >= 0 so stacked bar chart never gets negative heights
appScriptBody = replaceOrThrow(
  appScriptBody,
  `const T = mt[m].n, N = ncoBy(new Set([m])).n, o = {T, N, O: T - N};`,
  `const T = mt[m].n, N = Math.min(T, ncoBy(new Set([m])).n), o = {T, N, O: Math.max(0, T - N)};`,
  'Clamp nvoMonthly O >= 0',
);

// Combine "Day DD/MM vs reference days" and "To date through DD/MM" into ONE card
appScriptBody = replaceOrThrow(
  appScriptBody,
  `  pane.append(grid(col(6, EXP.attach(card('Ngày ' + dd(di) + ' so với các mốc' + (none ? ' (ngày gần nhất có số liệu)' : ''), '% = tăng giảm của ngày ' + dd(di) + ' so với từng mốc', c1), unit('So sánh cùng kỳ ngày', [{k: 'd', label: 'TH ngày', t: vT}, ...CMPD]))),
    col(6, EXP.attach(card('Lũy kế đến ' + dd(di), 'Kỳ này so với kỳ trước cùng số ngày', h('div', null, h('div', {class: 'legend'}, [['Kỳ trước', 'var(--deemph)'], ['Kỳ này', COL.s1]].map(x => h('span', {class: 'it'}, h('i', {class: 'sw', style: 'background:' + x[1]}), x[0]))), h('div', {class: 'pairs'},
      pair('7 ngày', A.s7, A.p7, '7 ngày trước đó'), pair('Tuần', A.wtd, A.pwtd, 'Cùng kỳ tuần trước'), pair('Tháng', A.mtd, A.pmtd, 'Cùng kỳ tháng trước'), pair('TB ngày', A.avg, A.pavg, 'Bình quân cả tháng trước')))), unit('So sánh lũy kế', CMPM)))));`,
  `  pane.append(EXP.attach(card('Ngày ' + dd(di) + ' so với các mốc' + (none ? ' (ngày gần nhất có số liệu)' : '') + ' · Lũy kế đến ' + dd(di), '% = tăng giảm của ngày ' + dd(di) + ' so với từng mốc · Kỳ này so với kỳ trước cùng số ngày', h('div', {class: 'cmp-split'},
    h('div', {class: 'cmp-col'}, h('div', {class: 'cmp-sub'}, 'Ngày ' + dd(di) + ' so với các mốc'), c1),
    h('div', {class: 'cmp-col'}, h('div', {class: 'cmp-sub'}, 'Lũy kế đến ' + dd(di)), h('div', {class: 'legend'}, [['Kỳ trước', 'var(--deemph)'], ['Kỳ này', COL.s1]].map(x => h('span', {class: 'it'}, h('i', {class: 'sw', style: 'background:' + x[1]}), x[0]))), h('div', {class: 'pairs'},
      pair('7 ngày', A.s7, A.p7, '7 ngày trước đó'), pair('Tuần', A.wtd, A.pwtd, 'Cùng kỳ tuần trước'), pair('Tháng', A.mtd, A.pmtd, 'Cùng kỳ tháng trước'), pair('TB ngày', A.avg, A.pavg, 'Bình quân cả tháng trước')))
  ), {cls: 'mb'}), unit('So sánh ngày & lũy kế', [{k: 'd', label: 'TH ngày', t: vT}, ...CMPD, ...CMPM])));`,
  'Combine Day vs reference days and To date into one card',
);

// Move "Kết quả theo bưu cục" (Result by post office) above "Kết quả theo kênh" (Result by channel)
const channelStart = appScriptBody.indexOf("  const r1 = CHN.map(");
const agentStart = appScriptBody.indexOf("  viewAgentDay(pane, R, none, dd, mon, vt, spec);");
if (channelStart === -1 || agentStart === -1 || agentStart <= channelStart) {
  throw new Error('Expected channel/agent blocks not found for Today card reorder');
}
const channelBlock = appScriptBody.slice(channelStart, agentStart).trimEnd();

const agentBlock = `  viewAgentDay(pane, R, none, dd, mon, vt, spec);`;

const branchBlock = `  const r2 = []; for (let b = 0; b < NB; b++) { const r = row(o => o[2] === b && (ST.ch < 0 || o[3] === ST.ch), {b, ch: ST.ch}, {code: BRC(b), name: BRN(b), b}); if (r.mtd > 0 || r.pm > 0) r2.push(r); }
  dataTable(e2, {id: 'tdb' + sx, rows: r2, sort: [sk, -1], limit: 30, noMax: true, onRow: r => setBranch(r.b === ST.b ? -1 : r.b), isSel: r => r.b === ST.b, cols: [{k: 'code', label: 'Chi nhánh', l: true, render: r => h('span', {title: r.name}, h('b', null, r.code), h('span', {class: 'nm'}, ' ' + r.name))}, ...VC], total: () => totRow(row(o => ST.ch < 0 || o[3] === ST.ch, {b: -1, ch: ST.ch}, {}), 'Toàn quốc', 'code')});
  pane.append(EXP.attach(card('Kết quả theo chi nhánh', 'Bấm một chi nhánh để lọc cả trang · ' + hint, e2, {tools: vt(), cls: 'mb'}), () => spec('Kết quả theo chi nhánh', [{k: 'code', label: 'Chi nhánh', nt: 1}, {k: 'name', label: 'Tên', nt: 1}, ...DAYC, ...CMPD, ...MONC, {k: 'gs', label: '± 7 ngày', t: 'pct'}, {k: 'gt', label: '± Lũy kế tháng', t: 'pct'}], r2.slice().sort((x, y) => (x.code === 'MEC') - (y.code === 'MEC') || y.d - x.d), {total: row(o => ST.ch < 0 || o[3] === ST.ch, {b: -1, ch: ST.ch}, {code: 'Toàn quốc', name: ''}), sort: ['d', -1]})));`;

const postOfficeBlock = `  const LV = ['Bưu cục', 'Đại lý', 'Showroom'], r3 = [];
  T.o.forEach((o, i) => { if (o[3] !== TDV.lv || (ST.b >= 0 && o[2] !== ST.b)) return; const pp = T.plan && T.plan.post[o[0]]; if (!(R.mtd[i] > 0) && !pp) return; r3.push(row(x => x === o, {op: o[0]}, {code: o[0], name: o[1] || (pp && pp[2]) || '', br: BRCX(o[2])})); });
  dataTable(e3, {id: 'tdo' + TDV.lv + sx, rows: r3, sort: [sk, -1], limit: 50, search: r => r.code + ' ' + r.name + ' ' + r.br, placeholder: 'Tìm mã hoặc tên điểm…', cols: [{k: 'code', label: LV[TDV.lv], l: true, render: r => h('span', {title: r.name}, h('b', null, r.code), r.name ? h('span', {class: 'nm'}, ' ' + r.name) : null)}, ...(TDV.lv ? VC.filter(c => !['pd', 'hd', 'pm', 'hm', 'hc', 'hf'].includes(c.k)) : VC)]});
  pane.append(EXP.attach(card('Kết quả theo bưu cục', TDV.lv ? 'Kế hoạch đại lý và showroom giao theo chi nhánh, không giao đến từng điểm' : hint, e3, {tools: [...pills(LV.map((l, k) => ({k, label: l})), TDV.lv, k => { TDV.lv = k; redraw(); }), h('span', {style: 'width:10px'}), ...vt()], cls: 'mb'}), () => spec('Kết quả theo ' + ['bưu cục', 'đại lý', 'showroom'][TDV.lv], [{k: 'code', label: 'Mã điểm', nt: 1}, {k: 'name', label: 'Tên', nt: 1}, {k: 'br', label: 'Chi nhánh', nt: 1}, ...DAYC, ...CMPD, ...MONC].filter(c => !TDV.lv || !['pd', 'hd', 'pm', 'hm', 'pc', 'hc', 'hf'].includes(c.k)), r3.slice().sort((x, y) => y.d - x.d), {sort: ['d', -1]})));`;

appScriptBody = replaceOrThrow(
  appScriptBody,
  `${channelBlock}\n${agentBlock}\n${branchBlock}\n${postOfficeBlock}`,
  `${postOfficeBlock}\n${branchBlock}\n${channelBlock}\n${agentBlock}`,
  'Reorder Today cards: Post office -> Branch -> Channel -> Agents',
);

const liveStyles = `
/* Combined comparison card (Day vs reference days + To date) */
.cmp-split { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; align-items: start; }
.cmp-col { min-width: 0; }
.cmp-col + .cmp-col { border-left: 1px solid var(--border); padding-left: 18px; }
.cmp-sub { font-size: 12.5px; font-weight: 600; color: var(--ink2); margin-bottom: 6px; }
@media (max-width: 820px) {
  .cmp-split { grid-template-columns: 1fr; gap: 14px; }
  .cmp-col + .cmp-col { border-left: 0; padding-left: 0; border-top: 1px solid var(--border); padding-top: 14px; }
}

/* Compact header: hide Channel and the Period summary strip, keeping CVT orders & Reset visible */
.top .wrap { padding-top: 8px; padding-bottom: 8px; }
.top .filters { margin-top: 6px; gap: 6px 12px; }
.top .filters > .fg:nth-child(4) { display: none !important; }
.top .ctx { display: none !important; }
@media (min-width: 641px) {
  .top .tabs { margin-top: 6px; margin-bottom: -8px; }
  .top .tab { padding: 8px 12px; }
}
/* iPad / tablet (641px–1180px): ultra-thin 2-row sticky header with collapsible Filters */
@media (min-width: 641px) and (max-width: 1180px) {
  .top .wrap { padding-top: 6px; padding-bottom: 6px; }
  .top .titlebar { flex-wrap: nowrap; gap: 6px; }
  .top .titlebar h1 { font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .top .titlebar .sub { display: none !important; }
  .top .titlebar .btn, .top .titlebar .lang button { padding: 4px 8px; font-size: 11.5px; white-space: nowrap; }
  .top .fbtn { display: inline-flex !important; align-items: center; }
  .top .filters { display: none; margin-top: 6px; padding-top: 6px; border-top: 1px solid rgba(255,255,255,.12); }
  .top.fopen .filters { display: flex; flex-wrap: nowrap; overflow-x: auto; gap: 10px; scrollbar-width: none; }
  .top.fopen .filters::-webkit-scrollbar { display: none; }
  .top.fopen .filters .fg { flex-wrap: nowrap; flex: none; }
  .top .tabs { margin-top: 4px; margin-bottom: -6px; }
  .top .tab { padding: 7px 10px; font-size: 12.5px; white-space: nowrap; }
}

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
@media (max-width: 640px) {
  #mfe-live-bar {
    left: 10px;
    right: 10px;
    bottom: calc(58px + env(safe-area-inset-bottom));
    justify-content: space-between;
    padding: 6px 10px;
    gap: 6px;
    font-size: 11px;
    z-index: 55;
  }
  #mfe-live-status, #mfe-live-countdown {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  #mfe-live-bar button {
    flex-shrink: 0;
    padding: 4px 9px;
    font-size: 11px;
  }
  main {
    padding-bottom: calc(120px + env(safe-area-inset-bottom)) !important;
  }
}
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
  <button id="mfe-live-logout-btn" title="Sign out of dashboard">Sign out</button>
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
  const logoutBtn = document.getElementById('mfe-live-logout-btn');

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
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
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
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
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

  if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
      logoutBtn.disabled = true;
      try {
        await fetch('/auth/logout', { method: 'POST' });
      } finally {
        window.location.href = '/login';
      }
    });
  }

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
