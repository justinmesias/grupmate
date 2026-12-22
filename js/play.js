/* GrupMate — audience (phone) view.
 * © 2026 John Justin C. Mesias. All rights reserved.
 */
(function () {
  const { h, $, toast } = UB;
  const api = UB.api;
  const app = $('#app');
  const code = UB.normCode(new URLSearchParams(location.search).get('code'));
  const pid = UB.pid();
  const store = UB.store();
  const NICK = 'grupmate_nick_' + code;
  const VOTES = 'grupmate_votes_' + code;
  const ANONQ = 'grupmate_anonq';
  let qaAnon = store.getItem(ANONQ) === '1', qaDraft = '', qaPriv = false;
  const MYPRIV = 'grupmate_mypriv_' + code;
  const myPrivate = () => { try { return JSON.parse(store.getItem(MYPRIV)) || []; } catch (e) { return []; } };

  let S = null, nick = store.getItem(NICK) || '';
  let responses = [], participants = [], questions = [];
  let tab = 'act', viewKey = '', editing = false;
  const seen = {}, confettiFor = {};
  const drafts = {};                 // unsent answers survive screen refreshes
  const draft = (a) => (drafts[a.id] = drafts[a.id] || {});          // quiz nonce -> local time first seen
  let timerSeen = null;     // {id, at}
  let lastQCount = 0;
  // tap guard: a quick double-tap on Next must not land on the answer that appears under the finger
  let shownAt = 0;
  document.addEventListener('click', (e) => {
    if (tab === 'qa' || Date.now() - shownAt > 500) return;
    const b = e.target.closest && e.target.closest('.play-main .qbtn, .play-main .choice, .play-main .rate-btn, .play-main .rank-tap, .play-main .sym, .play-main .btn.block');
    if (!b) return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  // teacher replies: private ones are fetched with the question text kept on this device
  let privServer = [];
  const SEEN = 'grupmate_seenreply_' + code;
  const seenMap = () => { try { return JSON.parse(store.getItem(SEEN)) || {}; } catch (e) { return {}; } };
  const myReplied = () => questions.filter((q) => q.participant_id === pid && q.reply).concat(privServer.filter((q) => q.reply));
  const unseenReplies = () => { const s = seenMap(); return myReplied().filter((q) => s[q.id] !== q.reply_at).length; };
  const markSeen = () => { const s = seenMap(); myReplied().forEach((q) => { s[q.id] = q.reply_at; }); store.setItem(SEEN, JSON.stringify(s)); };
  async function fetchPriv() {
    const mp = myPrivate(); if (!mp.length || !S) return;
    try {
      const list = await api.myPrivate(code, pid, mp.map((x) => x.body).slice(-30));
      const sig = (l) => JSON.stringify(l.map((q) => [q.id, q.reply_at]));
      if (sig(list) === sig(privServer)) return;
      const before = unseenReplies();
      privServer = list;
      if (tab === 'qa') renderQA(); else { updateTabs(); if (unseenReplies() > before) toast('💬 Your teacher replied to your question. Open the Q&A tab.', 'ok'); }
    } catch (e) { /* database not updated yet, or offline */ }
  }
  setInterval(fetchPriv, 30000);
  setTimeout(fetchPriv, 1500);

  const myVotes = () => new Set(JSON.parse(store.getItem(VOTES) || '[]'));
  const setVotes = (s) => store.setItem(VOTES, JSON.stringify([...s]));
  const f = () => S && S.settings.filter !== false;

  const ADJ = ['Curious', 'Brave', 'Speedy', 'Clever', 'Mighty', 'Chill', 'Sunny', 'Lucky', 'Witty', 'Bold', 'Happy', 'Swift', 'Sleepy', 'Jolly', 'Sneaky', 'Fierce', 'Gentle', 'Cosmic', 'Sparkly', 'Fluffy', 'Hungry', 'Dizzy', 'Groovy', 'Humble', 'Loyal', 'Mystic', 'Noble', 'Quirky', 'Rowdy', 'Silly', 'Snappy', 'Spicy', 'Steady', 'Tiny', 'Zesty', 'Daring', 'Bubbly', 'Calm', 'Cheeky', 'Epic'];
  const ANI = ['Tarsier', 'Tamaraw', 'Pawikan', 'Agila', 'Kalabaw', 'Butanding', 'Maya', 'Pilandok', 'Bayawak', 'Dugong', 'Kuwago', 'Bakunawa', 'Tikling', 'Kalaw', 'Musang', 'Baboy-ramo', 'Usa', 'Lawin', 'Tuko', 'Bubuyog', 'Alitaptap', 'Paru-paro', 'Pugita', 'Kabayo', 'Pagong', 'Dilis', 'Bangus', 'Tilapia', 'Alimango', 'Hipon', 'Kambing', 'Itik', 'Manok', 'Kuneho', 'Tutubi', 'Sawa', 'Uwak', 'Kalapati', 'Pating', 'Balyena'];
  let lastName = '';
  const randomName = () => { let n; do { n = ADJ[Math.floor(Math.random() * ADJ.length)] + ' ' + ANI[Math.floor(Math.random() * ANI.length)]; } while (n === lastName); lastName = n; return n; };

  // ---------- boot ----------
  async function boot() {
    if (!UB.validCode(code)) { location.href = 'index.html' + (location.search.includes('demo') ? '?demo' : ''); return; }
    try { S = await api.getSession(code); } catch (e) { return fatal(UB.errorText(e)); }
    if (!S) return fatal('No session with code ' + UB.fmtCode(code) + '. Check the code on the screen.');
    S.settings = Object.assign({}, UB.DEFAULT_SETTINGS, S.settings);
    if (!nick && S.settings.anonymous) { nick = 'Player ' + Math.floor(100 + Math.random() * 900); store.setItem(NICK, nick); }
    if (!nick) return joinScreen();
    enter();
  }
  function fatal(msg) {
    app.innerHTML = '';
    app.append(h('div', { class: 'landing' }, h('div', { class: 'panel' }, h('div', { style: { fontSize: '3rem' } }, '🤔'), h('p', {}, msg),
      h('a', { class: 'btn', href: 'index.html' + (location.search.includes('demo') ? '?demo' : '') }, 'Try another code')), UB.footer()));
  }
  function joinScreen() {
    app.innerHTML = '';
    const input = h('input', { class: 'input', maxlength: 24, placeholder: 'Your nickname', value: '', required: true, style: { fontSize: '1.3rem', textAlign: 'center' } });
    app.append(h('div', { class: 'landing' }, h('div', { class: 'panel' },
      h('div', { class: 'brand', style: { fontSize: '2rem' } }, h('img', { src: 'img/logo.png?v=1.13.5', alt: '', class: 'logo' }), 'Grup', h('b', {}, 'Mate')),
      h('h2', { style: { margin: '.6rem 0 .2rem' } }, S.title),
      h('p', { class: 'muted', style: { marginTop: 0 } }, 'Code ' + UB.fmtCode(code)),
      h('form', { onsubmit: async (e) => {
        e.preventDefault();
        const n = input.value.trim();
        if (!n) return;
        if (f() && UB.isBad(n)) return toast('Please choose a different nickname.', 'err');
        nick = n; store.setItem(NICK, nick); enter();
      } },
        h('div', { class: 'row' }, input, h('button', { type: 'button', class: 'icon-btn', title: 'Random name', style: { fontSize: '1.5rem' }, onclick: () => { input.value = randomName(); } }, '🎲')),
        h('button', { class: 'btn block', style: { marginTop: '1rem', padding: '.9rem' } }, 'Join ▶'))), UB.footer()));
    input.focus();
  }

  async function enter() {
    try { await api.join(code, pid, nick); } catch (e) { return fatal(UB.errorText(e)); }
    [responses, participants, questions] = await Promise.all([api.listResponses(code), api.listParticipants(code), api.listQuestions(code)]);
    api.subscribe(code, {
      session: (row) => { const keepSettings = S.settings; S = UB.mergeRow(S, row); if (!Array.isArray(S.deck)) S.deck = []; S.settings = Object.assign({}, UB.DEFAULT_SETTINGS, row.settings || keepSettings); render(); },
      participant: (row) => { upsert(participants, row); },
      response: (row) => { upsert(responses, row); refreshLive(true); },
      question: (row) => { upsert(questions, row); if (tab === 'qa') renderQA(); else updateTabs(); },
      questionDeleted: (id) => { const n = questions.length; questions = questions.filter((q) => q.id !== id); if (n !== questions.length && tab === 'qa') renderQA(); },
      responseDeleted: (id) => { const n = responses.length; responses = responses.filter((r) => r.id !== id); if (n !== responses.length) { viewKey = ''; render(); } },
      status: (s) => { if (s === 'SUBSCRIBED') resync(); }
    });
    shell();
    render();
    setInterval(tickTimers, 250);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) resync(); });
  }
  async function resync() {
    try {
      const s = await api.getSession(code); if (s) { S = s; S.settings = Object.assign({}, UB.DEFAULT_SETTINGS, s.settings); }
      [responses, questions] = await Promise.all([api.listResponses(code), api.listQuestions(code)]);
      viewKey = ''; render();
    } catch (e) { /* offline for a moment */ }
  }
  function upsert(arr, row) { const i = arr.findIndex((x) => x.id === row.id); if (i >= 0) arr[i] = Object.assign({}, arr[i], row); else arr.push(row); }

  // ---------- layout ----------
  let main, tabsEl, reactBar, timerChip;
  function shell() {
    app.innerHTML = '';
    tabsEl = h('div', { class: 'tabs' });
    timerChip = h('span', { class: 'score-pill hidden' });
    main = h('div', { class: 'play-main' });
    reactBar = h('div', { class: 'react-bar' }, ...UB.REACTIONS.map((e) => h('button', { onclick: () => api.react(code, e), 'aria-label': 'React ' + e }, e)));
    app.append(h('div', { class: 'play' },
      h('div', { class: 'play-top' }, h('span', { class: 'brand' }, h('img', { src: 'img/logo.png?v=1.13.5', alt: '', class: 'logo' }), 'Grup', h('b', {}, 'Mate')), tabsEl, timerChip,
        h('span', { class: 'me', title: 'Tap to change nickname', onclick: rename }, nick)),
      main, h('div', { class: 'play-foot' }, UB.footer()), reactBar));
  }
  function rename() {
    if (S.settings.anonymous) return;
    const n = prompt('Change your nickname', nick);
    if (!n || !n.trim()) return;
    if (f() && UB.isBad(n)) return toast('Please choose a different nickname.', 'err');
    nick = n.trim().slice(0, 24); store.setItem(NICK, nick); api.join(code, pid, nick); shell(); viewKey = ''; render();
  }
  function updateTabs() {
    tabsEl.innerHTML = '';
    if (!S.settings.qa) { tabsEl.classList.add('hidden'); tab = 'act'; return; }
    tabsEl.classList.remove('hidden');
    const n = questions.filter((q) => q.status === 'visible' || q.status === 'pinned').length;
    const newQ = tab !== 'qa' && n > lastQCount;
    const nr = tab !== 'qa' ? unseenReplies() : 0;
    tabsEl.append(
      h('button', { class: tab === 'act' ? 'on' : '', onclick: () => { tab = 'act'; viewKey = ''; render(); } }, 'Activity'),
      h('button', { class: tab === 'qa' ? 'on' : '', onclick: () => { tab = 'qa'; lastQCount = n; render(); fetchPriv(); } }, 'Q&A', nr ? h('span', { class: 'dot reply-dot' }, '💬 ' + nr) : newQ ? h('span', { class: 'dot' }, String(n - lastQCount)) : null));
  }

  // ---------- main render ----------
  const cur = () => (S.state.lobby || S.state.index == null ? null : S.deck[S.state.index]);
  const roundOf = (a) => ((S.state.rounds || {})[a.id] || 0);
  const mine = (a) => responses.find((r) => r.activity_id === a.id && (r.round || 0) === roundOf(a) && r.participant_id === pid);

  // ---------- self-paced mode ----------
  const isSelf = () => !!(S && S.settings.selfPaced);
  const SELF = 'grupmate_self_' + code;
  let selfIdx = Number(store.getItem(SELF) || 0) || 0;
  const setSelf = (i) => { selfIdx = Math.max(0, Math.min(i, S.deck.length)); store.setItem(SELF, String(selfIdx)); editing = false; viewKey = ''; render(); window.scrollTo(0, 0); };
  const seenKey = (a) => 'grupmate_seen_' + code + '_' + a.id + '_' + roundOf(a);
  const firstSeen = (a) => { let t = Number(store.getItem(seenKey(a))); if (!t) { t = Date.now(); store.setItem(seenKey(a), String(t)); } return t; };
  // quiz second chance (self-paced): one retry after a wrong answer, for half points
  const retryOn = {};
  const retrySeen = (a) => { const k = seenKey(a) + '_r'; let t = Number(store.getItem(k)); if (!t) { t = Date.now(); store.setItem(k, String(t)); } return t; };
  const canRetry = (a, r) => !!(a.retry && isSelf() && r && r.value && !r.value.retried && !UB.isCorrect(a, r) && !S.state.closed);
  const quizStart = (a) => (retryOn[a.id] ? retrySeen(a) : firstSeen(a));
  const activeA = () => (isSelf() ? S.deck[selfIdx] : cur());

  // Unanswered: small Back / Skip links at the top, so Submit is the only big button.
  // Answered (or a slide): one big Next button at the bottom.
  function selfLinks(a) {
    return h('div', { class: 'self-links' },
      h('button', { class: 'pillbtn', disabled: selfIdx === 0, onclick: () => setSelf(selfIdx - 1) }, '◀ Back'),
      h('button', { class: 'pillbtn', onclick: () => setSelf(selfIdx + 1) }, 'Skip for now ▶'));
  }
  function selfNav(a, force) {
    const last = selfIdx >= S.deck.length - 1;
    if (!force && UB.isInteractive(a) && !mine(a)) return document.createTextNode('');
    return h('div', { class: 'self-nav' },
      h('button', { class: 'btn ghost', disabled: selfIdx === 0, onclick: () => setSelf(selfIdx - 1) }, '◀'),
      h('button', { class: 'btn', onclick: () => setSelf(selfIdx + 1) }, last ? 'Finish ✓' : 'Next ▶'));
  }
  function renderSelf() {
    const n = S.deck.length;
    const closed = !!S.state.closed;
    if (selfIdx > n) selfIdx = n;
    const a = S.deck[selfIdx];
    const r = a ? mine(a) : null;
    const key = ['self', selfIdx, a && a.id, a && roundOf(a), !!r, editing, closed, a && JSON.stringify(a)].join('|');
    if (key === viewKey) return refreshLive();
    viewKey = key; shownAt = Date.now();
    main.innerHTML = '';
    const doneCount = S.deck.filter((x) => UB.isInteractive(x) && mine(x)).length;
    const total = S.deck.filter(UB.isInteractive).length;
    main.append(h('div', { class: 'self-top' },
      h('span', {}, '✅ ' + doneCount + ' of ' + total + ' answered'),
      h('span', { class: 'muted self-page' }, a ? 'Page ' + (selfIdx + 1) + '/' + n : 'Finished')),
      h('div', { class: 'timebar self-bar' }, h('i', { style: { width: (total ? (100 * doneCount) / total : 0) + '%' } })));
    if (a && UB.isInteractive(a) && !r) main.append(selfLinks(a));
    if (!a) {
      main.append(waiting('🎉', 'All done, ' + nick + '!', doneCount < total ? 'You skipped ' + (total - doneCount) + '. Tap Back to answer them.' : 'Thanks for answering everything.'));
      if (S.deck.some((x) => x.type === 'quiz' && x.points)) main.append(myStanding(false));
      main.append(h('div', { class: 'self-nav' }, h('button', { class: 'btn ghost', onclick: () => setSelf(n - 1) }, '◀ Back'), h('button', { class: 'btn ghost', onclick: () => setSelf(0) }, '↺ Start over')));
      return;
    }
    if (a.type === 'slide') {
      main.append(h('div', { class: 'play-q' }, UB.clean(a.question, f())));
      if (a.image) main.append(h('img', { src: a.image, alt: '', style: { maxWidth: '100%', borderRadius: '12px' } }));
      if (a.body) main.append(h('p', { style: { whiteSpace: 'pre-wrap', fontSize: '1.1rem' } }, a.body));
      return main.append(selfNav(a));
    }
    if (a.type === 'leaderboard') { main.append(myStanding(false)); return main.append(selfNav(a)); }
    if (a.type === 'qa') {
      main.append(waiting('🙋', a.question || 'Q&A', 'Ask your teacher a question, or upvote others.'));
      main.append(h('button', { class: 'btn block', onclick: () => { tab = 'qa'; render(); } }, 'Open Q&A'));
      return main.append(selfNav(a));
    }
    main.append(h('div', { class: 'play-q' }, UB.clean(a.question, f())));
    if (a.image) main.append(h('img', { src: a.image, alt: '', style: { maxWidth: '100%', borderRadius: '12px', marginBottom: '1rem' } }));
    if (a.type === 'quiz') {
      if (r && !(retryOn[a.id] && canRetry(a, r))) {
        const good = UB.isCorrect(a, r);
        if (!good && canRetry(a, r)) {
          main.append(h('div', { class: 'feedback bad' }, h('div', { class: 'em' }, '😅'), h('h2', {}, 'Not quite!'),
            h('div', {}, 'You get one more try, for half points.')));
          main.append(h('button', { class: 'btn block', style: { marginBottom: '.8rem' }, onclick: () => { retryOn[a.id] = true; viewKey = ''; render(); } }, '🔁 Try again'));
          return main.append(selfNav(a, true));
        }
        const board = UB.leaderboard(S.deck, responses, participants, S.state, selfIdx);
        const me = board.find((x) => x.pid === pid);
        main.append(h('div', { class: 'feedback ' + (good ? 'good' : 'bad') },
          h('div', { class: 'em' }, good ? '🎉' : '😅'), h('h2', {}, good ? (r.value.retried ? 'Correct on your 2nd try!' : 'Correct!') : 'Not this time'),
          good ? null : h('div', {}, 'Answer: ' + (a.correct || []).map((i) => a.options[i]).join(' / ')),
          a.points ? h('div', { class: 'pts' }, '+' + (me ? me.last : 0) + ' points' + (me && me.streak > 1 ? ' · 🔥 ' + me.streak + ' streak' : '')) : null));
        if (good && window.confetti && !confettiFor[a.id]) { confettiFor[a.id] = 1; window.confetti({ particleCount: 60, spread: 60, origin: { y: .7 } }); }
        return main.append(selfNav(a));
      }
      if (closed) { main.append(waiting('🔒', 'Closed', 'Your teacher has closed this activity.')); return main.append(selfNav(a)); }
      const retrying = !!(r && retryOn[a.id]);
      const start = quizStart(a);
      const left = a.time * 1000 - (Date.now() - start);
      if (left <= 0) { main.append(waiting('⌛', "Time's up!", retrying ? 'Your first answer stays.' : 'This question can no longer be answered.')); return main.append(selfNav(a, true)); }
      main.querySelector('.play-q').style.fontSize = '1.1rem';
      main.insertBefore(h('div', { class: 'timebar' }, h('i', { id: 'qbar', style: { width: (100 * left) / (a.time * 1000) + '%' } })), main.querySelector('.play-q'));
      const grid = h('div', { class: 'qlist' });
      a.options.forEach((o, i) => grid.append(h('button', { class: 'qbtn' + (retrying && r.value.choice === i ? ' tried' : ''), disabled: retrying && r.value.choice === i, onclick: () => {
        grid.querySelectorAll('button').forEach((b) => { b.disabled = true; });
        const el = Math.round(Date.now() - start);
        if (retrying) { retryOn[a.id] = false; send(a, { choice: i, retried: true, first: r.value.choice }, el); } else send(a, { choice: i }, el);
      } }, h('span', { class: 'letter', style: { background: UB.COLORS[i % 6] } }, UB.SHAPES[i % 6]), h('span', { class: 'qtxt' }, UB.clean(o, f())))));
      main.append(h('div', { class: 'ans-hint' }, retrying ? '🔁 Second try · half points · ⏱ ' + a.time + ' seconds'
        : '🔘 Pick one · ⏱ ' + a.time + ' seconds · ' + (a.retry ? 'one retry if wrong' : 'one try') + (a.points === 2 ? ' · ⭐ double points' : '')), grid);
      return;
    }
    if (r && !editing) {
      main.append(waiting('✅', 'Thanks! Your answer is in.', closed ? 'This activity is closed.' : ''));
      main.append(myAnswer(a, r));
      main.append(selfNav(a));
      if (!closed) main.append(h('div', { class: 'ans-actions' },
        h('button', { class: 'pillbtn', onclick: () => { editing = true; viewKey = ''; render(); } }, '✏️ Change my answer'),
        S.settings.allowRemove !== false ? removeBtn(a) : null));
      if (S.settings.phoneResults) { const box = h('div', { class: 'phone-res', id: 'phoneRes' }); main.append(resHead(a), box); refreshLive(); }
      return;
    }
    if (closed) { main.append(waiting('🔒', 'Closed', 'Your teacher has closed this activity.')); return main.append(selfNav(a)); }
    main.append(answerForm(a, r && r.value));
    main.append(selfNav(a));
  }

  function render() {
    if (!main) return;
    updateTabs();
    reactBar.classList.toggle('hidden', !S.settings.reactions || isSelf());
    if (tab === 'qa') { viewKey = 'qa'; return renderQA(); }
    if (isSelf()) return renderSelf();
    const a = cur(); const st = S.state;
    const r = a ? mine(a) : null;
    const key = [st.lobby, st.index, a && a.id, a && roundOf(a), st.phase, st.locked, st.reveal, !!r, editing, a && JSON.stringify(a)].join('|');
    if (key === viewKey) return refreshLive();
    viewKey = key; shownAt = Date.now();
    main.innerHTML = '';
    if (st.lobby || !a) return main.append(waiting('🎉', "You're in, " + nick + '!', 'Waiting for the host to start…'));
    if (a.type === 'quiz') return renderQuiz(a, r);
    if (a.type === 'slide') {
      main.append(h('div', { class: 'play-q' }, UB.clean(a.question, f())));
      if (a.image) main.append(h('img', { src: a.image, alt: '', style: { maxWidth: '100%', borderRadius: '12px' } }));
      if (a.body) main.append(h('p', { style: { whiteSpace: 'pre-wrap', fontSize: '1.1rem' } }, a.body));
      return main.append(h('p', { class: 'muted center' }, '👀 Look at the screen'));
    }
    if (a.type === 'leaderboard') return main.append(myStanding(true));
    if (a.type === 'qa') {
      main.append(waiting('🙋', a.question || 'Q&A', 'Ask your question or upvote others.'));
      return main.append(h('button', { class: 'btn block', onclick: () => { tab = 'qa'; render(); } }, 'Open Q&A'));
    }
    // poll-style activities
    main.append(h('div', { class: 'play-q' }, UB.clean(a.question, f())));
    if (a.image) main.append(h('img', { src: a.image, alt: '', style: { maxWidth: '100%', borderRadius: '12px', marginBottom: '1rem' } }));
    if (r && !editing) {
      main.append(waiting('✅', 'Thanks! Your answer is in.', st.locked ? 'Responses are closed.' : ''));
      main.append(myAnswer(a, r));
      if (!st.locked) main.append(h('div', { class: 'ans-actions' },
        h('button', { class: 'pillbtn', onclick: () => { editing = true; render(); } }, '✏️ Change my answer'),
        S.settings.allowRemove !== false ? removeBtn(a) : null));
      if (S.settings.phoneResults) { const box = h('div', { class: 'phone-res', id: 'phoneRes' }); main.append(resHead(a), box); refreshLive(); }
      return;
    }
    if (st.locked) return main.append(waiting('🔒', 'Responses are closed', 'Wait for the next activity.'));
    main.append(answerForm(a, r && r.value));
  }

  function waiting(em, title, sub) {
    return h('div', { class: 'waiting' }, h('span', { class: 'em' }, em), h('h2', { style: { margin: '.2rem 0' } }, title), sub ? h('p', { class: 'muted' }, sub) : null);
  }

  function removeBtn(a) {
    return h('button', { class: 'pillbtn danger', onclick: async (e) => {
      if (!confirm('Remove your answer? You can answer again afterwards.')) return;
      e.target.disabled = true;
      try {
        await api.removeResponse(code, pid, a.id);
        const rd = roundOf(a);
        responses = responses.filter((x) => !(x.activity_id === a.id && x.participant_id === pid && (x.round ?? 0) === rd));
        delete drafts[a.id]; editing = false; viewKey = ''; render(); toast('Answer removed.', 'ok');
      } catch (er) { e.target.disabled = false; toast(UB.errorText(er), 'err'); }
    } }, '🗑 Remove my answer');
  }

  async function send(a, value, elapsed) {
    try {
      await api.submit(code, a.id, pid, nick, value, elapsed);
      delete drafts[a.id];
      // optimistic: add my response locally
      const r = mine(a);
      if (r) { r.value = value; if (elapsed != null) r.elapsed_ms = elapsed; } else responses.push({ id: 'local-' + Date.now(), activity_id: a.id, round: roundOf(a), participant_id: pid, nickname: nick, value, elapsed_ms: elapsed, created_at: new Date().toISOString() });
      editing = false; viewKey = ''; render();
      if (navigator.vibrate) navigator.vibrate(30);
    } catch (e) { toast(UB.errorText(e), 'err'); viewKey = ''; render(); }
  }

  // math symbols for typed answers: remembers the last text box tapped
  let lastField = null;
  document.addEventListener('focusin', (e) => { if (e.target.matches && e.target.matches('textarea.input, input.input:not([type=number])')) lastField = e.target; });
  const SYMS = ['∑', '√', 'π', '∞', '²', '³', '½', '±', '×', '÷', '≤', '≥', '≠', '≈', '°', '∈', '∉', '∪', '∩', '⊂', '⊆', '∅', '¬', '∧', '∨', '→', '↔', '∀', '∃', '∴'];
  // math templates: [button label, text to insert, cursor position inside it]
  const TPL = [['a/b', '$\\frac{}{}$', 7], ['xⁿ', '$x^{}$', 4], ['x₁', '$x_{}$', 4], ['√x', '$\\sqrt{}$', 7], ['lim', '$\\lim_{x \\to }$', 13], ['∑', '$\\sum_{i=1}^{n} $', 16]];
  let previewUpd = null;
  document.addEventListener('input', () => { if (previewUpd) previewUpd(); });
  function symBar() {
    const field = () => (lastField && document.body.contains(lastField) ? lastField : row.parentNode && row.parentNode.parentNode.querySelector('textarea.input, input.input'));
    const insert = (text, caret) => {
      const el = field(); if (!el) return;
      const st = el.selectionStart ?? el.value.length, en = el.selectionEnd ?? el.value.length;
      if (el.maxLength > 0 && el.value.length - (en - st) + text.length > el.maxLength) return toast('That answer is already at the limit.');
      el.setRangeText(text, st, en, 'end');
      if (caret != null) el.setSelectionRange(st + caret, st + caret);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.focus();
    };
    const tap = (label, fn, cls) => h('button', { type: 'button', class: 'sym' + (cls ? ' ' + cls : ''), onmousedown: (e) => e.preventDefault(), onclick: fn }, label);
    const row = h('div', { class: 'sym-row hidden' },
      h('div', { class: 'sym-sub' }, 'Formatted math'),
      ...TPL.map(([l, t, c]) => tap(l, () => insert(t, c), 'tpl')),
      h('div', { class: 'sym-sub' }, 'Symbols'),
      ...SYMS.map((c) => tap(c, () => insert(c))),
      h('div', { class: 'sym-note' }, 'Formatted math goes between two dollar signs. A preview shows up as you type.'));
    const pv = h('div', { class: 'math-preview hidden' });
    const wrap = h('div', { class: 'sym-wrap' });
    previewUpd = () => {
      if (!wrap.isConnected) return;
      const el = field(); const v = el ? el.value : '';
      if (UB.hasMath(v)) { pv.textContent = v; pv.classList.remove('hidden'); } else pv.classList.add('hidden');
    };
    const btn = h('button', { type: 'button', class: 'pillbtn sym-toggle', onclick: () => { row.classList.toggle('hidden'); btn.textContent = row.classList.contains('hidden') ? '∑ Math symbols' : '∑ Hide symbols'; } }, '∑ Math symbols');
    wrap.append(pv, btn, row);
    setTimeout(previewUpd, 0);
    return wrap;
  }
  function myAnswer(a, r) {
    const v = (r && r.value) || {};
    let body;
    if (a.type === 'scale') body = h('div', {}, ...a.statements.map((s, i) => h('div', { class: 'my-line' }, h('span', {}, UB.clean(s, f())), h('b', {}, String((v.ratings || [])[i] ?? '–')))));
    else if (a.type === 'ranking') body = h('div', {}, ...(v.order || []).map((i, k) => h('div', { class: 'my-line' }, h('span', {}, (k + 1) + '. ' + UB.clean(a.options[i], f())))));
    else body = h('div', { class: 'my-text' }, UB.clean(UB.answerText(a, r), f()));
    return h('div', { class: 'my-ans' }, h('small', {}, 'Your answer'), body);
  }
  function resHead(a) {
    return h('div', { class: 'res-head' }, 'Everyone\u2019s answers so far', a.type === 'scale' ? h('small', {}, 'The dot shows the class average, not your answer.') : a.type === 'rating' || a.type === 'number' ? h('small', {}, 'Shows the whole class, not just you.') : null);
  }

  function answerForm(a, prev) {
    const form = h('div', {});
    const hintEl = () => h('div', { class: 'ans-hint' }, UB.answerHint(a));
    const submitBtn = h('button', { class: 'btn block', style: { marginTop: '1rem', padding: '.9rem' } }, 'Submit');
    switch (a.type) {
      case 'poll': {
        let picks = new Set(draft(a).choices || (prev && prev.choices) || []);
        const draw = () => {
          form.innerHTML = '';
          form.append(hintEl());
          a.options.forEach((o, i) => form.append(h('button', { class: 'choice' + (a.multi ? ' multi' : '') + (picks.has(i) ? ' sel' : ''), onclick: () => {
            if (a.multi) { picks.has(i) ? picks.delete(i) : picks.add(i); } else picks = new Set([i]);
            draft(a).choices = [...picks];
            draw();
          } }, h('span', { class: 'box' }, picks.has(i) ? '✓' : ''), UB.clean(o, f()))));
          submitBtn.disabled = !picks.size;
          submitBtn.onclick = () => send(a, { choices: [...picks].sort() });
          form.append(submitBtn);
        };
        draw();
        break;
      }
      case 'wordcloud': {
        const n = a.maxWords || 1;
        const d = draft(a); if (!d.words) d.words = ((prev && prev.words) || []).slice();
        const inputs = Array.from({ length: n }, (_, i) => h('input', { class: 'input', maxlength: 30, placeholder: n > 1 ? 'Entry ' + (i + 1) + (i ? ' (optional)' : '') : 'Your word', value: d.words[i] || '', style: { marginBottom: '.5rem' }, oninput: (e) => { d.words[i] = e.target.value; } }));
        form.append(hintEl(), ...inputs, symBar(), submitBtn);
        submitBtn.onclick = () => {
          const words = inputs.map((x) => x.value.trim()).filter(Boolean);
          if (!words.length) return toast('Type at least one word.');
          if (f() && words.some(UB.isBad)) return toast("Let's keep it friendly 🙂", 'err');
          send(a, { words });
        };
        break;
      }
      case 'open': {
        const ta = h('textarea', { class: 'input', rows: 4, maxlength: 280, placeholder: 'Type your answer…' });
        ta.value = draft(a).text ?? ((prev && prev.text) || '');
        const cnt = h('small', { class: 'muted' }, ta.value.length + '/280');
        ta.oninput = () => { cnt.textContent = ta.value.length + '/280'; draft(a).text = ta.value; };
        form.append(hintEl(), ta, h('div', { class: 'ta-foot' }, cnt), symBar(), submitBtn);
        submitBtn.onclick = () => {
          const t = ta.value.trim(); if (!t) return toast('Type something first.');
          if (f() && UB.isBad(t)) return toast("Let's keep it friendly 🙂", 'err');
          send(a, { text: t });
        };
        break;
      }
      case 'scale': {
        const d = draft(a); if (!d.ratings) d.ratings = a.statements.map((_, i) => ((prev && prev.ratings) || [])[i] ?? Math.round((a.min + a.max) / 2));
        const vals = d.ratings;
        form.append(hintEl());
        a.statements.forEach((s, i) => {
          const b = h('b', {}, String(vals[i]));
          form.append(h('div', { class: 'slider-row' },
            h('div', { class: 'lab' }, h('span', {}, UB.clean(s, f())), b),
            h('input', { type: 'range', min: a.min, max: a.max, step: 1, value: vals[i], oninput: (e) => { vals[i] = Number(e.target.value); b.textContent = e.target.value; } }),
            h('div', { class: 'ends' }, h('span', {}, a.min + ' ' + (a.minLabel || '')), h('span', {}, (a.maxLabel || '') + ' ' + a.max))));
        });
        form.append(submitBtn);
        submitBtn.onclick = () => send(a, { ratings: vals.slice() });
        break;
      }
      case 'ranking': {
        const d = draft(a);
        if (!d.order) d.order = (prev && prev.order && prev.order.length === a.options.length) ? prev.order.slice() : [];
        const order = d.order;
        const draw = () => {
          form.innerHTML = '';
          const left = a.options.length - order.length;
          form.append(hintEl());
          form.append(h('p', { class: 'muted', style: { marginTop: 0 } }, left ? (order.length ? 'Now tap your #' + (order.length + 1) + ' choice.' : 'Tap your top choice (#1) first, then #2, and so on.') : '✅ All ranked. Tap an item to remove it from the order.'));
          a.options.forEach((o, i) => {
            const pos = order.indexOf(i);
            form.append(h('button', { class: 'rank-tap' + (pos >= 0 ? ' on' : ''), onclick: () => {
              if (pos >= 0) order.splice(pos, 1); else order.push(i);
              draw();
            } }, h('span', { class: 'pos' }, pos >= 0 ? String(pos + 1) : ''), h('span', { class: 'lbl2' }, UB.clean(o, f()))));
          });
          if (order.length) form.append(h('button', { class: 'btn small ghost', style: { marginTop: '.3rem' }, onclick: () => { order.length = 0; draw(); } }, '↺ Start over'));
          submitBtn.disabled = left > 0;
          form.append(submitBtn);
        };
        draw();
        submitBtn.onclick = () => { if (order.length === a.options.length) send(a, { order: order.slice() }); };
        break;
      }
      case 'rating': {
        let pick = draft(a).r ?? (prev ? prev.r : null);
        const row = h('div', { class: 'rate-opts' + (a.max > 5 ? ' many' : '') + (a.style === 'stars' ? ' stars' : '') });
        const draw = () => {
          row.innerHTML = '';
          for (let v = 1; v <= a.max; v++) {
            const on = a.style === 'stars' ? pick != null && v <= pick : pick === v;
            row.append(h('button', { class: 'rate-btn' + (on ? ' sel' : '') + (pick === v ? ' pick' : ''), 'aria-label': 'Rate ' + v, onclick: () => { pick = v; draft(a).r = v; draw(); } },
              h('span', { class: 'rl' }, a.style === 'stars' ? (on ? '★' : '☆') : UB.ratingLabel(a, v)),
              a.style !== 'numbers' ? h('small', {}, String(v)) : null));
          }
          submitBtn.disabled = pick == null;
        };
        draw();
        form.append(hintEl(), row);
        if (a.lowLabel || a.highLabel) form.append(h('div', { class: 'rate-ends' }, h('span', {}, '1 · ' + (a.lowLabel || '')), h('span', {}, (a.highLabel || '') + ' · ' + a.max)));
        form.append(submitBtn);
        submitBtn.onclick = () => send(a, { r: pick });
        break;
      }
      case 'number': {
        const inp = h('input', { class: 'input', type: 'number', step: 'any', inputmode: 'decimal', placeholder: 'Your guess' + (a.unit ? ' (' + a.unit + ')' : ''), value: draft(a).n ?? (prev ? prev.n : ''), style: { fontSize: '1.6rem', textAlign: 'center' }, oninput: (e) => { draft(a).n = e.target.value; } });
        form.append(hintEl(), inp, submitBtn);
        submitBtn.onclick = () => { const v = Number(inp.value); if (inp.value === '' || !Number.isFinite(v)) return toast('Enter a number.'); send(a, { n: v }); };
        break;
      }
    }
    return form;
  }

  // ---------- quiz ----------
  function renderQuiz(a, r) {
    const st = S.state;
    if (st.phase === 'question' && !r) {
      if (!seen[st.nonce]) seen[st.nonce] = performance.now();
      const left = a.time * 1000 - (performance.now() - seen[st.nonce]);
      main.append(h('div', { class: 'timebar' }, h('i', { id: 'qbar', style: { width: Math.max(0, (100 * left) / (a.time * 1000)) + '%' } })));
      main.append(h('div', { class: 'play-q', style: { fontSize: '1.1rem' } }, UB.clean(a.question, f())));
      const grid = h('div', { class: 'qlist' });
      a.options.forEach((o, i) => grid.append(h('button', { class: 'qbtn', disabled: left <= 0, onclick: () => {
        grid.querySelectorAll('button').forEach((b) => { b.disabled = true; });
        send(a, { choice: i }, Math.round(performance.now() - seen[st.nonce]));
      } }, h('span', { class: 'letter', style: { background: UB.COLORS[i % 6] } }, UB.SHAPES[i % 6]), h('span', { class: 'qtxt' }, UB.clean(o, f())))));
      main.append(h('div', { class: 'ans-hint' }, '🔘 Pick one · one try'), grid);
      if (left <= 0) main.append(waiting('⌛', "Time's up!", ''));
      return;
    }
    if (st.phase === 'question' && r) {
      return main.append(waiting('🤞', 'Answer locked in!', 'Waiting for the others… ' + (r.elapsed_ms != null ? '(' + (r.elapsed_ms / 1000).toFixed(1) + ' s)' : '')));
    }
    // reveal / leaderboard
    const good = r && UB.isCorrect(a, r);
    const board = UB.leaderboard(S.deck, responses, participants, S.state, S.state.index);
    const me = board.find((x) => x.pid === pid);
    const pts = me ? me.last : 0;
    main.append(h('div', { class: 'feedback ' + (!r ? 'none' : good ? 'good' : 'bad') },
      h('div', { class: 'em' }, !r ? '⏰' : good ? '🎉' : '😅'),
      h('h2', {}, !r ? 'No answer' : good ? 'Correct!' : 'Not this time'),
      !r || good ? null : h('div', {}, 'Answer: ' + (a.correct || []).map((i) => a.options[i]).join(' / ')),
      a.points ? h('div', { class: 'pts' }, '+' + pts + ' points' + (me && me.streak > 1 ? ' · 🔥 ' + me.streak + ' streak' : '')) : null));
    if (a.points) main.append(myStanding(false, board));
    if (good && window.confetti && !confettiFor[st.nonce]) (confettiFor[st.nonce] = 1) && window.confetti({ particleCount: 60, spread: 60, origin: { y: .7 } });
  }
  function myStanding(big, board) {
    board = board || UB.leaderboard(S.deck, responses, participants, S.state);
    const i = board.findIndex((x) => x.pid === pid);
    const me = board[i];
    const box = h('div', { class: 'waiting' });
    if (!me || !me.score) { box.append(h('span', { class: 'em' }, '🏅'), h('h2', {}, big ? 'Leaderboard on screen' : 'Keep going!'), h('p', { class: 'muted' }, 'No points yet — next one is yours.')); return box; }
    const ahead = i > 0 ? board[i - 1] : null;
    box.append(h('span', { class: 'em' }, i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '🏅'),
      h('h2', { style: { margin: '.2rem 0' } }, 'You are #' + (i + 1) + ' of ' + board.length),
      h('div', { class: 'score-pill', style: { fontSize: '1.1rem' } }, me.score + ' points'),
      ahead ? h('p', { class: 'muted' }, (ahead.score - me.score) + ' points behind ' + UB.clean(ahead.name, f())) : h('p', { class: 'muted' }, 'You are in the lead! 🔥'));
    if (big && i < 3 && window.confetti) setTimeout(() => window.confetti({ particleCount: 120, spread: 90 }), 600);
    return box;
  }

  // live bits without rebuilding inputs
  function refreshLive(fromResponse) {
    if (!S || tab !== 'act') return;
    const a = activeA();
    const box = $('#phoneRes');
    if (box && a && S.settings.phoneResults) {
      UB.renderResults(box, a, UB.forActivity(responses, a, S.state), { filter: f(), hidden: S.state.hide, reveal: S.state.reveal, max: 20 });
    }
    // quiz reveal depends on all responses → re-render feedback
    if (!isSelf() && fromResponse && a && a.type === 'quiz' && S.state.phase !== 'question') { viewKey = ''; const k = main.scrollTop; renderKeyed(); main.scrollTop = k; }
  }
  const renderKeyed = UB.debounce(() => render(), 300);

  function tickTimers() {
    if (!S) return;
    const a = activeA();
    const bar = $('#qbar');
    if (isSelf()) {
      if (bar && a && a.type === 'quiz' && (!mine(a) || retryOn[a.id])) {
        const left = a.time * 1000 - (Date.now() - quizStart(a));
        bar.style.width = Math.max(0, (100 * left) / (a.time * 1000)) + '%';
        if (left <= 0) { viewKey = ''; render(); }
      }
      return;
    }
    if (bar && a && a.type === 'quiz' && seen[S.state.nonce]) {
      const left = a.time * 1000 - (performance.now() - seen[S.state.nonce]);
      bar.style.width = Math.max(0, (100 * left) / (a.time * 1000)) + '%';
      if (left <= 0) { viewKey = ''; render(); }
    }
    const t = S.state.timer;
    if (t && t.dur) {
      if (!timerSeen || timerSeen.id !== t.id) { const skew = Date.now() - t.id; timerSeen = { id: t.id, at: performance.now() - (skew >= 0 && skew < 10000 ? skew : 0) }; }
      const left = Math.max(0, t.dur - (performance.now() - timerSeen.at));
      timerChip.classList.remove('hidden');
      timerChip.textContent = left ? '⏱ ' + Math.floor(left / 60000) + ':' + String(Math.floor((left % 60000) / 1000)).padStart(2, '0') : "⏰ Time's up";
    } else timerChip.classList.add('hidden');
  }

  // ---------- Q&A ----------
  // students can edit or delete their own question until the teacher replies
  let editQ = null;
  const ownEditable = (q) => q.participant_id === pid && !q.reply && (q.status === 'visible' || q.status === 'pending');
  function myQEdit(q) {
    if (!editQ || editQ.id !== q.id) return null;
    const ta = h('textarea', { class: 'input', rows: 2, maxlength: 280, oninput: (e) => { editQ.text = e.target.value; } });
    ta.value = editQ.text; setTimeout(() => ta.focus(), 30);
    return h('div', { class: 'q-edit' }, ta, h('div', { class: 'row', style: { gap: '.4rem', marginTop: '.4rem' } },
      h('button', { class: 'pillbtn', onclick: () => { editQ = null; renderQA(); } }, 'Cancel'),
      h('button', { class: 'btn small', onclick: async () => {
        const t = editQ.text.trim(); if (t.length < 3) return toast('Type your question first.');
        if (f() && UB.isBad(t)) return toast("Let's keep it friendly 🙂", 'err');
        try { await api.editQuestion(code, pid, q.id, t); q.body = t; editQ = null; renderQA(); toast('Question updated.', 'ok'); }
        catch (e) { toast(UB.errorText(e), 'err'); }
      } }, 'Save')));
  }
  function myQTools(q) {
    if (!ownEditable(q) || (editQ && editQ.id === q.id)) return null;
    return h('div', { class: 'q-tools' },
      h('button', { class: 'linkbtn', onclick: () => { editQ = { id: q.id, text: q.body }; renderQA(); } }, '✏️ Edit'),
      h('button', { class: 'linkbtn', onclick: async () => {
        if (!confirm('Delete your question?')) return;
        try { await api.deleteMyQuestion(code, pid, q.id); questions = questions.filter((x) => x.id !== q.id); renderQA(); toast('Question deleted.', 'ok'); }
        catch (e) { toast(UB.errorText(e), 'err'); }
      } }, '🗑 Delete'));
  }

  function renderQA() {
    main.innerHTML = '';
    if (!S.settings.qa) { tab = 'act'; return render(); }
    const allowAnon = S.settings.qaAnon !== false && !S.settings.anonymous;
    if (!allowAnon) qaAnon = false;
    const isAnon = () => S.settings.anonymous || qaAnon;
    const ta = h('textarea', { class: 'input', rows: 2, maxlength: 280, placeholder: 'Ask the speaker a question…', oninput: (e) => { qaDraft = e.target.value; } });
    ta.value = qaDraft;
    const who = h('small', { class: 'muted' });
    const setWho = () => { who.textContent = qaPriv ? (isAnon() ? 'Only your teacher will see this, without your name' : 'Only your teacher will see this') : isAnon() ? 'Your name will be hidden' : 'Posted as ' + nick; };
    setWho();
    const anonBox = allowAnon ? h('label', { class: 'anon-toggle' },
      h('input', { type: 'checkbox', checked: qaAnon, onchange: (e) => { qaAnon = e.target.checked; store.setItem(ANONQ, qaAnon ? '1' : '0'); setWho(); } }),
      'Ask anonymously') : null;
    const privBox = h('label', { class: 'anon-toggle' },
      h('input', { type: 'checkbox', checked: qaPriv, onchange: (e) => { qaPriv = e.target.checked; setWho(); ask.textContent = qaPriv ? 'Send privately' : 'Ask'; } }),
      'Private: only my teacher sees this');
    const ask = h('button', { class: 'btn', onclick: async () => {
      const t = ta.value.trim(); if (t.length < 3) return toast('Type your question first.');
      if (f() && UB.isBad(t)) return toast("Let's keep it friendly 🙂", 'err');
      ask.disabled = true;
      try {
        await api.ask(code, pid, isAnon() ? 'Anonymous' : nick, t, qaPriv);
        ta.value = ''; qaDraft = '';
        if (qaPriv) {
          store.setItem(MYPRIV, JSON.stringify(myPrivate().concat([{ body: t, at: Date.now() }]).slice(-20)));
          toast('Sent privately to your teacher.', 'ok'); renderQA(); setTimeout(fetchPriv, 1500);
        } else toast(S.settings.qaModeration ? 'Sent! Your teacher will review it.' : 'Question posted!', 'ok');
      } catch (e) { toast(UB.errorText(e), 'err'); }
      ask.disabled = false;
    } }, qaPriv ? 'Send privately' : 'Ask');
    main.append(h('div', { class: 'play-q', style: { fontSize: '1.15rem' } }, 'Questions'),
      ta, h('div', { class: 'row wrap', style: { justifyContent: 'space-between', margin: '.5rem 0 1.2rem' } },
        h('div', { class: 'qa-who' }, anonBox, privBox, who), ask));
    const mp = myPrivate();
    const srv = (body) => privServer.filter((q) => q.body === body).pop();
    const nReplied = mp.filter((x) => { const s = srv(x.body); return s && s.reply; }).length;
    if (mp.length) {
      const det = h('details', { class: 'my-priv' }, h('summary', {}, 'My private questions (' + mp.length + ')' + (nReplied ? ' · 💬 ' + nReplied + ' replied' : '')),
        ...mp.slice().reverse().map((x) => { const s = srv(x.body); return h('div', { class: 'my-priv-item' }, h('p', {}, x.body), h('small', {}, 'Sent ' + new Date(x.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' · only your teacher can see this'), s ? UB.replyBox(s, S.settings) : null); }));
      if (nReplied) det.open = true;
      main.append(det);
    }
    const votes = myVotes();
    const rank = { pinned: 0, visible: 1, pending: 1, answered: 2 };
    const qs = questions.filter((q) => q.status === 'visible' || q.status === 'pinned' || q.status === 'answered' || (q.status === 'pending' && q.participant_id === pid))
      .sort((x, y) => rank[x.status] - rank[y.status] || y.upvotes - x.upvotes || Date.parse(y.created_at) - Date.parse(x.created_at));
    const list = h('div', { class: 'qa-list' });
    if (!qs.length) list.append(h('p', { class: 'muted center' }, 'No questions yet — be the first!'));
    qs.forEach((q) => list.append(h('div', { class: 'qa-item ' + q.status },
      h('button', { class: 'qa-votes' + (votes.has(q.id) ? ' on' : ''), disabled: q.status === 'pending', onclick: async () => {
        try {
          const n = await api.upvote(q.id, pid);
          const v = myVotes(); v.has(q.id) ? v.delete(q.id) : v.add(q.id); setVotes(v);
          q.upvotes = n; renderQA();
        } catch (e) { toast(UB.errorText(e), 'err'); }
      } }, '▲', h('span', {}, String(q.upvotes))),
      h('div', { class: 'qa-body' }, myQEdit(q) || h('p', {}, UB.clean(q.body, f())),
        h('small', {}, (S.settings.anonymous ? 'Anonymous' : UB.clean(q.nickname, f())) + (q.participant_id === pid ? ' (you)' : '') +
          (q.status === 'pinned' ? ' · 📌 now discussing' : q.status === 'answered' ? ' · ✔ answered' : q.status === 'pending' ? ' · ⏳ waiting for approval' : '')), myQTools(q), UB.replyBox(q, S.settings)))));
    main.append(list);
    markSeen();
  }

  // safety net: never leave a student on a frozen screen
  const oops = () => {
    if (document.getElementById('oops')) return;
    document.body.append(h('div', { id: 'oops', class: 'oops', onclick: () => location.reload() }, '⚠️ Something went wrong. Tap here to reload. Your answers are saved.'));
  };
  window.addEventListener('error', oops);
  window.addEventListener('unhandledrejection', (e) => { if (e && e.reason && e.reason.code) return; oops(); });

  boot();
})();
