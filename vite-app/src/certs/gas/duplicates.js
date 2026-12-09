// ============================================================
//  duplicates.js — warns when a gas certificate for the same
//  property was already made in the last two weeks
// ============================================================
import { sb } from '../../lib/supabase.js';
import { esc } from '../../lib/utils.js';

const WINDOW_DAYS = 14;

// Same property = same address and postcode, ignoring case, spaces and punctuation
function _key(address, postcode) {
  return ((address || '') + ' ' + (postcode || '')).toLowerCase().replace(/[^a-z0-9]/g, '');
}

// The property that was last checked. A clean result is trusted for a minute (so the wizard and the form
// do not both ask the database); "carry on anyway" is remembered until a certificate is started or opened.
let _ok = { key: '', until: 0 };
export function gasResetDuplicateCheck() { _ok = { key: '', until: 0 }; }

// Other certificates already made for this property (drafts too), newest first.
// A failed check must never stop an engineer, so being offline or an error returns nothing.
export async function gasFindRecentAtAddress(address, postcode, excludeId) {
  if (!(address || '').trim() || !navigator.onLine) return [];
  const key = _key(address, postcode);
  const since = new Date(Date.now() - WINDOW_DAYS * 864e5).toISOString();
  try {
    const { data, error } = await sb.from('gas_certs')
      .select('id,ref_number,status,install_address,install_postcode,created_at,completed_at')
      .is('deleted_at', null)
      .or('created_at.gte.' + since + ',completed_at.gte.' + since)
      .order('created_at', { ascending: false })
      .limit(300);
    if (error || !data) return [];
    return data.filter(r => r.id !== excludeId && _key(r.install_address, r.install_postcode) === key);
  } catch (e) { return []; }
}

function _when(r) {
  const issued = r.status === 'completed' && r.completed_at;
  const d = new Date(issued ? r.completed_at : r.created_at);
  const midnight = x => new Date(x.getFullYear(), x.getMonth(), x.getDate());
  const days = Math.round((midnight(new Date()) - midnight(d)) / 864e5);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const day = days <= 0 ? 'today at ' + time : days === 1 ? 'yesterday at ' + time : d.toLocaleDateString('en-GB');
  return (issued ? 'Issued ' : 'Draft started ') + day;
}

// Resolves to 'open', 'go' or 'cancel'
function _ask(found, goLabel, canOpen) {
  return new Promise(resolve => {
    document.getElementById('gas-dup-modal')?.remove();
    const m = document.createElement('div');
    m.id = 'gas-dup-modal';
    m.className = 'modal-backdrop';
    m.style.zIndex = '10050';
    const shown = found.slice(0, 3);
    const rows = shown.map(r => `<div style="padding:9px 11px;border:1px solid var(--border);border-radius:8px;margin-bottom:6px;background:var(--surface2)"><div style="font-weight:600;font-size:13px;overflow-wrap:anywhere">${esc(r.ref_number || 'Draft, no number yet')}</div><div style="font-size:12px;color:var(--muted);margin-top:2px">${esc(_when(r))}</div></div>`).join('');
    const more = found.length > shown.length ? `<div style="font-size:12px;color:var(--muted);margin-bottom:6px">and ${found.length - shown.length} more</div>` : '';
    m.innerHTML = `<div class="modal" role="dialog" aria-modal="true" style="max-width:420px">
      <div class="modal-header"><div class="modal-title">Already made for this address</div><button class="modal-close" data-act="cancel" aria-label="Close">×</button></div>
      <p style="font-size:13px;color:var(--muted);margin:0 0 12px;line-height:1.5">${found.length === 1 ? 'A gas certificate for this property was' : 'Gas certificates for this property were'} made in the last ${WINDOW_DAYS} days. Making another may leave two for the same visit.</p>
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

// Returns true when it is fine to carry on. If anything in the check itself goes wrong it also returns true,
// because a broken warning must never stop an engineer issuing a certificate.
async function _check(address, postcode, excludeId, goLabel, openFn) {
  let key, found;
  try {
    key = _key(address, postcode);
    if (!key || (key === _ok.key && Date.now() < _ok.until)) return true;
    found = await gasFindRecentAtAddress(address, postcode, excludeId);
    if (!found.length) { _ok = { key, until: Date.now() + 60000 }; return true; }
  } catch (e) { return true; }
  const act = await _ask(found, goLabel, !!openFn).catch(() => 'go');
  if (act === 'go') { _ok = { key, until: Infinity }; return true; }
  if (act === 'open') openFn(found[0].id);
  return false;
}

// Leaving the Property step of a new certificate. Nothing is lost yet, so it offers to open the existing one.
export function gasCheckAtPropertyStep(address, postcode, openFn) {
  return _check(address, postcode, null, 'Carry on anyway', openFn);
}

// Just before issuing. Another certificate for the same property is a possible double, so it asks first.
export function gasCheckBeforeIssue(address, postcode, excludeId) {
  return _check(address, postcode, excludeId, 'Issue anyway', null);
}
