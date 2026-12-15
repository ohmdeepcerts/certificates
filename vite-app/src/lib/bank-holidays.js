// ============================================================
//  bank-holidays.js — England and Wales bank holidays, for the Dates step
//
//  The list below is GOV.UK's own (https://www.gov.uk/bank-holidays.json, free, no key), saved with the app so
//  it works with no signal. When there is a signal it is refreshed at most once a week and kept on the device,
//  so later years appear without a new release. Nothing about the person or the certificate is sent.
// ============================================================
const SAVED = {
  "2021-01-01": "New Year's Day",
  "2021-04-02": "Good Friday",
  "2021-04-05": "Easter Monday",
  "2021-05-03": "Early May bank holiday",
  "2021-05-31": "Spring bank holiday",
  "2021-08-30": "Summer bank holiday",
  "2021-12-27": "Christmas Day",
  "2021-12-28": "Boxing Day",
  "2022-01-03": "New Year's Day",
  "2022-04-15": "Good Friday",
  "2022-04-18": "Easter Monday",
  "2022-05-02": "Early May bank holiday",
  "2022-06-02": "Spring bank holiday",
  "2022-06-03": "Platinum Jubilee bank holiday",
  "2022-08-29": "Summer bank holiday",
  "2022-09-19": "Bank Holiday for the State Funeral of Queen Elizabeth II",
  "2022-12-26": "Boxing Day",
  "2022-12-27": "Christmas Day",
  "2023-01-02": "New Year's Day",
  "2023-04-07": "Good Friday",
  "2023-04-10": "Easter Monday",
  "2023-05-01": "Early May bank holiday",
  "2023-05-08": "Bank holiday for the coronation of King Charles III",
  "2023-05-29": "Spring bank holiday",
  "2023-08-28": "Summer bank holiday",
  "2023-12-25": "Christmas Day",
  "2023-12-26": "Boxing Day",
  "2024-01-01": "New Year's Day",
  "2024-03-29": "Good Friday",
  "2024-04-01": "Easter Monday",
  "2024-05-06": "Early May bank holiday",
  "2024-05-27": "Spring bank holiday",
  "2024-08-26": "Summer bank holiday",
  "2024-12-25": "Christmas Day",
  "2024-12-26": "Boxing Day",
  "2025-01-01": "New Year's Day",
  "2025-04-18": "Good Friday",
  "2025-04-21": "Easter Monday",
  "2025-05-05": "Early May bank holiday",
  "2025-05-26": "Spring bank holiday",
  "2025-08-25": "Summer bank holiday",
  "2025-12-25": "Christmas Day",
  "2025-12-26": "Boxing Day",
  "2026-01-01": "New Year's Day",
  "2026-04-03": "Good Friday",
  "2026-04-06": "Easter Monday",
  "2026-05-04": "Early May bank holiday",
  "2026-05-25": "Spring bank holiday",
  "2026-08-31": "Summer bank holiday",
  "2026-12-25": "Christmas Day",
  "2026-12-28": "Boxing Day",
  "2027-01-01": "New Year's Day",
  "2027-03-26": "Good Friday",
  "2027-03-29": "Easter Monday",
  "2027-05-03": "Early May bank holiday",
  "2027-05-31": "Spring bank holiday",
  "2027-08-30": "Summer bank holiday",
  "2027-12-27": "Christmas Day",
  "2027-12-28": "Boxing Day",
  "2028-01-03": "New Year's Day",
  "2028-04-14": "Good Friday",
  "2028-04-17": "Easter Monday",
  "2028-05-01": "Early May bank holiday",
  "2028-05-29": "Spring bank holiday",
  "2028-08-28": "Summer bank holiday",
  "2028-12-25": "Christmas Day",
  "2028-12-26": "Boxing Day",
  "2029-01-01": "New Year's Day",
  "2029-03-30": "Good Friday",
  "2029-04-02": "Easter Monday",
  "2029-05-07": "Early May bank holiday",
  "2029-05-28": "Spring bank holiday",
  "2029-08-27": "Summer bank holiday",
  "2029-12-25": "Christmas Day",
  "2029-12-26": "Boxing Day",
};

const KEY = 'bank_holidays_v1';   // public data: not a _cache_ copy, so signing out leaves it
const WEEK = 7 * 864e5;
let _known = { ...SAVED };
try {
  const kept = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (kept && kept.events) _known = { ..._known, ...kept.events };
} catch {}

// The holiday's name on an ISO date (YYYY-MM-DD), or '' when it is not one
export function bankHoliday(iso) { return _known[iso] || ''; }

let _asked = false;
export async function refreshBankHolidays() {
  if (_asked || !navigator.onLine) return;
  _asked = true;
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (kept && Date.now() - kept.at < WEEK) return;
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 8000);
    // No cookies and no referrer go with the request: gov.uk is only asked for its public list
    const res = await fetch('https://www.gov.uk/bank-holidays.json', { signal: stop.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    clearTimeout(timer);
    if (!res.ok) return;
    const list = (await res.json())['england-and-wales']?.events;
    if (!Array.isArray(list)) return;
    const events = {};
    for (const e of list) if (/^\d{4}-\d{2}-\d{2}$/.test(e.date) && e.title) events[e.date] = String(e.title).replace(/\u2019/g, "'").slice(0, 60);
    if (Object.keys(events).length < 20) return;   // not the list we expect: keep what we have
    _known = { ..._known, ...events };
    localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), events }));
  } catch {}
}
