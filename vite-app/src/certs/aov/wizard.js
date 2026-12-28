// ============================================================
//  aov/wizard.js: the AOV (smoke ventilation) certificate wizard: the questions, the live preview, and saving.
//  Opening, printing, PDF, the list, edit and delete are in history.js (re-exported at the bottom of the imports).
//  Everything exported here can be called from the page's buttons: main.js puts every export on window.
//
//  Steps: Type, Dates, Premises, Client, System, Vents, Checks, Tests, Defects, Outcome, Review.
//  Nothing about the company or the engineer is written in here: it comes from Settings → AOV Panel (lib/aov-settings.js).
// ============================================================
import { sb } from '../../lib/supabase.js';
import { state, isAdmin } from '../../lib/state.js';
import { toast, showOverlay, hideOverlay, confirm2, esc } from '../../lib/utils.js';
import { getSetting } from '../../lib/settings.js';
import { navigate } from '../../nav/navigation.js';
import { aovCompany, aovAutoEmailOn } from '../../lib/aov-settings.js';
import { buildCertRefSeq, NO_NUMBER, _pcScore, _refAddrPart } from '../_core/refgen.js';
import { attachAddressAutocomplete } from '../../lib/address-autocomplete.js';
import { mountDateStep, ukToIso, isoToUk } from '../../lib/date-step.js';
import { paginateWhenReady } from '../_core/paginate.js';
import { idbEnqueue, refreshSyncBadge, mustKeepOnDevice } from '../../lib/offline.js';
import { aovBuildCertHTML } from './pdf.js';
import { planIssues, freezePlans, hasPlans } from '../../lib/plan-bridge.js';
import { plansCardHtml, plansOpen, plansOpt, plansRemove, plansStatus, plansSummaryHtml } from '../../lib/plan-card.js';
import { aovOpenCert } from './history.js';
import {
  AOV_TYPES, PURPOSES, SYSTEM_TYPES, STANDARDS, PREMISES_TYPES, SERVICE_CHECKS, INSTALL_CHECKS, COMM_TESTS, HAND_DOCS, INTERFACES, IF_STATES,
  VENT_TYPES, SEVERITIES, DEFECT_STATUSES, OUTSTANDING_STATUSES, OUTCOMES, suggestOutcome, missingItems, failsWithoutNote
} from './data.js';
import { W, setW, initAov, normaliseW, STEPS, STEP_LABELS, AUTOSAVE_KEY, datesOk, addMonths, fullScope, isHighRise, isInstall } from './model.js';

export * from './history.js';

let _dir = { properties: null };
let _previewTimer = null, _saveTimer = null, _dates = null, _refBusy = false, _lastStep = -1;

const EQUIPMENT_TYPES = ['Control panel', 'Smoke detector', 'AOV switch or call point', 'Firefighter\'s switch', 'Actuator', 'Window vent', 'Roof vent', 'Louvre vent', 'Damper', 'Sounder or beacon', 'Power supply or batteries', 'Cable'];
const INSTRUMENT_NAMES = ['Multimeter', 'Battery tester', 'Stopwatch', 'Insulation resistance tester', 'Test instrument'];
const RANK = { 'FAIL': 0, 'UNSATISFACTORY': 0, 'PASS WITH ADVISORIES': 1, 'OUTSTANDING': 1, 'PASS': 2, 'SATISFACTORY': 2 };

// ── Starting, saving a draft, the live preview ────────────────────────────────
export function startNewAov() {
  initAov();
  navigate('aov-new');
}

// A draft kept on this device while a certificate is filled in (not while an existing one is being edited: that one stays as it is
// until Issue is pressed). The signature picture is left out: it comes from Settings again when the draft is restored.
function _autosave() {
  if (!W.certType || W._editId) return;
  try { localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(W, (k, v) => (k === 'enggSigData' || k === '_savedDraft') ? undefined : v)); } catch (e) {}
}
function _autosaveSoon() { clearTimeout(_saveTimer); _saveTimer = setTimeout(_autosave, 600); }

function _schedulePreview(ms) { clearTimeout(_previewTimer); _previewTimer = setTimeout(_updateLivePreview, ms === undefined ? 50 : ms); }
function _touch() { _schedulePreview(250); _autosaveSoon(); }

function _updateLivePreview() {
  const iframe = document.getElementById('aov-live-preview');
  if (!iframe) return;
  try {
    let scrollY = 0;
    try { scrollY = iframe.contentWindow.scrollY || 0; } catch (e) {}
    const html = aovBuildCertHTML(Object.assign({}, W));
    iframe.contentDocument.open();
    iframe.contentDocument.write(html);
    iframe.contentDocument.close();
    paginateWhenReady(iframe.contentDocument).then(function () {
      if (scrollY > 0) { try { iframe.contentWindow.scrollTo(0, scrollY); } catch (e) {} }
    });
  } catch (e) {}
}

export function aovUpdateSubtitle() {
  const hs = document.getElementById('aovwiz-header-sub'); if (!hs) return;
  const addr1 = (W.premAddr1 || '').trim(), pc = (W.premPostcode || '').trim();
  const addrStr = [addr1, pc].filter(Boolean).join(', ');
  if (W.baseRef && addrStr) {
    const yy = String(new Date().getFullYear()).slice(-2);
    const addrForRef = [addr1, (W.premAddr2 || '').trim()].filter(Boolean).join(' ');
    W.ref = W.baseRef + yy + _pcScore(pc) + ' / ' + _refAddrPart(addrForRef);
    hs.textContent = W.baseRef + ' · ' + addrStr;
  } else if (W.baseRef) {
    hs.textContent = (W.certType || 'AOV') + ' · ' + W.baseRef + ' · Awaiting address…';
  } else if (W.certType) {
    hs.textContent = W.certType + (navigator.onLine ? ' · Reserving ref…' : ' · Number given on upload');
  } else {
    hs.textContent = 'BS 7346-8 Smoke Ventilation Certificate';
  }
}

// ── Small HTML helpers ────────────────────────────────────────────────────────
const has = v => v !== undefined && v !== null && String(v).trim() !== '';

// A text box for W[key] (or W[o.obj][key]). o: { opt, ph, type, w, area, rows, id, after, hint, obj }
function fld(label, key, o) {
  o = o || {};
  const v = o.obj ? (W[o.obj] || {})[key] : W[key];
  const call = o.obj ? "aovSetIn('" + o.obj + "','" + key + "',this.value)" : "aovSet('" + key + "',this.value)";
  const common = (o.id ? ' id="' + o.id + '"' : '') + ' oninput="' + call + (o.after || '') + '" placeholder="' + esc(o.ph || '') + '"';
  const input = o.area
    ? '<textarea rows="' + (o.rows || 2) + '"' + common + ' style="width:100%;font-size:13px;resize:vertical">' + esc(v || '') + '</textarea>'
    : '<input type="' + (o.type || 'text') + '"' + (o.type === 'number' ? ' min="0" step="any"' : '') + common + ' value="' + esc(v || '') + '"' + (o.w ? ' style="max-width:' + o.w + '"' : '') + '>';
  return '<div class="wiz-field"><label>' + esc(label) + (o.opt ? ' <span class="lbl-opt">(optional)</span>' : '') + '</label>' + input
    + (o.hint ? '<div style="font-size:11px;color:var(--muted);margin-top:3px;line-height:1.45">' + o.hint + '</div>' : '') + '</div>';
}

// Chips for W[key]: one choice
function chips(key, list, o) {
  o = o || {};
  const cur = W[key];
  return '<div class="chip-row">' + list.map(v => {
    const val = Array.isArray(v) ? v[0] : v, label = Array.isArray(v) ? v[1] : v;
    return '<button type="button" class="chip' + (cur === val ? ' on' : '') + '" onclick="' + (o.toggle ? 'aovToggle' : 'aovPick') + "('" + key + "','" + esc(val) + '\')">' + esc(label) + '</button>';
  }).join('') + '</div>';
}
function chipField(label, key, list, o) {
  o = o || {};
  return '<div class="wiz-field"><label>' + esc(label) + (o.opt ? ' <span class="lbl-opt">(optional)</span>' : '') + '</label>' + chips(key, list, o) + '</div>';
}

// Pass / Fail / Advisory / N/A chips. act(value) gives the onclick code.
function resChips(act, cur, withAdvisory) {
  const defs = [['PASS', 'Pass', 'chip-pass'], ['FAIL', 'Fail', 'chip-fail']].concat(withAdvisory ? [['ADVISORY', 'Adv', 'chip-attn']] : []).concat([['N/A', 'N/A', 'chip-na']]);
  return defs.map(d => '<button type="button" class="chip ' + d[2] + (cur === d[0] ? ' on' : '') + '" onclick="' + act(d[0]) + '">' + d[1] + '</button>').join('');
}

function nav(nextLabel) {
  return '<div class="wiz-nav"><button onclick="aovBack()" class="btn-sm"><i class="fa-solid fa-arrow-left"></i> Back</button><button onclick="aovNext()" class="btn-primary">' + nextLabel + ' <i class="fa-solid fa-arrow-right"></i></button></div>';
}
const sub = t => '<div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border)"><div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">' + t + '</div></div>';
const note = (t, tone) => {
  const c = tone === 'warn' ? ['#fffbeb', '#fcd34d', '#92400e', 'fa-triangle-exclamation', '#b45309'] : tone === 'bad' ? ['#fef2f2', '#fca5a5', '#7f1d1d', 'fa-circle-exclamation', '#dc2626']
    : tone === 'good' ? ['#f0fdf4', '#86efac', '#166534', 'fa-rotate', '#16a34a'] : ['#eff6ff', '#bfdbfe', '#1e40af', 'fa-circle-info', '#2563eb'];
  return '<div style="display:flex;gap:8px;align-items:flex-start;background:' + c[0] + ';border:1px solid ' + c[1] + ';border-radius:8px;padding:9px 12px;margin-bottom:12px"><i class="fa-solid ' + c[3] + '" style="color:' + c[4] + ';font-size:13px;margin-top:2px;flex-shrink:0"></i><span style="font-size:12px;color:' + c[2] + ';line-height:1.5">' + t + '</span></div>';
};

// A box for one row of a list (a vent, a defect, ...) with its own remove button
function rowCard(title, arr, i, inner) {
  return '<div class="fire-det-card"><div class="fire-det-header"><span class="fire-det-num">' + esc(title) + '</span><button type="button" class="fire-det-remove" onclick="aovRemoveRow(\'' + arr + '\',' + i + ')"><i class="fa-solid fa-trash-can"></i> Remove</button></div>' + inner + '</div>';
}
function rIn(arr, i, label, key, o) {
  o = o || {};
  const v = (W[arr][i] || {})[key];
  const common = ' oninput="aovRow(\'' + arr + '\',' + i + ',\'' + key + '\',this.value)" placeholder="' + esc(o.ph || '') + '"';
  const input = o.area
    ? '<textarea rows="' + (o.rows || 2) + '"' + common + ' style="width:100%;font-size:13px;resize:vertical">' + esc(v || '') + '</textarea>'
    : '<input type="' + (o.type || 'text') + '"' + (o.type === 'number' ? ' min="0" step="any"' : '') + common + ' value="' + esc(v || '') + '"' + (o.list ? ' list="' + o.list + '"' : '') + '>';
  return '<div class="wiz-field" style="margin:0' + (o.span ? ';grid-column:1/-1' : '') + '"><label style="font-size:10px">' + esc(label) + '</label>' + input + '</div>';
}
function rSel(arr, i, label, key, list) {
  const v = (W[arr][i] || {})[key] || '';
  return '<div class="wiz-field" style="margin:0"><label style="font-size:10px">' + esc(label) + '</label><select onchange="aovRow(\'' + arr + '\',' + i + ',\'' + key + '\',this.value)"><option value="">—</option>'
    + list.map(x => '<option' + (v === x ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select></div>';
}
function rRes(arr, i, key, label, withAdvisory) {
  const cur = (W[arr][i] || {})[key];
  return '<div class="wiz-field" style="margin:0;grid-column:1/-1"><label style="font-size:10px">' + esc(label || 'Result') + '</label><div class="chip-row">'
    + resChips(v => "aovRowPick('" + arr + "'," + i + ",'" + key + "','" + v + "')", cur, withAdvisory) + '</div></div>';
}
const grid2 = inner => '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 10px">' + inner + '</div>';
const addBtn = (fn, label) => '<button type="button" class="fire-det-add-btn" onclick="' + fn + '"><i class="fa-solid fa-plus"></i> ' + label + '</button>';
const smallAddBtn = (fn, label) => '<button type="button" class="fire-defect-add-btn" onclick="' + fn + '"><i class="fa-solid fa-plus"></i> ' + label + '</button>';

// ── Checklists: Pass / Fail / Advisory / N/A, with one tap to fill the rest ───
const _fitted = label => /\(if fitted\)/i.test(label);

// Fills (or, when dry, only counts) the items still blank. Equipment that may not be fitted is left for the engineer to answer,
// so a certificate never says Pass for something that is not there.
function _bulkApply(store, defs, mode, dry) {
  const pass = mode === 'pass', items = W[store], full = fullScope();
  let done = 0, left = 0;
  defs.forEach(g => g[1].forEach(it => {
    if (it[2] === 'annual' && !full) return;
    if (items[it[0]]) return;
    const fitted = _fitted(it[1]);
    if (pass && fitted) { left++; return; }
    if (!pass && !fitted) return;
    if (!dry) items[it[0]] = pass ? 'PASS' : 'N/A';
    done++;
  }));
  return { done, left };
}
function _bulkBar(store, defs) {
  const nPass = _bulkApply(store, defs, 'pass', true).done, nNa = _bulkApply(store, defs, 'na', true).done;
  if (!nPass && !nNa) return '';
  let h = '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 12px;padding:10px 12px;background:var(--surface2);border-radius:8px">';
  h += '<span style="font-size:12px;color:var(--muted);flex:1 1 190px;line-height:1.4">Pass all leaves out equipment that may not be fitted: answer those yourself, or set them N/A together.</span>';
  if (nPass) h += '<button type="button" class="chip chip-pass" onclick="aovBulk(\'' + store + '\',\'pass\')"><i class="fa-solid fa-check" style="font-size:10px;margin-right:3px"></i>Pass all (' + nPass + ')</button>';
  if (nNa) h += '<button type="button" class="chip" onclick="aovBulk(\'' + store + '\',\'na\')">Set the rest N/A (' + nNa + ')</button>';
  return h + '</div>';
}
function checkBlock(defs, store) {
  const items = W[store], full = fullScope();
  let h = _bulkBar(store, defs);
  let total = 0, filled = 0;
  defs.forEach(g => {
    h += '<div style="margin-bottom:14px"><div style="font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--accent);border-bottom:2px solid var(--accent);padding-bottom:5px;margin-bottom:8px">' + esc(g[0]) + '</div>';
    g[1].forEach(it => {
      const id = it[0], v = items[id] || '';
      if (it[2] === 'annual' && !full) {
        h += '<div style="padding:5px 0;border-bottom:1px solid var(--border);font-size:12px;color:var(--muted);line-height:1.3">' + esc(it[1]) + ' <em>(annual visit only: not part of this visit)</em></div>';
        return;
      }
      total++; if (v) filled++;
      h += '<div style="padding:5px 0;border-bottom:1px solid var(--border)"><div style="display:flex;align-items:center;justify-content:space-between;gap:8px">'
        + '<span style="font-size:12.5px;flex:1;line-height:1.3">' + esc(it[1]) + '</span>'
        + '<div style="display:flex;gap:3px;flex-shrink:0">' + resChips(r => "aovCheck('" + store + "','" + id + "','" + r + "')", v, true) + '</div></div>';
      if (v === 'FAIL' || v === 'ADVISORY' || has((W.checkNotes || {})[id])) {
        h += '<input value="' + esc((W.checkNotes || {})[id] || '') + '" oninput="aovCheckNote(\'' + id + '\',this.value)" placeholder="' + (v === 'FAIL' ? 'What was wrong? (a Fail needs a note)' : 'Note') + '" style="width:100%;margin-top:5px;font-size:12px">';
      }
      h += '</div>';
    });
    h += '</div>';
  });
  return h + '<div style="font-size:11px;color:var(--muted);margin-top:4px;text-align:right">' + filled + ' of ' + total + ' items recorded</div>';
}

// ── The steps ─────────────────────────────────────────────────────────────────
function stepType() {
  let h = '<h2 class="wiz-title">Select Certificate Type</h2>';
  if (W._savedDraft) {
    const d = W._savedDraft;
    h += '<div class="wiz-restore-bar"><span>Unsaved draft found (' + esc(d.certType || 'AOV') + (d.premAddr1 ? ' · ' + esc(d.premAddr1) : '') + ')</span>'
      + '<button onclick="aovRestoreAutosave()" style="padding:4px 14px;border-radius:20px;border:none;background:var(--accent);color:#fff;font-size:12px;cursor:pointer;font-weight:600;white-space:nowrap">Restore</button>'
      + '<button onclick="aovDiscardAutosave()" style="padding:4px 12px;border-radius:20px;border:1px solid var(--border);background:transparent;color:var(--muted);font-size:12px;cursor:pointer;white-space:nowrap">Discard</button></div>';
  }
  h += '<div class="wiz-cards">';
  Object.keys(AOV_TYPES).forEach(id => {
    const t = AOV_TYPES[id];
    h += '<div class="wiz-card' + (W.certType === id ? ' sel' : '') + '" onclick="aovPick(\'certType\',\'' + id + '\')"><strong>' + esc(t.label) + '</strong><span>' + esc(t.sub) + '</span></div>';
  });
  h += '</div>';
  if (W.certType) {
    h += '<div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--border)">';
    h += '<div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:10px"><i class="fa-solid fa-clipboard-list" style="margin-right:5px"></i>Purpose of this certificate</div>';
    h += '<div class="wiz-field"><div class="chip-row">' + (PURPOSES[W.certType] || []).map(p => '<button type="button" class="chip' + (W.visitType === p[0] ? ' on' : '') + '" onclick="aovPick(\'visitType\',\'' + p[0] + '\')">' + esc(p[1]) + '</button>').join('') + '</div></div>';
    h += fld('Job / work order reference', 'jobRef', { opt: true, ph: 'e.g. WO-2026-00123', w: '220px' });
    h += '</div>';
  }
  h += '<div class="wiz-nav"><button onclick="aovNext()" class="btn-primary"' + (!W.certType ? ' disabled' : '') + '>Continue <i class="fa-solid fa-arrow-right"></i></button></div>';
  return h;
}

function stepDates() {
  const what = W.certType === 'AOV.1' ? 'first service' : W.certType === 'AOV.3' ? 'next inspection' : 'next service';
  return '<h2 class="wiz-title">Dates</h2><p style="color:var(--muted);font-size:13px;margin-bottom:12px">When was the visit, and when is the ' + what + ' due?</p><div id="aov-dates-mount"></div>' + nav('Continue to address');
}

function stepPremises() {
  let h = '<h2 class="wiz-title">Premises Details</h2>';
  h += fld('Premises Name', 'premisesName', { opt: true, ph: 'e.g. Crown House' });
  h += fld('Address Line 1 *', 'premAddr1', { id: 'aov-addr1', ph: 'House no. & street', after: ';aovUpdateSubtitle()' });
  h += fld('Address Line 2', 'premAddr2', { ph: 'District / area (optional)' });
  h += fld('Town / City', 'premAddr3', { ph: 'Town or city' });
  h += fld('Postcode *', 'premPostcode', { ph: 'e.g. SW1A 1AA', w: '140px', after: ';aovUpdateSubtitle()' });
  h += '<div class="wiz-field"><label>Property Type</label><div class="chip-row">';
  const show = W._ptShowMore ? PREMISES_TYPES : PREMISES_TYPES.slice(0, 6);
  show.forEach(pt => { h += '<button type="button" class="chip' + (W.premisesType === pt ? ' on' : '') + '" onclick="aovPick(\'premisesType\',\'' + esc(pt) + '\')">' + esc(pt) + '</button>'; });
  if (!W._ptShowMore) h += '<button type="button" class="chip" onclick="aovPick(\'_ptShowMore\',true)">More…</button>';
  h += '</div></div>';
  h += sub('The building');
  h += '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:0 10px">'
    + fld('Height (m)', 'buildingHeightM', { type: 'number', ph: 'e.g. 21', hint: 'Top floor above ground' })
    + fld('Storeys', 'storeys', { type: 'number', ph: 'e.g. 7' })
    + fld('Flats or units', 'flats', { type: 'number', opt: true, ph: 'e.g. 24' }) + '</div>';
  h += fld('Staircases served by the system', 'stairs', { opt: true, ph: 'e.g. 2', w: '120px' });
  h += fld('Where is the system logbook kept?', 'logbookLocation', { ph: 'e.g. Concierge desk, plant room' });
  h += '<div style="margin-bottom:8px"><button type="button" onclick="aovPickFromDirectory()" class="btn-sm"><i class="fa-solid fa-address-book"></i> Pick from directory</button></div>';
  return h + nav('Continue');
}

// The client address starts as a copy of the premises. While it is still that untouched copy it follows the premises, so
// correcting the premises address later (from any step) does not leave the old one on the certificate. Never on an issued
// certificate being edited: a printed address only changes when the engineer changes it.
function _followPremises() {
  if (W._clientAddrPrefilled === true && !W._editId && (W.premAddr1 || W.premPostcode)) {
    W.clientAddr1 = W.premAddr1 || ''; W.clientAddr2 = W.premAddr2 || ''; W.clientAddr3 = W.premAddr3 || ''; W.clientPostcode = W.premPostcode || '';
  }
}

function stepClient() {
  if (W._clientAddrPrefilled !== false && !W.clientAddr1 && !W.clientAddr2 && !W.clientAddr3 && !W.clientPostcode && (W.premAddr1 || W.premPostcode)) {
    W.clientAddr1 = W.premAddr1; W.clientAddr2 = W.premAddr2; W.clientAddr3 = W.premAddr3; W.clientPostcode = W.premPostcode;   // the first visit: start from the premises
    W._clientAddrPrefilled = true;
  }
  _followPremises();
  let h = '<h2 class="wiz-title">Client Details</h2>';
  h += fld('Client Name', 'clientName', { id: 'aov-client-name', ph: 'Full name or company' });
  const copied = W._clientAddrPrefilled ? '<span style="font-size:11px;color:#15803d;font-weight:400;margin-left:6px"><i class="fa-solid fa-clone"></i> Copied from premises: click to change</span>' : '';
  h += '<div class="wiz-field"><label>Client Address Line 1 *' + copied + '</label><div class="aac-wrap"><input id="aov-caddr1" value="' + esc(W.clientAddr1) + '" oninput="aovSet(\'clientAddr1\',this.value)" onfocus="aovClientAddrFocus()" placeholder="House no. &amp; street"><div class="aac-drop" style="display:none"></div></div></div>';
  h += fld('Address Line 2', 'clientAddr2') + fld('Town / City', 'clientAddr3') + fld('Postcode *', 'clientPostcode', { w: '140px' });
  h += fld('Client Email (for auto-send)', 'clientEmail', { type: 'email', ph: 'client@example.com' });
  h += fld('Contract / maintenance agreement reference', 'contractRef', { opt: true, ph: 'e.g. MAINT-2026-001' });
  h += sub('People on site');
  h += fld('Responsible Person', 'responsiblePerson', { opt: true, ph: 'Name of the person responsible for the building' });
  h += fld('Responsible Person title', 'responsiblePersonTitle', { opt: true, ph: 'e.g. Managing Agent, Building Owner' });
  h += fld('Responsible Person contact number', 'responsiblePersonTel', { opt: true, type: 'tel', ph: 'e.g. 07700 900123', w: '200px' });
  h += fld('Nominated person for the daily and weekly checks', 'nominatedPerson', { opt: true, ph: 'e.g. Site Manager' });
  h += fld('Site contact on the day', 'siteContact', { opt: true, ph: 'Name of the person who gave access' });
  h += fld('Site contact number', 'siteContactTel', { opt: true, type: 'tel', ph: 'e.g. 07700 900123', w: '200px' });
  return h + nav('Continue');
}

function stepSystem() {
  const inst = isInstall();
  let h = '<h2 class="wiz-title">System Details</h2>';
  if (W._sysPrefillNote) h += note(esc(W._sysPrefillNote), 'good');
  h += chipField('System Type *', 'sysType', SYSTEM_TYPES);
  h += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:0 10px">'
    + fld('Smoke zones', 'zones', { type: 'number', ph: 'e.g. 4' }) + fld('Number of panels', 'panelCount', { type: 'number', opt: true, ph: 'e.g. 1' }) + '</div>';
  h += fld('Control Panel Make *', 'panelMake', { ph: 'e.g. Aico, Gilberts, D+H, SE Controls' });
  h += fld('Control Panel Model', 'panelModel', { ph: 'Model' });
  h += fld('Panel Serial No.', 'panelSerial', { opt: true });
  h += fld('Panel location', 'panelLocation', { opt: true, ph: 'e.g. Ground floor lobby' });
  h += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:0 10px">'
    + fld('Smoke detectors', 'detectorCount', { type: 'number', opt: true, ph: 'e.g. 12' }) + fld('Firefighter\'s switches', 'ffSwitches', { type: 'number', opt: true, ph: 'e.g. 2' }) + '</div>';
  h += fld('Comfort or environmental ventilation', 'comfortFunctions', { opt: true, ph: 'e.g. Trickle-vent function on the stair-head vents, isolated for the test' });
  h += '<div class="wiz-field"><label>Standards followed</label><div class="chip-row">'
    + STANDARDS.map((s, i) => '<button type="button" class="chip' + ((W.standards || []).indexOf(s) >= 0 ? ' on' : '') + '" onclick="aovToggleStd(' + i + ')">' + esc(s) + '</button>').join('') + '</div></div>';
  h += fld('Other standards or guidance', 'standardsOther', { opt: true, ph: 'e.g. Manufacturer\'s instructions' });
  h += sub('Power supplies');
  h += fld('Primary supply', 'powerPrimary', { ph: 'e.g. Dedicated 230 V unswitched fused supply' });
  h += fld('Secondary supply (batteries)', 'powerSecondary', { ph: 'e.g. 2 x 12 V 7 Ah sealed lead-acid' });
  h += fld('UPS, ATS or generator', 'powerOther', { opt: true });
  h += chipField('Earth-leakage (RCD) device on the AOV circuits', 'rcdOnCircuits', ['None fitted', 'Fitted'], { toggle: true, opt: true });
  h += sub('References');
  h += fld('Smoke control strategy reference', 'strategyRef', { opt: true, ph: 'e.g. SCS-2026-14' });
  h += fld('Fire strategy or design reference' + (inst ? ' *' : ''), 'designRef', { opt: !inst, ph: 'e.g. drawing no., rev' });
  h += fld('Linked fire alarm certificate', 'faCertRef', { opt: true, ph: 'Reference of the fire alarm certificate' });
  h += fld('Cause and effect reference', 'ceRef', { opt: true });
  if (inst) h += fld('Designed by', 'designedBy', { opt: true, ph: 'Name of the designer' }) + fld('Date installation completed', 'installDate', { opt: true, ph: 'DD/MM/YYYY', w: '160px' });
  h += fld(inst ? 'Date brought into service' : 'Date first brought into service', 'inServiceDate', { opt: true, ph: 'DD/MM/YYYY', w: '160px' });
  h += sub('Interfaces &amp; linked equipment');
  INTERFACES.forEach(f => {
    const cur = (W.interfaces || {})[f[0]] || '';
    h += '<div style="padding:6px 0;border-bottom:1px solid var(--border)"><div style="font-size:12.5px;margin-bottom:5px">' + esc(f[1]) + '</div><div class="chip-row">'
      + IF_STATES.map(s => '<button type="button" class="chip' + (cur === s ? ' on' : '') + '" onclick="aovIface(\'' + f[0] + '\',\'' + s + '\')">' + s + '</button>').join('') + '</div>'
      + (cur ? '<input value="' + esc((W.interfaces || {})[f[0] + '_notes'] || '') + '" oninput="aovIfaceNote(\'' + f[0] + '\',this.value)" placeholder="Note (optional)" style="width:100%;margin-top:5px;font-size:12px">' : '') + '</div>';
  });
  h += sub('Scope &amp; variations');
  h += fld('Extent of the system covered', 'extent', { opt: true, area: true, ph: AOV_TYPES[W.certType] ? 'Left blank, the certificate gives the standard wording for this type' : '' });
  h += fld('Not covered', 'notCovered', { opt: true, area: true, ph: 'e.g. The fire alarm panel and the mechanical extract are not part of this certificate' });
  h += fld('Variations from BS 7346-8:2013', 'variations', { opt: true, area: true, ph: 'Leave blank if none: the certificate then says None' });
  return h + nav('Continue');
}

function ventCard(v, i) {
  return rowCard('Vent ' + (i + 1), 'vents', i,
    grid2(rIn('vents', i, 'Location *', 'location', { ph: 'e.g. Level 3 stair-head', span: true })
      + rSel('vents', i, 'Type', 'type', VENT_TYPES) + rIn('vents', i, 'Zone', 'zone', { ph: 'e.g. 3' })
      + rIn('vents', i, 'Make / model', 'model', { ph: 'Make and model' }) + rIn('vents', i, 'Serial no.', 'serial', { ph: 'Optional' })
      + rIn('vents', i, 'Free area (m²)', 'freeArea', { type: 'number', ph: 'e.g. 1.0' }) + rIn('vents', i, 'Design opening time (s)', 'designTime', { type: 'number', ph: 'e.g. 60' })
      + rIn('vents', i, 'Measured opening time (s)', 'openTime', { type: 'number', ph: 'e.g. 42' })
      + rRes('vents', i, 'result', 'Result', true)
      + rIn('vents', i, 'Note', 'note', { ph: 'Required for a Fail', span: true }))
    + (i > 0 ? '<button type="button" class="btn-sm" style="margin-top:8px" onclick="aovCopyVent(' + i + ')"><i class="fa-solid fa-clone"></i> Same make, type and times as the vent above</button>' : ''));
}
function equipCard(e, i) {
  return rowCard('Item ' + (i + 1), 'equipment', i,
    grid2(rIn('equipment', i, 'Item *', 'type', { ph: 'e.g. Control panel', list: 'aov-eq-types' }) + rIn('equipment', i, 'Location', 'location', { ph: 'Where it is fitted' })
      + rIn('equipment', i, 'Make / model', 'model', { ph: 'Make and model' }) + rIn('equipment', i, 'Serial or batch no.', 'serial', { ph: 'Optional' })
      + rIn('equipment', i, 'Zone', 'zone', { ph: 'e.g. 3' }) + rIn('equipment', i, 'Marking / standard', 'mark', { ph: 'e.g. CE, EN 12101-2' })
      + rRes('equipment', i, 'result', 'Result', true)
      + rIn('equipment', i, 'Note', 'note', { ph: 'Optional', span: true })));
}

function stepVents() {
  const inst = isInstall();
  const v = W.vents;
  let h = '<h2 class="wiz-title">' + (inst ? 'Vents &amp; Equipment' : 'Schedule of Vents') + '</h2>';
  h += '<p style="font-size:12px;color:var(--muted);margin-bottom:12px;line-height:1.5">Add each vent the certificate covers, with its opening time and result. Tap "Same make, type and times as the vent above" to save typing.</p>';
  h += v.map(ventCard).join('');
  h += addBtn('aovAddRow(\'vents\')', 'Add vent');
  if (v.length) h += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:-4px 0 10px">' + '<button type="button" class="btn-sm" onclick="aovAddVents(5)">+ 5 more vents</button></div>';
  const pass = v.filter(x => x.result === 'PASS').length, fail = v.filter(x => x.result === 'FAIL').length, adv = v.filter(x => x.result === 'ADVISORY').length;
  h += '<div style="font-size:12px;color:var(--muted);margin-bottom:10px">' + v.length + ' vent' + (v.length === 1 ? '' : 's') + ' · <span style="color:#16a34a">' + pass + ' passed</span> · <span style="color:#d97706">' + adv + ' advisory</span> · <span style="color:#dc2626">' + fail + ' failed</span></div>';
  h += fld('Notes on the vents', 'ventNotes', { opt: true, area: true, ph: 'e.g. Vents on level 5 were not accessible; tested from the stair-head' });
  if (inst) h += plansCardHtml(W, 'aov');
  if (inst) {
    h += sub('Equipment installed') + '<datalist id="aov-eq-types">' + EQUIPMENT_TYPES.map(t => '<option value="' + esc(t) + '">').join('') + '</datalist>';
    h += W.equipment.map(equipCard).join('');
    h += addBtn('aovAddRow(\'equipment\')', 'Add equipment');
    h += sub('Handover documents');
    HAND_DOCS.forEach(d => {
      const cur = (W.handDocs || {})[d[0]] || '';
      h += '<div style="padding:6px 0;border-bottom:1px solid var(--border)"><div style="font-size:12.5px;margin-bottom:5px">' + esc(d[1]) + '</div><div class="chip-row">'
        + ['Supplied', 'To follow', 'N/A'].map(s => '<button type="button" class="chip' + (cur === s ? ' on' : '') + '" onclick="aovDoc(\'' + d[0] + '\',\'' + s + '\')">' + s + '</button>').join('') + '</div></div>';
    });
  }
  return h + nav('Continue');
}

function stepChecks() {
  const inst = isInstall();
  let h = '<h2 class="wiz-title">' + (inst ? 'Installation &amp; Commissioning Checks' : 'Inspection &amp; Test Checklist') + '</h2>';
  if (!inst) {
    h += '<p style="font-size:12px;color:var(--muted);margin-bottom:10px;line-height:1.5">' + (fullScope() ? 'Full scope: every item applies to this visit.' : 'This is a 6-monthly or call-out visit, so the items marked "annual visit only" are not part of it.') + ' P = Pass, F = Fail (needs a note), Adv = Advisory, N/A = not fitted.</p>';
    h += checkBlock(SERVICE_CHECKS, 'checks');
  } else {
    h += '<p style="font-size:12px;color:var(--muted);margin-bottom:10px;line-height:1.5">P = Pass, F = Fail (needs a note), Adv = Advisory, N/A = not fitted.</p>';
    h += '<div style="font-size:13px;font-weight:700;margin:6px 0 8px">Installation checklist</div>' + checkBlock(INSTALL_CHECKS, 'installChecks');
    h += '<div style="font-size:13px;font-weight:700;margin:14px 0 8px">System tests (commissioning)</div>' + checkBlock(COMM_TESTS, 'commChecks');
  }
  return h + nav('Continue');
}

function stepTests() {
  const rd = W.readings || {};
  let h = '<h2 class="wiz-title">Tests &amp; Readings</h2>';
  h += '<div style="font-size:13px;font-weight:700;margin:2px 0 6px">Cause &amp; effect tests</div>';
  h += '<p style="font-size:12px;color:var(--muted);margin-bottom:10px;line-height:1.5">What operates, what should happen, and what did happen. Change or remove the usual rows to match the cause and effect chart.</p>';
  h += W.ceTests.map((c, i) => rowCard('Test ' + (i + 1), 'ceTests', i,
    grid2(rIn('ceTests', i, 'Input or event', 'input', { ph: 'e.g. Smoke detector on level 3', span: true }) + rIn('ceTests', i, 'Expected response', 'expected', { ph: 'What should happen', span: true })
      + rIn('ceTests', i, 'Actual response', 'actual', { ph: 'What happened', span: true }) + rRes('ceTests', i, 'result', 'Result', true) + rIn('ceTests', i, 'Note', 'note', { ph: 'Required for a Fail', span: true })))).join('');
  h += smallAddBtn('aovAddRow(\'ceTests\')', 'Add cause and effect test');
  h += sub('Power supply &amp; battery readings');
  h += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:0 10px">'
    + fld('Mains voltage at the panel (V)', 'mainsV', { obj: 'readings', type: 'number', ph: 'e.g. 231' }) + fld('Charger voltage, float (V)', 'floatV', { obj: 'readings', type: 'number', ph: 'e.g. 27.3' })
    + fld('Battery nominal voltage (V)', 'batteryV', { obj: 'readings', type: 'number', ph: 'e.g. 24' }) + fld('Battery capacity (Ah)', 'batteryAh', { obj: 'readings', type: 'number', ph: 'e.g. 7' })
    + fld('Voltage on load, mains removed (V)', 'loadV', { obj: 'readings', type: 'number', ph: 'e.g. 23.4' }) + fld('Alarm duration used (minutes)', 'alarmMin', { obj: 'readings', type: 'number', ph: 'e.g. 30' })
    + fld('Standby time calculated (hours)', 'standbyHrs', { obj: 'readings', type: 'number', ph: 'e.g. 72' }) + fld('Design standby time', 'standbyDesign', { obj: 'readings', opt: true, ph: 'e.g. 72 hours' }) + '</div>';
  h += fld('Battery make, type and capacity', 'batteryType', { obj: 'readings', ph: 'e.g. 2 x 12 V 7 Ah sealed lead-acid' });
  h += fld('Battery date code (age)', 'batteryDate', { obj: 'readings', opt: true, ph: 'e.g. 03/2025' });
  h += fld('Battery test method', 'batteryTest', { obj: 'readings', opt: true, ph: 'e.g. Mains removed, load applied, voltage recorded' });
  h += '<div class="wiz-field"><label>Overall battery result *</label><div class="chip-row">'
    + [['PASS', 'Pass', 'chip-pass'], ['FAIL', 'Fail', 'chip-fail']].map(d => '<button type="button" class="chip ' + d[2] + (String(rd.batteryResult || '').toUpperCase() === d[0] ? ' on' : '') + '" onclick="aovSetIn(\'readings\',\'batteryResult\',\'' + d[0] + '\',true)">' + d[1] + '</button>').join('') + '</div></div>';
  h += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:0 10px">'
    + fld('Longest vent opening time (s)', 'longestOpen', { obj: 'readings', type: 'number', opt: true }) + fld('Design maximum (s)', 'designMax', { obj: 'readings', type: 'number', opt: true }) + '</div>';
  h += fld('UPS or ATS service report dated', 'upsReport', { obj: 'readings', opt: true, ph: 'DD/MM/YYYY' });
  h += fld('Electrical installation certificate for the supply', 'eicRef', { obj: 'readings', opt: true, ph: 'Certificate reference' });
  h += sub('Test instruments used');
  h += '<datalist id="aov-instruments">' + INSTRUMENT_NAMES.map(t => '<option value="' + esc(t) + '">').join('') + '</datalist>';
  h += W.instruments.map((x, i) => rowCard('Instrument ' + (i + 1), 'instruments', i,
    grid2(rIn('instruments', i, 'Instrument', 'name', { list: 'aov-instruments', ph: 'e.g. Multimeter' }) + rIn('instruments', i, 'Make', 'make') + rIn('instruments', i, 'Model', 'model') + rIn('instruments', i, 'Serial no.', 'serial')
      + rIn('instruments', i, 'Calibration due', 'calDue', { ph: 'DD/MM/YYYY' })))).join('');
  h += smallAddBtn('aovAddRow(\'instruments\')', 'Add instrument');
  return h + nav('Continue');
}

function stepDefects() {
  const inst = isInstall();
  let h = '<h2 class="wiz-title">Defects &amp; Notices</h2>';
  h += '<div style="font-size:11.5px;color:var(--muted);line-height:1.6;margin-bottom:10px;padding:8px 10px;background:var(--surface2);border-radius:8px">'
    + SEVERITIES.map(s => '<div><strong style="color:var(--text)">' + s[0] + '</strong>: ' + esc(s[1]) + '</div>').join('') + '</div>';
  h += W.defects.map((d, i) => rowCard('Defect ' + (i + 1), 'defects', i,
    grid2(rIn('defects', i, 'Location', 'location', { ph: 'Where', span: true }) + rIn('defects', i, 'Defect or observation *', 'description', { area: true, ph: 'Describe the defect', span: true })
      + '<div class="wiz-field" style="margin:0;grid-column:1/-1"><label style="font-size:10px">Severity</label><div class="chip-row">'
      + SEVERITIES.map(s => '<button type="button" class="chip' + (d.severity === s[0] ? ' on' : '') + '" onclick="aovRowPick(\'defects\',' + i + ',\'severity\',\'' + s[0] + '\')">' + s[0] + '</button>').join('') + '</div></div>'
      + rIn('defects', i, 'Action needed', 'action', { ph: 'What must be done', span: true }) + rSel('defects', i, 'Status', 'status', DEFECT_STATUSES)
      + rIn('defects', i, 'Responsible', 'responsible', { ph: 'e.g. Client' }) + rIn('defects', i, 'Target date', 'target', { ph: 'DD/MM/YYYY' })))).join('');
  h += smallAddBtn('aovAddRow(\'defects\')', 'Add defect');
  if (inst) {
    h += sub('Work still to be completed');
    h += W.outstandingItems.map((o, i) => rowCard('Item ' + (i + 1), 'outstandingItems', i,
      grid2(rIn('outstandingItems', i, 'Work still to do', 'description', { area: true, ph: 'What is not finished', span: true }) + rSel('outstandingItems', i, 'Status', 'status', OUTSTANDING_STATUSES)
        + rIn('outstandingItems', i, 'Notes', 'notes', { ph: 'Optional' })))).join('');
    h += smallAddBtn('aovAddRow(\'outstandingItems\')', 'Add outstanding work');
  } else {
    h += sub('Previous visit');
    h += fld('Date of the last service', 'prevServiceDate', { opt: true, ph: 'DD/MM/YYYY', w: '160px' });
    h += fld('Previous defects and their status', 'prevDefectsNote', { opt: true, area: true, ph: 'What was found last time, and whether it has been fixed' });
  }
  h += sub('Logbook &amp; notices');
  h += chipField('Work and faults entered in the system logbook', 'logbookEntered', ['Yes', 'No'], { toggle: true });
  if (!inst) {
    h += chipField('Fail notice issued', 'failNotice', ['Yes', 'No', 'Not needed'], { toggle: true });
    h += chipField('Advisory notice issued', 'advisoryNotice', ['Yes', 'No', 'Not needed'], { toggle: true });
  }
  if (isHighRise()) h += note('This building is a high-rise residential building (18 m or more, or 7 or more storeys, with two or more flats). The Responsible Person must be told about the monthly check and the 24-hour reporting duty (Fire Safety (England) Regulations 2022, regulation 7).', 'info')
    + chipField('Responsible Person told of this duty', 'reg7Told', ['Yes', 'No'], { toggle: true });
  h += '<div class="wiz-field"><label>Does anything not comply with BS 7346-8:2013 clause 9? <span class="lbl-opt">(one per line, optional)</span></label>'
    + '<textarea rows="3" oninput="aovClause9(this.value)" placeholder="e.g. No smoke detection in the lift lobby" style="width:100%;font-size:13px;resize:vertical">' + esc((W.clause9Advisories || []).join('\n')) + '</textarea></div>';
  return h + nav('Continue');
}

function _outcomeLabel(type, v) { const o = (OUTCOMES[type] || []).find(x => x[0] === v); return o ? o[1] : v; }
function _needsReason() { return !!W.outcome && (RANK[W.outcome] > RANK[suggestOutcome(W)]); }

function stepOutcome() {
  const type = W.certType || 'AOV.2';
  const sug = suggestOutcome(W);
  if (!W.outcome && RANK[sug] === 0) W.outcome = sug;   // a failure was recorded: the result starts as the failure, as for Fire
  let h = '<h2 class="wiz-title">Result</h2>';
  h += note('From what you recorded, the result is <strong>' + esc(sug) + '</strong>. ' + (RANK[sug] === 2 ? 'Everything recorded passed.' : 'A better result needs a written reason.')
    + ' <button type="button" onclick="aovPick(\'outcome\',\'' + sug + '\')" style="margin-left:6px;font-size:11px;color:#1d4ed8;background:none;border:none;cursor:pointer;text-decoration:underline;padding:0">Use this result</button>', RANK[sug] === 0 ? 'bad' : RANK[sug] === 1 ? 'warn' : 'info');
  h += '<div class="wiz-field"><label>Overall result *</label><div class="chip-row" style="flex-direction:column;align-items:stretch">'
    + (OUTCOMES[type] || []).map(o => {
      const cls = RANK[o[0]] === 2 ? 'chip-sat' : RANK[o[0]] === 1 ? 'chip-attn' : 'chip-unsat';
      return '<button type="button" class="chip ' + cls + (W.outcome === o[0] ? ' on' : '') + '" style="text-align:left;border-radius:10px" onclick="aovPick(\'outcome\',\'' + o[0] + '\')">' + esc(o[1]) + '</button>';
    }).join('') + '</div></div>';
  if (_needsReason()) {
    const n = (W.outcomeReason || '').trim().length;
    h += '<div style="margin:2px 0 12px;padding:10px 12px;background:#fef2f2;border:1.5px solid #fca5a5;border-radius:6px"><div style="font-size:12px;font-weight:700;color:#dc2626;margin-bottom:5px"><i class="fa-solid fa-circle-exclamation" style="margin-right:5px"></i>A reason is needed</div>'
      + '<div style="font-size:11.5px;color:#7f1d1d;margin-bottom:8px;line-height:1.5">The result you chose is better than the results recorded give (' + esc(sug) + '). Write why, at least 20 characters. It is printed on the certificate.</div>'
      + '<textarea rows="3" oninput="aovSet(\'outcomeReason\',this.value);aovReasonCount()" placeholder="e.g. The failed vent was replaced and re-tested during this visit; all vents now open in time" style="width:100%;font-size:12.5px;resize:vertical;box-sizing:border-box">' + esc(W.outcomeReason || '') + '</textarea>'
      + '<div id="aov-reason-count" style="font-size:11px;margin-top:4px;color:' + (n < 20 ? '#dc2626' : '#1a6b40') + '">' + (n < 20 ? n + '/20 characters minimum' : 'Reason accepted') + '</div></div>';
  }
  h += '<div class="wiz-field"><label>System working when you leave? *</label><div class="chip-row">'
    + ['Yes', 'No'].map(v => '<button type="button" class="chip' + (W.sysOperational === v ? ' on' : '') + '" onclick="aovPick(\'sysOperational\',\'' + v + '\')">' + v + '</button>').join('') + '</div></div>';
  if (W.sysOperational) h += fld(W.sysOperational === 'No' ? 'Why not, and what is needed *' : 'Note', 'sysOperationalNote', { opt: W.sysOperational === 'Yes', ph: W.sysOperational === 'No' ? 'e.g. Level 3 vent isolated until the actuator is replaced' : 'Optional' });
  if (type !== 'AOV.3') {
    h += chipField('The next visit is', 'nextServiceType', ['6-monthly service', 'Annual service with full commissioning check'], { toggle: true, opt: true });
  }
  h += fld('Note about the next service', 'nextServiceNote', { opt: true, ph: 'Left blank, the certificate gives the usual wording' });
  h += sub('Engineer');
  h += note('These come from Settings → AOV Panel. You can change them for this certificate only.' + (W.enggSigData ? ' The signature on file will be printed.' : ' No signature is uploaded in Settings, so a line is left to sign.'), 'info');
  h += fld('Engineer Name *', 'engineerName', { ph: 'Full name' });
  h += fld('Position / Post', 'engineerPost', { opt: true, ph: 'e.g. Electrical Engineer' });
  h += fld('Qualification / Competency', 'engineerQual', { opt: true, ph: 'e.g. Smoke control commissioning' });
  h += fld('Reg. / Ref. No.', 'engineerRegNo', { opt: true });
  if (type === 'AOV.1') {
    h += sub('Acceptance <span style="font-weight:400;text-transform:none">(printed on the Acceptance certificate: the client signs it)</span>');
    h += fld('Accepted by (name)', 'acceptName', { opt: true }) + fld('Position', 'acceptPosition', { opt: true }) + fld('Date of acceptance', 'acceptDate', { opt: true, ph: 'DD/MM/YYYY', w: '160px' }) + fld('Notes', 'acceptNotes', { opt: true, area: true });
  } else {
    h += sub('Responsible Person acknowledgement <span style="font-weight:400;text-transform:none">(optional)</span>');
    h += fld('Name', 'ackName', { opt: true, ph: 'Leave blank if not applicable' }) + fld('Position', 'ackPosition', { opt: true }) + fld('Date', 'ackDate', { opt: true, ph: 'DD/MM/YYYY', w: '160px' });
  }
  if (!W.outcome) h += '<p style="color:#dc2626;font-size:12px;margin-top:8px;display:flex;align-items:center;gap:6px"><i class="fa-solid fa-circle-exclamation"></i> Select a result above to continue</p>';
  return h + '<div class="wiz-nav"><button onclick="aovBack()" class="btn-sm"><i class="fa-solid fa-arrow-left"></i> Back</button><button onclick="aovNext()" class="btn-primary"' + (!W.outcome ? ' disabled' : '') + '>Continue <i class="fa-solid fa-arrow-right"></i></button></div>';
}

// What would print as "Not recorded", or is Fail without a defect, as plain sentences for the Review step
function _reviewWarnings() {
  const out = [];
  const miss = missingItems(W);
  if (miss.length) out.push('Not filled in, so printed as "Not recorded": ' + miss.join(', ') + '.');
  const noNote = failsWithoutNote(W);
  if (noNote.length) out.push('A Fail has no note: ' + noNote.join(', ') + '.');
  const anyFail = (W.vents || []).some(v => v.result === 'FAIL') || Object.keys(W.checks || {}).concat(Object.keys(W.installChecks || {}), Object.keys(W.commChecks || {})).some(k => (W.checks[k] || W.installChecks[k] || W.commChecks[k]) === 'FAIL');
  if (anyFail && !(W.defects || []).length) out.push('Some results are marked Fail but no defect is listed.');
  return out;
}

function stepReview() {
  const addr = [W.premAddr1, W.premAddr2, W.premAddr3, W.premPostcode].filter(Boolean).join(', ');
  const T = AOV_TYPES[W.certType] || {};
  const v = W.vents || [];
  let h = '<h2 class="wiz-title">Review &amp; Issue</h2>';
  if (W._editId) {
    h += '<div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:6px;padding:8px 11px;margin-bottom:12px;display:flex;gap:7px;align-items:flex-start"><i class="fa-solid fa-pen-to-square" style="color:#ea580c;font-size:13px;margin-top:1px;flex-shrink:0"></i><span style="font-size:12px;color:#9a3412;line-height:1.5"><strong>You are editing an existing certificate.</strong> All details will replace the original.' + (W._moveToNew ? ' It will be saved on the new template and print in the new layout.' : '') + ' Use Back to check each step before re-issuing.</span></div>';
  }
  const warns = _reviewWarnings();
  if (warns.length) h += note('<strong>Check before issuing</strong><br>' + warns.map(esc).join('<br>'), 'warn');
  const cell = (l, x) => '<div><span style="color:var(--muted);font-size:12px">' + l + '</span><br>' + (x || '—') + '</div>';
  h += '<div style="background:var(--surface2);border:1px solid var(--border);border-radius:8px;padding:14px;margin-bottom:16px;font-size:14px"><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 16px">'
    + cell('Type', esc(T.label || W.certType)) + cell('Date', esc(W.testDate)) + cell('Premises', esc(addr)) + cell('Client', esc(W.clientName))
    + cell('Vents', v.length + ' (' + v.filter(x => x.result === 'PASS').length + ' passed, ' + v.filter(x => x.result === 'FAIL').length + ' failed)') + cell('Result', esc(W.outcome))
    + cell('Engineer', esc(W.engineerName)) + cell(W.certType === 'AOV.1' ? 'First service due' : W.certType === 'AOV.3' ? 'Next inspection due' : 'Next service due', esc(W.nextServiceDate))
    + (isInstall() && hasPlans(W) ? '<div style="grid-column:1/-1"><span style="color:var(--muted);font-size:12px">Floor plans</span><br>' + plansSummaryHtml(W, 'aov') + '</div>' : '') + '</div></div>';
  if (!W._editId) {
    const to = (W.clientEmail || '').trim() || getSetting('email_fallback', '');
    if (!aovAutoEmailOn()) h += note('Automatic email is switched off for AOV certificates (Settings → AOV Panel). Use the Email button after issuing.', 'info');
    else if (to) h += note('Auto-email will be sent to <strong>' + esc(to) + '</strong>' + ((W.clientEmail || '').trim() ? '' : ' (your fallback email)') + ' on issue: check this is right. <button type="button" onclick="aovJumpStep(3)" style="margin-left:6px;font-size:11px;color:#1d4ed8;background:none;border:none;cursor:pointer;text-decoration:underline;padding:0">Change</button>', 'info');
    else h += note('No email address is set, so this certificate will not be emailed. Add the client email, or a Fallback Email in Settings → Email.', 'warn');
  }
  h += '<div style="display:flex;gap:8px;margin-bottom:16px;flex-wrap:wrap"><button type="button" onclick="aovPreviewCurrent()" class="btn-sm"><i class="fa-solid fa-eye"></i> Preview certificate</button></div>';
  h += '<div class="wiz-nav"><button onclick="aovBack()" class="btn-sm"><i class="fa-solid fa-arrow-left"></i> Back</button><button onclick="aovSave()" class="btn-primary"><i class="fa-solid fa-certificate"></i> Issue Certificate</button></div>';
  return h;
}

const STEP_FN = [stepType, stepDates, stepPremises, stepClient, stepSystem, stepVents, stepChecks, stepTests, stepDefects, stepOutcome, stepReview];

// ── Drawing the wizard ────────────────────────────────────────────────────────
export function aovRenderStep() {
  const el = document.getElementById('aov-wizard-body'); if (!el) return;
  if (!Object.keys(W).length) initAov();
  const s = Math.max(0, Math.min(STEPS.length - 1, W.step || 0));
  W.step = s;
  if (!W._visited) W._visited = {};
  W._visited[s] = true;
  const tabsEl = document.getElementById('aov-step-tabs');
  const pbarEl = document.getElementById('aov-pbar-fill');
  if (tabsEl) {
    tabsEl.innerHTML = STEP_LABELS.map((lbl, i) => {
      const visited = !!W._visited[i];
      const cls = i === s ? 'active' : visited ? 'done' : '';
      return '<button class="wiz-step-tab ' + cls + '" onclick="aovJumpStep(' + i + ')" title="' + lbl + '"><span class="tab-num">' + (visited && i !== s ? '&#10003;' : i + 1) + '</span><span class="tab-lbl">&nbsp;' + lbl + '</span></button>';
    }).join('');
  }
  if (pbarEl) pbarEl.style.width = Math.round(s / (STEPS.length - 1) * 100) + '%';
  let html = '';
  if (W._moveToNew && s !== STEPS.length - 1) {
    html += '<div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:6px;padding:8px 11px;margin-bottom:12px;display:flex;gap:7px;align-items:flex-start"><i class="fa-solid fa-arrows-rotate" style="color:#ea580c;font-size:13px;margin-top:1px;flex-shrink:0"></i><span style="font-size:12px;color:#9a3412;line-height:1.5"><strong>Moving this certificate to the new template.</strong> Some questions are new, so go through each step, then press Issue Certificate. Nothing is saved until you do.</span></div>';
  }
  html += STEP_FN[s]();
  el.innerHTML = html;
  if (s === 5 && isInstall()) plansStatus(W, 'aov');
  if (s !== _lastStep) el.scrollTop = 0;
  _lastStep = s;
  aovUpdateSubtitle();
  _autosave();
  _schedulePreview();
  _mounts(s);
}

function _mountDates() {
  const host = document.getElementById('aov-dates-mount'); if (!host) return;
  if (_dates) _dates.destroy();
  const T = AOV_TYPES[W.certType] || AOV_TYPES['AOV.2'];
  const labels = W.certType === 'AOV.1' ? { date: 'COMMISSIONING DATE', next: 'FIRST SERVICE DUE', dateTitle: 'Commissioning date', nextTitle: 'First service due' }
    : W.certType === 'AOV.3' ? { date: 'INSPECTION DATE', next: 'NEXT INSPECTION DUE', dateTitle: 'Inspection date', nextTitle: 'Next inspection due' } : null;
  _dates = mountDateStep(host, {
    kind: 'aov', intervals: [6, 12], months: T.months, labels,
    date: ukToIso(W.testDate), next: ukToIso(W.nextServiceDate),
    onChange: function (v) { W.testDate = isoToUk(v.date); W.nextServiceDate = isoToUk(v.next); _schedulePreview(); _autosave(); }
  });
}

function _mounts(s) {
  if (s === 1) _mountDates();
  if (s === 2) {
    if (!_dir.properties) window.dirLoad?.('properties').then(data => { if (data) _dir.properties = data; });
    const a1 = document.getElementById('aov-addr1');
    if (a1) attachAddressAutocomplete(a1, {
      onSelect(a) {
        W.premAddr1 = a.line1; W.premAddr2 = [a.line2, a.line3].filter(Boolean).join(', '); W.premAddr3 = a.town; W.premPostcode = a.postcode;
        _followPremises();
        aovRenderStep();
      },
      localSuggest(q) {
        const props = _dir.properties;
        if (!props || !props.length) return [];
        const lq = q.toLowerCase();
        return props
          .filter(p => (p.addr1 || '').toLowerCase().includes(lq) || (p.name || '').toLowerCase().includes(lq))
          .slice(0, 6)
          .map(p => ({
            label: '<strong>' + esc(p.addr1 || '') + '</strong>' + (p.name ? ' &mdash; <span style="color:var(--muted,#6b7280)">' + esc(p.name) + '</span>' : '') + (p.postcode ? ' <span style="color:var(--muted,#6b7280)">(' + esc(p.postcode) + ')</span>' : ''),
            onPick() { _usePropertyRecord(p); }
          }));
      }
    });
    // The number is only a preview while filling in: the real one is chosen when it is issued
    if (!W.baseRef && W.premAddr1 && W.premPostcode && navigator.onLine && !_refBusy) {
      _refBusy = true;
      buildCertRefSeq([W.premAddr1, W.premAddr2, W.premAddr3].filter(Boolean).join(', '), W.premPostcode, 'aov').then(r => {
        if (!W.baseRef) { W.baseRef = r.baseRef; W.ref = r.ref; }
        aovUpdateSubtitle(); _schedulePreview();
      }).catch(() => {}).finally(() => { _refBusy = false; });
    }
  }
  if (s === 3) {
    const cn = document.getElementById('aov-client-name');
    if (cn) window.attachDirACLandlordAgent?.(cn, function (rec) {
      W.clientName = rec._dirType === 'agents' ? (rec.agency_name || rec.contact_name || '') : (rec.landlord_name || rec.company_name || '');
      W.clientAddr1 = rec.addr1 || ''; W.clientAddr2 = rec.addr2 || ''; W.clientAddr3 = [rec.town, rec.county].filter(Boolean).join(', '); W.clientPostcode = rec.postcode || '';
      W._clientAddrPrefilled = false;   // chosen on purpose, so it no longer follows the premises
      if (rec.email && !has(W.clientEmail)) W.clientEmail = rec.email;
      aovRenderStep();
    });
    const ca = document.getElementById('aov-caddr1');
    if (ca) attachAddressAutocomplete(ca, {
      onSelect(a) {
        W.clientAddr1 = a.line1; W.clientAddr2 = [a.line2, a.line3].filter(Boolean).join(', '); W.clientAddr3 = a.town; W.clientPostcode = a.postcode;
        W._clientAddrPrefilled = false;   // chosen on purpose, so it no longer follows the premises
        aovRenderStep();
      }
    });
  }
}

function _usePropertyRecord(p) {
  W.premisesName = p.name || W.premisesName;
  W.premAddr1 = p.addr1 || p.address || '';
  W.premAddr2 = p.addr2 || '';
  W.premAddr3 = p.addr3 || p.town || '';
  W.premPostcode = p.postcode || '';
  if (p.type) W.premisesType = p.type;
  _followPremises();
  aovRenderStep();
  aovUpdateSubtitle();
}

// ── Answers ───────────────────────────────────────────────────────────────────
export function aovSet(key, val) {
  W[key] = val;
  // Typing into any part of the client address means it is no longer the copy of the premises
  if (W._clientAddrPrefilled === true && /^(clientAddr[123]|clientPostcode)$/.test(key)) W._clientAddrPrefilled = false;
  if (/^(premAddr[123]|premPostcode)$/.test(key)) _followPremises();
  _touch();
}
export function aovSetIn(obj, key, val, redraw) {
  if (!W[obj] || typeof W[obj] !== 'object') W[obj] = {};
  W[obj][key] = val;
  if (redraw) aovRenderStep(); else _touch();
}
export function aovRow(arr, i, key, val) {
  if (!W[arr] || !W[arr][i]) return;
  W[arr][i][key] = val;
  _touch();
}
export function aovRowPick(arr, i, key, val) {
  if (!W[arr] || !W[arr][i]) return;
  W[arr][i][key] = W[arr][i][key] === val ? '' : val;
  aovRenderStep();
}
export function aovReasonCount() {
  const n = (W.outcomeReason || '').trim().length, el = document.getElementById('aov-reason-count');
  if (el) { el.textContent = n < 20 ? n + '/20 characters minimum' : 'Reason accepted'; el.style.color = n < 20 ? '#dc2626' : '#1a6b40'; }
}

export function aovPick(key, val) {
  W[key] = val;
  if (key === 'certType') {
    if (!W._editId) W.formV = 1;
    const T = AOV_TYPES[val];
    if (T && !W.nextServiceDate && W.testDate) W.nextServiceDate = addMonths(W.testDate, T.months);
    if (!(PURPOSES[val] || []).some(p => p[0] === W.visitType)) W.visitType = '';
    if (W.outcome && !(OUTCOMES[val] || []).some(o => o[0] === W.outcome)) { W.outcome = ''; W.outcomeReason = ''; }
  }
  if (key === 'visitType' && !fullScope()) {
    // Items that are only part of an annual visit no longer apply: forget any answer given while it was an annual visit
    SERVICE_CHECKS.forEach(g => g[1].forEach(it => { if (it[2] === 'annual') { delete W.checks[it[0]]; delete W.checkNotes[it[0]]; } }));
  }
  aovRenderStep();
}
export function aovToggle(key, val) { W[key] = W[key] === val ? '' : val; aovRenderStep(); }
export function aovToggleStd(i) {
  const s = STANDARDS[i]; if (!s) return;
  const list = W.standards || (W.standards = []);
  const at = list.indexOf(s);
  if (at >= 0) list.splice(at, 1); else list.push(s);
  aovRenderStep();
}
export function aovIface(key, val) {
  if (!W.interfaces) W.interfaces = {};
  W.interfaces[key] = W.interfaces[key] === val ? '' : val;
  aovRenderStep();
}
export function aovIfaceNote(key, val) { if (!W.interfaces) W.interfaces = {}; W.interfaces[key + '_notes'] = val; _touch(); }
export function aovDoc(key, val) {
  if (!W.handDocs) W.handDocs = {};
  W.handDocs[key] = W.handDocs[key] === val ? '' : val;
  aovRenderStep();
}
export function aovClause9(val) { W.clause9Advisories = String(val || '').split('\n').map(x => x.trim()).filter(Boolean); _touch(); }

export function aovCheck(store, id, val) {
  const items = W[store]; if (!items) return;
  items[id] = items[id] === val ? '' : val;
  aovRenderStep();
}
export function aovCheckNote(id, val) { if (!W.checkNotes) W.checkNotes = {}; W.checkNotes[id] = val; _touch(); }
export function aovBulk(store, mode) {
  const defs = store === 'checks' ? SERVICE_CHECKS : store === 'installChecks' ? INSTALL_CHECKS : COMM_TESTS;
  const r = _bulkApply(store, defs, mode, false);
  toast(r.done + ' set to ' + (mode === 'pass' ? 'Pass' : 'N/A') + (r.left ? ': ' + r.left + ' left for you to answer' : ''), 'success');
  aovRenderStep();
}

const BLANK_ROW = {
  vents: () => ({ location: '', type: '', model: '', serial: '', zone: '', freeArea: '', designTime: '', openTime: '', result: '', note: '' }),
  equipment: () => ({ type: '', location: '', model: '', serial: '', zone: '', mark: '', result: '', note: '' }),
  ceTests: () => ({ input: '', expected: '', actual: '', result: '', note: '' }),
  defects: () => ({ location: '', description: '', severity: 'Major', action: '', status: 'Open', responsible: '', target: '' }),
  outstandingItems: () => ({ description: '', status: 'Open', notes: '' }),
  instruments: () => ({ name: '', make: '', model: '', serial: '', calDue: '' }),
};
export function aovAddRow(arr) {
  if (!BLANK_ROW[arr]) return;
  if (!Array.isArray(W[arr])) W[arr] = [];
  W[arr].push(BLANK_ROW[arr]());
  aovRenderStep();
}
// The floor plans card (lib/plan-card.js): the plans of this property, what each prints, and whether they match the vent list
function _planWhere() { return { addr1: W.premAddr1, postcode: W.premPostcode, address: [W.premAddr1, W.premAddr2, W.premAddr3, W.premPostcode].filter(Boolean).join(', ') }; }
export function aovPlansOpen() { return plansOpen(W, 'aov', _planWhere(), aovRenderStep); }
export function aovPlansOpt(i, key) { plansOpt(W, i, key, aovRenderStep); }
export function aovPlansRemove(i) { plansRemove(W, i, aovRenderStep); }
export function aovAddVents(n) {
  for (let k = 0; k < (n || 1); k++) W.vents.push(BLANK_ROW.vents());
  aovRenderStep();
}
export function aovRemoveRow(arr, i) {
  if (!Array.isArray(W[arr])) return;
  W[arr].splice(i, 1);
  aovRenderStep();
}
export function aovCopyVent(i) {
  const a = W.vents[i - 1], b = W.vents[i]; if (!a || !b) return;
  ['type', 'model', 'freeArea', 'designTime'].forEach(k => { if (!has(b[k])) b[k] = a[k] || ''; });
  aovRenderStep();
}

// ── Moving between steps ──────────────────────────────────────────────────────
export function aovJumpStep(i) {
  if (i >= 0 && i < STEPS.length) { W.step = i; aovRenderStep(); }
}
export function aovBack() {
  if (W.step <= 0) { navigate('aov-history'); return; }
  W.step -= 1;
  aovRenderStep();
}

// Defects for every Fail that was recorded, when the Defects step is first reached with none listed
function _autoDefects() {
  const out = [];
  const add = (location, description, severity) => out.push({ location: location || '', description, severity: severity || 'Major', action: 'Repair or replace, then re-test', status: 'Open', responsible: '', target: '' });
  (W.vents || []).forEach(v => { if (v.result === 'FAIL') add(v.location, 'Vent failed the test' + (has(v.note) ? ': ' + v.note : '')); });
  (W.equipment || []).forEach(e => { if (e.result === 'FAIL') add(e.location, (e.type || 'Equipment') + ' failed the test' + (has(e.note) ? ': ' + e.note : '')); });
  (W.ceTests || []).forEach(c => { if (c.result === 'FAIL') add('', 'Cause and effect test failed: ' + (c.input || '') + (has(c.note) ? ' (' + c.note + ')' : '')); });
  (isInstall() ? [[INSTALL_CHECKS, W.installChecks], [COMM_TESTS, W.commChecks]] : [[SERVICE_CHECKS, W.checks]]).forEach(pair => pair[0].forEach(g => g[1].forEach(it => {
    if ((pair[1] || {})[it[0]] === 'FAIL') add('', it[1] + ': failed' + (has((W.checkNotes || {})[it[0]]) ? ' (' + W.checkNotes[it[0]] + ')' : ''));
  })));
  if (String((W.readings || {}).batteryResult || '').toUpperCase() === 'FAIL') add(W.panelLocation, 'Battery failed the test', 'Major');
  return out;
}

export async function aovNext() {
  const s = W.step;
  if (s === 0) {
    if (!W.certType) { toast('Please select a certificate type', 'error'); return; }
    if (!W.visitType) { toast('Please choose the purpose of this certificate', 'error'); return; }
  }
  if (s === 1 && !datesOk()) { toast('Please choose the visit date and the next due date', 'error'); return; }
  if (s === 2) {
    if (!(W.premAddr1 || '').trim()) { toast('Address Line 1 is required', 'error'); return; }
    if (!(W.premPostcode || '').trim()) { toast('Postcode is required', 'error'); return; }
    // Asked once for each address: if the address is corrected after going Back, it is looked up again
    const _addrKey = _propertyKey(W);
    if (W._prevAddrChecked !== _addrKey && !W._editId) {
      W._prevAddrChecked = _addrKey;
      try {
        const hit = await _findSameProperty(W);
        if (hit) {
          const d = hit.data || {};
          let days = '';
          const nd = d.nextServiceDate || '';
          const p = nd.split('/');
          if (p.length === 3) {
            const due = new Date(+p[2], +p[1] - 1, +p[0]); due.setHours(0, 0, 0, 0);
            const now = new Date(); now.setHours(0, 0, 0, 0);
            const dl = Math.round((due - now) / 86400000);
            days = dl > 0 ? '\n\nNext service due: ' + nd + ': still valid, ' + dl + ' days remaining.' : '\n\nNext service was due: ' + nd + ': OVERDUE by ' + Math.abs(dl) + ' days.';
          }
          const msg = 'An AOV certificate was already issued for this address:\n\nRef: ' + (hit.ref_number || '') + '\nType: ' + (hit.cert_type || d.certType || '') + '\nDate: ' + (hit.test_date || '') + '\nResult: ' + (hit.outcome || '') + days + '\n\nContinue issuing a new certificate? The system details are filled in from it.';
          if (!await confirm2('Existing Certificate Found', msg)) { W._prevAddrChecked = ''; return; }
          _carryOver(hit);
        }
      } catch (e) {}
    }
  }
  if (s === 3) {
    if (!(W.clientAddr1 || '').trim()) { toast('Client address line 1 is required', 'error'); return; }
    if (!(W.clientPostcode || '').trim()) { toast('Client postcode is required', 'error'); return; }
  }
  if (s === 5) {
    if ((W.vents || []).some(v => !(v.location || '').trim())) { toast('Some vents have no location: fill them in or remove the blank vents', 'error'); return; }
    if (!(W.vents || []).length && !await confirm2('No vents added', 'No vents have been added, so the certificate will say "No vents recorded". Continue anyway?')) return;
    if ((W.vents || []).some(v => !v.result) && !await confirm2('Vents without a result', 'Some vents have no result. They will print as "Not recorded". Continue without a result for them?')) return;
  }
  if (s === 6) {
    const lists = isInstall() ? [[INSTALL_CHECKS, W.installChecks], [COMM_TESTS, W.commChecks]] : [[SERVICE_CHECKS, W.checks]];
    let blank = 0;
    lists.forEach(pair => pair[0].forEach(g => g[1].forEach(it => { if (!(it[2] === 'annual' && !fullScope()) && !(pair[1] || {})[it[0]]) blank++; })));
    if (blank && !await confirm2('Checks not answered', blank + ' item' + (blank === 1 ? ' has' : 's have') + ' no result. They will print as "Not recorded". Continue anyway?')) return;
  }
  if (s === 7) {
    const parts = (W.testDate || '').trim().split('/');
    if (parts.length !== 3 || isNaN(new Date(+parts[2], +parts[1] - 1, +parts[0]).getTime())) { toast('The visit date is not valid: please choose it again', 'error'); return; }
    const td = new Date(+parts[2], +parts[1] - 1, +parts[0]); td.setHours(0, 0, 0, 0);
    const now = new Date(); now.setHours(0, 0, 0, 0);
    const diff = Math.round((td - now) / 86400000);
    if (diff > 0 && !await confirm2('Visit date in the future', 'The visit date ' + W.testDate + ' is in the future. Is that correct?')) return;
    if (diff < -7 && !await confirm2('Visit date long ago', 'The visit date ' + W.testDate + ' is more than 7 days ago. Is that correct?')) return;
    if (!W._defaulted && !(W.defects || []).length) {
      W._defaulted = true;
      const auto = _autoDefects();
      if (auto.length) { W.defects = auto; toast(auto.length + ' defect' + (auto.length === 1 ? '' : 's') + ' added from the Fail results: check them on the next step', 'info', 5000); }
    }
  }
  if (s === 8 && (W.defects || []).some(d => !(d.description || '').trim())) { toast('Some defects have no description: fill them in or remove them', 'error'); return; }
  if (s === 9) {
    if (!W.outcome) { toast('Please select the result', 'error'); return; }
    if (_needsReason() && (W.outcomeReason || '').trim().length < 20) { toast('A result better than the recorded results needs a written reason (at least 20 characters)', 'error'); return; }
    if (!W.sysOperational) { toast('Please say whether the system is working when you leave', 'error'); return; }
    if (W.sysOperational === 'No' && !has(W.sysOperationalNote)) { toast('Say why the system is not working and what is needed', 'error'); return; }
    if (!(W.engineerName || '').trim()) { toast('Engineer name is required', 'error'); return; }
  }
  W.step = s + 1;
  if (W.step >= STEPS.length) { aovSave(); return; }
  aovRenderStep();
}

export function aovRestoreAutosave() {
  if (W._savedDraft) {
    const d = W._savedDraft;
    Object.keys(d).forEach(k => { W[k] = d[k]; });
    W._savedDraft = null;
    normaliseW();
    if (!W.enggSigData) W.enggSigData = aovCompany().signature;
  }
  aovRenderStep();
}
export function aovDiscardAutosave() {
  W._savedDraft = null;
  try { localStorage.removeItem(AUTOSAVE_KEY); } catch (e) {}
  aovRenderStep();
}

// ── The same property seen before ─────────────────────────────────────────────
// A postcode covers many homes, so the match must use the premises name and both address lines as well
function _propertyKey(d) {
  return [d.premisesName, d.premAddr1, d.premAddr2, d.premPostcode].join('').toLowerCase().replace(/[^a-z0-9]/g, '');
}

// The newest certificate for exactly this property. The database can only narrow by address line 1, which on
// its own also matches other flats and buildings ("Flat 1" is inside "Flat 100"), so the full key is compared here.
async function _findSameProperty(rec, opts) {
  opts = opts || {};
  const term = (rec.premAddr1 || '').trim();
  if (!term) return null;
  let q = sb.from('aov_certs')
    .select('id,ref_number,test_date,outcome,cert_type,premisesName:data->>premisesName,premAddr1:data->>premAddr1,premAddr2:data->>premAddr2,premPostcode:data->>premPostcode')
    .ilike('premises_address', '%' + term + '%')
    .is('deleted_at', null);
  if (opts.since) q = q.gte('created_at', opts.since);
  const { data } = await q.order('created_at', { ascending: false }).limit(300);
  const key = _propertyKey(rec);
  const hit = (data || []).find(h => _propertyKey(h) === key);
  if (!hit) return null;
  const full = await sb.from('aov_certs').select('data').eq('id', hit.id).single();
  hit.data = (full.data && full.data.data) || {};
  return hit;
}

// Fills the answers still blank from the last certificate for this property (never the results: those are for this visit)
const CARRY = ['premisesType', 'buildingHeightM', 'storeys', 'flats', 'stairs', 'logbookLocation', 'responsiblePerson', 'responsiblePersonTitle', 'responsiblePersonTel', 'nominatedPerson',
  'strategyRef', 'designRef', 'faCertRef', 'ceRef', 'contractRef', 'sysType', 'zones', 'panelMake', 'panelModel', 'panelSerial', 'panelLocation', 'panelCount', 'detectorCount', 'ffSwitches',
  'comfortFunctions', 'powerPrimary', 'powerSecondary', 'powerOther', 'rcdOnCircuits', 'inServiceDate', 'standardsOther', 'clientName', 'clientEmail'];
function _carryOver(hit) {
  const d = hit.data || {};
  let n = 0;
  CARRY.forEach(k => { if (!has(W[k]) && has(d[k])) { W[k] = d[k]; n++; } });
  if (Array.isArray(d.standards) && d.standards.length && (W.standards || []).length <= 1) W.standards = d.standards.slice();
  if (!W.vents.length && Array.isArray(d.vents) && d.vents.length) {
    W.vents = d.vents.map(v => ({ location: v.location || '', type: v.type || '', model: v.model || '', serial: v.serial || '', zone: v.zone || '', freeArea: v.freeArea || '', designTime: v.designTime || '', openTime: '', result: '', note: '' }));
    n++;
  }
  if (W.certType !== 'AOV.1') {
    W.prevServiceDate = hit.test_date || d.testDate || W.prevServiceDate || '';
    const open = (d.defects || []).filter(x => x && x.status !== 'Fixed on site' && x.status !== 'Closed' && has(x.description));
    if (open.length && !has(W.prevDefectsNote)) W.prevDefectsNote = 'Recorded at the last visit and to be reviewed on this one: ' + open.map(x => x.description + ' (' + (x.severity || 'Major') + ')').join('; ') + '.';
  }
  if (n) W._sysPrefillNote = 'Details filled in from the last visit: ' + (hit.ref_number || 'previous certificate') + ' on ' + (hit.test_date || '') + '. Tap any field to change it. The results are for you to record.';
}

// ── Saving ────────────────────────────────────────────────────────────────────
function _datesAgain() {
  toast('The visit date or the next due date is missing or not a date: please choose them again', 'error');
  W.step = 1; aovRenderStep();
}

export async function aovSave() {
  const isEdit = !!W._editId; const editId = W._editId || null;
  if (!datesOk()) { _datesAgain(); return; }
  if (!(W.engineerName || '').trim()) {
    toast('Engineer name is required: go back to the Outcome step', 'error');
    W.step = 9; aovRenderStep(); return;
  }
  if (!W.outcome) { toast('Please select the result: go back to the Outcome step', 'error'); W.step = 9; aovRenderStep(); return; }
  if (!W.enggSigData) W.enggSigData = aovCompany().signature;
  const miss = missingItems(W);
  if (miss.length && !W._missingAck) {
    if (!await confirm2('Some details are missing', 'These will print as "Not recorded": ' + miss.join(', ') + '. Issue the certificate anyway?')) return;
    W._missingAck = true;
  }
  const fullAddr = [W.premAddr1, W.premAddr2, W.premAddr3, W.premPostcode].filter(Boolean).join(', ');
  const clean = rec => { delete rec._editId; delete rec.step; delete rec._moveToNew; delete rec._savedDraft; delete rec._missingAck; delete rec._prevAddrChecked; return rec; };

  // Floor plans: a marker that is not in the vent list stops the certificate, other mismatches are asked about, and the plan revisions are frozen
  if (isInstall() && hasPlans(W)) {
    try {
      const pi = await planIssues(W, 'aov');
      if (pi.block) { toast(pi.block + ': go back to the Vents step', 'error'); W.step = 5; aovRenderStep(); return; }
      if (pi.warn.length && !await confirm2('The floor plans do not match the vent list', pi.warn.join('; ') + '. Issue the certificate anyway?')) return;
      await freezePlans(W);
    } catch (e) { toast((e && e.message) || 'The floor plans could not be checked. Connect once and try again.', 'error'); return; }
  }
  if (await mustKeepOnDevice()) {
    const ofRec = clean(Object.assign({}, W, { savedAt: new Date().toISOString() }));
    if (!isEdit) { ofRec.ref = ''; ofRec.baseRef = ''; }   // numbered when it uploads
    const ofRow = { ref_number: null, base_ref: null, cert_type: ofRec.certType || null, premises_address: fullAddr || null, test_date: ofRec.testDate || null, outcome: ofRec.outcome || null, updated_at: new Date().toISOString(), data: ofRec };
    await idbEnqueue({ type: 'aov_upsert', form: ofRow, supabaseId: isEdit ? editId : null, userId: state.currentUser.id, ts: Date.now() });
    refreshSyncBadge();
    try { localStorage.removeItem(AUTOSAVE_KEY); } catch (e) {}
    toast(isEdit ? 'Saved offline: it will sync when back online' : 'Saved offline: it gets its number when it uploads', 'success');
    initAov();
    navigate('aov-history');
    return;
  }
  if (!isEdit && (W.premAddr1 || '').trim()) {
    try {
      const cutoff = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString();
      showOverlay('Checking…');   // also stops a second tap issuing the certificate twice
      const dr = await _findSameProperty(W, { since: cutoff });
      hideOverlay();
      if (dr) {
        const dd = dr.data || {};
        const ni = dd.nextServiceDate || '';
        if (!await confirm2('Another certificate for this address', 'An AOV certificate for this address was issued in the last 12 months (' + (dr.ref_number || 'unknown') + ', ' + (dr.test_date || '') + ', ' + (dr.outcome || '') + (ni ? ', next due ' + ni : '') + '). Issue another certificate anyway?')) return;
      }
    } catch (e) { hideOverlay(); }
  }
  if (!isEdit) {
    // The number shown while filling in was only a preview: the real one is chosen now
    showOverlay('Generating reference…');
    try {
      const addr = [W.premAddr1, W.premAddr2, W.premAddr3].filter(Boolean).join(', ');
      const r = await buildCertRefSeq(addr, W.premPostcode, 'aov');
      W.ref = r.ref; W.baseRef = r.baseRef;
    } catch (e) { toast(NO_NUMBER, 'error'); return; }
    finally { hideOverlay(); }
  }
  const rec = clean(Object.assign({}, W, { savedAt: new Date().toISOString() }));
  if (isEdit) {
    rec.updatedBy = (state.currentUser && state.currentUser.id) ? state.currentUser.id : null;
    rec.updatedAt = new Date().toISOString();
  }
  const row = {
    ref_number: rec.ref || null, base_ref: rec.baseRef || null, cert_type: rec.certType || null,
    premises_address: fullAddr || null, test_date: rec.testDate || null, outcome: rec.outcome || null,
    updated_at: new Date().toISOString(), data: rec,
  };
  showOverlay(isEdit ? 'Updating…' : 'Issuing certificate…');
  let savedId, err;
  if (isEdit && editId) {
    const upd = await sb.from('aov_certs').update(row).eq('id', editId);
    err = upd.error; savedId = editId;
  } else {
    row.created_by = state.currentUser.id;
    const ins = await sb.from('aov_certs').insert(row).select('id').single();
    err = ins.error; if (ins.data) savedId = ins.data.id;
  }
  hideOverlay();
  if (err) { toast('Save failed: ' + err.message, 'error'); return; }
  try { localStorage.removeItem(AUTOSAVE_KEY); } catch (e) {}
  rec.id = savedId;
  toast((isEdit ? 'Certificate updated: ' : 'AOV Certificate issued: ') + rec.ref, 'success', 3000);
  if (!isEdit && (W.premAddr1 || '').trim()) {
    try {
      const a1 = (W.premAddr1 || '').trim();
      const pc = (W.premPostcode || '').trim().toUpperCase();
      const norm = s => (s || '').toLowerCase().replace(/\s+/g, '');
      const exists = (_dir.properties || []).some(r => norm(r.addr1) === norm(a1) && (!pc || norm(r.postcode) === norm(pc)));
      if (!exists) {
        const dp = { addr1: a1, addr2: W.premAddr2 || '', town: W.premAddr3 || '', county: '', postcode: pc, is_active: true, usage_count: 0, created_at: new Date().toISOString(), created_by: state.currentUser.id };
        const { data: made } = await sb.from('directory_properties').insert(dp).select().single();
        if (made) { if (!_dir.properties) _dir.properties = []; _dir.properties.push(made); window._dirInvalidate?.('properties'); }
      }
    } catch (e) {}
  }
  initAov();   // the wizard starts again blank, so Issue can never be pressed twice for the same certificate
  navigate('aov-history');
  if (isAdmin()) aovOpenCert(rec);
  if (!isEdit) {
    import('./email.js').then(m => m.aovAutoEmail(rec)).catch(() => toast('Certificate saved, but not emailed: refresh the app and use the Email button', 'error'));
  }
}

export function aovPreviewCurrent() {
  const rec = Object.assign({}, W);
  if (!rec.ref) rec.ref = 'PREVIEW';
  aovOpenCert(rec);
}

// ── Directory ─────────────────────────────────────────────────────────────────
export function aovPickFromDirectory() {
  if (!_dir.properties) {
    window.dirLoad?.('properties').then(function (data) {
      if (data) { _dir.properties = data; aovPickFromDirectory(); }
      else toast('Property directory is empty. Add properties in Settings → Directory.', 'info');
    });
    return;
  }
  const props = _dir.properties;
  if (!props.length) { toast('Property directory is empty. Add properties in Settings → Directory.', 'info'); return; }
  const items = props.map((p, i) => '<div class="dir-item" onclick="window._aovDirPick(' + i + ')" style="padding:10px;cursor:pointer;border-bottom:1px solid var(--border)">' + esc(p.addr1 || p.address || p.name || '') + (p.postcode ? ' <span style="color:var(--muted,#6b7280)">(' + esc(p.postcode) + ')</span>' : '') + '</div>').join('');
  document.body.insertAdjacentHTML('beforeend', '<div id="aov-dir-modal" style="position:fixed;inset:0;background:#0009;z-index:9999;display:flex;align-items:center;justify-content:center"><div style="background:var(--surface);border-radius:12px;max-width:440px;width:90%;max-height:70vh;display:flex;flex-direction:column"><div style="padding:16px;border-bottom:1px solid var(--border);font-weight:600">Pick Property</div><div style="overflow-y:auto;flex:1">' + items + '</div><div style="padding:12px;border-top:1px solid var(--border)"><button onclick="document.getElementById(\'aov-dir-modal\').remove()" class="btn-sm">Cancel</button></div></div></div>');
  window._aovDirPick = function (i) {
    const p = props[i];
    document.getElementById('aov-dir-modal')?.remove();
    if (p) _usePropertyRecord(p);
  };
}

export function aovClientAddrFocus() {
  if (W._clientAddrPrefilled) {
    W.clientAddr1 = ''; W.clientAddr2 = ''; W.clientAddr3 = ''; W.clientPostcode = '';
    W._clientAddrPrefilled = false;
    aovRenderStep();
    setTimeout(function () { const el = document.getElementById('aov-caddr1'); if (el) el.focus(); }, 10);
  }
}
