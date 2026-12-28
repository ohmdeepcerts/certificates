// ============================================================
//  plan/sync.js: sends one queued plan change to the server. Called by the waiting-to-upload queue (lib/offline.js),
//  so a plan edited with no signal goes up by itself later, in the order it was saved. Throws unless the server
//  confirmed the write (a refused write must stay in the queue and be shown, never be dropped).
// ============================================================
import { sb } from '../supabase.js';
import * as idb from './idb.js';

export const isPlanItem = item => !!item && /^plan(img|rev)?_upsert$/.test(item.type || '');

const gone = e => e && (e.code === '23505');   // unique violation: the row is already there

// Changes the row if it exists, adds it if it does not (a retry after a lost reply never adds a second copy)
async function writeRow(table, id, fields, userId, extra = {}) {
  const change = async () => {
    let q = sb.from(table).update(fields).eq('id', id);
    Object.entries(extra).forEach(([k, v]) => { q = q.eq(k, v); });
    const { data, error } = await q.select('id');
    if (error) throw error;
    return !!(data && data.length);
  };
  if (await change()) return 'updated';
  const { error } = await sb.from(table).insert({ ...fields, id, created_by: userId }).select('id');
  if (!error) return 'added';
  if (!gone(error)) throw error;
  return (await change()) ? 'updated' : 'exists';
}

// The upload is confirmed: the row on this device is no longer waiting, unless it was changed again while this went up
// Checked and written in one step (idb.modify): reading the row first and writing it back afterwards put an OLDER copy of the drawing
// over a save made in between, so the last marks were missing from the copy kept on this device.
async function settled(store, key, v) {
  // synced_at remembers when this device last uploaded the row, so a slow answer from the server that was asked for BEFORE the upload
  // (and so holds the older copy) is not allowed to replace it (see adopt in store.js)
  await idb.modify(store, key, row => (row && (row.v || 0) === (v || 0) ? { ...row, pending: false, qid: null, synced_at: Date.now() } : null));
}

export async function uploadPlanItem(item) {
  const f = item.form || {};
  if (item.type === 'planimg_upsert') {
    const { v, ...img } = f;
    const { error } = await sb.from('plan_images').upsert({ ...img, created_by: item.userId }, { onConflict: 'hash', ignoreDuplicates: true });
    if (error) throw error;
    await settled('images', f.hash, v);
    return;
  }
  if (item.type === 'plan_upsert') {
    const { id, v, ...fields } = f;
    await writeRow('plans', id, fields, item.userId);
    await settled('plans', id, v);
    return;
  }
  if (item.type === 'planrev_upsert') {
    const { id, v, ...fields } = f;
    // the drawing's picture goes first: a revision is not sent while its picture is still waiting on this device
    if (fields.image_hash) {
      const img = await idb.get('images', fields.image_hash);
      if (img && img.pending && img.qid) throw new Error('The picture of the drawing has not gone up yet');
    }
    // an issued revision can no longer be changed, here or on the server
    const result = await writeRevision(id, fields, item.userId);
    if (result === 'frozen-elsewhere') await takeServerCopy(id);
    else await settled('revs', id, v);
    return;
  }
  throw new Error('Unknown queued plan item: ' + item.type);
}

async function writeRevision(id, fields, userId) {
  // the draft row, if it is still a draft (this is also how a draft becomes issued)
  const { data, error } = await sb.from('plan_revisions').update(fields).eq('id', id).eq('status', 'draft').select('id');
  if (error) throw error;
  if (data && data.length) return 'updated';
  const there = await sb.from('plan_revisions').select('id,status').eq('id', id).maybeSingle();
  if (there.error) throw there.error;
  if (there.data) return there.data.status === 'issued' && fields.status === 'draft' ? 'frozen-elsewhere' : 'exists';
  let rev = fields.rev;
  for (let tries = 0; tries < 3; tries++) {
    const ins = await sb.from('plan_revisions').insert({ ...fields, rev, id, created_by: userId }).select('id');
    if (!ins.error) { if (rev !== fields.rev) await idb.patch('revs', id, { rev }); return 'added'; }
    if (!gone(ins.error)) throw ins.error;
    // the same revision number was used on another device: take the next free one
    const top = await sb.from('plan_revisions').select('rev').eq('plan_id', fields.plan_id).order('rev', { ascending: false }).limit(1);
    if (top.error) throw top.error;
    rev = ((top.data && top.data[0] && top.data[0].rev) || rev) + 1;
  }
  throw new Error('The server did not save the plan revision');
}

// Another device issued this revision first: this device's copy of it is replaced by the issued one
async function takeServerCopy(id) {
  const { data, error } = await sb.from('plan_revisions').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (data) await idb.put('revs', { ...data, v: 0, pending: false, qid: null });
}
