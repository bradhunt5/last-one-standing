// Presenter view: a private window for the host, on the same computer as the host screen.
// It shows the question and answer before players can see them, and can press the host's
// big button. It talks to the host window with BroadcastChannel, so nothing extra goes online.
(function () {
  'use strict';
  const app = document.getElementById('app');
  const chan = 'BroadcastChannel' in window ? new BroadcastChannel('lots-control') : null;
  let S = null; // latest state from the host window

  const STATUS = {
    lobby: ['Lobby', 'Players are joining. Press Start game when everyone is in.'],
    reading: ['📣 Read it out', "Players can't see this question yet."],
    question: ['⏱ Clock running', 'Players can see the question and answer now.'],
    locked: ['🔒 Answers locked', 'Reveal the answer when you are ready.'],
    reveal: ['✅ Revealed', 'Everyone can see the answer.'],
    over: ['🏁 Game over', ''],
  };

  function render() {
    if (!chan) {
      app.innerHTML = `<div class="center-screen"><h2>This browser can't link windows</h2><p class="muted">Try Chrome, Edge, Safari or Firefox.</p></div>`;
      return;
    }
    if (!S || !S.G) {
      app.innerHTML = `<div class="center-screen"><div class="spinner"></div>
        <p class="muted">Waiting for the host screen…<br>Keep the host page open in this same browser.</p></div>`;
      return;
    }
    const G = S.G, i = G.qIndex;
    const [status, hint] = STATUS[G.phase] || ['', ''];
    // in the lobby, preview the first question so you're ready to go
    const q = G.phase === 'lobby' ? S.first : S.q;
    let body = '';
    if (G.phase === 'over') {
      const names = G.winners || [];
      body = `<div class="pv-q"><div class="upper muted">${names.length > 1 ? 'Joint winners' : names.length ? 'Winner' : 'No winner'}</div>
        <h1>${names.length ? names.slice(0, 6).map(esc).join(' &amp; ') + (names.length > 6 ? ` and ${names.length - 6} more` : '') : 'Nobody made it to the end'}</h1>
        <div class="upper muted" style="margin-top:18px">Prize winners (only you can see the ones not revealed yet)</div>
        ${prizesHtml(G, 'pv-prizes', null, 99)}</div>`;
    } else if (q) {
      const ansIdx = LETTERS.indexOf(q.ans);
      body = `<div class="pv-q">
        <div class="pv-meta">
          <span class="upper muted">${G.phase === 'lobby' ? 'First question' : `Question ${i + 1} of ${G.total}`}</span>
          ${q.label ? `<span class="pill strong">${esc(q.label)}</span>` : ''}
          ${q.secs || G.duration ? `<span class="pill">${q.secs || G.baseDuration || G.duration}s</span>` : ''}
        </div>
        <h1>${esc(q.q)}</h1>
        ${q.image ? `<img class="pv-img" src="${esc(q.image)}" alt="Picture for this question">` : ''}
        <div class="pv-opts">${LETTERS.map((L, k) => `
          <div class="pv-opt ${k === ansIdx ? 'right' : ''}"><span class="letter opt-${L}">${L}</span><span>${esc(q.opts[k])}</span>${k === ansIdx ? '<b class="pv-tick">✓ Answer</b>' : ''}</div>`).join('')}
        </div>
      </div>`;
    }
    const counts = G.phase === 'question' || G.phase === 'locked'
      ? `<span class="pill">${S.answered} of ${S.alive} answered</span>` : `<span class="pill">${S.alive} still in</span>`;
    app.innerHTML = `
      <div class="pv wrap">
        <header class="pv-top">
          <div><div class="logo small"><i aria-hidden="true">🎄</i>PRESENTER</div>
            <div class="muted" style="font-size:13px;margin-top:4px">Only you can see this window · Room ${esc(S.code)}</div></div>
          <div class="pv-pills">${counts}${G.phase === 'question' ? '<span class="pill strong" id="pvtime"></span>' : ''}</div>
        </header>
        <div class="pv-status"><b>${status}</b> <span class="muted">${hint}</span></div>
        ${body}
        ${G.phase === 'reveal' ? awardsHtml(G.awards, 'pv-awards') : ''}
        <footer class="pv-foot">
          ${S.primary ? `<button class="btn btn-primary btn-xl btn-block" id="act">${esc(S.primary.label)}</button>
            <p class="muted" style="text-align:center;margin-top:8px;font-size:13px">Space bar works here too</p>` : ''}
        </footer>
      </div>`;
    tick();
  }

  function tick() {
    const el = document.getElementById('pvtime');
    if (!el || !S || !S.G || S.G.phase !== 'question') return;
    el.textContent = '⏱ ' + Math.max(0, Math.ceil((S.G.endsAt - Date.now()) / 1000)) + 's left';
  }

  function press() {
    if (!S || !S.primary) return;
    const act = S.primary.act;
    if (act === 'lock' && S.answered === 0 && !confirm('Nobody has answered yet. Lock answers anyway?\n\nAnyone who has not answered will be out.')) return;
    chan.postMessage({ type: 'act', act, code: S.code });
  }

  if (chan) {
    chan.onmessage = e => {
      const m = e.data || {};
      if (m.type === 'state') { S = m; render(); }
    };
    chan.postMessage({ type: 'hello' }); // ask the host window for the current state
  }
  app.addEventListener('click', e => { if (e.target.closest('#act')) press(); });
  document.addEventListener('keydown', e => {
    if ((e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') && !e.target.closest('button, input, textarea')) { e.preventDefault(); press(); }
  });
  setInterval(tick, 250);
  render();
})();
