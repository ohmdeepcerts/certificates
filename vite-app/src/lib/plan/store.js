// ============================================================
//  plan/store.js: where plans are kept.
//
//  Every change is written to this device first (idb.js), and queued to upload (the same "waiting to upload" queue the
//  certificates use), so a plan can be drawn with no signal and nothing is lost. Reading asks this device first and
//  the server second. A plan belongs to a property (its key, from the first address line and the postcode); a plan
//  has revisions: the newest is a draft the engineer can change, and a revision that a certificate was issued with
//  is frozen for good (a change then starts the next revision), so a certificate always reprints with the plan it
//  was issued with.
// ============================================================
import { sb, hasSignIn } from '../supabase.js';
import { state } from '../state.js';
import { idbEnqueue, idbPatchById, syncQueue, isSyncing } from '../offline.js';
import * as idb from './idb.js';
import { cleanDoc, copyDoc } from './model.js';

// ── Small things ───────────────────────────────────────────────────────────
export function uuid() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, x => x.toString(16).padStart(2, '0'));
  return [h.slice(0, 4), h.slice(4, 6), h.slice(6, 8), h.slice(8, 10), h.slice(10)].map(p => p.join('')).join('-');
}
const norm = s => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
// The property a plan belongs to: first address line and postcode, with the spaces, capitals and punctuation taken out
export const propKey = (addr1, postcode) => norm(addr1) + '|' + norm(postcode);
const now = () => new Date().toISOString();
const me = () => (state.currentUser && state.currentUser.id) || null;
const online = () => navigator.onLine !== false && hasSignIn();

export async function sha256(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}

// ── The waiting-to-upload queue ──────────────────────────────────────────
// A row that is already queued and not yet uploaded is changed in place, so the queue holds one item for it (the newest),
// in the place it first took, and a draft being drawn never floods it.
const PLAN_FIELDS = ['prop_key', 'address', 'postcode', 'title', 'sort', 'head_rev', 'deleted_at', 'deleted_by'];
const REV_FIELDS = ['plan_id', 'rev', 'doc', 'image_hash', 'status', 'note', 'issued_at'];
const pick = (row, keys) => { const o = { id: row.id }; keys.forEach(k => { o[k] = row[k] === undefined ? null : row[k]; }); return o; };

async function queue(store, row) {
  const type = store === 'plans' ? 'plan_upsert' : store === 'revs' ? 'planrev_upsert' : 'planimg_upsert';
  let form;
  if (store === 'plans') form = pick(row, PLAN_FIELDS);
  else if (store === 'revs') form = pick(row, REV_FIELDS);
  else form = { hash: row.hash, mime: row.mime, w: row.w, h: row.h, data: row.data };
  form.v = row.v || 0;   // which state of the row this is, so an upload only clears what it sent
  const item = { type, form, userId: me(), ts: Date.now() };
  const key = store === 'images' ? row.hash : row.id;
  let qid = row.qid;
  if (qid && await idbPatchById(qid, { form, ts: item.ts, error: undefined }).catch(() => false)) {
    await markWaiting(store, key, row.v, {});
    return;
  }
  qid = await idbEnqueue(item);
  await markWaiting(store, key, row.v, { qid });
}

// The row is waiting to upload. This is one read-change-write (idb.modify): a save of the drawing or an upload finishing at the same
// moment is never overwritten with an older copy of the row. Only the newest state of the row says which queue item holds it.
const markWaiting = (store, key, v, fields) => idb.modify(store, key, cur => (cur ? { ...cur, pending: true, ...((cur.v || 0) === (v || 0) ? fields : {}) } : null));

// ── Reading ────────────────────────────────────────────────────────────────
const isLocalOnly = row => !!(row && row.pending);
// The server's copy of a row replaces this device's, unless this device has a change of its own waiting, or uploaded the row after the
// server's answer was asked for (that answer is then OLDER than this device's copy: a slow answer must never swap a row back to what it was
// before the upload). askedAt is the moment the question was sent. Checked and written in one step. Resolves to the row kept afterwards.
const uploadedSince = (row, askedAt) => !!(row && row.synced_at && row.synced_at >= askedAt);
const adopt = (store, row, askedAt) => idb.modify(store, row.id, mine => (isLocalOnly(mine) || uploadedSince(mine, askedAt) ? null : { ...row, v: (mine && mine.v) || 0 }));
// A plan the server no longer lists was binned on another device (unless this device has it waiting to upload, or uploaded it after the
// question was sent, when the list may simply not have had it yet)
const binLocally = (store, id, askedAt) => idb.modify(store, id, mine => (mine && !mine.deleted_at && !isLocalOnly(mine) && !uploadedSince(mine, askedAt) ? { ...mine, deleted_at: now() } : null));

async function pull(key) {
  const askedAt = Date.now();
  const { data, error } = await sb.from('plans').select('*').eq('prop_key', key).is('deleted_at', null);
  if (error) throw error;
  const local = await idb.byIndex('plans', 'prop', key);
  for (const row of data || []) await adopt('plans', row, askedAt);
  // a plan another device binned
  for (const l of local) if (!(data || []).some(r => r.id === l.id)) await binLocally('plans', l.id, askedAt);
  await Promise.all((data || []).map(row => pullRev(row.id, row.head_rev)));
}

async function pullRev(planId, rev) {
  const askedAt = Date.now();
  const { data, error } = await sb.from('plan_revisions').select('*').eq('plan_id', planId).eq('rev', rev).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return adopt('revs', data, askedAt);   // the row kept on this device: its own when it has a change waiting, else the server's
}

// [{ plan, head }] for a property, newest plan last; online says whether the server was asked
export async function listPlans(key, { refresh = true } = {}) {
  let asked = false;
  if (refresh && online()) { try { await pull(key); asked = true; } catch (e) { console.warn('Plans: could not ask the server:', e); } }
  const plans = (await idb.byIndex('plans', 'prop', key)).filter(p => !p.deleted_at);
  plans.sort((a, b) => ((a.sort || 0) - (b.sort || 0)) || String(a.created_at || '').localeCompare(String(b.created_at || '')));
  const items = [];
  for (const plan of plans) items.push({ plan, head: await getRevisionOf(plan.id, plan.head_rev) });
  return { items, asked };
}

// Every plan of every property (the Settings library)
export async function listAllPlans() {
  let asked = false;
  if (online()) {
    try {
      const askedAt = Date.now();
      const { data, error } = await sb.from('plans').select('*').is('deleted_at', null).order('address');
      if (error) throw error;
      const local = await idb.all('plans');
      for (const row of data || []) await adopt('plans', row, askedAt);
      for (const l of local) if (!(data || []).some(r => r.id === l.id)) await binLocally('plans', l.id, askedAt);
      asked = true;
    } catch (e) { console.warn('Plans: could not ask the server:', e); }
  }
  const plans = (await idb.all('plans')).filter(p => !p.deleted_at);
  plans.sort((a, b) => String(a.address || '').localeCompare(String(b.address || '')) || String(a.title || '').localeCompare(String(b.title || '')));
  return { plans, asked };
}

export async function getPlan(id) {
  const mine = await idb.get('plans', id);
  if (mine) return mine;
  if (!online()) return null;
  const { data } = await sb.from('plans').select('*').eq('id', id).maybeSingle();
  if (data) await idb.put('plans', { ...data, v: 0 });
  return data || null;
}

export async function getRevision(id) {
  const mine = await idb.get('revs', id);
  if (mine) return mine;
  if (!online()) return null;
  const { data, error } = await sb.from('plan_revisions').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (data) await idb.put('revs', { ...data, v: 0 });
  return data || null;
}

export async function getRevisionOf(planId, rev) {
  const mine = (await idb.byIndex('revs', 'plan', planId)).find(r => r.rev === rev);
  if (mine) return mine;
  if (!online()) return null;
  try { return await pullRev(planId, rev); } catch (e) { return null; }
}

// A drawing picture as a data address, or null when it is not here and there is no signal
export async function getImage(hash) {
  const mine = await idb.get('images', hash);
  if (mine) return mine.data;
  if (!online()) return null;
  const { data, error } = await sb.from('plan_images').select('hash,mime,w,h,data').eq('hash', hash).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  await idb.put('images', { ...data, v: 0 });
  return data.data;
}

// ── Writing ────────────────────────────────────────────────────────────────
// image: { data (a data address), mime, w, h }. Kept once, whoever uses it.
export async function putImage(image) {
  const hash = await sha256(image.data);
  const mine = await idb.get('images', hash);
  if (!mine) {
    const row = { hash, mime: image.mime || 'image/jpeg', w: image.w, h: image.h, data: image.data, v: 1 };
    await idb.put('images', row);
    await queue('images', row);
  }
  return hash;
}

// A new plan for a property, with its first revision. doc: a sheet (model.js), image: its drawing picture (optional)
export async function createPlan({ addr1, postcode, address, title, doc, image }) {
  const t = now(), id = uuid();
  const hash = image ? await putImage(image) : null;
  const clean = cleanDoc(doc);
  if (hash && clean.bg) clean.bg.src = hash;
  const plan = { id, prop_key: propKey(addr1, postcode), address: String(address || addr1 || '').slice(0, 200), postcode: String(postcode || '').slice(0, 20), title: String(title || 'Plan').slice(0, 120), sort: 0, head_rev: 1, created_at: t, created_by: me(), updated_at: t, deleted_at: null, deleted_by: null, v: 1, pending: true };
  const rev = { id: uuid(), plan_id: id, rev: 1, doc: clean, image_hash: hash, status: 'draft', note: '', issued_at: null, created_at: t, created_by: me(), v: 1, pending: true };
  await idb.put('plans', plan); await idb.put('revs', rev);
  await queue('plans', plan); await queue('revs', rev);
  kick();
  return { plan, rev };
}

// The draft the engineer can change: the newest revision, or a new one made from it when it is frozen
export async function draftFor(plan) {
  const head = await getRevisionOf(plan.id, plan.head_rev);
  if (!head) throw new Error('The plan could not be opened: its drawing is not on this device and there is no signal.');
  if (head.status === 'draft') return { plan, rev: head, fresh: false };
  const t = now(), next = { id: uuid(), plan_id: plan.id, rev: head.rev + 1, doc: copyDoc(head.doc), image_hash: head.image_hash, status: 'draft', note: '', issued_at: null, created_at: t, created_by: me(), v: 1, pending: true };
  await idb.put('revs', next);
  const p2 = await idb.modify('plans', plan.id, cur => { const base = cur || plan; return { ...base, head_rev: next.rev, updated_at: t, v: (base.v || 0) + 1, pending: true }; });
  await queue('revs', next); await queue('plans', p2);
  kick();
  return { plan: p2, rev: next, fresh: true };
}

// Saves a change to a draft (never to a frozen revision)
export async function saveDraft(rev, doc, { title, note } = {}) {
  const clean = cleanDoc(doc);
  let problem = null;
  // One read-change-write: whatever an upload finishing or another save did a moment ago is kept, and the row is marked as waiting
  // in the same write, so the server's copy can never replace a change that is not uploaded yet.
  const next = await idb.modify('revs', rev.id, cur => {
    if (!cur) { problem = 'The plan revision is not on this device'; return null; }
    if (cur.status === 'issued') { problem = 'This revision is frozen. Start a new revision to change the plan.'; return null; }
    const n = { ...cur, doc: clean, v: (cur.v || 0) + 1, pending: true };
    if (note != null) n.note = String(note).slice(0, 300);
    return n;
  });
  if (problem) throw new Error(problem);
  await queue('revs', next);
  if (title != null) await renamePlan(next.plan_id, title);
  kick(10000);   // a drawing being worked on goes up when there is a pause, not after every stroke
  return next;
}

export async function renamePlan(id, title) {
  let changed = false;
  const row = await idb.modify('plans', id, p => {
    if (!p) return null;
    const t = String(title || '').trim().slice(0, 120) || p.title;
    if (t === p.title) return null;
    changed = true;
    return { ...p, title: t, updated_at: now(), v: (p.v || 0) + 1, pending: true };
  });
  if (!row) return null;
  if (changed) { await queue('plans', row); kick(); }
  return row;
}

// To the Recycle Bin: nothing is removed from the server, and every list leaves a binned plan out
export async function trashPlan(id) {
  const row = await idb.modify('plans', id, p => (p ? { ...p, deleted_at: now(), deleted_by: me(), v: (p.v || 0) + 1, pending: true } : null));
  if (!row) return null;
  await queue('plans', row);
  kick();
  return row;
}

// The certificate was issued with this revision: it can no longer change
export async function freezeRevision(id) {
  const r = await getRevision(id);
  if (!r) throw new Error('A plan on this certificate is not on this device and there is no signal');
  if (r.status === 'issued') return r;
  let already = false;
  const next = await idb.modify('revs', id, cur => {
    const base = cur || r;
    if (base.status === 'issued') { already = true; return null; }
    return { ...base, status: 'issued', issued_at: now(), v: (base.v || 0) + 1, pending: true };
  });
  if (already) return next;
  await queue('revs', next);
  kick();
  return next;
}

// Starts the upload now (the queue does the work and shows what is waiting)
export function uploadNow() { return syncQueue(); }

// Plan changes go up soon after they are saved, without the engineer having to do anything. Nothing happens when there is no
// signal: the queue keeps them and sends them when the app is back online. If another upload is running, it looks again shortly.
let _kickTimer = null, _kickAt = 0;
export function kick(ms = 400) {
  const at = Date.now() + ms;
  if (_kickTimer && _kickAt <= at) return;   // one that fires sooner is already set
  clearTimeout(_kickTimer); _kickAt = at;
  const run = async tries => {
    try {
      if (!(await anyWaiting()) || navigator.onLine === false) return;
      if (isSyncing()) { if (tries < 8) setTimeout(() => run(tries + 1), 2500); return; }
      await syncQueue();
    } catch (_) { /* the queue keeps it, and the Waiting to upload list shows why */ }
  };
  _kickTimer = setTimeout(() => { _kickTimer = null; _kickAt = 0; run(0); }, ms);
}

// Whether any plan change from this device is still waiting to upload
export async function anyWaiting() {
  const [p, r, i] = await Promise.all([idb.all('plans'), idb.all('revs'), idb.all('images')]);
  return [...p, ...r, ...i].some(x => x.pending);
}

// What this device keeps (Settings → Floor Plans)
export async function deviceInfo() {
  const [p, r, i] = await Promise.all([idb.all('plans'), idb.all('revs'), idb.all('images')]);
  const bytes = i.reduce((n, x) => n + String(x.data || '').length, 0) + r.reduce((n, x) => n + JSON.stringify(x.doc || {}).length, 0);
  return { plans: p.filter(x => !x.deleted_at).length, revisions: r.length, pictures: i.length, bytes, waiting: [...p, ...r, ...i].filter(x => x.pending).length };
}
