// ============================================================
//  plan/symbols.js: the drawing of every symbol, as a short list of simple shapes.
//
//  The symbols are our own plain shapes (the standard's own artwork is paid for and is not copied). Each one is a
//  list of shapes in millimetres around its own centre, so the screen (SVG) and the printed page (canvas) both
//  draw exactly the same thing: see scene.js, draw-svg.js and draw-canvas.js.
// ============================================================
import { C, SYMBOLS, R_SYMBOL } from './model.js';

export const LW = 0.32;   // line width of a symbol, mm

const ci = (x, y, r, st) => ({ k: 'circle', x, y, r, ...st });
const rc = (x, y, w, h, st) => ({ k: 'rect', x, y, w, h, ...st });   // x, y: top left
const pl = (pts, st) => ({ k: 'poly', pts, close: true, ...st });
const ln = (x1, y1, x2, y2, st) => ({ k: 'poly', pts: [[x1, y1], [x2, y2]], close: false, ...st });
const ar = (x, y, r, a0, a1, st) => ({ k: 'arc', x, y, r, a0, a1, ...st });
const gl = (s, x, y, size, fill, weight = 700) => ({ k: 'glyph', s, x, y, size, fill, weight });

// The shapes of one symbol, centred on (0, 0). R: the symbol's radius in mm. o: { w, h } for the vent.
export function symbolShapes(key, R = R_SYMBOL, o = {}) {
  const st = { sw: LW };
  switch (key) {
    case 'smoke': return [ci(0, 0, R, { ...st, fill: '#fff', stroke: C.red }), gl('S', 0, 0, R * 1.25, C.dred)];
    case 'heat': return [ci(0, 0, R, { ...st, fill: '#ffe9c4', stroke: C.red }), gl('H', 0, 0, R * 1.25, C.dred)];
    case 'multi': return [ci(0, 0, R, { ...st, fill: '#fff', stroke: C.red }), ci(0, 0, R * 0.72, { sw: 0.2, fill: 'none', stroke: C.red }), gl('M', 0, 0, R * 0.95, C.dred)];
    case 'mcp': { const h = R * 0.95; return [rc(-h, -h, 2 * h, 2 * h, { ...st, fill: C.red, stroke: C.dred }), ci(0, 0, h * 0.42, { fill: '#fff' })]; }
    case 'sounder': {
      const u = R * 0.9;
      return [
        pl([[-1.15 * u, -0.55 * u], [-0.25 * u, -0.55 * u], [0.95 * u, -1.25 * u], [0.95 * u, 1.25 * u], [-0.25 * u, 0.55 * u], [-1.15 * u, 0.55 * u]], { ...st, fill: C.dred, stroke: C.dred }),
        ar(0.95 * u, 0, 0.7 * u, -0.9, 0.9, { ...st, stroke: C.dred }), ar(0.95 * u, 0, 1.25 * u, -0.8, 0.8, { ...st, stroke: C.dred }),
      ];
    }
    case 'beacon': {
      const out = [ci(0, 0, R * 0.72, { ...st, fill: '#fff3d6', stroke: C.orange }), ci(0, 0, R * 0.26, { fill: C.orange })];
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; out.push(ln(Math.cos(a) * R * 0.98, Math.sin(a) * R * 0.98, Math.cos(a) * R * 1.4, Math.sin(a) * R * 1.4, { sw: 0.28, stroke: C.orange, cap: 'round' })); }
      return out;
    }
    case 'cie': return [rc(-1.55 * R, -1.1 * R, 3.1 * R, 2.2 * R, { fill: C.dred, rr: R * 0.18 }), gl('CIE', 0, 0, R * 0.95, '#fff')];
    case 'repeater': return [rc(-1.55 * R, -1.1 * R, 3.1 * R, 2.2 * R, { fill: '#9a3a3a', rr: R * 0.18 }), gl('REP', 0, 0, R * 0.8, '#fff')];
    case 'iface': return [pl([[0, -1.1 * R], [1.1 * R, 0], [0, 1.1 * R], [-1.1 * R, 0]], { ...st, fill: '#fff', stroke: C.dred }), gl('I', 0, 0, R, C.dred)];
    case 'cu': return [rc(-1.2 * R, -1.1 * R, 2.4 * R, 2.2 * R, { fill: C.ink }), gl('CU', 0, 0, R * 0.9, '#fff')];
    case 'db': return [rc(-1.2 * R, -1.1 * R, 2.4 * R, 2.2 * R, { fill: '#4a3a3a' }), gl('DB', 0, 0, R * 0.9, '#fff')];
    case 'iso': return [rc(-0.95 * R, -0.95 * R, 1.9 * R, 1.9 * R, { ...st, fill: '#fff', stroke: C.ink }), gl('ISO', 0, 0, R * 0.62, C.ink)];
    case 'aovp': return [rc(-1.55 * R, -1.1 * R, 3.1 * R, 2.2 * R, { fill: C.teal, rr: R * 0.18 }), gl('AOV', 0, 0, R * 0.85, '#fff')];
    case 'ffs': return [ci(0, 0, R * 1.05, { fill: C.teal }), gl('FF', 0, 0, R * 0.95, '#fff')];
    case 'aovsw': return [ci(0, 0, R * 1.05, { fill: C.teal }), gl('AM', 0, 0, R * 0.95, '#fff')];
    case 'vent': {
      const w = o.w || 6, h = o.h || 4;
      return [rc(-w / 2, -h / 2, w, h, { fill: 'rgba(11,110,138,0.12)', stroke: C.teal, sw: 0.45, dash: [1.6, 0.9] }),
        ln(-w / 2, -h / 2, w / 2, h / 2, { sw: 0.45, stroke: C.teal }), ln(w / 2, -h / 2, -w / 2, h / 2, { sw: 0.45, stroke: C.teal })];
    }
    case 'riser': {
      const h = R * 0.8, k = h * 0.55;
      return [rc(-h, -h, 2 * h, 2 * h, { ...st, fill: '#fff', stroke: '#555', dash: [R * 0.5, R * 0.35] }),
        ln(-k, -k, k, k, { ...st, stroke: '#555' }), ln(k, -k, -k, k, { ...st, stroke: '#555' })];
    }
    case 'emlight': return [ci(0, 0, R, { ...st, fill: '#e6f4ea', stroke: C.green }), gl('EL', 0, 0, R * 0.85, C.green)];
    case 'exitsign': return [rc(-1.7 * R, -0.9 * R, 3.4 * R, 1.8 * R, { fill: C.green, rr: R * 0.2 }), gl('EXIT', 0, 0, R * 0.7, '#fff')];
    case 'fdoor': return [rc(-1.6 * R, -0.28 * R, 3.2 * R, 0.56 * R, { fill: '#444' }), gl('FD', 0, -0.95 * R, R * 0.8, '#444')];
    default: return [ci(0, 0, R, { ...st, fill: '#fff', stroke: C.ink })];
  }
}

// How far a symbol reaches from its centre, mm: for finding it with a finger and for spacing labels
export function symbolReach(o) {
  const R = R_SYMBOL * (o.sz || 1);
  switch (o.k) {
    case 'cie': case 'repeater': case 'aovp': return 1.7 * R;
    case 'exitsign': case 'fdoor': return 1.8 * R;
    case 'beacon': return 1.5 * R;
    case 'vent': return Math.hypot(o.w || 6, o.h || 4) / 2;
    default: return 1.2 * R;
  }
}

// Turns and moves a list of shapes: (x, y) is where the centre goes, rot is in degrees. Letters stay upright.
export function placeShapes(shapes, x, y, rot = 0) {
  const th = rot * Math.PI / 180, cs = Math.cos(th), sn = Math.sin(th);
  const P = (px, py) => [x + px * cs - py * sn, y + px * sn + py * cs];
  const turned = Math.abs(rot % 360) > 1e-9;
  return shapes.map(s => {
    switch (s.k) {
      case 'circle': { const [cx, cy] = P(s.x, s.y); return { ...s, x: cx, y: cy }; }
      case 'rect': {
        if (!turned) return { ...s, x: x + s.x, y: y + s.y };
        const corners = [[s.x, s.y], [s.x + s.w, s.y], [s.x + s.w, s.y + s.h], [s.x, s.y + s.h]].map(p => P(p[0], p[1]));
        const { k, w, h, rr, ...rest } = s;
        return { ...rest, k: 'poly', pts: corners, close: true };
      }
      case 'poly': return { ...s, pts: s.pts.map(p => P(p[0], p[1])) };
      case 'arc': { const [cx, cy] = P(s.x, s.y); return { ...s, x: cx, y: cy, a0: s.a0 + th, a1: s.a1 + th }; }
      case 'glyph': { const [gx, gy] = P(s.x, s.y); return { ...s, x: gx, y: gy }; }
      default: return s;
    }
  });
}

export const symbolLabel = key => (SYMBOLS[key] || {}).label || key;
