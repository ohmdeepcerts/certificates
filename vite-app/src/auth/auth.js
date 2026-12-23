import { sb } from '../lib/supabase.js';
import { state } from '../lib/state.js';
import { showOverlay, hideOverlay, toast, confirm2, applyStoredTheme, _restoreDesktopSidebar, _refreshSyncBadge } from '../lib/utils.js';
import { loadAppSettings, applySavedSettings, getSetting } from '../lib/settings.js';
import { signOutHere, removeCopiesIfSignedOut, hasSignIn, keepAccount, savedAccount } from '../lib/device-data.js';
import { queueCount } from '../lib/offline.js';
import { navigate } from '../nav/navigation.js';
import { applySidebarPermissions, _rolePerms, canNavigate } from './permissions.js';

// ── Auth tabs ──────────────────────────────────────────────────────────────
export function switchAuthTab(tab) {
  document.querySelectorAll('#auth-screen .auth-tabs .auth-tab').forEach(t => t.classList.remove('on'));
  document.querySelectorAll('#auth-screen .auth-panel').forEach(p => p.classList.remove('on'));
  clearAuthError();
  const tabBar = document.getElementById('auth-tab-bar');
  if (tabBar) tabBar.style.display = (tab === 'forgot' || tab === 'reset') ? 'none' : 'flex';
  if (tab === 'login') {
    document.getElementById('auth-login').classList.add('on');
    document.querySelectorAll('#auth-screen .auth-tabs .auth-tab')[0].classList.add('on');
  } else if (tab === 'register') {
    document.getElementById('auth-register').classList.add('on');
    document.querySelectorAll('#auth-screen .auth-tabs .auth-tab')[1].classList.add('on');
  } else if (tab === 'forgot') {
    document.getElementById('auth-forgot').classList.add('on');
  } else if (tab === 'reset') {
    document.getElementById('auth-reset').classList.add('on');
  }
}
export function toggleAuthPw(inputId, btn) {
  const inp = document.getElementById(inputId);
  if (!inp) return;
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  btn.querySelector('i').className = show ? 'fa-solid fa-eye-slash' : 'fa-solid fa-eye';
}
export function clearAuthError() {
  const e = document.getElementById('auth-err');
  if (e) { e.classList.remove('on'); e.textContent = ''; }
}
export function showAuthError(msg) {
  const e = document.getElementById('auth-err');
  if (e) { e.textContent = msg; e.classList.add('on'); }
}

// ── Sign-in / sign-up ─────────────────────────────────────────────────────
export async function doLogin() {
  const email = document.getElementById('login-email').value.trim();
  const pass  = document.getElementById('login-pass').value;
  if (!email || !pass) { showAuthError('Please enter email and password.'); return; }
  showOverlay('Signing in…');
  const { error } = await sb.auth.signInWithPassword({ email, password: pass });
  hideOverlay();
  if (error) showAuthError(error.message);
}
export async function doRequestAccess() {
  const name  = document.getElementById('reg-name').value.trim();
  const email = document.getElementById('reg-email').value.trim().toLowerCase();
  const msg   = document.getElementById('reg-msg')?.value.trim() ?? '';
  if (!name || !email) { showAuthError('Name and email are required.'); return; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showAuthError('Enter a valid email address.'); return; }
  showOverlay('Sending request…');
  const { error } = await sb.from('staff_requests').insert({ full_name: name, email, message: msg || null, status: 'pending' });
  hideOverlay();
  if (error) { showAuthError('Could not send request: ' + error.message); return; }
  document.getElementById('reg-name').value = '';
  document.getElementById('reg-email').value = '';
  if (document.getElementById('reg-msg')) document.getElementById('reg-msg').value = '';
  clearAuthError();
  switchAuthTab('login');
  toast('Access request sent! An admin will review it and set up your account.', 'success', 7000);
}
export async function doForgot() {
  const email = document.getElementById('forgot-email').value.trim();
  if (!email) { showAuthError('Enter your email.'); return; }
  const { error } = await sb.auth.resetPasswordForEmail(email, {
    redirectTo: 'https://ohmdeepcerts.github.io/certificates/',
  });
  if (error) showAuthError(error.message);
  else { toast('Reset email sent!', 'success'); switchAuthTab('login'); }
}
export async function doSetNewPassword() {
  const p  = document.getElementById('reset-pass').value;
  const p2 = document.getElementById('reset-pass2').value;
  if (p.length < 8) { showAuthError('Password must be at least 8 characters.'); return; }
  if (p !== p2) { showAuthError('Passwords do not match.'); return; }
  const { data, error } = await sb.auth.updateUser({ password: p });
  if (error) { showAuthError(error.message); return; }
  showOverlay('Password updated! Signing you in…'); // also stops a second tap
  // An admin's "Reset password" flags the account to change its password. That has now happened, so clear
  // the flag, or they are asked for another new one at sign-in.
  await sb.from('profiles').update({ must_change_password: false }).eq('id', data.user.id);
  // Start the app again instead of calling onLogin here: a page opened from a reset link has not loaded the
  // certificate code, and a normal start with the saved session loads it and builds the gas form.
  // inPasswordRecovery stays set so nothing signs in before the reload.
  setTimeout(() => window.location.reload(), 1200);
}
export async function doLogout() {
  const waiting = await queueCount();
  const msg = ['Anything on screen that you have not saved will be cleared.'];
  if (waiting) msg.push(waiting === 1
    ? '1 certificate has not uploaded yet. It stays on this device and uploads when you next sign in.'
    : `${waiting} certificates have not uploaded yet. They stay on this device and upload when you next sign in.`);
  if (!navigator.onLine) msg.push('You have no signal, so you cannot sign back in until you are online.');
  if (!await confirm2('Sign out?', msg.join(' '))) return;
  showOverlay('Signing out…');
  await signOutHere();
  window.location.reload();   // the page still holds records on screen and in memory
}

// ── onLogin / onLogout ────────────────────────────────────────────────────
// The account record says what someone may do. When the server cannot be asked (no signal, or the request
// fails), the app goes by the record last saved on this device and keeps asking until it is answered.
// Until then nobody is signed out.
const ANSWER_WAIT_MS = 6000;
const ASK_EVERY_MS = 20000;
let _pending = null;    // { user, open } until the server has answered
let _timer = null;
let _checking = false;

// Resolves to { profile } (null when the server holds no record), or to null when it could not be asked
function _readAccount(userId) {
  if (!navigator.onLine) return Promise.resolve(null);
  const ask = (async () => {
    const { data: { session } } = await sb.auth.getSession();   // renews an expired sign-in first
    if (session?.user.id !== userId) return null;              // only their own sign-in can answer
    const { data, error } = await sb.from('profiles').select('*').eq('id', userId).single();
    if (error && error.code !== 'PGRST116') return null;        // PGRST116: there is no record
    keepAccount(data);
    return { profile: data };
  })().catch(() => null);
  return Promise.race([ask, new Promise(r => setTimeout(r, ANSWER_WAIT_MS, null))]);
}

export async function onLogin(user, answer) {
  _stopAsking();
  clearAuthError();
  document.getElementById('pwa-gate-msg')?.remove();
  state.currentUser = user;
  document.getElementById('auth-screen').classList.add('gone');
  document.getElementById('app').classList.add('visible');
  document.getElementById('app').style.display = 'flex';
  _restoreDesktopSidebar();
  _refreshSyncBadge();

  answer ??= await _readAccount(user.id);
  if (_signInEnded()) { onLogout(); return; }
  const saved = answer ? null : savedAccount(user.id);

  // A browser tab is for admins only, and here nothing says whether this is one
  if (!answer && !saved && !_isInstalled()) {
    _waitOutside(user);
    showAuthError('Could not load your account. Check your signal: the app opens by itself when it can.');
    return;
  }
  state.currentProfile = (answer ? answer.profile : saved) ?? _basicProfile(user);

  if (answer && state.currentProfile.is_active === false) return _switchedOff();

  // After the check, as a switched-off account's uploads are refused. Offline, this just shows what is waiting.
  const { syncQueue } = await import('../lib/offline.js');
  syncQueue();

  _showWho();
  if (answer) await loadAppSettings();   // otherwise read when the server answers
  else applySavedSettings();             // meanwhile certificates use the copy saved on this device
  applyStoredTheme();
  updateSidebarAppName();

  if (!_isInstalled() && !_isAdminAccount()) {
    if (answer) return _refuseBrowserTab();
    _showInstallNotice();
    _waitOutside(user);
    return;
  }

  if (!answer) _askUntilAnswered(user, true);
  else if (state.currentProfile.must_change_password) return _askNewPassword();

  _goHome();
}

export function onLogout() {
  _stopAsking();
  removeCopiesIfSignedOut();
  state.currentUser = null; state.currentProfile = null;
  _showSignIn();
  clearAuthError();
}

// The person a notice on the sign-in screen is waiting for, if any
export const waitingFor = () => (_pending && !_pending.open ? _pending.user.id : null);

// Asks again for an account the server has not answered for yet
export async function checkAccount() {
  if (!_pending || _checking) return;
  if (_signInEnded()) { onLogout(); return; }
  const { user, open } = _pending;
  _checking = true;
  try {
    const answer = await _readAccount(user.id);
    if (_pending?.user !== user) return;   // signed out or signed in again meanwhile
    if (_signInEnded()) { onLogout(); return; }
    if (!answer) return;
    if (open) await _confirm(user, answer.profile);
    else await onLogin(user, answer);
  } finally {
    _checking = false;
  }
}

// The server has now answered for someone who was let in on the saved record
async function _confirm(user, profile) {
  _stopAsking();
  state.currentProfile = profile ?? _basicProfile(user);
  if (state.currentProfile.is_active === false) return _switchedOff();
  if (!_isInstalled() && !_isAdminAccount()) return _refuseBrowserTab();
  _showWho();
  await loadAppSettings();
  applyStoredTheme();
  updateSidebarAppName();
  if (!canNavigate(state.currentView)) _goHome();
  if (state.currentProfile.must_change_password) _askNewPassword();
  const { syncQueue } = await import('../lib/offline.js');
  syncQueue();
}

// The server has ended the sign-in (not merely failed to renew it, which leaves it stored). A browser
// that refuses to store anything keeps sign-ins in memory, where this cannot be told.
function _signInEnded() {
  if (hasSignIn()) return false;
  try { localStorage.setItem('_probe', '1'); localStorage.removeItem('_probe'); return true; } catch { return false; }
}

function _askUntilAnswered(user, open) {
  _pending = { user, open };
  _timer ??= setInterval(checkAccount, ASK_EVERY_MS);
}
function _stopAsking() {
  clearInterval(_timer);
  _timer = null;
  _pending = null;
}

// Back to the sign-in screen with the sign-in kept, until the server answers
function _waitOutside(user) {
  _showSignIn();
  state.currentUser = null; state.currentProfile = null;
  _askUntilAnswered(user, false);
}

function _showSignIn() {
  document.getElementById('app').classList.remove('visible');
  document.getElementById('app').style.display = 'none';
  document.getElementById('auth-screen').classList.remove('gone');
}

function _isInstalled() {
  return window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone === true
    || document.referrer.includes('android-app://');
}
const _isAdminAccount = () => (state.currentProfile.role ?? 'engineer') === 'admin';
const _basicProfile = user => ({ id: user.id, email: user.email, full_name: user.email, role: 'engineer' });

function _showInstallNotice() {
  if (document.getElementById('pwa-gate-msg')) return;
  const pwaDiv = document.createElement('div');
  pwaDiv.id = 'pwa-gate-msg';
  pwaDiv.style.cssText = 'background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:32px 24px;max-width:400px;margin:40px auto;text-align:center;font-family:inherit';
  pwaDiv.innerHTML = '<div style="font-size:42px;margin-bottom:12px">📲</div><div style="font-size:18px;font-weight:700;color:var(--text);margin-bottom:8px">Install Required</div><div style="font-size:14px;color:var(--muted);margin-bottom:20px;line-height:1.6">Please install this app before logging in. In your browser tap <strong>Share → Add to Home Screen</strong> (iOS) or the install icon in the address bar (Android / Chrome).</div>';
  document.getElementById('auth-screen').appendChild(pwaDiv);
}

async function _refuseBrowserTab() {
  _showSignIn();
  _showInstallNotice();
  await signOutHere();
  state.currentUser = null; state.currentProfile = null;
}

// Sign-out clears the sign-in screen's message, so show ours afterwards
async function _switchedOff() {
  await signOutHere();
  onLogout();
  showAuthError('This account is switched off. Ask your administrator to activate it.');
}

function _showWho() {
  const name = state.currentProfile.full_name ?? state.currentProfile.email ?? 'User';
  document.getElementById('user-name-display').textContent = name;
  document.getElementById('user-role-display').textContent = state.currentProfile.role ?? 'engineer';
  document.getElementById('user-avatar').textContent = (name[0] ?? 'U').toUpperCase();
  applySidebarPermissions(state.currentProfile.role ?? 'engineer');
}

function _askNewPassword() {
  document.getElementById('force-pw-error').textContent = '';
  document.getElementById('force-pw-new').value = '';
  document.getElementById('force-pw-confirm').value = '';
  document.getElementById('force-pw-modal').classList.remove('hidden');
}

function _goHome() {
  const { hasFull, hasPAT, hasGas, hasEL, hasFire, hasAOV } = _rolePerms(state.currentProfile.role ?? 'engineer');
  if (!hasFull) {
    if (hasPAT) navigate('pat-history');
    else if (hasGas) navigate('gas-history');
    else if (hasEL) navigate('el-history');
    else if (hasFire) navigate('fire-history');
    else if (hasAOV) navigate('aov-history');
    else navigate('settings');
  } else {
    navigate('dashboard');
  }
}

export function updateSidebarAppName() {
  const n = document.getElementById('sidebar-app-name');
  if (n) n.textContent = getSetting('company_name', 'OHM Certificates');
}

// Force change password (first login)
export async function doForceChangePassword() {
  const p  = document.getElementById('force-pw-new').value;
  const p2 = document.getElementById('force-pw-confirm').value;
  const errEl = document.getElementById('force-pw-error');
  if (p.length < 8) { if (errEl) errEl.textContent = 'Password must be at least 8 characters.'; return; }
  if (p !== p2)     { if (errEl) errEl.textContent = 'Passwords do not match.'; return; }
  showOverlay('Updating password…');
  const { error } = await sb.auth.updateUser({ password: p });
  if (error) { hideOverlay(); if (errEl) errEl.textContent = error.message; return; }
  await sb.from('profiles').update({ must_change_password: false }).eq('id', state.currentUser.id);
  hideOverlay();
  document.getElementById('force-pw-modal').classList.add('hidden');
  toast('Password set successfully!', 'success');
  navigate('dashboard');
}
