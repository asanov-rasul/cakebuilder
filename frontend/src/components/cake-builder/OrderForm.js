import React, { useState } from 'react';
import { toast } from 'react-hot-toast';
import useCakeStore from '../../store/cakeStore';
import { orderAPI } from '../../utils/api';
import { useLang } from '../../i18n';
import { localDateAfter, addDays, formatDay } from '../../utils/dates';
import { itemLabel } from './menuPresets';
import DatePicker from './DatePicker';
import styles from './OrderForm.module.css';

const NO_RULES = { min_lead_days: 1, busy_dates: [], pickup_enabled: true, delivery_enabled: false, delivery_fee: 0 };
const money = (n) => `${Number(n).toFixed(2)} TMT`;

export default function OrderForm({ shopId, ordering, onOrderPlaced, onPricesChanged, onDayFull, onBack }) {
  const { shape, size, filling, cream, decorations, cakeText, calculatePrice } = useCakeStore();
  const rules = ordering || NO_RULES;
  const canPickup = rules.pickup_enabled;
  const canDeliver = rules.delivery_enabled;
  const [form, setForm] = useState({
    customer_name: '', customer_phone: '', delivery_date: '', delivery_time: '', comment: '', website: '',
    fulfillment: canPickup ? 'pickup' : 'delivery', delivery_address: '',
  });
  const [loading, setLoading] = useState(false);
  const { t, lang } = useLang();
  const O = t.order;
  const price = calculatePrice();
  const isDelivery = form.fulfillment === 'delivery';
  const fee = isDelivery ? Number(rules.delivery_fee) || 0 : 0;
  const total = Math.round((price + fee) * 100) / 100;

  // The shop's "today" (its time zone) when known, else the browser's.
  const today = rules.today || localDateAfter(0);
  const minDate = addDays(today, rules.min_lead_days ?? 1);
  const maxDate = addDays(today, 365);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.delivery_date) { toast.error(O.needDate); return; }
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
        delivery_date: form.delivery_date,
        delivery_time: form.delivery_time || null,
        fulfillment: form.fulfillment,
        delivery_address: isDelivery ? form.delivery_address : null,
        comment: form.comment || null,
        website: form.website,
      });
      onOrderPlaced(res.data);
    } catch (err) {
      const data = err.response?.data;
      if (err.response?.status === 409 && data?.code === 'day_full') {
        // Someone took the last slot meanwhile: reload the busy days.
        toast.error(O.dayFull, { duration: 7000 });
        setForm((f) => ({ ...f, delivery_date: '' }));
        onDayFull?.();
        return;
      }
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
            { l: O.shape,       v: shape ? itemLabel('shapes', shape, t.builder.presets) : '—' },
            { l: O.size,        v: size ? `${parseFloat(size.weight_kg)} ${t.builder.kg}` : '—' },
            { l: O.filling,     v: filling ? itemLabel('fillings', filling, t.builder.presets) : '—' },
            { l: O.cream,       v: cream ? itemLabel('creams', cream, t.builder.presets) : '—' },
            { l: O.decorations, v: decorations.length ? decorations.map(d => itemLabel('decorations', d, t.builder.presets)).join(', ') : O.none },
            { l: O.text,        v: cakeText || O.none },
          ].map(r => (
            <div key={r.l} className={styles.summaryRow}>
              <span className={styles.summaryLabel}>{r.l}</span>
              <span className={styles.summaryValue}>{r.v}</span>
            </div>
          ))}
        </div>
        {isDelivery && (
          <div className={styles.summaryGrid}>
            <div className={styles.summaryRow}><span className={styles.summaryLabel}>{O.cake}</span><span className={styles.summaryValue}>{money(price)}</span></div>
            {isDelivery && (
              <div className={styles.summaryRow}><span className={styles.summaryLabel}>{O.deliveryFee}</span><span className={styles.summaryValue}>{fee > 0 ? money(fee) : O.free}</span></div>
            )}
          </div>
        )}
        <div className={styles.summaryTotal}>
          <span>{O.totalPrice}</span>
          <span className={styles.summaryTotalPrice}>{total.toFixed(2)} TMT</span>
        </div>
      </div>

      <div className={styles.formCard}>
        <h3 className={styles.formTitle}>{O.when}</h3>
        <form onSubmit={handleSubmit} className={styles.form}>
          {/* Honeypot for bots: hidden from people and screen readers. */}
          <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', width: 1, height: 1, overflow: 'hidden' }}>
            <input type="text" name="website" tabIndex={-1} autoComplete="off"
              value={form.website}
              onChange={e => setForm({ ...form, website: e.target.value })} />
          </div>
          <div className="form-group">
            <span className="form-label">{O.chooseDate} *</span>
            <DatePicker
              value={form.delivery_date}
              onChange={(d) => setForm({ ...form, delivery_date: d })}
              min={minDate} max={maxDate} busy={rules.busy_dates} lang={lang} labels={O}
            />
            {form.delivery_date && <div className={styles.chosenDate}>{formatDay(form.delivery_date, lang)}</div>}
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="order-time">{O.timeLabel}</label>
            <input id="order-time" className="form-input" type="time"
              value={form.delivery_time}
              onChange={e => setForm({ ...form, delivery_time: e.target.value })} />
          </div>
          {canPickup && canDeliver && (
            <div className="form-group">
              <span className="form-label">{O.how}</span>
              <div className={styles.segment} role="radiogroup" aria-label={O.how}>
                {['pickup', 'delivery'].map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={form.fulfillment === k}
                    className={`${styles.segmentBtn} ${form.fulfillment === k ? styles.segmentOn : ''}`}
                    onClick={() => setForm({ ...form, fulfillment: k })}>
                    {k === 'pickup' ? O.pickup : `${O.delivery}${rules.delivery_fee > 0 ? ` · ${money(rules.delivery_fee)}` : ''}`}
                  </button>
                ))}
              </div>
            </div>
          )}
          {isDelivery ? (
            <div className="form-group">
              <label className="form-label" htmlFor="order-address">{O.address}</label>
              <input id="order-address" className="form-input" type="text" required maxLength={500}
                autoComplete="street-address" placeholder={O.addressPlaceholder}
                value={form.delivery_address}
                onChange={e => setForm({ ...form, delivery_address: e.target.value })} />
            </div>
          ) : rules.pickup_address && (
            <p className={styles.pickupNote}>{O.pickupFrom} <strong>{rules.pickup_address}</strong></p>
          )}
          <h3 className={styles.formTitle} style={{ margin: '8px 0 0' }}>{O.contactTitle}</h3>
          <div className={styles.formRow}>
            <div className="form-group">
              <label className="form-label" htmlFor="order-name">{O.yourName}</label>
              <input id="order-name" className="form-input" type="text" required maxLength={100}
                autoComplete="name" placeholder={O.namePlaceholder}
                value={form.customer_name}
                onChange={e => setForm({ ...form, customer_name: e.target.value })} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="order-phone">{O.phone}</label>
              <input id="order-phone" className="form-input" type="tel" required maxLength={32}
                autoComplete="tel" inputMode="tel" placeholder={O.phonePlaceholder}
                value={form.customer_phone}
                onChange={e => setForm({ ...form, customer_phone: e.target.value })} />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="order-notes">{O.notes}</label>
            <textarea id="order-notes" className="form-input" maxLength={2000} placeholder={O.notesPlaceholder}
              value={form.comment}
              onChange={e => setForm({ ...form, comment: e.target.value })} />
          </div>
          <div className={styles.formFooter}>
            <button type="button" className="btn btn-ghost" onClick={onBack || (() => window.history.back())}>
              {O.editCake}
            </button>
            <button type="submit" className="btn btn-primary btn-lg" disabled={loading} aria-busy={loading}>
              {loading ? <><span className="spinner" /><span className="sr-only">{O.sending}</span></> : `${O.placeOrder} · ${total.toFixed(2)} TMT`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
