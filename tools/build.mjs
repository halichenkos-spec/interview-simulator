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

const STAGES = ['prep', 'intro', 'career', 'cjf', 'potential', 'personal', 'close', 'after'];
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
    if (!STAGES.includes(st.stage)) err(file, `${where}: stage має бути одним із ${STAGES.join(', ')}`);
    const opts = asArray(st.options);
    if (opts.length === 0) { err(file, `${where}: немає варіантів (options)`); continue; }
    if (opts.length !== 3) warn(file, `${where}: варіантів ${opts.length}, рекомендовано рівно 3`);
    opts.forEach((o, i) => {
      const ow = `${where}, варіант ${i + 1}`;
      if (!o.text) err(file, `${ow}: немає тексту питання (text)`);
      if (typeof o.points !== 'number') err(file, `${ow}: points має бути числом (наприклад 2 або -1)`);
      if (!o.reply && !o.note && !['prep', 'after'].includes(st.stage)) err(file, `${ow}: потрібна відповідь кандидата (reply) або пояснення (note)`);
      if (o.decision != null) {
        if (!DECISIONS.includes(o.decision)) err(file, `${ow}: decision має бути одним із ${DECISIONS.join(', ')}`);
        decisionsUsed.add(o.decision);
      }
      if (!o.next) err(file, `${ow}: немає next (наступний крок або end)`);
      else if (o.next !== END && !steps[o.next]) err(file, `${ow}: next «${o.next}» — такого кроку немає`);
      // evidence: { вимога: [S, T, A, R] } — які елементи STAR отримано цим питанням
      const ev = { ...(o.evidence || {}) };
      for (const c of asArray(o.covers)) ev[c] = STAR; // covers — скорочення: вся STAR одразу
      o.evidence = {};
      for (const [c, letters] of Object.entries(ev)) {
        if (!reqIds.has(c)) { err(file, `${ow}: evidence «${c}» — такої вимоги немає в requirements`); continue; }
        const ls = (Array.isArray(letters) ? letters : String(letters).split('')).map((x) => String(x).trim().toUpperCase()).filter(Boolean);
        for (const l of ls) if (!STAR.includes(l)) err(file, `${ow}: evidence ${c}: «${l}» — дозволено лише S, T, A, R`);
        o.evidence[c] = [...new Set(ls)];
        (coverable[c] ||= new Set()); ls.forEach((l) => coverable[c].add(l));
      }
      delete o.covers;
    });
  }
  if (errors > start) return false;

  for (const r of reqIds) {
    const miss = STAR.filter((l) => !coverable[r]?.has(l));
    if (miss.length) warn(file, `вимогу «${r}» неможливо довести повністю: ніде не отримати ${miss.join(', ')}`);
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
  for (const id of stepIds) if (!reachable.has(id)) warn(file, `крок «${id}» недосяжний — до нього не веде жоден варіант`);

  if (s.verdict) {
    if (!DECISIONS.includes(s.verdict.correct)) err(file, `verdict.correct має бути одним із ${DECISIONS.join(', ')}`);
    else if (!decisionsUsed.has(s.verdict.correct)) warn(file, `жоден варіант не має decision: ${s.verdict.correct}`);
  }
  s.maxScore = max;
  return errors === start;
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
  if (validate(f, data) && errors === before) {
    if (seen.has(data.id)) { err(f, `id «${data.id}» вже використано в іншому файлі`); continue; }
    seen.add(data.id);
    if (data.draft) { console.log(`⏸  ${f}: чернетка (draft: true) — не публікується`); continue; }
    scenarios.push(data);
    console.log(`✅ ${f}: «${data.title}» — кроків ${Object.keys(data.steps).length}, макс. бал ${data.maxScore}`);
  }
}

console.log(`\nСценаріїв: ${scenarios.length}. Помилок: ${errors}. Попереджень: ${warnings}.`);
if (errors) process.exit(1);
if (!CHECK_ONLY) {
  scenarios.sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.title.localeCompare(b.title, 'uk'));
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ builtAt: new Date().toISOString(), scenarios }));
  console.log(`Записано: ${path.relative(ROOT, OUT)}`);
}
