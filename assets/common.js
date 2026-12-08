// Shared helpers for the host and player pages.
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
    const [q, a, b, c, d, ans, label] = cells;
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
    questions.push({ q, opts, ans: A, label: label || '' });
  });
  return { questions, errors };
}

function csvField(s) {
  s = String(s == null ? '' : s);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function toCSV(qs) {
  const lines = ['question,A,B,C,D,answer,label'];
  qs.forEach(q => lines.push([q.q, ...q.opts, q.ans, q.label || ''].map(csvField).join(',')));
  return lines.join('\n');
}

const SAMPLE_CSV = `question,A,B,C,D,answer,label
Which of these is the odd one out?,Square,Triangle,Circle,Pentagon,C,90%
Which word can be made using all the letters of HEART?,EARTH,HEATER,THEIR,TREAT,A,80%
"What comes next: 2, 4, 8, 16, ...?",20,24,32,30,C,70%
How many months of the year have 28 days?,1,2,6,12,D,60%
"In a race, you overtake the person in second place. What position are you in now?",First,Second,Third,Last,B,50%
"A bat and a ball cost £1.10 in total. The bat costs £1 more than the ball. How much is the ball?",10p,5p,1p,15p,B,40%
"If 5 machines take 5 minutes to make 5 widgets, how long would 100 machines take to make 100 widgets?",5 minutes,100 minutes,20 minutes,1 minute,A,30%
"What letter comes next: O, T, T, F, F, S, S, ...?",E,N,T,S,A,20%
"Mary's father has five daughters: Nana, Nene, Nini and Nono. What is the fifth daughter called?",Nunu,Mary,Nina,Nanu,B,10%
"A patch of lily pads doubles in size every day. It covers the whole lake on day 48. On which day did it cover half the lake?",Day 24,Day 47,Day 46,Day 12,B,5%
"If you write out every whole number from 1 to 100, how many times do you write the digit 9?",10,11,19,20,D,1%`;
