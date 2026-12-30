// ============================================================
//  plan/pages.js: the printed pages that carry the plans: a drawings summary, one sheet for each plan (landscape or
//  portrait A4) and the zone plan that is fixed next to the panel.
//
//  Each plan is ONE picture (the drawing under the marks, drawn by draw-canvas.js) with every word laid over it as
//  real text, so the PDF text is sharp and searchable. The pages are appended to the certificate's own document
//  AFTER its pages (as .plan-sheet, not .cert-page), so a certificate without plans prints exactly as before, and the
//  certificate's own pages are never changed by having plans.
//
//  host: { ref, date, client, address, engineer, company, logo, status, palette, system: 'fire' | 'aov' }
//  entries: [{ kind: 'sheet', att, doc, pic, rev, rows, ... } | { kind: 'zone', att, frames: [...], rows, ... }]
// ============================================================
import { MM_PX, FRAME, esc, round, scaleText, mmPerM, ALL_LAYERS, LAYERS } from './model.js';
import { textWidth } from './scene.js';
import { drawScene } from './draw-canvas.js';
import { legendItems } from './legend.js';

export const PALETTES = {
  fire: { dark: '#7a1010', mid: '#c01818', accent: '#e08830', accentText: '#e08830', paper: '#fdfaf8', pale: '#f8edcc', ink: '#1c1010', rule: '#d4c0a8', rule2: '#ede0e0', stripe: '#fdf5ec', noteBg: '#fdf5ec', noteBd: '#d4c0a8', muted: '#9a7858', soft: '#999', body: '#3a2a2a' },
};
const pal = host => Object.assign({}, PALETTES.fire, (host && host.palette) || {});

const clip = (s, n) => { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '\u2026' : s; };
const pad2 = n => String(n).padStart(2, '0');

// ── CSS (the colours are written in, so the PDF engine has nothing to look up) ──────────
export function planCss(host) {
  const p = pal(host);
  return `
@page{size:210mm 297mm;margin:0}
@page plan-l{size:297mm 210mm;margin:0}
@page plan-p{size:210mm 297mm;margin:0}
.plan-sheet{position:relative;display:block;overflow:hidden;background:${p.paper};color:${p.ink};font-family:Inter,"Helvetica Neue",Arial,sans-serif;font-size:13px;line-height:1.5;box-sizing:border-box}
.plan-sheet *{box-sizing:border-box}
.plan-land{width:1122px;height:793px;page:plan-l}
.plan-port{width:794px;height:1122px;page:plan-p}
.pl-strip{background:linear-gradient(90deg,${p.dark},${p.mid} 55%,${p.accent});height:7px}
.pl-refbar{background:linear-gradient(90deg,${p.dark},${p.mid});border-top:1px solid ${p.accent};padding:8px 28px;display:flex;justify-content:space-between;align-items:center}
.pl-date{font-size:11.5px;color:rgba(255,255,255,.75)}
.pl-ref{font-family:monospace;font-size:13px;font-weight:700;color:${p.pale};letter-spacing:.05em}
.pl-ph{position:absolute;left:0;right:0;top:41px;height:48px;border-left:5px solid ${p.mid};border-bottom:2px solid ${p.accent};padding:7px 28px 0 23px;background:${p.paper}}
.pl-eye{font-size:8.5px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:${p.soft}}
.pl-title{font-family:'Cormorant Garamond','Crimson Pro',Georgia,serif;font-size:21px;font-weight:700;color:${p.ink};line-height:1.15;font-variant-numeric:lining-nums;font-feature-settings:"lnum" 1}
.pl-pr{position:absolute;right:28px;top:20px;font-size:9.5px;color:${p.muted};font-weight:600}
.pl-frame{position:absolute;background:#fff}
.pl-fb{position:absolute;left:0;top:0;border:1px solid ${p.rule}}
.pl-legend{position:absolute;border:1px solid #e2d4d4;background:${p.paper}}
.pl-sec{font-size:9px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:${p.mid};padding:6px 10px 5px;border-bottom:2px solid ${p.accent}}
.pl-note{position:absolute;font-size:8.5px;line-height:1.45;color:#5a4a4a;border-left:3px solid ${p.accent};padding:2px 0 2px 9px}
.pl-tb{position:absolute;border:1px solid ${p.ink};display:flex;background:${p.paper}}
.pl-tbl-logo{border-right:1px solid ${p.ink};padding:10px;display:flex;flex-direction:column;align-items:center;justify-content:center}
table.pl-t{border-collapse:collapse;table-layout:fixed}
table.pl-t td{border:1px solid ${p.ink};border-top:none;border-right:none;padding:5px 9px;vertical-align:top;overflow:hidden}
table.pl-t td:first-child{border-left:none}
.pl-l{font-size:7.5px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:${p.soft};margin-bottom:2px}
.pl-v{font-size:10.5px;font-weight:700;color:${p.ink};line-height:1.3}
.pl-foot{position:absolute;left:0;right:0;bottom:0;background:${p.paper};border-top:2px solid ${p.accent};padding:11px 28px;display:flex;justify-content:flex-end;align-items:center}
.pl-fref{font-family:monospace;font-size:10px;font-weight:700;color:${p.accentText}}
.pl-cont{background:${p.paper};border-left:5px solid ${p.mid};border-bottom:2px solid ${p.accent};padding:16px 28px 14px}
.pl-ctitle{font-family:'Cormorant Garamond','Crimson Pro',Georgia,serif;font-size:22px;font-weight:700;color:${p.ink};font-variant-numeric:lining-nums;font-feature-settings:"lnum" 1}
.pl-body{padding:16px 28px}
.pl-head{font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:${p.mid};padding-bottom:6px;border-bottom:2px solid ${p.accent};margin-bottom:12px}
table.pl-list{width:100%;border-collapse:collapse;font-size:9.5px;background:${p.paper};margin-bottom:12px}
table.pl-list th{background:${p.pale};color:${p.dark};font-size:7.5px;letter-spacing:.1em;text-transform:uppercase;padding:6px 8px;text-align:left}
table.pl-list td{padding:5.5px 8px;border-bottom:1px solid ${p.rule2};vertical-align:top}
table.pl-list tr:nth-child(even) td{background:${p.stripe}}
.pl-fg{display:grid;grid-template-columns:1fr 1fr;gap:0 22px;margin-bottom:12px}
.pl-fl{font-size:9px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:${p.soft};margin-bottom:2px}
.pl-fv{font-size:13px;font-weight:600;color:${p.ink};margin-bottom:8px}
.pl-nbox{border:1px solid ${p.noteBd};border-radius:4px;padding:11px 14px;background:${p.noteBg};font-size:11px;line-height:1.55;color:${p.body}}
.pl-nlbl{font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:${p.mid};margin-bottom:7px}
.pl-pill{display:inline-block;font-size:8px;letter-spacing:.05em;padding:1px 7px;border-radius:20px;border:1px solid #166534;color:#166534;font-weight:600}
.pl-pill-n{display:inline-block;font-size:8px;letter-spacing:.05em;padding:1px 7px;border-radius:20px;border:1px solid #9ca3af;color:#6b7280;font-weight:600}
`;
}

// ── Pieces ─────────────────────────────────────────────────────────────────
function textSpan(t) {
  const px = t.size * MM_PX, wd = textWidth(t.s, t.size, t.weight) * MM_PX, cx = t.x * MM_PX, cy = t.y * MM_PX;
  const left = t.anchor === 'l' ? cx : t.anchor === 'r' ? cx - wd : cx - wd / 2, lh = round(px * 1.25, 2);
  return `<span style="position:absolute;left:${left.toFixed(2)}px;top:${(cy - lh / 2).toFixed(2)}px;font:${t.weight} ${px.toFixed(2)}px/${lh}px Inter,sans-serif;color:${t.fill};white-space:nowrap">${esc(t.s)}</span>`;
}

// The picture of a plan with its words over it. x, y: where it sits on the page, in px.
export function frameHtml(pic, x, y) {
  const w = round(pic.w * MM_PX, 2), h = round(pic.h * MM_PX, 2);
  return `<div class="pl-frame" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px"><img src="${pic.url}" style="position:absolute;left:0;top:0;width:${w}px;height:${h}px"><div class="pl-fb" style="width:${w}px;height:${h}px"></div>${pic.texts.map(textSpan).join('')}</div>`;
}

// The icons of a key as one picture (a column), made at 288 dpi
export function legendIconUrl(rows, rowMm, wMm) {
  const pxMm = 288 / 25.4, cv = document.createElement('canvas');
  cv.width = Math.round(wMm * pxMm); cv.height = Math.round(rows.length * rowMm * pxMm);
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
  drawScene(ctx, legendItems(rows, rowMm, wMm, Math.min(1.85, rowMm * 0.42)), pxMm);
  return cv.toDataURL('image/png');
}

// Words that fit a space: all of them on one line when they can, else the start of them, ending in an ellipsis. lines: how many lines may be used
function fitLines(text, widthPx, fontPx, lines, weight = 400) {
  text = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  const w = t => textWidth(t, fontPx / MM_PX, weight) * MM_PX;
  if (w(text) <= widthPx) return [text];
  const out = [];
  let rest = text;
  for (let n = 1; n <= lines && rest; n++) {
    if (w(rest) <= widthPx) { out.push(rest); rest = ''; break; }
    const last = n === lines;
    const fits = k => w(last ? rest.slice(0, k).trimEnd() + '\u2026' : rest.slice(0, k)) <= widthPx;
    let lo = 1, hi = rest.length;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (fits(mid)) lo = mid; else hi = mid - 1; }
    let k = lo;
    if (last) { out.push(rest.slice(0, k).trimEnd() + '\u2026'); rest = ''; }
    else { const sp = rest.lastIndexOf(' ', k); if (sp > k * 0.5) k = sp; out.push(rest.slice(0, k).trimEnd()); rest = rest.slice(k).trimStart(); }
  }
  return out;
}

// One row's words: the usual size on one line when they fit, else a little smaller on as many lines as the row holds (the last one ends in an ellipsis)
function rowWords(text, widthPx, font, rowH) {
  const clean = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  const one = fitLines(clean, widthPx, font, 1);
  if (one.length === 1 && one[0] === clean) return { font, lines: one };
  const small = Math.max(7, font - 1.5), n = Math.max(1, Math.min(3, Math.floor((rowH + 0.6) / (small * 1.15))));
  return { font: small, lines: fitLines(clean, widthPx, small, n) };
}

// The key: rows of [icon | words] in one or more columns. plain: no frame and no heading.
function legendHtml(rows, x, y, w, { title = 'Legend', rowH = 21, cols = 1, plain = false, font = plain ? 10 : 9 } = {}) {
  const perCol = Math.ceil(rows.length / cols), colW = Math.floor(w / cols), top = plain ? 0 : 30;
  const dense = cols > 2 || font < 8.5, iconW = dense ? 30 : 44, gap = dense ? 6 : 10, pad = plain ? 0 : 8;
  let inner = '';
  for (let c = 0; c < cols; c++) {
    const part = rows.slice(c * perCol, (c + 1) * perCol);
    if (!part.length) continue;
    const ox = c * colW + pad, tx = ox + iconW + gap, tw = colW - pad - iconW - gap - 4;
    inner += `<img src="${legendIconUrl(part, rowH / MM_PX, iconW / MM_PX)}" style="position:absolute;left:${ox}px;top:${top}px;width:${iconW}px;height:${part.length * rowH}px">`;
    inner += part.map((r, i) => {
      const t = rowWords(r.text, tw, font, rowH);
      return `<div style="position:absolute;left:${tx}px;width:${tw}px;top:${top + i * rowH}px;height:${rowH}px;display:flex;flex-direction:column;justify-content:center;font-size:${t.font}px;line-height:1.15;color:#1c1010;overflow:hidden">${t.lines.map(l => `<div style="white-space:nowrap">${esc(l)}</div>`).join('')}</div>`;
    }).join('');
  }
  const h = perCol * rowH + top;
  return plain
    ? `<div style="position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px">${inner}</div>`
    : `<div class="pl-legend" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px"><div class="pl-sec" style="margin:0">${esc(title)}</div>${inner}</div>`;
}

// How tall the note under a key is (8.5 px words, 3 px bar and 9 px gap on the left)
const noteHeight = (text, wPx) => Math.round(Math.max(1, Math.ceil(textWidth(text, 8.5 / MM_PX, 400) * MM_PX / (wPx - 18))) * 12.3 + 4);
// [columns, row height, font size] to try, in this order: the first one that holds every row is used
const LEG_TRY = {
  land: [[1, 21, 9], [1, 19, 9], [1, 17, 8.5], [1, 15, 8], [1, 13, 7.5], [2, 17, 7.5], [2, 15, 7], [2, 13, 7]],
  port: [[1, 17, 8.5], [2, 17, 8.5], [3, 17, 8.5], [3, 15, 8], [4, 15, 8], [4, 13, 7.5], [5, 13, 7.5], [6, 13, 7]],
};
// The key and the note under it, in the room a sheet leaves between px `top` and px `bottom`: the roomiest layout that holds every row. If even the
// tightest cannot, the last rows are left out and the key says how many.
function legendLayout(kind, rows, top, bottom, w, note) {
  const noteH = noteHeight(note, w), room = bottom - top - 30 - 8 - noteH, tries = LEG_TRY[kind];
  for (const [cols, rowH, font] of tries) if (cols * Math.floor(room / rowH) >= rows.length) return { rows, cols, rowH, font, noteH };
  const [cols, rowH, font] = tries[tries.length - 1], cap = Math.max(2, cols * Math.floor(room / rowH));
  return { rows: rows.slice(0, cap - 1).concat([{ icon: { t: 'more' }, text: '\u2026and ' + (rows.length - cap + 1) + ' more' }]), cols, rowH, font, noteH };
}

function titleBlock(host, x, y, w, h, rows, logoW) {
  const p = pal(host), colW = (w - logoW - 2) / 5;
  const val = (v, sp) => fitLines(v, colW * sp - 19, 10.5, 2, 700).map(l => `<div style="white-space:nowrap">${esc(l)}</div>`).join('');
  const row = r => `<tr>${r.map(([l, v, sp = 1]) => `<td colspan="${sp}"><div class="pl-l">${esc(l)}</div><div class="pl-v">${val(v, sp)}</div></td>`).join('')}</tr>`;
  const initials = ((host.company || '').match(/\b\w/g) || []).slice(0, 3).join('').toUpperCase();
  const logo = host.logo
    ? `<img src="${host.logo}" style="height:56px;max-width:${logoW - 24}px;object-fit:contain">`
    : `<div style="width:60px;height:60px;border:1px solid ${p.accent};border-radius:4px;background:linear-gradient(135deg,${p.mid},${p.dark});color:rgba(255,255,255,.9);font-size:16px;font-weight:700;display:flex;align-items:center;justify-content:center;letter-spacing:.05em">${esc(initials)}</div>`;
  return `<div class="pl-tb" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px">
    <div class="pl-tbl-logo" style="width:${logoW}px;gap:7px">${logo}<div style="font-size:8px;font-weight:700;letter-spacing:.06em;text-align:center;color:${p.dark}">${esc(clip(host.company, 40).toUpperCase())}</div></div>
    <table class="pl-t" style="width:${w - logoW - 2}px;height:100%"><tbody>${rows.map(row).join('')}</tbody></table></div>`;
}

function refBar(host) {
  return `<div class="pl-strip"></div><div class="pl-refbar"><div class="pl-date">Date of Issue: ${esc(host.date)}</div><div class="pl-ref">Cert Ref No. ${esc(host.ref)}</div></div>`;
}
const footer = (host, text) => `<div class="pl-foot"><div class="pl-fref">${esc(host.ref)} &nbsp;&middot;&nbsp; ${esc(text)}</div></div>`;

const COVERAGE_NOTE = 'Circles show typical maximum coverage, for information. The designer must confirm them against the design standard. They are not a design check.';

// What the layers of a sheet are called in plain words
export function layerWords(layers) {
  const on = new Set(layers || []);
  const names = [];
  if (on.has('fire')) names.push('fire alarm');
  if (on.has('aov')) names.push('AOV smoke control');
  if (on.has('emerg')) names.push('emergency lighting');
  return names.length ? names.join(' and ') : 'plan';
}
export const layersObj = list => { const o = { fire: false, aov: false, emerg: false, wiring: false, notes: false }; (list || []).forEach(k => { if (k in o) o[k] = true; }); return o; };

// ── One plan sheet, landscape or portrait ──────────────────────────────────────
export function sheetPage(host, e, n, total) {
  const land = e.doc.orient !== 'portrait', F = FRAME[land ? 'landscape' : 'portrait'];
  const title = (e.doc.title ? e.doc.title + ' \u2014 ' : '') + layerWords(e.att.layers) + ', ' + String(host.status || 'as installed').toLowerCase();
  const scale = scaleText(e.doc);
  const note = e.att.cov && e.rows.some(r => r.icon.t === 'cov')
    ? COVERAGE_NOTE + (e.doc.objs.some(o => o.t === 'outline') ? ' They are cut off at the building outline.' : '')
    : 'Cable routes are indicative. Devices are numbered to match the device list in this certificate.';
  const rev = 'R' + (e.rev || 1);
  const dwg = e.att.dwg || ('D' + e.sheetNo);
  const base = e.doc.bg && e.doc.bg.name ? e.doc.bg.name + (e.doc.bg.origin === 'pdf' ? ' (imported PDF)' : e.doc.bg.origin === 'photo' ? ' (photo)' : '') : 'Drawn in the app (no base drawing)';
  // the title is in a narrow serif face; its width is measured in the page's own face and scaled, so it is cut a little early rather than run into the scale words
  const prText = scale + ' \u00b7 Revision ' + rev + ' \u00b7 ' + (host.date || ''), prW = textWidth(prText, 9.5 / MM_PX, 600) * MM_PX;
  const titleRoom = ((land ? 1122 : 794) - 56 - prW - 18) / 0.8;
  let inner = `<div class="pl-ph"><div><div class="pl-eye">Sheet ${e.sheetNo} of ${e.sheetTotal} \u00b7 ${esc(layerWords(e.att.layers))} layer</div><div class="pl-title">${esc(fitLines(title, titleRoom, 21, 1, 700)[0])}</div></div><div class="pl-pr">${esc(prText)}</div></div>`;
  inner += frameHtml(e.pic, 28, 98);
  if (land) {
    const L = legendLayout('land', e.rows, 98, 554, 288, note);   // the title block starts at 562
    inner += legendHtml(L.rows, 806, 98, 288, { rowH: L.rowH, cols: L.cols, font: L.font });
    inner += `<div class="pl-note" style="left:806px;top:${98 + Math.ceil(L.rows.length / L.cols) * L.rowH + 30 + 8}px;width:288px">${esc(note)}</div>`;
    inner += titleBlock(host, 28, 562, 1066, 180, tbRows(host, e, title, dwg, rev, scale, base), 132);
  } else {
    const top = 98 + Math.ceil(F.h * MM_PX) + 12, L = legendLayout('port', e.rows, top, 884, 738, note);   // the title block starts at 892
    inner += legendHtml(L.rows, 28, top, 738, { rowH: L.rowH, cols: L.cols, font: L.font });
    inner += `<div class="pl-note" style="left:28px;top:${top + Math.ceil(L.rows.length / L.cols) * L.rowH + 30 + 8}px;width:738px">${esc(note)}</div>`;
    inner += titleBlock(host, 28, 892, 738, 180, tbRows(host, e, title, dwg, rev, scale, base), 100);
  }
  return `<div class="plan-sheet ${land ? 'plan-land' : 'plan-port'}" data-orient="${land ? 'l' : 'p'}">${refBar(host)}${inner}${footer(host, 'Drawing ' + n + ' of ' + total)}</div>`;
}

function tbRows(host, e, title, dwg, rev, scale, base) {
  const addr = clip(host.address, 100);
  return [
    [['Project', addr, 2], ['Client', clip(host.client, 40)], ['Certificate', host.ref], ['Status', host.status || 'As installed']],
    [['Drawing', clip(title, 100), 2], ['Drawing no.', host.ref + '-' + dwg], ['Scale', scale.replace('Scale ', '')], ['Revision', rev]],
    [['Drawn by', clip([host.engineer, host.company].filter(Boolean).join(', '), 70)], ['Base drawing', clip(base, 90), 2], ['Date', host.date], ['Sheet', e.sheetNo + ' of ' + e.sheetTotal]],
  ];
}

// ── The summary pages: which drawings are attached and where they came from ─────────────
// Up to SUM_FIRST drawings the table, the checks and the notes share one page. With more, the table has its own page (SUM_MORE rows each) and the
// checks and notes follow on a last page, so that nothing is ever cut off the foot of a page.
const SUM_FIRST = 12, SUM_MORE = 34;
export const summaryPageCount = nRows => nRows <= SUM_FIRST ? 1 : Math.ceil(nRows / SUM_MORE) + 1;
const SUM_COLS = [['Sheet', 42], ['Drawing', 326], ['Shows', 198], ['Scale', 72], ['Rev.', 40], ['Page', 60]];

export function summaryPages(host, sheets, zones, checks, total) {
  const rows = [];
  sheets.forEach(e => rows.push([e.att.dwg || ('D' + e.sheetNo), (e.doc.title || 'Plan') + ' \u2014 ' + layerWords(e.att.layers) + ', ' + String(host.status || 'as installed').toLowerCase(), e.shows, scaleText(e.doc).replace('Scale ', ''), 'R' + (e.rev || 1), e.pageNo]));
  zones.forEach(z => rows.push([z.att.dwg || 'Z', 'Zone plan \u2014 for the control panel', z.shows, 'to fit', 'R' + (z.rev || 1), z.pageNo]));
  const from = sheets.concat(zones.map(z => ({ doc: z.frames[0] && z.frames[0].doc }))).map(e => e.doc).filter(Boolean);
  const bases = [...new Set(from.map(d => d.bg && d.bg.name ? d.bg.name + (d.bg.origin === 'pdf' ? ' (imported PDF)' : d.bg.origin === 'photo' ? ' (photo)' : '') : '').filter(Boolean))];
  const scaled = [...new Set(from.map(d => d.scale ? (d.scale.how === 'line' ? (d.scale.line.w ? 'Taken from the known length of a wall: ' + d.scale.line.m + ' m' : d.scale.line.bar ? 'Taken from the printed scale bar on the drawing: ' + d.scale.line.m + ' m' : 'Taken from a known length of ' + d.scale.line.m + ' m drawn over the plan') : 'Chosen as 1:' + Math.round(1000 / d.scale.mmPerM)) : 'Not set').filter(Boolean))];
  const anyCov = sheets.some(e => e.att.cov && e.rows.some(r => r.icon.t === 'cov'));
  // up to six drawings: a drawing's words may take two lines; more than that and each row is one line, so the table stays short
  const nLines = rows.length <= 6 ? 2 : 1;
  const cell = (t, w) => `<td>${fitLines(t, w - 18, 9.5, nLines).map(l => `<div style="white-space:nowrap;overflow:hidden">${esc(l)}</div>`).join('')}</td>`;
  const tr = r => `<tr>${SUM_COLS.map(([, w], i) => i === 0 ? `<td><b>${esc(r[0])}</b></td>` : cell(String(r[i]), w)).join('')}</tr>`;
  const table = list => `<table class="pl-list" style="table-layout:fixed"><thead><tr>${SUM_COLS.map(([h, w]) => `<th style="width:${w}px">${h}</th>`).join('')}</tr></thead><tbody>${list.map(tr).join('')}</tbody></table>`;
  const chk = c => `<tr><td>${esc(c[0])}</td><td style="text-align:right;width:210px"><span class="${c[1] ? 'pl-pill' : 'pl-pill-n'}">${c[1] ? 'Yes' : 'No'}</span> &nbsp;${esc(c[2])}</td></tr>`;
  const val = t => fitLines(t, 356, 13, 2, 600).map(l => `<div style="white-space:nowrap;overflow:hidden">${esc(l)}</div>`).join('');
  const plansIn = sheets.map(e => (e.doc.title || 'Plan') + ' R' + (e.rev || 1)).concat(zones.map(z => 'Zone plan R' + (z.rev || 1))).join(', ');
  const sections = `<div class="pl-head" style="margin-top:14px">Drawing Checks</div>
      <table class="pl-list"><tbody>${checks.map(chk).join('')}</tbody></table>
      <div class="pl-head" style="margin-top:14px">Where These Plans Came From</div>
      <div class="pl-fg">
        <div><div class="pl-fl">Base drawing</div><div class="pl-fv">${val(bases.length ? bases.join('; ') : 'Drawn in the app, no base drawing')}</div></div>
        <div><div class="pl-fl">Scale</div><div class="pl-fv">${val(scaled.join('; '))}</div></div>
        <div><div class="pl-fl">Plans in the app</div><div class="pl-fv">${val(plansIn)}</div></div>
        <div><div class="pl-fl">Frozen on</div><div class="pl-fv">${esc(host.date)} \u2014 a later change makes a new revision</div></div>
      </div>
      <div class="pl-nbox"><div class="pl-nlbl">About the drawings</div>Symbols are simple shapes drawn for these plans; every sheet carries its own legend.${anyCov ? ' Coverage circles, where shown, show typical maximum coverage for information. The designer must confirm them against the design standard; they are not a design check.' : ''} Cable routes are indicative.</div>`;
  const head = '<div class="pl-head">Drawings Attached to This Certificate</div>';
  const page = (inner, n, cont) => `<div class="plan-sheet plan-port" data-orient="p">
    <div class="pl-cont"><div class="pl-ctitle">Drawings &amp; Plans${cont ? ' (continued)' : ''}</div></div>
    <div class="pl-body">${inner}</div>
    ${footer(host, 'Drawing ' + n + ' of ' + total)}</div>`;
  if (rows.length <= SUM_FIRST) return page(head + table(rows) + sections, 1, false);
  const parts = [];
  for (let i = 0; i < rows.length; i += SUM_MORE) parts.push(rows.slice(i, i + SUM_MORE));
  return parts.map((list, i) => page(head + table(list), i + 1, i > 0)).join('') + page(sections, parts.length + 1, true);
}

// ── The zone plan, A4 portrait: turned so the panel is on the top wall, as you see it standing in front of it ──
// The list of zones runs in columns of four rows (up to four columns, then longer columns; the frames above give up the room), so that it and its note stay above the footer
export const zoneCols = n => Math.min(4, Math.max(1, Math.ceil(n / 4)));
export function zonePage(host, z, n, total, standalone = false) {
  const p = pal(host), fr = z.frames, count = fr.length;
  const top = 128, gap = 26, avail = 800 - (count - 1) * gap;   // frames fill px 128 to 928
  let html = `<div class="plan-sheet plan-port" data-orient="p"><div class="pl-strip"></div>
    <div style="position:absolute;left:0;right:0;top:7px;height:92px;background:linear-gradient(90deg,${p.dark},${p.mid} 70%,${p.accent});border-bottom:2px solid ${p.accent};padding:12px 28px;color:#fff">
      <div style="font-size:9px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:${p.pale}">${esc(fitLines(String(host.address || '').toUpperCase(), 730, 12, 1, 700)[0])}</div>
      <div style="font-family:'Cormorant Garamond',Georgia,serif;font-size:36px;font-weight:700;line-height:1.1;margin-top:3px;color:#fff">${esc(host.system === 'aov' ? 'Smoke Control Zone Plan' : 'Fire Alarm Zone Plan')}</div>
      <div style="font-size:10px;margin-top:3px;color:${p.pale}">${z.panelText ? esc(clip(z.panelText, 80)) + ' \u00b7 Plan turned so the panel is on the top wall, as you see it standing in front of it' : 'The control panel is not marked on this plan, so the plan is shown as drawn'}</div></div>`;
  let y = top;
  fr.forEach(f => {
    const h = Math.round(f.pic.h * MM_PX) + 2, label = 26;
    html += `<div class="pl-sec" style="position:absolute;left:28px;right:28px;top:${y}px;margin:0;font-size:10px;line-height:14px;padding:0 0 3px 0">${esc(clip(f.title, 60))}</div>`;
    html += frameHtml(f.pic, 28, y + 20);
    y += h + label + gap - 6;
  });
  const rows = z.rows, cols = zoneCols(rows.length), perCol = Math.ceil(rows.length / cols);
  const zy = Math.max(y, Math.min(940, 1039 - perCol * 20));
  html += `<div class="pl-sec" style="position:absolute;left:28px;right:28px;top:${zy - 22}px;margin:0;font-size:10px;padding-left:0">Zones</div>`;
  html += legendHtml(rows, 28, zy + 8, 738, { rowH: 20, cols, plain: true });
  html += `<div class="pl-note" style="left:28px;right:28px;top:${zy + 12 + perCol * 20}px">Zone boundaries are the dashed lines. Each zone also has its own pattern, so the plan still reads in black and white. ${esc(z.scaleNote || '')}</div>`;
  html += `<div class="pl-foot"><div class="pl-fref">${esc(host.ref)} \u00b7 Rev ${z.rev || 1} \u00b7 ${esc(host.date)} \u00b7 ${standalone ? 'Keep next to the control panel' : 'Drawing ' + n + ' of ' + total}</div></div></div>`;
  return html;
}

// Several sheets in one go
export function planPagesHtml(host, entries, checks) {
  const sheets = entries.filter(e => e.kind === 'sheet'), zones = entries.filter(e => e.kind === 'zone');
  const sp = summaryPageCount(sheets.length + zones.length), total = sp + sheets.length + zones.length;
  sheets.forEach((e, i) => { e.sheetNo = i + 1; e.sheetTotal = sheets.length; e.pageNo = sp + 1 + i; });
  zones.forEach((z, i) => { z.pageNo = sp + 1 + sheets.length + i; });
  // on a screen the landscape sheets are made to fit the width of a certificate page (the PDF and the printer keep them full size)
  let out = `<style id="plan-css">${planCss(host)}</style>` + (host.screen ? '<style id="plan-screen-css">@media screen{.plan-land{zoom:.7077}.plan-sheet{margin:0 auto 14px auto}}</style>' : '') + summaryPages(host, sheets, zones, checks, total);
  sheets.forEach((e, i) => { out += sheetPage(host, e, sp + 1 + i, total); });
  zones.forEach((z, i) => { out += zonePage(host, z, sp + 1 + sheets.length + i, total); });
  return out;
}

// A stand-alone zone plan (one page)
export function zoneOnlyHtml(host, z) {
  return `<style id="plan-css">${planCss(host)}</style>` + zonePage(host, z, 1, 1, true);
}
