// ============================================================
//  uploads-panel.js — "Waiting to upload": what is saved only on
//  this device, and how much space the app takes on it
// ============================================================
import { idbGetAll, syncQueue, uploadingId } from './offline.js';
import { state } from './state.js';
import { esc } from './utils.js';
import { savedWhen } from './saved-copy.js';

const KINDS = { pat_upsert: 'PAT', gas_upsert: 'Gas CP12', el_upsert: 'Emergency Lighting', fire_upsert: 'Fire Alarm', aov_upsert: 'AOV / Smoke Control',
  plan_upsert: 'Floor plan', planrev_upsert: 'Floor plan', planimg_upsert: 'Floor plan' };

function _address(item) {
  const f = item.form || {}, d = f.data || {};
  if (item.type === 'plan_upsert') return [f.title, f.address].filter(Boolean).join(' · ') || 'Floor plan';
  if (item.type === 'planrev_upsert') return 'Drawing, revision ' + f.rev + (f.status === 'issued' ? ' (issued)' : '');
  if (item.type === 'planimg_upsert') return 'Picture of the drawing';
  const parts = item.type === 'pat_upsert' ? [f.property_address]
    : item.type === 'gas_upsert' ? [f.install_address, (f.install_address || '').includes(f.install_postcode) ? '' : f.install_postcode]
    : [d.premisesName, d.premAddr1, d.premAddr2, d.premAddr3, d.premPostcode];
  return parts.filter(Boolean).join(', ').replace(/\s*\n\s*/g, ', ') || f.premises_address || 'No address';
}

function _what(item) {
  if (/^plan/.test(item.type)) return 'saved on this device';
  const isNew = !item.supabaseId || !!item.newId;   // saved with no signal as a new certificate
  const issue = item.type === 'pat_upsert' && (item.status === 'completed' || item.form?.status === 'completed');
  if (!isNew) return 'change to a saved certificate';
  if (item.type === 'gas_upsert') return 'new draft';
  return issue ? 'new, to be issued' : 'new';
}

// What the server or the connection said, in words that can be acted on
function _why(item) {
  if (state.currentUser && item.userId && item.userId !== state.currentUser.id) {
    return 'Saved by another account. Sign in with that account to upload it.';
  }
  const m = item.error;
  if (/fetch|network|no connection|load failed/i.test(m)) return 'There was no connection when it was tried.';
  if (/numbering settings/i.test(m)) return 'Its number could not be chosen, because the settings did not load.';
  if (/did not save the record/i.test(m)) return 'The server did not save it.';
  if (/row-level security|permission denied|not authorized|jwt/i.test(m)) return 'The server refused it for this account. Ask an administrator.';
  return 'The server refused it: ' + m;
}

// [style, label, explanation]
function _status(item, items) {
  if (item.localId === uploadingId()) return ['busy', 'Uploading', ''];
  // A later save of a certificate waits while an earlier one has not gone up
  const behind = item.supabaseId && items.some(o => o.error && o.localId < item.localId && o.type === item.type && o.supabaseId === item.supabaseId);
  if (behind) return ['wait', 'Waiting', 'Goes up after the earlier save of this certificate.'];
  if (item.error) return ['bad', 'Not uploaded', _why(item)];
  return ['wait', 'Waiting', ''];
}

function _size(bytes) {
  if (bytes < 1024) return bytes ? 'under 1 KB' : '0 KB';
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB';
  return (bytes / 1024 / 1024).toFixed(1) + ' MB';
}

// The saved lists live in localStorage, which a browser limits to about 5 MB. The rest is what it reports for
// the whole app: waiting certificates and the app's own files.
async function _storage() {
  let lists = 0, total = null;
  try {
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); lists += k.length + (localStorage.getItem(k) || '').length; }
  } catch {}
  try { const used = (await navigator.storage?.estimate?.())?.usage; if (used != null) total = used + lists; } catch {}
  return { lists, total };
}

function _item(item, items, bytes) {
  const [style, label, why] = _status(item, items);
  return `<div class="up-item">
    <div class="up-top"><span>${KINDS[item.type] || 'Certificate'} · ${_what(item)}</span><span class="up-chip ${style}">${label}</span></div>
    <div class="up-addr">${esc(_address(item))}</div>
    <div class="up-meta">Saved ${item.ts ? savedWhen(item.ts) : 'on this device'} · ${_size(bytes)}</div>
    ${why ? `<div class="up-why ${style}">${esc(why)}</div>` : ''}
  </div>`;
}

let _draw = 0;
async function _render() {
  const body = document.getElementById('uploads-body');
  if (!body) return;
  const draw = ++_draw;
  let items = null;
  try { items = await idbGetAll(); } catch {}
  const store = await _storage();
  if (draw !== _draw) return;

  const n = items?.length || 0, offline = !navigator.onLine, busy = uploadingId() != null;
  const saved = n === 1 ? '1 certificate is' : n + ' certificates are';
  const head = !items ? 'This browser would not open its saved certificates.'
    : !n ? 'All saved. Nothing is waiting to upload.'
    : busy ? `Uploading. ${n} still to go.`
    : offline ? `No signal. ${saved} saved only on this device, and will upload when you have signal.`
    : `${saved} saved only on this device.`;
  const sizes = (items || []).map(i => new Blob([JSON.stringify(i)]).size);
  const waitingBytes = sizes.reduce((a, b) => a + b, 0);
  const row = (name, value) => `<div><span>${name}</span><strong>${value}</strong></div>`;

  body.innerHTML = `<p class="up-head" role="status">${head}</p>`
    + (n && !offline && !busy ? '<button type="button" class="btn btn-primary btn-sm up-now">Upload now</button>' : '')
    + (items || []).map((item, i) => _item(item, items, sizes[i])).join('')
    + `<div class="up-store"><div class="up-store-title">Stored on this device</div>`
    + row('Waiting to upload', _size(waitingBytes))
    + row('Saved lists and drafts', _size(store.lists) + ' of about 5 MB')
    + (store.total != null ? row('Everything together', _size(store.total)) : '')
    + `</div><p class="up-note">Waiting certificates stay on this device until they upload, even if you sign out. Clearing the browser's data would delete them.</p>`;
  body.querySelector('.up-now')?.addEventListener('click', () => syncQueue());
}

function _modal() {
  let m = document.getElementById('uploads-modal');
  if (m) return m;
  m = document.createElement('div');
  m.id = 'uploads-modal';
  m.className = 'modal-backdrop hidden';
  m.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="uploads-title">
    <div class="modal-header"><div class="modal-title" id="uploads-title">Waiting to upload</div><button type="button" class="modal-close" aria-label="Close">×</button></div>
    <div id="uploads-body"></div>
  </div>`;
  m.addEventListener('click', e => { if (e.target === m || e.target.closest('.modal-close')) m.classList.add('hidden'); });
  document.body.appendChild(m);
  return m;
}

export function openUploads() {
  _modal().classList.remove('hidden');
  _render();
}

// Stays current while open
function _refresh() {
  if (document.getElementById('uploads-modal')?.classList.contains('hidden') === false) _render();
}
['ohm-sync', 'online', 'offline'].forEach(name => window.addEventListener(name, _refresh));
