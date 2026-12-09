import React, { useEffect, useState } from 'react';
import { shopAPI } from '../../utils/api';
import useAuthStore from '../../store/authStore';
import { toast } from 'react-hot-toast';
import { useLang } from '../../i18n';
import styles from './DashProfile.module.css';

const RULE_DEFAULTS = {
  min_lead_days: '1', max_orders_per_day: '', pickup_enabled: true, delivery_enabled: false,
  delivery_fee: '0',
};

// Connects the platform's Telegram bot to the owner's chat.
function TelegramCard({ PR }) {
  const [state, setState] = useState(null); // { available, linked }
  const [waiting, setWaiting] = useState(false);
  const refresh = () => shopAPI.telegram().then((r) => { setState(r.data); if (r.data.linked) setWaiting(false); }).catch(() => {});
  useEffect(() => { refresh(); }, []);
  // While the owner is in Telegram, check every few seconds.
  useEffect(() => {
    if (!waiting) return undefined;
    const id = setInterval(refresh, 4000);
    return () => clearInterval(id);
  }, [waiting]);

  const connect = async () => {
    try {
      const r = await shopAPI.telegramLink();
      window.open(r.data.url, '_blank', 'noopener');
      setWaiting(true);
    } catch (e) { toast.error(e.response?.data?.error || PR.saveError); }
  };
  const disconnect = async () => {
    await shopAPI.telegramUnlink().catch(() => {});
    refresh();
  };

  if (!state) return null;
  return (
    <div className={styles.card}>
      <div className={styles.cardTitle}>{PR.telegramTitle}</div>
      <p className={styles.hint}>{PR.telegramText}</p>
      {!state.available ? (
        <p className={styles.muted}>{PR.telegramUnavailable}</p>
      ) : state.linked ? (
        <div className={styles.inline}>
          <span className="badge badge-active">✓ {PR.telegramConnected}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={disconnect}>{PR.telegramDisconnect}</button>
        </div>
      ) : (
        <div className={styles.inline}>
          <button type="button" className="btn btn-primary" onClick={connect}>{PR.telegramConnect}</button>
          {waiting && <span className={styles.muted}>{PR.telegramWait}</span>}
          {waiting && <button type="button" className="btn btn-ghost btn-sm" onClick={refresh}>{PR.telegramCheck}</button>}
        </div>
      )}
    </div>
  );
}

export default function DashProfile() {
  const { shop, setShop } = useAuthStore();
  const [form, setForm] = useState({ name: '', description: '', city: '', address: '', phone: '', email: '', ...RULE_DEFAULTS });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const { t } = useLang();
  const PR = t.dashboard.profile;

  useEffect(() => {
    shopAPI.getMy().then(r => {
      const s = r.data;
      setForm({
        name: s.name || '', description: s.description || '', city: s.city || '', address: s.address || '', phone: s.phone || '', email: s.email || '',
        min_lead_days: String(s.min_lead_days ?? 1),
        max_orders_per_day: s.max_orders_per_day ? String(s.max_orders_per_day) : '',
        pickup_enabled: s.pickup_enabled !== false,
        delivery_enabled: s.delivery_enabled === true,
        delivery_fee: String(Number(s.delivery_fee || 0)),
      });
    }).finally(() => setLoading(false));
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.pickup_enabled && !form.delivery_enabled) { toast.error(PR.pickOne); return; }
    setSaving(true);
    try {
      const res = await shopAPI.updateMy({
        ...form,
        min_lead_days: Number(form.min_lead_days) || 0,
        max_orders_per_day: form.max_orders_per_day === '' ? null : Number(form.max_orders_per_day),
        delivery_fee: Number(form.delivery_fee) || 0,
      });
      setShop(res.data);
      toast.success(PR.saveSuccess);
    } catch (err) { toast.error(err.response?.data?.error || PR.saveError); }
    finally { setSaving(false); }
  };

  const field = (key) => ({ value: form[key], onChange: e => setForm({ ...form, [key]: e.target.value }) });

  if (loading) return <div style={{ display: 'flex', justifyContent: 'center', padding: 60 }}><div className="spinner" /></div>;

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <h1 className={styles.title}>{PR.title}</h1>
        <p className={styles.sub}>{PR.sub}</p>
      </div>

      <form className={styles.form} onSubmit={handleSave}>
        <div className={styles.card}>
          <div className={styles.cardTitle}>{PR.identityTitle}</div>
          <div className={styles.fieldGrid}>
            <div className="form-group">
              <label className="form-label">{PR.bakeryName}</label>
              <input className="form-input" required placeholder="Сладкие торты" {...field('name')} />
            </div>
            <div className="form-group">
              <label className="form-label">{PR.email}</label>
              <input className="form-input" type="email" placeholder="hello@yourbakery.com" {...field('email')} />
            </div>
          </div>
          <div className="form-group mt-4">
            <label className="form-label">{PR.description}</label>
            <textarea className="form-input" placeholder={PR.descPlaceholder} {...field('description')} />
          </div>
        </div>

        <div className={styles.card}>
          <div className={styles.cardTitle}>{PR.locationTitle}</div>
          <div className={styles.fieldGrid}>
            <div className="form-group">
              <label className="form-label">{PR.city}</label>
              <input className="form-input" placeholder="Ашхабад" {...field('city')} />
            </div>
            <div className="form-group">
              <label className="form-label">{PR.address}</label>
              <input className="form-input" placeholder="ул. Горького, 12" {...field('address')} />
            </div>
          </div>
        </div>

        <div className={styles.card}>
          <div className={styles.cardTitle}>{PR.contactTitle}</div>
          <div className="form-group">
            <label className="form-label">{PR.phone}</label>
            <input className="form-input" type="tel" placeholder="+7 999 000-00-00" {...field('phone')} />
          </div>
        </div>

        <div className={styles.card}>
          <div className={styles.cardTitle}>{PR.rulesTitle}</div>
          <div className={styles.fieldGrid}>
            <div className="form-group">
              <label className="form-label" htmlFor="p-lead">{PR.leadDays}</label>
              <input id="p-lead" className="form-input" type="number" min={0} max={60} step={1} {...field('min_lead_days')} />
              <small className={styles.hint}>{PR.leadHint}</small>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="p-perday">{PR.perDay}</label>
              <input id="p-perday" className="form-input" type="number" min={1} max={1000} step={1} placeholder="∞" {...field('max_orders_per_day')} />
              <small className={styles.hint}>{PR.perDayHint}</small>
            </div>
          </div>
          <div className={styles.toggles}>
            {['pickup_enabled', 'delivery_enabled'].map((k) => (
              <label key={k} className={styles.toggle}>
                <input type="checkbox" checked={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.checked })} />
                <span>{k === 'pickup_enabled' ? PR.pickup : PR.delivery}</span>
              </label>
            ))}
          </div>
          <div className={styles.fieldGrid}>
            {form.delivery_enabled && (
              <div className="form-group">
                <label className="form-label" htmlFor="p-fee">{PR.deliveryFee}</label>
                <input id="p-fee" className="form-input" type="number" min={0} step="0.01" {...field('delivery_fee')} />
              </div>
            )}
          </div>
        </div>

        <TelegramCard PR={PR} />

        {shop && (
          <div className={styles.card}>
            <div className={styles.cardTitle}>{PR.subscriptionTitle}</div>
            <div className={styles.subInfo}>
              <div className={styles.subRow}><span>{PR.plan}</span><strong>{shop.subscription_plan}</strong></div>
              <div className={styles.subRow}><span>{PR.status}</span>
                <span className={`badge badge-${shop.subscription_status}`}>{shop.subscription_status}</span>
              </div>
              {shop.trial_ends_at && (
                <div className={styles.subRow}>
                  <span>{PR.trialEnds}</span>
                  <strong>{new Date(shop.trial_ends_at).toLocaleDateString('ru-RU')}</strong>
                </div>
              )}
            </div>
          </div>
        )}

        <button className="btn btn-primary btn-lg" type="submit" disabled={saving}>
          {saving ? <span className="spinner" /> : PR.saveBtn}
        </button>
      </form>
    </div>
  );
}
