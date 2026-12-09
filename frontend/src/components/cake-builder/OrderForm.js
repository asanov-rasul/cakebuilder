import React, { useState } from 'react';
import { toast } from 'react-hot-toast';
import useCakeStore from '../../store/cakeStore';
import { orderAPI } from '../../utils/api';
import { useLang } from '../../i18n';
import { localDateAfter } from '../../utils/dates';
import styles from './OrderForm.module.css';

export default function OrderForm({ shopId, shopName, onOrderPlaced, onPricesChanged, onBack }) {
  const { shape, size, filling, cream, decorations, cakeText, calculatePrice } = useCakeStore();
  const [form, setForm] = useState({ customer_name: '', customer_phone: '', delivery_date: '', delivery_time: '', comment: '', website: '' });
  const [loading, setLoading] = useState(false);
  const { t } = useLang();
  const O = t.order;
  const price = calculatePrice();

  const minDate = localDateAfter(1);
  const maxDate = localDateAfter(365);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      // The server looks the options up by id and computes the total itself;
      // total_price is sent only so it can tell us if prices changed.
      const res = await orderAPI.create({
        shop_id: shopId,
        customer_name: form.customer_name,
        customer_phone: form.customer_phone,
        shape_id: shape?.id ?? null,
        size_id: size?.id ?? null,
        filling_id: filling?.id ?? null,
        cream_id: cream?.id ?? null,
        decoration_ids: decorations.map(d => d.id),
        cake_text: cakeText,
        total_price: price,
        delivery_date: form.delivery_date || null,
        delivery_time: form.delivery_time || null,
        comment: form.comment || null,
        website: form.website,
      });
      onOrderPlaced(res.data);
    } catch (err) {
      const data = err.response?.data;
      if (err.response?.status === 409 && data?.total_price !== undefined) {
        // The shop changed its prices while the cake was being built. Load
        // the current menu so the next attempt is priced correctly (before,
        // every retry sent the old total and got 409 again).
        try {
          const lostStep = onPricesChanged ? await onPricesChanged() : null;
          if (lostStep) {
            toast.error(O.itemGone, { duration: 8000 });
            useCakeStore.getState().goToStep(lostStep);
            return;
          }
        } catch {
          // Could not reload the menu; the message below still shows the new total.
        }
        toast(O.pricesChanged.replace('{total}', `${Number(data.total_price).toFixed(2)} TMT`), { icon: '💡', duration: 8000 });
        return;
      }
      toast.error(data?.error || O.errorPlace);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.wrap}>
      <div className={styles.summaryCard}>
        <h3 className={styles.summaryTitle}>{O.summary}</h3>
        <div className={styles.summaryGrid}>
          {[
            { l: O.shape,       v: shape?.name },
            { l: O.size,        v: size ? `${size.weight_kg} kg` : '—' },
            { l: O.filling,     v: filling?.name || '—' },
            { l: O.cream,       v: cream?.name || '—' },
            { l: O.decorations, v: decorations.length ? decorations.map(d => d.name).join(', ') : O.none },
            { l: O.text,        v: cakeText || O.none },
          ].map(r => (
            <div key={r.l} className={styles.summaryRow}>
              <span className={styles.summaryLabel}>{r.l}</span>
              <span className={styles.summaryValue}>{r.v}</span>
            </div>
          ))}
        </div>
        <div className={styles.summaryTotal}>
          <span>{O.totalPrice}</span>
          <span className={styles.summaryTotalPrice}>{price.toFixed(2)} TMT</span>
        </div>
      </div>

      <div className={styles.formCard}>
        <h3 className={styles.formTitle}>{O.deliveryTitle}</h3>
        <form onSubmit={handleSubmit} className={styles.form}>
          {/* Honeypot for bots: hidden from people and screen readers. */}
          <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true"
            style={{ position: 'absolute', left: '-10000px', width: 1, height: 1, opacity: 0 }}
            value={form.website}
            onChange={e => setForm({ ...form, website: e.target.value })} />
          <div className={styles.formRow}>
            <div className="form-group">
              <label className="form-label">{O.yourName}</label>
              <input className="form-input" type="text" required placeholder="Анна Иванова"
                value={form.customer_name}
                onChange={e => setForm({ ...form, customer_name: e.target.value })} />
            </div>
            <div className="form-group">
              <label className="form-label">{O.phone}</label>
              <input className="form-input" type="tel" required placeholder="+7 999 000-00-00"
                value={form.customer_phone}
                onChange={e => setForm({ ...form, customer_phone: e.target.value })} />
            </div>
          </div>
          <div className={styles.formRow}>
            <div className="form-group">
              <label className="form-label">{O.deliveryDate}</label>
              <input className="form-input" type="date" min={minDate} max={maxDate}
                value={form.delivery_date}
                onChange={e => setForm({ ...form, delivery_date: e.target.value })} />
            </div>
            <div className="form-group">
              <label className="form-label">{O.deliveryTime}</label>
              <input className="form-input" type="time"
                value={form.delivery_time}
                onChange={e => setForm({ ...form, delivery_time: e.target.value })} />
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">{O.notes}</label>
            <textarea className="form-input" placeholder={O.notesPlaceholder}
              value={form.comment}
              onChange={e => setForm({ ...form, comment: e.target.value })} />
          </div>
          <div className={styles.formFooter}>
            <button type="button" className="btn btn-ghost" onClick={onBack || (() => window.history.back())}>
              {O.editCake}
            </button>
            <button type="submit" className="btn btn-primary btn-lg" disabled={loading}>
              {loading ? <span className="spinner" /> : `${O.placeOrder} · ${price.toFixed(2)} TMT`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
