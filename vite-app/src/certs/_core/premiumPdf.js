// ============================================================
//  premiumPdf.js — a certificate as a PDF with real text (sharp, searchable),
//  drawn on the device with dompdf.js from the same pages the screen shows.
//  dompdf.js and the fonts are copies under src/vendor (MIT and OFL).
// ============================================================
import engineUrl from '../../vendor/dompdf/dompdf.min.js?url';
import inter400 from '../../vendor/fonts/inter-400.ttf?url';
import inter600 from '../../vendor/fonts/inter-600.ttf?url';
import inter700 from '../../vendor/fonts/inter-700.ttf?url';
import inter900 from '../../vendor/fonts/inter-900.ttf?url';
import cormorant600 from '../../vendor/fonts/cormorant-garamond-600.ttf?url';
import cormorant700 from '../../vendor/fonts/cormorant-garamond-700.ttf?url';
import { paginateWhenReady } from './paginate.js';

const FONTS = [
  ['Inter', inter400, 400], ['Inter', inter600, 600], ['Inter', inter700, 700], ['Inter', inter900, 900],
  ['Cormorant Garamond', cormorant600, 600], ['Cormorant Garamond', cormorant700, 700]
];
// characters outside what the bundled fonts can draw (accented names such as Łukasz)
// (the certificate's own ticks, crosses and warning signs do draw)
const UNDRAWABLE = /[^\s\u0020-\u007e\u00a0-\u00ff\u0131\u0152\u0153\u02c6\u02da\u02dc\u2000-\u206f\u20ac\u2122\u2212\u25b3\u26a0\u2713\u2717]/;

// Returns a PDF Blob, or null when the certificate has characters this engine cannot draw yet
export async function premiumPdf(certHtml) {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;height:1200px;border:0';
  document.body.appendChild(frame);
  try {
    await new Promise(done => { frame.onload = done; frame.srcdoc = certHtml; });
    const win = frame.contentWindow, doc = frame.contentDocument;
    await paginateWhenReady(doc);
    if (Array.from(doc.querySelectorAll('.cert-page')).some(p => UNDRAWABLE.test(p.textContent))) return null;
    _prepare(doc);
    await new Promise((done, fail) => {
      const s = doc.createElement('script');
      s.src = new URL(engineUrl, location.href).href;
      s.onload = done;
      s.onerror = () => fail(new Error('the PDF engine did not load'));
      doc.head.appendChild(s);
    });
    const fontConfig = await Promise.all(FONTS.map(async ([fontFamily, url, fontWeight]) => {
      const res = await win.fetch(new URL(url, location.href).href);
      if (!res.ok) throw new Error('a font did not load');
      return { fontFamily, fontWeight, fontStyle: 'normal', fontBytes: new win.Uint8Array(await res.arrayBuffer()) };
    }));
    const blank = { height: 0, content: '' };
    const bytes = await win.dompdf.renderToBytes(doc.body, {
      format: 'a4', pagination: true, marginPt: 0, compress: true, backgroundColor: '#ffffff',
      pageConfig: { header: blank, footer: blank }, fontConfig
    });
    return new Blob([bytes], { type: 'application/pdf' });
  } finally {
    frame.remove();
  }
}

// Phones get the share sheet (WhatsApp, email, Files); computers download the file
export async function saveOrSharePdf(blob, filename) {
  if (/android|iphone|ipad|ipod/i.test(navigator.userAgent)) {
    const file = new File([blob], filename, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: filename }); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

// Small changes to the hidden copy so the engine draws it the way the browser shows it
function _prepare(doc) {
  const css = el => doc.defaultView.getComputedStyle(el);
  // the company name and reference numbers use system fonts the engine does not have
  doc.querySelectorAll('.cert-page *').forEach(el => {
    if (/Segoe|monospace|Courier|Consolas/i.test(css(el).fontFamily)) el.style.fontFamily = 'Inter, sans-serif';
  });
  // it also ignores capitals styling, and drops spaces next to inline elements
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
    // ...and the spaces on either side of the symbols
    node.nodeValue = text.replace(/( ?)([\u25b3\u26a0\u2713\u2717])( ?)/g,
      (m, before, sign, after) => (before ? '\u00a0' : '') + sign + (after ? '\u00a0' : ''));
  });
  // one certificate page per sheet; a hair under A4 height so no blank sheets appear
  doc.body.style.cssText += ';margin:0;padding:0;width:794px';
  const pages = doc.querySelectorAll('.cert-page');
  pages.forEach((page, i) => {
    page.style.margin = '0';
    page.style.height = page.style.minHeight = '1122px';
    if (i < pages.length - 1) page.style.breakAfter = 'page';
  });
}
