// ============================================================
//  premiumPdf.js — certificates as PDFs with real text (sharp, searchable),
//  PDF/A with a title, drawn on the device by dompdf.js (copies under src/vendor,
//  MIT and OFL). Every caller keeps its picture-of-the-page version as the
//  fallback, so a device or name this cannot handle still gets a PDF.
// ============================================================
import engineUrl from '../../vendor/dompdf/dompdf.min.js?url';
import inter400 from '../../vendor/fonts/inter-400.ttf?url';
import inter600 from '../../vendor/fonts/inter-600.ttf?url';
import inter700 from '../../vendor/fonts/inter-700.ttf?url';
import inter900 from '../../vendor/fonts/inter-900.ttf?url';
import cormorant600 from '../../vendor/fonts/cormorant-garamond-600.ttf?url';
import cormorant700 from '../../vendor/fonts/cormorant-garamond-700.ttf?url';
import { certFontCss } from '../../lib/cert-fonts.js';
import { paginateWhenReady } from './paginate.js';

const FONTS = [
  ['Inter', inter400, 400], ['Inter', inter600, 600], ['Inter', inter700, 700], ['Inter', inter900, 900],
  ['Cormorant Garamond', cormorant600, 600], ['Cormorant Garamond', cormorant700, 700]
];
// A4 in CSS pixels, a hair short so no blank sheets appear
const SIZE = { portrait: { w: 794, h: 1122 }, landscape: { w: 1122, h: 793 } };
// Characters neither the fonts (European alphabets) nor the engine's symbol pictures can draw
const UNDRAWABLE = /[^\s\u0020-\u007e\u00a0-\u0148\u014a-\u01c3\u01c5-\u024f\u02c6-\u02dd\u1e00-\u1e9b\u1efa-\u1eff\u2000-\u206f\u20a0-\u20cf\u2100-\u214f\u2190-\u21ff\u2212\u2300-\u23ff\u2460-\u27ff\u2900-\u2bff\ufe00-\ufe0f\u{1f000}-\u{1faff}]/u;

const absolute = url => new URL(url, location.href).href;
const wait = ms => new Promise(done => setTimeout(done, ms));
let _fontBytes = null;

// The PDF as a Blob, or null if it could not be made here (the caller then makes the picture version)
export async function tryPremiumPdf(source, options) {
  try {
    return await Promise.race([
      premiumPdf(source, options),
      wait(30000).then(() => { throw new Error('timed out'); })
    ]);
  } catch (e) {
    console.warn('Real-text PDF failed, making the picture version instead:', e);
    return null;
  }
}

// source: a whole certificate document (string), or a function that fills an empty one
// pages:  selector for the sheets; .cert-page documents are split into A4 pages first
// finish: last changes to the laid-out document before it is drawn
export async function premiumPdf(source, { title = '', subject = '', author = '', pages = '.cert-page', landscape = false, finish } = {}) {
  const size = landscape ? SIZE.landscape : SIZE.portrait;
  // The service worker goes to sleep after half a minute, and requests from a hidden frame do not wake it:
  // with no signal the frame's fonts and engine then fail. A request from the app's own page wakes it.
  await fetch(absolute(engineUrl)).catch(() => {});
  const frame = document.createElement('iframe');
  // wider than any page, so the app's phone-screen rules never apply to a certificate
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:1200px;height:1200px;border:0';
  document.body.appendChild(frame);
  try {
    const html = typeof source === 'string' ? source : '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>';
    await new Promise(done => { frame.onload = done; frame.srcdoc = html; });
    const win = frame.contentWindow, doc = frame.contentDocument;
    if (typeof source === 'function') await source(doc);
    await _ownFonts(doc);
    doc.body.style.width = size.w + 'px';

    const sheets = () => Array.from(doc.querySelectorAll(pages));
    if (!sheets().length) throw new Error('no pages');
    if (sheets().some(p => UNDRAWABLE.test(p.textContent))) return null;
    // before the page split, so that lines are measured in the fonts they will be drawn in
    _embeddableFonts(doc, sheets());
    if (pages === '.cert-page') await paginateWhenReady(doc);
    else await _loaded(doc);
    _embeddableFonts(doc, sheets());   // and whatever the page split added
    _browserText(doc);   // after the split, which finds text as written ("Page 2 of 5")
    if (finish) finish(doc);
    _oneSheetEach(doc, sheets(), size);
    // nothing may fall off a sheet or depend on shrinking: the picture version handles those
    const bad = sheets().findIndex(p => p.querySelector('[style*="zoom:"]') || _cutOff(p));
    if (bad >= 0) throw new Error('sheet ' + (bad + 1) + ' would be cut off');

    await new Promise((done, fail) => {
      const s = doc.createElement('script');
      s.src = absolute(engineUrl);
      s.onload = done;
      s.onerror = () => fail(new Error('the PDF engine did not load'));
      doc.head.appendChild(s);
    });
    const fontConfig = (await _loadFontBytes()).map(([fontFamily, buffer, fontWeight]) =>
      ({ fontFamily, fontWeight, fontStyle: 'normal', fontBytes: new win.Uint8Array(buffer.slice(0)) }));
    const blank = { height: 0, content: '' };
    const bytes = await win.dompdf.renderToBytes(doc.body, {
      // respectCssPage: the app's print stylesheet has its own @page size, which would override this one
      format: landscape ? [841.89, 595.28] : 'a4', respectCssPage: false, pagination: true, marginPt: 0, compress: true,
      backgroundColor: '#ffffff', pageConfig: { header: blank, footer: blank }, fontConfig,
      pdfA: '2b', lang: 'en-GB', metadata: { title, subject, author, creator: 'OHM Certificates' }
    });
    return new Blob([bytes], { type: 'application/pdf' });
  } finally {
    frame.remove();
  }
}

// Phones get the share sheet (WhatsApp, email, Files); computers download the file
export async function saveOrSharePdf(blob, filename) {
  const name = filename.replace(/[\\/:*?"<>|]+/g, '_');
  if (/android|iphone|ipad|ipod/i.test(navigator.userAgent)) {
    const file = new File([blob], name, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return 'shared'; }
      catch (e) { if (e.name === 'AbortError') return 'cancelled'; }
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return 'saved';
}

export function blobToBase64(blob) {
  return new Promise((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result).split(',')[1]);
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
  });
}

// The app's own stylesheets, for certificates that are drawn inside the app page (PAT and Gas)
export async function addAppStyles(doc) {
  const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).map(n => n.outerHTML).join('');
  doc.head.insertAdjacentHTML('beforeend', styles);
  await Promise.all(Array.from(doc.querySelectorAll('link[rel="stylesheet"]'), link =>
    Promise.race([new Promise(done => { link.onload = link.onerror = done; }), wait(4000)])));
}

// The picture version of PAT and Gas is drawn from a copy of this page that html2canvas makes in a frame
// of its own. The service worker does not serve that frame, so with no signal the copy had no stylesheet.
// Used as html2canvas's onclone, this writes the app's rules and the certificate fonts into the copy.
export async function styleTheCopy(doc) {
  await Promise.all(Array.from(doc.querySelectorAll('link[rel="stylesheet"]'), async link => {
    const response = await fetch(link.href);
    if (!response.ok) throw new Error('the stylesheet did not load');
    const style = doc.createElement('style');
    // without its @font-face rules: their file addresses would not load here
    style.textContent = (await response.text()).replace(/@font-face\s*{[^}]*}/g, '');
    link.replaceWith(style);
  }));
  const fonts = doc.createElement('style');
  fonts.textContent = certFontCss();
  doc.head.appendChild(fonts);
  void doc.body.offsetHeight;
  await Promise.all(Array.from(doc.fonts, face => face.load().catch(() => {})));
}

// Measure with exactly the fonts that are embedded, so nothing shifts between the two
async function _ownFonts(doc) {
  const css = doc.createElement('style');
  css.textContent = FONTS.map(([family, url, weight]) =>
    `@font-face{font-family:'${family}';font-weight:${weight};font-style:normal;src:url("${absolute(url)}") format("truetype")}`).join('')
    // the EL "A4 print boundary" marker: the engine would draw each whole page as a picture for it
    + '.cert-page::after{content:none!important}';
  doc.head.appendChild(css);
  await Promise.race([Promise.all(FONTS.map(([family, , weight]) => doc.fonts.load(`${weight} 16px "${family}"`))), wait(10000)]);
}

async function _loaded(doc) {
  doc.body.getBoundingClientRect();
  await Promise.race([Promise.all([doc.fonts.ready, ...Array.from(doc.images, img => img.complete ? null : new Promise(done => { img.onload = img.onerror = done; }))]), wait(5000)]);
}

async function _loadFontBytes() {
  if (!_fontBytes) {
    _fontBytes = await Promise.all(FONTS.map(async ([family, url, weight]) => {
      const res = await fetch(absolute(url));
      if (!res.ok) throw new Error('a font did not load');
      return [family, await res.arrayBuffer(), weight];
    }));
  }
  return _fontBytes;
}

// Only Inter and Cormorant Garamond are embedded. Text in other fonts moves to Inter, with the
// letter spacing closed up where Inter is wider, so lines break where they did before.
function _embeddableFonts(doc, sheets) {
  const changes = [];
  sheets.forEach(sheet => [sheet, ...sheet.querySelectorAll('*')].forEach(el => {
    const cs = doc.defaultView.getComputedStyle(el);
    const family = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();
    if (family === 'Inter' || family === 'Cormorant Garamond') return;
    const [regular, bold] = /^DM Sans$/i.test(family) ? [0.016, 0.004] : /^(Arial|Helvetica)$/i.test(family) ? [0.022, 0.011] : [0, 0];
    const tighten = (parseInt(cs.fontWeight, 10) >= 600 ? bold : regular) * parseFloat(cs.fontSize);
    changes.push([el, tighten ? ((parseFloat(cs.letterSpacing) || 0) - tighten).toFixed(2) + 'px' : null]);
  }));
  changes.forEach(([el, spacing]) => {
    el.style.fontFamily = 'Inter, sans-serif';
    if (spacing) el.style.letterSpacing = spacing;
  });
}

// The engine ignores capitals styling and drops spaces beside inline elements and symbols
function _browserText(doc) {
  const css = el => doc.defaultView.getComputedStyle(el);
  const inline = node => node && node.nodeType === 1 && /^inline/.test(css(node).display);
  const walker = doc.createTreeWalker(doc.body, 4 /* text nodes */), texts = [];
  while (walker.nextNode()) texts.push(walker.currentNode);
  texts.forEach(node => {
    const parent = node.parentElement;
    if (!parent || /^(SCRIPT|STYLE)$/.test(parent.tagName) || !node.nodeValue.trim()) return;
    let text = node.nodeValue;
    if (css(parent).textTransform === 'uppercase') text = text.toUpperCase();
    if (inline(node.previousSibling)) text = text.replace(/^\s+/, '\u00a0');
    if (inline(node.nextSibling)) text = text.replace(/\s+$/, '\u00a0');
    node.nodeValue = text.replace(/( ?)([\u2190-\u2bff\u{1f000}-\u{1faff}])( ?)/gu,
      (m, before, sign, after) => (before ? '\u00a0' : '') + sign + (after ? '\u00a0' : ''));
  });
}

// True when text or a picture runs past the right or bottom edge of its sheet
function _cutOff(sheet) {
  const box = sheet.getBoundingClientRect(), doc = sheet.ownerDocument, range = doc.createRange();
  const past = r => r.width > 0 && r.height > 0 && (r.bottom > box.bottom + 1.5 || r.right > box.right + 1.5);
  if (Array.from(sheet.querySelectorAll('img')).some(img => past(img.getBoundingClientRect()))) return true;
  const walker = doc.createTreeWalker(sheet, 4 /* text nodes */);
  while (walker.nextNode()) {
    if (!walker.currentNode.nodeValue.trim()) continue;
    range.selectNodeContents(walker.currentNode);
    if (Array.from(range.getClientRects()).some(past)) return true;
  }
  return false;
}

function _oneSheetEach(doc, sheets, size) {
  doc.documentElement.style.height = 'auto';   // the app sets 100% on the page
  doc.body.style.cssText += `;margin:0;padding:0;height:auto;background:#fff;width:${size.w}px`;
  sheets.forEach((sheet, i) => {
    Object.assign(sheet.style, { margin: '0', boxShadow: 'none', width: size.w + 'px', height: size.h + 'px', minHeight: size.h + 'px', maxHeight: size.h + 'px' });
    sheet.style.breakAfter = i < sheets.length - 1 ? 'page' : 'auto';
  });
}
