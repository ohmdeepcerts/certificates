// What this browser keeps once you sign out.
//
// The lists saved for use without a signal, the company settings certificates use (settings.js) and the
// account record of whoever is signed in (keys starting _cache_) are copies of server records. They stay
// while this browser holds a sign-in, including one that has expired where there is no signal, and go once
// it holds none. Certificates waiting to upload (offline.js) and unfinished forms (pat_autosave,
// el_autosave, fire_autosave) can be the only copy of that work, so nothing here removes them.
import { sb, hasSignIn } from './supabase.js';

export { hasSignIn };

// Every copy is written through here: a list still loading at sign-out must not put it back
export function keepCopy(key, value) {
  if (!hasSignIn()) return;
  let text;
  try { text = JSON.stringify(value); } catch { return; }
  keepText(key, text);
}

// The same for a copy that is already text (the lists, which saved-copy.js packs itself)
export function keepText(key, text) {
  if (!hasSignIn()) return;
  try { localStorage.setItem(key, text); } catch {}
}

// Frees space for a copy that matters more than the saved lists, which are saved again when next opened
export function removeListCopies() {
  try {
    Object.keys(localStorage)
      .filter(k => /^_cache_(dashboard|dir_|[a-z]+_history)/.test(k))
      .forEach(k => localStorage.removeItem(k));
  } catch {}
}

// Who this browser is signed in as, whether or not the sign-in can be renewed right now
export function signedInUser() {
  try { return JSON.parse(localStorage.getItem(sb.auth.storageKey))?.user ?? null; } catch { return null; }
}

// Their account record as the server last gave it, for when it cannot be asked
export function keepAccount(profile) {
  if (profile) keepCopy('_cache_profile', profile);
  else try { localStorage.removeItem('_cache_profile'); } catch {}
}
export function savedAccount(userId) {
  try {
    const profile = JSON.parse(localStorage.getItem('_cache_profile'));
    return profile?.id === userId ? profile : null;
  } catch { return null; }
}

export function removeCopiesIfSignedOut() {
  if (hasSignIn()) return;
  try {
    // cp12_autosave_v1 is written but never read back, so it goes with the copies
    Object.keys(localStorage)
      .filter(k => k.startsWith('_cache_') || k === 'cp12_autosave_v1')
      .forEach(k => localStorage.removeItem(k));
  } catch {}
}

export async function signOutHere() {
  const wait = navigator.onLine ? 8000 : 2000;
  await Promise.race([sb.auth.signOut().catch(() => {}), new Promise(r => setTimeout(r, wait))]);
  // Without a signal an expired sign-in cannot be renewed, and the library then leaves it in place
  try {
    Object.keys(localStorage)
      .filter(k => k.startsWith(sb.auth.storageKey))
      .forEach(k => localStorage.removeItem(k));
  } catch {}
  removeCopiesIfSignedOut();
}
