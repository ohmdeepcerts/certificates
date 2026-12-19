// The assistant panel on the dashboard, and its admin card in Settings.
// Every answer comes from the secure "assistant" server function (supabase/functions/assistant).
// Certificate answers are read from your own records just now. Rule answers are checked notes. Nothing is ever changed.
import { state } from '../lib/state.js';
import { toast, esc, confirm2 } from '../lib/utils.js';
import { getSetting, upsertSetting } from '../lib/settings.js';
import { callAssistant } from '../lib/assistant-api.js';

const $ = id => document.getElementById(id);
const isAdminUser = () => (state.currentProfile?.role || 'engineer') === 'admin';
const QUESTIONS = ['What is due in the next 30 days?', 'Which certificates are overdue?', 'How many drafts are waiting?', 'Are there certificates with no number?'];
const ACTIONS = { renewals: 1, drafts: 1, numbers: 1 };
const TONES = ['blue', 'green', 'yellow', 'orange'];

let _st = null;       // the last status from the server
let _shape = '';      // which version of the panel is on screen
let _busy = false;
let _seq = 0;
let _items = [];      // answers on screen, newest first

// ───────────────────────── The panel on the dashboard ─────────────────────────
export async function initAssistant() {
  const body = $('asst-body'); if (!body) return;
  if (!_st) body.innerHTML = '<p class="asst-muted">Checking the assistant…</p>';
  const r = await callAssistant({ action: 'status' });
  if (r.ok || !_st || !_st.ok) _st = r;   // offline later on: keep what we knew
  renderPanel();
}

const helpLine = () => '<p class="asst-fine">For now, use the search box above, or open <a onclick="navigate(\'compliance\')">Renewals &amp; Expiry</a> to see what is due.</p>';
const leftText = () => {
  const n = _st && typeof _st.asksLeft === 'number' ? _st.asksLeft : null;
  return n === null ? '' : n === 0 ? 'No questions left today' : n + (n === 1 ? ' question' : ' questions') + ' left today';
};

function renderPanel() {
  const body = $('asst-body'), sub = $('asst-sub'), pill = $('asst-pill'); if (!body) return;
  const s = _st || {};
  const head = (subText, pillText, on) => { if (sub) sub.textContent = subText; if (pill) { pill.textContent = pillText; pill.className = 'dash2-off' + (on ? ' on' : ''); } };
  const shape = JSON.stringify([!!s.ok, !!s.enabled, !!s.isAdmin, !!s.keySaved, !!s.paidConfirmed, !!s.switchedOn]);
  if (shape === _shape && $('asst-out')) { updateLeft(); return; }   // nothing changed: leave the questions and answers alone
  _shape = shape;

  if (!s.ok) {
    head('Not available right now', 'Off', false);
    body.innerHTML = `<p>${esc(s.error || 'The assistant could not be reached.')}</p>${helpLine()}`;
    return;
  }
  if (!s.enabled) {
    head(s.isAdmin ? 'Not switched on yet' : 'Switched off', 'Off', false);
    if (!s.isAdmin) { body.innerHTML = `<p><strong>The assistant is switched off.</strong></p><p>An admin can switch it on in Settings.</p>${helpLine()}`; return; }
    const item = (ok, text) => `<li class="${ok ? 'ok' : ''}"><span aria-hidden="true">${ok ? '✓' : '○'}</span> ${esc(text)}</li>`;
    body.innerHTML = `<p><strong>The assistant is not switched on yet.</strong></p><ul class="asst-check">${item(s.keySaved, 'A Gemini key is saved')}${item(s.paidConfirmed, 'The key is confirmed as a paid plan')}${item(s.switchedOn, 'The assistant is switched on')}</ul><div><button type="button" class="btn btn-primary btn-sm" onclick="assistantOpenSettings()">Open assistant settings</button></div>${helpLine()}`;
    return;
  }
  head('Ask about your certificates or a rule', 'On', true);
  body.innerHTML = `<form class="asst-form" onsubmit="return assistantAsk(event)">
      <label class="asst-sr" for="asst-q">Ask about your certificates or a rule</label>
      <textarea id="asst-q" rows="2" maxlength="300" placeholder="Ask about your certificates or a rule…" onkeydown="assistantKey(event)"></textarea>
      <div class="asst-form-row"><span class="asst-left" id="asst-left">${esc(leftText())}</span><button type="submit" class="btn btn-primary btn-sm" id="asst-go">Ask</button></div>
    </form>
    <div class="asst-chips">${QUESTIONS.map((q, i) => `<button type="button" class="asst-chip" onclick="assistantChip(${i})">${esc(q)}</button>`).join('')}</div>
    <div id="asst-out"></div>
    <div class="asst-sr" id="asst-live" aria-live="polite"></div>
    <p class="asst-fine">Answers about your certificates come from your own records, read just now. Rules come from notes someone has checked. The assistant never changes anything.</p>`;
  renderItems(false);
}

function updateLeft() { const e = $('asst-left'); if (e) e.textContent = leftText(); }
function setBusy(b) {
  const go = $('asst-go'), q = $('asst-q');
  if (go) { go.disabled = b; go.textContent = b ? 'Working…' : 'Ask'; }
  if (q) q.readOnly = b;
}

export function assistantKey(e) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); assistantAsk(); }
}
export async function assistantAsk(ev) {
  if (ev && ev.preventDefault) ev.preventDefault();
  const input = $('asst-q'); if (!input) return false;
  const q = String(input.value || '').replace(/\s+/g, ' ').trim();
  if (q.length < 3) { toast('Type a question first', 'warn'); input.focus(); return false; }
  await runQuestion(q, 'ask');
  return false;
}
export function assistantChip(i) {
  const q = QUESTIONS[i]; if (!q) return;
  const input = $('asst-q'); if (input && !_busy) input.value = q;
  runQuestion(q, 'ask');
}
export function assistantWeb(id) {
  const it = _items.find(x => x.id === id); if (it) runQuestion(it.q, 'web');
}

async function runQuestion(q, action) {
  if (_busy) return;
  _busy = true; setBusy(true);
  const it = { id: ++_seq, q, action, pending: action === 'web' ? 'Searching official sources…' : 'Checking your certificates…', expanded: false };
  _items.unshift(it); _items = _items.slice(0, 4);
  renderItems(false);
  const r = await callAssistant({ action, question: q });
  it.pending = '';
  if (r.ok) {
    it.card = r.card || {};
    if (_st) { if (action === 'ask' && typeof r.asksLeft === 'number') _st.asksLeft = r.asksLeft; if (action === 'web' && typeof r.webLeft === 'number') _st.webLeft = r.webLeft; }
    if (r.warning) it.warning = r.warning;
    const input = $('asst-q'); if (input && action === 'ask') input.value = '';
  } else {
    it.failed = true;
    it.card = { tag: 'Could not answer', tone: 'yellow', text: r.error || 'Something went wrong. Please try again.', rows: [], sources: [], buttons: [] };
    if (r.code === 'off') { _shape = ''; initAssistant(); }   // an admin switched it off meanwhile
  }
  _busy = false; setBusy(false); updateLeft(); renderItems(true);
}

function renderItems(announce) {
  const out = $('asst-out'); if (!out) return;
  out.innerHTML = _items.map(itemHtml).join('');
  if (announce) {
    const live = $('asst-live'), it = _items[0];
    if (live && it && it.card) live.textContent = [it.card.tag, it.card.text].filter(Boolean).join('. ');
  }
}

function srcHtml(s) {
  if (typeof s === 'string') return `<div>${esc(s)}</div>`;
  if (s && s.label) {
    const url = String(s.url || '');
    return /^https:\/\//i.test(url) ? `<div><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(s.label)}</a></div>` : `<div>${esc(s.label)}</div>`;
  }
  return '';
}

function itemHtml(it) {
  const q = `<div class="asst-q">${it.action === 'web' ? 'Official sources: ' : ''}${esc(it.q)}</div>`;
  if (it.pending) return `<div class="asst-item">${q}<div class="asst-card tone-grey"><div class="asst-wait"><span class="asst-spin" aria-hidden="true"></span>${esc(it.pending)}</div></div></div>`;
  const c = it.card || {};
  const tone = TONES.includes(c.tone) ? c.tone : 'grey';
  const rows = Array.isArray(c.rows) ? c.rows : [];
  const shown = it.expanded ? rows : rows.slice(0, 5);
  let h = `<div class="asst-item">${q}<div class="asst-card tone-${tone}">`;
  if (c.tag) h += `<div class="asst-tag">${esc(c.tag)}</div>`;
  if (c.text) h += `<div class="asst-text">${esc(c.text)}</div>`;
  if (shown.length) h += `<ul class="asst-rows">${shown.map(r => `<li><span class="asst-when">${esc(r.when || '')}</span><span class="asst-type">${esc(r.type || '')}</span><span class="asst-where">${esc(r.where || '')}</span>${r.status ? `<span class="asst-st">${esc(r.status)}</span>` : ''}</li>`).join('')}</ul>`;
  if (rows.length > 5) h += `<button type="button" class="dash2-link" onclick="assistantToggleRows(${it.id})">${it.expanded ? 'Show fewer' : 'Show all ' + rows.length + ' listed'}</button>`;
  const more = c.more && ACTIONS[c.more.action] ? c.more : null;
  if (more) h += `<button type="button" class="dash2-link" onclick="assistantMore('${more.action}')">${esc(more.label || 'Open')}</button>`;
  const src = (Array.isArray(c.sources) ? c.sources : []).map(srcHtml).filter(Boolean);
  if (src.length) h += `<div class="asst-src">${src.join('')}</div>`;
  if (c.foot) h += `<div class="asst-foot">${esc(c.foot)}</div>`;
  (Array.isArray(c.buttons) ? c.buttons : []).forEach(b => { if (b && b.id === 'web') h += `<div><button type="button" class="btn btn-secondary btn-sm" onclick="assistantWeb(${it.id})"${_busy ? ' disabled' : ''}>${esc(b.label || 'Search official sources')}</button></div>`; });
  if (it.warning) h += `<div class="asst-foot">${esc(it.warning)}</div>`;
  if (c.id && !it.failed && ['blue', 'green', 'orange'].includes(tone)) {
    h += it.fb ? '<div class="asst-fb">Thanks for telling us.</div>'
      : `<div class="asst-fb">Was this right? <button type="button" class="asst-fbtn" onclick="assistantFeedback(${it.id},'yes')">Yes</button><button type="button" class="asst-fbtn" onclick="assistantFeedback(${it.id},'no')">No</button></div>`;
  }
  return h + '</div></div>';
}

export function assistantToggleRows(id) { const it = _items.find(x => x.id === id); if (it) { it.expanded = !it.expanded; renderItems(false); } }
export function assistantMore(action) {
  if (action === 'renewals') window.dashOpenRenewals?.('60');
  else if (action === 'drafts') window.dashOpenDrafts?.();
  else if (action === 'numbers') window.dashNumbersReview?.();
}
export function assistantFeedback(id, value) {
  const it = _items.find(x => x.id === id); if (!it || !it.card || !it.card.id || it.fb) return;
  it.fb = value; renderItems(false);
  callAssistant({ action: 'feedback', id: it.card.id, value });
}
export function assistantOpenSettings() {
  window.navigate?.('settings');
  setTimeout(() => {
    const tab = Array.from(document.querySelectorAll('.settings-tab')).find(t => (t.getAttribute('onclick') || '').includes("'integrations'"));
    if (tab) tab.click();
    $('asst-admin')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, 80);
}

// ───────────────────────── The admin card in Settings ─────────────────────────
const MODEL_RE = /^[a-z0-9][a-z0-9.-]{2,60}$/;
let _testStop = false;
let _filled = false;   // whether the card was filled from the server's settings; if not, saving would reset them

export async function loadAssistantAdmin() {
  const box = $('asst-admin'); if (!box) return;
  if (!isAdminUser()) { box.hidden = true; return; }
  box.hidden = false;
  _filled = state.settingsLoaded;
  const set = (id, v) => { const e = $(id); if (e) e.value = v; };
  $('asst-paid').checked = getSetting('assistant_paid_confirmed', 'no') === 'yes';
  $('asst-on').checked = getSetting('assistant_enabled', 'off') === 'on';
  set('asst-limit-ask', getSetting('assistant_daily_limit', '40'));
  set('asst-limit-web', getSetting('assistant_web_daily_limit', '10'));
  set('asst-cap', getSetting('assistant_monthly_cap_usd', '25'));
  set('asst-m-router', getSetting('assistant_model_router', 'gemini-3.5-flash-lite'));
  set('asst-m-writer', getSetting('assistant_model_writer', 'gemini-3.5-flash-lite'));
  set('asst-m-backup', getSetting('assistant_model_backup', 'gemini-3.1-flash-lite'));
  set('asst-key-in', '');
  assistantPaidNote();
  await refreshAdmin();
}

export function assistantPaidNote() {
  const e = $('asst-paid-note'), on = $('asst-paid')?.checked;
  if (e) e.hidden = !!on;
}

async function refreshAdmin() {
  const el = $('asst-adm-status'); if (!el) return;
  el.innerHTML = '<span class="asst-muted">Checking…</span>';
  const [s, u] = await Promise.all([callAssistant({ action: 'status' }), callAssistant({ action: 'usage' })]);
  if (!s.ok) { el.innerHTML = `<span class="asst-bad">${esc(s.error || 'Could not reach the assistant.')}</span>`; return; }
  const row = (ok, label, detail) => `<li class="${ok ? 'ok' : ''}"><span aria-hidden="true">${ok ? '✓' : '○'}</span> <strong>${esc(label)}</strong> ${esc(detail)}</li>`;
  let h = '<ul class="asst-check">'
    + row(s.keySaved, 'Gemini key', s.keySaved ? 'is saved in the secure store. It can be replaced but never shown.' : 'is not saved yet.')
    + row(s.paidConfirmed, 'Paid plan', s.paidConfirmed ? 'is confirmed.' : 'is not confirmed yet. Nothing from your certificates is sent to Google until it is.')
    + row(s.switchedOn, 'Assistant', s.switchedOn ? 'is switched on.' : 'is switched off.')
    + '</ul>';
  if (u.ok && u.use) {
    const x = u.use, money = n => '$' + (Number(n) || 0).toFixed(2);
    h += `<p class="asst-fine">This month: ${esc(money(x.month_cost_usd))}${u.cap ? ' of a ' + esc(money(u.cap)) + ' budget' : ''} · ${esc(String(x.month_asks || 0))} questions · ${esc(String(x.month_web || 0))} official-site searches · ${esc(String(x.month_other || 0))} scans and rewrites · answers marked right ${esc(String(x.month_yes || 0))}, wrong ${esc(String(x.month_no || 0))}.</p>`;
  }
  el.innerHTML = h;
}

export async function assistantSaveKey() {
  const input = $('asst-key-in'); const key = String(input?.value || '').trim();
  if (!key) { toast('Paste the Gemini key first', 'warn'); return; }
  const btn = $('asst-key-btn'); if (btn) btn.disabled = true;
  const r = await callAssistant({ action: 'set_key', key });
  if (btn) btn.disabled = false;
  if (r.ok) { if (input) input.value = ''; toast('Key saved in the secure store ✓', 'success'); refreshAdmin(); }
  else toast(r.error || 'The key could not be saved', 'error', 7000);
}

export async function assistantSaveSettings() {
  if (!_filled) { toast('Settings have not loaded, so nothing was saved. Check your signal and open Settings again.', 'error'); return; }
  const num = (id, min, max, def) => { const v = parseFloat($(id)?.value); return Number.isFinite(v) ? String(Math.min(Math.max(v, min), max)) : String(def); };
  const models = { router: $('asst-m-router').value.trim(), writer: $('asst-m-writer').value.trim(), backup: $('asst-m-backup').value.trim() };
  for (const k of Object.keys(models)) if (!MODEL_RE.test(models[k])) { toast('Check the ' + k + ' model name. It should look like gemini-3.5-flash-lite', 'warn', 6000); return; }
  const btn = $('asst-save-btn'); if (btn) btn.disabled = true;
  const pairs = [
    ['assistant_paid_confirmed', $('asst-paid').checked ? 'yes' : 'no'],
    ['assistant_enabled', $('asst-on').checked ? 'on' : 'off'],
    ['assistant_daily_limit', String(Math.round(Number(num('asst-limit-ask', 1, 500, 40))))],
    ['assistant_web_daily_limit', String(Math.round(Number(num('asst-limit-web', 0, 200, 10))))],
    ['assistant_monthly_cap_usd', num('asst-cap', 0, 10000, 25)],
    ['assistant_model_router', models.router],
    ['assistant_model_writer', models.writer],
    ['assistant_model_backup', models.backup]
  ];
  try { for (const [k, v] of pairs) await upsertSetting(k, v); toast('Assistant settings saved ✓', 'success'); }
  catch (e) { toast('Could not save the assistant settings', 'error'); }
  if (btn) btn.disabled = false;
  await loadAssistantAdmin();
  _shape = ''; initAssistant();
}

export async function assistantProbe() {
  const el = $('asst-probe'); const btn = $('asst-probe-btn'); if (!el) return;
  if (btn) btn.disabled = true;
  el.innerHTML = '<span class="asst-muted">Asking each model for a one-word answer…</span>';
  const r = await callAssistant({ action: 'probe' });
  if (btn) btn.disabled = false;
  if (!r.ok) { el.innerHTML = `<span class="asst-bad">${esc(r.error || 'The check failed.')}</span>`; return; }
  el.innerHTML = '<ul class="asst-check">' + (r.results || []).map(m =>
    `<li class="${m.ok ? 'ok' : 'bad'}"><span aria-hidden="true">${m.ok ? '✓' : '✗'}</span> <strong>${esc(m.model)}</strong> ${m.ok ? 'answered in ' + (m.ms / 1000).toFixed(1) + ' seconds.' : 'did not answer (' + esc(String(m.error || m.status || 'no reply')).slice(0, 160) + ').'}</li>`).join('')
    + '</ul><p class="asst-fine">A model that is slow or refuses is skipped for 2 minutes and the backup model is used. If one keeps failing, pick another model name above.</p>';
}

export function assistantStopTests() { _testStop = true; }
export async function assistantRunTests(mode) {
  const el = $('asst-tests'); if (!el) return;
  const live = mode === 'live';
  if (live) {
    const ok = await confirm2('Test with your real certificates?', 'The 50 test questions will be asked about your real certificates. The details needed to answer them are sent to Google. Nothing is changed. Continue?');
    if (!ok) return;
  }
  _testStop = false;
  const setBtns = b => ['asst-test-fix', 'asst-test-live'].forEach(id => { const e = $(id); if (e) e.disabled = b; });
  setBtns(true);
  const results = []; let total = 50, stopped = '';
  for (let b = 0; b < 20; b++) {
    if (_testStop) { stopped = 'Stopped.'; break; }
    el.innerHTML = `<span class="asst-muted">Asking the test questions… ${results.length} of ${total} done. </span><button type="button" class="dash2-link" onclick="assistantStopTests()">Stop</button>`;
    const r = await callAssistant({ action: 'selftest', mode: live ? 'live' : 'fixture', batch: b });
    if (!r.ok) { stopped = r.error || 'The tests could not run.'; break; }
    total = r.total || total;
    results.push(...(r.results || []));
    const quota = (r.results || []).filter(x => x.outcome === 'error' && /usage limit/i.test(x.text || '')).length;
    if (quota >= 3) { stopped = "Google's usage limit for this key was reached, so the rest did not run. Check the plan in Google AI Studio."; break; }
    if (results.length >= total) break;
  }
  setBtns(false);
  const pass = results.filter(x => x.pass).length, fails = results.filter(x => !x.pass);
  const groupLine = ['certificates', 'rules', 'tricks'].map(g => { const a = results.filter(x => x.group === g); return a.length ? `${g}: ${a.filter(x => x.pass).length} of ${a.length}` : ''; }).filter(Boolean).join(' · ');
  el.innerHTML = `<p class="${fails.length || stopped ? 'asst-bad' : 'asst-ok'}"><strong>${pass} of ${results.length} passed</strong>${results.length < total ? ' (' + (total - results.length) + ' did not run)' : ''}. ${esc(groupLine)}</p>`
    + (stopped ? `<p class="asst-fine">${esc(stopped)}</p>` : '')
    + (fails.length ? '<ul class="asst-check">' + fails.map(f => `<li class="bad"><span aria-hidden="true">✗</span> <strong>${esc(f.id)}</strong> ${esc(f.q || '')}<br><span class="asst-fine">${esc((f.fails || []).join('; ')).slice(0, 300)}</span></li>`).join('') + '</ul>' : '');
}

Object.assign(window, {
  initAssistant, assistantAsk, assistantKey, assistantChip, assistantWeb, assistantToggleRows, assistantMore, assistantFeedback, assistantOpenSettings,
  loadAssistantAdmin, assistantPaidNote, assistantSaveKey, assistantSaveSettings, assistantProbe, assistantRunTests, assistantStopTests
});
