const { test } = require('node:test');
const assert = require('node:assert/strict');
const { orderMessage } = require('../src/services/telegram');

test('telegram order message escapes customer input', () => {
  const text = orderMessage({
    order_number: 'CB-AAAA2222', customer_name: '<b>Ann</b>', customer_phone: '+993 61 1',
    delivery_date: '2026-12-20', delivery_time: '15:00:00', fulfillment: 'delivery', delivery_address: 'A & B',
    cake_config: { shape: 'Круглый', size_kg: 2, filling: 'Ваниль', cream: 'Крем', decorations: ['Ягоды'] },
    cake_text: 'С днём рождения', total_price: '120',
  }, { dashboardUrl: 'https://x.test/dashboard/orders?open=1' });
  assert.match(text, /&lt;b&gt;Ann&lt;\/b&gt;/);
  assert.match(text, /A &amp; B/);
  assert.match(text, /2026-12-20 15:00/);
  assert.match(text, /href="https:\/\/x\.test\/dashboard\/orders\?open=1"/);
});
