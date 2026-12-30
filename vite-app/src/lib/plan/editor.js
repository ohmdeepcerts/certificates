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
  isVisible, isWall, isClosedWall, layerOf, mmPerM, scaleFromLine, scaleFromRatio, scaleText, fitBox, bgSize, bgToSheet, R_SYMBOL, orientFor, isNumbered, numbersIn, guessKind, esc, moveObj, SIZE_LIMITS,
} from './model.js';
import { buildScene, textWidth } from './scene.js';
import { sceneToSvg } from './draw-svg.js';
import { symbolShapes, placeShapes, symbolReach } from './symbols.js';
import { simplify } from './geom.js';
import { getImage, saveDraft, trashPlan, anyWaiting, kick } from './store.js';
import { loadImage, prepareBg, zoneSceneArgs, ZONE_FRAME_MM } from './render.js';
import { addEditorCss } from './editor-css.js';

const GRID = 0.5;                 // mm on the sheet
const svgIc = d => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">${d}</svg>`;
// The tools in the order they are needed when a plan is drawn from nothing: walls first, then the devices, the cables and the rest
const TOOLS = [
  ['select', '\u2196', 'Select'], ['wall', svgIc('<path d="M4 20V5h10v7h6"/>'), 'Walls'], ['room', svgIc('<rect x="4" y="6" width="16" height="12"/>'), 'Room'],
  ['device', '\u25c9', 'Devices'], ['cable', '\u3030', 'Cables'], ['zone', '\u25a6', 'Zones'], ['text', 'Aa', 'Words'], ['dim', '\u2194', 'Measure'],
  ['pen', '\u270e', 'Pencil'], ['north', '\u21e7', 'North'], ['scale', '\u2696', 'Scale'], ['outline', '\u2b1a', 'Coverage limit'], ['drawing', '\u25a3', 'Drawing'],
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
// The round handle with two arrows that makes a mark or words bigger or smaller when it is dragged (the arrows point along the line from the middle of the mark)
const sizeHandle = (cx, cy, hr, deg) => {
  const a = hr * 0.5, k = hr * 0.34;
  return `<circle data-h="size" pointer-events="all" cx="${round(cx, 2)}" cy="${round(cy, 2)}" r="${round(hr, 2)}" fill="#fff" stroke="#c46a10" stroke-width="0.4"/>`
    + `<path transform="translate(${round(cx, 2)} ${round(cy, 2)}) rotate(${round(deg, 1)})" d="M${round(-a, 2)} 0L${round(a, 2)} 0M${round(a - k, 2)} ${round(-k, 2)}L${round(a, 2)} 0L${round(a - k, 2)} ${round(k, 2)}M${round(-a + k, 2)} ${round(-k, 2)}L${round(-a, 2)} 0L${round(-a + k, 2)} ${round(k, 2)}" fill="none" stroke="#c46a10" stroke-width="${round(Math.max(0.3, hr * 0.13), 2)}" stroke-linecap="round" stroke-linejoin="round" pointer-events="none"/>`;
};
const cableSample = k => { const c = CABLES[k]; return `<svg viewBox="0 0 30 6" width="48" height="10"><path d="M1 3H29" stroke="${c.color}" stroke-width="${Math.max(1, c.w * 3)}" fill="none"${c.dash.length ? ` stroke-dasharray="${c.dash.map(v => v * 3).join(' ')}"` : ''} stroke-linecap="${c.dash.length ? 'butt' : 'round'}"/></svg>`; };

export async function openEditor({ plan, rev, ctx = {} }) {
  addEditorCss();
  if (document.fonts) await Promise.all(['400', '600', '700', '900'].map(w => document.fonts.load(w + ' 12px Inter').catch(() => {})));
  const S = {
    plan, rev, ctx, doc: cleanDoc(rev.doc), tool: 'select', sel: null, selV: -1, draft: null, armed: { k: ctx.system === 'aov' ? 'vent' : 'smoke', num: null },
    cable: ctx.system === 'aov' ? 'aov' : 'std', ortho: false, zoneNo: 1, zoneName: '', textStyle: 'label', textSize: 1,
    layers: { ...ALL_LAYERS }, cov: 'off', zoneFill: true, snapTo: true, grid: true, view: null, hist: [], hi: 0, dirty: false, timer: null, saving: Promise.resolve(),
    bgUrl: '', srcImg: null, pointers: new Map(), g: null, pinch: null, cursor: null, scaleDraft: null, dimDraft: null, changed: false, trashed: false, menu: false,
    wallW: 0.9, wallOrtho: true, touch: false, panelOpen: window.innerWidth > 820, scaleAsked: false, space: false, panMoved: false, guides: [],
  };
  if (!S.doc.objs.length) S.tool = S.doc.bg ? 'device' : 'wall';   // an empty plan starts with the tool that is needed first
  if (S.tool === 'device') S.panelOpen = true;                     // the kinds of device are in the panel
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
        <div class="pe-zoom"><button class="pe-btn" data-act="zin" aria-label="Zoom in">+</button><button class="pe-btn" data-act="zout" aria-label="Zoom out">\u2212</button><button class="pe-btn small" data-act="fit" aria-label="Fit to the screen">Fit</button><button class="pe-btn small" data-act="panel" aria-label="Show or hide the options" aria-pressed="true" data-role="panelbtn">Options</button></div>
        <div class="pe-hint" data-role="hint"></div>
        <div class="pe-draftbar" data-role="draftbar" hidden></div>
      </div>
      <div class="pe-panel" data-role="panel"></div>
    </div>`;
  document.body.appendChild(root);
  root.addEventListener('gesturestart', e => e.preventDefault(), { passive: false });   // Safari: a pinch on the editor never zooms the whole page
  const $ = r => root.querySelector(`[data-role="${r}"]`);
  const el = { svg: $('svg'), page: $('page'), bg: $('bg'), marks: $('marks'), hit: $('hit'), ui: $('ui'), panel: $('panel'), hint: $('hint'), tools: $('tools'), stage: $('stage'), draftbar: $('draftbar'), panelbtn: $('panelbtn'), save: $('save'), title: $('title'), sub: $('sub') };
  el.title.value = plan.title || '';
  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';

  const isPhone = () => window.innerWidth <= 820;
  const fingers = () => S.touch || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);   // a finger rather than a mouse
  const frame = () => frameOf(S.doc);
  const pxPerMm = () => { const m = el.svg.getScreenCTM(); return m ? m.a : 3; };
  const toMm = e => { const m = el.svg.getScreenCTM().inverse(), p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m); return [p.x, p.y]; };
  const xyToMm = (cx, cy) => { const m = el.svg.getScreenCTM().inverse(), p = new DOMPoint(cx, cy).matrixTransform(m); return [p.x, p.y]; };
  const selObj = () => S.sel ? S.doc.objs.find(o => o.id === S.sel) || null : null;
  const noMarks = () => !S.doc.objs.length;

  // ── The view (zoom and pan) ─────────────────────────────────────────────────
  // The view is the part of the sheet that is on the screen. It changes only when the person zooms or moves: the options panel opening,
  // the keyboard coming up or the browser bar changing the height of the screen keep the sheet exactly where it is.
  function applyView() {
    const r = el.stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    S.stageW = r.width; S.stageH = r.height;
    S.view.h = S.view.w * r.height / r.width;
    // the sheet cannot be pushed off the screen: a fifth of it always stays in view
    const f = frame(), mx = Math.min(f.w, S.view.w) * 0.2, my = Math.min(f.h, S.view.h) * 0.2;
    S.view.x = clamp(S.view.x, mx - S.view.w, f.w - mx); S.view.y = clamp(S.view.y, my - S.view.h, f.h - my);
    el.svg.setAttribute('viewBox', `${S.view.x} ${S.view.y} ${S.view.w} ${S.view.h}`);
  }
  // Where the whole sheet fits. On a phone the sheet sits in the upper part of the screen, so the panel that opens under it never covers it.
  function fitTarget() {
    const f = frame(), r = el.stage.getBoundingClientRect(), m = 6;
    const wByW = f.w + 2 * m, wByH = (f.h + 2 * m) * (r.width / Math.max(1, r.height));
    const w = Math.max(wByW, wByH), h = w * r.height / Math.max(1, r.width);
    let y = f.h / 2 - h / 2;
    if (isPhone() && r.height > 0 && h > f.h + 2 * m) {
      const room = S.panelOpen ? r.height : Math.max(r.height * 0.5, r.height - (Math.round(window.innerHeight * 0.38) - 41));
      y += Math.min(h * (1 - room / r.height) / 2, (h - f.h - 2 * m) / 2);
    }
    return { x: f.w / 2 - w / 2, y, w, h };
  }
  function fit() {
    stopAnim();
    S.view = fitTarget();
    S.fitted = true;   // the whole sheet is in view; it is shown whole again only by the Fit button or when the screen gets wider or narrower
    applyView();
  }
  function zoomAt(factor, cx, cy) {
    stopAnim();
    const f = frame(), before = xyToMm(cx, cy);
    S.fitted = false;
    S.view.w = clamp(S.view.w * factor, 12, Math.max(f.w, f.h) * 4);
    applyView();
    const after = xyToMm(cx, cy);
    S.view.x += before[0] - after[0]; S.view.y += before[1] - after[1];
    applyView(); renderUi();
  }
  // The view after zooming by `factor` with the spot at (sx, sy) on the screen held still
  function viewAfterZoom(v, factor, sx, sy, W) {
    const f = frame(), w = clamp(v.w * factor, 12, Math.max(f.w, f.h) * 4), a = W / v.w, b = W / w;
    return { x: v.x + sx / a - sx / b, y: v.y + sy / a - sy / b, w };
  }
  function stopAnim() { if (S.anim) { cancelAnimationFrame(S.anim); S.anim = 0; } S.animTo = null; }
  // A button, a key or a click of the mouse wheel zooms in a short smooth step instead of a jump. A pinch follows the fingers at once.
  function animateView(to, ms = 150, whole = false) {
    const r = el.stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    cancelAnimationFrame(S.anim);
    const ratio = r.height / r.width, from = { cx: S.view.x + S.view.w / 2, cy: S.view.y + S.view.h / 2, w: S.view.w };
    const goal = { cx: to.x + to.w / 2, cy: to.y + to.w * ratio / 2, w: to.w };
    S.animTo = { x: to.x, y: to.y, w: to.w }; S.fitted = false;
    const t0 = performance.now();
    const step = now => {
      const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3), w = from.w * Math.pow(goal.w / from.w, e);
      S.view.w = w; S.view.x = from.cx + (goal.cx - from.cx) * e - w / 2; S.view.y = from.cy + (goal.cy - from.cy) * e - w * ratio / 2;
      applyView(); renderUi();
      if (k < 1) S.anim = requestAnimationFrame(step); else { S.anim = 0; S.animTo = null; S.fitted = whole; }
    };
    S.anim = requestAnimationFrame(step);
  }
  function zoomStep(factor, cx, cy, ms = 150) {
    const r = el.stage.getBoundingClientRect(), base = S.animTo || { x: S.view.x, y: S.view.y, w: S.view.w };
    if (cx === undefined) { cx = r.left + r.width / 2; cy = r.top + r.height / 2; }
    animateView(viewAfterZoom(base, factor, cx - r.left, cy - r.top, r.width), ms);
  }
  function zoomCentre(factor, smooth = false) { const r = el.stage.getBoundingClientRect(); if (smooth) zoomStep(factor); else zoomAt(factor, r.left + r.width / 2, r.top + r.height / 2); }
  function panBy(dxPx, dyPx) { stopAnim(); S.fitted = false; const k = 1 / pxPerMm(); S.view.x -= dxPx * k; S.view.y -= dyPx * k; applyView(); }

  // ── Numbers and the certificate's device list ─────────────────────────────
  const schedule = () => (S.ctx.schedule || []);
  function usedNumbers() { const u = new Set(); [S.doc, ...(S.ctx.otherDocs || [])].forEach(d => numbersIn(d).forEach(n => u.add(n))); return u; }
  function nextFreeIn(u) {
    if (S.ctx.partial) return null;   // the list holds only some of the devices, so a new device is not given the number of a row it may not be
    const rows = schedule(), open = rows.find(r => !r.skip && !u.has(r.no));
    if (open) return open.no;
    let n = rows.length ? rows.length + 1 : 1;
    while (u.has(n)) n++;
    return n;
  }
  const nextFree = () => nextFreeIn(usedNumbers());
  const rowOf = no => schedule().find(r => r.no === no) || null;

  // ── What the PDF itself says: its printed scale bar and the device words an architect prints on it ──
  const FOUND_KIND = { SD: 'smoke', HD: 'heat', EL: 'emlight', AOV: 'vent', MCP: 'mcp' };
  const FOUND_WORDS = { SD: 'smoke detectors', HD: 'heat detectors', EL: 'emergency lights', AOV: 'AOV vents', MCP: 'call points' };
  const PAPERS = [['A0', 1189, 841], ['A1', 841, 594], ['A2', 594, 420], ['A3', 420, 297], ['A4', 297, 210]];
  const STD_RATIOS = [10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 500, 1000, 1250, 2500];
  const SIZE_CHIPS = [0.55, 0.8, 1, 1.3];
  // The words that are ticked when the list opens: the devices of this kind of certificate (AOV vents on an AOV certificate, detectors and call points otherwise)
  const defaultOn = l => S.ctx.system === 'aov' ? l === 'AOV' : ['SD', 'HD', 'MCP'].includes(l);
  // The size a new mark starts at: the one last chosen; on a drawing whose scale is known, a mark about half a metre across (so it keeps in proportion to the building); else M
  function defaultSz() {
    if (S.symSz != null) return S.symSz;
    const mm = mmPerM(S.doc);
    if (!S.doc.bg || !mm) return 1;
    const want = 0.45 * mm / (2 * R_SYMBOL);
    return SIZE_CHIPS.reduce((a, b) => Math.abs(b - want) < Math.abs(a - want) ? b : a);
  }

  // ── Sizes the person sets freely ─────────────────────────────────────────────
  // A size is never limited to the few buttons: every one has a slider, a box to type in, and − and + that step like zooming a page (100 % is the usual size).
  // A chosen mark or set of words also has an arrows handle to drag, and Ctrl with + or − (or [ and ]) changes it from the keyboard.
  const LADDER = [25, 33, 40, 50, 55, 67, 75, 80, 90, 100, 110, 130, 150, 175, 200, 250, 300, 400, 500, 600];   // per cent: the steps of − and +
  const SLIDERS = {
    msz: { lim: SIZE_LIMITS.sym, pct: true },    // the chosen mark
    nsz: { lim: SIZE_LIMITS.sym, pct: true },    // the marks that are put down next
    tsz: { lim: SIZE_LIMITS.txt, pct: true },    // the chosen words
    ntsz: { lim: SIZE_LIMITS.txt, pct: true },   // the words put down next
    thk: { lim: SIZE_LIMITS.line },              // the chosen wall or pencil line, in mm
    nthk: { lim: SIZE_LIMITS.line },             // the walls drawn next, in mm
  };
  // A vent has no size of its own but its width and height: 100 % is the usual 6 mm wide
  const markSize = o => SYMBOLS[o.k].sized ? (o.w || 6) / 6 : (o.sz || 1);
  // `base` is what the mark was before a drag began, so a long drag never builds up rounding
  function setMarkSize(o, v, base = o) {
    v = round(clamp(v, SIZE_LIMITS.sym[0], SIZE_LIMITS.sym[1]), 2);
    if (SYMBOLS[o.k].sized) { const k = v / markSize(base); o.w = round(clamp((base.w || 6) * k, 1, 80), 2); o.h = round(clamp((base.h || 4) * k, 1, 80), 2); }
    else o.sz = v;
    return v;
  }
  function slGet(key) {
    const o = selObj();
    switch (key) {
      case 'msz': return o && o.t === 'sym' ? markSize(o) : 1;
      case 'nsz': return defaultSz();
      case 'tsz': return o && o.t === 'txt' ? (o.size || 1) : 1;
      case 'ntsz': return S.textSize;
      case 'thk': return o && o.t === 'pen' ? (o.w || 0.5) : 0.5;
      default: return S.wallW;
    }
  }
  // Changes the thing a slider is for, at once. The history and the saving come when the person lets go (slDone), so one drag is one step of Undo.
  function slApply(key, v) {
    const o = selObj(), [lo, hi] = SLIDERS[key].lim;
    v = round(clamp(v, lo, hi), 2);
    switch (key) {
      case 'msz': if (o && o.t === 'sym') { v = setMarkSize(o, v); if (!SYMBOLS[o.k].sized) S.symSz = v; } break;
      case 'nsz': S.symSz = v; break;
      case 'tsz': if (o && o.t === 'txt') { o.size = v; S.textSize = v; } break;
      case 'ntsz': S.textSize = v; break;
      case 'thk': if (o && o.t === 'pen') o.w = v; break;
      default: S.wallW = v;
    }
    return v;
  }
  // The slider is steady in proportion (like zooming) for sizes, and even for thickness
  const slPos = (key, v) => { const [lo, hi] = SLIDERS[key].lim; v = clamp(v, lo, hi); return Math.round(1000 * (SLIDERS[key].pct ? Math.log(v / lo) / Math.log(hi / lo) : (v - lo) / (hi - lo))); };
  const slVal = (key, pos) => { const [lo, hi] = SLIDERS[key].lim, t = clamp(pos, 0, 1000) / 1000; return SLIDERS[key].pct ? lo * Math.pow(hi / lo, t) : lo + (hi - lo) * t; };
  const slShow = (key, v) => SLIDERS[key].pct ? String(Math.round(v * 100)) : String(round(v, 2));
  function sliderHtml(key, label, v, below = '') {
    const sp = SLIDERS[key], [lo, hi] = sp.lim, words = sp.pct ? ['Smaller', 'Bigger'] : ['Thinner', 'Thicker'];
    return `<div class="pe-sl" data-slbox="${key}"><div class="pe-slhead"><label>${label}</label><span class="pe-slnum"><button class="pe-btn small" data-act="slstep" data-v="${key}:-1" aria-label="${words[0]}">\u2212</button><input class="pe-in pe-pct" type="number" inputmode="decimal" data-f="slnum" data-k="${key}" min="${sp.pct ? lo * 100 : lo}" max="${sp.pct ? hi * 100 : hi}" step="${sp.pct ? 1 : 0.1}" value="${slShow(key, v)}" aria-label="${label}, ${sp.pct ? 'per cent' : 'millimetres'}"><span>${sp.pct ? '%' : 'mm'}</span><button class="pe-btn small" data-act="slstep" data-v="${key}:1" aria-label="${words[1]}">+</button></span></div><input class="pe-range" type="range" min="0" max="1000" step="1" value="${slPos(key, v)}" data-sl="${key}" aria-label="${label}">${below}</div>`;
  }
  // The box and the chips of a slider follow the slider while it is dragged (the panel itself is not drawn again, or the drag would be lost)
  function syncSl(key, keepRange = false, forceNum = false) {
    const box = el.panel.querySelector(`[data-slbox="${key}"]`); if (!box) return;
    const v = slGet(key), num = box.querySelector('[data-f="slnum"]'), rng = box.querySelector('[data-sl]');
    if (num && (forceNum || document.activeElement !== num)) num.value = slShow(key, v);
    if (rng && !keepRange) rng.value = slPos(key, v);
    box.querySelectorAll('.pe-chip').forEach(c => c.classList.toggle('on', Math.abs(+c.dataset.v - v) < 0.01));
  }
  // − and +: one step of the ladder (a tenth of a mm for thickness); fine: a small step of 3 %
  function slStep(key, dir, fine = false) {
    const sp = SLIDERS[key], cur = slGet(key), [lo, hi] = sp.lim;
    let next;
    if (!sp.pct) next = cur + 0.1 * dir;
    else if (fine) next = cur * (dir > 0 ? 1.03 : 1 / 1.03);
    else { const pc = Math.round(cur * 100), rung = dir > 0 ? LADDER.find(x => x > pc) : [...LADDER].reverse().find(x => x < pc); next = (rung != null ? rung : (dir > 0 ? hi : lo) * 100) / 100; }
    slApply(key, next); commit(); refresh();
  }
  // One size for all the marks of the plan: that of the chosen mark, or (with the Devices tool) the size new marks start at. Vents keep their own width and height.
  function giveAllSize() {
    const o = selObj(), v = S.tool === 'select' && o && o.t === 'sym' && !SYMBOLS[o.k].sized ? (o.sz || 1) : defaultSz();
    let n = 0;
    S.doc.objs.forEach(m => { if (m.t === 'sym' && !SYMBOLS[m.k].sized && (m.sz || 1) !== v) { m.sz = v; n++; } });
    S.symSz = v;
    if (n) commit();
    refresh();
    toastMsg(n ? 'Every mark is now ' + Math.round(v * 100) + '%.' : 'Every mark is already ' + Math.round(v * 100) + '%.');
  }
  // What the keyboard sizes: the chosen mark, words or line
  const sizeKeyOf = o => !o ? null : o.t === 'sym' ? 'msz' : o.t === 'txt' ? 'tsz' : o.t === 'pen' ? 'thk' : null;
  // The arrows handle: where it sits, how far from the middle of the mark (the turn handle is on the opposite side)
  const sizeOff = hr => 4.5 + hr * 0.4;
  function startSize(g, o, p) {
    const hr = (S.touch ? 12 : 8) / pxPerMm(), c = [o.x, o.y];
    if (o.t === 'sym') { const reach = symbolReach(o), off = sizeOff(hr); g.size = { c, off, base: reach, grab: dist(p, c) - (reach + off) }; }
    else if (o.t === 'txt') { const half = textWidth(o.s, FS.label * (o.size || 1), 600) / 2, off = 1.5 + hr * 0.8; g.size = { c, off, base: half, grab: dist(p, c) - (half + off) }; }
  }
  // While the handle is dragged it stays under the pointer and the size follows it smoothly
  function dragSize(o, g, p) {
    const z = g.size; if (!z || !g.orig) return;
    const k = Math.max(0.01, (dist(p, z.c) - z.grab - z.off) / z.base);
    if (o.t === 'sym') { const v = setMarkSize(o, markSize(g.orig) * k, g.orig); if (!SYMBOLS[o.k].sized) S.symSz = v; }
    else if (o.t === 'txt') { o.size = round(clamp((g.orig.size || 1) * k, SIZE_LIMITS.txt[0], SIZE_LIMITS.txt[1]), 2); S.textSize = o.size; }
  }
  // The words found on the drawing, grouped: [{ label, kind, all, fresh }] (fresh: those that do not have a mark on them yet)
  function foundList() {
    const bg = S.doc.bg, by = {};
    ((bg && bg.found) || []).forEach(f => {
      const kind = FOUND_KIND[f[0]]; if (!kind) return;
      const p = bgToSheet(S.doc, f[1], f[2]); if (!p) return;
      const e = by[f[0]] || (by[f[0]] = { label: f[0], kind, all: 0, fresh: 0 });
      e.all++;
      if (!S.doc.objs.some(o => o.t === 'sym' && o.k === kind && Math.hypot(o.x - p[0], o.y - p[1]) < 2)) e.fresh++;
    });
    return Object.keys(FOUND_KIND).filter(l => by[l]).map(l => by[l]);
  }
  // 1:50 on the drawing's own A2 page, worked out from the scale that is set and the size of the PDF page: reads as a check on the scale
  function pageScaleShort() {
    const d = S.doc, bg = d.bg, mm = mmPerM(d);
    if (!bg || !(bg.ppm > 0) || !mm || !d.bgBox) return '';
    const r = 1000 * (d.bgBox.w / bgSize(bg).w * bg.ppm) / mm;
    if (!(r > 0)) return '';
    const std = STD_RATIOS.find(n => Math.abs(r - n) / n < 0.03), wmm = bg.w / bg.ppm, hmm = bg.h / bg.ppm, lg = Math.max(wmm, hmm), sh = Math.min(wmm, hmm);
    const paper = (PAPERS.find(q => Math.abs(lg - q[1]) / q[1] < 0.03 && Math.abs(sh - q[2]) / q[2] < 0.03) || [])[0];
    return ' \u00b7 1:' + (std || Math.round(r)) + ' on the drawing\u2019s own ' + (paper ? paper + ' ' : '') + 'page';
  }
  // The panel note that offers the scale bar and the device words (only for a PDF that has them)
  function drawingHelp() {
    const bg = S.doc.bg;
    if (!bg || S.helpOff) return '';
    const parts = [];
    if (bg.bar && !mmPerM(S.doc)) parts.push(`<p>It has a printed scale bar (${bg.bar.m} m).</p><div class="pe-row"><button class="pe-btn small on" data-act="usebar">Set the scale from it</button></div>`);
    const fl = foundList().filter(f => f.fresh > 0 && defaultOn(f.label));
    if (fl.length) parts.push(`<p>It shows ${fl.map(f => f.fresh + ' ' + f.label).join(', ').replace(/, ([^,]*)$/, ' and $1')} on it.</p><div class="pe-row"><button class="pe-btn small on" data-act="findmarks">Mark them for me\u2026</button></div>`);
    return parts.length ? `<div class="pe-note pe-help"><b>This drawing can help</b>${parts.join('')}<div class="pe-row"><button class="pe-btn small" data-act="helpoff">Not now</button></div></div>` : '';
  }
  function useBar() {
    const d = S.doc, bar = d.bg && d.bg.bar;
    if (!bar) return;
    const a = bgToSheet(d, bar.x, bar.y), b = bgToSheet(d, bar.x + bar.l, bar.y), sc = a && b ? scaleFromLine(a, b, bar.m) : null;
    if (!sc) { toastMsg('The scale bar could not be used. Use Draw over a known length instead.'); return; }
    sc.line.bar = 1;
    d.scale = sc; commit(); refresh();
    toastMsg(scaleText(d) + ' from the printed scale bar of ' + bar.m + ' m' + pageScaleShort());
  }
  // The number a mark of this kind takes from the certificate's list: the first row of that kind that is still free (none when there is no such row)
  function numberFor(k, taken) {
    const rows = schedule();
    if (S.ctx.partial) return null;
    if (!rows.length) return nextFreeIn(taken);
    const r = rows.find(q => !q.skip && !taken.has(q.no) && guessKind(q.type, S.ctx.system) === k);
    return r ? r.no : null;
  }
  async function findMarks() {
    const list = foundList().filter(f => f.fresh > 0);
    if (!list.length) { toastMsg('There is nothing left to mark: every word already has a mark on it.'); return; }
    const on = new Set(list.filter(f => defaultOn(f.label)).map(f => f.label));
    const picked = await modal((card, close) => {
      const paint = () => {
        const n = list.filter(f => on.has(f.label)).reduce((s, f) => s + f.fresh, 0);
        card.innerHTML = `<h2>Mark what the drawing already shows</h2><p>These words are printed on the drawing. A mark can be put on each one.</p>
          <div class="pe-row">${list.map(f => `<button class="pe-chip${on.has(f.label) ? ' on' : ''}" data-x="tog" data-v="${f.label}">${esc(FOUND_WORDS[f.label])} (${f.label}) \u00b7 ${f.fresh}</button>`).join('')}</div>
          <div class="pe-note">They come from the architect\u2019s drawing, not from a visit. Check each one against the building.</div>
          <div class="pe-row" style="justify-content:flex-end"><button class="pe-btn" data-x="no">Cancel</button><button class="pe-btn on" data-x="ok" ${n ? '' : 'disabled'}>${n ? 'Add ' + n + ' mark' + (n === 1 ? '' : 's') : 'Choose at least one'}</button></div>`;
      };
      paint();
      card.addEventListener('click', e => {
        const x = e.target.closest('[data-x]'); if (!x || x.disabled) return;
        if (x.dataset.x === 'tog') { const l = x.dataset.v; if (on.has(l)) on.delete(l); else on.add(l); paint(); }
        else close(x.dataset.x === 'ok' ? [...on] : null);
      });
    });
    if (picked && picked.length) addFound(picked);
  }
  function addFound(labels) {
    const d = S.doc, bg = d.bg, bb = d.bgBox;
    if (!bg || !bb) return;
    const per = bb.w / bgSize(bg).w, taken = usedNumbers(), spots = [];
    let had = 0;
    // one size for all of them: the one last chosen, else as big as the drawing's own symbols (the middle word height)
    const hs = (bg.found || []).filter(f => labels.includes(f[0]) && FOUND_KIND[f[0]]).map(f => f[3]).sort((a, b) => a - b);
    const ratio = hs.length ? hs[Math.floor(hs.length / 2)] * per * 1.1 / R_SYMBOL : 1, sz = S.symSz != null ? S.symSz : (ratio < 0.68 ? 0.55 : ratio < 0.9 ? 0.8 : 1);
    (bg.found || []).filter(f => labels.includes(f[0]) && FOUND_KIND[f[0]]).forEach(f => {
      const k = FOUND_KIND[f[0]], p = bgToSheet(d, f[1], f[2]);
      if (!p || p[0] < bb.x || p[0] > bb.x + bb.w || p[1] < bb.y || p[1] > bb.y + bb.h) return;   // a word cut off by the crop is not on the drawing any more
      if (d.objs.some(o => o.t === 'sym' && o.k === k && Math.hypot(o.x - p[0], o.y - p[1]) < 2)) { had++; return; }
      spots.push({ f, k, p });
    });
    // top to bottom, left to right, so the numbers read in order: marks whose heights are within 3 mm of the one before them are one row
    spots.sort((a, b) => a.p[1] - b.p[1]);
    const rowsOf = []; let rowNow = [], lastY = -1e9;
    spots.forEach(s => { if (rowNow.length && s.p[1] - lastY > 3) { rowsOf.push(rowNow); rowNow = []; } rowNow.push(s); lastY = s.p[1]; });
    if (rowNow.length) rowsOf.push(rowNow);
    spots.length = 0;
    rowsOf.forEach(r => r.sort((a, b) => a.p[0] - b.p[0]).forEach(s => spots.push(s)));
    const added = [];
    spots.forEach(({ f, k, p }) => {
      const def = SYMBOLS[k];
      const o = { id: uid(), t: 'sym', k, x: p[0], y: p[1], rot: 0, sz };
      if (def.sized) { o.w = 6; o.h = 4; }
      if (def.numbered) { const n = numberFor(k, taken); if (n != null) { o.num = n; taken.add(n); } }
      if (def.cov && k !== 'mcp') o.cov = true;
      const lay = layerOf(o);
      if (lay in S.layers && !S.layers[lay]) S.layers[lay] = true;   // a mark must never land on a hidden layer
      d.objs.push(o); added.push(o);
    });
    if (!added.length) { toastMsg(had ? 'Every one of those already has a mark.' : 'Nothing could be marked.'); return; }
    S.sel = null; S.selV = -1; if (S.symSz == null) S.symSz = sz;   // the marks put down by hand after these start at the same size
    commit(); refresh();
    toastMsg(added.length + ' mark' + (added.length === 1 ? '' : 's') + ' added' + (had ? ', ' + had + ' already had one' : '') + '. Check each one against the building. Undo takes them all back.');
  }

  // ── Snapping ──────────────────────────────────────────────────────────────
  S.snapHit = null;
  const wallsOf = skip => S.doc.objs.filter(o => isWall(o) && o.id !== skip);
  function nearestOnSeg(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    const t = l2 ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2, 0, 1) : 0;
    return [a[0] + t * dx, a[1] + t * dy];
  }
  // soft: walls and rooms. A line that is nearly level, upright or at 45 degrees is made exact, a corner lines up with other corners, and a point can sit on another wall.
  function snap(p, { exclude = null, from = null, soft = false, skip = null, walls, marks = true } = {}) {
    const f = frame(), wantWalls = soft || walls === true || (walls === undefined && ['cable', 'zone', 'outline', 'dim', 'scale'].includes(S.tool));
    let q = [clamp(p[0], 0, f.w), clamp(p[1], 0, f.h)], lockX = false, lockY = false;
    S.snapHit = null; S.guides = [];
    if (from && S.ortho && !soft) {
      const dx = q[0] - from[0], dy = q[1] - from[1], len = Math.hypot(dx, dy), a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
      q = [from[0] + Math.cos(a) * len, from[1] + Math.sin(a) * len]; lockX = lockY = true;
    } else if (from && soft && S.wallOrtho) {
      const dx = q[0] - from[0], dy = q[1] - from[1], len = Math.hypot(dx, dy), a = Math.atan2(dy, dx), r = Math.round(a / (Math.PI / 4)) * (Math.PI / 4);
      if (len > 0.4 && Math.abs(a - r) < 0.14) {
        q = [from[0] + Math.cos(r) * len, from[1] + Math.sin(r) * len];
        const level = Math.abs(Math.sin(r)) < 0.01, upright = Math.abs(Math.cos(r)) < 0.01;
        lockY = level || !upright; lockX = upright || !level;   // a level line keeps its height, an upright one its place, a slanted one both
      }
    }
    if (S.snapTo) {
      const tol = 11 / pxPerMm();
      let best = null, bd = tol;
      const consider = c => { const d = dist(q, c); if (d < bd) { bd = d; best = c; } };
      S.doc.objs.forEach(o => {
        if (o.id === exclude || !isVisible(o, S.layers)) return;
        if (o.t === 'sym' || o.t === 'txt' || o.t === 'north') { if (marks) consider([o.x, o.y]); }   // marks do not stick to each other, so two can sit close together
        else if (isWall(o)) { if (wantWalls) o.pts.forEach((c, i) => { if (!skip || !skip.has(o.id + ':' + i)) consider(c); }); }
        else if (o.t === 'cab' || o.t === 'zone' || o.t === 'outline') o.pts.forEach(consider);
        else if (o.t === 'dim') { consider(o.a); consider(o.b); }
      });
      if (S.draft) S.draft.pts.forEach(consider);
      if (best) { S.snapHit = best.slice(); return best.slice(); }
      if (soft) {
        // onto the line of another wall (where one wall meets the middle of another)
        let onWall = null, be = 9 / pxPerMm();
        wallsOf(exclude).forEach(o => { for (let i = 0; i < o.pts.length - 1; i++) { if (skip && (skip.has(o.id + ':' + i) || skip.has(o.id + ':' + (i + 1)))) continue; const c = nearestOnSeg(q, o.pts[i], o.pts[i + 1]), d = dist(q, c); if (d < be) { be = d; onWall = c; } } });
        if (onWall) { S.snapHit = onWall.slice(); return [round(onWall[0], 2), round(onWall[1], 2)]; }
        // lined up with a corner that is already there
        const ta = 7 / pxPerMm(), pool = [];
        wallsOf(exclude).forEach(o => o.pts.forEach((v, i) => { if (!skip || !skip.has(o.id + ':' + i)) pool.push(v); }));
        if (S.draft) S.draft.pts.forEach(v => pool.push(v));
        let ax = null, ay = null;
        pool.forEach(v => {
          if (!lockX && Math.abs(v[0] - q[0]) < ta && (!ax || Math.abs(v[0] - q[0]) < Math.abs(ax[0] - q[0]))) ax = v;
          if (!lockY && Math.abs(v[1] - q[1]) < ta && (!ay || Math.abs(v[1] - q[1]) < Math.abs(ay[1] - q[1]))) ay = v;
        });
        if (ax) { q[0] = ax[0]; lockX = true; }
        if (ay) { q[1] = ay[1]; lockY = true; }
        S.guides = [ax && [ax, q], ay && [ay, q]].filter(Boolean);
      }
    }
    if (S.grid) { if (!lockX) q[0] = Math.round(q[0] / GRID) * GRID; if (!lockY) q[1] = Math.round(q[1] / GRID) * GRID; }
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
    const px = pxPerMm(), stroke = `fill="none" stroke="transparent" stroke-width="${round(Math.max(3.6, (S.touch ? 26 : 13) / px), 2)}" stroke-linecap="round" stroke-linejoin="round" pointer-events="stroke"`;
    ['zone', 'outline', 'dim', 'cab', 'pen', 'txt', 'sym', 'north'].forEach(t => objs.filter(o => o.t === t).forEach(o => {
      const id = `data-oid="${esc(o.id)}"`;
      if (o.t === 'sym') out.push(`<circle ${id} cx="${o.x}" cy="${o.y}" r="${round(Math.max(3.4, symbolReach(o) + 1, (S.touch ? 17 : 10) / px), 2)}" fill="transparent" pointer-events="all"/>`);
      else if (o.t === 'txt') { const w = textWidth(o.s, FS.label * (o.size || 1), 600) + 3; out.push(`<rect ${id} x="${o.x - w / 2}" y="${o.y - 2.8}" width="${w}" height="5.6" fill="transparent" pointer-events="all"/>`); }
      else if (o.t === 'north') out.push(`<circle ${id} cx="${o.x}" cy="${o.y}" r="7" fill="transparent" pointer-events="all"/>`);
      else if (o.t === 'dim') out.push(`<path ${id} d="${pathOf([o.a, o.b], false)}" ${stroke}/>`);
      else out.push(`<path ${id} d="${pathOf(o.pts, o.t === 'zone' || o.t === 'outline')}" ${stroke}/>`);
    }));
    return out.join('');
  }
  // The real length of a line, in metres, when the scale is known: only on the screen, never printed
  function lenLabel(a, b, up = 5) {
    const m = mmPerM(S.doc), d = dist(a, b);
    if (!m || d < 0.8) return '';
    const k = 1 / pxPerMm(), fs = 11 * k;
    return `<text x="${round((a[0] + b[0]) / 2, 2)}" y="${round((a[1] + b[1]) / 2 - up * k, 2)}" font-size="${round(fs, 2)}" font-weight="700" text-anchor="middle" fill="#7a1010" stroke="#fff" stroke-width="${round(fs * 0.3, 2)}" paint-order="stroke" stroke-linejoin="round">${(d / m).toFixed(2)} m</text>`;
  }
  function uiMarkup() {
    const hr = (S.touch ? 12 : 8) / pxPerMm(), sw = 1.3 / Math.max(1, pxPerMm() / 3);
    let s = '';
    const o = selObj();
    if (o && isVisible(o, S.layers)) {
      const hi = `fill="none" stroke="rgba(224,136,48,0.7)" stroke-width="${round(Math.max(0.9, 5 / pxPerMm()), 2)}" stroke-linecap="round" stroke-linejoin="round"`;
      if (o.t === 'sym') {
        const reach = symbolReach(o), rr = reach + 1.4, hx = o.x + Math.sin((o.rot || 0) * Math.PI / 180) * (reach + 4.5 + hr * 0.4), hy = o.y - Math.cos((o.rot || 0) * Math.PI / 180) * (reach + 4.5 + hr * 0.4);
        s += `<circle cx="${o.x}" cy="${o.y}" r="${rr}" ${hi} stroke-dasharray="1.2 0.9"/>`;
        s += `<path d="M${o.x} ${o.y}L${round(hx, 2)} ${round(hy, 2)}" stroke="rgba(224,136,48,0.7)" stroke-width="0.3" fill="none"/>`;
        s += `<circle data-h="rot" pointer-events="all" cx="${round(hx, 2)}" cy="${round(hy, 2)}" r="${round(hr, 2)}" fill="#fff" stroke="#c46a10" stroke-width="0.4"/><text x="${round(hx, 2)}" y="${round(hy + hr * 0.38, 2)}" font-size="${round(hr * 1.1, 2)}" text-anchor="middle" fill="#c46a10" pointer-events="none">\u21bb</text>`;
        // the arrows handle (bigger or smaller) is on the opposite side to the turn handle
        const sd = reach + sizeOff(hr), sx = o.x - Math.sin((o.rot || 0) * Math.PI / 180) * sd, sy = o.y + Math.cos((o.rot || 0) * Math.PI / 180) * sd;
        s += sizeHandle(sx, sy, hr, Math.atan2(sy - o.y, sx - o.x) * 180 / Math.PI);
      } else if (o.t === 'txt') {
        const w = textWidth(o.s, FS.label * (o.size || 1), 600) + 3;
        s += `<rect x="${o.x - w / 2}" y="${o.y - 2.8}" width="${w}" height="5.6" rx="1" ${hi} stroke-dasharray="1.2 0.9"/>`;
        s += sizeHandle(o.x + w / 2 + hr * 0.8, o.y, hr, 0);
      } else if (o.t === 'north') s += `<circle cx="${o.x}" cy="${o.y}" r="7" ${hi} stroke-dasharray="1.2 0.9"/>`;
      else if (o.t === 'dim') {
        s += `<path d="${pathOf([o.a, o.b], false)}" ${hi}/>`;
        [o.a, o.b].forEach((p, i) => { s += `<circle data-h="v" data-i="${i}" pointer-events="all" cx="${p[0]}" cy="${p[1]}" r="${round(hr, 2)}" fill="#fff" stroke="#c46a10" stroke-width="0.4"/>`; });
      } else {
        const close = o.t === 'zone' || o.t === 'outline', wall = isWall(o), nv = isClosedWall(o) ? o.pts.length - 1 : o.pts.length;
        s += `<path d="${pathOf(o.pts, close)}" ${hi}/>`;
        if (o.t !== 'pen' || wall) {
          o.pts.slice(0, nv).forEach((p, i) => { s += `<circle data-h="v" data-i="${i}" pointer-events="all" cx="${p[0]}" cy="${p[1]}" r="${round(hr, 2)}" fill="${i === S.selV ? '#c46a10' : '#fff'}" stroke="#c46a10" stroke-width="0.4"/>`; });
          const n = close ? o.pts.length : o.pts.length - 1;
          for (let i = 0; i < n; i++) {
            const a = o.pts[i], b = o.pts[(i + 1) % o.pts.length];
            s += `<circle data-h="mid" data-i="${i}" pointer-events="all" cx="${round((a[0] + b[0]) / 2, 2)}" cy="${round((a[1] + b[1]) / 2, 2)}" r="${round(hr * (S.touch ? 0.85 : 0.7), 2)}" fill="rgba(224,136,48,0.35)" stroke="#c46a10" stroke-width="0.25"/>`;
          }
          if (wall) for (let i = 0; i < o.pts.length - 1; i++) s += lenLabel(o.pts[i], o.pts[i + 1], 11);
        }
      }
    }
    if (S.draft) {
      const d = S.draft, closed = d.t !== 'cab', col = d.t === 'cab' ? CABLES[d.k].color : d.t === 'pen' ? C.ink : (d.t === 'wall' || d.t === 'room') ? C.wall : C.zoneLine;
      if (d.t === 'room') {
        const a = d.pts[0], b = d.b || S.cursor;
        if (a && b) {
          s += `<path d="${pathOf([a, [b[0], a[1]], b, [a[0], b[1]]], true)}" fill="rgba(61,53,53,0.08)" stroke="${col}" stroke-width="${S.wallW}" stroke-linejoin="miter"/>`;
          s += lenLabel(a, [b[0], a[1]], 7) + lenLabel(a, [a[0], b[1]], 0).replace('text-anchor="middle"', 'text-anchor="end"');
        }
        if (a) s += `<circle cx="${a[0]}" cy="${a[1]}" r="${round(hr * 0.5, 2)}" fill="${col}"/>`;
      } else {
        const pts = S.cursor && d.t !== 'pen' && d.pts.length ? d.pts.concat([S.cursor]) : d.pts;
        if (pts.length > 1) s += `<path d="${pathOf(pts, false)}" fill="none" stroke="${col}" stroke-width="${d.t === 'wall' ? S.wallW : 0.5}" stroke-dasharray="${d.t === 'wall' ? '' : '1.6 1'}" stroke-linecap="round" stroke-linejoin="round"${d.t === 'wall' ? ' stroke-opacity="0.75"' : ''}/>`;
        d.pts.forEach((p, i) => { s += `<circle cx="${p[0]}" cy="${p[1]}" r="${round(hr * (i === 0 && closed ? 0.9 : 0.5), 2)}" fill="${i === 0 && closed ? '#fff' : col}" stroke="${col}" stroke-width="0.35"/>`; });
        if ((d.t === 'wall' || d.t === 'cab') && S.cursor && d.pts.length) s += lenLabel(d.pts[d.pts.length - 1], S.cursor, 6);
      }
    }
    (S.draft || (S.g && S.g.kind === 'handle')) && S.guides.forEach(([a, b]) => { s += `<path d="M${round(a[0], 2)} ${round(a[1], 2)}L${round(b[0], 2)} ${round(b[1], 2)}" stroke="#d6249f" stroke-width="${round(0.9 / pxPerMm(), 3)}" stroke-dasharray="${round(4 / pxPerMm(), 2)} ${round(3 / pxPerMm(), 2)}" fill="none"/>`; });
    if (S.scaleDraft) {
      const a = S.scaleDraft.a, b = S.scaleDraft.b || S.cursor;
      s += `<circle cx="${a[0]}" cy="${a[1]}" r="${round(hr * 0.6, 2)}" fill="#d6249f"/>`;
      if (b) s += `<path d="${pathOf([a, b], false)}" stroke="#d6249f" stroke-width="0.45" stroke-dasharray="1.4 0.8" fill="none"/>`;
    }
    if (S.dimDraft) s += `<circle cx="${S.dimDraft[0]}" cy="${S.dimDraft[1]}" r="${round(hr * 0.6, 2)}" fill="#1c1010"/>`;
    if (S.snapHit && (S.draft || S.scaleDraft || S.dimDraft || (S.g && S.g.kind === 'handle') || ['wall', 'room', 'cable', 'zone', 'outline', 'dim', 'scale', 'pen'].includes(S.tool))) s += `<circle cx="${S.snapHit[0]}" cy="${S.snapHit[1]}" r="${round(hr * 0.75, 2)}" fill="none" stroke="#d6249f" stroke-width="0.35"/>`;
    return s;
  }

  // ── Messages and small dialogs ───────────────────────────────────────────
  function toastMsg(text) { setHint(text, 7000); }
  let hintTimer = 0;
  function setHint(text, ms = 0) { el.hint.innerHTML = text ? `<span>${esc(text)}</span>` : ''; clearTimeout(hintTimer); if (ms) hintTimer = setTimeout(updateHint, ms); }
  function updateHint() {
    const t = S.tool, d = S.draft;
    let h = '';
    if (t === 'select') { const o = selObj(); h = o ? (o.t === 'pen' && !isWall(o) ? 'Drag to move it. A pencil line cannot be reshaped: press Make it a wall in the panel to reshape it.' : o.t === 'sym' ? 'Drag to move it. The arrows handle makes it bigger or smaller, the other one turns it.' : o.t === 'txt' ? 'Drag to move it. The arrows handle makes the words bigger or smaller.' : 'Drag to move. Use the handles to reshape or turn it.') : `Tap a mark to change it. Drag the background to move around. ${fingers() ? 'Pinch to zoom.' : 'Use the mouse wheel to zoom.'}`; }
    else if (t === 'wall') h = d ? (d.pts.length >= 3 ? 'Tap the next corner. Tap the first corner to close the room, or the last corner to end.' : 'Tap the next corner. Tap the last corner again to end.') : (S.doc.objs.length ? 'Tap where the wall starts.' : 'Tap where the first wall starts, then tap each corner.');
    else if (t === 'room') h = d ? 'Tap the opposite corner.' : 'Drag from one corner to the opposite corner, or tap the two corners.';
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
    const o = { id: uid(), t: 'sym', k, x: p[0], y: p[1], rot: 0, sz: defaultSz() };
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
    else if (d.t === 'wall' && d.pts.length >= 2) {
      const pts = d.pts.map(p => p.slice());
      if (close && pts.length >= 3) pts.push(pts[0].slice());   // a closed room repeats its first corner, so an older app still draws it closed
      const o = { id: uid(), t: 'pen', k: 'wall', pts, col: C.wall, w: S.wallW };
      S.doc.objs.push(o); S.sel = null;
      S.draft = null; S.selV = -1; commit(); refresh();
      offerScale(o);
      return;
    }
    else { S.draft = null; refresh(); return; }
    S.draft = null; S.selV = -1; commit(); refresh();
  }
  // A room from two opposite corners
  function finishRoom(a, b) {
    S.draft = null; S.cursor = null;
    if (Math.abs(b[0] - a[0]) < 1 || Math.abs(b[1] - a[1]) < 1) { refresh(); toastMsg('That room is too small. Drag or tap two corners that are further apart.'); return; }
    const pts = [a, [b[0], a[1]], b, [a[0], b[1]], a].map(p => [round(p[0], 2), round(p[1], 2)]);
    const o = { id: uid(), t: 'pen', k: 'wall', pts, col: C.wall, w: S.wallW };
    S.doc.objs.push(o); S.sel = null; S.selV = -1; commit(); refresh();
    offerScale(o);
  }
  function roomTap(q) {
    if (!S.draft || S.draft.t !== 'room') { S.draft = { t: 'room', pts: [q] }; refresh(); return; }
    finishRoom(S.draft.pts[0], q);
  }
  // After the first wall of a plan that has no drawing under it and no scale: ask how long that wall really is, once. Cancel leaves it for the Scale tool.
  async function offerScale(o) {
    if (S.scaleAsked || mmPerM(S.doc) || S.doc.bg) return;
    S.scaleAsked = true;
    let a = null, b = null;
    for (let i = 0; i < o.pts.length - 1; i++) if (!a || dist(o.pts[i], o.pts[i + 1]) > dist(a, b)) { a = o.pts[i]; b = o.pts[i + 1]; }
    if (!a || dist(a, b) < 3) return;
    S.scaleDraft = { a, b }; renderUi(true);
    const v = await askText('How long is the pink line in real life?', '', { ok: 'Set the scale', type: 'number', placeholder: 'metres', note: 'Type its length in metres, for example 5.2. Then lengths and coverage circles work. Press Cancel to do this later with the Scale tool.' });
    S.scaleDraft = null;
    const m = parseFloat(String(v || '').replace(',', '.')), sc = m > 0 ? scaleFromLine(a, b, m, true) : null;
    if (sc) { S.doc.scale = sc; commit(); refresh(); toastMsg(scaleText(S.doc) + pageScaleShort()); } else refresh();
  }
  function addDraftPoint(p) {
    if (!S.draft) S.draft = { t: S.tool === 'cable' ? 'cab' : S.tool, k: S.cable, pts: [] };
    const d = S.draft, closed = d.t !== 'cab';
    if (closed && d.pts.length >= 3 && dist(p, d.pts[0]) < 9 / pxPerMm()) { finishDraft(true); return; }
    if (d.pts.length && dist(p, d.pts[d.pts.length - 1]) < 0.6) { if (d.t === 'cab' || d.t === 'wall') finishDraft(); return; }
    d.pts.push(p);
    refresh();
  }

  // ── Pointers ────────────────────────────────────────────────────────────
  function onDown(e) {
    if (S.menu) { S.menu = false; closeMenu(); }
    try { el.svg.setPointerCapture(e.pointerId); } catch (_) { /* fine */ }
    S.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const touch = e.pointerType !== 'mouse';
    if (touch !== S.touch) { S.touch = touch; renderUi(); }   // handles and touch areas are bigger for a finger
    if (S.pointers.size === 2) {
      stopAnim();
      cancelGesture();
      const [a, b] = [...S.pointers.values()];
      S.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      S.g = { kind: 'pinch' };
      return;
    }
    if (S.pointers.size > 2 || (S.g && S.g.kind === 'pinch')) return;
    stopAnim();
    const p = toMm(e), hit = e.target.closest ? e.target.closest('[data-oid],[data-h]') : null;
    const g = S.g = { id: e.pointerId, x0: e.clientX, y0: e.clientY, lx: e.clientX, ly: e.clientY, p0: p, moved: false, mouse: e.pointerType === 'mouse', kind: 'tap', hit };
    S.panMoved = false;
    if ((e.pointerType === 'mouse' && (e.button === 1 || e.button === 2)) || S.space) { g.kind = 'pan'; return; }
    let t = S.tool;
    // With the Devices tool on, a device that is already there (or its round handles) is picked up: another one is not put on top of it
    if (t === 'device' && hit) {
      const ho = hit.dataset.oid ? S.doc.objs.find(o => o.id === hit.dataset.oid) : null;
      if (hit.dataset.h || (ho && (ho.t === 'sym' || ho.t === 'txt' || ho.t === 'north'))) { S.tool = t = 'select'; S.draft = null; if (isPhone()) showPanel(false); refresh(); }
    }
    if (t === 'select') {
      if (hit && hit.dataset.h) {
        g.kind = 'handle'; g.h = hit.dataset.h; g.i = +hit.dataset.i; g.orig = copyObj(selObj());
        if (g.h === 'size') startSize(g, selObj(), p);
        else if (g.h === 'mid') { if (isWall(selObj())) startSide(g, selObj()); else insertMid(g); }   // a wall's faint dot: a drag pushes that side, a tap adds a corner
        else if (g.h === 'v' && isWall(selObj())) {
          // a corner shared with other walls takes them along, so a drawn building stays joined up
          const so = selObj(), at = so.pts[g.i]; g.linked = []; g.skip = new Set();
          wallsOf(null).forEach(w => w.pts.forEach((v, i) => { if (dist(v, at) < 0.05) { g.skip.add(w.id + ':' + i); if (w.id !== so.id) g.linked.push({ id: w.id, i }); } }));
        }
      }
      else if (hit && hit.dataset.oid) { S.sel = hit.dataset.oid; S.selV = -1; g.kind = 'move'; g.orig = copyObj(selObj()); refresh(); }
      else g.kind = 'pan';
    } else if (t === 'pen') {
      g.kind = 'pen'; S.draft = { t: 'pen', pts: [snapPlain(p)] };
    } else if (t === 'drawing') {
      g.kind = 'moveAll'; g.orig = copyDoc(S.doc);
    } else if (t === 'room') {
      g.a = snap(p, { soft: true });   // a drag from here to the opposite corner makes a room; a plain tap starts the two-tap way
    } else if ((t === 'wall' || t === 'cable') && g.mouse) {
      // with a mouse, pressing here and dragging to the next corner draws that wall (or cable); with a finger a drag moves the sheet
      const last = S.draft && S.draft.pts.length ? S.draft.pts[S.draft.pts.length - 1] : null;
      g.a = snap(p, { from: last, soft: t === 'wall' }); g.had = !!S.draft;
    }
  }
  const snapPlain = p => { const f = frame(); return [round(clamp(p[0], 0, f.w), 2), round(clamp(p[1], 0, f.h), 2)]; };
  // A second finger means a pinch: what the first finger had started (an object half moved, a pencil line) is put back, never left half done
  function cancelGesture() {
    const g = S.g;
    if (!g || g.kind === 'pinch') return;
    if ((g.moved || g.inserted) && (g.kind === 'move' || g.kind === 'handle' || g.kind === 'moveAll')) { S.doc = JSON.parse(S.hist[S.hi]); if (S.sel && !selObj()) S.sel = null; S.selV = -1; }
    else if (g.kind === 'pen') S.draft = null;
    else if ((g.kind === 'pull' || g.kind === 'roomdrag') && !g.had) S.draft = null;
    S.g = null; S.guides = []; S.snapHit = null; S.cursor = null;
    refresh();
  }
  function insertMid(g) {
    const o = selObj(); if (!o) return;
    const a = o.pts[g.i], b = o.pts[(g.i + 1) % o.pts.length], m = [round((a[0] + b[0]) / 2, 2), round((a[1] + b[1]) / 2, 2)];
    o.pts.splice(g.i + 1, 0, m);
    g.h = 'v'; g.i = g.i + 1; g.orig = copyObj(o); g.inserted = true; S.selV = g.i;
    refresh();
  }
  // The faint dot in the middle of a wall's side. Dragging it pushes that side in or out; tapping it adds a corner there.
  function startSide(g, so) {
    const a = so.pts[g.i], b = so.pts[g.i + 1];
    g.side = true; g.a0 = a.slice(); g.b0 = b.slice(); g.moves = []; g.skip = new Set();
    wallsOf(null).forEach(w => w.pts.forEach((v, i) => { if (dist(v, a) < 0.05 || dist(v, b) < 0.05) { g.moves.push({ id: w.id, i, start: v.slice() }); g.skip.add(w.id + ':' + i); } }));   // both corners, and the corners of other walls that meet them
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
      const drawing = S.tool === 'wall' || S.tool === 'room';
      if (e.pointerType === 'mouse' && S.pointers.size === 0 && (S.draft || S.scaleDraft || drawing)) {
        const last = S.draft && S.draft.pts.length ? S.draft.pts[S.draft.pts.length - 1] : null;
        S.cursor = snap(toMm(e), { from: S.tool === 'cable' || S.tool === 'wall' ? last : null, soft: drawing });
        renderUi();
      }
      return;
    }
    const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    if (!g.moved && Math.hypot(dx, dy) > (g.mouse ? 3 : 7)) g.moved = true;
    if (g.kind === 'tap' && g.moved) g.kind = S.tool === 'room' ? 'roomdrag' : (g.a && (S.tool === 'wall' || S.tool === 'cable')) ? 'pull' : 'pan';
    const p = toMm(e);
    if (g.kind === 'pan') { if (g.moved) { panBy(e.clientX - g.lx, e.clientY - g.ly); S.panMoved = true; } }
    else if (g.kind === 'roomdrag') { S.draft = { t: 'room', pts: [g.a], b: snap(p, { soft: true }) }; renderUi(); }
    else if (g.kind === 'pull') {
      if (!S.draft) S.draft = { t: S.tool === 'cable' ? 'cab' : 'wall', k: S.cable, pts: [g.a] };
      const last = S.draft.pts[S.draft.pts.length - 1];
      S.cursor = snap(p, { from: last, soft: S.tool === 'wall' }); renderUi();
    }
    else if (g.kind === 'move' && g.moved) {
      const o = selObj(); if (!o) return;
      const k = copyObj(g.orig);
      const ref = k.t === 'sym' || k.t === 'txt' || k.t === 'north' ? [k.x, k.y] : k.t === 'dim' ? k.a : k.pts[0];
      const target = snap([ref[0] + (p[0] - g.p0[0]), ref[1] + (p[1] - g.p0[1])], { exclude: o.id, marks: !(o.t === 'sym' || o.t === 'txt' || o.t === 'north') });
      Object.keys(o).forEach(key => { delete o[key]; }); Object.assign(o, k);
      moveObj(o, target[0] - ref[0], target[1] - ref[1]);
      render();
    } else if (g.kind === 'handle' && g.moved) {
      const o = selObj(); if (!o) return;
      if (g.h === 'rot') { const deg = Math.atan2(p[1] - o.y, p[0] - o.x) * 180 / Math.PI + 90; o.rot = ((Math.round(deg / 15) * 15) % 360 + 360) % 360; }
      else if (g.h === 'size') dragSize(o, g, p);
      else if (g.h === 'mid' && g.side) moveWallSide(g, p);
      else if (g.h === 'v') {
        if (isWall(o)) moveWallPoint(o, g, p);
        else {
          const q = snap(p, { exclude: o.id, walls: true }), prev = o.t === 'dim' ? null : o.pts[g.i - 1] || null;
          if (o.t === 'dim') { const key = g.i === 0 ? 'a' : 'b'; o[key] = q; } else o.pts[g.i] = prev && o.t === 'cab' ? snap(p, { exclude: o.id, from: prev, walls: true }) : q;
        }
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
  // Dragging one corner of a wall or room: it lines up with the corners around it, and the corners of other walls that met it here come along
  function moveWallPoint(o, g, p) {
    const n = o.pts.length, closed = isClosedWall(o), end = closed && (g.i === 0 || g.i === n - 1);
    const prev = closed ? (end ? o.pts[n - 2] : o.pts[g.i - 1]) : (o.pts[g.i - 1] || o.pts[g.i + 1] || null);
    const q = snap(p, { from: prev, soft: true, skip: g.skip });
    o.pts[g.i] = q.slice();
    if (end) { o.pts[0] = q.slice(); o.pts[n - 1] = q.slice(); }
    (g.linked || []).forEach(l => { const w = S.doc.objs.find(x => x.id === l.id); if (w) w.pts[l.i] = q.slice(); });
  }
  // Pushing one side of a wall or room in or out: the two corners of the side move together across it, the sides next to it stretch,
  // and the corners of other walls that met them come along. A level or upright side lines up with the corners that are already there.
  function moveWallSide(g, p) {
    const A = g.a0, B = g.b0, dx = B[0] - A[0], dy = B[1] - A[1], len = Math.hypot(dx, dy), f = frame();
    let v = [p[0] - g.p0[0], p[1] - g.p0[1]];
    if (len > 0.01) { const nx = -dy / len, ny = dx / len, c = v[0] * nx + v[1] * ny; v = [nx * c, ny * c]; }   // across the side only: it keeps its direction and its length
    const level = len > 0.01 && Math.abs(dy) < 0.01, upright = len > 0.01 && Math.abs(dx) < 0.01;
    S.guides = [];
    if (level || upright) {
      const k = level ? 1 : 0, want = A[k] + v[k], ta = 7 / pxPerMm();
      let hit = null;
      if (S.snapTo) wallsOf(null).forEach(w => w.pts.forEach((c, i) => { if (!g.skip.has(w.id + ':' + i) && Math.abs(c[k] - want) < ta && (!hit || Math.abs(c[k] - want) < Math.abs(hit[k] - want))) hit = c; }));
      if (hit) { v[k] = hit[k] - A[k]; S.guides = [[hit, [round((A[0] + B[0]) / 2 + v[0], 2), round((A[1] + B[1]) / 2 + v[1], 2)]]]; }
      else if (S.grid) v[k] = Math.round(want / GRID) * GRID - A[k];
    } else if (S.grid) v = [Math.round(v[0] / GRID) * GRID, Math.round(v[1] / GRID) * GRID];
    g.moves.forEach(m => { const w = S.doc.objs.find(x => x.id === m.id); if (w) w.pts[m.i] = [round(clamp(m.start[0] + v[0], 0, f.w), 2), round(clamp(m.start[1] + v[1], 0, f.h), 2)]; });
  }
  function onUp(e) {
    S.pointers.delete(e.pointerId);
    try { el.svg.releasePointerCapture(e.pointerId); } catch (_) { /* fine */ }
    const g = S.g;
    if (g && g.kind === 'pinch') { if (S.pointers.size === 0) { S.g = null; S.pinch = null; } return; }
    if (!g || g.id !== e.pointerId) return;
    S.g = null; S.guides = [];
    const p = toMm(e);
    if (g.kind === 'tap' && !g.moved && e.type !== 'pointercancel') tapAction(p);
    else if (g.kind === 'pan' && !g.moved && S.tool === 'select' && e.type !== 'pointercancel') { S.sel = null; S.selV = -1; refresh(); phonePanel(false); }
    else if (g.kind === 'handle' && g.side && !g.moved && e.type !== 'pointercancel') { insertMid(g); commit(); refresh(); }
    else if ((g.kind === 'move' || g.kind === 'handle' || g.kind === 'moveAll') && (g.moved || g.inserted)) { commit(); refresh(); }
    else if (g.kind === 'handle' && !g.moved && g.h === 'v') { S.selV = g.i; refresh(); }
    else if (g.kind === 'pull') {
      if (e.type === 'pointercancel') { if (!g.had) S.draft = null; S.cursor = null; refresh(); }
      else { const last = S.draft && S.draft.pts.length ? S.draft.pts[S.draft.pts.length - 1] : null, q = snap(p, { from: last, soft: S.tool === 'wall' }); S.guides = []; addDraftPoint(q); }
    }
    else if (g.kind === 'roomdrag') { if (e.type === 'pointercancel') { S.draft = null; refresh(); } else { const b = snap(p, { soft: true }); S.guides = []; finishRoom(g.a, b); } }
    else if (g.kind === 'pen') {
      const pts = simplify(S.draft.pts, 0.3); S.draft = null;
      if (pts.length >= 2) { const o = { id: uid(), t: 'pen', pts, col: C.ink, w: 0.5 }; S.doc.objs.push(o); S.sel = o.id; commit(); }
      refresh();
    } else if (g.kind === 'move' && !g.moved) { refresh(); phonePanel(true); }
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
    if (t === 'device') { placeSymbol(snap(p, { marks: false })); }
    else if (t === 'wall') { const last = S.draft && S.draft.pts.length ? S.draft.pts[S.draft.pts.length - 1] : null, q = snap(p, { from: last, soft: true }); S.guides = []; addDraftPoint(q); }
    else if (t === 'room') { const q = snap(p, { soft: true }); S.guides = []; roomTap(q); }
    else if (t === 'cable' || t === 'zone' || t === 'outline') { const last = S.draft && S.draft.pts.length ? S.draft.pts[S.draft.pts.length - 1] : null; addDraftPoint(snap(p, { from: t === 'cable' ? last : null })); }
    else if (t === 'text') {
      const q = snap(p, { marks: false }), s = await askText('Words on the plan', '', { placeholder: S.textStyle === 'exit' ? 'e.g. FIRE EXIT' : 'e.g. Plant room' });
      if (s && s.trim()) add({ id: uid(), t: 'txt', x: q[0], y: q[1], s: s.trim().slice(0, 120), size: S.textSize, style: S.textStyle });
    } else if (t === 'north') {
      S.doc.objs = S.doc.objs.filter(o => o.t !== 'north');
      { const q = snap(p, { marks: false }); add({ id: uid(), t: 'north', x: q[0], y: q[1], rot: 0 }); }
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
        if (sc) { S.doc.scale = sc; commit(); toastMsg(scaleText(S.doc) + pageScaleShort()); }
        refresh();
      }
    }
  }
  // A mouse wheel clicks in whole steps and has no sideways part: it zooms, one smooth step for each click. Two fingers on a touchpad send many
  // small movements: they move the sheet, so scrolling never throws it about. A pinch on a touchpad (or Ctrl and the wheel) zooms.
  let lastPad = 0;
  function onWheel(e) {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1, dx = e.deltaX * unit, dy = e.deltaY * unit, now = performance.now();
    // A big step with no sideways part is a click of a mouse wheel. On a very sharp screen or with the browser zoomed in a click is turned into fewer pixels,
    // but wheelDeltaY still says one whole notch (a multiple of 120), so that counts too. A touchpad sends many small steps.
    const raw = e.wheelDeltaY, whole = !!raw && raw % 120 === 0, click = e.deltaMode !== 0 || (dx === 0 && (Math.abs(dy) >= 40 || (whole && Math.abs(dy) >= 12)));
    const notches = clamp(whole && click ? -raw / 120 : dy / 100, -2.5, 2.5);
    if (!click) lastPad = now;
    if (e.ctrlKey || e.metaKey) {
      if (click) zoomStep(Math.exp(notches * 0.16), e.clientX, e.clientY, 140);
      else zoomAt(Math.exp(clamp(dy, -40, 40) * 0.01), e.clientX, e.clientY);
    } else if (click && now - lastPad > 600) zoomStep(Math.exp(notches * 0.16), e.clientX, e.clientY, 140);
    else panBy(-dx, -dy);
  }
  function onDbl() {
    if (S.draft && (S.draft.t === 'cab' || S.draft.t === 'wall')) finishDraft();   // a double click ends a cable or a wall (it never zooms: that moved the sheet by accident)
  }
  function onKey(e) {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '')) return;
    const mod = e.ctrlKey || e.metaKey;
    if (e.code === 'Space' && !mod) { e.preventDefault(); if (!S.space) { S.space = true; el.svg.style.cursor = 'grab'; } return; }   // hold Space and drag to move around, in any tool
    // Ctrl with + or − (or ] and [) make the chosen mark, words or line bigger or smaller, as they do to a page (Shift with [ ] for small steps).
    // With nothing to size, Ctrl with + or − zoom the plan, never the whole page.
    const bigger = e.code === 'BracketRight' || (mod && (e.key === '+' || e.key === '=')), smaller = e.code === 'BracketLeft' || (mod && (e.key === '-' || e.key === '_'));
    if (bigger || smaller) {
      const sk = sizeKeyOf(selObj());
      if (sk) { e.preventDefault(); slStep(sk, bigger ? 1 : -1, e.shiftKey && !mod); }
      else if (mod) { e.preventDefault(); zoomCentre(bigger ? 0.8 : 1.25, true); }
      return;
    }
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    else if (e.key === 'Escape') { if (S.draft || S.scaleDraft || S.dimDraft) { S.draft = null; S.scaleDraft = null; S.dimDraft = null; refresh(); } else if (S.sel) { S.sel = null; refresh(); } }
    else if (e.key === 'Enter') { if (S.draft) finishDraft(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && S.draft && S.draft.pts.length) { e.preventDefault(); onAct('undopt'); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && selObj()) { e.preventDefault(); if (S.selV >= 0) deletePoint(); else remove(S.sel); }
    else if (e.key.startsWith('Arrow') && selObj()) {
      e.preventDefault();
      const step = e.shiftKey ? 2 : 0.5, o = selObj();
      moveObj(o, e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0);
      commit(); render();
    } else if (e.key.startsWith('Arrow') && !S.draft) {
      e.preventDefault();   // with nothing chosen the arrow keys move around
      panBy(e.key === 'ArrowLeft' ? 60 : e.key === 'ArrowRight' ? -60 : 0, e.key === 'ArrowUp' ? 60 : e.key === 'ArrowDown' ? -60 : 0);
    } else if (e.key === '0') { if (mod) e.preventDefault(); animateView(fitTarget(), 200, true); }
    else if (e.key === '+' || e.key === '=') zoomCentre(0.8, true);
    else if (e.key === '-') zoomCentre(1.25, true);
  }
  function onKeyUp(e) { if (e.code === 'Space' && S.space) { S.space = false; el.svg.style.cursor = ''; } }
  function deletePoint() {
    const o = selObj();
    if (!o || S.selV < 0 || !o.pts) return;
    const closed = isClosedWall(o), min = o.t === 'zone' || o.t === 'outline' ? 3 : closed ? 4 : 2;
    if (o.pts.length <= min) { toastMsg('A ' + (o.t === 'cab' ? 'cable' : closed ? 'room' : o.t === 'pen' ? 'wall' : 'shape') + ' needs at least ' + (closed ? 3 : min) + ' corners. Delete the whole thing instead.'); return; }
    if (closed && S.selV === 0) { o.pts.shift(); o.pts[o.pts.length - 1] = o.pts[0].slice(); }   // the room's first corner is also its last point
    else o.pts.splice(S.selV, 1);
    S.selV = -1; commit(); refresh();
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
    // The options redraw after every change. A list in them (the device list of the certificate) stays scrolled where it was, so the next device is not lost.
    const key = t + '|' + (S.sel || ''), same = S.panelKey === key, keepLists = same ? [...el.panel.querySelectorAll('.pe-list')].map(l => l.scrollTop) : [], armedWas = S.panelArmed;
    let h = '';
    if (!S.doc.objs.length && !S.doc.bg && (t === 'wall' || t === 'room' || t === 'select')) h += `<div class="pe-note"><b>Start your plan</b><ol class="pe-steps"><li><b>Draw the walls:</b> tap the corners with Walls, or drag a box with Room.</li><li><b>Set the scale:</b> it asks how long the first wall is.</li><li><b>Place the devices</b>, then the cables and the zones.</li></ol></div>`;
    if (t === 'select') h += o ? objectPanel(o) : `<h3>Plan</h3><p>Tap a mark to change it. Drag it to move it. Use the tools on the ${window.innerWidth > 820 ? 'left' : 'bottom'} to add more.</p>${summaryHtml()}`;
    else if (t === 'device') h += devicePanel();
    else if (t === 'cable') h += cablePanel();
    else if (t === 'zone') h += zonePanel();
    else if (t === 'wall') h += wallPanel();
    else if (t === 'room') h += roomPanel();
    else if (t === 'outline') h += `<h3>Coverage limit</h3><p>Optional. Trace round the outside of the building and the coverage circles are cut off at this line, so they do not spill outside. It is not printed unless you tick Show the line. To draw walls use Walls or Room.</p>${S.draft ? `<div class="pe-row"><button class="pe-btn on" data-act="finish">Close shape</button><button class="pe-btn" data-act="undopt">Undo point</button><button class="pe-btn" data-act="cancel">Cancel</button></div>` : ''}`;
    else if (t === 'text') h += `<h3>Words</h3><div class="pe-row">${chip('tstyle', 'label', 'Label', S.textStyle === 'label')}${chip('tstyle', 'exit', 'Fire exit', S.textStyle === 'exit')}${chip('tstyle', 'plain', 'Plain', S.textStyle === 'plain')}</div>${sliderHtml('ntsz', 'Size of new words', S.textSize, `<div class="pe-row">${[[0.8, 'S'], [1, 'M'], [1.3, 'L']].map(([v, l]) => chip('tsize', v, l, Math.abs(S.textSize - v) < 0.01)).join('')}</div>`)}<p>Tap the plan, then type the words.</p>`;
    else if (t === 'dim') h += `<h3>Measure</h3><p>${mmPerM(S.doc) ? 'Tap both ends. The length is worked out from the scale.' : 'Set the scale first (the Scale tool), then the length is worked out for you. You can also type your own length afterwards.'}</p>`;
    else if (t === 'pen') h += `<h3>Pencil</h3><p>Draw freehand notes. Two fingers move and zoom the plan. For walls use the Walls or Room tool: they join up and can be reshaped.</p>`;
    else if (t === 'north') h += `<h3>North arrow</h3><p>Tap the plan to put the north arrow there. Then select it to turn it.</p>`;
    else if (t === 'scale') h += scalePanel();
    else if (t === 'drawing') h += drawingPanel();
    h += layerRow();
    const title = o && t === 'select' ? objTitle(o) : (TOOLS.find(x => x[0] === t) || [0, 0, 'Options'])[2];
    // on a phone the title bar of the panel carries the three buttons that are wanted most, so the chosen mark can be turned, copied or deleted without opening the panel
    const sk = o && t === 'select' ? sizeKeyOf(o) : null, sizeQ = sk && sk !== 'thk' ? `<button class="pe-q pe-qs" data-act="slstep" data-v="${sk}:-1" aria-label="Smaller">\u2212</button><button class="pe-q pe-qs" data-act="slstep" data-v="${sk}:1" aria-label="Bigger">+</button>` : '';
    const quick = o && t === 'select' ? `<span class="pe-pq">${sizeQ}${o.t === 'sym' || o.t === 'north' ? '<button class="pe-q" data-act="rot" data-v="90">Turn</button>' : ''}<button class="pe-q" data-act="dup">Copy</button><button class="pe-q danger" data-act="del">Delete</button></span>` : '';
    el.panel.innerHTML = `<div class="pe-phwrap"><button class="pe-phead" data-act="panel" aria-expanded="${S.panelOpen}"><span>${esc(title)}</span></button>${quick}<button class="pe-pchev" data-act="panel" aria-label="Show or hide the options">${S.panelOpen ? '\u25be' : '\u25b4'}</button></div>` + h;
    if (!same) el.panel.scrollTop = 0;
    el.panel.querySelectorAll('.pe-list').forEach((l, i) => {
      if (keepLists[i]) l.scrollTop = keepLists[i];
      const on = l.querySelector('.pe-li.on'), lr = l.getBoundingClientRect();
      if (on && lr.height && (!same || S.armed.num !== armedWas)) {   // the chosen row (the next number to place) is brought into view when it changes
        const r = on.getBoundingClientRect();
        if (r.top < lr.top || r.bottom > lr.bottom) l.scrollTop += (r.top - lr.top) - (lr.height - r.height) / 2;
      }
    });
    S.panelKey = key; S.panelArmed = S.armed.num;
  }
  const thickChips = (act, cur) => [[0.5, 'Thin'], [0.9, 'Normal'], [1.4, 'Thick']].map(([v, l]) => chip(act, v, l, Math.abs(cur - v) < 0.01)).join('');
  function wallPanel() {
    return `<h3>Walls</h3><p>Tap each corner of the wall (with a mouse you can also press and drag from one corner to the next). Tap the last corner again, or press Finish, to end it. Tap the first corner to close a room. Each wall can be reshaped afterwards: choose Select, tap it, then drag its round handles.</p>
      ${sliderHtml('nthk', 'Thickness', S.wallW, `<div class="pe-row">${thickChips('wallw', S.wallW)}</div>`)}
      <div class="pe-row">${chip('wallortho', '', 'Keep walls straight', S.wallOrtho)}</div>
      ${isPhone() ? '' : '<p>To move around while you draw, hold Space and drag, or drag with the right mouse button.</p>'}
      ${S.draft ? `<div class="pe-row"><button class="pe-btn on" data-act="finish">Finish</button><button class="pe-btn" data-act="undopt">Undo point</button><button class="pe-btn" data-act="cancel">Cancel</button></div>` : ''}`;
  }
  function roomPanel() {
    return `<h3>Room</h3><p>Drag from one corner to the opposite corner. Or tap the two corners. A room is walls you can reshape afterwards: choose Select, tap it, then drag a corner.</p>
      ${sliderHtml('nthk', 'Thickness', S.wallW, `<div class="pe-row">${thickChips('wallw', S.wallW)}</div>`)}
      ${S.draft ? `<div class="pe-row"><button class="pe-btn" data-act="cancel">Cancel</button></div>` : ''}`;
  }
  function objTitle(o) {
    if (o.t === 'sym') return SYMBOLS[o.k].label.replace(/ \(.*\)/, '');
    if (o.t === 'cab') return 'Cable';
    if (o.t === 'zone') return 'Zone ' + o.z;
    if (isWall(o)) return isClosedWall(o) ? 'Room' : 'Wall';
    return ({ txt: 'Words', pen: 'Pencil mark', dim: 'Measurement', north: 'North arrow', outline: 'Coverage limit' })[o.t] || 'Options';
  }
  function summaryHtml() {
    const d = S.doc, nums = numbersIn(d).length, sc = mmPerM(d) ? scaleText(d) + pageScaleShort() : 'Scale not set';
    let h = `<div class="pe-note">${d.objs.length} mark${d.objs.length === 1 ? '' : 's'} \u00b7 ${nums} numbered \u00b7 ${esc(sc)}</div>`;
    if (!mmPerM(d)) h += `<div class="pe-note pe-warn">The scale is not set, so coverage circles and lengths cannot be shown. Use the Scale tool.</div>`;
    if (schedule().length) h += scheduleHtml(false);
    return h;
  }
  function scheduleHtml(arm) {
    const u = usedNumbers(), rows = schedule();
    return `<h3>Device list of this certificate</h3><div class="pe-list">${rows.map(r => {
      const placed = u.has(r.no);
      return `<button class="pe-li${arm && S.armed.num === r.no ? ' on' : ''}" ${arm ? `data-act="row" data-v="${r.no}"` : 'disabled'}><span class="num">${r.no}</span><span>${esc(r.type || 'Device')}${r.location ? ' \u00b7 ' + esc(r.location) : ''}${r.skip ? ' (taken out)' : ''}</span><span class="st${placed ? '' : ' no'}">${placed ? 'on a plan' : r.skip ? '' : 'not placed'}</span></button>`;
    }).join('') || '<p>The device list is empty.</p>'}</div>`;
  }
  function devicePanel() {
    const loose = S.doc.objs.some(m => m.t === 'sym' && !SYMBOLS[m.k].sized);
    let h = drawingHelp() + `<h3>Size of the marks</h3>` + sliderHtml('nsz', 'New marks', defaultSz(), `<div class="pe-row">${[[0.55, 'XS'], [0.8, 'S'], [1, 'M'], [1.3, 'L']].map(([v, l]) => chip('nsz', v, l, Math.abs(defaultSz() - v) < 0.01)).join('')}</div>${loose ? '<div class="pe-row"><button class="pe-btn small" data-act="szall">Give every mark this size</button></div>' : ''}<p>Any size you like: slide it, type it, or tap \u2212 and +.</p>`) + `<h3>Place a device</h3>`;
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
    const sc = S.doc.scale, bg = S.doc.bg, bar = bg && bg.bar;
    const how = !sc ? 'Not set yet' : esc(scaleText(S.doc) + pageScaleShort()) + (sc.how === 'line' ? ' \u00b7 taken from ' + (sc.line.bar ? 'the drawing\u2019s printed scale bar of ' + sc.line.m + ' m' : 'a known length of ' + sc.line.m + (sc.line.w ? ' m (a wall)' : ' m')) : ' \u00b7 chosen');
    let h = `<h3>Scale</h3><div class="pe-note ${sc ? '' : 'pe-warn'}">${how}</div>`;
    if (bar) h += `<p>This drawing has a printed scale bar (${bar.m} m). It is the quickest way.</p><div class="pe-row"><button class="pe-btn on" data-act="usebar">Use the printed scale bar</button></div>`;
    h += `<p>${bar ? 'Or tap' : 'The best way: tap'} the two ends of a length you know (a wall or a door), then type how long it is.</p>
      <div class="pe-row"><button class="pe-btn${bar ? '' : ' on'}" data-act="scaleline">Draw over a known length</button></div>`;
    if (!bg) h += `<p>Or choose the scale you are drawing at. On this A4 sheet 1:100 means 1 m of the building is drawn 10 mm long.</p>
      <div class="pe-row">${SCALES.map(n => chip('scalepreset', n, '1:' + n, sc && sc.how === 'preset' && Math.abs(sc.mmPerM - 1000 / n) < 0.001)).join('')}</div>`;
    else h += `<p>The scale printed on a drawing (1:50 and so on) cannot be chosen here: this drawing has been made smaller to fit the page. A length you know, or its printed scale bar, gives the true scale.</p>`;
    if (sc) h += `<div class="pe-row"><button class="pe-btn small danger" data-act="noscale">Clear the scale</button></div>`;
    return h;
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
      const fl = foundList().filter(f => f.fresh > 0);
      if (fl.length) h += `<h3>What the drawing shows</h3><p>It has ${fl.map(f => f.fresh + ' ' + f.label).join(', ').replace(/, ([^,]*)$/, ' and $1')} printed on it. A mark can be put on each.</p><div class="pe-row"><button class="pe-btn" data-act="findmarks">Mark them for me\u2026</button></div>`;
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
      h += sliderHtml('msz', 'Size', markSize(o), (def.sized ? '' : `<div class="pe-row">${[[0.55, 'XS'], [0.8, 'S'], [1, 'M'], [1.3, 'L']].map(([v, l]) => chip('sz', v, l, Math.abs((o.sz || 1) - v) < 0.01)).join('')}</div><div class="pe-row"><button class="pe-btn small" data-act="szall">Same size for every mark</button></div>`) + (fingers() ? '' : '<p class="pe-keys">Or drag the arrows handle on the mark. On the keyboard: Ctrl and + or \u2212.</p>'));
      h += `<div class="pe-row"><label>Words</label><input class="pe-in" data-f="lab" maxlength="60" placeholder="optional label" value="${esc(o.lab || '')}"></div>`;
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
    if (o.t === 'txt') return `<h3>Words</h3><div class="pe-row"><input class="pe-in" data-f="s" maxlength="120" value="${esc(o.s)}"></div><div class="pe-row">${chip('txtstyle', 'label', 'Label', o.style === 'label')}${chip('txtstyle', 'exit', 'Fire exit', o.style === 'exit')}${chip('txtstyle', 'plain', 'Plain', o.style === 'plain')}</div>${sliderHtml('tsz', 'Size', o.size || 1, `<div class="pe-row">${[[0.8, 'S'], [1, 'M'], [1.3, 'L']].map(([v, l]) => chip('txtsize', v, l, Math.abs((o.size || 1) - v) < 0.01)).join('')}</div>`)}${del}`;
    if (o.t === 'dim') return `<h3>Measurement</h3><div class="pe-row"><label>Shows</label><input class="pe-in" data-f="lab" maxlength="30" value="${esc(o.lab || '')}" placeholder="${mmPerM(S.doc) ? 'worked out from the scale' : 'type a length, e.g. 4.2 m'}"></div>${del}`;
    if (o.t === 'north') return `<h3>North arrow</h3><div class="pe-row"><label>Turn</label><button class="pe-btn small" data-act="nrot" data-v="-45">\u21ba 45\u00b0</button><button class="pe-btn small" data-act="nrot" data-v="45">\u21bb 45\u00b0</button><input class="pe-in" style="max-width:80px" type="number" step="5" data-f="nrotf" value="${Math.round(o.rot || 0)}"></div>${del}`;
    if (isWall(o)) {
      const closed = isClosedWall(o);
      return `<h3>${closed ? 'Room' : 'Wall'}</h3>${sliderHtml('thk', 'Thickness', o.w, `<div class="pe-row">${thickChips('pensize', o.w)}</div>`)}
        ${!closed && o.pts.length < 3 ? '' : `<div class="pe-row">${chip('wallclose', '', closed ? 'Closed room' : 'Close it into a room', closed)}</div>`}
        <div class="pe-row">${chip('wallortho', '', 'Keep walls straight', S.wallOrtho)}</div>
        <p>Drag a round handle to move a corner. Drag a faint dot to push that side in or out. Tap a faint dot to add a corner. Drag the line itself to move it all. Tap a handle, then Delete point, to remove a corner. Walls that meet at a corner move together.</p>${S.selV >= 0 ? `<div class="pe-row"><button class="pe-btn small danger" data-act="delpt">Delete point</button></div>` : ''}${del}`;
    }
    if (o.t === 'pen') return `<h3>Pencil mark</h3>${sliderHtml('thk', 'Thickness', o.w, `<div class="pe-row">${[[0.3, 'Thin'], [0.5, 'Normal'], [1, 'Thick']].map(([v, l]) => chip('pensize', v, l, Math.abs(o.w - v) < 0.01)).join('')}</div>`)}<p>A pencil line can be moved but not reshaped. To change its shape, turn it into a wall.</p><div class="pe-row"><button class="pe-btn small" data-act="makewall">Make it a wall</button></div>${del}`;
    return del;
  }
  const countNumber = n => [S.doc, ...(S.ctx.otherDocs || [])].reduce((a, d) => a + numbersIn(d).filter(x => x === n).length, 0);

  // ── Panel events ────────────────────────────────────────────────────────────
  function setTool(t) {
    S.tool = t; S.draft = null; S.scaleDraft = null; S.dimDraft = null; S.cursor = null; S.guides = []; S.snapHit = null;
    if (t === 'wall' || t === 'room') { S.sel = null; S.selV = -1; }   // nothing stays highlighted while walls are drawn
    if (isPhone()) showPanel(t === 'device' || t === 'drawing' || t === 'cable');   // on a phone the panel is only open for the tools that need it
    else if ((t === 'device' || t === 'drawing') && !S.panelOpen) showPanel(true);  // the kinds of device are in the panel
    if (t === 'device') { S.sel = null; S.selV = -1; if (SYMBOLS[S.armed.k].numbered && S.armed.num == null) S.armed.num = nextFree(); }
    refresh();
  }
  function refresh() { root.dataset.tool = S.tool; renderTools(); panelHtml(); updateHint(); renderOverlays(); render(true); }
  // A line or room being drawn gets Finish, Undo and Cancel on the drawing itself
  function renderOverlays() {
    const d = S.draft, bar = !!(d && d.pts.length && d.t !== 'pen');
    el.draftbar.hidden = !bar;
    if (bar) {
      const key = d.t + d.pts.length;
      if (el.draftbar.dataset.k !== key) {
        el.draftbar.dataset.k = key;
        el.draftbar.innerHTML = d.t === 'room' ? `<button class="pe-btn" data-act="cancel">Cancel</button>`
          : `<button class="pe-btn on" data-act="finish">${d.t === 'cab' || d.t === 'wall' ? 'Finish' : 'Close shape'}</button><button class="pe-btn" data-act="undopt">Undo point</button><button class="pe-btn" data-act="cancel">Cancel</button>`;
      }
    }
  }
  function showPanel(on) {
    if (S.panelOpen === on) return;
    S.panelOpen = on;
    root.classList.toggle('pe-nopanel', !on);
    el.panelbtn.setAttribute('aria-pressed', String(on));
    panelHtml();
    requestAnimationFrame(() => stageResized(false));
  }
  // The screen got another size (the panel opened, a phone was turned, the keyboard came up). The sheet stays where it is and keeps its zoom.
  // A sheet that is still shown whole is shown whole again when the screen got wider or narrower. A turned phone keeps the middle of what was on
  // the screen; a panel that opens or hides keeps the top left corner, so the sheet does not slide.
  function stageResized(turned) {
    const r = el.stage.getBoundingClientRect(), dw = S.stageW ? Math.abs(r.width - S.stageW) > 4 : false;
    if (S.fitted && dw) fit();
    else if (dw) {
      const k = r.width / S.stageW, cx = S.view.x + S.view.w / 2, cy = S.view.y + S.view.h / 2;
      S.view.w *= k;
      if (turned) { S.view.x = cx - S.view.w / 2; applyView(); S.view.y = cy - S.view.h / 2; }
      applyView();
    } else applyView();
    render(true);
  }
  // On a phone the panel folds away while the plan is worked on, and opens when it is needed
  const phonePanel = on => { if (isPhone()) { showPanel(on); if (on) revealSel(); } };
  function revealSel() {
    const o = selObj(); if (!o) return;
    requestAnimationFrame(() => {   // once the panel has changed the size of the plan
      applyView();
      const pts = o.t === 'dim' ? [o.a, o.b] : o.pts ? o.pts : [[o.x - 3, o.y - 3], [o.x + 3, o.y + 3]];
      const x1 = Math.min(...pts.map(q => q[0])), x2 = Math.max(...pts.map(q => q[0])), y1 = Math.min(...pts.map(q => q[1])), y2 = Math.max(...pts.map(q => q[1]));
      const m = 22 / pxPerMm(), vy2 = S.view.y + S.view.h - 60 / pxPerMm(), vy1 = S.view.y + m, vx2 = S.view.x + S.view.w - 60 / pxPerMm(), vx1 = S.view.x + m;
      let dx = 0, dy = 0;
      if (y2 > vy2) dy = Math.min(y2 - vy2, y1 - vy1); else if (y1 < vy1) dy = y1 - vy1;
      if (x2 > vx2) dx = Math.min(x2 - vx2, x1 - vx1); else if (x1 < vx1) dx = x1 - vx1;
      if (dx || dy) { S.view.x += dx; S.view.y += dy; applyView(); renderUi(); }
    });
  }
  function updateToolsFade() { const t = el.tools; t.classList.toggle('more', t.scrollWidth > t.clientWidth + t.scrollLeft + 6 || t.scrollHeight > t.clientHeight + t.scrollTop + 6); }
  function renderTools() {
    el.tools.innerHTML = TOOLS.map(([id, ic, label]) => `<button class="pe-tool${S.tool === id ? ' on' : ''}" data-act="tool" data-v="${id}" aria-label="${label}" aria-pressed="${S.tool === id}"><span class="ic">${ic}</span>${label}</button>`).join('');
    root.querySelector('[data-act="undo"]').disabled = S.hi <= 0;
    root.querySelector('[data-act="redo"]').disabled = S.hi >= S.hist.length - 1;
    updateToolsFade();
  }
  async function onAct(act, v, btn) {
    const o = selObj(), d = S.doc;
    switch (act) {
      case 'tool': setTool(v); return;
      case 'done': await finish(); return;
      case 'undo': undo(); return;
      case 'redo': redo(); return;
      case 'menu': toggleMenu(); return;
      case 'zin': zoomCentre(0.8, !!btn); return;
      case 'zout': zoomCentre(1.25, !!btn); return;
      case 'fit': if (btn) animateView(fitTarget(), 200, true); else { fit(); render(true); } return;
      case 'layer': S.layers[v] = !S.layers[v]; if (S.sel && !selObj()) S.sel = null; refresh(); return;
      case 'covmode': S.cov = v; refresh(); return;
      case 'zonefill': S.zoneFill = !S.zoneFill; refresh(); return;
      case 'snapto': S.snapTo = !S.snapTo; refresh(); return;
      case 'grid': S.grid = !S.grid; refresh(); return;
      case 'sym': S.armed.k = v; S.armed.num = SYMBOLS[v].numbered ? (S.armed.num != null ? S.armed.num : nextFree()) : null; if (S.tool !== 'device') S.tool = 'device'; refresh(); phonePanel(false); return;
      case 'row': { const r = rowOf(+v); if (!r) return; S.armed.num = r.no; S.armed.k = guessKind(r.type, S.ctx.system) || (SYMBOLS[S.armed.k].numbered ? S.armed.k : 'smoke'); refresh(); phonePanel(false); return; }
      case 'cable': S.cable = v; if (S.draft && S.draft.t === 'cab') S.draft.k = v; refresh(); phonePanel(false); return;
      case 'ortho': S.ortho = !S.ortho; refresh(); return;
      case 'wallw': S.wallW = +v; refresh(); return;
      case 'wallortho': S.wallOrtho = !S.wallOrtho; refresh(); return;
      case 'wallclose': if (o && isWall(o)) { if (isClosedWall(o)) o.pts.pop(); else if (o.pts.length >= 3) o.pts.push(o.pts[0].slice()); S.selV = -1; commit(); refresh(); } return;
      case 'makewall': if (o && o.t === 'pen' && !isWall(o)) { const pts = simplify(o.pts, 0.8); if (pts.length >= 2) { o.pts = pts; o.k = 'wall'; o.col = C.wall; o.w = S.wallW; S.selV = -1; commit(); refresh(); } } return;
      case 'panel': showPanel(!S.panelOpen); return;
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
      case 'usebar': useBar(); return;
      case 'findmarks': findMarks(); return;
      case 'helpoff': S.helpOff = true; refresh(); return;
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
      case 'sz': if (o && o.t === 'sym') { o.sz = +v; S.symSz = +v; commit(); refresh(); } return;
      case 'nsz': S.symSz = +v; refresh(); return;
      case 'slstep': { const [k, dir] = String(v).split(':'); if (SLIDERS[k]) slStep(k, +dir < 0 ? -1 : 1); return; }
      case 'szall': giveAllSize(); return;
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
      case 'slnum': { const k = input && input.dataset.k; if (!SLIDERS[k]) return; if (n > 0) { slApply(k, SLIDERS[k].pct ? n / 100 : n); commit(); render(); } syncSl(k, false, true); return; }   // a size typed in the box
    }
  }
  el.panel.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) onAct(b.dataset.act, b.dataset.v, b); });
  // A slider follows the finger or the mouse as it moves: the mark changes at once, and Undo takes the whole slide back in one step when it is let go
  el.panel.addEventListener('change', e => {
    const r = e.target.closest('[data-sl]'); if (r) { commit(); return; }
    const i = e.target.closest('[data-f]'); if (i) onField(i.dataset.f, i.value, i);
  });
  el.panel.addEventListener('input', e => {
    const r = e.target.closest('[data-sl]'); if (r) { slApply(r.dataset.sl, slVal(r.dataset.sl, +r.value)); render(); syncSl(r.dataset.sl, true); return; }
    const i = e.target.closest('[data-f]'); if (i && /^(lab|s|zonename|name)$/.test(i.dataset.f) && i.type !== 'number') onField(i.dataset.f, i.value, i);
  });
  el.panel.addEventListener('pointerup', e => { const r = e.target.closest && e.target.closest('input[type="range"]'); if (r) setTimeout(() => r.blur(), 0); });   // so the keys work again at once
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
      else if (b.dataset.m === 'fit') animateView(fitTarget(), 200, true);
      else if (b.dataset.m === 'help') modal((card, close) => {
        card.innerHTML = `<h2>How to use the editor</h2><p><b>Move around:</b> drag the background, or use two fingers. In the drawing tools hold Space and drag, or drag with the right mouse button. Pinch, scroll the mouse wheel, or use + and \u2212 to zoom. On a touchpad, swipe with two fingers to move and pinch to zoom.</p><p><b>Draw walls:</b> choose Walls and tap the corners. Tap the last corner again to end, or the first corner to close a room. Room draws a box by dragging. Choose Select and tap a wall: drag a round handle to move a corner, a faint dot to push a side, or the line to move it all.</p><p><b>Add a device:</b> choose Devices, pick the kind, tap the plan. Numbered devices take the next number from the certificate\u2019s list.</p><p><b>Change something:</b> choose Select, tap it, then use the panel or drag it. Drag the round handles to reshape or turn it.</p><p><b>Scale:</b> choose Scale, tap the two ends of a length you know, then type how long it is.</p><p><b>Undo:</b> the arrows at the top. Everything is saved on this device as you go.</p><div class="pe-row" style="justify-content:flex-end"><button class="pe-btn on" data-x="ok">Got it</button></div>`;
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
    S.scaleAsked = true;   // closing the plan never asks a question
    if (S.draft && S.draft.pts.length >= 2 && S.draft.t !== 'pen' && S.draft.t !== 'room') finishDraft();
    if (!skipSave) {
      await flush();
      // the last changes could not be stored on this device: the plan is not closed on them without being asked
      if (S.dirty && !(await confirmBox('The latest changes are not saved', 'They could not be stored on this device. If you close the plan now, they are lost.', 'Close and lose them', true))) return;
    }
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('resize', onResize);
    cancelAnimationFrame(raf); clearTimeout(S.timer);
    root.remove();
    document.body.style.overflow = prevOverflow;
    kick(0);
    resolveFn({ rev: S.rev, plan: S.plan, doc: S.doc, changed: S.changed, trashed: S.trashed });
  }
  function onResize() { stageResized(true); }

  el.svg.addEventListener('pointerdown', onDown);
  el.svg.addEventListener('pointermove', onMove);
  el.svg.addEventListener('pointerup', onUp);
  el.svg.addEventListener('pointercancel', onUp);
  el.svg.addEventListener('wheel', onWheel, { passive: false });
  el.svg.addEventListener('dblclick', onDbl);
  el.svg.addEventListener('contextmenu', e => { e.preventDefault(); if (S.draft && !S.panMoved) { S.draft = null; refresh(); } });   // a right click cancels the line; a right-button drag only moves around
  el.draftbar.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) onAct(b.dataset.act, b.dataset.v, b); });
  el.tools.addEventListener('scroll', updateToolsFade);
  document.addEventListener('keydown', onKey);
  document.addEventListener('keyup', onKeyUp);
  const onBlur = () => { S.space = false; el.svg.style.cursor = ''; };
  window.addEventListener('blur', onBlur);
  window.addEventListener('resize', onResize);

  el.sub.textContent = `Revision ${S.rev.rev}${S.rev.status === 'draft' ? ' (draft)' : ''}${S.ctx.subtitle ? ' \u00b7 ' + S.ctx.subtitle : ''}`;
  showSave('');
  root.classList.toggle('pe-nopanel', !S.panelOpen); el.panelbtn.setAttribute('aria-pressed', String(S.panelOpen));
  fit();
  renderTools(); panelHtml(); updateHint();
  await loadSource().catch(e => { console.warn('Plan: drawing not loaded', e); toastMsg('The drawing under this plan could not be shown.'); });
  fit(); refresh();
  if (S.doc.objs.length) { /* keep the sheet as it is */ }
  // for the tests and for support: a way to look at the editor's state
  root.__pe = { S, refresh, place: placeSymbol, onAct, onField, undo, redo, flush, finish, setTool, toMm, snap, tap: tapAction };
  return result;
}
