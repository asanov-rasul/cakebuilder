import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { orderAPI } from '../utils/api';
import useAuthStore from '../store/authStore';
import { useLang } from '../i18n';
import { formatDay } from '../utils/dates';
import useDocumentTitle from '../utils/useDocumentTitle';
import { cakeStateFromOrder, renderCakeViews } from '../components/cake-builder/orderSnapshots';
import styles from './OrderCardPage.module.css';

// Two large pictures (whole cake, cut open) above four small ones.
const VIEWS = ['front', 'cut', 'right', 'back', 'left', 'top'];
const money = (n) => `${Number(n || 0).toFixed(2)} TMT`;

// One A4 page for the kitchen: the cake from every side and cut open, the
// due date in large type, exactly what goes in and on it, and a checklist.
// "Print / PDF" uses the browser's print dialog (Save as PDF there).
export default function OrderCardPage() {
  const { id } = useParams();
  const shop = useAuthStore((s) => s.shop);
  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null);
  const [pictures, setPictures] = useState(null);
  const [noWebgl, setNoWebgl] = useState(false);
  const { t, lang } = useLang();
  const C = t.card;
  const OR = t.dashboard.orders;
  useDocumentTitle(order ? `${C.title} #${order.order_number}` : C.title);

  useEffect(() => {
    orderAPI.getOne(id).then((r) => setOrder(r.data)).catch((e) => setError(e.response?.data?.error || 'Error'));
  }, [id]);

  useEffect(() => {
    if (!order) return;
    let alive = true;
    renderCakeViews(cakeStateFromOrder(order), VIEWS, 520)
      .then((p) => alive && setPictures(p))
      .catch(() => alive && setNoWebgl(true));
    return () => { alive = false; };
  }, [order]);

  if (error) return <div className={styles.screenMsg}>{error}</div>;
  if (!order) return <div className={styles.screenMsg}><div className="spinner" /></div>;

  const c = order.cake_config || {};
  const isDelivery = order.fulfillment === 'delivery';
  const time = order.delivery_time ? String(order.delivery_time).slice(0, 5) : '';
  const created = new Date(order.created_at).toLocaleString(lang === 'tk' ? 'ru' : lang, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  const rows = [
    [t.order.shape, c.shape],
    [C.weight, c.size_kg ? `${Number(c.size_kg)} ${t.builder.kg}` : null],
    [t.order.filling, c.filling],
    [t.order.cream, c.cream],
    [t.order.decorations, c.decorations?.length ? c.decorations.join(', ') : null],
  ].filter(([, v]) => v);

  return (
    <div className={styles.screen}>
      <div className={styles.toolbar}>
        <button type="button" className="btn btn-ghost" onClick={() => window.history.length > 1 ? window.history.back() : window.close()}>← {C.back}</button>
        <button type="button" className="btn btn-primary" onClick={() => window.print()} disabled={!pictures && !noWebgl}>{C.print}</button>
      </div>

      <article className={styles.sheet}>
        <header className={styles.head}>
          <div>
            <div className={styles.shop}>{shop?.name}</div>
            <div className={styles.number}>#{order.order_number}</div>
            <div className={styles.small}>{C.received}: {created}</div>
          </div>
          <div className={styles.due}>
            <div className={styles.dueLabel}>{C.due}</div>
            <div className={styles.dueDate}>{formatDay(order.delivery_date, lang)}</div>
            {time && <div className={styles.dueTime}>{time}</div>}
            <div className={styles.dueHow}>{isDelivery ? `${OR.delivery}: ${order.delivery_address}` : OR.pickup}</div>
          </div>
        </header>

        <section className={styles.views}>
          {VIEWS.map((v) => (
            <figure key={v} className={`${styles.view} ${v === 'front' || v === 'cut' ? styles.viewBig : ''}`}>
              {pictures ? <img src={pictures[v]} alt={C.views[v]} />
                : <div className={styles.placeholder}>{noWebgl ? C.noWebgl : C.rendering}</div>}
              <figcaption>{C.views[v]}</figcaption>
            </figure>
          ))}
        </section>

        <section className={styles.body}>
          <div className={styles.spec}>
            <h2>{C.cake}</h2>
            {rows.map(([l, v]) => <div key={l} className={styles.specRow}><span>{l}</span><strong>{v}</strong></div>)}
            {order.cake_text && (
              <div className={styles.writing}>
                <span>{C.text}</span>
                <strong>«{order.cake_text}»</strong>
              </div>
            )}
            {order.comment && <div className={styles.comment}><span>{C.comment}</span><p>{order.comment}</p></div>}
          </div>
          <div className={styles.side}>
            <h2>{C.customer}</h2>
            <div className={styles.customer}>{order.customer_name}</div>
            <div className={styles.phone}>{order.customer_phone}</div>
            <h2>{C.payment}</h2>
            <div className={styles.specRow}><span>{t.track.total}</span><strong>{money(order.total_price)}</strong></div>
            {Number(order.delivery_fee) > 0 && <div className={styles.specRow}><span>{OR.deliveryFee}</span><strong>{money(order.delivery_fee)}</strong></div>}
            <h2>{C.checklist}</h2>
            <ul className={styles.checklist}>
              {C.steps.map((s) => <li key={s}><span className={styles.box} />{s}</li>)}
            </ul>
          </div>
        </section>
      </article>
    </div>
  );
}
