// ============================================================
//  date-step.js — the Dates step: certificate date and next due.
//
//  One look for PAT, Gas, EL and Fire: two big date cards, quick intervals, and a calendar sheet (Cally,
//  kept in vendor/ so it works with no signal). The rules are in date-rules.js.
// ============================================================
import '../vendor/cally/cally.js';
import { refreshBankHolidays, bankHoliday } from './bank-holidays.js';
import { MONTHS, WEEKDAYS, esc, short, relative, monthsLabel, isoToDate, dateToIso, todayIso, validIso, dueIso, addDays, addMonths, Model } from './date-rules.js';
export { isoToDate, dateToIso, todayIso, validIso, ukToIso, isoToUk, dueIso, monthsLabel } from './date-rules.js';

const ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="17" rx="3"></rect><path d="M8 2.5v4M16 2.5v4M3 10h18"></path></svg>';

// ── The two cards ────────────────────────────────────────────
function card(label, iso, act, extra) {
  const d = iso ? isoToDate(iso) : null;
  const big = d
    ? '<span class="dt-day">' + d.getDate() + '</span><span class="dt-my">' + MONTHS[d.getMonth()].slice(0, 3) + ' ' + d.getFullYear() + '</span>'
    : '<span class="dt-my dt-none">No date</span>';
  const sub = d ? WEEKDAYS[d.getDay()] + ' · ' + relative(d) : 'Nothing will be shown on the certificate';
  const name = d ? WEEKDAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() : 'not set';
  return '<button type="button" class="dt-cardbtn" data-act="' + act + '" aria-label="' + esc(label.toLowerCase()) + ': ' + esc(name) + '. Change">'
    + '<span class="dt-cardmain"><span class="dt-label">' + esc(label) + '</span><span class="dt-big">' + big + '</span><span class="dt-sub">' + esc(sub) + '</span></span>'
    + '<span class="dt-ico' + (extra || '') + '">' + ICON + '</span></button>';
}

function stepHtml(m) {
  const chips = m.intervals.map(x => ({ act: 'm:' + x, label: monthsLabel(x), on: m.mode === 'interval' && m.months === x }));
  if (m.kind === 'gas') chips.push({ act: 'keep', label: 'Keep last deadline', on: m.mode === 'deadline' });
  if (m.optionalNext) chips.push({ act: 'none', label: 'No date', on: m.mode === 'none' });
  chips.push({ act: 'next', label: 'Pick a date', on: m.mode === 'custom' });
  const pill = m.mode === 'interval' ? monthsLabel(m.months) : m.mode === 'custom' ? 'your date' : m.mode === 'deadline' ? 'last year\'s deadline' : '';
  const notes = m.notes();
  return '<div class="dt-step">'
    + '<div class="dt-card">' + card(m.labels.date, m.date, 'date') + '</div>'
    + (pill ? '<div class="dt-gap"><span class="dt-line"></span><span class="dt-pill">' + esc(pill) + '</span><span class="dt-line"></span></div>' : '<div class="dt-gap"><span class="dt-line"></span></div>')
    + '<div class="dt-card">' + card(m.labels.next, m.next, 'next', ' dt-ico2')
    + '<div class="dt-chips">' + chips.map(c => '<button type="button" class="dt-chip' + (c.on ? ' on' : '') + '" data-act="' + c.act + '" aria-pressed="' + c.on + '">' + esc(c.label) + '</button>').join('') + '</div></div>'
    + '<div class="dt-note-wrap" role="status" aria-live="polite">'
    + notes.map((n, i) => '<div class="dt-note ' + n.tone + '"><span>' + esc(n.text) + '</span>' + (n.fix ? '<button type="button" class="dt-fix" data-act="fix:' + i + '">' + esc(n.fix.label) + '</button>' : '') + '</div>').join('')
    + '</div></div>';
}

// Mounts the cards into host. o: { kind, intervals, months, date, next, optionalNext, onChange({date, next, months, mode}) }
// Returns { reload(date, next), destroy() }
export function mountDateStep(host, o) {
  refreshBankHolidays();
  const model = new Model(o);
  const draw = () => {
    const was = host.contains(document.activeElement) ? document.activeElement.getAttribute('data-act') : null;
    host.innerHTML = stepHtml(model);
    if (was) host.querySelector('[data-act="' + was + '"]')?.focus();
  };
  model.redraw = draw;
  host.addEventListener('click', onClick);
  function onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || !host.contains(b)) return;
    const act = b.getAttribute('data-act');
    if (act === 'date' || act === 'next' || act === 'keep') openSheet(model, act === 'keep' ? 'deadline' : act, act);
    else if (act === 'none') model.setNone();
    else if (act.startsWith('fix:')) model.notes()[+act.slice(4)]?.fix?.apply();
    else if (act.startsWith('m:')) model.setMonths(+act.slice(2));
  }
  draw();
  // A value that was missing or not valid has been filled in: tell the certificate
  if (model.onChange && (model.date !== o.date || model.next !== (o.next || ''))) model.onChange(model.snapshot());
  return {
    reload(date, next) { model.load(date, next); draw(); },
    destroy() { host.removeEventListener('click', onClick); host.innerHTML = ''; },
  };
}

// The sheet on its own, for a date field that stays as it is (the Gas paper form)
// o: { kind, which: 'date' | 'next', date, next, onChange(...) }
export function openDateSheet(o) {
  refreshBankHolidays();
  const model = new Model({ kind: o.kind, intervals: o.intervals || [12], date: o.date, next: o.next, onChange: o.onChange });
  // A box that was empty or not a date is given the date the sheet starts on
  if (model.onChange && (model.date !== o.date || model.next !== (o.next || ''))) model.onChange(model.snapshot());
  openSheet(model, o.which, null, o.opener);
}

// ── The calendar sheet ───────────────────────────────────────
function limits(m, which) {
  const d = isoToDate(m.date);
  if (which === 'date') return { title: m.labels.dateTitle, hint: m.labels.dateHint, value: m.date, focus: m.date, min: '', max: '', quick: true };
  if (which === 'next') {
    return {
      title: m.labels.nextTitle, hint: m.kind === 'gas' ? 'No more than 12 months after the inspection.' : 'Any day after the ' + m.labels.dateTitle.toLowerCase() + '.',
      value: m.next, focus: m.next || dueIso(m.date, m.months), min: dateToIso(addDays(d, 1)), max: m.kind === 'gas' ? m.limit12() : '', quick: false,
    };
  }
  return {
    title: 'Last year\'s deadline', hint: 'The next-due date on last year\'s certificate. Only within 2 months after this check.',
    value: m.deadline || '', focus: m.deadline || dateToIso(addMonths(d, 1)), min: m.date, max: dateToIso(addMonths(d, 2)), quick: false,
  };
}

function openSheet(model, which, focusAct, opener) {
  if (document.querySelector('.dt-layer')) return;   // one sheet at a time (a double tap)
  const lim = limits(model, which);
  const layer = document.createElement('div');
  layer.className = 'dt-layer';
  const attrs = (lim.value ? ' value="' + lim.value + '"' : '') + ' focused-date="' + lim.focus + '"' + (lim.min ? ' min="' + lim.min + '"' : '') + (lim.max ? ' max="' + lim.max + '"' : '');
  const focus = isoToDate(lim.focus);
  layer.innerHTML = '<div class="dt-back" data-x="close"></div>'
    + '<div class="dt-sheet" role="dialog" aria-modal="true" aria-labelledby="dt-title">'
    + '<span class="dt-grab" aria-hidden="true"></span>'
    + '<h2 class="dt-title" id="dt-title">' + esc(lim.title) + '</h2><p class="dt-hint">' + esc(lim.hint) + '</p>'
    + (lim.quick ? '<div class="dt-quick"><button type="button" class="dt-chip" data-quick="0">Today</button><button type="button" class="dt-chip" data-quick="-1">Yesterday</button></div>' : '')
    + '<div class="dt-cal"><calendar-date' + attrs + ' first-day-of-week="1" locale="en-GB" format-weekday="short" show-outside-days>'
    + '<span slot="previous"><span class="dt-vh">Previous month</span><span aria-hidden="true">&#8249;</span></span>'
    + '<button slot="heading" type="button" class="dt-monthbtn" aria-expanded="false"></button>'
    + '<span slot="next"><span class="dt-vh">Next month</span><span aria-hidden="true">&#8250;</span></span>'
    + '<calendar-month></calendar-month></calendar-date></div>'
    + '<div class="dt-mp" hidden><div class="dt-mphead"><button type="button" class="dt-round" data-y="-1" aria-label="Earlier year">&#8249;</button><button type="button" class="dt-monthbtn" data-x="days" aria-expanded="true"></button><button type="button" class="dt-round" data-y="1" aria-label="Later year">&#8250;</button></div><div class="dt-mpgrid"></div></div>'
    + '<div class="dt-foot"><span class="dt-chosen" aria-live="polite"></span><button type="button" class="dt-done" data-x="close">Done</button></div></div>';
  document.body.appendChild(layer);
  const app = document.getElementById('app');
  app?.setAttribute('inert', '');

  const cal = layer.querySelector('calendar-date');
  const monthBtns = layer.querySelectorAll('.dt-monthbtn');
  const mp = layer.querySelector('.dt-mp'), calBox = layer.querySelector('.dt-cal');
  const chosen = layer.querySelector('.dt-chosen');
  let mpYear = focus.getFullYear(), shown = focus;

  // Bank holidays get a dot, in the calendar's own markup. A date here is midnight UTC.
  cal.getDayParts = d => bankHoliday(d.toISOString().slice(0, 10)) ? 'bh' : '';

  const label = d => MONTHS[d.getMonth()] + ' ' + d.getFullYear();
  const current = () => which === 'date' ? model.date : which === 'next' ? model.next : model.deadline;
  const showChosen = () => {
    const iso = current();
    chosen.textContent = validIso(iso) ? short(isoToDate(iso)) + ' ' + isoToDate(iso).getFullYear() : 'Choose a day';
  };
  const setLabel = d => { shown = d; monthBtns[0].textContent = label(d); };
  setLabel(focus); showChosen();

  cal.addEventListener('pagechange', e => { const s = e.detail && e.detail.start; if (s) setLabel(new Date(s.getUTCFullYear(), s.getUTCMonth(), 1, 12)); });
  cal.addEventListener('change', e => {
    const iso = e.target.value;
    if (!validIso(iso)) return;
    if (which === 'date') model.setDate(iso); else if (which === 'next') model.setNext(iso); else model.setDeadline(iso);
    showChosen();
  });

  function drawMonths() {
    mp.querySelector('.dt-monthbtn').textContent = String(mpYear);
    mp.querySelector('.dt-mpgrid').innerHTML = MONTHS.map((n, i) => {
      const first = dateToIso(new Date(mpYear, i, 1, 12)), last = dateToIso(new Date(mpYear, i + 1, 0, 12));
      const off = (lim.min && last < lim.min) || (lim.max && first > lim.max);
      const on = mpYear === shown.getFullYear() && i === shown.getMonth();
      return '<button type="button" class="dt-chip' + (on ? ' on' : '') + '" data-m="' + i + '"' + (off ? ' disabled' : '') + '>' + n.slice(0, 3) + '</button>';
    }).join('');
  }
  const showMonths = on => {
    if (on) mp.style.minHeight = calBox.offsetHeight + 'px';   // the sheet keeps its height while the months show
    mp.hidden = !on; calBox.hidden = on;
    monthBtns[0].setAttribute('aria-expanded', String(on));
    if (on) { mpYear = shown.getFullYear(); drawMonths(); mp.querySelector('.dt-chip:not([disabled])')?.focus(); } else cal.focus?.();
  };
  monthBtns[0].addEventListener('click', () => showMonths(true));

  function close() {
    document.removeEventListener('keydown', onKey, true);
    layer.remove();
    app?.removeAttribute('inert');
    const back = focusAct ? document.querySelector('.dt-step [data-act="' + focusAct + '"]') : opener;
    back?.focus?.();
  }
  function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); mp.hidden ? close() : showMonths(false); } }
  document.addEventListener('keydown', onKey, true);

  layer.addEventListener('click', e => {
    const t = e.target.closest('[data-x],[data-quick],[data-y],[data-m]');
    if (!t) return;
    if (t.dataset.x === 'close') close();
    else if (t.dataset.x === 'days') showMonths(false);
    else if (t.dataset.quick != null) {
      const iso = dateToIso(addDays(isoToDate(todayIso()), +t.dataset.quick));
      cal.value = iso; cal.focusedDate = iso; model.setDate(iso); showChosen();
    } else if (t.dataset.y) { mpYear += +t.dataset.y; drawMonths(); }
    else if (t.dataset.m != null) {
      const first = new Date(mpYear, +t.dataset.m, 1, 12);
      cal.focusedDate = dateToIso(first); setLabel(first); showMonths(false);
    }
  });
  requestAnimationFrame(() => cal.focus?.());
}
