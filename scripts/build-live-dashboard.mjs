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
  return src.replace(target, () => replacement);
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
  `"3 tháng gần nhất": ["Last 3 months", "3 ខែចុងក្រោយ"], "Hôm qua": ["Yesterday", "ម្សិលមិញ"], "So sánh ngày & lũy kế": ["Day & cumulative comparisons", "ប្រៀបធៀបថ្ងៃ និងសរុប"], "Báo cáo Express": ["Express Report", "របាយការណ៍ Express"], "Báo cáo Express · Lũy kế tháng": ["Express Report · Month to date", "របាយការណ៍ Express · សរុបខែ"], "Báo cáo Express · Trong ngày": ["Express Report · Daily", "របាយការណ៍ Express · ប្រចាំថ្ងៃ"], "Kết quả chi nhánh theo loại kênh": ["Branch performance by channel", "លទ្ធផលសាខាតាមបណ្តាញ"], "Cả hai": ["Both", "ទាំងពីរ"], "Mở trang riêng →": ["Open full page →", "បើកទំព័រពេញ →"], "Kế hoạch lấy từ báo cáo tháng 12/2026. So sánh cùng số ngày tháng trước. Dấu \\"–\\" là chưa có dữ liệu so sánh hoặc gốc bằng 0. CHA + TBK → CHA · BAT + PAI → BAT · KAM + KEP → KAM": ["Targets are from the December 2026 report. Changes compare the same calendar days last month. A dash marks unavailable comparison data or a zero baseline. CHA + TBK → CHA · BAT + PAI → BAT · KAM + KEP → KAM", "គោលដៅយកពីរបាយការណ៍ខែធ្នូ 2026។ ការប្រៀបធៀបធៀបនឹងថ្ងៃដូចគ្នាខែមុន។ CHA + TBK → CHA · BAT + PAI → BAT · KAM + KEP → KAM"], "KH": ["Target", "គោលដៅ"], "TH": ["Actual", "ជាក់ស្តែង"], "%HT": ["% done", "% សម្រេច"], "± T-1": ["Δ prior mo", "± ខែមុន"], "Bưu cục": ["Post office", "ការិយាល័យប្រៃសណីយ៍"], "Đại lý": ["Agent", "ភ្នាក់ងារ"], "Showroom": ["Showroom", "បន្ទប់តាំងបង្ហាញ"], "Σ · Tổng": ["Σ · Total", "Σ · សរុប"]`,
  'i18n Yesterday + Express Report translations',
);

// 1a. Fallback to T.full when T.cut has no entries for a prior-month day (fixes missing "Tháng trước")
appScriptBody = replaceOrThrow(
  appScriptBody,
  `    const add = (a, map, i) => { for (const x of (map.get(i) || [])) a[x[0]] += x[1 + mi]; return a; };`,
  `    const add = (a, map, i) => { const rows = map.get(i); const srcRows = (rows && rows.length) ? rows : (map === T.cut ? (T.full.get(i) || []) : []); for (const x of srcRows) a[x[0]] += x[1 + mi]; return a; };`,
  'tdCalc fallback to T.full when T.cut is missing a prior-month day',
);

// 1b. Agent range fallback when cut map lacks prior-month day
appScriptBody = replaceOrThrow(
  appScriptBody,
  `      for (const x of ((c ? T.cut : T.full).get(i) || [])) { const o = T.o[x[0]]; if (o[3] !== 1) continue; const e = g(o[0]); e[0] += x[1]; e[1] += x[2] * .15; }
      for (const x of ((c ? G.cut : G.full).get(i) || [])) { const e = g(G.A.o[x[1]][0]); e[2] += x[2]; e[3] += (x[2] - x[3]) * .25 + x[3] * .4; }`,
  `      const tRows = c ? ((T.cut.get(i) && T.cut.get(i).length) ? T.cut.get(i) : (T.full.get(i) || [])) : (T.full.get(i) || []);
      for (const x of tRows) { const o = T.o[x[0]]; if (o[3] !== 1) continue; const e = g(o[0]); e[0] += x[1]; e[1] += x[2] * .15; }
      const gRows = c ? ((G.cut.get(i) && G.cut.get(i).length) ? G.cut.get(i) : (G.full.get(i) || [])) : (G.full.get(i) || []);
      for (const x of gRows) { const e = g(G.A.o[x[1]][0]); e[2] += x[2]; e[3] += (x[2] - x[3]) * .25 + x[3] * .4; }`,
  'agRange fallback to full when cut lacks prior-month day',
);

// 1c. colChart: support absolute delta label (x.da) underneath % growth (x.g)
appScriptBody = replaceOrThrow(
  appScriptBody,
  `    const W = Math.max(60, el.clientWidth || 320), H = o.height || 190, n = items.length, gl = items.some(x => x.g !== undefined), b = o.nolab ? 4 : gl ? 38 : 20, t = 18, ih = H - b - t, bw = W / n, w = Math.min(o.bar || 54, bw * .68);`,
  `    const W = Math.max(60, el.clientWidth || 320), H = o.height || 190, n = items.length, gl = items.some(x => x.g !== undefined), dal = items.some(x => x.da), b = o.nolab ? 4 : dal ? 52 : gl ? 38 : 20, t = 18, ih = H - b - t, bw = W / n, w = Math.min(o.bar || 54, bw * .68);`,
  'colChart bottom margin for absolute delta',
);
appScriptBody = replaceOrThrow(
  appScriptBody,
  `      if (isNum(x.g)) s += \`<text class="cg" x="\${cx}" y="\${t + ih + 31}" text-anchor="middle" style="fill:var(--\${x.g >= 0 ? 'good' : 'bad'})">\${fSgn(x.g)}</text>\`;`,
  `      if (isNum(x.g)) s += \`<text class="cg" x="\${cx}" y="\${t + ih + 30}" text-anchor="middle" style="fill:var(--\${x.g >= 0 ? 'good' : 'bad'})">\${fSgn(x.g)}</text>\`;
      if (x.da) s += \`<text class="cda" x="\${cx}" y="\${t + ih + 44}" text-anchor="middle" style="fill:var(--\${isNum(x.g) ? (x.g >= 0 ? 'good' : 'bad') : 'muted'})">\${esc(x.da)}</text>\`;`,
  'colChart render absolute delta under % growth',
);

// 2. dayCombo: render absolute value labels directly on top of every bar + show plan diff in tooltip
appScriptBody = replaceOrThrow(
  appScriptBody,
  `    const W = Math.max(260, ho.clientWidth || 340), H = 210, n = c.act.length, l = 38, t = 8, b = 22, iw = W - l - 4, ih = H - t - b, bw = iw / n;
    const tk = niceRange(0, Math.max(1, ...[...c.act, ...c.pl, ...c.a7].filter(isNum)), 4), Y = v => t + ih * (1 - v / tk.max), X = i => l + bw * (i + .5);
    let s = \`<svg viewBox="0 0 \${W} \${H}" role="img" aria-label="Thực hiện theo ngày so với kế hoạch">\`;
    tk.ticks.forEach(v => { s += \`<line class="\${v ? 'gl' : 'ax'}" x1="\${l}" x2="\${W - 4}" y1="\${Y(v)}" y2="\${Y(v)}"/><text class="tk" x="\${l - 5}" y="\${Y(v) + 4}" text-anchor="end">\${v >= 1000 ? (v / 1000) + 'K' : fDec(v, v % 1 ? 1 : 0)}</text>\`; });
    c.act.forEach((v, i) => { if (isNum(v)) s += \`<rect x="\${X(i) - bw * .36}" y="\${Y(v)}" width="\${bw * .72}" height="\${Math.max(0, t + ih - Y(v))}" rx="2" style="fill:\${COL.s1}" opacity="\${i === c.cur ? 1 : .55}"/>\`; if (i === 0 || (i + 1) % 5 === 0) s += \`<text class="tk" x="\${X(i)}" y="\${H - 6}" text-anchor="middle">\${i + 1}</text>\`; });`,
  `    const W = Math.max(260, ho.clientWidth || 340), H = 232, n = c.act.length, l = 38, t = 22, b = 22, iw = W - l - 4, ih = H - t - b, bw = iw / n;
    const tk = niceRange(0, Math.max(1, ...[...c.act, ...c.pl, ...c.a7].filter(isNum)), 4), Y = v => t + ih * (1 - v / tk.max), X = i => l + bw * (i + .5);
    let s = \`<svg viewBox="0 0 \${W} \${H}" role="img" aria-label="Thực hiện theo ngày so với kế hoạch">\`;
    tk.ticks.forEach(v => { s += \`<line class="\${v ? 'gl' : 'ax'}" x1="\${l}" x2="\${W - 4}" y1="\${Y(v)}" y2="\${Y(v)}"/><text class="tk" x="\${l - 5}" y="\${Y(v) + 4}" text-anchor="end">\${v >= 1000 ? (v / 1000) + 'K' : fDec(v, v % 1 ? 1 : 0)}</text>\`; });
    const maxV = Math.max(0, ...c.act.filter(isNum));
    c.act.forEach((v, i) => {
      if (isNum(v)) {
        s += \`<rect x="\${X(i) - bw * .36}" y="\${Y(v)}" width="\${bw * .72}" height="\${Math.max(0, t + ih - Y(v))}" rx="2" style="fill:\${COL.s1}" opacity="\${i === c.cur ? 1 : .55}"/>\`;
        const showLab = v > 0 && (bw >= 17 || i === c.cur || v === maxV || i % 2 === 0);
        if (showLab) {
          const fullStr = c.F(v);
          const lbl = bw >= 34 ? fullStr : (fullStr.length <= 5 ? fullStr : (c.isUsd ? '$' : '') + fCompact(v));
          s += \`<text class="dcb\${i === c.cur ? ' cur' : ''}" x="\${X(i)}" y="\${Math.max(10, Y(v) - 4)}" text-anchor="middle">\${esc(lbl)}</text>\`;
        }
      }
      if (i === 0 || (i + 1) % 5 === 0) s += \`<text class="tk" x="\${X(i)}" y="\${H - 6}" text-anchor="middle">\${i + 1}</text>\`;
    });`,
  'dayCombo absolute labels on bars',
);
appScriptBody = replaceOrThrow(
  appScriptBody,
  `later(() => dayCombo(cEl, {act, a7, pl, F, cur: di - R.first, title: i => 'Ngày ' + (i + 1) + '/' + mon}));`,
  `later(() => dayCombo(cEl, {act, a7, pl, F, isUsd: !!mi, cur: di - R.first, title: i => 'Ngày ' + (i + 1) + '/' + mon}));`,
  'dayCombo pass isUsd flag',
);

// 6. Kênh Agent: show absolute delta alongside % in .dl3 (both Số đơn and Số điểm)
appScriptBody = replaceOrThrow(
  appScriptBody,
  `    h('div', {class: 'dl3'}, h('span', null, 'Tăng giảm'), refs.map(r => h('span', null, r[0])), h('span', null, 'Số đơn'), refs.map(r => deltaEl(r[1] ? g((r[2] || cur)[n], r[1][n]) : NaN, true)), h('span', null, 'Số điểm'), refs.map(r => deltaEl(r[1] ? g((r[2] || cur)[p], r[1][p]) : NaN, true))));`,
  `    h('div', {class: 'dl3'},
      h('span', null, 'Tăng giảm'), refs.map(r => h('span', null, r[0])),
      h('span', null, 'Số đơn'), refs.map(r => { const cv = (r[2] || cur)[n], bv = r[1] ? r[1][n] : NaN, df = isNum(bv) ? cv - bv : NaN; return h('span', {class: 'dabs'}, deltaEl(isNum(bv) ? g(cv, bv) : NaN, true), isNum(df) ? h('span', {class: 'abs-sub ' + (df > 0 ? 'up' : df < 0 ? 'dn' : 'flat')}, (df >= 0 ? '+' : '−') + fInt(Math.abs(df))) : null); }),
      h('span', null, 'Số điểm'), refs.map(r => { const cv = (r[2] || cur)[p], bv = r[1] ? r[1][p] : NaN, df = isNum(bv) ? cv - bv : NaN; return h('span', {class: 'dabs'}, deltaEl(isNum(bv) ? g(cv, bv) : NaN, true), isNum(df) ? h('span', {class: 'abs-sub ' + (df > 0 ? 'up' : df < 0 ? 'dn' : 'flat')}, (df >= 0 ? '+' : '−') + fInt(Math.abs(df))) : null); })
    ));`,
  'Agent tiles absolute delta next to %',
);

// 1d. Ngày so với các mốc + Lũy kế đến DD/MM: show absolute delta next to %
appScriptBody = replaceOrThrow(
  appScriptBody,
  `  later(() => colChart(c1, [{l: dd(di), v: A.d, c: COL.s8, t: F(A.d), g: NaN}, {l: 'Hôm trước', v: A.d1, g: G(A.d, A.d1)}, {l: 'Tuần trước', v: A.d7, g: G(A.d, A.d7)}, {l: 'Tháng trước', v: A.dm, g: G(A.d, A.dm)}, {l: 'TB 7 ngày', v: A.a7, g: G(A.d, A.a7)}].map(x => ({c: 'var(--deemph)', t: F(x.v), ...x})), {height: 210}));
  const pair = (lb, cur, b, hint) => { const e = h('div'); later(() => colChart(e, [{v: b, c: 'var(--deemph)', t: F(b), tc: (mi ? '$' : '') + fCompact(b)}, {v: cur, c: COL.s1, t: F(cur), tc: (mi ? '$' : '') + fCompact(cur)}], {height: 130, bar: 46, nolab: 1})); return h('div', {class: 'pair'}, h('div', {class: 'ph'}, h('span', {class: 'lb'}, lb), deltaEl(G(cur, b), true)), e, h('div', {class: 'sub'}, hint)); };`,
  `  const absEl = (curV, baseV) => { if (!isNum(curV) || !isNum(baseV)) return null; const df = curV - baseV; return h('span', {class: 'abs-sub ' + (df > 0 ? 'up' : df < 0 ? 'dn' : 'flat')}, abs(curV, baseV)); };
  later(() => colChart(c1, [
    {l: dd(di), v: A.d, c: COL.s8, t: F(A.d), g: NaN, da: ''},
    {l: 'Hôm trước', v: A.d1, g: G(A.d, A.d1), da: isNum(A.d) && isNum(A.d1) ? abs(A.d, A.d1) : ''},
    {l: 'Tuần trước', v: A.d7, g: G(A.d, A.d7), da: isNum(A.d) && isNum(A.d7) ? abs(A.d, A.d7) : ''},
    {l: 'Tháng trước', v: A.dm, g: G(A.d, A.dm), da: isNum(A.d) && isNum(A.dm) ? abs(A.d, A.dm) : ''},
    {l: 'TB 7 ngày', v: A.a7, g: G(A.d, A.a7), da: isNum(A.d) && isNum(A.a7) ? abs(A.d, A.a7) : ''}
  ].map(x => ({c: 'var(--deemph)', t: F(x.v), ...x})), {height: 228}));
  const pair = (lb, cur, b, hint) => { const e = h('div'); later(() => colChart(e, [{v: b, c: 'var(--deemph)', t: F(b), tc: (mi ? '$' : '') + fCompact(b)}, {v: cur, c: COL.s1, t: F(cur), tc: (mi ? '$' : '') + fCompact(cur)}], {height: 130, bar: 46, nolab: 1})); return h('div', {class: 'pair'}, h('div', {class: 'ph'}, h('span', {class: 'lb'}, lb), deltaEl(G(cur, b), true), absEl(cur, b)), e, h('div', {class: 'sub'}, hint)); };`,
  'Day vs reference days + To date pairs absolute deltas',
);

// 3 & 4. Kết quả theo bưu cục & Kết quả theo chi nhánh: visible absolute deltas next to every % in VC
appScriptBody = replaceOrThrow(
  appScriptBody,
  `  const gc = (k, lb, t, b, cur) => ({k, label: lb, title: t, render: r => { const e = deltaEl(r[k], true); e.title = abs(r[cur || 'd'], r[b]) + ' (' + F(r[b]) + ')'; return e; }});
  const VC = TDV.view === 'day' ? [{k: 'pd', label: 'KH ngày', fmt: F}, {k: 'd', label: 'TH ngày', fmt: v => h('b', null, F(v))}, {k: 'hd', label: '%HT', render: r => pctCell(r.hd)},
      gc('g1', '± Ngày', 'So với hôm trước', 'd1'), gc('g7', '± Tuần', 'So với cùng thứ tuần trước', 'd7'), gc('gm', '± Tháng', 'So với cùng ngày tháng trước', 'dm'), {k: 'a7', label: 'TB 7 ngày', fmt: F}, gc('ga', '± TB 7 ngày', 'So với trung bình 7 ngày trước đó', 'a7')]
    : [{k: 'pm', label: 'KH tháng', fmt: F}, {k: 'mtd', label: 'TH lũy kế', fmt: v => h('b', null, F(v))}, {k: 'hm', label: '%HT tháng', render: r => pctCell(r.hm)}, {k: 'hc', label: '%HT lũy kế', title: 'Lũy kế so với kế hoạch lũy kế đến ngày', render: r => pctCell(r.hc)},
      {k: 'avg', label: 'TB ngày', title: 'Trung bình mỗi ngày từ đầu tháng', fmt: F}, gc('gs', '± 7 ngày', '7 ngày gần nhất so với 7 ngày trước đó', 'p7', 's7'), gc('gw', '± Tuần', 'Lũy kế tuần so với cùng kỳ tuần trước', 'pwtd', 'wtd'), gc('gt', '± Tháng', 'Lũy kế so với cùng số ngày tháng trước', 'pmtd', 'mtd'), {k: 'fc', label: 'Dự báo tháng', fmt: v => h('b', null, F(v))}, {k: 'hf', label: '%HT dự báo', render: r => pctCell(r.hf)}];`,
  `  const pctAbs = (v, curV, planV) => { if (!isNum(v)) return '–'; return h('span', {class: 'dabs'}, pctCell(v), isNum(curV) && isNum(planV) ? absEl(curV, planV) : null); };
  const gc = (k, lb, t, b, cur) => ({k, label: lb, title: t, render: r => { const cv = r[cur || 'd'], bv = r[b]; const w = h('span', {class: 'dabs', title: abs(cv, bv) + ' (' + F(bv) + ')'}, deltaEl(r[k], true), isNum(cv) && isNum(bv) ? absEl(cv, bv) : null); return w; }});
  const VC = TDV.view === 'day' ? [{k: 'pd', label: 'KH ngày', fmt: F}, {k: 'd', label: 'TH ngày', fmt: v => h('b', null, F(v))}, {k: 'hd', label: '%HT', render: r => pctAbs(r.hd, r.d, r.pd)},
      gc('g1', '± Ngày', 'So với hôm trước', 'd1'), gc('g7', '± Tuần', 'So với cùng thứ tuần trước', 'd7'), gc('gm', '± Tháng', 'So với cùng ngày tháng trước', 'dm'), {k: 'a7', label: 'TB 7 ngày', fmt: F}, gc('ga', '± TB 7 ngày', 'So với trung bình 7 ngày trước đó', 'a7')]
    : [{k: 'pm', label: 'KH tháng', fmt: F}, {k: 'mtd', label: 'TH lũy kế', fmt: v => h('b', null, F(v))}, {k: 'hm', label: '%HT tháng', render: r => pctAbs(r.hm, r.mtd, r.pm)}, {k: 'hc', label: '%HT lũy kế', title: 'Lũy kế so với kế hoạch lũy kế đến ngày', render: r => pctAbs(r.hc, r.mtd, r.pc)},
      {k: 'avg', label: 'TB ngày', title: 'Trung bình mỗi ngày từ đầu tháng', fmt: F}, gc('gs', '± 7 ngày', '7 ngày gần nhất so với 7 ngày trước đó', 'p7', 's7'), gc('gw', '± Tuần', 'Lũy kế tuần so với cùng kỳ tuần trước', 'pwtd', 'wtd'), gc('gt', '± Tháng', 'Lũy kế so với cùng số ngày tháng trước', 'pmtd', 'mtd'), {k: 'fc', label: 'Dự báo tháng', fmt: v => h('b', null, F(v))}, {k: 'hf', label: '%HT dự báo', render: r => pctAbs(r.hf, r.fc, r.pm)}];`,
  'Post office & Branch tables visible absolute deltas',
);

// 5. Kết quả theo kênh: visible absolute deltas next to % in channel tiles
appScriptBody = replaceOrThrow(
  appScriptBody,
  `  r1.forEach(r => tiles.append(h('div', {class: 'cht'}, h('div', {class: 'lb'}, h('i', {style: 'background:' + CHC[r.i]}), r.name), h('div', {class: 'cr'}, ringSvg(isD ? r.hd : r.hf, 66), h('div', null, h('div', {class: 'v'}, F(isD ? r.d : r.mtd)), h('div', {class: 'sub'}, 'Kế hoạch: ', isNum(isD ? r.pd : r.pm) ? F(isD ? r.pd : r.pm) : '–'), isD ? null : h('div', {class: 'sub'}, 'Dự báo: ', F(r.fc)))),
    h('div', {class: 'dl'}, (isD ? [['Ngày', r.g1], ['Tuần', r.g7], ['Tháng', r.gm], ['TB 7 ngày', r.ga]] : [['7 ngày', r.gs], ['Tuần', r.gw], ['Tháng', r.gt]]).map(x => h('div', null, h('span', null, x[0]), deltaEl(x[1], true)))))));`,
  `  r1.forEach(r => tiles.append(h('div', {class: 'cht'}, h('div', {class: 'lb'}, h('i', {style: 'background:' + CHC[r.i]}), r.name), h('div', {class: 'cr'}, ringSvg(isD ? r.hd : r.hf, 66), h('div', null, h('div', {class: 'v'}, F(isD ? r.d : r.mtd)), h('div', {class: 'sub'}, 'Kế hoạch: ', isNum(isD ? r.pd : r.pm) ? F(isD ? r.pd : r.pm) + ' (' + abs(isD ? r.d : r.mtd, isD ? r.pd : r.pm) + ')' : '–'), isD ? null : h('div', {class: 'sub'}, 'Dự báo: ', F(r.fc)))),
    h('div', {class: 'dl'}, (isD ? [['Ngày', r.g1, r.d, r.d1], ['Tuần', r.g7, r.d, r.d7], ['Tháng', r.gm, r.d, r.dm], ['TB 7 ngày', r.ga, r.d, r.a7]] : [['7 ngày', r.gs, r.s7, r.p7], ['Tuần', r.gw, r.wtd, r.pwtd], ['Tháng', r.gt, r.mtd, r.pmtd]]).map(x => h('div', null, h('span', null, x[0]), h('span', {class: 'dl-v'}, deltaEl(x[1], true), absEl(x[2], x[3]))))))));`,
  'Channel tiles absolute deltas next to %',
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
  `${postOfficeBlock}\n${branchBlock}\n${channelBlock}\n${agentBlock}\n  pane.append(buildExpressMatrixCard(R, di, mi, F, TDV.view === 'day' ? 'day' : 'mtd', {inToday: true, vt, redraw}));`,
  'Reorder Today cards + add Item 7 Province x Channel Matrix card',
);

// Add Express Report (Province x Channel) builder + dedicated new tab/page right next to "Trong ngày"
const expressReportCode = `
const EXPV = {mode: 'both'}; // 'both' | 'day' | 'mtd'
function buildExpressMatrixCard(R, di, mi, F, mode, opts = {}) {
  const T = R.T, isDay = mode === 'day', dom = R.dom, mon = +tdStr(di).slice(5, 7);
  const f1 = v => isNum(v) ? fPct(v, 1) : '–';
  const fSgn1 = v => isNum(v) ? (v > 0 ? '+' : v < 0 ? '−' : '') + fPct(Math.abs(v), 1) : '–';
  const fAbs = (a, b) => (isNum(a) && isNum(b)) ? ((a - b >= 0 ? '+' : '−') + F(Math.abs(a - b))) : '';
  const chs = [-1, 0, 1, 2]; // Total (P+A+S), Post office, Agent, Showroom
  const calcCell = (b, ch) => {
    const f = o => (b < 0 ? o[2] < 22 : o[2] === b) && (ch < 0 ? o[3] < 3 : o[3] === ch);
    const a = tdAgg(R, f);
    let tgt = 0;
    if (b < 0) {
      for (let i = 0; i < 22; i++) {
        const p = tdPlan({b: i, ch}, dom, mi, R.cdom);
        const pv = isDay ? p.d : p.m;
        if (isNum(pv)) tgt += pv;
      }
    } else {
      const p = tdPlan({b, ch}, dom, mi, R.cdom);
      tgt = isDay ? p.d : p.m;
    }
    const act = isDay ? a.d : a.mtd;
    const prev = isDay ? a.dm : a.pmtd;
    const pct = ratio(act, tgt);
    const chg = prev > 0 ? growth(act, prev) : NaN;
    return {tgt, act, prev, pct, chg};
  };
  const totRec = {code: 'Σ', name: 'Tổng', isTot: true, cells: chs.map(ch => calcCell(-1, ch))};
  const provRows = [];
  for (let b = 0; b < Math.min(22, NB); b++) {
    provRows.push({code: BRC(b), name: BRN(b), b, cells: chs.map(ch => calcCell(b, ch))});
  }
  const allRows = [totRec, ...provRows];
  const pctCls = v => !isNum(v) ? '' : v >= 1 ? 'exp-hi' : v >= 0.8 ? 'exp-mid' : 'exp-lo';
  const chgCls = v => !isNum(v) ? '' : v >= 0 ? 'exp-up' : 'exp-dn';

  const tbl = h('table', {class: 'exp-tbl'},
    h('thead', null,
      h('tr', null,
        h('th', {rowspan: 2, class: 'exp-prov'}, 'Chi nhánh'),
        h('th', {colspan: 4, class: 'exp-grp'}, 'Tổng'),
        h('th', {colspan: 4, class: 'exp-grp'}, 'Bưu cục'),
        h('th', {colspan: 4, class: 'exp-grp'}, 'Đại lý'),
        h('th', {colspan: 4, class: 'exp-grp'}, 'Showroom')
      ),
      h('tr', null,
        ...chs.flatMap((_, gi) => [
          h('th', {class: gi > 0 ? 'exp-sep' : ''}, 'KH'),
          h('th', null, 'TH'),
          h('th', null, '%HT'),
          h('th', null, '± T-1')
        ])
      )
    ),
    h('tbody', null,
      allRows.map(r => h('tr', {class: r.isTot ? 'exp-tot' : (ST.b === r.b ? 'exp-sel' : ''), onclick: r.isTot ? null : () => { if (opts.inToday) setBranch(r.b === ST.b ? -1 : r.b); }},
        h('td', {class: 'exp-prov'},
          r.isTot
            ? h('span', null, h('b', null, 'Σ · Tổng'))
            : h('span', null, h('b', null, r.code), h('span', {class: 'exp-dot'}, ' · '), h('span', {class: 'exp-nm'}, r.name))
        ),
        ...r.cells.flatMap((c, gi) => {
          const absTxt = isNum(c.chg) ? fAbs(c.act, c.prev) : '';
          return [
            h('td', {class: 'num' + (gi > 0 ? ' exp-sep' : '')}, isNum(c.tgt) && c.tgt > 0 ? F(c.tgt) : '–'),
            h('td', {class: 'num exp-act'}, isNum(c.act) ? F(c.act) : '–'),
            h('td', {class: 'num exp-pct ' + pctCls(c.pct), title: isNum(c.tgt) ? fAbs(c.act, c.tgt) : ''}, f1(c.pct)),
            h('td', {class: 'num exp-chg ' + chgCls(c.chg), title: isNum(c.prev) ? (fAbs(c.act, c.prev) + ' (T-1: ' + F(c.prev) + ')') : ''},
              h('div', {class: 'exp-cv'}, fSgn1(c.chg)),
              absTxt ? h('div', {class: 'exp-ca'}, absTxt) : null
            )
          ];
        })
      ))
    )
  );

  const titleText = isDay ? 'Báo cáo Express · Trong ngày' : 'Báo cáo Express · Lũy kế tháng';
  const asofStr = T.asof || tdStr(di);
  const subText = (mi ? 'Doanh thu nhận chưa VAT' : 'Sản lượng đơn nhận') + ' · ' + tdStr(di) + ' · Toàn quốc · ' + asofStr;
  const headerTools = [];
  if (opts.inToday) {
    headerTools.push(...opts.vt());
    headerTools.push(h('button', {class: 'btn exp-open-btn', onclick: () => { ST.tab = 'express'; renderAll(); window.scrollTo({top: 0}); }}, 'Mở trang riêng →'));
  }

  const wrap = h('div', {class: 'card exp-card mb'},
    h('div', {class: 'exp-hdr'},
      h('div', null,
        h('h3', {class: 'exp-title'}, titleText),
        h('div', {class: 'exp-sub'}, subText)
      ),
      headerTools.length ? h('div', {class: 'tools exp-tools'}, ...headerTools) : null
    ),
    h('div', {class: 'tw exp-tw'}, tbl),
    h('div', {class: 'exp-foot'}, 'Kế hoạch lấy từ báo cáo tháng 12/2026. So sánh cùng số ngày tháng trước. Dấu "–" là chưa có dữ liệu so sánh hoặc gốc bằng 0. CHA + TBK → CHA · BAT + PAI → BAT · KAM + KEP → KAM')
  );

  const vT = mi ? 'usd' : 'int';
  const chNames = ['Tổng', 'Bưu cục', 'Đại lý', 'Showroom'];
  const expCols = [
    {k: 'code', label: 'Mã', nt: 1},
    {k: 'name', label: 'Chi nhánh', nt: 1},
    ...chNames.flatMap((cn, i) => [
      {k: 't' + i, label: cn + ' - KH', t: vT},
      {k: 'a' + i, label: cn + ' - TH', t: vT},
      {k: 'p' + i, label: cn + ' - %HT', t: 'pct'},
      {k: 'g' + i, label: cn + ' - ± T-1', t: 'pct'},
      {k: 'd' + i, label: cn + ' - Chênh tuyệt đối', t: vT}
    ])
  ];
  const mapRow = r => {
    const o = {code: r.code, name: r.name};
    r.cells.forEach((c, i) => {
      o['t' + i] = c.tgt;
      o['a' + i] = c.act;
      o['p' + i] = c.pct;
      o['g' + i] = c.chg;
      o['d' + i] = (isNum(c.act) && isNum(c.prev) && c.prev > 0) ? (c.act - c.prev) : NaN;
    });
    return o;
  };
  const fdate = tdStr(di).split('-').reverse().join('/');
  return EXP.attach(wrap, () => ({
    title: titleText,
    note: subText,
    file: fdate,
    cols: expCols,
    rows: provRows.map(mapRow),
    total: mapRow(totRec),
    sort: ['a0', -1]
  }));
}

function viewExpressReport(pane) {
  const T = TD(); if (!T) { pane.append(card('Chưa có dữ liệu ngày', '', null)); return; }
  const today = tdToday(), sel = TDV.day < 0 ? today : TDV.day, none = sel > T.last, di = none ? T.last : sel, mi = TDV.met === 'n' ? 0 : 1, F = mi ? fUsd : fInt, R = tdCalc(di, mi);
  const dd = i => tdStr(i).split('-').reverse().slice(0, 2).join('/'), redraw = () => renderTab('express');
  const mStart = D.dayM.indexOf(NM - 1), days = []; if (today > T.last) days.push(today); for (let i = T.last; i >= mStart; i--) days.push(i);
  pane.append(h('div', {class: 'tdbar'},
    h('div', {class: 'tdt'},
      h('b', null, 'Báo cáo Express · Kết quả chi nhánh theo loại kênh'),
      h('span', null, tdWd(sel) + ' · ' + dd(di) + '/' + tdStr(di).slice(0, 4)),
      h('span', {class: 'tag'}, none ? 'chưa có số liệu, lũy kế đến ' + dd(T.last) : R.live ? 'số liệu đến ' + T.asof.slice(11) : 'đủ ngày')
    ),
    h('div', {class: 'tools'},
      pills([{k: 'both', label: 'Cả hai'}, {k: 'mtd', label: 'Lũy kế tháng'}, {k: 'day', label: 'Trong ngày'}], EXPV.mode, k => { EXPV.mode = k; redraw(); }),
      h('select', {class: 'sel tdd', 'aria-label': 'Chọn ngày', onchange: e => { TDV.day = +e.target.value; redraw(); }}, days.map(i => { const o = h('option', {value: i}, dd(i) + (i === today ? ' (hôm nay)' : '')); if (i === sel) o.selected = true; return o; })),
      pills([{k: 'n', label: 'Sản lượng'}, {k: 'r', label: 'Doanh thu'}], TDV.met, k => { TDV.met = k; redraw(); })
    )
  ));
  if (EXPV.mode === 'both' || EXPV.mode === 'mtd') {
    pane.append(buildExpressMatrixCard(R, di, mi, F, 'mtd', {}));
  }
  if (EXPV.mode === 'both' || EXPV.mode === 'day') {
    pane.append(buildExpressMatrixCard(R, di, mi, F, 'day', {}));
  }
}
`;

appScriptBody = replaceOrThrow(
  appScriptBody,
  `const TABS = [\n  {id: 'today', label: 'Trong ngày', fn: () => viewToday},`,
  `${expressReportCode}\nconst TABS = [\n  {id: 'today', label: 'Trong ngày', fn: () => viewToday},\n  {id: 'express', label: 'Báo cáo Express', fn: () => viewExpressReport},`,
  'Register dedicated Báo cáo Express tab in TABS',
);

const liveStyles = `
/* Absolute value sub-labels next to % across Today tab */
.dabs { display: inline-flex; flex-direction: column; align-items: flex-end; gap: 1px; line-height: 1.15; }
.dl3 .dabs { align-items: center; }
.dl-v { display: inline-flex; align-items: baseline; gap: 5px; flex-wrap: nowrap; }
.abs-sub { font-size: 10.5px; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; opacity: 0.9; }
.abs-sub.up { color: var(--good); }
.abs-sub.dn { color: var(--bad); }
.abs-sub.flat { color: var(--muted); }
.pair .ph .abs-sub { font-size: 10.5px; margin-top: 1px; }
.chart .cda { font-size: 10.5px; font-weight: 650; font-variant-numeric: tabular-nums; }
.chart .dcb { font-size: 9.5px; font-weight: 650; fill: var(--ink2); font-variant-numeric: tabular-nums; }
.chart .dcb.cur { font-weight: 800; fill: var(--accent-txt); }

/* Express Report (Province x Channel) — matches crimson banner report design */
.exp-card { padding: 0 !important; overflow: hidden; border: 1px solid var(--border); }
.exp-hdr {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  padding: 14px 18px;
  background: linear-gradient(135deg, #9f1b28 0%, #82131e 100%);
  color: #ffffff;
}
.exp-title { margin: 0 !important; font-size: 18px !important; font-weight: 750; color: #ffffff !important; letter-spacing: -0.01em; }
.exp-title::before { display: none !important; }
.exp-sub { font-size: 12px; color: rgba(255, 255, 255, 0.86); margin-top: 3px; }
.exp-tools { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.exp-tools .pill { background: rgba(255,255,255,0.14); color: #fff; border-color: rgba(255,255,255,0.28); }
.exp-tools .pill.on { background: #ffffff; color: #8c1622; border-color: #ffffff; }
.exp-open-btn { background: rgba(255,255,255,0.18) !important; color: #fff !important; border-color: rgba(255,255,255,0.34) !important; font-weight: 600; }
.exp-open-btn:hover { background: rgba(255,255,255,0.28) !important; }
.exp-tw { overflow-x: auto; max-height: none !important; }
.exp-tbl {
  width: 100%; border-collapse: collapse; font-size: 12px;
  font-variant-numeric: tabular-nums; background: var(--surface); color: var(--ink);
}
.exp-tbl th, .exp-tbl td {
  padding: 6px 8px; border-bottom: 1px solid var(--border); white-space: nowrap;
}
.exp-tbl thead tr:first-child th {
  background: #f5f3f2; color: #1f2937; font-weight: 700; text-align: center;
  border-bottom: 1px solid #d6d0ce; font-size: 12px;
}
.exp-tbl thead tr:nth-child(2) th {
  background: #faf8f7; color: #4b5563; font-weight: 650; text-align: right;
  font-size: 11px; border-bottom: 1.5px solid #cbd5e1;
}
.exp-tbl th.exp-prov, .exp-tbl td.exp-prov {
  text-align: left !important; position: sticky; left: 0; z-index: 2;
  background: var(--surface); border-right: 1.5px solid var(--border);
  min-width: 158px;
}
.exp-tbl thead th.exp-prov { background: #f5f3f2; z-index: 3; }
.exp-tbl th.exp-grp { border-left: 1.5px solid #d6d0ce; }
.exp-tbl .exp-sep { border-left: 1.5px solid var(--border); }
.exp-tbl td.num { text-align: right; }
.exp-tbl td.exp-act { font-weight: 650; }
.exp-tbl .exp-dot { color: var(--muted); }
.exp-tbl .exp-nm { color: var(--ink2); font-weight: 450; }
.exp-tbl tbody tr:hover td { filter: brightness(0.97); }
.exp-tbl tr.exp-tot td {
  background: #fef9c3 !important; color: #111827; font-weight: 750;
  border-bottom: 1.5px solid #e5d98a;
}
.exp-tbl tr.exp-tot td.exp-prov { background: #fef9c3 !important; }
.exp-tbl tr.exp-tot td.exp-pct.exp-hi,
.exp-tbl tr.exp-tot td.exp-chg.exp-up { background: #dcfce7 !important; color: #166534; }
.exp-tbl tr.exp-tot td.exp-pct.exp-mid { background: #fef08a !important; color: #854d0e; }
.exp-tbl tr.exp-tot td.exp-pct.exp-lo,
.exp-tbl tr.exp-tot td.exp-chg.exp-dn { background: #fee2e2 !important; color: #991b1b; }
.exp-tbl td.exp-pct { font-weight: 650; }
.exp-tbl td.exp-hi { background: #dcfce7; color: #166534; }
.exp-tbl td.exp-mid { background: #fef9c3; color: #854d0e; }
.exp-tbl td.exp-lo { background: #fee2e2; color: #991b1b; }
.exp-tbl td.exp-up { background: #dcfce7; color: #166534; }
.exp-tbl td.exp-dn { background: #fee2e2; color: #991b1b; }
.exp-tbl .exp-cv { font-weight: 650; line-height: 1.15; }
.exp-tbl .exp-ca { font-size: 9.5px; opacity: 0.82; line-height: 1.1; margin-top: 1px; }
.exp-foot {
  padding: 9px 16px; font-size: 11px; color: var(--muted);
  background: var(--wash); border-top: 1px solid var(--border); line-height: 1.45;
}
html[data-theme="dark"] .exp-tbl thead tr:first-child th,
html[data-theme="dark"] .exp-tbl thead th.exp-prov { background: #262022; color: #f3f4f6; border-color: #3f3638; }
html[data-theme="dark"] .exp-tbl thead tr:nth-child(2) th { background: #201b1c; color: #d1d5db; border-color: #3f3638; }
html[data-theme="dark"] .exp-tbl tr.exp-tot td,
html[data-theme="dark"] .exp-tbl tr.exp-tot td.exp-prov { background: #3d3518 !important; color: #fef08a; }
html[data-theme="dark"] .exp-tbl td.exp-hi,
html[data-theme="dark"] .exp-tbl td.exp-up,
html[data-theme="dark"] .exp-tbl tr.exp-tot td.exp-pct.exp-hi,
html[data-theme="dark"] .exp-tbl tr.exp-tot td.exp-chg.exp-up { background: rgba(22, 163, 74, 0.24) !important; color: #86efac; }
html[data-theme="dark"] .exp-tbl td.exp-mid,
html[data-theme="dark"] .exp-tbl tr.exp-tot td.exp-pct.exp-mid { background: rgba(234, 179, 8, 0.24) !important; color: #fde047; }
html[data-theme="dark"] .exp-tbl td.exp-lo,
html[data-theme="dark"] .exp-tbl td.exp-dn,
html[data-theme="dark"] .exp-tbl tr.exp-tot td.exp-pct.exp-lo,
html[data-theme="dark"] .exp-tbl tr.exp-tot td.exp-chg.exp-dn { background: rgba(220, 38, 38, 0.25) !important; color: #fca5a5; }
.exp-card .exbar { padding: 8px 14px; border-top: 1px solid var(--border); }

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
