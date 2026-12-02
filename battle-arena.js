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

  // ======================== Procedural Kaiju Battle Web Audio ========================
  class BattleAudio {
    constructor() {
      this.ctx = null;
      this.enabled = true;
      this.unlocked = false;
    }
    unlock() {
      this.unlocked = true;
      this.ensure();
    }
    ensure() {
      if (!this.enabled || !this.unlocked) return false;
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        this.ctx = new AC();
      }
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return this.ctx.state === 'running';
    }
    playStomp(intensity = 0.8, inWater = false) {
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(inWater ? 48 : 56, now);
      osc.frequency.exponentialRampToValueAtTime(19, now + 0.36);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.32 * intensity, now + 0.018);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      osc.connect(g); g.connect(ctx.destination);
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
        ns.connect(f); f.connect(ng); ng.connect(ctx.destination);
        ns.start(now);
      }
    }
    playWingFlap() {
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
      ns.connect(lp); lp.connect(g); g.connect(ctx.destination);
      ns.start(now);
    }
    playBiteSnap(heavy = false) {
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(heavy ? 220 : 290, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + (heavy ? 0.26 : 0.17));
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(heavy ? 0.32 : 0.22, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.28 : 0.19));
      osc.connect(g); g.connect(ctx.destination);
      osc.start(now); osc.stop(now + 0.30);
    }
    playAtomicBreath(chargeDur, fireDur) {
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
      o1.connect(lp); lp.connect(g); g.connect(ctx.destination);
      o1.start(now); o1.stop(now + chargeDur + fireDur + 0.35);
    }
    playGravityBeams(chargeDur, fireDur) {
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
      o1.connect(g); g.connect(ctx.destination);
      lfo.start(now); o1.start(now);
      lfo.stop(now + chargeDur + fireDur + 0.35);
      o1.stop(now + chargeDur + fireDur + 0.35);
    }
    playCrashCollapse() {
      if (!this.ensure()) return;
      const ctx = this.ctx, now = ctx.currentTime;
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(95, now);
      osc.frequency.exponentialRampToValueAtTime(18, now + 0.65);
      g.gain.setValueAtTime(0.45, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.70);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(now); osc.stop(now + 0.72);
    }
  }

  // ======================== GLSL ES 3.00 Shaders ========================

  // 1. 1949 Smoked Air-Raid Dusk Sky Dome Shader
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
  void main() {
    vec4 wp = uInvViewProj * vec4(vNDC, 1.0, 1.0);
    vec3 dir = normalize(wp.xyz / wp.w - uCamPos);
    float h = clamp(dir.y, -0.15, 1.0);
    // 1949 War-torn smoky Ginza twilight: bruised ash-slate zenith -> smoldering amber-crimson horizon!
    vec3 zenith = vec3(0.055, 0.070, 0.105);
    vec3 midSky = vec3(0.16, 0.13, 0.14);
    vec3 horizon = vec3(0.44, 0.22, 0.12);
    vec3 col = mix(horizon, midSky, smoothstep(0.0, 0.28, max(0.0, h)));
    col = mix(col, zenith, smoothstep(0.24, 0.85, max(0.0, h)));
    // Drifting 1949 black-smoke war clouds near horizon
    float smoke = sin(dir.x * 9.0 + uTime * 0.12) * cos(dir.z * 7.0 - uTime * 0.09);
    float smokeBand = exp(-pow((h - 0.10) * 6.5, 2.0)) * (0.5 + 0.5 * smoke);
    col = mix(col, vec3(0.06, 0.05, 0.055), smokeBand * 0.52);
    // Low smoky setting sun glow in the west
    vec3 sunDir = normalize(vec3(-0.52, 0.22, 0.82));
    float sd = max(dot(dir, sunDir), 0.0);
    col += vec3(0.85, 0.38, 0.14) * pow(sd, 18.0) * 0.55;
    outColor = vec4(col, 1.0);
  }`;

  // 2. Godzilla 28-Bone Skinned Shader (Exact Sculpt + Charcoal Red Chest Ember + Hit Flash)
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
  uniform vec3 uSunDir;
  out vec3 vWorldPos;
  out vec3 vWorldNormal;
  out vec3 vRestPos;
  out vec3 vMatData;
  void main() {
    int j0 = int(aJoints.x + 0.5), j1 = int(aJoints.y + 0.5), j2 = int(aJoints.z + 0.5), j3 = int(aJoints.w + 0.5);
    mat4 skinMat = uBones[j0]*aWeights.x + uBones[j1]*aWeights.y + uBones[j2]*aWeights.z + uBones[j3]*aWeights.w;
    vec4 wp = skinMat * vec4(aPosition, 1.0);
    if (uShadowPass == 1) {
      float groundY = 0.025;
      float t = (wp.y - groundY) / max(0.22, uSunDir.y);
      vec3 sp = wp.xyz - uSunDir * t;
      sp.y = groundY;
      gl_Position = uViewProj * vec4(sp, 1.0);
      vWorldPos = sp; vWorldNormal = vec3(0.0, 1.0, 0.0); vRestPos = aPosition; vMatData = aMatData;
      return;
    }
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(skinMat) * aNormal);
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
  uniform vec3 uMuzzlePos;
  uniform vec3 uChestPos;
  out vec4 outColor;

  float hash31(vec3 p) {
    p = fract(p * 0.3183099 + 0.1); p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float scaleField(vec3 p) {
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
    if (uShadowPass == 1) { outColor = vec4(0.02, 0.02, 0.03, 0.48); return; }
    float matId = vMatData.x, p1 = vMatData.y, p2 = vMatData.z;
    float bigScales = scaleField(vRestPos * 22.0);
    float fineScales = scaleField(vRestPos * 52.0);
    float h = bigScales * 0.70 + fineScales * 0.30;
    vec3 N = normalize(gl_FrontFacing ? vWorldNormal : -vWorldNormal);
    if (matId < 2.5) {
      vec3 dpdx = dFdx(vWorldPos), dpdy = dFdy(vWorldPos);
      float dhdx = dFdx(h), dhdy = dFdy(h);
      vec3 r1 = cross(dpdy, N), r2 = cross(N, dpdx);
      float det = dot(dpdx, r1);
      vec3 grad = clamp((sign(det) / max(abs(det), 1e-8)) * (dhdx * r1 + dhdy * r2), vec3(-34.0), vec3(34.0));
      N = normalize(N - ((matId > 1.5) ? 0.015 : 0.023) * grad);
    }
    vec3 albedo = vec3(0.10); float rough = 0.78; vec3 emissive = vec3(0.0);
    if (matId < 1.5) {
      if (matId < 0.5) {
        vec3 crevice = vec3(0.036, 0.036, 0.033), crown = vec3(0.155, 0.148, 0.126);
        if (p2 > 1.18) crown = mix(crown, vec3(0.25, 0.23, 0.17), clamp((p2 - 1.18) * 3.5, 0.0, 0.75));
        albedo = mix(crevice, crown, smoothstep(0.10, 0.84, h)) * clamp(p2, 0.26, 1.28);
        rough = mix(0.88, 0.54, h);
      } else {
        albedo = mix(vec3(0.052, 0.046, 0.041), vec3(0.175, 0.158, 0.136), smoothstep(0.12, 0.84, h)) * clamp(p2, 0.35, 1.15);
        rough = 0.66;
      }
      if (uChestEmber > 0.005 && p1 > 0.02) {
        float deepCrack = pow(smoothstep(0.34, 0.02, bigScales), 1.65);
        float veinPatch = scaleField(vRestPos * 5.2 + vec3(0.0, 0.4, 0.0));
        float mask = smoothstep(0.42, 0.80, veinPatch * 0.78 + p1 * 0.42);
        float wind = 0.45 + 0.55 * sin(vRestPos.y * 11.0 - uTime * 12.0 + veinPatch * 6.28 + fineScales * 3.5);
        float coal = p1 * uChestEmber * deepCrack * mask * (0.45 + 0.85 * wind) * 1.45;
        albedo *= mix(1.0, 0.42, clamp(p1 * uChestEmber * 0.75, 0.0, 0.72));
        vec3 cCol = mix(vec3(1.15, 0.04, 0.003), vec3(2.85, 0.38, 0.015), smoothstep(0.06, 0.48, coal));
        cCol = mix(cCol, vec3(4.2, 1.95, 0.35), smoothstep(0.48, 0.98, coal));
        emissive += cCol * clamp(coal * 1.85, 0.0, 3.6);
      }
    } else if (matId < 2.5) {
      float boneTex = smoothstep(0.12, 0.95, p2 * 0.68 + fineScales * 0.32);
      albedo = mix(vec3(0.028, 0.028, 0.030), vec3(0.13, 0.125, 0.115), boneTex);
      rough = 0.46;
      float wf = smoothstep(uDorsalProgress + 0.045, uDorsalProgress - 0.13, p1);
      float glow = wf * uDorsalIntensity * p2 * (0.88 + 0.16 * sin(uTime * 24.0 - p1 * 16.0));
      emissive = mix(vec3(0.02, 0.48, 1.0), vec3(0.75, 0.97, 1.0), clamp(glow * 0.62, 0.0, 1.0)) * glow * 2.85;
    } else if (matId < 3.5) {
      albedo = mix(vec3(0.26, 0.11, 0.08), vec3(0.84, 0.77, 0.59), smoothstep(0.06, 0.78, p1));
      rough = 0.34;
    } else if (matId < 4.5) {
      vec3 fc = mix(vec3(0.40, 0.11, 0.13), vec3(0.24, 0.026, 0.032), smoothstep(0.26, 0.58, p1));
      fc = mix(fc, vec3(0.022, 0.004, 0.006), smoothstep(0.72, 0.94, p1));
      albedo = fc * clamp(p2, 0.20, 1.0); rough = 0.24;
      emissive = mix(vec3(0.04, 0.56, 1.0), vec3(0.88, 0.99, 1.0), clamp(uMouthGlow * 0.72, 0.0, 1.0)) * uMouthGlow * 3.4;
    } else {
      vec2 euv = vec2(p1, p2); float er = length(euv);
      vec3 eyeCol = mix(vec3(0.96, 0.68, 0.10), vec3(0.03, 0.025, 0.02), smoothstep(0.54, 0.72, er));
      float pm = 1.0 - smoothstep(0.22, 0.29, er);
      eyeCol = mix(eyeCol, vec3(0.01, 0.01, 0.012), pm);
      albedo = eyeCol; rough = 0.08;
      emissive = mix(eyeCol * 0.85, vec3(0.5, 0.92, 1.8), clamp(uDorsalIntensity * 0.85 + uBeamPower, 0.0, 1.0));
    }

    vec3 V = normalize(uCamPos - vWorldPos), L = normalize(uSunDir), H = normalize(V + L);
    float ndl = max(dot(N, L), 0.0);
    float spec = pow(max(dot(N, H), 0.0), mix(12.0, 64.0, 1.0 - rough)) * (1.0 - rough * 0.72);
    float rim = pow(1.0 - max(dot(N, V), 0.0), 2.8) * 0.55;
    vec3 hemi = mix(vec3(0.18, 0.14, 0.13), vec3(0.34, 0.35, 0.42), N.y * 0.5 + 0.5);
    vec3 color = albedo * (hemi + vec3(1.32, 1.16, 1.02) * ndl) + vec3(0.44, 0.44, 0.50) * spec * ndl + vec3(0.28, 0.22, 0.18) * rim;
    float md = length(uMuzzlePos - vWorldPos);
    color += (albedo * 1.4 + 0.08) * vec3(0.15, 0.72, 1.45) * ((uMouthGlow * 1.2 + uBeamPower * 2.4) / (0.6 + md * md * 0.65));
    color += emissive + vec3(1.2, 0.75, 0.25) * uHitFlash * rim * 0.35;
    color = (color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14);
    outColor = vec4(pow(clamp(color, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }`;

  // 3. King Ghidorah 58-Bone Skinned Shader (Exact 24k Gold + Reddish-Bronze Wing Leather + Hit Flash)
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
  uniform vec3 uSunDir;
  out vec3 vWorldPos;
  out vec3 vWorldNormal;
  out vec3 vRestPos;
  out vec3 vMatData;
  void main() {
    int j0 = int(aJoints.x + 0.5), j1 = int(aJoints.y + 0.5), j2 = int(aJoints.z + 0.5), j3 = int(aJoints.w + 0.5);
    mat4 skinMat = uBones[j0]*aWeights.x + uBones[j1]*aWeights.y + uBones[j2]*aWeights.z + uBones[j3]*aWeights.w;
    vec4 wp = skinMat * vec4(aPosition, 1.0);
    if (uShadowPass == 1) {
      float groundY = 0.026;
      float t = (wp.y - groundY) / max(0.22, uSunDir.y);
      vec3 sp = wp.xyz - uSunDir * t;
      sp.y = groundY;
      gl_Position = uViewProj * vec4(sp, 1.0);
      vWorldPos = sp; vWorldNormal = vec3(0.0, 1.0, 0.0); vRestPos = aPosition; vMatData = aMatData;
      return;
    }
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(skinMat) * aNormal);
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
  uniform vec3 uMuzzle0;
  uniform vec3 uMuzzle1;
  uniform vec3 uMuzzle2;
  out vec4 outColor;

  float hash31(vec3 p) {
    p = fract(p * 0.3183099 + 0.1); p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float scaleField(vec3 p) {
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
    if (uShadowPass == 1) { outColor = vec4(0.02, 0.02, 0.03, 0.48); return; }
    float matId = vMatData.x, p1 = vMatData.y, p2 = vMatData.z;
    float bigScales = scaleField(vRestPos * 26.0);
    float fineScales = scaleField(vRestPos * 58.0);
    float bandCoord = (p1 < 0.142) ? (vRestPos.y * 58.0) : (p1 * 155.0);
    float scuteBands = 0.5 + 0.5 * sin(bandCoord + cos(vRestPos.x * 16.0) * 0.45);
    float hornFlute = 0.5 + 0.5 * sin(p1 * 32.0 + fineScales * 2.2);
    float h = (matId > 0.5 && matId < 1.5)
      ? (scuteBands * 0.78 + fineScales * 0.22)
      : (matId > 1.5 && matId < 2.5)
        ? (scaleField(vRestPos * 14.0) * 0.65 + fineScales * 0.35)
        : (matId > 2.5 && matId < 3.5 && p2 < 0.5)
          ? (hornFlute * 0.45 + fineScales * 0.55)
          : (bigScales * 0.72 + fineScales * 0.28);

    vec3 N = normalize(gl_FrontFacing ? vWorldNormal : -vWorldNormal);
    if (matId < 2.5 || (matId < 3.5 && p2 < 0.5)) {
      vec3 dpdx = dFdx(vWorldPos), dpdy = dFdy(vWorldPos);
      float dhdx = dFdx(h), dhdy = dFdy(h);
      vec3 r1 = cross(dpdy, N), r2 = cross(N, dpdx);
      float det = dot(dpdx, r1);
      vec3 grad = clamp((sign(det) / max(abs(det), 1e-8)) * (dhdx * r1 + dhdy * r2), vec3(-34.0), vec3(34.0));
      N = normalize(N - ((matId > 1.5) ? 0.009 : 0.020) * grad);
    }

    vec3 albedo = vec3(0.5); float metallic = 0.0, rough = 0.5; vec3 emissive = vec3(0.0);
    if (matId < 0.5) {
      albedo = mix(vec3(0.15, 0.092, 0.025), vec3(0.88, 0.64, 0.19), smoothstep(0.10, 0.82, h)) * clamp(p2, 0.40, 1.25);
      metallic = mix(0.46, 0.82, smoothstep(0.15, 0.80, h));
      rough = mix(0.60, 0.25, smoothstep(0.15, 0.85, h));
    } else if (matId < 1.5) {
      albedo = mix(vec3(0.32, 0.20, 0.055), vec3(0.93, 0.72, 0.26), smoothstep(0.08, 0.78, h)) * clamp(p2, 0.60, 1.18);
      metallic = mix(0.45, 0.78, smoothstep(0.15, 0.80, h));
      rough = mix(0.52, 0.26, smoothstep(0.15, 0.85, h));
    }
    if (matId < 1.5 && (uNeckIntensity > 0.01 || uResidualSpark > 0.02) && p1 > 0.02) {
      float wf = smoothstep(uNeckProgress + 0.06, uNeckProgress - 0.14, p1);
      float crack = smoothstep(0.38, 0.04, bigScales);
      float elec = wf * uNeckIntensity * (0.45 + 0.85 * crack) + uResidualSpark * crack * pow(max(0.0, sin(uTime * 38.0 + vRestPos.y * 31.0)), 6.0);
      emissive += mix(vec3(1.4, 0.82, 0.08), vec3(2.8, 2.55, 1.35), clamp(elec * 0.6, 0.0, 1.0)) * elec * 1.85;
    } else if (matId >= 1.5 && matId < 2.5) {
      vec3 leather = mix(vec3(0.24, 0.088, 0.052), vec3(0.45, 0.185, 0.092), smoothstep(0.15, 0.85, h));
      float wb = smoothstep(0.04, 0.45, p1);
      albedo = mix(vec3(0.80, 0.56, 0.17), leather, wb);
      metallic = mix(0.68, 0.18, wb);
      rough = mix(0.32, 0.62, wb);
    } else if (matId >= 2.5 && matId < 3.5) {
      if (p2 < 0.5) {
        albedo = mix(vec3(0.42, 0.27, 0.07), vec3(0.92, 0.70, 0.25), smoothstep(0.15, 0.82, h));
        metallic = 0.76; rough = 0.26;
      } else {
        albedo = mix(vec3(0.76, 0.54, 0.19), vec3(0.94, 0.84, 0.54), smoothstep(0.06, 0.76, p1));
        metallic = 0.34; rough = 0.28;
      }
    } else if (matId >= 3.5 && matId < 4.5) {
      albedo = mix(vec3(0.64, 0.22, 0.25), vec3(0.12, 0.020, 0.030), smoothstep(0.18, 0.82, p1)) * clamp(p2, 0.35, 1.05);
      rough = 0.16;
      emissive = vec3(2.4, 1.9, 0.5) * uMouthGlow * 2.0;
    } else if (matId >= 4.5) {
      vec2 euv = vec2(p1, p2); float er = length(euv);
      vec3 eyeCol = mix(vec3(1.0, 0.25, 0.05), vec3(0.04, 0.01, 0.01), smoothstep(0.58, 0.78, er));
      albedo = eyeCol; rough = 0.08;
      emissive = mix(eyeCol * 1.15, vec3(2.8, 2.35, 0.85), clamp(uNeckIntensity * 0.8 + uBeamPower, 0.0, 1.0));
    }

    vec3 V = normalize(uCamPos - vWorldPos), L = normalize(uSunDir), L2 = normalize(vec3(0.55, 0.35, -0.75));
    vec3 H1 = normalize(V + L), H2 = normalize(V + L2);
    vec3 F0 = mix(vec3(0.04), albedo, metallic);
    vec3 diff = albedo * (1.0 - metallic * 0.78);
    float ndl1 = max(dot(N, L), 0.0), ndl2 = max(dot(N, L2), 0.0);
    float sp = mix(10.0, 76.0, 1.0 - rough);
    vec3 R = reflect(-V, N);
    vec3 envRef = mix(vec3(0.32, 0.20, 0.12), vec3(0.68, 0.66, 0.72), clamp(R.y * 0.5 + 0.5, 0.0, 1.0));
    float fres = pow(1.0 - max(dot(N, V), 0.0), 3.2);
    vec3 color = diff * (mix(vec3(0.16, 0.13, 0.14), vec3(0.38, 0.38, 0.44), N.y * 0.5 + 0.5) + vec3(1.32, 1.20, 1.04) * ndl1 + vec3(0.42, 0.46, 0.58) * ndl2)
               + F0 * pow(max(dot(N, H1), 0.0), sp) * mix(0.45, 2.35, metallic) * ndl1
               + F0 * pow(max(dot(N, H2), 0.0), sp * 0.6) * mix(0.25, 1.15, metallic) * ndl2
               + F0 * envRef * (metallic * (0.52 + 0.48 * fres) * (1.0 - rough * 0.45));

    float gp = uMouthGlow * 0.9 + uBeamPower * 2.2;
    if (gp > 0.01) {
      vec3 ml[3] = vec3[3](uMuzzle0, uMuzzle1, uMuzzle2);
      for (int i = 0; i < 3; i++) {
        float d = length(ml[i] - vWorldPos);
        color += (albedo * 1.3 + 0.08) * vec3(1.35, 0.98, 0.25) * (gp / (0.8 + d * d * 0.55));
      }
    }
    color += emissive + vec3(0.25, 0.75, 1.4) * uHitFlash * fres * 0.38;
    color = (color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14);
    outColor = vec4(pow(clamp(color, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }`;

  // 4. 1949 War-Torn Ginza Environment Shader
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

    if (tag < 0.15) {
      // 1949 Scorched Ginza Street Asphalt & Cracked Paving Blocks
      vec2 g2 = abs(fract(vWorldPos.xz * 0.25 - 0.5) - 0.5) / fwidth(vWorldPos.xz * 0.25);
      float blockLine = 1.0 - min(min(g2.x, g2.y), 1.0);
      float ashVar = 0.85 + 0.30 * fract(sin(dot(floor(vWorldPos.xz * 1.5), vec2(12.98, 78.23))) * 43758.5);
      base *= ashVar;
      base = mix(base, vec3(0.06, 0.055, 0.055), blockLine * 0.32 * exp(-length(vWorldPos.xz) * 0.03));
    } else if (tag < 0.35) {
      // Bomb Crater Smoldering Charcoal Embers!
      float pulse = 0.72 + 0.28 * sin(uTime * 5.2 + vWorldPos.x * 4.0 + vWorldPos.z * 4.0);
      emi += vec3(1.35, 0.28, 0.03) * pulse;
    } else if (tag > 0.65 && tag < 0.85) {
      // Wako Clock Tower Face & Post-War Shanty Lanterns!
      emi += base * 1.35;
    } else if (tag >= 0.95) {
      // 1949 Bombed-Out Ginza Building Facades: Weathered Scorched Concrete/Brick + Dark Hollowed Windows!
      float wallGrit = 0.76 + 0.42 * fract(sin(dot(floor(vWorldPos.xyz * 8.5), vec3(12.98, 78.23, 37.71))) * 43758.5);
      float blastSoot = 0.62 + 0.38 * sin(vWorldPos.x * 1.7 + vWorldPos.y * 2.3 + vWorldPos.z * 1.5);
      base *= wallGrit * mix(0.68, 1.05, blastSoot);
      if (abs(N.y) < 0.5) {
        vec2 winUV = vec2(dot(vWorldPos.xz, vec2(N.z, -N.x)) * 3.4, vWorldPos.y * 3.8);
        vec2 cell = floor(winUV), f = fract(winUV);
        float wm = step(0.22, f.x) * step(f.x, 0.78) * step(0.24, f.y) * step(f.y, 0.76) * step(0.22, vWorldPos.y);
        float rnd = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
        if (wm > 0.5) {
          // Dark bombed-out hollow window openings + rare smoldering ember fire inside!
          base *= 0.18;
          if (rnd > 0.91) {
            float flk = 0.65 + 0.35 * sin(uTime * 8.5 + rnd * 40.0);
            emi += vec3(0.85, 0.24, 0.03) * flk * 0.72;
          }
        }
        base *= mix(1.0, 0.48, smoothstep(1.2, 2.8, vWorldPos.y));
      }
      float heat = max(0.0, tag - 1.0);
      if (heat > 0.01) {
        emi += vec3(1.2, 0.65, 0.25) * heat * 1.8;
      }
    }

    float ndl = max(dot(N, normalize(uSunDir)), 0.0);
    vec3 hemi = mix(vec3(0.14, 0.11, 0.11), vec3(0.28, 0.26, 0.31), N.y * 0.5 + 0.5);
    vec3 col = base * (hemi + vec3(1.05, 0.88, 0.74) * ndl) + emi;

    if (uGzBeamPwr > 0.01) {
      vec3 cp = closestSeg(vWorldPos, uGzMuzzle, uGzHit);
      float d = length(cp - vWorldPos);
      col += (base * 1.8 + 0.06) * vec3(0.18, 0.78, 1.65) * ((uGzBeamPwr * 3.6) / (0.6 + d * d * 0.32));
    }
    if (uKgBeamPwr > 0.01) {
      vec3 kh[3] = vec3[3](uKgHit0, uKgHit1, uKgHit2);
      for (int i = 0; i < 3; i++) {
        float d = length(kh[i] - vWorldPos);
        col += (base * 1.8 + 0.06) * vec3(1.45, 1.05, 0.22) * ((uKgBeamPwr * 2.4) / (0.7 + d * d * 0.35));
      }
    }

    float camDist = length(uCamPos - vWorldPos);
    vec3 fogCol = vec3(0.22, 0.14, 0.12);
    col = mix(col, fogCol, clamp(1.0 - exp(-max(0.0, camDist - 12.0) * 0.018), 0.0, 0.86));
    col = (col * (2.51 * col + 0.03)) / (color_safe(col));
    outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
  }`
  .replace('color_safe(col)', '(col * (2.43 * col + 0.59) + 0.14)');

  // 5. Tokyo Bay Animated Ocean Surface Shader (東京灣海面與浪花)
  const WATER_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 aPosition;
  uniform mat4 uViewProj;
  uniform float uTime;
  out vec3 vWorldPos;
  void main() {
    vec3 p = aPosition;
    p.y += sin(p.x * 0.9 + uTime * 2.2) * 0.035 + cos(p.z * 1.1 - uTime * 1.8) * 0.03;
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

  void main() {
    float x = vWorldPos.x, z = vWorldPos.z;
    // Match curved 1949 Tsukiji / Tokyo Bay coastline!
    float coastX = 13.5 - sin(z * 0.09) * 1.8;
    float coastZ = -14.5 + cos(x * 0.08) * 1.6;
    float dBay = max(x - coastX, coastZ - z);
    if (dBay < -0.25) discard;

    float w1 = sin(x * 1.8 + z * 0.7 + uTime * 2.6);
    float w2 = cos(x * 0.9 - z * 2.1 + uTime * 2.1);
    float w3 = sin((x + z) * 3.4 - uTime * 3.5);
    vec3 N = normalize(vec3((w1 * 0.06 + w3 * 0.04), 1.0, (w2 * 0.06 + w3 * 0.04)));

    vec3 V = normalize(uCamPos - vWorldPos);
    vec3 R = reflect(-V, N);
    float fres = 0.06 + 0.94 * pow(1.0 - max(dot(N, V), 0.0), 4.0);

    vec3 deepBay = vec3(0.025, 0.055, 0.075);
    vec3 skyRef = mix(vec3(0.38, 0.20, 0.12), vec3(0.08, 0.10, 0.15), clamp(R.y * 1.6, 0.0, 1.0));
    vec3 col = mix(deepBay, skyRef, clamp(fres * 0.85, 0.0, 0.88));

    // Sun glint on Tokyo Bay ripples
    vec3 H = normalize(V + normalize(vec3(-0.52, 0.26, 0.82)));
    col += vec3(0.95, 0.48, 0.18) * pow(max(dot(N, H), 0.0), 48.0) * 0.65;

    // Shoreline white seawall surf foam!
    float shoreFoam = exp(-max(0.0, dBay) * 1.4) * (0.55 + 0.45 * sin(dBay * 8.0 - uTime * 3.2));
    col = mix(col, vec3(0.72, 0.74, 0.76), clamp(shoreFoam * 0.65, 0.0, 0.7));

    // Kaiju Wading Wake Rings in Tokyo Bay!
    float dGz = length(vWorldPos.xz - uGzPos.xz);
    if (uGzPos.y < 0.5 && dGz < 3.6) {
      float ring = sin(dGz * 7.5 - uTime * 6.5) * exp(-dGz * 0.75);
      col += vec3(0.55, 0.62, 0.68) * max(0.0, ring) * 0.55;
    }
    float dKg = length(vWorldPos.xz - uKgPos.xz);
    if (uKgPos.y < 0.6 && dKg < 4.0) {
      float ring = sin(dKg * 7.0 - uTime * 6.5) * exp(-dKg * 0.68);
      col += vec3(0.55, 0.62, 0.68) * max(0.0, ring) * 0.55;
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
    col = mix(col, vec3(0.22, 0.14, 0.12), clamp(1.0 - exp(-max(0.0, camDist - 14.0) * 0.018), 0.0, 0.85));
    col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
    outColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 0.88);
  }`;

  // 6. Unified Volumetric Beams, Sparks, Splash & Shockwave VFX Shader
  const VFX_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 aPosition;
  layout(location = 1) in vec3 aUVMode;
  uniform mat4 uViewProj;
  uniform mat4 uModel;
  uniform float uTime;
  uniform float uSeed;
  out vec3 vUVMode;
  void main() {
    vec3 pos = aPosition;
    float mode = aUVMode.z;
    // Mode 10 & 11 = Jagged writhing golden Gravity Lightning Beams!
    if (mode > 9.5 && mode < 11.5) {
      float z = aUVMode.y;
      float env = sin(clamp(z * 1.15, 0.0, 1.0) * 3.14159) * 0.85 + 0.15 * z;
      float jagX = sin(z * 26.0 - uTime * 52.0 + uSeed) * 0.18 + cos(z * 61.0 + uTime * 78.0 - uSeed * 2.1) * 0.09;
      float jagY = cos(z * 23.0 - uTime * 47.0 + uSeed * 1.7) * 0.18 + sin(z * 57.0 - uTime * 83.0 + uSeed * 3.3) * 0.09;
      float amp = (mode < 10.5) ? 0.85 : 1.45;
      pos.x += jagX * env * amp;
      pos.y += jagY * env * amp;
    }
    vUVMode = aUVMode;
    gl_Position = uViewProj * (uModel * vec4(pos, 1.0));
  }`;

  const VFX_FS = `#version 300 es
  precision highp float;
  in vec3 vUVMode;
  uniform float uTime;
  uniform float uPower;
  uniform vec4 uTint;
  out vec4 outColor;
  void main() {
    float u = vUVMode.x, v = vUVMode.y, mode = vUVMode.z;
    if (mode < 0.5) {
      // 0: Godzilla Atomic Breath Core
      float taper = smoothstep(0.0, 0.04, v) * smoothstep(1.0, 0.92, v);
      float wave = 0.90 + 0.10 * sin(v * 38.0 - uTime * 48.0);
      outColor = vec4(vec3(0.82, 0.97, 1.0) * uPower * taper * wave * 1.5, 1.0);
    } else if (mode < 1.5) {
      // 1: Godzilla Atomic Breath Plasma Aura
      float plasma = 0.55 + 0.45 * sin(u * 18.85 + v * 28.0 - uTime * 38.0) * cos(u * 12.56 - v * 19.0 + uTime * 26.0);
      float taper = smoothstep(0.0, 0.06, v) * smoothstep(1.0, 0.85, v);
      vec3 col = mix(vec3(0.02, 0.44, 1.0), vec3(0.34, 0.86, 1.0), plasma);
      outColor = vec4(col * uPower * taper * (0.45 + 0.55 * plasma), 1.0);
    } else if (mode < 2.5) {
      // 2: Alpha-blended Dust / Smoke / Water Splash / Rubble Puff
      vec2 d = vec2(u, v) * 2.0 - 1.0;
      float r2 = dot(d, d);
      if (r2 > 1.0) discard;
      outColor = vec4(uTint.rgb, uTint.a * pow(1.0 - r2, 1.55));
    } else if (mode < 3.5) {
      // 3: Additive Impact Shockwave Ring / Corona (tinted by uTint.rgb!)
      vec2 d = vec2(u, v) * 2.0 - 1.0;
      float r = length(d);
      if (r > 1.0) discard;
      float ring = exp(-pow((r - 0.65) / 0.16, 2.0)) + exp(-r * 3.2) * 0.75;
      outColor = vec4(uTint.rgb * ring * uPower * 1.5, ring * uPower);
    } else if (mode < 4.5) {
      // 4: Glowing Spark / Ember!
      vec2 d = vec2(u, v) * 2.0 - 1.0;
      float r = length(d);
      if (r > 1.0) discard;
      float sp = exp(-r * 3.4);
      outColor = vec4(uTint.rgb * sp * uPower * 1.6, sp);
    } else if (mode < 10.5) {
      // 10: Ghidorah Golden Lightning Core
      float flk = 0.88 + 0.18 * sin(v * 48.0 - uTime * 72.0);
      float fe = smoothstep(0.0, 0.03, v) * smoothstep(1.0, 0.90, v);
      outColor = vec4(vec3(1.0, 0.96, 0.78) * flk * uPower * 1.9 * fe, fe);
    } else {
      // 11: Ghidorah Golden Helical Lightning Arcs
      float b1 = pow(0.5 + 0.5 * sin(u * 12.566 + v * 36.0 - uTime * 58.0), 3.0);
      float b2 = pow(0.5 + 0.5 * cos(u * 18.85 - v * 28.0 - uTime * 46.0), 4.0);
      float fe = smoothstep(0.0, 0.04, v) * smoothstep(1.0, 0.86, v);
      float a = (0.28 + 0.72 * max(b1, b2)) * fe * uPower;
      vec3 col = mix(vec3(1.0, 0.68, 0.06), vec3(1.0, 0.94, 0.52), b1) * 1.55;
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

    // Build Subdivided Tokyo Bay Water Mesh (y = 0.02, -46..52)
    const wPos = [], wIdx = [];
    const wN = 48, wMin = -46, wMax = 52;
    for (let j = 0; j <= wN; j++) {
      for (let i = 0; i <= wN; i++) {
        wPos.push(lerp(wMin, wMax, i / wN), 0.02, lerp(wMin, wMax, j / wN));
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

    // ======================== Match & Fighter State ========================
    const state = {
      gameMode: opts.initialMode || 'title', // 'title' | 'battle' | 'test'
      paused: false,
      playerRole: opts.initialRole || 'godzilla', // 'godzilla' | 'ghidorah'
      aiEnabled: opts.aiEnabled !== undefined ? opts.aiEnabled : true,
      cameraMode: opts.cameraMode || 'follow', // 'follow' | 'free' | 'cinematic'
      winner: null,
      shake: 0,
      fighters: {
        godzilla: {
          name: '哥吉拉 (1949 / -1.0)',
          hp: 1000,
          maxHp: 1000,
          stagger: 0,
          hitFlash: 0,
          anim: gzAnim
        },
        ghidorah: {
          name: '王者基多拉',
          hp: 1000,
          maxHp: 1000,
          stagger: 0,
          hitFlash: 0,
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
        ndcY: 0.22, // Positioned at 39% from top so crosshair sits cleanly above kaiju's head
        worldPt: [0, 2.0, 16.0],
        leadOffsetPx: [0, 0],
        lockedOnEnemy: false,
        hitMarker: 0,
        breathMode: 'normal',
        pointerLocked: false
      }
    };

    const particles = [];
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
      gl.bindBuffer(gl.ARRAY_BUFFER, envPosBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, env.positions);
      gl.bindBuffer(gl.ARRAY_BUFFER, envColBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, env.colors);
    }

    function resetMatch(newRole) {
      if (newRole) state.playerRole = newRole;
      state.winner = null;
      state.shake = 0;
      particles.length = 0;

      // Spawn Godzilla on Ginza Boulevard facing Tokyo Bay / Ghidorah, and Ghidorah near Seawall / Wako intersection!
      const gz = state.fighters.godzilla;
      gz.hp = gz.maxHp; gz.stagger = 0; gz.hitFlash = 0;
      gz.anim.revive();
      gz.anim.pos = [-3.2, 0, -2.5];
      gz.anim.yaw = gz.anim.targetYaw = 0.52;

      const kg = state.fighters.ghidorah;
      kg.hp = kg.maxHp; kg.stagger = 0; kg.hitFlash = 0;
      kg.anim.revive();
      kg.anim.pos = [3.6, 0, 8.2];
      kg.anim.yaw = kg.anim.targetYaw = -2.62;
      kg.anim.wingsSpread = (state.playerRole === 'ghidorah');

      resetBuildings();
      snapFollowCamera();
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
    let suppressUnlockPause = false;

    function setPaused(flag) {
      if (state.gameMode === 'title') {
        state.paused = false;
        return;
      }
      state.paused = !!flag;
      for (const k in keys) keys[k] = false;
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
      } else if (e.code === 'KeyF') {
        if (state.playerRole === 'ghidorah') {
          kgAnim.toggleWingsSpread();
        } else {
          gzAnim.toggleEmberPreview();
        }
      } else if (e.code === 'Tab' && state.gameMode === 'test') {
        e.preventDefault();
        setPlayerRole(state.playerRole === 'godzilla' ? 'ghidorah' : 'godzilla');
      } else if (e.code === 'KeyX' && state.gameMode === 'test') {
        const targetFighter = e.shiftKey
          ? state.fighters[state.playerRole]
          : state.fighters[state.playerRole === 'godzilla' ? 'ghidorah' : 'godzilla'];
        targetFighter.anim.triggerKnockdown(false);
        audio.playCrashCollapse();
      } else if (e.code === 'KeyR') {
        resetMatch();
      }
    });
    window.addEventListener('keyup', (e) => { keys[e.code] = false; });

    // Damped Mouse-Follow Look (100% mouse-controlled camera; supports Pointer Lock AND Hover Mouse-Move!)
    let hoverTrack = { hasPrev: false, x: 0, y: 0 };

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
      if (state.gameMode === 'title' || state.paused) return;
      if (state.cameraMode !== 'follow') {
        cam.yaw = cam.wantYaw = cam.yaw - dx * 0.0055;
        cam.pitch = cam.wantPitch = clamp(cam.pitch + dy * 0.0045, -0.15, 1.05);
        return;
      }
      const bMode = getPlayerBreathMode();
      const sensMult = bMode === 'firing' ? 0.24 : bMode === 'charging' ? 0.48 : 1.0;
      const maxLead = bMode === 'firing' ? 0.28 : 0.58;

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

    window.addEventListener('mousemove', (e) => {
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
      e.preventDefault();
      cam.dist = clamp(cam.dist + e.deltaY * 0.011, 5.2, 28.0);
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

    function setPlayerRole(role) {
      if (role !== 'godzilla' && role !== 'ghidorah') return;
      state.playerRole = role;
      if (role === 'ghidorah' && !kgAnim.wingsSpread) {
        kgAnim.wingsSpread = true; // Ready to spread & fly right away when chosen, toggleable with F!
      }
      snapFollowCamera();
    }

    // ======================== Damage, Knockdown & Destructible City Logic ========================
    function applyDamage(targetKey, dmg, staggerAdd, hitWorldPos, knockDir, sparkColor) {
      if (state.winner) return;
      const target = state.fighters[targetKey];
      const anim = target.anim;
      const attackerKey = targetKey === 'godzilla' ? 'ghidorah' : 'godzilla';
      // Godzilla F-Key Stance Balance:
      //  - Normal Defense Mode (!overheatMode): +30% Defense (0.70x incoming damage, 0.75x stagger!)
      //  - Overheat Scorch Mode (overheatMode): +12% Attack power, -34% Breath recovery, 1.05x incoming damage!
      const atkMult = (attackerKey === 'godzilla' && gzAnim.overheatMode) ? 1.12 : 1.0;
      const gzDefMult = (targetKey === 'godzilla') ? (gzAnim.overheatMode ? 1.05 : 0.70) : 1.0;
      const gzStagDef = (targetKey === 'godzilla' && !gzAnim.overheatMode) ? 0.75 : 1.0;
      // Airborne Ghidorah takes +20% stagger so Overheated Godzilla can shoot him down with Atomic Breath!
      const kgAirStag = (targetKey === 'ghidorah' && kgAnim.flight.airborne) ? 1.20 : 1.0;

      const superArmor = (targetKey === 'godzilla' && typeof anim.hasSuperArmor === 'function' && anim.hasSuperArmor());
      const dmgMult = (anim.down.active ? 0.35 : (superArmor ? 0.55 : 1.0)) * gzDefMult * atkMult;
      target.hp = Math.max(0, target.hp - dmg * dmgMult);
      target.hitFlash = superArmor ? 0.45 : 1.0;
      if (targetKey !== state.playerRole) {
        state.aim.hitMarker = 1.0;
      }
      state.shake = Math.min(1.0, state.shake + clamp(dmg / 95, 0.12, 0.65));

      // Zero knockback when Godzilla has Bite Super-Armor!
      if (knockDir && !superArmor) {
        const push = clamp(dmg * 0.008, 0.05, 0.55);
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
        if (state.gameMode === 'test') {
          // In Test Mode, keep HP at 1 or trigger temporary knockdown so player can keep testing freely!
          target.hp = target.maxHp;
          anim.triggerKnockdown(false);
          audio.playCrashCollapse();
          return;
        }
        target.hp = 0;
        anim.triggerKnockdown(true);
        audio.playCrashCollapse();
        state.winner = targetKey === 'godzilla' ? 'ghidorah' : 'godzilla';
        state.shake = 1.0;
        return;
      }

      if (!anim.down.active && !superArmor) {
        target.stagger += staggerAdd * gzStagDef * kgAirStag;
        if (target.stagger >= 100) {
          target.stagger = 0;
          anim.triggerKnockdown(false);
          audio.playCrashCollapse();
          state.shake = 0.85;
        } else if (dmg >= 25) {
          anim.triggerFlinch(clamp(dmg / 65, 0.4, 1.0));
        }
      }
    }

    function damageBuilding(b, dmg, isBlueBeam, isGoldBeam) {
      if (b.destroyed) return;
      b.hp -= dmg;
      if (isBlueBeam) b.heatBlue = Math.min(1.5, b.heatBlue + dmg * 0.03);
      if (isGoldBeam) b.heatGold = Math.min(1.5, b.heatGold + dmg * 0.03);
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
        if (b.heatBlue > 0.005 || b.heatGold > 0.005) {
          b.heatBlue = Math.max(0, b.heatBlue - dt * 0.55);
          b.heatGold = Math.max(0, b.heatGold - dt * 0.55);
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
      if (me.down.active) return {};

      const dx = foe.pos[0] - me.pos[0];
      const dz = foe.pos[2] - me.pos[2];
      const dist = Math.hypot(dx, dz);
      const desiredYaw = Math.atan2(dx, dz);
      const yawErr = Math.atan2(Math.sin(desiredYaw - me.yaw), Math.cos(desiredYaw - me.yaw));

      state.ai.decisionTimer -= dt;
      if (state.ai.decisionTimer <= 0) {
        state.ai.decisionTimer = 0.45 + Math.random() * 0.55;
        if (Math.random() < 0.3) state.ai.strafeDir *= -1;

        // Smart Tactical F-Key Stance Switching for AI!
        if (aiRole === 'godzilla') {
          // Godzilla AI switches to Overheat Scorch Mode at mid/long range or when Ghidorah flies, and Normal Defense up close!
          const wantOverheat = (dist > 6.5 || foe.pos[1] > 1.2) && state.fighters.godzilla.hp > 260;
          if (wantOverheat !== me.overheatMode && Math.random() < 0.45) me.toggleOverheatMode();
        } else {
          // Ghidorah AI folds wings for +30% speed quadruped rush when closing in, spreads wings for flight/beams!
          if (!me.flight.airborne && dist > 4.6 && dist < 8.5 && me.wingsSpread && Math.random() < 0.40) {
            me.wingsSpread = false;
          }
        }

        if (Math.abs(yawErr) < 0.48) {
          if (dist < 4.8 && Math.abs(foe.pos[1] - me.pos[1]) < 2.2) {
            // Close-range melee bite!
            if (aiRole === 'godzilla') {
              if (me.triggerBite()) audio.playBiteSnap(true);
            } else {
              me.triggerSnakeBiteCombo();
            }
          } else if (dist >= 5.2 && dist <= 19.5 && Math.random() < 0.48) {
            // Mid/long-range signature beam!
            if (aiRole === 'godzilla') {
              if (me.triggerAtomicBreath()) audio.playAtomicBreath(me.breath.chargeDuration, me.breath.fireDuration);
            } else {
              if (me.triggerGravityBeams()) audio.playGravityBeams(me.beam.chargeDuration, me.beam.fireDuration);
            }
          } else if (aiRole === 'ghidorah' && dist > 6.5 && Math.random() < 0.38) {
            // AI Ghidorah spreads wings & flaps into short gliding flight!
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
    let smokeTimer = 0;

    function handleSurfaceImpact(pos, intensity) {
      const inBay = EnvEngine.isWaterAt(pos[0], pos[2]);
      audio.playStomp(intensity, inBay);
      if (inBay) {
        // White foaming Tokyo Bay splash plume!
        spawnPuff([pos[0], 0.08, pos[2]], Math.round(10 * intensity), {
          speed: 2.6 * intensity,
          upSpeed: 3.8 * intensity,
          spread: 0.65,
          gravity: 6.8,
          size0: 0.42,
          size1: 1.55,
          color: [0.82, 0.88, 0.94, 0.68],
          life: 0.72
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
          color: [0.34, 0.30, 0.26, 0.45],
          life: 0.85
        });
      }
    }

    function stepSimulation(dt) {
      if (state.gameMode === 'title') return;

      // 1) Update Damped / Decelerated Mouse-ONLY Follow Camera Orientation!
      //    WASD does NOT affect camera rotation at all — camera is 100% mouse-controlled!
      const bMode = getPlayerBreathMode();
      state.aim.breathMode = bMode;
      state.aim.hitMarker = Math.max(0, state.aim.hitMarker - dt * 4.2);

      if (state.cameraMode === 'follow') {
        const camDamp = bMode === 'firing' ? 1.55 : bMode === 'charging' ? 2.85 : 5.20;
        const maxYawRate = bMode === 'firing' ? 0.46 : bMode === 'charging' ? 1.05 : 2.65;
        const maxPitchRate = bMode === 'firing' ? 0.32 : bMode === 'charging' ? 0.72 : 1.85;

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

      // 2) Pure Camera-Relative WASD Translation (W/S Forward-Back, A/D Strafe Left-Right; zero camera rotation!)
      const moveFwd = (keys['KeyW'] || keys['ArrowUp'] ? 1 : 0) - (keys['KeyS'] || keys['ArrowDown'] ? 1 : 0);
      const moveRight = (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0) - (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0);
      const camFwdX = -Math.sin(cam.yaw), camFwdZ = -Math.cos(cam.yaw);
      const camRightX = Math.cos(cam.yaw), camRightZ = -Math.sin(cam.yaw);
      let wmx = camFwdX * moveFwd + camRightX * moveRight;
      let wmz = camFwdZ * moveFwd + camRightZ * moveRight;
      const wmLen = Math.hypot(wmx, wmz);
      if (wmLen > 1.0) { wmx /= wmLen; wmz /= wmLen; }

      const playerAimYaw = cam.yaw + Math.PI;
      const playerAimPitch = clamp(cam.pitch - 0.16, -0.40, 0.42);
      const pInput = {
        worldMoveX: wmx,
        worldMoveZ: wmz,
        forward: moveFwd,
        turn: 0,
        aimYaw: state.cameraMode === 'follow' ? playerAimYaw : undefined,
        aimPitch: state.cameraMode === 'follow' ? playerAimPitch : 0
      };

      const gzInput = state.playerRole === 'godzilla' ? pInput : computeAIInput(dt, 'godzilla');
      const kgInput = state.playerRole === 'ghidorah' ? pInput : computeAIInput(dt, 'ghidorah');

      gzAnim.update(dt, gzInput, env.buildings);
      kgAnim.update(dt, kgInput, env.buildings);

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

      // Decay hit flashes & stagger meters
      for (const k of ['godzilla', 'ghidorah']) {
        const f = state.fighters[k];
        f.hitFlash = Math.max(0, f.hitFlash - dt * 4.5);
        if (!f.anim.down.active) f.stagger = Math.max(0, f.stagger - dt * 7.5);
      }
      state.shake = Math.max(0, state.shake - dt * 2.4);

      // Process Godzilla Stomps, Jump Slams & Bite Hits!
      const gzEv = gzAnim.lastCombatEvents;
      for (const st of gzEv.stomps) handleSurfaceImpact(st.pos, st.intensity * 0.75);
      for (const sl of gzEv.slams) {
        handleSurfaceImpact(sl.pos, sl.intensity);
        spawnShockRing(sl.pos, [0.85, 0.75, 0.60], 4.2, 0.42);
        if (sl.type === 'jumpLand') {
          const dFoe = Math.hypot(kgAnim.pos[0] - sl.pos[0], kgAnim.pos[2] - sl.pos[2]);
          if (dFoe < 4.5 && kgAnim.pos[1] < 1.5) {
            applyDamage('ghidorah', 48, 28, [kgAnim.pos[0], 1.6, kgAnim.pos[2]], v3.norm([kgAnim.pos[0] - sl.pos[0], 0, kgAnim.pos[2] - sl.pos[2]]), [0.4, 0.85, 1.0]);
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
        // Bite also smashes nearby Ginza buildings!
        for (const b of env.buildings) {
          if (!b.destroyed && Math.hypot(bh.pos[0] - b.x, bh.pos[2] - b.z) < b.halfX + 1.8) {
            damageBuilding(b, 55, false, false);
          }
        }
      }

      // Process Ghidorah Stomps, Wing Gusts, Slams & Triple-Viper Bite Snaps!
      const kgEv = kgAnim.lastCombatEvents;
      for (const st of kgEv.stomps) handleSurfaceImpact(st.pos, st.intensity * 0.75);
      for (const wg of kgEv.wingGusts) {
        spawnShockRing([wg.pos[0], Math.max(0.08, wg.pos[1] + 0.4), wg.pos[2]], [1.0, 0.82, 0.35], 4.6, 0.38);
        if (wg.pos[1] < 1.8) handleSurfaceImpact([wg.pos[0], 0.02, wg.pos[2]], 0.65);
      }
      for (const sl of kgEv.slams) {
        handleSurfaceImpact(sl.pos, sl.intensity);
        spawnShockRing(sl.pos, [1.0, 0.78, 0.28], 4.4, 0.42);
        if (sl.type === 'jumpLand') {
          const dFoe = Math.hypot(gzAnim.pos[0] - sl.pos[0], gzAnim.pos[2] - sl.pos[2]);
          if (dFoe < 4.5 && gzAnim.pos[1] < 1.5) {
            applyDamage('godzilla', 46, 26, [gzAnim.pos[0], 1.6, gzAnim.pos[2]], v3.norm([gzAnim.pos[0] - sl.pos[0], 0, gzAnim.pos[2] - sl.pos[2]]), [1.0, 0.78, 0.22]);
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
      }

      // Process Godzilla Continuous Atomic Breath Raycast (Guided by Damped Crosshair when Player!)
      if (gzAnim.breath.beamPower > 0.05) {
        const ro = gzAnim.breath.muzzleWorldPos;
        let rd = gzAnim.breath.beamDirWorld;
        if (state.playerRole === 'godzilla' && state.cameraMode === 'follow') {
          const toAim = v3.norm(v3.sub(state.aim.worldPt, ro));
          if (v3.dot(rd, toAim) > 0.72) {
            rd = v3.norm(v3.lerp(rd, toAim, 0.88));
          } else {
            rd = v3.norm(v3.lerp(rd, toAim, 0.35));
          }
        } else {
          const toKgDir = v3.norm(v3.sub([kgAnim.pos[0], kgAnim.pos[1] + 1.9, kgAnim.pos[2]], ro));
          if (v3.dot([rd[0], 0, rd[2]], [toKgDir[0], 0, toKgDir[2]]) > 0.82) {
            rd = v3.norm([rd[0], lerp(rd[1], toKgDir[1], 0.75), rd[2]]);
          }
        }

        let bestT = 24.0;
        if (rd[1] < -0.01) {
          const tg = (0.02 - ro[1]) / rd[1];
          if (tg > 0.2 && tg < bestT) bestT = tg;
        }
        let hitBuilding = null;
        for (const b of env.buildings) {
          if (b.destroyed) continue;
          const tb = rayBoxHit(ro, rd, [b.x - b.halfX, 0, b.z - b.halfZ], [b.x + b.halfX, b.h, b.z + b.halfZ], bestT);
          if (tb !== null && tb < bestT) { bestT = tb; hitBuilding = b; }
        }
        const kgTarget = [kgAnim.pos[0], kgAnim.pos[1] + 1.9, kgAnim.pos[2]];
        const tKg = raySphereHit(ro, rd, kgTarget, 1.85, bestT);
        if (tKg !== null) {
          bestT = tKg;
          hitBuilding = null;
          const hitPt = v3.add(ro, v3.scale(rd, bestT));
          applyDamage('ghidorah', 128 * dt * gzAnim.breath.beamPower, 46 * dt, Math.random() < 0.35 ? hitPt : null, [rd[0], 0, rd[2]], [0.25, 0.86, 1.0]);
        } else if (hitBuilding) {
          damageBuilding(hitBuilding, 95 * dt * gzAnim.breath.beamPower, true, false);
        }
        gzBeamHit = v3.add(ro, v3.scale(rd, bestT));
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
            if (v3.dot(rd, toAim) > 0.68) {
              rd = v3.norm(v3.lerp(rd, toAim, 0.86));
            } else {
              rd = v3.norm(v3.lerp(rd, toAim, 0.35));
            }
          } else {
            const toGzDir = v3.norm(v3.sub(gzTarget, ro));
            if (v3.dot([rd[0], 0, rd[2]], [toGzDir[0], 0, toGzDir[2]]) > 0.78) {
              rd = v3.norm(v3.lerp(rd, toGzDir, 0.72));
            }
          }
          let bestT = 24.0;
          if (rd[1] < -0.01) {
            const tg = (0.02 - ro[1]) / rd[1];
            if (tg > 0.2 && tg < bestT) bestT = tg;
          }
          let hitB = null;
          for (const b of env.buildings) {
            if (b.destroyed) continue;
            const tb = rayBoxHit(ro, rd, [b.x - b.halfX, 0, b.z - b.halfZ], [b.x + b.halfX, b.h, b.z + b.halfZ], bestT);
            if (tb !== null && tb < bestT) { bestT = tb; hitB = b; }
          }
          const tGz = raySphereHit(ro, rd, gzTarget, 1.75, bestT);
          if (tGz !== null) {
            bestT = tGz;
            hitB = null;
            const hitPt = v3.add(ro, v3.scale(rd, bestT));
            applyDamage('godzilla', 44 * dt * kgAnim.beam.beamPower, 16 * dt, Math.random() < 0.22 ? hitPt : null, [rd[0], 0, rd[2]], [1.0, 0.82, 0.20]);
          } else if (hitB) {
            damageBuilding(hitB, 38 * dt * kgAnim.beam.beamPower, false, true);
          }
          kgBeamHits[m] = v3.add(ro, v3.scale(rd, bestT));
          if (Math.random() < 0.35) {
            spawnPuff(kgBeamHits[m], 1, { kind: 'spark', speed: 3.6, upSpeed: 2.4, gravity: 4.5, size0: 0.22, size1: 0.05, color: [1.0, 0.84, 0.22, 1.0], life: 0.32 });
          }
        }
      }

      // Ambient 1949 Ginza Bomb Crater Smoke Plumes
      smokeTimer -= dt;
      if (smokeTimer <= 0) {
        smokeTimer = 0.16;
        const cr = env.craters[Math.floor(Math.random() * env.craters.length)];
        spawnPuff([cr.x, 0.1, cr.z], 1, {
          speed: 0.35, upSpeed: 1.25, spread: cr.r * 0.5, gravity: -0.25,
          size0: 0.55, size1: 2.3, color: [0.14, 0.12, 0.12, 0.30], life: 2.2
        });
      }

      updateDestructibleBuildings(dt);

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
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = Math.max(1, Math.floor(canvas.clientWidth * dpr));
      const ch = Math.max(1, Math.floor(canvas.clientHeight * dpr));
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }

      gl.viewport(0, 0, cw, ch);
      gl.clearColor(0.08, 0.07, 0.09, 1.0);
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
      for (let i = 0; i < env.buildings.length; i++) {
        const b = env.buildings[i];
        if (b.destroyed) continue;
        const th = rayBoxHit(tgt, rawDir, [b.x - b.halfX - 0.35, 0, b.z - b.halfZ - 0.35], [b.x + b.halfX + 0.35, b.h + 0.35, b.z + b.halfZ + 0.35], safeDist);
        if (th !== null && th > 2.2) {
          safeDist = Math.min(safeDist, Math.max(4.6, th - 0.3));
        }
      }
      const eye = [
        tgt[0] + rawDir[0] * safeDist,
        Math.max(0.65, tgt[1] + rawDir[1] * safeDist),
        tgt[2] + rawDir[2] * safeDist
      ];
      for (let i = 0; i < env.buildings.length; i++) {
        const b = env.buildings[i];
        if (!b.destroyed && Math.abs(eye[0] - b.x) < b.halfX + 0.35 && Math.abs(eye[2] - b.z) < b.halfZ + 0.35 && eye[1] < b.h + 0.45) {
          eye[1] = b.h + 0.55;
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

      // 3) Draw Godzilla Skinned Mesh
      gl.useProgram(progGz);
      gl.uniformMatrix4fv(gl.getUniformLocation(progGz, 'uViewProj'), false, vp);
      gl.uniformMatrix4fv(gl.getUniformLocation(progGz, 'uBones[0]'), false, gzAnim.skinMatrices);
      gl.uniform1i(gl.getUniformLocation(progGz, 'uShadowPass'), 0);
      gl.uniform3fv(gl.getUniformLocation(progGz, 'uCamPos'), eye);
      gl.uniform3fv(gl.getUniformLocation(progGz, 'uSunDir'), sunDir);
      gl.uniform1f(gl.getUniformLocation(progGz, 'uTime'), nowSec);
      gl.uniform1f(gl.getUniformLocation(progGz, 'uDorsalProgress'), gzAnim.breath.dorsalProgress);
      gl.uniform1f(gl.getUniformLocation(progGz, 'uDorsalIntensity'), gzAnim.breath.dorsalIntensity);
      gl.uniform1f(gl.getUniformLocation(progGz, 'uMouthGlow'), gzAnim.breath.mouthGlow);
      gl.uniform1f(gl.getUniformLocation(progGz, 'uBeamPower'), gzAnim.breath.beamPower);
      gl.uniform1f(gl.getUniformLocation(progGz, 'uChestEmber'), gzAnim.breath.chestEmber);
      gl.uniform1f(gl.getUniformLocation(progGz, 'uHitFlash'), state.fighters.godzilla.hitFlash);
      gl.uniform3fv(gl.getUniformLocation(progGz, 'uMuzzlePos'), gzAnim.breath.muzzleWorldPos);
      gl.uniform3fv(gl.getUniformLocation(progGz, 'uChestPos'), gzAnim.breath.chestWorldPos);
      gl.bindVertexArray(gzGL.vao);
      gl.drawElements(gl.TRIANGLES, gzGL.count, gzGL.type, 0);

      // 4) Draw King Ghidorah Skinned Mesh
      gl.useProgram(progKg);
      gl.uniformMatrix4fv(gl.getUniformLocation(progKg, 'uViewProj'), false, vp);
      gl.uniformMatrix4fv(gl.getUniformLocation(progKg, 'uBones[0]'), false, kgAnim.skinMatrices);
      gl.uniform1i(gl.getUniformLocation(progKg, 'uShadowPass'), 0);
      gl.uniform3fv(gl.getUniformLocation(progKg, 'uCamPos'), eye);
      gl.uniform3fv(gl.getUniformLocation(progKg, 'uSunDir'), sunDir);
      gl.uniform1f(gl.getUniformLocation(progKg, 'uTime'), nowSec);
      gl.uniform1f(gl.getUniformLocation(progKg, 'uNeckProgress'), kgAnim.beam.neckProgress);
      gl.uniform1f(gl.getUniformLocation(progKg, 'uNeckIntensity'), kgAnim.beam.neckIntensity);
      gl.uniform1f(gl.getUniformLocation(progKg, 'uMouthGlow'), kgAnim.beam.mouthGlow);
      gl.uniform1f(gl.getUniformLocation(progKg, 'uBeamPower'), kgAnim.beam.beamPower);
      gl.uniform1f(gl.getUniformLocation(progKg, 'uResidualSpark'), kgAnim.beam.residualSpark);
      gl.uniform1f(gl.getUniformLocation(progKg, 'uHitFlash'), state.fighters.ghidorah.hitFlash);
      gl.uniform3fv(gl.getUniformLocation(progKg, 'uMuzzle0'), kgAnim.muzzles[0].pos);
      gl.uniform3fv(gl.getUniformLocation(progKg, 'uMuzzle1'), kgAnim.muzzles[1].pos);
      gl.uniform3fv(gl.getUniformLocation(progKg, 'uMuzzle2'), kgAnim.muzzles[2].pos);
      gl.bindVertexArray(kgGL.vao);
      gl.drawElements(gl.TRIANGLES, kgGL.count, kgGL.type, 0);

      // 5) Draw Planar Ground Shadows (Stencil-masked so zero double-darkening!)
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.STENCIL_TEST);
      gl.stencilFunc(gl.EQUAL, 0, 0xff);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
      gl.depthMask(false);

      gl.useProgram(progGz);
      gl.uniform1i(gl.getUniformLocation(progGz, 'uShadowPass'), 1);
      gl.bindVertexArray(gzGL.vao);
      gl.drawElements(gl.TRIANGLES, gzGL.count, gzGL.type, 0);

      gl.useProgram(progKg);
      gl.uniform1i(gl.getUniformLocation(progKg, 'uShadowPass'), 1);
      gl.bindVertexArray(kgGL.vao);
      gl.drawElements(gl.TRIANGLES, kgGL.count, kgGL.type, 0);

      gl.disable(gl.STENCIL_TEST);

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

      if (gzAnim.breath.beamPower > 0.01) {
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

      if (kgAnim.beam.beamPower > 0.01) {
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
      state.gameMode = mode === 'test' ? 'test' : 'battle';
      state.paused = false;
      state.aiEnabled = (state.gameMode === 'battle');
      state.cameraMode = 'follow';
      resetMatch(role || state.playerRole);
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
      if (urlMode === 'battle' || urlMode === 'test' || demo) {
        state.gameMode = urlMode === 'test' ? 'test' : 'battle';
        state.aiEnabled = (state.gameMode === 'battle');
      }
      if (qs.get('role') === 'ghidorah') setPlayerRole('ghidorah');
      if (qs.get('ai') === '0') state.aiEnabled = false;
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
      } else if (demo === 'bay') {
        state.aiEnabled = false;
        gzAnim.pos = [15.2, 0, -4.5]; gzAnim.yaw = gzAnim.targetYaw = 0.4;
        gzAnim.triggerAtomicBreath();
        for (let i = 0; i < 42; i++) gzAnim.update(0.03, {}, []);
        kgAnim.pos = [18.5, 1.8, 3.5]; kgAnim.yaw = kgAnim.targetYaw = -2.7;
        kgAnim.wingsSpread = true; kgAnim.wingSpreadBlend = 1.0;
        kgAnim.flight.airborne = true; kgAnim.flight.gliding = true;
        state.cameraMode = 'free';
        cam.target = [16.5, 2.2, -0.5];
        cam.yaw = 1.15; cam.pitch = 0.22; cam.dist = 14.5;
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
      resetMatch,
      triggerPlayerBite,
      triggerPlayerBreath,
      triggerPlayerJumpOrFlap,
      toggleWingsOrEmber: () => {
        if (state.playerRole === 'ghidorah') return kgAnim.toggleWingsSpread();
        return gzAnim.toggleEmberPreview();
      },
      triggerTestKnockdown: (targetKey) => {
        const k = targetKey || (state.playerRole === 'godzilla' ? 'ghidorah' : 'godzilla');
        state.fighters[k].anim.triggerKnockdown(false);
        audio.playCrashCollapse();
      }
    };
  }

  return { createBattleArena };
});
