import React, { Suspense, lazy } from 'react';
import useCakeStore from '../../store/cakeStore';
import { StepShape, StepSize, StepFilling, StepCream, StepDecorations, StepText } from './Steps';
import { useLang } from '../../i18n';
import ErrorBoundary from '../ErrorBoundary';
import Icon from '../Icon';
import useAnimatedNumber from '../../utils/useAnimatedNumber';
import { presetImage } from './menuPresets';
import cakeImg from '../../assets/cake-2kg.png';
import styles from './CakeBuilder.module.css';

// three.js is large; load it only when the builder is actually shown.
const Cake3DViewer = lazy(() => import('./Cake3DViewer'));

// Used when WebGL is missing or the 3D chunk fails to load: the customer
// still sees their cake (as a picture) and can finish the order.
function Preview2D() {
  const shape = useCakeStore((s) => s.shape);
  const { t } = useLang();
  const img = presetImage('shapes', shape) || cakeImg;
  return (
    <div className={styles.viewerFallback} role="img" aria-label={t.builder.no3d}>
      <div className={styles.preview2d}>
        <img src={img} alt="" width="120" height="120" />
        <p>{t.builder.no3d}</p>
      </div>
    </div>
  );
}

// Button texts carry arrows/emoji for older screens; the bar draws its own.
const plain = (txt) => txt.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');

const STEP_ICONS = ['shape', 'scale', 'layers', 'cream', 'berry', 'pen'];
const BUILDER_STEPS = 6;

export default function CakeBuilder({ config }) {
  // Narrow selectors: typing the cake text no longer re-renders the whole builder.
  const step = useCakeStore((s) => s.step);
  const nextStep = useCakeStore((s) => s.nextStep);
  const prevStep = useCakeStore((s) => s.prevStep);
  const goToStep = useCakeStore((s) => s.goToStep);
  const stepComplete = useCakeStore((s) => s.isStepComplete(s.step));
  const price = useCakeStore((s) => s.calculatePrice());
  const { t } = useLang();
  const B = t.builder;
  const shownPrice = useAnimatedNumber(price);

  // A step is only required when the shop offers options for it; the server
  // applies the same rule (backend/src/services/pricing.js).
  const STEP_OPTIONS = { 1: config.shapes, 2: config.sizes, 3: config.fillings, 4: config.creams };
  const stepHasOptions = (STEP_OPTIONS[step] || []).length > 0;
  const canNext = stepComplete || (step <= 4 && step !== 2 && !stepHasOptions);
  const isLastBuilderStep = step === BUILDER_STEPS;

  const renderStep = () => {
    switch (step) {
      case 1: return <StepShape shapes={config.shapes} />;
      case 2: return <StepSize sizes={config.sizes} pricePerKg={config.shop.price_per_kg_base} />;
      case 3: return <StepFilling fillings={config.fillings} />;
      case 4: return <StepCream creams={config.creams} />;
      case 5: return <StepDecorations decorations={config.decorations} />;
      case 6: return <StepText />;
      default: return null;
    }
  };

  return (
    <div className={styles.wrap}>
      <div className={styles.stage}>
        <ErrorBoundary fallback={<Preview2D />}>
          <Suspense fallback={<div className={`${styles.viewerFallback} skeleton`} aria-busy="true" />}>
            <Cake3DViewer />
          </Suspense>
        </ErrorBoundary>
      </div>

      <section className={styles.panel} aria-labelledby="step-title">
        <nav className={styles.stepNav} aria-label={t.shop.step}>
          {B.steps.map((label, i) => {
            const n = i + 1;
            const isActive = n === step;
            const isDone = n < step;
            return (
              <button
                key={n}
                className={`${styles.stepPill} ${isActive ? styles.pillActive : ''} ${isDone ? styles.pillDone : ''}`}
                onClick={() => isDone && goToStep(n)}
                disabled={n > step}
                aria-current={isActive ? 'step' : undefined}
                aria-label={`${n}. ${label}`}
              >
                <span className={styles.pillNum} aria-hidden="true">{isDone ? <Icon name="check" size={13} strokeWidth={2.6} /> : n}</span>
                <span className={styles.pillLabel}>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className={styles.stepContent} key={step}>
          <div className={styles.stepHeader}>
            <span className={styles.stepIcon} aria-hidden="true"><Icon name={STEP_ICONS[step - 1]} size={22} /></span>
            <h2 className={styles.stepTitle} id="step-title">{B.steps[step - 1]}</h2>
            {step >= 5 && <span className={styles.optionalTag}>{B.optional}</span>}
          </div>
          {renderStep()}
        </div>

        <div className={styles.actionBar}>
          <div className={styles.priceBox}>
            <span className={styles.priceLabel}>{t.shop.total}</span>
            <span className={styles.priceValue} aria-live="polite" aria-atomic="true">
              <span className="sr-only">{price.toFixed(2)} TMT</span>
              <span aria-hidden="true">{shownPrice.toFixed(2)} <small>TMT</small></span>
            </span>
          </div>
          {step > 1 && (
            <button className={`btn btn-outline ${styles.backBtn}`} onClick={prevStep} aria-label={plain(B.back)}>
              <Icon name="arrowLeft" size={18} /><span className={styles.backText}>{plain(B.back)}</span>
            </button>
          )}
          <button className={`btn btn-primary ${styles.nextBtn}`} onClick={nextStep} disabled={!canNext}>
            {plain(isLastBuilderStep ? B.reviewOrder : t.shop.next)} <Icon name="arrowRight" size={18} />
          </button>
        </div>
      </section>
    </div>
  );
}
