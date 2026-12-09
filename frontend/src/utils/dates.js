// Date `days` after today as YYYY-MM-DD in the browser's own time zone.
// (toISOString() gives the UTC date, which in UTC+5 lets "today" through as
// "tomorrow" between midnight and 05:00.)
export function localDateAfter(days, now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// YYYY-MM-DD plus n calendar days.
export function addDays(ymd, n) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// "12 December 2026, Saturday" style text for a YYYY-MM-DD date.
export function formatDay(ymd, lang, opts = { day: 'numeric', month: 'long', weekday: 'long' }) {
  if (!ymd) return '—';
  const d = new Date(`${String(ymd).slice(0, 10)}T12:00:00Z`);
  try { return d.toLocaleDateString(lang, { timeZone: 'UTC', ...opts }); } catch { return d.toLocaleDateString('ru', { timeZone: 'UTC', ...opts }); }
}
