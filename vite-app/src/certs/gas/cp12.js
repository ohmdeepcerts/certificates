// ============================================================
//  cp12.js — CP12 form: fields, appliance cards, lifecycle,
//            validation, data bridge, init
// ============================================================
import { sb } from '../../lib/supabase.js';
import { getSetting } from '../../lib/settings.js';
import { toast, showOverlay, hideOverlay, esc, confirm2 } from '../../lib/utils.js';
import { state, isAdmin } from '../../lib/state.js';
import { idbEnqueue, idbPatchById, refreshSyncBadge, mustKeepOnDevice } from '../../lib/offline.js';
import { buildCertRefSeq, NO_NUMBER, _refSettings, _pcScore, _refAddrPart, _extractPC } from '../_core/refgen.js';
import { navigate } from '../../nav/navigation.js';
// Circular-safe: wizard.js imports { saveGas, completeGas, setCP12Field, toggleCP12AppRow } from here.
// These imports are used only inside function bodies — never at module init time.
import { gwRender, gwInitState, gwInitStateFromRecord, gwPreloadDir, gwSyncToCP12, gwSyncFromCP12, gwChangedSinceSync, _gwUpdateTitle, mgwActive } from './wizard.js';
import { attachAddressAutocomplete } from '../../lib/address-autocomplete.js';
import { doGasPreview, _applyCP12Zoom } from './preview.js';
import { openDateSheet, ukToIso, isoToUk } from '../../lib/date-step.js';
import { emailGas } from './history.js';
import { dupBeforeIssue, dupResetCheck } from '../_core/duplicates.js';
import { hasSignIn } from '../../lib/device-data.js';
import { copyNote } from '../../lib/saved-copy.js';

// ── Directory cache for inline suggest ───────────────────
let _cpDir = { properties: null };

function _cpDirSuggest(q, onPickFill) {
  const props = _cpDir.properties;
  if (!props) {
    window.dirLoad?.('properties').then(data => { if (data) _cpDir.properties = data; });
    return [];
  }
  const lq = q.toLowerCase();
  return props
    .filter(p => (p.name || '').toLowerCase().includes(lq) || (p.addr1 || '').toLowerCase().includes(lq))
    .slice(0, 6)
    .map(p => ({
      label: `<strong>${esc(p.name || p.addr1 || '')}</strong>${p.name && p.addr1 ? ' &mdash; <span style="color:var(--muted,#6b7280)">' + esc(p.addr1) + '</span>' : ''}${p.postcode ? ' <span style="color:var(--muted,#6b7280)">(' + esc(p.postcode) + ')</span>' : ''}`,
      onPick() { onPickFill(p); }
    }));
}

// ── CP12 choice cycles ────────────────────────────────────

export function cycleCP12Choice(btn) {
  const opts = (btn.dataset.options || '✓,✕,N/A').split(',');
  const grp = btn.dataset.group;
  if (grp) {
    const hi = btn.closest('.choice-group') && btn.closest('.choice-group').querySelector(`[data-field="${grp}"]`);
    const cur = opts.indexOf(hi ? hi.value : '');
    const next = opts[(cur + 1) % opts.length];
    btn.textContent = next;
    if (hi) hi.value = next;
  } else {
    const cur = opts.indexOf(btn.dataset.current || '');
    const next = opts[(cur + 1) % opts.length];
    btn.dataset.current = next; btn.textContent = next;
  }
}

export function refreshChoiceGroups() {
  document.querySelectorAll('#cp12Wrap .choice-cycle[data-group]').forEach(btn => {
    const grp = btn.dataset.group;
    const hi = btn.closest('.choice-group') && btn.closest('.choice-group').querySelector(`[data-field="${grp}"]`);
    if (hi) btn.textContent = hi.value || (btn.dataset.options || '').split(',')[0] || '';
    else btn.textContent = (btn.dataset.options || '').split(',')[0] || '';
  });
}

// ── CP12 fast date input ──────────────────────────────────

// The two dates on the paper form are chosen on the calendar sheet (touch, mouse or keyboard), the same as in the wizard
export function attachFastDateInput(el) {
  el.readOnly = true;
  el.setAttribute('inputmode', 'none');
  const open = () => {
    if (document.getElementById('cp12Wrap')?.classList.contains('is-view')) return;   // a finished certificate is only being looked at
    const certEl = document.getElementById('f_cert_date');
    const nextEl = document.querySelector('[data-field="next_check_date"]');
    openDateSheet({
      kind: 'gas', which: el === nextEl ? 'next' : 'date', opener: el,
      date: ukToIso(certEl && certEl.value), next: ukToIso(nextEl && nextEl.value),
      onChange: v => { setCP12Field('cert_date', isoToUk(v.date)); setCP12Field('next_check_date', isoToUk(v.next)); }
    });
  };
  el.addEventListener('click', open);
  el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
}

export function oneYearMinusOneDayUK(val) {
  if (!val || val.length < 10) return '';
  const p = val.split('/'); if (p.length < 3) return '';
  let d = parseInt(p[0]), m = parseInt(p[1]), y = parseInt(p[2]);
  y++; d--;
  if (d === 0) { m--; if (m === 0) { m = 12; y--; } d = new Date(y, m, 0).getDate(); }
  return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
}

// ── CP12 helpers ──────────────────────────────────────────

export function copyInstallationToLandlord() {
  const la = document.querySelector('[data-field="landlord_address"]');
  const lp = document.querySelector('[data-field="landlord_postcode"]');
  const ia = document.querySelector('[data-field="install_address"]');
  const ip = document.querySelector('[data-field="install_postcode"]');
  if (la && ia) {
    if (la.dataset.composite === 'll') {
      const ni = la.querySelector('#cp12-ll-name');
      const ta = la.querySelector('textarea');
      if (ni) ni.value = '';
      if (ta) { ta.value = ia.value || ''; _cp12ResizeTA(ta); }
    } else {
      la.value = ia.value;
    }
  }
  if (lp && ip) lp.value = ip.value;
}

export function cp12Field(f) {
  const el = document.querySelector(`[data-field="${f}"]`); if (!el) return '';
  if (el.tagName === 'BUTTON') return el.dataset.current || '';
  if (el.dataset.composite === 'll') {
    const nm = (el.querySelector('#cp12-ll-name') || {}).value || '';
    const addr = (el.querySelector('textarea') || {}).value || '';
    return nm && addr ? nm + '\n' + addr : nm || addr;
  }
  return el.value || '';
}

// The four appliance text boxes (Location, Type, Manufacturer, Model) sit in cells that never change size.
// Text that does not fit on one line goes onto a second or third line in the same cell and is made smaller,
// down to the same smallest size the PDF uses (GAS_MIN_FONT in pdf.js). If it will not fit even then, what
// is typed stops there, and a value that arrived whole stays reachable by scrolling the box.
const APP_CELL_H = 32;         // px: the row height, never exceeded
const APP_CELL_MIN_FONT = 8;   // px
const APP_CELL_WRAP_FONT = 10; // px: the largest size for text that needs a second line

function _cp12FitAppCell(el, fromUser) {
  const cell = el.closest('.appliance-value-cell');
  if (cell) cell.style.minHeight = '';
  if (!el.offsetParent) return; // the form is hidden, so nothing can be measured: _cp12WatchAppCells fits it when it is shown
  el.style.overflowY = 'hidden';
  el.style.fontSize = '';
  const fits = () => { el.style.height = 'auto'; return el.scrollHeight <= APP_CELL_H && el.scrollWidth <= el.clientWidth + 1; };
  let size = parseFloat(getComputedStyle(el).fontSize);
  while (!fits() && size > APP_CELL_MIN_FONT) { size = Math.max(APP_CELL_MIN_FONT, size - 0.5); el.style.fontSize = size + 'px'; }
  if (fits()) {
    // on two or more lines the text is smaller than a single line's, so it reads as a deliberate fit
    if (size > APP_CELL_WRAP_FONT && el.scrollHeight >= 2 * parseFloat(getComputedStyle(el).lineHeight)) {
      el.style.fontSize = APP_CELL_WRAP_FONT + 'px';
      fits();
    }
    el.style.height = el.scrollHeight + 'px';
    el._cp12Prev = el.value;
    return;
  }
  if (fromUser) { // too long even at the smallest size: keep what fitted before
    el.value = el._cp12Prev != null ? el._cp12Prev : '';
    _cp12FitAppCell(el, false);
    return;
  }
  el.style.height = APP_CELL_H + 'px';
  el.style.overflowY = 'auto';
}

// The boxes are fitted when they are drawn, so they are fitted again whenever their cell changes width: a
// menu opening or closing, the window or zoom changing, the form being shown after it was hidden.
let _cp12AppObserver = null;
function _cp12WatchAppCells(tas) {
  if (typeof ResizeObserver === 'undefined') return;
  if (!_cp12AppObserver) {
    const pending = new Set();
    _cp12AppObserver = new ResizeObserver(entries => {
      const first = pending.size === 0;
      entries.forEach(e => { const ta = e.target.querySelector('textarea'); if (ta) pending.add(ta); });
      if (first) requestAnimationFrame(() => { const list = [...pending]; pending.clear(); list.forEach(ta => _cp12ResizeTA(ta)); });
    });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => document.querySelectorAll('#cp12Wrap .appliance-value-cell textarea').forEach(ta => _cp12ResizeTA(ta)));
    }
  }
  tas.forEach(ta => { const c = ta.closest('.appliance-value-cell'); if (c) _cp12AppObserver.observe(c); });
}

export function _cp12ResizeTA(el, fromUser) {
  if (!el || el.tagName !== 'TEXTAREA') return;
  if (el.closest('.appliance-value-cell')) return _cp12FitAppCell(el, fromUser);
  el.style.height = 'auto';
  const _cs = getComputedStyle(el);
  const _maxH = parseFloat(_cs.maxHeight) || 9999;
  const _padV = parseFloat(_cs.paddingTop) + parseFloat(_cs.paddingBottom);
  const _contentH = el.scrollHeight - _padV;
  if (fromUser && _contentH > _maxH) {
    el.value = el._cp12Prev != null ? el._cp12Prev : '';
    el.style.height = 'auto';
  } else {
    if (_contentH <= _maxH) el._cp12Prev = el.value;
  }
  const _finalH = el.scrollHeight - _padV;
  const _h = Math.min(_finalH, _maxH);
  el.style.height = _h + 'px';
  const _cell = el.closest('.appliance-value-cell');
  if (_cell) _cell.style.minHeight = (_h + _padV) + 'px';
}

export function setCP12Field(f, v) {
  const el = document.querySelector(`[data-field="${f}"]`); if (!el) return;
  if (el.tagName === 'BUTTON') { el.dataset.current = v; el.textContent = v; }
  else if (el.dataset.composite === 'll') {
    const lns = (v || '').split('\n'); const fl = (lns[0] || '').trim();
    let nm = '', addr = '';
    if (fl && !(/^\d/.test(fl) || /^flat\s/i.test(fl) || /^apt\s/i.test(fl))) {
      nm = fl; addr = lns.slice(1).join('\n');
    } else { nm = ''; addr = v || ''; }
    const ni = el.querySelector('#cp12-ll-name'); if (ni) ni.value = nm;
    const ta = el.querySelector('textarea'); if (ta) { ta.value = addr; _cp12ResizeTA(ta); }
  } else {
    el.value = v || '';
    if (el.tagName === 'TEXTAREA') _cp12ResizeTA(el);
    if (el.type === 'hidden') {
      const btn = el.closest('.choice-group') && el.closest('.choice-group').querySelector(`.choice-cycle[data-group="${f}"]`);
      if (btn) btn.textContent = v || (btn.dataset.options || '').split(',')[0] || '';
    }
  }
}

// ── CP12 appliance cards ──────────────────────────────────

export function buildCP12ApplianceCards() {
  const container = document.getElementById('applianceCards'); if (!container) return;
  container.innerHTML = '';
  for (let n = 1; n <= 5; n++) container.insertAdjacentHTML('beforeend', buildSingleCP12ApplianceCard(n));
}

function _cc(field, opts) {
  return `<div class="appliance-value-cell choice-cell"><div class="choice-group"><button type="button" class="choice-cycle" data-group="${field}" data-options="${opts}" onclick="cycleCP12Choice(this)"></button><input type="hidden" data-field="${field}"></div></div>`;
}

export function buildSingleCP12ApplianceCard(n) {
  return `<div class="appliance-card" id="cp12App${n}" data-appliance-row="${n}">
    <div class="appliance-main-shell"><div class="appliance-value-row">
      <div class="appliance-value-cell number-cell no-print-toggle" onclick="toggleCP12AppRow(${n})" title="Tap to disable this appliance" style="cursor:pointer"><input class="appliance-number-input" value="${n}" readonly tabindex="-1" style="pointer-events:none;width:100%"></div>
      <div class="appliance-value-cell location"><textarea data-field="app${n}_location" placeholder="Location" rows="1"></textarea></div>
      <div class="appliance-value-cell type"><textarea data-field="app${n}_type" placeholder="Type" rows="1"></textarea></div>
      <div class="appliance-value-cell make"><textarea data-field="app${n}_make" placeholder="Manufacturer" rows="1"></textarea></div>
      <div class="appliance-value-cell model"><textarea data-field="app${n}_model" placeholder="Model" rows="1"></textarea></div>
      ${_cc(`app${n}_ownership`, 'Yes,No')}
      ${_cc(`app${n}_inspected`, 'Yes,No')}
      <div class="appliance-value-cell"><input type="text" data-field="app${n}_flue_type" placeholder="FL"></div>
      <div class="appliance-value-cell"><input type="text" data-field="app${n}_op_pressure" placeholder="20 mbar"></div>
      ${_cc(`app${n}_safety_dev`, 'Pass,Fail,N/A')}
      ${_cc(`app${n}_vent`, 'Pass,Fail,N/A')}
      ${_cc(`app${n}_visual`, 'N/A,Pass,Fail')}
      ${_cc(`app${n}_flue_flow`, 'N/A,Pass,Fail')}
      <div class="appliance-value-cell"><input type="text" data-field="app${n}_combustion" placeholder="N/A"></div>
      ${_cc(`app${n}_serviced`, 'No,Yes')}
      ${_cc(`app${n}_safe_to_use`, 'Yes,No')}
    </div></div>
    <div class="appliance-co-row">
      <span class="appliance-co-label">CO Alarm</span>
      <div class="appliance-co-item">Approved CO Alarm Fitted? ${_cc(`app${n}_co_fitted`, 'Yes,No')}</div>
      <div class="appliance-co-item">Is CO Alarm in Date? ${_cc(`app${n}_co_in_date`, 'Yes,No,N/A')}</div>
      <div class="appliance-co-item">CO Alarm Test Satisfactory? ${_cc(`app${n}_co_test`, 'Yes,No,N/A')}</div>
    </div>
  </div>`;
}

export function toggleCP12AppRow(n) {
  const card = document.getElementById(`cp12App${n}`); if (!card) return;
  card.classList.toggle('is-disabled');
  updateAddApplianceBtn();
}

export function addNextApplianceRow() {
  for (let n = 1; n <= 5; n++) {
    const c = document.getElementById(`cp12App${n}`);
    if (c && c.classList.contains('is-disabled')) { toggleCP12AppRow(n); return; }
  }
}

export function updateAddApplianceBtn() {
  const btn = document.getElementById('btn-add-appliance'); if (!btn) return;
  let hasDisabled = false;
  for (let n = 1; n <= 5; n++) { const c = document.getElementById(`cp12App${n}`); if (c && c.classList.contains('is-disabled')) { hasDisabled = true; break; } }
  btn.hidden = !hasDisabled;
}

// ── CP12 data bridge ──────────────────────────────────────

export function collectCP12FormData() {
  const toISO = uk => { if (!uk || uk.length < 10) return null; const p = uk.split('/'); if (p.length < 3) return null; return `${p[2]}-${p[1]}-${p[0]}`; };
  const appliances = [];
  for (let n = 1; n <= 5; n++) {
    const card = document.getElementById(`cp12App${n}`);
    if (card && !card.classList.contains('is-disabled')) {
      const loc = cp12Field(`app${n}_location`), type = cp12Field(`app${n}_type`);
      if (loc || type) appliances.push({
        location: loc, type, make: cp12Field(`app${n}_make`), model: cp12Field(`app${n}_model`),
        flue_type: cp12Field(`app${n}_flue_type`),
        ownership: cp12Field(`app${n}_ownership`), inspected: cp12Field(`app${n}_inspected`),
        op_pressure: cp12Field(`app${n}_op_pressure`),
        safety_devices: cp12Field(`app${n}_safety_dev`),
        ventilation: cp12Field(`app${n}_vent`),
        visual_condition: cp12Field(`app${n}_visual`),
        flue_flow: cp12Field(`app${n}_flue_flow`),
        combustion: cp12Field(`app${n}_combustion`),
        serviced: cp12Field(`app${n}_serviced`),
        safe_to_use: cp12Field(`app${n}_safe_to_use`),
        co_alarm_fitted: cp12Field(`app${n}_co_fitted`),
        co_alarm_in_date: cp12Field(`app${n}_co_in_date`),
        co_alarm_test: cp12Field(`app${n}_co_test`),
      });
    }
  }
  const defects = [];
  for (let i = 1; i <= 5; i++) {
    const desc = cp12Field(`defect_${i}`); const warn = cp12Field(`defect_warn_${i}`);
    if (desc) defects.push({ description: desc, warning_notice: warn !== 'N/A', warning_type: warn });
  }
  const getSig = fieldKey => {
    const c = document.querySelector(`[data-sig-field="${fieldKey}"]`); if (!c) return null;
    const ctx = c.getContext('2d'); const id = ctx.getImageData(0, 0, c.width, c.height);
    return Array.from(id.data).some((v, i) => i % 4 !== 3 && v !== 0) ? c.toDataURL('image/png') : null;
  };
  const certDate = cp12Field('cert_date'); const nextDate = cp12Field('next_check_date');
  return {
    cert_date: toISO(certDate) || certDate, next_check_date: toISO(nextDate) || nextDate,
    engineer: cp12Field('issuer_name'), engineer_licence_no: cp12Field('landlord_ref'),
    gas_safe_no: cp12Field('gas_safe_no'), business_address: cp12Field('business_address'),
    business_phone: cp12Field('business_phone'), business_email: cp12Field('business_email'),
    business_postcode: cp12Field('business_postcode'),
    landlord_address: cp12Field('landlord_address'), landlord_postcode: cp12Field('landlord_postcode'),
    install_address: cp12Field('install_address'), install_postcode: cp12Field('install_postcode'),
    work_details: cp12Field('work_details'), remedial_action: cp12Field('remedial_action'),
    pipework: [cp12Field('pipe_gas_tight'), cp12Field('pipe_pressure'), cp12Field('pipe_visual'), cp12Field('pipe_meter'), cp12Field('pipe_emergency')],
    appliances, defects,
    sig_issued_name: cp12Field('issuer_name'), sig_issued_image: getSig('sig_issued'),
    sig_received_name: cp12Field('receiver_name'), sig_received_image: getSig('sig_received'),
    recipient_email: cp12Field('recipient_email'),
  };
}

// Saved signatures appear once their image has loaded. The PDF waits for them, and a signature
// still loading for the previous certificate is never drawn onto the next one.
let _sigForm = 0, _sigsLoading = [];
export function cp12SigsReady() { return Promise.all(_sigsLoading); }
function _clearCP12Sigs() {
  _sigForm++; _sigsLoading = [];
  document.querySelectorAll('#cp12Wrap .sig-canvas').forEach(c => c.getContext('2d').clearRect(0, 0, c.width, c.height));
}
function _drawSavedSig(field, data, replace) {
  const c = document.querySelector(`[data-sig-field="${field}"]`);
  if (!c || !data) return;
  const img = new Image(), form = _sigForm;
  _sigsLoading.push(new Promise(done => {
    img.onload = () => {
      if (form === _sigForm) {
        if (replace) c.getContext('2d').clearRect(0, 0, c.width, c.height);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      }
      done();
    };
    img.onerror = done;
  }));
  img.src = data;
}

export function populateCP12Form(r) {
  const toUK = iso => {
    if (!iso) return '';
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(iso)) return iso;
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; }
    return iso;
  };
  setCP12Field('cert_date', toUK(r.cert_date)); setCP12Field('next_check_date', toUK(r.next_check_date));
  setCP12Field('issuer_name', r.engineer || r.sig_issued_name || ''); setCP12Field('landlord_ref', r.engineer_licence_no || '');
  setCP12Field('gas_safe_no', r.gas_safe_no || ''); setCP12Field('business_address', r.business_address || '');
  setCP12Field('business_phone', r.business_phone || ''); setCP12Field('business_email', r.business_email || '');
  setCP12Field('business_postcode', r.business_postcode || '');
  setCP12Field('landlord_address', r.landlord_address || ''); setCP12Field('landlord_postcode', r.landlord_postcode || '');
  setCP12Field('install_address', r.install_address || ''); setCP12Field('install_postcode', r.install_postcode || '');
  setCP12Field('work_details', r.work_details || ''); setCP12Field('remedial_action', r.remedial_action || '');
  setCP12Field('receiver_name', r.sig_received_name || '');
  setCP12Field('recipient_email', r.recipient_email || '');
  const ref = r.ref_number || r.base_ref || '';
  setCP12Field('cert_ref', ref); setCP12Field('cert_ref_p2', ref);
  const pf = ['pipe_gas_tight', 'pipe_pressure', 'pipe_visual', 'pipe_meter', 'pipe_emergency'];
  (r.pipework || []).forEach((v, i) => { if (pf[i]) setCP12Field(pf[i], v); });
  (r.defects || []).forEach((d, i) => {
    if (i < 5) { setCP12Field(`defect_${i + 1}`, d.description || ''); setCP12Field(`defect_warn_${i + 1}`, d.warning_type || (d.warning_notice ? 'Yes' : 'N/A')); }
  });
  (r.appliances || []).forEach((a, i) => {
    const n = i + 1; if (n > 5) return;
    setCP12Field(`app${n}_location`, a.location || ''); setCP12Field(`app${n}_type`, a.type || '');
    setCP12Field(`app${n}_make`, a.make || ''); setCP12Field(`app${n}_model`, a.model || '');
    setCP12Field(`app${n}_flue_type`, a.flue_type || '');
    setCP12Field(`app${n}_ownership`, a.ownership || a.landlord_appliance || 'Yes');
    setCP12Field(`app${n}_inspected`, a.inspected || 'Yes');
    setCP12Field(`app${n}_op_pressure`, a.op_pressure || '20 mbar');
    setCP12Field(`app${n}_safety_dev`, a.safety_devices || 'Pass');
    setCP12Field(`app${n}_vent`, a.ventilation || 'Pass');
    setCP12Field(`app${n}_visual`, a.visual_condition || 'N/A');
    setCP12Field(`app${n}_flue_flow`, a.flue_flow || 'N/A');
    setCP12Field(`app${n}_combustion`, a.combustion || 'N/A');
    setCP12Field(`app${n}_serviced`, a.serviced || 'No');
    setCP12Field(`app${n}_safe_to_use`, a.safe_to_use || 'Yes');
    setCP12Field(`app${n}_co_fitted`, a.co_alarm_fitted || 'No');
    setCP12Field(`app${n}_co_in_date`, a.co_alarm_in_date || 'N/A');
    setCP12Field(`app${n}_co_test`, a.co_alarm_test || 'N/A');
  });
  for (let n = (r.appliances || []).length + 1; n <= 5; n++) {
    const c = document.getElementById(`cp12App${n}`);
    if (c && !c.classList.contains('is-disabled')) toggleCP12AppRow(n);
  }
  refreshChoiceGroups();
  _drawSavedSig('sig_issued', r.sig_issued_image);
  _drawSavedSig('sig_received', r.sig_received_image);
}

export function syncSettingsToCP12Form() {
  const vals = {
    company_name: getSetting('gas_co_name', getSetting('company_name', '')),
    gas_safe_no: getSetting('gas_safe_no', ''),
    business_phone: getSetting('gas_co_phone', getSetting('company_phone', '')),
    business_email: getSetting('gas_co_email', getSetting('company_email', '')),
    business_address: getSetting('gas_co_address', getSetting('company_address', '')),
    business_postcode: getSetting('gas_co_postcode', ''),
    issuer_name: getSetting('gas_default_engineer', ''),
    landlord_ref: getSetting('gas_licence', ''),
  };
  Object.entries(vals).forEach(([f, v]) => { if (v) setCP12Field(f, v); });
  const sigData = getSetting('gas_engg_sig_data', '');
  _drawSavedSig('sig_issued', sigData, true);
  const logoData = getSetting('gas_logo_data', '');
  if (logoData) {
    // applyCP12Logo is in signatures.js — call as global fallback during migration
    if (typeof applyCP12Logo === 'function') applyCP12Logo(logoData);
  }
}

// ── CP12 form lifecycle ───────────────────────────────────

export function toggleGasView() {
  const wizard = document.getElementById('mobile-gas-wizard');
  const wrap = document.getElementById('cp12Wrap');
  const btn = document.getElementById('btn-gas-toggle-view');
  if (!wizard || !wrap) return;
  const isWizard = !wizard.hidden;
  if (isWizard) {
    wizard.hidden = true; wrap.style.display = '';
    if (gwChangedSinceSync()) gwSyncToCP12();   // with the A4 form showing, so its boxes can size themselves to the text
    if (btn) btn.textContent = '📱 Wizard';
    toast('Wizard data synced to A4 form', 'info', 3000);
    if (isAdmin()) {
      const btnC = document.getElementById('btn-gas-complete');
      const btnS = document.getElementById('btn-gas-save');
      if (btnC) btnC.hidden = false;
      if (btnS) btnS.hidden = false;
    }
  } else {
    gwSyncFromCP12();   // the wizard takes what is on the A4 form, edits included
    if (state.gasDirty) toast('A4 form changes copied to the wizard', 'info', 3000);
    wrap.style.display = 'none'; wizard.hidden = false; gwRender();
    if (btn) btn.textContent = '📄 A4 Form';
    const btnC = document.getElementById('btn-gas-complete');
    const btnS = document.getElementById('btn-gas-save');
    if (btnC) btnC.hidden = true;
    if (btnS) btnS.hidden = true;
  }
}

let _gasQueueId = null;   // the queued copy of the new certificate being filled in: saving it again updates that copy
// The id the new certificate is saved under, picked before anything is sent. A save that gets through twice (its reply was lost, or its
// queued copy uploaded once the signal came back) then finds the first one and saves over it, instead of adding a second certificate
let _gasNewId = null;
// The id this form's certificate is saved under, or will be: the same-address warning must not mistake its own saved draft for a double
export function gasOwnId() { return state.editingGasId || _gasNewId; }

export function startNewGas() {
  state.editingGasId = null; _gasQueueId = null; _gasNewId = null;
  state.gasDirty = false;
  navigate('gas-new');
}

export function newGasCert() {
  state.editingGasId = null; _gasQueueId = null; _gasNewId = null; state.gasDirty = false;
  dupResetCheck('gas');
  state.cachedNextGasSerial = null;
  document.getElementById('gas-form-title').textContent = 'New Gas';
  document.getElementById('gas-form-ref').textContent = 'CP12 · Loading ref…';
  buildCertRefSeq('', '', 'gas').then(function (r) {
    const m = (r.baseRef || '').match(/(\d+)$/);
    if (m) { state.cachedNextGasSerial = parseInt(m[1]); _gwUpdateTitle(); }
    else { const re = document.getElementById('gas-form-ref'); if (re) re.textContent = 'CP12 · Draft'; }
  }).catch(function () { const re = document.getElementById('gas-form-ref'); if (re) re.textContent = 'CP12 · Draft'; });
  document.querySelectorAll('#cp12Wrap [data-field]').forEach(el => {
    if (el.tagName === 'BUTTON') { const o = (el.dataset.options || '').split(','); el.dataset.current = o[0] || ''; el.textContent = o[0] || ''; }
    else el.value = '';
  });
  ['pipe_gas_tight', 'pipe_pressure', 'pipe_visual', 'pipe_meter', 'pipe_emergency'].forEach(f => setCP12Field(f, '✓'));
  refreshChoiceGroups();
  for (let n = 1; n <= 5; n++) {
    setCP12Field(`app${n}_op_pressure`, '20 mbar');
    const c = document.getElementById(`cp12App${n}`);
    if (!c) continue;
    if (n === 1) { if (c.classList.contains('is-disabled')) toggleCP12AppRow(n); }
    else { if (!c.classList.contains('is-disabled')) toggleCP12AppRow(n); }
  }
  updateAddApplianceBtn();
  const t = new Date();
  const dd = String(t.getDate()).padStart(2, '0');
  const mm = String(t.getMonth() + 1).padStart(2, '0');
  const yyyy = t.getFullYear();
  const today = `${dd}/${mm}/${yyyy}`;
  setCP12Field('cert_date', today); setCP12Field('next_check_date', oneYearMinusOneDayUK(today));
  _clearCP12Sigs();
  for (let i = 1; i <= 5; i++) { setCP12Field(`defect_${i}`, 'N/A'); setCP12Field(`defect_warn_${i}`, 'N/A'); }
  setCP12Field('remedial_action', 'N/A');
  setCP12Field('work_details', 'N/A');
  syncSettingsToCP12Form();
  if (typeof loadCP12Logo === 'function') loadCP12Logo(); // signatures.js global during migration
  _setGasViewMode(false);
  setTimeout(function () { if (typeof _attachGasFormAC === 'function') _attachGasFormAC(); }, 0); // still global
  const wizard = document.getElementById('mobile-gas-wizard');
  const wrap = document.getElementById('cp12Wrap');
  if (wizard && wrap) {
    wrap.style.display = 'none';
    gwInitState();
    gwPreloadDir();
    wizard.hidden = false;
    gwRender();
  }
  const _tvb2 = document.getElementById('btn-gas-toggle-view');
  if (_tvb2) { _tvb2.textContent = '📄 A4 Form'; _tvb2.hidden = !isAdmin(); }
  const _ginNewEl = document.getElementById('gas-internal-notes');
  if (_ginNewEl) _ginNewEl.value = '';
}

// Returns false when the certificate cannot be read: the form then still holds whatever was there before.
// fromList is for the PDF: when the read fails (or there is no signal) this certificate's row on the list, read
// earlier or the copy saved on this device, fills the form instead, and the screen says so.
export async function loadGasForm(id, failed = 'Could not load the certificate. Check your signal and try again.', fromList = false) {
  showOverlay('Loading…');
  let r = null;
  if (navigator.onLine) r = (await sb.from('gas_certs').select('*').eq('id', id).single()).data;
  const copy = !r && fromList ? state.gasReports.find(x => x.id === id) : null;
  hideOverlay();
  if (!r && !copy) { toast(failed, 'error'); return false; }
  if (copy) { r = copy; toast(copyNote(), 'warn', 8000); }
  state.gasDirty = false;
  state.editingGasId = id; _gasQueueId = null; _gasNewId = null;
  dupResetCheck('gas');
  document.getElementById('gas-form-title').textContent = r.ref_number ? `View — ${r.ref_number}` : 'View Gas';
  document.getElementById('gas-form-ref').textContent = r.ref_number || 'Draft';
  document.querySelectorAll('#cp12Wrap [data-field]').forEach(el => {
    if (el.tagName === 'BUTTON') { const o = (el.dataset.options || '').split(','); el.dataset.current = o[0] || ''; el.textContent = o[0] || ''; }
    else if (el.tagName !== 'INPUT' || !el.readOnly) el.value = '';
  });
  for (let n = 1; n <= 5; n++) { const c = document.getElementById(`cp12App${n}`); if (c && c.classList.contains('is-disabled')) toggleCP12AppRow(n); }
  _clearCP12Sigs();   // the certificate opened before must not leave its signatures behind
  populateCP12Form(r); syncSettingsToCP12Form(); gwInitStateFromRecord(r);
  if (typeof loadCP12Logo === 'function') loadCP12Logo(); // signatures.js global during migration
  updateAddApplianceBtn();
  setTimeout(function () { if (typeof _attachGasFormAC === 'function') _attachGasFormAC(); }, 0);
  const _mwz = document.getElementById('mobile-gas-wizard');
  const _cwp = document.getElementById('cp12Wrap');
  if (_mwz) _mwz.hidden = true; if (_cwp) _cwp.style.display = '';
  const _tvb = document.getElementById('btn-gas-toggle-view');
  if (_tvb) _tvb.textContent = '📱 Wizard';
  if (window._applyCP12Zoom) _applyCP12Zoom();
  const btnC = document.getElementById('btn-gas-complete');
  const _gcb = document.getElementById('gas-completed-banner');
  if (r.status === 'completed') {
    btnC.disabled = true; btnC.dataset.completed = '1'; if (_gcb) _gcb.hidden = false;
    const _loadAdm = isAdmin();
    document.getElementById('btn-gas-pdf').hidden = !_loadAdm;
    document.getElementById('btn-gas-print').hidden = !_loadAdm;
    document.getElementById('btn-gas-email').hidden = false;
  } else { btnC.disabled = false; btnC.dataset.completed = ''; if (_gcb) _gcb.hidden = true; }
  const _ginEl = document.getElementById('gas-internal-notes');
  if (_ginEl) _ginEl.value = r.internal_notes || '';
  navigate('gas-new');
  _setGasViewMode(true);
  return true;
}

export function getGasFormData() { return collectCP12FormData(); }

export function _setGasViewMode(isView) {
  const wrap = document.getElementById('cp12Wrap');
  const btnEdit = document.getElementById('btn-gas-edit');
  const btnSave = document.getElementById('btn-gas-save');
  const btnComplete = document.getElementById('btn-gas-complete');
  const btnToggle = document.getElementById('btn-gas-toggle-view');
  if (!wrap || !btnEdit || !btnSave || !btnComplete) return;
  const _isAdm = isAdmin();
  if (btnToggle) btnToggle.hidden = !_isAdm;
  if (isView) {
    wrap.classList.add('is-view');
    wrap.style.pointerEvents = 'none';
    btnEdit.hidden = !_isAdm;
    btnSave.hidden = true;
    btnComplete.hidden = true;
  } else {
    wrap.classList.remove('is-view');
    wrap.style.pointerEvents = '';
    btnEdit.hidden = true;
    btnSave.hidden = !_isAdm;
    btnComplete.hidden = !_isAdm;
    if (state.editingGasId && document.getElementById('btn-gas-complete').dataset.completed === '1')
      btnComplete.disabled = true;
  }
}

export function enterGasEditMode() {
  _setGasViewMode(false);
  const title = document.getElementById('gas-form-title');
  if (title) title.textContent = title.textContent.replace(/^View/, 'Edit');
}

// ── CP12 validation ───────────────────────────────────────

export function cp12HasAppliance() {
  for (let n = 1; n <= 5; n++) {
    const card = document.getElementById(`cp12App${n}`);
    if (card && !card.classList.contains('is-disabled') && (cp12Field(`app${n}_location`) || cp12Field(`app${n}_type`))) return true;
  }
  return false;
}

export function cp12RequireAppliance() {
  if (cp12HasAppliance()) return true;
  toast('Please fill in at least one appliance before continuing.', 'error', 5000);
  const appEl = document.getElementById('applianceCards');
  if (appEl) appEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  return false;
}

// ── CP12 save / complete ──────────────────────────────────

export async function saveGas(_fromMgw) {
  if (!_fromMgw && mgwActive()) gwSyncToCP12();
  const d = getGasFormData();
  if (!d.install_address) { toast('Installation address required', 'error'); return false; }
  if (!state.editingGasId && !_gasNewId) _gasNewId = crypto.randomUUID?.() ?? null;
  if (await mustKeepOnDevice()) {
    const _gasIntNotes = (document.getElementById('gas-internal-notes')?.value || '').trim();
    const _gasForm = { ...d, internal_notes: _gasIntNotes, status: 'draft' };
    // A new certificate saved again updates its queued copy: a second copy would upload as a second certificate
    const _gasUpdated = !state.editingGasId && _gasQueueId != null && await idbPatchById(_gasQueueId, { form: _gasForm });
    if (!_gasUpdated) {
      const _gasLocal = await idbEnqueue({ type: 'gas_upsert', form: _gasForm, supabaseId: state.editingGasId || null, ...(!state.editingGasId && _gasNewId && { newId: _gasNewId }), userId: state.currentUser.id, ts: Date.now() });
      if (!state.editingGasId) _gasQueueId = _gasLocal;
    }
    refreshSyncBadge();
    state.gasDirty = false;
    toast('Saved offline — will sync when back online', 'success');
    return true;
  }
  showOverlay('Saving…');
  let err;
  const _gasIntNotes = (document.getElementById('gas-internal-notes')?.value || '').trim();
  if (state.editingGasId) {
    ({ error: err } = await sb.from('gas_certs').update({ ...d, internal_notes: _gasIntNotes, updated_at: new Date().toISOString(), updated_by: (state.currentUser && state.currentUser.id) ? state.currentUser.id : null }).eq('id', state.editingGasId));
  } else {
    const { data: c, error: e } = await sb.from('gas_certs').insert({ ...d, internal_notes: _gasIntNotes, status: 'draft', created_by: state.currentUser.id, ...(_gasNewId && { id: _gasNewId }) }).select().single();
    err = e; if (c) state.editingGasId = c.id;
    if (e && e.code === '23505' && _gasNewId) {
      // Already there: an earlier save of this certificate got through (its reply was lost, or its queued copy uploaded). Save over it.
      const { data: u, error: ue } = await sb.from('gas_certs').update({ ...d, internal_notes: _gasIntNotes, updated_at: new Date().toISOString(), updated_by: (state.currentUser && state.currentUser.id) ? state.currentUser.id : null }).eq('id', _gasNewId).select('id');
      err = ue || (u && u.length ? null : { message: 'The server did not save the certificate' });
      if (!err) state.editingGasId = _gasNewId;
    }
  }
  hideOverlay();
  if (err) { toast('Save failed: ' + err.message, 'error'); return false; }
  // First saved offline? Its queued copy still says what it said then: bring it up to date, so uploading it later changes nothing
  if (_gasQueueId != null && state.editingGasId) await idbPatchById(_gasQueueId, { form: { ...d, internal_notes: _gasIntNotes, status: 'draft' }, supabaseId: state.editingGasId, newId: state.editingGasId }).catch(() => {});
  state.gasDirty = false; toast('Saved ✓', 'success');
  if (state.editingGasId) {
    const ref = document.getElementById('gas-form-ref').textContent || 'Draft';
    document.getElementById('gas-form-title').textContent = `View — ${ref}`;
    _setGasViewMode(true);
  }
  return true;
}

export async function completeGas() {
  if (await mustKeepOnDevice()) {
    const saved = await saveGas();
    if (saved) toast('Draft saved offline — come back online to issue the final certificate', 'info', 5000);
    return;
  }
  if (!cp12RequireAppliance()) return;
  const d = getGasFormData();
  if (!d.install_address || !d.cert_date) { toast('Address and date required', 'error'); return; }
  const _gasEng = (d.engineer || '').trim();
  if (!_gasEng) {
    toast('Engineer name is required — please fill in the engineer field before issuing', 'error');
    const _engEl = document.querySelector('[data-field="issuer_name"]');
    if (_engEl) _engEl.focus();
    return;
  }
  // Another certificate for this property in the last two weeks may be a double (the wizard has already asked)
  if (!(await dupBeforeIssue('gas', [d.install_address, d.install_postcode], gasOwnId()))) return;
  const saved = await saveGas();
  if (!saved) return;
  showOverlay('Issuing certificate…');
  let refNum, certBaseRef;
  try { ({ ref: refNum, baseRef: certBaseRef } = await buildCertRefSeq(d.install_address || '', d.install_postcode, 'gas')); }
  catch { hideOverlay(); toast(NO_NUMBER, 'error'); _setGasViewMode(false); return; }   // stays a draft, unlocked for another go
  const { error } = await sb.from('gas_certs').update({ status: 'completed', ref_number: refNum, base_ref: certBaseRef, completed_at: new Date().toISOString() }).eq('id', state.editingGasId);
  hideOverlay();
  if (error) { toast('Error issuing: ' + error.message, 'error'); return; }
  document.getElementById('gas-form-ref').textContent = refNum;
  document.getElementById('gas-form-title').textContent = `View — ${refNum}`;
  const _isAdm = isAdmin();
  document.getElementById('btn-gas-pdf').hidden = !_isAdm;
  document.getElementById('btn-gas-print').hidden = !_isAdm;
  document.getElementById('btn-gas-email').hidden = false;
  setCP12Field('cert_ref', refNum); setCP12Field('cert_ref_p2', refNum);
  toast(`Gas cert issued: ${refNum}`, 'success', 5000);
  _setGasViewMode(true);
  if (typeof _dirCerts !== 'undefined') _dirCerts = null; // still global
  if (typeof _autoSaveDirAfterCert === 'function') _autoSaveDirAfterCert('gas', getGasFormData()).catch(() => {}); // still global
  const _gasRecipEl = document.querySelector('[data-field="recipient_email"]');
  const _gasRecip = (_gasRecipEl ? _gasRecipEl.value : '').trim() || d.recipient_email || '';
  if (_gasRecip) toast('Auto-email being sent to ' + _gasRecip, 'info', 4000);
  emailGas(true);
}

// ── CP12 init ─────────────────────────────────────────────

export function initCP12Form() {
  buildCP12ApplianceCards();
  refreshChoiceGroups();
  // Address autocomplete on install + landlord address fields
  const _ia = document.querySelector('[data-field="install_address"]');
  if (_ia) attachAddressAutocomplete(_ia, {
    onSelect(a) {
      setCP12Field('install_address', [a.line1, a.line2, a.line3].filter(Boolean).join('\n'));
      setCP12Field('install_postcode', a.postcode);
    }
  });
  // Lazy-load directory so localSuggest has data when user starts typing
  if (!_cpDir.properties) {
    window.dirLoad?.('properties').then(data => { if (data) _cpDir.properties = data; });
  }

  // Directory suggest on the client/landlord NAME input
  const _llName = document.getElementById('cp12-ll-name');
  if (_llName) attachAddressAutocomplete(_llName, {
    onSelect() {},
    localSuggest(q) {
      return _cpDirSuggest(q, p => {
        const ni = document.getElementById('cp12-ll-name');
        if (ni) ni.value = p.name || '';
        setCP12Field('landlord_address', [p.addr1, p.addr2, p.addr3 || p.town].filter(Boolean).join('\n'));
        setCP12Field('landlord_postcode', p.postcode || '');
      });
    }
  });

  const _laDiv = document.querySelector('[data-field="landlord_address"]');
  const _la = _laDiv ? (_laDiv.querySelector('textarea') || _laDiv) : null;
  if (_la) attachAddressAutocomplete(_la, {
    onSelect(a) {
      setCP12Field('landlord_address', [a.line1, a.line2, a.line3, a.town].filter(Boolean).join('\n'));
      setCP12Field('landlord_postcode', a.postcode);
    },
    localSuggest(q) {
      return _cpDirSuggest(q, p => {
        const ni = document.getElementById('cp12-ll-name');
        if (ni) ni.value = p.name || '';
        setCP12Field('landlord_address', [p.addr1, p.addr2, p.addr3 || p.town].filter(Boolean).join('\n'));
        setCP12Field('landlord_postcode', p.postcode || '');
      });
    }
  });
  document.querySelectorAll('#cp12Wrap .fast-date').forEach(el => attachFastDateInput(el));
  // Signature pads — initCP12SigPad is in signatures.js (still global during migration)
  document.querySelectorAll('#cp12Wrap .sig-canvas').forEach(c => {
    if (typeof initCP12SigPad === 'function') initCP12SigPad(c);
  });
  // Auto-save every 4 seconds
  setInterval(function () {
    try { if (hasSignIn()) localStorage.setItem('cp12_autosave_v1', JSON.stringify(collectCP12FormData())); } catch (e) {}
  }, 4000);
  // Live reference number preview, for a new certificate only. Like PAT, the boxes stay empty until the next free number
  // has been read: never a guess. A certificate that is already saved keeps the number it has.
  let _gasSerialLookup = null;
  function _refreshGasRef() {
    if (state.editingGasId) return;
    const addr = cp12Field('install_address');
    const pc = cp12Field('install_postcode');
    if (!addr) return;
    const { prefix } = _refSettings('gas');
    const yy = String(new Date().getFullYear()).slice(-2);
    const score = _pcScore(pc || _extractPC(addr));
    const addrPart = _refAddrPart(addr);
    const serial = state.cachedNextGasSerial;
    const ref = serial ? `${prefix}${serial}${yy}${score} / ${addrPart}` : '';
    setCP12Field('cert_ref', ref);
    setCP12Field('cert_ref_p2', ref);
    if (!serial && navigator.onLine && !_gasSerialLookup) {
      _gasSerialLookup = buildCertRefSeq(addr, pc, 'gas').then(({ baseRef }) => {
        const m = (baseRef || '').match(/(\d+)$/);
        if (m) { state.cachedNextGasSerial = parseInt(m[1]); _refreshGasRef(); }
      }).catch(() => {}).finally(() => { _gasSerialLookup = null; });
    }
  }
  const _addrEl = document.querySelector('[data-field="install_address"]');
  const _pcEl = document.querySelector('[data-field="install_postcode"]');
  if (_addrEl) _addrEl.addEventListener('input', _refreshGasRef);
  if (_pcEl) _pcEl.addEventListener('input', _refreshGasRef);
  // Auto-capitalize
  document.querySelectorAll('#cp12Wrap input[type="text"]:not([readonly]),#cp12Wrap textarea').forEach(function (el) {
    el.addEventListener('input', function () { if (typeof liveCapitalize === 'function') liveCapitalize(this); }); // still global
  });
  // Auto-resize appliance textareas
  const _appTextareas = document.querySelectorAll('#cp12Wrap .appliance-value-cell textarea');
  _appTextareas.forEach(function (el) {
    el.addEventListener('input', function () { _cp12ResizeTA(this, true); });
    _cp12ResizeTA(el);
  });
  _cp12WatchAppCells(_appTextareas);
  // Boiler autofill
  for (let n = 1; n <= 5; n++) {
    (function (row) {
      const el = document.querySelector(`[data-field="app${row}_type"]`);
      if (!el) return;
      el.addEventListener('input', function () {
        if (/boiler/i.test(this.value)) {
          setCP12Field(`app${row}_flue_type`, 'RS');
          setCP12Field(`app${row}_flue_flow`, 'Pass');
        } else if (/hob|cooker/i.test(this.value)) {
          setCP12Field(`app${row}_flue_type`, 'FL');
          setCP12Field(`app${row}_combustion`, 'N/A');
        }
      });
    })(n);
  }
  // Live certificate preview
  const _cp12Wrap = document.getElementById('cp12Wrap');
  if (_cp12Wrap) {
    _cp12Wrap.addEventListener('input', doGasPreview);
    _cp12Wrap.addEventListener('change', doGasPreview);
  }
  setTimeout(doGasPreview, 300);
}
