// Player screen (phones): join with a name, answer A/B/C/D, find out if you're still in.
(function () {
  'use strict';
  const app = document.getElementById('app');
  let store, me, code = null, name = '', G = null, unsub = null;
  let answers = {};   // qIndex -> letter this player chose
  const seenAt = {};  // qIndex -> when this phone first saw the question (drives the countdown)
  let timeUpShown = -1;

  const sessKey = () => 'lots-player:' + me;
  function save() { try { localStorage.setItem(sessKey(), JSON.stringify({ code, name, answers })); } catch (e) { /* ignore */ } }
  function load() { try { return JSON.parse(localStorage.getItem(sessKey())); } catch (e) { return null; } }
  const center = inner => `<div class="wrap"><div class="p-center">${inner}</div></div>`;
  const logo = '<div class="logo"><i aria-hidden="true">🎄</i>LAST <span>ELF</span> STANDING</div>';

  async function boot() {
    app.innerHTML = '<div class="center-screen"><div class="spinner"></div><p class="muted">Connecting…</p></div>';
    try { store = await Store.init(); }
    catch (e) { app.innerHTML = center(`<h2>Couldn't connect</h2><p class="muted">${esc(friendlyError(e))}</p>`); return; }
    me = store.uid;
    // countdown sounds are off on phones unless the player turns them on (100 phones beeping in one room is a lot)
    try { Sfx.setEnabled(localStorage.getItem('lots-sfx-player') === 'on'); } catch (e) { Sfx.setEnabled(false); }
    app.addEventListener('click', onClick);
    // remember whether the player folded the list away (details' toggle doesn't bubble, so listen while capturing)
    app.addEventListener('toggle', e => { if (e.target.classList && e.target.classList.contains('roster')) rosterOpen = e.target.open; }, true);
    app.addEventListener('submit', onSubmit);
    setInterval(tick, 100);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && code) wakeLock(); });

    const urlRoom = (new URLSearchParams(location.search).get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    const s = load();
    if (s && s.code && (!urlRoom || urlRoom === s.code)) {
      try {
        const [p, g] = await Promise.all([store.getPlayer(s.code, me), store.getGame(s.code)]);
        if (p && g) { code = s.code; name = p.name; answers = s.answers || {}; enter(); return; }
      } catch (e) { /* fall through to join screen */ }
    }
    renderJoin(urlRoom);
  }

  // ---------- joining ----------
  function renderJoin(room, err) {
    document.body.dataset.mood = '';
    let lastName = '';
    try { lastName = localStorage.getItem('lots-lastname') || ''; } catch (e) { /* ignore */ }
    app.innerHTML = center(`
      ${logo}
      <p class="muted">Get it right and you stay in. Get it wrong and you're out.</p>
      <form id="join" class="card join-form" autocomplete="off">
        <div class="field"><label for="code">Room code</label>
          <input type="text" id="code" maxlength="4" autocapitalize="characters" inputmode="text" value="${esc(room || '')}" placeholder="ABCD" required></div>
        <div class="field"><label for="name">Your name</label>
          <input type="text" id="name" maxlength="20" autocapitalize="words" value="${esc(lastName)}" placeholder="Name on the big screen" required></div>
        <p class="err" id="jerr">${err ? esc(err) : ''}</p>
        <button class="btn btn-primary btn-xl btn-block" id="joinbtn">Join game</button>
      </form>
      ${store.mode === 'demo' ? '<p class="foot-note">Demo mode: this only connects to a host in this same browser.</p>' : ''}`);
    const f = room ? $('#name') : $('#code');
    if (f) f.focus();
  }

  async function onSubmit(e) {
    if (e.target.id !== 'join') return;
    e.preventDefault();
    const c = $('#code').value.toUpperCase().replace(/[^A-Z]/g, '');
    const n = $('#name').value.trim().replace(/\s+/g, ' ').slice(0, 20);
    const errEl = $('#jerr'), btn = $('#joinbtn');
    if (c.length !== 4) { errEl.textContent = 'The room code is 4 letters.'; return; }
    if (!n) { errEl.textContent = 'Pop your name in.'; return; }
    btn.disabled = true; btn.textContent = 'Joining…'; errEl.textContent = '';
    try {
      const g = await store.getGame(c);
      if (!g) throw new Error(`There's no game with the code ${c}. Check the big screen.`);
      if (g.kicked && g.kicked[me]) throw new Error('The host has removed you from this game.');
      const existing = await store.getPlayer(c, me);
      if (existing) { name = existing.name; }
      else {
        if (g.phase !== 'lobby') throw new Error('That game has already started. Catch the next one!');
        await store.setPlayer(c, me, { name: n, joinedAt: Date.now(), q: -1, answer: null, at: 0 });
        name = n;
      }
      try { localStorage.setItem('lots-lastname', n); } catch (err) { /* ignore */ }
      code = c; answers = {};
      enter();
    } catch (err) {
      let msg = friendlyError(err);
      // Firebase said no: usually the host pressed Start just as this player tapped Join.
      // Re-check the room and explain in player terms rather than showing a setup message.
      if (/permission/i.test(String((err && (err.code || err.message)) || ''))) {
        msg = "Couldn't join just then. Please try again.";
        try {
          const g2 = await store.getGame(c);
          if (!g2) msg = `There's no game with the code ${c}. Check the big screen.`;
          else if (g2.kicked && g2.kicked[me]) msg = 'The host has removed you from this game.';
          else if (g2.phase !== 'lobby') msg = 'That game has already started. Catch the next one!';
        } catch (e2) { /* keep the generic message */ }
      }
      errEl.textContent = msg;
      btn.disabled = false; btn.textContent = 'Join game';
    }
  }

  function enter() {
    save();
    if (unsub) unsub();
    app.innerHTML = '<div class="center-screen"><div class="spinner"></div></div>';
    unsub = store.watchGame(code, g => {
      G = g;
      if (G && G.appVersion && APP_VERSION && G.appVersion > APP_VERSION && refreshToLatest(G.appVersion)) return; // only when the host is newer
      if (G && G.phase === 'question' && seenAt[G.qIndex] == null) seenAt[G.qIndex] = Date.now();
      render();
    }, e => toast(friendlyError(e), 'bad'));
    wakeLock();
  }

  function refreshToLatest(version) {
    const key = 'lots-refreshed:' + version;
    try {
      if (sessionStorage.getItem(key)) return false; // already tried once; carry on as we are
      sessionStorage.setItem(key, '1');
    } catch (e) { return false; }
    app.innerHTML = '<div class="center-screen"><div class="spinner"></div><p class="muted">Getting the latest version…</p></div>';
    const u = new URL(location.href);
    u.searchParams.set('room', code);
    u.searchParams.set('r', Date.now());
    location.replace(u.href);
    return true;
  }

  function leave() {
    if (unsub) { unsub(); unsub = null; }
    code = null; G = null; answers = {};
    save();
    history.replaceState(null, '', location.pathname);
    renderJoin('');
  }

  async function wakeLock() {
    try { if ('wakeLock' in navigator) await navigator.wakeLock.request('screen'); } catch (e) { /* not supported */ }
  }

  // ---------- answering ----------
  function remaining() {
    if (!G || G.phase !== 'question') return 0;
    return G.duration * 1000 - (Date.now() - (seenAt[G.qIndex] || Date.now()));
  }

  async function answer(L) {
    if (!G || G.phase !== 'question') return;
    const i = G.qIndex;
    if (remaining() <= 0) return; // players who are out can still answer, as ghosts, for points
    // players can change their mind until the clock runs out; the last answer counts
    const prev = answers[i];
    if (prev === L) return;
    answers[i] = L;
    save();
    render();
    try {
      await store.updatePlayer(code, me, { q: i, answer: L, at: Date.now() });
    } catch (e) {
      if (prev) answers[i] = prev; else delete answers[i];
      save();
      toast((G.out || {})[me] != null && !prev ? 'Ghost answers are not switched on for this game.'
        : prev ? `Too late to change. Your answer stays as ${prev}.` : 'Too late, answers were already locked.', 'bad');
      render();
    }
  }

  function onClick(e) {
    Sfx.unlock();
    const opt = e.target.closest('[data-a]');
    if (opt && !opt.disabled) { answer(opt.dataset.a); return; }
    const act = e.target.closest('[data-act]');
    if (act && act.dataset.act === 'leave') leave();
    if (act && act.dataset.act === 'sfx') toggleSound();
  }

  function toggleSound() {
    Sfx.setEnabled(!Sfx.enabled);
    try { localStorage.setItem('lots-sfx-player', Sfx.enabled ? 'on' : 'off'); } catch (err) { /* ignore */ }
    if (Sfx.enabled) { Sfx.unlock(); Sfx.ding(); } // still inside the tap, so phones allow the sound
    document.querySelectorAll('.sound-btn').forEach(b => {
      b.textContent = Sfx.enabled ? '🔊' : '🔇';
      b.setAttribute('aria-label', Sfx.enabled ? 'Sound on' : 'Sound off');
    });
    const big = document.getElementById('soundhint');
    if (big) big.textContent = Sfx.enabled ? '🔊 Sound on (tap to mute)' : '🔇 Tap to turn sound on';
  }

  const playerSounds = countdownSounds();

  // Countdown urgency: calm → gentle pulse → red flashing → frantic.
  const timerLevel = s => countdownLevel(s, G.duration);

  function timerHtml(rem) {
    const s = Math.max(0, Math.ceil(rem / 1000));
    const p = Math.max(0, Math.min(1, rem / (G.duration * 1000)));
    const lvl = timerLevel(s);
    return `<div class="p-timer ${lvl}" id="ptimer" data-lvl="${lvl}" style="--p:${p.toFixed(3)}" role="timer" aria-label="${s} seconds left"><span>${s}</span></div>`;
  }

  function tick() {
    if (!G || G.phase !== 'question') { document.body.classList.remove('hurry'); return; }
    const el = document.getElementById('ptimer');
    const rem = remaining();
    const s = Math.max(0, Math.ceil(rem / 1000));
    const lvl = timerLevel(s);
    playerSounds(G.qIndex, s, lvl, G.duration);
    if (el) {
      el.firstElementChild.textContent = s;
      el.style.setProperty('--p', Math.max(0, Math.min(1, rem / (G.duration * 1000))).toFixed(3));
      if (el.dataset.lvl !== lvl) {
        // only touch the class when the level changes, so the pulse animation doesn't restart every tick
        el.className = 'p-timer ' + lvl;
        el.dataset.lvl = lvl;
        el.setAttribute('aria-label', s + ' seconds left');
      }
      document.body.classList.toggle('hurry', lvl === 'crit');
    }
    if (rem <= 0 && timeUpShown !== G.qIndex) { timeUpShown = G.qIndex; render(); }
  }

  // ---------- rendering ----------
  function topBar() {
    const out = G && G.out && G.out[me] != null;
    let status = '';
    if (G && G.phase === 'over' && (G.winnerIds || []).includes(me)) status = '<span class="pill strong">👑 Winner</span>';
    else if (G && G.phase !== 'lobby') status = out ? '<span class="pill out" title="Out, but still answering for points">👻 Ghost</span>' : '<span class="pill live">Still in</span>';
    // once the game is going, show the player's speed points where the room code was
    const pts = G && G.phase !== 'lobby' ? `<span class="pill" title="Your speed points">⭐ ${fmtPts((G.scores || {})[me])}</span>` : `<span class="pill">${esc(code)}</span>`;
    return `<div class="p-bar"><div class="p-name">${esc(name)}</div><div class="row0">${status}<button class="pill sound-btn" data-act="sfx" aria-label="${Sfx.enabled ? 'Sound on' : 'Sound off'}">${Sfx.enabled ? '🔊' : '🔇'}</button>${pts}</div></div>`;
  }

  // Santa's Nice List (everyone still in), the Naughty List (who went out this round, shown at the
  // reveal) and the top Ghosts of Christmas Past (out, but still answering for points).
  let rosterOpen = true;
  function rosterHtml() {
    const names = G.names || {}, out = G.out || {}, kicked = G.kicked || {};
    const ids = Object.keys(names).filter(id => !kicked[id]);
    if (!ids.length) return '';
    const alive = ids.filter(id => out[id] == null);
    const gone = G.phase === 'reveal' ? ids.filter(id => out[id] === G.qIndex) : [];
    const chip = (id, cls) => `<span class="rchip${id === me ? ' me' : ''}${cls}">${esc(names[id])}</span>`;
    let h = '';
    if (gone.length) h += `<div class="roster naughty"><div class="r-head">😈 Santa's Naughty List · <b>${gone.length}</b> went out</div>
      <div class="rchips">${gone.map(id => chip(id, ' gone')).join('')}</div></div>`;
    h += `<details class="roster nice" ${rosterOpen ? 'open' : ''}><summary>😇 Santa's Nice List · <b>${alive.length}</b> still in</summary>
      ${boardRows(niceBoard(G), 10, me)}</details>`;
    const ghosts = ghostBoard(G);
    if (ghosts.length) h += `<div class="roster ghosts"><div class="r-head">👻 Ghosts of Christmas Past · ${ghosts.length}</div>${boardRows(ghosts, 10, me)}</div>`;
    return h;
  }

  // This player's own game, for the end screen.
  function myStatsHtml() {
    const v = k => (G[k] || {})[me];
    const out = G.out || {};
    const fp = finishingPlace(G, me);
    const total = G.playerCount || Object.keys(G.names || {}).length;
    const won = (G.winnerIds || []).includes(me);
    const sec = ms => (ms / 1000).toFixed(1) + 's';
    const rows = [
      ['🏁', 'Finished', fp ? `${fp.tied ? 'Joint ' : ''}${ordinal(fp.place)} of ${total}` : '–'],
      ['🚪', 'Went out on', out[me] != null ? `Question ${out[me] + 1}${won ? ' (still the winner)' : ''}` : 'Never! 🎉'],
      ['⭐', 'Speed points', fmtPts(v('scores'))],
    ];
    if (v('ghostPts')) rows.push(['👻', 'Of which ghost points', fmtPts(v('ghostPts'))]);
    rows.push(['✅', 'Right answers', String(v('rightN') || 0)]);
    if (v('bestMs') != null) rows.push(['⚡', 'Fastest right answer', sec(v('bestMs'))]);
    if (v('timeN')) rows.push(['⏱', 'Average answer time', sec(G.timeSum[me] / G.timeN[me])]);
    rows.push(['🔄', 'Answer changes', String(v('changes') || 0)]);
    const gb = ghostBoard(G), gk = gb.findIndex(g => g.id === me);
    if (gk >= 0) rows.push(['👻', 'Ghosts of Christmas Past', `${ordinal(gk + 1)} of ${gb.length}`]);
    // awards won during the game
    const won2 = {};
    (G.history || []).forEach(h => h.awards.forEach(a => { if (a.id === me || (a.ids || []).includes(me)) won2[a.k] = (won2[a.k] || 0) + 1; }));
    const aw = Object.entries(won2).map(([k, n]) => `<span class="mychip">${AWARDS[k].icon} ${esc(AWARDS[k].title)}${n > 1 ? ' ×' + n : ''}</span>`).join('');
    return `<div class="mystats"><div class="r-head">📊 Your game</div>
      <ul>${rows.map(([i, l, val]) => `<li><span>${i}</span><span class="ml">${l}</span><b>${val}</b></li>`).join('')}</ul>
      <div class="ml" style="margin:10px 0 6px">🏆 Awards you won</div>
      <div class="mychips">${aw || '<span class="muted">None this time. There\'s always next year!</span>'}</div></div>`;
  }

  function optionsHtml(cls, interactive, mine, correct) {
    const q = G.question;
    return `<div class="p-opts ${cls}">${LETTERS.map((L, k) => `
      <button class="p-opt opt-${L}${mine === L ? ' chosen' : ''}${correct === L ? ' correct' : ''}" data-a="${L}" ${interactive ? '' : 'disabled'}>
        <span class="letter">${L}</span><span>${esc(q.options[k])}</span></button>`).join('')}</div>`;
  }

  function render() {
    document.body.dataset.mood = '';
    document.body.classList.remove('hurry');
    if (!code) return;
    if (!G) {
      app.innerHTML = center(`${logo}<h2>That game has finished</h2><p class="muted">The room no longer exists.</p>
        <button class="btn btn-primary" data-act="leave">Join another game</button>`);
      return;
    }
    if (G.kicked && G.kicked[me]) {
      app.innerHTML = center(`<h2>You've been removed from this game</h2><button class="btn btn-ghost" data-act="leave">OK</button>`);
      return;
    }
    const out = G.out || {};
    const isOut = out[me] != null;
    const i = G.qIndex;
    const mine = answers[i];
    let body = '';

    if (G.phase === 'lobby') {
      body = `<div class="p-center">
        <div class="big-emoji">🎅</div>
        <div class="verdict">You're in!</div>
        <p class="muted">Look for <b>${esc(name)}</b> on the big screen.</p>
        <div class="banner" style="width:100%">Waiting for the host to <span class="nw">start<span class="dots"></span></span>
          <button class="btn btn-ghost btn-sm sound-big" data-act="sfx" id="soundhint">${Sfx.enabled ? '🔊 Sound on (tap to mute)' : '🔇 Tap to turn sound on'}</button>
          ${G.playerCount ? `<div class="muted" style="font-weight:600;margin-top:4px">${G.playerCount} player${G.playerCount === 1 ? '' : 's'} joined so far</div>` : ''}</div>
      </div>`;
    } else if (G.phase === 'reading') {
      body = `<div class="p-center reading">
        <div class="upper muted">Question ${i + 1} of ${G.total}</div>
        <div class="p-label-hero">${esc(G.question.label || 'Q' + (i + 1))}</div>
        ${G.question.label ? '<div class="upper muted">question</div>' : ''}
        ${isOut ? '<div class="banner ghost" style="width:100%">👻 You\'re a Ghost of Christmas Past. Keep answering to earn points!</div>'
          : `<div class="banner" style="width:100%">📣 Listen! The question appears when the clock <span class="nw">starts<span class="dots"></span></span></div>`}
      </div>`;
      // a look back at the last round's awards while the host reads the next question
      const last = (G.history || []).find(h => h.q === i - 1);
      if (last && last.awards.length) body += `<div class="upper muted" style="text-align:center;margin:22px 0 8px">🏆 Question ${i} awards</div>${awardsHtml(last.awards, 'p-awards', me)}`;
    } else if (G.phase === 'question' || G.phase === 'locked') {
      const rem = remaining();
      const open = G.phase === 'question' && rem > 0;
      const interactive = open;
      const cls = (isOut ? 'ghost ' : '') + (!interactive ? 'locked' : mine ? 'picked' : '');
      let banner = '';
      if (isOut && open) banner = `<div class="banner ghost">👻 ${mine ? `Ghost answer: <b>${mine}</b>. You can still change it.` : 'You\'re a ghost: answer for points, quickly!'}</div>`;
      else if (isOut) banner = `<div class="banner ghost">👻 ${mine ? `Ghost answer locked: <b>${mine}</b>` : 'No ghost answer this time.'}</div>`;
      else if (G.phase === 'reading') banner = '<div class="banner">📣 Listen! The clock starts when the host is <span class="nw">ready<span class="dots"></span></span></div>';
      else if (mine && open) banner = `<div class="banner">You picked <b>${mine}</b>. Tap a different answer to change it before the time runs out.</div>`;
      else if (mine) banner = `<div class="banner">Answers locked. You said <b>${mine}</b>. Fingers crossed 🤞</div>`;
      else if (!open) banner = '<div class="banner out">⏰ Time\'s up, no answer from you.</div>';
      body = `
        <div class="p-meta">
          <span class="muted">Question ${i + 1} of ${G.total}</span>
          ${G.question.label ? `<span class="pill sm">${esc(G.question.label)}</span>` : ''}
          ${G.phase === 'locked' ? '<span class="timer-sm">🔒</span>' : ''}
        </div>
        ${G.phase === 'question' ? timerHtml(rem) : G.phase === 'reading' ? `<div class="p-timer ready" aria-label="${G.duration} seconds once the clock starts"><span>${G.duration}</span></div>` : ''}
        <h2 class="p-question">${esc(G.question.text)}</h2>
        ${G.question.image ? `<img class="p-img" src="${esc(G.question.image)}" alt="Picture for this question" onerror="this.outerHTML='<div class=&quot;banner&quot;>🖼 The picture did not load. Look at the big screen.</div>'">` : ''}
        ${optionsHtml(cls, interactive, mine, null)}
        ${banner}`;
    } else if (G.phase === 'reveal') {
      const st = G.stats || {};
      let head;
      const toGo = G.total - i - 1;
      if (out[me] === i && st.before === 1) {
        // the lone survivor's run has ended, but they're still the winner
        document.body.dataset.mood = 'warn';
        head = `<div class="big-emoji">💥</div><div class="verdict warn">Out on question ${i + 1}</div>
          <p>${mine ? `You said <b>${mine}</b>, the answer was <b>${G.correct}</b>.` : `You didn't answer in time.`}
          But you're still the last one standing 👑</p>`;
      } else if (out[me] == null && st.before === 1) {
        document.body.dataset.mood = 'good';
        head = `<div class="big-emoji">🔥</div><div class="verdict good">Correct!</div>
          <p>${toGo ? `You're the only one left. ${toGo} question${toGo === 1 ? '' : 's'} to go!` : 'You answered every question!'}</p>`;
      } else if (out[me] === i) {
        document.body.dataset.mood = 'bad';
        head = `<div class="big-emoji">💥</div><div class="verdict bad">You're out!</div>
          <p>${mine ? `You said <b>${mine}</b>, the answer was <b>${G.correct}</b>.` : `You didn't answer in time.`}</p>
          ${st.after === 0 ? '<p>Nobody got that one right, so everyone still in is out.</p>' : ''}`;
      } else if (!isOut) {
        if (G.reprieve) {
          document.body.dataset.mood = 'warn';
          head = '<div class="big-emoji">😅</div><div class="verdict warn">Phew!</div><p>Nobody got that one, so everyone survives.</p>';
        } else {
          document.body.dataset.mood = 'good';
          head = `<div class="big-emoji">🎄</div><div class="verdict good">Correct!</div><p>${
            st.after === 1 ? (toGo ? `You're the last one standing! Keep going: ${toGo} question${toGo === 1 ? '' : 's'} left.` : 'You\'re the last one standing!')
              : 'You\'re through to the next question.'}</p>`;
        }
      } else if ((G.roundPts || {})[me]) {
        head = `<div class="big-emoji">👻</div><div class="verdict good" style="font-size:30px">Ghostly good!</div><p>You said <b>${mine}</b>, which was right. Ghost points for you.</p>`;
      } else {
        head = `<div class="big-emoji">👻</div><div class="verdict" style="font-size:30px">The answer was ${G.correct}</div>
          <p class="muted">${mine ? `You said <b>${mine}</b>. ` : ''}Keep answering as a ghost to climb the Ghosts of Christmas Past.</p>`;
      }
      const pct = st.before ? Math.round(st.right / st.before * 100) : 0;
      const myPts = (G.roundPts || {})[me], myMs = (G.roundMs || {})[me];
      const speed = myPts ? `<div class="p-speed">+${fmtPts(myPts)} points · answered in ${(myMs / 1000).toFixed(1)}s</div>`
        : myMs != null ? `<div class="p-speed muted">Answered in ${(myMs / 1000).toFixed(1)}s</div>` : '';
      const mine2 = (G.awards || []).filter(a => a.id === me || (a.ids || []).includes(me)).map(a => {
        const A = AWARDS[a.k] || {}, d = awardDetail(a);
        return `<div class="my-award"><span class="aw-icon">${A.icon}</span><div><div class="upper muted">Your award this round</div>
          <div class="aw-title">${esc(A.title)}</div><div class="muted">${esc(A.desc)}${d ? ' · ' + esc(d) : ''}</div></div></div>`;
      }).join('');
      body = `<div style="text-align:center;margin-bottom:16px">${head}${speed}</div>${mine2}
        ${G.question.image ? `<img class="p-img" src="${esc(G.question.image)}" alt="Picture for this question" onerror="this.outerHTML='<div class=&quot;banner&quot;>🖼 The picture did not load. Look at the big screen.</div>'">` : ''}
        ${optionsHtml('reveal', false, mine, G.correct)}
        <div class="banner">${pct}% got it right · ${st.after} still in</div>
        ${(G.awards || []).length ? `<div class="upper muted" style="margin:18px 0 8px;text-align:center">This round's awards</div>${awardsHtml(G.awards, 'p-awards', me)}` : ''}`;
    } else if (G.phase === 'over') {
      const won = (G.winnerIds || []).includes(me);
      const names = G.winners || [];
      const pz = prizes(G), step = G.prizeStep || 0;
      if (won) document.body.dataset.mood = 'good';
      const head = won
        ? `<div class="big-emoji">👑</div><div class="verdict good">${names.length > 1 ? 'Joint winner!' : 'You win!'}</div><p class="muted">${runText(G, out)}</p>`
        : `<div class="big-emoji">🎄</div><div class="verdict">Game over</div>
          <p class="muted">${names.length ? (names.length > 1 ? `${names.length} joint winners` : `${esc(names[0])} is the last one standing`) : 'Nobody made it to the end'}</p>`;
      body = `<div style="text-align:center;margin:8px 0 14px">${head}</div>
        <div class="upper muted" style="text-align:center;margin-bottom:8px">🎁 Prize winners</div>
        ${prizesHtml(G, 'p-prizes', me, step)}
        ${step < pz.length ? '<p class="muted" style="text-align:center;margin:8px 0 0">🥁 Watch the big screen for the rest…</p>' : ''}
        ${myStatsHtml()}
        ${step > pz.length ? `<div class="upper muted" style="text-align:center;margin:22px 0 8px">More awards</div>${awardsHtml(finalAwards(G), 'p-awards', me)}` : ''}
        <div style="text-align:center;margin-top:22px"><button class="btn btn-ghost" data-act="leave">Join another game</button></div>`;
    }
    const roster = G.phase !== 'lobby' && G.phase !== 'over' ? rosterHtml() : '';
    app.innerHTML = `<div class="wrap">${topBar()}${body}${roster}</div>`;
  }

  boot();
})();
