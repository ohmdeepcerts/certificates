// ============================================================
//  plan/idb.js: the plans kept on this device, so a plan opens with no signal and a change is never lost before it uploads.
//  Its own small database (the waiting-to-upload queue keeps its own); no imports, so the upload code can use it too.
//    plans   one row per plan            (key: id,   index: prop = the property's key)
//    revs    one row per revision        (key: id,   index: plan = the plan's id)
//    images  one row per drawing picture (key: hash, the picture as a data address)
//  A row changed on this device carries dirty (not yet queued) or pending (queued, not yet confirmed uploaded). The
//  server's copy never replaces a row that has either.
// ============================================================
const NAME = 'ohm_plans', VERSION = 1;
let _db = null, _opening = null;
const _mem = { plans: new Map(), revs: new Map(), images: new Map() };   // when the browser will not open a database
const KEYS = { plans: 'id', revs: 'id', images: 'hash' };

function open() {
  if (_db) return Promise.resolve(_db);
  if (_opening) return _opening;
  _opening = new Promise(resolve => {
    try {
      const req = indexedDB.open(NAME, VERSION);
      req.onupgradeneeded = e => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('plans')) db.createObjectStore('plans', { keyPath: 'id' }).createIndex('prop', 'prop_key');
        if (!db.objectStoreNames.contains('revs')) db.createObjectStore('revs', { keyPath: 'id' }).createIndex('plan', 'plan_id');
        if (!db.objectStoreNames.contains('images')) db.createObjectStore('images', { keyPath: 'hash' });
      };
      req.onsuccess = e => { _db = e.target.result; resolve(_db); };
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch (e) { resolve(null); }
  });
  return _opening;
}

const run = (store, mode, fn) => open().then(db => new Promise((resolve, reject) => {
  if (!db) return resolve(undefined);
  const tx = db.transaction(store, mode);
  const out = fn(tx.objectStore(store));
  tx.oncomplete = () => resolve(out && 'result' in out ? out.result : undefined);
  tx.onerror = () => reject(tx.error);
  tx.onabort = () => reject(tx.error);
}));

export async function get(store, key) {
  const db = await open();
  if (!db) return _mem[store].get(key);
  return run(store, 'readonly', s => s.get(key));
}
export async function put(store, value) {
  const db = await open();
  if (!db) { _mem[store].set(value[KEYS[store]], value); return; }
  await run(store, 'readwrite', s => s.put(value));
}
export async function del(store, key) {
  const db = await open();
  if (!db) { _mem[store].delete(key); return; }
  await run(store, 'readwrite', s => s.delete(key));
}
export async function all(store) {
  const db = await open();
  if (!db) return [..._mem[store].values()];
  return (await run(store, 'readonly', s => s.getAll())) || [];
}
export async function byIndex(store, index, key) {
  const db = await open();
  if (!db) return [..._mem[store].values()].filter(v => v[{ prop: 'prop_key', plan: 'plan_id' }[index]] === key);
  return (await run(store, 'readonly', s => s.index(index).getAll(key))) || [];
}

// Reads one row, lets fn change it, and writes it back inside ONE transaction. Reading and writing in two steps lets a change made in
// between (a save of the drawing, an upload finishing) be overwritten with the older copy that was read first. This is the only safe way
// to change a row that something else may be changing too. fn gets the stored row (undefined if there is none) and must not wait for
// anything: it returns the row to store, or null to leave the row as it is. Returns what is stored afterwards.
export async function modify(store, key, fn) {
  const db = await open();
  if (!db) {
    const cur = _mem[store].get(key);
    const next = fn(cur);
    if (next) _mem[store].set(key, next);
    return next || cur;
  }
  return new Promise((resolve, reject) => {
    let out, failure = null;
    const tx = db.transaction(store, 'readwrite');
    const os = tx.objectStore(store);
    const g = os.get(key);
    g.onsuccess = () => {
      const cur = g.result;
      let next;
      try { next = fn(cur); } catch (e) { failure = e; tx.abort(); return; }
      if (next) { os.put(next); out = next; } else out = cur;
    };
    tx.oncomplete = () => resolve(out);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(failure || tx.error || new Error('The device store stopped the change'));
  });
}

// Changes one stored row in place, if it is there
export async function patch(store, key, fields) {
  return (await modify(store, key, row => (row ? { ...row, ...fields } : null))) || null;
}
