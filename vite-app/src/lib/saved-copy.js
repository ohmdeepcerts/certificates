// ============================================================
//  saved-copy.js — history and directory lists fall back to the
//  copy saved on this device when the server cannot be asked,
//  and the four certificate lists open from that copy at once
// ============================================================
import { keepCopy, keepText } from './device-data.js';
import { sb, writtenAt, SAVED_LISTS } from './supabase.js';

const POOLED = '\u0001pool:';    // stands in the copy for a long text that is kept once, in the copy's pool
const POOL_FROM = 1500;          // texts this long (the signature pictures) are kept once however many certificates have them
const DAY = 24 * 60 * 60 * 1000;

// The copy of a list as saved on this device: { rows, old, ts, full, checked }, or null if there is none.
//   ts      when the copy was written
//   full    when the whole list was last downloaded (everything since then was fetched as changes)
//   checked when the server last confirmed the copy (it is not written again when nothing had changed)
//   old     it was saved by an earlier version, which kept every picture in every row
function _readCopy(key) {
  try {
    const c = JSON.parse(localStorage.getItem(key) || 'null');
    let rows, old = false;
    if (Array.isArray(c?.data)) { rows = c.data; old = true; }
    else if (c?.v === 2 && Array.isArray(c.rows) && Array.isArray(c.pool)) { rows = c.rows; if (c.pool.length) _unpool(rows, c.pool); }
    else return null;
    let seen = 0;
    try { seen = +JSON.parse(localStorage.getItem(key + '_checked') || '0') || 0; } catch {}
    return { rows, old, ts: c.ts || 0, full: c.full ?? c.ts ?? 0, checked: Math.max(c.ts || 0, seen) };
  } catch { return null; }
}

// Puts the pictures back where the copy has a marker for them
function _unpool(node, pool) {
  for (const k of Array.isArray(node) ? node.keys() : Object.keys(node)) {
    const x = node[k];
    if (typeof x === 'string') {
      if (!x.startsWith(POOLED)) continue;
      const text = pool[+x.slice(POOLED.length)];
      if (typeof text !== 'string') throw new Error('saved copy is damaged');
      node[k] = text;
    } else if (x && typeof x === 'object') _unpool(x, pool);
  }
}

// The rows as text, with each long text kept once in the pool and a marker where it was. A real text that
// starts like a marker goes in the pool as well, so it can never be mistaken for one.
function _pack(rows) {
  const pool = [], at = new Map();
  const text = JSON.stringify(rows, (_k, v) => {
    if (typeof v !== 'string' || (v.length < POOL_FROM && !v.startsWith(POOLED))) return v;
    let i = at.get(v);
    if (i === undefined) { i = pool.length; pool.push(v); at.set(v, i); }
    return POOLED + i;
  });
  return { pool, text };
}

function _keep(key, rows, ts, full) {
  const { pool, text } = _pack(rows);
  keepText(key, '{"v":2,"ts":' + ts + ',"full":' + full + ',"pool":' + JSON.stringify(pool) + ',"rows":' + text + '}');
}

function _read(key) {
  const c = _readCopy(key);
  return c ? { data: c.rows, ts: c.checked } : null;
}

// A certificate deleted from this device is taken out of the saved list at once, so the list does not show it
// again while the server is still being asked
export function forgetSavedRow(table, id) {
  const key = SAVED_LISTS[table];
  const copy = key && _readCopy(key);
  if (!copy) return;
  const rows = copy.rows.filter(r => r.id !== id);
  if (rows.length !== copy.rows.length) _keep(key, rows, copy.ts, copy.full);
}

// Asks the server. With no signal, or when the request fails, hands back the saved copy instead: savedAt is
// then the time it was saved, and rows is null if there is no copy either. keep is false for a read of only
// some columns, which must not replace the saved list.
export async function latestOrSaved(key, ask, keep = true) {
  if (navigator.onLine) {
    try {
      const { data, error } = await ask();
      if (!error) {
        const rows = data || [];
        if (keep) keepCopy(key, { data: rows, ts: Date.now() });
        return { rows, savedAt: null };
      }
      console.warn(key, error.message);
    } catch (e) { console.warn(key, e); }
  }
  const copy = _read(key);
  return copy ? { rows: copy.data, savedAt: copy.ts } : { rows: null, savedAt: null };
}

// ── The four certificate lists ────────────────────────────────────────────────
// A list used to download every column of every certificate each time it was opened: about 5 MB, most of it the
// same few signature pictures over and over. Now the copy saved on this device is drawn at once. The server is
// asked only what has changed since: which certificates exist and when each was last changed (a few kilobytes),
// then the whole certificate for each one that is new or changed. The copy keeps each picture once.

const FRESH_WAIT = 3000;       // after a change made on this device, how long to wait for the server before drawing the old copy
const SLOW_CHECK = 1500;       // a copy drawn at once, and the server not yet heard from after this long: say it is still checking
const FETCH_AT_MOST = 80;      // more certificates than this to fetch (or over 40% of the list): fetch the whole list instead
const IDS_PER_ASK = 40;
const GIVE_UP_CHECK = 20000;   // a check of what changed that has not answered by then has failed
const GIVE_UP_WHOLE = 90000;   // the same for downloading the whole list, which is a lot more to wait for
const LOADING = '<div class="empty-state"><div class="empty-icon">⏳</div><p>Loading…</p></div>';

const _newest = {};            // per list, the latest check started: an older one that finishes later must not replace a newer copy

// The certificates not in the Recycle Bin, newest first, a page at a time (the database answers 1000 rows at most).
// A database without the Recycle Bin columns has no certificates to leave out.
async function _listAll(table, select, size) {
  const rows = [], seen = new Set();
  let soft = true;
  for (let from = 0; ; from += size) {
    const ask = () => {
      const q = sb.from(table).select(select);
      return (soft ? q.is('deleted_at', null) : q).order('created_at', { ascending: false }).order('id').range(from, from + size - 1);
    };
    let r = await ask();
    if (r.error && soft && from === 0 && (r.error.message || '').includes('deleted_at')) { soft = false; r = await ask(); }
    if (r.error) return { error: r.error };
    const got = r.data || [];
    for (const x of got) if (!seen.has(x.id)) { seen.add(x.id); rows.push(x); }
    if (got.length < size) return { rows, soft };
  }
}

// The whole certificates with these ids, a few asks at a time
async function _fetchIds(table, ids, soft) {
  const groups = [];
  for (let i = 0; i < ids.length; i += IDS_PER_ASK) groups.push(ids.slice(i, i + IDS_PER_ASK));
  const rows = [];
  for (let i = 0; i < groups.length; i += 3) {
    const answers = await Promise.all(groups.slice(i, i + 3).map(g => {
      const q = sb.from(table).select('*');
      return (soft ? q.is('deleted_at', null) : q).in('id', g);
    }));
    for (const a of answers) { if (a.error) return { error: a.error }; rows.push(...(a.data || [])); }
  }
  return { rows };
}

// Brings the saved copy up to date. Resolves { rows, changed } or { error }. cols are the small columns that,
// with updated_at, tell whether a certificate is the one already saved.
async function _check(key, table, cols, copy, ctx) {
  const started = Date.now();
  const mine = (_newest[key] = (_newest[key] || 0) + 1);
  const finish = (rows, changed, full) => {
    if (!ctx.dead && mine === _newest[key]) {
      if (changed || copy?.old) _keep(key, rows, started, full);
      else keepCopy(key + '_checked', started);
    }
    return { rows, changed };
  };

  if (copy && started - copy.full < DAY) {
    const fields = cols.split(',');
    const l = await _listAll(table, 'id,created_at,updated_at,' + cols, 1000);
    if (l.error) return { error: l.error };
    const had = new Map(copy.rows.map(r => [r.id, r]));
    const mark = r => [r.updated_at, ...fields.map(f => r[f])].join('\u0001');
    const need = new Set(l.rows.filter(r => { const o = had.get(r.id); return !o || mark(o) !== mark(r); }).map(r => r.id));
    if (need.size <= FETCH_AT_MOST && need.size <= l.rows.length * 0.4) {
      const f = need.size ? await _fetchIds(table, [...need], l.soft) : { rows: [] };
      if (f.error) return { error: f.error };
      const fresh = new Map(f.rows.map(r => [r.id, r]));
      const rows = [];
      for (const r of l.rows) {
        const x = need.has(r.id) ? fresh.get(r.id) : had.get(r.id);   // one deleted since the list was asked is left out
        if (x) rows.push(x);
      }
      const changed = need.size > 0 || rows.length !== copy.rows.length || rows.some((r, i) => r !== copy.rows[i]);
      return finish(rows, changed, copy.full);
    }
    ctx.limit(GIVE_UP_WHOLE);
  }
  const all = await _listAll(table, '*', 200);
  if (all.error) return { error: all.error };
  return finish(all.rows, true, started);
}

function _checkWithLimit(key, table, cols, copy) {
  return new Promise(resolve => {
    const ctx = { dead: false, timer: 0 };
    ctx.limit = ms => { clearTimeout(ctx.timer); ctx.timer = setTimeout(() => { ctx.dead = true; resolve({ error: { message: 'no answer' } }); }, ms); };
    ctx.limit(copy && Date.now() - copy.full < DAY ? GIVE_UP_CHECK : GIVE_UP_WHOLE);
    _check(key, table, cols, copy, ctx).catch(error => ({ error })).then(r => { clearTimeout(ctx.timer); resolve(r); });
  });
}

// Opens a certificate list.
//   key, table   the saved copy and the database table
//   cols         the small columns that show a certificate has changed
//   list         the element the list is drawn in (the note about a saved copy goes above it)
//   isCurrent()  false once the list has been opened again, so only the newest one draws
//   retry        opens the list again, for the "Try again" button
//   show(rows, late)  puts the rows in the page's own state and draws them; late is true when the
//                     list is already on screen and these rows replace the ones it was drawn from
// The saved copy is drawn at once, then replaced only if the server has something different. After a change made
// from this device the copy is known to be behind, so the server is waited for (up to FRESH_WAIT), then the copy
// is drawn with a note while the answer is still awaited.
export async function loadList({ key, table, cols, list, isCurrent, retry, show }) {
  savedNote(list, null);
  const copy = _readCopy(key);
  const work = navigator.onLine ? _checkWithLimit(key, table, cols, copy) : Promise.resolve({ error: { message: 'offline' } });
  let res;
  if (copy && writtenAt(key) <= copy.checked) {
    show(copy.rows, false);
    // On a good signal the answer comes at once and nothing is said. On a weak one the list on screen may be out of
    // date, so after a moment it says it is still checking.
    const slow = setTimeout(() => { if (isCurrent()) savedNote(list, copy.checked, retry, true); }, SLOW_CHECK);
    res = await work;
    clearTimeout(slow);
    if (!isCurrent()) return;
    if (res.error) savedNote(list, copy.checked, retry);
    else { savedNote(list, null); if (res.changed) show(res.rows, true); }
    return;
  }
  if (list) list.innerHTML = LOADING;
  res = await (copy ? Promise.race([work, new Promise(r => setTimeout(r, FRESH_WAIT, null))]) : work);
  if (!isCurrent()) return;
  if (res && !res.error) { show(res.rows, false); return; }
  if (!copy) { notLoaded(list, retry); return; }
  show(copy.rows, false);
  if (res) { savedNote(list, copy.checked, retry); return; }
  savedNote(list, copy.checked, retry, true);
  res = await work;
  if (!isCurrent()) return;
  if (res.error) { savedNote(list, copy.checked, retry); return; }
  savedNote(list, null);
  if (res.changed) show(res.rows, true);
}

export function savedWhen(ts) {
  const d = new Date(ts), now = new Date();
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return 'today at ' + time;
  const year = d.getFullYear() === now.getFullYear() ? undefined : 'numeric';
  return 'on ' + d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year }) + ' at ' + time;
}

// A list that is showing a saved copy, or could not load, tries again by itself when the connection or the sign-in comes
// back, so nobody has to press "Try again". The buttons are tracked here while they are on screen.
const _tryAgainButtons = new Map();
export function retryShownLists() {
  for (const [btn, retry] of [..._tryAgainButtons]) {
    if (!btn.isConnected) { _tryAgainButtons.delete(btn); continue; }
    if (btn.offsetParent === null) continue;   // its page is not showing: it loads afresh when it is opened
    _tryAgainButtons.delete(btn);              // the list draws a new note, with a new button, if this fails again
    try { retry(); } catch { /* the button is still there to press */ }
  }
}

function _tryAgain(retry) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'btn btn-secondary btn-sm';
  b.textContent = 'Try again';
  b.onclick = () => retry();
  _tryAgainButtons.set(b, retry);
  return b;
}

// The line above a list that is showing a saved copy. With no savedAt it takes the line away. While checking is
// true the server has not answered yet, so there is nothing to try again.
export function savedNote(list, savedAt, retry, checking = false) {
  if (!list) return;
  const id = list.id + '-saved';
  let note = document.getElementById(id);
  if (!savedAt) { note?.remove(); return; }
  if (!note) {
    note = document.createElement('div');
    note.id = id;
    note.className = 'dash2-note saved-note';
    note.setAttribute('role', 'status');
    list.before(note);
  }
  if (checking) { note.replaceChildren('Showing the copy saved ' + savedWhen(savedAt) + '. Checking for changes…'); return; }
  const why = navigator.onLine ? 'Could not get the latest list.' : 'Offline.';
  note.replaceChildren(why + ' Showing the copy saved ' + savedWhen(savedAt) + '.', _tryAgain(retry));
}

// Said when a PDF is made from the certificate's row on the list because the latest version could not be read
export function copyNote() {
  return (navigator.onLine ? 'Could not get the latest version of this certificate' : 'No signal')
    + ', so this PDF is made from the copy saved on this device. It may not show changes made elsewhere.';
}

// In place of a list that could not be read and has no saved copy
export function notLoaded(list, retry) {
  if (!list) return;
  const box = document.createElement('div');
  box.className = 'empty-state';
  box.innerHTML = '<div class="empty-icon">⚡</div><p>' + (navigator.onLine
    ? 'Could not load the list. Check your signal and try again.'
    : 'Offline, and no saved list yet. Open this page once with a signal.') + '</p>';
  const b = _tryAgain(retry);
  b.style.marginTop = '12px';
  box.appendChild(b);
  list.replaceChildren(box);
}
