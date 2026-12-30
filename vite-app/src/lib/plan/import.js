// ============================================================
//  plan/import.js: bringing a drawing in: a photo, a page of a PDF, or a blank sheet.
//
//  The picture is kept as a JPEG of at most 2400 px on its long side, so it stays small enough to keep on a phone and to upload.
//  A PDF is read with pdf.js (src/vendor/pdfjs, Apache-2.0), only when someone adds a PDF: its files are not loaded otherwise.
//  Scripts inside a PDF are never run (isEvalSupported is off). The drawing's own words are kept as small boxes so the editor
//  can hide them on request ("Hide the drawing's own words"). Two more things are read from those words, for the editor to offer:
//  the printed scale bar (a row of 0, 2, 4, 6 m) and the device labels an architect prints (SD, HD, EL, AOV, MCP).
// ============================================================
import { newDoc, fitBox, bgSize, orientFor, frameOf, esc } from './model.js';
import { addEditorCss } from './editor-css.js';
import { modalIn } from './ui.js';
import pdfLibUrl from '../../vendor/pdfjs/pdf.min.mjs?url';
import pdfWorkerUrl from '../../vendor/pdfjs/pdf.worker.min.mjs?url';

export const MAX_SIDE = 2400;
const MAX_HIDE = 3900;
const MAX_FOUND = 600;
// The words an architect prints inside a device symbol. Only these exact words are picked up.
export const FOUND_LABELS = ['SD', 'HD', 'EL', 'AOV', 'MCP'];
const r1 = v => Math.round(v * 10) / 10;

// The printed scale bar: a row of numbers on one line (0, 2, 4, 6 ...) with the same step and the same space between them, and an "m" on
// at least one. tokens: [{ v: the number, m: true when it had an "m", x, y: the middle of the word, h: its height }] in picture pixels.
// Returns { x, y, l, m }: where the row starts, and how long m metres are, in picture pixels (null when there is no such row).
export function detectBar(tokens) {
  const rows = [];
  (tokens || []).forEach(t => {
    const r = rows.find(q => Math.abs(q.y - t.y) <= Math.max(2, 0.7 * t.h));
    if (r) r.t.push(t); else rows.push({ y: t.y, t: [t] });
  });
  let best = null;
  rows.forEach(r => {
    const ts = r.t.slice().sort((a, b) => a.x - b.x);
    for (let i = 0; i + 2 < ts.length; i++) {
      const step = ts[i + 1].v - ts[i].v;
      if (!(step > 0)) continue;
      let j = i + 1;
      while (j + 1 < ts.length && Math.abs((ts[j + 1].v - ts[j].v) - step) < 1e-6) j++;
      const run = ts.slice(i, j + 1);
      if (run.length < 3 || !run.some(q => q.m)) { i = j - 1; continue; }
      const per = [];
      for (let k = 1; k < run.length; k++) per.push((run[k].x - run[k - 1].x) / step);
      const med = per.slice().sort((a, b) => a - b)[Math.floor(per.length / 2)];
      i = j - 1;
      if (!(med > 0) || per.some(q => Math.abs(q - med) > 0.12 * med)) continue;
      const m = run[run.length - 1].v - run[0].v;
      const x0 = run.reduce((s, q) => s + (q.x - (q.v - run[0].v) * med), 0) / run.length;
      const cand = { x: r1(x0), y: r1(run.reduce((s, q) => s + q.y, 0) / run.length), l: r1(med * m), m: Math.round(m * 1000) / 1000, n: run.length };
      if (!best || cand.n > best.n || (cand.n === best.n && cand.m > best.m)) best = cand;
    }
  });
  return best ? { x: best.x, y: best.y, l: best.l, m: best.m } : null;
}

const loadEl = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('That picture could not be read. Try a JPG or PNG, or a PDF.')); i.src = src; });
const toJpeg = (cv, q = 0.85) => cv.toDataURL('image/jpeg', q);
const newCanvas = (w, h) => { const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(w)); cv.height = Math.max(1, Math.round(h)); return cv; };

// A photo or a picture file as { data, mime, w, h }
export async function imageFromFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadEl(url);
    const w0 = img.naturalWidth || img.width, h0 = img.naturalHeight || img.height;
    if (!w0 || !h0) throw new Error('That picture could not be read.');
    const k = Math.min(1, MAX_SIDE / Math.max(w0, h0)), cv = newCanvas(w0 * k, h0 * k), g = cv.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, cv.width, cv.height);
    return { data: toJpeg(cv), mime: 'image/jpeg', w: cv.width, h: cv.height };
  } finally { URL.revokeObjectURL(url); }
}

// ── PDF ────────────────────────────────────────────────────────────────────
let _lib = null;
async function pdfjs() {
  if (_lib) return _lib;
  const lib = await import(/* @vite-ignore */ pdfLibUrl);
  lib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  _lib = lib;
  return lib;
}

export async function openPdf(file) {
  const lib = await pdfjs();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const task = lib.getDocument({ data: bytes, isEvalSupported: false });
  let doc;
  try { doc = await task.promise; }
  catch (e) {
    if (e && e.name === 'PasswordException') throw new Error('This PDF is locked with a password. Save a copy without the password and try again.');
    throw new Error('This PDF could not be read. Try a photo or a screenshot of it instead.');
  }
  return { doc, pages: doc.numPages, close: () => { try { task.destroy(); } catch (_) { /* done */ } } };
}

// A small picture of one page, to choose from
export async function pdfThumb(doc, n, side = 200) {
  const page = await doc.getPage(n), base = page.getViewport({ scale: 1 }), s = side / Math.max(base.width, base.height), vp = page.getViewport({ scale: s });
  const cv = newCanvas(vp.width, vp.height), g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
  await page.render({ canvasContext: g, viewport: vp, background: '#ffffff' }).promise;
  return toJpeg(cv, 0.7);
}

// One page as a picture, with the boxes where the drawing has words: { image: { data, mime, w, h }, hide: [[x, y, w, h], ...],
// found: [[label, x, y, height], ...] (the device labels), bar: { x, y, l, m } | null (the printed scale bar), ppm: picture pixels per mm of the page }
export async function pdfPage(doc, n) {
  const page = await doc.getPage(n), base = page.getViewport({ scale: 1 });
  const s = Math.min(6, MAX_SIDE / Math.max(base.width, base.height)), vp = page.getViewport({ scale: s });
  const cv = newCanvas(vp.width, vp.height), g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
  await page.render({ canvasContext: g, viewport: vp, background: '#ffffff' }).promise;
  const image = { data: toJpeg(cv), mime: 'image/jpeg', w: cv.width, h: cv.height };
  const hide = [], found = [], nums = [];
  let bar = null;
  try {
    const tc = await page.getTextContent(), m = vp.transform, W = cv.width, H = cv.height;
    for (const it of tc.items) {
      const word = it.str ? it.str.trim() : '';
      if (!word) continue;
      const [a, b, c, d, e, f] = it.transform, hu = Math.hypot(a, b) || 1, hv = Math.hypot(c, d) || 1;
      const ux = a / hu, uy = b / hu, vx = c / hv, vy = d / hv, h = it.height || hv, w = it.width || 0;
      const P0 = [e - vx * 0.2 * h - ux * 0.05 * h, f - vy * 0.2 * h - uy * 0.05 * h];
      const P1 = [P0[0] + ux * (w + 0.1 * h), P0[1] + uy * (w + 0.1 * h)];
      const P2 = [P1[0] + vx * 0.98 * h, P1[1] + vy * 0.98 * h];
      const P3 = [P0[0] + vx * 0.98 * h, P0[1] + vy * 0.98 * h];
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      [P0, P1, P2, P3].forEach(p => { const x = m[0] * p[0] + m[2] * p[1] + m[4], y = m[1] * p[0] + m[3] * p[1] + m[5]; x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x); y2 = Math.max(y2, y); });
      x1 = Math.max(0, Math.floor(x1) - 1); y1 = Math.max(0, Math.floor(y1) - 1); x2 = Math.min(W, Math.ceil(x2) + 1); y2 = Math.min(H, Math.ceil(y2) + 1);
      const bw = x2 - x1, bh = y2 - y1;
      if (!(bw > 1 && bh > 1) || bw * bh > W * H * 0.2) continue;   // nothing, or a box so big it is surely a measuring mistake
      if (hide.length < MAX_HIDE) hide.push([x1, y1, bw, bh]);
      const cx = x1 + bw / 2, cy = y1 + bh / 2;
      if (FOUND_LABELS.includes(word) && found.length < MAX_FOUND && !found.some(f => f[0] === word && Math.hypot(f[1] - cx, f[2] - cy) < 4)) found.push([word, r1(cx), r1(cy), r1(bh)]);
      const nm = /^(\d{1,3}(?:[.,]\d{1,2})?)\s*(m)?$/i.exec(word);
      if (nm && nums.length < 400) nums.push({ v: parseFloat(nm[1].replace(',', '.')), m: !!nm[2], x: cx, y: cy, h: bh });
    }
    bar = detectBar(nums);
  } catch (e) { console.warn('Plan import: the drawing\u2019s words could not be found', e); }
  return { image, hide, found, bar, ppm: Math.round(cv.width / (base.width * 25.4 / 72) * 10000) / 10000 };
}

// The sheet for what was brought in. r: { title, image, hide, name, origin, page, orient }
export function docFromImport(r) {
  const doc = newDoc(r.orient || 'landscape', r.title || '');
  if (!r.image) return doc;
  // 'new' is replaced by the picture's fingerprint when the plan is created (store.createPlan)
  doc.bg = { src: 'new', w: r.image.w, h: r.image.h, rot: 0, crop: null, hide: r.hide || [], hideOn: false, name: r.name || '', origin: r.origin || '', page: r.page || 0,
    found: r.found || [], bar: r.bar || null, ppm: r.ppm || 0 };
  const bs = bgSize(doc.bg);
  doc.orient = orientFor(bs.w, bs.h);
  doc.bgBox = fitBox(bs.w, bs.h, frameOf(doc));
  return doc;
}

const nameOf = f => String((f && f.name) || '').replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 80);

// The dialog. Resolves { title, image, hide, name, origin, page, orient } (image null for a blank sheet), or null when cancelled.
export function importDialog(parent, { suggest = '' } = {}) {
  addEditorCss();
  return modalIn(parent, (card, close) => {
    let title = suggest, pdf = null;
    const end = r => { if (pdf) pdf.close(); close(r); };
    const busy = text => { card.innerHTML = `<h2>${esc(text)}</h2><p>This takes a few seconds.</p>`; };
    const fail = msg => {
      card.innerHTML = `<h2>That did not work</h2><p>${esc(msg)}</p><div class="pe-row" style="justify-content:flex-end"><button class="pe-btn" data-x="no">Cancel</button><button class="pe-btn on" data-x="back">Back</button></div>`;
    };
    const home = () => {
      card.innerHTML = `<h2>Add a floor plan</h2>
        <div class="pe-row"><label>Name</label><input class="pe-in" data-f="title" maxlength="120" placeholder="e.g. Ground floor" value="${esc(title)}"></div>
        <p>Choose the drawing to mark up. A PDF from the architect works best. A clear photo or a screenshot works too.</p>
        <div class="pe-row"><button class="pe-btn on" data-x="file">Choose a PDF or picture</button></div>
        <div class="pe-row"><button class="pe-btn" data-x="camera">Take a photo of a plan</button></div>
        <div class="pe-row"><button class="pe-btn" data-x="blank-landscape">Blank sheet, landscape</button><button class="pe-btn" data-x="blank-portrait">Blank sheet, portrait</button></div>
        <div class="pe-row" style="justify-content:flex-end"><button class="pe-btn" data-x="no">Cancel</button></div>
        <input type="file" accept="application/pdf,image/*" data-role="file" hidden>
        <input type="file" accept="image/*" capture="environment" data-role="cam" hidden>`;
    };
    const choosePage = async () => {
      const n = Math.min(pdf.pages, 12);
      card.innerHTML = `<h2>Which page of the PDF?</h2><p>${pdf.pages} page${pdf.pages === 1 ? '' : 's'} in this file.</p><div class="pe-pal" data-role="thumbs"></div>${pdf.pages > n ? `<div class="pe-row"><label>Other page</label><input class="pe-in" type="number" min="1" max="${pdf.pages}" data-f="pageno" style="max-width:90px"><button class="pe-btn small" data-x="gopage">Use it</button></div>` : ''}<div class="pe-row" style="justify-content:flex-end"><button class="pe-btn" data-x="no">Cancel</button></div>`;
      const box = card.querySelector('[data-role="thumbs"]');
      for (let i = 1; i <= n; i++) {
        const b = document.createElement('button');
        b.className = 'pe-sym'; b.dataset.x = 'page'; b.dataset.n = i; b.innerHTML = `<span style="min-height:48px;display:flex;align-items:center">\u2026</span><span>Page ${i}</span>`;
        box.appendChild(b);
      }
      for (let i = 1; i <= n; i++) {
        if (!card.isConnected) return;
        try { const src = await pdfThumb(pdf.doc, i); const b = box.querySelector(`[data-n="${i}"]`); if (b) b.firstChild.innerHTML = `<img src="${src}" alt="Page ${i}" style="max-width:100%;max-height:70px;border:1px solid #d8c8b8">`; } catch (_) { /* a page that will not draw still can be chosen */ }
      }
    };
    const usePage = async n => {
      busy('Reading page ' + n + '\u2026');
      try {
        const { image, hide, found, bar, ppm } = await pdfPage(pdf.doc, n);
        end({ title: title.trim() || nameOf(pdf.file) || 'Plan', image, hide, found, bar, ppm, name: (pdf.file && pdf.file.name) || '', origin: 'pdf', page: n });
      } catch (e) { fail((e && e.message) || 'The page could not be read.'); }
    };
    const gotFile = async file => {
      if (!file) return;
      if (!title.trim()) title = nameOf(file);
      const isPdf = /pdf/i.test(file.type) || /\.pdf$/i.test(file.name);
      try {
        if (isPdf) {
          busy('Opening the PDF\u2026');
          pdf = await openPdf(file); pdf.file = file;
          if (pdf.pages === 1) await usePage(1); else await choosePage();
        } else {
          busy('Reading the picture\u2026');
          const image = await imageFromFile(file);
          end({ title: title.trim() || 'Plan', image, hide: [], name: file.name, origin: 'photo', page: 0 });
        }
      } catch (e) { fail((e && e.message) || 'The file could not be read.'); }
    };
    card.addEventListener('input', e => { if (e.target.dataset && e.target.dataset.f === 'title') title = e.target.value; });
    card.addEventListener('change', e => { if (e.target.matches && e.target.matches('input[type=file]')) gotFile(e.target.files && e.target.files[0]); });
    card.addEventListener('click', e => {
      const x = e.target.closest('[data-x]'); if (!x) return;
      const v = x.dataset.x;
      if (v === 'no') end(null);
      else if (v === 'back') { if (pdf) { pdf.close(); pdf = null; } home(); }
      else if (v === 'file') card.querySelector('[data-role="file"]').click();
      else if (v === 'camera') card.querySelector('[data-role="cam"]').click();
      else if (v === 'blank-landscape' || v === 'blank-portrait') end({ title: title.trim() || 'Plan', image: null, hide: [], name: '', origin: '', page: 0, orient: v === 'blank-portrait' ? 'portrait' : 'landscape' });
      else if (v === 'page') usePage(+x.dataset.n);
      else if (v === 'gopage') { const n = parseInt((card.querySelector('[data-f="pageno"]') || {}).value, 10); if (n >= 1 && n <= pdf.pages) usePage(n); }
    });
    home();
  });
}
