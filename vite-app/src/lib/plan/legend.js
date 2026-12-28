// ============================================================
//  plan/legend.js: the key to a sheet. It lists only what is really drawn on that sheet, so it never explains a
//  symbol that is not there and never leaves one out.
// ============================================================
import { C, CABLES, SYMBOLS, SYMBOL_GROUPS, COVERAGE, FS, isVisible, ALL_LAYERS, coverageR, zoneStyle, mmPerM } from './model.js';
import { symbolShapes, placeShapes } from './symbols.js';
import { sharedEdges } from './geom.js';

const KIND_WORDS = { smoke: 'smoke', heat: 'heat', multi: 'multi-sensor', mcp: 'call point' };

// Rows of the key: { icon: { t, k, ... }, text }
//   o: layers, coverage (false | true | 'all'), numbers, zones ('lines' | 'fills' | 'both' | 'none')
export function legendRows(doc, o = {}) {
  const L = o.layers || ALL_LAYERS;
  const objs = doc.objs.filter(ob => isVisible(ob, L));
  const rows = [];
  const used = new Set(objs.filter(ob => ob.t === 'sym').map(ob => ob.k));
  SYMBOL_GROUPS.forEach(g => g.keys.filter(k => used.has(k)).forEach(k => rows.push({ icon: { t: 'sym', k }, text: SYMBOLS[k].label })));
  if (o.numbers !== false && objs.some(ob => ob.t === 'sym' && SYMBOLS[ob.k].numbered && ob.num)) rows.push({ icon: { t: 'badge' }, text: 'Device number (see the device list)' });
  const zones = objs.filter(ob => ob.t === 'zone');
  // lines are drawn between two zones only (or round a zone that asks for its whole outline), so one zone alone has none
  if (zones.length && (o.zones || 'lines') === 'lines' && (zones.some(z => z.edge === 'all') || sharedEdges(zones.filter(z => z.edge !== 'all').map(z => z.pts)).length)) rows.push({ icon: { t: 'zoneline' }, text: 'Zone boundary' });
  ['std', 'enh', 'data', 'mains', 'aov'].forEach(k => { if (objs.some(ob => ob.t === 'cab' && ob.k === k)) rows.push({ icon: { t: 'cab', k }, text: CABLES[k].label }); });
  if (objs.some(ob => ob.t === 'txt' && ob.style === 'exit')) rows.push({ icon: { t: 'exit' }, text: 'Entrance or fire exit' });
  if (o.coverage && mmPerM(doc) > 0) {
    const seen = new Set();
    objs.filter(ob => ob.t === 'sym' && SYMBOLS[ob.k].cov && (o.coverage === 'all' ? ob.k !== 'mcp' : ob.cov)).forEach(ob => {
      const kind = SYMBOLS[ob.k].cov, r = coverageR(ob), key = kind + r;
      if (seen.has(key)) return;
      seen.add(key);
      const typical = Math.abs(r - COVERAGE[kind]) < 1e-9;
      rows.push({ icon: { t: 'cov', k: kind }, text: 'Coverage circle, ' + KIND_WORDS[kind] + ' ' + r + ' m (' + (typical ? 'typical' : 'set for this site') + ')' });
    });
  }
  return rows;
}

// One row per zone, for the zone plan
export function zoneRows(doc, layers) {
  const L = layers || ALL_LAYERS, seen = new Map();
  doc.objs.filter(ob => ob.t === 'zone' && isVisible(ob, L)).forEach(z => { if (!seen.has(z.z) || (!seen.get(z.z) && z.name)) seen.set(z.z, z.name || ''); });
  return [...seen.entries()].sort((a, b) => a[0] - b[0]).map(([n, name]) => ({ icon: { t: 'zone', z: n }, text: 'Zone ' + n + (name ? ' \u2014 ' + name : '') }));
}

// Shapes (mm) for the icon column of the key: row i is rowMm tall, the column is wMm wide
export function legendItems(rows, rowMm, wMm, R = 1.85) {
  const items = [];
  rows.forEach((r, i) => {
    const cy = (i + 0.5) * rowMm, cx = wMm / 2, ic = r.icon;
    if (ic.t === 'sym') {
      const small = ic.k === 'vent' ? { w: Math.min(wMm - 2, 7), h: 4.2 } : {};
      placeShapes(symbolShapes(ic.k, R, small), cx, cy, 0).forEach(s => items.push(s));
    } else if (ic.t === 'cab') {
      const c = CABLES[ic.k];
      items.push({ k: 'poly', pts: [[1, cy], [wMm - 1, cy]], close: false, stroke: c.color, sw: c.w, dash: c.dash.length ? c.dash.map(v => v * 0.8) : null, cap: c.dash.length ? 'butt' : 'round' });
    } else if (ic.t === 'zoneline') {
      items.push({ k: 'poly', pts: [[1, cy], [wMm - 1, cy]], close: false, stroke: C.zoneLine, sw: 0.55, dash: [3.2 * 0.7, 1.1 * 0.7, 0.7 * 0.7, 1.1 * 0.7], cap: 'butt' });
    } else if (ic.t === 'cov') {
      const heat = ic.k === 'heat', mcp = ic.k === 'mcp';
      items.push({ k: 'circle', x: cx, y: cy, r: R * 1.05, fill: heat ? C.heatCov : mcp ? C.mcpCov : C.smokeCov, stroke: heat ? C.heatLine : mcp ? C.mcpLine : C.smokeLine, sw: 0.25, dash: mcp ? [1, 0.8] : null });
    } else if (ic.t === 'badge') {
      items.push({ k: 'rect', x: cx - 2.6, y: cy - 1.7, w: 5.2, h: 3.4, rr: 1.1, fill: '#fff', stroke: C.dred, sw: 0.2 });
      items.push({ k: 'glyph', s: '12', x: cx, y: cy, size: FS.badge, fill: C.dred, weight: 700 });
    } else if (ic.t === 'zone') {
      const st = zoneStyle(ic.z), w = Math.min(9, wMm - 2), h = Math.min(6, rowMm * 0.72);
      items.push({ k: 'rect', x: cx - w / 2, y: cy - h / 2, w, h, fill: st.fill });
      items.push({ k: 'rect', x: cx - w / 2, y: cy - h / 2, w, h, pattern: { kind: st.pat, color: st.ink } });
      items.push({ k: 'rect', x: cx - w / 2, y: cy - h / 2, w, h, stroke: st.ink, sw: 0.3 });
    } else if (ic.t === 'exit') {
      items.push({ k: 'rect', x: cx - 4.2, y: cy - 1.7, w: 8.4, h: 3.4, rr: 1.0, fill: C.green });
    }
  });
  return items;
}
