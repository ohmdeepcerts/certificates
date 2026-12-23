import { sb } from '../lib/supabase.js';
import { esc } from '../lib/utils.js';

// ── Audit log event writer ─────────────────────────────────────────────────
export async function logAppEvent(eventType, certType, certId, certRef, extra = {}) {
  try {
    const { error } = await sb.rpc('log_app_event', {
      p_event_type: eventType,
      p_cert_type:  certType  || null,
      p_cert_id:    certId    || null,
      p_cert_ref:   certRef   || null,
      p_metadata: {
        user_agent: navigator.userAgent.slice(0, 200),
        request_id: (crypto.randomUUID?.()) || Math.random().toString(36).slice(2),
        ...extra,
      },
    });
    if (error) console.warn('[audit]', eventType, error.message);
  } catch (e) {
    console.warn('[audit]', eventType, e);
  }
}

// ── Audit log page state ───────────────────────────────────────────────────
let _auditAll  = [];
let _auditPage = 0;
let _auditTab  = 'activity';
const _AUDIT_PER_PAGE = 50;

// ── Load & render ──────────────────────────────────────────────────────────
export async function loadAuditLog() {
  const tab = _auditTab;
  // Settings tabs share this class and clear it globally, so re-mark on every load
  document.querySelectorAll('#audit-tabs .settings-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  const el = document.getElementById('audit-list');
  const pg = document.getElementById('audit-pagination');
  if (pg) { pg.hidden = true; pg.style.display = ''; }
  if (el) el.innerHTML = '<div class="empty-state"><div class="empty-icon">📄</div><p>Loading…</p></div>';
  const { data, error } = await sb
    .from(tab === 'emails' ? 'email_sends' : 'audit_events')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(1000);
  if (tab !== _auditTab) return;
  if (error) {
    if (el) el.innerHTML = `<div class="empty-state"><div class="empty-icon">⚠</div><p>${esc(error.message)}</p></div>`;
    return;
  }
  if (!data || !data.length) {
    if (el) el.innerHTML = `<div class="empty-state"><div class="empty-icon">📄</div><p>${tab === 'emails' ? 'No emails recorded yet' : 'No audit entries yet'}</p></div>`;
    return;
  }
  _auditAll  = data;
  _auditPage = 0;
  renderAuditPage();
}

export function switchAuditTab(tab) {
  _auditTab = tab;
  loadAuditLog();
}

const _TH = 'text-align:left;padding:8px;color:var(--muted);font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.5px';
const _TYPE_LABEL = { pat: 'PAT', gas: 'Gas', el: 'EL', fire: 'Fire', aov: 'AOV' };

function _auditTable(headings, rows) {
  return `<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
    <thead><tr style="border-bottom:2px solid var(--border)">${headings.map(h => `<th style="${_TH}">${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.join('')}</tbody></table></div>`;
}

// Some gas refs are stored as a JSON blob rather than plain text
function _refText(ref) {
  if (!ref || !ref.trim().startsWith('{')) return ref || '—';
  try { const p = JSON.parse(ref); return p.ref || p.baseRef || '—'; } catch { return ref; }
}

function _activityRow(e) {
  const colors = {
    CREATED:           '#10b981',
    UPDATED_DRAFT:     '#6366f1',
    ISSUED:            '#f59e0b',
    SUPERSEDED:        '#8b5cf6',
    DELETED:           '#ef4444',
    PDF_DOWNLOADED:    '#3b82f6',
    EMAILED:           '#06b6d4',
    SERIAL_GAP_NOTED:  '#f97316',
  };
  const c   = colors[e.event_type] || '#94a3b8';
  const src = e.metadata?.source === 'trigger'
    ? '<span title="Database trigger — cannot be bypassed" style="font-size:10px;color:#10b981">⚙ trigger</span>'
    : '<span style="font-size:10px;color:#6b7280">app</span>';
  return `<tr style="border-bottom:1px solid var(--border)">
    <td style="padding:8px;color:var(--muted);white-space:nowrap;font-size:12px">${new Date(e.created_at).toLocaleString('en-GB')}</td>
    <td style="padding:8px"><span style="background:${c}22;color:${c};padding:2px 7px;border-radius:4px;font-size:11px;font-weight:700;letter-spacing:.3px">${esc(e.event_type || '—')}</span></td>
    <td style="padding:8px"><span class="badge badge-${e.cert_type === 'gas' ? 'due' : 'done'}">${esc(e.cert_type || '—')}</span></td>
    <td style="padding:8px;font-weight:600;font-size:12px">${esc(_refText(e.cert_ref))}</td>
    <td style="padding:8px;font-size:12px;color:var(--muted)">${esc(e.user_email || '—')}</td>
    <td style="padding:8px;font-size:11px;color:var(--muted)">${esc(e.user_role || '—')}</td>
    <td style="padding:8px">${src}</td>
  </tr>`;
}

function _emailRow(e) {
  const td = 'padding:8px;font-size:12px';
  return `<tr style="border-bottom:1px solid var(--border)">
    <td style="${td};color:var(--muted);white-space:nowrap">${new Date(e.created_at).toLocaleString('en-GB')}</td>
    <td style="${td}"><span class="badge badge-${e.cert_type === 'gas' ? 'due' : 'done'}">${esc(_TYPE_LABEL[e.cert_type] || e.cert_type || '—')}</span></td>
    <td style="${td};font-weight:600">${esc(_refText(e.cert_ref))}</td>
    <td style="${td}">${esc((e.to_email || '—').toLowerCase())}</td>
    <td style="${td};color:var(--muted)">${esc(e.sent_by_email || '—')}</td>
  </tr>`;
}

export function renderAuditPage() {
  const el = document.getElementById('audit-list');
  if (!el) return;
  const emails = _auditTab === 'emails';
  const total = _auditAll.length;
  const pages = Math.ceil(total / _AUDIT_PER_PAGE);
  const start = _auditPage * _AUDIT_PER_PAGE;
  const data  = _auditAll.slice(start, start + _AUDIT_PER_PAGE);
  el.innerHTML = `<div style="font-size:12px;color:var(--muted);margin-bottom:10px">Showing ${start + 1}–${Math.min(start + data.length, total)} of ${total} ${emails ? 'emails · CC and BCC copies are not listed' : 'events'}</div>`
    + (emails
      ? _auditTable(['Time', 'Type', 'Certificate', 'Sent to', 'Sent by'], data.map(_emailRow))
      : _auditTable(['Time', 'Event', 'Type', 'Ref', 'User', 'Role', 'Source'], data.map(_activityRow)));

  const pg   = document.getElementById('audit-pagination');
  const lbl  = document.getElementById('audit-page-label');
  const prev = document.getElementById('audit-prev-btn');
  const next = document.getElementById('audit-next-btn');
  if (pg)   { pg.hidden = pages <= 1; pg.style.display = pages > 1 ? 'flex' : ''; }
  if (lbl)  lbl.textContent = `Page ${_auditPage + 1} of ${pages}`;
  if (prev) prev.disabled   = _auditPage === 0;
  if (next) next.disabled   = _auditPage >= pages - 1;
}

export function prevAuditPage() {
  if (_auditPage > 0) {
    _auditPage--;
    renderAuditPage();
    document.getElementById('audit-list')?.scrollIntoView({ behavior: 'smooth' });
  }
}

export function nextAuditPage() {
  if (_auditPage < Math.ceil(_auditAll.length / _AUDIT_PER_PAGE) - 1) {
    _auditPage++;
    renderAuditPage();
    document.getElementById('audit-list')?.scrollIntoView({ behavior: 'smooth' });
  }
}

// Backward-compat globals for HTML onclick= handlers
window.prevAuditPage = prevAuditPage;
window.nextAuditPage = nextAuditPage;
window.switchAuditTab = switchAuditTab;
