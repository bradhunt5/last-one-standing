// Sound for the game, synthesised with the Web Audio API (no audio files to load):
//   Sfx   - countdown effects (sleigh bells, ticks, beeps, buzzer)
//   Music - music-box arrangements of public-domain carols for the big screen
// Browsers only allow sound after someone clicks or taps, so call Sfx.unlock() from a click handler.
(function () {
  let ctx = null, sfxOut = null, musicOut = null, noiseBuf = null;

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      sfxOut = ctx.createGain(); sfxOut.gain.value = 0.7; sfxOut.connect(ctx.destination);
      musicOut = ctx.createGain(); musicOut.gain.value = 0; musicOut.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {});
    return ctx;
  }

  // iPhones mute web audio while the silent switch is on. Two ways round it:
  //  - newer iOS: ask for a "playback" audio session
  //  - older iOS: keep a silent <audio> element looping, which switches the session for us
  let keepAlive = null;
  function silentWavUrl() {
    const n = 4000, b = new Uint8Array(44 + n), v = new DataView(b.buffer);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
    w(36, 'data'); v.setUint32(40, n, true); b.fill(128, 44);
    return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
  }
  function playThroughSilentSwitch() {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* not supported */ }
    if (!/iPhone|iPad|iPod/.test(navigator.userAgent) && !(navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent))) return;
    try {
      if (!keepAlive) {
        keepAlive = new Audio(silentWavUrl());
        keepAlive.loop = true;
        keepAlive.setAttribute('playsinline', '');
      }
      if (keepAlive.paused) keepAlive.play().catch(() => {});
    } catch (e) { /* ignore */ }
  }
  // when the page comes back to the front, wake the sound up again
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && ctx && sfxOn) ensure();
  });
  const running = () => ctx && ctx.state === 'running';

  // a note with a quick attack and an exponential fade
  function tone(freq, at, dur, { type = 'sine', vol = 0.3, endFreq = null, attack = 0.004, out = sfxOut } = {}) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, at + dur);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g); g.connect(out);
    o.start(at); o.stop(at + dur + 0.05);
  }

  // a filtered burst of noise: clock ticks and sleigh-bell shimmer
  function burst(at, dur, { freq = 2500, q = 2, vol = 0.25 } = {}) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf;
    f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    s.connect(f); f.connect(g); g.connect(sfxOut);
    s.start(at, Math.random() * 0.3); s.stop(at + dur + 0.02);
  }

  // ---------------- countdown effects ----------------
  let sfxOn = true;
  function sfxTime() {
    if (!sfxOn) return null;
    ensure();
    return running() ? ctx.currentTime + 0.01 : null;
  }

  const Sfx = {
    get enabled() { return sfxOn; },
    setEnabled(v) { sfxOn = !!v; },
    unlock() { ensure(); if (sfxOn) playThroughSilentSwitch(); },

    // sleigh bells + a bright chime when a question appears
    start() {
      const t = sfxTime(); if (t == null) return;
      for (let i = 0; i < 9; i++) {
        const at = t + i * 0.07 + Math.random() * 0.02;
        burst(at, 0.09, { freq: 7000 + Math.random() * 2500, q: 6, vol: 0.18 });
        tone(2600 + Math.random() * 900, at, 0.18, { vol: 0.03 });
      }
      tone(1568, t + 0.05, 0.9, { vol: 0.12, type: 'triangle' });
      tone(2093, t + 0.18, 0.9, { vol: 0.1, type: 'triangle' });
    },

    // one call per second; louder, higher and busier as the stage escalates
    tick(s, level) {
      const t = sfxTime(); if (t == null) return;
      if (level === 'crit') {
        const f = { 3: 1046, 2: 1245, 1: 1480 }[s] || 1046;
        tone(f, t, 0.14, { type: 'square', vol: 0.16 });
        tone(f, t + 0.25, 0.14, { type: 'square', vol: 0.16 });
        tone(f * 1.06, t + 0.5, 0.14, { type: 'square', vol: 0.18 });
        tone(f * 1.06, t + 0.75, 0.14, { type: 'square', vol: 0.18 });
      } else if (level === 'danger') {
        tone(880, t, 0.16, { type: 'square', vol: 0.13 });
        tone(880, t + 0.5, 0.16, { type: 'square', vol: 0.11 });
      } else if (level === 'warn') {
        burst(t, 0.04, { freq: s % 2 ? 2400 : 1900, q: 3, vol: 0.35 });
        tone(660, t, 0.12, { type: 'triangle', vol: 0.12 });
      } else {
        burst(t, 0.035, { freq: s % 2 ? 2600 : 2000, q: 3, vol: 0.28 }); // gentle tick-tock
      }
    },

    // time's up: a low buzzer
    timeUp() {
      const t = sfxTime(); if (t == null) return;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 1400; lp.connect(sfxOut);
      [110, 116.5, 220].forEach(f => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sawtooth'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.16, t + 0.02);
        g.gain.setValueAtTime(0.16, t + 0.55);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
        o.connect(g); g.connect(lp);
        o.start(t); o.stop(t + 0.85);
      });
    },

    // a short "ding" to confirm sound is on
    ding() {
      const t = sfxTime(); if (t == null) return;
      tone(1318, t, 0.5, { type: 'triangle', vol: 0.15 });
      tone(1976, t + 0.09, 0.6, { type: 'triangle', vol: 0.12 });
    },
  };

  // ---------------- background music ----------------
  // Traditional carols (all public domain), written out as [note, beats]. 'r' is a rest.
  const SONGS = [
    { // Jingle Bells (chorus)
      bpm: 150,
      melody: [
        ['B4', 1], ['B4', 1], ['B4', 2], ['B4', 1], ['B4', 1], ['B4', 2], ['B4', 1], ['D5', 1], ['G4', 1.5], ['A4', .5], ['B4', 4],
        ['C5', 1], ['C5', 1], ['C5', 1.5], ['C5', .5], ['C5', 1], ['B4', 1], ['B4', 1], ['B4', .5], ['B4', .5], ['B4', 1], ['A4', 1], ['A4', 1], ['B4', 1], ['A4', 2], ['D5', 2],
        ['B4', 1], ['B4', 1], ['B4', 2], ['B4', 1], ['B4', 1], ['B4', 2], ['B4', 1], ['D5', 1], ['G4', 1.5], ['A4', .5], ['B4', 4],
        ['C5', 1], ['C5', 1], ['C5', 1.5], ['C5', .5], ['C5', 1], ['B4', 1], ['B4', 1], ['B4', .5], ['B4', .5], ['D5', 1], ['D5', 1], ['C5', 1], ['A4', 1], ['G4', 4],
      ],
      bass: [
        ['G3', 4], ['G3', 4], ['G3', 4], ['G3', 4], ['C3', 4], ['G3', 4], ['A3', 4], ['D3', 4],
        ['G3', 4], ['G3', 4], ['G3', 4], ['G3', 4], ['C3', 4], ['G3', 4], ['D3', 4], ['G3', 4],
      ],
    },
    { // We Wish You a Merry Christmas (3/4)
      bpm: 160,
      melody: [
        ['D4', 1],
        ['G4', 1], ['G4', .5], ['A4', .5], ['G4', .5], ['F#4', .5], ['E4', 1], ['E4', 1], ['E4', 1],
        ['A4', 1], ['A4', .5], ['B4', .5], ['A4', .5], ['G4', .5], ['F#4', 1], ['D4', 1], ['D4', 1],
        ['B4', 1], ['B4', .5], ['C5', .5], ['B4', .5], ['A4', .5], ['G4', 1], ['E4', 1], ['D4', .5], ['D4', .5],
        ['E4', 1], ['A4', 1], ['F#4', 1], ['G4', 3],
      ],
      bass: [
        ['r', 1],
        ['G3', 3], ['C3', 3], ['A3', 3], ['D3', 3], ['B2', 3], ['C3', 3], ['D3', 3], ['G3', 3],
      ],
    },
    { // Deck the Halls (first line, twice)
      bpm: 132,
      melody: [
        ['D5', 1.5], ['C5', .5], ['B4', 1], ['A4', 1], ['G4', 1], ['A4', 1], ['B4', 1], ['G4', 1],
        ['A4', .5], ['B4', .5], ['C5', .5], ['A4', .5], ['B4', 1.5], ['A4', .5], ['G4', 1], ['F#4', 1], ['G4', 2],
        ['D5', 1.5], ['C5', .5], ['B4', 1], ['A4', 1], ['G4', 1], ['A4', 1], ['B4', 1], ['G4', 1],
        ['A4', .5], ['B4', .5], ['C5', .5], ['A4', .5], ['B4', 1.5], ['A4', .5], ['G4', 1], ['F#4', 1], ['G4', 2],
      ],
      bass: [['G3', 4], ['G3', 4], ['D3', 4], ['G3', 4], ['G3', 4], ['G3', 4], ['D3', 4], ['G3', 4]],
    },
  ];

  function hz(n) {
    const m = /^([A-G])(#|b)?(\d)$/.exec(n);
    const semi = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
    return 440 * Math.pow(2, (12 * (+m[3] + 1) + semi - 69) / 12);
  }
  const COMPILED = SONGS.map(song => {
    const ev = [];
    for (const part of ['melody', 'bass']) {
      let b = 0;
      for (const [n, d] of song[part]) { if (n !== 'r') ev.push({ b, f: hz(n), d, bass: part === 'bass' }); b += d; }
    }
    ev.sort((x, y) => x.b - y.b);
    return { ev, len: song.melody.reduce((a, [, d]) => a + d, 0), spb: 60 / song.bpm };
  });

  let musicOn = true, wantPlaying = false, playing = false;
  let songIdx = Math.floor(Math.random() * COMPILED.length), evIdx = 0, songStart = 0, timer = null;
  const MUSIC_VOL = 0.55;

  function playNote(e, at, spb) {
    const len = e.d * spb;
    if (e.bass) {
      tone(e.f, at, Math.max(0.3, len * 0.95), { vol: 0.09, attack: 0.02, out: musicOut });
    } else {
      // music box: a soft triangle with a sine overtone, ringing on a little
      tone(e.f, at, Math.min(1.4, len * 1.8 + 0.25), { type: 'triangle', vol: 0.1, out: musicOut });
      tone(e.f * 2, at, Math.min(0.6, len + 0.1), { vol: 0.025, out: musicOut });
    }
  }

  function schedule() {
    if (!playing || !running()) return;
    let song = COMPILED[songIdx];
    const horizon = ctx.currentTime + 0.4;
    while (evIdx < song.ev.length && songStart + song.ev[evIdx].b * song.spb < horizon) {
      const e = song.ev[evIdx++];
      playNote(e, Math.max(ctx.currentTime, songStart + e.b * song.spb), song.spb);
    }
    // move on to the next carol after a two-beat pause
    if (evIdx >= song.ev.length && ctx.currentTime > songStart + song.len * song.spb - 0.2) {
      songStart += (song.len + 2) * song.spb;
      songIdx = (songIdx + 1) % COMPILED.length;
      evIdx = 0;
    }
  }

  function startPlaying() {
    if (playing || !running()) return;
    playing = true;
    // each time the music comes back, start a fresh carol
    songIdx = (songIdx + 1) % COMPILED.length;
    evIdx = 0;
    songStart = ctx.currentTime + 0.3;
    musicOut.gain.cancelScheduledValues(ctx.currentTime);
    musicOut.gain.setValueAtTime(musicOut.gain.value, ctx.currentTime);
    musicOut.gain.linearRampToValueAtTime(MUSIC_VOL, ctx.currentTime + 1.2);
    clearInterval(timer);
    timer = setInterval(schedule, 100);
    schedule();
  }

  function stopPlaying() {
    if (!playing) return;
    playing = false;
    clearInterval(timer); timer = null;
    // fade out; notes already queued fade with it
    musicOut.gain.cancelScheduledValues(ctx.currentTime);
    musicOut.gain.setValueAtTime(musicOut.gain.value, ctx.currentTime);
    musicOut.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.9);
  }

  function sync() {
    if (musicOn && wantPlaying) { ensure(); if (running()) startPlaying(); }
    else if (ctx) stopPlaying();
  }

  const Music = {
    get enabled() { return musicOn; },
    setEnabled(v) { musicOn = !!v; sync(); },
    // true while music should be playing (lobby, between questions); false during countdowns
    setWanted(v) { wantPlaying = !!v; sync(); },
    // call from a click: sound can start now
    kick() { ensure(); setTimeout(sync, 50); },
  };

  window.Sfx = Sfx;
  window.Music = Music;
})();

// Plays the right effect as a countdown moves on. Call it on every timer tick;
// it only makes a sound when the displayed second changes.
function countdownSounds() {
  let last = null; // "question:second" last heard
  return function (qIndex, s, level, duration) {
    const key = qIndex + ':' + s;
    if (key === last) return;
    const newQuestion = !last || last.split(':')[0] !== String(qIndex);
    last = key;
    if (newQuestion && s >= duration - 1) Sfx.start();
    else if (s > 0) Sfx.tick(s, level);
    else Sfx.timeUp();
  };
}
