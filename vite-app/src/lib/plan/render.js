// ============================================================
//  plan/render.js: makes the pictures that go on the printed pages: the drawing under the marks (turned, cropped,
//  with its own words hidden) and each sheet as one picture. Words are not drawn into the picture: they come back
//  as real text for the page (pages.js lays them over the picture).
// ============================================================
import { buildScene, makeView } from './scene.js';
import { sceneToCanvas } from './draw-canvas.js';
import { bgSize, boundsOf, frameOf, isPanel, isWall, ALL_LAYERS, round, MM_PX } from './model.js';

export const loadImage = src => new Promise((done, fail) => {
  const img = new Image();
  img.onload = () => done(img);
  img.onerror = () => fail(new Error('The picture could not be read'));
  img.src = src;
});

// The drawing under the marks as one canvas: cropped, turned, and (when asked) with the drawing's own words covered.
// img: the stored picture (an Image or a canvas). bg: the sheet's bg record (crop, rot, hide, hideOn).
export function prepareBg(img, bg) {
  const c = bg.crop || { x: 0, y: 0, w: bg.w, h: bg.h }, size = bgSize(bg);
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(size.w)); cv.height = Math.max(1, Math.round(size.h));
  const g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
  g.save();
  if (bg.rot === 90) { g.translate(c.h, 0); g.rotate(Math.PI / 2); }
  else if (bg.rot === 180) { g.translate(c.w, c.h); g.rotate(Math.PI); }
  else if (bg.rot === 270) { g.translate(0, c.w); g.rotate(-Math.PI / 2); }
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, -c.x, -c.y);
  if (bg.hideOn !== false && bg.hide && bg.hide.length) {
    g.fillStyle = '#fff';
    bg.hide.forEach(r => g.fillRect(r[0] - c.x - 0.5, r[1] - c.y - 0.5, r[2] + 1, r[3] + 1));
  }
  g.restore();
  return cv;
}

// One sheet as a picture. Returns { url, w, h, texts } (w, h in mm; texts in mm on the picture).
// o: bg (a prepared canvas), layers, coverage, view, zones, zoneLabels, youAreHere, numbers, labels, scaleBar, north, bgAlpha, dpi, quality
export function renderPic(doc, o = {}) {
  const { dpi = 288, quality = 0.86, ...rest } = o;
  const scene = buildScene(doc, rest);
  const { canvas, texts } = sceneToCanvas(scene, { dpi });
  return { url: canvas.toDataURL('image/jpeg', quality), w: scene.w, h: scene.h, texts };
}

// ── The zone plan ─────────────────────────────────────────────────────────
// The page is A4 portrait with one to three frames, each as wide as a frame can be. A long list of zones leaves the frames a little less room
// (px on the page: frames from 128, each with its heading and a gap of 48; the list of zones, its note and the footer below them).
export const ZONE_FRAME_MM = (n, listRows = 3) => {
  const count = Math.min(3, Math.max(1, n)), room = (1032 - listRows * 20 - 128) / count - 48;
  return { w: 195, h: Math.min([203, 97, 62][count - 1], Math.floor(room / MM_PX * 10) / 10) };
};
const WALL_ROT = { top: 0, right: -90, bottom: 180, left: 90 };

// The view that shows a sheet turned so the panel's wall is at the top, fitted into a frame
export function zoneView(doc, frame, margin = 3) {
  const hasPanel = doc.objs.some(isPanel);   // with no panel on the plan there is no wall to turn to
  const rot = hasPanel ? (WALL_ROT[doc.panelWall] || 0) : 0, th = rot * Math.PI / 180, cs = Math.cos(th), sn = Math.sin(th);
  const b = boundsOf(doc);
  if (!b) return makeView({ fw: frame.w, fh: frame.h, rot, center: [0, 0], k: 1 });
  // the corners of what is drawn, turned, to find how much room it needs
  const cx = (b.x1 + b.x2) / 2, cy = (b.y1 + b.y2) / 2;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  [[b.x1, b.y1], [b.x2, b.y1], [b.x2, b.y2], [b.x1, b.y2]].forEach(([x, y]) => {
    const dx = x - cx, dy = y - cy, rx = dx * cs - dy * sn, ry = dx * sn + dy * cs;
    x1 = Math.min(x1, rx); x2 = Math.max(x2, rx); y1 = Math.min(y1, ry); y2 = Math.max(y2, ry);
  });
  const k = Math.min((frame.w - 2 * margin) / Math.max(1, x2 - x1), (frame.h - 2 * margin) / Math.max(1, y2 - y1));
  return makeView({ fw: frame.w, fh: frame.h, rot, center: [cx, cy], k: round(k, 5) });
}

// The sheet for the zone plan: the zones, the walls under them and where the panel is; no devices
export function zoneDoc(doc) {
  const keep = o => o.t === 'zone' || o.t === 'outline' || o.t === 'north' || isPanel(o) || isWall(o);   // (the walls drawn with the Walls and Room tools come too, so the rooms can be read)
  return Object.assign({}, doc, { objs: doc.objs.filter(keep) });
}

// What one frame of the zone plan is drawn from: the sheet without its devices, and the scene options. Used by the printed page
// and by the editor's preview, so they cannot disagree.
export function zoneSceneArgs(doc, frame, o = {}) {
  const zd = zoneDoc(doc), view = zoneView(zd, frame);
  const panel = zd.objs.find(isPanel);
  let you = null;
  if (panel) {
    // the words go towards the middle of the frame, so they stay on the page
    const [px, py] = view.P(panel.x, panel.y);
    you = { x: panel.x, y: panel.y, dx: px < frame.w / 2 ? 17 : -17, dy: py < frame.h / 2 ? 9 : -9, text: 'YOU ARE HERE' };
  }
  return { zd, opts: { bg: o.bg || null, bgAlpha: 0.7, layers: { fire: true, aov: true, emerg: false, wiring: false, notes: false }, view, zones: 'both', zoneLabels: true, numbers: false, labels: false, coverage: false, scaleBar: false, northAt: [frame.w - 11, 11], youAreHere: you } };
}

// One frame of the zone plan. Returns { doc, title, pic }.
export function zoneFrame(doc, frame, o = {}) {
  const { zd, opts } = zoneSceneArgs(doc, frame, o);
  const pic = renderPic(zd, { ...opts, dpi: o.dpi, quality: o.quality });
  return { doc: zd, title: doc.title || 'Plan', pic };
}

export { ALL_LAYERS, frameOf };
