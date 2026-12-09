const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const db = require('../db');
const { ownerOnly } = require('../middleware/auth');
const { priceOrder } = require('../services/pricing');
const { shopClosedReason, planUsage, shopToday, addDays, TIME_ZONE } = require('../services/shops');
const { notifyNewOrder } = require('../services/telegram');
const { v, handle } = require('../validate');

const STATUSES = ['new', 'accepted', 'in_progress', 'ready', 'completed', 'cancelled'];

// Which statuses an order may move to from each status. Completed and
// cancelled are final: a mis-click must not reopen a delivered order.
const NEXT = {
  new:         ['accepted', 'in_progress', 'ready', 'completed', 'cancelled'],
  accepted:    ['in_progress', 'ready', 'completed', 'cancelled'],
  in_progress: ['ready', 'completed', 'cancelled'],
  ready:       ['completed', 'cancelled'],
  completed:   [],
  cancelled:   [],
};

// CB- + 8 random base32 characters: ~10^12 combinations, no time-based
// collisions. Still retried on the (unlikely) UNIQUE violation.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function generateOrderNumber() {
  const bytes = crypto.randomBytes(8);
  let s = '';
  for (const b of bytes) s += ALPHABET[b % ALPHABET.length];
  return `CB-${s}`;
}
// Secret part of the customer's status link (128 bits).
const trackingToken = () => crypto.randomBytes(16).toString('base64url');
const TOKEN_RE = /^[A-Za-z0-9_-]{16,40}$/;

const round2 = (n) => Math.round(n * 100) / 100;

// Records a status in the order's history (once per status).
const logStatus = (client, orderId, status) => client.query(
  `INSERT INTO order_events (order_id, status)
   SELECT $1::int, $2::varchar WHERE NOT EXISTS (SELECT 1 FROM order_events WHERE order_id=$1::int AND status=$2::varchar)`,
  [orderId, status]
);

// ── IMPORTANT: specific paths BEFORE /:id to avoid conflicts ──

// GET /api/orders/shop/stats — dashboard stats
router.get('/shop/stats', ownerOnly, handle(async (req, res) => {
  const shopId = req.shop.id;
  const [total, statusBreakdown, revenue, recent, usage] = await Promise.all([
    db.query('SELECT COUNT(*) FROM orders WHERE shop_id=$1', [shopId]),
    db.query('SELECT status, COUNT(*) as count FROM orders WHERE shop_id=$1 GROUP BY status', [shopId]),
    db.query(
      `SELECT COALESCE(SUM(total_price),0) as total,
              COALESCE(SUM(CASE WHEN created_at >= NOW()-INTERVAL '30 days' THEN total_price ELSE 0 END),0) as last_30
       FROM orders WHERE shop_id=$1 AND status != 'cancelled'`,
      [shopId]
    ),
    db.query('SELECT * FROM orders WHERE shop_id=$1 ORDER BY created_at DESC LIMIT 5', [shopId]),
    planUsage(db, req.shop),
  ]);

  res.json({
    total_orders: parseInt(total.rows[0].count, 10),
    status_breakdown: statusBreakdown.rows,
    total_revenue: parseFloat(revenue.rows[0].total),
    revenue_last_30: parseFloat(revenue.rows[0].last_30),
    recent_orders: recent.rows,
    plan_usage: usage,
  });
}));

// GET /api/orders/shop/analytics?days=30 — storefront funnel, average order
// and what customers choose, for the last 7, 30 or 90 days.
router.get('/shop/analytics', ownerOnly, handle(async (req, res) => {
  const days = Number(v.oneOf(req.query.days ?? '30', 'days', ['7', '30', '90']));
  const shopId = req.shop.id;
  const today = await shopToday(db);
  const from = addDays(today, -(days - 1));
  // Orders are bucketed by their day in the shop's time zone.
  const orderDay = `(created_at AT TIME ZONE '${TIME_ZONE.replace(/'/g, '')}')::date`;
  const inRange = `shop_id=$1 AND ${orderDay} BETWEEN $2::date AND $3::date`;

  const [events, orders, money, fillings, creams, decorations, daily] = await Promise.all([
    db.query(`SELECT event, SUM(count)::int AS n FROM shop_daily_stats WHERE shop_id=$1 AND day BETWEEN $2::date AND $3::date GROUP BY event`, [shopId, from, today]),
    db.query(`SELECT COUNT(*)::int AS n FROM orders WHERE ${inRange}`, [shopId, from, today]),
    db.query(`SELECT COALESCE(AVG(total_price),0)::float AS avg, COALESCE(SUM(total_price),0)::float AS sum, COUNT(*)::int AS n
              FROM orders WHERE ${inRange} AND status <> 'cancelled'`, [shopId, from, today]),
    db.query(`SELECT cake_filling AS name, COUNT(*)::int AS n FROM orders WHERE ${inRange} AND cake_filling IS NOT NULL AND status <> 'cancelled'
              GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 5`, [shopId, from, today]),
    db.query(`SELECT cake_cream AS name, COUNT(*)::int AS n FROM orders WHERE ${inRange} AND cake_cream IS NOT NULL AND status <> 'cancelled'
              GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 5`, [shopId, from, today]),
    db.query(`SELECT d AS name, COUNT(*)::int AS n FROM orders, unnest(cake_decorations) AS d WHERE ${inRange} AND status <> 'cancelled'
              GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 5`, [shopId, from, today]),
    db.query(
      `SELECT to_char(g.day, 'YYYY-MM-DD') AS day,
              COALESCE((SELECT count FROM shop_daily_stats s WHERE s.shop_id=$1 AND s.day=g.day AND s.event='view'), 0)::int AS views,
              (SELECT COUNT(*) FROM orders o WHERE o.shop_id=$1 AND (o.created_at AT TIME ZONE '${TIME_ZONE.replace(/'/g, '')}')::date = g.day)::int AS orders
         FROM generate_series($2::date, $3::date, INTERVAL '1 day') AS g(day) ORDER BY g.day`,
      [shopId, from, today]
    ),
  ]);

  const ev = Object.fromEntries(events.rows.map((r) => [r.event, r.n]));
  res.json({
    days, from, to: today,
    funnel: { views: ev.view || 0, started: ev.start || 0, checkout: ev.checkout || 0, orders: orders.rows[0].n },
    average_order: round2(money.rows[0].avg),
    revenue: round2(money.rows[0].sum),
    paid_orders: money.rows[0].n,
    popular: { fillings: fillings.rows, creams: creams.rows, decorations: decorations.rows },
    daily: daily.rows,
  });
}));

// GET /api/orders/shop — shop owner sees their orders
router.get('/shop', ownerOnly, handle(async (req, res) => {
  const { page, limit, offset } = v.page(req.query, { defaultLimit: 20, maxLimit: 100 });
  const status = v.oneOf(req.query.status, 'status', STATUSES, { optional: true });

  const where = status ? 'shop_id=$1 AND status=$2' : 'shop_id=$1';
  const params = status ? [req.shop.id, status] : [req.shop.id];
  const [result, countRes] = await Promise.all([
    db.query(
      `SELECT * FROM orders WHERE ${where} ORDER BY created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset]
    ),
    db.query(`SELECT COUNT(*) FROM orders WHERE ${where}`, params),
  ]);

  res.json({ orders: result.rows, total: parseInt(countRes.rows[0].count, 10), page, limit });
}));

// GET /api/orders/shop/:id — one order with its history (order card).
router.get('/shop/:id', ownerOnly, handle(async (req, res) => {
  const id = v.id(req.params.id, 'order');
  const r = await db.query('SELECT * FROM orders WHERE id=$1 AND shop_id=$2', [id, req.shop.id]);
  if (!r.rows.length) return res.status(404).json({ error: 'Order not found' });
  const events = await db.query('SELECT status, created_at FROM order_events WHERE order_id=$1 ORDER BY created_at, id', [id]);
  res.json({ ...r.rows[0], events: events.rows });
}));

// GET /api/orders/track/:token — public status page for the customer.
// Only what the customer already knows about their own order.
router.get('/track/:token', handle(async (req, res) => {
  const token = String(req.params.token);
  if (!TOKEN_RE.test(token)) return res.status(404).json({ error: 'Order not found' });
  const r = await db.query(
    `SELECT o.id, o.order_number, o.status, o.customer_name, o.cake_config, o.cake_text,
            o.total_price, o.delivery_fee,
            o.delivery_date, o.delivery_time, o.fulfillment, o.delivery_address, o.created_at,
            s.name AS shop_name, s.slug AS shop_slug, s.phone AS shop_phone, s.address AS shop_address
       FROM orders o JOIN shops s ON s.id = o.shop_id
      WHERE o.tracking_token = $1`,
    [token]
  );
  if (!r.rows.length) return res.status(404).json({ error: 'Order not found' });
  const { id, ...order } = r.rows[0];
  const events = await db.query('SELECT status, created_at FROM order_events WHERE order_id=$1 ORDER BY created_at, id', [id]);
  res.set('Cache-Control', 'no-store');
  res.json({ ...order, events: events.rows });
}));

// POST /api/orders — create order (public, no auth).
// The browser sends option ids; names and the total are taken from the
// shop's menu on the server (services/pricing.js).
const PHONE_RE = /^[+\d][\d\s()-]{4,30}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}(:\d{2})?$/;

const str = (val) => (typeof val === 'string' ? val.trim() : '');

router.post('/', handle(async (req, res) => {
  const body = req.body || {};

  // Honeypot: a hidden field real customers never fill in.
  if (str(body.website)) return res.status(400).json({ error: 'Invalid request' });

  const shopId = v.id(body.shop_id, 'shop');
  const customer_name = str(body.customer_name);
  const customer_phone = str(body.customer_phone);
  const cake_text = str(body.cake_text);
  const comment = str(body.comment);
  const delivery_date = str(body.delivery_date);
  const delivery_time = str(body.delivery_time);
  const fulfillment = body.fulfillment === 'delivery' ? 'delivery' : 'pickup';
  const delivery_address = str(body.delivery_address);

  if (!customer_name || customer_name.length > 100) return res.status(400).json({ error: 'Please enter your name (up to 100 characters)' });
  if (!PHONE_RE.test(customer_phone)) return res.status(400).json({ error: 'Please enter a valid phone number' });
  if (cake_text.length > 100) return res.status(400).json({ error: 'Cake text is too long' });
  if (comment.length > 2000) return res.status(400).json({ error: 'Comment is too long' });
  if (!delivery_date) return res.status(400).json({ error: 'Please choose a date' });
  if (!DATE_RE.test(delivery_date) || Number.isNaN(new Date(`${delivery_date}T00:00:00Z`).getTime())) {
    return res.status(400).json({ error: 'Invalid delivery date' });
  }
  if (delivery_time && !TIME_RE.test(delivery_time)) return res.status(400).json({ error: 'Invalid delivery time' });
  if (fulfillment === 'delivery' && (!delivery_address || delivery_address.length > 500)) {
    return res.status(400).json({ error: 'Please enter the delivery address' });
  }

  const shopRes = await db.query('SELECT * FROM shops WHERE id=$1 AND deleted_at IS NULL', [shopId]);
  if (!shopRes.rows.length) return res.status(404).json({ error: 'Shop not found' });
  const shop = shopRes.rows[0];

  // Same rule as the storefront (GET /shops/:slug/config).
  const closed = shopClosedReason(shop);
  if (closed) return res.status(403).json({ error: closed });

  // The cake needs time: no earlier than today + the shop's lead days, and
  // not more than a year ahead.
  const today = await shopToday(db);
  const earliest = addDays(today, shop.min_lead_days ?? 1);
  if (delivery_date < earliest || delivery_date > addDays(today, 366)) {
    return res.status(400).json({ error: 'Invalid delivery date', earliest });
  }

  const deliveryOn = shop.delivery_enabled === true;
  const pickupOn = shop.pickup_enabled !== false || !deliveryOn;
  if ((fulfillment === 'delivery' && !deliveryOn) || (fulfillment === 'pickup' && !pickupOn)) {
    return res.status(400).json({ error: 'This way of getting the cake is not available' });
  }

  const priced = await priceOrder(db, shop, {
    shape_id: body.shape_id,
    size_id: body.size_id,
    filling_id: body.filling_id,
    cream_id: body.cream_id,
    decoration_ids: body.decoration_ids,
  });

  // If the customer saw a different total (the shop changed its prices
  // while they were building the cake), ask them to review it. The total
  // compared is the cake's; delivery is added below.
  if (body.total_price !== undefined && body.total_price !== null) {
    const seen = Number(body.total_price);
    if (!Number.isFinite(seen) || Math.abs(seen - priced.total) > 0.005) {
      return res.status(409).json({ error: 'Prices have changed, please review your order', total_price: priced.total });
    }
  }

  const deliveryFee = fulfillment === 'delivery' ? round2(Number(shop.delivery_fee) || 0) : 0;
  const total = round2(priced.total + deliveryFee);

  const decorationNames = priced.decorations.map(d => d.name);
  const cake_config = {
    shape: priced.shape?.name ?? null,
    size_kg: priced.size.weight_kg,
    filling: priced.filling?.name ?? null,
    cream: priced.cream?.name ?? null,
    decorations: decorationNames,
    text: cake_text,
    // Everything the 3D renderer needs to redraw this exact cake for the
    // order card, even after the menu has changed.
    render: {
      shape: priced.shape ? { slug: priced.shape.slug, name: priced.shape.name } : null,
      size: { weight_kg: Number(priced.size.weight_kg) },
      filling: priced.filling ? { name: priced.filling.name, color: priced.filling.color || null } : null,
      cream: priced.cream ? { name: priced.cream.name, color: priced.cream.color || null } : null,
      decorations: priced.decorations.map(d => ({ id: d.id, name: d.name })),
    },
  };
  const values = [
    shop.id, customer_name, customer_phone,
    cake_config.shape, cake_config.size_kg, cake_config.filling, cake_config.cream,
    decorationNames, cake_text || null, JSON.stringify(cake_config), total,
    JSON.stringify({ ...priced.breakdown, delivery_fee: deliveryFee }),
    delivery_date, delivery_time || null, comment || null,
    fulfillment, fulfillment === 'delivery' ? delivery_address : null, deliveryFee,
  ];

  const LIMIT_REACHED = 'This shop cannot accept more online orders this month, please call the shop';
  const DAY_FULL = 'This day is fully booked, please choose another date';
  for (let attempt = 0; ; attempt++) {
    try {
      // The plan limit (e.g. Starter: 100 orders per calendar month) and the
      // shop's orders-per-day limit are checked and the order inserted under
      // a per-shop lock, so two simultaneous orders cannot both take the
      // last free slot.
      const created = await db.withTransaction(async (client) => {
        await client.query('SELECT pg_advisory_xact_lock($1, $2)', [7301, shop.id]);
        const usage = await planUsage(client, shop);
        if (usage.limit !== null && usage.used >= usage.limit) return 'limit';
        if (shop.max_orders_per_day) {
          const sameDay = await client.query(
            "SELECT COUNT(*)::int AS c FROM orders WHERE shop_id=$1 AND delivery_date=$2 AND status <> 'cancelled'",
            [shop.id, delivery_date]
          );
          if (sameDay.rows[0].c >= shop.max_orders_per_day) return 'day_full';
        }
        const result = await client.query(
        `INSERT INTO orders (
          shop_id, customer_name, customer_phone,
          cake_shape, cake_size_kg, cake_filling, cake_cream,
          cake_decorations, cake_text, cake_config, total_price, price_breakdown,
          delivery_date, delivery_time, comment,
          fulfillment, delivery_address, delivery_fee,
          order_number, tracking_token
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING *`,
        [...values, generateOrderNumber(), trackingToken()]
        );
        await logStatus(client, result.rows[0].id, 'new');
        return result.rows[0];
      });
      if (created === 'limit') return res.status(403).json({ error: LIMIT_REACHED });
      if (created === 'day_full') return res.status(409).json({ error: DAY_FULL, code: 'day_full' });
      notifyNewOrder(shop, created);
      return res.status(201).json(created);
    } catch (err) {
      if (err.code === '23505' && err.constraint === 'orders_order_number_key' && attempt < 3) continue;
      throw err;
    }
  }
}));

// PATCH /api/orders/:id/status — update order status
router.patch('/:id/status', ownerOnly, handle(async (req, res) => {
  const id = v.id(req.params.id, 'order');
  const status = v.oneOf(req.body?.status, 'status', STATUSES);
  const from = Object.keys(NEXT).filter(s => s === status || NEXT[s].includes(status));
  const result = await db.query(
    'UPDATE orders SET status=$1 WHERE id=$2 AND shop_id=$3 AND status = ANY($4) RETURNING *',
    [status, id, req.shop.id, from]
  );
  if (result.rows.length) {
    await logStatus(db, id, status);
    return res.json(result.rows[0]);
  }
  const exists = await db.query('SELECT status FROM orders WHERE id=$1 AND shop_id=$2', [id, req.shop.id]);
  if (!exists.rows.length) return res.status(404).json({ error: 'Order not found' });
  res.status(409).json({ error: `An order that is ${exists.rows[0].status.replace('_', ' ')} cannot be changed to ${status.replace('_', ' ')}`, status: exists.rows[0].status });
}));

module.exports = router;
