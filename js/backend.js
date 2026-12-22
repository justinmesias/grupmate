/* GrupMate — data layer.
 * Two interchangeable backends with the same API:
 *  - "live": Supabase (tables + realtime), used when js/config.js has your keys
 *  - "demo": this browser only (localStorage + BroadcastChannel), for trying GrupMate
 *            in several tabs of one browser without any setup.
 * © 2026 John Justin C. Mesias. All rights reserved.
 */
(function () {
  const cfg = window.GRUPMATE_CONFIG || {};
  const forceDemo = new URLSearchParams(location.search).has('demo');
  const isLive = !forceDemo && !!(cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase);

  const err = (m) => { const e = new Error(m); e.code = m; throw e; };

  // ====================== LIVE (Supabase) ======================
  function liveBackend() {
    const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      realtime: { params: { eventsPerSecond: 20 } }
    });
    const rpc = async (fn, args) => {
      const { data, error } = await sb.rpc(fn, args);
      if (error) err((error.message || 'error').replace(/^.*?(not_host|no_session|not_active|locked|too_long|qa_off|slow_down|bad_code|code_taken|bad_owner|closed|not_yours|not_allowed|too_short).*$/s, '$1'));
      return data;
    };
    const sel = async (table, code, order = 'created_at') => {
      // Supabase returns at most 1,000 rows per request, so read in pages until everything is loaded.
      const PAGE = 1000; let all = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await sb.from(table).select('*').eq('code', code)
          .order(order, { ascending: true }).order('id', { ascending: true }).range(from, from + PAGE - 1);
        if (error) err(error.message);
        all = all.concat(data || []);
        if (!data || data.length < PAGE) break;
      }
      return all;
    };
    return {
      mode: 'live',
      async createSession(title, deck, settings) {
        return rpc('create_session', { p_title: title, p_deck: deck, p_settings: settings });
      },
      async getSession(code) {
        const { data, error } = await sb.from('sessions').select('*').eq('code', code).maybeSingle();
        if (error) err(error.message);
        return data;
      },
      hostUpdate: (code, key, patch) => rpc('host_update', {
        p_code: code, p_key: key, p_title: patch.title ?? null, p_deck: patch.deck ?? null,
        p_state: patch.state ?? null, p_settings: patch.settings ?? null
      }),
      moderate: (code, key, id, status) => rpc('host_moderate', { p_code: code, p_key: key, p_question: id, p_status: status }),
      reply: (code, key, id, text) => rpc('host_reply', { p_code: code, p_key: key, p_question: id, p_reply: text }),
      myPrivate: async (code, pid, bodies) => (await rpc('my_private_questions', { p_code: code, p_pid: pid, p_bodies: bodies })) || [],
      deleteSession: (code, key) => rpc('host_delete_session', { p_code: code, p_key: key }),
      changeCode: (code, key, next) => rpc('change_code', { p_code: code, p_key: key, p_new: next }),
      claim: (code, key, owner) => rpc('claim_session', { p_code: code, p_key: key, p_owner: owner }),
      listMine: async (owner) => (await rpc('list_my_sessions', { p_owner: owner })) || [],
      join: async (code, pid, nickname) => {
        try { return await rpc('join_session', { p_code: code, p_pid: pid, p_nickname: nickname, p_token: UB.token() }); }
        catch (e) { if (/join_session|function|schema cache/i.test(e.message || '')) return rpc('join_session', { p_code: code, p_pid: pid, p_nickname: nickname }); throw e; }
      },
      removeResponse: (code, pid, aid) => rpc('remove_response', { p_code: code, p_pid: pid, p_token: UB.token(), p_activity: aid }),
      editQuestion: (code, pid, id, body) => rpc('edit_question', { p_code: code, p_pid: pid, p_token: UB.token(), p_id: id, p_body: body }),
      deleteMyQuestion: (code, pid, id) => rpc('delete_my_question', { p_code: code, p_pid: pid, p_token: UB.token(), p_id: id }),
      submit: (code, aid, pid, nickname, value, elapsed) => rpc('submit_response', {
        p_code: code, p_activity: aid, p_pid: pid, p_nickname: nickname, p_value: value, p_elapsed: elapsed ?? null
      }),
      ask: (code, pid, nickname, body, priv) => rpc('ask_question', priv ? { p_code: code, p_pid: pid, p_nickname: nickname, p_body: body, p_private: true } : { p_code: code, p_pid: pid, p_nickname: nickname, p_body: body }),
      listPrivate: async (code, key) => (await rpc('list_private_questions', { p_code: code, p_key: key })) || [],
      upvote: (qid, pid) => rpc('toggle_upvote', { p_question: qid, p_pid: pid }),
      listParticipants: (code) => sel('participants', code, 'joined_at'),
      listResponses: (code) => sel('responses', code),
      listQuestions: (code) => sel('questions', code),
      subscribe(code, h) {
        const f = `code=eq.${code}`;
        const ch = sb.channel('grupmate-' + code, { config: { broadcast: { self: true } } })
          .on('postgres_changes', { event: '*', schema: 'public', table: 'sessions', filter: f }, (p) => p.new && p.new.code && h.session && h.session(p.new))
          .on('postgres_changes', { event: '*', schema: 'public', table: 'participants', filter: f }, (p) => p.new && p.new.id && h.participant && h.participant(p.new))
          .on('postgres_changes', { event: '*', schema: 'public', table: 'responses', filter: f }, (p) => p.new && p.new.id && h.response && h.response(p.new))
          .on('postgres_changes', { event: '*', schema: 'public', table: 'questions', filter: f }, (p) => {
            if (p.eventType === 'DELETE') h.questionDeleted && h.questionDeleted(p.old.id);
            else h.question && h.question(p.new);
          })
          // deletes can't be filtered by session in Supabase, so listen to all and ignore unknown ids
          .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'responses' }, (p) => p.old && p.old.id && h.responseDeleted && h.responseDeleted(p.old.id))
          .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'questions' }, (p) => p.old && p.old.id && h.questionDeleted && h.questionDeleted(p.old.id))
          .on('broadcast', { event: 'reaction' }, (p) => h.reaction && h.reaction(p.payload))
          .subscribe((status) => h.status && h.status(status));
        this._ch = ch;
        return () => sb.removeChannel(ch);
      },
      react(code, emoji) {
        if (this._ch) this._ch.send({ type: 'broadcast', event: 'reaction', payload: { emoji, t: Date.now() } });
      }
    };
  }

  // ====================== DEMO (this browser only) ======================
  function demoBackend() {
    const KEY = 'grupmate_demo_db';
    const bc = 'BroadcastChannel' in window ? new BroadcastChannel('grupmate_demo') : null;
    const listeners = new Set();
    const load = () => {
      try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch (e) { return null; }
    };
    const db = () => load() || { sessions: {}, secrets: {}, participants: [], responses: [], questions: [], votes: [], seq: 1 };
    const save = (d) => localStorage.setItem(KEY, JSON.stringify(d));
    const emit = (msg) => { if (bc) bc.postMessage(msg); listeners.forEach((fn) => fn(msg)); };
    if (bc) bc.onmessage = (e) => listeners.forEach((fn) => fn(e.data));
    const now = () => new Date().toISOString();
    const delay = (v) => new Promise((r) => setTimeout(() => r(v), 15));
    const checkHost = (d, code, key) => { if (d.secrets[code] !== key) err('not_host'); };

    return {
      mode: 'demo',
      async createSession(title, deck, settings) {
        const d = db();
        let code;
        do { code = String(Math.floor(Math.random() * 1e6)).padStart(6, '0'); } while (d.sessions[code]);
        const key = Array.from(crypto.getRandomValues(new Uint8Array(18))).map((b) => b.toString(16).padStart(2, '0')).join('');
        d.sessions[code] = { code, title: title || 'GrupMate session', deck: deck || [], settings: settings || {}, state: { lobby: true }, created_at: now(), updated_at: now() };
        d.secrets[code] = key;
        save(d);
        return delay({ code, host_key: key });
      },
      async getSession(code) { return delay(db().sessions[code] || null); },
      async hostUpdate(code, key, patch) {
        const d = db(); checkHost(d, code, key);
        const s = d.sessions[code];
        ['title', 'deck', 'state', 'settings'].forEach((k) => { if (patch[k] != null) s[k] = patch[k]; });
        s.updated_at = now(); save(d);
        emit({ t: 'session', code, row: s });
        return delay();
      },
      async moderate(code, key, id, status) {
        const d = db(); checkHost(d, code, key);
        const q = d.questions.find((x) => x.id === id && x.code === code);
        if (!q) return;
        if (status === 'delete') { d.questions = d.questions.filter((x) => x !== q); save(d); emit({ t: 'questionDeleted', code, id }); }
        else { q.status = status; save(d); emit({ t: 'question', code, row: q }); }
        return delay();
      },
      async reply(code, key, id, text) {
        const d = db(); checkHost(d, code, key);
        const q = d.questions.find((x) => x.id === id && x.code === code);
        if (!q) return;
        const v = (text || '').trim().slice(0, 1000);
        q.reply = v || null; q.reply_at = v ? now() : null; save(d);
        if (!q.private) emit({ t: 'question', code, row: q });
        return delay();
      },
      async myPrivate(code, pid, bodies) {
        const set = new Set(bodies.slice(0, 30));
        return delay(db().questions.filter((q) => q.code === code && q.participant_id === pid && q.private && set.has(q.body))
          .map(({ id, body, status, reply, reply_at, created_at }) => ({ id, body, status, reply, reply_at, created_at })));
      },
      async changeCode(code, key, next) {
        const d = db(); checkHost(d, code, key);
        next = String(next || '').toUpperCase().trim();
        if (!/^[A-Z0-9]{4,12}$/.test(next)) err('bad_code');
        if (next === code) return delay(next);
        if (d.sessions[next]) err('code_taken');
        d.sessions[next] = Object.assign(d.sessions[code], { code: next }); delete d.sessions[code];
        d.secrets[next] = d.secrets[code]; delete d.secrets[code];
        if (d.owners && d.owners[code]) { d.owners[next] = d.owners[code]; delete d.owners[code]; }
        ['participants', 'responses', 'questions'].forEach((t) => d[t].forEach((r) => { if (r.code === code) r.code = next; }));
        save(d); return delay(next);
      },
      async claim(code, key, owner) {
        const d = db(); checkHost(d, code, key);
        d.owners = d.owners || {}; d.owners[code] = owner; save(d); return delay();
      },
      async listMine(owner) {
        const d = db(); const o = d.owners || {};
        return delay(Object.keys(o).filter((c) => o[c] === owner && d.sessions[c])
          .map((c) => ({ code: c, host_key: d.secrets[c], title: d.sessions[c].title, updated_at: d.sessions[c].updated_at, created_at: d.sessions[c].created_at })));
      },
      async deleteSession(code, key) {
        const d = db(); checkHost(d, code, key);
        delete d.sessions[code]; delete d.secrets[code];
        ['participants', 'responses', 'questions'].forEach((t) => { d[t] = d[t].filter((r) => r.code !== code); });
        save(d); return delay();
      },
      async join(code, pid, nickname) {
        const d = db(); if (!d.sessions[code]) err('no_session');
        let p = d.participants.find((x) => x.code === code && x.id === pid);
        if (p) p.nickname = nickname.slice(0, 24);
        else { p = { code, id: pid, nickname: nickname.slice(0, 24), joined_at: now() }; d.participants.push(p); }
        save(d); emit({ t: 'participant', code, row: p });
        return delay();
      },
      async submit(code, aid, pid, nickname, value, elapsed) {
        const d = db(); const s = d.sessions[code];
        if (!s) err('no_session');
        const act = s.deck.find((a) => a.id === aid) || {}; const type = act.type;
        if (s.settings.selfPaced) { if (s.state.closed) err('closed'); if (!type) err('not_active'); }
        else { if ((s.state.activity || '') !== aid) err('not_active'); if (s.state.locked) err('locked'); }
        const round = (s.state.rounds || {})[aid] || 0;
        let r = d.responses.find((x) => x.code === code && x.activity_id === aid && x.round === round && x.participant_id === pid);
        if (!r && type === 'quiz') { value = Object.assign({}, value); delete value.retried; delete value.first; }
        if (r && type === 'quiz') {
          const wrong = !(act.correct || []).includes(r.value.choice);
          if (!(s.settings.selfPaced && act.retry && !r.value.retried && wrong)) return delay();
          r.value = { choice: value.choice, retried: true, first: r.value.choice }; r.elapsed_ms = elapsed ?? null;
          save(d); emit({ t: 'response', code, row: r }); return delay();
        }
        if (r) { r.value = value; r.created_at = now(); }
        else { r = { id: d.seq++, code, activity_id: aid, round, participant_id: pid, nickname: (nickname || '').slice(0, 24), value, elapsed_ms: elapsed ?? null, created_at: now() }; d.responses.push(r); }
        save(d); emit({ t: 'response', code, row: r });
        return delay();
      },
      async removeResponse(code, pid, aid) {
        const d = db(); const s = d.sessions[code]; if (!s) err('no_session');
        if (s.settings.allowRemove === false) err('not_allowed');
        const a = (s.deck || []).find((x) => x.id === aid);
        if (!a || a.type === 'quiz') err('not_allowed');
        if (s.settings.selfPaced) { if (s.state.closed) err('closed'); } else { if (s.state.activity !== aid) err('not_active'); if (s.state.locked) err('locked'); }
        const round = (s.state.rounds || {})[aid] || 0;
        const gone = d.responses.filter((r) => r.code === code && r.activity_id === aid && r.round === round && r.participant_id === pid);
        d.responses = d.responses.filter((r) => !gone.includes(r)); save(d);
        gone.forEach((r) => emit({ t: 'responseDeleted', code, id: r.id }));
        return delay();
      },
      async editQuestion(code, pid, id, body) {
        const d = db(); const q = d.questions.find((x) => x.id === id && x.code === code);
        if (!q || q.participant_id !== pid) err('not_yours');
        if (q.reply || !['visible', 'pending'].includes(q.status)) err('not_allowed');
        if ((body || '').trim().length < 3) err('too_short');
        q.body = body.trim().slice(0, 280); save(d); if (!q.private) emit({ t: 'question', code, row: q });
        return delay();
      },
      async deleteMyQuestion(code, pid, id) {
        const d = db(); const q = d.questions.find((x) => x.id === id && x.code === code);
        if (!q || q.participant_id !== pid) err('not_yours');
        if (q.reply) err('not_allowed');
        d.questions = d.questions.filter((x) => x !== q); save(d); emit({ t: 'questionDeleted', code, id });
        return delay();
      },
      async listPrivate(code, key) { const d = db(); checkHost(d, code, key); return delay(d.questions.filter((q) => q.code === code && q.private)); },
      async ask(code, pid, nickname, body, priv) {
        const d = db(); const s = d.sessions[code];
        if (!s) err('no_session');
        if (s.settings.qa === false) err('qa_off');
        const recent = d.questions.filter((q) => q.code === code && q.participant_id === pid && Date.now() - Date.parse(q.created_at) < 60000);
        if (recent.length >= 3) err('slow_down');
        const q = { id: d.seq++, code, participant_id: pid, nickname: (nickname || '').slice(0, 24), body: body.trim().slice(0, 280), status: s.settings.qaModeration && !priv ? 'pending' : 'visible', private: !!priv, upvotes: 0, created_at: now() };
        d.questions.push(q); save(d); if (!priv) emit({ t: 'question', code, row: q });
        return delay();
      },
      async upvote(qid, pid) {
        const d = db(); const q = d.questions.find((x) => x.id === qid);
        if (!q) return 0;
        const i = d.votes.findIndex((v) => v.q === qid && v.p === pid);
        if (i >= 0) d.votes.splice(i, 1); else d.votes.push({ q: qid, p: pid });
        q.upvotes = d.votes.filter((v) => v.q === qid).length;
        save(d); emit({ t: 'question', code: q.code, row: q });
        return delay(q.upvotes);
      },
      async listParticipants(code) { return delay(db().participants.filter((r) => r.code === code)); },
      async listResponses(code) { return delay(db().responses.filter((r) => r.code === code)); },
      async listQuestions(code) { return delay(db().questions.filter((r) => r.code === code && !r.private)); },
      subscribe(code, h) {
        const fn = (m) => {
          if (m.code !== code) return;
          if (m.t === 'session') h.session && h.session(m.row);
          else if (m.t === 'participant') h.participant && h.participant(m.row);
          else if (m.t === 'response') h.response && h.response(m.row);
          else if (m.t === 'responseDeleted') h.responseDeleted && h.responseDeleted(m.id);
          else if (m.t === 'question') h.question && h.question(m.row);
          else if (m.t === 'questionDeleted') h.questionDeleted && h.questionDeleted(m.id);
          else if (m.t === 'reaction') h.reaction && h.reaction(m.payload);
        };
        listeners.add(fn);
        setTimeout(() => h.status && h.status('SUBSCRIBED'), 0);
        return () => listeners.delete(fn);
      },
      react(code, emoji) { emit({ t: 'reaction', code, payload: { emoji, t: Date.now() } }); }
    };
  }

  window.UB = window.UB || {};
  window.UB.api = isLive ? liveBackend() : demoBackend();
})();
