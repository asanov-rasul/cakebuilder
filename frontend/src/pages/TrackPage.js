import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { orderAPI } from '../utils/api';
import { useLang, LangSwitcher } from '../i18n';
import { formatDay } from '../utils/dates';
import useDocumentTitle from '../utils/useDocumentTitle';
import { cakeStateFromOrder, renderCakeViews } from '../components/cake-builder/orderSnapshots';
import Icon from '../components/Icon';
import styles from './TrackPage.module.css';

const STEPS = ['new', 'accepted', 'in_progress', 'ready', 'completed'];
const money = (n) => `${Number(n || 0).toFixed(2)} TMT`;

// Public page behind the link the customer gets after ordering: where the
// order is, when and how they get it, and how to reach the shop.
export default function TrackPage() {
  const { token } = useParams();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState(false);
  const [picture, setPicture] = useState(null);
  const { t, lang } = useLang();
  const T = t.track;
  const O = t.order;
  useDocumentTitle(order ? `${T.title} #${order.order_number}` : T.title);

  // Loads now and every 30 s while the page is visible.
  useEffect(() => {
    let alive = true;
    const load = () => orderAPI.track(token)
      .then((r) => alive && setOrder(r.data))
      .catch((err) => { if (alive && err.response?.status === 404) setError(true); });
    load();
    const id = setInterval(() => { if (!document.hidden) load(); }, 30000);
    return () => { alive = false; clearInterval(id); };
  }, [token]);

  // One picture of the cake, drawn once.
  const hasOrder = Boolean(order);
  useEffect(() => {
    if (!hasOrder) return;
    let alive = true;
    renderCakeViews(cakeStateFromOrder(order), ['front'], 420)
      .then((v) => alive && setPicture(v.front))
      .catch(() => {});
    return () => { alive = false; };
  }, [hasOrder]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return (
    <div className={styles.page}>
      <div className={styles.center}>
        <div className={styles.emoji}>🍰</div>
        <h1 className={styles.h1}>{T.notFound}</h1>
        <p className={styles.muted}>{T.notFoundText}</p>
      </div>
    </div>
  );
  if (!order) return <div className={styles.page}><div className={styles.center} role="status"><div className="spinner" /><p className={styles.muted}>{T.loading}</p></div></div>;

  const cancelled = order.status === 'cancelled';
  const current = STEPS.indexOf(order.status);
  const when = Object.fromEntries((order.events || []).map((e) => [e.status, e.created_at]));
  const isDelivery = order.fulfillment === 'delivery';
  const lead = cancelled ? T.lead.cancelled
    : order.status === 'ready' ? (isDelivery ? T.lead.readyDelivery : T.lead.readyPickup)
    : T.lead[order.status];
  const c = order.cake_config || {};
  const cake = [c.shape, c.size_kg && `${Number(c.size_kg)} ${t.builder.kg}`, c.filling, c.cream].filter(Boolean).join(' · ');
  const time = order.delivery_time ? String(order.delivery_time).slice(0, 5) : '';
  const stamp = (iso) => new Date(iso).toLocaleString(lang === 'tk' ? 'ru' : lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.shop}>
          <div className={styles.avatar}>{order.shop_name?.[0]}</div>
          <div className={styles.shopName}>{order.shop_name}</div>
        </div>
        <LangSwitcher />
      </header>

      <main className={styles.main}>
        <section className={`${styles.card} ${styles.hero}`}>
          {picture && <img className={styles.picture} src={picture} alt="" />}
          <div>
            <div className={styles.number}>{T.title} #{order.order_number}</div>
            <h1 className={styles.h1}>{cancelled ? t.statuses.cancelled : T.steps[order.status]}</h1>
            <p className={styles.lead}>{lead}</p>
          </div>
        </section>

        {!cancelled && (
          <section className={styles.card}>
            <ol className={styles.steps}>
              {STEPS.map((s, i) => {
                const done = i <= current;
                return (
                  <li key={s} className={`${styles.step} ${done ? styles.done : ''} ${i === current ? styles.now : ''}`}>
                    <span className={styles.dot}>{done ? <Icon name="check" size={14} /> : i + 1}</span>
                    <span className={styles.stepText}>
                      <strong>{T.steps[s]}</strong>
                      {when[s] && <small>{stamp(when[s])}</small>}
                    </span>
                  </li>
                );
              })}
            </ol>
            <p className={styles.auto}>{T.auto}</p>
          </section>
        )}

        <section className={styles.card}>
          <div className={styles.row}><span>{T.when}</span><strong className={styles.cap}>{formatDay(order.delivery_date, lang)}{time ? `, ${time}` : ''}</strong></div>
          <div className={styles.row}>
            <span>{isDelivery ? O.delivery : O.pickup}</span>
            <strong>{isDelivery ? order.delivery_address : (order.shop_address || '—')}</strong>
          </div>
          <div className={styles.row}><span>{T.cake}</span><strong>{cake}</strong></div>
          {c.decorations?.length > 0 && <div className={styles.row}><span>{O.decorations}</span><strong>{c.decorations.join(', ')}</strong></div>}
          {order.cake_text && <div className={styles.row}><span>{O.text}</span><strong>«{order.cake_text}»</strong></div>}
          <div className={`${styles.row} ${styles.total}`}><span>{T.total}</span><strong>{money(order.total_price)}</strong></div>
        </section>

        <div className={styles.actions}>
          {order.shop_phone && <a className="btn btn-primary" href={`tel:${order.shop_phone}`}>{T.callShop}</a>}
          <a className="btn btn-outline" href={`/shop/${order.shop_slug}`}>{T.orderAgain}</a>
        </div>
      </main>
    </div>
  );
}
