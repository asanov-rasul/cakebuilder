import { create } from 'zustand';

const useCakeStore = create((set, get) => ({
  // Current step (1-6 = builder, 7 = order form)
  step: 1,
  totalSteps: 7,

  // Selections
  shape: null,
  size: null,
  filling: null,
  cream: null,
  decorations: [],
  cakeText: '',

  // Shop config
  shopConfig: null,

  setShopConfig: (config) => set({ shopConfig: config }),

  // Replaces the shop menu with a freshly loaded one (e.g. after the shop
  // changed its prices) and re-points the selections at the new items, so the
  // preview price is recomputed from current prices. Items the shop no longer
  // offers are dropped. Returns the first builder step that now needs a new
  // choice, or null.
  applyConfig: (config) => {
    const s = get();
    const byId = (list, item) => (item ? (list || []).find((o) => o.id === item.id) || null : null);
    const next = {
      shopConfig: config,
      shape: byId(config.shapes, s.shape),
      size: byId(config.sizes, s.size),
      filling: byId(config.fillings, s.filling),
      cream: byId(config.creams, s.cream),
      decorations: s.decorations.map((d) => byId(config.decorations, d)).filter(Boolean),
    };
    set(next);
    const lost = [
      [1, s.shape, next.shape], [2, s.size, next.size], [3, s.filling, next.filling],
      [4, s.cream, next.cream], [5, s.decorations.length, next.decorations.length === s.decorations.length],
    ].find(([, before, after]) => before && !after);
    return lost ? lost[0] : null;
  },

  setShape: (shape) => set({ shape }),
  setSize: (size) => set({ size }),
  setFilling: (filling) => set({ filling }),
  setCream: (cream) => set({ cream }),
  toggleDecoration: (decoration) => {
    const { decorations } = get();
    const exists = decorations.find((d) => d.id === decoration.id);
    if (exists) {
      set({ decorations: decorations.filter((d) => d.id !== decoration.id) });
    } else {
      set({ decorations: [...decorations, decoration] });
    }
  },
  setCakeText: (text) => set({ cakeText: text }),

  nextStep: () => set((s) => ({ step: Math.min(s.step + 1, s.totalSteps) })),
  prevStep: () => set((s) => ({ step: Math.max(s.step - 1, 1) })),
  goToStep: (step) => set({ step }),

  // Price calculation
  calculatePrice: () => {
    const { shape, size, filling, cream, decorations, shopConfig } = get();
    if (!shopConfig || !size) return 0;

    // Preview only: the server recomputes the total with the same formula
    // (backend/src/services/pricing.js) and rejects a mismatch.
    const basePrice = parseFloat(shopConfig.shop.price_per_kg_base) || 15;
    const sizeMultiplier = parseFloat(size.price_multiplier) || 1;
    let price = basePrice * parseFloat(size.weight_kg) * sizeMultiplier;

    if (shape) price += parseFloat(shape.price_modifier) || 0;
    if (filling) price += parseFloat(filling.price_modifier) || 0;
    if (cream) price += parseFloat(cream.price_modifier) || 0;
    decorations.forEach((d) => { price += parseFloat(d.price) || 0; });

    return Math.round(price * 100) / 100;
  },

  reset: () => set({
    step: 1,
    shape: null, size: null, filling: null,
    cream: null, decorations: [], cakeText: '',
  }),

  isStepComplete: (step) => {
    const { shape, size, filling, cream } = get();
    switch (step) {
      case 1: return !!shape;
      case 2: return !!size;
      case 3: return !!filling;
      case 4: return !!cream;
      case 5: return true; // decorations optional
      case 6: return true; // text optional
      default: return false;
    }
  },
}));

export default useCakeStore;
