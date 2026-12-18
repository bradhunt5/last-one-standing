// Host screen: load questions, open a room, run the game. Put this on the big screen.
// The host's browser is the referee: it holds the correct answers and decides who is out.
(function () {
  'use strict';
  const LS_KEY = 'lots-host-v1';
  const app = document.getElementById('app');
  const BOT_NAMES = ['Dasher', 'Dancer', 'Prancer', 'Vixen', 'Comet', 'Cupid', 'Donner', 'Blitzen', 'Rudolph', 'Jingle', 'Tinsel', 'Sprout',
    'Holly', 'Ivy', 'Noel', 'Carol', 'Frosty', 'Pudding', 'Cracker', 'Bauble', 'Mistletoe', 'Snowy', 'Sleigh', 'Twinkle', 'Gingerbread', 'Nutmeg'];

  let store = null;
  let draftQs = [];   // questions on the setup screen
  let gameQs = [];    // questions locked in for the running game (the answers only live here)
  let duration = 20;
  let code = null, G = null, players = [];
  let unsubPlayers = null, botTimers = [], countTimer = null, autoLockTimer = null, renderTimer = null, busy = false;
  // When this screen saw each player's answer arrive (and how often they changed it), for speed
  // points and awards. Timed on this one clock, so a phone with its clock set wrong can't gain.
  let track = {}, trackQ = -1;
  let resumeCode = null; // a game offered on the setup screen, kept saved until the host picks something

  // ---------- persistence (so a refresh doesn't lose the game) ----------
  function saveLocal() {
    try { localStorage.setItem(LS_KEY, JSON.stringify({ code: code || resumeCode, draftQs, gameQs, duration })); } catch (e) { /* private mode */ }
  }
  function loadLocal() {
    try { return JSON.parse(localStorage.getItem(LS_KEY)) || {}; } catch (e) { return {}; }
  }

  const alivePlayers = () => { const out = (G && G.out) || {}; return players.filter(p => !(p.id in out)); };
  const joinUrl = () => new URL('index.html?room=' + code + (Store.forcedDemo ? '&demo' : ''), location.href).href;
  const modeBadge = () => store.mode === 'demo'
    ? '<span class="pill demo" title="No Firebase config yet, so players must be other tabs in this browser">Demo mode · this browser only</span>'
    : '<span class="pill live">● Online</span>';
  const pref = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const setPref = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } };
  const soundButtons = () => `
    <button class="btn btn-ghost btn-sm ${Sfx.enabled ? '' : 'off'}" data-act="sfx" title="Countdown sound effects">${Sfx.enabled ? '🔊' : '🔇'} Effects</button>
    <button class="btn btn-ghost btn-sm ${Music.enabled ? '' : 'off'}" data-act="music" title="Background Christmas music">🎵 Music</button>
    <button class="btn btn-ghost btn-sm" data-act="presenter" title="A private window with the question and answer, for your own screen">🖥 Presenter view</button>`;

  // ---------- presenter view (a second window in this browser) ----------
  const chan = 'BroadcastChannel' in window ? new BroadcastChannel('lots-control') : null;
  function syncPresenter(answered, aliveCount) {
    if (!chan) return;
    if (!G) { chan.postMessage({ type: 'state', G: null }); return; }
    const alive = alivePlayers();
    const prim = app.querySelector('[data-primary]');
    chan.postMessage({
      type: 'state', code, G,
      q: gameQs[G.qIndex] || null, first: gameQs[0] || null,
      primary: prim && !prim.disabled ? { act: prim.dataset.act, label: prim.textContent.trim() } : null,
      answered: answered != null ? answered : alive.filter(p => p.q === G.qIndex && p.answer).length,
      alive: aliveCount != null ? aliveCount : alive.length,
    });
  }
  if (chan) {
    chan.onmessage = e => {
      const m = e.data || {};
      if (m.type === 'hello') syncPresenter();
      if (m.type === 'act' && G && m.code === code) {
        if (m.act === 'lock') { lock(); return; } // the presenter window already asked to confirm
        const b = app.querySelector(`[data-primary][data-act="${m.act}"]`);
        if (b && !b.disabled) b.click();
      }
    };
  }
  const hostSounds = countdownSounds();
  const logo = (cls = '') => `<div class="logo ${cls}"><i aria-hidden="true">🎄</i>LAST <span>ELF</span> STANDING</div>`;

  // ---------- boot ----------
  async function boot() {
    app.innerHTML = '<div class="center-screen"><div class="spinner"></div><p class="muted">Connecting…</p></div>';
    try { store = await Store.init(); }
    catch (e) {
      app.innerHTML = `<div class="center-screen"><h2>Couldn't connect</h2><p class="muted">${esc(friendlyError(e))}</p></div>`;
      return;
    }
    const saved = loadLocal();
    draftQs = Array.isArray(saved.draftQs) ? saved.draftQs : [];
    duration = saved.duration || 20;
    Sfx.setEnabled(pref('lots-sfx') !== 'off');
    Music.setEnabled(pref('lots-music') !== 'off');
    let resumable = null;
    if (saved.code && Array.isArray(saved.gameQs) && saved.gameQs.length) {
      try {
        const g = await store.getGame(saved.code);
        // a finished game can be reopened too, e.g. to carry on announcing the prizes after a reload
        if (g && g.hostUid === store.uid) resumable = { code: saved.code, g, qs: saved.gameQs };
      } catch (e) { /* ignore */ }
    }
    app.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    setInterval(tick, 100);
    renderSetup(resumable);
  }

  // ---------- setup screen ----------
  function renderSetup(resumable) {
    G = null; code = null;
    resumeCode = resumable ? resumable.code : null;
    if (resumable) gameQs = resumable.qs;
    Music.setWanted(false);
    if (typeof syncPresenter === 'function') syncPresenter();
    const phaseText = g => g.phase === 'lobby' ? 'waiting in the lobby' : `on question ${g.qIndex + 1} of ${g.total}`;
    app.innerHTML = `
      <div class="setup wrap">
        <header class="brand">${logo()} ${modeBadge()}</header>
        ${resumable ? `<div class="card resume"><div>${resumable.g.phase === 'over' ? `Game <b>${esc(resumable.code)}</b> has finished. Reopen it to show the prizes and results.` : `Game <b>${esc(resumable.code)}</b> is still running (${phaseText(resumable.g)}).`}</div>
          <button class="btn btn-primary" id="resume">${resumable.g.phase === 'over' ? 'Reopen that game' : 'Resume that game'}</button></div>` : ''}
        <section class="card">
          <h2>1. Load your questions</h2>
          <p class="muted">One question per row: <code>question, A, B, C, D, answer, label, seconds, image</code>. The answer is the letter of the right option.
          The last three are optional: a label such as <code>90%</code> shown above the question, a time in seconds for that question
          (otherwise the time below is used), and a picture such as <code>images/snowmen.png</code>. You can paste straight from Excel or Google Sheets.</p>
          <textarea id="qtext" spellcheck="false" placeholder="question,A,B,C,D,answer,label&#10;Which of these is the odd one out?,Square,Triangle,Circle,Pentagon,C,90%">${draftQs.length ? esc(toCSV(draftQs)) : ''}</textarea>
          <div class="row">
            <label class="btn btn-ghost">Load CSV file…<input type="file" id="qfile" accept=".csv,.tsv,.txt" hidden></label>
            <button class="btn btn-ghost" id="sample">Use sample questions</button>
            <a class="btn btn-ghost" href="questions.csv" download>Download template</a>
          </div>
          <div id="qstatus"></div>
        </section>
        <section class="card">
          <h2>2. Time per question</h2>
          <div class="row" id="durs">${[10, 15, 20, 30, 45, 60].map(s => `<button class="chip-btn ${s === duration ? 'on' : ''}" data-s="${s}">${s}s</button>`).join('')}</div>
        </section>
        <button class="btn btn-primary btn-xl" id="create">Create game room →</button>
        ${store.mode === 'demo' ? `<p class="foot-note">Demo mode: no Firebase settings in <code>config.js</code> yet. You can rehearse with test bots
          and with player tabs in this same browser. Phones need the Firebase setup in the README.</p>` : ''}
      </div>`;
    const ta = $('#qtext');
    const update = () => {
      const { questions, errors } = parseQuestions(ta.value);
      draftQs = questions;
      saveLocal();
      showQStatus(questions, errors);
    };
    ta.addEventListener('input', update);
    $('#qfile').addEventListener('change', async e => {
      const f = e.target.files[0];
      if (!f) return;
      ta.value = await f.text();
      e.target.value = '';
      update();
    });
    $('#sample').addEventListener('click', () => { ta.value = SAMPLE_CSV; update(); });
    $$('#durs .chip-btn').forEach(b => b.addEventListener('click', () => {
      duration = +b.dataset.s;
      saveLocal();
      $$('#durs .chip-btn').forEach(x => x.classList.toggle('on', x === b));
    }));
    $('#create').addEventListener('click', createRoom);
    if (resumable) $('#resume').addEventListener('click', () => resume(resumable));
    update();
  }

  function showQStatus(qs, errors) {
    let h = qs.length
      ? `<p class="ok" style="margin-top:14px">✓ ${qs.length} question${qs.length === 1 ? '' : 's'} ready</p>`
      : '<p class="muted" style="margin-top:14px">No questions loaded yet.</p>';
    if (errors.length) h += `<p class="err">${errors.slice(0, 6).map(esc).join('<br>')}${errors.length > 6 ? `<br>…and ${errors.length - 6} more` : ''}</p>`;
    if (qs.length) {
      h += `<div class="qlist"><table>${qs.map((q, i) => `<tr>
        <td class="muted">${i + 1}</td>
        <td>${q.label ? `<span class="pill sm">${esc(q.label)}</span> ` : ''}${esc(q.q)}${q.image ? ' 🖼' : ''}${q.secs ? ` <span class="muted">· ${q.secs}s</span>` : ''}</td>
        <td class="ok">${q.ans}: ${esc(q.opts[LETTERS.indexOf(q.ans)])}</td></tr>`).join('')}</table></div>`;
    }
    $('#qstatus').innerHTML = h;
    $('#create').disabled = !qs.length;
  }

  async function createRoom() {
    if (!draftQs.length) return;
    const btn = $('#create');
    btn.disabled = true;
    btn.textContent = 'Creating room…';
    try {
      let c = null;
      for (let i = 0; i < 8 && !c; i++) { const t = makeCode(); if (!(await store.getGame(t))) c = t; }
      if (!c) throw new Error('Could not find a free room code. Try again.');
      const g = {
        hostUid: store.uid, phase: 'lobby', createdAt: Date.now(), appVersion: APP_VERSION,
        qIndex: -1, total: draftQs.length, duration, baseDuration: duration, question: null, correct: null, endsAt: 0,
        out: {}, kicked: {}, reprieve: false, stats: null,
        names: {}, scores: {}, roundPts: {}, roundMs: {}, awards: [], history: [],
        changes: {}, timeSum: {}, timeN: {}, firstOut: null, rightN: {}, bestMs: {}, ghostPts: {}, prizeStep: 0,
        playerCount: 0, aliveCount: 0, winners: [], winnerIds: [],
      };
      await store.createGame(c, g);
      code = c; G = g; players = []; gameQs = draftQs.slice();
      saveLocal();
      startWatching();
      render();
    } catch (e) {
      toast(friendlyError(e), 'bad');
      btn.disabled = false;
      btn.textContent = 'Create game room →';
    }
  }

  function resume(r) {
    code = r.code; G = r.g; gameQs = r.qs;
    saveLocal();
    startWatching();
    render();
  }

  function startWatching() {
    if (unsubPlayers) unsubPlayers();
    unsubPlayers = store.watchPlayers(code, list => {
      const kicked = (G && G.kicked) || {};
      players = list.filter(p => !kicked[p.id]).sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
      trackAnswers();
      onPlayers();
    }, e => toast(friendlyError(e), 'bad'));
  }

  function trackAnswers() {
    if (!G || G.phase !== 'question' || trackQ !== G.qIndex) return;
    const now = Date.now();
    players.forEach(p => {
      if (p.q !== G.qIndex || !p.answer) return;
      const r = track[p.id];
      if (!r) track[p.id] = { a: p.answer, t: now, n: 0, seen: [p.answer] };
      else if (r.a !== p.answer) { r.a = p.answer; r.t = now; r.n++; r.seen.push(p.answer); }
    });
  }

  function onPlayers() {
    if (!G) return;
    if (G.phase === 'lobby' && !countTimer) {
      // tell the phones how many have joined, at most every couple of seconds
      countTimer = setTimeout(() => {
        countTimer = null;
        if (G && G.phase === 'lobby' && G.playerCount !== players.length) patch({ playerCount: players.length });
      }, 2000);
    }
    if (G.phase === 'question') {
      const alive = alivePlayers();
      const answered = alive.filter(p => p.q === G.qIndex && p.answer).length;
      // No early lock when everyone has answered: players can change their minds until the clock ends.
      // update just the counter, so the countdown's pulse isn't restarted by a redraw on every answer
      const el = document.getElementById('answered');
      if (el && !renderTimer) {
        el.textContent = answered;
        document.getElementById('alivecount').textContent = alive.length;
        document.getElementById('aprog').style.width = (alive.length ? answered / alive.length * 100 : 0) + '%';
        syncPresenter(answered, alive.length);
        return;
      }
    }
    render();
  }

  async function patch(p) {
    G = { ...G, ...p };
    render();
    try { await store.updateGame(code, p); }
    catch (e) { toast(friendlyError(e), 'bad'); }
  }

  // ---------- game flow ----------
  function startGame() {
    if (!players.length) return;
    askQuestion(0);
  }

  // Pictures are sent to phones as full web addresses (images/x.png on its own would be
  // looked up relative to each phone's page, which can differ from the host's).
  function imageUrl(src) {
    if (!src) return '';
    try {
      const u = new URL(src, location.href);
      // a picture on this computer can't be reached by phones; fall back to the published site
      if (/^(localhost|127\.0\.0\.1)$/.test(u.hostname) || u.protocol === 'file:') return src;
      return u.href;
    } catch (e) { return src; }
  }

  // Show the question so the host can read it out. Nobody can answer until startClock().
  function askQuestion(i) {
    clearBots();
    const q = gameQs[i];
    const alive = alivePlayers();
    patch({
      phase: 'reading', qIndex: i,
      // only the label goes out now; the question is sent when the clock starts, so nobody can peek
      question: { text: '', options: ['', '', '', ''], label: q.label || '', image: '' },
      duration: q.secs || G.baseDuration || G.duration,
      correct: null, reprieve: false, stats: null, endsAt: 0, appVersion: APP_VERSION,
      aliveCount: alive.length, playerCount: players.length,
      // everyone's name, so phones can show who is still in (players can't list each other)
      names: Object.fromEntries(players.map(p => [p.id, p.name])),
      roundPts: {}, roundMs: {}, awards: [],
    });
  }

  function startClock() {
    if (!G || G.phase !== 'reading') return;
    const q = gameQs[G.qIndex];
    track = {}; trackQ = G.qIndex;
    patch({
      phase: 'question', endsAt: Date.now() + G.duration * 1000,
      question: { text: q.q, options: q.opts, label: q.label || '', image: imageUrl(q.image) },
    });
    runBots(G.qIndex);
  }

  function lock() {
    if (!G || G.phase !== 'question') return;
    clearBots();
    clearTimeout(autoLockTimer); autoLockTimer = null;
    patch({ phase: 'locked' });
  }

  function reveal() {
    const i = G.qIndex;
    const correct = gameQs[i].ans;
    const alive = alivePlayers();
    const counts = { A: 0, B: 0, C: 0, D: 0 };
    let answered = 0;
    const right = [], wrong = [];
    alive.forEach(p => {
      const a = p.q === i ? p.answer : null;
      if (a && counts[a] != null) { counts[a]++; answered++; }
      (a === correct ? right : wrong).push(p);
    });
    const out = { ...G.out };
    // Wrong (or no answer) means out, even if that's everyone left.
    const reprieve = false;
    wrong.forEach(p => { out[p.id] = i; });
    const stats = { counts, answered, right: right.length, wrong: wrong.length, before: alive.length, after: right.length };

    // speed: how long after the clock started each final answer arrived
    const durMs = G.duration * 1000, start = G.endsAt - durMs;
    const roundMs = {}, roundPts = {}, scores = { ...(G.scores || {}) };
    alive.forEach(p => {
      if (p.q !== i || !p.answer) return;
      const r = trackQ === i && track[p.id];
      roundMs[p.id] = Math.max(0, Math.min(durMs, r ? r.t - start : (p.at || 0) - start));
    });
    right.forEach(p => {
      roundPts[p.id] = speedPoints(roundMs[p.id] != null ? roundMs[p.id] : durMs, durMs);
      scores[p.id] = (scores[p.id] || 0) + roundPts[p.id];
    });
    // Ghosts of Christmas Past: players already out still score for right answers, but stay out
    players.filter(p => G.out[p.id] != null && p.q === i && p.answer).forEach(p => {
      const r = trackQ === i && track[p.id];
      roundMs[p.id] = Math.max(0, Math.min(durMs, r ? r.t - start : (p.at || 0) - start));
      if (p.answer !== correct) return;
      roundPts[p.id] = speedPoints(roundMs[p.id], durMs);
      scores[p.id] = (scores[p.id] || 0) + roundPts[p.id];
    });
    const awards = roundAwards(alive, right, wrong, roundMs, correct);
    const history = [...(G.history || []), { q: i, awards }];

    // game-long tallies for the end-of-game awards
    const changes = { ...(G.changes || {}) }, timeSum = { ...(G.timeSum || {}) }, timeN = { ...(G.timeN || {}) };
    if (trackQ === i) Object.entries(track).forEach(([id, r]) => { if (r.n) changes[id] = (changes[id] || 0) + r.n; });
    alive.forEach(p => { if (roundMs[p.id] != null) { timeSum[p.id] = (timeSum[p.id] || 0) + roundMs[p.id]; timeN[p.id] = (timeN[p.id] || 0) + 1; } });
    // personal stats: right answers, fastest right answer, points earned as a ghost
    const rightN = { ...(G.rightN || {}) }, bestMs = { ...(G.bestMs || {}) }, ghostPts = { ...(G.ghostPts || {}) };
    Object.entries(roundPts).forEach(([id, pts]) => {
      rightN[id] = (rightN[id] || 0) + 1;
      if (roundMs[id] != null && (bestMs[id] == null || roundMs[id] < bestMs[id])) bestMs[id] = roundMs[id];
      if (G.out[id] != null) ghostPts[id] = (ghostPts[id] || 0) + pts;
    });
    let firstOut = G.firstOut || null;
    if (!firstOut && wrong.length && alive.length > 1) {
      const f = wrong.filter(p => roundMs[p.id] != null).sort((a, b) => roundMs[a.id] - roundMs[b.id])[0] || wrong[0];
      firstOut = { id: f.id, q: i, ms: roundMs[f.id] != null ? roundMs[f.id] : null };
    }
    patch({ phase: 'reveal', correct, out, reprieve, stats, aliveCount: stats.after, roundMs, roundPts, scores, awards, history, changes, timeSum, timeN, firstOut, rightN, bestMs, ghostPts });
  }

  // This round's awards, funniest first, at most six so they fit on the screen.
  function roundAwards(alive, right, wrong, ms, correct) {
    if (alive.length < 2) return []; // a solo run has nobody to beat
    const i = G.qIndex, tracked = trackQ === i;
    const pick = (k, p, extra) => ({ k, id: p.id, name: p.name, ...extra });
    const byTime = list => list.filter(p => ms[p.id] != null).sort((a, b) => ms[a.id] - ms[b.id]);
    const awards = [];
    const fast = byTime(right);
    if (right.length === 1) awards.push(pick('star', right[0], { ms: ms[right[0].id] }));
    else if (fast.length) awards.push(pick('helper', fast[0], { ms: ms[fast[0].id] }));
    const wrongFast = byTime(wrong);
    if (wrongFast.length) awards.push(pick('grinch', wrongFast[0], { ms: ms[wrongFast[0].id] }));
    if (tracked) {
      // So Close: had the right answer at some point, ended on a wrong one (the last to let it go)
      const close = wrong.filter(p => track[p.id] && track[p.id].seen.includes(correct)).sort((a, b) => track[b.id].t - track[a.id].t)[0];
      if (close) awards.push(pick('soclose', close, { from: correct, to: track[close.id].a }));
      // Christmas Miracle: had a wrong answer, switched to the right one (the latest switch)
      const saved = right.filter(p => track[p.id] && track[p.id].seen.some(a => a !== correct)).sort((a, b) => track[b.id].t - track[a.id].t)[0];
      if (saved) { const s = track[saved.id].seen; awards.push(pick('miracle', saved, { from: s.filter(a => a !== correct).pop(), to: correct })); }
    }
    // Ghost of the Round: fastest right answer from someone already out
    const ghosts = players.filter(p => G.out[p.id] != null && p.q === i && p.answer === correct && ms[p.id] != null)
      .sort((a, b) => ms[a.id] - ms[b.id]);
    if (ghosts.length) awards.push(pick('ghost', ghosts[0], { ms: ms[ghosts[0].id] }));
    // Photo Finish: the two closest right answers, if within a tenth of a second
    let photo = null;
    for (let k = 1; k < fast.length; k++) {
      const gap = ms[fast[k].id] - ms[fast[k - 1].id];
      if (gap > 0 && gap <= 100 && (!photo || gap < photo.gap)) photo = { a: fast[k - 1], b: fast[k], gap };
    }
    if (photo) awards.push({ k: 'photo', id: photo.a.id, ids: [photo.a.id, photo.b.id], name: `${photo.a.name} & ${photo.b.name}`, gap: photo.gap });
    if (fast.length >= 2) { const s = fast[fast.length - 1]; awards.push(pick('shopper', s, { ms: ms[s.id] })); }
    if (tracked) {
      let best = null;
      alive.forEach(p => { const r = track[p.id]; if (r && r.n >= 2 && (!best || r.n > track[best.id].n)) best = p; });
      if (best) awards.push(pick('flipper', best, { n: track[best.id].n }));
    }
    // Follow the Flock: the most popular wrong answer, if at least two people picked it
    const wc = {};
    wrong.forEach(p => { if (p.q === i && p.answer) wc[p.answer] = (wc[p.answer] || 0) + 1; });
    const flock = Object.entries(wc).sort((a, b) => b[1] - a[1])[0];
    if (flock && flock[1] >= 2) {
      const opt = gameQs[i].opts[LETTERS.indexOf(flock[0])] || '';
      awards.push({ k: 'flock', id: null, name: `${flock[1]} people picked ${flock[0]}`, opt: opt.length > 40 ? opt.slice(0, 38) + '…' : opt });
    }
    const asleep = wrong.filter(p => ms[p.id] == null);
    if (asleep.length) awards.push(pick('sleepy', asleep[0], { more: asleep.length - 1 }));
    return awards.slice(0, 6);
  }


  function next() {
    const alive = alivePlayers();
    if (alive.length === 0 || G.qIndex >= gameQs.length - 1) finish();
    else askQuestion(G.qIndex + 1);
  }

  function finish() {
    clearBots();
    let winners = alivePlayers();
    // A lone survivor who has just been knocked out on their solo run is still the last one standing.
    // If several went out together (nobody got it right), there's no winner.
    if (!winners.length && G.stats && G.stats.before === 1) winners = players.filter(p => G.out[p.id] === G.qIndex);
    patch({ phase: 'over', winners: winners.map(p => p.name), winnerIds: winners.map(p => p.id), aliveCount: alivePlayers().length, prizeStep: 0 });
  }

  function endGame() {
    if (confirm('End the game now? Everyone still in will share the win.')) finish();
  }

  function newGame() {
    if (unsubPlayers) { unsubPlayers(); unsubPlayers = null; }
    clearBots();
    players = []; gameQs = [];
    renderSetup(null);
    saveLocal();
  }

  async function kick(id) {
    const p = players.find(x => x.id === id);
    if (!p || !confirm(`Remove ${p.name} from the game?`)) return;
    patch({ kicked: { ...G.kicked, [id]: true } });
    players = players.filter(x => x.id !== id);
    render();
    try { await store.deletePlayer(code, id); } catch (e) { toast(friendlyError(e), 'bad'); }
  }

  // ---------- test bots (for rehearsing at scale) ----------
  async function addBots(n) {
    const start = players.filter(p => p.bot).length;
    const now = Date.now();
    const list = [];
    for (let k = 0; k < n; k++) {
      const j = start + k;
      const name = '🦌 ' + BOT_NAMES[j % BOT_NAMES.length] + (j >= BOT_NAMES.length ? ' ' + (Math.floor(j / BOT_NAMES.length) + 1) : '');
      list.push({ id: 'bot-' + rid(), data: { name, joinedAt: now + k, q: -1, answer: null, at: 0, bot: true } });
    }
    try { await store.setPlayers(code, list); } catch (e) { toast(friendlyError(e), 'bad'); }
  }

  function runBots(i) {
    const q = gameQs[i];
    const windowMs = G.duration * 1000 * 0.85;
    players.filter(p => p.bot).forEach(p => { // bots that are out answer too, as ghosts
      const ans = Math.random() < 0.8 ? q.ans : LETTERS.filter(l => l !== q.ans)[Math.floor(Math.random() * 3)];
      const send = a => () => { if (G && G.phase === 'question' && G.qIndex === i) store.updatePlayer(code, p.id, { q: i, answer: a, at: Date.now() }).catch(() => {}); };
      const t = 600 + Math.random() * windowMs;
      // about one in six change their mind once, so rehearsals show the answer-changing awards
      if (Math.random() < 0.17 && t > 1500) {
        botTimers.push(setTimeout(send(LETTERS[Math.floor(Math.random() * 4)]), 300 + Math.random() * (t - 1200)));
      }
      botTimers.push(setTimeout(send(ans), t));
    });
  }

  function clearBots() { botTimers.forEach(clearTimeout); botTimers = []; }

  // ---------- input ----------
  async function onClick(e) {
    Sfx.unlock(); Music.kick();
    const b = e.target.closest('[data-act]');
    if (b && (b.dataset.act === 'sfx' || b.dataset.act === 'music')) { toggleSound(b.dataset.act); return; }
    if (!b || busy) return;
    busy = true;
    try {
      switch (b.dataset.act) {
        case 'start': startGame(); break;
        case 'bots': await addBots(+b.dataset.n || 25); break;
        case 'kick': await kick(b.dataset.id); break;
        case 'copy':
          try { await navigator.clipboard.writeText(joinUrl()); toast('Join link copied'); }
          catch (err) { prompt('Copy this link:', joinUrl()); }
          break;
        case 'go': startClock(); break;
        case 'lock': {
          const n = alivePlayers().filter(p => p.q === G.qIndex && p.answer).length;
          if (n === 0 && !confirm('Nobody has answered yet. Lock answers anyway?\n\nAnyone who has not answered will be out.')) break;
          lock();
          break;
        }
        case 'reveal': reveal(); break;
        case 'next': next(); break;
        case 'end': endGame(); break;
        case 'new': newGame(); break;
        case 'prize': // reveal the next prize, then the full results
          if (G && G.phase === 'over') { patch({ prizeStep: (G.prizeStep || 0) + 1 }); if (Sfx.enabled) Sfx.ding(); }
          break;
        case 'presenter': window.open('presenter.html' + location.search.replace(/[?&]t=\d+/, ''), 'lots-presenter', 'width=1000,height=780'); break;
      }
    } finally {
      setTimeout(() => { busy = false; }, 250);
    }
  }

  function toggleSound(which) {
    const S = which === 'sfx' ? Sfx : Music;
    S.setEnabled(!S.enabled);
    setPref('lots-' + which, S.enabled ? 'on' : 'off');
    if (which === 'sfx' && Sfx.enabled) Sfx.ding();
    $$(`[data-act="${which}"]`).forEach(btn => {
      btn.classList.toggle('off', !S.enabled);
      if (which === 'sfx') btn.textContent = (Sfx.enabled ? '🔊' : '🔇') + ' Effects';
    });
  }

  function onKey(e) {
    Sfx.unlock(); Music.kick();
    if (e.target.closest('input, textarea, button, a')) return;
    if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') {
      const b = app.querySelector('[data-primary]');
      if (b && !b.disabled) { e.preventDefault(); b.click(); }
    }
  }

  // ---------- rendering ----------
  function render() {
    if (renderTimer) return;
    renderTimer = setTimeout(() => { renderTimer = null; draw(); }, 16);
  }

  function draw() {
    Music.setWanted(!!G && G.phase !== 'question' && G.phase !== 'reading');
    if (!G) return;
    if (G.phase === 'lobby') drawLobby();
    else if (G.phase === 'over') drawOver();
    else drawGame();
    syncPresenter();
    tick();
  }

  function drawLobby() {
    const url = joinUrl();
    app.innerHTML = `
      <div class="lobby wrap-wide">
        <header class="brand">${logo()}<div class="topstats">${soundButtons()}${modeBadge()}</div></header>
        <div class="lobby-grid">
          <div class="card join-card">
            <div class="upper muted">Scan to join</div>
            <div class="qr" id="qr"></div>
            <div class="join-url">${esc(url.replace(/^https?:\/\//, ''))}</div>
            <button class="btn btn-ghost btn-sm" data-act="copy">Copy join link</button>
            <div class="upper muted" style="margin-top:10px">Room code</div>
            <div class="big-code">${esc(code)}</div>
          </div>
          <div class="card players-card">
            <div class="players-head">
              <div><span class="count">${players.length}</span> <span class="muted">player${players.length === 1 ? '' : 's'} in</span></div>
              <button class="btn btn-ghost btn-sm" data-act="bots" data-n="25" title="Adds pretend players that answer by themselves, about 80% correctly">+ 25 test reindeer</button>
            </div>
            <div class="chips">${players.length
              ? players.map(p => `<span class="chip">${esc(p.name)}<button data-act="kick" data-id="${esc(p.id)}" title="Remove ${esc(p.name)}" aria-label="Remove ${esc(p.name)}">×</button></span>`).join('')
              : '<p class="muted">Waiting for players to <span class="nw">join<span class="dots"></span></span></p>'}</div>
          </div>
        </div>
        <div class="controls">
          <button class="btn btn-primary btn-xl" data-act="start" data-primary ${players.length ? '' : 'disabled'}>Start game · ${gameQs.length} questions</button>
        </div>
      </div>`;
    if (typeof qrcode === 'function') {
      try {
        const qr = qrcode(0, 'M');
        qr.addData(url);
        qr.make();
        $('#qr').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 1, scalable: true });
      } catch (e) { $('#qr').remove(); }
    } else { $('#qr').remove(); }
  }

  function drawGame() {
    const i = G.qIndex, q = G.question, alive = alivePlayers();
    const answered = alive.filter(p => p.q === i && p.answer).length;
    const st = G.stats, rev = G.phase === 'reveal';
    const opts = LETTERS.map((L, k) => {
      let cls = 'opt opt-' + L, extra = '';
      if (rev) {
        cls += L === G.correct ? ' correct' : ' dim';
        const n = st.counts[L] || 0;
        extra = `<span class="fill" style="width:${st.answered ? (n / st.answered * 100).toFixed(1) : 0}%"></span>`;
        return `<div class="${cls}">${extra}<span class="letter">${L}</span><span class="txt">${esc(q.options[k])}</span><span class="n">${n}</span></div>`;
      }
      return `<div class="${cls}"><span class="letter">${L}</span><span class="txt">${esc(q.options[k])}</span></div>`;
    }).join('');

    let status = '', btn = '';
    if (G.phase === 'reading') {
      status = `<div class="timer ready"><span>${G.duration}</span></div>
        <div class="result">📣 Read the question out, then start the clock</div>`;
      btn = `<button class="btn btn-primary btn-xl" data-act="go" data-primary>Start the clock ⏱</button>`;
    } else if (G.phase === 'question') {
      const pct = alive.length ? answered / alive.length * 100 : 0;
      status = `<div class="timer" id="timer"><span>${G.duration}</span></div>
        <div><div><b id="answered">${answered}</b> of <span id="alivecount">${alive.length}</span> answered</div><div class="progress"><i id="aprog" style="width:${pct}%"></i></div></div>`;
      btn = '<button class="btn btn-ghost btn-xl" data-act="lock" data-primary>Lock answers now</button>';
    } else if (G.phase === 'locked') {
      status = `<div>🔒 Answers locked · <b>${answered}</b> of ${alive.length} answered</div>`;
      btn = '<button class="btn btn-primary btn-xl" data-act="reveal" data-primary>Reveal answer</button>';
    } else {
      const pct = st.before ? Math.round(st.right / st.before * 100) : 0;
      const goneNow = players.filter(p => G.out[p.id] === i).map(p => p.name);
      const lastQ = i >= gameQs.length - 1;
      const survivor = st.after === 1 ? alivePlayers()[0] : null;
      if (G.reprieve) {
        status = '<div class="result">😅 Nobody got that one, so <b class="warn">everyone survives!</b></div>';
      } else if (st.after === 0 && st.before > 1) {
        status = `<div class="result">💥 Nobody got that one right, so <b class="bad">all ${st.before} are out!</b></div>`;
      } else if (st.before === 1) {
        // a lone survivor's solo run
        status = st.after
          ? `<div class="result">✅ <b class="good">${esc(survivor ? survivor.name : '')}</b> is still going${lastQ ? ' and has answered every question!' : `, ${gameQs.length - i - 1} question${gameQs.length - i - 1 === 1 ? '' : 's'} to go`}</div>`
          : `<div class="result">💥 <b class="bad">${esc(goneNow[0] || '')}</b> is out on question ${i + 1} of ${gameQs.length}</div>`;
      } else {
        status = `<div><div class="result"><b>${pct}%</b> got it right · <b class="bad">${st.wrong}</b> knocked out · <b class="good">${st.after}</b> still in</div>
           ${survivor && !lastQ ? `<div class="knocked">🔥 <b>${esc(survivor.name)}</b> is the last one standing, and plays on to the final question</div>` : ''}
           </div>`;
      }
      const label = (st.after === 0 && st.before > 1) ? 'See the result'
        : (st.after === 0 || lastQ) ? (st.after > 1 ? 'See the winners 👑' : 'Crown the winner 👑') : 'Next question →';
      btn = `<button class="btn btn-primary btn-xl" data-act="next" data-primary>${label}</button>`;
    }

    app.innerHTML = `
      <div class="game wrap-wide">
        <header class="topbar">
          ${logo('small')}
          <div class="topstats">
            <span class="pill">Room ${esc(code)}</span>
            <span class="pill">Question ${i + 1} / ${G.total}</span>
            <span class="pill strong">${rev ? st.after : alive.length} still in</span>
            ${soundButtons()}
            <button class="btn btn-ghost btn-sm" data-act="end">End game</button>
          </div>
        </header>
        <main class="stage${rev ? ' revealed' : ''}">
          ${G.phase === 'reading' ? `
          <div class="upper muted" style="font-size:20px;margin-bottom:6px">Question ${i + 1} of ${G.total}</div>
          <div class="label-hero compact">${esc(q.label || 'Q' + (i + 1))}</div>
          ${q.label ? '<div class="upper muted" style="font-size:20px">question</div>' : ''}` : `
          ${q.label ? `<div class="label-badge">${esc(q.label)}</div>` : ''}
          <h1 class="question">${esc(q.text)}</h1>
          ${q.image ? `<img class="q-img" src="${esc(q.image)}" alt="Picture for this question">` : ''}
          <div class="opt-grid">${opts}</div>
          ${rev ? awardsHtml(G.awards) + naughtyHtml() : ''}`}
          ${G.phase === 'reading' ? scoreboardHtml() : ''}
        </main>
        <footer class="host-foot">
          <div class="status">${status}</div>
          <div>${btn}</div>
        </footer>
      </div>`;
  }

  function drawOver() {
    const out = G.out || {};
    const winIds = new Set(G.winnerIds || []);
    const names = G.winners || [];
    const scores = G.scores || {};
    const sorted = players.slice().sort((a, b) => {
      const wa = winIds.has(a.id), wb = winIds.has(b.id);
      if (wa !== wb) return wa ? -1 : 1;
      return (out[b.id] == null ? -1 : out[b.id]) - (out[a.id] == null ? -1 : out[a.id])
        || (scores[b.id] || 0) - (scores[a.id] || 0);
    });
    const pz = prizes(G), step = G.prizeStep || 0;
    if (step <= pz.length) {
      // the prize announcement: one card at a time, the biggest last
      const nextP = pz[step];
      const label = nextP ? `Reveal ${AWARDS[nextP.k].title} ${nextP.k === 'lastelf' ? '👑' : '🥁'}` : 'Show the full results →';
      app.innerHTML = `
        <div class="over wrap-wide announce">
          <div class="crown">🎁🎄🎁</div>
          <div class="upper muted">Game over · ${names.length ? runText(G, out) : `everyone left went out on question ${G.qIndex + 1}`}</div>
          <h1 class="winner-name">The prize winners</h1>
          ${prizesHtml(G, 'big', null, step)}
          <div class="row" style="justify-content:center;margin-top:34px"><button class="btn btn-primary btn-xl" data-act="prize" data-primary>${label}</button></div>
        </div>`;
      return;
    }
    app.innerHTML = `
      <div class="over wrap-wide results">
        ${prizesHtml(G, 'small', null, pz.length)}
        ${awardsHtml(finalAwards(G), 'final')}
        <div class="over-grid four">
          <div class="card standings">
            <h3>Leaderboard <span class="muted" style="font-size:13px;font-weight:600">· speed points on the right</span></h3>
            <ol>${sorted.map(p => {
              const fp = finishingPlace(G, p.id);
              const place = fp ? (fp.tied ? '=' : '') + fp.place : '';
              // kept short so names have room; the question's label is in the tooltip
              const how = winIds.has(p.id) ? '🏆 Winner' : (out[p.id] != null ? 'Out Q' + (out[p.id] + 1) : '');
              const tip = out[p.id] != null ? `Out on question ${out[p.id] + 1}${qLabel(out[p.id]) ? ' (' + qLabel(out[p.id]) + ')' : ''}` : '';
              return `<li><span class="pl">${place}</span><span class="nm" title="${esc(p.name)}">${esc(p.name)}</span><span class="how ${winIds.has(p.id) ? 'ok' : 'muted'}" title="${esc(tip)}">${how}</span><span class="pts">${fmtPts(scores[p.id])}</span></li>`;
            }).join('')}</ol>
          </div>
          ${ghostsCard()}
          ${tallyCard()}
          ${dropOffHtml(out)}
        </div>
        <div class="row" style="justify-content:center;margin-top:20px"><button class="btn btn-ghost" data-act="new">Set up a new game</button></div>
      </div>`;
  }

  // After each round: everyone who went out on it.
  function naughtyHtml() {
    const gone = players.filter(p => G.out[p.id] === G.qIndex);
    if (!gone.length) return '';
    const shown = gone.slice(0, 60);
    return `<div class="list-card naughty"><h3>😈 Santa's Naughty List <span class="muted">· ${gone.length} went out this round</span></h3>
      <div class="lchips">${shown.map(p => `<span class="lchip">${esc(p.name)}</span>`).join('')}${gone.length > shown.length ? `<span class="muted">and ${gone.length - shown.length} more</span>` : ''}</div></div>`;
  }

  // Between rounds: the Ghosts of Christmas Past on the left, last round's awards (and who went
  // out) in the middle, and Santa's Nice List on the right, both ranked by speed points.
  function scoreboardHtml() {
    const nice = niceBoard(G), ghosts = ghostBoard(G);
    const prevQ = G.qIndex - 1;
    const last = (G.history || []).find(h => h.q === prevQ);
    const gone = prevQ >= 0 ? players.filter(p => G.out[p.id] === prevQ) : [];
    const MAX = 10;
    return `<div class="scoreboard">
      <div class="list-card ghosts"><h3>👻 Ghosts of Christmas Past <span class="muted">· ${ghosts.length}</span></h3>
        ${ghosts.length ? boardRows(ghosts, MAX) : '<p class="muted">Nobody is out yet. Players who go out keep answering here for points.</p>'}</div>
      <div class="list-card sb-mid">
        <h3>${prevQ >= 0 ? `🏆 Question ${prevQ + 1} awards` : '🏆 Awards'}</h3>
        ${last && last.awards.length ? awardsHtml(last.awards, 'stack') : `<p class="muted">${prevQ >= 0 ? 'No awards last round.' : 'Awards appear after each round.'}</p>`}
        ${gone.length ? `<div class="sb-naughty"><b>😈 Naughty List:</b> ${gone.slice(0, 12).map(p => esc(p.name)).join(', ')}${gone.length > 12 ? ` and ${gone.length - 12} more` : ''}</div>` : ''}
      </div>
      <div class="list-card nice"><h3>😇 Santa's Nice List <span class="muted">· ${nice.length} still in</span></h3>
        ${boardRows(nice, MAX)}</div>
    </div>`;
  }

  // How often each round award was won, and by whom.
  function tallyCard() {
    const t = awardTally(G);
    if (!t.length) return '';
    return `<div class="card tally"><h3>🏆 Award stats</h3><ul>${t.map(r => {
      const A = AWARDS[r.k];
      return `<li><span class="ti">${A.icon}</span><span class="tt"><b>${esc(A.title)}</b><span class="muted">${r.top.map(x => `${esc(x.name)}${x.n > 1 ? ' ×' + x.n : ''}`).join(', ')}</span></span></li>`;
    }).join('')}</ul></div>`;
  }

  function ghostsCard() {
    const ghosts = ghostBoard(G);
    if (!ghosts.length) return '';
    return `<div class="card standings ghosts-final"><h3>👻 Ghosts of Christmas Past <span class="muted" style="font-size:13px;font-weight:600">· points while in, plus points as a ghost</span></h3>
      <ol>${ghosts.map((g, k) => `<li><span class="pl">${k + 1}</span><span class="nm" title="${esc(g.name)}">${esc(g.name)}</span><span class="how muted" title="Out on question ${g.outQ + 1}">Out Q${g.outQ + 1}</span><span class="pts">${fmtPts(g.pts)}</span></li>`).join('')}</ol></div>`;
  }

  const qLabel = i => (gameQs[i] && gameQs[i].label) || '';

  // How many went out at each question, and how many were left after it.
  function dropOffHtml(out) {
    const reached = Math.max(0, G.qIndex + 1);
    if (!reached || !players.length) return '';
    const perQ = Array.from({ length: reached }, (_, i) => Object.values(out).filter(v => v === i).length);
    const max = Math.max(1, ...perQ);
    let left = players.length;
    const rows = perQ.map((n, i) => {
      left -= n;
      const lab = qLabel(i);
      const tip = `Question ${i + 1}${lab ? ' (' + lab + ')' : ''}: ${n} went out, ${left} left`;
      return `<div class="drop-row" title="${esc(tip)}">
        <span class="dq">Q${i + 1}${lab ? ` <span class="muted">${esc(lab)}</span>` : ''}</span>
        <span class="dbar"><i style="width:${(n / max * 100).toFixed(1)}%"></i></span>
        <span class="dn">${n ? n + ' out' : '–'}</span>
        <span class="dl muted">${left} left</span>
      </div>`;
    }).join('');
    const worst = perQ.indexOf(Math.max(...perQ));
    const headline = perQ[worst]
      ? `<p class="muted" style="margin:0 0 10px">Toughest: question ${worst + 1}${qLabel(worst) ? ' (' + esc(qLabel(worst)) + ')' : ''}, which knocked out ${perQ[worst]} of ${players.length - perQ.slice(0, worst).reduce((a, b) => a + b, 0)}</p>` : '';
    return `<div class="card dropoff"><h3>Drop-off by question</h3>${headline}<div class="drop-list">${rows}</div></div>`;
  }

  // timer + auto-lock
  function tick() {
    if (!G || G.phase !== 'question') { document.body.classList.remove('hurry'); return; }
    const ms = G.endsAt - Date.now();
    const el = document.getElementById('timer');
    const s = Math.max(0, Math.ceil(ms / 1000));
    const lvl = countdownLevel(s, G.duration);
    hostSounds(G.qIndex, s, lvl, G.duration);
    if (el) {
      el.firstElementChild.textContent = s;
      el.style.setProperty('--p', Math.max(0, Math.min(1, ms / (G.duration * 1000))).toFixed(3));
      if (el.dataset.lvl !== lvl) {
        // only change the class when the stage changes, so the pulse doesn't restart every tick
        el.className = 'timer ' + lvl;
        el.dataset.lvl = lvl;
      }
      document.body.classList.toggle('hurry', lvl === 'crit');
    } else {
      document.body.classList.remove('hurry');
    }
    // a second of grace for phones that saw the question a moment late
    if (ms < -1000) lock();
  }

  boot();
})();
