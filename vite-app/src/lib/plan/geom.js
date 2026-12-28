// ============================================================
//  plan/geom.js: small bits of geometry (points are [x, y] in millimetres)
// ============================================================
import { dist } from './model.js';

export function pathLength(pts, close = false) {
  let n = 0;
  for (let i = 1; i < pts.length; i++) n += dist(pts[i - 1], pts[i]);
  if (close && pts.length > 2) n += dist(pts[pts.length - 1], pts[0]);
  return n;
}

// The point a fraction f (0 to 1) of the way along a line of several parts, and the way the line is heading there
export function pointAlong(pts, f) {
  const total = pathLength(pts);
  if (!total) return { p: pts[0], ang: 0 };
  let want = total * f;
  for (let i = 1; i < pts.length; i++) {
    const len = dist(pts[i - 1], pts[i]);
    if (want <= len || i === pts.length - 1) {
      const t = len ? Math.min(1, want / len) : 0;
      return { p: [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t], ang: Math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0]) };
    }
    want -= len;
  }
  return { p: pts[pts.length - 1], ang: 0 };
}

// Shortest distance from a point to a line piece, and where on the piece it is nearest (0 to 1)
export function distToSeg(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return { d: Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t)), t };
}

// Nearest part of a line of several parts: { d, i (the piece, from point i to i+1), t, p (the nearest point) }
export function nearestOnPath(p, pts, close = false) {
  let best = { d: Infinity, i: 0, t: 0, p: pts[0] };
  const n = close ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], r = distToSeg(p, a, b);
    if (r.d < best.d) best = { d: r.d, i, t: r.t, p: [a[0] + (b[0] - a[0]) * r.t, a[1] + (b[1] - a[1]) * r.t] };
  }
  return best;
}

export function pointInPoly(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// A good place for a name inside a shape: the point of a grid that is inside and furthest from the edges
export function visualCenter(pts) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  pts.forEach(p => { x1 = Math.min(x1, p[0]); y1 = Math.min(y1, p[1]); x2 = Math.max(x2, p[0]); y2 = Math.max(y2, p[1]); });
  const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, found = [];
  let best = [cx, cy], bestD = -1;
  const N = 24;
  for (let i = 1; i < N; i++) for (let j = 1; j < N; j++) {
    const p = [x1 + (x2 - x1) * i / N, y1 + (y2 - y1) * j / N];
    if (!pointInPoly(p, pts)) continue;
    const d = nearestOnPath(p, pts, true).d;
    found.push([p, d]);
    if (d > bestD) { bestD = d; best = p; }
  }
  // a long thin zone has a whole line of equally good spots: take the one nearest the middle, so the label sits in the middle of the strip and not at its end
  let near = Infinity;
  found.forEach(([p, d]) => { if (d >= bestD * 0.97) { const k = (p[0] - cx) ** 2 + (p[1] - cy) ** 2; if (k < near) { near = k; best = p; } } });
  return [Math.round(best[0] * 100) / 100, Math.round(best[1] * 100) / 100];
}

// The stretches where one zone's edge runs along another zone's edge (the boundary between two zones), each once.
// zones: lists of points. Returns [[a, b], ...]. tol: how far apart two edges can be and still count as one line.
export function sharedEdges(zones, tol = 0.4) {
  const segs = [];
  zones.forEach((pts, zi) => pts.forEach((p, i) => segs.push({ zi, a: p, b: pts[(i + 1) % pts.length] })));
  const out = [];
  segs.forEach(e => {
    const len = dist(e.a, e.b);
    if (len < 1e-6) return;
    const ux = (e.b[0] - e.a[0]) / len, uy = (e.b[1] - e.a[1]) / len;
    const iv = [];
    segs.forEach(f => {
      if (f.zi <= e.zi) return;   // each stretch is drawn from the zone with the lower number only
      const da = (f.a[0] - e.a[0]) * uy - (f.a[1] - e.a[1]) * ux, db = (f.b[0] - e.a[0]) * uy - (f.b[1] - e.a[1]) * ux;
      if (Math.abs(da) > tol || Math.abs(db) > tol) return;
      const ta = (f.a[0] - e.a[0]) * ux + (f.a[1] - e.a[1]) * uy, tb = (f.b[0] - e.a[0]) * ux + (f.b[1] - e.a[1]) * uy;
      const t0 = Math.max(0, Math.min(ta, tb)), t1 = Math.min(len, Math.max(ta, tb));
      if (t1 - t0 > 0.3) iv.push([t0, t1]);
    });
    iv.sort((p, q) => p[0] - q[0]);
    const merged = [];
    iv.forEach(r => { const last = merged[merged.length - 1]; if (last && r[0] <= last[1] + 0.05) last[1] = Math.max(last[1], r[1]); else merged.push([r[0], r[1]]); });
    merged.forEach(([t0, t1]) => out.push([[e.a[0] + ux * t0, e.a[1] + uy * t0], [e.a[0] + ux * t1, e.a[1] + uy * t1]]));
  });
  return out;
}

// Smooths a hand-drawn line down to fewer points (Douglas-Peucker), tol in millimetres
export function simplify(pts, tol = 0.35) {
  if (pts.length < 3) return pts.slice();
  const keep = new Array(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    let md = 0, mi = -1;
    for (let i = s + 1; i < e; i++) { const d = distToSeg(pts[i], pts[s], pts[e]).d; if (d > md) { md = d; mi = i; } }
    if (mi >= 0 && md > tol) { keep[mi] = true; stack.push([s, mi], [mi, e]); }
  }
  return pts.filter((_, i) => keep[i]);
}
