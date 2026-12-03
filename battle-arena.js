/**
 * Kaiju Battle 1949: War-Torn Ginza & Tokyo Bay — Unified WebGL2 Combat & Rendering Engine
 * Integrates:
 *  - Godzilla (-1.0 / Redline Sculpt, 28-Bone GPU Skinning, Predator Bite, Atomic Breath + Chest Ember, Jump, Knockdown)
 *  - King Ghidorah (Dual-Stance 58-Bone GPU Skinning, Wing-Flap Short Flight & Glide, Triple-Viper Bite, Gravity Beams, Knockdown)
 *  - Destructible 1949 Bombed-Out Ginza 4-Chome + Animated Tokyo Bay Water Surface + Smart Kaiju Opponent AI
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KaijuBattleArena = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smoothstep = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0 || 1e-6), 0, 1);
    return t * t * (3 - 2 * t);
  };

  function matPersp(fovRad, aspect, near, far) {
    const f = 1.0 / Math.tan(fovRad * 0.5);
    const nf = 1.0 / (near - far);
    const o = new Float32Array(16);
    o[0] = f / aspect; o[5] = f; o[10] = (far + near) * nf; o[11] = -1; o[14] = 2 * far * near * nf;
    return o;
  }

  function matLookAt(eye, target, up) {
    let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
    const zl = Math.hypot(zx, zy, zz) || 1;
    zx /= zl; zy /= zl; zz /= zl;
    let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
    const xl = Math.hypot(xx, xy, xz) || 1;
    xx /= xl; xy /= xl; xz /= xl;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    const o = new Float32Array(16);
    o[0] = xx; o[1] = yx; o[2] = zx;
    o[4] = xy; o[5] = yy; o[6] = zy;
    o[8] = xz; o[9] = yz; o[10] = zz;
    o[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
    o[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
    o[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
    o[15] = 1;
    return o;
  }

  function matMul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
      o[c * 4]     = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
      o[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
      o[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
      o[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
    }
    return o;
  }

  function matBasisOrigin(bx, by, bz, pos) {
    const o = new Float32Array(16);
    o[0] = bx[0]; o[1] = bx[1]; o[2] = bx[2];
    o[4] = by[0]; o[5] = by[1]; o[6] = by[2];
    o[8] = bz[0]; o[9] = bz[1]; o[10] = bz[2];
    o[12] = pos[0]; o[13] = pos[1]; o[14] = pos[2]; o[15] = 1;
    return o;
  }

  // ======================== Kaiju Battle Audio Engine (MP3/M4A Tracks + Web Audio Synth) ========================
  class BattleAudio {
    constructor() {
      this.ctx = null;
      this.sfxOut = null;
      this._enabled = true;
      this.unlocked = false;
      this.bgm = null;
      this.bgmStarted = false;
      this.bgmVolume = 0.35;
      this.sfxVolume = 0.85;
      this.sfxSources = {};
      this._initAudioTracks();
    }
    setBgmVolume(v) {
      this.bgmVolume = clamp(Number(v), 0, 1);
      if (this.bgm) this.bgm.volume = this.bgmVolume;
      return this.bgmVolume;
    }
    setSfxVolume(v) {
      this.sfxVolume = clamp(Number(v), 0, 1);
      if (this.sfxOut && this.ctx) {
        this.sfxOut.gain.setValueAtTime(this.sfxVolume, this.ctx.currentTime);
      }
      return this.sfxVolume;
    }
    get enabled() {
      return this._enabled;
    }
    set enabled(val) {
      this._enabled = !!val;
      if (this.bgm) {
        if (!this._enabled) {
          try { this.bgm.pause(); } catch (_) {}
        } else if (this.unlocked) {
          this.startBgm();
        }
      }
    }
    _resolveTrackSrc(key, fallbackPath) {
      const embedded = (typeof window !== 'undefined' && window.G00_AUDIO_ASSETS) ? window.G00_AUDIO_ASSETS[key] : null;
      return embedded || fallbackPath;
    }
    _initAudioTracks() {
      if (typeof Audio === 'undefined') return;
      const tracks = {
        bgm: './audio/bgm.mp3',
        gz_roar: './audio/gz_roar.m4a',
        kg_roar: './audio/kg_roar.m4a',
        gz_breath: './audio/gz_breath.m4a',
        kg_beam: './audio/kg_beam.m4a',
        stomp: './audio/stomp.mp3',
        splash: './audio/splash.mp3',
        wing_flap: './audio/wing_flap.mp3',
        bite: './audio/bite.mp3',
        crash: './audio/crash.mp3',
        guard: './audio/guard.mp3',
        evade: './audio/evade.mp3',
        tail_whip: './audio/tail_whip.mp3',
        gravity_field: './audio/gravity_field.mp3',
        explosion: './audio/explosion.mp3',
        cryo: './audio/cryo.mp3'
      };
      for (const k of Object.keys(tracks)) {
        this.sfxSources[k] = this._resolveTrackSrc(k, tracks[k]);
      }
      try {
        this.bgm = new Audio(this.sfxSources.bgm);
        this.bgm.loop = true;
        this.bgm.volume = this.bgmVolume;
        this.bgm.preload = 'auto';
      } catch (_) {
        this.bgm = null;
      }
      // Attempt autoplay on Title Screen; also unlock immediately on first user gesture!
      if (typeof window !== 'undefined') {
        const onGesture = () => {
          this.unlock();
          window.removeEventListener('pointerdown', onGesture);
          window.removeEventListener('keydown', onGesture);
        };
        window.addEventListener('pointerdown', onGesture, { passive: true });
        window.addEventListener('keydown', onGesture, { passive: true });
        if (this.bgm && this._enabled) {
          const p = this.bgm.play();
          if (p && typeof p.then === 'function') {
            p.then(() => { this.bgmStarted = true; this.unlocked = true; }).catch(() => {});
          }
        }
      }
    }
    startBgm() {
      if (!this._enabled || !this.bgm) return;
      this.bgm.volume = this.bgmVolume;
      if (this.bgm.paused) {
        const p = this.bgm.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
      this.bgmStarted = true;
    }
    playClip(key, volume = 0.86, rate = 1.0) {
      if (!this._enabled || !this.unlocked || typeof Audio === 'undefined') return false;
      const src = this.sfxSources[key];
      if (!src) return false;
      const effVol = clamp(volume * this.sfxVolume, 0, 1);
      if (effVol <= 0.001) return true;
      try {
        const a = new Audio(src);
        a.volume = effVol;
        if (rate && rate !== 1.0) a.playbackRate = clamp(rate, 0.5, 2.0);
        const p = a.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
        return true;
      } catch (_) {
        return false;
      }
    }
    playRoar(role) {
      const key = role === 'ghidorah' ? 'kg_roar' : 'gz_roar';
      this.playClip(key, 0.92);
    }
    unlock() {
      this.unlocked = true;
      this.ensure();
      this.startBgm();
    }
    ensure() {
      if (!this._enabled || !this.unlocked) return false;
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        this.ctx = new AC();
        this.sfxOut = this.ctx.createGain();
        this.sfxOut.gain.setValueAtTime(this.sfxVolume, this.ctx.currentTime);
        this.sfxOut.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return this.ctx.state === 'running';
    }
    playStomp(intensity = 0.8, inWater = false) {
      const jit = 0.92 + Math.random() * 0.14;
      if (this.playClip(inWater ? 'splash' : 'stomp', clamp(0.42 * intensity + 0.18, 0.20, 0.72), inWater ? jit : jit * 0.90)) return;
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(inWater ? 48 : 56, now);
      osc.frequency.exponentialRampToValueAtTime(19, now + 0.36);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.32 * intensity, now + 0.018);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      osc.connect(g); g.connect(this.sfxOut || ctx.destination);
      osc.start(now); osc.stop(now + 0.44);

      if (inWater || intensity > 0.95) {
        const bLen = Math.floor(ctx.sampleRate * 0.28);
        const buf = ctx.createBuffer(1, bLen, ctx.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < bLen; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bLen * 0.38));
        const ns = ctx.createBufferSource(); ns.buffer = buf;
        const f = ctx.createBiquadFilter();
        f.type = inWater ? 'bandpass' : 'lowpass';
        f.frequency.setValueAtTime(inWater ? 520 : 170, now);
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.22 * intensity, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.27);
        ns.connect(f); f.connect(ng); ng.connect(this.sfxOut || ctx.destination);
        ns.start(now);
      }
    }
    playWingFlap() {
      if (this.playClip('wing_flap', 0.72, 0.86 + Math.random() * 0.12)) return;
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      const bLen = Math.floor(ctx.sampleRate * 0.36);
      const buf = ctx.createBuffer(1, bLen, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < bLen; i++) {
        const u = i / bLen;
        ch[i] = (Math.random() * 2 - 1) * Math.sin(u * Math.PI) * (1.0 - u * 0.4);
      }
      const ns = ctx.createBufferSource(); ns.buffer = buf;
      const lp = ctx.createBiquadFilter();
      lp.type = 'bandpass';
      lp.frequency.setValueAtTime(240, now);
      lp.frequency.exponentialRampToValueAtTime(95, now + 0.34);
      lp.Q.setValueAtTime(1.1, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.36, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      ns.connect(lp); lp.connect(g); g.connect(this.sfxOut || ctx.destination);
      ns.start(now);
    }
    playBiteSnap(heavy = false) {
      if (this.playClip('bite', heavy ? 0.86 : 0.68, (heavy ? 0.84 : 1.02) + Math.random() * 0.08)) return;
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(heavy ? 220 : 290, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + (heavy ? 0.26 : 0.17));
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(heavy ? 0.32 : 0.22, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.28 : 0.19));
      osc.connect(g); g.connect(this.sfxOut || ctx.destination);
      osc.start(now); osc.stop(now + 0.30);
    }
    playAtomicBreath(chargeDur, fireDur) {
      if (this.playClip('gz_breath', 0.90)) return;
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      const o1 = ctx.createOscillator(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
      o1.type = 'sawtooth';
      o1.frequency.setValueAtTime(75, now);
      o1.frequency.exponentialRampToValueAtTime(520, now + chargeDur);
      o1.frequency.setValueAtTime(195, now + chargeDur + 0.02);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(340, now);
      lp.frequency.exponentialRampToValueAtTime(1800, now + chargeDur);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.18, now + chargeDur);
      g.gain.exponentialRampToValueAtTime(0.001, now + chargeDur + fireDur + 0.3);
      o1.connect(lp); lp.connect(g); g.connect(this.sfxOut || ctx.destination);
      o1.start(now); o1.stop(now + chargeDur + fireDur + 0.35);
    }
    playGravityBeams(chargeDur, fireDur) {
      if (this.playClip('kg_beam', 0.90)) return;
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.setValueAtTime(16.5, now); lg.gain.setValueAtTime(135, now);
      lfo.connect(lg);
      const o1 = ctx.createOscillator(), g = ctx.createGain();
      o1.type = 'triangle';
      o1.frequency.setValueAtTime(510, now);
      o1.frequency.exponentialRampToValueAtTime(960, now + chargeDur);
      o1.frequency.setValueAtTime(740, now + chargeDur + 0.02);
      lg.connect(o1.frequency);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.16, now + chargeDur);
      g.gain.exponentialRampToValueAtTime(0.001, now + chargeDur + fireDur + 0.3);
      o1.connect(g); g.connect(this.sfxOut || ctx.destination);
      lfo.start(now); o1.start(now);
      lfo.stop(now + chargeDur + fireDur + 0.35);
      o1.stop(now + chargeDur + fireDur + 0.35);
    }
    playCrashCollapse() {
      if (this.playClip('crash', 0.88, 0.90 + Math.random() * 0.12)) return;
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(95, now);
      osc.frequency.exponentialRampToValueAtTime(18, now + 0.65);
      g.gain.setValueAtTime(0.45, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.70);
      osc.connect(g); g.connect(this.sfxOut || ctx.destination);
      osc.start(now); osc.stop(now + 0.72);
    }
    playGuardClang(perfect = false) {
      if (this.playClip('guard', perfect ? 0.92 : 0.72, perfect ? 1.16 : 0.88)) return;
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain();
      o1.type = 'triangle'; o2.type = 'sine';
      o1.frequency.setValueAtTime(perfect ? 420 : 185, now);
      o1.frequency.exponentialRampToValueAtTime(perfect ? 140 : 62, now + 0.28);
      o2.frequency.setValueAtTime(perfect ? 880 : 310, now);
      o2.frequency.exponentialRampToValueAtTime(perfect ? 520 : 110, now + 0.24);
      g.gain.setValueAtTime(perfect ? 0.34 : 0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.30);
      o1.connect(g); o2.connect(g); g.connect(this.sfxOut || ctx.destination);
      o1.start(now); o2.start(now); o1.stop(now + 0.32); o2.stop(now + 0.32);
    }
    playEvadeWhoosh() {
      if (this.playClip('evade', 0.78, 0.96 + Math.random() * 0.10)) return;
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      const bLen = Math.floor(ctx.sampleRate * 0.32);
      const buf = ctx.createBuffer(1, bLen, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < bLen; i++) {
        const u = i / bLen;
        ch[i] = (Math.random() * 2 - 1) * Math.sin(u * Math.PI);
      }
      const ns = ctx.createBufferSource(); ns.buffer = buf;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
      bp.frequency.setValueAtTime(320, now);
      bp.frequency.exponentialRampToValueAtTime(980, now + 0.14);
      bp.frequency.exponentialRampToValueAtTime(180, now + 0.31);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.32, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
      ns.connect(bp); bp.connect(g); g.connect(this.sfxOut || ctx.destination);
      ns.start(now);
    }
    playTailWhip() {
      if (this.playClip('tail_whip', 0.90, 0.86)) return;
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      // Deep 20,000-ton sub-bass rumble + colossal air-displacement whoosh!
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(62, now);
      osc.frequency.linearRampToValueAtTime(95, now + 0.75);
      osc.frequency.exponentialRampToValueAtTime(28, now + 1.65);
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(0.42, now + 0.85);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.70);
      osc.connect(g); g.connect(this.sfxOut || ctx.destination);
      osc.start(now); osc.stop(now + 1.75);

      const bLen = Math.floor(ctx.sampleRate * 1.35);
      const buf = ctx.createBuffer(1, bLen, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < bLen; i++) {
        const u = i / bLen;
        ch[i] = (Math.random() * 2 - 1) * Math.pow(Math.sin(u * Math.PI), 1.6);
      }
      const ns = ctx.createBufferSource(); ns.buffer = buf;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
      lp.frequency.setValueAtTime(140, now);
      lp.frequency.exponentialRampToValueAtTime(480, now + 0.92);
      lp.frequency.exponentialRampToValueAtTime(110, now + 1.35);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.38, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 1.35);
      ns.connect(lp); lp.connect(ng); ng.connect(this.sfxOut || ctx.destination);
      ns.start(now);
    }
    playGravityField() {
      if (this.playClip('gravity_field', 0.86, 0.94)) return;
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      const o1 = ctx.createOscillator(), lfo = ctx.createOscillator(), lg = ctx.createGain(), g = ctx.createGain();
      o1.type = 'sine';
      o1.frequency.setValueAtTime(68, now);
      o1.frequency.linearRampToValueAtTime(168, now + 0.65);
      o1.frequency.linearRampToValueAtTime(92, now + 1.65);
      lfo.frequency.setValueAtTime(14, now); lg.gain.setValueAtTime(28, now);
      lfo.connect(lg); lg.connect(o1.frequency);
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(0.28, now + 0.25);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.75);
      o1.connect(g); g.connect(this.sfxOut || ctx.destination);
      lfo.start(now); o1.start(now); lfo.stop(now + 1.8); o1.stop(now + 1.8);
    }
    playOilExplosion(large = true) {
      if (this.playClip('explosion', large ? 0.96 : 0.78, large ? 0.88 : 1.06)) return;
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      const dur = large ? 0.95 : 0.68;
      const osc = ctx.createOscillator(), og = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(large ? 115 : 145, now);
      osc.frequency.exponentialRampToValueAtTime(16, now + dur);
      og.gain.setValueAtTime(large ? 0.52 : 0.40, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(og); og.connect(this.sfxOut || ctx.destination);
      osc.start(now); osc.stop(now + dur + 0.02);

      const bLen = Math.floor(ctx.sampleRate * dur);
      const buf = ctx.createBuffer(1, bLen, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < bLen; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bLen, 1.4);
      const ns = ctx.createBufferSource(); ns.buffer = buf;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
      lp.frequency.setValueAtTime(large ? 620 : 780, now);
      lp.frequency.exponentialRampToValueAtTime(95, now + dur);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(large ? 0.46 : 0.34, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + dur);
      ns.connect(lp); lp.connect(ng); ng.connect(this.sfxOut || ctx.destination);
      ns.start(now);
    }
    playCryoBurst() {
      if (this.playClip('cryo', 0.88, 0.96 + Math.random() * 0.08)) return;
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      const bLen = Math.floor(ctx.sampleRate * 0.75);
      const buf = ctx.createBuffer(1, bLen, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < bLen; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bLen * 0.45));
      const ns = ctx.createBufferSource(); ns.buffer = buf;
      const hp = ctx.createBiquadFilter(); hp.type = 'bandpass';
      hp.frequency.setValueAtTime(1850, now);
      hp.frequency.exponentialRampToValueAtTime(620, now + 0.72);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.32, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.74);
      ns.connect(hp); hp.connect(ng); ng.connect(this.sfxOut || ctx.destination);
      ns.start(now);

      const osc = ctx.createOscillator(), og = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1320, now);
      osc.frequency.exponentialRampToValueAtTime(680, now + 0.38);
      og.gain.setValueAtTime(0.18, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.40);
      osc.connect(og); og.connect(this.sfxOut || ctx.destination);
      osc.start(now); osc.stop(now + 0.42);
    }
  }

  // ======================== GLSL ES 3.00 Shaders ========================

  // 1. 1949 Cinema Overcast Daytime Sky Dome Shader (陰天白晝層雲與戰火灰霾)
  const SKY_VS = `#version 300 es
  precision highp float;
  out vec2 vNDC;
  void main() {
    vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    vNDC = p * 2.0 - 1.0;
    gl_Position = vec4(vNDC, 0.9999, 1.0);
  }`;

  const SKY_FS = `#version 300 es
  precision highp float;
  in vec2 vNDC;
  uniform mat4 uInvViewProj;
  uniform vec3 uCamPos;
  uniform float uTime;
  out vec4 outColor;

  float hash21(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float noise2(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
               mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbmCloud(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise2(p);
      p = p * 2.07 + vec2(1.7, -1.3);
      a *= 0.5;
    }
    return v;
  }
  void main() {
    vec4 wp = uInvViewProj * vec4(vNDC, 1.0, 1.0);
    vec3 dir = normalize(wp.xyz / wp.w - uCamPos);
    float h = clamp(dir.y, -0.15, 1.0);

    // Godzilla -1.0 / -0.0 Brooding Dark Storm-Cloud Ceiling + Narrow Silver Horizon Slit + Rising Black War-Smoke!
    vec3 zenith = vec3(0.032, 0.036, 0.042);
    vec3 midSky = vec3(0.072, 0.080, 0.088);
    vec3 horizonBand = vec3(0.42, 0.44, 0.45);
    vec3 lowHaze = vec3(0.16, 0.17, 0.18);
    // Keep silver cloud-break tight along the low horizon (h = 0.0..0.085) so heavy dark storm clouds loom directly behind the kaiju!
    vec3 col = mix(horizonBand, midSky, smoothstep(0.015, 0.105, max(0.0, h)));
    col = mix(col, zenith, smoothstep(0.12, 0.58, max(0.0, h)));
    col = mix(lowHaze, col, smoothstep(-0.06, 0.02, h));

    // Dramatic multi-layered storm clouds with heavy dark bellies & subtle silver cloud-gap breaks
    vec2 cloudUV = dir.xz / (max(0.13, h + 0.16)) * 1.65 + vec2(uTime * 0.022, -uTime * 0.014);
    float c1 = fbmCloud(cloudUV);
    float c2 = fbmCloud(cloudUV * 2.5 - vec2(uTime * 0.030, 0.016 * uTime));
    float cloudMask = smoothstep(0.01, 0.14, h);
    col = mix(col, vec3(0.022, 0.025, 0.030), smoothstep(0.32, 0.76, c1) * 0.78 * cloudMask);
    col += vec3(0.13, 0.14, 0.15) * smoothstep(0.56, 0.88, 1.0 - c1 * 0.70 + c2 * 0.34) * (1.0 - smoothstep(0.08, 0.45, h));

    // Diffused silver backlight near low horizon cloud gap
    vec3 sunDir = normalize(vec3(-0.48, 0.18, 0.86));
    float sd = max(dot(dir, sunDir), 0.0);
    col += vec3(0.16, 0.17, 0.18) * pow(sd, 6.0) * (0.55 + 0.45 * (1.0 - c1));

    // Rising black-grey 1949 Ginza war-smoke columns billowing along the skyline (like Reference Image 2!)
    float smoke1 = fbmCloud(vec2(dir.x * 5.2 + uTime * 0.04, h * 6.5 - uTime * 0.07 + dir.z * 3.8));
    float smokeCols = smoothstep(0.42, 0.80, smoke1) * exp(-pow(max(0.0, h - 0.01) * 5.8, 1.6)) * smoothstep(-0.06, 0.01, h);
    col = mix(col, vec3(0.028, 0.030, 0.034), smokeCols * 0.85);

    col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
    outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }`;

  // 2. Godzilla 28-Bone Skinned Shader (Matte Volcanic Charcoal-Slate Film Hide + Zero White Glare + Storm Cohesion)
  const GZ_VS = `#version 300 es
  precision highp float;
  precision highp int;
  layout(location = 0) in vec3 aPosition;
  layout(location = 1) in vec3 aNormal;
  layout(location = 2) in vec3 aMatData;
  layout(location = 3) in vec4 aJoints;
  layout(location = 4) in vec4 aWeights;
  uniform mat4 uViewProj;
  uniform mat4 uBones[28];
  uniform int uShadowPass;
  uniform float uShadowY;
  uniform vec3 uSunDir;
  out vec3 vWorldPos;
  out vec3 vWorldNormal;
  out vec3 vRestPos;
  out vec3 vMatData;
  out mat3 vSkinRot;
  void main() {
    int j0 = int(aJoints.x + 0.5), j1 = int(aJoints.y + 0.5), j2 = int(aJoints.z + 0.5), j3 = int(aJoints.w + 0.5);
    mat4 skinMat = uBones[j0]*aWeights.x + uBones[j1]*aWeights.y + uBones[j2]*aWeights.z + uBones[j3]*aWeights.w;
    vec4 wp = skinMat * vec4(aPosition, 1.0);
    if (uShadowPass == 1) {
      float t0 = max(0.0, wp.y - uShadowY) / max(0.28, uSunDir.y);
      vec2 sxz = wp.xz - uSunDir.xz * t0;
      float coastX = 13.5 - sin(sxz.y * 0.09) * 1.8;
      float coastZ = -14.5 + cos(sxz.x * 0.08) * 1.6;
      float inBay = step(0.0, max(sxz.x - coastX, coastZ - sxz.y));
      float groundY = mix(0.028, uShadowY, inBay * step(uShadowY, -0.05));
      float t = max(0.0, wp.y - groundY) / max(0.28, uSunDir.y);
      vec3 sp = wp.xyz - uSunDir * t;
      sp.y = groundY;
      gl_Position = uViewProj * vec4(sp, 1.0);
      vWorldPos = sp; vWorldNormal = vec3(0.0, 1.0, 0.0); vRestPos = aPosition; vMatData = aMatData;
      vSkinRot = mat3(1.0);
      return;
    }
    vSkinRot = mat3(skinMat);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(vSkinRot * aNormal);
    vRestPos = aPosition;
    vMatData = aMatData;
    gl_Position = uViewProj * wp;
  }`;

  const GZ_FS = `#version 300 es
  precision highp float;
  precision highp int;
  in vec3 vWorldPos;
  in vec3 vWorldNormal;
  in vec3 vRestPos;
  in vec3 vMatData;
  in mat3 vSkinRot;
  uniform int uShadowPass;
  uniform vec3 uCamPos;
  uniform vec3 uSunDir;
  uniform float uTime;
  uniform float uDorsalProgress;
  uniform float uDorsalIntensity;
  uniform float uMouthGlow;
  uniform float uBeamPower;
  uniform float uChestEmber;
  uniform float uHitFlash;
  uniform float uFreezeLevel;
  uniform float uGuardGlow;
  uniform vec3 uMuzzlePos;
  uniform vec3 uChestPos;
  out vec4 outColor;

  float hash31(vec3 p) {
    p = fract(p * 0.3183099 + 0.1); p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  // High-definition 2-Nearest 3D Voronoi Scale Sculpt:
  // Returns vec4(domeHeight, exact3DScaleSlope.xyz) & outputs exact polygonal fissure distance in outEdge!
  vec4 voronoi3D(vec3 p, out float outEdge) {
    vec3 i = floor(p), f = fract(p);
    float d1 = 8.0, d2 = 8.0;
    vec3 r1 = vec3(0.0), r2 = vec3(0.0);
    for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec3 nb = vec3(float(x), float(y), float(z));
      vec3 cell = i + nb;
      vec3 jit = vec3(hash31(cell), hash31(cell + 11.3), hash31(cell + 27.9)) * 0.80;
      vec3 r = nb + jit - f;
      float d = dot(r, r);
      if (d < d1) {
        d2 = d1; r2 = r1;
        d1 = d;  r1 = r;
      } else if (d < d2) {
        d2 = d;  r2 = r;
      }
    }
    float l1 = sqrt(max(d1, 1e-6));
    outEdge = dot(0.5 * (r1 + r2), normalize(r2 - r1 + vec3(1e-6)));
    float h = clamp(1.0 - l1 * 1.18, 0.0, 1.0);
    float edgeChisel = 1.0 + 1.45 * (1.0 - smoothstep(0.0, 0.16, outEdge));
    vec3 gradH = (r1 / (l1 + 0.065)) * (1.18 * edgeChisel);
    return vec4(h, gradH);
  }
  float patchVoronoi(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    float dMin = 1.0;
    for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec3 nb = vec3(float(x), float(y), float(z));
      vec3 cell = i + nb;
      vec3 jit = vec3(hash31(cell), hash31(cell + 11.3), hash31(cell + 27.9)) * 0.78;
      vec3 r = nb + jit - f;
      dMin = min(dMin, dot(r, r));
    }
    return clamp(1.0 - sqrt(dMin) * 1.18, 0.0, 1.0);
  }
  void main() {
    if (uShadowPass == 1) { outColor = vec4(0.016, 0.018, 0.022, 0.58); return; }
    float matId = vMatData.x, p1 = vMatData.y, p2 = vMatData.z;
    float camDist = length(uCamPos - vWorldPos);
    float fineDetailKeep = 1.0 - 0.55 * smoothstep(9.0, 24.0, camDist);

    // Sculpted Heisei / -1.0 Tree-Bark Keloid Ridges + Razor-Sharp Polygonal Scale Fissures (Ref: 93ec6626.jpg)
    vec3 barkCoord = vec3(vRestPos.x * 24.0, vRestPos.y * 16.5, vRestPos.z * 24.0)
                   + vec3(sin(vRestPos.y * 9.5 + vRestPos.z * 6.5), 0.0, cos(vRestPos.y * 9.0 - vRestPos.x * 6.5)) * 0.28;
    float bigEdge, fineEdge;
    vec4 vBig = voronoi3D(barkCoord, bigEdge);
    vec4 vFine = voronoi3D(vRestPos * 54.0, fineEdge);

    float rawBigBevel = smoothstep(0.008, 0.145, bigEdge);
    float rawFineBevel = smoothstep(0.008, 0.135, fineEdge);
    float bigBevel = mix(0.30, 1.0, rawBigBevel);
    float fineBevel = mix(0.32, 1.0, rawFineBevel);
    float bigScales = bigBevel * (0.38 + 0.62 * vBig.x);
    float fineScales = fineBevel * (0.42 + 0.58 * vFine.x);
    float h = mix(0.58, bigScales * 0.72 + fineScales * 0.28, 0.70);

    vec3 geomN = normalize(gl_FrontFacing ? vWorldNormal : -vWorldNormal);
    vec3 N = geomN;
    if (matId < 2.5) {
      vec3 restGrad = vec3(vBig.y * 24.0, vBig.z * 16.5, vBig.w * 24.0) * 0.68
                    + (vFine.yzw * 54.0) * (0.28 * fineDetailKeep);
      vec3 worldGrad = vSkinRot * restGrad;
      worldGrad -= geomN * dot(worldGrad, geomN);
      float bumpAmt = (matId > 1.5) ? 0.011 : 0.021;
      N = normalize(geomN - bumpAmt * clamp(worldGrad, vec3(-22.0), vec3(22.0)));
    }

    vec3 albedo = vec3(0.06);
    float sheenPower = 20.0;
    float sheenScale = 0.88;
    vec3 emissive = vec3(0.0);

    if (matId < 1.5) {
      if (matId < 0.5) {
        vec3 crevice = vec3(0.024, 0.025, 0.027);
        vec3 crown = vec3(0.095, 0.097, 0.100);
        if (p2 > 1.18) crown = mix(crown, vec3(0.142, 0.138, 0.128), clamp((p2 - 1.18) * 3.0, 0.0, 0.60));
        albedo = mix(crevice, crown, smoothstep(0.06, 0.82, h)) * clamp(mix(1.0, p2, 0.70), 0.42, 1.14);
      } else {
        albedo = mix(vec3(0.028, 0.028, 0.030), vec3(0.100, 0.097, 0.094), smoothstep(0.08, 0.82, h)) * clamp(mix(1.0, p2, 0.70), 0.48, 1.08);
      }
      // Red Chest Glow ONLY within 2.0s after Atomic Breath OR when F (Overheat Mode) is active!
      float passiveScar = uChestEmber;
      if (passiveScar > 0.005 && p1 > 0.02) {
        float polyCrack = pow(smoothstep(0.145, 0.004, bigEdge), 1.30) + pow(smoothstep(0.10, 0.003, fineEdge), 1.45) * 0.42;
        float deepCrack = max(polyCrack, pow(smoothstep(0.32, 0.02, vBig.x), 1.65) * 0.75);
        float veinPatch = patchVoronoi(vRestPos * 5.2 + vec3(0.0, 0.4, 0.0));
        float mask = smoothstep(0.38, 0.78, veinPatch * 0.78 + p1 * 0.45);
        float wind = 0.48 + 0.52 * sin(vRestPos.y * 11.0 - uTime * 12.0 + veinPatch * 6.28 + fineScales * 3.2);
        float coal = p1 * passiveScar * deepCrack * mask * (0.50 + 0.85 * wind) * 1.65;
        albedo *= mix(1.0, 0.36, clamp(p1 * passiveScar * 0.80, 0.0, 0.75));
        vec3 cCol = mix(vec3(1.25, 0.045, 0.004), vec3(3.10, 0.44, 0.018), smoothstep(0.05, 0.46, coal));
        cCol = mix(cCol, vec3(4.6, 2.15, 0.38), smoothstep(0.46, 0.96, coal));
        float crackHalo = smoothstep(0.24, 0.03, bigEdge) * p1 * passiveScar * mask * 0.32;
        emissive += cCol * clamp(coal * 1.95, 0.0, 4.0) + vec3(0.85, 0.14, 0.02) * crackHalo;
      }
    } else if (matId < 2.5) {
      // Sculpted Charcoal-Root to Weathered Ashen-Bone Dorsal Plates (~30% softer bone etching)
      float boneEtch = mix(0.60, 1.0, rawFineBevel);
      float boneTex = smoothstep(0.10, 0.92, p2 * 0.72 + fineScales * 0.28);
      albedo = mix(vec3(0.016, 0.017, 0.019), vec3(0.205, 0.202, 0.212), boneTex) * boneEtch;
      sheenScale = 0.62;
      float wf = smoothstep(uDorsalProgress + 0.045, uDorsalProgress - 0.13, p1);
      float glow = wf * uDorsalIntensity * p2 * (0.88 + 0.16 * sin(uTime * 24.0 - p1 * 16.0));
      emissive = mix(vec3(0.02, 0.48, 1.0), vec3(0.75, 0.97, 1.0), clamp(glow * 0.62, 0.0, 1.0)) * glow * 2.85;
    } else if (matId < 3.5) {
      // Crisp Natural Weathered Bone-Ivory Teeth & Dark Horn Claws (matches 93ec6626.jpg!)
      albedo = mix(vec3(0.20, 0.085, 0.068), vec3(0.68, 0.62, 0.48), smoothstep(0.06, 0.78, p1));
      sheenPower = 32.0; sheenScale = 0.55;
    } else if (matId < 4.5) {
      vec3 fc = mix(vec3(0.34, 0.095, 0.11), vec3(0.18, 0.020, 0.026), smoothstep(0.26, 0.58, p1));
      fc = mix(fc, vec3(0.018, 0.004, 0.006), smoothstep(0.72, 0.94, p1));
      albedo = fc * clamp(p2, 0.22, 1.0);
      sheenPower = 28.0; sheenScale = 0.65;
      emissive = mix(vec3(0.04, 0.56, 1.0), vec3(0.88, 0.99, 1.0), clamp(uMouthGlow * 0.72, 0.0, 1.0)) * uMouthGlow * 3.4;
    } else {
      vec2 euv = vec2(p1, p2); float er = length(euv);
      vec3 eyeCol = mix(vec3(0.84, 0.54, 0.11), vec3(0.03, 0.025, 0.02), smoothstep(0.54, 0.72, er));
      float pm = 1.0 - smoothstep(0.22, 0.29, er);
      eyeCol = mix(eyeCol, vec3(0.01, 0.01, 0.012), pm);
      albedo = eyeCol;
      emissive = mix(eyeCol * 0.36, vec3(0.5, 0.92, 1.8), clamp(uDorsalIntensity * 0.85 + uBeamPower, 0.0, 1.0));
    }

    float wetMask = smoothstep(-0.35, -0.62, vWorldPos.y);
    albedo *= mix(1.0, 0.68, wetMask);

    if (uFreezeLevel > 0.01) {
      float frostTex = smoothstep(0.20, 0.82, fineScales * 0.65 + (N.y * 0.5 + 0.5) * 0.45);
      albedo = mix(albedo, vec3(0.58, 0.80, 0.94), clamp(uFreezeLevel * (0.55 + 0.45 * frostTex), 0.0, 0.90));
      emissive += vec3(0.16, 0.52, 0.88) * uFreezeLevel * 0.32;
    }

    // Crisp 3D Scale Illumination WITHOUT Whole-Body White Rim or White Glare!
    // Every highlight is multiplied by albedo so crevices stay pitch-black and the monster NEVER glows white!
    vec3 V = normalize(uCamPos - vWorldPos), L = normalize(uSunDir), H = normalize(V + L);
    float ndl = max(dot(N, L), 0.0);
    float wrapNdl = clamp(dot(N, L) * 0.65 + 0.35, 0.0, 1.0) * 0.28 + ndl * 0.72;
    float underAO = mix(0.56, 1.0, smoothstep(-0.68, 0.35, geomN.y));
    vec3 hemi = mix(vec3(0.040, 0.044, 0.050), vec3(0.22, 0.235, 0.255), N.y * 0.5 + 0.5) * underAO;
    float scaleGlint = pow(max(dot(N, H), 0.0), sheenPower) * sheenScale * (0.22 + 0.78 * ndl);
    float wetGlint = wetMask * pow(max(dot(N, H), 0.0), 42.0) * 0.16 * ndl;

    vec3 color = albedo * (hemi + vec3(0.76, 0.79, 0.83) * wrapNdl + vec3(0.82, 0.86, 0.90) * scaleGlint)
               + vec3(0.28, 0.31, 0.34) * wetGlint;

    float md = length(uMuzzlePos - vWorldPos);
    color += (albedo * 1.4 + 0.06) * vec3(0.15, 0.72, 1.45) * ((uMouthGlow * 1.2 + uBeamPower * 2.3) / (0.6 + md * md * 0.65));
    color += emissive + vec3(0.95, 0.58, 0.20) * uHitFlash * 0.28;

    // Unified Dark War-Smoke Fog (matches Ginza city dark smoke — zero milky white haze!)
    float sootPlume = smoothstep(0.28, 0.90, sin(vWorldPos.x * 0.18 - uTime * 0.15) * cos(vWorldPos.z * 0.16 + uTime * 0.11));
    vec3 fogCol = mix(vec3(0.16, 0.175, 0.185), vec3(0.055, 0.060, 0.066), sootPlume * 0.55);
    float fogAmt = clamp((1.0 - exp(-max(0.0, camDist - 15.0) * 0.024)) * 0.78, 0.0, 0.50);
    color = mix(color, fogCol, fogAmt);

    color = (color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14);
    outColor = vec4(pow(clamp(color, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }`;

  // 3. King Ghidorah 58-Bone Skinned Shader (Matte Weathered Antique Bronze-Gold + Dark Soot-Umber Leather Wings)
  const KG_VS = `#version 300 es
  precision highp float;
  precision highp int;
  layout(location = 0) in vec3 aPosition;
  layout(location = 1) in vec3 aNormal;
  layout(location = 2) in vec3 aMatData;
  layout(location = 3) in vec4 aJoints;
  layout(location = 4) in vec4 aWeights;
  uniform mat4 uViewProj;
  uniform mat4 uBones[58];
  uniform int uShadowPass;
  uniform float uShadowY;
  uniform vec3 uSunDir;
  out vec3 vWorldPos;
  out vec3 vWorldNormal;
  out vec3 vRestPos;
  out vec3 vMatData;
  out mat3 vSkinRot;
  void main() {
    int j0 = int(aJoints.x + 0.5), j1 = int(aJoints.y + 0.5), j2 = int(aJoints.z + 0.5), j3 = int(aJoints.w + 0.5);
    mat4 skinMat = uBones[j0]*aWeights.x + uBones[j1]*aWeights.y + uBones[j2]*aWeights.z + uBones[j3]*aWeights.w;
    vec4 wp = skinMat * vec4(aPosition, 1.0);
    if (uShadowPass == 1) {
      float t0 = max(0.0, wp.y - uShadowY) / max(0.28, uSunDir.y);
      vec2 sxz = wp.xz - uSunDir.xz * t0;
      float coastX = 13.5 - sin(sxz.y * 0.09) * 1.8;
      float coastZ = -14.5 + cos(sxz.x * 0.08) * 1.6;
      float inBay = step(0.0, max(sxz.x - coastX, coastZ - sxz.y));
      float groundY = mix(0.028, uShadowY, inBay * step(uShadowY, -0.05));
      float t = max(0.0, wp.y - groundY) / max(0.28, uSunDir.y);
      vec3 sp = wp.xyz - uSunDir * t;
      sp.y = groundY;
      gl_Position = uViewProj * vec4(sp, 1.0);
      vWorldPos = sp; vWorldNormal = vec3(0.0, 1.0, 0.0); vRestPos = aPosition; vMatData = aMatData;
      vSkinRot = mat3(1.0);
      return;
    }
    vSkinRot = mat3(skinMat);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(vSkinRot * aNormal);
    vRestPos = aPosition;
    vMatData = aMatData;
    gl_Position = uViewProj * wp;
  }`;

  const KG_FS = `#version 300 es
  precision highp float;
  precision highp int;
  in vec3 vWorldPos;
  in vec3 vWorldNormal;
  in vec3 vRestPos;
  in vec3 vMatData;
  in mat3 vSkinRot;
  uniform int uShadowPass;
  uniform vec3 uCamPos;
  uniform vec3 uSunDir;
  uniform float uTime;
  uniform float uNeckProgress;
  uniform float uNeckIntensity;
  uniform float uMouthGlow;
  uniform float uBeamPower;
  uniform float uResidualSpark;
  uniform float uHitFlash;
  uniform float uFreezeLevel;
  uniform float uEvadeGlow;
  uniform float uBlueGravGlow;
  uniform vec3 uMuzzle0;
  uniform vec3 uMuzzle1;
  uniform vec3 uMuzzle2;
  out vec4 outColor;

  float hash31(vec3 p) {
    p = fract(p * 0.3183099 + 0.1); p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  vec4 voronoi3D(vec3 p, out float outEdge) {
    vec3 i = floor(p), f = fract(p);
    float d1 = 8.0, d2 = 8.0;
    vec3 r1 = vec3(0.0), r2 = vec3(0.0);
    for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec3 nb = vec3(float(x), float(y), float(z));
      vec3 cell = i + nb;
      vec3 jit = vec3(hash31(cell), hash31(cell + 11.3), hash31(cell + 27.9)) * 0.80;
      vec3 r = nb + jit - f;
      float d = dot(r, r);
      if (d < d1) {
        d2 = d1; r2 = r1;
        d1 = d;  r1 = r;
      } else if (d < d2) {
        d2 = d;  r2 = r;
      }
    }
    float l1 = sqrt(max(d1, 1e-6));
    outEdge = dot(0.5 * (r1 + r2), normalize(r2 - r1 + vec3(1e-6)));
    float h = clamp(1.0 - l1 * 1.18, 0.0, 1.0);
    float edgeChisel = 1.0 + 1.40 * (1.0 - smoothstep(0.0, 0.15, outEdge));
    vec3 gradH = (r1 / (l1 + 0.065)) * (1.18 * edgeChisel);
    return vec4(h, gradH);
  }
  void main() {
    if (uShadowPass == 1) { outColor = vec4(0.016, 0.018, 0.022, 0.58); return; }
    float matId = vMatData.x, p1 = vMatData.y, p2 = vMatData.z;
    float camDist = length(uCamPos - vWorldPos);
    float fineDetailKeep = 1.0 - 0.55 * smoothstep(9.0, 24.0, camDist);

    // Razor-Sharp 3D Voronoi Dragon Scales + Leather Cells (zero blurriness, zero 2x2 quad blockiness!)
    float bigEdge, fineEdge, leatherEdge;
    vec4 vBig = voronoi3D(vRestPos * 26.0, bigEdge);
    vec4 vFine = voronoi3D(vRestPos * 58.0, fineEdge);
    vec4 vLeather = voronoi3D(vRestPos * 15.0, leatherEdge);

    float bigScales = mix(0.30, 1.0, smoothstep(0.008, 0.145, bigEdge)) * (0.38 + 0.62 * vBig.x);
    float fineScales = mix(0.32, 1.0, smoothstep(0.008, 0.135, fineEdge)) * (0.42 + 0.58 * vFine.x);
    float leatherCells = mix(0.32, 1.0, smoothstep(0.010, 0.16, leatherEdge)) * (0.42 + 0.58 * vLeather.x);

    float bandCoord = (p1 < 0.142) ? (vRestPos.y * 58.0) : (p1 * 155.0);
    float scuteBands = 0.5 + 0.5 * sin(bandCoord + cos(vRestPos.x * 16.0) * 0.45);
    float hornFlute = 0.5 + 0.5 * sin(p1 * 32.0 + fineScales * 2.2);

    float rawH = (matId > 0.5 && matId < 1.5)
      ? (scuteBands * 0.72 + fineScales * 0.28)
      : (matId > 1.5 && matId < 2.5)
        ? (leatherCells * 0.65 + fineScales * 0.35)
        : (matId > 2.5 && matId < 3.5 && p2 < 0.5)
          ? (hornFlute * 0.45 + fineScales * 0.55)
          : (bigScales * 0.72 + fineScales * 0.28);
    // ~30% gentler scale & scute-band contrast across Ghidorah!
    float h = mix(0.56, rawH, 0.70);

    vec3 geomN = normalize(gl_FrontFacing ? vWorldNormal : -vWorldNormal);
    vec3 N = geomN;
    if (matId < 2.5 || (matId < 3.5 && p2 < 0.5)) {
      vec3 restGrad = (matId > 1.5 && matId < 2.5)
        ? (vLeather.yzw * 15.0 * 0.60 + vFine.yzw * 58.0 * 0.22 * fineDetailKeep)
        : (vBig.yzw * 26.0 * 0.65 + vFine.yzw * 58.0 * 0.26 * fineDetailKeep);
      vec3 worldGrad = vSkinRot * restGrad;
      worldGrad -= geomN * dot(worldGrad, geomN);
      float bumpAmt = (matId > 1.5 && matId < 2.5) ? 0.010 : 0.018;
      N = normalize(geomN - bumpAmt * clamp(worldGrad, vec3(-22.0), vec3(22.0)));
    }

    // Rich Weathered Antique Gold-Bronze Scales & Deep Veined Dragon Leather (~30% softer line contrast)
    vec3 albedo = vec3(0.25, 0.18, 0.06);
    float specPower = 26.0;
    float specScale = 0.88;
    vec3 emissive = vec3(0.0);

    if (matId < 0.5) {
      albedo = mix(vec3(0.088, 0.060, 0.019), vec3(0.345, 0.250, 0.085), smoothstep(0.08, 0.82, h)) * clamp(mix(1.0, p2, 0.70), 0.52, 1.12);
      specScale = 0.94;
    } else if (matId < 1.5) {
      albedo = mix(vec3(0.125, 0.088, 0.028), vec3(0.39, 0.286, 0.102), smoothstep(0.08, 0.78, h)) * clamp(mix(1.0, p2, 0.70), 0.64, 1.10);
      specScale = 0.98;
    }
    if (matId < 1.5 && (uNeckIntensity > 0.01 || uResidualSpark > 0.02) && p1 > 0.02) {
      float wf = smoothstep(uNeckProgress + 0.06, uNeckProgress - 0.14, p1);
      float crack = max(smoothstep(0.14, 0.004, bigEdge), smoothstep(0.36, 0.04, vBig.x));
      float elec = wf * uNeckIntensity * (0.45 + 0.85 * crack) + uResidualSpark * crack * pow(max(0.0, sin(uTime * 38.0 + vRestPos.y * 31.0)), 6.0);
      emissive += mix(vec3(1.4, 0.82, 0.08), vec3(2.8, 2.55, 1.35), clamp(elec * 0.6, 0.0, 1.0)) * elec * 1.85;
    } else if (matId >= 1.5 && matId < 2.5) {
      vec3 leather = mix(vec3(0.062, 0.028, 0.020), vec3(0.155, 0.069, 0.043), smoothstep(0.10, 0.84, h));
      vec3 goldRib = mix(vec3(0.095, 0.064, 0.020), vec3(0.325, 0.235, 0.080), smoothstep(0.08, 0.82, h));
      float wb = smoothstep(0.04, 0.45, p1);
      albedo = mix(goldRib, leather, wb);
      specScale = mix(0.88, 0.26, wb);
      specPower = mix(26.0, 14.0, wb);
    } else if (matId >= 2.5 && matId < 3.5) {
      if (p2 < 0.5) {
        albedo = mix(vec3(0.105, 0.072, 0.023), vec3(0.365, 0.265, 0.092), smoothstep(0.12, 0.82, h));
        specScale = 0.90;
      } else {
        albedo = mix(vec3(0.26, 0.19, 0.08), vec3(0.60, 0.52, 0.35), smoothstep(0.06, 0.76, p1));
        specScale = 0.55;
      }
    } else if (matId >= 3.5 && matId < 4.5) {
      albedo = mix(vec3(0.42, 0.14, 0.16), vec3(0.09, 0.016, 0.024), smoothstep(0.18, 0.82, p1)) * clamp(p2, 0.35, 1.0);
      specScale = 0.70;
      emissive = vec3(2.4, 1.9, 0.5) * uMouthGlow * 2.0;
    } else if (matId >= 4.5) {
      vec2 euv = vec2(p1, p2); float er = length(euv);
      vec3 eyeCol = mix(vec3(1.0, 0.25, 0.05), vec3(0.04, 0.01, 0.01), smoothstep(0.58, 0.78, er));
      albedo = eyeCol;
      emissive = mix(eyeCol * 1.15, vec3(2.8, 2.35, 0.85), clamp(uNeckIntensity * 0.8 + uBeamPower, 0.0, 1.0));
    }

    float wetMask = smoothstep(-0.35, -0.62, vWorldPos.y);
    albedo *= mix(1.0, 0.72, wetMask);

    if (uFreezeLevel > 0.01) {
      float frostTex = smoothstep(0.20, 0.82, fineScales * 0.65 + (N.y * 0.5 + 0.5) * 0.45);
      albedo = mix(albedo, vec3(0.60, 0.82, 0.95), clamp(uFreezeLevel * (0.58 + 0.42 * frostTex), 0.0, 0.90));
      emissive += vec3(0.18, 0.56, 0.92) * uFreezeLevel * 0.34;
    }

    // Crisp 3D Dragon Scale Shading WITHOUT Whole-Body White Fresnel Rim or White Sky Wash!
    // Highlights are strictly tinted by albedo so golden scales glisten antique-gold (never white!) and shadow sides stay deep dark!
    vec3 V = normalize(uCamPos - vWorldPos), L = normalize(uSunDir), H = normalize(V + L);
    vec3 R = reflect(-V, N);
    float ndl = max(dot(N, L), 0.0);
    float wrapNdl = clamp(dot(N, L) * 0.62 + 0.38, 0.0, 1.0) * 0.25 + ndl * 0.75;
    float underAO = mix(0.55, 1.0, smoothstep(-0.68, 0.35, geomN.y));
    vec3 hemi = mix(vec3(0.042, 0.045, 0.050), vec3(0.22, 0.235, 0.255), N.y * 0.5 + 0.5) * underAO;
    float goldSpec = pow(max(dot(N, H), 0.0), specPower) * specScale * ndl;
    float subtleBronzeEnv = clamp(R.y * 0.5 + 0.5, 0.0, 1.0) * 0.18 * specScale;
    float wetGlint = wetMask * pow(max(dot(N, H), 0.0), 42.0) * 0.16 * ndl;

    vec3 color = albedo * (hemi + vec3(0.76, 0.78, 0.80) * wrapNdl + vec3(1.05, 0.98, 0.86) * goldSpec + subtleBronzeEnv)
               + vec3(0.28, 0.31, 0.34) * wetGlint;

    float gp = uMouthGlow * 0.9 + uBeamPower * 2.2;
    if (gp > 0.01) {
      vec3 ml[3] = vec3[3](uMuzzle0, uMuzzle1, uMuzzle2);
      for (int i = 0; i < 3; i++) {
        float d = length(ml[i] - vWorldPos);
        color += (albedo * 1.3 + 0.06) * vec3(1.35, 0.98, 0.25) * (gp / (0.8 + d * d * 0.55));
      }
    }
    if (uBlueGravGlow > 0.01) {
      float d0 = length(uMuzzle0 - vWorldPos);
      color += (albedo * 1.1 + 0.10) * vec3(0.16, 0.76, 1.95) * ((uBlueGravGlow * 2.5) / (0.45 + d0 * d0 * 0.65));
      if (matId >= 3.5 && matId < 4.5 && d0 < 1.15) {
        emissive += vec3(0.25, 1.15, 2.8) * uBlueGravGlow * 1.8;
      }
    }
    color += emissive + vec3(0.25, 0.70, 1.3) * uHitFlash * 0.26;

    // Unified Dark War-Smoke Fog (matches Ginza city dark smoke — zero milky white haze!)
    float sootPlume = smoothstep(0.28, 0.90, sin(vWorldPos.x * 0.18 - uTime * 0.15) * cos(vWorldPos.z * 0.16 + uTime * 0.11));
    vec3 fogCol = mix(vec3(0.16, 0.175, 0.185), vec3(0.055, 0.060, 0.066), sootPlume * 0.55);
    float fogAmt = clamp((1.0 - exp(-max(0.0, camDist - 15.0) * 0.024)) * 0.78, 0.0, 0.50);
    color = mix(color, fogCol, fogAmt);

    color = (color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14);
    outColor = vec4(pow(clamp(color, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }`;

  // 4. 1949 War-Torn Ginza High-Detail Procedural Architecture & Seawall Shader
  const ENV_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 aPosition;
  layout(location = 1) in vec3 aNormal;
  layout(location = 2) in vec4 aColor;
  uniform mat4 uViewProj;
  out vec3 vWorldPos;
  out vec3 vNormal;
  out vec4 vColor;
  void main() {
    vWorldPos = aPosition;
    vNormal = aNormal;
    vColor = aColor;
    gl_Position = uViewProj * vec4(aPosition, 1.0);
  }`;

  const ENV_FS = `#version 300 es
  precision highp float;
  in vec3 vWorldPos;
  in vec3 vNormal;
  in vec4 vColor;
  uniform vec3 uCamPos;
  uniform vec3 uSunDir;
  uniform float uTime;
  uniform float uGzBeamPwr;
  uniform vec3 uGzMuzzle;
  uniform vec3 uGzHit;
  uniform float uKgBeamPwr;
  uniform vec3 uKgHit0;
  uniform vec3 uKgHit1;
  uniform vec3 uKgHit2;
  out vec4 outColor;

  float hash21(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  vec3 closestSeg(vec3 p, vec3 a, vec3 b) {
    vec3 ab = b - a;
    float t = clamp(dot(p - a, ab) / max(1e-4, dot(ab, ab)), 0.0, 1.0);
    return a + ab * t;
  }
  void main() {
    vec3 N = normalize(vNormal);
    vec3 base = vColor.rgb;
    vec3 emi = vec3(0.0);
    float tag = vColor.a;
    float specAmt = 0.08;

    if (tag < 0.15) {
      // 1949 Ginza Scorched Damp Asphalt, Soot-Stained Stone Paving & Sloped Seabed!
      if (vWorldPos.y < -0.25) {
        float sand = 0.85 + 0.30 * sin(vWorldPos.x * 3.5 + sin(vWorldPos.z * 2.0)) * cos(vWorldPos.z * 3.1);
        base = mix(vec3(0.065, 0.072, 0.068), vec3(0.025, 0.035, 0.042), smoothstep(-0.6, -2.0, vWorldPos.y)) * sand;
      } else {
        base = base * 0.72;
        float fineTile = step(0.06, fract(vWorldPos.x * 1.5)) * step(0.06, fract(vWorldPos.z * 1.5));
        vec2 g2 = abs(fract(vWorldPos.xz * 0.25 - 0.5) - 0.5) / max(vec2(1e-4), fwidth(vWorldPos.xz * 0.25));
        float blockLine = 1.0 - min(min(g2.x, g2.y), 1.0);
        float grit = 0.78 + 0.34 * hash21(floor(vWorldPos.xz * 4.5));
        float crack = smoothstep(0.92, 0.99, sin(vWorldPos.x * 2.7 + sin(vWorldPos.z * 3.3) * 1.8) * cos(vWorldPos.z * 2.3));
        float dampPatch = smoothstep(0.35, 0.82, sin(vWorldPos.x * 0.42 + cos(vWorldPos.z * 0.37)) * cos(vWorldPos.z * 0.48));
        base *= grit * mix(0.84, 1.02, fineTile) * (1.0 - crack * 0.42) * mix(1.0, 0.68, dampPatch);
        base = mix(base, vec3(0.045, 0.046, 0.048), blockLine * 0.42 * exp(-length(vWorldPos.xz) * 0.025));
        specAmt = mix(0.10, 0.42, dampPatch);
      }
    } else if (tag < 0.35) {
      // Bomb Crater Smoldering Charcoal Embers!
      float pulse = 0.72 + 0.28 * sin(uTime * 5.2 + vWorldPos.x * 4.0 + vWorldPos.z * 4.0);
      emi += vec3(1.45, 0.32, 0.04) * pulse;
    } else if (tag >= 0.40 && tag < 0.65) {
      // Soot-Weathered Concrete Seawall Cliff, Architectural Stone Trim, Piers & Industrial Oil Tanks
      base = base * 0.82;
      float seamH = smoothstep(0.0, 0.08, abs(fract(vWorldPos.y * 3.2) - 0.5));
      float concreteNoise = 0.84 + 0.28 * hash21(floor(vWorldPos.xz * 7.0 + vWorldPos.y * 7.0));
      base *= concreteNoise * mix(0.80, 1.0, seamH);
      float tideWet = exp(-pow((vWorldPos.y - (-0.52)) * 3.8, 2.0));
      base = mix(base, base * vec3(0.38, 0.44, 0.40), tideWet * 0.72);
      specAmt = mix(0.14, 0.45, tideWet);
    } else if (tag >= 0.65 && tag < 0.80) {
      // Wako Clock Faces, Streetlamps & Warning Beacons
      emi += base * 0.95;
    } else if (tag >= 0.80 && tag < 0.92) {
      // Weathered Industrial Frosted-Steel Liquid Nitrogen Cryo Towers (tag = 0.85)
      float frost = 0.84 + 0.20 * sin(vWorldPos.y * 16.0 + vWorldPos.x * 9.0);
      base *= 0.48 * frost;
      emi += vec3(0.05, 0.22, 0.36) * (1.0 - smoothstep(0.0, 1.8, vWorldPos.y));
      specAmt = 0.52;
    } else if (tag >= 0.95) {
      // Gritty 1949 War-Torn Ginza Brick & Soot-Stained Stone Building Facades!
      base = base * 0.78;
      float isRedBrick = step(0.10, base.r - base.b);
      vec2 wallCoord = vec2(dot(vWorldPos.xz, vec2(N.z, -N.x)), vWorldPos.y);

      if (abs(N.y) < 0.5) {
        float rowScale = mix(6.5, 14.0, isRedBrick);
        float colScale = mix(2.2, 5.5, isRedBrick);
        float rowId = floor(wallCoord.y * rowScale);
        vec2 brickUV = vec2(wallCoord.x * colScale + mod(rowId, 2.0) * 0.5, wallCoord.y * rowScale);
        vec2 bf = fract(brickUV);
        float mortar = step(0.07, bf.x) * step(bf.x, 0.93) * step(0.10, bf.y) * step(bf.y, 0.90);
        float brickTone = 0.82 + 0.28 * hash21(floor(brickUV));
        vec3 mortarCol = mix(vec3(0.14, 0.14, 0.135), vec3(0.21, 0.195, 0.18), isRedBrick);
        base = mix(mortarCol, base * brickTone, mortar);

        vec2 winUV = vec2(wallCoord.x * 2.8, vWorldPos.y * 3.2);
        vec2 wCell = floor(winUV), wf = fract(winUV);
        float hasWin = step(0.22, wf.x) * step(wf.x, 0.78) * step(0.20, wf.y) * step(wf.y, 0.78) * step(0.28, vWorldPos.y);
        float sill = step(0.17, wf.x) * step(wf.x, 0.83) * step(0.14, wf.y) * step(wf.y, 0.20) * step(0.28, vWorldPos.y);
        if (sill > 0.5) {
          base = mix(base, vec3(0.22, 0.21, 0.20), 0.75);
        } else if (hasWin > 0.5) {
          float rnd = hash21(wCell);
          float muntin = step(abs(wf.x - 0.5), 0.035) + step(abs(wf.y - 0.50), 0.035);
          if (muntin > 0.5 && rnd < 0.72) {
            base = vec3(0.08, 0.08, 0.078);
          } else {
            float intactGlass = step(0.60, rnd) * step(0.35, hash21(wCell + floor(wf * 3.0)));
            vec3 skyGlass = vec3(0.22, 0.25, 0.28) * (0.7 + 0.3 * wf.y);
            base = mix(base * 0.10, skyGlass, intactGlass * 0.72);
            specAmt = mix(0.04, 0.58, intactGlass);
            if (rnd > 0.92) {
              float flk = 0.68 + 0.32 * sin(uTime * 8.0 + rnd * 40.0);
              emi += vec3(0.95, 0.28, 0.04) * flk * 0.65;
            }
          }
        }
        float soot = smoothstep(0.95, 2.65, vWorldPos.y) * (0.65 + 0.35 * sin(wallCoord.x * 3.1));
        base *= mix(1.0, 0.40, soot);
      } else {
        float roofGrit = 0.75 + 0.34 * hash21(floor(vWorldPos.xz * 6.0));
        base *= roofGrit * 0.78;
      }

      float heat = max(0.0, tag - 1.0);
      if (heat > 0.01) {
        base *= mix(1.0, 0.62, clamp(heat, 0.0, 1.0));
        emi += vec3(0.42, 0.045, 0.008) * heat;
      }
    }

    // Godzilla -1.0 Desaturated 1949 War-Film Color Grade!
    float baseLuma = dot(base, vec3(0.299, 0.587, 0.114));
    base = mix(base, vec3(baseLuma * 0.96, baseLuma * 0.99, baseLuma * 1.03), 0.52);

    vec3 L = normalize(uSunDir);
    vec3 V = normalize(uCamPos - vWorldPos);
    vec3 H = normalize(L + V);
    float ndl = max(dot(N, L), 0.0);
    float spec = pow(max(dot(N, H), 0.0), 28.0) * specAmt;
    // High-Contrast Moody Storm Hemisphere + Cool Silver Cloud-Break Light
    vec3 hemi = mix(vec3(0.052, 0.055, 0.060), vec3(0.22, 0.235, 0.255), N.y * 0.5 + 0.5);
    vec3 col = base * (hemi + vec3(0.76, 0.79, 0.82) * ndl) + vec3(0.38, 0.41, 0.45) * spec + emi;

    if (uGzBeamPwr > 0.01) {
      vec3 cp = closestSeg(vWorldPos, uGzMuzzle, uGzHit);
      float d = length(cp - vWorldPos);
      col += (base * 1.6 + 0.06) * vec3(0.18, 0.78, 1.65) * ((uGzBeamPwr * 3.4) / (0.6 + d * d * 0.32));
    }
    if (uKgBeamPwr > 0.01) {
      vec3 kh[3] = vec3[3](uKgHit0, uKgHit1, uKgHit2);
      for (int i = 0; i < 3; i++) {
        float d = length(kh[i] - vWorldPos);
        col += (base * 1.6 + 0.06) * vec3(1.45, 1.05, 0.22) * ((uKgBeamPwr * 2.2) / (0.7 + d * d * 0.35));
      }
    }

    // Thick Drifting Storm Smoke & Low-Lying Ginza Dust Mist (matches Reference Image 2!)
    float camDist = length(uCamPos - vWorldPos);
    vec2 mistUV = vWorldPos.xz * 0.085 + vec2(uTime * 0.055, -uTime * 0.038);
    float mistBillow = 0.55 + 0.45 * sin(mistUV.x * 3.1 + cos(mistUV.y * 2.7)) * cos(mistUV.y * 2.3 - sin(mistUV.x * 2.1));
    float sootPlume = smoothstep(0.28, 0.90, sin(vWorldPos.x * 0.18 - uTime * 0.15) * cos(vWorldPos.z * 0.16 + uTime * 0.11));
    float distFog = 1.0 - exp(-max(0.0, camDist - 7.0) * 0.034);
    float groundHaze = exp(-max(0.0, vWorldPos.y) * 0.42) * smoothstep(5.0, 22.0, camDist) * (0.28 + 0.26 * mistBillow);
    float fogAmt = clamp(distFog * (0.80 + 0.22 * mistBillow) + groundHaze, 0.0, 0.90);
    // Moody charcoal-to-silver-slate war smoke mist (keeps city silhouettes dark & dramatic, not washed-out white!)
    vec3 fogCol = mix(vec3(0.18, 0.195, 0.205), vec3(0.055, 0.060, 0.066), sootPlume * 0.58);
    fogCol = mix(fogCol, vec3(0.28, 0.30, 0.31), smoothstep(22.0, 48.0, camDist) * 0.45);
    col = mix(col, fogCol, fogAmt);
    col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
    outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }`;

  // 5. High-Detail Tokyo Bay Gerstner Ocean Surface Shader (y = -0.58, Depth Tint, Surf Foam & Wading Wakes!)
  const WATER_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 aPosition;
  uniform mat4 uViewProj;
  uniform float uTime;
  out vec3 vWorldPos;
  void main() {
    vec3 p = aPosition;
    // Multi-directional Gerstner-like swell displacement
    float w1 = sin(p.x * 0.75 + p.z * 0.35 + uTime * 2.1) * 0.055;
    float w2 = cos(p.x * 0.42 - p.z * 0.92 + uTime * 1.7) * 0.045;
    float w3 = sin((p.x - p.z) * 1.65 - uTime * 2.9) * 0.022;
    p.x -= cos(p.x * 0.75 + p.z * 0.35 + uTime * 2.1) * 0.035;
    p.z -= sin(p.x * 0.42 - p.z * 0.92 + uTime * 1.7) * 0.035;
    p.y += w1 + w2 + w3;
    vWorldPos = p;
    gl_Position = uViewProj * vec4(p, 1.0);
  }`;

  const WATER_FS = `#version 300 es
  precision highp float;
  in vec3 vWorldPos;
  uniform vec3 uCamPos;
  uniform vec3 uSunDir;
  uniform float uTime;
  uniform vec3 uGzPos;
  uniform vec3 uKgPos;
  uniform float uGzBeamPwr;
  uniform vec3 uGzHit;
  uniform float uKgBeamPwr;
  uniform vec3 uKgHit0;
  out vec4 outColor;

  float hash21(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float noise2(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
               mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  void main() {
    float x = vWorldPos.x, z = vWorldPos.z;
    float coastX = 13.5 - sin(z * 0.09) * 1.8;
    float coastZ = -14.5 + cos(x * 0.08) * 1.6;
    float dBay = max(x - coastX, coastZ - z);
    if (dBay < -0.35) discard;

    // 5-octave crisp ocean wind-chop & swell normals
    float w1 = cos(x * 1.4 + z * 0.6 + uTime * 2.4) * 0.085;
    float w2 = -sin(x * 0.8 - z * 1.9 + uTime * 2.0) * 0.080;
    float w3 = cos((x + z) * 3.6 - uTime * 3.6) * 0.052;
    float w4 = sin((x * 5.8 - z * 4.4) + uTime * 4.5) * 0.032;
    float rip = noise2(vWorldPos.xz * 2.8 + vec2(uTime * 0.6, -uTime * 0.45)) - 0.5;
    vec3 N = normalize(vec3(w1 + w3 + w4 + rip * 0.05, 1.0, w2 + w3 - w4 + rip * 0.05));

    vec3 V = normalize(uCamPos - vWorldPos);
    vec3 R = reflect(-V, N);
    float fres = 0.05 + 0.95 * pow(1.0 - max(dot(N, V), 0.0), 4.2);

    // Depth-dependent Stormy Tokyo Bay water absorption (murky dark slate-jade -> deep storm navy!)
    float depthFactor = smoothstep(0.0, 18.0, max(0.0, dBay));
    vec3 shallowCol = vec3(0.038, 0.075, 0.078);
    vec3 deepCol = vec3(0.014, 0.030, 0.045);
    vec3 waterBody = mix(shallowCol, deepCol, depthFactor);

    // Stormy charcoal-to-silver sky reflection
    vec3 skyRef = mix(vec3(0.42, 0.44, 0.45), vec3(0.14, 0.16, 0.18), clamp(R.y * 1.5, 0.0, 1.0));
    vec3 col = mix(waterBody, skyRef, clamp(fres * 0.86, 0.0, 0.90));

    // Diffused silver-white storm-cloud glint across wave crests
    vec3 H = normalize(V + normalize(uSunDir));
    col += vec3(0.62, 0.66, 0.69) * pow(max(dot(N, H), 0.0), 72.0) * 0.78;

    // Whitecap foam on steep offshore wave crests + Seawall Shoreline Crashing Surf!
    float foamNoise = noise2(vWorldPos.xz * 2.2 - vec2(uTime * 0.5, uTime * 0.3));
    float crestFoam = smoothstep(0.11, 0.16, w1 + w3 + foamNoise * 0.08) * 0.38;
    float shoreWaves = sin(max(0.0, dBay) * 4.8 - uTime * 3.4);
    float shoreFoam = exp(-max(0.0, dBay) * 0.85) * smoothstep(-0.2, 0.65, shoreWaves + foamNoise * 0.55);
    col = mix(col, vec3(0.84, 0.88, 0.90), clamp(shoreFoam * 0.78 + crestFoam, 0.0, 0.85));

    // Kaiju Wading White Foam Collar & Expanding Concentric Wake Rings!
    float dGz = length(vWorldPos.xz - uGzPos.xz);
    if (uGzPos.y < -0.35 && dGz < 5.2) {
      float collar = exp(-max(0.0, dGz - 1.1) * 1.8) * (0.65 + 0.35 * foamNoise);
      float ring = sin(dGz * 5.8 - uTime * 6.2) * exp(-dGz * 0.52);
      col = mix(col, vec3(0.86, 0.90, 0.93), clamp(collar * 0.75 + max(0.0, ring) * 0.48, 0.0, 0.85));
    }
    float dKg = length(vWorldPos.xz - uKgPos.xz);
    if (uKgPos.y < 1.2 && dKg < 5.8) {
      float subFactor = uKgPos.y < -0.35 ? 1.0 : 0.45;
      float collar = exp(-max(0.0, dKg - 1.25) * 1.6) * (0.65 + 0.35 * foamNoise) * subFactor;
      float ring = sin(dKg * 5.4 - uTime * 6.8) * exp(-dKg * 0.48) * subFactor;
      col = mix(col, vec3(0.86, 0.90, 0.93), clamp(collar * 0.75 + max(0.0, ring) * 0.48, 0.0, 0.85));
    }

    if (uGzBeamPwr > 0.01) {
      float d = length(uGzHit.xz - vWorldPos.xz);
      col += vec3(0.15, 0.75, 1.6) * (uGzBeamPwr * 2.2 / (1.0 + d * d * 0.25));
    }
    if (uKgBeamPwr > 0.01) {
      float d = length(uKgHit0.xz - vWorldPos.xz);
      col += vec3(1.4, 1.0, 0.22) * (uKgBeamPwr * 2.0 / (1.0 + d * d * 0.25));
    }

    float camDist = length(uCamPos - vWorldPos);
    float alpha = mix(0.80, 0.95, clamp(depthFactor * 0.7 + fres * 0.5, 0.0, 1.0));
    col = mix(col, vec3(0.17, 0.185, 0.195), clamp(1.0 - exp(-max(0.0, camDist - 7.5) * 0.032), 0.0, 0.88));
    col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
    outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), alpha);
  }`;

  // 6. Unified Volumetric Beams, Sparks, Splash, Shockwave & 3D Levitating Rubble VFX Shader
  const VFX_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 aPosition;
  layout(location = 1) in vec3 aUVMode;
  uniform mat4 uViewProj;
  uniform mat4 uModel;
  uniform float uTime;
  uniform float uSeed;
  out vec3 vUVMode;
  out vec3 vLocalPos;
  void main() {
    vec3 pos = aPosition;
    float mode = aUVMode.z;
    if (mode > 9.5 && mode < 13.5) {
      float z = aUVMode.y;
      float env = sin(clamp(z * 1.15, 0.0, 1.0) * 3.14159) * 0.85 + 0.15 * z;
      float jagX = sin(z * 26.0 - uTime * 52.0 + uSeed) * 0.18 + cos(z * 61.0 + uTime * 78.0 - uSeed * 2.1) * 0.09;
      float jagY = cos(z * 23.0 - uTime * 47.0 + uSeed * 1.7) * 0.18 + sin(z * 57.0 - uTime * 83.0 + uSeed * 3.3) * 0.09;
      bool isAura = (mode > 10.5 && mode < 11.5) || (mode > 12.5);
      float amp = isAura ? 1.48 : 0.86;
      pos.x += jagX * env * amp;
      pos.y += jagY * env * amp;
    }
    vUVMode = aUVMode;
    vLocalPos = aPosition;
    gl_Position = uViewProj * (uModel * vec4(pos, 1.0));
  }`;

  const VFX_FS = `#version 300 es
  precision highp float;
  in vec3 vUVMode;
  in vec3 vLocalPos;
  uniform float uTime;
  uniform float uSeed;
  uniform float uPower;
  uniform vec4 uTint;
  out vec4 outColor;
  void main() {
    float u = vUVMode.x, v = vUVMode.y, mode = vUVMode.z;
    if (mode < 0.5) {
      float taper = smoothstep(0.0, 0.04, v) * smoothstep(1.0, 0.92, v);
      float wave = 0.90 + 0.10 * sin(v * 38.0 - uTime * 48.0);
      outColor = vec4(vec3(0.82, 0.97, 1.0) * uPower * taper * wave * 1.5, 1.0);
    } else if (mode < 1.5) {
      float plasma = 0.55 + 0.45 * sin(u * 18.85 + v * 28.0 - uTime * 38.0) * cos(u * 12.56 - v * 19.0 + uTime * 26.0);
      float taper = smoothstep(0.0, 0.06, v) * smoothstep(1.0, 0.85, v);
      vec3 col = mix(vec3(0.02, 0.44, 1.0), vec3(0.34, 0.86, 1.0), plasma);
      outColor = vec4(col * uPower * taper * (0.45 + 0.55 * plasma), 1.0);
    } else if (mode < 2.5) {
      vec2 d = vec2(u, v) * 2.0 - 1.0;
      float r2 = dot(d, d);
      if (r2 > 1.0) discard;
      outColor = vec4(uTint.rgb, uTint.a * pow(1.0 - r2, 1.55));
    } else if (mode < 3.5) {
      vec2 d = vec2(u, v) * 2.0 - 1.0;
      float r = length(d);
      if (r > 1.0) discard;
      float ring = exp(-pow((r - 0.65) / 0.16, 2.0)) + exp(-r * 3.2) * 0.75;
      outColor = vec4(uTint.rgb * ring * uPower * 1.5, ring * uPower);
    } else if (mode < 4.5) {
      vec2 d = vec2(u, v) * 2.0 - 1.0;
      float r = length(d);
      if (r > 1.0) discard;
      float sp = exp(-r * 3.4);
      outColor = vec4(uTint.rgb * sp * uPower * 1.6, sp);
    } else if (mode < 5.5) {
      // 5: 3D Solid Concrete/Building Rubble Block Levitated by Gravity Field!
      vec3 fn = normalize(cross(dFdx(vLocalPos), dFdy(vLocalPos)));
      float lit = 0.55 + 0.45 * abs(fn.y) + 0.25 * abs(fn.x);
      vec3 rockCol = uTint.rgb * lit + vec3(0.10, 0.38, 0.85) * uPower * 0.42;
      outColor = vec4(rockCol, uTint.a);
    } else if (mode < 6.5) {
      // 6: 5-Second Molten Red Scorch Mark & Soot Decal on Ground / Building Walls!
      vec2 p = vec2(u, v) * 2.0 - 1.0;
      float ang = atan(p.y, p.x);
      float jag = 0.84 + 0.15 * sin(ang * 7.0 + uSeed * 4.1) * cos(ang * 11.0 - uSeed * 2.7)
                + 0.07 * sin(p.x * 13.0 + p.y * 11.0 + uSeed * 1.7);
      float r = length(p) / max(0.35, jag);
      if (r > 1.0) discard;
      float fade = clamp(uPower, 0.0, 1.0);
      float ember = pow(fade, 1.05);
      float fissure = 0.52 + 0.48 * sin(p.x * 17.0 + sin(p.y * 13.0 + uSeed)) * cos(p.y * 16.0 - sin(p.x * 12.0));
      float pulse = 0.92 + 0.08 * sin(uTime * 6.5 + uSeed * 5.3 + r * 8.0);
      float sootAlpha = smoothstep(1.0, 0.28, r) * fade * 0.86;
      float redMask = smoothstep(0.86, 0.06, r) * (0.62 + 0.38 * fissure) * ember * pulse;
      float coreHot = smoothstep(0.42, 0.0, r) * ember;
      vec3 sootCol = vec3(0.020, 0.014, 0.013);
      vec3 redGlow = mix(vec3(0.88, 0.07, 0.015), vec3(1.0, 0.30, 0.045), coreHot);
      vec3 col = mix(sootCol, redGlow, clamp(redMask * 1.45, 0.0, 1.0));
      float a = clamp(max(sootAlpha, redMask * 0.95), 0.0, 0.95);
      outColor = vec4(col, a);
    } else if (mode < 10.5) {
      float flk = 0.88 + 0.18 * sin(v * 48.0 - uTime * 72.0);
      float fe = smoothstep(0.0, 0.03, v) * smoothstep(1.0, 0.90, v);
      outColor = vec4(vec3(1.0, 0.96, 0.78) * flk * uPower * 1.9 * fe, fe);
    } else if (mode < 11.5) {
      float b1 = pow(0.5 + 0.5 * sin(u * 12.566 + v * 36.0 - uTime * 58.0), 3.0);
      float b2 = pow(0.5 + 0.5 * cos(u * 18.85 - v * 28.0 - uTime * 46.0), 4.0);
      float fe = smoothstep(0.0, 0.04, v) * smoothstep(1.0, 0.86, v);
      float a = (0.28 + 0.72 * max(b1, b2)) * fe * uPower;
      vec3 col = mix(vec3(1.0, 0.68, 0.06), vec3(1.0, 0.94, 0.52), b1) * 1.55;
      outColor = vec4(col * a, a);
    } else if (mode < 12.5) {
      // 12: Electric-Blue Gravity Lightning Core!
      float flk = 0.90 + 0.20 * sin(v * 52.0 - uTime * 78.0);
      float fe = smoothstep(0.0, 0.03, v) * smoothstep(1.0, 0.90, v);
      outColor = vec4(vec3(0.76, 0.96, 1.0) * flk * uPower * 2.1 * fe, fe);
    } else {
      // 13: Electric-Blue Gravity Lightning Crackling Helical Aura!
      float b1 = pow(0.5 + 0.5 * sin(u * 12.566 + v * 38.0 - uTime * 64.0), 2.8);
      float b2 = pow(0.5 + 0.5 * cos(u * 18.85 - v * 30.0 - uTime * 52.0), 3.6);
      float fe = smoothstep(0.0, 0.04, v) * smoothstep(1.0, 0.86, v);
      float a = (0.32 + 0.68 * max(b1, b2)) * fe * uPower;
      vec3 col = mix(vec3(0.06, 0.48, 1.0), vec3(0.45, 0.92, 1.0), b1) * 1.75;
      outColor = vec4(col * a, a);
    }
  }`;

  function createProg(gl, vs, fs) {
    const comp = (t, s) => {
      const sh = gl.createShader(t);
      gl.shaderSource(sh, s);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      return sh;
    };
    const p = gl.createProgram();
    gl.attachShader(p, comp(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, comp(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }

  function invertMat4(m) {
    // General 4x4 matrix inverse for sky unprojection
    const inv = new Float32Array(16);
    inv[0] = m[5]*m[10]*m[15] - m[5]*m[11]*m[14] - m[9]*m[6]*m[15] + m[9]*m[7]*m[14] + m[13]*m[6]*m[11] - m[13]*m[7]*m[10];
    inv[4] = -m[4]*m[10]*m[15] + m[4]*m[11]*m[14] + m[8]*m[6]*m[15] - m[8]*m[7]*m[14] - m[12]*m[6]*m[11] + m[12]*m[7]*m[10];
    inv[8] = m[4]*m[9]*m[15] - m[4]*m[11]*m[13] - m[8]*m[5]*m[15] + m[8]*m[7]*m[13] + m[12]*m[5]*m[11] - m[12]*m[7]*m[9];
    inv[12] = -m[4]*m[9]*m[14] + m[4]*m[10]*m[13] + m[8]*m[5]*m[14] - m[8]*m[6]*m[13] - m[12]*m[5]*m[10] + m[12]*m[6]*m[9];
    inv[1] = -m[1]*m[10]*m[15] + m[1]*m[11]*m[14] + m[9]*m[2]*m[15] - m[9]*m[3]*m[14] - m[13]*m[2]*m[11] + m[13]*m[3]*m[10];
    inv[5] = m[0]*m[10]*m[15] - m[0]*m[11]*m[14] - m[8]*m[2]*m[15] + m[8]*m[3]*m[14] + m[12]*m[2]*m[11] - m[12]*m[3]*m[10];
    inv[9] = -m[0]*m[9]*m[15] + m[0]*m[11]*m[13] + m[8]*m[1]*m[15] - m[8]*m[3]*m[13] - m[12]*m[1]*m[11] + m[12]*m[3]*m[9];
    inv[13] = m[0]*m[9]*m[14] - m[0]*m[10]*m[13] - m[8]*m[1]*m[14] + m[8]*m[2]*m[13] + m[12]*m[1]*m[10] - m[12]*m[2]*m[9];
    inv[2] = m[1]*m[6]*m[15] - m[1]*m[7]*m[14] - m[5]*m[2]*m[15] + m[5]*m[3]*m[14] + m[13]*m[2]*m[7] - m[13]*m[3]*m[6];
    inv[6] = -m[0]*m[6]*m[15] + m[0]*m[7]*m[14] + m[4]*m[2]*m[15] - m[4]*m[3]*m[14] - m[12]*m[2]*m[7] + m[12]*m[3]*m[6];
    inv[10] = m[0]*m[5]*m[15] - m[0]*m[7]*m[13] - m[4]*m[1]*m[15] + m[4]*m[3]*m[13] + m[12]*m[1]*m[7] - m[12]*m[3]*m[5];
    inv[14] = -m[0]*m[5]*m[14] + m[0]*m[6]*m[13] + m[4]*m[1]*m[14] - m[4]*m[2]*m[13] - m[12]*m[1]*m[6] + m[12]*m[2]*m[5];
    inv[3] = -m[1]*m[6]*m[11] + m[1]*m[7]*m[10] + m[5]*m[2]*m[11] - m[5]*m[3]*m[10] - m[9]*m[2]*m[7] + m[9]*m[3]*m[6];
    inv[7] = m[0]*m[6]*m[11] - m[0]*m[7]*m[10] - m[4]*m[2]*m[11] + m[4]*m[3]*m[10] + m[8]*m[2]*m[7] - m[8]*m[3]*m[6];
    inv[11] = -m[0]*m[5]*m[11] + m[0]*m[7]*m[9] + m[4]*m[1]*m[11] - m[4]*m[3]*m[9] - m[8]*m[1]*m[7] + m[8]*m[3]*m[5];
    inv[15] = m[0]*m[5]*m[10] - m[0]*m[6]*m[9] - m[4]*m[1]*m[10] + m[4]*m[2]*m[9] + m[8]*m[1]*m[6] - m[8]*m[2]*m[5];
    let det = m[0]*inv[0] + m[1]*inv[4] + m[2]*inv[8] + m[3]*inv[12];
    det = Math.abs(det) > 1e-8 ? 1.0 / det : 1.0;
    for (let i = 0; i < 16; i++) inv[i] *= det;
    return inv;
  }

  function rayBoxHit(ro, rd, minB, maxB, maxDist) {
    let tmin = 0.1, tmax = maxDist;
    for (let a = 0; a < 3; a++) {
      if (Math.abs(rd[a]) < 1e-6) {
        if (ro[a] < minB[a] || ro[a] > maxB[a]) return null;
      } else {
        let t1 = (minB[a] - ro[a]) / rd[a];
        let t2 = (maxB[a] - ro[a]) / rd[a];
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) return null;
      }
    }
    return tmin;
  }

  function rayBoxHitWithNormal(ro, rd, minB, maxB, maxDist) {
    let tmin = 0.1, tmax = maxDist;
    let hitAxis = 1, hitSign = 1;
    for (let a = 0; a < 3; a++) {
      if (Math.abs(rd[a]) < 1e-6) {
        if (ro[a] < minB[a] || ro[a] > maxB[a]) return null;
      } else {
        let t1 = (minB[a] - ro[a]) / rd[a];
        let t2 = (maxB[a] - ro[a]) / rd[a];
        let s = -1;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
        if (t1 > tmin) { tmin = t1; hitAxis = a; hitSign = s; }
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) return null;
      }
    }
    const normal = [0, 0, 0];
    normal[hitAxis] = hitSign;
    return { t: tmin, normal };
  }

  function raySphereHit(ro, rd, center, radius, maxDist) {
    const ocx = ro[0] - center[0], ocy = ro[1] - center[1], ocz = ro[2] - center[2];
    const b = ocx * rd[0] + ocy * rd[1] + ocz * rd[2];
    const c = ocx * ocx + ocy * ocy + ocz * ocz - radius * radius;
    const disc = b * b - c;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    if (t >= 0.1 && t <= maxDist) return t;
    return null;
  }

  // ======================== Main Battle Arena Factory ========================
  function createBattleArena(canvas, opts) {
    opts = opts || {};
    const GzEngine = opts.GodzillaEngine || window.GodzillaEngine;
    const KgEngine = opts.GhidorahEngine || window.GhidorahEngine;
    const EnvEngine = opts.Ginza1949Env || window.Ginza1949Env;

    const gl = canvas.getContext('webgl2', { antialias: true, stencil: true, alpha: false });
    if (!gl) throw new Error('需要支援 WebGL2 的瀏覽器。');

    const audio = new BattleAudio();
    const { v3 } = KgEngine;

    // Compile all 6 WebGL2 programs
    const progSky = createProg(gl, SKY_VS, SKY_FS);
    const progGz = createProg(gl, GZ_VS, GZ_FS);
    const progKg = createProg(gl, KG_VS, KG_FS);
    const progEnv = createProg(gl, ENV_VS, ENV_FS);
    const progWater = createProg(gl, WATER_VS, WATER_FS);
    const progVfx = createProg(gl, VFX_VS, VFX_FS);
    const vaoEmpty = gl.createVertexArray();

    // Build Godzilla & Ghidorah Meshes + Animators
    const gzData = GzEngine.buildGodzillaGeometry();
    const gzAnim = new GzEngine.GodzillaAnimator(gzData.skeleton);

    const kgData = KgEngine.buildGhidorahGeometry();
    const kgAnim = new KgEngine.GhidorahAnimator(kgData.skeleton);

    const uploadSkinnedMesh = (mesh) => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const mk = (loc, arr, sz) => {
        const b = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, sz, gl.FLOAT, false, 0, 0);
      };
      mk(0, mesh.positions, 3);
      mk(1, mesh.normals, 3);
      mk(2, mesh.matData, 3);
      mk(3, new Float32Array(mesh.joints), 4);
      mk(4, mesh.weights, 4);
      const ib = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return {
        vao,
        count: mesh.indices.length,
        type: mesh.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT
      };
    };

    const gzGL = uploadSkinnedMesh(gzData.mesh);
    const kgGL = uploadSkinnedMesh(kgData.mesh);

    // Build 1949 Bombed-Out Ginza & Tokyo Bay Environment
    const env = EnvEngine.buildGinza1949Environment();
    const vaoEnv = gl.createVertexArray();
    gl.bindVertexArray(vaoEnv);
    const envPosBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, envPosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, env.positions, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    const envNrmBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, envNrmBuf);
    gl.bufferData(gl.ARRAY_BUFFER, env.normals, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

    const envColBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, envColBuf);
    gl.bufferData(gl.ARRAY_BUFFER, env.colors, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0);

    const envIdxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, envIdxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, env.indices, gl.STATIC_DRAW);
    const envIdxType = env.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    gl.bindVertexArray(null);

    // Build Subdivided Tokyo Bay Water Mesh at lowered sea level (y = env.WATER_LEVEL = -0.58)
    const waterSurfaceY = typeof env.WATER_LEVEL === 'number' ? env.WATER_LEVEL : -0.58;
    const wPos = [], wIdx = [];
    const wN = 68, wMin = -46, wMax = 54;
    for (let j = 0; j <= wN; j++) {
      for (let i = 0; i <= wN; i++) {
        wPos.push(lerp(wMin, wMax, i / wN), waterSurfaceY, lerp(wMin, wMax, j / wN));
      }
    }
    for (let j = 0; j < wN; j++) {
      for (let i = 0; i < wN; i++) {
        const a = j * (wN + 1) + i, b = a + 1, c = a + wN + 2, d = a + wN + 1;
        wIdx.push(a, d, c, a, c, b);
      }
    }
    const vaoWater = gl.createVertexArray();
    gl.bindVertexArray(vaoWater);
    const wb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, wb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(wPos), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    const wib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(wIdx), gl.STATIC_DRAW);
    gl.bindVertexArray(null);

    // Build Beam Cylinders & Billboard Quad VAOs
    const buildBeamCyl = (r0, r1, radSegs, lenSegs, modeVal) => {
      const p = [], uvm = [], idx = [];
      for (let i = 0; i <= lenSegs; i++) {
        const v = i / lenSegs, r = lerp(r0, r1, v);
        for (let j = 0; j <= radSegs; j++) {
          const u = j / radSegs, th = u * Math.PI * 2;
          p.push(Math.cos(th) * r, Math.sin(th) * r, v);
          uvm.push(u, v, modeVal);
        }
      }
      const row = radSegs + 1;
      for (let i = 0; i < lenSegs; i++) {
        for (let j = 0; j < radSegs; j++) {
          const a = i * row + j, b = a + 1, c = a + row + 1, d = a + row;
          idx.push(a, b, c, a, c, d);
        }
      }
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const bp = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bp); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(p), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      const bu = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bu); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uvm), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
      const bi = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bi); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return { vao, count: idx.length };
    };

    const gzCoreCyl = buildBeamCyl(0.09, 0.17, 14, 8, 0.0);
    const gzAuraCyl = buildBeamCyl(0.22, 0.44, 16, 8, 1.0);
    const kgBoltCore = buildBeamCyl(0.055, 0.095, 10, 26, 10.0);
    const kgBoltAura = buildBeamCyl(0.14, 0.25, 12, 26, 11.0);
    const kgBlueBoltCore = buildBeamCyl(0.068, 0.115, 10, 26, 12.0);
    const kgBlueBoltAura = buildBeamCyl(0.165, 0.30, 12, 26, 13.0);
    const kgBlueArcCore = buildBeamCyl(0.032, 0.032, 8, 14, 12.0);
    const kgBlueArcAura = buildBeamCyl(0.085, 0.085, 8, 14, 13.0);

    const buildQuadVao = (modeVal) => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const bp = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bp);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5,-0.5,0, 0.5,-0.5,0, 0.5,0.5,0, -0.5,0.5,0]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      const bu = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bu);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0,0,modeVal, 1,0,modeVal, 1,1,modeVal, 0,1,modeVal]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
      const bi = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bi);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0,1,2, 0,2,3]), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return vao;
    };
    const vaoPuff = buildQuadVao(2.0);
    const vaoRing = buildQuadVao(3.0);
    const vaoSpark = buildQuadVao(4.0);
    const vaoScorch = buildQuadVao(6.0);

    // Build 3D Jagged Rubble/Concrete Block VAO (mode = 5.0) for Ghidorah's Q Blue Gravity Field!
    const vaoRock = (() => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const rp = new Float32Array([
        -0.5,-0.38,-0.42,  0.5,-0.38,-0.42,  0.42, 0.42,-0.36, -0.44, 0.38,-0.36,
        -0.46,-0.38, 0.44,  0.48,-0.38, 0.44,  0.38, 0.44, 0.38, -0.40, 0.40, 0.38
      ]);
      const ru = new Float32Array(8 * 3);
      for (let i = 0; i < 8; i++) { ru[i * 3] = 0.5; ru[i * 3 + 1] = 0.5; ru[i * 3 + 2] = 5.0; }
      const ri = new Uint16Array([
        0,1,2, 0,2,3,  5,4,7, 5,7,6,  4,0,3, 4,3,7,
        1,5,6, 1,6,2,  3,2,6, 3,6,7,  4,5,1, 4,1,0
      ]);
      const bp = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bp); gl.bufferData(gl.ARRAY_BUFFER, rp, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      const bu = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bu); gl.bufferData(gl.ARRAY_BUFFER, ru, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
      const bi = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bi); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ri, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return { vao, count: ri.length };
    })();

    // ======================== Match & Fighter State ========================
    const normalizeMode = (m) => (m === 'test' ? 'training' : (m === 'training' || m === 'showcase' || m === 'battle' ? m : 'title'));

    const isTouchDevice = (typeof window !== 'undefined') && (
      ('ontouchstart' in window) ||
      (navigator.maxTouchPoints > 0) ||
      (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
      (typeof window.location !== 'undefined' && /[?&]touch=1/.test(window.location.search))
    );

    const state = {
      gameMode: normalizeMode(opts.initialMode || 'title'), // 'title' | 'battle' | 'training' | 'showcase'
      paused: false,
      showCrosshair: false, // Hidden by default for clean G -1.0 cinema look; optional toggle in ESC menu!
      softLockOn: isTouchDevice, // Default ON on mobile/touch: soft-tracks foe for melee, yields to manual aim during Breath/Beam!
      isTouchDevice,
      playerRole: opts.initialRole || 'godzilla', // 'godzilla' | 'ghidorah'
      aiEnabled: opts.aiEnabled !== undefined ? opts.aiEnabled : true,
      cameraMode: opts.cameraMode || 'follow', // 'follow' | 'free' | 'cinematic'
      winner: null,
      shake: 0,
      showcase: {
        demoWalk: false,
        autoRotate: false,
        slowMo: false,
        preset: 'hero'
      },
      fighters: {
        godzilla: {
          name: '哥吉拉 (1949 / -1.0)',
          hp: 1000,
          maxHp: 1000,
          stagger: 0,
          hitFlash: 0,
          timeSinceHit: 99,
          anim: gzAnim
        },
        ghidorah: {
          name: '王者基多拉',
          hp: 1000,
          maxHp: 1000,
          stagger: 0,
          hitFlash: 0,
          timeSinceHit: 99,
          anim: kgAnim
        }
      },
      ai: {
        decisionTimer: 0,
        strafeDir: 1,
        wantFlyTimer: 0
      },
      aim: {
        ndcX: 0.0,
        ndcY: 0.16,
        worldPt: [0, 2.0, 16.0],
        leadOffsetPx: [0, 0],
        lockedOnEnemy: false,
        hitMarker: 0,
        breathMode: 'normal',
        pointerLocked: false
      }
    };

    const particles = [];
    const levitatingRocks = [];
    const activeCryoClouds = [];
    const pendingChainTraps = [];
    const scorchMarks = [];
    const steamZones = [];
    const spawnPuff = (pos, count, optsP) => {
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = (optsP.speed || 1.8) * (0.35 + Math.random() * 0.85);
        particles.push({
          kind: optsP.kind || 'puff',
          pos: [
            pos[0] + (Math.random() - 0.5) * (optsP.spread || 0.5),
            pos[1] + Math.random() * 0.25,
            pos[2] + (Math.random() - 0.5) * (optsP.spread || 0.5)
          ],
          vel: [
            Math.cos(ang) * spd,
            (optsP.upSpeed || 1.4) * (0.4 + Math.random() * 0.9),
            Math.sin(ang) * spd
          ],
          gravity: optsP.gravity !== undefined ? optsP.gravity : 2.2,
          size0: optsP.size0 || 0.45,
          size1: optsP.size1 || 1.65,
          color: optsP.color || [0.36, 0.32, 0.28, 0.48],
          age: 0,
          life: (optsP.life || 0.85) * (0.75 + Math.random() * 0.5)
        });
      }
    };

    const spawnShockRing = (pos, color3, size1 = 3.2, life = 0.36) => {
      particles.push({
        kind: 'ring',
        pos: [pos[0], pos[1] + 0.08, pos[2]],
        vel: [0, 0, 0],
        gravity: 0,
        size0: 0.45,
        size1,
        color: [color3[0], color3[1], color3[2], 1.0],
        age: 0,
        life
      });
    };

    function resetBuildings() {
      for (const b of env.buildings) {
        b.hp = b.maxHp;
        b.destroyed = false;
        b.crushHit = 0;
        b.collapseScale = 1.0;
        b.h = b.maxH;
        b.heatBlue = 0;
        b.heatGold = 0;
        for (let v = 0; v < b.vertCount; v++) {
          env.positions[(b.startVert + v) * 3 + 1] = b.origY[v];
          env.colors[(b.startVert + v) * 4]     = b.origCol[v * 4];
          env.colors[(b.startVert + v) * 4 + 1] = b.origCol[v * 4 + 1];
          env.colors[(b.startVert + v) * 4 + 2] = b.origCol[v * 4 + 2];
          env.colors[(b.startVert + v) * 4 + 3] = b.origCol[v * 4 + 3];
        }
      }
      if (env.traps) {
        for (const tr of env.traps) {
          tr.triggered = false;
          tr.respawnTimer = 0;
          tr.collapseScale = 1.0;
          tr.h = tr.maxH;
          for (let v = 0; v < tr.vertCount; v++) {
            env.positions[(tr.startVert + v) * 3 + 1] = tr.origY[v];
            env.colors[(tr.startVert + v) * 4]     = tr.origCol[v * 4];
            env.colors[(tr.startVert + v) * 4 + 1] = tr.origCol[v * 4 + 1];
            env.colors[(tr.startVert + v) * 4 + 2] = tr.origCol[v * 4 + 2];
            env.colors[(tr.startVert + v) * 4 + 3] = tr.origCol[v * 4 + 3];
          }
        }
      }
      levitatingRocks.length = 0;
      activeCryoClouds.length = 0;
      pendingChainTraps.length = 0;
      scorchMarks.length = 0;
      steamZones.length = 0;
      gl.bindBuffer(gl.ARRAY_BUFFER, envPosBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, env.positions);
      gl.bindBuffer(gl.ARRAY_BUFFER, envColBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, env.colors);
    }

    function raySurfaceHit(ro, rd, maxDist) {
      if (rd[1] >= -0.004) return null;
      const tLand = (0.02 - ro[1]) / rd[1];
      if (tLand > 0.2 && tLand < maxDist) {
        const lx = ro[0] + rd[0] * tLand;
        const lz = ro[2] + rd[2] * tLand;
        if (!EnvEngine.isWaterAt(lx, lz)) {
          return { t: tLand, kind: 'ground', normal: [0, 1, 0] };
        }
      }
      const tSea = (waterSurfaceY - ro[1]) / rd[1];
      if (tSea > 0.2 && tSea < maxDist) {
        const sx = ro[0] + rd[0] * tSea;
        const sz = ro[2] + rd[2] * tSea;
        if (EnvEngine.isWaterAt(sx, sz)) {
          return { t: tSea, kind: 'water', normal: [0, 1, 0] };
        }
      }
      return null;
    }

    function recordBeamSurfaceImpact(hitPt, surfaceKind, normal, buildingRef, dt, power) {
      if (surfaceKind === 'water') {
        let zone = null;
        for (let i = 0; i < steamZones.length; i++) {
          const z = steamZones[i];
          if (Math.hypot(z.pos[0] - hitPt[0], z.pos[2] - hitPt[2]) < 2.2) {
            zone = z;
            break;
          }
        }
        if (zone) {
          zone.pos[0] = lerp(zone.pos[0], hitPt[0], 0.35);
          zone.pos[2] = lerp(zone.pos[2], hitPt[2], 0.35);
          zone.age = 0;
          zone.life = 5.0;
        } else {
          if (steamZones.length >= 24) steamZones.shift();
          steamZones.push({ pos: [hitPt[0], waterSurfaceY, hitPt[2]], age: 0, life: 5.0 });
        }
        // Massive 5-second boiling white water-vapor steam eruption on sea impact!
        if (Math.random() < Math.min(1.0, dt * 42.0 * power)) {
          spawnPuff([hitPt[0], waterSurfaceY + 0.18, hitPt[2]], 5, {
            speed: 2.5, upSpeed: 3.9, spread: 1.85, gravity: -0.48,
            size0: 1.35, size1: 5.8, color: [0.95, 0.97, 0.99, 0.62], life: 4.80
          });
          spawnPuff([hitPt[0], waterSurfaceY + 0.10, hitPt[2]], 3, {
            speed: 3.6, upSpeed: 1.35, spread: 2.4, gravity: -0.14,
            size0: 1.65, size1: 6.0, color: [0.96, 0.98, 1.0, 0.50], life: 4.65
          });
        }
        if (Math.random() < Math.min(1.0, dt * 14.0 * power)) {
          spawnShockRing([hitPt[0], waterSurfaceY + 0.05, hitPt[2]], [0.85, 0.93, 1.0], 4.2, 0.45);
        }
        return;
      }

      if (surfaceKind === 'ground' || surfaceKind === 'building') {
        const bId = buildingRef ? buildingRef.id : -1;
        const nrm = normal || [0, 1, 0];
        let existing = null;
        for (let i = scorchMarks.length - 1; i >= 0; i--) {
          const m = scorchMarks[i];
          if (m.buildingId === bId && v3.dot(m.normal, nrm) > 0.8 && v3.dist(m.pos, hitPt) < 0.85) {
            existing = m;
            break;
          }
        }
        if (existing) {
          existing.age = Math.min(existing.age, 0.08);
          existing.radius = Math.min(buildingRef ? 1.85 : 2.45, existing.radius + dt * 1.15);
        } else {
          if (scorchMarks.length >= 96) scorchMarks.shift();
          let bx, by, decalPos;
          if (Math.abs(nrm[1]) > 0.8) {
            const ang = Math.random() * Math.PI * 2;
            bx = [Math.cos(ang), 0, -Math.sin(ang)];
            by = [Math.sin(ang), 0, Math.cos(ang)];
            decalPos = [hitPt[0], buildingRef ? (hitPt[1] + 0.025) : 0.032, hitPt[2]];
          } else {
            bx = v3.norm(v3.cross([0, 1, 0], nrm));
            by = [0, 1, 0];
            decalPos = [hitPt[0] + nrm[0] * 0.036, Math.max(0.28, hitPt[1]), hitPt[2] + nrm[2] * 0.036];
          }
          scorchMarks.push({
            pos: decalPos,
            normal: [nrm[0], nrm[1], nrm[2]],
            bx,
            by,
            radius: buildingRef ? 1.32 : 1.75,
            age: 0,
            life: 5.0,
            seed: Math.random() * 12.0,
            buildingId: bId
          });
        }
        // Rising scorched smoke & ash dust plumes + molten red-orange embers (buoyant so red scorch scar stays clearly visible!)
        if (Math.random() < Math.min(1.0, dt * 16.0 * power)) {
          spawnPuff([hitPt[0] + nrm[0] * 0.18, hitPt[1] + 0.32, hitPt[2] + nrm[2] * 0.18], 1, {
            speed: 1.5, upSpeed: 2.85, spread: 0.85, gravity: -0.45,
            size0: 0.52, size1: 2.45, color: [0.25, 0.23, 0.22, 0.28], life: 2.35
          });
          spawnPuff([hitPt[0], hitPt[1] + 0.16, hitPt[2]], 1, {
            speed: 2.4, upSpeed: 1.65, spread: 0.90, gravity: 0.55,
            size0: 0.42, size1: 1.75, color: [0.36, 0.32, 0.29, 0.24], life: 1.45
          });
        }
        if (Math.random() < Math.min(1.0, dt * 18.0 * power)) {
          spawnPuff([hitPt[0] + nrm[0] * 0.08, hitPt[1] + 0.08, hitPt[2] + nrm[2] * 0.08], 1, {
            kind: 'spark', speed: 3.0, upSpeed: 2.6, spread: 0.45, gravity: 4.2,
            size0: 0.20, size1: 0.04, color: [1.4, 0.26, 0.04, 1.0], life: 0.48
          });
        }
      }
    }

    const SHOWCASE_ORIGIN = [0.0, 0.0, 2.0];
    const SHOWCASE_PRESETS = {
      godzilla: {
        hero:    { yaw: 0.44, pitch: 0.12, dist: 7.4,  off: [0.0, 1.95, 0.0] },
        head:    { yaw: 0.34, pitch: 0.04, dist: 2.55, off: [0.0, 2.92, 0.45] },
        side:    { yaw: 1.48, pitch: 0.09, dist: 6.8,  off: [0.0, 1.85, -0.25] },
        special: { yaw: -0.26, pitch: 0.06, dist: 3.75, off: [0.0, 2.30, 0.25] },
        tail:    { yaw: 2.48, pitch: 0.14, dist: 7.2,  off: [0.0, 1.40, -1.15] }
      },
      ghidorah: {
        hero:    { yaw: 0.46, pitch: 0.15, dist: 10.6, off: [0.0, 2.30, 0.0] },
        head:    { yaw: 0.38, pitch: 0.07, dist: 4.55, off: [0.0, 3.12, 0.95] },
        side:    { yaw: 1.44, pitch: 0.11, dist: 8.6,  off: [0.0, 1.95, -0.15] },
        special: { yaw: 0.02, pitch: 0.22, dist: 12.2, off: [0.0, 2.65, 0.0] },
        tail:    { yaw: 2.52, pitch: 0.16, dist: 8.8,  off: [0.0, 1.65, -1.20] }
      }
    };

    let showcaseCamLerp = null;
    let showcasePanOffset = [0, 0, 0];

    function setShowcasePreset(presetName, instant) {
      const roleKey = state.playerRole === 'ghidorah' ? 'ghidorah' : 'godzilla';
      const dict = SHOWCASE_PRESETS[roleKey];
      const key = dict[presetName] ? presetName : 'hero';
      const p = dict[key];
      state.showcase.preset = key;
      showcasePanOffset = [0, 0, 0];
      const tgt = [SHOWCASE_ORIGIN[0] + p.off[0], SHOWCASE_ORIGIN[1] + p.off[1], SHOWCASE_ORIGIN[2] + p.off[2]];
      if (instant) {
        cam.yaw = cam.wantYaw = p.yaw;
        cam.pitch = cam.wantPitch = p.pitch;
        cam.dist = p.dist;
        cam.target = tgt;
        showcaseCamLerp = null;
      } else {
        showcaseCamLerp = { yaw: p.yaw, pitch: p.pitch, dist: p.dist, target: tgt };
      }
    }

    function resetShowcasePose(newRole) {
      if (newRole) state.playerRole = newRole;
      state.winner = null;
      state.shake = 0;
      particles.length = 0;
      state.showcase.demoWalk = false;

      const gz = state.fighters.godzilla;
      gz.hp = gz.maxHp; gz.stagger = 0; gz.hitFlash = 0; gz.timeSinceHit = 99;
      gz.anim.revive();
      gz.anim.overheatMode = false;
      gz.anim.breath.previewEmberLock = false;
      gz.anim.pos = [SHOWCASE_ORIGIN[0], 0, SHOWCASE_ORIGIN[2]];
      gz.anim.yaw = gz.anim.targetYaw = 0.0;

      const kg = state.fighters.ghidorah;
      kg.hp = kg.maxHp; kg.stagger = 0; kg.hitFlash = 0; kg.timeSinceHit = 99;
      kg.anim.revive();
      kg.anim.pos = [SHOWCASE_ORIGIN[0], 0, SHOWCASE_ORIGIN[2]];
      kg.anim.yaw = kg.anim.targetYaw = 0.0;
      kg.anim.wingsSpread = true;
      kg.anim.wingSpreadBlend = 1.0;

      resetBuildings();
      state.cameraMode = 'free';
      setShowcasePreset('hero', true);
    }

    function resetMatch(newRole) {
      if (newRole) state.playerRole = newRole;
      if (state.gameMode === 'showcase') {
        resetShowcasePose(state.playerRole);
        return;
      }
      state.winner = null;
      state.shake = 0;
      particles.length = 0;

      // Spawn Godzilla on Ginza Boulevard facing Tokyo Bay / Ghidorah, and Ghidorah near Seawall / Wako intersection!
      const gz = state.fighters.godzilla;
      gz.hp = gz.maxHp; gz.stagger = 0; gz.hitFlash = 0; gz.timeSinceHit = 99;
      gz.anim.revive();
      gz.anim.pos = [-3.2, 0, -2.5];
      gz.anim.yaw = gz.anim.targetYaw = 0.52;

      const kg = state.fighters.ghidorah;
      kg.hp = kg.maxHp; kg.stagger = 0; kg.hitFlash = 0; kg.timeSinceHit = 99;
      kg.anim.revive();
      kg.anim.pos = [3.6, 0, 8.2];
      kg.anim.yaw = kg.anim.targetYaw = -2.62;
      kg.anim.wingsSpread = (state.playerRole === 'ghidorah');

      resetBuildings();
      snapFollowCamera();
      // Opening Kaiju Roar on match start!
      if (state.gameMode === 'battle' || state.gameMode === 'training') {
        audio.playRoar(state.playerRole);
      }
    }

    // ======================== Damped Mouse-Follow Camera & Combat Input ========================
    const cam = {
      yaw: 3.65,
      pitch: 0.22,
      wantYaw: 3.65,
      wantPitch: 0.22,
      dist: 10.8,
      target: [0, 2.2, 2.5]
    };

    function getPlayerBreathMode() {
      if (state.playerRole === 'godzilla') {
        const s = gzAnim.breath.state;
        return s === 'firing' ? 'firing' : s === 'charging' ? 'charging' : 'normal';
      } else {
        const s = kgAnim.beam.state;
        return s === 'firing' ? 'firing' : s === 'charging' ? 'charging' : 'normal';
      }
    }

    function snapFollowCamera() {
      const pAnim = state.playerRole === 'godzilla' ? gzAnim : kgAnim;
      cam.yaw = cam.wantYaw = pAnim.yaw + Math.PI;
      cam.pitch = cam.wantPitch = 0.20;
      cam.dist = state.playerRole === 'ghidorah' ? 11.8 : 10.2;
      cam.target = [pAnim.pos[0], pAnim.pos[1] + 2.2, pAnim.pos[2]];
    }

    const keys = {};
    const touchMove = { fwd: 0, right: 0 };
    let manualLookTimer = 0;
    let suppressUnlockPause = false;

    function setTouchMove(fwd, right) {
      touchMove.fwd = clamp(Number(fwd) || 0, -1, 1);
      touchMove.right = clamp(Number(right) || 0, -1, 1);
    }

    function applyTouchLook(dx, dy) {
      if (state.gameMode === 'title' || state.paused) return;
      audio.unlock();
      if (state.gameMode === 'showcase') {
        showcaseCamLerp = null;
        cam.yaw -= dx * 0.0075;
        cam.wantYaw = cam.yaw;
        cam.pitch = clamp(cam.pitch + dy * 0.0060, -0.35, 1.05);
        cam.wantPitch = cam.pitch;
        return;
      }
      if (state.cameraMode === 'follow') {
        const bMode = getPlayerBreathMode();
        const sens = bMode === 'firing' ? 0.0032 : bMode === 'charging' ? 0.0040 : 0.0052;
        cam.wantYaw -= dx * sens;
        cam.wantPitch = clamp(cam.wantPitch + dy * sens * 0.80, -0.14, 0.68);
        manualLookTimer = 0.85;
      } else {
        cam.yaw -= dx * 0.0065;
        cam.pitch = clamp(cam.pitch + dy * 0.0055, -0.18, 1.05);
      }
    }

    function applyTouchZoom(delta) {
      if (state.gameMode === 'title' || state.paused) return;
      if (state.gameMode === 'showcase') {
        showcaseCamLerp = null;
        cam.dist = clamp(cam.dist + delta, 2.05, 19.5);
      } else {
        cam.dist = clamp(cam.dist + delta, 5.2, 24.0);
      }
    }

    function setSoftLockOn(flag) {
      state.softLockOn = !!flag;
      return state.softLockOn;
    }

    // Native Canvas Touch Camera Look (Right Half in Battle/Training, Full Canvas Orbit + Pinch-Zoom in Showcase!)
    const canvasTouches = new Map();
    let pinchStartDist = 0;
    canvas.addEventListener('touchstart', (e) => {
      if (state.gameMode === 'title' || state.paused) return;
      audio.unlock();
      for (const t of e.changedTouches) {
        canvasTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
      }
      if (canvasTouches.size === 2) {
        const pts = Array.from(canvasTouches.values());
        pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      }
      if (e.cancelable) e.preventDefault();
    }, { passive: false });
    canvas.addEventListener('touchmove', (e) => {
      if (state.gameMode === 'title' || state.paused) return;
      if (canvasTouches.size === 2) {
        for (const t of e.changedTouches) {
          if (canvasTouches.has(t.identifier)) canvasTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
        }
        const pts = Array.from(canvasTouches.values());
        const dNow = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (pinchStartDist > 10) {
          applyTouchZoom((pinchStartDist - dNow) * 0.024);
        }
        pinchStartDist = dNow;
      } else if (canvasTouches.size === 1) {
        for (const t of e.changedTouches) {
          const prev = canvasTouches.get(t.identifier);
          if (!prev) continue;
          const dx = t.clientX - prev.x;
          const dy = t.clientY - prev.y;
          canvasTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
          applyTouchLook(dx, dy);
        }
      }
      if (e.cancelable) e.preventDefault();
    }, { passive: false });
    const endCanvasTouch = (e) => {
      for (const t of e.changedTouches) canvasTouches.delete(t.identifier);
      if (canvasTouches.size < 2) pinchStartDist = 0;
    };
    canvas.addEventListener('touchend', endCanvasTouch, { passive: true });
    canvas.addEventListener('touchcancel', endCanvasTouch, { passive: true });

    function setPaused(flag) {
      if (state.gameMode === 'title') {
        state.paused = false;
        return;
      }
      state.paused = !!flag;
      for (const k in keys) keys[k] = false;
      touchMove.fwd = 0;
      touchMove.right = 0;
      canvasTouches.clear();
      hoverTrack.hasPrev = false;
      if (state.paused && document.pointerLockElement === canvas && document.exitPointerLock) {
        suppressUnlockPause = true;
        try { document.exitPointerLock(); } catch (_) {}
        setTimeout(() => { suppressUnlockPause = false; }, 120);
      }
      if (opts.onPauseChange) opts.onPauseChange(state.paused);
    }

    window.addEventListener('keydown', (e) => {
      if (state.gameMode === 'title') return;
      if (e.code === 'Escape' && !e.repeat) {
        e.preventDefault();
        setPaused(!state.paused);
        return;
      }
      if (state.paused) return;
      keys[e.code] = true;
      audio.unlock();
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        if (document.activeElement === canvas || opts.fullscreen) e.preventDefault();
      }
      if (e.repeat) return;

      if (e.code === 'Space') {
        triggerPlayerJumpOrFlap();
      } else if (e.code === 'KeyE') {
        triggerPlayerSkillE();
      } else if (e.code === 'KeyQ') {
        triggerPlayerSkillQ();
      } else if (e.code === 'KeyF') {
        if (state.playerRole === 'ghidorah') {
          kgAnim.toggleWingsSpread();
        } else {
          gzAnim.toggleEmberPreview();
        }
      } else if (e.code === 'Tab' && (state.gameMode === 'training' || state.gameMode === 'showcase')) {
        e.preventDefault();
        setPlayerRole(state.playerRole === 'godzilla' ? 'ghidorah' : 'godzilla');
      } else if (e.code === 'KeyX' && (state.gameMode === 'training' || state.gameMode === 'showcase')) {
        const targetFighter = (state.gameMode === 'showcase' || e.shiftKey)
          ? state.fighters[state.playerRole]
          : state.fighters[state.playerRole === 'godzilla' ? 'ghidorah' : 'godzilla'];
        targetFighter.anim.triggerKnockdown(false);
        audio.playCrashCollapse();
      } else if (state.gameMode === 'showcase' && e.code === 'Digit1') {
        setShowcasePreset('hero');
      } else if (state.gameMode === 'showcase' && e.code === 'Digit2') {
        setShowcasePreset('head');
      } else if (state.gameMode === 'showcase' && e.code === 'Digit3') {
        setShowcasePreset('side');
      } else if (state.gameMode === 'showcase' && e.code === 'Digit4') {
        setShowcasePreset('special');
      } else if (state.gameMode === 'showcase' && e.code === 'Digit5') {
        setShowcasePreset('tail');
      } else if (e.code === 'KeyR') {
        resetMatch();
      }
    });
    window.addEventListener('keyup', (e) => { keys[e.code] = false; });

    // Damped Mouse-Follow Look (Battle/Training) AND Free 360° Studio Orbit + Pan (Showcase Mode!)
    let hoverTrack = { hasPrev: false, x: 0, y: 0 };
    let showcaseDrag = { active: false, button: 0, x: 0, y: 0 };

    document.addEventListener('pointerlockchange', () => {
      const wasLocked = state.aim.pointerLocked;
      state.aim.pointerLocked = (document.pointerLockElement === canvas);
      hoverTrack.hasPrev = false;
      // In browsers where ESC exits pointer lock and consumes the keydown, automatically pop open the Pause Menu!
      if (wasLocked && !state.aim.pointerLocked && state.gameMode !== 'title' && !state.paused && !suppressUnlockPause) {
        setPaused(true);
      }
    });

    const applyMouseLookDelta = (dx, dy) => {
      if (state.gameMode === 'title' || state.gameMode === 'showcase' || state.paused) return;
      if (state.cameraMode !== 'follow') {
        cam.yaw = cam.wantYaw = cam.yaw - dx * 0.0055;
        cam.pitch = cam.wantPitch = clamp(cam.pitch + dy * 0.0045, -0.15, 1.05);
        return;
      }
      const bMode = getPlayerBreathMode();
      const sensMult = bMode === 'firing' ? 0.46 : bMode === 'charging' ? 0.68 : 1.0;
      const maxLead = bMode === 'firing' ? 0.44 : 0.58;

      cam.wantYaw -= dx * 0.0042 * sensMult;
      const yawLead = Math.atan2(Math.sin(cam.wantYaw - cam.yaw), Math.cos(cam.wantYaw - cam.yaw));
      cam.wantYaw = cam.yaw + clamp(yawLead, -maxLead, maxLead);

      cam.wantPitch = clamp(cam.wantPitch + dy * 0.0034 * sensMult, -0.16, 0.72);
    };

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('mouseleave', () => { hoverTrack.hasPrev = false; });

    canvas.addEventListener('mousedown', (e) => {
      if (state.gameMode === 'title' || state.paused) return;
      canvas.focus();
      audio.unlock();

      // Showcase Mode: Left-drag = 360° orbit, Right-drag = pan (no pointer lock, cursor visible!)
      if (state.gameMode === 'showcase') {
        showcaseDrag.active = true;
        showcaseDrag.button = e.button;
        showcaseDrag.x = e.clientX;
        showcaseDrag.y = e.clientY;
        showcaseCamLerp = null;
        return;
      }

      if (opts.fullscreen && document.pointerLockElement !== canvas && canvas.requestPointerLock) {
        try {
          const p = canvas.requestPointerLock();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (_) {}
      }

      if (e.button === 0) {
        triggerPlayerBite();
      } else if (e.button === 2) {
        e.preventDefault();
        triggerPlayerBreath();
      }
    });

    window.addEventListener('mouseup', () => {
      showcaseDrag.active = false;
    });

    window.addEventListener('mousemove', (e) => {
      if (state.gameMode === 'showcase') {
        if (!showcaseDrag.active || state.paused) return;
        const dx = e.clientX - showcaseDrag.x;
        const dy = e.clientY - showcaseDrag.y;
        showcaseDrag.x = e.clientX;
        showcaseDrag.y = e.clientY;
        if (showcaseDrag.button === 2) {
          // Right-drag: pan camera target around the monster to inspect close-up details
          const panScale = cam.dist * 0.0018;
          const rX = Math.cos(cam.yaw), rZ = -Math.sin(cam.yaw);
          showcasePanOffset[0] = clamp(showcasePanOffset[0] - rX * dx * panScale, -3.5, 3.5);
          showcasePanOffset[1] = clamp(showcasePanOffset[1] + dy * panScale, -1.4, 3.4);
          showcasePanOffset[2] = clamp(showcasePanOffset[2] - rZ * dx * panScale, -3.5, 3.5);
          cam.target[0] = clamp(cam.target[0] - rX * dx * panScale, SHOWCASE_ORIGIN[0] - 4.0, SHOWCASE_ORIGIN[0] + 4.0);
          cam.target[1] = clamp(cam.target[1] + dy * panScale, 0.35, 5.2);
          cam.target[2] = clamp(cam.target[2] - rZ * dx * panScale, SHOWCASE_ORIGIN[2] - 4.0, SHOWCASE_ORIGIN[2] + 4.0);
        } else {
          // Left-drag: smooth 360° turntable orbit
          cam.yaw = cam.wantYaw = cam.yaw - dx * 0.0075;
          cam.pitch = cam.wantPitch = clamp(cam.pitch + dy * 0.0060, -0.22, 1.18);
        }
        return;
      }

      if (document.pointerLockElement === canvas) {
        applyMouseLookDelta(e.movementX || 0, e.movementY || 0);
      } else if (e.target === canvas) {
        if (!hoverTrack.hasPrev) {
          hoverTrack.hasPrev = true;
          hoverTrack.x = e.clientX;
          hoverTrack.y = e.clientY;
          return;
        }
        const dx = e.clientX - hoverTrack.x;
        const dy = e.clientY - hoverTrack.y;
        hoverTrack.x = e.clientX;
        hoverTrack.y = e.clientY;
        applyMouseLookDelta(dx, dy);
      }
    });

    canvas.addEventListener('wheel', (e) => {
      if (state.gameMode === 'title' || state.paused) return;
      e.preventDefault();
      if (state.gameMode === 'showcase') {
        showcaseCamLerp = null;
        cam.dist = clamp(cam.dist + e.deltaY * 0.0075, 2.05, 19.5);
      } else {
        cam.dist = clamp(cam.dist + e.deltaY * 0.011, 5.2, 28.0);
      }
    }, { passive: false });

    // ======================== Player Actions ========================
    function triggerPlayerBite() {
      if (state.winner) return false;
      audio.ensure();
      if (state.playerRole === 'godzilla') {
        if (gzAnim.triggerBite()) {
          audio.playBiteSnap(true);
          return true;
        }
      } else {
        if (kgAnim.triggerSnakeBiteCombo()) {
          return true;
        }
      }
      return false;
    }

    function triggerPlayerBreath() {
      if (state.winner) return false;
      audio.ensure();
      if (state.playerRole === 'godzilla') {
        if (gzAnim.triggerAtomicBreath()) {
          audio.playAtomicSequence ? audio.playAtomicBreath(gzAnim.breath.chargeDuration, gzAnim.breath.fireDuration) : audio.playAtomicBreath(0.95, 2.15);
          return true;
        }
      } else {
        if (kgAnim.triggerGravityBeams()) {
          audio.playGravityBeams(kgAnim.beam.chargeDuration, kgAnim.beam.fireDuration);
          return true;
        }
      }
      return false;
    }

    function triggerPlayerJumpOrFlap() {
      if (state.winner) return false;
      audio.ensure();
      if (state.playerRole === 'godzilla') {
        if (gzAnim.triggerJump()) {
          audio.playStomp(0.9, EnvEngine.isWaterAt(gzAnim.pos[0], gzAnim.pos[2]));
          return true;
        }
      } else {
        const res = kgAnim.triggerJumpOrFlap();
        if (res) {
          if (res.mode === 'flap') audio.playWingFlap();
          else audio.playStomp(0.85, EnvEngine.isWaterAt(kgAnim.pos[0], kgAnim.pos[2]));
          return true;
        }
      }
      return false;
    }

    let evadeAltSign = 1;
    function triggerPlayerSkillE() {
      if (state.winner) return false;
      audio.ensure();
      if (state.playerRole === 'godzilla') {
        if (gzAnim.triggerGuard()) {
          audio.playStomp(1.05, EnvEngine.isWaterAt(gzAnim.pos[0], gzAnim.pos[2]));
          state.shake = Math.max(state.shake, 0.26);
          spawnPuff([gzAnim.pos[0], (gzAnim.groundY || 0) + 0.10, gzAnim.pos[2]], 10, {
            speed: 2.6, upSpeed: 1.3, spread: 1.1, gravity: 1.6,
            size0: 0.50, size1: 1.95, color: [0.32, 0.31, 0.29, 0.48], life: 0.88
          });
          return true;
        }
      } else {
        const dirInput = (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0) - (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0);
        const sideSign = dirInput !== 0 ? dirInput : (evadeAltSign *= -1);
        const rX = state.gameMode === 'showcase' ? Math.cos(kgAnim.yaw) : Math.cos(cam.yaw);
        const rZ = state.gameMode === 'showcase' ? -Math.sin(kgAnim.yaw) : -Math.sin(cam.yaw);
        if (kgAnim.triggerEvade(sideSign, rX, rZ)) {
          audio.playEvadeWhoosh();
          audio.playWingFlap();
          state.shake = Math.max(state.shake, 0.22);
          spawnPuff([kgAnim.pos[0], (kgAnim.groundY || 0) + 0.12, kgAnim.pos[2]], 12, {
            speed: 3.8, upSpeed: 1.4, spread: 1.4, gravity: 1.4,
            size0: 0.65, size1: 2.35, color: [0.36, 0.35, 0.33, 0.44], life: 0.85
          });
          return true;
        }
      }
      return false;
    }

    function spawnGravityFieldRocks(center, radius) {
      levitatingRocks.length = 0;
      const baseY = EnvEngine.getGroundHeight ? EnvEngine.getGroundHeight(center[0], center[2]) : 0.0;
      for (let i = 0; i < 20; i++) {
        const ang = (i / 20) * Math.PI * 2 + Math.random() * 0.4;
        const rad = (0.20 + 0.78 * Math.random()) * radius;
        levitatingRocks.push({
          angle0: ang,
          radius: rad,
          orbitSpd: (1.4 + Math.random() * 1.6) * (i % 2 === 0 ? 1 : -1),
          pos: [center[0] + Math.cos(ang) * rad, baseY + 0.12, center[2] + Math.sin(ang) * rad],
          velY: 0,
          targetH: 1.4 + Math.random() * 2.8,
          scale: [0.22 + Math.random() * 0.36, 0.18 + Math.random() * 0.32, 0.22 + Math.random() * 0.36],
          rot: [Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28],
          rotSpd: [(Math.random() - 0.5) * 5.0, (Math.random() - 0.5) * 5.0, (Math.random() - 0.5) * 5.0],
          col: i % 3 === 0 ? [0.36, 0.20, 0.15] : [0.32, 0.31, 0.29],
          falling: false,
          age: 0
        });
      }
    }

    function triggerPlayerSkillQ() {
      if (state.winner) return false;
      audio.ensure();
      if (state.playerRole === 'godzilla') {
        if (gzAnim.triggerTailWhip()) {
          audio.playTailWhip();
          return true;
        }
      } else {
        if (kgAnim.triggerGravityWave()) {
          audio.playGravityField();
          if (state.gameMode === 'showcase') {
            spawnGravityFieldRocks(kgAnim.gravWave.fieldCenter, kgAnim.gravWave.fieldRadius);
          }
          return true;
        }
      }
      return false;
    }

    function setShowCrosshair(flag) {
      state.showCrosshair = !!flag;
      return state.showCrosshair;
    }

    // Switching between Godzilla & King Ghidorah automatically restarts the match (or resets showcase spotlight)!
    function setPlayerRole(role) {
      if (role !== 'godzilla' && role !== 'ghidorah') return;
      if (state.gameMode === 'showcase') {
        resetShowcasePose(role);
        return;
      }
      resetMatch(role);
    }

    function setAIEnabled(enabled) {
      state.aiEnabled = !!enabled;
      return state.aiEnabled;
    }

    // ======================== Damage, Knockdown, Traps & Destructible City Logic ========================
    function applyDamage(targetKey, dmg, staggerAdd, hitWorldPos, knockDir, sparkColor, optsDmg) {
      if (state.winner || state.gameMode === 'showcase') return;
      optsDmg = optsDmg || {};
      const target = state.fighters[targetKey];
      const anim = target.anim;
      const attackerKey = targetKey === 'godzilla' ? 'ghidorah' : 'godzilla';

      // 1) Ghidorah E Invulnerability Window (0.10s..0.58s): 100% immune to damage & stagger!
      if (targetKey === 'ghidorah' && typeof kgAnim.isInvulnerable === 'function' && kgAnim.isInvulnerable()) {
        if (hitWorldPos) spawnShockRing(hitWorldPos, [1.0, 0.94, 0.55], 2.2, 0.22);
        return;
      }

      // 2) Ghidorah E Startup/Recovery Vulnerable Punish (+15% dmg & +55 bonus stagger -> high knockdown chance!)
      const kgEvadeVuln = (targetKey === 'ghidorah' && typeof kgAnim.isEvadeVulnerable === 'function' && kgAnim.isEvadeVulnerable());
      const vulnDmgMult = kgEvadeVuln ? 1.15 : 1.0;
      const vulnBonusStagger = (kgEvadeVuln && dmg >= 15) ? 55 : 0;
      if (kgEvadeVuln && knockDir && typeof kgAnim.applyLaunchImpulse === 'function') {
        kgAnim.applyLaunchImpulse(knockDir[0] * 5.2, knockDir[2] * 5.2, 1.05);
      }

      // 3) Godzilla E Dual-Arm Guard (-70% dmg, capped at -80% total with Normal Defense, 100% Super-Armor + Perfect Guard!)
      const gzGuarding = (targetKey === 'godzilla' && typeof gzAnim.isGuarding === 'function' && gzAnim.isGuarding());
      if (gzGuarding && typeof gzAnim.isPerfectGuardWindow === 'function' && gzAnim.isPerfectGuardWindow() && dmg >= 18) {
        gzAnim.onPerfectGuard();
        audio.playGuardClang(true);
        spawnShockRing([gzAnim.pos[0], gzAnim.pos[1] + 1.9, gzAnim.pos[2]], [0.35, 0.95, 1.0], 3.8, 0.34);
      }

      const atkMult = (!optsDmg.isEnvTrap && attackerKey === 'godzilla' && gzAnim.overheatMode) ? 1.12 : 1.0;
      const gzStanceDef = (targetKey === 'godzilla') ? (gzAnim.overheatMode ? 1.05 : 0.70) : 1.0;
      const gzGuardDef = gzGuarding ? 0.30 : 1.0;
      const combinedGzDef = Math.max(0.20, gzStanceDef * gzGuardDef);
      const gzStagDef = (targetKey === 'godzilla' && !gzAnim.overheatMode) ? 0.75 : 1.0;
      const kgAirStag = (targetKey === 'ghidorah' && kgAnim.flight.airborne) ? 1.20 : 1.0;

      const superArmor = (targetKey === 'godzilla' && typeof anim.hasSuperArmor === 'function' && anim.hasSuperArmor());
      const downProt = (anim.down.active && !optsDmg.ignoreDownMult) ? 0.35 : 1.0;
      const biteArmorMult = (superArmor && !gzGuarding) ? 0.55 : 1.0;
      // Cryo Ice-Shell Protection (0.75x damage, shatters early at 140 accumulated damage!)
      const freezeMult = (anim.freeze && anim.freeze.active) ? 0.75 : 1.0;

      const finalDmg = dmg * downProt * biteArmorMult * combinedGzDef * atkMult * vulnDmgMult * freezeMult;
      target.hp = Math.max(0, target.hp - finalDmg);
      target.hitFlash = superArmor ? 0.38 : 1.0;
      target.timeSinceHit = 0;
      if (targetKey !== state.playerRole && !optsDmg.isEnvTrap) {
        state.aim.hitMarker = 1.0;
      }
      state.shake = Math.min(1.0, state.shake + clamp(finalDmg / 95, 0.10, 0.65));

      // Early Ice-Shatter Protection so frozen kaiju cannot be 100-to-0 comboed!
      if (anim.freeze && anim.freeze.active && !optsDmg.isCryoBurst) {
        anim.freeze.dmgAccum = (anim.freeze.dmgAccum || 0) + finalDmg;
        if (anim.freeze.dmgAccum >= 140) {
          anim.breakFreeze();
          audio.playCryoBurst();
          spawnShockRing([anim.pos[0], anim.pos[1] + 1.6, anim.pos[2]], [0.55, 0.92, 1.0], 3.6, 0.32);
          spawnPuff([anim.pos[0], anim.pos[1] + 1.6, anim.pos[2]], 14, {
            kind: 'spark', speed: 5.2, upSpeed: 3.5, gravity: 6.5, size0: 0.26, size1: 0.06,
            color: [0.70, 0.95, 1.0, 1.0], life: 0.50
          });
        }
      }

      // Zero knockback when Godzilla has Guard or Bite Super-Armor!
      if (knockDir && !superArmor) {
        const push = clamp(dmg * 0.0085, 0.05, 0.65);
        anim.pos[0] = clamp(anim.pos[0] + knockDir[0] * push, -36, 36);
        anim.pos[2] = clamp(anim.pos[2] + knockDir[2] * push, -36, 36);
      }

      if (hitWorldPos) {
        const sc = superArmor ? [0.45, 0.92, 1.0] : (sparkColor || [1.0, 0.72, 0.25]);
        spawnShockRing(hitWorldPos, sc, superArmor ? 1.8 : 2.4, 0.28);
        spawnPuff(hitWorldPos, 8, {
          kind: 'spark',
          speed: 4.5,
          upSpeed: 2.8,
          gravity: 5.5,
          size0: 0.22,
          size1: 0.06,
          color: [sc[0], sc[1], sc[2], 1.0],
          life: 0.42
        });
      }

      if (target.hp <= 0) {
        if (state.gameMode === 'training') {
          target.hp = target.maxHp;
          target.stagger = 0;
          if (anim.freeze && anim.freeze.active) anim.breakFreeze();
          anim.triggerKnockdown(false);
          audio.playCrashCollapse();
          audio.playRoar(attackerKey);
          return;
        }
        target.hp = 0;
        if (anim.freeze && anim.freeze.active) anim.breakFreeze();
        anim.triggerKnockdown(true);
        audio.playCrashCollapse();
        state.winner = targetKey === 'godzilla' ? 'ghidorah' : 'godzilla';
        audio.playRoar(state.winner);
        state.shake = 1.0;
        return;
      }

      if (!anim.down.active && !superArmor && !(anim.gravLift && anim.gravLift.active)) {
        target.stagger += staggerAdd * gzStagDef * kgAirStag + vulnBonusStagger;
        if (target.stagger >= 100) {
          target.stagger = 0;
          if (anim.freeze && anim.freeze.active) anim.breakFreeze();
          anim.triggerKnockdown(false);
          audio.playCrashCollapse();
          audio.playRoar(attackerKey);
          state.shake = 0.85;
        } else if (dmg >= 25 && !(anim.freeze && anim.freeze.active)) {
          anim.triggerFlinch(clamp(dmg / 65, 0.4, 1.0));
        }
      }
    }

    function detonateTrap(tr) {
      if (!tr || tr.triggered) return;
      tr.triggered = true;
      tr.respawnTimer = (state.gameMode === 'training') ? 20.0 : 0.0;
      const basePos = [tr.x, 0.2, tr.z];

      if (tr.kind === 'cryoTower') {
        // Liquid Nitrogen Cryo Tower Burst -> 5.5m Freezing Mist Cloud (2.0s freeze!)
        audio.playCryoBurst();
        state.shake = Math.min(1.0, state.shake + 0.48);
        spawnShockRing([tr.x, 0.15, tr.z], [0.42, 0.90, 1.0], tr.blastRadius * 1.15, 0.48);
        spawnPuff([tr.x, 0.4, tr.z], 26, {
          speed: 4.2, upSpeed: 2.8, spread: 1.4, gravity: 0.35,
          size0: 0.75, size1: 3.2, color: [0.78, 0.94, 1.0, 0.68], life: 1.85
        });
        spawnPuff([tr.x, 1.1, tr.z], 16, {
          kind: 'spark', speed: 5.5, upSpeed: 3.8, spread: 1.0, gravity: 5.5,
          size0: 0.26, size1: 0.06, color: [0.55, 0.95, 1.0, 1.0], life: 0.65
        });
        activeCryoClouds.push({ x: tr.x, z: tr.z, radius: tr.blastRadius, timer: 2.5, freezeSec: tr.freezeSec || 2.0 });

        for (const k of ['godzilla', 'ghidorah']) {
          const a = state.fighters[k].anim;
          const d = Math.hypot(a.pos[0] - tr.x, a.pos[2] - tr.z);
          if (d <= tr.blastRadius && a.pos[1] < 2.8) {
            applyDamage(k, tr.damage, tr.stagger, [a.pos[0], a.pos[1] + 1.5, a.pos[2]], null, [0.45, 0.92, 1.0], { isEnvTrap: true, isCryoBurst: true });
            a.triggerFreeze(tr.freezeSec || 2.0);
          }
        }
      } else {
        // Oil Pipe Tower / Oil Tanker Truck Fiery Explosion!
        const isLarge = (tr.kind === 'oilTower');
        audio.playOilExplosion(isLarge);
        state.shake = Math.min(1.0, state.shake + (isLarge ? 0.88 : 0.62));
        spawnShockRing([tr.x, 0.18, tr.z], [1.0, 0.52, 0.12], tr.blastRadius * 1.2, 0.45);
        // Bright orange-yellow fireball core + rising black oil-smoke plume!
        spawnPuff([tr.x, 0.6, tr.z], isLarge ? 22 : 15, {
          kind: 'spark', speed: isLarge ? 6.2 : 4.8, upSpeed: isLarge ? 5.5 : 4.2, spread: 1.2, gravity: 4.2,
          size0: isLarge ? 0.95 : 0.68, size1: 0.18, color: [1.35, 0.58, 0.12, 1.0], life: 0.72
        });
        spawnPuff([tr.x, 0.8, tr.z], isLarge ? 24 : 16, {
          speed: isLarge ? 3.8 : 2.8, upSpeed: isLarge ? 4.4 : 3.4, spread: 1.4, gravity: -0.35,
          size0: 0.95, size1: isLarge ? 3.8 : 2.8, color: [0.12, 0.11, 0.10, 0.72], life: 2.1
        });

        for (const k of ['godzilla', 'ghidorah']) {
          const a = state.fighters[k].anim;
          const dx = a.pos[0] - tr.x, dz = a.pos[2] - tr.z;
          const d = Math.hypot(dx, dz);
          if (d <= tr.blastRadius && a.pos[1] < 3.4) {
            const falloff = clamp(1.15 - (d / tr.blastRadius) * 0.45, 0.65, 1.0);
            const kDir = d > 0.05 ? [dx / d, 0, dz / d] : [0, 0, 1];
            applyDamage(k, tr.damage * falloff, tr.stagger * falloff, [a.pos[0], a.pos[1] + 1.5, a.pos[2]], kDir, [1.0, 0.55, 0.12], { isEnvTrap: true });
            if (k === 'ghidorah' && !kgAnim.isInvulnerable() && typeof kgAnim.applyLaunchImpulse === 'function') {
              kgAnim.applyLaunchImpulse(kDir[0] * (isLarge ? 4.4 : 3.0), kDir[2] * (isLarge ? 4.4 : 3.0), isLarge ? 0.9 : 0.5);
            }
          }
        }
        // Blast nearby destructible Ginza buildings & chain-detonate adjacent oil traps!
        for (const b of env.buildings) {
          if (!b.destroyed && Math.hypot(b.x - tr.x, b.z - tr.z) < tr.blastRadius + b.halfX) {
            damageBuilding(b, isLarge ? 110 : 70, false, true);
          }
        }
        if (env.traps) {
          for (const other of env.traps) {
            if (!other.triggered && other !== tr && Math.hypot(other.x - tr.x, other.z - tr.z) < tr.blastRadius * 0.98) {
              pendingChainTraps.push({ trap: other, delay: 0.18 });
            }
          }
        }
      }

      // Scorch or frost the collapsed trap vertices in VBO
      for (let v = 0; v < tr.vertCount; v++) {
        if (tr.kind === 'cryoTower') {
          env.colors[(tr.startVert + v) * 4]     = 0.45;
          env.colors[(tr.startVert + v) * 4 + 1] = 0.72;
          env.colors[(tr.startVert + v) * 4 + 2] = 0.88;
          env.colors[(tr.startVert + v) * 4 + 3] = 0.85;
        } else {
          env.colors[(tr.startVert + v) * 4]     = 0.10;
          env.colors[(tr.startVert + v) * 4 + 1] = 0.09;
          env.colors[(tr.startVert + v) * 4 + 2] = 0.08;
          env.colors[(tr.startVert + v) * 4 + 3] = 0.50;
        }
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, envColBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, env.colors);
    }

    function damageBuilding(b, dmg, isBlueBeam, isGoldBeam) {
      if (b.destroyed) return;
      b.hp -= dmg;
      if (isBlueBeam) b.heatBlue = Math.min(1.0, b.heatBlue + dmg * 0.045);
      if (isGoldBeam) b.heatGold = Math.min(1.0, b.heatGold + dmg * 0.045);
      if (b.hp <= 0) {
        b.hp = 0;
        b.destroyed = true;
        audio.playCrashCollapse();
        state.shake = Math.min(0.85, state.shake + 0.35);
        // Erupt collapsing brick/concrete dust & flying debris!
        spawnPuff([b.x, b.maxH * 0.45, b.z], 18, {
          speed: 3.2,
          upSpeed: 3.4,
          spread: b.halfX * 1.3,
          gravity: 1.8,
          size0: 0.85,
          size1: 2.8,
          color: [0.32, 0.28, 0.24, 0.62],
          life: 1.35
        });
        spawnPuff([b.x, b.maxH * 0.6, b.z], 10, {
          kind: 'spark',
          speed: 5.0,
          upSpeed: 4.2,
          spread: b.halfX,
          gravity: 7.5,
          size0: 0.28,
          size1: 0.10,
          color: isBlueBeam ? [0.25, 0.82, 1.0, 1.0] : [1.0, 0.58, 0.15, 1.0],
          life: 0.75
        });
      }
    }

    function updateDestructibleBuildings(dt) {
      let dirtyPos = false, dirtyCol = false;
      for (const b of env.buildings) {
        if (b.crushHit > 0) {
          damageBuilding(b, b.crushHit, false, false);
          b.crushHit = 0;
        }
        if (b.destroyed && b.collapseScale > 0.16) {
          b.collapseScale = Math.max(0.16, b.collapseScale - dt * 1.45);
          b.h = b.maxH * b.collapseScale;
          for (let v = 0; v < b.vertCount; v++) {
            const oy = b.origY[v];
            // Jagged rubble mound profile at collapsed height
            const jag = 0.82 + 0.35 * Math.sin(v * 3.7 + b.id);
            env.positions[(b.startVert + v) * 3 + 1] = oy * b.collapseScale * jag;
          }
          dirtyPos = true;
        }
        if (b.heatBlue > 0.002 || b.heatGold > 0.002) {
          // 5.0-second slow fade of glowing red beam scorch on building facades!
          b.heatBlue = Math.max(0, b.heatBlue - dt * 0.20);
          b.heatGold = Math.max(0, b.heatGold - dt * 0.20);
          const totHeat = Math.max(b.heatBlue, b.heatGold);
          for (let v = 0; v < b.vertCount; v++) {
            const a0 = b.origCol[v * 4 + 3];
            if (a0 >= 0.95) {
              env.colors[(b.startVert + v) * 4 + 3] = 1.0 + totHeat;
            }
          }
          dirtyCol = true;
        }
      }
      if (env.traps) {
        for (const tr of env.traps) {
          if (tr.triggered && tr.collapseScale > 0.22) {
            tr.collapseScale = Math.max(0.22, tr.collapseScale - dt * 2.4);
            tr.h = tr.maxH * tr.collapseScale;
            for (let v = 0; v < tr.vertCount; v++) {
              const oy = tr.origY[v];
              const jag = 0.78 + 0.36 * Math.sin(v * 4.3 + tr.id);
              env.positions[(tr.startVert + v) * 3 + 1] = oy * tr.collapseScale * jag;
            }
            dirtyPos = true;
          } else if (tr.triggered && state.gameMode === 'training' && tr.respawnTimer > 0) {
            tr.respawnTimer -= dt;
            if (tr.respawnTimer <= 0) {
              tr.triggered = false;
              tr.collapseScale = 1.0;
              tr.h = tr.maxH;
              for (let v = 0; v < tr.vertCount; v++) {
                env.positions[(tr.startVert + v) * 3 + 1] = tr.origY[v];
                env.colors[(tr.startVert + v) * 4]     = tr.origCol[v * 4];
                env.colors[(tr.startVert + v) * 4 + 1] = tr.origCol[v * 4 + 1];
                env.colors[(tr.startVert + v) * 4 + 2] = tr.origCol[v * 4 + 2];
                env.colors[(tr.startVert + v) * 4 + 3] = tr.origCol[v * 4 + 3];
              }
              dirtyPos = true;
              dirtyCol = true;
              spawnShockRing([tr.x, 0.12, tr.z], tr.kind === 'cryoTower' ? [0.45, 0.90, 1.0] : [1.0, 0.75, 0.25], 2.2, 0.32);
            }
          } else if (!tr.triggered && tr.kind === 'cryoTower' && Math.random() < dt * 3.2) {
            // Subtle white liquid-nitrogen vapor mist venting from intact Cryo Towers!
            spawnPuff([tr.x, tr.h * 0.75, tr.z], 1, {
              speed: 0.45, upSpeed: 0.65, spread: 0.65, gravity: 0.12,
              size0: 0.28, size1: 1.05, color: [0.84, 0.95, 1.0, 0.30], life: 1.25
            });
          }
        }
      }
      if (dirtyPos) {
        gl.bindBuffer(gl.ARRAY_BUFFER, envPosBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, env.positions);
      }
      if (dirtyCol) {
        gl.bindBuffer(gl.ARRAY_BUFFER, envColBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, env.colors);
      }
    }

    // ======================== Smart Kaiju Opponent AI ========================
    function computeAIInput(dt, aiRole) {
      if (!state.aiEnabled || state.winner) return {};
      const me = state.fighters[aiRole].anim;
      const foe = state.fighters[aiRole === 'godzilla' ? 'ghidorah' : 'godzilla'].anim;
      if (me.down.active || (me.freeze && me.freeze.active) || (me.gravLift && me.gravLift.active)) return {};

      const dx = foe.pos[0] - me.pos[0];
      const dz = foe.pos[2] - me.pos[2];
      const dist = Math.hypot(dx, dz);
      const desiredYaw = Math.atan2(dx, dz);
      const yawErr = Math.atan2(Math.sin(desiredYaw - me.yaw), Math.cos(desiredYaw - me.yaw));

      // Reactive Defensive AI Reflexes (E Guard & E Lateral Evade!)
      if (aiRole === 'godzilla') {
        const incomingDanger = (foe.gravWave && foe.gravWave.active && foe.gravWave.phase === 'charging' && dist < 8.5)
                            || (foe.beam.state === 'charging' && foe.beam.timer > 0.45)
                            || (foe.bite.active && dist < 4.5);
        if (incomingDanger && me.guard.cooldownLeft <= 0 && Math.random() < dt * 3.4) {
          if (me.triggerGuard()) audio.playGuardClang(false);
        }
      } else {
        const incomingDanger = (foe.tailWhip && foe.tailWhip.active && dist < 6.0)
                            || (foe.bite.active && dist < 5.0)
                            || (foe.breath.state === 'charging' && foe.breath.timer > 0.55);
        if (incomingDanger && me.evade.cooldownLeft <= 0 && Math.random() < dt * 3.8) {
          if (me.triggerEvade(state.ai.strafeDir)) audio.playEvadeWhoosh();
        }
      }

      state.ai.decisionTimer -= dt;
      if (state.ai.decisionTimer <= 0) {
        state.ai.decisionTimer = 0.45 + Math.random() * 0.55;
        if (Math.random() < 0.3) state.ai.strafeDir *= -1;

        if (aiRole === 'godzilla') {
          const wantOverheat = (dist > 6.5 || foe.pos[1] - foe.groundY > 1.2) && state.fighters.godzilla.hp > 260;
          if (wantOverheat !== me.overheatMode && Math.random() < 0.45) me.toggleOverheatMode();
        } else {
          if (!me.flight.airborne && dist > 4.6 && dist < 8.5 && me.wingsSpread && Math.random() < 0.40) {
            me.wingsSpread = false;
          }
        }

        if (aiRole === 'godzilla' && dist < 5.2 && Math.abs(foe.pos[1] - me.pos[1]) < 2.8 && me.tailWhip.cooldownLeft <= 0 && Math.random() < 0.42) {
          // AI Godzilla uses Q 360° Tail Whip to knock away close/low-hovering Ghidorah!
          if (me.triggerTailWhip()) audio.playTailWhip();
        } else if (Math.abs(yawErr) < 0.48) {
          if (aiRole === 'ghidorah' && dist >= 3.5 && dist <= 16.5 && !foe.down.active && me.gravWave.cooldownLeft <= 0 && Math.random() < 0.38) {
            // AI Ghidorah fires Q Single-Head Blue Gravity Beam!
            if (me.triggerGravityWave()) {
              audio.playGravityField();
            }
          } else if (dist < 4.8 && Math.abs(foe.pos[1] - me.pos[1]) < 2.2) {
            if (aiRole === 'godzilla') {
              if (me.triggerBite()) audio.playBiteSnap(true);
            } else {
              me.triggerSnakeBiteCombo();
            }
          } else if (dist >= 5.2 && dist <= 19.5 && Math.random() < 0.48) {
            if (aiRole === 'godzilla') {
              if (me.triggerAtomicBreath()) audio.playAtomicBreath(me.breath.chargeDuration, me.breath.fireDuration);
            } else {
              if (me.triggerGravityBeams()) audio.playGravityBeams(me.beam.chargeDuration, me.beam.fireDuration);
            }
          } else if (aiRole === 'ghidorah' && dist > 6.5 && Math.random() < 0.38) {
            if (!me.wingsSpread) me.wingsSpread = true;
            const r = me.triggerJumpOrFlap();
            if (r && r.mode === 'flap') audio.playWingFlap();
          } else if (aiRole === 'godzilla' && dist > 5.0 && dist < 8.5 && Math.random() < 0.22) {
            if (me.triggerJump()) audio.playStomp(0.85, false);
          }
        }
      }

      // Keep AI Ghidorah aloft for 2-3 flaps occasionally
      if (aiRole === 'ghidorah' && me.flight.airborne && me.wingsSpread && me.flight.velY < -0.5 && me.flight.energy > 45 && Math.random() < dt * 2.2) {
        const r = me.triggerJumpOrFlap();
        if (r && r.mode === 'flap') audio.playWingFlap();
      }

      const turn = clamp(yawErr * 2.2, -1, 1);
      let forward = 0;
      if (dist > 4.2) forward = 0.88;
      else if (dist < 2.9) forward = -0.45;
      else forward = 0.25;

      return { forward, turn };
    }

    // ======================== Step Simulation & VFX ========================
    let gzBeamHit = [0, 2, 20];
    let kgBeamHits = [[0, 2, 20], [0, 2, 20], [0, 2, 20]];
    let kgBlueGravHit = [0, 0.5, 10];
    let smokeTimer = 0;
    let ashMoteTimer = 0;

    function handleSurfaceImpact(pos, intensity) {
      const inBay = EnvEngine.isWaterAt(pos[0], pos[2]);
      audio.playStomp(intensity, inBay);
      if (inBay) {
        // White foaming Tokyo Bay splash plume at lowered waterSurfaceY (-0.58)!
        spawnPuff([pos[0], waterSurfaceY + 0.08, pos[2]], Math.round(11 * intensity), {
          speed: 2.8 * intensity,
          upSpeed: 4.1 * intensity,
          spread: 0.72,
          gravity: 6.8,
          size0: 0.46,
          size1: 1.75,
          color: [0.86, 0.91, 0.96, 0.72],
          life: 0.76
        });
      } else {
        // 1949 Ginza ash & dust plume!
        spawnPuff([pos[0], 0.05, pos[2]], Math.round(7 * intensity), {
          speed: 1.9 * intensity,
          upSpeed: 1.4 * intensity,
          spread: 0.55,
          gravity: 1.5,
          size0: 0.38,
          size1: 1.55 * intensity,
          color: [0.42, 0.40, 0.37, 0.46],
          life: 0.85
        });
      }
    }

    function stepSimulation(dt) {
      if (state.gameMode === 'title') return;

      // ==================== SHOWCASE STUDIO MODE ====================
      if (state.gameMode === 'showcase') {
        const effDt = state.showcase.slowMo ? dt * 0.35 : dt;
        const isGz = (state.playerRole === 'godzilla');
        const activeAnim = isGz ? gzAnim : kgAnim;

        // Smooth camera preset transitions & optional 360° turntable auto-rotation
        if (showcaseCamLerp) {
          const k = 1.0 - Math.exp(-7.5 * dt);
          const yDiff = Math.atan2(Math.sin(showcaseCamLerp.yaw - cam.yaw), Math.cos(showcaseCamLerp.yaw - cam.yaw));
          cam.yaw += yDiff * k;
          cam.wantYaw = cam.yaw;
          cam.pitch = cam.wantPitch = lerp(cam.pitch, showcaseCamLerp.pitch, k);
          cam.dist = lerp(cam.dist, showcaseCamLerp.dist, k);
          cam.target[0] = lerp(cam.target[0], showcaseCamLerp.target[0], k);
          cam.target[1] = lerp(cam.target[1], showcaseCamLerp.target[1], k);
          cam.target[2] = lerp(cam.target[2], showcaseCamLerp.target[2], k);
          if (Math.abs(yDiff) < 0.005 && Math.abs(cam.dist - showcaseCamLerp.dist) < 0.03) {
            showcaseCamLerp = null;
          }
        } else if (state.showcase.autoRotate && !showcaseDrag.active) {
          cam.yaw = cam.wantYaw = cam.yaw + dt * 0.36;
        }

        // Update ONLY the showcased kaiju in-place at SHOWCASE_ORIGIN
        const showInput = { demoWalk: state.showcase.demoWalk, forward: 0, turn: 0 };
        activeAnim.update(effDt, showInput, []);

        // Gently return to showcase pedestal center when not lunging/gliding
        const isMovingBurst = isGz ? (gzAnim.bite.active || gzAnim.jump.airborne) : (kgAnim.bite.active || kgAnim.flight.airborne);
        if (!isMovingBurst) {
          activeAnim.pos[0] = lerp(activeAnim.pos[0], SHOWCASE_ORIGIN[0], 1 - Math.exp(-3.8 * dt));
          activeAnim.pos[2] = lerp(activeAnim.pos[2], SHOWCASE_ORIGIN[2], 1 - Math.exp(-3.8 * dt));
          const yawBack = Math.atan2(Math.sin(0 - activeAnim.yaw), Math.cos(0 - activeAnim.yaw));
          activeAnim.yaw += yawBack * (1 - Math.exp(-4.0 * dt));
          activeAnim.targetYaw = activeAnim.yaw;
        } else {
          // Keep burst neatly inside showcase plaza
          activeAnim.pos[0] = clamp(activeAnim.pos[0], SHOWCASE_ORIGIN[0] - 4.5, SHOWCASE_ORIGIN[0] + 4.5);
          activeAnim.pos[2] = clamp(activeAnim.pos[2], SHOWCASE_ORIGIN[2] - 4.5, SHOWCASE_ORIGIN[2] + 6.5);
        }

        // Follow vertical lift slightly during jump/flight while preserving preset/pan offset
        if (!showcaseCamLerp) {
          const roleKey = isGz ? 'godzilla' : 'ghidorah';
          const basePreset = SHOWCASE_PRESETS[roleKey][state.showcase.preset] || SHOWCASE_PRESETS[roleKey].hero;
          const desiredTx = activeAnim.pos[0] + basePreset.off[0] + showcasePanOffset[0];
          const desiredTy = activeAnim.pos[1] + basePreset.off[1] + showcasePanOffset[1];
          const desiredTz = activeAnim.pos[2] + basePreset.off[2] + showcasePanOffset[2];
          cam.target[0] = lerp(cam.target[0], desiredTx, 1 - Math.exp(-6.5 * dt));
          cam.target[1] = lerp(cam.target[1], desiredTy, 1 - Math.exp(-6.5 * dt));
          cam.target[2] = lerp(cam.target[2], desiredTz, 1 - Math.exp(-6.5 * dt));
        }

        state.shake = Math.max(0, state.shake - dt * 2.6);

        // Emit showcase action VFX (stomps, slams, tail whip, gravity field, wing gusts, embers, beams)
        if (isGz) {
          const gzEv = gzAnim.lastCombatEvents;
          for (const st of gzEv.stomps) handleSurfaceImpact(st.pos, st.intensity * 0.65);
          for (const sl of gzEv.slams) {
            handleSurfaceImpact(sl.pos, sl.intensity);
            state.shake = Math.max(state.shake, 0.28 * sl.intensity);
          }
          for (const bh of gzEv.biteHits) {
            audio.playBiteSnap(!bh.isRip);
            state.shake = Math.max(state.shake, bh.isRip ? 0.34 : 0.26);
            spawnPuff([gzAnim.pos[0], 0.12, gzAnim.pos[2]], 6, {
              speed: 2.2, upSpeed: 1.1, spread: 0.9, gravity: 1.6,
              size0: 0.45, size1: 1.5, color: [0.34, 0.33, 0.31, 0.42], life: 0.72
            });
          }
          if (gzEv.tailWhipHits) {
            for (const tw of gzEv.tailWhipHits) {
              state.shake = Math.max(state.shake, 0.42);
              spawnPuff([tw.pos[0], 0.18, tw.pos[2]], 18, {
                speed: 4.8, upSpeed: 1.6, spread: 2.6, gravity: 1.5,
                size0: 0.70, size1: 2.6, color: [0.34, 0.33, 0.31, 0.50], life: 0.95
              });
            }
          }
          if (gzEv.guardChargeHits) {
            for (const gc of gzEv.guardChargeHits) {
              state.shake = Math.max(state.shake, 0.34);
              spawnPuff([gzAnim.pos[0], 0.15, gzAnim.pos[2]], 12, {
                speed: 3.2, upSpeed: 1.4, spread: 1.2, gravity: 1.6,
                size0: 0.55, size1: 2.0, color: [0.34, 0.33, 0.31, 0.48], life: 0.82
              });
            }
          }
          if (gzAnim.breath.beamPower > 0.05) {
            const ro = gzAnim.breath.muzzleWorldPos;
            const rd = gzAnim.breath.beamDirWorld;
            gzBeamHit = v3.add(ro, v3.scale(rd, 18.0));
            if (Math.random() < 0.55) {
              spawnPuff(gzBeamHit, 1, { kind: 'spark', speed: 3.5, upSpeed: 2.2, gravity: 4.5, size0: 0.22, size1: 0.05, color: [0.3, 0.88, 1.0, 1.0], life: 0.32 });
            }
          }
          if (gzAnim.breath.chestEmber > 0.15 && Math.random() < gzAnim.breath.chestEmber * 0.55) {
            spawnPuff(gzAnim.breath.chestWorldPos, 1, {
              kind: 'spark', speed: 0.75, upSpeed: 1.85, spread: 0.32, gravity: -0.6,
              size0: 0.14, size1: 0.03, color: [1.4, 0.38, 0.05, 1.0], life: 0.65
            });
          }
        } else {
          const kgEv = kgAnim.lastCombatEvents;
          for (const st of kgEv.stomps) handleSurfaceImpact(st.pos, st.intensity * 0.65);
          for (const wg of kgEv.wingGusts) {
            spawnShockRing([wg.pos[0], Math.max(0.08, wg.pos[1] + 0.4), wg.pos[2]], [1.0, 0.82, 0.35], 4.6, 0.38);
            if (wg.pos[1] < 1.8) handleSurfaceImpact([wg.pos[0], 0.02, wg.pos[2]], 0.65);
          }
          for (const sl of kgEv.slams) {
            handleSurfaceImpact(sl.pos, sl.intensity);
            spawnShockRing(sl.pos, [1.0, 0.78, 0.28], 4.0, 0.38);
          }
          for (const bs of kgEv.biteSnaps) {
            audio.playBiteSnap(bs.isFinisher);
            spawnShockRing(bs.pos, [1.0, 0.80, 0.25], bs.isFinisher ? 2.0 : 1.35, 0.24);
          }
          if (kgAnim.gravWave && kgAnim.gravWave.active) {
            const fc = kgAnim.gravWave.fieldCenter;
            if (kgAnim.gravWave.beamPower > 0.05) {
              const ro = kgAnim.muzzles[0].pos;
              const rd = kgAnim.muzzles[0].dir;
              kgBlueGravHit = (kgAnim.gravWave.phase === 'channeling')
                ? [fc[0], 1.6, fc[2]]
                : v3.add(ro, v3.scale(rd, 7.2));
              if (kgAnim.gravWave.phase === 'firingBeam') {
                kgAnim.gravWave.fieldCenter = [kgBlueGravHit[0], 0.0, kgBlueGravHit[2]];
              }
            }
            if (kgAnim.gravWave.vortexPower > 0.15 && Math.random() < effDt * 18.0) {
              const ang = Math.random() * Math.PI * 2;
              const rr = (0.45 + 0.55 * Math.random()) * kgAnim.gravWave.fieldRadius * 0.82;
              spawnPuff([fc[0] + Math.cos(ang) * rr, 0.5 + Math.random() * 2.4, fc[2] + Math.sin(ang) * rr], 1, {
                speed: 1.1, upSpeed: 1.6, spread: 0.5, gravity: -0.4,
                size0: 1.15, size1: 2.75, color: [0.16, 0.58, 0.98, 0.36], life: 0.82
              });
              spawnShockRing([fc[0], 0.10, fc[2]], [0.22, 0.78, 1.45], kgAnim.gravWave.fieldRadius, 0.34);
            }
          }
          if (kgAnim.beam.beamPower > 0.05) {
            for (let m = 0; m < 3; m++) {
              const ro = kgAnim.muzzles[m].pos;
              const rd = kgAnim.muzzles[m].dir;
              kgBeamHits[m] = v3.add(ro, v3.scale(rd, 18.0));
              if (Math.random() < 0.32) {
                spawnPuff(kgBeamHits[m], 1, { kind: 'spark', speed: 3.4, upSpeed: 2.2, gravity: 4.5, size0: 0.22, size1: 0.05, color: [1.0, 0.84, 0.22, 1.0], life: 0.30 });
              }
            }
          }
        }
        // Update levitating rocks in Showcase Mode too!
        for (let r = levitatingRocks.length - 1; r >= 0; r--) {
          const rk = levitatingRocks[r];
          rk.age += effDt;
          if (!kgAnim.gravWave.active || kgAnim.gravWave.phase === 'slamming') rk.falling = true;
          if (!rk.falling) {
            rk.angle0 += rk.orbitSpd * effDt;
            const fc = kgAnim.gravWave.fieldCenter;
            rk.pos[0] = fc[0] + Math.cos(rk.angle0) * rk.radius;
            rk.pos[2] = fc[2] + Math.sin(rk.angle0) * rk.radius;
            rk.pos[1] = lerp(rk.pos[1], rk.targetH, 1 - Math.exp(-3.2 * effDt));
          } else {
            rk.velY -= 22.0 * effDt;
            rk.pos[1] += rk.velY * effDt;
            if (rk.pos[1] <= 0.08) { levitatingRocks.splice(r, 1); continue; }
          }
          rk.rot[0] += rk.rotSpd[0] * effDt; rk.rot[1] += rk.rotSpd[1] * effDt; rk.rot[2] += rk.rotSpd[2] * effDt;
        }

        // Gentle atmospheric Ginza smoke & particle update
        smokeTimer -= effDt;
        if (smokeTimer <= 0) {
          smokeTimer = 0.26;
          const cr = env.craters[Math.floor(Math.random() * env.craters.length)];
          spawnPuff([cr.x, 0.1, cr.z], 1, {
            speed: 0.3, upSpeed: 1.1, spread: cr.r * 0.45, gravity: -0.22,
            size0: 0.5, size1: 2.1, color: [0.14, 0.12, 0.12, 0.26], life: 2.2
          });
        }
        for (let i = particles.length - 1; i >= 0; i--) {
          const p = particles[i];
          p.age += effDt;
          if (p.age >= p.life) { particles.splice(i, 1); continue; }
          p.pos[0] += p.vel[0] * effDt;
          p.pos[1] += p.vel[1] * effDt;
          p.pos[2] += p.vel[2] * effDt;
          p.vel[1] -= p.gravity * effDt;
          if (p.pos[1] < 0.04 && p.gravity > 0) { p.pos[1] = 0.04; p.vel[1] *= -0.25; }
        }
        return;
      }

      // 1) Update Damped Follow Camera Orientation (+ Mobile Soft Lock-On that yields during Breath/Beam!)
      const bMode = getPlayerBreathMode();
      state.aim.breathMode = bMode;
      state.aim.hitMarker = Math.max(0, state.aim.hitMarker - dt * 4.2);
      if (manualLookTimer > 0) manualLookTimer = Math.max(0, manualLookTimer - dt);

      if (state.cameraMode === 'follow') {
        // Soft Lock-On: gently keeps enemy kaiju in frame for movement & melee,
        // but pauses during Atomic Breath / Gravity Beams so player manually adjusts aim!
        if (state.softLockOn && !state.winner && bMode === 'normal' && manualLookTimer <= 0) {
          const meAnim = state.playerRole === 'godzilla' ? gzAnim : kgAnim;
          const foeAnim = state.playerRole === 'godzilla' ? kgAnim : gzAnim;
          const dxF = foeAnim.pos[0] - meAnim.pos[0];
          const dzF = foeAnim.pos[2] - meAnim.pos[2];
          const hDist = Math.hypot(dxF, dzF);
          if (hDist > 1.2) {
            const targetCamYaw = Math.atan2(dxF, dzF) + Math.PI;
            const yDiff = Math.atan2(Math.sin(targetCamYaw - cam.wantYaw), Math.cos(targetCamYaw - cam.wantYaw));
            cam.wantYaw += yDiff * (1.0 - Math.exp(-3.2 * dt));
            const targetPitch = clamp(0.19 - Math.atan2((foeAnim.pos[1] - meAnim.pos[1]) * 0.50, Math.max(4.5, hDist)), -0.02, 0.34);
            cam.wantPitch = lerp(cam.wantPitch, targetPitch, 1.0 - Math.exp(-2.2 * dt));
          }
        }

        const camDamp = bMode === 'firing' ? 3.10 : bMode === 'charging' ? 4.10 : 5.20;
        const maxYawRate = bMode === 'firing' ? 1.05 : bMode === 'charging' ? 1.65 : 2.65;
        const maxPitchRate = bMode === 'firing' ? 0.72 : bMode === 'charging' ? 1.15 : 1.85;

        const yawErr = Math.atan2(Math.sin(cam.wantYaw - cam.yaw), Math.cos(cam.wantYaw - cam.yaw));
        const desiredYawStep = yawErr * (1.0 - Math.exp(-camDamp * dt));
        cam.yaw += clamp(desiredYawStep, -maxYawRate * dt, maxYawRate * dt);

        const pitchErr = cam.wantPitch - cam.pitch;
        const desiredPitchStep = pitchErr * (1.0 - Math.exp(-camDamp * dt));
        cam.pitch = clamp(cam.pitch + clamp(desiredPitchStep, -maxPitchRate * dt, maxPitchRate * dt), -0.16, 0.72);

        state.aim.leadOffsetPx[0] = clamp(-yawErr * 125.0, -48, 48);
        state.aim.leadOffsetPx[1] = clamp(pitchErr * 125.0, -42, 42);
      } else {
        state.aim.leadOffsetPx[0] = 0;
        state.aim.leadOffsetPx[1] = 0;
      }

      // 2) Pure Camera-Relative WASD + Virtual Touch Joystick Translation!
      const kbFwd = (keys['KeyW'] || keys['ArrowUp'] ? 1 : 0) - (keys['KeyS'] || keys['ArrowDown'] ? 1 : 0);
      const kbRight = (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0) - (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0);
      const moveFwd = clamp(kbFwd + touchMove.fwd, -1, 1);
      const moveRight = clamp(kbRight + touchMove.right, -1, 1);
      const camFwdX = -Math.sin(cam.yaw), camFwdZ = -Math.cos(cam.yaw);
      const camRightX = Math.cos(cam.yaw), camRightZ = -Math.sin(cam.yaw);
      let wmx = camFwdX * moveFwd + camRightX * moveRight;
      let wmz = camFwdZ * moveFwd + camRightZ * moveRight;
      const wmLen = Math.hypot(wmx, wmz);
      if (wmLen > 1.0) { wmx /= wmLen; wmz /= wmLen; }

      const playerAnimRef = state.playerRole === 'godzilla' ? gzAnim : kgAnim;
      let playerAimYaw = cam.yaw + Math.PI;
      if (state.cameraMode === 'follow' && state.aim.worldPt) {
        const ax = state.aim.worldPt[0] - playerAnimRef.pos[0];
        const az = state.aim.worldPt[2] - playerAnimRef.pos[2];
        const aimHorizDist = Math.hypot(ax, az);
        if (aimHorizDist > 4.2) {
          // Face the exact 3D crosshair point (compensates for right-shoulder camera offset!)
          playerAimYaw = Math.atan2(ax, az);
        }
      }
      const playerAimPitch = clamp(cam.pitch - 0.16, -0.40, 0.42);
      const pInput = {
        worldMoveX: wmx,
        worldMoveZ: wmz,
        forward: moveFwd,
        turn: 0,
        aimYaw: state.cameraMode === 'follow' ? playerAimYaw : undefined,
        aimPitch: state.cameraMode === 'follow' ? playerAimPitch : 0
      };

      const gzInput = state.playerRole === 'godzilla' ? Object.assign({}, pInput) : computeAIInput(dt, 'godzilla');
      const kgInput = state.playerRole === 'ghidorah' ? Object.assign({}, pInput) : computeAIInput(dt, 'ghidorah');

      // Supply exact Sloped Seabed Height & Progressive Tokyo Bay Water Depth!
      gzInput.groundY = EnvEngine.getGroundHeight ? EnvEngine.getGroundHeight(gzAnim.pos[0], gzAnim.pos[2]) : 0.0;
      gzInput.waterDepth = EnvEngine.getWaterDepth ? EnvEngine.getWaterDepth(gzAnim.pos[0], gzAnim.pos[2]) : 0.0;
      kgInput.groundY = EnvEngine.getGroundHeight ? EnvEngine.getGroundHeight(kgAnim.pos[0], kgAnim.pos[2]) : 0.0;
      kgInput.waterDepth = EnvEngine.getWaterDepth ? EnvEngine.getWaterDepth(kgAnim.pos[0], kgAnim.pos[2]) : 0.0;

      gzAnim.update(dt, gzInput, env.buildings);
      kgAnim.update(dt, kgInput, env.buildings);

      // Check Kaiju Foot/Body Contact with Interactive Traps (Oil Towers, Tanker Trucks & Cryo Towers)!
      if (env.traps) {
        for (const tr of env.traps) {
          if (tr.triggered) continue;
          const dGz = Math.hypot(gzAnim.pos[0] - tr.x, gzAnim.pos[2] - tr.z);
          if (dGz < tr.radius + 1.15 && gzAnim.pos[1] < tr.h + 0.35) {
            detonateTrap(tr);
            continue;
          }
          const dKg = Math.hypot(kgAnim.pos[0] - tr.x, kgAnim.pos[2] - tr.z);
          if (dKg < tr.radius + 1.25 && kgAnim.pos[1] < tr.h + 0.35) {
            detonateTrap(tr);
          }
        }
      }

      // Process Pending Chain Explosions & Active Liquid Nitrogen Cryo Clouds!
      for (let i = pendingChainTraps.length - 1; i >= 0; i--) {
        pendingChainTraps[i].delay -= dt;
        if (pendingChainTraps[i].delay <= 0) {
          const tRef = pendingChainTraps[i].trap;
          pendingChainTraps.splice(i, 1);
          detonateTrap(tRef);
        }
      }
      for (let i = activeCryoClouds.length - 1; i >= 0; i--) {
        const cc = activeCryoClouds[i];
        cc.timer -= dt;
        if (cc.timer <= 0) { activeCryoClouds.splice(i, 1); continue; }
        if (Math.random() < dt * 14.0) {
          spawnPuff([cc.x, 0.18, cc.z], 1, {
            speed: 2.2, upSpeed: 0.85, spread: cc.radius * 1.1, gravity: 0.15,
            size0: 0.65, size1: 2.4, color: [0.76, 0.94, 1.0, 0.42], life: 0.95
          });
        }
        for (const k of ['godzilla', 'ghidorah']) {
          const a = state.fighters[k].anim;
          if (!a.freeze.active && a.freeze.immuneTimer <= 0 && a.pos[1] < 2.2 && Math.hypot(a.pos[0] - cc.x, a.pos[2] - cc.z) <= cc.radius) {
            if (a.triggerFreeze(cc.freezeSec)) audio.playCryoBurst();
          }
        }
      }

      // Mutual Kaiju Body-to-Body Pushback (respects Godzilla Bite Super-Armor!)
      if (Math.abs(gzAnim.pos[1] - kgAnim.pos[1]) < 2.25) {
        const dx = kgAnim.pos[0] - gzAnim.pos[0];
        const dz = kgAnim.pos[2] - gzAnim.pos[2];
        const dist = Math.hypot(dx, dz) || 0.001;
        const minSep = 2.75;
        if (dist < minSep) {
          const overlap = minSep - dist;
          const nx = dx / dist, nz = dz / dist;
          const gzArmor = typeof gzAnim.hasSuperArmor === 'function' && gzAnim.hasSuperArmor();
          const gzShare = gzArmor ? 0.0 : 0.5;
          const kgShare = gzArmor ? 1.0 : 0.5;
          gzAnim.pos[0] -= nx * overlap * gzShare; gzAnim.pos[2] -= nz * overlap * gzShare;
          kgAnim.pos[0] += nx * overlap * kgShare; kgAnim.pos[2] += nz * overlap * kgShare;
        }
      }

      // Decay hit flashes, stagger meters & Training Mode auto HP regeneration (immortal sparring!)
      for (const k of ['godzilla', 'ghidorah']) {
        const f = state.fighters[k];
        f.hitFlash = Math.max(0, f.hitFlash - dt * 4.5);
        f.timeSinceHit = (f.timeSinceHit || 0) + dt;
        if (!f.anim.down.active) f.stagger = Math.max(0, f.stagger - dt * 7.5);
        if (state.gameMode === 'training' && f.timeSinceHit > 3.0 && f.hp < f.maxHp) {
          f.hp = Math.min(f.maxHp, f.hp + 185 * dt);
        }
      }
      state.shake = Math.max(0, state.shake - dt * 2.4);

      // Process Godzilla Stomps, Slams (including Gravity Slam!), Tail Whip & Bite Hits!
      const gzEv = gzAnim.lastCombatEvents;
      for (const st of gzEv.stomps) handleSurfaceImpact(st.pos, st.intensity * 0.75);
      for (const sl of gzEv.slams) {
        handleSurfaceImpact(sl.pos, sl.intensity);
        state.shake = Math.max(state.shake, Math.min(0.55, 0.26 * sl.intensity));
        if (sl.type === 'gravitySlam') {
          spawnShockRing(sl.pos, [0.28, 0.78, 1.35], 6.8, 0.46);
          // Heavy crash after Ghidorah's 1.5s Gravity Field Suspension -> Massive dust plume, camera shake & 75 slam damage!
          audio.playCrashCollapse();
          state.shake = 1.0;
          spawnPuff([sl.pos[0], sl.pos[1] + 0.15, sl.pos[2]], 28, {
            speed: 4.8, upSpeed: 3.4, spread: 1.8, gravity: 1.8,
            size0: 0.95, size1: 3.6, color: [0.36, 0.35, 0.33, 0.68], life: 1.55
          });
          applyDamage('godzilla', 75, 0, [gzAnim.pos[0], gzAnim.pos[1] + 1.2, gzAnim.pos[2]], null, [0.35, 0.82, 1.0], { ignoreDownMult: true });
          for (const b of env.buildings) {
            if (!b.destroyed && Math.hypot(sl.pos[0] - b.x, sl.pos[2] - b.z) < b.halfX + 3.2) damageBuilding(b, 85, true, false);
          }
          if (env.traps) {
            for (const tr of env.traps) {
              if (!tr.triggered && Math.hypot(sl.pos[0] - tr.x, sl.pos[2] - tr.z) < tr.radius + 3.0) detonateTrap(tr);
            }
          }
        } else if (sl.type === 'jumpLand') {
          spawnPuff([sl.pos[0], sl.pos[1] + 0.12, sl.pos[2]], 16, {
            speed: 3.8, upSpeed: 1.8, spread: 1.4, gravity: 1.6,
            size0: 0.65, size1: 2.5, color: [0.34, 0.33, 0.31, 0.54], life: 1.05
          });
          const dFoe = Math.hypot(kgAnim.pos[0] - sl.pos[0], kgAnim.pos[2] - sl.pos[2]);
          if (dFoe < 4.5 && kgAnim.pos[1] - kgAnim.groundY < 1.5) {
            applyDamage('ghidorah', 48, 28, [kgAnim.pos[0], kgAnim.pos[1] + 1.6, kgAnim.pos[2]], v3.norm([kgAnim.pos[0] - sl.pos[0], 0, kgAnim.pos[2] - sl.pos[2]]), [0.85, 0.72, 0.45]);
          }
        }
      }
      if (gzEv.guardChargeHits) {
        for (const gc of gzEv.guardChargeHits) {
          state.shake = Math.max(state.shake, 0.36);
          spawnPuff([gzAnim.pos[0], gzAnim.groundY + 0.18, gzAnim.pos[2]], 14, {
            speed: 3.4, upSpeed: 1.5, spread: 1.4, gravity: 1.5,
            size0: 0.60, size1: 2.25, color: [0.34, 0.33, 0.31, 0.52], life: 0.90
          });
          const dKg = Math.hypot(kgAnim.pos[0] - gc.pos[0], kgAnim.pos[2] - gc.pos[2]);
          if (dKg < gc.radius && (kgAnim.pos[1] - kgAnim.groundY) < 2.6) {
            const kDir = v3.norm([kgAnim.pos[0] - gzAnim.pos[0], 0, kgAnim.pos[2] - gzAnim.pos[2]]);
            const wasInvuln = typeof kgAnim.isInvulnerable === 'function' && kgAnim.isInvulnerable();
            applyDamage('ghidorah', gc.dmg, gc.stagger, [kgAnim.pos[0], kgAnim.pos[1] + 1.65, kgAnim.pos[2]], kDir, [0.95, 0.75, 0.40]);
            state.shake = Math.max(state.shake, 0.58);
            if (!wasInvuln && typeof kgAnim.applyLaunchImpulse === 'function') {
              kgAnim.applyLaunchImpulse(kDir[0] * gc.knockback * 1.9, kDir[2] * gc.knockback * 1.9, 0.65);
            }
          }
          for (const b of env.buildings) {
            if (!b.destroyed && Math.hypot(gc.pos[0] - b.x, gc.pos[2] - b.z) < b.halfX + 2.2) damageBuilding(b, 65, false, false);
          }
          if (env.traps) {
            for (const tr of env.traps) {
              if (!tr.triggered && Math.hypot(gc.pos[0] - tr.x, gc.pos[2] - tr.z) < tr.radius + 2.0) detonateTrap(tr);
            }
          }
        }
      }
      if (gzEv.tailWhipHits) {
        for (const tw of gzEv.tailWhipHits) {
          state.shake = Math.max(state.shake, 0.48);
          spawnPuff([tw.pos[0], gzAnim.groundY + 0.25, tw.pos[2]], 22, {
            speed: 5.2, upSpeed: 1.8, spread: 2.8, gravity: 1.5,
            size0: 0.75, size1: 2.85, color: [0.34, 0.33, 0.31, 0.55], life: 1.05
          });
          const dKg = Math.hypot(kgAnim.pos[0] - tw.pos[0], kgAnim.pos[2] - tw.pos[2]);
          if (dKg < tw.radius && (kgAnim.pos[1] - kgAnim.groundY) < 3.0) {
            const kDir = v3.norm([kgAnim.pos[0] - tw.pos[0], 0, kgAnim.pos[2] - tw.pos[2]]);
            const wasInvuln = typeof kgAnim.isInvulnerable === 'function' && kgAnim.isInvulnerable();
            applyDamage('ghidorah', tw.dmg, tw.stagger, [kgAnim.pos[0], kgAnim.pos[1] + 1.7, kgAnim.pos[2]], kDir, [0.95, 0.78, 0.42]);
            state.shake = Math.max(state.shake, 0.72);
            if (!wasInvuln && typeof kgAnim.applyLaunchImpulse === 'function') {
              kgAnim.applyLaunchImpulse(kDir[0] * tw.knockback * 2.1, kDir[2] * tw.knockback * 2.1, tw.liftY);
            }
          }
          for (const b of env.buildings) {
            if (!b.destroyed && Math.hypot(tw.pos[0] - b.x, tw.pos[2] - b.z) < b.halfX + tw.radius * 0.75) damageBuilding(b, 70, false, false);
          }
          if (env.traps) {
            for (const tr of env.traps) {
              if (!tr.triggered && Math.hypot(tw.pos[0] - tr.x, tw.pos[2] - tr.z) < tr.radius + tw.radius * 0.8) detonateTrap(tr);
            }
          }
        }
      }
      for (const bh of gzEv.biteHits) {
        audio.playBiteSnap(!bh.isRip);
        const kgCenter = [kgAnim.pos[0], kgAnim.pos[1] + 1.85, kgAnim.pos[2]];
        if (v3.dist(bh.pos, kgCenter) < 3.45) {
          applyDamage('ghidorah', bh.isRip ? 68 : 56, bh.isRip ? 34 : 24, bh.pos, bh.dir, [0.35, 0.88, 1.0]);
        } else {
          spawnShockRing(bh.pos, [0.65, 0.82, 1.0], 1.6, 0.22);
        }
        for (const b of env.buildings) {
          if (!b.destroyed && Math.hypot(bh.pos[0] - b.x, bh.pos[2] - b.z) < b.halfX + 1.8) {
            damageBuilding(b, 55, false, false);
          }
        }
        if (env.traps) {
          for (const tr of env.traps) {
            if (!tr.triggered && Math.hypot(bh.pos[0] - tr.x, bh.pos[2] - tr.z) < tr.radius + 1.8) detonateTrap(tr);
          }
        }
      }

      // Process Ghidorah Stomps, Wing Gusts, Slams, Gravity Wave Field & Triple-Viper Bite Snaps!
      const kgEv = kgAnim.lastCombatEvents;
      for (const st of kgEv.stomps) handleSurfaceImpact(st.pos, st.intensity * 0.75);
      for (const wg of kgEv.wingGusts) {
        state.shake = Math.max(state.shake, 0.24);
        const gSurfY = Math.max(waterSurfaceY + 0.08, kgAnim.groundY + 0.12);
        spawnPuff([wg.pos[0], gSurfY, wg.pos[2]], 14, {
          speed: 4.8, upSpeed: 1.2, spread: 2.2, gravity: 1.2,
          size0: 0.75, size1: 2.75, color: [0.36, 0.35, 0.33, 0.44], life: 0.92
        });
        if (wg.pos[1] - kgAnim.groundY < 2.2) handleSurfaceImpact([wg.pos[0], kgAnim.groundY + 0.02, wg.pos[2]], 0.72);
      }
      for (const sl of kgEv.slams) {
        handleSurfaceImpact(sl.pos, sl.intensity);
        state.shake = Math.max(state.shake, Math.min(0.55, 0.26 * sl.intensity));
        spawnPuff([sl.pos[0], sl.pos[1] + 0.12, sl.pos[2]], 14, {
          speed: 3.6, upSpeed: 1.6, spread: 1.5, gravity: 1.5,
          size0: 0.60, size1: 2.3, color: [0.34, 0.33, 0.31, 0.48], life: 0.95
        });
        if (sl.type === 'jumpLand') {
          const dFoe = Math.hypot(gzAnim.pos[0] - sl.pos[0], gzAnim.pos[2] - sl.pos[2]);
          if (dFoe < 4.5 && gzAnim.pos[1] - gzAnim.groundY < 1.5) {
            applyDamage('godzilla', 46, 26, [gzAnim.pos[0], gzAnim.pos[1] + 1.6, gzAnim.pos[2]], v3.norm([gzAnim.pos[0] - sl.pos[0], 0, gzAnim.pos[2] - sl.pos[2]]), [1.0, 0.78, 0.22]);
          }
        }
      }
      for (const bs of kgEv.biteSnaps) {
        audio.playBiteSnap(bs.isFinisher);
        const gzCenter = [gzAnim.pos[0], gzAnim.pos[1] + 1.85, gzAnim.pos[2]];
        if (v3.dist(bs.pos, gzCenter) < 3.55) {
          applyDamage('godzilla', bs.isFinisher ? 64 : 38, bs.isFinisher ? 36 : 16, bs.pos, bs.dir, [1.0, 0.78, 0.18]);
        } else {
          spawnShockRing(bs.pos, [1.0, 0.80, 0.25], bs.isFinisher ? 2.1 : 1.4, 0.24);
        }
        for (const b of env.buildings) {
          if (!b.destroyed && Math.hypot(bs.pos[0] - b.x, bs.pos[2] - b.z) < b.halfX + 1.8) {
            damageBuilding(b, 42, false, true);
          }
        }
        if (env.traps) {
          for (const tr of env.traps) {
            if (!tr.triggered && Math.hypot(bs.pos[0] - tr.x, bs.pos[2] - tr.z) < tr.radius + 1.8) detonateTrap(tr);
          }
        }
      }

      // Ghidorah Q Single-Head Blue Gravity Beam -> Enveloping Blue Lightning-Mist Vortex & Godzilla Levitation!
      if (kgAnim.gravWave && kgAnim.gravWave.active) {
        const gw = kgAnim.gravWave;
        const ro = kgAnim.muzzles[0].pos;
        let rd = kgAnim.muzzles[0].dir;
        const gzBodyCenter = [gzAnim.pos[0], gzAnim.pos[1] + 1.80, gzAnim.pos[2]];

        if (gw.phase === 'charging' && Math.random() < dt * 22.0) {
          const cue = v3.add(ro, v3.scale(rd, 1.6));
          spawnPuff(cue, 2, {
            kind: 'spark', speed: 1.2, upSpeed: 0.4, spread: 0.45, gravity: 0,
            size0: 0.22, size1: 0.05, color: [0.25, 0.86, 1.0, 1.0], life: 0.24
          });
        }

        if (gw.phase === 'firingBeam') {
          if (state.playerRole === 'ghidorah' && state.cameraMode === 'follow') {
            const toAim = v3.norm(v3.sub(state.aim.worldPt, ro));
            rd = v3.norm(v3.lerp(rd, toAim, v3.dot(rd, toAim) > 0.35 ? 0.95 : 0.72));
          } else {
            const toGz = v3.norm(v3.sub(gzBodyCenter, ro));
            if (v3.dot([rd[0], 0, rd[2]], [toGz[0], 0, toGz[2]]) > 0.55) {
              rd = v3.norm(v3.lerp(rd, toGz, 0.88));
            }
          }
          let bestT = 22.0;
          let hitSurfaceKind = null;
          let hitSurfaceNormal = [0, 1, 0];
          let hitGravBuilding = null;
          const surfHit = raySurfaceHit(ro, rd, bestT);
          if (surfHit) {
            bestT = surfHit.t;
            hitSurfaceKind = surfHit.kind;
            hitSurfaceNormal = surfHit.normal;
          }
          for (const b of env.buildings) {
            if (b.destroyed) continue;
            const tb = rayBoxHitWithNormal(ro, rd, [b.x - b.halfX, 0, b.z - b.halfZ], [b.x + b.halfX, b.h, b.z + b.halfZ], bestT);
            if (tb !== null && tb.t < bestT) {
              bestT = tb.t;
              hitSurfaceKind = 'building';
              hitSurfaceNormal = tb.normal;
              hitGravBuilding = b;
            }
          }
          const tGz = raySphereHit(ro, rd, gzBodyCenter, 2.10, bestT);
          let directHitGz = false;
          if (tGz !== null) {
            bestT = tGz;
            directHitGz = true;
            hitSurfaceKind = null;
            hitGravBuilding = null;
          }
          kgBlueGravHit = v3.add(ro, v3.scale(rd, bestT));
          if (hitGravBuilding) {
            damageBuilding(hitGravBuilding, 42 * dt * (gw.beamPower || 1.0), true, false);
          }
          if (hitSurfaceKind) {
            recordBeamSurfaceImpact(kgBlueGravHit, hitSurfaceKind, hitSurfaceNormal, hitGravBuilding, dt, gw.beamPower || 1.0);
          }
          const impactGroundY = EnvEngine.getGroundHeight ? EnvEngine.getGroundHeight(kgBlueGravHit[0], kgBlueGravHit[2]) : 0.0;
          gw.fieldCenter = [kgBlueGravHit[0], impactGroundY, kgBlueGravHit[2]];

          // Trigger the Enveloping Blue Lightning-Mist Vortex immediately upon hitting Godzilla (or after 0.18s splash)!
          const splashDistGz = Math.hypot(gzAnim.pos[0] - kgBlueGravHit[0], gzAnim.pos[2] - kgBlueGravHit[2]);
          if (!gw.grabEmitted && (directHitGz || (gw.timer >= 0.18 && splashDistGz <= gw.fieldRadius * 0.92))) {
            const vortexCenter = splashDistGz <= gw.fieldRadius
              ? [gzAnim.pos[0], gzAnim.groundY, gzAnim.pos[2]]
              : [kgBlueGravHit[0], impactGroundY, kgBlueGravHit[2]];
            let caught = false;
            if ((directHitGz || splashDistGz <= gw.fieldRadius) && (gzAnim.pos[1] - gzAnim.groundY) < 2.8) {
              if (typeof gzAnim.isGuarding === 'function' && gzAnim.isGuarding()) {
                if (gzAnim.isPerfectGuardWindow()) gzAnim.onPerfectGuard();
                audio.playGuardClang(true);
                spawnShockRing([gzAnim.pos[0], gzAnim.pos[1] + 1.8, gzAnim.pos[2]], [0.45, 0.96, 1.0], 4.4, 0.38);
              } else {
                caught = gzAnim.triggerGravitySuspension(gw.holdDur);
                applyDamage('godzilla', 24, 18, gzBodyCenter, [rd[0], 0, rd[2]], [0.28, 0.88, 1.0]);
              }
            }
            spawnGravityFieldRocks(vortexCenter, gw.fieldRadius);
            spawnShockRing([vortexCenter[0], vortexCenter[1] + 0.18, vortexCenter[2]], [0.22, 0.84, 1.6], gw.fieldRadius * 1.18, 0.45);
            // Instant burst of enveloping Blue Mist ring on hit!
            for (let m = 0; m < 14; m++) {
              const ma = (m / 14) * Math.PI * 2;
              const mr = gw.fieldRadius * (0.52 + 0.35 * Math.random());
              spawnPuff([vortexCenter[0] + Math.cos(ma) * mr, vortexCenter[1] + 0.6 + Math.random() * 2.0, vortexCenter[2] + Math.sin(ma) * mr], 1, {
                speed: 0.9, upSpeed: 1.3, spread: 0.4, gravity: -0.30,
                size0: 1.05, size1: 2.6, color: [0.12, 0.46, 0.88, 0.25], life: 0.90
              });
            }
            kgAnim.lockGravityBeamImpact(vortexCenter, caught);
          }
        } else if (gw.phase === 'channeling') {
          const fc = gzAnim.gravLift.active
            ? [gzAnim.pos[0], gzAnim.groundY, gzAnim.pos[2]]
            : gw.fieldCenter;
          gw.fieldCenter[0] = fc[0];
          gw.fieldCenter[2] = fc[2];
          kgBlueGravHit = gzAnim.gravLift.active
            ? [gzAnim.pos[0], gzAnim.pos[1] + 1.55, gzAnim.pos[2]]
            : [fc[0], (EnvEngine.getGroundHeight ? EnvEngine.getGroundHeight(fc[0], fc[2]) : 0.0) + 1.5, fc[2]];
        }

        // Continuous Ring of Swirling Electric-Blue Mist & Rising Lightning Sparks shrouding the target area!
        if (gw.vortexPower > 0.2) {
          const fc = gzAnim.gravLift.active ? [gzAnim.pos[0], gzAnim.groundY, gzAnim.pos[2]] : gw.fieldCenter;
          const fr = gw.fieldRadius;
          const gy = EnvEngine.getGroundHeight ? EnvEngine.getGroundHeight(fc[0], fc[2]) : 0.0;
          if (Math.random() < dt * 22.0) {
            const ang = Math.random() * Math.PI * 2;
            const ringR = fr * (0.45 + 0.45 * Math.random());
            const tangX = -Math.sin(ang) * 2.2, tangZ = Math.cos(ang) * 2.2;
            particles.push({
              kind: 'puff',
              pos: [fc[0] + Math.cos(ang) * ringR, gy + 0.45 + Math.random() * 2.5, fc[2] + Math.sin(ang) * ringR],
              vel: [tangX, 1.25 + Math.random() * 1.1, tangZ],
              gravity: -0.22,
              size0: 0.95,
              size1: 2.45,
              color: Math.random() < 0.5 ? [0.10, 0.42, 0.85, 0.24] : [0.22, 0.65, 0.96, 0.19],
              age: 0,
              life: 0.70 + Math.random() * 0.30
            });
          }
          if (Math.random() < dt * 12.0) {
            spawnShockRing([fc[0], gy + 0.12 + (gzAnim.gravLift.active ? 1.8 * Math.random() : 0), fc[2]], [0.20, 0.76, 1.55], fr * 0.96, 0.34);
            spawnPuff([fc[0], gy + 0.45, fc[2]], 2, {
              kind: 'spark', speed: 2.4, upSpeed: 4.8, spread: fr * 1.15, gravity: -2.6,
              size0: 0.26, size1: 0.06, color: [0.35, 0.88, 1.0, 1.0], life: 0.58
            });
          }
        }
      }
      if (kgEv.gravityGrab) {
        const gc = kgEv.gravityGrab.center;
        const gr = kgEv.gravityGrab.radius;
        spawnGravityFieldRocks(gc, gr);
        spawnShockRing([gc[0], gc[1] + 0.15, gc[2]], [0.25, 0.82, 1.5], gr * 1.20, 0.45);
        const dGz = Math.hypot(gzAnim.pos[0] - gc[0], gzAnim.pos[2] - gc[2]);
        let caught = false;
        if (dGz <= gr && (gzAnim.pos[1] - gzAnim.groundY) < 2.6) {
          if (typeof gzAnim.isGuarding === 'function' && gzAnim.isGuarding()) {
            if (gzAnim.isPerfectGuardWindow()) gzAnim.onPerfectGuard();
            audio.playGuardClang(true);
            spawnShockRing([gzAnim.pos[0], gzAnim.pos[1] + 1.8, gzAnim.pos[2]], [0.45, 0.96, 1.0], 4.2, 0.38);
          } else {
            caught = gzAnim.triggerGravitySuspension(kgAnim.gravWave.holdDur);
          }
        }
        kgAnim.notifyGravityWaveCaught(caught);
      }
      if (kgEv.gravitySlamCmd && typeof gzAnim.forceGravitySlam === 'function') {
        gzAnim.forceGravitySlam();
      }
      for (let r = levitatingRocks.length - 1; r >= 0; r--) {
        const rk = levitatingRocks[r];
        rk.age += dt;
        if (!kgAnim.gravWave.active || kgAnim.gravWave.phase === 'slamming') {
          if (!rk.falling) {
            rk.falling = true;
            rk.velY = -8.5 - Math.random() * 6.0;
          }
        }
        if (!rk.falling) {
          rk.angle0 += rk.orbitSpd * dt;
          const fc = gzAnim.gravLift.active ? [gzAnim.pos[0], 0, gzAnim.pos[2]] : kgAnim.gravWave.fieldCenter;
          rk.pos[0] = lerp(rk.pos[0], fc[0] + Math.cos(rk.angle0) * rk.radius, 1 - Math.exp(-4.0 * dt));
          rk.pos[2] = lerp(rk.pos[2], fc[2] + Math.sin(rk.angle0) * rk.radius, 1 - Math.exp(-4.0 * dt));
          const gy = EnvEngine.getGroundHeight ? EnvEngine.getGroundHeight(rk.pos[0], rk.pos[2]) : 0.0;
          rk.pos[1] = lerp(rk.pos[1], gy + rk.targetH, 1 - Math.exp(-3.4 * dt));
        } else {
          rk.velY -= 25.0 * dt;
          rk.pos[1] += rk.velY * dt;
          const gy = EnvEngine.getGroundHeight ? EnvEngine.getGroundHeight(rk.pos[0], rk.pos[2]) : 0.0;
          if (rk.pos[1] <= gy + 0.12) {
            spawnPuff([rk.pos[0], gy + 0.08, rk.pos[2]], 2, {
              speed: 1.5, upSpeed: 1.2, spread: 0.3, gravity: 2.0,
              size0: 0.25, size1: 0.95, color: [0.42, 0.40, 0.38, 0.42], life: 0.65
            });
            levitatingRocks.splice(r, 1);
            continue;
          }
        }
        rk.rot[0] += rk.rotSpd[0] * dt;
        rk.rot[1] += rk.rotSpd[1] * dt;
        rk.rot[2] += rk.rotSpd[2] * dt;
      }

      // Subtle Muzzle Convergence Sparks during Charging (natural crosshair-free aim cue!)
      if (gzAnim.breath.state === 'charging' && Math.random() < dt * 18.0) {
        const aimCue = v3.add(gzAnim.breath.muzzleWorldPos, v3.scale(gzAnim.breath.beamDirWorld, 2.2));
        spawnPuff(aimCue, 1, {
          kind: 'spark', speed: 0.6, upSpeed: 0.2, spread: 0.4, gravity: 0,
          size0: 0.18, size1: 0.04, color: [0.35, 0.88, 1.0, 0.85], life: 0.22
        });
      }
      if (kgAnim.beam.state === 'charging' && Math.random() < dt * 18.0) {
        const aimCue = v3.add(kgAnim.muzzles[0].pos, v3.scale(kgAnim.muzzles[0].dir, 2.4));
        spawnPuff(aimCue, 1, {
          kind: 'spark', speed: 0.6, upSpeed: 0.2, spread: 0.5, gravity: 0,
          size0: 0.18, size1: 0.04, color: [1.0, 0.86, 0.25, 0.85], life: 0.22
        });
      }

      // Process Godzilla Continuous Atomic Breath Raycast (Guided by Damped Crosshair when Player!)
      if (gzAnim.breath.beamPower > 0.05) {
        const ro = gzAnim.breath.muzzleWorldPos;
        let rd = gzAnim.breath.beamDirWorld;
        if (state.playerRole === 'godzilla' && state.cameraMode === 'follow') {
          const toAim = v3.norm(v3.sub(state.aim.worldPt, ro));
          if (v3.dot(rd, toAim) > 0.35) {
            rd = v3.norm(v3.lerp(rd, toAim, 0.96));
          } else {
            rd = v3.norm(v3.lerp(rd, toAim, 0.72));
          }
        } else {
          const toKgDir = v3.norm(v3.sub([kgAnim.pos[0], kgAnim.pos[1] + 1.9, kgAnim.pos[2]], ro));
          if (v3.dot([rd[0], 0, rd[2]], [toKgDir[0], 0, toKgDir[2]]) > 0.82) {
            rd = v3.norm([rd[0], lerp(rd[1], toKgDir[1], 0.75), rd[2]]);
          }
        }

        let bestT = 24.0;
        let hitSurfaceKind = null;
        let hitSurfaceNormal = [0, 1, 0];
        const surfGz = raySurfaceHit(ro, rd, bestT);
        if (surfGz) {
          bestT = surfGz.t;
          hitSurfaceKind = surfGz.kind;
          hitSurfaceNormal = surfGz.normal;
        }
        let hitBuilding = null;
        let hitTrap = null;
        for (const b of env.buildings) {
          if (b.destroyed) continue;
          const tb = rayBoxHitWithNormal(ro, rd, [b.x - b.halfX, 0, b.z - b.halfZ], [b.x + b.halfX, b.h, b.z + b.halfZ], bestT);
          if (tb !== null && tb.t < bestT) {
            bestT = tb.t;
            hitBuilding = b;
            hitTrap = null;
            hitSurfaceKind = 'building';
            hitSurfaceNormal = tb.normal;
          }
        }
        if (env.traps) {
          for (const tr of env.traps) {
            if (tr.triggered) continue;
            const tt = rayBoxHit(ro, rd, [tr.x - tr.radius, 0, tr.z - tr.radius], [tr.x + tr.radius, tr.h, tr.z + tr.radius], bestT);
            if (tt !== null && tt < bestT) { bestT = tt; hitTrap = tr; hitBuilding = null; hitSurfaceKind = null; }
          }
        }
        const kgTarget = [kgAnim.pos[0], kgAnim.pos[1] + 1.9, kgAnim.pos[2]];
        const tKg = raySphereHit(ro, rd, kgTarget, 1.85, bestT);
        if (tKg !== null) {
          bestT = tKg;
          hitBuilding = null; hitTrap = null; hitSurfaceKind = null;
          const hitPt = v3.add(ro, v3.scale(rd, bestT));
          applyDamage('ghidorah', 128 * dt * gzAnim.breath.beamPower, 46 * dt, Math.random() < 0.35 ? hitPt : null, [rd[0], 0, rd[2]], [0.25, 0.86, 1.0]);
        } else if (hitTrap) {
          detonateTrap(hitTrap);
        } else if (hitBuilding) {
          damageBuilding(hitBuilding, 95 * dt * gzAnim.breath.beamPower, true, false);
        }
        gzBeamHit = v3.add(ro, v3.scale(rd, bestT));
        if (hitSurfaceKind) {
          recordBeamSurfaceImpact(gzBeamHit, hitSurfaceKind, hitSurfaceNormal, hitBuilding, dt, gzAnim.breath.beamPower);
        }
        if (Math.random() < 0.65) {
          spawnPuff(gzBeamHit, 1, { kind: 'spark', speed: 3.8, upSpeed: 2.5, gravity: 4.5, size0: 0.24, size1: 0.05, color: [0.3, 0.88, 1.0, 1.0], life: 0.35 });
        }
      }

      // Godzilla Post-Breath Chest Charcoal Ember Rising Sparks!
      if (gzAnim.breath.chestEmber > 0.15 && Math.random() < gzAnim.breath.chestEmber * 0.55) {
        spawnPuff(gzAnim.breath.chestWorldPos, 1, {
          kind: 'spark', speed: 0.8, upSpeed: 1.9, spread: 0.35, gravity: -0.6,
          size0: 0.14, size1: 0.03, color: [1.4, 0.38, 0.05, 1.0], life: 0.65
        });
      }

      // Process Ghidorah Triple Golden Gravity Beams Raycast (Guided by Damped Crosshair when Player!)
      if (kgAnim.beam.beamPower > 0.05) {
        const gzTarget = [gzAnim.pos[0], gzAnim.pos[1] + 1.85, gzAnim.pos[2]];
        for (let m = 0; m < 3; m++) {
          const ro = kgAnim.muzzles[m].pos;
          let rd = kgAnim.muzzles[m].dir;
          if (state.playerRole === 'ghidorah' && state.cameraMode === 'follow') {
            const spreadOff = m === 0 ? [0, 0.08, 0] : m === 1 ? [0.28, -0.04, 0] : [-0.28, -0.04, 0];
            const toAim = v3.norm(v3.sub(v3.add(state.aim.worldPt, spreadOff), ro));
            if (v3.dot(rd, toAim) > 0.35) {
              rd = v3.norm(v3.lerp(rd, toAim, 0.95));
            } else {
              rd = v3.norm(v3.lerp(rd, toAim, 0.70));
            }
          } else {
            const toGzDir = v3.norm(v3.sub(gzTarget, ro));
            if (v3.dot([rd[0], 0, rd[2]], [toGzDir[0], 0, toGzDir[2]]) > 0.78) {
              rd = v3.norm(v3.lerp(rd, toGzDir, 0.72));
            }
          }
          let bestT = 24.0;
          let hitSurfaceKind = null;
          let hitSurfaceNormal = [0, 1, 0];
          const surfKg = raySurfaceHit(ro, rd, bestT);
          if (surfKg) {
            bestT = surfKg.t;
            hitSurfaceKind = surfKg.kind;
            hitSurfaceNormal = surfKg.normal;
          }
          let hitB = null;
          let hitTr = null;
          for (const b of env.buildings) {
            if (b.destroyed) continue;
            const tb = rayBoxHitWithNormal(ro, rd, [b.x - b.halfX, 0, b.z - b.halfZ], [b.x + b.halfX, b.h, b.z + b.halfZ], bestT);
            if (tb !== null && tb.t < bestT) {
              bestT = tb.t;
              hitB = b;
              hitTr = null;
              hitSurfaceKind = 'building';
              hitSurfaceNormal = tb.normal;
            }
          }
          if (env.traps) {
            for (const tr of env.traps) {
              if (tr.triggered) continue;
              const tt = rayBoxHit(ro, rd, [tr.x - tr.radius, 0, tr.z - tr.radius], [tr.x + tr.radius, tr.h, tr.z + tr.radius], bestT);
              if (tt !== null && tt < bestT) { bestT = tt; hitTr = tr; hitB = null; hitSurfaceKind = null; }
            }
          }
          const tGz = raySphereHit(ro, rd, gzTarget, 1.75, bestT);
          if (tGz !== null) {
            bestT = tGz;
            hitB = null; hitTr = null; hitSurfaceKind = null;
            const hitPt = v3.add(ro, v3.scale(rd, bestT));
            applyDamage('godzilla', 44 * dt * kgAnim.beam.beamPower, 16 * dt, Math.random() < 0.22 ? hitPt : null, [rd[0], 0, rd[2]], [1.0, 0.82, 0.20]);
          } else if (hitTr) {
            detonateTrap(hitTr);
          } else if (hitB) {
            damageBuilding(hitB, 38 * dt * kgAnim.beam.beamPower, false, true);
          }
          kgBeamHits[m] = v3.add(ro, v3.scale(rd, bestT));
          if (hitSurfaceKind) {
            recordBeamSurfaceImpact(kgBeamHits[m], hitSurfaceKind, hitSurfaceNormal, hitB, dt, kgAnim.beam.beamPower * 0.78);
          }
          if (Math.random() < 0.35) {
            spawnPuff(kgBeamHits[m], 1, { kind: 'spark', speed: 3.6, upSpeed: 2.4, gravity: 4.5, size0: 0.22, size1: 0.05, color: [1.0, 0.84, 0.22, 1.0], life: 0.32 });
          }
        }
      }

      // Ambient 1949 Ginza War-Smoke Columns + Low-Drifting Storm Dust/Mist Banks (matches Reference Image 2!)
      smokeTimer -= dt;
      if (smokeTimer <= 0) {
        smokeTimer = 0.10;
        const cr = env.craters[Math.floor(Math.random() * env.craters.length)];
        spawnPuff([cr.x, 0.12, cr.z], 1, {
          speed: 0.55, upSpeed: 1.55, spread: cr.r * 0.75, gravity: -0.28,
          size0: 1.10, size1: 4.2, color: [0.11, 0.115, 0.12, 0.36], life: 2.9
        });
      }
      ashMoteTimer -= dt;
      if (ashMoteTimer <= 0) {
        ashMoteTimer = 0.065;
        const pRef = state.playerRole === 'godzilla' ? gzAnim.pos : kgAnim.pos;
        if (Math.random() < 0.45) {
          // Wide, low-drifting pale silver-grey Ginza smoke/dust banks rolling across streets!
          particles.push({
            kind: 'puff',
            pos: [pRef[0] + (Math.random() - 0.5) * 28.0, 0.45 + Math.random() * 2.2, pRef[2] + (Math.random() - 0.5) * 28.0],
            vel: [0.85 + Math.random() * 0.65, 0.04 + Math.random() * 0.12, -0.45 + Math.random() * 0.50],
            gravity: 0.0,
            size0: 1.85,
            size1: 4.40,
            color: [0.46, 0.48, 0.49, 0.16],
            age: 0,
            life: 2.6 + Math.random() * 1.4
          });
        } else {
          // Drifting airborne soot & ash motes
          particles.push({
            kind: 'puff',
            pos: [pRef[0] + (Math.random() - 0.5) * 24.0, 0.6 + Math.random() * 5.2, pRef[2] + (Math.random() - 0.5) * 24.0],
            vel: [0.75 + Math.random() * 0.65, -0.06 + Math.random() * 0.22, -0.35 + Math.random() * 0.45],
            gravity: 0.0,
            size0: 0.18,
            size1: 0.48,
            color: [0.34, 0.35, 0.36, 0.24],
            age: 0,
            life: 2.6 + Math.random() * 1.4
          });
        }
      }

      updateDestructibleBuildings(dt);

      // Update 5-second Molten Red Scorch Marks + Lingering Smoldering Smoke/Dust!
      for (let i = scorchMarks.length - 1; i >= 0; i--) {
        const m = scorchMarks[i];
        m.age += dt;
        if (m.age >= m.life) {
          scorchMarks.splice(i, 1);
          continue;
        }
        if (m.buildingId >= 0) {
          const b = env.buildings[m.buildingId];
          if (b && b.destroyed) {
            if (b.collapseScale <= 0.26) {
              m.normal = [0, 1, 0];
              m.bx = [1, 0, 0];
              m.by = [0, 0, 1];
              m.pos[1] = 0.20;
              m.buildingId = -1;
            } else {
              m.pos[1] = Math.min(m.pos[1], b.h * 0.86 + 0.05);
            }
          }
        }
        const rem = 1.0 - m.age / m.life;
        if (m.age < 4.5 && Math.random() < dt * 2.2 * rem) {
          spawnPuff([m.pos[0] + m.normal[0] * 0.14, m.pos[1] + 0.24, m.pos[2] + m.normal[2] * 0.14], 1, {
            speed: 0.55, upSpeed: 1.85, spread: m.radius * 0.55, gravity: -0.32,
            size0: 0.38, size1: 1.85, color: [0.24, 0.22, 0.21, 0.24 * rem], life: Math.max(0.55, Math.min(1.8, m.life - m.age))
          });
        }
      }

      // Update 5-second Boiling Tokyo Bay Water-Vapor Steam Zones!
      for (let i = steamZones.length - 1; i >= 0; i--) {
        const sz = steamZones[i];
        sz.age += dt;
        if (sz.age >= sz.life) {
          steamZones.splice(i, 1);
          continue;
        }
        const rem = 1.0 - sz.age / sz.life;
        if (sz.age < 4.55 && Math.random() < dt * 20.0 * Math.pow(rem, 1.10)) {
          const remSec = Math.max(0.45, sz.life - sz.age);
          spawnPuff([sz.pos[0], waterSurfaceY + 0.15, sz.pos[2]], 3, {
            speed: 2.0, upSpeed: 3.25, spread: 1.95, gravity: -0.42,
            size0: 1.25, size1: 5.2, color: [0.95, 0.97, 0.99, 0.54 * Math.min(1.0, rem * 1.4)], life: remSec
          });
        }
      }

      // Update Particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.age += dt;
        if (p.age >= p.life) {
          particles.splice(i, 1);
          continue;
        }
        p.pos[0] += p.vel[0] * dt;
        p.pos[1] += p.vel[1] * dt;
        p.pos[2] += p.vel[2] * dt;
        p.vel[1] -= p.gravity * dt;
        if (p.pos[1] < 0.04 && p.gravity > 0) {
          p.pos[1] = 0.04;
          p.vel[1] *= -0.25;
        }
      }

      // Update Damped Over-The-Shoulder Action Camera Target!
      const pAnim = state.playerRole === 'godzilla' ? gzAnim : kgAnim;
      if (state.cameraMode === 'follow') {
        // Over-the-right-shoulder offset so the player's own kaiju never blocks the center crosshair!
        const shRightX = Math.cos(cam.yaw) * 1.18;
        const shRightZ = -Math.sin(cam.yaw) * 1.18;
        const tx = pAnim.pos[0] + shRightX;
        const ty = pAnim.pos[1] + (state.playerRole === 'ghidorah' ? 2.45 : 2.25);
        const tz = pAnim.pos[2] + shRightZ;
        cam.target[0] = lerp(cam.target[0], tx, 1 - Math.exp(-8.0 * dt));
        cam.target[1] = lerp(cam.target[1], ty, 1 - Math.exp(-7.5 * dt));
        cam.target[2] = lerp(cam.target[2], tz, 1 - Math.exp(-8.0 * dt));
      }
    }

    // ======================== WebGL2 Render Frame ========================
    const sunDir = v3.norm([-0.52, 0.68, 0.52]);

    function renderFrame(nowSec) {
      const dpr = Math.min(window.devicePixelRatio || 1, isTouchDevice ? 1.35 : 2.0);
      const cw = Math.max(1, Math.floor(canvas.clientWidth * dpr));
      const ch = Math.max(1, Math.floor(canvas.clientHeight * dpr));
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }

      gl.viewport(0, 0, cw, ch);
      gl.clearColor(0.32, 0.34, 0.35, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);

      const shakeX = state.shake * (Math.sin(nowSec * 61.0) * 0.16);
      const shakeY = state.shake * (Math.cos(nowSec * 53.0) * 0.14);
      const tgt = [cam.target[0] + shakeX, cam.target[1] + shakeY, cam.target[2]];
      const rawDir = [
        Math.sin(cam.yaw) * Math.cos(cam.pitch),
        Math.sin(cam.pitch),
        Math.cos(cam.yaw) * Math.cos(cam.pitch)
      ];
      let safeDist = cam.dist;
      const isShowcase = (state.gameMode === 'showcase');
      if (!isShowcase) {
        for (let i = 0; i < env.buildings.length; i++) {
          const b = env.buildings[i];
          if (b.destroyed) continue;
          const th = rayBoxHit(tgt, rawDir, [b.x - b.halfX - 0.35, 0, b.z - b.halfZ - 0.35], [b.x + b.halfX + 0.35, b.h + 0.35, b.z + b.halfZ + 0.35], safeDist);
          if (th !== null && th > 2.2) {
            safeDist = Math.min(safeDist, Math.max(4.6, th - 0.3));
          }
        }
      }
      const eye = [
        tgt[0] + rawDir[0] * safeDist,
        Math.max(isShowcase ? 0.32 : 0.65, tgt[1] + rawDir[1] * safeDist),
        tgt[2] + rawDir[2] * safeDist
      ];
      if (!isShowcase) {
        for (let i = 0; i < env.buildings.length; i++) {
          const b = env.buildings[i];
          if (!b.destroyed && Math.abs(eye[0] - b.x) < b.halfX + 0.35 && Math.abs(eye[2] - b.z) < b.halfZ + 0.35 && eye[1] < b.h + 0.45) {
            eye[1] = b.h + 0.55;
          }
        }
      }

      const view = matLookAt(eye, tgt, [0, 1, 0]);
      const proj = matPersp(46 * Math.PI / 180, cw / ch, 0.25, 160.0);
      const vp = matMul(proj, view);
      const invVP = invertMat4(vp);

      // Compute Exact 3D World Point & Enemy Target Lock under the Damped Crosshair!
      {
        const nx = state.aim.ndcX, ny = state.aim.ndcY;
        const fx = invVP[0]*nx + invVP[4]*ny + invVP[8]*1.0 + invVP[12];
        const fy = invVP[1]*nx + invVP[5]*ny + invVP[9]*1.0 + invVP[13];
        const fz = invVP[2]*nx + invVP[6]*ny + invVP[10]*1.0 + invVP[14];
        const fw = invVP[3]*nx + invVP[7]*ny + invVP[11]*1.0 + invVP[15] || 1e-6;
        const farWorld = [fx / fw, fy / fw, fz / fw];
        const aimDir = v3.norm(v3.sub(farWorld, eye));
        const startT = Math.max(2.0, safeDist - 1.2);
        const rayStart = v3.add(eye, v3.scale(aimDir, startT));

        let bestAimT = 26.0;
        if (aimDir[1] < -0.01) {
          const tg = (0.02 - rayStart[1]) / aimDir[1];
          if (tg > 0.2 && tg < bestAimT) bestAimT = tg;
        }
        for (let i = 0; i < env.buildings.length; i++) {
          const b = env.buildings[i];
          if (b.destroyed) continue;
          const tb = rayBoxHit(rayStart, aimDir, [b.x - b.halfX, 0, b.z - b.halfZ], [b.x + b.halfX, b.h, b.z + b.halfZ], bestAimT);
          if (tb !== null && tb < bestAimT) bestAimT = tb;
        }
        const foeAnim = state.playerRole === 'godzilla' ? kgAnim : gzAnim;
        const foeCenter = [foeAnim.pos[0], foeAnim.pos[1] + 1.85, foeAnim.pos[2]];
        const tFoe = raySphereHit(rayStart, aimDir, foeCenter, 2.05, bestAimT);
        if (tFoe !== null) {
          bestAimT = tFoe;
          state.aim.lockedOnEnemy = true;
        } else {
          state.aim.lockedOnEnemy = false;
        }
        state.aim.worldPt = v3.add(rayStart, v3.scale(aimDir, bestAimT));
      }

      // 1) Draw 1949 Smoked Dusk Sky Dome
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.useProgram(progSky);
      gl.uniformMatrix4fv(gl.getUniformLocation(progSky, 'uInvViewProj'), false, invVP);
      gl.uniform3fv(gl.getUniformLocation(progSky, 'uCamPos'), eye);
      gl.uniform1f(gl.getUniformLocation(progSky, 'uTime'), nowSec);
      gl.bindVertexArray(vaoEmpty);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.depthMask(true);
      gl.enable(gl.DEPTH_TEST);

      // 2) Draw 1949 Bombed-Out Ginza Land, Ruins, Wako Clock Tower & Sunk Ships
      gl.disable(gl.CULL_FACE);
      gl.useProgram(progEnv);
      gl.uniformMatrix4fv(gl.getUniformLocation(progEnv, 'uViewProj'), false, vp);
      gl.uniform3fv(gl.getUniformLocation(progEnv, 'uCamPos'), eye);
      gl.uniform3fv(gl.getUniformLocation(progEnv, 'uSunDir'), sunDir);
      gl.uniform1f(gl.getUniformLocation(progEnv, 'uTime'), nowSec);
      gl.uniform1f(gl.getUniformLocation(progEnv, 'uGzBeamPwr'), gzAnim.breath.beamPower);
      gl.uniform3fv(gl.getUniformLocation(progEnv, 'uGzMuzzle'), gzAnim.breath.muzzleWorldPos);
      gl.uniform3fv(gl.getUniformLocation(progEnv, 'uGzHit'), gzBeamHit);
      gl.uniform1f(gl.getUniformLocation(progEnv, 'uKgBeamPwr'), kgAnim.beam.beamPower);
      gl.uniform3fv(gl.getUniformLocation(progEnv, 'uKgHit0'), kgBeamHits[0]);
      gl.uniform3fv(gl.getUniformLocation(progEnv, 'uKgHit1'), kgBeamHits[1]);
      gl.uniform3fv(gl.getUniformLocation(progEnv, 'uKgHit2'), kgBeamHits[2]);
      gl.bindVertexArray(vaoEnv);
      gl.drawElements(gl.TRIANGLES, env.indices.length, envIdxType, 0);

      const showGz = !isShowcase || state.playerRole === 'godzilla';
      const showKg = !isShowcase || state.playerRole === 'ghidorah';

      // 3) Draw Godzilla Skinned Mesh
      if (showGz) {
        gl.useProgram(progGz);
        gl.uniformMatrix4fv(gl.getUniformLocation(progGz, 'uViewProj'), false, vp);
        gl.uniformMatrix4fv(gl.getUniformLocation(progGz, 'uBones[0]'), false, gzAnim.skinMatrices);
        gl.uniform1i(gl.getUniformLocation(progGz, 'uShadowPass'), 0);
        gl.uniform1f(gl.getUniformLocation(progGz, 'uShadowY'), (gzAnim.groundY < -0.10) ? (gzAnim.groundY + 0.035) : 0.028);
        gl.uniform3fv(gl.getUniformLocation(progGz, 'uCamPos'), eye);
        gl.uniform3fv(gl.getUniformLocation(progGz, 'uSunDir'), sunDir);
        gl.uniform1f(gl.getUniformLocation(progGz, 'uTime'), nowSec);
        gl.uniform1f(gl.getUniformLocation(progGz, 'uDorsalProgress'), gzAnim.breath.dorsalProgress);
        gl.uniform1f(gl.getUniformLocation(progGz, 'uDorsalIntensity'), gzAnim.breath.dorsalIntensity);
        gl.uniform1f(gl.getUniformLocation(progGz, 'uMouthGlow'), gzAnim.breath.mouthGlow);
        gl.uniform1f(gl.getUniformLocation(progGz, 'uBeamPower'), gzAnim.breath.beamPower);
        gl.uniform1f(gl.getUniformLocation(progGz, 'uChestEmber'), gzAnim.breath.chestEmber);
        gl.uniform1f(gl.getUniformLocation(progGz, 'uHitFlash'), state.fighters.godzilla.hitFlash);
        gl.uniform1f(gl.getUniformLocation(progGz, 'uFreezeLevel'), gzAnim.freeze ? gzAnim.freeze.level : 0.0);
        gl.uniform1f(gl.getUniformLocation(progGz, 'uGuardGlow'), gzAnim.guard ? gzAnim.guard.blend : 0.0);
        gl.uniform3fv(gl.getUniformLocation(progGz, 'uMuzzlePos'), gzAnim.breath.muzzleWorldPos);
        gl.uniform3fv(gl.getUniformLocation(progGz, 'uChestPos'), gzAnim.breath.chestWorldPos);
        gl.bindVertexArray(gzGL.vao);
        gl.drawElements(gl.TRIANGLES, gzGL.count, gzGL.type, 0);
      }

      // 4) Draw King Ghidorah Skinned Mesh
      if (showKg) {
        gl.useProgram(progKg);
        gl.uniformMatrix4fv(gl.getUniformLocation(progKg, 'uViewProj'), false, vp);
        gl.uniformMatrix4fv(gl.getUniformLocation(progKg, 'uBones[0]'), false, kgAnim.skinMatrices);
        gl.uniform1i(gl.getUniformLocation(progKg, 'uShadowPass'), 0);
        gl.uniform1f(gl.getUniformLocation(progKg, 'uShadowY'), (kgAnim.groundY < -0.10) ? (kgAnim.groundY + 0.035) : 0.028);
        gl.uniform3fv(gl.getUniformLocation(progKg, 'uCamPos'), eye);
        gl.uniform3fv(gl.getUniformLocation(progKg, 'uSunDir'), sunDir);
        gl.uniform1f(gl.getUniformLocation(progKg, 'uTime'), nowSec);
        gl.uniform1f(gl.getUniformLocation(progKg, 'uNeckProgress'), kgAnim.beam.neckProgress);
        gl.uniform1f(gl.getUniformLocation(progKg, 'uNeckIntensity'), kgAnim.beam.neckIntensity);
        gl.uniform1f(gl.getUniformLocation(progKg, 'uMouthGlow'), kgAnim.beam.mouthGlow);
        gl.uniform1f(gl.getUniformLocation(progKg, 'uBeamPower'), kgAnim.beam.beamPower);
        gl.uniform1f(gl.getUniformLocation(progKg, 'uResidualSpark'), kgAnim.beam.residualSpark);
        gl.uniform1f(gl.getUniformLocation(progKg, 'uHitFlash'), state.fighters.ghidorah.hitFlash);
        gl.uniform1f(gl.getUniformLocation(progKg, 'uFreezeLevel'), kgAnim.freeze ? kgAnim.freeze.level : 0.0);
        gl.uniform1f(gl.getUniformLocation(progKg, 'uEvadeGlow'), 0.0);
        gl.uniform1f(gl.getUniformLocation(progKg, 'uBlueGravGlow'), kgAnim.gravWave ? (kgAnim.gravWave.neckBlueGlow || 0.0) : 0.0);
        gl.uniform3fv(gl.getUniformLocation(progKg, 'uMuzzle0'), kgAnim.muzzles[0].pos);
        gl.uniform3fv(gl.getUniformLocation(progKg, 'uMuzzle1'), kgAnim.muzzles[1].pos);
        gl.uniform3fv(gl.getUniformLocation(progKg, 'uMuzzle2'), kgAnim.muzzles[2].pos);
        gl.bindVertexArray(kgGL.vao);
        gl.drawElements(gl.TRIANGLES, kgGL.count, kgGL.type, 0);
      }

      // 4b) Draw 3D Tumbling Concrete/Rubble Blocks Levitated by Ghidorah's Q Blue Gravity Field!
      if (levitatingRocks.length > 0) {
        gl.useProgram(progVfx);
        gl.uniformMatrix4fv(gl.getUniformLocation(progVfx, 'uViewProj'), false, vp);
        gl.uniform1f(gl.getUniformLocation(progVfx, 'uTime'), nowSec);
        gl.uniform1f(gl.getUniformLocation(progVfx, 'uPower'), 1.0);
        gl.bindVertexArray(vaoRock.vao);
        for (const rk of levitatingRocks) {
          const cy = Math.cos(rk.rot[1]), sy = Math.sin(rk.rot[1]);
          const cx = Math.cos(rk.rot[0]), sx = Math.sin(rk.rot[0]);
          const bx = [cy * rk.scale[0], sx * sy * rk.scale[0], -cx * sy * rk.scale[0]];
          const by = [0, cx * rk.scale[1], sx * rk.scale[1]];
          const bz = [sy * rk.scale[2], -sx * cy * rk.scale[2], cx * cy * rk.scale[2]];
          const rm = matBasisOrigin(bx, by, bz, rk.pos);
          gl.uniformMatrix4fv(gl.getUniformLocation(progVfx, 'uModel'), false, rm);
          gl.uniform4f(gl.getUniformLocation(progVfx, 'uTint'), rk.col[0], rk.col[1], rk.col[2], 1.0);
          gl.drawElements(gl.TRIANGLES, vaoRock.count, gl.UNSIGNED_SHORT, 0);
        }
      }

      // 5) Draw Planar Ground Shadows (Stencil-masked + Polygon-offset so 100% continuous across roads & blocks!)
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.STENCIL_TEST);
      gl.stencilFunc(gl.EQUAL, 0, 0xff);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(-1.5, -2.0);
      gl.depthMask(false);

      if (showGz) {
        gl.useProgram(progGz);
        gl.uniform1i(gl.getUniformLocation(progGz, 'uShadowPass'), 1);
        gl.bindVertexArray(gzGL.vao);
        gl.drawElements(gl.TRIANGLES, gzGL.count, gzGL.type, 0);
      }

      if (showKg) {
        gl.useProgram(progKg);
        gl.uniform1i(gl.getUniformLocation(progKg, 'uShadowPass'), 1);
        gl.bindVertexArray(kgGL.vao);
        gl.drawElements(gl.TRIANGLES, kgGL.count, kgGL.type, 0);
      }

      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.disable(gl.STENCIL_TEST);

      // 5b) Draw 5-Second Molten Red Scorch Marks & Soot Decals on Ground & Building Walls!
      if (scorchMarks.length > 0) {
        gl.useProgram(progVfx);
        gl.uniformMatrix4fv(gl.getUniformLocation(progVfx, 'uViewProj'), false, vp);
        gl.uniform1f(gl.getUniformLocation(progVfx, 'uTime'), nowSec);
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(-2.2, -3.5);
        gl.bindVertexArray(vaoScorch);
        for (const m of scorchMarks) {
          const fade = Math.max(0.0, 1.0 - m.age / m.life);
          const sz = m.radius * 2.0;
          const dm = matBasisOrigin(v3.scale(m.bx, sz), v3.scale(m.by, sz), m.normal, m.pos);
          gl.uniformMatrix4fv(gl.getUniformLocation(progVfx, 'uModel'), false, dm);
          gl.uniform1f(gl.getUniformLocation(progVfx, 'uPower'), fade);
          gl.uniform1f(gl.getUniformLocation(progVfx, 'uSeed'), m.seed);
          gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
        }
        gl.disable(gl.POLYGON_OFFSET_FILL);
      }

      // 6) Draw Tokyo Bay Animated Ocean Surface (Blended!)
      gl.useProgram(progWater);
      gl.uniformMatrix4fv(gl.getUniformLocation(progWater, 'uViewProj'), false, vp);
      gl.uniform3fv(gl.getUniformLocation(progWater, 'uCamPos'), eye);
      gl.uniform3fv(gl.getUniformLocation(progWater, 'uSunDir'), sunDir);
      gl.uniform1f(gl.getUniformLocation(progWater, 'uTime'), nowSec);
      gl.uniform3fv(gl.getUniformLocation(progWater, 'uGzPos'), gzAnim.pos);
      gl.uniform3fv(gl.getUniformLocation(progWater, 'uKgPos'), kgAnim.pos);
      gl.uniform1f(gl.getUniformLocation(progWater, 'uGzBeamPwr'), gzAnim.breath.beamPower);
      gl.uniform3fv(gl.getUniformLocation(progWater, 'uGzHit'), gzBeamHit);
      gl.uniform1f(gl.getUniformLocation(progWater, 'uKgBeamPwr'), kgAnim.beam.beamPower);
      gl.uniform3fv(gl.getUniformLocation(progWater, 'uKgHit0'), kgBeamHits[0]);
      gl.bindVertexArray(vaoWater);
      gl.drawElements(gl.TRIANGLES, wIdx.length, gl.UNSIGNED_SHORT, 0);

      // 7) Draw Volumetric Beams, Dust, Tokyo Bay Splashes & Sparks!
      gl.useProgram(progVfx);
      gl.uniformMatrix4fv(gl.getUniformLocation(progVfx, 'uViewProj'), false, vp);
      gl.uniform1f(gl.getUniformLocation(progVfx, 'uTime'), nowSec);

      const camFwd = v3.norm(v3.sub(tgt, eye));
      const camRight = v3.norm(v3.cross(camFwd, [0, 1, 0]));
      const camUp = v3.cross(camRight, camFwd);

      // 7a) Alpha-blended Dust, Smoke & Water Splashes
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(vaoPuff);
      for (const p of particles) {
        if (p.kind !== 'puff') continue;
        const u = p.age / p.life;
        const sz = lerp(p.size0, p.size1, u);
        const alpha = p.color[3] * Math.sin(u * Math.PI);
        const m = matBasisOrigin(v3.scale(camRight, sz), v3.scale(camUp, sz), camFwd, p.pos);
        gl.uniformMatrix4fv(gl.getUniformLocation(progVfx, 'uModel'), false, m);
        gl.uniform4f(gl.getUniformLocation(progVfx, 'uTint'), p.color[0], p.color[1], p.color[2], alpha);
        gl.uniform1f(gl.getUniformLocation(progVfx, 'uPower'), 1.0);
        gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
      }

      // 7b) Additive Beams, Shockwave Rings & Sparks!
      gl.blendFunc(gl.ONE, gl.ONE);

      const drawBeamSeg = (start, end, cylCore, cylAura, pwr, seedVal) => {
        const diff = v3.sub(end, start);
        const len = v3.len(diff) || 0.1;
        const bz = v3.scale(diff, 1 / len);
        const refUp = Math.abs(bz[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
        const bx = v3.norm(v3.cross(refUp, bz));
        const by = v3.cross(bz, bx);
        const bm = matBasisOrigin(bx, by, v3.scale(bz, len), start);
        gl.uniformMatrix4fv(gl.getUniformLocation(progVfx, 'uModel'), false, bm);
        gl.uniform1f(gl.getUniformLocation(progVfx, 'uPower'), pwr);
        gl.uniform1f(gl.getUniformLocation(progVfx, 'uSeed'), seedVal);
        gl.bindVertexArray(cylAura.vao);
        gl.drawElements(gl.TRIANGLES, cylAura.count, gl.UNSIGNED_SHORT, 0);
        gl.bindVertexArray(cylCore.vao);
        gl.drawElements(gl.TRIANGLES, cylCore.count, gl.UNSIGNED_SHORT, 0);
      };

      if (showGz && gzAnim.breath.beamPower > 0.01) {
        drawBeamSeg(gzAnim.breath.muzzleWorldPos, gzBeamHit, gzCoreCyl, gzAuraCyl, gzAnim.breath.beamPower, 0.0);
        gl.bindVertexArray(vaoRing);
        for (const pt of [gzAnim.breath.muzzleWorldPos, gzBeamHit]) {
          const m = matBasisOrigin(v3.scale(camRight, 1.8), v3.scale(camUp, 1.8), camFwd, pt);
          gl.uniformMatrix4fv(gl.getUniformLocation(progVfx, 'uModel'), false, m);
          gl.uniform4f(gl.getUniformLocation(progVfx, 'uTint'), 0.35, 0.88, 1.0, 1.0);
          gl.uniform1f(gl.getUniformLocation(progVfx, 'uPower'), gzAnim.breath.beamPower * 1.4);
          gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
        }
      }

      if (showKg && kgAnim.beam.beamPower > 0.01) {
        for (let i = 0; i < 3; i++) {
          drawBeamSeg(kgAnim.muzzles[i].pos, kgBeamHits[i], kgBoltCore, kgBoltAura, kgAnim.beam.beamPower, i * 2.3 + 1.1);
          gl.bindVertexArray(vaoRing);
          for (const pt of [kgAnim.muzzles[i].pos, kgBeamHits[i]]) {
            const m = matBasisOrigin(v3.scale(camRight, 1.4), v3.scale(camUp, 1.4), camFwd, pt);
            gl.uniformMatrix4fv(gl.getUniformLocation(progVfx, 'uModel'), false, m);
            gl.uniform4f(gl.getUniformLocation(progVfx, 'uTint'), 1.0, 0.82, 0.22, 1.0);
            gl.uniform1f(gl.getUniformLocation(progVfx, 'uPower'), kgAnim.beam.beamPower * 1.35);
            gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
          }
        }
      }

      // 7c) Ghidorah Q Single-Head Electric-Blue Gravity Beam + Enveloping Ring of Crackling Blue Lightning!
      if (showKg && kgAnim.gravWave && kgAnim.gravWave.active) {
        const gw = kgAnim.gravWave;
        if (gw.beamPower > 0.02) {
          drawBeamSeg(kgAnim.muzzles[0].pos, kgBlueGravHit, kgBlueBoltCore, kgBlueBoltAura, gw.beamPower * 1.18, 5.7);
          gl.bindVertexArray(vaoRing);
          for (const pt of [kgAnim.muzzles[0].pos, kgBlueGravHit]) {
            const m = matBasisOrigin(v3.scale(camRight, 1.65), v3.scale(camUp, 1.65), camFwd, pt);
            gl.uniformMatrix4fv(gl.getUniformLocation(progVfx, 'uModel'), false, m);
            gl.uniform4f(gl.getUniformLocation(progVfx, 'uTint'), 0.22, 0.84, 1.0, 1.0);
            gl.uniform1f(gl.getUniformLocation(progVfx, 'uPower'), gw.beamPower * 1.55);
            gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
          }
        }
        if (gw.vortexPower > 0.12) {
          const vc = (!isShowcase && gzAnim.gravLift.active)
            ? [gzAnim.pos[0], gzAnim.groundY, gzAnim.pos[2]]
            : gw.fieldCenter;
          const vBaseY = EnvEngine.getGroundHeight ? EnvEngine.getGroundHeight(vc[0], vc[2]) : 0.0;
          const vr = gw.fieldRadius * 0.78;
          // Outer 8-segment crackling ring of 3D Blue Lightning enveloping the target mist zone!
          const segCount = 8;
          for (let s = 0; s < segCount; s++) {
            const a0 = (s / segCount) * Math.PI * 2 + nowSec * 2.4;
            const a1 = ((s + 1) / segCount) * Math.PI * 2 + nowSec * 2.4;
            const h0 = vBaseY + 1.15 + 0.95 * Math.sin(nowSec * 9.0 + s * 1.9);
            const h1 = vBaseY + 1.15 + 0.95 * Math.sin(nowSec * 9.0 + (s + 1) * 1.9);
            const p0 = [vc[0] + Math.cos(a0) * vr, h0, vc[2] + Math.sin(a0) * vr];
            const p1 = [vc[0] + Math.cos(a1) * vr, h1, vc[2] + Math.sin(a1) * vr];
            drawBeamSeg(p0, p1, kgBlueArcCore, kgBlueArcAura, gw.vortexPower * 1.05, s * 1.7 + 3.1);
          }
          // Upper inner lightning crown arcing directly around the levitated target!
          const innerR = 2.15;
          const liftCenterY = (!isShowcase && gzAnim.gravLift.active) ? (gzAnim.pos[1] + 1.65) : (vBaseY + 2.45);
          for (let s = 0; s < 5; s++) {
            const a0 = (s / 5) * Math.PI * 2 - nowSec * 3.6;
            const a1 = ((s + 1) / 5) * Math.PI * 2 - nowSec * 3.6;
            const p0 = [vc[0] + Math.cos(a0) * innerR, liftCenterY + 0.55 * Math.cos(nowSec * 13.0 + s * 2.1), vc[2] + Math.sin(a0) * innerR];
            const p1 = [vc[0] + Math.cos(a1) * innerR, liftCenterY + 0.55 * Math.cos(nowSec * 13.0 + (s + 1) * 2.1), vc[2] + Math.sin(a1) * innerR];
            drawBeamSeg(p0, p1, kgBlueArcCore, kgBlueArcAura, gw.vortexPower * 1.15, s * 2.9 + 8.4);
          }
        }
      }

      // Additive Shockwave Rings & Sparks
      for (const p of particles) {
        if (p.kind === 'puff') continue;
        const u = p.age / p.life;
        const sz = lerp(p.size0, p.size1, u);
        const fade = 1.0 - u;
        let m;
        if (p.kind === 'ring') {
          // Horizontal ground/air shockwave ring or camera-facing impact flash
          m = matBasisOrigin([sz, 0, 0], [0, 0, sz], [0, 1, 0], p.pos);
          gl.bindVertexArray(vaoRing);
        } else {
          m = matBasisOrigin(v3.scale(camRight, sz), v3.scale(camUp, sz), camFwd, p.pos);
          gl.bindVertexArray(vaoSpark);
        }
        gl.uniformMatrix4fv(gl.getUniformLocation(progVfx, 'uModel'), false, m);
        gl.uniform4f(gl.getUniformLocation(progVfx, 'uTint'), p.color[0], p.color[1], p.color[2], 1.0);
        gl.uniform1f(gl.getUniformLocation(progVfx, 'uPower'), fade * 1.3);
        gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
      }

      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    function enterMode(mode, role) {
      const m = normalizeMode(mode);
      state.gameMode = (m === 'title') ? 'battle' : m;
      state.paused = false;
      if (state.gameMode === 'showcase') {
        state.aiEnabled = false;
        state.cameraMode = 'free';
        if (document.pointerLockElement === canvas && document.exitPointerLock) {
          suppressUnlockPause = true;
          try { document.exitPointerLock(); } catch (_) {}
          setTimeout(() => { suppressUnlockPause = false; }, 120);
        }
        resetShowcasePose(role || state.playerRole);
      } else {
        state.aiEnabled = (state.gameMode === 'battle');
        state.cameraMode = 'follow';
        resetMatch(role || state.playerRole);
      }
      if (opts.onPauseChange) opts.onPauseChange(false);
      canvas.focus();
    }

    function returnToTitle() {
      state.gameMode = 'title';
      state.paused = false;
      for (const k in keys) keys[k] = false;
      if (document.pointerLockElement === canvas && document.exitPointerLock) {
        suppressUnlockPause = true;
        try { document.exitPointerLock(); } catch (_) {}
        setTimeout(() => { suppressUnlockPause = false; }, 120);
      }
      if (opts.onPauseChange) opts.onPauseChange(false);
    }

    // Parse URL Preset Params for Automated Screenshot Verification & Deep Links!
    resetMatch(opts.initialRole || 'godzilla');
    if (typeof window !== 'undefined' && window.location && window.location.search) {
      const qs = new URLSearchParams(window.location.search);
      const urlMode = qs.get('mode');
      const demo = qs.get('demo');
      const urlRole = qs.get('role') === 'ghidorah' ? 'ghidorah' : 'godzilla';
      if (urlMode === 'showcase') {
        state.gameMode = 'showcase';
        state.aiEnabled = false;
        state.cameraMode = 'free';
        resetShowcasePose(urlRole);
        const preset = qs.get('preset');
        if (preset) setShowcasePreset(preset, true);
        if (qs.get('ember') === '1' && urlRole === 'godzilla') gzAnim.toggleEmberPreview();
        if (qs.get('folded') === '1' && urlRole === 'ghidorah') {
          kgAnim.wingsSpread = false;
          kgAnim.wingSpreadBlend = 0.0;
        }
        for (let i = 0; i < 6; i++) (urlRole === 'godzilla' ? gzAnim : kgAnim).update(0.03, {}, []);
      } else if (urlMode === 'battle' || urlMode === 'training' || urlMode === 'test' || demo) {
        state.gameMode = (urlMode === 'training' || urlMode === 'test') ? 'training' : 'battle';
        state.aiEnabled = (state.gameMode === 'battle');
        if (urlRole === 'ghidorah') resetMatch('ghidorah');
        if (qs.get('ai') === '1') state.aiEnabled = true;
        if (qs.get('ai') === '0') state.aiEnabled = false;
      } else if (urlRole === 'ghidorah') {
        resetMatch('ghidorah');
      }
      if (demo === 'fly') {
        setPlayerRole('ghidorah');
        state.aiEnabled = false;
        kgAnim.wingsSpread = true;
        kgAnim.wingSpreadBlend = 1.0;
        kgAnim.pos = [-1.5, 2.8, 3.5];
        kgAnim.flight.airborne = true;
        kgAnim.flight.gliding = true;
        kgAnim.flight.flapActive = true;
        kgAnim.flight.flapTimer = 0.22;
        kgAnim.flight.velY = 1.8;
        cam.cameraMode = state.cameraMode = 'free';
        cam.target = [-0.5, 3.2, 2.0];
        cam.yaw = 0.68; cam.pitch = 0.16; cam.dist = 13.5;
      } else if (demo === 'knockdown') {
        state.aiEnabled = false;
        gzAnim.pos = [-3.2, 0, 2.2]; gzAnim.yaw = gzAnim.targetYaw = 0.7;
        kgAnim.pos = [1.8, 0, 5.2]; kgAnim.yaw = kgAnim.targetYaw = -2.3;
        kgAnim.triggerKnockdown(true);
        for (let i = 0; i < 40; i++) kgAnim.update(0.03, {}, []);
        gzAnim.triggerBite();
        for (let i = 0; i < 12; i++) gzAnim.update(0.03, {}, []);
        state.cameraMode = 'free';
        cam.target = [-0.4, 1.4, 3.8];
        cam.yaw = 0.42; cam.pitch = 0.26; cam.dist = 11.2;
      } else if (demo === 'gzdown') {
        state.aiEnabled = false;
        gzAnim.pos = [-2.0, 0, 2.5]; gzAnim.yaw = gzAnim.targetYaw = 0.8;
        gzAnim.triggerKnockdown(true);
        for (let i = 0; i < 40; i++) gzAnim.update(0.03, {}, []);
        kgAnim.pos = [2.6, 0, 5.8]; kgAnim.yaw = kgAnim.targetYaw = -2.3;
        kgAnim.wingsSpread = true; kgAnim.wingSpreadBlend = 1.0;
        state.cameraMode = 'free';
        cam.target = [0.2, 1.5, 4.0];
        cam.yaw = -0.35; cam.pitch = 0.25; cam.dist = 11.8;
      } else if (demo === 'bay' || demo === 'wade') {
        state.aiEnabled = false;
        // Godzilla wading chest-deep in Tokyo Bay offshore (-1.6m seabed) vs Low-Gliding Ghidorah!
        const wx = 21.5, wz = -5.8;
        const gy = EnvEngine.getGroundHeight(wx, wz);
        gzAnim.pos = [wx, gy, wz]; gzAnim.yaw = gzAnim.targetYaw = -0.35;
        gzAnim.update(0.03, { groundY: gy, waterDepth: EnvEngine.getWaterDepth(wx, wz) }, []);
        kgAnim.pos = [16.5, 1.4, -12.2]; kgAnim.yaw = kgAnim.targetYaw = 0.52;
        kgAnim.wingsSpread = true; kgAnim.wingSpreadBlend = 1.0;
        kgAnim.flight.airborne = true; kgAnim.flight.gliding = true;
        kgAnim.update(0.03, { groundY: EnvEngine.getGroundHeight(16.5, -12.2), waterDepth: EnvEngine.getWaterDepth(16.5, -12.2) }, []);
        state.cameraMode = 'free';
        cam.target = [16.8, 0.9, -7.2];
        cam.yaw = 1.08; cam.pitch = 0.22; cam.dist = 13.8;
      } else if (demo === 'gravity') {
        state.aiEnabled = false;
        kgAnim.pos = [3.6, 0, 8.2]; kgAnim.yaw = kgAnim.targetYaw = -2.42;
        kgAnim.wingsSpread = true; kgAnim.wingSpreadBlend = 1.0;
        gzAnim.pos = [-1.4, 0, 2.2]; gzAnim.yaw = gzAnim.targetYaw = 0.65;
        kgAnim.update(0.03, {}, []);
        gzAnim.update(0.03, {}, []);
        kgAnim.triggerGravityWave();
        for (let i = 0; i < 30; i++) stepSimulation(0.03);
        state.cameraMode = 'free';
        cam.target = [1.0, 2.5, 5.2];
        cam.yaw = 0.88; cam.pitch = 0.14; cam.dist = 14.8;
      } else if (demo === 'wingback') {
        state.aiEnabled = false;
        kgAnim.pos = [0.0, 0, 4.0]; kgAnim.yaw = kgAnim.targetYaw = 0.0;
        kgAnim.wingsSpread = true; kgAnim.wingSpreadBlend = 1.0;
        gzAnim.pos = [0.0, 0, 16.0];
        kgAnim.update(0.03, {}, []);
        state.cameraMode = 'free';
        cam.target = [0.0, 2.05, 3.8];
        cam.yaw = 3.14159; cam.pitch = 0.14; cam.dist = 5.4;
      } else if (demo === 'gzback') {
        state.aiEnabled = false;
        gzAnim.pos = [-1.8, 0, -2.0]; gzAnim.yaw = gzAnim.targetYaw = 0.0;
        kgAnim.pos = [-4.2, 0, 6.0]; kgAnim.yaw = kgAnim.targetYaw = 3.14;
        kgAnim.wingsSpread = true; kgAnim.wingSpreadBlend = 1.0;
        gzAnim.update(0.03, {}, []);
        kgAnim.update(0.03, {}, []);
        state.cameraMode = 'free';
        cam.target = [-1.6, 2.1, -2.0];
        cam.yaw = 3.14159; cam.pitch = 0.24; cam.dist = 5.8;
      } else if (demo === 'filmduel') {
        state.aiEnabled = false;
        gzAnim.pos = [-1.45, 0, 2.2]; gzAnim.yaw = gzAnim.targetYaw = 1.25;
        kgAnim.pos = [1.55, 0, 2.8]; kgAnim.yaw = kgAnim.targetYaw = -0.85;
        kgAnim.wingsSpread = true; kgAnim.wingSpreadBlend = 1.0;
        gzAnim.triggerBite();
        for (let i = 0; i < 16; i++) stepSimulation(0.03);
        state.cameraMode = 'free';
        cam.target = [0.08, 2.25, 2.55];
        cam.yaw = 0.06; cam.pitch = -0.05; cam.dist = 5.6;
      } else if (demo === 'headclose') {
        state.aiEnabled = false;
        gzAnim.pos = [0.0, 0, 0.0]; gzAnim.yaw = gzAnim.targetYaw = -0.52;
        kgAnim.pos = [0.0, 0, -18.0];
        gzAnim.update(0.03, {}, []);
        state.cameraMode = 'free';
        cam.target = [-0.26, 3.16, 0.68];
        cam.yaw = 0.0; cam.pitch = 0.02; cam.dist = 1.45;
      } else if (demo === 'kgneck') {
        state.aiEnabled = false;
        kgAnim.pos = [0.0, 0, 0.0]; kgAnim.yaw = kgAnim.targetYaw = 1.50;
        kgAnim.wingsSpread = true; kgAnim.wingSpreadBlend = 1.0;
        gzAnim.pos = [0.0, 0, -18.0];
        kgAnim.update(0.03, {}, []);
        state.cameraMode = 'free';
        cam.target = [0.18, 1.88, 0.0];
        cam.yaw = 0.0; cam.pitch = 0.04; cam.dist = 2.85;
      } else if (demo === 'kgjaw') {
        state.aiEnabled = false;
        kgAnim.pos = [0.0, 0, 0.0]; kgAnim.yaw = kgAnim.targetYaw = 1.54;
        kgAnim.wingsSpread = true; kgAnim.wingSpreadBlend = 1.0;
        gzAnim.pos = [0.0, 0, -18.0];
        kgAnim.update(0.03, {}, []);
        state.cameraMode = 'free';
        cam.target = [0.88, 3.52, 0.0];
        cam.yaw = 0.0; cam.pitch = 0.02; cam.dist = 1.95;
      } else if (demo === 'emberclose') {
        state.aiEnabled = false;
        state.gameMode = 'showcase';
        gzAnim.pos = [0.0, 0, 0.0]; gzAnim.yaw = gzAnim.targetYaw = 0.55;
        gzAnim.toggleEmberPreview();
        for (let i = 0; i < 18; i++) gzAnim.update(0.03, {}, []);
        state.cameraMode = 'free';
        cam.target = [0.08, 2.28, 0.22];
        cam.yaw = 0.15; cam.pitch = 0.04; cam.dist = 2.15;
      } else if (demo === 'evade') {
        state.aiEnabled = false;
        kgAnim.pos = [-1.2, 0, 5.0]; kgAnim.yaw = kgAnim.targetYaw = -2.85;
        kgAnim.wingsSpread = false; kgAnim.wingSpreadBlend = 0.0;
        gzAnim.pos = [-1.6, 0, -2.5]; gzAnim.yaw = gzAnim.targetYaw = 0.12;
        gzAnim.triggerAtomicBreath();
        for (let i = 0; i < 34; i++) gzAnim.update(0.03, {}, []);
        kgAnim.update(0.03, {}, []);
        kgAnim.triggerEvade(1, 1.0, 0.0);
        for (let i = 0; i < 11; i++) stepSimulation(0.03);
        state.cameraMode = 'free';
        cam.target = [0.2, 2.25, 3.8];
        cam.yaw = 0.22; cam.pitch = 0.12; cam.dist = 10.6;
      } else if (demo === 'flap') {
        state.aiEnabled = false;
        setPlayerRole('ghidorah');
        state.aiEnabled = false;
        kgAnim.pos = [0.0, 1.6, 4.0]; kgAnim.yaw = kgAnim.targetYaw = -2.6;
        kgAnim.wingsSpread = true; kgAnim.wingSpreadBlend = 1.0;
        kgAnim.flight.airborne = true; kgAnim.flight.gliding = true;
        kgAnim.triggerJumpOrFlap();
        for (let i = 0; i < 16; i++) stepSimulation(0.03);
        state.cameraMode = 'free';
        cam.target = [0.0, 2.9, 4.0];
        cam.yaw = 0.45; cam.pitch = 0.10; cam.dist = 11.2;
      } else if (demo === 'flyknee' || demo === 'flykneeside') {
        state.aiEnabled = false;
        setPlayerRole('ghidorah');
        state.aiEnabled = false;
        gzAnim.pos = [-12.0, 0, -8.0];
        kgAnim.pos = [-1.8, 2.4, 2.0]; kgAnim.yaw = kgAnim.targetYaw = 0.0;
        kgAnim.wingsSpread = true; kgAnim.wingSpreadBlend = 1.0;
        kgAnim.flight.airborne = true; kgAnim.flight.gliding = true;
        kgAnim.flight.velY = 0.6;
        for (let i = 0; i < 4; i++) kgAnim.update(0.02, { forward: 1 }, []);
        state.cameraMode = 'free';
        cam.target = [-1.8, 3.05, 1.95];
        if (demo === 'flyknee') {
          cam.yaw = 0.08; cam.pitch = -0.06; cam.dist = 2.85;
        } else {
          cam.yaw = 1.25; cam.pitch = -0.02; cam.dist = 3.15;
        }
      } else if (demo === 'guard') {
        state.aiEnabled = false;
        gzAnim.pos = [0.0, 0, 2.0]; gzAnim.yaw = gzAnim.targetYaw = 0.0;
        kgAnim.pos = [4.2, 0, 9.5]; kgAnim.yaw = kgAnim.targetYaw = -2.6;
        gzAnim.update(0.03, {}, []);
        gzAnim.triggerGuard();
        for (let i = 0; i < 14; i++) stepSimulation(0.03);
        state.cameraMode = 'free';
        cam.target = [0.0, 2.05, 3.2];
        cam.yaw = 0.48; cam.pitch = 0.08; cam.dist = 5.6;
      } else if (demo === 'tailwhip') {
        state.aiEnabled = false;
        gzAnim.pos = [-0.4, 0, 2.5]; gzAnim.yaw = gzAnim.targetYaw = 0.35;
        kgAnim.pos = [6.2, 0, 12.5]; kgAnim.yaw = kgAnim.targetYaw = -2.5;
        gzAnim.update(0.03, {}, []);
        gzAnim.triggerTailWhip();
        for (let i = 0; i < 34; i++) stepSimulation(0.032);
        state.cameraMode = 'free';
        cam.target = [-0.4, 2.15, 2.5];
        cam.yaw = 0.85; cam.pitch = -0.03; cam.dist = 6.2;
      } else if (demo === 'atmosphere') {
        state.aiEnabled = false;
        gzAnim.pos = [-1.5, 0, 1.5]; gzAnim.yaw = gzAnim.targetYaw = 0.38;
        kgAnim.pos = [1.8, 0, 8.2]; kgAnim.yaw = kgAnim.targetYaw = -2.68;
        kgAnim.wingsSpread = true; kgAnim.wingSpreadBlend = 1.0;
        for (let i = 0; i < 45; i++) stepSimulation(0.04);
        state.cameraMode = 'free';
        cam.target = [0.2, 2.1, 4.5];
        cam.yaw = 2.65; cam.pitch = 0.16; cam.dist = 11.2;
      } else if (demo === 'cryo') {
        state.aiEnabled = false;
        gzAnim.pos = [-4.6, 0, 3.6]; gzAnim.yaw = gzAnim.targetYaw = 0.6;
        kgAnim.pos = [0.5, 0, 6.2]; kgAnim.yaw = kgAnim.targetYaw = -2.2;
        gzAnim.update(0.03, {}, []);
        if (env.traps) {
          const cryo = env.traps.find((t) => t.kind === 'cryoTower');
          if (cryo) detonateTrap(cryo);
        }
        for (let i = 0; i < 6; i++) stepSimulation(0.03);
        state.cameraMode = 'free';
        cam.target = [-3.2, 1.8, 4.2];
        cam.yaw = 0.58; cam.pitch = 0.20; cam.dist = 10.6;
      } else if (demo === 'trap') {
        state.aiEnabled = false;
        gzAnim.pos = [-0.5, 0, 4.8]; gzAnim.yaw = gzAnim.targetYaw = 0.35;
        gzAnim.triggerGuard();
        kgAnim.pos = [-3.2, 0, 8.2]; kgAnim.yaw = kgAnim.targetYaw = -0.35;
        for (let i = 0; i < 8; i++) stepSimulation(0.03);
        if (env.traps) {
          const oil = env.traps.find((t) => t.kind === 'oilTruck');
          if (oil) detonateTrap(oil);
        }
        state.cameraMode = 'free';
        cam.target = [-1.6, 1.8, 6.2];
        cam.yaw = 0.72; cam.pitch = 0.22; cam.dist = 11.4;
      } else if (demo === 'shadowcity') {
        state.aiEnabled = false;
        gzAnim.pos = [-3.2, 0, -0.8]; gzAnim.yaw = gzAnim.targetYaw = -0.32;
        kgAnim.pos = [-5.8, 0, 6.2]; kgAnim.yaw = kgAnim.targetYaw = -0.25 + Math.PI;
        kgAnim.wingsSpread = true; kgAnim.wingSpreadBlend = 1.0;
        for (let i = 0; i < 6; i++) {
          gzAnim.update(0.03, {}, []);
          kgAnim.update(0.03, {}, []);
        }
        state.cameraMode = 'free';
        cam.target = [-4.8, 1.95, 4.2];
        cam.yaw = 2.78; cam.pitch = 0.34; cam.dist = 13.6;
      } else if (demo === 'scorch') {
        state.aiEnabled = false;
        gzAnim.pos = [-1.6, 0, -1.5]; gzAnim.yaw = gzAnim.targetYaw = -0.55;
        kgAnim.pos = [6.8, 0, 14.5]; kgAnim.yaw = kgAnim.targetYaw = -2.6;
        kgAnim.wingsSpread = true; kgAnim.wingSpreadBlend = 1.0;
        gzAnim.triggerAtomicBreath();
        // Fast-forward 0.96s charge phase, then sweep firing beam across street ground & up onto Wako wall!
        for (let i = 0; i < 28; i++) gzAnim.update(0.035, {}, []);
        state.cameraMode = 'follow';
        for (let i = 0; i < 62; i++) {
          const u = i / 61;
          state.aim.worldPt = u < 0.68
            ? [-2.5 - (u / 0.68) * 5.2, 0.02, 2.2 + (u / 0.68) * 3.8]
            : [-7.7, 0.30 + ((u - 0.68) / 0.32) * 1.65, 6.15];
          gzAnim.yaw = gzAnim.targetYaw = Math.atan2(state.aim.worldPt[0] - gzAnim.pos[0], state.aim.worldPt[2] - gzAnim.pos[2]);
          stepSimulation(0.035);
        }
        state.cameraMode = 'free';
        cam.target = [-5.2, 1.0, 4.2];
        cam.yaw = 0.68; cam.pitch = 0.42; cam.dist = 11.4;
      } else if (demo === 'steam') {
        state.aiEnabled = false;
        gzAnim.pos = [9.6, 0, 4.8]; gzAnim.yaw = gzAnim.targetYaw = 1.62;
        kgAnim.pos = [-6.5, 0, 10.5]; kgAnim.yaw = kgAnim.targetYaw = -2.5;
        gzAnim.triggerAtomicBreath();
        state.cameraMode = 'follow';
        for (let i = 0; i < 50; i++) {
          const u = i / 49;
          state.aim.worldPt = [19.2 + Math.sin(u * 4.0) * 1.8, waterSurfaceY, 4.2 + (u - 0.5) * 4.2];
          gzAnim.yaw = gzAnim.targetYaw = Math.atan2(state.aim.worldPt[0] - gzAnim.pos[0], state.aim.worldPt[2] - gzAnim.pos[2]);
          stepSimulation(0.035);
        }
        state.cameraMode = 'free';
        cam.target = [15.8, 1.45, 4.4];
        cam.yaw = -0.62; cam.pitch = 0.24; cam.dist = 13.8;
      } else if (demo === 'aim') {
        state.aiEnabled = false;
        gzAnim.pos = [-3.0, 0, -2.0]; gzAnim.yaw = gzAnim.targetYaw = 0.56;
        kgAnim.pos = [2.8, 0, 7.2]; kgAnim.yaw = kgAnim.targetYaw = -2.58;
        kgAnim.wingsSpread = true; kgAnim.wingSpreadBlend = 1.0;
        snapFollowCamera();
        gzAnim.triggerAtomicBreath();
        for (let i = 0; i < 38; i++) gzAnim.update(0.03, { aimYaw: 0.56, aimPitch: -0.04 }, []);
        cam.yaw = 0.56 + Math.PI;
        cam.wantYaw = cam.yaw - 0.19;
        cam.pitch = 0.16;
        cam.wantPitch = 0.11;
      }
      if (qs.get('paused') === '1' && state.gameMode !== 'title') {
        state.paused = true;
      }
    }

    // Main Animation Loop
    let lastT = performance.now();
    let simTime = 0;
    function tick(now) {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastT) * 0.001));
      lastT = now;
      if (state.gameMode !== 'title') {
        if (!state.paused) {
          simTime += dt;
          stepSimulation(dt);
        }
        renderFrame(simTime);
      }
      if (opts.onHUD) opts.onHUD(state, env);
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);

    return {
      state,
      cam,
      audio,
      gzAnim,
      kgAnim,
      env,
      enterMode,
      returnToTitle,
      setPaused,
      setPlayerRole,
      setAIEnabled,
      setShowCrosshair,
      setSoftLockOn,
      setTouchMove,
      applyTouchLook,
      applyTouchZoom,
      setShowcasePreset,
      toggleShowcaseWalk: () => { state.showcase.demoWalk = !state.showcase.demoWalk; return state.showcase.demoWalk; },
      toggleShowcaseAutoRotate: () => { state.showcase.autoRotate = !state.showcase.autoRotate; return state.showcase.autoRotate; },
      toggleShowcaseSlowMo: () => { state.showcase.slowMo = !state.showcase.slowMo; return state.showcase.slowMo; },
      resetMatch,
      triggerPlayerBite,
      triggerPlayerBreath,
      triggerPlayerJumpOrFlap,
      triggerPlayerSkillE,
      triggerPlayerSkillQ,
      toggleWingsOrEmber: () => {
        if (state.playerRole === 'ghidorah') return kgAnim.toggleWingsSpread();
        return gzAnim.toggleEmberPreview();
      },
      triggerTestKnockdown: (targetKey) => {
        const k = targetKey || (state.gameMode === 'showcase' ? state.playerRole : (state.playerRole === 'godzilla' ? 'ghidorah' : 'godzilla'));
        state.fighters[k].anim.triggerKnockdown(false);
        audio.playCrashCollapse();
      }
    };
  }

  return { createBattleArena };
});
