#!/usr/bin/env python3
"""Generate an interactive HTML page for manually aligning RWGPS and route sheet cues.

Click-to-pair interface: click an RWGPS cue, then click a sheet cue to link them.
Pre-populated with algorithm's best-effort matches.
Export JSON when done for use by overlay-cues.py.
"""
import importlib.util
import json
from pathlib import Path

RIDE_DIR = Path(__file__).parent.parent / 'rides' / 'vor200'

# Load overlay matching logic
overlay_spec = importlib.util.spec_from_file_location('overlay_cues', Path(__file__).parent / 'overlay-cues.py')
overlay = importlib.util.module_from_spec(overlay_spec)
overlay_spec.loader.exec_module(overlay)

# Load route sheet parser
spec = importlib.util.spec_from_file_location('import_route', Path(__file__).parent / 'import-route.py')
import_route = importlib.util.module_from_spec(spec)
spec.loader.exec_module(import_route)

# Parse both sources
cues = import_route.parse_routesheet((RIDE_DIR / 'routesheet.txt').read_text())
data = json.loads((RIDE_DIR / 'rwgps-route-54614936.json').read_text())
route = data.get('route', data)
auto_cps = route['course_points']

# Run the matching
matches, unmatched_parsed = overlay.match_cues_sequential(cues, auto_cps)
matched_auto = {ai: pi for pi, ai, gap in matches}
matched_parsed = {pi: ai for pi, ai, gap in matches}

# Build two flat lists in route order
rwgps_list = []
for ai, ac in enumerate(auto_cps):
    rwgps_list.append({
        'idx': ai,
        'km': round(ac['d'] / 1000, 2),
        'type': ac['t'],
        'cue': ac['n'],
    })

sheet_list = []
for pi, pc in enumerate(cues):
    sheet_list.append({
        'idx': pi,
        'km': round(pc['distance_km'], 2),
        'type': pc['cue_type'],
        'cue': pc['instruction'],
    })

# Build initial pairs from algorithm matches: { rwgpsIdx: sheetIdx }
initial_pairs = {}
for pi, ai, gap in matches:
    initial_pairs[ai] = pi

embedded_data = json.dumps({
    'rwgps': rwgps_list,
    'sheet': sheet_list,
    'pairs': initial_pairs,
}, indent=None)

html = r'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Cue Alignment — VoR 200k</title>
<style>
:root {
  --bg: #0f0f1a; --panel: #161625; --border: #2a2a3a;
  --text: #d0d0e0; --dim: #666; --accent: #0af;
  --match: #0c6; --warn: #f84; --link: rgba(0,200,100,0.15);
}
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: "SF Mono", "Fira Code", Consolas, monospace; font-size: 12px; background: var(--bg); color: var(--text); overflow: hidden; height: 100vh; }

.header { display: flex; align-items: center; padding: 8px 16px; background: var(--panel); border-bottom: 1px solid var(--border); gap: 12px; }
.header h1 { font-size: 14px; color: var(--accent); white-space: nowrap; }
.header button { padding: 4px 10px; border: 1px solid var(--border); background: var(--bg); color: var(--text); border-radius: 4px; cursor: pointer; font-size: 11px; }
.header button:hover { border-color: var(--accent); color: var(--accent); }
.header .stats { margin-left: auto; color: var(--dim); font-size: 11px; }
.header .mode { padding: 3px 8px; border-radius: 3px; font-size: 11px; font-weight: bold; }
.header .mode-idle { background: var(--panel); color: var(--dim); border: 1px solid var(--border); }
.header .mode-picking { background: rgba(0,170,255,0.15); color: var(--accent); border: 1px solid var(--accent); animation: pulse 1s infinite; }
@keyframes pulse { 0%,100%{opacity:1} 50%{opacity:0.7} }

.main { display: flex; height: calc(100vh - 42px); }

/* Panels */
.panel { flex: 1; overflow-y: auto; padding: 0; }
.panel-left { border-right: 1px solid var(--border); }

.panel table { width: 100%; border-collapse: collapse; }
.panel th { position: sticky; top: 0; z-index: 5; background: var(--panel); color: var(--accent); padding: 5px 8px; text-align: left; font-size: 10px; text-transform: uppercase; border-bottom: 2px solid var(--border); }
.panel td { padding: 3px 8px; border-bottom: 1px solid var(--border); cursor: pointer; transition: background 0.1s; }
.panel tr:hover td { background: rgba(255,255,255,0.04); }

.panel tr.paired td { background: var(--link); }
.panel tr.selected td { background: rgba(0,170,255,0.2) !important; outline: none; }
.panel tr.highlight td { background: rgba(255,200,0,0.12) !important; }
.panel tr.pending td { background: rgba(0,170,255,0.08); }

.col-seq { width: 30px; color: var(--dim); text-align: right; font-size: 10px; }
.col-km { width: 55px; text-align: right; }
.col-type { width: 90px; }
.col-cue { max-width: 400px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.col-link { width: 24px; text-align: center; font-size: 10px; }
.col-link .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; }
.dot-matched { background: var(--match); }
.dot-unmatched { background: var(--border); }

/* Type colours */
.t-Left, .t-Sharp-Left, .t-Slight-Left { color: #6cf; }
.t-Right, .t-Sharp-Right, .t-Slight-Right { color: #fa6; }
.t-Straight { color: #8d8; }
.t-Control { color: #f6f; }
.t-Generic { color: #aaa; }

/* Link lines in SVG overlay */
.link-overlay { position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; z-index: 2; }
.link-overlay line { stroke: var(--match); stroke-width: 1; opacity: 0.4; }
.link-overlay line.active { stroke: var(--accent); stroke-width: 2; opacity: 0.8; }

/* Search */
.search { padding: 0 8px; }
.search input { width: 100%; padding: 3px 6px; border: 1px solid var(--border); background: var(--bg); color: var(--text); border-radius: 3px; font-size: 11px; font-family: inherit; }
.search input:focus { border-color: var(--accent); outline: none; }
</style>
</head>
<body>
<div class="header">
  <h1>Cue Alignment</h1>
  <span id="modeLabel" class="mode mode-idle">Click RWGPS cue to start</span>
  <button onclick="clearAll()">Clear All</button>
  <button onclick="resetToAuto()">Reset to Auto</button>
  <button onclick="exportJSON()">Export JSON</button>
  <button onclick="exportCSV()">Export CSV</button>
  <span class="stats" id="stats"></span>
</div>
<div class="main">
  <div class="panel panel-left" id="panelLeft">
    <div class="search"><input id="searchLeft" placeholder="Filter RWGPS..." oninput="filterPanel('left')"></div>
    <table>
      <thead><tr>
        <th class="col-seq">#</th>
        <th class="col-km">km</th>
        <th class="col-type">Type</th>
        <th class="col-cue">RWGPS Cue</th>
        <th class="col-link"></th>
      </tr></thead>
      <tbody id="tbodyLeft"></tbody>
    </table>
  </div>
  <div class="panel panel-right" id="panelRight">
    <div class="search"><input id="searchRight" placeholder="Filter sheet..." oninput="filterPanel('right')"></div>
    <table>
      <thead><tr>
        <th class="col-link"></th>
        <th class="col-seq">#</th>
        <th class="col-km">km</th>
        <th class="col-type">Type</th>
        <th class="col-cue">Route Sheet Cue</th>
      </tr></thead>
      <tbody id="tbodyRight"></tbody>
    </table>
  </div>
</div>

<script>
const DATA = PLACEHOLDER_DATA;
const rwgps = DATA.rwgps;
const sheet = DATA.sheet;

// pairs: rwgpsIdx -> sheetIdx (1:1 mapping)
let pairs = {};
// Reverse map: sheetIdx -> rwgpsIdx
let reversePairs = {};

// State
let mode = 'idle'; // 'idle' | 'picking-sheet'
let selectedRwgps = -1;
let filterLeft = '';
let filterRight = '';

function initPairs() {
  pairs = {};
  reversePairs = {};
  const p = DATA.pairs;
  for (const [ri, si] of Object.entries(p)) {
    const r = parseInt(ri), s = parseInt(si);
    pairs[r] = s;
    reversePairs[s] = r;
  }
}

function setPair(ri, si) {
  // Remove any existing pair for either side
  if (pairs[ri] !== undefined) {
    delete reversePairs[pairs[ri]];
  }
  if (reversePairs[si] !== undefined) {
    delete pairs[reversePairs[si]];
  }
  pairs[ri] = si;
  reversePairs[si] = ri;
}

function removePairByRwgps(ri) {
  if (pairs[ri] !== undefined) {
    delete reversePairs[pairs[ri]];
    delete pairs[ri];
  }
}

function removePairBySheet(si) {
  if (reversePairs[si] !== undefined) {
    delete pairs[reversePairs[si]];
    delete reversePairs[si];
  }
}

function typeCls(t) { return 't-' + t.replace(/ /g, '-'); }
function esc(s) { return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function render() {
  renderLeft();
  renderRight();
  updateStats();
  updateMode();
}

function renderLeft() {
  const tbody = document.getElementById('tbodyLeft');
  const q = filterLeft.toLowerCase();
  let html = '';
  for (let i = 0; i < rwgps.length; i++) {
    const r = rwgps[i];
    if (q && !r.cue.toLowerCase().includes(q) && !r.type.toLowerCase().includes(q) && !r.km.toFixed(2).includes(q)) continue;
    const isPaired = pairs[i] !== undefined;
    const isSelected = i === selectedRwgps;
    const pairedSheet = isPaired ? pairs[i] : -1;
    let cls = '';
    if (isSelected) cls = 'selected';
    else if (isPaired) cls = 'paired';

    html += `<tr class="${cls}" data-ri="${i}" onclick="clickRwgps(${i})" ondblclick="unpairRwgps(${i})">`;
    html += `<td class="col-seq">${i + 1}</td>`;
    html += `<td class="col-km">${r.km.toFixed(2)}</td>`;
    html += `<td class="col-type ${typeCls(r.type)}">${r.type}</td>`;
    html += `<td class="col-cue" title="${esc(r.cue)}">${esc(r.cue)}</td>`;
    html += `<td class="col-link"><span class="dot ${isPaired ? 'dot-matched' : 'dot-unmatched'}"></span></td>`;
    html += `</tr>`;
  }
  tbody.innerHTML = html;
}

function renderRight() {
  const tbody = document.getElementById('tbodyRight');
  const q = filterRight.toLowerCase();
  let html = '';
  for (let i = 0; i < sheet.length; i++) {
    const s = sheet[i];
    if (q && !s.cue.toLowerCase().includes(q) && !s.type.toLowerCase().includes(q) && !s.km.toFixed(2).includes(q)) continue;
    const isPaired = reversePairs[i] !== undefined;
    const isHighlight = mode === 'picking-sheet' && !isPaired;
    let cls = '';
    if (isPaired) cls = 'paired';
    if (isHighlight) cls += ' pending';

    html += `<tr class="${cls}" data-si="${i}" onclick="clickSheet(${i})" ondblclick="unpairSheet(${i})">`;
    html += `<td class="col-link"><span class="dot ${isPaired ? 'dot-matched' : 'dot-unmatched'}"></span></td>`;
    html += `<td class="col-seq">${i + 1}</td>`;
    html += `<td class="col-km">${s.km.toFixed(2)}</td>`;
    html += `<td class="col-type ${typeCls(s.type)}">${s.type}</td>`;
    html += `<td class="col-cue" title="${esc(s.cue)}">${esc(s.cue)}</td>`;
    html += `</tr>`;
  }
  tbody.innerHTML = html;
}

function clickRwgps(ri) {
  if (mode === 'picking-sheet' && ri === selectedRwgps) {
    // Cancel
    mode = 'idle';
    selectedRwgps = -1;
    render();
    return;
  }
  selectedRwgps = ri;
  mode = 'picking-sheet';
  render();
  // Scroll right panel to approximate position
  scrollSheetToKm(rwgps[ri].km);
}

function clickSheet(si) {
  if (mode !== 'picking-sheet') return;
  // Create the pair
  setPair(selectedRwgps, si);
  // Auto-advance to next unpaired RWGPS cue
  let next = selectedRwgps + 1;
  while (next < rwgps.length && pairs[next] !== undefined) next++;
  if (next < rwgps.length) {
    selectedRwgps = next;
    render();
    scrollSheetToKm(rwgps[next].km);
    highlightRwgps(next);
  } else {
    mode = 'idle';
    selectedRwgps = -1;
    render();
  }
}

function unpairRwgps(ri) {
  removePairByRwgps(ri);
  mode = 'idle';
  selectedRwgps = -1;
  render();
}

function unpairSheet(si) {
  removePairBySheet(si);
  render();
}

function scrollSheetToKm(km) {
  // Find the sheet row closest to this km
  const tbody = document.getElementById('tbodyRight');
  const rows = tbody.querySelectorAll('tr');
  let bestRow = null, bestDist = Infinity;
  for (const row of rows) {
    const si = parseInt(row.dataset.si);
    if (isNaN(si)) continue;
    const d = Math.abs(sheet[si].km - km);
    if (d < bestDist) { bestDist = d; bestRow = row; }
  }
  if (bestRow) {
    bestRow.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}

function highlightRwgps(ri) {
  const tbody = document.getElementById('tbodyLeft');
  const row = tbody.querySelector(`tr[data-ri="${ri}"]`);
  if (row) row.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function updateStats() {
  const n = Object.keys(pairs).length;
  document.getElementById('stats').textContent =
    `${n} paired / ${rwgps.length} RWGPS / ${sheet.length} sheet`;
}

function updateMode() {
  const label = document.getElementById('modeLabel');
  if (mode === 'idle') {
    label.textContent = 'Click RWGPS cue to start';
    label.className = 'mode mode-idle';
  } else {
    const r = rwgps[selectedRwgps];
    label.textContent = `Pairing: #${selectedRwgps + 1} ${r.type} @ ${r.km.toFixed(1)}km → click sheet cue`;
    label.className = 'mode mode-picking';
  }
}

function filterPanel(side) {
  if (side === 'left') {
    filterLeft = document.getElementById('searchLeft').value;
  } else {
    filterRight = document.getElementById('searchRight').value;
  }
  render();
}

function clearAll() {
  if (!confirm('Remove all pairs?')) return;
  pairs = {};
  reversePairs = {};
  mode = 'idle';
  selectedRwgps = -1;
  render();
}

function resetToAuto() {
  if (Object.keys(pairs).length > 0 && !confirm('Reset to auto-matched pairs? Manual changes will be lost.')) return;
  initPairs();
  mode = 'idle';
  selectedRwgps = -1;
  render();
}

function exportJSON() {
  // Export as array of {rwgps_idx, sheet_idx} for matched, plus unmatched on each side
  const result = {
    pairs: Object.entries(pairs).map(([ri, si]) => ({
      rwgps_idx: parseInt(ri),
      sheet_idx: parseInt(si),
      rwgps_km: rwgps[parseInt(ri)].km,
      sheet_km: sheet[parseInt(si)].km,
      rwgps_cue: rwgps[parseInt(ri)].cue,
      sheet_cue: sheet[parseInt(si)].cue,
    })).sort((a, b) => a.rwgps_idx - b.rwgps_idx),
    unmatched_rwgps: rwgps.filter((_, i) => pairs[i] === undefined).map(r => ({ idx: r.idx, km: r.km, type: r.type, cue: r.cue })),
    unmatched_sheet: sheet.filter((_, i) => reversePairs[i] === undefined).map(s => ({ idx: s.idx, km: s.km, type: s.type, cue: s.cue })),
  };
  download('cue-alignment.json', JSON.stringify(result, null, 2), 'application/json');
}

function exportCSV() {
  let csv = 'rwgps_idx,rwgps_km,rwgps_type,rwgps_cue,sheet_idx,sheet_km,sheet_type,sheet_cue\n';
  const sorted = Object.entries(pairs).sort((a, b) => parseInt(a[0]) - parseInt(b[0]));
  for (const [ri, si] of sorted) {
    const r = rwgps[parseInt(ri)], s = sheet[parseInt(si)];
    csv += [ri, r.km.toFixed(2), r.type, '"'+r.cue.replace(/"/g,'""')+'"',
            si, s.km.toFixed(2), s.type, '"'+s.cue.replace(/"/g,'""')+'"'].join(',') + '\n';
  }
  download('cue-alignment.csv', csv, 'text/csv');
}

function download(name, content, type) {
  const blob = new Blob([content], {type});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
}

// Keyboard: Escape to cancel selection
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    mode = 'idle';
    selectedRwgps = -1;
    render();
  }
});

initPairs();
render();
</script>
</body>
</html>'''

out = RIDE_DIR / 'cue-alignment.html'
out.write_text(html.replace('PLACEHOLDER_DATA', embedded_data))
print(f'Written {out}')
print(f'  {len(rwgps_list)} RWGPS cues, {len(sheet_list)} sheet cues')
print(f'  {len(matches)} pre-matched pairs')
print(f'  Open in browser: file://{out}')
