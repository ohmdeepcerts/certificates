import { sb, hasSignIn } from './supabase.js';
import { state } from './state.js';
import { toast } from './utils.js';
import { loadAppSettings } from './settings.js';
import { buildCertRefSeq } from '../certs/_core/refgen.js';
import { isPlanItem, uploadPlanItem } from './plan/sync.js';

let _idbDb = null;

function _getIDB() {
  if (_idbDb) return Promise.resolve(_idbDb);
  return new Promise((res, rej) => {
    const req = indexedDB.open('ohm_offline_queue', 1);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('queue'))
        db.createObjectStore('queue', { keyPath: 'localId', autoIncrement: true });
    };
    req.onsuccess = e => { _idbDb = e.target.result; res(_idbDb); };
    req.onerror   = e => rej(e.target.error);
  });
}

export async function idbEnqueue(item) {
  const db = await _getIDB();
  return new Promise((res, rej) => {
    const tx  = db.transaction('queue', 'readwrite');
    const req = tx.objectStore('queue').add(item);
    req.onsuccess = () => res(req.result);
    req.onerror   = e => rej(e.target.error);
  });
}

// What an upload sends — tells whether a queued certificate was saved again meanwhile
const _contents = i => JSON.stringify([i.form, i.status, i.ref_number, i.base_ref, i.completed_at]);

// Removes an uploaded item, unless it was saved again while its upload was running
async function _idbRemoveUploaded(item) {
  const db = await _getIDB();
  return new Promise((res, rej) => {
    const tx    = db.transaction('queue', 'readwrite');
    const store = tx.objectStore('queue');
    const req   = store.get(item.localId);
    req.onsuccess = () => {
      if (req.result && _contents(req.result) === _contents(item)) store.delete(item.localId);
    };
    tx.oncomplete = res;
    tx.onerror    = e => rej(e.target.error);
  });
}

export async function idbGetAll() {
  const db = await _getIDB();
  return new Promise((res, rej) => {
    const req = db.transaction('queue', 'readonly').objectStore('queue').getAll();
    req.onsuccess = () => res(req.result ?? []);
    req.onerror   = e => rej(e.target.error);
  });
}

export async function idbPatchById(localId, fields) {
  const db = await _getIDB();
  return new Promise((res, rej) => {
    const tx    = db.transaction('queue', 'readwrite');
    const store = tx.objectStore('queue');
    const req   = store.get(localId);
    req.onsuccess = e => {
      const v = e.target.result;
      if (v) { const u = store.put({ ...v, ...fields }); u.onsuccess = () => res(true); u.onerror = e => rej(e.target.error); }
      else res(false);
    };
    req.onerror = e => rej(e.target.error);
  });
}

// ── Sync badge ─────────────────────────────────────────────────────────────
let _lastSyncTime = null;
let _syncBadgeTimer = null;

function _relTime(ts) {
  if (!ts) return '';
  const d = Math.floor((Date.now() - ts) / 1000);
  if (d < 60) return 'just now';
  if (d < 3600) return Math.floor(d / 60) + 'm ago';
  if (d < 86400) return Math.floor(d / 3600) + 'h ago';
  return Math.floor(d / 86400) + 'd ago';
}

export function setOfflinePills(offline) {
  const desk = document.getElementById('offline-pill-desktop');
  if (desk) desk.style.display = offline ? 'inline-flex' : 'none';
  const pill = document.getElementById('mobile-net-pill');
  if (!pill) return;
  if (offline) {
    pill.className = 'mobile-net-pill net-offline';
    const ago = _lastSyncTime ? ' · Synced ' + _relTime(_lastSyncTime) : '';
    pill.textContent = '⚡ Offline' + ago;
  } else {
    pill.className = 'mobile-net-pill net-online';
    pill.textContent = '● Live';
  }
}

export function setSyncBadge(pending, total, syncing, failed = 0) {
  // The Dashboard shows the same state in its header, so tell it too
  try { window.dispatchEvent(new CustomEvent('ohm-sync', { detail: { pending, total, syncing: !!syncing, failed } })); } catch {}
  const count = document.getElementById('uploads-badge');
  if (count) { count.textContent = pending; count.hidden = !pending; }
  const el = document.getElementById('sync-badge');
  if (!el) return;
  clearTimeout(_syncBadgeTimer);
  el.onclick = () => window.openUploads?.();
  el.title = 'Tap to see what is waiting to upload';
  el.style.cursor = 'pointer';
  if (syncing) {
    el.className = 'sync-badge syncing';
    el.innerHTML = `<span class="sync-spin">↑</span> ${total - pending}/${total} synced`;
    el.style.display = 'flex';
  } else if (pending > 0) {
    el.className = failed ? 'sync-badge failed' : 'sync-badge pending';
    el.innerHTML = failed ? `⚠ ${pending} not uploaded · See why` : `↑ ${pending} pending`;
    el.style.display = 'flex';
  } else if (total > 0) {
    el.className = 'sync-badge done';
    el.innerHTML = '✓ All synced';
    el.style.display = 'flex';
    _syncBadgeTimer = setTimeout(() => { el.style.display = 'none'; }, 3000);
  } else {
    el.style.display = 'none';
  }
}

// How many certificates are saved on this device and still waiting to upload
export async function queueCount() {
  try { return (await idbGetAll()).length; } catch { return 0; }
}

export async function refreshSyncBadge() {
  try {
    const items = await idbGetAll();
    setSyncBadge(items.length, items.length, false);
  } catch {}
}

// ── Sync queue processor ───────────────────────────────────────────────────
let _syncing = false;
let _heldForSignIn = false;
let _uploadingId = null;

// The queued certificate being sent right now, if any
export function uploadingId() { return _uploadingId; }

const _TABLES = { pat_upsert: 'pat_reports', el_upsert: 'el_certs', gas_upsert: 'gas_certs', fire_upsert: 'fire_certs', aov_upsert: 'aov_certs' };

// supabase-js does not throw on a refused write — it returns { error } — and a write blocked by
// row-level security can change nothing without any error. Only a returned row counts as saved.
async function _confirmed(query) {
  const { data, error } = await query;
  if (error) throw error;
  if (!data?.length) throw new Error('The server did not save the record');
  return data[0];
}

// A certificate saved offline is numbered as it uploads, against what is really on the server
async function _nextRef(addr, postcode, type, ownId) {
  if (!await loadAppSettings()) throw new Error('Could not load the numbering settings');
  return buildCertRefSeq(addr, postcode, type, ownId);
}

// Sends one queued certificate. Throws unless the server confirmed every write.
async function _upload(item) {
  const table = _TABLES[item.type];
  if (!table) throw new Error('Unknown queued item: ' + item.type);
  const d = { ...item.form };

  // A PAT report is issued by a second write. "Complete" pressed offline is noted on the item
  // itself; an edit of an already completed report says so in the form.
  let completion = null;
  if (item.type === 'pat_upsert') {
    const src = d.status === 'completed' ? d : item.status === 'completed' ? item : null;
    if (src) completion = { status: 'completed', ref_number: src.ref_number, base_ref: src.base_ref, completed_at: item.completed_at ?? d.completed_at };
    delete d.status; delete d.completed_at; delete d.ref_number; delete d.base_ref;
  }
  // An empty reference must not wipe the one on the server (offline fire edits send none)
  if (d.ref_number == null) delete d.ref_number;
  if (d.base_ref == null) delete d.base_ref;

  const isNew = !item.supabaseId || !!item.newId;   // saved offline as a new certificate
  let id = item.supabaseId;
  // Pick a new record's id before sending it, so a retry after a lost reply cannot add a second copy
  const newId = id ? null : item.newId ?? crypto.randomUUID?.();
  if (newId && !item.newId) await idbPatchById(item.localId, { newId });

  // EL, fire and AOV certificates are issued as they are saved, so a new one is numbered here
  if (isNew && (item.type === 'el_upsert' || item.type === 'fire_upsert' || item.type === 'aov_upsert')) {
    const c = d.data ?? {};
    const addr = [c.premAddr1, c.premAddr2, c.premAddr3].filter(Boolean).join(', ');
    const { ref, baseRef } = await _nextRef(addr, c.premPostcode, item.type === 'el_upsert' ? 'el' : item.type === 'aov_upsert' ? 'aov' : 'fire', id || newId);
    d.ref_number = ref;
    d.data = { ...c, ref, baseRef };
    if (item.type !== 'el_upsert') d.base_ref = baseRef;
  }

  const update = (rowId, fields) => _confirmed(sb.from(table).update(fields).eq('id', rowId).select('id'));
  // Like an online edit, this never changes who created a certificate or whether it is issued
  const edit = rowId => {
    const { created_by, status, ...fields } = d;
    return update(rowId, { ...fields, updated_at: new Date().toISOString() });
  };

  if (id) {
    await edit(id);
  } else {
    try {
      ({ id } = await _confirmed(sb.from(table).insert({ ...d, ...(newId && { id: newId }), created_by: item.userId }).select('id')));
    } catch (e) {
      if (!newId || e.code !== '23505') throw e;   // 23505: an earlier attempt already added it
      await edit(newId);
      id = newId;
    }
    await idbPatchById(item.localId, { supabaseId: id, newId: id });   // a retry updates, never inserts again
  }

  if (completion) {
    // A new report is numbered as it is issued, unless the engineer typed a number
    if (isNew && !(item.manualRef && completion.ref_number)) {
      const { ref, baseRef } = await _nextRef(d.property_address, '', 'pat', id);
      Object.assign(completion, { ref_number: ref, base_ref: baseRef });
    } else if (!completion.ref_number) {
      delete completion.ref_number; delete completion.base_ref;
    }
    await update(id, completion);
  }
}

let _keepUntil = 0;   // until when a sign-in that could not be renewed is not asked again

// A save that cannot be sent right now is kept on this device and uploaded later. That is so with no signal, and also with
// signal when the stored sign-in cannot be renewed: the app refuses to send anything without it (see _fetch in supabase.js),
// so sending would only fail. Asking for the session renews an expired sign-in first, and waits a few seconds for it.
export async function mustKeepOnDevice() {
  if (!navigator.onLine) return true;
  if (!hasSignIn()) return false;
  if (Date.now() < _keepUntil) return true;   // it could not renew a moment ago: one save does not wait again and again
  const session = await Promise.race([
    sb.auth.getSession().then(r => r.data.session, () => null),
    new Promise(r => setTimeout(r, 6000, null)),
  ]);
  if (session) { _keepUntil = 0; return false; }
  _keepUntil = Date.now() + 15000;
  syncQueue();   // finds no sign-in, so the uploads wait for it and start by themselves when it renews
  return true;
}

export function isSyncing() { return _syncing; }

export async function syncQueue() {
  if (_syncing || !state.currentUser) return;
  if (!navigator.onLine) return refreshSyncBadge();
  _syncing = true;
  try {
    // An expired sign-in has to renew first, or the uploads go without it and are refused
    const { data: { session } } = await sb.auth.getSession();
    _heldForSignIn = !session;
    if (!session) return refreshSyncBadge();
    const items = await idbGetAll();
    if (!items.length) { setSyncBadge(0, 0, false); return; }
    const total = items.length;
    let done = 0, failed = 0, failedPlans = 0;
    const held = new Set();
    let planHeld = false;   // a floor plan change did not go up: a certificate that uses plans waits for it
    setSyncBadge(total, total, true);

    for (const item of items) {
      if (!navigator.onLine) break;
      // After a failed save, later saves of the same certificate wait, so an older one never lands on top
      const cert = item.supabaseId ? `${item.type}:${item.supabaseId}` : null;
      if (held.has(cert)) { failed++; continue; }
      if (planHeld && !isPlanItem(item) && item.form?.data?.plans?.length) { failed++; continue; }
      _uploadingId = item.localId;
      setSyncBadge(total - done, total, true);
      try {
        await (isPlanItem(item) ? uploadPlanItem(item) : _upload(item));
        await _idbRemoveUploaded(item);
        _uploadingId = null;
        setSyncBadge(total - ++done, total, true);
      } catch (e) {
        failed++;
        if (cert) held.add(cert);
        if (isPlanItem(item)) { planHeld = true; failedPlans++; }
        console.warn('Offline certificate not uploaded, kept on this device:', item.type, e);
        // Kept with the item so the Waiting to upload list can say why
        await idbPatchById(item.localId, { error: String(e?.message || e) }).catch(() => {});
      }
      _uploadingId = null;
    }

    const remaining = await idbGetAll();
    if (!remaining.length) _lastSyncTime = Date.now();
    setSyncBadge(remaining.length, total, false, failed);
    if (failed) {
      toast(failedPlans === failed
        ? `Not uploaded: ${failed} floor plan change${failed > 1 ? 's' : ''} still saved on this device. Tap the badge to see why and try again.`
        : `Not uploaded: ${failed} offline certificate${failed > 1 ? 's' : ''} still saved on this device. Tap the badge to see why and try again.`, 'error');
    }
  } catch (e) {
    console.warn('Offline sync stopped:', e);
  } finally {
    _syncing = false;
    _uploadingId = null;
  }
}

// The sign-in has renewed: send what was held back for it
export function resumeSync() {
  _keepUntil = 0;   // the sign-in has renewed
  if (_heldForSignIn) syncQueue();
}
