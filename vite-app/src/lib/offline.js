import { sb } from './supabase.js';
import { state } from './state.js';
import { toast } from './utils.js';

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
  const el = document.getElementById('sync-badge');
  if (!el) return;
  clearTimeout(_syncBadgeTimer);
  const waiting = !syncing && pending > 0;
  el.onclick = waiting ? () => syncQueue() : null;
  el.title = waiting ? 'Saved on this device only. Tap to upload.' : '';
  el.style.cursor = waiting ? 'pointer' : '';
  if (syncing) {
    el.className = 'sync-badge syncing';
    el.innerHTML = `<span class="sync-spin">↑</span> ${total - pending}/${total} synced`;
    el.style.display = 'flex';
  } else if (pending > 0) {
    el.className = failed ? 'sync-badge failed' : 'sync-badge pending';
    el.innerHTML = failed ? `⚠ ${pending} not uploaded · Retry` : `↑ ${pending} pending`;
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

export async function refreshSyncBadge() {
  try {
    const items = await idbGetAll();
    setSyncBadge(items.length, items.length, false);
  } catch {}
}

// ── Sync queue processor ───────────────────────────────────────────────────
let _syncing = false;

const _TABLES = { pat_upsert: 'pat_reports', el_upsert: 'el_certs', gas_upsert: 'gas_certs', fire_upsert: 'fire_certs' };

// supabase-js does not throw on a refused write — it returns { error } — and a write blocked by
// row-level security can change nothing without any error. Only a returned row counts as saved.
async function _confirmed(query) {
  const { data, error } = await query;
  if (error) throw error;
  if (!data?.length) throw new Error('The server did not save the record');
  return data[0];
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
  // An empty reference must not wipe the one on the server (offline fire saves send none)
  if (d.ref_number == null) delete d.ref_number;
  if (d.base_ref == null) delete d.base_ref;

  const update = (id, fields) => _confirmed(sb.from(table).update(fields).eq('id', id).select('id'));
  // Like an online edit, this never changes who created a certificate or whether it is issued
  const edit = id => {
    const { created_by, status, ...fields } = d;
    return update(id, { ...fields, updated_at: new Date().toISOString() });
  };

  let id = item.supabaseId;
  if (id) {
    await edit(id);
  } else {
    // Pick the new record's id before sending it, so a retry after a lost reply cannot add a second copy
    const newId = item.newId ?? crypto.randomUUID?.();
    if (newId && !item.newId) await idbPatchById(item.localId, { newId });
    try {
      ({ id } = await _confirmed(sb.from(table).insert({ ...d, ...(newId && { id: newId }), created_by: item.userId }).select('id')));
    } catch (e) {
      if (!newId || e.code !== '23505') throw e;   // 23505: an earlier attempt already added it
      await edit(newId);
      id = newId;
    }
    await idbPatchById(item.localId, { supabaseId: id });   // a retry updates, never inserts again
  }

  if (completion) await update(id, completion);
}

export async function syncQueue() {
  if (_syncing || !state.currentUser) return;
  if (!navigator.onLine) return refreshSyncBadge();
  _syncing = true;
  const userId = state.currentUser.id;
  try {
    const items = await idbGetAll();
    if (!items.length) { setSyncBadge(0, 0, false); return; }
    const total = items.length;
    let done = 0, failed = 0, otherAccount = false;
    const held = new Set();
    setSyncBadge(total, total, true);

    for (const item of items) {
      if (!navigator.onLine) break;
      // After a failed save, later saves of the same certificate wait, so an older one never lands on top
      const cert = item.supabaseId ? `${item.type}:${item.supabaseId}` : null;
      if (held.has(cert)) { failed++; continue; }
      try {
        await _upload(item);
        await _idbRemoveUploaded(item);
        setSyncBadge(total - ++done, total, true);
      } catch (e) {
        failed++;
        if (cert) held.add(cert);
        if (item.userId !== userId) otherAccount = true;
        console.warn('Offline certificate not uploaded, kept on this device:', item.type, e);
      }
    }

    const remaining = await idbGetAll();
    if (!remaining.length) _lastSyncTime = Date.now();
    setSyncBadge(remaining.length, total, false, failed);
    if (failed) {
      const hint = otherAccount ? 'Sign in with the account that saved it to upload it.' : 'Tap Retry to try again.';
      toast(`Not uploaded: ${failed} offline certificate${failed > 1 ? 's' : ''} still saved on this device. ${hint}`, 'error');
    }
  } catch (e) {
    console.warn('Offline sync stopped:', e);
  } finally {
    _syncing = false;
  }
}
