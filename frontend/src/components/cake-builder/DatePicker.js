import React, { useMemo, useState } from 'react';
import Icon from '../Icon';
import styles from './DatePicker.module.css';

const pad = (n) => String(n).padStart(2, '0');
const ymd = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;

// Month calendar for the pickup/delivery date. Days before `min`, after
// `max` and the shop's fully booked days cannot be chosen; booked days are
// marked so the customer sees why.
export default function DatePicker({ value, onChange, min, max, busy = [], lang = 'ru', labels }) {
  const busySet = useMemo(() => new Set(busy), [busy]);
  const start = value || min;
  const [view, setView] = useState({ y: Number(start.slice(0, 4)), m: Number(start.slice(5, 7)) - 1 });

  const locale = lang === 'tk' ? 'tk' : lang;
  const fmt = (opts, date) => { try { return date.toLocaleDateString(locale, opts); } catch { return date.toLocaleDateString('ru', opts); } };
  const title = fmt({ month: 'long', year: 'numeric', timeZone: 'UTC' }, new Date(Date.UTC(view.y, view.m, 15)));
  // Monday first. 2024-01-01 was a Monday.
  const weekdays = Array.from({ length: 7 }, (_, i) => fmt({ weekday: 'short', timeZone: 'UTC' }, new Date(Date.UTC(2024, 0, 1 + i))));

  const first = new Date(Date.UTC(view.y, view.m, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const daysIn = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: daysIn }, (_, i) => i + 1)];

  const monthKey = (y, m) => y * 12 + m;
  const minKey = monthKey(Number(min.slice(0, 4)), Number(min.slice(5, 7)) - 1);
  const maxKey = monthKey(Number(max.slice(0, 4)), Number(max.slice(5, 7)) - 1);
  const cur = monthKey(view.y, view.m);
  const go = (delta) => {
    const k = cur + delta;
    setView({ y: Math.floor(k / 12), m: k % 12 });
  };

  return (
    <div className={styles.picker}>
      <div className={styles.head}>
        <button type="button" className={styles.nav} onClick={() => go(-1)} disabled={cur <= minKey} aria-label={labels.prevMonth}>
          <Icon name="arrowLeft" size={16} />
        </button>
        <div className={styles.title} aria-live="polite">{title}</div>
        <button type="button" className={styles.nav} onClick={() => go(1)} disabled={cur >= maxKey} aria-label={labels.nextMonth}>
          <Icon name="arrowRight" size={16} />
        </button>
      </div>
      <div className={styles.grid} role="grid">
        {weekdays.map((w) => <div key={w} className={styles.weekday}>{w}</div>)}
        {cells.map((d, i) => {
          if (!d) return <div key={`e${i}`} />;
          const date = ymd(view.y, view.m, d);
          const isBusy = busySet.has(date);
          const disabled = date < min || date > max || isBusy;
          const selected = value === date;
          return (
            <button
              key={date}
              type="button"
              className={`${styles.day} ${selected ? styles.selected : ''} ${isBusy ? styles.busy : ''}`}
              disabled={disabled}
              aria-pressed={selected}
              aria-label={`${fmt({ day: 'numeric', month: 'long', timeZone: 'UTC' }, new Date(`${date}T12:00:00Z`))}${isBusy ? `, ${labels.busyDay}` : ''}`}
              onClick={() => onChange(date)}
            >
              <span>{d}</span>
              {isBusy && <small>{labels.busyDay}</small>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
