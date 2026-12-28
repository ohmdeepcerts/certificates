// ============================================================
//  plan-card.js: the "Floor plans" card on the Devices step of a certificate (Fire FA.3, FA.4, FA.5 and FA.6, and the three AOV certificates).
//
//  Small and always loaded. The plans themselves are only loaded when someone uses them (see plan-bridge.js).
//  A certificate keeps small references to its plans in rec.plans (see plan/index.js); the card edits that list.
//  prefix: 'fire' or 'aov', the start of the names of the wizard's functions the buttons call (firePlansOpen, ...).
// ============================================================
import { esc, toast } from './utils.js';
import { getSetting } from './settings.js';
import { hasPlans, isPartialList, openPlanManager, planIssues } from './plan-bridge.js';

const OPTS = [['sheet', 'Plan sheet'], ['zone', 'Zone plan'], ['cov', 'Coverage circles']];
const isOn = (a, key) => key === 'sheet' ? a.sheet !== false : !!a[key];
// vents have no coverage circles, so an AOV certificate is not offered them
const optsFor = prefix => prefix === 'aov' ? OPTS.filter(o => o[0] !== 'cov') : OPTS;

export function plansCardHtml(rec, prefix) {
  const list = hasPlans(rec) ? rec.plans : [];
  let h = '<div id="plans-card" style="background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:14px 16px;margin:16px 0">';
  h += '<div style="font-size:12px;font-weight:700;letter-spacing:.06em;color:var(--muted);margin-bottom:6px"><i class="fa-solid fa-draw-polygon" style="margin-right:5px"></i>FLOOR PLANS <span style="font-weight:400">(optional)</span></div>';
  if (!list.length) h += '<div style="font-size:13px;color:var(--muted);line-height:1.5;margin-bottom:10px">Mark the devices, cables and panel on a floor plan and print it with this certificate. A property can have several plans, one for each floor or area.</div>';
  list.forEach((a, i) => {
    h += '<div style="border-top:1px solid var(--border);padding:10px 0"><div style="font-weight:700;font-size:14px">' + esc(a.title || 'Floor plan') + ' <span style="font-weight:400;color:var(--muted);font-size:12px">revision ' + esc(a.rev) + '</span></div>';
    h += '<div class="chip-row" style="margin:8px 0">' + optsFor(prefix).map(o => '<button type="button" class="chip' + (isOn(a, o[0]) ? ' on' : '') + '" onclick="' + prefix + 'PlansOpt(' + i + ',\'' + o[0] + '\')">' + o[1] + '</button>').join('') + '</div>';
    h += '<button type="button" class="btn-sm" onclick="' + prefix + 'PlansRemove(' + i + ')"><i class="fa-solid fa-xmark"></i> Take off this certificate</button></div>';
  });
  if (list.length) h += '<div id="plan-status" style="margin:2px 0 10px"></div>';
  if (isPartialList(rec)) h += '<div style="font-size:12.5px;color:var(--muted);line-height:1.5;margin-bottom:10px">Devices on the plan that are not in the list above can be marked without a number: only numbered devices are checked against the list.</div>';
  h += '<button type="button" class="btn-sm" onclick="' + prefix + 'PlansOpen()"><i class="fa-solid fa-draw-polygon"></i> ' + (list.length ? 'Add, choose or mark up plans' : 'Add or choose a floor plan') + '</button>';
  return h + '</div>';
}

// What each plan prints, for the Review step: "Ground floor (revision 1): plan sheet, zone plan"
export function plansSummaryHtml(rec, prefix) {
  if (!hasPlans(rec)) return '';
  return rec.plans.map(a => {
    const bits = optsFor(prefix).filter(o => isOn(a, o[0])).map(o => o[1].toLowerCase());
    return esc(a.title || 'Floor plan') + ' (revision ' + esc(a.rev) + '): ' + (bits.length ? esc(bits.join(', ')) : 'nothing printed');
  }).join('<br>');
}

// Opens the list of the property's plans, to tick, add and mark up. where: { addr1, postcode, address }
export async function plansOpen(rec, system, where, rerender) {
  if (!(where.addr1 || '').trim()) { toast('Enter the premises address first (the Premises step). Plans are kept with the property.', 'error'); return; }
  const defaults = { cov: system !== 'aov' && getSetting('plan_cov_default', '') === 'yes' };
  let res;
  try { res = await openPlanManager({ addr1: where.addr1, postcode: where.postcode, address: where.address, system, rec, attached: rec.plans || [], pick: true, defaults }); }
  catch (e) { console.warn('Plans: could not open', e); toast('The floor plans could not be opened: ' + ((e && e.message) || 'try again'), 'error'); return; }
  if (!res || !res.changed) return;
  if (res.attached.length) { rec.plans = res.attached; rec.planV = 1; } else { delete rec.plans; delete rec.planV; }
  rerender();
}

export function plansOpt(rec, i, key, rerender) {
  const a = hasPlans(rec) && rec.plans[i]; if (!a) return;
  a[key] = !isOn(a, key);
  if (key === 'zone') a.zoneSet = true;
  rerender();
}

export function plansRemove(rec, i, rerender) {
  if (!hasPlans(rec)) return;
  rec.plans.splice(i, 1);
  if (!rec.plans.length) { delete rec.plans; delete rec.planV; }
  rerender();
}

// Fills the "does the plan match the device list" lines under the plans (called after the step is drawn)
export async function plansStatus(rec, system) {
  const el = document.getElementById('plan-status');
  if (!el || !hasPlans(rec)) return;
  try {
    const r = await planIssues(rec, system);
    el.innerHTML = r.checks.map(c => '<div style="font-size:12.5px;display:flex;gap:6px;margin:2px 0;color:' + (c[1] ? '#166534' : '#b45309') + '"><span>' + (c[1] ? '\u2713' : '!') + '</span><span>' + esc(c[0]) + ' <span style="color:var(--muted)">(' + esc(c[2]) + ')</span></span></div>').join('')
      + (r.notes || []).map(t => '<div style="font-size:12.5px;display:flex;gap:6px;margin:2px 0;color:var(--muted)"><span>i</span><span>' + esc(t) + '</span></div>').join('');
  } catch (e) {
    el.innerHTML = '<div style="font-size:12px;color:var(--muted)">The plans are not on this device yet, so they cannot be checked. Connect once to get them.</div>';
  }
}
