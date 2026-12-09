import React, { useEffect, useState } from 'react';
import { shopAPI } from '../../utils/api';
import { toast } from 'react-hot-toast';
import { useLang } from '../../i18n';
import Icon from '../Icon';
import styles from './DashPricing.module.css';

export default function DashPricing() {
  const { t } = useLang();
  const P = t.dashboard.pricing;
  const kg = t.builder.kg;
  const [shop, setShop] = useState(null);
  const [menu, setMenu] = useState({ sizes: [], shapes: [], fillings: [], creams: [], decorations: [] });
  const [basePrice, setBasePrice] = useState('');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([shopAPI.getMy(), shopAPI.getMenu()]).then(([shopRes, menuRes]) => {
      setShop(shopRes.data);
      setBasePrice(shopRes.data.price_per_kg_base);
      setMenu(menuRes.data);
    }).finally(() => setLoading(false));
  }, []);

  const saveBasePrice = async () => {
    if (!basePrice || isNaN(basePrice)) return toast.error(P.invalidPrice);
    setSaving(true);
    try {
      const res = await shopAPI.updateMy({ price_per_kg_base: parseFloat(basePrice) });
      setShop(res.data);
      toast.success(P.saveSuccess);
    } catch { toast.error(P.saveError); }
    finally { setSaving(false); }
  };

  const updateItemPrice = async (type, id, field, value) => {
    try {
      await shopAPI.updateMenuItem(type, id, { [field]: parseFloat(value) });
      setMenu(prev => ({
        ...prev,
        [type]: prev[type].map(i => i.id === id ? { ...i, [field]: value } : i),
      }));
      toast.success(P.updateSuccess);
    } catch { toast.error(P.updateError); }
  };

  const calcExample = (size) => {
    const b = parseFloat(basePrice) || 0;
    return (b * parseFloat(size.weight_kg) * parseFloat(size.price_multiplier)).toFixed(2);
  };

  if (loading) return <div style={{ display: 'flex', justifyContent: 'center', padding: 60 }}><div className="spinner" /></div>;

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <h1 className={styles.title}>{P.title}</h1>
        <p className={styles.sub}>{P.sub}</p>
      </div>

      {/* Base price */}
      <div className={styles.card}>
        <div className={styles.cardTitle}>{P.basePriceTitle}</div>
        <p className={styles.cardDesc}>{P.basePriceDesc}</p>
        <div className={styles.basePriceRow}>
          <div className={styles.inputGroup}>
            <span className={styles.inputPrefix}>TMT</span>
            <input
              className="form-input"
              type="number" min="1" step="0.5"
              style={{ paddingLeft: 48 }}
              aria-label={P.basePriceTitle}
              value={basePrice}
              onChange={e => setBasePrice(e.target.value)}
            />
            <span className={styles.inputSuffix}>{P.perKg}</span>
          </div>
          <button className="btn btn-primary" onClick={saveBasePrice} disabled={saving}>
            {saving ? <span className="spinner" /> : P.saveBase}
          </button>
        </div>
      </div>

      {/* Size multipliers */}
      <div className={styles.card}>
        <div className={styles.cardTitle}>{P.sizesTitle}</div>
        <p className={styles.cardDesc}>{P.sizesDesc}</p>
        <div className={styles.table}>
          <div className={styles.tableHead}>
            <span>{P.size}</span>
            <span>{P.multiplier}</span>
            <span>{P.example}</span>
          </div>
          {menu.sizes.map(size => (
            <div key={size.id} className={styles.tableRow}>
              <span className={styles.sizeLabel}><Icon name="scale" size={16} /> {size.weight_kg} {kg}</span>
              <div className={styles.multiplierInput}>
                <input
                  className="form-input"
                  type="number" min="0.5" step="0.1"
                  style={{ width: 90 }}
                  aria-label={`${P.multiplier}: ${size.weight_kg} ${kg}`}
                  value={size.price_multiplier}
                  onChange={e => setMenu(prev => ({
                    ...prev,
                    sizes: prev.sizes.map(s => s.id === size.id ? { ...s, price_multiplier: e.target.value } : s),
                  }))}
                  onBlur={e => updateItemPrice('sizes', size.id, 'price_multiplier', e.target.value)}
                />
                <span className={styles.xLabel}>×</span>
              </div>
              <span className={styles.examplePrice}>{calcExample(size)} TMT</span>
            </div>
          ))}
        </div>
      </div>

      {/* Surcharges */}
      {[
        { key: 'shapes',      label: P.modShapes,      field: 'price_modifier', icon: 'shape' },
        { key: 'fillings',    label: P.modFillings,    field: 'price_modifier', icon: 'layers' },
        { key: 'creams',      label: P.modCreams,      field: 'price_modifier', icon: 'cream' },
        { key: 'decorations', label: P.modDecorations, field: 'price',          icon: 'berry' },
      ].map(({ key, label, field, icon }) => (
        <div className={styles.card} key={key}>
          <div className={styles.cardTitle}><Icon name={icon} size={18} /> {label}</div>
          <p className={styles.cardDesc}>{P.extraDesc}</p>
          <div className={styles.table}>
            <div className={styles.tableHead}>
              <span>{P.name}</span>
              <span>{P.extraPrice}</span>
            </div>
            {menu[key]?.length === 0 && (
              <div className={styles.emptyRow}>{P.noItems}</div>
            )}
            {menu[key]?.map(item => (
              <div key={item.id} className={`${styles.tableRow} ${!item.is_active ? styles.rowDisabled : ''}`}>
                <span className={styles.itemName}>{item.name || `${item.weight_kg} ${kg}`}</span>
                <div className={styles.priceInputGroup}>
                  <input
                    className="form-input"
                    type="number" min="0" step="0.5"
                    style={{ width: 90, paddingLeft: 22 }}
                    aria-label={`${label}: ${item.name}`}
                    value={item[field] ?? 0}
                    onChange={e => setMenu(prev => ({
                      ...prev,
                      [key]: prev[key].map(i => i.id === item.id ? { ...i, [field]: e.target.value } : i),
                    }))}
                    onBlur={e => updateItemPrice(key, item.id, field, e.target.value)}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
