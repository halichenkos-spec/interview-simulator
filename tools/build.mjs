// Збирає всі сценарії з папки scenarios/ (YAML) в один файл site/data/scenarios.json
// і перевіряє їх на помилки. Запуск: npm run build   (лише перевірка: npm run check)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'scenarios');
const OUT = path.join(ROOT, 'site', 'data', 'scenarios.json');
const CHECK_ONLY = process.argv.includes('--check');

// Фази інтерв'ю за SMT M4: Present → Past → CJFs → Future → Family/Interests & Ending (+ підготовка і після)
const STAGES = ['prep', 'present', 'past', 'cjf', 'future', 'ending', 'after'];
const STAGE_ALIASES = { intro: 'present', career: 'past', potential: 'future', personal: 'ending', close: 'ending' };
const STAR = ['S', 'T', 'A', 'R'];
const DECISIONS = ['invite', 'reject', 'more_info'];
const END = 'end';

let errors = 0;
let warnings = 0;
const err = (file, msg) => { errors++; console.error(`❌ ${file}: ${msg}`); };
const warn = (file, msg) => { warnings++; console.warn(`⚠️  ${file}: ${msg}`); };

const asArray = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

function validate(file, s) {
  const start = errors;
  const need = ['id', 'title', 'position', 'candidate', 'requirements', 'start', 'steps'];
  for (const k of need) if (s[k] == null) err(file, `немає обов'язкового поля «${k}»`);
  if (errors > start) return false;

  if (!/^[a-z0-9-]+$/.test(s.id)) err(file, `id «${s.id}» — лише латинські малі літери, цифри та дефіс`);
  if (!s.candidate.name) err(file, 'candidate.name — вкажіть ім\'я кандидата');

  const reqIds = new Set();
  for (const r of asArray(s.requirements)) {
    if (!r.id || !r.title) { err(file, 'кожна вимога (requirements) має мати id і title'); continue; }
    if (reqIds.has(r.id)) err(file, `вимога «${r.id}» повторюється`);
    reqIds.add(r.id);
  }

  const steps = s.steps || {};
  const stepIds = Object.keys(steps);
  if (!steps[s.start]) err(file, `start: «${s.start}» — такого кроку немає в steps`);

  const coverable = {}; // вимога → які літери STAR можна отримати
  const decisionsUsed = new Set();
  for (const id of stepIds) {
    const st = steps[id];
    const where = `крок «${id}»`;
    if (!st || typeof st !== 'object') { err(file, `${where} порожній`); continue; }
    if (STAGE_ALIASES[st.stage]) st.stage = STAGE_ALIASES[st.stage];
    if (!STAGES.includes(st.stage)) err(file, `${where}: stage має бути одним із ${STAGES.join(', ')}`);
    const opts = asArray(st.options);
    if (opts.length === 0) { err(file, `${where}: немає варіантів (options)`); continue; }
    if (opts.length !== 3) warn(file, `${where}: варіантів ${opts.length}, рекомендовано рівно 3`);
    opts.forEach((o, i) => {
      const ow = `${where}, варіант ${i + 1}`;
      if (!o.text) err(file, `${ow}: немає тексту питання (text)`);
      if (typeof o.points !== 'number') err(file, `${ow}: points має бути числом (наприклад 2 або -1)`);
      if (!o.reply && !o.note && !['prep', 'after'].includes(st.stage)) err(file, `${ow}: потрібна відповідь кандидата (reply) або пояснення (note)`);
      for (const v of asArray(o.values)) if (!['trader', 'colleague', 'spirit'].includes(v)) err(file, `${ow}: values «${v}» — дозволено trader, colleague, spirit`);
      if (o.decision != null) {
        if (!DECISIONS.includes(o.decision)) err(file, `${ow}: decision має бути одним із ${DECISIONS.join(', ')}`);
        decisionsUsed.add(o.decision);
      }
      if (!o.next) err(file, `${ow}: немає next (наступний крок або end)`);
      else if (o.next !== END && !steps[o.next]) err(file, `${ow}: next «${o.next}» — такого кроку немає`);
      // evidence: доказ успіху, contra: контрадоказ. Формат: { вимога: [S, T, A, R] }
      const raw = { evidence: { ...(o.evidence || {}) }, contra: { ...(o.contra || {}) } };
      for (const c of asArray(o.covers)) raw.evidence[c] = STAR; // covers — скорочення: увесь доказ одразу
      for (const field of ['evidence', 'contra']) {
        o[field] = {};
        for (const [c, letters] of Object.entries(raw[field])) {
          if (!reqIds.has(c)) { err(file, `${ow}: ${field} «${c}» — такої вимоги немає в requirements`); continue; }
          const ls = (Array.isArray(letters) ? letters : String(letters).split('')).map((x) => String(x).trim().toUpperCase()).filter(Boolean);
          for (const l of ls) if (!STAR.includes(l)) err(file, `${ow}: ${field} ${c}: «${l}» — дозволено лише S, T, A, R`);
          o[field][c] = [...new Set(ls)];
          const key = field + ':' + c;
          (coverable[key] ||= new Set()); ls.forEach((l) => coverable[key].add(l));
        }
        if (!Object.keys(o[field]).length) delete o[field];
      }
      delete o.covers;
    });
  }
  if (errors > start) return false;

  for (const r of reqIds) for (const [field, name] of [['evidence', 'доказ'], ['contra', 'контрадоказ']]) {
    const miss = STAR.filter((l) => !coverable[field + ':' + r]?.has(l));
    if (miss.length) warn(file, `вимога «${r}»: ${name} неможливо зібрати повністю — ніде не отримати ${miss.join(', ')}`);
  }

  // Досяжність кроків, відсутність циклів, максимальний бал (найкращий шлях)
  const memo = new Map();
  const visiting = new Set();
  const reachable = new Set();
  const best = (id) => {
    if (id === END) return 0;
    if (memo.has(id)) return memo.get(id);
    if (visiting.has(id)) { err(file, `цикл: крок «${id}» веде сам до себе (через інші кроки)`); return 0; }
    visiting.add(id); reachable.add(id);
    let m = -Infinity;
    for (const o of asArray(steps[id].options)) m = Math.max(m, o.points + best(o.next));
    visiting.delete(id);
    memo.set(id, m);
    return m;
  };
  const max = best(s.start);
  for (const id of stepIds) for (const a of asArray(steps[id]?.alt)) {
    if (!reachable.has(id)) continue;
    if (best(a) !== best(id)) err(file, `варіант «${a}» дає макс. бал ${best(a)}, а крок «${id}» — ${best(id)}: мають бути однакові`);
  }
  for (const id of stepIds) if (!reachable.has(id)) warn(file, `крок «${id}» недосяжний — до нього не веде жоден варіант`);

  if (s.verdict) {
    if (!DECISIONS.includes(s.verdict.correct)) err(file, `verdict.correct має бути одним із ${DECISIONS.join(', ')}`);
  }
  s.maxScore = max;
  return errors === start;
}

// «Дотиснути» шаблонну відповідь. Якщо інтерв'юер поставив слабке питання (закрите, навідне,
// гіпотетичне, шаблонне) і отримав загальну відповідь, наступним кроком він може повернутися
// до суті: +1 і реальна відповідь кандидата (як на сильне питання), або прийняти шаблон: −1.
// Вимкнути для варіанта: probe: false.
// «Повірити на слово» в кроці-уточненні: слабкий варіант під тему кроку, без перескоку на чужу тему.
const BELIEVE = {
  cjf_sales: ['Чудово, продавати ви, бачу, вмієте.', 'Добре, з продажами у вас усе гаразд.'],
  cjf_sales_contra: ['Добре, отже, невдачі вас не лякають.', 'Зрозуміло, відмови вас не збивають.'],
  cjf_open: ['Чудово, з людьми ви, бачу, ладнаєте.', 'Добре, отже, з новими людьми вам легко.'],
  cjf_open_contra: ['Добре, отже, незгоду ви не ховаєте.', 'Гаразд, сказати прямо — це вже багато.'],
  cjf_energy: ['Чудово, ініціатива — це те, що нам треба.', 'Добре, бачу, ви людина діяльна.'],
  cjf_energy_contra: ['Чудово, команді завжди потрібна така людина.', 'Добре, допомагати іншим — це правильно.'],
  cjf_sales_real: ['Гаразд, тоді на маркеті у вас усе виходило.', 'Ну, раз так, то й добре.'],
  val_client_real: ['Гаразд, ви, бачу, уважні до людей.', 'Ну, раз так, то й добре.'],
  val_client: ['Чудово, покупцям із вами пощастить.', 'Добре, турбота про людей — це головне.'],
  val_reliable: ['Добре, на вас, бачу, можна покластися.', 'Чудово, відповідальність — це важливо.'],
  val_change: ['Добре, до змін ви, бачу, готові.', 'Чудово, гнучкість у нас знадобиться.'],
  val_voice: ['Чудово, ідеї в нас завжди вітаються.', 'Добре, отже, ви не мовчите, коли бачите, як краще.'],
  // теми варіантів (поле topic у variants, коли слабкі варіанти замінено через swap)
  err: ['Добре, головне, що помилки ви виправляєте.', 'Гаразд, уважність — це важливо.'],
  goal: ['Чудово, цілеспрямованість — це добре.', 'Добре, бачу, ви не здаєтеся.'],
  goal_contra: ['Добре, отже, висновки ви робите.', 'Гаразд, з невдачами ви, бачу, справляєтеся.'],
  ownerr: ['Добре, чесність — це важливо.', 'Гаразд, визнавати помилки — це правильно.'],
  new: ['Чудово, з новим ви, бачу, впораєтеся.', 'Добре, вчитися ви вмієте.'],
  amb: ['Чудово, амбіції — це добре.', 'Добре, бачу, ви знаєте, чого хочете.'],
  many: ['Чудово, у години пік ви не розгубитеся.', 'Добре, з чергою ви впораєтеся.'],
  insp: ['Чудово, такі люди команді потрібні.', 'Добре, бачу, людей ви захоплюєте.'],
  '': ['Чудово, саме так і має бути.', 'Добре, я вам вірю.'],
};
const believeFor = (id) => BELIEVE[Object.keys(BELIEVE).filter((k) => k && id.startsWith(k)).sort((a, b) => b.length - a.length)[0] || ''];
// Тема кроку для слабких варіантів уточнення: поле topic варіанта, інакше «ціль» за текстом питання (хто не продавав), інакше id кроку.
const topicOf = (st, best, id) => {
  const t = st.topic || (/(^|\s)ціл/i.test(String(best?.text || '')) ? 'goal' : id.split('~')[0]);
  return t === 'goal' && /contra/.test(id) ? 'goal_contra' : t;
};
const NO_WEAK = {
  cjf_sales_contra: ['Зрозуміло, значить, продажі у вас ішли рівно.', 'Гаразд, без невдач — це добре.'],
  cjf_open_contra: ['Зрозуміло, отже, ви людина неконфліктна.', 'Гаразд, головне, що без сварок.'],
  val_voice: ['Зрозуміло, нічого страшного.', 'Гаразд, ідеї ще будуть.'],
  goal_contra: ['Зрозуміло, отже, цілі у вас виходять.', 'Гаразд, без невдач — це добре.'],
  err: ['Зрозуміло, отже, помилок майже не буває.', 'Гаразд, уважність — це добре.'],
  '': ['Зрозуміло, буває й таке.', 'Гаразд, нічого страшного.'],
};
const noWeakFor = (id) => NO_WEAK[Object.keys(NO_WEAK).filter((k) => k && id.startsWith(k))[0] || ''];
const BELIEVE_REPLY = ['Ага.', 'Дякую.', 'Ну так.'];
const PROBE_SKIP = /перескок|не стосується|іншу тему|збили|пішли за|самі віддали|дискримін|не для CJF|не про CJF|не доказ|Деталь/i;
// Варіанти кроку: variants: [ { options: [...] } | { texts: ["нове формулювання 1-го варіанта", null, ...] } | { best: { text, reply, next… }, swap: [null, { text, points, feedback, reply }, …] } ].
// Кожен варіант стає окремим кроком «id~N»; гра в кожній співбесіді обирає випадково крок або один з його варіантів.
function expandVariants(s) {
  for (const [id, st] of Object.entries(s.steps || {})) {
    if (!Array.isArray(st?.variants)) continue;
    st.alt = [];
    st.variants.forEach((v, k) => {
      const vid = `${id}~${k + 1}`;
      // best: заміна найсильнішого варіанта (інше питання Банку і своя відповідь), решта варіантів — як у кроці.
      const top = Math.max(...st.options.map((o) => Number(o.points) || 0));
      const options = v.options ? v.options
        : st.options.map((o, i) => {
          if (v.best && (Number(o.points) || 0) === top) {
            // своя історія у варіанті — реакція керуючого («ack») від основної не підходить
            const own = v.best.reply && !('ack' in v.best) ? { ack: undefined } : {};
            // своя історія — «ви казали…» (if_said) основного питання до неї не стикується
            if (v.best.reply && !('if_said' in v.best)) own.if_said = undefined;
            return { ...o, ...own, ...v.best, ...(v.best.reply ? { otherTopic: true } : {}) };
          }
          // hr: свій варіант зі «зворотним зв'язком» під тему й історію best — тоді й «Скажу простіше…» веде до цієї історії.
          if (v.hr && (Number(o.points) || 0) === 1 && /зворотн\S* зв'яз/i.test(String(o.text || ''))) return { ...o, ...v.hr, hrOwn: true };
          // swap: свої слабкі варіанти під тему best (за індексом), щоб усі три варіанти були на одну тему.
          // fb: своя підказка слабкого варіанта під тему best (за індексом), сам варіант лишається.
          const fb = v.fb?.[i] ? { feedback: v.fb[i] } : {};
          if (v.swap?.[i]) return { ...o, probe_lead: undefined, if_said: undefined, jump: undefined, ack: undefined, ...v.swap[i] };
          return v.texts?.[i] ? { ...o, text: v.texts[i], ...fb } : { ...o, ...fb };
        });
      s.steps[vid] = { ...st, ...v, options };
      for (const key of ['variants', 'alt', 'texts', 'best', 'hr', 'swap', 'fb']) delete s.steps[vid][key];
      st.alt.push(vid);
    });
    delete st.variants;
  }
}

// «Майже правильний» варіант для кроків-уточнень: схоже питання, але лише про половину (ситуацію або один бік).
// Кандидат відповідає першим реченням своєї сильної відповіді — видно, що бракує. Ключ — id кроку без ~N.
const STAR_NEAR = 'Близько: ви спитали, чи було таке, а не що саме людина зробила і чим закінчилося. Почули лише ситуацію.';
const NEAR = {
  cjf_sales: ['Чи траплялося вам продати більше, ніж людина планувала?', STAR_NEAR],
  cjf_sales_contra: ['А чи бував у вас продаж, який не вдався?', STAR_NEAR],
  cjf_open: ['Чи доводилося вам швидко знаходити спільну мову з новими людьми?', STAR_NEAR],
  cjf_open_contra: ['А чи бувало, що ви з кимось не погоджувалися?', STAR_NEAR],
  cjf_energy: ['Чи бувало, що ви щось зробили, хоча вас ніхто не просив?', STAR_NEAR],
  cjf_energy_contra: ['А чи бувало, що комусь терміново потрібна була ваша допомога?', STAR_NEAR],
  val_client: ['Чи бувало, що ви зробили для людини більше, ніж вона просила?', STAR_NEAR],
  val_reliable: ['А чи бувало, що ви не встигали щось зробити вчасно?', STAR_NEAR],
  val_change: ['А бувало, що плани змінювалися в останній момент?', STAR_NEAR],
  val_voice: ['Чи бувало, що ви пропонували, як зробити краще?', STAR_NEAR],
  goal: ['А вдавалося вам досягти цілі, яку ви собі ставили?', STAR_NEAR],
  goal_contra: ['А бувало, що ви не досягали того, що задумали?', STAR_NEAR],
  err: ['А бувало, що ви помилялися в роботі?', STAR_NEAR],
  ownerr: ['А доводилося вам визнавати свою помилку перед іншими?', STAR_NEAR],
  new: ['А бувало, що вам доручали щось зовсім нове?', STAR_NEAR],
  amb: ['А ставили ви собі колись велику ціль?', STAR_NEAR],
  many: ['А бувало, що до вас зверталися кілька людей одночасно?', STAR_NEAR],
  insp: ['А бувало, що ви надихали інших на спільну справу?', STAR_NEAR],
  past_2: ['А що хорошого про вас сказав би керівник чи викладач?', 'Добре питання, але лише про хороше: над чим людині варто попрацювати, не дізналися.'],
  future_2: ['А що вас найбільше мотивує в роботі?', 'Добре питання, але без другої половини: чого кандидат чекає від керівника, не дізналися.', /керівник/],
  future_3: ['А чого б ви хотіли навчитися в компанії?', 'Близько, але це лише про бажання: що саме людина готова для цього робити, не дізналися.'],
};
function firstPart(reply) {
  const parts = String(reply).split(/(?<=[.!?…])\s+/);
  if (parts.length < 2) return null;
  let r = parts[0];
  if (r.length < 30 && parts.length > 2) r += ' ' + parts[1];
  return r.length >= 15 && r.length < String(reply).length - 20 ? r : null;
}

// Відповідь на закрите «Чи бувало…?»: кандидат каже «так» і лише називає ситуацію — історія не обривається на півслові.
function yesPart(r) {
  const m = String(r).match(/^((?:Ой|Ну|Хм|А|Ох)[,.…!]*\s+)?(.*)$/s);
  const lead = m[1] ? m[1].replace(/\s+$/, ' ') : '';
  const rest = m[2];
  // не розповідь, а оцінка чи вигук («У мене таке постійно!», «Та я з усіма…», «Якщо не встигаю…») — лишаємо як є
  if (/^(Так|Бувало|Було)(?![а-яіїєґ'])/i.test(rest) || /!/.test(rest) || /^(Та |Якщо|В нас|У нас|Я завжди|Переїзд|Жодн|Ні[,. ])/i.test(rest)) return r;
  const low = /^[А-ЯІЇЄҐ]([а-яіїєґ']|\s)/.test(rest) && !/^(JYSK|IT|TikTok)/.test(rest) ? rest.charAt(0).toLowerCase() + rest.slice(1) : rest;
  return `${lead ? lead + 'так' : 'Так'}, бувало: ${low}`;
}

function addProbes(s) {
  // Перескоки на іншу тему (пункт «дотиснути»). Гра стежить, щоб кожен вид трапився щонайбільше раз за співбесіду
  // (app.js підміняє повтор іншим невикористаним видом), тому пул зберігаємо в сценарії.
  s.jumps = [
    { jump: 'future', text: 'Розумію. А якщо подивитися вперед — ким ви себе бачите в роботі через рік?', reply: 'Ну... хочу впевнено працювати і добре розбиратися в товарі. А там побачимо.',
      feedback: 'Перескок на плани: тему так і не закрили, а загальну відповідь прийняли без прикладу.' },
    { jump: 'schedule', text: 'Зрозуміло. А графік із роботою в суботу й неділю вам підходить — нічого не заважатиме?', reply: 'Ні, думаю, впораюся.',
      feedback: 'Про графік спитати треба, але не зараз: прикладу так і не почули, тема лишилася відкритою.' },
    { jump: 'hobby', text: 'Добре. А чим ви любите займатися у вільний час, як відпочиваєте?', reply: s.hobby || 'Ну... з друзями гуляю, серіали. Нічого особливого.',
      feedback: 'Хобі — гарне питання про енергію, але не в цей момент: тему не закрили, загальну відповідь прийняли.' },
    { jump: 'commute', text: 'Зрозуміло. А вам до нас зручно добиратися?', reply: 'Так, нормально, хвилин двадцять.',
      feedback: 'Побутове питання замість уточнення: від загальної відповіді до прикладу так і не дійшли.' },
    { jump: 'visited', text: 'Добре. А в нашому магазині ви вже бували як покупець?', reply: 'Так, кілька разів.',
      feedback: 'Закрите питання не по темі: «так» нічого не каже про кандидата, а попередню тему не закрили.' },
    { jump: 'start', text: 'Зрозуміло. А коли ви змогли б почати, якщо все складеться?', reply: 'Хоч з наступного тижня.',
      feedback: 'Про дату виходу рано: ви ще не знаєте, чи це ваш кандидат, а тему так і не закрили.' },
    { jump: 'uniform', text: 'Добре. А носити форму і бейдж вам буде нормально?', reply: 'Так, без проблем.',
      feedback: 'Закрите побутове питання: відповідь «так» нічого не додає, а попередню тему не закрили.' },
    { jump: 'offers', text: 'Зрозуміло. А ви ще кудись зараз подаєтеся на роботу?', reply: 'Так, ще в пару місць, але сюди хочеться найбільше.',
      feedback: 'Питання про інші вакансії доречне в кінці, а не зараз: прикладу так і не почули.' },
    { jump: 'boxes', text: 'Добре. А важкі коробки піднімати вам не проблема?', reply: 'Ні, нормально, впораюся.',
      feedback: 'Закрите питання про фізичну роботу: тема лишилася незакритою, загальну відповідь прийняли.' },
    { jump: 'range', text: 'Зрозуміло. А що вам у нашому асортименті подобається найбільше?', reply: 'Ну... текстиль, мабуть: подушки, пледи.',
      feedback: 'Питання про товар не в той момент: від загальної відповіді до прикладу так і не дійшли.' },
    { jump: 'source', text: 'До речі, а як ви дізналися про нашу вакансію?', reply: 'На сайті з вакансіями, там оголошення висіло.',
      feedback: 'Звідки дізналися про вакансію — дрібниця для кінця розмови. Тему цього кроку так і не закрили.' },
    { jump: 'shifts', text: 'Зрозуміло. А вам зручніше ранкові чи вечірні зміни?', reply: 'Мабуть, вечірні, але можу по-різному.',
      feedback: 'Про зміни — потім. Зараз варто було дотиснути приклад: тема лишилася відкритою.' },
  ];
  // Відповіді своїм голосом: поле jump_replies сценарію (schedule, commute, visited…) замінює загальні.
  for (const j of s.jumps) if (s.jump_replies?.[j.jump]) j.reply = s.jump_replies[j.jump];
  delete s.jump_replies;
  // Авторські питання «Ви бували в нашому магазині?» — той самий перескок «visited».
  for (const st of Object.values(s.steps || {})) for (const o of asArray(st.options))
    if ((Number(o.points) || 0) <= 0 && /бували в нашому магазині/i.test(String(o.text || ''))) o.jump = 'visited';
  // Авторські питання про хобі теж рахуються як перескок «хобі», щоб воно не повторювалося.
  for (const st of Object.values(s.steps || {})) for (const o of asArray(st.options))
    if ((Number(o.points) || 0) <= 0 && /вільний час|як ви відпочиваєте/i.test(String(o.text || ''))) o.jump = 'hobby';
  if (!s || typeof s.steps !== 'object') return;
  const add = {};
  for (const [id, st] of Object.entries(s.steps)) {
    if (!['past', 'cjf', 'future'].includes(st?.stage) || !Array.isArray(st.options)) continue;
    const top = Math.max(...st.options.map((o) => Number(o.points) || 0));
    const best = st.options.find((o) => (Number(o.points) || 0) === top);
    const bestReply = asArray(best?.reply).join(' ');
    if (!best || bestReply.length < 50) continue;
    const origNext = new Map(st.options.map((o) => [o, o.next]));
    st.options.forEach((o, k) => {
      const pts = Number(o.points) || 0;
      // HR-слово («зворотний зв'язок») за +1: кандидат не зрозумів, тож даємо повернути момент простими словами.
      const hrWord = pts === 1 && /зворотн\S* зв'яз/i.test(String(o.text || ''));
      if (o === best || o.probe === false || (pts > 0 && !hrWord) || pts < -2 || (hrWord && best.otherTopic && !o.hrOwn)) return;
      const t = String(o.text || '');
      if (!/\?\s*$/.test(t) && !/(назвіть|розкажіть|опишіть|поясніть)/i.test(t)) return;
      if (!hrWord && (asArray(o.reply).join(' ').length >= 90 || o.evidence || o.contra || o.covers)) return;
      if (PROBE_SKIP.test(String(o.feedback || ''))) return;
      const pid = `${id}__probe${k}`;
      // Повернення до суті: те саме сильне питання, з якого варто було почати, — тоді відповідь кандидата логічно стикується.
      const lower = (x) => x.charAt(0).toLowerCase() + x.slice(1);
      const refused = /не хоті|не хочу|не буду|не готов/i.test(asArray(o.reply).join(' '));
      // probe_lead: власний місток до сильного питання (напр. після зарплати — «Зрозуміло. А крім зарплати, …»), без зміни зв'язок.
      const ownLead = hrWord ? 'Скажу простіше: ' : o.probe_lead; delete o.probe_lead;
      // Кандидат лише погодився («Звісно», «Так, мабуть») — шанс виправитися: попросити доказ саме цієї відповіді.
      const agreed = !hrWord && !refused && pts >= -1 && st.stage === 'cjf' && !/пам'ята|а ще/i.test(asArray(o.reply).join(' ')) && /згадайте|пригадайте|приклад|випадок|ситуаці|опишіть|розкажіть/i.test(String(best.text)) && asArray(o.reply).join(' ').length < 45 &&
        /^(Ну[.…]*\s*)?(так|звісно|звичайно|точно|стопудово|ага|ні|ніколи|майже|практично|дякую|ще й як|без сумнівів|та звісно|ніби так|мабуть|ой, так|так-так)(?![а-яіїєґ'])/i.test(asArray(o.reply).join(' ').trim());
      // Шанс виправитися лише там, де він стикується з відповіддю кандидата: після навідного/закритого питання
      // і згоди («Звісно», «Так») — попросити приклад; після HR-слова — сказати простіше. Інакше — далі за планом.
      if (!agreed && !hrWord) return;
      // «Ні» на закрите питання: не «Супер», а дати подумати ще раз; і без повтору закритого питання.
      const startsNo = /^(Ну[.…]*\s*)?(ні|ніколи|майже|практично)(?![а-яіїєґ'])/i.test(asArray(o.reply).join(' ').trim());
      // «Ні» на «Ви ж не боїтеся…?» — це згода; «ні» на «невдач не пригадаєте?» — випадку «немає».
      const claimsNone = /^(Ну[.…]*\s*)?(так|звісно|ага)(?![а-яіїєґ'])/i.test(asArray(o.reply).join(' ').trim()) && /завжди (все )?(купують|продається|продаєте|виходить)/i.test(String(o.text));
      const saidNo = agreed && claimsNone || agreed && startsNo && (!/(^|\s)не\s/i.test(String(o.text)) || /ніколи|не буває|не пригада|невдач|не було|конфлікт|свар/i.test(String(o.text)));
      const lead = saidNo ? 'Зрозуміло. А якщо подумати ще: ' : ownLead || (refused ? 'Вибачте, це було зайве. Спитаю інакше: ' : 'Тоді спитаю інакше: ');
      // авторський місток «Тепер про …» у тексті сильного питання після «Тоді спитаю інакше» не потрібен
      // probe_ask: своє питання для уточнення (напр. без «Це «я б».», коли кандидат щойно сказав «так, бувало»)
      const bt = String(o.probe_ask || best.text).replace(/^Тепер (трохи )?про [^.?!]*\.\s+/, ''); delete o.probe_ask;
      // Спільне вступне речення (напр. «Ви по суботах допомагаєте братові на ринку.») уже прозвучало в слабкому питанні — не повторюємо.
      const sents = (x) => String(x).match(/[^.?!…]*[.?!…]+(?:\s+|$)/g) || [];
      let shared = ''; { const a1 = sents(o.text), b1 = sents(bt); for (let i = 0; i < b1.length - 1 && a1[i] === b1[i]; i++) shared += b1[i]; }
      const btq = shared ? bt.slice(shared.length) : bt;
      const ask = hrWord ? lead + 'розкажіть, як усе було. Що сталося, що ви зробили і що сказали?' : lead + (/^[A-ZА-ЯІЇЄҐ]([a-zа-яіїєґ']|\s)/.test(btq) && !/^(JYSK|IT)\b/.test(btq) ? lower(btq) : btq);
      // Інші слабкі питання цього ж кроку — правдоподібні альтернативи, а не очевидне «рухаймося далі».
      const others = st.options.filter((x) => x !== best && x !== o).map((x) => ({ ...x, next: origNext.get(x) }))
        // «шанс виправитися»: інший варіант має бути слабким, а не ще однією спробою виправитися (HR-слово за +1)
        .sort((x, y) => (Number(x.points) || 0) - (Number(y.points) || 0));
      const hash = [...pid].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
      // Майже правильний варіант (0): схоже, але половинчасте питання — щоб правильний не вгадувався.
      const nd0 = st.near === false ? null : NEAR[topicOf(st, best, id)] || NEAR[id.split('~')[0]];
      // Свій текст майже правильного під досвід кандидата: `near: "…"` у кроці.
      const nd = nd0 && typeof st.near === 'string' ? [st.near, nd0[1], nd0[2]] : nd0;
      // Не для іншої теми у варіанті, не для «я б…» і не там, де кандидат далі «не може згадати».
      const bestR = asArray(best.reply).join(' ');
      const part = nd && !best.otherTopic && !/_stuck/.test(best.next || '') && !/^(Я б|Ну, я б|Спершу .*б )/.test(bestR) && !/(^|[.…!?]\s+)Я б /.test(bestR) &&
        (!nd[2] || nd[2].test(best.text)) && firstPart(bestR);
      // Після «зворотного зв'язку» кандидат уже сказав, що не погоджувався: «А чи бувало…?» перепитує сказане.
      // Майже правильний тут — навідне продовження його ж відповіді.
      const silent = /нічого не казал|промовчав|промовчала/i.test(asArray(o.reply).join(' '));
      const near = hrWord ? { text: silent ? 'Тобто промовчали. І все, мабуть, якось саме вирішилося?' : 'Тобто сказали прямо. І вас, мабуть, одразу почули?', points: 0, reply: silent ? 'Ну... так, якось вирішилося.' : 'Ну... так, начебто.',
          feedback: 'Навідне питання: «так» скаже кожен. Що насправді сталося і чим усе закінчилося, не дізналися. Простіше: «Розкажіть, як усе було».', next: origNext.get(o) }
        // `near_reply: "…"` у кроці — своя коротка відповідь, коли перше речення історії не відповідає на «Чи траплялося…?»
        : part ? { text: nd[0], points: 0, feedback: nd[1], reply: (!best.otherTopic && st.near_reply) || (/бува(?:ло|в|ла|ли)|траплялося|доводилося/i.test(nd[0]) ? yesPart(part) : part), next: origNext.get(o) } : null;
      // Якщо кандидат щойно відповів на закрите питання (0), ще одне закрите поруч — перепитування.
      // Слабке питання вже було тим самим закритим, лише навідним («…часто замовляють більше, ніж планували, так?»):
      // майже правильне «А траплялося, що…?» перепитало б те, на що кандидат щойно сказав «так».
      const roots = (x) => new Set((String(x).toLowerCase().match(/[а-яіїєґ']{5,}/g) || []).map((w) => w.slice(0, 5)));
      const sameAsNear = near && !hrWord && [...roots(near.text)].filter((r) => roots(t).has(r)).length >= 3;
      const useNear = near && !saidNo && !(pts === 0 && !hrWord) && !sameAsNear;
      add[pid] = {
        stage: st.stage,
        options: [
          // probeAsk/probeRefused: app.js підставляє щоразу іншу зв'язку («Тоді спитаю інакше», «Повернуся до важливого»…).
          { text: ask, probeAsk: ownLead || saidNo ? undefined : ask.slice(lead.length), probeRefused: refused || undefined, probeAgreed: agreed && !saidNo || undefined,
            // згода з невтішним припущенням («від вас мало що залежало», «керівники не цінують») — без «Супер»
            probeSoft: agreed && !saidNo && /мало що|не цінують|неправ|важко|складно|не дуже|не любите/i.test(t) || undefined, points: 1,
            feedback: hrWord ? 'Ви сказали те саме простими словами і почули, як усе було насправді. Наступного разу питайте так одразу.'
              : saidNo ? 'Не прийняли «ні» і дали подумати ще раз: такий випадок майже в кожного є. Наступного разу питайте відкрито одразу.'
              : agreed ? 'Виправилися: після навідного питання не прийняли «так» на віру, а попросили доказ. Наступного разу питайте так одразу.'
              : 'Ви повернулися до суті і поставили сильне питання. Наступного разу питайте так одразу.',
            reply: best.reply, evidence: best.evidence, contra: best.contra, covers: best.covers, values: best.values, next: best.next },
          // Майже правильний + інше слабке питання цього кроку; перескок — лише коли чогось бракує.
          ...(useNear ? [near] : []),
          // третім — справді слабке: інший 0-варіант кроку тут не повторюємо (тоді — перескок)
          // слабке — повірити на слово (підбадьорити без підстав): стикується з будь-якою згодою кандидата,
          // без перескоку на чужу тему і без повтору щойно показаних варіантів
          ...((bl) => [bl[hash % 2], bl[(hash + 1) % 2]])(o.believe || (hrWord && silent ? ['Добре, головне, що без конфліктів.', 'Зрозуміло, ви не любите загострювати.'] : saidNo ? noWeakFor(topicOf(st, best, id)) : believeFor(topicOf(st, best, id)))).slice(0, useNear ? 1 : 2)
            .map((t) => ({ text: t, points: -1, feedback: saidNo ? 'Прийняли «ні» і пішли далі, хоча такий випадок майже в кожного є: варто було допомогти згадати.' : agreed ? 'Повірили на слово: «так» скаже кожен. Можна було виправити навідне питання і попросити приклад.' : 'Прийняли розмиту відповідь: як усе було насправді, ви так і не почули.', reply: o.believe ? 'От-от.' : BELIEVE_REPLY[hash % BELIEVE_REPLY.length], next: origNext.get(o) })),
        ].slice(0, 3).map((x) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined))),
      };
      o.next = pid;
    });
  }
  Object.assign(s.steps, add);
  for (const st of Object.values(s.steps)) for (const o of asArray(st.options)) { delete o.otherTopic; delete o.hrOwn; }
}

// Перевірка стиків на всіх шляхах: той самий варіант не з'являється вдруге далі по розмові
// (крім свідомого повернення до сильного питання після «так»), і жоден вид перескоку не трапляється двічі.
function checkPaths(f, s) {
  const st = s.steps;
  const norm = (t) => String(t).replace(/^(Зрозуміло|Добре|Окей|Ясно|Супер|Гаразд)[.,]?\s*/, '').toLowerCase().replace(/[^а-яіїєґa-z0-9]/g, '');
  const memo = {};
  const reach = (id) => memo[id] ||= (() => {
    const seen = new Set(); const q = [id];
    while (q.length) { const x = q.pop(); for (const o of asArray(st[x]?.options)) for (const n of [o.next, ...asArray(st[o.next]?.alt)]) if (n && n !== 'end' && !seen.has(n)) { seen.add(n); q.push(n); } }
    return seen;
  })();
  for (const [id, step] of Object.entries(st)) {
    const mine = new Set(asArray(step.options).map((o) => norm(o.text)).filter((k) => k.length > 12));
    const jumps = new Set(asArray(step.options).map((o) => o.jump).filter(Boolean));
    for (const y of reach(id)) {
      if (y === id) continue;
      for (const o of asArray(st[y]?.options)) {
        if (!o.probeAsk && mine.has(norm(o.text))) warn(f, `варіант повторюється на шляху ${id} → ${y}: «${String(o.text).slice(0, 60)}»`);
        if (o.jump && jumps.has(o.jump)) warn(f, `перескок «${o.jump}» двічі на шляху ${id} → ${y}`);
      }
    }
  }
}

const files = fs.readdirSync(SRC).filter((f) => /\.ya?ml$/i.test(f) && !f.startsWith('_')).sort();
const scenarios = [];
const seen = new Set();
for (const f of files) {
  const before = errors;
  let data;
  try {
    data = yaml.load(fs.readFileSync(path.join(SRC, f), 'utf8'));
  } catch (e) {
    err(f, `помилка формату YAML (рядок ${e.mark ? e.mark.line + 1 : '?'}): ${e.reason || e.message}`);
    continue;
  }
  if (!data || typeof data !== 'object') { err(f, 'файл порожній'); continue; }
  expandVariants(data);
  addProbes(data);
  // bridge: місток на початку етапу («Тепер про кафе. …») — однаковий для всіх варіантів кроку, тож не підказує правильний.
  for (const st of Object.values(data.steps || {})) {
    if (!st?.bridge) continue;
    for (const o of asArray(st.options)) o.text = st.bridge + o.text;
    delete st.bridge;
  }
  if (data?.candidate?.photo && !fs.existsSync(path.join(ROOT, 'site', data.candidate.photo))) {
    console.log(`⚠️  ${f}: фото ${data.candidate.photo} не знайдено — показуватиметься емодзі`);
    delete data.candidate.photo;
  }
  if (validate(f, data) && errors === before) {
    if (seen.has(data.id)) { err(f, `id «${data.id}» вже використано в іншому файлі`); continue; }
    seen.add(data.id);
    if (data.draft) { console.log(`⏸  ${f}: чернетка (draft: true) — не публікується`); continue; }
    checkPaths(f, data);
    scenarios.push(data);
    console.log(`✅ ${f}: «${data.title}» — кроків ${Object.keys(data.steps).length}, макс. бал ${data.maxScore}`);
  }
}

// Банк питань і чекліст рекомендацій (довідка в застосунку)
let bank = null;
const BANK = path.join(ROOT, 'bank', 'question-bank.yaml');
if (fs.existsSync(BANK)) {
  try {
    bank = yaml.load(fs.readFileSync(BANK, 'utf8'));
    if (!Array.isArray(bank?.sections)) err('bank/question-bank.yaml', 'потрібен список sections');
    else console.log(`✅ bank/question-bank.yaml: розділів ${bank.sections.length}`);
  } catch (e) { err('bank/question-bank.yaml', `помилка YAML: ${e.reason || e.message}`); }
}

console.log(`\nСценаріїв: ${scenarios.length}. Помилок: ${errors}. Попереджень: ${warnings}.`);
if (errors) process.exit(1);
if (!CHECK_ONLY) {
  scenarios.sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.title.localeCompare(b.title, 'uk'));
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ builtAt: new Date().toISOString(), scenarios, bank }));
  console.log(`Записано: ${path.relative(ROOT, OUT)}`);
}
