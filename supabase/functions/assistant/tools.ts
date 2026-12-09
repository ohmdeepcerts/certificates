// The only things the assistant is allowed to do: fixed, read-only lookups. It cannot write its own queries.

export const KIND_NAME: any = { pat: 'PAT', gas: 'Gas', el: 'Emergency lighting', fire: 'Fire alarm' };
export const kindName = (k: string) => KIND_NAME[k] || 'Certificate';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const fmtDate = (s: any) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? Number(m[3]) + ' ' + MONTHS_SHORT[Number(m[2]) - 1] + ' ' + m[1] : ''; };
export const oneLine = (v: any) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();

const KIND = { type: 'string', enum: ['pat', 'gas', 'el', 'fire'], description: 'Optional. pat = PAT testing, gas = gas safety CP12, el = emergency lighting or electrical, fire = fire alarm. Leave out for all kinds.' };
const DATE = (what: string) => ({ type: 'string', description: what + ', written YYYY-MM-DD' });

export const TOOL_DECLS: any[] = [
  { name: 'certificate_counts', description: 'How many certificates the company has: total, issued, drafts and unsatisfactory, for each kind.' },
  { name: 'certificates_due', description: 'Certificates whose next test or inspection falls due between two dates, both included. Use for "due in March", "coming up", "due next month", "due before the end of the year". Overdue ones are not included unless the range reaches back.', parameters: { type: 'object', properties: { from_date: DATE('First day'), to_date: DATE('Last day'), kind: KIND }, required: ['from_date', 'to_date'] } },
  { name: 'overdue_certificates', description: 'Certificates whose due date has already passed and that have not been renewed.', parameters: { type: 'object', properties: { kind: KIND } } },
  { name: 'certificates_issued', description: 'Certificates issued (completed) between two dates, both included. Use for "issued last month", "done this week", "how many did we issue".', parameters: { type: 'object', properties: { from_date: DATE('First day'), to_date: DATE('Last day'), kind: KIND }, required: ['from_date', 'to_date'] } },
  { name: 'draft_certificates', description: 'Certificates saved as drafts and not yet issued, optionally only those older than a number of days.', parameters: { type: 'object', properties: { kind: KIND, older_than_days: { type: 'integer', description: 'Only drafts started more than this many days ago. 0 for all drafts.' } } } },
  { name: 'find_certificates', description: 'Find certificates by words in the address or by part of the certificate number, with their status and next due date.', parameters: { type: 'object', properties: { text: { type: 'string', description: 'Address words or part of a reference, at least 3 characters.' }, kind: KIND }, required: ['text'] } },
  { name: 'numbers_to_check', description: 'Certificates that have no number, or share a full number with another certificate of the same kind.' },
  { name: 'search_rule_notes', description: 'Search the notes about regulations and standards that the company has checked. Use for any question about rules, standards, requirements, intervals or how a job must be done.', parameters: { type: 'object', properties: { query: { type: 'string', description: 'A few key words from the question.' } }, required: ['query'] } }
];

const isIso = (s: any) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T12:00:00Z'));

// Checks what the model asked for. Anything odd is refused rather than guessed.
export function normArgs(name: string, args: any): { ok: boolean; args?: any; error?: string } {
  const a = args && typeof args === 'object' ? args : {};
  const kind = ['pat', 'gas', 'el', 'fire'].includes(a.kind) ? a.kind : null;
  if (name === 'certificate_counts' || name === 'numbers_to_check') return { ok: true, args: {} };
  if (name === 'certificates_due' || name === 'certificates_issued') {
    if (!isIso(a.from_date) || !isIso(a.to_date)) return { ok: false, error: 'dates' };
    let from = a.from_date, to = a.to_date;
    if (to < from) { const t = from; from = to; to = t; }
    return { ok: true, args: { from, to, kind } };
  }
  if (name === 'overdue_certificates') return { ok: true, args: { kind } };
  if (name === 'draft_certificates') return { ok: true, args: { kind, older_than_days: Math.min(Math.max(parseInt(a.older_than_days) || 0, 0), 3650) } };
  if (name === 'find_certificates') { const t = oneLine(a.text).slice(0, 80); return t.length >= 3 ? { ok: true, args: { text: t, kind } } : { ok: false, error: 'text' }; }
  if (name === 'search_rule_notes') { const q = oneLine(a.query).slice(0, 160); return q.length >= 3 ? { ok: true, args: { query: q } } : { ok: false, error: 'query' }; }
  return { ok: false, error: 'unknown' };
}

async function rpc(db: any, fn: string, args: any) {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(fn + ': ' + error.message);
  return data;
}

// Runs one lookup as the signed-in person, so the same access rules apply as everywhere else in the app.
export async function runLive(db: any, name: string, a: any) {
  switch (name) {
    case 'certificate_counts': return rpc(db, 'assistant_counts', {});
    case 'certificates_due': return rpc(db, 'assistant_due', { p_from: a.from, p_to: a.to, p_kind: a.kind, p_limit: 15 });
    case 'overdue_certificates': return rpc(db, 'assistant_overdue', { p_kind: a.kind, p_limit: 15 });
    case 'certificates_issued': return rpc(db, 'assistant_issued', { p_from: a.from, p_to: a.to, p_kind: a.kind, p_limit: 10 });
    case 'draft_certificates': return rpc(db, 'assistant_drafts', { p_kind: a.kind, p_older_than_days: a.older_than_days, p_limit: 15 });
    case 'find_certificates': return rpc(db, 'assistant_find', { p_text: a.text, p_kind: a.kind, p_limit: 8 });
    case 'numbers_to_check': return rpc(db, 'assistant_numbers', {});
    case 'search_rule_notes': return rpc(db, 'assistant_rule_notes', { p_query: a.query, p_limit: 3 });
  }
  throw new Error('Unknown lookup ' + name);
}

// ---- The answer card the dashboard shows (rows and sources come from the lookup, never from the model) ----

export function certCard(results: any[]) {
  const main = results.find(r => Array.isArray(r.res && r.res.shown)) || results[0];
  const res = (main && main.res) || {};
  const shown = Array.isArray(res.shown) ? res.shown : [];
  // The card carries every row the lookup returned (at most 15). The page shows the first 5 and lets the person open the rest.
  const when = (r: any) => r.due ? (r.overdue ? 'Was due ' : 'Due ') + fmtDate(r.due) : r.next_due ? 'Due ' + fmtDate(r.next_due) : r.issued ? 'Issued ' + fmtDate(r.issued) : r.started ? 'Started ' + fmtDate(r.started) : r.date ? 'Dated ' + fmtDate(r.date) : '';
  const rows = shown.slice(0, 15).map((r: any) => ({ when: when(r), type: kindName(r.kind), where: oneLine(r.address || r.ref || ''), status: r.status && r.status !== 'issued' ? String(r.status) : '' }));
  const total = res.total != null ? Number(res.total) : res.all ? Number(res.all.total) : 0;
  let more: any = null;
  if (main && (main.name === 'certificates_due' || main.name === 'overdue_certificates') && total > 0) more = { label: 'Open Renewals & Expiry', action: 'renewals' };
  if (main && main.name === 'draft_certificates' && total > 0) more = { label: 'Open the drafts', action: 'drafts' };
  if (main && main.name === 'numbers_to_check' && total > 0) more = { label: 'Review them', action: 'numbers' };
  const sources = ['Your certificates, read just now.' + (main && main.name !== 'certificate_counts' ? ' ' + total + (total === 1 ? ' result.' : ' results.') : '')];
  const foot = total > rows.length ? 'Showing the first ' + rows.length + ' of ' + total + '.' : '';
  return { tag: 'Your certificates', tone: 'blue', rows, more, sources, foot, buttons: [] };
}

export function noteCard(res: any) {
  const n = res.shown[0];
  const rest = res.shown.slice(1);
  const when = n.reviewed_at ? ' on ' + fmtDate(n.reviewed_at) : '';
  return {
    tag: 'Checked note', tone: 'green', text: n.body, rows: [], more: null,
    sources: ['Note ' + n.code + ': ' + n.source + (n.edition ? ', ' + n.edition : '')].concat(rest.map((r: any) => 'Also see note ' + r.code + ': ' + r.title)),
    foot: 'Reviewed' + (n.reviewed_by ? ' by ' + n.reviewed_by : '') + when + '. This is guidance from your checked notes, not legal advice.', buttons: []
  };
}

export const noNoteCard = () => ({
  tag: 'No checked note', tone: 'yellow', text: "I have no checked note on that, so I won't answer from memory. I can search official sources for you.", rows: [], more: null, sources: [],
  foot: 'Only your question goes to Google. Nothing from your certificates does. Please do not type names or addresses.', buttons: [{ id: 'web', label: 'Search official sources' }]
});
export const notCoveredCard = () => ({
  tag: 'Not covered', tone: 'yellow', text: "I can't answer that. I can answer questions about your own certificates, and about rules from your checked notes.", rows: [], more: null, sources: [],
  foot: 'I will not guess. For anything else, check the standard or ask the NICEIC technical helpline.', buttons: []
});
export const blockedCard = (why: string) => ({
  tag: 'Not shown', tone: 'yellow', text: why, rows: [], more: null, sources: [], foot: 'Nothing was changed.', buttons: []
});

// ---- Every number and date in an answer must be in the facts (or in the question, or be today) ----

const MONTH_WORDS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const monthIndex = (w: string) => { const s = w.toLowerCase().replace('.', ''); const i = MONTH_WORDS.findIndex(m => m === s || m.slice(0, 3) === s.slice(0, 3)); return i + 1; };
const MON_RE = '(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)';

export function collectFacts(obj: any, extraText: string, today: string) {
  const nums = new Set<string>(); const dates = new Set<string>();
  // A full date counts as a date (and its year as a number). Its month and day are not loose numbers,
  // so "3 certificates" cannot slip through just because one date falls in March.
  const addText = (v: string) => {
    for (const m of v.matchAll(/\d{4}-\d{2}-\d{2}/g)) { dates.add(m[0]); nums.add(String(Number(m[0].slice(0, 4)))); }
    for (const m of v.replace(/\d{4}-\d{2}-\d{2}/g, ' ').matchAll(/\d+/g)) nums.add(String(Number(m[0])));
  };
  const walk = (v: any) => {
    if (v == null) return;
    if (typeof v === 'number') nums.add(String(v));
    else if (typeof v === 'string') addText(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(obj); addText(String(extraText || '')); addText(today);
  return { nums, dates };
}

export function checkFigures(text: string, facts: any, question: string, today: string) {
  const f = collectFacts(facts, question, today);
  const bad: string[] = [];
  let rest = String(text || '');
  const dayMonthHas = (d: number, m: number) => Array.from(f.dates).some(x => Number(x.slice(8, 10)) === d && Number(x.slice(5, 7)) === m);
  const dateOk = (y: number, m: number, d: number) => f.dates.has(y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0'));
  rest = rest.replace(new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+' + MON_RE + '\\.?,?\\s+(\\d{4})\\b', 'gi'), (all, d, mon, y) => { if (!dateOk(Number(y), monthIndex(mon), Number(d))) bad.push(all); return ' '; });
  rest = rest.replace(new RegExp('\\b' + MON_RE + '\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b', 'gi'), (all, mon, d, y) => { if (!dateOk(Number(y), monthIndex(mon), Number(d))) bad.push(all); return ' '; });
  rest = rest.replace(new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+' + MON_RE + '\\b', 'gi'), (all, d, mon) => { if (!dayMonthHas(Number(d), monthIndex(mon))) bad.push(all); return ' '; });
  rest = rest.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (all, y, m, d) => { if (!dateOk(Number(y), Number(m), Number(d))) bad.push(all); return ' '; });
  rest = rest.replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, (all, d, m, y) => { if (!dateOk(Number(y), Number(m), Number(d))) bad.push(all); return ' '; });
  for (const m of rest.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const tok = String(Number(m[0].replace(/,/g, '')));
    if (!f.nums.has(tok)) bad.push(m[0]);
  }
  return { ok: bad.length === 0, bad: Array.from(new Set(bad)) };
}
