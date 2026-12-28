// ============================================================
//  plan-bridge.js: the one door between the certificates and the floor plans.
//
//  The floor plan code is large, so it is only loaded when a certificate has plans. A certificate with none never
//  touches it, and prints exactly as it did before plans existed.
//
//  Use, in a certificate that has a place for plans:
//      const withPlans = await planPrep(rec, 'fire', onScreen);   // before the page is built (loads and draws the plans)
//      html += withPlans ? planSheets(rec, host) : '';            // while it is built
//  rec.plans: the certificate's small references to its plans (see plan/index.js).
// ============================================================
import { toast } from './utils.js';

let _impl = null;

export const hasPlans = rec => !!(rec && Array.isArray(rec.plans) && rec.plans.length);

// FA.4, FA.5 and FA.6 list only the devices that were tested or worked on, not every device of the system. On those, a device is placed on a plan
// without a number unless the engineer taps its row in the list (see plan/editor.js). Every other certificate numbers its plans from its list.
export const isPartialList = rec => !!rec && (rec.certType === 'FA.4' || rec.certType === 'FA.5' || rec.certType === 'FA.6');

// Loads and draws the plans of a certificate. Throws a PlanLoadError (with words to show) if one cannot be had.
export async function preparePlans(rec, system) {
  if (!hasPlans(rec)) return;
  _impl = await import('./plan/index.js');
  await _impl.prepare(rec, system);
}

// The step every certificate takes before it builds its page: draws the plans. Returns whether the page should include them.
// On a screen a plan that cannot be had is left out, with a note; a PDF is never made without a plan the certificate has.
export async function planPrep(rec, system, forScreen) {
  if (!hasPlans(rec)) return false;
  try { await preparePlans(rec, system); return true; }
  catch (e) {
    if (!forScreen) throw e;
    toast((e && e.message) || 'The floor plans could not be loaded.', 'error', 9000);
    return false;
  }
}

// The plan pages as HTML. host: { ref, date, client, address, engineer, company, logo, status, system }
export function planSheets(rec, host) {
  if (!hasPlans(rec)) return '';
  if (!_impl) throw new Error('The floor plans were not prepared before the certificate was built');
  return _impl.sheetsHtml(rec, host);
}

// The list of a property's plans (choose, add, mark up, rename, delete). Loaded only when someone opens it.
// opts: { addr1, postcode, address, system, rec, attached, pick, defaults, library } -> { attached, changed }
export async function openPlanManager(opts) {
  const m = await import('./plan/manager.js');
  return m.openPlanManager(opts);
}

// Whether the floor plans match the certificate's device list: { checks, block, warn } (block: words that stop the certificate being issued)
export async function planIssues(rec, system) {
  if (!hasPlans(rec)) return { checks: [], block: '', warn: [] };
  const m = await import('./plan/index.js');
  return m.issuesFor(rec, system);
}

// The certificate is being issued: the plan revisions it uses can no longer change
export async function freezePlans(rec) {
  if (!hasPlans(rec)) return;
  const m = await import('./plan/index.js');
  await m.freezeAll(rec);
}
