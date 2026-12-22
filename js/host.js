/* GrupMate — host: sessions list, deck editor, and live presenter.
 * © 2026 John Justin C. Mesias. All rights reserved.
 */
(function () {
  const { h, $, $$, toast } = UB;
  const api = UB.api;
  const app = $('#app');
  const DEMO_Q = location.search.includes('demo') ? 'demo&' : '';
  const MINE = 'grupmate_hosted_' + api.mode;

  let S = null, KEY = null;            // session row + host key
  let responses = [], participants = [], questions = [], privateQs = [], privTimer = null;
  let sel = 0, unsub = null, dirty = false;
  let stage = null;                    // presenter DOM refs when presenting
  let quizStart = 0, quizNonce = null, tick = null, picked = new Set();

  // ---------- my sessions (stored in this browser) ----------
  const mine = () => { try { return JSON.parse(localStorage.getItem(MINE)) || []; } catch (e) { return []; } };
  const saveMine = (list) => localStorage.setItem(MINE, JSON.stringify(list));
  const remember = (code, key, title) => {
    const old = mine().find((x) => x.code === code) || {};
    const list = mine().filter((x) => x.code !== code);
    list.unshift({ code, key, title, at: old.at || Date.now(), claimed: old.claimed });
    saveMine(list);
    if (!old.claimed) claim(code, key);
  };

  // ---------- sync between devices (one private sync code per teacher) ----------
  const OWNER = 'grupmate_owner_' + api.mode;
  const owner = () => localStorage.getItem(OWNER) || '';
  const newOwnerKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16))).map((b) => b.toString(16).padStart(2, '0')).join('');
  const syncLink = () => location.href.split(/[?#]/)[0] + (DEMO_Q ? '?demo' : '') + '#sync=' + owner();
  async function claim(code, key) {
    if (!owner()) return;
    try {
      await api.claim(code, key, owner());
      saveMine(mine().map((x) => (x.code === code ? Object.assign(x, { claimed: true }) : x)));
    } catch (e) { /* not the host or offline: try again next time */ }
  }
  async function syncNow() {
    if (!owner()) return false;
    try {
      for (const x of mine().filter((m) => !m.claimed)) await claim(x.code, x.key);
      const remote = await api.listMine(owner());
      const codes = new Set(remote.map((r) => r.code));
      const local = mine().filter((m) => !m.claimed || codes.has(m.code));    // drop sessions deleted on another device
      remote.forEach((r) => {
        const x = local.find((m) => m.code === r.code);
        if (x) { x.title = r.title; x.key = r.host_key; x.claimed = true; }
        else local.push({ code: r.code, key: r.host_key, title: r.title, at: Date.parse(r.created_at || r.updated_at) || Date.now(), claimed: true });
      });
      local.sort((a, b) => b.at - a.at);
      saveMine(local);
      return true;
    } catch (e) { return false; }
  }
  function setOwner(k) {
    localStorage.setItem(OWNER, k);
    saveMine(mine().map((x) => Object.assign(x, { claimed: false })));
  }

  // ---------- routing ----------
  async function route() {
    const p = new URLSearchParams(location.search);
    const code = UB.normCode(p.get('code')) || null;
    const hashKey = new URLSearchParams(location.hash.slice(1)).get('k');
    const syncKey = new URLSearchParams(location.hash.slice(1)).get('sync');
    if (syncKey && /^[0-9a-f]{32}$/.test(syncKey)) {
      history.replaceState(null, '', location.pathname + location.search);
      if (syncKey !== owner()) { setOwner(syncKey); toast('This device is now synced ✅', 'ok'); }
    }
    if (code) {
      const key = hashKey || (mine().find((x) => x.code === code) || {}).key;
      if (!key) { toast('You need the host link to control this session.', 'err'); return renderHome(); }
      if (hashKey) { history.replaceState(null, '', location.pathname + '?' + DEMO_Q + 'code=' + code); }
      return openSession(code, key, p.get('present') != null ? 'present' : p.get('report') != null ? 'report' : '');
    }
    renderHome();
  }
  const go = (code, present, report) => { location.href = 'host.html?' + DEMO_Q + 'code=' + code + (present ? '&present' : '') + (report ? '&report' : ''); };

  function topbar(...right) {
    return h('div', { class: 'topbar' },
      h('a', { href: 'host.html' + (DEMO_Q ? '?demo' : ''), class: 'brand', style: { textDecoration: 'none', fontSize: '1.35rem' } }, h('img', { src: 'img/logo.png?v=1.13.5', alt: '', class: 'logo' }), 'Grup', h('b', {}, 'Mate'), ' ', h('span', { class: 'beta' }, 'BETA')),
      S ? h('a', { href: 'host.html' + (DEMO_Q ? '?demo' : ''), class: 'btn small ghost home-btn', title: 'Back to all my sessions' }, h('span', {}, '🏠'), h('span', { class: 'home-txt' }, ' My sessions')) : null,
      api.mode === 'demo' ? h('span', { class: 'demo-badge', title: 'Data stays in this browser. Add Supabase keys in js/config.js to go live.' }, 'DEMO MODE') : null,
      ...right);
  }

  // ---------- HOME ----------
  let syncedOnce = false;
  function renderHome() {
    cleanup();
    if (owner() && !syncedOnce) { syncedOnce = true; syncNow().then((ok) => { if (ok && !$('#slideList') && !stage) renderHome(); }); }
    const list = mine();
    app.innerHTML = '';
    const fileIn = h('input', { type: 'file', accept: '.json,application/json', class: 'hidden', onchange: importDeck });
    app.append(
      topbar(h('div', { class: 'grow' })),
      h('div', { class: 'home' },
        h('h1', { style: { marginBottom: '.3rem' } }, 'Your sessions'),
        h('p', { class: 'muted', style: { marginTop: 0 } }, 'Quizzes, polls, word clouds and live Q&A for your class, all in one deck.'),
        h('div', { class: 'row wrap' },
          h('button', { class: 'btn', onclick: () => create('Untitled session', [UB.newActivity('quiz')]) }, '＋ New session'),
          h('button', { class: 'btn ghost', onclick: () => create('Math 10 — sample deck', UB.sampleDeck()) }, '✨ Start from a sample'),
          h('button', { class: 'btn ghost', onclick: () => fileIn.click() }, '⬆ Import deck (.json)'), fileIn,
          h('button', { class: 'btn ghost', onclick: syncModal }, owner() ? '🔄 Synced devices' : '📲 Sync my devices')),
        owner() ? null : h('div', { class: 'sync-hint' },
          h('span', {}, '📲 Using GrupMate on another device too?'),
          h('button', { class: 'btn small', onclick: scanToSync }, '📷 Scan QR to sync'),
          h('button', { class: 'btn small ghost', onclick: syncModal }, 'Set up sync')),
        h('h2', {}, list.length ? 'Recent' : ''),
        list.length ? h('div', { class: 'sess-grid' }, ...list.map(sessCard)) :
          h('p', { class: 'muted' }, 'No sessions yet. Create one above — each session gets its own join code.')
      ),
      UB.footer());
  }
  function sessCard(x) {
    return h('div', { class: 'sess' },
      h('h3', {}, x.title || 'Untitled'),
      h('div', { class: 'meta' }, 'Code ', h('b', {}, UB.fmtCode(x.code)), ' · ', new Date(x.at).toLocaleDateString()),
      h('div', { class: 'actions' },
        h('button', { class: 'btn small', onclick: () => go(x.code) }, '✏️ Edit'),
        h('button', { class: 'btn small green', onclick: () => go(x.code, true) }, '▶ Present'),
        h('button', { class: 'btn small ghost', onclick: () => go(x.code, false, true) }, '📈 Report'),
        h('button', { class: 'btn small ghost', title: 'Same deck, new code and no responses — e.g. for your next section', onclick: () => runAgain(x) }, '🔁 Run again'),
        h('button', { class: 'icon-btn', title: 'Delete', onclick: () => del(x) }, '🗑')));
  }
  async function create(title, deck, settings) {
    try {
      const r = await api.createSession(title, deck, settings || UB.DEFAULT_SETTINGS);
      remember(r.code, r.host_key, title);
      go(r.code);
    } catch (e) { toast(UB.errorText(e), 'err'); }
  }
  async function runAgain(x) {
    const s = await api.getSession(x.code);
    if (!s) return toast('Session not found', 'err');
    const n = (s.title || '').replace(/ \(run \d+\)$/, '');
    const runs = mine().filter((m) => (m.title || '').startsWith(n)).length;
    create(n + ' (run ' + (runs + 1) + ')', s.deck, s.settings);
  }
  // ---------- scan a sync QR with the camera (works inside the home-screen app too) ----------
  function loadJsQR() {
    if (window.jsQR) return Promise.resolve();
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js';
      s.onload = res; s.onerror = () => rej(new Error('Could not load the scanner. Check your internet connection.'));
      document.head.append(s);
    });
  }
  async function scanToSync() {
    let stream = null, stopped = false;
    const video = h('video', { playsinline: true, autoplay: true, muted: true, style: { width: '100%', borderRadius: '14px', background: '#000', aspectRatio: '1 / 1', objectFit: 'cover' } });
    video.muted = true;
    const note = h('p', { class: 'muted center' }, 'Starting the camera…');
    const m = modal(h('h3', {}, '📷 Scan to sync'), video, note,
      h('button', { class: 'btn block ghost', onclick: () => stop() }, 'Cancel'));
    const stop = () => { stopped = true; if (stream) stream.getTracks().forEach((t) => t.stop()); m.close(); };
    try {
      await loadJsQR();
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('This browser cannot use the camera here. Paste the sync link instead.');
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      video.srcObject = stream;
      await video.play();
      note.textContent = 'Point the camera at the sync QR code on your other device (📲 Sync my devices).';
    } catch (e) {
      note.textContent = e && e.name === 'NotAllowedError' ? 'Camera access was blocked. Allow the camera for this site in Settings, or paste the sync link instead.' : (e.message || 'The camera is not available.');
      if (stream) stream.getTracks().forEach((t) => t.stop());
      return;
    }
    const c = document.createElement('canvas'); const ctx = c.getContext('2d', { willReadFrequently: true });
    const step = () => {
      if (stopped) return;
      if (!document.body.contains(video)) return stop();          // modal closed by tapping outside
      if (video.readyState >= 2 && video.videoWidth) {
        const sc = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight));
        c.width = Math.round(video.videoWidth * sc); c.height = Math.round(video.videoHeight * sc);
        ctx.drawImage(video, 0, 0, c.width, c.height);
        const q = window.jsQR(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'attemptBoth' });
        if (q && q.data) {
          const k = (q.data.match(/sync=([0-9a-f]{32})/) || [])[1];
          if (k) {
            stop();
            if (navigator.vibrate) navigator.vibrate(60);
            setOwner(k);
            syncNow().then(() => { toast('This device is now synced ✅', 'ok'); syncedOnce = true; renderHome(); });
            return;
          }
          note.textContent = 'That QR code is not a GrupMate sync code. Open 📲 Sync my devices on your other device.';
        }
      }
      setTimeout(() => requestAnimationFrame(step), 120);
    };
    step();
  }

  function syncModal() {
    const box = h('div', {});
    const m = modal(h('h3', {}, '📲 Sync your devices'), box);
    const draw = () => {
      box.innerHTML = '';
      if (!owner()) {
        box.append(
          h('p', {}, 'Use the same sessions on your Mac and phone (or a second computer). Turn on sync here, then scan the QR code with your other device.'),
          h('div', { class: 'row wrap' },
            h('button', { class: 'btn', onclick: async () => { setOwner(newOwnerKey()); await syncNow(); draw(); renderHomeBehind(); } }, 'Turn on sync'),
            h('button', { class: 'btn ghost', onclick: () => { m.close(); scanToSync(); } }, '📷 Scan QR from my other device')),
          h('label', { class: 'lbl' }, 'Already synced another device? Paste its sync link or code'),
          (() => {
            const inp = h('input', { class: 'input', placeholder: 'https://…#sync=…  or the 32-character code' });
            return h('div', { class: 'row' }, inp, h('button', { class: 'btn small', onclick: async () => {
              const k = (inp.value.match(/[0-9a-f]{32}/) || [])[0];
              if (!k) return toast('That is not a sync code.', 'err');
              setOwner(k); await syncNow(); toast('This device is now synced ✅', 'ok'); draw(); renderHomeBehind();
            } }, 'Link'));
          })());
        return;
      }
      box.append(
        h('p', { style: { marginTop: 0 } }, '✅ Sync is on. Your sessions are saved under your private sync code, so every linked device shows the same list.'),
        h('div', { class: 'row wrap', style: { alignItems: 'flex-start', gap: '1.2rem' } },
          h('div', { style: { width: '190px' }, html: UB.qrSvg(syncLink(), 5) }),
          h('div', { class: 'grow' },
            h('b', {}, 'Add another device'),
            h('ol', { style: { paddingLeft: '1.2rem', margin: '.4rem 0' } },
              h('li', {}, 'On your phone, open the Camera and scan this QR code.'),
              h('li', {}, 'GrupMate opens with your sessions.'),
              h('li', {}, 'Tip: then tap Share → Add to Home Screen.')),
            h('div', { class: 'row' }, h('input', { class: 'input', value: syncLink(), readonly: true }),
              h('button', { class: 'btn small ghost', onclick: () => navigator.clipboard.writeText(syncLink()).then(() => toast('Copied', 'ok')) }, 'Copy')))),
        h('p', { class: 'muted', style: { fontSize: '.85rem' } }, '🔒 Keep this QR and link private: anyone who has them can open and control your sessions.'),
        h('button', { class: 'btn small ghost', onclick: () => {
          if (!confirm('Unlink this device? Its session list will be cleared here. Your sessions stay safe on your other devices.')) return;
          localStorage.removeItem(OWNER); saveMine([]); draw(); renderHomeBehind();
        } }, 'Unlink this device'));
    };
    const renderHomeBehind = () => { const bg = m.el; renderHome(); document.body.append(bg); };
    draw();
  }

  async function del(x) {
    if (!confirm('Delete "' + x.title + '" and all its responses? This cannot be undone.')) return;
    try { await api.deleteSession(x.code, x.key); } catch (e) { /* already gone */ }
    saveMine(mine().filter((m) => m.code !== x.code));
    renderHome();
  }
  function importDeck(e) {
    const f = e.target.files[0]; if (!f) return;
    f.text().then((t) => {
      try {
        const j = JSON.parse(t);
        const deck = (j.deck || j).map((a) => Object.assign({}, a, { id: UB.uid() }));
        if (!Array.isArray(deck) || !deck.every((a) => UB.TYPES[a.type])) throw new Error();
        create(j.title || f.name.replace(/\.json$/, ''), deck, Object.assign({}, UB.DEFAULT_SETTINGS, j.settings || {}));
      } catch (err) { toast('That file is not an GrupMate deck.', 'err'); }
    });
  }

  // ---------- open a session ----------
  async function openSession(code, key, present) {
    try {
      S = await api.getSession(code);
      if (!S) { saveMine(mine().filter((m) => m.code !== code)); toast('Session not found.', 'err'); return renderHome(); }
      KEY = key;
      S.settings = Object.assign({}, UB.DEFAULT_SETTINGS, S.settings);
      remember(code, key, S.title);
      [responses, participants, questions] = await Promise.all([api.listResponses(code), api.listParticipants(code), api.listQuestions(code)]);
      loadPrivate(); clearInterval(privTimer); privTimer = setInterval(loadPrivate, 20000);
      unsub = api.subscribe(code, {
        session: (row) => {
          const inc = row.state || {};
          if ((inc.ts || 0) > ((S.state || {}).ts || 0)) { S.state = inc; onStateChanged(); }
          if (!dirty) { if (Array.isArray(row.deck)) S.deck = row.deck; if (row.title) S.title = row.title; }
          if (row.settings) S.settings = Object.assign({}, UB.DEFAULT_SETTINGS, row.settings);
          redraw();
        },
        participant: (row) => { upsert(participants, row, 'id'); redraw(); },
        response: (row) => { upsert(responses, row, 'id'); redraw(); maybeAutoReveal(); },
        question: (row) => { upsert(questions, row, 'id'); redraw(); },
        questionDeleted: (id) => { const n = questions.length; questions = questions.filter((q) => q.id !== id); if (n !== questions.length) redraw(); },
        responseDeleted: (id) => { const n = responses.length; responses = responses.filter((r) => r.id !== id); if (n !== responses.length) redraw(); },
        reaction: (p) => { if (stage && S.settings.reactions) UB.floatEmoji(stage.layer, p.emoji); }
      });
      if (present === 'present') startPresenting(); else if (present === 'report') renderReport(); else renderEditor();
    } catch (e) { toast(UB.errorText(e), 'err'); renderHome(); }
  }
  function upsert(arr, row, k) { const i = arr.findIndex((x) => x[k] === row[k]); if (i >= 0) arr[i] = Object.assign({}, arr[i], row); else arr.push(row); }
  function cleanup() { if (unsub) unsub(); unsub = null; clearInterval(tick); stage = null; }
  const redraw = (() => { let pending = false; return () => { if (pending) return; pending = true; setTimeout(() => { pending = false; if (stage) renderStage(); else if ($('#report')) renderReportBody(); else if ($('#slideList')) renderSlideList(); }, 400); }; })();

  const saveDeck = UB.debounce(async () => {
    try { await api.hostUpdate(S.code, KEY, { deck: S.deck, title: S.title }); dirty = false; remember(S.code, KEY, S.title); setSaved('Saved'); }
    catch (e) { setSaved('Not saved!'); toast(UB.errorText(e), 'err'); }
  }, 600);
  function changed() { dirty = true; setSaved('Saving…'); saveDeck(); renderSlideList(); }
  function setSaved(t) { const s = $('#saved'); if (s) s.textContent = t; }

  // ---------- EDITOR ----------
  function renderEditor() {
    stage = null; clearInterval(tick);
    app.innerHTML = '';
    const title = h('input', { class: 'title-input', value: S.title, oninput: (e) => { S.title = e.target.value; changed(); } });
    app.append(
      topbar(title,
        h('span', { id: 'saved', class: 'muted', style: { fontSize: '.8rem' } }, 'Saved'),
        h('button', { class: 'btn small ghost', onclick: shareModal, title: 'Join link, QR, remote control' }, '🔗 ', h('span', {}, UB.fmtCode(S.code))),
        h('button', { class: 'icon-btn', title: 'Settings', onclick: settingsModal }, '⚙️'),
        h('button', { class: 'btn small ghost', onclick: renderReport, title: 'All results on one page' }, '📈 Report'),
        h('button', { class: 'icon-btn', title: 'Download', onclick: exportModal }, '⬇️'),
        h('button', { class: 'btn small green', onclick: () => startPresenting() }, S.settings.selfPaced ? '📊 Results' : '▶ Present')),
      h('div', { class: 'editor' },
        h('div', { class: 'slides' },
          h('div', { id: 'slideList' }),
          h('button', { class: 'btn block ghost', style: { marginTop: '.6rem' }, onclick: addModal }, '＋ Add activity')),
        h('div', { class: 'form' }, h('div', { class: 'form-inner', id: 'formArea' }), UB.footer())));
    renderSlideList(); renderForm();
  }

  function renderSlideList() {
    const box = $('#slideList'); if (!box) return;
    box.innerHTML = '';
    S.deck.forEach((a, i) => {
      const t = UB.TYPES[a.type];
      const n = UB.isInteractive(a) ? UB.forActivity(responses, a, S.state).length : null;
      box.append(h('div', { class: 'slide-item' + (i === sel ? ' sel' : ''), onclick: () => { sel = i; renderSlideList(); renderForm(); } },
        h('span', { class: 'sn' }, String(i + 1)), h('span', { class: 'ic' }, t.icon),
        h('span', { class: 'txt' }, a.question || h('i', { class: 'muted' }, '(no question yet)'), h('small', {}, t.label + (n ? ' · ' + n + ' responses' : ''))),
        h('span', { class: 'mini' },
          h('button', { class: 'icon-btn', title: 'Move up', onclick: (e) => { e.stopPropagation(); move(i, -1); } }, '↑'),
          h('button', { class: 'icon-btn', title: 'Move down', onclick: (e) => { e.stopPropagation(); move(i, 1); } }, '↓'),
          h('button', { class: 'icon-btn', title: 'Duplicate', onclick: (e) => { e.stopPropagation(); dup(i); } }, '⧉'),
          h('button', { class: 'icon-btn', title: 'Delete', onclick: (e) => { e.stopPropagation(); remove(i); } }, '✕'))));
    });
  }
  function move(i, d) { const j = i + d; if (j < 0 || j >= S.deck.length) return; [S.deck[i], S.deck[j]] = [S.deck[j], S.deck[i]]; sel = j; changed(); renderForm(); }
  function dup(i) { S.deck.splice(i + 1, 0, Object.assign(JSON.parse(JSON.stringify(S.deck[i])), { id: UB.uid() })); sel = i + 1; changed(); renderForm(); }
  function remove(i) { if (S.deck.length === 1) return toast('A deck needs at least one activity.'); if (!confirm('Delete this activity?')) return; S.deck.splice(i, 1); sel = Math.min(sel, S.deck.length - 1); changed(); renderForm(); }

  function addModal() {
    const m = modal(h('h3', {}, 'Add an activity'),
      h('div', { class: 'type-grid' }, ...Object.entries(UB.TYPES).map(([k, t]) =>
        h('button', { class: 'type-card', onclick: () => { S.deck.splice(sel + 1, 0, UB.newActivity(k)); sel = sel + 1; close(); changed(); renderForm(); } },
          h('span', { class: 'ic' }, t.icon), h('b', {}, t.label), h('small', {}, t.hint)))),
      h('div', { class: 'row wrap', style: { marginTop: '1rem' } },
        h('button', { class: 'btn small ghost', onclick: () => { S.deck.splice(sel + 1, 0, Object.assign(UB.newActivity('rating'), { question: 'How are you feeling today?' })); sel++; close(); changed(); renderForm(); } }, '😊 Mood check (1–5)'),
        h('button', { class: 'btn small ghost', onclick: () => { S.deck.splice(sel + 1, 0, Object.assign(UB.newActivity('quiz'), { options: ['True', 'False'], correct: [0] })); sel++; close(); changed(); renderForm(); } }, '✔✘ True / False quiz')));
    const close = m.close;
  }

  function field(label, input) { return [h('label', { class: 'lbl' }, label), input]; }
  function inp(a, k, attrs = {}) {
    return h('input', Object.assign({ class: 'input', value: a[k] ?? '', oninput: (e) => { a[k] = attrs.type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value; changed(); } }, attrs));
  }
  function sw(a, k, label, sub) {
    return h('label', { class: 'switch' }, h('span', {}, label, sub ? h('small', {}, sub) : null),
      h('input', { type: 'checkbox', checked: !!a[k], onchange: (e) => { a[k] = e.target.checked; changed(); } }));
  }
  function sel_(a, k, opts, num = true) {
    return h('select', { class: 'input', onchange: (e) => { a[k] = num ? Number(e.target.value) : e.target.value; changed(); } },
      ...opts.map(([v, l]) => h('option', { value: v, selected: a[k] == v }, l)));
  }

  function renderForm() {
    const box = $('#formArea'); if (!box) return;
    const a = S.deck[sel]; const t = UB.TYPES[a.type];
    box.innerHTML = '';
    box.append(h('div', { class: 'type-head' }, h('span', { style: { fontSize: '1.5rem' } }, t.icon), t.label, h('span', { class: 'muted', style: { fontWeight: 400, fontSize: '.85rem' } }, '— ' + t.hint)));
    const q = h('textarea', { class: 'input', rows: 2, placeholder: a.type === 'slide' ? 'Title' : 'Type your question…', oninput: (e) => { a.question = e.target.value; changed(); } });
    q.value = a.question || '';
    box.append(...field(a.type === 'slide' ? 'Title' : 'Question', q));
    box.append(h('p', { class: 'muted math-tip' }, '➗ Math: put it between dollar signs, e.g. ', h('code', {}, '$\\frac{1}{2}$'), ', ', h('code', {}, '$x^2$'), ', ', h('code', {}, '$\\sqrt{x}$'), '. Works in questions, options and answers.'));
    if (a.type !== 'leaderboard' && a.type !== 'qa') box.append(...field('Image link (optional)', inp(a, 'image', { placeholder: 'https://… (.jpg / .png)' })));

    const optionsEditor = (quiz) => {
      const wrap = h('div', {});
      const draw = () => {
        wrap.innerHTML = '';
        a.options.forEach((o, i) => {
          const input = h('input', { class: 'input', value: o, placeholder: 'Option ' + (i + 1), oninput: (e) => { a.options[i] = e.target.value; changed(); } });
          wrap.append(h('div', { class: 'opt-row' },
            quiz ? h('span', { class: 'letter', style: { background: UB.COLORS[i % 6] } }, UB.SHAPES[i % 6]) : h('span', { class: 'muted', style: { width: '1.4rem' } }, String(i + 1)),
            input,
            quiz ? h('label', { class: 'correct', title: 'Correct answer' }, h('input', { type: 'checkbox', checked: (a.correct || []).includes(i), onchange: (e) => {
              a.correct = (a.correct || []).filter((x) => x !== i); if (e.target.checked) a.correct.push(i); changed();
            } }), 'correct') : null,
            h('button', { class: 'icon-btn', title: 'Remove', onclick: () => {
              if (a.options.length <= 2) return toast('Keep at least 2 options.');
              a.options.splice(i, 1);
              if (a.correct) a.correct = a.correct.filter((x) => x !== i).map((x) => (x > i ? x - 1 : x));
              changed(); draw();
            } }, '✕')));
        });
        if (a.options.length < 6) wrap.append(h('button', { class: 'btn small ghost', onclick: () => { a.options.push(''); changed(); draw(); } }, '＋ Add option'));
      };
      draw();
      return wrap;
    };

    switch (a.type) {
      case 'quiz':
        box.append(...field('Answers (tick the correct one/s)', optionsEditor(true)));
        box.append(h('div', { class: 'row' },
          h('div', { class: 'grow' }, ...field('Time limit', sel_(a, 'time', [[5, '5 seconds'], [10, '10 seconds'], [20, '20 seconds'], [30, '30 seconds'], [45, '45 seconds'], [60, '1 minute'], [90, '1.5 minutes'], [120, '2 minutes'], [240, '4 minutes']]))),
          h('div', { class: 'grow' }, ...field('Points', sel_(a, 'points', [[1, 'Standard (up to 1000)'], [2, 'Double points'], [0, 'No points (practice)']])))));
        box.append(sw(a, 'retry', '🔁 Second chance', 'Self-paced only: a wrong answer gets one retry, for half points'));
        box.append(h('p', { class: 'muted', style: { fontSize: '.85rem' } }, 'Faster correct answers earn more points (500–1000). Streak bonus: +100 per correct answer in a row, up to +500.'));
        break;
      case 'poll':
        box.append(...field('Options', optionsEditor(false)));
        box.append(sw(a, 'multi', 'Allow choosing more than one'));
        break;
      case 'ranking':
        box.append(...field('Items to rank', optionsEditor(false)));
        break;
      case 'wordcloud':
        box.append(...field('Entries per person', sel_(a, 'maxWords', [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']])));
        break;
      case 'scale': {
        const wrap = h('div', {});
        const draw = () => {
          wrap.innerHTML = '';
          a.statements.forEach((s, i) => wrap.append(h('div', { class: 'opt-row' },
            h('input', { class: 'input', value: s, placeholder: 'Statement ' + (i + 1), oninput: (e) => { a.statements[i] = e.target.value; changed(); } }),
            h('button', { class: 'icon-btn', onclick: () => { if (a.statements.length <= 1) return; a.statements.splice(i, 1); changed(); draw(); } }, '✕'))));
          if (a.statements.length < 8) wrap.append(h('button', { class: 'btn small ghost', onclick: () => { a.statements.push(''); changed(); draw(); } }, '＋ Add statement'));
        };
        draw();
        box.append(...field('Statements', wrap));
        box.append(h('div', { class: 'row' },
          h('div', { class: 'grow' }, ...field('From', sel_(a, 'min', [[0, '0'], [1, '1']]))),
          h('div', { class: 'grow' }, ...field('To', sel_(a, 'max', [[3, '3'], [4, '4'], [5, '5'], [7, '7'], [10, '10']])))));
        box.append(h('div', { class: 'row' },
          h('div', { class: 'grow' }, ...field('Low label', inp(a, 'minLabel'))),
          h('div', { class: 'grow' }, ...field('High label', inp(a, 'maxLabel')))));
        break;
      }
      case 'rating': {
        const labelsBox = h('div', {});
        const drawLabels = () => {
          labelsBox.innerHTML = '';
          if (a.style !== 'emoji') return;
          if (!Array.isArray(a.labels) || a.labels.length !== a.max) a.labels = UB.emojiSet('faces', a.max);
          labelsBox.append(h('label', { class: 'lbl' }, 'Emoji for each rating (tap a box to change it)'),
            h('div', { class: 'emoji-row' }, ...a.labels.map((e, i) => h('div', { class: 'emoji-cell' },
              h('input', { class: 'input emoji-in', value: e, maxlength: 8, oninput: (ev) => { a.labels[i] = ev.target.value.trim() || String(i + 1); changed(); } }),
              h('small', {}, String(i + 1))))),
            h('div', { class: 'row wrap', style: { marginTop: '.6rem', gap: '.4rem' } },
              h('span', { class: 'muted', style: { fontSize: '.8rem' } }, 'Presets:'),
              ...Object.entries(UB.EMOJI_SETS).map(([k, set]) => h('button', { class: 'btn small ghost', onclick: () => { a.labels = UB.emojiSet(k, a.max); changed(); drawLabels(); } }, UB.emojiSet(k, Math.min(a.max, 5)).join('') + ' ' + set.name))),
            h('p', { class: 'muted', style: { fontSize: '.8rem' } }, 'Any emoji works. On a Mac, press Control + Command + Space to open the emoji picker.'));
        };
        box.append(h('div', { class: 'row' },
          h('div', { class: 'grow' }, ...field('Scale', h('select', { class: 'input', onchange: (e) => { a.max = Number(e.target.value); if (a.style === 'emoji') a.labels = UB.emojiSet('faces', a.max); changed(); drawLabels(); } },
            ...[3, 4, 5, 7, 10].map((v) => h('option', { value: v, selected: a.max == v }, '1 to ' + v))))),
          h('div', { class: 'grow' }, ...field('Show options as', h('select', { class: 'input', onchange: (e) => { a.style = e.target.value; changed(); drawLabels(); } },
            ...[['emoji', '😊 Emojis'], ['stars', '⭐ Stars'], ['numbers', '🔢 Numbers']].map(([v, l]) => h('option', { value: v, selected: a.style === v }, l)))))));
        box.append(labelsBox);
        drawLabels();
        box.append(h('div', { class: 'row' },
          h('div', { class: 'grow' }, ...field('Label for 1 (optional)', inp(a, 'lowLabel', { placeholder: 'e.g. Lowest' }))),
          h('div', { class: 'grow' }, ...field('Label for highest (optional)', inp(a, 'highLabel', { placeholder: 'e.g. Highest' })))));
        break;
      }
      case 'number':
        box.append(h('div', { class: 'row' },
          h('div', { class: 'grow' }, ...field('Correct answer (optional)', inp(a, 'answer', { type: 'number', step: 'any' }))),
          h('div', { class: 'grow' }, ...field('Unit (optional)', inp(a, 'unit', { placeholder: 'e.g. kg, students' })))));
        box.append(h('p', { class: 'muted', style: { fontSize: '.85rem' } }, 'Shows a histogram with mean and median. If you give the answer, you can reveal it with the 3 closest guesses.'));
        break;
      case 'slide': {
        const b = h('textarea', { class: 'input', rows: 6, placeholder: 'Text to show (instructions, a problem, notes)…', oninput: (e) => { a.body = e.target.value; changed(); } });
        b.value = a.body || '';
        box.append(...field('Text', b));
        break;
      }
      case 'leaderboard':
        box.append(sw(a, 'podium', 'Show as podium with confetti', 'Off = top-10 list'));
        break;
      case 'qa':
        box.append(h('p', { class: 'muted' }, 'Shows the audience\'s questions on screen. Students can ask questions anytime from the 🙋 tab on their phones (if Q&A is on in ⚙️ Settings).'));
        break;
    }
    const n = UB.isInteractive(a) ? UB.forActivity(responses, a, S.state).length : 0;
    if (n) box.append(h('p', { class: 'muted', style: { marginTop: '1.5rem', fontSize: '.85rem' } }, '⚠️ This activity already has ' + n + ' responses. Changing its options may mix up the results.'));
  }

  // ---------- REPORT: all results on one page ----------
  let reportTab = 'act', openStudent = null;
  function renderReport() {
    stage = null; clearInterval(tick); document.onkeydown = null;
    app.innerHTML = '';
    app.append(
      topbar(h('span', { class: 'rep-title', style: { fontWeight: 700, fontSize: '1.05rem', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, '📈 ' + S.title),
        h('button', { class: 'btn small ghost', onclick: () => renderEditor() }, '✏️ Edit'),
        h('button', { class: 'icon-btn', title: 'Download CSV', onclick: exportCSV }, '⬇️'),
        h('button', { class: 'btn small green', onclick: () => startPresenting() }, S.settings.selfPaced ? '📊 Results screen' : '▶ Present')),
      h('div', { class: 'report', id: 'report' }));
    renderReportBody();
  }
  function studentRows() {
    const acts = S.deck.filter(UB.isInteractive);
    const lb = UB.leaderboard(S.deck, responses, participants, S.state);
    const byP = new Map(participants.map((p) => [p.id, { pid: p.id, name: p.nickname, n: 0, lastAt: p.joined_at }]));
    acts.forEach((a) => UB.forActivity(responses, a, S.state).forEach((r) => {
      if (!byP.has(r.participant_id)) byP.set(r.participant_id, { pid: r.participant_id, name: r.nickname, n: 0, lastAt: r.created_at });
      const x = byP.get(r.participant_id); x.n++; if (!x.lastAt || Date.parse(r.created_at) > Date.parse(x.lastAt)) x.lastAt = r.created_at;
    }));
    const hasQuiz = S.deck.some((a) => a.type === 'quiz');
    return { total: acts.length, hasQuiz, rows: [...byP.values()].map((x) => { const l = lb.find((q) => q.pid === x.pid) || {}; return Object.assign(x, { score: l.score || 0, correct: l.correct || 0 }); }).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)) };
  }
  function renderReportBody() {
    const box = $('#report'); if (!box) return;
    const y = window.scrollY;
    const f = S.settings.filter;
    const { total, rows, hasQuiz } = studentRows();
    const finished = rows.filter((r) => r.n >= total).length;
    const quizCount = S.deck.filter((a) => a.type === 'quiz').length;
    const avg = rows.length && hasQuiz ? Math.round(rows.reduce((s, r) => s + (r.score || 0), 0) / rows.length) : null;
    box.innerHTML = '';
    box.append(h('div', { class: 'rep-stats' },
      ...[['👥', participants.length, 'joined'], ['✍️', rows.filter((r) => r.n > 0).length, 'answered at least one'], ['✅', finished, 'finished all ' + total],
        avg != null ? ['🏆', avg, 'average quiz points'] : null, ['🙋', questions.filter((q) => q.status !== 'hidden').length + privateQs.length, 'questions' + (privateQs.length ? ' (' + privateQs.length + ' private)' : '')]]
        .filter(Boolean).map(([e, v, l]) => h('div', { class: 'rep-stat' }, h('b', {}, e + ' ' + v), h('small', {}, l)))),
      h('div', { class: 'row wrap', style: { margin: '1rem 0' } },
        h('div', { class: 'tabs' },
          h('button', { class: reportTab === 'act' ? 'on' : '', onclick: () => { reportTab = 'act'; renderReportBody(); } }, '📊 By activity'),
          h('button', { class: reportTab === 'stu' ? 'on' : '', onclick: () => { reportTab = 'stu'; renderReportBody(); } }, '👤 By student')),
        h('span', { class: 'muted', style: { fontSize: '.8rem' } }, '● Live — updates as answers come in'),
        S.settings.selfPaced ? h('button', { class: 'btn small ghost', style: { marginLeft: 'auto' }, onclick: () => setState({ closed: !S.state.closed }).then(() => renderReportBody()) }, S.state.closed ? '🔓 Reopen submissions' : '🔒 Close submissions') : null));
    if (reportTab === 'act') {
      S.deck.forEach((a, i) => {
        if (!UB.isInteractive(a)) return;
        const rs = UB.forActivity(responses, a, S.state);
        const card = h('div', { class: 'rep-card' },
          h('div', { class: 'rep-head' }, h('span', { class: 'rep-num' }, String(i + 1)), h('span', { class: 'rep-q' }, UB.TYPES[a.type].icon + ' ' + (UB.clean(a.question, f) || '(no question)')),
            h('span', { class: 'rep-n' }, rs.length + ' / ' + participants.length)));
        const res = h('div', { class: 'rep-res rep-' + a.type });
        card.append(res);
        if (!rs.length) res.append(h('p', { class: 'muted center' }, 'No answers yet.'));
        else {
          UB.renderResults(res, a, rs, { filter: f, reveal: true, names: true, percent: false, max: 200 });
          if (a.type === 'quiz') { const c = rs.filter((r) => UB.isCorrect(a, r)).length; card.append(h('p', { class: 'muted center', style: { margin: '.4rem 0 0' } }, c + ' of ' + rs.length + ' correct (' + Math.round((100 * c) / rs.length) + '%)')); }
        }
        box.append(card);
      });
      box.append(privateList());
      const qs = questions.filter((q) => q.status !== 'hidden');
      if (qs.length) box.append(h('div', { class: 'rep-card' }, h('div', { class: 'rep-head' }, h('span', { class: 'rep-q' }, '🙋 Q&A (' + qs.length + ')')),
        ...qs.sort((a, b) => b.upvotes - a.upvotes).map((q) => h('div', { class: 'rep-qa' }, h('b', {}, '▲' + q.upvotes), h('div', { class: 'rep-qa-body' }, h('span', {}, UB.clean(q.body, f)), UB.replyBox(q, S.settings)), h('small', {}, q.nickname === 'Anonymous' ? '🕶️ Anonymous' : UB.clean(q.nickname, f)), h('button', { class: 'icon-btn', title: q.reply ? 'Edit reply' : 'Reply', onclick: () => replyModal(q) }, '💬')))));
    } else {
      const tbl = h('div', { class: 'rep-table' });
      tbl.append(h('div', { class: 'rep-tr rep-th' }, h('span', {}, 'Student'), h('span', {}, 'Answered'), hasQuiz ? h('span', {}, 'Quiz') : null, h('span', {}, 'Last active')));
      if (!rows.length) tbl.append(h('p', { class: 'muted center' }, 'No students yet.'));
      rows.forEach((r) => {
        const done = r.n >= total;
        const tr = h('div', { class: 'rep-tr' + (openStudent === r.pid ? ' open' : ''), onclick: () => { openStudent = openStudent === r.pid ? null : r.pid; renderReportBody(); } },
          h('span', { class: 'nm' }, (done ? '✅ ' : r.n ? '🟡 ' : '⚪ ') + UB.clean(r.name, f)),
          h('span', {}, r.n + ' / ' + total),
          hasQuiz ? h('span', {}, (r.score || 0) + ' pts · ' + (r.correct || 0) + '/' + quizCount) : null,
          h('span', { class: 'muted' }, r.lastAt ? new Date(r.lastAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''));
        tbl.append(tr);
        if (openStudent === r.pid) {
          const det = h('div', { class: 'rep-detail' });
          S.deck.forEach((a, i) => {
            if (!UB.isInteractive(a)) return;
            const resp = UB.forActivity(responses, a, S.state).find((x) => x.participant_id === r.pid);
            det.append(h('div', { class: 'rep-ans' }, h('small', {}, (i + 1) + '. ' + UB.clean(a.question, f)),
              h('span', {}, resp ? UB.clean(UB.answerText(a, resp), f) + (a.type === 'quiz' ? (UB.isCorrect(a, resp) ? '  ✔' : '  ✘') : '') : h('i', { class: 'muted' }, '— not answered'))));
          });
          tbl.append(det);
        }
      });
      box.append(tbl);
    }
    window.scrollTo(0, y);
  }

  // ---------- modals ----------
  function modal(...kids) {
    const bg = h('div', { class: 'modal-bg', onclick: (e) => { if (e.target === bg) close(); } }, h('div', { class: 'modal' }, ...kids));
    const close = () => bg.remove();
    (stage ? stage.root : document.body).append(bg);
    return { close, el: bg };
  }
  function settingsModal() {
    const st = S.settings;
    const s = (k, label, sub) => h('label', { class: 'switch' }, h('span', {}, label, sub ? h('small', {}, sub) : null),
      h('input', { type: 'checkbox', checked: !!st[k], onchange: async (e) => { st[k] = e.target.checked; try { await api.hostUpdate(S.code, KEY, { settings: st }); } catch (er) { toast(UB.errorText(er), 'err'); } if (k === 'selfPaced') { if (stage) renderStage(); else { const bg = e.target.closest('.modal-bg'); renderEditor(); if (bg) document.body.append(bg); } } } }));
    modal(h('h3', {}, '⚙️ Session settings'),
      s('qa', '🙋 Audience Q&A', 'Students can ask and upvote questions anytime'),
      s('qaAnon', '🕶️ Allow anonymous questions', 'Students can hide their name when asking'),
      s('qaModeration', '🛡️ Moderate questions', 'New questions wait for your approval'),
      h('label', { class: 'switch' }, h('span', {}, '💬 Reply as', h('small', {}, 'Your name on replies, e.g. “Sir Justin”. Blank = “Teacher”.')),
        h('input', { class: 'input', style: { width: '11rem', height: 'auto', appearance: 'auto' }, maxlength: 30, placeholder: 'Teacher', value: st.replyName || '', onchange: async (e) => { st.replyName = e.target.value.trim(); try { await api.hostUpdate(S.code, KEY, { settings: st }); toast('Saved.', 'ok'); } catch (er) { toast(UB.errorText(er), 'err'); } } })),
      s('reactions', '🎉 Emoji reactions', 'Floating emojis on the screen'),
      s('anonymous', '🕶️ Anonymous mode', 'No nicknames asked; quiz uses "Player #"'),
      s('filter', '🧼 Language filter', 'Masks common English & Filipino profanity'),
      s('phoneResults', '📱 Show results on phones', 'After answering, students see the live results'),
      s('allowRemove', '🗑 Students can remove their answers', 'Not for quizzes. They can still change answers.'),
      s('quizLeaderboard', '🏅 Leaderboard after each quiz question'),
      s('autoReveal', '⚡ Auto-reveal quiz answer', 'When everyone has answered or time runs out'),
      s('selfPaced', '📝 Self-paced mode', 'Students go through every activity on their own, anytime — like homework. Quizzes time each student separately.'),
      h('div', { class: 'row', style: { justifyContent: 'flex-end', marginTop: '1rem' } }, h('button', { class: 'btn', onclick: (e) => e.target.closest('.modal-bg').remove() }, 'Done')));
  }
  function shareModal() {
    const url = UB.joinUrl(S.code);
    const remote = location.href.split('?')[0] + '?' + DEMO_Q + 'code=' + S.code + '#k=' + KEY;
    const copy = (t) => navigator.clipboard.writeText(t).then(() => toast('Copied', 'ok'));
    modal(h('h3', {}, '🔗 Share'),
      h('div', { class: 'row wrap', style: { alignItems: 'flex-start', gap: '1.5rem' } },
        h('div', { style: { width: '200px' }, html: UB.qrSvg(url, 5) }),
        h('div', { class: 'grow' },
          h('p', { style: { margin: '0 0 .3rem' } }, 'Students go to ', h('b', {}, UB.shortJoin()), ' and enter'),
          h('div', { style: { fontSize: '2.6rem', fontWeight: 800, color: 'var(--maroon)', letterSpacing: '.05em' } }, UB.fmtCode(S.code)),
          h('div', { class: 'row', style: { marginTop: '.6rem' } }, h('input', { class: 'input', value: url, readonly: true }), h('button', { class: 'btn small', onclick: () => copy(url) }, 'Copy')))),
      h('label', { class: 'lbl' }, '🎮 Host link (keep private)'),
      h('p', { class: 'muted', style: { margin: '0 0 .4rem', fontSize: '.85rem' } }, 'Open this on your phone to use it as a remote, or on another computer to present. Anyone with this link can control the session.'),
      h('div', { class: 'row' }, h('input', { class: 'input', value: remote, readonly: true }), h('button', { class: 'btn small ghost', onclick: () => copy(remote) }, 'Copy')),
      h('label', { class: 'lbl' }, '✏️ Personalize the code'),
      (() => {
        const inp = h('input', { class: 'input', value: S.code, maxlength: 12, autocapitalize: 'characters', spellcheck: 'false', style: { textTransform: 'uppercase', fontWeight: 700, letterSpacing: '.08em' },
          oninput: (e) => { const v = UB.normCode(e.target.value); if (v !== e.target.value) e.target.value = v; } });
        return h('div', {},
          h('div', { class: 'row' }, inp, h('button', { class: 'btn small', onclick: async (e) => {
            const next = UB.normCode(inp.value);
            if (next === S.code) return toast('That is already the code.');
            if (!UB.validCode(next)) return toast(UB.errorText({ code: 'bad_code' }), 'err');
            if (participants.length && !confirm(participants.length + ' student(s) already joined with ' + S.code + '. They will need to join again with ' + next + '. Change it?')) return;
            e.target.disabled = true;
            try {
              await api.changeCode(S.code, KEY, next);
              const old = S.code;
              saveMine(mine().map((x) => (x.code === old ? Object.assign(x, { code: next }) : x)));
              toast('Code changed to ' + next + ' ✅', 'ok');
              go(next);
            } catch (er) { toast(UB.errorText(er), 'err'); e.target.disabled = false; }
          } }, 'Save code')),
          h('p', { class: 'muted', style: { fontSize: '.8rem', margin: '.35rem 0 0' } }, '4–12 letters or numbers, e.g. MATH10A or MHD2027. Letters are not case-sensitive for students.'));
      })(),
      api.mode === 'demo' ? h('p', { class: 'muted', style: { fontSize: '.8rem' } }, 'Demo mode: open the join link in other tabs of this same browser to play as students.') : null);
  }
  function exportModal() {
    modal(h('h3', {}, '⬇️ Download'),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn', onclick: exportCSV }, '📄 Responses (CSV for Excel/Sheets)'),
        h('button', { class: 'btn ghost', onclick: exportDeck }, '🗂 Deck file (.json) to reuse')));
  }
  async function exportCSV() {
    [responses, participants, questions] = await Promise.all([api.listResponses(S.code), api.listParticipants(S.code), api.listQuestions(S.code)]);
    const rows = [['Activity #', 'Type', 'Question', 'Participant', 'Answer', 'Correct', 'Points', 'Seconds', 'Submitted']];
    S.deck.forEach((a, i) => {
      if (!UB.isInteractive(a)) return;
      UB.forActivity(responses, a, S.state).forEach((r) => rows.push([i + 1, UB.TYPES[a.type].label, a.question, r.nickname, UB.answerText(a, r),
        a.type === 'quiz' ? (UB.isCorrect(a, r) ? 'yes' : 'no') : '', a.type === 'quiz' ? UB.quizPoints(a, r) : '',
        r.elapsed_ms != null ? (r.elapsed_ms / 1000).toFixed(1) : '', new Date(r.created_at).toLocaleString()]));
    });
    questions.forEach((q) => rows.push(['Q&A', 'Question', q.body, q.nickname, q.reply ? 'Reply: ' + q.reply : '', '', q.upvotes + ' upvotes', '', new Date(q.created_at).toLocaleString() + ' (' + q.status + ')']));
    await loadPrivate();
    privateQs.forEach((q) => rows.push(['Q&A', 'Private question', q.body, q.nickname, q.reply ? 'Reply: ' + q.reply : '', '', '', '', new Date(q.created_at).toLocaleString() + ' (private, ' + (q.status === 'answered' ? 'done' : 'open') + ')']));
    const lb = UB.leaderboard(S.deck, responses, participants, S.state);
    if (lb.some((x) => x.score)) { rows.push([]); rows.push(['Leaderboard', 'Rank', 'Name', 'Score', 'Correct']); lb.forEach((x, i) => rows.push(['', i + 1, x.name, x.score, x.correct])); }
    UB.download('GrupMate ' + S.title.replace(/[^\w\- ]+/g, '') + ' ' + S.code + '.csv', UB.csv(rows));
  }
  function exportDeck() {
    UB.download('GrupMate deck ' + S.title.replace(/[^\w\- ]+/g, '') + '.json', JSON.stringify({ title: S.title, settings: S.settings, deck: S.deck }, null, 2), 'application/json');
  }

  // ---------- PRESENTER ----------
  const cur = () => (S.state.lobby || S.state.index == null ? null : S.deck[S.state.index]);
  const roundOf = (a) => ((S.state.rounds || {})[a.id] || 0);
  const curResponses = (a) => UB.forActivity(responses, a, S.state);

  async function setState(patch) {
    S.state = Object.assign({}, S.state, patch, { ts: Date.now() });
    onStateChanged();
    renderStage();
    try { await api.hostUpdate(S.code, KEY, { state: S.state }); } catch (e) { toast(UB.errorText(e), 'err'); }
  }
  function onStateChanged() {
    const a = cur();
    if (a && a.type === 'quiz' && S.state.phase === 'question' && S.state.nonce !== quizNonce) { quizNonce = S.state.nonce; quizStart = Date.now(); }
  }

  function startPresenting() {
    app.innerHTML = '';
    const root = h('div', { class: 'stage' });
    const layer = h('div', { class: 'layer' });
    stage = { root, layer, main: h('div', { class: 'stage-main' }), top: h('div', { class: 'stage-top' }), bottom: h('div', { class: 'stage-bottom' }) };
    root.append(stage.top, stage.main, stage.bottom, layer);
    app.append(root);
    document.onkeydown = (e) => {
      if (!stage || e.target.matches('input, textarea')) return;
      if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); next(); }
      else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); prev(); }
      else if (e.key === 'h') toggleHide();
      else if (e.key === 'f') fullscreen();
      else if (e.key === 'q') qrOverlay();
      else if (e.key === 'Escape') $$('.overlay, .side-panel, .modal-bg', root).forEach((x) => x.remove());
    };
    clearInterval(tick);
    tick = setInterval(onTick, 250);
    if (!S.state.ts) setState({ lobby: true }); else { onStateChanged(); renderStage(); }
  }
  function goHome() {
    document.onkeydown = null;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    location.href = 'host.html' + (DEMO_Q ? '?demo' : '');
  }
  function stopPresenting() {
    document.onkeydown = null;
    if (document.fullscreenElement) document.exitFullscreen();
    renderEditor();
  }

  function goTo(i) {
    const a = S.deck[i]; if (!a) return;
    if (S.settings.selfPaced) return setState({ lobby: false, index: i, activity: a.id, phase: a.type === 'quiz' ? 'reveal' : null, reveal: a.type === 'number', hide: false, nonce: Date.now() });
    const played = a.type === 'quiz' && curResponses(a).length > 0;
    setState({ lobby: false, index: i, activity: a.id, locked: played, reveal: false,
      phase: a.type === 'quiz' ? (played ? 'reveal' : 'question') : null,
      hide: false, nonce: Date.now() });
  }
  function next() {
    if (S.state.lobby) return goTo(0);
    if (S.settings.selfPaced) { if (S.state.index < S.deck.length - 1) return goTo(S.state.index + 1); return toast('That was the last activity'); }
    const a = cur();
    if (a && a.type === 'quiz') {
      if (S.state.phase === 'question') return reveal();
      if (S.state.phase === 'reveal' && S.settings.quizLeaderboard && a.points) return setState({ phase: 'leaderboard' });
    }
    if (a && a.type === 'number' && a.answer !== '' && a.answer != null && !S.state.reveal && curResponses(a).length) return setState({ reveal: true, locked: true });
    if (S.state.index < S.deck.length - 1) goTo(S.state.index + 1);
    else toast('That was the last activity 🎉');
  }
  function prev() {
    if (S.state.lobby) return;
    if (S.state.index > 0) goTo(S.state.index - 1); else setState({ lobby: true, activity: null });
  }
  function reveal() { setState({ phase: 'reveal', locked: true }); }
  function toggleHide() { setState({ hide: !S.state.hide }); }
  function maybeAutoReveal() {
    const a = cur();
    if (!stage || !a || a.type !== 'quiz' || S.state.phase !== 'question' || !S.settings.autoReveal) return;
    const n = curResponses(a).length;
    if (participants.length && n >= participants.length) setTimeout(() => { if (S.state.phase === 'question' && cur() === a) reveal(); }, 700);
  }
  function onTick() {
    if (!stage) return;
    const a = cur();
    if (a && a.type === 'quiz' && S.state.phase === 'question') {
      const left = Math.max(0, a.time * 1000 - (Date.now() - quizStart));
      const ring = $('.timer-ring', stage.main);
      if (ring) { ring.style.setProperty('--p', (100 * left) / (a.time * 1000) + '%'); ring.firstChild.textContent = Math.ceil(left / 1000); }
      if (left <= 0 && S.settings.autoReveal) reveal();
    }
    const cd = $('.countdown', stage.root);
    if (S.state.timer && S.state.timer.end) {
      const left = Math.max(0, S.state.timer.end - Date.now());
      const txt = Math.floor(left / 60000) + ':' + String(Math.floor((left % 60000) / 1000)).padStart(2, '0');
      if (cd) { cd.textContent = left ? '⏱ ' + txt : "⏰ Time's up!"; cd.classList.toggle('done', !left); }
    }
  }

  function renderStage() {
    if (!stage) return;
    const a = cur(); const st = S.state; const f = S.settings.filter;
    const dark = st.lobby || (a && (a.type === 'leaderboard' || (a.type === 'quiz' && st.phase === 'leaderboard')));
    stage.root.classList.toggle('dark', !!dark);
    // top bar
    stage.top.innerHTML = '';
    stage.top.append(
      h('div', { class: 'joininfo' }, 'Join at ', h('b', { style: { fontSize: '1em', letterSpacing: 0 } }, UB.shortJoin()), ' · code ', h('b', {}, UB.fmtCode(S.code))),
      h('div', { class: 'brand' }, h('img', { src: 'img/logo.png?v=1.13.5', alt: '', class: 'logo' }), 'Grup', h('b', {}, 'Mate')));
    $$('.countdown', stage.root).forEach((x) => x.remove());
    if (st.timer && st.timer.end) stage.root.append(h('div', { class: 'countdown', title: 'Click to stop', style: { cursor: 'pointer' }, onclick: () => setState({ timer: null }) }, '⏱'));

    const m = stage.main; m.innerHTML = '';
    if (st.lobby) renderLobby(m);
    else if (a) {
      const rs = curResponses(a);
      if (a.type === 'quiz') renderQuizStage(m, a, rs);
      else if (a.type === 'leaderboard') renderBoard(m, a.podium, a.question);
      else if (a.type === 'qa') { m.append(h('div', { class: 'stage-q' }, UB.clean(a.question, f))); m.append(qaList(true)); }
      else if (a.type === 'slide') {
        m.append(h('div', { class: 'stage-q', style: { marginTop: '6vh' } }, UB.clean(a.question, f)));
        if (a.image) m.append(h('img', { class: 'stage-img', src: a.image, alt: '' }));
        m.append(h('div', { class: 'slide-body' }, a.body || ''));
      } else {
        m.append(h('div', { class: 'stage-q' }, UB.clean(a.question, f) || h('span', { class: 'muted' }, '(no question)')));
        if (a.image) m.append(h('img', { class: 'stage-img', src: a.image, alt: '' }));
        const res = h('div', { class: 'stage-res' }); m.append(res);
        UB.renderResults(res, a, rs, { filter: f, hidden: st.hide, reveal: st.reveal });
      }
    }
    renderControls();
    onTick();
  }

  function selfStats() {
    const acts = S.deck.filter(UB.isInteractive);
    const per = new Map();
    acts.forEach((a) => UB.forActivity(responses, a, S.state).forEach((r) => per.set(r.participant_id, (per.get(r.participant_id) || 0) + 1)));
    return { started: per.size, finished: [...per.values()].filter((v) => v >= acts.length).length, total: acts.length };
  }
  function renderLobby(m) {
    const url = UB.joinUrl(S.code);
    if (S.settings.selfPaced) {
      const st = selfStats();
      m.append(h('div', { class: 'lobby' },
        h('div', { class: 'qr', html: UB.qrSvg(url, 8) }),
        h('div', {},
          h('div', { style: { opacity: .85, fontSize: '1.3rem' } }, '📝 Self-paced · students answer anytime at ', h('b', {}, UB.shortJoin())),
          h('h1', {}, S.title),
          h('div', { class: 'bigcode' + (S.code.length > 7 ? ' long' : '') }, UB.fmtCode(S.code)),
          h('div', { style: { fontSize: '1.2rem', lineHeight: 1.7 } },
            '👥 ', h('b', {}, String(participants.length)), ' joined · ✍️ ', h('b', {}, String(st.started)), ' started · ✅ ', h('b', {}, String(st.finished)), ' finished all ' + st.total,
            S.state.closed ? h('div', { style: { color: '#ffb4a8', fontWeight: 700 } }, '🔒 Closed: students can no longer answer') : h('div', { style: { opacity: .8 } }, '🟢 Open: you can close this tab — answers keep coming in')),
          h('div', { class: 'row wrap', style: { marginTop: '1.2rem' } },
            h('button', { class: 'btn gold', style: { fontSize: '1.1rem', padding: '.8rem 1.6rem' }, onclick: () => goTo(0) }, '📊 View results ▶'),
            h('button', { class: 'btn ghost', style: { color: '#fff', boxShadow: 'inset 0 0 0 1.5px #fff' }, onclick: () => { document.onkeydown = null; if (document.fullscreenElement) document.exitFullscreen(); renderReport(); } }, '📈 Full report'),
            h('button', { class: 'btn ghost', style: { color: '#fff', boxShadow: 'inset 0 0 0 1.5px #fff' }, onclick: () => setState({ closed: !S.state.closed }) }, S.state.closed ? '🔓 Reopen' : '🔒 Close submissions')))));
      return;
    }
    m.append(h('div', { class: 'lobby' },
      h('div', { class: 'qr', html: UB.qrSvg(url, 8) }),
      h('div', {},
        h('div', { style: { opacity: .85, fontSize: '1.3rem' } }, 'Go to ', h('b', {}, UB.shortJoin()), ' or scan the QR'),
        h('h1', {}, S.title),
        h('div', { class: 'bigcode' + (S.code.length > 7 ? ' long' : '') }, UB.fmtCode(S.code)),
        h('div', { style: { fontSize: '1.2rem' } }, '👥 ', h('b', {}, String(participants.length)), ' joined', participants.length ? '' : ' — waiting for players…'),
        h('div', { class: 'names' }, ...participants.slice(-60).map((p) => h('span', {}, UB.clean(p.nickname, S.settings.filter)))),
        h('button', { class: 'btn gold', style: { marginTop: '1.4rem', fontSize: '1.2rem', padding: '.9rem 2rem' }, onclick: () => goTo(0) }, 'Start ▶'))));
  }

  function renderQuizStage(m, a, rs) {
    const st = S.state; const f = S.settings.filter;
    if (st.phase === 'leaderboard') return renderBoard(m, false, 'Leaderboard', S.state.index);
    if (S.settings.selfPaced) {
      m.append(h('div', { class: 'stage-q', style: { textAlign: 'center' } }, UB.clean(a.question, f)));
      const res = h('div', { class: 'stage-res' }); m.append(res);
      UB.renderResults(res, a, rs, { filter: f, reveal: true });
      const nC = rs.filter((r) => UB.isCorrect(a, r)).length;
      m.append(h('div', { class: 'center muted', style: { fontSize: '1.1rem' } }, nC + ' of ' + rs.length + ' got it right' + (rs.length ? ' (' + Math.round((100 * nC) / rs.length) + '%)' : '')));
      return;
    }
    m.append(h('div', { class: 'stage-q', style: { textAlign: 'center' } }, UB.clean(a.question, f)));
    if (st.phase === 'question') {
      m.append(h('div', { class: 'quiz-mid' },
        h('div', { class: 'timer-ring' }, h('span', {}, String(a.time))),
        a.image ? h('img', { class: 'stage-img', src: a.image, alt: '', style: { margin: 0 } }) : h('div', { style: { fontSize: '1.2rem' }, class: 'muted' }, a.points === 2 ? '⭐ Double points!' : a.points ? '' : 'Practice — no points'),
        h('div', { class: 'answered-count' }, h('b', {}, String(rs.length)), 'answers')));
      m.append(h('div', { class: 'quiz-opts' }, ...a.options.map((o, i) => h('div', { class: 'quiz-opt' }, h('span', { class: 'letter', style: { background: UB.COLORS[i % 6] } }, UB.SHAPES[i % 6]), h('span', {}, UB.clean(o, f))))));
    } else {
      const res = h('div', { class: 'stage-res' }); m.append(res);
      UB.renderResults(res, a, rs, { filter: f, reveal: true });
      const nCorrect = rs.filter((r) => UB.isCorrect(a, r)).length;
      m.append(h('div', { class: 'center muted', style: { fontSize: '1.1rem' } }, nCorrect + ' of ' + rs.length + ' got it right' + (rs.length ? ' (' + Math.round((100 * nCorrect) / rs.length) + '%)' : '')));
    }
  }

  function renderBoard(m, podium, title, upto) {
    const lb = UB.leaderboard(S.deck, responses, participants, S.state, upto ?? Infinity).filter((x) => x.score > 0 || participants.length < 30);
    const f = S.settings.filter;
    m.append(h('div', { class: 'stage-q', style: { textAlign: 'center' } }, UB.clean(title || 'Leaderboard', f)));
    if (!lb.length) { m.append(h('div', { class: 'center big', style: { opacity: .8 } }, 'No quiz scores yet.')); return; }
    if (podium) {
      const order = [lb[1], lb[0], lb[2]];
      m.append(h('div', { class: 'podium' }, ...order.map((x, k) => x ? h('div', { class: 'pod p' + [2, 1, 3][k] },
        h('div', { class: 'who' }, UB.clean(x.name, f)), h('div', { class: 'pts' }, x.score + ' pts'),
        h('div', { class: 'block' }, ['🥈', '🥇', '🥉'][k])) : h('div', { class: 'pod' }))));
      if (window.confetti && !stage.confettiDone) { stage.confettiDone = true; setTimeout(() => window.confetti({ particleCount: 220, spread: 100, origin: { y: .6 } }), 2200); }
    } else {
      m.append(h('div', { class: 'lb' }, ...lb.slice(0, podium === false && upto != null ? 5 : 10).map((x, i) => h('div', { class: 'lb-row', style: { animationDelay: i * 90 + 'ms' } },
        h('span', { class: 'pos' }, String(i + 1)), h('span', { class: 'nm' }, UB.clean(x.name, f)),
        x.streak > 1 ? h('span', { title: 'streak' }, '🔥' + x.streak) : null,
        x.last ? h('span', { class: 'gain' }, '+' + x.last) : null, h('span', {}, String(x.score))))));
    }
  }

  function renderControls() {
    const b = stage.bottom; b.innerHTML = '';
    const a = cur(); const st = S.state;
    const pending = questions.filter((q) => q.status === 'pending').length;
    const openQ = questions.filter((q) => ['visible', 'pinned', 'pending'].includes(q.status)).length + privateQs.filter((q) => q.status === 'visible').length;
    const btn = (icon, title, fn, on) => h('button', { class: 'icon-btn' + (on ? ' on' : ''), title, onclick: fn }, icon);
    let nextLabel = '▶';
    if (!S.settings.selfPaced && a && a.type === 'quiz' && st.phase === 'question') nextLabel = '⏭ Reveal';
    b.append(...[
      btn('◀', 'Previous (←)', prev),
      h('button', { class: 'btn small', onclick: next, title: 'Next (→ / space)' }, nextLabel),
      h('span', { class: 'stat' }, st.lobby ? (S.settings.selfPaced ? '📝 Self-paced' : 'Lobby') : (st.index + 1) + ' / ' + S.deck.length),
      S.settings.selfPaced ? h('span', { class: 'stat' }, '✅ ' + selfStats().finished + ' finished') : null,
      h('span', { class: 'stat' }, '👥 ' + participants.length + (a && UB.isInteractive(a) ? ' · ✍️ ' + curResponses(a).length : '')),
      h('div', { class: 'grow' }),
      a && UB.isInteractive(a) && a.type !== 'quiz' ? btn(st.hide ? '🙈' : '👁', st.hide ? 'Show results (h)' : 'Hide results (h)', toggleHide, st.hide) : null,
      S.settings.selfPaced ? btn(st.closed ? '🔒' : '🔓', st.closed ? 'Reopen the session (students can answer again)' : 'Close submissions for the whole session', () => setState({ closed: !st.closed }), st.closed)
        : a && UB.isInteractive(a) ? btn(st.locked ? '🔒' : '🔓', st.locked ? 'Unlock responses' : 'Lock responses', () => setState({ locked: !st.locked }), st.locked) : null,
      a && UB.isInteractive(a) ? btn('🔄', 'Clear responses (start this activity over)', () => {
        if (!confirm('Start this activity over? Current answers are kept in the database but hidden.')) return;
        const rounds = Object.assign({}, st.rounds || {}); rounds[a.id] = roundOf(a) + 1;
        setState({ rounds, locked: false, reveal: false, phase: a.type === 'quiz' ? 'question' : null, nonce: Date.now() });
      }) : null,
      h('span', { class: 'sep' }),
      btn('📱', 'Join QR (q)', qrOverlay),
      S.settings.qa ? h('button', { class: 'icon-btn', title: 'Q&A', onclick: qaPanel }, '🙋', openQ ? h('sup', { style: { color: 'var(--maroon)', fontWeight: 800 } }, (pending ? '⏳' : '') + openQ) : null) : null,
      btn('🎲', 'Random student picker', pickerOverlay),
      btn('⏱', 'Countdown timer', timerOverlay, !!(st.timer && st.timer.end)),
      btn('⛶', 'Full screen (f)', fullscreen),
      btn('🏠', 'Back to all my sessions', goHome),
      btn('✕', 'Exit presenting (back to the editor)', stopPresenting)].filter(Boolean));
  }

  function fullscreen() { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen && document.documentElement.requestFullscreen(); }
  function overlay(...kids) {
    $$('.overlay', stage.root).forEach((x) => x.remove());
    const o = h('div', { class: 'overlay', onclick: (e) => { if (e.target === o) o.remove(); } }, h('div', { class: 'box' }, ...kids));
    stage.root.append(o); return o;
  }
  function qrOverlay() {
    overlay(h('div', { class: 'qrbig', html: UB.qrSvg(UB.joinUrl(S.code), 10) }),
      h('div', { style: { fontSize: '1.3rem' } }, UB.shortJoin()),
      h('div', { style: { fontSize: '3rem', fontWeight: 800, color: 'var(--maroon)' } }, UB.fmtCode(S.code)));
  }
  function pickerOverlay() {
    const pool = () => participants.map((p) => p.nickname).filter((n) => !picked.has(n));
    const name = h('div', { class: 'picker-name' }, '🎲');
    const excl = h('input', { type: 'checkbox', checked: true });
    const spin = () => {
      const list = excl.checked ? pool() : participants.map((p) => p.nickname);
      if (!list.length) { name.textContent = participants.length ? 'Everyone has been picked!' : 'No one has joined yet'; return; }
      name.classList.remove('done');
      let k = 0, delay = 50;
      const stepFn = () => {
        name.textContent = UB.clean(list[Math.floor(Math.random() * list.length)], S.settings.filter);
        k++; delay *= 1.12;
        if (k < 28) setTimeout(stepFn, delay);
        else { const win = list[Math.floor(Math.random() * list.length)]; name.textContent = UB.clean(win, S.settings.filter); name.classList.add('done'); picked.add(win); if (window.confetti) window.confetti({ particleCount: 80, spread: 70 }); }
      };
      stepFn();
    };
    overlay(h('h2', { style: { marginTop: 0 } }, '🎲 Random picker'), name,
      h('div', { class: 'row', style: { justifyContent: 'center', marginTop: '1rem' } },
        h('button', { class: 'btn', onclick: spin }, 'Spin'),
        h('label', { class: 'row muted', style: { fontSize: '.9rem' } }, excl, 'Skip people already picked'),
        h('button', { class: 'btn small ghost', onclick: () => { picked.clear(); toast('Picker reset'); } }, 'Reset')));
    spin();
  }
  function timerOverlay() {
    const o = overlay(h('h2', { style: { marginTop: 0 } }, '⏱ Countdown'),
      h('p', { class: 'muted' }, 'Shows on the screen and on students\' phones — great for seatwork.'),
      h('div', { class: 'row wrap', style: { justifyContent: 'center' } },
        ...[0.5, 1, 2, 3, 5, 10, 15].map((mn) => h('button', { class: 'btn ghost', onclick: () => { setState({ timer: { end: Date.now() + mn * 60000, dur: mn * 60000, id: Date.now() } }); o.remove(); } }, mn < 1 ? '30 s' : mn + ' min'))),
      h('div', { class: 'row', style: { justifyContent: 'center', marginTop: '.8rem' } },
        S.state.timer ? h('button', { class: 'btn small', onclick: () => { setState({ timer: null }); o.remove(); } }, 'Stop timer') : null));
  }

  // ---------- Q&A ----------
  async function loadPrivate() {
    if (!S || !KEY) return;
    try {
      const list = await api.listPrivate(S.code, KEY);
      const sig = (l) => JSON.stringify(l.map((q) => [q.id, q.status, q.reply || '']));
      const changed = sig(list) !== sig(privateQs);
      privateQs = list; if (changed) redraw();
    } catch (e) { /* database not updated yet, or offline */ }
  }
  function replyModal(q, after) {
    const ta = h('textarea', { class: 'input', rows: 5, maxlength: 1000, placeholder: 'Type your reply…' });
    ta.value = q.reply || '';
    const save = async (text) => {
      try { await api.reply(S.code, KEY, q.id, text); q.reply = text.trim() || null; m.close(); toast(text.trim() ? 'Reply sent.' : 'Reply removed.', 'ok'); if (after) after(); redraw(); if ($('#report')) renderReportBody(); }
      catch (e) { toast(UB.errorText(e), 'err'); }
    };
    const m = modal(h('h3', {}, '💬 Reply to ' + (q.private ? 'a private question' : 'a question')),
      h('div', { class: 'reply-q' }, h('p', {}, q.body), h('small', {}, (q.nickname === 'Anonymous' ? '🕶️ Anonymous' : q.nickname) + (q.private ? ' · 🔒 only this student will see your reply' : ' · everyone in the session will see your reply'))),
      ta,
      h('p', { class: 'muted', style: { fontSize: '.8rem', margin: '.3rem 0 0' } }, 'Shows as “' + UB.replyLabel(S.settings) + '”. Change the name in ⚙️ Settings.'),
      h('div', { class: 'row', style: { justifyContent: 'space-between', marginTop: '1rem' } },
        q.reply ? h('button', { class: 'btn ghost small', onclick: () => { if (confirm('Remove your reply?')) save(''); } }, '🗑 Remove reply') : h('span', {}),
        h('div', { class: 'row' }, h('button', { class: 'btn ghost', onclick: () => m.close() }, 'Cancel'),
          h('button', { class: 'btn', onclick: () => { if (!ta.value.trim()) return toast('Type a reply first.'); save(ta.value); } }, q.reply ? 'Save' : 'Send reply'))));
    setTimeout(() => ta.focus(), 50);
  }
  function privateList() {
    const f = S.settings.filter;
    const qs = privateQs.filter((q) => q.status !== 'hidden');
    const wrap = h('div', { class: 'priv-box' }, h('div', { class: 'priv-head' }, '🔒 Private to you (' + qs.length + ')', h('small', {}, 'Other students never see these')));
    if (!qs.length) wrap.append(h('p', { class: 'muted', style: { margin: '.3rem 0 0', fontSize: '.85rem' } }, 'No private questions yet.'));
    const mod = (q, s) => api.moderate(S.code, KEY, q.id, s).then(loadPrivate).catch((e) => toast(UB.errorText(e), 'err'));
    qs.slice().reverse().forEach((q) => wrap.append(h('div', { class: 'qa-item ' + (q.status === 'answered' ? 'answered' : '') },
      h('div', { class: 'qa-body' }, h('p', {}, UB.clean(q.body, f)), h('small', {}, (q.nickname === 'Anonymous' ? '🕶️ Anonymous' : UB.clean(q.nickname, f)) + ' · ' + new Date(q.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + (q.status === 'answered' ? ' · ✔ done' : ''))),
      h('div', { class: 'qa-tools' },
        h('button', { class: 'icon-btn', title: q.reply ? 'Edit reply' : 'Reply', onclick: () => replyModal(Object.assign({ private: true }, q), loadPrivate) }, '💬'),
        h('button', { class: 'icon-btn', title: q.status === 'answered' ? 'Mark not done' : 'Mark done', onclick: () => mod(q, q.status === 'answered' ? 'visible' : 'answered') }, '✔'),
        h('button', { class: 'icon-btn', title: 'Delete', onclick: () => { if (confirm('Delete this private question?')) mod(q, 'delete'); } }, '🗑')), UB.replyBox(q, S.settings))));
    return wrap;
  }
  function sortedQs(includeHidden) {
    const rank = { pinned: 0, pending: 1, visible: 2, answered: 3, hidden: 4 };
    return questions.filter((q) => includeHidden || q.status !== 'hidden')
      .sort((x, y) => rank[x.status] - rank[y.status] || y.upvotes - x.upvotes || Date.parse(x.created_at) - Date.parse(y.created_at));
  }
  function qaList(big) {
    const f = S.settings.filter;
    const list = h('div', { class: 'qa-list' + (big ? ' qa-big' : '') });
    const qs = sortedQs(false).filter((q) => !big || q.status !== 'pending');
    if (!qs.length) list.append(h('div', { class: 'muted center big' }, 'No questions yet. Students can ask from their phones 🙋'));
    const mod = (q, s) => api.moderate(S.code, KEY, q.id, s).catch((e) => toast(UB.errorText(e), 'err'));
    qs.forEach((q) => list.append(h('div', { class: 'qa-item ' + q.status },
      h('div', { class: 'qa-votes' }, '▲', h('span', {}, String(q.upvotes))),
      h('div', { class: 'qa-body' }, h('p', {}, UB.clean(q.body, f)), h('small', {}, (S.settings.anonymous || q.nickname === 'Anonymous' ? '🕶️ Anonymous' : UB.clean(q.nickname, f)) + (q.status === 'answered' ? ' · ✔ answered' : '') + (q.status === 'pending' ? ' · waiting for approval' : ''))),
      h('div', { class: 'qa-tools' },
        h('button', { class: 'icon-btn', title: q.reply ? 'Edit reply' : 'Reply', onclick: () => replyModal(q) }, '💬'),
        q.status === 'pending' ? h('button', { class: 'icon-btn', title: 'Approve', onclick: () => mod(q, 'visible') }, '✅') : null,
        q.status !== 'pending' ? h('button', { class: 'icon-btn', title: q.status === 'pinned' ? 'Unpin' : 'Pin to top', onclick: () => mod(q, q.status === 'pinned' ? 'visible' : 'pinned') }, '📌') : null,
        q.status !== 'pending' ? h('button', { class: 'icon-btn', title: q.status === 'answered' ? 'Mark unanswered' : 'Mark answered', onclick: () => mod(q, q.status === 'answered' ? 'visible' : 'answered') }, '✔') : null,
        h('button', { class: 'icon-btn', title: 'Hide', onclick: () => mod(q, 'hidden') }, '🙈'),
        h('button', { class: 'icon-btn', title: 'Delete', onclick: () => { if (confirm('Delete this question?')) mod(q, 'delete'); } }, '🗑')), UB.replyBox(q, S.settings))));
    return list;
  }
  function qaPanel() {
    const ex = $('.side-panel', stage.root); if (ex) { ex.remove(); return; }
    const p = h('div', { class: 'side-panel' });
    const draw = () => {
      p.innerHTML = '';
      p.append(h('div', { class: 'row', style: { marginBottom: '.6rem' } }, h('h3', { class: 'grow', style: { margin: 0 } }, '🙋 Questions'),
        h('button', { class: 'icon-btn', onclick: () => p.remove() }, '✕')), privateList(), qaList(false));
    };
    draw();
    p.redraw = draw;
    stage.root.append(p);
  }
  // keep the side panel fresh
  const origRender = renderStage;
  renderStage = function () { origRender(); const p = stage && $('.side-panel', stage.root); if (p && p.redraw) p.redraw(); };

  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  route();
})();
