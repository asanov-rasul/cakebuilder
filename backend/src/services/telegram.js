// New-order messages to shop owners through one platform Telegram bot.
//
// Setup (optional; without it everything else works and nothing is sent):
//   TELEGRAM_BOT_TOKEN     token from @BotFather
//   TELEGRAM_BOT_USERNAME  the bot's username, without "@"
//
// Linking: the dashboard asks for a one-time code and opens
// t.me/<bot>?start=<code>. The owner presses "Start"; the bot receives
// "/start <code>" (read here by long polling, so no public webhook URL is
// needed) and stores that chat for the shop.
const crypto = require('crypto');

const token = () => process.env.TELEGRAM_BOT_TOKEN || '';
const username = () => (process.env.TELEGRAM_BOT_USERNAME || '').replace(/^@/, '');
const enabled = () => Boolean(token() && username());

async function api(method, body, { signal } = {}) {
  const r = await fetch(`https://api.telegram.org/bot${token()}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const data = await r.json().catch(() => ({}));
  if (!data.ok) throw new Error(`Telegram ${method}: ${data.description || r.status}`);
  return data.result;
}

const escapeHtml = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const money = (n) => `${Number(n || 0).toFixed(2)} TMT`;

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

// "11 декабря 2026, пт". pg returns a DATE column as a Date at local
// midnight, so its local parts are the stored day; a "YYYY-MM-DD" string
// works too.
function formatDay(value) {
  if (!value) return '—';
  let y, m, d;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '—';
    [y, m, d] = [value.getFullYear(), value.getMonth(), value.getDate()];
  } else {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
    if (!match) return String(value);
    [y, m, d] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  }
  return `${d} ${MONTHS[m]} ${y}, ${WEEKDAYS[new Date(y, m, d).getDay()]}`;
}

// Plain summary of an order, in Russian (the owners' working language).
function orderMessage(order, { dashboardUrl } = {}) {
  const c = order.cake_config || {};
  const lines = [
    `🎂 <b>Новый заказ #${escapeHtml(order.order_number)}</b>`,
    '',
    `👤 ${escapeHtml(order.customer_name)}, ${escapeHtml(order.customer_phone)}`,
    `📅 ${escapeHtml(formatDay(order.delivery_date))}${order.delivery_time ? ` ${escapeHtml(String(order.delivery_time).slice(0, 5))}` : ''}`
      + (order.fulfillment === 'delivery' ? ` · доставка: ${escapeHtml(order.delivery_address)}` : ' · самовывоз'),
    '',
    [c.shape, c.size_kg && `${c.size_kg} кг`, c.filling, c.cream].filter(Boolean).map(escapeHtml).join(' · '),
  ];
  if (c.decorations?.length) lines.push(`Украшения: ${c.decorations.map(escapeHtml).join(', ')}`);
  if (order.cake_text) lines.push(`Надпись: «${escapeHtml(order.cake_text)}»`);
  if (order.comment) lines.push(`Пожелания: ${escapeHtml(order.comment)}`);
  lines.push('', `💰 ${money(order.total_price)}`);
  if (dashboardUrl) lines.push('', `<a href="${escapeHtml(dashboardUrl)}">Открыть в кабинете</a>`);
  return lines.join('\n');
}

// Fire and forget: a Telegram outage must never fail an order.
function notifyNewOrder(shop, order) {
  if (!enabled() || !shop.telegram_chat_id) return;
  const base = (process.env.PUBLIC_APP_URL || '').replace(/\/$/, '');
  const dashboardUrl = base ? `${base}/dashboard/orders?open=${order.id}` : null;
  api('sendMessage', {
    chat_id: shop.telegram_chat_id,
    text: orderMessage(order, { dashboardUrl }),
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  }).catch((err) => console.error(err.message));
}

const newLinkCode = () => crypto.randomBytes(12).toString('base64url');
const linkUrl = (code) => `https://t.me/${username()}?start=${code}`;

// Reads "/start <code>" messages and links the chat to the shop that asked
// for that code. Runs for the life of the process.
function startPolling(db) {
  if (!enabled()) return null;
  let offset = 0;
  let stopped = false;
  const controller = new AbortController();
  const loop = async () => {
    while (!stopped) {
      try {
        const updates = await api('getUpdates', { offset, timeout: 50, allowed_updates: ['message'] }, { signal: controller.signal });
        for (const u of updates) {
          offset = u.update_id + 1;
          const text = u.message?.text || '';
          const m = text.match(/^\/start\s+([A-Za-z0-9_-]{8,32})$/);
          if (!m) continue;
          const chatId = String(u.message.chat.id);
          const r = await db.query(
            'UPDATE shops SET telegram_chat_id=$1, telegram_link_code=NULL WHERE telegram_link_code=$2 AND deleted_at IS NULL RETURNING name',
            [chatId, m[1]]
          );
          const reply = r.rows.length
            ? `Готово! Сюда будут приходить новые заказы магазина «${r.rows[0].name}».`
            : 'Ссылка устарела. Откройте её заново в кабинете CakeBuilder.';
          await api('sendMessage', { chat_id: chatId, text: reply }).catch(() => {});
        }
      } catch (err) {
        if (stopped) return;
        console.error(err.message);
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
  };
  loop();
  return () => { stopped = true; controller.abort(); };
}

module.exports = { enabled, notifyNewOrder, orderMessage, newLinkCode, linkUrl, startPolling };
