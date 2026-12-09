import { sb } from '../lib/supabase.js';
import { state } from '../lib/state.js';
import { toast, showOverlay, hideOverlay, confirm2, esc } from '../lib/utils.js';
import { navigate } from '../nav/navigation.js';
import { getSetting } from '../lib/settings.js';
import { patFd } from '../certs/pat/form.js';
import { hlText, sortByWordStart } from '../lib/search.js';

let _gsTimer = null;
let _compAll = [];
let _dashChartMonthly = null;
let _dashChartMix = null;

// ========== RECYCLE BIN ==========
let _binItems = [];   // exactly what the page lists: "Delete All" removes these and nothing else

export async function loadRecycleBin() {
  if (!_isAdminUser()) { toast('Admin access required', 'warn'); return; }
  const el = document.getElementById('recycle-bin-list');
  if (!el) return;
  el.innerHTML = '<div class="empty-state"><div class="empty-icon">⏳</div><p>Loading…</p></div>';
  try {
    const _colCheck = await sb.from('pat_reports').select('deleted_at,deleted_by').limit(1);
    if (_colCheck.error && /deleted_at|deleted_by/.test(_colCheck.error.message || '')) {
      el.innerHTML = '<div class="empty-state"><div class="empty-icon">⚙️</div><p style="max-width:400px">Recycle Bin requires a one-time database migration.<br><br>Go to <strong>Settings → Backend → Staff Setup</strong>, copy the SQL, and run Step 8 in your <a href="https://supabase.com/dashboard/project/iihnfgmsfshrgrhargxz/sql/new" target="_blank" style="color:var(--accent)">Supabase SQL Editor</a>.</p></div>';
      return;
    }
    const firstLine = s => (s || '').split('\n')[0].trim();
    const when = d => (d && patFd(d) !== '—') ? patFd(d) : '';
    const gone = q => q.not('deleted_at', 'is', null).order('deleted_at', { ascending: false });
    const results = await Promise.all([
      gone(sb.from('pat_reports').select('id,ref_number,status,test_date,property_address,deleted_at,deleted_by')),
      gone(sb.from('gas_certs').select('id,ref_number,status,cert_date,install_address,deleted_at,deleted_by')),
      gone(sb.from('el_certs').select('id,ref_number,premises_name,test_date,deleted_at,deleted_by,created_at')),
      gone(sb.from('fire_certs').select('id,ref_number,premises_address,cert_type,outcome,test_date,deleted_at,deleted_by'))
    ]);
    // Say so when a list could not be read, rather than showing a bin that looks emptier than it is
    const failed = results.map((r, n) => r.error ? ['PAT', 'Gas', 'EL', 'Fire alarm'][n] + ' (' + r.error.message + ')' : null).filter(Boolean);
    const [{ data: pats }, { data: gases }, { data: els }, { data: fires }] = results;
    const items = [
      ...(pats || []).map(r => ({ tbl: 'pat_reports', type: 'PAT', id: r.id, label: r.ref_number || '(no number)', sub: [firstLine(r.property_address), when(r.test_date)].filter(Boolean).join(' · '), deleted_at: r.deleted_at, deleted_by: r.deleted_by })),
      ...(gases || []).map(r => ({ tbl: 'gas_certs', type: 'Gas CP12', id: r.id, label: r.ref_number || firstLine(r.install_address).slice(0, 40) || r.id.slice(-6).toUpperCase(), sub: [r.ref_number ? firstLine(r.install_address) : '', when(r.cert_date)].filter(Boolean).join(' · '), deleted_at: r.deleted_at, deleted_by: r.deleted_by })),
      ...(els || []).map(r => ({ tbl: 'el_certs', type: 'EL', id: r.id, label: r.ref_number || r.premises_name || r.id.slice(-6).toUpperCase(), sub: [r.ref_number ? r.premises_name : '', when(r.test_date)].filter(Boolean).join(' · '), deleted_at: r.deleted_at, deleted_by: r.deleted_by })),
      ...(fires || []).map(r => ({ tbl: 'fire_certs', type: 'Fire Alarm', id: r.id, label: r.ref_number || firstLine(r.premises_address).slice(0, 40) || r.id.slice(-6).toUpperCase(), sub: [r.ref_number ? firstLine(r.premises_address) : '', when(r.test_date)].filter(Boolean).join(' · '), deleted_at: r.deleted_at, deleted_by: r.deleted_by }))
    ].sort((a, b) => new Date(b.deleted_at) - new Date(a.deleted_at));
    _binItems = items;

    // Fetch names for all who-deleted UUIDs
    const byUids = [...new Set(items.map(i => i.deleted_by).filter(Boolean))];
    const nameMap = {};
    if (byUids.length) {
      const { data: profiles } = await sb.from('profiles').select('id,full_name,email').in('id', byUids);
      (profiles || []).forEach(p => { nameMap[p.id] = p.full_name || p.email || 'Unknown'; });
    }

    const warning = failed.length
      ? `<div style="background:#fef3c7;border:1px solid #f59e0b;color:#92400e;border-radius:var(--radius);padding:10px 14px;margin-bottom:12px;font-size:13px">Some lists could not be loaded, so this page may not show everything in the Recycle Bin: ${esc(failed.join('; '))}. Delete All is switched off until this is fixed.</div>`
      : '';
    if (!items.length) { el.innerHTML = warning || '<div class="empty-state"><div class="empty-icon">🗑️</div><p>Recycle Bin is empty</p></div>'; return; }

    const purgeAllBtn = failed.length ? '' : `<button class="btn btn-sm" style="background:#fee2e2;color:#dc2626;border-color:#fca5a5;margin-bottom:14px" onclick="recycleBinPurgeAll()"><i class="fa-solid fa-trash" style="margin-right:6px"></i>Delete All (${items.length})</button>`;

    el.innerHTML = warning + `<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
        <div style="font-size:13px;color:var(--muted)">${items.length} deleted item${items.length === 1 ? '' : 's'}</div>
        ${purgeAllBtn}
      </div>`
      + items.map(i => {
        const deletedBy = i.deleted_by ? (nameMap[i.deleted_by] || 'Unknown') : 'Unknown';
        const deletedDate = new Date(i.deleted_at).toLocaleDateString('en-GB');
        const typeColor = i.type === 'PAT' ? '#1d4ed8' : i.type === 'Gas CP12' ? '#b45309' : i.type === 'EL' ? '#15803d' : '#7c3aed';
        return `<div style="display:flex;align-items:center;gap:12px;padding:12px 14px;border:1px solid var(--border);border-radius:var(--radius);margin-bottom:8px;background:var(--surface)">
          <div style="flex:1;min-width:0">
            <div style="font-weight:600;font-size:13px">${esc(i.label)} <span style="font-size:11px;background:${typeColor}1a;color:${typeColor};padding:2px 7px;border-radius:999px;margin-left:4px;font-weight:600">${i.type}</span></div>
            ${i.sub ? `<div style="font-size:12px;color:var(--muted)">${esc(i.sub)}</div>` : ''}
            <div style="font-size:11px;color:var(--muted);margin-top:2px">Deleted ${deletedDate} by <strong>${esc(deletedBy)}</strong></div>
          </div>
          <button class="btn btn-secondary btn-sm" onclick="recycleBinRestore('${i.tbl}','${i.id}')">↩ Restore</button>
          <button class="btn btn-sm" style="background:#fee2e2;color:#dc2626;border-color:#fca5a5" onclick="recycleBinPurge('${i.tbl}','${i.id}')">🗑 Delete</button>
        </div>`;
      }).join('');
  } catch (e) { el.innerHTML = '<div class="empty-state"><p>Error: ' + esc(e.message) + '</p></div>'; }
}

export async function recycleBinRestore(tbl, id) {
  // Only a returned row means it was restored: a change refused on permission grounds raises no error
  const { data, error } = await sb.from(tbl).update({ deleted_at: null, deleted_by: null }).eq('id', id).select('id');
  if (error || !data?.length) { toast('Restore failed: ' + (error?.message || 'you are not allowed to change this certificate'), 'error'); return; }
  toast('Restored', 'success'); loadRecycleBin();
}

export function recycleBinPurge(tbl, id) {
  confirm2('Permanently Delete', 'This cannot be undone. Remove this certificate from the database forever?', async () => {
    const { data, error } = await sb.from(tbl).delete().eq('id', id).select('id');
    if (error || !data?.length) { toast('Delete failed: ' + (error?.message || 'you are not allowed to delete this certificate'), 'error'); return; }
    toast('Permanently deleted', 'warn'); loadRecycleBin();
  });
}

export function recycleBinPurgeAll() {
  const shown = _binItems.slice();   // the items on screen; never anything hidden from the list
  confirm2('Delete All', `Permanently delete the ${shown.length} item${shown.length === 1 ? '' : 's'} listed here? This cannot be undone.`, async () => {
    const errs = [];
    for (const tbl of ['pat_reports', 'gas_certs', 'el_certs', 'fire_certs']) {
      const ids = shown.filter(i => i.tbl === tbl).map(i => i.id);
      if (!ids.length) continue;
      const { data, error } = await sb.from(tbl).delete().in('id', ids).select('id');
      if (error) errs.push(tbl + ': ' + error.message);
      else if (data.length < ids.length) errs.push(tbl + ': ' + (ids.length - data.length) + ' could not be deleted (not allowed)');
    }
    if (errs.length) { toast('Some deletes failed: ' + errs.join('; '), 'error'); }
    else { toast('All listed items permanently deleted', 'warn'); }
    loadRecycleBin();
  });
}

// ========== ANALYTICS ==========
export async function loadAnalytics() {
  const el = document.getElementById('analytics-content');
  if (!el) return;
  el.innerHTML = '<div class="empty-state"><div class="empty-icon">⏳</div><p>Loading…</p></div>';
  try {
    const now = new Date();
    const months = [];
    for (let i = 5; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); months.push({ label: d.toLocaleString('default', { month: 'short', year: '2-digit' }), ym: d.getFullYear() + '-' + (d.getMonth() + 1).toString().padStart(2, '0') }); }
    const cutoff = new Date(now.getFullYear(), now.getMonth() - 5, 1).toISOString();
    const _aFallback = async (q, qFb) => { const r = await q; return (r.error && (r.error.message || '').includes('deleted_at')) ? qFb : r; };
    const [{ data: pats }, { data: gases }, { data: els }] = await Promise.all([
      _aFallback(sb.from('pat_reports').select('id,status,test_date,created_at').gte('created_at', cutoff).is('deleted_at', null), sb.from('pat_reports').select('id,status,test_date,created_at').gte('created_at', cutoff)),
      _aFallback(sb.from('gas_certs').select('id,status,cert_date,created_at').gte('created_at', cutoff).is('deleted_at', null), sb.from('gas_certs').select('id,status,cert_date,created_at').gte('created_at', cutoff)),
      _aFallback(sb.from('el_certs').select('id,outcome,created_at').gte('created_at', cutoff).is('deleted_at', null), sb.from('el_certs').select('id,outcome,created_at').gte('created_at', cutoff))
    ]);
    const mkBuckets = () => Object.fromEntries(months.map(m => [m.ym, 0]));
    const patM = mkBuckets(), patDoneM = mkBuckets(), gasM = mkBuckets(), gasDoneM = mkBuckets(), elM = mkBuckets(), elSatM = mkBuckets();
    const ym = d => { const dt = new Date(d); return dt.getFullYear() + '-' + (dt.getMonth() + 1).toString().padStart(2, '0'); };
    (pats || []).forEach(r => { const k = ym(r.created_at); if (k in patM) { patM[k]++; if (r.status === 'completed') patDoneM[k]++; } });
    (gases || []).forEach(r => { const k = ym(r.created_at); if (k in gasM) { gasM[k]++; if (r.status === 'completed') gasDoneM[k]++; } });
    (els || []).forEach(r => { const k = ym(r.created_at); if (k in elM) { elM[k]++; if (r.outcome === 'SATISFACTORY') elSatM[k]++; } });
    const maxVal = Math.max(1, ...months.map(m => patM[m.ym] + gasM[m.ym] + elM[m.ym]));
    const bar = (v, total, color) => { const pct = Math.round((v / maxVal) * 100); return `<div title="${v}" style="height:${pct}%;min-height:${v ? 3 : 0}px;background:${color};border-radius:3px 3px 0 0;transition:height .3s"></div>`; };
    const totPat = (pats || []).length, totPDone = (pats || []).filter(r => r.status === 'completed').length;
    const totGas = (gases || []).length, totGDone = (gases || []).filter(r => r.status === 'completed').length;
    const totEl = (els || []).length, totElSat = (els || []).filter(r => r.outcome === 'SATISFACTORY').length;
    el.innerHTML = `
    <div class="stat-grid" style="margin-bottom:24px">
      <div class="stat-card accent"><div class="stat-label">PAT (6 months)</div><div class="stat-value">${totPat}</div><div class="stat-sub">${totPDone} completed</div></div>
      <div class="stat-card success"><div class="stat-label">Gas CP12 (6 months)</div><div class="stat-value">${totGas}</div><div class="stat-sub">${totGDone} completed</div></div>
      <div class="stat-card" style="background:var(--surface2)"><div class="stat-label">EL (6 months)</div><div class="stat-value">${totEl}</div><div class="stat-sub">${totElSat} satisfactory</div></div>
    </div>
    <div style="background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);padding:20px;margin-bottom:16px">
      <div style="font-weight:700;font-size:14px;margin-bottom:16px">Monthly Volume — Last 6 Months</div>
      <div style="display:flex;align-items:flex-end;gap:12px;height:140px;padding-bottom:24px;position:relative">
        ${months.map(m => `<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:0">
          <div style="width:100%;flex:1;display:flex;flex-direction:column;justify-content:flex-end;gap:2px">
            ${bar(patM[m.ym], maxVal, '#3b82f6')}
            ${bar(gasM[m.ym], maxVal, '#f59e0b')}
            ${bar(elM[m.ym], maxVal, '#8b5cf6')}
          </div>
          <div style="font-size:10px;color:var(--muted);margin-top:6px;white-space:nowrap">${m.label}</div>
        </div>`).join('')}
      </div>
      <div style="display:flex;gap:16px;font-size:12px;color:var(--muted);margin-top:8px">
        <span><span style="display:inline-block;width:10px;height:10px;background:#3b82f6;border-radius:2px;margin-right:4px"></span>PAT</span>
        <span><span style="display:inline-block;width:10px;height:10px;background:#f59e0b;border-radius:2px;margin-right:4px"></span>Gas</span>
        <span><span style="display:inline-block;width:10px;height:10px;background:#8b5cf6;border-radius:2px;margin-right:4px"></span>EL</span>
      </div>
    </div>
    <div style="background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);padding:20px">
      <div style="font-weight:700;font-size:14px;margin-bottom:12px">Completion Rates (6 months)</div>
      ${[{ label: 'PAT', done: totPDone, total: totPat, color: '#3b82f6' }, { label: 'Gas CP12', done: totGDone, total: totGas, color: '#f59e0b' }, { label: 'EL', done: totElSat, total: totEl, color: '#8b5cf6' }].map(({ label, done, total, color }) => {
      const pct = total ? Math.round((done / total) * 100) : 0;
      return `<div style="margin-bottom:14px">
          <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px"><span>${label}</span><span style="font-weight:600">${pct}% <span style="color:var(--muted);font-weight:400">(${done}/${total})</span></span></div>
          <div style="height:8px;background:var(--surface2);border-radius:99px;overflow:hidden"><div style="height:100%;width:${pct}%;background:${color};border-radius:99px;transition:width .4s"></div></div>
        </div>`;
    }).join('')}
    </div>`;
  } catch (e) { el.innerHTML = '<div class="empty-state"><p>Error: ' + e.message + '</p></div>'; }
}

export async function globalSearch(q) {
  const box = document.getElementById('gs-results'); if (!box) return;
  q = (q || '').trim();
  if (q.length < 2) { box.innerHTML = ''; box.hidden = true; return; }
  box.hidden = false;
  box.innerHTML = '<div style="padding:12px 16px;color:var(--muted);font-size:13px">Searching…</div>';
  clearTimeout(_gsTimer);
  _gsTimer = setTimeout(async () => {
    const esc = s => (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const rows = [];
    try {
      const [p, g, e, f] = await Promise.all([
        sb.from('pat_reports').select('id,ref_number,property_address,status,engineer,test_date').or(`ref_number.ilike.%${q}%,property_address.ilike.%${q}%,landlord_name.ilike.%${q}%`).is('deleted_at', null).limit(6),
        sb.from('gas_certs').select('id,ref_number,install_address,status,engineer,cert_date').or(`ref_number.ilike.%${q}%,install_address.ilike.%${q}%,recipient_email.ilike.%${q}%`).is('deleted_at', null).limit(6),
        sb.from('el_certs').select('id,ref_number,premises_name,outcome,test_date').or(`ref_number.ilike.%${q}%,premises_name.ilike.%${q}%`).is('deleted_at', null).limit(6),
        sb.from('fire_certs').select('id,ref_number,premises_address,outcome,cert_type').or(`ref_number.ilike.%${q}%,premises_address.ilike.%${q}%`).is('deleted_at', null).limit(6)
      ]);
      const wkey = r => r.ref_number || '';
      var patSorted = sortByWordStart(p.data||[], r => (r.ref_number||'')+' '+(r.property_address||''), q);
      var gasSorted = sortByWordStart(g.data||[], r => (r.ref_number||'')+' '+(r.install_address||''), q);
      var elSorted  = sortByWordStart(e.data||[], r => (r.ref_number||'')+' '+(r.premises_name||''), q);
      var fireSorted = sortByWordStart(f.data||[], r => (r.ref_number||'')+' '+(r.premises_address||''), q);
      patSorted.forEach(r => rows.push({ type: 'PAT', label: hlText(r.ref_number||'—', q), sub: hlText((r.property_address||'').substring(0,50), q), status: r.status, action: "loadPATForm('"+r.id+"')" }));
      gasSorted.forEach(r => rows.push({ type: 'Gas', label: hlText(r.ref_number||'—', q), sub: hlText((r.install_address||'').substring(0,50), q), status: r.status, action: "navigate('gas-new');loadGasForm('"+r.id+"')" }));
      elSorted.forEach(r  => rows.push({ type: 'EL',  label: hlText(r.ref_number||'—', q), sub: hlText((r.premises_name||'').substring(0,50), q), status: r.outcome, action: "navigate('el-history')" }));
      fireSorted.forEach(r => rows.push({ type: 'FA',  label: hlText(r.ref_number||'—', q), sub: hlText((r.premises_address||'').substring(0,50), q), status: r.outcome, action: "navigate('fire-history')" }));
    } catch (ex) { box.innerHTML = '<div style="padding:12px 16px;color:var(--muted);font-size:13px">Search error</div>'; return; }
    if (!rows.length) { box.innerHTML = '<div style="padding:12px 16px;color:var(--muted);font-size:13px">No results for "' + esc(q) + '"</div>'; return; }
    const typeColor = { PAT: '#dbeafe', Gas: '#fef3c7', EL: '#ede9fe', FA: '#dcfce7' };
    const typeText  = { PAT: '#1e40af', Gas: '#92400e', EL: '#5b21b6', FA: '#166534' };
    box.innerHTML = rows.map(r => '<div onclick="'+r.action+';document.getElementById(\'gs-results\').hidden=true;document.getElementById(\'global-search\').value=\'\'" style="display:flex;align-items:center;gap:10px;padding:10px 16px;cursor:pointer;border-bottom:1px solid var(--border);transition:background .15s" onmouseover="this.style.background=\'var(--surface2)\'" onmouseout="this.style.background=\'\'"><span style="background:'+(typeColor[r.type]||'#f3f4f6')+';color:'+(typeText[r.type]||'#374151')+';font-size:10px;font-weight:700;padding:2px 7px;border-radius:4px;white-space:nowrap">'+r.type+'</span><div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:600;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+r.label+'</div><div style="font-size:11px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+r.sub+'</div></div><span style="font-size:10px;color:var(--muted)">'+esc(r.status||'')+'</span></div>').join('');
  }, 300);
}

// ========== DASHBOARD ==========
// Every figure on this page is worked out in the database by dashboard_data(), so the page no longer
// downloads every certificate. The rules (issued, next due, renewed, overdue) are written at the top of
// migration_dashboard_data.sql.
let _dashData = null;
let _dashChartTab = 'forecast';
let _numKeyHandler = null;
const _KIND_COLOR = { pat: '#3b82f6', gas: '#10b981', el: '#8b5cf6', fire: '#ef4444' };
const _KIND_SHORT = { pat: 'PAT', gas: 'Gas', el: 'EL', fire: 'Fire' };
const _ymParts = ym => String(ym).split('-').map(Number);
const _monthLong = (y, m) => new Date(y, m - 1, 1).toLocaleString('en-GB', { month: 'long' });
const _monthShort = (y, m) => new Date(y, m - 1, 1).toLocaleString('en-GB', { month: 'short' });
const _plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
const _fmtDay = s => { const p = String(s || '').split('-').map(Number); return p.length === 3 && p[0] ? new Date(p[0], p[1] - 1, p[2]).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : ''; };
const _oneLine = v => String(v || '').replace(/\s+/g, ' ').trim();

export async function loadDashboard() {
  // Update date subtitle
  const dateSub = document.getElementById('dash-date-sub');
  if (dateSub) dateSub.textContent = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  const remOn = getSetting('reminder_enabled', 'on') !== 'off';
  const remDays = parseInt(getSetting('reminder_days', '30')) || 30;
  let d = null;
  if (navigator.onLine) {
    try {
      const { data, error } = await sb.rpc('dashboard_data', { p_reminder_days: remDays });
      if (error) throw error;
      if (data) {
        d = data;
        try { localStorage.setItem('_cache_dashboard2', JSON.stringify({ d, ts: Date.now() })); localStorage.removeItem('_cache_dashboard'); } catch {}
      }
    } catch (e) { console.warn('Dashboard figures failed', e); }
  }
  if (!d) {
    try {
      const c = JSON.parse(localStorage.getItem('_cache_dashboard2') || 'null');
      if (c && c.d) {
        d = c.d;
        const ago = new Date(c.ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
        toast((navigator.onLine ? 'Could not get the latest figures. Showing the dashboard loaded at ' : 'Offline — showing dashboard loaded at ') + ago, 'info');
      }
    } catch {}
  }
  if (!d) {
    const msg = navigator.onLine ? 'Could not load the dashboard. Check your signal and press Refresh.' : 'Offline — no saved dashboard yet';
    ['dash-attention', 'dash-renewals', 'dash-activity'].forEach(id => { const e = document.getElementById(id); if (e) e.innerHTML = '<div class="empty-state" style="padding:8px 0"><div class="empty-icon">📵</div><p>' + msg + '</p></div>'; });
    return;
  }
  _dashData = d;
  _renderDashboard(d, remOn, remDays);
}

function _renderDashboard(d, remOn, remDays) {
  const T = d.totals || {}; const A = d.attention || {};
  const zero = { all: 0, issued: 0, drafts: 0, unsatisfactory: 0, overdue: 0, due_30: 0 };
  const c = { pat: { ...zero, ...(T.pat || {}) }, gas: { ...zero, ...(T.gas || {}) }, el: { ...zero, ...(T.el || {}) }, fire: { ...zero, ...(T.fire || {}) } };
  const total = c.pat.all + c.gas.all + c.el.all + c.fire.all;
  const elSat = c.el.issued - c.el.unsatisfactory;

  // Stat tiles (legacy + new ids)
  const _set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  _set('stat-pat-total', c.pat.all); _set('stat-pat-complete', c.pat.issued); _set('stat-pat-due', c.pat.due_30);
  _set('stat-gas-total', c.gas.all); _set('stat-gas-complete', c.gas.issued); _set('stat-gas-due', c.gas.due_30);
  _set('stat-el-total', c.el.all); _set('stat-el-sat', elSat); _set('stat-el-unsat', c.el.unsatisfactory);
  _set('stat-fire-total', c.fire.all); _set('stat-fire-complete', c.fire.issued);
  _set('ins-total', total); _set('ins-pat', c.pat.issued); _set('ins-gas', c.gas.issued); _set('ins-el', elSat); _set('ins-fire', c.fire.issued);

  // Sidebar badge = what Renewals & Expiry lists by default (overdue plus due in the next 60 days)
  const compBadge = document.getElementById('compliance-badge');
  if (compBadge) { const n = Number(A.due_60) || 0; compBadge.textContent = n; compBadge.hidden = n === 0; }

  _renderHealthScore(c, A, total);
  _renderAttention(A);

  // Sparklines (certificates issued in each of the last 6 months)
  const m6 = d.issued_monthly || [];
  const col = k => m6.map(m => m[k] || 0);
  _drawSpark('spark-pat', col('pat'), '#3b82f6');
  _drawSpark('spark-gas', col('gas'), '#10b981');
  _drawSpark('spark-el', col('el'), '#8b5cf6');
  _drawSpark('spark-fire', col('fire'), '#ef4444');

  _buildDashChart(d);
  _buildDashMix(d);
  _buildDashRenewals(d.renewals || []);
  _buildDashActivity(d.activity || []);
  _renderReminders(d, remOn, remDays);
}

function _renderHealthScore(c, A, total) {
  const scoreEl = document.getElementById('dash-health-score');
  if (!total) { if (scoreEl) scoreEl.innerHTML = '—<sup>%</sup>'; return; }
  const overdue = Number(A.overdue) || 0, due30 = Number(A.due_30) || 0;
  const unsat = c.el.unsatisfactory + c.fire.unsatisfactory;
  const issues = overdue + due30 + unsat;
  const score = Math.max(0, Math.round(100 - (issues / Math.max(total, 1)) * 100));
  if (scoreEl) { scoreEl.innerHTML = score + '<sup>%</sup>'; scoreEl.style.color = score >= 85 ? '#3fb950' : score >= 65 ? '#d29922' : '#f85149'; }
  const sub = document.getElementById('dash-health-sub');
  if (sub) sub.textContent = `${total} active certificates · ${issues || 'no'} issue${issues === 1 ? '' : 's'} · updated just now`;
  const pills = document.getElementById('dash-health-pills'); if (!pills) return;
  const elSat = c.el.issued - c.el.unsatisfactory;
  const parts = [];
  if (c.pat.issued > 0)  parts.push(`<span class="dhpill dhpill-g">PAT ${c.pat.issued} issued</span>`);
  if (c.gas.issued > 0)  parts.push(`<span class="dhpill dhpill-g">Gas ${c.gas.issued} issued</span>`);
  if (elSat > 0)         parts.push(`<span class="dhpill dhpill-g">EL ${elSat} satisfactory</span>`);
  if (c.fire.issued > 0) parts.push(`<span class="dhpill dhpill-g">Fire ${c.fire.issued} issued</span>`);
  if (overdue > 0)       parts.push(`<span class="dhpill dhpill-e">${overdue} overdue</span>`);
  ['pat', 'gas', 'el', 'fire'].forEach(k => { if (c[k].due_30 > 0) parts.push(`<span class="dhpill dhpill-w">${c[k].due_30} ${_KIND_SHORT[k]} due</span>`); });
  if (c.el.unsatisfactory > 0)   parts.push(`<span class="dhpill dhpill-e">${c.el.unsatisfactory} EICR unsatisfactory</span>`);
  if (c.fire.unsatisfactory > 0) parts.push(`<span class="dhpill dhpill-e">${c.fire.unsatisfactory} Fire unsatisfactory</span>`);
  pills.innerHTML = parts.join('');
}

// The four tiles that say what needs a person's attention today.
function _renderAttention(A) {
  const el = document.getElementById('dash-attention'); if (!el) return;
  const n = v => Number(v) || 0;
  const overdue = n(A.overdue), due30 = n(A.due_30), drafts = n(A.drafts_waiting), missing = n(A.numbers_missing), repeated = n(A.numbers_repeated);
  const toCheck = missing + repeated;
  const numNote = toCheck
    ? [missing ? _plural(missing, 'certificate has', 'certificates have') + ' no number.' : '', repeated ? _plural(repeated, 'number is', 'numbers are') + ' used more than once.' : ''].filter(Boolean).join(' ')
    : 'Every certificate number is in order.';
  const tiles = [
    { label: 'Overdue', value: overdue, level: overdue ? 'bad' : 'ok',
      note: overdue ? _plural(overdue, 'certificate is', 'certificates are') + ' past the due date.' : 'Nothing is past its due date.',
      action: overdue ? 'See the overdue list' : 'See all renewals', go: overdue ? "dashOpenRenewals('overdue')" : "dashOpenRenewals('60')" },
    { label: 'Due in 30 days', value: due30, level: due30 ? 'warn' : 'ok',
      note: due30 ? _plural(due30, 'certificate is', 'certificates are') + ' due in the next 30 days.' : (A.first_due ? 'The first renewal is on ' + _fmtDay(A.first_due) + '.' : 'No renewal dates yet.'),
      action: due30 ? 'See what is due' : 'See the forecast', go: due30 ? "dashOpenRenewals('30')" : "dashChartTab('forecast',true)" },
    { label: 'Drafts waiting', value: drafts, level: drafts ? 'warn' : 'ok',
      note: drafts ? (drafts === 1 ? 'A PAT or gas draft is' : 'PAT and gas drafts are') + ' more than 3 days old.' : 'No drafts older than 3 days.',
      action: 'Open the drafts', go: 'dashOpenDrafts()' },
    { label: 'Numbers to check', value: toCheck, level: toCheck ? 'warn' : 'ok', note: numNote, action: 'Review them', go: 'dashNumbersReview()' }
  ];
  el.innerHTML = tiles.map(t => `<div class="dash-attn ${t.level}"><div class="dash-attn-lbl">${t.label}</div><div class="dash-attn-num">${t.value}</div><div class="dash-attn-note">${t.note}</div><button type="button" class="dash-attn-act" onclick="${t.go}">${t.action}</button></div>`).join('');
}

export function dashOpenRenewals(urgency) {
  const set = (id, v) => { const e = document.getElementById(id); if (e) e.value = v; };
  set('comp-urgency', urgency || '60'); set('comp-type', ''); set('comp-search', '');
  navigate('compliance');
}
export function dashOpenDrafts() {
  const T = (_dashData && _dashData.totals) || {};
  navigate(((T.gas && T.gas.drafts) || 0) > 0 || !((T.pat && T.pat.drafts) || 0) ? 'gas-history' : 'pat-history');
}

// Chart card: "Renewals coming up" (default) and "Certificates issued".
export function dashChartTab(which, scroll) {
  _dashChartTab = which === 'issued' ? 'issued' : 'forecast';
  if (_dashData) _buildDashChart(_dashData);
  if (scroll) document.getElementById('dash-chart-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function _forecastSpec(d) {
  const f = d.forecast || [];
  if (!f.length) return { title: 'Renewals coming up', sub: 'No renewal dates yet.', insight: '', label: 'No renewals are due yet.' };
  const byYm = Object.fromEntries(f.map(r => [r.ym, r]));
  const [y0, m0] = _ymParts(f[0].ym), [y1, m1] = _ymParts(f[f.length - 1].ym);
  const rows = []; let y = y0, m = m0;
  while (y < y1 || (y === y1 && m <= m1)) { const ym = y + '-' + String(m).padStart(2, '0'); rows.push({ ym, y, m, ...(byYm[ym] || {}) }); if (++m > 12) { m = 1; y++; } }
  const tot = r => (r.pat || 0) + (r.gas || 0) + (r.el || 0) + (r.fire || 0);
  const all = rows.reduce((s, r) => s + tot(r), 0);
  const top = [...rows].sort((a, b) => tot(b) - tot(a) || (a.ym < b.ym ? -1 : 1)).slice(0, 2).filter(r => tot(r) > 0).sort((a, b) => (a.ym < b.ym ? -1 : 1));
  let insight = '';
  if (top.length === 2 && (tot(top[0]) + tot(top[1])) / all >= 0.4) {
    const names = top[0].y === top[1].y ? `${_monthLong(top[0].y, top[0].m)} and ${_monthLong(top[1].y, top[1].m)} ${top[1].y}` : `${_monthLong(top[0].y, top[0].m)} ${top[0].y} and ${_monthLong(top[1].y, top[1].m)} ${top[1].y}`;
    insight = `${tot(top[0]) + tot(top[1])} of your ${all} certificates fall due in ${names}.`;
  } else if (all) { insight = `${all} certificates have a renewal coming up.`; }
  const first = (d.attention || {}).first_due;
  if (first) insight += ` The first renewal is on ${_fmtDay(first)}.`;
  const span = y0 === y1 ? `by month in ${y0}` : `by month from ${_monthShort(y0, m0)} ${y0} to ${_monthShort(y1, m1)} ${y1}`;
  const label = `Bar chart of certificates due for renewal each month, ${_monthLong(y0, m0)} ${y0} to ${_monthLong(y1, m1)} ${y1}.` + (top.length ? ' ' + top.map(r => `${_monthLong(r.y, r.m)} ${r.y} has ${tot(r)}`).join(' and ') + '.' : '');
  return {
    title: 'Renewals coming up', sub: `When each certificate's next test or inspection is due, ${span}`, insight, label,
    labels: rows.map(r => r.y === y0 ? _monthShort(r.y, r.m) : `${_monthShort(r.y, r.m)} '${String(r.y).slice(2)}`),
    series: { pat: rows.map(r => r.pat || 0), gas: rows.map(r => r.gas || 0), el: rows.map(r => r.el || 0), fire: rows.map(r => r.fire || 0) }
  };
}

function _issuedSpec(d) {
  const m6 = (d.issued_monthly || []).map(r => { const [y, m] = _ymParts(r.ym); return { ...r, y, m }; });
  if (!m6.length) return { title: 'Certificates issued', sub: '', insight: '', label: 'No certificates issued yet.' };
  const tot = r => (r.pat || 0) + (r.gas || 0) + (r.el || 0) + (r.fire || 0);
  const first = m6[0], cur = m6[m6.length - 1], prev = m6.length > 1 ? m6[m6.length - 2] : null;
  const insight = prev ? `${_monthLong(prev.y, prev.m)} had ${tot(prev)} certificates. ${tot(cur)} ${tot(cur) === 1 ? 'has' : 'have'} been issued so far in ${_monthLong(cur.y, cur.m)}.` : '';
  return {
    title: 'Certificates issued', sub: `By month since ${_monthLong(first.y, first.m)} ${first.y}. ${_monthLong(cur.y, cur.m)} is the month so far.`, insight,
    label: `Bar chart of certificates issued each month from ${_monthLong(first.y, first.m)} to ${_monthLong(cur.y, cur.m)} ${cur.y}.` + (prev ? ` ${_monthLong(prev.y, prev.m)} has ${tot(prev)}.` : ''),
    labels: m6.map(r => _monthShort(r.y, r.m)),
    series: { pat: m6.map(r => r.pat || 0), gas: m6.map(r => r.gas || 0), el: m6.map(r => r.el || 0), fire: m6.map(r => r.fire || 0) }
  };
}

function _buildDashChart(d) {
  const fcOn = _dashChartTab === 'forecast';
  const spec = fcOn ? _forecastSpec(d) : _issuedSpec(d);
  const tF = document.getElementById('dash-tab-forecast'), tI = document.getElementById('dash-tab-issued');
  if (tF) { tF.classList.toggle('active', fcOn); tF.setAttribute('aria-selected', fcOn ? 'true' : 'false'); }
  if (tI) { tI.classList.toggle('active', !fcOn); tI.setAttribute('aria-selected', fcOn ? 'false' : 'true'); }
  const setT = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  setT('dash-chart-title', spec.title); setT('dash-chart-sub', spec.sub || ' '); setT('dash-chart-insight', spec.insight || '');
  const cv = document.getElementById('dash-chart-monthly'); if (cv) cv.setAttribute('aria-label', spec.label || '');
  const Chart = window.Chart; if (!Chart) return;
  if (_dashChartMonthly) { _dashChartMonthly.destroy(); _dashChartMonthly = null; }
  if (!cv || !spec.series) return;
  const gridC = 'rgba(255,255,255,.06)', tickC = '#8b949e';
  _dashChartMonthly = new Chart(cv, {
    type: 'bar',
    data: { labels: spec.labels, datasets: ['pat', 'gas', 'el', 'fire'].map(k => ({ label: _KIND_SHORT[k], data: spec.series[k], backgroundColor: _KIND_COLOR[k] + '80' })) },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { font: { size: 10 }, color: tickC } } }, scales: { x: { stacked: true, grid: { color: gridC }, ticks: { color: tickC, font: { size: 10 } } }, y: { stacked: true, beginAtZero: true, grid: { color: gridC }, ticks: { color: tickC, font: { size: 10 }, precision: 0 } } } }
  });
}

function _buildDashMix(d) {
  const Chart = window.Chart; if (!Chart) return;
  if (_dashChartMix) { _dashChartMix.destroy(); _dashChartMix = null; }
  const xCtx = document.getElementById('dash-chart-mix'); if (!xCtx) return;
  const T = d.totals || {}; const all = k => (T[k] && T[k].all) || 0;
  const tickC = '#8b949e';
  _dashChartMix = new Chart(xCtx, {
    type: 'doughnut',
    data: { labels: ['PAT', 'Gas CP12', 'Electrical', 'Fire Alarm'], datasets: [{ data: [all('pat'), all('gas'), all('el'), all('fire')], backgroundColor: ['#3b82f6', '#10b981', '#8b5cf6', '#ef4444'], borderWidth: 0, hoverOffset: 6 }] },
    options: { responsive: true, maintainAspectRatio: false, cutout: '60%', plugins: { legend: { position: 'right', labels: { font: { size: 10 }, color: tickC, padding: 10, boxWidth: 10 } } } }
  });
}

function _drawSpark(id, data, color) {
  const canvas = document.getElementById(id); if (!canvas || data.length < 2) return;
  const W = canvas.offsetWidth || 180, H = 34;
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const max = Math.max(...data, 1);
  ctx.beginPath();
  data.forEach((v, i) => {
    const x = (i / (data.length - 1)) * W;
    const y = H - (v / max) * (H - 4) - 2;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  });
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
  ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath();
  ctx.fillStyle = color + '28'; ctx.fill();
}

function _buildDashRenewals(items) {
  const el = document.getElementById('dash-renewals'); if (!el) return;
  if (!items.length) { el.innerHTML = '<div class="empty-state" style="padding:12px 0"><div class="empty-icon">✓</div><p>No renewals due in next 60 days</p></div>'; return; }
  const what = { gas: 'Annual gas safety check', pat: 'PAT retest due', fire: 'Fire alarm inspection due', el: 'Periodic inspection due' };
  const lbl = { gas: 'GAS', pat: 'PAT', fire: 'FIRE', el: 'EICR' };
  el.innerHTML = items.map(i => {
    const cls = i.overdue ? 'red' : i.days <= 14 ? 'amber' : 'green';
    const daysTxt = i.overdue ? `<span style="font-size:11px">${Math.abs(i.days)}d ago</span>` : `<span style="font-size:15px">${i.days}</span><span>DAYS</span>`;
    const kind = what[i.type] ? i.type : 'el';
    return `<div class="dash-ren-row"><div class="dash-ren-days ${cls}">${daysTxt}</div><div class="dash-ren-info"><strong>${esc(_oneLine(i.address || i.ref || '—').substring(0, 38))}</strong><span>${what[kind]}</span></div><div class="dash-ren-type ${kind}">${lbl[kind]}</div></div>`;
  }).join('');
}

function _buildDashActivity(items) {
  const el = document.getElementById('dash-activity'); if (!el) return;
  // The database sends the 8 newest, newest first, judged by the real date and time.
  const dayStart = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const when = iso => {
    const ts = iso ? new Date(iso).getTime() : 0;
    if (!ts) return '—';
    const days = Math.round((dayStart(new Date()) - dayStart(new Date(ts))) / 86400000);
    return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days + 'd ago';
  };
  const labels = { issued: 'Issued', draft: 'Draft', unsat: 'Unsatisfactory' };
  if (!items.length) { el.innerHTML = '<div class="empty-state" style="padding:8px 0"><div class="empty-icon">📋</div><p>No certificates yet</p></div>'; return; }
  el.innerHTML = items.map(r => {
    const st = labels[r.status] ? r.status : 'draft';
    const name = r.ref || String(r.id || '').slice(-6).toUpperCase();
    const meta = _oneLine(r.address).substring(0, 45) || 'No address';
    const kind = _KIND_COLOR[r.type] ? r.type : 'pat';
    return `<div class="dash-act-row"><div class="dash-act-dot ${kind}"></div><div class="dash-act-info"><div class="dash-act-name">${esc(name)}</div><div class="dash-act-meta">${esc(meta)}</div></div><div class="dash-act-time">${when(r.at)}</div><div class="dash-act-status das-${st}">${labels[st]}</div></div>`;
  }).join('');
}

// Expiry reminders banner (the "Remind me … days before" setting)
function _renderReminders(d, remOn, remDays) {
  const banner = document.getElementById('expiry-reminder-banner'); if (!banner) return;
  const items = d.reminders || [];
  const total = Number(d.reminders_total) || items.length;
  if (!remOn || !total) { banner.hidden = true; return; }
  const label = i => {
    const a = _oneLine(i.address).substring(0, 34);
    if (i.type === 'pat') return 'PAT — ' + (i.ref || String(i.id).slice(-6).toUpperCase());
    return (i.type === 'gas' ? 'Gas CP12 — ' : i.type === 'el' ? 'EL — ' : 'Fire alarm — ') + (a || i.ref || String(i.id).slice(-6).toUpperCase());
  };
  banner.hidden = false;
  banner.innerHTML = '<strong>🔔 Expiry Reminders</strong> — ' + total + ' certificate' + (total === 1 ? '' : 's') + ' expiring within ' + remDays + ' days:<ul style="margin:8px 0 0;padding-left:20px">'
    + items.map(i => `<li style="margin-bottom:3px">${esc(label(i))} <span style="color:${i.days <= 7 ? 'var(--error)' : 'var(--muted)'}">(${i.days === 0 ? 'today' : i.days + ' day' + (i.days === 1 ? '' : 's')})</span></li>`).join('')
    + (total > items.length ? `<li>…and ${total - items.length} more</li>` : '')
    + `</ul><button onclick="this.closest('#expiry-reminder-banner').hidden=true" style="margin-top:8px;background:none;border:none;color:var(--muted);cursor:pointer;font-size:12px;padding:0">Dismiss</button>`;
}

// "Numbers to check": the certificates with no number, or sharing a full number with another.
export async function dashNumbersReview() {
  showOverlay('Loading…');
  let rows = [];
  try {
    const { data, error } = await sb.rpc('numbers_to_check');
    if (error) throw error;
    rows = data || [];
  } catch (e) { hideOverlay(); toast('Could not load the list. Check your signal and try again.', 'error'); return; }
  hideOverlay();
  dashCloseNumbers();
  const rowsHtml = rows.length ? rows.map(r => {
    const kind = _KIND_SHORT[r.type] ? r.type : 'pat';
    return `<div class="dash-num-row"><span class="dash-ren-type ${kind}">${_KIND_SHORT[kind]}</span><div style="flex:1;min-width:0"><div class="dash-num-ref">${r.ref ? esc(r.ref) : 'No number'}</div><div class="dash-num-meta">${esc(r.problem)}${r.address ? ' · ' + esc(_oneLine(r.address).substring(0, 60)) : ''}</div></div><button type="button" class="btn btn-secondary btn-sm" onclick="dashOpenCert('${kind}','${esc(r.id)}')">Open</button></div>`;
  }).join('') : '<p style="margin:0">Every certificate number is in order.</p>';
  document.body.insertAdjacentHTML('beforeend',
    `<div class="dash-modal-back" id="dash-num-modal" onclick="if(event.target===this)dashCloseNumbers()"><div class="dash-modal" role="dialog" aria-modal="true" aria-labelledby="dash-num-title"><div class="dash-modal-hdr"><div class="dash-modal-title" id="dash-num-title">Numbers to check</div><button type="button" class="dash-modal-x" onclick="dashCloseNumbers()" aria-label="Close">✕</button></div><div class="dash-modal-body"><p style="margin:0;color:var(--muted);line-height:1.5">These certificates have no number, or share a full number with another certificate of the same kind. Older certificates keep the number they were issued with. Nothing here is changed for you.</p>${rowsHtml}</div></div></div>`);
  _numKeyHandler = e => { if (e.key === 'Escape') dashCloseNumbers(); };
  document.addEventListener('keydown', _numKeyHandler);
  document.querySelector('#dash-num-modal .dash-modal-x')?.focus();
}
export function dashCloseNumbers() {
  document.getElementById('dash-num-modal')?.remove();
  if (_numKeyHandler) { document.removeEventListener('keydown', _numKeyHandler); _numKeyHandler = null; }
}
export function dashOpenCert(type, id) {
  dashCloseNumbers();
  if (type === 'pat') window.loadPATForm?.(id);
  else if (type === 'gas') { navigate('gas-new'); window.loadGasForm?.(id); }
  else if (type === 'el') navigate('el-history');
  else navigate('fire-history');
}

// ========== RENEWALS & EXPIRY ==========
// The list comes from renewals_list(), the same rules as the dashboard, so the two always agree.
export async function loadCompliance() {
  const el = document.getElementById('comp-list');
  if (el) el.innerHTML = '<div class="empty-state"><div class="empty-icon">⏰</div><p>Loading…</p></div>';
  let rows;
  try {
    const { data, error } = await sb.rpc('renewals_list');
    if (error) throw error;
    rows = data || [];
  } catch (e) {
    console.warn('Renewals failed', e);
    if (el) el.innerHTML = '<div class="empty-state"><div class="empty-icon">📵</div><p>Could not load renewals. Check your signal and press Refresh.</p></div>';
    return;
  }
  _compAll = rows.map(r => {
    const p = String(r.due || '').split('-').map(Number);
    return { type: r.type, id: r.id, ref: r.ref || '—', address: _oneLine(r.address) || '—', engineer: r.engineer || '—', label: r.label || '', assetId: '', certDate: r.cert_date || '', due: new Date(p[0], (p[1] || 1) - 1, p[2] || 1), overdue: !!r.overdue, daysLeft: r.days };
  });
  const compBadge = document.getElementById('compliance-badge');
  if (compBadge) { const tot = _compAll.filter(i => i.daysLeft <= 60).length; compBadge.textContent = tot; compBadge.hidden = tot === 0; }
  filterCompliance();
}

export function filterCompliance() {
  const search = (document.getElementById('comp-search')?.value || '').toLowerCase().trim();
  const type = document.getElementById('comp-type')?.value || '';
  const urgency = document.getElementById('comp-urgency')?.value || '60';
  const sort = document.getElementById('comp-sort')?.value || 'date-asc';
  let items = [..._compAll];
  if (urgency === 'overdue') items = items.filter(i => i.overdue);
  else if (urgency === '7') items = items.filter(i => i.daysLeft <= 7);
  else if (urgency === '30') items = items.filter(i => i.daysLeft <= 30);
  else if (urgency === '60') items = items.filter(i => i.daysLeft <= 60);
  if (type) items = items.filter(i => i.type === type);
  if (search) items = items.filter(i => i.address.toLowerCase().includes(search) || i.ref.toLowerCase().includes(search) || i.label.toLowerCase().includes(search) || i.assetId.toLowerCase().includes(search) || i.engineer.toLowerCase().includes(search));
  if (sort === 'date-asc') items.sort((a, b) => a.due - b.due);
  else if (sort === 'date-desc') items.sort((a, b) => b.due - a.due);
  else if (sort === 'address') items.sort((a, b) => a.address.localeCompare(b.address));
  else if (sort === 'type') items.sort((a, b) => a.type.localeCompare(b.type) || a.due - b.due);
  const overdue = items.filter(i => i.overdue).length;
  const thisWeek = items.filter(i => !i.overdue && i.daysLeft <= 7).length;
  const thisMonth = items.filter(i => !i.overdue && i.daysLeft > 7 && i.daysLeft <= 30).length;
  const sub = document.getElementById('comp-subtitle');
  if (sub) sub.textContent = `${_compAll.length} total items across PAT, Gas, EL & Fire · ${_compAll.filter(i => i.overdue).length} overdue`;
  const summary = document.getElementById('comp-summary');
  if (summary && items.length) {
    summary.innerHTML = `<span style="color:var(--error);font-weight:600">⚠ ${overdue} overdue</span><span style="color:#92400e;font-weight:600">⏰ ${thisWeek} this week</span><span style="color:var(--muted)">📅 ${thisMonth} this month</span><span style="color:var(--muted);margin-left:auto">${items.length} shown</span>`;
  } else if (summary) { summary.innerHTML = ''; }
  const el = document.getElementById('comp-list'); if (!el) return;
  if (!items.length) { el.innerHTML = '<div class="empty-state"><div class="empty-icon">✓</div><p>Nothing due for the selected filters</p></div>'; return; }
  const badge = {
    pat: '<span style="background:#dbeafe;color:#1e40af;font-size:10px;font-weight:700;padding:2px 8px;border-radius:4px">📋 PAT</span>',
    gas: '<span style="background:#fef3c7;color:#92400e;font-size:10px;font-weight:700;padding:2px 8px;border-radius:4px">🔥 Gas</span>',
    el: '<span style="background:#ede9fe;color:#5b21b6;font-size:10px;font-weight:700;padding:2px 8px;border-radius:4px">⚡ EL</span>',
    fire: '<span style="background:#fee2e2;color:#991b1b;font-size:10px;font-weight:700;padding:2px 8px;border-radius:4px">🔔 Fire</span>'
  };
  el.innerHTML = items.map(i => {
    const dStr = i.due.toLocaleDateString('en-GB');
    const urgClass = i.overdue ? 'overdue' : i.daysLeft <= 7 ? 'urgent' : 'due';
    const urgLabel = i.overdue ? `OVERDUE ${Math.abs(i.daysLeft)}d ago` : i.daysLeft === 0 ? 'TODAY' : i.daysLeft === 1 ? 'Tomorrow' : 'Due ' + dStr;
    const meta = i.type === 'pat' ? `${i.label}${i.assetId ? ' · Asset: ' + i.assetId : ''}` : i.certDate ? `Last cert: ${i.certDate}` : i.label || 'Annual Safety Check';
    const action = i.type === 'pat' ? `<button class="btn btn-primary btn-sm" onclick="loadPATForm('${esc(i.id)}')">Open PAT</button>` : i.type === 'el' ? `<button class="btn btn-primary btn-sm" onclick="startNewEL()">New EL</button>` : i.type === 'fire' ? `<button class="btn btn-primary btn-sm" onclick="startNewFire()">New Fire</button>` : `<button class="btn btn-primary btn-sm" onclick="startNewGas()">New Gas</button>`;
    return `<div class="cert-row"><div class="cert-row-info"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${badge[i.type] || badge.gas}<span class="cert-ref">${esc(i.ref)}</span><span class="badge badge-${urgClass}">${urgLabel}</span></div><div class="cert-address">${esc(i.address)}</div><div class="cert-meta">${esc(meta)} · Engineer: ${esc(i.engineer)}</div></div>${action}</div>`;
  }).join('');
}

function _isAdminUser() {
  return (state.currentProfile?.role || 'engineer') === 'admin';
}

// Aliases matching the stub names (called from navigate/view routing)
export { loadCompliance as loadCompliancePage };
export { loadAnalytics as loadAnalyticsPage };
export { loadRecycleBin as renderRecycleBin };

// expose globals for onclick handlers
Object.assign(window, {
  loadDashboard,
  globalSearch,
  loadCompliance,
  loadCompliancePage: loadCompliance,
  filterCompliance,
  dashChartTab,
  dashOpenRenewals,
  dashOpenDrafts,
  dashNumbersReview,
  dashCloseNumbers,
  dashOpenCert,
  loadAnalytics,
  loadAnalyticsPage: loadAnalytics,
  loadRecycleBin,
  renderRecycleBin: loadRecycleBin,
  recycleBinRestore,
  recycleBinPurge,
});
