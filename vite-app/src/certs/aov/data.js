// ============================================================
//  aov/data.js: the questions and wording behind the AOV (automatic opening vent / smoke ventilation)
//  certificates. No company or engineer detail lives here: that all comes from Settings → AOV Panel
//  (lib/aov-settings.js).
//
//  AOV.1  Installation, Commissioning & Acceptance
//  AOV.2  Inspection, Test & Service
//  AOV.3  Condition Report (an existing system, no service work)
//
//  The wording is written for this app from public guidance (Smoke Control Association / FETA maintenance guidance,
//  published BS 7346-8 model certificates, the Fire Safety (England) Regulations 2022) and from the certificate this
//  business used before. It is not copied from any standard. Check it against BS 7346-8:2013 clauses 8 and 9 before
//  first real use.
// ============================================================

export const AOV_TYPES = {
  'AOV.1': {
    id: 'AOV.1', label: 'AOV.1 — Installation, Commissioning & Acceptance', sub: 'A new smoke ventilation system, or new equipment on an existing one: installation, commissioning and acceptance certificates',
    kicker: 'Form AOV.1 · Installation, Commissioning & Acceptance', title: 'Smoke Ventilation (AOV) System Certificates', months: 6
  },
  'AOV.2': {
    id: 'AOV.2', label: 'AOV.2 — Inspection, Test & Service', sub: 'A service or inspection visit to an existing system: 6-monthly, annual, special or call-out',
    kicker: 'Form AOV.2 · Inspection, Test & Service', title: 'Smoke Ventilation (AOV) System Service Certificate', months: 6
  },
  'AOV.3': {
    id: 'AOV.3', label: 'AOV.3 — Condition Report', sub: 'Inspect and test an existing system and report on its condition. No service work is covered',
    kicker: 'Form AOV.3 · Condition Assessment of an Existing System', title: 'Smoke Ventilation (AOV) System Condition Report', months: 12
  }
};
export const STD_LINE = 'BS 7346-8:2013 · Components for smoke control systems: code of practice for planning, design, installation, commissioning and maintenance';

export const PURPOSES = {
  'AOV.1': [['new', 'New system: design, installation, commissioning and acceptance'], ['extension', 'Extension or alteration to an existing system'], ['replace', 'Replacement of the control panel or of vents']],
  'AOV.2': [['annual', 'Annual service with full commissioning check'], ['sixmonth', '6-monthly service'], ['special', 'Special inspection (taking over from another contractor)'], ['callout', 'Call-out or repair visit']],
  'AOV.3': [['takeover', 'Taking over an existing system from another contractor'], ['survey', 'Condition survey for the Responsible Person or client'], ['incident', 'Check after a fault, fire or incident'], ['sale', 'Information for a sale, lease or handover']]
};
export const EXTENT = {
  'AOV.1': 'Design reference, installation, commissioning and acceptance of the smoke ventilation (AOV) equipment listed in this certificate, at the premises identified on it.',
  'AOV.2': 'Inspection, test and service of the smoke ventilation (AOV) equipment listed in this certificate, at the premises identified on it, for the visit type ticked.',
  'AOV.3': 'Inspection and test of the existing smoke ventilation (AOV) equipment listed in this certificate. No service work is covered unless it is stated.'
};

export const SYSTEM_TYPES = ['Natural smoke ventilation (AOV)', 'Mechanical smoke control', 'Smoke and heat exhaust ventilation (SHEV)', 'Mixed natural and mechanical', 'Other'];
export const STANDARDS = ['BS 7346-8:2013', 'BS EN 12101-2', 'BS EN 12101-10', 'BS 9991', 'BS 9999'];
export const PREMISES_TYPES = ['Block of flats: communal areas', 'Flat / Apartment', 'House in multiple occupation (HMO)', 'Student accommodation', 'Sheltered / supported housing', 'Commercial office', 'Retail / shop', 'Car park', 'Hotel', 'School / college', 'Hospital / healthcare', 'Care home', 'Warehouse / industrial', 'Mixed use', 'Other'];

// Checklist items: [id, wording, scope]. scope 'annual' = only at an annual, special or condition-report visit;
// a 6-monthly visit prints N/A for it.
export const SERVICE_CHECKS = [
  ['A. Control Panel & Indication', [
    ['a1', 'Panel shows normal; indicators and lamp test correct', 'all'],
    ['a2', 'Fault indication works; fault log and event log reviewed', 'all'],
    ['a3', 'Panel enclosure secure and undamaged; locks not bypassed', 'all'],
    ['a4', 'Zone indicators and labels match the system schematic', 'all'],
    ['a5', 'Cause and effect programming still as designed', 'all'],
    ['a6', 'Remote indication or building management link works (if fitted)', 'all'],
    ['a7', 'Communications to linked panels or a monitoring centre work (if fitted)', 'all']
  ]],
  ['B. Power Supplies', [
    ['b1', 'Supply is dedicated and unswitched (not a switched fused spur)', 'all'],
    ['b2', 'No earth-leakage (RCD) device on the supply or distribution circuits', 'all'],
    ['b3', 'Mains removed: panel changes to battery and shows the fault', 'all'],
    ['b4', 'Batteries dated, within their age limit and correctly labelled', 'all'],
    ['b5', 'Batteries tested by an approved method; result under Readings', 'all'],
    ['b6', 'Fault monitoring works while running on battery', 'all'],
    ['b7', 'Battery charger output confirmed (charging voltage and current)', 'all'],
    ['b8', 'UPS, ATS or generator service report within 12 months (if fitted)', 'all']
  ]],
  ['C. Vents, Actuators & Linked Equipment', [
    ['c1', 'Every vent clear of obstruction, debris, vermin and tampering', 'all'],
    ['c2', 'Vents, frames, seals and fixings undamaged; no corrosion', 'all'],
    ['c3', 'Every vent opens fully, closes and resets; opening time recorded', 'all'],
    ['c4', 'Actuators, chains and linkages checked for wear and lubricated', 'all'],
    ['c5', 'Free area checked against the design', 'annual'],
    ['c6', 'Window vents above 1100 mm from the floor, or fall protection fitted', 'annual'],
    ['c7', 'Comfort or environmental ventilation functions isolated for the test, then restored', 'all'],
    ['c8', 'Smoke or fire dampers operate with the system (if fitted)', 'all'],
    ['c9', 'Fans or mechanical extract operate with the system (if fitted)', 'all']
  ]],
  ['D. Detection & Activation', [
    ['d1', 'Each smoke detector that controls a vent operates and opens the correct vent', 'all'],
    ['d2', 'Manual control points, if linked, operate the correct vents', 'all'],
    ['d3', 'Fire alarm interface: alarm signal gives the designed response', 'all'],
    ['d4', 'Vents on floors without a fire stay closed', 'all'],
    ['d5', 'Stair-head vent opens with the fire-floor vent', 'all'],
    ['d6', 'Detectors over 10 years old checked or replaced', 'annual']
  ]],
  ['E. Firefighter\'s Controls', [
    ['e1', 'Firefighter\'s switch operates: open, close and reset', 'all'],
    ['e2', 'Switches, covers and labels undamaged and legible', 'all']
  ]],
  ['F. Cables, Shafts & Installation', [
    ['f1', 'Cabling, containment and fixings secure and undamaged', 'all'],
    ['f2', 'Cable type still as designed (fire-resistant where required)', 'annual'],
    ['f3', 'Shaft clear of foreign services; doors, dampers and seals sound', 'annual'],
    ['f4', 'Shaft or duct cleaned in the last 12 months; certificate seen', 'annual'],
    ['f5', 'No unrecorded changes to the system or to the building around it', 'all']
  ]],
  ['G. Documents & Logbook', [
    ['g1', 'Logbook on site; entries up to date; this visit entered', 'all'],
    ['g2', 'Cause and effect, fire strategy and as-fitted drawings available', 'all'],
    ['g3', 'Previous defects and advisories reviewed; status recorded', 'all'],
    ['g4', 'Certificates for linked systems valid (electrical, fire alarm, sprinkler, access control)', 'annual'],
    ['g5', 'Risk assessment for this visit completed (isolation, access, weather)', 'annual']
  ]]
];

export const INSTALL_CHECKS = [
  ['A. Equipment', [
    ['i1', 'Equipment is the type in the design; CE or UKCA marks and declarations of performance seen', 'all'],
    ['i2', 'Vents and actuators fixed to the maker\'s instructions and free to move through full travel', 'all'],
    ['i3', 'Free area of each vent as designed', 'all'],
    ['i4', 'Control panel and firefighter\'s switch at the agreed position, accessible and labelled', 'all'],
    ['i5', 'Smoke detectors fitted in the common parts as designed, correct type and position', 'all']
  ]],
  ['B. Cables & Supply', [
    ['i6', 'Cable type and fire resistance as designed', 'all'],
    ['i7', 'Protected power circuit separate from other circuits and supported as designed', 'all'],
    ['i8', 'Supply dedicated and unswitched; no earth-leakage device on the AOV circuits', 'all'],
    ['i9', 'Containment, glands and fixings suitable; openings through fire-resisting construction sealed', 'all'],
    ['i10', 'Electrical installation certificate issued for the supply circuit (reference recorded)', 'all']
  ]],
  ['C. Shafts, Doors & Safety', [
    ['i11', 'Smoke shaft or duct built as designed; no foreign services in it', 'all'],
    ['i12', 'Shaft doors or dampers as designed', 'all'],
    ['i13', 'Window vents above 1100 mm from the floor, or fall protection fitted', 'all'],
    ['i14', 'Labels and identification on panel, vents, cables and switches', 'all']
  ]]
];

export const COMM_TESTS = [
  ['A. Panel & Power', [
    ['t1', 'Control panel operating correctly; indicators and lamp test correct', 'all'],
    ['t2', 'Mains supply correct at the panel; voltage recorded under Readings', 'all'],
    ['t3', 'Mains removed: panel changes to battery and every vent still operates', 'all'],
    ['t4', 'Battery charging verified; battery tested by an approved method (see Readings)', 'all'],
    ['t5', 'Fault monitoring: wiring, actuator, detector and power faults shown on the panel', 'all']
  ]],
  ['B. Vents & Actuators', [
    ['t6', 'Every vent opens fully on its own command; opening time recorded against design', 'all'],
    ['t7', 'Every vent closes and resets without damage', 'all'],
    ['t8', 'Actuator operation smooth, with no binding or unusual noise', 'all'],
    ['t9', 'Smoke or fire dampers operate (if fitted)', 'all'],
    ['t10', 'Fans or mechanical extract operate (if fitted)', 'all'],
    ['t11', 'Tests made with doors closed', 'all']
  ]],
  ['C. Activation', [
    ['t12', 'Each smoke detector gives the designed response', 'all'],
    ['t13', 'Fire-floor vent opens; vents on other floors stay closed', 'all'],
    ['t14', 'Stair-head vent opens with the fire-floor vent', 'all'],
    ['t15', 'Manual control points and firefighter\'s override: open, close and reset from every position', 'all'],
    ['t16', 'Fire alarm interface: alarm signal gives the designed response', 'all'],
    ['t17', 'Cause and effect checked against the design (see the cause and effect table)', 'all']
  ]],
  ['D. Indication & Communications', [
    ['t18', 'Visual indicators and remote indication (if fitted) correct', 'all'],
    ['t19', 'Communications to linked panels or a monitoring centre (if fitted)', 'all'],
    ['t20', 'Comfort ventilation functions (if fitted) do not delay fire operation', 'all']
  ]],
  ['E. Handover Condition', [
    ['t21', 'System reset to normal; panel shows no faults', 'all'],
    ['t22', 'Final operational test completed', 'all']
  ]]
];

export const HAND_DOCS = [
  ['drawings', 'As-fitted drawings'], ['om', 'Operating and maintenance instructions'], ['ce', 'Cause and effect chart'],
  ['cables', 'Cable schedule'], ['data', 'Equipment data sheets and declarations of performance'], ['certs', 'Design, installation and commissioning certificates'],
  ['eic', 'Electrical installation certificate for the supply circuit'], ['logbook', 'System logbook, with the commissioning entry made'],
  ['training', 'Demonstration of the system and instruction of the Responsible Person']
];

export const INTERFACES = [
  ['if_fire', 'Fire detection and alarm system'], ['if_door', 'Door hold-open devices and door releases'],
  ['if_damper', 'Smoke and fire dampers'], ['if_mech', 'Mechanical smoke extract or pressurisation (not covered)'],
  ['if_access', 'Access control and final exit release'], ['if_bms', 'Remote monitoring or building management system']
];
export const IF_STATES = ['Tested OK', 'Fault Found', 'Not Tested', 'None fitted'];

// The first rows of the cause and effect table: what operates, and what should happen
export const CE_DEFAULTS = [
  ['Smoke detector in the common parts', 'The vents for that zone open; vents on other floors stay closed'],
  ['Manual call point or AOV switch', 'The vents for that zone open'],
  ['Fire alarm interface signal', 'The designed response, as in the cause and effect chart'],
  ['Firefighter\'s override switch', 'Open, close and reset work from the switch'],
  ['Mains power failure', 'The panel changes to battery; the vents still operate; a fault shows'],
  ['System reset', 'The panel returns to normal and shows no faults']
];

export const VENT_TYPES = ['Window vent', 'Roof vent', 'Louvre vent', 'Smoke shaft vent', 'Stair-head vent', 'Facade vent', 'Damper', 'Other'];
export const RESULTS = ['PASS', 'FAIL', 'ADVISORY', 'N/A'];

// Defect severity, as this business has always written it, and what each means for the result
export const SEVERITIES = [
  ['Critical', 'Immediate risk or the system is out of action'],
  ['Major', 'Remedial action is required'],
  ['Minor', 'Fix at the next visit'],
  ['Advisory', 'A recommendation']
];
export const DEFECT_STATUSES = ['Open', 'Quoted', 'Booked', 'Fixed on site', 'Closed'];
export const OUTSTANDING_STATUSES = ['Open', 'In progress', 'Booked', 'Complete'];

// Result words for each form
export const OUTCOMES = {
  'AOV.1': [['SATISFACTORY', 'Satisfactory: installed, commissioned and handed over'], ['OUTSTANDING', 'Satisfactory with outstanding work: items listed'], ['UNSATISFACTORY', 'Not satisfactory: not accepted']],
  'AOV.2': [['PASS', 'Pass: all items tested met the requirements'], ['PASS WITH ADVISORIES', 'Pass with advisories: working, action needed within 12 months'], ['FAIL', 'Fail: required performance not met, fail notice issued']],
  'AOV.3': [['PASS', 'Pass: all items tested met the requirements'], ['PASS WITH ADVISORIES', 'Pass with advisories: working, action needed within 12 months'], ['FAIL', 'Fail: required performance not met, fail notice issued']]
};
export const ISSUED_OUTCOMES = ['PASS', 'PASS WITH ADVISORIES', 'FAIL', 'SATISFACTORY', 'OUTSTANDING', 'UNSATISFACTORY'];

const has = v => v !== undefined && v !== null && String(v).trim() !== '';
const settled = d => d.status === 'Fixed on site' || d.status === 'Closed';

// What the recorded results add up to: the wizard offers this as the result, and asks for a reason if the engineer picks a better one
export function suggestOutcome(r) {
  const install = r.certType === 'AOV.1';
  const results = [];
  (r.vents || []).forEach(v => results.push(v.result));
  (r.equipment || []).forEach(e => results.push(e.result));
  (r.ceTests || []).forEach(c => results.push(c.result));
  const sets = install ? [r.installChecks, r.commChecks] : [r.checks];
  sets.forEach(s => Object.keys(s || {}).forEach(k => results.push(s[k])));
  if (has(r.readings && r.readings.batteryResult)) results.push(String(r.readings.batteryResult).toUpperCase() === 'FAIL' ? 'FAIL' : 'PASS');
  const defects = (r.defects || []).filter(d => !settled(d));
  const worst = defects.some(d => d.severity === 'Critical' || d.severity === 'Major');
  const small = defects.some(d => d.severity === 'Minor' || d.severity === 'Advisory');
  const anyFail = results.includes('FAIL') || worst;
  const outstanding = (r.outstandingItems || []).some(o => o.status !== 'Complete' && (has(o.description) || has(o.notes)));
  if (install) return anyFail ? 'UNSATISFACTORY' : (outstanding || results.includes('ADVISORY') || small) ? 'OUTSTANDING' : 'SATISFACTORY';
  return anyFail ? 'FAIL' : (results.includes('ADVISORY') || small) ? 'PASS WITH ADVISORIES' : 'PASS';
}
export function isFailOutcome(o) { return o === 'FAIL' || o === 'UNSATISFACTORY'; }
export function isGoodOutcome(o) { return o === 'PASS' || o === 'SATISFACTORY'; }

// Anything the certificate would print as "Not recorded", worded as a warning for the engineer before the certificate is issued
export function missingItems(r) {
  const out = [];
  const need = (v, what) => { if (!has(v)) out.push(what); };
  need(r.clientName, 'the client name');
  need(r.premAddr1, 'the premises address');
  need(r.premPostcode, 'the premises postcode');
  need(r.sysType, 'the system type');
  need(r.panelMake, 'the control panel make');
  if (!(r.vents || []).length) out.push('at least one vent');
  const rd = r.readings || {};
  if (!has(rd.batteryV) && !has(rd.floatV)) out.push('the battery voltage');
  if (!has(rd.batteryResult)) out.push('the battery result (pass or fail)');
  if (r.certType === 'AOV.1') { need(r.designRef, 'the design reference'); }
  return out;
}

// A fail result needs a note (soft rule: the wizard warns, it does not stop issuing)
export function failsWithoutNote(r) {
  const out = [];
  const note = (map, id) => has(map && map[id]);
  const sets = r.certType === 'AOV.1' ? [r.installChecks, r.commChecks] : [r.checks];
  sets.forEach(s => Object.keys(s || {}).forEach(k => { if (s[k] === 'FAIL' && !note(r.checkNotes, k)) out.push('check ' + k.toUpperCase()); }));
  (r.vents || []).forEach((v, i) => { if (v.result === 'FAIL' && !has(v.note)) out.push('vent ' + (i + 1)); });
  (r.ceTests || []).forEach((c, i) => { if (c.result === 'FAIL' && !has(c.note) && !has(c.actual)) out.push('cause and effect row ' + (i + 1)); });
  return out;
}
