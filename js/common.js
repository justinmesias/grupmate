/* GrupMate — shared helpers, activity types, results renderers, scoring.
 * © 2026 John Justin C. Mesias. All rights reserved.
 */
(function () {
  const UB = (window.UB = window.UB || {});

  // ---------- version (change both when you update the app) ----------
  UB.VERSION = '1.13.5';
  UB.UPDATED = 'Dec 22, 2026';

  // ---------- tiny DOM helpers ----------
  UB.$ = (s, r = document) => r.querySelector(s);
  UB.$$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  UB.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  UB.h = function (tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'html') e.innerHTML = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    kids.flat().forEach((k) => { if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k)); });
    return e;
  };
  UB.footer = () => UB.h('footer', { class: 'copy' }, UB.themePicker(), '© 2026 John Justin C. Mesias. All rights reserved.', UB.h('br'), 'Version ' + UB.VERSION + ' · Updated ' + UB.UPDATED, UB.updateBox());

  // ---------- "Check for updates" (same idea as TsekMate, SolbMate and KlasMate) ----------
  UB.updateBox = () => {
    const msg = UB.h('p', { class: 'upd-msg', role: 'status' });
    const label = UB.h('span', {}, 'Check for updates');
    const btn = UB.h('button', { type: 'button', class: 'upd-btn', onclick: async () => {
      const say = (m) => { msg.textContent = m; };
      if (!navigator.onLine) return say('You are offline. Connect to the internet, then check again.');
      btn.disabled = true; label.textContent = 'Checking…'; say('');
      try {
        const js = await (await fetch('js/common.js?check=' + Date.now(), { cache: 'no-store' })).text();
        const live = (js.match(/VERSION\s*=\s*['"]([\d.]+)['"]/) || [])[1];
        if (!live) throw new Error('no version');
        const newer = live.split('.').map(Number), mine = UB.VERSION.split('.').map(Number);
        let cmp = 0; for (let i = 0; i < Math.max(newer.length, mine.length) && !cmp; i++) cmp = (newer[i] || 0) - (mine[i] || 0);
        if (cmp <= 0) { btn.disabled = false; label.textContent = 'Check for updates'; return say('You have the latest version (v' + UB.VERSION + ').'); }
        label.textContent = 'Updating to v' + live + '…';
        // refresh this page's saved copy, then reload; answers and saved sessions are not touched
        await Promise.all(['index.html', 'host.html', 'play.html', location.href].map((u) => fetch(u, { cache: 'reload' }).catch(() => {})));
        location.reload();
      } catch (e) { btn.disabled = false; label.textContent = 'Check for updates'; say('Could not check right now. Try again in a minute.'); }
    } }, label);
    return UB.h('div', { class: 'upd-box' }, btn, msg);
  };

  // ---------- color themes (saved on this device) ----------
  UB.THEMES = [['green', 'GrupMate', '#014421', '#f3aa2c'], ['ocean', 'Ocean', '#0b5c7a', '#2bb3e0'], ['sunset', 'Sunset', '#9a3412', '#f59e0b'], ['grape', 'Grape', '#5b2a86', '#ec6fa4']];
  UB.setTheme = (t) => { try { localStorage.setItem('grupmate_theme', t); } catch (e) { /* private mode */ } document.documentElement.dataset.theme = t; };
  try { document.documentElement.dataset.theme = localStorage.getItem('grupmate_theme') || 'green'; } catch (e) { /* private mode */ }
  UB.themePicker = () => UB.h('div', { class: 'theme-pick', 'aria-label': 'Color theme' }, UB.h('span', {}, 'Theme'),
    ...UB.THEMES.map(([k, label, c1, c2]) => UB.h('button', { type: 'button', title: label, 'aria-label': label + ' theme', class: 'theme-dot' + (document.documentElement.dataset.theme === k ? ' on' : ''),
      style: { background: 'linear-gradient(135deg,' + c1 + ' 50%,' + c2 + ' 50%)' },
      onclick: (e) => { UB.setTheme(k); e.currentTarget.parentNode.querySelectorAll('.theme-dot').forEach((b) => b.classList.toggle('on', b === e.currentTarget)); } })));

  // ---------- installable app ----------
  if ('serviceWorker' in navigator && location.protocol === 'https:') { window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {})); }
  let installEvt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; document.querySelectorAll('.install-box').forEach((b) => b.replaceWith(UB.installBox())); });
  UB.isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  UB.installBox = () => {
    if (UB.isStandalone()) return UB.h('span', { class: 'install-box hidden' });
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (installEvt) return UB.h('div', { class: 'install-box' }, UB.h('button', { class: 'btn ghost small', onclick: async () => { installEvt.prompt(); await installEvt.userChoice.catch(() => {}); installEvt = null; } }, '📲 Install the GrupMate app'));
    if (ios) return UB.h('div', { class: 'install-box' }, UB.h('small', {}, '📲 Get the app: tap ', UB.h('b', {}, 'Share'), ' then ', UB.h('b', {}, 'Add to Home Screen'), '.'));
    return UB.h('span', { class: 'install-box hidden' });
  };

  // ---------- math (KaTeX, loaded only when a page has math) ----------
  const KATEX = 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/';
  let katexP = null;
  UB.hasMath = (s) => /\$[^$\n]+\$|\\\(.+?\\\)|\\\[.+?\\\]/s.test(s || '');
  UB.loadMath = () => katexP || (katexP = new Promise((res, rej) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = KATEX + 'katex.min.css'; document.head.append(css);
    const s1 = document.createElement('script'); s1.src = KATEX + 'katex.min.js'; s1.onerror = rej;
    s1.onload = () => { const s2 = document.createElement('script'); s2.src = KATEX + 'contrib/auto-render.min.js'; s2.onload = res; s2.onerror = rej; document.head.append(s2); };
    document.head.append(s1);
  }));
  // Questions and answer choices get full-size math (\\displaystyle) by default; other text stays compact.
  const BIG_MATH = '.play-q, .qtxt, .choice, .rank-tap, .stage-q, .quiz-opt, .bar-label, .scale-label, .rep-q, .my-text, .math-preview, .type-q';
  const mathOpts = (big) => ({
    delimiters: [{ left: '$$', right: '$$', display: true }, { left: '$', right: '$', display: false }, { left: '\\(', right: '\\)', display: false }, { left: '\\[', right: '\\]', display: true }],
    throwOnError: false, ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code', 'option', 'input', 'select'],
    preProcess: big ? (m) => (/\\(display|text|script)style/.test(m) ? m : '\\displaystyle ' + m) : undefined
  });
  UB.renderMath = (root) => {
    if (!root || !UB.hasMath(root.textContent)) return;
    UB.loadMath().then(() => {
      root.querySelectorAll(BIG_MATH).forEach((el) => { if (UB.hasMath(el.textContent)) window.renderMathInElement(el, mathOpts(true)); });
      if (root.matches && root.matches(BIG_MATH)) window.renderMathInElement(root, mathOpts(true));
      window.renderMathInElement(root, mathOpts(false));
    }).catch(() => { katexP = null; });
  };
  let mathTimer = null;
  new MutationObserver(() => { clearTimeout(mathTimer); mathTimer = setTimeout(() => UB.renderMath(document.body), 120); })
    .observe(document.documentElement, { childList: true, subtree: true, characterData: true });

  // ---------- device token (proves this phone owns its answers/questions) ----------
  UB.token = () => {
    let t = null; try { t = localStorage.getItem('grupmate_token'); } catch (e) { /* private mode */ }
    if (!t) { t = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''); try { localStorage.setItem('grupmate_token', t); } catch (e) { /* private mode */ } }
    return t;
  };
  // Live updates can leave out big unchanged columns (like the deck): keep the old value then.
  UB.mergeRow = (old, row) => { const out = Object.assign({}, old || {}); Object.keys(row || {}).forEach((k) => { if (row[k] !== undefined && row[k] !== null) out[k] = row[k]; }); return out; };
  UB.uid = () => Math.random().toString(36).slice(2, 10);
  UB.fmtCode = (c) => String(c || '').replace(/^(\d{3})(\d{3})$/, '$1 $2');
  UB.normCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  UB.validCode = (c) => /^[A-Z0-9]{4,12}$/.test(c);
  UB.toast = function (msg, kind = '') {
    let box = UB.$('#toasts');
    if (!box) { box = UB.h('div', { id: 'toasts' }); document.body.append(box); }
    const t = UB.h('div', { class: 'toast ' + kind }, msg);
    box.append(t);
    setTimeout(() => t.classList.add('out'), 2600);
    setTimeout(() => t.remove(), 3100);
  };
  UB.debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  UB.baseUrl = () => location.href.replace(/[^/]*([?#].*)?$/, '');
  UB.joinUrl = (code) => UB.baseUrl() + 'play.html?code=' + code + (UB.api.mode === 'demo' ? '&demo' : '');
  UB.shortJoin = () => UB.baseUrl().replace(/^https?:\/\//, '').replace(/\/$/, '');

  // Participant id: per tab in demo mode (so several tabs = several players), per browser in live mode.
  UB.pid = function () {
    const store = UB.api.mode === 'demo' ? sessionStorage : localStorage;
    let id = store.getItem('grupmate_pid');
    if (!id) { id = crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)); store.setItem('grupmate_pid', id); }
    return id;
  };
  UB.store = () => (UB.api.mode === 'demo' ? sessionStorage : localStorage);

  UB.errorText = (e) => ({
    no_session: 'That code does not match any session.',
    not_active: 'This activity is closed already.',
    locked: 'Responses are locked for now.',
    not_host: 'You are not the host of this session.',
    qa_off: 'Q&A is turned off.',
    slow_down: 'Slow down a little — try again in a minute.',
    too_long: 'That answer is too long.',
    closed: 'Your teacher has closed this session.',
    bad_code: 'Codes need 4–12 letters or numbers, with no spaces or symbols.',
    code_taken: 'That code is already used by another session. Try a different one.',
    not_yours: 'You can only change your own answers and questions, from the same phone.',
    not_allowed: 'That can’t be changed anymore.',
    too_short: 'Type at least 3 characters.'
  }[e && e.code] || (e && e.message) || 'Something went wrong.');

  // ---------- language filter ----------
  const BAD = ['fuck', 'shit', 'bitch', 'asshole', 'bastard', 'cunt', 'dick', 'pussy', 'slut', 'whore', 'motherfucker', 'nigger', 'faggot',
    'putangina', 'tangina', 'putang', 'puta', 'gago', 'gaga', 'ulol', 'tarantado', 'leche', 'pakyu', 'bobo', 'kupal', 'hinayupak', 'punyeta', 'pokpok', 'tite', 'puke', 'kantot', 'jakol', 'tamod'];
  const badRe = new RegExp('(' + BAD.join('|') + ')', 'gi');
  UB.clean = (text, on = true) => (on ? String(text ?? '').replace(badRe, (m) => m[0] + '*'.repeat(m.length - 1)) : String(text ?? ''));
  UB.isBad = (text) => { badRe.lastIndex = 0; return badRe.test(String(text)); };

  // ---------- activity types ----------
  UB.TYPES = {
    wordcloud: { label: 'Word cloud', icon: '☁️', hint: 'Words grow as more people say them', make: () => ({ question: '', maxWords: 3 }) },
    rating:    { label: 'Rating', icon: '⭐', hint: 'Rate 1–5 with emojis, stars or numbers', make: () => ({ question: '', max: 5, style: 'emoji', labels: UB.emojiSet('faces', 5), lowLabel: 'Lowest', highLabel: 'Highest' }) },
    quiz:      { label: 'Quiz', icon: '🏆', hint: 'Timed, with points for speed', make: () => ({ question: '', options: ['', '', '', ''], correct: [0], time: 20, points: 1 }) },
    poll:      { label: 'Multiple choice', icon: '📊', hint: 'Live bar chart', make: () => ({ question: '', options: ['', ''], multi: false }) },
    open:      { label: 'Open-ended', icon: '💬', hint: 'Answers appear as cards', make: () => ({ question: '' }) },
    scale:     { label: 'Scales', icon: '🎚️', hint: 'Rate statements, see averages', make: () => ({ question: '', statements: ['', ''], min: 1, max: 5, minLabel: 'Strongly disagree', maxLabel: 'Strongly agree' }) },
    ranking:   { label: 'Ranking', icon: '🥇', hint: 'Put items in order', make: () => ({ question: '', options: ['', '', ''] }) },
    number:    { label: 'Guess the number', icon: '🔢', hint: 'Estimates, histogram, closest guess wins', make: () => ({ question: '', answer: '', unit: '' }) },
    qa:        { label: 'Q&A board', icon: '🙋', hint: 'Show audience questions on screen', make: () => ({ question: 'Ask me anything' }) },
    leaderboard: { label: 'Leaderboard', icon: '🏅', hint: 'Quiz standings / podium', make: () => ({ question: 'Leaderboard', podium: true }) },
    slide:     { label: 'Content slide', icon: '📝', hint: 'Title & text — instructions, notes', make: () => ({ question: '', body: '' }) }
  };
  UB.isInteractive = (a) => a && ['quiz', 'poll', 'wordcloud', 'rating', 'open', 'scale', 'ranking', 'number'].includes(a.type);

  // ---------- rating labels ----------
  UB.EMOJI_SETS = {
    faces:    { name: 'Faces',    list: ['😭', '😢', '😟', '🙁', '😐', '🙂', '😊', '😄', '😁', '🤩'], five: ['😢', '🙁', '😐', '🙂', '😄'] },
    feelings: { name: 'Feelings', list: ['😫', '😩', '😞', '😕', '😐', '🙂', '😊', '😃', '😄', '🤩'], five: ['😫', '😕', '😐', '😊', '🤩'] },
    thumbs:   { name: 'Thumbs',   list: ['👎', '👎', '😕', '😕', '😐', '😐', '🙂', '🙂', '👍', '👍'], five: ['👎', '😕', '😐', '🙂', '👍'] },
    weather:  { name: 'Weather',  list: ['⛈️', '🌧️', '🌧️', '🌦️', '☁️', '⛅', '🌤️', '🌤️', '☀️', '🌈'], five: ['⛈️', '🌧️', '⛅', '🌤️', '☀️'] },
    energy:   { name: 'Energy',   list: ['🪫', '😴', '🥱', '😪', '😐', '🙂', '😃', '💪', '🔥', '⚡'], five: ['🪫', '😴', '😐', '💪', '⚡'] },
    hearts:   { name: 'Hearts',   list: ['💔', '🖤', '🤍', '🤎', '💜', '💙', '💚', '💛', '🧡', '❤️'], five: ['💔', '🤍', '💛', '🧡', '❤️'] }
  };
  UB.emojiSet = (key, n) => {
    const set = UB.EMOJI_SETS[key] || UB.EMOJI_SETS.faces;
    if (n === 5) return set.five.slice();
    return Array.from({ length: n }, (_, i) => set.list[Math.round((i * (set.list.length - 1)) / Math.max(1, n - 1))]);
  };
  UB.ratingLabel = (a, v) => (a.style === 'emoji' ? ((a.labels || [])[v - 1] || String(v)) : a.style === 'stars' ? v + '★' : String(v));
  UB.ratingColor = (a, v) => 'hsl(' + Math.round((120 * (v - 1)) / Math.max(1, a.max - 1)) + ', 62%, 42%)';
  UB.newActivity = (type) => Object.assign({ id: UB.uid(), type }, UB.TYPES[type].make());
  UB.SHAPES = ['A', 'B', 'C', 'D', 'E', 'F'];
  UB.COLORS = ['#014421', '#b07d00', '#2f6f8f', '#8a4b2a', '#5d7a3a', '#6b4c7a'];
  UB.replyLabel = (settings) => { const n = ((settings && settings.replyName) || '').trim() || 'Teacher'; return '💬 ' + n + (/s$/i.test(n) ? '’' : '’s') + ' reply'; };
  UB.replyBox = (q, settings, f) => q.reply ? UB.h('div', { class: 'qa-reply' }, UB.h('b', {}, UB.replyLabel(settings)), UB.h('p', {}, q.reply)) : null;
  UB.answerHint = function (a) {
    switch (a.type) {
      case 'poll': return a.multi ? '☑️ Pick all that apply, then tap Submit' : '🔘 Pick one, then tap Submit';
      case 'quiz': return '🔘 Pick one answer';
      case 'wordcloud': return (a.maxWords || 1) > 1 ? '✏️ Type up to ' + a.maxWords + ' words or short phrases' : '✏️ Type one word or a short phrase';
      case 'open': return '✏️ Type a short answer (up to 280 characters)';
      case 'scale': return '↔️ Slide to rate each statement';
      case 'ranking': return '🔢 Put these in order';
      case 'rating': return '👆 Tap one rating';
      case 'number': return '🔢 Type a number';
    }
    return '';
  };

  // current-round responses for an activity
  UB.forActivity = (responses, a, state) => {
    const round = ((state && state.rounds) || {})[a.id] || 0;
    return responses.filter((r) => r.activity_id === a.id && (r.round || 0) === round);
  };

  // ---------- aggregation ----------
  UB.normWord = (w) => String(w || '').toLowerCase().replace(/[^\p{L}\p{N}\s'-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 30);

  UB.aggregate = function (a, rs) {
    const n = rs.length;
    switch (a.type) {
      case 'poll': case 'quiz': {
        const counts = a.options.map(() => 0);
        rs.forEach((r) => {
          const v = r.value || {};
          const picks = a.type === 'quiz' ? [v.choice] : (v.choices || []);
          picks.forEach((i) => { if (counts[i] != null) counts[i]++; });
        });
        return { n, counts };
      }
      case 'wordcloud': {
        const m = new Map();
        rs.forEach((r) => (r.value.words || []).forEach((w) => { const k = UB.normWord(w); if (k) m.set(k, (m.get(k) || 0) + 1); }));
        return { n, words: [...m.entries()].sort((x, y) => y[1] - x[1]) };
      }
      case 'open': return { n, items: rs.slice().sort((x, y) => Date.parse(y.created_at) - Date.parse(x.created_at)) };
      case 'scale': {
        const st = a.statements.map((_, i) => {
          const vals = rs.map((r) => (r.value.ratings || [])[i]).filter((v) => typeof v === 'number');
          const dist = {};
          for (let k = a.min; k <= a.max; k++) dist[k] = 0;
          vals.forEach((v) => { dist[v] = (dist[v] || 0) + 1; });
          return { avg: vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null, count: vals.length, dist };
        });
        return { n, st };
      }
      case 'ranking': {
        const k = a.options.length;
        const pts = a.options.map(() => 0);
        rs.forEach((r) => (r.value.order || []).forEach((opt, pos) => { if (pts[opt] != null) pts[opt] += k - pos; }));
        const rows = a.options.map((label, i) => ({ label, i, score: n ? pts[i] / n : 0 })).sort((x, y) => y.score - x.score);
        return { n, rows, max: k };
      }
      case 'rating': {
        const counts = Array(a.max).fill(0);
        const vals = rs.map((r) => Number(r.value.r)).filter((v) => v >= 1 && v <= a.max);
        vals.forEach((v) => counts[v - 1]++);
        return { n, counts, avg: vals.length ? vals.reduce((x, y) => x + y, 0) / vals.length : null, count: vals.length };
      }
      case 'number': {
        const all = rs.map((r) => Number(r.value.n)).filter((v) => Number.isFinite(v)).sort((x, y) => x - y);
        const q = (p) => all.length ? all[Math.min(all.length - 1, Math.max(0, Math.round(p * (all.length - 1))))] : 0;
        const iqr = q(0.75) - q(0.25);
        const lo = q(0.25) - 3 * iqr, hi = q(0.75) + 3 * iqr;
        const vals = iqr > 0 && all.length >= 5 ? all.filter((v) => v >= lo && v <= hi) : all;   // far-off guesses kept out of the chart
        const outliers = all.length - vals.length;
        const mean = vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
        const med = all.length ? (all.length % 2 ? all[(all.length - 1) / 2] : (all[all.length / 2 - 1] + all[all.length / 2]) / 2) : null;
        let closest = [];
        const ans = a.answer === '' || a.answer == null ? null : Number(a.answer);
        if (ans != null && Number.isFinite(ans)) {
          closest = rs.filter((r) => Number.isFinite(Number(r.value.n)))
            .map((r) => ({ name: r.nickname, v: Number(r.value.n), d: Math.abs(Number(r.value.n) - ans) }))
            .sort((x, y) => x.d - y.d).slice(0, 3);
        }
        return { n, vals, all, outliers, mean, med, ans, closest };
      }
    }
    return { n };
  };

  // ---------- quiz scoring ----------
  UB.isCorrect = (a, r) => (a.correct || []).includes(r.value && r.value.choice);
  UB.quizPoints = function (a, r) {
    if (!r || !UB.isCorrect(a, r) || !a.points) return 0;
    const limit = (a.time || 20) * 1000;
    const t = Math.min(Math.max(r.elapsed_ms || 0, 0), limit);
    const pts = Math.round(1000 * (1 - (t / limit) / 2)) * (a.points || 1);
    return r.value.retried ? Math.round(pts / 2) : pts;
  };
  // Returns [{pid, name, score, correct, streak, last}] sorted. Streak bonus: +100 per consecutive correct (max +500).
  UB.leaderboard = function (deck, responses, participants, state, uptoIndex = Infinity) {
    const names = new Map(participants.map((p) => [p.id, p.nickname]));
    const tot = new Map();
    const get = (pid) => { if (!tot.has(pid)) tot.set(pid, { pid, name: names.get(pid) || 'Player', score: 0, correct: 0, streak: 0, last: 0 }); return tot.get(pid); };
    participants.forEach((p) => get(p.id));
    deck.forEach((a, idx) => {
      if (a.type !== 'quiz' || idx > uptoIndex) return;
      const rs = UB.forActivity(responses, a, state);
      if (!rs.length) return;
      const byP = new Map(rs.map((r) => [r.participant_id, r]));
      tot.forEach((t) => { t.last = 0; });
      rs.forEach((r) => get(r.participant_id));
      tot.forEach((t, pid) => {
        const r = byP.get(pid);
        if (r && UB.isCorrect(a, r)) {
          t.streak += 1;
          const bonus = a.points ? Math.min(t.streak - 1, 5) * 100 : 0;
          const p = UB.quizPoints(a, r) + bonus;
          t.score += p; t.last = p; t.correct += 1;
        } else { t.streak = 0; }
        if (r && r.nickname) t.name = r.nickname;
      });
    });
    return [...tot.values()].sort((x, y) => y.score - x.score || x.name.localeCompare(y.name));
  };

  // ---------- word cloud layout (spiral packing) ----------
  const measure = (() => { const c = document.createElement('canvas').getContext('2d'); return (txt, size, font) => { c.font = `700 ${size}px ${font}`; return c.measureText(txt).width; }; })();
  UB.drawCloud = function (box, words, filter) {
    box.innerHTML = '';
    if (!words.length) return;
    const W = box.clientWidth || 600, H = box.clientHeight || 360;
    const font = getComputedStyle(box).fontFamily || 'sans-serif';
    const max = words[0][1], min = words[words.length - 1][1];
    const list = words.slice(0, 80);
    let scale = Math.min(1, Math.sqrt((W * H) / 220000) * 1.15);
    for (let attempt = 0; attempt < 6; attempt++) {
      const placed = []; let ok = true; const out = [];
      for (let i = 0; i < list.length; i++) {
        const [w, c] = list[i];
        const t = max === min ? 1 : (c - min) / (max - min);
        const size = Math.round((18 + 70 * Math.sqrt(t)) * scale);
        const txt = UB.clean(w, filter);
        const bw = measure(txt, size, font) + 10, bh = size * 1.05;
        let found = null;
        for (let s = 0; s < 2400; s++) {
          const ang = s * 0.31, rad = 2.2 * Math.sqrt(s) * 3;
          const x = W / 2 + rad * Math.cos(ang) * (W / H) - bw / 2;
          const y = H / 2 + rad * Math.sin(ang) - bh / 2;
          if (x < 0 || y < 0 || x + bw > W || y + bh > H) continue;
          if (!placed.some((p) => x < p.x + p.w && x + bw > p.x && y < p.y + p.h && y + bh > p.y)) { found = { x, y, w: bw, h: bh }; break; }
        }
        if (!found) { if (i < 25) { ok = false; break; } continue; }
        placed.push(found);
        out.push({ txt, size, found, i, c });
      }
      if (ok) {
        out.forEach(({ txt, size, found, i, c }) => {
          box.append(UB.h('span', { class: 'cw', title: c + ' × ' + txt, style: { left: found.x + 'px', top: found.y + 'px', fontSize: size + 'px', color: UB.CLOUD_COLORS[i % UB.CLOUD_COLORS.length], animationDelay: Math.min(i * 25, 600) + 'ms' } }, txt));
        });
        return;
      }
      scale *= 0.82;
    }
  };
  UB.CLOUD_COLORS = ['#014421', '#7b1113', '#c98a0b', '#1368ce', '#864cbf', '#e21b3c', '#0a7d7d', '#b5521b', '#3d5a80', '#9c2a5b'];

  // ---------- results renderers (used by presenter and, optionally, phones) ----------
  UB.renderResults = function (root, a, rs, opts = {}) {
    const agg = UB.aggregate(a, rs);
    const f = opts.filter !== false;
    const hidden = opts.hidden;
    const reveal = opts.reveal; // quiz: show correct
    root.innerHTML = '';
    const H = UB.h;
    switch (a.type) {
      case 'poll': case 'quiz': {
        const total = Math.max(1, agg.counts.reduce((s, v) => s + v, 0));
        const mx = Math.max(1, ...agg.counts);
        const wrap = H('div', { class: 'bars ' + (a.options.length > 4 ? 'many' : '') });
        a.options.forEach((o, i) => {
          const c = agg.counts[i];
          const good = a.type === 'quiz' && reveal && (a.correct || []).includes(i);
          const bad = a.type === 'quiz' && reveal && !good;
          const color = a.type === 'quiz' ? UB.COLORS[i % 6] : UB.CLOUD_COLORS[i % UB.CLOUD_COLORS.length];
          wrap.append(H('div', { class: 'bar' + (good ? ' good' : '') + (bad ? ' dim' : '') },
            H('div', { class: 'bar-val' }, hidden ? '' : (opts.percent ? Math.round((100 * c) / total) + '%' : String(c))),
            H('div', { class: 'bar-track' }, H('div', { class: 'bar-fill', style: { height: hidden ? '0%' : (100 * c) / mx + '%', background: color } })),
            H('div', { class: 'bar-label' }, a.type === 'quiz' ? H('span', { class: 'letter', style: { background: color } }, UB.SHAPES[i % 6]) : null, ' ', UB.clean(o, f), good ? ' ✔' : '')
          ));
        });
        root.append(wrap);
        break;
      }
      case 'wordcloud': {
        const box = H('div', { class: 'cloud' });
        root.append(box);
        if (hidden) { box.append(H('div', { class: 'muted center big' }, '☁️ Results hidden')); break; }
        if (!agg.words.length) { box.append(H('div', { class: 'muted center big' }, 'Waiting for words…')); break; }
        requestAnimationFrame(() => UB.drawCloud(box, agg.words, f));
        break;
      }
      case 'open': {
        const grid = H('div', { class: 'cards' });
        if (hidden) grid.append(H('div', { class: 'muted center big' }, '💬 Results hidden'));
        else agg.items.slice(0, opts.max || 60).forEach((r, i) => grid.append(H('div', { class: 'card c' + (i % 6) }, H('p', {}, UB.clean(r.value.text, f)), opts.names ? H('small', {}, '— ' + UB.clean(r.nickname, f)) : null)));
        if (!hidden && !agg.items.length) grid.append(H('div', { class: 'muted center big' }, 'Waiting for answers…'));
        root.append(grid);
        break;
      }
      case 'scale': {
        const wrap = H('div', { class: 'scales' });
        a.statements.forEach((s, i) => {
          const st = agg.st[i];
          const pct = st.avg == null ? 0 : ((st.avg - a.min) / (a.max - a.min)) * 100;
          const mx = Math.max(1, ...Object.values(st.dist));
          wrap.append(H('div', { class: 'scale-row' },
            H('div', { class: 'scale-label' }, UB.clean(s, f)),
            H('div', { class: 'scale-track' },
              H('div', { class: 'scale-dist' }, ...Object.entries(st.dist).map(([k, v]) => H('i', { title: k + ': ' + v, style: { height: hidden ? '0%' : (100 * v) / mx + '%' } }))),
              hidden || st.avg == null ? null : H('div', { class: 'scale-dot', style: { left: pct + '%' } }, st.avg.toFixed(1))),
            H('div', { class: 'scale-ends' }, H('span', {}, a.min + ' ' + (a.minLabel || '')), H('span', {}, (a.maxLabel || '') + ' ' + a.max))
          ));
        });
        root.append(wrap);
        break;
      }
      case 'ranking': {
        const wrap = H('ol', { class: 'rank' });
        agg.rows.forEach((row, i) => wrap.append(H('li', {},
          H('span', { class: 'rank-n' }, String(i + 1)),
          H('span', { class: 'rank-l' }, UB.clean(row.label, f)),
          H('span', { class: 'rank-bar' }, H('i', { style: { width: hidden ? '0%' : (100 * row.score) / agg.max + '%' } })),
          H('span', { class: 'rank-s' }, hidden ? '' : row.score.toFixed(1)))));
        root.append(wrap);
        break;
      }
      case 'rating': {
        const box = H('div', { class: 'rate-res' });
        const near = agg.avg == null ? null : Math.min(a.max, Math.max(1, Math.round(agg.avg)));
        box.append(H('div', { class: 'rate-avg' },
          hidden || agg.avg == null ? H('span', { class: 'muted' }, hidden ? '⭐ Results hidden' : 'Waiting for ratings…') : [
            a.style === 'emoji' ? H('span', { class: 'em' }, UB.ratingLabel(a, near)) : null,
            H('b', {}, agg.avg.toFixed(1)),
            H('small', {}, 'average out of ' + a.max + ' · ' + agg.count + (agg.count === 1 ? ' rating' : ' ratings'))]));
        const mx = Math.max(1, ...agg.counts);
        const bars = H('div', { class: 'bars rate-bars' + (a.max > 5 ? ' many' : '') });
        agg.counts.forEach((c, i) => bars.append(H('div', { class: 'bar' },
          H('div', { class: 'bar-val' }, hidden ? '' : String(c)),
          H('div', { class: 'bar-track' }, H('div', { class: 'bar-fill', style: { height: hidden ? '0%' : (100 * c) / mx + '%', background: UB.ratingColor(a, i + 1) } })),
          H('div', { class: 'bar-label rate-label' }, H('span', {}, UB.ratingLabel(a, i + 1)), a.style === 'emoji' ? H('small', {}, String(i + 1)) : null))));
        box.append(bars);
        if (a.lowLabel || a.highLabel) box.append(H('div', { class: 'rate-ends' }, H('span', {}, a.lowLabel || ''), H('span', {}, a.highLabel || '')));
        root.append(box);
        break;
      }
      case 'number': {
        const wrap = H('div', { class: 'num' });
        if (hidden || !agg.vals.length) { wrap.append(H('div', { class: 'muted center big' }, hidden ? '🔢 Results hidden' : 'Waiting for guesses…')); root.append(wrap); break; }
        const lo = agg.vals[0], hi = agg.vals[agg.vals.length - 1];
        const bins = Math.min(10, Math.max(1, new Set(agg.vals).size));
        const wdt = (hi - lo) / bins || 1;
        const counts = Array(bins).fill(0);
        agg.vals.forEach((v) => { counts[Math.min(bins - 1, Math.floor((v - lo) / wdt))]++; });
        const mx = Math.max(...counts);
        const short = (v) => { const a = Math.abs(v); return a >= 1e6 ? +(v / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M' : a >= 1e4 ? Math.round(v / 1e3) + 'K' : a >= 1e3 ? +(v / 1e3).toFixed(1) + 'K' : String(+v.toFixed(1)); };
        const fmt = (v) => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString() : +v.toFixed(2)) + (a.unit ? ' ' + a.unit : '');
        wrap.append(H('div', { class: 'hist' }, ...counts.map((c, i) => H('div', { class: 'hbin' },
          H('div', { class: 'hval' }, c ? String(c) : ''),
          H('div', { class: 'hfill', style: { height: (100 * c) / mx + '%' } }),
          H('div', { class: 'hlab' }, short(lo + i * wdt))))));
        const stats = H('div', { class: 'num-stats' },
          H('div', {}, H('b', {}, fmt(agg.med)), H('small', {}, 'median')),
          H('div', {}, H('b', {}, fmt(agg.mean)), H('small', {}, agg.outliers ? 'mean (typical guesses)' : 'mean')),
          H('div', {}, H('b', {}, String(agg.all.length)), H('small', {}, 'guesses')));
        if (agg.outliers) stats.append(H('div', { class: 'muted', style: { fontSize: '.8rem', flexBasis: '100%' } }, agg.outliers + ' far-off guess' + (agg.outliers > 1 ? 'es' : '') + ' not shown in the chart'));
        if (opts.reveal && agg.ans != null) {
          stats.append(H('div', { class: 'ans' }, H('b', {}, fmt(agg.ans)), H('small', {}, 'answer')));
          if (agg.closest.length) stats.append(H('div', { class: 'closest' }, H('small', {}, 'Closest'), ...agg.closest.map((c, i) => H('span', {}, ['🥇', '🥈', '🥉'][i] + ' ' + UB.clean(c.name, f) + ' (' + fmt(c.v) + ')'))));
        }
        wrap.append(stats);
        root.append(wrap);
        break;
      }
    }
    return agg;
  };

  // ---------- CSV ----------
  UB.answerText = function (a, r) {
    const v = r.value || {};
    switch (a.type) {
      case 'poll': return (v.choices || []).map((i) => a.options[i]).join(' | ');
      case 'quiz': return (a.options[v.choice] ?? '') + (v.retried ? ' (2nd try; 1st: ' + (a.options[v.first] ?? '?') + ')' : '');
      case 'wordcloud': return (v.words || []).join(' | ');
      case 'open': return v.text || '';
      case 'rating': return v.r != null ? v.r + (a.style === 'emoji' ? ' ' + UB.ratingLabel(a, v.r) : '') : '';
      case 'scale': return (v.ratings || []).map((x, i) => (a.statements[i] || 'S' + (i + 1)) + '=' + x).join(' | ');
      case 'ranking': return (v.order || []).map((i, k) => k + 1 + '. ' + a.options[i]).join(' | ');
      case 'number': return String(v.n ?? '');
    }
    return JSON.stringify(v);
  };
  UB.csv = (rows) => rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
  UB.download = function (name, text, type = 'text/csv') {
    const blob = new Blob(['﻿' + text], { type: type + ';charset=utf-8' });
    const a = UB.h('a', { href: URL.createObjectURL(blob), download: name });
    document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  };

  // ---------- QR ----------
  UB.qrSvg = function (text, cell = 6) {
    if (!window.qrcode) return '<div class="muted">QR unavailable offline</div>';
    const q = window.qrcode(0, 'M'); q.addData(text); q.make();
    return q.createSvgTag({ cellSize: cell, margin: 2, scalable: true });
  };

  // ---------- floating reactions ----------
  UB.floatEmoji = function (layer, emoji) {
    const e = UB.h('div', { class: 'float', style: { left: 8 + Math.random() * 84 + '%', animationDuration: 2.6 + Math.random() * 1.6 + 's' } }, emoji);
    layer.append(e); setTimeout(() => e.remove(), 4500);
  };
  UB.REACTIONS = ['👍', '❤️', '😂', '😮', '👏', '🎉', '🤔', '🔥'];

  // ---------- sample deck ----------
  UB.sampleDeck = function () {
    const A = (type, o) => Object.assign(UB.newActivity(type), o);
    return [
      A('slide', { question: 'Welcome to Math 10! 👋', body: 'Grab your phone and join with the code on the screen.\nNo account needed.' }),
      A('rating', { question: 'How are you feeling today?', max: 5, style: 'emoji', labels: UB.emojiSet('faces', 5), lowLabel: 'Lowest', highLabel: 'Highest' }),
      A('wordcloud', { question: 'In one word, how do you feel about math today?', maxWords: 2 }),
      A('scale', { question: 'How confident are you with…', statements: ['Solving linear equations', 'Reading graphs', 'Word problems'], min: 1, max: 5, minLabel: 'Not at all', maxLabel: 'Very' }),
      A('quiz', { question: 'What is 15% of 80?', options: ['8', '12', '15', '20'], correct: [1], time: 20, points: 1 }),
      A('quiz', { question: 'Which number is prime?', options: ['21', '27', '29', '33'], correct: [2], time: 15, points: 1 }),
      A('quiz', { question: 'True or false: the mean is always one of the data values.', options: ['True', 'False'], correct: [1], time: 15, points: 2 }),
      A('number', { question: 'Guess: how many students are in UP Manila this semester?', answer: '', unit: '' }),
      A('poll', { question: 'Which topic should we review next meeting?', options: ['Probability', 'Statistics', 'Linear models', 'Logic'], multi: false }),
      A('ranking', { question: 'Rank these study habits from most to least helpful', options: ['Practice problems', 'Reading notes', 'Study groups', 'Watching videos'] }),
      A('open', { question: 'What is one thing still confusing you?' }),
      A('leaderboard', { question: 'Final standings', podium: true }),
      A('qa', { question: 'Questions? Ask away 🙋' })
    ];
  };
  UB.DEFAULT_SETTINGS = { selfPaced: false, qa: true, qaAnon: true, qaModeration: false, reactions: false, anonymous: false, filter: true, phoneResults: false, quizLeaderboard: true, autoReveal: true, allowRemove: true };
})();

// ---------- loading screen: fade out once the page has drawn something ----------
(function () {
  // shown for at least ~2 seconds the first time GrupMate opens in a tab, then briefly on later pages
  let first = true; try { first = !sessionStorage.getItem('gm_splash'); sessionStorage.setItem('gm_splash', '1'); } catch (e) { /* private mode */ }
  const minMs = first ? 2000 : 700;
  const fade = () => { const sp = document.getElementById('splash'); if (!sp || sp.classList.contains('gone')) return; sp.classList.add('gone'); setTimeout(() => sp.remove(), 500); };
  const hide = () => setTimeout(fade, Math.max(0, minMs - performance.now()));
  const app = document.getElementById('app');
  if (!app) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(hide, 50)); else setTimeout(hide, 50); return; }
  const check = () => { if (app.childElementCount) { requestAnimationFrame(hide); mo.disconnect(); } };
  const mo = new MutationObserver(check); mo.observe(app, { childList: true }); check();
  setTimeout(fade, 10000);   // never stay stuck on the loading screen
})();
