// Data layer. Two interchangeable back ends with the same methods:
//   - Firebase Firestore (real games: phones anywhere)
//   - Demo (localStorage: tabs in one browser, for rehearsing)
//
// Data shape:
//   games/{CODE}                 the game state the host writes; every player watches it
//   games/{CODE}/players/{id}    one doc per player: name + their latest answer
// The correct answers are never stored here until the host reveals them.
(function () {
  const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error('Failed to load ' + src));
      document.head.appendChild(s);
    });
  }

  async function firebaseStore(cfg) {
    await loadScript(FB + 'firebase-app-compat.js');
    await Promise.all([loadScript(FB + 'firebase-auth-compat.js'), loadScript(FB + 'firebase-firestore-compat.js')]);
    firebase.initializeApp(cfg);
    const cred = await firebase.auth().signInAnonymously();
    const db = firebase.firestore();
    const gameRef = c => db.collection('games').doc(c);
    const playersRef = c => gameRef(c).collection('players');
    const report = onErr => e => { console.error(e); if (onErr) onErr(e); };
    return {
      mode: 'firebase',
      uid: cred.user.uid,
      watchGame: (c, cb, onErr) => gameRef(c).onSnapshot(s => cb(s.exists ? s.data() : null), report(onErr)),
      getGame: async c => { const s = await gameRef(c).get(); return s.exists ? s.data() : null; },
      createGame: (c, data) => gameRef(c).set(data),
      updateGame: (c, patch) => gameRef(c).update(patch),
      watchPlayers: (c, cb, onErr) => playersRef(c).onSnapshot(qs => cb(qs.docs.map(d => ({ id: d.id, ...d.data() }))), report(onErr)),
      getPlayer: async (c, id) => { const s = await playersRef(c).doc(id).get(); return s.exists ? { id, ...s.data() } : null; },
      setPlayer: (c, id, data) => playersRef(c).doc(id).set(data),
      setPlayers: (c, list) => Promise.all(list.map(p => playersRef(c).doc(p.id).set(p.data))),
      updatePlayer: (c, id, patch) => playersRef(c).doc(id).update(patch),
      deletePlayer: (c, id) => playersRef(c).doc(id).delete(),
    };
  }

  function demoStore() {
    let uid = sessionStorage.getItem('lots-demo-uid'); // one identity per tab
    if (!uid) { uid = 'u' + rid(); sessionStorage.setItem('lots-demo-uid', uid); }
    const gk = c => `lots:g:${c}`;
    const pp = c => `lots:p:${c}:`;
    const pk = (c, id) => pp(c) + id;
    const listeners = new Set();
    const notify = key => listeners.forEach(f => f(key));
    window.addEventListener('storage', e => notify(e.key));
    const read = k => { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; };
    const write = (k, v) => { localStorage.setItem(k, JSON.stringify(v)); notify(k); };
    const remove = k => { localStorage.removeItem(k); notify(k); };
    const sub = (match, fire) => {
      const f = k => { if (k === null || match(k)) fire(); };
      listeners.add(f);
      setTimeout(fire, 0);
      return () => listeners.delete(f);
    };
    const listPlayers = c => {
      const out = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(pp(c))) out.push({ id: k.slice(pp(c).length), ...read(k) });
      }
      return out;
    };
    return {
      mode: 'demo',
      uid,
      watchGame: (c, cb) => sub(k => k === gk(c), () => cb(read(gk(c)))),
      getGame: async c => read(gk(c)),
      createGame: async (c, d) => write(gk(c), d),
      updateGame: async (c, p) => write(gk(c), { ...read(gk(c)), ...p }),
      watchPlayers: (c, cb) => {
        let t = null;
        const fire = () => { clearTimeout(t); t = setTimeout(() => cb(listPlayers(c)), 40); };
        return sub(k => k.startsWith(pp(c)), fire);
      },
      getPlayer: async (c, id) => { const d = read(pk(c, id)); return d ? { id, ...d } : null; },
      setPlayer: async (c, id, d) => write(pk(c, id), d),
      setPlayers: async (c, list) => list.forEach(p => write(pk(c, p.id), p.data)),
      updatePlayer: async (c, id, p) => {
        const g = read(gk(c));
        // mimic the Firestore rules: answers only count while the question is open
        if ('answer' in p && (!g || g.phase !== 'question')) throw new Error('Answers are locked');
        write(pk(c, id), { ...read(pk(c, id)), ...p });
      },
      deletePlayer: async (c, id) => remove(pk(c, id)),
    };
  }

  window.Store = {
    // add ?demo to the address to rehearse in one browser without touching Firebase
    forcedDemo: new URLSearchParams(location.search).has('demo'),
    init() {
      const cfg = window.FIREBASE_CONFIG;
      return cfg && cfg.projectId && !this.forcedDemo ? firebaseStore(cfg) : Promise.resolve(demoStore());
    },
  };
})();
