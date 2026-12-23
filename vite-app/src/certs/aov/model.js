// ============================================================
//  aov/model.js: the AOV certificate being filled in, shared by the wizard (wizard.js) and the list and PDF code (history.js).
//
//  W is one object that is changed in place, so every module sees the same certificate. initAov() gives a blank one,
//  with the company, engineer, instruments and client email taken from Settings → AOV Panel (lib/aov-settings.js).
// ============================================================
import { aovCompany } from '../../lib/aov-settings.js';
import { ukToIso, isoToUk, dueIso } from '../../lib/date-step.js';
import { CE_DEFAULTS } from './data.js';

export const W = {};

export const STEPS = ['type', 'dates', 'premises', 'client', 'system', 'vents', 'checks', 'tests', 'defects', 'outcome', 'review'];
export const STEP_LABELS = ['Type', 'Dates', 'Premises', 'Client', 'System', 'Vents', 'Checks', 'Tests', 'Defects', 'Outcome', 'Review'];
export const AUTOSAVE_KEY = 'aov_autosave';

// The newest layout of each AOV type. There is only the first layout so far (formV 1), so nothing is listed.
// A certificate keeps the layout it was issued with (formV), so an old one still prints as it was issued.
// When a new layout is made: add it here ({ 'AOV.2': { formV: 2, what: 'a few plain words on what is different' } }), keep the
// old one in pdf.js, and stamp new certificates with its number. Edit then asks whether to move an older certificate
// to the new layout or keep it (clerical corrections only), as it does for Fire.
export const NEWEST_LAYOUT = {};
export function hasNewerLayout(d) {
  const n = d && NEWEST_LAYOUT[d.certType];
  return !!n && (Number(d.formV) || 1) < n.formV;
}

export function todayStr() {
  const d = new Date();
  return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
}

// The usual next-due date, as DD/MM/YYYY (same day, that many months on, less a day)
export function addMonths(dateStr, months) {
  const iso = ukToIso(dateStr);
  return iso ? isoToUk(dueIso(iso, months)) : '';
}

// Empties W and puts the given answers in it (the same object stays, so other modules keep seeing it)
export function setW(obj) {
  Object.keys(W).forEach(k => { delete W[k]; });
  Object.assign(W, obj);
  return W;
}

// A blank certificate (the type is chosen next)
export function initAov() {
  const co = aovCompany();
  let saved = null;
  try {
    const s = localStorage.getItem(AUTOSAVE_KEY);
    if (s) { saved = JSON.parse(s); if (!saved || !saved.certType) saved = null; }
  } catch (e) {}
  return setW({
    step: 0, _savedDraft: saved,
    certType: '', formV: 1, visitType: '', jobRef: '', contractRef: '',
    // premises and building
    premisesName: '', premAddr1: '', premAddr2: '', premAddr3: '', premPostcode: '', premisesType: '',
    buildingHeightM: '', storeys: '', flats: '', stairs: '', logbookLocation: '',
    // client and people
    clientName: '', clientAddr1: '', clientAddr2: '', clientAddr3: '', clientPostcode: '',
    clientEmail: co.clientEmailDefault || '', _clientAddrPrefilled: null,
    responsiblePerson: '', responsiblePersonTitle: '', responsiblePersonTel: '', nominatedPerson: '', siteContact: '', siteContactTel: '',
    // references
    strategyRef: '', designRef: '', faCertRef: '', ceRef: '', designedBy: '',
    // the system
    sysType: '', zones: '', panelMake: '', panelModel: '', panelSerial: '', panelLocation: '', panelCount: '', detectorCount: '', ffSwitches: '', comfortFunctions: '',
    standards: ['BS 7346-8:2013'], standardsOther: '', inServiceDate: '', installDate: '',
    powerPrimary: '', powerSecondary: '', powerOther: '', rcdOnCircuits: '',
    interfaces: {},
    // what was tested
    vents: [], equipment: [], handDocs: {},
    checks: {}, installChecks: {}, commChecks: {}, checkNotes: {},
    ceTests: CE_DEFAULTS.map(r => ({ input: r[0], expected: r[1], actual: '', result: '', note: '' })),
    readings: {},
    instruments: co.instruments.map(i => ({ name: 'Test instrument', make: i.make, model: i.model, serial: '', calDue: '' })),
    // defects and notices
    defects: [], outstandingItems: [],
    logbookEntered: '', failNotice: '', advisoryNotice: '', reg7Told: '', clause9Advisories: [],
    prevServiceDate: '', prevDefectsNote: '', ventNotes: '', extent: '', notCovered: '', variations: '',
    // result
    outcome: '', outcomeReason: '', sysOperational: '', sysOperationalNote: '', nextServiceNote: '', nextServiceType: '',
    // engineer: from Settings → AOV Panel, and changeable on the Outcome step
    engineerName: co.engineer, engineerPost: co.position, engineerQual: co.qual, engineerRegNo: co.regNo, enggSigData: co.signature,
    // acceptance (AOV.1) and Responsible Person acknowledgement
    acceptName: '', acceptPosition: '', acceptDate: '', acceptNotes: '', ackName: '', ackPosition: '', ackDate: '',
    testDate: todayStr(), nextServiceDate: '',
    ref: '', baseRef: '',
    _visited: {},
  });
}

// Whether the dates can be put on a certificate: a visit date and a next due date
export function datesOk() {
  return !!ukToIso(W.testDate) && !!ukToIso(W.nextServiceDate);
}

export function isInstall() { return W.certType === 'AOV.1'; }

// An annual-only checklist item counts at an annual visit, a special inspection, a condition report or new work
export function fullScope(r) {
  r = r || W;
  return r.certType !== 'AOV.2' || r.visitType === 'annual' || r.visitType === 'special';
}

// 18 m or more, or 7 or more storeys, with two or more sets of domestic premises: Regulation 7 of the Fire Safety (England) Regulations 2022
export function isHighRise(r) {
  r = r || W;
  const h = parseFloat(r.buildingHeightM) || 0, s = parseInt(r.storeys, 10) || 0, f = parseInt(r.flats, 10) || 0;
  return (h >= 18 || s >= 7) && f >= 2;
}

// A draft or a saved certificate may be missing a list or a table the wizard expects: give it an empty one
export function normaliseW() {
  ['vents', 'equipment', 'defects', 'outstandingItems', 'ceTests', 'instruments', 'clause9Advisories', 'standards'].forEach(k => { if (!Array.isArray(W[k])) W[k] = []; });
  ['checks', 'installChecks', 'commChecks', 'checkNotes', 'handDocs', 'readings', 'interfaces', '_visited'].forEach(k => { if (!W[k] || typeof W[k] !== 'object' || Array.isArray(W[k])) W[k] = {}; });
}
