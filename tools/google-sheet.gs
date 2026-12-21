/**
 * Сервер тренажера на Google Apps Script (безкоштовно, без власного сервера):
 *  1) вхід за 4-значним кодом, що приходить на робочу пошту;
 *  2) запис сказаних і запропонованих питань у Google Таблицю.
 * Як підключити: docs/ВХІД_ЗА_КОДОМ.md (вхід) і docs/ГОЛОС_І_ТАБЛИЦЯ.md (питання).
 *
 * Аркуші таблиці (створюються самі):
 *  «Питання» — сказані і запропоновані питання;
 *  «Доступ»  — хто може входити (див. нижче);
 *  «Входи»   — журнал входів: час і пошта.
 *
 * Хто може входити — аркуш «Доступ», колонка A, по одному запису в рядку:
 *   @jysk.        — будь-яка пошта, домен якої починається з «jysk.» (jysk.com, jysk.com.ua, …)
 *   @jysk.com.ua  — тільки цей домен
 *   ivan@jysk.com — тільки ця адреса
 *   -petro@jysk.com — заборонити цю адресу (мінус на початку)
 * Порожній аркуш = дозволено будь-яку пошту @jysk.*
 */
const DEFAULT_ALLOW = ['@jysk.'];
const SENDER_NAME = 'Тренажер співбесід';
const CODE_TTL = 10 * 60;            // код діє 10 хвилин
const RESEND_AFTER = 60;             // повторний лист — не раніше ніж за хвилину
const MAX_TRIES = 5;                 // спроб ввести код
const MAX_CODES_PER_DAY = 10;        // листів на одну адресу за добу
const TOKEN_DAYS = 30;               // скільки днів телефон пам'ятає вхід (потім — новий код)

const COLUMNS = [
  ['ts', 'Час'], ['type', 'Тип'], ['candidate', 'Кандидат'], ['scenario', 'Сценарій'], ['stage', 'Етап'], ['step', 'Крок'],
  ['candidateSaid', 'Остання репліка кандидата'], ['said', 'Що сказав / запропонував керуючий'], ['matched', 'Зараховано як варіант'],
  ['matchedPoints', 'Бали варіанта'], ['score', 'Збіг (0–1)'], ['sure', 'Впевнено'], ['bestOption', 'Найкращий варіант кроку'],
  ['option1', 'Варіант 1'], ['option2', 'Варіант 2'], ['option3', 'Варіант 3'], ['comment', 'Чому краще'], ['role', 'Роль'],
  ['mode', 'Режим гри'], ['session', 'Сесія'], ['user', 'Хто (пошта)'],
];

function doPost(e) {
  let data = {};
  try { data = JSON.parse(e.postData.contents); } catch (err) { return json({ ok: false, error: 'bad_request' }); }
  try {
    if (data.action === 'send_code') return json(sendCode(data.email));
    if (data.action === 'verify') return json(verifyCode(data.email, data.code));
    if (data.action === 'check') return json(checkToken(data.token));
    return json(saveRows(data));
  } catch (err) {
    console.error(err);
    return json({ ok: false, error: 'server' });
  }
}

function doGet() {
  return json({ ok: true, service: SENDER_NAME });
}

// ---------- вхід ----------
function normEmail(s) {
  return String(s || '').trim().toLowerCase();
}

function isAllowed(email) {
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return false;
  const domain = email.split('@')[1];
  const sh = sheet_('Доступ');
  const rules = sh.getLastRow() ? sh.getRange(1, 1, sh.getLastRow(), 1).getValues().map((r) => normEmail(r[0])).filter(Boolean) : [];
  const list = rules.filter((r) => /^-?@|^-?[^@]+@/.test(r)); // лише схожі на пошту/домен — заголовки і примітки пропускаємо
  if (list.some((r) => r[0] === '-' && r.slice(1) === email)) return false;
  const allow = list.filter((r) => r[0] !== '-');
  return (allow.length ? allow : DEFAULT_ALLOW).some((r) => {
    if (r[0] !== '@') return r === email;
    const d = r.slice(1);
    return d.endsWith('.') ? domain.startsWith(d) : domain === d;
  });
}

function sendCode(rawEmail) {
  const email = normEmail(rawEmail);
  if (!isAllowed(email)) return { ok: false, error: 'not_allowed' };
  const cache = CacheService.getScriptCache();
  if (cache.get('wait:' + email)) return { ok: false, error: 'too_soon', wait: RESEND_AFTER };
  const day = Number(cache.get('day:' + email) || 0);
  if (day >= MAX_CODES_PER_DAY) return { ok: false, error: 'too_many' };
  if (MailApp.getRemainingDailyQuota() < 1) return { ok: false, error: 'quota' };

  const code = String(Math.floor(Math.random() * 10000)).padStart(4, '0');
  cache.put('code:' + email, JSON.stringify({ code: code, tries: 0 }), CODE_TTL);
  cache.put('wait:' + email, '1', RESEND_AFTER);
  cache.put('day:' + email, String(day + 1), 24 * 60 * 60);
  MailApp.sendEmail({
    to: email,
    name: SENDER_NAME,
    subject: 'Код для входу: ' + code,
    body: 'Ваш код для входу в Тренажер співбесід: ' + code + '\n\nКод діє 10 хвилин. Якщо ви не намагалися увійти — просто проігноруйте цей лист.',
    htmlBody: '<div style="font-family:Arial,sans-serif;font-size:15px;color:#1c2430">'
      + '<p>Ваш код для входу в <b>Тренажер співбесід</b>:</p>'
      + '<p style="font-size:32px;font-weight:bold;letter-spacing:8px;color:#0b3d6e;margin:16px 0">' + code + '</p>'
      + '<p style="color:#667085">Код діє 10 хвилин. Якщо ви не намагалися увійти — просто проігноруйте цей лист.</p></div>',
  });
  return { ok: true };
}

function verifyCode(rawEmail, rawCode) {
  const email = normEmail(rawEmail);
  const code = String(rawCode || '').replace(/\D/g, '');
  const cache = CacheService.getScriptCache();
  const saved = cache.get('code:' + email);
  if (!saved) return { ok: false, error: 'expired' };
  const s = JSON.parse(saved);
  if (s.code !== code) {
    s.tries++;
    if (s.tries >= MAX_TRIES) { cache.remove('code:' + email); return { ok: false, error: 'expired' }; }
    cache.put('code:' + email, JSON.stringify(s), CODE_TTL);
    return { ok: false, error: 'wrong_code', left: MAX_TRIES - s.tries };
  }
  cache.remove('code:' + email);
  if (!isAllowed(email)) return { ok: false, error: 'not_allowed' };
  const exp = Date.now() + TOKEN_DAYS * 24 * 60 * 60 * 1000;
  logLogin_(email);
  return { ok: true, token: makeToken_(email, exp), email: email, exp: exp };
}

function checkToken(token) {
  const t = readToken_(token);
  if (!t) return { ok: false, error: 'invalid' };
  if (!isAllowed(t.email)) return { ok: false, error: 'not_allowed' };
  return { ok: true, email: t.email, exp: t.exp };
}

// Токен = пошта|строк дії|підпис. Підписуємо секретом, який знає лише цей скрипт, тож підробити токен не можна.
function secret_() {
  const props = PropertiesService.getScriptProperties();
  let s = props.getProperty('TOKEN_SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('TOKEN_SECRET', s); }
  return s;
}
function sign_(text) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(text, secret_())).replace(/=+$/, '');
}
function makeToken_(email, exp) {
  const body = email + '|' + exp;
  return Utilities.base64EncodeWebSafe(body, Utilities.Charset.UTF_8).replace(/=+$/, '') + '.' + sign_(body);
}
function readToken_(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  let body;
  try { body = Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString(); } catch (err) { return null; }
  if (sign_(body) !== parts[1]) return null;
  const i = body.lastIndexOf('|');
  const email = body.slice(0, i), exp = Number(body.slice(i + 1));
  if (!email || !(exp > Date.now())) return null;
  return { email: email, exp: exp };
}

function logLogin_(email) {
  const sh = sheet_('Входи');
  if (sh.getLastRow() === 0) sh.appendRow(['Час', 'Пошта']);
  sh.appendRow([new Date(), email]);
}

// ---------- питання в таблицю ----------
function saveRows(data) {
  const t = readToken_(data.token);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = sheet_('Питання');
    if (sheet.getLastRow() === 0) sheet.appendRow(COLUMNS.map((c) => c[1]));
    const rows = (data.rows || []).slice(0, 300).map((r) => COLUMNS.map(([k]) => {
      const v = k === 'user' ? (t ? t.email : '') : r[k] == null ? '' : r[k];
      return String(v).slice(0, 2000).replace(/^[=+\-@]/, "'$&"); // захист від формул
    }));
    if (rows.length) sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, COLUMNS.length).setValues(rows);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

// ---------- службове ----------
function sheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(name) || ss.insertSheet(name);
}
function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Запустіть один раз вручну (кнопка «Виконати»), щоб Google попросив дозволи на пошту і таблицю,
// створив аркуші і надіслав вам пробний лист.
function setup() {
  sheet_('Питання'); sheet_('Входи');
  const access = sheet_('Доступ');
  if (access.getLastRow() === 0) {
    access.getRange(1, 1, 1, 2).setValues([['@jysk.', '← будь-яка пошта @jysk.*. Можна замінити на список адрес, по одній у рядку']]);
  }
  secret_();
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Тренажер: перевірка пошти', 'Якщо ви бачите цей лист — коди надсилатимуться з цієї скриньки.', { name: SENDER_NAME });
}
