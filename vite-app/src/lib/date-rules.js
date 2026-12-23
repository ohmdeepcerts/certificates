// ============================================================
//  date-rules.js — the rules behind the Dates step: certificate date and next due.
//
//  No screen in here, so it can be tested on its own. Dates are ISO strings (YYYY-MM-DD); EL, Fire and Gas
//  keep theirs as DD/MM/YYYY and convert with ukToIso and isoToUk.
// ============================================================
import { bankHoliday } from './bank-holidays.js';

// ── Dates ────────────────────────────────────────────────────
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function isoToDate(iso) { const p = String(iso || '').split('-'); return new Date(+p[0], +p[1] - 1, +p[2], 12); }
export function dateToIso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
export function todayIso() { return dateToIso(new Date()); }
export function validIso(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return false;
  const d = isoToDate(iso);
  return dateToIso(d) === iso && d.getFullYear() >= 2000 && d.getFullYear() <= 2100;
}
// DD/MM/YYYY, as EL, Fire and Gas keep it
export function ukToIso(uk) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(uk || '').trim());
  if (!m) return '';
  const iso = m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
  return validIso(iso) ? iso : '';
}
export function isoToUk(iso) { return validIso(iso) ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : ''; }

export function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12); }
// A day past the end of a month rolls into the next, as the certificates have always worked it out
export function addMonths(d, n) { return new Date(d.getFullYear(), d.getMonth() + n, d.getDate(), 12); }
// The usual next-due date: the same day, that many months on, less a day. When that day is not in the month
// (31 August plus 6 months), it is the last day of that month, never a day or two into the next.
export function dueIso(dateIso, months) {
  const d = isoToDate(dateIso);
  const first = new Date(d.getFullYear(), d.getMonth() + months, 1, 12);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0, 12).getDate();
  return dateToIso(new Date(first.getFullYear(), first.getMonth(), d.getDate() > last ? last : d.getDate() - 1, 12));
}

const isOff = d => d.getDay() === 0 || d.getDay() === 6 || !!bankHoliday(dateToIso(d));
export const short = d => WEEKDAYS[d.getDay()].slice(0, 3) + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0, 3);
export const gap = (a, b) => Math.round((a - b) / 864e5);
export function relative(d) {
  const n = gap(d, isoToDate(todayIso()));
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  return n > 0 ? 'in ' + n + ' days' : -n + ' days ago';
}
export function monthsLabel(m) { return m === 12 ? '12 months' : m === 24 ? '2 years' : m === 36 ? '3 years' : m + ' months'; }
export const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ── What a certificate asks of its dates ─────────────────────
export const LABELS = {
  gas: { date: 'INSPECTION DATE', next: 'NEXT CHECK DUE', dateTitle: 'Inspection date', nextTitle: 'Next check due', dateHint: 'The day the inspection was carried out.' },
  pat: { date: 'TEST DATE', next: 'NEXT TEST DUE', dateTitle: 'Test date', nextTitle: 'Next test due', dateHint: 'The day the appliances were tested.' },
  el: { date: 'TEST DATE', next: 'NEXT TEST DUE', dateTitle: 'Test date', nextTitle: 'Next test due', dateHint: 'The day the system was tested.' },
  fire: { date: 'TEST / VISIT DATE', next: 'NEXT INSPECTION DUE', dateTitle: 'Test / visit date', nextTitle: 'Next inspection due', dateHint: 'The day of the test or visit.' },
  aov: { date: 'VISIT DATE', next: 'NEXT SERVICE DUE', dateTitle: 'Visit date', nextTitle: 'Next service due', dateHint: 'The day of the commissioning, test or service visit.' },
};

// ── The rules ────────────────────────────────────────────────
// mode: 'interval' (date + months), 'custom' (a day picked), 'deadline' (Gas: last year's deadline kept) or 'none'
export class Model {
  constructor(o) {
    this.kind = o.kind;
    this.labels = Object.assign({}, LABELS[o.kind], o.labels || {});   // a screen may reword its own labels
    this.intervals = o.intervals;
    this.optionalNext = !!o.optionalNext;
    this.onChange = o.onChange || null;
    this.months = o.months || o.intervals[0];
    this.load(o.date, o.next);
  }
  // Take values that were saved before, working out which way the next date was chosen
  load(date, next) {
    this.date = validIso(date) ? date : todayIso();
    this.deadline = null;
    // A next-due date that is missing, not a date, or not after the inspection date is worked out afresh
    if (!validIso(next) || next <= this.date) {
      if (this.optionalNext && !next) { this.mode = 'none'; this.next = ''; }
      else { this.mode = 'interval'; this.next = dueIso(this.date, this.months); }
      return;
    }
    this.next = next;
    const match = this.intervals.find(m => dueIso(this.date, m) === next);
    if (match) { this.mode = 'interval'; this.months = match; return; }
    if (this.kind === 'gas' && next > this.limit12()) {
      const kept = dateToIso(addMonths(isoToDate(next), -12));
      if (this.deadlineOk(kept)) { this.mode = 'deadline'; this.deadline = kept; return; }
    }
    this.mode = 'custom';
  }
  limit12() { return dateToIso(addMonths(isoToDate(this.date), 12)); }
  nextOk(n) { return n > this.date && (this.kind !== 'gas' || n <= this.limit12()); }
  // Gas: a check up to two months early keeps last year's deadline
  deadlineOk(d) { return d >= this.date && d <= dateToIso(addMonths(isoToDate(this.date), 2)); }

  setDate(iso) {
    this.date = iso;
    if (this.mode === 'interval') this.next = dueIso(iso, this.months);
    else if (this.mode === 'custom' && !this.nextOk(this.next)) { this.mode = 'interval'; this.next = dueIso(iso, this.months); }
    else if (this.mode === 'deadline' && !this.deadlineOk(this.deadline)) { this.mode = 'interval'; this.deadline = null; this.next = dueIso(iso, this.months); }
    this.changed();
  }
  setMonths(m) { this.mode = 'interval'; this.months = m; this.deadline = null; this.next = dueIso(this.date, m); this.changed(); }
  setNext(iso) { this.mode = 'custom'; this.deadline = null; this.next = iso; this.changed(); }
  setDeadline(iso) { this.mode = 'deadline'; this.deadline = iso; this.next = dateToIso(addMonths(isoToDate(iso), 12)); this.changed(); }
  setNone() { this.mode = 'none'; this.deadline = null; this.next = ''; this.changed(); }
  changed() { if (this.onChange) this.onChange(this.snapshot()); if (this.redraw) this.redraw(); }
  snapshot() { return { date: this.date, next: this.next, months: this.months, mode: this.mode }; }

  // What is worth saying under the cards: a warning first (if there is one), then the Gas deadline note
  notes() {
    const out = [];
    const d = isoToDate(this.date);
    if (d > isoToDate(todayIso())) out.push({ tone: 'warn', text: 'The ' + this.labels.dateTitle.toLowerCase() + ' is in the future.' });
    else if (this.next) {
      const n = isoToDate(this.next), holiday = bankHoliday(this.next);
      if (holiday || n.getDay() === 0 || n.getDay() === 6) {
        let back = n;
        do { back = addDays(back, -1); } while (isOff(back));
        out.push({
          tone: 'warn',
          text: holiday ? 'Next due falls on a bank holiday: ' + holiday + '.' : 'Next due falls on a ' + WEEKDAYS[n.getDay()] + '.',
          fix: back > d ? { label: 'Use ' + short(back), apply: () => this.useEarlier(back) } : null,
        });
      } else if (this.kind === 'gas' && this.mode !== 'deadline' && this.next > this.limit12()) {
        out.push({ tone: 'warn', text: 'That is more than 12 months after the inspection.' });
      }
    }
    if (this.mode === 'deadline') out.push({ tone: 'ok', text: 'Keeping last year\'s deadline. This check is ' + gap(isoToDate(this.deadline), d) + ' days early.' });
    return out;
  }
  // The earlier working day offered under a weekend or bank holiday. Gas stays on "keep last deadline" if that still fits.
  useEarlier(back) {
    if (this.mode === 'deadline') {
      const kept = dateToIso(addMonths(back, -12));
      if (this.deadlineOk(kept)) { this.setDeadline(kept); return; }
    }
    this.setNext(dateToIso(back));
  }
}
