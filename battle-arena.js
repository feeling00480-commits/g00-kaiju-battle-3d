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
      this.bgmVolume = 0.20; // Default Battle BGM volume = 20%
      this.sfxVolume = 0.85;
      this.bgmMode = 'title'; // 'title' (5-min loop) | 'battle' (3-min + existing battle track rotation)
      this.battlePlaylist = ['bgm_battle2', 'bgm'];
      this.battleTrackIndex = 0;
      this._hadBattleSession = false;
      this._currentBgmKey = null;
      this._onBgmEnded = () => {
        if (this.bgmMode !== 'battle' || !this._enabled) return;
        this.battleTrackIndex = (this.battleTrackIndex + 1) % this.battlePlaylist.length;
        this._switchBgmTrack(this.battlePlaylist[this.battleTrackIndex], false, true);
      };
      this.sfxSources = {};
      this.sfxBuffers = {};
      this.sfxPools = {};
      this.sfxPoolIdx = {};
      this.activeChannels = {};
      this.lastPlayTimes = {};
      this._buffersRequested = false;
      this._initAudioTracks();
    }
    _effectiveBgmVolume() {
      // Battle/in-game uses exact bgmVolume (default 20%); Title Screen gets slightly fuller presence (35% at default 20%)
      return this.bgmMode === 'title' ? clamp(this.bgmVolume * 1.75, 0, 1) : this.bgmVolume;
    }
    setBgmVolume(v) {
      this.bgmVolume = clamp(Number(v), 0, 1);
      if (this.bgm) this.bgm.volume = this._effectiveBgmVolume();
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
    _switchBgmTrack(trackKey, loop, autoPlay) {
      if (typeof Audio === 'undefined') return;
      const src = this.sfxSources[trackKey] || this.sfxSources.bgm;
      if (!src) return;
      if (this._currentBgmKey === trackKey && this.bgm) {
        this.bgm.loop = !!loop;
        this.bgm.volume = this._effectiveBgmVolume();
        if (autoPlay && this._enabled && this.bgm.paused) {
          const p = this.bgm.play();
          if (p && typeof p.then === 'function') {
            p.then(() => { this.bgmStarted = true; }).catch(() => {});
          }
        }
        return;
      }
      if (this.bgm) {
        try {
          this.bgm.removeEventListener('ended', this._onBgmEnded);
          this.bgm.pause();
          this.bgm.currentTime = 0;
        } catch (_) {}
      }
      try {
        const a = new Audio(src);
        a.loop = !!loop;
        a.volume = this._effectiveBgmVolume();
        a.preload = 'auto';
        if (!loop) a.addEventListener('ended', this._onBgmEnded);
        this.bgm = a;
        this._currentBgmKey = trackKey;
        if (autoPlay && this._enabled) {
          const p = a.play();
          if (p && typeof p.then === 'function') {
            p.then(() => { this.bgmStarted = true; this.unlocked = true; }).catch(() => {});
          }
        }
      } catch (_) {
        this.bgm = null;
        this._currentBgmKey = null;
      }
    }
    setBgmMode(mode) {
      const nextMode = (mode === 'title') ? 'title' : 'battle';
      const changed = (nextMode !== this.bgmMode) || !this._currentBgmKey;
      this.bgmMode = nextMode;
      if (nextMode === 'title') {
        this._switchBgmTrack('bgm_title', true, this.unlocked || !this.bgmStarted);
      } else {
        if (changed) {
          if (this._hadBattleSession) {
            this.battleTrackIndex = (this.battleTrackIndex + 1) % this.battlePlaylist.length;
          }
          this._hadBattleSession = true;
          this._switchBgmTrack(this.battlePlaylist[this.battleTrackIndex], false, true);
        } else if (this.bgm) {
          this.bgm.volume = this._effectiveBgmVolume();
          if (this._enabled && this.unlocked && this.bgm.paused) this.startBgm();
        }
      }
    }
    _initAudioTracks() {
      if (typeof Audio === 'undefined') return;
      const tracks = {
        bgm_title: './audio/bgm_title.mp3',
        bgm: './audio/bgm.mp3',
        bgm_battle2: './audio/bgm_battle2.mp3',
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
        // Pre-allocate lightweight reusable HTMLAudioElement pool for short SFX (0 gameplay new Audio() lag!)
        if (!k.startsWith('bgm')) {
          const poolSize = (k === 'stomp' || k === 'splash' || k === 'explosion') ? 3 : 2;
          const pool = [];
          for (let i = 0; i < poolSize; i++) {
            try {
              const a = new Audio(this.sfxSources[k]);
              a.preload = 'auto';
              pool.push({ el: a, stopTimer: null });
            } catch (_) {}
          }
          this.sfxPools[k] = pool;
          this.sfxPoolIdx[k] = 0;
        }
      }
      const isEmbedPreview = (typeof window !== 'undefined' && !!window.G00_EMBED_PREVIEW);
      // Prepare Title Screen BGM (5-min track); avoid unwanted autoplay in inline chat embeds!
      this._switchBgmTrack('bgm_title', true, !isEmbedPreview);
      // Attempt autoplay on Title Screen (standalone web); pause cleanly when tab/embed is hidden
      if (typeof window !== 'undefined') {
        if (!isEmbedPreview) {
          const onGesture = () => {
            this.unlock();
            window.removeEventListener('pointerdown', onGesture);
            window.removeEventListener('keydown', onGesture);
          };
          window.addEventListener('pointerdown', onGesture, { passive: true });
          window.addEventListener('keydown', onGesture, { passive: true });
        }
        if (typeof document !== 'undefined') {
          document.addEventListener('visibilitychange', () => {
            if (!this.bgm) return;
            if (document.hidden) {
              try { this.bgm.pause(); } catch (_) {}
            } else if (this._enabled && this.unlocked && this.bgmStarted) {
              this.startBgm();
            }
          });
        }
      }
    }
    startBgm() {
      if (!this._enabled || !this.bgm) return;
      this.bgm.volume = this._effectiveBgmVolume();
      if (this.bgm.paused) {
        const p = this.bgm.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
      this.bgmStarted = true;
    }
    _preloadWebAudioBuffers() {
      if (this._buffersRequested || !this.ctx || typeof fetch !== 'function') return;
      // On local file:// protocol, fetch() is blocked by browser CORS -> cleanly stay on pre-allocated HTMLAudio pools!
      if (typeof window !== 'undefined' && window.location && window.location.protocol === 'file:') {
        // Still decode embedded data: URIs if present (standalone preview HTML)
        const hasDataUri = Object.keys(this.sfxSources).some((k) => !k.startsWith('bgm') && String(this.sfxSources[k]).startsWith('data:'));
        if (!hasDataUri) return;
      }
      this._buffersRequested = true;
      for (const k of Object.keys(this.sfxSources)) {
        if (k.startsWith('bgm')) continue;
        const src = this.sfxSources[k];
        if (!src) continue;
        fetch(src)
          .then((r) => (r.ok ? r.arrayBuffer() : null))
          .then((ab) => (ab && this.ctx ? this.ctx.decodeAudioData(ab) : null))
          .then((buf) => { if (buf) this.sfxBuffers[k] = buf; })
          .catch(() => {});
      }
    }
    _stopChannel(chName) {
      const prev = this.activeChannels[chName];
      if (!prev) return;
      delete this.activeChannels[chName];
      if (prev.kind === 'wa') {
        try {
          const now = this.ctx ? this.ctx.currentTime : 0;
          if (prev.gain && this.ctx) {
            prev.gain.gain.cancelScheduledValues(now);
            prev.gain.gain.setValueAtTime(Math.max(0.0001, prev.gain.gain.value), now);
            prev.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
          }
          if (prev.src) prev.src.stop(now + 0.05);
        } catch (_) {}
      } else if (prev.kind === 'el') {
        if (prev.slot.stopTimer) { clearTimeout(prev.slot.stopTimer); prev.slot.stopTimer = null; }
        try { prev.slot.el.pause(); prev.slot.el.currentTime = 0; } catch (_) {}
      }
    }
    stopAllSfx() {
      for (const ch of Object.keys(this.activeChannels)) this._stopChannel(ch);
    }
    playClip(key, volume = 0.86, rate = 1.0, optsC) {
      if (!this._enabled || !this.unlocked) return false;
      optsC = optsC || {};
      const nowMs = (typeof performance !== 'undefined') ? performance.now() : Date.now();
      if (optsC.minInterval && this.lastPlayTimes[key] && (nowMs - this.lastPlayTimes[key]) < optsC.minInterval * 1000) {
        return true; // Throttled to avoid audio pile-up & mobile CPU spikes
      }
      this.lastPlayTimes[key] = nowMs;

      const src = this.sfxSources[key];
      if (!src) return false;
      const effVol = clamp(volume * this.sfxVolume, 0, 1);
      if (effVol <= 0.001) return true;
      const clampedRate = clamp(rate || 1.0, 0.5, 2.0);
      const maxDur = optsC.maxDur || 0;
      const fadeOut = optsC.fadeOut !== undefined ? optsC.fadeOut : 0.14;
      const chName = optsC.channel || null;

      if (chName) this._stopChannel(chName);

      // Tier 1: Zero-Latency Pre-Decoded Web Audio BufferSource (0.03ms start, sample-accurate trim & smooth fade-out!)
      const buf = this.sfxBuffers[key];
      if (buf && this.ensure()) {
        try {
          const ctx = this.ctx;
          const t0 = ctx.currentTime;
          const node = ctx.createBufferSource();
          node.buffer = buf;
          node.playbackRate.setValueAtTime(clampedRate, t0);
          const g = ctx.createGain();
          g.gain.setValueAtTime(clamp(volume, 0, 1.35), t0);
          node.connect(g);
          g.connect(this.sfxOut || ctx.destination);

          const naturalDur = buf.duration / clampedRate;
          const playDur = (maxDur > 0 && maxDur < naturalDur) ? maxDur : naturalDur;
          if (maxDur > 0 && maxDur < naturalDur) {
            const fo = Math.min(fadeOut, playDur * 0.35);
            g.gain.setValueAtTime(clamp(volume, 0, 1.35), t0 + Math.max(0.01, playDur - fo));
            g.gain.exponentialRampToValueAtTime(0.0001, t0 + playDur);
          }
          node.start(t0);
          if (maxDur > 0 && maxDur < naturalDur) node.stop(t0 + playDur + 0.02);
          if (chName) {
            const handle = { kind: 'wa', src: node, gain: g };
            this.activeChannels[chName] = handle;
            node.onended = () => { if (this.activeChannels[chName] === handle) delete this.activeChannels[chName]; };
          }
          return true;
        } catch (_) {}
      }

      // Tier 2: Pre-Allocated Pooled HTMLAudioElement Fallback (zero gameplay new Audio() allocations!)
      const pool = this.sfxPools[key];
      if (!pool || pool.length === 0) return false;
      try {
        const idx = this.sfxPoolIdx[key] % pool.length;
        this.sfxPoolIdx[key] = idx + 1;
        const slot = pool[idx];
        if (slot.stopTimer) { clearTimeout(slot.stopTimer); slot.stopTimer = null; }
        const a = slot.el;
        a.pause();
        try { a.currentTime = 0; } catch (_) {}
        a.volume = effVol;
        a.playbackRate = clampedRate;
        const p = a.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
        if (maxDur > 0) {
          slot.stopTimer = setTimeout(() => {
            slot.stopTimer = null;
            try { a.pause(); a.currentTime = 0; } catch (_) {}
          }, Math.round(maxDur * 1000));
        }
        if (chName) this.activeChannels[chName] = { kind: 'el', slot };
        return true;
      } catch (_) {
        return false;
      }
    }
    playRoar(role) {
      if (role === 'mothra') {
        this.playMothraRoar();
        return;
      }
      const isKg = (role === 'ghidorah');
      const key = isKg ? 'kg_roar' : 'gz_roar';
      // Synced to skyward roar animation duration (GZ 2.45s / KG 2.65s); KG keeps +10% volume boost!
      this.playClip(key, isKg ? 1.015 : 0.92, isKg ? 1.12 : 1.18, {
        channel: key,
        maxDur: isKg ? 2.75 : 2.60,
        fadeOut: 0.28
      });
    }
    playMothraRoar() {
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      const freqs = [1180, 1780];
      for (let i = 0; i < freqs.length; i++) {
        const osc = ctx.createOscillator(), lfo = ctx.createOscillator(), lfoG = ctx.createGain(), g = ctx.createGain();
        osc.type = i === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freqs[i] * 0.86, now);
        osc.frequency.exponentialRampToValueAtTime(freqs[i] * 1.16, now + 0.28);
        osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.92, now + 1.15);
        osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.64, now + 1.75);
        lfo.frequency.setValueAtTime(16.0, now);
        lfoG.gain.setValueAtTime(freqs[i] * 0.065, now);
        lfo.connect(lfoG); lfoG.connect(osc.frequency);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(i === 0 ? 0.26 : 0.14, now + 0.08);
        g.gain.setValueAtTime(i === 0 ? 0.22 : 0.12, now + 1.10);
        g.gain.exponentialRampToValueAtTime(0.001, now + 1.78);
        osc.connect(g); g.connect(this.sfxOut || ctx.destination);
        osc.start(now); lfo.start(now);
        osc.stop(now + 1.82); lfo.stop(now + 1.82);
      }
    }
    playSilkSpray() {
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      if (!this._silkNoiseBuf) {
        const bLen = Math.floor(ctx.sampleRate * 0.40);
        const buf = ctx.createBuffer(1, bLen, ctx.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < bLen; i++) ch[i] = (Math.random() * 2 - 1) * Math.sin((i / bLen) * Math.PI);
        this._silkNoiseBuf = buf;
      }
      const dur = 0.36;
      const ns = ctx.createBufferSource(); ns.buffer = this._silkNoiseBuf;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.setValueAtTime(2.8, now);
      bp.frequency.setValueAtTime(2600, now);
      bp.frequency.exponentialRampToValueAtTime(1250, now + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.28, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      ns.connect(bp); bp.connect(g); g.connect(this.sfxOut || ctx.destination);
      ns.start(now);
    }
    playWebShot() {
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(1480, now + 0.12);
      osc.frequency.exponentialRampToValueAtTime(280, now + 0.34);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.28, now + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      osc.connect(g); g.connect(this.sfxOut || ctx.destination);
      osc.start(now); osc.stop(now + 0.38);
      this.playSilkSpray();
    }
    playCocoonWrap() {
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(85, now + 0.42);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(920, now);
      g.gain.setValueAtTime(0.26, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc.connect(lp); lp.connect(g); g.connect(this.sfxOut || ctx.destination);
      osc.start(now); osc.stop(now + 0.48);
      this.playSilkSpray();
    }
    playMothraJump() {
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(145, now);
      osc.frequency.exponentialRampToValueAtTime(480, now + 0.22);
      osc.frequency.exponentialRampToValueAtTime(210, now + 0.36);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.32, now + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      osc.connect(g); g.connect(this.sfxOut || ctx.destination);
      osc.start(now); osc.stop(now + 0.40);
    }
    playMothraRam() {
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.exponentialRampToValueAtTime(72, now + 0.26);
      g.gain.setValueAtTime(0.34, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(g); g.connect(this.sfxOut || ctx.destination);
      osc.start(now); osc.stop(now + 0.30);
    }
    unlock() {
      this.unlocked = true;
      this.ensure();
      this._preloadWebAudioBuffers();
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
      const jit = 0.96 + Math.random() * 0.14;
      // stomp.mp3 is 7.99s raw -> trim cleanly to 0.92s with fadeOut & throttle so walking footsteps never pile up!
      if (this.playClip(
        inWater ? 'splash' : 'stomp',
        clamp(0.42 * intensity + 0.18, 0.20, 0.72),
        inWater ? jit * 1.12 : jit * 1.04,
        { maxDur: inWater ? 1.02 : 0.92, fadeOut: 0.18, minInterval: inWater ? 0.24 : 0.22 }
      )) return;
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
      // wing_flap.mp3 is 3.27s raw vs 0.86s flap cycle -> speed up 1.38x + trim to 0.92s on exclusive channel so rapid flapping stays 100% synced!
      if (this.playClip('wing_flap', 0.76, 1.36 + Math.random() * 0.10, {
        channel: 'kg_flap',
        maxDur: 0.92,
        fadeOut: 0.18
      })) return;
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
      // bite.mp3 is 1.75s -> match GZ heavy bite (1.35s) vs KG rapid multi-head snap (0.72s)
      if (this.playClip('bite', heavy ? 0.86 : 0.68, (heavy ? 1.14 : 1.36) + Math.random() * 0.08, {
        maxDur: heavy ? 1.35 : 0.72,
        fadeOut: 0.14,
        minInterval: 0.14
      })) return;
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
      // gz_breath.m4a is 3.74s -> dynamically speed-match exact (chargeDur + fireDur) on exclusive channel so rapid re-firing never lags behind!
      const totalDur = Math.max(1.8, (chargeDur || 0.95) + (fireDur || 2.15));
      const rate = clamp(3.74 / totalDur, 1.02, 1.45);
      if (this.playClip('gz_breath', 0.90, rate, {
        channel: 'gz_breath',
        maxDur: totalDur + 0.16,
        fadeOut: 0.22
      })) return;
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
      // kg_beam.m4a is 3.93s -> dynamically speed-match exact (chargeDur + fireDur) on exclusive channel!
      const totalDur = Math.max(1.8, (chargeDur || 1.05) + (fireDur || 2.25));
      const rate = clamp(3.93 / totalDur, 1.02, 1.45);
      if (this.playClip('kg_beam', 0.90, rate, {
        channel: 'kg_beam',
        maxDur: totalDur + 0.16,
        fadeOut: 0.22
      })) return;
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
      // crash.mp3 is 4.15s -> sync to 2.75s knockdown/collapse
      if (this.playClip('crash', 0.88, 1.16 + Math.random() * 0.08, {
        maxDur: 2.75,
        fadeOut: 0.28,
        minInterval: 0.18
      })) return;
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
      if (this.playClip('guard', perfect ? 0.92 : 0.74, perfect ? 1.16 : 0.96, {
        channel: 'gz_guard',
        maxDur: 0.85,
        fadeOut: 0.10
      })) return;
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
      // evade.mp3 is 1.41s vs 1.16s evade animation -> 1.18x synced on exclusive channel
      if (this.playClip('evade', 0.78, 1.16 + Math.random() * 0.08, {
        channel: 'kg_evade',
        maxDur: 1.16,
        fadeOut: 0.14
      })) return;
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
      // tail_whip.mp3 is 4.13s vs 2.36s tail whip animation -> 1.48x + trim to 2.38s!
      if (this.playClip('tail_whip', 0.90, 1.48, {
        channel: 'gz_tail',
        maxDur: 2.38,
        fadeOut: 0.24
      })) return;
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
      // gravity_field.mp3 is 4.88s vs 2.83s full Q sequence -> 1.35x + trim to 2.88s!
      if (this.playClip('gravity_field', 0.86, 1.35, {
        channel: 'kg_grav',
        maxDur: 2.88,
        fadeOut: 0.26
      })) return;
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
      // explosion.mp3 is 8.41s raw -> trim to 2.85s (2.1s small) with smooth fadeOut & throttle so chain blasts don't stall mobile audio!
      if (this.playClip('explosion', large ? 0.96 : 0.78, large ? 1.12 : 1.24, {
        maxDur: large ? 2.85 : 2.05,
        fadeOut: 0.35,
        minInterval: 0.14
      })) return;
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
      if (this.playClip('cryo', 0.88, 1.02 + Math.random() * 0.06, {
        maxDur: 1.48,
        fadeOut: 0.18,
        minInterval: 0.18
      })) return;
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
  uniform int uStudioMode;
  out vec4 outColor;

  float hash21(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float noise2(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
               mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbmCloud(vec2 p) {
    float v = 0.0, a = 0.5;
    #ifdef MOBILE_GPU
    for (int i = 0; i < 2; i++) {
    #else
    for (int i = 0; i < 4; i++) {
    #endif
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

    if (uStudioMode == 1) {
      // Clean Empty Neutral-Grey Sculpture Studio Cyclorama (zero clouds, zero clutter!)
      vec3 horizonGrey = vec3(0.42, 0.435, 0.45);
      vec3 midGrey     = vec3(0.30, 0.315, 0.33);
      vec3 zenithGrey  = vec3(0.21, 0.225, 0.24);
      vec3 col = mix(horizonGrey, midGrey, smoothstep(0.0, 0.28, max(0.0, h)));
      col = mix(col, zenithGrey, smoothstep(0.24, 0.85, max(0.0, h)));
      float vig = clamp(dot(vNDC, vNDC) * 0.14, 0.0, 0.20);
      col *= (1.0 - vig);
      col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
      outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
      return;
    }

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
    #ifdef MOBILE_GPU
    float c2 = c1;
    #else
    float c2 = fbmCloud(cloudUV * 2.5 - vec2(uTime * 0.030, 0.016 * uTime));
    #endif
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
  uniform int uStudioMode;
  uniform vec3 uMuzzlePos;
  uniform vec3 uChestPos;
  out vec4 outColor;

  float hash31(vec3 p) {
    p = fract(p * 0.3183099 + 0.1); p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  // Ultra-Fast 8-Tap (2x2x2 Quadrant) 2-Nearest 3D Voronoi Scale Sculpt (3.4x faster on mobile GPUs, 100% seamless!):
  vec4 voronoi3D(vec3 p, out float outEdge) {
    vec3 base = floor(p + 0.5);
    float d1 = 8.0, d2 = 8.0;
    vec3 r1 = vec3(0.0), r2 = vec3(0.0);
    for (int z = -1; z <= 0; z++) for (int y = -1; y <= 0; y++) for (int x = -1; x <= 0; x++) {
      vec3 cell = base + vec3(float(x), float(y), float(z));
      vec3 jit = vec3(hash31(cell), hash31(cell + 11.3), hash31(cell + 27.9)) * 0.80 + 0.10;
      vec3 r = cell + jit - p;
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
    vec3 base = floor(p + 0.5);
    float dMin = 1.0;
    for (int z = -1; z <= 0; z++) for (int y = -1; y <= 0; y++) for (int x = -1; x <= 0; x++) {
      vec3 cell = base + vec3(float(x), float(y), float(z));
      vec3 jit = vec3(hash31(cell), hash31(cell + 11.3), hash31(cell + 27.9)) * 0.78 + 0.11;
      vec3 r = cell + jit - p;
      dMin = min(dMin, dot(r, r));
    }
    return clamp(1.0 - sqrt(dMin) * 1.18, 0.0, 1.0);
  }
  void main() {
    if (uShadowPass == 1) { outColor = vec4(0.016, 0.018, 0.022, 0.58); return; }
    float matId = vMatData.x, p1 = vMatData.y, p2 = vMatData.z;
    float camDist = length(uCamPos - vWorldPos);
    float fineDetailKeep = 1.0 - 0.55 * smoothstep(9.0, 24.0, camDist);

    // Material & Distance-LOD Gated 3D Voronoi (skips expensive cellular loops on teeth/mouth/eyes & distant sub-pixel grain!)
    float bigEdge = 0.25, fineEdge = 0.25;
    vec4 vBig = vec4(0.5, 0.0, 0.0, 0.0);
    vec4 vFine = vec4(0.5, 0.0, 0.0, 0.0);
    if (matId < 1.5) {
      vec3 barkCoord = vec3(vRestPos.x * 24.0, vRestPos.y * 16.5, vRestPos.z * 24.0)
                     + vec3(sin(vRestPos.y * 9.5 + vRestPos.z * 6.5), 0.0, cos(vRestPos.y * 9.0 - vRestPos.x * 6.5)) * 0.28;
      vBig = voronoi3D(barkCoord, bigEdge);
    }
    if (matId < 2.5 || uFreezeLevel > 0.01) {
      #ifdef MOBILE_GPU
      vec3 fp = vRestPos * 54.0;
      float fg = 0.5 + 0.5 * sin(fp.x * 1.7 + cos(fp.y * 1.9)) * cos(fp.z * 1.7 - sin(fp.y * 1.5));
      fineEdge = 0.06 + 0.14 * fg;
      vFine = vec4(fg, 0.0, 0.0, 0.0);
      #else
      if (camDist < 12.5) {
        vFine = voronoi3D(vRestPos * 54.0, fineEdge);
      } else {
        vec3 fp = vRestPos * 54.0;
        float fg = 0.5 + 0.5 * sin(fp.x * 1.7 + cos(fp.y * 1.9)) * cos(fp.z * 1.7 - sin(fp.y * 1.5));
        fineEdge = 0.06 + 0.14 * fg;
        vFine = vec4(fg, 0.0, 0.0, 0.0);
      }
      #endif
    }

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
        if (p2 > 1.18) crown = mix(crown, vec3(0.168, 0.158, 0.134), clamp((p2 - 1.18) * 2.6, 0.0, 0.72));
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
      vec3 eyeCol = mix(vec3(0.95, 0.62, 0.09), vec3(0.025, 0.020, 0.016), smoothstep(0.50, 0.70, er));
      float slitDist = length(vec2(euv.x * 1.45, euv.y * 0.88));
      float pm = 1.0 - smoothstep(0.18, 0.25, slitDist);
      eyeCol = mix(eyeCol, vec3(0.008, 0.008, 0.010), pm);
      // Heavy upper-brow shadow hood across top of eyeball for menacing Minus-One glare!
      eyeCol *= mix(1.0, 0.26, smoothstep(0.14, 0.56, euv.y));
      albedo = eyeCol;
      emissive = mix(eyeCol * 0.42, vec3(0.5, 0.92, 1.8), clamp(uDorsalIntensity * 0.85 + uBeamPower, 0.0, 1.0));
    }

    float wetMask = (uStudioMode == 1) ? 0.0 : smoothstep(-0.35, -0.62, vWorldPos.y);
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

    // Unified Dark War-Smoke Fog (disabled in Clean Studio Showcase Mode!)
    if (uStudioMode == 0) {
      float sootPlume = smoothstep(0.28, 0.90, sin(vWorldPos.x * 0.18 - uTime * 0.15) * cos(vWorldPos.z * 0.16 + uTime * 0.11));
      vec3 fogCol = mix(vec3(0.16, 0.175, 0.185), vec3(0.055, 0.060, 0.066), sootPlume * 0.55);
      float fogAmt = clamp((1.0 - exp(-max(0.0, camDist - 15.0) * 0.024)) * 0.78, 0.0, 0.50);
      color = mix(color, fogCol, fogAmt);
    }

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
  uniform int uStudioMode;
  uniform vec3 uMuzzle0;
  uniform vec3 uMuzzle1;
  uniform vec3 uMuzzle2;
  out vec4 outColor;

  float hash31(vec3 p) {
    p = fract(p * 0.3183099 + 0.1); p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  vec4 voronoi3D(vec3 p, out float outEdge) {
    vec3 base = floor(p + 0.5);
    float d1 = 8.0, d2 = 8.0;
    vec3 r1 = vec3(0.0), r2 = vec3(0.0);
    for (int z = -1; z <= 0; z++) for (int y = -1; y <= 0; y++) for (int x = -1; x <= 0; x++) {
      vec3 cell = base + vec3(float(x), float(y), float(z));
      vec3 jit = vec3(hash31(cell), hash31(cell + 11.3), hash31(cell + 27.9)) * 0.80 + 0.10;
      vec3 r = cell + jit - p;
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

    // Material-Gated & Distance-LOD 8-Tap 3D Voronoi (~9x faster on mobile GPUs while keeping crisp scales!)
    float bigEdge = 0.25, fineEdge = 0.25, leatherEdge = 0.25;
    vec4 vBig = vec4(0.5, 0.0, 0.0, 0.0);
    vec4 vFine = vec4(0.5, 0.0, 0.0, 0.0);
    vec4 vLeather = vec4(0.5, 0.0, 0.0, 0.0);

    bool isWing = (matId > 1.5 && matId < 2.5);
    bool isHorn = (matId > 2.5 && matId < 3.5 && p2 < 0.5);
    if (isWing) {
      #ifdef MOBILE_GPU
      // Fast zero-Voronoi veined dragon-leather texture on Ghidorah's giant 9.2m wings (cuts mobile GPU fillrate ~70%!)
      vec3 wp = vRestPos * 14.0;
      float wv = 0.5 + 0.5 * sin(wp.x * 1.4 + cos(wp.y * 1.9 + wp.z * 1.2)) * cos(wp.y * 1.6 - sin(wp.x * 1.3));
      float wv2 = 0.5 + 0.5 * sin(wp.x * 3.1 - wp.y * 2.7 + wv * 1.8);
      leatherEdge = 0.03 + 0.15 * wv;
      vLeather = vec4(mix(wv, wv2, 0.42), (wv - 0.5) * 0.5, (wv2 - 0.5) * 0.5, 0.0);
      #else
      vLeather = voronoi3D(vRestPos * 15.0, leatherEdge);
      #endif
    } else if (matId < 1.5 || isHorn) {
      vBig = voronoi3D(vRestPos * 26.0, bigEdge);
    }
    if (matId < 2.5 || isHorn || uFreezeLevel > 0.01) {
      #ifdef MOBILE_GPU
      vec3 fp = vRestPos * 58.0;
      float fg = 0.5 + 0.5 * sin(fp.x * 1.7 + cos(fp.y * 1.9)) * cos(fp.z * 1.7 - sin(fp.y * 1.5));
      fineEdge = 0.06 + 0.14 * fg;
      vFine = vec4(fg, 0.0, 0.0, 0.0);
      #else
      if (camDist < 12.0) {
        vFine = voronoi3D(vRestPos * 58.0, fineEdge);
      } else {
        vec3 fp = vRestPos * 58.0;
        float fg = 0.5 + 0.5 * sin(fp.x * 1.7 + cos(fp.y * 1.9)) * cos(fp.z * 1.7 - sin(fp.y * 1.5));
        fineEdge = 0.06 + 0.14 * fg;
        vFine = vec4(fg, 0.0, 0.0, 0.0);
      }
      #endif
    }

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

    float wetMask = (uStudioMode == 1) ? 0.0 : smoothstep(-0.35, -0.62, vWorldPos.y);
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

    // Unified Dark War-Smoke Fog (disabled in Clean Studio Showcase Mode!)
    if (uStudioMode == 0) {
      float sootPlume = smoothstep(0.28, 0.90, sin(vWorldPos.x * 0.18 - uTime * 0.15) * cos(vWorldPos.z * 0.16 + uTime * 0.11));
      vec3 fogCol = mix(vec3(0.16, 0.175, 0.185), vec3(0.055, 0.060, 0.066), sootPlume * 0.55);
      float fogAmt = clamp((1.0 - exp(-max(0.0, camDist - 15.0) * 0.024)) * 0.78, 0.0, 0.50);
      color = mix(color, fogCol, fogAmt);
    }

    color = (color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14);
    outColor = vec4(pow(clamp(color, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }`;

  // 3b. Mothra Larva 16-Bone Skinned Shader (Chestnut Chitin + Smooth Craters + Silk Armor Sheen + Shadow Pass)
  const ML_VS = `#version 300 es
  precision highp float;
  precision highp int;
  layout(location = 0) in vec3 aPosition;
  layout(location = 1) in vec3 aNormal;
  layout(location = 2) in vec3 aMatData;
  layout(location = 3) in vec4 aJoints;
  layout(location = 4) in vec4 aWeights;
  uniform mat4 uViewProj;
  uniform mat4 uBones[16];
  uniform int uShadowPass;
  uniform float uShadowY;
  uniform vec3 uSunDir;
  out vec3 vWorldPos;
  out vec3 vWorldNormal;
  out vec3 vRestPos;
  out vec3 vMatData;
  out mat3 vSkinRot;
  void main() {
    int j0 = int(aJoints.x + 0.5), j1 = int(aJoints.y + 0.5);
    mat4 sm = uBones[j0] * aWeights.x + uBones[j1] * aWeights.y;
    vec4 wp = sm * vec4(aPosition, 1.0);
    if (uShadowPass == 1) {
      float t = max(0.0, wp.y - uShadowY) / max(0.28, uSunDir.y);
      vec3 sp = wp.xyz - uSunDir * t;
      sp.y = uShadowY;
      gl_Position = uViewProj * vec4(sp, 1.0);
      vWorldPos = sp; vWorldNormal = vec3(0.0, 1.0, 0.0); vRestPos = aPosition; vMatData = aMatData; vSkinRot = mat3(1.0);
      return;
    }
    vSkinRot = mat3(sm);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(vSkinRot * aNormal);
    vRestPos = aPosition;
    vMatData = aMatData;
    gl_Position = uViewProj * wp;
  }`;

  const ML_FS = `#version 300 es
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
  uniform float uSilkPower;
  uniform float uSilkArmorGlow;
  uniform float uHitFlash;
  uniform float uFreezeLevel;
  uniform int uStudioMode;
  out vec4 outColor;

  float hash31(vec3 p) {
    p = fract(p * 0.3183099 + 0.1); p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise3(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash31(i + vec3(0,0,0)), n100 = hash31(i + vec3(1,0,0));
    float n010 = hash31(i + vec3(0,1,0)), n110 = hash31(i + vec3(1,1,0));
    float n001 = hash31(i + vec3(0,0,1)), n101 = hash31(i + vec3(1,0,1));
    float n011 = hash31(i + vec3(0,1,1)), n111 = hash31(i + vec3(1,1,1));
    return mix(mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
               mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y), f.z);
  }
  float fbm3(vec3 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 2; i++) {
      v += a * noise3(p);
      p = p * 2.13 + vec3(1.7, 3.1, 2.3);
      a *= 0.5;
    }
    return v;
  }
  float dotSpot(vec2 p, vec2 c, float r) {
    return 1.0 - smoothstep(r * 0.55, r, length(p - c));
  }

  void main() {
    if (uShadowPass == 1) {
      outColor = vec4(0.03, 0.03, 0.04, uStudioMode == 1 ? 0.34 : 0.50);
      return;
    }
    float matId = vMatData.x, p1 = vMatData.y, ao = vMatData.z;
    vec3 geomN = normalize(gl_FrontFacing ? vWorldNormal : -vWorldNormal);
    vec3 N = geomN;
  #ifdef MOBILE_GPU
    // Zero-hash mobile fast path (saves 16+ 3D hash lookups per pixel on phone GPUs!)
    float grain = 0.5 + 0.5 * sin(vRestPos.x * 22.0 + vRestPos.z * 19.0) * cos(vRestPos.y * 27.0);
    float microStriation = sin(vRestPos.y * 54.0 + grain * 3.2) * 0.5 + 0.5;
  #else
    float grain = fbm3(vRestPos * 19.0);
    float microStriation = sin(vRestPos.y * 56.0 + grain * 4.2) * 0.5 + 0.5;
  #endif
  #ifndef MOBILE_GPU
    if (matId < 1.5 || matId > 3.5) {
      float eps = 0.015;
      float gx = noise3((vRestPos + vec3(eps,0,0)) * 28.0) - noise3((vRestPos - vec3(eps,0,0)) * 28.0);
      float gy = noise3((vRestPos + vec3(0,eps,0)) * 28.0) - noise3((vRestPos - vec3(0,eps,0)) * 28.0);
      float gz = noise3((vRestPos + vec3(0,0,eps)) * 28.0) - noise3((vRestPos - vec3(0,0,eps)) * 28.0);
      vec3 gWorld = vSkinRot * vec3(gx, gy, gz);
      gWorld -= geomN * dot(gWorld, geomN);
      N = normalize(geomN + gWorld * (matId < 0.5 ? 0.13 : 0.08));
    } else if (matId > 1.5 && matId < 2.5) {
      float isMandible = step(0.0, vRestPos.z);
      float ribCoord = mix(vRestPos.z * 78.0 + vRestPos.y * 42.0, vRestPos.y * 165.0, isMandible);
      vec3 gWorld = vSkinRot * vec3(0.0, cos(ribCoord) * 0.25, 0.0);
      gWorld -= geomN * dot(gWorld, geomN);
      N = normalize(geomN + gWorld);
    }
  #endif

    vec3 albedo = vec3(0.18, 0.085, 0.050);
    float specPower = 18.0;
    float specScale = 0.16;
    vec3 emissive = vec3(0.0);

    if (matId < 0.5) {
      vec3 lightBrown  = vec3(0.245, 0.118, 0.068);
      vec3 midBrown    = vec3(0.128, 0.056, 0.032);
      vec3 creaseDark  = vec3(0.011, 0.005, 0.003);
      vec3 socketUmber = vec3(0.026, 0.011, 0.007);
      float skinVar = mix(0.86, 1.12, grain * 0.65 + microStriation * 0.35);
      vec3 baseCol = mix(midBrown, lightBrown, smoothstep(0.10, 0.88, clamp(vRestPos.y / 0.92, 0.0, 1.0) * 0.72 + grain * 0.28)) * skinVar;
      float creaseMix = smoothstep(0.12, 0.78, ao);
      albedo = mix(creaseDark, baseCol, creaseMix);
      if (vRestPos.z > 1.50) {
        float ax = abs(vRestPos.x);
        float dC = length(vec2(vRestPos.x / 0.145, (vRestPos.z - 1.84) / 0.120));
        float dS = length(vec2((ax - 0.235) / 0.092, (vRestPos.z - 1.90) / 0.086));
        float craterMask = max(1.0 - smoothstep(0.45, 1.04, dC), 1.0 - smoothstep(0.45, 1.04, dS)) * smoothstep(0.42, 0.62, vRestPos.y);
        float eU = (vRestPos.z - 1.94) * 0.86 + (vRestPos.y - 0.365) * 0.50;
        float eV = -(vRestPos.z - 1.94) * 0.50 + (vRestPos.y - 0.365) * 0.86;
        float eyeDist = length(vec2(eU / 0.155, eV / 0.125));
        float eyeMask = (1.0 - smoothstep(0.42, 1.04, eyeDist)) * smoothstep(0.12, 0.22, ax) * smoothstep(0.10, 0.20, vRestPos.y);
        float smoothSocket = clamp(max(max(craterMask, eyeMask), p1 * 0.65), 0.0, 1.0);
        albedo = mix(albedo, socketUmber * (0.85 + 0.25 * grain), smoothSocket * 0.90);
        if (vRestPos.y > 0.50 && vRestPos.z > 1.54 && vRestPos.z < 1.98) {
          vec2 fp = vec2(ax, vRestPos.z);
          float fr = 0.0;
          fr = max(fr, dotSpot(fp, vec2(0.16, 1.66), 0.024));
          fr = max(fr, dotSpot(fp, vec2(0.24, 1.71), 0.020));
          fr = max(fr, dotSpot(fp, vec2(0.08, 1.62), 0.017));
          fr = max(fr, dotSpot(fp, vec2(0.29, 1.77), 0.018));
          fr = max(fr, dotSpot(fp, vec2(0.19, 1.75), 0.015));
          fr = max(fr, dotSpot(fp, vec2(0.05, 1.70), 0.013));
          fr = max(fr, dotSpot(fp, vec2(0.32, 1.68), 0.015));
          albedo = mix(albedo, vec3(0.022, 0.010, 0.006), fr * 0.82 * (1.0 - craterMask));
        }
      }
      specPower = 16.0;
      specScale = mix(0.04, 0.16, creaseMix);
    } else if (matId < 2.5) {
      float isMandible = step(0.0, vRestPos.z);
      float ribCoord = mix(vRestPos.z * 78.0 + vRestPos.y * 42.0, vRestPos.y * 165.0, isMandible);
      float ribShade = 0.5 + 0.5 * sin(ribCoord);
      float centerSeam = isMandible * exp(-pow(vRestPos.x / 0.013, 2.0));
      albedo = mix(vec3(0.005, 0.005, 0.006), vec3(0.024, 0.022, 0.022), ribShade * 0.72) * (1.0 - 0.65 * centerSeam) * ao;
      specPower = 96.0;
      specScale = 0.85;
    } else if (matId < 3.5) {
      vec3 V = normalize(uCamPos - vWorldPos);
      float ndv = abs(dot(N, V));
      albedo = mix(vec3(0.012, 0.030, 0.050), mix(vec3(0.08, 0.48, 0.78), vec3(0.55, 0.94, 1.00), smoothstep(0.38, 0.88, ndv)), smoothstep(0.18, 0.42, ndv));
      emissive = vec3(0.24, 0.72, 0.98) * (0.85 + 0.65 * uSilkPower) * smoothstep(0.26, 0.88, ndv);
      specPower = 180.0;
      specScale = 1.60;
    } else {
      albedo = mix(vec3(0.085, 0.038, 0.022), vec3(0.215, 0.102, 0.058), smoothstep(0.18, 0.90, grain * 0.45 + ao * 0.55)) * mix(0.95, 1.06, p1);
      specPower = 20.0;
      specScale = 0.16;
    }

    // E Skill: 10-Second Shimmering White Silk Armor Strands (+30% DEF visual coating!)
    if (uSilkArmorGlow > 0.02 && matId < 2.5) {
      float band1 = pow(0.5 + 0.5 * sin(vRestPos.z * 26.0 + vRestPos.y * 18.0 + sin(vRestPos.x * 12.0)), 6.0);
      float band2 = pow(0.5 + 0.5 * sin(vRestPos.z * 22.0 - vRestPos.y * 20.0 + 1.8), 6.0);
      float silkWeb = clamp(max(band1, band2) * 1.15, 0.0, 1.0) * uSilkArmorGlow;
      albedo = mix(albedo, vec3(0.76, 0.80, 0.86), silkWeb * 0.78);
      emissive += vec3(0.16, 0.20, 0.24) * (silkWeb * 0.65 + uSilkArmorGlow * 0.12);
      specScale = max(specScale, 0.45 * uSilkArmorGlow);
    }

    vec3 V = normalize(uCamPos - vWorldPos);
    vec3 L = normalize(uSunDir);
    vec3 H = normalize(L + V);
    float diff = max(dot(N, L), 0.0);
    float wrapDiff = clamp((dot(N, L) + 0.28) / 1.28, 0.0, 1.0);
    float spec = pow(max(dot(N, H), 0.0), specPower) * specScale;
    float hemi = 0.5 + 0.5 * N.y;
    vec3 amb = (uStudioMode == 1
      ? mix(vec3(0.14, 0.12, 0.11), vec3(0.38, 0.39, 0.41), hemi)
      : mix(vec3(0.12, 0.11, 0.11), vec3(0.30, 0.32, 0.35), hemi)) * (0.38 + 0.62 * ao);
    float fres = pow(1.0 - max(dot(N, V), 0.0), 3.2);
    vec3 col = albedo * (amb + vec3(1.10, 1.03, 0.96) * (diff * 0.82 + wrapDiff * 0.22))
             + vec3(1.0, 0.97, 0.94) * spec * (0.35 + 0.65 * ao)
             + vec3(0.32, 0.30, 0.28) * fres * 0.18 * ao + emissive;

    if (uFreezeLevel > 0.01) {
      vec3 iceCol = mix(vec3(0.42, 0.78, 0.98), vec3(0.84, 0.96, 1.0), fres);
      col = mix(col, iceCol, uFreezeLevel * 0.65) + vec3(0.14, 0.35, 0.52) * fres * uFreezeLevel;
    }
    col = mix(col, vec3(1.35, 1.28, 1.22), clamp(uHitFlash * 0.42, 0.0, 0.55));
    if (uStudioMode == 0) {
      float dCam = length(uCamPos - vWorldPos);
      float fog = clamp(1.0 - exp(-dCam * 0.0085), 0.0, 0.55);
      col = mix(col, vec3(0.34, 0.36, 0.38), fog);
    }
    col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
    outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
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
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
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

  // 5. Realistic Procedural Ocean Shader (12-Wave Gerstner + FBM + tanh Crest Compression,
  //    5-Layer Domain-Warped Micro-Normals, Schlick Fresnel, SSS, Triple-Lobe Specular & Anisotropic Honeycomb Foam!)
  const WATER_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 aPosition;
  uniform mat4 uViewProj;
  uniform float uTime;
  uniform vec4 uRipples[4];
  out vec3 vWorldPos;
  out vec3 vGeomNormal;
  out float vWaveHeight;

  const float PI = 3.14159265;
  const float GRAVITY = 9.8;

  float hash21(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
               mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float vfbm(vec2 p) {
    float v = 0.0, a = 0.5;
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    for (int i = 0; i < 3; i++) {
      v += a * vnoise(p);
      p = rot * p * 2.02 + vec2(17.1, 31.7);
      a *= 0.5;
    }
    return v;
  }

  vec3 gerstnerWave(vec4 wave, vec3 p, inout vec3 tangent, inout vec3 binormal) {
    float steepness = wave.z;
    float wavelength = wave.w;
    float k = 2.0 * PI / wavelength;
    float c = sqrt(GRAVITY / k) * 0.42;
    vec2 d = normalize(wave.xy);
    float f = k * (dot(d, p.xz) - c * uTime);
    float a = steepness / k;

    float sf = sin(f), cf = cos(f);
    tangent += vec3(
      -d.x * d.x * (steepness * sf),
      d.x * (steepness * cf),
      -d.x * d.y * (steepness * sf)
    );
    binormal += vec3(
      -d.x * d.y * (steepness * sf),
      d.y * (steepness * cf),
      -d.y * d.y * (steepness * sf)
    );
    return vec3(d.x * (a * cf), a * sf, d.y * (a * cf));
  }

  void main() {
    vec3 p = aPosition;
    vec3 tangent = vec3(1.0, 0.0, 0.0);
    vec3 binormal = vec3(0.0, 0.0, 1.0);
    vec3 disp = vec3(0.0);

    // 12 Multi-Directional Gerstner Waves (Large Swells + Cross-Swells + Medium-Short Crests)
    disp += gerstnerWave(vec4( 0.85,  0.35, 0.085, 11.5), p, tangent, binormal);
    disp += gerstnerWave(vec4( 0.65, -0.55, 0.072,  8.8), p, tangent, binormal);
    disp += gerstnerWave(vec4(-0.32,  0.90, 0.062,  7.2), p, tangent, binormal);
    disp += gerstnerWave(vec4( 0.92, -0.22, 0.056,  5.6), p, tangent, binormal);

    disp += gerstnerWave(vec4(-0.68, -0.52, 0.050,  4.4), p, tangent, binormal);
    disp += gerstnerWave(vec4( 0.42,  0.84, 0.046,  3.7), p, tangent, binormal);
    disp += gerstnerWave(vec4(-0.88,  0.30, 0.042,  3.1), p, tangent, binormal);
    disp += gerstnerWave(vec4( 0.25, -0.94, 0.038,  2.6), p, tangent, binormal);

    disp += gerstnerWave(vec4( 0.78,  0.60, 0.034,  2.1), p, tangent, binormal);
    disp += gerstnerWave(vec4(-0.48,  0.76, 0.030,  1.75), p, tangent, binormal);
    disp += gerstnerWave(vec4( 0.54, -0.74, 0.026,  1.45), p, tangent, binormal);
    disp += gerstnerWave(vec4(-0.76, -0.42, 0.022,  1.20), p, tangent, binormal);

    // Organic FBM height & lateral perturbation to break periodic symmetry
    float hNoise = (vfbm(p.xz * 0.22 + vec2(uTime * 0.32, uTime * 0.21)) - 0.5) * 0.14;
    float xNoise = (vfbm(p.xz * 0.16 + vec2(-uTime * 0.14, uTime * 0.10)) - 0.5) * 0.08;
    float zNoise = (vfbm(p.xz * 0.16 + vec2(4.7, 6.1) + vec2(uTime * 0.11, -uTime * 0.13)) - 0.5) * 0.08;
    disp.y += hNoise;
    disp.x += xNoise;
    disp.z += zNoise;

    // Dynamic Impact & Splash Concentric Ocean Swell Ripples (up to 4 simultaneous rings!)
    for (int r = 0; r < 4; r++) {
      vec4 rp = uRipples[r];
      if (rp.w > 0.01) {
        vec2 dv = p.xz - rp.xy;
        float dist = length(dv);
        float front = rp.z * 5.2;
        float env = exp(-abs(dist - front) * 0.85) * exp(-rp.z * 1.10) * rp.w;
        float phase = (dist - front) * 3.8;
        float amp = 0.24 * env;
        disp.y += sin(phase) * amp;
        vec2 dir2 = dv / (dist + 0.001);
        float slope = cos(phase) * 3.8 * amp;
        tangent.y += dir2.x * slope;
        binormal.y += dir2.y * slope;
      }
    }

    // Soft tanh crest compression prevents unnatural jagged vertex spikes
    float softFactor = 0.28;
    disp.y = tanh(disp.y / softFactor) * softFactor;

    p += disp;
    vWorldPos = p;
    vGeomNormal = normalize(cross(binormal, tangent));
    vWaveHeight = disp.y;
    gl_Position = uViewProj * vec4(p, 1.0);
  }`;

  const WATER_FS = `#version 300 es
  precision highp float;
  in vec3 vWorldPos;
  in vec3 vGeomNormal;
  in float vWaveHeight;
  uniform vec3 uCamPos;
  uniform vec3 uSunDir;
  uniform float uTime;
  uniform vec3 uGzPos;
  uniform vec2 uGzVel;
  uniform vec3 uKgPos;
  uniform vec2 uKgVel;
  uniform vec4 uRipples[4];
  uniform float uGzBeamPwr;
  uniform vec3 uGzHit;
  uniform float uKgBeamPwr;
  uniform vec3 uKgHit0;
  out vec4 outColor;

  float hash21(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float noise2(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
               mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float snoise(vec2 p) {
    return noise2(p) * 2.0 - 1.0;
  }
  float fbm2(vec2 p) {
    float v = 0.0, a = 0.5;
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    #ifdef MOBILE_GPU
    for (int i = 0; i < 2; i++) {
    #else
    for (int i = 0; i < 3; i++) {
    #endif
      v += a * snoise(p);
      p = rot * p * 2.03 + vec2(11.3, 27.9);
      a *= 0.5;
    }
    return v;
  }
  float fresnelSchlick(float cosTheta, float F0) {
    return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
  }

  void main() {
    float x = vWorldPos.x, z = vWorldPos.z;
    float coastX = 13.5 - sin(z * 0.09) * 1.8;
    float coastZ = -14.5 + cos(x * 0.08) * 1.6;
    float dBay = max(x - coastX, coastZ - z);
    if (dBay < -0.35) discard;

    float camDist = length(uCamPos - vWorldPos);
    float detailFade = 1.0 - smoothstep(14.0, 56.0, camDist);

    // Step 2: 5-Layer Domain-Warped Micro-Normal Perturbation (destroys smooth "plastic" look!)
    float wt = uTime * 0.42;
    vec2 warp = vec2(
      snoise(vWorldPos.xz * 0.24 + vec2(wt, wt * 0.70)),
      snoise(vWorldPos.xz * 0.24 + vec2(7.3 - wt * 0.55, wt * 0.82))
    ) * 0.85;

    // Layer 1: Medium wind ripples along primary wind direction
    vec2 p1 = vWorldPos.xz * 0.72 + warp * 0.38 + vec2(uTime * 0.55, uTime * 0.34);
    vec2 n1 = vec2(fbm2(p1), fbm2(p1 + vec2(19.4, 7.2))) * 0.24;

    // Layer 2: Cross-chop interference ripples
    #ifdef MOBILE_GPU
    vec2 n2 = vec2(0.0), n3 = vec2(0.0), n4 = vec2(0.0);
    #else
    vec2 p2 = vWorldPos.xz * 1.45 - warp * 0.25 + vec2(-uTime * 0.48, uTime * 0.62);
    vec2 n2 = vec2(fbm2(p2), fbm2(p2 + vec2(5.1, 13.8))) * 0.18;

    // High-frequency capillary & micro layers gated by detailFade to save mobile GPU ALU on distant horizon!
    vec2 n3 = vec2(0.0), n4 = vec2(0.0);
    if (detailFade > 0.04) {
      vec2 p3 = vWorldPos.xz * 3.10 + warp * 0.15 + vec2(uTime * 0.85, -uTime * 0.52);
      n3 = vec2(snoise(p3), snoise(p3 + vec2(31.2, 17.6))) * 0.12 * (0.35 + 0.65 * detailFade);
      if (detailFade > 0.25) {
        vec2 p4 = vWorldPos.xz * 6.80 + vec2(-uTime * 1.15, -uTime * 0.78);
        n4 = vec2(snoise(p4), snoise(p4 + vec2(12.7, 43.1))) * 0.095 * detailFade;
      }
    }
    #endif

    vec2 microSlope = n1 + n2 + n3 + n4;
    vec3 noiseNormal = normalize(vec3(microSlope.x, 1.0, microSlope.y));
    vec3 geomN = normalize(vGeomNormal);
    vec3 N = normalize(mix(geomN, noiseNormal, 0.52));

    vec3 V = normalize(uCamPos - vWorldPos);
    vec3 L = normalize(uSunDir);
    vec3 R = reflect(-V, N);
    float NdotV = max(dot(N, V), 0.001);

    // Step 3: Schlick Fresnel (F0 = 0.02 for water) + Procedural 1949 Storm-Sky Reflection + SSS!
    float fresnel = fresnelSchlick(NdotV, 0.02);

    // Depth-dependent Tokyo Bay water body color (shallow murky slate-jade -> deep storm ocean teal-navy)
    float depthFactor = smoothstep(0.0, 16.0, max(0.0, dBay));
    vec3 shallowCol = vec3(0.036, 0.088, 0.092);
    vec3 deepCol    = vec3(0.010, 0.026, 0.044);
    vec3 waterBody  = mix(shallowCol, deepCol, depthFactor);

    // Subtle Wave-Crest Subsurface Scattering (translucent sea-jade glow through thin wave peaks!)
    float sssView = pow(clamp(dot(V, -L + N * 0.45), 0.0, 1.0), 3.0);
    float crestMask = smoothstep(-0.02, 0.14, vWaveHeight);
    vec3 sssCol = vec3(0.045, 0.175, 0.165) * (0.35 + 0.65 * sssView) * crestMask * (1.0 - fresnel * 0.6);

    // Procedural Overcast 1949 Cloud-Band Reflection (matches SKY_FS atmosphere)
    float skyCloud = 0.5 + 0.5 * fbm2(R.xz / (max(0.18, abs(R.y)) + 0.25) * 1.4 + vec2(uTime * 0.03, -uTime * 0.02));
    vec3 skyHorizon = vec3(0.46, 0.49, 0.51);
    vec3 skyZenith  = vec3(0.13, 0.155, 0.18);
    vec3 envColor   = mix(skyHorizon, skyZenith, clamp(pow(max(R.y, 0.0), 0.65), 0.0, 1.0));
    envColor *= mix(0.84, 1.18, skyCloud);

    vec3 col = mix(waterBody + sssCol, envColor, clamp(fresnel * 0.92, 0.02, 0.94));

    // Triple-Lobe Specular Glint (Sharp Sun Disc + Medium Ripple Scatter + Broad Cloud-Break Glow)
    vec3 H = normalize(V + L);
    float NdotH = max(dot(N, H), 0.0);
    float specSharp  = pow(NdotH, 512.0) * 3.4;
    float specMedium = pow(NdotH, 128.0) * 0.58;
    float specBroad  = pow(NdotH,  32.0) * 0.14;
    vec3 sunGlintCol = vec3(0.76, 0.80, 0.83);
    col += sunGlintCol * (specSharp + specMedium + specBroad) * (0.45 + 0.55 * detailFade);

    // Step 4: Anisotropic Wind-Stretched + Cellular Honeycomb Whitecap & Shoreline Foam!
    vec2 windDir = normalize(vec2(0.85, 0.35));
    vec2 windPerp = vec2(-windDir.y, windDir.x);
    vec2 stretchA = vec2(dot(vWorldPos.xz, windDir) * 0.24, dot(vWorldPos.xz, windPerp) * 1.05);
    float windStreak = smoothstep(0.08, 0.72, fbm2(stretchA + vec2(uTime * 0.16, uTime * 0.06)) * 0.5 + 0.5);

    // 2-Layer Cellular Honeycomb Webbing (gives foam lacy, breathable ocean bubbles instead of solid paint!)
    float cell1 = 1.0 - abs(snoise(vWorldPos.xz * 2.1 + warp * 0.25 + vec2(uTime * 0.22, -uTime * 0.14)));
    float cell2 = 1.0 - abs(snoise(vWorldPos.xz * 4.4 + vec2(5.3 - uTime * 0.30, uTime * 0.20)));
    float foamWeb = clamp(pow(cell1, 1.7) * 0.65 + pow(cell2, 2.0) * 0.55, 0.0, 1.0);

    // Offshore wave-crest whitecaps (peak height + steepness + wind streak * cellular web)
    float slopeSteep = 1.0 - clamp(geomN.y, 0.0, 1.0);
    float crestFoam = smoothstep(0.065, 0.165, vWaveHeight + slopeSteep * 0.42) * (0.45 + 0.55 * windStreak) * (0.35 + 0.65 * foamWeb);

    // Shoreline crashing surf bands against Ginza Seawall
    float shoreWaves = sin(max(0.0, dBay) * 4.6 - uTime * 3.2 + warp.x * 1.6);
    float shoreFoam = exp(-max(0.0, dBay) * 0.78) * smoothstep(-0.22, 0.62, shoreWaves + foamWeb * 0.58) * (0.48 + 0.52 * foamWeb);

    vec3 foamCol = vec3(0.86, 0.90, 0.93) * (0.78 + 0.22 * max(dot(N, L), 0.0));
    col = mix(col, foamCol, clamp(shoreFoam * 0.88 + crestFoam * 0.76, 0.0, 0.90));

    // Kaiju Wading Lacy Churning Foam Collar + Directional V-Shaped Kelvin Bow Wake!
    vec2 gRel = vWorldPos.xz - uGzPos.xz;
    float dGz = length(gRel);
    if (uGzPos.y < -0.15 && dGz < 7.2) {
      float gzSpd = length(uGzVel);
      float collar = exp(-max(0.0, dGz - 1.18) * 1.35) * (0.58 + 0.42 * foamWeb);
      float churn = (0.5 + 0.5 * sin(dGz * 7.2 - uTime * 7.4 + warp.x * 2.2)) * exp(-max(0.0, dGz - 0.9) * 0.55) * (0.55 + 0.45 * foamWeb);
      float bowWake = 0.0;
      if (gzSpd > 0.22) {
        vec2 fwd = uGzVel / gzSpd;
        vec2 rgt = vec2(-fwd.y, fwd.x);
        float along = dot(gRel, fwd);
        float side = abs(dot(gRel, rgt));
        // V-shaped Kelvin wake arms trailing behind moving kaiju + frothy bow surge at front chest!
        float vArm = exp(-pow((side - (0.85 - along * 0.52)), 2.0) * 1.8) * smoothstep(0.6, -0.4, along) * smoothstep(-6.5, -1.0, along);
        float bowFront = exp(-pow(along - 1.15, 2.0) * 1.6) * exp(-side * side * 0.55);
        bowWake = (vArm * 0.85 + bowFront * 0.95) * clamp(gzSpd * 0.45, 0.25, 1.0) * (0.48 + 0.52 * foamWeb);
      }
      col = mix(col, foamCol * 1.06, clamp(collar * 0.90 + churn * 0.48 + bowWake * 0.82, 0.0, 0.94));
    }
    vec2 kRel = vWorldPos.xz - uKgPos.xz;
    float dKg = length(kRel);
    if (uKgPos.y < 1.8 && dKg < 7.6) {
      float subFactor = uKgPos.y < -0.15 ? 1.0 : clamp(1.0 - (uKgPos.y + 0.15) * 0.45, 0.25, 0.85);
      float kgSpd = length(uKgVel);
      float collar = exp(-max(0.0, dKg - 1.30) * 1.30) * (0.55 + 0.45 * foamWeb) * subFactor;
      float ring = (0.5 + 0.5 * sin(dKg * 6.0 - uTime * 7.6)) * exp(-dKg * 0.42) * (0.58 + 0.42 * foamWeb) * subFactor;
      float bowWake = 0.0;
      if (kgSpd > 0.25) {
        vec2 fwd = uKgVel / kgSpd;
        vec2 rgt = vec2(-fwd.y, fwd.x);
        float along = dot(kRel, fwd);
        float side = abs(dot(kRel, rgt));
        float vArm = exp(-pow((side - (1.0 - along * 0.48)), 2.0) * 1.6) * smoothstep(0.8, -0.5, along) * smoothstep(-7.0, -1.0, along);
        bowWake = vArm * clamp(kgSpd * 0.35, 0.25, 1.0) * (0.45 + 0.55 * foamWeb) * subFactor;
      }
      col = mix(col, foamCol * 1.05, clamp(collar * 0.86 + ring * 0.46 + bowWake * 0.78, 0.0, 0.92));
    }

    // Dynamic Expanding Splash & Beam-Impact Whitewater Foam Rings (uRipples[4])!
    for (int r = 0; r < 4; r++) {
      vec4 rp = uRipples[r];
      if (rp.w > 0.01) {
        float rd = length(vWorldPos.xz - rp.xy);
        float front = rp.z * 5.2;
        float crest = exp(-pow((rd - front) / (0.65 + rp.z * 0.32), 2.0));
        float innerFoam = exp(-rd * 0.65) * exp(-rp.z * 1.85) * 0.85;
        float ringF = (crest * 0.95 + innerFoam) * exp(-rp.z * 0.92) * rp.w * (0.52 + 0.48 * foamWeb);
        col = mix(col, foamCol * 1.12, clamp(ringF, 0.0, 0.92));
      }
    }

    // Beam impact sea glow (Atomic Breath cyan & Gravity Beam gold!)
    if (uGzBeamPwr > 0.01) {
      float d = length(uGzHit.xz - vWorldPos.xz);
      col += vec3(0.15, 0.78, 1.65) * (uGzBeamPwr * 2.4 / (1.0 + d * d * 0.24));
    }
    if (uKgBeamPwr > 0.01) {
      float d = length(uKgHit0.xz - vWorldPos.xz);
      col += vec3(1.45, 1.02, 0.22) * (uKgBeamPwr * 2.1 / (1.0 + d * d * 0.24));
    }

    // Step 5: Seamless 1949 Atmospheric Horizon Fog & ACES Filmic Tone Mapping
    float alpha = mix(0.82, 0.97, clamp(depthFactor * 0.72 + fresnel * 0.55, 0.0, 1.0));
    float fogAmt = clamp(1.0 - exp(-max(0.0, camDist - 8.5) * 0.030), 0.0, 0.90);
    col = mix(col, vec3(0.20, 0.215, 0.225), fogAmt);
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
    } else if (mode > 13.5 && mode < 15.5) {
      // Gentle organic ribbon ripple along Mothra's braided silk stream
      float z = aUVMode.y;
      float env = sin(clamp(z, 0.0, 1.0) * 3.14159);
      pos.x += sin(z * 16.0 - uTime * 28.0 + uSeed) * 0.055 * env;
      pos.y += cos(z * 14.0 - uTime * 24.0 + uSeed * 1.4) * 0.045 * env;
    } else if (mode > 16.5) {
      // Organic struggling tension bulges on the 3D woven silk cocoon shell!
      float h = aUVMode.y;
      float ang = aUVMode.x * 6.28318;
      float throb = sin(uTime * 22.0 + h * 9.0 + ang * 2.0) * 0.045 + cos(uTime * 15.0 - ang * 3.0) * 0.032;
      float env = sin(clamp(h, 0.0, 1.0) * 3.14159);
      pos.xz *= (1.0 + throb * env);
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
    } else if (mode < 13.5) {
      // 13: Electric-Blue Gravity Lightning Crackling Helical Aura!
      float b1 = pow(0.5 + 0.5 * sin(u * 12.566 + v * 38.0 - uTime * 64.0), 2.8);
      float b2 = pow(0.5 + 0.5 * cos(u * 18.85 - v * 30.0 - uTime * 52.0), 3.6);
      float fe = smoothstep(0.0, 0.04, v) * smoothstep(1.0, 0.86, v);
      float a = (0.32 + 0.68 * max(b1, b2)) * fe * uPower;
      vec3 col = mix(vec3(0.06, 0.48, 1.0), vec3(0.45, 0.92, 1.0), b1) * 1.75;
      outColor = vec4(col * a, a);
    } else if (mode < 14.5) {
      // 14: Mothra Larva Braided Pearly-White Multi-Strand Silk Jet & Anchor Tethers
      float twist1 = pow(0.5 + 0.5 * sin(u * 18.85 + v * 26.0 - uTime * 42.0 + uSeed), 2.2);
      float twist2 = pow(0.5 + 0.5 * sin(u * 25.13 - v * 22.0 - uTime * 36.0 + uSeed * 1.7), 3.0);
      float strands = 0.42 + 0.58 * max(twist1, twist2);
      float fe = smoothstep(0.0, 0.04, v) * smoothstep(1.0, 0.90, v);
      vec3 col = mix(vec3(0.82, 0.87, 0.94), vec3(1.0, 0.99, 0.97), max(twist1, twist2));
      float a = clamp(strands * uPower * fe, 0.0, 0.96);
      outColor = vec4(col, a);
    } else if (mode < 15.5) {
      // 15: Mothra Larva Delicate Gossamer Silk Outer Filaments
      float fil = pow(0.5 + 0.5 * sin(u * 31.41 + v * 18.0 - uTime * 38.0 + uSeed), 4.0);
      float fe = smoothstep(0.0, 0.07, v) * smoothstep(1.0, 0.82, v);
      float a = (0.14 + 0.58 * fil) * uPower * fe * 0.52;
      outColor = vec4(vec3(0.90, 0.94, 0.99), a);
    } else if (mode < 16.5) {
      // 16: Refined Organic 12-Spoke Catenary-Scalloped Spiderweb (Q Slow Skill — delicate silky threads & dew knots!)
      vec2 p = vec2(u, v) * 2.0 - 1.0;
      float r = length(p);
      if (r > 1.0) discard;
      float ang = atan(p.y, p.x) + uTime * 2.4 + uSeed;
      float sector = ang * 6.0;
      float spokeRaw = abs(sin(sector));
      float spokeWidth = mix(0.055, 0.022, r);
      float spokes = smoothstep(spokeWidth, spokeWidth * 0.25, spokeRaw) * smoothstep(1.0, 0.78, r);
      float catSag = 0.058 * pow(abs(sin(sector)), 1.55) * smoothstep(0.10, 0.45, r);
      float rWarped = r + catSag;
      float spiralFreq = 5.4;
      float ringDist = abs(fract(rWarped * spiralFreq) - 0.5) * 2.0;
      float rings = smoothstep(0.16, 0.03, ringDist) * smoothstep(0.10, 0.18, r) * smoothstep(0.94, 0.76, rWarped);
      float knots = spokes * rings * 1.4;
      float outerWisp = smoothstep(0.98, 0.72, r) * smoothstep(0.55, 0.85, r) * pow(0.5 + 0.5 * sin(ang * 12.0 + r * 14.0), 4.0) * 0.35;
      float hub = smoothstep(0.14, 0.02, r) * 0.55;
      float web = clamp(max(max(spokes * 0.92, rings * 0.88), max(hub, outerWisp)) + knots * 0.35, 0.0, 1.0);
      float a = clamp(web * uPower, 0.0, 0.96);
      if (a < 0.03) discard;
      float sheen = 0.78 + 0.22 * sin(p.x * 9.0 + p.y * 7.0 - uTime * 3.0);
      vec3 col = mix(vec3(0.76, 0.83, 0.92), vec3(1.0, 0.995, 0.98), clamp(web * sheen + knots * 0.45, 0.0, 1.0));
      outColor = vec4(col, a);
    } else {
      // 17: High-Detail Tight-Hugging Multi-Layer Woven 3D Silk Cocoon (MOBILE_GPU streamlined path!)
      vec3 fn = normalize(cross(dFdx(vLocalPos), dFdy(vLocalPos)));
      float ang = u * 6.283185;
      float w1 = pow(0.5 + 0.5 * sin(ang * 2.0 + v * 36.0 + sin(v * 8.0 + uSeed) * 1.1), 5.2);
      float w2 = pow(0.5 + 0.5 * sin(ang * 3.0 - v * 32.0 + 1.4 + cos(ang * 2.0) * 0.9), 4.8);
    #ifdef MOBILE_GPU
      float weave = clamp(w1 * 0.92 + w2 * 0.92, 0.0, 1.0);
      float microStrands = 0.5;
    #else
      float w3 = pow(0.5 + 0.5 * sin(ang * 5.0 + v * 18.0 + uSeed * 2.1), 5.6);
      float w4 = pow(0.5 + 0.5 * sin(ang * 1.0 - v * 52.0 + sin(ang * 3.0) * 0.8), 4.4);
      float microStrands = pow(0.5 + 0.5 * sin(ang * 16.0 + v * 96.0 + sin(v * 20.0) * 2.0), 3.0);
      float weave = clamp(w1 * 0.85 + w2 * 0.85 + w3 * 0.65 + w4 * 0.58 + microStrands * 0.16, 0.0, 1.0);
    #endif
      float topBotFade = smoothstep(0.0, 0.12, v) * smoothstep(1.0, 0.84, v);
      float rimWave = smoothstep(0.02, 0.14, v + 0.05 * sin(ang * 5.0 + uSeed)) * smoothstep(0.98, 0.80, v + 0.06 * cos(ang * 4.0 - uSeed));
      float baseVeil = 0.05 * topBotFade * smoothstep(0.05, 0.35, weave);
      float strandMask = smoothstep(0.22, 0.56, weave) * rimWave;
      float alpha = clamp((baseVeil + strandMask * 0.92) * uPower, 0.0, 0.96);
      if (alpha < 0.05) discard;
      vec3 sunD = normalize(vec3(-0.45, 0.75, 0.48));
      float diff = clamp(dot(fn, sunD) * 0.5 + 0.5, 0.0, 1.0);
      float ridgeSpec = pow(clamp(weave, 0.0, 1.0), 2.2) * (0.70 + 0.30 * microStrands);
      vec3 shadowSilk = vec3(0.56, 0.62, 0.70);
      vec3 litSilk    = vec3(0.96, 0.97, 0.99);
      vec3 pearlHigh  = vec3(1.00, 0.995, 0.98);
      vec3 col = mix(shadowSilk, litSilk, diff * 0.68 + ridgeSpec * 0.32);
      col = mix(col, pearlHigh, pow(ridgeSpec, 1.8) * 0.58);
      outColor = vec4(col, alpha);
    }
  }`;

  // 7. Hardware-Instanced Cinema Particle Shader (Turbulent Fireballs, Ballistic Spark Streaks, Smoke, Shockwaves & Starbursts)
  const INST_PART_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec2 aQuad;
  layout(location = 1) in vec4 aPosSize;
  layout(location = 2) in vec4 aVelMode;
  layout(location = 3) in vec4 aColor;
  uniform mat4 uViewProj;
  uniform vec3 uCamRight;
  uniform vec3 uCamUp;
  out vec2 vUV;
  out float vMode;
  out float vAge;
  out float vSeed;
  out vec4 vColor;
  void main() {
    float pMode = floor(aVelMode.w + 0.0001);
    float ageU = clamp(fract(aVelMode.w), 0.0, 0.999);
    float sz = aPosSize.w;
    vec3 center = aPosSize.xyz;
    vec3 worldPos;

    if ((pMode > 1.5 && pMode < 2.5) || pMode > 5.5) {
      // Mode 2 (Ballistic Spark Streak) & Mode 6 (Velocity-Stretched Ballistic Water Droplet Streak)!
      vec3 vel = aVelMode.xyz;
      float spd = length(vel);
      vec3 dir3 = spd > 0.05 ? (vel / spd) : uCamUp;
      float vx = dot(dir3, uCamRight);
      float vy = dot(dir3, uCamUp);
      vec2 sDir = length(vec2(vx, vy)) > 0.02 ? normalize(vec2(vx, vy)) : vec2(0.0, 1.0);
      vec2 sPerp = vec2(-sDir.y, sDir.x);
      bool isWater = (pMode > 5.5);
      float stretch = isWater ? clamp(1.25 + spd * 0.16, 1.25, 3.6) : clamp(1.6 + spd * 0.26, 1.6, 7.2);
      float widthF = isWater ? 0.44 : 0.34;
      vec3 longAxis = (uCamRight * sDir.x + uCamUp * sDir.y) * (sz * stretch);
      vec3 wideAxis = (uCamRight * sPerp.x + uCamUp * sPerp.y) * (sz * widthF);
      worldPos = center + longAxis * aQuad.y + wideAxis * aQuad.x;
      vSeed = spd;
    } else if (pMode > 4.5 && pMode < 5.5) {
      // Mode 5: Giant-Scale Foaming Water Splash Crown (~35-40% height for 50-60m kaiju scale!)
      float tilt = aVelMode.x;
      float ct = cos(tilt), st = sin(tilt);
      vec2 rq = vec2(aQuad.x * sz * 1.75, (aQuad.y + 0.28) * sz * 1.25);
      vec2 rotq = vec2(rq.x * ct - rq.y * st, rq.x * st + rq.y * ct);
      worldPos = center + uCamRight * rotq.x + uCamUp * rotq.y;
      vSeed = aVelMode.y;
    } else if (pMode > 2.5 && pMode < 3.5) {
      // Mode 3: Horizontal Ground Shockwave Ring
      worldPos = center + vec3(aQuad.x * sz * 2.0, 0.0, aQuad.y * sz * 2.0);
      vSeed = aVelMode.x;
    } else {
      // Mode 0 (Smoke/Dust), Mode 1 (Cinema Fireball), Mode 4 (Impact Starburst Flare): Rotated Camera Billboard
      float rot = aVelMode.x;
      float cr = cos(rot), sr = sin(rot);
      vec2 rq = vec2(aQuad.x * cr - aQuad.y * sr, aQuad.x * sr + aQuad.y * cr) * (sz * 2.0);
      worldPos = center + uCamRight * rq.x + uCamUp * rq.y;
      vSeed = aVelMode.y;
    }

    vUV = aQuad * 2.0; // [-1, +1]
    vMode = pMode;
    vAge = ageU;
    vColor = aColor;
    gl_Position = uViewProj * vec4(worldPos, 1.0);
  }`;

  const INST_PART_FS = `#version 300 es
  precision highp float;
  in vec2 vUV;
  in float vMode;
  in float vAge;
  in float vSeed;
  in vec4 vColor;
  uniform float uTime;
  out vec4 outColor;
  void main() {
    float r2 = dot(vUV, vUV);
    if (vMode < 0.5) {
      // Mode 0: Organic Ragged Smoke / Concrete Dust / Steam Billow
      float ang = atan(vUV.y, vUV.x);
      float rag = 0.88 + 0.12 * sin(ang * 5.0 + vSeed * 6.28) * cos(ang * 3.0 - vAge * 4.0);
      float rr = r2 / (rag * rag);
      if (rr > 1.0) discard;
      float puffShade = 0.86 + 0.14 * (vUV.y * 0.5 + 0.5);
      outColor = vec4(vColor.rgb * puffShade, vColor.a * pow(1.0 - rr, 1.55));
    } else if (vMode < 1.5) {
      // Mode 1: Hollywood / Minus-One Rolling Cauliflower Blackbody Fireball -> Soot Plume!
      float ang = atan(vUV.y, vUV.x);
      float s1 = vSeed * 19.3, s2 = vSeed * 31.7;
      vec2 q = vUV * 2.4 + vec2(s1, s2);
      float turb1 = 0.5 + 0.5 * sin(q.x * 1.9 + cos(q.y * 2.1 - uTime * 3.8));
      float turb2 = 0.5 + 0.5 * cos(q.y * 3.3 - sin(q.x * 3.1 + uTime * 5.2));
      float billow = turb1 * 0.62 + turb2 * 0.38;
      // Asymmetric prime-harmonic cauliflower lobes (zero regular star/flower petals!)
      float rimLobe = 0.86
        + 0.08 * sin(ang * 2.0 + s1)
        + 0.07 * cos(ang * 3.0 - s2 + turb1 * 1.6)
        + 0.04 * sin(ang * 5.0 + s1 * 1.7 - uTime * 3.0);
      float r = length(vUV) / max(0.58, rimLobe);
      if (r > 1.0) discard;

      float cool = smoothstep(0.06, 0.86, vAge);
      // Dark billowing soot folds wrapping incandescent orange/white inner pockets!
      float sootFold = smoothstep(0.22, 0.85, r * (0.72 + 0.46 * (1.0 - billow)) + cool * 0.52);
      float hotPocket = clamp((1.05 - r * 0.88) * (0.65 + 0.65 * billow) * (1.25 - cool * 1.08), 0.0, 1.35);

      vec3 soot = vec3(0.038, 0.033, 0.032);
      vec3 darkSmoke = vec3(0.09, 0.082, 0.078);
      vec3 ember = vColor.rgb * vec3(1.25, 0.24, 0.03);
      vec3 flame = vColor.rgb * vec3(2.25, 0.82, 0.14);
      vec3 whiteCore = mix(vec3(3.3, 2.65, 1.35), vColor.rgb * 2.9, 0.35);

      vec3 fireCol = mix(ember, flame, smoothstep(0.28, 0.66, hotPocket));
      fireCol = mix(fireCol, whiteCore, smoothstep(0.68, 1.08, hotPocket));
      vec3 baseSoot = mix(darkSmoke, soot, billow);
      vec3 fCol = mix(fireCol, baseSoot, sootFold);

      float alpha = smoothstep(1.0, 0.68, r) * vColor.a * smoothstep(1.0, 0.76, vAge);
      outColor = vec4(fCol, clamp(alpha, 0.0, 0.95));
    } else if (vMode < 2.5) {
      // Mode 2: Incandescent Velocity-Stretched Ballistic Spark Streak (White-Hot Head -> Glowing Tail!)
      float across = abs(vUV.x);
      float along = vUV.y; // +1 = leading head, -1 = trailing tail
      if (across > 1.0 || abs(along) > 1.0) discard;
      float coreLine = exp(-across * across * 7.5);
      float headBias = smoothstep(-1.0, 0.75, along) * smoothstep(1.0, 0.65, along);
      float sparkI = coreLine * headBias * vColor.a;
      vec3 hotHead = mix(vColor.rgb, vec3(2.8, 2.65, 2.2), smoothstep(0.15, 0.82, along) * 0.75);
      outColor = vec4(hotHead * sparkI * 2.2, sparkI);
    } else if (vMode < 3.5) {
      // Mode 3: Supersonic Shockwave Ring
      float r = sqrt(r2);
      if (r > 1.0) discard;
      float ring = exp(-pow((r - 0.72) / 0.13, 2.0)) * 1.35 + exp(-r * 3.4) * 0.65;
      outColor = vec4(vColor.rgb * ring * vColor.a * 1.65, ring * vColor.a);
    } else if (vMode < 4.5) {
      // Mode 4: Cinema Impact Anamorphic Lens Flare & Needle Starburst
      if (r2 > 1.0) discard;
      float r = sqrt(r2);
      float core = exp(-r * 4.8);
      float anamorphic = exp(-abs(vUV.y) * 18.0) * exp(-abs(vUV.x) * 1.9) * 0.95;
      float vertSpike  = exp(-abs(vUV.x) * 22.0) * exp(-abs(vUV.y) * 3.2) * 0.45;
      float tot = (core + anamorphic + vertSpike) * vColor.a;
      vec3 col = mix(vColor.rgb, vec3(2.6, 2.5, 2.25), clamp(core * 0.9, 0.0, 1.0));
      outColor = vec4(col * tot * 1.75, clamp(tot, 0.0, 1.0));
    } else if (vMode < 5.5) {
      // Mode 5: Organic Crashing Ocean Spray & Lacy Foam Crown (zero vertical-stripe look!)
      float s1 = vSeed * 19.7, s2 = vSeed * 37.3;
      float yN = vUV.y * 0.5 + 0.5; // 0 = sea base, 1 = spraying crest
      float fanW = mix(0.42, 0.95, pow(yN, 0.55));
      float xDist = abs(vUV.x) / max(0.18, fanW);
      if (xDist > 1.0 || yN < 0.0 || yN > 1.0) discard;
      // Domain-warped organic ocean foam clusters & breaking droplet mist!
      vec2 p = vec2(vUV.x * 3.8 + s1, yN * 4.4 - vAge * 2.8 + s2);
      float w1 = sin(p.x * 1.8 + cos(p.y * 2.1 + s1));
      float w2 = cos(p.y * 2.7 - sin(p.x * 2.4 - s2));
      float foamBlob = 0.5 + 0.5 * (w1 * w2);
      float microSpray = 0.5 + 0.5 * sin(p.x * 5.9 + w2 * 2.2) * cos(p.y * 6.3 - w1 * 2.2);
      float breakup = mix(foamBlob * 0.72 + microSpray * 0.28, microSpray, smoothstep(0.42, 0.95, yN));
      float archEdge = 1.0 - smoothstep(0.30, 0.98, xDist * xDist + pow(max(0.0, yN - 0.38) * 1.35, 2.0));
      float baseFade = smoothstep(0.0, 0.18, yN);
      float alpha = archEdge * baseFade * smoothstep(0.24, 0.76, breakup) * vColor.a;
      if (alpha < 0.015) discard;
      // Soft sea-foam shadow underneath, crisp bright whitewater crest on top!
      vec3 shadeCol = mix(vColor.rgb * vec3(0.70, 0.78, 0.84), vec3(0.97, 0.99, 1.0) * max(vColor.rgb, vec3(0.90)), 0.35 + 0.65 * yN * foamBlob);
      outColor = vec4(shadeCol, clamp(alpha, 0.0, 0.86));
    } else {
      // Mode 6: Shimmering Velocity-Stretched Ballistic Water Droplet / Spray Streak!
      float across = abs(vUV.x);
      float along = vUV.y;
      if (across > 1.0 || abs(along) > 1.0) discard;
      float coreLine = exp(-across * across * 6.2);
      float headShape = smoothstep(-1.0, 0.65, along) * smoothstep(1.0, 0.55, along);
      float dropA = coreLine * headShape * vColor.a;
      if (dropA < 0.015) discard;
      vec3 glint = mix(vColor.rgb, vec3(0.98, 1.0, 1.0), smoothstep(0.10, 0.75, along) * 0.70);
      outColor = vec4(glint, clamp(dropA * 0.92, 0.0, 0.94));
    }
  }`;

  // 8. Hardware-Instanced 3D Tumbling Concrete/Brick Rubble & Molten Shrapnel Shader!
  const INST_ROCK_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 aPos;
  layout(location = 1) in vec4 aInstPosHeat;
  layout(location = 2) in vec4 aInstScale;
  layout(location = 3) in vec4 aInstRot;
  layout(location = 4) in vec4 aInstCol;
  uniform mat4 uViewProj;
  out vec3 vWorldPos;
  out vec3 vLocalPos;
  out vec4 vCol;
  out float vHeat;
  void main() {
    vec3 p = aPos * aInstScale.xyz;
    float cx = cos(aInstRot.x), sx = sin(aInstRot.x);
    float cy = cos(aInstRot.y), sy = sin(aInstRot.y);
    float cz = cos(aInstRot.z), sz = sin(aInstRot.z);
    vec3 p1 = vec3(p.x * cz - p.y * sz, p.x * sz + p.y * cz, p.z);
    vec3 p2 = vec3(p1.x, p1.y * cx - p1.z * sx, p1.y * sx + p1.z * cx);
    vec3 p3 = vec3(p2.x * cy + p2.z * sy, p2.y, -p2.x * sy + p2.z * cy);
    vec3 wp = aInstPosHeat.xyz + p3;
    vWorldPos = wp;
    vLocalPos = aPos;
    vCol = aInstCol;
    vHeat = aInstPosHeat.w;
    gl_Position = uViewProj * vec4(wp, 1.0);
  }`;

  const INST_ROCK_FS = `#version 300 es
  precision highp float;
  in vec3 vWorldPos;
  in vec3 vLocalPos;
  in vec4 vCol;
  in float vHeat;
  uniform vec3 uSunDir;
  out vec4 outColor;
  void main() {
    vec3 fn = normalize(cross(dFdx(vWorldPos), dFdy(vWorldPos)));
    float ndl = max(dot(fn, uSunDir), 0.0);
    float hemi = 0.42 + 0.36 * (fn.y * 0.5 + 0.5);
    float edgeMask = smoothstep(0.32, 0.48, max(max(abs(vLocalPos.x), abs(vLocalPos.y)), abs(vLocalPos.z)));
    vec3 col = vCol.rgb * (hemi + 0.78 * ndl);
    if (vHeat > 0.01) {
      // Positive vHeat = fiery molten orange-gold ember; vHeat > 2.0 = atomic cyan-white plasma spall; vHeat < -0.01 = blue gravity glow!
      vec3 glowCol = vHeat > 1.8
        ? mix(vec3(0.15, 0.85, 1.9), vec3(1.8, 0.55, 0.10), 0.35) * (vHeat - 1.5)
        : vec3(2.2, 0.68, 0.08) * vHeat;
      col += glowCol * (0.35 + 0.85 * edgeMask);
    } else if (vHeat < -0.01) {
      col += vec3(0.12, 0.44, 0.95) * (-vHeat) * (0.40 + 0.45 * edgeMask);
    }
    col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
    outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }`;

  // 9. Clean Neutral-Grey Studio Cyclorama Floor Shader (Default Environment for Showcase Mode!)
  const STUDIO_FLOOR_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 aPos;
  uniform mat4 uViewProj;
  out vec3 vWorldPos;
  void main() {
    vWorldPos = aPos;
    gl_Position = uViewProj * vec4(aPos, 1.0);
  }`;

  const STUDIO_FLOOR_FS = `#version 300 es
  precision highp float;
  in vec3 vWorldPos;
  uniform vec3 uCamPos;
  out vec4 outColor;
  void main() {
    float rOrigin = length(vWorldPos.xz - vec2(0.0, 2.0));
    float camDist = length(uCamPos - vWorldPos);
    // Soft overhead studio softbox pool around turntable pedestal fading seamlessly into neutral studio horizon!
    vec3 centerGrey  = vec3(0.47, 0.485, 0.50);
    vec3 midGrey     = vec3(0.36, 0.375, 0.39);
    vec3 horizonGrey = vec3(0.42, 0.435, 0.45);
    vec3 col = mix(centerGrey, midGrey, smoothstep(2.0, 16.0, rOrigin));
    col = mix(col, horizonGrey, smoothstep(14.0, 56.0, camDist));
    col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
    outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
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
    const MlEngine = opts.MothraLarvaModel || window.MothraLarvaModel;
    const EnvEngine = opts.Ginza1949Env || window.Ginza1949Env;

    const isTouchDevice = (typeof window !== 'undefined') && (
      ('ontouchstart' in window) ||
      (navigator.maxTouchPoints > 0) ||
      (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
      (typeof window.location !== 'undefined' && /[?&]touch=1/.test(window.location.search))
    );

    const gl = canvas.getContext('webgl2', {
      antialias: !isTouchDevice,
      stencil: true,
      alpha: false,
      powerPreference: 'high-performance'
    });
    if (!gl) throw new Error('需要支援 WebGL2 的瀏覽器。');

    const audio = new BattleAudio();
    const { v3 } = KgEngine;

    // Compile all 8 WebGL2 programs (with compile-time MOBILE_GPU define on touch devices for ~60% less mobile ALU!)
    const mobFS = (src) => isTouchDevice ? src.replace('#version 300 es', '#version 300 es\n#define MOBILE_GPU 1') : src;
    const progSky = createProg(gl, SKY_VS, mobFS(SKY_FS));
    const progGz = createProg(gl, GZ_VS, mobFS(GZ_FS));
    const progKg = createProg(gl, KG_VS, mobFS(KG_FS));
    const progMl = MlEngine ? createProg(gl, ML_VS, mobFS(ML_FS)) : null;
    const progEnv = createProg(gl, ENV_VS, ENV_FS);
    const progWater = createProg(gl, WATER_VS, mobFS(WATER_FS));
    const progVfx = createProg(gl, VFX_VS, mobFS(VFX_FS));
    const progInstPart = createProg(gl, INST_PART_VS, INST_PART_FS);
    const progInstRock = createProg(gl, INST_ROCK_VS, INST_ROCK_FS);
    const progStudioFloor = createProg(gl, STUDIO_FLOOR_VS, STUDIO_FLOOR_FS);
    const vaoEmpty = gl.createVertexArray();

    // Cache ALL Uniform Locations once at startup (eliminates 1,000+ per-frame driver string lookups!)
    const cacheUniforms = (prog, names) => {
      const out = {};
      for (const n of names) out[n] = gl.getUniformLocation(prog, n);
      return out;
    };
    const uSky = cacheUniforms(progSky, ['uInvViewProj', 'uCamPos', 'uTime', 'uStudioMode']);
    const uEnv = cacheUniforms(progEnv, ['uViewProj', 'uCamPos', 'uSunDir', 'uTime', 'uGzBeamPwr', 'uGzMuzzle', 'uGzHit', 'uKgBeamPwr', 'uKgHit0', 'uKgHit1', 'uKgHit2']);
    const uGz  = cacheUniforms(progGz,  ['uViewProj', 'uBones[0]', 'uShadowPass', 'uShadowY', 'uCamPos', 'uSunDir', 'uTime', 'uDorsalProgress', 'uDorsalIntensity', 'uMouthGlow', 'uBeamPower', 'uChestEmber', 'uHitFlash', 'uFreezeLevel', 'uGuardGlow', 'uStudioMode', 'uMuzzlePos', 'uChestPos']);
    const uKg  = cacheUniforms(progKg,  ['uViewProj', 'uBones[0]', 'uShadowPass', 'uShadowY', 'uCamPos', 'uSunDir', 'uTime', 'uNeckProgress', 'uNeckIntensity', 'uMouthGlow', 'uBeamPower', 'uResidualSpark', 'uHitFlash', 'uFreezeLevel', 'uEvadeGlow', 'uBlueGravGlow', 'uStudioMode', 'uMuzzle0', 'uMuzzle1', 'uMuzzle2']);
    const uMl  = progMl ? cacheUniforms(progMl, ['uViewProj', 'uBones[0]', 'uShadowPass', 'uShadowY', 'uCamPos', 'uSunDir', 'uTime', 'uSilkPower', 'uSilkArmorGlow', 'uHitFlash', 'uFreezeLevel', 'uStudioMode']) : null;
    const uWat = cacheUniforms(progWater, ['uViewProj', 'uCamPos', 'uSunDir', 'uTime', 'uGzPos', 'uGzVel', 'uKgPos', 'uKgVel', 'uRipples[0]', 'uGzBeamPwr', 'uGzHit', 'uKgBeamPwr', 'uKgHit0']);
    const uVfx = cacheUniforms(progVfx, ['uViewProj', 'uModel', 'uTime', 'uSeed', 'uPower', 'uTint']);
    const uIP  = cacheUniforms(progInstPart, ['uViewProj', 'uCamRight', 'uCamUp', 'uTime']);
    const uIR  = cacheUniforms(progInstRock, ['uViewProj', 'uSunDir']);
    const uSF  = cacheUniforms(progStudioFloor, ['uViewProj', 'uCamPos']);

    // Build Clean Empty Studio Cyclorama Floor Quad (2 triangles at y = 0)
    const vaoStudioFloor = (() => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-95, 0, -95,  95, 0, -95,  95, 0, 95,  -95, 0, 95]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      const ib = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 2, 1, 0, 3, 2]), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return vao;
    })();

    // Build Godzilla & Ghidorah Meshes + Animators
    const gzData = GzEngine.buildGodzillaGeometry();
    const gzAnim = new GzEngine.GodzillaAnimator(gzData.skeleton);

    const kgData = KgEngine.buildGhidorahGeometry();
    const kgAnim = new KgEngine.GhidorahAnimator(kgData.skeleton);

    const mlData = MlEngine ? MlEngine.buildMothraLarvaGeometry({ lowPoly: isTouchDevice }) : null;
    const mlAnim = mlData ? new MlEngine.MothraLarvaAnimator(mlData.skeleton) : null;
    if (mlAnim) mlAnim.worldScale = 1.25;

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
    const mlGL = mlData ? uploadSkinnedMesh(mlData.mesh) : null;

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

    // Build Pre-Culled Subdivided Tokyo Bay Ocean Mesh (skips inland city quads to save ~45% vertices & eliminate HSR-stalling discards!)
    const waterSurfaceY = typeof env.WATER_LEVEL === 'number' ? env.WATER_LEVEL : -0.58;
    const wPos = [], wIdx = [];
    const wN = isTouchDevice ? 56 : 100, wMin = -46, wMax = 68;
    const baySignedDist = (wx, wz) => {
      const cX = 13.5 - Math.sin(wz * 0.09) * 1.8;
      const cZ = -14.5 + Math.cos(wx * 0.08) * 1.6;
      return Math.max(wx - cX, cZ - wz);
    };
    for (let j = 0; j <= wN; j++) {
      for (let i = 0; i <= wN; i++) {
        wPos.push(lerp(wMin, wMax, i / wN), waterSurfaceY, lerp(wMin, wMax, j / wN));
      }
    }
    for (let j = 0; j < wN; j++) {
      const z0 = lerp(wMin, wMax, j / wN), z1 = lerp(wMin, wMax, (j + 1) / wN);
      for (let i = 0; i < wN; i++) {
        const x0 = lerp(wMin, wMax, i / wN), x1 = lerp(wMin, wMax, (i + 1) / wN);
        if (baySignedDist(x0, z0) < -1.1 && baySignedDist(x1, z0) < -1.1 && baySignedDist(x0, z1) < -1.1 && baySignedDist(x1, z1) < -1.1) {
          continue;
        }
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
    const silkCoreCyl = buildBeamCyl(0.045, 0.125, 10, 16, 14.0);
    const silkAuraCyl = buildBeamCyl(0.095, 0.245, 10, 16, 15.0);
    const silkTetherCore = buildBeamCyl(0.022, 0.036, 6, 8, 14.0);
    const silkTetherAura = buildBeamCyl(0.046, 0.072, 6, 8, 15.0);

    // Smooth Curved Organic 3D Woven Silk Cocoon Shell VAO (24x18 mesh, mode 17 -> 1 draw call!)
    const vaoCocoon = (() => {
      const p = [], uvm = [], idx = [];
      const radS = 24, hS = 18;
      for (let i = 0; i <= hS; i++) {
        const v = i / hS;
        const bulge = 0.58 + 0.46 * Math.sin(v * Math.PI) + 0.06 * Math.sin(v * Math.PI * 3.0);
        for (let j = 0; j <= radS; j++) {
          const u = j / radS, th = u * Math.PI * 2;
          const organic = 1.0 + 0.045 * Math.sin(th * 3.0 + v * 5.0) + 0.03 * Math.cos(th * 5.0 - v * 4.0);
          const rr = bulge * organic;
          p.push(Math.cos(th) * rr, v, Math.sin(th) * rr);
          uvm.push(u, v, 17.0);
        }
      }
      const row = radS + 1;
      for (let i = 0; i < hS; i++) {
        for (let j = 0; j < radS; j++) {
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
    })();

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
    const vaoWeb = buildQuadVao(16.0);

    // Build Hardware-Instanced Particle VAO (renders up to 1,280 particles in 2 draw calls!)
    const MAX_INST_PARTS = 1280;
    const alphaPartData = new Float32Array(MAX_INST_PARTS * 12);
    const addPartData   = new Float32Array(MAX_INST_PARTS * 12);
    const instPartBuf   = gl.createBuffer();
    const vaoInstPart   = (() => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const qv = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, qv);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, instPartBuf);
      gl.bufferData(gl.ARRAY_BUFFER, alphaPartData.byteLength, gl.DYNAMIC_DRAW);
      const stride = 12 * 4;
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 0);  gl.vertexAttribDivisor(1, 1);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 16); gl.vertexAttribDivisor(2, 1);
      gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, stride, 32); gl.vertexAttribDivisor(3, 1);

      const qi = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, qi);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 1, 2, 0, 2, 3]), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return vao;
    })();

    // Build Hardware-Instanced 3D Jagged Concrete/Brick Rubble & Shrapnel VAO (renders up to 320 3D spinning chunks in 1 draw call!)
    const MAX_INST_ROCKS = 320;
    const instRockData   = new Float32Array(MAX_INST_ROCKS * 16);
    const instRockBuf    = gl.createBuffer();
    const vaoInstRock    = (() => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      // Irregular 12-vertex chiseled rock/concrete shard polyhedron (20 jagged masonry facets — zero cube look!)
      const rp = new Float32Array([
         0.00,  0.54,  0.16,   0.00,  0.46, -0.26,   0.00, -0.52,  0.22,   0.00, -0.44, -0.28,
         0.24,  0.18,  0.48,  -0.28,  0.14,  0.44,   0.26, -0.18, -0.46,  -0.22, -0.22, -0.48,
         0.56,  0.20,  0.00,   0.48, -0.24,  0.06,  -0.54,  0.22, -0.04,  -0.46, -0.20,  0.04
      ]);
      const ri = new Uint16Array([
        0,4,8,  0,8,1,  0,1,10, 0,10,5, 0,5,4,
        8,4,9,  4,2,9,  4,5,2,  5,11,2, 5,10,11,
        10,7,11, 10,1,7, 1,6,7,  1,8,6,  8,9,6,
        3,9,2,  3,2,11, 3,11,7, 3,7,6,  3,6,9
      ]);
      const bp = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bp); gl.bufferData(gl.ARRAY_BUFFER, rp, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, instRockBuf);
      gl.bufferData(gl.ARRAY_BUFFER, instRockData.byteLength, gl.DYNAMIC_DRAW);
      const stride = 16 * 4;
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 0);  gl.vertexAttribDivisor(1, 1);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 16); gl.vertexAttribDivisor(2, 1);
      gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, stride, 32); gl.vertexAttribDivisor(3, 1);
      gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, stride, 48); gl.vertexAttribDivisor(4, 1);

      const bi = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bi); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ri, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return { vao, count: ri.length };
    })();

    // ======================== Match & Fighter State ========================
    const normalizeMode = (m) => (m === 'test' ? 'training' : (m === 'training' || m === 'showcase' || m === 'battle' ? m : 'title'));

    const state = {
      gameMode: normalizeMode(opts.initialMode || 'title'), // 'title' | 'battle' | 'training' | 'showcase'
      paused: false,
      showCrosshair: false, // Hidden by default for clean G -1.0 cinema look; optional toggle in ESC menu!
      softLockOn: isTouchDevice, // Default ON on mobile/touch: soft-tracks foe for melee, yields to manual aim during Breath/Beam!
      isTouchDevice,
      playerRole: opts.initialRole || 'godzilla', // 'godzilla' | 'ghidorah' | 'mothra'
      opponentRole: opts.initialRole === 'ghidorah' ? 'godzilla' : (opts.initialRole === 'mothra' ? 'godzilla' : 'ghidorah'),
      autoOpponent: true,
      aiEnabled: opts.aiEnabled !== undefined ? opts.aiEnabled : true,
      cameraMode: opts.cameraMode || 'follow', // 'follow' | 'free' | 'cinematic'
      winner: null,
      shake: 0,
      battleIntro: { active: false, phase: 'none', timer: 0, titleDur: 2.35, fightDur: 1.0, fightSfxPlayed: false },
      showcase: {
        demoWalk: false,
        autoRotate: false,
        slowMo: false,
        preset: 'hero',
        envMode: 'studio' // 'studio' (clean neutral grey default) | 'ginza' (1949 Ginza & Tokyo Bay)
      },
      fighters: {
        godzilla: {
          name: '哥吉拉 (1949 / -1.0)',
          hp: 1000,
          maxHp: 1000,
          stagger: 0,
          hitFlash: 0,
          timeSinceHit: 99,
          silkTrapMeter: 0,
          cocoon: { active: false, timer: 0, duration: 0 },
          webSlow: { timer: 0, duration: 5.0 },
          anim: gzAnim
        },
        ghidorah: {
          name: '王者基多拉',
          hp: 1000,
          maxHp: 1000,
          stagger: 0,
          hitFlash: 0,
          timeSinceHit: 99,
          silkTrapMeter: 0,
          cocoon: { active: false, timer: 0, duration: 0 },
          webSlow: { timer: 0, duration: 5.0 },
          anim: kgAnim
        },
        mothra: {
          name: '摩斯拉幼蟲',
          hp: 550,
          maxHp: 550,
          stagger: 0,
          hitFlash: 0,
          timeSinceHit: 99,
          silkTrapMeter: 0,
          cocoon: { active: false, timer: 0, duration: 0 },
          webSlow: { timer: 0, duration: 5.0 },
          anim: mlAnim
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
    const debrisShards = [];
    const levitatingRocks = [];
    const activeCryoClouds = [];
    const pendingChainTraps = [];
    const scorchMarks = [];
    const steamZones = [];
    const activeWebs = [];
    const ALL_ROLES = ['godzilla', 'ghidorah', 'mothra'];
    const isValidRole = (r) => r === 'godzilla' || r === 'ghidorah' || (r === 'mothra' && !!mlAnim);
    const randomOpponentFor = (r) => {
      const pool = ALL_ROLES.filter((k) => k !== r && isValidRole(k));
      if (!pool.length) return r === 'godzilla' ? 'ghidorah' : 'godzilla';
      return pool[Math.floor(Math.random() * pool.length)];
    };
    const defaultOpponentFor = randomOpponentFor;
    const getActiveRoles = () => (state.gameMode === 'showcase' ? [state.playerRole] : [state.playerRole, state.opponentRole]);
    const isRoleActive = (r) => r === state.playerRole || (state.gameMode !== 'showcase' && r === state.opponentRole);
    const getFoeKey = (r) => (r === state.playerRole ? state.opponentRole : state.playerRole);
    const getTargetCenter = (roleKey) => {
      const a = state.fighters[roleKey].anim;
      const h = roleKey === 'mothra' ? 0.65 : (roleKey === 'ghidorah' ? 1.90 : 1.85);
      return [a.pos[0], a.pos[1] + h, a.pos[2]];
    };
    const getTargetRadius = (roleKey) => (roleKey === 'mothra' ? 1.55 : (roleKey === 'ghidorah' ? 1.90 : 1.85));

    const cancelActiveAttacks = (roleKey) => {
      const a = state.fighters[roleKey].anim;
      if (!a) return;
      if (roleKey === 'godzilla') {
        a.breath.state = 'idle'; a.breath.beamPower = 0;
        a.bite.active = false; a.guard.active = false; a.tailWhip.active = false;
      } else if (roleKey === 'ghidorah') {
        a.beam.state = 'idle'; a.beam.beamPower = 0;
        a.bite.active = false; a.evade.active = false; a.gravWave.active = false;
      } else if (roleKey === 'mothra') {
        a.silk.state = 'idle'; a.silk.beamPower = 0;
        a.ram.active = false; a.webShot.active = false; a.silkArmor.active = false;
      }
    };

    const triggerCocoon = (targetKey, durSec) => {
      const f = state.fighters[targetKey];
      if (!f || !f.anim || (f.anim.down && f.anim.down.active && f.anim.down.fatal)) return;
      cancelActiveAttacks(targetKey);
      f.cocoon.active = true;
      f.cocoon.duration = durSec;
      f.cocoon.timer = durSec;
      f.silkTrapMeter = 0;
      audio.playCocoonWrap();
      const ctr = getTargetCenter(targetKey);
      spawnShockRing(ctr, [0.95, 0.97, 1.0], 3.2, 0.36);
      spawnPuff(ctr, 18, {
        speed: 3.4, upSpeed: 2.2, spread: 1.2, gravity: 1.2,
        size0: 0.45, size1: 1.65, color: [0.94, 0.96, 1.0, 0.72], life: 0.95
      });
    };

    const applySilkHit = (targetKey, hitPos, dir) => {
      const f = state.fighters[targetKey];
      if (!f || !f.anim) return;
      // Low damage (20), accumulates +20% 受困值 per hit, and rolls random trigger check against total 受困值!
      applyDamage(targetKey, 20, 8, hitPos, dir, [0.92, 0.95, 1.0]);
      if (f.cocoon.active || (f.anim.down && f.anim.down.active && f.anim.down.fatal)) return;
      f.silkTrapMeter = Math.min(100, (f.silkTrapMeter || 0) + 20);
      if (Math.random() * 100 < f.silkTrapMeter) {
        // Trigger cocoon wrap for 3.0..5.0 seconds!
        triggerCocoon(targetKey, 3.0 + Math.random() * 2.0);
      }
    };

    const applyWebSlow = (targetKey, hitPos, dir) => {
      const f = state.fighters[targetKey];
      if (!f || !f.anim) return;
      // Q Skill: Low damage (15) + 50% Movement Slow for 5.0 seconds!
      applyDamage(targetKey, 15, 10, hitPos, dir, [0.94, 0.97, 1.0]);
      f.webSlow.duration = 5.0;
      f.webSlow.timer = 5.0;
      audio.playCocoonWrap();
      const ctr = hitPos || getTargetCenter(targetKey);
      spawnShockRing(ctr, [0.96, 0.98, 1.0], 3.4, 0.38);
      spawnPuff(ctr, 14, {
        speed: 3.8, upSpeed: 1.8, spread: 1.1, gravity: 2.4,
        size0: 0.38, size1: 1.45, color: [0.92, 0.96, 1.0, 0.65], life: 0.85
      });
    };
    const MAX_ACTIVE_PARTICLES = isTouchDevice ? 460 : 1220;
    const MAX_ACTIVE_DEBRIS    = isTouchDevice ? 96 : 250;

    // 4-Slot Dynamic Ocean Splash & Impact Ripple Ring Buffer (fed directly into WATER_VS / WATER_FS!)
    const waterRipples = [
      { x: 0, z: 0, age: 9.0, strength: 0.0 },
      { x: 0, z: 0, age: 9.0, strength: 0.0 },
      { x: 0, z: 0, age: 9.0, strength: 0.0 },
      { x: 0, z: 0, age: 9.0, strength: 0.0 }
    ];
    let waterRippleCursor = 0;
    const waterRippleUniform = new Float32Array(16);

    const pushWaterRipple = (x, z, strength = 1.0) => {
      // Merge with a very close fresh ripple so continuous beam strikes pulse smoothly without spamming slots
      for (let i = 0; i < 4; i++) {
        const rp = waterRipples[i];
        if (rp.strength > 0.05 && rp.age < 0.24 && Math.hypot(rp.x - x, rp.z - z) < 1.8) {
          rp.strength = Math.min(1.6, Math.max(rp.strength, strength));
          return;
        }
      }
      const slot = waterRipples[waterRippleCursor];
      slot.x = x;
      slot.z = z;
      slot.age = 0.0;
      slot.strength = clamp(strength, 0.2, 1.6);
      waterRippleCursor = (waterRippleCursor + 1) & 3;
    };

    // 4-Layer Cinema Water Splash Spawner (0 extra Draw Calls — batched into existing GPU Instanced Alpha Pass!)
    const spawnWaterSplash = (pos, intensity = 1.0, optsW) => {
      optsW = optsW || {};
      const mob = isTouchDevice ? 0.62 : 1.0;
      const sx = pos[0], sz = pos[2];
      const sy = waterSurfaceY + 0.04;
      const tint = optsW.tint || [0.92, 0.96, 0.99];
      const dirBias = optsW.dir || null;
      const dirSpeed = optsW.dirSpeed || 0;
      const spread = optsW.spread !== undefined ? optsW.spread : (0.65 + intensity * 0.45);

      if (!optsW.skipRipple) {
        pushWaterRipple(sx, sz, Math.min(1.55, 0.65 + intensity * 0.55));
      }

      // Layer 2: Giant-Scale Heavy Ocean Splash Crowns ('wsplash', Mode 5 — tuned to ~35-40% height for 50-60m kaiju scale!)
      const plumeCount = Math.max(2, Math.round((optsW.plumes || (3 + intensity * 3.5)) * mob));
      for (let i = 0; i < plumeCount; i++) {
        const ang = (i / plumeCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.6;
        const rad = spread * (0.25 + 0.75 * Math.random());
        const outSpd = (1.6 + intensity * 1.75) * (0.5 + 0.7 * Math.random());
        pushParticle({
          kind: 'wsplash',
          pos: [sx + Math.cos(ang) * rad, sy + 0.03, sz + Math.sin(ang) * rad],
          vel: [
            Math.cos(ang) * outSpd + (dirBias ? dirBias[0] * dirSpeed * 0.45 : 0),
            (1.85 + intensity * 1.65) * (0.65 + 0.55 * Math.random()),
            Math.sin(ang) * outSpd + (dirBias ? dirBias[2] * dirSpeed * 0.45 : 0)
          ],
          gravity: 11.8,
          drag: 0.92,
          bounce: 0,
          rot: (Math.random() - 0.5) * 0.55,
          rotSpd: (Math.random() - 0.5) * 0.45,
          seed: Math.random(),
          size0: (0.34 + intensity * 0.24) * (0.75 + 0.45 * Math.random()),
          size1: (0.78 + intensity * 0.64) * (0.75 + 0.45 * Math.random()),
          color: [tint[0], tint[1], tint[2], 0.85],
          age: 0,
          life: (0.46 + intensity * 0.20) * (0.8 + 0.35 * Math.random())
        });
      }

      // Layer 3: Ballistic Water Droplet Streaks ('wdrop', Mode 6 — crisp mid-low arc giant-scale spray!)
      const dropCount = Math.max(4, Math.round((optsW.drops || (10 + intensity * 16)) * mob));
      for (let i = 0; i < dropCount; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = (2.4 + intensity * 3.1) * (0.35 + 0.90 * Math.random());
        pushParticle({
          kind: 'wdrop',
          pos: [
            sx + (Math.random() - 0.5) * spread * 1.15,
            sy + 0.06 + Math.random() * 0.22,
            sz + (Math.random() - 0.5) * spread * 1.15
          ],
          vel: [
            Math.cos(ang) * spd + (dirBias ? dirBias[0] * dirSpeed * (0.6 + 0.7 * Math.random()) : 0),
            (2.8 + intensity * 2.55) * (0.50 + 0.75 * Math.random()),
            Math.sin(ang) * spd + (dirBias ? dirBias[2] * dirSpeed * (0.6 + 0.7 * Math.random()) : 0)
          ],
          gravity: 16.5,
          drag: 0.36,
          bounce: 0,
          rot: 0,
          rotSpd: 0,
          seed: Math.random(),
          size0: (0.115 + intensity * 0.045) * (0.7 + 0.55 * Math.random()),
          size1: 0.055,
          color: [Math.min(1.15, tint[0] * 1.04), Math.min(1.15, tint[1] * 1.04), Math.min(1.15, tint[2] * 1.04), 0.92],
          age: 0,
          life: (0.48 + intensity * 0.22) * (0.75 + 0.45 * Math.random())
        });
      }

      // Layer 4: Low-Drifting Sea Mist Veil ('puff', Mode 0)
      if (!optsW.skipMist) {
        const mistCount = Math.max(2, Math.round((2 + intensity * 3) * mob));
        spawnPuff([sx, sy + 0.10, sz], mistCount, {
          speed: 2.0 * intensity,
          upSpeed: 0.85 * intensity,
          spread: spread * 1.2,
          gravity: 1.3,
          size0: 0.44 + intensity * 0.19,
          size1: 1.45 + intensity * 0.72,
          color: [tint[0], tint[1], tint[2], 0.42],
          life: 0.78 + intensity * 0.22
        });
      }
    };

    const pushParticle = (p) => {
      if (particles.length >= MAX_ACTIVE_PARTICLES) {
        particles[Math.floor(Math.random() * 48)] = p;
      } else {
        particles.push(p);
      }
    };

    const spawnPuff = (pos, count, optsP) => {
      const k = optsP.kind || 'puff';
      const dirBias = optsP.dir || null;
      const dirSpeed = optsP.dirSpeed || 0;
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = (optsP.speed || 1.8) * (0.35 + Math.random() * 0.85);
        const vx = Math.cos(ang) * spd + (dirBias ? dirBias[0] * dirSpeed * (0.6 + 0.7 * Math.random()) : 0);
        const vy = (optsP.upSpeed || 1.4) * (0.4 + Math.random() * 0.9) + (dirBias ? dirBias[1] * dirSpeed * (0.6 + 0.7 * Math.random()) : 0);
        const vz = Math.sin(ang) * spd + (dirBias ? dirBias[2] * dirSpeed * (0.6 + 0.7 * Math.random()) : 0);
        pushParticle({
          kind: k,
          pos: [
            pos[0] + (Math.random() - 0.5) * (optsP.spread || 0.5),
            pos[1] + (Math.random() - 0.2) * (optsP.spreadY !== undefined ? optsP.spreadY : 0.25),
            pos[2] + (Math.random() - 0.5) * (optsP.spread || 0.5)
          ],
          vel: [vx, vy, vz],
          gravity: optsP.gravity !== undefined ? optsP.gravity : 2.2,
          drag: optsP.drag || 0,
          bounce: optsP.bounce !== undefined ? optsP.bounce : 0.28,
          rot: Math.random() * 6.283,
          rotSpd: (Math.random() - 0.5) * (k === 'fireball' ? 2.4 : 1.1),
          seed: Math.random(),
          size0: optsP.size0 || 0.45,
          size1: optsP.size1 || 1.65,
          color: optsP.color || [0.36, 0.32, 0.28, 0.48],
          age: 0,
          life: (optsP.life || 0.85) * (0.75 + Math.random() * 0.5)
        });
      }
    };

    const spawnShockRing = (pos, color3, size1 = 3.2, life = 0.36) => {
      pushParticle({
        kind: 'ring',
        pos: [pos[0], pos[1] + 0.08, pos[2]],
        vel: [0, 0, 0],
        gravity: 0,
        drag: 0,
        bounce: 0,
        rot: Math.random() * 6.283,
        rotSpd: 0,
        seed: Math.random(),
        size0: 0.45,
        size1,
        color: [color3[0], color3[1], color3[2], 1.0],
        age: 0,
        life
      });
    };

    const spawnImpactFlare = (pos, color3, size0 = 1.6, size1 = 3.8, life = 0.24) => {
      pushParticle({
        kind: 'flare',
        pos: [pos[0], pos[1], pos[2]],
        vel: [0, 0, 0],
        gravity: 0,
        drag: 0,
        bounce: 0,
        rot: Math.random() * 6.283,
        rotSpd: 0,
        seed: Math.random(),
        size0,
        size1,
        color: [color3[0], color3[1], color3[2], 1.0],
        age: 0,
        life
      });
    };

    // 3D Ballistic Tumbling Concrete, Brick & Molten Shrapnel Spawner!
    const spawnDebris = (pos, count, optsD) => {
      const dirBias = optsD.dir || null;
      const dirSpeed = optsD.dirSpeed || 0;
      const colPalette = optsD.palette || null;
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = (optsD.speed || 7.5) * (0.35 + Math.random() * 0.95);
        const sBase = (optsD.size || 0.22) * (0.55 + Math.random() * 0.95);
        const baseCol = colPalette ? colPalette[i % colPalette.length] : (optsD.color || [0.30, 0.28, 0.26]);
        const shade = 0.78 + Math.random() * 0.44;
        const item = {
          pos: [
            pos[0] + (Math.random() - 0.5) * (optsD.spread || 0.8),
            pos[1] + (Math.random() - 0.3) * (optsD.spreadY || 0.6),
            pos[2] + (Math.random() - 0.5) * (optsD.spread || 0.8)
          ],
          vel: [
            Math.cos(ang) * spd + (dirBias ? dirBias[0] * dirSpeed * (0.5 + 0.8 * Math.random()) : 0),
            (optsD.upSpeed || 6.5) * (0.35 + Math.random() * 0.95) + (dirBias ? dirBias[1] * dirSpeed * (0.5 + 0.8 * Math.random()) : 0),
            Math.sin(ang) * spd + (dirBias ? dirBias[2] * dirSpeed * (0.5 + 0.8 * Math.random()) : 0)
          ],
          gravity: optsD.gravity !== undefined ? optsD.gravity : 19.5,
          scale: [sBase * (0.7 + 0.6 * Math.random()), sBase * (0.45 + 0.55 * Math.random()), sBase * (0.7 + 0.6 * Math.random())],
          rot: [Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28],
          rotSpd: [(Math.random() - 0.5) * 14.0, (Math.random() - 0.5) * 14.0, (Math.random() - 0.5) * 14.0],
          col: [baseCol[0] * shade, baseCol[1] * shade, baseCol[2] * shade],
          heat: optsD.heat || 0.0,
          trailSmoke: !!optsD.trailSmoke && (i % 3 === 0),
          bouncesLeft: 2,
          age: 0,
          life: (optsD.life || 1.65) * (0.75 + Math.random() * 0.55)
        };
        if (debrisShards.length >= MAX_ACTIVE_DEBRIS) {
          debrisShards[Math.floor(Math.random() * 32)] = item;
        } else {
          debrisShards.push(item);
        }
      }
    };

    const stepParticlesAndDebris = (dt) => {
      // O(1) swap-and-pop particle physics update!
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.age += dt;
        if (p.age >= p.life) {
          particles[i] = particles[particles.length - 1];
          particles.pop();
          continue;
        }
        if (p.drag > 0) {
          const damp = Math.exp(-p.drag * dt);
          p.vel[0] *= damp;
          p.vel[2] *= damp;
        }
        p.pos[0] += p.vel[0] * dt;
        p.pos[1] += p.vel[1] * dt;
        p.pos[2] += p.vel[2] * dt;
        p.vel[1] -= p.gravity * dt;
        p.rot += p.rotSpd * dt;
        if ((p.kind === 'wdrop' || p.kind === 'wsplash') && p.pos[1] < waterSurfaceY && p.vel[1] < 0) {
          particles[i] = particles[particles.length - 1];
          particles.pop();
          continue;
        }
        if (p.pos[1] < 0.05 && p.gravity > 0 && p.vel[1] < 0 && p.kind !== 'wdrop' && p.kind !== 'wsplash') {
          p.pos[1] = 0.05;
          p.vel[1] *= -p.bounce;
          p.vel[0] *= 0.74;
          p.vel[2] *= 0.74;
        }
      }

      // Advance Ocean Impact Ripples & Pack Uniform Buffer
      for (let r = 0; r < 4; r++) {
        const rp = waterRipples[r];
        if (rp.strength > 0.005) {
          rp.age += dt;
          if (rp.age > 3.2) rp.strength = 0.0;
        }
        const o = r * 4;
        waterRippleUniform[o]     = rp.x;
        waterRippleUniform[o + 1] = rp.z;
        waterRippleUniform[o + 2] = rp.age;
        waterRippleUniform[o + 3] = rp.strength;
      }

      // O(1) swap-and-pop 3D tumbling debris physics + street bounce dust!
      for (let i = debrisShards.length - 1; i >= 0; i--) {
        const d = debrisShards[i];
        d.age += dt;
        if (d.age >= d.life) {
          debrisShards[i] = debrisShards[debrisShards.length - 1];
          debrisShards.pop();
          continue;
        }
        d.pos[0] += d.vel[0] * dt;
        d.pos[1] += d.vel[1] * dt;
        d.pos[2] += d.vel[2] * dt;
        d.vel[1] -= d.gravity * dt;
        d.rot[0] += d.rotSpd[0] * dt;
        d.rot[1] += d.rotSpd[1] * dt;
        d.rot[2] += d.rotSpd[2] * dt;
        if (d.heat > 0 && d.heat < 1.8) d.heat = Math.max(0, d.heat - dt * 0.75);
        if (d.trailSmoke && d.age < 0.75 && Math.random() < dt * 14.0) {
          spawnPuff(d.pos, 1, {
            speed: 0.4, upSpeed: 0.8, spread: 0.08, gravity: -0.25,
            size0: 0.18, size1: 0.68, color: [0.16, 0.14, 0.13, 0.34], life: 0.55
          });
        }
        if (d.pos[1] < 0.06 && d.vel[1] < 0) {
          d.pos[1] = 0.06;
          if (d.bouncesLeft > 0 && Math.abs(d.vel[1]) > 2.2) {
            d.bouncesLeft--;
            d.vel[1] *= -0.38;
            d.vel[0] *= 0.66;
            d.vel[2] *= 0.66;
            if (!EnvEngine.isWaterAt(d.pos[0], d.pos[2]) && Math.random() < 0.45) {
              spawnPuff([d.pos[0], 0.06, d.pos[2]], 1, {
                speed: 1.2, upSpeed: 0.9, spread: 0.15, gravity: 1.8,
                size0: 0.18, size1: 0.65, color: [0.38, 0.35, 0.32, 0.36], life: 0.48
              });
            }
          } else {
            d.vel[0] *= 0.82;
            d.vel[1] = 0;
            d.vel[2] *= 0.82;
            d.rotSpd[0] *= 0.85; d.rotSpd[1] *= 0.85; d.rotSpd[2] *= 0.85;
          }
        }
      }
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
      debrisShards.length = 0;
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

    function recordBeamSurfaceImpact(hitPt, surfaceKind, normal, buildingRef, dt, power, beamTint) {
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
        // High-Pressure Backlit Water Splash Fountain + Velocity-Stretched Water Droplets + Expanding Sea Ripple!
        const splashTint = beamTint === 'gold'
          ? [1.0, 0.94, 0.76]
          : (beamTint === 'blue' ? [0.70, 0.94, 1.0] : [0.92, 0.96, 0.99]);
        if (Math.random() < Math.min(1.0, dt * 30.0 * power)) {
          spawnWaterSplash(hitPt, 1.10 * power, {
            tint: splashTint,
            plumes: 4,
            drops: 16,
            spread: 1.25,
            skipMist: true
          });
        }
        // Massive 5-second boiling white water-vapor steam eruption on sea impact (proportional to giant kaiju scale)!
        if (Math.random() < Math.min(1.0, dt * 36.0 * power)) {
          spawnPuff([hitPt[0], waterSurfaceY + 0.14, hitPt[2]], 4, {
            speed: 2.4, upSpeed: 2.25, spread: 1.85, gravity: -0.30,
            size0: 1.05, size1: 3.9, color: [0.95, 0.97, 0.99, 0.56], life: 4.50
          });
          spawnPuff([hitPt[0], waterSurfaceY + 0.09, hitPt[2]], 2, {
            speed: 3.3, upSpeed: 0.90, spread: 2.4, gravity: -0.10,
            size0: 1.25, size1: 4.2, color: [0.96, 0.98, 1.0, 0.45], life: 4.40
          });
        }
        if (Math.random() < Math.min(1.0, dt * 14.0 * power)) {
          spawnShockRing([hitPt[0], waterSurfaceY + 0.05, hitPt[2]], beamTint === 'gold' ? [1.0, 0.88, 0.45] : [0.72, 0.93, 1.0], 4.4, 0.42);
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
        // Cinema Beam Impact Spallation: Directional velocity-stretched sparks, 3D molten wall/asphalt chips & billowing dust!
        if (Math.random() < Math.min(1.0, dt * 22.0 * power)) {
          spawnPuff([hitPt[0] + nrm[0] * 0.22, hitPt[1] + 0.28, hitPt[2] + nrm[2] * 0.22], 1, {
            speed: 1.8, upSpeed: 3.1, dir: nrm, dirSpeed: 2.2, spread: 0.75, gravity: -0.45,
            size0: 0.55, size1: 2.55, color: [0.24, 0.22, 0.21, 0.32], life: 1.95
          });
          spawnPuff([hitPt[0] + nrm[0] * 0.12, hitPt[1] + 0.14, hitPt[2] + nrm[2] * 0.12], 1, {
            kind: 'fireball', speed: 2.2, upSpeed: 1.8, dir: nrm, dirSpeed: 1.8, spread: 0.38, gravity: -0.6,
            size0: 0.42, size1: 1.25, color: [1.25, 0.52, 0.14, 0.78], life: 0.46
          });
        }
        if (Math.random() < Math.min(1.0, dt * 42.0 * power)) {
          // High-speed directional spark fountain splashing off the wall/street!
          spawnPuff([hitPt[0] + nrm[0] * 0.10, hitPt[1] + 0.10, hitPt[2] + nrm[2] * 0.10], 3, {
            kind: 'streak', speed: 6.5, upSpeed: 4.8, dir: nrm, dirSpeed: 9.5, spread: 0.32,
            gravity: 16.5, bounce: 0.46, size0: 0.22, size1: 0.08,
            color: Math.random() < 0.5 ? [1.6, 0.62, 0.12, 1.0] : [0.45, 0.95, 1.4, 1.0], life: 0.52
          });
        }
        if (Math.random() < Math.min(1.0, dt * 20.0 * power)) {
          // Real 3D spinning molten-edged concrete/brick spallation chips blasted off building facades & asphalt!
          const bCol = buildingRef
            ? [env.colors[buildingRef.startVert * 4], env.colors[buildingRef.startVert * 4 + 1], env.colors[buildingRef.startVert * 4 + 2]]
            : [0.22, 0.21, 0.20];
          spawnDebris([hitPt[0] + nrm[0] * 0.14, Math.max(0.14, hitPt[1]), hitPt[2] + nrm[2] * 0.14], 2, {
            speed: 4.8, upSpeed: 4.5, dir: nrm, dirSpeed: 7.2, spread: 0.35, spreadY: 0.25,
            size: buildingRef ? 0.16 : 0.13, color: bCol, heat: 1.25, life: 1.35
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
      },
      mothra: {
        hero:    { yaw: 0.62, pitch: 0.44, dist: 5.8,  off: [0.0, 0.50, 0.45] },
        head:    { yaw: 0.46, pitch: 0.28, dist: 2.55, off: [0.0, 0.56, 2.25] },
        side:    { yaw: 1.57, pitch: 0.07, dist: 7.4,  off: [0.0, 0.55, 0.0] },
        special: { yaw: 0.28, pitch: 0.56, dist: 3.10, off: [0.0, 0.62, 2.05] },
        tail:    { yaw: 2.35, pitch: 0.22, dist: 3.30, off: [0.0, 0.38, -2.15] }
      }
    };

    let showcaseCamLerp = null;
    let showcasePanOffset = [0, 0, 0];

    function setShowcasePreset(presetName, instant) {
      const roleKey = SHOWCASE_PRESETS[state.playerRole] ? state.playerRole : 'godzilla';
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

    function resetFighterCommon(roleKey) {
      const f = state.fighters[roleKey];
      if (!f || !f.anim) return;
      f.hp = f.maxHp; f.stagger = 0; f.hitFlash = 0; f.timeSinceHit = 99;
      f.silkTrapMeter = 0;
      f.cocoon.active = false; f.cocoon.timer = 0; f.cocoon.duration = 0;
      f.webSlow.timer = 0;
      f.anim.revive();
      f.anim.groundY = 0;
      f.anim.waterDepth = 0;
    }

    function resetShowcasePose(newRole) {
      if (newRole && isValidRole(newRole)) state.playerRole = newRole;
      if (state.opponentRole === state.playerRole) state.opponentRole = defaultOpponentFor(state.playerRole);
      state.winner = null;
      state.shake = 0;
      particles.length = 0;
      debrisShards.length = 0;
      activeWebs.length = 0;
      state.showcase.demoWalk = false;

      for (const k of ALL_ROLES) {
        if (!state.fighters[k] || !state.fighters[k].anim) continue;
        resetFighterCommon(k);
        const a = state.fighters[k].anim;
        a.pos = [SHOWCASE_ORIGIN[0], 0, SHOWCASE_ORIGIN[2]];
        a.yaw = a.targetYaw = 0.0;
      }
      gzAnim.overheatMode = false;
      gzAnim.breath.previewEmberLock = false;
      kgAnim.wingsSpread = true;
      kgAnim.wingSpreadBlend = 1.0;
      kgAnim.flight.energy = kgAnim.flight.maxEnergy;

      resetBuildings();
      state.cameraMode = 'free';
      setShowcasePreset('hero', true);
    }

    function resetMatch(newRole, newOpponent) {
      if (newRole && isValidRole(newRole)) state.playerRole = newRole;
      if (newOpponent === 'auto') {
        state.autoOpponent = true;
        state.opponentRole = randomOpponentFor(state.playerRole);
      } else if (newOpponent && isValidRole(newOpponent) && newOpponent !== state.playerRole) {
        state.autoOpponent = false;
        state.opponentRole = newOpponent;
      } else if (state.autoOpponent || state.opponentRole === state.playerRole || !isValidRole(state.opponentRole)) {
        state.opponentRole = randomOpponentFor(state.playerRole);
      }
      if (state.gameMode === 'showcase') {
        resetShowcasePose(state.playerRole);
        return;
      }
      state.winner = null;
      state.shake = 0;
      particles.length = 0;
      debrisShards.length = 0;
      activeWebs.length = 0;

      for (const k of ALL_ROLES) {
        if (state.fighters[k] && state.fighters[k].anim) resetFighterCommon(k);
      }

      // Spawn Player on Ginza Boulevard facing Tokyo Bay / Opponent near Seawall intersection!
      const pAnim = state.fighters[state.playerRole].anim;
      const oAnim = state.fighters[state.opponentRole].anim;
      pAnim.pos = [-3.2, 0, -2.5];
      pAnim.yaw = pAnim.targetYaw = 0.52;
      oAnim.pos = [3.6, 0, 8.2];
      oAnim.yaw = oAnim.targetYaw = -2.62;
      kgAnim.wingsSpread = (state.playerRole === 'ghidorah');

      resetBuildings();
      snapFollowCamera();
      // Battle Mode Cinema Intro Sequence: "1949 銀座" (BOTH Active Kaiju Skyward Roar!) -> "FIGHT!" (1.0s) -> Combat Unlock!
      if (state.gameMode === 'battle') {
        state.battleIntro = { active: true, phase: 'title', timer: 0, titleDur: 2.45, fightDur: 1.0, titleRoarPlayed: false, kgRoarPlayed: false, fightSfxPlayed: false };
      } else {
        state.battleIntro = { active: false, phase: 'none', timer: 0, titleDur: 2.45, fightDur: 1.0, titleRoarPlayed: false, kgRoarPlayed: false, fightSfxPlayed: false };
        if (state.gameMode === 'training') {
          audio.playRoar(state.playerRole);
        }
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
      } else if (state.playerRole === 'ghidorah') {
        const s = kgAnim.beam.state;
        return s === 'firing' ? 'firing' : s === 'charging' ? 'charging' : 'normal';
      } else if (mlAnim) {
        const s = mlAnim.silk.state;
        return s === 'firing' ? 'firing' : s === 'charging' ? 'charging' : 'normal';
      }
      return 'normal';
    }

    function snapFollowCamera() {
      const pAnim = state.fighters[state.playerRole].anim;
      cam.yaw = cam.wantYaw = pAnim.yaw + Math.PI;
      cam.pitch = cam.wantPitch = state.playerRole === 'mothra' ? 0.24 : 0.20;
      cam.dist = state.playerRole === 'ghidorah' ? 11.8 : (state.playerRole === 'mothra' ? 9.2 : 10.2);
      cam.target = [pAnim.pos[0], pAnim.pos[1] + (state.playerRole === 'mothra' ? 1.35 : 2.2), pAnim.pos[2]];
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
        } else if (state.playerRole === 'godzilla') {
          gzAnim.toggleEmberPreview();
        }
        // Mothra Larva has NO form transformation!
      } else if (e.code === 'Tab' && (state.gameMode === 'training' || state.gameMode === 'showcase')) {
        e.preventDefault();
        const nextR = state.playerRole === 'godzilla' ? 'ghidorah' : (state.playerRole === 'ghidorah' && mlAnim ? 'mothra' : 'godzilla');
        setPlayerRole(nextR);
      } else if (e.code === 'KeyV') {
        triggerPlayerRoar();
      } else if (e.code === 'KeyX' && (state.gameMode === 'training' || state.gameMode === 'showcase')) {
        const targetFighter = (state.gameMode === 'showcase' || e.shiftKey)
          ? state.fighters[state.playerRole]
          : state.fighters[state.opponentRole];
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

    let rmbHeld = false;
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
        rmbHeld = true;
        triggerPlayerBreath();
      }
    });

    window.addEventListener('mouseup', (e) => {
      showcaseDrag.active = false;
      if (e.button === 2) rmbHeld = false;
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

    // Showcase Mode Helper: Zero ALL skill cooldowns & keep Ghidorah flight stamina permanently full!
    function enforceShowcaseZeroCooldowns() {
      if (state.gameMode !== 'showcase') return;
      gzAnim.breath.cooldownLeft = 0;
      gzAnim.bite.cooldownLeft = 0;
      gzAnim.jump.cooldownLeft = 0;
      gzAnim.guard.cooldownLeft = 0;
      gzAnim.tailWhip.cooldownLeft = 0;
      kgAnim.beam.cooldownLeft = 0;
      kgAnim.bite.cooldownLeft = 0;
      kgAnim.flight.cooldownLeft = 0;
      kgAnim.evade.cooldownLeft = 0;
      kgAnim.gravWave.cooldownLeft = 0;
      kgAnim.flight.energy = kgAnim.flight.maxEnergy;
      if (mlAnim) {
        mlAnim.ram.cooldownLeft = 0;
        mlAnim.silk.cooldownLeft = 0;
        mlAnim.silkArmor.cooldownLeft = 0;
        mlAnim.webShot.cooldownLeft = 0;
        mlAnim.jump.cooldownLeft = 0;
      }
    }

    // ======================== Player Actions ========================
    function isPlayerCocooned() {
      const f = state.fighters[state.playerRole];
      return !!(f && f.cocoon && f.cocoon.active);
    }

    function triggerPlayerRoar() {
      if ((state.winner || isPlayerCocooned()) && state.gameMode !== 'showcase') return false;
      audio.unlock();
      audio.ensure();
      const anim = state.fighters[state.playerRole].anim;
      if (anim && anim.triggerRoar && anim.triggerRoar()) {
        audio.playRoar(state.playerRole);
        state.shake = Math.max(state.shake, state.playerRole === 'mothra' ? 0.12 : 0.24);
        return true;
      }
      return false;
    }

    function triggerPlayerBite() {
      if (state.winner || state.battleIntro.active || isPlayerCocooned()) return false;
      audio.ensure();
      enforceShowcaseZeroCooldowns();
      if (state.playerRole === 'godzilla') {
        if (gzAnim.triggerBite()) {
          audio.playBiteSnap(true);
          return true;
        }
      } else if (state.playerRole === 'ghidorah') {
        if (kgAnim.triggerSnakeBiteCombo()) {
          return true;
        }
      } else if (mlAnim) {
        if (mlAnim.triggerRam()) {
          if (state.cameraMode === 'follow') mlAnim.yaw = cam.yaw + Math.PI;
          audio.playMothraRam();
          return true;
        }
      }
      return false;
    }

    function triggerPlayerBreath() {
      if (state.winner || state.battleIntro.active || isPlayerCocooned()) return false;
      audio.ensure();
      enforceShowcaseZeroCooldowns();
      if (state.playerRole === 'godzilla') {
        if (state.gameMode === 'showcase' && gzAnim.breath.state === 'cooling') {
          gzAnim.breath.state = 'idle';
          gzAnim.breath.timer = 0;
        }
        if (gzAnim.triggerAtomicBreath()) {
          audio.playAtomicBreath(gzAnim.breath.chargeDuration, gzAnim.breath.fireDuration);
          return true;
        }
      } else if (state.playerRole === 'ghidorah') {
        if (state.gameMode === 'showcase' && kgAnim.beam.state === 'cooling') {
          kgAnim.beam.state = 'idle';
          kgAnim.beam.timer = 0;
        }
        if (kgAnim.triggerGravityBeams()) {
          audio.playGravityBeams(kgAnim.beam.chargeDuration, kgAnim.beam.fireDuration);
          return true;
        }
      } else if (mlAnim) {
        if (state.gameMode === 'showcase' && mlAnim.silk.state === 'cooling') {
          mlAnim.silk.state = 'idle';
          mlAnim.silk.timer = 0;
        }
        if (mlAnim.triggerSilk()) {
          // Immediately align Mothra's yaw toward camera aim so silk never sprays sideways when moving with A/D!
          if (state.cameraMode === 'follow') mlAnim.yaw = cam.yaw + Math.PI;
          audio.playSilkSpray();
          return true;
        }
      }
      return false;
    }

    function triggerPlayerJumpOrFlap() {
      if (state.winner || state.battleIntro.active || isPlayerCocooned()) return false;
      audio.ensure();
      enforceShowcaseZeroCooldowns();
      if (state.playerRole === 'godzilla') {
        if (gzAnim.triggerJump()) {
          audio.playStomp(0.9, state.gameMode !== 'showcase' && EnvEngine.isWaterAt(gzAnim.pos[0], gzAnim.pos[2]));
          return true;
        }
      } else if (state.playerRole === 'ghidorah') {
        if (state.gameMode === 'showcase' && kgAnim.flight.flapActive && kgAnim.flight.flapTimer >= 0.24) {
          kgAnim.flight.flapTimer = 0.35;
        }
        const res = kgAnim.triggerJumpOrFlap();
        if (res) {
          if (state.gameMode === 'showcase') kgAnim.flight.energy = kgAnim.flight.maxEnergy;
          if (res.mode === 'flap') audio.playWingFlap();
          else audio.playStomp(0.85, state.gameMode !== 'showcase' && EnvEngine.isWaterAt(kgAnim.pos[0], kgAnim.pos[2]));
          return true;
        }
      } else if (mlAnim) {
        if (mlAnim.triggerJump()) {
          audio.playMothraJump();
          return true;
        }
      }
      return false;
    }

    let evadeAltSign = 1;
    function triggerPlayerSkillE() {
      if (state.winner || state.battleIntro.active || isPlayerCocooned()) return false;
      audio.ensure();
      enforceShowcaseZeroCooldowns();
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
      } else if (state.playerRole === 'ghidorah') {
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
      } else if (mlAnim) {
        // Mothra E: 白絲護甲 (+30% DEF for 10s!)
        if (mlAnim.triggerSilkArmor()) {
          audio.playSilkSpray();
          spawnShockRing([mlAnim.pos[0], mlAnim.pos[1] + 0.65, mlAnim.pos[2]], [0.95, 0.98, 1.0], 2.8, 0.38);
          spawnPuff([mlAnim.pos[0], mlAnim.pos[1] + 0.70, mlAnim.pos[2]], 14, {
            speed: 2.2, upSpeed: 1.8, spread: 1.0, gravity: 0.8,
            size0: 0.34, size1: 1.35, color: [0.94, 0.97, 1.0, 0.68], life: 0.85
          });
          return true;
        }
      }
      return false;
    }

    function spawnGravityFieldRocks(center, radius) {
      debrisShards.length = 0;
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
      if (state.winner || state.battleIntro.active || isPlayerCocooned()) return false;
      audio.ensure();
      enforceShowcaseZeroCooldowns();
      if (state.playerRole === 'godzilla') {
        if (gzAnim.triggerTailWhip()) {
          audio.playTailWhip();
          return true;
        }
      } else if (state.playerRole === 'ghidorah') {
        if (kgAnim.triggerGravityWave()) {
          audio.playGravityField();
          if (state.gameMode === 'showcase') {
            spawnGravityFieldRocks(kgAnim.gravWave.fieldCenter, kgAnim.gravWave.fieldRadius);
          }
          return true;
        }
      } else if (mlAnim) {
        // Mothra Q: 蜘蛛網彈 (Launches spinning spiderweb -> 50% Slow for 5s!)
        if (mlAnim.triggerWebShot()) {
          if (state.cameraMode === 'follow') mlAnim.yaw = cam.yaw + Math.PI;
          audio.playWebShot();
          return true;
        }
      }
      return false;
    }

    function setShowCrosshair(flag) {
      state.showCrosshair = !!flag;
      return state.showCrosshair;
    }

    function setPlayerRole(role, opponentRole) {
      if (!isValidRole(role)) return;
      if (state.gameMode === 'showcase') {
        resetShowcasePose(role);
        return;
      }
      const nextOpp = (opponentRole === 'auto')
        ? 'auto'
        : ((opponentRole && isValidRole(opponentRole) && opponentRole !== role)
          ? opponentRole
          : (state.autoOpponent ? 'auto' : (state.opponentRole !== role ? state.opponentRole : 'auto')));
      resetMatch(role, nextOpp);
    }

    function setOpponentRole(oppRole) {
      if (oppRole === 'auto') {
        state.autoOpponent = true;
        if (state.gameMode !== 'showcase') {
          resetMatch(state.playerRole, 'auto');
        }
        return;
      }
      if (!isValidRole(oppRole) || oppRole === state.playerRole) return;
      state.autoOpponent = false;
      state.opponentRole = oppRole;
      if (state.gameMode !== 'showcase') {
        resetMatch(state.playerRole, oppRole);
      }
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
      const attackerKey = getFoeKey(targetKey);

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
      // Mothra Larva E Skill: 白絲護甲 (+30% Defense -> 0.70x damage taken for 10 seconds!)
      const mlArmorDef = (targetKey === 'mothra' && mlAnim && mlAnim.silkArmor && mlAnim.silkArmor.buffTimer > 0) ? 0.70 : 1.0;

      const finalDmg = dmg * downProt * biteArmorMult * combinedGzDef * mlArmorDef * atkMult * vulnDmgMult * freezeMult;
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
        spawnShockRing(hitWorldPos, sc, superArmor ? 1.9 : 2.6, 0.28);
        spawnImpactFlare(hitWorldPos, sc, 1.1, 2.5, 0.18);
        spawnPuff(hitWorldPos, 14, {
          kind: 'streak',
          speed: 8.5,
          upSpeed: 4.8,
          gravity: 15.5,
          bounce: 0.42,
          size0: 0.24,
          size1: 0.08,
          color: [sc[0] * 1.25, sc[1] * 1.25, sc[2] * 1.25, 1.0],
          life: 0.46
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
        if (target.cocoon) { target.cocoon.active = false; target.cocoon.timer = 0; }
        anim.triggerKnockdown(true);
        audio.playCrashCollapse();
        state.winner = attackerKey;
        const winnerAnim = state.fighters[state.winner] ? state.fighters[state.winner].anim : null;
        if (winnerAnim && winnerAnim.triggerRoar) winnerAnim.triggerRoar();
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
          if (typeof anim.triggerFlinch === 'function') anim.triggerFlinch(clamp(dmg / 65, 0.4, 1.0));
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

        for (const k of getActiveRoles()) {
          const a = state.fighters[k].anim;
          const d = Math.hypot(a.pos[0] - tr.x, a.pos[2] - tr.z);
          if (d <= tr.blastRadius && a.pos[1] < 2.8) {
            applyDamage(k, tr.damage, tr.stagger, [a.pos[0], a.pos[1] + 1.5, a.pos[2]], null, [0.45, 0.92, 1.0], { isEnvTrap: true, isCryoBurst: true });
            a.triggerFreeze(tr.freezeSec || 2.0);
          }
        }
      } else {
        // Hollywood / Minus-One Cinema Oil Tanker & Oil Pipe Tower Detonation!
        const isLarge = (tr.kind === 'oilTower');
        audio.playOilExplosion(isLarge);
        state.shake = Math.min(1.0, state.shake + (isLarge ? 0.95 : 0.72));

        // 1) Blinding white-amber detonation starburst + dual supersonic blast shockwaves + ground scorch!
        spawnImpactFlare([tr.x, 1.1, tr.z], [1.4, 0.85, 0.30], isLarge ? 3.2 : 2.4, isLarge ? 7.2 : 5.4, 0.28);
        spawnShockRing([tr.x, 0.12, tr.z], [1.2, 0.58, 0.14], tr.blastRadius * 1.45, 0.48);
        spawnShockRing([tr.x, 0.65, tr.z], [1.0, 0.82, 0.35], tr.blastRadius * 0.95, 0.32);
        if (scorchMarks.length >= 96) scorchMarks.shift();
        scorchMarks.push({
          pos: [tr.x, 0.032, tr.z], normal: [0, 1, 0], bx: [1, 0, 0], by: [0, 0, 1],
          radius: isLarge ? 3.4 : 2.6, age: 0, life: 5.0, seed: Math.random() * 12.0, buildingId: -1
        });

        // 2) Churning Blackbody Napalm Mushroom Fireball Column (white-hot core -> roaring orange flames -> charred soot)!
        spawnPuff([tr.x, 0.55, tr.z], isLarge ? 24 : 18, {
          kind: 'fireball', speed: isLarge ? 4.8 : 3.6, upSpeed: isLarge ? 6.8 : 5.4, drag: 1.35,
          spread: isLarge ? 1.8 : 1.3, spreadY: 0.7, gravity: -0.95,
          size0: isLarge ? 1.15 : 0.88, size1: isLarge ? 3.85 : 2.95,
          color: [1.15, 0.62, 0.18, 0.94], life: isLarge ? 1.65 : 1.38
        });
        // Ground-hugging pyroclastic fire-and-soot blast ring!
        spawnPuff([tr.x, 0.28, tr.z], isLarge ? 18 : 12, {
          kind: 'fireball', speed: isLarge ? 7.8 : 6.0, upSpeed: 1.1, drag: 2.2,
          spread: 1.1, spreadY: 0.2, gravity: 0.15,
          size0: 0.72, size1: 2.35, color: [1.05, 0.48, 0.12, 0.86], life: 0.95
        });
        // Towering lingering black oil-smoke mushroom plume!
        spawnPuff([tr.x, 1.2, tr.z], isLarge ? 26 : 18, {
          speed: isLarge ? 3.2 : 2.4, upSpeed: isLarge ? 4.8 : 3.8, drag: 0.85,
          spread: 1.6, spreadY: 0.9, gravity: -0.55,
          size0: 1.05, size1: isLarge ? 4.6 : 3.5, color: [0.09, 0.085, 0.08, 0.78], life: 2.45
        });

        // 3) 50-68 High-Velocity Ballistic Spark Streaks shooting & bouncing across Ginza!
        spawnPuff([tr.x, 0.75, tr.z], isLarge ? 64 : 48, {
          kind: 'streak', speed: isLarge ? 16.5 : 13.5, upSpeed: isLarge ? 12.5 : 10.0,
          spread: 1.2, spreadY: 0.6, gravity: 18.5, bounce: 0.46,
          size0: 0.30, size1: 0.10, color: [1.55, 0.68, 0.14, 1.0], life: 0.95
        });

        // 4) 3D Tumbling Flaming Shrapnel & Torn-Asphalt Chunks with smoke trails!
        spawnDebris([tr.x, 0.65, tr.z], isLarge ? 28 : 20, {
          speed: isLarge ? 12.5 : 9.8, upSpeed: isLarge ? 11.5 : 9.2,
          spread: 1.3, spreadY: 0.6, size: isLarge ? 0.28 : 0.22,
          palette: [[0.14, 0.13, 0.12], [0.28, 0.18, 0.14], [0.22, 0.21, 0.20]],
          heat: 1.45, trailSmoke: true, life: 1.95
        });

        for (const k of getActiveRoles()) {
          const a = state.fighters[k].anim;
          const dx = a.pos[0] - tr.x, dz = a.pos[2] - tr.z;
          const d = Math.hypot(dx, dz);
          if (d <= tr.blastRadius && a.pos[1] < 3.4) {
            const falloff = clamp(1.15 - (d / tr.blastRadius) * 0.45, 0.65, 1.0);
            const kDir = d > 0.05 ? [dx / d, 0, dz / d] : [0, 0, 1];
            applyDamage(k, tr.damage * falloff, tr.stagger * falloff, [a.pos[0], a.pos[1] + 1.5, a.pos[2]], kDir, [1.0, 0.55, 0.12], { isEnvTrap: true });
            if (k === 'ghidorah' && !kgAnim.isInvulnerable() && typeof kgAnim.applyLaunchImpulse === 'function') {
              kgAnim.applyLaunchImpulse(kDir[0] * (isLarge ? 4.4 : 3.0), kDir[2] * (isLarge ? 4.4 : 3.0), isLarge ? 0.9 : 0.5);
            } else if (k === 'mothra' && typeof a.applyLaunchImpulse === 'function') {
              a.applyLaunchImpulse(kDir[0] * (isLarge ? 5.2 : 3.6), kDir[2] * (isLarge ? 5.2 : 3.6), isLarge ? 1.0 : 0.6);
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
        b.lastCollapseEmitScale = 1.0;
        audio.playCrashCollapse();
        state.shake = Math.min(0.92, state.shake + 0.45);

        const wallR = env.colors[b.startVert * 4] || 0.32;
        const wallG = env.colors[b.startVert * 4 + 1] || 0.29;
        const wallB = env.colors[b.startVert * 4 + 2] || 0.26;
        const beamKilled = (isBlueBeam || isGoldBeam);
        const sparkCol = isBlueBeam ? [0.32, 0.92, 1.5, 1.0] : [1.45, 0.68, 0.16, 1.0];

        // 1) Ground structural shockwave + internal electrical/gas rupture flash & fireballs!
        spawnShockRing([b.x, 0.14, b.z], isBlueBeam ? [0.30, 0.86, 1.2] : [0.95, 0.62, 0.25], Math.max(b.halfX, b.halfZ) * 2.8, 0.42);
        spawnImpactFlare([b.x, b.maxH * 0.48, b.z], isBlueBeam ? [0.35, 0.88, 1.3] : [1.25, 0.65, 0.22], 1.8, 4.2, 0.24);
        spawnPuff([b.x, b.maxH * 0.42, b.z], beamKilled ? 14 : 7, {
          kind: 'fireball', speed: 4.2, upSpeed: 3.8, drag: 1.4,
          spread: b.halfX * 1.5, spreadY: b.maxH * 0.45, gravity: -0.65,
          size0: 0.78, size1: 2.45,
          color: isBlueBeam ? [0.55, 0.85, 1.25, 0.88] : [1.15, 0.56, 0.16, 0.88],
          life: 1.15
        });

        // 2) 34 Spinning 3D Concrete Slabs, Red Bricks & Scorched Masonry Chunks Blown into the Street!
        spawnDebris([b.x, b.maxH * 0.52, b.z], 34, {
          speed: 9.2, upSpeed: 8.4,
          spread: b.halfX * 1.8, spreadY: b.maxH * 0.68,
          size: 0.25,
          palette: [
            [wallR, wallG, wallB],
            [wallR * 0.72, wallG * 0.70, wallB * 0.68],
            [0.24, 0.23, 0.22],
            [0.36, 0.21, 0.16]
          ],
          heat: isBlueBeam ? 2.45 : (isGoldBeam ? 1.25 : 0.22),
          trailSmoke: beamKilled,
          life: 1.95
        });

        // 3) 28 Ballistic Snapping Power-Line / Rebar Spark Streaks!
        spawnPuff([b.x, b.maxH * 0.55, b.z], 28, {
          kind: 'streak', speed: 12.5, upSpeed: 8.8,
          spread: b.halfX * 1.6, spreadY: b.maxH * 0.5,
          gravity: 17.5, bounce: 0.44,
          size0: 0.26, size1: 0.08,
          color: sparkCol, life: 0.82
        });

        // 4) Cascading Multi-Story Pulverized Concrete Dust Column + Ground-Hugging Pyroclastic Street Surge!
        spawnPuff([b.x, b.maxH * 0.45, b.z], 18, {
          speed: 3.6, upSpeed: 3.2, drag: 0.9,
          spread: b.halfX * 1.6, spreadY: b.maxH * 0.55, gravity: 0.45,
          size0: 0.95, size1: 3.4,
          color: [0.36, 0.33, 0.30, 0.68], life: 1.75
        });
        spawnPuff([b.x, 0.22, b.z], 14, {
          speed: 5.8, upSpeed: 0.95, drag: 1.8,
          spread: b.halfX * 1.8, spreadY: 0.25, gravity: 0.15,
          size0: 0.82, size1: 3.1,
          color: [0.42, 0.39, 0.36, 0.58], life: 1.45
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
          // Progressive floor-by-floor pancake dust & flying rubble chips while collapsing!
          if ((b.lastCollapseEmitScale || 1.0) - b.collapseScale >= 0.22) {
            b.lastCollapseEmitScale = b.collapseScale;
            spawnPuff([b.x, Math.max(0.18, b.h * 0.65), b.z], 6, {
              speed: 4.4, upSpeed: 1.2, drag: 1.6, spread: b.halfX * 1.7, spreadY: 0.25, gravity: 0.25,
              size0: 0.72, size1: 2.6, color: [0.38, 0.35, 0.32, 0.52], life: 1.25
            });
            spawnDebris([b.x, Math.max(0.22, b.h * 0.75), b.z], 5, {
              speed: 6.8, upSpeed: 4.8, spread: b.halfX * 1.6, spreadY: 0.3,
              size: 0.19, color: [0.30, 0.28, 0.26], heat: 0.0, life: 1.25
            });
          }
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
      const myF = state.fighters[aiRole];
      if (!myF || !myF.anim) return {};
      const me = myF.anim;
      const foeKey = getFoeKey(aiRole);
      const foe = state.fighters[foeKey].anim;
      if (me.down.active || (me.freeze && me.freeze.active) || (me.gravLift && me.gravLift.active) || (myF.cocoon && myF.cocoon.active)) return {};

      const dx = foe.pos[0] - me.pos[0];
      const dz = foe.pos[2] - me.pos[2];
      const dist = Math.hypot(dx, dz);
      const desiredYaw = Math.atan2(dx, dz);
      const yawErr = Math.atan2(Math.sin(desiredYaw - me.yaw), Math.cos(desiredYaw - me.yaw));

      // Reactive Defensive AI Reflexes
      if (aiRole === 'godzilla') {
        const incomingDanger = (foe.gravWave && foe.gravWave.active && foe.gravWave.phase === 'charging' && dist < 8.5)
                            || (foe.beam && foe.beam.state === 'charging' && foe.beam.timer > 0.45)
                            || (foe.bite && foe.bite.active && dist < 4.5)
                            || (foe.ram && foe.ram.active && dist < 5.2);
        if (incomingDanger && me.guard.cooldownLeft <= 0 && Math.random() < dt * 3.4) {
          if (me.triggerGuard()) audio.playGuardClang(false);
        }
      } else if (aiRole === 'ghidorah') {
        const incomingDanger = (foe.tailWhip && foe.tailWhip.active && dist < 6.0)
                            || (foe.bite && foe.bite.active && dist < 5.0)
                            || (foe.breath && foe.breath.state === 'charging' && foe.breath.timer > 0.55)
                            || (foe.ram && foe.ram.active && dist < 5.0);
        if (incomingDanger && me.evade.cooldownLeft <= 0 && Math.random() < dt * 3.8) {
          if (me.triggerEvade(state.ai.strafeDir)) audio.playEvadeWhoosh();
        }
      } else if (aiRole === 'mothra') {
        if (me.silkArmor.cooldownLeft <= 0 && (myF.hp < myF.maxHp * 0.85 || dist < 6.5) && Math.random() < dt * 1.4) {
          if (me.triggerSilkArmor()) audio.playSilkSpray();
        }
      }

      state.ai.decisionTimer -= dt;
      if (state.ai.decisionTimer <= 0) {
        state.ai.decisionTimer = 0.42 + Math.random() * 0.50;
        if (Math.random() < 0.3) state.ai.strafeDir *= -1;

        if (aiRole === 'godzilla') {
          const wantOverheat = (dist > 6.5 || foe.pos[1] - foe.groundY > 1.2) && state.fighters.godzilla.hp > 260;
          if (wantOverheat !== me.overheatMode && Math.random() < 0.45) me.toggleOverheatMode();
        } else if (aiRole === 'ghidorah') {
          if (!me.flight.airborne && dist > 4.6 && dist < 8.5 && me.wingsSpread && Math.random() < 0.40) {
            me.wingsSpread = false;
          }
        }

        if (aiRole === 'mothra') {
          if (Math.abs(yawErr) < 0.55) {
            if (dist >= 4.0 && dist <= 15.0 && me.webShot.cooldownLeft <= 0 && Math.random() < 0.42) {
              if (me.triggerWebShot()) audio.playWebShot();
            } else if (dist >= 3.2 && dist <= 14.5 && me.silk.cooldownLeft <= 0 && Math.random() < 0.62) {
              if (me.triggerSilk()) audio.playSilkSpray();
            } else if (dist < 5.6 && me.ram.cooldownLeft <= 0 && Math.random() < 0.55) {
              if (me.triggerRam()) audio.playMothraRam();
            } else if (dist > 6.5 && me.jump.cooldownLeft <= 0 && Math.random() < 0.35) {
              if (me.triggerJump()) audio.playMothraJump();
            }
          }
        } else if (aiRole === 'godzilla' && dist < 5.2 && Math.abs(foe.pos[1] - me.pos[1]) < 2.8 && me.tailWhip.cooldownLeft <= 0 && Math.random() < 0.42) {
          if (me.triggerTailWhip()) audio.playTailWhip();
        } else if (Math.abs(yawErr) < 0.48) {
          if (aiRole === 'ghidorah' && dist >= 3.5 && dist <= 16.5 && !foe.down.active && me.gravWave.cooldownLeft <= 0 && Math.random() < 0.38) {
            if (me.triggerGravityWave()) audio.playGravityField();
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

      if (aiRole === 'ghidorah' && me.flight.airborne && me.wingsSpread && me.flight.velY < -0.5 && me.flight.energy > 45 && Math.random() < dt * 2.2) {
        const r = me.triggerJumpOrFlap();
        if (r && r.mode === 'flap') audio.playWingFlap();
      }

      const turn = clamp(yawErr * 2.2, -1, 1);
      let forward = 0;
      if (aiRole === 'mothra') {
        if (dist > 7.5) forward = 0.92;
        else if (dist < 3.6) forward = -0.55;
        else forward = 0.35;
      } else {
        if (dist > 4.2) forward = 0.88;
        else if (dist < 2.9) forward = -0.45;
        else forward = 0.25;
      }

      return { forward, turn };
    }

    // ======================== Step Simulation & VFX ========================
    let gzBeamHit = [0, 2, 20];
    let kgBeamHits = [[0, 2, 20], [0, 2, 20], [0, 2, 20]];
    let kgBlueGravHit = [0, 0.5, 10];
    let mlSilkHit = [0, 0.8, 12];
    let smokeTimer = 0;
    let ashMoteTimer = 0;
    let gzPrevPos = [0, 0, 0], kgPrevPos = [0, 0, 0];
    let gzVelXZ = [0, 0], kgVelXZ = [0, 0];

    function handleSurfaceImpact(pos, intensity) {
      const inStudio = (state.gameMode === 'showcase' && state.showcase.envMode === 'studio');
      const inBay = !inStudio && EnvEngine.isWaterAt(pos[0], pos[2]);
      audio.playStomp(intensity, inBay);
      if (inBay) {
        // 4-Layer Cinema Water Splash Crown + Ballistic Water Droplets + Expanding Ocean Ripple!
        spawnWaterSplash(pos, Math.max(0.65, intensity * 1.15));
      } else if (!inStudio) {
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
        const isKg = (state.playerRole === 'ghidorah');
        const isMl = (state.playerRole === 'mothra' && !!mlAnim);
        const activeAnim = state.fighters[state.playerRole].anim;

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

        // Update ONLY the showcased kaiju in-place at SHOWCASE_ORIGIN (with 0 Cooldown & Infinite Stamina!)
        enforceShowcaseZeroCooldowns();
        const showInput = { demoWalk: state.showcase.demoWalk, forward: 0, turn: 0, groundY: 0, waterDepth: 0 };
        activeAnim.update(effDt, showInput, []);
        enforceShowcaseZeroCooldowns();

        // Gently return to showcase pedestal center when not lunging/gliding
        const isMovingBurst = isGz
          ? (gzAnim.bite.active || gzAnim.jump.airborne)
          : isKg
            ? (kgAnim.bite.active || kgAnim.flight.airborne)
            : (mlAnim && (mlAnim.ram.active || mlAnim.jump.airborne || mlAnim.jump.state === 'coil'));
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
          const roleKey = SHOWCASE_PRESETS[state.playerRole] ? state.playerRole : 'godzilla';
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
        } else if (isKg) {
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
        } else if (isMl) {
          const mlEv = mlAnim.lastCombatEvents;
          for (const sl of mlEv.slams) {
            handleSurfaceImpact(sl.pos, sl.intensity * 0.55);
          }
          for (const rh of mlEv.ramHits) {
            spawnShockRing(rh.pos, [0.95, 0.90, 0.80], 2.0, 0.25);
          }
          for (const ws of mlEv.webShots) {
            activeWebs.push({
              owner: 'mothra', pos: ws.pos.slice(), dir: v3.norm([ws.dir[0], 0.04, ws.dir[2]]),
              speed: 14.5, age: 0, life: 1.4, seed: Math.random() * 6.28
            });
          }
          if (mlAnim.silk.beamPower > 0.04) {
            mlSilkHit = v3.add(mlAnim.silk.muzzleWorldPos, v3.scale(mlAnim.silk.beamDirWorld, 11.5));
            if (Math.random() < 0.45) {
              spawnPuff(mlSilkHit, 1, { speed: 1.8, upSpeed: 1.0, gravity: 1.5, size0: 0.24, size1: 0.95, color: [0.94, 0.96, 1.0, 0.58], life: 0.48 });
            }
          }
        }
        // Advance demo Spiderweb projectiles in Showcase Mode
        for (let w = activeWebs.length - 1; w >= 0; w--) {
          const wb = activeWebs[w];
          wb.age += effDt;
          wb.pos[0] += wb.dir[0] * wb.speed * effDt;
          wb.pos[1] += wb.dir[1] * wb.speed * effDt;
          wb.pos[2] += wb.dir[2] * wb.speed * effDt;
          if (wb.age >= wb.life) activeWebs.splice(w, 1);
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

        // Gentle atmospheric Ginza smoke (skipped in clean Neutral-Grey Studio Showcase Mode!)
        if (state.showcase.envMode !== 'studio') {
          smokeTimer -= effDt;
          if (smokeTimer <= 0) {
            smokeTimer = 0.26;
            const cr = env.craters[Math.floor(Math.random() * env.craters.length)];
            spawnPuff([cr.x, 0.1, cr.z], 1, {
              speed: 0.3, upSpeed: 1.1, spread: cr.r * 0.45, gravity: -0.22,
              size0: 0.5, size1: 2.1, color: [0.14, 0.12, 0.12, 0.26], life: 2.2
            });
          }
        }
        stepParticlesAndDebris(effDt);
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
          const meAnim = state.fighters[state.playerRole].anim;
          const foeAnim = state.fighters[state.opponentRole].anim;
          const dxF = foeAnim.pos[0] - meAnim.pos[0];
          const dzF = foeAnim.pos[2] - meAnim.pos[2];
          const hDist = Math.hypot(dxF, dzF);
          if (hDist > 1.2) {
            // Toe-in by atan2(shOffset, hDist) so the right-shoulder camera crosshair aims DEAD-CENTER at the enemy even at point-blank range!
            const shOff = 0.65;
            const targetCamYaw = Math.atan2(dxF, dzF) + Math.PI + Math.atan2(shOff, Math.max(3.2, hDist));
            const yDiff = Math.atan2(Math.sin(targetCamYaw - cam.wantYaw), Math.cos(targetCamYaw - cam.wantYaw));
            cam.wantYaw += yDiff * (1.0 - Math.exp(-3.6 * dt));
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

      const playerAnimRef = state.fighters[state.playerRole].anim;
      let playerAimYaw = cam.yaw + Math.PI;
      if (state.cameraMode === 'follow' && state.aim.worldPt) {
        const ax = state.aim.worldPt[0] - playerAnimRef.pos[0];
        const az = state.aim.worldPt[2] - playerAnimRef.pos[2];
        const aimHorizDist = Math.hypot(ax, az);
        // Only pull monster yaw toward crosshair worldPt when locked onto enemy OR at mid/long range (>8.5m)
        // so close-range right-shoulder parallax NEVER turns Godzilla/Ghidorah rightward!
        if (state.aim.lockedOnEnemy || aimHorizDist > 8.5) {
          playerAimYaw = Math.atan2(ax, az);
        }
      }
      const playerAimPitch = clamp(cam.pitch - 0.16, -0.40, 0.42);
      // Battle Mode Intro Countdown ("1949 銀座" + BOTH Active Kaiju Skyward Roars! -> "FIGHT!" 1.0s -> Combat Unlock!)
      if (state.battleIntro.active) {
        state.battleIntro.timer += dt;
        const bt = state.battleIntro.timer;
        if (bt < state.battleIntro.titleDur) {
          state.battleIntro.phase = 'title';
          if (!state.battleIntro.titleRoarPlayed) {
            state.battleIntro.titleRoarPlayed = true;
            const pA = state.fighters[state.playerRole].anim;
            const oA = state.fighters[state.opponentRole].anim;
            if (pA && pA.triggerRoar) pA.triggerRoar();
            if (oA && oA.triggerRoar) oA.triggerRoar();
            audio.playRoar(state.playerRole);
            state.shake = Math.max(state.shake, 0.32);
          }
          if (!state.battleIntro.kgRoarPlayed && bt >= 0.26) {
            state.battleIntro.kgRoarPlayed = true;
            audio.playRoar(state.opponentRole);
            state.shake = Math.max(state.shake, 0.28);
          }
        } else if (bt < state.battleIntro.titleDur + state.battleIntro.fightDur) {
          state.battleIntro.phase = 'fight';
          if (!state.battleIntro.fightSfxPlayed) {
            state.battleIntro.fightSfxPlayed = true;
            audio.playStomp(1.0, false);
            state.shake = Math.max(state.shake, 0.45);
          }
        } else {
          state.battleIntro.active = false;
          state.battleIntro.phase = 'none';
        }
      }

      const introLocked = !!state.battleIntro.active;
      const pInput = introLocked ? { worldMoveX: 0, worldMoveZ: 0, forward: 0, turn: 0 } : {
        worldMoveX: wmx,
        worldMoveZ: wmz,
        forward: moveFwd,
        turn: 0,
        aimYaw: state.cameraMode === 'follow' ? playerAimYaw : undefined,
        aimPitch: state.cameraMode === 'follow' ? playerAimPitch : 0
      };

      const activeRoles = getActiveRoles();
      const gzActive = isRoleActive('godzilla');
      const kgActive = isRoleActive('ghidorah');
      const mlActive = isRoleActive('mothra') && !!mlAnim;

      // Advance Cocoon Trap (3-5s immobilized + struggling!) & Spiderweb Slow (50% slow for 5s!) for active fighters
      for (const rk of activeRoles) {
        const ft = state.fighters[rk];
        if (!ft || !ft.anim) continue;
        if (ft.cocoon.active) {
          ft.cocoon.timer -= dt;
          // Continuous struggling/thrashing wiggle while wrapped in white silk!
          ft.anim.yaw += Math.sin(simTime * 26.0 + (rk === 'ghidorah' ? 1.5 : 0)) * 0.022;
          if (Math.random() < dt * 9.0) {
            spawnPuff(getTargetCenter(rk), 1, {
              speed: 1.4, upSpeed: 0.9, spread: 1.0, gravity: 0.8,
              size0: 0.28, size1: 1.05, color: [0.94, 0.96, 1.0, 0.52], life: 0.65
            });
          }
          if (ft.cocoon.timer <= 0) {
            ft.cocoon.active = false;
            ft.cocoon.timer = 0;
            spawnShockRing(getTargetCenter(rk), [0.96, 0.98, 1.0], 3.0, 0.30);
          }
        }
        if (ft.webSlow.timer > 0) {
          ft.webSlow.timer = Math.max(0, ft.webSlow.timer - dt);
        }
      }

      const buildFighterInput = (rk) => {
        const ft = state.fighters[rk];
        const raw = introLocked ? {} : (state.playerRole === rk ? Object.assign({}, pInput) : computeAIInput(dt, rk));
        if (ft.cocoon && ft.cocoon.active) {
          raw.worldMoveX = 0; raw.worldMoveZ = 0; raw.forward = 0; raw.turn = 0;
          raw.cocooned = true;
        } else if (ft.webSlow && ft.webSlow.timer > 0) {
          // Q Spiderweb Slow: 50% movement & turn reduction for 5 seconds!
          if (raw.worldMoveX) raw.worldMoveX *= 0.5;
          if (raw.worldMoveZ) raw.worldMoveZ *= 0.5;
          if (raw.forward) raw.forward *= 0.5;
          if (raw.turn) raw.turn *= 0.5;
        }
        raw.groundY = EnvEngine.getGroundHeight ? EnvEngine.getGroundHeight(ft.anim.pos[0], ft.anim.pos[2]) : 0.0;
        raw.waterDepth = EnvEngine.getWaterDepth ? EnvEngine.getWaterDepth(ft.anim.pos[0], ft.anim.pos[2]) : 0.0;
        return raw;
      };

      const gzInput = gzActive ? buildFighterInput('godzilla') : { groundY: 0, waterDepth: 0 };
      const kgInput = kgActive ? buildFighterInput('ghidorah') : { groundY: 0, waterDepth: 0 };
      const mlInput = mlActive ? buildFighterInput('mothra')   : { groundY: 0, waterDepth: 0 };

      const gzPx0 = gzAnim.pos[0], gzPz0 = gzAnim.pos[2];
      const kgPx0 = kgAnim.pos[0], kgPz0 = kgAnim.pos[2];
      if (gzActive) gzAnim.update(dt, gzInput, env.buildings);
      if (kgActive) kgAnim.update(dt, kgInput, env.buildings);
      if (mlActive) mlAnim.update(dt, mlInput, env.buildings);
      const invDt = 1.0 / Math.max(0.004, dt);
      gzVelXZ[0] = gzActive ? lerp(gzVelXZ[0], (gzAnim.pos[0] - gzPx0) * invDt, 0.35) : 0;
      gzVelXZ[1] = gzActive ? lerp(gzVelXZ[1], (gzAnim.pos[2] - gzPz0) * invDt, 0.35) : 0;
      kgVelXZ[0] = kgActive ? lerp(kgVelXZ[0], (kgAnim.pos[0] - kgPx0) * invDt, 0.35) : 0;
      kgVelXZ[1] = kgActive ? lerp(kgVelXZ[1], (kgAnim.pos[2] - kgPz0) * invDt, 0.35) : 0;

      // Continuous Wading Bow-Wake Water Spray & Chest/Hip Breaking Droplets in Tokyo Bay!
      const gzSpdXZ = Math.hypot(gzVelXZ[0], gzVelXZ[1]);
      if (gzInput.waterDepth > 0.20 && gzAnim.pos[1] < waterSurfaceY + 0.65) {
        const rate = gzSpdXZ > 0.30 ? Math.min(26.0, 7.0 + gzSpdXZ * 5.2) : 2.2;
        if (Math.random() < dt * rate) {
          const fwdX = gzSpdXZ > 0.30 ? gzVelXZ[0] / gzSpdXZ : Math.sin(gzAnim.yaw);
          const fwdZ = gzSpdXZ > 0.30 ? gzVelXZ[1] / gzSpdXZ : Math.cos(gzAnim.yaw);
          const sideSign = Math.random() < 0.5 ? -1 : 1;
          const bowPos = [
            gzAnim.pos[0] + fwdX * 0.95 - fwdZ * sideSign * 0.85,
            waterSurfaceY + 0.06,
            gzAnim.pos[2] + fwdZ * 0.95 + fwdX * sideSign * 0.85
          ];
          spawnWaterSplash(bowPos, gzSpdXZ > 0.30 ? clamp(0.45 + gzSpdXZ * 0.14, 0.45, 0.95) : 0.35, {
            plumes: gzSpdXZ > 0.30 ? 2 : 1,
            drops: gzSpdXZ > 0.30 ? 7 : 3,
            dir: [-fwdZ * sideSign * 0.8 + fwdX * 0.35, 0.4, fwdX * sideSign * 0.8 + fwdZ * 0.35],
            dirSpeed: 1.8 + gzSpdXZ * 0.65,
            spread: 0.65,
            skipRipple: gzSpdXZ < 0.85,
            skipMist: true
          });
        }
      }
      const kgSpdXZ = Math.hypot(kgVelXZ[0], kgVelXZ[1]);
      if (kgInput.waterDepth > 0.20 && kgAnim.pos[1] < waterSurfaceY + 1.35) {
        const rate = kgSpdXZ > 0.35 ? Math.min(22.0, 6.0 + kgSpdXZ * 3.8) : 2.0;
        if (Math.random() < dt * rate) {
          const fwdX = kgSpdXZ > 0.35 ? kgVelXZ[0] / kgSpdXZ : Math.sin(kgAnim.yaw);
          const fwdZ = kgSpdXZ > 0.35 ? kgVelXZ[1] / kgSpdXZ : Math.cos(kgAnim.yaw);
          const sideSign = Math.random() < 0.5 ? -1 : 1;
          spawnWaterSplash([kgAnim.pos[0] + fwdX * 1.0 - fwdZ * sideSign * 0.9, waterSurfaceY + 0.06, kgAnim.pos[2] + fwdZ * 1.0 + fwdX * sideSign * 0.9], 0.58, {
            plumes: 2, drops: 6,
            dir: [-fwdZ * sideSign, 0.35, fwdX * sideSign], dirSpeed: 2.2,
            spread: 0.85, skipRipple: true, skipMist: true
          });
        }
      }

      // Check Active Kaiju Foot/Body Contact with Interactive Traps (Oil Towers, Tanker Trucks & Cryo Towers)!
      if (env.traps) {
        for (const tr of env.traps) {
          if (tr.triggered) continue;
          for (const rk of activeRoles) {
            const a = state.fighters[rk].anim;
            const dR = Math.hypot(a.pos[0] - tr.x, a.pos[2] - tr.z);
            if (dR < tr.radius + 1.18 && a.pos[1] < tr.h + 0.35) {
              detonateTrap(tr);
              break;
            }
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
        for (const k of activeRoles) {
          const a = state.fighters[k].anim;
          if (!a.freeze.active && a.freeze.immuneTimer <= 0 && a.pos[1] < 2.2 && Math.hypot(a.pos[0] - cc.x, a.pos[2] - cc.z) <= cc.radius) {
            if (a.triggerFreeze(cc.freezeSec)) audio.playCryoBurst();
          }
        }
      }

      // Mutual Active Kaiju Body-to-Body Pushback (respects Godzilla Bite Super-Armor!)
      {
        const kA = state.playerRole, kB = state.opponentRole;
        const aA = state.fighters[kA].anim, aB = state.fighters[kB].anim;
        if (Math.abs(aA.pos[1] - aB.pos[1]) < 2.25) {
          const dx = aB.pos[0] - aA.pos[0];
          const dz = aB.pos[2] - aA.pos[2];
          const dist = Math.hypot(dx, dz) || 0.001;
          const minSep = (kA === 'mothra' || kB === 'mothra') ? 3.35 : 2.75;
          if (dist < minSep) {
            const overlap = minSep - dist;
            const nx = dx / dist, nz = dz / dist;
            const aArmor = (kA === 'godzilla' && typeof gzAnim.hasSuperArmor === 'function' && gzAnim.hasSuperArmor());
            const bArmor = (kB === 'godzilla' && typeof gzAnim.hasSuperArmor === 'function' && gzAnim.hasSuperArmor());
            const shareA = aArmor ? 0.0 : (bArmor ? 1.0 : 0.5);
            const shareB = bArmor ? 0.0 : (aArmor ? 1.0 : 0.5);
            aA.pos[0] -= nx * overlap * shareA; aA.pos[2] -= nz * overlap * shareA;
            aB.pos[0] += nx * overlap * shareB; aB.pos[2] += nz * overlap * shareB;
          }
        }
      }

      // Decay hit flashes, stagger meters & Training Mode auto HP regeneration (immortal sparring!)
      for (const k of activeRoles) {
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
      if (gzActive) {
      const gzFoeKey = getFoeKey('godzilla');
      const gzFoeAnim = state.fighters[gzFoeKey].anim;
      const gzEv = gzAnim.lastCombatEvents;
      for (const st of gzEv.stomps) handleSurfaceImpact(st.pos, st.intensity * 0.75);
      for (const sl of gzEv.slams) {
        handleSurfaceImpact(sl.pos, sl.intensity);
        state.shake = Math.max(state.shake, Math.min(0.55, 0.26 * sl.intensity));
        if (sl.type === 'gravitySlam') {
          spawnShockRing(sl.pos, [0.28, 0.78, 1.35], 6.8, 0.46);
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
          const dFoe = Math.hypot(gzFoeAnim.pos[0] - sl.pos[0], gzFoeAnim.pos[2] - sl.pos[2]);
          if (dFoe < 4.5 && gzFoeAnim.pos[1] - gzFoeAnim.groundY < 1.5) {
            applyDamage(gzFoeKey, 48, 28, getTargetCenter(gzFoeKey), v3.norm([gzFoeAnim.pos[0] - sl.pos[0], 0, gzFoeAnim.pos[2] - sl.pos[2]]), [0.85, 0.72, 0.45]);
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
          const dFoe = Math.hypot(gzFoeAnim.pos[0] - gc.pos[0], gzFoeAnim.pos[2] - gc.pos[2]);
          if (dFoe < gc.radius && (gzFoeAnim.pos[1] - gzFoeAnim.groundY) < 2.6) {
            const kDir = v3.norm([gzFoeAnim.pos[0] - gzAnim.pos[0], 0, gzFoeAnim.pos[2] - gzAnim.pos[2]]);
            const wasInvuln = gzFoeKey === 'ghidorah' && typeof kgAnim.isInvulnerable === 'function' && kgAnim.isInvulnerable();
            applyDamage(gzFoeKey, gc.dmg, gc.stagger, getTargetCenter(gzFoeKey), kDir, [0.95, 0.75, 0.40]);
            state.shake = Math.max(state.shake, 0.58);
            if (!wasInvuln && typeof gzFoeAnim.applyLaunchImpulse === 'function') {
              gzFoeAnim.applyLaunchImpulse(kDir[0] * gc.knockback * 1.9, kDir[2] * gc.knockback * 1.9, 0.65);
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
          if (EnvEngine.isWaterAt(tw.pos[0], tw.pos[2])) {
            audio.playStomp(1.4, true);
            spawnWaterSplash(tw.pos, 1.95, { plumes: 10, drops: 42, spread: 2.4 });
          } else {
            spawnPuff([tw.pos[0], gzAnim.groundY + 0.25, tw.pos[2]], 22, {
              speed: 5.2, upSpeed: 1.8, spread: 2.8, gravity: 1.5,
              size0: 0.75, size1: 2.85, color: [0.34, 0.33, 0.31, 0.55], life: 1.05
            });
          }
          const dFoe = Math.hypot(gzFoeAnim.pos[0] - tw.pos[0], gzFoeAnim.pos[2] - tw.pos[2]);
          if (dFoe < tw.radius && (gzFoeAnim.pos[1] - gzFoeAnim.groundY) < 3.0) {
            const kDir = v3.norm([gzFoeAnim.pos[0] - tw.pos[0], 0, gzFoeAnim.pos[2] - tw.pos[2]]);
            const wasInvuln = gzFoeKey === 'ghidorah' && typeof kgAnim.isInvulnerable === 'function' && kgAnim.isInvulnerable();
            applyDamage(gzFoeKey, tw.dmg, tw.stagger, getTargetCenter(gzFoeKey), kDir, [0.95, 0.78, 0.42]);
            state.shake = Math.max(state.shake, 0.72);
            if (!wasInvuln && typeof gzFoeAnim.applyLaunchImpulse === 'function') {
              gzFoeAnim.applyLaunchImpulse(kDir[0] * tw.knockback * 2.1, kDir[2] * tw.knockback * 2.1, tw.liftY);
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
        const foeCenter = getTargetCenter(gzFoeKey);
        if (v3.dist(bh.pos, foeCenter) < 3.45) {
          applyDamage(gzFoeKey, bh.isRip ? 68 : 56, bh.isRip ? 34 : 24, bh.pos, bh.dir, [0.35, 0.88, 1.0]);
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
      } // end if (gzActive)

      // Process Ghidorah Stomps, Wing Gusts, Slams, Gravity Wave Field & Triple-Viper Bite Snaps!
      if (kgActive) {
      const kgFoeKey = getFoeKey('ghidorah');
      const kgFoeAnim = state.fighters[kgFoeKey].anim;
      const kgEv = kgAnim.lastCombatEvents;
      for (const st of kgEv.stomps) handleSurfaceImpact(st.pos, st.intensity * 0.75);
      for (const wg of kgEv.wingGusts) {
        state.shake = Math.max(state.shake, 0.24);
        const overWater = EnvEngine.isWaterAt(wg.pos[0], wg.pos[2]);
        if (overWater && wg.pos[1] < waterSurfaceY + 4.4) {
          const altF = clamp(1.0 - (wg.pos[1] - waterSurfaceY) / 4.4, 0.35, 1.15);
          spawnWaterSplash([wg.pos[0], waterSurfaceY + 0.06, wg.pos[2]], 1.35 * altF, {
            plumes: 7, drops: 26, spread: 2.5
          });
          audio.playStomp(0.75 * altF, true);
        } else {
          const gSurfY = Math.max(waterSurfaceY + 0.08, kgAnim.groundY + 0.12);
          spawnPuff([wg.pos[0], gSurfY, wg.pos[2]], 14, {
            speed: 4.8, upSpeed: 1.2, spread: 2.2, gravity: 1.2,
            size0: 0.75, size1: 2.75, color: [0.36, 0.35, 0.33, 0.44], life: 0.92
          });
          if (wg.pos[1] - kgAnim.groundY < 2.2) handleSurfaceImpact([wg.pos[0], kgAnim.groundY + 0.02, wg.pos[2]], 0.72);
        }
      }
      for (const sl of kgEv.slams) {
        handleSurfaceImpact(sl.pos, sl.intensity);
        state.shake = Math.max(state.shake, Math.min(0.55, 0.26 * sl.intensity));
        spawnPuff([sl.pos[0], sl.pos[1] + 0.12, sl.pos[2]], 14, {
          speed: 3.6, upSpeed: 1.6, spread: 1.5, gravity: 1.5,
          size0: 0.60, size1: 2.3, color: [0.34, 0.33, 0.31, 0.48], life: 0.95
        });
        if (sl.type === 'jumpLand') {
          const dFoe = Math.hypot(kgFoeAnim.pos[0] - sl.pos[0], kgFoeAnim.pos[2] - sl.pos[2]);
          if (dFoe < 4.5 && kgFoeAnim.pos[1] - kgFoeAnim.groundY < 1.5) {
            applyDamage(kgFoeKey, 46, 26, getTargetCenter(kgFoeKey), v3.norm([kgFoeAnim.pos[0] - sl.pos[0], 0, kgFoeAnim.pos[2] - sl.pos[2]]), [1.0, 0.78, 0.22]);
          }
        }
      }
      for (const bs of kgEv.biteSnaps) {
        audio.playBiteSnap(bs.isFinisher);
        const foeCenter = getTargetCenter(kgFoeKey);
        if (v3.dist(bs.pos, foeCenter) < 3.55) {
          applyDamage(kgFoeKey, bs.isFinisher ? 64 : 38, bs.isFinisher ? 36 : 16, bs.pos, bs.dir, [1.0, 0.78, 0.18]);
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

      // Ghidorah Q Single-Head Blue Gravity Beam -> Enveloping Blue Lightning-Mist Vortex & Foe Levitation!
      if (kgAnim.gravWave && kgAnim.gravWave.active) {
        const gw = kgAnim.gravWave;
        const ro = kgAnim.muzzles[0].pos;
        let rd = kgAnim.muzzles[0].dir;
        const foeBodyCenter = getTargetCenter(kgFoeKey);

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
            const toFoe = v3.norm(v3.sub(foeBodyCenter, ro));
            if (v3.dot([rd[0], 0, rd[2]], [toFoe[0], 0, toFoe[2]]) > 0.55) {
              rd = v3.norm(v3.lerp(rd, toFoe, 0.88));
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
          const tFoe = raySphereHit(ro, rd, foeBodyCenter, 2.10, bestT);
          let directHitFoe = false;
          if (tFoe !== null) {
            bestT = tFoe;
            directHitFoe = true;
            hitSurfaceKind = null;
            hitGravBuilding = null;
          }
          kgBlueGravHit = v3.add(ro, v3.scale(rd, bestT));
          if (hitGravBuilding) {
            damageBuilding(hitGravBuilding, 42 * dt * (gw.beamPower || 1.0), true, false);
          }
          if (hitSurfaceKind) {
            recordBeamSurfaceImpact(kgBlueGravHit, hitSurfaceKind, hitSurfaceNormal, hitGravBuilding, dt, gw.beamPower || 1.0, 'blue');
          }
          const impactGroundY = EnvEngine.getGroundHeight ? EnvEngine.getGroundHeight(kgBlueGravHit[0], kgBlueGravHit[2]) : 0.0;
          gw.fieldCenter = [kgBlueGravHit[0], impactGroundY, kgBlueGravHit[2]];

          const splashDistFoe = Math.hypot(kgFoeAnim.pos[0] - kgBlueGravHit[0], kgFoeAnim.pos[2] - kgBlueGravHit[2]);
          if (!gw.grabEmitted && (directHitFoe || (gw.timer >= 0.18 && splashDistFoe <= gw.fieldRadius * 0.92))) {
            const vortexCenter = splashDistFoe <= gw.fieldRadius
              ? [kgFoeAnim.pos[0], kgFoeAnim.groundY, kgFoeAnim.pos[2]]
              : [kgBlueGravHit[0], impactGroundY, kgBlueGravHit[2]];
            let caught = false;
            if ((directHitFoe || splashDistFoe <= gw.fieldRadius) && (kgFoeAnim.pos[1] - kgFoeAnim.groundY) < 2.8) {
              if (kgFoeKey === 'godzilla' && typeof gzAnim.isGuarding === 'function' && gzAnim.isGuarding()) {
                if (gzAnim.isPerfectGuardWindow()) gzAnim.onPerfectGuard();
                audio.playGuardClang(true);
                spawnShockRing([gzAnim.pos[0], gzAnim.pos[1] + 1.8, gzAnim.pos[2]], [0.45, 0.96, 1.0], 4.4, 0.38);
              } else if (typeof kgFoeAnim.triggerGravitySuspension === 'function') {
                caught = kgFoeAnim.triggerGravitySuspension(gw.holdDur);
                applyDamage(kgFoeKey, 24, 18, foeBodyCenter, [rd[0], 0, rd[2]], [0.28, 0.88, 1.0]);
              }
            }
            spawnGravityFieldRocks(vortexCenter, gw.fieldRadius);
            spawnShockRing([vortexCenter[0], vortexCenter[1] + 0.18, vortexCenter[2]], [0.22, 0.84, 1.6], gw.fieldRadius * 1.18, 0.45);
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
          const foeLifted = kgFoeAnim.gravLift && kgFoeAnim.gravLift.active;
          const fc = foeLifted
            ? [kgFoeAnim.pos[0], kgFoeAnim.groundY, kgFoeAnim.pos[2]]
            : gw.fieldCenter;
          gw.fieldCenter[0] = fc[0];
          gw.fieldCenter[2] = fc[2];
          kgBlueGravHit = foeLifted
            ? [kgFoeAnim.pos[0], kgFoeAnim.pos[1] + 1.55, kgFoeAnim.pos[2]]
            : [fc[0], (EnvEngine.getGroundHeight ? EnvEngine.getGroundHeight(fc[0], fc[2]) : 0.0) + 1.5, fc[2]];
        }

        if (gw.vortexPower > 0.2) {
          const foeLifted = kgFoeAnim.gravLift && kgFoeAnim.gravLift.active;
          const fc = foeLifted ? [kgFoeAnim.pos[0], kgFoeAnim.groundY, kgFoeAnim.pos[2]] : gw.fieldCenter;
          const fr = gw.fieldRadius;
          const gy = EnvEngine.getGroundHeight ? EnvEngine.getGroundHeight(fc[0], fc[2]) : 0.0;
          if (Math.random() < dt * 22.0) {
            const ang = Math.random() * Math.PI * 2;
            const ringR = fr * (0.45 + 0.45 * Math.random());
            const tangX = -Math.sin(ang) * 2.2, tangZ = Math.cos(ang) * 2.2;
            pushParticle({
              kind: 'puff',
              pos: [fc[0] + Math.cos(ang) * ringR, gy + 0.45 + Math.random() * 2.5, fc[2] + Math.sin(ang) * ringR],
              vel: [tangX, 1.25 + Math.random() * 1.1, tangZ],
              gravity: -0.22, drag: 0, bounce: 0,
              rot: Math.random() * 6.283, rotSpd: 0.45, seed: Math.random(),
              size0: 0.95, size1: 2.45,
              color: Math.random() < 0.5 ? [0.10, 0.42, 0.85, 0.24] : [0.22, 0.65, 0.96, 0.19],
              age: 0, life: 0.70 + Math.random() * 0.30
            });
          }
          if (Math.random() < dt * 12.0) {
            spawnShockRing([fc[0], gy + 0.12 + (foeLifted ? 1.8 * Math.random() : 0), fc[2]], [0.20, 0.76, 1.55], fr * 0.96, 0.34);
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
        const dFoe = Math.hypot(kgFoeAnim.pos[0] - gc[0], kgFoeAnim.pos[2] - gc[2]);
        let caught = false;
        if (dFoe <= gr && (kgFoeAnim.pos[1] - kgFoeAnim.groundY) < 2.6) {
          if (kgFoeKey === 'godzilla' && typeof gzAnim.isGuarding === 'function' && gzAnim.isGuarding()) {
            if (gzAnim.isPerfectGuardWindow()) gzAnim.onPerfectGuard();
            audio.playGuardClang(true);
            spawnShockRing([gzAnim.pos[0], gzAnim.pos[1] + 1.8, gzAnim.pos[2]], [0.45, 0.96, 1.0], 4.2, 0.38);
          } else if (typeof kgFoeAnim.triggerGravitySuspension === 'function') {
            caught = kgFoeAnim.triggerGravitySuspension(kgAnim.gravWave.holdDur);
          }
        }
        kgAnim.notifyGravityWaveCaught(caught);
      }
      if (kgEv.gravitySlamCmd && typeof kgFoeAnim.forceGravitySlam === 'function') {
        kgFoeAnim.forceGravitySlam();
      }
      } // end if (kgActive)

      // Hold RMB auto rapid-fire silk for Mothra Larva!
      if (rmbHeld && state.playerRole === 'mothra' && mlActive && !introLocked && !state.winner && mlAnim.silk.state === 'idle' && mlAnim.silk.cooldownLeft <= 0) {
        triggerPlayerBreath();
      }

      // Process Mothra Larva Ram, Jump Landing, Q Spiderweb Projectile & RMB Rapid Silk Spray!
      if (mlActive) {
        const mlFoeKey = getFoeKey('mothra');
        const mlFoeAnim = state.fighters[mlFoeKey].anim;
        const mlEv = mlAnim.lastCombatEvents;
        const mlFwdX = Math.sin(mlAnim.yaw), mlFwdZ = Math.cos(mlAnim.yaw);
        const mlFwdHoriz = [mlFwdX, 0, mlFwdZ];

        // Ironclad forward-only aim helper: guarantees Silk & Spiderweb NEVER spray backward even at point-blank range!
        const computeMothraForwardAim = (ro, foeCtr) => {
          const toFoe = v3.sub(foeCtr, ro);
          const foeDist = v3.len(toFoe);
          const toFoeDir = foeDist > 0.15 ? v3.scale(toFoe, 1 / foeDist) : mlFwdHoriz;
          const foeInFrontOfMouth = v3.dot(toFoeDir, mlFwdHoriz) > 0.48;
          if (state.playerRole === 'mothra' && state.cameraMode === 'follow') {
            const camFwd = v3.norm([-Math.sin(cam.yaw) * Math.cos(cam.pitch), clamp(-Math.sin(cam.pitch) + 0.14, -0.10, 0.34), -Math.cos(cam.yaw) * Math.cos(cam.pitch)]);
            const aimVec = v3.sub(state.aim.worldPt, ro);
            const aimDist = v3.len(aimVec);
            const toAimDir = aimDist > 0.25 ? v3.scale(aimVec, 1 / aimDist) : camFwd;
            const aimInFrontOfMouth = v3.dot(toAimDir, mlFwdHoriz) > 0.55;
            let dir = camFwd;
            if (state.aim.lockedOnEnemy && aimInFrontOfMouth) {
              dir = toAimDir;
            } else if (foeInFrontOfMouth && foeDist < 15.0 && v3.dot([camFwd[0], 0, camFwd[2]], [toFoeDir[0], 0, toFoeDir[2]]) > 0.72) {
              dir = toFoeDir;
            } else if (aimInFrontOfMouth && aimDist > 2.4) {
              dir = toAimDir;
            }
            if (v3.dot(dir, mlFwdHoriz) < 0.55) {
              dir = v3.norm([mlFwdX, clamp(camFwd[1], 0.02, 0.28), mlFwdZ]);
            }
            if (dir[1] < -0.14 && !state.aim.lockedOnEnemy) {
              dir = v3.norm([dir[0], -0.02, dir[2]]);
            }
            return dir;
          }
          return foeInFrontOfMouth ? toFoeDir : v3.norm([mlFwdX, 0.08, mlFwdZ]);
        };

        for (const sl of mlEv.slams) {
          handleSurfaceImpact(sl.pos, sl.intensity * 0.55);
          if (sl.type === 'gravitySlam') {
            audio.playCrashCollapse();
            state.shake = Math.max(state.shake, 0.65);
            applyDamage('mothra', 65, 0, getTargetCenter('mothra'), null, [0.35, 0.82, 1.0], { ignoreDownMult: true });
          }
        }
        for (const rh of mlEv.ramHits) {
          const foeCtr = getTargetCenter(mlFoeKey);
          const dFoe = Math.hypot(mlFoeAnim.pos[0] - rh.pos[0], mlFoeAnim.pos[2] - rh.pos[2]);
          if (dFoe < 3.65 && Math.abs(mlFoeAnim.pos[1] - mlAnim.pos[1]) < 2.6) {
            applyDamage(mlFoeKey, rh.dmg, rh.stagger, foeCtr, rh.dir, [0.98, 0.92, 0.78]);
            audio.playStomp(0.85, false);
            spawnPuff(rh.pos, 10, {
              speed: 3.4, upSpeed: 2.2, spread: 0.7, gravity: 2.2,
              size0: 0.35, size1: 1.45, color: [0.92, 0.88, 0.82, 0.55], life: 0.72
            });
          } else {
            spawnShockRing(rh.pos, [0.92, 0.88, 0.78], 1.6, 0.22);
          }
        }
        for (const ws of mlEv.webShots) {
          const foeCtr = getTargetCenter(mlFoeKey);
          const wDir = computeMothraForwardAim(ws.pos, foeCtr);
          activeWebs.push({
            owner: 'mothra', pos: ws.pos.slice(), dir: wDir,
            speed: 20.0, age: 0, life: 1.55, seed: Math.random() * 6.28
          });
        }
        // RMB Rapid-Fire Silk Spray Raycast (Zero backward spray, reliable point-blank + mid-range hit!)
        if (mlAnim.silk.beamPower > 0.03) {
          const ro = mlAnim.silk.muzzleWorldPos;
          const foeCtr = getTargetCenter(mlFoeKey);
          const rd = computeMothraForwardAim(ro, foeCtr);
          let bestT = 17.5;
          const surfMl = raySurfaceHit(ro, rd, bestT);
          if (surfMl && surfMl.t > 1.2) bestT = surfMl.t;
          for (const b of env.buildings) {
            if (b.destroyed) continue;
            const tb = rayBoxHitWithNormal(ro, rd, [b.x - b.halfX, 0, b.z - b.halfZ], [b.x + b.halfX, b.h, b.z + b.halfZ], bestT);
            if (tb !== null && tb.t > 0.6 && tb.t < bestT) bestT = tb.t;
          }
          const foeRad = getTargetRadius(mlFoeKey) + 0.50;
          const tFoe = raySphereHit(ro, rd, foeCtr, foeRad, bestT);
          const pointBlankHit = (v3.dist(ro, foeCtr) <= foeRad + 0.55) && (v3.dot(v3.norm([mlFoeAnim.pos[0] - mlAnim.pos[0], 0, mlFoeAnim.pos[2] - mlAnim.pos[2]]), mlFwdHoriz) > 0.45);
          if (tFoe !== null || pointBlankHit) {
            bestT = tFoe !== null ? Math.max(1.2, tFoe) : 1.65;
            const hitPt = v3.add(ro, v3.scale(rd, bestT));
            if (!mlAnim.silk.hitApplied) {
              mlAnim.silk.hitApplied = true;
              applySilkHit(mlFoeKey, hitPt, [rd[0], 0, rd[2]]);
            }
          }
          mlSilkHit = v3.add(ro, v3.scale(rd, Math.max(1.2, bestT)));
          if (Math.random() < 0.50) {
            spawnPuff(mlSilkHit, 1, {
              speed: 1.8, upSpeed: 1.2, spread: 0.28, gravity: 2.0,
              size0: 0.20, size1: 0.78, color: [0.95, 0.97, 1.0, 0.60], life: 0.38
            });
          }
        }
      }

      // Advance Spinning 3D Spiderweb Projectiles (Q Skill -> 50% Slow for 5s on hit!)
      for (let w = activeWebs.length - 1; w >= 0; w--) {
        const wb = activeWebs[w];
        wb.age += dt;
        wb.pos[0] += wb.dir[0] * wb.speed * dt;
        wb.pos[1] += wb.dir[1] * wb.speed * dt;
        wb.pos[2] += wb.dir[2] * wb.speed * dt;
        const tgtKey = getFoeKey(wb.owner);
        const tgtCtr = getTargetCenter(tgtKey);
        const hitDist = getTargetRadius(tgtKey) + 0.95;
        let remove = wb.age >= wb.life || wb.pos[1] < -0.5;
        if (v3.dist(wb.pos, tgtCtr) < hitDist) {
          applyWebSlow(tgtKey, wb.pos.slice(), [wb.dir[0], 0, wb.dir[2]]);
          remove = true;
        }
        if (!remove) {
          for (const b of env.buildings) {
            if (!b.destroyed && Math.abs(wb.pos[0] - b.x) < b.halfX + 0.4 && Math.abs(wb.pos[2] - b.z) < b.halfZ + 0.4 && wb.pos[1] < b.h) {
              spawnPuff(wb.pos, 8, { speed: 2.2, upSpeed: 1.4, gravity: 1.5, size0: 0.3, size1: 1.2, color: [0.95, 0.97, 1.0, 0.6], life: 0.6 });
              remove = true;
              break;
            }
          }
        }
        if (remove) activeWebs.splice(w, 1);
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

      // Process Godzilla Continuous Atomic Breath Raycast (Parallax-Safe Close-Range Aim!)
      if (gzActive && gzAnim.breath.beamPower > 0.05) {
        const gzFoeKey = getFoeKey('godzilla');
        const gzFoeTarget = getTargetCenter(gzFoeKey);
        const ro = gzAnim.breath.muzzleWorldPos;
        let rd = gzAnim.breath.beamDirWorld;
        if (state.playerRole === 'godzilla' && state.cameraMode === 'follow') {
          const aimVec = v3.sub(state.aim.worldPt, ro);
          const aimDist = v3.len(aimVec);
          const toFoe = v3.sub(gzFoeTarget, ro);
          const foeDist = v3.len(toFoe);
          const toFoeDir = foeDist > 0.1 ? v3.scale(toFoe, 1 / foeDist) : rd;
          if (state.aim.lockedOnEnemy && aimDist > 0.4) {
            const toAim = v3.scale(aimVec, 1 / aimDist);
            if (v3.dot(rd, toAim) > 0.45) rd = v3.norm(v3.lerp(rd, toAim, 0.95));
          } else if (foeDist < 10.0 && v3.dot(rd, toFoeDir) > 0.88) {
            rd = v3.norm(v3.lerp(rd, toFoeDir, 0.85));
          } else if (aimDist > 7.5) {
            const toAim = v3.scale(aimVec, 1 / aimDist);
            if (v3.dot(rd, toAim) > 0.85) rd = v3.norm(v3.lerp(rd, toAim, 0.78));
          }
        } else {
          const toFoeDir = v3.norm(v3.sub(gzFoeTarget, ro));
          if (v3.dot([rd[0], 0, rd[2]], [toFoeDir[0], 0, toFoeDir[2]]) > 0.82) {
            rd = v3.norm([rd[0], lerp(rd[1], toFoeDir[1], 0.75), rd[2]]);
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
        const tFoe = raySphereHit(ro, rd, gzFoeTarget, getTargetRadius(gzFoeKey), bestT);
        if (tFoe !== null) {
          bestT = tFoe;
          hitBuilding = null; hitTrap = null; hitSurfaceKind = null;
          const hitPt = v3.add(ro, v3.scale(rd, bestT));
          applyDamage(gzFoeKey, 128 * dt * gzAnim.breath.beamPower, 46 * dt, Math.random() < 0.35 ? hitPt : null, [rd[0], 0, rd[2]], [0.25, 0.86, 1.0]);
        } else if (hitTrap) {
          detonateTrap(hitTrap);
        } else if (hitBuilding) {
          damageBuilding(hitBuilding, 95 * dt * gzAnim.breath.beamPower, true, false);
        }
        gzBeamHit = v3.add(ro, v3.scale(rd, bestT));
        if (hitSurfaceKind) {
          recordBeamSurfaceImpact(gzBeamHit, hitSurfaceKind, hitSurfaceNormal, hitBuilding, dt, gzAnim.breath.beamPower, 'blue');
        }
        if (Math.random() < 0.85) {
          spawnPuff(gzBeamHit, 2, {
            kind: 'streak', speed: 8.2, upSpeed: 5.2, dir: hitSurfaceNormal, dirSpeed: 6.5,
            gravity: 16.0, bounce: 0.45, size0: 0.24, size1: 0.07, color: [0.35, 0.92, 1.5, 1.0], life: 0.42
          });
        }
      }

      // Godzilla Post-Breath Chest Charcoal Ember Rising Sparks!
      if (gzActive && gzAnim.breath.chestEmber > 0.15 && Math.random() < gzAnim.breath.chestEmber * 0.55) {
        spawnPuff(gzAnim.breath.chestWorldPos, 1, {
          kind: 'spark', speed: 0.8, upSpeed: 1.9, spread: 0.35, gravity: -0.6,
          size0: 0.14, size1: 0.03, color: [1.4, 0.38, 0.05, 1.0], life: 0.65
        });
      }

      // Process Ghidorah Triple Golden Gravity Beams Raycast (Guided by Damped Crosshair when Player!)
      if (kgActive && kgAnim.beam.beamPower > 0.05) {
        const kgFoeKey = getFoeKey('ghidorah');
        const foeTarget = getTargetCenter(kgFoeKey);
        for (let m = 0; m < 3; m++) {
          const ro = kgAnim.muzzles[m].pos;
          let rd = kgAnim.muzzles[m].dir;
          if (state.playerRole === 'ghidorah' && state.cameraMode === 'follow') {
            const spreadOff = m === 0 ? [0, 0.08, 0] : m === 1 ? [0.28, -0.04, 0] : [-0.28, -0.04, 0];
            const aimVec = v3.sub(v3.add(state.aim.worldPt, spreadOff), ro);
            const aimDist = v3.len(aimVec);
            const toFoe = v3.sub(foeTarget, ro);
            const foeDist = v3.len(toFoe);
            const toFoeDir = foeDist > 0.1 ? v3.scale(toFoe, 1 / foeDist) : rd;
            if (state.aim.lockedOnEnemy && aimDist > 0.4) {
              const toAim = v3.scale(aimVec, 1 / aimDist);
              if (v3.dot(rd, toAim) > 0.45) rd = v3.norm(v3.lerp(rd, toAim, 0.94));
            } else if (foeDist < 10.0 && v3.dot(rd, toFoeDir) > 0.88) {
              rd = v3.norm(v3.lerp(rd, toFoeDir, 0.82));
            } else if (aimDist > 7.5) {
              const toAim = v3.scale(aimVec, 1 / aimDist);
              if (v3.dot(rd, toAim) > 0.85) rd = v3.norm(v3.lerp(rd, toAim, 0.76));
            }
          } else {
            const toFoeDir = v3.norm(v3.sub(foeTarget, ro));
            if (v3.dot([rd[0], 0, rd[2]], [toFoeDir[0], 0, toFoeDir[2]]) > 0.78) {
              rd = v3.norm(v3.lerp(rd, toFoeDir, 0.72));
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
          const tFoe = raySphereHit(ro, rd, foeTarget, getTargetRadius(kgFoeKey), bestT);
          if (tFoe !== null) {
            bestT = tFoe;
            hitB = null; hitTr = null; hitSurfaceKind = null;
            const hitPt = v3.add(ro, v3.scale(rd, bestT));
            applyDamage(kgFoeKey, 44 * dt * kgAnim.beam.beamPower, 16 * dt, Math.random() < 0.22 ? hitPt : null, [rd[0], 0, rd[2]], [1.0, 0.82, 0.20]);
          } else if (hitTr) {
            detonateTrap(hitTr);
          } else if (hitB) {
            damageBuilding(hitB, 38 * dt * kgAnim.beam.beamPower, false, true);
          }
          kgBeamHits[m] = v3.add(ro, v3.scale(rd, bestT));
          if (hitSurfaceKind) {
            recordBeamSurfaceImpact(kgBeamHits[m], hitSurfaceKind, hitSurfaceNormal, hitB, dt, kgAnim.beam.beamPower * 0.78, 'gold');
          }
          if (Math.random() < 0.55) {
            spawnPuff(kgBeamHits[m], 2, {
              kind: 'streak', speed: 7.8, upSpeed: 4.8, dir: hitSurfaceNormal, dirSpeed: 6.0,
              gravity: 16.0, bounce: 0.45, size0: 0.22, size1: 0.07, color: [1.35, 0.92, 0.24, 1.0], life: 0.40
            });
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
        const pRef = state.fighters[state.playerRole].anim.pos;
        if (Math.random() < 0.45) {
          // Wide, low-drifting pale silver-grey Ginza smoke/dust banks rolling across streets!
          pushParticle({
            kind: 'puff',
            pos: [pRef[0] + (Math.random() - 0.5) * 28.0, 0.45 + Math.random() * 2.2, pRef[2] + (Math.random() - 0.5) * 28.0],
            vel: [0.85 + Math.random() * 0.65, 0.04 + Math.random() * 0.12, -0.45 + Math.random() * 0.50],
            gravity: 0.0,
            drag: 0,
            bounce: 0,
            rot: Math.random() * 6.283,
            rotSpd: 0.18,
            seed: Math.random(),
            size0: 1.85,
            size1: 4.40,
            color: [0.46, 0.48, 0.49, 0.16],
            age: 0,
            life: 2.6 + Math.random() * 1.4
          });
        } else {
          // Drifting airborne soot & ash motes
          pushParticle({
            kind: 'puff',
            pos: [pRef[0] + (Math.random() - 0.5) * 24.0, 0.6 + Math.random() * 5.2, pRef[2] + (Math.random() - 0.5) * 24.0],
            vel: [0.75 + Math.random() * 0.65, -0.06 + Math.random() * 0.22, -0.35 + Math.random() * 0.45],
            gravity: 0.0,
            drag: 0,
            bounce: 0,
            rot: Math.random() * 6.283,
            rotSpd: 0.35,
            seed: Math.random(),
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

      // Update Particles & 3D Ballistic Debris Shards (O(1) Swap-Pop Pool!)
      stepParticlesAndDebris(dt);

      // Update Damped Over-The-Shoulder Action Camera Target!
      const pAnim = state.fighters[state.playerRole].anim;
      if (state.cameraMode === 'follow') {
        const shRightX = Math.cos(cam.yaw) * 0.65;
        const shRightZ = -Math.sin(cam.yaw) * 0.65;
        const tx = pAnim.pos[0] + shRightX;
        const ty = pAnim.pos[1] + (state.playerRole === 'ghidorah' ? 2.45 : (state.playerRole === 'mothra' ? 1.35 : 2.25));
        const tz = pAnim.pos[2] + shRightZ;
        cam.target[0] = lerp(cam.target[0], tx, 1 - Math.exp(-8.0 * dt));
        cam.target[1] = lerp(cam.target[1], ty, 1 - Math.exp(-7.5 * dt));
        cam.target[2] = lerp(cam.target[2], tz, 1 - Math.exp(-8.0 * dt));
      }
    }

    // ======================== WebGL2 Render Frame (Early-Z + Zero-Lookup + GPU-Instanced VFX) ========================
    const sunDir = v3.norm([-0.52, 0.68, 0.52]);
    let adaptiveDprScale = 1.0;

    function renderFrame(nowSec) {
      const baseMaxDpr = isTouchDevice ? 0.92 : 1.85;
      const dpr = Math.min(window.devicePixelRatio || 1, baseMaxDpr) * adaptiveDprScale;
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
        // Start aim ray past the player's muzzle plane so right-shoulder camera parallax never pulls close-range breath rightward!
        const startT = Math.max(2.6, safeDist + 0.85);
        const rayStart = v3.add(eye, v3.scale(aimDir, startT));

        let bestAimT = 26.0;
        if (aimDir[1] < -0.01) {
          const tg = (0.02 - rayStart[1]) / aimDir[1];
          if (tg > 2.8 && tg < bestAimT) bestAimT = tg;
        }
        for (let i = 0; i < env.buildings.length; i++) {
          const b = env.buildings[i];
          if (b.destroyed) continue;
          const tb = rayBoxHit(rayStart, aimDir, [b.x - b.halfX, 0, b.z - b.halfZ], [b.x + b.halfX, b.h, b.z + b.halfZ], bestAimT);
          if (tb !== null && tb > 2.2 && tb < bestAimT) bestAimT = tb;
        }
        const foeCenter = getTargetCenter(state.opponentRole);
        const tFoe = raySphereHit(rayStart, aimDir, foeCenter, getTargetRadius(state.opponentRole) + 0.35, bestAimT);
        if (tFoe !== null) {
          bestAimT = tFoe;
          state.aim.lockedOnEnemy = true;
        } else {
          state.aim.lockedOnEnemy = false;
        }
        state.aim.worldPt = v3.add(rayStart, v3.scale(aimDir, bestAimT));
      }

      // ======================== PASS 1: OPAQUE GEOMETRY FIRST (for Early-Z Rejection!) ========================
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);

      // 1a) Draw Clean Neutral-Grey Studio Floor OR 1949 Bombed-Out Ginza Land, Ruins, Wako Clock Tower & Sunk Ships
      const isStudio = (isShowcase && state.showcase.envMode === 'studio');
      if (isStudio) {
        gl.useProgram(progStudioFloor);
        gl.uniformMatrix4fv(uSF.uViewProj, false, vp);
        gl.uniform3fv(uSF.uCamPos, eye);
        gl.bindVertexArray(vaoStudioFloor);
        gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
      } else {
        gl.useProgram(progEnv);
        gl.uniformMatrix4fv(uEnv.uViewProj, false, vp);
        gl.uniform3fv(uEnv.uCamPos, eye);
        gl.uniform3fv(uEnv.uSunDir, sunDir);
        gl.uniform1f(uEnv.uTime, nowSec);
        gl.uniform1f(uEnv.uGzBeamPwr, gzAnim.breath.beamPower);
        gl.uniform3fv(uEnv.uGzMuzzle, gzAnim.breath.muzzleWorldPos);
        gl.uniform3fv(uEnv.uGzHit, gzBeamHit);
        gl.uniform1f(uEnv.uKgBeamPwr, kgAnim.beam.beamPower);
        gl.uniform3fv(uEnv.uKgHit0, kgBeamHits[0]);
        gl.uniform3fv(uEnv.uKgHit1, kgBeamHits[1]);
        gl.uniform3fv(uEnv.uKgHit2, kgBeamHits[2]);
        gl.bindVertexArray(vaoEnv);
        gl.drawElements(gl.TRIANGLES, env.indices.length, envIdxType, 0);
      }

      const showGz = isRoleActive('godzilla');
      const showKg = isRoleActive('ghidorah');
      const showMl = isRoleActive('mothra') && !!mlAnim && !!progMl;

      // 1b) Draw Godzilla Skinned Mesh
      if (showGz) {
        gl.useProgram(progGz);
        gl.uniformMatrix4fv(uGz.uViewProj, false, vp);
        gl.uniformMatrix4fv(uGz['uBones[0]'], false, gzAnim.skinMatrices);
        gl.uniform1i(uGz.uShadowPass, 0);
        gl.uniform1f(uGz.uShadowY, isStudio ? 0.012 : ((gzAnim.groundY < -0.10) ? (gzAnim.groundY + 0.035) : 0.028));
        gl.uniform3fv(uGz.uCamPos, eye);
        gl.uniform3fv(uGz.uSunDir, sunDir);
        gl.uniform1f(uGz.uTime, nowSec);
        gl.uniform1f(uGz.uDorsalProgress, gzAnim.breath.dorsalProgress);
        gl.uniform1f(uGz.uDorsalIntensity, gzAnim.breath.dorsalIntensity);
        gl.uniform1f(uGz.uMouthGlow, gzAnim.breath.mouthGlow);
        gl.uniform1f(uGz.uBeamPower, gzAnim.breath.beamPower);
        gl.uniform1f(uGz.uChestEmber, gzAnim.breath.chestEmber);
        gl.uniform1f(uGz.uHitFlash, state.fighters.godzilla.hitFlash);
        gl.uniform1f(uGz.uFreezeLevel, gzAnim.freeze ? gzAnim.freeze.level : 0.0);
        gl.uniform1f(uGz.uGuardGlow, gzAnim.guard ? gzAnim.guard.blend : 0.0);
        gl.uniform1i(uGz.uStudioMode, isStudio ? 1 : 0);
        gl.uniform3fv(uGz.uMuzzlePos, gzAnim.breath.muzzleWorldPos);
        gl.uniform3fv(uGz.uChestPos, gzAnim.breath.chestWorldPos);
        gl.bindVertexArray(gzGL.vao);
        gl.drawElements(gl.TRIANGLES, gzGL.count, gzGL.type, 0);
      }

      // 1c) Draw King Ghidorah Skinned Mesh
      if (showKg) {
        gl.useProgram(progKg);
        gl.uniformMatrix4fv(uKg.uViewProj, false, vp);
        gl.uniformMatrix4fv(uKg['uBones[0]'], false, kgAnim.skinMatrices);
        gl.uniform1i(uKg.uShadowPass, 0);
        gl.uniform1f(uKg.uShadowY, isStudio ? 0.012 : ((kgAnim.groundY < -0.10) ? (kgAnim.groundY + 0.035) : 0.028));
        gl.uniform3fv(uKg.uCamPos, eye);
        gl.uniform3fv(uKg.uSunDir, sunDir);
        gl.uniform1f(uKg.uTime, nowSec);
        gl.uniform1f(uKg.uNeckProgress, kgAnim.beam.neckProgress);
        gl.uniform1f(uKg.uNeckIntensity, kgAnim.beam.neckIntensity);
        gl.uniform1f(uKg.uMouthGlow, kgAnim.beam.mouthGlow);
        gl.uniform1f(uKg.uBeamPower, kgAnim.beam.beamPower);
        gl.uniform1f(uKg.uResidualSpark, kgAnim.beam.residualSpark);
        gl.uniform1f(uKg.uHitFlash, state.fighters.ghidorah.hitFlash);
        gl.uniform1f(uKg.uFreezeLevel, kgAnim.freeze ? kgAnim.freeze.level : 0.0);
        gl.uniform1f(uKg.uEvadeGlow, 0.0);
        gl.uniform1f(uKg.uBlueGravGlow, kgAnim.gravWave ? (kgAnim.gravWave.neckBlueGlow || 0.0) : 0.0);
        gl.uniform1i(uKg.uStudioMode, isStudio ? 1 : 0);
        gl.uniform3fv(uKg.uMuzzle0, kgAnim.muzzles[0].pos);
        gl.uniform3fv(uKg.uMuzzle1, kgAnim.muzzles[1].pos);
        gl.uniform3fv(uKg.uMuzzle2, kgAnim.muzzles[2].pos);
        gl.bindVertexArray(kgGL.vao);
        gl.drawElements(gl.TRIANGLES, kgGL.count, kgGL.type, 0);
      }

      // 1c-2) Draw Mothra Larva Skinned Mesh
      if (showMl) {
        gl.useProgram(progMl);
        gl.uniformMatrix4fv(uMl.uViewProj, false, vp);
        gl.uniformMatrix4fv(uMl['uBones[0]'], false, mlAnim.skinMatrices);
        gl.uniform1i(uMl.uShadowPass, 0);
        gl.uniform1f(uMl.uShadowY, isStudio ? 0.012 : ((mlAnim.groundY < -0.10) ? (mlAnim.groundY + 0.035) : 0.028));
        gl.uniform3fv(uMl.uCamPos, eye);
        gl.uniform3fv(uMl.uSunDir, sunDir);
        gl.uniform1f(uMl.uTime, nowSec);
        gl.uniform1f(uMl.uSilkPower, mlAnim.silk ? mlAnim.silk.beamPower : 0.0);
        gl.uniform1f(uMl.uSilkArmorGlow, mlAnim.silkArmor ? mlAnim.silkArmor.glow : 0.0);
        gl.uniform1f(uMl.uHitFlash, state.fighters.mothra.hitFlash);
        gl.uniform1f(uMl.uFreezeLevel, mlAnim.freeze ? mlAnim.freeze.level : 0.0);
        gl.uniform1i(uMl.uStudioMode, isStudio ? 1 : 0);
        gl.bindVertexArray(mlGL.vao);
        gl.drawElements(gl.TRIANGLES, mlGL.count, mlGL.type, 0);
      }

      // 1d) Hardware-Instanced 3D Concrete/Brick Rubble, Shrapnel & Gravity-Levitated Blocks (1 single draw call!)
      if (levitatingRocks.length > 0 || debrisShards.length > 0) {
        let rCount = 0;
        for (let i = 0; i < levitatingRocks.length && rCount < MAX_INST_ROCKS; i++) {
          const rk = levitatingRocks[i];
          const o = rCount * 16;
          instRockData[o]     = rk.pos[0];   instRockData[o + 1]  = rk.pos[1];   instRockData[o + 2]  = rk.pos[2];   instRockData[o + 3]  = -1.0;
          instRockData[o + 4] = rk.scale[0]; instRockData[o + 5]  = rk.scale[1]; instRockData[o + 6]  = rk.scale[2]; instRockData[o + 7]  = 1.0;
          instRockData[o + 8] = rk.rot[0];   instRockData[o + 9]  = rk.rot[1];   instRockData[o + 10] = rk.rot[2];   instRockData[o + 11] = 0.0;
          instRockData[o + 12]= rk.col[0];   instRockData[o + 13] = rk.col[1];   instRockData[o + 14] = rk.col[2];   instRockData[o + 15] = 1.0;
          rCount++;
        }
        for (let i = 0; i < debrisShards.length && rCount < MAX_INST_ROCKS; i++) {
          const d = debrisShards[i];
          const u = d.age / d.life;
          const shrink = u > 0.80 ? Math.max(0.05, 1.0 - (u - 0.80) / 0.20) : 1.0;
          const o = rCount * 16;
          instRockData[o]     = d.pos[0];            instRockData[o + 1]  = d.pos[1];            instRockData[o + 2]  = d.pos[2];            instRockData[o + 3]  = d.heat;
          instRockData[o + 4] = d.scale[0] * shrink; instRockData[o + 5]  = d.scale[1] * shrink; instRockData[o + 6]  = d.scale[2] * shrink; instRockData[o + 7]  = 1.0;
          instRockData[o + 8] = d.rot[0];            instRockData[o + 9]  = d.rot[1];            instRockData[o + 10] = d.rot[2];            instRockData[o + 11] = 0.0;
          instRockData[o + 12]= d.col[0];            instRockData[o + 13] = d.col[1];            instRockData[o + 14] = d.col[2];            instRockData[o + 15] = 1.0;
          rCount++;
        }
        if (rCount > 0) {
          gl.useProgram(progInstRock);
          gl.uniformMatrix4fv(uIR.uViewProj, false, vp);
          gl.uniform3fv(uIR.uSunDir, sunDir);
          gl.bindVertexArray(vaoInstRock.vao);
          gl.bindBuffer(gl.ARRAY_BUFFER, instRockBuf);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, instRockData, 0, rCount * 16);
          gl.drawElementsInstanced(gl.TRIANGLES, vaoInstRock.count, gl.UNSIGNED_SHORT, 0, rCount);
        }
      }

      // ======================== PASS 2: EARLY-Z SKY DOME (skips ~70% occluded sky FBM pixels!) ========================
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(false);
      gl.useProgram(progSky);
      gl.uniformMatrix4fv(uSky.uInvViewProj, false, invVP);
      gl.uniform3fv(uSky.uCamPos, eye);
      gl.uniform1f(uSky.uTime, nowSec);
      gl.uniform1i(uSky.uStudioMode, isStudio ? 1 : 0);
      gl.bindVertexArray(vaoEmpty);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.depthFunc(gl.LESS);

      // ======================== PASS 3: STENCIL SHADOWS, SCORCH DECALS & TOKYO BAY OCEAN ========================
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.STENCIL_TEST);
      gl.stencilFunc(gl.EQUAL, 0, 0xff);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(-1.5, -2.0);

      if (showGz) {
        gl.useProgram(progGz);
        gl.uniform1i(uGz.uShadowPass, 1);
        gl.bindVertexArray(gzGL.vao);
        gl.drawElements(gl.TRIANGLES, gzGL.count, gzGL.type, 0);
      }

      if (showKg) {
        gl.useProgram(progKg);
        gl.uniform1i(uKg.uShadowPass, 1);
        gl.bindVertexArray(kgGL.vao);
        gl.drawElements(gl.TRIANGLES, kgGL.count, kgGL.type, 0);
      }

      if (showMl) {
        gl.useProgram(progMl);
        gl.uniform1i(uMl.uShadowPass, 1);
        gl.bindVertexArray(mlGL.vao);
        gl.drawElements(gl.TRIANGLES, mlGL.count, mlGL.type, 0);
      }

      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.disable(gl.STENCIL_TEST);

      // 3b) 5-Second Molten Red Scorch Marks & Soot Decals on Ground & Building Walls (skipped in Clean Studio Mode!)
      if (!isStudio && scorchMarks.length > 0) {
        gl.useProgram(progVfx);
        gl.uniformMatrix4fv(uVfx.uViewProj, false, vp);
        gl.uniform1f(uVfx.uTime, nowSec);
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(-2.2, -3.5);
        gl.bindVertexArray(vaoScorch);
        for (let i = 0; i < scorchMarks.length; i++) {
          const m = scorchMarks[i];
          const fade = Math.max(0.0, 1.0 - m.age / m.life);
          const sz = m.radius * 2.0;
          const dm = matBasisOrigin(v3.scale(m.bx, sz), v3.scale(m.by, sz), m.normal, m.pos);
          gl.uniformMatrix4fv(uVfx.uModel, false, dm);
          gl.uniform1f(uVfx.uPower, fade);
          gl.uniform1f(uVfx.uSeed, m.seed);
          gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
        }
        gl.disable(gl.POLYGON_OFFSET_FILL);
      }

      // 3c) Tokyo Bay Animated Ocean Surface (with Dynamic Bow-Wake + Impact Ripples; skipped in Clean Studio Mode!)
      if (!isStudio) {
        gl.useProgram(progWater);
        gl.uniformMatrix4fv(uWat.uViewProj, false, vp);
        gl.uniform3fv(uWat.uCamPos, eye);
        gl.uniform3fv(uWat.uSunDir, sunDir);
        gl.uniform1f(uWat.uTime, nowSec);
        gl.uniform3fv(uWat.uGzPos, gzAnim.pos);
        gl.uniform2f(uWat.uGzVel, gzVelXZ[0], gzVelXZ[1]);
        gl.uniform3fv(uWat.uKgPos, kgAnim.pos);
        gl.uniform2f(uWat.uKgVel, kgVelXZ[0], kgVelXZ[1]);
        gl.uniform4fv(uWat['uRipples[0]'], waterRippleUniform);
        gl.uniform1f(uWat.uGzBeamPwr, gzAnim.breath.beamPower);
        gl.uniform3fv(uWat.uGzHit, gzBeamHit);
        gl.uniform1f(uWat.uKgBeamPwr, kgAnim.beam.beamPower);
        gl.uniform3fv(uWat.uKgHit0, kgBeamHits[0]);
        gl.bindVertexArray(vaoWater);
        gl.drawElements(gl.TRIANGLES, wIdx.length, gl.UNSIGNED_SHORT, 0);
      }

      // ======================== PASS 4: GPU-INSTANCED EXPLOSION PARTICLES & VOLUMETRIC BEAMS ========================
      const camFwd = v3.norm(v3.sub(tgt, eye));
      const camRight = v3.norm(v3.cross(camFwd, [0, 1, 0]));
      const camUp = v3.cross(camRight, camFwd);

      let alphaCount = 0;
      let addCount = 0;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const u = Math.min(0.998, Math.max(0.001, p.age / p.life));
        const sz = lerp(p.size0, p.size1, u);
        if (p.kind === 'puff' || p.kind === 'fireball' || p.kind === 'wsplash' || p.kind === 'wdrop') {
          if (alphaCount >= MAX_INST_PARTS) continue;
          const o = alphaCount * 12;
          alphaPartData[o]     = p.pos[0];
          alphaPartData[o + 1] = p.pos[1];
          alphaPartData[o + 2] = p.pos[2];
          alphaPartData[o + 3] = sz;
          if (p.kind === 'wdrop') {
            // Mode 6: Velocity-Stretched Ballistic Water Droplet Streak (Alpha-Blended, +0 extra Draw Calls!)
            alphaPartData[o + 4] = p.vel[0];
            alphaPartData[o + 5] = p.vel[1];
            alphaPartData[o + 6] = p.vel[2];
            alphaPartData[o + 7] = 6.0 + u;
            alphaPartData[o + 11]= p.color[3] * (1.0 - u * u);
          } else if (p.kind === 'wsplash') {
            // Mode 5: Tattered Water Splash Crown / Spray Curtain
            alphaPartData[o + 4] = p.rot || 0.0;
            alphaPartData[o + 5] = p.seed || 0.0;
            alphaPartData[o + 6] = 0.0;
            alphaPartData[o + 7] = 5.0 + u;
            alphaPartData[o + 11]= p.color[3] * Math.min(1.0, u * 7.0) * (1.0 - u * 0.85);
          } else {
            const isFire = (p.kind === 'fireball');
            alphaPartData[o + 4] = p.rot || 0.0;
            alphaPartData[o + 5] = p.seed || 0.0;
            alphaPartData[o + 6] = 0.0;
            alphaPartData[o + 7] = (isFire ? 1.0 : 0.0) + u;
            alphaPartData[o + 11]= isFire ? (p.color[3] * Math.min(1.0, u * 9.0)) : (p.color[3] * Math.sin(u * Math.PI));
          }
          alphaPartData[o + 8] = p.color[0];
          alphaPartData[o + 9] = p.color[1];
          alphaPartData[o + 10]= p.color[2];
          alphaCount++;
        } else {
          if (addCount >= MAX_INST_PARTS) continue;
          const o = addCount * 12;
          addPartData[o]     = p.pos[0];
          addPartData[o + 1] = p.pos[1];
          addPartData[o + 2] = p.pos[2];
          addPartData[o + 3] = sz;
          if (p.kind === 'ring') {
            addPartData[o + 4] = p.seed || 0.0;
            addPartData[o + 5] = 0.0;
            addPartData[o + 6] = 0.0;
            addPartData[o + 7] = 3.0 + u;
          } else if (p.kind === 'flare') {
            addPartData[o + 4] = p.rot || 0.0;
            addPartData[o + 5] = p.seed || 0.0;
            addPartData[o + 6] = 0.0;
            addPartData[o + 7] = 4.0 + u;
          } else {
            // Mode 2: Velocity-Stretched Ballistic Spark Streak ('streak' / 'spark')
            addPartData[o + 4] = p.vel[0];
            addPartData[o + 5] = p.vel[1];
            addPartData[o + 6] = p.vel[2];
            addPartData[o + 7] = 2.0 + u;
          }
          const fade = (1.0 - u) * (p.color[3] !== undefined ? p.color[3] : 1.0);
          addPartData[o + 8] = p.color[0];
          addPartData[o + 9] = p.color[1];
          addPartData[o + 10]= p.color[2];
          addPartData[o + 11]= fade;
          addCount++;
        }
      }

      // 4a) Alpha-Blended Smoke, Concrete Dust, Boiling Steam & Churning Blackbody Fireballs->Soot (1 single instanced draw call!)
      if (alphaCount > 0) {
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.useProgram(progInstPart);
        gl.uniformMatrix4fv(uIP.uViewProj, false, vp);
        gl.uniform3fv(uIP.uCamRight, camRight);
        gl.uniform3fv(uIP.uCamUp, camUp);
        gl.uniform1f(uIP.uTime, nowSec);
        gl.bindVertexArray(vaoInstPart);
        gl.bindBuffer(gl.ARRAY_BUFFER, instPartBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, alphaPartData, 0, alphaCount * 12);
        gl.drawElementsInstanced(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0, alphaCount);
      }

      // 4b) Additive Volumetric Atomic Breath & Gravity Beams
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(progVfx);
      gl.uniformMatrix4fv(uVfx.uViewProj, false, vp);
      gl.uniform1f(uVfx.uTime, nowSec);

      const drawBeamSeg = (start, end, cylCore, cylAura, pwr, seedVal) => {
        const diff = v3.sub(end, start);
        const len = v3.len(diff) || 0.1;
        const bz = v3.scale(diff, 1 / len);
        const refUp = Math.abs(bz[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
        const bx = v3.norm(v3.cross(refUp, bz));
        const by = v3.cross(bz, bx);
        const bm = matBasisOrigin(bx, by, v3.scale(bz, len), start);
        gl.uniformMatrix4fv(uVfx.uModel, false, bm);
        gl.uniform1f(uVfx.uPower, pwr);
        gl.uniform1f(uVfx.uSeed, seedVal);
        gl.bindVertexArray(cylAura.vao);
        gl.drawElements(gl.TRIANGLES, cylAura.count, gl.UNSIGNED_SHORT, 0);
        gl.bindVertexArray(cylCore.vao);
        gl.drawElements(gl.TRIANGLES, cylCore.count, gl.UNSIGNED_SHORT, 0);
      };

      if (showGz && gzAnim.breath.beamPower > 0.01) {
        drawBeamSeg(gzAnim.breath.muzzleWorldPos, gzBeamHit, gzCoreCyl, gzAuraCyl, gzAnim.breath.beamPower, 0.0);
        gl.bindVertexArray(vaoRing);
        const gzFlares = [
          { pt: gzAnim.breath.muzzleWorldPos, rad: 0.78, pwr: 1.25 },
          { pt: gzBeamHit, rad: 1.85, pwr: 1.55 }
        ];
        for (const fl of gzFlares) {
          const m = matBasisOrigin(v3.scale(camRight, fl.rad), v3.scale(camUp, fl.rad), camFwd, fl.pt);
          gl.uniformMatrix4fv(uVfx.uModel, false, m);
          gl.uniform4f(uVfx.uTint, 0.38, 0.90, 1.15, 1.0);
          gl.uniform1f(uVfx.uPower, gzAnim.breath.beamPower * fl.pwr);
          gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
        }
      }

      if (showKg && kgAnim.beam.beamPower > 0.01) {
        for (let i = 0; i < 3; i++) {
          drawBeamSeg(kgAnim.muzzles[i].pos, kgBeamHits[i], kgBoltCore, kgBoltAura, kgAnim.beam.beamPower, i * 2.3 + 1.1);
          gl.bindVertexArray(vaoRing);
          const kgFlares = [
            { pt: kgAnim.muzzles[i].pos, rad: 0.55, pwr: 1.15 },
            { pt: kgBeamHits[i], rad: 1.35, pwr: 1.45 }
          ];
          for (const fl of kgFlares) {
            const m = matBasisOrigin(v3.scale(camRight, fl.rad), v3.scale(camUp, fl.rad), camFwd, fl.pt);
            gl.uniformMatrix4fv(uVfx.uModel, false, m);
            gl.uniform4f(uVfx.uTint, 1.15, 0.86, 0.24, 1.0);
            gl.uniform1f(uVfx.uPower, kgAnim.beam.beamPower * fl.pwr);
            gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
          }
        }
      }

      // 4c) Ghidorah Q Single-Head Electric-Blue Gravity Beam + Crackling Blue Lightning Ring
      if (showKg && kgAnim.gravWave && kgAnim.gravWave.active) {
        const gw = kgAnim.gravWave;
        if (gw.beamPower > 0.02) {
          drawBeamSeg(kgAnim.muzzles[0].pos, kgBlueGravHit, kgBlueBoltCore, kgBlueBoltAura, gw.beamPower * 1.18, 5.7);
          gl.bindVertexArray(vaoRing);
          const gwFlares = [
            { pt: kgAnim.muzzles[0].pos, rad: 0.60, pwr: 1.20 },
            { pt: kgBlueGravHit, rad: 1.45, pwr: 1.55 }
          ];
          for (const fl of gwFlares) {
            const m = matBasisOrigin(v3.scale(camRight, fl.rad), v3.scale(camUp, fl.rad), camFwd, fl.pt);
            gl.uniformMatrix4fv(uVfx.uModel, false, m);
            gl.uniform4f(uVfx.uTint, 0.22, 0.84, 1.0, 1.0);
            gl.uniform1f(uVfx.uPower, gw.beamPower * fl.pwr);
            gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
          }
        }
        if (gw.vortexPower > 0.12) {
          const kgFoeAnim = state.fighters[getFoeKey('ghidorah')].anim;
          const foeLifted = !isShowcase && kgFoeAnim && kgFoeAnim.gravLift && kgFoeAnim.gravLift.active;
          const vc = foeLifted
            ? [kgFoeAnim.pos[0], kgFoeAnim.groundY, kgFoeAnim.pos[2]]
            : gw.fieldCenter;
          const vBaseY = EnvEngine.getGroundHeight ? EnvEngine.getGroundHeight(vc[0], vc[2]) : 0.0;
          const vr = gw.fieldRadius * 0.78;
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
          const innerR = 2.15;
          const liftCenterY = foeLifted ? (kgFoeAnim.pos[1] + 1.65) : (vBaseY + 2.45);
          for (let s = 0; s < 5; s++) {
            const a0 = (s / 5) * Math.PI * 2 - nowSec * 3.6;
            const a1 = ((s + 1) / 5) * Math.PI * 2 - nowSec * 3.6;
            const p0 = [vc[0] + Math.cos(a0) * innerR, liftCenterY + 0.55 * Math.cos(nowSec * 13.0 + s * 2.1), vc[2] + Math.sin(a0) * innerR];
            const p1 = [vc[0] + Math.cos(a1) * innerR, liftCenterY + 0.55 * Math.cos(nowSec * 13.0 + (s + 1) * 2.1), vc[2] + Math.sin(a1) * innerR];
            drawBeamSeg(p0, p1, kgBlueArcCore, kgBlueArcAura, gw.vortexPower * 1.15, s * 2.9 + 8.4);
          }
        }
      }

      // 4c-2) Mothra Larva Pearly-White Silk Spray, Spinning 3D Spiderweb Projectiles & Full-Body Cocoon Strands!
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      if (showMl && mlAnim.silk && mlAnim.silk.beamPower > 0.02) {
        drawBeamSeg(mlAnim.silk.muzzleWorldPos, mlSilkHit, silkCoreCyl, silkAuraCyl, mlAnim.silk.beamPower * 1.15, 2.2);
      }
      if (activeWebs.length > 0) {
        gl.bindVertexArray(vaoWeb);
        for (let w = 0; w < activeWebs.length; w++) {
          const wb = activeWebs[w];
          const grow = 0.85 + Math.min(1.0, wb.age * 3.2) * 2.15;
          const fade = wb.age > wb.life - 0.25 ? Math.max(0, (wb.life - wb.age) / 0.25) : 1.0;
          const wm = matBasisOrigin(v3.scale(camRight, grow), v3.scale(camUp, grow), camFwd, wb.pos);
          gl.uniformMatrix4fv(uVfx.uModel, false, wm);
          gl.uniform1f(uVfx.uPower, fade * 1.15);
          gl.uniform1f(uVfx.uSeed, wb.seed);
          gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
        }
      }
      for (const rk of getActiveRoles()) {
        const ft = state.fighters[rk];
        if (!ft || !ft.anim) continue;
        if (ft.cocoon && ft.cocoon.active) {
          // 1) High-Detail Tight-Hugging 3D Woven Silk Cocoon Shell (1 single draw call!)
          const a = ft.anim;
          const rx = rk === 'ghidorah' ? 1.72 : (rk === 'mothra' ? 0.98 : 1.24);
          const rz = rk === 'ghidorah' ? 1.76 : (rk === 'mothra' ? 2.45 : 1.44);
          const baseY = a.pos[1] + (rk === 'mothra' ? 0.04 : 0.16);
          const height = rk === 'ghidorah' ? 4.25 : (rk === 'mothra' ? 1.28 : 3.45);
          const fadeIn = Math.min(1.0, (ft.cocoon.duration - ft.cocoon.timer) * 5.0 + 0.25);
          const fadeOut = Math.min(1.0, ft.cocoon.timer * 2.5);
          const cPwr = Math.min(fadeIn, fadeOut);
          const cy = Math.cos(a.yaw), sy = Math.sin(a.yaw);
          const cm = matBasisOrigin([cy * rx, 0, -sy * rx], [0, height, 0], [sy * rz, 0, cy * rz], [a.pos[0], baseY, a.pos[2]]);
          gl.uniformMatrix4fv(uVfx.uModel, false, cm);
          gl.uniform1f(uVfx.uPower, cPwr);
          gl.uniform1f(uVfx.uSeed, rk === 'ghidorah' ? 3.1 : 1.4);
          gl.bindVertexArray(vaoCocoon.vao);
          gl.drawElements(gl.TRIANGLES, vaoCocoon.count, gl.UNSIGNED_SHORT, 0);

          // 2) 5 Delicate Diagonal Anchor Silk Tethers pinning the cocooned kaiju down to the Ginza street!
          const gY = (a.groundY || 0) + 0.05;
          const tCount = isTouchDevice ? 3 : 5;
          for (let k = 0; k < tCount; k++) {
            const ang = (k / tCount) * Math.PI * 2 + 0.4;
            const pTop = [a.pos[0] + Math.cos(ang) * rx * 0.72, baseY + height * (0.45 + 0.18 * (k % 2)), a.pos[2] + Math.sin(ang) * rz * 0.72];
            const pGnd = [a.pos[0] + Math.cos(ang + 0.25) * rx * 1.95, gY, a.pos[2] + Math.sin(ang + 0.25) * rz * 1.95];
            drawBeamSeg(pTop, pGnd, silkTetherCore, silkTetherAura, cPwr * 0.88, k * 2.3 + 0.7);
          }
        } else if (ft.webSlow && ft.webSlow.timer > 0) {
          // 2 Delicate Clinging Catenary Spiderwebs draped on the slowed kaiju's torso & feet!
          const a = ft.anim;
          const sz = rk === 'ghidorah' ? 3.2 : (rk === 'mothra' ? 2.1 : 2.75);
          const ctr = getTargetCenter(rk);
          const wPwr = Math.min(1.0, ft.webSlow.timer * 1.2) * 0.85;
          gl.bindVertexArray(vaoWeb);
          const wm1 = matBasisOrigin(v3.scale(camRight, sz), v3.scale(camUp, sz), camFwd, [ctr[0], ctr[1] - 0.35, ctr[2]]);
          gl.uniformMatrix4fv(uVfx.uModel, false, wm1);
          gl.uniform1f(uVfx.uPower, wPwr);
          gl.uniform1f(uVfx.uSeed, 1.8);
          gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
          const gY = (a.groundY || 0) + 0.09;
          const wm2 = matBasisOrigin([sz * 1.25, 0, 0], [0, 0, sz * 1.25], [0, 1, 0], [a.pos[0], gY, a.pos[2]]);
          gl.uniformMatrix4fv(uVfx.uModel, false, wm2);
          gl.uniform1f(uVfx.uPower, wPwr * 0.92);
          gl.uniform1f(uVfx.uSeed, 4.9);
          gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
        }
      }
      gl.blendFunc(gl.ONE, gl.ONE);

      // 4d) Additive Velocity-Stretched Spark Streaks, Supersonic Shockwaves & Starburst Flares (1 single instanced draw call!)
      if (addCount > 0) {
        gl.useProgram(progInstPart);
        gl.uniformMatrix4fv(uIP.uViewProj, false, vp);
        gl.uniform3fv(uIP.uCamRight, camRight);
        gl.uniform3fv(uIP.uCamUp, camUp);
        gl.uniform1f(uIP.uTime, nowSec);
        gl.bindVertexArray(vaoInstPart);
        gl.bindBuffer(gl.ARRAY_BUFFER, instPartBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, addPartData, 0, addCount * 12);
        gl.drawElementsInstanced(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0, addCount);
      }

      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    function enterMode(mode, role, oppRole) {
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
        resetMatch(role || state.playerRole, oppRole);
      }
      if (opts.onPauseChange) opts.onPauseChange(false);
      audio.setBgmMode('battle');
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
      audio.stopAllSfx();
      audio.setBgmMode('title');
    }

    // Parse URL Preset Params for Automated Screenshot Verification & Deep Links!
    resetMatch(opts.initialRole || 'godzilla');
    if (typeof window !== 'undefined' && window.location && window.location.search) {
      const qs = new URLSearchParams(window.location.search);
      const urlMode = qs.get('mode');
      const demo = qs.get('demo');
      const urlRole = isValidRole(qs.get('role')) ? qs.get('role') : 'godzilla';
      const urlOpp = isValidRole(qs.get('opp')) ? qs.get('opp') : undefined;
      if (urlMode === 'showcase') {
        state.gameMode = 'showcase';
        state.aiEnabled = false;
        state.cameraMode = 'free';
        if (qs.get('env') === 'ginza') state.showcase.envMode = 'ginza';
        else if (qs.get('env') === 'studio') state.showcase.envMode = 'studio';
        resetShowcasePose(urlRole);
        const preset = qs.get('preset');
        if (preset) setShowcasePreset(preset, true);
        if (qs.get('ember') === '1' && urlRole === 'godzilla') gzAnim.toggleEmberPreview();
        if (qs.get('folded') === '1' && urlRole === 'ghidorah') {
          kgAnim.wingsSpread = false;
          kgAnim.wingSpreadBlend = 0.0;
        }
        if (qs.get('armor') === '1' && urlRole === 'mothra' && mlAnim) {
          mlAnim.triggerSilkArmor();
        }
        const rAnim = state.fighters[urlRole].anim;
        if (qs.get('roar') === '1') {
          if (rAnim.triggerRoar) rAnim.triggerRoar();
          for (let i = 0; i < 28; i++) rAnim.update(0.032, {}, []);
        } else {
          for (let i = 0; i < 6; i++) rAnim.update(0.03, {}, []);
        }
      } else if (urlMode === 'battle' || urlMode === 'training' || urlMode === 'test' || demo) {
        state.gameMode = (urlMode === 'training' || urlMode === 'test') ? 'training' : 'battle';
        state.aiEnabled = (state.gameMode === 'battle');
        resetMatch(urlRole, urlOpp);
        if (demo) state.battleIntro.active = false;
        if (qs.get('intro') === 'title') {
          state.battleIntro = { active: true, phase: 'title', timer: 0.95, titleDur: 2.35, fightDur: 1.0, fightSfxPlayed: false };
        } else if (qs.get('intro') === 'fight') {
          state.battleIntro = { active: true, phase: 'fight', timer: 2.55, titleDur: 2.35, fightDur: 1.0, fightSfxPlayed: true };
        }
        if (qs.get('ai') === '1') state.aiEnabled = true;
        if (qs.get('ai') === '0') state.aiEnabled = false;
      } else if (urlRole !== 'godzilla') {
        resetMatch(urlRole, urlOpp);
      }
      if (demo === 'mothra_cocoon' && mlAnim) {
        state.gameMode = 'training';
        state.aiEnabled = false;
        resetMatch('mothra', 'godzilla');
        mlAnim.pos = [-2.2, 0, -1.2]; mlAnim.yaw = mlAnim.targetYaw = 0.45;
        gzAnim.pos = [1.5, 0, 5.2]; gzAnim.yaw = gzAnim.targetYaw = -2.6;
        mlAnim.triggerSilkArmor();
        mlAnim.silk.state = 'firing'; mlAnim.silk.timer = 0.30; mlAnim.silk.beamPower = 1.0;
        mlSilkHit = [gzAnim.pos[0], 1.85, gzAnim.pos[2]];
        triggerCocoon('godzilla', 4.5);
        activeWebs.push({ owner: 'mothra', pos: [-0.2, 1.35, 2.2], dir: [0.4, 0.08, 0.9], speed: 0, age: 0.45, life: 5.0, seed: 1.2 });
        for (let i = 0; i < 10; i++) { mlAnim.update(0.02, { groundY: 0, waterDepth: 0 }, []); gzAnim.update(0.02, { groundY: 0, waterDepth: 0 }, []); }
        state.cameraMode = 'free';
        cam.target = [-0.2, 1.5, 2.2]; cam.yaw = -1.18; cam.pitch = 0.22; cam.dist = 12.2;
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
      } else if (demo === 'bay' || demo === 'wade' || demo === 'watersplash') {
        state.aiEnabled = false;
        // Godzilla wading & smashing chest-deep in Tokyo Bay offshore (-1.6m seabed) with 4-Layer Water Splashes!
        const wx = 21.5, wz = -5.8;
        const gy = EnvEngine.getGroundHeight(wx, wz);
        gzAnim.pos = [wx, gy, wz]; gzAnim.yaw = gzAnim.targetYaw = -0.35;
        gzAnim.groundY = gy; gzAnim.waterDepth = EnvEngine.getWaterDepth(wx, wz);
        kgAnim.pos = [16.5, 1.3, -12.2]; kgAnim.yaw = kgAnim.targetYaw = 0.52;
        kgAnim.wingsSpread = true; kgAnim.wingSpreadBlend = 1.0;
        kgAnim.flight.airborne = true; kgAnim.flight.gliding = true;
        gzVelXZ = [-1.4, 2.2];
        spawnWaterSplash([wx, waterSurfaceY, wz], 1.75, { plumes: 9, drops: 42, spread: 1.9 });
        spawnWaterSplash([16.5, waterSurfaceY, -12.2], 1.15, { plumes: 6, drops: 22, spread: 2.1 });
        for (let i = 0; i < 6; i++) stepSimulation(0.032);
        state.shake = 0;
        state.cameraMode = 'free';
        cam.target = [19.4, 0.75, -7.2];
        cam.yaw = 0.92; cam.pitch = 0.22; cam.dist = 11.4;
      } else if (demo === 'waterbeam') {
        state.aiEnabled = false;
        gzAnim.pos = [10.4, 0, 4.6]; gzAnim.yaw = gzAnim.targetYaw = 1.56;
        kgAnim.pos = [-6.5, 0, 10.5]; kgAnim.yaw = kgAnim.targetYaw = -2.5;
        gzAnim.triggerAtomicBreath();
        for (let i = 0; i < 30; i++) gzAnim.update(0.033, {}, []);
        state.cameraMode = 'follow';
        state.playerRole = 'godzilla';
        for (let i = 0; i < 16; i++) {
          const u = i / 15;
          state.aim.worldPt = [19.0 + Math.sin(u * 2.5) * 1.1, waterSurfaceY, 4.4 + (u - 0.5) * 2.2];
          gzAnim.yaw = gzAnim.targetYaw = Math.atan2(state.aim.worldPt[0] - gzAnim.pos[0], state.aim.worldPt[2] - gzAnim.pos[2]);
          stepSimulation(0.028);
        }
        state.shake = 0;
        state.cameraMode = 'free';
        cam.target = [16.8, 1.35, 4.5];
        cam.yaw = -0.58; cam.pitch = 0.22; cam.dist = 12.6;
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
      } else if (demo === 'gzref') {
        state.aiEnabled = false;
        gzAnim.pos = [0.0, 0, 0.0]; gzAnim.yaw = gzAnim.targetYaw = 0.78;
        kgAnim.pos = [0.0, 0, -24.0];
        for (let i = 0; i < 8; i++) gzAnim.update(0.03, {}, []);
        state.cameraMode = 'free';
        cam.target = [0.44, 3.08, 0.52];
        cam.yaw = 0.0; cam.pitch = 0.04; cam.dist = 1.68;
      } else if (demo === 'gzcrown') {
        state.aiEnabled = false;
        gzAnim.pos = [0.0, 0, 0.0]; gzAnim.yaw = gzAnim.targetYaw = 1.48;
        kgAnim.pos = [0.0, 0, -24.0];
        for (let i = 0; i < 8; i++) gzAnim.update(0.03, {}, []);
        state.cameraMode = 'free';
        cam.target = [0.92, 3.30, 0.06];
        cam.yaw = 0.0; cam.pitch = 0.01; cam.dist = 0.78;
      } else if (demo === 'gzjawspur') {
        state.aiEnabled = false;
        gzAnim.pos = [0.0, 0, 0.0]; gzAnim.yaw = gzAnim.targetYaw = 1.46;
        kgAnim.pos = [0.0, 0, -24.0];
        for (let i = 0; i < 8; i++) gzAnim.update(0.03, {}, []);
        state.cameraMode = 'free';
        cam.target = [0.94, 3.04, 0.06];
        cam.yaw = 0.0; cam.pitch = -0.04; cam.dist = 0.62;
      } else if (demo === 'gzsculpt') {
        state.aiEnabled = false;
        state.gameMode = 'showcase';
        state.showcase.autoRotate = false;
        gzAnim.pos = [0.0, 0, 0.0]; gzAnim.yaw = gzAnim.targetYaw = -0.46;
        kgAnim.pos = [0.0, 0, -24.0];
        for (let i = 0; i < 8; i++) gzAnim.update(0.03, {}, []);
        state.cameraMode = 'free';
        cam.target = [0.02, 1.62, 0.08];
        cam.yaw = 0.14; cam.pitch = 0.18; cam.dist = 6.35;
      } else if (demo === 'gzjawside') {
        state.aiEnabled = false;
        gzAnim.pos = [0.0, 0, 0.0]; gzAnim.yaw = gzAnim.targetYaw = -1.54;
        kgAnim.pos = [0.0, 0, -24.0];
        for (let i = 0; i < 8; i++) gzAnim.update(0.03, {}, []);
        state.cameraMode = 'free';
        cam.target = [-0.42, 2.86, 0.02];
        cam.yaw = 0.0; cam.pitch = -0.06; cam.dist = 2.45;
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
        const oil = env.traps ? env.traps.find((t) => t.kind === 'oilTruck') : null;
        const ox = oil ? oil.x : -1.5, oz = oil ? oil.z : 6.0;
        gzAnim.pos = [ox + 2.4, 0, oz - 1.8]; gzAnim.yaw = gzAnim.targetYaw = -0.65;
        gzAnim.triggerGuard();
        kgAnim.pos = [ox - 3.6, 0, oz + 2.8]; kgAnim.yaw = kgAnim.targetYaw = 2.1;
        kgAnim.wingsSpread = true; kgAnim.wingSpreadBlend = 1.0;
        for (let i = 0; i < 6; i++) stepSimulation(0.03);
        if (oil) detonateTrap(oil);
        for (let i = 0; i < 7; i++) stepSimulation(0.024);
        state.shake = 0;
        state.cameraMode = 'free';
        cam.target = [ox, 2.35, oz];
        cam.yaw = 0.58; cam.pitch = 0.16; cam.dist = 11.2;
      } else if (demo === 'collapse') {
        state.aiEnabled = false;
        let targetB = null, bestScore = -1e9;
        for (const b of env.buildings) {
          if (b.destroyed || b.h < 2.2) continue;
          const sc = b.h * 2.0 - Math.hypot(b.x + 4.5, b.z - 2.5);
          if (sc > bestScore) { bestScore = sc; targetB = b; }
        }
        const bx = targetB ? targetB.x : -5.0, bz = targetB ? targetB.z : 2.5;
        gzAnim.pos = [bx + 2.8, 0, bz - 1.4]; gzAnim.yaw = gzAnim.targetYaw = -1.15;
        kgAnim.pos = [bx - 6.5, 0, bz + 5.5]; kgAnim.yaw = kgAnim.targetYaw = 2.2;
        kgAnim.wingsSpread = true; kgAnim.wingSpreadBlend = 1.0;
        gzAnim.triggerTailWhip();
        for (let i = 0; i < 12; i++) stepSimulation(0.03);
        if (targetB) damageBuilding(targetB, targetB.maxHp + 100, false, false);
        for (let i = 0; i < 8; i++) stepSimulation(0.026);
        state.shake = 0;
        state.cameraMode = 'free';
        cam.target = [bx + 0.6, 2.05, bz];
        cam.yaw = 0.45; cam.pitch = 0.17; cam.dist = 10.6;
      } else if (demo === 'beamhit') {
        state.aiEnabled = false;
        let targetB = null, bestScore = -1e9;
        for (const b of env.buildings) {
          if (b.destroyed || b.h < 2.6) continue;
          let nearTrap = false;
          if (env.traps) {
            for (const tr of env.traps) {
              if (Math.hypot(b.x - tr.x, b.z - tr.z) < 5.5) nearTrap = true;
            }
          }
          if (nearTrap) continue;
          const sc = b.h * 1.8 - Math.hypot(b.x + 6.5, b.z + 2.0);
          if (sc > bestScore) { bestScore = sc; targetB = b; }
        }
        const bx = targetB ? targetB.x : -8.0, bz = targetB ? targetB.z : -3.0, bh = targetB ? targetB.h : 3.2;
        gzAnim.pos = [bx + 5.8, 0, bz + 2.8];
        gzAnim.yaw = gzAnim.targetYaw = Math.atan2(bx - gzAnim.pos[0], bz - gzAnim.pos[2]);
        kgAnim.pos = [bx + 4.4, 0, bz - 5.4];
        kgAnim.yaw = kgAnim.targetYaw = Math.atan2(bx - kgAnim.pos[0], bz - kgAnim.pos[2]);
        kgAnim.wingsSpread = true; kgAnim.wingSpreadBlend = 1.0;
        gzAnim.triggerAtomicBreath();
        for (let i = 0; i < 31; i++) {
          gzAnim.update(0.033, {}, []);
          kgAnim.update(0.033, {}, []);
        }
        state.cameraMode = 'follow';
        state.playerRole = 'godzilla';
        const hitX = bx + (targetB ? targetB.halfX : 0.8);
        for (let i = 0; i < 16; i++) {
          state.aim.worldPt = [hitX, Math.min(2.3, bh * 0.58) + Math.sin(i * 0.55) * 0.22, bz + Math.cos(i * 0.45) * 0.28];
          stepSimulation(0.024);
        }
        state.shake = 0;
        state.cameraMode = 'free';
        cam.target = [bx + 1.8, 2.0, bz + 0.6];
        cam.yaw = 0.82; cam.pitch = 0.20; cam.dist = 10.2;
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
      if (qs.get('freeze') === '1') {
        state.freezeSim = true;
        state.battleIntro.active = false;
        state.battleIntro.phase = 'none';
      }
      if (demo) {
        state.battleIntro.active = false;
        state.battleIntro.phase = 'none';
      }
    }
    audio.setBgmMode(state.gameMode === 'title' ? 'title' : 'battle');

    // Main Animation Loop (with Smooth Adaptive DPR Governor for Mobile / iPhone Air!)
    let lastT = performance.now();
    let simTime = 0;
    let emaFrameDt = 0.0166;
    let dprCheckAccum = 0.0;
    function tick(now) {
      const rawDt = Math.min(0.12, Math.max(0.001, (now - lastT) * 0.001));
      const dt = Math.min(0.05, rawDt);
      lastT = now;
      if (state.gameMode !== 'title') {
        if (!state.paused && !state.freezeSim) {
          emaFrameDt = emaFrameDt * 0.90 + rawDt * 0.10;
          dprCheckAccum += dt;
          if (dprCheckAccum >= 0.95) {
            dprCheckAccum = 0.0;
            const minScale = isTouchDevice ? 0.72 : 0.78;
            if (emaFrameDt > 0.027 && adaptiveDprScale > minScale) {
              adaptiveDprScale = Math.max(minScale, Math.round((adaptiveDprScale - 0.05) * 25) / 25);
            } else if (emaFrameDt < 0.0185 && adaptiveDprScale < 1.0) {
              adaptiveDprScale = Math.min(1.0, Math.round((adaptiveDprScale + 0.04) * 25) / 25);
            }
          }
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
      mlAnim,
      env,
      enterMode,
      returnToTitle,
      setPaused,
      setPlayerRole,
      setOpponentRole,
      setAIEnabled,
      setShowCrosshair,
      setSoftLockOn,
      setTouchMove,
      applyTouchLook,
      applyTouchZoom,
      setShowcasePreset,
      setShowcaseEnv: (mode) => {
        state.showcase.envMode = (mode === 'ginza') ? 'ginza' : 'studio';
        particles.length = 0;
        return state.showcase.envMode;
      },
      toggleShowcaseEnv: () => {
        state.showcase.envMode = (state.showcase.envMode === 'studio') ? 'ginza' : 'studio';
        particles.length = 0;
        return state.showcase.envMode;
      },
      toggleShowcaseWalk: () => { state.showcase.demoWalk = !state.showcase.demoWalk; return state.showcase.demoWalk; },
      toggleShowcaseAutoRotate: () => { state.showcase.autoRotate = !state.showcase.autoRotate; return state.showcase.autoRotate; },
      toggleShowcaseSlowMo: () => { state.showcase.slowMo = !state.showcase.slowMo; return state.showcase.slowMo; },
      resetMatch,
      triggerPlayerRoar,
      triggerPlayerBite,
      triggerPlayerBreath,
      triggerPlayerJumpOrFlap,
      triggerPlayerSkillE,
      triggerPlayerSkillQ,
      toggleWingsOrEmber: () => {
        if (state.playerRole === 'ghidorah') return kgAnim.toggleWingsSpread();
        if (state.playerRole === 'godzilla') return gzAnim.toggleEmberPreview();
        return false; // Mothra Larva has NO form transformation!
      },
      triggerTestKnockdown: (targetKey) => {
        const k = targetKey || (state.gameMode === 'showcase' ? state.playerRole : state.opponentRole);
        state.fighters[k].anim.triggerKnockdown(false);
        audio.playCrashCollapse();
      }
    };
  }

  return { createBattleArena };
});
