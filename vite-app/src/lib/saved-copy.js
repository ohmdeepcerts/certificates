// ============================================================
//  saved-copy.js — history and directory lists fall back to the
//  copy saved on this device when the server cannot be asked
// ============================================================
import { keepCopy } from './device-data.js';

function _read(key) {
  try {
    const c = JSON.parse(localStorage.getItem(key) || 'null');
    return Array.isArray(c?.data) ? c : null;
  } catch { return null; }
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

// The line above a list that is showing a saved copy. With no savedAt it takes the line away.
export function savedNote(list, savedAt, retry) {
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
