import React, { useEffect, useState } from 'react';
import { orderAPI } from '../../utils/api';
import { useLang } from '../../i18n';
import { formatDay } from '../../utils/dates';
import styles from './DashAnalytics.module.css';

const PERIODS = [7, 30, 90];

// Horizontal bar, length relative to `max`; the value is written next to it.
function Bar({ label, value, max, sub }) {
  const pct = max > 0 ? Math.max(2, (value / max) * 100) : 0;
  return (
    <div className={styles.barRow}>
      <div className={styles.barLabel}><span>{label}</span>{sub && <small>{sub}</small>}</div>
      <div className={styles.barTrack}>
        <div className={styles.barFill} style={{ width: `${pct}%` }} />
      </div>
      <div className={styles.barValue}>{value}</div>
    </div>
  );
}

// One series per day as columns, with a hover readout. Two of these are
// shown side by side (visits, orders) instead of one chart with two scales.
function DayColumns({ title, days, field, lang }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(1, ...days.map((d) => d[field]));
  const shown = hover ?? days.length - 1;
  const total = days.reduce((s, d) => s + d[field], 0);
  return (
    <div className={styles.dayChart}>
      <div className={styles.dayHead}>
        <span className={styles.dayTitle}>{title}</span>
        <span className={styles.dayReadout}>
          {hover === null ? total : `${formatDay(days[shown].day, lang, { day: 'numeric', month: 'short' })}: ${days[shown][field]}`}
        </span>
      </div>
      <div className={styles.columns} onMouseLeave={() => setHover(null)}>
        {days.map((d, i) => (
          <div key={d.day} className={styles.colHit} onMouseEnter={() => setHover(i)}
            aria-label={`${formatDay(d.day, lang, { day: 'numeric', month: 'short' })}: ${d[field]}`}>
            <div className={`${styles.col} ${hover === i ? styles.colOn : ''}`} style={{ height: `${(d[field] / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className={styles.axis}>
        <span>{formatDay(days[0].day, lang, { day: 'numeric', month: 'short' })}</span>
        <span>{formatDay(days[days.length - 1].day, lang, { day: 'numeric', month: 'short' })}</span>
      </div>
    </div>
  );
}

export default function DashAnalytics() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const { t, lang } = useLang();
  const A = t.dashboard.analytics;

  useEffect(() => {
    let alive = true;
    setFailed(false);
    orderAPI.analytics(days).then((r) => alive && setData(r.data)).catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, [days]);

  const f = data?.funnel;
  const funnelMax = f ? Math.max(f.views, f.started, f.checkout, f.orders) : 0;
  // Capped at 100 %: orders from before visits were counted would otherwise show 300 %.
  const pct = (a, b) => (b > 0 ? `${Math.min(100, Math.round((a / b) * 100))}%` : '—');

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <div>
          <h1 className={styles.title}>{A.title}</h1>
          <p className={styles.sub}>{A.sub}</p>
        </div>
        <div className={styles.periods} role="group">
          {PERIODS.map((p) => (
            <button key={p} type="button" aria-pressed={days === p}
              className={`${styles.period} ${days === p ? styles.periodOn : ''}`} onClick={() => setDays(p)}>
              {A.period[p]}
            </button>
          ))}
        </div>
      </div>

      {failed && <p className={styles.muted}>Error</p>}
      {!data && !failed && <div className={styles.loading}><div className="spinner" /></div>}

      {data && (
        <>
          <div className={styles.tiles}>
            <div className={styles.tile}><div className={styles.tileNum}>{pct(f.orders, f.views)}</div><div className={styles.tileLabel}>{A.conversion}</div></div>
            <div className={styles.tile}><div className={styles.tileNum}>{data.average_order.toFixed(0)} <small>TMT</small></div><div className={styles.tileLabel}>{A.avgCheck}</div></div>
            <div className={styles.tile}><div className={styles.tileNum}>{data.revenue.toFixed(0)} <small>TMT</small></div><div className={styles.tileLabel}>{A.revenue} · {A.paidOrders}: {data.paid_orders}</div></div>
          </div>

          <section className={styles.card}>
            <h2 className={styles.cardTitle}>{A.funnel}</h2>
            <Bar label={A.views} value={f.views} max={funnelMax} />
            <Bar label={A.started} value={f.started} max={funnelMax} sub={pct(f.started, f.views)} />
            <Bar label={A.checkout} value={f.checkout} max={funnelMax} sub={pct(f.checkout, f.started)} />
            <Bar label={A.orders} value={f.orders} max={funnelMax} sub={pct(f.orders, f.checkout)} />
            <p className={styles.note}>{A.note}</p>
          </section>

          <section className={styles.card}>
            <h2 className={styles.cardTitle}>{A.daily}</h2>
            <div className={styles.dayGrid}>
              <DayColumns title={A.dailyViews} days={data.daily} field="views" lang={lang} />
              <DayColumns title={A.dailyOrders} days={data.daily} field="orders" lang={lang} />
            </div>
          </section>

          <section className={styles.card}>
            <h2 className={styles.cardTitle}>{A.popular}</h2>
            <div className={styles.popular}>
              {[['fillings', A.fillings], ['creams', A.creams], ['decorations', A.decorations]].map(([k, label]) => {
                const list = data.popular[k];
                const max = Math.max(0, ...list.map((x) => x.n));
                return (
                  <div key={k}>
                    <h3 className={styles.popTitle}>{label}</h3>
                    {list.length ? list.map((x) => <Bar key={x.name} label={x.name} value={x.n} max={max} />)
                      : <p className={styles.muted}>{A.none}</p>}
                  </div>
                );
              })}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
