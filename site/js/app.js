/* Тренажер співбесід — уся логіка застосунку. Без сервера і без ШІ:
   сценарії беруться з data/scenarios.json (збирається з папки scenarios/). */
(function () {
  'use strict';

  // Етапи — за Agenda співбесіди JYSK
  const STAGES = [
    { id: 'prep', short: 'Резюме', long: 'Підготовка: скринінг резюме і Gap Analysis' },
    { id: 'intro', short: 'Вступ', long: 'Вступ: атмосфера, адженда, коротко про JYSK' },
    { id: 'career', short: 'Шлях', long: 'Кар\'єрний шлях: досвід і причини переходів' },
    { id: 'cjf', short: 'STAR', long: 'Оцінка критичних вимог (CJF) за STAR' },
    { id: 'potential', short: 'Ріст', long: 'Потенціал і розвиток у JYSK' },
    { id: 'personal', short: 'Питання', long: 'Особисте і запитання кандидата' },
    { id: 'close', short: 'Фінал', long: 'Завершення: наступні кроки і терміни' },
    { id: 'after', short: 'Після', long: 'Після співбесіди: оцінка і зворотний зв\'язок' },
  ];
  const STAR = [
    { k: 'S', t: 'Ситуація' }, { k: 'T', t: 'Завдання' }, { k: 'A', t: 'Дії самого кандидата' }, { k: 'R', t: 'Результат у цифрах і висновки' },
  ];
  const DECISIONS = {
    invite: 'Запросити на наступний етап',
    reject: 'Відмовити',
    more_info: 'Зібрати більше фактів',
  };
  const LS_RESULTS = 'jis.results.v1';
  const LS_MODE = 'jis.mode';

  const app = document.getElementById('app');
  let DATA = { scenarios: [] };
  let game = null;          // активна співбесіда
  let lastResult = null;    // останній підсумок
  let filter = 'all';
  let timers = [];

  // ---------- утиліти ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
  const byId = (id) => DATA.scenarios.find((s) => s.id === id);
  const sleep = (ms) => new Promise((r) => timers.push(setTimeout(r, ms)));
  const clearTimers = () => { timers.forEach(clearTimeout); timers = []; };
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const tone = (p) => (p > 0 ? 'good' : p < 0 ? 'bad' : 'neutral');
  const signed = (p) => (p > 0 ? '+' + p : String(p));
  const pct = (score, max) => (max > 0 ? Math.max(0, Math.round((score / max) * 100)) : 0);
  const rating = (p) => p >= 80 ? 'Відмінна співбесіда' : p >= 60 ? 'Добра співбесіда' : p >= 40 ? 'Є над чим попрацювати' : 'Потрібна практика';
  const stars = (n) => '●'.repeat(n || 1) + '○'.repeat(Math.max(0, 3 - (n || 1)));
  const fmtDate = (iso) => new Date(iso).toLocaleDateString('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  function loadResults() { try { return JSON.parse(localStorage.getItem(LS_RESULTS)) || []; } catch { return []; } }
  function saveResult(r) {
    const all = loadResults(); all.unshift(r);
    try { localStorage.setItem(LS_RESULTS, JSON.stringify(all.slice(0, 200))); } catch { /* немає місця */ }
  }
  function bestFor(id) {
    const rs = loadResults().filter((r) => r.id === id);
    return rs.length ? Math.max(...rs.map((r) => r.pct)) : null;
  }
  function toast(text) {
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = text;
    app.appendChild(t); setTimeout(() => t.remove(), 2200);
  }

  // ---------- навігація (кнопка «назад» на телефоні працює) ----------
  function go(hash) { if (location.hash !== hash) location.hash = hash; else route(); }
  window.addEventListener('hashchange', route);

  function route() {
    clearTimers();
    const h = location.hash.replace(/^#\/?/, '');
    if (h.startsWith('s/')) {
      const s = byId(decodeURIComponent(h.slice(2)));
      return s ? renderBrief(s) : renderHome();
    }
    if (h === 'play') return game ? renderChat() : go('#/');
    if (h === 'result') return lastResult ? renderSummary(lastResult) : go('#/');
    if (h === 'history') return renderHistory();
    if (h === 'about') return renderAbout();
    if (game && !game.finished) game = null; // вийшли зі співбесіди кнопкою «назад»
    renderHome();
  }

  // ---------- головний екран ----------
  function renderHome() {
    const positions = [...new Set(DATA.scenarios.map((s) => s.position))];
    const list = DATA.scenarios.filter((s) => filter === 'all' || s.position === filter);
    const results = loadResults();
    app.innerHTML = `
      <header class="top">
        <h1>Тренажер співбесід<span class="sub">для керуючих магазинів</span></h1>
        <button class="icon-btn" data-go="#/about" aria-label="Як це працює">?</button>
      </header>
      <main class="scroll">
        <div class="hero"><p>Проведіть співбесіду з віртуальним кандидатом за стандартом JYSK. На кожному кроці оберіть одне з трьох питань. Доведіть кожну критичну вимогу (CJF) за STAR — ситуація, завдання, дії, результат — і прийміть рішення на основі фактів.</p></div>
        ${positions.length > 1 ? `<div class="filters">
          <button class="chip ${filter === 'all' ? 'on' : ''}" data-filter="all">Усі</button>
          ${positions.map((p) => `<button class="chip ${filter === p ? 'on' : ''}" data-filter="${esc(p)}">${esc(p)}</button>`).join('')}
        </div>` : ''}
        <div class="section-title">Кандидати (${list.length})</div>
        ${list.length ? list.map((s) => {
          const best = bestFor(s.id);
          return `<button class="card" data-go="#/s/${encodeURIComponent(s.id)}">
            <div class="avatar">${esc(s.candidate.avatar || '🙂')}</div>
            <div class="body">
              <div class="t">${esc(s.title)}</div>
              <div class="m">Складність ${stars(s.difficulty)} · ~${esc(s.duration || 7)} хв</div>
            </div>
            ${best != null ? `<span class="badge ${best >= 80 ? 'good' : ''}">${best}%</span>` : ''}
          </button>`;
        }).join('') : '<div class="empty">Сценаріїв поки немає</div>'}
        ${results.length ? `<button class="secondary" data-go="#/history">Мої результати (${results.length})</button>` : ''}
      </main>`;
  }

  // ---------- бриф перед співбесідою ----------
  function renderBrief(s) {
    const mode = localStorage.getItem(LS_MODE) || 'train';
    app.innerHTML = `
      <header class="top">
        <button class="icon-btn" data-go="#/" aria-label="Назад">←</button>
        <h1>${esc(s.position)}<span class="sub">Перед співбесідою</span></h1>
      </header>
      <main class="scroll">
        <div class="profile">
          <div class="head">
            <div class="avatar">${esc(s.candidate.avatar || '🙂')}</div>
            <div><h2>${esc(s.candidate.name)}${s.candidate.age ? ', ' + esc(s.candidate.age) : ''}</h2>
            <div class="pos">Кандидат на посаду: ${esc(s.position)}</div></div>
          </div>
          ${s.candidate.summary ? `<p><b>Резюме:</b> ${esc(s.candidate.summary)}</p>` : ''}
          ${s.brief ? `<p>${esc(s.brief)}</p>` : ''}
        </div>
        ${s.prep ? `<div class="section-title">Ваша роль на співбесіді</div><div class="profile"><p style="margin:0">${esc(s.prep)}</p></div>` : ''}
        <div class="section-title">Критичні вимоги (CJF) — доведіть кожну за STAR</div>
        <ul class="req-list">${arr(s.requirements).map((r) => `<li><span>☐</span><span><b>${esc(r.title)}</b>${r.description ? `<br><span class="muted">${esc(r.description)}</span>` : ''}</span></li>`).join('')}</ul>
        <div class="star-legend">${STAR.map((x) => `<span><i>${x.k}</i>${x.t}</span>`).join('')}</div>
        <div class="section-title">Режим</div>
        <div class="mode">
          <button data-mode="train" class="${mode === 'train' ? 'on' : ''}"><b>Тренування</b><span>Підказка і бали після кожного питання</span></button>
          <button data-mode="exam" class="${mode === 'exam' ? 'on' : ''}"><b>Іспит</b><span>Як у житті: розбір лише в кінці</span></button>
        </div>
        <button class="primary" data-start="${esc(s.id)}">Почати співбесіду</button>
      </main>`;
  }

  // ---------- співбесіда ----------
  function startGame(id) {
    const s = byId(id);
    game = {
      s, mode: localStorage.getItem(LS_MODE) || 'train',
      stepId: s.start, score: 0, log: [], evidence: {}, evidenceBy: {}, decision: null, stagesSeen: new Set(),
      transcript: [], waiting: false, finished: false, startedAt: Date.now(),
    };
    go('#/play');
  }

  function stageIndex(id) { return STAGES.findIndex((x) => x.id === id); }
  function scenarioStages(s) {
    const used = new Set(Object.values(s.steps).map((st) => st.stage));
    return STAGES.filter((x) => used.has(x.id));
  }
  const starOf = (ev, id) => new Set(ev[id] || []);
  const isProven = (ev, id) => STAR.every((x) => starOf(ev, id).has(x.k));

  function renderChat() {
    const g = game; const s = g.s;
    app.innerHTML = `
      <header class="top">
        <button class="icon-btn" id="quit" aria-label="Завершити">✕</button>
        <div class="avatar" style="width:38px;height:38px;font-size:22px">${esc(s.candidate.avatar || '🙂')}</div>
        <h1>${esc(s.candidate.name)}<span class="sub" id="status">кандидат · ${esc(s.position)}</span></h1>
        ${g.mode === 'train' ? `<span class="score-pill" id="score">${g.score}</span>` : ''}
      </header>
      <div class="stages" id="stages"></div>
      <div class="chat" id="chat" aria-live="polite"></div>
      <div class="choices" id="choices"></div>`;
    document.getElementById('quit').onclick = () => {
      if (confirm('Завершити співбесіду? Прогрес не збережеться.')) { game = null; go('#/'); }
    };
    // відновити переписку (наприклад, після повороту екрана)
    const chat = document.getElementById('chat');
    g.transcript.forEach((m) => chat.appendChild(m.cloneNode(true)));
    updateStages();
    if (g.finished) return showFinish();
    if (!g.waiting) enterStep(g.stepId, g.transcript.length > 0);
  }

  function updateStages() {
    const el = document.getElementById('stages'); if (!el) return;
    const list = scenarioStages(game.s);
    const cur = list.findIndex((x) => x.id === game.s.steps[game.stepId]?.stage);
    el.innerHTML = list.map((st, i) => `<div class="${game.finished || i < cur ? 'done' : i === cur ? 'cur' : ''}">${st.short}</div>`).join('');
  }

  function addNode(cls, html) {
    const chat = document.getElementById('chat'); if (!chat) return null;
    const d = document.createElement('div'); d.className = cls; d.innerHTML = html;
    chat.appendChild(d); game.transcript.push(d.cloneNode(true));
    chat.scrollTop = chat.scrollHeight;
    return d;
  }

  async function candidateSays(lines) {
    for (const line of arr(lines)) {
      const chat = document.getElementById('chat'); if (!chat) return;
      const status = document.getElementById('status');
      const t = document.createElement('div'); t.className = 'typing'; t.innerHTML = '<i></i><i></i><i></i>';
      chat.appendChild(t); chat.scrollTop = chat.scrollHeight;
      if (status) status.textContent = 'друкує…';
      await sleep(Math.min(1900, 450 + String(line).length * 14));
      t.remove();
      if (status) status.textContent = 'кандидат · ' + game.s.position;
      addNode('msg cand', esc(line));
      await sleep(250);
    }
  }

  async function enterStep(id, resumed) {
    const g = game; const st = g.s.steps[id];
    g.stepId = id; updateStages();
    if (!resumed) {
      if (!g.stagesSeen.has(st.stage)) {
        g.stagesSeen.add(st.stage);
        const info = STAGES[stageIndex(st.stage)];
        if (info) addNode('divider', esc(info.long));
      }
      if (st.note) arr(st.note).forEach((n) => addNode('note', esc(n)));
      if (st.say) { g.waiting = true; await candidateSays(st.say); g.waiting = false; }
    }
    if (game !== g) return;
    g.shuffled = g.shuffled && g.shuffled.id === id ? g.shuffled : { id, opts: shuffle(arr(st.options)) };
    const box = document.getElementById('choices'); if (!box) return;
    box.innerHTML = `<div class="hint">Оберіть, що скажете кандидату</div>` +
      g.shuffled.opts.map((o, i) => `<button class="choice" data-i="${i}">${esc(o.text)}</button>`).join('');
    box.scrollTop = 0;
  }

  async function choose(i) {
    const g = game; if (!g || g.waiting) return;
    const st = g.s.steps[g.stepId]; const o = g.shuffled.opts[i];
    g.waiting = true;
    document.getElementById('choices').innerHTML = '';
    addNode('msg me', esc(o.text));
    g.score += o.points;
    if (o.decision) g.decision = { key: o.decision, text: o.text };
    const gained = [];
    for (const [rid, letters] of Object.entries(o.evidence || {})) {
      const have = (g.evidence[rid] ||= []);
      const fresh = letters.filter((l) => !have.includes(l));
      if (!fresh.length) continue;
      have.push(...fresh);
      (g.evidenceBy[rid] ||= []).push({ letters: fresh, text: o.text });
      const title = arr(g.s.requirements).find((r) => r.id === rid)?.title || rid;
      gained.push(`${title}: +${fresh.join(', +')}${isProven(g.evidence, rid) ? ' — перевірено ✔' : ''}`);
    }
    g.log.push({ stage: st.stage, text: o.text, points: o.points, feedback: o.feedback || '' });
    if (g.mode === 'train') {
      const sc = document.getElementById('score'); if (sc) sc.textContent = g.score;
      addNode('fb ' + tone(o.points),
        `<b>${signed(o.points)}</b>${esc(o.feedback || '')}${gained.length ? `<br>STAR · ${esc(gained.join('; '))}` : ''}`);
    }
    await sleep(350);
    if (o.reply) await candidateSays(o.reply);
    if (o.note) { await sleep(200); arr(o.note).forEach((n) => addNode('note', esc(n))); }
    if (game !== g) return;
    g.waiting = false;
    if (o.next === 'end') { g.finished = true; g.stepId = 'end'; updateStages(); return showFinish(); }
    enterStep(o.next);
  }

  function showFinish() {
    const box = document.getElementById('choices'); if (!box) return;
    box.innerHTML = `<button class="primary" style="margin:0" id="fin">Переглянути підсумок</button>`;
    document.getElementById('fin').onclick = () => finish();
  }

  function finish() {
    const g = game; const s = g.s;
    const decision = g.decision?.key || null;
    const reqs = arr(s.requirements);
    const coveredCount = reqs.filter((r) => isProven(g.evidence, r.id)).length;
    const stageScores = {};
    g.log.forEach((l) => { stageScores[l.stage] = (stageScores[l.stage] || 0) + l.points; });
    const result = {
      id: s.id, title: s.title, date: new Date().toISOString(), mode: g.mode,
      score: g.score, max: s.maxScore, pct: pct(g.score, s.maxScore),
      evidence: g.evidence, evidenceBy: g.evidenceBy, coveredCount, total: reqs.length, stageScores,
      decision, decisionText: g.decision?.text || null,
      decisionOk: s.verdict ? decision === s.verdict.correct : null, log: g.log,
      minutes: Math.max(1, Math.round((Date.now() - g.startedAt) / 60000)),
    };
    saveResult({ ...result, log: undefined, evidenceBy: undefined });
    lastResult = result;
    game = null;
    go('#/result');
  }

  // ---------- підсумок ----------
  function renderSummary(r) {
    const s = byId(r.id); if (!s) return go('#/');
    const reqs = arr(s.requirements);
    const C = 2 * Math.PI * 52;
    const color = r.pct >= 80 ? 'var(--good)' : r.pct >= 50 ? '#e0a100' : 'var(--bad)';
    const mistakes = r.log.filter((l) => l.points < 0);
    app.innerHTML = `
      <header class="top">
        <button class="icon-btn" data-go="#/" aria-label="На головну">←</button>
        <h1>Підсумок<span class="sub">${esc(s.title)}</span></h1>
      </header>
      <main class="scroll">
        <div class="result-head">
          <div class="ring">
            <svg width="120" height="120" viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" fill="none" stroke="#e7ecf2" stroke-width="12"/>
            <circle cx="60" cy="60" r="52" fill="none" stroke="${color}" stroke-width="12" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - r.pct / 100)}"/></svg>
            <div class="val">${r.pct}%</div>
          </div>
          <div class="label">${rating(r.pct)}</div>
          <div class="pts">${r.score} з ${r.max} балів · CJF перевірено за STAR: ${r.coveredCount} з ${r.total}</div>
        </div>

        <div class="section-title">Критичні вимоги (CJF) — докази за STAR</div>
        ${reqs.map((q) => {
          const have = starOf(r.evidence, q.id);
          const ok = isProven(r.evidence, q.id);
          const cls = ok ? 'ok' : have.size ? 'part' : 'miss';
          const status = ok ? 'перевірено повністю' : have.size ? 'перевірено частково' : 'не перевірено';
          const by = (r.evidenceBy[q.id] || []).map((e) => `${e.letters.join('')}: «${esc(e.text)}»`).join('<br>');
          return `<div class="cov ${cls}"><div class="row"><span class="ico">${ok ? '✔' : have.size ? '◐' : '✘'}</span><div style="flex:1">
            <div class="cov-head"><b>${esc(q.title)}</b><span class="star">${STAR.map((x) => `<i class="${have.has(x.k) ? 'on' : ''}" title="${x.t}">${x.k}</i>`).join('')}</span></div>
            <div class="note"><b>${status}</b>${!ok && have.size ? ` · бракує: ${STAR.filter((x) => !have.has(x.k)).map((x) => x.t.toLowerCase()).join(', ')}` : ''}</div>
            ${by ? `<div class="note">${by}</div>` : ''}
            ${!ok && q.hint ? `<div class="note">Як дотиснути: ${esc(q.hint)}</div>` : ''}
          </div></div></div>`;
        }).join('')}

        ${s.verdict ? `<div class="section-title">Рішення щодо кандидата</div>
        <div class="verdict">
          <div class="your">${r.decisionOk ? '✔' : '✘'} Ваше рішення: ${esc(r.decisionText || 'не прийнято')}</div>
          ${r.decisionOk ? '' : `<div class="your">Правильно: ${esc(DECISIONS[s.verdict.correct])}</div>`}
          ${esc(s.verdict.explanation || '')}
        </div>` : ''}

        <div class="section-title">Бали за етапами</div>
        <div class="stage-sum">${scenarioStages(s).map((st) => `<div><b>${r.stageScores[st.id] != null ? signed(r.stageScores[st.id]) : '—'}</b>${st.short}</div>`).join('')}</div>

        ${mistakes.length ? `<div class="section-title">Над чим попрацювати (${mistakes.length})</div>
        ${mistakes.map(logItem).join('')}` : ''}

        <div class="section-title">Уся співбесіда крок за кроком</div>
        ${r.log.map(logItem).join('')}

        <button class="primary" data-restart="${esc(s.id)}">Пройти ще раз</button>
        <button class="secondary" id="share">Поділитися результатом</button>
        <button class="secondary" data-go="#/">До списку кандидатів</button>
      </main>`;
    document.getElementById('share').onclick = () => shareResult(r, s);
  }
  function logItem(l) {
    return `<div class="log-item ${tone(l.points)}"><span class="p">${signed(l.points)}</span>
      <div class="q">${esc(l.text)}</div>${l.feedback ? `<div class="f">${esc(l.feedback)}</div>` : ''}</div>`;
  }

  async function shareResult(r, s) {
    const reqs = arr(s.requirements);
    const text = [
      `Тренажер співбесід: ${s.title}`,
      `Результат: ${r.pct}% (${r.score} з ${r.max}), режим: ${r.mode === 'exam' ? 'іспит' : 'тренування'}`,
      `CJF перевірено за STAR: ${r.coveredCount} з ${r.total}`,
      ...reqs.map((q) => { const h = starOf(r.evidence, q.id); return `${isProven(r.evidence, q.id) ? '✔' : h.size ? '◐' : '✘'} ${q.title} [${STAR.map((x) => (h.has(x.k) ? x.k : '·')).join('')}]`; }),
      s.verdict ? `Рішення: ${r.decisionText || '—'} ${r.decisionOk ? '✔' : '✘'}` : '',
    ].filter(Boolean).join('\n');
    try {
      if (navigator.share) { await navigator.share({ text }); return; }
      await navigator.clipboard.writeText(text); toast('Скопійовано — вставте в месенджер');
    } catch { /* користувач скасував */ }
  }

  // ---------- історія ----------
  function renderHistory() {
    const rs = loadResults();
    app.innerHTML = `
      <header class="top">
        <button class="icon-btn" data-go="#/" aria-label="Назад">←</button>
        <h1>Мої результати<span class="sub">зберігаються лише на цьому телефоні</span></h1>
      </header>
      <main class="scroll">
        ${rs.length ? rs.map((r) => `<div class="card"><div class="body"><div class="t">${esc(r.title)}</div>
          <div class="m">${fmtDate(r.date)} · ${r.mode === 'exam' ? 'іспит' : 'тренування'} · CJF ${r.coveredCount}/${r.total}${r.decisionOk == null ? '' : r.decisionOk ? ' · рішення ✔' : ' · рішення ✘'}</div></div>
          <span class="badge ${r.pct >= 80 ? 'good' : ''}">${r.pct}%</span></div>`).join('')
        : '<div class="empty">Ще немає пройдених співбесід</div>'}
        ${rs.length ? '<button class="secondary" id="clear">Очистити історію</button>' : ''}
      </main>`;
    const c = document.getElementById('clear');
    if (c) c.onclick = () => { if (confirm('Видалити всі результати з цього телефону?')) { localStorage.removeItem(LS_RESULTS); renderHistory(); } };
  }

  // ---------- довідка ----------
  function renderAbout() {
    app.innerHTML = `
      <header class="top">
        <button class="icon-btn" data-go="#/" aria-label="Назад">←</button>
        <h1>Як це працює</h1>
      </header>
      <main class="scroll"><div class="about">
        <p><b>Принцип:</b> рішення про кандидата — лише на основі фактів і конкретних доказів, а не інтуїції. Customer First: кандидат, навіть після відмови, залишається нашим клієнтом.</p>
        <p><b>Етапи (Agenda):</b> підготовка (Gap Analysis резюме) → вступ і адженда → кар'єрний шлях і причини переходів → оцінка CJF за STAR → потенціал → особисте і питання кандидата → наступні кроки і терміни → оцінка і зворотний зв'язок.</p>
        <p><b>STAR — доказ кожної критичної вимоги (CJF):</b></p>
        <ul><li><b>S</b> — конкретна ситуація в минулому;</li><li><b>T</b> — завдання чи проблема;</li><li><b>A</b> — дії саме кандидата («я», а не «ми»);</li><li><b>R</b> — вимірюваний результат і висновки.</li></ul>
        <p>CJF вважається <b>доведеною</b>, лише коли зібрано всі чотири елементи. Загальна відповідь чи «ми зробили» — не доказ: дотискайте.</p>
        <p><b>Бали знімаються</b>, коли ви не дослухали, перескочили етап, ставите закриті чи навідні питання, приймаєте «ми» замість «я», погоджуєтесь на відповідь без цифр, ставите недоречні особисті питання або порушуєте правила процесу (HR з посади DSM, Grandfather, рекомендації, відмова телефоном). Співбесіда в будь-якому разі йде далі — як у житті.</p>
        <p><b>Режими:</b> «Тренування» показує підказку і STAR після кожного питання, «Іспит» — лише фінальний розбір.</p>
        <p><b>Ярлик на телефоні:</b> Android (Chrome) — меню ⋮ → «Додати на головний екран». iPhone (Safari) — «Поділитися» → «На екран „Додому“».</p>
        <p style="color:var(--muted);font-size:13px">Результати зберігаються лише на вашому телефоні. Дані нікуди не надсилаються.${DATA.builtAt ? ' Оновлення сценаріїв: ' + esc(fmtDate(DATA.builtAt)) + '.' : ''}</p>
      </div></main>`;
  }

  // ---------- обробка натискань ----------
  app.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.go) return go(b.dataset.go);
    if (b.dataset.filter) { filter = b.dataset.filter; return renderHome(); }
    if (b.dataset.mode) {
      localStorage.setItem(LS_MODE, b.dataset.mode);
      app.querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('on', x === b));
      return;
    }
    if (b.dataset.start) return startGame(b.dataset.start);
    if (b.dataset.restart) return go('#/s/' + encodeURIComponent(b.dataset.restart));
    if (b.dataset.i != null) return choose(Number(b.dataset.i));
  });

  // ---------- старт ----------
  async function init() {
    try {
      const res = await fetch('data/scenarios.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error(res.status);
      DATA = await res.json();
    } catch (e) {
      app.innerHTML = '<div class="loading">Не вдалося завантажити сценарії. Перевірте інтернет і оновіть сторінку.</div>';
      return;
    }
    route();
  }
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
  init();
})();
