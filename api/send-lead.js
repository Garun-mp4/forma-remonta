'use strict';

const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 5;
const MAX_BODY_BYTES = 24_000;
const MAX_FIELD_LENGTH = 1_200;

const rateStore = globalThis.__formaRateStore || new Map();
globalThis.__formaRateStore = rateStore;

const escapeHtml = (value = '') => String(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#039;');

const cleanText = (value, max = MAX_FIELD_LENGTH) => String(value ?? '')
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
  .trim()
  .slice(0, max);

const getIp = (req) => cleanText(
  String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0],
  100,
);

const isRateLimited = (ip) => {
  const now = Date.now();
  const recent = (rateStore.get(ip) || []).filter((timestamp) => now - timestamp < RATE_WINDOW_MS);
  recent.push(now);
  rateStore.set(ip, recent);

  if (rateStore.size > 1_000) {
    for (const [key, timestamps] of rateStore.entries()) {
      if (!timestamps.some((timestamp) => now - timestamp < RATE_WINDOW_MS)) rateStore.delete(key);
    }
  }

  return recent.length > RATE_LIMIT;
};

const normalizePayload = (body) => {
  const payload = {};
  for (const [key, value] of Object.entries(body || {})) {
    if (key === 'utm' && value && typeof value === 'object') {
      payload.utm = Object.fromEntries(Object.entries(value).map(([utmKey, utmValue]) => [cleanText(utmKey, 40), cleanText(utmValue, 300)]));
    } else if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      payload[cleanText(key, 60)] = typeof value === 'boolean' ? value : cleanText(value);
    }
  }
  return payload;
};

const validate = (payload) => {
  const errors = [];
  if (payload.website) errors.push('spam');
  if (!payload.name || payload.name.length < 2) errors.push('name');
  if (!payload.phone || payload.phone.replace(/\D/g, '').length < 10) errors.push('phone');
  if (!payload.consent) errors.push('consent');
  if (!payload.formName) errors.push('formName');
  return errors;
};

const labelMap = {
  formName: 'Форма',
  name: 'Имя',
  phone: 'Телефон',
  messenger: 'Telegram / WhatsApp',
  contactMethod: 'Способ связи',
  objectType: 'Тип объекта',
  area: 'Площадь',
  areaRange: 'Диапазон площади',
  repairType: 'Вид ремонта',
  designProject: 'Дизайн-проект',
  startDate: 'Планируемый старт',
  budget: 'Бюджет',
  comment: 'Комментарий',
  submittedAt: 'Дата и время',
  pageUrl: 'Страница',
  userTimezone: 'Часовой пояс',
};

const buildTelegramMessage = (payload) => {
  const rows = ['<b>Новая заявка — FORMA РЕМОНТА</b>', ''];
  const orderedKeys = [
    'formName', 'name', 'phone', 'messenger', 'contactMethod', 'objectType', 'area',
    'areaRange', 'repairType', 'designProject', 'startDate', 'budget', 'comment',
    'submittedAt', 'pageUrl', 'userTimezone',
  ];

  for (const key of orderedKeys) {
    const value = payload[key];
    if (value === undefined || value === null || value === '') continue;
    const suffix = key === 'area' ? ' м²' : '';
    rows.push(`<b>${escapeHtml(labelMap[key] || key)}:</b> ${escapeHtml(value)}${suffix}`);
  }

  const utmRows = Object.entries(payload.utm || {}).filter(([, value]) => value);
  if (utmRows.length) {
    rows.push('', '<b>UTM и рекламные метки</b>');
    utmRows.forEach(([key, value]) => rows.push(`<b>${escapeHtml(key)}:</b> ${escapeHtml(value)}`));
  }
  return rows.join('\n').slice(0, 4_000);
};

const sendTelegram = async (message) => {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return { sent: false, skipped: true };

  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text: message, parse_mode: 'HTML', disable_web_page_preview: true }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error('Telegram delivery failed');
  return { sent: true };
};

const sendEmail = async (payload) => {
  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.FORM_EMAIL;
  const from = process.env.FROM_EMAIL || 'FORMA РЕМОНТА <onboarding@resend.dev>';
  if (!apiKey || !to) return { sent: false, skipped: true };

  const rows = Object.entries(payload)
    .filter(([key, value]) => key !== 'website' && key !== 'consent' && key !== 'utm' && value !== '')
    .map(([key, value]) => `<tr><td style="padding:8px;border-bottom:1px solid #ddd"><b>${escapeHtml(labelMap[key] || key)}</b></td><td style="padding:8px;border-bottom:1px solid #ddd">${escapeHtml(value)}</td></tr>`)
    .join('');
  const utm = Object.entries(payload.utm || {})
    .filter(([, value]) => value)
    .map(([key, value]) => `<tr><td style="padding:8px;border-bottom:1px solid #ddd"><b>${escapeHtml(key)}</b></td><td style="padding:8px;border-bottom:1px solid #ddd">${escapeHtml(value)}</td></tr>`)
    .join('');

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from,
      to: [to],
      subject: `Новая заявка: ${payload.formName || 'форма сайта'}`,
      html: `<h2>Новая заявка — FORMA РЕМОНТА</h2><table style="border-collapse:collapse;width:100%">${rows}${utm}</table>`,
    }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error('Email delivery failed');
  return { sent: true };
};

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, message: 'Разрешён только POST-запрос.' });
  }

  const contentLength = Number(req.headers['content-length'] || 0);
  if (contentLength > MAX_BODY_BYTES) return res.status(413).json({ ok: false, message: 'Слишком большой запрос.' });

  const ip = getIp(req);
  if (isRateLimited(ip)) return res.status(429).json({ ok: false, message: 'Слишком много запросов. Попробуйте через минуту.' });

  const payload = normalizePayload(req.body);
  const errors = validate(payload);
  if (errors.includes('spam')) return res.status(200).json({ ok: true, message: 'Спасибо! Заявка отправлена.' });
  if (errors.length) return res.status(400).json({ ok: false, message: 'Проверьте имя, телефон и согласие на обработку данных.' });

  try {
    const message = buildTelegramMessage(payload);
    const results = await Promise.allSettled([sendTelegram(message), sendEmail(payload)]);
    const delivered = results.some((result) => result.status === 'fulfilled' && result.value.sent);
    const configured = results.some((result) => result.status === 'fulfilled' && !result.value.skipped)
      || results.some((result) => result.status === 'rejected');

    if (!configured) return res.status(503).json({ ok: false, message: 'Канал получения заявок ещё не настроен.' });
    if (!delivered) return res.status(502).json({ ok: false, message: 'Не удалось доставить заявку. Попробуйте ещё раз.' });

    return res.status(200).json({ ok: true, message: 'Спасибо! Заявка отправлена. Специалист свяжется с вами в рабочее время.' });
  } catch (_error) {
    return res.status(500).json({ ok: false, message: 'Временная ошибка обработки заявки.' });
  }
};
