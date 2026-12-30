// ============================================================
//  plan/model.js: what a floor plan sheet is made of.
//
//  Pure data and small helpers, no screen or database code, so the editor, the printed pages and the tests all
//  read the same rules. Everything on a sheet is measured in millimetres on the sheet itself (not in metres of the
//  building), so symbols and lines print the same size whatever the scale of the drawing under them. The scale of
//  the drawing (millimetres of sheet for one metre of building) is only used for coverage circles and lengths.
//
//  A "sheet" is the picture frame that is printed on the certificate page, one for each orientation, so what is
//  drawn on the screen is exactly what is printed.
// ============================================================

export const MM_PX = 96 / 25.4;   // CSS pixels in one millimetre

// The drawing area of one sheet in millimetres: the picture frame on the printed page (see pages.js)
export const FRAME = { landscape: { w: 201, h: 120 }, portrait: { w: 195, h: 160 } };

// Colours (the printed pages and the screen use the same ones)
export const C = {
  ink: '#1c1010', red: '#c01818', dred: '#7a1010', teal: '#0b6e8a', green: '#1a6b40', orange: '#c46a10', grey: '#7a6a6a',
  zoneLine: '#8a2a8a', wall: '#3d3535',
  smokeCov: 'rgba(29,78,216,0.07)', smokeLine: 'rgba(29,78,216,0.55)', heatCov: 'rgba(224,136,48,0.16)', heatLine: 'rgba(196,106,16,0.75)',
  mcpCov: 'rgba(192,24,24,0.03)', mcpLine: 'rgba(192,24,24,0.35)',
};

// ── Layers ─────────────────────────────────────────────────────────────────
export const LAYERS = [
  { id: 'fire', label: 'Fire alarm' },
  { id: 'aov', label: 'AOV' },
  { id: 'emerg', label: 'Emergency lighting' },
  { id: 'wiring', label: 'Cables' },
  { id: 'notes', label: 'Notes' },
];
export const ALL_LAYERS = { fire: true, aov: true, emerg: true, wiring: true, notes: true };

// ── Cables: five kinds, told apart by line style AND colour so a black and white print still reads ──
export const CABLES = {
  std:   { label: 'Fire-resistant cable, standard (detector loop)', color: '#c01818', w: 0.35, dash: [], sys: 'fire' },
  enh:   { label: 'Fire-resistant cable, enhanced (sounder circuit)', color: '#7a1010', w: 0.75, dash: [], sys: 'fire' },
  data:  { label: 'Data / interface link', color: '#1d4ed8', w: 0.4, dash: [3.2, 0.9, 0.5, 0.9], sys: 'both' },
  mains: { label: 'Mains supply (230 V)', color: '#1c1010', w: 0.45, dash: [4, 1.4], sys: 'both' },
  aov:   { label: 'AOV control cable', color: '#0b6e8a', w: 0.5, dash: [0.7, 0.9], sys: 'aov' },
};
export const CABLE_ORDER = ['mains', 'data', 'aov', 'std', 'enh'];   // drawing order: the fire-resistant runs sit on top

// ── Zones: a colour and a pattern each, so the zone plan still reads in black and white ──
export const ZONE_STYLES = [
  { fill: '#f4bcbc', pat: 'diag', ink: '#8a1d1d' }, { fill: '#f9d99b', pat: 'dots', ink: '#8a5a00' }, { fill: '#bfe0bf', pat: 'cross', ink: '#1a5a30' },
  { fill: '#bccdf0', pat: 'diag', ink: '#1d3f8a' }, { fill: '#dcc6ee', pat: 'dots', ink: '#5a2a80' }, { fill: '#efe3a0', pat: 'cross', ink: '#6a5a00' },
  { fill: '#f6cfa8', pat: 'cross', ink: '#8a4a10' }, { fill: '#b8e4e0', pat: 'diag', ink: '#0b5a55' }, { fill: '#e6c0d8', pat: 'cross', ink: '#7a2a60' },
  { fill: '#cfe3a0', pat: 'dots', ink: '#4a6a10' }, { fill: '#c9c9e8', pat: 'cross', ink: '#3a3a8a' }, { fill: '#e2d2b4', pat: 'diag', ink: '#6a4a20' },
];
export const zoneStyle = n => ZONE_STYLES[(Math.max(1, Math.floor(Number(n)) || 1) - 1) % ZONE_STYLES.length];

// ── Typical coverage, in metres. Printed with a note that the designer must confirm them: they are for information. ──
export const COVERAGE = { smoke: 7.5, heat: 5.3, multi: 7.5, mcp: 30 };
export const SCALES = [20, 50, 100, 200, 250, 500];   // 1 : n, for a blank sheet

// Text sizes in millimetres (about 7.5 px is 1.98 mm)
export const FS = { badge: 1.98, label: 1.85, cable: 1.72, zone: 3.97, north: 2.38, scale: 1.85, dim: 1.85, text: 2.1 };

// ── Symbols (the drawing of each is in symbols.js) ─────────────────────────
// layer: fire | aov | emerg | both (shows on a fire alarm or an AOV sheet) | notes
// numbered: carries a number that matches a row of the certificate's device list
export const SYMBOLS = {
  smoke:    { label: 'Smoke detector (optical)', layer: 'fire', numbered: true, cov: 'smoke' },
  heat:     { label: 'Heat detector', layer: 'fire', numbered: true, cov: 'heat' },
  multi:    { label: 'Multi-sensor detector', layer: 'fire', numbered: true, cov: 'multi' },
  mcp:      { label: 'Manual call point', layer: 'fire', numbered: true, cov: 'mcp' },
  sounder:  { label: 'Sounder', layer: 'fire', numbered: true },
  beacon:   { label: 'Sounder beacon / visual alarm', layer: 'fire', numbered: true },
  cie:      { label: 'Fire alarm control panel (CIE)', layer: 'both' },
  repeater: { label: 'Repeater panel', layer: 'both' },
  iface:    { label: 'Interface unit', layer: 'both' },
  cu:       { label: 'Consumer unit', layer: 'both' },
  db:       { label: 'Distribution board', layer: 'both' },
  iso:      { label: 'Isolator', layer: 'both' },
  aovp:     { label: 'AOV control panel', layer: 'aov' },
  ffs:      { label: 'Firefighters\u2019 switch (FF)', layer: 'aov' },
  aovsw:    { label: 'AOV manual switch (AM)', layer: 'aov' },
  vent:     { label: 'AOV vent', layer: 'aov', numbered: true, sized: true },
  riser:    { label: 'Cable riser (to another floor)', layer: 'both' },
  emlight:  { label: 'Emergency luminaire', layer: 'emerg' },
  exitsign: { label: 'Exit sign', layer: 'emerg' },
  fdoor:    { label: 'Fire door', layer: 'both' },
};
export const SYMBOL_GROUPS = [
  { label: 'Fire alarm', keys: ['smoke', 'heat', 'multi', 'mcp', 'sounder', 'beacon', 'cie', 'repeater', 'iface'] },
  { label: 'AOV', keys: ['aovp', 'ffs', 'aovsw', 'vent', 'riser'] },
  { label: 'Power and doors', keys: ['cu', 'db', 'iso', 'fdoor'] },
  { label: 'Emergency lighting', keys: ['emlight', 'exitsign'] },
];
export const R_SYMBOL = 2.1;       // symbol radius on the sheet, mm
export const SYMBOL_SIZES = [0.8, 1, 1.3];
// How small and how big a mark, a set of words or a line may be made (1 = the usual size). The person sets any size in between.
export const SIZE_LIMITS = { sym: [0.25, 6], txt: [0.5, 6], line: [0.2, 3] };

// The directions a number or a label can sit in, around its symbol
export const DIRS = { n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0], nw: [-1, -1] };

// What kind of symbol a device in the certificate's list is, guessed from the words (null = not sure).
// On an AOV certificate every row of the list is a vent, whatever it is called (window, roof, louvre, damper ...).
export function guessKind(text, system) {
  if (system === 'aov') return 'vent';
  const t = String(text || '').toLowerCase();
  if (!t.trim()) return null;
  if (/call\s*point|mcp|break\s*glass|manual/.test(t)) return 'mcp';
  if (/beacon|strobe|visual|\bvad\b/.test(t)) return 'beacon';
  if (/sounder|bell|horn|alarm\s*sound/.test(t)) return 'sounder';
  if (/multi|combined|smoke.*heat|heat.*smoke/.test(t)) return 'multi';
  if (/heat|thermal|rate\s*of\s*rise/.test(t)) return 'heat';
  if (/smoke|optical|ionis|ioniz|photo|detector/.test(t)) return 'smoke';
  return null;
}

// ── Helpers ───────────────────────────────────────────────────────────────
// Text made safe to write into a page
export const esc = v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const round = (v, d = 2) => { const f = 10 ** d; return Math.round(v * f) / f; };
export const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const num = (v, d = 0) => (typeof v === 'number' && isFinite(v)) ? v : (Number.isFinite(parseFloat(v)) ? parseFloat(v) : d);

export function uid() {
  const a = new Uint8Array(6);
  (globalThis.crypto || {}).getRandomValues ? crypto.getRandomValues(a) : a.forEach((_, i) => { a[i] = Math.floor(Math.random() * 256); });
  return Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
}

export function frameOf(docOrOrient) {
  const o = typeof docOrOrient === 'string' ? docOrOrient : (docOrOrient && docOrOrient.orient);
  return FRAME[o === 'portrait' ? 'portrait' : 'landscape'];
}

// ── A blank sheet ─────────────────────────────────────────────────────────
export function newDoc(orient = 'landscape', title = '') {
  return { v: 1, orient: orient === 'portrait' ? 'portrait' : 'landscape', title: String(title || ''), bg: null, bgBox: null, scale: null, panelWall: '', objs: [] };
}

// Names for an object that carries a point: where it is, so moving and the editor treat them alike
const POINT_KEYS = ['sym', 'txt', 'north'];
const LINE_KEYS = ['cab', 'zone', 'pen', 'outline'];

const str = (v, max = 200) => String(v == null ? '' : v).slice(0, max);
const pt = (p, fw, fh) => (Array.isArray(p) && isFinite(p[0]) && isFinite(p[1]))
  ? [round(clamp(Number(p[0]), -fw, fw * 2), 2), round(clamp(Number(p[1]), -fh, fh * 2), 2)] : null;

// Whatever came out of the database or a saved copy becomes a sheet the editor and the printer can trust:
// missing parts get their plain defaults, unknown kinds are dropped, numbers are numbers, text is short.
export function cleanDoc(raw) {
  const d = (raw && typeof raw === 'object') ? raw : {};
  const out = newDoc(d.orient, d.title);
  const f = frameOf(out);
  out.title = str(d.title, 120);
  out.panelWall = ['top', 'right', 'bottom', 'left'].includes(d.panelWall) ? d.panelWall : '';
  if (d.bg && typeof d.bg === 'object' && d.bg.src) {
    const b = d.bg;
    out.bg = {
      src: str(b.src, 80), w: Math.max(1, Math.round(num(b.w, 1))), h: Math.max(1, Math.round(num(b.h, 1))),
      rot: [0, 90, 180, 270].includes(num(b.rot)) ? num(b.rot) : 0,
      crop: (b.crop && num(b.crop.w) > 0 && num(b.crop.h) > 0) ? { x: Math.max(0, num(b.crop.x)), y: Math.max(0, num(b.crop.y)), w: num(b.crop.w), h: num(b.crop.h) } : null,
      hide: Array.isArray(b.hide) ? b.hide.slice(0, 4000).filter(r => Array.isArray(r) && r.length === 4 && r.every(isFinite)).map(r => r.map(Number)) : [],
      hideOn: b.hideOn !== false,
      name: str(b.name, 120), origin: ['pdf', 'photo'].includes(b.origin) ? b.origin : '', page: Math.max(0, Math.round(num(b.page, 0))),
      // what the PDF itself says (read when it was brought in): its device labels, its printed scale bar, and picture pixels per mm of its page
      found: Array.isArray(b.found) ? b.found.slice(0, 600).filter(r => Array.isArray(r) && typeof r[0] === 'string' && isFinite(r[1]) && isFinite(r[2])).map(r => [str(r[0], 8), round(num(r[1]), 1), round(num(r[2]), 1), round(num(r[3]), 1)]) : [],
      bar: (b.bar && typeof b.bar === 'object' && isFinite(b.bar.x) && isFinite(b.bar.y) && num(b.bar.l) > 0 && num(b.bar.m) > 0) ? { x: round(num(b.bar.x), 1), y: round(num(b.bar.y), 1), l: round(num(b.bar.l), 1), m: round(num(b.bar.m), 3) } : null,
      ppm: num(b.ppm) > 0 ? round(num(b.ppm), 4) : 0,
    };
    const bb = d.bgBox;
    out.bgBox = (bb && num(bb.w) > 0 && num(bb.h) > 0) ? { x: num(bb.x), y: num(bb.y), w: num(bb.w), h: num(bb.h) } : null;
  }
  if (d.scale && num(d.scale.mmPerM) > 0) {
    const s = d.scale;
    out.scale = { mmPerM: round(num(s.mmPerM), 5), how: ['line', 'preset'].includes(s.how) ? s.how : 'preset' };
    if (s.line && pt(s.line.a, f.w, f.h) && pt(s.line.b, f.w, f.h) && num(s.line.m) > 0) out.scale.line = { a: pt(s.line.a, f.w, f.h), b: pt(s.line.b, f.w, f.h), m: num(s.line.m), ...(s.line.w ? { w: 1 } : {}), ...(s.line.bar ? { bar: 1 } : {}) };   // w: the known length is one of the plan's walls (an older app drops this mark and only shows the pink line while editing)
  }
  const seen = new Set();
  (Array.isArray(d.objs) ? d.objs : []).slice(0, 3000).forEach(o => {
    if (!o || typeof o !== 'object') return;
    let id = str(o.id, 24).replace(/[^\w-]/g, '');
    if (!id || seen.has(id)) id = uid();
    seen.add(id);
    const t = o.t;
    if (t === 'sym') {
      if (!SYMBOLS[o.k]) return;
      const p = pt([o.x, o.y], f.w, f.h); if (!p) return;
      const s = { id, t, k: o.k, x: p[0], y: p[1], rot: num(o.rot) % 360, sz: clamp(num(o.sz, 1), SIZE_LIMITS.sym[0], SIZE_LIMITS.sym[1]) };
      if (['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'].includes(o.lo)) s.lo = o.lo;
      if (['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'].includes(o.ld)) s.ld = o.ld;
      if (o.num != null && o.num !== '' && num(o.num) >= 1) s.num = Math.min(9999, Math.floor(num(o.num)));
      if (o.lab) s.lab = str(o.lab, 60);
      if (o.cov) s.cov = true;
      if (num(o.r) > 0) s.r = clamp(num(o.r), 0.5, 200);
      if (SYMBOLS[o.k].sized) { s.w = clamp(num(o.w, 6), 1, 80); s.h = clamp(num(o.h, 4), 1, 80); }
      if (['fire', 'aov', 'emerg', 'both', 'notes'].includes(o.layer)) s.layer = o.layer;
      if (o.z != null && o.z !== '' && num(o.z) >= 1) s.z = Math.floor(num(o.z));
      out.objs.push(s);
    } else if (LINE_KEYS.includes(t)) {
      const pts = (Array.isArray(o.pts) ? o.pts : []).slice(0, 2000).map(p => pt(p, f.w, f.h)).filter(Boolean);
      if (pts.length < (t === 'zone' || t === 'outline' ? 3 : 2)) return;
      const l = { id, t, pts };
      if (t === 'cab') { l.k = CABLES[o.k] ? o.k : 'std'; if (o.lab) l.lab = str(o.lab, 40); if (['fire', 'aov', 'both'].includes(o.sys)) l.sys = o.sys; if (num(o.labAt) > 0 && num(o.labAt) < 1) l.labAt = round(num(o.labAt), 3); }
      if (t === 'zone') { l.z = Math.max(1, Math.floor(num(o.z, 1))); l.name = str(o.name, 80); if (o.edge === 'all') l.edge = 'all'; const lp = pt(o.lab, f.w, f.h); if (lp) l.lab = lp; }
      if (t === 'pen') { l.col = /^#[0-9a-f]{6}$/i.test(o.col) ? o.col : C.ink; l.w = clamp(num(o.w, 0.5), SIZE_LIMITS.line[0], SIZE_LIMITS.line[1]); if (o.k === 'wall') l.k = 'wall'; }   // a wall is a pen line that can be reshaped; an older app keeps it as a plain line
      if (t === 'outline') l.vis = !!o.vis;
      out.objs.push(l);
    } else if (t === 'txt') {
      const p = pt([o.x, o.y], f.w, f.h); if (!p || !str(o.s).trim()) return;
      out.objs.push({ id, t, x: p[0], y: p[1], s: str(o.s, 120), size: clamp(num(o.size, 1), SIZE_LIMITS.txt[0], SIZE_LIMITS.txt[1]), style: ['label', 'exit', 'plain'].includes(o.style) ? o.style : 'label' });
    } else if (t === 'dim') {
      const a = pt(o.a, f.w, f.h), b = pt(o.b, f.w, f.h); if (!a || !b) return;
      const m = { id, t, a, b }; if (o.lab) m.lab = str(o.lab, 30); out.objs.push(m);
    } else if (t === 'north') {
      const p = pt([o.x, o.y], f.w, f.h); if (!p) return;
      out.objs = out.objs.filter(x => x.t !== 'north');
      out.objs.push({ id, t, x: p[0], y: p[1], rot: num(o.rot) % 360 });
    }
  });
  return out;
}

// ── Layers and visibility ──────────────────────────────────────────────────
// Walls: a pen line marked k:'wall'. A room is a wall whose last point is the first point again, so an older app still draws it closed.
export const isWall = o => !!o && o.t === 'pen' && o.k === 'wall';
export const isClosedWall = o => isWall(o) && o.pts.length >= 4 && dist(o.pts[0], o.pts[o.pts.length - 1]) < 0.01;
export function layerOf(o) {
  if (o.layer) return o.layer;
  if (o.t === 'sym') return SYMBOLS[o.k].layer;
  if (o.t === 'cab') return 'wiring';
  if (o.t === 'zone') return 'both';
  if (o.t === 'north' || o.t === 'outline' || isWall(o)) return 'always';
  return 'notes';
}

export function isVisible(o, L) {
  const l = layerOf(o);
  if (l === 'always') return true;
  if (o.t === 'cab') {
    if (!L.wiring) return false;
    const sys = o.sys || (CABLES[o.k] || {}).sys || 'both';
    return sys === 'both' ? !!(L.fire || L.aov || L.emerg) : !!L[sys];
  }
  if (l === 'both') return !!(L.fire || L.aov);
  return !!L[l];
}

// ── Scale ──────────────────────────────────────────────────────────────────
export const mmPerM = doc => (doc && doc.scale && doc.scale.mmPerM > 0) ? doc.scale.mmPerM : 0;
export function scaleFromLine(a, b, metres, wall = false) {
  const m = Number(metres), d = dist(a, b);
  return (m > 0 && d > 0) ? { mmPerM: round(d / m, 5), how: 'line', line: { a, b, m, ...(wall ? { w: 1 } : {}) } } : null;
}
export function scaleFromRatio(n) { return n > 0 ? { mmPerM: round(1000 / n, 5), how: 'preset' } : null; }
// "1:200", or "" when the scale is not known. k: how much the picture has been enlarged or shrunk to fit a frame
export function scaleRatio(doc, k = 1) {
  const s = mmPerM(doc) * k;
  if (!(s > 0)) return 0;
  const r = 1000 / s;
  return r < 20 ? Math.round(r * 10) / 10 : Math.round(r / (r > 600 ? 50 : r > 200 ? 10 : 5)) * (r > 600 ? 50 : r > 200 ? 10 : 5);
}
export function scaleText(doc, k = 1) { const r = scaleRatio(doc, k); return r ? 'Scale 1:' + r + ' at A4' : 'Scale not set'; }

// A scale-bar length that looks sensible: the largest of 1, 2, 5, 10, 20, 50 m that is at most about 45 mm long
export function barMetres(mmPerMetre) {
  const want = 45 / mmPerMetre;
  for (const m of [100, 50, 20, 10, 5, 2, 1, 0.5]) if (m <= want) return m;
  return 0.5;
}

// ── Placing a background drawing on a sheet ───────────────────────────────
// w, h: size of the picture as it will be drawn (after turning and cropping). Fitted inside the frame, centred.
// Where a point of the stored picture (in picture pixels) lands on the sheet (in mm), after the crop and the turn. null when there is no drawing.
export function bgToSheet(doc, px, py) {
  const bg = doc && doc.bg, bb = doc && doc.bgBox;
  if (!bg || !bb) return null;
  const c = bg.crop || { x: 0, y: 0, w: bg.w, h: bg.h }, u = px - c.x, v = py - c.y, s = bgSize(bg);
  let X = u, Y = v;
  if (bg.rot === 90) { X = c.h - v; Y = u; } else if (bg.rot === 180) { X = c.w - u; Y = c.h - v; } else if (bg.rot === 270) { X = v; Y = c.w - u; }
  return [round(bb.x + X * bb.w / s.w, 3), round(bb.y + Y * bb.h / s.h, 3)];
}
export function fitBox(w, h, frame, margin = 2) {
  const aw = frame.w - 2 * margin, ah = frame.h - 2 * margin;
  const s = Math.min(aw / w, ah / h);
  const bw = w * s, bh = h * s;
  return { x: round((frame.w - bw) / 2, 3), y: round((frame.h - bh) / 2, 3), w: round(bw, 3), h: round(bh, 3) };
}

// The size of a background after turning and cropping, in picture pixels
export function bgSize(bg) {
  const c = bg.crop || { x: 0, y: 0, w: bg.w, h: bg.h };
  return (bg.rot === 90 || bg.rot === 270) ? { w: c.h, h: c.w } : { w: c.w, h: c.h };
}

// Which of the two sheet shapes suits a drawing of this shape better
export function orientFor(w, h) {
  const size = f => { const s = Math.min((f.w - 4) / w, (f.h - 4) / h); return s * s * w * h; };   // how big the drawing comes out on that sheet
  return size(FRAME.landscape) >= size(FRAME.portrait) ? 'landscape' : 'portrait';
}

// ── Device numbers ─────────────────────────────────────────────────────────
export const isNumbered = o => o.t === 'sym' && !!SYMBOLS[o.k].numbered;
// The control panel a zone plan is made for: the fire alarm panel (CIE) or the AOV control panel
export const isPanel = o => !!o && o.t === 'sym' && (o.k === 'cie' || o.k === 'aovp');
export function numbersIn(doc) { return doc.objs.filter(o => isNumbered(o) && o.num).map(o => o.num); }
export function nextNumber(docs, from = 1) {
  const used = new Set();
  (Array.isArray(docs) ? docs : [docs]).forEach(d => numbersIn(d).forEach(n => used.add(n)));
  let n = from; while (used.has(n)) n++;
  return n;
}

// The area covered by a symbol's coverage circle, in metres: its own figure, or the typical one
export function coverageR(o) { return o.r > 0 ? o.r : (COVERAGE[(SYMBOLS[o.k] || {}).cov] || 0); }

// The rough size of everything drawn, in sheet millimetres: {x1,y1,x2,y2}, or null when nothing is drawn
export function boundsOf(doc) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  const add = (x, y, r = 0) => { x1 = Math.min(x1, x - r); y1 = Math.min(y1, y - r); x2 = Math.max(x2, x + r); y2 = Math.max(y2, y + r); };
  if (doc.bgBox) { add(doc.bgBox.x, doc.bgBox.y); add(doc.bgBox.x + doc.bgBox.w, doc.bgBox.y + doc.bgBox.h); }
  doc.objs.forEach(o => {
    if (POINT_KEYS.includes(o.t)) add(o.x, o.y, 2);
    else if (LINE_KEYS.includes(o.t)) o.pts.forEach(p => add(p[0], p[1]));
    else if (o.t === 'dim') { add(o.a[0], o.a[1]); add(o.b[0], o.b[1]); }
  });
  return x1 === Infinity ? null : { x1, y1, x2, y2 };
}

// Moves one object by (dx, dy) millimetres
export function moveObj(o, dx, dy) {
  if (POINT_KEYS.includes(o.t)) { o.x = round(o.x + dx, 2); o.y = round(o.y + dy, 2); }
  else if (LINE_KEYS.includes(o.t)) { o.pts = o.pts.map(p => [round(p[0] + dx, 2), round(p[1] + dy, 2)]); if (o.lab && Array.isArray(o.lab)) o.lab = [round(o.lab[0] + dx, 2), round(o.lab[1] + dy, 2)]; }
  else if (o.t === 'dim') { o.a = [round(o.a[0] + dx, 2), round(o.a[1] + dy, 2)]; o.b = [round(o.b[0] + dx, 2), round(o.b[1] + dy, 2)]; }
}

// A copy that shares nothing with the original
export const copyDoc = d => JSON.parse(JSON.stringify(d));
export const copyObj = o => JSON.parse(JSON.stringify(o));
