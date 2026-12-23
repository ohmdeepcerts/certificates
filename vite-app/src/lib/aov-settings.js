// The AOV (smoke ventilation) certificates take every company and engineer detail from Settings → AOV Panel.
// Nothing about the company or the engineer is written into the program.
//
// Until the AOV page has been saved once, each box starts from the Fire Alarm and Emergency Lighting details
// (the same company, engineer, post, address and scheme number), so the page opens already filled in. Once it has
// been saved, its own values are used, even where one is left empty on purpose (an empty scheme number prints no
// scheme number, an empty badge prints no badge).
import { state } from './state.js';
import { getSetting } from './settings.js';

const text = v => (v === undefined || v === null) ? '' : String(v);
const filled = v => text(v).trim() !== '';

// Setting (without the aov_ at the front) → the settings it starts from, in order
const START_FROM = {
  co_name: ['fire_co_name', 'el_co_name', 'company_name'],
  co_sub: ['fire_co_sub'],
  engineer: ['fire_default_engineer', 'el_engineer', 'fa_engineer', 'default_engineer'],
  position: ['el_position'],
  engineer_qual: ['fa_engineer_qual'],
  engineer_reg_no: ['fa_engineer_reg_no'],
  body: ['el_body'],
  enrol_no: ['fire_niceic_scheme_no', 'el_enrol_no', 'niceic_scheme_no', 'niceic_no'],
  co_postcode: ['fire_co_postcode', 'el_co_postcode'],
  co_phone: ['fire_co_phone', 'el_co_phone', 'company_phone', 'company_tel'],
  co_email: ['fire_co_email', 'el_co_email', 'company_email'],
  co_website: ['fire_co_website', 'el_co_website'],
  liability_statement: ['fa_liability_statement'],
  logo_data: ['fire_logo_data', 'el_logo_data', 'pat_logo_data'],
  body_logo_data: ['fire_niceic_logo', 'el_body_logo_data'],
  engg_sig_data: ['fire_engg_sig_data', 'el_sig_data'],
  inst1_brand: ['el_inst1_brand'], inst1_model: ['el_inst1_model'],
  inst2_brand: ['el_inst2_brand'], inst2_model: ['el_inst2_model'],
};

// Every AOV setting. Listed here so Settings, the saved copy kept for no signal, and the certificates agree.
export const AOV_TEXT_KEYS = [
  'co_name', 'co_sub', 'engineer', 'position', 'engineer_qual', 'engineer_reg_no', 'body', 'enrol_no',
  'co_address', 'co_postcode', 'co_phone', 'co_email', 'co_website', 'liability_statement',
  'inst1_brand', 'inst1_model', 'inst2_brand', 'inst2_model', 'client_email_default',
];
export const AOV_IMAGE_KEYS = ['logo_data', 'body_logo_data', 'engg_sig_data'];

export const AOV_SAVED_KEYS = [
  ...AOV_TEXT_KEYS.map(k => 'aov_' + k),
  'aov_ref_prefix', 'aov_ref_start', 'aov_auto_email',
];
export const AOV_SAVED_IMAGE_KEYS = AOV_IMAGE_KEYS.map(k => 'aov_' + k);

// The address starts from the Fire one, or the three Emergency Lighting lines put together
function startAddress() {
  const fire = getSetting('fire_co_address', '');
  if (filled(fire)) return text(fire);
  return ['el_co_addr1', 'el_co_addr2', 'el_co_addr3'].map(k => text(getSetting(k, '')).trim()).filter(Boolean).join(', ');
}

// One AOV setting: its own value if the AOV page has ever been saved with it, otherwise where it starts from
export function aovSetting(key) {
  const own = 'aov_' + key;
  const saved = state.appSettings[own];
  if (saved !== undefined && saved !== null) return text(saved);
  if (key === 'co_address') return startAddress();
  for (const from of START_FROM[key] || []) {
    const v = getSetting(from, '');
    if (filled(v)) return text(v);
  }
  return '';
}

// Auto-email on issue: on unless switched off here (the same as Fire and Emergency Lighting, which always send
// when there is an address)
export function aovAutoEmailOn() {
  return String(getSetting('aov_auto_email', 'on')).toLowerCase() !== 'off';
}

// Everything the certificate header, the contractor box and the sign-off need, in one go
export function aovCompany() {
  const addr = aovSetting('co_address').trim();
  const pc = aovSetting('co_postcode').trim();
  const body = aovSetting('body').trim();
  const no = aovSetting('enrol_no').trim();
  return {
    name: aovSetting('co_name'),
    sub: aovSetting('co_sub'),
    engineer: aovSetting('engineer'),
    position: aovSetting('position'),
    qual: aovSetting('engineer_qual'),
    regNo: aovSetting('engineer_reg_no'),
    body, enrolNo: no,
    address: addr, postcode: pc,
    fullAddress: addr && pc && !addr.toUpperCase().includes(pc.toUpperCase()) ? addr + ', ' + pc : (addr || pc),
    phone: aovSetting('co_phone'),
    email: aovSetting('co_email'),
    website: aovSetting('co_website'),
    liability: aovSetting('liability_statement'),
    logo: aovSetting('logo_data'),
    badge: aovSetting('body_logo_data'),
    signature: aovSetting('engg_sig_data'),
    instruments: [
      { make: aovSetting('inst1_brand'), model: aovSetting('inst1_model') },
      { make: aovSetting('inst2_brand'), model: aovSetting('inst2_model') },
    ].filter(i => filled(i.make) || filled(i.model)),
    clientEmailDefault: aovSetting('client_email_default'),
  };
}

// Reference numbers: prefix and first number, as for the other certificate types
export function aovRefSettings() {
  return {
    prefix: (getSetting('aov_ref_prefix', 'AOV') || 'AOV').toUpperCase(),
    startN: parseInt(getSetting('aov_ref_start', '1001')) || 1001,
  };
}
