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
        bgm_title: './assets/audio/bgm_title.mp3',
        bgm: './assets/audio/bgm.mp3',
        bgm_battle2: './assets/audio/bgm_battle2.mp3',
        gz_roar: './assets/audio/gz_roar.m4a',
        kg_roar: './assets/audio/kg_roar.m4a',
        gz_breath: './assets/audio/gz_breath.m4a',
        kg_beam: './assets/audio/kg_beam.m4a',
        stomp: './assets/audio/stomp.mp3',
        splash: './assets/audio/splash.mp3',
        wing_flap: './assets/audio/wing_flap.mp3',
        bite: './assets/audio/bite.mp3',
        kiryu_railgun: './assets/audio/kiryu_railgun.m4a',
        crash: './assets/audio/crash.mp3',
        guard: './assets/audio/guard.mp3',
        evade: './assets/audio/evade.mp3',
        tail_whip: './assets/audio/tail_whip.mp3',
        gravity_field: './assets/audio/gravity_field.mp3',
        explosion: './assets/audio/explosion.mp3',
        cryo: './assets/audio/cryo.mp3'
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
      if (role === 'mothra' || role === 'leo') {
        this.playMothraRoar();
        return;
      }
      const isKg = (role === 'ghidorah');
      const isKiryu = (role === 'kiryu');
      const key = isKg ? 'kg_roar' : 'gz_roar';
      // Synced to skyward roar animation duration (GZ 2.45s / KG 2.65s); Kiryu uses crisp metallic-pitched Godzilla roar!
      this.playClip(key, isKiryu ? 1.24 : (isKg ? 1.015 : 0.92), isKg ? 1.12 : 1.18, {
        channel: key,
        maxDur: isKiryu ? 1.85 : (isKg ? 2.75 : 2.60),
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
    playMechStomp(intensity = 0.9, inWater = false) {
      // Heavy 36,000-ton Kaiju footstep thud + crisp metallic hydraulic piston clank!
      this.playStomp(Math.min(1.35, intensity * 1.15), inWater);
      if (!this.ensure()) return;
      const nowMs = performance.now();
      if (this._lastMechStompMs && nowMs - this._lastMechStompMs < 180) return;
      this._lastMechStompMs = nowMs;
      const ctx = this.ctx, now = ctx.currentTime;
      const out = this.sfxOut || ctx.destination;
      // 1) Deep sub-bass steel-concrete impact punch
      const sub = ctx.createOscillator(), sg = ctx.createGain();
      sub.type = 'triangle';
      sub.frequency.setValueAtTime(78, now);
      sub.frequency.exponentialRampToValueAtTime(24, now + 0.24);
      sg.gain.setValueAtTime(0.001, now);
      sg.gain.linearRampToValueAtTime(0.28 * intensity, now + 0.012);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      sub.connect(sg); sg.connect(out);
      sub.start(now); sub.stop(now + 0.30);
      // 2) Metallic chassis clank + hydraulic servo lock transient
      const bLen = Math.floor(ctx.sampleRate * 0.14);
      const buf = ctx.createBuffer(1, bLen, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < bLen; i++) {
        const t = i / ctx.sampleRate;
        ch[i] = ((Math.random() * 2 - 1) * 0.55 + Math.sin(t * 2450) * 0.35 + Math.sin(t * 1120) * 0.35) * Math.exp(-t * 28.0);
      }
      const ns = ctx.createBufferSource(); ns.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(inWater ? 640 : 420, now);
      bp.Q.setValueAtTime(2.4, now);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.22 * intensity, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      ns.connect(bp); bp.connect(ng); ng.connect(out);
      ns.start(now);
    }
    playLaserSlash(finisher = false) {
      // Use classic metallic sword-like bite.mp3 clip as requested, with crisp sub-impact punch!
      if (this.playClip(
        'bite',
        finisher ? 0.92 : 0.72,
        (finisher ? 1.08 : 0.96) + Math.random() * 0.08,
        { maxDur: finisher ? 0.55 : 0.42, fadeOut: 0.12 }
      )) return;
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      const out = this.sfxOut || ctx.destination;
      // Fallback procedural plasma sweep if bite.mp3 not loaded yet
      const osc = ctx.createOscillator(), og = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(finisher ? 1180 : 880, now);
      osc.frequency.exponentialRampToValueAtTime(finisher ? 165 : 210, now + (finisher ? 0.28 : 0.19));
      const lp = ctx.createBiquadFilter(); lp.type = 'bandpass'; lp.frequency.setValueAtTime(1400, now); lp.Q.setValueAtTime(1.6, now);
      og.gain.setValueAtTime(0.001, now);
      og.gain.linearRampToValueAtTime(finisher ? 0.24 : 0.18, now + 0.015);
      og.gain.exponentialRampToValueAtTime(0.001, now + (finisher ? 0.30 : 0.21));
      osc.connect(lp); lp.connect(og); og.connect(out);
      osc.start(now); osc.stop(now + (finisher ? 0.32 : 0.23));
    }
    playAbsZeroCannon() {
      // Iconic 2002 MFS-3 Type-3 Absolute Zero:
      // 0.00..0.74s: Rising cryo-turbine charge + accelerating ice-crystallization cracks
      // 0.74..1.76s: Earth-shaking blast + rapid cascading ice-block shattering barrage (10x multi-pitch cryo.mp3 + crisp crystal fractures)!
      if (!this.ensure()) {
        this.playCryoBurst();
        return;
      }
      const ctx = this.ctx, now = ctx.currentTime;
      const out = this.sfxOut || ctx.destination;

      // Helper: Schedule a crisp WebAudio ice-block crack / crystal splinter snap at exact time `at`
      const scheduleIceCrack = (at, vol, pitchScale) => {
        // Sharp brittle fracture transient (22-45ms)
        const dur = 0.032 + Math.random() * 0.025;
        const bLen = Math.max(64, Math.floor(ctx.sampleRate * dur));
        const buf = ctx.createBuffer(1, bLen, ctx.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < bLen; i++) {
          const u = i / bLen;
          ch[i] = (Math.random() * 2 - 1) * Math.pow(1.0 - u, 2.6);
        }
        const ns = ctx.createBufferSource(); ns.buffer = buf;
        const hp = ctx.createBiquadFilter();
        hp.type = 'bandpass';
        hp.frequency.setValueAtTime((2400 + Math.random() * 3200) * pitchScale, at);
        hp.Q.setValueAtTime(2.6, at);
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(vol, at);
        ng.gain.exponentialRampToValueAtTime(0.001, at + dur);
        ns.connect(hp); hp.connect(ng); ng.connect(out);
        ns.start(at);

        // Resonant glassy crystal shard ping
        const ping = ctx.createOscillator(), pg = ctx.createGain();
        ping.type = 'triangle';
        const f0 = (2900 + Math.random() * 3400) * pitchScale;
        ping.frequency.setValueAtTime(f0, at);
        ping.frequency.exponentialRampToValueAtTime(f0 * 0.62, at + 0.065);
        pg.gain.setValueAtTime(vol * 0.45, at);
        pg.gain.exponentialRampToValueAtTime(0.001, at + 0.070);
        ping.connect(pg); pg.connect(out);
        ping.start(at); ping.stop(at + 0.075);
      };

      // Helper: Schedule a preloaded clip buffer at exact WebAudio time `at`
      const scheduleBuf = (key, at, vol, rate, maxDur) => {
        const buf = this.buffers && this.buffers[key];
        if (!buf) {
          setTimeout(() => this.playClip(key, vol, rate, { maxDur, fadeOut: 0.10 }), Math.max(0, Math.round((at - now) * 1000)));
          return;
        }
        try {
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.playbackRate.setValueAtTime(rate, at);
          const g = ctx.createGain();
          g.gain.setValueAtTime(vol, at);
          const playDur = Math.min(maxDur, buf.duration / rate);
          g.gain.setValueAtTime(vol, at + Math.max(0.02, playDur - 0.08));
          g.gain.exponentialRampToValueAtTime(0.001, at + playDur);
          src.connect(g); g.connect(out);
          src.start(at);
          src.stop(at + playDur + 0.02);
        } catch (_) {}
      };

      // 1) Charge Phase (0.00 -> 0.74s): Rising Cryo Turbine + Accelerating Flash-Freeze Cracks!
      const chg = ctx.createOscillator(), cg = ctx.createGain();
      chg.type = 'sawtooth';
      chg.frequency.setValueAtTime(150, now);
      chg.frequency.exponentialRampToValueAtTime(1220, now + 0.72);
      const cbp = ctx.createBiquadFilter();
      cbp.type = 'bandpass';
      cbp.frequency.setValueAtTime(420, now);
      cbp.frequency.exponentialRampToValueAtTime(2800, now + 0.72);
      cbp.Q.setValueAtTime(3.0, now);
      cg.gain.setValueAtTime(0.001, now);
      cg.gain.linearRampToValueAtTime(0.28, now + 0.66);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.76);
      chg.connect(cbp); cbp.connect(cg); cg.connect(out);
      chg.start(now); chg.stop(now + 0.78);

      const chargeCracks = [0.16, 0.30, 0.42, 0.51, 0.58, 0.63, 0.67, 0.71];
      for (let i = 0; i < chargeCracks.length; i++) {
        scheduleIceCrack(now + chargeCracks[i], 0.22 + i * 0.03, 0.85 + i * 0.07);
      }

      // 2) Discharge Blast at t = +0.74s: Heavy Sub-Zero Cannon Boom + Glacial Shatter Crash!
      const tFire = now + 0.74;
      scheduleBuf('explosion', tFire, 0.96, 0.90, 1.05);
      scheduleBuf('crash',     tFire + 0.02, 0.72, 1.28, 0.82);

      const boom = ctx.createOscillator(), bg = ctx.createGain();
      boom.type = 'triangle';
      boom.frequency.setValueAtTime(150, tFire);
      boom.frequency.exponentialRampToValueAtTime(22, tFire + 0.92);
      bg.gain.setValueAtTime(0.001, tFire);
      bg.gain.linearRampToValueAtTime(0.55, tFire + 0.02);
      bg.gain.exponentialRampToValueAtTime(0.001, tFire + 1.02);
      boom.connect(bg); bg.connect(out);
      boom.start(tFire); boom.stop(tFire + 1.05);

      // 3) Rapid Cascading Ice-Block Shattering Barrage (10x overlapping multi-pitch cryo.mp3 + 16x crisp crystal cracks!)
      const cryoRates = [1.05, 1.38, 1.72, 0.92, 1.56, 1.24, 1.85, 1.12, 1.64, 0.88];
      for (let i = 0; i < cryoRates.length; i++) {
        const dtOff = i * 0.088;
        const vol = (i === 0 ? 1.15 : 0.88) * (1.0 - i * 0.045);
        scheduleBuf('cryo', tFire + dtOff, vol, cryoRates[i], 0.42);
      }
      for (let k = 0; k < 16; k++) {
        const dtOff = k * 0.058 + Math.random() * 0.018;
        scheduleIceCrack(tFire + dtOff, 0.48 * (1.0 - k * 0.035), 0.78 + (k % 5) * 0.18);
      }
    }
    playWingFlap() {
      // Lowered volume & throttled so colossal dragon flaps sound cinematic rather than noisy!
      if (this.playClip('wing_flap', 0.40, 1.36 + Math.random() * 0.10, {
        channel: 'kg_flap',
        maxDur: 0.85,
        fadeOut: 0.18,
        minInterval: 0.24
      })) return;
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      const bLen = Math.floor(ctx.sampleRate * 0.34);
      const buf = ctx.createBuffer(1, bLen, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < bLen; i++) {
        const u = i / bLen;
        ch[i] = (Math.random() * 2 - 1) * Math.sin(u * Math.PI) * (1.0 - u * 0.4);
      }
      const ns = ctx.createBufferSource(); ns.buffer = buf;
      const lp = ctx.createBiquadFilter();
      lp.type = 'bandpass';
      lp.frequency.setValueAtTime(220, now);
      lp.frequency.exponentialRampToValueAtTime(90, now + 0.32);
      lp.Q.setValueAtTime(1.1, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.18, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      ns.connect(lp); lp.connect(g); g.connect(this.sfxOut || ctx.destination);
      ns.start(now);
    }
    playMothraWingFlap() {
      // Soft, airy silky moth-wing whoosh (gentle low volume so 5 rapid flaps feel light & pleasant!)
      if (!this.ensure()) return;
      const nowMs = performance.now();
      if (this._lastMothFlapMs && nowMs - this._lastMothFlapMs < 150) return;
      this._lastMothFlapMs = nowMs;
      const ctx = this.ctx, now = ctx.currentTime;
      if (!this._mothFlapBuf) {
        const bLen = Math.floor(ctx.sampleRate * 0.24);
        const buf = ctx.createBuffer(1, bLen, ctx.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < bLen; i++) {
          const u = i / bLen;
          ch[i] = (Math.random() * 2 - 1) * Math.pow(Math.sin(u * Math.PI), 1.5);
        }
        this._mothFlapBuf = buf;
      }
      const ns = ctx.createBufferSource(); ns.buffer = this._mothFlapBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.setValueAtTime(1.4, now);
      bp.frequency.setValueAtTime(520 + Math.random() * 80, now);
      bp.frequency.exponentialRampToValueAtTime(240, now + 0.22);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.15, now + 0.045);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
      ns.connect(bp); bp.connect(g); g.connect(this.sfxOut || ctx.destination);
      ns.start(now);
    }
    playBiteSnap(heavy = false) {
      // Visceral multi-layered Kaiju Jaw-Clamp Crunch + Meaty Chew/Tear + Deep Guttural Beast Growl
      // (Replaces audio/bite.mp3 which sounded like a metallic sword slash!)
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      const out = this.sfxOut || ctx.destination;
      const jitter = 0.94 + Math.random() * 0.12;

      // 1) Heavy Jaw-Clamp Fleshy Impact Thud (low-frequency slam, zero high metallic hiss)
      const thudOsc = ctx.createOscillator();
      const thudLp = ctx.createBiquadFilter();
      const thudG = ctx.createGain();
      thudOsc.type = 'triangle';
      thudOsc.frequency.setValueAtTime((heavy ? 132 : 168) * jitter, now);
      thudOsc.frequency.exponentialRampToValueAtTime(heavy ? 32 : 46, now + (heavy ? 0.18 : 0.12));
      thudLp.type = 'lowpass';
      thudLp.frequency.setValueAtTime(heavy ? 240 : 320, now);
      thudG.gain.setValueAtTime(0.001, now);
      thudG.gain.linearRampToValueAtTime(heavy ? 0.56 : 0.42, now + 0.012);
      thudG.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.21 : 0.14));
      thudOsc.connect(thudLp); thudLp.connect(thudG); thudG.connect(out);
      thudOsc.start(now); thudOsc.stop(now + 0.24);

      // 2) Staggered Bone/Flesh Crunch & Chewing Tear Bursts (strictly low-mid 220-780Hz grit!)
      const crunchTimes = heavy ? [0.014, 0.18, 0.34] : [0.010, 0.105];
      const crunchGains = heavy ? [0.46, 0.36, 0.28] : [0.38, 0.26];
      const crunchDurs  = heavy ? [0.14, 0.15, 0.16] : [0.095, 0.105];
      for (let c = 0; c < crunchTimes.length; c++) {
        const t0 = now + crunchTimes[c];
        const dur = crunchDurs[c];
        const len = Math.max(256, Math.floor(ctx.sampleRate * dur));
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const ch = buf.getChannelData(0);
        // Generate coarse organic crunch/chew crackle (brown-integrated noise + crisp bite impulses)
        let prev = 0;
        for (let i = 0; i < len; i++) {
          const u = i / len;
          const white = Math.random() * 2 - 1;
          prev = prev * 0.72 + white * 0.28;
          // Micro bone/cartilage snaps scattered across the bite envelope
          const crackle = (Math.random() < 0.045) ? (Math.random() * 2 - 1) * 1.45 : 0;
          const chewMod = 0.65 + 0.35 * Math.sin(u * Math.PI * (heavy ? 5.0 : 4.0));
          const env = Math.sin(Math.pow(u, 0.55) * Math.PI);
          ch[i] = (prev * 1.55 + crackle * 0.55) * chewMod * env;
        }
        const ns = ctx.createBufferSource();
        ns.buffer = buf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime((heavy ? 360 - c * 45 : 520 - c * 60) * jitter, t0);
        bp.Q.setValueAtTime(1.6, t0);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(heavy ? 760 : 940, t0);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(crunchGains[c], t0 + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
        ns.connect(bp); bp.connect(lp); lp.connect(g); g.connect(out);
        ns.start(t0);
      }

      // 3) Deep Guttural Beast Throat Growl (dual detuned sawtooth + vocal-cord AM rumble!)
      const growlDur = heavy ? 0.56 : 0.30;
      const gOsc1 = ctx.createOscillator();
      const gOsc2 = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const gFilter = ctx.createBiquadFilter();
      const gAmp = ctx.createGain();
      const gMaster = ctx.createGain();

      gOsc1.type = 'sawtooth';
      gOsc2.type = 'sawtooth';
      const baseHz = (heavy ? 54 : 78) * jitter;
      gOsc1.frequency.setValueAtTime(baseHz * 1.12, now);
      gOsc1.frequency.exponentialRampToValueAtTime(baseHz * 0.78, now + growlDur);
      gOsc2.frequency.setValueAtTime(baseHz * 1.21, now);
      gOsc2.frequency.exponentialRampToValueAtTime(baseHz * 0.84, now + growlDur);

      // Guttural vocal-cord rattle modulation (21Hz Godzilla sub-growl / 31Hz Ghidorah snarl)
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(heavy ? 21 : 31, now);
      lfoGain.gain.setValueAtTime(0.38, now);
      gAmp.gain.setValueAtTime(0.62, now);
      lfo.connect(lfoGain);
      lfoGain.connect(gAmp.gain);

      gFilter.type = 'lowpass';
      gFilter.frequency.setValueAtTime(heavy ? 260 : 380, now);
      gFilter.frequency.exponentialRampToValueAtTime(heavy ? 155 : 220, now + growlDur);
      gFilter.Q.setValueAtTime(3.2, now);

      gMaster.gain.setValueAtTime(0.001, now);
      gMaster.gain.linearRampToValueAtTime(heavy ? 0.42 : 0.30, now + 0.045);
      gMaster.gain.exponentialRampToValueAtTime(0.001, now + growlDur);

      gOsc1.connect(gFilter);
      gOsc2.connect(gFilter);
      gFilter.connect(gAmp);
      gAmp.connect(gMaster);
      gMaster.connect(out);

      gOsc1.start(now); gOsc2.start(now); lfo.start(now);
      gOsc1.stop(now + growlDur + 0.03);
      gOsc2.stop(now + growlDur + 0.03);
      lfo.stop(now + growlDur + 0.03);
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
    playCrossLaser() {
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain();
      o1.type = 'triangle'; o2.type = 'sine';
      o1.frequency.setValueAtTime(1480, now);
      o1.frequency.exponentialRampToValueAtTime(620, now + 0.30);
      o2.frequency.setValueAtTime(2220, now);
      o2.frequency.exponentialRampToValueAtTime(980, now + 0.26);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.24, now + 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      o1.connect(g); o2.connect(g); g.connect(this.sfxOut || ctx.destination);
      o1.start(now); o2.start(now);
      o1.stop(now + 0.36); o2.stop(now + 0.36);
    }
    playExplosion(scale = 0.8) {
      this.playOilExplosion((scale || 0.8) >= 0.72);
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
    playElectricShock() {
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      // High-voltage 60Hz transformer hum + crackling sharp arc discharges!
      const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain();
      o1.type = 'sawtooth'; o2.type = 'square';
      o1.frequency.setValueAtTime(120, now);
      o1.frequency.linearRampToValueAtTime(60, now + 0.65);
      o2.frequency.setValueAtTime(980, now);
      o2.frequency.exponentialRampToValueAtTime(240, now + 0.22);
      o2.frequency.setValueAtTime(1420, now + 0.24);
      o2.frequency.exponentialRampToValueAtTime(320, now + 0.58);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.28, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
      o1.connect(g); o2.connect(g); g.connect(this.sfxOut || ctx.destination);
      o1.start(now); o2.start(now);
      o1.stop(now + 0.70); o2.stop(now + 0.70);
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
  uniform int uMapTheme;
  uniform sampler2D uHdriTex;
  uniform float uHdriReady;
  uniform float uHdriExp;
  uniform sampler2D uHorizonTex;
  uniform float uClipY;
  out vec4 outColor;

  vec2 eqUV(vec3 d) {
    return vec2(atan(d.z, d.x) * 0.15915494 + 0.5, acos(clamp(d.y, -1.0, 1.0)) * 0.31830989);
  }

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

    if (uMapTheme == 1 || uMapTheme == 2) {
      vec3 skyCol;
      if (uHdriReady > 0.5) {
        // Real 360° Poly Haven Photographed Forest/Hill Horizon + Blue Cumulus Sky HDRI!
        // Slight -0.028 vertical shift lifts the real photographed treeline cleanly above the flat map edge!
        vec3 hdriDir = normalize(vec3(dir.x, clamp(dir.y - 0.028, -0.45, 0.999), dir.z));
        skyCol = textureLod(uHdriTex, eqUV(hdriDir), 0.0).rgb * uHdriExp;
      } else {
        vec3 sunD = normalize(vec3(-0.52, 0.52, 0.68));
        float cosT = max(dot(dir, sunD), 0.0);
        float elev = max(0.0, dir.y);
        float airMass = 1.0 / (elev + 0.15 * pow(elev * 90.0 + 3.885, -1.253));
        vec3 trans = exp(-vec3(0.055, 0.132, 0.315) * airMass * 1.12);
        skyCol = (vec3(1.0) - trans) * vec3(0.56, 0.82, 1.18) * (0.68 + 0.32 * 0.75 * (1.0 + cosT * cosT));
      }
      skyCol = (skyCol * (2.51 * skyCol + 0.03)) / (skyCol * (2.43 * skyCol + 0.59) + 0.14);
      outColor = vec4(pow(clamp(skyCol, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
      return;
    } else if (uMapTheme == 3) {
      // Map 4: Nighttime Neon Metropolis Sky (深夜暗黑夜空、點點星光與低空霓虹都市光暈!)
      vec3 hor = vec3(0.055, 0.036, 0.095);
      vec3 mid = vec3(0.016, 0.020, 0.044);
      vec3 zen = vec3(0.006, 0.008, 0.020);
      vec3 col = mix(hor, mid, smoothstep(0.0, 0.28, max(0.0, h)));
      col = mix(col, zen, smoothstep(0.22, 0.85, max(0.0, h)));
      vec2 cp = dir.xz / (max(0.10, dir.y) + 0.18) * 0.42 + vec2(uTime * 0.005, 0.0);
      float cld = fbmCloud(cp);
      // Faint dark night clouds underlit slightly by city neon
      col = mix(col, vec3(0.08, 0.055, 0.13), smoothstep(0.48, 0.80, cld) * smoothstep(0.01, 0.22, h) * 0.42);
      // Crisp twinkling night stars high overhead
      vec2 starUV = floor(dir.xz / max(0.18, dir.y) * 95.0);
      float starH = hash21(starUV);
      float star = step(0.994, starH) * smoothstep(0.16, 0.42, h) * (0.65 + 0.35 * sin(uTime * 3.0 + starH * 50.0));
      col += vec3(0.75, 0.86, 1.0) * star * 0.85;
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
  uniform vec4 uShadowPlane;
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
      vec3 sn = uShadowPlane.xyz;
      float denom = max(0.26, dot(uSunDir, sn));
      float distToPlane = dot(wp.xyz, sn) - uShadowPlane.w;
      float t = max(0.0, distToPlane) / denom;
      vec3 sp = wp.xyz - uSunDir * t;
      gl_Position = uViewProj * vec4(sp, 1.0);
      vWorldPos = sp; vWorldNormal = sn; vRestPos = aPosition; vMatData = aMatData;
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
  uniform int uAltSkin;
  uniform sampler2D uHdriTex;
  uniform float uHdriReady;
  uniform float uHdriExp;
  uniform vec3 uMuzzlePos;
  uniform vec3 uChestPos;
  uniform float uClipY;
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
    if (vWorldPos.y < uClipY) discard;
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
    vec3 sunIrr = vec3(0.76, 0.79, 0.83);
    vec3 iblSpecCol = vec3(0.0);
    if (uHdriReady > 0.5 && uStudioMode == 0) {
      vec2 nUV = vec2(atan(N.z, N.x) * 0.15915494 + 0.5, acos(clamp(N.y, -1.0, 1.0)) * 0.31830989);
      vec3 R = reflect(-V, N);
      vec2 rUV = vec2(atan(R.z, R.x) * 0.15915494 + 0.5, acos(clamp(R.y, -1.0, 1.0)) * 0.31830989);
      vec3 id = textureLod(uHdriTex, nUV, 6.0).rgb * uHdriExp;
      id = id / (vec3(1.0) + id);
      vec3 ispec = textureLod(uHdriTex, rUV, 3.2).rgb * uHdriExp;
      ispec = ispec / (vec3(1.0) + ispec);
      hemi = id * 0.32 * underAO;
      // Multiply specular IBL by albedo so Godzilla's dark charcoal scales NEVER turn chalky white!
      iblSpecCol = ispec * (albedo * 1.15 + vec3(0.008)) * (0.10 * sheenScale + 0.20 * wetMask);
      sunIrr = vec3(1.04, 0.96, 0.82);
    }

    vec3 color = albedo * (hemi + sunIrr * wrapNdl + vec3(0.82, 0.86, 0.90) * scaleGlint)
               + vec3(0.28, 0.31, 0.34) * wetGlint + iblSpecCol;

    float md = length(uMuzzlePos - vWorldPos);
    color += (albedo * 1.4 + 0.06) * vec3(0.15, 0.72, 1.45) * ((uMouthGlow * 1.2 + uBeamPower * 2.3) / (0.6 + md * md * 0.65));
    color += emissive + vec3(0.95, 0.58, 0.20) * uHitFlash * 0.28;
    if (uAltSkin == 1) {
      // Alternate Skin: Clean Deep-Crimson Obsidian Godzilla (zero world-space sliding blobs/glare!)
      float luma = dot(color, vec3(0.299, 0.587, 0.114));
      vec3 crim = vec3(luma * 1.22, luma * 0.54, luma * 0.62);
      color = mix(color * vec3(1.14, 0.64, 0.70), crim, 0.58);
    }

    // Unified Dark War-Smoke Fog (only in 1949 Ginza; clear air in Studio & HDRI sunlit maps!)
    if (uStudioMode == 0 && uHdriReady < 0.5) {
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
  uniform vec4 uShadowPlane;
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
      vec3 sn = uShadowPlane.xyz;
      float denom = max(0.26, dot(uSunDir, sn));
      float distToPlane = dot(wp.xyz, sn) - uShadowPlane.w;
      float t = max(0.0, distToPlane) / denom;
      vec3 sp = wp.xyz - uSunDir * t;
      gl_Position = uViewProj * vec4(sp, 1.0);
      vWorldPos = sp; vWorldNormal = sn; vRestPos = aPosition; vMatData = aMatData;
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
  uniform int uAltSkin;
  uniform sampler2D uHdriTex;
  uniform float uHdriReady;
  uniform float uHdriExp;
  uniform vec3 uMuzzle0;
  uniform vec3 uMuzzle1;
  uniform vec3 uMuzzle2;
  uniform float uClipY;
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
    if (vWorldPos.y < uClipY) discard;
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
    vec3 sunIrr = vec3(0.76, 0.78, 0.80);
    vec3 iblBronze = vec3(subtleBronzeEnv);
    if (uHdriReady > 0.5 && uStudioMode == 0) {
      vec2 nUV = vec2(atan(N.z, N.x) * 0.15915494 + 0.5, acos(clamp(N.y, -1.0, 1.0)) * 0.31830989);
      vec2 rUV = vec2(atan(R.z, R.x) * 0.15915494 + 0.5, acos(clamp(R.y, -1.0, 1.0)) * 0.31830989);
      vec3 id = textureLod(uHdriTex, nUV, 6.0).rgb * uHdriExp;
      id = id / (vec3(1.0) + id);
      vec3 ir = textureLod(uHdriTex, rUV, 2.5).rgb * uHdriExp;
      ir = ir / (vec3(1.0) + ir);
      hemi = id * 0.36 * underAO;
      iblBronze = ir * 0.34 * specScale;
      sunIrr = vec3(1.06, 0.96, 0.80);
    }

    vec3 color = albedo * (hemi + sunIrr * wrapNdl + vec3(1.05, 0.98, 0.86) * goldSpec + iblBronze)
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
    if (uAltSkin == 1) {
      // Alternate Skin: Silver-Obsidian Cosmic Ghidorah (黑銀異色王者基多拉!)
      float luma = dot(color, vec3(0.32, 0.56, 0.12));
      color = mix(vec3(luma * 0.88, luma * 0.92, luma * 1.14), vec3(luma * 1.08, luma * 0.82, luma * 1.24), 0.35);
    }

    // Unified Dark War-Smoke Fog (only in 1949 Ginza; clear air in Studio & HDRI sunlit maps!)
    if (uStudioMode == 0 && uHdriReady < 0.5) {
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
  uniform vec4 uShadowPlane;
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
      vec3 sn = uShadowPlane.xyz;
      float denom = max(0.26, dot(uSunDir, sn));
      float distToPlane = dot(wp.xyz, sn) - uShadowPlane.w;
      float t = max(0.0, distToPlane) / denom;
      vec3 sp = wp.xyz - uSunDir * t;
      gl_Position = uViewProj * vec4(sp, 1.0);
      vWorldPos = sp; vWorldNormal = sn; vRestPos = aPosition; vMatData = aMatData; vSkinRot = mat3(1.0);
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
  uniform int uAltSkin;
  uniform sampler2D uHdriTex;
  uniform float uHdriReady;
  uniform float uHdriExp;
  uniform sampler2D uHorizonTex;
  uniform float uClipY;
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
    if (vWorldPos.y < uClipY) discard;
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
    vec3 sunIrr = vec3(1.10, 1.03, 0.96);
    float fres = pow(1.0 - max(dot(N, V), 0.0), 3.6);
    vec3 specTint = mix(albedo * 1.3 + vec3(0.08), vec3(1.0, 0.97, 0.94), step(1.5, matId));
    vec3 rimCol = vec3(0.32, 0.30, 0.28) * 0.16;
    if (uHdriReady > 0.5 && uStudioMode == 0) {
      vec2 nUV = vec2(atan(N.z, N.x) * 0.15915494 + 0.5, acos(clamp(N.y, -1.0, 1.0)) * 0.31830989);
      vec3 id = textureLod(uHdriTex, nUV, 6.0).rgb * uHdriExp;
      id = id / (vec3(1.0) + id);
      amb = id * 0.34 * (0.34 + 0.66 * ao);
      sunIrr = vec3(1.06, 0.96, 0.80);
      rimCol = id * albedo * 0.22;
    }
    vec3 col = albedo * (amb + sunIrr * (diff * 0.84 + wrapDiff * 0.18))
             + specTint * spec * (0.35 + 0.65 * ao)
             + rimCol * fres * ao + emissive;

    if (uFreezeLevel > 0.01) {
      vec3 iceCol = mix(vec3(0.42, 0.78, 0.98), vec3(0.84, 0.96, 1.0), fres);
      col = mix(col, iceCol, uFreezeLevel * 0.65) + vec3(0.14, 0.35, 0.52) * fres * uFreezeLevel;
    }
    col = mix(col, vec3(1.35, 1.28, 1.22), clamp(uHitFlash * 0.42, 0.0, 0.55));
    if (uAltSkin == 1) {
      // Alternate Skin: Deep Crimson-Copper / Royal-Violet-Gold Variant (異色摩斯拉!)
      col = vec3(col.r * 1.12 + col.g * 0.22, col.g * 0.58 + col.b * 0.20, col.b * 1.18 + col.g * 0.36);
    }
    if (uStudioMode == 0 && uHdriReady < 0.5) {
      float dCam = length(uCamPos - vWorldPos);
      float fog = clamp(1.0 - exp(-dCam * 0.0085), 0.0, 0.55);
      col = mix(col, vec3(0.34, 0.36, 0.38), fog);
    }
    col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
    outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }`;


  // 3d. MFS-3 Kiryu (三式機龍 2002 雙背包重裝) 24-Bone Skinned Metallic PBR + Backlit Amber Lens Eye Shader
  const KIRYU_VS = `#version 300 es
  precision highp float;
  precision highp int;
  layout(location = 0) in vec3 aPosition;
  layout(location = 1) in vec3 aNormal;
  layout(location = 2) in vec3 aMatData;
  layout(location = 3) in vec2 aUV;
  layout(location = 4) in vec4 aJoints;
  layout(location = 5) in vec4 aWeights;
  uniform mat4 uViewProj;
  uniform mat4 uBones[24];
  uniform int uShadowPass;
  uniform float uShadowY;
  uniform vec4 uShadowPlane;
  uniform vec3 uSunDir;
  out vec3 vWorldPos;
  out vec3 vWorldNormal;
  out vec3 vMatData;
  out vec2 vUV;
  void main() {
    int j0 = int(aJoints.x + 0.5), j1 = int(aJoints.y + 0.5), j2 = int(aJoints.z + 0.5);
    mat4 sm = uBones[j0] * aWeights.x + uBones[j1] * aWeights.y + uBones[j2] * aWeights.z;
    vec4 wp = sm * vec4(aPosition, 1.0);
    if (uShadowPass == 1) {
      vec3 sn = uShadowPlane.xyz;
      float denom = max(0.26, dot(uSunDir, sn));
      float distToPlane = dot(wp.xyz, sn) - uShadowPlane.w;
      float t = max(0.0, distToPlane) / denom;
      vec3 sp = wp.xyz - uSunDir * t;
      gl_Position = uViewProj * vec4(sp, 1.0);
      vWorldPos = sp; vWorldNormal = sn; vMatData = aMatData; vUV = aUV;
      return;
    }
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(sm) * normalize(aNormal));
    vMatData = aMatData;
    vUV = aUV;
    gl_Position = uViewProj * wp;
  }`;

  const KIRYU_FS = `#version 300 es
  precision highp float;
  precision highp int;
  in vec3 vWorldPos;
  in vec3 vWorldNormal;
  in vec3 vMatData;
  in vec2 vUV;
  uniform int uShadowPass;
  uniform vec3 uCamPos;
  uniform vec3 uSunDir;
  uniform float uTime;
  uniform float uHitFlash;
  uniform float uFreezeLevel;
  uniform float uCoreGlow;
  uniform int uStudioMode;
  uniform int uAltSkin;
  uniform sampler2D uAlbedoTex;
  uniform sampler2D uNormalTex;
  uniform sampler2D uEyeTex;
  uniform sampler2D uEyeRedTex;
  uniform sampler2D uHdriTex;
  uniform float uHdriReady;
  uniform float uHdriExp;
  uniform float uClipY;
  out vec4 outColor;

  vec3 sampleKiryuHdri(vec3 dir) {
    vec3 d = normalize(dir);
    float phi = atan(d.z, d.x);
    float u = phi / (2.0 * 3.14159265) + 0.5;
    float v = 0.5 - asin(clamp(d.y, -1.0, 1.0)) / 3.14159265;
    return texture(uHdriTex, vec2(u, v)).rgb * uHdriExp;
  }

  void main() {
    if (uClipY > -9000.0 && vWorldPos.y < uClipY) discard;
    if (uShadowPass == 1) {
      if (vMatData.x > 2.5) discard; // laser blades cast no shadow
      outColor = vec4(0.0, 0.0, 0.0, uStudioMode == 1 ? 0.30 : 0.48);
      return;
    }

    vec3 V = normalize(uCamPos - vWorldPos);
    vec3 N = normalize(vWorldNormal);
    if (!gl_FrontFacing) N = -N;
    vec3 L = normalize(uSunDir);
    float matId = vMatData.x;

    // 3) Plasma Cyan-White Laser Blade
    if (matId > 2.5) {
      float tip = clamp(vMatData.z, 0.0, 1.0);
      vec3 bCol = mix(vec3(0.28, 0.90, 1.35), vec3(1.15, 1.35, 1.45), pow(tip, 0.65));
      outColor = vec4(bCol, 1.0);
      return;
    }

    // 2) Chest Absolute Zero Cryo Core Prism
    if (matId > 1.5) {
      float pulse = 0.85 + 0.25 * sin(uTime * 16.0);
      vec3 cCol = mix(vec3(0.45, 0.92, 1.15), vec3(1.15, 1.45, 1.60), clamp(uCoreGlow, 0.0, 1.0)) * pulse;
      outColor = vec4(cCol, 1.0);
      return;
    }

    // 1) Backlit Amber-Gold / Berserk-Red Fresnel Compound Eye Lens (Crisp Clearcoat Optical Lens!)
    if (matId > 0.5) {
      vec3 eyeSample = pow(max((uAltSkin == 1) ? texture(uEyeRedTex, vUV).rgb : texture(uEyeTex, vUV).rgb, vec3(0.0)), vec3(2.2));
      vec3 H = normalize(L + V);
      float spec = pow(max(dot(N, H), 0.0), 128.0) * 1.65;
      float spec2 = pow(max(dot(N, normalize(normalize(vec3(-0.6, 0.7, 0.5)) + V)), 0.0), 48.0) * 0.45;
      float fres = pow(1.0 - max(dot(N, V), 0.0), 3.4);
      vec3 col = eyeSample * (uAltSkin == 1 ? 2.45 : 2.15) + vec3(1.0, 0.96, 0.88) * (spec + spec2) + vec3(0.65, 0.86, 1.0) * fres * 0.45;
      col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
      outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
      return;
    }

    // 0) High-Detail Linear Cook-Torrance GGX Brushed Titanium-Steel Armor (1K Albedo + Sharp 1K Normal + ACES Filmic!)
    vec3 Ngeom = N;
    #ifndef MOBILE_GPU
    vec3 dp1 = dFdx(vWorldPos);
    vec3 dp2 = dFdy(vWorldPos);
    vec2 duv1 = dFdx(vUV);
    vec2 duv2 = dFdy(vUV);
    vec3 dp2perp = cross(dp2, N);
    vec3 dp1perp = cross(N, dp1);
    vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
    vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;
    float invmax = inversesqrt(max(dot(T, T), dot(B, B)) + 1e-8);
    mat3 TBN = mat3(T * invmax, B * invmax, N);
    vec3 nTex = texture(uNormalTex, vUV).xyz * 2.0 - 1.0;
    nTex.xy *= vec2(0.88, -0.88);
    N = normalize(TBN * normalize(nTex));
    #endif

    // Convert 1K albedo sRGB -> Linear & carve deep micro-panel contrast (Neutral Titanium-Steel Grey, controlled satin sheen!)
    vec3 texLin = pow(max(texture(uAlbedoTex, vUV).rgb, vec3(0.001)), vec3(2.2));
    float texLum = dot(texLin, vec3(0.299, 0.587, 0.114));
    // Auto-derive material mask: dark gunmetal joints/cannons vs matte-satin neutral grey titanium plates
    float plateMask = smoothstep(0.18, 0.52, texLum);
    vec3 tintLin = (uAltSkin == 1) ? vec3(0.16, 0.16, 0.18) : vec3(0.44, 0.44, 0.45);
    vec3 baseCol = texLin * tintLin * mix(0.82, 1.12, plateMask);
    float metalness = mix(0.56, 0.40, plateMask);
    float roughness = mix(0.48, 0.38, plateMask);
    float a2 = roughness * roughness;
    float a4 = a2 * a2;
    vec3 F0 = mix(vec3(0.04), baseCol, metalness);

    // Subtle panel-bevel cavity contrast from perturbed normal delta
    float nDelta = clamp(1.0 - dot(N, Ngeom), 0.0, 0.35);
    float microCavity = 1.0 - nDelta * 0.65;

    float ndv = max(dot(N, V), 0.001);
    vec3 kDiffColor = baseCol * (1.0 - metalness);

    // Helper: Cook-Torrance GGX direct light contribution (Neutral Greyscale Studio & World Lighting)
    vec3 L1 = L;
    vec3 L2 = normalize(vec3(-L.x * 0.85 - 0.35, 0.45, -L.z * 0.75 + 0.40));
    vec3 L3 = normalize(vec3(0.25, 0.30, -0.92));

    vec3 direct = vec3(0.0);
    for (int li = 0; li < 3; li++) {
      vec3 Li = (li == 0) ? L1 : ((li == 1) ? L2 : L3);
      vec3 lCol = (li == 0)
        ? (uStudioMode == 1 ? vec3(2.35, 2.35, 2.34) : vec3(2.25, 2.24, 2.22))
        : ((li == 1) ? vec3(0.76, 0.77, 0.79) : vec3(0.60, 0.61, 0.63));
      float ndl = max(dot(N, Li), 0.0);
      if (ndl > 0.0001) {
        vec3 H = normalize(Li + V);
        float ndh = max(dot(N, H), 0.0);
        float hdv = max(dot(H, V), 0.0);
        float denomD = ndh * ndh * (a4 - 1.0) + 1.0;
        float D = a4 / (3.14159265 * denomD * denomD + 1e-5);
        float kG = (roughness + 1.0); kG = (kG * kG) * 0.125;
        float G = (ndv / (ndv * (1.0 - kG) + kG)) * (ndl / (ndl * (1.0 - kG) + kG));
        vec3 F = F0 + (1.0 - F0) * pow(1.0 - hdv, 5.0);
        vec3 spec = (D * G * F) / (4.0 * ndv * ndl + 0.001);
        vec3 kD = (vec3(1.0) - F) * (1.0 - metalness);
        direct += (kD * baseCol / 3.14159265 + spec * 0.78) * lCol * ndl;
      }
    }

    // Controlled Neutral Satin Metallic IBL (reduced reflectivity + zero blue cast!)
    vec3 R = reflect(-V, N);
    vec3 envRefl;
    if (uHdriReady > 0.5 && uStudioMode == 0) {
      vec3 hdri = sampleKiryuHdri(R);
      float hdriLum = dot(hdri, vec3(0.299, 0.587, 0.114));
      envRefl = mix(hdri, vec3(hdriLum), 0.55) * 0.48;
    } else {
      float skyBand = smoothstep(-0.15, 0.55, R.y);
      float topBox = smoothstep(0.62, 0.92, R.y) * 0.55;
      float sideBox = pow(max(0.0, dot(R, normalize(vec3(0.65, 0.35, 0.68)))), 10.0) * 0.70;
      float fillBox = pow(max(0.0, dot(R, normalize(vec3(-0.72, 0.28, -0.62)))), 8.0) * 0.42;
      envRefl = mix(vec3(0.10, 0.10, 0.11), vec3(0.52, 0.53, 0.55), skyBand) + vec3(0.68, 0.69, 0.70) * (topBox + sideBox + fillBox);
    }
    vec3 F_ibl = F0 + (max(vec3(1.0 - roughness), F0) - F0) * pow(1.0 - ndv, 4.4);
    vec3 hemiAmb = mix(vec3(0.11, 0.11, 0.12), vec3(0.48, 0.49, 0.50), N.y * 0.5 + 0.5);
    vec3 ibl = (kDiffColor * hemiAmb * 0.85 + envRefl * F_ibl * mix(0.38, 0.58, metalness)) * microCavity;

    // Subtle neutral silver edge silhouette rim
    float fres = pow(1.0 - ndv, 3.8);
    vec3 rimCol = vec3(0.54, 0.55, 0.56) * fres * (0.16 + 0.18 * plateMask);

    vec3 col = direct * microCavity + ibl + rimCol;

    // Hit Flash & Cryo Freeze Shell
    col = mix(col, vec3(1.85, 1.45, 1.05), clamp(uHitFlash * 0.65, 0.0, 0.75));
    if (uFreezeLevel > 0.01) {
      vec3 iceCol = vec3(0.56, 0.95, 1.35) * (0.75 + 0.85 * fres);
      col = mix(col, iceCol, clamp(uFreezeLevel * 0.72, 0.0, 0.78));
    }

    // Gentle distance fog (matching game maps, disabled in Studio)
    if (uStudioMode == 0) {
      float dist = length(uCamPos - vWorldPos);
      float fogF = 1.0 - exp(-dist * 0.0036);
      col = mix(col, vec3(0.24, 0.29, 0.36), clamp(fogF, 0.0, 0.38));
    }
    // ACES Filmic Tone Mapping + True sRGB Gamma (matching preview-kiryu.html!)
    col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
    outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }`;

  // 3c. Mothra Leo (摩斯拉 LEO / 綠の守護神) 16-Bone Skinned Volumetric Shell-Fur + UV Wing Shader
  const LEO_VS = `#version 300 es
  precision highp float;
  precision highp int;
  layout(location = 0) in vec3 aPosition;
  layout(location = 1) in vec3 aNormal;
  layout(location = 2) in vec3 aMatData;
  layout(location = 3) in vec2 aUV;
  layout(location = 4) in vec4 aFurData;
  layout(location = 5) in vec4 aJoints;
  layout(location = 6) in vec4 aWeights;
  uniform mat4 uViewProj;
  uniform mat4 uBones[16];
  uniform int uShadowPass;
  uniform float uShadowY;
  uniform vec4 uShadowPlane;
  uniform vec3 uSunDir;
  uniform float uShellH;
  uniform float uFurLenScale;
  uniform float uTime;
  out vec3 vWorldPos;
  out vec3 vWorldNormal;
  out vec3 vRestPos;
  out vec3 vMatData;
  out vec2 vUV;
  out vec3 vCombRest;
  out float vFurLen;
  out mat3 vSkinRot;
  void main() {
    int j0 = int(aJoints.x + 0.5), j1 = int(aJoints.y + 0.5);
    mat4 sm = uBones[j0] * aWeights.x + uBones[j1] * aWeights.y;
    vec3 rPos = aPosition;
    vec3 rNrm = normalize(aNormal);
    float fLen = aFurData.x * uFurLenScale;
    vec3 combR = normalize(aFurData.yzw + vec3(1e-5));
    if (uShadowPass == 0 && uShellH > 0.001 && fLen > 0.0005) {
      vec3 extrudeDir = normalize(mix(rNrm, combR, 0.36 * uShellH * uShellH));
      float wind = sin(uTime * 5.2 + rPos.z * 9.0 + rPos.x * 6.0) * 0.004 * uShellH * uShellH;
      rPos += extrudeDir * (fLen * uShellH) + vec3(0.0, wind, -abs(wind) * 0.5);
    }
    vec4 wp = sm * vec4(rPos, 1.0);
    if (uShadowPass == 1) {
      vec3 sn = uShadowPlane.xyz;
      float denom = max(0.26, dot(uSunDir, sn));
      float distToPlane = dot(wp.xyz, sn) - uShadowPlane.w;
      float t = max(0.0, distToPlane) / denom;
      vec3 sp = wp.xyz - uSunDir * t;
      gl_Position = uViewProj * vec4(sp, 1.0);
      vWorldPos = sp; vWorldNormal = sn; vRestPos = aPosition; vMatData = aMatData;
      vUV = aUV; vCombRest = combR; vFurLen = 0.0; vSkinRot = mat3(1.0);
      return;
    }
    vSkinRot = mat3(sm);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(vSkinRot * rNrm);
    vRestPos = aPosition;
    vMatData = aMatData;
    vUV = aUV;
    vCombRest = combR;
    vFurLen = fLen;
    gl_Position = uViewProj * wp;
  }`;

  const LEO_FS = `#version 300 es
  precision highp float;
  precision highp int;
  in vec3 vWorldPos;
  in vec3 vWorldNormal;
  in vec3 vRestPos;
  in vec3 vMatData;
  in vec2 vUV;
  in vec3 vCombRest;
  in float vFurLen;
  in mat3 vSkinRot;
  uniform int uShadowPass;
  uniform vec3 uCamPos;
  uniform vec3 uSunDir;
  uniform float uTime;
  uniform float uShellH;
  uniform float uScalePower;
  uniform float uMirrorGlow;
  uniform float uHitFlash;
  uniform float uFreezeLevel;
  uniform int uStudioMode;
  uniform int uAltSkin;
  uniform sampler2D uHdriTex;
  uniform float uHdriReady;
  uniform float uHdriExp;
  uniform sampler2D uHorizonTex;
  uniform float uClipY;
  out vec4 outColor;

  float hash31(vec3 p) { p = fract(p * 0.3183099 + 0.13); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise3(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    float n000 = hash31(i), n100 = hash31(i + vec3(1,0,0)), n010 = hash31(i + vec3(0,1,0)), n110 = hash31(i + vec3(1,1,0));
    float n001 = hash31(i + vec3(0,0,1)), n101 = hash31(i + vec3(1,0,1)), n011 = hash31(i + vec3(0,1,1)), n111 = hash31(i + vec3(1,1,1));
    return mix(mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y), mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y), f.z);
  }
  float noise2(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1,0)), f.x), mix(hash21(i + vec2(0,1)), hash21(i + vec2(1,1)), f.x), f.y);
  }
  float fbm2(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 3; i++) { v += a * noise2(p); p = p * 2.06 + vec2(3.7, 1.9); a *= 0.5; }
    return v;
  }
  float evalFurStrand(vec3 restPos, vec3 combDir) {
    vec3 c = normalize(combDir + vec3(1e-5));
    float along = dot(restPos, c);
    vec3 perp = restPos - c * along;
  #ifdef MOBILE_GPU
    return clamp(noise3(perp * 52.0 + c * along * 20.0) * 0.72 + noise3(perp * 18.0 + c * along * 8.0) * 0.42 - 0.06, 0.0, 1.0);
  #else
    float fineH  = noise3(perp * 66.0 + c * along * 24.0);
    float microH = noise3((perp * 66.0 + c * along * 24.0) * 2.15 + vec3(4.1, 2.7, 8.3));
    float clumpH = noise3(perp * 22.0 + c * along * 9.0);
    return clamp((fineH * 0.50 + microH * 0.30 + clumpH * 0.34) * 1.16 - 0.10, 0.0, 1.0);
  #endif
  }
  float sdSeg(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a, ba = b - a;
    return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
  }
  vec3 paintForewing(vec2 uv, float isDorsal) {
    float u = uv.x, v = uv.y;
    vec2 warp = vec2(fbm2(uv * vec2(7.0, 9.0) + 1.3), fbm2(uv * vec2(8.0, 7.0) + 5.7)) - 0.5;
    vec2 wuv = uv + warp * vec2(0.085, 0.095);
    vec3 limeGreen = vec3(0.14, 0.46, 0.012), brightLime = vec3(0.26, 0.64, 0.024);
    vec3 fieryOrange = vec3(0.76, 0.14, 0.008), deepOrange = vec3(0.52, 0.06, 0.004);
    vec3 jetBlack = vec3(0.004, 0.005, 0.004), crimsonRed = vec3(0.54, 0.014, 0.010);
    vec3 pureWhite = vec3(0.92, 0.91, 0.86), goldenCore = vec3(0.96, 0.60, 0.012);
    float lv = fbm2(uv * 15.0);
    vec3 baseCol = mix(limeGreen, brightLime, lv * 0.65 + (1.0 - v) * 0.25);
    float orangeZone = smoothstep(0.14, 0.26, wuv.x) * (1.0 - smoothstep(0.62, 0.76, wuv.x)) * (1.0 - smoothstep(0.24, 0.43, wuv.y));
    baseCol = mix(baseCol, mix(deepOrange, fieryOrange, lv), orangeZone);
    float stripeCoord = wuv.x * 13.0 - wuv.y * 5.0 + warp.x * 2.2;
    float jag = fbm2(uv * vec2(18.0, 26.0) + vec2(2.1, 4.7));
    float blackBlotch = smoothstep(0.47, 0.59, (sin(stripeCoord * 3.14159) * 0.5 + 0.5) * 0.60 + jag * 0.56);
    float outerMargin = smoothstep(0.84, 0.94, v + warp.y * 0.07);
    float apexMask = smoothstep(0.64, 0.76, u - v * 0.24 + warp.x * 0.04);
    float leadBlack = (1.0 - smoothstep(0.02, 0.08, v)) * smoothstep(0.20, 0.34, u);
    float blackMask = max(max(blackBlotch * smoothstep(0.14, 0.25, u), outerMargin), max(apexMask, leadBlack));
    float limeRim = smoothstep(0.955, 0.992, v) * (1.0 - smoothstep(0.75, 0.88, u));
    vec3 col = mix(baseCol, jetBlack, blackMask * (1.0 - limeRim * 0.80));
    vec2 ep = vec2((u - 0.825) / 0.132, (v - 0.29) / 0.235);
    ep.y /= mix(1.08, 0.68, clamp(ep.x * 0.5 + 0.5, 0.0, 1.0));
    float ed = length(ep);
    col = mix(col, crimsonRed, 1.0 - smoothstep(0.88, 0.98, ed));
    col = mix(col, pureWhite, 1.0 - smoothstep(0.56, 0.63, ed));
    vec2 gp = (ep - vec2(0.05, -0.02)) * vec2(1.42, 1.38);
    col = mix(col, goldenCore, 1.0 - smoothstep(0.44, 0.53, length(gp)));
    float rootBlue = (1.0 - smoothstep(0.12, 0.28, u)) * (1.0 - smoothstep(0.65, 0.95, v));
    col = mix(col, vec3(0.14, 0.48, 0.72), rootBlue * 0.50);
    return col * mix(0.96, 1.05, isDorsal);
  }
  vec3 paintHindwing(vec2 uv, float isDorsal) {
    float u = uv.x, v = uv.y;
    vec3 limeBase = vec3(0.17, 0.50, 0.015), brightLime = vec3(0.30, 0.68, 0.028);
    vec3 vermilion = vec3(0.68, 0.075, 0.008), flameOrange = vec3(0.86, 0.19, 0.012);
    vec2 warp = vec2(fbm2(uv * 11.0 + 2.3), fbm2(uv * 12.0 + 7.1)) - 0.5;
    vec2 p = uv + warp * 0.042;
    float grad = fbm2(uv * 15.0);
    vec3 col = mix(limeBase, brightLime, grad * 0.55 + u * 0.35);
    float d = 1.0;
    d = min(d, sdSeg(p, vec2(0.28, 0.19), vec2(0.84, 0.21)));
    d = min(d, sdSeg(p, vec2(0.84, 0.21), vec2(0.82, 0.43)));
    d = min(d, sdSeg(p, vec2(0.82, 0.43), vec2(0.45, 0.43)));
    d = min(d, sdSeg(p, vec2(0.45, 0.43), vec2(0.55, 0.31)));
    d = min(d, sdSeg(p, vec2(0.30, 0.56), vec2(0.86, 0.58)));
    d = min(d, sdSeg(p, vec2(0.86, 0.58), vec2(0.84, 0.80)));
    d = min(d, sdSeg(p, vec2(0.84, 0.80), vec2(0.47, 0.78)));
    d = min(d, sdSeg(p, vec2(0.47, 0.78), vec2(0.57, 0.67)));
    float scrollMask = 1.0 - smoothstep(0.044, 0.060, d);
    float scrollCore = 1.0 - smoothstep(0.012, 0.040, d);
    col = mix(col, mix(vermilion, flameOrange, scrollCore * 0.60 + grad * 0.35), scrollMask * smoothstep(0.18, 0.28, u) * (1.0 - smoothstep(0.90, 0.96, u)));
    col = mix(col, vec3(0.14, 0.46, 0.68), (1.0 - smoothstep(0.05, 0.25, u)) * 0.42);
    return col * mix(0.96, 1.05, isDorsal);
  }

  void main() {
    if (vWorldPos.y < uClipY) discard;
    if (uShadowPass == 1) {
      outColor = vec4(0.03, 0.03, 0.04, uStudioMode == 1 ? 0.32 : 0.48);
      return;
    }
    float matId = vMatData.x, p1 = vMatData.y, ao = vMatData.z;
    float strand = evalFurStrand(vRestPos, vCombRest);
    if (uShellH > 0.001) {
      if (vFurLen < 0.001) discard;
      if (strand < mix(0.10, 0.94, pow(uShellH, 0.86))) discard;
    }
    vec3 geomN = normalize(gl_FrontFacing ? vWorldNormal : -vWorldNormal);
    vec3 N = geomN;
    vec3 V = normalize(uCamPos - vWorldPos);
    float ndv = clamp(dot(N, V), 0.0, 1.0);
    bool isFurryMat = ((matId < 2.5) || (matId > 4.5 && matId < 6.5)) && (vFurLen > 0.002);

    vec3 albedo = vec3(0.82, 0.80, 0.72);
    float specPower = 18.0, specScale = 0.08, fuzzStrength = 0.42;
    vec3 fuzzTint = vec3(0.96, 0.94, 0.88);
    vec3 emissive = vec3(0.0);

    if (matId < 0.5) {
      if (vFurLen < 0.002) {
        albedo = vec3(0.88, 0.86, 0.78); specPower = 44.0; specScale = 0.34; fuzzStrength = 0.0;
      } else {
        albedo = mix(vec3(0.46, 0.44, 0.36), vec3(0.92, 0.90, 0.82), smoothstep(0.0, 0.95, 0.38 + 0.62 * uShellH));
        fuzzStrength = 0.72; specScale = 0.04;
      }
    } else if (matId < 1.5) {
      if (vFurLen < 0.002 && p1 > 0.5) {
        float rib = sin(vRestPos.y * 165.0) * 0.5 + 0.5;
        albedo = mix(vec3(0.005, 0.006, 0.007), vec3(0.032, 0.034, 0.038), rib * 0.65);
        specPower = 110.0; specScale = 1.25; fuzzStrength = 0.0;
      } else {
        albedo = mix(vec3(0.006, 0.007, 0.009), vec3(0.024, 0.026, 0.032), smoothstep(0.20, 1.0, uShellH * 0.72));
        fuzzStrength = 0.14; fuzzTint = vec3(0.14, 0.16, 0.20); specScale = 0.04;
      }
    } else if (matId < 2.5) {
      float tAb = vUV.x, upness = p1 * 2.0 - 1.0, ax = abs(vRestPos.x);
      float chev = tAb * 3.85 - ax * 2.30 - (1.0 - smoothstep(-0.2, 0.85, upness)) * 0.32;
      float isLight = smoothstep(-0.15, 0.20, sin(chev * 6.28318));
      isLight *= (1.0 - (1.0 - smoothstep(-0.36, 0.04, upness))) * (1.0 - smoothstep(0.85, 0.96, tAb));
      vec3 iceBlue = mix(vec3(0.76, 0.84, 0.86), vec3(0.42, 0.68, 0.80), (sin(chev * 3.14159) * 0.5 + 0.5) * 0.72);
      albedo = mix(vec3(0.007, 0.009, 0.012), iceBlue, isLight) * mix(0.68, 1.08, uShellH * 0.65 + 0.35);
      fuzzStrength = mix(0.14, 0.68, isLight); fuzzTint = mix(vec3(0.14, 0.17, 0.22), vec3(0.76, 0.90, 0.98), isLight);
    } else if (matId < 3.5) {
      vec2 cellUV = vUV * vec2(54.0, 28.0);
      cellUV.x += mod(floor(cellUV.y), 2.0) * 0.5;
      float cellDot = 1.0 - smoothstep(0.22, 0.44, length(fract(cellUV) - 0.5));
      float dome = smoothstep(0.12, 0.88, ndv);
      albedo = mix(vec3(0.002, 0.008, 0.003), mix(vec3(0.006, 0.048, 0.012), vec3(0.075, 0.34, 0.11), cellDot * (0.45 + 0.55 * dome)), smoothstep(0.08, 0.38, ndv));
      emissive = vec3(0.012, 0.085, 0.025) * cellDot * smoothstep(0.22, 0.90, ndv);
      specPower = 240.0; specScale = 2.25; fuzzStrength = 0.0;
    } else if (matId < 4.5) {
      albedo = mix(vec3(0.42, 0.11, 0.004), vec3(0.92, 0.36, 0.016), p1);
      specPower = 80.0; specScale = 0.85; fuzzStrength = 0.0;
    } else if (matId < 5.5) {
      float diag = sin(vUV.x * 92.0 + vUV.y * 14.0) * 0.5 + 0.5;
      albedo = mix(vec3(0.46, 0.42, 0.11), vec3(0.86, 0.82, 0.34), mix(0.32, 0.96, diag * 0.45 + uShellH * 0.55));
      fuzzStrength = 0.64; fuzzTint = vec3(0.96, 0.92, 0.56);
    } else if (matId < 6.5) {
      float grad = smoothstep(0.06, 0.68, p1);
      albedo = mix(vec3(0.80, 0.86, 0.85), mix(vec3(0.09, 0.38, 0.66), vec3(0.24, 0.66, 0.88), 0.45 + uShellH * 0.55), grad);
      fuzzStrength = 0.72; fuzzTint = mix(vec3(0.92, 0.96, 0.98), vec3(0.42, 0.80, 0.98), grad);
    } else if (matId < 7.5) {
      albedo = paintForewing(vUV, p1);
      specPower = 30.0; specScale = 0.10; fuzzStrength = 0.08;
      if (uScalePower > 0.01) emissive += vec3(0.85, 1.0, 0.45) * uScalePower * 0.22;
    } else {
      albedo = paintHindwing(vUV, p1);
      specPower = 30.0; specScale = 0.10; fuzzStrength = 0.08;
      if (uScalePower > 0.01) emissive += vec3(1.0, 0.84, 0.32) * uScalePower * 0.22;
    }

    float shellAO = (uShellH > 0.001) ? mix(0.38, 1.08, pow(uShellH, 0.62)) : mix(0.68, 1.0, ao);
    float totalAO = ao * shellAO;
    vec3 L = normalize(uSunDir);
    float wrap = isFurryMat ? 0.38 : 0.20;
    float diffKey = clamp((dot(N, L) + wrap) / (1.0 + wrap), 0.0, 1.0);
    vec3 H = normalize(L + V);
    float spec = pow(max(0.0, dot(N, H)), specPower) * specScale;
    float fuzzHalo = pow(1.0 - ndv, 2.4) * fuzzStrength * (0.55 + 0.55 * uShellH);
    vec3 amb = uStudioMode == 1 ? vec3(0.44, 0.46, 0.48) : vec3(0.28, 0.30, 0.33);
    vec3 sunCol = uStudioMode == 1 ? vec3(1.06, 1.04, 1.00) : vec3(1.18, 0.98, 0.78);
    if (uHdriReady > 0.5 && uStudioMode == 0) {
      vec2 nUV = vec2(atan(N.z, N.x) * 0.15915494 + 0.5, acos(clamp(N.y, -1.0, 1.0)) * 0.31830989);
      vec3 id = textureLod(uHdriTex, nUV, 6.0).rgb * uHdriExp;
      id = id / (vec3(1.0) + id);
      amb = id * 0.38;
      sunCol = vec3(1.04, 0.95, 0.82);
    }
    vec3 col = albedo * (amb + sunCol * diffKey * 1.05) * totalAO;
    col += fuzzTint * fuzzHalo * (0.28 + 0.36 * diffKey) * totalAO + sunCol * spec * totalAO + emissive;
    if (uMirrorGlow > 0.01) {
      float fres = pow(1.0 - ndv, 2.0);
      col += mix(vec3(0.35, 1.0, 0.85), vec3(1.0, 0.96, 0.62), fres) * (0.20 + 1.10 * fres) * uMirrorGlow;
    }
    if (uFreezeLevel > 0.01) {
      float fres = pow(1.0 - ndv, 2.2);
      col = mix(col, mix(vec3(0.42, 0.78, 0.98), vec3(0.84, 0.96, 1.0), fres), uFreezeLevel * 0.65);
    }
    col = mix(col, vec3(1.35, 1.28, 1.22), clamp(uHitFlash * 0.42, 0.0, 0.55));
    if (uAltSkin == 1) {
      // Alternate Skin: Deep Crimson-Copper / Royal-Violet-Gold Variant (異色摩斯拉!)
      col = vec3(col.r * 1.12 + col.g * 0.22, col.g * 0.58 + col.b * 0.20, col.b * 1.18 + col.g * 0.36);
    }
    if (uStudioMode == 0 && uHdriReady < 0.5) {
      float dCam = length(uCamPos - vWorldPos);
      col = mix(col, vec3(0.34, 0.36, 0.38), clamp(1.0 - exp(-dCam * 0.0085), 0.0, 0.55));
    }
    col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
    outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }`;

  // 3d. Mothra Leo Soft Volumetric 3D VFX Shader (Heavenly Solar Cross, Mach Cone, Mirror Prisms, Explosions!)
  const LEO_VFX_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 aPos;
  layout(location = 1) in vec3 aNrm;
  layout(location = 2) in vec4 aCol;
  uniform mat4 uViewProj;
  out vec3 vWPos;
  out vec3 vWNrm;
  out vec4 vCol;
  void main() {
    gl_Position = uViewProj * vec4(aPos, 1.0);
    vWPos = aPos; vWNrm = aNrm; vCol = aCol;
  }`;

  const LEO_VFX_FS = `#version 300 es
  precision highp float;
  in vec3 vWPos;
  in vec3 vWNrm;
  in vec4 vCol;
  uniform vec3 uCamPos;
  out vec4 outColor;
  void main() {
    float nl = length(vWNrm);
    float soft = 1.0;
    if (nl > 0.05) {
      vec3 N = vWNrm / nl;
      vec3 V = normalize(uCamPos - vWPos);
      soft = pow(abs(dot(N, V)), 1.65);
    }
    outColor = vec4(vCol.rgb, vCol.a * soft);
  }`;

  // 3e. Mothra Leo GPU-Instanced Flapping Holographic Mini-Moth Clone Shader (56+ Tiny Swarming Moths in 1 Draw Call!)
  const LEO_MIRAGE_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 aPosition;
  layout(location = 1) in vec3 aNormal;
  layout(location = 2) in float aWingSide;
  layout(location = 3) in vec4 aInstPosScale; // xyz = worldPos, w = scale
  layout(location = 4) in vec4 aInstRotFlap;  // x = cosYaw, y = sinYaw, z = flapAngle, w = alpha
  layout(location = 5) in vec4 aInstTint;     // rgb = tint
  uniform mat4 uViewProj;
  out vec3 vWPos;
  out vec3 vWNrm;
  out vec3 vTint;
  out float vAlpha;
  void main() {
    vec3 p = aPosition;
    vec3 n = aNormal;
    if (abs(aWingSide) > 0.5) {
      float ang = aInstRotFlap.z * aWingSide;
      float c = cos(ang), s = sin(ang);
      p = vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z);
      n = vec3(n.x * c - n.y * s, n.x * s + n.y * c, n.z);
    }
    float cY = aInstRotFlap.x, sY = aInstRotFlap.y, sc = aInstPosScale.w;
    vec3 wp = vec3(
      (p.x * cY + p.z * sY) * sc + aInstPosScale.x,
      p.y * sc + aInstPosScale.y,
      (-p.x * sY + p.z * cY) * sc + aInstPosScale.z
    );
    vec3 wn = normalize(vec3(n.x * cY + n.z * sY, n.y, -n.x * sY + n.z * cY));
    vWPos = wp;
    vWNrm = wn;
    vTint = aInstTint.rgb;
    vAlpha = aInstRotFlap.w;
    gl_Position = uViewProj * vec4(wp, 1.0);
  }`;

  const LEO_MIRAGE_FS = `#version 300 es
  precision highp float;
  in vec3 vWPos;
  in vec3 vWNrm;
  in vec3 vTint;
  in float vAlpha;
  uniform vec3 uCamPos;
  out vec4 outColor;
  void main() {
    vec3 N = normalize(gl_FrontFacing ? vWNrm : -vWNrm);
    vec3 V = normalize(uCamPos - vWPos);
    float rim = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 1.45);
    vec3 col = mix(vTint * 0.72, vec3(0.96, 1.0, 0.90), rim * 0.85);
    outColor = vec4(col, (0.34 + 0.66 * rim) * vAlpha);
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
  uniform int uMapTheme;
  uniform float uGzBeamPwr;
  uniform vec3 uGzMuzzle;
  uniform vec3 uGzHit;
  uniform float uKgBeamPwr;
  uniform vec3 uKgHit0;
  uniform vec3 uKgHit1;
  uniform vec3 uKgHit2;
  uniform sampler2D uHdriTex;
  uniform float uHdriReady;
  uniform float uHdriExp;
  uniform sampler2D uHorizonTex;
  uniform float uClipY;
  out vec4 outColor;

  float hash21(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float vnoise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }
  vec3 closestSeg(vec3 p, vec3 a, vec3 b) {
    vec3 ab = b - a;
    float t = clamp(dot(p - a, ab) / max(1e-4, dot(ab, ab)), 0.0, 1.0);
    return a + ab * t;
  }
  void main() {
    if (vWorldPos.y < uClipY) discard;
    vec3 N = normalize(vNormal);
    vec3 base = vColor.rgb;
    vec3 emi = vec3(0.0);
    float tag = vColor.a;
    float specAmt = 0.08;

    if (tag < 0.15) {
      // Ground / Terrain / Roads / Seabed (theme-aware: Ginza wet asphalt vs Forest grass/mud vs Himeji lawn vs Metropolis roads!)
      if ((uMapTheme == 0 || uMapTheme == 2) && vWorldPos.y < -0.25) {
        float sand = 0.85 + 0.30 * sin(vWorldPos.x * 3.5 + sin(vWorldPos.z * 2.0)) * cos(vWorldPos.z * 3.1);
        base = mix(vec3(0.065, 0.072, 0.068), vec3(0.025, 0.035, 0.042), smoothstep(-0.6, -2.0, vWorldPos.y)) * sand;
      } else if (uMapTheme == 1) {
        // Clear Sunny Mountain Forest: Smooth organic wild grass/weeds + earthy dirt trail + glossy damp mud patches!
        float mudW = smoothstep(0.058, 0.102, tag);
        float macroN = vnoise2(vWorldPos.xz * 0.48);
        #ifdef MOBILE_GPU
        float detailN = vnoise2(vWorldPos.xz * 3.2);
        float grassBlade = 0.5 + 0.5 * sin(vWorldPos.x * 16.0 + vWorldPos.z * 11.0 + detailN * 4.5);
        #else
        float midN = vnoise2(vWorldPos.xz * 1.9);
        float fineN = vnoise2(vWorldPos.xz * 7.5);
        float detailN = midN * 0.60 + fineN * 0.40;
        // Directional shallow grass blades & tiny wild weed clumps (zero blocky squares!)
        float bladeA = 0.5 + 0.5 * sin(vWorldPos.x * 24.0 + vWorldPos.z * 14.0 + midN * 6.0);
        float bladeB = 0.5 + 0.5 * cos(vWorldPos.z * 26.0 - vWorldPos.x * 12.0 + fineN * 5.0);
        float grassBlade = bladeA * 0.55 + bladeB * 0.45;
        #endif
        float isGrass = smoothstep(-0.02, 0.08, base.g - base.r);
        // Meadow grass variation: sunlit chartreuse tips + shallow wild weed patches + dark soil underlayer
        vec3 grassCol = base * (0.84 + 0.24 * macroN + 0.16 * detailN);
        grassCol = mix(grassCol * 0.82, grassCol * vec3(1.12, 1.18, 0.88), grassBlade * 0.62);
        // Dry dirt / pebble trail
        vec3 dirtCol = base * (0.82 + 0.30 * detailN) + vec3(0.03, 0.02, 0.01) * (macroN - 0.5);
        vec3 dryCol = mix(dirtCol, grassCol, isGrass);
        // Rich dark wet muddy soil (mudW > 0): organic wet clods, subtle sheen & damp earth tone!
        vec3 mudCol = mix(vec3(0.18, 0.125, 0.08), vec3(0.30, 0.215, 0.14), detailN * 0.72 + macroN * 0.28);
        float puddleGloss = smoothstep(0.45, 0.82, macroN * 0.65 + detailN * 0.35);
        mudCol *= mix(1.0, 0.72, puddleGloss);
        base = mix(dryCol, mudCol, mudW);
        specAmt = mix(mix(0.06, 0.04, isGrass), mix(0.24, 0.52, puddleGloss), mudW);
      } else if (uMapTheme == 2) {
        // Osaka Castle Honmaru Smooth Grass Lawn, Gravel Courtyard & Park Promenades (zero checkerboard!)
        float n1 = vnoise2(vWorldPos.xz * 1.4);
        float n2 = vnoise2(vWorldPos.xz * 5.8);
        base = base * (0.88 + 0.18 * n1 + 0.10 * n2);
        specAmt = 0.06;
      } else {
        base = base * (uMapTheme == 0 ? 0.72 : 0.88);
        float fineTile = step(0.06, fract(vWorldPos.x * 1.5)) * step(0.06, fract(vWorldPos.z * 1.5));
        vec2 g2 = abs(fract(vWorldPos.xz * 0.25 - 0.5) - 0.5) / max(vec2(1e-4), fwidth(vWorldPos.xz * 0.25));
        float blockLine = 1.0 - min(min(g2.x, g2.y), 1.0);
        float grit = 0.78 + 0.34 * hash21(floor(vWorldPos.xz * 4.5));
        float crack = smoothstep(0.92, 0.99, sin(vWorldPos.x * 2.7 + sin(vWorldPos.z * 3.3) * 1.8) * cos(vWorldPos.z * 2.3));
        float dampPatch = smoothstep(0.35, 0.82, sin(vWorldPos.x * 0.42 + cos(vWorldPos.z * 0.37)) * cos(vWorldPos.z * 0.48));
        base *= grit * mix(0.84, 1.02, fineTile) * (1.0 - crack * (uMapTheme == 0 ? 0.42 : 0.14)) * mix(1.0, uMapTheme == 0 ? 0.68 : 0.90, dampPatch);
        base = mix(base, vec3(0.045, 0.046, 0.048), blockLine * (uMapTheme == 0 ? 0.42 : 0.16) * exp(-length(vWorldPos.xz) * 0.025));
        specAmt = mix(0.10, 0.42, dampPatch);
      }
    } else if (tag < 0.35) {
      // Bomb Crater Smoldering Charcoal Embers!
      float pulse = 0.72 + 0.28 * sin(uTime * 5.2 + vWorldPos.x * 4.0 + vWorldPos.z * 4.0);
      emi += vec3(1.45, 0.32, 0.04) * pulse;
    } else if (tag >= 0.35 && tag < 0.40) {
      // Rich Botanical Tree Canopy Foliage (crisp multi-scale leaf clusters + deep core shade + sunlit rim translucency!)
      #ifdef MOBILE_GPU
      float leafN = vnoise2(vWorldPos.xz * 6.0 + vWorldPos.y * 4.5);
      float leafMicro = 0.5;
      #else
      float l1 = vnoise2(vWorldPos.xz * 4.2 + vWorldPos.y * 3.1);
      float l2 = vnoise2(vWorldPos.xz * 13.5 - vWorldPos.y * 9.5);
      float leafMicro = vnoise2(vWorldPos.xz * 29.0 + vWorldPos.y * 21.0);
      float leafN = l1 * 0.46 + l2 * 0.36 + leafMicro * 0.18;
      #endif
      // Deepen pastel mint into authentic rich mountain forest emerald/olive with crisp leaf pockets!
      float leafCluster = smoothstep(0.24, 0.78, leafN);
      base = base * mix(vec3(0.46, 0.56, 0.44), vec3(1.12, 1.08, 0.88), leafCluster);
      base *= (0.86 + 0.28 * leafMicro);
      vec3 Vleaf = normalize(uCamPos - vWorldPos);
      vec3 Lleaf = normalize(uSunDir);
      float sss = pow(clamp(dot(-Vleaf, Lleaf) * 0.5 + 0.5, 0.0, 1.0), 3.2) * leafCluster;
      emi += base * vec3(0.36, 0.52, 0.14) * sss * 0.40;
      specAmt = 0.04;
    } else if (tag >= 0.40 && tag < 0.65) {
      // Soot-Weathered Concrete Seawall Cliff, Architectural Stone Trim, Piers & Industrial Oil Tanks
      base = base * (uMapTheme == 2 ? 0.94 : 0.82);
      if (uMapTheme == 2 && abs(N.y) < 0.78 && base.r < 0.75 && abs(base.r - base.b) < 0.14) {
        // Authentic Osaka Castle Granite Ishigaki Ashlar Stonework (花崗岩巨石亂石砌縫!)
        vec2 stUV = vec2(dot(vWorldPos.xz, vec2(N.z, -N.x)) * 2.4, vWorldPos.y * 3.1);
        float row = floor(stUV.y);
        stUV.x += mod(row, 2.0) * 0.48 + hash21(vec2(row, 3.7)) * 0.25;
        vec2 sf = fract(stUV), sc = floor(stUV);
        float mortar = step(0.06, sf.x) * step(sf.x, 0.94) * step(0.08, sf.y) * step(sf.y, 0.92);
        float stoneTone = 0.72 + 0.42 * hash21(sc);
        float moss = smoothstep(0.62, 0.92, vnoise2(vWorldPos.xz * 1.1 + vWorldPos.y * 1.4)) * 0.28;
        base = mix(base * 0.45, base * stoneTone, mortar);
        base = mix(base, vec3(0.22, 0.30, 0.16), moss);
        specAmt = 0.10;
      } else {
        float seamH = smoothstep(0.0, 0.08, abs(fract(vWorldPos.y * 3.2) - 0.5));
        float concreteNoise = 0.84 + 0.28 * hash21(floor(vWorldPos.xz * 7.0 + vWorldPos.y * 7.0));
        base *= concreteNoise * mix(0.80, 1.0, seamH);
        float tideWet = exp(-pow((vWorldPos.y - (-0.52)) * 3.8, 2.0));
        base = mix(base, base * vec3(0.38, 0.44, 0.40), tideWet * 0.72);
        specAmt = mix(0.14, 0.45, tideWet);
      }
    } else if (tag >= 0.65 && tag < 0.80) {
      // Wako Clock Faces, Streetlamps, Warning Beacons & Nighttime Metropolis Neon Signage / Rim Strips!
      if (uMapTheme == 3) {
        float pulse = 0.88 + 0.12 * sin(uTime * 3.2 + vWorldPos.x * 0.4 + vWorldPos.z * 0.4);
        emi += base * 2.15 * pulse;
        base *= 0.25;
      } else {
        emi += base * 0.95;
      }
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

      if (uMapTheme != 3 && abs(N.y) < 0.5) {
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
            if (uMapTheme == 0 && rnd > 0.92) {
              float flk = 0.68 + 0.32 * sin(uTime * 8.0 + rnd * 40.0);
              emi += vec3(0.95, 0.28, 0.04) * flk * 0.65;
            }
          }
        }
        float soot = (uMapTheme == 0 ? 1.0 : 0.0) * smoothstep(0.95, 2.65, vWorldPos.y) * (0.65 + 0.35 * sin(wallCoord.x * 3.1));
        base *= mix(1.0, 0.40, soot);
      } else if (uMapTheme == 3 && abs(N.y) < 0.5) {
        // Nighttime Neon Metropolis Glass Skyscrapers (dark obsidian facade + glowing neon/amber office windows!)
        vec2 gUV = vec2(wallCoord.x * 3.4, vWorldPos.y * 2.6);
        vec2 gc = floor(gUV), gf = fract(gUV);
        float frame = step(0.11, gf.x) * step(gf.x, 0.89) * step(0.15, gf.y) * step(gf.y, 0.85);
        float rnd = hash21(gc);
        vec3 darkGlass = mix(vec3(0.025, 0.032, 0.055), base * 0.14, 0.45) * (0.85 + 0.30 * gf.y);
        base = mix(vec3(0.015, 0.018, 0.026), darkGlass, frame);
        specAmt = mix(0.12, 0.85, frame);
        if (frame > 0.5 && rnd > 0.72) {
          vec3 winGlow = rnd > 0.92
            ? vec3(0.16, 0.88, 1.0)
            : (rnd > 0.84 ? vec3(1.0, 0.26, 0.74) : vec3(1.0, 0.80, 0.46));
          emi += winGlow * (rnd > 0.84 ? 0.68 : 0.46);
        }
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

    // Desaturated 1949 War-Film Grade ONLY for Ginza; Natural Vivid Palette for Forest, Himeji & Metropolis!
    if (uMapTheme == 0) {
      float baseLuma = dot(base, vec3(0.299, 0.587, 0.114));
      base = mix(base, vec3(baseLuma * 0.96, baseLuma * 0.99, baseLuma * 1.03), 0.52);
    }

    vec3 L = normalize(uSunDir);
    vec3 V = normalize(uCamPos - vWorldPos);
    vec3 H = normalize(L + V);
    float ndl = max(dot(N, L), 0.0);
    float spec = pow(max(dot(N, H), 0.0), 28.0) * specAmt;
    vec3 hemi = uMapTheme == 0
      ? mix(vec3(0.052, 0.055, 0.060), vec3(0.22, 0.235, 0.255), N.y * 0.5 + 0.5)
      : (uMapTheme == 1
        ? mix(vec3(0.20, 0.24, 0.14), vec3(0.46, 0.58, 0.72), N.y * 0.5 + 0.5)
        : (uMapTheme == 3
          ? mix(vec3(0.022, 0.020, 0.042), vec3(0.068, 0.062, 0.115), N.y * 0.5 + 0.5)
          : mix(vec3(0.16, 0.20, 0.16), vec3(0.42, 0.52, 0.64), N.y * 0.5 + 0.5)));
    vec3 sunTint = uMapTheme == 1
      ? vec3(1.14, 1.09, 0.96)
      : (uMapTheme == 3 ? vec3(0.18, 0.22, 0.36) : (uMapTheme == 0 ? vec3(0.76, 0.79, 0.82) : vec3(1.04, 1.02, 0.96)));
    vec3 iblSpecAdd = vec3(0.0);
    if (uHdriReady > 0.5 && (uMapTheme == 1 || uMapTheme == 2)) {
      // Real HDRI Diffuse + Specular IBL + Drifting Soft Cloud Shadows (eliminates flat overexposed ground!)
      vec2 nUV = vec2(atan(N.z, N.x) * 0.15915494 + 0.5, acos(clamp(N.y, -1.0, 1.0)) * 0.31830989);
      vec3 R = reflect(-V, N);
      vec2 rUV = vec2(atan(R.z, R.x) * 0.15915494 + 0.5, acos(clamp(R.y, -1.0, 1.0)) * 0.31830989);
      vec3 iblDiff = textureLod(uHdriTex, nUV, 6.0).rgb * uHdriExp;
      vec3 iblSpec = textureLod(uHdriTex, rUV, mix(4.5, 1.6, clamp(specAmt, 0.0, 1.0))).rgb * uHdriExp;
      float cWave = vnoise2(vWorldPos.xz * 0.036 + vec2(uTime * 0.025, -uTime * 0.015));
      float cloudSh = mix(0.62, 1.05, smoothstep(0.28, 0.76, cWave));
      hemi = iblDiff * 0.46;
      sunTint = (uMapTheme == 1 ? vec3(0.86, 0.82, 0.74) : vec3(0.92, 0.78, 0.62)) * cloudSh;
      iblSpecAdd = iblSpec * specAmt * 0.48;
      if (tag < 0.15) base *= 0.84;
    }
    vec3 col = base * (hemi + sunTint * ndl) + (uMapTheme == 3 ? vec3(0.26, 0.42, 0.62) : vec3(0.38, 0.41, 0.45)) * spec + iblSpecAdd + emi;
    // Subtle cyan/magenta wet-asphalt street neon bounce glow on Nighttime Metropolis avenues!
    if (uMapTheme == 3 && tag < 0.15) {
      float neonPoolA = smoothstep(0.25, 0.85, sin(vWorldPos.x * 0.28 + cos(vWorldPos.z * 0.24)));
      float neonPoolB = smoothstep(0.25, 0.85, cos(vWorldPos.z * 0.26 - sin(vWorldPos.x * 0.22)));
      col += (vec3(0.04, 0.22, 0.28) * neonPoolA + vec3(0.24, 0.04, 0.18) * neonPoolB) * 0.32;
    }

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

    // Theme-Aware Atmospheric Fog:
    //  - uMapTheme == 0 (Ginza): Thick 1949 war-smoke mist
    //  - uMapTheme == 1 (Sunny Mountain Forest): ZERO FOG (crystal-clear bright sunshine!)
    //  - uMapTheme == 2 (Himeji Castle): Ultra-light crisp daylight sky depth beyond 42m
    //  - uMapTheme == 3 (Metropolis): Warm golden-hour sunset haze beyond 32m
    float camDist = length(uCamPos - vWorldPos);
    if (uMapTheme == 0) {
      vec2 mistUV = vWorldPos.xz * 0.085 + vec2(uTime * 0.055, -uTime * 0.038);
      float mistBillow = 0.55 + 0.45 * sin(mistUV.x * 3.1 + cos(mistUV.y * 2.7)) * cos(mistUV.y * 2.3 - sin(mistUV.x * 2.1));
      float sootPlume = smoothstep(0.28, 0.90, sin(vWorldPos.x * 0.18 - uTime * 0.15) * cos(vWorldPos.z * 0.16 + uTime * 0.11));
      float distFog = 1.0 - exp(-max(0.0, camDist - 7.0) * 0.034);
      float groundHaze = exp(-max(0.0, vWorldPos.y) * 0.42) * smoothstep(5.0, 22.0, camDist) * (0.28 + 0.26 * mistBillow);
      float fogAmt = clamp(distFog * (0.80 + 0.22 * mistBillow) + groundHaze, 0.0, 0.90);
      vec3 fogCol = mix(vec3(0.18, 0.195, 0.205), vec3(0.055, 0.060, 0.066), sootPlume * 0.58);
      fogCol = mix(fogCol, vec3(0.28, 0.30, 0.31), smoothstep(22.0, 48.0, camDist) * 0.45);
      col = mix(col, fogCol, fogAmt);
    } else if (uMapTheme == 1 || uMapTheme == 2) {
      if (uHdriReady > 0.5) {
        // Exact HDRI horizon fusion: outer terrain melts pixel-perfectly into the real photographed forest & hillside horizon!
        vec3 viewD = normalize(vWorldPos - uCamPos);
        vec3 horDir = normalize(vec3(viewD.x, clamp(viewD.y - 0.028, -0.45, 0.999), viewD.z));
        vec2 hUV = vec2(atan(horDir.z, horDir.x) * 0.15915494 + 0.5, acos(clamp(horDir.y, -1.0, 1.0)) * 0.31830989);
        vec3 horCol = textureLod(uHdriTex, hUV, 0.0).rgb * uHdriExp;
        float edgeDist = max(abs(vWorldPos.x), abs(vWorldPos.z));
        float edgeMelt = (tag < 0.15) ? smoothstep(34.0, 53.2, edgeDist) : 0.0;
        float distMelt = smoothstep(44.0, 98.0, camDist) * 0.32;
        col = mix(col, horCol, clamp(max(edgeMelt, distMelt), 0.0, 1.0));
      } else {
        float clearHaze = smoothstep(42.0, 105.0, camDist) * 0.22;
        col = mix(col, vec3(0.62, 0.76, 0.88), clearHaze);
      }
    } else if (uMapTheme == 3) {
      float nightHaze = smoothstep(32.0, 96.0, camDist) * 0.52;
      col = mix(col, vec3(0.032, 0.022, 0.058), nightHaze);
    }
    col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
    outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }`;

  // 5b. GPU-Instanced Wind-Animated Meadow Grass Field Shader (inspired by ThreeHub grassShader: 1 single draw call, curved tapered blades, rolling wind waves & kaiju footstep trample deflection!)
  const GRASS_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 aBladePos;    // local blade (x, y, curveZ)
  layout(location = 1) in float aHeightU;    // 0 at root .. 1 at tip
  layout(location = 2) in vec4 aInstPosYaw;  // world (x, groundY, z, yaw)
  layout(location = 3) in vec4 aInstScale;   // (width, height, archBend, colorTint)
  uniform mat4 uViewProj;
  uniform float uTime;
  uniform vec4 uKaiju0; // (x, y, z, radius)
  uniform vec4 uKaiju1; // (x, y, z, radius)
  out float vH;
  out float vTint;
  out float vWindShade;
  out vec3 vWPos;
  void main() {
    float hU = aHeightU;
    float yaw = aInstPosYaw.w;
    float cy = cos(yaw), sy = sin(yaw);
    float bw = aInstScale.x;
    float bh = aInstScale.y;
    float arch = aInstScale.z;

    // Local curved blade profile (anchored at root y=0, arches gently forward toward tip)
    float lx = aBladePos.x * bw;
    float ly = aBladePos.y * bh;
    float lz = aBladePos.z * arch * bh;

    vec3 wRoot = aInstPosYaw.xyz;
    vec3 wPos = wRoot + vec3(lx * cy + lz * sy, ly, -lx * sy + lz * cy);

    // Coherent rolling mountain wind wave + crisp high-frequency flutter (quadratic bend = anchored roots!)
    float waveA = sin(wRoot.x * 0.20 + wRoot.z * 0.16 + uTime * 2.25);
    float waveB = cos(wRoot.x * 0.48 - wRoot.z * 0.36 + uTime * 3.80) * 0.32;
    float wind = waveA * 0.72 + waveB;
    float bendAmt = hU * hU * bh * 0.48;
    wPos.x += wind * bendAmt;
    wPos.z += (wind * 0.55 + 0.15) * bendAmt;
    wPos.y -= abs(wind) * bendAmt * 0.22;

    // Real-time Kaiju Footstep & Body Trample Deflection!
    for (int k = 0; k < 2; k++) {
      vec4 kj = (k == 0) ? uKaiju0 : uKaiju1;
      if (kj.w > 0.1) {
        vec2 d = wRoot.xz - kj.xz;
        float dist = length(d);
        float vertProx = 1.0 - smoothstep(0.6, 2.8, kj.y - wRoot.y);
        float push = (1.0 - smoothstep(0.35, kj.w, dist)) * vertProx;
        if (push > 0.001) {
          vec2 dir = dist > 0.01 ? (d / dist) : vec2(1.0, 0.0);
          wPos.x += dir.x * push * hU * bh * 0.85;
          wPos.z += dir.y * push * hU * bh * 0.85;
          wPos.y -= push * hU * bh * 0.58;
        }
      }
    }

    vH = hU;
    vTint = aInstScale.w;
    vWindShade = waveA * 0.5 + 0.5;
    vWPos = wPos;
    gl_Position = uViewProj * vec4(wPos, 1.0);
  }`;

  const GRASS_FS = `#version 300 es
  precision highp float;
  in float vH;
  in float vTint;
  in float vWindShade;
  in vec3 vWPos;
  uniform vec3 uCamPos;
  uniform vec3 uSunDir;
  uniform float uTime;
  uniform sampler2D uHdriTex;
  uniform float uHdriReady;
  uniform float uHdriExp;
  uniform sampler2D uHorizonTex;
  uniform float uClipY;
  out vec4 outColor;
  void main() {
    // Natural warm olive-forest grass gradient matching the photographed HDRI park & hillside foliage!
    vec3 rootCol = mix(vec3(0.05, 0.11, 0.03), vec3(0.08, 0.13, 0.04), vTint);
    vec3 midCol  = mix(vec3(0.12, 0.24, 0.06), vec3(0.18, 0.28, 0.08), vTint);
    vec3 tipCol  = mix(vec3(0.26, 0.38, 0.11), vec3(0.36, 0.41, 0.14), vTint);
    vec3 col = vH < 0.5 ? mix(rootCol, midCol, vH * 2.0) : mix(midCol, tipCol, (vH - 0.5) * 2.0);
    // Rolling wind-wave sunlit shimmer + HDRI sky tint & cloud shadow!
    col *= (0.86 + 0.24 * vWindShade * vH);
    if (uHdriReady > 0.5) {
      vec3 skyTint = textureLod(uHdriTex, vec2(0.5, 0.22), 6.0).rgb * uHdriExp;
      float cSh = mix(0.68, 1.06, 0.5 + 0.5 * sin(vWPos.x * 0.09 + uTime * 0.08) * cos(vWPos.z * 0.08 - uTime * 0.05));
      col *= (vec3(0.55) + skyTint * 0.55) * cSh;
    }
    #ifdef MOBILE_GPU
    col += vec3(0.14, 0.20, 0.05) * (vH * vWindShade);
    #else
    vec3 V = normalize(uCamPos - vWPos);
    vec3 L = normalize(uSunDir);
    float sss = pow(clamp(dot(-V, L) * 0.5 + 0.5, 0.0, 1.0), 3.0) * vH;
    col += vec3(0.24, 0.34, 0.08) * sss;
    #endif
    col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
    outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }`;

  // 5c. Alpha-Cutout Realistic Pine Needle & Sakura Branch-Card Foliage Shader (with subtle breeze sway & sunlit translucency!)
  const FOLIAGE_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 aPosition;
  layout(location = 1) in vec3 aNormal;
  layout(location = 2) in vec2 aUV;
  layout(location = 3) in vec4 aColor; // rgb = branch tint, a = 0.0 pine / 1.0 sakura
  uniform mat4 uViewProj;
  uniform float uTime;
  out vec3 vWPos;
  out vec3 vNrm;
  out vec2 vUV;
  out vec4 vCol;
  void main() {
    vec3 wPos = aPosition;
    // Gentle breeze sway on outer branch tips (vUV.y = 0 at trunk root, 1 at outer needle tip)
    float flutter = aUV.y * aUV.y * 0.045;
    wPos.x += sin(wPos.x * 0.65 + wPos.z * 0.45 + uTime * 2.1) * flutter;
    wPos.z += cos(wPos.z * 0.55 - wPos.x * 0.40 + uTime * 1.8) * flutter * 0.7;
    vWPos = wPos;
    vNrm = aNormal;
    vUV = aUV;
    vCol = aColor;
    gl_Position = uViewProj * vec4(wPos, 1.0);
  }`;

  const FOLIAGE_FS = `#version 300 es
  precision highp float;
  in vec3 vWPos;
  in vec3 vNrm;
  in vec2 vUV;
  in vec4 vCol;
  uniform sampler2D uTex;
  uniform vec3 uCamPos;
  uniform vec3 uSunDir;
  uniform sampler2D uHdriTex;
  uniform float uHdriReady;
  uniform float uHdriExp;
  uniform sampler2D uHorizonTex;
  uniform float uClipY;
  out vec4 outColor;
  void main() {
    if (vWPos.y < uClipY) discard;
    vec2 atlasUV = vec2(vUV.x * 0.5 + (vCol.a > 0.5 ? 0.5 : 0.0), vUV.y);
    vec4 tex = texture(uTex, atlasUV);
    if (tex.a < 0.34) discard;
    vec3 N = normalize(vNrm);
    vec3 L = normalize(uSunDir);
    // Double-sided soft botanical lighting tuned to match the real photographed HDRI olive-forest treeline!
    float ndl = max(dot(N, L) * 0.65 + 0.35, 0.0);
    vec3 base = tex.rgb * vCol.rgb * (uHdriReady > 0.5 ? 0.76 : 1.05);
    vec3 hemi = mix(vec3(0.11, 0.16, 0.08), vec3(0.40, 0.48, 0.50), N.y * 0.5 + 0.5);
    vec3 sunF = vec3(1.06, 1.00, 0.86);
    if (uHdriReady > 0.5) {
      vec2 nUV = vec2(atan(N.z, N.x) * 0.15915494 + 0.5, acos(clamp(N.y, -1.0, 1.0)) * 0.31830989);
      hemi = textureLod(uHdriTex, nUV, 6.0).rgb * uHdriExp * 0.44;
      sunF = vec3(0.86, 0.80, 0.68);
    }
    #ifdef MOBILE_GPU
    vec3 col = base * (hemi + sunF * ndl + vec3(0.10, 0.14, 0.04) * vUV.y);
    #else
    vec3 V = normalize(uCamPos - vWPos);
    float sss = pow(clamp(dot(-V, L) * 0.5 + 0.5, 0.0, 1.0), 2.8) * (0.4 + 0.6 * vUV.y);
    vec3 col = base * (hemi + sunF * ndl) + base * vec3(0.24, 0.32, 0.08) * sss * 0.44;
    #endif
    col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
    outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }`;

  // 5d. Hardware-Instanced GLB Architecture Shader (supports BOTH vertex-colored & textured multi-material GLBs via Three.js GLTFLoader!)
  const GLB_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 aPosition;
  layout(location = 1) in vec3 aNormal;
  layout(location = 2) in vec3 aColor;
  layout(location = 3) in vec4 aInstPosYaw;   // (x, y, z, yaw)
  layout(location = 4) in vec4 aInstScaleSt;  // (scale, collapseScale, heat, reserved)
  layout(location = 5) in vec2 aUV;
  uniform mat4 uViewProj;
  out vec3 vWPos;
  out vec3 vWNrm;
  out vec3 vCol;
  out vec2 vUV;
  out float vHeat;
  void main() {
    float s = aInstScaleSt.x;
    float cs = aInstScaleSt.y;
    vec3 lp = vec3(aPosition.x * s, aPosition.y * s * cs, aPosition.z * s);
    float cy = cos(aInstPosYaw.w), sy = sin(aInstPosYaw.w);
    vec3 wp = aInstPosYaw.xyz + vec3(lp.x * cy + lp.z * sy, lp.y, -lp.x * sy + lp.z * cy);
    vec3 wn = normalize(vec3(aNormal.x * cy + aNormal.z * sy, aNormal.y / max(0.25, cs), -aNormal.x * sy + aNormal.z * cy));
    vWPos = wp;
    vWNrm = wn;
    vCol = aColor;
    vUV = aUV;
    vHeat = aInstScaleSt.z;
    gl_Position = uViewProj * vec4(wp, 1.0);
  }`;

  const GLB_FS = `#version 300 es
  precision highp float;
  in vec3 vWPos;
  in vec3 vWNrm;
  in vec3 vCol;
  in vec2 vUV;
  in float vHeat;
  uniform vec3 uCamPos;
  uniform vec3 uSunDir;
  uniform float uTime;
  uniform int uMapTheme;
  uniform sampler2D uGlbTex;
  uniform float uHasTex;
  uniform sampler2D uHdriTex;
  uniform float uHdriReady;
  uniform float uHdriExp;
  uniform float uClipY;
  uniform float uGzBeamPwr;
  uniform vec3 uGzMuzzle;
  uniform vec3 uGzHit;
  uniform float uKgBeamPwr;
  uniform vec3 uKgHit0;
  uniform vec3 uKgHit1;
  uniform vec3 uKgHit2;
  out vec4 outColor;
  vec3 closestSegG(vec3 p, vec3 a, vec3 b) {
    vec3 ab = b - a;
    float t = clamp(dot(p - a, ab) / max(1e-4, dot(ab, ab)), 0.0, 1.0);
    return a + ab * t;
  }
  void main() {
    if (vWPos.y < uClipY) discard;
    vec3 N = normalize(gl_FrontFacing ? vWNrm : -vWNrm);
    vec3 V = normalize(uCamPos - vWPos);
    vec3 L = normalize(uSunDir);
    vec3 H = normalize(L + V);
    vec3 base = vCol;
    if (uHasTex > 0.5) {
      vec4 tCol = texture(uGlbTex, vUV);
      base *= pow(tCol.rgb, vec3(2.2));
    }
    float luma = dot(base, vec3(0.299, 0.587, 0.114));
    float maxC = max(base.r, max(base.g, base.b));
    float minC = min(base.r, min(base.g, base.b));
    float sat = (maxC - minC) / max(0.001, maxC);
    float ndl = max(dot(N, L), 0.0);
    vec3 emi = vec3(0.0);
    vec3 col;

    if (uMapTheme == 3) {
      // Nighttime Neon Metropolis: dark moody urban facades + glowing lit windows & vivid neon signs!
      float isLitWin = smoothstep(0.42, 0.74, luma);
      float isNeon = smoothstep(0.38, 0.70, sat) * smoothstep(0.16, 0.42, maxC);
      float glowMask = clamp(max(isLitWin, isNeon), 0.0, 1.0);
      vec3 nightAmb = mix(vec3(0.05, 0.055, 0.105), vec3(0.13, 0.14, 0.24), N.y * 0.5 + 0.5);
      vec3 moonSpec = vec3(0.28, 0.42, 0.68) * pow(max(dot(N, H), 0.0), 32.0) * 0.48;
      col = base * (nightAmb + vec3(0.22, 0.26, 0.40) * ndl) + moonSpec;
      emi += base * glowMask * (1.35 + 0.85 * isNeon);
    } else {
      // Daylight Osaka Castle (uMapTheme == 2): Natural warm sunlit HDRI IBL matching surrounding earth & stone!
      vec3 hemi = mix(vec3(0.16, 0.18, 0.16), vec3(0.40, 0.46, 0.54), N.y * 0.5 + 0.5);
      vec3 sunCol = vec3(0.90, 0.84, 0.74);
      vec3 iblSpec = vec3(0.0);
      if (uHdriReady > 0.5) {
        vec2 nUV = vec2(atan(N.z, N.x) * 0.15915494 + 0.5, acos(clamp(N.y, -1.0, 1.0)) * 0.31830989);
        vec3 R = reflect(-V, N);
        vec2 rUV = vec2(atan(R.z, R.x) * 0.15915494 + 0.5, acos(clamp(R.y, -1.0, 1.0)) * 0.31830989);
        hemi = textureLod(uHdriTex, nUV, 6.0).rgb * uHdriExp * 0.46;
        iblSpec = textureLod(uHdriTex, rUV, 2.8).rgb * uHdriExp * 0.16;
      }
      float spec = pow(max(dot(N, H), 0.0), 28.0) * 0.16;
      col = base * (hemi + sunCol * ndl) + sunCol * spec + iblSpec;
    }

    if (vHeat > 0.01) {
      col *= mix(1.0, 0.65, clamp(vHeat, 0.0, 1.0));
      emi += vec3(0.85, 0.16, 0.03) * vHeat;
    }
    if (uGzBeamPwr > 0.01) {
      vec3 cp = closestSegG(vWPos, uGzMuzzle, uGzHit);
      float d = length(cp - vWPos);
      col += (base * 1.4 + 0.05) * vec3(0.18, 0.78, 1.65) * ((uGzBeamPwr * 3.0) / (0.6 + d * d * 0.32));
    }
    if (uKgBeamPwr > 0.01) {
      vec3 kh[3] = vec3[3](uKgHit0, uKgHit1, uKgHit2);
      for (int i = 0; i < 3; i++) {
        float d = length(kh[i] - vWPos);
        col += (base * 1.4 + 0.05) * vec3(1.45, 1.05, 0.22) * ((uKgBeamPwr * 2.0) / (0.7 + d * d * 0.35));
      }
    }
    col += emi;

    float camDist = length(uCamPos - vWPos);
    if (uMapTheme == 3) {
      col = mix(col, vec3(0.032, 0.022, 0.058), smoothstep(34.0, 98.0, camDist) * 0.48);
    } else if (uMapTheme == 2) {
      col = mix(col, vec3(0.72, 0.78, 0.86), smoothstep(46.0, 110.0, camDist) * 0.20);
    }
    col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
    outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }`;

  // 5. Realistic Procedural Ocean Shader (12-Wave Gerstner + FBM + tanh Crest Compression,
  //    5-Layer Domain-Warped Micro-Normals, Schlick Fresnel, SSS, Triple-Lobe Specular & Anisotropic Honeycomb Foam!)
  const WATER_VS = `#version 300 es
  precision highp float;
  precision highp int;
  layout(location = 0) in vec3 aPosition;
  layout(location = 1) in vec2 aWaterMeta;
  uniform mat4 uViewProj;
  uniform mat4 uReflViewProj;
  uniform float uTime;
  uniform int uMapTheme;
  uniform vec4 uRipples[4];
  out vec3 vWorldPos;
  out vec3 vGeomNormal;
  out float vWaveHeight;
  out vec2 vWaterMeta;
  out vec4 vReflClip;

  const float PI = 3.14159265;
  const float GRAVITY = 9.8;

  vec3 gerstnerWave(vec4 wave, vec3 p, float ampScale, inout vec3 tangent, inout vec3 binormal) {
    float steepness = wave.z * ampScale;
    float wavelength = wave.w;
    float k = 2.0 * PI / wavelength;
    float c = sqrt(GRAVITY / k) * 0.42;
    vec2 d = normalize(wave.xy);
    float f = k * (dot(d, p.xz) - c * uTime);
    float a = steepness / k;
    float sf = sin(f), cf = cos(f);
    tangent  += vec3(-d.x * d.x * (steepness * sf), d.x * (steepness * cf), -d.x * d.y * (steepness * sf));
    binormal += vec3(-d.x * d.y * (steepness * sf), d.y * (steepness * cf), -d.y * d.y * (steepness * sf));
    return vec3(d.x * (a * cf), a * sf, d.y * (a * cf));
  }

  void main() {
    vec3 p = aPosition;
    vec3 tangent = vec3(1.0, 0.0, 0.0);
    vec3 binormal = vec3(0.0, 0.0, 1.0);
    vec3 disp = vec3(0.0);

    // Tokyo Bay: rolling ocean swells; Osaka Moat: serene mirror-like canal ripples; Pond: calm glass
    float waveAmp = (aWaterMeta.y > 0.5) ? 0.03 : (uMapTheme == 2 ? 0.14 : 0.62);
    if (waveAmp > 0.04) {
      disp += gerstnerWave(vec4( 0.85,  0.35, 0.075, 11.5), p, waveAmp, tangent, binormal);
      disp += gerstnerWave(vec4( 0.65, -0.55, 0.062,  8.6), p, waveAmp, tangent, binormal);
      disp += gerstnerWave(vec4(-0.32,  0.90, 0.052,  6.4), p, waveAmp, tangent, binormal);
      disp += gerstnerWave(vec4(-0.76, -0.42, 0.042,  4.2), p, waveAmp, tangent, binormal);
    }

    // Dynamic Impact & Splash Concentric Swell Ripples (up to 4 simultaneous rings!)
    if (aWaterMeta.y < 0.5) {
      for (int r = 0; r < 4; r++) {
        vec4 rp = uRipples[r];
        if (rp.w > 0.01) {
          vec2 dv = p.xz - rp.xy;
          float dist = length(dv);
          float front = rp.z * 5.2;
          float env = exp(-abs(dist - front) * 0.85) * exp(-rp.z * 1.10) * rp.w;
          float phase = (dist - front) * 3.8;
          float amp = 0.22 * env;
          disp.y += sin(phase) * amp;
          vec2 dir2 = dv / (dist + 0.001);
          float slope = cos(phase) * 3.8 * amp;
          tangent.y += dir2.x * slope;
          binormal.y += dir2.y * slope;
        }
      }
    }

    float softFactor = (uMapTheme == 2) ? 0.14 : 0.26;
    disp.y = tanh(disp.y / softFactor) * softFactor;

    p += disp;
    vWorldPos = p;
    vGeomNormal = normalize(cross(binormal, tangent));
    vWaveHeight = disp.y;
    vWaterMeta = aWaterMeta;
    // Project flat water plane point into mirrored planar reflection camera (exact alignment!)
    vReflClip = uReflViewProj * vec4(aPosition.x, aPosition.y, aPosition.z, 1.0);
    gl_Position = uViewProj * vec4(p, 1.0);
  }`;

  const WATER_FS = `#version 300 es
  precision highp float;
  precision highp int;
  in vec3 vWorldPos;
  in vec3 vGeomNormal;
  in float vWaveHeight;
  in vec2 vWaterMeta;
  in vec4 vReflClip;
  uniform vec3 uCamPos;
  uniform vec3 uSunDir;
  uniform float uTime;
  uniform int uMapTheme;
  uniform sampler2D uWaterNormalTex;
  uniform sampler2D uReflTex;
  uniform float uHasPlanarRefl;
  uniform sampler2D uHdriTex;
  uniform float uHdriReady;
  uniform float uHdriExp;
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

  vec2 eqUV(vec3 d) {
    return vec2(atan(d.z, d.x) * 0.15915494 + 0.5, acos(clamp(d.y, -1.0, 1.0)) * 0.31830989);
  }

  // Native WebGL2 Port of Three.js Water.js 4-Tap Scrolling Normal Map (only 4 texture fetches — ultra-fast on PC & Mobile!)
  vec4 getWaterNoise(vec2 uv) {
    float t = uTime * 0.72;
    vec2 uv0 = (uv / 10.3) + vec2(t / 17.0, t / 29.0);
    vec2 uv1 = (uv / 10.7) - vec2(t / -19.0, t / 31.0);
    vec2 uv2 = (uv / vec2(29.0, 32.0)) + vec2(t / 41.0, t / 37.0);
    vec2 uv3 = (uv / vec2(17.0, 15.5)) - vec2(t / 47.0, t / -53.0);
    vec4 n = texture(uWaterNormalTex, uv0)
           + texture(uWaterNormalTex, uv1)
           + texture(uWaterNormalTex, uv2)
           + texture(uWaterNormalTex, uv3);
    return n * 0.5 - 1.0;
  }

  void main() {
    float shoreDist = vWaterMeta.x;
    bool isPond = (vWaterMeta.y > 0.5);
    bool isOsaka = (uMapTheme == 2);
    if (shoreDist < -0.32) discard;

    float camDist = length(uCamPos - vWorldPos);
    float detailFade = 1.0 - smoothstep(18.0, 65.0, camDist);

    // 1. Three.js Water.js 4-Tap Normal Map Perturbation (fine crisp sparkling ripples on Tokyo Bay, 360° Osaka Moat & Garden Pond!)
    float uvScale = isPond ? 6.4 : (isOsaka ? 5.2 : 4.4);
    vec4 noise = getWaterNoise(vWorldPos.xz * uvScale);
    float nStrength = isPond ? 0.34 : (isOsaka ? 0.48 : 0.68);
    vec3 surfaceNormal = normalize(vec3(noise.x * nStrength, 1.0, noise.z * nStrength));
    vec3 geomN = normalize(vGeomNormal);
    vec3 N = normalize(mix(geomN, surfaceNormal, isOsaka ? 0.88 : 0.72));

    vec3 V = normalize(uCamPos - vWorldPos);
    vec3 L = normalize(uSunDir);
    vec3 R = reflect(-V, N);
    float NdotV = max(dot(N, V), 0.001);

    // 2. Subtle Natural Fresnel (lower reflection so deep emerald canal & dark teal Tokyo Bay stay rich instead of mirror-bright!)
    float rf0 = isOsaka ? 0.065 : 0.055;
    float fresnel = rf0 + (1.0 - rf0) * pow(clamp(1.0 - NdotV, 0.0, 1.0), 4.5);

    // 3. Depth-dependent Water Body Absorption Color
    float depthFactor = isPond ? smoothstep(0.0, 1.2, shoreDist) : smoothstep(0.0, isOsaka ? 3.2 : 14.0, max(0.0, shoreDist));
    vec3 shallowCol = isOsaka ? vec3(0.044, 0.098, 0.076) : vec3(0.022, 0.068, 0.076);
    vec3 deepCol    = isOsaka ? vec3(0.011, 0.036, 0.028) : vec3(0.006, 0.022, 0.038);
    vec3 waterBody  = mix(shallowCol, deepCol, depthFactor);

    // Subtle Wave-Crest Subsurface Jade Glow
    float sssView = pow(clamp(dot(V, -L + N * 0.45), 0.0, 1.0), 3.0);
    float crestMask = smoothstep(-0.02, 0.12, vWaveHeight);
    vec3 sssCol = (isOsaka ? vec3(0.030, 0.100, 0.075) : vec3(0.032, 0.135, 0.130))
                * (0.30 + 0.70 * sssView) * crestMask * (1.0 - fresnel * 0.6);

    // 4. Environment Sky Reflection (Real 360° HDRI on Osaka Castle / Deep Stormy Sky on 1949 Ginza)
    vec3 skyRefl;
    if (isOsaka && uHdriReady > 0.5) {
      vec3 rDir = normalize(vec3(R.x, max(R.y, 0.015), R.z));
      skyRefl = textureLod(uHdriTex, eqUV(rDir), 0.6).rgb * uHdriExp * 0.68;
    } else if (isOsaka) {
      skyRefl = mix(vec3(0.36, 0.46, 0.54), vec3(0.14, 0.28, 0.48), clamp(pow(max(R.y, 0.0), 0.6), 0.0, 1.0));
    } else {
      vec3 skyHorizon = vec3(0.30, 0.34, 0.37);
      vec3 skyZenith  = vec3(0.08, 0.105, 0.135);
      skyRefl = mix(skyHorizon, skyZenith, clamp(pow(max(R.y, 0.0), 0.65), 0.0, 1.0));
      skyRefl *= mix(0.86, 1.14, clamp(noise.y * 0.5 + 0.5, 0.0, 1.0));
    }

    // 5. Tiered Planar Reflection (PC Desktop: subtle natural rippling reflection of Castle, Trees, Bridge & Kaiju; Mobile/Pond: HDRI!)
    vec3 envColor = skyRefl;
    if (uHasPlanarRefl > 0.5 && !isPond && vReflClip.w > 0.01) {
      vec2 baseUv = (vReflClip.xy / vReflClip.w) * 0.5 + 0.5;
      float distScale = isOsaka ? 0.036 : 0.048;
      vec2 edgeFade = smoothstep(vec2(0.0), vec2(0.08), baseUv) * smoothstep(vec2(1.0), vec2(0.92), baseUv);
      float inBounds = edgeFade.x * edgeFade.y;
      vec2 reflUv = clamp(baseUv + N.xz * distScale * (0.25 + 0.75 * inBounds), vec2(0.004), vec2(0.996));
      vec3 planarSrgb = texture(uReflTex, reflUv).rgb;
      // Restrained natural reflection luminance (0.72x) so water keeps rich dark depth!
      vec3 planarLin = pow(max(planarSrgb, vec3(0.0)), vec3(2.2)) * 0.72;
      envColor = mix(skyRefl, planarLin, inBounds);
    }

    float reflMix = clamp(fresnel * (isOsaka ? 0.66 : 0.72), 0.05, 0.62);
    vec3 col = mix(waterBody + sssCol, envColor, reflMix);

    // 6. Crisp Three.js Water.js Dual-Lobe Sun Specular Glint
    vec3 H = normalize(V + L);
    float NdotH = max(dot(N, H), 0.0);
    float specSharp = pow(NdotH, 420.0) * (isOsaka ? 1.55 : 2.15);
    float specMed   = pow(NdotH,  88.0) * (isOsaka ? 0.20 : 0.30);
    vec3 sunGlintCol = isOsaka ? vec3(1.00, 0.96, 0.88) : vec3(0.76, 0.82, 0.86);
    col += sunGlintCol * (specSharp + specMed) * (0.45 + 0.55 * detailFade);

    // 7. Fast Foam Mask (derived from waternormals texture — zero extra FBM loops!)
    float foamWeb = smoothstep(0.14, 0.84, abs(noise.x) + abs(noise.z) + noise.y * 0.35);
    vec3 foamCol = (isOsaka ? vec3(0.84, 0.88, 0.86) : vec3(0.80, 0.86, 0.90)) * (0.76 + 0.24 * max(dot(N, L), 0.0));

    // Gentle shoreline contact line (subtle rim on Osaka stone walls; crisp restrained surf on 1949 Tokyo Bay!)
    if (!isPond) {
      if (isOsaka) {
        float edgeRim = exp(-max(0.0, shoreDist) * 4.2) * (0.14 + 0.18 * foamWeb);
        col = mix(col, foamCol * 0.74, clamp(edgeRim, 0.0, 0.30));
      } else {
        // Keep only natural shoreline contact surf (removed periodic Gerstner crestFoam polka-dot spots!)
        float shoreWaves = sin(max(0.0, shoreDist) * 4.6 - uTime * 3.2 + noise.x * 2.2);
        float shoreFoam = exp(-max(0.0, shoreDist) * 1.15) * smoothstep(-0.08, 0.68, shoreWaves + foamWeb * 0.50) * (0.42 + 0.58 * foamWeb);
        col = mix(col, foamCol, clamp(shoreFoam * 0.56, 0.0, 0.62));
      }
    }

    // 8. Kaiju Wading Foam Collar, Directional Kelvin Bow Wake & 4-Slot Impact Ripple Rings
    if (!isPond) {
      vec2 gRel = vWorldPos.xz - uGzPos.xz;
      float dGz = length(gRel);
      if (uGzPos.y < -0.10 && dGz < 7.2) {
        float gzSpd = length(uGzVel);
        float collar = exp(-max(0.0, dGz - 1.18) * 1.35) * (0.55 + 0.45 * foamWeb);
        float churn = (0.5 + 0.5 * sin(dGz * 7.2 - uTime * 7.4 + noise.x * 2.0)) * exp(-max(0.0, dGz - 0.9) * 0.55) * (0.55 + 0.45 * foamWeb);
        float bowWake = 0.0;
        if (gzSpd > 0.22) {
          vec2 fwd = uGzVel / gzSpd;
          vec2 rgt = vec2(-fwd.y, fwd.x);
          float along = dot(gRel, fwd);
          float side = abs(dot(gRel, rgt));
          float vArm = exp(-pow((side - (0.85 - along * 0.52)), 2.0) * 1.8) * smoothstep(0.6, -0.4, along) * smoothstep(-6.5, -1.0, along);
          float bowFront = exp(-pow(along - 1.15, 2.0) * 1.6) * exp(-side * side * 0.55);
          bowWake = (vArm * 0.85 + bowFront * 0.95) * clamp(gzSpd * 0.45, 0.25, 1.0) * (0.48 + 0.52 * foamWeb);
        }
        col = mix(col, foamCol * 1.06, clamp(collar * 0.88 + churn * 0.45 + bowWake * 0.80, 0.0, 0.92));
      }
      vec2 kRel = vWorldPos.xz - uKgPos.xz;
      float dKg = length(kRel);
      if (uKgPos.y < 1.8 && dKg < 7.6) {
        float subFactor = uKgPos.y < -0.10 ? 1.0 : clamp(1.0 - (uKgPos.y + 0.10) * 0.45, 0.25, 0.85);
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
        col = mix(col, foamCol * 1.05, clamp(collar * 0.84 + ring * 0.44 + bowWake * 0.76, 0.0, 0.90));
      }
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
    }

    // 9. Beam Impact Sea Glow (Atomic Breath cyan & Gravity Beam gold!)
    if (uGzBeamPwr > 0.01) {
      float d = length(uGzHit.xz - vWorldPos.xz);
      col += vec3(0.15, 0.78, 1.65) * (uGzBeamPwr * 2.4 / (1.0 + d * d * 0.24));
    }
    if (uKgBeamPwr > 0.01) {
      float d = length(uKgHit0.xz - vWorldPos.xz);
      col += vec3(1.45, 1.02, 0.22) * (uKgBeamPwr * 2.1 / (1.0 + d * d * 0.24));
    }

    // 10. Clean ACES Filmic Tone Mapping (Ginza keeps distant atmospheric haze so nearshore Tokyo Bay ripples & reflections stay crystal clear!)
    float alpha = mix(isOsaka ? 0.90 : 0.88, 0.98, clamp(depthFactor * 0.68 + fresnel * 0.55, 0.0, 1.0));
    if (!isOsaka) {
      float fogAmt = clamp(1.0 - exp(-max(0.0, camDist - 22.0) * 0.015), 0.0, 0.64);
      col = mix(col, vec3(0.11, 0.13, 0.15), fogAmt);
    }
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
    } else if (mode > 16.5 && mode < 17.5) {
      // Organic struggling tension bulges on the 3D woven silk cocoon shell!
      float h = aUVMode.y;
      float ang = aUVMode.x * 6.28318;
      float throb = sin(uTime * 22.0 + h * 9.0 + ang * 2.0) * 0.045 + cos(uTime * 15.0 - ang * 3.0) * 0.032;
      float env = sin(clamp(h, 0.0, 1.0) * 3.14159);
      pos.xz *= (1.0 + throb * env);
    } else if (mode > 21.5) {
      // Ultra-Fine High-Voltage Electric Shock Filament (razor-crisp micro-jag without bulky wobble!)
      float z = aUVMode.y;
      float env = sin(clamp(z, 0.0, 1.0) * 3.14159);
      float jagX = sin(z * 19.0 + uSeed * 3.7) * 0.022 + cos(z * 43.0 - uTime * 90.0 + uSeed * 7.1) * 0.011;
      float jagY = cos(z * 21.0 - uSeed * 2.9) * 0.022 + sin(z * 39.0 + uTime * 86.0 - uSeed * 5.3) * 0.011;
      pos.x += jagX * env;
      pos.y += jagY * env;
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
      float taper = smoothstep(0.0, 0.035, v) * smoothstep(1.0, 0.90, v);
      float wave = 0.88 + 0.14 * sin(v * 44.0 - uTime * 56.0);
      outColor = vec4(vec3(0.84, 0.98, 1.0) * uPower * taper * wave * 1.65, 1.0);
    } else if (mode < 1.5) {
      // Normal Godzilla Plasma & Crackling Micro-Lightning Sheath!
      float plasma = 0.52 + 0.48 * sin(u * 18.85 + v * 30.0 - uTime * 42.0) * cos(u * 12.56 - v * 22.0 + uTime * 30.0);
      float arc1 = pow(0.5 + 0.5 * sin(u * 25.13 + v * 48.0 - uTime * 68.0 + sin(v * 14.0 + uTime * 19.0) * 1.8), 9.0);
      float arc2 = pow(0.5 + 0.5 * cos(u * 18.85 - v * 54.0 - uTime * 74.0 + cos(v * 18.0 - uTime * 23.0) * 1.6), 10.0);
      float bolts = max(arc1, arc2);
      float taper = smoothstep(0.0, 0.05, v) * smoothstep(1.0, 0.84, v);
      vec3 col = mix(vec3(0.02, 0.44, 1.0), vec3(0.36, 0.88, 1.0), plasma);
      col = mix(col, vec3(0.90, 0.98, 1.0) * 1.75, bolts * 0.92);
      outColor = vec4(col * uPower * taper * (0.42 + 0.58 * plasma + bolts * 0.85), 1.0);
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
    } else if (mode < 17.5) {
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
    } else if (mode < 18.5) {
      // 18: Godzilla Overdrive Focused Magenta-Violet Core (Shin Godzilla Razor-Concentrated Laser!)
      float taper = smoothstep(0.0, 0.02, v) * smoothstep(1.0, 0.94, v);
      float pulse = 0.92 + 0.12 * sin(v * 68.0 - uTime * 84.0);
      vec3 coreCol = mix(vec3(1.0, 0.78, 0.98), vec3(1.0, 0.97, 1.0), 0.72);
      outColor = vec4(coreCol * uPower * taper * pulse * 2.15, 1.0);
    } else if (mode < 19.5) {
      // 19: Godzilla Overdrive Focused Magenta-Purple Sheath (桃紅→亮紫紅極致收束光線!)
      float streak = 0.52 + 0.48 * sin(u * 25.13 + v * 58.0 - uTime * 72.0);
      float helix = pow(0.5 + 0.5 * cos(u * 12.566 - v * 46.0 - uTime * 64.0), 4.0);
      float taper = smoothstep(0.0, 0.03, v) * smoothstep(1.0, 0.88, v);
      vec3 col = mix(vec3(0.56, 0.04, 0.88), vec3(1.0, 0.18, 0.68), streak * 0.65 + helix * 0.35);
      col = mix(col, vec3(1.0, 0.82, 0.98), helix * 0.55);
      outColor = vec4(col * uPower * taper * (0.48 + 0.55 * streak + 0.50 * helix) * 1.45, 1.0);
    } else if (mode < 20.5) {
      // 20: Mothra Leo Cross Heat Laser Core (Blinding Emerald-White Beam!)
      float taper = smoothstep(0.0, 0.03, v) * smoothstep(1.0, 0.92, v);
      float pulse = 0.90 + 0.14 * sin(v * 52.0 - uTime * 68.0);
      outColor = vec4(vec3(0.92, 1.0, 0.88) * uPower * taper * pulse * 1.95, 1.0);
    } else if (mode < 21.5) {
      // 21: Mothra Leo Cross Heat Laser Emerald-Gold Plasma Sheath!
      float wave = 0.55 + 0.45 * sin(u * 18.85 + v * 40.0 - uTime * 54.0);
      float ring = pow(0.5 + 0.5 * sin(v * 34.0 - uTime * 46.0), 5.0);
      float taper = smoothstep(0.0, 0.04, v) * smoothstep(1.0, 0.88, v);
      vec3 col = mix(vec3(0.08, 0.82, 0.36), vec3(0.56, 1.0, 0.68), wave);
      col = mix(col, vec3(1.0, 0.96, 0.62), ring * 0.55);
      outColor = vec4(col * uPower * taper * (0.45 + 0.55 * wave + ring * 0.45) * 1.35, 1.0);
    } else if (mode < 22.5) {
      // 22: Razor-Fine High-Voltage Lightning Core (incandescent pure white-ice filament!)
      float flk = 0.78 + 0.28 * sin(uTime * 115.0 + v * 28.0 + uSeed * 13.0);
      float tip = smoothstep(0.0, 0.06, v) * smoothstep(1.0, 0.92, v);
      outColor = vec4(vec3(0.95, 0.99, 1.0) * uPower * flk * (0.45 + 0.55 * tip) * 2.25, 1.0);
    } else {
      // 23: Razor-Fine High-Voltage Lightning Corona Halo (crisp electric blue-violet plasma!)
      float flk = 0.70 + 0.30 * cos(uTime * 102.0 - v * 22.0 + uSeed * 9.7);
      float tip = smoothstep(0.0, 0.08, v) * smoothstep(1.0, 0.88, v);
      vec3 col = mix(vec3(0.18, 0.58, 1.0), vec3(0.55, 0.88, 1.0), 0.5 + 0.5 * sin(v * 18.0 + uSeed));
      outColor = vec4(col * uPower * flk * tip * 0.88, 1.0);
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

    if ((pMode > 1.5 && pMode < 2.5) || (pMode > 5.5 && pMode < 6.5)) {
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
    } else if (pMode > 6.5) {
      // Mode 7: Fluttering 3D-Tumbling Japanese Sakura Cherry Blossom Petal!
      float rot = aVelMode.x;
      float seed = aVelMode.y;
      float cr = cos(rot), sr = sin(rot);
      // 3D tumble foreshortening as the petal gently flips in spring wind
      float flutter = 0.46 + 0.54 * abs(cos(rot * 0.78 + seed * 6.28318));
      vec2 fq = vec2(aQuad.x * flutter, aQuad.y);
      vec2 rq = vec2(fq.x * cr - fq.y * sr, fq.x * sr + fq.y * cr) * (sz * 2.0);
      worldPos = center + uCamRight * rq.x + uCamUp * rq.y;
      vSeed = seed;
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
    } else if (vMode < 6.5) {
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
    } else {
      // Mode 7: Delicate Soft-Blurred Drifting Sakura Petal Particle (subtle pink bokeh + V-notched petal silhouette up close!)
      float ax = abs(vUV.x);
      float y = vUV.y;
      float notchShift = 0.28 * exp(-ax * 5.5) * smoothstep(-0.08, 0.72, y);
      float yN = y + notchShift;
      float t = (yN + 0.88) / 1.72;
      if (t <= 0.0 || t >= 1.0) discard;
      float halfW = 0.70 * pow(sin(t * 3.14159265), 0.74) * mix(0.60, 1.16, smoothstep(0.0, 0.78, t));
      float edge = halfW - ax;
      if (edge <= 0.0) discard;
      // Soft dreamy blur feathering so petals read as delicate drifting pale-pink particles unless viewed closely!
      float softMask = smoothstep(0.0, 0.26, edge) * smoothstep(0.0, 0.18, t) * smoothstep(1.0, 0.80, t);
      float alpha = softMask * vColor.a * 0.78;
      if (alpha < 0.015) discard;
      vec3 basePink = vColor.rgb * vec3(1.0, 0.80, 0.88);
      vec3 tipBlush = mix(vColor.rgb, vec3(1.0, 0.96, 0.98), 0.68);
      vec3 petalCol = mix(basePink, tipBlush, smoothstep(0.10, 0.85, t));
      float sheen = 0.94 + 0.08 * sin(vSeed * 12.0 + uTime * 3.5);
      outColor = vec4(petalCol * sheen, clamp(alpha, 0.0, 0.82));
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
    const sq = Math.sqrt(disc);
    if (c <= 0.0) {
      // Point-blank 0-distance muzzle inside target sphere: register hit right in front of muzzle if ray passes through target!
      const tExit = -b + sq;
      if (tExit >= 0.18 && maxDist >= 0.15) return Math.min(0.28, tExit * 0.45);
      return null;
    }
    const t = -b - sq;
    if (t >= 0.1 && t <= maxDist) return t;
    return null;
  }

  // ======================== Main Battle Arena Factory ========================
  function createBattleArena(canvas, opts) {
    opts = opts || {};
    const GzEngine = opts.GodzillaEngine || window.GodzillaEngine;
    const KgEngine = opts.GhidorahEngine || window.GhidorahEngine;
    const MlEngine = opts.MothraLarvaModel || window.MothraLarvaModel;
    const LeoEngine = opts.MothraImagoModel || window.MothraImagoModel;
    const KiryuEngine = opts.KiryuModel || window.KiryuModel;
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
    const progLeo = LeoEngine ? createProg(gl, LEO_VS, mobFS(LEO_FS)) : null;
    const progKiryu = KiryuEngine ? createProg(gl, KIRYU_VS, mobFS(KIRYU_FS)) : null;
    const progLeoVfx = (LeoEngine || KiryuEngine) ? createProg(gl, LEO_VFX_VS, LEO_VFX_FS) : null;
    const progLeoMirage = LeoEngine ? createProg(gl, LEO_MIRAGE_VS, LEO_MIRAGE_FS) : null;
    const progEnv = createProg(gl, ENV_VS, mobFS(ENV_FS));
    const progGrass = createProg(gl, GRASS_VS, mobFS(GRASS_FS));
    const progFoliage = createProg(gl, FOLIAGE_VS, mobFS(FOLIAGE_FS));
    const progGlb = createProg(gl, GLB_VS, mobFS(GLB_FS));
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
    const uSky = cacheUniforms(progSky, ['uInvViewProj', 'uCamPos', 'uTime', 'uStudioMode', 'uMapTheme', 'uHdriTex', 'uHdriReady', 'uHdriExp', 'uHorizonTex']);
    const uEnv = cacheUniforms(progEnv, ['uViewProj', 'uCamPos', 'uSunDir', 'uTime', 'uMapTheme', 'uGzBeamPwr', 'uGzMuzzle', 'uGzHit', 'uKgBeamPwr', 'uKgHit0', 'uKgHit1', 'uKgHit2', 'uHdriTex', 'uHdriReady', 'uHdriExp', 'uClipY']);
    const uGrass = cacheUniforms(progGrass, ['uViewProj', 'uTime', 'uCamPos', 'uSunDir', 'uKaiju0', 'uKaiju1', 'uHdriTex', 'uHdriReady', 'uHdriExp']);
    const uFoliage = cacheUniforms(progFoliage, ['uViewProj', 'uTime', 'uTex', 'uCamPos', 'uSunDir', 'uHdriTex', 'uHdriReady', 'uHdriExp', 'uClipY']);
    const uGlb = cacheUniforms(progGlb, ['uViewProj', 'uCamPos', 'uSunDir', 'uTime', 'uMapTheme', 'uGlbTex', 'uHasTex', 'uHdriTex', 'uHdriReady', 'uHdriExp', 'uClipY', 'uGzBeamPwr', 'uGzMuzzle', 'uGzHit', 'uKgBeamPwr', 'uKgHit0', 'uKgHit1', 'uKgHit2']);
    const uGz  = cacheUniforms(progGz,  ['uViewProj', 'uBones[0]', 'uShadowPass', 'uShadowY', 'uShadowPlane', 'uCamPos', 'uSunDir', 'uTime', 'uDorsalProgress', 'uDorsalIntensity', 'uMouthGlow', 'uBeamPower', 'uChestEmber', 'uHitFlash', 'uFreezeLevel', 'uGuardGlow', 'uStudioMode', 'uAltSkin', 'uMuzzlePos', 'uChestPos', 'uHdriTex', 'uHdriReady', 'uHdriExp', 'uClipY']);
    const uKg  = cacheUniforms(progKg,  ['uViewProj', 'uBones[0]', 'uShadowPass', 'uShadowY', 'uShadowPlane', 'uCamPos', 'uSunDir', 'uTime', 'uNeckProgress', 'uNeckIntensity', 'uMouthGlow', 'uBeamPower', 'uResidualSpark', 'uHitFlash', 'uFreezeLevel', 'uEvadeGlow', 'uBlueGravGlow', 'uStudioMode', 'uAltSkin', 'uMuzzle0', 'uMuzzle1', 'uMuzzle2', 'uHdriTex', 'uHdriReady', 'uHdriExp', 'uClipY']);
    const uMl  = progMl ? cacheUniforms(progMl, ['uViewProj', 'uBones[0]', 'uShadowPass', 'uShadowY', 'uShadowPlane', 'uCamPos', 'uSunDir', 'uTime', 'uSilkPower', 'uSilkArmorGlow', 'uHitFlash', 'uFreezeLevel', 'uStudioMode', 'uAltSkin', 'uHdriTex', 'uHdriReady', 'uHdriExp', 'uClipY']) : null;
    const uLeo = progLeo ? cacheUniforms(progLeo, ['uViewProj', 'uBones[0]', 'uShadowPass', 'uShadowY', 'uShadowPlane', 'uCamPos', 'uSunDir', 'uTime', 'uShellH', 'uFurLenScale', 'uScalePower', 'uMirrorGlow', 'uHitFlash', 'uFreezeLevel', 'uStudioMode', 'uAltSkin', 'uHdriTex', 'uHdriReady', 'uHdriExp', 'uClipY']) : null;
    const uKiryu = progKiryu ? cacheUniforms(progKiryu, ['uViewProj', 'uBones[0]', 'uShadowPass', 'uShadowY', 'uShadowPlane', 'uCamPos', 'uSunDir', 'uTime', 'uHitFlash', 'uFreezeLevel', 'uCoreGlow', 'uStudioMode', 'uAltSkin', 'uAlbedoTex', 'uNormalTex', 'uEyeTex', 'uEyeRedTex', 'uHdriTex', 'uHdriReady', 'uHdriExp', 'uClipY']) : null;
    const uLeoVfx = progLeoVfx ? cacheUniforms(progLeoVfx, ['uViewProj', 'uCamPos']) : null;
    const uLeoMirage = progLeoMirage ? cacheUniforms(progLeoMirage, ['uViewProj', 'uCamPos']) : null;
    const uWat = cacheUniforms(progWater, ['uViewProj', 'uReflViewProj', 'uCamPos', 'uSunDir', 'uTime', 'uMapTheme', 'uWaterNormalTex', 'uReflTex', 'uHasPlanarRefl', 'uHdriTex', 'uHdriReady', 'uHdriExp', 'uGzPos', 'uGzVel', 'uKgPos', 'uKgVel', 'uRipples[0]', 'uGzBeamPwr', 'uGzHit', 'uKgBeamPwr', 'uKgHit0']);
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

    const leoData = LeoEngine ? LeoEngine.buildMothraImagoGeometry({ lowPoly: true }) : null;
    const leoAnim = leoData ? new LeoEngine.MothraImagoAnimator(leoData.skeleton) : null;
    if (leoAnim) leoAnim.worldScale = 0.88;

    const kiryuSkel = KiryuEngine ? KiryuEngine.buildKiryuSkeleton() : null;
    const kiryuAnim = kiryuSkel ? new KiryuEngine.KiryuAnimator(kiryuSkel) : null;

    // Independent Second Animator Pool for Alternate-Color Mirror Matches (zero extra GPU mesh memory!)
    const mirrorAnims = {
      godzilla: new GzEngine.GodzillaAnimator(gzData.skeleton),
      ghidorah: new KgEngine.GhidorahAnimator(kgData.skeleton),
      mothra: mlData ? new MlEngine.MothraLarvaAnimator(mlData.skeleton) : null,
      leo: leoData ? (() => { const a = new LeoEngine.MothraImagoAnimator(leoData.skeleton); a.worldScale = 0.88; return a; })() : null,
      kiryu: kiryuSkel ? new KiryuEngine.KiryuAnimator(kiryuSkel) : null
    };
    // Dedicated Lightweight Animator for Mothra Larva's F-Ultimate Summoned Allied Mothra Imago (0 extra GPU VAO memory!)
    const allyImagoAnim = leoData ? (() => { const a = new LeoEngine.MothraImagoAnimator(leoData.skeleton); a.worldScale = 0.82; return a; })() : null;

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
    const leoGL = (() => {
      if (!leoData) return null;
      const m = leoData.mesh;
      const mkBuf = (arr) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW); return b; };
      const bPos = mkBuf(m.positions), bNrm = mkBuf(m.normals), bMat = mkBuf(m.matData), bUV = mkBuf(m.uvs), bFur = mkBuf(m.furData), bJnt = mkBuf(new Float32Array(m.joints)), bWgt = mkBuf(m.weights);
      const mkVao = (idxArr) => {
        const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
        const bind = (loc, buf, sz) => { gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, sz, gl.FLOAT, false, 0, 0); };
        bind(0, bPos, 3); bind(1, bNrm, 3); bind(2, bMat, 3); bind(3, bUV, 2); bind(4, bFur, 4); bind(5, bJnt, 4); bind(6, bWgt, 4);
        const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idxArr, gl.STATIC_DRAW);
        gl.bindVertexArray(null);
        return { vao, count: idxArr.length, type: idxArr instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT };
      };
      return { base: mkVao(m.indices), fur: mkVao(m.furIndices) };
    })();

    // Async Upload Kiryu 2002 Single-Draw-Call 24-Bone Skinned GLB Mesh + 4 Repeat-Wrapped Anisotropic PBR/Eye Textures
    let kiryuGL = null;
    const anisoExt = gl.getExtension('EXT_texture_filter_anisotropic') || gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic') || gl.getExtension('MOZ_EXT_texture_filter_anisotropic');
    const maxAniso = anisoExt ? Math.min(16, gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 4) : 1;
    const createRepeatTex = (url, fallbackRGBA) => {
      const tex = gl.createTexture();
      tex._loaded = false;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(fallbackRGBA));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      if (anisoExt && maxAniso > 1) gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso);
      const img = new Image();
      img.onload = () => {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.generateMipmap(gl.TEXTURE_2D);
        if (anisoExt && maxAniso > 1) gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso);
        tex._loaded = true;
      };
      img.onerror = () => { tex._loaded = true; };
      img.src = url;
      return tex;
    };
    const kiryuTex = KiryuEngine ? {
      albedo: createRepeatTex('./assets/textures/kiryu_albedo_1k.jpg', [178, 184, 194, 255]),
      normal: createRepeatTex('./assets/textures/kiryu_normal_1k.jpg', [128, 128, 255, 255]),
      eyeAmber: createRepeatTex('./assets/textures/kiryu_eye_amber.png', [255, 196, 48, 255]),
      eyeRed: createRepeatTex('./assets/textures/kiryu_eye_red.png', [255, 42, 42, 255])
    } : null;

    const tryInitKiryuGL = () => {
      if (kiryuGL || !KiryuEngine || !window.GlbModelBank) return;
      const raw = window.GlbModelBank.get('kiryu-2002');
      if (!raw) return;
      const m = KiryuEngine.buildKiryuMeshFromGLB(raw);
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const mk = (loc, arr, sz) => {
        const b = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, sz, gl.FLOAT, false, 0, 0);
      };
      mk(0, m.positions, 3);
      mk(1, m.normals, 3);
      mk(2, m.matData, 3);
      mk(3, m.uvs, 2);
      mk(4, new Float32Array(m.joints), 4);
      mk(5, m.weights, 4);
      const ib = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.indices, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      kiryuGL = { vao, count: m.indices.length, type: m.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT };
    };
    if (KiryuEngine) {
      if (window.GlbModelBank) {
        window.GlbModelBank.onLoaded((n) => { if (n === 'kiryu-2002') tryInitKiryuGL(); });
        window.GlbModelBank.loadModel('kiryu-2002').then(tryInitKiryuGL).catch(() => {});
        tryInitKiryuGL();
      } else {
        window.__pendingGlbModels = (window.__pendingGlbModels || []).concat(['kiryu-2002']);
      }
    }

    // Ultra-lightweight 20-triangle GPU-Instanced Flapping Mini-Moth mesh (56+ tiny moths in 1 single draw call!)
    const MAX_LEO_MIRAGE_INST = 140;
    const leoMirageInstData = new Float32Array(MAX_LEO_MIRAGE_INST * 12);
    const leoMirageGL = (() => {
      const verts = [];
      const addTri = (a, b, c, wingSide) => {
        const ab = [b[0]-a[0], b[1]-a[1], b[2]-a[2]];
        const ac = [c[0]-a[0], c[1]-a[1], c[2]-a[2]];
        let nx = ab[1]*ac[2]-ab[2]*ac[1], ny = ab[2]*ac[0]-ab[0]*ac[2], nz = ab[0]*ac[1]-ab[1]*ac[0];
        const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        verts.push(a[0], a[1], a[2], nx, ny, nz, wingSide);
        verts.push(b[0], b[1], b[2], nx, ny, nz, wingSide);
        verts.push(c[0], c[1], c[2], nx, ny, nz, wingSide);
      };
      // Sleek moth body diamond (head -> thorax -> tail)
      const nose = [0, 0.04, 1.05], tail = [0, -0.10, -1.25];
      const top = [0, 0.34, 0.12], bot = [0, -0.26, 0.05], lft = [0.36, 0.04, 0.10], rgt = [-0.36, 0.04, 0.10];
      addTri(nose, lft, top, 0); addTri(nose, top, rgt, 0); addTri(nose, bot, lft, 0); addTri(nose, rgt, bot, 0);
      addTri(tail, top, lft, 0); addTri(tail, rgt, top, 0); addTri(tail, lft, bot, 0); addTri(tail, bot, rgt, 0);
      // Sweeping forewings & hindwings (left s=+1, right s=-1)
      for (const s of [1, -1]) {
        const rF = [s * 0.22, 0.08, 0.42], rM = [s * 0.22, 0.04, -0.25], rB = [s * 0.18, -0.02, -0.78];
        const fTip = [s * 2.55, 0.52, 0.92], fMid = [s * 2.35, 0.30, -0.18], fTr = [s * 1.45, 0.10, -0.52];
        const hOut = [s * 1.65, -0.04, -0.82], hTip = [s * 0.92, -0.10, -1.45];
        addTri(rF, fTip, fMid, s);
        addTri(rF, fMid, rM, s);
        addTri(rM, fMid, fTr, s);
        addTri(rM, fTr, rB, s);
        addTri(rM, hOut, hTip, s);
        addTri(rM, hTip, rB, s);
      }
      const data = new Float32Array(verts);
      const vao = gl.createVertexArray();
      const buf = gl.createBuffer();
      const instBuf = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 28, 24);
      gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
      gl.bufferData(gl.ARRAY_BUFFER, leoMirageInstData.byteLength, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 48, 0);  gl.vertexAttribDivisor(3, 1);
      gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 48, 16); gl.vertexAttribDivisor(4, 1);
      gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 4, gl.FLOAT, false, 48, 32); gl.vertexAttribDivisor(5, 1);
      gl.bindVertexArray(null);
      return { vao, instBuf, count: data.length / 7 };
    })();

    // Soft Volumetric 3D VFX Batch Buffer for Mothra Leo (Heavenly Solar Cross, Mach Cone, Mirror Prisms, Explosions!)
    const MAX_LEO_VFX_VERTS = 46000;
    const leoVfxData = new Float32Array(MAX_LEO_VFX_VERTS * 10);
    let leoVfxVertCount = 0;
    const leoVfxVAO = gl.createVertexArray();
    const leoVfxBuf = gl.createBuffer();
    gl.bindVertexArray(leoVfxVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, leoVfxBuf);
    gl.bufferData(gl.ARRAY_BUFFER, leoVfxData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 40, 24);
    gl.bindVertexArray(null);

    const leoPushTriN = (a, na, b, nb, c, nc, r, g, bl, al) => {
      if (leoVfxVertCount + 3 > MAX_LEO_VFX_VERTS) return;
      let o = leoVfxVertCount * 10;
      leoVfxData[o]=a[0]; leoVfxData[o+1]=a[1]; leoVfxData[o+2]=a[2]; leoVfxData[o+3]=na[0]; leoVfxData[o+4]=na[1]; leoVfxData[o+5]=na[2]; leoVfxData[o+6]=r; leoVfxData[o+7]=g; leoVfxData[o+8]=bl; leoVfxData[o+9]=al; o+=10;
      leoVfxData[o]=b[0]; leoVfxData[o+1]=b[1]; leoVfxData[o+2]=b[2]; leoVfxData[o+3]=nb[0]; leoVfxData[o+4]=nb[1]; leoVfxData[o+5]=nb[2]; leoVfxData[o+6]=r; leoVfxData[o+7]=g; leoVfxData[o+8]=bl; leoVfxData[o+9]=al; o+=10;
      leoVfxData[o]=c[0]; leoVfxData[o+1]=c[1]; leoVfxData[o+2]=c[2]; leoVfxData[o+3]=nc[0]; leoVfxData[o+4]=nc[1]; leoVfxData[o+5]=nc[2]; leoVfxData[o+6]=r; leoVfxData[o+7]=g; leoVfxData[o+8]=bl; leoVfxData[o+9]=al;
      leoVfxVertCount += 3;
    };
    const leoPushTri = (a, b, c, r, g, bl, al) => leoPushTriN(a, [0,0,0], b, [0,0,0], c, [0,0,0], r, g, bl, al);
    const leoBasis = (dir) => {
      const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
      const d = [dir[0]/l, dir[1]/l, dir[2]/l];
      const up = Math.abs(d[1]) > 0.9 ? [1,0,0] : [0,1,0];
      let rx = up[1]*d[2]-up[2]*d[1], ry = up[2]*d[0]-up[0]*d[2], rz = up[0]*d[1]-up[1]*d[0];
      const rl = Math.hypot(rx, ry, rz) || 1; rx/=rl; ry/=rl; rz/=rl;
      return { d, r: [rx, ry, rz], u: [d[1]*rz-d[2]*ry, d[2]*rx-d[0]*rz, d[0]*ry-d[1]*rx] };
    };
    const leoVfxBeam = (p0, p1, r0, r1, segs, col, alpha) => {
      const { r, u } = leoBasis([p1[0]-p0[0], p1[1]-p0[1], p1[2]-p0[2]]);
      for (let i = 0; i < segs; i++) {
        const a0 = (i/segs)*6.283185, a1 = ((i+1)/segs)*6.283185;
        const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
        const n0 = [r[0]*c0+u[0]*s0, r[1]*c0+u[1]*s0, r[2]*c0+u[2]*s0];
        const n1 = [r[0]*c1+u[0]*s1, r[1]*c1+u[1]*s1, r[2]*c1+u[2]*s1];
        const v00 = [p0[0]+n0[0]*r0, p0[1]+n0[1]*r0, p0[2]+n0[2]*r0];
        const v01 = [p0[0]+n1[0]*r0, p0[1]+n1[1]*r0, p0[2]+n1[2]*r0];
        const v10 = [p1[0]+n0[0]*r1, p1[1]+n0[1]*r1, p1[2]+n0[2]*r1];
        const v11 = [p1[0]+n1[0]*r1, p1[1]+n1[1]*r1, p1[2]+n1[2]*r1];
        leoPushTriN(v00, n0, v01, n1, v10, n0, col[0], col[1], col[2], alpha);
        leoPushTriN(v01, n1, v11, n1, v10, n0, col[0], col[1], col[2], alpha);
      }
    };
    // Razor-Sharp Unblurred 3D Beam & Sphere Helpers (vWNrm = 0 skips LEO_VFX_FS Fresnel blur -> matches preview-kiryu.html!)
    const kiryuSharpBeam = (p0, p1, r0, r1, segs, col, alpha) => {
      const { r, u } = leoBasis([p1[0]-p0[0], p1[1]-p0[1], p1[2]-p0[2]]);
      for (let i = 0; i < segs; i++) {
        const a0 = (i/segs)*6.283185, a1 = ((i+1)/segs)*6.283185;
        const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
        const n0 = [r[0]*c0+u[0]*s0, r[1]*c0+u[1]*s0, r[2]*c0+u[2]*s0];
        const n1 = [r[0]*c1+u[0]*s1, r[1]*c1+u[1]*s1, r[2]*c1+u[2]*s1];
        const v00 = [p0[0]+n0[0]*r0, p0[1]+n0[1]*r0, p0[2]+n0[2]*r0];
        const v01 = [p0[0]+n1[0]*r0, p0[1]+n1[1]*r0, p0[2]+n1[2]*r0];
        const v10 = [p1[0]+n0[0]*r1, p1[1]+n0[1]*r1, p1[2]+n0[2]*r1];
        const v11 = [p1[0]+n1[0]*r1, p1[1]+n1[1]*r1, p1[2]+n1[2]*r1];
        leoPushTri(v00, v01, v10, col[0], col[1], col[2], alpha);
        leoPushTri(v01, v11, v10, col[0], col[1], col[2], alpha);
      }
    };
    const kiryuSharpSphere = (ctr, rad, col, alpha) => {
      const rings = 7, segs = 12;
      for (let r = 0; r < rings; r++) {
        const p0 = (r/rings)*Math.PI, p1 = ((r+1)/rings)*Math.PI;
        const sp0 = Math.sin(p0), cp0 = Math.cos(p0), sp1 = Math.sin(p1), cp1 = Math.cos(p1);
        for (let s = 0; s < segs; s++) {
          const t0 = (s/segs)*6.283185, t1 = ((s+1)/segs)*6.283185;
          const n00 = [sp0*Math.cos(t0), cp0, sp0*Math.sin(t0)], n01 = [sp0*Math.cos(t1), cp0, sp0*Math.sin(t1)];
          const n10 = [sp1*Math.cos(t0), cp1, sp1*Math.sin(t0)], n11 = [sp1*Math.cos(t1), cp1, sp1*Math.sin(t1)];
          const pt = (n) => [ctr[0]+n[0]*rad, ctr[1]+n[1]*rad, ctr[2]+n[2]*rad];
          leoPushTri(pt(n00), pt(n01), pt(n10), col[0], col[1], col[2], alpha);
          leoPushTri(pt(n01), pt(n11), pt(n10), col[0], col[1], col[2], alpha);
        }
      }
    };
    const leoPushTriVertCol = (a, ca, b, cb, c, cc) => {
      if (leoVfxVertCount + 3 > MAX_LEO_VFX_VERTS) return;
      let o = leoVfxVertCount * 10;
      leoVfxData[o]=a[0]; leoVfxData[o+1]=a[1]; leoVfxData[o+2]=a[2]; leoVfxData[o+3]=0; leoVfxData[o+4]=0; leoVfxData[o+5]=0; leoVfxData[o+6]=ca[0]; leoVfxData[o+7]=ca[1]; leoVfxData[o+8]=ca[2]; leoVfxData[o+9]=ca[3]; o+=10;
      leoVfxData[o]=b[0]; leoVfxData[o+1]=b[1]; leoVfxData[o+2]=b[2]; leoVfxData[o+3]=0; leoVfxData[o+4]=0; leoVfxData[o+5]=0; leoVfxData[o+6]=cb[0]; leoVfxData[o+7]=cb[1]; leoVfxData[o+8]=cb[2]; leoVfxData[o+9]=cb[3]; o+=10;
      leoVfxData[o]=c[0]; leoVfxData[o+1]=c[1]; leoVfxData[o+2]=c[2]; leoVfxData[o+3]=0; leoVfxData[o+4]=0; leoVfxData[o+5]=0; leoVfxData[o+6]=cc[0]; leoVfxData[o+7]=cc[1]; leoVfxData[o+8]=cc[2]; leoVfxData[o+9]=cc[3];
      leoVfxVertCount += 3;
    };
    const leoVfxRing = (ctr, axis, radIn, radOut, segs, col, alpha) => {
      const { r, u } = leoBasis(axis);
      for (let i = 0; i < segs; i++) {
        const a0 = (i/segs)*6.283185, a1 = ((i+1)/segs)*6.283185;
        const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
        const p00 = [ctr[0]+(r[0]*c0+u[0]*s0)*radIn, ctr[1]+(r[1]*c0+u[1]*s0)*radIn, ctr[2]+(r[2]*c0+u[2]*s0)*radIn];
        const p01 = [ctr[0]+(r[0]*c1+u[0]*s1)*radIn, ctr[1]+(r[1]*c1+u[1]*s1)*radIn, ctr[2]+(r[2]*c1+u[2]*s1)*radIn];
        const p10 = [ctr[0]+(r[0]*c0+u[0]*s0)*radOut, ctr[1]+(r[1]*c0+u[1]*s0)*radOut, ctr[2]+(r[2]*c0+u[2]*s0)*radOut];
        const p11 = [ctr[0]+(r[0]*c1+u[0]*s1)*radOut, ctr[1]+(r[1]*c1+u[1]*s1)*radOut, ctr[2]+(r[2]*c1+u[2]*s1)*radOut];
        leoPushTri(p00, p01, p10, col[0], col[1], col[2], alpha);
        leoPushTri(p01, p11, p10, col[0], col[1], col[2], alpha);
      }
    };
    const leoVfxDiamond = (ctr, normal, size, col, alpha) => {
      const { r, u } = leoBasis(normal);
      const top = [ctr[0]+u[0]*size, ctr[1]+u[1]*size, ctr[2]+u[2]*size];
      const bot = [ctr[0]-u[0]*size, ctr[1]-u[1]*size, ctr[2]-u[2]*size];
      const lft = [ctr[0]-r[0]*size*0.72, ctr[1]-r[1]*size*0.72, ctr[2]-r[2]*size*0.72];
      const rgt = [ctr[0]+r[0]*size*0.72, ctr[1]+r[1]*size*0.72, ctr[2]+r[2]*size*0.72];
      leoPushTri(top, rgt, bot, col[0], col[1], col[2], alpha);
      leoPushTri(top, bot, lft, col[0], col[1], col[2], alpha);
    };
    const leoVfxSphere = (ctr, rad, col, alpha) => {
      const rings = 9, segs = 14;
      for (let r = 0; r < rings; r++) {
        const p0 = (r/rings)*Math.PI, p1 = ((r+1)/rings)*Math.PI;
        const sp0 = Math.sin(p0), cp0 = Math.cos(p0), sp1 = Math.sin(p1), cp1 = Math.cos(p1);
        for (let s = 0; s < segs; s++) {
          const t0 = (s/segs)*6.283185, t1 = ((s+1)/segs)*6.283185;
          const n00 = [sp0*Math.cos(t0), cp0, sp0*Math.sin(t0)], n01 = [sp0*Math.cos(t1), cp0, sp0*Math.sin(t1)];
          const n10 = [sp1*Math.cos(t0), cp1, sp1*Math.sin(t0)], n11 = [sp1*Math.cos(t1), cp1, sp1*Math.sin(t1)];
          const pt = (n) => [ctr[0]+n[0]*rad, ctr[1]+n[1]*rad, ctr[2]+n[2]*rad];
          leoPushTriN(pt(n00), n00, pt(n01), n01, pt(n10), n10, col[0], col[1], col[2], alpha);
          leoPushTriN(pt(n01), n01, pt(n11), n11, pt(n10), n10, col[0], col[1], col[2], alpha);
        }
      }
    };

    // Build Multi-Arena Procedural Environment (1949 Ginza / Mountain Forest Pylons / Himeji Castle / NY Metropolis)
    const MapsEngine = opts.ArenaMaps || window.ArenaMaps;
    const buildMapEnv = (mapId) => {
      if (MapsEngine && typeof MapsEngine.buildEnvironment === 'function') {
        return MapsEngine.buildEnvironment(mapId || 'ginza', { lowPoly: isTouchDevice });
      }
      const e = EnvEngine.buildGinza1949Environment();
      e.mapId = 'ginza'; e.theme = 0; e.hasWater = true;
      e.spawnA = [-3.2, 0, -2.5]; e.spawnB = [3.4, 0, 8.2];
      return e;
    };
    let env = buildMapEnv(opts.initialMap || 'ginza');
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
    let envIdxType = env.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    gl.bindVertexArray(null);

    // Procedural Seamless 256x256 Tileable Water Normal Map (replaces external waternormals.jpg with 0 network latency!)
    const waterNormalTex = (() => {
      const sz = 256;
      const px = new Uint8Array(sz * sz * 4);
      // 20 periodic integer-frequency wave harmonics for organic, 100% seamless crisscrossing ripples
      const waves = [
        [ 1,  2, 0.28, 0.4], [ 2, -1, 0.26, 1.7], [-2,  3, 0.22, 2.9], [ 3,  1, 0.20, 4.1],
        [-3, -2, 0.18, 0.9], [ 4, -3, 0.15, 2.2], [-1,  5, 0.14, 3.6], [ 5,  2, 0.13, 5.0],
        [-4,  4, 0.11, 1.3], [ 6, -2, 0.10, 4.5], [-5, -4, 0.09, 2.8], [ 3,  6, 0.09, 0.6],
        [ 7,  3, 0.075, 3.1], [-7,  2, 0.07, 5.4], [ 4, -7, 0.065, 1.8], [-6, -6, 0.06, 4.2],
        [ 9, -4, 0.05, 0.3], [-8,  6, 0.048, 2.5], [ 5,  9, 0.044, 3.9], [-10,-3, 0.04, 1.1]
      ];
      const TWO_PI = Math.PI * 2;
      for (let y = 0; y < sz; y++) {
        const v = y / sz;
        for (let x = 0; x < sz; x++) {
          const u = x / sz;
          let dhdu = 0, dhdv = 0;
          for (let w = 0; w < waves.length; w++) {
            const [kx, ky, amp, ph] = waves[w];
            const ang = TWO_PI * (kx * u + ky * v) + ph;
            const c = Math.cos(ang) * amp;
            dhdu += c * kx * 0.22;
            dhdv += c * ky * 0.22;
          }
          const nx = -dhdu, ny = 1.0, nz = -dhdv;
          const invL = 1.0 / Math.hypot(nx, ny, nz);
          const o = (y * sz + x) * 4;
          // Store (nx, ny, nz) mapped to [0..255] so shader `n * 0.5 - 1.0` matches Three.js Water.js normal conventions!
          px[o]     = Math.max(0, Math.min(255, Math.round((nx * invL * 0.5 + 0.5) * 255)));
          px[o + 1] = Math.max(0, Math.min(255, Math.round((ny * invL * 0.5 + 0.5) * 255)));
          px[o + 2] = Math.max(0, Math.min(255, Math.round((nz * invL * 0.5 + 0.5) * 255)));
          px[o + 3] = 255;
        }
      }
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, sz, sz, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, isTouchDevice ? gl.LINEAR_MIPMAP_NEAREST : gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.generateMipmap(gl.TEXTURE_2D);
      return tex;
    })();

    // Tiered Planar Reflection FBO (PC Desktop: 512x512 real-time rippling reflection of Castle, Trees, Bridge & Kaiju; Mobile: skipped to keep 60 FPS!)
    const REFL_SIZE = 512;
    let reflFbo = null, reflColorTex = null, reflDepthRb = null;
    if (!isTouchDevice) {
      reflFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, reflFbo);
      reflColorTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, reflColorTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, REFL_SIZE, REFL_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, reflColorTex, 0);
      reflDepthRb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, reflDepthRb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, REFL_SIZE, REFL_SIZE);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, reflDepthRb);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        console.warn('Planar reflection FBO incomplete; falling back to HDRI reflection.');
        reflFbo = null;
        reflColorTex = null;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    // Build Pre-Culled Subdivided Unified Water Mesh (Tokyo Bay, 360° Osaka Moat + Japanese Garden Pond!)
    let waterSurfaceY = typeof env.WATER_LEVEL === 'number' ? env.WATER_LEVEL : -0.58;
    const vaoWater = gl.createVertexArray();
    gl.bindVertexArray(vaoWater);
    const wb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, wb);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    const wmb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, wmb);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
    const wib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wib);
    gl.bindVertexArray(null);
    let wIdxCount = 0;

    function rebuildWaterMeshForEnv(curEnv) {
      waterSurfaceY = typeof curEnv.WATER_LEVEL === 'number' ? curEnv.WATER_LEVEL : -0.58;
      if (!curEnv.hasWater) {
        wIdxCount = 0;
        return;
      }
      const wPos = [], wMeta = [], wIdx = [];
      const wN = isTouchDevice ? 56 : 100, wMin = -46, wMax = 68;
      // Use unbroken 360° moatWaterDist on Osaka Castle (flows cleanly under Gokurakubashi piers!) or shoreSignedDist on Ginza!
      const sdFn = curEnv.moatWaterDist || curEnv.shoreSignedDist || (() => -99);
      for (let j = 0; j <= wN; j++) {
        const z = lerp(wMin, wMax, j / wN);
        for (let i = 0; i <= wN; i++) {
          const x = lerp(wMin, wMax, i / wN);
          wPos.push(x, waterSurfaceY, z);
          wMeta.push(sdFn(x, z), 0.0);
        }
      }
      for (let j = 0; j < wN; j++) {
        const z0 = lerp(wMin, wMax, j / wN), z1 = lerp(wMin, wMax, (j + 1) / wN);
        for (let i = 0; i < wN; i++) {
          const x0 = lerp(wMin, wMax, i / wN), x1 = lerp(wMin, wMax, (i + 1) / wN);
          if (sdFn(x0, z0) < -1.3 && sdFn(x1, z0) < -1.3 && sdFn(x0, z1) < -1.3 && sdFn(x1, z1) < -1.3) {
            continue;
          }
          const a = j * (wN + 1) + i, b = a + 1, c = a + wN + 2, d = a + wN + 1;
          wIdx.push(a, d, c, a, c, b);
        }
      }
      // Append unified Japanese Garden Pond surface mesh (waterMode = 1.0 -> same waternormals + HDRI shader!)
      if (curEnv.pondSurface) {
        const ps = curEnv.pondSurface;
        const pN = 12;
        const baseV = wPos.length / 3;
        for (let j = 0; j <= pN; j++) {
          const v = (j / pN) * 2 - 1;
          const pz = ps.cz + v * ps.rz * 1.12;
          for (let i = 0; i <= pN; i++) {
            const u = (i / pN) * 2 - 1;
            const px = ps.cx + u * ps.rx * 1.12;
            const rDist = (1.0 - Math.hypot(u, v)) * 2.2;
            wPos.push(px, ps.y, pz);
            wMeta.push(rDist, 1.0);
          }
        }
        for (let j = 0; j < pN; j++) {
          for (let i = 0; i < pN; i++) {
            const a = baseV + j * (pN + 1) + i, b = a + 1, c = a + pN + 2, d = a + pN + 1;
            wIdx.push(a, d, c, a, c, b);
          }
        }
      }
      gl.bindVertexArray(vaoWater);
      gl.bindBuffer(gl.ARRAY_BUFFER, wb);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(wPos), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, wmb);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(wMeta), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wib);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(wIdx), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      wIdxCount = wIdx.length;
    }
    rebuildWaterMeshForEnv(env);

    // Build GPU-Instanced Wind-Animated Grass Field VAO (Desktop: 3-blade 15-tri wild cluster; Mobile: lean 2-blade 6-tri crossed tuft = -78% mobile grass tris!)
    const vaoGrass = gl.createVertexArray();
    gl.bindVertexArray(vaoGrass);
    const grassBladeVerts = [];
    const grassBladeH = [];
    const grassBladeIdx = [];
    const bladeDefs = isTouchDevice
      ? [
          { ox:  0.00, oz:  0.00, rot:  0.00, hs: 1.00, ws: 1.15, curve: 1.00 },
          { ox:  0.65, oz:  0.55, rot:  1.65, hs: 0.84, ws: 1.05, curve: 1.18 }
        ]
      : [
          { ox:  0.00, oz:  0.00, rot:  0.00, hs: 1.00, ws: 1.00, curve: 1.00 },
          { ox: -0.95, oz:  0.65, rot:  2.05, hs: 0.82, ws: 0.90, curve: 1.25 },
          { ox:  0.90, oz: -0.60, rot: -2.15, hs: 0.76, ws: 0.85, curve: 1.15 }
        ];
    for (let bi = 0; bi < bladeDefs.length; bi++) {
      const bd = bladeDefs[bi];
      const cr = Math.cos(bd.rot), sr = Math.sin(bd.rot);
      if (isTouchDevice) {
        const baseV = bi * 5;
        const pts = [
          [-0.50 * bd.ws, 0.00, 0.00, 0.0],
          [ 0.50 * bd.ws, 0.00, 0.00, 0.0],
          [-0.28 * bd.ws, 0.52 * bd.hs, 0.14 * bd.curve, 0.52],
          [ 0.28 * bd.ws, 0.52 * bd.hs, 0.14 * bd.curve, 0.52],
          [ 0.00,         1.00 * bd.hs, 0.46 * bd.curve, 1.00]
        ];
        for (const p of pts) {
          const rx = p[0] * cr + p[2] * sr + bd.ox;
          const rz = -p[0] * sr + p[2] * cr + bd.oz;
          grassBladeVerts.push(rx, p[1], rz);
          grassBladeH.push(p[3]);
        }
        grassBladeIdx.push(
          baseV + 0, baseV + 1, baseV + 2,  baseV + 1, baseV + 3, baseV + 2,
          baseV + 2, baseV + 3, baseV + 4
        );
      } else {
        const baseV = bi * 7;
        const pts = [
          [-0.50 * bd.ws, 0.00, 0.00, 0.0],
          [ 0.50 * bd.ws, 0.00, 0.00, 0.0],
          [-0.38 * bd.ws, 0.34 * bd.hs, 0.07 * bd.curve, 0.34],
          [ 0.38 * bd.ws, 0.34 * bd.hs, 0.07 * bd.curve, 0.34],
          [-0.21 * bd.ws, 0.68 * bd.hs, 0.24 * bd.curve, 0.68],
          [ 0.21 * bd.ws, 0.68 * bd.hs, 0.24 * bd.curve, 0.68],
          [ 0.00,         1.00 * bd.hs, 0.50 * bd.curve, 1.00]
        ];
        for (const p of pts) {
          const rx = p[0] * cr + p[2] * sr + bd.ox;
          const rz = -p[0] * sr + p[2] * cr + bd.oz;
          grassBladeVerts.push(rx, p[1], rz);
          grassBladeH.push(p[3]);
        }
        grassBladeIdx.push(
          baseV + 0, baseV + 1, baseV + 2,  baseV + 1, baseV + 3, baseV + 2,
          baseV + 2, baseV + 3, baseV + 4,  baseV + 3, baseV + 5, baseV + 4,
          baseV + 4, baseV + 5, baseV + 6
        );
      }
    }
    const grassBladeIdxCount = grassBladeIdx.length;
    const gbPosBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, gbPosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(grassBladeVerts), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    const gbHBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, gbHBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(grassBladeH), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 0, 0);

    const grassInstPosBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, grassInstPosBuf);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(2, 1);

    const grassInstScaleBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, grassInstScaleBuf);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(3, 1);

    const gbIdxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gbIdxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(grassBladeIdx), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    let grassInstCount = 0;

    function rebuildGrassMeshForEnv(curEnv) {
      const cfg = curEnv && curEnv.grassConfig;
      if (!cfg || !cfg.count) {
        grassInstCount = 0;
        return;
      }
      const want = cfg.count;
      const span = cfg.span || 40.0;
      const minH = cfg.minH || 0.24;
      const maxH = cfg.maxH || 0.56;
      const minW = cfg.minW || 0.035;
      const maxW = cfg.maxW || 0.068;
      const canGrow = cfg.canGrowAt || (() => true);
      const getH = curEnv.getGroundHeight || (() => 0.0);
      const posArr = new Float32Array(want * 4);
      const sclArr = new Float32Array(want * 4);
      let placed = 0;
      // Deterministic fast LCG so grass field looks organic, evenly lush & reproducible!
      let rng = 133791;
      const rand = () => { rng = (rng * 1664525 + 1013904223) >>> 0; return rng / 4294967296; };
      const maxTries = want * 4;
      for (let t = 0; t < maxTries && placed < want; t++) {
        // Cluster slightly into natural meadow tufts while blanketing the full span!
        const x = (rand() * 2 - 1) * span;
        const z = (rand() * 2 - 1) * span;
        if (x * x + z * z > span * span * 1.06) continue;
        if (!canGrow(x, z)) continue;
        const y = getH(x, z);
        const yaw = rand() * Math.PI * 2;
        const w = minW + rand() * (maxW - minW);
        const h = minH + rand() * (maxH - minH);
        const bend = 0.25 + rand() * 0.45;
        const tint = rand();
        const o = placed * 4;
        posArr[o] = x; posArr[o + 1] = y - 0.02; posArr[o + 2] = z; posArr[o + 3] = yaw;
        sclArr[o] = w; sclArr[o + 1] = h; sclArr[o + 2] = bend; sclArr[o + 3] = tint;
        placed++;
      }
      gl.bindVertexArray(vaoGrass);
      gl.bindBuffer(gl.ARRAY_BUFFER, grassInstPosBuf);
      gl.bufferData(gl.ARRAY_BUFFER, posArr.subarray(0, placed * 4), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, grassInstScaleBuf);
      gl.bufferData(gl.ARRAY_BUFFER, sclArr.subarray(0, placed * 4), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      grassInstCount = placed;
    }
    rebuildGrassMeshForEnv(env);

    // Procedural High-Res 512x256 Foliage Branch-Card Texture Atlas (Left 256x256 = Crisp Pine/Spruce Needles; Right 256x256 = Sakura Blossoms!)
    const foliageTex = (() => {
      const c = document.createElement('canvas');
      c.width = 512; c.height = 256;
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, 512, 256);

      // --- LEFT TILE (0..256): Realistic Radiating Japanese Spruce / Pine Needle Branch Frond ---
      // Woody central twig stem from (128, 252) up to (128, 16)
      ctx.strokeStyle = '#4a331e';
      ctx.lineCap = 'round';
      ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(128, 254); ctx.lineTo(128, 28); ctx.stroke();

      let rng = 48271;
      const rr = () => { rng = (rng * 1664525 + 1013904223) >>> 0; return rng / 4294967296; };
      // Sub-twigs branching outward & forward from the main stem, each densely feathered with crisp pine needles!
      const drawNeedleCluster = (sx, sy, ang, len, shade) => {
        ctx.strokeStyle = shade > 0.5 ? '#5c4125' : '#402c18';
        ctx.lineWidth = 2.6;
        const ex = sx + Math.cos(ang) * len;
        const ey = sy + Math.sin(ang) * len;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.stroke();
        const steps = Math.max(8, Math.floor(len * 0.42));
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const bx = sx + (ex - sx) * u;
          const by = sy + (ey - sy) * u;
          for (const side of [-1, 1]) {
            const na = ang + side * (0.58 + rr() * 0.48);
            const nLen = (10 + rr() * 14) * (1.0 - u * 0.35);
            const gVal = Math.floor(148 + shade * 55 + u * 35 + rr() * 24);
            const rVal = Math.floor(gVal * (0.54 + rr() * 0.14));
            const bVal = Math.floor(gVal * (0.24 + rr() * 0.08));
            ctx.strokeStyle = `rgb(${rVal},${Math.min(245, gVal)},${bVal})`;
            ctx.lineWidth = 2.2 + rr() * 1.4;
            ctx.beginPath();
            ctx.moveTo(bx, by);
            ctx.lineTo(bx + Math.cos(na) * nLen, by + Math.sin(na) * nLen);
            ctx.stroke();
          }
        }
      };

      // Build 14 pairs of layered sub-twigs narrowing gracefully toward the branch tip (y=240 -> y=22)
      for (let k = 0; k < 15; k++) {
        const u = k / 14;
        const sy = 238 - u * 204;
        const span = (1.0 - Math.pow(u, 1.15)) * 92 + 18;
        const spread = 0.45 + (1.0 - u) * 0.38;
        drawNeedleCluster(128, sy, -Math.PI * 0.5 - spread + (rr() - 0.5) * 0.16, span * (0.82 + rr() * 0.28), u * 0.7 + rr() * 0.3);
        drawNeedleCluster(128, sy, -Math.PI * 0.5 + spread + (rr() - 0.5) * 0.16, span * (0.82 + rr() * 0.28), u * 0.7 + rr() * 0.3);
      }
      // Dense forward-pointing pine shoot tip!
      drawNeedleCluster(128, 68, -Math.PI * 0.5, 56, 0.92);

      // --- RIGHT TILE (256..512): Delicate Sakura Cherry Blossom Branch Cluster ---
      ctx.strokeStyle = '#4c322b';
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(384, 250); ctx.lineTo(384, 48); ctx.stroke();
      for (let b = 0; b < 6; b++) {
        const u = b / 5;
        const sy = 220 - u * 150;
        const dx = (b % 2 === 0 ? 1 : -1) * (45 + (1 - u) * 45);
        ctx.beginPath(); ctx.moveTo(384, sy); ctx.lineTo(384 + dx, sy - 32); ctx.stroke();
      }
      for (let p = 0; p < 160; p++) {
        const u = rr();
        const py = 226 - u * 196;
        const maxR = (1.0 - Math.abs(u - 0.45) * 1.15) * 95 + 16;
        const px = 384 + (rr() * 2 - 1) * maxR;
        const rad = 7 + rr() * 11;
        const pk = Math.floor(215 + rr() * 40);
        const gn = Math.floor(158 + rr() * 68);
        const bl = Math.floor(182 + rr() * 62);
        ctx.fillStyle = `rgba(${pk},${gn},${bl},0.94)`;
        ctx.beginPath(); ctx.arc(px, py, rad, 0, Math.PI * 2); ctx.fill();
      }

      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, isTouchDevice ? gl.LINEAR_MIPMAP_NEAREST : gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.bindTexture(gl.TEXTURE_2D, null);
      return tex;
    })();

    // Zero-Dependency WebGL2 Radiance (.hdr / RGBE) Decoder + 7-Level RGBA16F Linear HDR Mipmap IBL System!
    const floatToHalf = (() => {
      const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
      return (val) => {
        f32[0] = val;
        const x = u32[0], sign = (x >> 16) & 0x8000;
        let exp = ((x >> 23) & 0xff) - 127 + 15, mant = x & 0x7fffff;
        if (exp <= 0) return sign;
        if (exp >= 31) return sign | 0x7bff;
        return sign | (exp << 10) | (mant >> 13);
      };
    })();

    function parseRadianceHDR(buf) {
      const bytes = new Uint8Array(buf);
      let pos = 0;
      const readLine = () => {
        let s = '';
        while (pos < bytes.length) {
          const c = bytes[pos++];
          if (c === 10) break;
          if (c !== 13) s += String.fromCharCode(c);
        }
        return s;
      };
      while (pos < bytes.length) {
        const line = readLine();
        if (line.length === 0) break;
      }
      const resLine = readLine();
      const m = resLine.match(/-Y\s+(\d+)\s+\+X\s+(\d+)/);
      if (!m) throw new Error('Invalid HDR resolution header: ' + resLine);
      const height = parseInt(m[1], 10), width = parseInt(m[2], 10);
      const out = new Float32Array(width * height * 4);
      const scan = new Uint8Array(width * 4);
      for (let y = 0; y < height; y++) {
        const b0 = bytes[pos], b1 = bytes[pos + 1], b2 = bytes[pos + 2], b3 = bytes[pos + 3];
        if (b0 === 2 && b1 === 2 && ((b2 << 8) | b3) === width) {
          pos += 4;
          for (let ch = 0; ch < 4; ch++) {
            let x = 0;
            while (x < width) {
              const code = bytes[pos++];
              if (code > 128) {
                const run = code - 128, val = bytes[pos++];
                for (let k = 0; k < run; k++) scan[(x++) * 4 + ch] = val;
              } else {
                for (let k = 0; k < code; k++) scan[(x++) * 4 + ch] = bytes[pos++];
              }
            }
          }
        } else {
          for (let i = 0; i < width * 4; i++) scan[i] = bytes[pos++];
        }
        const rowOff = y * width * 4;
        for (let x = 0; x < width; x++) {
          const e = scan[x * 4 + 3];
          const o = rowOff + x * 4;
          if (e > 0) {
            const sc = Math.pow(2.0, e - 136.0);
            out[o]     = Math.min(18.0, scan[x * 4 + 0] * sc);
            out[o + 1] = Math.min(18.0, scan[x * 4 + 1] * sc);
            out[o + 2] = Math.min(18.0, scan[x * 4 + 2] * sc);
          } else {
            out[o] = out[o + 1] = out[o + 2] = 0.0;
          }
          out[o + 3] = 1.0;
        }
      }
      return { width, height, data: out };
    }

    function uploadHdriMipChain(width, height, floatData) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      let w = width, h = height, cur = floatData;
      const maxLvl = 6;
      for (let lvl = 0; lvl <= maxLvl; lvl++) {
        const halfBuf = new Uint16Array(w * h * 4);
        for (let i = 0; i < cur.length; i++) halfBuf[i] = floatToHalf(cur[i]);
        gl.texImage2D(gl.TEXTURE_2D, lvl, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, halfBuf);
        if (lvl < maxLvl && w > 1 && h > 1) {
          const nw = Math.max(1, w >> 1), nh = Math.max(1, h >> 1);
          const next = new Float32Array(nw * nh * 4);
          for (let y = 0; y < nh; y++) {
            const y0 = y * 2, y1 = Math.min(h - 1, y0 + 1);
            for (let x = 0; x < nw; x++) {
              const x0 = x * 2, x1 = Math.min(w - 1, x0 + 1);
              const i00 = (y0 * w + x0) * 4, i10 = (y0 * w + x1) * 4;
              const i01 = (y1 * w + x0) * 4, i11 = (y1 * w + x1) * 4;
              const o = (y * nw + x) * 4;
              next[o]     = (cur[i00]     + cur[i10]     + cur[i01]     + cur[i11])     * 0.25;
              next[o + 1] = (cur[i00 + 1] + cur[i10 + 1] + cur[i01 + 1] + cur[i11 + 1]) * 0.25;
              next[o + 2] = (cur[i00 + 2] + cur[i10 + 2] + cur[i01 + 2] + cur[i11 + 2]) * 0.25;
              next[o + 3] = 1.0;
            }
          }
          cur = next; w = nw; h = nh;
        }
      }
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, 0);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, maxLvl);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindTexture(gl.TEXTURE_2D, null);
      return tex;
    }

    const hdriFallbackTex = (() => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 175, 220, 255]));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.bindTexture(gl.TEXTURE_2D, null);
      return t;
    })();

    // Seamless 1024x256 360° Layered Forest Treeline & Distant Mountain Horizon Texture (blocks clouds below horizon!)
    const horizonForestTex = (() => {
      const W = 1024, H = 256;
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, W, H);
      let rng = 987654;
      const rr = () => { rng = (rng * 1664525 + 1013904223) >>> 0; return rng / 4294967296; };

      // Helper for seamless horizontal wrapping across x = 0..W
      const wrapArc = (x, y, r, fill) => {
        ctx.fillStyle = fill;
        for (const ox of [-W, 0, W]) {
          if (x + ox + r < 0 || x + ox - r > W) continue;
          ctx.beginPath(); ctx.arc(x + ox, y, r, 0, Math.PI * 2); ctx.fill();
        }
      };

      // Layer 1: Distant hazy Japanese blue-green mountain range (top silhouette ~58% down from top -> y=90..150)
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 4) {
        const a = (x / W) * Math.PI * 2;
        const mH = 112 - Math.sin(a * 2.0 + 0.5) * 26 - Math.sin(a * 5.0 - 1.1) * 14 - Math.cos(a * 9.0 + 0.3) * 7;
        ctx.lineTo(x, mH);
      }
      ctx.lineTo(W, H); ctx.closePath();
      const mGrad = ctx.createLinearGradient(0, 75, 0, H);
      mGrad.addColorStop(0.0, '#6a8ba0');
      mGrad.addColorStop(0.45, '#4b6e68');
      mGrad.addColorStop(1.0, '#2c4c34');
      ctx.fillStyle = mGrad;
      ctx.fill();

      // Layer 2: Mid-distance dense dark forest ridge (solid wall of deep green canopy)
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 4) {
        const a = (x / W) * Math.PI * 2;
        const fH = 140 - Math.sin(a * 3.0 + 2.0) * 14 - Math.cos(a * 7.0) * 9 - Math.sin(a * 17.0) * 4;
        ctx.lineTo(x, fH);
      }
      ctx.lineTo(W, H); ctx.closePath();
      ctx.fillStyle = '#2d4d2c';
      ctx.fill();

      // Layer 3: Lush overlapping broadleaf & pine treetop crowns along the treeline (seamless 360°!)
      for (let i = 0; i < 240; i++) {
        const tx = rr() * W;
        const ty = 132 + rr() * 44;
        const rad = 12 + rr() * 20;
        const g = Math.floor(82 + rr() * 48);
        const r = Math.floor(g * (0.50 + rr() * 0.16));
        const b = Math.floor(g * (0.34 + rr() * 0.10));
        wrapArc(tx, ty, rad, `rgb(${r},${g},${b})`);
        // Sunlit upper crown highlight
        wrapArc(tx - rad * 0.18, ty - rad * 0.25, rad * 0.65, `rgb(${Math.min(255, r + 24)},${Math.min(255, g + 34)},${Math.min(255, b + 14)})`);
      }
      // Subtle occasional spring sakura blossoms tucked into the distant park forest
      for (let i = 0; i < 16; i++) {
        const sx = rr() * W, sy = 148 + rr() * 26, sr = 8 + rr() * 10;
        wrapArc(sx, sy, sr, 'rgba(222,175,192,0.82)');
      }
      // Solid lush dark-emerald ground skirt below the treeline so ZERO sky/clouds ever peek underneath!
      const bGrad = ctx.createLinearGradient(0, 175, 0, H);
      bGrad.addColorStop(0.0, 'rgba(38,68,32,0.0)');
      bGrad.addColorStop(0.22, '#284922');
      bGrad.addColorStop(1.0, '#1e3819');
      ctx.fillStyle = bGrad;
      ctx.fillRect(0, 175, W, H - 175);

      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.bindTexture(gl.TEXTURE_2D, null);
      return tex;
    })();

    const hdriBank = {
      1: { url: './assets/hdri/osaka_park_sky.hdr', tex: null, ready: false, loading: false, exposure: 0.74 },
      2: { url: './assets/hdri/osaka_park_sky.hdr', tex: null, ready: false, loading: false, exposure: 0.78 }
    };

    function ensureHdriLoaded(theme) {
      const slot = hdriBank[theme];
      if (!slot || slot.ready || slot.loading) return;
      slot.loading = true;
      fetch(slot.url)
        .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
        .then((buf) => {
          const parsed = parseRadianceHDR(buf);
          slot.tex = uploadHdriMipChain(parsed.width, parsed.height, parsed.data);
          slot.ready = true;
          slot.loading = false;
        })
        .catch(() => { slot.loading = false; });
    }
    ensureHdriLoaded(env.theme || 0);

    // Hardware-Instanced GLB Model GPU Cache (decoded lazily by Three.js GLTFLoader + DRACOLoader in glb-loader.js!)
    const glbGpuCache = new Map();
    const MAX_GLB_INST_PER_MODEL = 48;
    const glbScratchPosYaw = new Float32Array(MAX_GLB_INST_PER_MODEL * 4);
    const glbScratchScaleSt = new Float32Array(MAX_GLB_INST_PER_MODEL * 4);

    function getOrBuildGlbGpu(name) {
      if (glbGpuCache.has(name)) return glbGpuCache.get(name);
      const bank = window.GlbModelBank;
      const modelData = bank && bank.get ? bank.get(name) : null;
      if (!modelData || !modelData.parts || !modelData.parts.length) return null;

      const bInstPos = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, bInstPos);
      gl.bufferData(gl.ARRAY_BUFFER, glbScratchPosYaw.byteLength, gl.DYNAMIC_DRAW);

      const bInstScl = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, bInstScl);
      gl.bufferData(gl.ARRAY_BUFFER, glbScratchScaleSt.byteLength, gl.DYNAMIC_DRAW);

      const gpuParts = [];
      for (const part of modelData.parts) {
        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        const bPos = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, bPos);
        gl.bufferData(gl.ARRAY_BUFFER, part.positions, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

        const bNrm = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, bNrm);
        gl.bufferData(gl.ARRAY_BUFFER, part.normals, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

        const bCol = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, bCol);
        gl.bufferData(gl.ARRAY_BUFFER, part.colors, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(2);
        gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0);

        gl.bindBuffer(gl.ARRAY_BUFFER, bInstPos);
        gl.enableVertexAttribArray(3);
        gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 0, 0);
        gl.vertexAttribDivisor(3, 1);

        gl.bindBuffer(gl.ARRAY_BUFFER, bInstScl);
        gl.enableVertexAttribArray(4);
        gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 0, 0);
        gl.vertexAttribDivisor(4, 1);

        const bUV = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, bUV);
        gl.bufferData(gl.ARRAY_BUFFER, part.uvs, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(5);
        gl.vertexAttribPointer(5, 2, gl.FLOAT, false, 0, 0);

        const bIdx = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bIdx);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, part.indices, gl.STATIC_DRAW);
        gl.bindVertexArray(null);

        let tex = null;
        if (part.image) {
          tex = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, part.image);
          gl.generateMipmap(gl.TEXTURE_2D);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, isTouchDevice ? gl.LINEAR_MIPMAP_NEAREST : gl.LINEAR_MIPMAP_LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
          gl.bindTexture(gl.TEXTURE_2D, null);
        }

        gpuParts.push({
          vao,
          tex,
          count: part.indices.length,
          type: part.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT
        });
      }

      const rec = { bInstPos, bInstScl, parts: gpuParts, height: modelData.height };
      glbGpuCache.set(name, rec);
      return rec;
    }

    function ensureGlbMapLoaded(curEnv) {
      if (!curEnv || !curEnv.glbModelNames || !curEnv.glbModelNames.length) return;
      const existing = Array.isArray(window.__pendingGlbModels) ? window.__pendingGlbModels : [];
      const merged = new Set(existing.concat(curEnv.glbModelNames));
      window.__pendingGlbModels = Array.from(merged);
      if (window.GlbModelBank && window.GlbModelBank.ensureModels) {
        window.GlbModelBank.ensureModels(curEnv.glbModelNames);
      }
    }
    ensureGlbMapLoaded(env);

    function getMapLoadingProgress() {
      let total = 0, done = 0;
      const hSlot = hdriBank[env.theme || 0];
      if (hSlot) {
        total++;
        if (hSlot.ready) done++;
      }
      const glbs = env.glbModelNames || [];
      for (let i = 0; i < glbs.length; i++) {
        total++;
        if (getOrBuildGlbGpu(glbs[i])) done++;
      }
      const needKiryu = state && (
        state.playerRole === 'kiryu' ||
        (state.gameMode !== 'showcase' && (
          state.opponentRole === 'kiryu' ||
          (state.opponentRole === 'mirror' && state.fighters && state.fighters.mirror && state.fighters.mirror.species === 'kiryu')
        ))
      );
      if (needKiryu && KiryuEngine) {
        if (!kiryuGL) tryInitKiryuGL();
        total++;
        if (kiryuGL) done++;
        if (kiryuTex) {
          for (const tk of ['albedo', 'normal', 'eyeAmber', 'eyeRed']) {
            total++;
            if (kiryuTex[tk] && kiryuTex[tk]._loaded) done++;
          }
        }
      }
      const ready = (done >= total);
      const pct = total > 0 ? Math.round((done / total) * 100) : 100;
      return { ready, done, total, pct };
    }

    function isCurrentMapAssetsReady() {
      return getMapLoadingProgress().ready;
    }

    function syncMapLoadingGate(forceShow = false) {
      if (!state || !state.mapLoading) return;
      if (state.gameMode === 'title') {
        state.mapLoading.active = false;
        state.mapLoading.timer = 0;
        state.mapLoading.settledFrames = 0;
        state.mapLoading.progress = 100;
        return;
      }
      const prog = getMapLoadingProgress();
      if (!prog.ready || forceShow) {
        state.mapLoading.active = true;
        state.mapLoading.timer = 0;
        state.mapLoading.settledFrames = 0;
        state.mapLoading.minHold = prog.ready ? 0.28 : 0.42;
        state.mapLoading.progress = prog.ready ? 92 : Math.max(8, prog.pct);
      } else {
        state.mapLoading.active = false;
        state.mapLoading.timer = 0;
        state.mapLoading.settledFrames = 4;
        state.mapLoading.progress = 100;
      }
    }

    // Alpha-Cutout Foliage Branch-Card VAO & Dynamic Position Buffer (so trees collapse cleanly when stomped!)
    const vaoFoliage = gl.createVertexArray();
    gl.bindVertexArray(vaoFoliage);
    const foliagePosBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, foliagePosBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    const foliageNrmBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, foliageNrmBuf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

    const foliageUVBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, foliageUVBuf);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);

    const foliageColBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, foliageColBuf);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 0, 0);

    const foliageIdxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, foliageIdxBuf);
    gl.bindVertexArray(null);
    let foliageIdxCount = 0;
    let foliageIdxType = gl.UNSIGNED_SHORT;

    function rebuildFoliageForEnv(curEnv) {
      const f = curEnv && curEnv.foliage;
      if (!f || !f.indices || !f.indices.length) {
        foliageIdxCount = 0;
        return;
      }
      gl.bindVertexArray(vaoFoliage);
      gl.bindBuffer(gl.ARRAY_BUFFER, foliagePosBuf);
      gl.bufferData(gl.ARRAY_BUFFER, f.positions, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, foliageNrmBuf);
      gl.bufferData(gl.ARRAY_BUFFER, f.normals, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, foliageUVBuf);
      gl.bufferData(gl.ARRAY_BUFFER, f.uvs, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, foliageColBuf);
      gl.bufferData(gl.ARRAY_BUFFER, f.colors, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, foliageIdxBuf);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, f.indices, gl.STATIC_DRAW);
      foliageIdxCount = f.indices.length;
      foliageIdxType = f.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
      gl.bindVertexArray(null);
    }
    rebuildFoliageForEnv(env);

    function loadMap(mapId) {
      const targetId = (MapsEngine && MapsEngine.MAP_META && MapsEngine.MAP_META[mapId]) ? mapId : 'ginza';
      env = buildMapEnv(targetId);
      gl.bindVertexArray(vaoEnv);
      gl.bindBuffer(gl.ARRAY_BUFFER, envPosBuf);
      gl.bufferData(gl.ARRAY_BUFFER, env.positions, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, envNrmBuf);
      gl.bufferData(gl.ARRAY_BUFFER, env.normals, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, envColBuf);
      gl.bufferData(gl.ARRAY_BUFFER, env.colors, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, envIdxBuf);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, env.indices, gl.STATIC_DRAW);
      envIdxType = env.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
      gl.bindVertexArray(null);
      rebuildWaterMeshForEnv(env);
      rebuildGrassMeshForEnv(env);
      rebuildFoliageForEnv(env);
      ensureHdriLoaded(env.theme || 0);
      ensureGlbMapLoaded(env);
      if (state) {
        state.mapId = env.mapId || targetId;
        state.mapTheme = env.theme || 0;
        syncMapLoadingGate();
      }
      return env;
    }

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

    const gzCoreCyl = buildBeamCyl(0.09, 0.17, 14, 10, 0.0);
    const gzAuraCyl = buildBeamCyl(0.24, 0.50, 16, 12, 1.0);
    const gzOverCoreCyl = buildBeamCyl(0.024, 0.064, 14, 12, 18.0);
    const gzOverAuraCyl = buildBeamCyl(0.068, 0.185, 16, 12, 19.0);
    const gzArcCore = buildBeamCyl(0.015, 0.026, 6, 22, 12.0);
    const gzArcAura = buildBeamCyl(0.036, 0.068, 8, 22, 13.0);
    // Ultra-fine razor high-voltage lightning filament for Electric Pylon shock CC!
    const elecFineCore = buildBeamCyl(0.0065, 0.009, 5, 6, 22.0);
    const elecFineHalo = buildBeamCyl(0.017, 0.023, 6, 6, 23.0);
    const leoBeamCore = buildBeamCyl(0.048, 0.095, 12, 10, 20.0);
    const leoBeamAura = buildBeamCyl(0.118, 0.240, 14, 10, 21.0);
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
      playerAutoPilot: false,
      cameraMode: opts.cameraMode || 'follow', // 'follow' | 'free' | 'cinematic'
      winner: null,
      koSlowMoTimer: 0,
      shake: 0,
      mapId: env.mapId || 'ginza',
      mapTheme: env.theme || 0,
      arcade: {
        active: false,
        playerRole: 'godzilla',
        stageIndex: 0,
        stages: [],
        startTimeMs: 0,
        elapsedSec: 0,
        stageEntryHp: 1150,
        cleared: false
      },
      battleIntro: { active: false, phase: 'none', timer: 0, titleDur: 2.35, fightDur: 1.0, fightSfxPlayed: false },
      mapLoading: { active: false, timer: 0, settledFrames: 0, minHold: 0.35, progress: 0 },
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
          hp: 1150,
          maxHp: 1150,
          stagger: 0,
          hitFlash: 0,
          timeSinceHit: 99,
          silkTrapMeter: 0,
          cocoon: { active: false, timer: 0, duration: 0 },
          shock: { active: false, timer: 0, duration: 2.0 },
          webSlow: { timer: 0, duration: 5.0 },
          anim: gzAnim
        },
        ghidorah: {
          name: '王者基多拉',
          hp: 1100,
          maxHp: 1100,
          stagger: 0,
          hitFlash: 0,
          timeSinceHit: 99,
          silkTrapMeter: 0,
          cocoon: { active: false, timer: 0, duration: 0 },
          shock: { active: false, timer: 0, duration: 2.0 },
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
          shock: { active: false, timer: 0, duration: 2.0 },
          webSlow: { timer: 0, duration: 5.0 },
          anim: mlAnim
        },
        leo: {
          name: '摩斯拉 LEO',
          hp: 600,
          maxHp: 600,
          stagger: 0,
          hitFlash: 0,
          timeSinceHit: 99,
          silkTrapMeter: 0,
          cocoon: { active: false, timer: 0, duration: 0 },
          shock: { active: false, timer: 0, duration: 2.0 },
          webSlow: { timer: 0, duration: 5.0 },
          anim: leoAnim
        },
        kiryu: {
          name: '三式機龍 MFS-3',
          hp: 980,
          maxHp: 980,
          stagger: 0,
          hitFlash: 0,
          timeSinceHit: 99,
          silkTrapMeter: 0,
          cocoon: { active: false, timer: 0, duration: 0 },
          shock: { active: false, timer: 0, duration: 2.0 },
          webSlow: { timer: 0, duration: 5.0 },
          anim: kiryuAnim
        },
        mirror: {
          name: '紅蓮異色・哥吉拉',
          species: 'godzilla',
          altSkin: 1,
          hp: 1150,
          maxHp: 1150,
          stagger: 0,
          hitFlash: 0,
          timeSinceHit: 99,
          silkTrapMeter: 0,
          cocoon: { active: false, timer: 0, duration: 0 },
          shock: { active: false, timer: 0, duration: 2.0 },
          webSlow: { timer: 0, duration: 5.0 },
          anim: mirrorAnims.godzilla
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
        pointerLocked: false,
        rocketLock: { active: false, progress: 0, targetInCone: false, beepTimer: 0 }
      },
      // Mothra Larva F-Ultimate Summoned Allied Mothra Imago (HP 240, -20% Beam Dmg Taken, Duration 20s!)
      allyImago: {
        active: false,
        ownerRole: null,
        targetRole: null,
        hp: 240,
        maxHp: 240,
        timer: 0,
        duration: 20.0,
        hitFlash: 0,
        aiTimer: 0,
        orbitSign: 1,
        anim: allyImagoAnim
      },
      // Dramatic Center-Screen Sequential Brush-Calligraphy Ultimate Move Callout Banner!
      ultBanner: {
        seq: 0,
        title: '',
        sub: '',
        accent: '#ffe27a'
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
    const activeLeoMirages = [];
    const activeLeoCounters = [];
    const activeLeoLasers = [];
    const activeKiryuRails = [];
    const activeKiryuRockets = [];
    const activeKiryuRibbons = [];
    let kiryuOralHit = [0, 3.0, 12.0];
    let kiryuAbsZeroHit = [0, 2.5, 12.0];
    let mirrorKiryuOralHit = [0, 3.0, 12.0];
    let mirrorKiryuAbsZeroHit = [0, 2.5, 12.0];
    const ALL_ROLES = ['godzilla', 'ghidorah', 'mothra', 'leo', 'kiryu'];
    const ALT_ROLE_NAME = {
      godzilla: '紅蓮異色・哥吉拉',
      ghidorah: '黑銀異色・王者基多拉',
      mothra: '赤紋異色・摩斯拉幼蟲',
      leo: '紫金異色・摩斯拉 LEO',
      kiryu: '暴走紅瞳・三式機龍'
    };
    const getSpecies = (r) => (r === 'mirror' ? state.fighters.mirror.species : r);
    const configureMirrorSpecies = (sp) => {
      const baseSp = (sp === 'ghidorah' || sp === 'mothra' || sp === 'leo' || sp === 'kiryu') && mirrorAnims[sp] ? sp : 'godzilla';
      const mf = state.fighters.mirror;
      const baseF = state.fighters[baseSp];
      mf.species = baseSp;
      mf.anim = mirrorAnims[baseSp];
      mf.name = ALT_ROLE_NAME[baseSp] || ('異色・' + baseF.name);
      mf.maxHp = baseF.maxHp;
      mf.hp = baseF.maxHp;
      return mf;
    };
    const isValidRole = (r) => r === 'godzilla' || r === 'ghidorah' || (r === 'mothra' && !!mlAnim) || (r === 'leo' && !!leoAnim) || (r === 'kiryu' && !!kiryuAnim);
    const isValidOppRole = (r) => isValidRole(r) || (r === 'mirror' && !!state.fighters.mirror.anim);
    let lastAutoOpponent = null;
    const randomOpponentFor = (r) => {
      const pool = ALL_ROLES.filter((k) => k !== r && isValidRole(k));
      if (!pool.length) return r === 'godzilla' ? 'ghidorah' : 'godzilla';
      // Prefer not repeating the exact same auto-matched opponent twice in a row!
      const fresh = pool.length > 1 && lastAutoOpponent ? pool.filter((k) => k !== lastAutoOpponent) : pool;
      const pick = fresh[Math.floor(Math.random() * fresh.length)];
      lastAutoOpponent = pick;
      return pick;
    };
    const defaultOpponentFor = randomOpponentFor;
    const getActiveRoles = () => (state.gameMode === 'showcase' ? [state.playerRole] : [state.playerRole, state.opponentRole]);
    const isRoleActive = (r) => r === state.playerRole || (state.gameMode !== 'showcase' && r === state.opponentRole);
    const getFoeKey = (r) => (r === state.playerRole ? state.opponentRole : state.playerRole);
    const getTargetCenter = (roleKey) => {
      const sp = getSpecies(roleKey);
      const a = state.fighters[roleKey].anim;
      const h = sp === 'mothra' ? 0.65 : (sp === 'leo' ? 0.15 : (sp === 'ghidorah' ? 1.90 : (sp === 'kiryu' ? 2.05 : 1.85)));
      return [a.pos[0], a.pos[1] + h, a.pos[2]];
    };
    const getTargetRadius = (roleKey) => {
      const sp = getSpecies(roleKey);
      return sp === 'mothra' ? 1.55 : (sp === 'leo' ? 1.80 : (sp === 'ghidorah' ? 1.90 : 1.85));
    };

    const cancelActiveAttacks = (roleKey) => {
      const sp = getSpecies(roleKey);
      const a = state.fighters[roleKey].anim;
      if (!a) return;
      if (sp === 'leo') {
        a.crossLaser.state = 'idle'; a.crossLaser.beamPower = 0;
        a.excelDash.active = false; a.mirage.active = false; a.mirror.active = false;
        return;
      }
      if (sp === 'godzilla') {
        a.breath.state = 'idle'; a.breath.beamPower = 0;
        a.bite.active = false; a.dash.active = false; a.guard.active = false; a.roar.active = false;
        a.tailWhip.active = false; a.tailWhip.spinAngle = 0;
      } else if (sp === 'ghidorah') {
        a.beam.state = 'idle'; a.beam.beamPower = 0;
        a.bite.active = false; a.pounceDash.active = false; a.evade.active = false; a.roar.active = false;
        a.gravWave.active = false; a.gravWave.phase = 'idle'; a.gravWave.beamPower = 0; a.gravWave.vortexPower = 0;
      } else if (sp === 'mothra') {
        a.silk.state = 'idle'; a.silk.beamPower = 0;
        a.ram.active = false; a.webShot.active = false; a.silkArmor.active = false; a.roar.active = false;
      }
    };

    const isRoleInvulnerable = (rk) => {
      const f = state.fighters[rk];
      return !!(f && f.anim && getSpecies(rk) === 'ghidorah' && typeof f.anim.isInvulnerable === 'function' && f.anim.isInvulnerable());
    };
    const isRoleGuarding = (rk) => {
      const f = state.fighters[rk];
      return !!(f && f.anim && getSpecies(rk) === 'godzilla' && typeof f.anim.isGuarding === 'function' && f.anim.isGuarding());
    };

    const triggerCocoon = (targetKey, durSec) => {
      const f = state.fighters[targetKey];
      if (!f || !f.anim || (f.anim.down && f.anim.down.active && f.anim.down.fatal)) return;
      if (isRoleInvulnerable(targetKey)) return;
      if (isRoleGuarding(targetKey)) {
        audio.playGuardClang(true);
        return;
      }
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
      // Mothra Larva builds Ultimate Energy (+26%) whenever she successfully wraps a foe in a 3D Silk Cocoon!
      const cFoeKey = getFoeKey(targetKey);
      const cFoeAnim = state.fighters[cFoeKey] ? state.fighters[cFoeKey].anim : null;
      if (getSpecies(cFoeKey) === 'mothra' && cFoeAnim && cFoeAnim.addUltEnergy && !state.allyImago.active) {
        cFoeAnim.addUltEnergy(26);
      }
    };

    const dismissAllyImago = (wasKilled) => {
      const al = state.allyImago;
      if (!al || !al.active) return;
      al.active = false;
      if (al.anim) {
        const p = [al.anim.pos[0], al.anim.pos[1] + 0.3, al.anim.pos[2]];
        spawnShockRing(p, wasKilled ? [1.0, 0.65, 0.25] : [0.55, 1.0, 0.78], wasKilled ? 4.4 : 3.4, 0.42);
        spawnPuff(p, wasKilled ? 26 : 18, {
          kind: 'spark', speed: wasKilled ? 8.5 : 5.0, upSpeed: 4.5, spread: 1.4, gravity: 3.5,
          size0: 0.24, size1: 0.05,
          color: wasKilled ? [1.35, 0.78, 0.24, 1.0] : [0.58, 1.35, 0.85, 1.0],
          life: 0.68
        });
        if (wasKilled) audio.playExplosion(0.58);
      }
      al.ownerRole = null;
      al.targetRole = null;
      al.timer = 0;
    };

    const damageAllyImago = (dmg, hitPos, sparkCol, isBeam) => {
      const al = state.allyImago;
      if (!al || !al.active || state.gameMode === 'showcase' || dmg <= 0) return false;
      const effDmg = isBeam ? dmg * 0.80 : dmg;
      al.hp = Math.max(0, al.hp - effDmg);
      al.hitFlash = 1.0;
      if (al.ownerRole !== state.playerRole) state.aim.hitMarker = 1.0;
      const hpPt = hitPos || [al.anim.pos[0], al.anim.pos[1] + 0.25, al.anim.pos[2]];
      if (Math.random() < 0.45 || dmg >= 18) {
        spawnPuff(hpPt, 8, {
          kind: 'spark', speed: 6.2, upSpeed: 3.5, gravity: 9.0,
          size0: 0.18, size1: 0.04, color: sparkCol || [1.0, 0.88, 0.42, 1.0], life: 0.36
        });
      }
      if (al.hp <= 0) {
        dismissAllyImago(true);
      }
      return true;
    };

    const triggerUltCallout = (title, sub, accent) => {
      if (!state.ultBanner) return;
      state.ultBanner.seq++;
      state.ultBanner.title = title || '';
      state.ultBanner.sub = sub || '';
      state.ultBanner.accent = accent || '#ffe27a';
      if (typeof opts.onUltCallout === 'function') {
        opts.onUltCallout(state.ultBanner.title, state.ultBanner.sub, state.ultBanner.accent);
      }
    };

    const triggerLarvaSummon = (ownerKey, forceAllow) => {
      const al = state.allyImago;
      if (!al || !al.anim || al.active) return false;
      const ownerF = state.fighters[ownerKey];
      if (!ownerF || !ownerF.anim || getSpecies(ownerKey) !== 'mothra') return false;
      const mAnim = ownerF.anim;
      if (!forceAllow && (!mAnim.summonUlt || mAnim.summonUlt.ultEnergy < mAnim.summonUlt.maxUltEnergy)) return false;
      if (mAnim.down && mAnim.down.active) return false;

      if (mAnim.summonUlt && state.gameMode !== 'showcase') mAnim.summonUlt.ultEnergy = 0;
      const targetKey = (state.gameMode === 'showcase') ? null : getFoeKey(ownerKey);
      const tAnim = (targetKey && state.fighters[targetKey]) ? state.fighters[targetKey].anim : null;

      al.anim.revive();
      al.anim.worldScale = 0.82;
      const sy = mAnim.yaw;
      // Swoop in forward-side toward the enemy so the full Summoned Guardian Imago appears squarely in frame!
      const sx = mAnim.pos[0] + Math.sin(sy) * 4.8 + Math.cos(sy) * 2.4;
      const sz = mAnim.pos[2] + Math.cos(sy) * 4.8 - Math.sin(sy) * 2.4;
      const gY = env.getGroundHeight ? env.getGroundHeight(sx, sz) : 0.0;
      al.anim.groundY = gY;
      al.anim.pos = [clamp(sx, -34, 34), gY + (state.gameMode === 'showcase' ? 2.2 : 2.35), clamp(sz, -34, 34)];
      al.anim.yaw = tAnim
        ? Math.atan2(tAnim.pos[0] - al.anim.pos[0], tAnim.pos[2] - al.anim.pos[2])
        : sy;
      al.anim.targetYaw = al.anim.yaw;
      al.anim.flight.energy = al.anim.flight.maxEnergy;

      al.active = true;
      al.ownerRole = ownerKey;
      al.targetRole = targetKey;
      al.hp = al.maxHp;
      al.timer = 0;
      al.duration = (state.gameMode === 'showcase') ? 14.0 : 20.0;
      al.hitFlash = 0;
      al.aiTimer = 0.35;
      al.orbitSign = Math.random() < 0.5 ? 1 : -1;

      audio.playGravityField();
      audio.playRoar('mothra');
      state.shake = Math.max(state.shake, 0.34);
      triggerUltCallout('聖蛾降臨援護', 'GUARDIAN IMAGO SUMMON', '#68f5b2');
      const burstPos = [al.anim.pos[0], al.anim.pos[1] + 0.2, al.anim.pos[2]];
      spawnShockRing(burstPos, [0.55, 1.0, 0.78], 5.6, 0.45);
      spawnImpactFlare(burstPos, [0.85, 1.0, 0.65], 1.6, 4.4, 0.32);
      spawnPuff(burstPos, 28, {
        kind: 'spark', speed: 7.4, upSpeed: 4.2, spread: 1.5, gravity: 2.2,
        size0: 0.22, size1: 0.05, color: [0.65, 1.45, 0.85, 1.0], life: 0.75
      });
      return true;
    };

    const triggerShock = (targetKey, durSec) => {
      const f = state.fighters[targetKey];
      if (!f || !f.anim || (f.anim.down && f.anim.down.active && f.anim.down.fatal)) return false;
      if (targetKey === 'ghidorah' && typeof kgAnim.isInvulnerable === 'function' && kgAnim.isInvulnerable()) return false;
      if (targetKey === 'godzilla' && typeof gzAnim.isGuarding === 'function' && gzAnim.isGuarding()) {
        audio.playGuardClang(true);
        return false;
      }
      cancelActiveAttacks(targetKey);
      f.shock.active = true;
      f.shock.duration = durSec || 2.0;
      f.shock.timer = durSec || 2.0;
      const ctr = getTargetCenter(targetKey);
      spawnShockRing(ctr, [0.42, 0.92, 1.0], 3.8, 0.34);
      spawnPuff(ctr, 20, {
        kind: 'spark', speed: 8.5, upSpeed: 5.5, spread: 1.1, gravity: 8.0, bounce: 0.35,
        size0: 0.22, size1: 0.06, color: [0.55, 0.95, 1.5, 1.0], life: 0.55
      });
      return true;
    };

    const applySilkHit = (targetKey, hitPos, dir) => {
      const f = state.fighters[targetKey];
      if (!f || !f.anim) return;
      // Low damage (20), accumulates +20% 受困值 per hit, and rolls random trigger check against total 受困值!
      applyDamage(targetKey, 20, 8, hitPos, dir, [0.92, 0.95, 1.0]);
      if (targetKey === 'ghidorah' && typeof kgAnim.isInvulnerable === 'function' && kgAnim.isInvulnerable()) return;
      if (targetKey === 'godzilla' && typeof gzAnim.isGuarding === 'function' && gzAnim.isGuarding()) return;
      if (f.cocoon.active || (f.anim.down && f.anim.down.active && f.anim.down.fatal)) return;
      f.silkTrapMeter = Math.min(100, (f.silkTrapMeter || 0) + 20);
      if (Math.random() * 100 < f.silkTrapMeter) {
        // Fixed 3.0s Cocoon duration (preserves exciting lucky RNG rolls without 5s over-lockdown!)
        triggerCocoon(targetKey, 3.0);
      }
    };

    const applyWebSlow = (targetKey, hitPos, dir) => {
      const f = state.fighters[targetKey];
      if (!f || !f.anim) return;
      // Q Skill: Low damage (15) + 50% Movement Slow for 5.0 seconds (ignored by Godzilla E Guard Super-Armor!)
      applyDamage(targetKey, 15, 10, hitPos, dir, [0.94, 0.97, 1.0]);
      if (targetKey === 'ghidorah' && typeof kgAnim.isInvulnerable === 'function' && kgAnim.isInvulnerable()) return;
      if (targetKey === 'godzilla' && typeof gzAnim.isGuarding === 'function' && gzAnim.isGuarding()) {
        audio.playGuardClang(true);
        return;
      }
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
        if (p.kind === 'petal') {
          const ph = p.age * 2.6 + (p.seed || 0) * 6.283;
          p.pos[0] += Math.sin(ph) * 0.65 * dt;
          p.pos[2] += Math.cos(ph * 0.85) * 0.55 * dt;
        }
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
            if (!env.isWaterAt(d.pos[0], d.pos[2]) && Math.random() < 0.45) {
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
        b.fallT = 0;
        b.fallDone = false;
        b.fallImpactEmitted = false;
        if (b.isGlb && b.glbRef) { b.glbRef.collapseScale = 1.0; b.glbRef.heat = 0.0; }
        b.h = b.maxH;
        b.heatBlue = 0;
        b.heatGold = 0;
        for (let v = 0; v < b.vertCount; v++) {
          const i3 = (b.startVert + v) * 3;
          if (b.origPos) {
            env.positions[i3]     = b.origPos[v * 3];
            env.positions[i3 + 1] = b.origPos[v * 3 + 1];
            env.positions[i3 + 2] = b.origPos[v * 3 + 2];
          } else {
            env.positions[i3 + 1] = b.origY[v];
          }
          env.colors[(b.startVert + v) * 4]     = b.origCol[v * 4];
          env.colors[(b.startVert + v) * 4 + 1] = b.origCol[v * 4 + 1];
          env.colors[(b.startVert + v) * 4 + 2] = b.origCol[v * 4 + 2];
          env.colors[(b.startVert + v) * 4 + 3] = b.origCol[v * 4 + 3];
        }
        if (env.foliage && b.fVertCount && b.fOrigY) {
          for (let v = 0; v < b.fVertCount; v++) {
            const i3 = (b.fStartVert + v) * 3;
            if (b.fOrigPos) {
              env.foliage.positions[i3]     = b.fOrigPos[v * 3];
              env.foliage.positions[i3 + 1] = b.fOrigPos[v * 3 + 1];
              env.foliage.positions[i3 + 2] = b.fOrigPos[v * 3 + 2];
            } else {
              env.foliage.positions[i3 + 1] = b.fOrigY[v];
            }
          }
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
      if (env.foliage && foliageIdxCount > 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, foliagePosBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, env.foliage.positions);
      }
    }

    function raySurfaceHit(ro, rd, maxDist) {
      if (rd[1] >= -0.004) return null;
      const tLand = (0.02 - ro[1]) / rd[1];
      if (tLand > 0.2 && tLand < maxDist) {
        const lx = ro[0] + rd[0] * tLand;
        const lz = ro[2] + rd[2] * tLand;
        if (!env.isWaterAt(lx, lz)) {
          return { t: tLand, kind: 'ground', normal: [0, 1, 0] };
        }
      }
      const tSea = (waterSurfaceY - ro[1]) / rd[1];
      if (tSea > 0.2 && tSea < maxDist) {
        const sx = ro[0] + rd[0] * tSea;
        const sz = ro[2] + rd[2] * tSea;
        if (env.isWaterAt(sx, sz)) {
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
      },
      kiryu: {
        hero:    { yaw: 0.48, pitch: 0.10, dist: 7.4,  off: [0.0, 2.05, 0.15] },
        head:    { yaw: 0.42, pitch: 0.04, dist: 2.85, off: [0.0, 3.45, 0.45] },
        side:    { yaw: 1.48, pitch: 0.08, dist: 6.8,  off: [0.0, 2.10, 0.0] },
        special: { yaw: 0.18, pitch: 0.05, dist: 3.65, off: [0.0, 2.65, 0.35] },
        tail:    { yaw: 2.45, pitch: 0.14, dist: 7.2,  off: [0.0, 1.50, -1.25] }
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
      if (f.shock) { f.shock.active = false; f.shock.timer = 0; f.shock.duration = 2.0; }
      f.webSlow.timer = 0;
      f.anim.revive();
      f.anim.groundY = 0;
      f.anim.waterDepth = 0;
    }

    function resetShowcasePose(newRole) {
      if (newRole && isValidRole(newRole)) state.playerRole = newRole;
      if (state.opponentRole === state.playerRole) state.opponentRole = defaultOpponentFor(state.playerRole);
      state.winner = null;
      state.koSlowMoTimer = 0;
      state.shake = 0;
      particles.length = 0;
      debrisShards.length = 0;
      activeWebs.length = 0;
      activeLeoMirages.length = 0;
      activeLeoCounters.length = 0;
      activeLeoLasers.length = 0;
      activeKiryuRails.length = 0;
      activeKiryuRockets.length = 0;
      activeKiryuRibbons.length = 0;
      state.allyImago.active = false;
      state.allyImago.ownerRole = null;
      state.allyImago.targetRole = null;
      state.allyImago.hp = state.allyImago.maxHp;
      state.allyImago.timer = 0;
      state.showcase.demoWalk = false;

      for (const k of ALL_ROLES) {
        if (!state.fighters[k] || !state.fighters[k].anim) continue;
        resetFighterCommon(k);
        const a = state.fighters[k].anim;
        a.pos = [SHOWCASE_ORIGIN[0], k === 'leo' ? 1.75 : 0, SHOWCASE_ORIGIN[2]];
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
      if (!userToggledCrosshair) state.showCrosshair = (state.playerRole === 'kiryu');
      if (state.aim && state.aim.rocketLock) {
        state.aim.rocketLock.active = false;
        state.aim.rocketLock.progress = 0;
        state.aim.rocketLock.targetInCone = false;
      }
      if (newOpponent === 'auto') {
        state.autoOpponent = true;
        state.opponentRole = randomOpponentFor(state.playerRole);
      } else if (newOpponent === 'mirror') {
        state.autoOpponent = false;
        configureMirrorSpecies(state.playerRole);
        state.opponentRole = 'mirror';
      } else if (newOpponent && isValidOppRole(newOpponent) && newOpponent !== state.playerRole) {
        state.autoOpponent = false;
        state.opponentRole = newOpponent;
      } else if (state.autoOpponent || state.opponentRole === state.playerRole || !isValidOppRole(state.opponentRole)) {
        state.opponentRole = randomOpponentFor(state.playerRole);
      }
      if (state.gameMode === 'showcase') {
        resetShowcasePose(state.playerRole);
        return;
      }
      state.winner = null;
      state.koSlowMoTimer = 0;
      state.shake = 0;
      particles.length = 0;
      debrisShards.length = 0;
      activeWebs.length = 0;
      activeLeoMirages.length = 0;
      activeLeoCounters.length = 0;
      activeLeoLasers.length = 0;
      activeKiryuRails.length = 0;
      activeKiryuRockets.length = 0;
      activeKiryuRibbons.length = 0;
      state.allyImago.active = false;
      state.allyImago.ownerRole = null;
      state.allyImago.targetRole = null;
      state.allyImago.hp = state.allyImago.maxHp;
      state.allyImago.timer = 0;

      for (const k of [...ALL_ROLES, 'mirror']) {
        if (state.fighters[k] && state.fighters[k].anim) resetFighterCommon(k);
      }

      // Spawn Player & Opponent on the active map's open spawn coordinates (resting cleanly on hilly terrain!)
      const pAnim = state.fighters[state.playerRole].anim;
      const oAnim = state.fighters[state.opponentRole].anim;
      const pSp = getSpecies(state.playerRole);
      const oSp = getSpecies(state.opponentRole);
      const spA = env.spawnA || [-3.2, 0, -2.5];
      const spB = env.spawnB || [3.6, 0, 8.2];
      const gA = env.getGroundHeight ? env.getGroundHeight(spA[0], spA[2]) : 0.0;
      const gB = env.getGroundHeight ? env.getGroundHeight(spB[0], spB[2]) : 0.0;
      pAnim.groundY = gA;
      oAnim.groundY = gB;
      pAnim.pos = [spA[0], gA + (pSp === 'leo' ? 1.75 : 0), spA[2]];
      oAnim.pos = [spB[0], gB + (oSp === 'leo' ? 1.75 : 0), spB[2]];
      const yawToOpp = Math.atan2(spB[0] - spA[0], spB[2] - spA[2]);
      pAnim.yaw = pAnim.targetYaw = yawToOpp;
      oAnim.yaw = oAnim.targetYaw = yawToOpp + Math.PI;
      if (leoAnim && state.gameMode === 'training') leoAnim.shineStrike.ultEnergy = 100;
      if (mlAnim && state.gameMode === 'training') mlAnim.summonUlt.ultEnergy = 100;
      if (kiryuAnim) kiryuAnim.absZero.ultEnergy = (state.gameMode === 'training') ? 100 : 10;
      if (mirrorAnims.kiryu) mirrorAnims.kiryu.absZero.ultEnergy = 10;
      kgAnim.wingsSpread = (state.playerRole === 'ghidorah');
      if (mirrorAnims.ghidorah) mirrorAnims.ghidorah.wingsSpread = false;

      resetBuildings();
      // Pre-seed delicate fine-scale blurred pink sakura petals across Osaka Castle!
      if ((env.theme || 0) === 2) {
        const seedCnt = isTouchDevice ? 18 : 34;
        for (let pi = 0; pi < seedCnt; pi++) {
          const pSz = 0.052 + Math.random() * 0.036;
          const px = pAnim.pos[0] + (Math.random() - 0.5) * 24.0;
          const pz = pAnim.pos[2] + (Math.random() - 0.5) * 24.0;
          const py = (env.getGroundHeight ? env.getGroundHeight(px, pz) : 0.0) + 0.6 + Math.random() * 5.2;
          pushParticle({
            kind: 'petal',
            pos: [px, py, pz],
            vel: [0.55 + Math.random() * 0.60, -0.34 - Math.random() * 0.22, -0.25 + Math.random() * 0.55],
            gravity: 0.02, drag: 0.18, bounce: 0,
            rot: Math.random() * 6.283, rotSpd: (Math.random() < 0.5 ? -1 : 1) * (1.8 + Math.random() * 2.2), seed: Math.random(),
            size0: pSz, size1: pSz * 1.10,
            color: [1.0, 0.78 + Math.random() * 0.12, 0.86 + Math.random() * 0.10, 0.84],
            age: Math.random() * 2.0, life: 3.8 + Math.random() * 1.8
          });
        }
      }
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
      curDist: 10.8,
      target: [0, 2.2, 2.5]
    };

    function getPlayerBreathMode() {
      if (state.playerRole === 'godzilla') {
        const s = gzAnim.breath.state;
        return s === 'firing' ? 'firing' : s === 'charging' ? 'charging' : 'normal';
      } else if (state.playerRole === 'ghidorah') {
        const s = kgAnim.beam.state;
        return s === 'firing' ? 'firing' : s === 'charging' ? 'charging' : 'normal';
      } else if (state.playerRole === 'leo' && leoAnim) {
        const s = leoAnim.crossLaser.state;
        return s === 'firing' ? 'firing' : s === 'charging' ? 'charging' : 'normal';
      } else if (state.playerRole === 'kiryu' && kiryuAnim) {
        if (kiryuAnim.absZero.firingPower > 0.1 || kiryuAnim.oralMaser.state === 'firing') return 'firing';
        if (kiryuAnim.absZero.chargePower > 0.1 || kiryuAnim.oralMaser.state === 'charging') return 'charging';
        return 'normal';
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
      cam.dist = state.playerRole === 'ghidorah' ? 11.8 : (state.playerRole === 'kiryu' ? 11.4 : (state.playerRole === 'mothra' ? 9.2 : 10.2));
      cam.curDist = cam.dist;
      cam.target = [pAnim.pos[0], pAnim.pos[1] + (state.playerRole === 'mothra' ? 1.35 : (state.playerRole === 'kiryu' ? 2.75 : 2.2)), pAnim.pos[2]];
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

    let touchJumpHeld = false;
    function setTouchJumpHeld(flag) { touchJumpHeld = !!flag; }
    let touchRocketHeld = false;
    function setTouchRocketHeld(flag) { touchRocketHeld = !!flag; }
    let userToggledCrosshair = false;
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
      hoverTrack.edgeTurn = 0;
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
        if (state.winner) {
          if (state.koSlowMoTimer <= 0 && state.paused) {
            setPaused(false);
          }
          return;
        }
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
        } else if (state.playerRole === 'leo' || state.playerRole === 'mothra' || state.playerRole === 'kiryu') {
          triggerPlayerSkillF();
        }
      } else if (e.code === 'Tab' && (state.gameMode === 'training' || state.gameMode === 'showcase')) {
        e.preventDefault();
        const avail = ALL_ROLES.filter(isValidRole);
        const curIdx = avail.indexOf(state.playerRole);
        setPlayerRole(avail[(curIdx + 1) % avail.length]);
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
        // Disabled in Arcade Mode so pressing R next to E never accidentally wipes a stage run!
        if (!(state.arcade && state.arcade.active)) resetMatch();
      }
    });
    window.addEventListener('keyup', (e) => { keys[e.code] = false; });

    // Damped Mouse-Follow Look (Battle/Training) AND Free 360° Studio Orbit + Pan (Showcase Mode!)
    let hoverTrack = { hasPrev: false, x: 0, y: 0, edgeTurn: 0 };
    let showcaseDrag = { active: false, button: 0, x: 0, y: 0 };

    document.addEventListener('pointerlockchange', () => {
      const wasLocked = state.aim.pointerLocked;
      state.aim.pointerLocked = (document.pointerLockElement === canvas);
      hoverTrack.hasPrev = false;
      hoverTrack.edgeTurn = 0;
      // In browsers where ESC exits pointer lock and consumes the keydown, automatically pop open the Pause Menu!
      if (wasLocked && !state.aim.pointerLocked && state.gameMode !== 'title' && !state.paused && !suppressUnlockPause && !state.winner) {
        setPaused(true);
      }
    });

    const applyMouseLookDelta = (dx, dy) => {
      if (state.gameMode === 'title' || state.gameMode === 'showcase' || state.paused) return;
      manualLookTimer = 1.25;
      if (state.cameraMode !== 'follow') {
        cam.yaw = cam.wantYaw = cam.yaw - dx * 0.0055;
        cam.pitch = cam.wantPitch = clamp(cam.pitch + dy * 0.0045, -0.36, 1.12);
        return;
      }
      const bMode = getPlayerBreathMode();
      const sensMult = bMode === 'firing' ? 0.55 : bMode === 'charging' ? 0.78 : 1.0;
      const maxLead = bMode === 'firing' ? 0.65 : 1.45;

      cam.wantYaw -= dx * 0.0044 * sensMult;
      const yawLead = Math.atan2(Math.sin(cam.wantYaw - cam.yaw), Math.cos(cam.wantYaw - cam.yaw));
      cam.wantYaw = cam.yaw + clamp(yawLead, -maxLead, maxLead);

      cam.wantPitch = clamp(cam.wantPitch + dy * 0.0036 * sensMult, -0.34, 1.06);
    };

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mouseout', (e) => { if (!e.relatedTarget) { hoverTrack.hasPrev = false; hoverTrack.edgeTurn = 0; } });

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

      const resultMenuOpen = !!(state.winner && !(state.koSlowMoTimer > 0));
      if (resultMenuOpen || (state.mapLoading && state.mapLoading.active)) {
        hoverTrack.edgeTurn = 0;
        hoverTrack.hasPrev = false;
        return;
      }
      if (document.pointerLockElement === canvas) {
        hoverTrack.edgeTurn = 0;
        applyMouseLookDelta(e.movementX || 0, e.movementY || 0);
      } else if (state.gameMode !== 'title' && !state.paused) {
        // Track cursor across the entire viewport (never freezes over HUD!) + smooth edge-turn so unlocked mouse rotates full 360°!
        const w = window.innerWidth || canvas.clientWidth || 1280;
        const edgeMargin = 52;
        if (e.clientX < edgeMargin) hoverTrack.edgeTurn = (edgeMargin - e.clientX) / edgeMargin;
        else if (e.clientX > w - edgeMargin) hoverTrack.edgeTurn = -(e.clientX - (w - edgeMargin)) / edgeMargin;
        else hoverTrack.edgeTurn = 0;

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
      if (gzAnim.dash) gzAnim.dash.cooldownLeft = 0;
      gzAnim.guard.cooldownLeft = 0;
      gzAnim.tailWhip.cooldownLeft = 0;
      gzAnim.overheatCooldownLeft = 0;
      kgAnim.beam.cooldownLeft = 0;
      kgAnim.bite.cooldownLeft = 0;
      kgAnim.flight.cooldownLeft = 0;
      if (kgAnim.pounceDash) kgAnim.pounceDash.cooldownLeft = 0;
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
      if (leoAnim) {
        leoAnim.excelDash.cooldownLeft = 0;
        leoAnim.crossLaser.cooldownLeft = 0;
        leoAnim.mirage.cooldownLeft = 0;
        leoAnim.mirror.cooldownLeft = 0;
        leoAnim.flight.energy = leoAnim.flight.maxEnergy;
        leoAnim.shineStrike.ultEnergy = leoAnim.shineStrike.maxUltEnergy;
      }
      if (kiryuAnim) {
        kiryuAnim.slash.cooldownLeft = 0;
        kiryuAnim.oralMaser.cooldownLeft = 0;
        kiryuAnim.railgun.cooldownLeft = 0;
        kiryuAnim.rockets.cooldownLeft = 0;
        kiryuAnim.jump.cooldownLeft = 0;
        if (kiryuAnim.dash) kiryuAnim.dash.cooldownLeft = 0;
        kiryuAnim.thruster.fuel = kiryuAnim.thruster.maxFuel;
        kiryuAnim.absZero.cooldownLeft = 0;
        kiryuAnim.absZero.ultEnergy = kiryuAnim.absZero.maxUltEnergy;
      }
    }

    // ======================== Player Actions ========================
    function isPlayerCocooned() {
      const f = state.fighters[state.playerRole];
      return !!(f && ((f.cocoon && f.cocoon.active) || (f.shock && f.shock.active)));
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
      } else if (state.playerRole === 'leo' && leoAnim) {
        if (leoAnim.triggerExcelDash()) {
          if (state.cameraMode === 'follow') leoAnim.yaw = cam.yaw + Math.PI;
          audio.playEvadeWhoosh();
          audio.playMothraWingFlap();
          return true;
        }
      } else if (state.playerRole === 'kiryu' && kiryuAnim) {
        if (kiryuAnim.triggerSlash()) {
          if (state.cameraMode === 'follow') kiryuAnim.yaw = cam.yaw + Math.PI;
          audio.playEvadeWhoosh();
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
      } else if (state.playerRole === 'leo' && leoAnim) {
        if (state.gameMode === 'showcase' && leoAnim.crossLaser.state === 'cooling') {
          leoAnim.crossLaser.state = 'idle';
          leoAnim.crossLaser.timer = 0;
        }
        if (leoAnim.triggerCrossLaser()) {
          if (state.cameraMode === 'follow') leoAnim.yaw = cam.yaw + Math.PI;
          audio.playCrossLaser();
          return true;
        }
      } else if (state.playerRole === 'kiryu' && kiryuAnim) {
        if (kiryuAnim.triggerRailgun()) {
          if (state.cameraMode === 'follow') kiryuAnim.yaw = cam.yaw + Math.PI;
          if (!audio.playClip('kiryu_railgun', 0.85, 0.98 + Math.random() * 0.05, { maxDur: 1.05, fadeOut: 0.12 })) {
            audio.playCrossLaser();
          }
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
          audio.playStomp(1.0, state.gameMode !== 'showcase' && env.isWaterAt(gzAnim.pos[0], gzAnim.pos[2]));
          audio.playEvadeWhoosh();
          spawnPuff([gzAnim.pos[0], (gzAnim.groundY || 0) + 0.10, gzAnim.pos[2]], 10, {
            speed: 3.0, upSpeed: 1.1, spread: 1.0, gravity: 1.5,
            size0: 0.45, size1: 1.75, color: [0.34, 0.33, 0.30, 0.44], life: 0.72
          });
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
          else if (res.mode === 'dash') {
            audio.playStomp(0.92, state.gameMode !== 'showcase' && env.isWaterAt(kgAnim.pos[0], kgAnim.pos[2]));
            audio.playEvadeWhoosh();
            spawnPuff([kgAnim.pos[0], (kgAnim.groundY || 0) + 0.10, kgAnim.pos[2]], 9, {
              speed: 3.4, upSpeed: 1.0, spread: 1.1, gravity: 1.4,
              size0: 0.45, size1: 1.85, color: [0.36, 0.34, 0.30, 0.42], life: 0.68
            });
          } else {
            audio.playStomp(0.85, state.gameMode !== 'showcase' && env.isWaterAt(kgAnim.pos[0], kgAnim.pos[2]));
          }
          return true;
        }
      } else if (state.playerRole === 'leo' && leoAnim) {
        if (leoAnim.triggerFlap()) {
          if (state.gameMode === 'showcase') leoAnim.flight.energy = leoAnim.flight.maxEnergy;
          audio.playMothraWingFlap();
          return true;
        }
      } else if (state.playerRole === 'kiryu' && kiryuAnim) {
        const fwdYaw = (state.cameraMode === 'follow') ? (cam.yaw + Math.PI) : kiryuAnim.yaw;
        let dx = Math.sin(fwdYaw), dz = Math.cos(fwdYaw);
        const kF = (keys['KeyW'] || keys['ArrowUp'] ? 1 : 0) - (keys['KeyS'] || keys['ArrowDown'] ? 1 : 0) + (touchMove.fwd || 0);
        const kR = (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0) - (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0) + (touchMove.right || 0);
        if (Math.hypot(kF, kR) > 0.15) {
          const cFwdX = Math.sin(fwdYaw), cFwdZ = Math.cos(fwdYaw);
          const cRgtX = -Math.cos(fwdYaw), cRgtZ = Math.sin(fwdYaw);
          dx = cFwdX * kF + cRgtX * kR;
          dz = cFwdZ * kF + cRgtZ * kR;
        }
        if (kiryuAnim.triggerJump(dx, dz)) {
          audio.playStomp(0.95, state.gameMode !== 'showcase' && env.isWaterAt(kiryuAnim.pos[0], kiryuAnim.pos[2]));
          audio.playEvadeWhoosh();
          spawnShockRing([kiryuAnim.pos[0], kiryuAnim.pos[1] + 1.4, kiryuAnim.pos[2]], [0.55, 0.94, 1.0], 2.5, 0.24);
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

    let kiryuLastSpaceTapMs = 0;
    let evadeAltSign = 1;
    function triggerPlayerSkillE() {
      if (state.winner || state.battleIntro.active || isPlayerCocooned()) return false;
      audio.ensure();
      enforceShowcaseZeroCooldowns();
      if (state.playerRole === 'godzilla') {
        if (gzAnim.triggerGuard()) {
          audio.playStomp(1.05, env.isWaterAt(gzAnim.pos[0], gzAnim.pos[2]));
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
      } else if (state.playerRole === 'leo' && leoAnim) {
        // Mothra Leo E: 反光鱗粉鏡壁 (-70% dmg + Beam Reflect Counter!)
        if (leoAnim.triggerMirror()) {
          audio.playGravityField();
          spawnShockRing([leoAnim.pos[0], leoAnim.pos[1], leoAnim.pos[2]], [0.55, 1.0, 0.85], 3.4, 0.36);
          return true;
        }
      } else if (state.playerRole === 'kiryu' && kiryuAnim) {
        // Kiryu E: 99式2連裝鎂射砲 (Oral Twin Lightning Maser + Reactor Energy Charge!)
        if (state.gameMode === 'showcase' && kiryuAnim.oralMaser.state === 'cooling') {
          kiryuAnim.oralMaser.state = 'idle';
          kiryuAnim.oralMaser.timer = 0;
        }
        if (kiryuAnim.triggerOralMaser()) {
          if (state.cameraMode === 'follow') kiryuAnim.yaw = cam.yaw + Math.PI;
          audio.playGravityBeams(kiryuAnim.oralMaser.chargeDur, kiryuAnim.oralMaser.fireDur);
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
      const baseY = env.getGroundHeight ? env.getGroundHeight(center[0], center[2]) : 0.0;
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
      } else if (state.playerRole === 'leo' && leoAnim) {
        // Mothra Leo Q: 蜃樓幻影 (56 tiny swarming exploding mini-moths!)
        if (leoAnim.triggerMirage()) {
          if (state.cameraMode === 'follow') leoAnim.yaw = cam.yaw + Math.PI;
          audio.playEvadeWhoosh();
          audio.playMothraWingFlap();
          return true;
        }
      } else if (state.playerRole === 'kiryu' && kiryuAnim) {
        // Kiryu Q: 肩部雙聯裝火箭砲 (1.2s rapid 3L+3R sleek gunmetal rockets!)
        if (kiryuAnim.triggerRockets()) {
          if (state.cameraMode === 'follow') kiryuAnim.yaw = cam.yaw + Math.PI;
          audio.playEvadeWhoosh();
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

    function triggerPlayerSkillF() {
      if (state.winner || state.battleIntro.active || isPlayerCocooned()) return false;
      audio.ensure();
      enforceShowcaseZeroCooldowns();
      if (state.playerRole === 'leo' && leoAnim) {
        const foeKey = getFoeKey('leo');
        const foeAnim = (state.gameMode !== 'showcase' && state.fighters[foeKey]) ? state.fighters[foeKey].anim : null;
        const tx = foeAnim ? foeAnim.pos[0] : (leoAnim.pos[0] + Math.sin(leoAnim.yaw) * 8.5);
        const tz = foeAnim ? foeAnim.pos[2] : (leoAnim.pos[2] + Math.cos(leoAnim.yaw) * 8.5);
        const ty = env.getGroundHeight ? env.getGroundHeight(tx, tz) : 0.0;
        const forceAllow = (state.gameMode !== 'battle');
        if (leoAnim.triggerShineStrike([tx, ty, tz], forceAllow)) {
          audio.playGravityField();
          audio.playRoar('mothra');
          state.shake = Math.max(state.shake, 0.35);
          triggerUltCallout('閃耀強襲爆裂', 'SHINE STRIKE BUSTER', '#ffe27a');
          return true;
        }
      } else if (state.playerRole === 'mothra' && mlAnim) {
        if (state.gameMode === 'showcase' && state.allyImago.active) {
          dismissAllyImago(false);
          return true;
        }
        const forceAllow = (state.gameMode !== 'battle');
        return triggerLarvaSummon('mothra', forceAllow);
      } else if (state.playerRole === 'kiryu' && kiryuAnim) {
        const forceAllow = (state.gameMode === 'showcase');
        if (kiryuAnim.triggerAbsZero(forceAllow)) {
          if (state.cameraMode === 'follow') kiryuAnim.yaw = cam.yaw + Math.PI;
          audio.playAbsZeroCannon();
          state.shake = Math.max(state.shake, 0.36);
          triggerUltCallout('三式絕對零度砲', 'ABSOLUTE ZERO CANNON', '#70f2ff');
          return true;
        }
      }
      return false;
    }

    function setShowCrosshair(flag) {
      userToggledCrosshair = true;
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
      const tSp = getSpecies(targetKey);
      const aSp = getSpecies(attackerKey);
      const atkAnim = state.fighters[attackerKey] ? state.fighters[attackerKey].anim : null;

      // 1) Ghidorah E Full-Duration Invulnerability Window: 100% immune to damage, stagger & CC!
      if (isRoleInvulnerable(targetKey)) {
        if (hitWorldPos) spawnShockRing(hitWorldPos, [1.0, 0.94, 0.55], 2.2, 0.22);
        return;
      }

      const vulnDmgMult = 1.0;
      const vulnBonusStagger = 0;

      // 3) Godzilla E Pure Stationary High-Arm & Coiled-Tail Guard (-80% dmg, 100% Super-Armor + Perfect Guard Shockwave!)
      const gzGuarding = isRoleGuarding(targetKey);
      if (gzGuarding && typeof anim.isPerfectGuardWindow === 'function' && anim.isPerfectGuardWindow() && dmg >= 18) {
        anim.onPerfectGuard();
        audio.playGuardClang(true);
        spawnShockRing([anim.pos[0], anim.pos[1] + 1.9, anim.pos[2]], [0.35, 0.95, 1.0], 4.2, 0.36);
        // Push back nearby melee attacker on Perfect Guard to create counter space!
        if (atkAnim && atkAnim !== anim) {
          const pdx = atkAnim.pos[0] - anim.pos[0], pdz = atkAnim.pos[2] - anim.pos[2];
          const pDist = Math.hypot(pdx, pdz);
          if (pDist > 0.01 && pDist < 5.2) {
            const pnx = pdx / pDist, pnz = pdz / pDist;
            if (typeof atkAnim.applyLaunchImpulse === 'function') {
              atkAnim.applyLaunchImpulse(pnx * 4.2, pnz * 4.2, 0.35);
            } else {
              atkAnim.pos[0] += pnx * 1.4;
              atkAnim.pos[2] += pnz * 1.4;
            }
          }
        }
      }

      const atkMult = (!optsDmg.isEnvTrap && !optsDmg.isBeam && aSp === 'godzilla' && atkAnim && atkAnim.overheatMode) ? 1.12 : 1.0;
      const gzStanceDef = (tSp === 'godzilla') ? (anim.overheatMode ? 1.20 : 0.85) : 1.0;
      const gzGuardDef = gzGuarding ? 0.20 : 1.0;
      const combinedGzDef = Math.max(0.16, gzStanceDef * gzGuardDef);
      const gzStagDef = (tSp === 'godzilla' && !anim.overheatMode) ? 0.75 : 1.0;
      const kgAirStag = ((tSp === 'ghidorah' && anim.flight && anim.flight.airborne) || (tSp === 'leo' && (anim.pos[1] - anim.groundY) > 2.2)) ? 1.05 : 1.0;
      // Ghidorah E Evade tail braking phase (0.68s~1.16s): -45% damage reduction (0.55x) so early dodges aren't punished for 100% full damage!
      const kgEvadeBrakeDef = (tSp === 'ghidorah' && typeof anim.isEvadeBraking === 'function' && anim.isEvadeBraking()) ? 0.55 : 1.0;

      const superArmor = ((tSp === 'godzilla' || tSp === 'ghidorah') && typeof anim.hasSuperArmor === 'function' && anim.hasSuperArmor());
      const downProt = (anim.down.active && !optsDmg.ignoreDownMult) ? 0.35 : 1.0;
      const biteArmorMult = (tSp === 'godzilla' && superArmor && !gzGuarding) ? 0.85 : 1.0;
      // Cryo Ice-Shell Protection (0.75x damage, shatters early at 140 accumulated damage!)
      const freezeMult = (anim.freeze && anim.freeze.active) ? 0.75 : 1.0;
      // Mothra Larva E Skill: 白絲護甲 (+30% Defense -> 0.70x damage taken for 10 seconds!)
      const mlArmorDef = (tSp === 'mothra' && anim.silkArmor && anim.silkArmor.buffTimer > 0) ? 0.70 : 1.0;
      // Mothra Leo E Skill: 反光鱗粉鏡壁 (-70% dmg taken + instant Refracted Solar Counter-Beam vs enemy beams!)
      const leoMirrorOn = (tSp === 'leo' && anim.mirror && anim.mirror.active);
      const leoMirrorDef = leoMirrorOn ? 0.30 : 1.0;
      if (leoMirrorOn && optsDmg.isBeam && !optsDmg.isCounter && anim.mirror.reflectCooldown <= 0 && attackerKey !== targetKey) {
        anim.mirror.reflectCooldown = 0.72;
        anim.addUltEnergy(18);
        audio.playGuardClang(true);
        const lCtr = getTargetCenter(targetKey);
        const aCtr = getTargetCenter(attackerKey);
        activeLeoCounters.push({ p0: lCtr.slice(), p1: aCtr.slice(), age: 0, life: 0.36 });
        spawnShockRing(lCtr, [0.55, 1.0, 0.88], 4.2, 0.32);
        applyDamage(attackerKey, 42, 22, aCtr, v3.norm(v3.sub(aCtr, lCtr)), [0.65, 1.0, 0.78], { isCounter: true });
      }

      // Kiryu E Skill: 99-Type Oral Maser light trade armor (-20% dmg taken while firing)
      const kiryuMaserDef = (tSp === 'kiryu' && anim.oralMaser && anim.oralMaser.state === 'firing') ? 0.80 : 1.0;

      const finalDmg = dmg * downProt * biteArmorMult * combinedGzDef * kgEvadeBrakeDef * mlArmorDef * leoMirrorDef * kiryuMaserDef * atkMult * vulnDmgMult * freezeMult;
      target.hp = Math.max(0, target.hp - finalDmg);
      // Mothra Leo builds Ultimate Energy (0..100%) via dealing & surviving damage
      if (!optsDmg.isEnvTrap && finalDmg > 0) {
        if (aSp === 'leo' && atkAnim && !optsDmg.isUlt && !optsDmg.isSummon) {
          atkAnim.addUltEnergy(finalDmg * 0.24);
        }
        if (tSp === 'leo' && anim && anim.addUltEnergy) {
          anim.addUltEnergy(finalDmg * 0.12);
        }
      }
      // Mothra Larva builds Summon Ultimate Energy (0..100%) via damage dealt & surviving hits
      if (!state.allyImago.active && !optsDmg.isEnvTrap && finalDmg > 0) {
        if (aSp === 'mothra' && atkAnim && atkAnim.addUltEnergy && !optsDmg.isSummon) {
          atkAnim.addUltEnergy(finalDmg * 0.22);
        }
        if (tSp === 'mothra' && anim && anim.addUltEnergy) {
          anim.addUltEnergy(finalDmg * 0.18);
        }
      }
      // MFS-3 Kiryu builds Reactor Energy (0..100%; 60% per Absolute Zero shot!)
      if (!optsDmg.isEnvTrap && finalDmg > 0) {
        if (aSp === 'kiryu' && atkAnim && atkAnim.addUltEnergy && !optsDmg.isUlt) {
          const mul = optsDmg.isOralMaser ? 0.11 : 0.095;
          atkAnim.addUltEnergy(finalDmg * mul);
        }
        if (tSp === 'kiryu' && anim && anim.addUltEnergy) {
          anim.addUltEnergy(finalDmg * 0.06);
        }
      }
      target.hitFlash = superArmor ? 0.38 : 1.0;
      target.timeSinceHit = 0;
      if (targetKey !== state.playerRole && !optsDmg.isEnvTrap) {
        state.aim.hitMarker = 1.0;
      }
      state.shake = Math.min(1.0, state.shake + clamp(finalDmg / 95, 0.10, 0.65));

      // Absolute Zero Ice-Shatter Combo (allows real combo window up to 95 dmg, then +65 Bonus Shatter Damage & Unfreeze!)
      if (anim.freeze && anim.freeze.active && !optsDmg.isCryoBurst) {
        anim.freeze.dmgAccum = (anim.freeze.dmgAccum || 0) + finalDmg;
        if (anim.freeze.isAbsoluteZero && anim.freeze.dmgAccum >= 75) {
          anim.breakFreeze();
          target.hp = Math.max(0, target.hp - 65);
          audio.playCryoBurst();
          audio.playExplosion(0.65);
          state.shake = Math.min(1.0, state.shake + 0.42);
          spawnShockRing([anim.pos[0], anim.pos[1] + 1.8, anim.pos[2]], [0.65, 0.96, 1.0], 5.2, 0.42);
          spawnPuff([anim.pos[0], anim.pos[1] + 1.8, anim.pos[2]], 22, {
            kind: 'spark', speed: 7.5, upSpeed: 5.2, gravity: 9.5, size0: 0.30, size1: 0.06,
            color: [0.78, 0.98, 1.0, 1.0], life: 0.65
          });
        } else if (!anim.freeze.isAbsoluteZero && anim.freeze.dmgAccum >= 140) {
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
        if (target.shock) { target.shock.active = false; target.shock.timer = 0; }
        anim.triggerKnockdown(true);
        audio.playCrashCollapse();
        state.winner = attackerKey;
        state.koSlowMoTimer = 3.8;
        if (state.arcade.active && state.winner === state.playerRole && state.arcade.stageIndex >= state.arcade.stages.length - 1) {
          state.arcade.cleared = true;
          state.arcade.elapsedSec = (performance.now() - state.arcade.startTimeMs) / 1000;
        }
        const winnerAnim = state.fighters[state.winner] ? state.fighters[state.winner].anim : null;
        if (winnerAnim && winnerAnim.triggerRoar) winnerAnim.triggerRoar();
        audio.playRoar(getSpecies(state.winner));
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

      if (tr.kind === 'electricPylon') {
        // High-Voltage Transmission Pylon Rupture -> Blue-White Electric Arc Blast + 2.0s Shock Paralysis CC!
        const gy = tr.baseY || (env.getGroundHeight ? env.getGroundHeight(tr.x, tr.z) : 0.0);
        audio.playElectricShock();
        audio.playCrashCollapse();
        state.shake = Math.min(1.0, state.shake + 0.62);
        spawnImpactFlare([tr.x, gy + 2.2, tr.z], [0.52, 0.96, 1.45], 2.4, 6.2, 0.34);
        spawnShockRing([tr.x, gy + 0.35, tr.z], [0.35, 0.92, 1.45], tr.blastRadius * 1.25, 0.45);
        spawnShockRing([tr.x, gy + 1.85, tr.z], [0.75, 0.96, 1.55], tr.blastRadius * 0.92, 0.36);
        spawnPuff([tr.x, gy + 1.8, tr.z], 36, {
          kind: 'streak', speed: 13.5, upSpeed: 9.0, spread: 1.6, gravity: 12.0, bounce: 0.4,
          size0: 0.28, size1: 0.08, color: [0.48, 0.94, 1.6, 1.0], life: 0.72
        });
        spawnPuff([tr.x, gy + 1.2, tr.z], 14, {
          speed: 3.4, upSpeed: 3.2, spread: 1.4, gravity: -0.5,
          size0: 0.75, size1: 2.8, color: [0.22, 0.28, 0.36, 0.55], life: 1.35
        });
        for (const k of getActiveRoles()) {
          const a = state.fighters[k].anim;
          const d = Math.hypot(a.pos[0] - tr.x, a.pos[2] - tr.z);
          if (d <= tr.blastRadius && (a.pos[1] - gy) < 6.4) {
            applyDamage(k, tr.damage, tr.stagger, [a.pos[0], a.pos[1] + 1.6, a.pos[2]], null, [0.45, 0.94, 1.0], { isEnvTrap: true });
            triggerShock(k, tr.shockSec || 2.0);
          }
        }
      } else if (tr.kind === 'cryoTower') {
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
        if (tr.kind === 'cryoTower' || tr.kind === 'electricPylon') {
          env.colors[(tr.startVert + v) * 4]     = tr.kind === 'electricPylon' ? 0.20 : 0.45;
          env.colors[(tr.startVert + v) * 4 + 1] = tr.kind === 'electricPylon' ? 0.34 : 0.72;
          env.colors[(tr.startVert + v) * 4 + 2] = tr.kind === 'electricPylon' ? 0.46 : 0.88;
          env.colors[(tr.startVert + v) * 4 + 3] = 0.85;
        } else {
          env.colors[(tr.startVert + v) * 4]     = 0.10;
          env.colors[(tr.startVert + v) * 4 + 1] = 0.09;
          env.colors[(tr.startVert + v) * 4 + 2] = 0.08;
          env.colors[(tr.startVert + v) * 4 + 3] = 0.50;
        }
      }
      if (tr.vertCount > 0 && tr.startVert >= 0 && (tr.startVert + tr.vertCount) * 4 <= env.colors.length) {
        gl.bindBuffer(gl.ARRAY_BUFFER, envColBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, tr.startVert * 16, env.colors.subarray(tr.startVert * 4, (tr.startVert + tr.vertCount) * 4));
      }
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

        // Trees topple cleanly away from the colliding monster with ZERO explosion/fire/spark VFX!
        if (b.kind === 'tree') {
          // Cache full 3D rest coordinates once so the entire rigid tree can rotate & reset cleanly
          if (!b.origPos) {
            b.origPos = new Float32Array(b.vertCount * 3);
            for (let v = 0; v < b.vertCount; v++) {
              const i3 = (b.startVert + v) * 3;
              b.origPos[v * 3]     = env.positions[i3];
              b.origPos[v * 3 + 1] = env.positions[i3 + 1];
              b.origPos[v * 3 + 2] = env.positions[i3 + 2];
            }
          }
          if (env.foliage && b.fVertCount && !b.fOrigPos) {
            b.fOrigPos = new Float32Array(b.fVertCount * 3);
            for (let v = 0; v < b.fVertCount; v++) {
              const i3 = (b.fStartVert + v) * 3;
              b.fOrigPos[v * 3]     = env.foliage.positions[i3];
              b.fOrigPos[v * 3 + 1] = env.foliage.positions[i3 + 1];
              b.fOrigPos[v * 3 + 2] = env.foliage.positions[i3 + 2];
            }
          }
          // Determine horizontal fall direction pointing directly AWAY from the nearest active kaiju!
          let bestD2 = Infinity;
          let srcX = b.x, srcZ = b.z - 1.0;
          const checkSrc = (anim) => {
            if (!anim || !anim.pos) return;
            const d2 = (b.x - anim.pos[0]) ** 2 + (b.z - anim.pos[2]) ** 2;
            if (d2 < bestD2) { bestD2 = d2; srcX = anim.pos[0]; srcZ = anim.pos[2]; }
          };
          const pFighter = state.fighters[state.playerRole];
          const oFighter = state.fighters[state.opponentRole];
          if (pFighter && pFighter.anim) checkSrc(pFighter.anim);
          if (oFighter && oFighter.anim) checkSrc(oFighter.anim);
          if (state.allyImago && state.allyImago.active && state.allyImago.anim) checkSrc(state.allyImago.anim);
          let fdx = b.x - srcX, fdz = b.z - srcZ;
          const flen = Math.hypot(fdx, fdz);
          if (flen > 0.05) { fdx /= flen; fdz /= flen; }
          else {
            const pYaw = (pFighter && pFighter.anim) ? pFighter.anim.yaw : 0;
            fdx = Math.sin(pYaw); fdz = Math.cos(pYaw);
          }
          b.fallDirX = fdx;
          b.fallDirZ = fdz;
          b.fallT = 0.0;
          b.fallDone = false;
          b.fallImpactEmitted = false;

          audio.playStomp(0.45, false);
          state.shake = Math.min(0.65, state.shake + 0.08);
          const baseB = b.baseY || 0.0;
          if (env.theme === 2) {
            // Soft sakura petals rustling outward along fall direction
            const pCnt = isTouchDevice ? 10 : 18;
            for (let pi = 0; pi < pCnt; pi++) {
              const pSz = 0.052 + Math.random() * 0.036;
              pushParticle({
                kind: 'petal',
                pos: [b.x + (Math.random() - 0.5) * 1.6, baseB + b.maxH * (0.45 + Math.random() * 0.50), b.z + (Math.random() - 0.5) * 1.6],
                vel: [fdx * (1.2 + Math.random() * 2.2) + (Math.random() - 0.5) * 1.8, 0.5 + Math.random() * 1.6, fdz * (1.2 + Math.random() * 2.2) + (Math.random() - 0.5) * 1.8],
                gravity: 0.28, drag: 1.40, bounce: 0,
                rot: Math.random() * 6.283, rotSpd: (Math.random() < 0.5 ? -1 : 1) * (2.2 + Math.random() * 2.5), seed: Math.random(),
                size0: pSz, size1: pSz * 1.06,
                color: [1.0, 0.80 + Math.random() * 0.12, 0.88 + Math.random() * 0.09, 0.86],
                age: 0, life: 2.5 + Math.random() * 1.4
              });
            }
          } else {
            // Subtle drifting leaf/twig puffs (no fire, no explosion!)
            spawnPuff([b.x, baseB + b.maxH * 0.62, b.z], isTouchDevice ? 4 : 8, {
              speed: 1.8, upSpeed: 1.1, drag: 1.8,
              spread: 1.3, spreadY: b.maxH * 0.35, gravity: 1.4,
              size0: 0.28, size1: 0.55,
              color: [0.22, 0.36, 0.16, 0.55], life: 1.1
            });
          }
          return;
        }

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
      const dirtyPosRanges = [];
      const dirtyColRanges = [];
      const dirtyFolRanges = [];
      for (const b of env.buildings) {
        if (b.crushHit > 0) {
          // Reduced passive body-bump / collision wear on buildings (attacks & beams keep full damage!)
          const bumpScale = b.kind === 'tree' ? 1.0 : (b.kind === 'gate' ? 0.60 : 0.32);
          damageBuilding(b, b.crushHit * bumpScale, false, false);
          b.crushHit = 0;
        }
        if (b.destroyed && b.kind === 'tree' && !b.fallDone) {
          // Rigid whole-tree directional topple away from colliding monster (NO squashing!)
          b.fallT = Math.min(1.0, (b.fallT || 0) + dt * 1.18);
          const u = b.fallT;
          // Gravity-accelerating topple with tiny soft ground settle
          const ang = u < 0.90
            ? 1.45 * Math.pow(u / 0.90, 2.05)
            : 1.45 - 0.04 * Math.sin(((u - 0.90) / 0.10) * Math.PI);
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const fx = b.fallDirX || 0, fz = b.fallDirZ || 1;
          const baseB = b.baseY || 0.0;
          const pivotLift = 0.28 * sa;

          if (b.origPos) {
            for (let v = 0; v < b.vertCount; v++) {
              const ox = b.origPos[v * 3];
              const oy = b.origPos[v * 3 + 1];
              const oz = b.origPos[v * 3 + 2];
              const rx = ox - b.x, ry = oy - baseB, rz = oz - b.z;
              const fProj = rx * fx + rz * fz;
              const latX = rx - fProj * fx;
              const latZ = rz - fProj * fz;
              const newF = fProj * ca + ry * sa;
              const newY = Math.max(0.04, -fProj * sa + ry * ca + pivotLift);
              const i3 = (b.startVert + v) * 3;
              env.positions[i3]     = b.x + latX + newF * fx;
              env.positions[i3 + 1] = baseB + newY;
              env.positions[i3 + 2] = b.z + latZ + newF * fz;
            }
            dirtyPosRanges.push(b.startVert, b.vertCount);
          }
          if (env.foliage && b.fVertCount && b.fOrigPos) {
            for (let v = 0; v < b.fVertCount; v++) {
              const ox = b.fOrigPos[v * 3];
              const oy = b.fOrigPos[v * 3 + 1];
              const oz = b.fOrigPos[v * 3 + 2];
              const rx = ox - b.x, ry = oy - baseB, rz = oz - b.z;
              const fProj = rx * fx + rz * fz;
              const latX = rx - fProj * fx;
              const latZ = rz - fProj * fz;
              const newF = fProj * ca + ry * sa;
              const newY = Math.max(0.06, -fProj * sa + ry * ca + pivotLift);
              const i3 = (b.fStartVert + v) * 3;
              env.foliage.positions[i3]     = b.x + latX + newF * fx;
              env.foliage.positions[i3 + 1] = baseB + newY;
              env.foliage.positions[i3 + 2] = b.z + latZ + newF * fz;
            }
            dirtyFolRanges.push(b.fStartVert, b.fVertCount);
          }
          if (!b.fallImpactEmitted && u >= 0.88) {
            b.fallImpactEmitted = true;
            const landX = b.x + fx * b.maxH * 0.62;
            const landZ = b.z + fz * b.maxH * 0.62;
            spawnPuff([landX, baseB + 0.20, landZ], isTouchDevice ? 3 : 6, {
              speed: 1.9, upSpeed: 0.75, drag: 1.8, spread: 1.1, spreadY: 0.25, gravity: 0.4,
              size0: 0.42, size1: 1.45, color: [0.42, 0.39, 0.34, 0.34], life: 0.85
            });
          }
          if (u >= 1.0) {
            b.fallDone = true;
            b.collapseScale = 0.16;
            b.h = 0.25;
          }
        } else if (b.destroyed && b.kind !== 'tree' && b.collapseScale > 0.16) {
          b.collapseScale = Math.max(0.16, b.collapseScale - dt * 1.45);
          b.h = b.maxH * b.collapseScale;
          if (b.isGlb && b.glbRef) b.glbRef.collapseScale = b.collapseScale;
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
          const baseB = b.baseY || 0.0;
          for (let v = 0; v < b.vertCount; v++) {
            const oy = b.origY[v];
            // Jagged rubble mound profile relative to hillside baseY!
            const jag = 0.82 + 0.35 * Math.sin(v * 3.7 + b.id);
            env.positions[(b.startVert + v) * 3 + 1] = baseB + (oy - baseB) * b.collapseScale * jag;
          }
          if (env.foliage && b.fVertCount && b.fOrigY) {
            for (let v = 0; v < b.fVertCount; v++) {
              const fy = b.fOrigY[v];
              env.foliage.positions[(b.fStartVert + v) * 3 + 1] = baseB + (fy - baseB) * b.collapseScale;
            }
            dirtyFolRanges.push(b.fStartVert, b.fVertCount);
          }
          if (b.vertCount > 0) dirtyPosRanges.push(b.startVert, b.vertCount);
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
          if (b.vertCount > 0) dirtyColRanges.push(b.startVert, b.vertCount);
        }
      }
      if (env.traps) {
        for (const tr of env.traps) {
          if (tr.triggered && tr.collapseScale > 0.22) {
            tr.collapseScale = Math.max(0.22, tr.collapseScale - dt * 2.4);
            tr.h = tr.maxH * tr.collapseScale;
            const baseT = tr.baseY || 0.0;
            for (let v = 0; v < tr.vertCount; v++) {
              const oy = tr.origY[v];
              const jag = 0.78 + 0.36 * Math.sin(v * 4.3 + tr.id);
              env.positions[(tr.startVert + v) * 3 + 1] = baseT + (oy - baseT) * tr.collapseScale * jag;
            }
            if (tr.vertCount > 0) dirtyPosRanges.push(tr.startVert, tr.vertCount);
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
              if (tr.vertCount > 0) {
                dirtyPosRanges.push(tr.startVert, tr.vertCount);
                dirtyColRanges.push(tr.startVert, tr.vertCount);
              }
              spawnShockRing([tr.x, (tr.baseY || 0) + 0.12, tr.z], tr.kind === 'cryoTower' || tr.kind === 'electricPylon' ? [0.45, 0.90, 1.0] : [1.0, 0.75, 0.25], 2.2, 0.32);
            }
          } else if (!tr.triggered && tr.kind === 'electricPylon' && Math.random() < dt * 2.6) {
            // Subtle crackling cyan-blue high-voltage insulator spark on intact electric pylons!
            spawnPuff([tr.x + (Math.random() - 0.5) * 2.4, (tr.baseY || 0) + tr.h * 0.74, tr.z + (Math.random() - 0.5) * 1.4], 1, {
              kind: 'spark', speed: 2.2, upSpeed: 1.0, spread: 0.25, gravity: 4.0,
              size0: 0.16, size1: 0.04, color: [0.45, 0.94, 1.5, 1.0], life: 0.26
            });
          } else if (!tr.triggered && tr.kind === 'cryoTower' && Math.random() < dt * 3.2) {
            // Subtle white liquid-nitrogen vapor mist venting from intact Cryo Towers!
            spawnPuff([tr.x, tr.h * 0.75, tr.z], 1, {
              speed: 0.45, upSpeed: 0.65, spread: 0.65, gravity: 0.12,
              size0: 0.28, size1: 1.05, color: [0.84, 0.95, 1.0, 0.30], life: 1.25
            });
          }
        }
      }
      // Partial-range VBO uploads: only upload the exact vertices modified this frame (reduces Forest upload from 18.5MB/frame -> ~2KB/frame!)
      if (dirtyPosRanges.length > 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, envPosBuf);
        for (let i = 0; i < dirtyPosRanges.length; i += 2) {
          const sv = dirtyPosRanges[i], vc = dirtyPosRanges[i + 1];
          if (vc > 0 && sv >= 0 && (sv + vc) * 3 <= env.positions.length) {
            gl.bufferSubData(gl.ARRAY_BUFFER, sv * 12, env.positions.subarray(sv * 3, (sv + vc) * 3));
          }
        }
      }
      if (dirtyColRanges.length > 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, envColBuf);
        for (let i = 0; i < dirtyColRanges.length; i += 2) {
          const sv = dirtyColRanges[i], vc = dirtyColRanges[i + 1];
          if (vc > 0 && sv >= 0 && (sv + vc) * 4 <= env.colors.length) {
            gl.bufferSubData(gl.ARRAY_BUFFER, sv * 16, env.colors.subarray(sv * 4, (sv + vc) * 4));
          }
        }
      }
      if (dirtyFolRanges.length > 0 && env.foliage && foliageIdxCount > 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, foliagePosBuf);
        for (let i = 0; i < dirtyFolRanges.length; i += 2) {
          const sv = dirtyFolRanges[i], vc = dirtyFolRanges[i + 1];
          if (vc > 0 && sv >= 0 && (sv + vc) * 3 <= env.foliage.positions.length) {
            gl.bufferSubData(gl.ARRAY_BUFFER, sv * 12, env.foliage.positions.subarray(sv * 3, (sv + vc) * 3));
          }
        }
      }
    }

    // ======================== Character-Specific Tactical Kaiju AI ========================
    function computeAIInput(dt, aiRole) {
      const isAutoPlayer = (aiRole === state.playerRole && !!state.playerAutoPilot);
      if ((!isAutoPlayer && !state.aiEnabled) || state.winner) return {};
      const myF = state.fighters[aiRole];
      if (!myF || !myF.anim) return {};
      if (!myF.aiBrain) {
        myF.aiBrain = {
          decisionTimer: 0.18 + Math.random() * 0.28,
          strafeDir: Math.random() < 0.5 ? 1 : -1,
          strafeTimer: 1.8 + Math.random() * 2.2,
          hoverTimer: 0,
          dashCooldown: 0
        };
      }
      const brain = myF.aiBrain;
      const aiSp = getSpecies(aiRole);
      const me = myF.anim;
      const foeKey = getFoeKey(aiRole);
      const foeF = state.fighters[foeKey];
      const foe = foeF ? foeF.anim : null;
      if (!foe) return {};
      if (me.down.active || (me.freeze && me.freeze.active) || (me.gravLift && me.gravLift.active) || (myF.cocoon && myF.cocoon.active) || (myF.shock && myF.shock.active)) return {};

      const foeSp = getSpecies(foeKey);
      const dx = foe.pos[0] - me.pos[0];
      const dz = foe.pos[2] - me.pos[2];
      const dist = Math.hypot(dx, dz);
      const invDist = 1.0 / Math.max(0.001, dist);
      const toX = dx * invDist;
      const toZ = dz * invDist;
      const desiredYaw = Math.atan2(dx, dz);
      const desiredPitch = clamp(Math.atan2((foe.pos[1] - me.pos[1]), Math.max(2.5, dist)), -0.48, 0.72);
      const yawErr = Math.atan2(Math.sin(desiredYaw - me.yaw), Math.cos(desiredYaw - me.yaw));

      const myAirHeight = me.pos[1] - (me.groundY || 0);
      const foeAirHeight = foe.pos[1] - (foe.groundY || 0);
      const foeAirborne = foeAirHeight > 1.8;

      // Rich Real-Time Threat & Opportunity Awareness
      const foeUltTelegraph = !!(foe.shineStrike && foe.shineStrike.active && foe.shineStrike.timer < foe.shineStrike.telegraphDur)
                           || !!(foe.absZero && foe.absZero.active && foe.absZero.timer < foe.absZero.chargeDur);
      const foeBeamCharging = !!(
        (foe.breath && foe.breath.state === 'charging') ||
        (foe.beam && foe.beam.state === 'charging') ||
        (foe.oralMaser && foe.oralMaser.state === 'charging') ||
        (foe.crossLaser && foe.crossLaser.state === 'charging') ||
        (foe.gravWave && foe.gravWave.active && foe.gravWave.phase === 'charging')
      );
      const foeBeamFiring = !!(
        (foe.breath && foe.breath.state === 'firing') ||
        (foe.beam && foe.beam.state === 'firing') ||
        (foe.oralMaser && foe.oralMaser.state === 'firing') ||
        (foe.crossLaser && foe.crossLaser.state === 'firing') ||
        (foe.silk && foe.silk.state === 'firing') ||
        (foe.absZero && foe.absZero.firingPower > 0.08)
      );
      const foeMeleeDanger = dist < 6.4 && !!(
        (foe.bite && foe.bite.active) ||
        (foe.tailWhip && foe.tailWhip.active) ||
        (foe.ram && foe.ram.active) ||
        (foe.slash && foe.slash.active) ||
        (foe.excelDash && foe.excelDash.active)
      );
      const foeFrozen = !!(foe.freeze && foe.freeze.active);
      const foeCocooned = !!(foeF.cocoon && foeF.cocoon.active);
      const foeShocked = !!(foeF.shock && foeF.shock.active);
      const foeVulnerable = foeFrozen || foeCocooned || foeShocked || !!(foe.gravLift && foe.gravLift.active) || !!(foe.down && foe.down.active);

      // Strafe timer & anti-wall orbit flip (prevents kiters from backing into invisible edges!)
      brain.strafeTimer -= dt;
      if (brain.hoverTimer > 0) brain.hoverTimer = Math.max(0, brain.hoverTimer - dt);
      if (brain.strafeTimer <= 0) {
        brain.strafeTimer = 1.6 + Math.random() * 2.2;
        if (Math.random() < 0.55) brain.strafeDir *= -1;
      }
      const perpX = -toZ * brain.strafeDir;
      const perpZ = toX * brain.strafeDir;

      // Arena-edge inward pull so kiters smoothly orbit around the map instead of getting cornered
      const edgeR = Math.hypot(me.pos[0], me.pos[2]);
      let edgePullX = 0, edgePullZ = 0;
      if (edgeR > 25.0) {
        const edgeStrength = clamp((edgeR - 25.0) / 8.5, 0, 1.35);
        edgePullX = (-me.pos[0] / edgeR) * edgeStrength;
        edgePullZ = (-me.pos[2] / edgeR) * edgeStrength;
      }

      // Helper: build normalized 360-degree tactical movement vector
      const buildWorldMove = (radialWant, strafeWeight) => {
        let mx = toX * radialWant + perpX * strafeWeight + edgePullX;
        let mz = toZ * radialWant + perpZ * strafeWeight + edgePullZ;
        const ml = Math.hypot(mx, mz);
        if (ml > 1.0) { mx /= ml; mz /= ml; }
        return { mx, mz };
      };

      // ======================== 1. Immediate Reactive Defense & Reflexes ========================
      if (aiSp === 'godzilla') {
        const incomingDanger = foeUltTelegraph
                            || (foe.gravWave && foe.gravWave.active && foe.gravWave.phase === 'charging' && dist < 11.5)
                            || (foe.beam && (foe.beam.state === 'charging' || foe.beam.state === 'firing') && dist < 24.0)
                            || (foe.oralMaser && (foe.oralMaser.state === 'charging' || foe.oralMaser.state === 'firing') && dist < 22.0)
                            || (foe.crossLaser && foe.crossLaser.state === 'charging')
                            || foeMeleeDanger;
        if (incomingDanger && me.guard.cooldownLeft <= 0 && Math.random() < dt * 5.2) {
          if (me.triggerGuard()) audio.playGuardClang(false);
        }
      } else if (aiSp === 'ghidorah') {
        const incomingDanger = foeUltTelegraph
                            || foeMeleeDanger
                            || (foe.breath && (foe.breath.state === 'charging' || foe.breath.state === 'firing') && dist < 26.0)
                            || (foe.oralMaser && (foe.oralMaser.state === 'charging' || foe.oralMaser.state === 'firing') && dist < 24.0)
                            || (foe.crossLaser && foe.crossLaser.state === 'charging');
        if (incomingDanger && me.evade.cooldownLeft <= 0 && Math.random() < dt * 5.5) {
          if (me.triggerEvade(brain.strafeDir, perpX, perpZ)) audio.playEvadeWhoosh();
        }
      } else if (aiSp === 'leo') {
        // Glass-cannon aerial sniper: reflect beams with E Mirror, flap away if melee threatens!
        if ((foeBeamCharging || foeBeamFiring || foeUltTelegraph) && me.mirror.cooldownLeft <= 0 && Math.random() < dt * 6.5) {
          if (me.triggerMirror()) audio.playGravityField();
        }
        if ((foeMeleeDanger || (dist < 7.5 && myAirHeight < 3.0)) && me.flight.energy > 28 && Math.random() < dt * 5.0) {
          if (me.triggerFlap()) audio.playMothraWingFlap();
        }
      } else if (aiSp === 'mothra') {
        // Glass-cannon controller: proactively keep Silk Armor up & Jump away from danger/melee!
        if ((foeUltTelegraph || foeMeleeDanger || (dist < 5.6 && !foeVulnerable)) && me.jump && me.jump.cooldownLeft <= 0 && !me.jump.airborne && Math.random() < dt * 5.5) {
          me.yaw = Math.atan2(-toX + perpX * 0.7, -toZ + perpZ * 0.7);
          if (me.triggerJump()) audio.playMothraJump();
        }
        if (me.silkArmor.cooldownLeft <= 0 && (foeBeamCharging || dist < 9.5 || myF.hp < myF.maxHp * 0.88) && Math.random() < dt * 2.2) {
          if (me.triggerSilkArmor()) audio.playSilkSpray();
        }
      } else if (aiSp === 'kiryu') {
        // Tactical gunfighter: counter-interrupt enemy beam charges with E Oral Maser, or sideways thruster-leap dodge!
        if (foeBeamCharging && dist >= 4.5 && dist <= 24.0 && me.oralMaser.cooldownLeft <= 0 && Math.random() < dt * 6.0) {
          me.yaw = desiredYaw;
          if (me.triggerOralMaser()) audio.playGravityBeams(me.oralMaser.chargeDur, me.oralMaser.fireDur);
        } else if ((foeUltTelegraph || foeMeleeDanger || (foeBeamFiring && dist < 24.0)) && me.jump.cooldownLeft <= 0 && me.jump.state === 'idle' && Math.random() < dt * 4.8) {
          const dodgeX = perpX + (dist < 7.5 ? -toX * 0.65 : 0);
          const dodgeZ = perpZ + (dist < 7.5 ? -toZ * 0.65 : 0);
          if (me.triggerJump(dodgeX, dodgeZ)) {
            brain.hoverTimer = foeMeleeDanger ? 1.15 : 0.45;
            audio.playStomp(0.95, false);
            audio.playEvadeWhoosh();
          }
        }
      }

      // ======================== 2. Continuous Flight & Hover Maintenance ========================
      if (aiSp === 'leo') {
        // Mothra Leo ALWAYS wants aerial high-ground (3.8m ~ 6.2m) to kite safely
        if (myAirHeight < 3.6 && me.flight.energy > 32 && Math.random() < dt * 4.2) {
          if (me.triggerFlap()) audio.playMothraWingFlap();
        }
      } else if (aiSp === 'ghidorah') {
        // Ghidorah maintains aerial dominance when wings are spread & energy allows
        const wantAir = me.wingsSpread && (dist > 6.5 || foeSp === 'godzilla' || foeSp === 'mothra');
        if (wantAir && me.flight.energy > 42) {
          if (!me.flight.airborne && myAirHeight < 1.2 && Math.random() < dt * 1.8) {
            const r = me.triggerJumpOrFlap();
            if (r && r.mode === 'flap') audio.playWingFlap();
          } else if (me.flight.airborne && (myAirHeight < 3.4 || me.flight.velY < -0.45) && Math.random() < dt * 3.8) {
            const r = me.triggerJumpOrFlap();
            if (r && r.mode === 'flap') audio.playWingFlap();
          }
        }
      }

      // ======================== 3. Character-Specific Offensive Decision Loop ========================
      brain.decisionTimer -= dt;
      if (brain.decisionTimer <= 0) {
        brain.decisionTimer = 0.28 + Math.random() * 0.34;

        if (aiSp === 'leo') {
          // --- MOTHRA LEO: Glass-Cannon Aerial Sniper (Optimal 11.5m - 17.5m) ---
          if (me.shineStrike.ultEnergy >= me.shineStrike.maxUltEnergy && dist <= 23.0 && Math.random() < (foeVulnerable || foeBeamCharging || foeBeamFiring ? 0.92 : 0.70)) {
            const ty = env.getGroundHeight ? env.getGroundHeight(foe.pos[0], foe.pos[2]) : 0.0;
            if (me.triggerShineStrike([foe.pos[0], ty, foe.pos[2]], false)) {
              audio.playGravityField();
              audio.playRoar('mothra');
              triggerUltCallout('閃耀強襲爆裂', 'SHINE STRIKE BUSTER', '#ffe27a');
            }
          } else if (dist >= 6.5 && dist <= 18.0 && me.mirage.cooldownLeft <= 0 && Math.random() < 0.45) {
            me.yaw = desiredYaw;
            if (me.triggerMirage()) { audio.playEvadeWhoosh(); audio.playMothraWingFlap(); }
          } else if (dist >= 5.5 && dist <= 18.5 && me.crossLaser.cooldownLeft <= 0 && Math.random() < 0.78) {
            me.yaw = desiredYaw;
            if (me.triggerCrossLaser()) audio.playCrossLaser();
          } else if ((foeVulnerable || (!foeMeleeDanger && foeSp !== 'godzilla')) && dist >= 5.5 && dist <= 11.0 && me.excelDash.cooldownLeft <= 0 && Math.random() < 0.35) {
            // Opportunistic drive-by slash only when safe or punishing!
            me.yaw = desiredYaw;
            if (me.triggerExcelDash()) { audio.playEvadeWhoosh(); audio.playMothraWingFlap(); }
          }
        } else if (aiSp === 'mothra') {
          // --- MOTHRA LARVA: Glass-Cannon Kiter & Snare Controller (Optimal 8.5m - 14.0m) ---
          if (me.summonUlt && me.summonUlt.ultEnergy >= me.summonUlt.maxUltEnergy && !state.allyImago.active) {
            triggerLarvaSummon(aiRole, false);
          } else if (dist >= 4.5 && dist <= 15.5 && me.webShot.cooldownLeft <= 0 && !(foeF.webSlow && foeF.webSlow.timer > 1.0) && Math.random() < 0.68) {
            // Prioritize Web Slow first so enemy cannot catch us!
            me.yaw = desiredYaw;
            if (me.triggerWebShot()) audio.playWebShot();
          } else if (dist >= 4.2 && dist <= 14.8 && me.silk.cooldownLeft <= 0 && Math.random() < 0.80) {
            // Keep building Silk Cocoon from safe distance!
            me.yaw = desiredYaw;
            if (me.triggerSilk()) audio.playSilkSpray();
          } else if ((foeVulnerable || foeBeamCharging) && dist < 7.0 && me.ram.cooldownLeft <= 0 && Math.random() < 0.65) {
            // Only Ram to interrupt a charging enemy or punish a Cocooned/Frozen foe!
            me.yaw = desiredYaw;
            if (me.triggerRam()) audio.playMothraRam();
          }
        } else if (aiSp === 'ghidorah') {
          // --- KING GHIDORAH: Aerial Emperor & Dual-Stance Hunter ---
          // Choose stance smartly: Spread wings & fly vs Godzilla / at range; fold wings to predator-pounce low-HP or ground kiters when flight energy is low!
          const wantFolded = !me.flight.airborne && (
            (me.flight.energy < 25 && dist < 11.0) ||
            ((foeSp === 'mothra' || foeSp === 'kiryu') && dist >= 4.2 && dist <= 9.5 && !foeAirborne && Math.random() < 0.35)
          );
          const wantSpread = (foeSp === 'godzilla' && dist < 8.5 && me.flight.energy > 50) || dist > 11.5 || foeAirborne || me.flight.energy > 75;
          if (wantFolded && me.wingsSpread) me.wingsSpread = false;
          else if (wantSpread && !me.wingsSpread) me.wingsSpread = true;

          if (dist >= 5.0 && dist <= 18.5 && !foe.down.active && me.gravWave.cooldownLeft <= 0 && Math.random() < (foeVulnerable ? 0.20 : 0.48)) {
            if (me.triggerGravityWave()) audio.playGravityField();
          } else if (dist >= 6.5 && dist <= 32.0 && Math.random() < (foeVulnerable || myAirHeight > 2.2 ? 0.82 : 0.65)) {
            // Signature aerial & mid-range 3-head Gravity Beams!
            if (me.triggerGravityBeams()) audio.playGravityBeams(me.beam.chargeDuration, me.beam.fireDuration);
          } else if (!me.wingsSpread && dist >= 4.8 && dist <= 10.0 && Math.random() < 0.55) {
            // Folded-wing predator pounce dash to close on kiters!
            const r = me.triggerJumpOrFlap();
            if (r && r.mode === 'dash') { audio.playStomp(0.85, false); audio.playEvadeWhoosh(); }
          } else if (dist < 5.2 && Math.abs(foe.pos[1] - me.pos[1]) < 2.6 && (!me.wingsSpread || foeSp !== 'godzilla' || foeVulnerable)) {
            me.triggerSnakeBiteCombo();
          }
        } else if (aiSp === 'kiryu') {
          // --- MFS-3 KIRYU: Mid-Range Tactical Gunfighter & Freeze-Combo Specialist (Optimal 9.0m - 16.5m) ---
          if (foeFrozen) {
            // PUNISH FROZEN ENEMY: unleash Rockets / Railgun or close-in Laser Blade Slash for +65 Ice Shatter!
            me.yaw = desiredYaw;
            if (dist < 5.4 && !foeAirborne && me.slash.cooldownLeft <= 0) {
              if (me.triggerSlash()) audio.playEvadeWhoosh();
            } else if (me.rockets.cooldownLeft <= 0 && dist <= 22.0) {
              if (me.triggerRockets()) audio.playEvadeWhoosh();
            } else if (me.railgun.cooldownLeft <= 0 && dist <= 24.0) {
              if (me.triggerRailgun()) {
                if (!audio.playClip('kiryu_railgun', 0.72, 0.98 + Math.random() * 0.05, { maxDur: 1.05, fadeOut: 0.12 })) audio.playCrossLaser();
              }
            } else if (me.oralMaser.cooldownLeft <= 0 && dist <= 24.0) {
              if (me.triggerOralMaser()) audio.playGravityBeams(me.oralMaser.chargeDur, me.oralMaser.fireDur);
            }
          } else if (me.absZero.ultEnergy >= me.absZero.cost && me.absZero.cooldownLeft <= 0 && dist >= 5.5 && dist <= 19.5 && Math.random() < (foeBeamCharging || foeBeamFiring ? 0.85 : 0.55)) {
            me.yaw = desiredYaw;
            if (me.triggerAbsZero(false)) {
              audio.playAbsZeroCannon();
              triggerUltCallout('三式絕對零度砲', 'ABSOLUTE ZERO CANNON', '#70f2ff');
            }
          } else if ((foeAirborne || dist >= 7.5) && dist <= 25.0 && me.railgun.cooldownLeft <= 0 && Math.random() < (foeAirborne ? 0.78 : 0.68)) {
            me.yaw = desiredYaw;
            if (me.triggerRailgun()) {
              if (!audio.playClip('kiryu_railgun', 0.72, 0.98 + Math.random() * 0.05, { maxDur: 1.05, fadeOut: 0.12 })) audio.playCrossLaser();
            }
          } else if (dist >= 7.5 && dist <= 23.0 && me.rockets.cooldownLeft <= 0 && Math.random() < 0.56) {
            me.yaw = desiredYaw;
            if (me.triggerRockets()) audio.playEvadeWhoosh();
          } else if (dist >= 6.0 && dist <= 23.5 && me.oralMaser.cooldownLeft <= 0 && Math.random() < 0.45) {
            me.yaw = desiredYaw;
            if (me.triggerOralMaser()) audio.playGravityBeams(me.oralMaser.chargeDur, me.oralMaser.fireDur);
          } else if (dist < 4.8 && !foeAirborne && me.slash.cooldownLeft <= 0 && Math.random() < 0.65) {
            me.yaw = desiredYaw;
            if (me.triggerSlash()) audio.playEvadeWhoosh();
          } else if (dist > 18.0 && me.jump.cooldownLeft <= 0 && me.jump.state === 'idle' && Math.random() < 0.45) {
            if (me.triggerJump(toX, toZ)) { audio.playStomp(0.95, false); audio.playEvadeWhoosh(); }
          }
        } else if (aiSp === 'godzilla') {
          // --- GODZILLA -1.0: Armored Juggernaut Brawler & Overheat Beam Sniper ---
          const wantOverheat = (dist > 9.5 || foeAirborne) && myF.hp > 260;
          if (wantOverheat !== me.overheatMode && Math.random() < 0.60) me.toggleOverheatMode();

          if (dist < 5.4 && Math.abs(foe.pos[1] - me.pos[1]) < 3.0 && me.tailWhip.cooldownLeft <= 0 && Math.random() < 0.48) {
            if (me.triggerTailWhip()) audio.playTailWhip();
          } else if (dist < 5.0 && Math.abs(foe.pos[1] - me.pos[1]) < 2.6 && Math.abs(yawErr) < 0.75) {
            if (me.triggerBite()) audio.playBiteSnap(true);
          } else if ((foeAirborne || dist >= 8.0 || foeVulnerable) && dist <= 34.0 && Math.random() < (foeAirborne || dist > 13.5 ? 0.76 : 0.50)) {
            if (me.triggerAtomicBreath()) audio.playAtomicBreath(me.breath.chargeDuration, me.breath.fireDuration);
          } else if (!foeAirborne && dist >= 5.5 && dist <= 11.5 && me.jump.cooldownLeft <= 0 && Math.random() < 0.48) {
            // Gap-closing lunge jump to catch kiting Mothra / Kiryu!
            if (me.triggerJump()) { audio.playStomp(0.95, false); audio.playEvadeWhoosh(); }
          }
        }
      }

      // ======================== 4. Character-Specific Spacing, Kiting & Strafing ========================
      let radialWant = 0;
      let strafeWeight = 0.55;
      const evadingBeam = (foeBeamCharging || foeBeamFiring);

      if (aiSp === 'leo') {
        // Glass-cannon aerial sniper: strictly stay in 11.5m - 17.5m orbit!
        if (dist < 10.0) { radialWant = -0.95; strafeWeight = 0.85; }
        else if (dist < 12.0) { radialWant = -0.45; strafeWeight = 0.95; }
        else if (dist > 18.0) { radialWant = 0.85; strafeWeight = 0.55; }
        else { radialWant = 0.0; strafeWeight = 1.0; }
      } else if (aiSp === 'mothra') {
        // Glass-cannon snare kiter: strictly stay in 8.5m - 14.0m (only step in to punish Cocooned/Frozen foe!)
        if (foeVulnerable && dist < 8.5) { radialWant = 0.75; strafeWeight = 0.35; }
        else if (dist < 7.8) { radialWant = -0.95; strafeWeight = 0.75; }
        else if (dist < 9.2) { radialWant = -0.40; strafeWeight = 0.90; }
        else if (dist > 14.5) { radialWant = 0.85; strafeWeight = 0.45; }
        else { radialWant = 0.0; strafeWeight = 0.85; }
      } else if (aiSp === 'ghidorah') {
        if (!me.wingsSpread) {
          // Folded-wing predator melee mode: aggressive pursuit!
          if (dist > 4.4) { radialWant = 0.95; strafeWeight = 0.35; }
          else if (dist < 2.6) { radialWant = -0.35; strafeWeight = 0.55; }
          else { radialWant = 0.25; strafeWeight = 0.55; }
        } else {
          // Spread-wing aerial emperor: orbit & rain beams from 10.5m - 18.5m!
          if (dist < 9.0) { radialWant = -0.82; strafeWeight = 0.85; }
          else if (dist < 11.0) { radialWant = -0.30; strafeWeight = 0.90; }
          else if (dist > 19.0) { radialWant = 0.85; strafeWeight = 0.55; }
          else { radialWant = 0.0; strafeWeight = 0.85; }
        }
      } else if (aiSp === 'kiryu') {
        // Mid-range tactical gunfighter (9.0m - 16.5m), steps in if foe is Frozen!
        if (foeFrozen) { radialWant = dist > 4.2 ? 0.95 : 0.1; strafeWeight = 0.25; }
        else if (dist < 8.0) { radialWant = -0.85; strafeWeight = 0.80; }
        else if (dist < 9.5) { radialWant = -0.30; strafeWeight = 0.85; }
        else if (dist > 17.0) { radialWant = 0.85; strafeWeight = 0.45; }
        else { radialWant = 0.0; strafeWeight = 0.85; }
      } else {
        // Godzilla -1.0: Heavy juggernaut — relentless pressure on ground foes, slight strafe vs beams!
        if (foeAirborne && dist < 9.0) { radialWant = -0.35; strafeWeight = 0.65; }
        else if (dist > 4.3) { radialWant = 0.95; strafeWeight = evadingBeam ? 0.72 : 0.28; }
        else if (dist < 2.6) { radialWant = -0.30; strafeWeight = 0.45; }
        else { radialWant = 0.25; strafeWeight = 0.35; }
      }

      // Boost lateral sidestep whenever opponent is charging/firing a beam
      if (evadingBeam && aiSp !== 'godzilla') {
        strafeWeight = Math.max(strafeWeight, 0.98);
      }

      const { mx, mz } = buildWorldMove(radialWant, strafeWeight);
      const turn = clamp(yawErr * 2.5, -1, 1);

      return {
        worldMoveX: mx,
        worldMoveZ: mz,
        aimYaw: desiredYaw,
        aimPitch: desiredPitch,
        turn,
        hoverHeld: (aiSp === 'kiryu' && brain.hoverTimer > 0)
      };
    }

    // ======================== Step Simulation & VFX ========================
    let gzBeamHit = [0, 2, 20];
    let gzBreathWasFiring = false;
    let gzBreathWasOver = false;
    let gzBreathLastHit = [0, 2, 20];
    let gzBreathPulseTimer = 0;
    let kgBeamHits = [[0, 2, 20], [0, 2, 20], [0, 2, 20]];
    let kgBlueGravHit = [0, 0.5, 10];
    let mlSilkHit = [0, 0.8, 12];
    let leoBeamHit = [0, 1.8, 16];
    let mirrorGzBeamHit = [0, 2, 20];
    let mirrorKgBeamHits = [[0, 2, 20], [0, 2, 20], [0, 2, 20]];
    let mirrorSilkHit = [0, 0.8, 12];
    let smokeTimer = 0;
    let ashMoteTimer = 0;
    let gzPrevPos = [0, 0, 0], kgPrevPos = [0, 0, 0];
    let gzVelXZ = [0, 0], kgVelXZ = [0, 0];

    function handleSurfaceImpact(pos, intensity) {
      const inStudio = (state.gameMode === 'showcase' && state.showcase.envMode === 'studio');
      const inBay = !inStudio && env.isWaterAt(pos[0], pos[2]);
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
        const isLeo = (state.playerRole === 'leo' && !!leoAnim);
        const isKiryu = (state.playerRole === 'kiryu' && !!kiryuAnim);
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
            : isLeo
              ? (leoAnim.excelDash.active || leoAnim.shineStrike.active)
              : isKiryu
                ? (kiryuAnim.slash.active || kiryuAnim.jump.airborne || kiryuAnim.jump.state === 'coil')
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
          // Showcase Mode Preview of Summoned Allied Mothra Imago (gracefully hovering beside/behind Larva!)
          if (state.allyImago.active && state.allyImago.anim) {
            const al = state.allyImago;
            al.timer += effDt;
            const sy = mlAnim.yaw;
            const tx = mlAnim.pos[0] - Math.sin(sy) * 2.5 + Math.cos(sy) * 1.9;
            const tz = mlAnim.pos[2] - Math.cos(sy) * 2.5 - Math.sin(sy) * 1.9;
            al.anim.groundY = 0;
            al.anim.pos[0] = lerp(al.anim.pos[0], tx, 1 - Math.exp(-3.5 * effDt));
            al.anim.pos[2] = lerp(al.anim.pos[2], tz, 1 - Math.exp(-3.5 * effDt));
            al.anim.pos[1] = lerp(al.anim.pos[1], 2.75 + Math.sin(al.timer * 2.2) * 0.28, 1 - Math.exp(-4.0 * effDt));
            al.anim.yaw = sy;
            al.anim.targetYaw = sy;
            al.anim.flight.energy = al.anim.flight.maxEnergy;
            al.anim.update(effDt, { groundY: 0, waterDepth: 0, worldMoveX: 0, worldMoveZ: 0 }, null);
            if (al.timer >= al.duration) dismissAllyImago(false);
          }
        } else if (isLeo) {
          const lEv = leoAnim.lastCombatEvents;
          if (lEv) {
            for (const ls of lEv.laserShots || []) {
              activeLeoLasers.push({
                owner: 'leo', origin: ls.origin.slice(), pos: ls.origin.slice(),
                dir: v3.norm(ls.dir), speed: 44.0, boltLen: 3.8, distTraveled: 0, age: 0, life: 0.375, seed: Math.random() * 10.0
              });
            }
            for (const m of lEv.mirages) {
              activeLeoMirages.push({
                targetKey: 'leo',
                origin: m.origin.slice(),
                pos: [leoAnim.pos[0] + Math.sin(leoAnim.yaw) * 6.5, leoAnim.pos[1], leoAnim.pos[2] + Math.cos(leoAnim.yaw) * 6.5],
                age: 0, life: 3.6, tickTimer: 0.25, interrupted: false
              });
            }
            for (const ss of lEv.shineStrikes) {
              const tp = ss.targetPos;
              audio.playExplosion(1.0);
              state.shake = 0.85;
              spawnShockRing([tp[0], tp[1] + 0.15, tp[2]], [1.0, 0.94, 0.55], 11.0, 0.65);
              spawnImpactFlare([tp[0], tp[1] + 1.2, tp[2]], [1.0, 0.96, 0.72], 3.4, 8.8, 0.52);
              spawnPuff([tp[0], tp[1] + 0.8, tp[2]], 22, {
                kind: 'fireball', speed: 8.5, upSpeed: 9.5, spread: 2.4, gravity: -2.0,
                size0: 1.4, size1: 4.8, color: [1.2, 0.78, 0.18, 0.92], life: 1.10
              });
            }
          }
          for (let i = activeLeoLasers.length - 1; i >= 0; i--) {
            const b = activeLeoLasers[i];
            b.age += effDt;
            const step = b.speed * effDt;
            b.pos[0] += b.dir[0] * step; b.pos[1] += b.dir[1] * step; b.pos[2] += b.dir[2] * step;
            b.distTraveled += step;
            if (b.age >= b.life) activeLeoLasers.splice(i, 1);
          }
          for (let i = activeLeoMirages.length - 1; i >= 0; i--) {
            activeLeoMirages[i].age += effDt;
            if (activeLeoMirages[i].age >= activeLeoMirages[i].life) activeLeoMirages.splice(i, 1);
          }
        } else if (isKiryu) {
          const kEv = kiryuAnim.lastCombatEvents;
          if (kEv) {
            for (const st of kEv.stomps || []) {
              const stInt = st.intensity || (st.heavy ? 1.0 : 0.85);
              audio.playMechStomp(stInt, false);
              if (state.showcase.envMode !== 'studio') handleSurfaceImpact(st.pos, stInt * 0.85);
              state.shake = Math.max(state.shake, st.heavy ? 0.28 : 0.085);
              if (st.heavy) spawnShockRing(st.pos, [0.55, 0.92, 1.0], 3.8, 0.36);
            }
            for (const sr of kEv.slashRibbons || []) {
              activeKiryuRibbons.push({ pos: sr.pos.slice(), yaw: sr.yaw, tilt: sr.tilt, dirSign: sr.dirSign, radius: sr.radius, isFinisher: !!sr.isFinisher, age: 0, life: 0.34 });
              audio.playLaserSlash(!!sr.isFinisher);
              state.shake = Math.max(state.shake, sr.isFinisher ? 0.22 : 0.14);
            }
            for (const rs of kEv.railShots || []) {
              activeKiryuRails.push({ owner: 'kiryu', p0: rs.pos.slice(), p1: v3.add(rs.pos, v3.scale(rs.dir, 18.0)), age: 0, life: 0.14 });
            }
            for (const rk of kEv.rocketShots || []) {
              const spread = [(Math.random() - 0.5) * 1.4, (Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 1.4];
              const fwdX = Math.sin(kiryuAnim.yaw), fwdZ = Math.cos(kiryuAnim.yaw);
              const showTarget = [kiryuAnim.pos[0] + fwdX * 13.5 + spread[0], 1.8 + spread[1], kiryuAnim.pos[2] + fwdZ * 13.5 + spread[2]];
              activeKiryuRockets.push({ owner: 'kiryu', pos: rk.pos.slice(), dir: rk.dir.slice(), speed: 22.0, dmg: rk.dmg, age: 0, life: 1.65, smokeAcc: 0, spread, showTarget });
              audio.playExplosion(0.32);
              spawnPuff(rk.pos, 4, { speed: 1.4, upSpeed: 1.8, spread: 0.35, gravity: -0.5, size0: 0.28, size1: 1.45, color: [0.92, 0.95, 0.98, 0.65], life: 0.72 });
            }
          }
          if (kiryuAnim.oralMaser.beamPower > 0.05) {
            kiryuOralHit = v3.add(kiryuAnim.oralMaser.muzzleWorldPos, v3.scale(kiryuAnim.oralMaser.beamDirWorld, 18.0));
          }
          if (kiryuAnim.absZero.chargePower > 0.05) {
            state.shake = Math.max(state.shake, 0.06 + 0.12 * kiryuAnim.absZero.chargePower);
          }
          if (kiryuAnim.absZero.firingPower > 0.05) {
            kiryuAbsZeroHit = v3.add(kiryuAnim.absZero.muzzleWorldPos, v3.scale(kiryuAnim.absZero.beamDirWorld, 15.0));
            state.shake = Math.max(state.shake, 0.26 * kiryuAnim.absZero.firingPower);
            if (Math.random() < effDt * 22.0) {
              spawnPuff(kiryuAbsZeroHit, 2, { speed: 2.8, upSpeed: 2.2, spread: 0.9, gravity: -0.6, size0: 0.45, size1: 2.2, color: [0.76, 0.97, 1.0, 0.68], life: 0.58 });
            }
          }
          if (kiryuAnim.thruster && kiryuAnim.thruster.active && Math.random() < effDt * 28.0) {
            for (const np of [kiryuAnim.thruster.nozzleL, kiryuAnim.thruster.nozzleR]) {
              spawnPuff(np, 1, { speed: 1.8, upSpeed: -1.4, spread: 0.22, gravity: -0.4, size0: 0.18, size1: 0.88, color: [0.80, 0.94, 1.0, 0.52], life: 0.42 });
            }
          }
          for (let i = activeKiryuRails.length - 1; i >= 0; i--) { activeKiryuRails[i].age += effDt; if (activeKiryuRails[i].age >= activeKiryuRails[i].life) activeKiryuRails.splice(i, 1); }
          for (let i = activeKiryuRibbons.length - 1; i >= 0; i--) { activeKiryuRibbons[i].age += effDt; if (activeKiryuRibbons[i].age >= activeKiryuRibbons[i].life) activeKiryuRibbons.splice(i, 1); }
          for (let i = activeKiryuRockets.length - 1; i >= 0; i--) {
            const rk = activeKiryuRockets[i];
            rk.age += effDt;
            // 2-Phase Homing in Showcase: Launch cleanly upward along barrel (0..0.22s) -> Curve & dive onto forward target zone!
            if (rk.age >= 0.22 && rk.showTarget) {
              rk.speed = Math.min(34.0, rk.speed + 28.0 * effDt);
              const toT = v3.norm(v3.sub(rk.showTarget, rk.pos));
              const turnK = Math.min(1.0, effDt * (5.0 + (rk.age - 0.22) * 8.5));
              rk.dir = v3.norm(v3.lerp(rk.dir, toT, turnK));
            }
            rk.pos[0] += rk.dir[0] * rk.speed * effDt; rk.pos[1] += rk.dir[1] * rk.speed * effDt; rk.pos[2] += rk.dir[2] * rk.speed * effDt;
            rk.smokeAcc += effDt;
            if (rk.smokeAcc > 0.025) {
              rk.smokeAcc = 0;
              spawnPuff(rk.pos, 1, { speed: 0.4, upSpeed: 0.6, spread: 0.15, gravity: -0.2, size0: 0.14, size1: 0.68, color: [0.90, 0.93, 0.96, 0.50], life: 0.52 });
            }
            const hitDemo = rk.showTarget && v3.dist(rk.pos, rk.showTarget) < 1.1;
            if (hitDemo || rk.age >= rk.life) {
              if (hitDemo) {
                audio.playExplosion(0.36);
                spawnShockRing(rk.pos, [1.0, 0.72, 0.28], 2.4, 0.26);
                spawnImpactFlare(rk.pos, [1.0, 0.85, 0.45], 0.8, 2.0, 0.18);
                spawnPuff(rk.pos, 6, { kind: 'fireball', speed: 3.5, upSpeed: 3.2, spread: 0.4, gravity: -1.2, size0: 0.35, size1: 1.45, color: [1.1, 0.62, 0.18, 0.82], life: 0.45 });
              }
              activeKiryuRockets.splice(i, 1);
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

        // Gentle atmospheric Ginza smoke (ONLY on 1949 Ginza & skipped in clean Neutral-Grey Studio Showcase Mode!)
        if (state.showcase.envMode !== 'studio' && (env.theme || 0) === 0 && env.craters && env.craters.length > 0) {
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
            const shOff = state.playerRole === 'kiryu' ? 1.48 : 0.65;
            const targetCamYaw = Math.atan2(dxF, dzF) + Math.PI + Math.atan2(shOff, Math.max(3.2, hDist));
            const yDiff = Math.atan2(Math.sin(targetCamYaw - cam.wantYaw), Math.cos(targetCamYaw - cam.wantYaw));
            cam.wantYaw += yDiff * (1.0 - Math.exp(-3.6 * dt));
            const targetPitch = clamp(0.19 - Math.atan2((foeAnim.pos[1] - meAnim.pos[1]) * 0.50, Math.max(4.5, hDist)), -0.02, 0.34);
            cam.wantPitch = lerp(cam.wantPitch, targetPitch, 1.0 - Math.exp(-2.2 * dt));
          }
        }

        // Continuous smooth edge-turn when cursor is unlocked near left/right screen edge (infinite 360° turning!)
        if (!state.aim.pointerLocked && hoverTrack.edgeTurn && !(state.winner && !(state.koSlowMoTimer > 0))) {
          cam.wantYaw += hoverTrack.edgeTurn * 2.55 * dt;
          manualLookTimer = 1.0;
        }

        const camDamp = bMode === 'firing' ? 3.50 : bMode === 'charging' ? 4.80 : 8.50;
        const maxYawRate = bMode === 'firing' ? 1.35 : bMode === 'charging' ? 2.40 : 5.40;
        const maxPitchRate = bMode === 'firing' ? 0.90 : bMode === 'charging' ? 1.65 : 3.40;

        const yawErr = Math.atan2(Math.sin(cam.wantYaw - cam.yaw), Math.cos(cam.wantYaw - cam.yaw));
        const desiredYawStep = yawErr * (1.0 - Math.exp(-camDamp * dt));
        cam.yaw += clamp(desiredYawStep, -maxYawRate * dt, maxYawRate * dt);

        const pitchErr = cam.wantPitch - cam.pitch;
        const desiredPitchStep = pitchErr * (1.0 - Math.exp(-camDamp * dt));
        cam.pitch = clamp(cam.pitch + clamp(desiredPitchStep, -maxPitchRate * dt, maxPitchRate * dt), -0.34, 1.06);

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
      const playerAimPitch = clamp(cam.pitch - 0.12, -0.52, 0.98);
      // Map HDRI / GLB / Kiryu Loading Transition Gate: hold intro & input until all assets are uploaded and rendered!
      if (state.mapLoading && state.mapLoading.active) {
        state.mapLoading.timer += dt;
        const prog = getMapLoadingProgress();
        const targetPct = prog.ready ? 100 : Math.max(8, Math.min(96, prog.pct));
        state.mapLoading.progress = Math.max(state.mapLoading.progress || 0, targetPct);
        if (prog.ready) {
          state.mapLoading.settledFrames = (state.mapLoading.settledFrames || 0) + 1;
        }
        const minHold = state.mapLoading.minHold || 0.35;
        if ((state.mapLoading.settledFrames >= 4 && state.mapLoading.timer >= minHold) || state.mapLoading.timer >= 15.0) {
          state.mapLoading.progress = 100;
          state.mapLoading.active = false;
        }
      }

      // Battle Mode Intro Countdown ("1949 銀座" + BOTH Active Kaiju Skyward Roars! -> "FIGHT!" 1.0s -> Combat Unlock!)
      if (state.battleIntro.active && !(state.mapLoading && state.mapLoading.active)) {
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
            audio.playRoar(getSpecies(state.playerRole));
            state.shake = Math.max(state.shake, 0.32);
          }
          if (!state.battleIntro.kgRoarPlayed && bt >= 0.26) {
            state.battleIntro.kgRoarPlayed = true;
            audio.playRoar(getSpecies(state.opponentRole));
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

      const introLocked = !!state.battleIntro.active || !!(state.mapLoading && state.mapLoading.active);
      const pInput = introLocked ? { worldMoveX: 0, worldMoveZ: 0, forward: 0, turn: 0, hoverHeld: false } : {
        worldMoveX: wmx,
        worldMoveZ: wmz,
        forward: moveFwd,
        turn: 0,
        hoverHeld: !!(keys['Space'] || touchJumpHeld),
        aimYaw: state.cameraMode === 'follow' ? playerAimYaw : undefined,
        aimPitch: state.cameraMode === 'follow' ? playerAimPitch : 0,
        aimWorldPt: (state.cameraMode === 'follow' && state.aim.worldPt) ? state.aim.worldPt : undefined
      };

      // Kiryu Q now fires instant auto-homing rockets on press (pre-lock-on hold removed)
      if (state.aim && state.aim.rocketLock) {
        const rl = state.aim.rocketLock;
        rl.active = false;
        rl.progress = 0;
        rl.targetInCone = false;
        rl.beepTimer = 0;
      }

      const activeRoles = getActiveRoles();
      const gzActive = isRoleActive('godzilla');
      const kgActive = isRoleActive('ghidorah');
      const mlActive = isRoleActive('mothra') && !!mlAnim;
      const leoActive = isRoleActive('leo') && !!leoAnim;
      const kiryuActive = isRoleActive('kiryu') && !!kiryuAnim;
      const mirrorActive = isRoleActive('mirror') && !!state.fighters.mirror.anim;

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
        if (ft.shock && ft.shock.active) {
          ft.shock.timer -= dt;
          // Rapid high-voltage twitching spasm + crackling blue-white electric sparks!
          ft.anim.yaw += Math.sin(simTime * 54.0 + (rk === 'ghidorah' ? 2.1 : 0)) * 0.036;
          if (Math.random() < dt * 26.0) {
            spawnPuff(getTargetCenter(rk), 2, {
              kind: 'spark', speed: 5.5, upSpeed: 3.4, spread: 1.25, gravity: 4.5,
              size0: 0.22, size1: 0.05, color: [0.45, 0.95, 1.6, 1.0], life: 0.26
            });
          }
          if (ft.shock.timer <= 0) {
            ft.shock.active = false;
            ft.shock.timer = 0;
          }
        }
        if (ft.webSlow.timer > 0) {
          ft.webSlow.timer = Math.max(0, ft.webSlow.timer - dt);
        }
      }

      const getSupportSurfaceAt = (x, z, curY) => {
        let bestY = env.getGroundHeight ? env.getGroundHeight(x, z) : 0.0;
        let roofBld = null;
        if (env.buildings) {
          for (let i = 0; i < env.buildings.length; i++) {
            const b = env.buildings[i];
            if (b.destroyed || b.kind === 'tree' || !b.h || b.h < 0.45) continue;
            if (Math.abs(x - b.x) <= b.halfX + 0.55 && Math.abs(z - b.z) <= b.halfZ + 0.55) {
              const bTop = (b.baseY || 0.0) + b.h;
              if (curY >= bTop - 0.72 && bTop > bestY) {
                bestY = bTop;
                roofBld = b;
              }
            }
          }
        }
        return { y: bestY, roofBld };
      };

      const buildFighterInput = (rk) => {
        const ft = state.fighters[rk];
        const useAI = (state.playerRole !== rk) || !!state.playerAutoPilot;
        const raw = introLocked ? {} : (useAI ? computeAIInput(dt, rk) : Object.assign({}, pInput));
        const sup = getSupportSurfaceAt(ft.anim.pos[0], ft.anim.pos[2], ft.anim.pos[1]);
        raw.groundY = sup.y;
        raw.waterDepth = sup.roofBld ? 0.0 : (env.getWaterDepth ? env.getWaterDepth(ft.anim.pos[0], ft.anim.pos[2]) : 0.0);
        // Physical Rooftop Structural Load Collapse (gentle standing wear: ~10s ordinary, ~28s large, ~42s grand castle!)
        if (sup.roofBld && Math.abs(ft.anim.pos[1] - sup.y) < 0.45) {
          const b = sup.roofBld;
          const isGrandCastle = (b.maxHp >= 500);
          const isMega = (b.maxHp > 130) || b.kind === 'castle' || b.kind === 'historic_long';
          const holdSec = isGrandCastle ? 42.0 : (isMega ? 28.0 : 10.0);
          const weightDrain = (b.maxHp / holdSec) * dt;
          damageBuilding(b, weightDrain, false, false);
          if (Math.random() < dt * 5.0) {
            spawnPuff([ft.anim.pos[0] + (Math.random() - 0.5) * 1.4, sup.y - 0.1, ft.anim.pos[2] + (Math.random() - 0.5) * 1.4], 1, {
              speed: 1.6, upSpeed: 0.6, spread: 0.5, gravity: 2.5,
              size0: 0.25, size1: 0.75, color: [0.48, 0.46, 0.42, 0.48], life: 0.55
            });
          }
        }
        const airborne = (ft.anim.flight && ft.anim.flight.airborne) || (ft.anim.jump && ft.anim.jump.airborne) || (ft.anim.pos[1] > raw.groundY + 0.55);
        ft.inMud = !airborne && !sup.roofBld && !!(env.isMudAt && env.isMudAt(ft.anim.pos[0], ft.anim.pos[2]));
        if ((ft.cocoon && ft.cocoon.active) || (ft.shock && ft.shock.active)) {
          raw.worldMoveX = 0; raw.worldMoveZ = 0; raw.forward = 0; raw.turn = 0;
          raw.cocooned = true;
        } else {
          let spdMul = 1.0;
          if (ft.webSlow && ft.webSlow.timer > 0) {
            // Q Spiderweb Slow: 50% movement & turn reduction for 5 seconds!
            spdMul *= 0.5;
            if (raw.turn) raw.turn *= 0.5;
          }
          if (ft.inMud) {
            // Forest Mud Patch Slow: -20% ground movement speed + subtle mud-splatter puffs!
            spdMul *= 0.80;
            const moving = Math.hypot(raw.worldMoveX || 0, raw.worldMoveZ || 0) > 0.15 || Math.abs(raw.forward || 0) > 0.15;
            if (moving && Math.random() < dt * 7.5) {
              spawnPuff([ft.anim.pos[0] + (Math.random() - 0.5) * 1.1, raw.groundY + 0.08, ft.anim.pos[2] + (Math.random() - 0.5) * 1.1], 1, {
                speed: 1.4, upSpeed: 1.5, spread: 0.3, gravity: 5.5,
                size0: 0.14, size1: 0.34, color: [0.24, 0.17, 0.11, 0.58], life: 0.34
              });
            }
          }
          if (spdMul !== 1.0) {
            if (raw.worldMoveX) raw.worldMoveX *= spdMul;
            if (raw.worldMoveZ) raw.worldMoveZ *= spdMul;
            if (raw.forward) raw.forward *= spdMul;
          }
        }
        return raw;
      };

      const gzInput = gzActive ? buildFighterInput('godzilla') : { groundY: 0, waterDepth: 0 };
      const kgInput = kgActive ? buildFighterInput('ghidorah') : { groundY: 0, waterDepth: 0 };
      const mlInput = mlActive ? buildFighterInput('mothra')   : { groundY: 0, waterDepth: 0 };
      const leoInput = leoActive ? buildFighterInput('leo')    : { groundY: 0, waterDepth: 0 };
      const kiryuInput = kiryuActive ? buildFighterInput('kiryu') : { groundY: 0, waterDepth: 0 };
      const mirrorInput = mirrorActive ? buildFighterInput('mirror') : { groundY: 0, waterDepth: 0 };

      const gzPx0 = gzAnim.pos[0], gzPz0 = gzAnim.pos[2];
      const kgPx0 = kgAnim.pos[0], kgPz0 = kgAnim.pos[2];
      if (gzActive) gzAnim.update(dt, gzInput, env.buildings);
      if (kgActive) kgAnim.update(dt, kgInput, env.buildings);
      if (mlActive) mlAnim.update(dt, mlInput, env.buildings);
      if (leoActive) leoAnim.update(dt, leoInput, env.buildings);
      if (kiryuActive) kiryuAnim.update(dt, kiryuInput, env.buildings);
      if (mirrorActive) state.fighters.mirror.anim.update(dt, mirrorInput, env.buildings);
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
          if (Math.random() < dt * 16.0) {
            spawnPuff([gzAnim.pos[0], gzAnim.groundY + 0.18, gzAnim.pos[2]], 3, {
              speed: 3.4, upSpeed: 1.5, spread: 1.2, gravity: 1.5,
              size0: 0.55, size1: 2.0, color: [0.34, 0.33, 0.31, 0.45], life: 0.75
            });
          }
          const dFoe = Math.hypot(gzFoeAnim.pos[0] - gc.pos[0], gzFoeAnim.pos[2] - gc.pos[2]);
          if (dFoe < gc.radius && (gzFoeAnim.pos[1] - gzFoeAnim.groundY) < 3.4) {
            if (gc.onHit) gc.onHit();
            const kDir = v3.norm([gzFoeAnim.pos[0] - gzAnim.pos[0], 0, gzFoeAnim.pos[2] - gzAnim.pos[2]]);
            const wasInvuln = gzFoeKey === 'ghidorah' && typeof kgAnim.isInvulnerable === 'function' && kgAnim.isInvulnerable();
            audio.playStomp(1.25, false);
            applyDamage(gzFoeKey, gc.dmg, gc.stagger, getTargetCenter(gzFoeKey), kDir, [0.95, 0.75, 0.40]);
            state.shake = Math.max(state.shake, 0.76);
            spawnShockRing([gc.pos[0], gc.pos[1], gc.pos[2]], [0.55, 0.92, 1.0], 4.2, 0.34);
            if (!wasInvuln && typeof gzFoeAnim.applyLaunchImpulse === 'function') {
              gzFoeAnim.applyLaunchImpulse(kDir[0] * gc.knockback * 2.0, kDir[2] * gc.knockback * 2.0, 0.85);
            }
          }
          for (const b of env.buildings) {
            if (!b.destroyed && Math.hypot(gc.pos[0] - b.x, gc.pos[2] - b.z) < b.halfX + 2.4) damageBuilding(b, 95, false, false);
          }
          if (env.traps) {
            for (const tr of env.traps) {
              if (!tr.triggered && Math.hypot(gc.pos[0] - tr.x, gc.pos[2] - tr.z) < tr.radius + 2.2) detonateTrap(tr);
            }
          }
        }
      }
      if (gzEv.tailWhipHits) {
        for (const tw of gzEv.tailWhipHits) {
          state.shake = Math.max(state.shake, 0.48);
          if (env.isWaterAt(tw.pos[0], tw.pos[2])) {
            audio.playStomp(1.4, true);
            spawnWaterSplash(tw.pos, 1.95, { plumes: 10, drops: 42, spread: 2.4 });
          } else {
            spawnPuff([tw.pos[0], gzAnim.groundY + 0.25, tw.pos[2]], 22, {
              speed: 5.2, upSpeed: 1.8, spread: 2.8, gravity: 1.5,
              size0: 0.75, size1: 2.85, color: [0.34, 0.33, 0.31, 0.55], life: 1.05
            });
          }
          const dFoe = Math.hypot(gzFoeAnim.pos[0] - tw.pos[0], gzFoeAnim.pos[2] - tw.pos[2]);
          if (dFoe < tw.radius && (gzFoeAnim.pos[1] - gzFoeAnim.groundY) < 3.8) {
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
        if (v3.dist(bh.pos, foeCenter) < 3.95) {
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
        const overWater = env.isWaterAt(wg.pos[0], wg.pos[2]);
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
        if (sl.type === 'gravitySlam') {
          audio.playCrashCollapse();
          state.shake = Math.max(state.shake, 0.72);
          applyDamage('ghidorah', 75, 0, getTargetCenter('ghidorah'), null, [0.35, 0.82, 1.0], { ignoreDownMult: true });
        } else if (sl.type === 'jumpLand') {
          const dFoe = Math.hypot(kgFoeAnim.pos[0] - sl.pos[0], kgFoeAnim.pos[2] - sl.pos[2]);
          if (dFoe < 4.5 && kgFoeAnim.pos[1] - kgFoeAnim.groundY < 1.5) {
            applyDamage(kgFoeKey, 46, 26, getTargetCenter(kgFoeKey), v3.norm([kgFoeAnim.pos[0] - sl.pos[0], 0, kgFoeAnim.pos[2] - sl.pos[2]]), [1.0, 0.78, 0.22]);
          }
        }
      }
      for (const bs of kgEv.biteSnaps) {
        audio.playBiteSnap(bs.isFinisher);
        const foeCenter = getTargetCenter(kgFoeKey);
        if (v3.dist(bs.pos, foeCenter) < 4.15) {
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
          if (state.playerRole === 'ghidorah' && !state.playerAutoPilot && state.cameraMode === 'follow') {
            const aimVec = v3.sub(state.aim.worldPt, ro);
            const aimDist = v3.len(aimVec);
            if (aimDist > 0.35) {
              const toAim = v3.scale(aimVec, 1 / aimDist);
              const fwdX = Math.sin(kgAnim.yaw), fwdZ = Math.cos(kgAnim.yaw);
              const horizFwd = toAim[0] * fwdX + toAim[2] * fwdZ;
              if (horizFwd > 0.14) {
                rd = v3.norm(v3.lerp(rd, toAim, 0.96));
              }
            }
          } else {
            const toFoe = v3.norm(v3.sub(foeBodyCenter, ro));
            if (v3.dot([rd[0], 0, rd[2]], [toFoe[0], 0, toFoe[2]]) > 0.55) {
              rd = v3.norm(v3.lerp(rd, toFoe, 0.88));
            }
          }
          let bestT = 26.0;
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
            const bY = b.baseY || 0.0;
            const tb = rayBoxHitWithNormal(ro, rd, [b.x - b.halfX, bY, b.z - b.halfZ], [b.x + b.halfX, bY + b.h, b.z + b.halfZ], bestT);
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
          const impactGroundY = env.getGroundHeight ? env.getGroundHeight(kgBlueGravHit[0], kgBlueGravHit[2]) : 0.0;
          gw.fieldCenter = [kgBlueGravHit[0], impactGroundY, kgBlueGravHit[2]];

          const splashDistFoe = Math.hypot(kgFoeAnim.pos[0] - kgBlueGravHit[0], kgFoeAnim.pos[2] - kgBlueGravHit[2]);
          if (!gw.grabEmitted && (directHitFoe || (gw.timer >= 0.18 && splashDistFoe <= gw.fieldRadius * 0.92))) {
            const vortexCenter = splashDistFoe <= gw.fieldRadius
              ? [kgFoeAnim.pos[0], kgFoeAnim.groundY, kgFoeAnim.pos[2]]
              : [kgBlueGravHit[0], impactGroundY, kgBlueGravHit[2]];
            let caught = false;
            if ((directHitFoe || splashDistFoe <= gw.fieldRadius) && (kgFoeAnim.pos[1] - kgFoeAnim.groundY) < 5.4) {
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
            : [fc[0], (env.getGroundHeight ? env.getGroundHeight(fc[0], fc[2]) : 0.0) + 1.5, fc[2]];
        }

        if (gw.vortexPower > 0.2) {
          const foeLifted = kgFoeAnim.gravLift && kgFoeAnim.gravLift.active;
          const fc = foeLifted ? [kgFoeAnim.pos[0], kgFoeAnim.groundY, kgFoeAnim.pos[2]] : gw.fieldCenter;
          const fr = gw.fieldRadius;
          const gy = env.getGroundHeight ? env.getGroundHeight(fc[0], fc[2]) : 0.0;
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
        if (dFoe <= gr && (kgFoeAnim.pos[1] - kgFoeAnim.groundY) < 5.4) {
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

      // Hold RMB auto rapid-fire for Mothra Larva silk & Mothra Leo Cross Heat Laser!
      if (rmbHeld && !introLocked && !state.winner) {
        if (state.playerRole === 'mothra' && mlActive && mlAnim.silk.state === 'idle' && mlAnim.silk.cooldownLeft <= 0) {
          triggerPlayerBreath();
        } else if (state.playerRole === 'leo' && leoActive && leoAnim.crossLaser.state === 'idle' && leoAnim.crossLaser.cooldownLeft <= 0) {
          triggerPlayerBreath();
        }
      }

      // Process Mothra Larva Ram, Jump Landing, Q Spiderweb Projectile & RMB Rapid Silk Spray!
      if (mlActive) {
        const mlFoeKey = getFoeKey('mothra');
        const mlFoeAnim = state.fighters[mlFoeKey].anim;
        const mlEv = mlAnim.lastCombatEvents;
        const mlFwdX = Math.sin(mlAnim.yaw), mlFwdZ = Math.cos(mlAnim.yaw);
        const mlFwdHoriz = [mlFwdX, 0, mlFwdZ];

        // True-crosshair forward-only aim helper: follows steep downward/upward camera pitch cleanly while never spraying backward!
        const computeMothraForwardAim = (ro, foeCtr) => {
          const toFoe = v3.sub(foeCtr, ro);
          const foeDist = v3.len(toFoe);
          const toFoeDir = foeDist > 0.15 ? v3.scale(toFoe, 1 / foeDist) : mlFwdHoriz;
          const foeInFrontOfMouth = (toFoeDir[0] * mlFwdX + toFoeDir[2] * mlFwdZ) > 0.08;
          if (state.playerRole === 'mothra' && !state.playerAutoPilot && state.cameraMode === 'follow') {
            const camFwd = v3.norm([-Math.sin(cam.yaw) * Math.cos(cam.pitch), -Math.sin(cam.pitch), -Math.cos(cam.yaw) * Math.cos(cam.pitch)]);
            const aimVec = v3.sub(state.aim.worldPt, ro);
            const aimDist = v3.len(aimVec);
            const toAimDir = aimDist > 0.25 ? v3.scale(aimVec, 1 / aimDist) : camFwd;
            const aimHorizFwd = toAimDir[0] * mlFwdX + toAimDir[2] * mlFwdZ;
            const aimInFrontOfMouth = aimHorizFwd > 0.06;
            let dir = camFwd;
            if (state.aim.lockedOnEnemy && aimInFrontOfMouth) {
              dir = toAimDir;
            } else if (aimInFrontOfMouth && aimDist > 1.2) {
              dir = toAimDir;
              if (foeInFrontOfMouth && foeDist < 15.0 && v3.dot(toAimDir, toFoeDir) > 0.90) {
                dir = v3.norm(v3.lerp(toAimDir, toFoeDir, 0.72));
              }
            } else if (foeInFrontOfMouth && foeDist < 15.0) {
              dir = toFoeDir;
            }
            if ((dir[0] * mlFwdX + dir[2] * mlFwdZ) < 0.06) {
              dir = v3.norm([mlFwdX * Math.cos(cam.pitch), clamp(-Math.sin(cam.pitch), -0.82, 0.55), mlFwdZ * Math.cos(cam.pitch)]);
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
            const bY = b.baseY || 0.0;
            const tb = rayBoxHitWithNormal(ro, rd, [b.x - b.halfX, bY, b.z - b.halfZ], [b.x + b.halfX, bY + b.h, b.z + b.halfZ], bestT);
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
          const kgLiftedFoe = state.fighters[getFoeKey('ghidorah')] && state.fighters[getFoeKey('ghidorah')].anim;
          const fc = (kgLiftedFoe && kgLiftedFoe.gravLift && kgLiftedFoe.gravLift.active)
            ? [kgLiftedFoe.pos[0], 0, kgLiftedFoe.pos[2]]
            : kgAnim.gravWave.fieldCenter;
          rk.pos[0] = lerp(rk.pos[0], fc[0] + Math.cos(rk.angle0) * rk.radius, 1 - Math.exp(-4.0 * dt));
          rk.pos[2] = lerp(rk.pos[2], fc[2] + Math.sin(rk.angle0) * rk.radius, 1 - Math.exp(-4.0 * dt));
          const gy = env.getGroundHeight ? env.getGroundHeight(rk.pos[0], rk.pos[2]) : 0.0;
          rk.pos[1] = lerp(rk.pos[1], gy + rk.targetH, 1 - Math.exp(-3.4 * dt));
        } else {
          rk.velY -= 25.0 * dt;
          rk.pos[1] += rk.velY * dt;
          const gy = env.getGroundHeight ? env.getGroundHeight(rk.pos[0], rk.pos[2]) : 0.0;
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
        const origRd = gzAnim.breath.beamDirWorld;
        let rd = origRd;
        const fwdX = Math.sin(gzAnim.yaw), fwdZ = Math.cos(gzAnim.yaw);
        if (state.playerRole === 'godzilla' && !state.playerAutoPilot && state.cameraMode === 'follow') {
          const aimVec = v3.sub(state.aim.worldPt, ro);
          const aimDist = v3.len(aimVec);
          const toAim = aimDist > 0.25 ? v3.scale(aimVec, 1 / aimDist) : origRd;
          const aimHorizFwd = toAim[0] * fwdX + toAim[2] * fwdZ;
          const toFoe = v3.sub(gzFoeTarget, ro);
          const foeDist = v3.len(toFoe);
          const toFoeDir = foeDist > 0.15 ? v3.scale(toFoe, 1 / foeDist) : origRd;
          const foeHorizFwd = toFoeDir[0] * fwdX + toFoeDir[2] * fwdZ;
          if (state.aim.lockedOnEnemy && aimDist > 0.4 && aimHorizFwd > 0.14) {
            // Exact true-crosshair lock when target point is in front of muzzle (never flips backward at 0-distance!)
            rd = v3.norm(v3.lerp(origRd, toAim, 0.98));
          } else if (aimDist > 1.2 && aimHorizFwd > 0.14) {
            rd = v3.norm(v3.lerp(origRd, toAim, 0.96));
            if (foeDist < 14.0 && foeHorizFwd > 0.18 && v3.dot(rd, toFoeDir) > 0.93) {
              rd = v3.norm(v3.lerp(rd, toFoeDir, 0.65));
            }
          } else if (foeDist < 10.0 && foeHorizFwd > 0.22 && v3.dot(origRd, toFoeDir) > 0.65) {
            rd = v3.norm(v3.lerp(origRd, toFoeDir, 0.85));
          }
        } else {
          const toFoe = v3.sub(gzFoeTarget, ro);
          const foeDist = v3.len(toFoe);
          const toFoeDir = foeDist > 0.2 ? v3.scale(toFoe, 1 / foeDist) : origRd;
          if ((toFoeDir[0] * fwdX + toFoeDir[2] * fwdZ) > 0.25 && v3.dot([origRd[0], 0, origRd[2]], [toFoeDir[0], 0, toFoeDir[2]]) > 0.72) {
            rd = v3.norm(v3.lerp(origRd, toFoeDir, 0.72));
          }
        }
        // Ironclad forward-hemisphere guard: beam can NEVER fire backward through Godzilla's own skull at 0-distance!
        if ((rd[0] * fwdX + rd[2] * fwdZ) < 0.12) {
          rd = origRd;
        }

        const isGzOverRange = !!(gzAnim.overheatMode || gzAnim.breath.previewEmberLock);
        let bestT = isGzOverRange ? 42.0 : 36.0;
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
          const bY = b.baseY || 0.0;
          const tb = rayBoxHitWithNormal(ro, rd, [b.x - b.halfX, bY, b.z - b.halfZ], [b.x + b.halfX, bY + b.h, b.z + b.halfZ], bestT);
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
        const isGzOver = !!(gzAnim.overheatMode || gzAnim.breath.previewEmberLock);
        const tFoe = raySphereHit(ro, rd, gzFoeTarget, getTargetRadius(gzFoeKey) + 0.25, bestT);
        const alGz = state.allyImago;
        const tAllyGz = (alGz.active && alGz.ownerRole !== 'godzilla' && alGz.anim)
          ? raySphereHit(ro, rd, [alGz.anim.pos[0], alGz.anim.pos[1] + 0.2, alGz.anim.pos[2]], 2.05, tFoe !== null ? tFoe : bestT)
          : null;
        if (tAllyGz !== null) {
          bestT = tAllyGz;
          hitBuilding = null; hitTrap = null; hitSurfaceKind = null;
          const hitPt = v3.add(ro, v3.scale(rd, bestT));
          const sparkCol = isGzOver ? [1.0, 0.28, 0.85] : [0.25, 0.86, 1.0];
          const beamDps = isGzOver ? 162 : 128;
          damageAllyImago(beamDps * dt * gzAnim.breath.beamPower, hitPt, sparkCol, true);
        } else if (tFoe !== null) {
          bestT = tFoe;
          hitBuilding = null; hitTrap = null; hitSurfaceKind = null;
          const hitPt = v3.add(ro, v3.scale(rd, bestT));
          const sparkCol = isGzOver ? [1.0, 0.28, 0.85] : [0.25, 0.86, 1.0];
          const beamDps = isGzOver ? 162 : 128;
          applyDamage(gzFoeKey, beamDps * dt * gzAnim.breath.beamPower, 52 * dt, Math.random() < 0.35 ? hitPt : null, [rd[0], 0, rd[2]], sparkCol, { isBeam: true, beamOrigin: ro });
        } else if (hitTrap) {
          detonateTrap(hitTrap);
        } else if (hitBuilding) {
          damageBuilding(hitBuilding, (isGzOver ? 120 : 95) * dt * gzAnim.breath.beamPower, true, false);
        }
        gzBeamHit = v3.add(ro, v3.scale(rd, bestT));
        gzBreathLastHit = gzBeamHit.slice();
        gzBreathWasOver = isGzOver;
        gzBreathWasFiring = true;
        if (hitSurfaceKind) {
          recordBeamSurfaceImpact(gzBeamHit, hitSurfaceKind, hitSurfaceNormal, hitBuilding, dt, gzAnim.breath.beamPower, isGzOver ? 'magenta' : 'blue');
        }
        // Periodic localized plasma/heat detonation pulse at the hit point while firing!
        gzBreathPulseTimer -= dt;
        if (gzBreathPulseTimer <= 0 && (tFoe !== null || hitBuilding || hitSurfaceKind)) {
          gzBreathPulseTimer = 0.48;
          const pCol = isGzOver ? [1.0, 0.28, 0.88] : [0.28, 0.88, 1.0];
          spawnShockRing(gzBeamHit, pCol, isGzOver ? 3.8 : 3.2, 0.30);
          spawnImpactFlare(gzBeamHit, isGzOver ? [1.0, 0.45, 0.92] : [0.45, 0.94, 1.0], 1.4, 3.2, 0.22);
          spawnPuff(gzBeamHit, 8, {
            kind: 'fireball', speed: 4.2, upSpeed: 3.6, spread: 0.7, gravity: -1.8,
            size0: 0.75, size1: 2.35, color: isGzOver ? [1.1, 0.24, 0.65, 0.85] : [0.22, 0.78, 1.15, 0.82], life: 0.55
          });
        }
        if (Math.random() < 0.88) {
          spawnPuff(gzBeamHit, 2, {
            kind: 'streak', speed: isGzOver ? 10.5 : 8.6, upSpeed: 5.4, dir: hitSurfaceNormal, dirSpeed: 6.8,
            gravity: 16.0, bounce: 0.45, size0: 0.25, size1: 0.07,
            color: isGzOver ? [1.45, 0.34, 0.95, 1.0] : [0.35, 0.92, 1.5, 1.0], life: 0.44
          });
        }
      } else if (gzBreathWasFiring) {
        // Climactic End-of-Breath Thermal Explosion right at the final hit point!
        gzBreathWasFiring = false;
        gzBreathPulseTimer = 0;
        const bp = gzBreathLastHit;
        const isOv = gzBreathWasOver;
        const boomCol = isOv ? [1.0, 0.28, 0.85] : [0.30, 0.90, 1.0];
        audio.playExplosion(0.85);
        state.shake = Math.min(1.0, state.shake + (isOv ? 0.68 : 0.54));
        spawnShockRing(bp, boomCol, isOv ? 6.8 : 5.6, 0.44);
        spawnShockRing([bp[0], bp[1] + 0.3, bp[2]], [1.0, 0.84, 0.42], isOv ? 5.2 : 4.2, 0.36);
        spawnImpactFlare(bp, isOv ? [1.0, 0.48, 0.96] : [0.55, 0.96, 1.0], 2.2, 5.4, 0.34);
        spawnPuff(bp, 18, {
          kind: 'fireball', speed: 6.4, upSpeed: 6.2, spread: 1.2, gravity: -2.0,
          size0: 1.15, size1: 3.65, color: isOv ? [1.15, 0.25, 0.68, 0.92] : [0.95, 0.62, 0.22, 0.90], life: 0.85
        });
        spawnPuff(bp, 14, {
          kind: 'puff', speed: 4.5, upSpeed: 5.2, spread: 1.4, gravity: -0.9,
          size0: 1.2, size1: 4.2, color: [0.16, 0.15, 0.16, 0.58], life: 1.45
        });
        spawnPuff(bp, 22, {
          kind: 'streak', speed: 12.5, upSpeed: 8.5, spread: 1.0, gravity: 15.0, bounce: 0.42,
          size0: 0.28, size1: 0.08, color: isOv ? [1.5, 0.42, 1.0, 1.0] : [0.45, 0.95, 1.5, 1.0], life: 0.62
        });
        // Bonus splash explosion damage if foe is caught near the final blast point!
        const gzFoeKey = getFoeKey('godzilla');
        const foeCtr = getTargetCenter(gzFoeKey);
        const blastDist = Math.hypot(foeCtr[0] - bp[0], foeCtr[2] - bp[2]);
        if (blastDist < 5.6 && state.gameMode !== 'showcase') {
          const splash = (isOv ? 52 : 38) * (1.0 - blastDist / 6.4);
          applyDamage(gzFoeKey, splash, 22, bp, [foeCtr[0] - bp[0], 0.2, foeCtr[2] - bp[2]], boomCol, { isEnvTrap: false });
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
        const kgFwdX = Math.sin(kgAnim.yaw), kgFwdZ = Math.cos(kgAnim.yaw);
        for (let m = 0; m < 3; m++) {
          const ro = kgAnim.muzzles[m].pos;
          const origRd = kgAnim.muzzles[m].dir;
          let rd = origRd;
          if (state.playerRole === 'ghidorah' && !state.playerAutoPilot && state.cameraMode === 'follow') {
            const rgtX = Math.cos(kgAnim.yaw), rgtZ = -Math.sin(kgAnim.yaw);
            const sideAmt = m === 0 ? 0.0 : (m === 1 ? 0.26 : -0.26);
            const targetPt = [
              state.aim.worldPt[0] + rgtX * sideAmt,
              state.aim.worldPt[1] + (m === 0 ? 0.06 : -0.04),
              state.aim.worldPt[2] + rgtZ * sideAmt
            ];
            const aimVec = v3.sub(targetPt, ro);
            const aimDist = v3.len(aimVec);
            const toAim = aimDist > 0.25 ? v3.scale(aimVec, 1 / aimDist) : origRd;
            const aimHorizFwd = toAim[0] * kgFwdX + toAim[2] * kgFwdZ;
            const toFoe = v3.sub(foeTarget, ro);
            const foeDist = v3.len(toFoe);
            const toFoeDir = foeDist > 0.15 ? v3.scale(toFoe, 1 / foeDist) : origRd;
            const foeHorizFwd = toFoeDir[0] * kgFwdX + toFoeDir[2] * kgFwdZ;
            if (state.aim.lockedOnEnemy && aimDist > 0.4 && aimHorizFwd > 0.14) {
              // All 3 dragon heads converge dead-on to the crosshair when in front of muzzles (never backward at 0-distance!)
              rd = v3.norm(v3.lerp(origRd, toAim, 0.98));
            } else if (aimDist > 1.2 && aimHorizFwd > 0.14) {
              rd = v3.norm(v3.lerp(origRd, toAim, 0.96));
              if (foeDist < 14.0 && foeHorizFwd > 0.18 && v3.dot(rd, toFoeDir) > 0.93) {
                rd = v3.norm(v3.lerp(rd, toFoeDir, 0.65));
              }
            } else if (foeDist < 10.0 && foeHorizFwd > 0.22 && v3.dot(origRd, toFoeDir) > 0.65) {
              rd = v3.norm(v3.lerp(origRd, toFoeDir, 0.82));
            }
          } else {
            const toFoe = v3.sub(foeTarget, ro);
            const foeDist = v3.len(toFoe);
            const toFoeDir = foeDist > 0.2 ? v3.scale(toFoe, 1 / foeDist) : origRd;
            if ((toFoeDir[0] * kgFwdX + toFoeDir[2] * kgFwdZ) > 0.25 && v3.dot([origRd[0], 0, origRd[2]], [toFoeDir[0], 0, toFoeDir[2]]) > 0.74) {
              rd = v3.norm(v3.lerp(origRd, toFoeDir, 0.76));
            }
          }
          // Ironclad forward-hemisphere guard: dragon heads can NEVER fire backward through their own necks at 0-distance!
          if ((rd[0] * kgFwdX + rd[2] * kgFwdZ) < 0.12) {
            rd = origRd;
          }
          let bestT = 36.0;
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
            const bY = b.baseY || 0.0;
            const tb = rayBoxHitWithNormal(ro, rd, [b.x - b.halfX, bY, b.z - b.halfZ], [b.x + b.halfX, bY + b.h, b.z + b.halfZ], bestT);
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
          const tFoe = raySphereHit(ro, rd, foeTarget, getTargetRadius(kgFoeKey) + 0.25, bestT);
          const alKg = state.allyImago;
          const tAllyKg = (alKg.active && alKg.ownerRole !== 'ghidorah' && alKg.anim)
            ? raySphereHit(ro, rd, [alKg.anim.pos[0], alKg.anim.pos[1] + 0.2, alKg.anim.pos[2]], 2.05, tFoe !== null ? tFoe : bestT)
            : null;
          if (tAllyKg !== null) {
            bestT = tAllyKg;
            hitB = null; hitTr = null; hitSurfaceKind = null;
            const hitPt = v3.add(ro, v3.scale(rd, bestT));
            damageAllyImago(46 * dt * kgAnim.beam.beamPower, hitPt, [1.0, 0.82, 0.20], true);
          } else if (tFoe !== null) {
            bestT = tFoe;
            hitB = null; hitTr = null; hitSurfaceKind = null;
            const hitPt = v3.add(ro, v3.scale(rd, bestT));
            applyDamage(kgFoeKey, 46 * dt * kgAnim.beam.beamPower, 18 * dt, Math.random() < 0.22 ? hitPt : null, [rd[0], 0, rd[2]], [1.0, 0.82, 0.20], { isBeam: true, beamOrigin: ro });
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

      // Process Mothra Leo Combat Events, Cross Heat Laser Raycast, Illusion Mirage Swarm & Shine Strike Buster!
      if (leoActive) {
        const leoFoeKey = getFoeKey('leo');
        const leoFoeTarget = getTargetCenter(leoFoeKey);
        const leoFoeAnim = state.fighters[leoFoeKey] ? state.fighters[leoFoeKey].anim : null;
        const ev = leoAnim.lastCombatEvents;
        if (ev) {
          // 1) LMB Excel Dash Hit
          for (const h of ev.dashHits) {
            const dFoe = Math.hypot(leoFoeTarget[0] - h.pos[0], leoFoeTarget[2] - h.pos[2]);
            if (dFoe < getTargetRadius(leoFoeKey) + 2.8 && state.gameMode !== 'showcase') {
              audio.playExplosion(0.55);
              applyDamage(leoFoeKey, h.dmg, h.stagger, leoFoeTarget, h.dir, [0.45, 1.0, 0.65]);
            }
          }
          // 2) Q Illusion Mirage Spawn (24 swarming exploding mini-moths tracking foe for 3.6s!)
          for (const m of ev.mirages) {
            activeLeoMirages.push({
              targetKey: leoFoeKey,
              origin: m.origin.slice(),
              pos: state.gameMode === 'showcase'
                ? [leoAnim.pos[0] + Math.sin(leoAnim.yaw) * 6.5, leoAnim.pos[1], leoAnim.pos[2] + Math.cos(leoAnim.yaw) * 6.5]
                : leoFoeTarget.slice(),
              age: 0,
              life: 3.6,
              tickTimer: 0.25,
              interrupted: false
            });
          }
          // 3) F ★ 閃耀強襲爆裂 (Shine Strike Buster — Two-Zone Direct Core 240 / Outer Splash 120 Damage!)
          for (const ss of ev.shineStrikes) {
            const tp = ss.targetPos;
            audio.playExplosion(1.0);
            state.shake = 1.0;
            spawnShockRing([tp[0], tp[1] + 0.15, tp[2]], [1.0, 0.94, 0.55], 11.5, 0.65);
            spawnShockRing([tp[0], tp[1] + 0.45, tp[2]], [1.0, 0.65, 0.18], 8.2, 0.48);
            spawnImpactFlare([tp[0], tp[1] + 1.2, tp[2]], [1.0, 0.96, 0.72], 3.8, 9.5, 0.55);
            spawnPuff([tp[0], tp[1] + 0.8, tp[2]], 28, {
              kind: 'fireball', speed: 9.5, upSpeed: 10.5, spread: 2.8, gravity: -2.2,
              size0: 1.6, size1: 5.2, color: [1.2, 0.78, 0.18, 0.95], life: 1.15
            });
            spawnPuff([tp[0], tp[1] + 1.0, tp[2]], 24, {
              kind: 'streak', speed: 15.5, upSpeed: 12.0, spread: 2.2, gravity: 14.0, bounce: 0.4,
              size0: 0.34, size1: 0.10, color: [1.5, 0.95, 0.32, 1.0], life: 0.78
            });
            // Shatter Ginza buildings inside the solar detonation zone!
            for (const b of env.buildings) {
              if (b.destroyed) continue;
              const bd = Math.hypot(b.x - tp[0], b.z - tp[2]);
              if (bd < 7.2) damageBuilding(b, 260, true, false);
            }
            // Two-Zone Balanced Hitbox: Direct Core (<= 3.8m -> 240 dmg + knockdown) vs Outer Splash (3.8..8.8m -> 120 dmg!)
            if (leoFoeAnim && state.gameMode !== 'showcase') {
              const fDist = Math.hypot(leoFoeAnim.pos[0] - tp[0], leoFoeAnim.pos[2] - tp[2]);
              const kDir = v3.norm([leoFoeAnim.pos[0] - tp[0] + 0.01, 0.35, leoFoeAnim.pos[2] - tp[2]]);
              if (fDist <= 3.8) {
                const foeInvuln = (leoFoeKey === 'ghidorah' && typeof kgAnim.isInvulnerable === 'function' && kgAnim.isInvulnerable());
                const foeGuarding = (leoFoeKey === 'godzilla' && typeof gzAnim.isGuarding === 'function' && gzAnim.isGuarding());
                applyDamage(leoFoeKey, 240, 120, leoFoeTarget, kDir, [1.0, 0.92, 0.45], { isUlt: true });
                if (!leoFoeAnim.down.active && !foeInvuln && !foeGuarding) {
                  leoFoeAnim.triggerKnockdown(false);
                }
              } else if (fDist <= 8.8) {
                applyDamage(leoFoeKey, 120, 48, leoFoeTarget, kDir, [1.0, 0.78, 0.28], { isUlt: true });
              }
            }
          }
          for (const sl of ev.slams) {
            handleSurfaceImpact(sl.pos, sl.intensity);
            if (sl.type === 'gravitySlam') {
              audio.playCrashCollapse();
              state.shake = Math.max(state.shake, 0.72);
              spawnShockRing(sl.pos, [0.28, 0.78, 1.35], 5.6, 0.42);
              applyDamage('leo', 75, 0, getTargetCenter('leo'), null, [0.35, 0.82, 1.0], { ignoreDownMult: true });
            }
          }
        }

        // RMB Single-Shot Tri-Node Prismatic Laser Bolts (short flying bolts -> glittering particle sparks on hit, NO explosion!)
        const spawnLeoLaserSparks = (pt) => {
          // Movie-accurate warm-gold, pastel-rose-pink & icy-cyan fine spark dust shower (no fiery explosion!)
          spawnPuff(pt, 12, {
            kind: 'spark', speed: 6.4, upSpeed: 4.2, spread: 0.45, gravity: 7.5, bounce: 0.3,
            size0: 0.16, size1: 0.04, color: [1.45, 1.25, 0.62, 1.0], life: 0.44
          });
          spawnPuff(pt, 10, {
            kind: 'spark', speed: 5.8, upSpeed: 3.8, spread: 0.55, gravity: 6.0, bounce: 0.25,
            size0: 0.15, size1: 0.04, color: [1.45, 0.68, 1.05, 1.0], life: 0.48
          });
          spawnPuff(pt, 8, {
            kind: 'spark', speed: 7.2, upSpeed: 4.6, spread: 0.40, gravity: 8.0, bounce: 0.3,
            size0: 0.14, size1: 0.03, color: [0.65, 1.35, 1.50, 1.0], life: 0.38
          });
        };
        if (ev && ev.laserShots) {
          for (const ls of ev.laserShots) {
            const ro = ls.origin;
            let rd = ls.dir;
            const fwdX = Math.sin(leoAnim.yaw), fwdZ = Math.cos(leoAnim.yaw);
            if (state.playerRole === 'leo' && !state.playerAutoPilot && state.cameraMode === 'follow') {
              const aimVec = v3.sub(state.aim.worldPt, ro);
              const aimDist = v3.len(aimVec);
              const toAim = aimDist > 0.25 ? v3.scale(aimVec, 1 / aimDist) : rd;
              const aimHorizFwd = toAim[0] * fwdX + toAim[2] * fwdZ;
              const toFoe = v3.sub(leoFoeTarget, ro);
              const foeDist = v3.len(toFoe);
              const toFoeDir = foeDist > 0.15 ? v3.scale(toFoe, 1 / foeDist) : rd;
              const foeHorizFwd = toFoeDir[0] * fwdX + toFoeDir[2] * fwdZ;
              if (state.aim.lockedOnEnemy && aimDist > 0.4 && aimHorizFwd > 0.14) {
                rd = toAim;
              } else if (aimDist > 1.2 && aimHorizFwd > 0.14) {
                // Always shoot cleanly toward the crosshair even when diving steeply down from 6m altitude!
                rd = toAim;
                if (foeDist < 18.5 && foeHorizFwd > 0.45 && v3.dot(toAim, toFoeDir) > 0.90) {
                  rd = v3.norm(v3.lerp(toAim, toFoeDir, 0.72));
                }
              } else if (foeDist < 18.5 && foeHorizFwd > 0.35) {
                rd = toFoeDir;
              }
              if ((rd[0] * fwdX + rd[2] * fwdZ) < 0.12) {
                rd = ls.dir.slice();
              }
            } else {
              const toFoeDir = v3.norm(v3.sub(leoFoeTarget, ro));
              rd = v3.norm(v3.lerp(rd, toFoeDir, 0.92));
            }
            activeLeoLasers.push({
              owner: 'leo', origin: ro.slice(), pos: ro.slice(), dir: v3.norm(rd),
              speed: 44.0, boltLen: 3.8, distTraveled: 0, age: 0, life: 0.42, seed: Math.random() * 10.0
            });
          }
        }
        // E Defense Skill: Drifting Fine Emerald-Green Glittering Scale Dust around Leo's Body!
        if (leoAnim.mirror && leoAnim.mirror.active && Math.random() < dt * 36.0) {
          const ang = Math.random() * 6.283185;
          const r = 0.8 + Math.random() * 1.9;
          const sp = [leoAnim.pos[0] + Math.cos(ang) * r, leoAnim.pos[1] + (Math.random() - 0.4) * 1.6, leoAnim.pos[2] + Math.sin(ang) * r];
          spawnPuff(sp, 2, {
            kind: 'spark', speed: 0.9, upSpeed: 0.45, spread: 0.35, gravity: 0.25,
            size0: 0.14, size1: 0.03,
            color: Math.random() < 0.72 ? [0.32, 1.25, 0.62, 0.95] : [0.78, 1.25, 0.55, 0.90],
            life: 0.55
          });
        }
      }

      // Autonomous Summoned Allied Mothra Imago Update (Larva F-Ultimate: HP 200, 20s, Cross Laser + Excel Dash!)
      if (state.allyImago.active && state.allyImago.anim) {
        const al = state.allyImago;
        const aAnim = al.anim;
        al.timer += dt;
        al.hitFlash = Math.max(0, al.hitFlash - dt * 4.5);
        const ownerF = al.ownerRole ? state.fighters[al.ownerRole] : null;
        const targetF = al.targetRole ? state.fighters[al.targetRole] : null;
        if (state.winner || al.timer >= al.duration || !ownerF || ownerF.hp <= 0 || !targetF || !targetF.anim) {
          dismissAllyImago(false);
        } else {
          const tCtr = getTargetCenter(al.targetRole);
          const dx = tCtr[0] - aAnim.pos[0];
          const dz = tCtr[2] - aAnim.pos[2];
          const hDist = Math.hypot(dx, dz) || 0.001;
          const dirX = dx / hDist, dirZ = dz / hDist;
          const desiredYaw = Math.atan2(dx, dz);
          const yawDiff = Math.atan2(Math.sin(desiredYaw - aAnim.yaw), Math.cos(desiredYaw - aAnim.yaw));
          aAnim.yaw += yawDiff * (1 - Math.exp(-5.2 * dt));
          aAnim.targetYaw = aAnim.yaw;

          // Smooth aerial pursuit/orbit around enemy (ALWAYS faces the enemy so Cross Laser & Excel Dash fire reliably!)
          const gY = env.getGroundHeight ? env.getGroundHeight(aAnim.pos[0], aAnim.pos[2]) : 0.0;
          const wantAlt = aAnim.excelDash.active
            ? Math.max(gY + 1.65, tCtr[1] + 0.35)
            : (gY + 2.35 + Math.sin(al.timer * 2.1) * 0.42);
          aAnim.pos[1] = lerp(aAnim.pos[1], wantAlt, 1 - Math.exp(-3.8 * dt));
          const radPull = hDist > 11.0 ? 1.0 : (hDist < 5.2 ? -0.60 : 0.20);
          const strafeAmt = hDist > 13.0 ? 0.25 : 0.65;
          const strafeX = -dirZ * al.orbitSign * strafeAmt + dirX * radPull;
          const strafeZ =  dirX * al.orbitSign * strafeAmt + dirZ * radPull;
          const sLen = Math.hypot(strafeX, strafeZ) || 1;
          const aimPitchAlly = clamp(Math.atan2(tCtr[1] - aAnim.pos[1], Math.max(1.0, hDist)), -0.78, 0.45);
          aAnim.flight.energy = aAnim.flight.maxEnergy;

          // Decide Attack BEFORE update so yaw is locked onto foe when triggering Cross Laser or Excel Dash!
          al.aiTimer -= dt;
          if (al.aiTimer <= 0 && !state.battleIntro.active) {
            al.aiTimer = 0.58 + Math.random() * 0.42;
            if (Math.random() < 0.28) al.orbitSign *= -1;
            aAnim.yaw = desiredYaw;
            aAnim.targetYaw = desiredYaw;
            if (hDist < 9.8 && aAnim.excelDash.cooldownLeft <= 0 && Math.random() < 0.44) {
              if (aAnim.triggerExcelDash()) { audio.playEvadeWhoosh(); audio.playMothraWingFlap(); }
            } else if (hDist <= 22.0 && aAnim.crossLaser.cooldownLeft <= 0) {
              if (aAnim.triggerCrossLaser()) audio.playCrossLaser();
            }
          }

          aAnim.update(dt, {
            groundY: gY, waterDepth: 0,
            worldMoveX: strafeX / sLen, worldMoveZ: strafeZ / sLen,
            aimYaw: desiredYaw, aimPitch: aimPitchAlly
          }, env.buildings);
          // Override sideways strafe-facing so Summoned Imago stays cleanly oriented toward the enemy target!
          const postDiff = Math.atan2(Math.sin(desiredYaw - aAnim.yaw), Math.cos(desiredYaw - aAnim.yaw));
          aAnim.yaw += postDiff * (1 - Math.exp(-9.5 * dt));
          aAnim.targetYaw = desiredYaw;
          aAnim.pos[0] = clamp(aAnim.pos[0], -35, 35);
          aAnim.pos[2] = clamp(aAnim.pos[2], -35, 35);

          // Process Ally Imago Combat Events (Cross Laser Bolts & Excel Dash)
          const alEv = aAnim.lastCombatEvents;
          if (alEv) {
            for (const ls of alEv.laserShots || []) {
              const rd = v3.norm(v3.sub(tCtr, ls.origin));
              activeLeoLasers.push({
                owner: al.ownerRole, isSummon: true, dmg: 22,
                origin: ls.origin.slice(), pos: ls.origin.slice(), dir: rd,
                speed: 44.0, boltLen: 3.6, distTraveled: 0, age: 0, life: 0.55, seed: Math.random() * 10.0
              });
            }
            for (const dh of alEv.dashHits || []) {
              const dF = Math.hypot(tCtr[0] - dh.pos[0], tCtr[2] - dh.pos[2]);
              if (dF < getTargetRadius(al.targetRole) + 3.6) {
                audio.playExplosion(0.45);
                applyDamage(al.targetRole, 32, 12, tCtr, dh.dir, [0.55, 1.0, 0.72], { isSummon: true });
              }
            }
          }

          // Check Enemy Melee Attacks Hitting & Killing the Ally Imago!
          const alCtr = [aAnim.pos[0], aAnim.pos[1] + 0.2, aAnim.pos[2]];
          const foeEv = targetF.anim.lastCombatEvents;
          if (foeEv) {
            const meleeHits = [
              ...(foeEv.biteHits || []).map(h => ({ pos: h.pos, r: 3.8, dmg: h.dmg || 44 })),
              ...(foeEv.tailWhipHits || []).map(h => ({ pos: h.pos, r: 5.5, dmg: h.dmg || 58 })),
              ...(foeEv.guardChargeHits || []).map(h => ({ pos: h.pos, r: 4.2, dmg: h.dmg || 55 })),
              ...(foeEv.biteSnaps || []).map(h => ({ pos: h.pos, r: 4.2, dmg: h.isFinisher ? 52 : 34 })),
              ...(foeEv.dashHits || []).map(h => ({ pos: h.pos, r: 3.8, dmg: h.dmg || 42 })),
              ...(foeEv.ramHits || []).map(h => ({ pos: h.pos, r: 3.4, dmg: 32 }))
            ];
            for (const mh of meleeHits) {
              if (!al.active) break;
              if (v3.dist(mh.pos, alCtr) <= mh.r) {
                damageAllyImago(mh.dmg, alCtr, [1.0, 0.78, 0.32]);
              }
            }
          }
          // Soft emerald-gold guardian aura dust while active
          if (al.active && Math.random() < dt * 16.0) {
            spawnPuff([alCtr[0] + (Math.random() - 0.5) * 2.2, alCtr[1] + (Math.random() - 0.5) * 0.8, alCtr[2] + (Math.random() - 0.5) * 2.2], 1, {
              kind: 'spark', speed: 0.7, upSpeed: 0.4, gravity: 0.15,
              size0: 0.13, size1: 0.03, color: [0.65, 1.35, 0.78, 0.90], life: 0.48
            });
          }
        }
      }

      // Global Active Prismatic Laser Bolts (handles Mothra Leo, Mirror Leo & Larva's Summoned Ally Imago!)
      if (activeLeoLasers.length > 0) {
        const spawnLeoBoltSparks = (pt) => {
          spawnPuff(pt, 10, {
            kind: 'spark', speed: 6.2, upSpeed: 4.0, spread: 0.45, gravity: 7.5, bounce: 0.3,
            size0: 0.15, size1: 0.04, color: [1.45, 1.25, 0.62, 1.0], life: 0.42
          });
          spawnPuff(pt, 8, {
            kind: 'spark', speed: 5.6, upSpeed: 3.6, spread: 0.50, gravity: 6.0, bounce: 0.25,
            size0: 0.14, size1: 0.04, color: [1.45, 0.68, 1.05, 1.0], life: 0.45
          });
        };
        for (let i = activeLeoLasers.length - 1; i >= 0; i--) {
          const bolt = activeLeoLasers[i];
          bolt.age += dt;
          const prevPos = bolt.pos.slice();
          const stepLen = bolt.speed * dt;
          let bestT = stepLen;
          let hitKind = null, hitB = null, hitTr = null;
          const surfL = raySurfaceHit(prevPos, bolt.dir, bestT);
          if (surfL) { bestT = surfL.t; hitKind = surfL.kind; }
          for (const b of env.buildings) {
            if (b.destroyed) continue;
            const bY = b.baseY || 0.0;
            const tb = rayBoxHitWithNormal(prevPos, bolt.dir, [b.x - b.halfX, bY, b.z - b.halfZ], [b.x + b.halfX, bY + b.h, b.z + b.halfZ], bestT);
            if (tb !== null && tb.t < bestT) { bestT = tb.t; hitKind = 'building'; hitB = b; hitTr = null; }
          }
          if (env.traps) {
            for (const tr of env.traps) {
              if (tr.triggered) continue;
              const tt = rayBoxHit(prevPos, bolt.dir, [tr.x - tr.radius, 0, tr.z - tr.radius], [tr.x + tr.radius, tr.h, tr.z + tr.radius], bestT);
              if (tt !== null && tt < bestT) { bestT = tt; hitKind = 'trap'; hitTr = tr; hitB = null; }
            }
          }
          const boltFoeKey = getFoeKey(bolt.owner || 'leo');
          const boltFoeCtr = getTargetCenter(boltFoeKey);
          const tFoe = raySphereHit(prevPos, bolt.dir, boltFoeCtr, getTargetRadius(boltFoeKey) + 0.48, bestT);
          if (tFoe !== null) {
            bestT = tFoe; hitKind = 'foe'; hitB = null; hitTr = null;
          }
          const alB = state.allyImago;
          if (alB.active && alB.anim && alB.ownerRole !== bolt.owner) {
            const tAl = raySphereHit(prevPos, bolt.dir, [alB.anim.pos[0], alB.anim.pos[1] + 0.2, alB.anim.pos[2]], 2.1, bestT);
            if (tAl !== null) { bestT = tAl; hitKind = 'ally'; hitB = null; hitTr = null; }
          }
          bolt.pos[0] = prevPos[0] + bolt.dir[0] * bestT;
          bolt.pos[1] = prevPos[1] + bolt.dir[1] * bestT;
          bolt.pos[2] = prevPos[2] + bolt.dir[2] * bestT;
          bolt.distTraveled += bestT;
          if (hitKind === 'ally') {
            damageAllyImago(bolt.dmg || 36, bolt.pos, [1.0, 0.82, 0.92], true);
            spawnLeoBoltSparks(bolt.pos);
            activeLeoLasers.splice(i, 1);
          } else if (hitKind === 'foe') {
            applyDamage(boltFoeKey, bolt.dmg || 36, bolt.isSummon ? 5 : 13, null, [bolt.dir[0], 0, bolt.dir[2]], [1.0, 0.82, 0.92], { isBeam: true, isSummon: !!bolt.isSummon, beamOrigin: bolt.origin });
            spawnLeoBoltSparks(bolt.pos);
            activeLeoLasers.splice(i, 1);
          } else if (hitKind === 'trap' && hitTr) {
            detonateTrap(hitTr);
            spawnLeoBoltSparks(bolt.pos);
            activeLeoLasers.splice(i, 1);
          } else if (hitKind === 'building' && hitB) {
            damageBuilding(hitB, bolt.isSummon ? 28 : 68, true, false);
            spawnLeoBoltSparks(bolt.pos);
            activeLeoLasers.splice(i, 1);
          } else if (hitKind) {
            spawnLeoBoltSparks(bolt.pos);
            activeLeoLasers.splice(i, 1);
          } else if (bolt.age >= bolt.life) {
            activeLeoLasers.splice(i, 1);
          }
        }
      }

      // Advance Active Illusion Mirage Swarms (Q) & Mirror Counter-Beams (E)
      for (let i = activeLeoMirages.length - 1; i >= 0; i--) {
        const ms = activeLeoMirages[i];
        ms.age += dt;
        if (state.gameMode !== 'showcase' && state.fighters[ms.targetKey]) {
          const tgt = getTargetCenter(ms.targetKey);
          ms.pos[0] = lerp(ms.pos[0], tgt[0], 1.0 - Math.exp(-5.0 * dt));
          ms.pos[1] = lerp(ms.pos[1], tgt[1], 1.0 - Math.exp(-5.0 * dt));
          ms.pos[2] = lerp(ms.pos[2], tgt[2], 1.0 - Math.exp(-5.0 * dt));
          ms.tickTimer -= dt;
          if (ms.tickTimer <= 0) {
            ms.tickTimer = 0.45;
            const fFt = state.fighters[ms.targetKey];
            const fDist = Math.hypot(tgt[0] - ms.pos[0], tgt[2] - ms.pos[2]);
            if (fDist < 4.8) {
              const ccImmune = (ms.targetKey === 'godzilla' && typeof gzAnim.isGuarding === 'function' && gzAnim.isGuarding())
                            || (ms.targetKey === 'ghidorah' && typeof kgAnim.isInvulnerable === 'function' && kgAnim.isInvulnerable());
              // Interrupt charging beams & apply disruption damage + stagger + brief slow (ignored by Godzilla Guard & Ghidorah Evade!)
              if (!ms.interrupted && !ccImmune) {
                ms.interrupted = true;
                const fa = fFt.anim;
                if (fa && fa.breath && fa.breath.state === 'charging') { fa.breath.state = 'idle'; fa.breath.beamPower = 0; }
                if (fa && fa.beam && fa.beam.state === 'charging') { fa.beam.state = 'idle'; fa.beam.beamPower = 0; }
              }
              if (!ccImmune) fFt.webSlow.timer = Math.max(fFt.webSlow.timer, 0.75);
              audio.playExplosion(0.32);
              applyDamage(ms.targetKey, 9, 7, ms.pos, [0, 0.1, 0], [0.55, 1.0, 0.72]);
            }
          }
        }
        if (ms.age >= ms.life) activeLeoMirages.splice(i, 1);
      }
      for (let i = activeLeoCounters.length - 1; i >= 0; i--) {
        activeLeoCounters[i].age += dt;
        if (activeLeoCounters[i].age >= activeLeoCounters[i].life) activeLeoCounters.splice(i, 1);
      }

      // Process Alternate-Color Mirror Opponent Combat Events (all 4 kaiju species supported!)
      if (mirrorActive) {
        const mf = state.fighters.mirror;
        const mSp = mf.species;
        const mAnim = mf.anim;
        const mFoeKey = state.playerRole;
        const mFoeAnim = state.fighters[mFoeKey].anim;
        const mFoeCtr = getTargetCenter(mFoeKey);
        const mEv = mAnim.lastCombatEvents || {};
        for (const st of mEv.stomps || []) handleSurfaceImpact(st.pos, st.intensity * 0.65);
        for (const sl of mEv.slams || []) {
          handleSurfaceImpact(sl.pos, sl.intensity);
          if (sl.type === 'gravitySlam') {
            audio.playCrashCollapse();
            state.shake = Math.max(state.shake, 0.7);
            applyDamage('mirror', 75, 0, getTargetCenter('mirror'), null, [0.35, 0.82, 1.0], { ignoreDownMult: true });
          }
        }
        if (mSp === 'godzilla') {
          for (const bh of mEv.biteHits || []) {
            audio.playBiteSnap(!bh.isRip);
            if (v3.dist(bh.pos, mFoeCtr) < 3.95) applyDamage(mFoeKey, bh.isRip ? 68 : 56, bh.isRip ? 34 : 24, bh.pos, bh.dir, [1.0, 0.42, 0.55]);
          }
          for (const tw of mEv.tailWhipHits || []) {
            if (Math.hypot(mFoeAnim.pos[0] - tw.pos[0], mFoeAnim.pos[2] - tw.pos[2]) < tw.radius && (mFoeAnim.pos[1] - mFoeAnim.groundY) < 3.8) {
              const kd = v3.norm([mFoeAnim.pos[0] - tw.pos[0], 0, mFoeAnim.pos[2] - tw.pos[2]]);
              applyDamage(mFoeKey, tw.dmg, tw.stagger, mFoeCtr, kd, [1.0, 0.50, 0.40]);
            }
          }
          for (const gc of mEv.guardChargeHits || []) {
            if (Math.hypot(mFoeAnim.pos[0] - gc.pos[0], mFoeAnim.pos[2] - gc.pos[2]) < gc.radius && (mFoeAnim.pos[1] - mFoeAnim.groundY) < 3.4) {
              if (gc.onHit) gc.onHit();
              const kd = v3.norm([mFoeAnim.pos[0] - mAnim.pos[0], 0, mFoeAnim.pos[2] - mAnim.pos[2]]);
              applyDamage(mFoeKey, gc.dmg, gc.stagger, mFoeCtr, kd, [1.0, 0.45, 0.45]);
            }
          }
          if (mAnim.breath && mAnim.breath.beamPower > 0.05) {
            const ro = mAnim.breath.muzzleWorldPos;
            const toFoe = v3.norm(v3.sub(mFoeCtr, ro));
            let rd = mAnim.breath.beamDirWorld;
            if (v3.dot([rd[0], 0, rd[2]], [toFoe[0], 0, toFoe[2]]) > 0.72) rd = v3.norm(v3.lerp(rd, toFoe, 0.72));
            let bestT = mAnim.overheatMode ? 42.0 : 36.0;
            const tFoe = raySphereHit(ro, rd, mFoeCtr, getTargetRadius(mFoeKey) + 0.25, bestT);
            if (tFoe !== null) {
              bestT = tFoe;
              const hp = v3.add(ro, v3.scale(rd, bestT));
              applyDamage(mFoeKey, (mAnim.overheatMode ? 156 : 122) * dt * mAnim.breath.beamPower, 50 * dt, Math.random() < 0.35 ? hp : null, [rd[0], 0, rd[2]], [1.0, 0.32, 0.75], { isBeam: true, beamOrigin: ro });
            }
            mirrorGzBeamHit = v3.add(ro, v3.scale(rd, bestT));
          }
        } else if (mSp === 'ghidorah') {
          for (const bs of mEv.biteSnaps || []) {
            audio.playBiteSnap(bs.isFinisher);
            if (v3.dist(bs.pos, mFoeCtr) < 4.15) applyDamage(mFoeKey, bs.isFinisher ? 64 : 38, bs.isFinisher ? 36 : 16, bs.pos, bs.dir, [0.78, 0.85, 1.0]);
          }
          if (mAnim.beam && mAnim.beam.beamPower > 0.05) {
            for (let m = 0; m < 3; m++) {
              const ro = mAnim.muzzles[m].pos;
              const toFoe = v3.norm(v3.sub(mFoeCtr, ro));
              let rd = mAnim.muzzles[m].dir;
              if (v3.dot([rd[0], 0, rd[2]], [toFoe[0], 0, toFoe[2]]) > 0.72) rd = v3.norm(v3.lerp(rd, toFoe, 0.76));
              let bestT = 36.0;
              const tFoe = raySphereHit(ro, rd, mFoeCtr, getTargetRadius(mFoeKey) + 0.25, bestT);
              if (tFoe !== null) {
                bestT = tFoe;
                const hp = v3.add(ro, v3.scale(rd, bestT));
                applyDamage(mFoeKey, 44 * dt * mAnim.beam.beamPower, 18 * dt, Math.random() < 0.22 ? hp : null, [rd[0], 0, rd[2]], [0.85, 0.90, 1.0], { isBeam: true, beamOrigin: ro });
              }
              mirrorKgBeamHits[m] = v3.add(ro, v3.scale(rd, bestT));
            }
          }
          if (mEv.gravityGrab) {
            const gc = mEv.gravityGrab.center, gr = mEv.gravityGrab.radius;
            spawnShockRing([gc[0], gc[1] + 0.15, gc[2]], [0.25, 0.82, 1.5], gr * 1.2, 0.45);
            let caught = false;
            if (Math.hypot(mFoeAnim.pos[0] - gc[0], mFoeAnim.pos[2] - gc[2]) <= gr && (mFoeAnim.pos[1] - mFoeAnim.groundY) < 5.4 && !isRoleGuarding(mFoeKey) && !isRoleInvulnerable(mFoeKey)) {
              if (typeof mFoeAnim.triggerGravitySuspension === 'function') caught = mFoeAnim.triggerGravitySuspension(mAnim.gravWave.holdDur);
            }
            mAnim.notifyGravityWaveCaught(caught);
          }
          if (mEv.gravitySlamCmd && typeof mFoeAnim.forceGravitySlam === 'function') mFoeAnim.forceGravitySlam();
        } else if (mSp === 'mothra') {
          for (const rh of mEv.ramHits || []) {
            if (Math.hypot(mFoeAnim.pos[0] - rh.pos[0], mFoeAnim.pos[2] - rh.pos[2]) < 3.65) applyDamage(mFoeKey, rh.dmg, rh.stagger, mFoeCtr, rh.dir, [1.0, 0.65, 0.55]);
          }
          const mFwdX = Math.sin(mAnim.yaw), mFwdZ = Math.cos(mAnim.yaw);
          for (const ws of mEv.webShots || []) {
            let wd = v3.norm(v3.sub(mFoeCtr, ws.pos));
            if ((wd[0] * mFwdX + wd[2] * mFwdZ) < 0.12) wd = v3.norm([mFwdX, 0.05, mFwdZ]);
            activeWebs.push({ owner: 'mirror', pos: ws.pos.slice(), dir: wd, speed: 20.0, age: 0, life: 1.55, seed: Math.random() * 6.28 });
          }
          if (mAnim.silk && mAnim.silk.beamPower > 0.03) {
            const ro = mAnim.silk.muzzleWorldPos;
            let rd = v3.norm(v3.sub(mFoeCtr, ro));
            if ((rd[0] * mFwdX + rd[2] * mFwdZ) < 0.12) rd = v3.norm([mFwdX, 0.05, mFwdZ]);
            const tFoe = raySphereHit(ro, rd, mFoeCtr, getTargetRadius(mFoeKey) + 0.5, 17.5);
            if (tFoe !== null && !mAnim.silk.hitApplied) {
              mAnim.silk.hitApplied = true;
              applySilkHit(mFoeKey, v3.add(ro, v3.scale(rd, tFoe)), [rd[0], 0, rd[2]]);
            }
            mirrorSilkHit = v3.add(ro, v3.scale(rd, tFoe !== null ? tFoe : 14.0));
          }
        } else if (mSp === 'leo') {
          for (const h of mEv.dashHits || []) {
            if (Math.hypot(mFoeCtr[0] - h.pos[0], mFoeCtr[2] - h.pos[2]) < getTargetRadius(mFoeKey) + 2.8) {
              audio.playExplosion(0.55);
              applyDamage(mFoeKey, h.dmg, h.stagger, mFoeCtr, h.dir, [0.85, 0.55, 1.0]);
            }
          }
          for (const ls of mEv.laserShots || []) {
            activeLeoLasers.push({ owner: 'mirror', origin: ls.origin.slice(), pos: ls.origin.slice(), dir: v3.norm(v3.sub(mFoeCtr, ls.origin)), speed: 44.0, boltLen: 3.8, distTraveled: 0, age: 0, life: 0.42, seed: Math.random() * 10.0 });
          }
          for (const m of mEv.mirages || []) {
            activeLeoMirages.push({ targetKey: mFoeKey, origin: m.origin.slice(), pos: mFoeCtr.slice(), age: 0, life: 3.6, tickTimer: 0.25, interrupted: false });
          }
          for (const ss of mEv.shineStrikes || []) {
            const tp = ss.targetPos;
            audio.playExplosion(1.0);
            state.shake = 1.0;
            spawnShockRing([tp[0], tp[1] + 0.15, tp[2]], [1.0, 0.72, 1.0], 11.5, 0.65);
            spawnImpactFlare([tp[0], tp[1] + 1.2, tp[2]], [1.0, 0.85, 1.0], 3.8, 9.5, 0.55);
            const fDist = Math.hypot(mFoeAnim.pos[0] - tp[0], mFoeAnim.pos[2] - tp[2]);
            const kDir = v3.norm([mFoeAnim.pos[0] - tp[0] + 0.01, 0.35, mFoeAnim.pos[2] - tp[2]]);
            if (fDist <= 3.8) {
              applyDamage(mFoeKey, 240, 120, mFoeCtr, kDir, [1.0, 0.75, 1.0], { isUlt: true });
              if (!mFoeAnim.down.active && !isRoleInvulnerable(mFoeKey) && !isRoleGuarding(mFoeKey)) mFoeAnim.triggerKnockdown(false);
            } else if (fDist <= 8.8) {
              applyDamage(mFoeKey, 120, 48, mFoeCtr, kDir, [0.95, 0.65, 1.0], { isUlt: true });
            }
          }
        }
      }

      // Process MFS-3 Kiryu (Player / AI / Mirror) Combat Events, Oral Lightning Maser, Wrist Railguns, 3D Rockets & Absolute Zero Cannon!
      const processKiryuCombat = (ownerKey, kAnim, isMir) => {
        if (!kAnim) return;
        const foeKey = getFoeKey(ownerKey);
        const foeF = state.fighters[foeKey];
        const foeAnim = foeF ? foeF.anim : null;
        const foeCtr = getTargetCenter(foeKey);
        const ev = kAnim.lastCombatEvents;
        if (ev) {
          for (const st of ev.stomps || []) {
            const stInt = st.intensity || (st.heavy ? 1.05 : 0.88);
            const inBay = env.isWaterAt(st.pos[0], st.pos[2]);
            audio.playMechStomp(stInt, inBay);
            handleSurfaceImpact(st.pos, stInt * 0.85);
            state.shake = Math.max(state.shake, st.heavy ? 0.30 : 0.095);
          }
          for (const js of ev.jumpSlams || []) {
            spawnShockRing(js.pos, [0.55, 0.92, 1.0], 4.2, 0.38);
            state.shake = Math.max(state.shake, 0.36);
            if (foeAnim && Math.hypot(foeAnim.pos[0] - js.pos[0], foeAnim.pos[2] - js.pos[2]) < js.radius + getTargetRadius(foeKey)) {
              const kd = v3.norm([foeAnim.pos[0] - js.pos[0] + 0.01, 0.25, foeAnim.pos[2] - js.pos[2]]);
              applyDamage(foeKey, js.dmg, js.stagger, foeCtr, kd, [0.55, 0.92, 1.0]);
            }
          }
          for (const sr of ev.slashRibbons || []) {
            activeKiryuRibbons.push({ pos: sr.pos.slice(), yaw: sr.yaw, tilt: sr.tilt, dirSign: sr.dirSign, radius: sr.radius, isFinisher: !!sr.isFinisher, age: 0, life: 0.34 });
            audio.playLaserSlash(!!sr.isFinisher);
            state.shake = Math.max(state.shake, sr.isFinisher ? 0.22 : 0.13);
          }
          for (const sh of ev.slashHits || []) {
            if (foeAnim && Math.hypot(foeCtr[0] - sh.pos[0], foeCtr[2] - sh.pos[2]) < sh.radius + getTargetRadius(foeKey) * 0.75 && Math.abs(foeCtr[1] - sh.pos[1]) < 3.2) {
              const kd = v3.norm([foeCtr[0] - kAnim.pos[0] + 0.01, 0.15, foeCtr[2] - kAnim.pos[2]]);
              audio.playExplosion(sh.shock > 0 ? 0.62 : 0.42);
              state.shake = Math.max(state.shake, sh.shock > 0 ? 0.34 : 0.20);
              spawnImpactFlare(foeCtr, [0.55, 0.98, 1.0], 0.9, sh.shock > 0 ? 2.8 : 1.9, 0.18);
              spawnPuff(foeCtr, sh.shock > 0 ? 12 : 7, { kind: 'spark', speed: 5.5, upSpeed: 3.0, gravity: 5.5, size0: 0.24, size1: 0.06, color: [0.52, 0.96, 1.0, 0.95], life: 0.38 });
              applyDamage(foeKey, sh.dmg, sh.stagger, foeCtr, kd, [0.45, 0.96, 1.0]);
              if (sh.shock > 0 && foeF && foeF.shock && !isRoleInvulnerable(foeKey) && !isRoleGuarding(foeKey)) {
                foeF.shock.active = true; foeF.shock.timer = sh.shock; foeF.shock.duration = sh.shock;
              }
            }
          }
          // RMB: Type-0 Wrist Collinear Focused Railguns (Exact Godzilla-grade raySurfaceHit + rayBoxHitWithNormal + traps + sparks!)
          for (const rs of ev.railShots || []) {
            let rd = rs.dir;
            const fwdX = Math.sin(kAnim.yaw), fwdZ = Math.cos(kAnim.yaw);
            const safeFwd = v3.norm([fwdX, clamp(-Math.sin(cam.pitch - 0.12), -0.65, 0.72), fwdZ]);
            if (ownerKey === state.playerRole && !state.playerAutoPilot && state.cameraMode === 'follow' && state.aim.worldPt) {
              // Converge from Kiryu's center chest to prevent close-range left/right wrist parallax veer!
              const ctr = kAnim.chestWorldPos || rs.pos;
              const aimVec = v3.sub(state.aim.worldPt, ctr);
              const aimDist = v3.len(aimVec);
              if (aimDist >= 3.2) {
                const toAim = v3.scale(aimVec, 1 / aimDist);
                const hLen = Math.hypot(toAim[0], toAim[2]) || 1e-4;
                if ((toAim[0] * fwdX + toAim[2] * fwdZ) / hLen > 0.82) rd = toAim;
                else rd = safeFwd;
              } else {
                rd = safeFwd;
              }
            } else if (ownerKey !== state.playerRole && foeAnim) {
              const toFoe = v3.norm(v3.sub(foeCtr, rs.pos));
              const hLen = Math.hypot(toFoe[0], toFoe[2]) || 1e-4;
              if ((toFoe[0] * fwdX + toFoe[2] * fwdZ) / hLen > 0.78) rd = v3.norm(v3.lerp(safeFwd, toFoe, 0.85));
              else rd = safeFwd;
            }
            const rdHLen = Math.hypot(rd[0], rd[2]) || 1e-4;
            if ((rd[0] * fwdX + rd[2] * fwdZ) / rdHLen < 0.78) rd = safeFwd;
            let bestT = 28.0;
            let hitKind = null, hitNrm = [0, 1, 0], hitBld = null, hitTr = null;
            const surfR = raySurfaceHit(rs.pos, rd, bestT);
            if (surfR) { bestT = surfR.t; hitKind = surfR.kind; hitNrm = surfR.normal; }
            for (const b of env.buildings || []) {
              if (b.destroyed) continue;
              const bY = b.baseY || 0.0;
              const tb = rayBoxHitWithNormal(rs.pos, rd, [b.x - b.halfX, bY, b.z - b.halfZ], [b.x + b.halfX, bY + b.h, b.z + b.halfZ], bestT);
              if (tb !== null && tb.t < bestT) { bestT = tb.t; hitBld = b; hitTr = null; hitKind = 'building'; hitNrm = tb.normal; }
            }
            if (env.traps) {
              for (const tr of env.traps) {
                if (tr.triggered) continue;
                const tt = rayBoxHit(rs.pos, rd, [tr.x - tr.radius, 0, tr.z - tr.radius], [tr.x + tr.radius, tr.h, tr.z + tr.radius], bestT);
                if (tt !== null && tt < bestT) { bestT = tt; hitTr = tr; hitBld = null; hitKind = null; }
              }
            }
            const tFoe = foeAnim ? raySphereHit(rs.pos, rd, foeCtr, getTargetRadius(foeKey) + 0.40, bestT) : null;
            const alK = state.allyImago;
            const tAllyK = (alK.active && alK.ownerRole !== ownerKey && alK.anim)
              ? raySphereHit(rs.pos, rd, [alK.anim.pos[0], alK.anim.pos[1] + 0.2, alK.anim.pos[2]], 2.05, tFoe !== null ? tFoe : bestT)
              : null;
            if (tAllyK !== null) {
              bestT = tAllyK; hitBld = null; hitTr = null; hitKind = null;
              const hp = v3.add(rs.pos, v3.scale(rd, bestT));
              spawnImpactFlare(hp, [1.0, 0.62, 0.86], 0.55, 1.35, 0.14);
              damageAllyImago(rs.dmg, hp, [1.0, 0.58, 0.78], true);
            } else if (tFoe !== null) {
              bestT = tFoe; hitBld = null; hitTr = null; hitKind = null;
              const hp = v3.add(rs.pos, v3.scale(rd, bestT));
              spawnImpactFlare(hp, [1.0, 0.62, 0.86], 0.55, 1.35, 0.14);
              spawnPuff(hp, 5, { kind: 'streak', speed: 8.5, upSpeed: 4.0, gravity: 14.0, bounce: 0.4, size0: 0.20, size1: 0.05, color: [1.35, 0.52, 0.88, 1.0], life: 0.32 });
              applyDamage(foeKey, rs.dmg, 5, hp, [rd[0], 0, rd[2]], [1.0, 0.58, 0.78], { isBeam: true, beamOrigin: rs.pos });
            } else if (hitTr) {
              detonateTrap(hitTr);
            } else if (hitBld) {
              damageBuilding(hitBld, 16, true, false);
            }
            const endPt = v3.add(rs.pos, v3.scale(rd, bestT));
            // Crisp ground / building / water sparks & debris whenever railgun impacts!
            if (hitKind || hitBld) {
              spawnImpactFlare(endPt, [1.0, 0.66, 0.86], 0.50, 1.25, 0.15);
              spawnPuff(endPt, 6, {
                kind: 'streak', speed: 8.2, upSpeed: 4.5, dir: hitNrm, dirSpeed: 6.2,
                gravity: 16.0, bounce: 0.42, size0: 0.20, size1: 0.05,
                color: [1.45, 0.58, 0.90, 1.0], life: 0.36
              });
              spawnPuff(endPt, 3, {
                speed: 2.2, upSpeed: 1.8, spread: 0.25, gravity: 2.2,
                size0: 0.22, size1: 0.85, color: hitKind === 'water' ? [0.85, 0.94, 1.0, 0.60] : [0.48, 0.45, 0.42, 0.52], life: 0.48
              });
              recordBeamSurfaceImpact(endPt, hitKind || 'building', hitNrm, hitBld, 0.08, 0.95, 'magenta');
            }
            activeKiryuRails.push({ owner: ownerKey, p0: rs.pos.slice(), p1: endPt, age: 0, life: 0.14 });
          }
          // Q: Shoulder Lifted Collinear 2-Phase Homing 3D Rockets (launches upward along barrel -> auto-tracks enemy!)
          for (const rk of ev.rocketShots || []) {
            const spread = [(Math.random() - 0.5) * 1.1, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 1.1];
            activeKiryuRockets.push({ owner: ownerKey, pos: rk.pos.slice(), dir: rk.dir.slice(), speed: 21.5, dmg: rk.dmg, age: 0, life: 2.25, smokeAcc: 0, spread });
            audio.playExplosion(0.32);
            spawnPuff(rk.pos, 4, { speed: 1.4, upSpeed: 1.8, spread: 0.35, gravity: -0.5, size0: 0.26, size1: 1.35, color: [0.92, 0.95, 0.98, 0.65], life: 0.70 });
          }
        }

        // E: 99-Type Oral Twin Lightning Maser (Exact Godzilla-grade raycast + surface sparks + climactic finale explosion!)
        if (kAnim.oralMaser.beamPower > 0.05) {
          const ro = kAnim.oralMaser.muzzleWorldPos;
          const origRd = kAnim.oralMaser.beamDirWorld;
          let rd = origRd;
          const fwdX = Math.sin(kAnim.yaw), fwdZ = Math.cos(kAnim.yaw);
          const safeFwd = v3.norm([fwdX, clamp(-Math.sin(cam.pitch - 0.12), -0.65, 0.72), fwdZ]);
          if (ownerKey === state.playerRole && !state.playerAutoPilot && state.cameraMode === 'follow' && state.aim.worldPt) {
            const aimVec = v3.sub(state.aim.worldPt, ro);
            const aimDist = v3.len(aimVec);
            if (aimDist >= 3.2) {
              const toAim = v3.scale(aimVec, 1 / aimDist);
              const hLen = Math.hypot(toAim[0], toAim[2]) || 1e-4;
              if ((toAim[0] * fwdX + toAim[2] * fwdZ) / hLen > 0.82) rd = v3.norm(v3.lerp(safeFwd, toAim, 0.96));
              else rd = safeFwd;
            } else {
              rd = safeFwd;
            }
          } else if (ownerKey !== state.playerRole && foeAnim) {
            const toFoe = v3.norm(v3.sub(foeCtr, ro));
            const hLen = Math.hypot(toFoe[0], toFoe[2]) || 1e-4;
            if ((toFoe[0] * fwdX + toFoe[2] * fwdZ) / hLen > 0.78) rd = v3.norm(v3.lerp(safeFwd, toFoe, 0.85));
            else rd = safeFwd;
          }
          const mHLen = Math.hypot(rd[0], rd[2]) || 1e-4;
          if ((rd[0] * fwdX + rd[2] * fwdZ) / mHLen < 0.78) rd = safeFwd;

          let bestT = 28.0;
          let hitKind = null, hitNrm = [0, 1, 0], hitBld = null, hitTr = null;
          const surfM = raySurfaceHit(ro, rd, bestT);
          if (surfM) { bestT = surfM.t; hitKind = surfM.kind; hitNrm = surfM.normal; }
          for (const b of env.buildings || []) {
            if (b.destroyed) continue;
            const bY = b.baseY || 0.0;
            const tb = rayBoxHitWithNormal(ro, rd, [b.x - b.halfX, bY, b.z - b.halfZ], [b.x + b.halfX, bY + b.h, b.z + b.halfZ], bestT);
            if (tb !== null && tb.t < bestT) { bestT = tb.t; hitBld = b; hitTr = null; hitKind = 'building'; hitNrm = tb.normal; }
          }
          if (env.traps) {
            for (const tr of env.traps) {
              if (tr.triggered) continue;
              const tt = rayBoxHit(ro, rd, [tr.x - tr.radius, 0, tr.z - tr.radius], [tr.x + tr.radius, tr.h, tr.z + tr.radius], bestT);
              if (tt !== null && tt < bestT) { bestT = tt; hitTr = tr; hitBld = null; hitKind = null; }
            }
          }
          const tFoe = foeAnim ? raySphereHit(ro, rd, foeCtr, getTargetRadius(foeKey) + 0.35, bestT) : null;
          const alK = state.allyImago;
          const tAllyK = (alK.active && alK.ownerRole !== ownerKey && alK.anim)
            ? raySphereHit(ro, rd, [alK.anim.pos[0], alK.anim.pos[1] + 0.2, alK.anim.pos[2]], 2.05, tFoe !== null ? tFoe : bestT)
            : null;
          if (tAllyK !== null) {
            bestT = tAllyK; hitBld = null; hitTr = null; hitKind = null;
            const hp = v3.add(ro, v3.scale(rd, bestT));
            damageAllyImago(54 * dt * kAnim.oralMaser.beamPower, hp, [1.0, 0.55, 0.85], true);
          } else if (tFoe !== null) {
            bestT = tFoe; hitBld = null; hitTr = null; hitKind = null;
            const hp = v3.add(ro, v3.scale(rd, bestT));
            applyDamage(foeKey, 58 * dt * kAnim.oralMaser.beamPower, 22 * dt, Math.random() < 0.30 ? hp : null, [rd[0], 0, rd[2]], [1.0, 0.55, 0.85], { isBeam: true, isOralMaser: true, beamOrigin: ro });
            // Counter-Interrupt: hitting an enemy actively charging a beam/breath/ult triggers a 0.65s electric shock stun once per cast!
            if (!kAnim.oralMaser._shockInterrupted && foeAnim && foeF && foeF.shock && !isRoleInvulnerable(foeKey) && !isRoleGuarding(foeKey)) {
              const foeCharging = !!(
                (foeAnim.breath && foeAnim.breath.state === 'charging') ||
                (foeAnim.beam && foeAnim.beam.state === 'charging') ||
                (foeAnim.oralMaser && foeAnim.oralMaser.state === 'charging') ||
                (foeAnim.absZero && foeAnim.absZero.active && foeAnim.absZero.timer < foeAnim.absZero.chargeDur) ||
                (foeAnim.shineStrike && foeAnim.shineStrike.active && foeAnim.shineStrike.timer < 0.9)
              );
              if (foeCharging) {
                kAnim.oralMaser._shockInterrupted = true;
                foeF.shock.active = true; foeF.shock.timer = 0.65; foeF.shock.duration = 0.65;
                if (foeAnim.breath && foeAnim.breath.state === 'charging') foeAnim.breath.state = 'idle';
                if (foeAnim.beam && foeAnim.beam.state === 'charging') foeAnim.beam.state = 'idle';
                if (foeAnim.oralMaser && foeAnim.oralMaser.state === 'charging') foeAnim.oralMaser.state = 'idle';
                audio.playElectricShock();
                spawnShockRing(hp, [0.55, 0.95, 1.0], 3.8, 0.30);
              }
            }
          } else if (hitTr) {
            detonateTrap(hitTr);
          } else if (hitBld) {
            damageBuilding(hitBld, 68 * dt * kAnim.oralMaser.beamPower, false, false);
          }
          const hitPt = v3.add(ro, v3.scale(rd, bestT));
          if (isMir) mirrorKiryuOralHit = hitPt; else kiryuOralHit = hitPt;
          kAnim.oralMaser._wasFiring = true;
          kAnim.oralMaser._lastHit = hitPt.slice();
          if (hitKind) {
            recordBeamSurfaceImpact(hitPt, hitKind, hitNrm, hitBld, dt, kAnim.oralMaser.beamPower, 'magenta');
          }
          // Continuous bouncing plasma sparks & periodic blast pulses (just like Godzilla Atomic Breath!)
          kAnim.oralMaser._pulseT = (kAnim.oralMaser._pulseT || 0) - dt;
          if (kAnim.oralMaser._pulseT <= 0 && (tFoe !== null || hitBld || hitKind)) {
            kAnim.oralMaser._pulseT = 0.44;
            spawnShockRing(hitPt, [1.0, 0.48, 0.84], 3.0, 0.28);
            spawnImpactFlare(hitPt, [1.0, 0.62, 0.92], 1.2, 2.8, 0.20);
            spawnPuff(hitPt, 6, {
              kind: 'fireball', speed: 3.8, upSpeed: 3.2, spread: 0.6, gravity: -1.6,
              size0: 0.65, size1: 2.1, color: [1.1, 0.34, 0.72, 0.82], life: 0.50
            });
          }
          if ((tFoe !== null || hitBld || hitKind) && Math.random() < 0.85) {
            spawnPuff(hitPt, 2, {
              kind: 'streak', speed: 9.2, upSpeed: 5.0, dir: hitNrm, dirSpeed: 6.4,
              gravity: 16.0, bounce: 0.44, size0: 0.24, size1: 0.06,
              color: [1.45, 0.48, 0.92, 1.0], life: 0.42
            });
          }
        } else if (kAnim.oralMaser._wasFiring) {
          // Climactic End-of-Oral-Maser Explosion right at the final hit point (matching Godzilla's Atomic Breath!)
          kAnim.oralMaser._wasFiring = false;
          kAnim.oralMaser._pulseT = 0;
          const bp = kAnim.oralMaser._lastHit || (isMir ? mirrorKiryuOralHit : kiryuOralHit);
          audio.playExplosion(0.78);
          state.shake = Math.min(1.0, state.shake + 0.46);
          spawnShockRing(bp, [1.0, 0.46, 0.84], 5.2, 0.40);
          spawnShockRing([bp[0], bp[1] + 0.3, bp[2]], [1.0, 0.84, 0.52], 3.9, 0.34);
          spawnImpactFlare(bp, [1.0, 0.62, 0.94], 1.8, 4.6, 0.30);
          spawnPuff(bp, 14, {
            kind: 'fireball', speed: 5.8, upSpeed: 5.6, spread: 1.0, gravity: -1.9,
            size0: 0.95, size1: 3.2, color: [1.15, 0.36, 0.72, 0.90], life: 0.78
          });
          spawnPuff(bp, 10, {
            kind: 'puff', speed: 4.0, upSpeed: 4.6, spread: 1.2, gravity: -0.9,
            size0: 1.0, size1: 3.6, color: [0.16, 0.15, 0.16, 0.55], life: 1.30
          });
          spawnPuff(bp, 18, {
            kind: 'streak', speed: 11.5, upSpeed: 7.8, spread: 0.9, gravity: 15.0, bounce: 0.42,
            size0: 0.25, size1: 0.07, color: [1.5, 0.52, 0.96, 1.0], life: 0.56
          });
          if (foeAnim && Math.hypot(foeCtr[0] - bp[0], foeCtr[2] - bp[2]) < 4.8 && state.gameMode !== 'showcase') {
            const kd = v3.norm([foeCtr[0] - bp[0] + 0.01, 0.22, foeCtr[2] - bp[2]]);
            applyDamage(foeKey, 24, 18, foeCtr, kd, [1.0, 0.52, 0.86], { isBeam: true });
          }
        }

        if (kAnim.thruster && kAnim.thruster.active && Math.random() < dt * 28.0) {
          for (const np of [kAnim.thruster.nozzleL, kAnim.thruster.nozzleR]) {
            spawnPuff(np, 1, { speed: 1.8, upSpeed: -1.4, spread: 0.22, gravity: -0.4, size0: 0.18, size1: 0.88, color: [0.80, 0.94, 1.0, 0.52], life: 0.42 });
          }
        }
        // F: Type-3 Absolute Zero Cannon (22m range, exact surface/building/trap raycast + 75 direct dmg + 2.2s Freeze!)
        if (kAnim.absZero.chargePower > 0.05) {
          state.shake = Math.max(state.shake, 0.06 + 0.14 * kAnim.absZero.chargePower);
        }
        if (kAnim.absZero.firingPower > 0.08) {
          const ro = kAnim.absZero.muzzleWorldPos;
          let rd = kAnim.absZero.beamDirWorld;
          if (ownerKey !== state.playerRole && foeAnim) {
            const toFoe = v3.norm(v3.sub(foeCtr, ro));
            if (v3.dot(rd, toFoe) > 0.40) rd = v3.norm(v3.lerp(rd, toFoe, 0.88));
          }
          state.shake = Math.max(state.shake, 0.28 * kAnim.absZero.firingPower);
          let bestT = 22.0;
          const surfAZ = raySurfaceHit(ro, rd, bestT);
          if (surfAZ) bestT = surfAZ.t;
          for (const b of env.buildings || []) {
            if (b.destroyed) continue;
            const bY = b.baseY || 0.0;
            const tb = rayBoxHitWithNormal(ro, rd, [b.x - b.halfX, bY, b.z - b.halfZ], [b.x + b.halfX, bY + b.h, b.z + b.halfZ], bestT);
            if (tb !== null && tb.t < bestT) { bestT = tb.t; damageBuilding(b, 140 * dt, true, false); }
          }
          if (env.traps) {
            for (const tr of env.traps) {
              if (tr.triggered) continue;
              const tt = rayBoxHit(ro, rd, [tr.x - tr.radius, 0, tr.z - tr.radius], [tr.x + tr.radius, tr.h, tr.z + tr.radius], bestT);
              if (tt !== null && tt < bestT) { bestT = tt; detonateTrap(tr); }
            }
          }
          if (foeAnim) {
            const tFoe = raySphereHit(ro, rd, foeCtr, getTargetRadius(foeKey) + 0.85, bestT);
            if (tFoe !== null) {
              bestT = tFoe;
              const hp = v3.add(ro, v3.scale(rd, bestT));
              if (!kAnim.absZero.hitApplied) {
                kAnim.absZero.hitApplied = true;
                const foeInv = isRoleInvulnerable(foeKey);
                applyDamage(foeKey, 75, 42, hp, [rd[0], 0.1, rd[2]], [0.55, 0.96, 1.0], { isBeam: true, isUlt: true, isCryoBurst: true, beamOrigin: ro });
                if (!foeInv && typeof foeAnim.triggerFreeze === 'function') {
                  if (foeAnim.triggerFreeze(4.2)) {
                    foeAnim.freeze.isAbsoluteZero = true;
                    audio.playCryoBurst();
                    spawnShockRing(hp, [0.65, 0.96, 1.0], 6.4, 0.48);
                    spawnImpactFlare(hp, [0.80, 0.98, 1.0], 1.8, 5.2, 0.34);
                  }
                }
              }
            }
          }
          const hitPt = v3.add(ro, v3.scale(rd, bestT));
          if (Math.random() < dt * 24.0) {
            spawnPuff(hitPt, 2, { speed: 3.2, upSpeed: 2.6, spread: 1.0, gravity: -0.6, size0: 0.50, size1: 2.5, color: [0.76, 0.97, 1.0, 0.72], life: 0.60 });
          }
          if (isMir) mirrorKiryuAbsZeroHit = hitPt; else kiryuAbsZeroHit = hitPt;
        }
      };

      if (kiryuActive) processKiryuCombat('kiryu', kiryuAnim, false);
      if (mirrorActive && state.fighters.mirror.species === 'kiryu') processKiryuCombat('mirror', state.fighters.mirror.anim, true);

      // Step Active Kiryu Projectiles & Slash Ribbons
      for (let i = activeKiryuRails.length - 1; i >= 0; i--) {
        activeKiryuRails[i].age += dt;
        if (activeKiryuRails[i].age >= activeKiryuRails[i].life) activeKiryuRails.splice(i, 1);
      }
      for (let i = activeKiryuRibbons.length - 1; i >= 0; i--) {
        activeKiryuRibbons[i].age += dt;
        if (activeKiryuRibbons[i].age >= activeKiryuRibbons[i].life) activeKiryuRibbons.splice(i, 1);
      }
      for (let i = activeKiryuRockets.length - 1; i >= 0; i--) {
        const rk = activeKiryuRockets[i];
        rk.age += dt;
        const foeKey = getFoeKey(rk.owner);
        const foeF = state.fighters[foeKey];
        const foeCtr = getTargetCenter(foeKey);
        // 2-Phase Auto-Homing Guidance: Launch cleanly upward along barrel (0..0.20s) -> Ignite booster & curve directly onto enemy!
        if (rk.age >= 0.20 && foeF && foeF.hp > 0) {
          rk.speed = Math.min(34.5, rk.speed + 28.0 * dt);
          const sp = rk.spread || [0, 0, 0];
          const aimPt = [foeCtr[0] + sp[0], foeCtr[1] + sp[1], foeCtr[2] + sp[2]];
          const toFoe = v3.norm(v3.sub(aimPt, rk.pos));
          const turnRate = Math.min(1.0, dt * (4.8 + (rk.age - 0.20) * 11.0));
          rk.dir = v3.norm(v3.lerp(rk.dir, toFoe, turnRate));
        }
        const step = rk.speed * dt;
        rk.pos[0] += rk.dir[0] * step; rk.pos[1] += rk.dir[1] * step; rk.pos[2] += rk.dir[2] * step;
        rk.smokeAcc += dt;
        if (rk.smokeAcc > 0.024) {
          rk.smokeAcc = 0;
          spawnPuff(rk.pos, 1, { speed: 0.35, upSpeed: 0.55, spread: 0.14, gravity: -0.2, size0: 0.14, size1: 0.68, color: [0.90, 0.93, 0.96, 0.52], life: 0.52 });
        }
        let exploded = false;
        if (v3.dist(rk.pos, foeCtr) < getTargetRadius(foeKey) + 0.95) {
          exploded = true;
          applyDamage(foeKey, rk.dmg, 9, rk.pos.slice(), [rk.dir[0], 0.12, rk.dir[2]], [1.0, 0.68, 0.25]);
        }
        if (!exploded) {
          for (const b of env.buildings || []) {
            if (b.destroyed) continue;
            if (Math.abs(rk.pos[0] - b.x) < b.halfX + 0.5 && Math.abs(rk.pos[2] - b.z) < b.halfZ + 0.5 && rk.pos[1] < (b.baseY || 0) + b.h + 0.4) {
              exploded = true;
              damageBuilding(b, 42, true, false);
              break;
            }
          }
        }
        if (!exploded && rk.pos[1] <= (env.getGroundHeight ? env.getGroundHeight(rk.pos[0], rk.pos[2]) : 0) + 0.15) {
          exploded = true;
        }
        if (exploded || rk.age >= rk.life) {
          if (exploded) {
            audio.playExplosion(0.42);
            spawnShockRing(rk.pos, [1.0, 0.72, 0.28], 2.4, 0.26);
            spawnImpactFlare(rk.pos, [1.0, 0.85, 0.45], 0.8, 2.0, 0.18);
            spawnPuff(rk.pos, 6, { kind: 'fireball', speed: 3.5, upSpeed: 3.2, spread: 0.4, gravity: -1.2, size0: 0.35, size1: 1.45, color: [1.1, 0.62, 0.18, 0.82], life: 0.45 });
          }
          activeKiryuRockets.splice(i, 1);
        }
      }

      // Ambient 1949 Ginza War-Smoke Columns (only on Ginza war-torn map!)
      if ((env.theme || 0) === 0 && env.craters && env.craters.length > 0) {
        smokeTimer -= dt;
        if (smokeTimer <= 0) {
          smokeTimer = 0.10;
          const cr = env.craters[Math.floor(Math.random() * env.craters.length)];
          spawnPuff([cr.x, 0.12, cr.z], 1, {
            speed: 0.55, upSpeed: 1.55, spread: cr.r * 0.75, gravity: -0.28,
            size0: 1.10, size1: 4.2, color: [0.11, 0.115, 0.12, 0.36], life: 2.9
          });
        }
      }
      // Theme-Specific Ambient Airborne Particles:
      //  - theme 0 (1949 Ginza): war-smoke & drifting grey ash motes
      //  - theme 1 (Sunny Mountain Forest): clean air + sparse drifting green forest leaves!
      //  - theme 2 (Himeji Castle): clean air + gentle falling pink sakura cherry blossoms!
      //  - theme 3 (Neon Metropolis): clean night air (zero ash/smoke!)
      const curThemeAmb = env.theme || 0;
      if (curThemeAmb === 0) {
        ashMoteTimer -= dt;
        if (ashMoteTimer <= 0) {
          ashMoteTimer = 0.065;
          const pRef = state.fighters[state.playerRole].anim.pos;
          if (Math.random() < 0.45) {
            pushParticle({
              kind: 'puff',
              pos: [pRef[0] + (Math.random() - 0.5) * 28.0, 0.45 + Math.random() * 2.2, pRef[2] + (Math.random() - 0.5) * 28.0],
              vel: [0.85 + Math.random() * 0.65, 0.04 + Math.random() * 0.12, -0.45 + Math.random() * 0.50],
              gravity: 0.0, drag: 0, bounce: 0,
              rot: Math.random() * 6.283, rotSpd: 0.18, seed: Math.random(),
              size0: 1.85, size1: 4.40,
              color: [0.46, 0.48, 0.49, 0.16],
              age: 0, life: 2.6 + Math.random() * 1.4
            });
          } else {
            pushParticle({
              kind: 'puff',
              pos: [pRef[0] + (Math.random() - 0.5) * 24.0, 0.6 + Math.random() * 5.2, pRef[2] + (Math.random() - 0.5) * 24.0],
              vel: [0.75 + Math.random() * 0.65, -0.06 + Math.random() * 0.22, -0.35 + Math.random() * 0.45],
              gravity: 0.0, drag: 0, bounce: 0,
              rot: Math.random() * 6.283, rotSpd: 0.35, seed: Math.random(),
              size0: 0.18, size1: 0.48,
              color: [0.34, 0.35, 0.36, 0.24],
              age: 0, life: 2.6 + Math.random() * 1.4
            });
          }
        }
      } else if (curThemeAmb === 1) {
        ashMoteTimer -= dt;
        if (ashMoteTimer <= 0) {
          ashMoteTimer = isTouchDevice ? 0.28 : 0.16;
          const pRef = state.fighters[state.playerRole].anim.pos;
          const gTone = 0.54 + Math.random() * 0.22;
          pushParticle({
            kind: 'puff',
            pos: [pRef[0] + (Math.random() - 0.5) * 24.0, pRef[1] + 1.2 + Math.random() * 5.8, pRef[2] + (Math.random() - 0.5) * 24.0],
            vel: [0.65 + Math.random() * 0.75, -0.26 - Math.random() * 0.24, -0.35 + Math.random() * 0.65],
            gravity: 0.04, drag: 0.15, bounce: 0,
            rot: Math.random() * 6.283, rotSpd: 2.4 + Math.random() * 2.0, seed: Math.random(),
            size0: 0.075, size1: 0.105,
            color: [0.22 + Math.random() * 0.14, gTone, 0.14 + Math.random() * 0.08, 0.85],
            age: 0, life: 3.0 + Math.random() * 1.6
          });
        }
      } else if (curThemeAmb === 2) {
        // Osaka Castle Spring Sakura Fubuki — Delicate Fine Blurred Pink Sakura Petals (subtle up-close V-notch!)
        ashMoteTimer -= dt;
        if (ashMoteTimer <= 0) {
          ashMoteTimer = isTouchDevice ? 0.22 : 0.13;
          const pRef = state.fighters[state.playerRole].anim.pos;
          const pSz = 0.052 + Math.random() * 0.036;
          pushParticle({
            kind: 'petal',
            pos: [pRef[0] + (Math.random() - 0.5) * 24.0, pRef[1] + 1.4 + Math.random() * 5.8, pRef[2] + (Math.random() - 0.5) * 24.0],
            vel: [0.55 + Math.random() * 0.60, -0.34 - Math.random() * 0.22, -0.25 + Math.random() * 0.55],
            gravity: 0.02, drag: 0.18, bounce: 0,
            rot: Math.random() * 6.283, rotSpd: (Math.random() < 0.5 ? -1 : 1) * (2.0 + Math.random() * 2.2), seed: Math.random(),
            size0: pSz, size1: pSz * 1.12,
            color: [1.0, 0.78 + Math.random() * 0.12, 0.86 + Math.random() * 0.10, 0.84],
            age: 0, life: 3.6 + Math.random() * 1.6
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
        const shOff = state.playerRole === 'kiryu' ? 1.48 : 0.65;
        const shRightX = Math.cos(cam.yaw) * shOff;
        const shRightZ = -Math.sin(cam.yaw) * shOff;
        const tx = pAnim.pos[0] + shRightX;
        const ty = pAnim.pos[1] + (state.playerRole === 'ghidorah' ? 2.45 : (state.playerRole === 'kiryu' ? 2.75 : (state.playerRole === 'mothra' ? 1.35 : 2.25)));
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
          if (b.destroyed || b.kind === 'tree') continue;
          const bY = b.baseY || 0.0;
          const th = rayBoxHit(
            tgt,
            rawDir,
            [b.x - b.halfX - 0.35, bY, b.z - b.halfZ - 0.35],
            [b.x + b.halfX + 0.35, bY + b.h + 0.25, b.z + b.halfZ + 0.35],
            safeDist
          );
          if (th !== null && th > 0.35) {
            safeDist = Math.min(safeDist, Math.max(2.35, th - 0.45));
          }
        }
        // Smooth spring-damped camera arm: pull in quickly on wall contact, ease back out cleanly!
        if (!Number.isFinite(cam.curDist)) cam.curDist = cam.dist;
        const distLerp = safeDist < cam.curDist ? 0.38 : 0.14;
        cam.curDist = lerp(cam.curDist, safeDist, distLerp);
        safeDist = Math.min(safeDist, cam.curDist);
      } else {
        cam.curDist = cam.dist;
      }

      const eyeX = tgt[0] + rawDir[0] * safeDist;
      const eyeZ = tgt[2] + rawDir[2] * safeDist;
      const eyeGround = (!isShowcase && env.getGroundHeight) ? env.getGroundHeight(eyeX, eyeZ) : 0.0;
      const eye = [
        eyeX,
        Math.max(isShowcase ? 0.32 : (eyeGround + 0.75), tgt[1] + rawDir[1] * safeDist),
        eyeZ
      ];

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
        // Compute Exact 3D World Point & Enemy Target Lock under the Damped Crosshair!
        // Uses REAL terrain height (raySurfaceHit) + ignores player's own rooftop when aiming down so rooftop sniping hits enemies below dead-center!
        const startT = Math.max(1.6, safeDist - 0.85);
        const rayStart = v3.add(eye, v3.scale(aimDir, startT));
        const meF = state.fighters[state.playerRole];
        const mePos = meF && meF.anim ? meF.anim.pos : [0, 0, 0];

        let bestAimT = 48.0;
        const surfAim = raySurfaceHit(rayStart, aimDir, bestAimT);
        if (surfAim && surfAim.t > 0.5 && surfAim.t < bestAimT) {
          bestAimT = surfAim.t;
        }
        for (let i = 0; i < env.buildings.length; i++) {
          const b = env.buildings[i];
          if (b.destroyed) continue;
          const bY = b.baseY || 0.0;
          const bTop = bY + b.h;
          // If player is standing on top of this building and aiming downward, don't let the roof edge steal the crosshair from enemies below!
          const standingOnThis = Math.abs(mePos[0] - b.x) <= b.halfX + 0.85 && Math.abs(mePos[2] - b.z) <= b.halfZ + 0.85 && mePos[1] >= bTop - 0.85;
          if (standingOnThis && aimDir[1] < -0.10) continue;
          const tb = rayBoxHit(rayStart, aimDir, [b.x - b.halfX, bY, b.z - b.halfZ], [b.x + b.halfX, bTop, b.z + b.halfZ], bestAimT);
          if (tb !== null && tb > 1.2 && tb < bestAimT) bestAimT = tb;
        }
        const foeCenter = getTargetCenter(state.opponentRole);
        const tFoe = raySphereHit(rayStart, aimDir, foeCenter, getTargetRadius(state.opponentRole) + 0.55, bestAimT);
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
      const activeHdri = (!isStudio && hdriBank[env.theme || 0] && hdriBank[env.theme || 0].ready) ? hdriBank[env.theme || 0] : null;
      let curClipY = -9999.0;
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, activeHdri ? activeHdri.tex : hdriFallbackTex);
      const bindHdriUniforms = (uObj) => {
        if (!uObj) return;
        if (uObj.uHdriTex) gl.uniform1i(uObj.uHdriTex, 2);
        if (uObj.uHdriReady) gl.uniform1f(uObj.uHdriReady, activeHdri ? 1.0 : 0.0);
        if (uObj.uHdriExp) gl.uniform1f(uObj.uHdriExp, activeHdri ? activeHdri.exposure : 1.0);
        if (uObj.uClipY) gl.uniform1f(uObj.uClipY, curClipY);
      };

      const drawEnvWorld = (passVP, passEye, isRefl) => {
        gl.disable(gl.CULL_FACE);
        gl.useProgram(progEnv);
        gl.uniformMatrix4fv(uEnv.uViewProj, false, passVP);
        gl.uniform3fv(uEnv.uCamPos, passEye);
        gl.uniform3fv(uEnv.uSunDir, sunDir);
        gl.uniform1f(uEnv.uTime, nowSec);
        gl.uniform1i(uEnv.uMapTheme, env.theme || 0);
        gl.uniform1f(uEnv.uGzBeamPwr, gzAnim.breath.beamPower);
        gl.uniform3fv(uEnv.uGzMuzzle, gzAnim.breath.muzzleWorldPos);
        gl.uniform3fv(uEnv.uGzHit, gzBeamHit);
        gl.uniform1f(uEnv.uKgBeamPwr, kgAnim.beam.beamPower);
        gl.uniform3fv(uEnv.uKgHit0, kgBeamHits[0]);
        gl.uniform3fv(uEnv.uKgHit1, kgBeamHits[1]);
        gl.uniform3fv(uEnv.uKgHit2, kgBeamHits[2]);
        bindHdriUniforms(uEnv);
        gl.bindVertexArray(vaoEnv);
        gl.drawElements(gl.TRIANGLES, env.indices.length, envIdxType, 0);

        // 1b) Draw GPU-Instanced Wind-Animated Meadow Grass Field (skipped in planar reflection pass for speed!)
        if (!isRefl && grassInstCount > 0) {
          gl.disable(gl.CULL_FACE);
          gl.useProgram(progGrass);
          gl.uniformMatrix4fv(uGrass.uViewProj, false, passVP);
          gl.uniform1f(uGrass.uTime, nowSec);
          gl.uniform3fv(uGrass.uCamPos, passEye);
          gl.uniform3fv(uGrass.uSunDir, sunDir);
          bindHdriUniforms(uGrass);
          const actRoles = getActiveRoles();
          const f0 = actRoles[0] && state.fighters[actRoles[0]] ? state.fighters[actRoles[0]].anim : null;
          const f1 = actRoles[1] && state.fighters[actRoles[1]] ? state.fighters[actRoles[1]].anim : null;
          gl.uniform4f(uGrass.uKaiju0, f0 ? f0.pos[0] : 999, f0 ? f0.pos[1] : 999, f0 ? f0.pos[2] : 999, f0 ? 2.6 : 0.0);
          gl.uniform4f(uGrass.uKaiju1, f1 ? f1.pos[0] : 999, f1 ? f1.pos[1] : 999, f1 ? f1.pos[2] : 999, f1 ? 2.6 : 0.0);
          gl.bindVertexArray(vaoGrass);
          gl.drawElementsInstanced(gl.TRIANGLES, grassBladeIdxCount, gl.UNSIGNED_SHORT, 0, grassInstCount);
          gl.enable(gl.CULL_FACE);
        }

        // 1c) Draw Alpha-Cutout Realistic Pine & Sakura Branch-Card Foliage (single draw call -> included in PC reflection!)
        if (foliageIdxCount > 0) {
          gl.disable(gl.CULL_FACE);
          gl.useProgram(progFoliage);
          gl.uniformMatrix4fv(uFoliage.uViewProj, false, passVP);
          gl.uniform1f(uFoliage.uTime, nowSec);
          gl.uniform3fv(uFoliage.uCamPos, passEye);
          gl.uniform3fv(uFoliage.uSunDir, sunDir);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, foliageTex);
          gl.uniform1i(uFoliage.uTex, 0);
          bindHdriUniforms(uFoliage);
          gl.bindVertexArray(vaoFoliage);
          gl.drawElements(gl.TRIANGLES, foliageIdxCount, foliageIdxType, 0);
          gl.enable(gl.CULL_FACE);
        }

        // 1d) Draw Hardware-Instanced Free GLB City & Osaka Castle Models (multi-material textured GLBs!)
        if (env.glbInstances && env.glbInstances.length > 0 && env.glbModelNames) {
          gl.disable(gl.CULL_FACE);
          gl.useProgram(progGlb);
          gl.uniformMatrix4fv(uGlb.uViewProj, false, passVP);
          gl.uniform3fv(uGlb.uCamPos, passEye);
          gl.uniform3fv(uGlb.uSunDir, sunDir);
          gl.uniform1f(uGlb.uTime, nowSec);
          gl.uniform1i(uGlb.uMapTheme, env.theme || 0);
          gl.uniform1i(uGlb.uGlbTex, 0);
          gl.uniform1f(uGlb.uGzBeamPwr, gzAnim.breath.beamPower);
          gl.uniform3fv(uGlb.uGzMuzzle, gzAnim.breath.muzzleWorldPos);
          gl.uniform3fv(uGlb.uGzHit, gzBeamHit);
          gl.uniform1f(uGlb.uKgBeamPwr, kgAnim.beam.beamPower);
          gl.uniform3fv(uGlb.uKgHit0, kgBeamHits[0]);
          gl.uniform3fv(uGlb.uKgHit1, kgBeamHits[1]);
          gl.uniform3fv(uGlb.uKgHit2, kgBeamHits[2]);
          bindHdriUniforms(uGlb);
          for (let mi = 0; mi < env.glbModelNames.length; mi++) {
            const mName = env.glbModelNames[mi];
            const gpu = getOrBuildGlbGpu(mName);
            if (!gpu) continue;
            let cnt = 0;
            for (let ii = 0; ii < env.glbInstances.length && cnt < MAX_GLB_INST_PER_MODEL; ii++) {
              const inst = env.glbInstances[ii];
              if (inst.model !== mName) continue;
              const o = cnt * 4;
              glbScratchPosYaw[o]     = inst.x;
              glbScratchPosYaw[o + 1] = inst.y;
              glbScratchPosYaw[o + 2] = inst.z;
              glbScratchPosYaw[o + 3] = inst.yaw;
              glbScratchScaleSt[o]     = inst.targetH / gpu.height;
              glbScratchScaleSt[o + 1] = inst.collapseScale;
              glbScratchScaleSt[o + 2] = inst.heat || 0.0;
              glbScratchScaleSt[o + 3] = 0.0;
              cnt++;
            }
            if (cnt > 0) {
              gl.bindBuffer(gl.ARRAY_BUFFER, gpu.bInstPos);
              gl.bufferSubData(gl.ARRAY_BUFFER, 0, glbScratchPosYaw, 0, cnt * 4);
              gl.bindBuffer(gl.ARRAY_BUFFER, gpu.bInstScl);
              gl.bufferSubData(gl.ARRAY_BUFFER, 0, glbScratchScaleSt, 0, cnt * 4);
              for (let pi = 0; pi < gpu.parts.length; pi++) {
                const pt = gpu.parts[pi];
                gl.activeTexture(gl.TEXTURE0);
                gl.bindTexture(gl.TEXTURE_2D, pt.tex || hdriFallbackTex);
                gl.uniform1f(uGlb.uHasTex, pt.tex ? 1.0 : 0.0);
                gl.bindVertexArray(pt.vao);
                gl.drawElementsInstanced(gl.TRIANGLES, pt.count, pt.type, 0, cnt);
              }
            }
          }
        }
      };

      const showGz = isRoleActive('godzilla');
      const showKg = isRoleActive('ghidorah');
      const showMl = isRoleActive('mothra') && !!mlAnim && !!progMl;
      const showLeo = isRoleActive('leo') && !!leoAnim && !!progLeo && !!leoGL;
      if (!kiryuGL) tryInitKiryuGL();
      const showKiryu = isRoleActive('kiryu') && !!kiryuAnim && !!progKiryu && !!kiryuGL;
      const showMirror = isRoleActive('mirror') && !!state.fighters.mirror.anim;
      const mirrorSp = state.fighters.mirror.species;
      const mirrorF = state.fighters.mirror;
      const mirrorA = mirrorF.anim;

      const drawGzSolid = (anim, ft, altFlag, passVP, passEye) => {
        gl.useProgram(progGz);
        gl.uniformMatrix4fv(uGz.uViewProj, false, passVP);
        gl.uniformMatrix4fv(uGz['uBones[0]'], false, anim.skinMatrices);
        gl.uniform1i(uGz.uShadowPass, 0);
        gl.uniform1f(uGz.uShadowY, isStudio ? 0.012 : (anim.groundY + 0.032));
        gl.uniform3fv(uGz.uCamPos, passEye);
        gl.uniform3fv(uGz.uSunDir, sunDir);
        gl.uniform1f(uGz.uTime, nowSec);
        gl.uniform1f(uGz.uDorsalProgress, anim.breath.dorsalProgress);
        gl.uniform1f(uGz.uDorsalIntensity, anim.breath.dorsalIntensity);
        gl.uniform1f(uGz.uMouthGlow, anim.breath.mouthGlow);
        gl.uniform1f(uGz.uBeamPower, anim.breath.beamPower);
        gl.uniform1f(uGz.uChestEmber, anim.breath.chestEmber);
        gl.uniform1f(uGz.uHitFlash, ft.hitFlash);
        gl.uniform1f(uGz.uFreezeLevel, anim.freeze ? anim.freeze.level : 0.0);
        gl.uniform1f(uGz.uGuardGlow, anim.guard ? anim.guard.blend : 0.0);
        gl.uniform1i(uGz.uStudioMode, isStudio ? 1 : 0);
        gl.uniform1i(uGz.uAltSkin, altFlag);
        gl.uniform3fv(uGz.uMuzzlePos, anim.breath.muzzleWorldPos);
        gl.uniform3fv(uGz.uChestPos, anim.breath.chestWorldPos);
        bindHdriUniforms(uGz);
        gl.bindVertexArray(gzGL.vao);
        gl.drawElements(gl.TRIANGLES, gzGL.count, gzGL.type, 0);
      };

      const drawKgSolid = (anim, ft, altFlag, passVP, passEye) => {
        gl.useProgram(progKg);
        gl.uniformMatrix4fv(uKg.uViewProj, false, passVP);
        gl.uniformMatrix4fv(uKg['uBones[0]'], false, anim.skinMatrices);
        gl.uniform1i(uKg.uShadowPass, 0);
        gl.uniform1f(uKg.uShadowY, isStudio ? 0.012 : (anim.groundY + 0.032));
        gl.uniform3fv(uKg.uCamPos, passEye);
        gl.uniform3fv(uKg.uSunDir, sunDir);
        gl.uniform1f(uKg.uTime, nowSec);
        gl.uniform1f(uKg.uNeckProgress, anim.beam.neckProgress);
        gl.uniform1f(uKg.uNeckIntensity, anim.beam.neckIntensity);
        gl.uniform1f(uKg.uMouthGlow, anim.beam.mouthGlow);
        gl.uniform1f(uKg.uBeamPower, anim.beam.beamPower);
        gl.uniform1f(uKg.uResidualSpark, anim.beam.residualSpark);
        gl.uniform1f(uKg.uHitFlash, ft.hitFlash);
        gl.uniform1f(uKg.uFreezeLevel, anim.freeze ? anim.freeze.level : 0.0);
        gl.uniform1f(uKg.uEvadeGlow, 0.0);
        gl.uniform1f(uKg.uBlueGravGlow, anim.gravWave ? (anim.gravWave.neckBlueGlow || 0.0) : 0.0);
        gl.uniform1i(uKg.uStudioMode, isStudio ? 1 : 0);
        gl.uniform1i(uKg.uAltSkin, altFlag);
        gl.uniform3fv(uKg.uMuzzle0, anim.muzzles[0].pos);
        gl.uniform3fv(uKg.uMuzzle1, anim.muzzles[1].pos);
        gl.uniform3fv(uKg.uMuzzle2, anim.muzzles[2].pos);
        bindHdriUniforms(uKg);
        gl.bindVertexArray(kgGL.vao);
        gl.drawElements(gl.TRIANGLES, kgGL.count, kgGL.type, 0);
      };

      const drawMlSolid = (anim, ft, altFlag, passVP, passEye) => {
        gl.useProgram(progMl);
        gl.uniformMatrix4fv(uMl.uViewProj, false, passVP);
        gl.uniformMatrix4fv(uMl['uBones[0]'], false, anim.skinMatrices);
        gl.uniform1i(uMl.uShadowPass, 0);
        gl.uniform1f(uMl.uShadowY, isStudio ? 0.012 : (anim.groundY + 0.032));
        gl.uniform3fv(uMl.uCamPos, passEye);
        gl.uniform3fv(uMl.uSunDir, sunDir);
        gl.uniform1f(uMl.uTime, nowSec);
        gl.uniform1f(uMl.uSilkPower, anim.silk ? anim.silk.beamPower : 0.0);
        gl.uniform1f(uMl.uSilkArmorGlow, anim.silkArmor ? anim.silkArmor.glow : 0.0);
        gl.uniform1f(uMl.uHitFlash, ft.hitFlash);
        gl.uniform1f(uMl.uFreezeLevel, anim.freeze ? anim.freeze.level : 0.0);
        gl.uniform1i(uMl.uStudioMode, isStudio ? 1 : 0);
        gl.uniform1i(uMl.uAltSkin, altFlag);
        bindHdriUniforms(uMl);
        gl.bindVertexArray(mlGL.vao);
        gl.drawElements(gl.TRIANGLES, mlGL.count, mlGL.type, 0);
      };

      const drawLeoSolid = (anim, ft, altFlag, passVP, passEye, isRefl, isSummon) => {
        gl.disable(gl.CULL_FACE);
        gl.useProgram(progLeo);
        gl.uniformMatrix4fv(uLeo.uViewProj, false, passVP);
        gl.uniformMatrix4fv(uLeo['uBones[0]'], false, anim.skinMatrices);
        gl.uniform1i(uLeo.uShadowPass, 0);
        gl.uniform1f(uLeo.uShadowY, isStudio ? 0.012 : (anim.groundY + 0.032));
        gl.uniform3fv(uLeo.uCamPos, passEye);
        gl.uniform3fv(uLeo.uSunDir, sunDir);
        gl.uniform1f(uLeo.uTime, nowSec);
        gl.uniform1f(uLeo.uFurLenScale, isSummon ? 0.48 : 0.60);
        gl.uniform1f(uLeo.uScalePower, isSummon ? 0.18 : (anim.scalePower || 0.0));
        gl.uniform1f(uLeo.uMirrorGlow, isSummon ? 0.16 : (anim.mirror ? anim.mirror.glow : 0.0));
        gl.uniform1f(uLeo.uHitFlash, ft.hitFlash);
        gl.uniform1f(uLeo.uFreezeLevel, anim.freeze ? anim.freeze.level : 0.0);
        gl.uniform1i(uLeo.uStudioMode, isStudio ? 1 : 0);
        gl.uniform1i(uLeo.uAltSkin, altFlag);
        bindHdriUniforms(uLeo);
        gl.uniform1f(uLeo.uShellH, 0.0);
        gl.bindVertexArray(leoGL.base.vao);
        gl.drawElements(gl.TRIANGLES, leoGL.base.count, leoGL.base.type, 0);
        if (!isRefl) {
          // Lightweight GPU budget for 3rd kaiju (Summoned Ally Imago): 1 shell on mobile (2 total draws!), 4 on PC!
          const leoShells = isSummon ? (isTouchDevice ? 1 : 4) : (isTouchDevice ? 4 : 10);
          gl.bindVertexArray(leoGL.fur.vao);
          for (let sh = 1; sh <= leoShells; sh++) {
            gl.uniform1f(uLeo.uShellH, sh / leoShells);
            gl.drawElements(gl.TRIANGLES, leoGL.fur.count, leoGL.fur.type, 0);
          }
        }
      };

      const drawKiryuSolid = (anim, ft, altFlag, passVP, passEye) => {
        if (!progKiryu || !kiryuGL || !kiryuTex) return;
        gl.disable(gl.CULL_FACE);
        gl.useProgram(progKiryu);
        gl.uniformMatrix4fv(uKiryu.uViewProj, false, passVP);
        gl.uniformMatrix4fv(uKiryu['uBones[0]'], false, anim.skinMatrices);
        gl.uniform1i(uKiryu.uShadowPass, 0);
        gl.uniform1f(uKiryu.uShadowY, isStudio ? 0.012 : (anim.groundY + 0.032));
        gl.uniform3fv(uKiryu.uCamPos, passEye);
        gl.uniform3fv(uKiryu.uSunDir, sunDir);
        gl.uniform1f(uKiryu.uTime, nowSec);
        gl.uniform1f(uKiryu.uHitFlash, ft.hitFlash);
        gl.uniform1f(uKiryu.uFreezeLevel, anim.freeze && anim.freeze.active ? 1.0 : 0.0);
        gl.uniform1f(uKiryu.uCoreGlow, Math.max(anim.absZero.chargePower || 0, anim.absZero.firingPower || 0));
        gl.uniform1i(uKiryu.uStudioMode, isStudio ? 1 : 0);
        gl.uniform1i(uKiryu.uAltSkin, altFlag);
        gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, kiryuTex.albedo); gl.uniform1i(uKiryu.uAlbedoTex, 4);
        gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, kiryuTex.normal); gl.uniform1i(uKiryu.uNormalTex, 5);
        gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, kiryuTex.eyeAmber); gl.uniform1i(uKiryu.uEyeTex, 6);
        gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, kiryuTex.eyeRed); gl.uniform1i(uKiryu.uEyeRedTex, 7);
        bindHdriUniforms(uKiryu);
        gl.bindVertexArray(kiryuGL.vao);
        gl.drawElements(gl.TRIANGLES, kiryuGL.count, kiryuGL.type, 0);
      };

      const drawAllKaiju = (passVP, passEye, isRefl) => {
        if (showGz) drawGzSolid(gzAnim, state.fighters.godzilla, 0, passVP, passEye);
        if (showKg) drawKgSolid(kgAnim, state.fighters.ghidorah, 0, passVP, passEye);
        if (showMl) drawMlSolid(mlAnim, state.fighters.mothra, 0, passVP, passEye);
        if (showLeo) drawLeoSolid(leoAnim, state.fighters.leo, 0, passVP, passEye, isRefl, false);
        if (showKiryu) drawKiryuSolid(kiryuAnim, state.fighters.kiryu, 0, passVP, passEye);
        if (showMirror) {
          if (mirrorSp === 'godzilla') drawGzSolid(mirrorA, mirrorF, 1, passVP, passEye);
          else if (mirrorSp === 'ghidorah') drawKgSolid(mirrorA, mirrorF, 1, passVP, passEye);
          else if (mirrorSp === 'mothra' && progMl) drawMlSolid(mirrorA, mirrorF, 1, passVP, passEye);
          else if (mirrorSp === 'leo' && progLeo && leoGL) drawLeoSolid(mirrorA, mirrorF, 1, passVP, passEye, isRefl, false);
          else if (mirrorSp === 'kiryu' && progKiryu && kiryuGL) drawKiryuSolid(mirrorA, mirrorF, 1, passVP, passEye);
        }
        if (state.allyImago.active && state.allyImago.anim && !isRefl && progLeo && leoGL) {
          // Auto-flip alt skin if opponent is also Mothra Leo so player instantly distinguishes Ally vs Enemy!
          const allyAlt = (state.allyImago.targetRole && getSpecies(state.allyImago.targetRole) === 'leo') ? 1 : 0;
          drawLeoSolid(state.allyImago.anim, state.allyImago, allyAlt, passVP, passEye, false, true);
        }
      };

      const drawSkyDome = (passInvVP, passEye) => {
        gl.depthFunc(gl.LEQUAL);
        gl.depthMask(false);
        gl.useProgram(progSky);
        gl.uniformMatrix4fv(uSky.uInvViewProj, false, passInvVP);
        gl.uniform3fv(uSky.uCamPos, passEye);
        gl.uniform1f(uSky.uTime, nowSec);
        gl.uniform1i(uSky.uStudioMode, isStudio ? 1 : 0);
        gl.uniform1i(uSky.uMapTheme, env.theme || 0);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, horizonForestTex);
        gl.uniform1i(uSky.uHorizonTex, 1);
        bindHdriUniforms(uSky);
        gl.bindVertexArray(vaoEmpty);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.depthFunc(gl.LESS);
      };

      // ======================== PASS 0: TIERED PLANAR WATER REFLECTION FBO (PC ONLY; 0 COST ON MOBILE!) ========================
      let reflVP = vp;
      let hasPlanarRefl = 0.0;
      if (!isStudio && !isTouchDevice && env.hasWater && wIdxCount > 0 && reflFbo) {
        const reflEye = [eye[0], 2.0 * waterSurfaceY - eye[1], eye[2]];
        const reflTgt = [tgt[0], 2.0 * waterSurfaceY - tgt[1], tgt[2]];
        const reflView = matLookAt(reflEye, reflTgt, [0, 1, 0]);
        reflVP = matMul(proj, reflView);
        const reflInvVP = invertMat4(reflVP);
        gl.bindFramebuffer(gl.FRAMEBUFFER, reflFbo);
        gl.viewport(0, 0, REFL_SIZE, REFL_SIZE);
        gl.depthMask(true);
        gl.clearColor(0.18, 0.24, 0.28, 1.0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        curClipY = waterSurfaceY - 0.04;
        drawEnvWorld(reflVP, reflEye, true);
        drawAllKaiju(reflVP, reflEye, true);
        drawSkyDome(reflInvVP, reflEye);
        curClipY = -9999.0;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, cw, ch);
        gl.depthMask(true);
        gl.depthFunc(gl.LESS);
        hasPlanarRefl = 1.0;
      }

      if (isStudio) {
        gl.useProgram(progStudioFloor);
        gl.uniformMatrix4fv(uSF.uViewProj, false, vp);
        gl.uniform3fv(uSF.uCamPos, eye);
        gl.bindVertexArray(vaoStudioFloor);
        gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
      } else {
        drawEnvWorld(vp, eye, false);
      }

      // 1b..1c-3) Draw Active Kaiju Meshes (Normal + Alternate-Color Mirror Opponent!)
      drawAllKaiju(vp, eye, false);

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
      drawSkyDome(invVP, eye);

      // ======================== PASS 3: STENCIL SHADOWS, SCORCH DECALS & TOKYO BAY OCEAN ========================
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.STENCIL_TEST);
      gl.stencilFunc(gl.EQUAL, 0, 0xff);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(-2.2, -3.5);

      // Compute exact slope-aligned tangent shadow plane so shadows lie flush on Forest hillsides, Osaka Honmaru & Building Roofs!
      const computeShadowPlane = (anim) => {
        if (isStudio) return [0, 1, 0, 0.015];
        const px = anim.pos[0], pz = anim.pos[2];
        // Always project shadows onto actual terrain ground height (NEVER onto a floating rooftop sky-plane!)
        const terrY = env.getGroundHeight ? env.getGroundHeight(px, pz) : 0.0;
        if ((env.theme || 0) === 1 && env.getGroundHeight) {
          // Sample smooth hillside slope centered under the cast shadow!
          const sx = px - sunDir[0] * 1.4, sz = pz - sunDir[2] * 1.4;
          const e = 1.8;
          const hL = env.getGroundHeight(sx - e, sz), hR = env.getGroundHeight(sx + e, sz);
          const hD = env.getGroundHeight(sx, sz - e), hU = env.getGroundHeight(sx, sz + e);
          let nx = -(hR - hL) / (2 * e), ny = 1.0, nz = -(hU - hD) / (2 * e);
          const len = Math.hypot(nx, ny, nz) || 1;
          nx /= len; ny /= len; nz /= len;
          const sy = Math.max(terrY, env.getGroundHeight(sx, sz));
          const d = sx * nx + sy * ny + sz * nz + 0.12;
          return [nx, ny, nz, d];
        }
        return [0, 1, 0, terrY + 0.042];
      };

      if (showGz) {
        gl.useProgram(progGz);
        gl.uniformMatrix4fv(uGz['uBones[0]'], false, gzAnim.skinMatrices);
        gl.uniform1f(uGz.uShadowY, isStudio ? 0.012 : (gzAnim.groundY + 0.038));
        gl.uniform4fv(uGz.uShadowPlane, computeShadowPlane(gzAnim));
        gl.uniform1i(uGz.uShadowPass, 1);
        gl.bindVertexArray(gzGL.vao);
        gl.drawElements(gl.TRIANGLES, gzGL.count, gzGL.type, 0);
      }

      if (showKg) {
        gl.useProgram(progKg);
        gl.uniformMatrix4fv(uKg['uBones[0]'], false, kgAnim.skinMatrices);
        gl.uniform1f(uKg.uShadowY, isStudio ? 0.012 : (kgAnim.groundY + 0.038));
        gl.uniform4fv(uKg.uShadowPlane, computeShadowPlane(kgAnim));
        gl.uniform1i(uKg.uShadowPass, 1);
        gl.bindVertexArray(kgGL.vao);
        gl.drawElements(gl.TRIANGLES, kgGL.count, kgGL.type, 0);
      }

      if (showMl) {
        gl.useProgram(progMl);
        gl.uniformMatrix4fv(uMl['uBones[0]'], false, mlAnim.skinMatrices);
        gl.uniform1f(uMl.uShadowY, isStudio ? 0.012 : (mlAnim.groundY + 0.038));
        gl.uniform4fv(uMl.uShadowPlane, computeShadowPlane(mlAnim));
        gl.uniform1i(uMl.uShadowPass, 1);
        gl.bindVertexArray(mlGL.vao);
        gl.drawElements(gl.TRIANGLES, mlGL.count, mlGL.type, 0);
      }

      if (showLeo) {
        gl.useProgram(progLeo);
        gl.uniformMatrix4fv(uLeo['uBones[0]'], false, leoAnim.skinMatrices);
        gl.uniform1f(uLeo.uShadowY, isStudio ? 0.012 : (leoAnim.groundY + 0.038));
        gl.uniform4fv(uLeo.uShadowPlane, computeShadowPlane(leoAnim));
        gl.uniform1i(uLeo.uShadowPass, 1);
        gl.uniform1f(uLeo.uShellH, 0.0);
        gl.bindVertexArray(leoGL.base.vao);
        gl.drawElements(gl.TRIANGLES, leoGL.base.count, leoGL.base.type, 0);
      }
      if (showKiryu) {
        gl.useProgram(progKiryu);
        gl.uniformMatrix4fv(uKiryu['uBones[0]'], false, kiryuAnim.skinMatrices);
        gl.uniform1f(uKiryu.uShadowY, isStudio ? 0.012 : (kiryuAnim.groundY + 0.038));
        gl.uniform4fv(uKiryu.uShadowPlane, computeShadowPlane(kiryuAnim));
        gl.uniform1i(uKiryu.uShadowPass, 1);
        gl.bindVertexArray(kiryuGL.vao);
        gl.drawElements(gl.TRIANGLES, kiryuGL.count, kiryuGL.type, 0);
      }
      if (state.allyImago.active && state.allyImago.anim && progLeo && leoGL) {
        gl.useProgram(progLeo);
        gl.uniformMatrix4fv(uLeo['uBones[0]'], false, state.allyImago.anim.skinMatrices);
        gl.uniform1f(uLeo.uShadowY, isStudio ? 0.012 : (state.allyImago.anim.groundY + 0.038));
        gl.uniform4fv(uLeo.uShadowPlane, computeShadowPlane(state.allyImago.anim));
        gl.uniform1i(uLeo.uShadowPass, 1);
        gl.uniform1f(uLeo.uShellH, 0.0);
        gl.bindVertexArray(leoGL.base.vao);
        gl.drawElements(gl.TRIANGLES, leoGL.base.count, leoGL.base.type, 0);
      }

      if (showMirror) {
        const spM = computeShadowPlane(mirrorA);
        if (mirrorSp === 'godzilla') {
          gl.useProgram(progGz); gl.uniformMatrix4fv(uGz['uBones[0]'], false, mirrorA.skinMatrices);
          gl.uniform1f(uGz.uShadowY, isStudio ? 0.012 : (mirrorA.groundY + 0.038)); gl.uniform4fv(uGz.uShadowPlane, spM); gl.uniform1i(uGz.uShadowPass, 1);
          gl.bindVertexArray(gzGL.vao); gl.drawElements(gl.TRIANGLES, gzGL.count, gzGL.type, 0);
        } else if (mirrorSp === 'ghidorah') {
          gl.useProgram(progKg); gl.uniformMatrix4fv(uKg['uBones[0]'], false, mirrorA.skinMatrices);
          gl.uniform1f(uKg.uShadowY, isStudio ? 0.012 : (mirrorA.groundY + 0.038)); gl.uniform4fv(uKg.uShadowPlane, spM); gl.uniform1i(uKg.uShadowPass, 1);
          gl.bindVertexArray(kgGL.vao); gl.drawElements(gl.TRIANGLES, kgGL.count, kgGL.type, 0);
        } else if (mirrorSp === 'mothra' && progMl) {
          gl.useProgram(progMl); gl.uniformMatrix4fv(uMl['uBones[0]'], false, mirrorA.skinMatrices);
          gl.uniform1f(uMl.uShadowY, isStudio ? 0.012 : (mirrorA.groundY + 0.038)); gl.uniform4fv(uMl.uShadowPlane, spM); gl.uniform1i(uMl.uShadowPass, 1);
          gl.bindVertexArray(mlGL.vao); gl.drawElements(gl.TRIANGLES, mlGL.count, mlGL.type, 0);
        } else if (mirrorSp === 'leo' && progLeo && leoGL) {
          gl.useProgram(progLeo); gl.uniformMatrix4fv(uLeo['uBones[0]'], false, mirrorA.skinMatrices);
          gl.uniform1f(uLeo.uShadowY, isStudio ? 0.012 : (mirrorA.groundY + 0.038)); gl.uniform4fv(uLeo.uShadowPlane, spM); gl.uniform1i(uLeo.uShadowPass, 1);
          gl.uniform1f(uLeo.uShellH, 0.0); gl.bindVertexArray(leoGL.base.vao); gl.drawElements(gl.TRIANGLES, leoGL.base.count, leoGL.base.type, 0);
        } else if (mirrorSp === 'kiryu' && progKiryu && kiryuGL) {
          gl.useProgram(progKiryu); gl.uniformMatrix4fv(uKiryu['uBones[0]'], false, mirrorA.skinMatrices);
          gl.uniform1f(uKiryu.uShadowY, isStudio ? 0.012 : (mirrorA.groundY + 0.038)); gl.uniform4fv(uKiryu.uShadowPlane, spM); gl.uniform1i(uKiryu.uShadowPass, 1);
          gl.bindVertexArray(kiryuGL.vao); gl.drawElements(gl.TRIANGLES, kiryuGL.count, kiryuGL.type, 0);
        }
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

      // 3c) Unified Native Water.js Ocean / 360° Osaka Moat / Garden Pond Surface (with Tiered Planar Reflection on PC!)
      if (!isStudio && env.hasWater && wIdxCount > 0) {
        gl.useProgram(progWater);
        gl.uniformMatrix4fv(uWat.uViewProj, false, vp);
        gl.uniformMatrix4fv(uWat.uReflViewProj, false, reflVP);
        gl.uniform3fv(uWat.uCamPos, eye);
        gl.uniform3fv(uWat.uSunDir, sunDir);
        gl.uniform1f(uWat.uTime, nowSec);
        gl.uniform1i(uWat.uMapTheme, env.theme || 0);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, waterNormalTex);
        gl.uniform1i(uWat.uWaterNormalTex, 0);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, reflColorTex || hdriFallbackTex);
        gl.uniform1i(uWat.uReflTex, 1);
        gl.uniform1f(uWat.uHasPlanarRefl, hasPlanarRefl);
        bindHdriUniforms(uWat);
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
        gl.drawElements(gl.TRIANGLES, wIdxCount, gl.UNSIGNED_SHORT, 0);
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
        if (p.kind === 'puff' || p.kind === 'fireball' || p.kind === 'wsplash' || p.kind === 'wdrop' || p.kind === 'petal') {
          if (alphaCount >= MAX_INST_PARTS) continue;
          const o = alphaCount * 12;
          alphaPartData[o]     = p.pos[0];
          alphaPartData[o + 1] = p.pos[1];
          alphaPartData[o + 2] = p.pos[2];
          alphaPartData[o + 3] = sz;
          if (p.kind === 'petal') {
            // Mode 7: Crisp 3D-Fluttering Sakura Cherry Blossom Petal!
            alphaPartData[o + 4] = p.rot || 0.0;
            alphaPartData[o + 5] = p.seed || 0.0;
            alphaPartData[o + 6] = 0.0;
            alphaPartData[o + 7] = 7.0 + u;
            alphaPartData[o + 11]= p.color[3] * Math.min(1.0, u * 6.0) * Math.min(1.0, (1.0 - u) * 5.0);
          } else if (p.kind === 'wdrop') {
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
        const isGzOver = !!(gzAnim.overheatMode || gzAnim.breath.previewEmberLock);
        const gStart = gzAnim.breath.muzzleWorldPos;
        const gEnd = gzBeamHit;
        if (isGzOver) {
          // Overdrive Focused Magenta-Violet Converging Laser!
          drawBeamSeg(gStart, gEnd, gzOverCoreCyl, gzOverAuraCyl, gzAnim.breath.beamPower * 1.15, 0.0);
        } else {
          // Normal Plasma Atomic Breath + 2 Crackling Fine Electric-Blue Lightning Arcs!
          drawBeamSeg(gStart, gEnd, gzCoreCyl, gzAuraCyl, gzAnim.breath.beamPower, 0.0);
          const diff = v3.sub(gEnd, gStart);
          const len = v3.len(diff) || 1.0;
          const bz = v3.scale(diff, 1 / len);
          const refUp = Math.abs(bz[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
          const bx = v3.norm(v3.cross(refUp, bz));
          const by = v3.cross(bz, bx);
          for (let a = 0; a < 2; a++) {
            const segs = 5;
            let prev = gStart;
            for (let s = 1; s <= segs; s++) {
              const frac = s / segs;
              const basePt = v3.add(gStart, v3.scale(bz, len * frac));
              const amp = s === segs ? 0.0 : (0.18 + 0.28 * frac);
              const ang = nowSec * 19.0 + a * 3.14 + s * 2.1;
              const nxt = v3.add(basePt, v3.add(v3.scale(bx, Math.cos(ang) * amp), v3.scale(by, Math.sin(ang * 1.3) * amp)));
              drawBeamSeg(prev, nxt, gzArcCore, gzArcAura, gzAnim.breath.beamPower * 0.92, a * 4.1 + s * 1.3);
              prev = nxt;
            }
          }
        }
        gl.bindVertexArray(vaoRing);
        const gzFlares = isGzOver
          ? [{ pt: gStart, rad: 0.52, pwr: 1.35 }, { pt: gEnd, rad: 2.15, pwr: 1.80 }]
          : [{ pt: gStart, rad: 0.82, pwr: 1.30 }, { pt: gEnd, rad: 1.95, pwr: 1.65 }];
        for (const fl of gzFlares) {
          const m = matBasisOrigin(v3.scale(camRight, fl.rad), v3.scale(camUp, fl.rad), camFwd, fl.pt);
          gl.uniformMatrix4fv(uVfx.uModel, false, m);
          if (isGzOver) gl.uniform4f(uVfx.uTint, 1.05, 0.24, 0.88, 1.0);
          else gl.uniform4f(uVfx.uTint, 0.38, 0.90, 1.15, 1.0);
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
          const vBaseY = env.getGroundHeight ? env.getGroundHeight(vc[0], vc[2]) : 0.0;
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

      // Mirror Opponent Beams & Silk VFX
      if (showMirror) {
        if (mirrorSp === 'godzilla' && mirrorA.breath && mirrorA.breath.beamPower > 0.01) {
          drawBeamSeg(mirrorA.breath.muzzleWorldPos, mirrorGzBeamHit, gzOverCoreCyl, gzOverAuraCyl, mirrorA.breath.beamPower * 1.1, 1.9);
        } else if (mirrorSp === 'ghidorah' && mirrorA.beam && mirrorA.beam.beamPower > 0.01) {
          for (let i = 0; i < 3; i++) drawBeamSeg(mirrorA.muzzles[i].pos, mirrorKgBeamHits[i], kgBoltCore, kgBoltAura, mirrorA.beam.beamPower, i * 2.1 + 4.0);
        } else if (mirrorSp === 'mothra' && mirrorA.silk && mirrorA.silk.beamPower > 0.02) {
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
          drawBeamSeg(mirrorA.silk.muzzleWorldPos, mirrorSilkHit, silkCoreCyl, silkAuraCyl, mirrorA.silk.beamPower * 1.1, 3.1);
          gl.blendFunc(gl.ONE, gl.ONE);
        }
      }

      // 4c-1b) Mothra Leo & MFS-3 Kiryu Volumetric VFX (Beams, Lightning Maser, Wrist Railguns, 3D Rockets, Slash Ribbons & Absolute Zero!)
      const hasKiryuVfx = showKiryu || (showMirror && mirrorSp === 'kiryu') || activeKiryuRails.length > 0 || activeKiryuRockets.length > 0 || activeKiryuRibbons.length > 0;
      if (progLeoVfx && (showLeo || hasKiryuVfx || activeLeoLasers.length > 0 || activeLeoMirages.length > 0 || activeLeoCounters.length > 0)) {
        leoVfxVertCount = 0;
        // 0a) Forehead 3 Triangular Golden-White Glowing Emitter Nodes (▲) while firing Cross Heat Laser!
        if (showLeo && leoAnim.crossLaser && (leoAnim.crossLaser.state === 'charging' || leoAnim.crossLaser.state === 'firing')) {
          const mp = leoAnim.crossLaser.muzzleWorldPos;
          const { r: mr, u: mu } = leoBasis(leoAnim.crossLaser.beamDirWorld);
          const nGlow = leoAnim.crossLaser.state === 'firing' ? 1.0 : 0.72;
          const nodeOffs = [
            [mu[0] * 0.11, mu[1] * 0.11, mu[2] * 0.11],
            [-mr[0] * 0.095 - mu[0] * 0.065, -mr[1] * 0.095 - mu[1] * 0.065, -mr[2] * 0.095 - mu[2] * 0.065],
            [ mr[0] * 0.095 - mu[0] * 0.065,  mr[1] * 0.095 - mu[1] * 0.065,  mr[2] * 0.095 - mu[2] * 0.065]
          ];
          for (let ni = 0; ni < 3; ni++) {
            const np = [mp[0] + nodeOffs[ni][0], mp[1] + nodeOffs[ni][1], mp[2] + nodeOffs[ni][2]];
            leoVfxSphere(np, 0.085 * nGlow, [1.0, 0.99, 0.85], 0.98 * nGlow);
            leoVfxSphere(np, 0.17 * nGlow,  [1.0, 0.92, 0.55], 0.42 * nGlow);
          }
        }
        // 0b) Flying Short Tri-Ray Rainbow Prismatic Laser Bolts (Cyan-Blue / Warm-Gold / Rose-Magenta + Fine Lightning Filament!)
        for (let bi = 0; bi < activeLeoLasers.length; bi++) {
          const bolt = activeLeoLasers[bi];
          const len = Math.min(bolt.boltLen, bolt.distTraveled + 0.55);
          const head = bolt.pos;
          const tail = [head[0] - bolt.dir[0] * len, head[1] - bolt.dir[1] * len, head[2] - bolt.dir[2] * len];
          const { r: br, u: bu } = leoBasis(bolt.dir);
          // 3 triangular rays fanning gently from tight forehead triangle toward prismatic forward lance!
          const raySpecs = [
            { ox:  0.00, oy:  1.00, outer: [0.32, 0.84, 1.00], core: [1.00, 0.99, 0.92] }, // Top: Electric Cyan-Blue
            { ox: -0.92, oy: -0.62, outer: [0.46, 0.98, 0.84], core: [1.00, 0.98, 0.82] }, // Lower-Left: Luminous Mint-Gold
            { ox:  0.92, oy: -0.62, outer: [1.00, 0.46, 0.84], core: [1.00, 0.95, 0.94] }  // Lower-Right: Pastel Rose-Magenta
          ];
          for (let ri = 0; ri < 3; ri++) {
            const rs = raySpecs[ri];
            const tSp = 0.085, hSp = 0.24;
            const p0 = [
              tail[0] + (br[0] * rs.ox + bu[0] * rs.oy) * tSp,
              tail[1] + (br[1] * rs.ox + bu[1] * rs.oy) * tSp,
              tail[2] + (br[2] * rs.ox + bu[2] * rs.oy) * tSp
            ];
            const p1 = [
              head[0] + (br[0] * rs.ox + bu[0] * rs.oy) * hSp,
              head[1] + (br[1] * rs.ox + bu[1] * rs.oy) * hSp,
              head[2] + (br[2] * rs.ox + bu[2] * rs.oy) * hSp
            ];
            leoVfxBeam(p0, p1, 0.042, 0.078, 8, rs.core,  0.96);
            leoVfxBeam(p0, p1, 0.115, 0.235, 8, rs.outer, 0.56);
          }
          // Subtle icy-cyan electric spark wisp dancing alongside the tri-ray bolt!
          let prevArc = tail;
          const arcSegs = 4;
          for (let s = 1; s <= arcSegs; s++) {
            const f = s / arcSegs;
            const ang = (bolt.seed || 0) * 5.0 + nowSec * 36.0 + s * 2.4;
            const amp = (s === arcSegs ? 0.05 : 0.28) * Math.sin(f * Math.PI);
            const nxt = [
              tail[0] + (head[0] - tail[0]) * f + (br[0] * Math.cos(ang) + bu[0] * Math.sin(ang)) * amp,
              tail[1] + (head[1] - tail[1]) * f + (br[1] * Math.cos(ang) + bu[1] * Math.sin(ang)) * amp,
              tail[2] + (head[2] - tail[2]) * f + (br[2] * Math.cos(ang) + bu[2] * Math.sin(ang)) * amp
            ];
            leoVfxBeam(prevArc, nxt, 0.022, 0.022, 5, [0.78, 0.94, 1.0], 0.72);
            prevArc = nxt;
          }
        }
        // 1) Excel Dash Mach 85 Shock Cone
        if (showLeo && leoAnim.excelDash.active && leoAnim.excelDash.timer >= leoAnim.excelDash.chargeDur) {
          const lp = leoAnim.pos;
          const fx = leoAnim.excelDash.dirX, fz = leoAnim.excelDash.dirZ;
          const nose = [lp[0] + fx * 1.9, lp[1] + 0.15, lp[2] + fz * 1.9];
          const mid  = [lp[0] - fx * 0.4, lp[1] + 0.08, lp[2] - fz * 0.4];
          const tail = [lp[0] - fx * 2.5, lp[1],        lp[2] - fz * 2.5];
          leoVfxBeam(nose, mid,  0.05, 1.55, 16, [1.0, 0.98, 0.78], 0.52);
          leoVfxBeam(nose, tail, 0.08, 2.55, 18, [0.30, 1.0, 0.58], 0.28);
          for (let r = 0; r < 3; r++) {
            const ru = (nowSec * 4.5 + r * 0.33) % 1.0;
            const rp = [nose[0] - fx * ru * 4.2, nose[1], nose[2] - fz * ru * 4.2];
            const rad = 0.4 + ru * 2.3;
            leoVfxRing(rp, [fx, 0, fz], rad * 0.85, rad, 18, [0.82, 1.0, 0.70], (1.0 - ru) * 0.75);
          }
        }
        // 2) E Reflective Scale Dust Defense (Fine Glittering Emerald-Green Scale Powder swirling around Leo's body!)
        if (showLeo && leoAnim.mirror.active) {
          const lp = leoAnim.pos;
          const fade = Math.min(1.0, leoAnim.mirror.timer * 4.5) * Math.min(1.0, (leoAnim.mirror.duration - leoAnim.mirror.timer) * 3.5);
          const dustCount = isTouchDevice ? 54 : 96;
          for (let d = 0; d < dustCount; d++) {
            const sd = d * 1.6180339;
            const ang = sd * 13.7 + nowSec * (1.2 + (d % 5) * 0.35) * (d % 2 === 0 ? 1 : -1);
            const r = 1.05 + (d % 11) * 0.16 + Math.sin(nowSec * 3.2 + sd * 5.0) * 0.22;
            const yOff = ((d % 13) / 12 - 0.48) * 2.1 + Math.sin(nowSec * 4.4 + sd * 7.0) * 0.28;
            const mp = [lp[0] + Math.cos(ang) * r, lp[1] + 0.12 + yOff, lp[2] + Math.sin(ang) * r];
            const twink = 0.42 + 0.58 * Math.pow(0.5 + 0.5 * Math.sin(nowSec * 14.0 + sd * 19.0), 2.0);
            const sz = 0.048 + (d % 4) * 0.016;
            const col = (d % 4 === 0) ? [0.76, 1.0, 0.72] : ((d % 3 === 0) ? [0.22, 0.96, 0.56] : [0.38, 1.0, 0.68]);
            leoVfxDiamond(mp, [Math.cos(ang + nowSec * 5.0), 0.35, Math.sin(ang + nowSec * 5.0)], sz, col, 0.85 * twink * fade);
          }
        }
        // 3) Reflected Solar Counter-Beams (from E Mirror Barrier!)
        for (let i = 0; i < activeLeoCounters.length; i++) {
          const cb = activeLeoCounters[i];
          const fade = Math.max(0, 1.0 - cb.age / cb.life);
          leoVfxBeam(cb.p0, cb.p1, 0.14 * fade, 0.26 * fade, 12, [1.0, 0.99, 0.82], 0.95 * fade);
          leoVfxBeam(cb.p0, cb.p1, 0.34 * fade, 0.58 * fade, 12, [0.42, 1.0, 0.78], 0.48 * fade);
        }
        // 4) F ★ 閃耀強襲爆裂 (1.25s Telegraph Cross Warning -> Heaven-Splitting Solar Cross + Ground Explosion!)
        if (showLeo && leoAnim.shineStrike.active) {
          const ss = leoAnim.shineStrike;
          const tp = ss.targetPos;
          const gy = tp[1];
          if (ss.timer < ss.telegraphDur) {
            // Clear Telegraph Warning on Ground (Core 3.8m red-gold ring + Outer 8.8m splash ring + descending sky guide shafts!)
            const u = ss.timer / ss.telegraphDur;
            const pulse = 0.75 + 0.25 * Math.sin(nowSec * 22.0);
            leoVfxRing([tp[0], gy + 0.14, tp[2]], [0, 1, 0], 3.55, 3.90, 28, [1.0, 0.32, 0.12], (0.55 + 0.40 * u) * pulse);
            leoVfxRing([tp[0], gy + 0.12, tp[2]], [0, 1, 0], 8.55, 8.85, 32, [1.0, 0.84, 0.28], 0.48 * pulse);
            leoVfxRing([tp[0], gy + 0.16, tp[2]], [0, 1, 0], Math.max(0.2, (1.0 - u) * 8.6), Math.max(0.4, (1.0 - u) * 8.8), 28, [1.0, 0.95, 0.65], 0.75);
            leoVfxBeam([tp[0], gy + 22.0, tp[2]], [tp[0], gy, tp[2]], 0.35 + u * 0.8, 0.25 + u * 0.5, 14, [1.0, 0.92, 0.52], 0.22 + 0.35 * u);
          } else {
            // FULL HEAVEN-SPLITTING GOLDEN SOLAR CROSS + CATASTROPHIC GROUND DETONATION!
            const bu = clamp((ss.timer - ss.telegraphDur) / ss.beamDur, 0, 1);
            const fade = bu > 0.72 ? Math.max(0, (1.0 - bu) / 0.28) : 1.0;
            const pulse = (0.90 + 0.14 * Math.sin(nowSec * 26.0)) * fade;
            const crossY = gy + 7.2;
            const skyY = gy + 26.0;
            const focus = [tp[0], gy + 0.2, tp[2]];
            // Descending vertical sky pillar + 12 sharp heaven shafts
            leoVfxBeam([tp[0], skyY, tp[2]], [tp[0], crossY, tp[2]], 1.8 * pulse, 2.2 * pulse, 18, [1.0, 0.96, 0.78], 0.32 * fade);
            leoVfxBeam([tp[0], crossY, tp[2]], focus, 2.1 * pulse, 1.35 * pulse, 18, [1.0, 0.98, 0.86], 0.58 * fade);
            leoVfxBeam([tp[0], crossY, tp[2]], focus, 3.8 * pulse, 2.6 * pulse, 18, [1.0, 0.82, 0.38], 0.26 * fade);
            for (let r = 0; r < 10; r++) {
              const frac = (r / 9) * 2.0 - 1.0;
              const ang = r * 1.2 + nowSec * 0.5;
              const ox = frac * 3.1 + Math.cos(ang) * 0.25, oz = Math.sin(ang) * 1.1;
              leoVfxBeam([tp[0] + ox, skyY, tp[2] + oz], [tp[0] + ox * 0.45, gy, tp[2] + oz * 0.45], 0.14 * pulse, 0.12 * pulse, 6, [1.0, 0.98, 0.84], 0.42 * fade);
            }
            // Colossal Horizon-Wide Horizontal Cross Wing!
            const hLen = 19.0;
            leoVfxBeam([tp[0] - hLen, crossY, tp[2]], [tp[0], crossY, tp[2]], 0.08, 1.35 * pulse, 14, [1.0, 0.99, 0.88], 0.55 * fade);
            leoVfxBeam([tp[0] + hLen, crossY, tp[2]], [tp[0], crossY, tp[2]], 0.08, 1.35 * pulse, 14, [1.0, 0.99, 0.88], 0.55 * fade);
            leoVfxBeam([tp[0], crossY, tp[2] - hLen], [tp[0], crossY, tp[2]], 0.08, 1.35 * pulse, 14, [1.0, 0.96, 0.72], 0.45 * fade);
            leoVfxBeam([tp[0], crossY, tp[2] + hLen], [tp[0], crossY, tp[2]], 0.08, 1.35 * pulse, 14, [1.0, 0.96, 0.72], 0.45 * fade);
            leoVfxSphere([tp[0], crossY, tp[2]], 2.8 * pulse, [1.0, 0.98, 0.86], 0.45 * fade);
            // Blazing Ground Solar Detonation Fireball + Shockwave Rings!
            leoVfxSphere([tp[0], gy + 1.0, tp[2]], 3.2 * pulse, [1.0, 1.0, 0.95], 0.88 * fade);
            leoVfxSphere([tp[0], gy + 1.4, tp[2]], 5.4 * pulse, [1.0, 0.78, 0.24], 0.42 * fade);
            leoVfxSphere([tp[0], gy + 1.8, tp[2]], 7.8 * pulse, [1.0, 0.40, 0.08], 0.20 * fade);
            const su = (nowSec * 2.0) % 1.0;
            leoVfxRing([tp[0], gy + 0.2, tp[2]], [0, 1, 0], 1.5 + su * 8.0, 2.3 + su * 8.6, 28, [1.0, 0.90, 0.44], (1.0 - su) * 0.85 * fade);
          }
        }
        // 5) Q Illusion Mirage: 56 Tiny Swarming Glowing Mini-Moths (1 GPU-Instanced Draw Call!) + Continuous Explosions!
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        if (activeLeoMirages.length > 0 && progLeoMirage && leoMirageGL) {
          let mInstCount = 0;
          for (let mi = 0; mi < activeLeoMirages.length; mi++) {
            const ms = activeLeoMirages[mi];
            const tc = ms.pos;
            const cCount = isTouchDevice ? 32 : 56;
            for (let i = 0; i < cCount; i++) {
              const seed = i * 1.6180339;
              const cyc = (nowSec * (0.72 + (i % 5) * 0.11) + i / cCount) % 1.0;
              const ang = seed * 13.7 + nowSec * (3.6 + (i % 5) * 0.65) * (i % 2 === 0 ? 1 : -1);
              const elev = Math.sin(seed * 7.1 + nowSec * 4.2) * 1.95;
              if (cyc < 0.86) {
                if (mInstCount >= MAX_LEO_MIRAGE_INST) continue;
                const rad = 3.6 - (cyc / 0.86) * 2.9 + Math.sin(seed * 5.3 + nowSec * 6.0) * 0.35;
                const cx = tc[0] + Math.cos(ang) * rad;
                const cy = Math.max(0.45, tc[1] + elev);
                const cz = tc[2] + Math.sin(ang) * rad;
                const yaw = Math.atan2(tc[0] - cx, tc[2] - cz);
                const sc = 0.10 + (i % 4) * 0.02;
                const flap = 0.20 + Math.sin(nowSec * 22.0 + seed * 7.5) * 0.52;
                const o = mInstCount * 12;
                leoMirageInstData[o]     = cx;
                leoMirageInstData[o + 1] = cy;
                leoMirageInstData[o + 2] = cz;
                leoMirageInstData[o + 3] = sc;
                leoMirageInstData[o + 4] = Math.cos(yaw);
                leoMirageInstData[o + 5] = Math.sin(yaw);
                leoMirageInstData[o + 6] = flap;
                leoMirageInstData[o + 7] = 0.86;
                if (i % 2 === 0) {
                  leoMirageInstData[o + 8] = 0.28; leoMirageInstData[o + 9] = 1.0; leoMirageInstData[o + 10] = 0.60;
                } else {
                  leoMirageInstData[o + 8] = 0.42; leoMirageInstData[o + 9] = 0.98; leoMirageInstData[o + 10] = 0.96;
                }
                leoMirageInstData[o + 11] = 1.0;
                mInstCount++;
              } else if (i % 2 === 0) {
                const bu = (cyc - 0.86) / 0.14;
                const ex = tc[0] + Math.cos(seed * 9.0) * 1.45;
                const ey = Math.max(0.35, tc[1] + Math.sin(seed * 5.0) * 1.25);
                const ez = tc[2] + Math.sin(seed * 7.0) * 1.45;
                const er = 0.18 + bu * 0.72;
                const ea = (1.0 - bu) * 0.88;
                leoVfxSphere([ex, ey, ez], er * 0.55, [1.0, 0.99, 0.82], ea);
                leoVfxSphere([ex, ey, ez], er * 1.12, [1.0, 0.66, 0.18], ea * 0.55);
              }
            }
          }
          if (mInstCount > 0) {
            gl.useProgram(progLeoMirage);
            gl.uniformMatrix4fv(uLeoMirage.uViewProj, false, vp);
            gl.uniform3fv(uLeoMirage.uCamPos, eye);
            gl.bindVertexArray(leoMirageGL.vao);
            gl.bindBuffer(gl.ARRAY_BUFFER, leoMirageGL.instBuf);
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, leoMirageInstData, 0, mInstCount * 12);
            gl.drawArraysInstanced(gl.TRIANGLES, 0, leoMirageGL.count, mInstCount);
          }
        }
        // 6) MFS-3 Kiryu Razor-Sharp Tokusatsu VFX: Oral Lightning Maser, Slightly Thicker Wrist Railguns, 3D Homing Rockets, Crisp Flat Crescent Slashes & Cinema Absolute Zero!
        const renderKiryuBeams = (kAnim, oralEnd, azEnd) => {
          if (!kAnim) return;
          // 6a) 99-Type Oral Jagged Double-Helix Lightning Maser (24-Seg Razor-Sharp White-Hot Core + Rose-Pink Glow + Dual Jagged Electric Filaments!)
          if (kAnim.oralMaser && kAnim.oralMaser.beamPower > 0.05) {
            const p0 = kAnim.oralMaser.muzzleWorldPos;
            const p1 = oralEnd;
            const dir = v3.norm(v3.sub(p1, p0));
            const { r: br, u: bu } = leoBasis(dir);
            const pwr = kAnim.oralMaser.beamPower;
            kiryuSharpSphere(p0, 0.095 * pwr, [1.0, 0.98, 1.0], 0.95 * pwr);
            leoVfxSphere(p0, 0.21 * pwr, [1.0, 0.44, 0.76], 0.46 * pwr);
            const segs = 24;
            let prevC = p0, prevH1 = p0, prevH2 = p0;
            for (let s = 1; s <= segs; s++) {
              const u = s / segs;
              const env = Math.sin(u * Math.PI);
              const base = v3.lerp(p0, p1, u);
              const ampC = 0.15 * (0.40 + 0.60 * env);
              const jx = Math.sin(nowSec * 52 + s * 19.3) * ampC;
              const jy = Math.cos(nowSec * 57 + s * 23.7) * ampC;
              const curC = (s === segs) ? p1 : [base[0] + br[0]*jx + bu[0]*jy, base[1] + br[1]*jx + bu[1]*jy, base[2] + br[2]*jx + bu[2]*jy];
              // Crisp unblurred white-hot inner lightning + soft magenta plasma jacket
              kiryuSharpBeam(prevC, curC, 0.088 * pwr, 0.088 * pwr, 6, [1.0, 0.99, 1.0], 0.98 * pwr);
              leoVfxBeam(prevC, curC, 0.245 * pwr, 0.245 * pwr, 7, [1.0, 0.42, 0.72], 0.52 * pwr);
              // Twin crisp jagged helical electric plasma strands (exact preview-kiryu.html look!)
              const a1 = u * 18.0 - nowSec * 24.0;
              const a2 = a1 + Math.PI;
              const j1x = Math.sin(nowSec * 46 + s * 13.1) * 0.14 * env;
              const j1y = Math.cos(nowSec * 49 + s * 17.9) * 0.14 * env;
              const curH1 = (s === segs) ? p1 : [base[0] + (br[0]*Math.cos(a1) + bu[0]*Math.sin(a1)) * 0.28 * env + br[0]*j1x + bu[0]*j1y, base[1] + (br[1]*Math.cos(a1) + bu[1]*Math.sin(a1)) * 0.28 * env + br[1]*j1x + bu[1]*j1y, base[2] + (br[2]*Math.cos(a1) + bu[2]*Math.sin(a1)) * 0.28 * env + br[2]*j1x + bu[2]*j1y];
              const curH2 = (s === segs) ? p1 : [base[0] + (br[0]*Math.cos(a2) + bu[0]*Math.sin(a2)) * 0.28 * env - br[0]*j1x - bu[0]*j1y, base[1] + (br[1]*Math.cos(a2) + bu[1]*Math.sin(a2)) * 0.28 * env - br[1]*j1x - bu[1]*j1y, base[2] + (br[2]*Math.cos(a2) + bu[2]*Math.sin(a2)) * 0.28 * env - br[2]*j1x - bu[2]*j1y];
              kiryuSharpBeam(prevH1, curH1, 0.044 * pwr, 0.044 * pwr, 5, [1.0, 0.92, 0.98], 0.96 * pwr);
              kiryuSharpBeam(prevH2, curH2, 0.042 * pwr, 0.042 * pwr, 5, [1.0, 0.56, 0.86], 0.92 * pwr);
              prevC = curC; prevH1 = curH1; prevH2 = curH2;
            }
            kiryuSharpSphere(p1, 0.32 * pwr, [1.0, 0.94, 0.98], 0.92 * pwr);
            leoVfxSphere(p1, 0.72 * pwr, [1.0, 0.46, 0.78], 0.45 * pwr);
          }
          // 6b) F Type-3 Absolute Zero Cannon (Cinema Cryo Intake Vortex + Blinding Razor-Sharp Glacial Beam + Helical Frost Ribbons + Traveling Shock Rings!)
          if (kAnim.absZero && kAnim.absZero.chargePower > 0.05) {
            const cp = kAnim.absZero.muzzleWorldPos;
            const ch = kAnim.absZero.chargePower;
            const fwd = kAnim.absZero.beamDirWorld;
            // Blazing internal cryo prism core + expanding lens rings
            kiryuSharpSphere(cp, (0.24 + 0.36 * ch), [0.95, 1.0, 1.0], 0.98 * ch);
            leoVfxSphere(cp, (0.55 + 0.75 * ch), [0.35, 0.92, 1.0], 0.52 * ch);
            leoVfxRing(cp, fwd, (0.35 + 0.55 * (1.0 - ch)), (0.45 + 0.65 * (1.0 - ch)), 22, [0.75, 0.98, 1.0], 0.85 * ch);
            leoVfxRing([kAnim.pos[0], kAnim.groundY + 0.14, kAnim.pos[2]], [0, 1, 0], 1.2 + (1.0 - ch) * 3.0, 1.55 + (1.0 - ch) * 3.2, 26, [0.48, 0.94, 1.0], 0.65 * ch);
            // 30 Sharp Crystalline Ice Shards + Radial Cryo Intake Streaks rushing into chest core!
            for (let k = 0; k < 30; k++) {
              const cyc = (nowSec * 3.1 + k * 0.0333) % 1.0;
              const rad = (1.0 - cyc) * 3.4 + 0.15;
              const ang = k * 2.39996 + nowSec * 5.8;
              const elev = Math.sin(k * 1.91 + nowSec * 3.6) * 0.72;
              const dx = Math.cos(ang) * Math.cos(elev), dy = Math.sin(elev), dz = Math.sin(ang) * Math.cos(elev);
              const pt = [cp[0] + dx * rad, cp[1] + dy * rad, cp[2] + dz * rad];
              const ptIn = [cp[0] + dx * Math.max(0.05, rad - 0.55), cp[1] + dy * Math.max(0.05, rad - 0.55), cp[2] + dz * Math.max(0.05, rad - 0.55)];
              leoVfxDiamond(pt, [dx, dy, dz], 0.12 * (0.4 + 0.6 * cyc), [0.82, 0.99, 1.0], 0.96 * cyc * ch);
              if (k % 2 === 0) {
                kiryuSharpBeam(pt, ptIn, 0.018, 0.004, 4, [0.65, 0.96, 1.0], 0.78 * cyc * ch);
              }
            }
          }
          if (kAnim.absZero && kAnim.absZero.firingPower > 0.05) {
            const p0 = kAnim.absZero.muzzleWorldPos;
            const p1 = azEnd;
            const dir = v3.norm(v3.sub(p1, p0));
            const { r: br, u: bu } = leoBasis(dir);
            const fp = kAnim.absZero.firingPower;
            const pulse = 0.92 + 0.12 * Math.sin(nowSec * 38.0);
            // 1) Blinding Chest Muzzle Core + Muzzle Starburst Shock Ring
            kiryuSharpSphere(p0, 0.68 * fp * pulse, [0.98, 1.0, 1.0], 1.0 * fp);
            leoVfxSphere(p0, 1.45 * fp * pulse, [0.36, 0.92, 1.0], 0.58 * fp);
            leoVfxRing(p0, dir, 0.65 * fp, 1.15 * fp, 24, [0.85, 0.99, 1.0], 0.88 * fp);
            // 2) Triple-Layered Cinema Cryo Beam (Razor-Sharp White Core + Crisp Ice-Cyan Conduit + Volumetric Glacial Aura!)
            kiryuSharpBeam(p0, p1, 0.30 * fp * pulse, 0.42 * fp * pulse, 12, [0.98, 1.0, 1.0], 1.0 * fp);
            kiryuSharpBeam(p0, p1, 0.54 * fp * pulse, 0.72 * fp * pulse, 12, [0.46, 0.96, 1.0], 0.64 * fp);
            leoVfxBeam(p0, p1, 1.02 * fp * pulse, 1.38 * fp * pulse, 14, [0.22, 0.86, 1.0], 0.38 * fp);
            // 3) Dual Counter-Rotating Helical Cryo Energy Ribbons spiraling down the beam!
            const hSegs = 20;
            let pH1 = p0, pH2 = p0;
            for (let s = 1; s <= hSegs; s++) {
              const u = s / hSegs;
              const base = v3.lerp(p0, p1, u);
              const env = Math.sin(Math.min(1, u * 4.0) * Math.PI * 0.5);
              const rH = (0.62 + 0.28 * u) * fp * env;
              const a1 = u * 16.0 - nowSec * 22.0;
              const a2 = -u * 14.0 + nowSec * 19.0 + Math.PI;
              const c1 = [base[0] + (br[0]*Math.cos(a1) + bu[0]*Math.sin(a1)) * rH, base[1] + (br[1]*Math.cos(a1) + bu[1]*Math.sin(a1)) * rH, base[2] + (br[2]*Math.cos(a1) + bu[2]*Math.sin(a1)) * rH];
              const c2 = [base[0] + (br[0]*Math.cos(a2) + bu[0]*Math.sin(a2)) * rH, base[1] + (br[1]*Math.cos(a2) + bu[1]*Math.sin(a2)) * rH, base[2] + (br[2]*Math.cos(a2) + bu[2]*Math.sin(a2)) * rH];
              kiryuSharpBeam(pH1, c1, 0.068 * fp, 0.068 * fp, 5, [0.92, 1.0, 1.0], 0.92 * fp);
              kiryuSharpBeam(pH2, c2, 0.058 * fp, 0.058 * fp, 5, [0.48, 0.94, 1.0], 0.86 * fp);
              pH1 = c1; pH2 = c2;
            }
            // 4) 6 Rapidly Traveling Cryo Compression Shockwave Rings rushing from chest -> target!
            for (let ri = 0; ri < 6; ri++) {
              const ru = (nowSec * 3.8 + ri / 6.0) % 1.0;
              const rp = v3.lerp(p0, p1, ru);
              const rRad = (0.58 + ru * 0.72) * fp;
              leoVfxRing(rp, dir, rRad * 0.82, rRad * 1.08, 18, [0.82, 0.99, 1.0], (1.0 - ru * 0.45) * 0.85 * fp);
            }
            // 5) Catastrophic Sub-Zero Impact Detonation (Blinding Ice Core + Expanding Crystalline Rings + Flying Frost Shards!)
            kiryuSharpSphere(p1, 1.05 * fp * pulse, [0.96, 1.0, 1.0], 0.96 * fp);
            leoVfxSphere(p1, 2.35 * fp * pulse, [0.42, 0.94, 1.0], 0.54 * fp);
            for (let ei = 0; ei < 3; ei++) {
              const eu = (nowSec * 2.8 + ei * 0.333) % 1.0;
              const er = (0.8 + eu * 3.1) * fp;
              const eAxis = ei === 0 ? dir : (ei === 1 ? [0, 1, 0] : br);
              leoVfxRing(p1, eAxis, er * 0.86, er, 22, [0.76, 0.98, 1.0], (1.0 - eu) * 0.92 * fp);
            }
            for (let si = 0; si < 14; si++) {
              const su = (nowSec * 3.5 + si * 0.071) % 1.0;
              const sang = si * 2.39996 + nowSec * 2.2;
              const selev = Math.sin(si * 1.7) * 0.85;
              const srad = (0.6 + su * 2.8) * fp;
              const sp = [p1[0] + Math.cos(sang)*Math.cos(selev)*srad, p1[1] + Math.sin(selev)*srad, p1[2] + Math.sin(sang)*Math.cos(selev)*srad];
              leoVfxDiamond(sp, [Math.cos(sang), 0.4, Math.sin(sang)], 0.16 * (1.0 - su * 0.4), [0.85, 0.99, 1.0], (1.0 - su) * 0.95 * fp);
            }
          }
        };
        if (showKiryu) renderKiryuBeams(kiryuAnim, kiryuOralHit, kiryuAbsZeroHit);
        if (showMirror && mirrorSp === 'kiryu') renderKiryuBeams(mirrorA, mirrorKiryuOralHit, mirrorKiryuAbsZeroHit);

        // Twin Backpack Thruster Cyan-White Jet Cones (Every jump takeoff & mid-air hover!)
        const renderKiryuThrusters = (kAnim) => {
          if (!kAnim || !kAnim.thruster || !kAnim.thruster.active) return;
          const d = kAnim.thruster.nozzleDir || [0, -0.7, -0.7];
          const fl = 1.05 + Math.sin(nowSec * 46.0) * 0.20;
          for (const np of [kAnim.thruster.nozzleL, kAnim.thruster.nozzleR]) {
            const pIn  = [np[0] + d[0] * (fl * 0.65), np[1] + d[1] * (fl * 0.65), np[2] + d[2] * (fl * 0.65)];
            const pOut = [np[0] + d[0] * fl,          np[1] + d[1] * fl,          np[2] + d[2] * fl];
            kiryuSharpSphere(np, 0.14, [0.95, 1.0, 1.0], 0.98);
            kiryuSharpBeam(np, pIn,  0.11, 0.008, 7, [0.96, 1.0, 1.0], 0.98);
            leoVfxBeam(np, pOut, 0.22, 0.02, 8, [0.35, 0.90, 1.0], 0.62);
          }
        };
        if (showKiryu) renderKiryuThrusters(kiryuAnim);
        if (showMirror && mirrorSp === 'kiryu') renderKiryuThrusters(mirrorA);

        // 6c) E Type-0 Wrist Collinear Focused Railgun Bolts (Razor-Sharp + Slightly Thicker per user feedback!)
        for (let i = 0; i < activeKiryuRails.length; i++) {
          const rb = activeKiryuRails[i];
          const fade = Math.max(0, 1.0 - rb.age / rb.life);
          const wScale = 0.55 + 0.45 * fade;
          kiryuSharpSphere(rb.p0, 0.18 * wScale, [1.0, 0.98, 1.0], 0.98 * fade);
          leoVfxSphere(rb.p0, 0.36 * wScale, [1.0, 0.46, 0.68], 0.55 * fade);
          kiryuSharpBeam(rb.p0, rb.p1, 0.048 * wScale, 0.052 * wScale, 7, [1.0, 0.99, 1.0], 1.0 * fade);
          kiryuSharpBeam(rb.p0, rb.p1, 0.092 * wScale, 0.102 * wScale, 7, [1.0, 0.52, 0.74], 0.64 * fade);
          leoVfxBeam(rb.p0, rb.p1, 0.168 * wScale, 0.185 * wScale, 8, [1.0, 0.36, 0.64], 0.36 * fade);
          kiryuSharpSphere(rb.p1, 0.22 * wScale, [1.0, 0.90, 0.96], 0.88 * fade);
        }

        // 6d) Q Sleek 3D Gunmetal Homing Shoulder Rockets (Crisp Unblurred 3D Metallic Nose + Shaft + Blazing Plume!)
        for (let i = 0; i < activeKiryuRockets.length; i++) {
          const rk = activeKiryuRockets[i];
          const nose = [rk.pos[0] + rk.dir[0] * 0.25, rk.pos[1] + rk.dir[1] * 0.25, rk.pos[2] + rk.dir[2] * 0.25];
          const tail = [rk.pos[0] - rk.dir[0] * 0.26, rk.pos[1] - rk.dir[1] * 0.26, rk.pos[2] - rk.dir[2] * 0.26];
          const flm  = [rk.pos[0] - rk.dir[0] * 0.85, rk.pos[1] - rk.dir[1] * 0.85, rk.pos[2] - rk.dir[2] * 0.85];
          const flmIn = [rk.pos[0] - rk.dir[0] * 0.56, rk.pos[1] - rk.dir[1] * 0.56, rk.pos[2] - rk.dir[2] * 0.56];
          kiryuSharpBeam(nose, rk.pos, 0.004, 0.028, 7, [0.80, 0.84, 0.90], 1.0);
          kiryuSharpBeam(rk.pos, tail, 0.028, 0.030, 7, [0.58, 0.64, 0.72], 1.0);
          kiryuSharpBeam(tail, flm, 0.036, 0.004, 6, [1.0, 0.68, 0.22], 0.96);
          kiryuSharpBeam(tail, flmIn, 0.022, 0.002, 5, [1.0, 0.99, 0.90], 1.0);
          leoVfxSphere(tail, 0.11, [1.0, 0.72, 0.26], 0.55);
        }

        // 6e) LMB Razor-Sharp Tapered Horizontal Crescent Laser Blade Slash Ribbons (Exact preview-kiryu.html Flat Blade Ribbon!)
        for (let i = 0; i < activeKiryuRibbons.length; i++) {
          const sr = activeKiryuRibbons[i];
          const p = Math.min(1, sr.age / sr.life);
          const fade = Math.max(0, 1.0 - p * p);
          const segs = 28;
          const sweep = Math.PI * 0.94;
          const headS = Math.min(segs, Math.ceil(Math.min(1, p / 0.42) * segs));
          const tailS = Math.min(headS, Math.floor(Math.max(0, (p - 0.28) / 0.72) * segs));
          const rotY = sr.yaw + sr.dirSign * p * 0.46;
          const maxW = sr.isFinisher ? 0.72 : 0.60;
          let prevOut = null, prevIn = null, prevCOut = null, prevCIn = null;
          for (let s = tailS; s <= headS; s++) {
            const u = s / segs;
            const ang = (-sweep * 0.5 + u * sweep) * sr.dirSign + rotY;
            const headTailTaper = Math.pow(Math.sin(u * Math.PI), 0.76);
            const w = maxW * headTailTaper * (0.28 + 0.72 * u);
            const rOut = sr.radius;
            const rIn  = Math.max(0.25, sr.radius - w);
            const sx = Math.sin(ang), cz = Math.cos(ang);
            const tiltY = Math.sin(ang - rotY) * Math.sin(sr.tilt);
            const pOut = [sr.pos[0] + sx * rOut, sr.pos[1] + tiltY * rOut, sr.pos[2] + cz * rOut];
            const pIn  = [sr.pos[0] + sx * rIn,  sr.pos[1] + tiltY * rIn,  sr.pos[2] + cz * rIn];
            const tailFade = Math.pow(u, 1.25) * Math.sin(Math.min(1, u * 6.0) * Math.PI * 0.5) * fade;
            const tipHot = Math.pow(u, 2.0);
            const cOut = [
              (0.32 + 0.68 * tipHot) * 1.15,
              (0.92 + 0.08 * tipHot) * 1.12,
              1.18,
              Math.min(1.0, tailFade * 1.05)
            ];
            const cIn = [0.22, 0.84, 1.0, tailFade * 0.06];
            if (prevOut) {
              leoPushTriVertCol(prevOut, prevCOut, prevIn, prevCIn, pOut, cOut);
              leoPushTriVertCol(prevIn, prevCIn, pIn, cIn, pOut, cOut);
              // Razor-hot white leading spine along outer blade edge
              if (u > 0.35 && fade > 0.1) {
                kiryuSharpBeam(prevOut, pOut, 0.036 * headTailTaper, 0.036 * headTailTaper, 4, [0.96, 1.0, 1.0], Math.min(1.0, tailFade * 1.1));
              }
            }
            prevOut = pOut; prevIn = pIn; prevCOut = cOut; prevCIn = cIn;
          }
        }

        // Flush all soft volumetric Leo VFX triangles in 1 draw call!
        if (leoVfxVertCount > 0) {
          gl.useProgram(progLeoVfx);
          gl.uniformMatrix4fv(uLeoVfx.uViewProj, false, vp);
          gl.uniform3fv(uLeoVfx.uCamPos, eye);
          gl.bindVertexArray(leoVfxVAO);
          gl.bindBuffer(gl.ARRAY_BUFFER, leoVfxBuf);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, leoVfxData.subarray(0, leoVfxVertCount * 10));
          gl.drawArrays(gl.TRIANGLES, 0, leoVfxVertCount);
        }
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.useProgram(progVfx);
        gl.uniformMatrix4fv(uVfx.uViewProj, false, vp);
        gl.uniform1f(uVfx.uTime, nowSec);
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
        if (ft.shock && ft.shock.active) {
          // Razor-Fine High-Voltage Branching Lightning Bolts (28 Hz crisp film flicker, tight body crawl + grounding arcs!)
          gl.blendFunc(gl.ONE, gl.ONE);
          const ctr = getTargetCenter(rk);
          const rad = getTargetRadius(rk) * 0.78;
          const gY = env.getGroundHeight ? env.getGroundHeight(ctr[0], ctr[2]) : 0.0;
          const stepTick = Math.floor(nowSec * 28.0);
          const hashE = (v) => {
            const s = Math.sin(v * 127.1 + stepTick * 31.7) * 43758.5453;
            return s - Math.floor(s);
          };
          const drawJaggedBolt = (pStart, pEnd, segs, jitter, seedBase, pwr, withFork) => {
            let prev = pStart;
            for (let k = 1; k <= segs; k++) {
              const u = k / segs;
              const envJ = Math.sin(u * Math.PI) * jitter;
              const jx = (hashE(seedBase + k * 3.1) - 0.5) * 2.0 * envJ;
              const jy = (hashE(seedBase + k * 7.3) - 0.5) * 2.0 * envJ;
              const jz = (hashE(seedBase + k * 11.9) - 0.5) * 2.0 * envJ;
              const nxt = (k === segs)
                ? pEnd
                : [lerp(pStart[0], pEnd[0], u) + jx, lerp(pStart[1], pEnd[1], u) + jy, lerp(pStart[2], pEnd[2], u) + jz];
              drawBeamSeg(prev, nxt, elecFineCore, elecFineHalo, pwr, seedBase + k * 1.7);
              // Crisp secondary fork branch mid-bolt!
              if (withFork && k === 2) {
                const forkEnd = [
                  nxt[0] + (hashE(seedBase + 41.3) - 0.5) * 1.25,
                  nxt[1] + (hashE(seedBase + 53.7) - 0.5) * 0.95,
                  nxt[2] + (hashE(seedBase + 67.1) - 0.5) * 1.25
                ];
                const forkMid = [
                  (nxt[0] + forkEnd[0]) * 0.5 + (hashE(seedBase + 71.9) - 0.5) * 0.35,
                  (nxt[1] + forkEnd[1]) * 0.5 + (hashE(seedBase + 79.3) - 0.5) * 0.35,
                  (nxt[2] + forkEnd[2]) * 0.5 + (hashE(seedBase + 83.1) - 0.5) * 0.35
                ];
                drawBeamSeg(nxt, forkMid, elecFineCore, elecFineHalo, pwr * 0.72, seedBase + 19.3);
                drawBeamSeg(forkMid, forkEnd, elecFineCore, elecFineHalo, pwr * 0.55, seedBase + 23.7);
              }
              prev = nxt;
            }
          };
          const boltCount = isTouchDevice ? 4 : 7;
          for (let s = 0; s < boltCount; s++) {
            const a0 = hashE(s * 17.3 + 1.1) * 6.283;
            const a1 = a0 + (hashE(s * 23.9 + 2.7) - 0.5) * 2.6 + 0.9;
            const r0 = rad * (0.45 + hashE(s * 13.7 + 5.1) * 0.65);
            const r1 = rad * (0.45 + hashE(s * 29.1 + 8.3) * 0.65);
            const y0 = ctr[1] + (hashE(s * 19.3 + 3.3) - 0.5) * 2.1;
            const y1 = ctr[1] + (hashE(s * 31.1 + 6.9) - 0.5) * 2.1;
            const p0 = [ctr[0] + Math.cos(a0) * r0, Math.max(gY + 0.15, y0), ctr[2] + Math.sin(a0) * r0];
            const p1 = [ctr[0] + Math.cos(a1) * r1, Math.max(gY + 0.15, y1), ctr[2] + Math.sin(a1) * r1];
            drawJaggedBolt(p0, p1, isTouchDevice ? 3 : 4, 0.34, s * 11.3, 1.35, !isTouchDevice && (s % 2 === 0));
          }
          // 2 sharp grounding lightning arcs discharging from torso straight into the earth!
          for (let g = 0; g < (isTouchDevice ? 1 : 2); g++) {
            const ga = hashE(g * 43.1 + 91.7) * 6.283;
            const pTop = [ctr[0] + Math.cos(ga) * rad * 0.55, ctr[1] + 0.35, ctr[2] + Math.sin(ga) * rad * 0.55];
            const pBot = [ctr[0] + Math.cos(ga + 0.25) * (rad + 0.75), gY + 0.04, ctr[2] + Math.sin(ga + 0.25) * (rad + 0.75)];
            drawJaggedBolt(pTop, pBot, 4, 0.28, 120.0 + g * 17.1, 1.25, !isTouchDevice);
          }
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        }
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
      exitArcade();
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
      syncMapLoadingGate(true);
      audio.setBgmMode('battle');
      canvas.focus();
    }

    function returnToTitle() {
      exitArcade();
      state.gameMode = 'title';
      state.paused = false;
      if (state.mapLoading) state.mapLoading.active = false;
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
      const urlMap = qs.get('map');
      if (urlMap) loadMap(urlMap);
      const urlRole = isValidRole(qs.get('role')) ? qs.get('role') : 'godzilla';
      const rawOpp = qs.get('opp');
      const urlOpp = rawOpp === 'mirror' ? 'mirror' : (isValidRole(rawOpp) ? rawOpp : undefined);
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
        const gy = env.getGroundHeight(wx, wz);
        gzAnim.pos = [wx, gy, wz]; gzAnim.yaw = gzAnim.targetYaw = -0.35;
        gzAnim.groundY = gy; gzAnim.waterDepth = env.getWaterDepth(wx, wz);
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
      requestAnimationFrame(tick);
      try {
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
            let simDt = dt;
            if (state.winner && state.koSlowMoTimer > 0) {
              state.koSlowMoTimer = Math.max(0, state.koSlowMoTimer - dt);
              simDt = dt * 0.5;
            }
            simTime += simDt;
            stepSimulation(simDt);
          }
          renderFrame(simTime);
        }
        if (opts.onHUD) opts.onHUD(state, env);
      } catch (err) {
        console.error('[ArenaTick Error]', err);
      }
    }
    requestAnimationFrame(tick);

    function shuffleArr(arr) {
      const a = arr.slice();
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const t = a[i]; a[i] = a[j]; a[j] = t;
      }
      return a;
    }

    // 4-Stage Kaiju Championship Arcade Mode (random 4-stage ladder incl. alternate-color mirror match, 4 distinct maps, +50% HP recovery between stages!)
    function startArcade(playerRole) {
      state.playerAutoPilot = false;
      const pRole = isValidRole(playerRole) ? playerRole : 'godzilla';
      configureMirrorSpecies(pRole);
      const others = ALL_ROLES.filter((r) => r !== pRole && isValidRole(r));
      const oppOrder = shuffleArr([...others, 'mirror']);
      const mapOrder = shuffleArr(MapsEngine ? MapsEngine.MAP_LIST : ['ginza', 'ginza', 'ginza', 'ginza']);
      const stages = oppOrder.map((oppRole, idx) => {
        const isMirror = (oppRole === 'mirror');
        const oppSpecies = isMirror ? pRole : oppRole;
        const mapId = mapOrder[idx % mapOrder.length];
        const mMeta = (MapsEngine && MapsEngine.MAP_META && MapsEngine.MAP_META[mapId]) || { name: '1949 銀座＆東京灣', shortName: '1949 銀座' };
        return {
          stageNum: idx + 1,
          oppRole,
          oppSpecies,
          oppName: isMirror ? ALT_ROLE_NAME[pRole] : state.fighters[oppRole].name,
          isMirror,
          mapId,
          mapName: mMeta.name,
          mapShortName: mMeta.shortName
        };
      });
      state.arcade = {
        active: true,
        playerRole: pRole,
        stageIndex: 0,
        stages,
        startTimeMs: performance.now(),
        elapsedSec: 0,
        stageEntryHp: state.fighters[pRole].maxHp,
        cleared: false
      };
      return state.arcade;
    }

    function launchArcadeStage(idx, carryHp) {
      if (!state.arcade.active || idx < 0 || idx >= state.arcade.stages.length) return false;
      state.arcade.stageIndex = idx;
      const stg = state.arcade.stages[idx];
      const pRole = state.arcade.playerRole;
      loadMap(stg.mapId);
      state.gameMode = 'battle';
      state.aiEnabled = true;
      state.cameraMode = 'follow';
      state.paused = false;
      resetMatch(pRole, stg.oppRole);
      const pf = state.fighters[pRole];
      if (typeof carryHp === 'number') {
        pf.hp = clamp(Math.round(carryHp), 1, pf.maxHp);
      }
      state.arcade.stageEntryHp = pf.hp;
      syncMapLoadingGate(true);
      if (opts.onPauseChange) opts.onPauseChange(false);
      audio.setBgmMode('battle');
      canvas.focus();
      return true;
    }

    function advanceArcadeStage() {
      if (!state.arcade.active) return false;
      const nextIdx = state.arcade.stageIndex + 1;
      if (nextIdx >= state.arcade.stages.length) return false;
      const pf = state.fighters[state.arcade.playerRole];
      // Heal +50% of max HP upon winning a stage (capped at maxHp) for thrilling survival gauntlet tension!
      const nextHp = Math.min(pf.maxHp, Math.round(pf.hp + pf.maxHp * 0.50));
      return launchArcadeStage(nextIdx, nextHp);
    }

    function retryArcadeStage() {
      if (!state.arcade.active) return false;
      return launchArcadeStage(state.arcade.stageIndex, state.arcade.stageEntryHp);
    }

    function exitArcade() {
      state.arcade.active = false;
      state.arcade.cleared = false;
    }

    function setMap(mapId, resetNow = true) {
      loadMap(mapId);
      if (resetNow && state.gameMode !== 'title' && state.gameMode !== 'showcase') {
        resetMatch(state.playerRole, state.autoOpponent ? 'auto' : state.opponentRole);
      }
      return state.mapId;
    }

    return {
      state,
      cam,
      audio,
      gzAnim,
      kgAnim,
      mlAnim,
      leoAnim,
      kiryuAnim,
      env,
      getEnv: () => env,
      setMap,
      loadMap,
      startArcade,
      launchArcadeStage,
      advanceArcadeStage,
      retryArcadeStage,
      exitArcade,
      enterMode,
      returnToTitle,
      setPaused,
      setPlayerRole,
      setOpponentRole,
      setAIEnabled,
      setPlayerAutoPilot: (flag) => {
        const allowed = (state.gameMode === 'battle' || state.gameMode === 'training') && !(state.arcade && state.arcade.active);
        state.playerAutoPilot = allowed ? !!flag : false;
        return state.playerAutoPilot;
      },
      setShowCrosshair,
      setSoftLockOn,
      setTouchJumpHeld,
      setTouchRocketHeld,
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
      triggerPlayerSkillF,
      toggleWingsOrEmber: () => {
        if (state.playerRole === 'ghidorah') return kgAnim.toggleWingsSpread();
        if (state.playerRole === 'godzilla') return gzAnim.toggleEmberPreview();
        if (state.playerRole === 'leo' || state.playerRole === 'mothra' || state.playerRole === 'kiryu') return triggerPlayerSkillF();
        return false;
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
