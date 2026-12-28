/* Тренажер співбесід — уся логіка застосунку. Без сервера і без ШІ:
   сценарії беруться з data/scenarios.json (збирається з папки scenarios/). */
(function () {
  'use strict';

  // Етапи — за Agenda співбесіди JYSK
  const STAGES = [
    { id: 'prep', short: 'Резюме', long: 'Підготовка: скринінг резюме, Gap Analysis, питання під кандидата' },
    { id: 'present', short: 'Зараз', long: 'Сьогодення: контакт, коротко про JYSK, чому кандидат у пошуку зараз' },
    { id: 'past', short: 'Минуле', long: 'Минуле: кар\'єрний шлях за хронологією' },
    { id: 'cjf', short: 'CJF', long: 'Минуле: CJF і цінності JYSK за STAR — доказ і контрадоказ' },
    { id: 'future', short: 'Майбутнє', long: 'Майбутнє: очікування, амбіції, розвиток' },
    { id: 'ending', short: 'Фінал', long: 'Особисте, питання кандидата і наступні кроки' },
  ];
  const STAR = [
    { k: 'S', t: 'Ситуація' }, { k: 'T', t: 'Завдання' }, { k: 'A', t: 'Дії самого кандидата' }, { k: 'R', t: 'Результат у цифрах і висновки' },
  ];
  const VALUES = [
    { id: 'trader', t: 'Торговець', d: 'орієнтований на покупця, бережливий, надійний, цілеспрямований, професійний' },
    { id: 'colleague', t: 'Колега', d: 'готовий допомогти, поважає колег, гнучкий, відкритий і чесний, позитивний' },
    { id: 'spirit', t: 'Командний дух', d: 'відданий, лояльний, готовий співпрацювати, висловлює думку, представник JYSK' },
  ];
  // Схема STAR для екрана «Перед співбесідою»: чотири кроки прикладу і питання, яким їх дотискати
  const STAR_FLOW = `<div class="star-flow">${[
    ['S', 'Ситуація', 'Коли і де це було?'],
    ['T', 'Завдання', 'Що треба було зробити?'],
    ['A', 'Дії', 'Що зробили саме ви?'],
    ['R', 'Результат', 'Чим закінчилося? Цифри і висновки'],
  ].map(([k, t, q], i) => `<div class="sf s${i}"><i>${k}</i><b>${t}</b><span>${q}</span></div>`).join('')}</div>`;
  const LOGO = `<svg class="logo" viewBox="0 0 512 512" aria-hidden="true"><rect width="512" height="512" rx="112" fill="rgba(255,255,255,.12)"/><path d="M416 228c0-22-18-40-40-40h-6v66c0 38-31 68-68 68h-86v8c0 22 18 40 40 40h86l54 44v-44c11 0 20-9 20-20z" fill="#ffd24a"/><path d="M96 150c0-26 21-46 46-46h170c26 0 46 20 46 46v98c0 26-20 46-46 46H200l-62 50v-50h4c-25 0-46-20-46-46z" fill="#fff"/><circle class="d" cx="170" cy="200" r="16" fill="#0b3d6e"/><circle class="d" cx="227" cy="200" r="16" fill="#0b3d6e"/><circle class="d" cx="284" cy="200" r="16" fill="#0b3d6e"/></svg>`;
  const LS_RESULTS = 'jis.results.v1';
  const LS_MODE = 'jis.mode';
  const LS_VOICE = 'jis.voice';
  const LS_SOUND = 'jis.sound';
  const LS_OUTBOX = 'jis.outbox';
  const LS_AUTH = 'jis.auth';
  // Адреса веб-застосунку Google Apps Script (tools/google-sheet.gs): вхід за кодом з пошти + запис питань у таблицю.
  // Див. docs/ВХІД_ЗА_КОДОМ.md і docs/ГОЛОС_І_ТАБЛИЦЯ.md.
  // Порожня — вхід вимкнено (тренажер відкритий), записи питань чекають у черзі на телефоні.
  const API_URL = 'https://script.google.com/macros/s/AKfycbxhFQxdfkEjWeL2bUjvwCSk5yBjG2igzxFaKnqd8EtibCkG-UhhMFwe40mHvYxYCm5K/exec';
  const SESSION = Math.random().toString(36).slice(2, 10);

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
  const LEVELS = [
    { n: 1, t: 'Легкі кандидати', d: 'Відповідають чітко і дають гарні приклади. Головне — поставити правильні питання і не пропустити контрадоказ.' },
    { n: 2, t: 'Середні кандидати', d: 'Відповідають загально, з «ми» або «я б». Факти треба витягувати уточненнями.' },
    { n: 3, t: 'Складні кандидати', d: 'Викручуються, відповідають двозначно, переводять розмову на інше, хвалять себе. Повертайте до питання і дотискайте STAR.' },
  ];
  // фото кандидата (candidate.photo), якщо є; інакше — емодзі
  const avatarHtml = (s, style = '') => {
    const c = s.candidate || {};
    return `<div class="avatar${c.photo ? ' photo' : ''}"${style ? ` style="${style}"` : ''}>${c.photo
      ? `<img src="${esc(c.photo)}" alt="${esc(c.name || '')}" loading="lazy" onerror="this.parentNode.classList.remove('photo');this.replaceWith(document.createTextNode('${esc(c.avatar || '🙂')}'))">`
      : esc(c.avatar || '🙂')}</div>`;
  };
  const levelOf = (s) => LEVELS.find((l) => l.n === (s.difficulty || 2)) || LEVELS[1];
  const FAST = /[?&]fast\b/.test(location.search); // для автотестів: без затримок
  const sleep = (ms) => new Promise((r) => timers.push(setTimeout(r, FAST ? 0 : ms)));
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
  // Помітне пояснення при ввімкненні голосу: саме зникає за ~4 с, дотик закриває раніше
  function voicePopup() {
    document.querySelectorAll('.voice-pop').forEach((x) => x.remove());
    const d = document.createElement('div'); d.className = 'voice-pop'; d.setAttribute('role', 'status');
    d.innerHTML = '<div class="vp-ico">🎤</div><b>Голосовий режим</b><p>Оберіть варіант і промовте його вголос. Натиснути на нього не можна.</p><div class="vp-bar"></div>';
    const close = () => { d.classList.add('out'); setTimeout(() => d.remove(), 250); };
    d.onclick = close;
    app.appendChild(d); setTimeout(close, 4000);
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
    if (h === 'bank') return renderBank();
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
        ${LOGO}
        <h1>Тренажер співбесід<span class="sub">для керуючих магазинів</span></h1>
        <button class="icon-btn" data-go="#/about" aria-label="Як це працює">?</button>
      </header>
      <main class="scroll">
        <p class="hero-line">Оберіть кандидата і почніть співбесіду</p>
        ${positions.length > 1 ? `<div class="filters">
          <button class="chip ${filter === 'all' ? 'on' : ''}" data-filter="all">Усі</button>
          ${positions.map((p) => `<button class="chip ${filter === p ? 'on' : ''}" data-filter="${esc(p)}">${esc(p)}</button>`).join('')}
        </div>` : ''}
        ${list.length ? LEVELS.map((lv) => { const grp = list.filter((s) => (s.difficulty || 2) === lv.n); return grp.length ? `
        <div class="lvl-group lvl-${lv.n}" aria-label="${esc(lv.t)}">
        ${grp.map((s) => {
          const best = bestFor(s.id);
          return `<button class="card lvl-${lv.n}" data-go="#/s/${encodeURIComponent(s.id)}">
            ${avatarHtml(s)}
            <div class="body">
              <div class="t">${esc(s.candidate.name)}${s.candidate.age ? ', ' + esc(s.candidate.age) : ''}</div>
              <div class="m">${positions.length > 1 && filter === 'all' ? esc(s.position) + ' · ' : ''}~${esc(s.duration || 7)} хв</div>
            </div>
            ${best != null ? `<span class="badge ${best >= 80 ? 'good' : ''}">${best}%</span>` : ''}
          </button>`;
        }).join('')}
        </div>` : ''; }).join('') : '<div class="empty">Сценаріїв поки немає</div>'}
        ${DATA.bank ? `<button class="secondary" data-go="#/bank">📋 Банк питань</button>` : ''}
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
            ${avatarHtml(s)}
            <div><h2>${esc(s.candidate.name)}${s.candidate.age ? ', ' + esc(s.candidate.age) : ''}</h2>
            <div class="pos">Кандидат на посаду: ${esc(s.position)}</div>
            <div class="pos">Складність: ${['легкий','середній','складний'][(levelOf(s).n||1)-1]}</div></div>
          </div>
          ${s.candidate.summary ? `<p><b>Резюме:</b> ${esc(s.candidate.summary)}</p>` : ''}
        </div>
        <div class="section-title">Критичні вимоги (CJF)</div>
        <ul class="req-list">${arr(s.requirements).map((r) => `<li><b>${esc(r.title)}</b></li>`).join('')}</ul>
        <div class="section-title">Як перевіряти: STAR</div>
        ${STAR_FLOW}
        <div class="section-title">Режим</div>
        <div class="mode">
          <button data-mode="train" class="${mode === 'train' ? 'on' : ''}"><b>Тренування</b><span>Підказка і бали одразу</span></button>
          <button data-mode="exam" class="${mode === 'exam' ? 'on' : ''}"><b>Іспит</b><span>Як у житті: розбір у кінці</span></button>
        </div>
        <button class="primary" data-start="${esc(s.id)}">Почати співбесіду</button>
      </main>`;
    animateBrief();
  }
  // Анімація: спершу з'являються CJF, потім по черзі «випадають» S, T, A, R з тихим «пік», наприкінці всі разом блимають.
  // STAR стартує, коли схема на екрані (на телефоні вона часто нижче — тоді при прокрутці).
  function animateBrief() {
    const flow = document.querySelector('.star-flow'); if (!flow) return;
    if (FAST || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    app.querySelector('.req-list')?.classList.add('anim');
    flow.classList.add('wait');
    let started = false;
    const run = () => {
      if (started || !flow.isConnected) return; started = true;
      flow.classList.remove('wait'); flow.classList.add('go');
      // наприкінці S-T-A-R разом — одне легке збільшення і звук sounds/star.mp3 (якщо файл є)
      setTimeout(() => { if (!flow.isConnected) return; flow.classList.add('pulse'); playFile('star'); }, 500 + 4 * 380 + 250);
    };
    const later = () => setTimeout(run, 0);
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); setTimeout(later, 650); } }, { threshold: 0.6 });
      io.observe(flow);
    } else setTimeout(run, 700);
  }

  // ---------- співбесіда ----------
  function startGame(id) {
    const s = byId(id);
    game = {
      s, mode: localStorage.getItem(LS_MODE) || 'train',
      stepId: s.start, score: 0, log: [], evidence: { proof: {}, contra: {} }, evidenceBy: {}, values: {}, stagesSeen: new Set(), usedJumps: new Set(), pressure: 0,
      transcript: [], waiting: false, finished: false, startedAt: Date.now(),
    };
    go('#/play');
  }

  function stageIndex(id) { return STAGES.findIndex((x) => x.id === id); }
  function scenarioStages(s) {
    const used = new Set(Object.values(s.steps).map((st) => st.stage));
    return STAGES.filter((x) => used.has(x.id));
  }
  const KINDS = [{ k: 'proof', t: 'Доказ', long: 'доказ успіху' }, { k: 'contra', t: 'Контра', long: 'контрадоказ (невдача і висновки)' }];
  const starOf = (ev, kind, id) => new Set(((ev || {})[kind] || {})[id] || []);
  const full = (ev, kind, id) => STAR.every((x) => starOf(ev, kind, id).has(x.k));
  const isProven = (ev, id) => KINDS.every((x) => full(ev, x.k, id));
  const anyOf = (ev, id) => KINDS.some((x) => starOf(ev, x.k, id).size);

  // ---------- звуки ----------
  // Власні короткі звуки, синтезовані в браузері (Web Audio) — без файлів і без чужих мелодій.
  const soundOn = () => localStorage.getItem(LS_SOUND) !== '0';
  let actx = null;
  function beep(t0, freq, dur, { type = 'sine', vol = 0.12, to = null } = {}) {
    const o = actx.createOscillator(); const gn = actx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    gn.gain.setValueAtTime(0.0001, t0);
    gn.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    gn.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(gn).connect(actx.destination); o.start(t0); o.stop(t0 + dur + 0.02);
  }
  // Свої звуки: покладіть файл site/sounds/send.mp3, reply.mp3 або pick.mp3 — він гратиме замість синтезованого.
  const SOUND_FILES = { send: 'sounds/send.mp3', reply: 'sounds/reply.mp3', pick: 'sounds/pick.mp3', intro: 'sounds/intro.mp3', click: 'sounds/click.mp3', star: 'sounds/star.mp3', door: 'sounds/door.mp3' };
  const custom = {}; let customLoading = false;
  // Файли декодуються в Web Audio при першому звуці (після дотику користувача) — так працює і на iPhone
  function loadCustom() {
    if (customLoading) return; customLoading = true;
    for (const [k, src] of Object.entries(SOUND_FILES)) {
      fetch(src).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject()))
        .then((buf) => new Promise((ok, no) => actx.decodeAudioData(buf, ok, no)))
        .then((ab) => { custom[k] = ab; }).catch(() => { /* файлу немає — синтезований звук */ });
    }
  }
  // Підготувати звуки заздалегідь, на першому дотику до екрана
  const unlock = () => {
    try { actx ||= new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); loadCustom(); } catch { /* */ }
  };
  if (!FAST) { document.addEventListener('pointerdown', unlock, { once: true }); document.addEventListener('keydown', unlock, { once: true }); }
  // Звук лише з файлу (вступ, клік): якщо файл ще вантажиться — дочекатися; синтезованої заміни немає
  async function playFile(kind) {
    if (FAST || !soundOn()) return;
    try {
      unlock();
      for (let i = 0; i < 20 && !custom[kind]; i++) await new Promise((r) => setTimeout(r, 50));
      if (!custom[kind]) return;
      const src = actx.createBufferSource(); const gn = actx.createGain();
      src.buffer = custom[kind]; gn.gain.value = 0.7; src.connect(gn).connect(actx.destination); src.start();
    } catch { /* */ }
  }
  function sound(kind, n = 0) {
    if (FAST || !soundOn()) return;
    try {
      actx ||= new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      loadCustom();
      if (custom[kind]) {
        const src = actx.createBufferSource(); const gn = actx.createGain();
        src.buffer = custom[kind]; gn.gain.value = 0.7; src.connect(gn).connect(actx.destination); src.start();
        return;
      }
    } catch { return; }
    try {
      actx ||= new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      const t = actx.currentTime + 0.01;
      if (kind === 'tick') { beep(t, [660, 784, 988, 1319][n] || 880, 0.09, { type: 'triangle', vol: 0.07 }); return; } // «ту-ту-ту-ту» для STAR
      if (kind === 'pick') beep(t, 1250, 0.07, { type: 'triangle', vol: 0.06 });          // легкий «тік» на зелене блимання
      if (kind === 'send') beep(t, 520, 0.16, { vol: 0.09, to: 980 });                     // «вжух» — питання відправлено
      if (kind === 'reply') { beep(t, 784, 0.16, { type: 'triangle', vol: 0.1 }); beep(t + 0.11, 1175, 0.24, { type: 'triangle', vol: 0.09 }); } // «дзинь-дзень» — відповідь кандидата
    } catch { /* звук недоступний — не страшно */ }
  }

  function renderChat() {
    const g = game; const s = g.s;
    app.innerHTML = `
      <header class="top">
        <button class="icon-btn" id="quit" aria-label="Завершити">✕</button>
        ${avatarHtml(s, 'width:38px;height:38px;font-size:22px')}
        <h1>${esc(s.candidate.name)}<span class="sub" id="status">кандидат</span></h1>
        <button class="icon-btn voice-tg${voiceOn() ? ' on' : ''}" id="voiceTg" aria-label="Голосовий режим" title="Голосовий режим">🎤</button>
        <button class="icon-btn sound-tg${soundOn() ? ' on' : ''}" id="soundTg" aria-label="Звук" title="Звук">${soundOn() ? '🔔' : '🔕'}</button>
        ${g.mode === 'train' ? `<span class="score-pill" id="score">${g.score}</span>` : ''}
      </header>
      <div class="stages" id="stages"></div>
      <div class="chat" id="chat" aria-live="polite"></div>
      <div class="choices" id="choices"></div>`;
    document.getElementById('voiceTg').onclick = (e) => {
      const on = !voiceOn();
      localStorage.setItem(LS_VOICE, on ? '1' : '0');
      e.currentTarget.classList.toggle('on', on);
      stopListening();
      if (on) voicePopup(); else toast('Режим кнопок: обирайте варіант дотиком');
      if (!game.waiting && !game.finished) renderChoices();
    };
    document.getElementById('soundTg').onclick = (e) => {
      const on = !soundOn();
      localStorage.setItem(LS_SOUND, on ? '1' : '0');
      e.currentTarget.classList.toggle('on', on); e.currentTarget.textContent = on ? '🔔' : '🔕';
      if (on) sound('reply');
      toast(on ? 'Звук увімкнено' : 'Звук вимкнено');
    };
    document.getElementById('quit').onclick = () => {
      if (confirm('Завершити співбесіду? Прогрес не збережеться.')) { game = null; go('#/'); }
    };
    // відновити переписку (наприклад, після повороту екрана)
    const chat = document.getElementById('chat');
    g.transcript.forEach((m) => chat.appendChild(m.cloneNode(true)));
    if (window.ResizeObserver) new ResizeObserver(() => { chat.scrollTop = chat.scrollHeight; }).observe(chat);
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

  // після появи варіантів чат стискається — тримаємо останню репліку на виду
  function stickBottom() {
    const chat = document.getElementById('chat'); if (!chat) return;
    chat.scrollTop = chat.scrollHeight;
    requestAnimationFrame(() => { chat.scrollTop = chat.scrollHeight; });
  }

  function addNode(cls, html) {
    const chat = document.getElementById('chat'); if (!chat) return null;
    const d = document.createElement('div'); d.className = cls; d.innerHTML = html;
    chat.appendChild(d); game.transcript.push(d.cloneNode(true));
    chat.scrollTop = chat.scrollHeight;
    return d;
  }

  async function candidateSays(lines, speaker) {
    for (const line of arr(lines)) {
      const chat = document.getElementById('chat'); if (!chat) return;
      const status = document.getElementById('status');
      const t = document.createElement('div'); t.className = 'typing'; t.innerHTML = '<i></i><i></i><i></i>';
      chat.appendChild(t); chat.scrollTop = chat.scrollHeight;
      if (status) status.textContent = 'друкує…';
      await sleep(Math.min(3200, 600 + String(line).length * 18));
      t.remove();
      if (status) status.textContent = 'кандидат';
      addNode('msg cand', (speaker ? `<span class="who">${esc(speaker)}</span>` : '') + esc(line));
      sound('reply');
      await sleep(250);
    }
  }

  // Кілька варіантів кроку (поле variants у сценарії → кроки «id~1», «id~2»): у кожній грі випадково один.
  function pickVariant(g, id) {
    const st = g.s.steps[id]; if (!st || !st.alt) return id;
    const ids = [id, ...st.alt];
    const forced = new URLSearchParams(location.search).get('variant'); // для перевірки: ?variant=0, 1, 2
    return ids[forced != null ? Number(forced) % ids.length : Math.floor(Math.random() * ids.length)];
  }

  // Зв'язка перед поверненням до сильного питання — щоразу інша, щоб не звучало «Тоді спитаю інакше» шість разів.
  // Нейтральні вступи: такі самі отримують і інші варіанти кроку-«дотиснути», тож вступ не видає правильної відповіді.
  const LEADS = ['Зрозуміло. ', 'Окей. ', 'Добре. ', 'Ясно. ', 'Добре, тоді. '];
  // після «Звісно» / «Так, мабуть» — попросити доказ саме цієї відповіді
  const LEADS_AGREED = ['Супер. ', 'Ясно. ', 'Окей. ', 'Зрозуміло. '];
  const LEADS_SORRY = ['Добре, не будемо про це. ', 'Гаразд, тоді про інше. '];
  const HAS_LEAD = /^(Так,|Зрозуміло|Добре|Розумію|Окей|Ясно|Гаразд|Супер|Чудово|Ну,|Ну\.|От-от|Тоді спитаю|Скажу простіше)/;
  const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
  // Крок-«дотиснути»: сильне питання і решта варіантів отримують різні нейтральні вступи з одного набору.
  function withLeads(g, opts) {
    const p = opts.find((o) => o.probeAsk);
    if (!p) return opts;
    const list0 = p.probeRefused ? LEADS_SORRY : p.probeAgreed ? (p.probeSoft ? LEADS_AGREED.filter((l) => !/Супер|Окей/.test(l)) : LEADS_AGREED) : LEADS;
    // не починати з того самого слова, що й попередня репліка («О, супер, дякую!…» → «Супер. А можете…»)
    const head = String((g.log[g.log.length - 1] || {}).text || '').slice(0, 20).toLowerCase();
    const fresh = list0.filter((l) => !head.includes(l.split(/[ ,.!]/)[0].toLowerCase()));
    const list = fresh.length ? fresh : list0;
    const key = p.probeRefused ? 'leadSorry' : p.probeAgreed ? 'leadAgreed' : 'lead';
    const n0 = (g[key] = (g[key] || 0) + 1) - 1;
    // «а можете навести приклад?» не тричі поспіль: по черзі з іншим формулюванням
    const ex = p.probeAgreed ? ['а можете навести приклад? ', 'а як це було на ділі? '][n0 % 2] : '';
    return opts.map((o, k) => {
      const lead = list[(n0 + k) % list.length];
      // «Ви ж завжди вчасно?» — «Так» → питаємо про протилежний випадок, тож «приклад» сюди не пасує
      if (o.probeAsk && p.probeAgreed && /не встига/i.test(o.probeAsk)) return { ...o, text: lead + 'А бувало й інакше? ' + cap(o.probeAsk) };
      if (o.probeAsk) return { ...o, text: lead + cap(p.probeAgreed && !/приклад|згадайте|пригадайте/i.test(o.probeAsk) ? ex + cap(o.probeAsk) : o.probeAsk) };
      if (p.probeRefused) return { ...o, text: lead + cap(o.text.replace(/^(Зрозуміло|Добре|Розумію)\.\s*/, '')) };
      if (HAS_LEAD.test(o.text)) return o;
      return { ...o, text: lead + o.text };
    });
  }


  // Жива зв'язка (ідея Руса): після гарного прикладу нова тема починається з короткої реакції — «Супер.», «Дякую, гарний приклад.».
  // Вона спільна для всіх варіантів (показується над кнопками), тож нічого не підказує. Не після уточнень тієї ж теми,
  // не там, де варіанти вже мають свій вступ, і не два кроки поспіль. `ack: false` у варіанті — без похвали (невигідна для кандидата історія),
  // `ack: "…"` — своя реакція.
  const ACKS = ['О, супер, дякую! ', 'Супер. ', 'Класно! ', 'Чудово, дякую. ', 'Гарний приклад. ', 'Молодець! ']; // прості живі фрази (Рус, 27.12), не переказ історії
  const ACKS_HONEST = ['Дякую, що чесно розповіли. ', 'Зрозуміло, дякую. '];
  const ACKS_PLAIN = new Set(['Добре. ', 'Зрозуміло. ', 'Дякую. ']); // нейтральні (Рус): можна повторювати, але не двічі поспіль
  const topicOf = (id) => String(id).split('~')[0].replace(/(_(p\d*|r|t|real|stuck|it|b\d+))+$/, '');
  function withAck(g, id, opts) {
    const last = g.log[g.log.length - 1];
    if (!last || !last.praise || String(id).includes('__') || topicOf(id) === topicOf(last.step)) return opts;
    if (!last.ack && g.ackAt != null && g.log.length - g.ackAt < 2) return opts; // загальна реакція — не два кроки поспіль
    if (opts.some((o) => HAS_LEAD.test(o.text) || o.probeAsk)) return opts;
    // своя реакція під історію (`ack` у варіанті) або загальна — без повторів у межах співбесіди
    const used = (g.acksUsed ||= new Set());
    const pool = (last.honest === 'open' ? ['Зрозуміло, дякую. '] : last.honest ? ACKS_HONEST : ACKS).filter((a) => !used.has(a)); // після історії про незгоду — без «чесно»: вона часто закінчується добре
    if (ACKS_PLAIN.has(last.ack) && last.ack === g.lastAck) return opts;
    let ack = last.ack && (ACKS_PLAIN.has(last.ack) || !used.has(last.ack)) ? last.ack : pool[0];
    // своя стримана реакція вже звучала — не підміняти її радісною «Супер.» після невигідної історії
    if (last.ack && ack !== last.ack && !ACKS.includes(last.ack)) ack = ACKS_HONEST.filter((a) => !used.has(a))[0] || 'Дякую. ';
    // «Дякую, що чесно розповіли. …Скажіть чесно: …» — не двічі «чесно» в одній репліці
    if (ack && /чесн/i.test(ack) && opts.some((o) => /чесн/i.test(o.text))) ack = used.has('Зрозуміло, дякую. ') ? null : 'Зрозуміло, дякую. ';
    if (!ack) return opts;
    // дві реакції поспіль з того самого слова («Дякую, що чесно…» → «Дякую.») звучать як повтор
    const w0 = (x) => String(x).split(/[ ,.!]/)[0];
    if (g.lastAck && g.log.length - g.ackAt <= 1 && w0(ack) === w0(g.lastAck)) return opts;
    used.add(ack); g.lastAck = ack;
    g.ackAt = g.log.length;
    return opts.map((o) => ({ ...o, text: ack + o.text }));
  }

  async function enterStep(id, resumed) {
    const g = game; if (!resumed) id = pickVariant(g, id);
    const st = g.s.steps[id];
    g.stepId = id; updateStages();
    if (!resumed) {
      if (!g.stagesSeen.has(st.stage)) {
        g.stagesSeen.add(st.stage);
        const info = STAGES[stageIndex(st.stage)];
        if (info) addNode('divider', esc(info.long));
      }
      if (st.note) arr(st.note).forEach((n) => addNode('note', esc(n)));
      if (st.say) { g.waiting = true; await candidateSays(st.say, st.speaker); g.waiting = false; }
    }
    if (game !== g) return;
    g.shuffled = g.shuffled && g.shuffled.id === id ? g.shuffled : { id, opts: shuffle(withAck(g, id, withLeads(g, dedupeJumps(g, st).map((o) => recall(g, o))))) };
    renderChoices();
  }

  // Перескок на іншу тему (хобі, графік, плани…) — кожен вид показуємо щонайбільше раз за співбесіду: повтор підміняємо іншим.
  // Повернення до сказаного: якщо кандидат на цьому шляху справді це сказав (if_said.match у його репліках),
  // варіант підміняється полями з if_said — так «ви казали…» звучить лише там, де це прозвучало.
  function recall(g, o) {
    const w = o.if_said; if (!w) return o;
    const heard = g.log.some((l) => [].concat(w.match).some((m) => String(l.reply || '').includes(m)));
    if (!heard) return o;
    const { match, ...rest } = w;
    return { ...o, ...rest, if_said: undefined };
  }

  function dedupeJumps(g, st) {
    const opts = arr(st.options); const here = new Set();
    return opts.map((o) => {
      if (!o.jump) return o;
      if (!g.usedJumps.has(o.jump) && !here.has(o.jump)) { here.add(o.jump); g.usedJumps.add(o.jump); return o; }
      const alt = arr(g.s.jumps).find((j) => !g.usedJumps.has(j.jump) && !here.has(j.jump)
        && !(st.stage === 'future' && j.jump === 'future') && !opts.some((x) => x.jump === j.jump));
      if (!alt) return null; // усі перескоки вже траплялися — краще два варіанти, ніж повтор
      here.add(alt.jump); g.usedJumps.add(alt.jump);
      // на звичайному кроці (не «дотиснути») перескок — це нове питання, тож без «Добре.»/«Зрозуміло.» на початку
      const text = g.stepId && !String(g.stepId).includes('__probe') ? alt.text.replace(/^(Добре|Зрозуміло|Розумію)\. /, '') : alt.text;
      return { ...o, text, reply: alt.reply, feedback: alt.feedback, jump: alt.jump, points: Math.min(o.points, -1),
        evidence: undefined, contra: undefined, values: undefined, covers: undefined };
    }).filter(Boolean);
  }

  // Після тиску кандидат закривається і лишається таким до кінця: з 2-го жорсткого питання слабкі питання
  // отримують одне сухе речення (власне питання кандидата лишається), з 4-го — і на сильні без захвату.
  const PRESSURE = /тиск|звинувач|знецін|дискримін|особист|припущ|принизл|принижу|фамільяр|не по суті|вікова|на вік|про сім|підозр|оцінка до рішення/i;
  const DRIFT = /за (його|її) темою|за темою|перескок|збили розмову|віддали розмову|відступом|гроші|зарплат/i;
  function guarded(o, p) {
    if (!o.reply || p < 2) return o.reply;
    const weak = o.points <= 0 || !!o.jump;
    if (!weak && p < 4) return o.reply;
    let t = arr(o.reply).join(' ').replace(/\s*\p{Extended_Pictographic}/gu, '');
    // на сильні питання відповідає повністю, лише без захвату: наступні варіанти можуть спиратися на будь-яку деталь
    if (weak) {
      // одне сухе речення, але власне питання кандидата лишається: на нього відповідає наступний крок
      const parts = t.split(/(?<=[^.]\.|[!?])\s+(?=[А-ЯІЇЄҐA-Z«])/);
      const first = parts[0].replace(/,\s*(але|бо)\s.*$/u, '.');
      t = [first, ...parts.slice(1).filter((x) => /\?$|питання/.test(x))].join(' ');
    }
    return t.replace(/!/g, '.').replace(/\?\.+/g, '?');
  }

  const SUGGEST_BTN = `<button class="link-btn" id="suggest">＋ Своє, влучніше питання</button>`;
  // Спільний початок усіх варіантів (цілими реченнями: «Тепер про ярмарок…», «Коротко про нас: …») показуємо
  // один раз над кнопками, а в кнопках — лише різні кінцівки. У чат, голос і копію діалогу йде повний текст.
  function commonLead(texts) {
    if (texts.length < 2) return '';
    const re = /[^.?!…]*[.?!…]+(?:\s+|$)/g;
    const parts = texts.map((t) => String(t).match(re) || []);
    let lead = '';
    for (let i = 0; ; i++) { const p = parts[0][i]; if (!p || !parts.every((x) => x[i] === p)) break; lead += p; }
    return lead.length < 5 || texts.some((t) => t.length - lead.length < 5) ? '' : lead;
  }

  function renderChoices() {
    const g = game; const box = document.getElementById('choices'); if (!box || !g || !g.shuffled) return;
    const lead = commonLead(g.shuffled.opts.map((o) => o.text));
    const leadHtml = lead ? `<div class="choice-lead">${esc(lead.trim())}</div>` : '';
    const rest = (o) => esc(lead ? o.text.slice(lead.length) : o.text);
    if (!voiceOn()) {
      box.innerHTML = `<div class="hint">Оберіть, що скажете кандидату</div>` + leadHtml +
        g.shuffled.opts.map((o, i) => `<button class="choice" data-i="${i}">${lead ? '<span class="dots">…</span>' : ''}${rest(o)}</button>`).join('') + SUGGEST_BTN;
    } else {
      box.innerHTML = `<div class="hint">Промовте одне з питань — можна своїми словами</div>` + leadHtml +
        g.shuffled.opts.map((o) => `<div class="choice ro">${lead ? '<span class="dots">…</span>' : ''}${rest(o)}</div>`).join('') +
        `<div class="voice-bar">
          ${SR ? `<button class="mic" id="mic" aria-label="Говорити">🎤</button>` : ''}
          <form id="sayForm" class="say-form"><input id="sayInput" autocomplete="off" enterkeyhint="send"
            placeholder="${SR ? 'або напишіть питання' : 'Скажіть через 🎤 на клавіатурі або напишіть'}"><button aria-label="Надіслати">➤</button></form>
        </div>
        <div class="heard" id="heard"></div>` + SUGGEST_BTN;
      if (SR) document.getElementById('mic').onclick = toggleListening;
      document.getElementById('sayForm').onsubmit = (e) => { e.preventDefault(); const v = document.getElementById('sayInput').value.trim(); if (v) handleSaid(v, 'text'); };
    }
    document.getElementById('suggest').onclick = openSuggest;
    box.scrollTop = 0;
    stickBottom();
  }

  async function choose(i, said) {
    const g = game; if (!g || g.waiting) return;
    stopListening();
    const st = g.s.steps[g.stepId]; const o = g.shuffled.opts[i];
    g.waiting = true;
    // обраний варіант коротко блимає зеленим — так видно, що саме зараховано, без зайвих плашок у чаті
    const box = document.getElementById('choices');
    const el = box && [...box.querySelectorAll('.choice:not(.pick)')][i];
    if (el) { box.classList.add('locked'); el.classList.add('picked'); sound('pick'); await sleep(700); }
    if (game !== g) return;
    if (box) { box.classList.remove('locked'); box.innerHTML = ''; }
    addNode('msg me', esc(said || o.text));
    sound('send');
    g.score += o.points;
    const gained = [];
    for (const kind of KINDS) for (const [rid, letters] of Object.entries((kind.k === 'proof' ? o.evidence : o.contra) || {})) {
      const have = (g.evidence[kind.k][rid] ||= []);
      const fresh = letters.filter((l) => !have.includes(l));
      if (!fresh.length) continue;
      have.push(...fresh);
      (g.evidenceBy[rid] ||= []).push({ kind: kind.t, letters: fresh, text: o.text, reply: arr(o.reply).join(' ') });
      const title = arr(g.s.requirements).find((r) => r.id === rid)?.title || rid;
      gained.push(`${title} · ${kind.t.toLowerCase()}: +${fresh.join(', +')}${isProven(g.evidence, rid) ? ' — CJF перевірено ✔' : ''}`);
    }
    for (const v of arr(o.values)) if (!g.values[v]) { g.values[v] = { text: o.text, reply: arr(o.reply).join(' ') }; const vt = VALUES.find((x) => x.id === v); if (vt) gained.push(`цінність «${vt.t}» перевірено`); }
    const bestHere = bestFrom(g.s, g.stepId);
    const top = arr(st.options).reduce((a, c) => c.points + bestFrom(g.s, c.next) > a.points + bestFrom(g.s, a.next) ? c : a);
    const lost = bestHere - (o.points + bestFrom(g.s, o.next));
    let reply = guarded(o, g.pressure);
    // коротка згода на порожню похвалу («Ага.», «Дякую.», «Ну так.»): не та сама двічі поспіль за співбесіду
    const SHORT = ['Ага.', 'Дякую.', 'Ну так.'];
    if (SHORT.includes(reply) && /^(Повірили|Прийняли)/.test(o.feedback || '')) {
      if (reply === g.lastShort) reply = SHORT[(SHORT.indexOf(reply) + 1) % SHORT.length];
      g.lastShort = reply;
    }
    // гарний повний приклад (найкращий хід, STAR до результату) — наступна тема може початися з короткої похвали
    const praise = o.ack !== false && (typeof o.ack === 'string' || [o.evidence, o.contra].some((e) => Object.values(e || {}).some((l) => arr(l).includes('R')))) && lost <= 0 && o.points >= (typeof o.ack === 'string' ? 1 : 2) && g.pressure < 2;
    g.log.push({ step: g.stepId, stage: st.stage, text: o.text, reply: arr(reply).join(' '), points: o.points, feedback: o.feedback || '', lost,
      praise, ack: typeof o.ack === 'string' ? o.ack : undefined, honest: !o.contra || o.contra.energy ? false : o.contra.open ? 'open' : true,
      better: lost > 0 && top !== o ? { text: top.text, points: top.points, feedback: top.feedback || '' } : null });
    if (g.mode === 'train') {
      const sc = document.getElementById('score'); if (sc) sc.textContent = g.score;
      addNode('fb ' + tone(o.points),
        `<b>${signed(o.points)}</b>${esc(o.feedback || '')}${gained.length ? `<br>STAR · ${esc(gained.join('; '))}` : ''}`);
    }
    await sleep(350);
    if (reply) await candidateSays(reply, st.speaker);
    if (o.note) { await sleep(200); arr(o.note).forEach((n) => addNode('note', esc(n))); g.log[g.log.length - 1].note = arr(o.note).join(' '); }
    const nm = g.s.candidate?.name || 'Кандидат';
    // напружується лише від тиску (звинувачення, знецінення, особисте); коли керуючий підіграв чи пішов за темою кандидата — інша реакція
    if (o.points <= -2 && !PRESSURE.test(o.feedback || '') && DRIFT.test(o.feedback || '')) {
      g.drift = (g.drift || 0) + 1;
      if (g.drift === 2 && o.next !== 'end') { const msg = `${nm} охоче говорить про своє, а про роботу в магазині ви поки нічого не дізналися.`; await sleep(200); addNode('note', esc(msg)); g.log[g.log.length - 1].note = msg; }
    }
    if (o.points <= -2 && PRESSURE.test(o.feedback || '')) {
      g.pressure += 1;
      const msg = g.pressure === 2 ? `${nm} помітно напружується: відповідає коротше й обережніше.`
        : g.pressure === 4 ? `${nm} уже насторожі: відповідає сухо й мінімально, щирості в розмові майже не лишилося.` : '';
      // після прощання нотатка вже ні до чого: розмова скінчилася
      if (msg && o.next !== 'end') { await sleep(200); addNode('note', esc(msg)); g.log[g.log.length - 1].note = msg; }
    }
    if (game !== g) return;
    g.waiting = false;
    if (o.next === 'end') { g.finished = true; g.stepId = 'end'; updateStages(); return showFinish(); }
    enterStep(o.next);
  }

  // ---------- голосовий режим ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const voiceOn = () => localStorage.getItem(LS_VOICE) === '1';
  // Слухаємо, доки керуючий не замовкне на PAUSE_MS. Android сам обриває розпізнавання на короткій паузі —
  // тоді тихо перезапускаємо і дописуємо текст. Повторне натискання 🎤 завершує одразу.
  const PAUSE_MS = 3000;      // тиша після останнього слова, після якої зараховуємо
  const WAIT_FIRST_MS = 8000; // скільки чекаємо першого слова
  let rec = null;             // поточний сеанс слухання
  function stopListening() {
    const L = rec; if (!L) return;
    rec = null; clearTimeout(L.timer);
    try { L.r && L.r.abort(); } catch { /* */ }
    const m = document.getElementById('mic'); if (m) m.classList.remove('live');
  }
  function toggleListening() {
    if (rec) return finishListening(rec);
    const L = rec = { done: '', part: '', alts: [], chunks: 0, heardAny: false, timer: null, r: null, errorText: '' };
    document.getElementById('mic').classList.add('live');
    showHeard(L);
    armTimer(L, WAIT_FIRST_MS);
    startChunk(L);
  }
  const fullText = (L) => (L.done + ' ' + L.part).replace(/\s+/g, ' ').trim();
  function showHeard(L, msg) {
    const heard = document.getElementById('heard'); if (!heard) return;
    const t = fullText(L);
    heard.innerHTML = msg ? esc(msg) : t
      ? `${esc(t)}<span class="listen-tip">Договорюйте спокійно. Після паузи ${PAUSE_MS / 1000} с — зарахую. Натисніть 🎤, щоб завершити раніше.</span>`
      : 'Слухаю… Говоріть.';
  }
  function armTimer(L, ms) { clearTimeout(L.timer); L.timer = setTimeout(() => finishListening(L), ms); }
  function startChunk(L) {
    if (rec !== L) return;
    const r = new SR(); L.r = r;
    r.lang = 'uk-UA'; r.interimResults = true; r.continuous = false; r.maxAlternatives = 3; // continuous на Android дублює текст — надійніше короткі шматки
    r.onresult = (e) => {
      if (rec !== L || L.r !== r) return;
      let fin = '', part = '';
      for (const res of e.results) { if (res.isFinal) fin += ' ' + res[0].transcript; else part += ' ' + res[0].transcript; }
      const last = e.results[e.results.length - 1];
      if (last && last.isFinal) L.alts = [...last].map((x) => x.transcript);
      L.part = (fin + ' ' + part).trim();
      L.heardAny = true; L.errorText = '';
      showHeard(L);
      armTimer(L, PAUSE_MS); // заговорили — відлік тиші спочатку
    };
    r.onerror = (e) => {
      if (rec !== L) return;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { stopListening(); showHeard(L, 'Немає доступу до мікрофона. Дозвольте його в налаштуваннях браузера або напишіть питання.'); }
      else if (e.error === 'network') { stopListening(); showHeard(L, 'Розпізнаванню потрібен інтернет.'); }
      // no-speech / aborted — просто перезапустимо в onend
    };
    r.onend = () => {
      if (rec !== L || L.r !== r) return;
      // шматок завершився: фіксуємо текст і слухаємо далі, доки не мине пауза
      if (L.part) { L.done = (L.done + ' ' + L.part).trim(); L.chunks++; }
      L.part = ''; L.r = null;
      setTimeout(() => startChunk(L), 120);
    };
    try { r.start(); } catch { setTimeout(() => startChunk(L), 400); }
  }
  function finishListening(L) {
    if (rec !== L) return;
    const text = fullText(L);
    // альтернативи розпізнавання беремо, лише коли вся фраза — один шматок
    const alts = L.chunks === 0 && !L.done ? L.alts : [];
    stopListening();
    if (text) handleSaid(text, 'voice', alts);
    else showHeard(L, 'Нічого не почув. Натисніть 🎤 і говоріть.');
  }

  // Порівняння сказаного з варіантами: спільні «корені» слів (перші 5 літер), слова, що є в усіх варіантах, важать менше.
  const STOP = new Set('і й та а але що як чи ви вас вам ваш ваша ваше ваші це цей ця ті той та там тут то так ну ось в у на з із зі до від по про для при за над під же б би не ні я ми ти він вона воно вони його її їх мене мені мій моя моє мої був була було були є бути буде якщо коли ще вже дуже теж також тому щоб або чому який яка яке які скажіть розкажіть будь ласка'.split(' '));
  const stems = (t) => [...new Set(String(t).toLowerCase().replace(/[’'`ʼ]/g, '').replace(/[^a-zа-яіїєґ0-9]+/gi, ' ').split(' ')
    .filter((w) => w.length > 1 && !STOP.has(w)).map((w) => w.slice(0, 5)))];
  const near = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && a.slice(0, 4) === b.slice(0, 4));
  function matchOptions(said, opts) {
    const os = opts.map((o) => stems(o.text));
    const df = (w) => os.filter((x) => x.includes(w)).length;
    const ss = stems(said);
    return os.map((ws, i) => {
      if (!ws.length || !ss.length) return { i, score: 0 };
      const wt = (w) => 1 / df(w);
      const total = ws.reduce((a, w) => a + wt(w), 0);
      const hit = ws.reduce((a, w) => a + (ss.some((x) => near(x, w)) ? wt(w) : 0), 0);
      const used = ss.filter((x) => ws.some((w) => near(x, w))).length;
      // частка слів варіанта, які прозвучали, і частка сказаного, що стосується варіанта
      return { i, score: 0.7 * (hit / total) + 0.3 * (used / ss.length) };
    }).sort((a, b) => b.score - a.score);
  }

  function handleSaid(text, via, alts) {
    const g = game; if (!g || g.waiting) return;
    const heard = document.getElementById('heard');
    // з кількох варіантів розпізнавання беремо той, що найкраще збігається
    let best = null;
    for (const t of [text, ...arr(alts)]) { const m = matchOptions(t, g.shuffled.opts); if (!best || m[0].score > best.m[0].score) best = { t, m }; }
    const [a, b] = best.m;
    const sure = a.score >= 0.28 && a.score - (b ? b.score : 0) >= 0.08;
    const entry = { type: via, said: text, score: Math.round(a.score * 100) / 100, sure };
    if (sure) {
      logVoice(entry, a.i);
      return choose(a.i, text);
    }
    if (a.score >= 0.15) {
      // двоє схожих — уточнюємо
      heard.innerHTML = `«${esc(text)}»<br><b>Що саме ви мали на увазі?</b>` +
        best.m.filter((x) => x.score >= 0.15).slice(0, 2).map((x) => `<button class="choice pick" data-pick="${x.i}">${esc(g.shuffled.opts[x.i].text)}</button>`).join('');
      heard.querySelectorAll('[data-pick]').forEach((btn) => { btn.onclick = () => { const i = Number(btn.dataset.pick); logVoice({ ...entry, type: via + '+уточнення' }, i); choose(i, text); }; });
      stickBottom();
      return;
    }
    logVoice({ ...entry, type: via + ' (не розпізнано)' }, null);
    heard.innerHTML = `«${esc(text)}»<br>Вибачте, не зрозумів. Спробуйте ближче до одного з варіантів — або запропонуйте це як своє питання нижче.`;
    stickBottom();
  }

  // ---------- запис у Google Таблицю ----------
  function stepContext() {
    const g = game; const st = g.s.steps[g.stepId];
    const lastCand = [...g.transcript].reverse().find((n) => n.classList.contains('cand'));
    const opts = arr(st.options);
    const best = opts.reduce((a, c) => (c.points + bestFrom(g.s, c.next) > a.points + bestFrom(g.s, a.next) ? c : a));
    return {
      scenario: g.s.id, candidate: g.s.candidate.name, step: g.stepId, stage: st.stage,
      candidateSaid: lastCand ? lastCand.textContent.replace(/^\s+/, '') : '',
      option1: opts[0]?.text || '', option2: opts[1]?.text || '', option3: opts[2]?.text || '', bestOption: best.text,
    };
  }
  function logVoice(entry, i) {
    const o = i == null ? null : game.shuffled.opts[i];
    send({ ...stepContext(), ...entry, matched: o ? o.text : '', matchedPoints: o ? o.points : '' });
  }
  function send(row) {
    const box = (() => { try { return JSON.parse(localStorage.getItem(LS_OUTBOX)) || []; } catch { return []; } })();
    box.push({ ts: new Date().toISOString(), session: SESSION, mode: game ? game.mode : '', ...row });
    try { localStorage.setItem(LS_OUTBOX, JSON.stringify(box.slice(-300))); } catch { /* немає місця */ }
    flushOutbox();
  }
  let flushing = false;
  async function flushOutbox() {
    if (!API_URL || flushing || !navigator.onLine) return;
    let box; try { box = JSON.parse(localStorage.getItem(LS_OUTBOX)) || []; } catch { return; }
    if (!box.length) return;
    flushing = true;
    try {
      // text/plain — щоб браузер не робив попередній CORS-запит, який Apps Script не підтримує
      await fetch(API_URL, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ rows: box, token: auth()?.token }) });
      const now = (() => { try { return JSON.parse(localStorage.getItem(LS_OUTBOX)) || []; } catch { return []; } })();
      localStorage.setItem(LS_OUTBOX, JSON.stringify(now.slice(box.length)));
    } catch { /* немає мережі — спробуємо пізніше */ }
    flushing = false;
  }
  window.addEventListener('online', flushOutbox);

  function openSuggest() {
    const g = game; if (!g || g.waiting) return;
    stopListening();
    const heardEl = document.getElementById('heard');
    const pre = heardEl && /^«/.test(heardEl.textContent) ? heardEl.textContent.match(/^«(.*?)»/)?.[1] || '' : '';
    const box = document.getElementById('choices');
    box.innerHTML = `<div class="suggest">
      <b>Ваше питання на цьому кроці</b>
      <div class="muted small">Ми збираємо питання керуючих і HR, щоб додати найвлучніші в тренажер.</div>
      <textarea id="sgQ" rows="3" placeholder="Яке питання ви поставили б тут?">${esc(pre)}</textarea>
      <textarea id="sgWhy" rows="2" placeholder="Чому воно краще? Яка відповідь — добрий чи тривожний знак? (необов'язково)"></textarea>
      <select id="sgRole"><option value="">Хто ви? (необов'язково)</option><option>Керуючий / керуюча магазину</option><option>Заступник / заступниця керуючого</option><option>HR</option><option>DM / RSS</option><option>Інше</option></select>
      <div class="row2"><button class="secondary" id="sgCancel">Скасувати</button><button class="primary" id="sgSend">Надіслати</button></div>
    </div>`;
    document.getElementById('sgCancel').onclick = renderChoices;
    document.getElementById('sgSend').onclick = () => {
      const q = document.getElementById('sgQ').value.trim();
      if (q.length < 5) { toast('Напишіть питання'); return; }
      send({ ...stepContext(), type: 'своє питання', said: q, comment: document.getElementById('sgWhy').value.trim(), role: document.getElementById('sgRole').value });
      toast('Дякуємо! Ми опрацюємо вашу пропозицію');
      renderChoices();
      const h = document.getElementById('hint') || box.querySelector('.hint');
      if (h) h.textContent = 'Щоб продовжити, оберіть найближчий варіант' + (voiceOn() ? ' — скажіть його' : '');
    };
    box.scrollTop = 0;
  }

  // найкращий можливий бал від кроку до кінця (для розбору «що було б влучніше»)
  function bestFrom(s, id) {
    if (id === 'end') return 0;
    const m = (s._best ||= {});
    if (m[id] == null) m[id] = Math.max(...arr(s.steps[id].options).map((o) => o.points + bestFrom(s, o.next)));
    return m[id];
  }

  function showFinish() {
    const box = document.getElementById('choices'); if (!box) return;
    box.innerHTML = `<button class="primary" style="margin:0" id="fin">Переглянути підсумок</button>`;
    document.getElementById('fin').onclick = () => finish();
  }

  function finish() {
    const g = game; const s = g.s;
    const reqs = arr(s.requirements);
    const coveredCount = reqs.filter((r) => isProven(g.evidence, r.id)).length;
    const stageScores = {};
    g.log.forEach((l) => { stageScores[l.stage] = (stageScores[l.stage] || 0) + l.points; });
    const result = {
      id: s.id, title: s.title, date: new Date().toISOString(), mode: g.mode,
      score: g.score, max: s.maxScore, pct: pct(g.score, s.maxScore),
      evidence: g.evidence, evidenceBy: g.evidenceBy, values: g.values, coveredCount, total: reqs.length, stageScores,
      log: g.log,
      minutes: Math.max(1, Math.round((Date.now() - g.startedAt) / 60000)),
    };
    saveResult({ ...result, log: undefined, evidenceBy: undefined, values: undefined });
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

        <div class="section-title">Самоаналіз: розбір співбесіди</div>
        ${selfHtml(r, s)}

        <div class="section-title">Критичні вимоги (CJF): доказ і контрадоказ за STAR</div>
        ${reqs.map((q) => {
          const ok = isProven(r.evidence, q.id);
          const some = anyOf(r.evidence, q.id);
          const cls = ok ? 'ok' : some ? 'part' : 'miss';
          const status = ok ? 'перевірено: є доказ і контрадоказ' : some ? 'перевірено частково' : 'не перевірено';
          const rows = KINDS.map((kd) => {
            const have = starOf(r.evidence, kd.k, q.id);
            const done = full(r.evidence, kd.k, q.id);
            const miss = STAR.filter((x) => !have.has(x.k)).map((x) => x.k).join(', ');
            return `<div class="star-row"><span class="kind">${kd.t}</span><span class="star">${STAR.map((x) => `<i class="${have.has(x.k) ? 'on' : ''}" title="${x.t}">${x.k}</i>`).join('')}</span>
              <span class="muted">${done ? '✔' : have.size ? 'бракує ' + miss : 'немає'}</span></div>`;
          }).join('');
          const by = (r.evidenceBy[q.id] || []).map((e) => `${e.kind} ${e.letters.join('')}: «${esc(e.text)}»`).join('<br>');
          const tips = [!full(r.evidence, 'proof', q.id) && q.hint ? 'Доказ: ' + esc(q.hint) : '', !full(r.evidence, 'contra', q.id) && q.contra_hint ? 'Контрадоказ: ' + esc(q.contra_hint) : ''].filter(Boolean).join('<br>');
          return `<div class="cov ${cls}"><div class="row"><span class="ico">${ok ? '✔' : some ? '◐' : '✘'}</span><div style="flex:1">
            <b>${esc(q.title)}</b>
            <div class="note"><b>${status}</b></div>
            ${rows}
            ${by ? `<div class="note">${by}</div>` : ''}
            ${tips ? `<div class="note">Як дотиснути:<br>${tips}</div>` : ''}
          </div></div></div>`;
        }).join('')}

        <div class="section-title">Цінності JYSK</div>
        ${VALUES.map((v) => { const got = (r.values || {})[v.id]; return `<div class="cov ${got ? 'ok' : 'miss'}"><div class="row"><span class="ico">${got ? '✔' : '✘'}</span><div><b>${v.t}</b> — ${got ? 'перевірено' : 'не перевірено'}<div class="note">${got ? `«${esc(got.text)}»` : esc(v.d)}</div></div></div></div>`; }).join('')}

        ${s.brief || s.verdict?.explanation ? `<div class="section-title">Хто це був</div><div class="verdict">${s.brief ? `<p>${esc(s.brief)}</p>` : ''}${s.verdict?.explanation ? `<p>${esc(s.verdict.explanation)}</p>` : ''}</div>` : ''}

        <div class="section-title">Бали за етапами</div>
        <div class="stage-sum">${scenarioStages(s).map((st) => `<div><b>${r.stageScores[st.id] != null ? signed(r.stageScores[st.id]) : '—'}</b>${st.short}</div>`).join('')}</div>


        <details class="log-toggle"><summary class="primary"><span class="lt-open">Уся співбесіда крок за кроком</span><span class="lt-close">Згорнути співбесіду</span></summary>
        ${r.log.map(logItem).join('')}
        </details>

        <button class="primary" data-restart="${esc(s.id)}">Пройти ще раз</button>
        <button class="secondary" id="copyDialog">Скопіювати весь діалог для розбору</button>
        <button class="secondary" id="share">Поділитися результатом</button>
        <button class="secondary" data-go="#/">До списку кандидатів</button>
      </main>`;
    document.getElementById('share').onclick = () => shareResult(r, s);
    document.getElementById('copyDialog').onclick = () => copyDialog(r, s);
  }
  // Повний діалог з балами і кроками — щоб надіслати на розбір і знайти нелогічні місця
  async function copyDialog(r, s) {
    const name = s.candidate?.name || 'Кандидат';
    const text = [
      `Діалог: ${s.title} · ${r.pct}% (${r.score} з ${r.max})`, '',
      ...r.log.flatMap((l, i) => [
        `${i + 1}. [${l.step || l.stage}] Я (${signed(l.points).trim()}): ${l.text}`,
        ...(l.reply ? [`   ${name}: ${l.reply}`] : []),
        ...(l.feedback ? [`   Підказка: ${l.feedback}`] : []),
        ...(l.note ? [`   (${l.note})`] : []),
        '',
      ]),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text); toast('Діалог скопійовано — вставте в чат для розбору');
    } catch {
      try { if (navigator.share) await navigator.share({ text }); } catch { /* скасовано */ }
    }
  }
  // Самоаналіз керуючого: де втрачено бали, що було б влучніше, що лишилося неперевіреним
  function plural(n, one, few, many) {
    const a = Math.abs(n) % 100, b = a % 10;
    return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many;
  }
  function selfReview(r, s) {
    const reqs = arr(s.requirements);
    const st = (id) => STAGES.find((x) => x.id === id)?.short || id;
    const errors = r.log.filter((l) => l.points < 0);
    const weak = r.log.filter((l) => l.points >= 0 && (l.lost || 0) > 0);
    const gaps = [];
    for (const q of reqs) for (const kd of KINDS) if (!full(r.evidence, kd.k, q.id)) {
      const have = starOf(r.evidence, kd.k, q.id);
      gaps.push(`${q.title} — ${kd.long}: ${have.size ? 'бракує ' + STAR.filter((x) => !have.has(x.k)).map((x) => x.k).join(', ') : 'не запитали'}`);
    }
    const avail = new Set(Object.values(s.steps).flatMap((x) => arr(x.options).flatMap((o) => arr(o.values))));
    for (const v of VALUES) if (avail.has(v.id) && !(r.values || {})[v.id]) gaps.push(`Цінність «${v.t}» не перевірили`);
    const lostTotal = r.max - r.score;
    return { errors, weak, gaps, lostTotal, st };
  }
  function reviewItem(l, st) {
    return `<div class="log-item ${tone(l.points)}"><span class="p">${signed(l.points)}</span>
      <div class="q"><span class="muted">${esc(st(l.stage))} · </span>${esc(l.text)}</div>
      ${l.feedback ? `<div class="f">${esc(l.feedback)}</div>` : ''}
      ${l.better ? `<div class="f better">Влучніше: «${esc(l.better.text)}»${l.better.feedback ? ` — ${esc(l.better.feedback)}` : ''}</div>` : ''}</div>`;
  }
  function selfHtml(r, s) {
    const v = selfReview(r, s);
    if (!v.lostTotal && !v.gaps.length)
      return `<div class="verdict self"><div class="your">✔ Якісно проведена співбесіда</div>Усі CJF перевірені доказом і контрадоказом, цінності охоплені, жодного втраченого бала. Спробуйте режим «Іспит» або інший сценарій.</div>`;
    return `<div class="verdict self">
        <div class="your">${v.lostTotal ? `Чому не 100%: втрачено ${v.lostTotal} ${plural(v.lostTotal, 'бал', 'бали', 'балів')}` : 'Бали — 100%, але є що доперевірити'}</div>
        <ul>
          ${v.errors.length ? `<li>Помилок: <b>${v.errors.length}</b> — не звернули увагу на сигнал, збили розмову або поспішили з висновком.</li>` : ''}
          ${v.weak.length ? `<li>Невлучних або слабких питань: <b>${v.weak.length}</b> — питання було, але не найсильніше.</li>` : ''}
          ${v.gaps.length ? `<li>Лишилося неперевіреним: <b>${v.gaps.length}</b>.</li>` : ''}
        </ul></div>
      ${v.errors.length ? `<div class="sub-title">Помилки</div>${v.errors.map((l) => reviewItem(l, v.st)).join('')}` : ''}
      ${v.weak.length ? `<div class="sub-title">Невлучні або слабкі питання</div>${v.weak.map((l) => reviewItem(l, v.st)).join('')}` : ''}
      ${v.gaps.length ? `<div class="sub-title">Що лишилося неперевіреним</div><div class="verdict self"><ul>${v.gaps.map((g) => `<li>${esc(g)}</li>`).join('')}</ul></div>` : ''}
      <div class="sub-title">Питання до себе</div>
      <div class="verdict self"><ul>
        <li>Який сигнал кандидата лишився поза увагою і чому?</li>
        <li>Де загальна відповідь чи «ми» пройшли замість конкретного прикладу?</li>
        <li>Що спитаю інакше на наступній реальній співбесіді?</li>
      </ul></div>`;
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
      ...reqs.map((q) => `${isProven(r.evidence, q.id) ? '✔' : anyOf(r.evidence, q.id) ? '◐' : '✘'} ${q.title} ` + KINDS.map((kd) => { const h = starOf(r.evidence, kd.k, q.id); return `${kd.t.toLowerCase()} [${STAR.map((x) => (h.has(x.k) ? x.k : '·')).join('')}]`; }).join(' ')),
      ...(() => { const v = selfReview(r, s); return [
        '', `Самоаналіз: втрачено ${v.lostTotal} б.`,
        ...v.errors.map((l) => `  ✘ ${l.text}${l.better ? ` → влучніше: ${l.better.text}` : ''}`),
        ...v.weak.map((l) => `  ◐ ${l.text}${l.better ? ` → влучніше: ${l.better.text}` : ''}`),
        ...(v.gaps.length ? ['Не перевірено:', ...v.gaps.map((g) => '  • ' + g)] : []),
      ]; })(),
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
          <div class="m">${fmtDate(r.date)} · ${r.mode === 'exam' ? 'іспит' : 'тренування'} · CJF ${r.coveredCount}/${r.total}</div></div>
          <span class="badge ${r.pct >= 80 ? 'good' : ''}">${r.pct}%</span></div>`).join('')
        : '<div class="empty">Ще немає пройдених співбесід</div>'}
        ${rs.length ? '<button class="secondary" id="clear">Очистити історію</button>' : ''}
      </main>`;
    const c = document.getElementById('clear');
    if (c) c.onclick = () => { if (confirm('Видалити всі результати з цього телефону?')) { localStorage.removeItem(LS_RESULTS); renderHistory(); } };
  }

  // ---------- банк питань ----------
  function renderBank() {
    const b = DATA.bank; if (!b) return go('#/');
    app.innerHTML = `
      <header class="top">
        <button class="icon-btn" data-go="#/" aria-label="Назад">←</button>
        <h1>Банк питань<span class="sub">для підготовки до реальної співбесіди</span></h1>
      </header>
      <main class="scroll bank">
        ${b.intro ? `<div class="hero"><p>${esc(b.intro)}</p></div>` : ''}
        ${arr(b.sections).map((sec) => `<div class="blk"><h3>${esc(sec.title)}</h3>${sec.intro ? `<p>${esc(sec.intro)}</p>` : ''}
          ${arr(sec.groups).map((g) => `${g.name ? `<div class="sub-t">${esc(g.name)}</div>` : ''}<ul>${arr(g.items).map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`).join('')}
        </div>`).join('')}
      </main>`;
  }

  // ---------- довідка ----------
  function renderAbout() {
    app.innerHTML = `
      <header class="top">
        <button class="icon-btn" data-go="#/" aria-label="Назад">←</button>
        <h1>Як це працює</h1>
      </header>
      <main class="scroll"><div class="about">
        <p><b>Мета:</b> допомогти керуючим, передусім новим, знаходити продавців-консультантів з потенціалом — тих, хто хоче рости і в майбутньому може стати талантом. Тому у фазі «Майбутнє» завжди перевіряйте, чи хоче кандидат розвиватися.</p>
        <p><b>Складність кандидатів:</b> ${LEVELS.map((l) => `<b>${l.t.split(' ')[0].toLowerCase()}</b> — ${l.d.charAt(0).toLowerCase() + l.d.slice(1)}`).join(' ')}</p>
        <p><b>Принцип:</b> рішення про кандидата — лише на основі фактів і конкретних доказів, а не інтуїції. Customer First: кандидат, навіть після відмови, залишається нашим покупцем.</p>
        <p><b>Фази інтерв'ю:</b> співбесіда в грі починається одразу з привітання; резюме — коротка довідка перед стартом. Сьогодення (контакт, коротко про JYSK, чому в пошуку зараз) → Минуле (кар'єрний шлях за хронологією) → CJF → Майбутнє → Особисте, питання кандидата і наступні кроки. У кінці — розбір: які питання були помилкою, що варто було спитати замість них і що лишилося неперевіреним.</p>
        <p><b>STAR — для кожної критичної вимоги (CJF):</b></p>
        <ul><li><b>S</b> — конкретна ситуація в минулому;</li><li><b>T</b> — завдання чи проблема;</li><li><b>A</b> — дії саме кандидата («я», а не «ми»);</li><li><b>R</b> — вимірюваний результат і висновки.</li></ul>
        <p>Кожну CJF перевіряють двічі: <b>доказом</b> (приклад успіху) і <b>контрадоказом</b> (провал, конфлікт, помилка — і що кандидат з цього виніс). CJF перевірено, лише коли обидва зібрано за STAR повністю.</p>
        <p><b>Пастки інтерв'юера:</b> «Дзеркало» — хочеться взяти схожого на себе; ореол — впевненість, освіта чи досвід затьмарюють факти; ярлики — «студентка», «блогерка», «стрибун» замість питань.</p>
        <p><b>Бали знімаються</b>, коли ви не дослухали, перескочили фазу, ставите закриті чи навідні питання, приймаєте «ми» замість «я» або «я б зробив» замість реального випадку, погоджуєтесь на відповідь без цифр, ставите недоречні особисті питання, піддаєтеся пасткам. Співбесіда в будь-якому разі йде далі — як у житті.</p>
        <p><b>Голосовий режим (🎤 угорі під час співбесіди):</b> варіанти видно, але натиснути їх не можна — промовте питання вголос, можна своїми словами. Тренажер сам визначить, який варіант ви обрали. Якщо мікрофон не працює (буває на iPhone), напишіть питання або скористайтеся 🎤 на клавіатурі. Під варіантами є кнопка «＋ Своє, влучніше питання».</p>
        <p><b>Режими:</b> «Тренування» показує підказку і STAR після кожного питання, «Іспит» — лише фінальний розбір.</p>
        <p><b>Ярлик на телефоні:</b> Android (Chrome) — меню ⋮ → «Додати на головний екран». iPhone (Safari) — «Поділитися» → «На екран „Додому“».</p>
        ${auth() ? `<p style="color:var(--muted);font-size:13px">Ви увійшли як <b>${esc(auth().email)}</b>. <button class="link-btn" data-logout="1">Вийти</button></p>` : ''}
        <p style="color:var(--muted);font-size:13px">Результати зберігаються лише на вашому телефоні. Надсилаються лише питання, сказані в голосовому режимі, і ваші пропозиції питань${auth() ? ' (разом з вашою робочою поштою)' : ''} — щоб покращувати тренажер. Розпізнавання голосу робить браузер (потрібен інтернет).${DATA.builtAt ? ' Оновлення сценаріїв: ' + esc(fmtDate(DATA.builtAt)) + '.' : ''}</p>
      </div></main>`;
  }

  // ---------- обробка натискань ----------
  app.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (!b.closest('#choices')) playFile('click'); // легкий клік на кнопках інтерфейсу (не на варіантах у чаті)
    if (b.dataset.logout) return logout();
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

  // ---------- вхід за кодом з пошти ----------
  const auth = () => { try { const a = JSON.parse(localStorage.getItem(LS_AUTH)); return a && a.token && a.exp > Date.now() ? a : null; } catch { return null; } };
  async function api(body) {
    // text/plain — щоб браузер не робив попередній CORS-запит, який Apps Script не підтримує
    const res = await fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
    return res.json();
  }
  const AUTH_ERR = {
    not_allowed: 'Ця пошта не має доступу. Використайте робочу пошту JYSK.',
    too_soon: 'Код уже надіслано. Новий можна отримати за хвилину.',
    too_many: 'Забагато спроб на сьогодні. Спробуйте завтра.',
    quota: 'Сервіс тимчасово перевантажений. Спробуйте пізніше.',
    wrong_code: 'Невірний код.',
    expired: 'Код застарів. Отримайте новий.',
    bad_request: 'Щось пішло не так. Оновіть сторінку.',
    server: 'Щось пішло не так. Спробуйте ще раз.',
  };
  function logout() { localStorage.removeItem(LS_AUTH); location.hash = ''; renderLogin(); }
  // Перевірка в фоні: якщо людину прибрали зі списку доступу — вихід. Без інтернету працює далі.
  async function recheck() {
    const a = auth(); if (!a || !navigator.onLine) return;
    try { const r = await api({ action: 'check', token: a.token }); if (r && r.ok === false) logout(); } catch { /* офлайн */ }
  }
  function renderLogin(step = 'email', email = '') {
    hideSplash();
    app.innerHTML = `
      <header class="top">${LOGO}<h1>Тренажер співбесід<span class="sub">для керуючих магазинів</span></h1></header>
      <main class="scroll"><form class="login" id="login" novalidate>
        <h2>Вхід</h2>
        ${step === 'email' ? `
          <p>Введіть робочу пошту — надішлемо 4-значний код.</p>
          <input id="l-email" type="email" inputmode="email" autocomplete="email" placeholder="name@jysk.com" value="${esc(email)}" required>
          <button class="primary" type="submit">Отримати код</button>` : `
          <p>Код надіслано на <b>${esc(email)}</b>. Перевірте також «Спам».</p>
          <input id="l-code" class="code" inputmode="numeric" autocomplete="one-time-code" maxlength="4" pattern="[0-9]{4}" placeholder="••••" required>
          <button class="primary" type="submit">Увійти</button>
          <div class="row2"><button class="link-btn" type="button" id="l-back">Інша пошта</button><button class="link-btn" type="button" id="l-again">Надіслати ще раз</button></div>`}
        <p class="l-err" id="l-err" role="alert"></p>
        <p class="l-note">Вхід запам'ятовується на цьому телефоні на 30 днів.</p>
      </form></main>`;
    const form = document.getElementById('login');
    const err = (t) => { document.getElementById('l-err').textContent = t || ''; };
    const busy = (on) => form.querySelectorAll('button').forEach((b) => { b.disabled = on; });
    const sendCode = async (to) => {
      busy(true); err('');
      try {
        const r = await api({ action: 'send_code', email: to });
        if (r.ok || r.error === 'too_soon') return renderLogin('code', to);
        err(AUTH_ERR[r.error] || AUTH_ERR.server);
      } catch { err('Немає зв\'язку. Перевірте інтернет.'); }
      busy(false);
    };
    if (step === 'email') {
      const inp = document.getElementById('l-email'); inp.focus();
      form.onsubmit = (e) => {
        e.preventDefault();
        const v = inp.value.trim().toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) return err('Перевірте адресу пошти.');
        sendCode(v);
      };
      return;
    }
    const inp = document.getElementById('l-code'); inp.focus();
    inp.oninput = () => { inp.value = inp.value.replace(/\D/g, '').slice(0, 4); if (inp.value.length === 4) form.requestSubmit(); };
    document.getElementById('l-back').onclick = () => renderLogin('email', email);
    document.getElementById('l-again').onclick = () => sendCode(email);
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (inp.value.length !== 4) return err('Введіть 4 цифри з листа.');
      busy(true); err('');
      try {
        const r = await api({ action: 'verify', email, code: inp.value });
        if (r.ok) { localStorage.setItem(LS_AUTH, JSON.stringify({ token: r.token, email: r.email, exp: r.exp })); playFile('door'); return start(); }
        err((AUTH_ERR[r.error] || AUTH_ERR.server) + (r.left ? ` Залишилось спроб: ${r.left}.` : ''));
        if (r.error === 'expired' || r.error === 'not_allowed') setTimeout(() => renderLogin('email', email), 1800);
        inp.value = '';
      } catch { err('Немає зв\'язку. Перевірте інтернет.'); }
      busy(false);
    };
  }

  // ---------- старт ----------
  async function init() {
    if (API_URL && !auth()) return renderLogin();
    start();
  }
  async function start() {
    try {
      const res = await fetch('data/scenarios.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error(res.status);
      DATA = await res.json();
    } catch (e) {
      app.innerHTML = '<div class="loading">Не вдалося завантажити сценарії. Перевірте інтернет і оновіть сторінку.</div>';
      return;
    }
    route();
    hideSplash();
    flushOutbox();
    if (API_URL) recheck();
  }
  // Заставка: показується раз за сеанс і чекає дотику до «Почати». Браузер дозволяє звук лише після дотику,
  // тож саме ця кнопка дає intro звучати щоразу.
  const spGo = document.getElementById('spGo');
  if (spGo) spGo.onclick = () => {
    if (soundOn()) { try { const a = new Audio('sounds/intro.mp3'); a.volume = 0.7; a.play().catch(() => {}); } catch { /* */ } }
    const sp = document.getElementById('splash');
    try { sessionStorage.setItem('jis.splash', '1'); } catch { /* приватний режим */ }
    sp.classList.add('out'); setTimeout(() => sp.remove(), 500);
  };
  function hideSplash() { /* заставка ховається кнопкою «Почати» */ }
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
  init();
})();
