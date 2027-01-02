import { sb } from '../../lib/supabase.js';
import { state, isAdmin } from '../../lib/state.js';
import { toast, showOverlay, hideOverlay, confirm2, _softDelete, _deleteCert, esc, _addrColor, _addrInitials, _ibtn } from '../../lib/utils.js';
import { getSetting } from '../../lib/settings.js';
import { aiRewrite } from '../../lib/assistant-api.js';
import { navigate } from '../../nav/navigation.js';
import { buildCertRefSeq, NO_NUMBER, _pcScore, _refAddrPart } from '../_core/refgen.js';
import { attachAddressAutocomplete } from '../../lib/address-autocomplete.js';
import { mountDateStep, ukToIso, isoToUk, dueIso } from '../../lib/date-step.js';
import { attachFireFieldAC } from '../../directory/directory.js';
import { fireBuildCertHTML, GRADE_TEXT, COM_COMMISSIONING_ITEMS, ACCEPT_DOCS, ACCEPT_OPTIONAL, COM_SERVICING_ITEMS_V3, COM_COMMISSIONING_ITEMS_V3, coDetailsNow, falseAlarmInfo, heatInSleepingRoom, EXT_KINDS, EXT_ACTIONS, EXT_CHECKS, VER_SCOPES, VER_CHECKS } from './pdf.js';
import { planPrep, planIssues, freezePlans, hasPlans } from '../../lib/plan-bridge.js';
import { plansCardHtml, plansOpen, plansOpt, plansRemove, plansStatus, plansSummaryHtml } from '../../lib/plan-card.js';
import { paginateWhenReady } from '../_core/paginate.js';
import { fitBadgesForPdf } from '../_core/badges.js';
import { tryPremiumPdf, saveOrSharePdf, blobToBase64 } from '../_core/premiumPdf.js';
import { askTemplateChoice } from '../_core/templateChoice.js';

import { PAGE_SIZE, hlText, sortByWordStart, paginationHtml } from '../../lib/search.js';
import { idbEnqueue, refreshSyncBadge, mustKeepOnDevice } from '../../lib/offline.js';
import { loadList, latestOrSaved } from '../../lib/saved-copy.js';
import { createPad } from './sigpad.js';

let _w = {};
let _dir = { properties: null };
let _fireDirty = false;
let _fireAllCerts = [];
let _firePage = 1, _fireFiltered = [], _fireCurrentQ = '';

// The dates come straight after the type, before the address. (They used to sit under the type cards.)
const STEPS = ['type','dates','premises','client','system','schedule','detectors','testing','interfaces','defects','outcome','review'];
const STEP_LABELS = ['Type','Dates','Premises','Client','System','Schedule','Detectors','Testing','Interfaces','Defects','Outcome','Review'];
const STEPS_VERSION = 2;   // drafts and certificates saved before the Dates step number their steps one lower from Premises on
let _previewTimer = null;

// Signatures on the Review step (see "Signatures" further down)
var _sigCtx = null;           // what "the saved signature" means for this certificate: { pic, owner }
var _sigPads = {};            // the signature pads on the screen now, by box
var _sigEngOpen = false;      // the "Change engineer" panel is open
var _sigOrig = null;          // an older certificate being edited: the picture and engineer name it was issued with
var _sigGone = null;          // the post and registration number cleared because the engineer was changed (so they can come back): { q, r }
var _sigCache = {};           // what each box on the screen was last drawn as

const CERT_TYPES = [
  { id:'FA.1', label:'FA.1 — Installation Certificate', sub:'New fire alarm in a home — BS 5839-6 (dwellings)', domestic:true },
  { id:'FA.2', label:'FA.2 — Inspection & Service Certificate', sub:'Annual inspection and service of a home fire alarm — BS 5839-6 (dwellings)', domestic:true },
  { id:'FA.3', label:'FA.3 — Installation/Commissioning Certificate', sub:'New fire alarm in non-domestic premises — BS 5839-1. Design, installation, commissioning and acceptance certificates', domestic:false },
  { id:'FA.4', label:'FA.4 — Inspection & Servicing Report', sub:'Inspection and servicing of a fire alarm in non-domestic premises — BS 5839-1', domestic:false },
  { id:'FA.5', label:'FA.5 — Extension / Modification Certificate', sub:'Work added to, changed on or taken out of an existing fire alarm in non-domestic premises, including a control panel software update — BS 5839-1', domestic:false },
  { id:'FA.6', label:'FA.6 — Verification Certificate', sub:'An independent check that an existing fire alarm in non-domestic premises agrees with its documents and the standard — BS 5839-1', domestic:false },
];

// The newest template of each fire type. The first template has no formV. FA.3 had a second (formV 2): separate Design, Installation,
// Commissioning and Acceptance certificates. The third (formV 3, all four types) adds the 2025 BS 5839-1 checks, a clear statement about
// variations, and keeps the company details as they were on the day the certificate was issued.
// FA.3 alone has a fourth (formV 4): the battery calculation and the cause and effect chart are optional handover papers that are left off the
// Acceptance certificate unless they were supplied or are to follow, and a written reason for a Satisfactory outcome is optional when an
// interface was only "Not Tested" (a failed result or an interface with a fault still needs one).
// FA.1 and FA.2 have a fourth (formV 4) as well: the Battery column of the device list shows the type of battery (before, it showed only whether
// the battery was replaced, so a sealed battery always read "N/A"). The answer to "Battery replaced?" is still asked and is printed under the type.
// A certificate keeps the template it was issued with, so an old one still prints as it was issued.
// Edit asks whether to move an older certificate to the newest template or keep it as it is (clerical corrections only).
// When a new template is made: add it here, keep the old one in pdf.js, and stamp new certificates with its number.
const _CO_KEPT = 'keeps your company details as they were on the day it was issued';
const _BAT_WHAT = 'shows the type of battery in the Battery column of the device list';
const NEWEST_LAYOUT = {
  'FA.1': { formV: 4, what: 'it records which of the design, installation and commissioning you are certifying, states clearly whether there are any variations from the standard, includes a smoke and carbon monoxide alarm record, ' + _BAT_WHAT + ', and ' + _CO_KEPT,
    // a certificate already on the third template has the earlier changes, so the question lists only what is new for it
    whatFrom3: 'it ' + _BAT_WHAT + ' (that column used to show only whether the battery was replaced)' },
  'FA.2': { formV: 4, what: 'it states clearly whether there are any variations from the standard, records who was given the instructions, includes a smoke and carbon monoxide alarm record, ' + _BAT_WHAT + ', and ' + _CO_KEPT,
    whatFrom3: 'it ' + _BAT_WHAT + ' (that column used to show only whether the battery was replaced)' },
  'FA.3': { formV: 4, what: 'it records any variations in full, adds the remote access security checks and the advice given at handover, leaves the battery calculation and the cause and effect chart off the acceptance certificate unless you say they were supplied or are to follow, does not need a written reason when an interface was only not tested, and ' + _CO_KEPT,
    // a certificate already on the third template has the earlier changes, so the question lists only what is new for it
    whatFrom3: 'it leaves the battery calculation and the cause and effect chart off the acceptance certificate unless you say they were supplied or are to follow, and does not need a written reason when an interface was only not tested' },
  'FA.4': { formV: 3, what: 'it adds the new BS 5839-1:2025 service checks, works out the false alarm rate, records any variations in full, and ' + _CO_KEPT },
  // FA.5 and FA.6 began on the third template, so there is nothing older for them to move up from
  'FA.5': { formV: 3, what: 'it ' + _CO_KEPT },
  'FA.6': { formV: 3, what: 'it ' + _CO_KEPT },
};
// What can decide the category of a new FA.3 system (the old layout asked whether the category matched the risk assessment)
const V2_CATEGORY_BASIS = ['Fire risk assessment','Fire strategy','Client or insurer requirement','Building control'];
// What the Edit question says is new on the newest template, for this certificate
function _newLayoutWhat(d) {
  var n = d && NEWEST_LAYOUT[d.certType]; if (!n) return '';
  return (n.whatFrom3 && Number(d.formV) === 3) ? n.whatFrom3 : n.what;
}
function _hasNewerLayout(d) {
  var n = d && NEWEST_LAYOUT[d.certType];
  return !!n && (Number(d.formV) || 1) < n.formV;
}

const PREMISES_TYPES = ['House','Flat / Apartment','HMO','Bedsit','Bungalow','Commercial Office','Retail / Shop','Care Home','School / College','Warehouse','Hotel','Restaurant / Café','Block of flats — communal areas','Factory / industrial','Hospital / healthcare','Place of worship / community hall','Mixed use','Sheltered / supported housing','Other'];
const DETECTOR_TYPES = ['Smoke (optical)','Smoke (ionisation)','Heat','CO (carbon monoxide)','Multi-sensor','Sounder / base','Call point','Beam detector','Sprinkler flow switch','Other'];
// Quick choices for the battery type of a device on FA.1 and FA.2 (fourth template). Anything else can be typed.
const BAT_TYPES = ['Lithium (10 yr)','9V PP3','AA cells','None'];
const DOM_GRADES  = ['A — full CIE panel','C — alarm controller',GRADE_TEXT.D1,GRADE_TEXT.D2,GRADE_TEXT.F1,GRADE_TEXT.F2];
const DOM_CATS    = ['LD1 — whole building coverage','LD2 — escape routes + high-risk areas','LD3 — escape routes only','PD1 — whole property (property protection)','PD2 — specific area (property protection)'];
const COM_CATS    = ['M — manual alarm only','L1 — whole building','L2 — defined areas, including rooms where people sleep','L3 — escape routes','L4 — circulation areas','L5 — specific risk only','P1 — whole building (property)','P2 — specific area (property)'];
const COM_TYPES   = ['Conventional','Addressable','Combined'];

const COM_INTERFACES = [
  { key:'iface_door',       label:'Door release holders / automatic door closers' },
  { key:'iface_aov',        label:'Smoke ventilation / AOV (automatic opening vent)' },
  { key:'iface_hvac',       label:'HVAC / air handling shutdown' },
  { key:'iface_lift',       label:'Lift recall interface' },
  { key:'iface_access',     label:'Access control system' },
  { key:'iface_em_light',   label:'Emergency lighting interface' },
  { key:'iface_suppression',label:'Suppression / extinguishing system' },
  { key:'iface_pa',         label:'PA / voice alarm link' },
  { key:'iface_refuge',     label:'Disabled refuge alarm interface' },
  { key:'iface_arc',        label:'Remote monitoring / ARC' },
];

const DOM_SCHEDULE_ITEMS = [
  ['A — Control Equipment',[
    ['cie_visual','Control equipment / alarm controller — visual indicators operational'],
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

const COM_SCHEDULE_ITEMS = [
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

// Items for equipment that may not be fitted. "Pass all" leaves these for the engineer to answer,
// so a certificate never says Pass for something that is not there.
const _SCHED_IF_FITTED = new Set([
  'det_smoke_ion','det_heat','det_co','det_multi',
  'cie_printer','cie_remote','det_beam','det_aspirating','det_linear',
  'snd_vad','snd_voice','anc_arc','anc_aov','anc_lift','anc_door','anc_access','anc_em_light','anc_refuge','anc_hvac',
  'det_duct','ind_remote','anc_arc_both','anc_fan','rem_cabinet','rem_patch','rem_auth',   // third template
]);
// Checks "Pass all" must also leave alone because they are not done on every visit (the annual visit) or may not have happened
const _SCHED_ASK_EACH = new Set(['cie_zone_id','svc_disabled']);
// Commercial test rows that repeat a schedule item (a Fail there must never be hidden by "Pass all")
const _TEST_FROM_SCHED = { tMains:'ps_mains', tBatResult:'ps_bat_dur', tSounder:'snd_sounders', tVisual:'cie_visual', tZoneIso:'anc_zone_iso', tFaultSim:'anc_fault_sim' };
// Test rows that may not apply (the others can only be Pass or Fail)
const _TEST_IF_FITTED = ['tKeySwitch'];

const FA1_CHECKS = [
  {id:'c01', label:'All detectors installed and confirmed operational'},
  {id:'c02', label:'Sounders audible in all sleeping areas and escape routes'},
  {id:'c03', label:'Installation in accordance with agreed specification'},
  {id:'c04', label:'Cable routes and fixings neat, secure and undamaged'},
  {id:'c05', label:'Client / occupant briefing carried out'},
  {id:'c06', label:'User documentation and operating instructions supplied'},
];
const FA2_CHECKS = [
  {id:'s01', label:'Each detector tested and alarm activated'},
  {id:'s02', label:'All sounders audible throughout the property'},
  {id:'s03', label:'Interlink confirmed (all devices sound when one triggers)'},
  {id:'s04', label:'Battery / power supply checked and serviceable'},
  {id:'s05', label:'No building alterations requiring additional coverage'},
  {id:'s06', label:'Detectors correctly positioned and not obstructed'},
  {id:'s07', label:'Detector heads free from contamination (dust, insects, paint)'},
  {id:'s08', label:'Cables and wiring secure and undamaged'},
  {id:'s09', label:'Previous inspection recommendations actioned'},
  {id:'s10', label:'Maintenance documentation updated'},
];

// Cross-validation map: Annex G key → COM_SCHEDULE_ITEMS key
// Same physical item appears in both the Schedule step and the Annex G panel on the Testing step.
// When one is set, the other is auto-synced (silent if empty, popup if conflicting).
const _ANNEX_SCHED_MAP = {
  ctrl_panel:'cie_visual', fault_log:'cie_fault', weekly_log:'cie_weekly',
  mains_supply:'ps_mains', bat_inspect:'ps_bat_term', bat_voltage:'ps_bat_volt',
  standby_dur:'ps_bat_dur', call_pts:'mcp_tested', det_rotation:'det_rotation',
  beam_det:'det_beam', aspirating:'det_aspirating', sounders:'snd_sounders',
  visual_alarms:'snd_vad', zone_iso:'anc_zone_iso', fault_sim:'anc_fault_sim',
  remote_mon:'anc_arc', drawings:'doc_drawings', cause_effect:'doc_cause_effect',
  log_book:'doc_logbook', repair_arr:'doc_repair'
};
const _SCHED_ANNEX_MAP = Object.fromEntries(Object.entries(_ANNEX_SCHED_MAP).map(function(e){return[e[1],e[0]];}));

function _isComm() { return _w.certType === 'FA.3' || _w.certType === 'FA.4'; }
// FA.5 (extension / modification) and FA.6 (verification) are for non-domestic systems (BS 5839-1:2025). They keep the twelve steps and the
// first four screens, and have their own screens from System to Outcome. They are not "commercial" for the checks that belong to FA.3 and FA.4.
function _isExtVer() { return _w.certType === 'FA.5' || _w.certType === 'FA.6'; }
function _stepLabels() {
  if (_w.certType === 'FA.5') return ['Type','Dates','Premises','Client','System','The work','Devices','Tests','Interfaces','Defects','Outcome','Review'];
  if (_w.certType === 'FA.6') return ['Type','Dates','Premises','Client','System','Scope','Devices','Checks','Interfaces','Defects','Outcome','Review'];
  return STEP_LABELS;
}

function todayStr() {
  var d = new Date();
  return d.getDate().toString().padStart(2,'0')+'/'+(d.getMonth()+1).toString().padStart(2,'0')+'/'+d.getFullYear();
}

// The usual next-due date, as DD/MM/YYYY (same day, that many months on, less a day)
function _addMonths(dateStr, months) {
  var iso = ukToIso(dateStr);
  return iso ? isoToUk(dueIso(iso, months)) : '';
}

// Saved before the Dates step was added: the step it was on, and the steps already seen, are numbered one lower from Premises on
function _fireUpgradeOld(d) {
  if (d && d._stepsV !== STEPS_VERSION) {
    var up = function(i) { return i >= 1 ? i + 1 : i; };
    if (typeof d.step === 'number') d.step = up(d.step);
    var seen = {};
    Object.keys(d._visited || {}).forEach(function(k) { seen[up(+k)] = true; });
    d._visited = seen; d._stepsV = STEPS_VERSION;
  }
  return d;
}

// A blank certificate in the wizard (the type is chosen next)
function _initFire() {
  _fireDirty = false;
  _sigCtx = null; _sigPads = {}; _sigCache = {}; _sigEngOpen = false; _sigOrig = null; _sigGone = null;
  var _prevSaved = null;
  try {
    var _ps = localStorage.getItem('fire_autosave');
    if (_ps) { _prevSaved = JSON.parse(_ps); if (!_prevSaved || !_prevSaved.certType) _prevSaved = null; }
  } catch(e) {}
  _w = {
    step: 0, _savedDraft: _prevSaved || null, _stepsV: STEPS_VERSION,
    certType: '',
    premisesName: '',
    premAddr1: '', premAddr2: '', premAddr3: '', premPostcode: '',
    premisesType: '', _ptShowMore: false,
    clientName: '', clientType: '',
    clientAddr1: '', clientAddr2: '', clientAddr3: '', clientPostcode: '',
    clientEmail: '',
    responsiblePerson: '',
    // system — domestic
    sysGrade: '', sysCategory: '', sysMfr: '', sysModel: '',
    sysDomPanelMake: '', sysDomPanelModel: '', sysDomZones: '',
    sysDomPanelSerial: '', sysDomPanelFirmware: '',
    sysInterlinkMethod: '', sysInterlinked: '', sysPowerSupply: '',
    // system — commercial extra
    sysPanelMake: '', sysPanelModel: '', sysCommType: '',
    sysPanelSerial: '', sysPanelFirmware: '',
    sysZones: '', sysLoops: '', sysBafe: '', sysFia: '',
    batType: '', batInstallDate: '', batNextReplacement: '',
    installDate: '', prevServiceDate: '',
    // detectors
    detectors: [],
    detTotal: '', detPass: '', detFail: '', detTested: '',
    // testing — domestic
    tFunctional: 'PASS', tInterlinked: 'PASS', tBattery: 'PASS', tCO: 'PASS',
    // testing — commercial
    tMains: '', tBatDuration: '', tBatResult: '', tSounder: '', tVisual: '', tZoneIso: '', tFaultSim: '', tKeySwitch: '',
    tMainsVolts: '', tBatVolts: '', tSounderDb: '',
    tBatStandbyV: '', tBatLoadV: '', tEarthFaultV: '', tPreAlarmThreshold: '',
    tAlarmDelay: '', tZoneResistances: '', tRotationRecord: '',
    coLinkedSystem: '', commEngName: '', commEngQual: '', commEngRegNo: '',
    // defects
    defects: [],
    defectsOverall: '', defectsNotes: '',
    // outcome
    outcome: '', nextInspDate: '', worksCarried: '', sysOperational: '', satJustification: '',
    _clientAddrPrefilled: null,
    // engineer
    engineerName: getSetting('fire_default_engineer', getSetting('fa_engineer', getSetting('default_engineer',''))),
    engineerQual: getSetting('fa_engineer_qual', ''),
    engineerRegNo: getSetting('fa_engineer_reg_no', ''),
    enggSigData: getSetting('fire_engg_sig_data','') || getSetting('el_sig_data',''),
    sigs: {},
    companyName: getSetting('fire_co_name', getSetting('company_name', 'OHM Electrical Engineering Ltd')),
    // tenant acknowledgment
    tenantName: '', tenantAckDate: '',
    // system — commercial extra (new fields)
    sysCommissionDate: '', sysDrawingRef: '',
    sysCategoryRiskAssessment: '',
    monitoringContractRef: '', keyholdersConfirmed: '', logBookLocation: '',
    // testing extras
    coAlarmsPresent: '', coAlarmNaReason: '',
    departuresNotes: '',
    agreedLimitations: '',
    inspLimitations: '',
    prevReportRef: '',
    otherRefDocs: '',
    nextInspInterval: '',
    falseAlarms12m: '',
    falseAlarmAction: '',
    designRef: '',
    scheduleItems: {}, scheduleNotes: {},
    // interfaces step (commercial)
    interfaces: {}, interfacesNotes: '',
    // carry-forward defects (commercial FA.4)
    carriedDefects: [], _prevCertRef: '', _prevCertDate: '', _prevCertLoaded: false,
    worksRecommended: '', prevDefectsResolved: '',
    visitType: '', jobRef: '', premFloors: '', contractRef: '',
    fraRef: '', fraDate: '', prevInspDate: '',
    partsReplaced: '', partsOrdered: '',
    hmoLicenceRef: '',
    cableType: '', alarmSignalType: '', panelAccessLevel: '', sysAge: '',
    testMethod: '', zonalVerification: '',
    personInControl: '',
    // FA.5 (extension / modification) and FA.6 (verification)
    sysExistingRef: '', sysExistingDate: '',
    extWork: '', extReason: '', extKinds: [], extFwOld: '', extFwNew: '',
    verScope: '', verScopeNote: '', verAskedBy: '', verIndep: '', verIndepNote: '',
    verDesignBy: '', verDesignRef: '', verInstallBy: '', verInstallRef: '', verCommBy: '', verCommRef: '', verMaintBy: '',
    prevVisitsCount: '', freeholderNotified: '', fireBrigadeNotified: '',
    responsiblePersonTitle: '', responsiblePersonTel: '',
    annexGChecks: {}, annexFa2Checks: {s01:'PASS',s02:'PASS',s03:'PASS',s04:'PASS',s05:'PASS',s06:'PASS',s07:'PASS',s08:'N/A',s09:'PASS',s10:'PASS'},
    changeOfOrg: '',
    prevOrgName: '',
    prevOrgContact: '',
    prevOrgDate: '',
    handoverCondition: '',
    handoverNotes: '',
    testDate: todayStr(),
    ref: '', baseRef: '',
    _visited: {}
  };
}

export function startNewFire() {
  _initFire();
  navigate('fire-new');
}

export function startNewFireWithType(certType) {
  startNewFire(); _w.certType = certType; _w.step = 1;
  _stampNewestLayout();   // a new certificate is on the newest template of its type
  // The type was chosen before this step, so the next due date gets its usual starting value here
  // (An extension or a verification does not set a new date by itself: the date can be left blank)
  if (!_w.nextInspDate && _w.testDate && !_isExtVer()) _w.nextInspDate = _addMonths(_w.testDate, (certType === 'FA.3' || certType === 'FA.4') ? 6 : 12);
  navigate('fire-new');
}

export function fireUpdateSubtitle() {
  var hs = document.getElementById('firewiz-header-sub'); if (!hs) return;
  var addr1 = (_w.premAddr1||'').trim(); var pc = (_w.premPostcode||'').trim();
  var addrStr = [addr1, pc].filter(Boolean).join(', ');
  if (_w.baseRef && addrStr) {
    var yy = String(new Date().getFullYear()).slice(-2);
    var addrForRef = [addr1, (_w.premAddr2||'').trim()].filter(Boolean).join(' ');
    var score = _pcScore(pc); var aPart = _refAddrPart(addrForRef);
    _w.ref = _w.baseRef + yy + score + ' / ' + aPart;
    hs.textContent = _w.baseRef + ' · ' + addrStr;
  } else if (_w.baseRef) {
    hs.textContent = (_w.certType||'FA') + ' · ' + _w.baseRef + ' · Awaiting address…';
  } else if (_w.certType) {
    hs.textContent = _w.certType + (navigator.onLine ? ' · Reserving ref…' : ' · Number given on upload');
  } else { hs.textContent = (_isComm() || _isExtVer()) ? 'BS 5839-1 Fire Alarm' : 'BS 5839-6 Fire Alarm'; }
}

export function fireRenderStep() {
  var el = document.getElementById('fire-wizard-body'); if (!el) return;
  var s = _w.step;
  if (!_w._visited) _w._visited = {};
  _w._visited[s] = true;
  var tabsEl = document.getElementById('fire-step-tabs');
  var pbarEl = document.getElementById('fire-pbar-fill');
  if (tabsEl) {
    tabsEl.innerHTML = _stepLabels().map((lbl,i) => {
      var visited = !!_w._visited[i];
      var cls = i === s ? 'active' : visited ? 'done' : '';
      return `<button class="wiz-step-tab ${cls}" onclick="fireJumpStep(${i})" title="${lbl}"><span class="tab-num">${visited && i !== s ? '&#10003;' : i+1}</span><span class="tab-lbl">&nbsp;${lbl}</span></button>`;
    }).join('');
  }
  if (pbarEl) pbarEl.style.width = Math.round(s / (STEPS.length - 1) * 100) + '%';
  var html = '';
  if (_w._moveToNew && s !== STEPS.length - 1) {
    html += `<div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:6px;padding:8px 11px;margin-bottom:12px;display:flex;gap:7px;align-items:flex-start"><i class="fa-solid fa-arrows-rotate" style="color:#ea580c;font-size:13px;margin-top:1px;flex-shrink:0"></i><span style="font-size:12px;color:#9a3412;line-height:1.5"><strong>Moving this certificate to the new template.</strong> Some questions are new, so go through each step, then press Issue Certificate. Nothing is saved until you do.</span></div>`;
  }

  // ── Step 0: Certificate type ──────────────────────────────────────────────
  if (s === 0) {
    html += `<h2 class="wiz-title">Select Certificate Type</h2>`;
    if (_w._savedDraft) {
      html += `<div class="wiz-restore-bar"><span>Unsaved draft found (${_w._savedDraft.certType||'FA'})</span><button onclick="fireRestoreAutosave()" style="padding:4px 14px;border-radius:20px;border:none;background:var(--primary,#0e4d33);color:#fff;font-size:12px;cursor:pointer;font-weight:600;white-space:nowrap">Restore</button><button onclick="fireDiscardAutosave()" style="padding:4px 12px;border-radius:20px;border:1px solid var(--border);background:transparent;color:var(--muted);font-size:12px;cursor:pointer;white-space:nowrap">Discard</button></div>`;
    }
    html += `<div class="wiz-cat-label"><i class="fa-solid fa-house"></i> Domestic &nbsp;·&nbsp; BS 5839-6</div>`;
    html += `<div class="wiz-cards">`;
    CERT_TYPES.filter(ct => ct.domestic).forEach(ct => {
      html += `<div class="wiz-card${_w.certType===ct.id?' sel':''}" onclick="firePick('certType','${ct.id}')"><strong>${esc(ct.label)}</strong><span>${esc(ct.sub)}</span></div>`;
    });
    html += `</div>`;
    html += `<div class="wiz-cat-label" style="margin-top:10px"><i class="fa-solid fa-building"></i> Commercial &nbsp;·&nbsp; BS 5839-1</div>`;
    html += `<div class="wiz-cards">`;
    CERT_TYPES.filter(ct => !ct.domestic).forEach(ct => {
      html += `<div class="wiz-card${_w.certType===ct.id?' sel':''}" onclick="firePick('certType','${ct.id}')"><strong>${esc(ct.label)}</strong><span>${esc(ct.sub)}</span></div>`;
    });
    html += `</div>`;
    if (_w.certType) {
      var _visitTypes = _isComm()
        ? ['Quarterly Service','6-Monthly Service','Annual Service','Emergency Call-out','Commissioning','Handover Inspection','Other']
        : _isExtVer() ? ['Planned works','Emergency Call-out','Client request','Insurer request','Other']
        : ['Annual Service','Emergency Call-out','Commissioning','Handover Inspection','Other'];
      html += `<div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--border)">`;
      html += `<div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:10px"><i class="fa-solid fa-clipboard-list" style="margin-right:5px"></i>Visit Details</div>`;
      html += `<div class="wiz-field"><label>Visit type / purpose <span class="lbl-opt">(optional)</span></label><div class="chip-row">`;
      _visitTypes.forEach(function(v){ html += `<button class="chip${_w.visitType===v?' on':''}" onclick="firePick('visitType','${esc(v)}')">${esc(v)}</button>`; });
      html += `</div></div>`;
      html += `<div class="wiz-field"><label>Job / work order reference <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.jobRef||'')}" oninput="fireSet('jobRef',this.value)" placeholder="e.g. WO-2026-00123" style="max-width:200px"></div>`;
      html += `</div>`;
    }
    html += `<div class="wiz-nav"><button onclick="fireNext()" class="btn-primary" ${!_w.certType?'disabled':''}>Continue <i class="fa-solid fa-arrow-right"></i></button></div>`;

  // ── Step 1: Dates ─────────────────────────────────────────────────────────
  } else if (s === 1) {
    html += `<h2 class="wiz-title">Dates</h2>`;
    html += _isExtVer()
      ? `<p style="color:var(--muted);font-size:13px;margin-bottom:12px">${_w.certType === 'FA.5' ? 'On what day was the work done?' : 'On what day was the system verified?'} The next inspection date can be left blank: this certificate does not have to set one.</p>`
      : `<p style="color:var(--muted);font-size:13px;margin-bottom:12px">When was the test or visit, and when is the ${_isV2() ? 'first service' : 'next inspection'} due?</p>`;
    html += `<div id="fire-dates-mount"></div>`;
    html += `<div class="wiz-nav"><button onclick="fireBack()" class="btn-sm"><i class="fa-solid fa-arrow-left"></i> Back</button><button onclick="fireNext()" class="btn-primary">Continue to address <i class="fa-solid fa-arrow-right"></i></button></div>`;

  // ── Step 2: Premises ──────────────────────────────────────────────────────
  } else if (s === 2) {
    html += `<h2 class="wiz-title">Premises Details</h2>`;
    html += `<div class="wiz-field"><label>Premises Name <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.premisesName)}" oninput="fireSet('premisesName',this.value)" placeholder="e.g. Flat 3, Crown House"></div>`;
    html += `<div class="wiz-field"><label>Address Line 1 *</label><input id="fa-addr1" value="${esc(_w.premAddr1)}" oninput="fireSet('premAddr1',this.value);fireUpdateSubtitle()" placeholder="House no. & street"></div>`;
    html += `<div class="wiz-field"><label>Address Line 2</label><input value="${esc(_w.premAddr2)}" oninput="fireSet('premAddr2',this.value)" placeholder="District / area (optional)"></div>`;
    html += `<div class="wiz-field"><label>Town / City</label><input value="${esc(_w.premAddr3)}" oninput="fireSet('premAddr3',this.value)" placeholder="Town or city"></div>`;
    html += `<div class="wiz-field"><label>Postcode *</label><input value="${esc(_w.premPostcode)}" oninput="fireSet('premPostcode',this.value);fireUpdateSubtitle()" placeholder="e.g. SW1A 1AA" style="max-width:140px"></div>`;
    html += `<div class="wiz-field"><label>Number of floors / storeys <span class="lbl-opt">(optional)</span></label><input type="number" min="1" max="200" value="${esc(_w.premFloors||'')}" oninput="fireSet('premFloors',this.value)" placeholder="e.g. 3" style="max-width:100px"></div>`;
    html += `<div class="wiz-field"><label>Property Type</label><div class="chip-row">`;
    var showTypes = _w._ptShowMore ? PREMISES_TYPES : PREMISES_TYPES.slice(0,6);
    showTypes.forEach(pt => { html += `<button class="chip${_w.premisesType===pt?' on':''}" onclick="firePick('premisesType','${esc(pt)}')">${esc(pt)}</button>`; });
    if (!_w._ptShowMore) html += `<button class="chip" onclick="firePick('_ptShowMore',true);fireRenderStep()">More…</button>`;
    html += `</div></div>`;
    if ((_w.premisesType||'').includes('HMO')) {
      html += `<div class="wiz-field"><label>HMO licence reference <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.hmoLicenceRef||'')}" oninput="fireSet('hmoLicenceRef',this.value)" placeholder="e.g. HMO/2024/00456" style="max-width:220px"></div>`;
    }
    html += `<div style="margin-bottom:8px"><button onclick="firePickFromDirectory()" class="btn-sm"><i class="fa-solid fa-address-book"></i> Pick from directory</button></div>`;
    html += `<div class="wiz-nav"><button onclick="fireBack()" class="btn-sm"><i class="fa-solid fa-arrow-left"></i> Back</button><button onclick="fireNext()" class="btn-primary">Continue <i class="fa-solid fa-arrow-right"></i></button></div>`;

  // ── Step 3: Client ────────────────────────────────────────────────────────
  } else if (s === 3) {
    // Auto-prefill client address from premises on first visit to this step
    if (_w._clientAddrPrefilled !== false && !_w.clientAddr1 && !_w.clientAddr2 && !_w.clientAddr3 && !_w.clientPostcode && (_w.premAddr1 || _w.premPostcode)) {
      _w.clientAddr1 = _w.premAddr1; _w.clientAddr2 = _w.premAddr2;
      _w.clientAddr3 = _w.premAddr3; _w.clientPostcode = _w.premPostcode;
      _w._clientAddrPrefilled = true;
    }
    var cTypes = ['Building Owner','Landlord','Tenant','Facilities Manager','Managing Agent','Main Contractor'];
    html += `<h2 class="wiz-title">Client Details</h2>`;
    html += `<div class="wiz-field"><label>Client Name <span class="lbl-opt">(optional)</span></label><input id="fa-client-name" value="${esc(_w.clientName)}" oninput="fireSet('clientName',this.value)" placeholder="Full name or company"></div>`;
    html += `<div class="wiz-field"><label>Client Type</label><div class="chip-row">`;
    cTypes.forEach(ct => { html += `<button class="chip${_w.clientType===ct?' on':''}" onclick="firePick('clientType','${esc(ct)}')">${esc(ct)}</button>`; });
    html += `</div></div>`;
    var addrNote = _w._clientAddrPrefilled ? `<span style="font-size:11px;color:#15803d;font-weight:400;margin-left:6px"><i class="fa-solid fa-clone"></i> Copied from premises — click to change</span>` : '';
    html += `<div class="wiz-field"><label>Client Address Line 1 *${addrNote}</label><div class="aac-wrap"><input id="fa-caddr1" value="${esc(_w.clientAddr1)}" oninput="fireSet('clientAddr1',this.value)" onfocus="fireClientAddrFocus()" placeholder="House no. &amp; street"><div class="aac-drop" style="display:none"></div></div></div>`;
    html += `<div class="wiz-field"><label>Address Line 2</label><input value="${esc(_w.clientAddr2)}" oninput="fireSet('clientAddr2',this.value)"></div>`;
    html += `<div class="wiz-field"><label>Town / City</label><input value="${esc(_w.clientAddr3)}" oninput="fireSet('clientAddr3',this.value)"></div>`;
    html += `<div class="wiz-field"><label>Postcode *</label><input value="${esc(_w.clientPostcode)}" oninput="fireSet('clientPostcode',this.value)" style="max-width:140px"></div>`;
    html += `<div class="wiz-field"><label>Client Email (for auto-send)</label><input type="email" value="${esc(_w.clientEmail)}" oninput="fireSet('clientEmail',this.value)" placeholder="client@example.com"></div>`;
    if (_isComm()) {
      html += `<div class="wiz-field"><label>Contract / maintenance agreement reference <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.contractRef||'')}" oninput="fireSet('contractRef',this.value)" placeholder="e.g. MAINT-2026-001"></div>`;
    }
    html += `<div class="wiz-field"><label>Responsible Person <span class="lbl-opt">(on-site contact)</span></label><input value="${esc(_w.responsiblePerson)}" oninput="fireSet('responsiblePerson',this.value)" placeholder="Name of person responsible for premises"></div>`;
    html += `<div class="wiz-field"><label>Responsible Person Title <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.responsiblePersonTitle||'')}" oninput="fireSet('responsiblePersonTitle',this.value)" placeholder="e.g. Facilities Manager, Building Owner" style="max-width:280px"></div>`;
    html += `<div class="wiz-field"><label>Responsible Person Contact Number <span class="lbl-opt">(optional)</span></label><input type="tel" value="${esc(_w.responsiblePersonTel||'')}" oninput="fireSet('responsiblePersonTel',this.value)" placeholder="e.g. 07700 900123" style="max-width:200px"></div>`;
    html += `<div class="wiz-field"><label>Person in control at time of work <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.personInControl||'')}" oninput="fireSet('personInControl',this.value)" placeholder="Name and role of person present, e.g. Site Manager John Smith" style="max-width:320px"></div>`;
    html += `<div class="wiz-nav"><button onclick="fireBack()" class="btn-sm"><i class="fa-solid fa-arrow-left"></i> Back</button><button onclick="fireNext()" class="btn-primary">Continue <i class="fa-solid fa-arrow-right"></i></button></div>`;

  // ── FA.5 and FA.6: their own screens for System, the work or scope, Devices, Tests or Checks, Interfaces and Outcome ──
  // (Defects and Review are the same as for the other types.)
  } else if (_isExtVer() && ((s >= 4 && s <= 8) || s === 10)) {
    html += _extStep(s);

  // ── Step 4: System details ────────────────────────────────────────────────
  } else if (s === 4) {
    html += `<h2 class="wiz-title">System Details</h2>`;
    if (_w._sysPrefillNote) {
      html += `<div style="display:flex;gap:8px;align-items:flex-start;background:#f0fdf4;border:1px solid #86efac;border-radius:8px;padding:10px 13px;margin-bottom:12px"><i class="fa-solid fa-rotate" style="color:#16a34a;font-size:13px;margin-top:2px;flex-shrink:0"></i><span style="font-size:12px;color:#166534;line-height:1.5">${esc(_w._sysPrefillNote)}</span></div>`;
    }
    if (!_isComm()) {
      // Domestic grades A–F
      var _isDomPnl = /^[ABC]/.test(_w.sysGrade||'');
      if (_isV3() && _w.certType === 'FA.1') html += _respBlock();
      html += `<div class="wiz-field"><label>System Grade</label><div class="chip-row">`;
      DOM_GRADES.forEach(g => { html += `<button class="chip${_w.sysGrade===g?' on':''}" onclick="firePickGrade('${esc(g)}')">${esc(g)}</button>`; });
      html += `</div></div>`;
      if (_isDomPnl) {
        html += `<div style="display:flex;gap:7px;align-items:flex-start;background:#fdf5f0;border:1px solid #fca5a5;border-radius:6px;padding:8px 11px;margin-top:-4px;margin-bottom:4px"><i class="fa-solid fa-circle-info" style="color:#dc2626;font-size:12px;margin-top:2px;flex-shrink:0"></i><span style="font-size:12px;color:#991b1b;line-height:1.5"><strong>Panel grade (${_w.sysGrade.charAt(0)})</strong> — this installation includes a control panel. Enter panel details below. Interlink is handled through the panel.</span></div>`;
      } else if (_w.sysGrade && _w.sysGrade.startsWith('D1')) {
        html += `<div style="display:flex;gap:7px;align-items:flex-start;background:#eff6ff;border:1px solid #bfdbfe;border-radius:6px;padding:8px 11px;margin-top:-4px;margin-bottom:4px"><i class="fa-solid fa-circle-info" style="color:#2563eb;font-size:12px;margin-top:2px;flex-shrink:0"></i><span style="font-size:12px;color:#1e40af;line-height:1.5"><strong>Grade D1</strong> — mains-powered with a sealed, tamper-proof battery. Battery replacement records as <em>N/A</em> on all devices.</span></div>`;
      } else if (_w.sysGrade && _w.sysGrade.startsWith('D2')) {
        html += `<div style="display:flex;gap:7px;align-items:flex-start;background:#eff6ff;border:1px solid #bfdbfe;border-radius:6px;padding:8px 11px;margin-top:-4px;margin-bottom:4px"><i class="fa-solid fa-circle-info" style="color:#2563eb;font-size:12px;margin-top:2px;flex-shrink:0"></i><span style="font-size:12px;color:#1e40af;line-height:1.5"><strong>Grade D2</strong> — mains-powered with a user-replaceable standby battery (typically 9V PP3). Record whether battery was replaced during this visit.</span></div>`;
      } else if (_w.sysGrade && _w.sysGrade.startsWith('E')) {
        html += `<div style="display:flex;gap:7px;align-items:flex-start;background:#eff6ff;border:1px solid #bfdbfe;border-radius:6px;padding:8px 11px;margin-top:-4px;margin-bottom:4px"><i class="fa-solid fa-circle-info" style="color:#2563eb;font-size:12px;margin-top:2px;flex-shrink:0"></i><span style="font-size:12px;color:#1e40af;line-height:1.5"><strong>Grade E</strong> — mains-powered only, no standby battery. Not recommended for new installations per BS 5839-6:2019.</span></div>`;
      } else if (_w.sysGrade && _w.sysGrade.startsWith('F')) {
        html += `<div style="display:flex;gap:7px;align-items:flex-start;background:#eff6ff;border:1px solid #bfdbfe;border-radius:6px;padding:8px 11px;margin-top:-4px;margin-bottom:4px"><i class="fa-solid fa-circle-info" style="color:#2563eb;font-size:12px;margin-top:2px;flex-shrink:0"></i><span style="font-size:12px;color:#1e40af;line-height:1.5"><strong>Grade F</strong> — battery-powered only. F1 has sealed (tamper-proof) batteries; F2 has user-replaceable batteries. Suitable for temporary or supplementary protection only.</span></div>`;
      }
      html += `<div class="wiz-field"><label>System Category</label><div class="chip-row">`;
      DOM_CATS.forEach(c => { html += `<button class="chip${_w.sysCategory===c?' on':''}" onclick="firePick('sysCategory','${esc(c)}')">${esc(c)}</button>`; });
      html += `</div></div>`;
      if (_isV3() && _areasAsked()) html += _areasBlock();
      if (_isDomPnl) {
        html += `<div class="wiz-field"><label>Control Panel Make</label><input id="fa-dom-pmake" value="${esc(_w.sysDomPanelMake||'')}" oninput="fireSet('sysDomPanelMake',this.value)" placeholder="e.g. Advanced, EMS, Morley"></div>`;
        html += `<div class="wiz-field"><label>Control Panel Model</label><input id="fa-dom-pmodel" value="${esc(_w.sysDomPanelModel||'')}" oninput="fireSet('sysDomPanelModel',this.value)" placeholder="e.g. MX-4100"></div>`;
        html += `<div class="wiz-field"><label>Panel Serial No. <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.sysDomPanelSerial||'')}" oninput="fireSet('sysDomPanelSerial',this.value)" placeholder="e.g. AB12345678"></div>`;
        html += `<div class="wiz-field"><label>Firmware Version <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.sysDomPanelFirmware||'')}" oninput="fireSet('sysDomPanelFirmware',this.value)" placeholder="e.g. v2.3.1"></div>`;
        html += `<div class="wiz-field"><label>Number of Zones</label><input type="number" min="1" value="${esc(_w.sysDomZones||'')}" oninput="fireSet('sysDomZones',this.value)" style="max-width:100px" placeholder="e.g. 2"></div>`;
      } else {
        var _autoPs = _gradeDefaultPower(_w.sysGrade||'');
        html += `<div class="wiz-field"><label>Power Supply</label><div class="chip-row">`;
        ['230V AC mains only','230V AC mains + battery backup','Battery only'].forEach(p => {
          html += `<button class="chip${_w.sysPowerSupply===p?' on':''}" onclick="firePickPowerSupply('${esc(p)}')">${esc(p)}</button>`;
        });
        html += `</div>`;
        if (_autoPs && _w.sysPowerSupply === _autoPs) {
          html += `<div style="font-size:11px;color:var(--muted);margin-top:3px"><i class="fa-solid fa-wand-magic-sparkles" style="margin-right:3px"></i>Auto-set from grade — override above if needed</div>`;
        }
        html += `</div>`;
        html += `<div class="wiz-field"><label>Manufacturer / Make</label><input id="fa-sys-mfr" value="${esc(_w.sysMfr)}" oninput="fireSet('sysMfr',this.value)" placeholder="e.g. Aico, Kidde, FireAngel"></div>`;
        html += `<div class="wiz-field"><label>Model</label><input id="fa-sys-model" value="${esc(_w.sysModel)}" oninput="fireSet('sysModel',this.value)" placeholder="e.g. Ei650RF"></div>`;
      }
      html += `<div class="wiz-field"><label>Interlink Method</label><div class="chip-row">`;
      ['Wired','Radio (RF)','Not interlinked'].forEach(v => { html += `<button class="chip${_w.sysInterlinkMethod===v?' on':''}" onclick="firePick('sysInterlinkMethod','${esc(v)}')">${esc(v)}</button>`; });
      html += `</div></div>`;
      if (_w.sysGrade && !_w.sysGrade.startsWith('E')) {
        html += `<div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border)"><div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">Battery Details <span style="font-weight:400;text-transform:none">(optional)</span></div></div>`;
        html += `<div class="wiz-field"><label>Battery Type</label><input value="${esc(_w.batType||'')}" oninput="fireSet('batType',this.value)" placeholder="e.g. 9V PP3, 12V Sealed Lead Acid, Lithium cell"></div>`;
        html += `<div class="wiz-field"><label>Battery Installation Date</label><input value="${esc(_w.batInstallDate||'')}" oninput="fireSet('batInstallDate',this.value)" placeholder="DD/MM/YYYY" style="max-width:140px"></div>`;
        html += `<div class="wiz-field"><label>Next Replacement Due</label><input value="${esc(_w.batNextReplacement||'')}" oninput="fireSet('batNextReplacement',this.value)" placeholder="DD/MM/YYYY" style="max-width:140px"></div>`;
      }
      if (_w.certType === 'FA.1') {
        html += `<div class="wiz-field"><label>Installation Date <span class="lbl-opt">(date system first fitted)</span></label><input value="${esc(_w.installDate||_w.testDate||todayStr())}" oninput="fireSet('installDate',this.value)" placeholder="DD/MM/YYYY" style="max-width:140px"></div>`;
        html += `<div class="wiz-field"><label>Design / scheme reference <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.designRef||'')}" oninput="fireSet('designRef',this.value)" placeholder="e.g. drawing ref, specification no." style="max-width:280px"></div>`;
      } else if (_w.certType === 'FA.2') {
        html += `<div class="wiz-field"><label>Previous Service Date <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.prevServiceDate||'')}" oninput="fireSet('prevServiceDate',this.value)" placeholder="DD/MM/YYYY" style="max-width:140px"></div>`;
      }
    } else {
      // Commercial Grade A
      html += `<div class="wiz-field"><label>System Category</label><div class="chip-row">`;
      COM_CATS.forEach(c => { html += `<button class="chip${_w.sysCategory===c?' on':''}" onclick="firePick('sysCategory','${esc(c)}')">${esc(c)}</button>`; });
      html += `</div></div>`;
      if (_isV2()) {
        html += `<div class="wiz-field"><label>Areas protected *</label><textarea rows="2" oninput="fireSet('areasProtected',this.value)" placeholder="e.g. Communal areas only: entrance lobby, corridors and stairwells on all floors. The flats are not covered." style="width:100%;font-size:13px;resize:vertical">${esc(_w.areasProtected||'')}</textarea><div style="font-size:11px;color:var(--muted);margin-top:3px">Say which parts of the building the system covers. It is printed on the certificate.</div></div>`;
      } else if (_isV3() && _areasAsked()) {
        html += _areasBlock();
      }
      html += `<div class="wiz-field"><label>System Type</label><div class="chip-row">`;
      COM_TYPES.forEach(t => { html += `<button class="chip${_w.sysCommType===t?' on':''}" onclick="firePick('sysCommType','${esc(t)}')">${esc(t)}</button>`; });
      html += `</div></div>`;
      html += `<div class="wiz-field"><label>Control Panel Make</label><input id="fa-com-pmake" value="${esc(_w.sysPanelMake)}" oninput="fireSet('sysPanelMake',this.value)" placeholder="e.g. Advanced, Notifier, Gent"></div>`;
      html += `<div class="wiz-field"><label>Control Panel Model</label><input id="fa-com-pmodel" value="${esc(_w.sysPanelModel)}" oninput="fireSet('sysPanelModel',this.value)" placeholder="e.g. MX-4200"></div>`;
      html += `<div class="wiz-field"><label>Panel Serial No. <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.sysPanelSerial||'')}" oninput="fireSet('sysPanelSerial',this.value)" placeholder="e.g. SN-2024-00001"></div>`;
      html += `<div class="wiz-field"><label>Firmware Version <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.sysPanelFirmware||'')}" oninput="fireSet('sysPanelFirmware',this.value)" placeholder="e.g. v4.5.2"></div>`;
      html += `<div class="wiz-field"><label>Number of Zones</label><input type="number" min="1" value="${esc(_w.sysZones)}" oninput="fireSet('sysZones',this.value)" style="max-width:100px" placeholder="e.g. 4"></div>`;
      html += `<div class="wiz-field"><label>Number of Loops (addressable)</label><input type="number" min="0" value="${esc(_w.sysLoops)}" oninput="fireSet('sysLoops',this.value)" style="max-width:100px" placeholder="0"></div>`;
      if (_isV2()) {
        html += `<div class="wiz-field"><label>Number of sounders / beacons fitted</label><input type="number" min="0" value="${esc(_w.sysSounders||'')}" oninput="fireSet('sysSounders',this.value)" style="max-width:100px" placeholder="e.g. 6"></div>`;
      }
      html += `<div class="wiz-field"><label>BAFE Scheme No. <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.sysBafe)}" oninput="fireSet('sysBafe',this.value)" placeholder="e.g. SP203"></div>`;
      html += `<div class="wiz-field"><label>FIA Member No. <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.sysFia)}" oninput="fireSet('sysFia',this.value)" placeholder="e.g. 12345"></div>`;
      html += `<div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border)"><div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">Battery Details <span style="font-weight:400;text-transform:none">(optional)</span></div></div>`;
      html += `<div class="wiz-field"><label>Battery Type</label><input value="${esc(_w.batType||'')}" oninput="fireSet('batType',this.value)" placeholder="e.g. 24V Sealed Lead Acid, Lithium"></div>`;
      html += `<div class="wiz-field"><label>Battery Installation Date</label><input value="${esc(_w.batInstallDate||'')}" oninput="fireSet('batInstallDate',this.value)" placeholder="DD/MM/YYYY" style="max-width:140px"></div>`;
      html += `<div class="wiz-field"><label>Next Replacement Due</label><input value="${esc(_w.batNextReplacement||'')}" oninput="fireSet('batNextReplacement',this.value)" placeholder="DD/MM/YYYY" style="max-width:140px"></div>`;
      if (_isV2()) {
        html += `<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px 12px"><div class="wiz-field"><label>Capacity (Ah)</label><input type="number" min="0" step="any" value="${esc(_w.batCapacityAh||'')}" oninput="fireSet('batCapacityAh',this.value)" placeholder="e.g. 7"></div><div class="wiz-field"><label>Standby load (mA)</label><input type="number" min="0" step="any" value="${esc(_w.batStandbyMa||'')}" oninput="fireSet('batStandbyMa',this.value)" placeholder="e.g. 120"></div><div class="wiz-field"><label>Alarm load (mA)</label><input type="number" min="0" step="any" value="${esc(_w.batAlarmMa||'')}" oninput="fireSet('batAlarmMa',this.value)" placeholder="e.g. 450"></div></div>`;
      }
      html += `<div class="wiz-field"><label>Agreed limitations &amp; with whom <span class="lbl-opt">(optional)</span></label><textarea rows="2" oninput="fireSet('agreedLimitations',this.value)" placeholder="e.g. Limited to zones 1–3 only, agreed with client on 01/11/2026" style="width:100%;font-size:13px;resize:vertical">${esc(_w.agreedLimitations||'')}</textarea></div>`;
      html += `<div class="wiz-field"><label>${_isV2() ? 'Date of commissioning' : 'System commissioning date'} <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.sysCommissionDate||'')}" oninput="fireSet('sysCommissionDate',this.value)" placeholder="DD/MM/YYYY" style="max-width:140px"></div>`;
      if (_isV3() && _w.certType === 'FA.4') html += `<div class="wiz-field"><label>Date of acceptance <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.sysAcceptDate||'')}" oninput="fireSet('sysAcceptDate',this.value)" placeholder="DD/MM/YYYY" style="max-width:140px"><div style="font-size:11px;color:var(--muted);margin-top:3px">When the client accepted the system, if you know. Six-monthly servicing is counted from this date, and a visit 5 to 7 months after the last one is acceptable.</div></div>`;
      html += `<div class="wiz-field"><label>As-fitted drawing / scheme reference <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.sysDrawingRef||'')}" oninput="fireSet('sysDrawingRef',this.value)" placeholder="e.g. DWG-2024-001, rev B"></div>`;
      if (_isV2()) html += _v2WorkBlock();
      html += `<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border)"><div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">Monitoring &amp; Site Records</div></div>`;
      if (_isV2()) {
        html += `<div class="wiz-field"><label>What decided the category?</label><div class="chip-row">`;
        V2_CATEGORY_BASIS.forEach(function(v){ html += `<button class="chip${_w.sysCategoryRiskAssessment===v?' on':''}" onclick="firePick('sysCategoryRiskAssessment','${esc(v)}')">${esc(v)}</button>`; });
        html += `</div></div>`;
      } else {
        html += `<div class="wiz-field"><label>System category confirmed matches risk assessment?</label><div class="chip-row">`;
        ['Yes — confirmed','Deviation noted','N/A'].forEach(function(v){ html += `<button class="chip${_w.sysCategoryRiskAssessment===v?' on':''}" onclick="firePick('sysCategoryRiskAssessment','${esc(v)}')">${esc(v)}</button>`; });
        html += `</div></div>`;
      }
      html += `<div class="wiz-field"><label>Monitoring contract / ARC account reference <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.monitoringContractRef||'')}" oninput="fireSet('monitoringContractRef',this.value)" placeholder="e.g. ADT-00123456"></div>`;
      html += `<div class="wiz-field"><label>Keyholders confirmed with ARC?</label><div class="chip-row">`;
      ['Yes — confirmed','No — requires update','N/A — not monitored'].forEach(function(v){ html += `<button class="chip${_w.keyholdersConfirmed===v?' on':''}" onclick="firePick('keyholdersConfirmed','${esc(v)}')">${esc(v)}</button>`; });
      html += `</div></div>`;
      html += `<div class="wiz-field"><label>Log book location <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.logBookLocation||'')}" oninput="fireSet('logBookLocation',this.value)" placeholder="e.g. Main reception, plant room, manager's office"></div>`;
      html += `<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border)"><div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">Wiring &amp; Signal</div></div>`;
      html += `<div class="wiz-field"><label>Cable type <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.cableType||'')}" oninput="fireSet('cableType',this.value)" placeholder="e.g. BS 7629-1 Enhanced Fire Resistant, Standard CCA, SWA"></div>`;
      html += `<div class="wiz-field"><label>Alarm signal type <span class="lbl-opt">(optional)</span></label><div class="chip-row">`;
      ['Continuous','Pulsed','Phased Evacuation (Alert then Evacuation)','Other'].forEach(function(v){ html += `<button class="chip${_w.alarmSignalType===v?' on':''}" onclick="firePick('alarmSignalType','${esc(v)}')">${esc(v)}</button>`; });
      html += `</div></div>`;
      html += `<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border)"><div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">Panel Security &amp; Age</div></div>`;
      html += `<div class="wiz-field"><label>Panel access level confirmed <span class="lbl-opt">(BS EN 54-2)</span></label><div class="chip-row">`;
      ['Level 1 (Normal)','Level 2 (Service)','Level 3 (Management)','Level 4 (Manufacturer)'].forEach(function(v){ html += `<button class="chip${_w.panelAccessLevel===v?' on':''}" onclick="firePick('panelAccessLevel','${esc(v)}')">${esc(v)}</button>`; });
      html += `</div></div>`;
      if (!_isV2()) html += `<div class="wiz-field"><label>System age <span class="lbl-opt">(years installed — optional)</span></label><input type="number" min="0" max="99" value="${esc(_w.sysAge||'')}" oninput="fireSet('sysAge',this.value)" placeholder="e.g. 8" style="max-width:80px">`;
      if (!_isV2() && parseInt(_w.sysAge||'0') >= 10) html += `<div style="font-size:11px;color:#b45309;margin-top:4px"><i class="fa-solid fa-triangle-exclamation" style="margin-right:3px"></i>System is 10+ years old — consider recommending a full system review</div>`;
      if (!_isV2()) html += `</div>`;
      html += `<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border)"><div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">${_isV2() ? 'Fire Risk Assessment' : 'Fire Risk Assessment &amp; Inspection History'} <span style="font-weight:400;text-transform:none">(optional)</span></div></div>`;
      html += `<div class="wiz-field"><label>Fire risk assessment reference</label><input value="${esc(_w.fraRef||'')}" oninput="fireSet('fraRef',this.value)" placeholder="e.g. FRA-2024-001"></div>`;
      html += `<div class="wiz-field"><label>Fire risk assessment date</label><input value="${esc(_w.fraDate||'')}" oninput="fireSet('fraDate',this.value)" placeholder="DD/MM/YYYY" style="max-width:140px"></div>`;
      if (_w.certType === 'FA.4' || (_w.certType === 'FA.3' && !_isV2())) {
        html += `<div class="wiz-field"><label>Date of last full inspection</label><input value="${esc(_w.prevInspDate||'')}" oninput="fireSet('prevInspDate',this.value)" placeholder="DD/MM/YYYY" style="max-width:140px"></div>`;
      }
    }
    var _deptLabel = _isComm() ? 'Variations from BS 5839-1:2025 <span class="lbl-opt">(leave blank if none' + (_isV2() ? ' — the certificate will say None' : '') + ')</span>' : 'Departures / variations <span class="lbl-opt">(optional)</span>';
    var _deptPlaceholder = _isComm() ? 'Any agreed variations from BS 5839-1:2025, with the reason…' : 'Any agreed departures from BS 5839-6 standard requirements, with justification…';
    if (_isV3()) html += _varBlock();
    else html += `<div class="wiz-field" style="margin-top:8px"><label>${_deptLabel}</label><textarea rows="2" oninput="fireSet('departuresNotes',this.value)" placeholder="${_deptPlaceholder}" style="width:100%;font-size:13px;resize:vertical">${esc(_w.departuresNotes||'')}</textarea></div>`;
    html += `<div class="wiz-nav"><button onclick="fireBack()" class="btn-sm"><i class="fa-solid fa-arrow-left"></i> Back</button><button onclick="fireNext()" class="btn-primary">Continue <i class="fa-solid fa-arrow-right"></i></button></div>`;

  // ── Step 5: Schedule of Items Inspected ──────────────────────────────────
  } else if (s === 5) {
    // Silent pre-select from Annex G if already filled there
    if (_isComm() && !_isV2() && _w.annexGChecks && Object.keys(_w.annexGChecks).length) {
      if (!_w.scheduleItems) _w.scheduleItems = {};
      Object.entries(_ANNEX_SCHED_MAP).forEach(function(e){var v=_w.annexGChecks[e[0]]||'';if(v&&!_w.scheduleItems[e[1]])_w.scheduleItems[e[1]]=v;});
    }
    var _schedDefs = _isComm() ? _comSchedDefs() : DOM_SCHEDULE_ITEMS;
    var _sItems = _w.scheduleItems || {};
    html += `<h2 class="wiz-title">${_isV2() ? 'Commissioning Checklist' : 'Schedule of Items Inspected'}</h2>`;
    html += `<p style="font-size:12px;color:var(--muted);margin-bottom:12px">Record the result for each item — P&nbsp;=&nbsp;Pass, F&nbsp;=&nbsp;Fail, N/A&nbsp;=&nbsp;Not applicable or not installed.</p>`;
    if (_isV3() && _w.certType === 'FA.4') html += _v3Note('Some checks are only done at the annual visit, and they say so. On a visit where a check is not done, mark it N/A.');
    var _hasFitBlank = _schedDefs.some(function(sec) { return sec[1].some(function(it) { return !_sItems[it[0]] && _ifFitted(it[0]); }); });
    html += _bulkBar('schedule', _hasFitBlank
      ? 'Pass all skips equipment that may not be fitted. Tap Pass on any that is, then set the rest N/A.'
      : 'Fills every item you have not answered yet. You can still change any item.');
    _schedDefs.forEach(function(section) {
      var sTitle = section[0], sItems = section[1];
      html += `<div style="margin-bottom:14px">`;
      html += `<div style="font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#c01818;border-bottom:2px solid #e08830;padding-bottom:5px;margin-bottom:8px">${sTitle}</div>`;
      sItems.forEach(function(item) {
        var id = item[0], lbl = item[1], v = _sItems[id] || '';
        var _fitHint = _SCHED_IF_FITTED.has(id) && !/\((if|or confirmed)/i.test(lbl) ? ' <span style="font-size:10.5px;color:var(--muted)">(if fitted)</span>' : '';
        html += `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 0;border-bottom:1px solid var(--border)">`;
        html += `<span style="font-size:12.5px;flex:1;line-height:1.3">${esc(lbl)}${_fitHint}</span>`;
        html += `<div style="display:flex;gap:3px;flex-shrink:0">`;
        [['PASS','P','chip-pass'],['FAIL','F','chip-fail'],['N/A','N/A','']].forEach(function(opt) {
          html += `<button class="chip chip-sm ${opt[2]}${v===opt[0]?' on':''}" onclick="fireSetScheduleItem('${id}','${opt[0]}')">${opt[1]}</button>`;
        });
        html += `</div></div>`;
      });
      html += `</div>`;
    });
    var _schedTotal = 0, _schedFilled = 0;
    _schedDefs.forEach(function(sec) { sec[1].forEach(function(item) { _schedTotal++; if ((_sItems[item[0]]||'').length) _schedFilled++; }); });
    html += `<div style="font-size:11px;color:var(--muted);margin-top:4px;text-align:right">${_schedFilled} of ${_schedTotal} items recorded</div>`;
    html += `<div class="wiz-field" style="margin-top:14px"><label>Schedule notes <span class="lbl-opt">(optional)</span></label><textarea rows="2" oninput="fireSetSchedNote(this.value)" placeholder="e.g. Zone 3 door holder not tested — awaiting replacement part. Items in Section D checked on rotation basis." style="width:100%;font-size:13px">${esc((_w.scheduleNotes&&_w.scheduleNotes['_general'])||'')}</textarea></div>`;
    html += `<div class="wiz-nav"><button onclick="fireBack()" class="btn-sm"><i class="fa-solid fa-arrow-left"></i> Back</button><button onclick="fireNext()" class="btn-primary">Continue <i class="fa-solid fa-arrow-right"></i></button></div>`;

  // ── Step 6: Detectors ─────────────────────────────────────────────────────
  } else if (s === 6) {
    var _dets4 = _w.detectors || [];
    var _hasDetList = _dets4.length > 0;
    var _autoTotal4 = _hasDetList ? String(_dets4.length) : '';
    var _autoPass4  = _hasDetList ? String(_dets4.filter(function(d){return d.result==='PASS';}).length) : '';
    var _autoFail4  = _hasDetList ? String(_dets4.filter(function(d){return d.result==='FAIL';}).length) : '';
    var _autoTest4  = _hasDetList ? String(_dets4.filter(function(d){return d.result==='PASS'||d.result==='FAIL';}).length) : '';
    var _sTotal  = _hasDetList ? _autoTotal4 : (_w.detTotal||'');
    var _sPass   = _hasDetList ? _autoPass4  : (_w.detPass||'');
    var _sFail   = _hasDetList ? _autoFail4  : (_w.detFail||'');
    var _sTested = _hasDetList ? _autoTest4  : (_w.detTested||'');
    var _rdonly  = _hasDetList ? ' readonly style="background:var(--surface2);color:var(--muted)"' : '';
    html += `<h2 class="wiz-title">Detectors &amp; Devices</h2>`;
    html += `<div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:8px;margin-bottom:12px;background:var(--surface2);border-radius:8px;padding:12px">`;
    html += `<div class="wiz-field" style="margin:0"><label style="font-size:11px;text-transform:uppercase;letter-spacing:.04em">Total</label><input type="number" min="0" value="${esc(_sTotal)}"${_rdonly} oninput="fireSet('detTotal',this.value);fireDetCalc()" placeholder="0" style="text-align:center;font-size:18px;font-weight:700;padding:6px;max-width:100%"></div>`;
    html += `<div class="wiz-field" style="margin:0"><label style="font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:#15803d">Passed</label><input type="number" min="0" value="${esc(_sPass)}"${_rdonly} oninput="fireSet('detPass',this.value);fireDetCalc()" placeholder="0" style="text-align:center;font-size:18px;font-weight:700;padding:6px;color:#15803d;max-width:100%"></div>`;
    var _rdFailStyle = _hasDetList ? ';background:var(--surface2)' : '';
    html += `<div class="wiz-field" style="margin:0"><label style="font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:#dc2626">Failed</label><input type="number" min="0" value="${esc(_sFail)}"${_hasDetList?' readonly':''} oninput="fireSet('detFail',this.value)" style="text-align:center;font-size:18px;font-weight:700;padding:6px;color:#dc2626${_rdFailStyle};max-width:100%"></div>`;
    html += `<div class="wiz-field" style="margin:0"><label style="font-size:11px;text-transform:uppercase;letter-spacing:.04em">Tested</label><input type="number" min="0" value="${esc(_sTested)}"${_rdonly} oninput="fireSet('detTested',this.value)" placeholder="0" style="text-align:center;font-size:18px;font-weight:700;padding:6px;max-width:100%"></div>`;
    html += `</div>`;
    if (_hasDetList) {
      html += `<div style="font-size:11px;color:var(--muted);margin:-4px 0 10px"><i class="fa-solid fa-wand-magic-sparkles" style="margin-right:3px"></i>Counts auto-calculated from device list below</div>`;
    } else {
      html += `<div style="font-size:11px;color:var(--muted);margin:-4px 0 10px">Enter summary counts above, or add individual device records below — both optional.</div>`;
    }
    if (!_isComm()) {
      // FA.1 / FA.2: whether the printed device list has a Battery column at all. Left alone it prints, as it always did.
      var _bcNo = _w.batCol === 'No';
      html += `<div class="wiz-field" style="margin:0 0 12px"><label>Print the Battery column on the certificate?</label><div class="chip-row"><button class="chip${_bcNo?'':' on'}" onclick="firePick('batCol','Yes')">Yes</button><button class="chip${_bcNo?' on':''}" onclick="firePick('batCol','No')">No</button></div>${_bcNo ? '<div style="font-size:11px;color:var(--muted);margin-top:4px">The device list prints Location, Device type, Make / Model and Result only. The battery answers below are not asked and not printed.</div>' : ''}</div>`;
    }
    if (_bulkApply('devices', 'pass', true).done >= 2) html += _bulkBar('devices', 'Sets every device with no result yet to Pass. Change any that failed.');
    html += `<div id="fire-det-cards">`;
    _dets4.forEach(function(det, i) { html += _detCard(det, i); });
    html += `</div>`;
    html += `<button onclick="fireAddDetector()" class="fire-det-add-btn"><i class="fa-solid fa-plus"></i> Add device</button>`;
    if (_plansOn()) html += plansCardHtml(_w, 'fire');
    html += `<div class="wiz-nav"><button onclick="fireBack()" class="btn-sm"><i class="fa-solid fa-arrow-left"></i> Back</button><button onclick="fireNext()" class="btn-primary">Continue <i class="fa-solid fa-arrow-right"></i></button></div>`;

  // ── Step 7: Testing results ───────────────────────────────────────────────
  } else if (s === 7) {
    if (!_w.annexFa2Checks) _w.annexFa2Checks = {};
    if (_w.sysInterlinkMethod === 'Not interlinked') { _w.tInterlinked = 'N/A'; _w.annexFa2Checks.s03 = 'N/A'; }
    if (_w.coAlarmsPresent === 'No' || _w.coAlarmsPresent === 'N/A') _w.tCO = 'N/A';
    if (_w.sysPowerSupply === 'Mains') { _w.tBattery = 'N/A'; _w.annexFa2Checks.s04 = 'N/A'; }
    html += `<h2 class="wiz-title">Testing Results</h2>`;
    if (!_isComm()) {
      // Domestic tests
      var _isDomPnlTest = /^[ABC]/.test(_w.sysGrade||'');
      if (_isDomPnlTest) {
        html += _testRow('Mains supply test', 'tMains', ['PASS','FAIL','N/A']);
        html += _testRow('Battery / PSU standby test', 'tBattery', ['PASS','FAIL','N/A']);
        html += _testRow('Fault simulation test', 'tFaultSim', ['PASS','FAIL','N/A']);
      }
      html += _testRow('Functional test (each device activates alarm)', 'tFunctional', ['PASS','FAIL','N/A']);
      html += _testRow('Interlinked test (all sound when one activates)', 'tInterlinked', ['PASS','FAIL','N/A']);
      if (!_isDomPnlTest) {
        html += _testRow('Battery backup / standby test', 'tBattery', ['PASS','FAIL','N/A']);
      }
      html += `<div class="wiz-field"><label>CO alarms fitted?</label><div class="chip-row">`;
      ['Yes','No','N/A'].forEach(function(v) { html += `<button class="chip${_w.coAlarmsPresent===v?' on':''}" onclick="firePick('coAlarmsPresent','${v}');fireRenderStep()">${v}</button>`; });
      html += `</div></div>`;
      if (_w.coAlarmsPresent === 'N/A') {
        html += `<div style="display:flex;gap:7px;align-items:flex-start;margin:-4px 0 8px 0"><i class="fa-solid fa-circle-info" style="color:#2563eb;font-size:12px;margin-top:3px;flex-shrink:0"></i><div style="flex:1"><div style="font-size:12px;color:var(--muted);margin-bottom:5px">Why N/A? <span style="font-size:11px">(optional)</span></div><div class="chip-row">`;
        ['No combustion appliance present'].forEach(function(v) { html += `<button class="chip${_w.coAlarmNaReason===v?' on':''}" onclick="firePick('coAlarmNaReason','${esc(v)}')">${esc(v)}</button>`; });
        html += `</div><div style="font-size:11px;color:var(--muted);margin-top:5px;line-height:1.4">If a combustion appliance is present and no CO alarm is fitted, record as a defect in the Defects step.</div></div></div></div>`;
      } else if (_w.coAlarmsPresent) { _w.coAlarmNaReason = ''; }
      html += _testRow('CO alarm test (if applicable)', 'tCO', ['PASS','FAIL','N/A']);
      if (_w.coAlarmsPresent === 'Yes') {
        html += `<div class="wiz-field"><label>CO alarm linked system reference <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.coLinkedSystem)}" oninput="fireSet('coLinkedSystem',this.value)" placeholder="e.g. Linked to gas boiler — Worcester Bosch" style="max-width:320px"></div>`;
      }
      if (_isV3()) html += _alarmRecBlock();
      // BS 5839-6 inspection / commissioning checklist
      var _faChecks = _w.certType === 'FA.2' ? FA2_CHECKS : (_w.certType === 'FA.1' ? FA1_CHECKS : null);
      if (_faChecks) {
        var _checkTitle = _w.certType === 'FA.2' ? 'Inspection Checks' : 'Commissioning Checks';
        html += `<div style="margin-top:16px;padding-top:12px;border-top:1px solid var(--border)"><div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">${_checkTitle}</div>`;
        html += _bulkBar('checks', 'Fills every check you have not answered yet.');
        _faChecks.forEach(function(c) {
          var v = (_w.annexFa2Checks||{})[c.id] || '';
          html += `<div class="wiz-field" style="margin-bottom:8px"><label style="font-size:12.5px">${esc(c.label)}</label><div class="chip-row">`;
          ['PASS','FAIL','N/A'].forEach(function(opt) {
            var cls2 = opt==='PASS'?'chip-pass':opt==='FAIL'?'chip-fail':'chip-na';
            var ico = opt==='PASS'?'<i class="fa-solid fa-check" style="font-size:10px;margin-right:2px"></i>':opt==='FAIL'?'<i class="fa-solid fa-xmark" style="font-size:10px;margin-right:2px"></i>':'';
            html += `<button class="chip ${cls2}${v===opt?' on':''}" onclick="fireSetFaCheck('${c.id}','${opt}')">${ico}${opt}</button>`;
          });
          html += `</div></div>`;
        });
        html += `</div>`;
      }
      if (_isV3()) html += _commStmtBlock();
    } else {
      // Commercial tests
      html += _bulkBar('tests', 'Fills the results you have not answered yet. The key switch is left for you as it may not be fitted, and so is any test the schedule marks as failed.');
      html += _testRow('Mains supply test', 'tMains', ['PASS','FAIL']);
      html += `<div class="wiz-field"><label>Battery standby duration (hours)</label><input value="${esc(_w.tBatDuration)}" oninput="fireSet('tBatDuration',this.value)" placeholder="e.g. 24h rated / 25h achieved" style="max-width:240px"></div>`;
      html += _testRow('Battery standby test result', 'tBatResult', ['PASS','FAIL']);
      html += _testRow('Sounder / beacon test (dB level adequate)', 'tSounder', ['PASS','FAIL']);
      html += `<div class="wiz-field"><label>Mains supply voltage (V) <span class="lbl-opt">(optional)</span></label><input type="number" value="${esc(_w.tMainsVolts)}" oninput="fireSet('tMainsVolts',this.value)" placeholder="e.g. 230" style="max-width:120px"></div>`;
      html += `<div class="wiz-field"><label>Battery voltage (V) <span class="lbl-opt">(optional)</span></label><input type="number" value="${esc(_w.tBatVolts)}" oninput="fireSet('tBatVolts',this.value)" placeholder="e.g. 27.4" style="max-width:120px"></div>`;
      if (_isV2()) {
        html += `<div class="wiz-field"><label>Sound level measured (dB(A)) <span class="lbl-opt">(optional)</span></label><input type="number" value="${esc(_w.tSounderDb)}" oninput="fireSet('tSounderDb',this.value)" placeholder="e.g. 75" style="max-width:120px"></div>`;
        html += `<div class="wiz-field"><label>Where it was measured <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.tSounderNote||'')}" oninput="fireSet('tSounderNote',this.value)" placeholder="e.g. Quietest point: end of the first-floor corridor"></div>`;
      } else {
        html += `<div class="wiz-field"><label>Sounder level (dB) <span class="lbl-opt">(optional)</span></label><input type="number" value="${esc(_w.tSounderDb)}" oninput="fireSet('tSounderDb',this.value)" placeholder="e.g. 75" style="max-width:120px"></div>`;
      }
      html += `<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border)"><div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">Technical Measurements <span style="font-weight:400;text-transform:none;letter-spacing:0">(optional — record where measured)</span></div></div>`;
      html += `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 12px">`;
      html += `<div class="wiz-field"><label>Battery standby voltage (V)</label><input type="number" value="${esc(_w.tBatStandbyV)}" oninput="fireSet('tBatStandbyV',this.value)" placeholder="e.g. 27.4"></div>`;
      html += `<div class="wiz-field"><label>Battery load voltage (V)</label><input type="number" value="${esc(_w.tBatLoadV)}" oninput="fireSet('tBatLoadV',this.value)" placeholder="e.g. 26.1"></div>`;
      html += `<div class="wiz-field"><label>Earth fault loop voltage (V)</label><input type="number" value="${esc(_w.tEarthFaultV)}" oninput="fireSet('tEarthFaultV',this.value)" placeholder="e.g. 0.4"></div>`;
      html += `<div class="wiz-field"><label>Pre-alarm threshold</label><input value="${esc(_w.tPreAlarmThreshold)}" oninput="fireSet('tPreAlarmThreshold',this.value)" placeholder="e.g. 20% / Level 1"></div>`;
      html += `<div class="wiz-field"><label>Alarm output delay (sec)</label><input type="number" value="${esc(_w.tAlarmDelay)}" oninput="fireSet('tAlarmDelay',this.value)" placeholder="e.g. 30"></div>`;
      html += `</div>`;
      html += `<div class="wiz-field" style="margin-top:4px"><label>Zone resistance readings (Ω) <span class="lbl-opt">one per line, e.g. Zone 1: 42 Ω</span></label><textarea rows="4" oninput="fireSet('tZoneResistances',this.value)" placeholder="Zone 1: 42 Ω\nZone 2: 38 Ω\nZone 3: 41 Ω" style="width:100%;font-family:monospace;font-size:12.5px;resize:vertical">${esc(_w.tZoneResistances||'')}</textarea></div>`;
      html += `<div class="wiz-field"><label>Devices tested on rotation this visit <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.tRotationRecord)}" oninput="fireSet('tRotationRecord',this.value)" placeholder="e.g. Zone 1 optical detectors (5 of 12 rotated)"></div>`;
      html += _testRow('Visual indicators test', 'tVisual', ['PASS','FAIL']);
      html += _testRow('Zone isolation test', 'tZoneIso', ['PASS','FAIL','N/A']);
      html += _testRow('Fault simulation test', 'tFaultSim', ['PASS','FAIL','N/A']);
      html += _testRow('Engineer key switch / access control', 'tKeySwitch', ['PASS','FAIL','N/A']);
      if (!_isV2()) {
      // Silent pre-select from Schedule if already filled there
      if (_w.scheduleItems && Object.keys(_w.scheduleItems).length) {
        if (!_w.annexGChecks) _w.annexGChecks = {};
        Object.entries(_ANNEX_SCHED_MAP).forEach(function(e){var v=_w.scheduleItems[e[1]]||'';if(v&&!_w.annexGChecks[e[0]])_w.annexGChecks[e[0]]=v;});
      }
      var _annexG = _w.annexGChecks || {};
      var _AG = [['Control Equipment',[['ctrl_panel','Control panel — all indicators operational'],['fault_log','Fault log reviewed and entries noted'],['weekly_log','Weekly test log reviewed and up to date']]],['Power Supply',[['mains_supply','Mains supply confirmed operational'],['bat_inspect','Battery terminals and connections inspected'],['bat_voltage','Battery voltage measured and recorded'],['standby_dur','Standby battery duration test satisfactory']]],['Detection',[['call_pts','Manual call points tested (all or rotation)'],['det_rotation','Detectors tested on rotation basis per schedule'],['beam_det','Beam detectors aligned and tested (if installed)'],['aspirating','Aspirating detection system tested (if installed)']]],['Warning Devices',[['sounders','All sounders tested — dB levels adequate'],['visual_alarms','Visual alarm devices tested and operational']]],['Ancillary Functions',[['zone_iso','Zone isolation tested and restored'],['fault_sim','Fault simulation tested and cleared'],['remote_mon','Remote monitoring / receiving centre checked']]],['Documentation',[['drawings','As-installed drawings present and up to date'],['cause_effect','Cause and effect documentation available'],['log_book','Log book available with entries up to date'],['repair_arr','24-hour emergency callout arrangements confirmed']]]];
      html += `<div style="margin-top:16px;padding-top:12px;border-top:1px solid var(--border)"><p style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:6px">Annex G Inspection Checklist</p></div>`;
      _AG.forEach(function(g) {
        html += `<p style="font-size:11px;font-weight:600;color:var(--fg);margin:8px 0 2px;letter-spacing:.02em">${g[0]}</p>`;
        g[1].forEach(function(item) {
          var id=item[0],lbl=item[1],v=_annexG[id]||'';
          html += `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 0;border-bottom:1px solid var(--border)"><span style="font-size:12px;flex:1;line-height:1.3">${lbl}</span><div style="display:flex;gap:3px;flex-shrink:0"><button class="chip chip-sm${v==='PASS'?' on chip-sat':''}" onclick="fireSetAnnexG('${id}','PASS')">P</button><button class="chip chip-sm${v==='FAIL'?' on chip-unsat':''}" onclick="fireSetAnnexG('${id}','FAIL')">F</button><button class="chip chip-sm${v==='N/A'?' on':''}" onclick="fireSetAnnexG('${id}','N/A')">N/A</button></div></div>`;
        });
      });
      }
    }
    html += `<div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border)"><div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">Test Method &amp; Verification</div></div>`;
    html += `<div class="wiz-field"><label>Test method used <span class="lbl-opt">(optional)</span></label><div class="chip-row">`;
    ['Aerosol / simulated smoke','Heat gun / simulated heat','Functional test only','Aspirator','Substitution test','Rotation basis per schedule'].forEach(function(v){ html += `<button class="chip${_w.testMethod===v?' on':''}" onclick="firePick('testMethod','${esc(v)}')">${esc(v)}</button>`; });
    html += `</div></div>`;
    html += `<div class="wiz-field"><label>Zonal verification confirmed <span class="lbl-opt">(zones match design)</span></label><div class="chip-row">`;
    ['Yes — all zones verified','Partial — see notes','No — discrepancy found','N/A'].forEach(function(v){ html += `<button class="chip${_w.zonalVerification===v?' on':''}" onclick="firePick('zonalVerification','${esc(v)}')">${esc(v)}</button>`; });
    html += `</div></div>`;
    html += `<div class="wiz-field" style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border)"><label style="display:flex;align-items:center;justify-content:space-between">Limitations of inspection <span class="lbl-opt">(optional)</span><button id="fire-lim-ai-btn" onclick="fireRewriteLimitations()" title="Rewrite with AI" style="font-size:11px;font-weight:600;padding:3px 10px;border-radius:6px;border:1px solid var(--border);background:var(--surface);cursor:pointer;display:flex;align-items:center;gap:5px;color:var(--fg);letter-spacing:.02em"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l2.4 7.4H22l-6.2 4.5 2.4 7.4L12 17l-6.2 4.3 2.4-7.4L2 9.4h7.6z"/></svg> AI Rewrite</button></label><div style="position:relative"><textarea rows="2" oninput="fireInspLimInput(this.value)" onblur="fireLimBlur(this.value)" placeholder="e.g. Concealed cables not accessible for inspection. Loft hatch locked — detectors in loft space not tested." style="width:100%;font-size:13px;resize:vertical">${esc(_w.inspLimitations||'')}</textarea><div id="fire-lim-sugg" style="position:absolute;top:100%;left:0;right:0;background:var(--surface);border:1px solid var(--border);border-radius:6px;z-index:100;display:none;max-height:160px;overflow-y:auto;box-shadow:0 4px 12px rgba(0,0,0,.18)"></div></div></div>`;
    html += `<div class="wiz-nav"><button onclick="fireBack()" class="btn-sm"><i class="fa-solid fa-arrow-left"></i> Back</button><button onclick="fireNext()" class="btn-primary">Continue <i class="fa-solid fa-arrow-right"></i></button></div>`;

  // ── Step 8: Interfaces (commercial only) ─────────────────────────────────
  } else if (s === 8) {
    html += `<h2 class="wiz-title">Interfaces &amp; Ancillary Functions</h2>`;
    html += `<p style="font-size:12px;color:var(--muted);margin:0 0 14px;line-height:1.5">Record the status of each connected system. Mark as <em>Not Installed</em> if the building has no such interface.</p>`;
    html += _bulkBar('ifaces', 'Tap Tested OK on the systems that are fitted, then mark the rest as not installed.', { na: 'Set the rest Not installed' });
    html += `<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">`;
    html += `<thead><tr style="background:var(--surface2,#f9fafb)">`;
    html += `<th style="padding:6px 8px;text-align:left;border-bottom:1px solid var(--border);min-width:160px">Interface</th>`;
    html += `<th style="padding:6px 8px;text-align:left;border-bottom:1px solid var(--border)">Status</th>`;
    html += `<th style="padding:6px 8px;text-align:left;border-bottom:1px solid var(--border);min-width:120px">Notes <span style="font-weight:400;font-size:11px">(optional)</span></th>`;
    html += `</tr></thead><tbody>`;
    var _ifaces = _w.interfaces || {};
    var _ifaceStCls = {'Tested OK':'chip-pass','Fault Found':'chip-fail','Not Installed':'','Not Tested':''};
    COM_INTERFACES.forEach(function(iface) {
      var st = _ifaces[iface.key] || '';
      var nt = _ifaces[iface.key+'_notes'] || '';
      html += `<tr><td style="padding:5px 8px;border-bottom:1px solid var(--border);font-size:12.5px;line-height:1.3">${esc(iface.label)}</td>`;
      html += `<td style="padding:4px 6px;border-bottom:1px solid var(--border)"><div style="display:flex;gap:3px;flex-wrap:wrap">`;
      ['Tested OK','Fault Found','Not Installed','Not Tested'].forEach(function(opt) {
        html += `<button class="chip chip-sm ${_ifaceStCls[opt]||''}${st===opt?' on':''}" onclick="fireIfaceSet('${iface.key}','${opt}')">${opt}</button>`;
      });
      html += `</div></td>`;
      html += `<td style="padding:4px 6px;border-bottom:1px solid var(--border)"><input value="${esc(nt)}" oninput="fireIfaceSet('${iface.key}_notes',this.value)" placeholder="e.g. Zone 1 only" style="width:100%;min-width:80px;font-size:12px"></td>`;
      html += `</tr>`;
    });
    html += `</tbody></table></div>`;
    html += `<div class="wiz-field" style="margin-top:12px"><label>Other interfaces / notes <span class="lbl-opt">(optional)</span></label><textarea rows="2" oninput="fireSet('interfacesNotes',this.value)" placeholder="Any other connected systems or further observations…" style="width:100%;font-size:13px">${esc(_w.interfacesNotes||'')}</textarea></div>`;
    html += `<div class="wiz-nav"><button onclick="fireBack()" class="btn-sm"><i class="fa-solid fa-arrow-left"></i> Back</button><button onclick="fireNext()" class="btn-primary">Continue <i class="fa-solid fa-arrow-right"></i></button></div>`;

  // ── Step 9: Defects ───────────────────────────────────────────────────────
  } else if (s === 9) {
    var _isCommDef = _isComm() || _isExtVer();   // BS 5839-1 severities (C1, C2, C3 and FI)
    var _defTitle = 'Defects & Recommendations';
    html += `<h2 class="wiz-title">${_defTitle}</h2>`;
    // Carry-forward defects section (FA.4 only)
    if (_w.certType === 'FA.4' && (_w.carriedDefects||[]).length) {
      var _cdSevStyle = {C1:'color:#9b1c1c;font-weight:700',C2:'color:#dc2626',C3:'color:#d97706',FI:'color:#1d4ed8'};
      html += `<div style="margin-bottom:14px;padding:10px 12px;background:var(--surface);border:1.5px solid var(--border);border-radius:8px">`;
      html += `<div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:8px"><i class="fa-solid fa-clock-rotate-left" style="margin-right:5px"></i>Carried forward from ${esc(_w._prevCertRef||'previous visit')}${_w._prevCertDate?' ('+esc(_w._prevCertDate)+')':''} — set resolution for each</div>`;
      html += `<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">`;
      html += `<thead><tr style="background:var(--surface2,#f9fafb)"><th style="padding:5px 8px;text-align:left;border-bottom:1px solid var(--border)">Previous defect</th><th style="padding:5px 8px;border-bottom:1px solid var(--border);white-space:nowrap">Prev. severity</th><th style="padding:5px 8px;border-bottom:1px solid var(--border)">Resolution this visit</th></tr></thead><tbody>`;
      (_w.carriedDefects||[]).forEach(function(cd, ci) {
        html += `<tr><td style="padding:4px 8px;border-bottom:1px solid var(--border);font-size:12.5px;line-height:1.3">${esc(cd.description)}</td>`;
        html += `<td style="padding:4px 8px;border-bottom:1px solid var(--border);font-size:12.5px;${_cdSevStyle[cd.severity||'C3']||''}">${esc(cd.severity||'C3')}</td>`;
        html += `<td style="padding:4px 6px;border-bottom:1px solid var(--border)"><div style="display:flex;gap:3px;flex-wrap:wrap">`;
        [['Resolved','chip-pass'],['Still Present',''],['Escalated','chip-fail']].forEach(function(o) {
          html += `<button class="chip chip-sm ${o[1]}${cd.resolution===o[0]?' on':''}" onclick="fireCarriedDefectSet(${ci},'${o[0]}')">${o[0]}</button>`;
        });
        html += `</div></td></tr>`;
      });
      html += `</tbody></table></div></div>`;
    }
    html += `<div class="wiz-field"><label>Overall system condition</label><div class="chip-row">`;
    var _defOverallOpts = ['No defects found','Minor defects (no immediate action)','Defects requiring attention'];
    var _defCls = {'No defects found':'chip-sat','Minor defects (no immediate action)':'chip-attn','Defects requiring attention':'chip-unsat'};
    _defOverallOpts.forEach(v => {
      html += `<button class="chip ${_defCls[v]||''}${_w.defectsOverall===v?' on':''}" onclick="firePick('defectsOverall','${esc(v)}')">${esc(v)}</button>`;
    });
    html += `</div></div>`;
    if ((_w.defects||[]).length) {
      html += `<div style="overflow-x:auto;margin-top:8px">`;
      html += `<table style="width:100%;border-collapse:collapse;font-size:13px">`;
      html += `<thead><tr style="background:var(--surface2,#f9fafb)">`;
      html += `<th style="padding:6px 8px;text-align:left;border-bottom:1px solid var(--border)">Description</th>`;
      html += `<th style="padding:6px 8px;text-align:left;border-bottom:1px solid var(--border);white-space:nowrap">Severity</th>`;
      html += `<th style="padding:6px 8px;text-align:left;border-bottom:1px solid var(--border);white-space:nowrap">Urgency</th>`;
      html += `<th style="padding:6px 8px;text-align:left;border-bottom:1px solid var(--border)">Recommendation</th>`;
      html += `<th style="padding:6px 8px;text-align:left;border-bottom:1px solid var(--border);white-space:nowrap">Responsible party</th>`;
      html += `<th style="padding:6px 8px;text-align:left;border-bottom:1px solid var(--border);white-space:nowrap">Target date</th>`;
      html += `<th style="padding:6px 4px;border-bottom:1px solid var(--border)"></th>`;
      html += `</tr></thead><tbody>`;
      var SEV_COLORS = _isCommDef
        ? {C1:'color:#9b1c1c;font-weight:700',C2:'color:#dc2626',C3:'color:#d97706',FI:'color:#1d4ed8'}
        : {C1:'color:#9b1c1c;font-weight:700',C2:'color:#dc2626',C3:'color:#d97706'};
      var _sevOptions = _isCommDef ? ['C1','C2','C3','FI'] : ['C1','C2','C3'];
      var _sevDefault = 'C3';
      var _urgOptions = ['Immediate','Within 24 hrs','Within 7 days','Within 1 month','Advisory'];
      (_w.defects||[]).forEach((d, i) => {
        html += `<tr>`;
        html += `<td style="padding:4px 6px;border-bottom:1px solid var(--border)"><input value="${esc(d.description||'')}" oninput="fireDefectSet(${i},'description',this.value)" placeholder="Describe the defect" style="width:100%;min-width:120px"></td>`;
        html += `<td style="padding:4px 6px;border-bottom:1px solid var(--border)"><select onchange="fireDefectSet(${i},'severity',this.value)" style="min-width:90px">`;
        _sevOptions.forEach(sv => { html += `<option${(d.severity||_sevDefault)===sv?' selected':''} style="${SEV_COLORS[sv]||''}">${sv}</option>`; });
        html += `</select></td>`;
        html += `<td style="padding:4px 6px;border-bottom:1px solid var(--border)"><select onchange="fireDefectSet(${i},'urgency',this.value)" style="min-width:110px">`;
        html += `<option value="">—</option>`;
        _urgOptions.forEach(function(u){ html += `<option${(d.urgency||'')=== u?' selected':''}>${esc(u)}</option>`; });
        html += `</select></td>`;
        html += `<td style="padding:4px 6px;border-bottom:1px solid var(--border)"><input value="${esc(d.recommendation||'')}" oninput="fireDefectSet(${i},'recommendation',this.value)" placeholder="Recommended action" style="width:100%;min-width:120px"></td>`;
        html += `<td style="padding:4px 6px;border-bottom:1px solid var(--border)"><input value="${esc(d.responsibleParty||'')}" oninput="fireDefectSet(${i},'responsibleParty',this.value)" placeholder="e.g. Client, Landlord" style="min-width:80px;max-width:110px"></td>`;
        html += `<td style="padding:4px 6px;border-bottom:1px solid var(--border)"><input value="${esc(d.targetDate||'')}" oninput="fireDefectSet(${i},'targetDate',this.value)" placeholder="DD/MM/YYYY" style="min-width:90px"></td>`;
        html += `<td style="padding:4px;border-bottom:1px solid var(--border)"><button onclick="fireRemoveDefect(${i})" style="border:none;background:none;color:#dc2626;cursor:pointer;padding:4px"><i class="fa-solid fa-trash-can"></i></button></td>`;
        html += `</tr>`;
      });
      html += `</tbody></table></div>`;
    }
    html += `<button onclick="fireAddDefect()" class="fire-defect-add-btn"><i class="fa-solid fa-plus"></i> Add defect</button>`;
    html += `<div class="wiz-field" style="margin-top:12px"><label>Additional notes <span class="lbl-opt">(optional)</span></label><textarea rows="3" oninput="fireSet('defectsNotes',this.value)" placeholder="Any further observations or notes…" style="width:100%">${esc(_w.defectsNotes)}</textarea></div>`;
    html += `<div class="wiz-nav"><button onclick="fireBack()" class="btn-sm"><i class="fa-solid fa-arrow-left"></i> Back</button><button onclick="fireNext()" class="btn-primary">Continue <i class="fa-solid fa-arrow-right"></i></button></div>`;

  // ── Step 10: Outcome ───────────────────────────────────────────────────────
  } else if (s === 10) {
    html += `<h2 class="wiz-title">Outcome</h2>`;
    var _hasFail = _hasFailResults();
    var _openIf = _openInterfaces();
    var _needReason = _satNeedsReason();                     // a reason is compulsory
    var _mayExplain = !_needReason && _openIf.length > 0;    // fourth template: only "Not Tested" interfaces, so a reason is optional
    if (_hasFail && !_w.outcome) { _w.outcome = 'UNSATISFACTORY'; }
    if (_hasFail) {
      html += `<div style="background:#fef2f2;border:1.5px solid #fca5a5;border-radius:8px;padding:10px 12px;margin-bottom:12px;display:flex;gap:9px;align-items:flex-start"><i class="fa-solid fa-triangle-exclamation" style="color:#dc2626;font-size:14px;margin-top:1px;flex-shrink:0"></i><div><div style="font-weight:700;color:#dc2626;font-size:13px;margin-bottom:2px">Failure detected</div><div style="color:#7f1d1d;font-size:12px;line-height:1.5">A device or test has a FAIL result — outcome auto-set to <strong>UNSATISFACTORY</strong>. You can override if needed.</div></div></div>`;
    }
    if (_openIf.length) {
      html += `<div style="background:#fffbeb;border:1.5px solid #fcd34d;border-radius:8px;padding:10px 12px;margin-bottom:12px;display:flex;gap:9px;align-items:flex-start"><i class="fa-solid fa-triangle-exclamation" style="color:#b45309;font-size:14px;margin-top:1px;flex-shrink:0"></i><div><div style="font-weight:700;color:#92400e;font-size:13px;margin-bottom:2px">Not everything was tested</div><div style="color:#78350f;font-size:12px;line-height:1.5">${_openIf.map(esc).join('<br>')}<br>${_needReason ? 'A Satisfactory outcome needs a written reason, which is printed on the certificate.' : 'A Satisfactory outcome does not need a written reason for this. If you give one, it is printed on the certificate.'}</div></div></div>`;
    }
    html += `<div class="wiz-field"><label>Overall outcome *</label><div class="chip-row">`;
    var _outCls = {'SATISFACTORY':'chip-sat','UNSATISFACTORY':'chip-unsat','REQUIRES ATTENTION':'chip-attn'};
    ['SATISFACTORY','UNSATISFACTORY','REQUIRES ATTENTION'].forEach(v => {
      var label = v;
      var warn = (_needReason && v === 'SATISFACTORY') ? `<i class="fa-solid fa-triangle-exclamation" style="font-size:10px;margin-left:3px;opacity:.7"></i>` : '';
      var attnIco = v==='REQUIRES ATTENTION' ? `<i class="fa-solid fa-triangle-exclamation" style="font-size:10px;margin-left:3px"></i>` : '';
      html += `<button class="chip ${_outCls[v]}${_w.outcome===v?' on':''}" onclick="firePick('outcome','${v}')">${label}${warn}${attnIco}</button>`;
    });
    html += `</div></div>`;
    if (_needReason && _w.outcome === 'SATISFACTORY') {
      html += `<div style="margin-top:10px;padding:10px 12px;background:#fef2f2;border:1.5px solid #fca5a5;border-radius:6px">`;
      html += `<div style="font-size:12px;font-weight:700;color:#dc2626;margin-bottom:5px"><i class="fa-solid fa-circle-exclamation" style="margin-right:5px"></i>Justification required</div>`;
      html += `<div style="font-size:11.5px;color:#7f1d1d;margin-bottom:8px;line-height:1.5">${_hasFail ? 'Failure results recorded' : (_isV4() ? 'An interface has a fault' : 'Some interfaces were not tested, or have a fault')} — enter a written justification (minimum 20 characters) to give a Satisfactory outcome. This will be printed on the certificate.</div>`;
      html += `<textarea rows="3" oninput="fireSet('satJustification',this.value);fireRenderStep()" placeholder="e.g. Failed device at landing replaced during this visit and re-tested — all devices now operational" style="width:100%;font-size:12.5px;resize:vertical;box-sizing:border-box">${esc(_w.satJustification||'')}</textarea>`;
      var _satJLen = (_w.satJustification||'').trim().length;
      html += _satJLen < 20
        ? `<div style="font-size:11px;color:#dc2626;margin-top:4px"><i class="fa-solid fa-xmark" style="margin-right:3px"></i>${_satJLen}/20 characters minimum</div>`
        : `<div style="font-size:11px;color:#1a6b40;margin-top:4px"><i class="fa-solid fa-check" style="margin-right:3px"></i>Justification accepted</div>`;
      html += `</div>`;
    }
    if (_mayExplain && _w.outcome === 'SATISFACTORY') {
      html += `<div style="margin-top:10px;padding:10px 12px;background:#f8fafc;border:1.5px solid #cbd5e1;border-radius:6px">`;
      html += `<div style="font-size:12px;font-weight:700;color:#475569;margin-bottom:5px">Reason <span class="lbl-opt">(optional)</span></div>`;
      html += `<div style="font-size:11.5px;color:#475569;margin-bottom:8px;line-height:1.5">Some interfaces were not tested. If you want the certificate to say why, write it here. If you leave it empty, nothing about it is printed.</div>`;
      html += `<textarea rows="3" oninput="fireSet('satJustification',this.value)" placeholder="e.g. The door release holders are not connected yet. They will be tested when the doors are fitted." style="width:100%;font-size:12.5px;resize:vertical;box-sizing:border-box">${esc(_w.satJustification||'')}</textarea>`;
      html += `</div>`;
    }
    html += `<div class="wiz-field"><label>System operational at time of leaving</label><div class="chip-row">`;
    ['Yes','No'].forEach(v => { html += `<button class="chip${_w.sysOperational===v?' on':''}" onclick="firePick('sysOperational','${v}')">${v}</button>`; });
    html += `</div></div>`;
    if (!_isV2()) html += `<div class="wiz-field"><label>Parts / components replaced during this visit <span class="lbl-opt">(optional)</span></label><textarea rows="2" oninput="fireSet('partsReplaced',this.value)" placeholder="e.g. Zone 2 optical detector replaced — Hochiki type DFJ-S, Smoke detector head × 1" style="width:100%;font-size:13px;resize:vertical">${esc(_w.partsReplaced||'')}</textarea></div>`;
    if (!_isV2()) html += `<div class="wiz-field"><label>Parts ordered / not yet fitted <span class="lbl-opt">(optional)</span></label><textarea rows="2" oninput="fireSet('partsOrdered',this.value)" placeholder="e.g. Replacement call point for Zone 1 — ordered, awaiting delivery" style="width:100%;font-size:13px;resize:vertical">${esc(_w.partsOrdered||'')}</textarea></div>`;
    html += `<div class="wiz-field"><label>Works carried out <span class="lbl-opt">(optional)</span></label><textarea rows="3" oninput="fireSet('worksCarried',this.value)" placeholder="Brief description of work carried out during this visit…" style="width:100%">${esc(_w.worksCarried)}</textarea></div>`;
    html += `<div class="wiz-field"><label>Works recommended <span class="lbl-opt">(optional)</span></label><textarea rows="2" oninput="fireSet('worksRecommended',this.value)" placeholder="e.g. Replace call point in Zone 2, upgrade panel firmware, additional detector required in converted loft…" style="width:100%">${esc(_w.worksRecommended||'')}</textarea></div>`;
    if (_isComm() && !_isV2()) {
      html += `<div class="wiz-field"><label>Previous defects resolved? <span class="lbl-opt">(optional)</span></label><div class="chip-row">`;
      ['Yes — all resolved','Partially resolved','No — still outstanding','N/A — first visit'].forEach(v => {
        html += `<button class="chip${_w.prevDefectsResolved===v?' on':''}" onclick="firePick('prevDefectsResolved','${esc(v)}')">${esc(v)}</button>`;
      });
      html += `</div></div>`;
    }
    if (_w.certType === 'FA.2') {
      html += `<div class="wiz-field"><label>Previous report reference <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.prevReportRef||'')}" oninput="fireSet('prevReportRef',this.value)" placeholder="e.g. FA2-2024-00123" style="max-width:220px"></div>`;
    }
    if (_isComm()) {
      if (!_isV2()) html += `<div class="wiz-field"><label>Inspection interval <span class="lbl-opt">(optional)</span></label><div class="chip-row"><button class="chip${_w.nextInspInterval==='6 months'?' on':''}" onclick="firePick('nextInspInterval','6 months')">6 months</button><button class="chip${_w.nextInspInterval==='12 months'?' on':''}" onclick="firePick('nextInspInterval','12 months')">12 months</button><input value="${esc(_w.nextInspInterval||'')}" oninput="fireSet('nextInspInterval',this.value)" placeholder="e.g. 6 months" style="max-width:120px"></div></div>`;
      if (!_isV2()) html += `<div class="wiz-field"><label>Previous report reference <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.prevReportRef||'')}" oninput="fireSet('prevReportRef',this.value)" placeholder="e.g. FA4-2024-00123" style="max-width:220px"></div>`;
      html += `<div class="wiz-field"><label>Other reference documents <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.otherRefDocs||'')}" oninput="fireSet('otherRefDocs',this.value)" placeholder="e.g. Fire risk assessment dated 15/06/2026"></div>`;
      if (!_isV2()) html += `<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border)"><p style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:6px">False Alarm Statistics</p></div>`;
      if (!_isV2()) html += `<div class="wiz-field"><label>False alarms in past 12 months <span class="lbl-opt">(optional)</span></label><input type="number" min="0" max="999" value="${esc(_w.falseAlarms12m||'')}" oninput="fireSet('falseAlarms12m',this.value);fireFaRate()" placeholder="0" style="max-width:100px"></div>`;
      if (_isV3() && _w.certType === 'FA.4') html += _faRateBlock();
      if (!_isV2()) html += `<div class="wiz-field"><label>Action taken to reduce false alarms <span class="lbl-opt">(optional)</span></label><div class="chip-row"><button class="chip${_w.falseAlarmAction==='None required'?' on':''}" onclick="firePick('falseAlarmAction','None required')">None required</button><button class="chip${_w.falseAlarmAction==='Under investigation'?' on':''}" onclick="firePick('falseAlarmAction','Under investigation')">Under investigation</button><button class="chip${_w.falseAlarmAction==='Devices adjusted'?' on':''}" onclick="firePick('falseAlarmAction','Devices adjusted')">Devices adjusted</button><button class="chip${_w.falseAlarmAction==='Settings changed'?' on':''}" onclick="firePick('falseAlarmAction','Settings changed')">Settings changed</button><button class="chip${_w.falseAlarmAction==='Complete'?' on':''}" onclick="firePick('falseAlarmAction','Complete')">Complete</button></div></div>`;
      html += `<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border)"><p style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:6px">${_isV2() ? 'Notifications' : 'Notifications &amp; Visit History'}</p></div>`;
      if (!_isV2()) html += `<div class="wiz-field"><label>Number of previous visits to this site <span class="lbl-opt">(optional)</span></label><input type="number" min="0" max="999" value="${esc(_w.prevVisitsCount||'')}" oninput="fireSet('prevVisitsCount',this.value)" placeholder="0" style="max-width:80px"></div>`;
      html += `<div class="wiz-field"><label>Freeholder / managing agent notified of defects? <span class="lbl-opt">(optional)</span></label><div class="chip-row">`;
      ['Yes — notified','No — not applicable','Notification required'].forEach(function(v){ html += `<button class="chip${_w.freeholderNotified===v?' on':''}" onclick="firePick('freeholderNotified','${esc(v)}')">${esc(v)}</button>`; });
      html += `</div></div>`;
      html += `<div class="wiz-field"><label>Fire brigade / local authority notified? <span class="lbl-opt">(C1 defects — optional)</span></label><div class="chip-row">`;
      ['Yes — notified','No — not required','Recommended'].forEach(function(v){ html += `<button class="chip${_w.fireBrigadeNotified===v?' on':''}" onclick="firePick('fireBrigadeNotified','${esc(v)}')">${esc(v)}</button>`; });
      html += `</div></div>`;
      if (!_isV2()) html += `<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border)"><p style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:6px">Change of Servicing Organisation</p></div>`;
      if (!_isV2()) html += `<div class="wiz-field"><label>Has the servicing organisation changed? <span class="lbl-opt">(optional)</span></label><div class="chip-row"><button class="chip${_w.changeOfOrg==='yes'?' on chip-sat':''}" onclick="firePick('changeOfOrg','yes')">Yes</button><button class="chip${_w.changeOfOrg==='no'?' on':''}" onclick="firePick('changeOfOrg','no')">No</button></div></div>`;
      if (_w.changeOfOrg === 'yes' && !_isV2()) {
        html += `<div class="wiz-field"><label>Previous organisation name</label><input value="${esc(_w.prevOrgName||'')}" oninput="fireSet('prevOrgName',this.value)" placeholder="e.g. ABC Fire &amp; Security Ltd"></div>`;
        html += `<div class="wiz-field"><label>Previous organisation contact <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.prevOrgContact||'')}" oninput="fireSet('prevOrgContact',this.value)" placeholder="Name or phone number"></div>`;
        html += `<div class="wiz-field"><label>Date of transfer <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.prevOrgDate||'')}" oninput="fireSet('prevOrgDate',this.value)" placeholder="DD/MM/YYYY" style="max-width:140px"></div>`;
        html += `<div class="wiz-field"><label>System condition at handover <span class="lbl-opt">(optional)</span></label><div class="chip-row"><button class="chip${_w.handoverCondition==='Satisfactory'?' on chip-sat':''}" onclick="firePick('handoverCondition','Satisfactory')">Satisfactory</button><button class="chip${_w.handoverCondition==='Unsatisfactory'?' on chip-unsat':''}" onclick="firePick('handoverCondition','Unsatisfactory')">Unsatisfactory</button><button class="chip${_w.handoverCondition==='Unknown'?' on':''}" onclick="firePick('handoverCondition','Unknown')">Unknown</button></div></div>`;
        html += `<div class="wiz-field"><label>Outstanding defects / notes at handover <span class="lbl-opt">(optional)</span></label><textarea rows="2" oninput="fireSet('handoverNotes',this.value)" placeholder="e.g. Zone 3 detector requires replacement">${esc(_w.handoverNotes||'')}</textarea></div>`;
      }
    }
    if (_isV2()) html += _v2SignoffBlock();
    if (_isV3() && _w.certType === 'FA.4') html += _adviceBlock('Reminded at this visit <span style="font-weight:400;text-transform:none;letter-spacing:0">(optional)</span>', 'Tick what you told the responsible person at this visit.');
    if (!_w.outcome) html += `<p style="color:#dc2626;font-size:12px;margin-top:8px;display:flex;align-items:center;gap:6px"><i class="fa-solid fa-circle-exclamation"></i> Select an outcome above to continue</p>`;
    html += `<div class="wiz-nav"><button onclick="fireBack()" class="btn-sm"><i class="fa-solid fa-arrow-left"></i> Back</button><button onclick="fireNext()" class="btn-primary" ${!_w.outcome?'disabled':''}>Continue <i class="fa-solid fa-arrow-right"></i></button></div>`;

  // ── Step 11: Review ───────────────────────────────────────────────────────
  } else if (s === 11) {
    var addr = [_w.premAddr1, _w.premAddr2, _w.premAddr3, _w.premPostcode].filter(Boolean).join(', ');
    var typeLabel = (CERT_TYPES.find(t => t.id === _w.certType)||{}).label || _w.certType;
    html += `<h2 class="wiz-title">Review & Issue</h2>`;
    if (!_isV2() && !_isExtVer()) {   // a new commercial system has the Acceptance certificate instead; FA.5 and FA.6 have no acknowledgment
      html += `<div style="background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:14px 16px;margin-bottom:16px">`;
      html += `<div style="font-size:12px;font-weight:700;letter-spacing:.06em;color:var(--muted);margin-bottom:10px">${_isComm() ? 'RESPONSIBLE PERSON ACKNOWLEDGMENT' : 'TENANT / OCCUPIER ACKNOWLEDGMENT'} <span style="font-weight:400;color:var(--muted)">(optional)</span></div>`;
      html += `<div class="wiz-field" style="margin-bottom:8px"><label>${_isComm() ? 'Name of responsible person' : 'Tenant / Occupier Name'}</label><input value="${esc(_w.tenantName)}" oninput="fireSet('tenantName',this.value)" onchange="fireSigRefresh()" placeholder="Leave blank if not applicable"></div>`;
      html += `<div class="wiz-field" style="margin-bottom:0"><label>Acknowledgment Date</label><input value="${esc(_w.tenantAckDate)}" oninput="fireSet('tenantAckDate',this.value)" placeholder="DD/MM/YYYY" style="max-width:140px"></div>`;
      html += `</div>`;
    }
    if (_w.certType === 'FA.1') {
      html += `<div style="background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:14px 16px;margin-bottom:16px">`;
      html += `<div style="font-size:12px;font-weight:700;letter-spacing:.06em;color:var(--muted);margin-bottom:10px">COMMISSIONING ENGINEER <span style="font-weight:400;color:var(--muted)">(if different from visiting engineer)</span></div>`;
      html += `<div class="wiz-field" style="margin-bottom:8px"><label>Commissioning Engineer Name</label><input value="${esc(_w.commEngName)}" oninput="fireSet('commEngName',this.value)" placeholder="Full name"></div>`;
      html += `<div class="wiz-field" style="margin-bottom:8px"><label>Qualification</label><input value="${esc(_w.commEngQual)}" oninput="fireSet('commEngQual',this.value)" placeholder="e.g. FIA Level 3, BAFE SP203"></div>`;
      html += `<div class="wiz-field" style="margin-bottom:0"><label>Reg. / Ref. No. <span class="lbl-opt">(optional)</span></label><input value="${esc(_w.commEngRegNo)}" oninput="fireSet('commEngRegNo',this.value)" placeholder="e.g. FIA membership no." style="max-width:200px"></div>`;
      html += `</div>`;
    }
    html += `<div style="background:var(--surface2);border:1px solid var(--border);border-radius:8px;padding:14px;margin-bottom:16px;font-size:14px">`;
    html += `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 16px">`;
    html += `<div><span style="color:var(--muted);font-size:12px">Type</span><br>${esc(typeLabel)}</div>`;
    html += `<div><span style="color:var(--muted);font-size:12px">Date</span><br>${esc(_w.testDate)}</div>`;
    html += `<div><span style="color:var(--muted);font-size:12px">Premises</span><br>${esc(addr||'—')}</div>`;
    html += `<div><span style="color:var(--muted);font-size:12px">Client</span><br>${esc(_w.clientName||'—')}</div>`;
    html += `<div><span style="color:var(--muted);font-size:12px">Devices</span><br>${(_w.detectors||[]).length} device(s)</div>`;
    html += `<div><span style="color:var(--muted);font-size:12px">Outcome</span><br>${esc(_w.outcome||'—')}</div>`;
    html += `<div><span style="color:var(--muted);font-size:12px">Engineer</span><br><span id="fire-sum-eng">${esc(_w.engineerName||'—')}</span></div>`;
    html += `<div><span style="color:var(--muted);font-size:12px">${_isV2() ? 'First service due' : 'Next inspection'}</span><br>${esc(_w.nextInspDate||'—')}</div>`;
    if (_plansOn() && hasPlans(_w)) html += `<div style="grid-column:1/-1"><span style="color:var(--muted);font-size:12px">Floor plans</span><br>${plansSummaryHtml(_w)}</div>`;
    html += `</div></div>`;
    if (_w._editId) {
      html += `<div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:6px;padding:8px 11px;margin-bottom:12px;display:flex;gap:7px;align-items:flex-start"><i class="fa-solid fa-pen-to-square" style="color:#ea580c;font-size:13px;margin-top:1px;flex-shrink:0"></i><span style="font-size:12px;color:#9a3412;line-height:1.5"><strong>You are editing an existing certificate.</strong> All details above will replace the original.${_w._moveToNew ? ' It will be saved on the new template and print in the new layout.' : ''} Use Back to check each step before re-issuing.</span></div>`;
    }
    html += _coChangedBox() + _varWarnings();
    html += _sigSection();
    var autoTo = (_w.clientEmail||'').trim() || getSetting('email_fallback', '');
    if (!_w._editId && autoTo) {
      var autoNote = (_w.clientEmail||'').trim() ? '' : ' (your fallback email)';
      html += `<div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:6px;padding:8px 11px;margin-bottom:12px;display:flex;gap:7px;align-items:center;flex-wrap:wrap"><i class="fa-solid fa-envelope" style="color:#2563eb;font-size:13px;flex-shrink:0"></i><span style="font-size:12px;color:#1e40af;flex:1;min-width:0">Auto-email will be sent to <strong>${esc(autoTo)}</strong>${autoNote} on issue — verify this is correct</span><button onclick="fireJumpStep(3)" style="font-size:11px;color:#1d4ed8;background:none;border:none;cursor:pointer;text-decoration:underline;white-space:nowrap;padding:0">Change</button></div>`;
    }
    html += `<div style="display:flex;gap:8px;margin-bottom:16px;flex-wrap:wrap">`;
    html += `<button onclick="firePreviewCurrent()" class="btn-sm"><i class="fa-solid fa-eye"></i> Preview certificate</button>`;
    html += `</div>`;
    html += `<div class="wiz-nav"><button onclick="fireBack()" class="btn-sm"><i class="fa-solid fa-arrow-left"></i> Back</button><button onclick="fireSave()" class="btn-primary"><i class="fa-solid fa-certificate"></i> Issue Certificate</button></div>`;
  }

  el.innerHTML = html;
  if (s === 6 && _plansOn()) plansStatus(_w, 'fire');
  if (s === 11) _sigMount();
  _fireDirty = true;
  try { localStorage.setItem('fire_autosave', JSON.stringify(_w)); } catch(e) {}
  _schedulePreview();

  // Fire field autocomplete — panel make/model on step 4
  if (s === 4) {
    const _fa = (id, field) => { const inp = document.getElementById(id); if (inp) attachFireFieldAC(inp, field, v => { inp.value = v; inp.dispatchEvent(new Event('input')); }); };
    _fa('fa-dom-pmake','panelMake'); _fa('fa-dom-pmodel','panelModel');
    _fa('fa-sys-mfr','panelMake');   _fa('fa-sys-model','panelModel');
    _fa('fa-com-pmake','panelMake'); _fa('fa-com-pmodel','panelModel');
  }
  // Fire field autocomplete — detector location + make/model on step 6
  if (s === 6) {
    (_w.detectors || []).forEach((_d, i) => {
      const lEl = document.getElementById('fa-det-loc-' + i);
      const mEl = document.getElementById('fa-det-mdl-' + i);
      if (lEl) attachFireFieldAC(lEl, 'detLocation', v => { lEl.value = v; lEl.dispatchEvent(new Event('input')); });
      if (mEl) attachFireFieldAC(mEl, 'detModel', v => { mEl.value = v; mEl.dispatchEvent(new Event('input')); });
    });
  }

  if (s === 1) _fireMountDates();

  // Address autocomplete on step 2
  if (s === 2) {
    if (!_dir.properties) {
      window.dirLoad?.('properties').then(data => { if (data) _dir.properties = data; });
    }
    var _a1 = document.getElementById('fa-addr1');
    if (_a1) attachAddressAutocomplete(_a1, {
      onSelect(a) {
        _w.premAddr1   = a.line1;
        _w.premAddr2   = [a.line2, a.line3].filter(Boolean).join(', ');
        _w.premAddr3   = a.town;
        _w.premPostcode = a.postcode;
        _fireDirty = true; fireRenderStep();
      },
      localSuggest(q) {
        var props = _dir.properties;
        if (!props || !props.length) return [];
        var lq = q.toLowerCase();
        return props
          .filter(function(p) { return (p.addr1||'').toLowerCase().includes(lq) || (p.name||'').toLowerCase().includes(lq); })
          .slice(0, 6)
          .map(function(p) { return {
            label: '<strong>'+esc(p.addr1||'')+'</strong>'+(p.name?' &mdash; <span style="color:var(--muted,#6b7280)">'+esc(p.name)+'</span>':'')+(p.postcode?' <span style="color:var(--muted,#6b7280)">('+esc(p.postcode)+')</span>':''),
            onPick: function() {
              _w.premisesName  = p.name    || _w.premisesName;
              _w.premAddr1     = p.addr1   || p.address || '';
              _w.premAddr2     = p.addr2   || '';
              _w.premAddr3     = p.addr3   || p.town    || '';
              _w.premPostcode  = p.postcode || '';
              if (p.type) _w.premisesType = p.type;
              _fireDirty = true;
              fireRenderStep();
              fireUpdateSubtitle();
            }
          }; });
      }
    });
    // Trigger ref reservation on step 2 when address is filled
    if (!_w.baseRef && _w.premAddr1 && _w.premPostcode && navigator.onLine) {
      buildCertRefSeq([_w.premAddr1, _w.premAddr2, _w.premAddr3].filter(Boolean).join(', '), _w.premPostcode, 'fire').then(r => {
        _w.baseRef = r.baseRef; _w.ref = r.ref; fireUpdateSubtitle(); fireRenderStep();
      }).catch(() => {});
    }
  }
  if (s === 3) {
    var _cn2 = document.getElementById('fa-client-name');
    if (_cn2) window.attachDirACLandlordAgent?.(_cn2, function(rec) {
      var name = rec._dirType === 'agents' ? (rec.agency_name || rec.contact_name || '') : (rec.landlord_name || rec.company_name || '');
      _w.clientName     = name;
      _w.clientAddr1    = rec.addr1 || '';
      _w.clientAddr2    = rec.addr2 || '';
      _w.clientAddr3    = [rec.town, rec.county].filter(Boolean).join(', ');
      _w.clientPostcode = rec.postcode || '';
      _fireDirty = true;
      fireRenderStep();
    });
    var _ca = document.getElementById('fa-caddr1');
    if (_ca) attachAddressAutocomplete(_ca, {
      onSelect(a) {
        _w.clientAddr1   = a.line1;
        _w.clientAddr2   = [a.line2, a.line3].filter(Boolean).join(', ');
        _w.clientAddr3   = a.town;
        _w.clientPostcode = a.postcode;
        _fireDirty = true; fireRenderStep();
      }
    });
  }
}

// ── Live preview ─────────────────────────────────────────────────────────────
function _schedulePreview() {
  if (_previewTimer) clearTimeout(_previewTimer);
  _previewTimer = setTimeout(_updateLivePreview, 50);
}

function _updateLivePreview() {
  var iframe = document.getElementById('fire-live-preview');
  if (!iframe) return;
  try {
    var scrollY = 0;
    try { scrollY = iframe.contentWindow.scrollY || 0; } catch(e) {}
    _sigEnsure();   // the preview shows what the Signatures section says, on every step
    var html = fireBuildCertHTML(Object.assign({}, _w));
    iframe.contentDocument.open();
    iframe.contentDocument.write(html);
    iframe.contentDocument.close();
    paginateWhenReady(iframe.contentDocument).then(function() {
      if (scrollY > 0) { try { iframe.contentWindow.scrollTo(0, scrollY); } catch(e) {} }
    });
  } catch(e) {}
}

// ── Helper: single detector card HTML ────────────────────────────────────────
function _detCard(det, i) {
  var comm = _isComm();
  var isD1 = !comm && _w.sysGrade && _w.sysGrade.startsWith('D1');
  var html = `<div class="fire-det-card" id="fire-det-${i}">`;
  html += `<div class="fire-det-header"><div class="fire-det-num">Device ${i+1}</div><button onclick="fireRemoveDet(${i})" class="fire-det-remove"><i class="fa-solid fa-trash-can"></i> Remove</button></div>`;
  html += `<div class="wiz-field"><label>Location</label><input id="fa-det-loc-${i}" value="${esc(det.location||'')}" oninput="fireDetSet(${i},'location',this.value)" placeholder="e.g. Hallway, Landing, Kitchen"></div>`;
  html += `<div class="wiz-field"><label>Type</label><select onchange="fireDetSet(${i},'type',this.value)" style="max-width:260px">`;
  DETECTOR_TYPES.forEach(t => { html += `<option${(det.type||'Smoke (optical)')===t?' selected':''}>${esc(t)}</option>`; });
  html += `</select></div>`;
  html += `<div id="fire-heat-${i}">${_heatWarnHtml(det)}</div>`;
  html += `<div class="wiz-field"><label>Make / Model <span class="lbl-opt">(optional)</span></label><input id="fa-det-mdl-${i}" value="${esc(det.model||'')}" oninput="fireDetSet(${i},'model',this.value)" placeholder="e.g. Aico 3000 series"></div>`;
  html += `<div class="wiz-field"><label>Serial No. <span class="lbl-opt">(optional)</span></label><input value="${esc(det.serialNo||'')}" oninput="fireDetSet(${i},'serialNo',this.value)" placeholder="e.g. 123456789"></div>`;
  if (comm) { html += `<div class="wiz-field"><label>Zone / Circuit</label><input value="${esc(det.zone||'')}" oninput="fireDetSet(${i},'zone',this.value)" placeholder="e.g. Zone 1"></div>`; }
  html += `<div class="wiz-field"><label>Test result</label><div class="chip-row">`;
  ['PASS','FAIL','N/T'].forEach(v => {
    var cls2 = v==='PASS'?'chip-pass':v==='FAIL'?'chip-fail':'chip-na';
    var ico = v==='PASS'?'<i class="fa-solid fa-check" style="font-size:10px;margin-right:2px"></i>':v==='FAIL'?'<i class="fa-solid fa-xmark" style="font-size:10px;margin-right:2px"></i>':'';
    html += `<button class="chip ${cls2}${det.result===v?' on':''}" onclick="fireDetPick(${i},'result','${v}')">${ico}${v}</button>`;
  });
  html += `</div></div>`;
  if (!comm && _w.batCol !== 'No') {
    if (_batV()) {
      // Fourth template: what is printed in the Battery column. Left blank, a device shows the battery type given for the whole system (if any).
      var _sysBat = String(_w.batType || '').trim();
      html += `<div class="wiz-field"><label>Battery type</label><div class="chip-row">`;
      BAT_TYPES.forEach((v, k) => { html += `<button class="chip${(det.batType||'')===v?' on':''}" onclick="fireDetBatPick(${i},${k})">${esc(v)}</button>`; });
      html += `</div><input id="fa-det-bat-${i}" value="${esc(det.batType||'')}" oninput="fireDetSet(${i},'batType',this.value)" placeholder="${esc(_sysBat ? 'Blank = same as the system: ' + _sysBat : 'Or type the battery type')}" style="margin-top:6px;max-width:340px"></div>`;
    }
    // On every template: pressing the lit answer again takes it off. With nothing chosen, nothing is printed.
    var _brNow = det.batReplaced || '';
    html += `<div class="wiz-field"><label>Battery replaced? <span class="lbl-opt">(press the lit button again to clear it)</span>${isD1?' <span style="color:#2563eb;font-size:11px"><i class="fa-solid fa-circle-info" style="font-size:10px"></i> D1: sealed battery</span>':''}</label><div class="chip-row">`;
    ['N/A','Yes','No'].forEach(v => { html += `<button class="chip${_brNow===v?' on':''}" onclick="fireDetToggle(${i},'batReplaced','${v}')">${v}</button>`; });
    html += `</div></div>`;
    html += `<div class="wiz-field"><label>Battery expiry <span class="lbl-opt">(optional)</span></label><input value="${esc(det.batExpiry||'')}" oninput="fireDetSet(${i},'batExpiry',this.value)" placeholder="MM/YYYY" style="max-width:120px"></div>`;
  }
  html += `</div>`;
  return html;
}

// ═════════════════════════════════════════════════════════════════════════════
// FA.5 (extension / modification) and FA.6 (verification)
// They have their own screens for System, the work or the scope, Devices, Tests or Checks, Interfaces and Outcome. The other screens
// are the ones the other types use. What each of them prints is in pdf.js. The wording is written for this app and has to be checked
// against the BS 5839-1:2025 model certificates (Annex G) before it is relied on.
// ═════════════════════════════════════════════════════════════════════════════
const _EXTVER_OPTIONAL = new Set(['ext_fw', 'ext_redundant', 'ver_d_accept', 'ver_iface']);   // may not apply to the system: "Pass all" leaves these to the engineer
function _extVerDefs() { return _w.certType === 'FA.5' ? EXT_CHECKS : VER_CHECKS; }
// The checks answered Fail, as [id, label]
function _extVerFails() {
  var out = [], s = _w.scheduleItems || {};
  _extVerDefs().forEach(function(sec) { sec[1].forEach(function(it) { if (s[it[0]] === 'FAIL') out.push(it); }); });
  return out;
}
// What is missing on the work or scope screen (checked again when the certificate is issued)
function _extScopeProblem() {
  if (!_isExtVer()) return '';
  if (_w.certType === 'FA.5') {
    if (!(_w.extWork || '').trim()) return 'Describe the work that was carried out';
    if ((_w.extKinds || []).some(function(k) { return /firmware/i.test(k); }) && !(_w.extFwNew || '').trim()) return 'Say which firmware version the control panel was updated to';
    return '';
  }
  if (!_w.verScope) return 'Say whether the whole system or only part of it was verified';
  if (_w.verScope === 'Part of the system' && !(_w.verScopeNote || '').trim()) return 'Say which part of the system was verified';
  if (_w.verIndep !== 'independent' && _w.verIndep !== 'involved') return 'Say whether the verifier is independent of the system';
  if (_w.verIndep === 'involved' && !(_w.verIndepNote || '').trim()) return 'Say how the verifier was involved with the system';
  return '';
}
function _extNav() {
  return '<div class="wiz-nav"><button onclick="fireBack()" class="btn-sm"><i class="fa-solid fa-arrow-left"></i> Back</button><button onclick="fireNext()" class="btn-primary">Continue <i class="fa-solid fa-arrow-right"></i></button></div>';
}
function _extIntro(text) { return '<p style="font-size:12px;color:var(--muted);margin:0 0 12px;line-height:1.5">' + text + '</p>'; }
function _extTextarea(label, key, rows, ph) {
  return '<div class="wiz-field"><label>' + label + '</label><textarea rows="' + rows + '" oninput="fireSet(\'' + key + '\',this.value)" placeholder="' + esc(ph || '') + '" style="width:100%;font-size:13px;resize:vertical">' + esc(_w[key] || '') + '</textarea></div>';
}

function _extStep(s) {
  if (s === 4) return _extSystemStep();
  if (s === 5) return _w.certType === 'FA.5' ? _extWorkStep() : _verScopeStep();
  if (s === 6) return _extDevicesStep();
  if (s === 7) return _extChecksStep();
  if (s === 8) return _extIfacesStep();
  if (s === 10) return _extOutcomeStep();
  return '';
}

// Step 4: the system as it is at the premises
function _extSystemStep() {
  var isExt = _w.certType === 'FA.5';
  var h = '<h2 class="wiz-title">' + (isExt ? 'The Existing System' : 'The System Being Verified') + '</h2>';
  if (_w._sysPrefillNote) {
    h += '<div style="display:flex;gap:8px;align-items:flex-start;background:#f0fdf4;border:1px solid #86efac;border-radius:8px;padding:10px 13px;margin-bottom:12px"><i class="fa-solid fa-rotate" style="color:#16a34a;font-size:13px;margin-top:2px;flex-shrink:0"></i><span style="font-size:12px;color:#166534;line-height:1.5">' + esc(_w._sysPrefillNote) + '</span></div>';
  }
  h += _extIntro(isExt
    ? 'Describe the fire alarm as it is at the premises. The details are copied from the last certificate for this address when there is one.'
    : 'Describe the fire alarm that was verified. The details are copied from the last certificate for this address when there is one.');
  if (isExt) {
    h += _v2In('Certificate of the original system <span class="lbl-opt">(optional)</span>', 'sysExistingRef', 'Reference of its installation or commissioning certificate, if there is one');
    h += _v2In('Date of that certificate <span class="lbl-opt">(optional)</span>', 'sysExistingDate', 'DD/MM/YYYY', 'max-width:160px');
  }
  h += '<div class="wiz-field"><label>System Category</label><div class="chip-row">';
  COM_CATS.forEach(function(c) { h += '<button class="chip' + (_w.sysCategory === c ? ' on' : '') + '" onclick="firePick(\'sysCategory\',\'' + esc(c) + '\')">' + esc(c) + '</button>'; });
  h += '</div></div>';
  h += _extTextarea('Areas protected <span class="lbl-opt">(optional)</span>', 'areasProtected', 2, 'e.g. The whole building. Or: Communal areas only, the flats are not covered.');
  h += '<div class="wiz-field"><label>System Type</label><div class="chip-row">';
  COM_TYPES.forEach(function(t) { h += '<button class="chip' + (_w.sysCommType === t ? ' on' : '') + '" onclick="firePick(\'sysCommType\',\'' + esc(t) + '\')">' + esc(t) + '</button>'; });
  h += '</div></div>';
  h += '<div class="wiz-field"><label>Control Panel Make</label><input id="fa-com-pmake" value="' + esc(_w.sysPanelMake || '') + '" oninput="fireSet(\'sysPanelMake\',this.value)" placeholder="e.g. Advanced, Notifier, Gent"></div>';
  h += '<div class="wiz-field"><label>Control Panel Model</label><input id="fa-com-pmodel" value="' + esc(_w.sysPanelModel || '') + '" oninput="fireSet(\'sysPanelModel\',this.value)" placeholder="e.g. MX-4200"></div>';
  h += _v2In('Panel Serial No. <span class="lbl-opt">(optional)</span>', 'sysPanelSerial', 'e.g. SN-2024-00001');
  h += _v2In((isExt ? 'Panel firmware version, after the work' : 'Panel firmware version') + ' <span class="lbl-opt">(optional)</span>', 'sysPanelFirmware', 'e.g. v4.5.2');
  h += _v2In('Number of Zones', 'sysZones', 'e.g. 4', 'max-width:100px');
  h += _v2In('Number of Loops (addressable)', 'sysLoops', '0', 'max-width:100px');
  h += _v2In('As-fitted drawing / scheme reference <span class="lbl-opt">(optional)</span>', 'sysDrawingRef', 'e.g. DWG-2024-001, rev B');
  h += _varBlock();
  return h + _extNav();
}

// Step 5 (FA.5): the work
function _extWorkStep() {
  var kinds = Array.isArray(_w.extKinds) ? _w.extKinds : [];
  var h = '<h2 class="wiz-title">The Work Carried Out</h2>';
  h += _extIntro('Say what was added to, changed on or taken out of the fire alarm. The devices are listed on the next screen.');
  h += _extTextarea('Description of the work *', 'extWork', 4, 'e.g. Six optical smoke detectors and two sounders added to the new first floor office, on the existing loop. Zone 3 extended to cover them.');
  h += _extTextarea('Why was the work needed? <span class="lbl-opt">(optional)</span>', 'extReason', 2, 'e.g. A new office was built on the first floor.');
  h += '<div class="wiz-field"><label>What kind of work was it? <span class="lbl-opt">(choose all that apply)</span></label><div class="chip-row">';
  EXT_KINDS.forEach(function(k, i) { h += '<button class="chip' + (kinds.indexOf(k) >= 0 ? ' on' : '') + '" onclick="fireExtToggleKind(' + i + ')">' + esc(k) + '</button>'; });
  h += '</div></div>';
  if (kinds.some(function(k) { return /firmware/i.test(k); })) {
    h += _v3Note('A software (firmware) update to the control panel counts as a modification. Say which version it was before and which it is now.');
    h += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 12px"><div class="wiz-field"><label>Version before</label><input value="' + esc(_w.extFwOld || '') + '" oninput="fireExtFw(\'extFwOld\',this.value)" placeholder="e.g. v4.1.0"></div><div class="wiz-field"><label>Version now *</label><input value="' + esc(_w.extFwNew || '') + '" oninput="fireExtFw(\'extFwNew\',this.value)" placeholder="e.g. v4.5.2"></div></div>';
  }
  return h + _extNav();
}

// Step 5 (FA.6): the scope of the verification and the people involved
function _verScopeStep() {
  var part = _w.verScope === 'Part of the system';
  var h = '<h2 class="wiz-title">Scope of the Verification</h2>';
  h += _extIntro('A verification checks that the fire alarm, as it is at the premises, agrees with its documents and with the standard. Say what it covered, and whether you are independent of the system.');
  h += '<div class="wiz-field"><label>What was verified? *</label>' + _v3Chips('verScope', VER_SCOPES.map(function(x) { return [x, x]; })) + '</div>';
  h += _extTextarea(part ? 'Which part? *' : 'Notes on the scope <span class="lbl-opt">(optional)</span>', 'verScopeNote', 2, part ? 'e.g. Zones 1 to 3, on the ground and first floors' : 'e.g. Including the link to the sprinkler system');
  h += _v2In('Verification asked for by <span class="lbl-opt">(optional)</span>', 'verAskedBy', 'e.g. the building owner, the insurer, the fire risk assessor');
  h += '<div class="wiz-field"><label>Are you independent of the system? *</label>' + _v3Chips('verIndep', [['independent', 'Yes, I had no part in its design, installation, commissioning or servicing'], ['involved', 'No, I was involved with it']]) + '</div>';
  if (_w.verIndep === 'involved') h += _extTextarea('How were you involved? *', 'verIndepNote', 2, 'e.g. My company has serviced the system for the last three years.');
  h += _v2Sect('Who designed, installed and serviced the system <span style="font-weight:400;text-transform:none;letter-spacing:0">(optional)</span>');
  [['Designed by', 'verDesignBy', 'verDesignRef'], ['Installed by', 'verInstallBy', 'verInstallRef'], ['Commissioned by', 'verCommBy', 'verCommRef']].forEach(function(p) {
    h += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 12px"><div class="wiz-field"><label>' + p[0] + '</label><input value="' + esc(_w[p[1]] || '') + '" oninput="fireSet(\'' + p[1] + '\',this.value)" placeholder="Organisation"></div><div class="wiz-field"><label>Certificate reference / date</label><input value="' + esc(_w[p[2]] || '') + '" oninput="fireSet(\'' + p[2] + '\',this.value)" placeholder="If you have it"></div></div>';
  });
  h += _v2In('Serviced by', 'verMaintBy', 'Organisation that looks after the system now');
  return h + _extNav();
}

export function fireExtToggleKind(i) {
  var k = EXT_KINDS[i]; if (!k) return;
  var cur = (Array.isArray(_w.extKinds) ? _w.extKinds : []).slice();
  var at = cur.indexOf(k);
  if (at >= 0) cur.splice(at, 1); else cur.push(k);
  _w.extKinds = cur; fireRenderStep();
}
// The new firmware version is also the panel's version after the work, unless that was typed separately
export function fireExtFw(key, val) {
  if (key === 'extFwNew' && (!(_w.sysPanelFirmware || '').trim() || _w.sysPanelFirmware === _w.extFwNew)) _w.sysPanelFirmware = val;
  _w[key] = val; _schedulePreview();
}

// Step 6: the devices
function _extDevCard(det, i) {
  var isExt = _w.certType === 'FA.5';
  var h = '<div class="fire-det-card" id="fire-det-' + i + '">';
  h += '<div class="fire-det-header"><div class="fire-det-num">Device ' + (i + 1) + '</div><button onclick="fireRemoveDet(' + i + ')" class="fire-det-remove"><i class="fa-solid fa-trash-can"></i> Remove</button></div>';
  h += '<div class="wiz-field"><label>Location</label><input id="fa-det-loc-' + i + '" value="' + esc(det.location || '') + '" oninput="fireDetSet(' + i + ',\'location\',this.value)" placeholder="e.g. Reception, Plant room, First floor corridor"></div>';
  if (isExt) {
    h += '<div class="wiz-field"><label>What was done to it?</label><div class="chip-row">';
    EXT_ACTIONS.forEach(function(a) { h += '<button class="chip' + ((det.action || '') === a ? ' on' : '') + '" onclick="fireExtAction(' + i + ',\'' + a + '\')">' + esc(a) + '</button>'; });
    h += '</div></div>';
  }
  h += '<div class="wiz-field"><label>Type</label><select onchange="fireDetSet(' + i + ',\'type\',this.value)" style="max-width:260px">';
  DETECTOR_TYPES.forEach(function(t) { h += '<option' + ((det.type || 'Smoke (optical)') === t ? ' selected' : '') + '>' + esc(t) + '</option>'; });
  h += '</select></div>';
  h += '<div id="fire-heat-' + i + '">' + _heatWarnHtml(det) + '</div>';
  h += '<div class="wiz-field"><label>Make / Model <span class="lbl-opt">(optional)</span></label><input id="fa-det-mdl-' + i + '" value="' + esc(det.model || '') + '" oninput="fireDetSet(' + i + ',\'model\',this.value)" placeholder="e.g. Apollo XP95"></div>';
  h += '<div class="wiz-field"><label>Serial No. <span class="lbl-opt">(optional)</span></label><input value="' + esc(det.serialNo || '') + '" oninput="fireDetSet(' + i + ',\'serialNo\',this.value)" placeholder="e.g. 123456789"></div>';
  h += '<div class="wiz-field"><label>Zone / Circuit</label><input value="' + esc(det.zone || '') + '" oninput="fireDetSet(' + i + ',\'zone\',this.value)" placeholder="e.g. Zone 3"></div>';
  h += '<div class="wiz-field"><label>Test result</label><div class="chip-row">';
  ['PASS', 'FAIL', 'N/T'].forEach(function(v) {
    var cls = v === 'PASS' ? 'chip-pass' : v === 'FAIL' ? 'chip-fail' : 'chip-na';
    var ico = v === 'PASS' ? '<i class="fa-solid fa-check" style="font-size:10px;margin-right:2px"></i>' : v === 'FAIL' ? '<i class="fa-solid fa-xmark" style="font-size:10px;margin-right:2px"></i>' : '';
    h += '<button class="chip ' + cls + (det.result === v ? ' on' : '') + '" onclick="fireDetPick(' + i + ',\'result\',\'' + v + '\')">' + ico + v + '</button>';
  });
  return h + '</div></div></div>';
}
function _extDevicesStep() {
  var isExt = _w.certType === 'FA.5';
  var dets = _w.detectors || [];
  var nPass = dets.filter(function(d) { return d.result === 'PASS'; }).length, nFail = dets.filter(function(d) { return d.result === 'FAIL'; }).length;
  var h = '<h2 class="wiz-title">' + (isExt ? 'Devices Affected by the Work' : 'Devices Tested') + '</h2>';
  h += _extIntro(isExt
    ? 'List each device the work added, replaced, moved or took out, and any device you tested again because of the work. A software update to the control panel on its own needs no devices.'
    : 'List the devices you tested as your sample, with the result for each. How the sample was chosen goes in the checks on the next screen.');
  if (dets.length) h += '<div style="font-size:12px;color:var(--muted);margin:0 0 10px">' + dets.length + ' listed &middot; ' + nPass + ' passed &middot; ' + nFail + ' failed</div>';
  if (_bulkApply('devices', 'pass', true).done >= 2) h += _bulkBar('devices', 'Sets every device with no result yet to Pass. Change any that failed.');
  h += '<div id="fire-det-cards">';
  dets.forEach(function(det, i) { h += _extDevCard(det, i); });
  h += '</div>';
  h += '<button onclick="fireExtAddDevice()" class="fire-det-add-btn"><i class="fa-solid fa-plus"></i> Add device</button>';
  if (_plansOn()) h += plansCardHtml(_w, 'fire');
  return h + _extNav();
}
export function fireExtAddDevice() {
  if (!_w.detectors) _w.detectors = [];
  // Devices are usually added in runs of the same kind, so the new one starts with the last one's action, type and zone.
  // "Taken out" is never carried over: it sets the result by itself, so a new device must not become one by mistake.
  var last = _w.detectors[_w.detectors.length - 1];
  var lastAct = (last && last.action && last.action !== 'Taken out') ? last.action : 'Added';
  _w.detectors.push({ location: '', action: _w.certType === 'FA.5' ? lastAct : '', type: (last && last.type) || 'Smoke (optical)', model: '', serialNo: '', zone: (last && last.zone) || '', result: '' });
  fireRenderStep();
}
// The floor plans card (lib/plan-card.js): the plans of this property, what each prints, and whether they match the device list
function _planWhere() { return { addr1: _w.premAddr1, postcode: _w.premPostcode, address: [_w.premAddr1, _w.premAddr2, _w.premAddr3, _w.premPostcode].filter(Boolean).join(', ') }; }
export function firePlansOpen() { return plansOpen(_w, 'fire', _planWhere(), fireRenderStep); }
export function firePlansOpt(i, key) { plansOpt(_w, i, key, fireRenderStep); }
export function firePlansRemove(i) { plansRemove(_w, i, fireRenderStep); }
// A device that was taken out was not tested. Choosing another action clears that result so it is not left behind by mistake.
export function fireExtAction(i, val) {
  var d = _w.detectors && _w.detectors[i]; if (!d) return;
  d.action = val;
  if (val === 'Taken out') d.result = 'N/T'; else if (d.result === 'N/T') d.result = '';
  fireRenderStep();
}

// Step 7: the checks (the tests after the work, or the verification checks)
function _extChecksStep() {
  var isExt = _w.certType === 'FA.5';
  var items = _w.scheduleItems || {};
  var h = '<h2 class="wiz-title">' + (isExt ? 'Checks and Tests After the Work' : 'Verification Checks') + '</h2>';
  h += _extIntro('Record the result for each item: P&nbsp;=&nbsp;Pass, F&nbsp;=&nbsp;Fail, N/A&nbsp;=&nbsp;Not applicable or not installed.');
  h += _bulkBar('schedule', 'Pass all leaves out the items that may not apply to this system. Tap Pass on any that does, then set the rest N/A.');
  var total = 0, filled = 0;
  _extVerDefs().forEach(function(sec) {
    h += '<div style="margin-bottom:14px"><div style="font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#c01818;border-bottom:2px solid #e08830;padding-bottom:5px;margin-bottom:8px">' + esc(sec[0]) + '</div>';
    sec[1].forEach(function(it) {
      var id = it[0], v = items[id] || '';
      total++; if (v) filled++;
      h += '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 0;border-bottom:1px solid var(--border)"><span style="font-size:12.5px;flex:1;line-height:1.3">' + esc(it[1]) + '</span><div style="display:flex;gap:3px;flex-shrink:0">';
      [['PASS', 'P', 'chip-pass'], ['FAIL', 'F', 'chip-fail'], ['N/A', 'N/A', '']].forEach(function(o) {
        h += '<button class="chip chip-sm ' + o[2] + (v === o[0] ? ' on' : '') + '" onclick="fireSetScheduleItem(\'' + id + '\',\'' + o[0] + '\')">' + o[1] + '</button>';
      });
      h += '</div></div>';
    });
    h += '</div>';
  });
  h += '<div style="font-size:11px;color:var(--muted);margin-top:4px;text-align:right">' + filled + ' of ' + total + ' items recorded</div>';
  h += '<div class="wiz-field" style="margin-top:14px"><label>Notes on the checks <span class="lbl-opt">(optional)</span></label><textarea rows="2" oninput="fireSetSchedNote(this.value)" placeholder="' + esc(isExt ? 'e.g. Every new device was operated from the panel and the sounders were heard on all floors.' : 'e.g. One in ten devices was tested, chosen from each floor.') + '" style="width:100%;font-size:13px;resize:vertical">' + esc((_w.scheduleNotes && _w.scheduleNotes._general) || '') + '</textarea></div>';
  h += _extTextarea((isExt ? 'Not tested, or not seen' : 'Limitations of the verification') + ' <span class="lbl-opt">(optional)</span>', 'inspLimitations', 2, isExt ? 'e.g. The link to the door release system was not tested; the supplier was not on site.' : 'e.g. The roof void above the warehouse could not be reached.');
  return h + _extNav();
}

// Step 8: the interfaces (the same list as the other non-domestic types)
function _extIfacesStep() {
  var h = '<h2 class="wiz-title">Interfaces &amp; Ancillary Functions</h2>';
  h += _extIntro(_w.certType === 'FA.5'
    ? 'Give a status for each connected system that the work touched. Leave the others blank.'
    : 'Give a status for each connected system that the verification looked at. Leave the others blank.');
  h += '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr style="background:var(--surface2,#f9fafb)">'
    + '<th style="padding:6px 8px;text-align:left;border-bottom:1px solid var(--border);min-width:160px">Interface</th>'
    + '<th style="padding:6px 8px;text-align:left;border-bottom:1px solid var(--border)">Status</th>'
    + '<th style="padding:6px 8px;text-align:left;border-bottom:1px solid var(--border);min-width:120px">Notes <span style="font-weight:400;font-size:11px">(optional)</span></th></tr></thead><tbody>';
  var ifaces = _w.interfaces || {};
  var cls = { 'Tested OK': 'chip-pass', 'Fault Found': 'chip-fail', 'Not Installed': '', 'Not Tested': '' };
  COM_INTERFACES.forEach(function(f) {
    var st = ifaces[f.key] || '', nt = ifaces[f.key + '_notes'] || '';
    h += '<tr><td style="padding:5px 8px;border-bottom:1px solid var(--border);font-size:12.5px;line-height:1.3">' + esc(f.label) + '</td><td style="padding:4px 6px;border-bottom:1px solid var(--border)"><div style="display:flex;gap:3px;flex-wrap:wrap">';
    ['Tested OK', 'Fault Found', 'Not Installed', 'Not Tested'].forEach(function(opt) {
      h += '<button class="chip chip-sm ' + (cls[opt] || '') + (st === opt ? ' on' : '') + '" onclick="fireIfaceSet(\'' + f.key + '\',\'' + opt + '\')">' + opt + '</button>';
    });
    h += '</div></td><td style="padding:4px 6px;border-bottom:1px solid var(--border)"><input value="' + esc(nt) + '" oninput="fireIfaceSet(\'' + f.key + '_notes\',this.value)" placeholder="e.g. Zone 3 only" style="width:100%;min-width:80px;font-size:12px"></td></tr>';
  });
  h += '</tbody></table></div>';
  h += _extTextarea('Other interfaces / notes <span class="lbl-opt">(optional)</span>', 'interfacesNotes', 2, 'Any other connected systems or further observations…');
  return h + _extNav();
}

// The "characters so far" line under the written reason. It is changed in place, so typing is not interrupted by drawing the screen again.
function _extReasonCount(n) {
  return n < 20
    ? '<span style="color:#dc2626"><i class="fa-solid fa-xmark" style="margin-right:3px"></i>' + n + '/20 characters minimum</span>'
    : '<span style="color:#1a6b40"><i class="fa-solid fa-check" style="margin-right:3px"></i>Reason accepted</span>';
}
export function fireExtReason(val) {
  _w.satJustification = val; _schedulePreview();
  var el = document.getElementById('fire-ext-reason-count');
  if (el) el.innerHTML = _extReasonCount(val.trim().length);
}

// Step 10: the outcome. Only Satisfactory or Unsatisfactory: an extension or a verification is either right or it is not.
function _extOutcomeStep() {
  var isExt = _w.certType === 'FA.5';
  var hasFail = _hasFailResults(), openIf = _openInterfaces();
  var needReason = hasFail || openIf.length > 0;
  if (hasFail && !_w.outcome) _w.outcome = 'UNSATISFACTORY';
  if (_w.outcome === 'REQUIRES ATTENTION') _w.outcome = '';   // a draft carried over from another type
  var h = '<h2 class="wiz-title">Outcome</h2>';
  if (hasFail) {
    h += '<div style="background:#fef2f2;border:1.5px solid #fca5a5;border-radius:8px;padding:10px 12px;margin-bottom:12px;display:flex;gap:9px;align-items:flex-start"><i class="fa-solid fa-triangle-exclamation" style="color:#dc2626;font-size:14px;margin-top:1px;flex-shrink:0"></i><div><div style="font-weight:700;color:#dc2626;font-size:13px;margin-bottom:2px">Failure recorded</div><div style="color:#7f1d1d;font-size:12px;line-height:1.5">A device or a check has a FAIL result, so the outcome is set to <strong>UNSATISFACTORY</strong>. You can change it if you need to.</div></div></div>';
  }
  if (openIf.length) {
    h += '<div style="background:#fffbeb;border:1.5px solid #fcd34d;border-radius:8px;padding:10px 12px;margin-bottom:12px;display:flex;gap:9px;align-items:flex-start"><i class="fa-solid fa-triangle-exclamation" style="color:#b45309;font-size:14px;margin-top:1px;flex-shrink:0"></i><div><div style="font-weight:700;color:#92400e;font-size:13px;margin-bottom:2px">A connected system has a fault</div><div style="color:#78350f;font-size:12px;line-height:1.5">' + openIf.map(esc).join('<br>') + '<br>A Satisfactory outcome needs a written reason, which is printed on the certificate.</div></div></div>';
  }
  h += '<div class="wiz-field"><label>Overall outcome *</label><div class="chip-row">';
  [['SATISFACTORY', 'chip-sat'], ['UNSATISFACTORY', 'chip-unsat']].forEach(function(o) {
    h += '<button class="chip ' + o[1] + (_w.outcome === o[0] ? ' on' : '') + '" onclick="firePick(\'outcome\',\'' + o[0] + '\')">' + o[0] + (needReason && o[0] === 'SATISFACTORY' ? '<i class="fa-solid fa-triangle-exclamation" style="font-size:10px;margin-left:3px;opacity:.7"></i>' : '') + '</button>';
  });
  h += '</div></div>';
  if (needReason && _w.outcome === 'SATISFACTORY') {
    var len = (_w.satJustification || '').trim().length;
    h += '<div style="margin-top:10px;padding:10px 12px;background:#fef2f2;border:1.5px solid #fca5a5;border-radius:6px"><div style="font-size:12px;font-weight:700;color:#dc2626;margin-bottom:5px"><i class="fa-solid fa-circle-exclamation" style="margin-right:5px"></i>Reason required</div>'
      + '<div style="font-size:11.5px;color:#7f1d1d;margin-bottom:8px;line-height:1.5">' + (hasFail ? 'A failure is recorded' : 'A connected system has a fault') + '. Write a reason (at least 20 characters) to give a Satisfactory outcome. It is printed on the certificate.</div>'
      + '<textarea rows="3" oninput="fireExtReason(this.value)" placeholder="e.g. The failed device was replaced during this visit and tested again. It now passes." style="width:100%;font-size:12.5px;resize:vertical;box-sizing:border-box">' + esc(_w.satJustification || '') + '</textarea>'
      + '<div id="fire-ext-reason-count" style="font-size:11px;margin-top:4px">' + _extReasonCount(len) + '</div>'
      + '</div>';
  }
  h += '<div class="wiz-field"><label>Fire alarm working when you left?</label><div class="chip-row">';
  ['Yes', 'No'].forEach(function(v) { h += '<button class="chip' + (_w.sysOperational === v ? ' on' : '') + '" onclick="firePick(\'sysOperational\',\'' + v + '\')">' + v + '</button>'; });
  h += '</div></div>';
  h += _extTextarea('Further work recommended <span class="lbl-opt">(optional)</span>', 'worksRecommended', 2, isExt ? 'e.g. Replace the call point in the plant room, which is cracked.' : 'e.g. Provide a zone chart for the first floor.');
  h += _v2In('Other documents looked at <span class="lbl-opt">(optional)</span>', 'otherRefDocs', 'e.g. Fire risk assessment dated 15/06/2026');
  if (!_w.outcome) h += '<p style="color:#dc2626;font-size:12px;margin-top:8px;display:flex;align-items:center;gap:6px"><i class="fa-solid fa-circle-exclamation"></i> Select an outcome above to continue</p>';
  return h + '<div class="wiz-nav"><button onclick="fireBack()" class="btn-sm"><i class="fa-solid fa-arrow-left"></i> Back</button><button onclick="fireNext()" class="btn-primary"' + (!_w.outcome ? ' disabled' : '') + '>Continue <i class="fa-solid fa-arrow-right"></i></button></div>';
}

// ── New FA.3 (formV 2) helpers ───────────────────────────────────────────────
// A new commercial installation has four certificates: Design, Installation, Commissioning and Acceptance.
// These pieces ask for what each of them needs. Certificates issued earlier are untouched (they have no formV).
function _isV2() { return _w.certType === 'FA.3' && Number(_w.formV) >= 2; }   // the second and third templates of FA.3 share the four-certificate layout
function _isV4() { return _w.certType === 'FA.3' && Number(_w.formV) >= 4; }   // the fourth template of FA.3 (optional handover papers)
// the fourth template of FA.1 and FA.2: the Battery column of the device list shows the type of battery
function _batV() { return (_w.certType === 'FA.1' || _w.certType === 'FA.2') && Number(_w.formV) >= 4; }
function _isV3() { return Number(_w.formV) >= 3; }                               // the third template, all four types
// The floor plans card is on the newest template of FA.3 (the fourth) and of FA.4, FA.5 and FA.6 (the third) only: an older certificate keeps the layout it was issued with
function _plansOn() { return (_w.certType === 'FA.3' && Number(_w.formV) >= 4) || ((_w.certType === 'FA.4' || _w.certType === 'FA.5' || _w.certType === 'FA.6') && Number(_w.formV) >= 3); }

// The checklist asked on the Schedule step: the commissioning list for a new system, the servicing list otherwise (each with the 2025 checks on the third template)
function _comSchedDefs() {
  if (_isV2()) return _isV3() ? COM_COMMISSIONING_ITEMS_V3 : COM_COMMISSIONING_ITEMS;
  return _isV3() ? COM_SERVICING_ITEMS_V3 : COM_SCHEDULE_ITEMS;
}

// Equipment that may not be fitted: "Pass all" leaves these for the engineer. The new list also has smoke detectors (a manual-only system has none).
function _ifFitted(id) { return _SCHED_IF_FITTED.has(id) || _SCHED_ASK_EACH.has(id) || (_isV2() && id === 'det_smoke') || _EXTVER_OPTIONAL.has(id); }

var _FAIL_KEYS = ['tFunctional','tInterlinked','tBattery','tMains','tBatResult','tSounder','tVisual','tCO','tFaultSim','tZoneIso','tKeySwitch'];
function _hasFailResults() {
  // FA.5 and FA.6 keep their checks in the checklist (not in the test answers the other types use)
  if (_isExtVer()) return (_w.detectors||[]).some(function(d){ return d.result === 'FAIL'; }) || _extVerFails().length > 0;
  return (_w.detectors||[]).some(function(d){ return d.result === 'FAIL'; }) || _FAIL_KEYS.some(function(k){ return _w[k] === 'FAIL'; });
}
// A new system with an interface that was not tested, or that has a fault, is not "complete", so Satisfactory needs a reason.
// On FA.5 and FA.6 an interface that was not tested is simply outside the work, so only a fault counts.
// On the fourth template of FA.3 a reason is optional for an interface that was only "Not Tested" (pass onlyFaults to leave those out).
function _openInterfaces(onlyFaults) {
  if (!_isV2() && !_isExtVer()) return [];
  var out = [];
  COM_INTERFACES.forEach(function(f) {
    var st = (_w.interfaces||{})[f.key];
    if (st === 'Fault Found' || (st === 'Not Tested' && !_isExtVer() && !onlyFaults)) out.push(f.label + ' — ' + st.toLowerCase());
  });
  return out;
}
// Is a written reason compulsory for a Satisfactory outcome? A failed result or an interface with a fault always needs one.
function _satNeedsReason() { return _hasFailResults() || _openInterfaces(_isV4()).length > 0; }

function _v2Sect(title) {
  return '<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border)"><div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">' + title + '</div></div>';
}
function _v2In(label, key, ph, style) {
  return '<div class="wiz-field"><label>' + label + '</label><input value="' + esc(_w[key]||'') + '" oninput="fireSet(\'' + key + '\',this.value)" placeholder="' + esc(ph||'') + '"' + (style ? ' style="' + style + '"' : '') + '></div>';
}

// System step: who designed it and who installed it
function _v2WorkBlock() {
  var h = _v2Sect('Who did the work <span style="font-weight:400;text-transform:none;letter-spacing:0">— design and installation each have their own certificate</span>');
  [
    { by:'designBy', name:'Design',
      own:   [['designerName','Name of the person signing the design certificate','Leave blank if it is the engineer issuing this certificate'],['designerQual','Their post','e.g. Fire Alarm Designer'],['designerRegNo','Their registration number (optional)',''],['designDate','Date of the design (optional)','DD/MM/YYYY']],
      other: [['designOrgName','Design organisation','e.g. ABC Fire Design Ltd'],['designerName','Designer (optional)','Name'],['designCertRef','Their design certificate reference (optional)',''],['designDate','Date of their design certificate (optional)','DD/MM/YYYY']] },
    { by:'installBy', name:'Installation',
      own:   [['installerName','Name of the person signing the installation certificate','Leave blank if it is the engineer issuing this certificate'],['installerQual','Their post','e.g. Installation Engineer'],['installerRegNo','Their registration number (optional)','']],
      other: [['installOrgName','Installation organisation','e.g. ABC Fire & Security Ltd'],['installerName','Installer (optional)','Name'],['installCertRef','Their installation certificate reference (optional)','']] }
  ].forEach(function(blk) {
    var by = _w[blk.by] || 'us';
    h += '<div class="wiz-field"><label>' + blk.name + ' carried out by</label><div class="chip-row">';
    [['us','This company'],['others','Someone else']].forEach(function(o) {
      h += '<button class="chip' + (by === o[0] ? ' on' : '') + '" onclick="firePick(\'' + blk.by + '\',\'' + o[0] + '\')">' + o[1] + '</button>';
    });
    h += '</div></div>';
    (by === 'others' ? blk.other : blk.own).forEach(function(f) { h += _v2In(f[1], f[0], f[2], f[0].indexOf('Date') > -1 ? 'max-width:160px' : ''); });
  });
  h += _v2In('Date installation was completed', 'installDate', 'DD/MM/YYYY', 'max-width:160px');
  h += '<div style="font-size:11px;color:var(--muted);margin:-4px 0 8px;line-height:1.5">When someone other than the engineer issuing this certificate signs the Design, Installation or Commissioning certificate, the Date box of that certificate prints the date you give for it here (the design date above, the date installation was completed, or the date of commissioning on the System step). A date left blank uses the date of the tests.</div>';
  return h;
}

// Outcome step: who commissioned it, and the acceptance certificate
function _v2SignoffBlock() {
  var h = _v2Sect('Commissioning certificate');
  h += '<p style="font-size:12px;color:var(--muted);margin:0 0 8px;line-height:1.5">Signed by the engineer issuing this certificate unless you name someone else.</p>';
  h += _v2In('Commissioned by (leave blank if it is the engineer issuing this certificate)', 'commEngName', 'Full name');
  h += _v2In('Their post (optional)', 'commEngQual', 'e.g. Commissioning Engineer');
  h += _v2In('Their registration number (optional)', 'commEngRegNo', '', 'max-width:240px');
  h += _v2Sect('Acceptance certificate <span style="font-weight:400;text-transform:none;letter-spacing:0">— signed by the client or their representative</span>');
  h += _v2In('Name of the person accepting the system', 'acceptName', 'Full name');
  h += _v2In('Their position', 'acceptPosition', 'e.g. Building Manager, Director of the management company');
  h += '<div class="wiz-field"><label>Date of acceptance <span class="lbl-opt">(servicing is counted from this date)</span></label><input value="' + esc(_w.acceptDate||'') + '" oninput="fireSetAcceptDate(this.value)" placeholder="DD/MM/YYYY" style="max-width:160px"><div id="fire-accept-next" style="font-size:11px;color:var(--muted);margin-top:4px">' + _acceptNextText() + '</div></div>';
  h += '<div class="wiz-field"><label>Documents handed over</label>';
  if (_isV4()) h += '<p style="font-size:12px;color:var(--muted);margin:0 0 6px;line-height:1.5">The battery calculation and the cause and effect chart are optional. They are left off the certificate unless you choose Supplied or To follow.</p>';
  ACCEPT_DOCS.forEach(function(d) {
    var cur = (_w.handDocs||{})[d[0]] || '';
    h += '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 0;border-bottom:1px solid var(--border)"><span style="font-size:12.5px;flex:1;line-height:1.3">' + esc(d[1]) + (_isV4() && ACCEPT_OPTIONAL[d[0]] ? ' <span class="lbl-opt">(optional)</span>' : '') + '</span><div style="display:flex;gap:3px;flex-shrink:0">';
    [['Supplied','Supplied'],['To follow','To follow'],['N/A','N/A']].forEach(function(o) {
      h += '<button class="chip chip-sm' + (cur === o[0] ? ' on' : '') + '" onclick="fireSetHandDoc(\'' + d[0] + '\',\'' + o[0] + '\')">' + o[1] + '</button>';
    });
    h += '</div></div>';
  });
  h += '</div>';
  if (_isV3()) h += _adviceBlock('Advice given at handover', 'Tick what you told the responsible person when the system was handed over. It is printed on the acceptance certificate.');
  h += '<div class="wiz-field"><label>Notes on acceptance <span class="lbl-opt">(optional)</span></label><textarea rows="2" oninput="fireSet(\'acceptNotes\',this.value)" placeholder="e.g. Fire alarm logbook to follow. Training to be given to the site manager next week." style="width:100%;font-size:13px;resize:vertical">' + esc(_w.acceptNotes||'') + '</textarea></div>';
  return h;
}

function _acceptNextText() {
  if (!_w.nextInspDate) return '';
  return _addMonths(_w.acceptDate, 6)
    ? 'First service due ' + esc(_w.nextInspDate) + ' (6 months after acceptance). Change it on the Dates step if needed.'
    : 'Until a date of acceptance is entered, the first service is counted from the test date: ' + esc(_w.nextInspDate) + '.';
}

// ── Third template (formV 3): the questions it adds ──────────────────────────
// Asked only on a certificate on the third template, so a certificate on an older template never sees them.
// The sentences are written for this app. They should be checked against the model certificates (BS 5839-6 Annex E, BS 5839-1:2025 Annex G).

// Stamps a new certificate with the newest template of its type. A draft that was never issued moves up as well (it only gains questions).
function _stampNewestLayout() {
  var n = NEWEST_LAYOUT[_w.certType];
  if (!n) { delete _w.formV; return; }
  var _was = Number(_w.formV) || 1;
  _w.formV = n.formV;
  if (_w.certType === 'FA.1' && !_w.respFor) _w.respFor = ['Design', 'Installation', 'Commissioning'];
  if (_batV() && _was < 4) _batMoveOld(_w.detectors);
}
// Older answers for the fourth template of FA.1 / FA.2: a battery type typed by hand into the old "Battery replaced?" answer moves to the battery type box,
// and N/A (it prints nothing on this template) goes back to nothing chosen. Yes and No are kept.
function _batMoveOld(dets) {
  (dets || []).forEach(function(d) {
    var br = String(d.batReplaced || '').trim();
    if (br && !/^(N\/A|Yes|No)$/i.test(br)) { if (!String(d.batType || '').trim()) d.batType = br; d.batReplaced = ''; }
    else if (/^N\/A$/i.test(br)) d.batReplaced = '';
  });
}

// A row of one-choice buttons
function _v3Chips(key, opts) {
  var h = '<div class="chip-row">';
  opts.forEach(function(o) { h += '<button class="chip' + (_w[key] === o[0] ? ' on' : '') + '" onclick="firePick(\'' + key + '\',\'' + esc(o[0]) + '\')">' + esc(o[1]) + '</button>'; });
  return h + '</div>';
}
function _v3Note(text, amber) {
  var c = amber ? ['#fffbeb', '#fcd34d', '#92400e', 'fa-triangle-exclamation', '#b45309'] : ['#eff6ff', '#bfdbfe', '#1e40af', 'fa-circle-info', '#2563eb'];
  return '<div style="display:flex;gap:7px;align-items:flex-start;background:' + c[0] + ';border:1px solid ' + c[1] + ';border-radius:6px;padding:8px 11px;margin:4px 0 10px"><i class="fa-solid ' + c[3] + '" style="color:' + c[4] + ';font-size:12px;margin-top:2px;flex-shrink:0"></i><span style="font-size:12px;color:' + c[2] + ';line-height:1.5">' + text + '</span></div>';
}

// The areas the system covers are asked when it does not cover the whole building: a home with category LD2 or PD2, a commercial
// system with category L2, L5 or P2. A new commercial installation always says. Optional on a home inspection (FA.2).
function _areasRequired() {
  var c = _w.sysCategory || '';
  if (_w.certType === 'FA.3') return true;
  if (_w.certType === 'FA.4') return /^(L2|L5|P2)\b/.test(c);
  if (_w.certType === 'FA.1') return /^(LD2|PD2)\b/.test(c);
  return false;
}
function _areasAsked() { return _areasRequired() || (_w.certType === 'FA.2' && /^(LD2|PD2)\b/.test(_w.sysCategory || '')); }
function _areasBlock() {
  var ph = _isComm() ? 'e.g. Communal areas only: entrance lobby, corridors and stairwells on all floors. The flats are not covered.' : 'e.g. Hallway, landing and living room. The bedrooms are not covered.';
  return '<div class="wiz-field"><label>Areas protected' + (_areasRequired() ? ' *' : ' <span class="lbl-opt">(optional)</span>') + '</label><textarea rows="2" oninput="fireSet(\'areasProtected\',this.value)" placeholder="' + esc(ph) + '" style="width:100%;font-size:13px;resize:vertical">' + esc(_w.areasProtected||'') + '</textarea><div style="font-size:11px;color:var(--muted);margin-top:3px">Say which parts of the building the system covers. It is printed on the certificate.</div></div>';
}

// FA.1: which of design, installation and commissioning this certificate covers
function _respBlock() {
  var cur = _w.respFor || ['Design', 'Installation', 'Commissioning'];
  var h = _v2Sect('What this certificate covers');
  h += '<p style="font-size:12px;color:var(--muted);margin:0 0 8px;line-height:1.5">Choose what you are responsible for. Anything you leave out needs its own certificate from whoever did it.</p><div class="chip-row">';
  ['Design', 'Installation', 'Commissioning'].forEach(function(x) {
    h += '<button class="chip' + (cur.indexOf(x) >= 0 ? ' on' : '') + '" onclick="fireToggleResp(\'' + x + '\')">' + x + '</button>';
  });
  return h + '</div>';
}

// Variations from the standard: the app always asks, so "None" on the certificate is a real answer
function _varBlock() {
  var comm = _isComm() || _isExtVer();   // FA.5 and FA.6 use the BS 5839-1 wording
  var h = _v2Sect('Variations from ' + (comm ? 'BS 5839-1:2025' : 'BS 5839-6:2019+A1:2020'));
  h += '<p style="font-size:12px;color:var(--muted);margin:0 0 8px;line-height:1.5">' + (comm
    ? 'A variation is anything in the design or the system that departs from the standard. Each one needs a reason, should be agreed with the people concerned, and should be recorded in the system logbook.'
    : 'A variation is anything that departs from the standard. For example: Grade D2 alarms in a rented flat, where BS 5839-6 recommends Grade D1 with category LD2. Say what it is and who agreed to it.') + '</p>';
  h += '<div class="wiz-field"><label>Are there any variations? *</label><div class="chip-row">';
  [['none', 'No variations'], ['some', 'Yes, there are variations']].forEach(function(o) {
    h += '<button class="chip' + (_w.varStatement === o[0] ? ' on' : '') + '" onclick="fireVarPick(\'' + o[0] + '\')">' + o[1] + '</button>';
  });
  h += '</div></div>';
  if (_w.varStatement === 'some') {
    h += '<div class="wiz-field"><label>What are the variations? *</label><textarea rows="3" oninput="fireSet(\'departuresNotes\',this.value)" placeholder="' + esc(comm ? 'e.g. No sounders in the plant room, which is not normally occupied.' : 'e.g. Grade D2 fitted instead of Grade D1.') + '" style="width:100%;font-size:13px;resize:vertical">' + esc(_w.departuresNotes||'') + '</textarea></div>';
    if (comm) {
      h += '<div class="wiz-field"><label>Reason for the variations *</label><textarea rows="2" oninput="fireSet(\'varReason\',this.value)" placeholder="e.g. The plant room is locked and visited only by maintenance staff." style="width:100%;font-size:13px;resize:vertical">' + esc(_w.varReason||'') + '</textarea></div>';
      h += _v2In('Agreed with', 'varAgreedWith', 'Name and role, e.g. the building owner');
      h += _v2In('Date agreed', 'varAgreedDate', 'DD/MM/YYYY', 'max-width:160px');
      h += '<div class="wiz-field"><label>Recorded in the system logbook?</label>' + _v3Chips('varInLogbook', [['Yes', 'Yes'], ['No', 'Not yet']]) + '</div>';
    } else {
      h += '<div class="wiz-field"><label>Agreed with the relevant parties?</label>' + _v3Chips('varAgreed', [['Yes', 'Yes'], ['No', 'Not yet']]) + '</div>';
      h += _v2In('Agreed with', 'varAgreedWith', 'e.g. the landlord');
    }
  }
  return h + _varWarnings();
}
export function fireVarPick(val) {
  var typed = (_w.departuresNotes || _w.varReason || _w.varAgreedWith || '').toString().trim();
  if (val === 'none' && typed) {
    confirm2('Remove the variations you have typed? The certificate will say there are no variations.').then(function(ok) { if (ok) _fireClearVars(); });
    return;
  }
  _w.varStatement = val; fireRenderStep();
}
function _fireClearVars() {
  _w.varStatement = 'none';
  ['departuresNotes', 'varReason', 'varAgreed', 'varAgreedWith', 'varAgreedDate', 'varInLogbook'].forEach(function(k) { _w[k] = ''; });
  fireRenderStep();
}
// Two variations are never acceptable under BS 5839-1:2025. The app warns (it does not stop the certificate): no zone plan where a storey
// has more than one zone; no link to an alarm receiving centre in a residential care home or supported housing that needs one.
function _varWarnings() {
  if (!_isV3() || !_isComm()) return '';
  var w = [];
  var s = _w.scheduleItems || {}, docs = _w.handDocs || {};
  var noPlan = (parseInt(_w.sysZones, 10) || 0) > 1 && (_w.certType === 'FA.4' ? (s.doc_zone_chart === 'FAIL' || s.doc_zone_chart === 'N/A') : (docs.zone === 'N/A' || docs.zone === 'To follow'));
  if (noPlan) w.push('There is more than one zone but no zone plan or zone chart is recorded. BS 5839-1:2025 does not accept leaving out the zone plan as a variation, especially where people sleep. Provide one.');
  var arc = (_w.interfaces || {}).iface_arc;
  if (/^(Care Home|Sheltered)/.test(_w.premisesType || '') && (arc === 'Not Installed' || arc === 'Not Tested' || arc === 'Fault Found')) {
    w.push('A residential care home, or supported housing that needs a Grade A system, must send fire signals to an alarm receiving centre. BS 5839-1:2025 does not accept leaving this out as a variation.');
  }
  return w.map(function(t) { return _v3Note(esc(t), true); }).join('');
}

// FA.1 and FA.2: the smoke and carbon monoxide alarm record (rented homes in England)
function _alarmRecBlock() {
  var h = _v2Sect('Smoke &amp; carbon monoxide alarm record <span style="font-weight:400;text-transform:none;letter-spacing:0">(optional)</span>');
  h += '<p style="font-size:12px;color:var(--muted);margin:0 0 8px;line-height:1.5">For a home let to a tenant in England, the landlord must have a smoke alarm on every storey used as living accommodation (a bathroom or toilet counts, and a hall or landing is part of a room) and a carbon monoxide alarm in every room used as living accommodation that has a fixed combustion appliance. A gas cooker does not count. This records what you found or fitted, and is not legal advice.</p>';
  h += '<div class="wiz-field"><label>Is the home let to a tenant?</label>' + _v3Chips('regRented', [['Yes', 'Yes'], ['No', 'No']]) + '</div>';
  h += '<div class="wiz-field"><label>Smoke alarm on every storey used as living accommodation?</label>' + _v3Chips('regSmokeEach', [['Yes', 'Yes'], ['No', 'No']]) + '</div>';
  if (_w.regSmokeEach === 'Yes') h += _v2In('Which storeys?', 'regSmokeStoreys', 'e.g. Ground floor and first floor');
  if (_w.regSmokeEach === 'No') h += _v3Note('Record the missing smoke alarm as a defect on the Defects step.', true);
  h += '<div class="wiz-field"><label>Carbon monoxide alarm in every room used as living accommodation that has a fixed combustion appliance (not a gas cooker)?</label>' + _v3Chips('regCoEach', [['Yes', 'Yes'], ['No', 'No'], ['N/A', 'No such appliance']]) + '</div>';
  if (_w.regCoEach === 'Yes') h += _v2In('Which rooms and appliances?', 'regCoRooms', 'e.g. Kitchen (gas boiler)');
  if (_w.regCoEach === 'No') h += _v3Note('Record the missing carbon monoxide alarm as a defect on the Defects step.', true);
  return h;
}

// FA.1: the commissioning test statement. FA.1 and FA.2: who was given the operating instructions.
function _commStmtBlock() {
  var h = '';
  if (_w.certType === 'FA.1') {
    h += _v2Sect('Commissioning tests <span style="font-weight:400;text-transform:none;letter-spacing:0">(optional)</span>');
    h += '<p style="font-size:12px;color:var(--muted);margin:0 0 8px;line-height:1.5">Say whether the whole system was tested. Leave it blank if you do not want the certificate to state it.</p>';
    h += _v3Chips('commTestStmt', [['all', 'The whole system was tested and operated correctly'], ['except', 'Tested, with exceptions']]);
    if (_w.commTestStmt === 'except') h += '<div class="wiz-field"><label>What was not tested, and why</label><textarea rows="2" oninput="fireSet(\'commTestNote\',this.value)" style="width:100%;font-size:13px;resize:vertical">' + esc(_w.commTestNote||'') + '</textarea></div>';
  }
  h += _v2Sect('Operating instructions');
  h += _v2In('Instructions given to' + (_w.certType === 'FA.2' ? ' <span class="lbl-opt">(optional)</span>' : ''), 'instrGivenTo', 'Name of the person who was given the operating instructions');
  return h;
}

// FA.4: the false alarm rate, worked out live (100 x false alarms / automatic detectors; FIA guide to BS 5839-1:2025, Annex F)
function _faRateText() {
  var i = falseAlarmInfo(_w);
  if (i.n === null) return 'Type the number of false alarms in the last 12 months to see the rate.';
  if (i.rate === null) return 'The rate cannot be worked out until the number of automatic detectors is known. Add the devices on the Devices step, or type the number below.';
  return '<strong>' + i.rate.toFixed(1) + ' per 100 detectors a year</strong> (' + i.n + ' false alarm' + (i.n === 1 ? '' : 's') + ' &divide; ' + i.det + ' automatic detectors &times; 100). '
    + (i.level === 'in-depth' ? 'Above 5 on a system with more than 40 detectors: an in-depth investigation is recommended.' : (i.level === 'preliminary' ? 'Above 4: a preliminary investigation is recommended.' : 'Not above 4, so the rate does not call for an investigation.'));
}
export function fireFaRate() { var el = document.getElementById('fire-fa-rate'); if (el) el.innerHTML = _faRateText(); }
function _faRateBlock() {
  var h = '<div class="wiz-field"><label>Automatic fire detectors on the system <span class="lbl-opt">(leave blank to count them from the device list)</span></label><input type="number" min="0" value="' + esc(_w.autoDetCount||'') + '" oninput="fireSet(\'autoDetCount\',this.value);fireFaRate()" placeholder="' + esc(String(falseAlarmInfo(Object.assign({}, _w, { autoDetCount: '' })).det || 'e.g. 60')) + '" style="max-width:120px"><div style="font-size:11px;color:var(--muted);margin-top:3px">Smoke, heat, multi-sensor and beam detectors count. Call points, sounders and CO alarms do not.</div></div>';
  return h + '<div id="fire-fa-rate" style="font-size:12px;line-height:1.5;background:var(--surface2);border-radius:6px;padding:8px 11px;margin:0 0 12px">' + _faRateText() + '</div>';
}

// Advice given to the responsible person (BS 5839-1:2025, clause 29.6): at handover of a new system, or as a reminder at a service visit
function _adviceBlock(title, intro) {
  var h = _v2Sect(title);
  h += '<p style="font-size:12px;color:var(--muted);margin:0 0 8px;line-height:1.5">' + intro + '</p><div class="chip-row">';
  [['advDocs', 'Told to keep the system documents up to date and available'], ['advFalseAlarm', 'Told to investigate every false alarm, and the false alarm categories explained']].forEach(function(o) {
    h += '<button class="chip' + (_w[o[0]] === 'Yes' ? ' on' : '') + '" onclick="fireToggleAdv(\'' + o[0] + '\')">' + o[1] + '</button>';
  });
  return h + '</div>';
}
export function fireToggleAdv(key) { _w[key] = _w[key] === 'Yes' ? '' : 'Yes'; fireRenderStep(); }
export function fireToggleResp(x) {
  var cur = (_w.respFor || ['Design', 'Installation', 'Commissioning']).slice();
  var i = cur.indexOf(x);
  if (i >= 0) cur.splice(i, 1); else cur.push(x);
  _w.respFor = cur; fireRenderStep();
}

// A heat detector in a room where people sleep (shown on the device card as the type or the location is typed)
function _heatWarnHtml(det) {
  if (!_isV3() || !(_isComm() || _w.certType === 'FA.5') || !heatInSleepingRoom(det)) return '';
  if (_w.certType === 'FA.5' && !/^(Added|Replaced|Moved)$/.test(det.action || '')) return '';   // only the devices the work put in

  return _v3Note('Heat detectors are no longer permitted in rooms where people sleep (BS 5839-1:2025, categories L2 and L3). An existing system need not change unless it is upgraded. On a new or upgraded system, use another type of detector, or record this under Variations.', true);
}

// What is missing on the System step of a third-template certificate (checked again when the certificate is issued)
function _v3SystemProblem() {
  if (!_isV3()) return '';
  if (_w.certType === 'FA.1' && !(_w.respFor || []).length) return 'Choose at least one of design, installation and commissioning';
  if (_areasRequired() && !(_w.areasProtected || '').trim()) return 'Say which areas the system protects';
  if (_w.varStatement !== 'none' && _w.varStatement !== 'some') return 'Say whether there are any variations from the standard';
  if (_w.varStatement === 'some') {
    if (!(_w.departuresNotes || '').trim()) return 'Describe the variations';
    if ((_isComm() || _isExtVer()) && !(_w.varReason || '').trim()) return 'Give the reason for the variations';
  }
  return '';
}

// A saved third-template certificate keeps the company details it was issued with. This says when Settings now differ.
function _coChangedBox() {
  if (!_isV3() || !_w._editId || !_w.coSnap) return '';
  var now = coDetailsNow(), was = _w.coSnap;
  if (['name', 'address', 'phone', 'email', 'niceic', 'bafe', 'liability'].every(function(k) { return (now[k] || '') === (was[k] || ''); })) return '';
  return '<div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:6px;padding:8px 11px;margin-bottom:12px;font-size:12px;color:#9a3412;line-height:1.5">This certificate prints the company details it was issued with (' + esc(was.name || '') + '). Your company details in Settings have changed since. <button onclick="fireUseTodaysCo()" style="margin-left:6px;padding:3px 10px;border-radius:6px;border:1px solid #fb923c;background:#fff;color:#9a3412;font:inherit;font-size:12px;font-weight:600;cursor:pointer">Use today\u2019s company details</button></div>';
}
export function fireUseTodaysCo() {
  _w.coSnap = Object.assign(coDetailsNow(), { at: new Date().toISOString() });
  toast('Today\u2019s company details will be printed on this certificate', 'success');
  fireRenderStep();
}

// ── Helper: test row ──────────────────────────────────────────────────────────
function _testRow(label, key, options) {
  var html = `<div class="wiz-field"><label>${esc(label)}</label><div class="chip-row">`;
  options.forEach(v => {
    var cls = v==='PASS'?'chip-pass':v==='FAIL'?'chip-fail':'chip-na';
    var icon = v==='PASS' ? '<i class="fa-solid fa-check" style="font-size:10px;margin-right:2px"></i>' : v==='FAIL' ? '<i class="fa-solid fa-xmark" style="font-size:10px;margin-right:2px"></i>' : '';
    html += `<button class="chip ${cls}${_w[key]===v?' on':''}" onclick="firePick('${key}','${v}')">${icon}${v}</button>`;
  });
  html += `</div></div>`;
  return html;
}

// ── Helpers: one-tap fill for the long Pass / N/A lists ──────────────────────
// Works out (or, when dry is false, does) a bulk fill. It only touches answers still blank, so it never
// overwrites a choice the engineer made. Returns how many were filled and how many were left for them.
function _bulkApply(scope, mode, dry) {
  var pass = mode === 'pass', done = 0, left = 0;
  function put(store, key, v) { if (!dry) store[key] = v; done++; }
  if (scope === 'schedule') {
    if (!_w.scheduleItems) _w.scheduleItems = {};
    if (!_w.annexGChecks) _w.annexGChecks = {};
    (_isExtVer() ? _extVerDefs() : _isComm() ? _comSchedDefs() : DOM_SCHEDULE_ITEMS).forEach(function(sec) { sec[1].forEach(function(item) {
      var id = item[0];
      if (_w.scheduleItems[id]) return;
      var fitted = _ifFitted(id);
      if (pass && fitted) { left++; return; }
      if (!pass && !fitted) return;
      var v = pass ? 'PASS' : 'N/A';
      put(_w.scheduleItems, id, v);
      var ak = _SCHED_ANNEX_MAP[id];   // Annex G shows the same item, keep it in step
      if (ak && !_isV2() && !_w.annexGChecks[ak] && !dry) _w.annexGChecks[ak] = v;
    }); });
  } else if (scope === 'tests') {
    var sch = _w.scheduleItems || {};
    ['tMains','tBatResult','tSounder','tVisual','tZoneIso','tFaultSim','tKeySwitch'].forEach(function(k) {
      if (_w[k]) return;
      var fitted = _TEST_IF_FITTED.indexOf(k) >= 0;
      if (pass && fitted) { left++; return; }
      if (!pass && !fitted) return;
      var sv = sch[_TEST_FROM_SCHED[k]];
      if (pass && sv && sv !== 'PASS') { left++; return; }   // the schedule says otherwise, so the engineer decides
      put(_w, k, pass ? 'PASS' : 'N/A');
    });
  } else if (scope === 'checks' && pass) {
    if (!_w.annexFa2Checks) _w.annexFa2Checks = {};
    (_w.certType === 'FA.2' ? FA2_CHECKS : FA1_CHECKS).forEach(function(c) {
      if (!_w.annexFa2Checks[c.id]) put(_w.annexFa2Checks, c.id, 'PASS');
    });
  } else if (scope === 'devices' && pass) {
    (_w.detectors || []).forEach(function(d) { if (!d.result && d.action !== 'Taken out') put(d, 'result', 'PASS'); });   // a device taken out was not tested
  } else if (scope === 'ifaces' && !pass) {
    if (!_w.interfaces) _w.interfaces = {};
    COM_INTERFACES.forEach(function(f) { if (!_w.interfaces[f.key]) put(_w.interfaces, f.key, 'Not Installed'); });
  }
  return { done: done, left: left };
}

// The bar only shows while there is something left to fill. Labels carry the count so nothing is a surprise.
function _bulkBar(scope, note, labels) {
  var nPass = _bulkApply(scope, 'pass', true).done, nNa = _bulkApply(scope, 'na', true).done;
  if (!nPass && !nNa) return '';
  var L = labels || {};
  var html = '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 12px;padding:10px 12px;background:var(--surface2);border-radius:8px">';
  html += '<span style="font-size:12px;color:var(--muted);flex:1 1 190px;line-height:1.4">' + note + '</span>';
  if (nPass) html += '<button type="button" class="chip chip-pass" onclick="fireBulk(\'' + scope + '\',\'pass\')"><i class="fa-solid fa-check" style="font-size:10px;margin-right:3px"></i>' + (L.pass || 'Pass all') + ' (' + nPass + ')</button>';
  if (nNa)   html += '<button type="button" class="chip" onclick="fireBulk(\'' + scope + '\',\'na\')">' + (L.na || 'Set the rest N/A') + ' (' + nNa + ')</button>';
  return html + '</div>';
}

// ── Exported wizard actions (called from HTML onclick) ────────────────────────
export function fireBulk(scope, mode) {
  var r = _bulkApply(scope, mode, false);
  var word = scope === 'ifaces' ? 'Not installed' : (mode === 'pass' ? 'Pass' : 'N/A');
  toast(r.done + ' set to ' + word + (r.left ? ' — ' + r.left + ' left for you to answer' : ''), 'success');
  fireRenderStep();
}
export function firePick(key, val) {
  _w[key] = val;
  if (key === 'certType' && !_w._editId) _stampNewestLayout();
  if (key === 'certType' && !_w._editId && _isExtVer()) _w.nextInspDate = '';   // a date picked for another type is not carried over
  if (key === 'certType' && !_w.nextInspDate && _w.testDate && !_isExtVer()) {
    _w.nextInspDate = _addMonths(_w.testDate, (val === 'FA.3' || val === 'FA.4') ? 6 : 12);
  }

  if (key === 'sysInterlinkMethod') {
    if (!_w.annexFa2Checks) _w.annexFa2Checks = {};
    if (val === 'Not interlinked') { _w.tInterlinked = 'N/A'; _w.annexFa2Checks.s03 = 'N/A'; }
    else { if (_w.tInterlinked === 'N/A') _w.tInterlinked = 'PASS'; if (_w.annexFa2Checks.s03 === 'N/A') _w.annexFa2Checks.s03 = 'PASS'; }
  }
  if (key === 'coAlarmsPresent') {
    if (val === 'No' || val === 'N/A') { _w.tCO = 'N/A'; }
    else if (val === 'Yes') { if (_w.tCO === 'N/A') _w.tCO = 'PASS'; }
  }
  if (key === 'sysPowerSupply') {
    if (!_w.annexFa2Checks) _w.annexFa2Checks = {};
    if (val === 'Mains') { _w.tBattery = 'N/A'; _w.annexFa2Checks.s04 = 'N/A'; }
    else { if (_w.tBattery === 'N/A') _w.tBattery = 'PASS'; if (_w.annexFa2Checks.s04 === 'N/A') _w.annexFa2Checks.s04 = 'PASS'; }
  }
  fireRenderStep();
}
export function fireSet(key, val)  { _w[key] = val; _schedulePreview(); }

var _limSugg = [];
export function fireInspLimInput(val) {
  _w.inspLimitations = val;
  _fireDirty = true;
  var hist = [];
  try { hist = JSON.parse(localStorage.getItem('fire_lim_history') || '[]'); } catch {}
  _limSugg = val.length >= 2
    ? hist.filter(function(h) { return h.toLowerCase().includes(val.toLowerCase()); }).slice(0, 8)
    : [];
  var ddEl = document.getElementById('fire-lim-sugg');
  if (ddEl) {
    if (_limSugg.length > 0) {
      ddEl.innerHTML = _limSugg.map(function(s, i) {
        return '<div style="padding:8px 12px;cursor:pointer;font-size:13px;border-bottom:1px solid var(--border);color:var(--text)" onmousedown="firePickLimitation(' + i + ')">' + esc(s) + '</div>';
      }).join('');
      ddEl.style.display = 'block';
    } else {
      ddEl.style.display = 'none';
    }
  }
}
export function firePickLimitation(idx) {
  if (_limSugg[idx] !== undefined) { _w.inspLimitations = _limSugg[idx]; _fireDirty = true; fireRenderStep(); }
}
export function fireLimBlur(val) {
  if (!val || !val.trim()) return;
  try {
    var hist = JSON.parse(localStorage.getItem('fire_lim_history') || '[]');
    var trimmed = val.trim();
    if (!hist.includes(trimmed)) { hist.unshift(trimmed); hist = hist.slice(0, 20); localStorage.setItem('fire_lim_history', JSON.stringify(hist)); }
  } catch {}
}
export function fireSetAnnexG(id, val) {
  if (!_w.annexGChecks) _w.annexGChecks = {};
  _w.annexGChecks[id] = (_w.annexGChecks[id] === val) ? '' : val;
  var newVal = _w.annexGChecks[id];
  if (newVal) {
    var schedKey = _ANNEX_SCHED_MAP[id];
    if (schedKey) {
      var existing = (_w.scheduleItems || {})[schedKey] || '';
      if (!existing) { if (!_w.scheduleItems) _w.scheduleItems = {}; _w.scheduleItems[schedKey] = newVal; }
      else if (existing !== newVal) { _fireShowSyncPopup('schedule', schedKey, existing, newVal); return; }
    }
  }
  fireRenderStep();
}
// ═════════════════════════════════════════════════════════════════════════════
// Signatures (the Review step)
// Every box that is signed on a certificate can take a signature drawn on the screen, the saved signature (the engineer's, from Settings), or be
// left blank to be signed by hand. The choice is kept in _w.sigs[box] = { m: 'saved' | 'pad' | 'blank', i: picture, t: when, auto: 1 }, where auto
// means it is still only the starting choice and may change when the engineer's name changes. The engineer's picture stays in _w.enggSigData, where
// it always was. The boxes: eng (the engineer issuing the certificate), design, install and comm (a named person other than the engineer signs that
// FA.3 certificate), accept (the client), tenant (the acknowledgment) and outOrg (the outgoing organisation).
// A certificate with no sigV was issued before this and prints exactly as it did (pdf.js).
// The section is drawn piece by piece after the first time (_sigUpdate): a box that is being typed in, or a pad that is being signed on, is never
// replaced, so the cursor and the signature stay where they are.
// ═════════════════════════════════════════════════════════════════════════════
function _sigNorm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
function _sigSame(a, b) { var x = _sigNorm(a), y = _sigNorm(b); return !!x && x === y; }   // "I. Ahmad", "I AHMAD" and "i ahmad" are one person
function _sigTrim(v) { return String(v || '').trim(); }
function _sigSavedOwner() { return getSetting('fire_default_engineer', getSetting('fa_engineer', getSetting('default_engineer', ''))); }
function _sigSettingsPic() { return getSetting('fire_engg_sig_data', '') || getSetting('el_sig_data', ''); }

// What "the saved signature" is for this certificate: the picture in Settings and the engineer it belongs to. For an older certificate opened to be
// edited it is the picture that certificate was issued with and the engineer named on it.
function _sigContext() {
  if (_sigCtx) return _sigCtx;
  var old = _w._editId ? _sigOrig : null;
  _sigCtx = (old && old.pic) ? { pic: old.pic, owner: old.owner, rec: true } : { pic: _sigSettingsPic(), owner: _sigSavedOwner(), rec: false };
  return _sigCtx;
}

// The boxes this certificate will print for signing, in order. Follows the same "is it the engineer or someone else" rule as the printed page.
function _sigList() {
  var list = [], eName = _sigTrim(_w.engineerName);
  var joinAnd = function(a) { return a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a[0]; };
  var orgIn = _isComm() && _w.changeOfOrg === 'yes';   // the "change of servicing organisation" page has two signature boxes
  if (_isV2()) {
    var dOwn = !_w.designerName || _w.designerName === _w.engineerName;
    var iOwn = !_w.installerName || _w.installerName === _w.engineerName;
    var cOwn = !_w.commEngName || _w.commEngName === _w.engineerName;
    var uses = [];
    if (_w.designBy !== 'others' && dOwn) uses.push('Design');
    if (_w.installBy !== 'others' && iOwn) uses.push('Installation');
    if (cOwn) uses.push('Commissioning');
    if (uses.length || orgIn) {
      var u = uses.length ? 'Signs the ' + joinAnd(uses) + ' certificate' + (uses.length > 1 ? 's' : '') : 'Signs';
      list.push({ k: 'eng', title: 'Engineer', name: eName, saved: true, uses: u + (orgIn ? (uses.length ? ' and' : '') + ' for the incoming organisation' : '') + '.' });
    }
    if (_w.designBy !== 'others' && !dOwn) list.push({ k: 'design', title: 'Designer \u2014 Design certificate', name: _sigTrim(_w.designerName), saved: true });
    if (_w.installBy !== 'others' && !iOwn) list.push({ k: 'install', title: 'Installer \u2014 Installation certificate', name: _sigTrim(_w.installerName), saved: true });
    if (!cOwn) list.push({ k: 'comm', title: 'Commissioning engineer \u2014 Commissioning certificate', name: _sigTrim(_w.commEngName), saved: true });
    list.push({ k: 'accept', title: 'Client \u2014 Acceptance certificate', name: _sigTrim(_w.acceptName), role: _sigTrim(_w.acceptPosition), saved: false, needName: true, uses: 'Signed by the client or their representative.' });
  } else {
    list.push({ k: 'eng', title: 'Engineer', name: eName, saved: true, uses: (_isExtVer() ? 'Signs the certificate' : 'Signs the declaration') + (orgIn ? ' and signs for the incoming organisation' : '') + '.' });
    if (!_isExtVer() && _sigTrim(_w.tenantName)) list.push({ k: 'tenant', title: _isComm() ? 'Responsible person \u2014 acknowledgment' : 'Tenant / occupier \u2014 acknowledgment', name: _sigTrim(_w.tenantName), saved: false });
  }
  if (orgIn) list.push({ k: 'outOrg', title: 'Outgoing organisation', name: _sigTrim(_w.prevOrgName), saved: false, uses: 'Signs for the organisation that is handing the system over.' });
  return list;
}

// The starting choice for a box: the saved signature when it is the same person, otherwise the pad
function _sigDefault(sl, ctx) {
  var use = !!(sl.saved && ctx.pic && (!ctx.owner || _sigSame(sl.name, ctx.owner)));
  var d = { m: use ? 'saved' : 'pad', auto: 1 };
  if (sl.k !== 'eng') d.i = use ? ctx.pic : '';
  return d;
}

// Makes sure every box has a choice (the starting one if nothing was chosen) and that the engineer's picture follows it. final: the certificate is
// being issued, so a box it does not have is dropped, and the engineer's picture goes when nobody signs as the engineer.
function _sigEnsure(final) {
  if (!_w.sigs || typeof _w.sigs !== 'object') _w.sigs = {};
  var ctx = _sigContext(), list = _sigList(), keep = {};
  list.forEach(function(sl) {
    keep[sl.k] = true;
    var cur = _w.sigs[sl.k], d = null;
    if (!cur || typeof cur !== 'object') d = _sigDefault(sl, ctx);
    else if (cur.m === 'saved' && !ctx.pic) d = _sigDefault(sl, ctx);   // nothing saved to use any more
    else if (cur.auto) { d = _sigDefault(sl, ctx); if (d.m === cur.m) d = null; }
    if (d) { _w.sigs[sl.k] = d; if (sl.k === 'eng' && d.m !== 'saved') _w.enggSigData = ''; }   // what the wizard started with is the saved picture, not one signed here
    var s = _w.sigs[sl.k];
    if (s.m === 'saved' && sl.k !== 'eng') s.i = ctx.pic || '';
  });
  if (final) {
    Object.keys(_w.sigs).forEach(function(k) { if (!keep[k]) delete _w.sigs[k]; });
    if (!keep.eng) _w.enggSigData = '';
  }
  _sigSyncEng();
  _w.sigV = 1;
}
function _sigSyncEng() {
  var e = _w.sigs && _w.sigs.eng; if (!e) return;
  if (e.m === 'saved') _w.enggSigData = _sigContext().pic || '';
  else if (e.m === 'blank') _w.enggSigData = '';
}
function _sigSigned(sl) { var s = _w.sigs[sl.k]; return sl.k === 'eng' ? !!_w.enggSigData : !!(s && s.i); }
// Something about the signatures changed: keep it as a draft and show it on the preview
function _sigTouched() {
  _fireDirty = true;
  try { localStorage.setItem('fire_autosave', JSON.stringify(_w)); } catch(e) {}
  _schedulePreview();
}

function _sigChip(k, m, label, cur) {
  // a little bigger than the usual chip, so a finger can hit the right one on a phone
  return '<button class="chip' + (cur === m ? ' on' : '') + '" style="padding:8px 14px;font-size:13px" onclick="fireSigMode(\'' + k + '\',\'' + m + '\')">' + label + '</button>';
}
function _sigStatusHtml(sl) {
  return _sigSigned(sl)
    ? '<span style="color:#15803d"><i class="fa-solid fa-circle-check"></i> Signed on screen</span>'
    : '<span style="color:var(--muted)">Not signed yet. If you leave it empty, the certificate prints a line to sign by hand.</span>';
}
// The line under a pad and the "Sign here" hint follow whether something is signed
function _sigPaint(sl) {
  var st = document.getElementById('sig-st-' + sl.k); if (st) st.innerHTML = _sigStatusHtml(sl);
  var hint = document.getElementById('sig-hint-' + sl.k); if (hint) hint.style.display = _sigSigned(sl) ? 'none' : '';
}
function _sigAreaHtml(sl) {
  var s = _w.sigs[sl.k], ctx = _sigContext();
  if (s.m === 'saved') {
    var pic = sl.k === 'eng' ? _w.enggSigData : s.i;
    var other = !!ctx.owner && !_sigSame(sl.name, ctx.owner);
    return '<div style="border:1px solid var(--border);border-radius:6px;background:#fff;padding:6px 10px;display:inline-block;max-width:100%"><img id="sig-img-' + sl.k + '" src="' + esc(pic) + '" alt="Saved signature" style="max-height:64px;max-width:240px;display:block"></div>'
      + '<div style="font-size:11.5px;color:var(--muted);margin-top:5px;line-height:1.5">' + (ctx.rec ? 'The signature this certificate was issued with' : 'The saved signature') + (ctx.owner ? ' of <strong>' + esc(ctx.owner) + '</strong>' : '') + '.' + (ctx.rec ? '' : ' It is kept in Settings \u2192 Fire Alarm.') + '</div>'
      + (other ? '<div style="font-size:11.5px;color:#9a3412;margin-top:4px;line-height:1.5">This saved signature is ' + esc(ctx.owner) + '\'s and this box is for ' + esc(sl.name || 'someone else') + '. Use it only if they are the same person.</div>' : '');
  }
  if (s.m === 'blank') {
    return '<div style="font-size:12px;color:var(--muted);line-height:1.5">Left blank. The certificate prints a line ' + (sl.name ? 'for <strong>' + esc(sl.name) + '</strong> ' : '') + 'to sign by hand.</div>';
  }
  // the pad: the same markup every time (what was signed is put back by _sigMountOne), so drawing the section again never wipes a pad
  return '<div style="position:relative;max-width:520px"><canvas id="sig-cv-' + sl.k + '" width="900" height="360" aria-label="Signature pad. Sign here with a finger, a pen or the mouse." style="display:block;width:100%;height:auto;border:1.5px dashed var(--border);border-radius:8px;background:#fff;touch-action:none;cursor:crosshair"></canvas>'
    + '<div id="sig-hint-' + sl.k + '" style="position:absolute;left:0;right:0;bottom:28%;text-align:center;color:#b6bcc8;font-size:13px;letter-spacing:.04em;pointer-events:none">Sign here</div></div>'
    + '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:6px"><button class="btn-sm" onclick="fireSigUndo(\'' + sl.k + '\')"><i class="fa-solid fa-rotate-left"></i> Undo</button><button class="btn-sm" onclick="fireSigClear(\'' + sl.k + '\')"><i class="fa-solid fa-eraser"></i> Clear</button><span id="sig-st-' + sl.k + '" style="font-size:12px;line-height:1.4"></span></div>';
}
function _sigBodyHtml(sl) {
  var s = _w.sigs[sl.k], ctx = _sigContext();
  var h = '<div class="chip-row" style="margin:8px 0">';
  if (sl.saved && ctx.pic) h += _sigChip(sl.k, 'saved', 'Use saved signature', s.m);
  h += _sigChip(sl.k, 'pad', 'Sign on screen', s.m) + _sigChip(sl.k, 'blank', 'Leave blank', s.m) + '</div>';
  if (sl.saved && !ctx.pic) h += '<div style="font-size:11.5px;color:var(--muted);margin:-2px 0 8px;line-height:1.5">There is no saved signature yet. You can add one in Settings \u2192 Fire Alarm.</div>';
  return h + '<div id="sig-area-' + sl.k + '">' + _sigAreaHtml(sl) + '</div>';
}
function _sigHeadHtml(sl) {
  var ctx = _sigContext();
  var h = '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap"><div style="min-width:0;flex:1"><div style="font-size:13px;font-weight:700">' + esc(sl.title) + '</div>';
  var who = (sl.k === 'eng' ? [sl.name, _w.engineerQual] : [sl.name, sl.role]).map(_sigTrim).filter(Boolean).join(' \u00b7 ');
  if (who) h += '<div style="font-size:12.5px;color:var(--text);margin-top:2px">' + esc(who) + '</div>';
  else if (sl.needName) h += '<div style="font-size:12px;color:#9a3412;margin-top:2px">Name not entered yet. <a href="#" onclick="fireJumpStep(10);return false" style="color:var(--accent)">Add it on the Outcome step</a></div>';
  if (sl.uses) h += '<div style="font-size:11.5px;color:var(--muted);margin-top:2px">' + esc(sl.uses) + '</div>';
  if (sl.k === 'eng' && _sigGone && ctx.owner && !_sigSame(_w.engineerName, ctx.owner)) h += '<div id="sig-eng-note" style="font-size:11.5px;color:#9a3412;margin-top:4px;line-height:1.5">The post and registration number were cleared because they belong to ' + esc(ctx.owner) + '. Fill them in for ' + esc(_w.engineerName || 'this engineer') + ' if they apply.</div>';
  h += '</div>';
  if (sl.k === 'eng') h += '<button class="btn-sm" onclick="fireSigToggleEng()">' + (_sigEngOpen ? 'Hide' : 'Change engineer') + '</button>';
  return h + '</div>';
}
function _sigEngPanel() {
  var h = '<div id="sig-eng-panel" style="margin:8px 0 2px;padding:9px 10px;border:1px solid var(--border);border-radius:6px;background:var(--surface)">';
  h += '<div class="wiz-field" style="margin-bottom:6px"><label>Engineer name</label><input id="sig-eng-name" value="' + esc(_w.engineerName || '') + '" oninput="fireSigEngInput(\'engineerName\',this.value)" onchange="fireSigEngCommit(\'engineerName\')" placeholder="Full name"></div>';
  h += '<div class="wiz-field" style="margin-bottom:6px"><label>Post <span class="lbl-opt">(optional)</span></label><input id="sig-eng-qual" value="' + esc(_w.engineerQual || '') + '" oninput="fireSigEngInput(\'engineerQual\',this.value)" onchange="fireSigEngCommit(\'engineerQual\')" placeholder="e.g. Fire Alarm Engineer"></div>';
  h += '<div class="wiz-field" style="margin-bottom:0"><label>Reg. / Ref. No. <span class="lbl-opt">(optional)</span></label><input id="sig-eng-reg" value="' + esc(_w.engineerRegNo || '') + '" oninput="fireSigEngInput(\'engineerRegNo\',this.value)" onchange="fireSigEngCommit(\'engineerRegNo\')" style="max-width:220px"></div>';
  return h + '</div>';
}
function _sigCardHtml(sl) {
  return '<div id="sig-card-' + sl.k + '" style="border:1px solid var(--border);border-radius:8px;padding:11px 12px;margin-bottom:10px;background:var(--surface2)">'
    + '<div id="sig-head-' + sl.k + '">' + _sigHeadHtml(sl) + '</div>'
    + (sl.k === 'eng' && _sigEngOpen ? _sigEngPanel() : '')
    + '<div id="sig-body-' + sl.k + '">' + _sigBodyHtml(sl) + '</div></div>';
}
function _sigSection() {
  _sigEnsure();
  var h = '<div id="sig-section" style="background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:14px 16px;margin-bottom:16px">';
  h += '<div style="font-size:12px;font-weight:700;letter-spacing:.06em;color:var(--muted);margin-bottom:6px">SIGNATURES</div>';
  h += '<p style="font-size:12px;color:var(--muted);margin:0 0 10px;line-height:1.5">Sign here on the screen with a finger, a pen or the mouse. Anything you leave blank prints as a line to sign by hand.</p>';
  h += '<div id="sig-cards">';
  _sigList().forEach(function(sl) { h += _sigCardHtml(sl); });
  return h + '</div></div>';
}

// Puts a pad in a box that is set to "Sign on screen" and draws back what was signed earlier
function _sigMountOne(sl) {
  var s = _w.sigs && _w.sigs[sl.k];
  _sigCache[sl.k] = _sigBodyHtml(sl);
  if (!s || s.m !== 'pad') return;
  var cv = document.getElementById('sig-cv-' + sl.k); if (!cv) return;
  var pad = createPad(cv, { onChange: function(pic) { _sigOnDraw(sl.k, pic); } });
  _sigPads[sl.k] = pad;
  var pic = sl.k === 'eng' ? _w.enggSigData : s.i;
  if (pic) pad.load(pic);
  _sigPaint(sl);
}
// After the step is drawn
function _sigMount() {
  Object.keys(_sigPads).forEach(function(k) { try { _sigPads[k].destroy(); } catch(e) {} });
  _sigPads = {}; _sigCache = {};
  _sigList().forEach(_sigMountOne);
}
// Brings the section up to date after a choice or a name changed. Only what changed is drawn again.
function _sigUpdate() {
  var cont = document.getElementById('sig-cards'); if (!cont) return;
  _sigEnsure();
  var list = _sigList(), want = {};
  list.forEach(function(sl) { want[sl.k] = true; });
  Array.prototype.slice.call(cont.children).forEach(function(c) {   // a box this certificate no longer has
    var k = c.id.replace('sig-card-', '');
    if (want[k]) return;
    if (_sigPads[k]) { try { _sigPads[k].destroy(); } catch(e) {} delete _sigPads[k]; }
    delete _sigCache[k]; cont.removeChild(c);
  });
  list.forEach(function(sl, idx) {
    var card = document.getElementById('sig-card-' + sl.k);
    if (!card) {   // a new box
      var w = document.createElement('div'); w.innerHTML = _sigCardHtml(sl); card = w.firstChild;
      cont.insertBefore(card, cont.children[idx] || null);
      _sigMountOne(sl);
      return;
    }
    if (cont.children[idx] !== card) cont.insertBefore(card, cont.children[idx] || null);
    document.getElementById('sig-head-' + sl.k).innerHTML = _sigHeadHtml(sl);
    if (sl.k === 'eng') {   // the engineer panel is opened and closed here but never redrawn while it is open: the box being typed in keeps the cursor
      var pn = document.getElementById('sig-eng-panel');
      if (_sigEngOpen && !pn) document.getElementById('sig-head-eng').insertAdjacentHTML('afterend', _sigEngPanel());
      else if (!_sigEngOpen && pn) pn.parentNode.removeChild(pn);
    }
    var body = _sigBodyHtml(sl);
    if (body !== _sigCache[sl.k]) {
      if (_sigPads[sl.k]) { try { _sigPads[sl.k].destroy(); } catch(e) {} delete _sigPads[sl.k]; }
      document.getElementById('sig-body-' + sl.k).innerHTML = body;
      _sigMountOne(sl);
    }
  });
}
// A stroke ended (or Undo / Clear): keep the picture, update the line under the pad, and refresh the preview. Nothing is redrawn.
function _sigOnDraw(k, pic) {
  _sigEnsure();
  var s = _w.sigs[k]; if (!s) return;
  s.m = 'pad'; s.auto = 0; s.t = pic ? new Date().toISOString() : '';
  if (k === 'eng') _w.enggSigData = pic || ''; else s.i = pic || '';
  var sl = _sigList().filter(function(x) { return x.k === k; })[0];
  if (sl) _sigPaint(sl);
  _sigTouched();
}
export function fireSigMode(k, m) {
  _sigEnsure();
  var s = _w.sigs[k]; if (!s) return;
  var ctx = _sigContext();
  s.auto = 0; s.m = m; s.t = '';
  if (m === 'saved') { if (k === 'eng') _w.enggSigData = ctx.pic || ''; else s.i = ctx.pic || ''; }
  else if (m === 'blank') { if (k === 'eng') _w.enggSigData = ''; else s.i = ''; }
  else if (m === 'pad') { if (k === 'eng') { if (_w.enggSigData === ctx.pic) _w.enggSigData = ''; } else if (s.i === ctx.pic) s.i = ''; }   // the saved picture is not drawn onto the pad
  _sigUpdate();
  _sigTouched();
}
// A name typed higher up on the same step (the tenant's) added or removed a box
export function fireSigRefresh() { if (_w.step === 11) { _sigUpdate(); _sigTouched(); } }
export function fireSigUndo(k) { var p = _sigPads[k]; if (p) p.undo(); }
export function fireSigClear(k) { var p = _sigPads[k]; if (p) p.clear(); }
export function fireSigToggleEng() { _sigEngOpen = !_sigEngOpen; _sigUpdate(); }
export function fireSigEngInput(field, val) { _w[field] = val; _sigTouched(); }
// The engineer's name, post or number was changed and the box was left. The saved signature is only offered to the same person, and the post and
// registration number that belong to the saved engineer do not stay on someone else's name (they come back if the name goes back).
export function fireSigEngCommit(field) {
  var ctx = _sigContext();
  if (field === 'engineerName') {
    var same = !ctx.owner || _sigSame(_w.engineerName, ctx.owner);
    var sq = getSetting('fa_engineer_qual', ''), sr = getSetting('fa_engineer_reg_no', '');
    if (!same) {
      var gone = _sigGone || { q: '', r: '' };
      if (sq && _w.engineerQual === sq) { gone.q = sq; _w.engineerQual = ''; }
      if (sr && _w.engineerRegNo === sr) { gone.r = sr; _w.engineerRegNo = ''; }
      _sigGone = (gone.q || gone.r) ? gone : null;
    } else if (_sigGone) {
      if (!_w.engineerQual && _sigGone.q) _w.engineerQual = _sigGone.q;
      if (!_w.engineerRegNo && _sigGone.r) _w.engineerRegNo = _sigGone.r;
      _sigGone = null;
    }
    var q = document.getElementById('sig-eng-qual'), r = document.getElementById('sig-eng-reg');
    if (q) q.value = _w.engineerQual || '';
    if (r) r.value = _w.engineerRegNo || '';
    var sum = document.getElementById('fire-sum-eng'); if (sum) sum.textContent = _w.engineerName || '\u2014';
  }
  _sigUpdate();
  _sigTouched();
}

export function fireLoadSig(evt) {
  var f = evt.target.files[0]; if (!f) return;
  var reader = new FileReader();
  reader.onload = function(e) { _w.enggSigData = e.target.result; fireRenderStep(); _schedulePreview(); };
  reader.readAsDataURL(f);
}
export function fireJumpStep(i) {
  if (i >= 0 && i < STEPS.length) { _w.step = i; fireRenderStep(); }
}

export function fireSetScheduleItem(id, val) {
  if (!_w.scheduleItems) _w.scheduleItems = {};
  _w.scheduleItems[id] = (_w.scheduleItems[id] === val) ? '' : val;
  var newVal = _w.scheduleItems[id];
  if (newVal && !_isV2()) {
    var annexKey = _SCHED_ANNEX_MAP[id];
    if (annexKey) {
      var existing = (_w.annexGChecks || {})[annexKey] || '';
      if (!existing) { if (!_w.annexGChecks) _w.annexGChecks = {}; _w.annexGChecks[annexKey] = newVal; }
      else if (existing !== newVal) { _fireShowSyncPopup('annexG', annexKey, existing, newVal); return; }
    }
  }
  fireRenderStep();
}

function _fireShowSyncPopup(conflictStore, conflictKey, oldVal, newVal) {
  var storeLabel = conflictStore === 'schedule' ? 'Schedule' : 'Annex G';
  var valColor = { PASS:'#16a34a', FAIL:'#dc2626', 'N/A':'#6b7280' };
  var pill = function(v){ return '<span style="display:inline-block;padding:2px 8px;border-radius:20px;font-size:11px;font-weight:700;letter-spacing:.04em;color:#fff;background:' + (valColor[v]||'#6b7280') + '">' + v + '</span>'; };
  var html = '<div id="fire-sync-popup" style="position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px">'
    + '<div style="background:var(--surface);border-radius:16px;padding:24px;max-width:360px;width:100%;box-shadow:0 20px 60px rgba(0,0,0,.35)">'
    + '<div style="display:flex;align-items:center;gap:10px;margin-bottom:14px">'
    + '<div style="width:36px;height:36px;border-radius:50%;background:#fff3cd;display:flex;align-items:center;justify-content:center;flex-shrink:0"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#b45309" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></div>'
    + '<p style="font-weight:700;font-size:15px;margin:0;line-height:1.3">Same item in two places</p>'
    + '</div>'
    + '<p style="font-size:13px;margin:0 0 20px;line-height:1.6;color:var(--fg)">You set this to ' + pill(newVal) + ' here, but ' + storeLabel + ' shows ' + pill(oldVal) + '.<br>Update ' + storeLabel + ' to match?</p>'
    + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">'
    + '<button onclick="fireSyncDecline()" style="padding:10px 0;border-radius:10px;border:1.5px solid var(--border);background:transparent;font-size:13px;font-weight:600;cursor:pointer;color:var(--fg)">Keep separate</button>'
    + '<button onclick="fireSyncAccept(\'' + conflictStore + '\',\'' + conflictKey + '\',\'' + newVal + '\')" style="padding:10px 0;border-radius:10px;border:none;background:#1d4ed8;color:#fff;font-size:13px;font-weight:600;cursor:pointer">Update ' + storeLabel + '</button>'
    + '</div>'
    + '</div></div>';
  document.body.insertAdjacentHTML('beforeend', html);
}
export function fireSyncDecline() {
  var el = document.getElementById('fire-sync-popup'); if (el) el.remove();
  fireRenderStep();
}
export function fireSyncAccept(store, key, val) {
  var el = document.getElementById('fire-sync-popup'); if (el) el.remove();
  if (store === 'schedule') { if (!_w.scheduleItems) _w.scheduleItems = {}; _w.scheduleItems[key] = val; }
  else { if (!_w.annexGChecks) _w.annexGChecks = {}; _w.annexGChecks[key] = val; }
  fireRenderStep();
}

export async function fireRewriteLimitations() {
  var text = (_w.inspLimitations || '').trim();
  if (!text) { toast('Type something in the Limitations field first'); return; }
  var btn = document.getElementById('fire-lim-ai-btn');
  if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Rewriting…'; }
  // The rewrite is done by the secure server function, so the Gemini key is no longer in the browser
  var r = await aiRewrite(text);
  if (btn) { btn.disabled = false; btn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l2.4 7.4H22l-6.2 4.5 2.4 7.4L12 17l-6.2 4.3 2.4-7.4L2 9.4h7.6z"/></svg> AI Rewrite'; }
  if (!r.ok) { toast(r.off ? 'AI Rewrite is off until an admin confirms the Gemini key is on a paid plan (Settings, Integrations)' : (r.error || 'AI rewrite failed. Please try again.'), 'warn', 7000); return; }
  _w.inspLimitations = r.text;
  fireRenderStep();
  toast('Limitations rewritten by AI');
}

// Acceptance date: servicing is counted from it, so the first service falls due 6 months later
export function fireSetAcceptDate(val) {
  _w.acceptDate = val;
  var next = _addMonths(val, 6);
  if (next) { _w.nextInspDate = next; _w.nextInspInterval = '6 months'; }
  var el = document.getElementById('fire-accept-next'); if (el) el.innerHTML = _acceptNextText();
  _fireDirty = true; _schedulePreview();
}
export function fireSetHandDoc(key, val) {
  if (!_w.handDocs) _w.handDocs = {};
  _w.handDocs[key] = (_w.handDocs[key] === val) ? '' : val;
  _fireDirty = true;
  fireRenderStep();
}

export function fireSetSchedNote(val) {
  if (!_w.scheduleNotes) _w.scheduleNotes = {};
  _w.scheduleNotes['_general'] = val;
  _schedulePreview();
}

export function fireDetCalc() {
  if ((_w.detectors||[]).length) return; // list takes priority
  var t = parseInt(_w.detTotal)||0;
  var p = parseInt(_w.detPass)||0;
  var f = parseInt(_w.detFail)||0;
  var changed = false;
  if (t && p && !f)      { _w.detFail = String(Math.max(0,t-p)); changed = true; }
  else if (t && !p && f) { _w.detPass = String(Math.max(0,t-f)); changed = true; }
  if (t && !_w.detTested){ _w.detTested = String(t); changed = true; }
  if (changed) { _fireDirty = true; fireRenderStep(); }
}

export function fireAddDetector() {
  if (!_w.detectors) _w.detectors = [];
  // Devices are usually added in runs of the same kind, so the new one starts with the last one's type and zone
  var _last = _w.detectors[_w.detectors.length - 1];
  var _nd = { location:'', type:(_last && _last.type) || 'Smoke (optical)', model:'', serialNo:'', zone:(_last && _last.zone) || '', result:'', batReplaced:'', batExpiry:'' };
  if (_batV()) _nd.batType = (_last && _last.batType) || '';   // the same kind of device usually has the same kind of battery
  _w.detectors.push(_nd);
  fireRenderStep();
}
export function fireRemoveDet(i) {
  if (_w.detectors) _w.detectors.splice(i, 1);
  fireRenderStep();
}
export function fireDetSet(i, key, val) {
  if (_w.detectors && _w.detectors[i]) _w.detectors[i][key] = val;
  if ((key === 'type' || key === 'location') && _w.detectors && _w.detectors[i]) {   // the heat detector warning follows what is typed
    var _hw = document.getElementById('fire-heat-' + i); if (_hw) _hw.innerHTML = _heatWarnHtml(_w.detectors[i]);
  }
  _schedulePreview();
}
export function fireDetPick(i, key, val) {
  if (_w.detectors && _w.detectors[i]) _w.detectors[i][key] = val;
  fireRenderStep();
}
// FA.1 / FA.2, every template: the Battery replaced? answer of device i; pressing the lit one again clears it
export function fireDetToggle(i, field, v) {
  var d = _w.detectors && _w.detectors[i];
  if (!d || field !== 'batReplaced' || ['N/A','Yes','No'].indexOf(v) < 0) return;
  d.batReplaced = (d.batReplaced === v) ? '' : v;
  fireRenderStep();
}
// One of the quick battery types (BAT_TYPES[k]) for device i; pressing the chosen one again clears it
export function fireDetBatPick(i, k) {
  var d = _w.detectors && _w.detectors[i], v = BAT_TYPES[k];
  if (!d || v === undefined) return;
  d.batType = (d.batType === v) ? '' : v;
  fireRenderStep();
}
export function fireSetFaCheck(id, val) {
  if (!_w.annexFa2Checks) _w.annexFa2Checks = {};
  _w.annexFa2Checks[id] = (_w.annexFa2Checks[id] === val) ? '' : val;
  fireRenderStep();
}

export function fireAddDefect() {
  if (!_w.defects) _w.defects = [];
  _w.defects.push({ description:'', recommendation:'', severity:'C3', targetDate:'', urgency:'', responsibleParty:'' });
  fireRenderStep();
}
export function fireRemoveDefect(i) {
  if (_w.defects) _w.defects.splice(i, 1);
  fireRenderStep();
}
export function fireDefectSet(i, key, val) {
  if (_w.defects && _w.defects[i]) _w.defects[i][key] = val;
  _schedulePreview();
}

export async function fireNext() {
  var s = _w.step;
  if (s === 0 && !_w.certType) { toast('Please select a certificate type','error'); return; }
  if (s === 1 && !_fireDatesOk()) { toast(_isExtVer() ? 'Please choose the date (the next inspection date can be left blank)' : _isV2() ? 'Please choose the test date and the first service date' : 'Please choose the test date and the next inspection date','error'); return; }
  if (s === 2) {
    if (!(_w.premAddr1||'').trim()) { toast('Address Line 1 is required','error'); return; }
    if (!(_w.premPostcode||'').trim()) { toast('Postcode is required','error'); return; }
    var _isCommType = _w.certType === 'FA.3' || _w.certType === 'FA.4' || _isExtVer();
    if (!_isCommType && _w.premisesType === 'HMO') {
      if (!await confirm2('HMOs may require a Grade A system under BS 5839-1 depending on size and local authority licence conditions — confirm the correct standard applies with the client before continuing with this domestic certificate type. Continue?')) return;
    }
  }
  if (s === 4 && _isV2() && !(_w.areasProtected||'').trim()) { toast('Say which areas the system protects','error'); return; }
  if (s === 4) { var _v3p = _v3SystemProblem(); if (_v3p) { toast(_v3p, 'error'); return; } }
  if (s === 5 && _isExtVer()) { var _evp = _extScopeProblem(); if (_evp) { toast(_evp, 'error'); return; } }
  if (s === 3) {
    if (!(_w.clientAddr1||'').trim()) { toast('Client address line 1 is required','error'); return; }
    if (!(_w.clientPostcode||'').trim()) { toast('Client postcode is required','error'); return; }
  }
  if (s === 6 && _isV3() && _w.certType === 'FA.3' && (_w.detectors||[]).some(heatInSleepingRoom)) {
    if (!await confirm2('A heat detector is listed in a room where people sleep. BS 5839-1:2025 no longer permits this on a new system. Continue? If it has to stay, record it under Variations on the System step.')) return;
  }
  if (s === 6 && _isV3() && _w.certType === 'FA.5' && (_w.detectors||[]).some(function(d){ return /^(Added|Replaced|Moved)$/.test(d.action||'') && heatInSleepingRoom(d); })) {
    if (!await confirm2('A heat detector that the work adds, replaces or moves is listed in a room where people sleep. BS 5839-1:2025 no longer permits this on new work. Continue? If it has to stay, record it under Variations on the System step.')) return;
  }
  if (s === 6 && (_w.detectors||[]).some(function(d){ return !(d.location||'').trim(); })) {
    if (!await confirm2('Some devices have no location recorded — location helps identify where each device is fitted. Continue without locations?')) return;
  }
  if (s === 6 && (_w.detectors||[]).some(function(d){ return !d.result; })) {
    if (!await confirm2('Some devices have no test result selected (showing "— select —"). Continue without recording a result for them?')) return;
  }
  if (s === 7) {
    var _tdParts = (_w.testDate||'').trim().split('/');
    if (_tdParts.length !== 3 || isNaN(new Date(+_tdParts[2], +_tdParts[1]-1, +_tdParts[0]).getTime())) {
      toast('Test date is not valid — please enter DD/MM/YYYY', 'error'); return;
    }
    var _tdDate = new Date(+_tdParts[2], +_tdParts[1]-1, +_tdParts[0]); _tdDate.setHours(0,0,0,0);
    var _tdNow = new Date(); _tdNow.setHours(0,0,0,0);
    var _tdDiff = Math.round((_tdDate - _tdNow) / 86400000);
    if (_tdDiff > 0) {
      if (!await confirm2('Test date ' + (_w.testDate||'') + ' is in the future — is that correct?')) return;
    } else if (_tdDiff < -7) {
      if (!await confirm2('Test date ' + (_w.testDate||'') + ' is more than 7 days ago — is that correct?')) return;
    }
    var _isCommNow = _w.certType === 'FA.3' || _w.certType === 'FA.4';
    var _tkeys = _isCommNow ? ['tMains','tBatResult','tSounder','tVisual'] : ['tFunctional','tInterlinked','tBattery'];
    if (_isExtVer()) {
      // FA.5 and FA.6 record their answers in the checklist
      var _evAnswered = _extVerDefs().some(function(sec) { return sec[1].some(function(it) { return (_w.scheduleItems||{})[it[0]]; }); });
      if (!_evAnswered && !await confirm2('No checks have been recorded. Continue without any?')) return;
    } else if (_tkeys.every(function(k){ return !_w[k]; })) {
      if (!await confirm2('No test results have been recorded. Continue without any test results?')) return;
    }
  }
  if (s === 7 && _isV2() && _w.tSounder === 'PASS') {
    var _hasSndr = (_w.detectors||[]).some(function(d){ return d.type === 'Sounder / base'; }) || parseInt(_w.sysSounders||'0', 10) > 0;
    if (!_hasSndr && !await confirm2('The sounder test is marked Pass, but no sounders are listed under Devices and no sounder count has been entered. Continue anyway?')) return;
  }
  if (s === 7) {
    // Auto-populate defects from any FAIL results (only if list is currently empty)
    if (!(_w.defects||[]).length) {
      var _autoD = [];
      var _failTestLbls = {tFunctional:'Functional test',tInterlinked:'Interlinked test (alarm interconnection)',tBattery:'Battery backup / standby test',tCO:'CO alarm test',tMains:'Mains supply test',tBatResult:'Battery standby test',tSounder:'Sounder / beacon test',tVisual:'Visual indicators test',tZoneIso:'Zone isolation test',tFaultSim:'Fault simulation test',tKeySwitch:'Engineer key switch test'};
      var _isCommNow3 = _w.certType==='FA.3'||_w.certType==='FA.4'||_isExtVer();
      var _autoSev = _isCommNow3 ? 'C2' : 'C3';
      (_w.detectors||[]).forEach(function(d){ if(d.result==='FAIL'){ _autoD.push({description:(d.type||'Device')+' at '+(d.location||'unknown location')+' — failed test',severity:_autoSev,recommendation:'Inspect, repair or replace the device and re-test to confirm rectification.',targetDate:''}); } });
      if (!_isExtVer()) Object.keys(_failTestLbls).forEach(function(k){ if(_w[k]==='FAIL'){ _autoD.push({description:_failTestLbls[k]+' — failed',severity:_autoSev,recommendation:'Investigate cause of failure, rectify fault and re-test.',targetDate:''}); } });
      if (_isExtVer()) _extVerFails().forEach(function(it){ _autoD.push({description:it[1]+' — failed',severity:_autoSev,recommendation:'Find the cause, put it right and check it again.',targetDate:''}); });
      if (_autoD.length) { _w.defects = _autoD; if (!_w.defectsOverall||_w.defectsOverall==='No defects found'||_w.defectsOverall==='No deviations identified') { _w.defectsOverall = 'Defects requiring attention'; } }
    }
  }
  // Carry-forward lookup for FA.4 when leaving Premises
  if (s === 2 && _w.certType === 'FA.4' && (_w.premAddr1||'').trim() && !_w._prevCertLoaded) {
    _w._prevCertLoaded = true;
    try {
      var _pc = await _findSameProperty(_w, { certType: 'FA.4' });
      if (_pc) {
        var _pd = _pc.data || {};
        var _pDefs = (_pd.defects||[]).filter(function(d){ return (d.description||'').trim(); });
        if (_pDefs.length) {
          _w._prevCertRef = _pc.ref_number || _pd.baseRef || '';
          _w._prevCertDate = _pc.test_date || _pd.testDate || '';
          _w.carriedDefects = _pDefs.map(function(d){ return { description:d.description, severity:d.severity||'C3', recommendation:d.recommendation||'', targetDate:d.targetDate||'', resolution:'' }; });
        }
      }
    } catch(e) {}
  }
  // Live check when leaving Premises: show previous cert info, days remaining, and offer auto-fill
  if (s === 2 && (_w.premAddr1||'').trim() && !_w._prevAddrChecked) {
    _w._prevAddrChecked = true;
    try {
      var _pl = await _findSameProperty(_w);
      if (_pl) {
        var _pld = _pl.data || {};
        var _plNi = _pld.nextInspDate || ''; var _plDaysMsg = '';
        if (_plNi) {
          var _plP = _plNi.split('/');
          if (_plP.length === 3) {
            var _plD = new Date(+_plP[2], +_plP[1]-1, +_plP[0]); _plD.setHours(0,0,0,0);
            var _plNow = new Date(); _plNow.setHours(0,0,0,0);
            var _plDl = Math.round((_plD - _plNow) / 86400000);
            _plDaysMsg = _plDl > 0
              ? '\n\nNext inspection due: ' + _plNi + ' — still valid, ' + _plDl + ' days remaining.'
              : '\n\nNext inspection was due: ' + _plNi + ' — OVERDUE by ' + Math.abs(_plDl) + ' days.';
          }
        }
        var _plMsg = 'A fire certificate was already issued for this address:\n\n' +
          'Ref: ' + (_pl.ref_number||'') + '\n' +
          'Type: ' + (_pl.cert_type||_pld.certType||'') + '\n' +
          'Date: ' + (_pl.test_date||'') + '\n' +
          'Outcome: ' + (_pl.outcome||'') +
          _plDaysMsg + '\n\nContinue issuing a new certificate?';
        if (!await confirm2('Existing Certificate Found', _plMsg)) { return; }
        // Auto-fill system details from previous cert (only blank fields)
        if (!_w._sysPrefilled) {
          _w._sysPrefilled = true;
          var _sfList = ['sysGrade','sysCategory','sysMfr','sysModel','sysInterlinkMethod','sysPowerSupply',
            'sysDomPanelMake','sysDomPanelModel','sysDomZones','sysPanelMake','sysPanelModel','sysZones',
            'sysLoops','sysCommType','sysAge','cableType','alarmSignalType','panelAccessLevel',
            'sysCommissionDate','sysDrawingRef','monitoringContractRef','areasProtected','sysAcceptDate'];
          var _sfFilled = [];
          _sfList.forEach(function(f){ if (!(_w[f]||'').toString().trim() && (_pld[f]||'').toString().trim()) { _w[f] = _pld[f]; _sfFilled.push(f); } });
          if (_w.certType === 'FA.4' && !(_w.sysAcceptDate||'').trim() && (_pld.acceptDate||'').trim()) { _w.sysAcceptDate = _pld.acceptDate; _sfFilled.push('sysAcceptDate'); }
          if (_sfFilled.length) { _w._sysPrefillNote = 'System details pre-filled from last visit — ' + (_pl.ref_number||'previous cert') + ' on ' + (_pl.test_date||'') + '. Tap any field to change.'; }
        }
      }
    } catch(e) {}
  }
  if (s === 9 && (_w.defects||[]).some(function(d){ return !(d.description||'').trim(); })) {
    toast('Some defect rows have no description — please fill them in or remove the blank rows', 'error'); return;
  }
  if (s === 10 && !_w.outcome) { toast('Please select an outcome','error'); return; }
  if (s === 10) {
    if (_satNeedsReason() && (_w.outcome||'').toUpperCase() === 'SATISFACTORY' && (!_w.satJustification || _w.satJustification.trim().length < 20)) {
      toast('Enter a justification (minimum 20 characters) to give a Satisfactory outcome', 'error'); return;
    }
  }
  _w.step = s + 1;
  // Skip Interfaces step for domestic certs
  if (_w.step === 8 && !_isComm() && !_isExtVer()) _w.step = 9;
  if (_w.step >= STEPS.length) { fireSave(); return; }
  fireRenderStep();
}

export function fireIfaceSet(key, val) {
  if (!_w.interfaces) _w.interfaces = {};
  if (!key.endsWith('_notes') && _w.interfaces[key] === val) {
    _w.interfaces[key] = '';
  } else {
    _w.interfaces[key] = val;
  }
  _fireDirty = true;
  if (!key.endsWith('_notes')) fireRenderStep();
}

export function fireCarriedDefectSet(idx, val) {
  if (!_w.carriedDefects || !_w.carriedDefects[idx]) return;
  _w.carriedDefects[idx].resolution = (_w.carriedDefects[idx].resolution === val) ? '' : val;
  _fireDirty = true;
  fireRenderStep();
}

export function fireBack() {
  if (_w.step <= 0) { navigate('fire-history'); return; }
  _w.step -= 1;
  // Skip Interfaces step for domestic certs
  if (_w.step === 8 && !_isComm() && !_isExtVer()) _w.step = 7;
  fireRenderStep();
}

export function fireRestoreAutosave() {
  if (_w._savedDraft) {
    var d = _fireUpgradeOld(_w._savedDraft); Object.assign(_w, d); _w._savedDraft = null;
    // A draft saved on an older FA.3 template (before the four certificates) is left as it is
    if (!_w._editId && NEWEST_LAYOUT[_w.certType] && (_w.certType !== 'FA.3' || Number(_w.formV) >= 2)) _stampNewestLayout();
  }
  _fireDirty = false; fireRenderStep();
}
export function fireDiscardAutosave() {
  _w._savedDraft = null;
  try { localStorage.removeItem('fire_autosave'); } catch(e) {}
  fireRenderStep();
}

export async function fireSave() {
  var isEdit = !!_w._editId; var editId = _w._editId || null;
  if (!_fireDatesOk()) {
    toast('The test date or the next inspection date is missing or not a date — please choose them again', 'error');
    _w.step = 1; fireRenderStep(); return;
  }
  if (!(_w.engineerName||'').trim()) {
    toast('Engineer name is required — go back to the Engineer step', 'error');
    _w.step = 11; fireRenderStep(); return;
  }
  _sigEnsure(true);   // the choices on the last step are part of the certificate (and the picture printed follows them)
  if (_satNeedsReason() && (_w.outcome||'').toUpperCase() === 'SATISFACTORY') {
    if (!_w.satJustification || _w.satJustification.trim().length < 20) {
      toast('A justification (minimum 20 characters) is required to issue a Satisfactory certificate when failure results are recorded or interfaces were not tested — go back to the Outcome step', 'error');
      _w.step = 10; fireRenderStep(); return;
    }
  }
  if (_isV2() && !(_w.areasProtected||'').trim()) {   // the new layout prints it, so a certificate moved to it must have it too
    toast('Say which areas the system protects — go back to the System step', 'error');
    _w.step = 4; fireRenderStep(); return;
  }
  var _v3p2 = _v3SystemProblem();
  if (_v3p2) { toast(_v3p2 + ' — go back to the System step', 'error'); _w.step = 4; fireRenderStep(); return; }
  var _evp2 = _extScopeProblem();
  if (_evp2) { toast(_evp2 + ' — go back to the ' + (_w.certType === 'FA.5' ? 'work' : 'scope') + ' step', 'error'); _w.step = 5; fireRenderStep(); return; }
  // A certificate on the third template keeps the company details it is issued with. An edit keeps the ones it already has
  // (unless the engineer chose today's), and a certificate moved to the third template gets them now.
  if (_isV3() && (!isEdit || !_w.coSnap)) {
    _w.coSnap = Object.assign(coDetailsNow(), { at: new Date().toISOString() });
    if (!(_w.engineerRegNo || '').trim()) _w.engineerRegNo = getSetting('fa_engineer_reg_no', '');   // an older certificate never stored it
  }
  // Floor plans: a marker that is not in the device list stops the certificate, other mismatches are asked about, and the plan revisions are frozen
  if (_plansOn() && hasPlans(_w)) {
    try {
      var _pi = await planIssues(_w, 'fire');
      if (_pi.block) { toast(_pi.block + ' — go back to the Devices step', 'error'); _w.step = 6; fireRenderStep(); return; }
      if (_pi.warn.length && !await confirm2('The floor plans do not match the device list — ' + esc(_pi.warn.join('; ')) + '. Issue the certificate anyway?')) return;
      await freezePlans(_w);
    } catch (e) { toast((e && e.message) || 'The floor plans could not be checked. Connect once and try again.', 'error'); return; }
  }
  if (await mustKeepOnDevice()) {
    var _ofRec = Object.assign({}, _w, { savedAt: new Date().toISOString() });
    delete _ofRec._editId; delete _ofRec.step; delete _ofRec._moveToNew;
    if (!isEdit) { _ofRec.ref = ''; _ofRec.baseRef = ''; }   // numbered when it uploads
    var _ofAddr = [_w.premAddr1, _w.premAddr2, _w.premAddr3, _w.premPostcode].filter(Boolean).join(', ');
    var _ofRow = { ref_number: null, base_ref: null, cert_type: _ofRec.certType || null, premises_address: _ofAddr || null, test_date: _ofRec.testDate || null, outcome: _ofRec.outcome || null, updated_at: new Date().toISOString(), data: _ofRec };
    await idbEnqueue({ type: 'fire_upsert', form: _ofRow, supabaseId: isEdit ? _w._editId : null, userId: state.currentUser.id, ts: Date.now() });
    refreshSyncBadge();
    _fireDirty = false;
    try { localStorage.removeItem('fire_autosave'); } catch(e) {}
    toast(isEdit ? 'Saved offline — will sync when back online' : 'Saved offline — it gets its number when it uploads', 'success');
    navigate('fire-history');
    return;
  }
  if (!isEdit && (_w.premAddr1||'').trim()) {
    try {
      var _dupCutoff = new Date(Date.now() - 365*24*60*60*1000).toISOString();
      showOverlay('Checking…');   // also stops a second tap issuing the certificate twice
      // An extension or a verification is usually done soon after a service or a new installation, so only another one of the same kind counts,
      // and one of those is not a reason to question a service or an installation certificate either
      var _dr = await _findSameProperty(_w, _isExtVer() ? { since: _dupCutoff, certType: _w.certType } : { since: _dupCutoff, skipExtVer: true });
      hideOverlay();
      if (_dr) {
        var _drd = _dr.data || {};
        var _drNi = _drd.nextInspDate || ''; var _drDays = '';
        if (_drNi) { var _drP = _drNi.split('/'); if (_drP.length===3) { var _drD = new Date(+_drP[2],+_drP[1]-1,+_drP[0]); _drD.setHours(0,0,0,0); var _drNow = new Date(); _drNow.setHours(0,0,0,0); var _drl = Math.round((_drD-_drNow)/86400000); _drDays = _drl>0?' — still valid, '+_drl+' days remaining':' — overdue by '+Math.abs(_drl)+' days'; } }
        if (!await confirm2('A fire certificate for this address was issued in the last 12 months (' + esc(_dr.ref_number||'unknown') + ', ' + esc(_dr.test_date||'') + ', ' + esc(_dr.outcome||'') + (_drNi ? ', next due ' + esc(_drNi) + _drDays : '') + '). Issue another certificate anyway?')) return;
      }
    } catch(e) { hideOverlay(); }
  }
  if (!isEdit) {
    // The number shown while filling in was only a preview: the real one is chosen now
    showOverlay('Generating reference…');
    try {
      var _sa = [_w.premAddr1, _w.premAddr2, _w.premAddr3].filter(Boolean).join(', ');
      var _sr = await buildCertRefSeq(_sa, _w.premPostcode, 'fire');
      _w.ref = _sr.ref; _w.baseRef = _sr.baseRef;
    } catch(e) { toast(NO_NUMBER, 'error'); return; }
    finally { hideOverlay(); }
  }
  var rec = Object.assign({}, _w, { savedAt: new Date().toISOString() });
  delete rec._editId; delete rec.step; delete rec._moveToNew;
  if (isEdit) {
    rec.updatedBy = (state.currentUser && state.currentUser.id) ? state.currentUser.id : null;
    rec.updatedAt = new Date().toISOString();
  }
  var fullAddr = [_w.premAddr1, _w.premAddr2, _w.premAddr3, _w.premPostcode].filter(Boolean).join(', ');
  var row = {
    ref_number:       rec.ref || null,
    base_ref:         rec.baseRef || null,
    cert_type:        rec.certType || null,
    premises_address: fullAddr || null,
    test_date:        rec.testDate || null,
    outcome:          rec.outcome || null,
    updated_at:       new Date().toISOString(),
    data:             rec,
  };
  showOverlay(isEdit ? 'Updating…' : 'Issuing certificate…');
  var savedId, err;
  if (isEdit && editId) {
    var upd = await sb.from('fire_certs').update(row).eq('id', editId);
    err = upd.error; savedId = editId;
  } else {
    row.created_by = state.currentUser.id;
    var ins = await sb.from('fire_certs').insert(row).select('id').single();
    err = ins.error; if (ins.data) savedId = ins.data.id;
  }
  hideOverlay();
  if (err) { toast('Save failed: ' + err.message, 'error'); return; }
  _fireDirty = false; try { localStorage.removeItem('fire_autosave'); } catch(e) {}
  rec.id = savedId;
  toast((isEdit ? 'Certificate updated — ' : 'Fire Alarm Certificate issued — ') + rec.ref, 'success', 3000);
  if (!isEdit && (_w.premAddr1||'').trim()) {
    try {
      var _dpa1 = (_w.premAddr1||'').trim();
      var _dppc = (_w.premPostcode||'').trim().toUpperCase();
      var _dpNorm = function(s){ return (s||'').toLowerCase().replace(/\s+/g,''); };
      var _dpExists = (_dir.properties||[]).some(function(r){ return _dpNorm(r.addr1)===_dpNorm(_dpa1) && (!_dppc||_dpNorm(r.postcode)===_dpNorm(_dppc)); });
      if (!_dpExists) {
        var _dpRec = { addr1:_dpa1, addr2:_w.premAddr2||'', town:_w.premAddr3||'', county:'', postcode:_dppc, is_active:true, usage_count:0, created_at:new Date().toISOString(), created_by:state.currentUser.id };
        var { data:_dpC } = await sb.from('directory_properties').insert(_dpRec).select().single();
        if (_dpC) { if (!_dir.properties) _dir.properties=[]; _dir.properties.push(_dpC); window._dirInvalidate?.('properties'); }
      }
    } catch(e) {}
  }
  if (isAdmin()) { fireOpenCert(rec); } else { navigate('fire-history'); }
  if (!isEdit) {
    import('./email.js').then(m => m.fireAutoEmail(rec)).catch(() => toast('Certificate saved, but not emailed — refresh the app and use the Email button', 'error'));
  }
}

export function firePreviewCurrent() {
  var previewRec = Object.assign({}, _w);
  if (!previewRec.ref) previewRec.ref = 'PREVIEW';
  fireOpenCert(previewRec);
}

// A postcode covers many homes, so history must also match the premises name and both address lines
function _propertyKey(d) {
  return [d.premisesName, d.premAddr1, d.premAddr2, d.premPostcode].join('').toLowerCase().replace(/[^a-z0-9]/g, '');
}

// The newest certificate for exactly this property. The database can only narrow by address line 1, which on
// its own also matches other flats and buildings ("Flat 1" is inside "Flat 100"), so the full key is compared here.
async function _findSameProperty(rec, opts) {
  opts = opts || {};
  var term = (rec.premAddr1 || '').trim();
  if (!term) return null;
  var q = sb.from('fire_certs')
    .select('id,ref_number,test_date,outcome,cert_type,premisesName:data->>premisesName,premAddr1:data->>premAddr1,premAddr2:data->>premAddr2,premPostcode:data->>premPostcode')
    .ilike('premises_address', '%' + term + '%')
    .is('deleted_at', null);
  if (opts.since) q = q.gte('created_at', opts.since);
  var { data } = await q.order('created_at', { ascending: false }).limit(300);
  var key = _propertyKey(rec);
  var hit = (data || []).find(function(h) { return _propertyKey(h) === key && (!opts.certType || h.cert_type === opts.certType) && !(opts.skipExtVer && (h.cert_type === 'FA.5' || h.cert_type === 'FA.6')); });
  if (!hit) return null;
  var full = await sb.from('fire_certs').select('data').eq('id', hit.id).single();
  hit.data = (full.data && full.data.data) || {};
  return hit;
}

// The visits before this certificate to exactly this property, newest first, ten at most. Each row carries the property's name and
// address lines picked out (premisesName, premAddr1, premAddr2, premPostcode), whether it came from the server or from the saved list.
function _earlierVisits(rec, rows) {
  var key = _propertyKey(rec);
  var sortable = function(ukDate) { return (ukDate || '').split('/').reverse().join(''); };
  var thisVisit = sortable(rec.testDate);
  // History means visits dated before this certificate, so a re-download never gains later ones
  return (rows || [])
    .filter(function(h) { return h.ref_number !== (rec.ref || '') && _propertyKey(h) === key && h.test_date && (!thisVisit || sortable(h.test_date) < thisVisit); })
    .sort(function(a, b) { return sortable(b.test_date).localeCompare(sortable(a.test_date)); })
    .slice(0, 10);
}

// How long the server may take to list the earlier visits before the copy of the Fire list saved on this device is used instead.
// Without this a PDF waited out the library's retries (7 seconds with no signal, much longer on a weak one) and then left them out.
const HISTORY_WAIT = 5000;

async function _fetchSiteHistory(rec) {
  var matchTerm = (rec.premPostcode || '').trim() || (rec.premAddr1 || rec.premisesName || '').trim();
  if (!matchTerm) return [];
  if (navigator.onLine) {
    var stop = new AbortController();
    var timer = setTimeout(function() { stop.abort(); }, HISTORY_WAIT);
    try {
      var res = await sb.from('fire_certs')
        .select('ref_number,test_date,outcome,cert_type,premisesName:data->>premisesName,premAddr1:data->>premAddr1,premAddr2:data->>premAddr2,premPostcode:data->>premPostcode')
        .ilike('premises_address', '%' + matchTerm + '%')
        .neq('ref_number', rec.ref || '')
        .is('deleted_at', null)
        .limit(200)
        .abortSignal(stop.signal);
      if (!res.error) return _earlierVisits(rec, res.data);
    } catch(e) { /* the saved copy, below */ }
    finally { clearTimeout(timer); }
  }
  // No signal, or no answer in time: the copy of the list saved on this device (every certificate as of the last time the list was opened)
  var saved = await latestOrSaved('_cache_fire_history', function() { return { error: { message: 'saved copy only' } }; }, false);
  if (!saved.rows) return [];
  var found = _earlierVisits(rec, saved.rows.filter(function(r) { return !r.deleted_at; }).map(function(r) {
    var d = r.data || {};
    return { ref_number: r.ref_number, test_date: r.test_date, outcome: r.outcome, cert_type: r.cert_type,
             premisesName: d.premisesName, premAddr1: d.premAddr1, premAddr2: d.premAddr2, premPostcode: d.premPostcode };
  }));
  // Say where they came from, but not on every click while someone looks through certificates with no signal
  if (found.length && Date.now() - _historyNoteAt > 60000) {
    _historyNoteAt = Date.now();
    toast((navigator.onLine ? 'Could not get the latest visits' : 'No signal') + ', so the earlier visits shown are from the copy saved on this device.', 'info', 6000);
  }
  return found;
}
let _historyNoteAt = 0;

export async function fireOpenCert(rec) {
  var siteHistory = await _fetchSiteHistory(rec);
  var withPlans = await planPrep(rec, 'fire', true);
  var certHtml = fireBuildCertHTML(rec, siteHistory, { plans: withPlans, screen: true });
  var blob = new Blob([certHtml], { type:'text/html' });
  var url = URL.createObjectURL(blob);
  window._fireCertRec = rec;
  var prevBtn = (rec.certType === 'FA.2' && rec.prevReportRef)
    ? '<button onclick="fireOpenByRef(\'' + esc(rec.prevReportRef) + '\')" title="Open previous report" style="background:#78350f;color:#fff;border:none;padding:8px 12px;border-radius:4px;font-size:12px;font-weight:600;cursor:pointer;min-height:36px"><i class="fa-solid fa-clock-rotate-left"></i> ' + esc(rec.prevReportRef) + '</button>'
    : '';
  var modal = `<div id="fire-cert-modal" style="position:fixed;inset:0;z-index:9000;display:flex;flex-direction:column">
  <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:10px 14px;background:#1c1917;flex-shrink:0;gap:8px">
    <span style="color:#fff;font-size:13px;font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1" id="fire-cert-modal-title">Fire Alarm Certificate — ${esc(rec.ref||'PREVIEW')}</span>
    <div style="display:flex;gap:6px;flex-wrap:wrap;flex-shrink:0">
      ${prevBtn}
      <button onclick="firePrintCert()" style="background:#b91c1c;color:#fff;border:none;padding:8px 12px;border-radius:4px;font-size:12px;font-weight:600;cursor:pointer;min-height:36px"><i class="fa-solid fa-print"></i> Print</button>
      <button onclick="fireDownloadPDF(window._fireCertRec)" style="background:#1d4ed8;color:#fff;border:none;padding:8px 12px;border-radius:4px;font-size:12px;font-weight:600;cursor:pointer;min-height:36px"><i class="fa-solid fa-file-pdf"></i> Save as PDF</button>
      <button onclick="fireCertEmailBtn()" style="background:#15803d;color:#fff;border:none;padding:8px 12px;border-radius:4px;font-size:12px;font-weight:600;cursor:pointer;min-height:36px"><i class="fa-solid fa-envelope"></i> Email</button>
      <button onclick="fireCloseCert()" style="background:#44403c;color:#fff;border:none;padding:8px 12px;border-radius:4px;font-size:12px;font-weight:600;cursor:pointer;min-height:36px"><i class="fa-solid fa-xmark"></i></button>
    </div>
  </div>
  <iframe id="fire-cert-iframe" style="flex:1;border:none;width:100%;background:#e8e4dc;-webkit-overflow-scrolling:touch" src="${url}"></iframe>
</div>`;
  document.getElementById('fire-cert-modal')?.remove();
  document.body.insertAdjacentHTML('beforeend', modal);
  var certFrame = document.getElementById('fire-cert-iframe');
  certFrame.onload = function() { paginateWhenReady(certFrame.contentDocument); };
}

export function firePrintCert() {
  var iframe = document.getElementById('fire-cert-iframe');
  if (iframe) iframe.contentWindow.print();
}

export function fireCertEmailBtn() {
  if (window._fireCertRec) {
    import('./email.js').then(m => m.fireEmailCert(window._fireCertRec)).catch(() => toast('Could not open email — refresh the app and try again', 'error'));
  }
}

export function fireCloseCert() {
  document.getElementById('fire-cert-modal')?.remove();
  window._fireCertRec = null;
}

export async function fireOpenByRef(refNum) {
  if (!refNum) return;
  var found = _fireAllCerts.find(function(r) { return (r.ref_number||'').toLowerCase() === refNum.toLowerCase(); });
  if (found) { fireOpenCert(found.data || found); return; }
  toast('Looking up ' + refNum + '…', 'info', 2000);
  var { data } = await sb.from('fire_certs').select('*').eq('ref_number', refNum).is('deleted_at', null).limit(1);
  if (data && data[0]) { fireOpenCert(data[0].data || data[0]); return; }
  toast('Certificate ' + refNum + ' not found', 'error');
}

function _showFirePrintHint() {
  document.getElementById('fire-print-hint')?.remove();
  var skip = false; try { skip = localStorage.getItem('fire_print_hint_hide') === '1'; } catch(e) {}
  if (skip) return;
  var d = document.createElement('div');
  d.id = 'fire-print-hint';
  d.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);z-index:9999;background:#1c1917;color:#fafaf9;border-radius:12px;padding:14px 18px;font-size:13px;max-width:500px;width:calc(100% - 32px);display:flex;align-items:center;gap:10px;box-shadow:0 12px 40px rgba(0,0,0,.5);border:1px solid #44403c';
  d.innerHTML = '<span style="font-size:18px;flex-shrink:0">📄</span>'
    + '<div style="flex:1;min-width:0">In the dialog: set Destination to <strong style="color:#fbbf24">Save as PDF</strong>. Margins &amp; paper size are set automatically.</div>'
    + '<label style="display:flex;align-items:center;gap:5px;font-size:11px;color:#78716c;cursor:pointer;flex-shrink:0;white-space:nowrap"><input type="checkbox" id="fire-hint-no-more" style="cursor:pointer"> Hide</label>'
    + '<button id="fire-hint-x" style="background:none;border:none;color:#78716c;cursor:pointer;font-size:20px;padding:0;line-height:1;flex-shrink:0">&times;</button>';
  document.body.appendChild(d);
  var t = setTimeout(function() { document.getElementById('fire-print-hint')?.remove(); }, 15000);
  document.getElementById('fire-hint-x').onclick = function() { clearTimeout(t); document.getElementById('fire-print-hint')?.remove(); };
  document.getElementById('fire-hint-no-more').addEventListener('change', function(e) {
    if (e.target.checked) { try { localStorage.setItem('fire_print_hint_hide','1'); } catch(err) {} }
  });
}

// The only fire PDF builder: Save as PDF and email must both use it so clients get what is on screen
export async function _fireGeneratePDF(rec, asBase64) {
  var siteHistory = await _fetchSiteHistory(rec);
  var withPlans = await planPrep(rec, 'fire', false);
  var certHtml = fireBuildCertHTML(rec, siteHistory, { plans: withPlans });
  // real text; the picture version below is the fallback
  var pdfBlob = await tryPremiumPdf(certHtml, {
    title: (rec.certType === 'FA.5' ? 'Fire Alarm Extension / Modification Certificate' : rec.certType === 'FA.6' ? 'Fire Alarm Verification Certificate' : 'Fire Alarm Certificate') + ' ' + (rec.ref || ''),
    subject: [rec.premAddr1 || rec.premisesName, rec.premAddr2, rec.premPostcode].filter(Boolean).join(', '),
    author: getSetting('fire_co_name') || getSetting('company_name') || ''
  });
  if (pdfBlob) {
    if (asBase64) return blobToBase64(pdfBlob);
    await saveOrSharePdf(pdfBlob, 'Fire_Alarm_' + (rec.ref || 'certificate') + '.pdf');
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
  } catch(e) {}

  var iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:absolute;left:-9999px;top:0;width:794px;height:6000px;border:none;';
  document.body.appendChild(iframe);
  await new Promise(function(resolve) {
    iframe.addEventListener('load', resolve, { once: true });
    iframe.srcdoc = certHtml;
  });
  await new Promise(function(res) { setTimeout(res, 400); });
  try {
    if (iframe.contentWindow && iframe.contentWindow.document.fonts) {
      await iframe.contentWindow.document.fonts.ready;
    }
  } catch(e) {}
  try {
    var iDoc = iframe.contentDocument || iframe.contentWindow.document;
    fitBadgesForPdf(iDoc);
    var JsPDF = window.jspdf ? window.jspdf.jsPDF : jsPDF;
    var pdf = new JsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    await paginateWhenReady(iDoc);   // after the display fixes above, so the measured heights are the ones captured
    var pages = iDoc.querySelectorAll('.cert-page');
    iframe.style.height = (pages.length * 1160) + 'px';
    if (!pages.length) { document.body.removeChild(iframe); throw new Error('No certificate pages found'); }
    for (var i = 0; i < pages.length; i++) {
      if (i > 0) pdf.addPage();
      var canvas = await html2canvas(pages[i], {
        scale: 2, useCORS: true, allowTaint: true, backgroundColor: '#ffffff',
        logging: false, windowWidth: 794, scrollX: 0, scrollY: 0
      });
      var imgData = canvas.toDataURL('image/jpeg', 0.95);
      pdf.addImage(imgData, 'JPEG', 0, 0, 210, 297);
    }
    // floor plan sheets, each on its own A4 page (landscape or portrait)
    var planSheetEls = iDoc.querySelectorAll('.plan-sheet');
    for (var k = 0; k < planSheetEls.length; k++) {
      var land = planSheetEls[k].getAttribute('data-orient') === 'l';
      pdf.addPage('a4', land ? 'landscape' : 'portrait');
      var pc = await html2canvas(planSheetEls[k], {
        scale: 2, useCORS: true, allowTaint: true, backgroundColor: '#ffffff',
        logging: false, windowWidth: land ? 1122 : 794, scrollX: 0, scrollY: 0
      });
      pdf.addImage(pc.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, land ? 297 : 210, land ? 210 : 297);
    }
    document.body.removeChild(iframe);
    if (asBase64) return pdf.output('datauristring').split(',')[1];
    pdf.save('Fire_Alarm_' + (rec.ref || 'certificate') + '.pdf');
  } catch(e) {
    try { document.body.removeChild(iframe); } catch(ee) {}
    throw e;
  }
}

export async function fireDownloadPDF(rec) {
  var r = rec || window._fireCertRec;
  if (!r) return;
  showOverlay('Generating PDF…');
  try {
    await _fireGeneratePDF(r, false);
  } catch(e) {
    toast('PDF error: ' + e.message, 'error');
  }
  hideOverlay();
}

// ── History preview panel ─────────────────────────────────────────────────────
function _fireApplyIfrScale(scale) {
  var ifr = document.getElementById('fire-hist-iframe');
  if (!ifr) return;
  var certW = 794;
  var s = Math.max(0.2, Math.min(2.0, scale));
  if (s >= 0.99) {
    ifr.style.cssText = 'border:0;width:100%;height:calc(100vh - 140px);min-height:500px;display:block';
  } else {
    var desiredH = Math.max(400, window.innerHeight - 140);
    var cssH = Math.round(desiredH / s);
    ifr.style.width = certW + 'px';
    ifr.style.height = cssH + 'px';
    ifr.style.transformOrigin = '0 0';
    ifr.style.transform = 'scale(' + s + ')';
    ifr.style.marginRight = '-' + Math.round(certW * (1 - s)) + 'px';
    ifr.style.marginBottom = '-' + (cssH - desiredH) + 'px';
  }
  window._fireScale = s;
  var pct = document.getElementById('fire-hist-zoom-pct');
  if (pct) pct.textContent = Math.round(s * 100) + '%';
}

export function fireZoomIn() {
  _fireApplyIfrScale((window._fireScale || 0.7) + 0.05);
}

export function fireZoomOut() {
  _fireApplyIfrScale((window._fireScale || 0.7) - 0.05);
}

export async function fireShowPreview(idx) {
  var r = _fireFiltered[idx]; if (!r) return;
  var certData = r.data || r;
  window._fireCertRec = certData;
  window._fireHistRec = r;
  var empty = document.getElementById('fire-hist-empty');
  var active = document.getElementById('fire-hist-active');
  var toolbar = document.getElementById('fire-hist-toolbar');
  var ifr = document.getElementById('fire-hist-iframe');
  if (!ifr) { fireOpenCert(certData); return; }
  if (empty) empty.style.display = 'none';
  if (active) active.style.display = 'block';
  var addr = certData.premAddr1 || certData.premisesName || r.premises_address || '';
  toolbar.innerHTML = '<span style="flex:1;font-size:12px;font-weight:600;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'
    +esc(r.ref_number||certData.ref||'—')+(addr?' &mdash; '+esc(addr):'')+'</span>'
    +_ibtn('Save as PDF','fa-file-pdf','fireDownloadPDF(window._fireCertRec)')
    +_ibtn('Email','fa-envelope','fireCertEmailBtn()')
    +(certData.certType==='FA.2'&&certData.prevReportRef ? _ibtn('Previous: '+certData.prevReportRef,'fa-clock-rotate-left',"fireOpenByRef('"+certData.prevReportRef+"')") : '')
    +(isAdmin()?_ibtn('Edit','fa-pen','fireEditCert(window._fireHistRec)'):'')
    +_ibtn('Delete','fa-trash',"fireDeleteCert('"+r.id+"')",true);
  var siteHistory = await _fetchSiteHistory(certData);
  var withPlans = await planPrep(certData, 'fire', true);
  var html = fireBuildCertHTML(certData, siteHistory, { plans: withPlans, screen: true });
  var blob = new Blob([html], {type:'text/html'});
  if (ifr._blobUrl) URL.revokeObjectURL(ifr._blobUrl);
  var blobUrl = URL.createObjectURL(blob);
  ifr._blobUrl = blobUrl;
  ifr.onload = function() {
    try {
      var certW = 794;
      var panel = document.getElementById('fire-hist-panel');
      var panelW = panel ? Math.max(300, panel.clientWidth - 2) : certW;
      var base = Math.min(1, panelW / certW) * 0.9;
      _fireApplyIfrScale(base);
    } catch(e) {}
    paginateWhenReady(ifr.contentDocument);
  };
  ifr.src = blobUrl;
  document.querySelectorAll('[data-fire-idx]').forEach(function(c){ c.style.outline='none'; c.style.background=''; });
  var card = document.querySelector('[data-fire-idx="'+idx+'"]');
  if (card) { card.style.outline='2px solid var(--primary,#0e4d33)'; card.style.background='rgba(14,77,51,.06)'; }
}

// ── History ───────────────────────────────────────────────────────────────────
let _fireLoad = 0;
let _fireTouched = false;   // search, filter or page changed since the list was drawn

// Drawn from the copy saved on this device at once; the server is asked what has changed (lib/saved-copy.js)
export function loadFireHistory() {
  if (!state.currentUser) return;
  const load = ++_fireLoad;   // opened again while this one waits: only the newer one draws
  return loadList({
    key: '_cache_fire_history', table: 'fire_certs', cols: 'ref_number,cert_type,premises_address,test_date,outcome',
    list: document.getElementById('fire-history-list'), isCurrent: () => load === _fireLoad,
    retry: loadFireHistory, show: _fireShow,
  });
}

// late: the list is already on screen and the server sent changes. What was typed, chosen and paged to stays.
function _fireShow(rows, late) {
  _fireAllCerts = rows;
  if (late && _fireTouched) {
    const page = _firePage;
    filterFireList();
    if (page > 1) { _firePage = Math.min(page, Math.max(1, Math.ceil(_fireFiltered.length / PAGE_SIZE))); renderFireList(_fireFiltered, _firePage, _fireCurrentQ); }
  } else {
    _fireFiltered = rows; _firePage = 1; _fireCurrentQ = ''; _fireTouched = false;
    renderFireList(rows, 1, '');
  }
  if (late) _fireKeepPreview();
}

// The certificate being previewed stays marked, and is shown again if it was changed elsewhere
function _fireKeepPreview() {
  try {
    const cur = window._fireHistRec; if (!cur) return;
    const i = _fireFiltered.findIndex(r => r.id === cur.id); if (i < 0) return;
    if (_fireFiltered[i] !== cur) { fireShowPreview(i).catch(() => {}); return; }
    const card = document.querySelector('[data-fire-idx="' + i + '"]');
    if (card) { card.style.outline = '2px solid var(--primary,#0e4d33)'; card.style.background = 'rgba(14,77,51,.06)'; }
  } catch {}
}

export function filterFireList() {
  _fireTouched = true;
  _fireCurrentQ = (document.getElementById('fire-search')?.value||'').trim().toLowerCase();
  var typeF = document.getElementById('fire-filter-type')?.value||'';
  var outF  = document.getElementById('fire-filter-outcome')?.value||'';
  var filtered = _fireAllCerts.filter(function(r) {
    var d = r.data||{};
    var mT = !typeF || (r.cert_type||'') === typeF;
    var mO = !outF  || (r.outcome||'').toUpperCase() === outF.toUpperCase();
    if (_fireCurrentQ.length < 2) return mT && mO;
    var lq = _fireCurrentQ;
    var mQ =
      (r.ref_number      ||'').toLowerCase().indexOf(lq) !== -1 ||
      (r.premises_address||'').toLowerCase().indexOf(lq) !== -1 ||
      (d.premAddr1       ||'').toLowerCase().indexOf(lq) !== -1 ||
      (d.premAddr2       ||'').toLowerCase().indexOf(lq) !== -1 ||
      (d.premAddr3       ||'').toLowerCase().indexOf(lq) !== -1 ||
      (d.premPostcode    ||'').toLowerCase().indexOf(lq) !== -1 ||
      (d.premisesName    ||'').toLowerCase().indexOf(lq) !== -1 ||
      (d.clientName      ||'').toLowerCase().indexOf(lq) !== -1 ||
      (r.cert_type       ||'').toLowerCase().indexOf(lq) !== -1;
    return mQ && mT && mO;
  });
  if (_fireCurrentQ.length >= 2) {
    filtered = sortByWordStart(filtered, function(r) {
      var d = r.data||{};
      return [r.premises_address, d.premAddr1, d.premAddr2, d.premAddr3, d.premPostcode, d.premisesName, r.ref_number, d.clientName].join(' ');
    }, _fireCurrentQ);
  }
  _fireFiltered = filtered; _firePage = 1;
  renderFireList(filtered, 1, _fireCurrentQ);
}

function _fireExpiryPill(d) {
  var nd = d.nextInspDate; if (!nd) return '';
  var p = nd.split('/'); if (p.length !== 3) return '';
  var due = new Date(+p[2], +p[1]-1, +p[0]);
  var today = new Date(); today.setHours(0,0,0,0);
  var days = Math.ceil((due - today) / 864e5);
  var bg, col, bord, sub;
  if (days < 0)        { bg='#fee2e2'; col='#dc2626'; bord='#fca5a5'; sub='OVERDUE'; }
  else if (days <= 30) { bg='#fff7ed'; col='#ea580c'; bord='#fed7aa'; sub='DAYS'; }
  else if (days <= 90) { bg='#fefce8'; col='#ca8a04'; bord='#fef08a'; sub='DAYS'; }
  else                 { bg='#f0fdf4'; col='#16a34a'; bord='#86efac'; sub='DAYS'; }
  var num = Math.abs(days);
  return '<span style="display:inline-flex;flex-direction:column;align-items:center;justify-content:center;min-width:52px;padding:6px 12px;border-radius:10px;background:'+bg+';border:1.5px solid '+bord+';gap:1px;flex-shrink:0">'
    +'<span style="font-size:16px;font-weight:800;color:'+col+';line-height:1;letter-spacing:-.02em">'+num+'</span>'
    +'<span style="font-size:8px;font-weight:700;color:'+col+';opacity:.7;text-transform:uppercase;letter-spacing:.1em;line-height:1;margin-top:2px">'+sub+'</span>'
    +'</span>';
}

function renderFireList(certs, page, q) {
  page = page || 1; q = q || '';
  var container = document.getElementById('fire-history-list');
  if (!container) return;
  if (!certs.length) {
    container.innerHTML = q.length >= 2
      ? '<p class="empty-state">No fire alarm certificates matching "<strong>'+q+'</strong>"</p>'
      : '<p class="empty-state">No fire alarm certificates yet.</p>';
    return;
  }
  var tot   = _fireAllCerts.length;
  var sat   = _fireAllCerts.filter(function(r){ return (r.outcome||'').toUpperCase()==='SATISFACTORY'; }).length;
  var unsat = _fireAllCerts.filter(function(r){ return (r.outcome||'').toUpperCase()==='UNSATISFACTORY'; }).length;
  var tile  = function(n, lbl, col) { return '<div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:12px 16px;flex:1;min-width:90px"><div style="font-size:22px;font-weight:600;color:'+(col||'var(--text)')+';">'+n+'</div><div style="font-size:11px;color:var(--muted);margin-top:2px">'+lbl+'</div></div>'; };
  var isSearch = q.length >= 2;
  var startIdx = (page - 1) * PAGE_SIZE;
  var pageItems = certs.slice(startIdx, startIdx + PAGE_SIZE);
  var mkRow = function(r, q, idx) {
    var d = r.data||{};
    var addrRaw = [d.premAddr1, d.premAddr2, d.premAddr3, d.premPostcode].filter(Boolean).join(', ') || r.premises_address || '—';
    var oc = (r.outcome||'').toUpperCase();
    var ocCol = oc==='SATISFACTORY' ? '#16a34a' : oc==='UNSATISFACTORY' ? '#dc2626' : '#b45309';
    var ocLabel = oc==='SATISFACTORY' ? 'Satisfactory' : oc==='UNSATISFACTORY' ? 'Unsatisfactory' : r.outcome||'—';
    var typeLabel = (CERT_TYPES.find(function(t){ return t.id===r.cert_type; })||{}).label || r.cert_type || '—';
    var ac = _addrColor(addrRaw); var abg = ac[0]; var atx = ac[1];
    var ini = (_addrInitials(addrRaw)||addrRaw.slice(0,2)||'?').toUpperCase();
    var addrHtml = q ? hlText(addrRaw, q) : esc(addrRaw);
    var refHtml  = q ? hlText(r.ref_number||'—', q) : esc(r.ref_number||'—');
    var pill = _fireExpiryPill(d);
    return '<div class="pat-card" data-fire-idx="'+idx+'" onclick="fireShowPreview('+idx+')" style="cursor:pointer">'
      +'<div style="width:36px;height:36px;border-radius:50%;background:'+abg+';color:'+atx+';display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;flex-shrink:0;margin-top:1px">'+ini+'</div>'
      +'<div class="pat-card-body">'
        +'<div class="pat-card-top">'
          +'<span class="pat-card-addr">'+addrHtml+'</span>'
          +(pill || '<span style="font-size:11px;font-weight:600;color:'+ocCol+';white-space:nowrap">'+esc(ocLabel)+'</span>')
        +'</div>'
        +'<div class="pat-card-bot" style="flex-wrap:wrap">'
          +'<code class="pat-ref-chip">'+refHtml+'</code>'
          +'<span class="pat-card-date">'+esc(r.test_date||d.testDate||'—')+'</span>'
          +'<span style="display:inline-flex;align-items:center;gap:6px;white-space:nowrap">'
          +(pill?'<span style="font-size:11px;font-weight:600;color:'+ocCol+'">'+esc(ocLabel)+'</span>':'')
          +'<span class="pat-card-sub">&middot; '+esc(r.cert_type||'—')+'</span></span>'
        +'</div>'
        +'<div class="pat-card-btns" style="margin-top:5px;margin-left:0;justify-content:flex-end">'
          +_ibtn('View','fa-eye','event.stopPropagation();fireShowPreview('+idx+')')
          +(isAdmin()?_ibtn('Edit','fa-pen','event.stopPropagation();fireEditCertIdx('+idx+')'):'')
          +_ibtn('Save as PDF','fa-file-pdf','event.stopPropagation();fireDownloadPDFIdx('+idx+')')
          +_ibtn('Email','fa-envelope','event.stopPropagation();fireEmailCertIdx('+idx+')')
          +_ibtn('Delete','fa-trash','event.stopPropagation();fireDeleteCert(\''+r.id+'\')',true)
        +'</div>'
      +'</div>'
    +'</div>';
  };
  var html = '<div style="display:flex;gap:10px;margin-bottom:16px;flex-wrap:wrap">'+tile(tot,'Total Fire Certs')+tile(sat,'Satisfactory','#16a34a')+tile(unsat,'Unsatisfactory','#dc2626')+'</div>';
  if (isSearch) {
    html += '<div style="font-size:12px;color:var(--muted);padding:2px 0 10px">'+certs.length+' result'+(certs.length!==1?'s':'')+' matching "<strong style="color:var(--text)">'+q+'</strong>"</div>';
    html += pageItems.map(function(r, i){ return mkRow(r, q, startIdx + i); }).join('');
  } else {
    html += pageItems.map(function(r, i){ return mkRow(r, '', startIdx + i); }).join('');
  }
  html += paginationHtml(page, certs.length, 'firePrevPage()', 'fireNextPage()');
  container.innerHTML = html;
}

export function firePrevPage() { if (_firePage > 1) { _firePage--; _fireTouched = true; renderFireList(_fireFiltered, _firePage, _fireCurrentQ); document.getElementById('fire-history-list')?.scrollIntoView({behavior:'smooth',block:'start'}); } }
export function fireNextPage() { if (_firePage < Math.ceil(_fireFiltered.length / PAGE_SIZE)) { _firePage++; _fireTouched = true; renderFireList(_fireFiltered, _firePage, _fireCurrentQ); document.getElementById('fire-history-list')?.scrollIntoView({behavior:'smooth',block:'start'}); } }

export function fireOpenCertIdx(idx) {
  var r = _fireFiltered[idx]; if (!r) return;
  fireOpenCert(r.data || r);
}
export function fireEditCertIdx(idx) {
  var r = _fireFiltered[idx]; if (!r) return;
  fireEditCert(r);
}
export function fireDownloadPDFIdx(idx) {
  var r = _fireFiltered[idx]; if (!r) return;
  fireDownloadPDF(r.data || r);
}
export function fireEmailCertIdx(idx) {
  var r = _fireFiltered[idx]; if (!r) return;
  import('./email.js').then(function(m){ m.fireEmailCert(r.data || r); }).catch(function(){ toast('Could not open email — refresh the app and try again', 'error'); });
}

export function fireEditCert(recStr) {
  var r;
  try { r = typeof recStr === 'string' ? JSON.parse(recStr) : recStr; } catch(e) { return; }
  if (!r) return;
  var data = r.data || r;
  if (!_hasNewerLayout(data)) { _fireOpenForEdit(r, false); return; }
  // Issued on an older layout while a newer one exists: ask which one to edit it on
  askTemplateChoice({ ref: r.ref_number || data.ref || '', newDetail: _newLayoutWhat(data) })
    .then(function(choice) { if (choice) _fireOpenForEdit(r, choice === 'new'); });
}

// Opens a saved certificate in the wizard: on the layout it was issued with, or (toNew) moved to the newest layout of its type
function _fireOpenForEdit(r, toNew) {
  var d = _fireUpgradeOld(JSON.parse(JSON.stringify(r.data || r)));   // a copy, so editing never changes the list on screen
  if (toNew) {
    _initFire();   // a fresh start: nothing left over from another certificate can come in
    _w._savedDraft = null;
    Object.assign(_w, d);
    _sigOrig = { pic: d.enggSigData || '', owner: d.engineerName || '' };
    _moveToNewLayout();
  } else {
    Object.keys(_w).forEach(function(k) { delete _w[k]; });   // exactly this certificate: answers from one opened earlier must not be saved into it
    Object.assign(_w, d);
    _sigCtx = null; _sigPads = {}; _sigCache = {}; _sigEngOpen = false; _sigGone = null;
    _sigOrig = { pic: d.enggSigData || '', owner: d.engineerName || '' };
    if (d.formV === undefined) delete _w.formV;   // an older certificate keeps the layout it was issued with
    _w.step = STEPS.length - 1;
  }
  _w._editId = r.id || d.id || null;
  _fireDirty = false;
  navigate('fire-new');
}

// Moves the certificate in the wizard to the newest layout of its type. Answers that mean something different there are cleared, so an
// old answer is never printed under a new question; everything else carries over. It opens on the System step, where the new questions start
// (for a certificate that is already on the third template: the Outcome step on an FA.3, the Devices step on an FA.1 or FA.2).
function _moveToNewLayout() {
  var n = NEWEST_LAYOUT[_w.certType]; if (!n) return;
  var from = Number(_w.formV) || 1;
  _w.formV = n.formV;
  _w._moveToNew = true;
  if (_w.certType === 'FA.3' && from < 2) {
    // First template of FA.3 to the four certificates: the old schedule was a servicing list, so an answer stays only where the item
    // reads exactly the same on the new checklist.
    if (V2_CATEGORY_BASIS.indexOf(_w.sysCategoryRiskAssessment) < 0) _w.sysCategoryRiskAssessment = '';
    var was = {}, same = {}, kept = {};
    COM_SCHEDULE_ITEMS.forEach(function(sec) { sec[1].forEach(function(it) { was[it[0]] = it[1]; }); });
    COM_COMMISSIONING_ITEMS.forEach(function(sec) { sec[1].forEach(function(it) { if (was[it[0]] === it[1]) same[it[0]] = true; }); });
    Object.keys(_w.scheduleItems || {}).forEach(function(k) { if (same[k] && _w.scheduleItems[k]) kept[k] = _w.scheduleItems[k]; });
    _w.scheduleItems = kept;
  }
  if (from < 3) {
    // The third template asks outright whether there are variations: what the certificate already says answers it where it can.
    // The second FA.3 template printed "None" when it was blank, so a blank there means none.
    if ((_w.departuresNotes || '').trim()) _w.varStatement = 'some';
    else if (_w.certType === 'FA.3' && from === 2) _w.varStatement = 'none';
    if (_w.certType === 'FA.1' && !_w.respFor) _w.respFor = ['Design', 'Installation', 'Commissioning'];   // an FA.1 always took all three
  }
  if (_batV() && from < 4) {
    // The Battery column used to print the answer to "Battery replaced?" (N/A, Yes or No). A line that holds anything else is a battery type that
    // was put there by hand: it moves to the new Battery type box and nothing is chosen for the replaced answer. N/A goes back to nothing chosen too (it prints nothing now).
    // Everything else carries over as it is.
    _batMoveOld(_w.detectors);
  }
  _w._visited = {};
  // from the third template only one step has something new: Outcome on an FA.3, Devices on an FA.1 or FA.2
  _w.step = STEPS.indexOf(from === 3 ? (_batV() ? 'detectors' : 'outcome') : 'system');
}

export function fireDeleteCert(id) {
  _deleteCert('fire_certs', id, loadFireHistory);
}

export async function exportFireCSV() {
  if (!_fireAllCerts.length) { toast('No records to export','error'); return; }
  var rows = [['Ref','Type','Premises','Client','Date','Outcome','Next Inspection']];
  _fireAllCerts.forEach(r => {
    var d = r.data||{};
    rows.push([r.ref_number||'', r.cert_type||'', r.premises_address||'', d.clientName||'', d.testDate||'', r.outcome||'', d.nextInspDate||'']);
  });
  var csv = rows.map(r => r.map(v => '"'+String(v).replace(/"/g,'""')+'"').join(',')).join('\n');
  var a = document.createElement('a');
  a.href = 'data:text/csv,' + encodeURIComponent(csv);
  a.download = 'fire-certs-' + new Date().toISOString().slice(0,10) + '.csv';
  a.click();
}

function _gradeDefaultPower(grade) {
  if (!grade) return '';
  if (grade.startsWith('D1')) return '230V AC mains + battery backup';
  if (grade.startsWith('D2')) return '230V AC mains + battery backup';
  if (grade.startsWith('F')) return 'Battery only';
  if (grade.startsWith('E')) return '230V AC mains only';
  return '';
}

export function firePickGrade(grade) {
  _w.sysGrade = grade;
  var suggested = _gradeDefaultPower(grade);
  if (suggested) _w.sysPowerSupply = suggested;
  _fireDirty = true;
  fireRenderStep();
}

export function firePickPowerSupply(val) {
  var implied = _gradeDefaultPower(_w.sysGrade || '');
  if (implied && val !== implied) {
    var gradeCode = (_w.sysGrade || '').split(' ')[0];
    confirm2('Power supply mismatch',
      'Grade ' + gradeCode + ' implies “' + implied + '”. Are you sure you want to set “' + val + '” instead?',
      function() { _w.sysPowerSupply = val; _fireDirty = true; fireRenderStep(); }
    );
    return;
  }
  _w.sysPowerSupply = val; _fireDirty = true; fireRenderStep();
}

export function firePickFromDirectory() {
  if (!_dir.properties) {
    window.dirLoad?.('properties').then(function(data) {
      if (data) { _dir.properties = data; firePickFromDirectory(); }
      else toast('Property directory is empty. Add properties in Settings → Directory.', 'info');
    });
    return;
  }
  var props = _dir.properties;
  if (!props.length) { toast('Property directory is empty. Add properties in Settings → Directory.', 'info'); return; }
  var items = props.map(function(p,i) {
    return '<div class="dir-item" onclick="window._fireDirPick('+i+')" style="padding:10px;cursor:pointer;border-bottom:1px solid var(--border)">'+esc(p.addr1||p.address||p.name||'')+(p.postcode?' <span style="color:var(--muted,#6b7280)">('+esc(p.postcode)+')</span>':'')+'</div>';
  }).join('');
  var modal = '<div id="fire-dir-modal" style="position:fixed;inset:0;background:#0009;z-index:9999;display:flex;align-items:center;justify-content:center"><div style="background:var(--surface);border-radius:12px;max-width:440px;width:90%;max-height:70vh;display:flex;flex-direction:column"><div style="padding:16px;border-bottom:1px solid var(--border);font-weight:600">Pick Property</div><div style="overflow-y:auto;flex:1">'+items+'</div><div style="padding:12px;border-top:1px solid var(--border)"><button onclick="document.getElementById(\'fire-dir-modal\').remove()" class="btn-sm">Cancel</button></div></div></div>';
  document.body.insertAdjacentHTML('beforeend', modal);
  window._fireDirPick = function(i) {
    var p = props[i];
    if (p) {
      _w.premisesName = p.name || '';
      _w.premAddr1 = p.addr1 || p.address || '';
      _w.premAddr2 = p.addr2 || '';
      _w.premAddr3 = p.addr3 || p.town || '';
      _w.premPostcode = p.postcode || '';
      if (p.type) _w.premisesType = p.type;
      _fireDirty = true;
    }
    document.getElementById('fire-dir-modal').remove();
    fireRenderStep();
    fireUpdateSubtitle();
  };
}

export function fireClientAddrFocus() {
  if (_w._clientAddrPrefilled) {
    _w.clientAddr1 = ''; _w.clientAddr2 = ''; _w.clientAddr3 = ''; _w.clientPostcode = '';
    _w._clientAddrPrefilled = false;
    _fireDirty = true;
    fireRenderStep();
    setTimeout(function() { var el = document.getElementById('fa-caddr1'); if (el) el.focus(); }, 10);
  }
}

// Whether the dates can be put on a certificate: a test date, and a next inspection date (FA.1 may leave that one out)
function _fireDatesOk() {
  if (!ukToIso(_w.testDate)) return false;
  if ((_w.certType === 'FA.1' || _isExtVer()) && !(_w.nextInspDate || '').trim()) return true;   // FA.5 and FA.6 do not have to set a next date either
  return !!ukToIso(_w.nextInspDate);
}

// The two date cards on the Dates step. Fire keeps its dates as DD/MM/YYYY; the cards work in YYYY-MM-DD.
var _fireDates = null;
function _fireMountDates() {
  var host = document.getElementById('fire-dates-mount'); if (!host) return;
  if (_fireDates) _fireDates.destroy();
  _fireDates = mountDateStep(host, {
    kind: 'fire', intervals: [6, 12], months: (_isComm() || _isExtVer()) ? 6 : 12, optionalNext: _w.certType === 'FA.1' || _isExtVer(),
    labels: _isV2() ? { next: 'FIRST SERVICE DUE', nextTitle: 'First service due' }
      : _w.certType === 'FA.5' ? { date: 'DATE OF THE WORK', dateTitle: 'Date of the work', dateHint: 'The day the work was done and tested.' }
      : _w.certType === 'FA.6' ? { date: 'DATE OF VERIFICATION', dateTitle: 'Date of verification', dateHint: 'The day the system was verified.' }
      : null,
    date: ukToIso(_w.testDate), next: ukToIso(_w.nextInspDate),
    onChange: function(v) {
      _w.testDate = isoToUk(v.date); _w.nextInspDate = isoToUk(v.next);
      _fireDirty = true; _schedulePreview();
      try { localStorage.setItem('fire_autosave', JSON.stringify(_w)); } catch(e) {}
    }
  });
}
