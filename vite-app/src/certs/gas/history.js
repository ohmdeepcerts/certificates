// ============================================================
//  history.js — Gas history: load, render, filter, delete,
//               copy, email, open PDF, expiry pill
// ============================================================
import { sb } from '../../lib/supabase.js';
import { getSetting } from '../../lib/settings.js';
import { certFontCss } from '../../lib/cert-fonts.js';
import { toast, showOverlay, hideOverlay, confirm2, _softDelete, _deleteCert, showEmailProgress, finishEmailProgress, _ibtn, _addrColor, _addrInitials, esc as escHtml } from '../../lib/utils.js';
import { state } from '../../lib/state.js';
import { PAGE_SIZE, hlText, sortByWordStart, paginationHtml } from '../../lib/search.js';
import { logAppEvent } from '../../audit/audit.js';
import { sendBrevoEmail, buildEmailSubject, getGlobalCC } from '../../lib/brevo.js';
import { parseGasDate, _fmtGasDate } from './helpers.js';
import { loadGasForm } from './cp12.js';
import { buildCP12PdfBase64, downloadCP12PDF } from './pdf.js';
import { loadList } from '../../lib/saved-copy.js';

// ── Module-level pagination/search state ──────────────────
let _gasPage = 1, _gasFiltered = [], _gasCurrentQ = '';
let _gasLoad = 0;
let _gasTouched = false;   // search, filter or page changed since the list was drawn

// ── Load & render ─────────────────────────────────────────

// Drawn from the copy saved on this device at once; the server is asked what has changed (lib/saved-copy.js)
export function loadGasHistory() {
  const load = ++_gasLoad;   // opened again while this one waits: only the newer one draws
  return loadList({
    key: '_cache_gas_history', table: 'gas_certs', cols: 'status,ref_number',
    list: document.getElementById('gas-list'), isCurrent: () => load === _gasLoad,
    retry: loadGasHistory, show: _gasShow,
  });
}

// late: the list is already on screen and the server sent changes. What was typed, chosen and paged to stays.
function _gasShow(rows, late) {
  state.gasReports = rows;
  if (late && _gasTouched) {
    const page = _gasPage;
    filterGasList();
    if (page > 1) { _gasPage = Math.min(page, Math.max(1, Math.ceil(_gasFiltered.length / PAGE_SIZE))); renderGasList(_gasFiltered, _gasPage, _gasCurrentQ); }
  } else {
    _gasFiltered = rows; _gasPage = 1; _gasCurrentQ = ''; _gasTouched = false;
    renderGasList(rows, 1, '');
  }
  if (late) _gasKeepPreview();
}

// The certificate being previewed stays marked, and is shown again if it was changed elsewhere
function _gasKeepPreview() {
  try {
    const cur = window._gasHistRec; if (!cur) return;
    const i = _gasFiltered.findIndex(r => r.id === cur.id); if (i < 0) return;
    if (_gasFiltered[i] !== cur) { gasShowPreview(i); return; }
    const card = document.querySelector('[data-gas-idx="' + i + '"]');
    if (card) { card.style.outline = '2px solid var(--primary,#0e4d33)'; card.style.background = 'rgba(14,77,51,.06)'; }
  } catch {}
}

export function renderGasList(reports, page, q) {
  page = page || 1; q = q || '';
  const el = document.getElementById('gas-list');
  if (!reports.length) {
    el.innerHTML = q.length >= 2
      ? `<div class="empty-state"><div class="empty-icon">🔍</div><p>No CP12s matching "<strong>${escHtml(q)}</strong>"</p></div>`
      : '<div class="empty-state"><div class="empty-icon">🔥</div><p>No CP12s found</p></div>';
    return;
  }
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const all = state.gasReports;
  const tot = all.length, comp = all.filter(r => r.status === 'completed').length, dr = all.filter(r => r.status !== 'completed').length;
  const _gasExpDays = r => {
    if (!r.next_check_date || r.status !== 'completed') return null;
    const p = parseGasDate(r.next_check_date);
    return p ? Math.ceil((p - today) / 864e5) : null;
  };
  const dsCount = all.filter(r => { const d = _gasExpDays(r); return d !== null && d >= 0 && d <= 30; }).length;
  const isSearch = q.length >= 2;
  const start = (page - 1) * PAGE_SIZE;
  const pageItems = reports.slice(start, start + PAGE_SIZE);
  const filtIdxMap = new Map(reports.map((r, i) => [r, i]));
  const mkRow = (r, hl = '', q = '') => {
    const filtIdx = filtIdxMap.get(r) ?? 0;
    const isDraft = r.status !== 'completed'; const addr = r.install_address || 'No address';
    const [abg, atx] = _addrColor(addr);
    const ini = _addrInitials(addr).toUpperCase() || (addr.slice(0, 2) || '?').toUpperCase();
    // Whatever was typed into a certificate is shown as plain text, never as page code (hlText escapes too)
    const addrHtml = q ? hlText(addr, q) : escHtml(addr);
    const refHtml  = q ? hlText(r.ref_number || 'DRAFT', q) : escHtml(r.ref_number || 'DRAFT');
    return `<div class="pat-card" data-gas-idx="${filtIdx}" onclick="gasShowPreview(${filtIdx})" style="${hl ? 'border-color:' + hl + ';' : ''}${isDraft ? 'opacity:.82' : ''};cursor:pointer">
      <div style="width:36px;height:36px;border-radius:50%;background:${abg};color:${atx};display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;flex-shrink:0;margin-top:1px">${escHtml(ini)}</div>
      <div class="pat-card-body">
        <div class="pat-card-top">
          <span class="pat-card-addr">${addrHtml}</span>
          ${_gasExpiryPill(r)}
        </div>
        <div class="pat-card-bot">
          <code class="pat-ref-chip">${refHtml}</code>
          <span class="pat-card-date">${escHtml(_fmtGasDate(r.cert_date)) || 'No date'}</span>
          <div class="pat-card-btns">
            ${_ibtn('Open', 'fa-eye', `event.stopPropagation();loadGasForm('${r.id}')`)}
            ${!isDraft ? _ibtn('Copy', 'fa-copy', `event.stopPropagation();copyGas('${r.id}')`) : ''}
            ${!isDraft ? _ibtn('PDF', 'fa-file-pdf', `event.stopPropagation();openGasPDF('${r.id}')`) : ''}
            ${!isDraft ? _ibtn('Email', 'fa-envelope', `event.stopPropagation();emailCP12FromList('${r.id}')`) : ''}
            ${_ibtn('Delete', 'fa-trash', `event.stopPropagation();deleteGas('${r.id}')`, true)}
          </div>
        </div>
      </div>
    </div>`;
  };
  const tile = (n, lbl, col) => `<div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:12px 16px;flex:1;min-width:90px"><div style="font-size:22px;font-weight:600;color:${col || 'var(--text)'};">${n}</div><div style="font-size:11px;color:var(--muted);margin-top:2px">${lbl}</div></div>`;
  const sec = (dot, lbl, cnt) => `<div style="font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);padding:10px 0 5px;display:flex;align-items:center;gap:6px"><span style="width:7px;height:7px;border-radius:50%;background:${dot};flex-shrink:0"></span>${lbl}${cnt ? ' (' + cnt + ')' : ''}</div>`;
  let html = `<div style="display:flex;gap:10px;margin-bottom:16px;flex-wrap:wrap">${tile(tot, 'Total CP12s')}${tile(comp, 'Completed', '#16a34a')}${tile(dsCount, 'Due ≤ 30 days', '#d97706')}${tile(dr, 'Drafts')}</div>`;
  if (isSearch) {
    html += `<div style="font-size:12px;color:var(--muted);padding:2px 0 10px">${reports.length} result${reports.length !== 1 ? 's' : ''} matching "<strong style="color:var(--text)">${escHtml(q)}</strong>"</div>`;
    html += '<div style="display:flex;flex-direction:column;gap:6px">' + pageItems.map(r => mkRow(r, '', q)).join('') + '</div>';
  } else {
    const dueSoonRs = pageItems.filter(r => { const d = _gasExpDays(r); return d !== null && d >= 0 && d <= 30; });
    const doneRs = pageItems.filter(r => r.status === 'completed' && !dueSoonRs.includes(r));
    const draftRs = pageItems.filter(r => r.status !== 'completed');
    const allDueSoon = reports.filter(r => { const d = _gasExpDays(r); return d !== null && d >= 0 && d <= 30; });
    const allDone = reports.filter(r => r.status === 'completed' && !allDueSoon.includes(r));
    const allDrafts = reports.filter(r => r.status !== 'completed');
    if (dueSoonRs.length) html += sec('#f59e0b', 'Due soon', allDueSoon.length) + `<div style="display:flex;flex-direction:column;gap:6px;margin-bottom:4px">` + dueSoonRs.map(r => mkRow(r, '#fde68a')).join('') + `</div>`;
    if (doneRs.length)    html += sec('#10b981', 'Completed', allDone.length) + `<div style="display:flex;flex-direction:column;gap:6px;margin-bottom:4px">` + doneRs.map(r => mkRow(r)).join('') + `</div>`;
    if (draftRs.length)   html += sec('#94a3b8', 'Drafts', allDrafts.length) + `<div style="display:flex;flex-direction:column;gap:6px">` + draftRs.map(r => mkRow(r)).join('') + `</div>`;
  }
  html += paginationHtml(page, reports.length, 'gasPrevPage()', 'gasNextPage()');
  el.innerHTML = html;
}

export function gasPrevPage() { if (_gasPage > 1) { _gasPage--; _gasTouched = true; renderGasList(_gasFiltered, _gasPage, _gasCurrentQ); document.getElementById('gas-list')?.scrollIntoView({behavior:'smooth',block:'start'}); } }
export function gasNextPage() { if (_gasPage < Math.ceil(_gasFiltered.length / PAGE_SIZE)) { _gasPage++; _gasTouched = true; renderGasList(_gasFiltered, _gasPage, _gasCurrentQ); document.getElementById('gas-list')?.scrollIntoView({behavior:'smooth',block:'start'}); } }

let _gasSortExp = 0;

export function toggleGasExpSort() {
  _gasSortExp = _gasSortExp === 1 ? -1 : _gasSortExp === -1 ? 0 : 1;
  const btn = document.getElementById('gas-sort-exp-btn');
  if (btn) btn.textContent = _gasSortExp === 1 ? '↑ Soonest' : _gasSortExp === -1 ? '↓ Latest' : '↕ Expiry';
  if (btn) btn.style.color = _gasSortExp ? 'var(--accent)' : '';
  filterGasList();
}

export function filterGasList() {
  _gasTouched = true;
  const q = (document.getElementById('gas-search')?.value || '');
  _gasCurrentQ = q.trim().toLowerCase();
  const s = document.getElementById('gas-filter').value;
  let list = state.gasReports.filter(r => {
    const mS = !s || r.status === s;
    if (_gasCurrentQ.length < 2) return mS;
    const lq = _gasCurrentQ;
    const mQ =
      (r.install_address    || '').toLowerCase().includes(lq) ||
      (r.install_postcode   || '').toLowerCase().includes(lq) ||
      (r.ref_number         || '').toLowerCase().includes(lq) ||
      (r.landlord_address   || '').toLowerCase().includes(lq) ||
      (r.sig_received_name  || '').toLowerCase().includes(lq) ||
      (r.recipient_email    || '').toLowerCase().includes(lq);
    return mS && mQ;
  });
  if (_gasCurrentQ.length >= 2) {
    list = sortByWordStart(list, r => [r.install_address, r.install_postcode, r.ref_number, r.sig_received_name].join(' '), _gasCurrentQ);
  }
  if (_gasSortExp !== 0) list = [...list].sort((a, b) => {
    const pa = parseGasDate(a.next_check_date);
    const pb = parseGasDate(b.next_check_date);
    const ea = pa ? pa.toISOString().slice(0, 10) : '9999';
    const eb = pb ? pb.toISOString().slice(0, 10) : '9999';
    return _gasSortExp * (ea < eb ? -1 : ea > eb ? 1 : 0);
  });
  _gasFiltered = list; _gasPage = 1;
  renderGasList(list, 1, _gasCurrentQ);
}

export function deleteGas(id) {
  _deleteCert('gas_certs', id, loadGasHistory);
}

export async function copyGas(id) {
  showOverlay('Copying…');
  try {
    const { data: r, error } = await sb.from('gas_certs').select('*').eq('id', id).single();
    if (error || !r) { toast('Could not load certificate', 'error'); return; }
    const copy = { ...r };
    delete copy.id; delete copy.created_at; delete copy.updated_at;
    copy.status = 'draft'; copy.ref_number = null; copy.cert_date = new Date().toISOString().slice(0, 10);
    copy.internal_notes = '';
    const { data: newR, error: insErr } = await sb.from('gas_certs').insert(copy).select().single();
    if (insErr) { toast('Copy failed: ' + insErr.message, 'error'); return; }
    toast('Copied as new draft', 'success');
    await loadGasForm(newR.id);
  } catch (e) { toast('Copy error: ' + e.message, 'error'); }
  finally { hideOverlay(); }
}

export async function emailCP12FromList(id) {
  if (!navigator.onLine) { toast('No signal, so nothing was sent. Try again when you have a signal.', 'warn'); return; }
  const _steps = [{ label: 'Loading certificate' }, { label: 'Rendering PDF' }, { label: 'Sending email' }];
  showEmailProgress(_steps, 0);
  let r;
  try {
    const { data, error } = await sb.from('gas_certs').select('*').eq('id', id).single();
    if (error || !data) { toast('Could not load the certificate, so nothing was sent. Check your signal and try again.', 'error'); hideOverlay(); return; }
    r = data;
  } catch (e) { toast('Error: ' + e.message, 'error'); hideOverlay(); return; }
  const toEmail = (r.recipient_email || '').trim() || r.business_email || getSetting('email_fallback', '');
  if (!toEmail) { toast('No recipient email on this certificate. Add a Fallback Email in Settings → Email → Email Defaults', 'warn'); hideOverlay(); return; }
  // The PDF is made from the form, so without this certificate on it the pages would be blank
  if (!await loadGasForm(id, 'Could not load the certificate, so nothing was sent. Check your signal and try again.')) return;
  const bcc = getSetting('email_bcc', '');
  const toName = (r.sig_received_name || '').trim();
  let _gasRef1 = r.ref_number || ''; if (_gasRef1 && _gasRef1.trim().startsWith('{')) { try { const _p = JSON.parse(_gasRef1); _gasRef1 = _p.ref || _p.baseRef || ''; } catch (e) {} }
  const subject = buildEmailSubject('Gas Safety', _gasRef1 || '', r.install_address || '');
  const pdfName = `Gas_${(_gasRef1 || r.id).replace(/[^\w-]/g, '_')}.pdf`;
  const html = _buildCP12EmailHtml(r);
  const _gasCC = getGlobalCC();
  showEmailProgress(_steps, 1);
  try {
    const b64 = await buildCP12PdfBase64();
    showEmailProgress(_steps, 2);
    const result = await sendBrevoEmail(toEmail, toName, subject, html, b64, pdfName, bcc, _gasCC || undefined);
    if (!result) return;
    finishEmailProgress();
    await new Promise(res => setTimeout(res, 600));
    sb.from('email_sends').insert({
      cert_id: r.id, cert_type: 'gas', cert_ref: r.ref_number,
      to_email: toEmail, to_name: toName, subject,
      brevo_message_id: result.messageId || null, status: 'sent',
      sent_by: state.currentUser?.id, sent_by_email: state.currentUser?.email
    }).then(({ error }) => { if (error) console.warn('email_sends insert:', error.message); });
    toast('Email sent ✓ — ' + toEmail, 'success', 5000);
    await logAppEvent('EMAILED', 'gas', r.id, r.ref_number, { to: toEmail, brevo_message_id: result.messageId || null });
  } catch (e) { toast('Email failed: ' + e.message, 'error'); }
  finally { hideOverlay(); }
}

export async function openGasPDF(id) {
  // With no signal the PDF is made from this certificate's row on the list, as EL and Fire do. An email never is.
  if (!await loadGasForm(id, 'Could not load the certificate, so no PDF was made. Check your signal and try again.', true)) return;
  await downloadCP12PDF(null);
}

export function _buildCP12EmailHtml(r) {
  const esc = s => (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fmtDate = s => { if (!s) return '—'; const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[3]}/${m[2]}/${m[1]}` : s; };
  const _mon = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sept','Oct','Nov','Dec'];
  const fmtDateLong = s => { if (!s) return '—'; const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[3]} ${_mon[parseInt(m[2],10)-1]} ${m[1]}` : s; };
  const addrParts = (r.install_address || '').split('\n').map(l => l.trim()).filter(Boolean);
  if (r.install_postcode && !addrParts.some(p => p === r.install_postcode.trim())) addrParts.push(r.install_postcode.trim());
  const addrHtml = addrParts.map(esc).join('<br>');
  const co = getSetting('gas_co_name', getSetting('company_name', 'MK Heating'));
  const coPhone = getSetting('gas_co_phone', getSetting('company_phone', ''));
  const coWebsite = getSetting('gas_co_website', '');
  const _llFirst = (r.landlord_address || '').split('\n')[0].trim();
  const _addrRx = /^(flat\b|apt\b|apartment\b|unit\b|suite\b|room\b|block\b|ground\s+floor|first\s+floor|second\s+floor|top\s+floor|basement|\d)/i;
  const _llIsName = _llFirst && !_addrRx.test(_llFirst);
  const toName = (r.sig_received_name || '').trim();
  const contactParts = [];
  if (coPhone) contactParts.push(esc(coPhone));
  if (coWebsite) contactParts.push('<a href="' + esc(coWebsite) + '" style="color:#d97706;text-decoration:none">' + esc(coWebsite.replace(/^https?:\/\//, '')) + '</a>');
  const contactLine = contactParts.join('&ensp;&middot;&ensp;');
  const _gcalDate = (r.next_check_date || '').replace(/-/g, '');
  const _gcalUrl = _gcalDate ? (() => {
    const _e = new Date(r.next_check_date); _e.setDate(_e.getDate() + 1);
    const _ed = _e.toISOString().slice(0, 10).replace(/-/g, '');
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text='
      + encodeURIComponent('Gas Safety Check Due — ' + (addrParts[0] || ''))
      + '&dates=' + _gcalDate + '/' + _ed
      + '&details=' + encodeURIComponent('Annual gas safety inspection due.\nCertificate ref: ' + (r.ref_number || ''))
      + '&location=' + encodeURIComponent(addrParts.join(', '));
  })() : '';
  const calBtn = _gcalUrl
    ? '<table cellpadding="0" cellspacing="0" style="margin:0 0 24px">'
      + '<tr><td style="background:linear-gradient(90deg,#1e3a5f,#2b5182);border:1px solid #d97706;border-radius:5px;padding:0">'
      + '<a href="' + _gcalUrl + '" style="display:inline-block;padding:11px 22px;color:#f4ecd8;font-size:13px;font-weight:700;text-decoration:none;letter-spacing:.02em;font-family:Arial,sans-serif">&#128197;&ensp;Add Next Service to Calendar</a>'
      + '</td></tr></table>'
    : '';
  const lbl = t => '<td style="padding:9px 16px;background:#eff3f8;font-size:10px;font-weight:700;color:#4a6080;width:36%;border-bottom:1px solid #dde5ef;text-transform:uppercase;letter-spacing:.5px;vertical-align:top">' + t + '</td>';
  const val = (v, extra) => '<td style="padding:9px 16px;font-size:13px;color:#182420;border-bottom:1px solid #dde5ef;vertical-align:top' + (extra || '') + '">' + v + '</td>';
  const landlordRow = _llIsName ? '<tr>' + lbl('Client') + val(esc(_llFirst)) + '</tr>' : '';

  return '<!DOCTYPE html><html><head><meta charset="utf-8"></head>'
    + '<body style="margin:0;padding:0;background:#e8ecf2;font-family:Arial,Helvetica,sans-serif">'
    + '<table width="100%" cellpadding="0" cellspacing="0" style="background:#e8ecf2"><tr><td align="center" style="padding:28px 16px">'
    + '<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fafcfe;border-radius:6px;overflow:hidden;border:1px solid #c8d3e0;box-shadow:0 4px 24px rgba(15,34,64,.13)">'

    + '<tr><td height="6" style="background:linear-gradient(90deg,#1e3a5f,#2b5182 60%,#d97706);font-size:0;line-height:0">&nbsp;</td></tr>'

    + '<tr><td style="background:#fafcfe;padding:20px 28px 0">'
    + '<table width="100%" cellpadding="0" cellspacing="0"><tr>'
    + '<td style="vertical-align:top"><div style="font-size:19px;font-weight:900;color:#0d2240;letter-spacing:-.02em;line-height:1.1">' + esc(co) + '</div>'
    + '<div style="font-size:10px;color:#4a5568;margin-top:3px">' + contactLine + '</div></td>'
    + '<td style="text-align:right;vertical-align:middle"><div style="font-size:9px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#d97706">CP12</div></td>'
    + '</tr></table>'
    + '<div style="height:8px;border-bottom:1.5px solid #c8d8ea;margin:10px 0 0"></div>'
    + '</td></tr>'

    + '<tr><td style="background:#fafcfe;padding:14px 28px 0">'
    + '<div style="font-size:9px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:#d97706;margin-bottom:4px">Gas Safety</div>'
    + '<div style="font-size:24px;font-weight:700;color:#1e3a5f;line-height:1.2;font-family:Georgia,serif">Landlord Gas Safety Record (CP12)</div>'
    + '</td></tr>'

    + '<tr><td style="background:linear-gradient(90deg,#1e3a5f,#2b5182);border-top:1px solid #d97706;padding:10px 28px">'
    + '<table width="100%" cellpadding="0" cellspacing="0"><tr>'
    + '<td><div style="font-size:10px;color:rgba(244,236,216,.7);letter-spacing:.08em;text-transform:uppercase;margin-bottom:2px">Certificate Reference</div>'
    + '<div style="font-family:monospace;font-size:17px;font-weight:700;color:#f4ecd8;letter-spacing:.06em">' + esc(r.ref_number || '—') + '</div></td>'
    + '<td style="text-align:right;vertical-align:bottom"><div style="font-size:11px;color:rgba(255,255,255,.75)">' + fmtDate(r.cert_date) + '</div></td>'
    + '</tr></table>'
    + '</td></tr>'

    + '<tr><td style="padding:24px 28px">'
    + '<p style="margin:0 0 16px;font-size:15px;color:#182420">Dear ' + esc(toName || 'Client') + ',</p>'
    + '<p style="margin:0 0 22px;font-size:13px;color:#4a5568;line-height:1.7">Please find attached your Gas Safety Certificate (CP12) for the property listed below. This inspection was carried out in accordance with the <em>Gas Safety (Installation and Use) Regulations 1998</em> by a qualified Gas Safe registered engineer.</p>'

    + '<table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #dde5ef;border-radius:5px;overflow:hidden;margin:0 0 24px;border-collapse:collapse">'
    + landlordRow
    + '<tr>' + lbl('Property') + val(addrHtml) + '</tr>'
    + '<tr>' + lbl('Certificate Date') + val(esc(fmtDate(r.cert_date))) + '</tr>'
    + '<tr><td style="padding:9px 16px;background:#eff3f8;font-size:10px;font-weight:700;color:#4a6080;width:36%;text-transform:uppercase;letter-spacing:.5px;vertical-align:top">Next Check Due</td>'
    + '<td style="padding:9px 16px;font-size:13px;font-weight:700;color:#92400e;vertical-align:top">' + esc(fmtDateLong(r.next_check_date)) + '</td></tr>'
    + '</table>'

    + calBtn

    + '<table width="100%" cellpadding="0" cellspacing="0" style="background:#fff8f0;border:1.5px solid #fed7aa;border-radius:5px;margin:0 0 24px">'
    + '<tr><td style="padding:14px 18px">'
    + '<div style="font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#92400e;margin-bottom:6px">Landlord Legal Obligations</div>'
    + '<div style="font-size:12px;color:#78350f;line-height:1.7">Under the <em>Gas Safety (Installation &amp; Use) Regulations 1998</em>, landlords must:<br>&bull;&nbsp; Have all gas appliances inspected annually by a Gas Safe registered engineer.<br>&bull;&nbsp; Provide a copy of this certificate to existing tenants within 28 days of the check.<br>&bull;&nbsp; Provide a copy to new tenants before they move in.</div>'
    + '</td></tr></table>'

    + '<p style="margin:0;font-size:12px;color:#8b968f;line-height:1.7">If you have any queries regarding this certificate, please do not hesitate to contact us.</p>'
    + '</td></tr>'

    + '<tr><td style="background:#eff3f8;border-top:2px solid #d97706;padding:14px 28px;text-align:center">'
    + '<div style="font-size:12px;font-weight:700;color:#0d2240">' + esc(co) + '</div>'
    + (contactLine ? '<div style="font-size:11px;color:#4a5568;margin-top:3px">' + contactLine + '</div>' : '')
    + '</td></tr>'

    + '<tr><td height="5" style="background:linear-gradient(90deg,#1e3a5f,#2b5182 60%,#d97706);font-size:0;line-height:0">&nbsp;</td></tr>'

    + '</table>'
    + '</td></tr></table>'
    + '</body></html>';
}

export async function emailGas(autoTriggered = false) {
  if (!state.editingGasId) { toast('No certificate loaded', 'warn'); return; }
  const { data: r } = await sb.from('gas_certs').select('*').eq('id', state.editingGasId).single();
  if (!r) { toast('Not found', 'error'); return; }
  const toEmail = (r.recipient_email || '').trim() || r.business_email || getSetting('gas_co_email') || getSetting('email_fallback', '');
  if (!toEmail) { toast('No recipient email — add one in the Landlord section (Email) or Settings → Email', 'warn'); return; }
  const toName = (r.sig_received_name || '').trim();
  let _gasRef2 = r.ref_number || ''; if (_gasRef2 && _gasRef2.trim().startsWith('{')) { try { const _p = JSON.parse(_gasRef2); _gasRef2 = _p.ref || _p.baseRef || ''; } catch (e) {} }
  const subject = buildEmailSubject('Gas Safety', _gasRef2 || '', r.install_address || '');
  const pdfName = `Gas_${(_gasRef2 || r.id).replace(/[^\w-]/g, '_')}.pdf`;
  const html = _buildCP12EmailHtml(r);
  const _gasCC2 = getGlobalCC();
  if (autoTriggered) {
    showOverlay('Sending email…');
  } else {
    const _gasSteps = [{ label: 'Loading certificate' }, { label: 'Rendering PDF' }, { label: 'Sending email' }];
    showEmailProgress(_gasSteps, 1);
  }
  try {
    const b64 = await buildCP12PdfBase64();
    if (!autoTriggered) showEmailProgress([{ label: 'Loading certificate' }, { label: 'Rendering PDF' }, { label: 'Sending email' }], 2);
    const bcc = getSetting('email_bcc', '');
    const result = await sendBrevoEmail(toEmail, toName, subject, html, b64, pdfName, bcc, _gasCC2 || undefined);
    if (!result) return;
    if (!autoTriggered) { finishEmailProgress(); await new Promise(res => setTimeout(res, 600)); }
    sb.from('email_sends').insert({
      cert_id: r.id, cert_type: 'gas', cert_ref: r.ref_number,
      to_email: toEmail, to_name: toName, subject,
      brevo_message_id: result.messageId || null,
      status: 'sent',
      sent_by: state.currentUser?.id, sent_by_email: state.currentUser?.email
    }).then(({ error }) => { if (error) console.warn('email_sends insert:', error.message); });
    toast('Email sent ✓ — ' + toEmail, 'success', 5000);
    await logAppEvent('EMAILED', 'gas', r.id, r.ref_number, { to: toEmail, brevo_message_id: result.messageId || null });
  } catch (e) { toast('Email failed: ' + e.message, 'error'); }
  finally { hideOverlay(); }
}

// ── Expiry pill ───────────────────────────────────────────

export function _gasExpiryPill(r) {
  if (r.status !== 'completed' || !r.next_check_date) return '';
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Math.ceil((new Date(r.next_check_date) - today) / (864e5));
  let bg, col, bord, sub;
  if (days < 0) { bg = '#fee2e2'; col = '#dc2626'; bord = '#fca5a5'; sub = 'OVERDUE'; }
  else if (days <= 30) { bg = '#fff7ed'; col = '#ea580c'; bord = '#fed7aa'; sub = 'DAYS'; }
  else if (days <= 90) { bg = '#fefce8'; col = '#ca8a04'; bord = '#fef08a'; sub = 'DAYS'; }
  else { bg = '#f0fdf4'; col = '#16a34a'; bord = '#86efac'; sub = 'DAYS'; }
  const num = Math.abs(days);
  return `<span style="display:inline-flex;flex-direction:column;align-items:center;justify-content:center;min-width:52px;padding:6px 12px;border-radius:10px;background:${bg};border:1.5px solid ${bord};gap:1px;flex-shrink:0">
    <span style="font-size:16px;font-weight:800;color:${col};line-height:1;letter-spacing:-.02em">${num}</span>
    <span style="font-size:8px;font-weight:700;color:${col};opacity:.7;text-transform:uppercase;letter-spacing:.1em;line-height:1;margin-top:2px">${sub}</span>
  </span>`;
}

// ── History preview panel ─────────────────────────────────────────────────────
function _buildGasCertHTML(r) {
  const esc = s => (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fd = s => { if (!s) return '—'; const p = String(s).split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s; };

  const coName = getSetting('gas_co_name', getSetting('company_name', 'MK Heating'));
  const coPhone = getSetting('gas_co_phone', getSetting('company_phone', ''));
  const coEmail = getSetting('gas_co_email', getSetting('company_email', ''));
  const coAddr = getSetting('gas_co_address', getSetting('company_address', ''));
  const coWeb = getSetting('gas_co_website', '');
  const logoData = getSetting('gas_logo_data', '');

  const NAVY = '#1e3a5f', AMBER = '#d97706';

  const addrParts = (r.install_address || '').split('\n').map(l => l.trim()).filter(Boolean);
  if (r.install_postcode && !addrParts.some(p => p === r.install_postcode.trim())) addrParts.push(r.install_postcode.trim());
  const addrHtml = addrParts.map(esc).join('<br>');

  const eng = r.engineer || r.sig_issued_name || '—';
  const apps = r.appliances || [];
  const defs = (r.defects || []).filter(d => d && d.description && d.description.trim() && d.description.trim().toLowerCase() !== 'n/a');
  const pipework = r.pipework || [];
  const pipeLabels = ['Gas Tightness Test', 'Standing / Working Pressure', 'Gas Installation Visual Check', 'Meter / Governor Condition', 'Emergency Control Accessible'];

  const logoHTML = logoData
    ? `<img src="${logoData}" style="max-width:120px;max-height:46px;object-fit:contain">`
    : `<div style="font-size:11px;font-weight:900;color:#fff;text-align:center;line-height:1.2">GAS SAFE<br><span style="font-size:9px;font-weight:400">REGISTERED</span></div>`;

  const appsHTML = apps.length
    ? apps.map((a, i) => {
        const mainFields = [['Make',a.make],['Model',a.model],['Op. Pressure',a.op_pressure],['Flue Type',a.flue_type],['Safety Devices',a.safety_devices],['Ventilation',a.ventilation],['Visual Condition',a.visual_condition],['Flue Flow',a.flue_flow],['Combustion',a.combustion],['Owned by Landlord',a.ownership],['Inspected',a.inspected],['Serviced',a.serviced]].filter(([,v])=>v&&String(v).trim()&&String(v).trim().toLowerCase()!=='n/a');
        const safeUp = (a.safe_to_use || '').toUpperCase();
        const safeY = safeUp==='YES'||safeUp==='✓', safeN = safeUp==='NO'||safeUp==='✕';
        const safeColor = safeY?'#16a34a':safeN?'#dc2626':'#475569', safeBg = safeY?'#dcfce7':safeN?'#fee2e2':'#f8fafc';
        return `<div style="border:1px solid #e2cfa0;border-radius:4px;padding:8px 10px;margin-bottom:6px;background:#fffdf7">
        <div style="font-weight:700;font-size:.8rem;color:${NAVY};margin-bottom:6px">Appliance ${i + 1}: ${esc(a.type || '—')} — <span style="font-weight:500">${esc(a.location || '—')}</span></div>
        ${mainFields.length?`<div style="display:grid;grid-template-columns:1fr 1fr;gap:3px 14px;font-size:.72rem;margin-bottom:6px">${mainFields.map(([l,v])=>`<div><span style="color:#64748b">${l}:</span> <strong style="color:#1e293b">${esc(v)}</strong></div>`).join('')}</div>`:''}
        <div style="font-size:.72rem;font-weight:700;color:${safeColor};background:${safeBg};border:1px solid ${safeY?'#86efac':safeN?'#fca5a5':'#e2e8f0'};border-radius:3px;padding:4px 8px;margin-bottom:5px">Safe to Use: ${esc(a.safe_to_use||'—')}</div>
        <div style="display:flex;gap:14px;font-size:.72rem;background:#fefce8;border:1px solid #fde68a;border-radius:3px;padding:5px 8px">${[['CO Alarm Fitted',a.co_alarm_fitted],['In Date',a.co_alarm_in_date],['Tested',a.co_alarm_test]].map(([l,v])=>`<div><span style="color:#92400e;font-weight:700;text-transform:uppercase;font-size:.62rem">${l}</span><div style="font-weight:700;color:#1e293b;margin-top:1px">${esc(v||'—')}</div></div>`).join('')}</div>
      </div>`;
      }).join('')
    : '<p style="color:#94a3b8;font-size:.78rem">No appliances recorded</p>';

  const tblHdr = (title, rightLabel, rightW) =>
    `<div style="display:flex;align-items:stretch;font-size:.6rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:#fff;background:${NAVY};border-radius:3px 3px 0 0;margin:8px 0 0"><div style="flex:1;padding:4px 8px;display:flex;align-items:center">${title}</div><div style="width:${rightW}px;border-left:1px solid rgba(255,255,255,.25);padding:3px 2px;text-align:center;display:flex;align-items:center;justify-content:center;line-height:1.2">${rightLabel}</div></div>`;
  const tblWrap = inner => `<table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-top:none;margin-bottom:5px"><tbody>${inner}</tbody></table>`;

  const defTableRows = Array.from({length: 5}, (_, i) => {
    const def = defs[i];
    const warn = def ? (def.warning_type && def.warning_type !== 'N/A' ? esc(def.warning_type) : 'N/A') : 'N/A';
    const desc = def ? esc(def.description || def.text || '') : '';
    const warnColor = warn === 'N/A' ? '#94a3b8' : (/danger/i.test(warn) ? '#991b1b' : /risk/i.test(warn) ? '#c2410c' : '#1d4ed8');
    const warnBg = warn === 'N/A' ? 'transparent' : (/danger/i.test(warn) ? '#fee2e2' : /risk/i.test(warn) ? '#fff7ed' : '#eff6ff');
    return `<tr><td style="width:18px;text-align:center;background:#f8fafc;font-weight:700;font-size:.68rem;color:#64748b;padding:4px 3px${i>0?';border-top:1px solid #e2e8f0':''}">${i+1}</td><td style="font-size:.68rem;color:#1e293b;padding:4px 6px;line-height:1.3${i>0?';border-top:1px solid #e2e8f0':''}">${desc}</td><td style="width:72px;text-align:center;padding:4px 3px${i>0?';border-top:1px solid #e2e8f0':''}"><span style="font-size:.62rem;font-weight:700;color:${warnColor};background:${warnBg};border-radius:3px;padding:1px 4px">${warn}</span></td></tr>`;
  }).join('');
  const defBlock = tblHdr('Defects / Immediately Dangerous / At Risk Notices Issued', 'WARNING /<br>NOTICE', 72) + tblWrap(defTableRows);

  const pipeTableRows = Array.from({length: 5}, (_, i) => {
    const val = pipework[i] || '';
    const isPass = val === 'PASS' || val === '✓'; const isFail = val === 'FAIL' || val === '✕';
    const color = isPass ? '#16a34a' : isFail ? '#dc2626' : '#94a3b8';
    const bg = isPass ? '#f0fdf4' : isFail ? '#fef2f2' : '#f8fafc';
    return `<tr><td style="font-size:.68rem;color:#1e293b;padding:4px 6px;line-height:1.3${i>0?';border-top:1px solid #e2e8f0':''}">${esc(pipeLabels[i] || '')}</td><td style="width:72px;text-align:center;background:${bg};padding:4px 3px;font-weight:700;font-size:.68rem;color:${color};border-left:1px solid #e2e8f0${i>0?';border-top:1px solid #e2e8f0':''}">${esc(val || '—')}</td></tr>`;
  }).join('');
  const pipeBlock = tblHdr('Pipework / Installation Checks', 'SATISFACTORY /<br>PASS', 72) + tblWrap(pipeTableRows);

  const sHdr = t => `<div style="font-size:.67rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#fff;background:${NAVY};padding:4px 8px;border-radius:3px;margin:8px 0 5px">${t}</div>`;
  const isDraft = r.status !== 'completed';
  const wmDiv = isDraft ? `<div style="opacity:.06;pointer-events:none;position:absolute;top:50%;left:50%;transform:translate(-50%,-50%) rotate(-30deg);font-size:80px;font-weight:900;color:${NAVY};white-space:nowrap;user-select:none">DRAFT</div>` : '';

  const css = `${certFontCss()}
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:'DM Sans',Arial,sans-serif;background:#d1d5db;padding:16px;display:flex;flex-direction:column;gap:12px;align-items:center}
    .a4{background:#fff;width:794px;min-height:1123px;padding:20px 24px;box-sizing:border-box;color:#000;font-size:.7rem;display:flex;flex-direction:column;position:relative;box-shadow:0 2px 8px rgba(0,0,0,.18)}
    .a4-topbar{display:flex;justify-content:space-between;background:#fef9f0;border:1px solid #e2cfa0;padding:4px 10px;font-size:.72rem;font-weight:600;margin-bottom:6px;border-radius:3px}
    .a4-box{border:1px solid #e2cfa0;border-radius:4px;padding:8px 10px;background:#fffdf7}
    .a4-key{font-size:.67rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#94a3b8;margin-bottom:3px}
    .a4-val{font-size:.85rem;color:#1e293b;white-space:pre-line;font-weight:500}
    .a4-foot{margin-top:auto;padding-top:8px;border-top:1px solid #e2cfa0;font-size:.62rem;color:#64748b}`;

  const pageHTML = `<div class="a4">${wmDiv}
    <div class="a4-topbar"><div><strong>Date:</strong> ${esc(fd(r.cert_date))}</div><div><strong>Ref:</strong> ${esc(r.ref_number) || '—'}</div></div>
    <div style="display:flex;gap:14px;align-items:center;border-bottom:3px solid ${NAVY};padding-bottom:11px;margin-bottom:10px">
      <div style="width:130px;height:50px;display:flex;align-items:center;justify-content:center;flex-shrink:0;background:${NAVY};border-radius:4px;padding:6px">${logoHTML}</div>
      <div style="flex:1">
        <div style="font-size:22px;font-weight:900;color:${NAVY};font-family:'DM Sans',Arial,sans-serif">${esc(coName)}</div>
        <div style="font-size:.72rem;font-weight:800;text-transform:uppercase;letter-spacing:1.2px;margin-top:3px;color:${AMBER}">GAS SAFETY RECORD — CP12 (LANDLORD)</div>
      </div>
      <div style="text-align:right;flex-shrink:0">
        <div style="background:${isDraft ? '#f59e0b' : AMBER};color:#fff;padding:4px 12px;border-radius:20px;font-size:.72rem;font-weight:700;display:inline-block">${isDraft ? 'DRAFT' : 'COMPLETED'}</div>
        ${r.next_check_date ? `<div style="font-size:.67rem;margin-top:4px;color:#92400e;font-weight:700">Next due: ${esc(fd(r.next_check_date))}</div>` : ''}
      </div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:8px">
      <div class="a4-box"><div class="a4-key">Property Address</div><div class="a4-val" style="font-weight:600">${addrHtml || '—'}</div></div>
      <div class="a4-box"><div class="a4-key">Landlord / Client</div><div class="a4-val">${esc(r.landlord_address || '—')}</div></div>
      <div class="a4-box"><div class="a4-key">Engineer</div><div class="a4-val" style="font-weight:700">${esc(eng)}</div>${r.gas_safe_no ? `<div style="font-size:.67rem;margin-top:3px;color:#94a3b8">Gas Safe No: <strong style="color:${AMBER}">${esc(r.gas_safe_no)}</strong></div>` : ''}${r.engineer_licence_no ? `<div style="font-size:.67rem;margin-top:2px;color:#94a3b8">Licence: <strong style="color:#1e293b">${esc(r.engineer_licence_no)}</strong></div>` : ''}${r.business_address ? `<div style="font-size:.67rem;margin-top:4px;padding-top:4px;border-top:1px solid #e2cfa0;color:#64748b">${esc(r.business_address)}</div>` : ''}${r.business_phone ? `<div style="font-size:.67rem;color:#64748b">Tel: ${esc(r.business_phone)}</div>` : ''}${r.business_email ? `<div style="font-size:.67rem;color:#64748b">${esc(r.business_email)}</div>` : ''}</div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:4px">
      <div>${defBlock}</div>
      <div>${pipeBlock}</div>
    </div>
    ${sHdr('Gas Appliances')}${appsHTML}
    ${r.work_details ? sHdr('Work Carried Out') + `<p style="font-size:.72rem;color:#475569;line-height:1.5;margin-bottom:6px">${esc(r.work_details)}</p>` : ''}
    ${r.remedial_action ? sHdr('Remedial Action Required') + `<p style="font-size:.72rem;color:#475569;line-height:1.5;margin-bottom:6px">${esc(r.remedial_action)}</p>` : ''}
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px">
      <div class="a4-box" style="display:flex;align-items:center;justify-content:space-between;gap:8px;overflow:hidden"><div style="min-width:0;flex:1"><div class="a4-key">Issued By</div><div class="a4-val" style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.sig_issued_name || eng)}</div></div><div style="text-align:center;border-left:1px solid #e2cfa0;padding-left:8px;flex-shrink:0;min-width:0"><div class="a4-key" style="margin-bottom:2px">Engg Sign</div>${r.sig_issued_image ? `<img src="${esc(r.sig_issued_image)}" style="height:38px;max-width:90px;object-fit:contain;display:block">` : `<div style="width:60px;height:38px;border-bottom:1px solid #d1c5a0"></div>`}</div></div>
      <div class="a4-box" style="display:flex;align-items:center;justify-content:space-between;gap:8px;overflow:hidden"><div style="min-width:0;flex:1"><div class="a4-key">Received By</div><div class="a4-val" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.sig_received_name || '—')}</div></div><div style="text-align:center;border-left:1px solid #e2cfa0;padding-left:8px;flex-shrink:0;min-width:0"><div class="a4-key" style="margin-bottom:2px">Engg Sign</div>${r.sig_received_image ? `<img src="${esc(r.sig_received_image)}" style="height:38px;max-width:90px;object-fit:contain;display:block">` : `<div style="width:60px;height:38px;border-bottom:1px solid #d1c5a0"></div>`}</div></div>
    </div>
    ${coAddr ? `<div style="font-size:.67rem;color:#94a3b8;margin-top:6px">${esc(coAddr)}</div>` : ''}
    <div class="a4-foot">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px">
        <div>${[coPhone ? `📞 ${esc(coPhone)}` : '', coEmail ? `✉ ${esc(coEmail)}` : '', coWeb ? `🌐 ${esc(coWeb)}` : ''].filter(Boolean).join(' &nbsp;·&nbsp; ')}</div>
        <div style="color:#b45309;font-weight:700">Gas Safety (Installation &amp; Use) Regulations 1998</div>
      </div>
    </div>
  </div>`;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${css}</style></head><body>${pageHTML}</body></html>`;
}

function _buildGasPreviewHTML(r) {
  const esc = s => (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const fd = s => { if (!s) return '—'; const p = String(s).split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s; };
  const apps = r.appliances || [];
  const defs = (r.defects || []).filter(d => d && d.description && d.description.trim() && d.description.trim().toLowerCase() !== 'n/a');
  const pipework = r.pipework || [];
  const pipeLabels = ['Gas Tightness Test', 'Standing / Working Pressure', 'Gas Installation Visual Check', 'Meter / Governor Condition', 'Emergency Control Accessible'];
  const appsHtml = apps.length ? apps.map((a, i) => {
    const mainFields = [['Make',a.make],['Model',a.model],['Op. Pressure',a.op_pressure],['Flue Type',a.flue_type],['Safety Devices',a.safety_devices],['Ventilation',a.ventilation],['Visual Condition',a.visual_condition],['Flue Flow',a.flue_flow],['Combustion',a.combustion],['Owned by Landlord',a.ownership],['Inspected',a.inspected],['Serviced',a.serviced]].filter(([,v])=>v&&String(v).trim()&&String(v).trim().toLowerCase()!=='n/a');
    const safeY = a.safe_to_use==='Yes'||a.safe_to_use==='✓', safeN = a.safe_to_use==='No'||a.safe_to_use==='✕';
    const safeColor = safeY?'#16a34a':safeN?'#dc2626':'#475569', safeBg = safeY?'#dcfce7':safeN?'#fee2e2':'#f1f5f9';
    return `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px;margin-bottom:8px"><div style="font-weight:700;font-size:13px;color:#1e3a5f;margin-bottom:10px">Appliance ${i+1}: ${esc(a.type||'—')} — ${esc(a.location||'—')}</div>${mainFields.length?`<div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 16px;font-size:12px;margin-bottom:8px">${mainFields.map(([l,v])=>`<div><span style="color:#64748b">${l}:</span> <strong style="color:#1e293b">${esc(v)}</strong></div>`).join('')}</div>`:''}<div style="padding:7px 10px;border-radius:6px;font-size:12px;font-weight:700;color:${safeColor};background:${safeBg};margin-bottom:8px">Safe to Use: ${esc(a.safe_to_use||'—')}</div><div style="background:#fefce8;border:1px solid #fde68a;border-radius:6px;padding:8px;display:flex;gap:20px;font-size:12px">${[['CO Alarm Fitted',a.co_alarm_fitted],['In Date',a.co_alarm_in_date],['Tested',a.co_alarm_test]].map(([l,v])=>`<div><div style="font-size:10px;font-weight:700;color:#92400e;text-transform:uppercase;margin-bottom:2px">${l}</div><strong style="color:#1e293b">${esc(v||'—')}</strong></div>`).join('')}</div></div>`;
  }).join('') : '<p style="color:#94a3b8;font-size:13px;padding:8px 0">No appliances recorded</p>';
  const defsHtml = defs.length ? defs.map((d, i) => `
    <div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:6px;padding:10px;margin-bottom:6px">
      <div style="font-size:11px;font-weight:700;color:#c2410c">Defect ${i+1}${d.warning_type&&d.warning_type!=='N/A'?' — '+esc(d.warning_type):''}</div>
      <div style="font-size:12px;color:#1e293b;margin-top:4px">${esc(d.description||d.text||'—')}</div>
    </div>`).join('') : '';
  const pipeHtml = pipework.map((val, i) => `<tr><td style="font-size:12px;color:#64748b;padding:3px 8px 3px 0;width:60%">${esc(pipeLabels[i]||'')}</td><td style="font-size:12px;font-weight:700;color:${val==='PASS'||val==='✓'?'#16a34a':val==='FAIL'||val==='✕'?'#dc2626':'#475569'}">${esc(val||'N/A')}</td></tr>`).join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
  <style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:Arial,sans-serif;background:#f1f5f9;padding:16px;color:#1e293b}.cert{background:#fff;border-radius:10px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,.1)}.hdr{background:#1e3a5f;color:#fff;padding:16px 20px;display:flex;justify-content:space-between;align-items:flex-start}.body{padding:16px 20px}.row3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:14px}.ibox{background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px}.ilbl{font-size:10px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#1e3a5f;margin-bottom:8px}.irow{font-size:12px;color:#64748b;margin-bottom:3px}.stitle{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#1e3a5f;margin:14px 0 8px;padding-bottom:4px;border-bottom:2px solid #1e3a5f}</style></head><body>
  <div class="cert">
    <div class="hdr">
      <div>
        <div style="font-size:11px;font-weight:700;letter-spacing:.04em;opacity:.8">LANDLORD GAS SAFETY CERTIFICATE — CP12</div>
        <div style="font-size:20px;font-weight:900;margin-top:4px">${esc(r.ref_number||'DRAFT')}</div>
        <div style="font-size:12px;margin-top:6px;opacity:.85">${esc(r.install_address||'No address')}</div>
      </div>
      <div style="text-align:right">
        <div style="background:${r.status==='completed'?'#16a34a':'#f59e0b'};padding:4px 10px;border-radius:20px;font-size:11px;font-weight:700;display:inline-block">${r.status==='completed'?'COMPLETED':'DRAFT'}</div>
        <div style="font-size:11px;margin-top:8px;opacity:.85">Issued: ${fd(r.cert_date)}</div>
        <div style="font-size:11px;opacity:.85">Next: ${fd(r.next_check_date)}</div>
      </div>
    </div>
    <div class="body">
      <div class="row3">
        <div class="ibox"><div class="ilbl">Property</div><div class="irow">${esc(r.install_address||'—')}</div>${r.install_postcode?`<div class="irow">${esc(r.install_postcode)}</div>`:''}</div>
        <div class="ibox"><div class="ilbl">Landlord / Client</div><div class="irow">${esc(r.landlord_address||'—')}</div>${r.landlord_postcode?`<div class="irow">${esc(r.landlord_postcode)}</div>`:''}</div>
        <div class="ibox"><div class="ilbl">Engineer</div><div class="irow"><strong>${esc(r.engineer||r.sig_issued_name||'—')}</strong></div>${r.gas_safe_no?`<div class="irow">Gas Safe: <strong>${esc(r.gas_safe_no)}</strong></div>`:''} ${r.engineer_licence_no?`<div class="irow">Licence: <strong>${esc(r.engineer_licence_no)}</strong></div>`:''} ${r.business_address?`<div class="irow" style="margin-top:5px;padding-top:5px;border-top:1px solid #e2e8f0">${esc(r.business_address)}</div>`:''} ${r.business_phone?`<div class="irow">Tel: ${esc(r.business_phone)}</div>`:''} ${r.business_email?`<div class="irow" style="font-size:11px">${esc(r.business_email)}</div>`:''}</div>
      </div>
      ${pipework.length?`<div class="stitle">Pipework / Installation Checks</div><table style="width:100%;margin-bottom:10px"><tbody>${pipeHtml}</tbody></table>`:''}
      <div class="stitle">Appliances</div>${appsHtml}
      ${defs.length?`<div class="stitle">Defects / Notices Issued</div>${defsHtml}`:''}
      ${r.work_details?`<div class="stitle">Work Carried Out</div><p style="font-size:12px;color:#475569;line-height:1.5">${esc(r.work_details)}</p>`:''}
      ${r.remedial_action?`<div class="stitle">Remedial Action Required</div><p style="font-size:12px;color:#475569;line-height:1.5;margin-top:14px">${esc(r.remedial_action)}</p>`:''}
      <div style="display:flex;gap:10px;margin-top:16px;flex-wrap:wrap">
        ${r.sig_issued_name?`<div style="flex:1;min-width:120px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px"><div style="font-size:10px;font-weight:700;text-transform:uppercase;color:#1e3a5f;letter-spacing:.06em;margin-bottom:6px">Issued By</div><div style="font-size:12px;font-weight:600">${esc(r.sig_issued_name)}</div></div>`:''}
        ${r.sig_received_name?`<div style="flex:1;min-width:120px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px"><div style="font-size:10px;font-weight:700;text-transform:uppercase;color:#1e3a5f;letter-spacing:.06em;margin-bottom:6px">Received By</div><div style="font-size:12px;font-weight:600">${esc(r.sig_received_name)}</div></div>`:''}
      </div>
    </div>
  </div>
  </body></html>`;
}

function _gasApplyIfrScale(scale) {
  var ifr = document.getElementById('gas-hist-iframe');
  if (!ifr) return;
  var s = Math.max(0.2, Math.min(2.5, scale));
  var certW = 794;
  var contentH = 800;
  try { contentH = Math.max(400, ifr.contentDocument.documentElement.scrollHeight); } catch(e) {}
  ifr.style.width = certW + 'px';
  ifr.style.height = contentH + 'px';
  ifr.style.transformOrigin = '0 0';
  ifr.style.transform = 'scale(' + s + ')';
  ifr.style.marginRight = '-' + Math.round(certW * (1 - s)) + 'px';
  ifr.style.marginBottom = '-' + Math.round(contentH * (1 - s)) + 'px';
  window._gasScale = s;
  var pct = document.getElementById('gas-hist-zoom-pct');
  if (pct) pct.textContent = Math.round(s * 100) + '%';
}

export function gasZoomIn() { _gasApplyIfrScale((window._gasScale || 0.7) + 0.05); }
export function gasZoomOut() { _gasApplyIfrScale((window._gasScale || 0.7) - 0.05); }

export function gasShowPreview(idx) {
  var r = _gasFiltered[idx]; if (!r) return;
  window._gasHistRec = r;
  var empty = document.getElementById('gas-hist-empty');
  var active = document.getElementById('gas-hist-active');
  var toolbar = document.getElementById('gas-hist-toolbar');
  var ifr = document.getElementById('gas-hist-iframe');
  if (!ifr) { loadGasForm(r.id); return; }
  if (empty) empty.style.display = 'none';
  if (active) active.style.display = 'block';
  var isAdm = state.currentProfile?.role === 'admin';
  var ref = escHtml(r.ref_number || '—');
  var addr = escHtml(r.install_address || '');
  toolbar.innerHTML = '<span style="flex:1;font-size:12px;font-weight:600;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'
    + ref + (addr ? ' &mdash; ' + addr : '') + '</span>'
    + _ibtn('Download PDF', 'fa-download', "openGasPDF('" + r.id + "')")
    + _ibtn('Email', 'fa-envelope', "emailCP12FromList('" + r.id + "')")
    + (isAdm ? _ibtn('Edit', 'fa-pen', "loadGasForm('" + r.id + "')") : '')
    + (isAdm ? _ibtn('Delete', 'fa-trash', "deleteGas('" + r.id + "')", true) : '');
  var html = _buildGasCertHTML(r);
  var blob = new Blob([html], {type: 'text/html'});
  if (ifr._blobUrl) URL.revokeObjectURL(ifr._blobUrl);
  var blobUrl = URL.createObjectURL(blob);
  ifr._blobUrl = blobUrl;
  ifr.onload = function() {
    try {
      var panel = document.getElementById('gas-hist-panel');
      var panelW = panel ? Math.max(300, panel.clientWidth - 2) : 794;
      var base = Math.min(1, panelW / 794) * 0.9;
      _gasApplyIfrScale(base);
    } catch(e) {}
  };
  ifr.src = blobUrl;
  document.querySelectorAll('[data-gas-idx]').forEach(function(c) { c.style.outline = 'none'; c.style.background = ''; });
  var card = document.querySelector('[data-gas-idx="' + idx + '"]');
  if (card) { card.style.outline = '2px solid var(--primary,#0e4d33)'; card.style.background = 'rgba(14,77,51,.06)'; }
}
