import { sb } from '../lib/supabase.js';
import { state } from '../lib/state.js';
import { toast, showOverlay, hideOverlay, confirm2, esc } from '../lib/utils.js';
import { navigate } from '../nav/navigation.js';
import { getSetting } from '../lib/settings.js';
import { patFd } from '../certs/pat/form.js';
import { hlText, sortByWordStart } from '../lib/search.js';
import { initAssistant } from './assistant.js';
import { keepCopy } from '../lib/device-data.js';

let _gsTimer = null;
let _compAll = [];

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
      gone(sb.from('fire_certs').select('id,ref_number,premises_address,cert_type,outcome,test_date,deleted_at,deleted_by')),
      gone(sb.from('aov_certs').select('id,ref_number,premises_address,cert_type,outcome,test_date,deleted_at,deleted_by')),
      gone(sb.from('plans').select('id,title,address,deleted_at,deleted_by'))
    ]);
    // Say so when a list could not be read, rather than showing a bin that looks emptier than it is
    // (a database with no floor plan tables yet simply has no floor plans in the bin)
    const noPlanTable = e => /does not exist|schema cache|PGRST205|42P01/.test((e.code || '') + ' ' + (e.message || ''));
    const failed = results.map((r, n) => r.error && !(n === 5 && noPlanTable(r.error)) ? ['PAT', 'Gas', 'EL', 'Fire alarm', 'AOV', 'Floor plans'][n] + ' (' + r.error.message + ')' : null).filter(Boolean);
    const [{ data: pats }, { data: gases }, { data: els }, { data: fires }, { data: aovs }, { data: planBin }] = results;
    const items = [
      ...(pats || []).map(r => ({ tbl: 'pat_reports', type: 'PAT', id: r.id, label: r.ref_number || '(no number)', sub: [firstLine(r.property_address), when(r.test_date)].filter(Boolean).join(' · '), deleted_at: r.deleted_at, deleted_by: r.deleted_by })),
      ...(gases || []).map(r => ({ tbl: 'gas_certs', type: 'Gas CP12', id: r.id, label: r.ref_number || firstLine(r.install_address).slice(0, 40) || r.id.slice(-6).toUpperCase(), sub: [r.ref_number ? firstLine(r.install_address) : '', when(r.cert_date)].filter(Boolean).join(' · '), deleted_at: r.deleted_at, deleted_by: r.deleted_by })),
      ...(els || []).map(r => ({ tbl: 'el_certs', type: 'EL', id: r.id, label: r.ref_number || r.premises_name || r.id.slice(-6).toUpperCase(), sub: [r.ref_number ? r.premises_name : '', when(r.test_date)].filter(Boolean).join(' · '), deleted_at: r.deleted_at, deleted_by: r.deleted_by })),
      ...(fires || []).map(r => ({ tbl: 'fire_certs', type: 'Fire Alarm', id: r.id, label: r.ref_number || firstLine(r.premises_address).slice(0, 40) || r.id.slice(-6).toUpperCase(), sub: [r.ref_number ? firstLine(r.premises_address) : '', when(r.test_date)].filter(Boolean).join(' · '), deleted_at: r.deleted_at, deleted_by: r.deleted_by })),
      ...(aovs || []).map(r => ({ tbl: 'aov_certs', type: 'AOV', id: r.id, label: r.ref_number || firstLine(r.premises_address).slice(0, 40) || r.id.slice(-6).toUpperCase(), sub: [r.ref_number ? firstLine(r.premises_address) : '', when(r.test_date)].filter(Boolean).join(' · '), deleted_at: r.deleted_at, deleted_by: r.deleted_by })),
      // A floor plan stays in the database for good, so the certificates made with it can always be reprinted
      ...(planBin || []).map(r => ({ tbl: 'plans', type: 'Floor plan', id: r.id, label: r.title || 'Floor plan', sub: r.address || '', deleted_at: r.deleted_at, deleted_by: r.deleted_by }))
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

    const purgeable = items.filter(i => i.tbl !== 'plans').length;
    const purgeAllBtn = failed.length || !purgeable ? '' : `<button class="btn btn-sm" style="background:#fee2e2;color:#dc2626;border-color:#fca5a5;margin-bottom:14px" onclick="recycleBinPurgeAll()"><i class="fa-solid fa-trash" style="margin-right:6px"></i>Delete All (${purgeable})</button>`;

    el.innerHTML = warning + `<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
        <div style="font-size:13px;color:var(--muted)">${items.length} deleted item${items.length === 1 ? '' : 's'}</div>
        ${purgeAllBtn}
      </div>`
      + items.map(i => {
        const deletedBy = i.deleted_by ? (nameMap[i.deleted_by] || 'Unknown') : 'Unknown';
        const deletedDate = new Date(i.deleted_at).toLocaleDateString('en-GB');
        const typeColor = i.type === 'PAT' ? '#1d4ed8' : i.type === 'Gas CP12' ? '#b45309' : i.type === 'EL' ? '#15803d' : i.type === 'Floor plan' ? '#0e7490' : '#7c3aed';
        return `<div style="display:flex;align-items:center;gap:12px;padding:12px 14px;border:1px solid var(--border);border-radius:var(--radius);margin-bottom:8px;background:var(--surface)">
          <div style="flex:1;min-width:0">
            <div style="font-weight:600;font-size:13px">${esc(i.label)} <span style="font-size:11px;background:${typeColor}1a;color:${typeColor};padding:2px 7px;border-radius:999px;margin-left:4px;font-weight:600">${i.type}</span></div>
            ${i.sub ? `<div style="font-size:12px;color:var(--muted)">${esc(i.sub)}</div>` : ''}
            <div style="font-size:11px;color:var(--muted);margin-top:2px">Deleted ${deletedDate} by <strong>${esc(deletedBy)}</strong></div>
          </div>
          <button class="btn btn-secondary btn-sm" onclick="recycleBinRestore('${i.tbl}','${i.id}')">↩ Restore</button>
          ${i.tbl === 'plans' ? '' : `<button class="btn btn-sm" style="background:#fee2e2;color:#dc2626;border-color:#fca5a5" onclick="recycleBinPurge('${i.tbl}','${i.id}')">🗑 Delete</button>`}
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
  const shown = _binItems.filter(i => i.tbl !== 'plans');   // the items on screen (floor plans are never deleted for good); never anything hidden from the list
  confirm2('Delete All', `Permanently delete the ${shown.length} item${shown.length === 1 ? '' : 's'} listed here? This cannot be undone.`, async () => {
    const errs = [];
    for (const tbl of ['pat_reports', 'gas_certs', 'el_certs', 'fire_certs', 'aov_certs']) {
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
      const [p, g, e, f, a] = await Promise.all([
        sb.from('pat_reports').select('id,ref_number,property_address,status,engineer,test_date').or(`ref_number.ilike.%${q}%,property_address.ilike.%${q}%,landlord_name.ilike.%${q}%`).is('deleted_at', null).limit(6),
        sb.from('gas_certs').select('id,ref_number,install_address,status,engineer,cert_date').or(`ref_number.ilike.%${q}%,install_address.ilike.%${q}%,recipient_email.ilike.%${q}%`).is('deleted_at', null).limit(6),
        sb.from('el_certs').select('id,ref_number,premises_name,outcome,test_date').or(`ref_number.ilike.%${q}%,premises_name.ilike.%${q}%`).is('deleted_at', null).limit(6),
        sb.from('fire_certs').select('id,ref_number,premises_address,outcome,cert_type').or(`ref_number.ilike.%${q}%,premises_address.ilike.%${q}%`).is('deleted_at', null).limit(6),
        sb.from('aov_certs').select('id,ref_number,premises_address,outcome,cert_type').or(`ref_number.ilike.%${q}%,premises_address.ilike.%${q}%`).is('deleted_at', null).limit(6)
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
      sortByWordStart(a.data||[], r => (r.ref_number||'')+' '+(r.premises_address||''), q)
        .forEach(r => rows.push({ type: 'AOV', label: hlText(r.ref_number||'—', q), sub: hlText((r.premises_address||'').substring(0,50), q), status: r.outcome, action: "navigate('aov-history')" }));
    } catch (ex) { box.innerHTML = '<div style="padding:12px 16px;color:var(--muted);font-size:13px">' + (navigator.onLine ? 'Search error' : 'Search needs a signal') + '</div>'; return; }
    if (!rows.length) { box.innerHTML = '<div style="padding:12px 16px;color:var(--muted);font-size:13px">No results for "' + esc(q) + '"</div>'; return; }
    const typeColor = { PAT: '#dbeafe', Gas: '#fef3c7', EL: '#ede9fe', FA: '#dcfce7', AOV: '#cffafe' };
    const typeText  = { PAT: '#1e40af', Gas: '#92400e', EL: '#5b21b6', FA: '#166534', AOV: '#155e75' };
    box.innerHTML = rows.map(r => '<div onclick="'+r.action+';document.getElementById(\'gs-results\').hidden=true;document.getElementById(\'global-search\').value=\'\'" style="display:flex;align-items:center;gap:10px;padding:10px 16px;cursor:pointer;border-bottom:1px solid var(--border);transition:background .15s" onmouseover="this.style.background=\'var(--surface2)\'" onmouseout="this.style.background=\'\'"><span style="background:'+(typeColor[r.type]||'#f3f4f6')+';color:'+(typeText[r.type]||'#374151')+';font-size:10px;font-weight:700;padding:2px 7px;border-radius:4px;white-space:nowrap">'+r.type+'</span><div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:600;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+r.label+'</div><div style="font-size:11px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+r.sub+'</div></div><span style="font-size:10px;color:var(--muted)">'+esc(r.status||'')+'</span></div>').join('');
  }, 300);
}

// ========== DASHBOARD ==========
// Every figure comes from dashboard_data(), worked out in the database (see migration_dashboard_data.sql),
// so the page no longer downloads every certificate. The last copy is saved on the device (about 4 kB),
// so the dashboard also opens without a signal.
let _dashData = null;
let _dashChartTab = 'forecast';
let _numKeyHandler = null;
let _dashWired = false;
let _syncState = { pending: 0, total: 0, syncing: false, failed: 0 };
const _KINDS = ['pat', 'gas', 'el', 'fire', 'aov'];
const _KIND_COLOR = { pat: '#3b82f6', gas: '#10b981', el: '#8b5cf6', fire: '#ef4444', aov: '#0891b2' };
const _KIND_NAME = { pat: 'PAT', gas: 'Gas', el: 'Emergency lighting', fire: 'Fire alarm', aov: 'AOV' };
const _KIND_SHORT = { pat: 'PAT', gas: 'Gas', el: 'EL', fire: 'Fire', aov: 'AOV' };
const _ymParts = ym => String(ym).split('-').map(Number);
const _monthLong = (y, m) => new Date(y, m - 1, 1).toLocaleString('en-GB', { month: 'long' });
const _MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const _monthShort = (y, m) => _MONTHS[m - 1];
const _plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
const _fmtDay = s => { const p = String(s || '').split('-').map(Number); return p.length === 3 && p[0] ? new Date(p[0], p[1] - 1, p[2]).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : ''; };
const _oneLine = v => String(v || '').replace(/\s+/g, ' ').trim();
const _dayStart = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const _hhmm = d => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

// "Today 09:12", "Yesterday 16:55", "Mon 7 Dec"
function _whenLabel(iso) {
  const t = iso ? new Date(iso) : null;
  if (!t || isNaN(t)) return '—';
  const now = new Date();
  const days = Math.round((_dayStart(now) - _dayStart(t)) / 86400000);
  if (days <= 0) return 'Today ' + _hhmm(t);
  if (days === 1) return 'Yesterday ' + _hhmm(t);
  const wd = days < 7 ? t.toLocaleDateString('en-GB', { weekday: 'short' }) + ' ' : '';
  return wd + t.getDate() + ' ' + _MONTHS[t.getMonth()] + (t.getFullYear() !== now.getFullYear() ? ' ' + t.getFullYear() : '');
}

function _wireDashboard() {
  if (_dashWired) return; _dashWired = true;
  // The offline queue tells us when something is waiting to upload, uploading or refused
  window.addEventListener('ohm-sync', e => { _syncState = { ..._syncState, ...(e.detail || {}) }; _renderSyncPill(); });
  // Back online while looking at the dashboard: get the latest figures
  window.addEventListener('online', () => { if (state.currentView === 'dashboard') loadDashboard(); });
}

export async function loadDashboard() {
  _wireDashboard();
  _renderHeader();
  _refreshSyncState();
  initAssistant();   // the assistant panel looks after itself; it never holds up the figures

  const remOn = getSetting('reminder_enabled', 'on') !== 'off';
  const remDays = parseInt(getSetting('reminder_days', '30')) || 30;
  let d = null, saved = null;
  if (navigator.onLine) {
    try {
      const { data, error } = await sb.rpc('dashboard_data', { p_reminder_days: remDays });
      if (error) throw error;
      if (data) {
        d = data;
        keepCopy('_cache_dashboard2', { d, ts: Date.now() });
        try { localStorage.removeItem('_cache_dashboard'); } catch {}
      }
    } catch (e) { console.warn('Dashboard figures failed', e); }
  }
  if (!d) {
    try {
      const c = JSON.parse(localStorage.getItem('_cache_dashboard2') || 'null');
      if (c && c.d) { d = c.d; saved = { ts: c.ts, offline: !navigator.onLine }; }
    } catch {}
  }
  if (!d) {
    const msg = navigator.onLine ? 'Could not load the dashboard. Check your signal and press Refresh.' : 'Offline, and no saved figures yet. Open the dashboard once with a signal.';
    ['dash-attention', 'dash-activity'].forEach(id => { const e = document.getElementById(id); if (e) e.innerHTML = '<div class="dash2-empty">' + msg + '</div>'; });
    return;
  }
  _dashData = d;
  _renderDashboard(d, remOn, remDays, saved);
}

function _renderHeader() {
  const n = new Date();
  const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  set('dash-date-sub', n.toLocaleDateString('en-GB', { weekday: 'long' }) + ' ' + n.getDate() + ' ' + n.toLocaleDateString('en-GB', { month: 'long' }) + ' ' + n.getFullYear());
  const h = n.getHours();
  set('dash-greeting', h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening');
}

// "All saved. Nothing waiting to upload" and its busier states
function _refreshSyncState() {
  import('../lib/offline.js').then(m => m.queueCount()).then(n => {
    _syncState.pending = n;
    if (!n) { _syncState.failed = 0; _syncState.syncing = false; }
    _renderSyncPill();
  }).catch(() => {});
}
function _renderSyncPill() {
  const pill = document.getElementById('dash-sync-pill'), dot = document.getElementById('dash-sync-dot'), text = document.getElementById('dash-sync-text');
  if (!pill || !dot || !text) return;
  const s = _syncState;
  let level = 'ok', msg = 'All saved. Nothing waiting to upload';
  if (s.syncing) { level = 'warn'; msg = 'Uploading. ' + Math.max(0, (s.total || 0) - (s.pending || 0)) + ' of ' + (s.total || 0) + ' done'; }
  else if (s.pending > 0 && s.failed) { level = 'bad'; msg = _plural(s.pending, 'certificate is', 'certificates are') + ' saved on this device but not uploaded. Tap to see why'; }
  else if (s.pending > 0) { level = 'warn'; msg = _plural(s.pending, 'certificate is', 'certificates are') + ' saved on this device, waiting to upload. Tap to see them'; }
  dot.className = 'dash2-dot ' + level;
  text.textContent = msg;
  // Always opens the Waiting to upload list, which also shows the space used
  pill.onclick = () => window.openUploads?.();
  pill.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pill.click(); } };
  pill.setAttribute('role', 'button'); pill.tabIndex = 0;
}

function _renderDashboard(d, remOn, remDays, saved) {
  const A = d.attention || {};

  const note = document.getElementById('dash-saved-note');
  if (note) {
    if (saved) {
      const t = _hhmm(new Date(saved.ts));
      note.textContent = saved.offline ? 'Offline. Showing the figures saved at ' + t + '.' : 'Could not get the latest figures. Showing the copy saved at ' + t + '.';
      note.hidden = false;
    } else { note.hidden = true; }
  }

  const ep = document.getElementById('dash-email-pill');
  if (ep) {
    const em = d.emails;
    if (em) {
      const sent = Number(em.sent_30d) || 0, failed = Number(em.failed_30d) || 0;
      ep.hidden = false;
      ep.innerHTML = esc(_plural(sent, 'email', 'emails') + ' sent in 30 days') + (failed ? ', <strong style="color:var(--warn)">' + failed + ' failed</strong>' : '');
    } else { ep.hidden = true; }
  }

  // Sidebar badge = what Renewals & Expiry lists by default (overdue plus due in the next 60 days)
  const compBadge = document.getElementById('compliance-badge');
  if (compBadge) { const n = Number(A.due_60) || 0; compBadge.textContent = n; compBadge.hidden = n === 0; }

  _renderAttention(A);
  _renderChart(d);
  _renderActivity(d.activity || []);
  const all = document.getElementById('dash-act-all'); if (all) all.hidden = !_isAdminUser();
  _renderReminders(d, remOn, remDays);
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
  el.innerHTML = tiles.map(t => `<div class="dash2-attn"><div class="dash2-attn-lbl"><span class="dash2-dot ${t.level}"></span>${t.label}</div><div class="dash2-attn-num">${t.value}</div><div class="dash2-attn-note">${t.note}</div><button type="button" class="dash2-link" onclick="${t.go}">${t.action}</button></div>`).join('');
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

// Chart card: "Coming up" (default) and "Issued".
export function dashChartTab(which, scroll) {
  _dashChartTab = which === 'issued' ? 'issued' : 'forecast';
  if (_dashData) _renderChart(_dashData);
  if (scroll) document.getElementById('dash-chart-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function _forecastSpec(d) {
  const f = d.forecast || [];
  if (!f.length) return { title: 'Renewals coming up', sub: 'No renewal dates yet.', lead: '', insight: '', label: 'No renewals are due yet.' };
  const byYm = Object.fromEntries(f.map(r => [r.ym, r]));
  const [y0, m0] = _ymParts(f[0].ym), [y1, m1] = _ymParts(f[f.length - 1].ym);
  const rows = []; let y = y0, m = m0;
  while (y < y1 || (y === y1 && m <= m1)) { const ym = y + '-' + String(m).padStart(2, '0'); rows.push({ ym, y, m, ...(byYm[ym] || {}) }); if (++m > 12) { m = 1; y++; } }
  const tot = r => (r.pat || 0) + (r.gas || 0) + (r.el || 0) + (r.fire || 0) + (r.aov || 0);
  const all = rows.reduce((s, r) => s + tot(r), 0);
  const top = [...rows].sort((a, b) => tot(b) - tot(a) || (a.ym < b.ym ? -1 : 1)).slice(0, 2).filter(r => tot(r) > 0).sort((a, b) => (a.ym < b.ym ? -1 : 1));
  let insight = '', lead = 'Coming up.';
  if (top.length === 2 && (tot(top[0]) + tot(top[1])) / all >= 0.4) {
    const names = top[0].y === top[1].y ? `${_monthLong(top[0].y, top[0].m)} and ${_monthLong(top[1].y, top[1].m)} ${top[1].y}` : `${_monthLong(top[0].y, top[0].m)} ${top[0].y} and ${_monthLong(top[1].y, top[1].m)} ${top[1].y}`;
    insight = `${tot(top[0]) + tot(top[1])} of your ${all} certificates fall due in ${names}.`;
    lead = 'Plan ahead.';
  } else if (all) { insight = `${all} certificates have a renewal coming up.`; }
  const first = (d.attention || {}).first_due;
  if (first) insight += ` The first renewal is on ${_fmtDay(first)}.`;
  const span = y0 === y1 ? `by month in ${y0}` : `by month from ${_monthShort(y0, m0)} ${y0} to ${_monthShort(y1, m1)} ${y1}`;
  const label = `Bar chart of certificates due for renewal each month, ${_monthLong(y0, m0)} ${y0} to ${_monthLong(y1, m1)} ${y1}.` + (top.length ? ' ' + top.map(r => `${_monthLong(r.y, r.m)} ${r.y} has ${tot(r)}`).join(' and ') + '.' : '');
  return {
    title: 'Renewals coming up', sub: `When each certificate's next test or inspection is due, ${span}`, lead, insight, label,
    labels: rows.map(r => r.y === y0 ? _monthShort(r.y, r.m) : `${_monthShort(r.y, r.m)} '${String(r.y).slice(2)}`),
    titles: rows.map(r => `${_monthLong(r.y, r.m)} ${r.y}`),
    series: { pat: rows.map(r => r.pat || 0), gas: rows.map(r => r.gas || 0), el: rows.map(r => r.el || 0), fire: rows.map(r => r.fire || 0), aov: rows.map(r => r.aov || 0) }
  };
}

function _issuedSpec(d) {
  const m6 = (d.issued_monthly || []).map(r => { const [y, m] = _ymParts(r.ym); return { ...r, y, m }; });
  if (!m6.length) return { title: 'Certificates issued', sub: 'Nothing issued yet.', lead: '', insight: '', label: 'No certificates issued yet.' };
  const tot = r => (r.pat || 0) + (r.gas || 0) + (r.el || 0) + (r.fire || 0) + (r.aov || 0);
  const first = m6[0], cur = m6[m6.length - 1], prev = m6.length > 1 ? m6[m6.length - 2] : null;
  let lead = '', insight = '';
  if (prev) {
    const busiest = m6.slice(0, -1).every(r => tot(prev) >= tot(r));
    lead = busiest ? 'Busiest month so far.' : 'Last month.';
    insight = `${_monthLong(prev.y, prev.m)} had ${tot(prev)} certificates. ${tot(cur)} ${tot(cur) === 1 ? 'has' : 'have'} been issued so far in ${_monthLong(cur.y, cur.m)}.`;
  }
  return {
    title: 'Certificates issued', sub: `By month since ${_monthLong(first.y, first.m)} ${first.y}. ${_monthLong(cur.y, cur.m)} is the month so far.`, lead, insight,
    label: `Bar chart of certificates issued each month from ${_monthLong(first.y, first.m)} to ${_monthLong(cur.y, cur.m)} ${cur.y}.` + (prev ? ` ${_monthLong(prev.y, prev.m)} has ${tot(prev)}.` : ''),
    labels: m6.map(r => _monthShort(r.y, r.m)),
    titles: m6.map(r => `${_monthLong(r.y, r.m)} ${r.y}`),
    series: { pat: m6.map(r => r.pat || 0), gas: m6.map(r => r.gas || 0), el: m6.map(r => r.el || 0), fire: m6.map(r => r.fire || 0), aov: m6.map(r => r.aov || 0) }
  };
}

// Bars are plain HTML, not a canvas, so the chart also works offline and prints well.
function _renderChart(d) {
  const fcOn = _dashChartTab === 'forecast';
  const spec = fcOn ? _forecastSpec(d) : _issuedSpec(d);
  const tF = document.getElementById('dash-tab-forecast'), tI = document.getElementById('dash-tab-issued');
  if (tF) { tF.classList.toggle('active', fcOn); tF.setAttribute('aria-selected', fcOn ? 'true' : 'false'); }
  if (tI) { tI.classList.toggle('active', !fcOn); tI.setAttribute('aria-selected', fcOn ? 'false' : 'true'); }
  const setT = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  setT('dash-chart-title', spec.title); setT('dash-chart-sub', spec.sub || ' ');
  const wrap = document.getElementById('dash-chart-wrap'), bars = document.getElementById('dash-bars'), labs = document.getElementById('dash-bar-labels'), ins = document.getElementById('dash-chart-insight');
  if (wrap) wrap.setAttribute('aria-label', spec.label || '');
  if (!bars || !labs) return;
  if (!spec.series) { bars.innerHTML = '<div class="dash2-empty" style="width:100%">' + esc(spec.sub || 'Nothing to show yet.') + '</div>'; labs.innerHTML = ''; if (ins) ins.hidden = true; return; }
  const n = spec.labels.length;
  const totals = spec.labels.map((_, i) => _KINDS.reduce((s, k) => s + (spec.series[k][i] || 0), 0));
  const scale = 140 / Math.max(...totals, 1);
  const h = v => (v > 0 ? Math.max(1, Math.round(v * scale)) : 0);
  if (wrap) wrap.style.minWidth = Math.max(280, n * 28) + 'px';
  bars.innerHTML = spec.labels.map((_, i) => {
    const tip = `${spec.titles[i]}: ` + _KINDS.filter(k => spec.series[k][i] > 0).map(k => `${_KIND_NAME[k]} ${spec.series[k][i]}`).join(', ') + (totals[i] ? '' : 'none') + ` (total ${totals[i]})`;
    return `<div class="dash2-bar-col" title="${esc(tip)}"><div class="dash2-bar-val">${totals[i]}</div><div class="dash2-bar-stack">${_KINDS.map(k => `<div style="height:${h(spec.series[k][i])}px;background:${_KIND_COLOR[k]}"></div>`).join('')}</div></div>`;
  }).join('');
  labs.innerHTML = spec.labels.map(l => `<div>${esc(l)}</div>`).join('');
  if (ins) { ins.hidden = !spec.insight; ins.innerHTML = spec.insight ? `<strong>${esc(spec.lead)}</strong> ${esc(spec.insight)}` : ''; }
}

function _renderActivity(items) {
  const el = document.getElementById('dash-activity'); if (!el) return;
  if (!items.length) { el.innerHTML = '<div class="dash2-empty">No certificates yet</div>'; return; }
  const labels = { issued: 'Issued', draft: 'Draft', unsat: 'Unsatisfactory' };
  el.innerHTML = items.map(r => {
    const kind = _KIND_NAME[r.type] ? r.type : 'pat';
    const st = labels[r.status] ? r.status : 'draft';
    const who = r.engineer ? ' by ' + _oneLine(r.engineer) : '';
    let meta = st === 'draft' ? 'Saved as a draft' + who : st === 'unsat' ? 'Unsatisfactory result' + (who ? ', issued' + who : '') : 'Issued' + who;
    if (r.emailed) meta += r.emailed_to ? ' and emailed to ' + _oneLine(r.emailed_to) : ' and emailed';
    const title = _oneLine(r.address) || r.ref || 'No address';
    return `<div class="dash2-act"><span class="dash2-chip ${kind}">${_KIND_NAME[kind]}</span><div class="dash2-act-main"><div class="dash2-act-title" title="${esc(r.ref || '')}">${esc(title)}</div><div class="dash2-act-meta">${esc(meta)}</div></div><div class="dash2-act-when">${esc(_whenLabel(r.at))}</div><span class="dash2-act-status ${st}">${labels[st]}</span></div>`;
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
    return (i.type === 'gas' ? 'Gas CP12 — ' : i.type === 'el' ? 'EL — ' : i.type === 'aov' ? 'AOV — ' : 'Fire alarm — ') + (a || i.ref || String(i.id).slice(-6).toUpperCase());
  };
  banner.hidden = false;
  banner.innerHTML = '<strong>🔔 Expiry Reminders</strong> — ' + total + ' certificate' + (total === 1 ? '' : 's') + ' expiring within ' + remDays + ' days:<ul style="margin:8px 0 0;padding-left:20px">'
    + items.map(i => `<li style="margin-bottom:3px">${esc(label(i))} <span style="color:${i.days <= 7 ? 'var(--error)' : 'var(--muted)'}">(${i.days === 0 ? 'today' : i.days + ' day' + (i.days === 1 ? '' : 's')})</span></li>`).join('')
    + (total > items.length ? `<li>…and ${total - items.length} more</li>` : '')
    + `</ul><button type="button" onclick="this.closest('#expiry-reminder-banner').hidden=true" style="margin-top:8px;background:none;border:none;color:var(--muted);cursor:pointer;font-size:12px;padding:0">Dismiss</button>`;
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
  else if (type === 'aov') navigate('aov-history');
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
  if (sub) sub.textContent = `${_compAll.length} total items across PAT, Gas, EL, Fire & AOV · ${_compAll.filter(i => i.overdue).length} overdue`;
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
    fire: '<span style="background:#fee2e2;color:#991b1b;font-size:10px;font-weight:700;padding:2px 8px;border-radius:4px">🔔 Fire</span>',
    aov: '<span style="background:#cffafe;color:#155e75;font-size:10px;font-weight:700;padding:2px 8px;border-radius:4px">🌀 AOV</span>'
  };
  el.innerHTML = items.map(i => {
    const dStr = i.due.toLocaleDateString('en-GB');
    const urgClass = i.overdue ? 'overdue' : i.daysLeft <= 7 ? 'urgent' : 'due';
    const urgLabel = i.overdue ? `OVERDUE ${Math.abs(i.daysLeft)}d ago` : i.daysLeft === 0 ? 'TODAY' : i.daysLeft === 1 ? 'Tomorrow' : 'Due ' + dStr;
    const meta = i.type === 'pat' ? `${i.label}${i.assetId ? ' · Asset: ' + i.assetId : ''}` : i.certDate ? `Last cert: ${i.certDate}` : i.label || 'Annual Safety Check';
    const action = i.type === 'pat' ? `<button class="btn btn-primary btn-sm" onclick="loadPATForm('${esc(i.id)}')">Open PAT</button>` : i.type === 'el' ? `<button class="btn btn-primary btn-sm" onclick="startNewEL()">New EL</button>` : i.type === 'fire' ? `<button class="btn btn-primary btn-sm" onclick="startNewFire()">New Fire</button>` : i.type === 'aov' ? `<button class="btn btn-primary btn-sm" onclick="startNewAov()">New AOV</button>` : `<button class="btn btn-primary btn-sm" onclick="startNewGas()">New Gas</button>`;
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
