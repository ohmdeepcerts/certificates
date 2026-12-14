import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = 'https://iihnfgmsfshrgrhargxz.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlpaG5mZ21zZnNocmdyaGFyZ3h6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgzNTA1MDAsImV4cCI6MjEwMzkyNjUwMH0.h3N4tW20cByuA28lmbYd5iSsfJoQ7lelvzWDKHMfK5Q';

export function hasSignIn() {
  try { return !!localStorage.getItem(sb.auth.storageKey); } catch { return false; }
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
  return fetch(input, init);
}

export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  global: { fetch: _fetch },
});
