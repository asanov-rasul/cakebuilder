import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { shopAPI, trackUrl } from '../utils/api';
import { toast } from 'react-hot-toast';
import useCakeStore from '../store/cakeStore';
import CakeBuilder from '../components/cake-builder/CakeBuilder';
import OrderForm from '../components/cake-builder/OrderForm';
import { useLang, LangSwitcher } from '../i18n';
import useDocumentTitle from '../utils/useDocumentTitle';
import useTheme from '../utils/useTheme';
import Icon from '../components/Icon';
import styles from './ShopPage.module.css';

const BUILDER_STEPS = 6;

// Sends a funnel counter at most once per visit (tab session) and shop.
function countOnce(slug, event) {
  const key = `cb_ev_${slug}_${event}`;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
  } catch { /* private mode: count anyway */ }
  shopAPI.event(slug, event);
}

export default function ShopPage() {
  const { slug } = useParams();
  const [config, setConfig] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [waking, setWaking] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [orderComplete, setOrderComplete] = useState(null);
  const setShopConfig = useCakeStore((s) => s.setShopConfig);
  const reset = useCakeStore((s) => s.reset);
  const step = useCakeStore((s) => s.step);
  const { t } = useLang();
  const S = t.shop;
  const { theme, toggle: toggleTheme } = useTheme();

  // Loads the shop. A free Render instance sleeps when idle and needs up to a
  // minute to wake: after a few seconds the customer is told so, and network
  // errors (no response at all) are retried instead of shown as "not found".
  useEffect(() => {
    let cancelled = false; // a newer slug/attempt wins over a slow old request
    let retryTimer;
    setLoading(true);
    setError(null);
    setWaking(false);
    const wakeTimer = setTimeout(() => !cancelled && setWaking(true), 4000);

    const load = async (tries) => {
      try {
        const res = await shopAPI.getConfig(slug);
        if (cancelled) return;
        setConfig(res.data);
        setShopConfig(res.data);
        setLoading(false);
      } catch (err) {
        if (cancelled) return;
        if (!err.response && tries < 4) {
          retryTimer = setTimeout(() => load(tries + 1), 3000 * (tries + 1));
          return;
        }
        setError(err.response ? (err.response.data?.error || S.notFound) : S.networkError);
        setLoading(false);
      }
    };
    load(0);

    return () => { cancelled = true; clearTimeout(wakeTimer); clearTimeout(retryTimer); };
  }, [slug, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  useDocumentTitle(config?.shop?.name);

  // Funnel: opened, started building (left step 1), reached the order form.
  useEffect(() => { if (config) countOnce(slug, 'view'); }, [config, slug]);
  useEffect(() => {
    if (!config) return;
    if (step >= 2) countOnce(slug, 'start');
    if (step > BUILDER_STEPS) countOnce(slug, 'checkout');
  }, [config, slug, step]);

  // The customer's selections are kept only for this shop.
  useEffect(() => () => reset(), [slug, reset]);

  // Reloads the menu after the server reported changed prices; returns the
  // builder step that needs a new choice, if any.
  const refreshConfig = async () => {
    const res = await shopAPI.getConfig(slug);
    setConfig(res.data);
    return useCakeStore.getState().applyConfig(res.data);
  };

  const isOrderForm = step > BUILDER_STEPS;
  const progressPct = isOrderForm ? 100 : (step / BUILDER_STEPS) * 100;
  const progressLabel = isOrderForm ? S.almostDone : `${S.step} ${step} ${S.of} ${BUILDER_STEPS}`;

  if (loading) return (
    <div className={styles.page} aria-busy="true">
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <div className={styles.shopBrand}>
            <div className={`${styles.shopAvatar} skeleton`} />
            <div className="skeleton" style={{ width: 140, height: 18 }} />
          </div>
        </div>
      </header>
      <main className={styles.main}>
        <div className={styles.skeletonLayout}>
          <div className={`skeleton ${styles.skeletonStage}`} />
          <div className={styles.skeletonPanel}>
            <div className="skeleton" style={{ height: 34, borderRadius: 999 }} />
            <div className={`skeleton ${styles.skeletonCard}`} />
          </div>
        </div>
        <p role="status" className={styles.loadingText}>{waking ? S.waking : S.loading}</p>
      </main>
    </div>
  );

  if (error) return (
    <div className={styles.errorPage}>
      <div className={styles.errorBox}>
        <div className={styles.errorEmoji}>🍰</div>
        <h2>{S.notFound}</h2>
        <p>{error}</p>
        {error === S.networkError && (
          <button className="btn btn-primary mt-4" onClick={() => setAttempt((a) => a + 1)}>{S.retry}</button>
        )}
        <a href="/" className="btn btn-outline mt-4">{S.backHome}</a>
      </div>
    </div>
  );

  if (orderComplete) {
    const link = orderComplete.tracking_token ? trackUrl(orderComplete.tracking_token) : null;
    const copy = async () => {
      try { await navigator.clipboard.writeText(link); toast.success(S.copied); } catch { window.prompt(S.copy, link); }
    };
    return (
    <div className={styles.successPage}>
      <div className={styles.successBox}>
        <div className={styles.successEmoji}>🎉</div>
        <h2>{S.orderSuccess}</h2>
        <p>{S.orderSuccessDesc} <strong>#{orderComplete.order_number}</strong> {S.orderSuccessDesc2} <strong>{config.shop.name}</strong>.</p>
        <p style={{ fontSize: 14, color: 'var(--gray-400)', marginTop: 8 }}>
          {S.orderSuccessContact} <strong>{orderComplete.customer_phone}</strong> {S.orderSuccessContact2}
        </p>
        {link && (
          <div className={styles.successCard}>
            <div className={styles.successCardTitle}>{S.trackTitle}</div>
            <p>{S.trackText}</p>
            <div className={styles.trackActions}>
              <a className="btn btn-primary" href={link}>{S.openTrack}</a>
              <button type="button" className="btn btn-outline" onClick={copy}>{S.copy}</button>
            </div>
          </div>
        )}
        <button className="btn btn-primary btn-lg" style={{ marginTop: 24 }}
          onClick={() => { setOrderComplete(null); reset(); }}>
          {S.orderAnother}
        </button>
      </div>
    </div>
    );
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <div className={styles.shopBrand}>
            <div className={styles.shopAvatar}>{config.shop.name?.[0]}</div>
            <div>
              <div className={styles.shopName}>{config.shop.name}</div>
              {config.shop.city && <div className={styles.shopCity}>{config.shop.city}</div>}
            </div>
          </div>
          <div className={styles.headerRight}>
            <span className={styles.progressLabel}>{progressLabel}</span>
            <LangSwitcher />
            <button type="button" className={styles.themeBtn} onClick={toggleTheme}
              aria-label={theme === 'dark' ? S.themeLight : S.themeDark}
              title={theme === 'dark' ? S.themeLight : S.themeDark}>
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={18} />
            </button>
          </div>
        </div>
        <div className={styles.progressTrack} role="progressbar" aria-label={progressLabel}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progressPct)}>
          <div className={styles.progressFill} style={{ transform: `scaleX(${progressPct / 100})` }} />
        </div>
      </header>

      <main className={`${styles.main} ${isOrderForm ? styles.mainNarrow : ''}`}>
        {isOrderForm
          ? <OrderForm shopId={config.shop.id} ordering={config.ordering} onOrderPlaced={setOrderComplete} onPricesChanged={refreshConfig} onDayFull={refreshConfig} onBack={() => useCakeStore.getState().prevStep()} />
          : <CakeBuilder config={config} />
        }
      </main>
    </div>
  );
}
