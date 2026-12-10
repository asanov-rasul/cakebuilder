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
  assert.match(text, /20 декабря 2026, вс 15:00/);
  assert.match(text, /href="https:\/\/x\.test\/dashboard\/orders\?open=1"/);
});

test('telegram order message formats a DATE column the way pg returns it', () => {
  // node-postgres turns a DATE into a Date at local midnight.
  const text = orderMessage({
    order_number: 'CB-BBBB3333', customer_name: 'Ann', customer_phone: '1',
    delivery_date: new Date(2026, 11, 11), fulfillment: 'pickup',
    cake_config: {}, total_price: '82',
  });
  assert.match(text, /📅 11 декабря 2026, пт · самовывоз/);
  assert.doesNotMatch(text, /Fri|GMT/);
});
