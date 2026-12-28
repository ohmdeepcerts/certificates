// ============================================================
//  plan/draw-svg.js: draws a scene (scene.js) as SVG, for the editor on the screen.
//  One user unit is one millimetre of the sheet.
// ============================================================
import { esc } from './model.js';

const n = v => Math.round(v * 100) / 100;
const FONT = 'Inter, "Helvetica Neue", Arial, sans-serif';

// The inside of an <svg> for these shapes (patterns and clips first, in <defs>)
export function sceneToSvg(items, { idPrefix = 'p' } = {}) {
  const defs = [], body = [];
  const patterns = {};
  let clipN = 0;

  const attrs = (it, extra = '') => {
    let a = extra;
    if (it.oid) a += ` data-oid="${esc(it.oid)}"`;
    if (it.cls) a += ` class="pl-${it.cls}"`;
    return a;
  };
  const paint = it => {
    let a = '';
    if (it.pattern) {
      const key = it.pattern.kind + it.pattern.color;
      if (!patterns[key]) { patterns[key] = idPrefix + '-pat' + Object.keys(patterns).length; defs.push(patternDef(patterns[key], it.pattern)); }
      a += ` fill="url(#${patterns[key]})"`;
    } else a += ` fill="${it.fill || 'none'}"`;
    if (it.stroke) {
      a += ` stroke="${it.stroke}" stroke-width="${n(it.sw || 0.3)}" stroke-linejoin="${it.join || 'round'}" stroke-linecap="${it.cap || 'round'}"`;
      if (it.dash && it.dash.length) a += ` stroke-dasharray="${it.dash.map(n).join(' ')}"`;
    }
    if (it.opacity != null && it.opacity < 1) a += ` opacity="${it.opacity}"`;
    return a;
  };
  const path = (pts, close) => 'M' + pts.map(p => n(p[0]) + ' ' + n(p[1])).join('L') + (close ? 'Z' : '');

  items.forEach(it => {
    switch (it.k) {
      case 'img': {
        const href = typeof it.src === 'string' ? it.src : it.src && it.src.__url;
        if (!href) return;
        body.push(`<image${attrs(it)} href="${esc(href)}" x="0" y="0" width="${n(it.w)}" height="${n(it.h)}" preserveAspectRatio="none" transform="translate(${n(it.tx)} ${n(it.ty)}) rotate(${n(it.rot * 180 / Math.PI)}) scale(${n(it.s)})"${it.alpha != null && it.alpha < 1 ? ` opacity="${it.alpha}"` : ''}/>`);
        break;
      }
      case 'rect': body.push(`<rect${attrs(it)} x="${n(it.x)}" y="${n(it.y)}" width="${n(it.w)}" height="${n(it.h)}"${it.rr ? ` rx="${n(it.rr)}"` : ''}${paint(it)}/>`); break;
      case 'circle': body.push(`<circle${attrs(it)} cx="${n(it.x)}" cy="${n(it.y)}" r="${n(it.r)}"${paint(it)}/>`); break;
      case 'poly': body.push(`<path${attrs(it)} d="${path(it.pts, it.close)}"${paint(it)}/>`); break;
      case 'arc': {
        const x1 = it.x + Math.cos(it.a0) * it.r, y1 = it.y + Math.sin(it.a0) * it.r, x2 = it.x + Math.cos(it.a1) * it.r, y2 = it.y + Math.sin(it.a1) * it.r;
        body.push(`<path${attrs(it)} d="M${n(x1)} ${n(y1)}A${n(it.r)} ${n(it.r)} 0 ${Math.abs(it.a1 - it.a0) > Math.PI ? 1 : 0} ${it.a1 > it.a0 ? 1 : 0} ${n(x2)} ${n(y2)}" fill="none" stroke="${it.stroke}" stroke-width="${n(it.sw || 0.3)}" stroke-linecap="round"/>`);
        break;
      }
      case 'glyph':
      case 'text': {
        const anchor = it.anchor === 'l' ? 'start' : it.anchor === 'r' ? 'end' : 'middle';
        body.push(`<text${attrs(it)} x="${n(it.x)}" y="${n(it.y + it.size * 0.36)}" font-family="${FONT}" font-size="${n(it.size)}" font-weight="${it.weight || 600}" fill="${it.fill}" text-anchor="${anchor}">${esc(it.s)}</text>`);
        break;
      }
      case 'clip': {
        const id = idPrefix + '-clip' + (++clipN);
        defs.push(`<clipPath id="${id}"><path d="${path(it.pts, true)}"/></clipPath>`);
        body.push(`<g clip-path="url(#${id})">`);
        break;
      }
      case 'unclip': body.push('</g>'); break;
    }
  });
  return (defs.length ? `<defs>${defs.join('')}</defs>` : '') + body.join('');
}

// A repeating pattern (about 2.6 mm square), the same shapes the printed page uses
function patternDef(id, { kind, color }) {
  const s = 2.6;
  let inner;
  if (kind === 'diag') inner = `<path d="M-1 ${s + 1}L${s + 1} -1M-1 1L1 -1M${s - 1} ${s + 1}L${s + 1} ${s - 1}" stroke="${color}" stroke-width="0.22" fill="none"/>`;
  else if (kind === 'dots') inner = `<circle cx="${s / 2}" cy="${s / 2}" r="0.32" fill="${color}"/>`;
  else inner = `<path d="M0 ${s / 2}H${s}M${s / 2} 0V${s}" stroke="${color}" stroke-width="0.22" fill="none"/>`;
  return `<pattern id="${id}" width="${s}" height="${s}" patternUnits="userSpaceOnUse">${inner}</pattern>`;
}
