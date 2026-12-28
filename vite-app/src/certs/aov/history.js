// ============================================================
//  aov/history.js: opening, printing, saving as PDF, listing, editing and deleting AOV certificates.
//  (The questions and saving are in wizard.js.) Everything exported here is also reachable from the page's buttons:
//  wizard.js re-exports it, and main.js puts every export of wizard.js on window.
// ============================================================
import { state, isAdmin } from '../../lib/state.js';
import { toast, showOverlay, hideOverlay, _deleteCert, esc, _addrColor, _addrInitials, _ibtn } from '../../lib/utils.js';
import { aovCompany } from '../../lib/aov-settings.js';
import { navigate } from '../../nav/navigation.js';
import { paginateWhenReady } from '../_core/paginate.js';
import { fitBadgesForPdf } from '../_core/badges.js';
import { tryPremiumPdf, saveOrSharePdf, blobToBase64 } from '../_core/premiumPdf.js';
import { askTemplateChoice } from '../_core/templateChoice.js';
import { PAGE_SIZE, hlText, sortByWordStart, paginationHtml } from '../../lib/search.js';
import { loadList } from '../../lib/saved-copy.js';
import { AOV_TYPES, isGoodOutcome, isFailOutcome } from './data.js';
import { aovBuildCertHTML } from './pdf.js';
import { planPrep } from '../../lib/plan-bridge.js';
import { C } from './palette.js';
import { W, setW, initAov, normaliseW, STEPS, NEWEST_LAYOUT, hasNewerLayout } from './model.js';

let _aovAllCerts = [];
let _aovPage = 1, _aovFiltered = [], _aovCurrentQ = '';
let _aovLoad = 0;
let _aovTouched = false;   // search, filter or page changed since the list was drawn

const _fileName = rec => 'AOV_' + String(rec.ref || 'certificate').replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '') + '.pdf';
const _title = rec => ((AOV_TYPES[rec.certType] || {}).title || 'Smoke Ventilation (AOV) Certificate') + ' ' + (rec.ref || '');

// ── Open, print, close ────────────────────────────────────────────────────────
export async function aovOpenCert(rec) {
  const withPlans = await planPrep(rec, 'aov', true);
  const certHtml = aovBuildCertHTML(rec, { plans: withPlans, screen: true });
  const url = URL.createObjectURL(new Blob([certHtml], { type: 'text/html' }));
  window._aovCertRec = rec;
  const btn = (bg, onclick, icon, label) => '<button onclick="' + onclick + '" style="background:' + bg + ';color:#fff;border:none;padding:8px 12px;border-radius:4px;font-size:12px;font-weight:600;cursor:pointer;min-height:36px"><i class="fa-solid ' + icon + '"></i>' + (label ? ' ' + label : '') + '</button>';
  const modal = '<div id="aov-cert-modal" style="position:fixed;inset:0;z-index:9000;display:flex;flex-direction:column">'
    + '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:10px 14px;background:' + C.dark + ';flex-shrink:0;gap:8px">'
    + '<span style="color:#fff;font-size:13px;font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1" id="aov-cert-modal-title">' + esc((AOV_TYPES[rec.certType] || {}).title || 'AOV Certificate') + ' — ' + esc(rec.ref || 'PREVIEW') + '</span>'
    + '<div style="display:flex;gap:6px;flex-wrap:wrap;flex-shrink:0">'
    + btn(C.mid, 'aovPrintCert()', 'fa-print', 'Print')
    + btn('#1d4ed8', 'aovDownloadPDF(window._aovCertRec)', 'fa-file-pdf', 'Save as PDF')
    + btn('#15803d', 'aovCertEmailBtn()', 'fa-envelope', 'Email')
    + btn('#44403c', 'aovCloseCert()', 'fa-xmark', '')
    + '</div></div>'
    + '<iframe id="aov-cert-iframe" style="flex:1;border:none;width:100%;background:#e8e4dc;-webkit-overflow-scrolling:touch" src="' + url + '"></iframe>'
    + '</div>';
  document.getElementById('aov-cert-modal')?.remove();
  document.body.insertAdjacentHTML('beforeend', modal);
  const frame = document.getElementById('aov-cert-iframe');
  frame.onload = function () { paginateWhenReady(frame.contentDocument); };
}

export function aovPrintCert() {
  const iframe = document.getElementById('aov-cert-iframe');
  if (iframe) iframe.contentWindow.print();
}

export function aovCertEmailBtn() {
  if (window._aovCertRec) {
    import('./email.js').then(m => m.aovEmailCert(window._aovCertRec)).catch(() => toast('Could not open email — refresh the app and try again', 'error'));
  }
}

export function aovCloseCert() {
  document.getElementById('aov-cert-modal')?.remove();
  window._aovCertRec = null;
}

// ── PDF ───────────────────────────────────────────────────────────────────────
// The only AOV PDF builder: Save as PDF and email must both use it so clients get what is on screen
export async function _aovGeneratePDF(rec, asBase64) {
  const withPlans = await planPrep(rec, 'aov', false);
  const certHtml = aovBuildCertHTML(rec, { plans: withPlans });
  // real text; the picture version below is the fallback
  const pdfBlob = await tryPremiumPdf(certHtml, {
    title: _title(rec),
    subject: [rec.premAddr1 || rec.premisesName, rec.premAddr2, rec.premPostcode].filter(Boolean).join(', '),
    author: aovCompany().name || ''
  });
  if (pdfBlob) {
    if (asBase64) return blobToBase64(pdfBlob);
    await saveOrSharePdf(pdfBlob, _fileName(rec));
    return;
  }
  if (typeof window.jspdf === 'undefined' && typeof jsPDF === 'undefined') {
    throw new Error('jsPDF not loaded');
  }
  // html2canvas draws text with the main document's fonts, so they have to be loaded here as well as in
  // the frame. The app's own stylesheet declares them.
  try {
    await Promise.all([
      document.fonts.load('700 1em "Cormorant Garamond"'),
      document.fonts.load('600 1em "Cormorant Garamond"'),
      document.fonts.load('400 1em "Inter"'),
      document.fonts.load('700 1em "Inter"'),
    ]);
    await document.fonts.ready;
  } catch (e) {}

  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:absolute;left:-9999px;top:0;width:794px;height:6000px;border:none;';
  document.body.appendChild(iframe);
  await new Promise(function (resolve) {
    iframe.addEventListener('load', resolve, { once: true });
    iframe.srcdoc = certHtml;
  });
  await new Promise(function (res) { setTimeout(res, 400); });
  try {
    if (iframe.contentWindow && iframe.contentWindow.document.fonts) {
      await iframe.contentWindow.document.fonts.ready;
    }
  } catch (e) {}
  try {
    const iDoc = iframe.contentDocument || iframe.contentWindow.document;
    fitBadgesForPdf(iDoc);
    const JsPDF = window.jspdf ? window.jspdf.jsPDF : jsPDF;
    const pdf = new JsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    await paginateWhenReady(iDoc);   // after the display fixes above, so the measured heights are the ones captured
    const pages = iDoc.querySelectorAll('.cert-page');
    iframe.style.height = (pages.length * 1160) + 'px';
    if (!pages.length) { document.body.removeChild(iframe); throw new Error('No certificate pages found'); }
    for (let i = 0; i < pages.length; i++) {
      if (i > 0) pdf.addPage();
      const canvas = await html2canvas(pages[i], {
        scale: 2, useCORS: true, allowTaint: true, backgroundColor: '#ffffff',
        logging: false, windowWidth: 794, scrollX: 0, scrollY: 0
      });
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, 210, 297);
    }
    // floor plan sheets, each on its own A4 page (landscape or portrait)
    const planEls = iDoc.querySelectorAll('.plan-sheet');
    for (let k = 0; k < planEls.length; k++) {
      const land = planEls[k].getAttribute('data-orient') === 'l';
      pdf.addPage('a4', land ? 'landscape' : 'portrait');
      const pc = await html2canvas(planEls[k], {
        scale: 2, useCORS: true, allowTaint: true, backgroundColor: '#ffffff',
        logging: false, windowWidth: land ? 1122 : 794, scrollX: 0, scrollY: 0
      });
      pdf.addImage(pc.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, land ? 297 : 210, land ? 210 : 297);
    }
    document.body.removeChild(iframe);
    if (asBase64) return pdf.output('datauristring').split(',')[1];
    pdf.save(_fileName(rec));
  } catch (e) {
    try { document.body.removeChild(iframe); } catch (ee) {}
    throw e;
  }
}

export async function aovDownloadPDF(rec) {
  const r = rec || window._aovCertRec;
  if (!r) return;
  showOverlay('Generating PDF…');
  try {
    await _aovGeneratePDF(r, false);
  } catch (e) {
    toast('PDF error: ' + e.message, 'error');
  }
  hideOverlay();
}

// ── History preview panel ─────────────────────────────────────────────────────
function _applyIfrScale(scale) {
  const ifr = document.getElementById('aov-hist-iframe');
  if (!ifr) return;
  const certW = 794;
  const s = Math.max(0.2, Math.min(2.0, scale));
  if (s >= 0.99) {
    ifr.style.cssText = 'border:0;width:100%;height:calc(100vh - 140px);min-height:500px;display:block';
  } else {
    const desiredH = Math.max(400, window.innerHeight - 140);
    const cssH = Math.round(desiredH / s);
    ifr.style.width = certW + 'px';
    ifr.style.height = cssH + 'px';
    ifr.style.transformOrigin = '0 0';
    ifr.style.transform = 'scale(' + s + ')';
    ifr.style.marginRight = '-' + Math.round(certW * (1 - s)) + 'px';
    ifr.style.marginBottom = '-' + (cssH - desiredH) + 'px';
  }
  window._aovScale = s;
  const pct = document.getElementById('aov-hist-zoom-pct');
  if (pct) pct.textContent = Math.round(s * 100) + '%';
}

export function aovZoomIn() { _applyIfrScale((window._aovScale || 0.7) + 0.05); }
export function aovZoomOut() { _applyIfrScale((window._aovScale || 0.7) - 0.05); }

export async function aovShowPreview(idx) {
  const r = _aovFiltered[idx]; if (!r) return;
  const certData = r.data || r;
  window._aovCertRec = certData;
  window._aovHistRec = r;
  const empty = document.getElementById('aov-hist-empty');
  const active = document.getElementById('aov-hist-active');
  const toolbar = document.getElementById('aov-hist-toolbar');
  const ifr = document.getElementById('aov-hist-iframe');
  if (!ifr) { aovOpenCert(certData); return; }
  if (empty) empty.style.display = 'none';
  if (active) active.style.display = 'block';
  const addr = certData.premAddr1 || certData.premisesName || r.premises_address || '';
  toolbar.innerHTML = '<span style="flex:1;font-size:12px;font-weight:600;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'
    + esc(r.ref_number || certData.ref || '—') + (addr ? ' &mdash; ' + esc(addr) : '') + '</span>'
    + _ibtn('Save as PDF', 'fa-file-pdf', 'aovDownloadPDF(window._aovCertRec)')
    + _ibtn('Email', 'fa-envelope', 'aovCertEmailBtn()')
    + (isAdmin() ? _ibtn('Edit', 'fa-pen', 'aovEditCert(window._aovHistRec)') : '')
    + _ibtn('Delete', 'fa-trash', "aovDeleteCert('" + r.id + "')", true);
  const withPlans = await planPrep(certData, 'aov', true);
  const html = aovBuildCertHTML(certData, { plans: withPlans, screen: true });
  const blob = new Blob([html], { type: 'text/html' });
  if (ifr._blobUrl) URL.revokeObjectURL(ifr._blobUrl);
  const blobUrl = URL.createObjectURL(blob);
  ifr._blobUrl = blobUrl;
  ifr.onload = function () {
    try {
      const certW = 794;
      const panel = document.getElementById('aov-hist-panel');
      const panelW = panel ? Math.max(300, panel.clientWidth - 2) : certW;
      _applyIfrScale(Math.min(1, panelW / certW) * 0.9);
    } catch (e) {}
    paginateWhenReady(ifr.contentDocument);
  };
  ifr.src = blobUrl;
  document.querySelectorAll('[data-aov-idx]').forEach(function (c) { c.style.outline = 'none'; c.style.background = ''; });
  const card = document.querySelector('[data-aov-idx="' + idx + '"]');
  if (card) { card.style.outline = '2px solid ' + C.mid; card.style.background = 'rgba(29,79,126,.06)'; }
}

// ── The list ──────────────────────────────────────────────────────────────────
// Drawn from the copy saved on this device at once; the server is asked what has changed (lib/saved-copy.js)
export function loadAovHistory() {
  if (!state.currentUser) return;
  const load = ++_aovLoad;   // opened again while this one waits: only the newer one draws
  return loadList({
    key: '_cache_aov_history', table: 'aov_certs', cols: 'ref_number,cert_type,premises_address,test_date,outcome',
    list: document.getElementById('aov-history-list'), isCurrent: () => load === _aovLoad,
    retry: loadAovHistory, show: _show,
  });
}

// late: the list is already on screen and the server sent changes. What was typed, chosen and paged to stays.
function _show(rows, late) {
  _aovAllCerts = rows;
  if (late && _aovTouched) {
    const page = _aovPage;
    filterAovList();
    if (page > 1) { _aovPage = Math.min(page, Math.max(1, Math.ceil(_aovFiltered.length / PAGE_SIZE))); renderAovList(_aovFiltered, _aovPage, _aovCurrentQ); }
  } else {
    _aovFiltered = rows; _aovPage = 1; _aovCurrentQ = ''; _aovTouched = false;
    renderAovList(rows, 1, '');
  }
  if (late) _keepPreview();
}

// The certificate being previewed stays marked, and is shown again if it was changed elsewhere
function _keepPreview() {
  try {
    const cur = window._aovHistRec; if (!cur) return;
    const i = _aovFiltered.findIndex(r => r.id === cur.id); if (i < 0) return;
    if (_aovFiltered[i] !== cur) { aovShowPreview(i).catch(() => {}); return; }
    const card = document.querySelector('[data-aov-idx="' + i + '"]');
    if (card) { card.style.outline = '2px solid ' + C.mid; card.style.background = 'rgba(29,79,126,.06)'; }
  } catch {}
}

export function filterAovList() {
  _aovTouched = true;
  _aovCurrentQ = (document.getElementById('aov-search')?.value || '').trim().toLowerCase();
  const typeF = document.getElementById('aov-filter-type')?.value || '';
  const outF = document.getElementById('aov-filter-outcome')?.value || '';
  let filtered = _aovAllCerts.filter(function (r) {
    const d = r.data || {};
    const mT = !typeF || (r.cert_type || '') === typeF;
    const mO = !outF || (r.outcome || '').toUpperCase() === outF.toUpperCase();
    if (_aovCurrentQ.length < 2) return mT && mO;
    const lq = _aovCurrentQ;
    const has = v => String(v || '').toLowerCase().indexOf(lq) !== -1;
    const mQ = has(r.ref_number) || has(r.premises_address) || has(d.premAddr1) || has(d.premAddr2) || has(d.premAddr3) || has(d.premPostcode)
      || has(d.premisesName) || has(d.clientName) || has(r.cert_type);
    return mQ && mT && mO;
  });
  if (_aovCurrentQ.length >= 2) {
    filtered = sortByWordStart(filtered, function (r) {
      const d = r.data || {};
      return [r.premises_address, d.premAddr1, d.premAddr2, d.premAddr3, d.premPostcode, d.premisesName, r.ref_number, d.clientName].join(' ');
    }, _aovCurrentQ);
  }
  _aovFiltered = filtered; _aovPage = 1;
  renderAovList(filtered, 1, _aovCurrentQ);
}

// Days to the next service, as a small coloured tile
function _expiryPill(d) {
  const nd = d.nextServiceDate; if (!nd) return '';
  const p = nd.split('/'); if (p.length !== 3) return '';
  const due = new Date(+p[2], +p[1] - 1, +p[0]);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Math.ceil((due - today) / 864e5);
  let bg, col, bord, sub;
  if (days < 0)        { bg = '#fee2e2'; col = '#dc2626'; bord = '#fca5a5'; sub = 'OVERDUE'; }
  else if (days <= 30) { bg = '#fff7ed'; col = '#ea580c'; bord = '#fed7aa'; sub = 'DAYS'; }
  else if (days <= 90) { bg = '#fefce8'; col = '#ca8a04'; bord = '#fef08a'; sub = 'DAYS'; }
  else                 { bg = '#f0fdf4'; col = '#16a34a'; bord = '#86efac'; sub = 'DAYS'; }
  return '<span style="display:inline-flex;flex-direction:column;align-items:center;justify-content:center;min-width:52px;padding:6px 12px;border-radius:10px;background:' + bg + ';border:1.5px solid ' + bord + ';gap:1px;flex-shrink:0">'
    + '<span style="font-size:16px;font-weight:800;color:' + col + ';line-height:1;letter-spacing:-.02em">' + Math.abs(days) + '</span>'
    + '<span style="font-size:8px;font-weight:700;color:' + col + ';opacity:.7;text-transform:uppercase;letter-spacing:.1em;line-height:1;margin-top:2px">' + sub + '</span></span>';
}

function renderAovList(certs, page, q) {
  page = page || 1; q = q || '';
  const container = document.getElementById('aov-history-list');
  if (!container) return;
  if (!certs.length) {
    container.innerHTML = q.length >= 2
      ? '<p class="empty-state">No AOV certificates matching "<strong>' + esc(q) + '</strong>"</p>'
      : '<p class="empty-state">No AOV certificates yet.</p>';
    return;
  }
  const tot = _aovAllCerts.length;
  const good = _aovAllCerts.filter(r => isGoodOutcome((r.outcome || '').toUpperCase())).length;
  const bad = _aovAllCerts.filter(r => isFailOutcome((r.outcome || '').toUpperCase())).length;
  const tile = function (n, lbl, col) { return '<div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:12px 16px;flex:1;min-width:90px"><div style="font-size:22px;font-weight:600;color:' + (col || 'var(--text)') + ';">' + n + '</div><div style="font-size:11px;color:var(--muted);margin-top:2px">' + lbl + '</div></div>'; };
  const isSearch = q.length >= 2;
  const startIdx = (page - 1) * PAGE_SIZE;
  const pageItems = certs.slice(startIdx, startIdx + PAGE_SIZE);
  const mkRow = function (r, q, idx) {
    const d = r.data || {};
    const addrRaw = [d.premAddr1, d.premAddr2, d.premAddr3, d.premPostcode].filter(Boolean).join(', ') || r.premises_address || '—';
    const oc = (r.outcome || '').toUpperCase();
    const ocCol = isGoodOutcome(oc) ? '#16a34a' : isFailOutcome(oc) ? '#dc2626' : '#b45309';
    const ocLabel = r.outcome ? r.outcome.charAt(0) + r.outcome.slice(1).toLowerCase() : '—';
    const ac = _addrColor(addrRaw); const abg = ac[0]; const atx = ac[1];
    const ini = (_addrInitials(addrRaw) || addrRaw.slice(0, 2) || '?').toUpperCase();
    const addrHtml = q ? hlText(addrRaw, q) : esc(addrRaw);
    const refHtml = q ? hlText(r.ref_number || '—', q) : esc(r.ref_number || '—');
    const pill = _expiryPill(d);
    return '<div class="pat-card" data-aov-idx="' + idx + '" onclick="aovShowPreview(' + idx + ')" style="cursor:pointer">'
      + '<div style="width:36px;height:36px;border-radius:50%;background:' + abg + ';color:' + atx + ';display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;flex-shrink:0;margin-top:1px">' + esc(ini) + '</div>'
      + '<div class="pat-card-body">'
        + '<div class="pat-card-top">'
          + '<span class="pat-card-addr">' + addrHtml + '</span>'
          + (pill || '<span style="font-size:11px;font-weight:600;color:' + ocCol + ';white-space:nowrap">' + esc(ocLabel) + '</span>')
        + '</div>'
        + '<div class="pat-card-bot" style="flex-wrap:wrap">'
          + '<code class="pat-ref-chip">' + refHtml + '</code>'
          + '<span class="pat-card-date">' + esc(r.test_date || d.testDate || '—') + '</span>'
          + '<span style="display:inline-flex;align-items:center;gap:6px;white-space:nowrap">'
          + (pill ? '<span style="font-size:11px;font-weight:600;color:' + ocCol + '">' + esc(ocLabel) + '</span>' : '')
          + '<span class="pat-card-sub">&middot; ' + esc(r.cert_type || '—') + '</span></span>'
        + '</div>'
        + '<div class="pat-card-btns" style="margin-top:5px;margin-left:0;justify-content:flex-end">'
          + _ibtn('View', 'fa-eye', 'event.stopPropagation();aovShowPreview(' + idx + ')')
          + (isAdmin() ? _ibtn('Edit', 'fa-pen', 'event.stopPropagation();aovEditCertIdx(' + idx + ')') : '')
          + _ibtn('Save as PDF', 'fa-file-pdf', 'event.stopPropagation();aovDownloadPDFIdx(' + idx + ')')
          + _ibtn('Email', 'fa-envelope', 'event.stopPropagation();aovEmailCertIdx(' + idx + ')')
          + _ibtn('Delete', 'fa-trash', "event.stopPropagation();aovDeleteCert('" + r.id + "')", true)
        + '</div>'
      + '</div>'
    + '</div>';
  };
  let html = '<div style="display:flex;gap:10px;margin-bottom:16px;flex-wrap:wrap">' + tile(tot, 'Total AOV Certs') + tile(good, 'Pass / Satisfactory', '#16a34a') + tile(bad, 'Fail / Unsatisfactory', '#dc2626') + '</div>';
  if (isSearch) {
    html += '<div style="font-size:12px;color:var(--muted);padding:2px 0 10px">' + certs.length + ' result' + (certs.length !== 1 ? 's' : '') + ' matching "<strong style="color:var(--text)">' + esc(q) + '</strong>"</div>';
  }
  html += pageItems.map(function (r, i) { return mkRow(r, isSearch ? q : '', startIdx + i); }).join('');
  html += paginationHtml(page, certs.length, 'aovPrevPage()', 'aovNextPage()');
  container.innerHTML = html;
}

export function aovPrevPage() { if (_aovPage > 1) { _aovPage--; _aovTouched = true; renderAovList(_aovFiltered, _aovPage, _aovCurrentQ); document.getElementById('aov-history-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }
export function aovNextPage() { if (_aovPage < Math.ceil(_aovFiltered.length / PAGE_SIZE)) { _aovPage++; _aovTouched = true; renderAovList(_aovFiltered, _aovPage, _aovCurrentQ); document.getElementById('aov-history-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }

export function aovOpenCertIdx(idx) {
  const r = _aovFiltered[idx]; if (!r) return;
  aovOpenCert(r.data || r);
}
export function aovEditCertIdx(idx) {
  const r = _aovFiltered[idx]; if (!r) return;
  aovEditCert(r);
}
export function aovDownloadPDFIdx(idx) {
  const r = _aovFiltered[idx]; if (!r) return;
  aovDownloadPDF(r.data || r);
}
export function aovEmailCertIdx(idx) {
  const r = _aovFiltered[idx]; if (!r) return;
  import('./email.js').then(function (m) { m.aovEmailCert(r.data || r); }).catch(function () { toast('Could not open email — refresh the app and try again', 'error'); });
}

// ── Edit, delete, export ──────────────────────────────────────────────────────
export function aovEditCert(recStr) {
  let r;
  try { r = typeof recStr === 'string' ? JSON.parse(recStr) : recStr; } catch (e) { return; }
  if (!r) return;
  const data = r.data || r;
  if (!hasNewerLayout(data)) { _openForEdit(r, false); return; }
  // Issued on an older layout while a newer one exists: ask which one to edit it on
  askTemplateChoice({ ref: r.ref_number || data.ref || '', newDetail: NEWEST_LAYOUT[data.certType].what })
    .then(function (choice) { if (choice) _openForEdit(r, choice === 'new'); });
}

// Opens a saved certificate in the wizard: on the layout it was issued with, or (toNew) moved to the newest layout of its type
function _openForEdit(r, toNew) {
  const d = JSON.parse(JSON.stringify(r.data || r));   // a copy, so editing never changes the list on screen
  if (toNew) {
    initAov();   // a fresh start: nothing left over from another certificate can come in
    W._savedDraft = null;
    Object.assign(W, d);
    const n = NEWEST_LAYOUT[W.certType];
    if (n) { W.formV = n.formV; W._moveToNew = true; }
    W._visited = {};
    W.step = 0;
  } else {
    setW(d);   // exactly this certificate: answers from one opened earlier must not be saved into it
    W.step = STEPS.length - 1;
  }
  normaliseW();
  W._editId = r.id || d.id || null;
  navigate('aov-new');
}

export function aovDeleteCert(id) {
  _deleteCert('aov_certs', id, loadAovHistory);
}

export async function exportAovCSV() {
  if (!_aovAllCerts.length) { toast('No records to export', 'error'); return; }
  const rows = [['Ref', 'Type', 'Premises', 'Client', 'Date', 'Outcome', 'Next Service']];
  _aovAllCerts.forEach(r => {
    const d = r.data || {};
    rows.push([r.ref_number || '', r.cert_type || '', r.premises_address || '', d.clientName || '', d.testDate || '', r.outcome || '', d.nextServiceDate || '']);
  });
  const csv = rows.map(r => r.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n');
  const a = document.createElement('a');
  a.href = 'data:text/csv,' + encodeURIComponent(csv);
  a.download = 'aov-certs-' + new Date().toISOString().slice(0, 10) + '.csv';
  a.click();
}

// The "AOV settings" button on the list: opens Settings on the AOV Panel tab (admins only, as Settings itself is)
export function aovOpenSettings() {
  if (!isAdmin()) { toast('Only an admin can change the AOV settings', 'info'); return; }
  navigate('settings');
  setTimeout(function () { document.querySelector('.settings-tab[onclick*="\'aov\'"]')?.click(); }, 50);
}
