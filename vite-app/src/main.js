// ── Styles ────────────────────────────────────────────────────────────────
// Fonts and icons come with the app, not from outside sites, so they work with no signal
import './vendor/webfonts/webfonts.css';
import './vendor/fontawesome/css/fontawesome.min.css';
import './vendor/fontawesome/css/solid.min.css';
import './vendor/fontawesome/css/regular.min.css';
import './styles/global.css';
import './styles/gas.css';

// ── Theme flash prevention (runs synchronously before paint) ─────────────
try {
  const t = localStorage.getItem('app_theme');
  if (t === 'dark')  document.documentElement.dataset.theme = 'dark';
  else if (t === 'light') document.documentElement.dataset.theme = 'light';
} catch {}

// ── Core imports ──────────────────────────────────────────────────────────
import { sb }                  from './lib/supabase.js';
import { state }               from './lib/state.js';
import { setOfflinePills, syncQueue, resumeSync, refreshSyncBadge } from './lib/offline.js';
import { retryShownLists } from './lib/saved-copy.js';
import { loadAppSettings }     from './lib/settings.js';
import { openUploads }         from './lib/uploads-panel.js';
import { prepareCertFonts }    from './lib/cert-fonts.js';
import { removeCopiesIfSignedOut, signedInUser } from './lib/device-data.js';
import { initAuthParticles }   from './auth/particles.js';
import { onLogin, onLogout, checkAccount, waitingFor, switchAuthTab, doLogin, doLogout,
         doRequestAccess, doForgot, doSetNewPassword,
         doForceChangePassword, toggleAuthPw }      from './auth/auth.js';
import { navigate, toggleSidebar, closeSidebar,
         toggleDesktopSidebar, hardRefresh,
         showSettingsLeaveModal, closeSettingsLeaveModal,
         saveAndNavigate, leaveWithoutSaving }      from './nav/navigation.js';
import { toast, openModal, closeModal, confirm2 }   from './lib/utils.js';

// ── Expose globals needed by inline HTML onclick handlers ─────────────────
// (Temporary shim — will be removed once HTML templates are modularised.)
Object.assign(window, {
  navigate, toggleSidebar, closeSidebar, toggleDesktopSidebar, hardRefresh,
  doLogin, doLogout, doRequestAccess, doForgot, doSetNewPassword,
  doForceChangePassword, switchAuthTab, toggleAuthPw,
  toast, openModal, closeModal, confirm2,
  showSettingsLeaveModal, closeSettingsLeaveModal,
  saveAndNavigate, leaveWithoutSaving,
  openUploads,
});

// The gas A4 form (appliance boxes, signature pads) is built once its code is loaded. That also has to happen
// when someone signs in after the page opened, not only when they were already signed in.
let _gasFormReady = false;
function _initGasForm() {
  if (_gasFormReady || !window.initCP12Form) return;
  _gasFormReady = true;
  window.initCP12Form();
}

// Lazy-load cert modules so they register their own window globals
async function _loadCertGlobals() {
  prepareCertFonts();
  const [pat, gas, el, fire, aov] = await Promise.all([
    import('./certs/pat/form.js'),
    import('./certs/gas/cp12.js'),
    import('./certs/el/wizard.js'),
    import('./certs/fire/wizard.js'),
    import('./certs/aov/wizard.js'),
  ]);
  Object.assign(window, pat);
  Object.assign(window, gas);
  Object.assign(window, el);
  Object.assign(window, fire);
  Object.assign(window, aov);
  const [gasWiz, patWiz, gasPdf, gasPrev, gasHist, dir, eng, settings, patEmail, patPdf, patHist, patScan, gasSig, staff, audit, csv, dash] = await Promise.all([
    import('./certs/gas/wizard.js'),
    import('./certs/pat/wizard.js'),
    import('./certs/gas/pdf.js'),
    import('./certs/gas/preview.js'),
    import('./certs/gas/history.js'),
    import('./directory/directory.js'),
    import('./engineers/engineers.js'),
    import('./settings/settings.js'),
    import('./certs/pat/email.js'),
    import('./certs/pat/pdf.js'),
    import('./certs/pat/history.js'),
    import('./certs/pat/scan.js'),
    import('./certs/gas/signatures.js'),
    import('./staff/staff.js'),
    import('./audit/audit.js'),
    import('./shared/csv.js'),
    import('./dashboard/dashboard.js'),
  ]);
  Object.assign(window, gasWiz);
  Object.assign(window, patWiz);
  Object.assign(window, gasPdf);
  Object.assign(window, gasPrev);
  Object.assign(window, gasHist);
  Object.assign(window, dir);
  Object.assign(window, patHist);
  Object.assign(window, { _showEngineerPicker: eng.showEngineerPicker });
  Object.assign(window, { loadSettingsUI: settings.loadSettingsUI, saveSettings: settings.saveSettings });
  Object.assign(window, { emailPAT: patEmail.emailPAT, emailPATFromList: patEmail.emailPATFromList });
  Object.assign(window, { generatePATPDF: patPdf.generatePATPDF, printPATCertificate: patPdf.printPATCertificate, openPATPDF: patPdf.openPATPDF });
  Object.assign(window, { openScanModal: patScan.openScanModal, closeScanModal: patScan.closeScanModal, handleScanFile: patScan.handleScanFile, runScan: patScan.runScan, renderScanResults: patScan.renderScanResults, addPatScanResults: patScan.addPatScanResults });
  Object.assign(window, gasSig);
  Object.assign(window, { showAddStaffModal: staff.showAddStaffModal, hideAddStaffModal: staff.hideAddStaffModal, doAddStaff: staff.doAddStaff, setStaffPerm: staff.setStaffPerm, toggleStaffActive: staff.toggleStaffActive, resetStaffPassword: staff.resetStaffPassword, approveRequest: staff.approveRequest, rejectRequest: staff.rejectRequest, copyStaffSQL: staff.copyStaffSQL, loadStaff: staff.loadStaff, loadPendingRequests: staff.loadPendingRequests });
  Object.assign(window, { renderAuditPage: audit.renderAuditPage, prevAuditPage: audit.prevAuditPage, nextAuditPage: audit.nextAuditPage, loadAuditLog: audit.loadAuditLog });
  Object.assign(window, { exportPATCSV: csv.exportPATCSV, exportGasCSV: csv.exportGasCSV, exportELCSV: csv.exportELCSV });
  Object.assign(window, { globalSearch: dash.globalSearch, loadDashboard: dash.loadDashboard, loadAnalytics: dash.loadAnalytics, recycleBinRestore: dash.recycleBinRestore, recycleBinPurge: dash.recycleBinPurge, recycleBinPurgeAll: dash.recycleBinPurgeAll, loadCompliance: dash.loadCompliance, filterCompliance: dash.filterCompliance });
}

// ── App init ──────────────────────────────────────────────────────────────
async function init() {
  initAuthParticles();

  if (window.location.hash.includes('type=recovery')) {
    state.inPasswordRecovery = true;
    history.replaceState(null, '', window.location.pathname + window.location.search);
    switchAuthTab('reset');
  } else {
    // Go by the stored sign-in: without a signal an expired one cannot be renewed, but it is still theirs.
    // A sign-in arriving in the address (an emailed link) has to be read by the library first.
    let user = window.location.hash.includes('access_token') ? null : signedInUser();
    if (!user) user = (await sb.auth.getSession()).data.session?.user;
    removeCopiesIfSignedOut();   // left behind by an earlier sign-out, or a sign-in the server has since ended
    if (user) {
      await _loadCertGlobals();
      await onLogin(user);
    }
  }

  sb.auth.onAuthStateChange(async (event, session) => {
    if (event === 'PASSWORD_RECOVERY') {
      state.inPasswordRecovery = true;
      document.getElementById('auth-screen').classList.remove('gone');
      document.getElementById('app').classList.remove('visible');
      document.getElementById('app').style.display = 'none';
      switchAuthTab('reset');
      return;
    }
    // A renewed sign-in: finish whatever was waiting for one. Deferred, as the library is still busy here.
    if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') setTimeout(() => { checkAccount(); resumeSync(); retryShownLists(); }, 0);
    if (event === 'SIGNED_IN' && session && !state.currentUser && !state.inPasswordRecovery
        && waitingFor() !== session.user.id) {
      await _loadCertGlobals();
      await onLogin(session.user);
      _initGasForm();
    }
    if (event === 'SIGNED_OUT') { state.inPasswordRecovery = false; onLogout(); }
  });

  // Signing out without a signal in another tab sends no auth event, so watch the stored sign-in too
  window.addEventListener('storage', e => { if (e.key === sb.auth.storageKey && !e.newValue) onLogout(); });

  // Keyboard shortcuts
  document.getElementById('login-pass')?.addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
  document.getElementById('reg-msg')?.addEventListener('keydown', e => { if (e.key === 'Enter') doRequestAccess(); });
  document.addEventListener('keydown', e => {
    if (e.ctrlKey && e.code === 'KeyS' && state.currentView === 'pat-new') {
      e.preventDefault();
      window.savePAT?.();
    }
  });

  // PAT auto-save every 15s
  setInterval(() => {
    if (state.currentView === 'pat-new' && window.patApps?.length) {
      try { localStorage.setItem('pat_autosave', JSON.stringify(window.getPATFormData?.())); } catch {}
    }
  }, 15000);

  // CP12 form init (gas), when already signed in at page load
  _initGasForm();

  // Service worker — detect updates and show full-screen update modal with changelog
  if ('serviceWorker' in navigator) {
    const hadController = !!navigator.serviceWorker.controller;
    let _swUpdating = false;

    function _showUpdateModal(vData) {
      if (document.getElementById('sw-upd-modal')) return;
      const allChanges = vData?.changes || [];
      const newCount = vData?.new || Math.min(3, allChanges.length);
      const changes = allChanges.slice(0, newCount);
      const version = vData?.v ? ' v' + vData.v : '';
      const changesHtml = changes.length
        ? '<ul style="margin:14px 0 0;padding:0 0 0 18px;text-align:left;max-height:200px;overflow-y:auto">'
          + changes.map(c => '<li style="margin-bottom:6px;font-size:13px;line-height:1.5;color:var(--text)">' + c + '</li>').join('')
          + '</ul>'
        : '';
      const overlay = document.createElement('div');
      overlay.id = 'sw-upd-modal';
      overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px';
      overlay.innerHTML =
        '<div style="background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:16px;padding:28px 24px;max-width:420px;width:100%;box-shadow:0 24px 64px rgba(0,0,0,.35);text-align:center">'
        + '<i class="fa-solid fa-wand-magic-sparkles" style="font-size:30px;color:var(--accent);display:block;margin-bottom:12px"></i>'
        + '<div style="font-size:18px;font-weight:700;margin-bottom:6px">App Updated' + version + '</div>'
        + '<div style="font-size:13px;color:var(--muted)">Here\'s what\'s new in this update</div>'
        + changesHtml
        + '<div style="display:flex;gap:8px;margin-top:18px">'
        + '<button onclick="document.getElementById(\'sw-upd-modal\').remove()" style="flex:1;background:transparent;border:1px solid var(--border);color:var(--muted);padding:11px 16px;border-radius:8px;cursor:pointer;font-size:14px;font-weight:600">Update Later</button>'
        + '<button onclick="window.location.reload()" style="flex:2;background:var(--accent);border:none;color:#fff;padding:11px 16px;border-radius:8px;cursor:pointer;font-size:14px;font-weight:700">Update Now</button>'
        + '</div>'
        + '</div>';
      document.body.appendChild(overlay);
    }

    // A lazy-loaded file that fails to load usually means this tab is on a build that has been replaced
    window.addEventListener('vite:preloadError', () => {
      fetch('/certificates/version.json?t=' + Date.now())
        .then(r => r.json())
        .then(vData => _showUpdateModal(vData))
        .catch(() => toast('Could not load that screen — check your connection and try again', 'error'));
    });

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || _swUpdating) return;
      _swUpdating = true;
      fetch('/certificates/version.json?t=' + Date.now())
        .then(r => r.json())
        .then(vData => _showUpdateModal(vData))
        .catch(() => _showUpdateModal(null));
    });
    navigator.serviceWorker.register('/certificates/sw.js')
      .then(reg => { setInterval(() => reg.update(), 60000); })
      .catch(() => {});
  }

  // Online / offline handlers
  let _netPillTick = null;
  window.addEventListener('online', () => {
    clearInterval(_netPillTick);
    setOfflinePills(false);
    checkAccount();
    syncQueue();
    retryShownLists();
  });
  // Coming back to the app, or waking the computer: lists showing a saved copy try again at once
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') retryShownLists(); });
  window.addEventListener('focus', retryShownLists);
  window.addEventListener('offline', () => {
    setOfflinePills(true);
    refreshSyncBadge();
    _netPillTick = setInterval(() => {
      if (!navigator.onLine) setOfflinePills(true);
      else clearInterval(_netPillTick);
    }, 30000);
  });
  if (!navigator.onLine) setOfflinePills(true);
}

init();
