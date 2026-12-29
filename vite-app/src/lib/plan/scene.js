// ============================================================
//  plan/scene.js: turns a sheet (model.js) into a flat list of simple shapes, in millimetres on the picture frame.
//
//  Two thin drawers take that list: draw-svg.js (the editor on the screen) and draw-canvas.js (the picture that is
//  printed on the certificate page). All the rules, such as what is shown, how circles are cut and where the numbers
//  sit, are here once, so the screen and the printout cannot disagree.
//
//  Shapes (all lengths in mm; text sizes in mm too):
//    img     { src, tx, ty, w, h, rot, s, alpha }       the drawing under the marks
//    rect    { x, y, w, h, rr, fill, stroke, sw, dash }
//    circle  { x, y, r, fill, stroke, sw, dash }
//    poly    { pts, close, fill, stroke, sw, dash, cap, join, pattern }
//    arc     { x, y, r, a0, a1, stroke, sw }
//    glyph   { s, x, y, size, fill, weight }            a letter that is part of a symbol (drawn into the picture)
//    text    { s, x, y, size, weight, fill, anchor }    real text: laid on the printed page as text, not a picture
//    clip / unclip { pts }
//  Every shape made for an object carries oid (that object's id) so the editor can tell what was touched.
// ============================================================
import {
  C, CABLES, CABLE_ORDER, DIRS, FS, SYMBOLS, R_SYMBOL, ALL_LAYERS, isVisible, isWall, isClosedWall, mmPerM, coverageR, zoneStyle, frameOf, dist, barMetres, scaleText, clamp,
} from './model.js';
import { symbolShapes, placeShapes, symbolReach } from './symbols.js';
import { pointAlong, sharedEdges, visualCenter, pointInPoly } from './geom.js';

// ── Measuring text (needs the fonts to be loaded for exact widths) ──────────
let _measureFn = null, _ctx = null;
export function setMeasure(fn) { _measureFn = fn; }
export function textWidth(s, size, weight = 600) {
  s = String(s);
  if (_measureFn) return _measureFn(s, size, weight);
  if (!_ctx && typeof document !== 'undefined') _ctx = document.createElement('canvas').getContext('2d');
  if (_ctx) { _ctx.font = weight + ' 100px Inter, sans-serif'; return _ctx.measureText(s).width / 100 * size; }
  return s.length * size * 0.6;
}

// ── Views ──────────────────────────────────────────────────────────────────
// A view maps a point of the sheet to a point of the picture frame. The plain view changes nothing. Another view
// can turn the sheet (so the panel is on the top wall) and shrink or enlarge it to fit a frame; lengths of the
// building (coverage circles, the drawing) change with it, but symbols, lines and letters keep their paper size.
export function plainView(doc) {
  const f = frameOf(doc);
  return { fw: f.w, fh: f.h, rot: 0, th: 0, k: 1, P: (x, y) => [x, y], plain: true };
}
export function makeView({ fw, fh, rot = 0, center, k = 1 }) {
  const th = rot * Math.PI / 180, cs = Math.cos(th), sn = Math.sin(th);
  return { fw, fh, rot, th, k, plain: false, center, P: (x, y) => { const dx = x - center[0], dy = y - center[1]; return [fw / 2 + k * (dx * cs - dy * sn), fh / 2 + k * (dx * sn + dy * cs)]; } };
}

const R2 = v => Math.round(v * 100) / 100;

// ── The scene ──────────────────────────────────────────────────────────────
// o: layers, view, bg (the prepared drawing: a canvas or a picture address), bgAlpha,
//    coverage (false | true: circles of the symbols that have it switched on | 'all': every detector),
//    numbers (device numbers), labels, zones ('lines' | 'fills' | 'both' | 'none'), zoneLabels,
//    scaleBar, north, northAt [x, y] (where the north arrow sits in the frame, when it must not move with the sheet), youAreHere { x, y, dx, dy } (sheet point and where the words go, mm), edit
export function buildScene(doc, o = {}) {
  const L = o.layers || ALL_LAYERS;
  const V = o.view || plainView(doc);
  const items = [];
  const add = it => { items.push(it); return it; };
  const mpm = mmPerM(doc) * V.k;   // millimetres of picture for one metre of building
  const objs = doc.objs.filter(ob => isVisible(ob, L));
  const P = (x, y) => V.P(x, y);
  const PP = pts => pts.map(p => V.P(p[0], p[1]));
  const showLabels = o.labels !== false, showNumbers = o.numbers !== false;

  // text on a small pill, centred on (x, y); a pill near an edge is moved in, so that no label is ever cut off at the edge of the picture
  const pill = (x, y, s, t = {}) => {
    const size = t.size || FS.label, weight = t.weight || 600, w = textWidth(s, size, weight), h = size * 1.15;
    const px = t.padX == null ? 1.0 : t.padX, py = t.padY == null ? 0.45 : t.padY;
    const hw = w / 2 + px + 0.3, hh = h / 2 + py + 0.3;
    x = hw * 2 >= V.fw ? V.fw / 2 : clamp(x, hw, V.fw - hw);
    y = hh * 2 >= V.fh ? V.fh / 2 : clamp(y, hh, V.fh - hh);
    if (t.fill !== 'none') add({ k: 'rect', x: x - w / 2 - px, y: y - h / 2 - py, w: w + 2 * px, h: h + 2 * py, rr: t.rr == null ? 1.0 : t.rr, fill: t.fill || 'rgba(255,255,255,0.94)', stroke: t.stroke, sw: t.stroke ? (t.sw || 0.22) : 0, oid: t.oid });
    add({ k: 'text', s, x, y, size, weight, fill: t.color || C.ink, anchor: 'c', oid: t.oid });
    return { w: w + 2 * px, h: h + 2 * py };
  };

  // A map of the sheet for a plan with walls: which 2 mm squares hold a wall, a mark, a word, a line or the edge of a zone. The scale bar and the zone names use it to
  // keep off everything that is drawn. It is made when first asked for, and a name that is placed is added to it, so the next name and the bar keep off that too.
  // An older plan has no walls and never asks for it, so it is drawn exactly as before.
  let _grid = null;
  const gridOf = () => _grid || (_grid = (() => {
    const cell = 2, nx = Math.ceil(V.fw / cell) + 2, ny = Math.ceil(V.fh / cell) + 2, cnt = new Int32Array(nx * ny), ps = new Int32Array((nx + 1) * (ny + 1));
    let dirty = true;
    const mark = (x, y) => { const cx = Math.floor(x / cell), cy = Math.floor(y / cell); if (cx >= 0 && cx < nx && cy >= 0 && cy < ny) { cnt[cy * nx + cx]++; dirty = true; } };
    const along = (q, step, close) => {
      for (let i = 0; i + 1 < q.length + (close ? 1 : 0); i++) {
        const u = q[i], w = q[(i + 1) % q.length], n = Math.max(1, Math.ceil(Math.hypot(w[0] - u[0], w[1] - u[1]) / step));
        for (let j = 0; j <= n; j++) mark(u[0] + (w[0] - u[0]) * j / n, u[1] + (w[1] - u[1]) * j / n);
      }
    };
    objs.forEach(ob => {
      if (ob.t === 'sym') {
        const c = P(ob.x, ob.y); mark(c[0], c[1]);
        for (let k = 0; k < 8; k++) mark(c[0] + Math.cos(k * Math.PI / 4) * 3.2, c[1] + Math.sin(k * Math.PI / 4) * 3.2);
        mark(c[0] + 3.6, c[1] - 3.6); mark(c[0] + 2.2, c[1] - 3.6); mark(c[0] + 5, c[1] - 3.6); mark(c[0] + 3.6, c[1] - 5); mark(c[0] + 3.6, c[1] - 2.2);   // the number badge
      }
      else if (ob.t === 'txt') { const c = P(ob.x, ob.y), w = textWidth(ob.s, FS.label * (ob.size || 1), 600) + 2; for (let x = c[0] - w / 2; x <= c[0] + w / 2; x += cell) mark(x, c[1]); }
      else if (ob.t === 'north') { const c = P(ob.x, ob.y); mark(c[0], c[1]); for (let k = 0; k < 12; k++) mark(c[0] + Math.cos(k * Math.PI / 6) * 6, c[1] + Math.sin(k * Math.PI / 6) * 6); }
      else if (ob.t === 'dim') along([P(ob.a[0], ob.a[1]), P(ob.b[0], ob.b[1])], 1.5);
      else if (ob.t === 'zone') along(PP(ob.pts), 2, true);
      else if (ob.pts && !(ob.t === 'outline' && !ob.vis)) along(PP(ob.pts), isWall(ob) ? 1.2 : 1.5, false);
    });
    // how many marks lie in the squares touched by the rectangle x0, y0 to x1, y1 (sheet mm)
    const hits = (x0, y0, x1, y1) => {
      if (dirty) {
        for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) ps[(y + 1) * (nx + 1) + x + 1] = cnt[y * nx + x] + ps[y * (nx + 1) + x + 1] + ps[(y + 1) * (nx + 1) + x] - ps[y * (nx + 1) + x];
        dirty = false;
      }
      const a = Math.max(0, Math.floor(x0 / cell)), b = Math.min(nx - 1, Math.floor(x1 / cell)), c = Math.max(0, Math.floor(y0 / cell)), d = Math.min(ny - 1, Math.floor(y1 / cell));
      return a > b || c > d ? 0 : ps[(d + 1) * (nx + 1) + b + 1] - ps[c * (nx + 1) + b + 1] - ps[(d + 1) * (nx + 1) + a] + ps[c * (nx + 1) + a];
    };
    // a name or any other thing that has been placed: it counts as drawn from now on
    const addRect = (x0, y0, x1, y1) => {
      for (let y = Math.max(0, Math.floor(y0 / cell)); y <= Math.min(ny - 1, Math.floor(y1 / cell)); y++) for (let x = Math.max(0, Math.floor(x0 / cell)); x <= Math.min(nx - 1, Math.floor(x1 / cell)); x++) cnt[y * nx + x]++;
      dirty = true;
    };
    return { cell, hits, addRect };
  })());

  // Where the name of a zone goes on a plan with walls. The old place (the middle of the zone) when nothing is drawn there; otherwise the nearest place inside the zone
  // where the name hides nothing (a device, its number, a word, a cable or a wall). When the zone has no such place the name stays in the middle, as it always did.
  const zoneNameAt = (z, x, y) => {
    const w = textWidth('ZONE ' + z.z, FS.zone, 900), h = FS.zone * 1.15, hw = w / 2 + 2.2 + 0.3, hh = h / 2 + 1.1 + 0.3, g = gridOf();
    const put = (px, py) => [hw * 2 >= V.fw ? V.fw / 2 : clamp(px, hw, V.fw - hw), hh * 2 >= V.fh ? V.fh / 2 : clamp(py, hh, V.fh - hh)];
    const hidden = q => g.hits(q[0] - hw - 0.8, q[1] - hh - 0.8, q[0] + hw + 0.8, q[1] + hh + 0.8);
    const zp = PP(z.pts);
    const within = q => [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0]].every(d => pointInPoly([q[0] + d[0] * hw, q[1] + d[1] * hh], zp));
    let at = put(x, y);
    if (hidden(at) > 0) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      zp.forEach(q => { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); });
      const step = Math.max(1, Math.sqrt(((x1 - x0) * (y1 - y0)) / 5000));
      let full = null, fd = Infinity, part = null, pd = Infinity;
      for (let py = y0; py <= y1; py += step) for (let px = x0; px <= x1; px += step) {
        const q = put(px, py);
        if (!pointInPoly(q, zp) || hidden(q) > 0) continue;
        const d = (q[0] - at[0]) ** 2 + (q[1] - at[1]) ** 2;
        if (within(q)) { if (d < fd) { fd = d; full = q; } } else if (d < pd) { pd = d; part = q; }
      }
      at = full || part || at;
    }
    g.addRect(at[0] - hw, at[1] - hh, at[0] + hw, at[1] + hh);
    return at;
  };

  // 1  the drawing under the marks
  if (o.bg && doc.bgBox) {
    const b = doc.bgBox, [tx, ty] = P(b.x, b.y);
    add({ k: 'img', src: o.bg, tx: R2(tx), ty: R2(ty), w: b.w, h: b.h, rot: V.th, s: V.k, alpha: o.bgAlpha == null ? 1 : o.bgAlpha, cls: 'bg' });
  }

  // building outline (if one was drawn): thin grey, or not drawn at all and only used to cut circles
  const outline = objs.find(ob => ob.t === 'outline');
  if (outline && outline.vis) add({ k: 'poly', pts: PP(outline.pts), close: true, stroke: '#9a9090', sw: 0.3, oid: outline.id });

  // 2  zones
  const zones = objs.filter(ob => ob.t === 'zone');
  const zmode = o.zones || 'lines';
  if (zones.length && (zmode === 'fills' || zmode === 'both')) {
    zones.forEach(z => {
      const st = zoneStyle(z.z), pts = PP(z.pts);
      add({ k: 'poly', pts, close: true, fill: st.fill, opacity: o.zoneAlpha == null ? 0.55 : o.zoneAlpha, oid: z.id, cls: 'zone' });
      add({ k: 'poly', pts, close: true, pattern: { kind: st.pat, color: st.ink }, opacity: o.patAlpha == null ? 0.55 : o.patAlpha, oid: z.id, cls: 'zone' });
      add({ k: 'poly', pts, close: true, stroke: st.ink, sw: 0.55, dash: [3.2, 1.1, 0.7, 1.1], oid: z.id, cls: 'zone' });
    });
  }
  if (zones.length && zmode === 'lines') {
    // between two zones only (never along the outer wall), unless a zone asks for its whole outline
    const some = zones.filter(z => z.edge !== 'all');
    sharedEdges(some.map(z => z.pts)).forEach(([a, b]) => {
      add({ k: 'poly', pts: [P(a[0], a[1]), P(b[0], b[1])], close: false, stroke: C.zoneLine, sw: 0.55, dash: [3.2, 1.1, 0.7, 1.1], cap: 'butt', cls: 'zone' });
    });
    zones.filter(z => z.edge === 'all').forEach(z => add({ k: 'poly', pts: PP(z.pts), close: true, stroke: C.zoneLine, sw: 0.55, dash: [3.2, 1.1, 0.7, 1.1], cap: 'butt', oid: z.id, cls: 'zone' }));
  }

  // 2b  walls: the base of the drawing, under the circles, the cables and the devices. A room is closed with a join; an older app draws its repeated first point
  objs.filter(isWall).forEach(ob => {
    const closed = isClosedWall(ob);
    add({ k: 'poly', pts: PP(closed ? ob.pts.slice(0, -1) : ob.pts), close: closed, stroke: ob.col, sw: ob.w, cap: 'square', join: 'miter', oid: ob.id, cls: 'wall' });
  });

  // 3  coverage circles, cut off at the building outline when there is one
  const wantCov = o.coverage;
  if (wantCov && mpm > 0) {
    const circles = objs.filter(ob => ob.t === 'sym' && SYMBOLS[ob.k].cov && (wantCov === 'all' ? ob.k !== 'mcp' : ob.cov));
    if (circles.length) {
      if (outline) add({ k: 'clip', pts: PP(outline.pts) });
      circles.forEach(ob => {
        const [x, y] = P(ob.x, ob.y), r = coverageR(ob) * mpm, kind = SYMBOLS[ob.k].cov;
        const heat = kind === 'heat', mcp = kind === 'mcp';
        add({ k: 'circle', x: R2(x), y: R2(y), r: R2(r), fill: heat ? C.heatCov : mcp ? C.mcpCov : C.smokeCov, stroke: heat ? C.heatLine : mcp ? C.mcpLine : C.smokeLine, sw: 0.22, dash: mcp ? [1.2, 1] : null, oid: ob.id, cls: 'cov' });
      });
      if (outline) add({ k: 'unclip' });
    }
  }

  // 4  cables
  CABLE_ORDER.forEach(kind => {
    const c = CABLES[kind];
    objs.filter(ob => ob.t === 'cab' && ob.k === kind).forEach(ob => {
      add({ k: 'poly', pts: PP(ob.pts), close: false, stroke: c.color, sw: c.w, dash: c.dash.length ? c.dash : null, cap: c.dash.length ? 'butt' : 'round', join: 'round', oid: ob.id, cls: 'cab' });
    });
  });
  if (showLabels) objs.filter(ob => ob.t === 'cab' && ob.lab).forEach(ob => {
    const { p } = pointAlong(PP(ob.pts), ob.labAt || 0.5), c = CABLES[ob.k];
    pill(p[0], p[1], ob.lab, { size: FS.cable, weight: 600, color: c.color, stroke: c.color, oid: ob.id });
  });

  // 5  pen marks
  objs.filter(ob => ob.t === 'pen' && !isWall(ob)).forEach(ob => add({ k: 'poly', pts: PP(ob.pts), close: false, stroke: ob.col, sw: ob.w, cap: 'round', join: 'round', oid: ob.id, cls: 'pen' }));

  // 6  symbols, in number order so that they always stack the same way
  const syms = objs.filter(ob => ob.t === 'sym').sort((a, b) => (a.num || 0) - (b.num || 0) || (a.id < b.id ? -1 : 1));
  syms.forEach(ob => {
    const [x, y] = P(ob.x, ob.y), R = R_SYMBOL * (ob.sz || 1);
    placeShapes(symbolShapes(ob.k, R, ob), x, y, (ob.rot || 0) + V.rot).forEach(sh => add({ ...sh, oid: ob.id, cls: 'sym' }));
  });

  // 7  numbers and labels beside the symbols
  const beside = (ob, dirKey, s, t) => {
    const [x, y] = P(ob.x, ob.y), d = DIRS[dirKey] || DIRS.ne, reach = symbolReach(ob);
    const w = textWidth(s, t.size, t.weight), h = t.size * 1.1;
    const gap = d[0] && d[1] ? reach * 1.2 : reach * 1.6;
    return pill(R2(x + d[0] * (gap + (d[0] ? w / 2 : 0) * 0.55)), R2(y + d[1] * (gap + (d[1] ? h / 2 : 0) * 0.35)), s, t);
  };
  if (showNumbers) syms.filter(ob => ob.num && SYMBOLS[ob.k].numbered).forEach(ob => {
    beside(ob, ob.lo || 'ne', String(ob.num), { size: FS.badge, weight: 700, color: C.dred, fill: '#fff', stroke: C.dred, sw: 0.2, padX: 0.8, padY: 0.35, oid: ob.id });
  });
  if (showLabels) syms.filter(ob => ob.lab).forEach(ob => {
    beside(ob, ob.ld || 'e', ob.lab, { size: FS.label, weight: 600, color: C.ink, padX: 1.0, padY: 0.45, oid: ob.id });
  });

  // 8  words, measurements, zone names
  if (showLabels) objs.filter(ob => ob.t === 'txt').forEach(ob => {
    const [x, y] = P(ob.x, ob.y), size = FS.text * (ob.size || 1) * 0.9;
    if (ob.style === 'exit') pill(x, y, ob.s, { size: FS.label * (ob.size || 1), weight: 700, color: '#fff', fill: C.green, rr: 1.0, oid: ob.id });
    else if (ob.style === 'plain') add({ k: 'text', s: ob.s, x, y, size, weight: 600, fill: C.ink, anchor: 'c', oid: ob.id });
    else pill(x, y, ob.s, { size: FS.label * (ob.size || 1) * 1.05, weight: 600, color: C.ink, oid: ob.id });
  });
  objs.filter(ob => ob.t === 'dim').forEach(ob => {
    const a = P(ob.a[0], ob.a[1]), b = P(ob.b[0], ob.b[1]), len = dist(a, b);
    if (len < 0.01) return;
    const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len, tx = -uy * 1.5, ty = ux * 1.5;
    add({ k: 'poly', pts: [a, b], close: false, stroke: C.ink, sw: 0.25, oid: ob.id, cls: 'dim' });
    [a, b].forEach(e => add({ k: 'poly', pts: [[e[0] - tx, e[1] - ty], [e[0] + tx, e[1] + ty]], close: false, stroke: C.ink, sw: 0.25, oid: ob.id, cls: 'dim' }));
    const real = mpm > 0 ? dist(ob.a, ob.b) * V.k / mpm : 0;
    const text = ob.lab || (real ? (real >= 10 ? real.toFixed(1) : real.toFixed(2)).replace(/\.?0+$/, '') + ' m' : '');
    if (text && showLabels) pill((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, text, { size: FS.dim, weight: 600, color: C.ink, oid: ob.id });
  });
  const walled = objs.some(isWall);
  if (o.zoneLabels) zones.forEach(z => {
    const st = zoneStyle(z.z), c = z.lab || visualCenter(z.pts);
    let [x, y] = P(c[0], c[1]);
    if (walled && !z.lab) [x, y] = zoneNameAt(z, x, y);
    pill(x, y, 'ZONE ' + z.z, { size: FS.zone, weight: 900, color: st.ink, fill: 'rgba(255,255,255,0.93)', stroke: st.ink, sw: 0.5, padX: 2.2, padY: 1.1, rr: 2.2, oid: z.id });
  });

  // 9  "you are here"
  if (o.youAreHere) {
    const y0 = o.youAreHere, [x, y] = P(y0.x, y0.y), rad = 3.4, bx = x + y0.dx, by = y + y0.dy, s = y0.text || 'YOU ARE HERE';
    const w = textWidth(s, 2.38, 900), h = 2.38 * 1.15;
    add({ k: 'poly', pts: [[x, y], [bx, by]], close: false, stroke: C.red, sw: 0.5 });
    add({ k: 'circle', x, y, r: rad, fill: C.red, stroke: '#fff', sw: 0.9 });
    add({ k: 'circle', x, y, r: rad * 0.38, fill: '#fff' });
    add({ k: 'rect', x: bx - w / 2 - 2, y: by - h / 2 - 1, w: w + 4, h: h + 2, rr: 1.4, fill: C.red });
    add({ k: 'text', s, x: bx, y: by, size: 2.38, weight: 900, fill: '#fff', anchor: 'c' });
  }

  // 10  north arrow (turns with the sheet) and scale bar
  const north = objs.find(ob => ob.t === 'north');
  if (north && o.north !== false) {
    const [nx, ny] = o.northAt || P(north.x, north.y), nr = 4.8, a = V.th + (north.rot || 0) * Math.PI / 180;
    const rot = pt => [nx + pt[0] * Math.cos(a) - pt[1] * Math.sin(a), ny + pt[0] * Math.sin(a) + pt[1] * Math.cos(a)];
    add({ k: 'circle', x: nx, y: ny, r: nr, fill: '#fff', stroke: C.ink, sw: 0.3, oid: north.id });
    add({ k: 'poly', pts: [rot([0, -nr * 0.85]), rot([nr * 0.38, nr * 0.55]), rot([0, nr * 0.25]), rot([-nr * 0.38, nr * 0.55])], close: true, fill: C.ink, oid: north.id });
    add({ k: 'text', s: 'N', x: nx + Math.sin(a) * (nr + 3.4), y: ny - Math.cos(a) * (nr + 3.4), size: FS.north, weight: 900, fill: C.ink, anchor: 'c', oid: north.id });
  }
  if (o.scaleBar !== false && mpm > 0) {
    const bh = 1.6;
    let seg = barMetres(mpm), segLen = seg * mpm, bw = segLen * 2 + 12, sx = 8, sy = V.fh - 9, backing = true;
    // A plan with walls: the bar must never hide a wall or a mark. It keeps the corner it always had (bottom left) when that is clear, then the other corners
    // in turn; when a building fills the sheet it goes to the clear place nearest to the bottom left corner, inside the building if need be; when the bar is
    // too long for any clear place it gets shorter (half, then less); and when nothing is clear at all it is drawn without its white backing, so it hides nothing.
    // Older plans have no walls, so the bar stays exactly where it was.
    if (walled) {
      const g = gridOf(), cell = g.cell;
      const hits = (bx, by, w) => g.hits(bx - 1, by - 1, bx + w + 1, by + 14.4);
      const home = [6, V.fh - 15.6];
      // the best place for a bar w mm wide: the first clear corner, else the clear place nearest to home, else the place with the fewest marks under it
      const spotFor = w => {
        const corners = [home, [V.fw - 6 - w, V.fh - 15.6], [6, 3], [V.fw - 6 - w, 3]];
        let best = null, least = Infinity;
        for (const c of corners) { const h = hits(c[0], c[1], w); if (h < least) { least = h; best = c; } if (h === 0) return { at: c, n: 0 }; }
        let bestD = Infinity;
        for (let by = 3; by <= V.fh - 15.6 + 0.01; by += cell) for (let bx = 3; bx <= V.fw - 3 - w + 0.01; bx += cell) {
          const h = hits(bx, by, w), d = Math.hypot(bx - home[0], by - home[1]);
          if (h < least || (h === least && d < bestD)) { least = h; bestD = d; best = [bx, by]; }
        }
        return { at: best, n: least };
      };
      let pick = null;
      for (const m of [100, 50, 20, 10, 5, 2, 1, 0.5].filter(x => x <= seg)) {
        if (m < seg && m * mpm < 8) break;                          // never a bar shorter than about 16 mm
        const w = m * mpm * 2 + 12, r = spotFor(w);
        if (!pick || r.n < pick.n) pick = { m, w, at: r.at, n: r.n };
        if (r.n === 0) break;
      }
      seg = pick.m; segLen = seg * mpm; bw = pick.w; sx = pick.at[0] + 2; sy = pick.at[1] + 6.6; backing = pick.n === 0;
    }
    if (backing) add({ k: 'rect', x: sx - 2, y: sy - 6.6, w: bw, h: 12.4, fill: '#fff', cls: 'barbg' });
    add({ k: 'rect', x: sx, y: sy, w: segLen * 2, h: bh, stroke: C.ink, sw: 0.3 });
    add({ k: 'rect', x: sx, y: sy, w: segLen, h: bh, fill: C.ink });
    [[0, '0'], [1, String(seg)], [2, seg * 2 + ' m']].forEach(([i, s]) => add({ k: 'text', s, x: sx + i * segLen, y: sy + bh + 2.6, size: FS.scale * 0.95, weight: 600, fill: C.ink, anchor: i === 2 ? 'l' : 'c' }));
    add({ k: 'text', s: scaleText(doc, V.k), x: sx, y: sy - 2.4, size: FS.scale * 0.95, weight: 600, fill: C.grey, anchor: 'l' });
  }

  // 11  the line that set the scale (shown only while editing)
  // (not when the known length is one of the plan's own walls: the wall shows its own length, and the line would stay behind when the wall is moved)
  if (o.edit && doc.scale && doc.scale.line && !doc.scale.line.w) {
    const { a, b, m } = doc.scale.line, A = P(a[0], a[1]), B = P(b[0], b[1]);
    add({ k: 'poly', pts: [A, B], close: false, stroke: '#d6249f', sw: 0.4, dash: [1.4, 0.8], cls: 'cal' });
    [A, B].forEach(e => add({ k: 'circle', x: e[0], y: e[1], r: 0.9, fill: '#d6249f', cls: 'cal' }));
    pill((A[0] + B[0]) / 2, (A[1] + B[1]) / 2, '= ' + m + ' m', { size: FS.label, weight: 700, color: '#d6249f', stroke: '#d6249f' });
  }
  return { items, w: V.fw, h: V.fh };
}

// Only the text that is laid on the printed page as real text (the rest is in the picture)
export const realTexts = items => items.filter(i => i.k === 'text');
