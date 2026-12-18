// Shared helpers for the host and player pages.

// Which release of the game this page is running (the ?v= on the script tag).
const APP_VERSION = (function () {
  try { return new URL(document.currentScript.src).searchParams.get('v') || ''; } catch (e) { return ''; }
})();
const LETTERS = ['A', 'B', 'C', 'D'];
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function makeCode() {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O, they look like 1 and 0
  let s = '';
  for (let i = 0; i < 4; i++) s += a[Math.floor(Math.random() * a.length)];
  return s;
}

function rid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

function toast(msg, kind) {
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = msg;
  t.className = 'toast show ' + (kind || '');
  clearTimeout(t._h);
  t._h = setTimeout(() => { t.className = 'toast'; }, 4000);
}

function friendlyError(e) {
  const m = (e && (e.code || e.message)) || String(e);
  if (/operation-not-allowed|admin-restricted/i.test(m)) return 'Anonymous sign-in is switched off in Firebase. In the Firebase console go to Authentication → Sign-in method and enable "Anonymous".';
  if (/permission-denied|insufficient permissions/i.test(m)) return 'Firebase refused that. Check you have published firestore.rules (Firestore → Rules → Publish).';
  if (/Failed to load/i.test(m)) return 'Could not load Firebase. Check your internet connection.';
  return (e && e.message) || m;
}

// Countdown urgency stages, shared by the big screen and the phones:
// calm → gentle pulse → red flashing → frantic.
function countdownLevel(s, duration) {
  if (s <= 0) return 'done';
  if (s <= 3) return 'crit';
  if (s <= 5) return 'danger';
  if (s <= Math.min(10, Math.ceil(duration / 2))) return 'warn';
  return '';
}

// Finishing places: winners first, then whoever lasted longest. Players who went out on the
// same question share a place. Returns { place, tied } for one player id, or null.
function finishingPlace(G, id) {
  const out = G.out || {}, win = new Set(G.winnerIds || []);
  if (win.has(id)) return { place: 1, tied: win.size > 1 };
  if (out[id] == null) return null;
  let better = win.size, tied = 0;
  for (const [pid, q] of Object.entries(out)) {
    if (win.has(pid)) continue;
    if (q > out[id]) better++;
    else if (q === out[id]) tied++;
  }
  return { place: better + 1, tied: tied > 1 };
}

// ---- Speed points and round awards ------------------------------------------

// ---- Prizes ------------------------------------------------------------------

// Final order: winners first, then whoever lasted longest, then speed points.
function leaderboard(G) {
  const names = G.names || {}, out = G.out || {}, scores = G.scores || {}, kicked = G.kicked || {};
  const win = new Set(G.winnerIds || []);
  const lasted = id => out[id] == null ? Infinity : out[id];
  return Object.keys(names).filter(id => !kicked[id]).sort((a, b) =>
    (win.has(b) - win.has(a)) || (lasted(b) - lasted(a)) || ((scores[b] || 0) - (scores[a] || 0)));
}

// Elf of the Year: most Santa's Little Helper awards (fastest right answer in a round). A tie,
// or nobody winning it twice, goes to whoever had the fastest winning answer. People in `skip`
// already have a prize; if every helper has one, it goes to the fastest right answer of the rest.
function elfOfTheYear(G, skip) {
  const names = G.names || {}, kicked = G.kicked || {}, n = {}, best = {};
  const ok = id => id && names[id] && !kicked[id] && !skip.has(id);
  (G.history || []).forEach(h => h.awards.forEach(a => {
    if ((a.k !== 'helper' && a.k !== 'star') || !ok(a.id)) return;
    n[a.id] = (n[a.id] || 0) + 1;
    if (a.ms != null && (best[a.id] == null || a.ms < best[a.id])) best[a.id] = a.ms;
  }));
  const ids = Object.keys(n).sort((a, b) => n[b] - n[a] || (best[a] ?? 1e9) - (best[b] ?? 1e9));
  if (ids.length) {
    const id = ids[0];
    return { k: 'elf', id, name: names[id], n: n[id], ms: best[id], onTime: n[id] < 2 || (ids[1] && n[ids[1]] === n[id]) };
  }
  const fast = Object.entries(G.bestMs || {}).filter(([id]) => ok(id)).sort((a, b) => a[1] - b[1])[0];
  return fast ? { k: 'elf', id: fast[0], name: names[fast[0]], n: 0, ms: fast[1] } : null;
}

// The three prizes, in the order they're announced (the biggest last). Nobody wins two:
// Last Elf Standing is decided first, then Ghost of the Game, then Elf of the Year.
function prizes(G) {
  const names = G.names || {}, scores = G.scores || {}, taken = new Set();
  const lastId = leaderboard(G)[0];
  let last = null, ghost = null;
  if (lastId) {
    const win = G.winnerIds || [];
    last = { k: 'lastelf', id: lastId, name: names[lastId], pts: scores[lastId] || 0, joint: win.length > 1 ? win.length : 0, none: !win.length };
    taken.add(lastId);
  }
  const g = ghostBoard(G).find(x => !taken.has(x.id) && x.pts > 0);
  if (g) { ghost = { k: 'ghostgame', id: g.id, name: g.name, pts: g.pts }; taken.add(g.id); }
  const elf = elfOfTheYear(G, taken);
  return [elf, ghost, last].filter(Boolean);
}

// Prize cards. The first `shown` are revealed; the rest wait face down.
function prizesHtml(G, cls, me, shown) {
  const list = prizes(G);
  if (!list.length) return '';
  return `<div class="prizes ${cls || ''}">${list.map((a, k) => {
    const A = AWARDS[a.k] || {};
    if (k >= shown) return `<div class="prize facedown"><div class="pz-icon">${A.icon}</div><div class="pz-title">${esc(A.title)}</div><div class="pz-name">🥁</div><div class="pz-detail">${esc(A.desc)}</div></div>`;
    const mine = me && a.id === me;
    return `<div class="prize prize-${a.k}${mine ? ' mine' : ''}"><div class="pz-icon">${A.icon}</div><div class="pz-title">${esc(A.title)}</div>
      <div class="pz-name">${esc(a.name)}</div><div class="pz-detail">${esc(prizeDetail(a))}</div>${mine ? '<div class="pz-you">That\'s you! 🎉</div>' : ''}</div>`;
  }).join('')}</div>`;
}

function prizeDetail(a) {
  if (a.k === 'elf') return !a.n ? `Fastest right answer of the game · ${(a.ms / 1000).toFixed(1)}s`
    : `Santa's Little Helper ${a.n} time${a.n === 1 ? '' : 's'}${a.ms != null ? ` · fastest ${(a.ms / 1000).toFixed(1)}s` : ''}${a.onTime ? ' (decided on fastest time)' : ''}`;
  if (a.k === 'ghostgame') return `${fmtPts(a.pts)} points while in and as a ghost`;
  if (a.k === 'lastelf') return a.none ? `Nobody made it to the end, so top of the leaderboard · ${fmtPts(a.pts)} points`
    : a.joint ? `One of ${a.joint} joint winners, with the most points · ${fmtPts(a.pts)}` : `The last one standing · ${fmtPts(a.pts)} points`;
  return '';
}

// How often each round award was won, and by whom, for the results screen.
function awardTally(G) {
  const names = G.names || {}, by = {};
  (G.history || []).forEach(h => h.awards.forEach(a => {
    const ids = a.ids || (a.id ? [a.id] : []);
    if (!ids.length) return;
    const k = a.k === 'star' ? 'helper' : a.k;
    by[k] = by[k] || {};
    ids.forEach(id => { if (names[id]) by[k][id] = (by[k][id] || 0) + 1; });
  }));
  const order = ['helper', 'grinch', 'ghost', 'miracle', 'soclose', 'photo', 'shopper', 'flipper', 'sleepy'];
  return order.filter(k => by[k]).map(k => ({
    k, top: Object.entries(by[k]).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, n]) => ({ id, name: names[id], n })),
  }));
}

// The other end-of-game awards. Each one is left out if nobody really earned it.
function finalAwards(G) {
  const names = G.names || {}, scores = G.scores || {}, list = [];
  const has = id => id && names[id];
  const most = counts => Object.entries(counts).filter(([id]) => has(id)).sort((a, b) => b[1] - a[1])[0];
  const top = most(scores);
  if (top) list.push({ k: 'top', id: top[0], name: names[top[0]], pts: top[1] });
  const tally = keys => {
    const n = {};
    (G.history || []).forEach(h => h.awards.forEach(a => { if (keys.includes(a.k) && a.id) n[a.id] = (n[a.id] || 0) + 1; }));
    return most(n);
  };
  const grinch = tally(['grinch']);
  if (grinch && grinch[1] >= 2) list.push({ k: 'grinchyear', id: grinch[0], name: names[grinch[0]], n: grinch[1] });
  const flip = most(G.changes || {});
  if (flip && flip[1] >= 3) list.push({ k: 'indecisive', id: flip[0], name: names[flip[0]], n: flip[1] });
  // Slow and Steady: of those who lasted longest (the winners, or whoever went out last), the slowest on average
  const out = G.out || {};
  let longest = (G.winnerIds || []).slice();
  if (!longest.length) { const last = Math.max(-1, ...Object.values(out)); longest = Object.keys(out).filter(id => out[id] === last); }
  const avg = id => (G.timeN || {})[id] ? G.timeSum[id] / G.timeN[id] : null;
  const slow = longest.filter(id => has(id) && avg(id) != null).sort((a, b) => avg(b) - avg(a))[0];
  if (slow && longest.length >= 2) list.push({ k: 'slow', id: slow, name: names[slow], ms: avg(slow) });
  if (G.firstOut && has(G.firstOut.id)) list.push({ k: 'snowflake', ...G.firstOut, name: names[G.firstOut.id] });
  return list;
}

// A right answer is worth 500 to 1000 points: the faster it was locked in, the more.
function speedPoints(ms, durationMs) {
  const f = Math.max(0, Math.min(1, ms / durationMs));
  return 500 + Math.round(500 * (1 - f));
}

const AWARDS = {
  star: { icon: '⭐', title: 'Christmas Star', desc: 'The only one to get it right' },
  helper: { icon: '🎅', title: "Santa's Little Helper", desc: 'Fastest right answer' },
  grinch: { icon: '💚', title: 'The Grinch', desc: 'Fastest wrong answer' },
  shopper: { icon: '🛍️', title: 'Last-Minute Shopper', desc: 'Right, with the least time to spare' },
  flipper: { icon: '🔄', title: 'Indecisive Elf', desc: 'Changed their answer the most' },
  sleepy: { icon: '😴', title: 'Asleep by the Fire', desc: "Didn't answer in time" },
  ghost: { icon: '👻', title: 'Ghost of the Round', desc: 'Fastest right answer from a ghost' },
  miracle: { icon: '🎁', title: 'Christmas Miracle', desc: 'Switched from wrong to right just in time' },
  soclose: { icon: '💔', title: 'So Close', desc: 'Had the right answer, then changed it' },
  flock: { icon: '🐑', title: 'Follow the Flock', desc: 'The most popular wrong answer' },
  photo: { icon: '📸', title: 'Photo Finish', desc: 'Right answers a split second apart' },
  // end of game
  top: { icon: '🏅', title: 'Top Scorer', desc: 'Most speed points' },
  lastelf: { icon: '👑', title: 'Last Elf Standing', desc: 'Lasted the longest' },
  elf: { icon: '🧝', title: 'Elf of the Year', desc: 'The fastest elf at the North Pole' },
  ghostgame: { icon: '👻', title: 'Ghost of the Game', desc: 'Top of the Ghosts of Christmas Past' },
  grinchyear: { icon: '💚', title: 'Grinch of the Year', desc: 'Most Grinch awards' },
  indecisive: { icon: '🔄', title: 'Most Indecisive', desc: 'Most answer changes all game' },
  slow: { icon: '🐢', title: 'Slow and Steady', desc: 'Lasted the longest, with the slowest answers' },
  snowflake: { icon: '❄️', title: 'First Snowflake to Melt', desc: 'The first one out' },
};

// What the award was for, e.g. "2.4s" or "4 changes".
function awardDetail(a) {
  if (a.k === 'flipper' || a.k === 'indecisive') return `${a.n} changes`;
  if (a.k === 'top' || a.k === 'ghostgame') return `${fmtPts(a.pts)} points`;
  if (a.k === 'elf' || a.k === 'grinchyear') return `${a.n} times`;
  if (a.k === 'miracle' || a.k === 'soclose') return `${a.from} → ${a.to}`;
  if (a.k === 'flock') return a.opt ? `“${a.opt}”` : '';
  if (a.k === 'photo') return `${(a.gap / 1000).toFixed(2)}s apart`;
  if (a.k === 'slow') return `${(a.ms / 1000).toFixed(1)}s average`;
  if (a.k === 'snowflake') return `question ${a.q + 1}${a.ms != null ? ', ' + (a.ms / 1000).toFixed(1) + 's' : ''}`;
  if (a.k === 'sleepy') return a.more ? `and ${a.more} other${a.more === 1 ? '' : 's'}` : '';
  return a.ms != null ? (a.ms / 1000).toFixed(1) + 's' : '';
}

// Ghosts of Christmas Past: players who are out but play on for points, best first.
function ghostBoard(G) {
  const names = G.names || {}, out = G.out || {}, scores = G.scores || {}, kicked = G.kicked || {};
  const win = new Set(G.winnerIds || []);
  return Object.keys(out).filter(id => names[id] && !kicked[id] && !win.has(id))
    .map(id => ({ id, name: names[id], pts: scores[id] || 0, outQ: out[id] }))
    .sort((a, b) => b.pts - a.pts || b.outQ - a.outQ);
}

// Santa's Nice List: everyone still in, ranked by speed points.
function niceBoard(G) {
  const names = G.names || {}, out = G.out || {}, scores = G.scores || {}, kicked = G.kicked || {};
  return Object.keys(names).filter(id => out[id] == null && !kicked[id])
    .map(id => ({ id, name: names[id], pts: scores[id] || 0 }))
    .sort((a, b) => b.pts - a.pts);
}

// Ranked rows for a board. Equal points share a place. `me` is highlighted; `max` rows are shown,
// plus `me` underneath if they are further down.
function boardRows(list, max, me) {
  let rank = 0;
  const rows = list.map((g, k) => {
    if (k === 0 || g.pts !== list[k - 1].pts) rank = k + 1;
    return { ...g, rank };
  });
  const row = g => `<li class="${g.id === me ? 'me' : ''}"><span class="pl">${g.rank}</span><span class="nm">${esc(g.name)}</span><span class="pts">${fmtPts(g.pts)}</span></li>`;
  const shown = rows.slice(0, max);
  const mine = me ? rows.findIndex(g => g.id === me) : -1;
  return `<ol class="gboard">${shown.map(row).join('')}${mine >= max ? '<li class="gap">⋯</li>' + row(rows[mine]) : ''}</ol>`
    + (list.length > max && mine < max ? `<div class="muted gmore">and ${list.length - max} more</div>` : '');
}

// Award cards, for the big screen, phones and the presenter view.
// `me` (a player id) outlines that player's own awards.
function awardsHtml(list, cls, me) {
  if (!list || !list.length) return '';
  return `<div class="awards ${cls || ''}">${list.map(a => {
    const A = AWARDS[a.k] || {};
    const d = awardDetail(a);
    const mine = me && (a.id === me || (a.ids || []).includes(me));
    return `<div class="award award-${a.k}${mine ? ' mine' : ''}"><span class="aw-icon">${A.icon}</span><span class="aw-body">
      <span class="aw-title">${esc(A.title)}</span><b class="aw-name">${esc(a.name)}</b>${d ? `<span class="aw-detail">${esc(d)}</span>` : ''}</span></div>`;
  }).join('')}</div>`;
}

const fmtPts = n => Math.round(n || 0).toLocaleString('en-GB');

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

// How far the winner(s) got, for the game-over screens.
function runText(G, out) {
  const ids = G.winnerIds || [];
  if (!ids.length) return '';
  const wentOut = ids.map(id => out[id]).find(v => v != null);
  if (wentOut != null) return `Made it to question ${wentOut + 1} of ${G.total}`;
  if (G.qIndex >= G.total - 1) return ids.length > 1 ? `Answered all ${G.total} questions` : `Answered all ${G.total} questions. A perfect run! 🔥`;
  return `Game ended after question ${G.qIndex + 1} of ${G.total}`;
}

// ---- Questions: CSV / TSV (pasted from Excel or Sheets) --------------------

function parseDelimited(text, delim) {
  const rows = [];
  let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"' && f.trim() === '') { q = true; f = ''; }
    else if (c === delim) { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); rows.push(row); row = []; f = '';
    } else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim() !== ''));
}

function parseQuestions(text) {
  text = (text || '').replace(/^﻿/, '');
  const first = text.split(/\r?\n/)[0] || '';
  const n = ch => first.split(ch).length;
  const delim = n('\t') > n(',') ? '\t' : (n(';') > n(',') ? ';' : ',');
  const rows = parseDelimited(text, delim);
  const questions = [], errors = [];
  rows.forEach((r, idx) => {
    const cells = r.map(s => s.trim());
    if (idx === 0 && /^question/i.test(cells[0])) return; // header row
    const [q, a, b, c, d, ans, label, secs, image] = cells;
    const line = idx + 1;
    if (!q) { errors.push(`Row ${line}: missing the question`); return; }
    const opts = [a, b, c, d];
    if (opts.some(o => !o)) { errors.push(`Row ${line}: needs four answers (A, B, C and D)`); return; }
    let A = (ans || '').toUpperCase().replace(/[).:\s]+$/, '');
    if (/^[1-4]$/.test(A)) A = LETTERS[+A - 1];
    if (!LETTERS.includes(A)) {
      const k = opts.findIndex(o => o.toLowerCase() === (ans || '').toLowerCase());
      if (k >= 0) A = LETTERS[k];
    }
    if (!LETTERS.includes(A)) { errors.push(`Row ${line}: the correct answer should be A, B, C or D (got "${ans || ''}")`); return; }
    const n = parseInt(secs, 10);
    if (secs && !(n >= 5 && n <= 300)) { errors.push(`Row ${line}: seconds should be a number from 5 to 300 (got "${secs}")`); return; }
    questions.push({ q, opts, ans: A, label: label || '', secs: n || 0, image: image || '' });
  });
  return { questions, errors };
}

function csvField(s) {
  s = String(s == null ? '' : s);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function toCSV(qs) {
  const lines = ['question,A,B,C,D,answer,label,seconds,image'];
  qs.forEach(q => lines.push([q.q, ...q.opts, q.ans, q.label || '', q.secs || '', q.image || ''].map(csvField).join(',')));
  return lines.join('\n');
}

const SAMPLE_CSV = `question,A,B,C,D,answer,label
"What comes next: 🎄 🎅 🎄 🎅 🎄 ...?",🎄,🎅,⛄,🎁,B,90%
Which of these is an anagram of CAROL?,CORAL,CLEAR,ORACLE,COLLAR,A,80%
"If Christmas Day falls on a Wednesday, what day is New Year's Day?",Tuesday,Wednesday,Thursday,Friday,B,70%
"On the third day of Christmas: three French hens, two turtle doves and a partridge in a pear tree. How many birds is that?",3,6,9,12,B,60%
"A snowman is made of 3 snowballs. Each is half the height of the one below, and the bottom one is 80cm. How tall is the snowman?",160cm,120cm,140cm,240cm,C,50%
"One elf wraps 6 presents in 3 minutes. How long would 3 elves take to wrap 6 presents?",1 minute,3 minutes,6 minutes,9 minutes,A,40%
"How many days are there after Christmas Day up to and including New Year's Eve?",5,6,7,8,B,30%
"Santa visits houses numbered 1 to 50. How many of the house numbers contain the digit 4?",5,10,14,15,C,20%
"A mince pie and a cracker cost £1.20 together. The mince pie costs £1 more than the cracker. How much is the cracker?",20p,10p,5p,2p,B,10%
"Writing the dates 1 to 25 December as numbers, how many times do you write the digit 2?",7,8,9,10,C,5%
"In The Twelve Days of Christmas, how many gifts are given in total across all twelve days?",78,144,364,365,C,1%`;

// ---- Falling snow (sits behind everything; off for people who prefer less motion) ----
(function snow() {
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = document.createElement('canvas');
  c.id = 'snow';
  c.setAttribute('aria-hidden', 'true');
  document.body.prepend(c);
  const ctx = c.getContext('2d');
  let W = 0, H = 0;
  const resize = () => {
    const d = Math.min(2, window.devicePixelRatio || 1);
    W = innerWidth; H = innerHeight;
    c.width = W * d; c.height = H * d;
    ctx.setTransform(d, 0, 0, d, 0, 0);
  };
  resize();
  addEventListener('resize', resize);
  const flakes = Array.from({ length: Math.round(Math.min(140, W * H / 11000)) }, () => ({
    x: Math.random() * W, y: Math.random() * H, r: 1 + Math.random() * 2.6, s: .3 + Math.random() * .9, w: Math.random() * 6.28,
  }));
  let last = performance.now();
  (function frame(t) {
    const dt = Math.min(50, t - last) / 16; last = t;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.beginPath();
    for (const p of flakes) {
      p.y += p.s * dt; p.w += .01 * dt; p.x += Math.sin(p.w) * .4 * dt;
      if (p.y > H + 5) { p.y = -5; p.x = Math.random() * W; }
      ctx.moveTo(p.x + p.r, p.y); ctx.arc(p.x, p.y, p.r, 0, 6.283);
    }
    ctx.fill();
    requestAnimationFrame(frame);
  })(last);
})();
