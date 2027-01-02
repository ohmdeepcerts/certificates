import { getSetting } from '../../lib/settings.js';
import { certFontCss } from '../../lib/cert-fonts.js';
import { planSheets } from '../../lib/plan-bridge.js';

function _esc(s) { return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function _field(label, val) {
  return '<div class="f"><div class="fl">'+_esc(label)+'</div><div class="fv">'+_esc(val)+'</div></div>';
}

// ── Schedule of Items Inspected — section / item definitions ─────────────────
var _DOM_SCHED_PDF = [
  ['A — Control Equipment',[
    ['cie_visual','Control equipment — visual indicators operational'],
    ['cie_fault','Fault indication functional'],
    ['cie_weekly_log','Weekly test log reviewed and up to date'],
  ]],
  ['B — Power Supply',[
    ['ps_mains','Mains supply confirmed operational'],
    ['ps_bat','Standby battery / PSU condition satisfactory'],
    ['ps_bat_volt','Battery voltage measured and confirmed'],
  ]],
  ['C — Detectors &amp; Devices',[
    ['det_smoke_opt','Smoke detectors (optical) tested and responding'],
    ['det_smoke_ion','Smoke detectors (ionisation) tested and responding'],
    ['det_heat','Heat detectors tested and responding'],
    ['det_co','CO detectors tested (or confirmed N/A)'],
    ['det_multi','Multi-sensor detectors tested (if installed)'],
  ]],
  ['D — Warning Devices',[
    ['snd_sounders','Sounders tested — audible throughout property'],
    ['snd_interlink','Interlink confirmed — all devices sound when one activates'],
  ]],
  ['E — Cables &amp; Installation',[
    ['inst_cables','Cable condition satisfactory — no damage or deterioration'],
    ['inst_fixings','Detector mountings and fixings secure'],
    ['inst_positions','Detector positions appropriate — not obstructed or contaminated'],
    ['inst_coverage','Escape route coverage complete per system specification'],
  ]],
  ['F — Documentation',[
    ['doc_logbook','Log book / maintenance record available and entries current'],
    ['doc_user_docs','User instructions and operating documentation present on-site'],
  ]],
];

var _COM_SCHED_PDF = [
  ['A — Control &amp; Indicating Equipment',[
    ['cie_visual','CIE — all zone and status indicators operational'],
    ['cie_fault','Fault indicators operational — fault log reviewed'],
    ['cie_ack','Acknowledge / silence / reset controls functional'],
    ['cie_weekly','Weekly test log reviewed and up to date'],
    ['cie_printer','Printer / event log operational (if installed)'],
    ['cie_remote','Remote CIE terminals operational (if installed)'],
    ['cie_cause_effect','Cause and effect programming verified correct'],
  ]],
  ['B — Power Supply',[
    ['ps_mains','Mains supply confirmed operational — voltage measured'],
    ['ps_bat_term','Battery terminals and connections inspected and clean'],
    ['ps_bat_volt','Battery voltage measured and recorded'],
    ['ps_bat_dur','Standby battery duration test satisfactory'],
    ['ps_bat_charge','Battery charging current confirmed correct'],
  ]],
  ['C — Manual Call Points',[
    ['mcp_tested','Manual call points — all tested (or rotation basis confirmed)'],
    ['mcp_glass','Break glass elements — all intact'],
    ['mcp_map','Call point positions match zone map / as-fitted drawings'],
  ]],
  ['D — Automatic Detectors',[
    ['det_smoke','Smoke detectors — functional test satisfactory'],
    ['det_heat','Heat detectors — functional test satisfactory'],
    ['det_multi','Multi-sensor detectors — functional test satisfactory'],
    ['det_beam','Beam detectors — aligned and tested (if installed)'],
    ['det_aspirating','Aspirating detection system tested (if installed)'],
    ['det_linear','Linear heat detection tested (if installed)'],
    ['det_rotation','Rotation testing schedule confirmed and documented'],
  ]],
  ['E — Warning Devices',[
    ['snd_sounders','All sounders tested — audible throughout premises'],
    ['snd_spl','Sounder dB levels measured and confirmed adequate'],
    ['snd_vad','Visual alarm devices (VADs) tested and operational'],
    ['snd_voice','Voice alarm system tested (if installed)'],
  ]],
  ['F — Ancillary &amp; Interface Devices',[
    ['anc_zone_iso','Zone isolation tested and correctly restored'],
    ['anc_fault_sim','Fault simulation tested and panel cleared'],
    ['anc_arc','ARC signal transmission confirmed (if monitored)'],
    ['anc_aov','Smoke control / AOV interface tested (if installed)'],
    ['anc_lift','Lift recall interface tested (if installed)'],
    ['anc_door','Door holders / closers released and held on alarm'],
    ['anc_access','Access control interface tested (if installed)'],
    ['anc_em_light','Emergency lighting interface tested (if installed)'],
    ['anc_refuge','Disabled refuge alarm interface tested (if installed)'],
    ['anc_hvac','HVAC / air handling shutdown tested (if installed)'],
  ]],
  ['G — Documentation',[
    ['doc_drawings','As-installed drawings present and up to date'],
    ['doc_cause_effect','Cause and effect documentation available on-site'],
    ['doc_logbook','Fire alarm log book present — entries current'],
    ['doc_repair','24-hour emergency callout arrangements confirmed in writing'],
    ['doc_om_manuals',"O&M manuals / manufacturer's instructions present on site"],
    ['doc_zone_chart','Zone chart / schedule of devices available on site'],
  ]],
];

// The checks for a new commercial system (FA.3, new layout). It is the servicing schedule without the servicing-only items
// (weekly log, rotation, call-out arrangements); the handover papers are recorded on the Acceptance certificate instead.
// The wizard asks the same list, so it is kept in one place.
export var COM_COMMISSIONING_ITEMS = [
  ['A — Control &amp; Indicating Equipment',[
    ['cie_visual','CIE — all zone and status indicators operational'],
    ['cie_fault','Fault warnings tested and shown correctly at the CIE'],
    ['cie_ack','Acknowledge / silence / reset controls functional'],
    ['cie_clock','CIE date and time set correctly'],
    ['cie_printer','Printer / event log operational (if installed)'],
    ['cie_remote','Remote indicators or repeater panels operational (if installed)'],
    ['cie_cause_effect','Cause and effect tested against the specification'],
  ]],
  ['B — Power Supply',[
    ['ps_mains','Mains supply confirmed operational — voltage measured'],
    ['ps_bat_term','Battery terminals and connections inspected'],
    ['ps_bat_volt','Battery voltage measured and recorded'],
    ['ps_bat_dur','Standby battery test satisfactory'],
    ['ps_bat_charge','Battery charging current confirmed correct'],
  ]],
  ['C — Manual Call Points',[
    ['mcp_tested','Manual call points — all tested'],
    ['mcp_glass','Break glass elements — all intact'],
    ['mcp_map','Call point positions match the zone plan / as-fitted drawings'],
  ]],
  ['D — Automatic Detectors',[
    ['det_smoke','Smoke detectors — all tested and responding (if installed)'],
    ['det_heat','Heat detectors — all tested and responding'],
    ['det_multi','Multi-sensor detectors — all tested and responding'],
    ['det_beam','Beam detectors — aligned and tested (if installed)'],
    ['det_aspirating','Aspirating detection system tested (if installed)'],
    ['det_linear','Linear heat detection tested (if installed)'],
  ]],
  ['E — Warning Devices',[
    ['snd_sounders','All sounders tested — audible throughout the premises'],
    ['snd_spl','Sound levels measured and recorded'],
    ['snd_vad','Visual alarm devices (VADs) tested and operational (if installed)'],
    ['snd_voice','Voice alarm system tested (if installed)'],
  ]],
  ['F — Ancillary &amp; Interface Devices',[
    ['anc_zone_iso','Zone isolation tested and correctly restored'],
    ['anc_fault_sim','Fault simulation tested and panel cleared'],
    ['anc_arc','ARC signal transmission confirmed (if monitored)'],
    ['anc_aov','Smoke control / AOV interface tested (if installed)'],
    ['anc_lift','Lift recall interface tested (if installed)'],
    ['anc_door','Door holders / closers released and held on alarm (if installed)'],
    ['anc_access','Access control interface tested (if installed)'],
    ['anc_em_light','Emergency lighting interface tested (if installed)'],
    ['anc_refuge','Disabled refuge alarm interface tested (if installed)'],
    ['anc_hvac','HVAC / air handling shutdown tested (if installed)'],
  ]],
];

// Handover papers listed on the Acceptance certificate (new FA.3 layout). The wizard asks the same list.
export var ACCEPT_DOCS = [
  ['certs',   'Design, installation and commissioning certificates'],
  ['drawings','As-fitted drawings'],
  ['zone',    'Zone plan / zone chart at the control panel'],
  ['ce',      'Cause and effect chart'],
  ['logbook', 'Fire alarm logbook, with the commissioning entry made'],
  ['manuals', "Operating instructions and manufacturers' manuals"],
  ['battery', 'Battery capacity calculation'],
  ['training','Demonstration of the system and instruction of the responsible person'],
];
// Two of these papers are optional. On the fourth template of FA.3 (formV 4) a row for one of them is left off the Acceptance certificate
// unless it was Supplied or is To follow, so N/A and "not answered" print nothing. A certificate on an older template prints every row as before.
export var ACCEPT_OPTIONAL = { ce: true, battery: true };

// ── Third template (formV 3) ─────────────────────────────────────────────────
// Commercial certificates on the third template have the new checks from BS 5839-1:2025. An older certificate keeps its own list.
// The wizard asks the same lists, so they are kept here in one place. A check that already exists is never reworded: an answer given
// to it earlier must not change meaning, so every new check has its own id.
var _REMOTE_SECTION = ['H — Remote Service &amp; Cyber Security',[
  ['rem_cabinet','Communications cabinet locked, or access to it otherwise controlled (if remote access is fitted)'],
  ['rem_patch','Network patch leads fitted with anti-tamper plugs, or otherwise protected (if remote access is fitted)'],
  ['rem_auth','A remote connection is accepted only after it has been authenticated (if remote access is fitted)'],
]];
function _withChecks(base, extra, sections) {
  return base.map(function(sec) { return [sec[0], sec[1].concat(extra[sec[0].charAt(0)] || [])]; }).concat(sections || []);
}
export var COM_SERVICING_ITEMS_V3 = _withChecks(_COM_SCHED_PDF, {
  A: [['cie_clock_chk','CIE clock (date and time) checked and corrected where needed'],
      ['cie_zone_id','Zone shown at the CIE matches the zone that was operated and the zone plan, at the annual visit'],
      ['svc_disabled','Premises management told which areas, sounders or alarms were switched off for this visit (N/A if none were)']],
  B: [['ps_bat_label','Batteries labelled with their installation date']],
  D: [['det_duct','Smoke detectors in ventilation ducts tested, at the annual visit (if installed)'],
      ['ind_remote','Remote indicators red, working and not obstructed or painted over, at the annual visit (if installed)']],
  F: [['anc_arc_both','Both fire and fault signals confirmed at the ARC (if monitored)'],
      ['anc_fan','False Alarm Notice displayed at the CIE (if there is an ARC link)']],
}, [_REMOTE_SECTION]);
export var COM_COMMISSIONING_ITEMS_V3 = _withChecks(COM_COMMISSIONING_ITEMS, {
  A: [['cie_zone_id','Zone shown at the CIE matches the zone that was operated and the zone plan']],
  B: [['ps_bat_label','Batteries labelled with their installation date']],
  D: [['det_duct','Smoke detectors in ventilation ducts tested (if installed)'],
      ['ind_remote','Remote indicators red, working and not obstructed or painted over (if installed)']],
  F: [['anc_arc_both','Both fire and fault signals confirmed at the ARC (if monitored)'],
      ['anc_fan','False Alarm Notice displayed at the CIE (if there is an ARC link)']],
}, [_REMOTE_SECTION]);

// ── FA.5 (extension or modification) and FA.6 (verification) ─────────────────
// BS 5839-1:2025 has a model certificate for each (Annex G). The lists below are written for this app and have to be compared with those
// models before they are relied on. The wizard asks the same lists, so they are kept here in one place. Each answer is Pass, Fail or
// N/A and is kept in scheduleItems under its own id (ext_ for FA.5, ver_ for FA.6).
export var EXT_KINDS = ['Devices added','Devices replaced','Devices moved','Devices taken out','Sounders or visual alarms','Control panel or network','Control panel software (firmware) update','Cabling','Link to another system','Zone or cause and effect settings','Other'];
export var EXT_ACTIONS = ['Added','Replaced','Moved','Taken out','Existing, re-tested'];
export var EXT_CHECKS = [
  ['A — The work', [
    ['ext_scope','The work done matches the work described on this certificate'],
    ['ext_fit','New or changed devices are in the right places, fixed securely and not obstructed'],
    ['ext_cable','Cables for the new or changed work are the right type, fixed and protected'],
    ['ext_panel','Device addresses, zones and text shown at the control panel are correct'],
    ['ext_redundant','Anything taken out is removed or made safe, and the panel shows no missing devices (if anything was taken out)'],
    ['ext_category','The system category is still right for the premises after the work'],
  ]],
  ['B — Tests after the work', [
    ['ext_new_test','Every new, replaced or moved device was tested and gives the right alarm and indication'],
    ['ext_old_test','The existing parts the work could have affected were tested again and still work'],
    ['ext_sounders','Sounders and visual alarms are heard and seen as they should be'],
    ['ext_ce','Cause and effect was checked after the change'],
    ['ext_fault','Fault monitoring of the new or changed work was tested'],
    ['ext_power','The mains supply and standby battery are still enough for the extra load'],
    ['ext_fw','After a software (firmware) update the panel works normally and its settings are kept (if one was done)'],
  ]],
  ['C — Records and handover', [
    ['ext_dwg','As-fitted drawings and the zone plan are updated'],
    ['ext_cechart','The cause and effect chart is updated'],
    ['ext_log','The logbook has an entry for the work'],
    ['ext_told','The responsible person was told what has changed'],
  ]],
];
export var VER_SCOPES = ['The whole system','Part of the system'];
export var VER_CHECKS = [
  ['A — Documents', [
    ['ver_d_design','Design certificate or design records seen'],
    ['ver_d_install','Installation certificate seen'],
    ['ver_d_comm','Commissioning certificate and test records seen'],
    ['ver_d_accept','Acceptance certificate seen (if there is one)'],
    ['ver_d_dwg','As-fitted drawings and zone plan seen, and they match the building'],
    ['ver_d_ce','Cause and effect chart seen, and it matches how the system works'],
    ['ver_d_log','Logbook seen and up to date'],
    ['ver_d_var','Any variations from the standard are recorded and were agreed'],
  ]],
  ['B — The system on site', [
    ['ver_cat','The system category suits the building and its fire risk assessment'],
    ['ver_cover','Detection covers the areas it should for that category'],
    ['ver_det','Detectors are the right type and in the right places'],
    ['ver_mcp','Manual call points are in the right places and easy to reach'],
    ['ver_sound','Sounders and visual alarms are heard and seen as needed'],
    ['ver_cable','Cables are the right type, fixed and protected'],
    ['ver_panel','Control panel is in the right place, shows no unexplained faults and is set up as designed'],
    ['ver_power','Mains supply and standby battery are right for the load'],
  ]],
  ['C — Tests witnessed or carried out', [
    ['ver_sample','The sample of devices tested worked correctly'],
    ['ver_ce','Cause and effect worked as the chart says'],
    ['ver_fault','A fault made on purpose was shown at the control panel'],
    ['ver_iface','Links to other systems and any remote monitoring work as designed (if fitted)'],
  ]],
];

// The company's own details as they are in Settings today. A certificate on the third template keeps a copy as issued (coSnap),
// so a reprint years later still shows who issued it and under which numbers. Only the text is copied: the logos stay read from
// Settings, because a copy of the pictures would make every saved certificate far bigger.
export function coDetailsNow() {
  var addr = getSetting('fire_co_address') || getSetting('company_address') || '';
  var pc = getSetting('fire_co_postcode') || '';
  return {
    name: getSetting('fire_co_name') || getSetting('company_name') || 'OHM Electrical Engineering Ltd',
    address: (addr && pc && !addr.includes(pc)) ? addr + ', ' + pc : addr,
    phone: getSetting('fire_co_phone') || getSetting('company_tel') || '',
    email: getSetting('fire_co_email') || getSetting('company_email') || '',
    niceic: getSetting('fire_niceic_scheme_no') || getSetting('el_enrol_no') || getSetting('niceic_scheme_no') || '',
    bafe: getSetting('fa_bafe_reg_no') || '',
    liability: getSetting('fa_liability_statement') || '',
  };
}

// False alarm rate: false alarms in the last 12 months, per 100 automatic detectors (FIA guide to BS 5839-1:2025, Annex F).
// Above 4 a preliminary investigation is recommended; above 5 on a system with more than 40 automatic detectors, an in-depth one.
// Call points, sounders, CO alarms and sprinkler switches are not automatic fire detectors. A figure typed by the engineer is used instead of the list.
var _AUTO_DET = ['Smoke (optical)','Smoke (ionisation)','Heat','Multi-sensor','Beam detector'];
export function falseAlarmInfo(r) {
  var n = parseInt(r.falseAlarms12m, 10);
  var typed = parseInt(r.autoDetCount, 10);
  var listed = (r.detectors || []).filter(function(d) { return _AUTO_DET.indexOf(d.type || 'Smoke (optical)') >= 0; }).length;
  var det = typed > 0 ? typed : listed;
  var info = { n: (isNaN(n) || n < 0) ? null : n, det: det, rate: null, level: '' };
  if (info.n === null || !det) return info;
  info.rate = Math.round(info.n * 1000 / det) / 10;   // per 100 detectors a year, one decimal
  info.level = (det > 40 && info.rate > 5) ? 'in-depth' : (info.rate > 4 ? 'preliminary' : 'none');
  return info;
}

// A heat detector listed in a room where people sleep: BS 5839-1:2025 no longer allows it on new or upgraded work (an older system need not change)
export function heatInSleepingRoom(d) {
  return !!d && d.type === 'Heat' && /\b(beds?|bedrooms?|bedsit|sleeping|sleep|dorm|dormitory|guest room|hotel room|patient room|ward)\b/i.test(d.location || '');
}

// What a third-template certificate says about variations from the standard. The app always asks, so "None" is a real answer.
function _varPlain(r, comm) {
  var txt = (r.departuresNotes || '').trim();
  if (r.varStatement === 'none') return 'None';
  if (r.varStatement !== 'some' && !txt) return 'Not recorded';
  // Each part is a sentence of its own, so a full stop typed at the end of one never clashes with the next
  var sentence = function(s) { s = String(s || '').trim(); return !s ? '' : (/[.!?]$/.test(s) ? s : s + '.'); };
  var parts = [sentence(txt || 'Variations recorded')];
  if (comm) {
    if ((r.varReason || '').trim()) parts.push(sentence('Reason: ' + r.varReason.trim()));
    if (r.varAgreedWith) parts.push(sentence('Agreed with ' + r.varAgreedWith + (r.varAgreedDate ? ' on ' + r.varAgreedDate : '')));
    if (r.varInLogbook) parts.push(r.varInLogbook === 'Yes' ? 'Recorded in the system logbook.' : 'Not yet recorded in the system logbook.');
  } else if (r.varAgreed === 'Yes') {
    parts.push(sentence('Agreed with the relevant parties' + (r.varAgreedWith ? ' (' + r.varAgreedWith + ')' : '')));
  } else if (r.varAgreed === 'No') {
    parts.push('Not yet agreed with the relevant parties.');
  } else if (r.varAgreedWith) {
    parts.push(sentence('Agreed with ' + r.varAgreedWith));
  }
  return parts.join(' ');
}

// Does the signer of a new home certificate take responsibility for all three stages? (A record with no choice means all three.)
function _respAll(r) {
  var have = r.respFor || [];
  return !have.length || ['Design', 'Installation', 'Commissioning'].every(function(x) { return have.indexOf(x) >= 0; });
}
function _capFirst(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

// "design, installation and commissioning": the stages the signer of a new home certificate takes responsibility for
function _respText(r) {
  var all = ['Design', 'Installation', 'Commissioning'];
  var have = (r.respFor && r.respFor.length) ? all.filter(function(x) { return r.respFor.indexOf(x) >= 0; }) : all;
  if (!have.length) have = all;
  var low = have.map(function(x) { return x.toLowerCase(); });
  return low.length === 1 ? low[0] : low.slice(0, -1).join(', ') + ' and ' + low[low.length - 1];
}

// The grade text printed on a certificate. Certificates saved earlier carry the labels that were on the screen then, and
// some were wrong (D2 is not "battery only"; F1 and F2 differ by who may change the battery), so the description is looked
// up again from the grade letter. Grades B and E keep what was saved: they were issued that way.
export var GRADE_TEXT = {
  D1: 'D1 — mains-powered, tamper-proof battery',
  D2: 'D2 — mains-powered, user-replaceable battery',
  F1: 'F1 — battery-only, tamper-proof battery',
  F2: 'F2 — battery-only, user-replaceable battery',
};
function _gradeLabel(g) {
  var code = String(g||'').split(' — ')[0].trim();
  return GRADE_TEXT[code] || g || '';
}

// Printed under the declaration on every fire certificate (after any sentence typed in Settings).
var _DEFAULT_NOTE = 'This certificate may be required by an authority responsible for enforcing fire safety legislation, such as a building control or housing authority, and may be relied on as evidence of compliance. Liability could arise for any organisation or person who issues a certificate without due care to make sure it is valid.';

function _buildSchedulePdf(schedDefs, schedItems) {
  var items = schedItems || {};

  // The same Pass / Fail / N/A pills as on every other page of the certificate (they used to be filled, in capitals, on this page only)
  function _pill(v) {
    if (v==='PASS') return '<span class="ppill">Pass</span>';
    if (v==='FAIL') return '<span class="fpill">Fail</span>';
    if (v==='N/A')  return '<span class="napill">N/A</span>';
    return '<span style="display:inline-block;width:14px;height:14px;border:1.5px solid #d1c4b8;border-radius:50%;vertical-align:middle"></span>';
  }

  function _itemTds(item, bg) {
    if (!item) return '<td colspan="2" style="background:'+bg+'"></td>';
    var id = item[0], lbl = item[1], v = items[id] || '';
    return '<td style="padding:6px 10px;font-size:11px;color:#1c1010;line-height:1.4;background:'+bg+'">'+_esc(lbl)+'</td>'
      +'<td style="padding:6px 8px;text-align:right;white-space:nowrap;background:'+bg+'">'+_pill(v)+'</td>';
  }

  var html = '<table style="width:100%;border-collapse:collapse;border:1px solid #e2d4d4;overflow:hidden;font-size:11px">';

  schedDefs.forEach(function(section) {
    var secName = section[0], secItems = section[1];
    html += '<tr><td colspan="5" style="padding:6px 12px;font-size:9px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#f8edcc;background:linear-gradient(90deg,#7a1010,#c01818 60%,#e08830);border-top:2px solid #e08830">'+secName+'</td></tr>';
    for (var i = 0; i < secItems.length; i += 2) {
      var a = secItems[i], b = secItems[i+1] || null;
      var bg = (Math.floor(i/2) % 2 === 0) ? '#fdfaf8' : '#fdf5ef';
      html += '<tr style="border-bottom:1px solid #ede0e0">';
      html += _itemTds(a, bg);
      html += '<td style="width:5px;padding:0;background:#e2d4d4;border-left:1px solid #d4c0a8;border-right:1px solid #d4c0a8"></td>';
      html += _itemTds(b, bg);
      html += '</tr>';
    }
  });

  html += '</table>';
  html += '<div style="font-size:9px;color:#9a7858;border-top:1px solid #e2d4d4;padding-top:6px;margin-top:8px;line-height:1.6">Items recorded as <strong>Fail</strong> must be listed in the Defects section. &nbsp;N/A = Not applicable or not installed.</div>';
  return html;
}

// opts.plans: add the floor plan pages after the certificate's own (their pictures were drawn first, see _planPrep in wizard.js);
// opts.screen: this page is for a screen, so the landscape plan sheets are made to fit the width of a page
export function fireBuildCertHTML(r, siteHistory, opts) {
  // FA.5 (extension or modification) and FA.6 (verification) are for non-domestic systems, so they share the BS 5839-1 parts of the
  // layout (the interfaces and defects tables, the severity key). Their own pages are built further down.
  var isExtVer = r.certType === 'FA.5' || r.certType === 'FA.6';
  var isComm = r.certType === 'FA.3' || r.certType === 'FA.4' || isExtVer;
  // New FA.3 certificates (formV 2) carry separate Design, Installation, Commissioning and Acceptance certificates.
  // FA.3 certificates issued before that keep the layout they were issued with, so a reprint looks the same.
  // The third template (formV 3, all four types) adds the BS 5839-1:2025 checks, a clear statement about variations, and the company details as issued.
  // FA.3 certificates on the third template use the same four-certificate layout as the second.
  var isV3 = Number(r.formV) >= 3;
  var isV2 = r.certType === 'FA.3' && Number(r.formV) >= 2;
  // The fourth template of FA.3 leaves the optional handover papers off the Acceptance certificate when they were not supplied.
  var isV4 = r.certType === 'FA.3' && Number(r.formV) >= 4;
  // The fourth template of FA.1 and FA.2: the Battery column of the device list shows the type of battery. Before, it showed only the answer to
  // "Battery replaced?" (N/A, Yes or No), so a sealed battery always read N/A. A certificate issued before this prints exactly as it was issued.
  var isBatV = (r.certType === 'FA.1' || r.certType === 'FA.2') && Number(r.formV) >= 4;

  var typeKicker = { 'FA.1':'Form FA.1 · Installation Certificate', 'FA.2':'Form FA.2 · Inspection & Service Certificate', 'FA.3': isV2 ? 'Form FA.3 · Design, Installation, Commissioning & Acceptance' : 'Form FA.3 · Installation / Commissioning Certificate', 'FA.4':'Form FA.4 · Inspection & Servicing Report', 'FA.5':'Form FA.5 · Extension / Modification Certificate', 'FA.6':'Form FA.6 · Verification Certificate' }[r.certType] || 'Fire Alarm Certificate';
  var typeTitle  = { 'FA.1':'Fire Alarm Installation Certificate', 'FA.2':'Fire Alarm Inspection & Service Certificate', 'FA.3': isV2 ? 'Fire Detection & Alarm System Certificates' : 'Fire Alarm Installation / Commissioning Certificate', 'FA.4':'Fire Detection & Alarm System Inspection and Servicing Report', 'FA.5':'Fire Detection & Alarm System Extension / Modification Certificate', 'FA.6':'Fire Detection & Alarm System Verification Certificate' }[r.certType] || 'Fire Alarm Certificate';
  var stdLabel   = isComm ? 'BS 5839-1:2025 · Fire Detection and Alarm Systems for Buildings' : 'BS 5839-6:2019+A1:2020 · Fire detection and alarm systems for dwellings';

  // Certificates before the third template read the company details from Settings every time they are printed (so a change
  // in Settings shows on an old certificate). A third-template certificate prints the details it was issued with (coSnap).
  var _co = (isV3 && r.coSnap) ? r.coSnap : coDetailsNow();
  var company     = _co.name || 'OHM Electrical Engineering Ltd';
  var companyAddr = _co.address || '';
  var companyTel  = _co.phone || '';
  var companyEmail= _co.email || '';
  var niceicNo    = _co.niceic || '';
  var bafeRegNo   = _co.bafe || '';
  var liabilityStatement = _co.liability || '';
  var logoData    = getSetting('fire_logo_data', getSetting('pat_logo_data',''));
  var niceicLogoData = getSetting('fire_niceic_logo', getSetting('pat_logo2_data',''));
  // Signatures chosen on the last step of the wizard (a certificate issued from Build 284 has sigV): then nothing is taken from Settings here, the
  // engineer's picture is what the wizard kept. An older certificate prints as it always did.
  var _sigsOn = !!(r.sigV && r.sigs && typeof r.sigs === 'object');
  var enggSigData = _sigsOn ? (r.enggSigData || '') : (r.enggSigData || getSetting('fire_engg_sig_data','') || getSetting('el_sig_data',''));
  var engineerRegNo = isV3 ? (r.engineerRegNo || '') : (r.engineerRegNo || getSetting('fa_engineer_reg_no',''));

  var premAddr  = [r.premAddr1, r.premAddr2, r.premAddr3, r.premPostcode].filter(Boolean);
  var clientAddr= [r.clientAddr1, r.clientAddr2, r.clientAddr3, r.clientPostcode].filter(Boolean);
  var issued    = new Date().toLocaleDateString('en-GB');
  var ref       = _esc(r.ref||'—');
  var tDate     = _esc(r.testDate||issued);
  var eng       = _esc(r.engineerName||'—');
  var engPos    = _esc(r.engineerQual||'Fire Alarm Engineer');
  var coName    = _esc(company);
  var coAddr    = _esc(companyAddr);
  var coTel     = companyTel ? _esc(companyTel) : '';
  var coEmail   = companyEmail ? _esc(companyEmail) : '';

  // ── Logo / NICEIC badge HTML ──────────────────────────────────────────────
  var elLogo = logoData
    ? '<img src="'+logoData+'" style="height:80px;max-width:130px;object-fit:contain;flex-shrink:0">'
    : '<div class="ch-logo">'+_esc((company.match(/\b\w/g)||[]).slice(0,3).join('').toUpperCase())+'</div>';

  var bodyBadge = niceicLogoData
    ? '<div class="niceic-badge"><img src="'+niceicLogoData+'" style="height:80px;max-width:110px;object-fit:contain;image-rendering:crisp-edges"></div>'
    : (niceicNo
        ? '<div class="niceic-badge"><div class="nb-title">NICEIC Approved Contractor</div><div class="nb-sub">Enrolment No. '+_esc(niceicNo)+'</div></div>'
        : '');

  var sigImg = enggSigData
    ? '<img src="'+_esc(enggSigData)+'" style="max-height:36px;max-width:120px;object-fit:contain;display:block;margin-top:4px">'
    : '';
  // A signature drawn on the screen by someone other than the engineer (the client, a named designer, the outgoing organisation, ...). Only a picture is printed.
  var _slotImg = function(k, h, w) {
    var s = _sigsOn && r.sigs[k];
    return (s && typeof s.i === 'string' && /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+\/=]+$/.test(s.i))
      ? '<img src="'+_esc(s.i)+'" style="max-height:'+(h||36)+'px;max-width:'+(w||120)+'px;object-fit:contain;display:block;margin-top:4px">'
      : '';
  };

  // ── Device counts for stats bar ───────────────────────────────────────────
  var _hasDetList = (r.detectors||[]).length > 0;
  var devTotal = _hasDetList ? (r.detectors||[]).length                                              : (parseInt(r.detTotal)||0);
  var devPass  = _hasDetList ? (r.detectors||[]).filter(function(d){return d.result==='PASS';}).length : (parseInt(r.detPass)||0);
  var devFail  = _hasDetList ? (r.detectors||[]).filter(function(d){return d.result==='FAIL';}).length : (parseInt(r.detFail)||0);
  var devTested= _hasDetList ? (devPass + devFail)                                                   : (parseInt(r.detTested)||(devPass+devFail));
  var devPct   = devTotal > 0 ? Math.round(devTested / devTotal * 100) : 0;

  // ── Outcome ───────────────────────────────────────────────────────────────
  var sat    = (r.outcome||'').toUpperCase() === 'SATISFACTORY';
  var attn   = (r.outcome||'').toUpperCase() === 'REQUIRES ATTENTION';
  var satText = {'FA.1':'Installation &amp; commissioning complete','FA.2':'Annual service and inspection complete','FA.3':'Installation, commissioning &amp; testing complete','FA.4':'Inspection and servicing complete','FA.5':'Extension / modification complete &amp; tested','FA.6':'Verification complete'}[r.certType] || 'Annual service complete';
  if (isV3 && r.certType === 'FA.1' && !_respAll(r)) satText = _capFirst(_respText(r)).replace(/ and /g, ' &amp; ') + ' complete';
  // A Satisfactory outcome given with failed or untested items must not say the work is "complete": it points to the reason instead.
  // On the new FA.3 layout the reason is only used while something is still failed or untested (an old reason left in the record is ignored).
  var _failKeys = ['tFunctional','tInterlinked','tBattery','tMains','tBatResult','tSounder','tVisual','tCO','tFaultSim','tZoneIso','tKeySwitch'];
  // FA.5 and FA.6 keep their checks in scheduleItems (ext_ and ver_ ids), and an interface that was not tested is simply outside the work
  var _anyFail = (r.detectors||[]).some(function(d){ return d.result === 'FAIL'; }) || (!isExtVer && _failKeys.some(function(k){ return r[k] === 'FAIL'; }))
    || (isExtVer && (r.certType === 'FA.5' ? EXT_CHECKS : VER_CHECKS).some(function(sec){ return sec[1].some(function(it){ return (r.scheduleItems||{})[it[0]] === 'FAIL'; }); }));
  var _openIface = Object.keys(r.interfaces||{}).some(function(k){ return !/_notes$/.test(k) && (((r.interfaces||{})[k] === 'Not Tested' && !isExtVer) || (r.interfaces||{})[k] === 'Fault Found'); });
  var reasonShown = !!r.satJustification && (!(isV2 || isExtVer) || _anyFail || _openIface);
  if (sat && reasonShown) satText = 'reason recorded, see Defects &amp; Recommendations';
  var obBg   = sat ? '#1a6b40' : (attn ? '#a16207' : '#7a1010');
  // One word per outcome everywhere on the certificate (banner, summary box and declaration)
  var obText = sat
    ? '&#10003; &nbsp; SATISFACTORY &mdash; ' + satText
    : (attn ? '&#9651; &nbsp; REQUIRES ATTENTION &mdash; Remedial work needed' : '&#9888; &nbsp; UNSATISFACTORY &mdash; Action required');
  var foundText = sat ? 'to be satisfactory' : (attn ? 'to require attention' : ((r.outcome||'').toUpperCase() === 'UNSATISFACTORY' ? 'to be unsatisfactory' : 'to be ' + (r.outcome||'—')));

  // ── Detector table ────────────────────────────────────────────────────────
  var hasDetModel  = (r.detectors||[]).some(function(d){return d.model;});
  var hasSerialNo  = (r.detectors||[]).some(function(d){return d.serialNo;});
  var hasZone      = isComm && (r.detectors||[]).some(function(d){return d.zone;});
  // "Print the Battery column on the certificate?" answered No on the Detectors step (FA.1 / FA.2): the device list prints without the Battery column and without Battery expiry.
  var noBatCol     = !isComm && r.batCol === 'No';
  var hasBatExpiry = !isComm && !noBatCol && (r.detectors||[]).some(function(d){return d.batExpiry;});

  var detHeaders = isComm
    ? '<th>#</th><th>Location</th><th>Device type</th>'+(hasDetModel?'<th>Make / Model</th>':'')+(hasSerialNo?'<th>Serial No.</th>':'')+(hasZone?'<th>Zone / Circuit</th>':'')+'<th>Result</th>'
    : '<th>#</th><th>Location</th><th>Device type</th>'+(hasDetModel?'<th>Make / Model</th>':'')+(hasSerialNo?'<th>Serial No.</th>':'')+'<th>Result</th>'+(noBatCol?'':'<th'+(isBatV?' class="bat"':'')+'>Battery</th>')+(hasBatExpiry?'<th>Battery expiry</th>':'');

  // Battery column on the fourth template of FA.1 and FA.2: the type of battery (typed for the device, else the one given for the whole system),
  // and under it, in small type, "Replaced" or "Not replaced" when that question was answered Yes or No (N/A prints nothing). With nothing chosen, the cell is empty.
  var _sysBatType = String(r.batType||'').trim();
  function _batCell(d) {
    var br = String(d.batReplaced||'').trim();
    var odd = (br && !/^(N\/A|Yes|No)$/i.test(br)) ? br : '';   // a battery type typed by hand into the old answer (a record changed outside the app): never lost, it prints as the type
    var t = String(d.batType||'').trim() || odd || _sysBatType;
    var rep = d.batReplaced === 'Yes' ? 'Replaced' : d.batReplaced === 'No' ? 'Not replaced' : '';
    return '<td class="bat">'+_esc(t||'')+(rep ? '<span class="bsub">'+rep+'</span>' : '')+'</td>';
  }

  var detRows = (r.detectors||[]).map(function(d,i){
    var rHtml = d.result==='PASS' ? '<span class="ppill">Pass</span>' : d.result==='FAIL' ? '<span class="fpill">Fail</span>' : d.result==='N/A' ? '<span class="napill">N/A</span>' : _esc(d.result||'—');
    return isComm
      ? '<tr><td>'+(i+1)+'</td><td>'+_esc(d.location)+'</td><td>'+_esc(d.type)+'</td>'+(hasDetModel?'<td>'+_esc(d.model||'—')+'</td>':'')+(hasSerialNo?'<td class="num">'+_esc(d.serialNo||'—')+'</td>':'')+(hasZone?'<td>'+_esc(d.zone||'—')+'</td>':'')+'<td>'+rHtml+'</td></tr>'
      : '<tr><td>'+(i+1)+'</td><td>'+_esc(d.location)+'</td><td>'+_esc(d.type)+'</td>'+(hasDetModel?'<td>'+_esc(d.model||'—')+'</td>':'')+(hasSerialNo?'<td class="num">'+_esc(d.serialNo||'—')+'</td>':'')+'<td>'+rHtml+'</td>'+(noBatCol ? '' : isBatV ? _batCell(d) : '<td>'+_esc(d.batReplaced||'')+'</td>')+(hasBatExpiry?'<td>'+_esc(d.batExpiry||'—')+'</td>':'')+'</tr>';
  }).join('');

  // ── Test results ──────────────────────────────────────────────────────────
  function _tRow(label, val) {
    if (!val) return '';
    var rHtml = val==='PASS' ? '<span class="ppill">Pass</span>' : val==='FAIL' ? '<span class="fpill">Fail</span>' : val==='N/A' ? '<span class="napill">N/A</span>' : _esc(val);
    return '<tr><td>'+_esc(label)+'</td><td>'+rHtml+'</td></tr>';
  }
  var testRows = '';
  if (!isComm) {
    var _isDomPnl = /^[ABC]/.test(r.sysGrade||'');
    if (_isDomPnl) {
      testRows += _tRow('Mains supply test', r.tMains);
      testRows += _tRow('Battery / PSU standby test', r.tBattery);
      testRows += _tRow('Fault simulation test', r.tFaultSim);
    }
    testRows += _tRow('Functional test', r.tFunctional);
    testRows += _tRow('Interlinked test', r.tInterlinked);
    if (!_isDomPnl) testRows += _tRow('Battery backup / standby', r.tBattery);
    testRows += _tRow('CO alarms fitted', r.coAlarmsPresent);
    if (r.coAlarmsPresent === 'N/A' && r.coAlarmNaReason) testRows += '<tr><td>CO alarm N/A reason</td><td>'+_esc(r.coAlarmNaReason)+'</td></tr>';
    testRows += _tRow('CO alarm test', r.tCO);
    if (r.coLinkedSystem) testRows += '<tr><td>CO alarm linked system</td><td>'+_esc(r.coLinkedSystem)+'</td></tr>';
  } else {
    testRows += _tRow('Mains supply test', r.tMains);
    if (r.tMainsVolts) testRows += '<tr><td>Mains voltage</td><td>'+_esc(r.tMainsVolts)+' V</td></tr>';
    testRows += _tRow('Battery standby test', r.tBatResult);
    if (r.tBatDuration)   testRows += '<tr><td>Battery standby duration</td><td>'+_esc(r.tBatDuration)+'</td></tr>';
    if (r.tBatStandbyV)   testRows += '<tr><td>Battery standby voltage</td><td>'+_esc(r.tBatStandbyV)+' V</td></tr>';
    if (r.tBatLoadV)      testRows += '<tr><td>Battery load voltage</td><td>'+_esc(r.tBatLoadV)+' V</td></tr>';
    if (r.tBatVolts && !r.tBatStandbyV) testRows += '<tr><td>Battery voltage</td><td>'+_esc(r.tBatVolts)+' V</td></tr>';
    testRows += _tRow('Sounder / beacon test', r.tSounder);
    if (r.tSounderDb || (isV2 && r.tSounderNote)) {   // the place it was measured goes under the label, so a page break never splits them
      var _splWhere = isV2 && r.tSounderNote ? '<div style="font-size:9.5px;font-weight:400;color:#7a5a5a;margin-top:2px;white-space:normal">Where it was measured: '+_esc(r.tSounderNote)+'</div>' : '';
      testRows += '<tr><td>'+(isV2?'Sound level measured':'Sounder level')+_splWhere+'</td><td>'+(r.tSounderDb ? _esc(r.tSounderDb)+(isV2?' dB(A)':' dB') : '')+'</td></tr>';
    }
    if (isV2 && r.sysSounders)  testRows += '<tr><td>Number of sounders / beacons fitted</td><td>'+_esc(r.sysSounders)+'</td></tr>';
    if (r.tEarthFaultV)   testRows += '<tr><td>Earth fault loop test voltage</td><td>'+_esc(r.tEarthFaultV)+' V</td></tr>';
    if (r.tPreAlarmThreshold) testRows += '<tr><td>Pre-alarm threshold</td><td>'+_esc(r.tPreAlarmThreshold)+'</td></tr>';
    if (r.tAlarmDelay)    testRows += '<tr><td>Alarm output delay</td><td>'+_esc(r.tAlarmDelay)+' sec</td></tr>';
    testRows += _tRow('Visual indicators test', r.tVisual);
    testRows += _tRow('Zone isolation test', r.tZoneIso);
    testRows += _tRow('Fault simulation test', r.tFaultSim);
    testRows += _tRow('Engineer key switch', r.tKeySwitch);
    if (r.tRotationRecord) testRows += '<tr><td>Rotation record (this visit)</td><td>'+_esc(r.tRotationRecord)+'</td></tr>';
  }

  // ── Inspection / commissioning checklist ──────────────────────────────────
  var faChecksHtml = '';
  if (!isComm && r.annexFa2Checks && Object.keys(r.annexFa2Checks).some(function(k){return r.annexFa2Checks[k];})) {
    var _checksMap = r.certType === 'FA.2' ? [
      {id:'s01', label:'Each detector tested and alarm activated'},
      {id:'s02', label:'All sounders audible throughout the property'},
      {id:'s03', label:'Interlink confirmed (all devices sound when one triggers)'},
      {id:'s04', label:'Battery / power supply checked and serviceable'},
      {id:'s05', label:'No building alterations requiring additional coverage'},
      {id:'s06', label:'Detectors correctly positioned and not obstructed'},
      {id:'s07', label:'Detector heads free from contamination'},
      {id:'s08', label:'Cables and wiring secure and undamaged'},
      {id:'s09', label:'Previous inspection recommendations actioned'},
      {id:'s10', label:'Maintenance documentation updated'},
    ] : [
      {id:'c01', label:'All detectors installed and confirmed operational'},
      {id:'c02', label:'Sounders audible in all sleeping areas and escape routes'},
      {id:'c03', label:'Installation in accordance with agreed specification'},
      {id:'c04', label:'Cable routes and fixings neat, secure and undamaged'},
      {id:'c05', label:'Client / occupant briefing carried out'},
      {id:'c06', label:'User documentation and operating instructions supplied'},
    ];
    var _checkRows = _checksMap.filter(function(c){return r.annexFa2Checks[c.id];}).map(function(c){
      var v = r.annexFa2Checks[c.id];
      var rHtml = v==='PASS'?'<span class="ppill">Pass</span>':v==='FAIL'?'<span class="fpill">Fail</span>':v==='N/A'?'<span class="napill">N/A</span>':_esc(v);
      return '<tr><td>'+_esc(c.label)+'</td><td>'+rHtml+'</td></tr>';
    }).join('');
    if (_checkRows) {
      var _checkTitle = r.certType==='FA.2' ? 'Routine Inspection Checks' : 'Commissioning Checks';
      faChecksHtml = '<div class="sec-head" style="margin-top:14px">'+_esc(_checkTitle)+'</div>'
        +'<table class="ltbl"><thead><tr><th>Check item</th><th>Result</th></tr></thead><tbody>'+_checkRows+'</tbody></table>';
    }
  }

  // ── Third template: records added from the 2026 review ────────────────────
  // Each block below is empty on a certificate that is not on the third template, so older certificates print exactly as they did.
  // The sentences are written for this app. They should be checked against the model certificates (BS 5839-6 Annex E, BS 5839-1:2025 Annex G).
  function _lv(label, valHtml, last) {
    return '<div style="display:flex'+(last?'':';border-bottom:1px solid #e2d4d4')+'"><div style="padding:7px 10px;background:#f8f0ee;font-weight:700;font-size:11.5px;width:38%;border-right:1px solid #e2d4d4;flex-shrink:0">'+_esc(label)+'</div>'
      +'<div style="padding:7px 10px;flex:1;font-size:11px;color:#1c1010;line-height:1.45">'+valHtml+'</div></div>';
  }
  function _lvBox(rows, title) {
    return (title ? '<div class="sec-head" style="margin-top:14px">'+_esc(title)+'</div>' : '')
      +'<div style="border:1px solid #e2d4d4;border-radius:4px;overflow:hidden;margin-bottom:14px">'+rows+'</div>';
  }
  function _yn(v, extra) {   // "Yes — Ground and first floor", "No", "Not applicable"
    if (!v) return '';
    var w = v === 'N/A' ? 'Not applicable' : v;
    return '<b>'+_esc(w)+'</b>'+(extra ? ' — '+_esc(extra) : '');
  }
  var varHtmlDom = '', respNoteHtml = '', alarmRecHtml = '', commTestHtml = '', instrHtml = '', falseRateHtml = '', adviceTxt = '';
  if (isV3 && !isComm) {
    varHtmlDom = '<div class="sec-head" style="margin-top:14px">Variations from BS 5839-6:2019+A1:2020</div>'
      +'<div class="obs-box" style="margin-bottom:10px">'+_esc(_varPlain(r, false))+'</div>';
    var _stages = ['Design', 'Installation', 'Commissioning'];
    var _notCov = r.certType === 'FA.1' && r.respFor ? _stages.filter(function(x) { return r.respFor.indexOf(x) < 0; }) : [];
    if (_notCov.length) {
      respNoteHtml = '<div class="note-box" style="margin-bottom:10px;font-size:11px;line-height:1.5">This certificate does not cover the '+_esc(_notCov.join(' or ').toLowerCase())
        +' of the system. Whoever was responsible for '+(_notCov.length > 1 ? 'those stages' : 'that stage')+' certifies it separately.</div>';
    }
    // Smoke and carbon monoxide alarm record (rented homes in England). A record of what was found or fitted; the landlord's duties are in the regulations.
    if (r.regSmokeEach || r.regCoEach || r.regRented) {
      alarmRecHtml = _lvBox(
        (r.regRented ? _lv('Let to a tenant', _yn(r.regRented)) : '')
        + _lv('Smoke alarm on every storey used as living accommodation', _yn(r.regSmokeEach, r.regSmokeEach === 'Yes' ? r.regSmokeStoreys : '') || 'Not recorded')
        + _lv('Carbon monoxide alarm in every room used as living accommodation that has a fixed combustion appliance (a gas cooker does not count)',
              _yn(r.regCoEach, r.regCoEach === 'Yes' ? r.regCoRooms : (r.regCoEach === 'N/A' ? 'no fixed combustion appliance in the living accommodation' : '')) || 'Not recorded', true),
        'Smoke & Carbon Monoxide Alarm Record')
        +'<div style="font-size:9.5px;color:#7a6a6a;line-height:1.5;margin:-8px 0 12px;font-style:italic">A record of the alarms found or fitted at this visit.'+(r.regRented === 'No' ? '' : ' A landlord\u2019s duties are set out in the Smoke and Carbon Monoxide Alarm (England) Regulations 2015, as amended.')+'</div>';
    }
    if (r.certType === 'FA.1' && r.commTestStmt) {
      commTestHtml = _lvBox(_lv('Commissioning tests', r.commTestStmt === 'all'
        ? 'The whole system was tested and operated correctly.'
        : 'The system was tested, with these exceptions: '+_esc(r.commTestNote || 'see notes'), true));
    }
    if (r.instrGivenTo && r.certType === 'FA.2') {   // on FA.1 the name goes on the "Operating instructions provided" row
      instrHtml = _lvBox(_lv('Operating instructions given to', _esc(r.instrGivenTo), true));
    }
  }
  if (isV3 && r.certType === 'FA.4') {
    var _fa = falseAlarmInfo(r);
    if (_fa.n !== null) {
      var _faNote = _fa.rate === null
        ? 'The rate has not been worked out because the number of automatic fire detectors is not known.'
        : (_fa.level === 'in-depth' ? 'The rate is above 5 per 100 detectors a year on a system with more than 40 automatic detectors: an in-depth investigation into the causes is recommended.'
          : (_fa.level === 'preliminary' ? 'The rate is above 4 per 100 detectors a year: a preliminary investigation into the causes is recommended.'
            : 'The rate is not above 4 per 100 detectors a year, the level at which a preliminary investigation is recommended.'));
      falseRateHtml = '<div class="sec-head" style="margin-top:14px">False Alarm Rate</div><div class="fg">'
        +_field('False alarms in the last 12 months', String(_fa.n))
        +_field('Automatic fire detectors', _fa.det ? String(_fa.det) : 'Not recorded')
        +(_fa.rate !== null ? _field('Rate per 100 detectors a year', _fa.rate.toFixed(1)) : '')
        +'</div><div class="note-box" style="margin-bottom:10px;font-size:11px;line-height:1.5">Rate = 100 &times; false alarms &divide; automatic fire detectors. '+_esc(_faNote)+'</div>';
    }
  }
  if (isV3 && isComm) {
    var _adv = [];
    if (r.advDocs === 'Yes') _adv.push('It is important to keep the system documents up to date and available.');
    if (r.advFalseAlarm === 'Yes') _adv.push('Every false alarm should be investigated; the false alarm categories were explained.');
    adviceTxt = _adv.join(' ');
  }

  // ── System details grid ───────────────────────────────────────────────────
  var sysDetailCells = '';
  if (!isComm) {
    if (r.visitType)     sysDetailCells += _field('Visit type', r.visitType);
    if (r.jobRef)        sysDetailCells += _field('Job / work order ref', r.jobRef);
    if (r.premFloors)    sysDetailCells += _field('Number of floors', r.premFloors);
    if (r.hmoLicenceRef) sysDetailCells += _field('HMO licence ref', r.hmoLicenceRef);
    if (r.personInControl) sysDetailCells += _field('Person in control', r.personInControl);
    if (r.sysCategory)   sysDetailCells += _field('Category', r.sysCategory);
    if (r.sysGrade)      sysDetailCells += _field('Grade', _gradeLabel(r.sysGrade));
    if (r.sysCoverage)   sysDetailCells += _field('Coverage', r.sysCoverage);
    if (r.sysPowerSupply)sysDetailCells += _field('Power supply', r.sysPowerSupply);
    if (r.sysInterlinkMethod) sysDetailCells += _field('Interlink method', r.sysInterlinkMethod);
    else if (r.sysInterlinked)sysDetailCells += _field('Interlinked', r.sysInterlinked);
    if (r.sysDomPanelMake||r.sysDomPanelModel) sysDetailCells += _field('Control panel', [r.sysDomPanelMake,r.sysDomPanelModel].filter(Boolean).join(' '));
    if (r.sysDomPanelSerial)  sysDetailCells += _field('Panel serial no.', r.sysDomPanelSerial);
    if (r.sysDomPanelFirmware)sysDetailCells += _field('Firmware', r.sysDomPanelFirmware);
    if (r.sysDomZones)   sysDetailCells += _field('Zones', r.sysDomZones);
    if (r.sysMfr||r.sysModel) sysDetailCells += _field('Make / model', [r.sysMfr,r.sysModel].filter(Boolean).join(' '));
    if (r.batType)       sysDetailCells += _field('Battery type', r.batType);
    if (r.batInstallDate)sysDetailCells += _field('Battery installed', r.batInstallDate);
    if (r.batNextReplacement) sysDetailCells += _field('Battery replace by', r.batNextReplacement);
    if (r.installDate)   sysDetailCells += _field('Installation date', r.installDate);
    if (r.prevServiceDate) sysDetailCells += _field('Previous service date', r.prevServiceDate);
    if (r.designRef)       sysDetailCells += _field('Design / scheme ref', r.designRef);
    if (r.departuresNotes && !isV3) sysDetailCells += '<div class="f" style="grid-column:1/-1"><div class="fl">'+_esc('Departures / variations')+'</div><div class="fv">'+_esc(r.departuresNotes)+'</div></div>';   // the third template prints its own variations block above the declaration
    if (r.testMethod)   sysDetailCells += _field('Test method', r.testMethod);
    if (r.zonalVerification) sysDetailCells += _field('Zonal verification', r.zonalVerification);
    if (r.sysOperational) sysDetailCells += _field('System operational at leaving', r.sysOperational);
    if (r.partsReplaced) sysDetailCells += '<div class="f" style="grid-column:1/-1"><div class="fl">'+_esc('Parts replaced this visit')+'</div><div class="fv">'+_esc(r.partsReplaced)+'</div></div>';
    if (r.partsOrdered)  sysDetailCells += '<div class="f" style="grid-column:1/-1"><div class="fl">'+_esc('Parts ordered / not yet fitted')+'</div><div class="fv">'+_esc(r.partsOrdered)+'</div></div>';
    if (r.worksCarried)  sysDetailCells += '<div class="f" style="grid-column:1/-1"><div class="fl">'+_esc('Works carried out')+'</div><div class="fv">'+_esc(r.worksCarried)+'</div></div>';
    if (r.worksRecommended) sysDetailCells += '<div class="f" style="grid-column:1/-1"><div class="fl">'+_esc('Works recommended')+'</div><div class="fv">'+_esc(r.worksRecommended)+'</div></div>';
  } else {
    if (r.visitType)    sysDetailCells += _field('Visit type', r.visitType);
    if (r.jobRef)       sysDetailCells += _field('Job / work order ref', r.jobRef);
    if (r.premFloors)   sysDetailCells += _field('Number of floors', r.premFloors);
    if (r.hmoLicenceRef)sysDetailCells += _field('HMO licence ref', r.hmoLicenceRef);
    if (r.contractRef)  sysDetailCells += _field('Contract / maintenance ref', r.contractRef);
    if (r.personInControl) sysDetailCells += _field('Person in control', r.personInControl);
    if (r.sysCategory)  sysDetailCells += _field('System category', r.sysCategory);
    if (r.sysCommType)  sysDetailCells += _field('System type', r.sysCommType);
    if (r.sysPanelMake||r.sysPanelModel) sysDetailCells += _field('Control panel', [r.sysPanelMake,r.sysPanelModel].filter(Boolean).join(' '));
    if (r.sysPanelSerial)  sysDetailCells += _field('Panel serial no.', r.sysPanelSerial);
    if (r.sysPanelFirmware)sysDetailCells += _field('Firmware', r.sysPanelFirmware);
    if (r.sysZones)     sysDetailCells += _field('Zones', r.sysZones);
    if (r.sysLoops)     sysDetailCells += _field('Loops', r.sysLoops);
    if (r.sysBafe)      sysDetailCells += _field('BAFE scheme no.', r.sysBafe);
    if (r.sysFia)       sysDetailCells += _field('FIA member no.', r.sysFia);
    if (r.sysCommissionDate) sysDetailCells += _field('Commissioning date', r.sysCommissionDate);
    if (isV3 && !isV2 && r.sysAcceptDate) sysDetailCells += _field('Date of acceptance', r.sysAcceptDate);   // six-monthly servicing is counted from this date
    if (r.sysDrawingRef) sysDetailCells += _field('Drawing / scheme ref', r.sysDrawingRef);
    if (r.batType)       sysDetailCells += _field('Battery type', r.batType);
    if (r.batInstallDate)sysDetailCells += _field('Battery installed', r.batInstallDate);
    if (r.batNextReplacement) sysDetailCells += _field('Battery replace by', r.batNextReplacement);
    if (r.batCapacityAh) sysDetailCells += _field('Battery capacity (Ah)', r.batCapacityAh);
    if (r.batStandbyMa)  sysDetailCells += _field('Standby load (mA)', r.batStandbyMa);
    if (r.batAlarmMa)    sysDetailCells += _field('Alarm load (mA)', r.batAlarmMa);
    if (r.sysCategoryRiskAssessment) sysDetailCells += _field(isV2 ? 'Category decided by' : 'Category vs. risk assessment', r.sysCategoryRiskAssessment);
    if (r.monitoringContractRef) sysDetailCells += _field('Monitoring contract ref', r.monitoringContractRef);
    if (r.keyholdersConfirmed) sysDetailCells += _field('Keyholders confirmed with ARC', r.keyholdersConfirmed);
    if (r.logBookLocation) sysDetailCells += _field('Log book location', r.logBookLocation);
    if (r.fraRef)       sysDetailCells += _field('Fire risk assessment ref', r.fraRef);
    if (r.fraDate)      sysDetailCells += _field('Fire risk assessment date', r.fraDate);
    if (r.prevInspDate && !isV2) sysDetailCells += _field('Date of last full inspection', r.prevInspDate);
    if (r.cableType)    sysDetailCells += _field('Cable type', r.cableType);
    if (r.alarmSignalType) sysDetailCells += _field('Alarm signal type', r.alarmSignalType);
    if (r.panelAccessLevel) sysDetailCells += _field('Panel access level', r.panelAccessLevel);
    if (r.sysAge && !isV2) sysDetailCells += _field('System age (years)', r.sysAge);
    if (r.testMethod)   sysDetailCells += _field('Test method', r.testMethod);
    if (r.zonalVerification) sysDetailCells += _field('Zonal verification', r.zonalVerification);
    if (r.prevVisitsCount && !isV2) sysDetailCells += _field('Previous visits to site', r.prevVisitsCount);
    if (r.freeholderNotified) sysDetailCells += _field('Freeholder / agent notified', r.freeholderNotified);
    if (r.fireBrigadeNotified) sysDetailCells += _field('Fire brigade notified', r.fireBrigadeNotified);
    if (r.sysOperational) sysDetailCells += _field('System operational at leaving', r.sysOperational);
    if (r.partsReplaced && !isV2) sysDetailCells += '<div class="f" style="grid-column:1/-1"><div class="fl">'+_esc('Parts replaced this visit')+'</div><div class="fv">'+_esc(r.partsReplaced)+'</div></div>';
    if (r.partsOrdered && !isV2)  sysDetailCells += '<div class="f" style="grid-column:1/-1"><div class="fl">'+_esc('Parts ordered / not yet fitted')+'</div><div class="fv">'+_esc(r.partsOrdered)+'</div></div>';
    if (r.worksCarried) sysDetailCells += '<div class="f" style="grid-column:1/-1"><div class="fl">'+_esc(isV2 ? 'Works carried out (scope of this installation)' : 'Works carried out')+'</div><div class="fv">'+_esc(r.worksCarried)+'</div></div>';
    if (r.worksRecommended) sysDetailCells += '<div class="f" style="grid-column:1/-1"><div class="fl">'+_esc('Works recommended')+'</div><div class="fv">'+_esc(r.worksRecommended)+'</div></div>';
    if (isV3 && !isV2 && adviceTxt) sysDetailCells += '<div class="f" style="grid-column:1/-1"><div class="fl">'+_esc('Reminded at this visit')+'</div><div class="fv" style="font-weight:500;line-height:1.5">'+_esc(adviceTxt)+'</div></div>';
  }

  // ── Interfaces (commercial only) ─────────────────────────────────────────
  var ifacesHtml = '';
  // For an extension or a verification only the links the work or the check touched are given a status, so a note typed against a link
  // with no status, or the note about other links on its own, is printed too and not left out
  var _ifNoteOnly = isExtVer && (!!(r.interfacesNotes || '').trim() || Object.keys(r.interfaces || {}).some(function(k){ return /_notes$/.test(k) && (r.interfaces[k] || '').trim(); }));
  if (isComm && (_ifNoteOnly || (r.interfaces && Object.keys(r.interfaces).filter(function(k){return !k.endsWith('_notes');}).some(function(k){return r.interfaces[k];})))) {
    var _ifaceList = [
      {key:'iface_door',       label:'Door release holders / door closers'},
      {key:'iface_aov',        label:'Smoke ventilation / AOV'},
      {key:'iface_hvac',       label:'HVAC / air handling shutdown'},
      {key:'iface_lift',       label:'Lift recall interface'},
      {key:'iface_access',     label:'Access control system'},
      {key:'iface_em_light',   label:'Emergency lighting interface'},
      {key:'iface_suppression',label:'Suppression / extinguishing system'},
      {key:'iface_pa',         label:'PA / voice alarm link'},
      {key:'iface_refuge',     label:'Disabled refuge alarm interface'},
      {key:'iface_arc',        label:'Remote monitoring / ARC'},
    ];
    var _ifaceRows = _ifaceList.map(function(iface) {
      var st = (r.interfaces||{})[iface.key] || '';
      var nt = (r.interfaces||{})[iface.key+'_notes'] || '';
      if (!st && !(isExtVer && nt)) return '';
      var stHtml = !st ? '—' : st==='Tested OK'?'<span class="ppill">Tested OK</span>':st==='Fault Found'?'<span class="fpill">Fault Found</span>':(isV2 && st==='Not Tested')?'<span class="apill">Not Tested</span>':_esc(st);
      return '<tr><td>'+_esc(iface.label)+'</td><td>'+stHtml+'</td><td>'+_esc(nt)+'</td></tr>';
    }).filter(Boolean).join('');
    if (_ifaceRows || _ifNoteOnly) {
      ifacesHtml = '<div class="sec-head" style="margin-top:14px">Interfaces &amp; Ancillary Functions</div>'
        +(_ifaceRows ? '<table class="ltbl'+(isExtVer ? ' ltbl-last-wrap' : '')+'"><thead><tr><th>Interface</th><th>Status</th><th>Notes</th></tr></thead><tbody>'+_ifaceRows+'</tbody></table>' : '');
      if (r.interfacesNotes) ifacesHtml += '<div class="obs-box" style="margin-top:8px">'+_esc(r.interfacesNotes)+'</div>';
    }
  }

  // ── Defects ───────────────────────────────────────────────────────────────
  var SEV_STYLES = {
    C1:'color:#7a1010;font-weight:700',C2:'color:#c01818;font-weight:700',C3:'color:#a16207;font-weight:600',
    FI:'color:#1d4ed8;font-weight:600',
    'Immediate Action':'color:#7a1010;font-weight:700','Action Required':'color:#a16207;font-weight:600','Advisory':''
  };
  var hasDefects = (r.defects||[]).length > 0 || r.defectsNotes;
  var defectsHtml = '';
  if (hasDefects) {
    var defRows = (r.defects||[]).map(function(d,i){
      var sev = d.severity||'Advisory';
      var urg = d.urgency ? '<span style="font-size:10px;color:#7f1d1d;font-weight:600">'+_esc(d.urgency)+'</span>' : '—';
      var rpty = d.responsibleParty ? '<span style="font-size:10px">'+_esc(d.responsibleParty)+'</span>' : '—';
      return '<tr><td>'+(i+1)+'</td><td>'+_esc(d.description)+'</td><td style="'+(SEV_STYLES[sev]||'')+'">'+_esc(sev)+'</td><td>'+urg+'</td><td>'+_esc(d.recommendation)+'</td><td>'+rpty+'</td><td style="font-size:11px;color:#555">'+_esc(d.targetDate||'')+'</td></tr>';
    }).join('');
    var _sevKeyHtml = isComm
      ? '<div style="font-size:10px;color:#666;margin-top:5px;padding:4px 8px;background:#fdf9f9;border:1px solid #f0e0e0;border-radius:3px"><b style="color:#7a1010">C1</b> — Immediate danger &nbsp;|&nbsp; <b style="color:#c01818">C2</b> — Potentially dangerous &nbsp;|&nbsp; <b style="color:#a16207">C3</b> — Improvement recommended &nbsp;|&nbsp; <b style="color:#1d4ed8">FI</b> — Further investigation</div>'
      : '<div style="font-size:10px;color:#666;margin-top:5px;padding:4px 8px;background:#fdf9f9;border:1px solid #f0e0e0;border-radius:3px"><b style="color:#7a1010">C1</b> — Immediate danger &nbsp;|&nbsp; <b style="color:#c01818">C2</b> — Potentially dangerous &nbsp;|&nbsp; <b style="color:#a16207">C3</b> — Improvement recommended</div>';
    var _defSectionTitle = 'Defects &amp; Recommendations';
    defectsHtml = '<div class="sec-head" style="margin-top:14px">'+_defSectionTitle+'</div>'
      +(r.defectsOverall?'<div class="obs-box" style="margin-bottom:10px"><b>Overall condition:</b> '+_esc(r.defectsOverall)+'</div>':'')
      +(defRows?'<table class="ltbl"><thead><tr><th>#</th><th>Description</th><th>Severity</th><th>Urgency</th><th>Recommendation</th><th>Responsible</th><th>Target date</th></tr></thead><tbody>'+defRows+'</tbody></table>'+_sevKeyHtml:'')
      +(defRows&&r.defectsNotes?'<div class="obs-box" style="margin-top:8px">'+_esc(r.defectsNotes)+'</div>':'');
  }
  // A new commercial system says so when nothing is outstanding, so a blank is never read as "not looked at"
  if (!hasDefects && isV2) {
    defectsHtml = '<div class="sec-head" style="margin-top:14px">Defects &amp; Recommendations</div>'
      +'<div class="note-box" style="margin-bottom:10px">None recorded at the date of this certificate.</div>';
  }

  // ── Carry-forward defects (FA.4 only) ────────────────────────────────────
  var carriedDefHtml = '';
  if (r.certType === 'FA.4' && (r.carriedDefects||[]).length) {
    var _cdSevStyles = {C1:'color:#7a1010;font-weight:700',C2:'color:#c01818;font-weight:700',C3:'color:#a16207;font-weight:600'};
    var cdRows = (r.carriedDefects||[]).map(function(cd) {
      var res = cd.resolution || 'Not reviewed';
      var resHtml = res==='Resolved'?'<span class="ppill">Resolved</span>':res==='Escalated'?'<span class="fpill">Escalated</span>':_esc(res);
      return '<tr><td>'+_esc(cd.description)+'</td><td style="'+((_cdSevStyles[cd.severity||'C3'])||'')+'">'+_esc(cd.severity||'C3')+'</td><td>'+resHtml+'</td></tr>';
    }).join('');
    var _prevRef = r._prevCertRef ? ' ('+_esc(r._prevCertRef)+')' : '';
    var _prevDt  = r._prevCertDate ? ' — '+_esc(r._prevCertDate) : '';
    carriedDefHtml = '<div class="sec-head" style="margin-top:14px">Previous Defects — Carry-forward Review'+_prevRef+_prevDt+'</div>'
      +'<table class="ltbl"><thead><tr><th>Previous defect</th><th>Prev. severity</th><th>Resolution this visit</th></tr></thead><tbody>'+cdRows+'</tbody></table>';
  }

  // ── Service history ───────────────────────────────────────────────────────
  var serviceHistoryHtml = '';
  if (siteHistory && siteHistory.length) {
    var histRows = siteHistory.map(function(h) {
      var out = (h.outcome||'').toUpperCase();
      var pill = out === 'SATISFACTORY' ? '<span class="ppill">'+_esc(h.outcome)+'</span>'
                : out === 'REQUIRES ATTENTION' ? '<span class="apill">'+_esc(h.outcome)+'</span>'
                : out === 'UNSATISFACTORY' ? '<span class="fpill">'+_esc(h.outcome)+'</span>'
                : _esc(h.outcome||'—');
      return '<tr><td>'+_esc(h.test_date||'—')+'</td><td>'+_esc(h.cert_type||'—')+'</td><td>'+pill+'</td><td>'+_esc(h.ref_number||'—')+'</td></tr>';
    }).join('');
    serviceHistoryHtml = '<div class="sec-head" style="margin-top:14px">Service History for this Property</div>'
      +'<table class="ltbl"><thead><tr><th>Date</th><th>Type</th><th>Outcome</th><th>Reference</th></tr></thead><tbody>'+histRows+'</tbody></table>';
  }

  // ── Tenant sign-off ───────────────────────────────────────────────────────
  var tenantHtml = '';
  if (r.tenantName) {
    // The sentence follows the outcome: a certificate that is not satisfactory must not say "in working order"
    var _ackText = sat
      ? 'I confirm the alarm system was tested in my presence and found to be in working order at the time of inspection.'
      : 'I confirm the alarm system was tested in my presence and the results and recommendations in this certificate have been explained to me.';
    tenantHtml = '<div class="sec-head" style="margin-top:14px">'+(isComm ? 'Responsible Person Acknowledgment' : 'Tenant / Occupier Acknowledgment')+'</div>'
      +'<div class="note-box" style="margin-bottom:10px">'+_ackText+'</div>'
      +'<div class="sig-row">'
      +'<div><div class="sig-line">'+_slotImg('tenant',30,150)+'</div><div class="sig-cap">'+(isComm ? 'Responsible person' : 'Tenant / Occupier')+' — '+_esc(r.tenantName)+(r.tenantAckDate?' · '+_esc(r.tenantAckDate):'')+'</div></div>'
      +'<div></div>'
      +'</div>';
  }

  // ── Footer helper ─────────────────────────────────────────────────────────
  function footer(loc, pageNum, total) {
    return '<div class="cert-footer">'
      +'<div class="cf-ref">'+ref+' &nbsp;&middot;&nbsp; Page '+pageNum+' of '+total+'</div>'
      +'</div>';
  }

  // ── Continuation header (pages 2+) ────────────────────────────────────────
  function contHead(subtitle, pageNum, total) {
    return '<div class="ch-cont">'
      +'<div class="ch-cont-title">'+_esc(subtitle)+'</div>'
      +'</div>';
  }

  // ── Purpose panel content ─────────────────────────────────────────────────
  var purposeMap = {
    'FA.1': isV3 ? 'To certify the ' + _respText(r) + ' of a new fire alarm system in accordance with BS 5839-6:2019' : 'To certify the design, installation and commissioning of a new fire alarm system in accordance with BS 5839-6:2019',
    'FA.2':'To certify continued compliance — annual inspection and testing of an existing fire alarm system',
    'FA.3': isV2 ? 'To certify the design, installation, commissioning and acceptance of a new fire detection and alarm system in accordance with BS 5839-1:2025. Each stage has its own certificate, signed by the person responsible for it.' : 'To certify the installation, commissioning and testing of a new fire detection and alarm system in accordance with BS 5839-1:2025',
    'FA.4':'To certify the periodic service, inspection and verification of an existing fire detection and alarm system',
    'FA.5':'To certify an extension to, or a modification of, an existing fire detection and alarm system, in accordance with BS 5839-1:2025',
    'FA.6':'To certify the verification of an existing fire detection and alarm system: a check that the system, as installed, agrees with its documents and with BS 5839-1:2025'
  };
  var extentMap = {
    'FA.1': isV3 ? _capFirst(_respText(r)) + ' — 100% of the new fire alarm system at the premises identified on this certificate.' : 'Design, installation and commissioning — 100% of the new fire alarm system at the premises identified on this certificate.',
    'FA.2':'Annual inspection and testing — 100% of the fire detection and alarm system including all detectors, sounders, control panel, and interconnections at the premises.',
    'FA.3': isV2 ? 'The new fire detection and alarm system at the premises identified on this certificate, and the devices in the schedule that follows.' : 'Complete installation, commissioning and testing — 100% of the new fire detection and alarm system in accordance with BS 5839-1:2025.',
    'FA.4':'Periodic service, inspection and verification — 100% of the existing fire detection and alarm system at the premises identified on this certificate.',
    'FA.5':'Only the work described in this certificate, and the tests made after it. The parts of the system the work did not change are not certified by this certificate.',
    'FA.6': r.verScope === 'Part of the system'
      ? 'Part of the fire detection and alarm system at the premises identified on this certificate. The part is described under the scope of the verification.'
      : 'The whole fire detection and alarm system at the premises identified on this certificate.'
  };
  var purposeTxt = purposeMap[r.certType] || purposeMap['FA.2'];
  var extentTxt  = extentMap[r.certType]  || extentMap['FA.2'];

  // ── Page 1 ────────────────────────────────────────────────────────────────
  var totalPages = isV2 ? (r.changeOfOrg === 'yes' ? 7 : 6) : (isComm ? (r.changeOfOrg === 'yes' ? 5 : 4) : 4);

  var nextInspFormatted = '';
  if (r.nextInspDate) {
    try {
      var _nip = r.nextInspDate.split('/');
      if (_nip.length === 3) nextInspFormatted = new Date(parseInt(_nip[2]), parseInt(_nip[1])-1, parseInt(_nip[0])).toLocaleDateString('en-GB', {day:'numeric',month:'long',year:'numeric'});
    } catch(e2) {}
    if (!nextInspFormatted) nextInspFormatted = r.nextInspDate;
  }

  var premName = _esc(r.premisesName||'');
  var premAddrLines = premAddr.map(function(l){return _esc(l);}).join('<br>');
  var premType = _esc(r.premisesType||'');
  var clientName = _esc(r.clientName||'—');
  var clientAddrLines = clientAddr.map(function(l){return _esc(l);}).join('<br>');

  // Page 1 body summary fields
  var p1Fields = '';
  if (!isComm) {
    if (r.sysCategory)   p1Fields += _field('Category', r.sysCategory.split(' — ')[0]);
    if (r.sysGrade)      p1Fields += _field('Grade', r.sysGrade.split(' — ')[0]);
    if (r.sysPowerSupply)p1Fields += _field('Power Supply', r.sysPowerSupply);
    if (r.sysInterlinkMethod) p1Fields += _field('Interlink Method', r.sysInterlinkMethod);
    else if (r.sysInterlinked) p1Fields += _field('Interlinked', r.sysInterlinked);
    if (r.prevServiceDate) p1Fields += _field('Previous Service Date', r.prevServiceDate);
    if (r.certType === 'FA.2' && r.prevReportRef) p1Fields += _field('Previous Report Reference', r.prevReportRef);
  } else {
    if (r.sysCategory)   p1Fields += _field('System Category', r.sysCategory);
    if (r.sysCommType)   p1Fields += _field('System Type', r.sysCommType);
    if (r.sysZones)      p1Fields += _field('Zones', r.sysZones);
    if (r.falseAlarmAction && !isV2) p1Fields += _field('False alarm action', r.falseAlarmAction);
  }

  // If odd number of auto-placed fields, insert invisible spacer so the grid fills both columns
  if (!isV2 && ((p1Fields.match(/<div class="f">/g)||[]).length) % 2 !== 0) {
    p1Fields += '<div class="f" style="border:none;padding:0;margin:0"></div>';
  }
  if (isComm && r.areasProtected && !isV2) {   // the new layout prints the areas under "Extent of installation covered"
    p1Fields += '<div class="f" style="grid-column:1/-1"><div class="fl">Areas protected</div><div class="fv" style="font-weight:500;line-height:1.5">'+_esc(r.areasProtected)+'</div></div>';
  }
  // The outcome line uses the same word as the banner. The failed-device count is only quoted when there is one.
  var _p1OutCol = sat ? '#16a34a' : (attn ? '#a16207' : '#c01818');
  var _p1OutTxt = sat ? '&#10003; System Satisfactory'
    : (attn ? '&#9651; Requires attention' : '&#9888; Unsatisfactory')
      + (devFail > 0 ? ' &mdash; '+devFail+' device'+(devFail===1?'':'s')+' failed' : ((r.defects||[]).length ? ' &mdash; see defects and recommendations' : ''));
  if (!isV2) p1Fields += '<div class="f" style="grid-column:1/-1"><div class="fl">Outcome</div><div class="fv" style="color:'+_p1OutCol+'">'+_p1OutTxt+'</div></div>';   // the new layout leaves it out: the banner above says it
  var noteBox = isComm && !isV2 && r.sysAge && parseInt(r.sysAge, 10) >= 10
    ? '<div style="margin-top:12px;padding:9px 12px;background:#fff8e6;border-left:4px solid #d08a00;border-radius:0 4px 4px 0;font-size:11.5px"><span style="font-weight:700;color:#7a5000">System age notice:</span> <span style="color:#3d3d3d">This system has been installed for <b>'+_esc(r.sysAge)+'&thinsp;years</b>. Systems 10 or more years old may require an end-of-life review and consideration of upgrade.</span></div>'
    : '';

  // The top of the first page (reference bar, company, title, client, property and engineer) is the same on every type, so FA.5 and FA.6 use it too
  var page1Head = '<div class="cert-page">'
    +'<div class="cert-top-strip"></div>'
    +'<div class="ch-ref-bar"><div class="ch-date">Date of Issue: '+tDate+'</div><div class="ch-ref">Cert Ref No. '+ref+'</div></div>'
    +'<div class="ch">'
      +'<div class="ch-top-row">'
        +'<div class="ch-logo-row">'
          +elLogo
          +'<div style="flex:1;min-width:0">'
          +'<div class="ch-company">'+coName+'</div>'
          +'<div class="ch-company-sub">'
          +(companyAddr?coAddr:'')
          +(companyAddr&&(coTel||companyEmail)?'&nbsp;&bull;&nbsp;':'')
          +(coTel?'<a href="tel:'+coTel.replace(/\s/g,'')+'">'+coTel+'</a>':'')
          +(coTel&&companyEmail?'&nbsp;&bull;&nbsp;':'')
          +(companyEmail?'<a href="mailto:'+coEmail+'">'+coEmail+'</a>':'')
          +'</div>'
          +'</div>'
        +'</div>'
        +bodyBadge
      +'</div>'
      +'<div class="ch-title-row">'
        +'<div class="ch-cert-eyebrow">'+_esc(typeKicker)+'</div>'
        +'<div class="ch-cert-title">'+_esc(typeTitle)+'</div>'
        +'<div class="ch-cert-std">'+_esc(stdLabel)+'</div>'
      +'</div>'
    +'</div>'
    // Address panel: LEFT = Client/Landlord + Property (split); RIGHT = Engineer
    +'<div class="addr-panel">'
      +'<div class="addr-col addr-col-left" style="padding:0">'
        +'<div style="display:flex;height:100%">'
          +'<div style="flex:1;padding:12px 14px 16px 28px;border-right:1px solid #e2d4d4">'
            +'<div class="addr-col-label">Landlord / Client</div>'
            +(clientName!=='—'?'<div class="addr-name">'+clientName+'</div>':'')
            +(clientAddrLines?'<div class="addr-line">'+clientAddrLines+'</div>':'')
            +(r.responsiblePerson&&r.responsiblePerson!==r.clientName?'<div class="addr-sub" style="margin-top:5px">Resp: '+_esc(r.responsiblePerson)+(r.responsiblePersonTitle?' ('+_esc(r.responsiblePersonTitle)+')':'')+(r.responsiblePersonTel?' · '+_esc(r.responsiblePersonTel):'')+'</div>':'')
            +(clientName==='—'&&!clientAddrLines?'<div style="color:#9a948e;font-size:12px;margin-top:4px">—</div>':'')
          +'</div>'
          +'<div style="flex:1;padding:12px 24px 16px 14px">'
            +'<div class="addr-col-label">Property</div>'
            +(premName?'<div class="addr-name">'+premName+'</div>':'')
            +(premAddrLines?'<div class="addr-line">'+premAddrLines+'</div>':'')
            +(premType?'<div class="addr-sub" style="margin-top:5px">'+premType+'</div>':'')
            +(!premName&&!premAddrLines?'<div style="color:#9a948e;font-size:12px;margin-top:4px">—</div>':'')
          +'</div>'
        +'</div>'
      +'</div>'
      +'<div class="addr-col">'
        +'<div class="addr-col-label">Issued By</div>'
        +'<div style="margin-bottom:6px">'
          +'<div class="addr-engineer-name">'+eng+'</div>'
          +'<div class="addr-line">'+(engPos?engPos+'<br>':'')+coName+'</div>'
        +'</div>'
        +(coTel?'<div class="addr-detail-row"><span class="addr-detail-lbl">Tel:</span><span class="addr-detail-val">'+coTel+'</span></div>':'')
        +(companyEmail?'<div class="addr-detail-row"><span class="addr-detail-lbl">Email:</span><span class="addr-detail-val">'+coEmail+'</span></div>':'')
      +'</div>'
    +'</div>';
  var page1 = page1Head
    // Purpose panel
    +'<div class="purp-panel">'
      +'<div class="purp-col purp-col-left">'
        +'<div class="purp-label">Purpose of Certificate</div>'
        +'<div class="purp-row"><div class="purp-check purp-check-on"><span class="purp-tick">&#10003;</span></div><div class="purp-text purp-text-on">'+_esc(purposeTxt)+'</div></div>'
      +'</div>'
      +'<div class="purp-col">'
        +(isComm
          ? '<div class="purp-label">Extent of Installation Covered</div><div class="purp-extent">'+_esc(extentTxt)+'</div>'
            +(isV2 && r.areasProtected ? '<div class="purp-label" style="margin-top:10px">Areas Protected</div><div class="purp-extent">'+_esc(r.areasProtected)+'</div>' : '')
            +(r.agreedLimitations ? '<div class="purp-label" style="margin-top:10px">Agreed Limitations &amp; With Whom</div><div class="purp-extent">'+_esc(r.agreedLimitations)+'</div>' : '')
          : '<div class="purp-label">Extent of System Covered by this Certificate</div><div class="purp-extent">'+_esc(extentTxt)+'</div>'
            +(isV3 && r.areasProtected ? '<div class="purp-label" style="margin-top:10px">Areas Protected</div><div class="purp-extent">'+_esc(r.areasProtected)+'</div>' : '')
        )
      +'</div>'
    +'</div>'
    // Commercial-only: Variations + Reference docs
    +(isComm && (r.departuresNotes || isV2 || isV3) ? '<div style="border-top:1px solid #e2d4d4;padding:9px 28px 10px"><div class="purp-label">Variations from BS 5839-1:2025</div><div class="purp-extent">'+_esc(isV3 ? _varPlain(r, true) : (r.departuresNotes || 'None'))+'</div></div>' : '')
    +(isComm && (r.prevReportRef||r.otherRefDocs) ? '<div style="border-top:1px solid #e2d4d4;padding:9px 28px 10px;display:grid;grid-template-columns:1fr 1fr;gap:0 20px"><div>'+(r.prevReportRef ? '<div class="purp-label">Previous Report Reference</div><div class="purp-extent">'+_esc(r.prevReportRef)+'</div>' : '')+'</div><div>'+(r.otherRefDocs ? '<div class="purp-label">Other Reference Documents</div><div class="purp-extent">'+_esc(r.otherRefDocs)+'</div>' : '')+'</div></div>' : '')
    // Outcome band
    +'<div class="outcome-band" style="background:'+obBg+';border-top:1px solid #e08830;border-bottom:1px solid #e08830">'+obText+'</div>'
    // Body
    +'<div class="cb">'
      +'<div class="sec-head">System Summary</div>'
      +(_hasDetList || devTotal > 0 || devTested > 0
        ? '<div class="stats-bar">'
          +'<div class="stat-cell"><span class="stat-num">'+devTotal+'</span><span class="stat-lbl">Devices</span></div>'
          +'<div class="stat-cell"><span class="stat-num">'+devTested+'</span><span class="stat-lbl">Tested</span></div>'
          +'<div class="stat-cell stat-pass"><span class="stat-num">'+devPass+'</span><span class="stat-lbl">Passed</span></div>'
          +'<div class="stat-cell stat-fail"><span class="stat-num">'+devFail+'</span><span class="stat-lbl">Failed</span></div>'
          +(devTotal > 0 ? '<div class="stat-cell"><span class="stat-num">'+devPct+'%</span><span class="stat-lbl">Tested</span></div>' : '')
          +(isComm && !isV2 && r.falseAlarms12m !== '' && r.falseAlarms12m !== null && r.falseAlarms12m !== undefined
            ? '<div class="stat-cell stat-warn"><span class="stat-num">'+_esc(String(r.falseAlarms12m))+'</span><span class="stat-lbl">False Alarms (12m)</span></div>'
            : '')
          +'</div>'
        : '')
      +(nextInspFormatted
        ?'<div style="display:flex;align-items:center;justify-content:space-between;background:#fff0ee;border:1.5px solid #c01818;border-radius:4px;padding:11px 16px;margin-bottom:14px">'
          +'<div>'
            +'<div style="font-size:9px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#7a1010;margin-bottom:2px">'+(isV2?'First Service Due':'Next Inspection Due')+'</div>'
            +'<div style="font-size:11px;color:#5a3a3a">'+(isComm?(isV2?'Servicing is counted from the date of acceptance. The first service is due about this date; a visit up to one month either side is acceptable.':'Next service due about this date. A visit up to one month either side is acceptable.'):'Next annual inspection due on or before this date.')+'</div>'
          +'</div>'
          +'<div style="text-align:right;flex-shrink:0;margin-left:20px">'
            +'<div style="font-size:18px;font-weight:800;color:#c01818;white-space:nowrap">'+_esc(nextInspFormatted)+'</div>'
            +(r.nextInspInterval?'<div style="font-size:10px;color:#7a1010;font-weight:600;margin-top:2px">'+_esc(r.nextInspInterval)+' interval</div>':'')
          +'</div>'
        +'</div>'
        :'')
      +(p1Fields?'<div class="fg"'+(isV2?' style="grid-template-columns:1fr 1fr 1fr"':'')+'>'+p1Fields+'</div>':'')
      +noteBox
      +(r.sysOperational?'<div style="margin-top:10px;padding:8px 12px;border-radius:4px;font-size:11.5px;display:flex;align-items:center;gap:10px;'+(r.sysOperational==='Yes'?'background:#f0faf4;border:1.5px solid #4ade80;':'background:#fff0ee;border:1.5px solid #c01818;')+'"><span style="font-weight:700;color:'+(r.sysOperational==='Yes'?'#166534':'#7a1010')+';font-size:13px">'+(r.sysOperational==='Yes'?'&#10003;':'&#9888;')+' System operational at leaving:</span> <span style="color:#1c1010;font-weight:600">'+_esc(r.sysOperational)+'</span></div>':'')
    +'</div>'
    +footer(r.premisesName||premAddr[0]||company, 1, totalPages)
  +'</div>';

  // ── Page 2 ────────────────────────────────────────────────────────────────
  var page2 = '<div class="cert-page">'
    +contHead('Schedule of Devices & Test Results', 2, totalPages)
    +'<div class="cb">'
      +((r.detectors||[]).length?'<div class="sec-head">Schedule of Detectors &amp; Devices</div><table class="ltbl'+(noBatCol?' ltbl-last-wrap':'')+'"><thead><tr>'+detHeaders+'</tr></thead><tbody>'+detRows+'</tbody></table>':'')
      +'<div class="sec-head" style="margin-top:14px">Test Results</div>'
      +'<table class="ltbl"><thead><tr><th>Test</th><th>Result</th></tr></thead><tbody>'+(testRows||'<tr><td colspan="2" style="color:#9a948e;font-style:italic">No test results recorded</td></tr>')+'</tbody></table>'
      +alarmRecHtml
      +(r.tZoneResistances?function(){var lines=r.tZoneResistances.trim().split('\n').filter(function(l){return l.trim();});if(!lines.length)return '';return '<div class="sec-head" style="margin-top:14px">Zone Resistance Readings</div><table class="ltbl"><thead><tr><th>Zone</th><th>Resistance</th></tr></thead><tbody>'+lines.map(function(l){var m=l.match(/^(.+?)[:–\-]\s*(.+)$/);if(m)return '<tr><td>'+_esc(m[1].trim())+'</td><td>'+_esc(m[2].trim())+'</td></tr>';return '<tr><td colspan="2">'+_esc(l)+'</td></tr>';}).join('')+'</tbody></table>';}():'')
      +(isComm&&!isV2?function(){if(!r.annexGChecks||!Object.keys(r.annexGChecks).length)return '';var chks=r.annexGChecks;var _AG=[['Control Equipment',[['ctrl_panel','Control panel — all indicators operational'],['fault_log','Fault log reviewed and entries noted'],['weekly_log','Weekly test log reviewed and up to date']]],['Power Supply',[['mains_supply','Mains supply confirmed operational'],['bat_inspect','Battery terminals and connections inspected'],['bat_voltage','Battery voltage measured and recorded'],['standby_dur','Standby battery duration test satisfactory']]],['Detection',[['call_pts','Manual call points tested (all or rotation)'],['det_rotation','Detectors tested on rotation basis per schedule'],['beam_det','Beam detectors aligned and tested (if installed)'],['aspirating','Aspirating detection system tested (if installed)']]],['Warning Devices',[['sounders','All sounders tested — dB levels adequate'],['visual_alarms','Visual alarm devices tested and operational']]],['Ancillary Functions',[['zone_iso','Zone isolation tested and restored'],['fault_sim','Fault simulation tested and cleared'],['remote_mon','Remote monitoring / receiving centre checked']]],['Documentation',[['drawings','As-installed drawings present and up to date'],['cause_effect','Cause and effect documentation available'],['log_book','Log book available with entries up to date'],['repair_arr','24-hour emergency callout arrangements confirmed']]]];var rows='';_AG.forEach(function(sec){var secRows=sec[1].filter(function(item){return chks[item[0]];}).map(function(item){var v=chks[item[0]];var pill=v==='PASS'?'<span class="ppill">Pass</span>':v==='FAIL'?'<span class="fpill">Fail</span>':v==='N/A'?'<span class="napill">N/A</span>':_esc(v);return '<tr><td>'+_esc(item[1])+'</td><td style="text-align:right">'+pill+'</td></tr>';});if(!secRows.length)return;rows+='<tr><td colspan="2" style="background:#f9eaea;font-weight:700;font-size:10.5px;padding:5px 10px;color:#7a1010;letter-spacing:.04em;text-transform:uppercase">'+_esc(sec[0])+'</td></tr>';rows+=secRows.join('');});if(!rows)return '';return '<div class="sec-head" style="margin-top:14px">Annex G Inspection Checklist</div><table class="ltbl"><thead><tr><th>Inspection item</th><th>Result</th></tr></thead><tbody>'+rows+'</tbody></table>';}():'')
      +(r.inspLimitations?'<div style="margin-top:10px;padding:8px 10px;background:#f8f5ef;border-left:3px solid #c9b87a;border-radius:0 4px 4px 0"><div style="font-size:9.5px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#7a6a3a;margin-bottom:3px">Limitations of inspection</div><div style="font-size:11px;line-height:1.5;color:#3d3d3d">'+_esc(r.inspLimitations)+'</div></div>':'')
      +faChecksHtml
    +'</div>'
    +footer(r.premisesName||premAddr[0]||company, 2, totalPages)
  +'</div>';

  // ── Page 3 ────────────────────────────────────────────────────────────────
  var declText = (isV3 && r.certType==='FA.1')
    ? 'I, the undersigned, being the competent person responsible for the '+_respText(r)+' of the fire alarm system described in this certificate, declare that the work for which I am responsible has been carried out in accordance with '+stdLabel.split(' ·')[0]+', except for the variations stated in this certificate, and the system was found '+foundText+' on the date of issue.'
    : r.certType==='FA.1'||r.certType==='FA.3'
    ? 'I, the undersigned, being the competent person responsible for the installation described in this certificate, declare that the fire alarm system has been installed, commissioned and tested in accordance with '+stdLabel.split(' ·')[0]+', and was found '+foundText+' on the date of issue.'
    : 'I, the undersigned, being the competent person who carried out the inspection and testing described in this certificate, declare that the fire alarm system has been inspected and tested in accordance with '+stdLabel.split(' ·')[0]+', and was found '+foundText+' on the date of issue.';

  // Printed at the foot of the declaration, after any sentence typed in Settings
  var _scopeNote = (r.certType === 'FA.1' || r.certType === 'FA.3') ? ' Each signatory is responsible only for the work stated on the certificate they sign.' : '';
  var liabilityNoteHtml = '<div style="font-size:10px;color:#7a7a8a;border-top:1px solid #e2d4d4;padding:7px 10px;margin-top:4px;line-height:1.5;font-style:italic">'+(liabilityStatement ? _esc(liabilityStatement)+' ' : '')+_esc(_DEFAULT_NOTE + _scopeNote)+'</div>';
  var satJustHtml = reasonShown
    ? '<div style="background:#fef2f2;border:1px solid #fca5a5;border-radius:4px;padding:9px 11px;margin-bottom:10px;font-size:11px;line-height:1.6"><strong style="color:#7a1010">'+((isV2 || isExtVer) ? 'Reason for a Satisfactory outcome with items recorded as failed or not tested:' : 'Override justification (Satisfactory with recorded failures):')+'</strong> '+_esc(r.satJustification)+'</div>'
    : '';
  var _declPageNo = isComm ? 3 : 4;
  var page3 = '<div class="cert-page">'
    +contHead(isV2 ? 'System Details, Interfaces & Defects' : 'Declaration & Sign-off', _declPageNo, totalPages)
    +'<div class="cb">'
      +(sysDetailCells?'<div class="sec-head">System Details</div><div class="fg">'+sysDetailCells+'</div>':'')
      +falseRateHtml
      +ifacesHtml
      +serviceHistoryHtml
      +carriedDefHtml
      +(r.prevDefectsResolved?'<div style="margin:8px 0 10px;padding:7px 12px;background:#faf7f2;border-left:3px solid #c9b87a;border-radius:0 4px 4px 0;font-size:11.5px"><span style="font-weight:700;color:#5a4a2a">Previous defects status:</span> <span style="color:#1c1010">'+_esc(r.prevDefectsResolved)+'</span></div>':'')
      +defectsHtml
      +(isV2 ? satJustHtml : '')
      +(isV2 ? '' : (''
      +varHtmlDom+respNoteHtml
      +'<div class="sec-head" style="margin-top:14px">Competent Person Declaration</div>'
      +'<div style="border:1px solid #e2d4d4;border-radius:4px;overflow:hidden;font-size:11.5px;margin-bottom:14px">'
        +'<div style="display:flex;border-bottom:1px solid #e2d4d4">'
          +'<div style="padding:7px 10px;background:#f8f0ee;font-weight:700;font-size:11.5px;width:38%;border-right:1px solid #e2d4d4;flex-shrink:0">Trading Title</div>'
          +'<div style="padding:7px 10px;font-weight:600;color:#1c1010;flex:1">'+coName+'</div>'
        +'</div>'
        +(companyAddr?'<div style="display:flex;border-bottom:1px solid #e2d4d4">'
          +'<div style="padding:7px 10px;background:#f8f0ee;font-weight:700;font-size:11.5px;width:38%;border-right:1px solid #e2d4d4;flex-shrink:0">Contractor Address</div>'
          +'<div style="padding:7px 10px;color:#1c1010;flex:1">'+_esc(companyAddr)+'</div>'
          +'</div>':'')
        +'<div style="padding:9px 10px;border-bottom:1px solid #e2d4d4;color:#3a2a2a;line-height:1.6;font-size:11px">'+_esc(declText)+'</div>'
        +'<div style="display:flex">'
          +'<div style="flex:1;border-right:1px solid #e2d4d4">'
            +'<div style="display:flex;border-bottom:1px solid #e2d4d4">'
              +'<div style="padding:10px 10px;background:#f8f0ee;font-weight:700;font-size:11.5px;width:38%;border-right:1px solid #e2d4d4;flex-shrink:0">Name</div>'
              +'<div style="padding:10px 10px;flex:1;font-size:14px;font-weight:700;color:#1c1010">'+eng+'</div>'
            +'</div>'
            +'<div style="display:flex;border-bottom:1px solid #e2d4d4">'
              +'<div style="padding:7px 10px;background:#f8f0ee;font-weight:700;font-size:11.5px;width:38%;border-right:1px solid #e2d4d4;flex-shrink:0">Post</div>'
              +'<div style="padding:7px 10px;flex:1">'+engPos+'</div>'
            +'</div>'
            +(niceicNo?'<div style="display:flex;border-bottom:1px solid #e2d4d4"><div style="padding:7px 10px;background:#f8f0ee;font-weight:700;font-size:11.5px;width:38%;border-right:1px solid #e2d4d4;flex-shrink:0">NICEIC No.</div><div style="padding:7px 10px;flex:1">'+_esc(niceicNo)+'</div></div>':'')
            +(bafeRegNo?'<div style="display:flex;border-bottom:1px solid #e2d4d4"><div style="padding:7px 10px;background:#f8f0ee;font-weight:700;font-size:11.5px;width:38%;border-right:1px solid #e2d4d4;flex-shrink:0">BAFE No.</div><div style="padding:7px 10px;flex:1">'+_esc(bafeRegNo)+'</div></div>':'')
            +(engineerRegNo?'<div style="display:flex;border-bottom:1px solid #e2d4d4"><div style="padding:7px 10px;background:#f8f0ee;font-weight:700;font-size:11.5px;width:38%;border-right:1px solid #e2d4d4;flex-shrink:0">Reg. / Ref. No.</div><div style="padding:7px 10px;flex:1">'+_esc(engineerRegNo)+'</div></div>':'')
            +'<div style="display:flex">'
              +'<div style="padding:7px 10px;background:#f8f0ee;font-weight:700;font-size:11.5px;width:38%;border-right:1px solid #e2d4d4;flex-shrink:0">Date</div>'
              +'<div style="padding:7px 10px;flex:1">'+tDate+'</div>'
            +'</div>'
          +'</div>'
          +'<div style="flex:1;padding:10px;display:flex;flex-direction:column;justify-content:flex-end">'
            +'<div style="font-size:9px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#9a7858;margin-bottom:4px">Signature</div>'
            +sigImg
            +'<div style="border-bottom:1px solid #1c1010;margin-top:4px;min-height:30px"></div>'
            +'<div style="font-size:9px;color:#9a7858;margin-top:3px">For '+coName+(niceicNo?' · NICEIC '+_esc(niceicNo):'')+(bafeRegNo?' · BAFE '+_esc(bafeRegNo):'')+'</div>'
          +'</div>'
        +'</div>'
      +'</div>'
      +(r.certType==='FA.1'&&r.commEngName?'<div class="sec-head" style="margin-top:14px">Commissioning Engineer</div><div style="border:1px solid #e2d4d4;border-radius:4px;overflow:hidden;margin-bottom:14px;font-size:11px">'
        +'<div style="display:flex;border-bottom:1px solid #e2d4d4"><div style="padding:7px 10px;background:#f8f0ee;font-weight:700;font-size:11.5px;width:38%;border-right:1px solid #e2d4d4;flex-shrink:0">Commissioning Engineer</div><div style="padding:7px 10px;font-size:13px;font-weight:700;color:#1c1010;flex:1">'+_esc(r.commEngName)+'</div></div>'
        +(r.commEngQual?'<div style="display:flex;border-bottom:1px solid #e2d4d4"><div style="padding:7px 10px;background:#f8f0ee;font-weight:700;font-size:11.5px;width:38%;border-right:1px solid #e2d4d4;flex-shrink:0">Qualification</div><div style="padding:7px 10px;flex:1">'+_esc(r.commEngQual)+'</div></div>':'')
        +(r.commEngRegNo?'<div style="display:flex"><div style="padding:7px 10px;background:#f8f0ee;font-weight:700;font-size:11.5px;width:38%;border-right:1px solid #e2d4d4;flex-shrink:0">Reg. / Ref. No.</div><div style="padding:7px 10px;flex:1">'+_esc(r.commEngRegNo)+'</div></div>':'')
        +(r.commEngRegNo?'':'<div style="padding:7px 10px;color:#9a7858;font-style:italic">If commissioning was carried out by the same engineer as above, no separate record is required.</div>')
      +'</div>':'')
      +satJustHtml
      +(r.certType==='FA.1'?'<div style="border:1px solid #e2d4d4;border-radius:4px;overflow:hidden;margin-bottom:14px;display:flex;font-size:11px"><div style="padding:7px 10px;background:#f8f0ee;font-weight:700;font-size:11.5px;width:38%;border-right:1px solid #e2d4d4;flex-shrink:0">Operating instructions<br>provided to occupier</div><div style="padding:7px 10px;flex:1;font-weight:600;color:'+(r.annexFa2Checks&&r.annexFa2Checks['c06']==='PASS'?'#1a6b40':r.annexFa2Checks&&r.annexFa2Checks['c06']==='FAIL'?'#7a1010':'#555')+'">'+(r.annexFa2Checks&&r.annexFa2Checks['c06']==='PASS'?'&#10003; Yes':(r.annexFa2Checks&&r.annexFa2Checks['c06']==='FAIL'?'&#10007; No':(isV3&&r.instrGivenTo?'':'Not recorded')))+(isV3&&r.instrGivenTo?((r.annexFa2Checks&&(r.annexFa2Checks['c06']==='PASS'||r.annexFa2Checks['c06']==='FAIL'))?' &mdash; given to ':'Given to ')+_esc(r.instrGivenTo):'')+'</div></div>':'')
      +commTestHtml+instrHtml
      +tenantHtml
      ))
      +(isV2 ? '' : liabilityNoteHtml)
    +'</div>'
    +footer(r.premisesName||premAddr[0]||company, _declPageNo, totalPages)
  +'</div>';

  // ── Domestic: Page 3 — Schedule of Items Inspected ───────────────────────
  var domSchedPage = '';
  if (!isComm) {
    var _domSchedHtml = _buildSchedulePdf(_DOM_SCHED_PDF, r.scheduleItems);
    domSchedPage = '<div class="cert-page">'
      +contHead('Schedule of Items Inspected', 3, totalPages)
      +'<div class="cb">'
        +'<div class="sec-head">Schedule of Items Inspected</div>'
        +'<div style="font-size:10.5px;color:#5a3a3a;margin-bottom:10px;line-height:1.5">Result for each item: P = Pass, F = Fail, N/A = Not applicable or not installed.</div>'
        +_domSchedHtml
        +(r.scheduleNotes && r.scheduleNotes['_general'] ? '<div class="obs-box" style="margin-top:8px"><b>Schedule notes:</b> '+_esc(r.scheduleNotes['_general'])+'</div>' : '')
      +'</div>'
      +footer(r.premisesName||premAddr[0]||company, 3, totalPages)
    +'</div>';
  }

  // ── Page 4: Schedule of Items Inspected (commercial only) ───────────────────
  var page4 = '';
  if (isComm) {
    var _comSchedHtml = _buildSchedulePdf(isV2 ? (isV3 ? COM_COMMISSIONING_ITEMS_V3 : COM_COMMISSIONING_ITEMS) : (isV3 ? COM_SERVICING_ITEMS_V3 : _COM_SCHED_PDF), r.scheduleItems);
    page4 = '<div class="cert-page">'
      +contHead(isV2 ? 'Commissioning Checklist' : 'Schedule of Items Inspected', 4, totalPages)
      +'<div class="cb">'
        +'<div class="sec-head">'+(isV2 ? 'Commissioning Checklist' : 'Schedule of Items Inspected')+'</div>'
        +'<div style="font-size:10.5px;color:#5a3a3a;margin-bottom:10px;line-height:1.5">Result for each item: P = Pass, F = Fail, N/A = Not applicable or not installed.</div>'
        +_comSchedHtml
        +(r.scheduleNotes && r.scheduleNotes['_general'] ? '<div class="obs-box" style="margin-top:8px"><b>Schedule notes:</b> '+_esc(r.scheduleNotes['_general'])+'</div>' : '')
      +'</div>'
      +footer(r.premisesName||premAddr[0]||company, 4, totalPages)
    +'</div>';
  }

  // ── New FA.3 (formV 2): four separate certificates ───────────────────────
  // Design, Installation, Commissioning and Acceptance. Each is one bordered block, so the page splitter keeps it whole.
  // The sentences are written for this app. They should be checked against the model certificates in BS 5839-1:2025 Annex G.
  var certPages = '';
  if (isV2) {
    var _dateRaw = r.testDate || issued;
    // A box signed by a named person other than the engineer used to print no date. On a signature-step certificate it prints the date of its own stage (the design date,
    // the date installation was completed, the date of commissioning), else the date of the certificate. The engineer's own boxes print the date of the certificate, as before.
    var _otherDate = function(stage) { return _sigsOn ? (String(stage || '').trim() || _dateRaw) : ''; };
    var _cLbl = 'padding:6px 10px;background:#f8f0ee;font-weight:700;font-size:11px;width:38%;border-right:1px solid #e2d4d4;flex-shrink:0';
    var _cVal = 'padding:6px 10px;flex:1;font-size:11px;color:#1c1010;line-height:1.45';
    var _cRow = function(lbl, val) {
      if (val === undefined || val === null || String(val).trim() === '') return '';
      return '<div style="display:flex;border-bottom:1px solid #e2d4d4"><div style="'+_cLbl+'">'+_esc(lbl)+'</div><div style="'+_cVal+'">'+_esc(val)+'</div></div>';
    };
    var _cRowHtml = function(lbl, html) {
      return '<div style="display:flex;border-bottom:1px solid #e2d4d4"><div style="'+_cLbl+'">'+_esc(lbl)+'</div><div style="'+_cVal+'">'+html+'</div></div>';
    };
    var _vars = isV3 ? _varPlain(r, true) : (r.departuresNotes ? r.departuresNotes : 'None');
    var _ownRegs = [['NICEIC No.', niceicNo], ['BAFE No.', bafeRegNo], ['Reg. / Ref. No.', engineerRegNo]];
    var _forCo = 'For ' + company + (niceicNo ? ' · NICEIC ' + niceicNo : '') + (bafeRegNo ? ' · BAFE ' + bafeRegNo : '');
    // Certificates made with the signature step (sigV): the rows of Name / Post / registration / Date share the height of the signature box, so there is no
    // empty strip under Date, and the text sits in the middle of its row. Older certificates are drawn as they always were (the code just below).
    var _signSheet = function(s) {
      var _mid = ';display:flex;align-items:center';
      var _row = function(lbl, valStyle, valHtml, last) {
        return '<div style="display:flex;flex:1'+(last ? '' : ';border-bottom:1px solid #e2d4d4')+'"><div style="'+_cLbl+_mid+'">'+_esc(lbl)+'</div><div style="'+valStyle+_mid+'">'+valHtml+'</div></div>';
      };
      var regs = (s.regs || []).filter(function(x) { return x[1] !== undefined && x[1] !== null && String(x[1]).trim() !== ''; });
      var rows = _row('Name', 'padding:8px 10px;flex:1;font-size:13px;font-weight:700;color:#1c1010;min-height:30px', _esc(s.name||''), false)
        + _row(s.postLabel||'Post', _cVal+';min-height:26px', _esc(s.post||''), false)
        + regs.map(function(x) { return _row(x[0], _cVal, _esc(x[1]), false); }).join('')
        + _row('Date', _cVal+';min-height:26px', _esc(s.date||''), true);
      return '<div style="display:flex">'
        +'<div style="flex:1;border-right:1px solid #e2d4d4;display:flex;flex-direction:column">'+rows+'</div>'
        +'<div style="flex:1;padding:10px;display:flex;flex-direction:column;justify-content:flex-end">'
          +'<div style="font-size:9px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#9a7858;margin-bottom:4px">Signature</div>'
          +(s.slot === 'eng' ? sigImg : _slotImg(s.slot, s.slot === 'accept' ? 44 : 36, s.slot === 'accept' ? 160 : 120))
          +'<div style="border-bottom:1px solid #1c1010;margin-top:4px;min-height:30px"></div>'
          +(s.forLine ? '<div style="font-size:9px;color:#9a7858;margin-top:3px">'+_esc(s.forLine)+'</div>' : '')
        +'</div>'
      +'</div>';
    };
    var _sign = function(s) {
      if (_sigsOn) return _signSheet(s);
      var regRows = (s.regs || []).map(function(x) { return _cRow(x[0], x[1]); }).join('');
      return '<div style="display:flex">'
        +'<div style="flex:1;border-right:1px solid #e2d4d4">'
          +'<div style="display:flex;border-bottom:1px solid #e2d4d4"><div style="'+_cLbl+'">Name</div><div style="padding:8px 10px;flex:1;font-size:13px;font-weight:700;color:#1c1010;min-height:30px">'+_esc(s.name||'')+'</div></div>'
          +'<div style="display:flex;border-bottom:1px solid #e2d4d4"><div style="'+_cLbl+'">'+_esc(s.postLabel||'Post')+'</div><div style="'+_cVal+';min-height:26px">'+_esc(s.post||'')+'</div></div>'
          +regRows
          +'<div style="display:flex"><div style="'+_cLbl+'">Date</div><div style="'+_cVal+';min-height:26px">'+_esc(s.date||'')+'</div></div>'
        +'</div>'
        +'<div style="flex:1;padding:10px;display:flex;flex-direction:column;justify-content:flex-end">'
          +'<div style="font-size:9px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#9a7858;margin-bottom:4px">Signature</div>'
          +(_sigsOn ? (s.slot === 'eng' ? sigImg : _slotImg(s.slot, s.slot === 'accept' ? 44 : 36, s.slot === 'accept' ? 160 : 120)) : (s.img ? sigImg : ''))
          +'<div style="border-bottom:1px solid #1c1010;margin-top:4px;min-height:30px"></div>'
          +(s.forLine ? '<div style="font-size:9px;color:#9a7858;margin-top:3px">'+_esc(s.forLine)+'</div>' : '')
        +'</div>'
      +'</div>';
    };
    var _certBox = function(n, title, statement, rows, signHtml) {
      return '<div style="border:1.5px solid #c9b0a8;border-radius:5px;overflow:hidden;margin-bottom:16px">'
        +'<div style="background:linear-gradient(90deg,#7a1010,#c01818 60%,#e08830);color:#f8edcc;padding:8px 12px;font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase">Certificate '+n+' of 4 &mdash; '+_esc(title)+'</div>'
        +'<div style="padding:9px 12px;border-bottom:1px solid #e2d4d4;color:#3a2a2a;line-height:1.6;font-size:11px;background:#fdfaf8">'+_esc(statement)+'</div>'
        +rows+signHtml
      +'</div>';
    };

    var _panelFull = [r.sysPanelMake, r.sysPanelModel].filter(Boolean).join(' ')
      + (r.sysPanelSerial ? ' · serial ' + r.sysPanelSerial : '') + (r.sysPanelFirmware ? ' · firmware ' + r.sysPanelFirmware : '');
    var _typeCounts = {};
    (r.detectors || []).forEach(function(d) { var t = d.type || 'Device'; _typeCounts[t] = (_typeCounts[t] || 0) + 1; });
    var _devSummary = Object.keys(_typeCounts).map(function(t) { return _typeCounts[t] + ' × ' + t; }).join(', ');
    var _catBasis = [r.sysCategoryRiskAssessment, r.fraRef, r.fraDate ? '(' + r.fraDate + ')' : ''].filter(function(x) { return x && x !== 'N/A'; }).join(' ');

    // 1. Design
    var _designOwn = !r.designerName || r.designerName === r.engineerName;
    var cert1 = r.designBy === 'others'
      ? _certBox(1, 'Design', company + ' did not design this system and does not certify the design. The design was carried out by the organisation named below.',
          '<div style="margin-bottom:-1px">'
            + _cRow('Designed by', r.designOrgName) + _cRow('Designer', r.designerName)
            + _cRow('Design certificate reference', r.designCertRef) + _cRow('Date of design certificate', r.designDate)
            + _cRow('System category', r.sysCategory) + _cRow('Areas protected', r.areasProtected)
          + '</div>', '')
      : _certBox(1, 'Design', 'I, the undersigned, being the person responsible for the design of the fire detection and alarm system described in this certificate, certify that the design has been prepared in accordance with BS 5839-1:2025, except for the variations stated below.',
          _cRow('Designed by', company) + _cRow('System category', r.sysCategory) + _cRow('Category decided by', _catBasis)
            + _cRow('Areas protected', r.areasProtected) + _cRow('Design / drawing reference', r.designRef || r.sysDrawingRef)
            + _cRow('Variations from BS 5839-1:2025', _vars),
          _sign({ name: r.designerName || r.engineerName, post: r.designerQual || r.engineerQual || 'Fire Alarm Engineer',
                  regs: _designOwn ? _ownRegs : [['Reg. / Ref. No.', r.designerRegNo]], date: _designOwn ? _dateRaw : _otherDate(r.designDate), img: _designOwn, slot: _designOwn ? 'eng' : 'design', forLine: _forCo }));

    // 2. Installation
    var _instOwn = !r.installerName || r.installerName === r.engineerName;
    var cert2 = r.installBy === 'others'
      ? _certBox(2, 'Installation', company + ' did not install this system and does not certify the installation. The installation was carried out by the organisation named below.',
          '<div style="margin-bottom:-1px">'
            + _cRow('Installed by', r.installOrgName) + _cRow('Installer', r.installerName)
            + _cRow('Installation certificate reference', r.installCertRef) + _cRow('Date installation completed', r.installDate)
          + '</div>', '')
      : _certBox(2, 'Installation', 'I, the undersigned, being the person responsible for the installation of the fire detection and alarm system described in this certificate, certify that the installation work for which I am responsible has been carried out in accordance with BS 5839-1:2025, except for the variations stated below.',
          _cRow('Installed by', company) + _cRow('Date installation completed', r.installDate) + _cRow('Control panel', _panelFull)
            + _cRow('Devices installed', devTotal ? devTotal + ' (' + _devSummary + ')' : '') + _cRow('Cable type', r.cableType)
            + _cRow('Variations from BS 5839-1:2025', _vars),
          _sign({ name: r.installerName || r.engineerName, post: r.installerQual || r.engineerQual || 'Fire Alarm Engineer',
                  regs: _instOwn ? _ownRegs : [['Reg. / Ref. No.', r.installerRegNo]], date: _instOwn ? _dateRaw : _otherDate(r.installDate), img: _instOwn, slot: _instOwn ? 'eng' : 'install', forLine: _forCo }));

    // 3. Commissioning
    var _ifLabels = { iface_door:'Door release holders / door closers', iface_aov:'Smoke ventilation / AOV', iface_hvac:'HVAC / air handling shutdown', iface_lift:'Lift recall interface', iface_access:'Access control system', iface_em_light:'Emergency lighting interface', iface_suppression:'Suppression / extinguishing system', iface_pa:'PA / voice alarm link', iface_refuge:'Disabled refuge alarm interface', iface_arc:'Remote monitoring / ARC' };
    var _ifs = r.interfaces || {};
    var _ifOk = Object.keys(_ifLabels).filter(function(k) { return _ifs[k] === 'Tested OK'; }).map(function(k) { return _ifLabels[k]; });
    var _ifOpen = Object.keys(_ifLabels).filter(function(k) { return _ifs[k] === 'Not Tested' || _ifs[k] === 'Fault Found'; })
      .map(function(k) { return _ifLabels[k] + ' — ' + _ifs[k].toLowerCase() + (_ifs[k + '_notes'] ? ' (' + _ifs[k + '_notes'] + ')' : ''); });
    var _commOwn = !r.commEngName || r.commEngName === r.engineerName;
    var _batText = [r.batType, r.batCapacityAh ? r.batCapacityAh + ' Ah' : '', r.batStandbyMa ? 'standby load ' + r.batStandbyMa + ' mA' : '', r.batAlarmMa ? 'alarm load ' + r.batAlarmMa + ' mA' : '', r.tBatDuration ? 'standby duration ' + r.tBatDuration : ''].filter(Boolean).join(' · ');
    var cert3 = _certBox(3, 'Commissioning', 'I, the undersigned, being the person responsible for the commissioning of the fire detection and alarm system described in this certificate, certify that the system has been commissioned and tested in accordance with BS 5839-1:2025, except for the variations stated below. The results of the tests are recorded in this certificate.',
      _cRow('Commissioned by', company) + _cRow('Date of commissioning', r.sysCommissionDate || _dateRaw) + _cRow('Control panel', _panelFull)
        + _cRow('Devices tested', devTotal ? devTested + ' of ' + devTotal + ' tested — ' + devPass + ' passed, ' + devFail + ' failed' : '')
        + _cRow('Interfaces tested', _ifOk.join(', '))
        + (_ifOpen.length ? _cRowHtml('Interfaces not tested, or with a fault', _ifOpen.map(function(t) { return _esc(t); }).join('<br>')) : '')
        + _cRow('Battery', _batText) + _cRow('Variations from BS 5839-1:2025', _vars),
      _sign({ name: r.commEngName || r.engineerName, post: r.commEngQual || r.engineerQual || 'Fire Alarm Engineer',
              regs: _commOwn ? _ownRegs : [['Reg. / Ref. No.', r.commEngRegNo]], date: _commOwn ? _dateRaw : _otherDate(r.sysCommissionDate), img: _commOwn, slot: _commOwn ? 'eng' : 'comm', forLine: _forCo }));

    // 4. Acceptance (signed by the client or their representative: a picture is printed only if they signed on the screen)
    var _docStat = r.handDocs || {};
    var _docRows = ACCEPT_DOCS.filter(function(d) {
      var v = _docStat[d[0]] || '';
      return !(isV4 && ACCEPT_OPTIONAL[d[0]] && v !== 'Supplied' && v !== 'To follow');   // optional paper, not supplied: no row at all
    }).map(function(d) {
      var v = _docStat[d[0]] || '';
      var pill = v === 'Supplied' ? '<span class="ppill">Supplied</span>' : v === 'To follow' ? '<span class="apill">To follow</span>' : v === 'N/A' ? '<span class="napill">N/A</span>' : '<span style="color:#9a7858;font-size:10px">Not recorded</span>';
      return '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:5px 10px;border-bottom:1px solid #ede0e0;font-size:11px"><span>'+_esc(d[1])+'</span>'+pill+'</div>';
    }).join('');
    var cert4 = _certBox(4, 'Acceptance', 'I, the undersigned, being the person authorised to accept the fire detection and alarm system on behalf of the client, confirm that the work described in this certificate has been completed and the system has been handed over to me, and I accept it on the date shown, subject to the notes below.',
      _cRow('Accepted on behalf of', r.clientName) + _cRow('Premises', [r.premisesName, premAddr.join(', ')].filter(Boolean).join(' — '))
        + '<div style="padding:6px 10px;font-size:9px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#7a1010;border-bottom:1px solid #e2d4d4;background:#f8f0ee">Documents handed over</div>'
        + _docRows + _cRow('Advice given to the responsible person', adviceTxt) + _cRow('Notes', r.acceptNotes),
      _sign({ name: r.acceptName, post: r.acceptPosition, regs: [], date: r.acceptDate, img: false, slot: 'accept', forLine: 'For ' + (r.clientName || 'the client') }));

    certPages = '<div class="cert-page">'
        +contHead('Certificates 1 & 2 — Design and Installation', 5, totalPages)
        +'<div class="cb">'+cert1+cert2+'</div>'
        +footer(r.premisesName||premAddr[0]||company, 5, totalPages)
      +'</div>'
      +'<div class="cert-page">'
        +contHead('Certificates 3 & 4 — Commissioning and Acceptance', 6, totalPages)
        +'<div class="cb">'+cert3+cert4+liabilityNoteHtml+'</div>'
        +footer(r.premisesName||premAddr[0]||company, 6, totalPages)
      +'</div>';
  }


  // ── FA.5 and FA.6: the extension / modification certificate and the verification certificate ──────────────
  // They have their own four pages. The top of the first page, the interfaces and defects tables, the Satisfactory reason, the closing note
  // and the signature picture are shared with the other types. Everything typed is escaped. The sentences are written for this app and
  // have to be checked against the BS 5839-1:2025 model certificates (Annex G) before they are relied on.
  var extAll = '';
  if (isExtVer) {
    var isExt = r.certType === 'FA.5';
    var _evItems = r.scheduleItems || {};
    var _evDefs = isExt ? EXT_CHECKS : VER_CHECKS;
    var _evKinds = Array.isArray(r.extKinds) ? r.extKinds : [];
    var _evPanel = [r.sysPanelMake, r.sysPanelModel].filter(Boolean).join(' ');
    var _evRef = r.sysExistingRef ? r.sysExistingRef + (r.sysExistingDate ? ' · ' + r.sysExistingDate : '') : '';
    var _evRows = function(list) {   // label / value rows, leaving out the ones with nothing in them
      var rows = list.filter(function(x) { return x && x[1] !== undefined && x[1] !== null && String(x[1]).trim() !== ''; });
      return rows.map(function(x, i) { return _lv(x[0], _esc(x[1]), i === rows.length - 1); }).join('');
    };

    // Devices
    var _evDevs = r.detectors || [];
    var _evCount = function(a) { return _evDevs.filter(function(d) { return d.action === a; }).length; };
    var _evPass = _evDevs.filter(function(d) { return d.result === 'PASS'; }).length;
    var _evFail = _evDevs.filter(function(d) { return d.result === 'FAIL'; }).length;
    var _evCell = function(n, lbl, cls) { return '<div class="stat-cell'+(cls ? ' '+cls : '')+'"><span class="stat-num">'+n+'</span><span class="stat-lbl">'+lbl+'</span></div>'; };
    var _evStats = _evDevs.length
      ? '<div class="stats-bar">'+_evCell(_evDevs.length, isExt ? 'Devices listed' : 'Devices tested')
        +(isExt ? ['Added','Replaced','Moved','Taken out'].map(function(a) { var n = _evCount(a); return n ? _evCell(n, a) : ''; }).join('') : '')
        +_evCell(_evPass, 'Passed', 'stat-pass')+_evCell(_evFail, 'Failed', 'stat-fail')+'</div>'
      : '';
    var _evHasM = _evDevs.some(function(d) { return d.model; }), _evHasS = _evDevs.some(function(d) { return d.serialNo; }), _evHasZ = _evDevs.some(function(d) { return d.zone; });
    var _evDevHead = '<th>#</th><th>Location</th><th>Device type</th>'+(isExt ? '<th>Action</th>' : '')+(_evHasM ? '<th>Make / Model</th>' : '')+(_evHasS ? '<th>Serial No.</th>' : '')+(_evHasZ ? '<th>Zone / Circuit</th>' : '')+'<th>'+(isExt ? 'Test result' : 'Result')+'</th>';
    var _evDevRows = _evDevs.map(function(d, i) {
      var res = d.result === 'PASS' ? '<span class="ppill">Pass</span>' : d.result === 'FAIL' ? '<span class="fpill">Fail</span>' : d.result === 'N/A' ? '<span class="napill">N/A</span>' : d.result === 'N/T' ? (d.action === 'Taken out' ? '—' : 'Not tested') : _esc(d.result || '—');
      return '<tr><td>'+(i+1)+'</td><td>'+_esc(d.location)+'</td><td>'+_esc(d.type)+'</td>'+(isExt ? '<td>'+_esc(d.action || '—')+'</td>' : '')+(_evHasM ? '<td>'+_esc(d.model || '—')+'</td>' : '')+(_evHasS ? '<td class="num">'+_esc(d.serialNo || '—')+'</td>' : '')+(_evHasZ ? '<td>'+_esc(d.zone || '—')+'</td>' : '')+'<td>'+res+'</td></tr>';
    }).join('');
    var evDevTable = _evDevs.length
      ? '<div class="sec-head" style="margin-top:14px">'+(isExt ? 'Schedule of Devices Affected' : 'Devices Tested')+'</div><table class="ltbl"><thead><tr>'+_evDevHead+'</tr></thead><tbody>'+_evDevRows+'</tbody></table>'
      : '';

    // How many of the checks were answered, and how
    var _evTally = { PASS: 0, FAIL: 0, 'N/A': 0 };
    _evDefs.forEach(function(sec) { sec[1].forEach(function(it) { if (_evTally[_evItems[it[0]]] !== undefined) _evTally[_evItems[it[0]]]++; }); });
    var _evTallyTxt = (_evTally.PASS + _evTally.FAIL + _evTally['N/A'])
      ? (_evTally.PASS + _evTally.FAIL + _evTally['N/A']) + ' recorded: ' + _evTally.PASS + ' passed, ' + _evTally.FAIL + ' failed, ' + _evTally['N/A'] + ' not applicable'
      : '';

    // First page
    var _evF = '';
    if (isExt) { if (_evRef) _evF += _field('Original system certificate', _evRef); }
    else {
      _evF += _field('Scope', r.verScope || 'Not recorded');
      _evF += _field('Verifier', r.verIndep === 'independent' ? 'Independent of the system' : (r.verIndep === 'involved' ? 'Was involved with the system' : 'Not recorded'));
    }
    if (r.sysCategory) _evF += _field('System category', r.sysCategory);
    if (r.sysCommType) _evF += _field('System type', r.sysCommType);
    if (_evPanel) _evF += _field('Control panel', _evPanel);
    if (r.sysZones) _evF += _field('Zones', r.sysZones);
    if (((_evF.match(/<div class="f">/g) || []).length) % 2 !== 0) _evF += '<div class="f" style="border:none;padding:0;margin:0"></div>';
    if (isExt && _evKinds.length) _evF += '<div class="f" style="grid-column:1/-1"><div class="fl">Kind of work</div><div class="fv" style="font-weight:500;line-height:1.5">'+_esc(_evKinds.join(', '))+'</div></div>';
    var _evNext = nextInspFormatted
      ? '<div style="display:flex;align-items:center;justify-content:space-between;background:#fff0ee;border:1.5px solid #c01818;border-radius:4px;padding:11px 16px;margin-bottom:14px"><div><div style="font-size:9px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#7a1010;margin-bottom:2px">Next Inspection Due</div><div style="font-size:11px;color:#5a3a3a">Next inspection due about this date. A visit up to one month either side is acceptable.</div></div><div style="text-align:right;flex-shrink:0;margin-left:20px"><div style="font-size:18px;font-weight:800;color:#c01818;white-space:nowrap">'+_esc(nextInspFormatted)+'</div></div></div>'
      : '';
    var _evOper = r.sysOperational
      ? '<div style="margin-top:10px;padding:8px 12px;border-radius:4px;font-size:11.5px;display:flex;align-items:center;gap:10px;'+(r.sysOperational === 'Yes' ? 'background:#f0faf4;border:1.5px solid #4ade80;' : 'background:#fff0ee;border:1.5px solid #c01818;')+'"><span style="font-weight:700;color:'+(r.sysOperational === 'Yes' ? '#166534' : '#7a1010')+';font-size:13px">'+(r.sysOperational === 'Yes' ? '&#10003;' : '&#9888;')+' System operational at leaving:</span> <span style="color:#1c1010;font-weight:600">'+_esc(r.sysOperational)+'</span></div>'
      : '';
    var evPage1 = page1Head
      +'<div class="purp-panel">'
        +'<div class="purp-col purp-col-left"><div class="purp-label">Purpose of Certificate</div><div class="purp-row"><div class="purp-check purp-check-on"><span class="purp-tick">&#10003;</span></div><div class="purp-text purp-text-on">'+_esc(purposeTxt)+'</div></div></div>'
        +'<div class="purp-col"><div class="purp-label">'+(isExt ? 'Extent of Work Covered' : 'Extent of Verification')+'</div><div class="purp-extent">'+_esc(extentTxt)+'</div>'
          +(r.areasProtected ? '<div class="purp-label" style="margin-top:10px">Areas Protected</div><div class="purp-extent">'+_esc(r.areasProtected)+'</div>' : '')
        +'</div>'
      +'</div>'
      +'<div style="border-top:1px solid #e2d4d4;padding:9px 28px 10px"><div class="purp-label">Variations from BS 5839-1:2025</div><div class="purp-extent">'+_esc(_varPlain(r, true))+'</div></div>'
      +(r.otherRefDocs ? '<div style="border-top:1px solid #e2d4d4;padding:9px 28px 10px"><div class="purp-label">Other Reference Documents</div><div class="purp-extent">'+_esc(r.otherRefDocs)+'</div></div>' : '')
      +'<div class="outcome-band" style="background:'+obBg+';border-top:1px solid #e08830;border-bottom:1px solid #e08830">'+obText+'</div>'
      +'<div class="cb">'
        +'<div class="sec-head">'+(isExt ? 'Work Summary' : 'Verification Summary')+'</div>'
        +_evStats+_evNext
        +(_evF ? '<div class="fg">'+_evF+'</div>' : '')
        +_evOper
      +'</div>'
      +footer(r.premisesName||premAddr[0]||company, 1, totalPages)
    +'</div>';

    // Second page: the work (FA.5) or the scope and the people involved (FA.6), the devices and the system
    var _evFw = (r.extFwOld || r.extFwNew) ? 'Updated' + (r.extFwOld ? ' from ' + r.extFwOld : '') + (r.extFwNew ? ' to ' + r.extFwNew : '') : '';
    var evTopBox = isExt
      ? _lvBox(_evRows([
          ['Description of the work', r.extWork],
          ['Reason for the work', r.extReason],
          ['Kind of work', _evKinds.join(', ')],
          ['Control panel software (firmware)', _evFw],
          ['Original system certificate', _evRef],
        ]), 'The Work Carried Out')
      : _lvBox(_evRows([
          ['Scope of the verification', (r.verScope || '') + (r.verScopeNote ? ' — ' + r.verScopeNote : '')],
          ['Asked for by', r.verAskedBy],
          ['Independence of the verifier', r.verIndep === 'independent'
            ? 'The verifier was not involved in the design, installation, commissioning or servicing of this system.'
            : (r.verIndep === 'involved' ? 'The verifier was involved with the system: ' + (r.verIndepNote || 'not described') : '')],
        ]), 'Scope of the Verification');
    var _evParties = [['Designed by', r.verDesignBy, r.verDesignRef], ['Installed by', r.verInstallBy, r.verInstallRef], ['Commissioned by', r.verCommBy, r.verCommRef], ['Serviced by', r.verMaintBy, '']]
      .filter(function(p) { return p[1] || p[2]; })
      .map(function(p) { return '<tr><td>'+_esc(p[0])+'</td><td>'+_esc(p[1] || '—')+'</td><td>'+_esc(p[2] || '—')+'</td></tr>'; }).join('');
    var evPartiesBox = (!isExt && _evParties)
      ? '<div class="sec-head" style="margin-top:14px">Who Designed, Installed and Serviced the System</div><table class="ltbl ltbl-last-wrap"><thead><tr><th>Role</th><th>Organisation</th><th>Certificate reference / date</th></tr></thead><tbody>'+_evParties+'</tbody></table>'
      : '';
    var evSysBox = sysDetailCells ? '<div class="sec-head" style="margin-top:14px">'+(isExt ? 'Existing System Details' : 'System Details')+'</div><div class="fg">'+sysDetailCells+'</div>' : '';
    var evPage2 = '<div class="cert-page">'
      +contHead(isExt ? 'The Work & Devices Affected' : 'Scope, People & Devices Tested', 2, totalPages)
      +'<div class="cb">'+evTopBox+evPartiesBox+evDevTable+evSysBox+'</div>'
      +footer(r.premisesName||premAddr[0]||company, 2, totalPages)
    +'</div>';

    // Third page: the checks, the interfaces and the defects
    var evNotes = (r.scheduleNotes && r.scheduleNotes._general) ? '<div class="obs-box" style="margin-top:8px"><b>Notes on the checks:</b> '+_esc(r.scheduleNotes._general)+'</div>' : '';
    var evLim = r.inspLimitations
      ? '<div style="margin-top:10px;padding:8px 10px;background:#f8f5ef;border-left:3px solid #c9b87a;border-radius:0 4px 4px 0"><div style="font-size:9.5px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#7a6a3a;margin-bottom:3px">'+(isExt ? 'Not tested or not seen' : 'Limitations of the verification')+'</div><div style="font-size:11px;line-height:1.5;color:#3d3d3d">'+_esc(r.inspLimitations)+'</div></div>'
      : '';
    var evDefs = defectsHtml || ('<div class="sec-head" style="margin-top:14px">Defects &amp; Recommendations</div><div class="note-box" style="margin-bottom:10px">None recorded at the date of this certificate.</div>');
    var evPage3 = '<div class="cert-page">'
      +contHead(isExt ? 'Checks, Interfaces & Defects' : 'Verification Checks, Interfaces & Defects', 3, totalPages)
      +'<div class="cb">'
        +'<div class="sec-head">'+(isExt ? 'Checks and Tests After the Work' : 'Verification Checks')+'</div>'
        +'<div style="font-size:10.5px;color:#5a3a3a;margin-bottom:10px;line-height:1.5">Result for each item: Pass, Fail, or N/A (not applicable or not installed). A blank circle means no result was recorded.</div>'
        +_buildSchedulePdf(_evDefs, _evItems)
        +evNotes+evLim+ifacesHtml+evDefs
      +'</div>'
      +footer(r.premisesName||premAddr[0]||company, 3, totalPages)
    +'</div>';

    // Fourth page: the certificate and the signature
    var _xLbl = 'padding:6px 10px;background:#f8f0ee;font-weight:700;font-size:11px;width:38%;border-right:1px solid #e2d4d4;flex-shrink:0';
    var _xVal = 'padding:6px 10px;flex:1;font-size:11px;color:#1c1010;line-height:1.45';
    var _xRow = function(lbl, val) {
      if (val === undefined || val === null || String(val).trim() === '') return '';
      return '<div style="display:flex;border-bottom:1px solid #e2d4d4"><div style="'+_xLbl+'">'+_esc(lbl)+'</div><div style="'+_xVal+'">'+_esc(val)+'</div></div>';
    };
    var _evDevSummary = _evDevs.length
      ? (isExt
          ? _evDevs.length + ' listed' + ['Added','Replaced','Moved','Taken out'].map(function(a) { var n = _evCount(a); return n ? ', ' + n + ' ' + a.toLowerCase() : ''; }).join('')
          : _evDevs.length + ' tested: ' + _evPass + ' passed, ' + _evFail + ' failed')
      : '';
    var _evStatement = isExt
      ? 'I, the undersigned, being the person responsible for the extension or modification of the fire detection and alarm system described in this certificate, certify that the work for which I am responsible has been carried out in accordance with BS 5839-1:2025, except for the variations stated below, and that the system was tested after the work as recorded in this certificate. On the date of issue the work and the tests were found '+foundText+'. The parts of the system that the work did not change are not covered by this certificate.'
      : 'I, the undersigned, being the person responsible for the verification of the fire detection and alarm system described in this certificate, certify that I have examined the system, its documents and its records, and tested a sample of its devices, as recorded in this certificate. Within the scope stated, the system was found '+foundText+' on the date of issue. This verification does not replace the design, installation, commissioning or servicing certificates, and covers only what is stated in the scope.';
    var _evBoxRows = isExt
      ? _xRow('Work carried out by', company)+_xRow('Date of the work', r.testDate || issued)+_xRow('Control panel', _evPanel+(r.sysPanelFirmware ? ' · firmware '+r.sysPanelFirmware : ''))
        +_xRow('Devices', _evDevSummary)+_xRow('Checks and tests', _evTallyTxt)+_xRow('Variations from BS 5839-1:2025', _varPlain(r, true))
      : _xRow('Verified by', company)+_xRow('Date of verification', r.testDate || issued)+_xRow('Scope', (r.verScope || '')+(r.verScopeNote ? ' — '+r.verScopeNote : ''))
        +_xRow('Verifier', r.verIndep === 'independent' ? 'Not involved in the design, installation, commissioning or servicing of the system' : (r.verIndep === 'involved' ? 'Involved with the system: '+(r.verIndepNote || 'not described') : ''))
        +_xRow('Devices', _evDevSummary)+_xRow('Checks', _evTallyTxt)+_xRow('Variations from BS 5839-1:2025', _varPlain(r, true));
    var _xRegs = [['NICEIC No.', niceicNo], ['BAFE No.', bafeRegNo], ['Reg. / Ref. No.', engineerRegNo]].map(function(x) { return _xRow(x[0], x[1]); }).join('');
    // Signature-step certificates (sigV): the rows of Name / Post / registration / Date share the height of the signature box, so there is no empty strip under Date.
    // Older certificates are drawn as they always were.
    var _xEvenRow = function(lbl, valStyle, valHtml, last) {
      return '<div style="display:flex;flex:1'+(last ? '' : ';border-bottom:1px solid #e2d4d4')+'"><div style="'+_xLbl+';display:flex;align-items:center">'+_esc(lbl)+'</div><div style="'+valStyle+';display:flex;align-items:center">'+valHtml+'</div></div>';
    };
    var _xSignRows = _sigsOn
      ? _xEvenRow('Name', 'padding:8px 10px;flex:1;font-size:13px;font-weight:700;color:#1c1010;min-height:30px', _esc(r.engineerName || ''), false)
        + _xEvenRow('Post', _xVal+';min-height:26px', _esc(r.engineerQual || 'Fire Alarm Engineer'), false)
        + [['NICEIC No.', niceicNo], ['BAFE No.', bafeRegNo], ['Reg. / Ref. No.', engineerRegNo]].filter(function(x) { return x[1] !== undefined && x[1] !== null && String(x[1]).trim() !== ''; }).map(function(x) { return _xEvenRow(x[0], _xVal, _esc(x[1]), false); }).join('')
        + _xEvenRow('Date', _xVal+';min-height:26px', _esc(r.testDate || issued), true)
      : '<div style="display:flex;border-bottom:1px solid #e2d4d4"><div style="'+_xLbl+'">Name</div><div style="padding:8px 10px;flex:1;font-size:13px;font-weight:700;color:#1c1010;min-height:30px">'+_esc(r.engineerName || '')+'</div></div>'
        +'<div style="display:flex;border-bottom:1px solid #e2d4d4"><div style="'+_xLbl+'">Post</div><div style="'+_xVal+';min-height:26px">'+_esc(r.engineerQual || 'Fire Alarm Engineer')+'</div></div>'
        +_xRegs
        +'<div style="display:flex"><div style="'+_xLbl+'">Date</div><div style="'+_xVal+';min-height:26px">'+_esc(r.testDate || issued)+'</div></div>';
    var _xSign = '<div style="display:flex">'
      +'<div style="flex:1;border-right:1px solid #e2d4d4'+(_sigsOn ? ';display:flex;flex-direction:column' : '')+'">'
        +_xSignRows
      +'</div>'
      +'<div style="flex:1;padding:10px;display:flex;flex-direction:column;justify-content:flex-end">'
        +'<div style="font-size:9px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#9a7858;margin-bottom:4px">Signature</div>'
        +sigImg
        +'<div style="border-bottom:1px solid #1c1010;margin-top:4px;min-height:30px"></div>'
        +'<div style="font-size:9px;color:#9a7858;margin-top:3px">'+_esc('For '+company+(niceicNo ? ' · NICEIC '+niceicNo : '')+(bafeRegNo ? ' · BAFE '+bafeRegNo : ''))+'</div>'
      +'</div>'
    +'</div>';
    var evBox = '<div style="border:1.5px solid #c9b0a8;border-radius:5px;overflow:hidden;margin-bottom:16px">'
      +'<div style="background:linear-gradient(90deg,#7a1010,#c01818 60%,#e08830);color:#f8edcc;padding:8px 12px;font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase">'+(isExt ? 'Extension / Modification Certificate' : 'Verification Certificate')+'</div>'
      +'<div style="padding:9px 12px;border-bottom:1px solid #e2d4d4;color:#3a2a2a;line-height:1.6;font-size:11px;background:#fdfaf8">'+_esc(_evStatement)+'</div>'
      +_evBoxRows+_xSign
    +'</div>';
    var evPage4 = '<div class="cert-page">'
      +contHead('Declaration & Sign-off', 4, totalPages)
      +'<div class="cb">'+satJustHtml+evBox+liabilityNoteHtml+'</div>'
      +footer(r.premisesName||premAddr[0]||company, 4, totalPages)
    +'</div>';
    extAll = (evPage1 + evPage2 + evPage3 + evPage4).replace(/<div class="cert-page">/g, '<div class="cert-page ev-wrap">');
  }

  // ── Page 5: Change of Servicing Organisation (commercial + changeOfOrg) ───
  var page5 = '';
  if (isComm && r.changeOfOrg === 'yes') {
    var _transDate = r.prevOrgDate
      ? (function(d) { var p=d.split('-'); return p.length===3?p[2]+'/'+p[1]+'/'+p[0]:d; })(r.prevOrgDate)
      : '—';
    var _condCol = r.handoverCondition === 'Satisfactory' ? '#1a6b40'
      : r.handoverCondition === 'Unsatisfactory' ? '#7a1010'
      : '#9a7858';
    page5 = '<div class="cert-page">'
      +contHead('Change of Servicing Organisation', isV2 ? 7 : 5, totalPages)
      +'<div class="cb">'
        +'<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:14px">'
          +'<div class="ob-box">'
            +'<div class="ob-lbl">Outgoing Organisation</div>'
            +_field('Organisation', r.prevOrgName || '—')
            +(r.prevOrgContact ? _field('Contact', r.prevOrgContact) : '')
            +_field('Date of Transfer', _transDate)
          +'</div>'
          +'<div class="ob-box">'
            +'<div class="ob-lbl">Incoming Organisation</div>'
            +_field('Organisation', coName)
            +_field('Engineer', eng)
            +_field('Certificate Ref', ref)
          +'</div>'
        +'</div>'
        +(r.handoverCondition
          ? '<div class="ob-box" style="margin-bottom:14px">'
              +'<div class="ob-lbl">System Condition at Handover</div>'
              +'<div style="display:flex;align-items:center;gap:8px">'
                +'<div style="width:10px;height:10px;border-radius:50%;background:'+_condCol+'"></div>'
                +'<span style="font-size:14px;font-weight:700;color:'+_condCol+'">'+_esc(r.handoverCondition)+'</span>'
              +'</div>'
            +'</div>'
          : '')
        +(r.handoverNotes
          ? '<div class="ob-box" style="margin-bottom:14px">'
              +'<div class="ob-lbl">Outstanding Defects / Notes at Handover</div>'
              +'<div style="font-size:12.5px;color:#1c1010;line-height:1.6;white-space:pre-wrap">'+_esc(r.handoverNotes)+'</div>'
            +'</div>'
          : '')
        +'<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:8px">'
          +'<div class="ob-box">'
            +'<div class="ob-lbl">Outgoing Organisation Signature</div>'
            +'<div style="font-size:9px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#9a7858;margin-bottom:4px">Signature</div>'
            +function(){ var _oi = _slotImg('outOrg',38,170); return '<div style="border-bottom:1px solid #1c1010;min-height:40px;margin-bottom:4px'+(_oi?';display:flex;align-items:flex-end':'')+'">'+_oi+'</div>'; }()
            +'<div style="font-size:9px;color:#9a7858">For '+_esc(r.prevOrgName||'Outgoing Organisation')+'</div>'
            +'<div style="font-size:9px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#9a7858;margin-top:10px;margin-bottom:4px">Date</div>'
            +'<div style="border-bottom:1px solid #1c1010;min-height:20px"></div>'
          +'</div>'
          +'<div class="ob-box">'
            +'<div class="ob-lbl">Incoming Organisation Signature</div>'
            +'<div style="font-size:9px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#9a7858;margin-bottom:4px">Signature</div>'
            +sigImg
            +'<div style="font-size:9px;color:#9a7858">For '+coName+(niceicNo?' · NICEIC '+_esc(niceicNo):'')+'</div>'
          +'</div>'
        +'</div>'
      +'</div>'
      +footer(r.premisesName||premAddr[0]||company, isV2 ? 7 : 5, totalPages)
    +'</div>';
  }

  // ── CSS ───────────────────────────────────────────────────────────────────
  var css = `
/* Ember & Flame — Fire Alarm Certificate
   dark:#7a1010  mid:#c01818  accent:#e08830  paper:#fdfaf8  pa:#f8edcc */
${certFontCss()}
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:Inter,"Helvetica Neue",Arial,sans-serif;font-size:13px;color:#1c1010;background:#fdfaf8}
@page{size:A4;margin:0}
@media print{*{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{background:#fdfaf8}.cert-page{width:210mm!important;height:297mm!important;min-height:0!important;overflow:hidden!important;page-break-after:always;break-after:page}.cert-page:last-of-type{page-break-after:auto;break-after:auto}}
a{color:inherit;text-decoration:none}

/* ── Page wrapper ── */
.cert-page{background:#fdfaf8;width:794px;height:1123px;overflow:hidden;font-size:13px;color:#1c1010;line-height:1.5;display:flex;flex-direction:column;font-family:Inter,"Helvetica Neue",Arial,sans-serif}

/* ── Top strip ── */
.cert-top-strip{background:linear-gradient(90deg,#7a1010,#c01818 55%,#e08830);height:7px;flex-shrink:0}

/* ── Ref bar ── */
.ch-ref-bar{background:linear-gradient(90deg,#891f1f,#cf2727);border-top:1px solid #e08830;padding:8px 28px;display:flex;justify-content:space-between;align-items:center;flex-shrink:0}
.ch-date{font-size:11.5px;color:rgba(255,255,255,.75)}
.ch-ref{font-family:monospace;font-size:13px;font-weight:700;color:#f8edcc;letter-spacing:.05em}

/* ── Header ── */
.ch{background:#fdfaf8;padding:9px 28px 0;flex-shrink:0}
.ch-top-row{display:flex;justify-content:space-between;align-items:flex-start;gap:14px;padding-bottom:9px;border-bottom:1.5px solid #e2d4d4}
.ch-logo-row{display:flex;align-items:center;gap:12px;flex:1;min-width:0}
.ch-logo{background:linear-gradient(135deg,#c01818,#7a1010);border:1px solid #e08830;border-radius:4px;width:80px;height:80px;display:flex;align-items:center;justify-content:center;font-size:18px;font-weight:700;color:rgba(255,255,255,.88);letter-spacing:.05em;flex-shrink:0}
.ch-company{font-size:21px;font-weight:700;color:#1a1a1a;letter-spacing:.1em;line-height:1.2;font-family:'Segoe UI',Arial,sans-serif;display:block;border-bottom:2px solid #a32b2b;padding-bottom:3px}
.ch-company-sub{font-size:9px;color:#666;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.niceic-badge{border:none;border-radius:0;padding:0;background:transparent;text-align:center;flex-shrink:0}
.nb-title{font-size:9px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#7a1010}
.nb-sub{font-size:7.5px;color:#666;margin-top:1px}
.ch-title-row{padding:7px 0 7px}
.ch-cert-eyebrow{font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#e08830;margin-bottom:4px}
.ch-cert-title{font-family:'Cormorant Garamond','Crimson Pro',Georgia,serif;font-size:22px;font-weight:700;color:#c01818;line-height:1.15;white-space:nowrap;font-variant-numeric:lining-nums;font-feature-settings:"lnum" 1}
.ch-cert-std{font-size:9.5px;color:#666;margin-top:5px;line-height:1.6}

/* ── Address panel ── */
.addr-panel{display:grid;grid-template-columns:1fr 1fr;border-top:3px solid #e08830;flex-shrink:0}
.addr-col{padding:12px 28px 14px}
.addr-col-left{border-right:1px solid #e2d4d4}
.addr-col-label{font-size:9px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#e08830;padding-bottom:7px;border-bottom:1px solid rgba(0,0,0,.07);margin-bottom:9px}
.addr-name{font-size:15px;font-weight:700;color:#1c1010;margin-bottom:3px;line-height:1.2}
.addr-line{font-size:12px;color:#666;line-height:1.75}
.addr-sub{font-size:10.5px;color:#999}
.addr-engineer-name{font-size:15px;font-weight:700;color:#1c1010;margin-bottom:3px}
.addr-detail-row{display:flex;gap:6px;font-size:11px;color:#666;margin-top:3px}
.addr-detail-lbl{font-weight:700;color:#444}
.addr-detail-val{color:#666}

/* ── Purpose panel ── */
.purp-panel{display:grid;grid-template-columns:1fr 1fr;border-top:1px solid #e2d4d4;flex-shrink:0}
.purp-col{padding:10px 28px 12px}
.purp-col-left{border-right:1px solid #e2d4d4}
.purp-label{font-size:9px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#e08830;margin-bottom:8px}
.purp-row{display:flex;align-items:flex-start;gap:8px}
.purp-check{width:13px;height:13px;border:2px solid #e08830;border-radius:2px;flex-shrink:0;margin-top:1px;position:relative;overflow:visible}
.purp-check-on{background:#c01818;border-color:#c01818}
.purp-check-on>.purp-tick{position:absolute;color:white;font-size:17px;font-weight:900;line-height:1;top:-3px;left:-1px;pointer-events:none}
.purp-text{font-size:11.5px;color:#3a2a2a;line-height:1.55}
.purp-text-on{font-weight:600;color:#1c1010}
.purp-extent{font-size:11.5px;color:#3a2a2a;line-height:1.6}

/* ── Outcome band ── */
.outcome-band{padding:11px 28px;text-align:center;font-weight:700;font-size:14px;letter-spacing:.12em;text-transform:uppercase;color:#fff;flex-shrink:0}

/* ── Body ── */
.cb{padding:16px 28px;flex:1;display:flex;flex-direction:column}
.sec-head{font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#c01818;padding-bottom:6px;border-bottom:2px solid #e08830;margin-bottom:12px}
.stats-bar{display:grid;grid-template-columns:repeat(auto-fit,minmax(80px,1fr));border:1px solid #e08830;border-radius:5px;overflow:hidden;margin-bottom:14px}
.stat-pass .stat-num{color:#1a6b40}
.stat-fail .stat-num{color:#7a1010}
.stat-warn .stat-num{color:#a16207}
.stat-cell{padding:14px 10px;text-align:center;border-right:1px solid rgba(0,0,0,.07);display:flex;flex-direction:column;align-items:center}
.stat-cell:last-child{border-right:none}
.stat-num{font-family:'Cormorant Garamond',Georgia,serif;font-size:42px;font-weight:700;line-height:1;color:#c01818}
.stat-lbl{font-size:9px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#999;margin-top:4px}
.fg{display:grid;grid-template-columns:1fr 1fr;gap:0 22px;margin-bottom:12px}
.f{padding-bottom:9px;border-bottom:1px solid #ede0e0;margin-bottom:9px}
.fl{font-size:9px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:#999;margin-bottom:2px}
.fv{font-size:13px;font-weight:600;color:#1c1010}
.note-box{border:1px solid #d4c0a8;border-radius:4px;padding:11px 14px;background:#fdf5ec}
.nb-lbl{font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#c01818;margin-bottom:7px}
.obs-box{border-left:4px solid #c01818;border-radius:4px;padding:11px 14px;background:#fdf0ee}
.ob-lbl{font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#7a1010;margin-bottom:7px}

/* ── Continuation header ── */
.ch-cont{background:#fdfaf8;border-left:5px solid #c01818;border-bottom:2px solid #e08830;padding:16px 28px 14px;flex-shrink:0}
.ch-cont-eyebrow{font-size:9px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:#999;margin-bottom:4px}
.ch-cont-title{font-family:'Cormorant Garamond','Crimson Pro',Georgia,serif;font-size:22px;font-weight:700;color:#1c1010;font-variant-numeric:lining-nums;font-feature-settings:"lnum" 1}

/* ── Tables ── */
.ltbl{width:100%;border-collapse:collapse;font-size:9.5px;background:#fdfaf8;margin-bottom:12px}
.ltbl th{background:#f8edcc;color:#7a1010;font-size:7.5px;letter-spacing:.1em;text-transform:uppercase;padding:6px 8px;text-align:left}
.ltbl th:last-child{text-align:right;width:62px}
.ltbl td{padding:5.5px 8px;border-bottom:1px solid #ede0e0;vertical-align:top}
.ltbl td:last-child{text-align:right;white-space:nowrap;width:62px}
.ltbl-last-wrap th:last-child{text-align:left;width:auto}
.ltbl-last-wrap td:last-child{text-align:left;white-space:normal;width:auto}
.ltbl th.bat,.ltbl th.bat:last-child{width:128px;white-space:normal}
.ltbl td.bat,.ltbl td.bat:last-child{width:128px;white-space:normal;overflow-wrap:anywhere}
.bsub{display:block;font-size:7.5px;letter-spacing:.03em;color:#6b7280;margin-top:1px}
.ev-wrap{overflow-wrap:anywhere}
.ev-wrap th{overflow-wrap:normal}
.ltbl tr:nth-child(even) td{background:#fdf5ec}
.ppill{display:inline-block;font-size:8px;letter-spacing:.05em;padding:1px 7px;border-radius:20px;border:1px solid #166534;color:#166534;font-weight:600}
.fpill{display:inline-block;font-size:8px;letter-spacing:.05em;padding:1px 7px;border-radius:20px;border:1px solid #7a1010;color:#7a1010;font-weight:600}
.apill{display:inline-block;font-size:8px;letter-spacing:.05em;padding:1px 7px;border-radius:20px;border:1px solid #a16207;color:#a16207;font-weight:600}
.napill{display:inline-block;font-size:8px;letter-spacing:.05em;padding:1px 7px;border-radius:20px;border:1px solid #9ca3af;color:#6b7280;font-weight:600}
.num{font-variant-numeric:tabular-nums}

/* ── Signature ── */
.sig-row{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:14px}
.sig-line{border-bottom:1px solid #1c1010;min-height:32px;display:flex;align-items:flex-end;padding-bottom:2px}
.sig-cap{font-size:7.5px;letter-spacing:.10em;text-transform:uppercase;color:#7a6060;margin-top:4px}

/* ── Footer ── */
.cert-footer{background:#fdfaf8;border-top:2px solid #e08830;padding:11px 28px;display:flex;justify-content:flex-end;align-items:center;flex-shrink:0}
.cf-left{font-size:10px;color:#9a7858}
.cf-ref{font-family:monospace;font-size:10px;font-weight:700;color:#e08830}
.ag-grp{background:#f8edcc;padding:6px 10px;font-size:9.5px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#7a1010;border-top:1px solid #e08830}`;

  var fitScript = '<scr'+'ipt>(function(){function f(){document.querySelectorAll(\'.ch-cert-title\').forEach(function(el){var maxW=el.parentElement?el.parentElement.offsetWidth:0;if(!maxW)return;el.style.whiteSpace=\'nowrap\';el.style.display=\'inline-block\';var fs=12;el.style.fontSize=fs+\'px\';while(fs<42&&el.offsetWidth<maxW-2){fs+=0.25;el.style.fontSize=fs+\'px\';}if(el.offsetWidth>maxW){fs-=0.25;el.style.fontSize=fs+\'px\';}el.style.display=\'block\';});}(document.fonts?document.fonts.ready:Promise.resolve()).then(f);})()<\/scr'+'ipt>';
  // Floor plans, when the certificate has them: extra pages after the certificate's own, so the certificate's pages are the same with or without them
  var planPages = (opts && opts.plans) ? planSheets(r, { ref: r.ref || '', date: r.testDate || issued, client: r.clientName || '', address: [r.premisesName, premAddr.join(', ')].filter(Boolean).join(', '),
    engineer: r.engineerName || '', company: company, logo: logoData, status: (r.certType === 'FA.3' || r.certType === 'FA.5') ? 'As installed' : 'As found', system: 'fire', screen: !!opts.screen }) : '';
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>'+_esc(r.certType||'FA')+' Certificate — '+ref+'</title><style>'+css+'</style></head><body>'+(isExtVer ? extAll : page1+page2+domSchedPage+page3+page4+certPages+page5)+planPages+fitScript+'</body></html>';
}
