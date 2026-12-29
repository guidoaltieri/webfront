'use strict';
/* WebFrontline – audio sintetizzato con Web Audio (nessun file esterno): armi, esplosioni, interfaccia,
   annunci vocali in italiano (sintesi vocale del browser) e due brani originali in stile scheda FM anni '90.
   Le melodie sono scritte da zero (nessuna melodia esistente). */
const SFX = (() => {
  let ac = null, master = null, sfxBus = null, musBus = null, noiseBuf = null, unlocked = false;
  const vol = { sfx: 0.8, music: 0.45, voice: 1 };
  function unlock() {
    try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch (e) { /* ignora */ }
    init();
    if (!ac) return;
    if (ac.state !== 'running') ac.resume().catch(() => {});
    if (!unlocked) { unlocked = true; try { const b = ac.createBuffer(1, 1, 22050), s = ac.createBufferSource(); s.buffer = b; s.connect(ac.destination); s.start(0); } catch (e) { /* ignora */ } }
  }
  function init() {
    if (ac) return;
    try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    master = ac.createGain(); master.gain.value = 1; master.connect(ac.destination);
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4; comp.connect(master);
    sfxBus = ac.createGain(); sfxBus.gain.value = vol.sfx * 0.7; sfxBus.connect(comp);
    musBus = ac.createGain(); musBus.gain.value = vol.music; musBus.connect(master);
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  function setVolume(k, v) {
    vol[k] = v;
    if (!ac) return;
    if (k === 'sfx') sfxBus.gain.value = v * 0.7;
    if (k === 'music') musBus.gain.value = v;
  }

  function noise(t, dur, freq, q, v, type = 'bandpass', sweep) {
    const s = ac.createBufferSource(); s.buffer = noiseBuf;
    const f = ac.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur);
    const g = ac.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(sfxBus); s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
  }
  function tone(t, freq, dur, v, type = 'sine', slide, out = sfxBus) {
    const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    const g = ac.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
  }
  const last = new Map();
  function play(name, v = 1) {
    if (!ac || ac.state !== 'running' || v <= 0.02) return;
    const now = ac.currentTime;
    const l = last.get(name) || [0, 0];
    if (now - l[0] < 0.045) { if (l[1] >= 2) return; l[1]++; } else { l[0] = now; l[1] = 0; }
    last.set(name, l);
    const t = now + 0.005;
    switch (name) {
      case 'rifle': noise(t, 0.07, 2400, 0.8, 0.35 * v, 'highpass'); noise(t, 0.05, 600, 1, 0.2 * v); break;
      case 'mg': for (let i = 0; i < 3; i++) { noise(t + i * 0.06, 0.04, 2000, 0.8, 0.28 * v, 'highpass'); noise(t + i * 0.06, 0.04, 500, 1, 0.15 * v); } break;
      case 'sniper': noise(t, 0.12, 3000, 0.6, 0.5 * v, 'highpass'); tone(t, 900, 0.15, 0.08 * v, 'triangle', 300); break;
      case 'rocket': noise(t, 0.35, 600, 2, 0.35 * v, 'bandpass', 2800); break;
      case 'launch': noise(t, 1.1, 200, 1.5, 0.5 * v, 'bandpass', 1500); tone(t, 90, 0.9, 0.2 * v, 'sawtooth', 60); break;
      case 'cannonS': noise(t, 0.18, 900, 0.7, 0.45 * v, 'lowpass'); tone(t, 160, 0.12, 0.35 * v, 'sine', 60); break;
      case 'cannon': noise(t, 0.25, 700, 0.7, 0.55 * v, 'lowpass'); tone(t, 120, 0.18, 0.45 * v, 'sine', 45); break;
      case 'cannonB': noise(t, 0.35, 500, 0.7, 0.65 * v, 'lowpass'); tone(t, 90, 0.25, 0.55 * v, 'sine', 35); break;
      case 'arty': noise(t, 0.4, 400, 0.6, 0.6 * v, 'lowpass'); tone(t, 70, 0.35, 0.5 * v, 'sine', 30); break;
      case 'flak': for (let i = 0; i < 2; i++) { noise(t + i * 0.07, 0.06, 1500, 1, 0.35 * v); tone(t + i * 0.07, 300, 0.05, 0.15 * v, 'square', 120); } break;
      case 'flame': noise(t, 0.45, 900, 0.5, 0.35 * v, 'lowpass', 400); noise(t, 0.4, 3000, 0.5, 0.08 * v, 'highpass'); break;
      case 'zap': {
        const o = ac.createOscillator(); o.type = 'sawtooth'; const g = ac.createGain();
        for (let i = 0; i < 10; i++) o.frequency.setValueAtTime(200 + Math.random() * 1800, t + i * 0.025);
        g.gain.setValueAtTime(0.25 * v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
        o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + 0.32); noise(t, 0.3, 5000, 0.5, 0.2 * v, 'highpass');
        break;
      }
      case 'whistle': tone(t, 1400, 0.5, 0.08 * v, 'sine', 400); break;
      case 'torp': noise(t, 0.5, 300, 3, 0.3 * v, 'bandpass', 150); break;
      case 'splash': noise(t, 0.4, 1200, 0.5, 0.3 * v, 'lowpass', 300); break;
      case 'bark': tone(t, 500, 0.08, 0.25 * v, 'square', 300); tone(t + 0.12, 520, 0.08, 0.25 * v, 'square', 280); break;
      case 'yelp': tone(t, 900, 0.18, 0.15 * v, 'square', 500); break;
      case 'scream': tone(t, 620 + Math.random() * 200, 0.28, 0.06 * v, 'sawtooth', 300); break;
      case 'squish': noise(t, 0.12, 400, 1, 0.25 * v, 'lowpass'); break;
      case 'hit': noise(t, 0.12, 1200, 0.6, 0.3 * v, 'lowpass'); break;
      case 'boom': noise(t, 0.5, 600, 0.6, 0.6 * v, 'lowpass', 120); tone(t, 90, 0.4, 0.4 * v, 'sine', 30); break;
      case 'boomB': noise(t, 1.0, 500, 0.5, 0.8 * v, 'lowpass', 80); tone(t, 70, 0.8, 0.6 * v, 'sine', 25); noise(t + 0.05, 0.6, 2000, 0.5, 0.15 * v, 'bandpass', 300); break;
      case 'nuke': noise(t, 4, 300, 0.5, 1.0, 'lowpass', 40); tone(t, 50, 3.5, 0.9, 'sine', 20); noise(t, 2.5, 1500, 0.4, 0.3, 'bandpass', 200); break;
      case 'place': tone(t, 140, 0.15, 0.5, 'sine', 60); noise(t, 0.2, 400, 0.8, 0.4, 'lowpass'); break;
      case 'cash': tone(t, 1320, 0.08, 0.15, 'square'); tone(t + 0.07, 1760, 0.12, 0.15, 'square'); break;
      case 'click': tone(t, 1000, 0.04, 0.12, 'square', 700); break;
      case 'tab': tone(t, 700, 0.03, 0.08, 'triangle'); break;
      case 'deny': tone(t, 220, 0.15, 0.15, 'square', 160); break;
      case 'crate': tone(t, 660, 0.1, 0.15, 'triangle'); tone(t + 0.1, 990, 0.18, 0.15, 'triangle'); break;
      case 'capture': tone(t, 440, 0.12, 0.15, 'square'); tone(t + 0.12, 660, 0.2, 0.15, 'square'); break;
      case 'tele': tone(t, 200, 0.8, 0.25, 'sine', 2400); noise(t, 0.8, 3000, 2, 0.15, 'bandpass', 8000); break;
      case 'shield': tone(t, 110, 1.2, 0.3, 'sawtooth', 220); break;
      case 'jet': noise(t, 2.2, 800, 0.8, 0.3, 'bandpass', 2500); break;
      case 'c4': for (let i = 0; i < 3; i++) tone(t + i * 0.25, 1800, 0.06, 0.15, 'square'); break;
      case 'radio': tone(t, 1200, 0.05, 0.06, 'square'); tone(t + 0.06, 1600, 0.05, 0.06, 'square'); break;
    }
  }
  // suono con posizione: più piano se lontano dalla telecamera
  function at(name, x, y) {
    if (x === undefined || typeof Renderer === 'undefined') return play(name, 1);
    const c = Renderer.cam, cx = c.x + c.w / 2, cy = c.y + c.h / 2, p = Renderer.toS ? Renderer.toS(x, y) : { x, y };
    const d = Math.hypot(p.x - cx, p.y - cy), r = Math.max(c.w, c.h) * 0.75;
    play(name, Math.max(0, 1 - d / r) * 0.9 + (d < r ? 0.1 : 0));
  }

  /* ---------- annunci vocali ---------- */
  const SAY = {
    bldReady: 'Costruzione completata', unitReady: 'Unità pronta', lowPower: 'Energia insufficiente', funds: 'Crediti insufficienti',
    baseAttack: 'La base è sotto attacco', unitAttack: 'Unità sotto attacco', silos: 'Servono silos', stolen: 'Crediti rubati',
    nukeLaunch: 'Lancio di missile rilevato', win: 'Missione compiuta', lose: 'Missione fallita', placeNo: 'Impossibile costruire qui',
    captured: 'Edificio catturato', lostB: 'Edificio perso', reinf: 'Rinforzi arrivati', select: 'Scegli il bersaglio',
  };
  let voice = null, sayLast = new Map();
  function pickVoice() {
    if (!('speechSynthesis' in window)) return null;
    const vs = speechSynthesis.getVoices();
    const L = I18n.lang, of = v => v.lang.slice(0, 2).toLowerCase() === L;
    return vs.find(v => of(v) && /female|donna|alice|elsa|federica|samantha|joana|monica|mónica/i.test(v.name)) || vs.find(of) || null;
  }
  function say(key, extra) {
    const txt = I18n.text(extra || SAY[key] || key);
    const now = performance.now();
    if (now - (sayLast.get(txt) || -1e9) < 4000) return;
    sayLast.set(txt, now);
    if (ac && ac.state === 'running') play('radio');
    if (!vol.voice || !('speechSynthesis' in window)) return;
    try {
      if (!voice) voice = pickVoice();
      if (speechSynthesis.pending || speechSynthesis.speaking) { if (key !== 'baseAttack' && key !== 'nukeLaunch') return; speechSynthesis.cancel(); }
      const u = new SpeechSynthesisUtterance(txt);
      u.lang = I18n.locale(); if (voice) u.voice = voice; u.rate = 1.08; u.pitch = 0.9; u.volume = vol.voice;
      setTimeout(() => speechSynthesis.speak(u), 90);
    } catch (e) { /* ignora */ }
  }
  if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = () => { voice = pickVoice(); };

  /* ---------- musica FM ---------- */
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);
  function fm(freq, t, dur, v, ratio, idx, idx2, dk, out, wave = 'sine', vib = 0) {
    const car = ac.createOscillator(); car.type = wave; car.frequency.setValueAtTime(freq, t);
    const mod = ac.createOscillator(); mod.frequency.setValueAtTime(freq * ratio, t);
    const mg = ac.createGain(); mg.gain.setValueAtTime(freq * idx, t); mg.gain.exponentialRampToValueAtTime(Math.max(freq * idx2, 0.01), t + dk);
    mod.connect(mg); mg.connect(car.frequency);
    if (vib) { const lfo = ac.createOscillator(); lfo.frequency.value = 5.5; const lg = ac.createGain(); lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(freq * vib, t + 0.3); lfo.connect(lg); lg.connect(car.frequency); lfo.start(t); lfo.stop(t + dur + 0.15); }
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.008);
    g.gain.exponentialRampToValueAtTime(v * 0.6, t + Math.min(dur, 0.2)); g.gain.setValueAtTime(v * 0.6, t + Math.max(dur - 0.02, 0.02));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.1);
    car.connect(g); g.connect(out); car.start(t); mod.start(t); car.stop(t + dur + 0.15); mod.stop(t + dur + 0.15);
  }
  function drum(kind, t, out) {
    if (kind === 'k') {
      const o = ac.createOscillator(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.12);
      const g = ac.createGain(); g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.22); return;
    }
    const s = ac.createBufferSource(); s.buffer = noiseBuf;
    const f = ac.createBiquadFilter(); f.type = kind === 's' ? 'bandpass' : 'highpass'; f.frequency.value = kind === 's' ? 1500 : kind === 'c' ? 4500 : 7500; f.Q.value = 0.6;
    const g = ac.createGain(), d = { s: 0.18, h: 0.03, o: 0.1, c: 1.2, t: 0.25 }[kind] || 0.1, v = { s: 0.5, h: 0.14, o: 0.14, c: 0.2, t: 0.35 }[kind] || 0.2;
    if (kind === 't') { f.type = 'lowpass'; f.frequency.value = 400; }
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
    s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random()); s.stop(t + d + 0.02);
    if (kind === 's') { const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.value = 180; const g2 = ac.createGain(); g2.gain.setValueAtTime(0.25, t); g2.gain.exponentialRampToValueAtTime(0.001, t + 0.09); o.connect(g2); g2.connect(out); o.start(t); o.stop(t + 0.1); }
  }
  const SONGS = {
    // menù: re minore, 96 bpm, atmosfera da sala operativa
    menu: {
      bpm: 96, vol: 0.32,
      lead: [
        [[0, 62, 6], [6, 65, 2], [8, 69, 8]], [[0, 67, 4], [4, 65, 4], [8, 64, 8]],
        [[0, 65, 6], [6, 62, 2], [8, 70, 8]], [[0, 69, 4], [4, 67, 2], [6, 65, 2], [8, 67, 8]],
        [[0, 72, 6], [6, 70, 2], [8, 69, 4], [12, 67, 4]], [[0, 65, 4], [4, 67, 4], [8, 69, 8]],
        [[0, 74, 6], [6, 72, 2], [8, 70, 4], [12, 69, 4]], [[0, 67, 4], [4, 64, 4], [8, 62, 8]],
      ],
      ch: { Dm: [38, [62, 65, 69]], Bb: [34, [62, 65, 70]], C: [36, [60, 64, 67]], Am: [33, [60, 64, 69]], Gm: [31, [62, 67, 70]], F: [29, [60, 65, 69]], A: [33, [61, 64, 69]] },
      harm: ['Dm', 'Dm', 'Bb', 'C', 'Dm', 'Dm', 'Gm', 'A', 'F', 'C', 'Dm', 'Dm', 'Bb', 'C', 'Gm', 'A'],
      step(bar, st, t, out, [bass, notes], lead) {
        if (st === 0 || st === 10) drum('k', t, out);
        if (st === 8) drum('s', t, out);
        if (st % 4 === 2) drum('h', t, out);
        if (st === 0 && bar % 4 === 0) drum('c', t, out);
        if (st % 4 === 0) fm(hz(bass), t, this.S * 3, 0.32, 1, 3, 0.8, 0.15, out);
        if (st % 8 === 0) for (const m of notes) fm(hz(m - 12), t, this.S * 7.5, 0.04, 1, 0.8, 0.3, 0.4, out);
        for (const [m, len] of lead) { fm(hz(m), t, this.S * len * 0.95, 0.12, 1, 2.6, 0.9, 0.3, out, 'sine', len >= 6 ? 0.01 : 0); fm(hz(m + 7), t, this.S * len * 0.9, 0.025, 2, 1, 0.4, 0.3, out); }
      },
    },
    // battaglia: mi minore, 132 bpm, basso a sedicesimi e rullante in levare
    battle: {
      bpm: 132, vol: 0.26,
      lead: [
        [[0, 64, 2], [2, 64, 1], [3, 67, 1], [4, 71, 4], [8, 69, 2], [10, 67, 2], [12, 66, 4]],
        [[0, 67, 2], [2, 66, 2], [4, 64, 8], [12, 59, 4]],
        [[0, 60, 2], [2, 64, 2], [4, 67, 4], [8, 72, 4], [12, 71, 4]],
        [[0, 69, 4], [4, 66, 4], [8, 62, 4], [12, 66, 4]],
        [[0, 76, 2], [2, 74, 2], [4, 71, 4], [8, 74, 2], [10, 71, 2], [12, 67, 4]],
        [[0, 69, 2], [2, 67, 2], [4, 64, 4], [8, 67, 4], [12, 71, 4]],
        [[0, 72, 4], [4, 71, 2], [6, 69, 2], [8, 67, 4], [12, 64, 4]],
        [[0, 63, 4], [4, 66, 4], [8, 71, 8]],
      ],
      ch: { Em: [28, [52, 55, 59]], C: [24, [52, 55, 60]], D: [26, [54, 57, 62]], B: [23, [51, 54, 59]], Am: [33, [52, 57, 60]], G: [31, [55, 59, 62]] },
      harm: ['Em', 'Em', 'C', 'D', 'Em', 'Em', 'C', 'B', 'Em', 'G', 'C', 'D', 'Am', 'Em', 'C', 'B'],
      step(bar, st, t, out, [bass, notes], lead) {
        if (st % 4 === 0 || st === 14) drum('k', t, out);
        if (st === 4 || st === 12) drum('s', t, out);
        if (st % 2 === 1) drum('h', t, out);
        if (bar % 8 === 7 && st >= 12) drum('t', t, out);
        fm(hz(bass + (st % 8 === 6 ? 12 : 0)), t, this.S * 0.9, 0.22, 1, 5, 1.2, 0.06, out);
        if (st === 0 || st === 6 || st === 12) for (const m of notes) fm(hz(m), t, this.S * 1.5, 0.045, 3, 2, 0.6, 0.08, out, 'square');
        for (const [m, len] of lead) fm(hz(m + 12), t, this.S * len * 0.85, 0.07, 1, 3.5, 1.4, 0.12, out, 'sine', len >= 4 ? 0.012 : 0);
      },
    },
  };
  for (const k in SONGS) SONGS[k].S = 60 / SONGS[k].bpm / 4;
  let mus = null;
  function musicStart(name) {
    const song = SONGS[name], bus = ac.createGain();
    bus.gain.setValueAtTime(0.0001, ac.currentTime); bus.gain.exponentialRampToValueAtTime(song.vol, ac.currentTime + 1.5);
    bus.connect(musBus);
    const me = mus = { name, song, bus, n: 0, next: ac.currentTime + 0.1 };
    me.timer = setInterval(() => {
      if (mus !== me) return;
      while (me.next < ac.currentTime + 0.15) {
        const S = song, bars = S.lead.length, bar = Math.floor(me.n / 16) % bars, st = me.n % 16;
        const ch = S.ch[S.harm[(Math.floor(me.n / 16) % S.harm.length)]];
        S.step(bar, st, me.next, bus, ch, S.lead[bar].filter(x => x[0] === st).map(x => [x[1], x[2]]));
        me.n++; me.next += S.S;
      }
    }, 25);
  }
  function musicStop() {
    const m = mus; mus = null; const t = ac.currentTime;
    m.bus.gain.cancelScheduledValues(t); m.bus.gain.setValueAtTime(Math.max(m.bus.gain.value, 0.0001), t); m.bus.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
    setTimeout(() => { clearInterval(m.timer); m.bus.disconnect(); }, 1000);
  }
  function music(name) {
    if (!ac || ac.state !== 'running') return;
    if (mus && mus.name !== name) musicStop();
    if (name && !mus && SONGS[name] && vol.music > 0) musicStart(name);
    if (mus && vol.music === 0) musicStop();
  }
  const state = () => (ac ? ac.state : 'assente');
  return { init, unlock, play, at, say, music, setVolume, vol, state, playing: () => (mus ? mus.name : null) };
})();
