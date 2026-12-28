import { sb } from './supabase.js';
import { state } from './state.js';
import { keepCopy, hasSignIn, removeListCopies } from './device-data.js';

// The settings certificates use, saved on this device for when the server cannot be asked. Only these:
// app_config also holds API keys, which must not be stored here. A new certificate setting goes in this
// list, or certificates made with no signal will not have it. Certificate numbering is left out, as a
// number is only ever chosen from a successful read.
const KEPT = [
  'company_name', 'company_address', 'company_phone', 'company_tel', 'company_email',
  'default_engineer', 'niceic_no', 'niceic_scheme_no',
  'email_fallback', 'email_cc', 'email_bcc', 'email_from', 'email_from_name', 'email_subject_tmpl',

  'pat_co_name', 'pat_co_address', 'pat_co_phone', 'pat_co_email', 'pat_co_website', 'pat_co_vat', 'pat_co_regno',
  'pat_cert_title', 'pat_reg_text', 'pat_cop', 'pat_cert_notes', 'pat_accred', 'pat_sig_label',
  'pat_hdr_color', 'pat_hdr_text', 'pat_row_color', 'pat_coname_size', 'pat_cotype_size', 'pat_td_font',
  'pat_period', 'pat_default_engineer', 'pat_default_instrument', 'pat_default_result',

  'gas_co_name', 'gas_co_address', 'gas_co_postcode', 'gas_co_phone', 'gas_co_email', 'gas_co_website',
  'gas_safe_no', 'gas_licence', 'gas_default_engineer', 'gas_client_email_default',

  'el_co_name', 'el_co_addr1', 'el_co_addr2', 'el_co_addr3', 'el_co_postcode', 'el_co_phone', 'el_co_email',
  'el_co_website', 'el_coname_size', 'el_body', 'el_enrol_no', 'el_engineer', 'el_position',
  'el_client_email_default', 'el_inst1_brand', 'el_inst1_model', 'el_inst2_brand', 'el_inst2_model',

  'fire_co_name', 'fire_co_address', 'fire_co_postcode', 'fire_co_phone', 'fire_co_email', 'fire_niceic_scheme_no',
  'fire_default_engineer', 'fa_engineer', 'fa_engineer_qual', 'fa_engineer_reg_no', 'fa_bafe_reg_no',
  'fa_liability_statement', 'fire_co_sub', 'fire_co_website',

  // AOV (smoke ventilation): company, engineer and scheme details, from Settings → AOV Panel
  'aov_co_name', 'aov_co_sub', 'aov_engineer', 'aov_position', 'aov_engineer_qual', 'aov_engineer_reg_no',
  'aov_body', 'aov_enrol_no', 'aov_co_address', 'aov_co_postcode', 'aov_co_phone', 'aov_co_email', 'aov_co_website',
  'aov_liability_statement', 'aov_inst1_brand', 'aov_inst1_model', 'aov_inst2_brand', 'aov_inst2_model',
  'aov_client_email_default', 'aov_auto_email',

  // Floor plans: whether coverage circles are ticked on a new certificate
  'plan_cov_default',

  // Logos and signatures last: they are large
  'pat_logo_data', 'pat_logo2_data', 'pat_logo3_data', 'pat_sig_data',
  'gas_logo_data', 'gas_engg_sig_data',
  'el_logo_data', 'el_body_logo_data', 'el_sig_data',
  'fire_logo_data', 'fire_niceic_logo', 'fire_engg_sig_data',
  'aov_logo_data', 'aov_body_logo_data', 'aov_engg_sig_data',
];
const SAVED_AS = '_cache_setting_';

// One entry for each setting, so a picture that does not fit cannot take the company details with it
export function keepSetting(key) {
  if (!KEPT.includes(key)) return;
  const slot = SAVED_AS + key, value = state.appSettings[key];
  try { localStorage.removeItem(slot); } catch {}   // an older value must not outlive this one
  if (value === undefined) return;
  keepCopy(slot, value);
  if (hasSignIn() && localStorage.getItem(slot) === null) {
    // No room left. Certificates need this more than the saved lists, which are saved again when next opened
    removeListCopies();
    keepCopy(slot, value);
  }
}

// Puts the saved copy in place until the server answers. settingsLoaded stays false, so the Settings
// forms cannot be saved from it.
export function applySavedSettings() {
  if (state.settingsLoaded) return;
  const saved = {};
  for (const key of KEPT) {
    try {
      const value = localStorage.getItem(SAVED_AS + key);
      if (value !== null) saved[key] = JSON.parse(value);
    } catch {}
  }
  if (Object.keys(saved).length) state.appSettings = saved;
}

export async function loadAppSettings() {
  const { data, error } = await sb.from('app_config').select('key,value');
  if (error) {
    applySavedSettings();   // otherwise keep what was loaded before
    return false;
  }
  state.appSettings = {};
  data.forEach(r => (state.appSettings[r.key] = r.value));
  state.settingsLoaded = true;
  if (data.length) KEPT.forEach(keepSetting);   // nothing at all means this account may not read them
  return true;
}

export function getSetting(key, def = '') {
  return state.appSettings[key] ?? def;
}

export async function upsertSetting(key, value) {
  const { error } = await sb.from('app_config').upsert(
    { key, value, updated_at: new Date().toISOString() },
    { onConflict: 'key' }
  );
  state.appSettings[key] = value;
  if (!error) keepSetting(key);
}
