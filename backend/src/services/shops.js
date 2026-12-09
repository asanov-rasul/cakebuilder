// Shop helpers shared by the auth, admin and order routes.

// Default menu for a freshly created shop. Runs on the caller's client so it
// can be part of the same transaction that creates the shop. Names match the
// pictures and 3D colours the storefront knows (it also understands the
// English names used by older shops).
async function seedDefaultMenu(client, shopId) {
  await client.query(`INSERT INTO shop_shapes (shop_id, name, slug, price_modifier, sort_order) VALUES
    ($1,'Круглый','round',0,1),($1,'Квадратный','square',2,2)`, [shopId]);
  await client.query(`INSERT INTO shop_sizes (shop_id, weight_kg, price_multiplier, sort_order) VALUES
    ($1,1,1.0,1),($1,2,1.9,2),($1,3,2.7,3)`, [shopId]);
  await client.query(`INSERT INTO shop_fillings (shop_id, name, price_modifier, sort_order) VALUES
    ($1,'Шоколад',3,1),($1,'Ваниль',0,2),($1,'Клубника',2,3),($1,'Красный бархат',4,4)`, [shopId]);
  await client.query(`INSERT INTO shop_creams (shop_id, name, price_modifier, sort_order) VALUES
    ($1,'Сливочный крем',0,1),($1,'Шоколадный крем',3,2),($1,'Ванильный крем',2,3)`, [shopId]);
  await client.query(`INSERT INTO shop_decorations (shop_id, name, price, sort_order) VALUES
    ($1,'Свежие фрукты',8,1),($1,'Ягоды',6,2),($1,'Шоколадные кусочки',5,3),($1,'Фигурки',15,4),
    ($1,'Макаруны',10,5),($1,'Безе',6,6),($1,'Цветы из крема',9,7),($1,'Мята',3,8),
    ($1,'Топпер с цифрой',7,9),($1,'Пищевое золото',12,10)`, [shopId]);
}

// Whether a shop may show its storefront and accept orders.
// `shop` needs is_active, subscription_status and trial_ends_at.
// Returns null when the shop is open, otherwise the error message to send.
function shopClosedReason(shop, now = new Date()) {
  if (!shop.is_active || shop.deleted_at) return 'Shop is inactive';
  if (shop.subscription_status === 'inactive' || shop.subscription_status === 'expired') {
    return 'Shop is inactive';
  }
  if (shop.subscription_status === 'trial' && shop.trial_ends_at && new Date(shop.trial_ends_at) < now) {
    return 'Shop subscription expired';
  }
  return null;
}

// Orders used this calendar month against the plan's max_orders
// (subscription_plans; NULL = unlimited). `db` is anything with .query.
async function planUsage(db, shop) {
  // Sequential: `db` may be a single transaction client.
  const plan = await db.query('SELECT max_orders FROM subscription_plans WHERE slug=$1', [shop.subscription_plan || 'starter']);
  const used = await db.query(
    "SELECT COUNT(*)::int AS c FROM orders WHERE shop_id=$1 AND created_at >= date_trunc('month', NOW())",
    [shop.id]
  );
  const limit = plan.rows[0]?.max_orders ?? null;
  return { plan: shop.subscription_plan || 'starter', used: used.rows[0].c, limit };
}

// The shop's "today" is taken in its time zone: a cake ordered at 00:30 in
// Ashgabat is for that day, whatever the server's clock says.
const TIME_ZONE = process.env.APP_TIMEZONE || 'Asia/Ashgabat';

async function shopToday(db) {
  const r = await db.query("SELECT to_char((NOW() AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS d", [TIME_ZONE]);
  return r.rows[0].d;
}

// YYYY-MM-DD plus n days (calendar arithmetic, no time zones involved).
function addDays(ymd, n) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Dates in the next few months that already have max_orders_per_day
// (cancelled orders do not count).
async function busyDates(db, shop, from) {
  if (!shop.max_orders_per_day) return [];
  const r = await db.query(
    `SELECT to_char(delivery_date, 'YYYY-MM-DD') AS d FROM orders
      WHERE shop_id=$1 AND status <> 'cancelled' AND delivery_date >= $2::date AND delivery_date < $2::date + 120
      GROUP BY delivery_date HAVING COUNT(*) >= $3 ORDER BY delivery_date`,
    [shop.id, from, shop.max_orders_per_day]
  );
  return r.rows.map((x) => x.d);
}

// What the storefront needs to know to take an order.
async function orderingRules(db, shop) {
  const today = await shopToday(db);
  return {
    today,
    min_lead_days: shop.min_lead_days ?? 1,
    busy_dates: await busyDates(db, shop, today),
    pickup_enabled: shop.pickup_enabled !== false || shop.delivery_enabled !== true,
    delivery_enabled: shop.delivery_enabled === true,
    delivery_fee: Number(shop.delivery_fee || 0),
    pickup_address: shop.address || null,
  };
}

// The owner's own shop row as sent to the dashboard (no link secrets).
function ownerShopView(row) {
  const { telegram_link_code, telegram_chat_id, ...rest } = row; // eslint-disable-line no-unused-vars
  return { ...rest, telegram_linked: Boolean(telegram_chat_id) };
}

module.exports = {
  seedDefaultMenu, shopClosedReason, planUsage,
  TIME_ZONE, shopToday, addDays, busyDates, orderingRules, ownerShopView,
};
