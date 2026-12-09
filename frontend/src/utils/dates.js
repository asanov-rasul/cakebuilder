// Date `days` after today as YYYY-MM-DD in the browser's own time zone.
// (toISOString() gives the UTC date, which in UTC+5 lets "today" through as
// "tomorrow" between midnight and 05:00.)
export function localDateAfter(days, now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
