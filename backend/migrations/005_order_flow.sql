-- 005: complete order flow.
--  * shop rules: lead time, orders per day, pickup/delivery;
--  * order fields for them, a public tracking token and a status history;
--  * a "ready" status between "in progress" and "completed";
--  * Telegram notifications for the owner;
--  * daily storefront counters for the funnel in the dashboard.

-- -- Shop rules ------------------------------------------------------------
ALTER TABLE shops ADD COLUMN IF NOT EXISTS min_lead_days INTEGER NOT NULL DEFAULT 1;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS max_orders_per_day INTEGER;          -- NULL = no limit
ALTER TABLE shops ADD COLUMN IF NOT EXISTS pickup_enabled BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS delivery_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS delivery_fee DECIMAL(10,2) NOT NULL DEFAULT 0;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS telegram_chat_id VARCHAR(64);
ALTER TABLE shops ADD COLUMN IF NOT EXISTS telegram_link_code VARCHAR(32);

ALTER TABLE shops ADD CONSTRAINT shops_lead_days_range   CHECK (min_lead_days BETWEEN 0 AND 60) NOT VALID;
ALTER TABLE shops ADD CONSTRAINT shops_per_day_pos       CHECK (max_orders_per_day IS NULL OR max_orders_per_day > 0) NOT VALID;
ALTER TABLE shops ADD CONSTRAINT shops_delivery_fee_nonneg CHECK (delivery_fee >= 0) NOT VALID;

-- -- Orders ----------------------------------------------------------------
ALTER TABLE orders ADD COLUMN IF NOT EXISTS fulfillment VARCHAR(10) NOT NULL DEFAULT 'pickup';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_address TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_fee DECIMAL(10,2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_token VARCHAR(40);
ALTER TABLE orders ADD CONSTRAINT orders_fulfillment_check CHECK (fulfillment IN ('pickup', 'delivery')) NOT VALID;

-- Old orders get a token too, so the owner can share their status page.
UPDATE orders SET tracking_token = md5(random()::text || id::text || clock_timestamp()::text)
 WHERE tracking_token IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS orders_tracking_token_key ON orders (tracking_token);
CREATE INDEX IF NOT EXISTS orders_shop_delivery_date_idx ON orders (shop_id, delivery_date) WHERE status <> 'cancelled';

-- New status "ready": baked and waiting for pickup or delivery.
DO $$
DECLARE c text;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
            WHERE conrelid = 'orders'::regclass AND contype = 'c'
              AND pg_get_constraintdef(oid) LIKE '%status%' AND pg_get_constraintdef(oid) LIKE '%in_progress%'
  LOOP
    EXECUTE format('ALTER TABLE orders DROP CONSTRAINT %I', c);
  END LOOP;
END $$;
ALTER TABLE orders ADD CONSTRAINT orders_status_check
  CHECK (status IN ('new', 'accepted', 'in_progress', 'ready', 'completed', 'cancelled'));

-- Status history for the customer's tracking page.
CREATE TABLE IF NOT EXISTS order_events (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status VARCHAR(20) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS order_events_order_idx ON order_events (order_id, created_at);
INSERT INTO order_events (order_id, status, created_at)
  SELECT id, 'new', created_at FROM orders o
   WHERE NOT EXISTS (SELECT 1 FROM order_events e WHERE e.order_id = o.id);

-- -- Storefront counters (one row per shop, day and event) -----------------
CREATE TABLE IF NOT EXISTS shop_daily_stats (
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  day DATE NOT NULL,
  event VARCHAR(20) NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (shop_id, day, event)
);
