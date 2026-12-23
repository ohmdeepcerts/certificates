import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = 'https://iihnfgmsfshrgrhargxz.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlpaG5mZ21zZnNocmdyaGFyZ3h6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgzNTA1MDAsImV4cCI6MjEwMzkyNjUwMH0.h3N4tW20cByuA28lmbYd5iSsfJoQ7lelvzWDKHMfK5Q';

export function hasSignIn() {
  try { return !!localStorage.getItem(sb.auth.storageKey); } catch { return false; }
}

// The list of each kind of certificate is saved on the device (saved-copy.js). A save, a delete or a restore made
// from this device changes what the server holds, so a list opened afterwards has to wait for the server instead
// of showing the saved copy first. The time of the last such change is noted here, per saved list.
export const SAVED_LISTS = { gas_certs: '_cache_gas_history', pat_reports: '_cache_pat_history', el_certs: '_cache_el_history', fire_certs: '_cache_fire_history', aov_certs: '_cache_aov_history' };
const _written = {};

function _noteWrite(key) {
  const now = Date.now();
  _written[key] = now;
  try { localStorage.setItem(key + '_written', String(now)); } catch {}
}

// When a change to this kind of certificate was last sent from this device (0 if never)
export function writtenAt(key) {
  let saved = 0;
  try { saved = +localStorage.getItem(key + '_written') || 0; } catch {}
  return Math.max(_written[key] || 0, saved);
}

// While someone is signed in but the sign-in cannot be renewed (no signal), the library sends their
// requests without it. The server answers those with nothing, so a change can look saved when it was
// not. Fail them instead, so the app treats it as having no connection.
function _fetch(input, init) {
  const url = input?.url ?? String(input);
  if (!url.includes('/auth/v1/')
      && new Headers(init?.headers).get('Authorization') === `Bearer ${SUPABASE_ANON_KEY}`
      && hasSignIn()) {
    return Promise.reject(new TypeError('No connection: your sign-in has not renewed yet'));
  }
  const method = String(init?.method || input?.method || 'GET').toUpperCase();
  const key = method === 'GET' || method === 'HEAD' ? null : SAVED_LISTS[(url.match(/\/rest\/v1\/([a-z_]+)/) || [])[1]];
  if (!key) return fetch(input, init);
  // Noted when the change is sent and again when it has been answered, so a list checked in between is not trusted
  _noteWrite(key);
  const sent = fetch(input, init);
  sent.then(() => _noteWrite(key), () => _noteWrite(key));
  return sent;
}

export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  global: { fetch: _fetch },
});
