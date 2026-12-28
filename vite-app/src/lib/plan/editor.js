// ============================================================
//  plan/editor.js: the plan editor, a full-screen page that works with a finger or a mouse.
//
//  It draws the sheet with the SAME scene the printed page is made from (scene.js), so what is drawn on the screen is what
//  is printed. Every change is saved to this device as the engineer goes (store.js), so nothing is lost without a signal.
//
//  openEditor({ plan, rev, ctx }) resolves when the engineer is done: { rev, changed, trashed }.
//    rev: the draft revision to change (store.draftFor makes one when the newest is frozen)
//    ctx: { system: 'fire' | 'aov' | null, schedule: [{ no, type, location, zone, skip }], otherDocs: [sheet, ...], subtitle }
//         schedule is the certificate's device list: marker n on the plan is row n of the list.
//         partial: the list holds only some of the devices (FA.4, FA.5, FA.6), so a device is numbered only when its row is tapped or a number is typed.
// ============================================================
import {
  C, CABLES, SYMBOLS, SYMBOL_GROUPS, LAYERS, ALL_LAYERS, COVERAGE, SCALES, FS, cleanDoc, copyDoc, copyObj, frameOf, uid, round, clamp, dist,
  isVisible, layerOf, mmPerM, scaleFromLine, scaleFromRatio, scaleText, fitBox, bgSize, orientFor, isNumbered, numbersIn, guessKind, esc, moveObj,
} from './model.js';
import { buildScene, textWidth } from './scene.js';
import { sceneToSvg } from './draw-svg.js';
import { symbolShapes, placeShapes, symbolReach } from './symbols.js';
import { simplify } from './geom.js';
import { getImage, saveDraft, trashPlan, anyWaiting, kick } from './store.js';
import { loadImage, prepareBg, zoneSceneArgs, ZONE_FRAME_MM } from './render.js';
import { addEditorCss } from './editor-css.js';

const GRID = 0.5;                 // mm on the sheet
const TOOLS = [
  ['select', '\u2196', 'Select'], ['device', '\u25c9', 'Devices'], ['cable', '\u3030', 'Cables'], ['zone', '\u25a6', 'Zones'], ['outline', '\u2b1a', 'Outline'],
  ['text', 'Aa', 'Words'], ['dim', '\u2194', 'Measure'], ['pen', '\u270e', 'Pencil'], ['north', '\u21e7', 'North'], ['scale', '\u2696', 'Scale'], ['drawing', '\u25a3', 'Drawing'],
];
const DIR_ORDER = ['nw', 'n', 'ne', 'w', '', 'e', 'sw', 's', 'se'];
const DIR_ARROW = { nw: '\u2196', n: '\u2191', ne: '\u2197', w: '\u2190', e: '\u2192', sw: '\u2199', s: '\u2193', se: '\u2198' };

const iconCache = {};
function symIcon(key) {
  if (!iconCache[key]) {
    const shapes = placeShapes(symbolShapes(key, 2.1, key === 'vent' ? { w: 6, h: 3.6 } : {}), 0, 0, 0);
    iconCache[key] = `<svg viewBox="-4.4 -4.4 8.8 8.8" width="34" height="34">${sceneToSvg(shapes, { idPrefix: 'ic' + key })}</svg>`;
  }
  return iconCache[key];
}
const cableSample = k => { const c = CABLES[k]; return `<svg viewBox="0 0 30 6" width="48" height="10"><path d="M1 3H29" stroke="${c.color}" stroke-width="${Math.max(1, c.w * 3)}" fill="none"${c.dash.length ? ` stroke-dasharray="${c.dash.map(v => v * 3).join(' ')}"` : ''} stroke-linecap="${c.dash.length ? 'butt' : 'round'}"/></svg>`; };

export async function openEditor({ plan, rev, ctx = {} }) {
  addEditorCss();
  if (document.fonts) await Promise.all(['400', '600', '700', '900'].map(w => document.fonts.load(w + ' 12px Inter').catch(() => {})));
  const S = {
    plan, rev, ctx, doc: cleanDoc(rev.doc), tool: 'select', sel: null, selV: -1, draft: null, armed: { k: ctx.system === 'aov' ? 'vent' : 'smoke', num: null },
    cable: ctx.system === 'aov' ? 'aov' : 'std', ortho: false, zoneNo: 1, zoneName: '', textStyle: 'label', textSize: 1,
    layers: { ...ALL_LAYERS }, cov: 'off', zoneFill: true, snapTo: true, grid: true, view: null, hist: [], hi: 0, dirty: false, timer: null, saving: Promise.resolve(),
    bgUrl: '', srcImg: null, pointers: new Map(), g: null, pinch: null, cursor: null, scaleDraft: null, dimDraft: null, changed: false, trashed: false, menu: false,
  };
  S.hist = [JSON.stringify(S.doc)];

  // ── The page ──────────────────────────────────────────────────────────────
  const root = document.createElement('div');
  root.className = 'pe';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Floor plan editor');
  root.innerHTML = `
    <div class="pe-top">
      <button class="pe-btn" data-act="done" aria-label="Done">\u2039 Done</button>
      <div class="pe-title"><input class="pe-titlein" data-role="title" maxlength="120" placeholder="Name of this plan" aria-label="Name of this plan"><div class="pe-sub" data-role="sub"></div></div>
      <span class="pe-save" data-role="save"></span>
      <button class="pe-btn" data-act="undo" aria-label="Undo">\u21b6</button>
      <button class="pe-btn" data-act="redo" aria-label="Redo">\u21b7</button>
      <button class="pe-btn" data-act="menu" aria-label="More">\u22ef</button>
    </div>
    <div class="pe-main">
      <div class="pe-tools" data-role="tools"></div>
      <div class="pe-stage" data-role="stage">
        <svg class="pe-svg" xmlns="http://www.w3.org/2000/svg" data-role="svg">
          <rect data-role="page" x="0" y="0" fill="#fff" stroke="#9a8878" stroke-width="0.4"/>
          <g data-role="bgg" pointer-events="none"><image data-role="bg" preserveAspectRatio="none" display="none"/></g>
          <g data-role="marks" pointer-events="none"></g>
          <g data-role="hit"></g>
          <g data-role="ui" pointer-events="none"></g>
        </svg>
        <div class="pe-zoom"><button class="pe-btn" data-act="zin" aria-label="Zoom in">+</button><button class="pe-btn" data-act="zout" aria-label="Zoom out">\u2212</button><button class="pe-btn small" data-act="fit" aria-label="Fit to the screen">Fit</button></div>
        <div class="pe-hint" data-role="hint"></div>
      </div>
      <div class="pe-panel" data-role="panel"></div>
    </div>`;
  document.body.appendChild(root);
  const $ = r => root.querySelector(`[data-role="${r}"]`);
  const el = { svg: $('svg'), page: $('page'), bg: $('bg'), marks: $('marks'), hit: $('hit'), ui: $('ui'), panel: $('panel'), hint: $('hint'), tools: $('tools'), stage: $('stage'), save: $('save'), title: $('title'), sub: $('sub') };
  el.title.value = plan.title || '';
  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';

  const frame = () => frameOf(S.doc);
  const pxPerMm = () => { const m = el.svg.getScreenCTM(); return m ? m.a : 3; };
  const toMm = e => { const m = el.svg.getScreenCTM().inverse(), p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m); return [p.x, p.y]; };
  const xyToMm = (cx, cy) => { const m = el.svg.getScreenCTM().inverse(), p = new DOMPoint(cx, cy).matrixTransform(m); return [p.x, p.y]; };
  const selObj = () => S.sel ? S.doc.objs.find(o => o.id === S.sel) || null : null;
  const noMarks = () => !S.doc.objs.length;

  // ── The view (zoom and pan) ─────────────────────────────────────────────────
  function applyView() {
    const r = el.stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    S.view.h = S.view.w * r.height / r.width;
    el.svg.setAttribute('viewBox', `${S.view.x} ${S.view.y} ${S.view.w} ${S.view.h}`);
  }
  function fit() {
    const f = frame(), r = el.stage.getBoundingClientRect(), m = 6;
    const wByW = f.w + 2 * m, wByH = (f.h + 2 * m) * (r.width / Math.max(1, r.height));
    const w = Math.max(wByW, wByH), h = w * r.height / Math.max(1, r.width);
    S.view = { x: f.w / 2 - w / 2, y: f.h / 2 - h / 2, w, h };
    applyView();
  }
  function zoomAt(factor, cx, cy) {
    const f = frame(), before = xyToMm(cx, cy);
    S.view.w = clamp(S.view.w * factor, 12, Math.max(f.w, f.h) * 4);
    applyView();
    const after = xyToMm(cx, cy);
    S.view.x += before[0] - after[0]; S.view.y += before[1] - after[1];
    applyView(); renderUi();
  }
  function zoomCentre(factor) { const r = el.stage.getBoundingClientRect(); zoomAt(factor, r.left + r.width / 2, r.top + r.height / 2); }
  function panBy(dxPx, dyPx) { const k = 1 / pxPerMm(); S.view.x -= dxPx * k; S.view.y -= dyPx * k; applyView(); }

  // ── Numbers and the certificate's device list ─────────────────────────────
  const schedule = () => (S.ctx.schedule || []);
  function usedNumbers() { const u = new Set(); [S.doc, ...(S.ctx.otherDocs || [])].forEach(d => numbersIn(d).forEach(n => u.add(n))); return u; }
  function nextFree() {
    if (S.ctx.partial) return null;   // the list holds only some of the devices, so a new device is not given the number of a row it may not be
    const u = usedNumbers(), rows = schedule(), open = rows.find(r => !r.skip && !u.has(r.no));
    if (open) return open.no;
    let n = rows.length ? rows.length + 1 : 1;
    while (u.has(n)) n++;
    return n;
  }
  const rowOf = no => schedule().find(r => r.no === no) || null;

  // ── Snapping ──────────────────────────────────────────────────────────────
  S.snapHit = null;
  function snap(p, { exclude = null, from = null } = {}) {
    const f = frame();
    let q = [clamp(p[0], 0, f.w), clamp(p[1], 0, f.h)];
    S.snapHit = null;
    if (from && S.ortho) {
      const dx = q[0] - from[0], dy = q[1] - from[1], len = Math.hypot(dx, dy), a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
      q = [from[0] + Math.cos(a) * len, from[1] + Math.sin(a) * len];
    }
    if (S.snapTo) {
      const tol = 11 / pxPerMm();
      let best = null, bd = tol;
      const consider = c => { const d = dist(q, c); if (d < bd) { bd = d; best = c; } };
      S.doc.objs.forEach(o => {
        if (o.id === exclude || !isVisible(o, S.layers)) return;
        if (o.t === 'sym' || o.t === 'txt' || o.t === 'north') consider([o.x, o.y]);
        else if (o.t === 'cab' || o.t === 'zone' || o.t === 'outline') o.pts.forEach(consider);
        else if (o.t === 'dim') { consider(o.a); consider(o.b); }
      });
      if (S.draft) S.draft.pts.forEach(consider);
      if (best) { S.snapHit = best.slice(); return best.slice(); }
    }
    if (S.grid && !(from && S.ortho)) q = [Math.round(q[0] / GRID) * GRID, Math.round(q[1] / GRID) * GRID];
    return [round(clamp(q[0], 0, f.w), 2), round(clamp(q[1], 0, f.h), 2)];
  }

  // ── History and saving ───────────────────────────────────────────────────
  function commit() {
    const j = JSON.stringify(S.doc);
    if (j === S.hist[S.hi]) return false;
    S.hist.length = S.hi + 1; S.hist.push(j); S.hi++;
    if (S.hist.length > 150) { S.hist.shift(); S.hi--; }
    S.changed = true; S.dirty = true; queueSave();
    return true;
  }
  function setDoc(json) {
    S.doc = JSON.parse(json);
    if (S.sel && !selObj()) S.sel = null;
    S.draft = null; S.selV = -1;
    S.changed = true; S.dirty = true; queueSave();
  }
  function undo() { if (S.hi > 0) { S.hi--; setDoc(S.hist[S.hi]); rebuildBg(); refresh(); } }
  function redo() { if (S.hi < S.hist.length - 1) { S.hi++; setDoc(S.hist[S.hi]); rebuildBg(); refresh(); } }
  // On a phone the words shrink to a small dot (green = saved, amber = saving or waiting to upload, words only for an error)
  function showSave(text) { el.save.textContent = text; el.save.title = text; el.save.classList.toggle('err', /^NOT saved/.test(text)); el.save.classList.toggle('wait', text !== 'Saved' && !/^NOT saved/.test(text)); }
  function queueSave() {
    showSave('Saving\u2026');
    clearTimeout(S.timer);
    S.timer = setTimeout(flush, 600);
  }
  function flush() {
    clearTimeout(S.timer);
    if (!S.dirty) return S.saving;
    S.dirty = false;
    const snapshot = copyDoc(S.doc);
    S.saving = S.saving.then(async () => {
      try { const t = S.titleChanged; S.rev = await saveDraft(S.rev, snapshot, t ? { title: t } : {}); if (t && S.titleChanged === t) S.titleChanged = null; showSave((await anyWaiting()) ? 'Saved \u00b7 will upload' : 'Saved'); }
      catch (e) { console.warn('Plan save failed', e); S.dirty = true; showSave('NOT saved: ' + ((e && e.message) || 'error')); }
    });
    return S.saving;
  }

  // ── The drawing under the marks ──────────────────────────────────────────
  async function loadSource() {
    const bg = S.doc.bg;
    if (!bg) { S.srcImg = null; S.bgUrl = ''; return; }
    const data = await getImage(bg.src);
    if (!data) { toastMsg('The drawing under this plan is not on this device and there is no signal. You can still add marks, but you cannot see the drawing.'); S.srcImg = null; S.bgUrl = ''; return; }
    S.srcImg = await loadImage(data);
    rebuildBg();
  }
  function rebuildBg() {
    if (!S.srcImg || !S.doc.bg) { S.bgUrl = ''; return; }
    S.bgUrl = prepareBg(S.srcImg, S.doc.bg).toDataURL('image/jpeg', 0.85);
  }

  // ── Drawing the page ─────────────────────────────────────────────────────
  let raf = 0, rafUi = 0;
  function render(now) {
    if (now) { cancelAnimationFrame(raf); raf = 0; draw(); return; }
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); });
  }
  // Only the handles and the touch areas: they depend on the zoom, the drawing itself does not
  function renderUi(now) {
    if (now) { cancelAnimationFrame(rafUi); rafUi = 0; drawUi(); return; }
    if (!rafUi) rafUi = requestAnimationFrame(() => { rafUi = 0; drawUi(); });
  }
  function drawUi() { el.hit.innerHTML = hitMarkup(); el.ui.innerHTML = uiMarkup(); }
  function draw() {
    const d = S.doc, f = frame();
    el.page.setAttribute('width', f.w); el.page.setAttribute('height', f.h);
    if (S.bgUrl && d.bgBox) {
      const b = d.bgBox;
      el.bg.setAttribute('href', S.bgUrl); el.bg.setAttribute('x', b.x); el.bg.setAttribute('y', b.y); el.bg.setAttribute('width', b.w); el.bg.setAttribute('height', b.h); el.bg.removeAttribute('display');
    } else el.bg.setAttribute('display', 'none');
    const scene = buildScene(d, { layers: S.layers, coverage: S.cov === 'all' ? 'all' : S.cov === 'flagged', zones: S.zoneFill ? 'both' : 'lines', zoneAlpha: 0.22, patAlpha: 0.3, zoneLabels: S.zoneFill, numbers: true, labels: true, edit: true });
    el.marks.innerHTML = sceneToSvg(scene.items, { idPrefix: 'pe' });
    drawUi();
  }
  function pathOf(pts, close) { return 'M' + pts.map(p => round(p[0], 2) + ' ' + round(p[1], 2)).join('L') + (close ? 'Z' : ''); }
  function hitMarkup() {
    const objs = S.doc.objs.filter(o => isVisible(o, S.layers)), out = [];
    const stroke = 'fill="none" stroke="transparent" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" pointer-events="stroke"';
    ['zone', 'outline', 'dim', 'cab', 'pen', 'txt', 'sym', 'north'].forEach(t => objs.filter(o => o.t === t).forEach(o => {
      const id = `data-oid="${esc(o.id)}"`;
      if (o.t === 'sym') out.push(`<circle ${id} cx="${o.x}" cy="${o.y}" r="${Math.max(3.4, symbolReach(o) + 1)}" fill="transparent" pointer-events="all"/>`);
      else if (o.t === 'txt') { const w = textWidth(o.s, FS.label * (o.size || 1), 600) + 3; out.push(`<rect ${id} x="${o.x - w / 2}" y="${o.y - 2.8}" width="${w}" height="5.6" fill="transparent" pointer-events="all"/>`); }
      else if (o.t === 'north') out.push(`<circle ${id} cx="${o.x}" cy="${o.y}" r="7" fill="transparent" pointer-events="all"/>`);
      else if (o.t === 'dim') out.push(`<path ${id} d="${pathOf([o.a, o.b], false)}" ${stroke}/>`);
      else out.push(`<path ${id} d="${pathOf(o.pts, o.t === 'zone' || o.t === 'outline')}" ${stroke}/>`);
    }));
    return out.join('');
  }
  function uiMarkup() {
    const hr = 8 / pxPerMm(), sw = 1.3 / Math.max(1, pxPerMm() / 3);
    let s = '';
    const o = selObj();
    if (o && isVisible(o, S.layers)) {
      const hi = `fill="none" stroke="rgba(224,136,48,0.7)" stroke-width="${round(Math.max(0.9, 5 / pxPerMm()), 2)}" stroke-linecap="round" stroke-linejoin="round"`;
      if (o.t === 'sym') {
        const reach = symbolReach(o), rr = reach + 1.4, hx = o.x + Math.sin((o.rot || 0) * Math.PI / 180) * (reach + 4.5 + hr * 0.4), hy = o.y - Math.cos((o.rot || 0) * Math.PI / 180) * (reach + 4.5 + hr * 0.4);
        s += `<circle cx="${o.x}" cy="${o.y}" r="${rr}" ${hi} stroke-dasharray="1.2 0.9"/>`;
        s += `<path d="M${o.x} ${o.y}L${round(hx, 2)} ${round(hy, 2)}" stroke="rgba(224,136,48,0.7)" stroke-width="0.3" fill="none"/>`;
        s += `<circle data-h="rot" pointer-events="all" cx="${round(hx, 2)}" cy="${round(hy, 2)}" r="${round(hr, 2)}" fill="#fff" stroke="#c46a10" stroke-width="0.4"/><text x="${round(hx, 2)}" y="${round(hy + hr * 0.38, 2)}" font-size="${round(hr * 1.1, 2)}" text-anchor="middle" fill="#c46a10" pointer-events="none">\u21bb</text>`;
      } else if (o.t === 'txt') {
        const w = textWidth(o.s, FS.label * (o.size || 1), 600) + 3;
        s += `<rect x="${o.x - w / 2}" y="${o.y - 2.8}" width="${w}" height="5.6" rx="1" ${hi} stroke-dasharray="1.2 0.9"/>`;
      } else if (o.t === 'north') s += `<circle cx="${o.x}" cy="${o.y}" r="7" ${hi} stroke-dasharray="1.2 0.9"/>`;
      else if (o.t === 'dim') {
        s += `<path d="${pathOf([o.a, o.b], false)}" ${hi}/>`;
        [o.a, o.b].forEach((p, i) => { s += `<circle data-h="v" data-i="${i}" pointer-events="all" cx="${p[0]}" cy="${p[1]}" r="${round(hr, 2)}" fill="#fff" stroke="#c46a10" stroke-width="0.4"/>`; });
      } else {
        const close = o.t === 'zone' || o.t === 'outline';
        s += `<path d="${pathOf(o.pts, close)}" ${hi}/>`;
        if (o.t !== 'pen') {
          o.pts.forEach((p, i) => { s += `<circle data-h="v" data-i="${i}" pointer-events="all" cx="${p[0]}" cy="${p[1]}" r="${round(hr, 2)}" fill="${i === S.selV ? '#c46a10' : '#fff'}" stroke="#c46a10" stroke-width="0.4"/>`; });
          const n = close ? o.pts.length : o.pts.length - 1;
          for (let i = 0; i < n; i++) {
            const a = o.pts[i], b = o.pts[(i + 1) % o.pts.length];
            s += `<circle data-h="mid" data-i="${i}" pointer-events="all" cx="${round((a[0] + b[0]) / 2, 2)}" cy="${round((a[1] + b[1]) / 2, 2)}" r="${round(hr * 0.62, 2)}" fill="rgba(224,136,48,0.35)" stroke="#c46a10" stroke-width="0.25"/>`;
          }
        }
      }
    }
    if (S.draft) {
      const d = S.draft, closed = d.t !== 'cab', col = d.t === 'cab' ? CABLES[d.k].color : d.t === 'pen' ? C.ink : C.zoneLine;
      const pts = S.cursor && d.t !== 'pen' && d.pts.length ? d.pts.concat([S.cursor]) : d.pts;
      if (pts.length > 1) s += `<path d="${pathOf(pts, false)}" fill="none" stroke="${col}" stroke-width="0.5" stroke-dasharray="1.6 1" stroke-linecap="round" stroke-linejoin="round"/>`;
      d.pts.forEach((p, i) => { s += `<circle cx="${p[0]}" cy="${p[1]}" r="${round(hr * (i === 0 && closed ? 0.9 : 0.5), 2)}" fill="${i === 0 && closed ? '#fff' : col}" stroke="${col}" stroke-width="0.35"/>`; });
    }
    if (S.scaleDraft) {
      const a = S.scaleDraft.a, b = S.scaleDraft.b || S.cursor;
      s += `<circle cx="${a[0]}" cy="${a[1]}" r="${round(hr * 0.6, 2)}" fill="#d6249f"/>`;
      if (b) s += `<path d="${pathOf([a, b], false)}" stroke="#d6249f" stroke-width="0.45" stroke-dasharray="1.4 0.8" fill="none"/>`;
    }
    if (S.dimDraft) s += `<circle cx="${S.dimDraft[0]}" cy="${S.dimDraft[1]}" r="${round(hr * 0.6, 2)}" fill="#1c1010"/>`;
    if (S.snapHit) s += `<circle cx="${S.snapHit[0]}" cy="${S.snapHit[1]}" r="${round(hr * 0.75, 2)}" fill="none" stroke="#d6249f" stroke-width="0.35"/>`;
    return s;
  }

  // ── Messages and small dialogs ───────────────────────────────────────────
  function toastMsg(text) { setHint(text, 7000); }
  let hintTimer = 0;
  function setHint(text, ms = 0) { el.hint.innerHTML = text ? `<span>${esc(text)}</span>` : ''; clearTimeout(hintTimer); if (ms) hintTimer = setTimeout(updateHint, ms); }
  function updateHint() {
    const t = S.tool, d = S.draft;
    let h = '';
    if (t === 'select') h = S.sel ? 'Drag to move. Use the handles to reshape or turn it.' : 'Tap a mark to change it. Drag the background to move around. Pinch to zoom.';
    else if (t === 'device') { const a = S.armed, n = a.num != null ? a.num : nextFree(); h = `Tap the plan to place: ${SYMBOLS[a.k].label}${SYMBOLS[a.k].numbered ? (n != null ? ' no. ' + n : ' (no number)') : ''}`; }
    else if (t === 'cable') h = d ? 'Tap to add points. Press Finish when the run ends.' : 'Tap where the cable starts.';
    else if (t === 'zone') h = d ? 'Tap the corners of the zone. Tap the first dot or press Close shape to finish.' : 'Tap the first corner of the zone.';
    else if (t === 'outline') h = 'Tap the corners of the building. Coverage circles are cut off at this line.';
    else if (t === 'text') h = 'Tap where the words go.';
    else if (t === 'dim') h = S.dimDraft ? 'Tap the other end.' : 'Tap the first end of what you want to measure.';
    else if (t === 'pen') h = 'Draw with your finger or the mouse.';
    else if (t === 'north') h = 'Tap where the north arrow goes.';
    else if (t === 'scale') h = S.scaleDraft ? (S.scaleDraft.b ? '' : 'Tap the other end of the known length.') : 'Tap one end of a length you know, such as a wall or a door.';
    else if (t === 'drawing') h = 'Drag to move the whole plan. The marks move with it.';
    setHint(h);
  }
  function modal(build) {
    return new Promise(done => {
      const wrap = document.createElement('div');
      wrap.className = 'pe-modal';
      const card = document.createElement('div');
      card.className = 'pe-card';
      wrap.appendChild(card);
      root.appendChild(wrap);
      const close = v => { wrap.remove(); done(v); };
      wrap.addEventListener('pointerdown', e => { if (e.target === wrap) close(null); });
      build(card, close);
    });
  }
  const askText = (title, value = '', { ok = 'OK', placeholder = '', type = 'text', note = '' } = {}) => modal((card, close) => {
    card.innerHTML = `<h2>${esc(title)}</h2>${note ? `<p>${esc(note)}</p>` : ''}<input class="pe-in" style="width:100%" type="${type}" ${type === 'number' ? 'step="any" inputmode="decimal"' : ''} maxlength="120" placeholder="${esc(placeholder)}" value="${esc(value)}"><div class="pe-row" style="justify-content:flex-end"><button class="pe-btn" data-x="no">Cancel</button><button class="pe-btn on" data-x="ok">${esc(ok)}</button></div>`;
    const inp = card.querySelector('input');
    setTimeout(() => { inp.focus(); inp.select(); }, 30);
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') close(inp.value); if (e.key === 'Escape') close(null); });
    card.addEventListener('click', e => { const x = e.target.closest('[data-x]'); if (x) close(x.dataset.x === 'ok' ? inp.value : null); });
  });
  const confirmBox = (title, text, ok = 'OK', danger = false) => modal((card, close) => {
    card.innerHTML = `<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="pe-row" style="justify-content:flex-end"><button class="pe-btn" data-x="no">Cancel</button><button class="pe-btn ${danger ? 'danger' : 'on'}" data-x="ok">${esc(ok)}</button></div>`;
    card.addEventListener('click', e => { const x = e.target.closest('[data-x]'); if (x) close(x.dataset.x === 'ok'); });
  });

  // ── Objects ──────────────────────────────────────────────────────────────
  function add(o) { S.doc.objs.push(o); S.sel = o.id; S.selV = -1; commit(); refresh(); return o; }
  function remove(id) { S.doc.objs = S.doc.objs.filter(o => o.id !== id); if (S.sel === id) { S.sel = null; S.selV = -1; } commit(); refresh(); }
  function placeSymbol(p) {
    const k = S.armed.k, def = SYMBOLS[k];
    const o = { id: uid(), t: 'sym', k, x: p[0], y: p[1], rot: 0, sz: 1 };
    if (def.sized) { o.w = 6; o.h = 4; }
    if (def.numbered) { const n = S.armed.num != null && !usedNumbers().has(S.armed.num) ? S.armed.num : nextFree(); if (n != null) o.num = n; }
    if (def.cov && k !== 'mcp') o.cov = true;
    const lay = layerOf(o);
    if (lay in S.layers && !S.layers[lay]) S.layers[lay] = true;   // a mark must never land on a hidden layer
    S.doc.objs.push(o); S.sel = o.id;
    commit();
    S.armed.num = def.numbered ? nextFree() : null;
    refresh();
  }
  function finishDraft(close) {
    const d = S.draft;
    if (!d) return;
    if (d.t === 'cab' && d.pts.length >= 2) { const o = { id: uid(), t: 'cab', k: d.k, pts: d.pts.map(p => p.slice()) }; if (S.ctx.system === 'aov' && d.k === 'aov') o.sys = 'aov'; S.doc.objs.push(o); S.sel = o.id; }
    else if (d.t === 'zone' && d.pts.length >= 3) { const o = { id: uid(), t: 'zone', z: S.zoneNo, name: S.zoneName, pts: d.pts.map(p => p.slice()) }; S.doc.objs.push(o); S.sel = o.id; S.zoneNo = Math.min(99, S.zoneNo + 1); S.zoneName = ''; }
    else if (d.t === 'outline' && d.pts.length >= 3) { S.doc.objs = S.doc.objs.filter(o => o.t !== 'outline'); const o = { id: uid(), t: 'outline', pts: d.pts.map(p => p.slice()), vis: false }; S.doc.objs.push(o); S.sel = o.id; }
    else { S.draft = null; refresh(); return; }
    S.draft = null; S.selV = -1; commit(); refresh();
  }
  function addDraftPoint(p) {
    if (!S.draft) S.draft = { t: S.tool === 'cable' ? 'cab' : S.tool, k: S.cable, pts: [] };
    const d = S.draft, closed = d.t !== 'cab';
    if (closed && d.pts.length >= 3 && dist(p, d.pts[0]) < 9 / pxPerMm()) { finishDraft(true); return; }
    if (d.pts.length && dist(p, d.pts[d.pts.length - 1]) < 0.6) { if (d.t === 'cab') finishDraft(); return; }
    d.pts.push(p);
    refresh();
  }

  // ── Pointers ────────────────────────────────────────────────────────────
  function onDown(e) {
    if (S.menu) { S.menu = false; closeMenu(); }
    try { el.svg.setPointerCapture(e.pointerId); } catch (_) { /* fine */ }
    S.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (S.pointers.size === 2) {
      const [a, b] = [...S.pointers.values()];
      S.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      S.g = { kind: 'pinch' };
      return;
    }
    if (S.pointers.size > 2 || (S.g && S.g.kind === 'pinch')) return;
    const p = toMm(e), hit = e.target.closest ? e.target.closest('[data-oid],[data-h]') : null;
    const g = S.g = { id: e.pointerId, x0: e.clientX, y0: e.clientY, lx: e.clientX, ly: e.clientY, p0: p, moved: false, mouse: e.pointerType === 'mouse', kind: 'tap', hit };
    if (e.pointerType === 'mouse' && (e.button === 1 || e.button === 2)) { g.kind = 'pan'; return; }
    const t = S.tool;
    if (t === 'select') {
      if (hit && hit.dataset.h) { g.kind = 'handle'; g.h = hit.dataset.h; g.i = +hit.dataset.i; g.orig = copyObj(selObj()); if (g.h === 'mid') { insertMid(g); } }
      else if (hit && hit.dataset.oid) { S.sel = hit.dataset.oid; S.selV = -1; g.kind = 'move'; g.orig = copyObj(selObj()); refresh(); }
      else g.kind = 'pan';
    } else if (t === 'pen') {
      g.kind = 'pen'; S.draft = { t: 'pen', pts: [snapPlain(p)] };
    } else if (t === 'drawing') {
      g.kind = 'moveAll'; g.orig = copyDoc(S.doc);
    }
  }
  const snapPlain = p => { const f = frame(); return [round(clamp(p[0], 0, f.w), 2), round(clamp(p[1], 0, f.h), 2)]; };
  function insertMid(g) {
    const o = selObj(); if (!o) return;
    const a = o.pts[g.i], b = o.pts[(g.i + 1) % o.pts.length], m = [round((a[0] + b[0]) / 2, 2), round((a[1] + b[1]) / 2, 2)];
    o.pts.splice(g.i + 1, 0, m);
    g.h = 'v'; g.i = g.i + 1; g.orig = copyObj(o); g.inserted = true; S.selV = g.i;
    refresh();
  }
  function onMove(e) {
    const pt = S.pointers.get(e.pointerId);
    if (pt) { pt.x = e.clientX; pt.y = e.clientY; }
    if (S.pointers.size === 2 && S.pinch) {
      const [a, b] = [...S.pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1, cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      panBy(cx - S.pinch.cx, cy - S.pinch.cy);
      zoomAt(S.pinch.d / d, cx, cy);
      S.pinch = { d, cx, cy };
      return;
    }
    const g = S.g;
    if (!g || g.id !== e.pointerId) {
      if (e.pointerType === 'mouse' && S.pointers.size === 0 && (S.draft || S.scaleDraft)) { S.cursor = snap(toMm(e), { from: S.draft && S.draft.pts.length ? S.draft.pts[S.draft.pts.length - 1] : null }); render(); }
      return;
    }
    const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    if (!g.moved && Math.hypot(dx, dy) > (g.mouse ? 3 : 7)) g.moved = true;
    if (g.kind === 'tap' && g.moved) g.kind = 'pan';
    const p = toMm(e);
    if (g.kind === 'pan') { if (g.moved) panBy(e.clientX - g.lx, e.clientY - g.ly); }
    else if (g.kind === 'move' && g.moved) {
      const o = selObj(); if (!o) return;
      const k = copyObj(g.orig);
      const ref = k.t === 'sym' || k.t === 'txt' || k.t === 'north' ? [k.x, k.y] : k.t === 'dim' ? k.a : k.pts[0];
      const target = snap([ref[0] + (p[0] - g.p0[0]), ref[1] + (p[1] - g.p0[1])], { exclude: o.id });
      Object.keys(o).forEach(key => { delete o[key]; }); Object.assign(o, k);
      moveObj(o, target[0] - ref[0], target[1] - ref[1]);
      render();
    } else if (g.kind === 'handle' && g.moved) {
      const o = selObj(); if (!o) return;
      if (g.h === 'rot') { const deg = Math.atan2(p[1] - o.y, p[0] - o.x) * 180 / Math.PI + 90; o.rot = ((Math.round(deg / 15) * 15) % 360 + 360) % 360; }
      else if (g.h === 'v') {
        const q = snap(p, { exclude: o.id }), prev = o.t === 'dim' ? null : o.pts[g.i - 1] || null;
        if (o.t === 'dim') { const key = g.i === 0 ? 'a' : 'b'; o[key] = q; } else o.pts[g.i] = prev && o.t === 'cab' ? snap(p, { exclude: o.id, from: prev }) : q;
      }
      render();
    } else if (g.kind === 'pen') {
      const q = snapPlain(p), last = S.draft.pts[S.draft.pts.length - 1];
      if (dist(q, last) > 0.25) { S.draft.pts.push(q); render(); }
    } else if (g.kind === 'moveAll' && g.moved) {
      const ddx = round(p[0] - g.p0[0], 2), ddy = round(p[1] - g.p0[1], 2);
      S.doc = copyDoc(g.orig); shiftAll(ddx, ddy); render();
    }
    g.lx = e.clientX; g.ly = e.clientY;
  }
  function onUp(e) {
    S.pointers.delete(e.pointerId);
    try { el.svg.releasePointerCapture(e.pointerId); } catch (_) { /* fine */ }
    const g = S.g;
    if (g && g.kind === 'pinch') { if (S.pointers.size === 0) { S.g = null; S.pinch = null; } return; }
    if (!g || g.id !== e.pointerId) return;
    S.g = null;
    const p = toMm(e);
    if (g.kind === 'tap' && !g.moved && e.type !== 'pointercancel') tapAction(p);
    else if (g.kind === 'pan' && !g.moved && S.tool === 'select' && e.type !== 'pointercancel') { S.sel = null; S.selV = -1; refresh(); }
    else if ((g.kind === 'move' || g.kind === 'handle' || g.kind === 'moveAll') && (g.moved || g.inserted)) { commit(); refresh(); }
    else if (g.kind === 'handle' && !g.moved && g.h === 'v') { S.selV = g.i; refresh(); }
    else if (g.kind === 'pen') {
      const pts = simplify(S.draft.pts, 0.3); S.draft = null;
      if (pts.length >= 2) { const o = { id: uid(), t: 'pen', pts, col: C.ink, w: 0.5 }; S.doc.objs.push(o); S.sel = o.id; commit(); }
      refresh();
    } else if (g.kind === 'move' && !g.moved) refresh();
  }
  function shiftAll(dx, dy) {
    const d = S.doc;
    if (d.bgBox) { d.bgBox.x = round(d.bgBox.x + dx, 3); d.bgBox.y = round(d.bgBox.y + dy, 3); }
    d.objs.forEach(o => moveObj(o, dx, dy));
    if (d.scale && d.scale.line) { d.scale.line.a = [round(d.scale.line.a[0] + dx, 2), round(d.scale.line.a[1] + dy, 2)]; d.scale.line.b = [round(d.scale.line.b[0] + dx, 2), round(d.scale.line.b[1] + dy, 2)]; }
  }
  function growAll(f) {
    const d = S.doc, fr = frame(), c = [fr.w / 2, fr.h / 2], m = p => [round(c[0] + (p[0] - c[0]) * f, 2), round(c[1] + (p[1] - c[1]) * f, 2)];
    if (d.bgBox) { const a = m([d.bgBox.x, d.bgBox.y]); d.bgBox = { x: round(a[0], 3), y: round(a[1], 3), w: round(d.bgBox.w * f, 3), h: round(d.bgBox.h * f, 3) }; }
    d.objs.forEach(o => {
      if (o.t === 'sym' || o.t === 'txt' || o.t === 'north') { const q = m([o.x, o.y]); o.x = q[0]; o.y = q[1]; }
      else if (o.t === 'dim') { o.a = m(o.a); o.b = m(o.b); }
      else { o.pts = o.pts.map(m); if (Array.isArray(o.lab)) o.lab = m(o.lab); }
    });
    if (d.scale) { d.scale.mmPerM = round(d.scale.mmPerM * f, 5); if (d.scale.line) { d.scale.line.a = m(d.scale.line.a); d.scale.line.b = m(d.scale.line.b); } }
  }
  async function tapAction(p) {
    const t = S.tool;
    if (t === 'device') { placeSymbol(snap(p)); }
    else if (t === 'cable' || t === 'zone' || t === 'outline') { const last = S.draft && S.draft.pts.length ? S.draft.pts[S.draft.pts.length - 1] : null; addDraftPoint(snap(p, { from: t === 'cable' ? last : null })); }
    else if (t === 'text') {
      const q = snap(p), s = await askText('Words on the plan', '', { placeholder: S.textStyle === 'exit' ? 'e.g. FIRE EXIT' : 'e.g. Plant room' });
      if (s && s.trim()) add({ id: uid(), t: 'txt', x: q[0], y: q[1], s: s.trim().slice(0, 120), size: S.textSize, style: S.textStyle });
    } else if (t === 'north') {
      S.doc.objs = S.doc.objs.filter(o => o.t !== 'north');
      add({ id: uid(), t: 'north', x: snap(p)[0], y: snap(p)[1], rot: 0 });
    } else if (t === 'dim') {
      const q = snap(p);
      if (!S.dimDraft) { S.dimDraft = q; refresh(); }
      else { const a = S.dimDraft; S.dimDraft = null; if (dist(a, q) > 0.5) add({ id: uid(), t: 'dim', a, b: q }); else refresh(); }
    } else if (t === 'scale') {
      const q = snap(p);
      if (!S.scaleDraft) { S.scaleDraft = { a: q }; refresh(); }
      else if (!S.scaleDraft.b) {
        if (dist(S.scaleDraft.a, q) < 1) { toastMsg('That is too short. Tap the other end of the length.'); return; }
        S.scaleDraft.b = q; refresh();
        const s = await askText('How long is that in real life?', '', { ok: 'Set the scale', type: 'number', placeholder: 'metres', note: 'Type the length in metres, for example 4.2. Coverage circles and lengths use this.' });
        const m = parseFloat(String(s || '').replace(',', '.'));
        const sc = m > 0 ? scaleFromLine(S.scaleDraft.a, S.scaleDraft.b, m) : null;
        S.scaleDraft = null;
        if (sc) { S.doc.scale = sc; commit(); toastMsg(scaleText(S.doc)); }
        refresh();
      }
    }
  }
  function onWheel(e) { e.preventDefault(); zoomAt(Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), e.clientX, e.clientY); }
  function onDbl() { if (S.draft && S.draft.t === 'cab') finishDraft(); }
  function onKey(e) {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '')) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    else if (e.key === 'Escape') { if (S.draft || S.scaleDraft || S.dimDraft) { S.draft = null; S.scaleDraft = null; S.dimDraft = null; refresh(); } else if (S.sel) { S.sel = null; refresh(); } }
    else if (e.key === 'Enter') { if (S.draft) finishDraft(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && selObj() && S.tool === 'select') { e.preventDefault(); if (S.selV >= 0) deletePoint(); else remove(S.sel); }
    else if (e.key.startsWith('Arrow') && selObj()) {
      e.preventDefault();
      const step = e.shiftKey ? 2 : 0.5, o = selObj();
      moveObj(o, e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0);
      commit(); render();
    } else if (e.key === '+' || e.key === '=') zoomCentre(0.8);
    else if (e.key === '-') zoomCentre(1.25);
  }
  function deletePoint() {
    const o = selObj();
    if (!o || S.selV < 0 || !o.pts) return;
    const min = o.t === 'zone' || o.t === 'outline' ? 3 : 2;
    if (o.pts.length <= min) { toastMsg('A ' + (o.t === 'cab' ? 'cable' : 'shape') + ' needs at least ' + min + ' points. Delete the whole thing instead.'); return; }
    o.pts.splice(S.selV, 1); S.selV = -1; commit(); refresh();
  }

  // ── Panels ─────────────────────────────────────────────────────────────────
  const chip = (act, v, label, on, extra = '') => `<button class="pe-chip${on ? ' on' : ''}" data-act="${act}" data-v="${esc(v)}" ${extra}>${label}</button>`;
  const dirPad = (act, cur) => `<div class="pe-dirs">${DIR_ORDER.map(d => d ? `<button data-act="${act}" data-v="${d}" class="${cur === d ? 'on' : ''}" aria-label="${d}">${DIR_ARROW[d]}</button>` : '<span></span>').join('')}</div>`;
  function layerRow() {
    return `<h3>Show</h3><div class="pe-row">${LAYERS.map(l => chip('layer', l.id, esc(l.label), S.layers[l.id])).join('')}</div>
      <div class="pe-row"><label>Coverage</label>${chip('covmode', 'off', 'Off', S.cov === 'off')}${chip('covmode', 'flagged', 'Marked', S.cov === 'flagged')}${chip('covmode', 'all', 'All detectors', S.cov === 'all')}</div>
      <div class="pe-row">${chip('zonefill', '', 'Zone colours', S.zoneFill)}${chip('snapto', '', 'Snap to points', S.snapTo)}${chip('grid', '', 'Snap to grid', S.grid)}</div>`;
  }
  function panelHtml() {
    const o = selObj(), t = S.tool;
    let h = '';
    if (t === 'select') h += o ? objectPanel(o) : `<h3>Plan</h3><p>Tap a mark to change it. Drag it to move it. Use the tools on the ${window.innerWidth > 820 ? 'left' : 'bottom'} to add more.</p>${summaryHtml()}`;
    else if (t === 'device') h += devicePanel();
    else if (t === 'cable') h += cablePanel();
    else if (t === 'zone') h += zonePanel();
    else if (t === 'outline') h += `<h3>Building outline</h3><p>Trace the outside walls. Coverage circles are cut off at this line, so they do not show outside the building. It is not printed unless you tick Show the line.</p>${S.draft ? `<div class="pe-row"><button class="pe-btn on" data-act="finish">Close shape</button><button class="pe-btn" data-act="undopt">Undo point</button><button class="pe-btn" data-act="cancel">Cancel</button></div>` : ''}`;
    else if (t === 'text') h += `<h3>Words</h3><div class="pe-row">${chip('tstyle', 'label', 'Label', S.textStyle === 'label')}${chip('tstyle', 'exit', 'Fire exit', S.textStyle === 'exit')}${chip('tstyle', 'plain', 'Plain', S.textStyle === 'plain')}</div><div class="pe-row"><label>Size</label>${[[0.8, 'S'], [1, 'M'], [1.3, 'L']].map(([v, l]) => chip('tsize', v, l, S.textSize === v)).join('')}</div><p>Tap the plan, then type the words.</p>`;
    else if (t === 'dim') h += `<h3>Measure</h3><p>${mmPerM(S.doc) ? 'Tap both ends. The length is worked out from the scale.' : 'Set the scale first (the Scale tool), then the length is worked out for you. You can also type your own length afterwards.'}</p>`;
    else if (t === 'pen') h += `<h3>Pencil</h3><p>Draw freehand notes. Two fingers move and zoom the plan.</p>`;
    else if (t === 'north') h += `<h3>North arrow</h3><p>Tap the plan to put the north arrow there. Then select it to turn it.</p>`;
    else if (t === 'scale') h += scalePanel();
    else if (t === 'drawing') h += drawingPanel();
    h += layerRow();
    el.panel.innerHTML = h;
  }
  function summaryHtml() {
    const d = S.doc, nums = numbersIn(d).length, sc = mmPerM(d) ? scaleText(d) : 'Scale not set';
    let h = `<div class="pe-note">${d.objs.length} mark${d.objs.length === 1 ? '' : 's'} \u00b7 ${nums} numbered \u00b7 ${esc(sc)}</div>`;
    if (!mmPerM(d)) h += `<div class="pe-note pe-warn">The scale is not set, so coverage circles and lengths cannot be shown. Use the Scale tool.</div>`;
    if (schedule().length) h += scheduleHtml(false);
    return h;
  }
  function scheduleHtml(arm) {
    const u = usedNumbers(), rows = schedule();
    return `<h3>Device list of this certificate</h3><div class="pe-list">${rows.map(r => {
      const placed = u.has(r.no);
      return `<button class="pe-li${arm && S.armed.num === r.no ? ' on' : ''}" ${arm ? `data-act="row" data-v="${r.no}"` : 'disabled'}><span class="no">${r.no}</span><span>${esc(r.type || 'Device')}${r.location ? ' \u00b7 ' + esc(r.location) : ''}${r.skip ? ' (taken out)' : ''}</span><span class="st${placed ? '' : ' no'}">${placed ? 'on a plan' : r.skip ? '' : 'not placed'}</span></button>`;
    }).join('') || '<p>The device list is empty.</p>'}</div>`;
  }
  function devicePanel() {
    let h = `<h3>Place a device</h3>`;
    if (schedule().length) h += `<p>Tap a row to place that device. The number and kind come from the list.</p>${scheduleHtml(true)}`;
    h += SYMBOL_GROUPS.map(g => `<h3>${esc(g.label)}</h3><div class="pe-pal">${g.keys.filter(k => relevant(k)).map(k => `<button class="pe-sym${S.armed.k === k ? ' on' : ''}" data-act="sym" data-v="${k}">${symIcon(k)}<span>${esc(SYMBOLS[k].label.replace(/ \(.*\)/, ''))}</span></button>`).join('')}</div>`).join('');
    if (SYMBOLS[S.armed.k].numbered) h += `<div class="pe-row"><label>Next number</label><input class="pe-in" type="number" min="1" max="9999" data-f="armnum" placeholder="none" value="${S.armed.num != null ? S.armed.num : (nextFree() || '')}"></div>`;
    return h;
  }
  const relevant = () => true;   // every symbol stays in the palette, whichever layers are switched on
  function cablePanel() {
    const kinds = Object.keys(CABLES).filter(k => CABLES[k].sys === 'both' || CABLES[k].sys === (S.ctx.system || 'fire') || !S.ctx.system);
    return `<h3>Cable runs</h3><p>Five kinds, told apart by the line style as well as the colour, so a black and white print still reads.</p>
      <div class="pe-list">${kinds.map(k => `<button class="pe-li${S.cable === k ? ' on' : ''}" data-act="cable" data-v="${k}">${cableSample(k)}<span>${esc(CABLES[k].label)}</span></button>`).join('')}</div>
      <div class="pe-row">${chip('ortho', '', 'Straight lines (45\u00b0 steps)', S.ortho)}</div>
      ${S.draft ? `<div class="pe-row"><button class="pe-btn on" data-act="finish">Finish</button><button class="pe-btn" data-act="undopt">Undo point</button><button class="pe-btn" data-act="cancel">Cancel</button></div>` : ''}`;
  }
  function zonePanel() {
    return `<h3>Zones</h3><p>Trace each zone, one at a time. Each zone gets its own colour and pattern, so the zone plan still reads in black and white.</p>
      <div class="pe-row"><label>Zone number</label><button class="pe-btn small" data-act="znum" data-v="-1">\u2212</button><input class="pe-in" style="max-width:70px" type="number" min="1" max="99" data-f="zoneno" value="${S.zoneNo}"><button class="pe-btn small" data-act="znum" data-v="1">+</button></div>
      <div class="pe-row"><label>Name</label><input class="pe-in" data-f="zonename" maxlength="80" placeholder="e.g. Ground floor communal" value="${esc(S.zoneName)}"></div>
      ${S.draft ? `<div class="pe-row"><button class="pe-btn on" data-act="finish">Close shape</button><button class="pe-btn" data-act="undopt">Undo point</button><button class="pe-btn" data-act="cancel">Cancel</button></div>` : ''}
      <h3>Zone plan</h3><p>On the zone plan this sheet is turned so the control panel is on the top wall, as you see it standing in front of it. Which wall of this plan is the panel on?</p>
      <div class="pe-row">${[['', 'Not set'], ['top', 'Top'], ['right', 'Right'], ['bottom', 'Bottom'], ['left', 'Left']].map(([v, l]) => chip('wall', v, l, (S.doc.panelWall || '') === v)).join('')}</div>
      <div class="pe-row"><button class="pe-btn" data-act="zprev">See the zone plan</button></div>`;
  }
  function scalePanel() {
    const sc = S.doc.scale;
    return `<h3>Scale</h3><div class="pe-note ${sc ? '' : 'pe-warn'}">${sc ? esc(scaleText(S.doc)) + (sc.how === 'line' ? ' \u00b7 taken from a known length of ' + sc.line.m + ' m' : ' \u00b7 chosen') : 'Not set yet'}</div>
      <p>The best way: tap the two ends of a length you know (a wall or a door), then type how long it is.</p>
      <div class="pe-row"><button class="pe-btn on" data-act="scaleline">Draw over a known length</button></div>
      <p>Or, for a drawing made at a printed scale, choose it. Tick this only if the plan fills the page at this scale.</p>
      <div class="pe-row">${SCALES.map(n => chip('scalepreset', n, '1:' + n, sc && sc.how === 'preset' && Math.abs(sc.mmPerM - 1000 / n) < 0.001)).join('')}</div>
      ${sc ? `<div class="pe-row"><button class="pe-btn small danger" data-act="noscale">Clear the scale</button></div>` : ''}`;
  }
  function drawingPanel() {
    const d = S.doc, bg = d.bg, f = frame();
    let h = `<h3>Drawing</h3>`;
    h += bg ? `<div class="pe-note">${esc(bg.name || 'Drawing')}${bg.origin === 'pdf' ? ' (imported PDF)' : bg.origin === 'photo' ? ' (photo)' : ''}</div>` : `<div class="pe-note">No drawing under this plan: it was started blank.</div>`;
    h += `<p>Drag the plan to move it. The marks move with it.</p><div class="pe-row"><button class="pe-btn" data-act="bgbigger">Larger</button><button class="pe-btn" data-act="bgsmaller">Smaller</button><button class="pe-btn" data-act="bgfit">Fit to page</button></div>`;
    if (bg) {
      h += `<div class="pe-row"><button class="pe-btn" data-act="bgrot" ${noMarks() ? '' : 'disabled'}>Turn 90\u00b0</button><button class="pe-btn" data-act="bgcrop" ${noMarks() ? '' : 'disabled'}>Crop</button></div>`;
      if (!noMarks()) h += `<p>Turn or crop the drawing before you mark it. Delete the marks first if you need to.</p>`;
      if (bg.hide && bg.hide.length) h += `<div class="pe-row">${chip('bghide', '', 'Hide the drawing\u2019s own words', bg.hideOn !== false)}</div><p>Hides the words that were in the PDF (room names, notes) so the marks are easier to read.</p>`;
    }
    h += `<h3>Sheet</h3><div class="pe-row">${chip('orient', 'landscape', 'Landscape', d.orient === 'landscape', noMarks() ? '' : 'disabled')}${chip('orient', 'portrait', 'Portrait', d.orient === 'portrait', noMarks() ? '' : 'disabled')}</div>`;
    if (!noMarks()) h += `<p>The shape of the sheet can only change before any marks are added.</p>`;
    return h;
  }
  function objectPanel(o) {
    const del = `<div class="pe-row"><button class="pe-btn small" data-act="dup">Duplicate</button><button class="pe-btn small danger" data-act="del">Delete</button></div>`;
    if (o.t === 'sym') {
      const def = SYMBOLS[o.k], cov = def.cov;
      let h = `<h3>${esc(def.label)}</h3>`;
      h += `<div class="pe-row"><label>Kind</label><select class="pe-in" data-f="kind">${SYMBOL_GROUPS.map(g => `<optgroup label="${esc(g.label)}">${g.keys.map(k => `<option value="${k}" ${o.k === k ? 'selected' : ''}>${esc(SYMBOLS[k].label)}</option>`).join('')}</optgroup>`).join('')}</select></div>`;
      if (def.numbered) {
        const r = o.num ? rowOf(o.num) : null;
        h += `<div class="pe-row"><label>Number</label><input class="pe-in" type="number" min="1" max="9999" data-f="num" value="${o.num || ''}" placeholder="none"></div>`;
        if (schedule().length) h += r ? `<div class="pe-note">Row ${r.no} of the device list: ${esc(r.type || 'device')}${r.location ? ', ' + esc(r.location) : ''}</div>` : (o.num ? `<div class="pe-note pe-warn">Number ${o.num} is not in this certificate\u2019s device list.</div>` : '');
        if (o.num && usedNumbers().size && countNumber(o.num) > 1) h += `<div class="pe-note pe-warn">Number ${o.num} is used more than once.</div>`;
      }
      h += `<div class="pe-row"><label>Words</label><input class="pe-in" data-f="lab" maxlength="60" placeholder="optional label" value="${esc(o.lab || '')}"></div>`;
      h += `<div class="pe-row"><label>Size</label>${[[0.8, 'S'], [1, 'M'], [1.3, 'L']].map(([v, l]) => chip('sz', v, l, Math.abs((o.sz || 1) - v) < 0.01)).join('')}</div>`;
      h += `<div class="pe-row"><label>Turn</label><button class="pe-btn small" data-act="rot" data-v="-90">\u21ba 90\u00b0</button><button class="pe-btn small" data-act="rot" data-v="90">\u21bb 90\u00b0</button><input class="pe-in" style="max-width:80px" type="number" step="5" data-f="rot" value="${Math.round(o.rot || 0)}" aria-label="Degrees"></div>`;
      if (def.sized) h += `<div class="pe-row"><label>Vent size</label><input class="pe-in" style="max-width:80px" type="number" step="0.5" min="1" max="80" data-f="w" value="${o.w}" aria-label="Width mm"><span>\u00d7</span><input class="pe-in" style="max-width:80px" type="number" step="0.5" min="1" max="80" data-f="h" value="${o.h}" aria-label="Height mm"><span>mm</span></div>`;
      if (def.numbered) h += `<div class="pe-row"><label>Number sits</label>${dirPad('lo', o.lo || 'ne')}</div>`;
      if (o.lab) h += `<div class="pe-row"><label>Words sit</label>${dirPad('ld', o.ld || 'e')}</div>`;
      if (cov) {
        h += `<div class="pe-row">${chip('covsym', '', 'Show a coverage circle', !!o.cov)}</div>`;
        if (o.cov) h += `<div class="pe-row"><label>Radius (m)</label><input class="pe-in" style="max-width:90px" type="number" step="0.1" min="0.5" max="200" data-f="r" value="${o.r || ''}" placeholder="${COVERAGE[cov]}"><span style="font-size:12px;color:#5a4a4a">typical ${COVERAGE[cov]} m</span></div>${mmPerM(S.doc) ? '' : '<div class="pe-note pe-warn">Set the scale to see coverage circles.</div>'}`;
      }
      return h + del;
    }
    if (o.t === 'cab') {
      let h = `<h3>Cable</h3><div class="pe-list">${Object.keys(CABLES).map(k => `<button class="pe-li${o.k === k ? ' on' : ''}" data-act="cabkind" data-v="${k}">${cableSample(k)}<span>${esc(CABLES[k].label)}</span></button>`).join('')}</div>`;
      h += `<div class="pe-row"><label>Label</label><input class="pe-in" data-f="lab" maxlength="40" placeholder="e.g. 2.5mm FP200" value="${esc(o.lab || '')}"></div>`;
      if (o.lab) h += `<div class="pe-row"><label>Label sits</label><button class="pe-btn small" data-act="labat" data-v="-0.1">\u25c0</button><button class="pe-btn small" data-act="labat" data-v="0.1">\u25b6</button></div>`;
      h += `<p>Drag the round handles to reshape it. Tap a handle, then Delete point, to remove a bend. Drag a faint dot to add one.</p>`;
      if (S.selV >= 0) h += `<div class="pe-row"><button class="pe-btn small danger" data-act="delpt">Delete point</button></div>`;
      return h + del;
    }
    if (o.t === 'zone') {
      return `<h3>Zone ${o.z}</h3><div class="pe-row"><label>Number</label><input class="pe-in" style="max-width:80px" type="number" min="1" max="99" data-f="z" value="${o.z}"></div>
        <div class="pe-row"><label>Name</label><input class="pe-in" data-f="name" maxlength="80" value="${esc(o.name || '')}" placeholder="optional"></div>
        <div class="pe-row">${chip('zedge', '', 'Draw the whole outline on the sheet', o.edge === 'all')}</div>
        <p>Between two zones the boundary is always drawn. Tap a handle, then Delete point, to remove a corner.</p>${S.selV >= 0 ? `<div class="pe-row"><button class="pe-btn small danger" data-act="delpt">Delete point</button></div>` : ''}${del}`;
    }
    if (o.t === 'outline') return `<h3>Building outline</h3><div class="pe-row">${chip('outvis', '', 'Show the line on the plan', !!o.vis)}</div><p>Coverage circles are cut off at this outline.</p>${S.selV >= 0 ? `<div class="pe-row"><button class="pe-btn small danger" data-act="delpt">Delete point</button></div>` : ''}${del}`;
    if (o.t === 'txt') return `<h3>Words</h3><div class="pe-row"><input class="pe-in" data-f="s" maxlength="120" value="${esc(o.s)}"></div><div class="pe-row">${chip('txtstyle', 'label', 'Label', o.style === 'label')}${chip('txtstyle', 'exit', 'Fire exit', o.style === 'exit')}${chip('txtstyle', 'plain', 'Plain', o.style === 'plain')}</div><div class="pe-row"><label>Size</label>${[[0.8, 'S'], [1, 'M'], [1.3, 'L']].map(([v, l]) => chip('txtsize', v, l, Math.abs((o.size || 1) - v) < 0.01)).join('')}</div>${del}`;
    if (o.t === 'dim') return `<h3>Measurement</h3><div class="pe-row"><label>Shows</label><input class="pe-in" data-f="lab" maxlength="30" value="${esc(o.lab || '')}" placeholder="${mmPerM(S.doc) ? 'worked out from the scale' : 'type a length, e.g. 4.2 m'}"></div>${del}`;
    if (o.t === 'north') return `<h3>North arrow</h3><div class="pe-row"><label>Turn</label><button class="pe-btn small" data-act="nrot" data-v="-45">\u21ba 45\u00b0</button><button class="pe-btn small" data-act="nrot" data-v="45">\u21bb 45\u00b0</button><input class="pe-in" style="max-width:80px" type="number" step="5" data-f="nrotf" value="${Math.round(o.rot || 0)}"></div>${del}`;
    if (o.t === 'pen') return `<h3>Pencil mark</h3><div class="pe-row"><label>Thickness</label>${[[0.3, 'Thin'], [0.5, 'Normal'], [1, 'Thick']].map(([v, l]) => chip('pensize', v, l, Math.abs(o.w - v) < 0.01)).join('')}</div>${del}`;
    return del;
  }
  const countNumber = n => [S.doc, ...(S.ctx.otherDocs || [])].reduce((a, d) => a + numbersIn(d).filter(x => x === n).length, 0);

  // ── Panel events ────────────────────────────────────────────────────────────
  function setTool(t) {
    S.tool = t; S.draft = null; S.scaleDraft = null; S.dimDraft = null; S.cursor = null;
    if (t !== 'select' && t !== 'device') { /* keep the selection so its handles stay while you look */ }
    if (t === 'device') { S.sel = null; S.selV = -1; if (SYMBOLS[S.armed.k].numbered && S.armed.num == null) S.armed.num = nextFree(); }
    refresh();
  }
  function refresh() { renderTools(); panelHtml(); updateHint(); render(true); }
  function renderTools() {
    el.tools.innerHTML = TOOLS.map(([id, ic, label]) => `<button class="pe-tool${S.tool === id ? ' on' : ''}" data-act="tool" data-v="${id}" aria-label="${label}" aria-pressed="${S.tool === id}"><span class="ic">${ic}</span>${label}</button>`).join('');
    root.querySelector('[data-act="undo"]').disabled = S.hi <= 0;
    root.querySelector('[data-act="redo"]').disabled = S.hi >= S.hist.length - 1;
  }
  async function onAct(act, v, btn) {
    const o = selObj(), d = S.doc;
    switch (act) {
      case 'tool': setTool(v); return;
      case 'done': await finish(); return;
      case 'undo': undo(); return;
      case 'redo': redo(); return;
      case 'menu': toggleMenu(); return;
      case 'zin': zoomCentre(0.8); return;
      case 'zout': zoomCentre(1.25); return;
      case 'fit': fit(); render(true); return;
      case 'layer': S.layers[v] = !S.layers[v]; if (S.sel && !selObj()) S.sel = null; refresh(); return;
      case 'covmode': S.cov = v; refresh(); return;
      case 'zonefill': S.zoneFill = !S.zoneFill; refresh(); return;
      case 'snapto': S.snapTo = !S.snapTo; refresh(); return;
      case 'grid': S.grid = !S.grid; refresh(); return;
      case 'sym': S.armed.k = v; S.armed.num = SYMBOLS[v].numbered ? (S.armed.num != null ? S.armed.num : nextFree()) : null; if (S.tool !== 'device') S.tool = 'device'; refresh(); return;
      case 'row': { const r = rowOf(+v); if (!r) return; S.armed.num = r.no; S.armed.k = guessKind(r.type, S.ctx.system) || (SYMBOLS[S.armed.k].numbered ? S.armed.k : 'smoke'); refresh(); return; }
      case 'cable': S.cable = v; if (S.draft && S.draft.t === 'cab') S.draft.k = v; refresh(); return;
      case 'ortho': S.ortho = !S.ortho; refresh(); return;
      case 'finish': finishDraft(); return;
      case 'undopt': if (S.draft) { S.draft.pts.pop(); if (!S.draft.pts.length) S.draft = null; refresh(); } return;
      case 'cancel': S.draft = null; refresh(); return;
      case 'tstyle': S.textStyle = v; refresh(); return;
      case 'tsize': S.textSize = +v; refresh(); return;
      case 'znum': S.zoneNo = clamp(S.zoneNo + (+v), 1, 99); refresh(); return;
      case 'wall': d.panelWall = v; commit(); refresh(); return;
      case 'zprev': previewZone(); return;
      case 'scaleline': S.scaleDraft = null; S.tool = 'scale'; refresh(); toastMsg('Tap the two ends of a length you know.'); return;
      case 'scalepreset': d.scale = scaleFromRatio(+v); commit(); refresh(); return;
      case 'noscale': d.scale = null; commit(); refresh(); return;
      case 'bgbigger': growAll(1.1); commit(); refresh(); return;
      case 'bgsmaller': growAll(1 / 1.1); commit(); refresh(); return;
      case 'bgfit': refit(); return;
      case 'bgrot': rotateBg(); return;
      case 'bgcrop': cropBg(); return;
      case 'bghide': d.bg.hideOn = d.bg.hideOn === false; rebuildBg(); commit(); refresh(); return;
      case 'orient': if (noMarks() && v !== d.orient) { d.orient = v; if (d.bg) d.bgBox = fitBox(bgSize(d.bg).w, bgSize(d.bg).h, frame()); commit(); fit(); refresh(); } return;
      case 'del': if (o) remove(o.id); return;
      case 'dup': if (o) { const c = copyObj(o); c.id = uid(); moveObj(c, 3, 3); if (c.num != null && isNumbered(c)) delete c.num; S.doc.objs.push(c); S.sel = c.id; commit(); refresh(); } return;
      case 'delpt': deletePoint(); return;
      case 'rot': if (o) { o.rot = (((o.rot || 0) + (+v)) % 360 + 360) % 360; commit(); refresh(); } return;
      case 'sz': if (o) { o.sz = +v; commit(); refresh(); } return;
      case 'lo': if (o) { o.lo = v; commit(); refresh(); } return;
      case 'ld': if (o) { o.ld = v; commit(); refresh(); } return;
      case 'covsym': if (o) { if (o.cov) { delete o.cov; delete o.r; } else o.cov = true; commit(); refresh(); } return;
      case 'cabkind': if (o) { o.k = v; commit(); refresh(); } return;
      case 'labat': if (o) { o.labAt = clamp(round((o.labAt || 0.5) + (+v), 2), 0.05, 0.95); commit(); refresh(); } return;
      case 'zedge': if (o) { if (o.edge === 'all') delete o.edge; else o.edge = 'all'; commit(); refresh(); } return;
      case 'outvis': if (o) { o.vis = !o.vis; commit(); refresh(); } return;
      case 'txtstyle': if (o) { o.style = v; commit(); refresh(); } return;
      case 'txtsize': if (o) { o.size = +v; commit(); refresh(); } return;
      case 'nrot': if (o) { o.rot = (((o.rot || 0) + (+v)) % 360 + 360) % 360; commit(); refresh(); } return;
      case 'pensize': if (o) { o.w = +v; commit(); refresh(); } return;
    }
  }
  function onField(f, value, input) {
    const o = selObj(), n = parseFloat(String(value).replace(',', '.'));
    switch (f) {
      case 'armnum': S.armed.num = n >= 1 ? Math.floor(n) : null; updateHint(); return;
      case 'zoneno': S.zoneNo = n >= 1 ? Math.min(99, Math.floor(n)) : 1; return;
      case 'zonename': S.zoneName = String(value).slice(0, 80); return;
      case 'kind': if (o && SYMBOLS[value]) { o.k = value; if (SYMBOLS[value].sized) { o.w = o.w || 6; o.h = o.h || 4; } else { delete o.w; delete o.h; } if (!SYMBOLS[value].numbered) delete o.num; if (!SYMBOLS[value].cov) { delete o.cov; delete o.r; } commit(); refresh(); } return;
      case 'num': if (o) { if (n >= 1) o.num = Math.min(9999, Math.floor(n)); else delete o.num; commit(); render(); panelHtml(); } return;
      case 'lab': if (o) { if (String(value).trim()) o.lab = String(value).slice(0, o.t === 'cab' ? 40 : o.t === 'dim' ? 30 : 60); else delete o.lab; commit(); render(); if (o.t !== 'dim') panelHtml(); } return;
      case 'rot': if (o) { o.rot = ((Math.round(n || 0) % 360) + 360) % 360; commit(); render(); } return;
      case 'w': case 'h': if (o && n >= 1) { o[f] = clamp(n, 1, 80); commit(); render(); } return;
      case 'r': if (o) { if (n >= 0.5) o.r = clamp(n, 0.5, 200); else delete o.r; commit(); render(); } return;
      case 'z': if (o && n >= 1) { o.z = Math.min(99, Math.floor(n)); commit(); render(); } return;
      case 'name': if (o) { o.name = String(value).slice(0, 80); commit(); } return;
      case 's': if (o && String(value).trim()) { o.s = String(value).slice(0, 120); commit(); render(); } return;
      case 'nrotf': if (o) { o.rot = ((Math.round(n || 0) % 360) + 360) % 360; commit(); render(); } return;
    }
  }
  el.panel.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) onAct(b.dataset.act, b.dataset.v, b); });
  el.panel.addEventListener('change', e => { const i = e.target.closest('[data-f]'); if (i) onField(i.dataset.f, i.value, i); });
  el.panel.addEventListener('input', e => { const i = e.target.closest('[data-f]'); if (i && /^(lab|s|zonename|name)$/.test(i.dataset.f) && i.type !== 'number') onField(i.dataset.f, i.value, i); });
  el.tools.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) onAct(b.dataset.act, b.dataset.v, b); });
  root.querySelector('.pe-top').addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) onAct(b.dataset.act, b.dataset.v, b); });
  root.querySelector('.pe-zoom').addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) onAct(b.dataset.act, b.dataset.v, b); });
  el.title.addEventListener('change', async () => {
    const t = el.title.value.trim().slice(0, 120);
    if (t && t !== S.plan.title) { S.plan = { ...S.plan, title: t }; S.doc.title = t; S.changed = true; S.dirty = true; S.titleChanged = t; queueSave(); }
  });

  // ── Whole-plan changes ────────────────────────────────────────────────────
  function refit() {
    const d = S.doc;
    if (!d.bg) return;
    const bs = bgSize(d.bg), nb = fitBox(bs.w, bs.h, frame()), old = d.bgBox;
    if (old && old.w > 0) {
      // marks and scale follow the drawing
      const f = nb.w / old.w, ox = old.x, oy = old.y;
      const m = p => [round(nb.x + (p[0] - ox) * f, 2), round(nb.y + (p[1] - oy) * f, 2)];
      d.objs.forEach(o => {
        if (o.t === 'sym' || o.t === 'txt' || o.t === 'north') { const q = m([o.x, o.y]); o.x = q[0]; o.y = q[1]; }
        else if (o.t === 'dim') { o.a = m(o.a); o.b = m(o.b); }
        else { o.pts = o.pts.map(m); if (Array.isArray(o.lab)) o.lab = m(o.lab); }
      });
      if (d.scale) { d.scale.mmPerM = round(d.scale.mmPerM * f, 5); if (d.scale.line) { d.scale.line.a = m(d.scale.line.a); d.scale.line.b = m(d.scale.line.b); } }
    }
    d.bgBox = nb; commit(); refresh();
  }
  function rotateBg() {
    const d = S.doc;
    if (!d.bg || !noMarks()) return;
    d.bg.rot = (d.bg.rot + 90) % 360;
    const bs = bgSize(d.bg);
    d.orient = orientFor(bs.w, bs.h);
    d.bgBox = fitBox(bs.w, bs.h, frame()); d.scale = d.scale ? null : d.scale;
    rebuildBg(); commit(); fit(); refresh();
  }
  async function cropBg() {
    const d = S.doc;
    if (!d.bg || !S.srcImg || !noMarks()) return;
    const bg = d.bg, W = bg.w, H = bg.h, start = bg.crop || { x: 0, y: 0, w: W, h: H };
    const crop = await modal((card, close) => {
      const sc = Math.min(1, 520 / W, 420 / H);
      card.style.maxWidth = '600px';
      card.innerHTML = `<h2>Crop the drawing</h2><p>Drag the corners to keep only the part you want.</p><svg data-x="svg" viewBox="0 0 ${W} ${H}" style="width:100%;max-height:60vh;touch-action:none;background:#ddd;border:1px solid #cdbcae" preserveAspectRatio="xMidYMid meet"></svg><div class="pe-row" style="justify-content:flex-end"><button class="pe-btn" data-x="all">Use the whole picture</button><button class="pe-btn" data-x="no">Cancel</button><button class="pe-btn on" data-x="ok">Crop</button></div>`;
      const svg = card.querySelector('svg'), r = { ...start }, hs = Math.max(W, H) * 0.035;
      const paint = () => {
        svg.innerHTML = `<image href="${esc(S.srcImg.src)}" width="${W}" height="${H}"/><path d="M0 0H${W}V${H}H0Z M${r.x} ${r.y}V${r.y + r.h}H${r.x + r.w}V${r.y}Z" fill="rgba(28,16,16,.55)" fill-rule="evenodd"/><rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="none" stroke="#e08830" stroke-width="${hs * 0.12}"/>` +
          [[r.x, r.y, 'nw'], [r.x + r.w, r.y, 'ne'], [r.x + r.w, r.y + r.h, 'se'], [r.x, r.y + r.h, 'sw']].map(([x, y, c]) => `<circle data-c="${c}" cx="${x}" cy="${y}" r="${hs}" fill="#fff" stroke="#c46a10" stroke-width="${hs * 0.15}"/>`).join('');
      };
      paint();
      let drag = null;
      svg.addEventListener('pointerdown', e => { const c = e.target.closest('[data-c]'); if (!c) return; drag = c.dataset.c; svg.setPointerCapture(e.pointerId); });
      svg.addEventListener('pointermove', e => {
        if (!drag) return;
        const m = svg.getScreenCTM().inverse(), p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m), x = clamp(p.x, 0, W), y = clamp(p.y, 0, H), min = Math.max(20, W * 0.05);
        const x2 = r.x + r.w, y2 = r.y + r.h;
        if (drag.includes('w')) { r.x = Math.min(x, x2 - min); r.w = x2 - r.x; } else r.w = Math.max(min, x - r.x);
        if (drag.includes('n')) { r.y = Math.min(y, y2 - min); r.h = y2 - r.y; } else r.h = Math.max(min, y - r.y);
        paint();
      });
      svg.addEventListener('pointerup', () => { drag = null; });
      card.addEventListener('click', e => { const x = e.target.closest('[data-x]'); if (!x || x.dataset.x === 'svg') return; close(x.dataset.x === 'ok' ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) } : x.dataset.x === 'all' ? 'all' : null); });
    });
    if (!crop) return;
    bg.crop = crop === 'all' || (crop.w >= W - 2 && crop.h >= H - 2) ? null : crop;
    const bs = bgSize(bg);
    d.orient = orientFor(bs.w, bs.h); d.bgBox = fitBox(bs.w, bs.h, frame()); d.scale = null;
    rebuildBg(); commit(); fit(); refresh();
  }
  async function previewZone() {
    const fr = ZONE_FRAME_MM(1), { zd, opts } = zoneSceneArgs(S.doc, fr, { bg: S.bgUrl || null });
    const scene = buildScene(zd, opts);
    await modal((card, close) => {
      card.style.maxWidth = '520px';
      card.innerHTML = `<h2>Zone plan</h2><p>This is how the zone plan looks next to the control panel. The panel is on the top wall.</p><svg class="pe-prev" viewBox="0 0 ${fr.w} ${fr.h}" style="width:100%;background:#fff">${sceneToSvg(scene.items, { idPrefix: 'zp' })}</svg><div class="pe-row" style="justify-content:flex-end"><button class="pe-btn on" data-x="ok">Close</button></div>`;
      card.addEventListener('click', e => { if (e.target.closest('[data-x]')) close(true); });
    });
  }

  // ── The menu ────────────────────────────────────────────────────────────
  let menuEl = null;
  function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; } S.menu = false; }
  function toggleMenu() {
    if (menuEl) { closeMenu(); return; }
    S.menu = true;
    menuEl = document.createElement('div');
    menuEl.className = 'pe-menu';
    menuEl.innerHTML = `<button data-m="zone">See the zone plan</button><button data-m="fit">Fit to the screen</button><button data-m="help">How to use the editor</button><button data-m="trash" style="color:#c01818">Delete this plan\u2026</button>`;
    root.appendChild(menuEl);
    menuEl.addEventListener('click', async e => {
      const b = e.target.closest('[data-m]'); if (!b) return;
      closeMenu();
      if (b.dataset.m === 'zone') previewZone();
      else if (b.dataset.m === 'fit') { fit(); render(true); }
      else if (b.dataset.m === 'help') modal((card, close) => {
        card.innerHTML = `<h2>How to use the editor</h2><p><b>Move around:</b> drag the background, or use two fingers. Pinch or use + and \u2212 to zoom.</p><p><b>Add a device:</b> choose Devices, pick the kind, tap the plan. Numbered devices take the next number from the certificate\u2019s list.</p><p><b>Change something:</b> choose Select, tap it, then use the panel or drag it. Drag the round handles to reshape or turn it.</p><p><b>Scale:</b> choose Scale, tap the two ends of a length you know, then type how long it is.</p><p><b>Undo:</b> the arrows at the top. Everything is saved on this device as you go.</p><div class="pe-row" style="justify-content:flex-end"><button class="pe-btn on" data-x="ok">Got it</button></div>`;
        card.addEventListener('click', ev => { if (ev.target.closest('[data-x]')) close(true); });
      });
      else if (b.dataset.m === 'trash') {
        if (await confirmBox('Delete this plan?', 'It goes to the Recycle Bin. Certificates already issued with it keep their own copy.', 'Delete the plan', true)) {
          await flush(); await trashPlan(S.plan.id); S.trashed = true; await finish(true);
        }
      }
    });
  }

  // ── Opening and closing ──────────────────────────────────────────────────
  let resolveFn;
  const result = new Promise(r => { resolveFn = r; });
  async function finish(skipSave) {
    if (S.draft && S.draft.pts.length >= 2 && S.draft.t !== 'pen') finishDraft();
    if (!skipSave) {
      await flush();
      // the last changes could not be stored on this device: the plan is not closed on them without being asked
      if (S.dirty && !(await confirmBox('The latest changes are not saved', 'They could not be stored on this device. If you close the plan now, they are lost.', 'Close and lose them', true))) return;
    }
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
    cancelAnimationFrame(raf); clearTimeout(S.timer);
    root.remove();
    document.body.style.overflow = prevOverflow;
    kick(0);
    resolveFn({ rev: S.rev, plan: S.plan, doc: S.doc, changed: S.changed, trashed: S.trashed });
  }
  function onResize() { applyView(); render(true); }

  el.svg.addEventListener('pointerdown', onDown);
  el.svg.addEventListener('pointermove', onMove);
  el.svg.addEventListener('pointerup', onUp);
  el.svg.addEventListener('pointercancel', onUp);
  el.svg.addEventListener('wheel', onWheel, { passive: false });
  el.svg.addEventListener('dblclick', onDbl);
  el.svg.addEventListener('contextmenu', e => { e.preventDefault(); if (S.draft) { S.draft = null; refresh(); } });
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);

  el.sub.textContent = `Revision ${S.rev.rev}${S.rev.status === 'draft' ? ' (draft)' : ''}${S.ctx.subtitle ? ' \u00b7 ' + S.ctx.subtitle : ''}`;
  showSave('');
  fit();
  renderTools(); panelHtml(); updateHint();
  await loadSource().catch(e => { console.warn('Plan: drawing not loaded', e); toastMsg('The drawing under this plan could not be shown.'); });
  fit(); refresh();
  if (S.doc.objs.length) { /* keep the sheet as it is */ }
  // for the tests and for support: a way to look at the editor's state
  root.__pe = { S, refresh, place: placeSymbol, onAct, onField, undo, redo, flush, finish, setTool, toMm, snap, tap: tapAction };
  return result;
}
