// Sounds are synthesized with WebAudio, except the chase music and the skinwalker's scream (public/audio).
const SCARY_FROM = 5.5, SCARY_VOL = 1.25;
// the chase music is played slower than recorded, so it sounds deeper and heavier (0.8 = about 4 semitones down)
const MUSIC_RATE = 0.8; // where the loop of the bad part of the chase music starts, and how loud
// the stretches of scream.mp3 with no gap in them
const SCREAM_PARTS = [[0.6, 13.3], [15.2, 18.9], [20.6, 22.2]];
export class Sfx {
  constructor() {
    this.ctx = null;
    this.listener = { x: 0, y: 0, z: 0, yaw: 0 };
    this.musicOn = localStorage.getItem('swi-music') !== '0';
    this.intensity = 0;
  }
  get musicOn() { return this._musicOn; }
  set musicOn(v) { this._musicOn = v; try { localStorage.setItem('swi-music', v ? '1' : '0'); } catch { /* private mode */ } }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.7;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this._ambient();
    this._musicSetup();
  }

  setListener(x, y, z, yaw) { Object.assign(this.listener, { x, y, z, yaw }); }

  // returns an input node routed through distance gain + stereo pan
  _out(pos, ref = 30, vol = 1) {
    const c = this.ctx;
    const g = c.createGain();
    let dist = 0, pan = 0;
    if (pos) {
      const L = this.listener;
      const dx = pos[0] - L.x, dz = pos[2] - L.z;
      dist = Math.hypot(dx, pos[1] - L.y, dz);
      const h = Math.atan2(-dx, -dz);
      const rel = h - L.yaw;
      pan = -Math.sin(rel) * Math.min(1, dist / 4);
    }
    g.gain.value = vol / (1 + dist / ref);
    if (c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p); p.connect(this.master);
    } else g.connect(this.master);
    return { node: g, dist };
  }

  _noise(dur, when = 0) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.start(this.ctx.currentTime + when, Math.random(), dur + 0.05);
    return s;
  }

  _env(node, t0, a, peak, dur) {
    const g = node.gain;
    g.setValueAtTime(0.0001, t0);
    g.exponentialRampToValueAtTime(peak, t0 + a);
    g.exponentialRampToValueAtTime(0.0001, t0 + dur);
  }

  gunshot(pos) {
    if (!this.ctx) return;
    const c = this.ctx;
    const { node, dist } = this._out(pos, 60, 1.4);
    const delay = pos ? dist / 343 : 0;
    const t0 = c.currentTime + delay;
    const n = this._noise(1.2, delay);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 7000 / (1 + dist / 50);
    const e = c.createGain();
    this._env(e, t0, 0.002, 1, 0.9 + Math.min(1.2, dist / 150));
    n.connect(lp); lp.connect(e); e.connect(node);
    const o = c.createOscillator();
    o.frequency.setValueAtTime(110, t0);
    o.frequency.exponentialRampToValueAtTime(35, t0 + 0.35);
    const oe = c.createGain();
    this._env(oe, t0, 0.003, 1.2, 0.4);
    o.connect(oe); oe.connect(node);
    o.start(t0); o.stop(t0 + 0.5);
  }

  bolt() {
    if (!this.ctx) return;
    for (const [w, f] of [[0.0, 1800], [0.18, 1200], [0.45, 2200], [0.6, 1500]]) this._click(w, f, 0.25);
  }
  _click(when, freq, vol, pos) {
    const c = this.ctx, t0 = c.currentTime + when;
    const { node } = this._out(pos, 15, vol);
    const n = this._noise(0.05, when);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = 4;
    const e = c.createGain();
    this._env(e, t0, 0.001, 1, 0.05);
    n.connect(bp); bp.connect(e); e.connect(node);
  }

  trapSnap(pos) {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime;
    const { node } = this._out(pos, 20, 1.2);
    const n = this._noise(0.12);
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
    const e = c.createGain(); this._env(e, t0, 0.001, 1, 0.15);
    n.connect(hp); hp.connect(e); e.connect(node);
    for (const f of [1320, 1780, 2450]) {
      const o = c.createOscillator(); o.type = 'square'; o.frequency.value = f;
      const oe = c.createGain(); this._env(oe, t0, 0.001, 0.12, 0.35);
      o.connect(oe); oe.connect(node); o.start(t0); o.stop(t0 + 0.4);
    }
  }

  trapSet(pos) { if (this.ctx) { this._click(0, 900, 0.5, pos); this._click(0.12, 2600, 0.4, pos); } }

  scream(pos, long = true) {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime, dur = long ? 2.4 : 1.1;
    const { node } = this._out(pos, 70, 0.9);
    const shaper = c.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = i / 128 - 1; curve[i] = Math.tanh(x * 4); }
    shaper.curve = curve;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 0.8;
    const e = c.createGain(); this._env(e, t0, 0.05, 0.7, dur);
    shaper.connect(bp); bp.connect(e); e.connect(node);
    const lfo = c.createOscillator(); lfo.frequency.value = 9;
    const lg = c.createGain(); lg.gain.value = 40;
    lfo.connect(lg); lfo.start(t0); lfo.stop(t0 + dur);
    for (const det of [0, 7, -13, 19]) {
      const o = c.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(700 + det * 3, t0);
      o.frequency.linearRampToValueAtTime(1150 + det * 5, t0 + dur * 0.3);
      o.frequency.exponentialRampToValueAtTime(260 + det, t0 + dur);
      lg.connect(o.frequency);
      o.connect(shaper); o.start(t0); o.stop(t0 + dur);
    }
  }

  skinPhrase(text, pos) {
    // A low, layered voice: formant oscillators under a stretched browser voice.
    if (this.ctx) {
      const c = this.ctx, t0 = c.currentTime;
      const { node } = this._out(pos, 30, 0.72);
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 520; bp.Q.value = 1.8;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 920;
      const e = c.createGain(); this._env(e, t0, 0.12, 0.48, 4.8);
      lp.connect(bp); bp.connect(e); e.connect(node);
      for (const [freq, detune, type] of [[82, -11, 'sawtooth'], [123, 7, 'sawtooth'], [164, -19, 'triangle']]) {
        const o = c.createOscillator(); o.type = type;
        o.frequency.setValueAtTime(freq, t0);
        o.frequency.exponentialRampToValueAtTime(freq * 0.82, t0 + 4.6);
        o.detune.value = detune;
        const vib = c.createOscillator(); vib.frequency.value = 5.5 + Math.random() * 2;
        const vg = c.createGain(); vg.gain.value = 14;
        vib.connect(vg); vg.connect(o.frequency); vib.start(t0); vib.stop(t0 + 5);
        o.connect(lp); o.start(t0); o.stop(t0 + 5);
      }
      const n = this._noise(4.8);
      const ng = c.createGain(); ng.gain.value = 0.035;
      const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 160;
      n.connect(hp); hp.connect(ng); ng.connect(e);
    }
    // the spoken words carry no position of their own: they fade with distance, and far away only the drone is left
    const L = this.listener, dist = pos && L ? Math.hypot(pos[0] - L.x, pos[1] - L.y, pos[2] - L.z) : 0;
    const volume = 0.72 / (1 + dist / 45);
    if (dist > 150) return;
    if (window.ReactNativeWebView) { // the app's web view can't speak, the phone does it
      window.ReactNativeWebView.postMessage(JSON.stringify({ t: 'say', text, volume }));
    } else if ('speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'pt-BR'; u.pitch = 0.42; u.rate = 0.58; u.volume = volume;
      const voices = speechSynthesis.getVoices();
      u.voice = voices.find(v => v.lang?.toLower?.().startsWith('pt')) || voices.find(v => /male|daniel|diego|guy/i.test(v.name)) || null;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    }
  }

  // the breath it takes before it strikes
  snarl(pos, long) {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime, dur = long ? 0.75 : 0.38;
    const { node } = this._out(pos, 22, long ? 1 : 0.7);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 2.2;
    bp.frequency.setValueAtTime(260, t0); bp.frequency.exponentialRampToValueAtTime(long ? 1500 : 900, t0 + dur);
    const e = c.createGain(); this._env(e, t0, dur * 0.7, 0.9, dur);
    const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(48, t0); o.frequency.linearRampToValueAtTime(95, t0 + dur);
    const n = this._noise(dur), ng = c.createGain(); ng.gain.value = 0.8;
    o.connect(bp); n.connect(ng); ng.connect(bp); bp.connect(e); e.connect(node);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  agonizingSighting(pos) {
    if (!this.ctx) return;
    if (this.screamRecorded(pos, 3.4, 1.5)) return;
    this.scream(pos, true);
    const c = this.ctx, t0 = c.currentTime;
    const { node } = this._out(pos, 80, 1);
    const n = this._noise(1.8);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 4;
    const e = c.createGain(); this._env(e, t0, 0.015, 0.8, 1.8);
    n.connect(bp); bp.connect(e); e.connect(node);
  }

  growl(pos) {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime;
    const { node } = this._out(pos, 25, 1.0);
    const n = this._noise(1.6);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260; lp.Q.value = 6;
    const e = c.createGain(); this._env(e, t0, 0.2, 1.2, 1.6);
    const am = c.createOscillator(); am.frequency.value = 23;
    const ag = c.createGain(); ag.gain.value = 0.5;
    am.connect(ag); ag.connect(e.gain); am.start(t0); am.stop(t0 + 1.6);
    n.connect(lp); lp.connect(e); e.connect(node);
  }

  slash(pos) {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime;
    const { node } = this._out(pos, 15, 1.3);
    const n = this._noise(0.25);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3000, t0); bp.frequency.exponentialRampToValueAtTime(500, t0 + 0.2);
    const e = c.createGain(); this._env(e, t0, 0.005, 1, 0.25);
    n.connect(bp); bp.connect(e); e.connect(node);
  }

  hurt() {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime;
    const { node } = this._out(null, 1, 0.8);
    const o = c.createOscillator(); o.frequency.setValueAtTime(160, t0); o.frequency.exponentialRampToValueAtTime(60, t0 + 0.25);
    const e = c.createGain(); this._env(e, t0, 0.005, 1, 0.3);
    o.connect(e); e.connect(node); o.start(t0); o.stop(t0 + 0.35);
  }

  hitmarker(head) {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime;
    const { node } = this._out(null, 1, 0.35);
    const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = head ? 1900 : 1250;
    const e = c.createGain(); this._env(e, t0, 0.002, 1, 0.09);
    o.connect(e); e.connect(node); o.start(t0); o.stop(t0 + 0.12);
  }

  thud(pos) {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime;
    const { node } = this._out(pos, 20, 0.8);
    const o = c.createOscillator(); o.frequency.setValueAtTime(90, t0); o.frequency.exponentialRampToValueAtTime(40, t0 + 0.2);
    const e = c.createGain(); this._env(e, t0, 0.005, 1, 0.25);
    o.connect(e); e.connect(node); o.start(t0); o.stop(t0 + 0.3);
  }

  // a deer crying out when teeth close on its neck
  bleat(pos) {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime;
    const { node } = this._out(pos, 35, 0.6);
    const o = c.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(520, t0); o.frequency.linearRampToValueAtTime(760, t0 + 0.12); o.frequency.exponentialRampToValueAtTime(330, t0 + 0.6);
    const vib = c.createOscillator(), vg = c.createGain(); vib.frequency.value = 22; vg.gain.value = 45;
    vib.connect(vg); vg.connect(o.frequency); vib.start(t0); vib.stop(t0 + 0.65);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1300; bp.Q.value = 2;
    const e = c.createGain(); this._env(e, t0, 0.02, 0.8, 0.6);
    o.connect(bp); bp.connect(e); e.connect(node); o.start(t0); o.stop(t0 + 0.65);
  }

  // knife through meat
  chop(pos) {
    if (!this.ctx) return;
    const c = this.ctx;
    const { node } = this._out(pos, 12, 0.9);
    for (const w of [0, 0.45, 0.95]) {
      const t0 = c.currentTime + w, n = this._noise(0.2, w);
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.5;
      bp.frequency.setValueAtTime(1500, t0); bp.frequency.exponentialRampToValueAtTime(260, t0 + 0.16);
      const e = c.createGain(); this._env(e, t0, 0.006, 0.9, 0.2);
      n.connect(bp); bp.connect(e); e.connect(node);
    }
  }

  ropeCreak(pos) {
    if (!this.ctx) return;
    const c = this.ctx;
    const { node } = this._out(pos, 15, 0.5);
    for (let i = 0; i < 5; i++) {
      const t0 = c.currentTime + i * 0.42, o = c.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(70 + i * 9, t0); o.frequency.linearRampToValueAtTime(120 + i * 12, t0 + 0.3);
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900 + i * 120; bp.Q.value = 6;
      const e = c.createGain(); this._env(e, t0, 0.05, 0.9, 0.36);
      o.connect(bp); bp.connect(e); e.connect(node); o.start(t0); o.stop(t0 + 0.4);
    }
  }

  ropeSnap(pos) {
    if (!this.ctx) return;
    const c = this.ctx;
    const { node } = this._out(pos, 45, 1.3);
    for (const w of [0, 0.09, 0.2]) {
      const t0 = c.currentTime + w, n = this._noise(0.15, w);
      const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900 + w * 4000;
      const e = c.createGain(); this._env(e, t0, 0.001, 1, 0.14);
      n.connect(hp); hp.connect(e); e.connect(node);
    }
  }

  step(sprint) {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime;
    const { node } = this._out(null, 1, sprint ? 0.16 : 0.1);
    const n = this._noise(0.08);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 350 + Math.random() * 300; bp.Q.value = 1.2;
    const e = c.createGain(); this._env(e, t0, 0.005, 1, 0.08);
    n.connect(bp); bp.connect(e); e.connect(node);
  }

  heartbeat(vol = 0.6) {
    if (!this.ctx) return;
    const c = this.ctx;
    for (const w of [0, 0.22]) {
      const t0 = c.currentTime + w;
      const { node } = this._out(null, 1, vol * (w ? 0.7 : 1));
      const o = c.createOscillator(); o.frequency.setValueAtTime(62, t0); o.frequency.exponentialRampToValueAtTime(38, t0 + 0.14);
      const e = c.createGain(); this._env(e, t0, 0.01, 1, 0.16);
      o.connect(e); e.connect(node); o.start(t0); o.stop(t0 + 0.2);
    }
  }

  _ambient() {
    const c = this.ctx;
    const n = c.createBufferSource(); n.buffer = this.noise; n.loop = true;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    this.windGain = c.createGain(); this.windGain.gain.value = 0.05;
    const lfo = c.createOscillator(); lfo.frequency.value = 0.13;
    const lg = c.createGain(); lg.gain.value = 0.03;
    lfo.connect(lg); lg.connect(this.windGain.gain); lfo.start();
    n.connect(lp); lp.connect(this.windGain); this.windGain.connect(this.master); n.start();
    this.droneGain = c.createGain(); this.droneGain.gain.value = 0;
    for (const f of [55, 58.3, 82.4]) {
      const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.connect(this.droneGain); o.start();
    }
    this.droneGain.connect(this.master);
  }

  setNight(f) {
    if (!this.ctx) return;
    this.droneGain.gain.value = f * 0.06;
  }

  // ---------------------------------------------------------------- sieges
  bash(pos, kind, f = 0, broke = false) {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime;
    const { node } = this._out(pos, 30, 1.3 + f * 0.6);
    // the impact: a heavy body hitting wood
    const o = c.createOscillator();
    o.frequency.setValueAtTime(kind === 'door' ? 85 : 130, t0);
    o.frequency.exponentialRampToValueAtTime(32, t0 + 0.25);
    const oe = c.createGain(); this._env(oe, t0, 0.003, kind === 'door' ? 1.4 : 0.8, 0.35);
    o.connect(oe); oe.connect(node); o.start(t0); o.stop(t0 + 0.4);
    const n = this._noise(0.35);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500 + f * 900;
    const ne = c.createGain(); this._env(ne, t0, 0.002, 0.9, 0.3);
    n.connect(lp); lp.connect(ne); ne.connect(node);
    // wood splitting, more of it the closer it is to giving way
    for (let i = 0; i < 2 + Math.round(f * 6); i++) this._crackle(node, t0 + 0.02 + Math.random() * 0.18, 900 + Math.random() * 2200, 0.25 + f * 0.4);
    if (kind === 'window') for (let i = 0; i < 4; i++) this._crackle(node, t0 + i * 0.035, 3000 + Math.random() * 2500, 0.18);
    // a long groaning creak once it's barely holding
    if (f > 0.45 && !broke) {
      const cr = c.createOscillator(); cr.type = 'sawtooth';
      cr.frequency.setValueAtTime(70 + Math.random() * 30, t0 + 0.15);
      cr.frequency.linearRampToValueAtTime(120 + Math.random() * 60, t0 + 0.9);
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700; bp.Q.value = 9;
      const ce = c.createGain(); this._env(ce, t0 + 0.15, 0.08, 0.35 * f, 0.9);
      cr.connect(bp); bp.connect(ce); ce.connect(node); cr.start(t0 + 0.15); cr.stop(t0 + 1.1);
    }
  }
  _crackle(node, t, freq, vol) {
    const c = this.ctx;
    const s = c.createBufferSource(); s.buffer = this.noise; s.start(t, Math.random(), 0.06);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = 3;
    const e = c.createGain(); this._env(e, t, 0.001, vol, 0.05);
    s.connect(bp); bp.connect(e); e.connect(node);
  }
  woodBreak(pos, vol = 1) {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime;
    const { node } = this._out(pos, 35, 1.4 * vol);
    const n = this._noise(0.6);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1100; bp.Q.value = 0.7;
    const e = c.createGain(); this._env(e, t0, 0.002, 1, 0.5);
    n.connect(bp); bp.connect(e); e.connect(node);
    for (let i = 0; i < 10; i++) this._crackle(node, t0 + Math.random() * 0.45, 600 + Math.random() * 3000, 0.5);
    const o = c.createOscillator(); o.frequency.setValueAtTime(70, t0); o.frequency.exponentialRampToValueAtTime(30, t0 + 0.4);
    const oe = c.createGain(); this._env(oe, t0, 0.004, 1.2, 0.5);
    o.connect(oe); oe.connect(node); o.start(t0); o.stop(t0 + 0.55);
  }
  glass(pos) {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime;
    const { node } = this._out(pos, 30, 1.2);
    const n = this._noise(0.4);
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3500;
    const e = c.createGain(); this._env(e, t0, 0.001, 0.9, 0.35);
    n.connect(hp); hp.connect(e); e.connect(node);
    for (let i = 0; i < 14; i++) {
      const t = t0 + Math.random() * 0.7;
      const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = 2500 + Math.random() * 5000;
      const oe = c.createGain(); this._env(oe, t, 0.001, 0.12, 0.08 + Math.random() * 0.1);
      o.connect(oe); oe.connect(node); o.start(t); o.stop(t + 0.25);
    }
  }
  lock(pos, locked) {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime;
    const { node } = this._out(pos, 15, 1);
    const o = c.createOscillator(); o.frequency.setValueAtTime(locked ? 150 : 110, t0); o.frequency.exponentialRampToValueAtTime(55, t0 + 0.12);
    const oe = c.createGain(); this._env(oe, t0 + (locked ? 0.12 : 0), 0.002, 1, 0.18);
    o.connect(oe); oe.connect(node); o.start(t0); o.stop(t0 + 0.4);
    this._click(0, 1400, 0.5, pos);
    this._click(locked ? 0.13 : 0.06, 700, 0.6, pos);
  }
  sting(win) {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime;
    const { node } = this._out(null, 1, 0.5);
    const notes = win ? [62, 66, 69, 74, 78] : [38, 39, 44, 50, 51];
    for (const m of notes) {
      const o = c.createOscillator(); o.type = win ? 'triangle' : 'sawtooth';
      o.frequency.value = 440 * Math.pow(2, (m - 69) / 12);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = win ? 3000 : 900;
      const e = c.createGain();
      e.gain.setValueAtTime(0.0001, t0);
      e.gain.exponentialRampToValueAtTime(win ? 0.18 : 0.22, t0 + (win ? 1.2 : 0.08));
      e.gain.exponentialRampToValueAtTime(0.0001, t0 + 5);
      o.connect(lp); lp.connect(e); e.connect(node); o.start(t0); o.stop(t0 + 5.1);
    }
  }

  // ---------------------------------------------------------------- analog horror
  // the Emergency Alert System attention tone: two sines a little out of tune with each other
  easTone(dur = 3) {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime, { node } = this._out(null, 1, 0.28);
    for (const f of [853, 960]) {
      const o = c.createOscillator(); o.frequency.value = f;
      const e = c.createGain();
      e.gain.setValueAtTime(0.0001, t0); e.gain.exponentialRampToValueAtTime(0.5, t0 + 0.03);
      e.gain.setValueAtTime(0.5, t0 + dur - 0.05); e.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(e); e.connect(node); o.start(t0); o.stop(t0 + dur + 0.05);
    }
    this.tapeStatic(0.5);
  }
  // a burst of tape hiss and hum, the sound of the picture tearing
  tapeStatic(dur = 0.6, vol = 0.35) {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime, { node } = this._out(null, 1, vol);
    const n = this._noise(dur), hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1200;
    const e = c.createGain(); this._env(e, t0, 0.01, 0.8, dur);
    n.connect(hp); hp.connect(e); e.connect(node);
    const hum = c.createOscillator(); hum.type = 'sawtooth'; hum.frequency.value = 60;
    const he = c.createGain(); this._env(he, t0, 0.01, 0.12, dur);
    hum.connect(he); he.connect(node); hum.start(t0); hum.stop(t0 + dur + 0.05);
  }
  // bones snapping and grinding back into the wrong place: a run of dry cracks over a wet, low crunch
  boneCrack(pos) {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime, n = 3 + ((Math.random() * 4) | 0);
    for (let i = 0; i < n; i++) this._click(i * (0.05 + Math.random() * 0.09), 1800 + Math.random() * 2600, 0.9, pos);
    const { node } = this._out(pos, 14, 0.7);
    const crunch = this._noise(0.35), lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520;
    const e = c.createGain(); this._env(e, t0 + 0.02, 0.01, 0.9, 0.35);
    crunch.connect(lp); lp.connect(e); e.connect(node);
  }
  // claws on logs: something climbing the outside of the cabin
  skitter(pos) {
    if (!this.ctx) return;
    for (let i = 0; i < 14; i++) this._click(i * 0.09 + Math.random() * 0.04, 700 + Math.random() * 1400, 0.45, pos);
  }

  // ---------------------------------------------------------------- recorded music and scream
  // audio/chase.mp3 starts calm and turns at 5.05 s, on a hit, into something much worse. The calm part
  // loops all night; the hit and the bad part only play while a skinwalker is after you.
  // audio/scream.mp3 is the scream it lets out when it hunts you.
  // Until they load (or if they can't), the procedural score and scream below stand in.
  async _loadRecordings() {
    const c = this.ctx;
    const get = async (url) => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(url + ' ' + r.status);
      const data = await r.arrayBuffer();
      return new Promise((ok, no) => c.decodeAudioData(data, ok, no));
    };
    try {
      const b = await get('audio/chase.mp3');
      this.calmBuf = this._loopBuffer(b, 0.1, 4.95, 0.35);
      this.scaryBuf = this._loopBuffer(b, SCARY_FROM, 11.9, 0.4);
      this.chaseBuf = b;
      this.tBus = c.createGain(); this.tBus.gain.value = 1; this.tBus.connect(this.master);
      this.calmGain = c.createGain(); this.calmGain.gain.value = 0; this.calmGain.connect(this.tBus);
      const s = c.createBufferSource(); s.buffer = this.calmBuf; s.loop = true; s.playbackRate.value = MUSIC_RATE;
      s.connect(this.calmGain); s.start();
      this.trackReady = true;
    } catch (err) { console.warn('chase music unavailable, using the synth score', err); }
    try { this.screamBuf = await get('audio/scream.mp3'); } catch (err) { console.warn('scream unavailable', err); }
  }

  // a piece of a recording that loops without a click: its last `x` seconds are blended into its start
  _loopBuffer(src, a, e, x) {
    const sr = src.sampleRate, A = Math.round(a * sr), N = Math.round((e - a - x) * sr), X = Math.round(x * sr);
    const out = this.ctx.createBuffer(src.numberOfChannels, N, sr);
    for (let ch = 0; ch < src.numberOfChannels; ch++) {
      const s = src.getChannelData(ch), o = out.getChannelData(ch);
      for (let i = 0; i < N; i++) o[i] = s[A + i];
      for (let i = 0; i < X; i++) { const k = i / X; o[i] = s[A + i] * Math.sqrt(k) + s[A + N + i] * Math.sqrt(1 - k); }
    }
    return out;
  }

  // calm loop at night; when the chase starts, the hit and then the bad part on a loop; back to calm after it
  _tracks(I) {
    const c = this.ctx, now = c.currentTime;
    const on = this._musicOn && I > 0.02;
    const chase = on && this.chased;
    this.calmGain.gain.setTargetAtTime(on && !chase ? 0.8 + 0.5 * I : 0, now, chase ? 0.08 : 0.9);
    if (chase && !this.scary) {
      // the recording from just before its hit, handed over sample-exact to the loop of what follows
      const g = c.createGain(); g.gain.value = SCARY_VOL; g.connect(this.tBus);
      const t0 = now + 0.03, join = SCARY_FROM + 0.5;
      const hit = c.createBufferSource(); hit.buffer = this.chaseBuf; hit.playbackRate.value = MUSIC_RATE;
      hit.connect(g); hit.start(t0, 4.85, join - 4.85);
      const loop = c.createBufferSource(); loop.buffer = this.scaryBuf; loop.loop = true; loop.playbackRate.value = MUSIC_RATE;
      loop.connect(g); loop.start(t0 + (join - 4.85) / MUSIC_RATE, 0.5);
      this.scary = { g, srcs: [hit, loop], endAt: 0 };
    } else if (chase && this.scary.endAt) {
      // it found you again before the music had died away: no second hit, just back up
      this.scary.endAt = 0;
      this.scary.g.gain.cancelScheduledValues(now);
      this.scary.g.gain.setTargetAtTime(SCARY_VOL, now, 0.15);
    } else if (!chase && this.scary) {
      if (!this.scary.endAt) {
        this.scary.endAt = now + 3.5;
        this.scary.g.gain.cancelScheduledValues(now);
        this.scary.g.gain.setTargetAtTime(0, now, 0.8);
      } else if (now > this.scary.endAt) {
        for (const s of this.scary.srcs) { try { s.stop(); } catch { /* already over */ } }
        this.scary.g.disconnect();
        this.scary = null;
      }
    }
  }

  // the recorded scream: a piece of it, `dur` seconds long, a little higher or lower each time
  screamRecorded(pos, dur, vol = 1.3) {
    if (!this.ctx || !this.screamBuf) return false;
    const c = this.ctx, t0 = c.currentTime;
    const rate = 0.9 + Math.random() * 0.18, need = dur * rate;
    const fit = SCREAM_PARTS.filter(([a, b]) => b - a > need + 0.1);
    if (!fit.length) return false;
    const [a, b] = fit[(Math.random() * fit.length) | 0];
    const from = a + Math.random() * (b - a - need);
    const { node } = this._out(pos, 70, vol);
    const s = c.createBufferSource(); s.buffer = this.screamBuf; s.playbackRate.value = rate;
    const e = c.createGain();
    e.gain.setValueAtTime(0.0001, t0);
    e.gain.exponentialRampToValueAtTime(1, t0 + 0.05);
    e.gain.setValueAtTime(1, t0 + dur * 0.6);
    e.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(e); e.connect(node);
    s.start(t0, from, need + 0.05);
    return true;
  }

  // ---------------------------------------------------------------- chase music
  // Procedural score (stands in until the recording has loaded): a heartbeat kick, a menacing bass
  // ostinato, ticking hats, dissonant string stabs, tremolo violins and brass "braams". Everything speeds
  // up and thickens with intensity (0 = silence, 0.2 = night dread, 1 = it's right behind you).
  // `chased`: a skinwalker is after this player right now.
  setChase(i, chased = false) { this.intensity = i; this.chased = chased; }

  _musicSetup() {
    const c = this.ctx;
    this._loadRecordings();
    this.mBus = c.createGain();
    this.mBus.gain.value = 0;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 5;
    this.mBus.connect(comp); comp.connect(this.master);
    // a dark echo tail
    this.mDelay = c.createDelay(1);
    this.mDelay.delayTime.value = 0.27;
    const fb = c.createGain(); fb.gain.value = 0.35;
    const dl = c.createBiquadFilter(); dl.type = 'lowpass'; dl.frequency.value = 1600;
    this.mDelay.connect(dl); dl.connect(fb); fb.connect(this.mDelay); dl.connect(this.mBus);
    this.mSend = c.createGain(); this.mSend.gain.value = 0.3; this.mSend.connect(this.mDelay);
    // tremolo violins: a held, sawing cluster
    this.padGain = c.createGain(); this.padGain.gain.value = 0;
    const trem = c.createGain(); trem.gain.value = 0.55;
    const lfo = c.createOscillator(); lfo.frequency.value = 11;
    const lg = c.createGain(); lg.gain.value = 0.45;
    lfo.connect(lg); lg.connect(trem.gain); lfo.start();
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = 0.8;
    this.padOsc = [];
    for (const m of [74, 75, 81, 86]) {
      const o = c.createOscillator(); o.type = 'sawtooth';
      o.frequency.value = this._mtof(m); o.detune.value = (Math.random() - 0.5) * 14;
      o.connect(bp); o.start();
      this.padOsc.push({ o, m });
    }
    bp.connect(this.padGain); this.padGain.connect(trem); trem.connect(this.mBus); trem.connect(this.mSend);
    // sub drone on the root
    this.subGain = c.createGain(); this.subGain.gain.value = 0;
    const subLp = c.createBiquadFilter(); subLp.type = 'lowpass'; subLp.frequency.value = 140;
    this.subOsc = c.createOscillator(); this.subOsc.type = 'sawtooth'; this.subOsc.frequency.value = this._mtof(26);
    this.subOsc.connect(subLp); subLp.connect(this.subGain); this.subGain.connect(this.mBus); this.subOsc.start();

    this.beat = 0;
    this.nextT = c.currentTime + 0.1;
    this.mI = 0;
    setInterval(() => this._sched(), 25);
  }
  _mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  _sched() {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const I = this._musicOn ? this.intensity : 0;
    const now = c.currentTime;
    if (this.trackReady) {
      this._tracks(I);
      this.mBus.gain.setTargetAtTime(0, now, 0.4);
      this.padGain.gain.setTargetAtTime(0, now, 0.4);
      this.subGain.gain.setTargetAtTime(0, now, 0.4);
      return;
    }
    this.mBus.gain.setTargetAtTime(I > 0.02 ? 0.85 : 0, now, 0.4);
    this.padGain.gain.setTargetAtTime(I > 0.45 ? ((I - 0.45) / 0.55) * 0.05 : 0, now, 0.5);
    this.subGain.gain.setTargetAtTime(I > 0.02 ? 0.05 + I * 0.07 : 0, now, 0.6);
    if (this.nextT < now - 0.25) this.nextT = now + 0.03; // we were asleep (background tab)
    while (this.nextT < now + 0.12) {
      if (I > 0.02) this._playStep(this.beat, this.nextT, I);
      const bpm = 82 + 70 * I;
      this.nextT += 60 / bpm / 4;
      this.beat = (this.beat + 1) % 64;
    }
  }

  _playStep(step, t, I) {
    const s = step % 16, bar = (step / 16) | 0;
    const root = [38, 39, 38, 37][bar];          // D, Eb, D, C# — never resolving
    if (s === 0) {
      for (const p of this.padOsc) p.o.frequency.setTargetAtTime(this._mtof(p.m + root - 38), t, 0.08);
      this.subOsc.frequency.setTargetAtTime(this._mtof(root - 12), t, 0.1);
    }
    // heartbeat: lub-dub, every half bar when calm, every beat when it's on you
    const beat = I > 0.55 ? s % 4 === 0 : s % 8 === 0;
    if (beat) this._kick(t, 0.75 + I * 0.35, false);
    if (I > 0.12 && (I > 0.55 ? s % 4 === 1 : s % 8 === 1)) this._kick(t + 0.01, 0.45 + I * 0.25, true);
    // bass ostinato
    const pat = [0, 0, 12, 0, 0, 1, 0, 0, 0, 0, 12, 0, 1, 0, 0, 13];
    if (I > 0.3 && (I > 0.65 || s % 2 === 0)) this._bass(t, root + pat[s] - 12, 0.16 + I * 0.12, 250 + I * 1500);
    // ticking hats
    if (I > 0.4) this._hat(t, s % 4 === 2 ? 0.16 : 0.07 * I);
    // string stabs: root, minor second, tritone
    if (I > 0.6 && [0, 3, 6, 10].includes(s) || (I > 0.82 && s === 13)) this._stab(t, root + 12, 0.07 + I * 0.05);
    // toms rolling into the next bar
    if (I > 0.72 && (bar === 3 ? s >= 8 : s === 14 || s === 15)) this._tom(t, 0.35 + (s - 8) * 0.03, 150 - (s % 4) * 18);
    // braam every two bars when it's very close
    if (I > 0.85 && s === 0 && bar % 2 === 0) this._braam(t, root - 12);
    // a rising hiss into the turnaround
    if (I > 0.5 && bar === 3 && s === 0) this._riser(t, (60 / (82 + 70 * I)) * 4, 0.1 + I * 0.1);
    // close-range respiratory terror
    if (I > 0.82 && s === 0) this._breath(t, 0.18 + I * 0.22);
  }

  _breath(t, vol) {
    const c = this.ctx;
    const n = c.createBufferSource(); n.buffer = this.noise; n.start(t, Math.random(), 1.2);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 950; bp.Q.value = 2.5;
    const e = c.createGain();
    e.gain.setValueAtTime(0.0001, t);
    e.gain.exponentialRampToValueAtTime(vol, t + 0.28);
    e.gain.exponentialRampToValueAtTime(vol * 0.35, t + 0.65);
    e.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
    n.connect(bp); bp.connect(e); e.connect(this.mBus);
  }

  _kick(t, vol, dub) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.frequency.setValueAtTime(dub ? 80 : 95, t);
    o.frequency.exponentialRampToValueAtTime(34, t + 0.13);
    const e = c.createGain(); this._env(e, t, 0.003, vol, dub ? 0.18 : 0.26);
    o.connect(e); e.connect(this.mBus); o.start(t); o.stop(t + 0.3);
  }
  _bass(t, m, vol, cutoff) {
    const c = this.ctx;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 6;
    lp.frequency.setValueAtTime(cutoff * 1.6, t); lp.frequency.exponentialRampToValueAtTime(Math.max(90, cutoff * 0.4), t + 0.12);
    const e = c.createGain(); this._env(e, t, 0.004, vol, 0.14);
    for (const [type, mul] of [['sawtooth', 1], ['square', 0.5]]) {
      const o = c.createOscillator(); o.type = type; o.frequency.value = this._mtof(m) * mul;
      o.connect(lp); o.start(t); o.stop(t + 0.16);
    }
    lp.connect(e); e.connect(this.mBus);
  }
  _hat(t, vol) {
    const c = this.ctx;
    const n = c.createBufferSource(); n.buffer = this.noise; n.start(t, Math.random(), 0.05);
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7500;
    const e = c.createGain(); this._env(e, t, 0.001, vol, 0.04);
    n.connect(hp); hp.connect(e); e.connect(this.mBus);
  }
  _stab(t, m, vol) {
    const c = this.ctx;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1100; bp.Q.value = 0.6;
    const e = c.createGain(); this._env(e, t, 0.005, vol, 0.2);
    for (const iv of [0, 1, 6, 12]) {
      for (const det of [-9, 9]) {
        const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = this._mtof(m + iv); o.detune.value = det;
        o.connect(bp); o.start(t); o.stop(t + 0.22);
      }
    }
    bp.connect(e); e.connect(this.mBus); e.connect(this.mSend);
  }
  _tom(t, vol, f) {
    const c = this.ctx;
    const o = c.createOscillator(); o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.5, t + 0.2);
    const e = c.createGain(); this._env(e, t, 0.002, vol, 0.25);
    o.connect(e); e.connect(this.mBus); o.start(t); o.stop(t + 0.3);
  }
  _braam(t, m) {
    const c = this.ctx;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 3;
    lp.frequency.setValueAtTime(180, t); lp.frequency.exponentialRampToValueAtTime(1300, t + 0.35); lp.frequency.exponentialRampToValueAtTime(220, t + 2.2);
    const e = c.createGain();
    e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(0.35, t + 0.12); e.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
    for (const [iv, det] of [[0, -12], [0, 10], [7, 0], [12, -6], [13, 5]]) {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = this._mtof(m + iv); o.detune.value = det;
      o.connect(lp); o.start(t); o.stop(t + 2.5);
    }
    lp.connect(e); e.connect(this.mBus); e.connect(this.mSend);
  }
  _riser(t, dur, vol) {
    const c = this.ctx;
    const n = c.createBufferSource(); n.buffer = this.noise; n.start(t, 0, dur + 0.05);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 4;
    bp.frequency.setValueAtTime(300, t); bp.frequency.exponentialRampToValueAtTime(5000, t + dur);
    const e = c.createGain();
    e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(vol, t + dur * 0.95); e.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);
    n.connect(bp); bp.connect(e); e.connect(this.mBus);
  }
}
