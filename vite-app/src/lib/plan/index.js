// ============================================================
//  plan/index.js: what the certificates use. Loaded only when a certificate has plans (see lib/plan-bridge.js).
//
//  A certificate keeps small references to its plans: rec.plans = [{ pid, rid, rev, sheet, zone, layers, cov }], and
//  rec.planV = 1. prepare() loads those revisions and draws their pictures (the pictures are never stored in the
//  certificate); sheetsHtml() then lays the pages out. The pages are added after the certificate's own pages, so a
//  certificate without plans prints exactly as before.
// ============================================================
import { cleanDoc, isNumbered, isPanel, ALL_LAYERS, mmPerM, SYMBOLS } from './model.js';
import { getRevision, getImage, freezeRevision } from './store.js';
import { loadImage, prepareBg, renderPic, zoneFrame, ZONE_FRAME_MM } from './render.js';
import { legendRows, zoneRows } from './legend.js';
import { planPagesHtml, layersObj, zoneCols, summaryPageCount } from './pages.js';

export const PLAN_V = 1;
// What a sheet shows by default, by system
export const PRESETS = { fire: ['fire', 'wiring', 'notes'], aov: ['aov', 'wiring', 'notes'] };

export class PlanLoadError extends Error {}

// ── The certificate's device list, as the plans need it ──────────────────────
// Fire: the Devices step list. AOV: the vents list. Row n of the list is marker n on the plan.
export function scheduleOf(rec, system) {
  const list = (system === 'aov' ? rec && rec.vents : rec && rec.detectors) || [];
  return list.map((d, i) => ({ no: i + 1, type: String(d.type || ''), location: String(d.location || ''), zone: String(d.zone || ''), skip: d.action === 'Taken out' }));
}

const SHOWS = { smoke: 'detectors', heat: 'detectors', multi: 'detectors', mcp: 'call points', sounder: 'sounders', beacon: 'sounders', cie: 'control panel', repeater: 'repeater panel', iface: 'interface units',
  vent: 'AOV vents', aovp: 'AOV control panel', ffs: 'firefighters\u2019 switch', aovsw: 'AOV switches', cu: 'power supplies', db: 'power supplies', iso: 'isolators', riser: 'risers', emlight: 'emergency lighting', exitsign: 'emergency lighting', fdoor: 'fire doors' };
function showsOf(doc, layers) {
  const L = layersObj(layers), out = [];
  const add = w => { if (w && !out.includes(w)) out.push(w); };
  legendRows(doc, { layers: L }).forEach(r => { if (r.icon.t === 'sym') add(SHOWS[r.icon.k]); });
  if (legendRows(doc, { layers: L }).some(r => r.icon.t === 'cab')) add('cables');
  const s = out.join(', ');
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : 'Drawing';
}

// The four checks printed on the summary page (and shown in the wizard before the certificate is issued)
export function checksFor(docs, rec, system) {
  const schedule = scheduleOf(rec, system), have = new Set(schedule.map(r => r.no));
  const markers = [];
  docs.forEach(d => d.objs.forEach(o => { if (isNumbered(o) && o.num) markers.push(o.num); }));
  const unique = new Set(markers);
  const strays = [...unique].filter(n => !have.has(n));
  const missing = schedule.filter(r => !r.skip && !unique.has(r.no));
  const dups = markers.length - unique.size;
  const unscaled = docs.filter(d => !mmPerM(d)).length;
  return [
    ['Every device number on a plan is in the device list', !strays.length, strays.length ? 'not in the list: ' + strays.slice(0, 6).join(', ') : unique.size + ' of ' + unique.size],
    ['Every device in the list is on a plan', !missing.length, missing.length ? missing.length + ' not marked yet' : schedule.filter(r => !r.skip).length + ' of ' + schedule.filter(r => !r.skip).length],
    ['Each device number is used once', !dups, dups ? dups + ' used twice' : 'no repeats'],
    ['A scale is set on each plan', !unscaled, docs.length - unscaled + ' of ' + docs.length],
  ];
}

// Whether the plans match the device list, for the card in the wizard and for the moment of issuing.
// block: words when a marker number is not in the list (the certificate must not be issued like that); warn: softer problems.
export async function issuesFor(rec, system) {
  const docs = [], notes = [];
  for (const att of rec.plans || []) {
    const r = await getRevision(att.rid);
    if (!r) throw new PlanLoadError('A floor plan on this certificate is not on this device, and there is no signal to fetch it. Connect once, then try again.');
    const doc = cleanDoc(r.doc);
    if (att.sheet !== false) docs.push(doc);
    // for information only: the zone plan is made to stand next to the panel, so it wants the panel marked
    if (att.zone && doc.objs.some(o => o.t === 'zone') && !doc.objs.some(isPanel)) notes.push('The control panel is not marked on \u201c' + (att.title || doc.title || 'this plan') + '\u201d, so its zone plan cannot show where you are standing. Place the ' + (system === 'aov' ? 'AOV control panel' : 'fire alarm panel (CIE)') + ' on the plan to add it.');
  }
  const checks = checksFor(docs, rec, system);
  return {
    checks, notes,
    block: checks[0][1] ? '' : 'A device number on a floor plan is not in the device list (' + checks[0][2] + ')',
    warn: checks.slice(1).filter(c => !c[1]).map(c => c[0] + ': ' + c[2]),
  };
}

// The certificate is issued: each revision it uses is frozen for good, so it always reprints with the plan it was issued with
export async function freezeAll(rec) {
  for (const att of rec.plans || []) {
    const r = await freezeRevision(att.rid);
    if (r && r.rev) att.rev = r.rev;
  }
}

// ── Preparing a certificate's plans ────────────────────────────────────────
const prepared = new Map();
const keyOf = rec => JSON.stringify((rec.plans || []).map(a => [a.rid, !!a.sheet, !!a.zone, a.layers || [], !!a.cov]));

async function fontsReady() {
  if (!document.fonts) return;
  await Promise.all(['400', '600', '700', '900'].map(w => document.fonts.load(w + ' 12px Inter').catch(() => {})));
}

export async function prepare(rec, system = 'fire') {
  const key = keyOf(rec);
  if (prepared.has(key)) return;
  await fontsReady();
  const items = [];
  for (const att of rec.plans) {
    const rev = await getRevision(att.rid);
    if (!rev) throw new PlanLoadError('A floor plan on this certificate is not on this device, and there is no signal to fetch it. Connect once, then try again.');
    const doc = cleanDoc(rev.doc);
    let bg = null;
    if (doc.bg) {
      const data = await getImage(doc.bg.src);
      if (!data) throw new PlanLoadError('The drawing under a floor plan is not on this device, and there is no signal to fetch it. Connect once, then try again.');
      bg = prepareBg(await loadImage(data), doc.bg);
    }
    items.push({ att, rev, doc, bg });
  }
  const list = [];
  items.filter(i => i.att.sheet !== false).forEach(i => {
    const layers = i.att.layers && i.att.layers.length ? i.att.layers : PRESETS[system], L = layersObj(layers), cov = !!i.att.cov;
    list.push({ kind: 'sheet', att: { ...i.att, layers }, doc: i.doc, pic: renderPic(i.doc, { bg: i.bg, layers: L, coverage: cov }), rows: legendRows(i.doc, { layers: L, coverage: cov }), rev: i.rev.rev, shows: showsOf(i.doc, layers) });
  });
  // the zone plan: up to three floors on a page
  const zoned = items.filter(i => i.att.zone && i.doc.objs.some(o => o.t === 'zone'));
  for (let at = 0; at < zoned.length; at += 3) {
    const part = zoned.slice(at, at + 3);
    const rows = [], seen = new Set();
    part.forEach(i => zoneRows(i.doc).forEach(r => { if (!seen.has(r.icon.z)) { seen.add(r.icon.z); rows.push(r); } }));
    rows.sort((a, b) => a.icon.z - b.icon.z);
    const frame = ZONE_FRAME_MM(part.length, Math.ceil(rows.length / zoneCols(rows.length)));
    const frames = part.map(i => zoneFrame(i.doc, frame, { bg: i.bg }));
    const panel = part.map(i => i.doc).find(d => d.objs.some(isPanel));
    list.push({ kind: 'zone', att: { ...part[0].att }, frames, rows, rev: Math.max(...part.map(i => i.rev.rev)), shows: 'Zones, and where the panel is', panelText: panel ? 'Control panel marked on the plan' : '', scaleNote: 'Not to scale.' });
  }
  prepared.set(key, { list, checks: checksFor(items.filter(i => i.att.sheet !== false).map(i => i.doc), rec, system) });
}

// The pages, as HTML to add after the certificate's own pages. host: { ref, date, client, address, engineer, company, logo, status, system }
export function sheetsHtml(rec, host) {
  const got = prepared.get(keyOf(rec));
  if (!got) throw new PlanLoadError('The floor plans were not prepared');
  return planPagesHtml(host, got.list, got.checks);
}

// A hint for the certificate: how many pages the plans add (the summary page or pages, each sheet, each zone plan)
export function pageCount(rec) { const got = prepared.get(keyOf(rec)); return got ? summaryPageCount(got.list.length) + got.list.length : 0; }

export { ALL_LAYERS, SYMBOLS };
