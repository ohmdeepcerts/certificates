// ============================================================
//  duplicates.js — warns when a certificate of the same kind for
//  the same property was already made in the last two weeks.
//  Used by the Gas, PAT and EL wizards.
// ============================================================
import { sb } from '../../lib/supabase.js';
import { mustKeepOnDevice } from '../../lib/offline.js';
import { esc, showOverlay, hideOverlay } from '../../lib/utils.js';

const WINDOW_DAYS = 14;
const GIVE_UP_MS = 6000;   // on a bad signal, carry on without the warning rather than hold the engineer up

// Same property = same address and postcode, ignoring case, spaces and punctuation
export function propertyKey() {
  return Array.prototype.join.call(arguments, ' ').toLowerCase().replace(/[^a-z0-9]/g, '');
}

// How each kind of certificate stores the property, so a saved one can be compared with what is being typed.
// EL and Fire keep the address inside their data, so only the few fields needed are read (not the whole record).
const TYPES = {
  gas: {
    table: 'gas_certs', noun: 'gas certificate', article: 'A', usesCompletedAt: true,
    cols: 'id,ref_number,status,created_at,completed_at,install_address,install_postcode',
    keyOf: r => propertyKey(r.install_address, r.install_postcode),
  },
  pat: {
    table: 'pat_reports', noun: 'PAT report', article: 'A', usesCompletedAt: true,
    cols: 'id,ref_number,status,created_at,completed_at,property_address',
    keyOf: r => propertyKey(r.property_address),
  },
  el: {
    table: 'el_certs', noun: 'EL certificate', article: 'An', usesCompletedAt: false,
    cols: 'id,ref_number,cert_type,created_at,premisesName:data->>premisesName,premAddr1:data->>premAddr1,premAddr2:data->>premAddr2,premPostcode:data->>premPostcode',
    keyOf: r => propertyKey(r.premisesName, r.premAddr1, r.premAddr2, r.premPostcode),
  },
};

// The property last checked, per kind. A clean result is trusted for a minute (so the wizard and the form do not
// both ask the database); "carry on anyway" is remembered until a certificate is started or opened.
const _ok = {};
export function dupResetCheck(type) { delete _ok[type]; }

// Other certificates already made for this property (drafts too), newest first.
// A failed check must never stop an engineer, so being offline or an error returns nothing.
async function _findRecent(type, parts, excludeId) {
  const t = TYPES[type];
  const key = propertyKey.apply(null, parts);
  if (!t || !key || await mustKeepOnDevice()) return [];
  const since = new Date(Date.now() - WINDOW_DAYS * 864e5).toISOString();
  try {
    let q = sb.from(t.table).select(t.cols).is('deleted_at', null);
    q = t.usesCompletedAt ? q.or('created_at.gte.' + since + ',completed_at.gte.' + since) : q.gte('created_at', since);
    const tooSlow = new Promise(resolve => setTimeout(() => resolve({ error: 'too slow' }), GIVE_UP_MS));
    const { data, error } = await Promise.race([q.order('created_at', { ascending: false }).limit(300), tooSlow]);
    if (error || !data) return [];
    return data.filter(r => r.id !== excludeId && t.keyOf(r) === key);
  } catch (e) { return []; }
}

function _when(r) {
  const issued = r.status ? (r.status === 'completed' && r.completed_at) : true;   // EL has no draft state
  const d = new Date(r.status === 'completed' && r.completed_at ? r.completed_at : r.created_at);
  const midnight = x => new Date(x.getFullYear(), x.getMonth(), x.getDate());
  const days = Math.round((midnight(new Date()) - midnight(d)) / 864e5);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const day = days <= 0 ? 'today at ' + time : days === 1 ? 'yesterday at ' + time : d.toLocaleDateString('en-GB');
  return (issued ? 'Issued ' : 'Draft started ') + day + (r.cert_type ? ' · ' + r.cert_type : '');
}

// Resolves to 'open', 'go' or 'cancel'
function _ask(t, found, goLabel, canOpen) {
  return new Promise(resolve => {
    document.getElementById('dup-modal')?.remove();
    const m = document.createElement('div');
    m.id = 'dup-modal';
    m.className = 'modal-backdrop';
    m.style.zIndex = '10050';
    const shown = found.slice(0, 3);
    const rows = shown.map(r => `<div style="padding:9px 11px;border:1px solid var(--border);border-radius:8px;margin-bottom:6px;background:var(--surface2)"><div style="font-weight:600;font-size:13px;overflow-wrap:anywhere">${esc(r.ref_number || 'Draft, no number yet')}</div><div style="font-size:12px;color:var(--muted);margin-top:2px">${esc(_when(r))}</div></div>`).join('');
    const more = found.length > shown.length ? `<div style="font-size:12px;color:var(--muted);margin-bottom:6px">and ${found.length - shown.length} more</div>` : '';
    const lead = found.length === 1 ? `${t.article} ${t.noun} for this property was` : `${t.noun[0].toUpperCase() + t.noun.slice(1)}s for this property were`;
    m.innerHTML = `<div class="modal" role="dialog" aria-modal="true" style="max-width:420px">
      <div class="modal-header"><div class="modal-title">Already made for this address</div><button class="modal-close" data-act="cancel" aria-label="Close">×</button></div>
      <p style="font-size:13px;color:var(--muted);margin:0 0 12px;line-height:1.5">${lead} made in the last ${WINDOW_DAYS} days. Making another may leave two for the same visit.</p>
      ${rows}${more}
      <div class="modal-footer" style="flex-wrap:wrap;margin-top:14px">
        <button class="btn btn-secondary" data-act="cancel">Cancel</button>
        <button class="btn btn-secondary" data-act="go">${esc(goLabel)}</button>
        ${canOpen ? `<button class="btn btn-primary" data-act="open">${found.length === 1 ? 'Open it' : 'Open the latest'}</button>` : ''}
      </div></div>`;
    const onKey = e => { if (e.key === 'Escape') finish('cancel'); };
    const finish = act => { document.removeEventListener('keydown', onKey); m.remove(); resolve(act); };
    m.addEventListener('click', e => {
      const a = e.target.closest('[data-act]');
      if (a) finish(a.dataset.act); else if (e.target === m) finish('cancel');
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(m);
    // Enter should never do the risky thing by accident
    (m.querySelector('[data-act="open"]') || m.querySelector('[data-act="cancel"]')).focus();
  });
}

let _checking = false;

// Returns true when it is fine to carry on. If anything in the check itself goes wrong it also returns true,
// because a broken warning must never stop an engineer issuing a certificate.
// The screen is locked while it looks, and a second tap returns false, so one press can never issue twice.
async function _check(type, parts, excludeId, goLabel, openFn) {
  if (_checking) return false;
  let key, found;
  try {
    key = propertyKey.apply(null, parts);
    const ok = _ok[type];
    if (!key || (ok && key === ok.key && Date.now() < ok.until)) return true;
    _checking = true;
    showOverlay('Checking…');
    try { found = await _findRecent(type, parts, excludeId); }
    finally { _checking = false; hideOverlay(); }
    if (!found.length) { _ok[type] = { key, until: Date.now() + 60000 }; return true; }
  } catch (e) { return true; }
  const act = await _ask(TYPES[type], found, goLabel, !!openFn).catch(() => 'go');
  if (act === 'go') { _ok[type] = { key, until: Infinity }; return true; }
  if (act === 'open') openFn(found[0]);
  return false;
}

// Leaving the Property step of a new certificate. Nothing is lost yet, so it offers to open the existing one.
// parts: what makes the property (see TYPES); openFn receives the existing record.
export function dupAtPropertyStep(type, parts, openFn) {
  return _check(type, parts, null, 'Carry on anyway', openFn);
}

// Just before issuing. Another certificate for the same property is a possible double, so it asks first.
export function dupBeforeIssue(type, parts, excludeId) {
  return _check(type, parts, excludeId, 'Issue anyway', null);
}
