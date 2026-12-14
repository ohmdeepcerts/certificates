// ============================================================
//  cert-fonts.js — the app's fonts, for certificate pages.
//
//  A certificate is built as a whole page of its own and shown in a
//  frame. Some of those frames (blob and written ones) are not served
//  by the service worker, so with no signal they could not load the
//  app's font files. The fonts are handed to them as blob: URLs.
// ============================================================
import css from '../vendor/webfonts/webfonts.css?raw';

const found = import.meta.glob('../vendor/webfonts/*.woff2', { query: '?url', import: 'default', eager: true });
const files = Object.fromEntries(Object.entries(found).map(([path, url]) => [path.split('/').pop(), new URL(url, location.href).href]));

// the families certificates are written in
const rules = css.match(/@font-face\s*{[^}]*}/g).filter(rule => /url\(\.\/(inter|dm-sans|cormorant-garamond)-/.test(rule));
const names = rules.map(rule => rule.match(/url\(\.\/([^)]+)\)/)[1]);
const withUrls = urls => rules.map((rule, i) => rule.replace(/url\([^)]*\)/, `url("${urls[names[i]]}")`)).join('\n');

let current = withUrls(files);
let preparing = null;

// The @font-face rules to put inside a certificate page
export const certFontCss = () => current;

// Run once when the certificate code loads. Until it has finished, the rules point at the files themselves.
export function prepareCertFonts() {
  return preparing ||= Promise.all(names.map(async name => {
    const response = await fetch(files[name]);
    if (!response.ok) throw new Error(name + ': ' + response.status);
    return [name, URL.createObjectURL(await response.blob())];
  }))
    .then(blobs => { current = withUrls(Object.fromEntries(blobs)); })
    .catch(e => { preparing = null; console.warn('Certificate fonts were not prepared:', e); });
}
