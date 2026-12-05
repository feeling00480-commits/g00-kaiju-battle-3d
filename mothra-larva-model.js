/**
 * Mothra Larva (摩斯拉幼蟲 — 2003 Tokyo S.O.S. Style)
 * Zero-dependency pure WebGL2 procedural 3D articulated kaiju model.
 * Architecture matches godzilla-model.js & ghidorah-model.js for seamless future arena integration.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MothraLarvaModel = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smoothstep = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };

  const v3 = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0]
    ],
    len: (a) => Math.hypot(a[0], a[1], a[2]),
    norm: (a) => {
      const l = Math.hypot(a[0], a[1], a[2]) || 1;
      return [a[0] / l, a[1] / l, a[2] / l];
    }
  };

  const m4 = {
    identity: () => {
      const o = new Float32Array(16);
      o[0] = o[5] = o[10] = o[15] = 1;
      return o;
    },
    mul: (a, b, out) => {
      const o = out || new Float32Array(16);
      for (let c = 0; c < 4; c++) {
        const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
        o[c * 4 + 0] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
        o[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
        o[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
        o[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
      }
      return o;
    },
    fromTRS: (t, rx, ry, rz, out) => {
      const o = out || new Float32Array(16);
      const cx = Math.cos(rx), sx = Math.sin(rx);
      const cy = Math.cos(ry), sy = Math.sin(ry);
      const cz = Math.cos(rz), sz = Math.sin(rz);
      // R = Ry * Rx * Rz
      o[0] = cy * cz + sy * sx * sz;
      o[1] = cx * sz;
      o[2] = -sy * cz + cy * sx * sz;
      o[3] = 0;
      o[4] = -cy * sz + sy * sx * cz;
      o[5] = cx * cz;
      o[6] = sy * sz + cy * sx * cz;
      o[7] = 0;
      o[8] = sy * cx;
      o[9] = -sx;
      o[10] = cy * cx;
      o[11] = 0;
      o[12] = t[0]; o[13] = t[1]; o[14] = t[2]; o[15] = 1;
      return o;
    },
    invertRigid: (m) => {
      const o = new Float32Array(16);
      o[0] = m[0]; o[1] = m[4]; o[2] = m[8]; o[3] = 0;
      o[4] = m[1]; o[5] = m[5]; o[6] = m[9]; o[7] = 0;
      o[8] = m[2]; o[9] = m[6]; o[10] = m[10]; o[11] = 0;
      const tx = m[12], ty = m[13], tz = m[14];
      o[12] = -(o[0] * tx + o[4] * ty + o[8] * tz);
      o[13] = -(o[1] * tx + o[5] * ty + o[9] * tz);
      o[14] = -(o[2] * tx + o[6] * ty + o[10] * tz);
      o[15] = 1;
      return o;
    },
    transformPoint: (m, p) => [
      m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
      m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
      m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]
    ],
    transformDir: (m, d) => [
      m[0] * d[0] + m[4] * d[1] + m[8] * d[2],
      m[1] * d[0] + m[5] * d[1] + m[9] * d[2],
      m[2] * d[0] + m[6] * d[1] + m[10] * d[2]
    ]
  };

  // Material IDs:
  // 0 = Chestnut-Brown Chitin Body & Head Hood (p1 = smooth continuous socket/crater darkness 0..1, p2 = baked AO & crease shadow)
  // 1 = Reserved (blended smoothly inside MAT.BODY via p1 + per-pixel rest-pos mask to guarantee zero polygon sawtooth edges!)
  // 2 = Glossy Jet-Black Horizontally-Ribbed Mandibles / Silk Spinneret & Rear Tail Stinger Horn
  // 3 = Luminous Sky-Blue Glowing Larva Eyes
  // 4 = Embedded Lower-Flank Warty Tubercles & Curved Cheek Feelers/Palps
  const MAT = {
    BODY: 0,
    SOCKET: 1,
    BLACK_CHITIN: 2,
    EYE_BLUE: 3,
    BUMP_FEELER: 4
  };

  // 16-Bone Articulated Larva Spine Chain (facing +Z, tail toward -Z, belly resting on y = 0)
  const BONE = {
    ROOT: 0,
    MID: 1,        // z = 0.00 (anchor pivot)
    SEG4: 2,       // z = +0.34
    SEG3: 3,       // z = +0.68
    SEG2: 4,       // z = +1.02
    SEG1: 5,       // z = +1.36
    HEAD: 6,       // z = +1.70
    MANDIBLE: 7,   // z = +2.28 (front black silk nozzle / mandibles)
    SEG6: 8,       // z = -0.34
    SEG7: 9,       // z = -0.68
    SEG8: 10,      // z = -1.00
    SEG9: 11,      // z = -1.30
    SEG10: 12,     // z = -1.58
    SEG11: 13,     // z = -1.84
    SEG12: 14,     // z = -2.08
    TAIL_HORN: 15, // z = -2.28
    COUNT: 16
  };

  function createSkeleton() {
    const defs = new Array(BONE.COUNT);
    defs[BONE.ROOT]      = { parent: -1,             pos: [0, 0, 0] };
    defs[BONE.MID]       = { parent: BONE.ROOT,      pos: [0, 0.36, 0.00] };
    // Forward chain (MID -> SEG4 -> SEG3 -> SEG2 -> SEG1 -> HEAD -> MANDIBLE)
    defs[BONE.SEG4]      = { parent: BONE.MID,       pos: [0, 0.06, 0.34] };
    defs[BONE.SEG3]      = { parent: BONE.SEG4,      pos: [0, 0.04, 0.34] };
    defs[BONE.SEG2]      = { parent: BONE.SEG3,      pos: [0, 0.02, 0.34] };
    defs[BONE.SEG1]      = { parent: BONE.SEG2,      pos: [0, 0.00, 0.34] };
    defs[BONE.HEAD]      = { parent: BONE.SEG1,      pos: [0,-0.03, 0.34] };
    defs[BONE.MANDIBLE]  = { parent: BONE.HEAD,      pos: [0,-0.29, 0.58] };
    // Rearward chain (MID -> SEG6 -> SEG7 -> SEG8 -> SEG9 -> SEG10 -> SEG11 -> SEG12 -> TAIL_HORN)
    defs[BONE.SEG6]      = { parent: BONE.MID,       pos: [0,-0.03,-0.34] };
    defs[BONE.SEG7]      = { parent: BONE.SEG6,      pos: [0,-0.04,-0.34] };
    defs[BONE.SEG8]      = { parent: BONE.SEG7,      pos: [0,-0.03,-0.32] };
    defs[BONE.SEG9]      = { parent: BONE.SEG8,      pos: [0,-0.04,-0.30] };
    defs[BONE.SEG10]     = { parent: BONE.SEG9,      pos: [0,-0.03,-0.28] };
    defs[BONE.SEG11]     = { parent: BONE.SEG10,     pos: [0,-0.03,-0.26] };
    defs[BONE.SEG12]     = { parent: BONE.SEG11,     pos: [0,-0.03,-0.24] };
    defs[BONE.TAIL_HORN] = { parent: BONE.SEG12,     pos: [0, 0.01,-0.20] };

    const bindWorld = new Array(BONE.COUNT);
    const invBind = new Array(BONE.COUNT);
    const worldPos = new Array(BONE.COUNT);
    for (let i = 0; i < BONE.COUNT; i++) {
      const local = m4.fromTRS(defs[i].pos, 0, 0, 0);
      bindWorld[i] = defs[i].parent >= 0 ? m4.mul(bindWorld[defs[i].parent], local) : local;
      invBind[i] = m4.invertRigid(bindWorld[i]);
      worldPos[i] = [bindWorld[i][12], bindWorld[i][13], bindWorld[i][14]];
    }
    return { defs, bindWorld, invBind, worldPos };
  }

  // Smooth linear skinning along the ordered Z spine chain
  const ORDERED_CHAIN = [
    { id: BONE.TAIL_HORN, z: -2.28 },
    { id: BONE.SEG12,     z: -2.08 },
    { id: BONE.SEG11,     z: -1.84 },
    { id: BONE.SEG10,     z: -1.58 },
    { id: BONE.SEG9,      z: -1.30 },
    { id: BONE.SEG8,      z: -1.00 },
    { id: BONE.SEG7,      z: -0.68 },
    { id: BONE.SEG6,      z: -0.34 },
    { id: BONE.MID,       z:  0.00 },
    { id: BONE.SEG4,      z:  0.34 },
    { id: BONE.SEG3,      z:  0.68 },
    { id: BONE.SEG2,      z:  1.02 },
    { id: BONE.SEG1,      z:  1.36 },
    { id: BONE.HEAD,      z:  1.70 }
  ];

  function weightsForZ(z) {
    if (z <= ORDERED_CHAIN[0].z) return { j: [ORDERED_CHAIN[0].id, 0, 0, 0], w: [1, 0, 0, 0] };
    const last = ORDERED_CHAIN.length - 1;
    if (z >= ORDERED_CHAIN[last].z) return { j: [ORDERED_CHAIN[last].id, 0, 0, 0], w: [1, 0, 0, 0] };
    for (let i = 0; i < last; i++) {
      const a = ORDERED_CHAIN[i], b = ORDERED_CHAIN[i + 1];
      if (z >= a.z && z <= b.z) {
        const t = smoothstep(a.z, b.z, z);
        return { j: [a.id, b.id, 0, 0], w: [1 - t, t, 0, 0] };
      }
    }
    return { j: [BONE.MID, 0, 0, 0], w: [1, 0, 0, 0] };
  }

  // 13 plump rounded body segments from head rear edge (+1.46) to tail tip (-2.24)
  // Longer plump segments in front, gradually tighter & more slender toward the tail (exact Reference Image 1!)
  const SEG_BOUNDS = [
    1.46, 1.13, 0.80, 0.47, 0.15, -0.16, -0.46, -0.75, -1.03, -1.29, -1.53, -1.76, -1.98, -2.20
  ];
  // Per-segment height & width envelope matching the user's red scalloped curve & pronounced rear taper!
  const SEG_H = [0.95, 0.94, 0.92, 0.86, 0.77, 0.68, 0.59, 0.52, 0.45, 0.39, 0.33, 0.26, 0.19];
  const SEG_W = [0.56, 0.56, 0.54, 0.50, 0.45, 0.40, 0.35, 0.31, 0.27, 0.23, 0.195, 0.16, 0.125];

  function bodyProfile(z) {
    // Head capsule & snout region: z in [1.46, 2.27]
    if (z >= 1.46) {
      const hu = clamp((z - 1.46) / 0.81, 0, 1); // 0 = rear hood edge, 1 = snout tip
      // Smooth rounded domed head crest flowing naturally above Segment 1
      const dome = Math.pow(1.0 - hu, 0.50);
      const snoutPinch = smoothstep(0.66, 0.96, hu);
      const tipClose = smoothstep(0.92, 1.0, hu);
      let topH = lerp(0.95 * (0.26 + 0.74 * dome), 0.23, snoutPinch * 0.72) + 0.025 * Math.sin(hu * Math.PI);
      let halfW = lerp(0.55 * (0.28 + 0.72 * Math.pow(1.0 - hu, 0.48)), 0.155, snoutPinch * 0.76);
      const collarLip = Math.exp(-Math.pow((z - 1.49) / 0.045, 2)) * 0.012;
      const snoutRings = snoutPinch * (1.0 - tipClose) * Math.sin(hu * 56.0) * 0.012;
      const tipScale = lerp(1.0, 0.36, tipClose);
      topH = (topH + collarLip + snoutRings) * tipScale;
      halfW = (halfW + collarLip * 0.6 + snoutRings) * tipScale;
      return {
        halfW: Math.max(0.035, halfW),
        topH: Math.max(0.055, topH),
        baseY: 0.025 + 0.035 * snoutPinch + 0.03 * tipClose,
        creaseAO: 1.0 - 0.62 * Math.exp(-Math.pow((z - 1.46) / 0.034, 2)),
        segIndex: -1,
        segU: hu
      };
    }

    // Segmented caterpillar trunk: 13 distinctly rounded scalloped rings with clear stepped front-to-back taper!
    const segCount = SEG_BOUNDS.length - 1;
    let segIdx = 0;
    let segU = 0.5;
    for (let i = 0; i < segCount; i++) {
      if (z <= SEG_BOUNDS[i] && z >= SEG_BOUNDS[i + 1]) {
        segIdx = i;
        segU = clamp((SEG_BOUNDS[i] - z) / (SEG_BOUNDS[i] - SEG_BOUNDS[i + 1]), 0, 1);
        break;
      }
    }
    if (z < SEG_BOUNDS[segCount]) {
      segIdx = segCount - 1;
      segU = 1.0;
    }

    const uTail = segIdx / (segCount - 1);

    // Keep each segment's crown height uniform across its rounded dome, blending step transitions right inside the dark crease!
    const prevH = segIdx > 0 ? SEG_H[segIdx - 1] : SEG_H[0];
    const currH = SEG_H[segIdx];
    const nextH = segIdx < segCount - 1 ? SEG_H[segIdx + 1] : SEG_H[segCount - 1] * 0.72;

    const prevW = segIdx > 0 ? SEG_W[segIdx - 1] : SEG_W[0];
    const currW = SEG_W[segIdx];
    const nextW = segIdx < segCount - 1 ? SEG_W[segIdx + 1] : SEG_W[segCount - 1] * 0.72;

    // Smooth step transition ONLY within the outer 14% crease zones so each segment dome stays symmetrically round!
    let envH = currH;
    let envW = currW;
    if (segU < 0.14) {
      const t = smoothstep(0.0, 0.14, segU);
      envH = lerp(0.5 * (prevH + currH), currH, t);
      envW = lerp(0.5 * (prevW + currW), currW, t);
    } else if (segU > 0.86) {
      const t = smoothstep(0.86, 1.0, segU);
      envH = lerp(currH, 0.5 * (currH + nextH), t);
      envW = lerp(currW, 0.5 * (currW + nextW), t);
    }

    // Rounder semicircular scalloped arch per segment (sin^0.68 -> plush rounded bumps instead of flat cylinders!)
    const s = Math.sin(segU * Math.PI);
    const pillow = Math.pow(Math.max(0.0001, s), 0.68);
    const grooveDepthH = lerp(0.205, 0.150, uTail);
    const grooveDepthW = lerp(0.175, 0.130, uTail);
    const segScaleH = (1.0 - grooveDepthH) + grooveDepthH * pillow;
    const segScaleW = (1.0 - grooveDepthW) + grooveDepthW * pillow;

    // Deep dark-chocolate shadow bands inside every inter-segmental crease
    const creaseAO = lerp(0.07, 1.0, smoothstep(0.04, 0.46, s));

    // Smooth rounded rear tail end
    const tailRound = z < -2.10 ? Math.sqrt(Math.max(0.06, 1.0 - Math.pow((-2.10 - z) / 0.14, 2))) : 1.0;

    return {
      halfW: Math.max(0.035, envW * segScaleW * tailRound),
      topH: Math.max(0.055, envH * segScaleH * tailRound),
      baseY: 0.01 + 0.024 * (1.0 - pillow),
      creaseAO,
      segIndex: segIdx,
      segU
    };
  }

  // Exact analytical cross-section point on the larva trunk (C1-smooth across cosT = 0, ZERO horizontal seam!)
  function evalCrossSection(prof, th, isTrunk) {
    const sinT = Math.sin(th);
    const cosT = Math.cos(th);
    // Smooth continuous dome-to-flat-belly mapping: yNorm in [0, 1], xScale continuous at cosT = 0!
    let yNorm;
    let xScale;
    if (cosT >= 0) {
      yNorm = 0.44 + 0.56 * Math.pow(cosT, 0.92);
      xScale = 1.0 + 0.025 * Math.sin(cosT * Math.PI);
    } else {
      const b = -cosT;
      yNorm = 0.44 * (1.0 - Math.pow(b, 1.18));
      xScale = 1.0 - 0.12 * b * b;
    }
    const x = sinT * prof.halfW * xScale;
    const y = prof.baseY + yNorm * prof.topH;
    return { x, y, yNorm, sinT, cosT };
  }

  function buildMothraLarvaGeometry(opts) {
    const lowPoly = !!(opts && opts.lowPoly);
    const skeleton = createSkeleton();

    const pos = [];
    const nrm = [];
    const mat = [];
    const jnt = [];
    const wgt = [];
    const idx = [];

    const addVert = (p, n, mId, p1, p2, j, w) => {
      const vi = pos.length / 3;
      pos.push(p[0], p[1], p[2]);
      nrm.push(n[0], n[1], n[2]);
      mat.push(mId, p1, p2);
      jnt.push(j[0], j[1], j[2], j[3]);
      wgt.push(w[0], w[1], w[2], w[3]);
      return vi;
    };

    const addEllipsoid = (center, radii, rotEuler, segU, segV, mId, p1, p2Fn, bindJ, bindW) => {
      const base = pos.length / 3;
      const rotM = m4.fromTRS([0, 0, 0], rotEuler[0], rotEuler[1], rotEuler[2]);
      for (let iv = 0; iv <= segV; iv++) {
        const v = iv / segV;
        const phi = v * Math.PI;
        const sp = Math.sin(phi), cp = Math.cos(phi);
        for (let iu = 0; iu <= segU; iu++) {
          const u = iu / segU;
          const th = u * Math.PI * 2;
          const lx = Math.cos(th) * sp * radii[0];
          const ly = cp * radii[1];
          const lz = Math.sin(th) * sp * radii[2];
          const wp = v3.add(center, m4.transformDir(rotM, [lx, ly, lz]));
          const ln = v3.norm([
            Math.cos(th) * sp / Math.max(0.001, radii[0]),
            cp / Math.max(0.001, radii[1]),
            Math.sin(th) * sp / Math.max(0.001, radii[2])
          ]);
          const wn = v3.norm(m4.transformDir(rotM, ln));
          const p2 = typeof p2Fn === 'function' ? p2Fn(u, v, wp) : p2Fn;
          addVert(wp, wn, mId, p1, p2, bindJ, bindW);
        }
      }
      const stride = segU + 1;
      for (let iv = 0; iv < segV; iv++) {
        for (let iu = 0; iu < segU; iu++) {
          const a = base + iv * stride + iu;
          const b = a + 1;
          const c = a + stride;
          const d = c + 1;
          idx.push(a, b, c, b, d, c);
        }
      }
    };

    const addCurvedTube = (pts, radii, radialSegs, mId, p1Fn, p2Fn, bindJ, bindW, ribAmp = 0) => {
      const base = pos.length / 3;
      const rings = pts.length;
      for (let i = 0; i < rings; i++) {
        const u = i / (rings - 1);
        const p = pts[i];
        const prev = pts[Math.max(0, i - 1)];
        const next = pts[Math.min(rings - 1, i + 1)];
        const tang = v3.norm(v3.sub(next, prev));
        const refUp = Math.abs(tang[1]) > 0.92 ? [0, 0, 1] : [0, 1, 0];
        const right = v3.norm(v3.cross(refUp, tang));
        const up = v3.norm(v3.cross(tang, right));
        const r = radii[i] * (1.0 + ribAmp * Math.sin(u * Math.PI * 14.0));
        for (let s = 0; s <= radialSegs; s++) {
          const th = (s / radialSegs) * Math.PI * 2;
          const ct = Math.cos(th), st = Math.sin(th);
          const dir = v3.add(v3.scale(right, ct), v3.scale(up, st));
          const wp = v3.add(p, v3.scale(dir, r));
          const p1 = typeof p1Fn === 'function' ? p1Fn(u, s / radialSegs) : p1Fn;
          const p2 = typeof p2Fn === 'function' ? p2Fn(u, s / radialSegs) : p2Fn;
          addVert(wp, dir, mId, p1, p2, bindJ, bindW);
        }
      }
      const stride = radialSegs + 1;
      for (let i = 0; i < rings - 1; i++) {
        for (let s = 0; s < radialSegs; s++) {
          const a = base + i * stride + s;
          const b = a + 1;
          const c = a + stride;
          const d = c + 1;
          idx.push(a, c, b, b, c, d);
        }
      }
    };

    // =========================================================================
    // 1. HIGH-RESOLUTION SCULPTED BODY & HEAD CAPSULE LOFT
    //    Uses continuous MAT.BODY + smooth p1 (socket/crater darkness) so every
    //    oval forehead crater and almond eye socket is 100% silky-smooth!
    // =========================================================================
    const zSamples = [];
    const headSteps = lowPoly ? 32 : 60;
    for (let i = 0; i <= headSteps; i++) {
      zSamples.push(lerp(2.27, 1.46, i / headSteps));
    }
    for (let seg = 0; seg < SEG_BOUNDS.length - 1; seg++) {
      const z0 = SEG_BOUNDS[seg], z1 = SEG_BOUNDS[seg + 1];
      const sub = lowPoly ? 7 : 11;
      for (let k = 1; k <= sub; k++) {
        const lin = k / sub;
        const warped = lin - 0.08 * Math.sin(lin * Math.PI * 2);
        zSamples.push(lerp(z0, z1, clamp(warped, 0, 1)));
      }
    }

    const radSegs = lowPoly ? 34 : 64;
    const bodyBase = pos.length / 3;
    const ringsCount = zSamples.length;
    const ringPts = [];

    for (let ri = 0; ri < ringsCount; ri++) {
      const z = zSamples[ri];
      const prof = bodyProfile(z);
      const sw = weightsForZ(z);
      const row = [];
      const isTrunk = z <= 1.38;

      for (let si = 0; si <= radSegs; si++) {
        const th = (si / radSegs) * Math.PI * 2;
        const cs = evalCrossSection(prof, th, isTrunk);
        let x = cs.x;
        let y = cs.y;
        const yNorm = cs.yNorm;
        const sinT = cs.sinT;
        const cosT = cs.cosT;
        let localZ = z;
        const mId = MAT.BODY; // Continuous material across entire head & body -> ZERO jagged sawtooth edges!
        let p1 = 0.0;         // Continuous smooth socket/crater darkness [0..1]
        let p2 = prof.creaseAO;

        // ---------------- SCULPT HEAD HOOD ANATOMY (z > 1.38) ----------------
        if (!isTrunk) {
          // A) Diagonal Sweeping Rear Cheek Flange (Image 1: sleek & flush on top, sweeping down-forward behind cheek!)
          const collarZ = 1.48 + (1.0 - clamp(yNorm, 0, 1)) * 0.25;
          const dCollar = z - collarZ;
          if (Math.abs(dCollar) < 0.11 && cosT > -0.70) {
            const topFade = 1.0 - 0.65 * smoothstep(0.55, 1.0, cosT);
            const ridge = Math.exp(-Math.pow((dCollar - 0.025) / 0.038, 2)) * 0.024 * topFade;
            const trough = Math.exp(-Math.pow((dCollar + 0.032) / 0.032, 2)) * 0.032;
            const dOut = ridge - trough;
            x += sinT * dOut;
            y += Math.max(0, cosT) * dOut * 0.40;
            p2 = Math.min(p2, 1.0 - trough * 16.0);
          }

          // B) ICONIC TRIPLE FOREHEAD OCELLI CRATERS (Image 2: 1 large smooth center oval + 2 flanking smooth ovals!)
          if (cosT > 0.20) {
            const dC = Math.hypot(x / 0.145, (z - 1.84) / 0.120);
            const dS = Math.hypot((Math.abs(x) - 0.235) / 0.092, (z - 1.90) / 0.086);
            const pitC = 1.0 - smoothstep(0.18, 1.02, dC);
            const pitS = 1.0 - smoothstep(0.18, 1.02, dS);
            const pit = Math.max(pitC, pitS);
            const rimC = Math.exp(-Math.pow((dC - 1.08) / 0.24, 2)) * 0.018;
            const rimS = Math.exp(-Math.pow((dS - 1.08) / 0.26, 2)) * 0.013;
            const indent = pit * 0.044 - (rimC + rimS);
            x -= sinT * indent * 0.35;
            y -= Math.max(0.25, cosT) * indent;
            p1 = Math.max(p1, smoothstep(0.05, 0.85, pit));
            p2 = Math.min(p2, lerp(1.0, 0.32, pit));
          }

          // C) SMOOTH ALMOND-SHAPED RECESSED EYE SOCKETS + CONCENTRIC CHEEK FOLDS (Image 1 & Image 2)
          const ax = Math.abs(x);
          const eU = (z - 1.94) * 0.86 + (y - 0.365) * 0.50;
          const eV = -(z - 1.94) * 0.50 + (y - 0.365) * 0.86;
          const eyeDist = Math.hypot(eU / 0.155, eV / 0.125);
          if (ax > 0.10 && z > 1.62 && z < 2.18 && y > 0.08 && y < 0.72) {
            const socketPit = 1.0 - smoothstep(0.20, 1.04, eyeDist);
            const ring1 = Math.exp(-Math.pow((eyeDist - 1.18) / 0.24, 2)) * 0.028;
            const ring2 = Math.exp(-Math.pow((eyeDist - 1.68) / 0.25, 2)) * 0.022;
            const ring3 = Math.exp(-Math.pow((eyeDist - 2.16) / 0.25, 2)) * 0.016;
            const foldGroove = Math.exp(-Math.pow((eyeDist - 1.44) / 0.13, 2)) * 0.018
                             + Math.exp(-Math.pow((eyeDist - 1.92) / 0.13, 2)) * 0.015;
            const disp = -socketPit * 0.064 + ring1 + ring2 + ring3 - foldGroove;
            x += Math.sign(x) * disp * 0.85;
            y += (eV / Math.max(0.12, eyeDist)) * (ring1 * 0.25);
            p1 = Math.max(p1, smoothstep(0.04, 0.80, socketPit));
            p2 = Math.min(p2, lerp(1.0, 0.24, socketPit));
            p2 = Math.min(p2, 1.0 - foldGroove * 22.0);
          }

          // D) Forehead Vertical-Wrinkle Brow Bridge between the two eyes (Image 2)
          if (z > 1.92 && z < 2.16 && ax < 0.16 && y > 0.26) {
            const browEnv = smoothstep(1.92, 2.02, z) * (1.0 - smoothstep(2.08, 2.16, z));
            const browFold = Math.sin(x * 46.0) * 0.007 * browEnv;
            y += browFold;
            p2 = Math.min(p2, 1.0 - Math.max(0, -Math.sin(x * 46.0)) * 0.18 * browEnv);
          }

          // E) Ringed Snout Collar right behind black mandibles (z = 2.06..2.26)
          if (z > 2.05) {
            const snU = clamp((z - 2.05) / 0.21, 0, 1);
            const snCrease = Math.sin(snU * Math.PI * 7.0) * (1.0 - smoothstep(0.82, 1.0, snU));
            x *= (1.0 + 0.04 * snCrease);
            y += 0.010 * snCrease;
            p2 = Math.min(p2, 0.76 + 0.24 * (0.5 + 0.5 * snCrease));
          }
        } else {
          // Ventral belly AO darkening
          if (cosT < -0.35) {
            p2 *= lerp(1.0, 0.55, smoothstep(-0.35, -0.95, cosT));
          }
        }

        y = Math.max(0.005, y);
        const vi = addVert([x, y, localZ], [sinT, cosT, 0], mId, clamp(p1, 0, 1), clamp(p2, 0.08, 1.0), sw.j, sw.w);
        row.push({ vi, p: [x, y, localZ] });
      }
      ringPts.push(row);
    }

    const stride = radSegs + 1;
    for (let ri = 0; ri < ringsCount - 1; ri++) {
      for (let si = 0; si < radSegs; si++) {
        const a = bodyBase + ri * stride + si;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    }

    // Recompute smooth analytical normals for the entire loft
    for (let ri = 0; ri < ringsCount; ri++) {
      const rPrev = Math.max(0, ri - 1);
      const rNext = Math.min(ringsCount - 1, ri + 1);
      for (let si = 0; si <= radSegs; si++) {
        const sPrev = (si - 1 + radSegs) % radSegs;
        const sNext = (si + 1) % radSegs;
        const pL = ringPts[ri][sPrev].p;
        const pR = ringPts[ri][sNext].p;
        const pF = ringPts[rPrev][si].p;
        const pB = ringPts[rNext][si].p;
        const tS = v3.sub(pR, pL);
        const tZ = v3.sub(pB, pF);
        let nn = v3.cross(tS, tZ);
        if (v3.len(nn) < 1e-6) nn = [0, 1, 0];
        else nn = v3.norm(nn);
        const vi = ringPts[ri][si].vi;
        nrm[vi * 3 + 0] = nn[0];
        nrm[vi * 3 + 1] = nn[1];
        nrm[vi * 3 + 2] = nn[2];
      }
    }

    // =========================================================================
    // 2. LUMINOUS SKY-BLUE EYES (Crisp bright blue gem seated in the dark socket center!)
    // =========================================================================
    const headJ = [BONE.HEAD, 0, 0, 0], headW = [1, 0, 0, 0];
    for (const side of [1, -1]) {
      addEllipsoid(
        [side * 0.334, 0.362, 1.946],
        [0.044, 0.048, 0.046],
        [0.08, side * 0.38, 0],
        18, 14,
        MAT.EYE_BLUE, 0.5, 1.0,
        headJ, headW
      );
    }

    // =========================================================================
    // 3. GLOSSY JET-BLACK HORIZONTALLY-RIBBED MANDIBLES & SILK SPINNERET
    //    (Tucked seamlessly into the ringed brown snout tip at z = 2.20..2.38!)
    // =========================================================================
    const mandJ = [BONE.MANDIBLE, BONE.HEAD, 0, 0], mandW = [0.85, 0.15, 0, 0];
    for (const side of [1, -1]) {
      addEllipsoid(
        [side * 0.044, 0.125, 2.275],
        [0.064, 0.082, 0.118],
        [0.14, -side * 0.14, 0],
        20, 16,
        MAT.BLACK_CHITIN, 1.0, (u, v) => 0.82 + 0.18 * Math.sin(v * Math.PI * 14.0),
        mandJ, mandW
      );
    }
    // Lower black labrum / spinneret lip bridging the base cleanly
    addEllipsoid(
      [0, 0.110, 2.295],
      [0.058, 0.054, 0.095],
      [0.08, 0, 0],
      14, 10,
      MAT.BLACK_CHITIN, 0.8, 0.88,
      mandJ, mandW
    );

    // =========================================================================
    // 4. 4 CURVED FLESHY CHEEK FEELERS / PALPS (Exact Image 2 Detail!)
    // =========================================================================
    for (const side of [1, -1]) {
      // Outer curved cheek feeler (curving gracefully outward & slightly forward-up at tip)
      const outerPts = [
        [side * 0.145, 0.115, 2.11],
        [side * 0.225, 0.095, 2.17],
        [side * 0.305, 0.088, 2.23],
        [side * 0.365, 0.105, 2.28]
      ];
      addCurvedTube(outerPts, [0.044, 0.034, 0.023, 0.010], 10, MAT.BUMP_FEELER, 0.1, 0.85, headJ, headW, 0.05);

      // Inner shorter palp tucked alongside black mandible
      const innerPts = [
        [side * 0.095, 0.085, 2.14],
        [side * 0.148, 0.072, 2.21],
        [side * 0.188, 0.070, 2.27]
      ];
      addCurvedTube(innerPts, [0.032, 0.022, 0.011], 8, MAT.BUMP_FEELER, 0.1, 0.80, headJ, headW, 0.04);
    }

    // =========================================================================
    // 5. EMBEDDED LOWER-FLANK SENSORY WARTY TUBERCLES (100% ON THE SKIN — ZERO FLOATING!)
    //    Uses the exact analytical evalCrossSection(bProf, th, true) surface equation!
    // =========================================================================
    let seed = 1949;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let seg = 0; seg < 10; seg++) {
      const zMid = 0.5 * (SEG_BOUNDS[seg] + SEG_BOUNDS[seg + 1]);
      const zSpan = (SEG_BOUNDS[seg] - SEG_BOUNDS[seg + 1]) * 0.44;
      const bumpsPerSide = seg < 6 ? 4 : 3;
      for (const side of [1, -1]) {
        for (let b = 0; b < bumpsPerSide; b++) {
          const bz = zMid + (rand() - 0.5) * zSpan;
          const bProf = bodyProfile(bz);
          const sw = weightsForZ(bz);
          // Pick cross-section angle strictly along the lower side flank (cosT in [-0.62, -0.05])
          const cosT = -(0.06 + rand() * 0.54);
          const sinT = side * Math.sqrt(Math.max(0.01, 1.0 - cosT * cosT));
          const th = Math.atan2(sinT, cosT);
          const surf = evalCrossSection(bProf, th, true);
          // Sink bump center 4% INSIDE the surface so every wart emerges seamlessly from the skin!
          const bx = surf.x * 0.965;
          const by = Math.max(0.035, surf.y);
          const br = (0.018 + rand() * 0.012) * clamp(bProf.halfW / 0.54, 0.55, 1.02);
          addEllipsoid(
            [bx, by, bz],
            [br * 1.10, br * 0.92, br * 0.92],
            [0, 0, 0],
            lowPoly ? 5 : 8, lowPoly ? 4 : 6,
            MAT.BUMP_FEELER, 0.5, bProf.creaseAO * 0.95,
            sw.j, sw.w
          );
        }
      }
    }

    // =========================================================================
    // 6. UPWARD-ANGLED GLOSSY CHARCOAL-BLACK TAIL STINGER HORN (Joined cleanly onto slender tail tip!)
    // =========================================================================
    const tailJ = [BONE.TAIL_HORN, BONE.SEG12, 0, 0], tailW = [0.85, 0.15, 0, 0];
    const hornPts = [
      [0, 0.115, -2.14],
      [0, 0.165, -2.24],
      [0, 0.235, -2.35],
      [0, 0.305, -2.45],
      [0, 0.360, -2.52]
    ];
    addCurvedTube(hornPts, [0.054, 0.042, 0.031, 0.019, 0.007], 12, MAT.BLACK_CHITIN, 0.5, 0.85, tailJ, tailW, 0.07);
    // Tiny dark lower anal lobe beneath tail stinger
    addEllipsoid(
      [0, 0.064, -2.22],
      [0.045, 0.038, 0.082],
      [-0.18, 0, 0],
      10, 8,
      MAT.BLACK_CHITIN, 0.4, 0.72,
      tailJ, tailW
    );

    const mesh = {
      positions: new Float32Array(pos),
      normals: new Float32Array(nrm),
      matData: new Float32Array(mat),
      joints: new Float32Array(jnt),
      weights: new Float32Array(wgt),
      indices: new Uint32Array(idx)
    };

    return { skeleton, mesh };
  }

  // ======================== 16-Bone Articulated Combat Mothra Larva Animator ========================
  class MothraLarvaAnimator {
    constructor(skeleton) {
      this.skeleton = skeleton;
      this.worldMatrices = Array.from({ length: BONE.COUNT }, () => m4.identity());
      this.skinMatrices = new Float32Array(BONE.COUNT * 16);
      this.worldScale = 1.0;
      this.pos = [0, 0, 0];
      this.yaw = 0;
      this.targetYaw = 0;
      this.groundY = 0;
      this.waterDepth = 0;
      this.aimPitch = 0;
      this.time = 0;
      this.crawlPhase = 0;
      this.mode = 'idle'; // Legacy standalone preview mode ('idle' | 'crawl' | 'rear' | 'silk')
      this.rearBlend = 0;
      this.silkPower = 0;
      this.muzzleWorldPos = [0, 0.13, 2.38];
      this.muzzleWorldDir = [0, 0.08, 1];

      // Full Battle Arena Combat Moveset:
      // LMB: 猛力衝撞 (Forward Headbutt Ram)
      this.ram = { active: false, timer: 0, duration: 0.88, cooldown: 1.05, cooldownLeft: 0, hitEmitted: false, recoil: 0 };
      // RMB: 快速連發吐絲 (Ultra-snappy rapid-fire silk jet -> +20% 受困值 & random 3-5s cocoon!)
      this.silk = {
        state: 'idle', timer: 0, chargeDuration: 0.06, fireDuration: 0.34, coolDuration: 0.06,
        cooldown: 0.30, cooldownLeft: 0, beamPower: 0, hitApplied: false,
        muzzleWorldPos: [0, 0.25, 2.38], beamDirWorld: [0, 0.08, 1]
      };
      // E: 白絲護甲 (Sprays white silk over own body -> +30% DEF for 10 seconds!)
      this.silkArmor = { active: false, timer: 0, duration: 0.68, buffTimer: 0, buffDuration: 10.0, cooldown: 14.0, cooldownLeft: 0, glow: 0 };
      // Q: 蜘蛛網彈 (Launches spinning spiderweb projectile -> 50% Slow for 5s!)
      this.webShot = { active: false, timer: 0, duration: 0.56, cooldown: 7.5, cooldownLeft: 0, fired: false };
      // F ★ 聖蛾降臨援護 (Summon Allied Mothra Imago: HP 200, 20s duration, hard-to-fill Ultimate Energy 0..100%)
      this.summonUlt = { ultEnergy: 0, maxUltEnergy: 100 };
      // Space: 壓縮彈跳 (Body compresses tightly like a spring, then launches forward & upward!)
      this.jump = { state: 'idle', coilTimer: 0, coilDuration: 0.24, airborne: false, velY: 0, velFwd: 0, cooldown: 1.15, cooldownLeft: 0, compression: 0 };
      // V: 幼蟲鳴叫 (Skyward Chirp / Roar)
      this.roar = { active: false, timer: 0, duration: 2.05 };
      // Shared Status States (Knockdown, Liquid Nitrogen Freeze, Ghidorah Gravity Lift, Flinch, Launch Knockback)
      this.down = { active: false, fatal: false, timer: 0, duration: 2.8 };
      this.flinch = { active: false, timer: 0, duration: 0.34, intensity: 0 };
      this.freeze = { active: false, timer: 0, duration: 0, level: 0, immuneTimer: 0, dmgAccum: 0 };
      this.gravLift = { active: false, timer: 0, duration: 0, slamFall: false, velY: 0 };
      this.launchVel = [0, 0, 0];
      this.lastCombatEvents = { ramHits: [], webShots: [], slams: [], stomps: [] };

      this.update(0.016);
    }

    setMode(m) {
      this.mode = m || 'idle';
    }

    addUltEnergy(amount) {
      if (!this.summonUlt) return;
      this.summonUlt.ultEnergy = clamp(this.summonUlt.ultEnergy + amount, 0, this.summonUlt.maxUltEnergy);
    }

    revive() {
      this.down.active = false; this.down.fatal = false; this.down.timer = 0;
      this.flinch.active = false; this.flinch.timer = 0; this.flinch.intensity = 0;
      this.freeze.active = false; this.freeze.timer = 0; this.freeze.level = 0; this.freeze.immuneTimer = 0; this.freeze.dmgAccum = 0;
      this.gravLift.active = false; this.gravLift.slamFall = false; this.gravLift.timer = 0; this.gravLift.velY = 0;
      this.ram.active = false; this.ram.timer = 0; this.ram.cooldownLeft = 0; this.ram.hitEmitted = false; this.ram.recoil = 0;
      this.silk.state = 'idle'; this.silk.timer = 0; this.silk.cooldownLeft = 0; this.silk.beamPower = 0; this.silk.hitApplied = false;
      this.silkArmor.active = false; this.silkArmor.timer = 0; this.silkArmor.buffTimer = 0; this.silkArmor.cooldownLeft = 0; this.silkArmor.glow = 0;
      this.webShot.active = false; this.webShot.timer = 0; this.webShot.cooldownLeft = 0; this.webShot.fired = false;
      this.summonUlt.ultEnergy = 0;
      this.jump.state = 'idle'; this.jump.coilTimer = 0; this.jump.airborne = false; this.jump.velY = 0; this.jump.velFwd = 0; this.jump.cooldownLeft = 0; this.jump.compression = 0;
      this.roar.active = false; this.roar.timer = 0;
      this.launchVel = [0, 0, 0];
      this.pos[1] = this.groundY || 0;
    }

    isBusy() {
      return this.down.active || this.freeze.active || this.gravLift.active;
    }

    triggerRoar() {
      if (this.isBusy() || this.roar.active) return false;
      this.ram.active = false;
      this.silk.state = 'idle'; this.silk.beamPower = 0;
      this.silkArmor.active = false;
      this.webShot.active = false;
      this.roar.active = true;
      this.roar.timer = 0;
      return true;
    }

    triggerRam() {
      if (this.isBusy() || this.ram.active || this.ram.cooldownLeft > 0 || this.silk.state !== 'idle' || this.silkArmor.active || this.webShot.active || this.jump.state === 'coil') return false;
      this.roar.active = false;
      this.ram.active = true;
      this.ram.timer = 0;
      this.ram.hitEmitted = false;
      this.ram.recoil = 0;
      this.ram.cooldownLeft = this.ram.cooldown;
      return true;
    }

    triggerSilk() {
      if (this.isBusy() || this.silk.state !== 'idle' || this.silk.cooldownLeft > 0 || this.ram.active || this.silkArmor.active || this.webShot.active || this.jump.state === 'coil') return false;
      this.roar.active = false;
      this.silk.state = 'charging';
      this.silk.timer = 0;
      this.silk.hitApplied = false;
      return true;
    }

    triggerSilkArmor() {
      if (this.isBusy() || this.silkArmor.active || this.silkArmor.cooldownLeft > 0 || this.ram.active || this.silk.state !== 'idle' || this.webShot.active) return false;
      this.roar.active = false;
      this.silkArmor.active = true;
      this.silkArmor.timer = 0;
      this.silkArmor.buffTimer = this.silkArmor.buffDuration;
      this.silkArmor.cooldownLeft = this.silkArmor.cooldown;
      return true;
    }

    triggerWebShot() {
      if (this.isBusy() || this.webShot.active || this.webShot.cooldownLeft > 0 || this.ram.active || this.silk.state !== 'idle' || this.silkArmor.active) return false;
      this.roar.active = false;
      this.webShot.active = true;
      this.webShot.timer = 0;
      this.webShot.fired = false;
      this.webShot.cooldownLeft = this.webShot.cooldown;
      return true;
    }

    triggerJump() {
      if (this.isBusy() || this.jump.state !== 'idle' || this.jump.airborne || this.jump.cooldownLeft > 0 || this.ram.active || this.silkArmor.active) return false;
      this.roar.active = false;
      this.silk.state = 'idle'; this.silk.beamPower = 0;
      this.webShot.active = false;
      // Phase 1: Compress body tightly like a coiled caterpillar spring!
      this.jump.state = 'coil';
      this.jump.coilTimer = 0;
      this.jump.cooldownLeft = this.jump.cooldown;
      return true;
    }

    triggerFlinch(intensity) {
      if (this.down.active || this.freeze.active) return;
      this.flinch.active = true;
      this.flinch.timer = 0;
      this.flinch.intensity = clamp(intensity || 0.7, 0.3, 1.0);
    }

    triggerKnockdown(fatal) {
      if (this.down.active && this.down.fatal) return;
      this.down.active = true;
      this.down.fatal = !!fatal;
      this.down.timer = 0;
      this.ram.active = false;
      this.silk.state = 'idle'; this.silk.beamPower = 0;
      this.silkArmor.active = false;
      this.webShot.active = false;
      this.roar.active = false;
      this.jump.state = 'idle';
      this.gravLift.active = false;
    }

    triggerFreeze(sec) {
      if (this.down.active && this.down.fatal) return false;
      if (this.freeze.active || this.freeze.immuneTimer > 0) return false;
      this.freeze.active = true;
      this.freeze.duration = sec || 3.2;
      this.freeze.timer = this.freeze.duration;
      this.freeze.dmgAccum = 0;
      this.ram.active = false;
      this.silk.state = 'idle'; this.silk.beamPower = 0;
      return true;
    }

    breakFreeze() {
      this.freeze.active = false;
      this.freeze.timer = 0;
      this.freeze.immuneTimer = 2.5;
      this.freeze.dmgAccum = 0;
    }

    triggerGravitySuspension(dur) {
      if (this.down.active && this.down.fatal) return false;
      this.gravLift.active = true;
      this.gravLift.duration = dur || 1.5;
      this.gravLift.timer = 0;
      this.gravLift.slamFall = false;
      this.gravLift.velY = 0;
      this.ram.active = false;
      this.silk.state = 'idle'; this.silk.beamPower = 0;
      this.jump.state = 'idle'; this.jump.airborne = false;
      return true;
    }

    forceGravitySlam() {
      if (this.gravLift.active && !this.gravLift.slamFall) {
        this.gravLift.slamFall = true;
        this.gravLift.velY = -14.0;
      }
    }

    applyLaunchImpulse(vx, vz, vy) {
      this.launchVel[0] += vx || 0;
      this.launchVel[2] += vz || 0;
      if (vy > 0.2) {
        this.jump.airborne = true;
        this.jump.state = 'air';
        this.jump.velY = Math.max(this.jump.velY, vy * 5.2);
      }
    }

    update(dt, input, buildings) {
      this.time += dt;
      this.lastCombatEvents = { ramHits: [], webShots: [], slams: [], stomps: [] };

      const hasArenaInput = (input !== undefined && input !== null);
      const inp = input || {};
      if (typeof inp.groundY === 'number') this.groundY = inp.groundY;
      if (typeof inp.waterDepth === 'number') this.waterDepth = inp.waterDepth;
      if (typeof inp.aimPitch === 'number') this.aimPitch = lerp(this.aimPitch, clamp(inp.aimPitch, -0.50, 0.90), 1.0 - Math.exp(-9.0 * dt));

      // Cooldowns & Buffs
      if (this.ram.cooldownLeft > 0) this.ram.cooldownLeft = Math.max(0, this.ram.cooldownLeft - dt);
      if (this.silk.cooldownLeft > 0) this.silk.cooldownLeft = Math.max(0, this.silk.cooldownLeft - dt);
      if (this.silkArmor.cooldownLeft > 0) this.silkArmor.cooldownLeft = Math.max(0, this.silkArmor.cooldownLeft - dt);
      if (this.silkArmor.buffTimer > 0) this.silkArmor.buffTimer = Math.max(0, this.silkArmor.buffTimer - dt);
      this.silkArmor.glow = lerp(this.silkArmor.glow, this.silkArmor.buffTimer > 0 ? 1.0 : 0.0, 1.0 - Math.exp(-6.0 * dt));
      if (this.webShot.cooldownLeft > 0) this.webShot.cooldownLeft = Math.max(0, this.webShot.cooldownLeft - dt);
      if (this.jump.cooldownLeft > 0) this.jump.cooldownLeft = Math.max(0, this.jump.cooldownLeft - dt);

      // Freeze status
      if (this.freeze.immuneTimer > 0) this.freeze.immuneTimer = Math.max(0, this.freeze.immuneTimer - dt);
      if (this.freeze.active) {
        this.freeze.timer -= dt;
        if (this.freeze.timer <= 0) this.breakFreeze();
      }
      this.freeze.level = lerp(this.freeze.level, this.freeze.active ? 1.0 : 0.0, 1.0 - Math.exp(-8.0 * dt));

      // Knockdown & Flinch status
      if (this.flinch.active) {
        this.flinch.timer += dt;
        if (this.flinch.timer >= this.flinch.duration) {
          this.flinch.active = false;
          this.flinch.timer = 0;
        }
      }
      if (this.down.active) {
        this.down.timer += dt;
        if (!this.down.fatal && this.down.timer >= this.down.duration) {
          this.down.active = false;
          this.down.timer = 0;
        }
      }

      // Gravity Lift status (from Ghidorah Q)
      if (this.gravLift.active) {
        this.gravLift.timer += dt;
        if (!this.gravLift.slamFall) {
          this.pos[1] = lerp(this.pos[1], this.groundY + 3.4, 1.0 - Math.exp(-3.6 * dt));
          if (this.gravLift.timer >= this.gravLift.duration + 0.35) this.forceGravitySlam();
        } else {
          this.gravLift.velY -= 26.0 * dt;
          this.pos[1] += this.gravLift.velY * dt;
          if (this.pos[1] <= this.groundY) {
            this.pos[1] = this.groundY;
            this.gravLift.active = false;
            this.gravLift.slamFall = false;
            this.lastCombatEvents.slams.push({ pos: [this.pos[0], this.groundY, this.pos[2]], intensity: 1.0, type: 'gravitySlam' });
            this.triggerKnockdown(false);
          }
        }
      }

      const frozenOrCocoon = this.freeze.active || !!inp.cocooned;
      const locked = this.down.active || frozenOrCocoon || this.gravLift.active;

      // Movement & Facing (when active in Battle / Training / Showcase)
      let moveAmt = 0;
      if (hasArenaInput && !locked) {
        const wadeMult = 1.0 - clamp(this.waterDepth / 1.8, 0, 1) * 0.25;
        let vx = 0, vz = 0;
        const canSteer = !this.ram.active && !this.silkArmor.active && this.jump.state !== 'coil';
        if (canSteer && (Math.abs(inp.worldMoveX || 0) > 0.04 || Math.abs(inp.worldMoveZ || 0) > 0.04)) {
          const speed = (this.silk.state === 'firing' ? 2.4 : 6.4) * wadeMult;
          vx = inp.worldMoveX * speed;
          vz = inp.worldMoveZ * speed;
          moveAmt = Math.min(1, Math.hypot(inp.worldMoveX, inp.worldMoveZ));
          if (this.silk.state === 'idle' && !this.webShot.active) {
            const desired = Math.atan2(inp.worldMoveX, inp.worldMoveZ);
            const diff = Math.atan2(Math.sin(desired - this.yaw), Math.cos(desired - this.yaw));
            this.yaw += diff * (1.0 - Math.exp(-7.5 * dt));
          }
        } else if (canSteer && (Math.abs(inp.forward || 0) > 0.04 || Math.abs(inp.turn || 0) > 0.04)) {
          this.yaw += (inp.turn || 0) * 2.8 * dt;
          const speed = (this.silk.state === 'firing' ? 2.4 : 6.2) * wadeMult * (inp.forward || 0);
          vx = Math.sin(this.yaw) * speed;
          vz = Math.cos(this.yaw) * speed;
          moveAmt = Math.min(1, Math.abs(inp.forward || 0));
        }

        // Fast responsive Aim yaw tracking during silk spray, spiderweb shot, or ram!
        if (typeof inp.aimYaw === 'number' && (this.silk.state !== 'idle' || this.webShot.active || this.ram.active)) {
          const turnRate = this.ram.active ? 5.2 : 16.5;
          const diff = Math.atan2(Math.sin(inp.aimYaw - this.yaw), Math.cos(inp.aimYaw - this.yaw));
          this.yaw += clamp(diff, -turnRate * dt, turnRate * dt);
        }

        // LMB: 猛力衝撞 forward lunge burst
        if (this.ram.active) {
          this.ram.timer += dt;
          const rt = this.ram.timer;
          if (rt >= 0.22 && rt <= 0.58) {
            const lungeSpd = 15.2 * Math.sin(((rt - 0.22) / 0.36) * Math.PI);
            vx += Math.sin(this.yaw) * lungeSpd;
            vz += Math.cos(this.yaw) * lungeSpd;
            if (!this.ram.hitEmitted && rt >= 0.32) {
              this.ram.hitEmitted = true;
              const fX = Math.sin(this.yaw), fZ = Math.cos(this.yaw);
              this.lastCombatEvents.ramHits.push({
                pos: [this.pos[0] + fX * 2.5 * this.worldScale, this.pos[1] + 0.55 * this.worldScale, this.pos[2] + fZ * 2.5 * this.worldScale],
                dir: [fX, 0.15, fZ],
                dmg: 32,
                stagger: 22
              });
            }
          }
          if (rt >= this.ram.duration) {
            this.ram.active = false;
            this.ram.timer = 0;
          }
        }

        // Space: 壓縮彈跳 (Coil compression -> Forward-Upward Spring Launch!)
        if (this.jump.state === 'coil') {
          this.jump.coilTimer += dt;
          if (this.jump.coilTimer >= this.jump.coilDuration) {
            this.jump.state = 'air';
            this.jump.airborne = true;
            this.jump.velY = 9.4;
            this.jump.velFwd = 12.2;
            this.lastCombatEvents.stomps.push({ pos: [this.pos[0], this.groundY, this.pos[2]], intensity: 0.65 });
          }
        }
        if (this.jump.airborne) {
          vx += Math.sin(this.yaw) * this.jump.velFwd;
          vz += Math.cos(this.yaw) * this.jump.velFwd;
          this.jump.velFwd *= Math.exp(-1.15 * dt);
          this.jump.velY -= 21.5 * dt;
          this.pos[1] += this.jump.velY * dt;
          if (this.pos[1] <= this.groundY) {
            this.pos[1] = this.groundY;
            this.jump.airborne = false;
            this.jump.state = 'idle';
            this.jump.velY = 0;
            this.jump.velFwd = 0;
            this.lastCombatEvents.slams.push({ pos: [this.pos[0], this.groundY, this.pos[2]], intensity: 0.72, type: 'jumpLand' });
          }
        } else if (!this.gravLift.active) {
          this.pos[1] = lerp(this.pos[1], this.groundY, 1.0 - Math.exp(-14.0 * dt));
        }

        // Apply launch impulse decay
        vx += this.launchVel[0];
        vz += this.launchVel[2];
        const lDamp = Math.exp(-5.0 * dt);
        this.launchVel[0] *= lDamp;
        this.launchVel[2] *= lDamp;

        // Move & resolve Ginza buildings (slender 1.05m slide radius so Mothra kites effortlessly through streets!)
        let nx = clamp(this.pos[0] + vx * dt, -36, 36);
        let nz = clamp(this.pos[2] + vz * dt, -36, 36);
        if (buildings && buildings.length) {
          const rad = 1.05;
          for (let i = 0; i < buildings.length; i++) {
            const b = buildings[i];
            if (b.destroyed || b.kind === 'tree') continue;
            if (b.h && this.pos[1] >= (b.baseY || 0) + b.h - 0.65) continue;
            const cx = clamp(nx, b.x - b.halfX, b.x + b.halfX);
            const cz = clamp(nz, b.z - b.halfZ, b.z + b.halfZ);
            const dx = nx - cx, dz = nz - cz;
            const d2 = dx * dx + dz * dz;
            if (d2 < rad * rad && d2 > 1e-6) {
              const d = Math.sqrt(d2);
              nx += (dx / d) * (rad - d);
              nz += (dz / d) * (rad - d);
            }
          }
        }
        this.pos[0] = nx;
        this.pos[2] = nz;
      } else if (hasArenaInput && !this.gravLift.active) {
        this.pos[1] = lerp(this.pos[1], this.groundY, 1.0 - Math.exp(-10.0 * dt));
      }

      // Advance Silk Spray state machine (RMB)
      if (this.silk.state !== 'idle') {
        if (frozenOrCocoon || this.down.active) {
          this.silk.state = 'idle';
          this.silk.beamPower = 0;
        } else {
          this.silk.timer += dt;
          if (this.silk.state === 'charging') {
            this.silk.beamPower = 0;
            if (this.silk.timer >= this.silk.chargeDuration) {
              this.silk.state = 'firing';
              this.silk.timer = 0;
            }
          } else if (this.silk.state === 'firing') {
            const u = clamp(this.silk.timer / this.silk.fireDuration, 0, 1);
            this.silk.beamPower = Math.sin(u * Math.PI);
            if (this.silk.timer >= this.silk.fireDuration) {
              this.silk.state = 'cooling';
              this.silk.timer = 0;
              this.silk.beamPower = 0;
              this.silk.cooldownLeft = this.silk.cooldown;
            }
          } else if (this.silk.state === 'cooling') {
            this.silk.beamPower = 0;
            if (this.silk.timer >= this.silk.coolDuration) {
              this.silk.state = 'idle';
              this.silk.timer = 0;
            }
          }
        }
      } else {
        this.silk.beamPower = 0;
      }

      // Advance Silk Armor animation (E)
      if (this.silkArmor.active) {
        this.silkArmor.timer += dt;
        if (this.silkArmor.timer >= this.silkArmor.duration) {
          this.silkArmor.active = false;
          this.silkArmor.timer = 0;
        }
      }

      // Advance Spiderweb Shot animation (Q)
      if (this.webShot.active) {
        this.webShot.timer += dt;
        if (!this.webShot.fired && this.webShot.timer >= 0.22) {
          this.webShot.fired = true;
          this.lastCombatEvents.webShots.push({
            pos: this.muzzleWorldPos.slice(),
            dir: this.muzzleWorldDir.slice()
          });
        }
        if (this.webShot.timer >= this.webShot.duration) {
          this.webShot.active = false;
          this.webShot.timer = 0;
        }
      }

      // Advance Skyward Chirp / Roar (V)
      if (this.roar.active) {
        this.roar.timer += dt;
        if (this.roar.timer >= this.roar.duration) {
          this.roar.active = false;
          this.roar.timer = 0;
        }
      }

      // ======================== Skeletal Pose Evaluation ========================
      const isCrawl = hasArenaInput ? (moveAmt > 0.08 || !!inp.demoWalk) : (this.mode === 'crawl');
      const isSilkActive = hasArenaInput ? (this.silk.state === 'charging' || this.silk.state === 'firing') : (this.mode === 'silk');
      const isRoar = this.roar.active;
      const isWeb = this.webShot.active;
      const isArmor = this.silkArmor.active;
      const isRear = (!hasArenaInput && (this.mode === 'rear' || this.mode === 'silk')) || isSilkActive || isRoar || isWeb || isArmor;

      if (isCrawl && !frozenOrCocoon) this.crawlPhase += dt * (4.6 + moveAmt * 3.8);
      const wantRear = isRoar ? 1.25 : (isWeb ? 1.15 : (isArmor ? 0.95 : (isRear ? 1.0 : 0.0)));
      this.rearBlend = lerp(this.rearBlend, wantRear, 1.0 - Math.exp(-7.5 * dt));
      this.silkPower = hasArenaInput ? this.silk.beamPower : lerp(this.silkPower, isSilkActive ? 1.0 : 0.0, 1.0 - Math.exp(-7.0 * dt));

      // Spring-Coil Jump & Ram Body Compression Factor (0 = normal, 1 = tightly compressed accordion!)
      let wantComp = 0;
      if (this.jump.state === 'coil') {
        wantComp = smoothstep(0.0, this.jump.coilDuration, this.jump.coilTimer);
      } else if (this.jump.airborne) {
        // Stretch out dynamically in mid-air!
        wantComp = -0.28 * clamp(this.jump.velY / 9.4, -0.5, 1.0);
      } else if (this.ram.active) {
        const rt = this.ram.timer;
        if (rt < 0.22) wantComp = smoothstep(0.0, 0.22, rt) * 0.85;
        else if (rt < 0.58) wantComp = -0.32 * Math.sin(((rt - 0.22) / 0.36) * Math.PI);
      }
      this.jump.compression = lerp(this.jump.compression, wantComp, 1.0 - Math.exp(-16.0 * dt));
      const comp = this.jump.compression;

      const rb = this.rearBlend;
      const t = this.time;
      const cp = this.crawlPhase;
      const struggle = inp.cocooned ? Math.sin(t * 28.0) : 0;

      // Root world matrix with uniform worldScale
      const rootM = m4.fromTRS(this.pos, 0, this.yaw, 0);
      const sc = this.worldScale;
      if (sc !== 1.0) {
        for (let c = 0; c < 3; c++) {
          rootM[c * 4 + 0] *= sc;
          rootM[c * 4 + 1] *= sc;
          rootM[c * 4 + 2] *= sc;
        }
      }
      this.worldMatrices[BONE.ROOT] = rootM;

      const setLocal = (id, rx, ry, rz, extraPos) => {
        const d = this.skeleton.defs[id];
        const p = extraPos ? v3.add(d.pos, extraPos) : d.pos;
        m4.mul(this.worldMatrices[d.parent], m4.fromTRS(p, rx, ry, rz), this.worldMatrices[id]);
      };

      // Mid pivot: arches upward when coiling/compressing, rolls onto side when knocked down!
      const downRoll = this.down.active ? smoothstep(0, 0.35, this.down.timer) * 1.48 : 0;
      const crawlInch = isCrawl ? Math.sin(cp) * 0.045 : 0;
      const midLift = (isCrawl ? Math.max(0, Math.sin(cp)) * 0.075 : 0) + Math.max(0, comp) * 0.28 + (this.down.active ? 0.14 : 0);
      const airPitch = this.jump.airborne ? clamp(-this.jump.velY * 0.055, -0.45, 0.42) : 0;
      setLocal(BONE.MID, 0.02 * Math.sin(t * 2.1) + airPitch, (isCrawl ? Math.sin(cp * 0.5) * 0.06 : 0) + struggle * 0.16, downRoll + struggle * 0.12, [0, midLift, crawlInch]);

      // Forward spine chain: SEG4 -> SEG3 -> SEG2 -> SEG1 -> HEAD
      const fwdChain = [BONE.SEG4, BONE.SEG3, BONE.SEG2, BONE.SEG1, BONE.HEAD];
      // During silk/web, HEAD counter-pitches forward (+0.62) so Mothra aims straight ahead instead of at the sky!
      const rearPitchShares = (isSilkActive || isWeb)
        ? [-0.18, -0.20, -0.16, -0.10, 0.60]
        : [-0.22, -0.24, -0.20, -0.14, 0.24];
      const armorSweep = isArmor ? Math.sin((this.silkArmor.timer / this.silkArmor.duration) * Math.PI * 2.0) * 0.38 : 0;
      const roarSway = isRoar ? Math.sin(this.roar.timer * 7.5) * 0.14 : 0;
      const ramHeadDip = (this.ram.active && this.ram.timer >= 0.22 && this.ram.timer <= 0.58) ? 0.08 : 0;
      const flinchAmt = this.flinch.active ? Math.sin((this.flinch.timer / this.flinch.duration) * Math.PI) * this.flinch.intensity : 0;
      for (let i = 0; i < fwdChain.length; i++) {
        const id = fwdChain[i];
        const ph = cp - i * 0.85;
        const wavePitch = isCrawl ? Math.cos(ph) * 0.078 : Math.sin(t * 2.0 - i * 0.4) * 0.014;
        const coilArch = comp * (i < 2 ? 0.19 : -0.14);
        // Zero erratic yaw sway while firing silk/web so aiming stays rock-steady!
        const aimSteady = (isSilkActive || isWeb) ? 0.15 : 1.0;
        const waveYaw = (isCrawl ? Math.sin(cp * 0.5 - i * 0.55) * 0.08 : Math.sin(t * 1.4 - i * 0.45) * 0.022) * aimSteady
          + armorSweep * (i >= 2 ? 0.8 : 0.35)
          + roarSway * (i >= 2 ? 0.7 : 0.3)
          + struggle * 0.10
          + (i >= 2 ? flinchAmt * 0.22 : 0);
        const aimP = (isSilkActive || isWeb) && i === 4 ? clamp(-this.aimPitch, -0.38, 0.38) : 0;
        const pitch = wavePitch + rearPitchShares[i] * rb + coilArch + ramHeadDip + aimP - flinchAmt * (i < 3 ? 0.12 : 0.05);
        // Accordion Z compression when coiling for jump/ram, stretching on leap!
        const zCompress = -comp * 0.115;
        const zStretch = (isCrawl ? Math.sin(ph) * 0.024 : 0) + zCompress;
        setLocal(id, pitch, waveYaw, 0, Math.abs(zStretch) > 0.0005 ? [0, 0, zStretch] : null);
      }

      // Mandible / Silk Spinneret trembling
      const activeSpray = isSilkActive || isArmor || isWeb || isRoar;
      const mandVib = Math.sin(t * (activeSpray ? 40.0 : 4.5)) * (activeSpray ? 0.10 : 0.022);
      setLocal(BONE.MANDIBLE, mandVib, Math.sin(t * 24.0) * 0.03 * (activeSpray ? 1 : 0), 0);

      // Rearward spine chain: SEG6..TAIL_HORN
      const rearChain = [BONE.SEG6, BONE.SEG7, BONE.SEG8, BONE.SEG9, BONE.SEG10, BONE.SEG11, BONE.SEG12, BONE.TAIL_HORN];
      for (let i = 0; i < rearChain.length; i++) {
        const id = rearChain[i];
        const ph = cp + (i + 1) * 0.80;
        const wavePitch = isCrawl ? Math.cos(ph) * 0.068 : Math.sin(t * 1.8 + i * 0.35) * 0.008;
        const coilArchRear = comp * (i < 3 ? -0.16 : 0.10);
        const waveYaw = (isCrawl ? Math.sin(cp * 0.5 + i * 0.55) * 0.09 : Math.sin(t * 1.1 + i * 0.4) * 0.015) - struggle * 0.08;
        const zCompressRear = comp * 0.088; // Pulls rear segments FORWARD toward mid pivot during spring compression!
        const zStretch = (isCrawl ? Math.sin(ph) * 0.018 : 0) + zCompressRear;
        setLocal(id, wavePitch + coilArchRear, waveYaw, 0, Math.abs(zStretch) > 0.0005 ? [0, 0, zStretch] : null);
      }

      for (let i = 0; i < BONE.COUNT; i++) {
        m4.mul(this.worldMatrices[i], this.skeleton.invBind[i], this.skinMatrices.subarray(i * 16, i * 16 + 16));
      }

      const mm = this.worldMatrices[BONE.MANDIBLE];
      this.muzzleWorldPos = m4.transformPoint(mm, [0, 0.0, 0.12]);
      // Rock-solid aim direction derived directly from Mothra's yaw + aimPitch (zero 40Hz mandible jitter or skyward drift!)
      if (hasArenaInput) {
        const pRad = clamp(this.aimPitch, -0.50, 0.90);
        const cp = Math.cos(pRad), sp = -Math.sin(pRad);
        this.muzzleWorldDir = [Math.sin(this.yaw) * cp, sp, Math.cos(this.yaw) * cp];
      } else {
        this.muzzleWorldDir = v3.norm(m4.transformDir(mm, [0, 0.06, 1.0]));
      }
      this.silk.muzzleWorldPos = this.muzzleWorldPos;
      this.silk.beamDirWorld = this.muzzleWorldDir;
    }
  }

  return { MAT, BONE, v3, m4, buildMothraLarvaGeometry, MothraLarvaAnimator };
});
