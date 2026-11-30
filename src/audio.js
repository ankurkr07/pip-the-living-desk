// All game sound, synthesized with WebAudio (no files), plus speechSynthesis for voices.

import { CONFIG, store } from './config.js';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = store.get('pip_muted') === '1';
    this.voice = null;
    this._lastSpeak = 0;
    this._pickVoice();
    if (window.speechSynthesis) speechSynthesis.onvoiceschanged = () => this._pickVoice();
  }

  /** Must be called from a user gesture (browsers block audio until then). */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
      // One second of white noise, reused for whooshes/thuds.
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  setMuted(m) {
    this.muted = m;
    store.set('pip_muted', m ? '1' : '0');
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.02);
    if (m && window.speechSynthesis) speechSynthesis.cancel();
  }

  // ---------- primitives ----------
  tone(freq, dur, { type = 'sine', vol = 0.25, slideTo = null, delay = 0, attack = 0.005, vibrato = 0 } = {}) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    if (vibrato) {
      const lfo = this.ctx.createOscillator(), lg = this.ctx.createGain();
      lfo.frequency.value = 14; lg.gain.value = vibrato;
      lfo.connect(lg).connect(osc.frequency);
      lfo.start(t0); lfo.stop(t0 + dur + 0.05);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  noise(dur, { vol = 0.2, from = 800, to = 800, filter = 'bandpass', q = 1, delay = 0 } = {}) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = filter; f.Q.value = q;
    f.frequency.setValueAtTime(from, t0);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, to), t0 + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.05, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t0); src.stop(t0 + dur + 0.05);
  }

  // ---------- named sound effects ----------
  play(name) {
    switch (name) {
      case 'jump': this.tone(320, 0.14, { type: 'square', vol: 0.07, slideTo: 640 }); break;
      case 'land':
        this.noise(0.09, { vol: 0.18, from: 500, to: 120, filter: 'lowpass' });
        this.tone(140, 0.1, { vol: 0.15, slideTo: 60 }); break;
      case 'softland': this.noise(0.06, { vol: 0.08, from: 400, to: 150, filter: 'lowpass' }); break;
      case 'pop': this.tone(600, 0.07, { vol: 0.18, slideTo: 1300 }); break;
      case 'squeak':
        this.tone(900, 0.09, { vol: 0.15, slideTo: 1500 });
        this.tone(1500, 0.1, { vol: 0.12, slideTo: 1000, delay: 0.09 }); break;
      case 'scream': this.tone(950, 0.75, { type: 'sawtooth', vol: 0.06, slideTo: 1500, vibrato: 60 }); break;
      case 'hurt':
        this.tone(420, 0.35, { type: 'square', vol: 0.09, slideTo: 110 });
        this.noise(0.25, { vol: 0.1, from: 900, to: 200 }); break;
      case 'fanfare':
        [523, 659, 784].forEach((f, i) => this.tone(f, 0.12, { type: 'triangle', vol: 0.18, delay: i * 0.09 }));
        this.tone(1046, 0.4, { type: 'triangle', vol: 0.2, delay: 0.27 });
        this.tone(1568, 0.35, { type: 'sine', vol: 0.06, delay: 0.27 }); break;
      case 'whoosh': this.noise(0.5, { vol: 0.16, from: 300, to: 3000, q: 2 }); break;
      case 'parachute': this.noise(0.35, { vol: 0.08, from: 1200, to: 300, filter: 'lowpass' }); break;
      case 'sparkle':
        this.tone(1760, 0.12, { vol: 0.06 }); this.tone(2349, 0.15, { vol: 0.05, delay: 0.06 }); break;
      case 'tick': this.tone(1800, 0.018, { vol: 0.015 }); break;
      case 'hide': this.tone(500, 0.12, { vol: 0.1, slideTo: 250 }); break;
      case 'gameover':
        [392, 330, 262].forEach((f, i) => this.tone(f, 0.3, { type: 'triangle', vol: 0.15, delay: i * 0.22 })); break;
      case 'slash': this.noise(0.15, { vol: 0.14, from: 4000, to: 900, filter: 'highpass' }); this.tone(1200, 0.08, { type: 'square', vol: 0.04, slideTo: 500 }); break;
      case 'zap': this.tone(1400, 0.12, { type: 'sawtooth', vol: 0.06, slideTo: 300 }); break;
      case 'boing': this.tone(180, 0.35, { type: 'sine', vol: 0.22, slideTo: 520, vibrato: 30 }); break;
      case 'fire': this.noise(0.25, { vol: 0.14, from: 2000, to: 300, filter: 'lowpass' }); this.tone(220, 0.15, { type: 'sawtooth', vol: 0.04, slideTo: 90 }); break;
      case 'teleport': this.tone(300, 0.3, { type: 'sine', vol: 0.12, slideTo: 2400 }); this.tone(2400, 0.2, { vol: 0.06, slideTo: 600, delay: 0.25 }); break;
      case 'powerup':
        [392, 523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.14, { type: 'square', vol: 0.06, delay: i * 0.06 })); break;
      case 'portal': this.tone(110, 1.4, { type: 'sawtooth', vol: 0.06, slideTo: 440, vibrato: 8 }); this.noise(1.2, { vol: 0.06, from: 200, to: 2000, q: 4 }); break;
      case 'roar': this.tone(90, 1.1, { type: 'sawtooth', vol: 0.18, slideTo: 45, vibrato: 18 }); this.noise(1.0, { vol: 0.2, from: 600, to: 120, filter: 'lowpass' }); break;
      case 'coin': this.tone(988, 0.07, { type: 'square', vol: 0.06 }); this.tone(1318, 0.18, { type: 'square', vol: 0.06, delay: 0.07 }); break;
      case 'hit': this.noise(0.12, { vol: 0.22, from: 1500, to: 200, filter: 'lowpass' }); this.tone(160, 0.15, { type: 'square', vol: 0.08, slideTo: 60 }); break;
      case 'shrink': this.tone(1600, 1.6, { type: 'sine', vol: 0.12, slideTo: 80, vibrato: 25 }); this.noise(1.4, { vol: 0.12, from: 4000, to: 200, q: 3 }); break;
      case 'rise': this.tone(110, 2.4, { type: 'sawtooth', vol: 0.07, slideTo: 880 }); this.tone(165, 2.4, { type: 'triangle', vol: 0.06, slideTo: 1320 }); break;
      case 'rumble': this.noise(0.8, { vol: 0.2, from: 120, to: 60, filter: 'lowpass' }); break;
      case 'magic': [1318, 1568, 2093].forEach((f, i) => this.tone(f, 0.25, { vol: 0.06, delay: i * 0.08 })); break;
      case 'sad': this.tone(440, 0.6, { type: 'triangle', vol: 0.1, slideTo: 330 }); break;
      case 'open':
        [523, 659, 784, 1046, 1318, 1568].forEach((f, i) => this.tone(f, 0.3, { type: 'triangle', vol: 0.14, delay: i * 0.1 })); break;
      case 'cannon': this.noise(0.5, { vol: 0.3, from: 900, to: 80, filter: 'lowpass' }); this.tone(70, 0.4, { type: 'square', vol: 0.12, slideTo: 40 }); break;
      case 'crumble': for (let i = 0; i < 5; i++) this.noise(0.08, { vol: 0.12, from: 1200, to: 400, delay: i * 0.07 }); break;
      case 'quest': [659, 784, 988, 1318].forEach((f, i) => this.tone(f, 0.2, { type: 'triangle', vol: 0.15, delay: i * 0.1 })); break;
      case 'stomp': this.noise(0.4, { vol: 0.3, from: 300, to: 50, filter: 'lowpass' }); this.tone(55, 0.5, { type: 'sine', vol: 0.25, slideTo: 30 }); break;
      case 'warn': this.tone(880, 0.12, { type: 'square', vol: 0.05 }); this.tone(880, 0.12, { type: 'square', vol: 0.05, delay: 0.2 }); break;
      case 'heartbeat':
        this.tone(62, 0.12, { vol: 0.22, slideTo: 45 });
        this.tone(58, 0.12, { vol: 0.15, slideTo: 42, delay: 0.22 }); break;
      case 'snore': this.noise(0.9, { vol: 0.05, from: 180, to: 420, filter: 'lowpass', q: 6 }); this.tone(95, 0.8, { type: 'sawtooth', vol: 0.015, slideTo: 120 }); break;
      case 'lullaby':
        [659, 587, 523, 587].forEach((f, i) => this.tone(f, 0.55, { type: 'triangle', vol: 0.06, delay: i * 0.5, attack: 0.08, vibrato: 4 })); break;
      case 'giggle':
        [1250, 1500, 1320, 1620, 1400].forEach((f, i) => this.tone(f, 0.07, { type: 'sine', vol: 0.09, slideTo: f * 1.15, delay: i * 0.075, vibrato: 40 })); break;
      case 'yawn': this.tone(520, 1.2, { type: 'triangle', vol: 0.07, slideTo: 240, attack: 0.2, vibrato: 6 }); break;
      case 'poof': this.noise(0.2, { vol: 0.1, from: 2500, to: 400 }); break;
    }
  }

  // ---------- speech ----------
  _pickVoice() {
    if (!window.speechSynthesis) return;
    const vs = speechSynthesis.getVoices();
    this.voice = vs.find(v => /en[-_]US/i.test(v.lang) && /female|zira|samantha|google us/i.test(v.name))
      || vs.find(v => /^en/i.test(v.lang)) || null;
  }

  /** Speak a line. Pip defaults: pitch 1.7, rate 1.15. Interrupts any current line. */
  speak(text, { pitch = CONFIG.PIP_VOICE.pitch, rate = CONFIG.PIP_VOICE.rate, force = false } = {}) {
    if (this.muted || !window.speechSynthesis || !text) return;
    const now = performance.now();
    if (!force && speechSynthesis.speaking && now - this._lastSpeak < 1200) return;
    pitch = Math.max(0.1, Math.min(2, +pitch || 1));
    rate = Math.max(0.5, Math.min(2, +rate || 1));
    this._lastSpeak = now;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.pitch = pitch; u.rate = rate; u.volume = 0.9;
      if (this.voice) u.voice = this.voice;
      speechSynthesis.speak(u);
    } catch { /* speech is optional */ }
  }
}
