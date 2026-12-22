// ========== PAT - FORM MODULE ==========
// Extracted from index.html (lines 3631-3975, 4115-4185, 4484-4524, 4525-4548)

import { sb } from '../../lib/supabase.js';
import { getSetting } from '../../lib/settings.js';
import { toast, showOverlay, hideOverlay, openModal, closeModal, _softDelete, confirm2 } from '../../lib/utils.js';
import { buildCertRefSeq, NO_NUMBER } from '../_core/refgen.js';
import { dupBeforeIssue, dupResetCheck } from '../_core/duplicates.js';
import { state } from '../../lib/state.js';
import { idbEnqueue, idbPatchById, refreshSyncBadge, mustKeepOnDevice } from '../../lib/offline.js';
import { navigate } from '../../nav/navigation.js';
import { attachAddressAutocomplete } from '../../lib/address-autocomplete.js';
import { dueIso, validIso, todayIso } from '../../lib/date-rules.js';
// TODO: import _attachPATFormAC from its own module once extracted
// TODO: import _dirCerts, _autoSaveDirAfterCert from their respective modules

// ─── Module-level state ───────────────────────────────
export let patApps = [];
export let patCurrentBaseRef = '';
let _offlineQueueId = null;
let _serialLookup = null;
let autoCapEnabled = localStorage.getItem('ohm_autocap') !== 'off';
let _patDirProps = null;

// ─── Helpers ──────────────────────────────────────────
export function patGe(id) { return document.getElementById(id); }
export function patGv(id) { const e = patGe(id); return e ? e.value : ''; }
export function patEsc(s) { return (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
export function patFd(d) { if (!d) return '—'; const p = d.split('-'); if (p.length === 3) return p[2] + '/' + p[1] + '/' + p[0]; return d; }
export function patCalcNext(dateStr, months) {
  const iso = String(dateStr || '').slice(0, 10);   // a stored date may carry a time after it
  if (!validIso(iso)) return '';
  return dueIso(iso, parseInt(months) || 12);   // worked out on the calendar day, not on a UTC time that the clocks changing can move
}
export function patWrapTxt(text, maxCh) {
  if (!text) return '';
  const words = text.split(' '); let line = '', out = [];
  words.forEach(w => { if ((line + ' ' + w).trim().length <= maxCh) { line = (line + ' ' + w).trim(); } else { if (line) out.push(line); line = w; } });
  if (line) out.push(line); return out.join('\n');
}

// ─── Smart Ref helpers (internal) ────────────────────
function _pcScore(pc) { let s = 0; for (const ch of (pc || '').replace(/\s/g, '').toUpperCase()) { if (ch >= 'A' && ch <= 'Z') s += ch.charCodeAt(0) - 64; else if (ch >= '0' && ch <= '9') s += parseInt(ch); } return s; }
function _extractPC(addr) { const m = (addr || '').match(/\b([A-Z]{1,2}\d{1,2}[A-Z]?\s*\d[A-Z]{2})\b/i); return m ? m[1].replace(/\s/g, '').toUpperCase() : ''; }
function _refAddrPart(addr) {
  let a = (addr || '').replace(/\b[A-Z]{1,2}\d{1,2}[A-Z]?\s*\d[A-Z]{2}\b/gi, '').replace(/,?\s*$/, '').replace(/\s+/g, ' ').trim().toUpperCase();
  const tokens = a.split(/[\s,]+/).filter(Boolean);
  if (!tokens.length) return '';
  if (/^\d/.test(tokens[0])) { return tokens.slice(0, 3).join(' '); }
  const doorIdx = tokens.findIndex(t => /^\d/.test(t));
  if (doorIdx === -1) return tokens.slice(0, 3).join(' ');
  return tokens.slice(0, doorIdx + 3).join(' ');
}
function _refSettings(type) {
  if (type === 'pat') {
    return {
      prefix: (getSetting('pat_ref_prefix', 'PAT') || 'PAT').toUpperCase(),
      startN: parseInt(getSetting('pat_ref_start', '1')) || 1
    };
  }
  if (type === 'el') {
    return {
      prefix: (getSetting('el_ref_prefix', 'EL') || 'EL').toUpperCase(),
      startN: parseInt(getSetting('el_ref_start', '1001')) || 1001
    };
  }
  return {
    prefix: (getSetting('gas_ref_prefix', getSetting('ref_prefix', 'OHM')) || 'OHM').toUpperCase(),
    startN: parseInt(getSetting('gas_ref_start', getSetting('ref_start', '210'))) || 210
  };
}

export function updatePatRef() {
  const el = patGe('pat-ref');
  if (!el || el.dataset.manual === 'true') return;
  const addr = (patGv('pat-addr1') || patGv('pat-addr') || '').trim();
  if (!addr) return;
  const pc = (patGv('pat-postcode') || '').trim();
  const { prefix, startN } = _refSettings('pat');
  const yy = String(new Date().getFullYear()).slice(-2);
  const score = _pcScore(pc || _extractPC(addr));
  const addrPart = _refAddrPart(addr);
  // Never show a made-up number: the field stays empty until the next free one is known
  const serial = state._cachedNextPATSerial;
  el.placeholder = navigator.onLine ? 'Generating…' : 'Number given on upload';
  el.value = serial ? `${prefix}${serial}${yy}${score} / ${addrPart}` : '';
  if (!serial && navigator.onLine && !_serialLookup) {
    _serialLookup = buildCertRefSeq(addr, pc, 'pat').then(({ baseRef }) => {
      const n = parseInt((baseRef || '').replace(/[^0-9]/g, '')) || startN;
      state._cachedNextPATSerial = n;
      updatePatRef();
    }).catch(() => {}).finally(() => { _serialLookup = null; });
  }
  doPatPreview();
}

// ─── Dynamic import proxy to break circular dependency with pdf.js ──
export function doPatPreview() {
  state._patDirty = true;
  import('./pdf.js').then(m => m.doPatPreview());
}

// ─── Appliance rows ──────────────────────────────────
export function addPATRow(data = null) {
  let nextId = '';
  if (!data && patApps.length) {
    for (let _k = patApps.length - 1; _k >= 0; _k--) {
      const m = (patApps[_k].assetId || '').match(/^(.*?)(\d+)$/);
      if (m) { nextId = m[1] + String(parseInt(m[2], 10) + 1).padStart(m[2].length, '0'); break; }
    }
  }
  const today = patGv('pat-date') || todayIso();
  // A new appliance follows the dates chosen at the start of the report
  const periodMonths = patGv('pat-period') || getSetting('pat_period', '12');
  const period = periodMonths + ' Months';
  const a = data || {
    id: Date.now().toString(36) + Math.random().toString(36).substr(2, 4),
    assetId: nextId, description: '',
    testInstrument: getSetting('pat_default_instrument', ''),
    date: today, retestPeriod: period,
    nextTest: patGv('pat-expiry') || patCalcNext(today, periodMonths),
    result: 'Pass'
  };
  patApps.push(a);
  _appendPATRow(patApps.length - 1);
  updatePatRef();
}

function _appendPATRow(i) {
  const tbody = patGe('pat-app-body'); if (!tbody) return;
  const a = patApps[i]; if (!a) return;
  const tr = document.createElement('tr');
  tr.innerHTML =
    `<td><input class="pat-ti" id="pat-a${i}" value="${patEsc(a.assetId)}" onchange="patUpd(${i},'assetId',this.value)" placeholder="A001"></td>`
    + `<td><textarea class="pat-ti" id="pat-d${i}" style="height:auto;min-height:28px;resize:none;overflow:hidden;width:100%;box-sizing:border-box" onchange="patUpd(${i},'description',this.value)" oninput="liveCapitalize(this);patAutoH(this)" onkeydown="patDTab(event,${i})">${patEsc(a.description)}</textarea></td>`
    + `<td class="pac-extra"><input class="pat-ti" id="pat-i${i}" value="${patEsc(a.testInstrument)}" onchange="patUpd(${i},'testInstrument',this.value)"></td>`
    + `<td class="pac-extra"><input type="date" class="pat-ti" id="pat-t${i}" value="${patEsc(a.date)}" onchange="patUpdDate(${i},this.value)"></td>`
    + `<td class="pac-extra"><select class="pat-ts" id="pat-p${i}" onchange="patUpdPer(${i},this.value)">${['3', '6', '12', '24', '48'].map(n => `<option value="${n} Months"${a.retestPeriod === n + ' Months' ? ' selected' : ''}>${n}m</option>`).join('')}</select></td>`
    + `<td class="pac-extra"><input type="date" class="pat-ti" value="${patEsc(a.nextTest)}" readonly style="opacity:.45;cursor:default;"></td>`
    + `<td style="text-align:center"><button type="button" id="pat-r${i}" class="pat-result-pill ${a.result === 'Fail' ? 'fail' : 'pass'}" onclick="patToggleResult(${i})" title="Click to toggle Pass / Fail">${a.result === 'Fail' ? '✕ Fail' : '✓ Pass'}</button></td>`
    + `<td><div class="row-actions"><button type="button" class="btn-insert-row" title="Insert row below" onclick="insertPATRow(${i})">+</button><button type="button" class="btn-remove-row" title="Delete row" onclick="delPATRow(${i})">✕</button></div></td>`;
  tbody.appendChild(tr);
  setTimeout(() => { const d = patGe('pat-d' + i); if (d) { patAutoH(d); d.focus(); } }, 0);
  const sum = patGe('pat-app-sum');
  if (sum) { const p = patApps.filter(r => r.result === 'Pass').length, f = patApps.filter(r => r.result === 'Fail').length, t = patApps.length; sum.textContent = t + ' item' + (t !== 1 ? 's' : '') + ' · ' + p + ' Pass / ' + f + ' Fail'; }
}

export function renderPATRows(opts = {}) {
  const tbody = patGe('pat-app-body'); if (!tbody) return;
  tbody.innerHTML = '';
  patApps.forEach((a, i) => {
    const tr = document.createElement('tr');
    tr.innerHTML =
      `<td><input class="pat-ti" id="pat-a${i}" value="${patEsc(a.assetId)}" onchange="patUpd(${i},'assetId',this.value)" placeholder="A001"></td>`
      + `<td><textarea class="pat-ti" id="pat-d${i}" style="height:auto;min-height:28px;resize:none;overflow:hidden;width:100%;box-sizing:border-box" onchange="patUpd(${i},'description',this.value)" oninput="liveCapitalize(this);patAutoH(this)" onkeydown="patDTab(event,${i})">${patEsc(a.description)}</textarea></td>`
      + `<td class="pac-extra"><input class="pat-ti" id="pat-i${i}" value="${patEsc(a.testInstrument)}" onchange="patUpd(${i},'testInstrument',this.value)"></td>`
      + `<td class="pac-extra"><input type="date" class="pat-ti" id="pat-t${i}" value="${patEsc(a.date)}" onchange="patUpdDate(${i},this.value)"></td>`
      + `<td class="pac-extra"><select class="pat-ts" id="pat-p${i}" onchange="patUpdPer(${i},this.value)">${['3', '6', '12', '24', '48'].map(n => `<option value="${n} Months"${a.retestPeriod === n + ' Months' ? ' selected' : ''}>${n}m</option>`).join('')}</select></td>`
      + `<td class="pac-extra"><input type="date" class="pat-ti" value="${patEsc(a.nextTest)}" readonly style="opacity:.45;cursor:default;"></td>`
      + `<td style="text-align:center"><button type="button" id="pat-r${i}" class="pat-result-pill ${a.result === 'Fail' ? 'fail' : 'pass'}" onclick="patToggleResult(${i})" title="Click to toggle Pass / Fail">${a.result === 'Fail' ? '✕ Fail' : '✓ Pass'}</button></td>`
      + `<td><div class="row-actions"><button type="button" class="btn-insert-row" title="Insert row below" onclick="insertPATRow(${i})">+</button><button type="button" class="btn-remove-row" title="Delete row" onclick="delPATRow(${i})">✕</button></div></td>`;
    tbody.appendChild(tr);
  });
  setTimeout(() => { document.querySelectorAll('#pat-app-body textarea').forEach(patAutoH); }, 0);
  if (opts.focusDesc !== undefined) { setTimeout(() => { const d = patGe('pat-d' + opts.focusDesc); if (d) d.focus(); }, 0); }
  const sum = patGe('pat-app-sum');
  if (sum) { const p = patApps.filter(a => a.result === 'Pass').length, f = patApps.filter(a => a.result === 'Fail').length, t = patApps.length; sum.textContent = t + ' item' + (t !== 1 ? 's' : '') + ' · ' + p + ' Pass / ' + f + ' Fail'; }
}

export function patUpd(i, f, v) { if (patApps[i]) patApps[i][f] = v; doPatPreview(); updatePatSidePanel(); }
export function togglePatExtraCols() {
  const tbl = document.getElementById('pat-app-table');
  if (!tbl) return;
  const isCompact = tbl.classList.toggle('pat-cols-compact');
  const btn = document.getElementById('pat-extra-btn');
  if (btn) btn.innerHTML = isCompact ? '<i class="fa-solid fa-eye"></i> Show Details' : '<i class="fa-solid fa-eye-slash"></i> Hide Details';
}
export function patDTab(e, i) {
  if (e.key !== 'Tab' || e.shiftKey) return;
  e.preventDefault();
  patUpd(i, 'description', e.target.value);
  const aEl = patGe('pat-a' + i);
  if (aEl && aEl.value !== patApps[i].assetId) patUpd(i, 'assetId', aEl.value);
  if (i === patApps.length - 1) {
    addPATRow();
  } else if (!patApps[i + 1].assetId) {
    const _m = (patApps[i].assetId || '').match(/^(.*?)(\d+)$/);
    if (_m) { const _nid = _m[1] + String(parseInt(_m[2], 10) + 1).padStart(_m[2].length, '0'); patApps[i + 1].assetId = _nid; const _na = patGe('pat-a' + (i + 1)); if (_na) _na.value = _nid; }
  }
  setTimeout(() => { const d = patGe('pat-d' + (i + 1)); if (d) d.focus(); }, 30);
}
export function patUpdDate(i, v) { if (!patApps[i]) return; patApps[i].date = v; patApps[i].nextTest = patCalcNext(v, parseInt(patApps[i].retestPeriod)); const _nd = patGe('pat-t' + i)?.closest('tr')?.cells[5]?.querySelector('input'); if (_nd) _nd.value = patApps[i].nextTest || ''; doPatPreview(); }
export function patUpdPer(i, v) { if (!patApps[i]) return; patApps[i].retestPeriod = v; patApps[i].nextTest = patCalcNext(patApps[i].date, parseInt(v)); const _nd = patGe('pat-t' + i)?.closest('tr')?.cells[5]?.querySelector('input'); if (_nd) _nd.value = patApps[i].nextTest || ''; doPatPreview(); }
export function patDateChanged(v) {
  if (!v) return;
  const expEl = patGe('pat-expiry');
  if (expEl && !expEl.value) {
    const d = new Date(v); d.setDate(d.getDate() + 364);
    expEl.value = d.toISOString().split('T')[0];
  }
  doPatPreview();
}
export function applyPATDatesToAll() {
  const testDate = patGv('pat-date');
  const expiry = patGv('pat-expiry');
  if (!testDate && !expiry) { alert('Please set a Test Date first.'); return; }
  if (!patApps.length) { alert('No appliances to apply to.'); return; }
  // When the next date comes from a period (12 months and so on), the appliances take that period too
  const per = parseInt(patGv('pat-period')) || 0;
  const byPeriod = [3, 6, 12, 24, 48].includes(per) && !!testDate && expiry === patCalcNext(testDate, per);
  patApps.forEach(a => {
    if (testDate) a.date = testDate;
    if (byPeriod) a.retestPeriod = per + ' Months';
    if (expiry) a.nextTest = expiry;
    else if (testDate) a.nextTest = patCalcNext(testDate, parseInt(a.retestPeriod));
  });
  renderPATRows(); doPatPreview();
  window.pwRefreshApply?.();
  const msg = `Applied${testDate ? ' test date ' + patFd(testDate) : ''}${expiry && testDate ? ' and' : ''}${expiry ? ' expiry ' + patFd(expiry) : ''}  to ${patApps.length} appliance${patApps.length !== 1 ? 's' : ''}.`;
  toast(msg, 'success', 3000);
}
export function applyPatHeaderDate(v) { patDateChanged(v); }
export function delPATRow(i) { patApps.splice(i, 1); renderPATRows(); updatePatRef(); doPatPreview(); }
export function patToggleResult(i) {
  if (!patApps[i]) return;
  patApps[i].result = patApps[i].result === 'Fail' ? 'Pass' : 'Fail';
  const btn = document.getElementById('pat-r' + i);
  if (btn) {
    const isFail = patApps[i].result === 'Fail';
    btn.className = 'pat-result-pill ' + (isFail ? 'fail' : 'pass');
    btn.textContent = isFail ? '✕ Fail' : '✓ Pass';
  }
  doPatPreview(); updatePatSidePanel();
}
export function insertPATRow(afterIndex) {
  const prev = patApps[afterIndex] || {};
  const m = (prev.assetId || '').match(/^(.*?)(\d+)$/);
  const nextId = m ? m[1] + String(parseInt(m[2], 10) + 1).padStart(m[2].length, '0') : '';
  patApps.splice(afterIndex + 1, 0, { assetId: nextId, description: '', testInstrument: prev.testInstrument || getSetting('pat_default_instrument', ''), date: prev.date || '', retestPeriod: prev.retestPeriod || '12 Months', nextTest: '', result: 'Pass' });
  renderPATRows({ focusDesc: afterIndex + 1 });
  updatePatRef();
  state._patDirty = true;
  doPatPreview();
}
export function clearPATForm() { if (!confirm('Clear all form data?')) return; newPAT(); }

export function populatePATForm(r) {
  patCurrentBaseRef = r.base_ref || (r.ref_number || '').split(' / ')[0].replace(/\d+$/, '').trim();
  const refEl = patGe('pat-ref');
  refEl.value = r.ref_number || '';
  // A draft's automatic number was only a preview, so completing it takes the next free one
  const preview = r.status !== 'completed' && (!r.ref_number || new RegExp(`^${_refSettings('pat').prefix}\\d+( / |$)`).test(r.ref_number));
  refEl.dataset.manual = preview ? 'false' : 'true';
  patGe('pat-status').value = r.status || 'draft';
  patGe('pat-date').value = r.test_date || '';
  const firstNext = (r.appliances && r.appliances[0]) ? r.appliances[0].nextTest || r.appliances[0].next_test : '';
  const expEl = patGe('pat-expiry'); if (expEl) expEl.value = firstNext || '';
  const perEl = patGe('pat-period');
  if (perEl) perEl.value = String(parseInt((r.appliances && r.appliances[0] && (r.appliances[0].retestPeriod || r.appliances[0].retest_period)) || getSetting('pat_period', '12')) || 12);
  patGe('pat-eng').value = r.engineer || '';
  patGe('pat-landlord').value = r.landlord_name || '';
  const _cla = (r.landlord_address || '').split('\n');
  const _cla1 = patGe('pat-cl-addr1'); if (_cla1) _cla1.value = _cla[0] || '';
  const _cla2 = patGe('pat-cl-addr2'); if (_cla2) _cla2.value = _cla[1] || '';
  const _clTown = patGe('pat-cl-town'); if (_clTown) _clTown.value = _cla[2] || '';
  const _clPc = patGe('pat-cl-postcode'); if (_clPc) _clPc.value = _cla[3] || '';
  patGe('pat-agency').value = r.agency_name || '';
  patGe('pat-agency-addr').value = r.agency_address || '';
  const _fa = (r.property_address || '').trim(), _fl = _fa.split('\n');
  const _ukPc = /^[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}$/i;
  if (_fl.length > 1 && _ukPc.test(_fl[_fl.length - 1].trim())) { patGe('pat-postcode').value = _fl[_fl.length - 1].trim().toUpperCase(); patGe('pat-addr').value = _fl.slice(0, -1).join('\n'); }
  else { patGe('pat-addr').value = _fa; patGe('pat-postcode').value = ''; }
  // Split assembled address into visible line inputs
  { const _ls = (patGe('pat-addr')?.value || '').split('\n'); const _a1=patGe('pat-addr1'),_a2=patGe('pat-addr2'),_a3=patGe('pat-addr3'); if(_a1)_a1.value=_ls[0]||''; if(_a2)_a2.value=_ls[1]||''; if(_a3)_a3.value=_ls[2]||''; }
  patGe('pat-phone').value = r.phone_number || '';
  patGe('pat-email').value = r.email_address || '';
  const _pinEl = patGe('pat-internal-notes'); if (_pinEl) _pinEl.value = r.internal_notes || '';
  patApps.splice(0, patApps.length, ...(r.appliances || []).map(a => ({
    id: a.id || Date.now().toString(36),
    assetId: a.assetId || a.asset_id || '',
    description: a.description || '',
    testInstrument: a.testInstrument || a.test_instrument || a.instrument || '',
    date: a.date || r.test_date || '',
    retestPeriod: (() => { const _rp = a.retestPeriod || a.retest_period || '12 Months'; return /^\d+$/.test(_rp.trim()) ? _rp.trim() + ' Months' : _rp; })(),
    nextTest: (() => { const _d = a.date || r.test_date || ''; const _p = (a.retestPeriod || a.retest_period || '12 Months'); return _d ? patCalcNext(_d, parseInt(_p)) : a.nextTest || a.next_test || ''; })(),
    result: a.result === 'PASS' ? 'Pass' : a.result === 'FAIL' ? 'Fail' : (a.result || '')
  })));
  if (!patApps.length) { addPATRow(); addPATRow(); } else { renderPATRows(); }
  doPatPreview();
}

export function getPATFormData() {
  return {
    ref_number: patGv('pat-ref'),
    base_ref: patCurrentBaseRef || patGv('pat-ref').split(' / ')[0].replace(/\d+$/, '').trim(),
    status: patGv('pat-status'),
    test_date: patGv('pat-date'),
    engineer: patGv('pat-eng'),
    landlord_name: patGv('pat-landlord'),
    landlord_address: patGv('pat-landlord')?.trim() ? [patGv('pat-cl-addr1'), patGv('pat-cl-addr2'), patGv('pat-cl-town'), patGv('pat-cl-postcode')].filter(Boolean).join('\n') : '',
    agency_name: patGv('pat-agency'),
    agency_address: patGv('pat-agency')?.trim() ? patGv('pat-agency-addr') : '',
    property_address: ((patGv('pat-addr') || '').trim() + (patGv('pat-postcode') ? '\n' + (patGv('pat-postcode') || '').trim() : '')),
    phone_number: patGv('pat-phone'),
    email_address: patGv('pat-email'),
    internal_notes: patGv('pat-internal-notes'),
    appliances: JSON.parse(JSON.stringify(patApps))
  };
}

// ─── Lending the form ────────────────────────────────
// A PDF or email made from the list draws its certificate through the form. snapshotPATForm keeps whatever the form
// holds (a new certificate part filled in, or one being edited) so restorePATForm can put every field back as it was,
// and with it the id of the certificate being edited. Left on the one that was lent, "New PAT" would show it and Save
// would overwrite it.
export function snapshotPATForm() {
  const controls = {};
  document.querySelectorAll('#view-pat-new input[id], #view-pat-new select[id], #view-pat-new textarea[id]').forEach(el => {
    if (!el.closest('#pat-app-body')) controls[el.id] = el.value;   // the appliance rows are rebuilt from patApps
  });
  return {
    controls, manual: patGe('pat-ref')?.dataset.manual, apps: JSON.parse(JSON.stringify(patApps)),
    baseRef: patCurrentBaseRef, editingId: state.editingPATId, serial: state._cachedNextPATSerial,
  };
}
export function restorePATForm(s) {
  Object.entries(s.controls).forEach(([id, value]) => { const el = patGe(id); if (el) el.value = value; });
  const ref = patGe('pat-ref');
  if (ref) { if (s.manual === undefined) delete ref.dataset.manual; else ref.dataset.manual = s.manual; }
  patApps.splice(0, patApps.length, ...s.apps);
  patCurrentBaseRef = s.baseRef;
  state.editingPATId = s.editingId;
  state._cachedNextPATSerial = s.serial;
  renderPATRows();
  doPatPreview();
  window.pwRender?.();   // the date cards show the dates again
}

export function restorePATAutosave() {
  try {
    const saved = localStorage.getItem('pat_autosave');
    if (saved) { populatePATForm(JSON.parse(saved)); window.pwRender?.(); }   // pwRender: the date cards show the restored dates
    const rb = patGe('pat-restore-banner'); if (rb) rb.hidden = true;
  } catch(e) { toast('Could not restore autosave', 'error'); }
}
export function discardPATAutosave() {
  try { localStorage.removeItem('pat_autosave'); } catch(e) {}
  const rb = patGe('pat-restore-banner'); if (rb) rb.hidden = true;
}
export function startNewPAT() { state.editingPATId = null; _offlineQueueId = null; dupResetCheck('pat'); navigate('pat-new'); window.pwInit?.(); }
export async function newPAT() {
  state.editingPATId = null; _offlineQueueId = null; patApps.splice(0); state._patDirty = false;
  dupResetCheck('pat');
  state._cachedNextPATSerial = null;
  patGe('pat-edit-banner').hidden = true;
  patGe('pat-form-title').textContent = 'New PAT Test';
  patGe('pat-form-ref').textContent = 'Set the dates, then add the appliances · Ctrl+S = Draft';
  patGe('btn-pat-pdf').hidden = false;
  patGe('btn-pat-email').hidden = true;
  patGe('btn-pat-complete').disabled = false;
  patGe('btn-pat-complete2').disabled = false;
  const today = todayIso();
  const periodMonths = parseInt(getSetting('pat_period', '12')) || 12;
  patGe('pat-ref').value = '';
  patGe('pat-status').value = 'draft';
  patGe('pat-date').value = today;
  const _expEl = patGe('pat-expiry'); if (_expEl) _expEl.value = patCalcNext(today, periodMonths);
  const _perEl = patGe('pat-period'); if (_perEl) _perEl.value = String(periodMonths);
  patGe('pat-eng').value = getSetting('pat_default_engineer', '');
  patGe('pat-landlord').value = ''; patGe('pat-agency').value = '';
  ['pat-cl-addr1','pat-cl-addr2','pat-cl-town','pat-cl-postcode'].forEach(id => { const el = patGe(id); if (el) el.value = ''; });
  patGe('pat-agency-addr').value = '';
  patGe('pat-addr').value = '';
  const _a1El = patGe('pat-addr1'); if (_a1El) _a1El.value = '';
  const _a2El = patGe('pat-addr2'); if (_a2El) _a2El.value = '';
  const _a3El = patGe('pat-addr3'); if (_a3El) _a3El.value = '';
  patGe('pat-postcode').value = ''; patGe('pat-phone').value = ''; patGe('pat-email').value = ''; const _pnEl = patGe('pat-internal-notes'); if (_pnEl) _pnEl.value = '';
  patGe('pat-app-body').innerHTML = '';
  patCurrentBaseRef = '';
  const refEl = patGe('pat-ref');
  if (refEl) { refEl.dataset.manual = 'false'; refEl.value = ''; refEl.placeholder = 'Generating…'; }
  addPATRow(); addPATRow();
  _syncAutoCapBtn();
  // Attach address autocomplete (directory + Ideal Postcodes) to property address field
  if (!_patDirProps) {
    window.dirLoad?.('properties').then(data => { if (data) _patDirProps = data; });
  }
  const _addrEl = patGe('pat-addr1');
  if (_addrEl) attachAddressAutocomplete(_addrEl, {
    minChars: 2,
    localAlwaysSearch: true,
    localSuggest(q) {
      const props = _patDirProps || [];
      if (!props.length) return [];
      const lq = q.toLowerCase();
      function _e(v) { return String(v||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
      return props
        .filter(p => (p.addr1||'').toLowerCase().includes(lq) || (p.name||'').toLowerCase().includes(lq) || (p.postcode||'').toLowerCase().includes(lq))
        .slice(0, 6)
        .map(p => ({
          label: `<strong>${_e(p.addr1 || '')}</strong>${p.name ? ' &mdash; <span style="color:var(--muted)">' + _e(p.name) + '</span>' : ''}${p.postcode ? ' <span style="color:var(--muted)">(' + _e(p.postcode) + ')</span>' : ''}`,
          onPick() {
            const a1El = patGe('pat-addr1'), a2El = patGe('pat-addr2'), a3El = patGe('pat-addr3'), pEl = patGe('pat-postcode');
            if (a1El) { a1El.value = p.addr1||p.address||''; if (window.capitalizeAddress) window.capitalizeAddress(a1El); }
            if (a2El) a2El.value = p.addr2||'';
            if (a3El) a3El.value = p.addr3||p.town||'';
            if (pEl) { pEl.value = p.postcode || ''; pEl.dispatchEvent(new Event('input', {bubbles:true})); }
            if (window.assemblePatAddr) window.assemblePatAddr();
          }
        }));
    },
    onSelect(a) {
      const a1El = patGe('pat-addr1'), a2El = patGe('pat-addr2'), a3El = patGe('pat-addr3'), pEl = patGe('pat-postcode');
      if (a1El) a1El.value = a.line1 || '';
      if (a2El) a2El.value = [a.line2, a.line3].filter(Boolean).join(', ');
      if (a3El) a3El.value = a.town || '';
      if (pEl) { pEl.value = a.postcode || ''; pEl.dispatchEvent(new Event('input', {bubbles:true})); }
      if (window.assemblePatAddr) window.assemblePatAddr();
    }
  });
  const _llAddrEl = patGe('pat-cl-addr1');
  if (_llAddrEl) attachAddressAutocomplete(_llAddrEl, {
    onSelect(a) {
      const _ca1 = patGe('pat-cl-addr1'); if (_ca1) _ca1.value = a.line1 || '';
      const _ca2 = patGe('pat-cl-addr2'); if (_ca2) _ca2.value = [a.line2, a.line3].filter(Boolean).join(', ');
      const _ctw = patGe('pat-cl-town'); if (_ctw) _ctw.value = a.town || '';
      const _cpc = patGe('pat-cl-postcode'); if (_cpc) _cpc.value = a.postcode || '';
      _llAddrEl?.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  // Attach combined landlord + agent directory search to client name field
  const _llNameEl = patGe('pat-landlord');
  if (_llNameEl && !_llNameEl._acAttached) {
    window.attachDirACLandlordAgent?.(_llNameEl, function(rec) {
      const name = rec._dirType === 'agents' ? (rec.agency_name || rec.contact_name || '') : (rec.landlord_name || rec.company_name || '');
      _llNameEl.value = name;
      const _ca1 = patGe('pat-cl-addr1'); if (_ca1) _ca1.value = rec.addr1 || '';
      const _ca2 = patGe('pat-cl-addr2'); if (_ca2) _ca2.value = rec.addr2 || '';
      const _ctw = patGe('pat-cl-town'); if (_ctw) _ctw.value = rec.town || '';
      const _cpc = patGe('pat-cl-postcode'); if (_cpc) _cpc.value = rec.postcode || '';
      const ph = patGe('pat-phone'); if (ph && rec.phone && !ph.value) ph.value = rec.phone;
      const em = patGe('pat-email'); if (em && rec.email && !em.value) em.value = rec.email;
      window.doPatPreview?.();
    });
  }
  try {
    const saved = localStorage.getItem('pat_autosave');
    if (saved) {
      const d = JSON.parse(saved);
      if (d && (d.property_address || '').trim()) {
        const rb = patGe('pat-restore-banner'); if (rb) rb.hidden = false;
      }
    }
  } catch (e) {}
  window.pwInit?.();
}

export function _syncAutoCapBtn() {
  const btn = document.getElementById('autocap-btn');
  if (!btn) return;
  btn.innerHTML = autoCapEnabled ? '<i class="fa-solid fa-toggle-on"></i> Auto-Capitalize: On' : '<i class="fa-solid fa-toggle-off"></i> Auto-Capitalize: Off';
  btn.classList.toggle('on', autoCapEnabled);
}

export async function loadPATForm(id) {
  showOverlay('Loading…');
  const { data: r, error } = await sb.from('pat_reports').select('*').eq('id', id).single();
  hideOverlay();
  if (error) { toast('Error loading report', 'error'); return; }
  state._patDirty = false;
  state.editingPATId = id;
  dupResetCheck('pat');
  patGe('pat-form-title').textContent = 'Edit PAT Test';
  patGe('pat-form-ref').textContent = 'Editing · Ctrl+S = Save';
  const isDone = r.status === 'completed';
  patGe('pat-edit-banner').hidden = isDone;
  const _cb = patGe('pat-completed-banner'); if (_cb) _cb.hidden = !isDone;
  const rb = patGe('pat-restore-banner'); if (rb) rb.hidden = true;
  patGe('btn-pat-pdf').hidden = false;
  patGe('btn-pat-email').hidden = !isDone;
  patGe('btn-pat-complete').disabled = isDone;
  patGe('btn-pat-complete2').disabled = isDone;
  populatePATForm(r);
  navigate('pat-new');
  _syncAutoCapBtn();
  window.pwInit?.();
}

// ─── Save & Complete ─────────────────────────────────
export async function savePAT() {
  const d = getPATFormData();
  if (!d.property_address) { toast('Property address required', 'error'); return; }
  if (!(patGv('pat-postcode') || '').trim()) { toast('Postcode is required — enter it in the Postcode field', 'error'); patGe('pat-postcode').focus(); return; }

  // For completed certs: keep numeric prefix, refresh the address part from the current address
  if (d.status === 'completed' && d.ref_number && d.ref_number.includes(' / ')) {
    const addr = (patGv('pat-addr') || '').trim();
    if (addr) {
      const numPart = d.ref_number.split(' / ')[0];
      const newRef = numPart + ' / ' + _refAddrPart(d.property_address);
      if (newRef !== d.ref_number) {
        d.ref_number = newRef;
        const refEl = patGe('pat-ref');
        if (refEl) refEl.value = newRef;
      }
    }
  }
  if (await mustKeepOnDevice()) {
    const existingId = state.editingPATId && state.editingPATId !== '__offline__' ? state.editingPATId : null;
    const manualRef = patGe('pat-ref').dataset.manual === 'true' && !!d.ref_number;
    // A new report saved again updates its queued copy — a second copy would upload as a duplicate report
    const updated = state.editingPATId === '__offline__' && _offlineQueueId != null && await idbPatchById(_offlineQueueId, { form: d, manualRef });
    if (!updated) {
      const localId = await idbEnqueue({ type: 'pat_upsert', form: d, manualRef, supabaseId: existingId, userId: state.currentUser.id, ts: Date.now() });
      if (!existingId) { state.editingPATId = '__offline__'; _offlineQueueId = localId; }
    }
    refreshSyncBadge();
    toast('Saved offline — will sync when online', 'success');
    return;
  }
  showOverlay('Saving…');
  let err;
  if (state.editingPATId && state.editingPATId !== '__offline__') {
    ({ error: err } = await sb.from('pat_reports').update({ ...d, updated_at: new Date().toISOString() }).eq('id', state.editingPATId));
  } else {
    // Completed offline and saved again once back online: this copy needs a number of its own
    if (d.status === 'completed' && !d.ref_number) {
      try {
        const next = await buildCertRefSeq(d.property_address, (patGv('pat-postcode') || '').trim(), 'pat');
        d.ref_number = patGe('pat-ref').value = next.ref; d.base_ref = patCurrentBaseRef = next.baseRef;
      } catch { hideOverlay(); toast(NO_NUMBER, 'error'); return; }
    }
    const { data: created, error: e } = await sb.from('pat_reports').insert({ ...d, created_by: state.currentUser.id }).select().single();
    err = e; if (created) state.editingPATId = created.id;
  }
  hideOverlay();
  if (err) { toast('Save failed: ' + err.message, 'error'); }
  else { toast('Saved ✓', 'success'); state._patDirty = false; }
}

export async function completePAT() {
  const d = getPATFormData();
  const _patEng = (patGv('pat-eng') || '').trim();
  if (!_patEng) { toast('Engineer name is required — please fill in the engineer field before issuing', 'error'); const _ee = patGe('pat-eng'); if (_ee) _ee.focus(); return; }
  if (!d.property_address || !d.test_date) { toast('Address and date required', 'error'); return; }
  if (!(patGv('pat-postcode') || '').trim()) { toast('Postcode is required — enter it in the Postcode field', 'error'); patGe('pat-postcode').focus(); return; }
  if (patApps.some(function(a){ return !a.result; })) {
    if (!await confirm2('Some items have no test result selected. Continue issuing the certificate?')) return;
  }
  // Another report for this property in the last two weeks may be a double (the wizard has already asked)
  const _patOwnId = state.editingPATId && state.editingPATId !== '__offline__' ? state.editingPATId : null;
  if (!(await dupBeforeIssue('pat', [d.property_address], _patOwnId))) return;
  const refEl = patGe('pat-ref');
  const typed = refEl.dataset.manual === 'true' && !!refEl.value.trim();
  // The number is chosen now, from those really used; offline it is chosen when the report uploads
  if (!typed) {
    refEl.value = ''; patCurrentBaseRef = '';
    if (!(await mustKeepOnDevice())) {
      showOverlay('Issuing certificate…');   // also stops a second tap issuing the report twice
      try {
        const { ref: r, baseRef: b } = await buildCertRefSeq(d.property_address, (patGv('pat-postcode') || '').trim(), 'pat');
        refEl.value = r; patCurrentBaseRef = b;
      } catch { toast(NO_NUMBER, 'error'); return; }
      finally { hideOverlay(); }
    }
  }
  await savePAT();
  if (!state.editingPATId) { toast('Save failed', 'error'); return; }
  const refNum = patGv('pat-ref');
  if (state.editingPATId === '__offline__') {
    if (_offlineQueueId != null) await idbPatchById(_offlineQueueId, { status: 'completed', completed_at: new Date().toISOString(), ...(typed && { ref_number: refNum, base_ref: patCurrentBaseRef || refNum }) });
    refreshSyncBadge();
    refEl.dataset.manual = 'true';
    if (!typed) refEl.placeholder = 'Number given on upload';
    patGe('pat-status').value = 'completed';
    patGe('pat-form-ref').textContent = refNum || 'Number given on upload';
    patGe('pat-form-title').textContent = 'PAT Test';
    patGe('btn-pat-email').hidden = false;
    patGe('btn-pat-complete').disabled = true;
    patGe('btn-pat-complete2').disabled = true;
    doPatPreview();
    toast(typed ? `Certificate queued offline: ${refNum} — will sync when online` : 'Saved offline — the certificate gets its number when it uploads', 'success', 6000);
    return;
  }
  if (await mustKeepOnDevice()) { toast('Saved offline as a draft. Press Complete again when you have signal.', 'info', 6000); return; }
  showOverlay('Issuing certificate…');
  const { error } = await sb.from('pat_reports').update({ status: 'completed', ref_number: refNum, base_ref: patCurrentBaseRef || refNum, completed_at: new Date().toISOString() }).eq('id', state.editingPATId);
  hideOverlay();
  if (error) { toast('Error issuing: ' + error.message, 'error'); return; }
  patGe('pat-ref').value = refNum;
  patGe('pat-ref').dataset.manual = 'true';   // issued: editing the report must not renumber it
  patGe('pat-status').value = 'completed';
  patGe('pat-form-ref').textContent = refNum;
  patGe('pat-form-title').textContent = 'PAT Test';
  patGe('btn-pat-email').hidden = false;
  patGe('btn-pat-complete').disabled = true;
  patGe('btn-pat-complete2').disabled = true;
  doPatPreview();
  toast(`Certificate issued: ${refNum}`, 'success', 5000);
  if (typeof window._autoSaveDirAfterCert === 'function') window._autoSaveDirAfterCert('pat', d).catch(() => {});
  const _patRecip = getSetting('pat_client_email', '') || getSetting('email_default_recipient', '');
  if (_patRecip) toast('Auto-email being sent to ' + _patRecip, 'info', 4000);
  import('./email.js').then(m => m.emailPAT(true));
}

// ─── Side Panel ──────────────────────────────────────
export function updatePatSidePanel() {
  const addr = (patGv('pat-addr') || '').trim();
  const status = patGv('pat-status') || 'draft';
  const ref = patGv('pat-ref') || '';
  const eng = patGv('pat-eng') || '';
  const total = patApps.length;
  const passes = patApps.filter(a => a.result === 'Pass').length;
  const fails = patApps.filter(a => a.result === 'Fail').length;
  const rate = total > 0 ? Math.round(passes / total * 100) : 0;
  const sc = document.getElementById('sw-status');
  if (sc) { sc.className = 'sw-cert-status ' + (status === 'completed' ? 'complete' : 'draft'); sc.textContent = status === 'completed' ? '✅ Complete' : '📝 Draft'; }
  const sa = document.getElementById('sw-prop-addr'); if (sa) sa.textContent = addr || '—';
  const ct = document.getElementById('sw-app-count'); if (ct) ct.textContent = total;
  const cp = document.getElementById('sw-pass-count'); if (cp) cp.textContent = passes;
  const cf = document.getElementById('sw-fail-count'); if (cf) cf.textContent = fails;
  const cr = document.getElementById('sw-rate'); if (cr) cr.textContent = rate + '%';
  const ring = document.getElementById('sw-ring-pass');
  if (ring) { const offset = 163.4 - (163.4 * (rate / 100)); ring.style.strokeDashoffset = offset; }
  const pagesEl = document.getElementById('sw-pages-dots');
  if (pagesEl) {
    const pages = document.querySelectorAll('#pat-cert-pages .a4').length || 1;
    pagesEl.innerHTML = '';
    for (let i = 0; i < pages; i++) { const d = document.createElement('div'); d.className = 'sw-pdot ' + (i === 0 ? 'active' : ''); pagesEl.appendChild(d); }
  }
  const fields = [
    { id: 'sw-f-date', label: 'Test Date', ok: !!(patGv('pat-date')) },
    { id: 'sw-f-eng', label: 'Engineer', ok: !!eng },
    { id: 'sw-f-addr', label: 'Property Address', ok: !!addr },
    { id: 'sw-f-apps', label: 'Appliances (≥1)', ok: total > 0 },
  ];
  const sw = document.getElementById('sw-fields');
  if (sw) sw.innerHTML = fields.map(f => `<div class="sw-field ${f.ok ? 'done' : 'miss'}"><i class="fa-solid fa-${f.ok ? 'circle-check' : 'circle-xmark'}"></i> ${f.label}</div>`).join('');
}

// ─── Auto-Capitalize ─────────────────────────────────
export function toggleAutoCap() {
  autoCapEnabled = !autoCapEnabled;
  localStorage.setItem('ohm_autocap', autoCapEnabled ? 'on' : 'off');
  const btn = document.getElementById('autocap-btn');
  if (btn) { btn.innerHTML = autoCapEnabled ? '<i class="fa-solid fa-toggle-on"></i> Auto-Capitalize: On' : '<i class="fa-solid fa-toggle-off"></i> Auto-Capitalize: Off'; btn.classList.toggle('on', autoCapEnabled); }
  toast('Auto-capitalize ' + (autoCapEnabled ? 'on' : 'off'), 'info', 1800);
}
export function capitalizeAddress(el) {
  if (!autoCapEnabled) { updatePatRef(); doPatPreview(); return; }
  const pos = el.selectionStart, posEnd = el.selectionEnd;
  el.value = el.value.split('\n').map(line => line.replace(/(?<![a-zA-Z'])[a-z]/g, c => c.toUpperCase())).join('\n');
  el.setSelectionRange(pos, posEnd);
  updatePatRef(); doPatPreview(); updatePatSidePanel();
}
export function patAutoH(el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; }

export function assemblePatAddr() {
  const a1 = (patGv('pat-addr1') || '').trim();
  const a2 = (patGv('pat-addr2') || '').trim();
  const a3 = (patGv('pat-addr3') || '').trim();
  const full = [a1, a2, a3].filter(Boolean).join('\n');
  const aEl = patGe('pat-addr'); if (aEl) aEl.value = full;
  updatePatRef(); doPatPreview();
}

export function patCopyAddrToClient() {
  const a1 = patGe('pat-cl-addr1'); if (a1) a1.value = (patGv('pat-addr1') || '').trim();
  const a2 = patGe('pat-cl-addr2'); if (a2) a2.value = (patGv('pat-addr2') || '').trim();
  const tw = patGe('pat-cl-town'); if (tw) tw.value = (patGv('pat-addr3') || '').trim();
  const pc = patGe('pat-cl-postcode'); if (pc) pc.value = (patGv('pat-postcode') || '').trim();
  doPatPreview();
}
export function liveCapitalize(el) {
  if (!autoCapEnabled) return;
  const pos = el.selectionStart, posEnd = el.selectionEnd;
  el.value = el.value.replace(/(?<![a-zA-Z'])[a-z]/g, c => c.toUpperCase());
  el.setSelectionRange(pos, posEnd);
}
