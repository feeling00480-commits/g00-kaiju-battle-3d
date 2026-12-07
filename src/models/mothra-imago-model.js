/**
 * Mothra Leo (摩斯拉 LEO / 綠の守護神 — Rebirth of Mothra Imago X-Plus Style)
 * Zero-dependency pure WebGL2 procedural 3D articulated kaiju model with
 * volumetric shell-fur metadata, sculpted 3D wing-root plumes, smooth hairless antennae & mouth feelers,
 * 6 plush clawed legs, chevron-striped abdomen, and high-resolution UV wing geometry.
 *
 * Architecture matches godzilla-model.js, ghidorah-model.js & mothra-larva-model.js
 * for seamless future battle-arena.js integration.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MothraImagoModel = factory();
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
    ]
  };

  // Material IDs for Mothra Imago:
  // 0 = Creamy-White Plush Fur (Head eye-ring puffs, cheeks, labial palps, legs, white collar/shoulder plumes)
  // 1 = Velvety Charcoal-Black Plush Fur (Face mask, snout, underside chest, eye rims, dark thorax patches)
  // 2 = Chevron-Striped Plush Abdomen (Alternating pale ice-blue/white & jet-black V-chevrons, black belly)
  // 3 = Glossy Emerald-Green Compound Eyes (Faceted ommatidia micro-grid specular, dark rim)
  // 4 = Amber-Orange Curved Insect Claws (Glossy chitin claws on 6 legs)
  // 5 = Pale Cream-Yellow Fluffy Leading Edge & Feathered Antennae (Diagonal fur striations + fuzzy silhouette)
  // 6 = Sky-Blue / Ice-Blue Jagged Shoulder Plumes (Gradient from creamy-white base to vibrant sky-blue tips)
  // 7 = Forewing Membrane (UV-mapped Rebirth of Mothra eyespot, fiery orange, lime-green/black tiger camo, 3D veins)
  // 8 = Hindwing Membrane (UV-mapped lime-yellow-green + ornate vermilion-orange tribal flame scrolls)
  const MAT = {
    FUR_WHITE: 0,
    FUR_BLACK: 1,
    ABDOMEN: 2,
    EYE_GREEN: 3,
    CLAW_AMBER: 4,
    FUR_YELLOW: 5,
    PLUME_BLUE: 6,
    FOREWING: 7,
    HINDWING: 8
  };

  // 16-Bone Articulated Mothra Imago Skeleton (facing +Z, up +Y)
  const BONE = {
    ROOT: 0,
    THORAX: 1,
    HEAD: 2,
    ANTENNA_L: 3,
    ANTENNA_R: 4,
    ABDOMEN_1: 5,
    ABDOMEN_2: 6,
    WING_L_IN: 7,
    WING_L_OUT: 8,
    HINDWING_L: 9,
    WING_R_IN: 10,
    WING_R_OUT: 11,
    HINDWING_R: 12,
    LEG_F: 13,
    LEG_M: 14,
    LEG_B: 15,
    COUNT: 16
  };

  function createSkeleton() {
    const defs = new Array(BONE.COUNT);
    defs[BONE.ROOT]       = { parent: -1,              pos: [0, 0, 0] };
    defs[BONE.THORAX]     = { parent: BONE.ROOT,       pos: [0, 0.05, 0.18] };
    defs[BONE.HEAD]       = { parent: BONE.THORAX,     pos: [0, 0.05, 0.62] };
    defs[BONE.ANTENNA_L]  = { parent: BONE.HEAD,       pos: [ 0.10, 0.27, 0.18] };
    defs[BONE.ANTENNA_R]  = { parent: BONE.HEAD,       pos: [-0.10, 0.27, 0.18] };
    defs[BONE.ABDOMEN_1]  = { parent: BONE.THORAX,     pos: [0, -0.10, -0.42] };
    defs[BONE.ABDOMEN_2]  = { parent: BONE.ABDOMEN_1,  pos: [0, -0.14, -0.52] };
    // Left Wing (+X)
    defs[BONE.WING_L_IN]  = { parent: BONE.THORAX,     pos: [ 0.30, 0.18, 0.14] };
    defs[BONE.WING_L_OUT] = { parent: BONE.WING_L_IN,  pos: [ 1.75, 0.00, 0.00] };
    defs[BONE.HINDWING_L] = { parent: BONE.THORAX,     pos: [ 0.26, 0.08, -0.26] };
    // Right Wing (-X)
    defs[BONE.WING_R_IN]  = { parent: BONE.THORAX,     pos: [-0.30, 0.18, 0.14] };
    defs[BONE.WING_R_OUT] = { parent: BONE.WING_R_IN,  pos: [-1.75, 0.00, 0.00] };
    defs[BONE.HINDWING_R] = { parent: BONE.THORAX,     pos: [-0.26, 0.08, -0.26] };
    // 3 Pairs of Plush Tucked Legs
    defs[BONE.LEG_F]      = { parent: BONE.THORAX,     pos: [0, -0.24,  0.34] };
    defs[BONE.LEG_M]      = { parent: BONE.THORAX,     pos: [0, -0.27,  0.06] };
    defs[BONE.LEG_B]      = { parent: BONE.THORAX,     pos: [0, -0.28, -0.22] };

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

  function buildMothraImagoGeometry(opts) {
    const lowPoly = !!(opts && opts.lowPoly);
    const skeleton = createSkeleton();

    const pos = [];
    const nrm = [];
    const mat = [];
    const uvs = [];
    const fur = []; // [furLen, combX, combY, combZ]
    const jnt = [];
    const wgt = [];
    const idx = [];
    const furIdx = [];

    function pushVert(p, n, mId, p1, ao, u, v, furLen, comb, j, w) {
      const vi = pos.length / 3;
      const nn = v3.norm(n);
      const cc = comb ? v3.norm(comb) : [0, -0.2, -1];
      pos.push(p[0], p[1], p[2]);
      nrm.push(nn[0], nn[1], nn[2]);
      mat.push(mId, p1, ao);
      uvs.push(u, v);
      fur.push(furLen, cc[0], cc[1], cc[2]);
      jnt.push(j[0], j[1] || 0, j[2] || 0, j[3] || 0);
      wgt.push(w[0], w[1] || 0, w[2] || 0, w[3] || 0);
      return vi;
    }

    function pushTri(a, b, c, isFurry) {
      idx.push(a, b, c);
      if (isFurry) furIdx.push(a, b, c);
    }

    // Helper: Build rotated ellipsoid with optional custom coloring / fur callback
    function addEllipsoid(center, radii, rotEuler, segU, segV, matFn, j, w) {
      const M = m4.fromTRS([0, 0, 0], rotEuler[0], rotEuler[1], rotEuler[2]);
      const base = pos.length / 3;
      const rings = segV + 1;
      const cols = segU + 1;
      let anyFurry = false;

      for (let iv = 0; iv <= segV; iv++) {
        const vFrac = iv / segV;
        const phi = vFrac * Math.PI;
        const sp = Math.sin(phi), cp = Math.cos(phi);
        for (let iu = 0; iu <= segU; iu++) {
          const uFrac = iu / segU;
          const th = uFrac * Math.PI * 2;
          const ct = Math.cos(th), st = Math.sin(th);

          const lx = sp * ct * radii[0];
          const ly = cp * radii[1];
          const lz = sp * st * radii[2];
          const rp = m4.transformPoint(M, [lx, ly, lz]);
          const wp = [center[0] + rp[0], center[1] + rp[1], center[2] + rp[2]];

          const lnx = sp * ct / Math.max(0.01, radii[0]);
          const lny = cp / Math.max(0.01, radii[1]);
          const lnz = sp * st / Math.max(0.01, radii[2]);
          const wn = v3.norm(m4.transformPoint(M, [lnx, lny, lnz]));

          const info = matFn(wp, wn, uFrac, vFrac, [lx, ly, lz]);
          if (info.furLen > 0.002) anyFurry = true;
          const jv = info.j || j;
          const wv = info.w || w;
          pushVert(wp, wn, info.mId, info.p1, info.ao, info.u !== undefined ? info.u : uFrac, info.v !== undefined ? info.v : vFrac, info.furLen, info.comb, jv, wv);
        }
      }

      for (let iv = 0; iv < segV; iv++) {
        for (let iu = 0; iu < segU; iu++) {
          const a = base + iv * cols + iu;
          const b = a + 1;
          const c = a + cols;
          const d = c + 1;
          // Outward-facing CCW winding so gl_FrontFacing is true on outer ellipsoid surfaces!
          pushTri(a, b, c, anyFurry);
          pushTri(b, d, c, anyFurry);
        }
      }
    }

    // Helper: Curved swept tube with custom cross-section, fur, and skinning
    function addTube(pts, rads, segRing, matFn, jFn, capStart, capEnd) {
      const nPts = pts.length;
      const cols = segRing + 1;
      const base = pos.length / 3;
      let anyFurry = false;

      // Parallel-transport frame
      let prevN = [0, 1, 0];
      for (let i = 0; i < nPts; i++) {
        const t = i / (nPts - 1);
        const p = pts[i];
        const prevP = pts[Math.max(0, i - 1)];
        const nextP = pts[Math.min(nPts - 1, i + 1)];
        const T = v3.norm(v3.sub(nextP, prevP));
        if (Math.abs(v3.dot(T, prevN)) > 0.94) prevN = [1, 0, 0];
        const B = v3.norm(v3.cross(T, prevN));
        const N = v3.norm(v3.cross(B, T));
        prevN = N;

        const r = Array.isArray(rads[i]) ? rads[i] : [rads[i], rads[i]];
        const sk = jFn(t, p);

        for (let k = 0; k <= segRing; k++) {
          const ang = (k / segRing) * Math.PI * 2;
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const off = v3.add(v3.scale(B, ca * r[0]), v3.scale(N, sa * r[1]));
          const wp = v3.add(p, off);
          const wn = v3.norm(v3.add(v3.scale(B, ca / Math.max(0.005, r[0])), v3.scale(N, sa / Math.max(0.005, r[1]))));
          const info = matFn(wp, wn, t, k / segRing, T);
          if (info.furLen > 0.002) anyFurry = true;
          pushVert(wp, wn, info.mId, info.p1, info.ao, t, k / segRing, info.furLen, info.comb || T, sk.j, sk.w);
        }
      }

      for (let i = 0; i < nPts - 1; i++) {
        for (let k = 0; k < segRing; k++) {
          const a = base + i * cols + k;
          const b = a + 1;
          const c = a + cols;
          const d = c + 1;
          pushTri(a, b, c, anyFurry);
          pushTri(b, d, c, anyFurry);
        }
      }

      if (capStart) {
        const T0 = v3.norm(v3.sub(pts[0], pts[1]));
        const sk0 = jFn(0, pts[0]);
        const info0 = matFn(pts[0], T0, 0, 0.5, T0);
        const ci = pushVert(pts[0], T0, info0.mId, info0.p1, info0.ao, 0, 0.5, info0.furLen, info0.comb || T0, sk0.j, sk0.w);
        for (let k = 0; k < segRing; k++) {
          pushTri(ci, base + k + 1, base + k, anyFurry);
        }
      }
      if (capEnd) {
        const lastRing = base + (nPts - 1) * cols;
        const T1 = v3.norm(v3.sub(pts[nPts - 1], pts[nPts - 2]));
        const sk1 = jFn(1, pts[nPts - 1]);
        const info1 = matFn(pts[nPts - 1], T1, 1, 0.5, T1);
        const ci = pushVert(pts[nPts - 1], T1, info1.mId, info1.p1, info1.ao, 1, 0.5, info1.furLen, info1.comb || T1, sk1.j, sk1.w);
        for (let k = 0; k < segRing; k++) {
          pushTri(ci, lastRing + k, lastRing + k + 1, anyFurry);
        }
      }
    }

    // Helper: Sculpted 3D feather-fur plume blade (pointed curved plush tuft!)
    function addFurPlume(rootPos, dir, upDir, length, width, thickness, mId, p1Base, furLen, j, w) {
      const D = v3.norm(dir);
      const R = v3.norm(v3.cross(D, upDir));
      const U = v3.norm(v3.cross(R, D));
      const segs = 6;
      const base = pos.length / 3;
      const isFurry = furLen > 0.002;

      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        // Graceful feather profile: swells near 25%, tapers to sharp jagged tip at u=1
        const wFactor = Math.sin(Math.pow(u, 0.65) * Math.PI) * (1.0 - 0.18 * u);
        const halfW = Math.max(0.006, width * 0.5 * wFactor);
        const halfT = Math.max(0.004, thickness * 0.5 * (1.0 - u * 0.85));
        const arch = Math.sin(u * Math.PI) * length * 0.06;
        const center = v3.add(v3.add(rootPos, v3.scale(D, u * length)), v3.scale(U, arch));

        // 4 diamond cross-section points: top, right, bottom, left
        const ringPts = [
          { p: v3.add(center, v3.scale(U, halfT)),  n: U },
          { p: v3.add(center, v3.scale(R, halfW)),  n: R },
          { p: v3.add(center, v3.scale(U, -halfT)), n: v3.scale(U, -1) },
          { p: v3.add(center, v3.scale(R, -halfW)), n: v3.scale(R, -1) }
        ];
        const ao = lerp(0.58, 1.0, smoothstep(0.0, 0.55, u));
        const fl = furLen * lerp(0.75, 1.15, Math.sin(u * Math.PI * 0.85));
        const p1 = clamp(p1Base + u * 0.85, 0, 1);
        for (let k = 0; k < 4; k++) {
          pushVert(ringPts[k].p, ringPts[k].n, mId, p1, ao, u, k / 4, fl, D, j, w);
        }
      }
      for (let i = 0; i < segs; i++) {
        const r0 = base + i * 4;
        const r1 = r0 + 4;
        for (let k = 0; k < 4; k++) {
          const kn = (k + 1) % 4;
          pushTri(r0 + k, r0 + kn, r1 + k, isFurry);
          pushTri(r0 + kn, r1 + kn, r1 + k, isFurry);
        }
      }
    }

    // ==================== 1. PLUMP FURRY THORAX (with White Collar + Black Chest & Dorsal X) ====================
    addEllipsoid(
      [0, 0.04, 0.22],
      [0.44, 0.41, 0.54],
      [0.06, 0, 0],
      lowPoly ? 22 : 34,
      lowPoly ? 16 : 24,
      (wp, wn) => {
        const ax = Math.abs(wp[0]);
        // Underside chest is velvety charcoal-black; dorsal middle has black X-chevron saddle; sides/shoulders are creamy-white plush!
        const isBelly = wp[1] < -0.14 + 0.10 * Math.abs(wp[0]);
        const isDorsalCenter = wp[1] > 0.22 && ax < 0.26 && wp[2] > -0.10 && wp[2] < 0.62;
        const dorsalX = isDorsalCenter && (Math.abs(ax - Math.abs(wp[2] - 0.24) * 0.72) < 0.085 || wp[2] > 0.42);
        const isBlack = isBelly || dorsalX;
        const ao = lerp(0.55, 1.0, smoothstep(-0.35, 0.35, wp[1]));
        return {
          mId: isBlack ? MAT.FUR_BLACK : MAT.FUR_WHITE,
          p1: isBlack ? 0.25 : 0.85,
          ao,
          furLen: isBlack ? 0.056 : 0.068,
          comb: [wp[0] * 0.35, -0.25, -0.88]
        };
      },
      [BONE.THORAX, BONE.ABDOMEN_1, 0, 0],
      [0.92, 0.08, 0, 0]
    );

    // Extra plump white plush shoulder-collar puffs wrapping behind the head (Image 1, 2, 3)
    for (const s of [-1, 1]) {
      addEllipsoid(
        [s * 0.26, 0.14, 0.58],
        [0.24, 0.24, 0.21],
        [0.12, s * 0.25, s * -0.15],
        16, 12,
        (wp) => ({
          mId: MAT.FUR_WHITE,
          p1: 0.92,
          ao: lerp(0.68, 1.0, smoothstep(-0.15, 0.35, wp[1])),
          furLen: 0.072,
          comb: [s * 0.55, 0.15, -0.80]
        }),
        [BONE.THORAX, BONE.HEAD, 0, 0],
        [0.65, 0.35, 0, 0]
      );
    }

    // ==================== 2. HEAD, WHITE EYE-RING PUFFS, EMERALD COMPOUND EYES & SNOUT ====================
    // Head base cranium (charcoal-black fuzzy forehead & muzzle mask, with subtle concave eye-socket recess!)
    {
      const headSegU = lowPoly ? 20 : 30;
      const headSegV = lowPoly ? 14 : 22;
      const hBase = pos.length / 3;
      const cols = headSegU + 1;
      const hCenter = [0, 0.11, 0.86];
      const hRad = [0.36, 0.34, 0.33];
      const hM = m4.fromTRS([0, 0, 0], 0.10, 0, 0);
      const eyeDirL = v3.norm([ 0.74, 0.10, 0.66]);
      const eyeDirR = v3.norm([-0.74, 0.10, 0.66]);
      for (let iv = 0; iv <= headSegV; iv++) {
        const vFrac = iv / headSegV;
        const phi = vFrac * Math.PI;
        const sp = Math.sin(phi), cp = Math.cos(phi);
        for (let iu = 0; iu <= headSegU; iu++) {
          const uFrac = iu / headSegU;
          const th = uFrac * Math.PI * 2;
          const ct = Math.cos(th), st = Math.sin(th);
          const rp = m4.transformPoint(hM, [sp * ct * hRad[0], cp * hRad[1], sp * st * hRad[2]]);
          const wn = v3.norm(m4.transformPoint(hM, [sp * ct / hRad[0], cp / hRad[1], sp * st / hRad[2]]));
          // Smooth concave eye-socket depression on both cheeks so the eyeball sits recessed!
          const dEye = Math.max(v3.dot(wn, eyeDirL), v3.dot(wn, eyeDirR));
          const recess = smoothstep(0.66, 0.96, dEye);
          const wp = [
            hCenter[0] + rp[0] - wn[0] * recess * 0.085,
            hCenter[1] + rp[1] - wn[1] * recess * 0.085,
            hCenter[2] + rp[2] - wn[2] * recess * 0.085
          ];
          const ax = Math.abs(wp[0]);
          const isWhiteCheek = ax > 0.20 && wp[1] > -0.10 && wp[2] > 0.68 && recess < 0.45;
          const ao = lerp(0.62, 1.0, smoothstep(-0.20, 0.38, wp[1])) * lerp(1.0, 0.38, recess);
          const fl = (isWhiteCheek ? 0.062 : 0.050) * (1.0 - recess * 0.85);
          pushVert(wp, wn, isWhiteCheek ? MAT.FUR_WHITE : MAT.FUR_BLACK, isWhiteCheek ? 0.9 : 0.2, ao, uFrac, vFrac, fl, [wp[0] * 0.4, -0.15, -0.88], [BONE.HEAD, 0, 0, 0], [1, 0, 0, 0]);
        }
      }
      for (let iv = 0; iv < headSegV; iv++) {
        for (let iu = 0; iu < headSegU; iu++) {
          const a = hBase + iv * cols + iu;
          const b = a + 1;
          const c = a + cols;
          const d = c + 1;
          pushTri(a, b, c, true);
          pushTri(b, d, c, true);
        }
      }
    }

    // Smooth Hairless Glossy Jet-Black Chitinous Mouth / Mandibles with Subtle Teeth (exact 1996 movie prop!)
    // Upper glossy black ribbed mandible plate
    addEllipsoid(
      [0, 0.008, 1.155],
      [0.145, 0.068, 0.125],
      [0.12, 0, 0],
      20, 14,
      (wp, wn, uF, vF) => ({
        mId: MAT.FUR_BLACK,
        p1: 0.85, // glossy hairless chitin mouth flag
        ao: lerp(0.75, 1.0, smoothstep(-0.06, 0.08, wp[1])),
        u: uF,
        v: vF,
        furLen: 0.0,
        comb: [0, 0, 1]
      }),
      [BONE.HEAD, 0, 0, 0],
      [1, 0, 0, 0]
    );
    // Lower glossy black chitin mandible plate (separated by a crisp horizontal mouth slit!)
    addEllipsoid(
      [0, -0.082, 1.145],
      [0.132, 0.056, 0.115],
      [-0.10, 0, 0],
      20, 14,
      (wp, wn, uF, vF) => ({
        mId: MAT.FUR_BLACK,
        p1: 0.85,
        ao: lerp(0.55, 0.95, smoothstep(-0.14, -0.03, wp[1])),
        u: uF,
        v: vF,
        furLen: 0.0,
        comb: [0, 0, 1]
      }),
      [BONE.HEAD, 0, 0, 0],
      [1, 0, 0, 0]
    );
    // Dark inner oral cavity backing behind the teeth
    addEllipsoid(
      [0, -0.038, 1.125],
      [0.105, 0.038, 0.085],
      [0, 0, 0],
      12, 8,
      () => ({ mId: MAT.FUR_BLACK, p1: 0.0, ao: 0.18, furLen: 0.0, comb: [0, 0, 1] }),
      [BONE.HEAD, 0, 0, 0],
      [1, 0, 0, 0]
    );
    // Small sharp ivory-chitin teeth peeking out along the mouth slit (4 upper + 4 lower!)
    const toothXs = [-0.062, -0.022, 0.022, 0.062];
    for (let ti = 0; ti < toothXs.length; ti++) {
      const tx = toothXs[ti];
      const tz = 1.242 - Math.abs(tx) * 0.28;
      // Upper tiny tooth pointing down
      addTube(
        [[tx, -0.022, tz], [tx * 0.96, -0.041, tz + 0.008], [tx * 0.92, -0.052, tz + 0.004]],
        [0.011, 0.007, 0.002],
        6,
        () => ({ mId: MAT.FUR_WHITE, p1: 0.0, ao: 0.92, furLen: 0.0, comb: [0, -1, 0] }),
        () => ({ j: [BONE.HEAD, 0, 0, 0], w: [1, 0, 0, 0] }),
        false,
        true
      );
      // Lower tiny tooth pointing slightly up
      addTube(
        [[tx * 0.90, -0.056, tz - 0.005], [tx * 0.88, -0.042, tz + 0.003], [tx * 0.86, -0.034, tz]],
        [0.009, 0.006, 0.002],
        6,
        () => ({ mId: MAT.FUR_WHITE, p1: 0.0, ao: 0.88, furLen: 0.0, comb: [0, 1, 0] }),
        () => ({ j: [BONE.HEAD, 0, 0, 0], w: [1, 0, 0, 0] }),
        false,
        true
      );
    }

    // Iconic Giant Fluffy White Cheek / Eye-Ring Puffs + Deeply Recessed Gently-Domed Emerald Compound Eyes (Image 1–4)
    for (const s of [-1, 1]) {
      // Sculpted plush torus/ring puff framing each compound eye like a deep velvety orbital socket!
      const ringSegU = lowPoly ? 20 : 32;
      const ringSegV = lowPoly ? 12 : 18;
      const ringBase = pos.length / 3;
      const cols = ringSegV + 1;
      const ringCenter = [s * 0.278, 0.138, 0.910];
      // Outward eye normal angled ~46 deg forward-outward
      const eyeOut = v3.norm([s * 0.74, 0.10, 0.66]);
      const eyeUp = v3.norm([0, 0.98, -0.15]);
      const eyeRight = v3.norm(v3.cross(eyeUp, eyeOut));
      const eyeUpOrtho = v3.norm(v3.cross(eyeOut, eyeRight));

      const RmajX = 0.200, RmajY = 0.232; // Thick plush white cheek halo framing the recessed eye!
      const rTube = 0.092;
      for (let iu = 0; iu <= ringSegU; iu++) {
        const uF = iu / ringSegU;
        const a = uF * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const radial = v3.add(v3.scale(eyeRight, ca * RmajX), v3.scale(eyeUpOrtho, sa * RmajY));
        const rDir = v3.norm(radial);
        for (let iv = 0; iv <= ringSegV; iv++) {
          const vF = iv / ringSegV;
          const b = vF * Math.PI * 2;
          const cb = Math.cos(b), sb = Math.sin(b);
          // Puff the white plush rim noticeably outward past the recessed eye socket!
          const socketDip = smoothstep(0.15, -0.95, cb) * 0.032;
          const off = v3.add(
            v3.scale(rDir, cb * rTube),
            v3.scale(eyeOut, sb * rTube * 1.12 - socketDip)
          );
          const wp = v3.add(v3.add(ringCenter, radial), off);
          const wn = v3.norm(v3.add(v3.scale(rDir, cb), v3.scale(eyeOut, sb)));
          // Deeper concave ambient occlusion inside the inner eye-socket bevel!
          const innerAO = lerp(0.42, 1.0, smoothstep(-0.85, 0.35, cb));
          const ao = lerp(0.62, 1.0, smoothstep(-0.6, 0.8, sb)) * innerAO;
          // Taper fur smoothly into the recessed inner rim so it frames without covering the eye!
          const outerMask = smoothstep(-0.30, 0.45, cb);
          const fl = lerp(0.012, 0.068, outerMask);
          const comb = v3.norm(v3.add(v3.scale(rDir, 0.86), v3.scale(eyeOut, 0.28)));
          pushVert(wp, wn, MAT.FUR_WHITE, 0.96, ao, uF, vF, fl, comb, [BONE.HEAD, 0, 0, 0], [1, 0, 0, 0]);
        }
      }
      for (let iu = 0; iu < ringSegU; iu++) {
        for (let iv = 0; iv < ringSegV; iv++) {
          const a = ringBase + iu * cols + iv;
          const b = a + 1;
          const c = a + cols;
          const d = c + 1;
          pushTri(a, b, c, true);
          pushTri(b, d, c, true);
        }
      }

      // Helper to build an exact eye-aligned flattened dome right inside the recessed socket
      const addEyeAlignedDome = (outOffset, rx, ry, rDepth, segU, segV, mId, aoVal) => {
        const dBase = pos.length / 3;
        const dCols = segU + 1;
        const ctr = v3.add(ringCenter, v3.scale(eyeOut, outOffset));
        for (let iv = 0; iv <= segV; iv++) {
          const vF = iv / segV;
          const phi = vF * Math.PI * 0.56; // Front dome + tucked edge behind socket rim
          const sp = Math.sin(phi), cp = Math.cos(phi);
          for (let iu = 0; iu <= segU; iu++) {
            const uF = iu / segU;
            const th = uF * Math.PI * 2;
            const ct = Math.cos(th), st = Math.sin(th);
            const wp = v3.add(
              ctr,
              v3.add(
                v3.add(v3.scale(eyeRight, sp * ct * rx), v3.scale(eyeUpOrtho, sp * st * ry)),
                v3.scale(eyeOut, cp * rDepth)
              )
            );
            const wn = v3.norm(
              v3.add(
                v3.add(v3.scale(eyeRight, sp * ct / rx), v3.scale(eyeUpOrtho, sp * st / ry)),
                v3.scale(eyeOut, cp / rDepth)
              )
            );
            // Darken ambient occlusion gently near the recessed outer orbital rim!
            const rimAO = aoVal * lerp(0.55, 1.0, smoothstep(0.0, 0.55, cp));
            pushVert(wp, wn, mId, 0.5, rimAO, uF, vF, 0.0, wn, [BONE.HEAD, 0, 0, 0], [1, 0, 0, 0]);
          }
        }
        for (let iv = 0; iv < segV; iv++) {
          for (let iu = 0; iu < segU; iu++) {
            const a = dBase + iv * dCols + iu;
            const b = a + 1;
            const c = a + dCols;
            const d = c + 1;
            // Outward-facing CCW winding relative to +eyeOut
            pushTri(a, c, b, false);
            pushTri(b, c, d, false);
          }
        }
      };

      // Recessed Dark Black Orbital Socket Rim (deep concave ring cradling the eye!)
      addEyeAlignedDome(-0.008, 0.138, 0.172, 0.042, 22, 10, MAT.FUR_BLACK, 0.42);

      // Gently-Domed Recessed Emerald Compound Eye (tucked smoothly inside the plush white cheek socket!)
      addEyeAlignedDome(0.002, 0.114, 0.148, 0.056, lowPoly ? 18 : 28, lowPoly ? 10 : 16, MAT.EYE_GREEN, 1.0);

      // Twin Smooth Hairless Pale-Ivory Mouth Feelers / Labial Palps (more horizontal outward-forward with gentle inward tip!)
      const palpPts = [
        [s * 0.125, -0.038, 1.145],
        [s * 0.185, -0.042, 1.195],
        [s * 0.232, -0.062, 1.225],
        [s * 0.228, -0.095, 1.225],
        [s * 0.192, -0.112, 1.210]
      ];
      addTube(
        palpPts,
        [0.027, 0.024, 0.021, 0.017, 0.011],
        12,
        (wp, wn, t) => ({
          mId: MAT.FUR_WHITE,
          p1: 0.0, // smooth hairless satin ivory chitin
          ao: lerp(0.75, 1.0, t),
          furLen: 0.0,
          comb: [s * 0.6, -0.2, 0.7]
        }),
        () => ({ j: [BONE.HEAD, 0, 0, 0], w: [1, 0, 0, 0] }),
        false,
        true
      );
    }

    // ==================== 3. DENSE BIPECTINATE FEATHERED ANTENNAE (濃密葉狀羽形觸角 — Matches Mothra Leo Reference!) ====================
    for (const s of [-1, 1]) {
      const aBone = s > 0 ? BONE.ANTENNA_L : BONE.ANTENNA_R;
      const antPts = [];
      const antRads = [];
      const antSteps = 18;
      for (let i = 0; i <= antSteps; i++) {
        const t = i / antSteps;
        const x = s * (0.10 + 0.46 * Math.pow(t, 1.04));
        const y = 0.36 + 0.56 * Math.pow(t, 0.92) - 0.04 * t * t;
        const z = 0.98 + 0.36 * t - 0.06 * t * t;
        antPts.push([x, y, z]);
        // Sleek central shaft tapering gently, then flaring slightly into a small rounded club tip at t ∈ [0.84..1.0]!
        const baseR = lerp(0.024, 0.015, Math.min(1, t / 0.84));
        const tipClub = smoothstep(0.82, 0.95, t) * (1.0 - 0.38 * smoothstep(0.95, 1.0, t)) * 0.014;
        antRads.push(baseR + tipClub);
      }
      // Central cream-yellow antenna shaft + clubbed tip
      addTube(
        antPts,
        antRads,
        10,
        (wp, wn, t) => ({
          mId: MAT.FUR_YELLOW,
          p1: lerp(0.65, 1.0, t),
          ao: lerp(0.84, 1.0, t),
          furLen: 0.0,
          comb: [s * 0.5, 0.7, 0.5]
        }),
        () => ({ j: [aBone, 0, 0, 0], w: [1, 0, 0, 0] }),
        true,
        true
      );
      // Dense, tightly-packed bipectinate feather barbs (t ∈ [0.13..0.80]) forming a lush leaf-like oval plume with serrated edge!
      const barbCount = lowPoly ? 30 : 44;
      const tStart = 0.13;
      const tEnd = 0.80;
      for (let b = 0; b <= barbCount; b++) {
        const u = b / barbCount; // 0..1 across feathered zone
        const t = lerp(tStart, tEnd, u);
        const fi = t * antSteps;
        const i0 = Math.min(antSteps - 1, Math.floor(fi));
        const frac = fi - i0;
        const bp = v3.add(v3.scale(antPts[i0], 1 - frac), v3.scale(antPts[i0 + 1], frac));
        const tang = v3.norm(v3.sub(antPts[i0 + 1], antPts[i0]));
        // Classic Mothra Leo leaf-plume envelope: plump widest in middle, gentle micro-serration along outer rim!
        const plumeEnv = Math.pow(Math.sin(u * Math.PI), 0.58);
        const serrate = 0.93 + 0.07 * Math.sin(b * 2.15);
        const barbLen = (0.028 + 0.128 * plumeEnv) * serrate;
        const sideAxis = v3.norm(v3.cross(tang, [0, 0.25, 1]));
        const altAxis = v3.norm(v3.cross(tang, sideAxis));
        for (const bs of [-1, 1]) {
          // Slight V-cupped feather angle + forward sweep so barbs overlap shoulder-to-shoulder cleanly
          const bDir = v3.norm(v3.add(v3.scale(sideAxis, bs * 0.86), v3.add(v3.scale(tang, 0.44), v3.scale(altAxis, 0.18))));
          addFurPlume(
            bp, bDir, altAxis,
            barbLen,
            0.036,   // Wide overlapping feather barb so ZERO sparse gaps show!
            0.011,
            MAT.FUR_YELLOW,
            lerp(0.28, 0.72, u), // Slightly warmer/deeper golden shading than the bright central stem!
            0.0,
            [aBone, 0, 0, 0],
            [1, 0, 0, 0]
          );
        }
      }
    }

    // ==================== 4. CHEVRON-STRIPED PLUSH ABDOMEN (藍白黑V型條紋絨毛腹 — Image 1, 4, 5) ====================
    {
      const abPts = [];
      const abRads = [];
      const segs = lowPoly ? 18 : 28;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs; // 0 = thorax join, 1 = tail tip
        const z = lerp(-0.10, -1.36, t);
        const y = lerp(-0.04, -0.34, Math.pow(t, 1.35)) + 0.06 * Math.sin(t * Math.PI);
        abPts.push([0, y, z]);
        // Plump moth abdomen profile: wide & round in the middle, gently tapering to a rounded tail tip
        const env = Math.sin(Math.pow(t, 0.68) * Math.PI * 0.94 + 0.14);
        const rx = 0.46 * Math.max(0.08, env) * (1.0 - 0.18 * smoothstep(0.75, 1.0, t));
        const ry = 0.43 * Math.max(0.08, env) * (1.0 - 0.18 * smoothstep(0.75, 1.0, t));
        abRads.push([rx, ry]);
      }
      addTube(
        abPts,
        abRads,
        lowPoly ? 22 : 34,
        (wp, wn, t, ringFrac) => {
          // ringFrac: 0.25 = top (+Y), 0.75 = bottom (-Y), 0 & 0.5 = left/right sides
          const ang = ringFrac * Math.PI * 2;
          const upness = Math.sin(ang); // +1 top, -1 belly
          const ao = lerp(0.56, 1.0, smoothstep(-0.9, 0.65, upness));
          return {
            mId: MAT.ABDOMEN,
            p1: upness * 0.5 + 0.5, // encodes dorsal-vs-ventral cleanly for chevron stripes + black belly!
            ao,
            furLen: lerp(0.052, 0.068, smoothstep(-0.5, 0.6, upness)) * (1.0 - 0.35 * smoothstep(0.85, 1.0, t)),
            comb: [wp[0] * 0.25, -0.25, -0.92]
          };
        },
        (t) => {
          if (t < 0.22) {
            const w1 = smoothstep(0.0, 0.22, t);
            return { j: [BONE.THORAX, BONE.ABDOMEN_1, 0, 0], w: [1 - w1, w1, 0, 0] };
          }
          const w2 = smoothstep(0.30, 0.85, t);
          return { j: [BONE.ABDOMEN_1, BONE.ABDOMEN_2, 0, 0], w: [1 - w2, w2, 0, 0] };
        },
        false,
        true
      );
    }

    // ==================== 5. SIX PLUSH FLUFFY LEGS + CURVED AMBER CLAWS (6隻絨毛腳+琥珀爪 — Image 1-4) ====================
    const legConfigs = [
      { bone: BONE.LEG_F, zBase:  0.46, yBase: -0.22, xOut: 0.28, kneeFwd: 0.26, kneeDrop: -0.24, shinFwd: -0.06, shinDrop: -0.24, scale: 1.00 },
      { bone: BONE.LEG_M, zBase:  0.18, yBase: -0.25, xOut: 0.31, kneeFwd: 0.20, kneeDrop: -0.26, shinFwd: -0.07, shinDrop: -0.26, scale: 1.04 },
      { bone: BONE.LEG_B, zBase: -0.10, yBase: -0.27, xOut: 0.29, kneeFwd: 0.14, kneeDrop: -0.27, shinFwd: -0.08, shinDrop: -0.26, scale: 1.00 }
    ];

    for (const lc of legConfigs) {
      for (const s of [-1, 1]) {
        const p0 = [s * (lc.xOut * 0.78), lc.yBase, lc.zBase];
        const p1 = [s * (lc.xOut * 1.15), lc.yBase + lc.kneeDrop * 0.55, lc.zBase + lc.kneeFwd * 0.62];
        const p2 = [s * (lc.xOut * 1.24), lc.yBase + lc.kneeDrop, lc.zBase + lc.kneeFwd];
        const p3 = [s * (lc.xOut * 1.08), lc.yBase + lc.kneeDrop + lc.shinDrop * 0.58, lc.zBase + lc.kneeFwd + lc.shinFwd * 0.5];
        const p4 = [s * (lc.xOut * 0.92), lc.yBase + lc.kneeDrop + lc.shinDrop, lc.zBase + lc.kneeFwd + lc.shinFwd];

        // Thick creamy-white super-fluffy leg segments!
        addTube(
          [p0, p1, p2, p3, p4],
          [0.105, 0.118, 0.112, 0.100, 0.078].map((r) => r * lc.scale),
          lowPoly ? 10 : 14,
          (wp, wn, t) => ({
            mId: MAT.FUR_WHITE,
            p1: lerp(0.82, 0.98, t),
            ao: lerp(0.58, 0.96, smoothstep(0.0, 0.6, t)),
            furLen: 0.058 * lc.scale * lerp(1.0, 0.82, t),
            comb: [s * 0.25, -0.85, 0.35]
          }),
          () => ({ j: [lc.bone, 0, 0, 0], w: [1, 0, 0, 0] }),
          true,
          true
        );

        // 3 sharp curved golden-amber claws fanning out of each plush paw!
        const clawAngles = [-0.42, 0.0, 0.42];
        for (let ci = 0; ci < clawAngles.length; ci++) {
          const ca = clawAngles[ci];
          const cDirX = s * (0.18 + ca * 0.55);
          const cDirZ = 0.65 - Math.abs(ca) * 0.35;
          const cp0 = [p4[0] + s * ca * 0.04, p4[1] - 0.01, p4[2] + 0.01];
          const cp1 = [cp0[0] + cDirX * 0.06, cp0[1] - 0.075, cp0[2] + cDirZ * 0.065];
          const cp2 = [cp1[0] + cDirX * 0.03, cp1[1] - 0.078, cp1[2] + cDirZ * 0.025];
          const cp3 = [cp2[0] - s * 0.015, cp2[1] - 0.055, cp2[2] - 0.035];
          addTube(
            [cp0, cp1, cp2, cp3],
            [0.024, 0.019, 0.013, 0.004],
            7,
            (wp, wn, t) => ({
              mId: MAT.CLAW_AMBER,
              p1: t,
              ao: lerp(0.75, 1.0, t),
              furLen: 0.0,
              comb: [0, -1, 0]
            }),
            () => ({ j: [lc.bone, 0, 0, 0], w: [1, 0, 0, 0] }),
            false,
            true
          );
        }
      }
    }

    // ==================== 6. FOREWINGS, THICK YELLOW FURRY LEADING EDGE & SHOULDER PLUMES ====================
    // Helper: Forewing silhouette in local horizontal rest plane (before dihedral bone lift)
    function forewingPoint(side, u, v) {
      // u: 0 (shoulder) -> 1 (wingtip), v: 0 (leading edge) -> 1 (trailing edge)
      const xRoot = 0.30;
      const span = 3.72;
      const x = side * (xRoot + u * span);

      // Leading edge sweeps smoothly slightly forward then tapers cleanly into pointed apex
      const zLead = 0.56 + 0.20 * Math.sin(u * Math.PI * 0.85) + 0.14 * u;
      // Trailing edge bows gracefully rearward, matching the sweeping triangular-scythe Mothra Leo wing!
      const chordEnv = Math.sin(Math.pow(u, 0.62) * Math.PI);
      const rootChord = 1.05 * (1.0 - smoothstep(0.0, 0.25, u));
      const scallop = 0.032 * Math.sin(u * Math.PI * 9.0) * smoothstep(0.15, 0.35, u) * (1.0 - smoothstep(0.80, 0.98, u));
      const chord = Math.max(0.035, rootChord + 1.98 * Math.pow(chordEnv, 0.88) * (1.0 - 0.15 * u) + scallop);
      const zTrail = zLead - chord;

      const z = lerp(zLead, zTrail, v);
      // Subtle aerodynamic camber + raised radial wing veins!
      const camber = 0.055 * Math.sin(v * Math.PI) * (1.0 - 0.45 * u) - 0.04 * u * u;
      // 7 radiating vein ridges fanning from shoulder across membrane
      const veinAngle = Math.atan2(v * 0.88 + 0.05, Math.max(0.08, u));
      const veinWave = Math.pow(0.5 + 0.5 * Math.cos(veinAngle * 28.0), 6.0);
      const veinRidge = veinWave * 0.012 * smoothstep(0.06, 0.20, u) * (1.0 - smoothstep(0.85, 1.0, u));
      const y = 0.24 + camber + veinRidge;
      return [x, y, z];
    }

    // Helper: Hindwing silhouette (rounded scalloped fan overlapping beneath forewing trailing edge)
    function hindwingPoint(side, u, v) {
      // u: 0 (body root) -> 1 (outer scalloped rim), v: 0 (front edge tucked under forewing) -> 1 (rear inner lobe)
      const xRoot = 0.26;
      const maxSpan = 2.15;
      // Scalloped 3-lobe outer margin matching Image 1, 3, 4, 5
      const scallop = 1.0 + 0.045 * Math.sin(v * Math.PI * 3.0) * smoothstep(0.55, 1.0, u);
      const angle = lerp(-0.18, -1.28, v); // fans outward & strongly rearward
      const rSpan = maxSpan * Math.pow(Math.sin(lerp(0.18, 0.94, v) * Math.PI), 0.38) * scallop;
      const x = side * (xRoot + u * rSpan * Math.cos(angle));
      const z = -0.22 + u * rSpan * Math.sin(angle) - 0.34 * v * (1.0 - u);
      const camber = 0.035 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI);
      const veinWave = Math.pow(0.5 + 0.5 * Math.cos(v * Math.PI * 12.0), 6.0);
      const veinRidge = veinWave * 0.009 * smoothstep(0.1, 0.3, u) * (1.0 - smoothstep(0.85, 1.0, u));
      const y = 0.14 + camber + veinRidge - 0.03 * u;
      return [x, y, z];
    }

    // Helper: Build thin double-sided solid wing membrane (top + bottom surface with beveled margin)
    function buildWingMesh(side, pointFn, mId, segU, segV, skinFn, thicknessScale) {
      const cols = segV + 1;
      const topBase = pos.length / 3;

      // Pass 1: Dorsal (top) surface, Pass 2: Ventral (bottom) surface
      for (let face = 0; face < 2; face++) {
        const sgn = face === 0 ? 1 : -1;
        const faceBase = pos.length / 3;
        for (let iu = 0; iu <= segU; iu++) {
          const u = iu / segU;
          for (let iv = 0; iv <= segV; iv++) {
            const v = iv / segV;
            const c = pointFn(side, u, v);
            // Central difference guarantees non-zero smooth normals right up to u=1 and v=1 wing edges!
            const u0 = Math.max(0, u - 0.008), u1 = Math.min(1, u + 0.008);
            const v0 = Math.max(0, v - 0.008), v1 = Math.min(1, v + 0.008);
            const tU = v3.sub(pointFn(side, u1, v), pointFn(side, u0, v));
            const tV = v3.sub(pointFn(side, u, v1), pointFn(side, u, v0));
            let wn = v3.norm(side > 0 ? v3.cross(tV, tU) : v3.cross(tU, tV));
            if (wn[1] < 0) wn = v3.scale(wn, -1);
            const halfT = thicknessScale * lerp(0.022, 0.006, Math.max(u, v * 0.7)) * Math.sin(clamp(u * 6.0, 0.25, Math.PI * 0.5));
            const wp = v3.add(c, v3.scale(wn, sgn * halfT));
            const sk = skinFn(u, v);
            const ao = lerp(0.76, 1.0, smoothstep(0.0, 0.28, u));
            // p1 encodes face side (1.0 = dorsal/back, 0.0 = ventral/front)
            pushVert(wp, v3.scale(wn, sgn), mId, face === 0 ? 1.0 : 0.0, ao, u, v, 0.0, wn, sk.j, sk.w);
          }
        }
        for (let iu = 0; iu < segU; iu++) {
          for (let iv = 0; iv < segV; iv++) {
            const a = faceBase + iu * cols + iv;
            const b = a + 1;
            const c = a + cols;
            const d = c + 1;
            const flip = (side < 0) !== (face === 1);
            if (!flip) {
              pushTri(a, b, c, false);
              pushTri(b, d, c, false);
            } else {
              pushTri(a, c, b, false);
              pushTri(b, c, d, false);
            }
          }
        }
      }
    }

    for (const s of [-1, 1]) {
      const wIn  = s > 0 ? BONE.WING_L_IN  : BONE.WING_R_IN;
      const wOut = s > 0 ? BONE.WING_L_OUT : BONE.WING_R_OUT;
      const hw   = s > 0 ? BONE.HINDWING_L : BONE.HINDWING_R;

      const foreSkin = (u) => {
        const w2 = smoothstep(0.40, 0.80, u);
        return { j: [wIn, wOut, 0, 0], w: [1 - w2, w2, 0, 0] };
      };
      const hindSkin = () => ({ j: [hw, 0, 0, 0], w: [1, 0, 0, 0] });

      // Forewing Membrane (sleek thin double-sided membrane with clean edge normals)
      buildWingMesh(s, forewingPoint, MAT.FOREWING, lowPoly ? 26 : 40, lowPoly ? 18 : 28, foreSkin, 0.42);
      // Hindwing Membrane
      buildWingMesh(s, hindwingPoint, MAT.HINDWING, lowPoly ? 18 : 26, lowPoly ? 14 : 20, hindSkin, 0.36);

      // Thick Plush Cream-Yellow Furry Leading Edge Ridge (前緣粗毛邊 — Image 1, 2, 3, 4)
      const leadSteps = lowPoly ? 18 : 28;
      const leadPts = [];
      const leadRads = [];
      for (let i = 0; i <= leadSteps; i++) {
        const u = i / leadSteps;
        const p = forewingPoint(s, u, 0.0);
        // Slightly raised/forward plush ridge hugging the front edge
        leadPts.push([p[0], p[1] + 0.004, p[2] + 0.022 * (1.0 - 0.5 * u)]);
        const r = lerp(0.098, 0.026, Math.pow(u, 0.78));
        leadRads.push([r * 1.12, r * 0.85]);
      }
      addTube(
        leadPts,
        leadRads,
        lowPoly ? 10 : 14,
        (wp, wn, t) => ({
          mId: MAT.FUR_YELLOW,
          p1: t,
          ao: lerp(0.75, 1.0, smoothstep(0.0, 0.2, t)),
          furLen: lerp(0.062, 0.032, t),
          comb: [s * 0.72, 0.15, -0.68] // combed diagonally backward along leading edge!
        }),
        (t) => foreSkin(t),
        true,
        true
      );

      // ICONIC WING-ROOT FEATHERY PLUMES (翅根白色→天藍色羽狀絨毛叢 — sleek flat overlapping feathered collar!)
      const blueCount = lowPoly ? 11 : 16;
      for (let face = 0; face < 2; face++) {
        const yOff = face === 0 ? 0.028 : -0.028;
        const upN = [0, face === 0 ? 1 : -1, 0];
        for (let k = 0; k < blueCount; k++) {
          const kf = k / (blueCount - 1); // 0 = near leading edge, 1 = toward hindwing
          const uStart = lerp(0.11, 0.04, kf);
          const vStart = lerp(0.06, 0.90, kf);
          const rootP = forewingPoint(s, uStart, vStart);
          rootP[1] += yOff;

          const targetU = lerp(0.39, 0.26, kf) + 0.042 * Math.sin(k * 2.5);
          const targetV = clamp(vStart + lerp(0.01, 0.11, kf), 0.03, 0.98);
          const tipP = forewingPoint(s, targetU, targetV);
          tipP[1] += yOff * 0.45;

          const dir = v3.sub(tipP, rootP);
          const pLen = v3.len(dir) * lerp(1.06, 0.90, kf);
          const sk = foreSkin(uStart * 0.8 + 0.15);
          addFurPlume(
            rootP,
            dir,
            upN,
            pLen,
            lerp(0.28, 0.22, kf),
            0.026,
            MAT.PLUME_BLUE,
            0.12,
            0.048,
            sk.j,
            sk.w
          );
        }

        // Layer B: Inner overlapping creamy-white fluffy plumes right against the thorax shoulder!
        const whiteCount = lowPoly ? 10 : 14;
        for (let k = 0; k < whiteCount; k++) {
          const kf = k / (whiteCount - 1);
          const rootP = [s * 0.30, 0.19 + yOff * 1.35 - kf * 0.14, lerp(0.46, -0.44, kf)];
          const targetU = lerp(0.24, 0.16, kf) + 0.024 * Math.cos(k * 3.1);
          const targetV = lerp(0.08, 0.92, kf);
          const tipP = forewingPoint(s, targetU, targetV);
          tipP[1] += yOff * 0.90;

          const dir = v3.sub(tipP, rootP);
          const pLen = v3.len(dir) * 1.06;
          const sk = foreSkin(0.10);
          addFurPlume(
            rootP,
            dir,
            upN,
            pLen,
            lerp(0.30, 0.22, kf),
            0.036,
            MAT.FUR_WHITE,
            0.88,
            0.056,
            sk.j,
            sk.w
          );
        }
      }
    }

    const mesh = {
      positions: new Float32Array(pos),
      normals: new Float32Array(nrm),
      matData: new Float32Array(mat),
      uvs: new Float32Array(uvs),
      furData: new Float32Array(fur),
      joints: new Float32Array(jnt),
      weights: new Float32Array(wgt),
      indices: new Uint32Array(idx),
      furIndices: new Uint32Array(furIdx)
    };

    return { skeleton, mesh };
  }

  // ======================== 16-Bone Articulated Combat Mothra Leo Animator ========================
  class MothraImagoAnimator {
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
      this.mode = 'hover'; // Standalone preview mode ('hover' | 'statue' | 'crossLaser' | 'pileload' | 'mirage' | 'excelDash' | 'shineStrike')
      this.flapPhase = 0;
      this.scalePower = 0;
      this.foreheadWorldPos = [0, 0.25, 1.18];
      this.abdomenWorldPos = [0, -0.35, -0.45];

      // Aerial Hover & 5-Flap Buoyant Moth Glide System (high 11.5m relative ceiling for hills, Himeji & skyscrapers!)
      this.flight = {
        airborne: true,
        hoverHeight: 1.75,
        maxHeight: 11.5,
        velY: 0,
        energy: 100,
        maxEnergy: 100,
        flapCooldown: 0
      };

      // LMB: 超越突擊 (Excel Dash — short charge -> Mach 85 forward strike!)
      this.excelDash = {
        active: false, timer: 0, chargeDur: 0.16, dashDur: 0.44, duration: 0.86,
        cooldown: 1.40, cooldownLeft: 0, hitEmitted: false, dirX: 0, dirZ: 1
      };

      // RMB: 十字熱光線 (Cross Heat Laser — single-shot tri-node rainbow laser bolt!)
      this.crossLaser = {
        state: 'idle', timer: 0, chargeDuration: 0.06, fireDuration: 0.18, coolDuration: 0.06,
        cooldown: 0.36, cooldownLeft: 0, beamPower: 0, shotEmitted: false,
        muzzleWorldPos: [0, 1.9, 1.1], beamDirWorld: [0, 0, 1]
      };

      // Q: 蜃樓幻影 (Illusion Mirage — spawns 24 swarming exploding mini-moths!)
      this.mirage = {
        active: false, timer: 0, duration: 0.55, cooldown: 11.0, cooldownLeft: 0, spawned: false
      };

      // E: 反光鱗粉鏡壁 (Reflective Scale Barrier — 70% DMG reduction + beam reflect!)
      this.mirror = {
        active: false, timer: 0, duration: 2.20, cooldown: 9.0, cooldownLeft: 0, glow: 0, reflectCooldown: 0
      };

      // F: ★ 閃耀強襲爆裂 (Shine Strike Buster — Energy-bar Ultimate ~1 cast per battle!)
      this.shineStrike = {
        ultEnergy: 0, maxUltEnergy: 100,
        active: false, timer: 0, telegraphDur: 1.25, beamDur: 1.55, duration: 2.80,
        targetPos: [0, 0, 0], strikeApplied: false
      };

      // V: 神獸鳴叫
      this.roar = { active: false, timer: 0, duration: 1.95 };

      // Shared Arena Status States
      this.down = { active: false, fatal: false, timer: 0, duration: 2.6 };
      this.flinch = { active: false, timer: 0, duration: 0.34, intensity: 0 };
      this.freeze = { active: false, timer: 0, duration: 0, level: 0, immuneTimer: 0, dmgAccum: 0 };
      this.gravLift = { active: false, timer: 0, duration: 0, slamFall: false, velY: 0 };
      this.launchVel = [0, 0, 0];
      this.lastCombatEvents = { dashHits: [], laserShots: [], mirages: [], shineStrikes: [], slams: [] };

      this.update(0.016);
    }

    setMode(m) {
      this.mode = m || 'hover';
    }

    revive() {
      this.down.active = false; this.down.fatal = false; this.down.timer = 0;
      this.flinch.active = false; this.flinch.timer = 0; this.flinch.intensity = 0;
      this.freeze.active = false; this.freeze.timer = 0; this.freeze.level = 0; this.freeze.immuneTimer = 0; this.freeze.dmgAccum = 0;
      this.gravLift.active = false; this.gravLift.slamFall = false; this.gravLift.timer = 0; this.gravLift.velY = 0;
      this.excelDash.active = false; this.excelDash.timer = 0; this.excelDash.cooldownLeft = 0; this.excelDash.hitEmitted = false;
      this.crossLaser.state = 'idle'; this.crossLaser.timer = 0; this.crossLaser.cooldownLeft = 0; this.crossLaser.beamPower = 0; this.crossLaser.shotEmitted = false;
      this.mirage.active = false; this.mirage.timer = 0; this.mirage.cooldownLeft = 0; this.mirage.spawned = false;
      this.mirror.active = false; this.mirror.timer = 0; this.mirror.cooldownLeft = 0; this.mirror.glow = 0; this.mirror.reflectCooldown = 0;
      this.shineStrike.active = false; this.shineStrike.timer = 0; this.shineStrike.strikeApplied = false; this.shineStrike.ultEnergy = 0;
      this.roar.active = false; this.roar.timer = 0;
      this.flight.energy = this.flight.maxEnergy; this.flight.velY = 0; this.flight.flapCooldown = 0;
      this.launchVel = [0, 0, 0];
      this.pos[1] = (this.groundY || 0) + this.flight.hoverHeight;
    }

    isBusy() {
      return this.down.active || this.freeze.active || this.gravLift.active || this.shineStrike.active;
    }

    addUltEnergy(amount) {
      if (this.shineStrike.active) return;
      this.shineStrike.ultEnergy = clamp(this.shineStrike.ultEnergy + amount, 0, this.shineStrike.maxUltEnergy);
    }

    triggerRoar() {
      if (this.isBusy() || this.roar.active) return false;
      this.roar.active = true; this.roar.timer = 0;
      return true;
    }

    triggerExcelDash() {
      if (this.isBusy() || this.excelDash.active || this.excelDash.cooldownLeft > 0 || this.crossLaser.state !== 'idle' || this.mirage.active) return false;
      this.roar.active = false;
      this.excelDash.active = true;
      this.excelDash.timer = 0;
      this.excelDash.hitEmitted = false;
      this.excelDash.cooldownLeft = this.excelDash.cooldown;
      this.excelDash.dirX = Math.sin(this.yaw);
      this.excelDash.dirZ = Math.cos(this.yaw);
      return true;
    }

    triggerCrossLaser() {
      if (this.isBusy() || this.crossLaser.state !== 'idle' || this.crossLaser.cooldownLeft > 0 || this.excelDash.active || this.mirage.active) return false;
      this.roar.active = false;
      this.crossLaser.state = 'charging';
      this.crossLaser.timer = 0;
      this.crossLaser.shotEmitted = false;
      return true;
    }

    triggerMirage() {
      if (this.isBusy() || this.mirage.active || this.mirage.cooldownLeft > 0 || this.excelDash.active) return false;
      this.roar.active = false;
      this.mirage.active = true;
      this.mirage.timer = 0;
      this.mirage.spawned = false;
      this.mirage.cooldownLeft = this.mirage.cooldown;
      return true;
    }

    triggerMirror() {
      if (this.isBusy() || this.mirror.active || this.mirror.cooldownLeft > 0) return false;
      this.mirror.active = true;
      this.mirror.timer = 0;
      this.mirror.cooldownLeft = this.mirror.cooldown;
      this.mirror.reflectCooldown = 0;
      return true;
    }

    triggerShineStrike(targetWorldPos, forceAllow) {
      if (this.isBusy() || (!forceAllow && this.shineStrike.ultEnergy < this.shineStrike.maxUltEnergy)) return false;
      this.roar.active = false;
      this.excelDash.active = false;
      this.crossLaser.state = 'idle'; this.crossLaser.beamPower = 0;
      this.mirage.active = false;
      this.shineStrike.active = true;
      this.shineStrike.timer = 0;
      this.shineStrike.strikeApplied = false;
      this.shineStrike.ultEnergy = 0;
      const tx = targetWorldPos ? targetWorldPos[0] : (this.pos[0] + Math.sin(this.yaw) * 10.0);
      const ty = targetWorldPos ? targetWorldPos[1] : (this.groundY || 0);
      const tz = targetWorldPos ? targetWorldPos[2] : (this.pos[2] + Math.cos(this.yaw) * 10.0);
      this.shineStrike.targetPos = [tx, ty, tz];
      return true;
    }

    triggerFlap() {
      if (this.isBusy() || this.flight.flapCooldown > 0 || this.flight.energy < 18) return false;
      this.flight.energy = Math.max(0, this.flight.energy - 18);
      this.flight.velY = 6.8;
      this.flight.flapCooldown = 0.24;
      return true;
    }

    triggerFlinch(intensity) {
      if (this.down.active || this.freeze.active || this.mirror.active || this.shineStrike.active) return;
      this.flinch.active = true;
      this.flinch.timer = 0;
      this.flinch.intensity = clamp(intensity || 0.7, 0.2, 1.0);
    }

    triggerKnockdown(fatal) {
      this.excelDash.active = false;
      this.crossLaser.state = 'idle'; this.crossLaser.beamPower = 0;
      this.mirage.active = false;
      this.mirror.active = false;
      this.shineStrike.active = false;
      this.roar.active = false;
      this.down.active = true;
      this.down.fatal = !!fatal;
      this.down.timer = 0;
    }

    triggerFreeze(duration) {
      if (this.freeze.immuneTimer > 0 || this.down.fatal) return false;
      this.excelDash.active = false;
      this.crossLaser.state = 'idle'; this.crossLaser.beamPower = 0;
      this.shineStrike.active = false;
      this.freeze.active = true;
      this.freeze.timer = duration || 4.0;
      this.freeze.duration = duration || 4.0;
      this.freeze.dmgAccum = 0;
      return true;
    }

    breakFreeze() {
      if (!this.freeze.active) return;
      this.freeze.active = false;
      this.freeze.timer = 0;
      this.freeze.immuneTimer = 2.0;
      this.freeze.dmgAccum = 0;
    }

    triggerGravityLift(duration) {
      if (this.down.fatal || this.shineStrike.active) return false;
      this.excelDash.active = false;
      this.crossLaser.state = 'idle'; this.crossLaser.beamPower = 0;
      this.gravLift.active = true;
      this.gravLift.slamFall = false;
      this.gravLift.timer = 0;
      this.gravLift.duration = duration || 2.0;
      this.gravLift.velY = 0;
      return true;
    }

    triggerGravitySuspension(duration) {
      return this.triggerGravityLift(duration);
    }

    forceGravitySlam() {
      if (!this.gravLift.active) return;
      this.gravLift.slamFall = true;
      this.gravLift.velY = -14.0;
    }

    applyLaunch(vx, vy, vz) {
      this.launchVel[0] += vx || 0;
      this.launchVel[2] += vz || 0;
      if (vy) this.flight.velY += vy * 2.5;
    }

    applyLaunchImpulse(vx, vz, liftY) {
      this.applyLaunch(vx, liftY, vz);
    }

    update(dt, input, buildings) {
      this.time += dt;
      this.lastCombatEvents = { dashHits: [], laserShots: [], mirages: [], shineStrikes: [], slams: [] };

      const hasArenaInput = (input !== undefined && input !== null);
      const inp = input || {};
      if (typeof inp.groundY === 'number') this.groundY = inp.groundY;
      if (typeof inp.waterDepth === 'number') this.waterDepth = inp.waterDepth;
      if (typeof inp.aimPitch === 'number') this.aimPitch = lerp(this.aimPitch, clamp(inp.aimPitch, -0.55, 1.00), 1.0 - Math.exp(-9.0 * dt));

      // Cooldowns & timers
      if (this.excelDash.cooldownLeft > 0) this.excelDash.cooldownLeft = Math.max(0, this.excelDash.cooldownLeft - dt);
      if (this.crossLaser.cooldownLeft > 0) this.crossLaser.cooldownLeft = Math.max(0, this.crossLaser.cooldownLeft - dt);
      if (this.mirage.cooldownLeft > 0) this.mirage.cooldownLeft = Math.max(0, this.mirage.cooldownLeft - dt);
      if (this.mirror.cooldownLeft > 0) this.mirror.cooldownLeft = Math.max(0, this.mirror.cooldownLeft - dt);
      if (this.mirror.reflectCooldown > 0) this.mirror.reflectCooldown = Math.max(0, this.mirror.reflectCooldown - dt);
      if (this.flight.flapCooldown > 0) this.flight.flapCooldown = Math.max(0, this.flight.flapCooldown - dt);

      // Mirror barrier active timer
      if (this.mirror.active) {
        this.mirror.timer += dt;
        if (this.mirror.timer >= this.mirror.duration) {
          this.mirror.active = false;
          this.mirror.timer = 0;
        }
      }
      this.mirror.glow = lerp(this.mirror.glow, this.mirror.active ? 1.0 : 0.0, 1.0 - Math.exp(-10.0 * dt));

      // Freeze status
      if (this.freeze.immuneTimer > 0) this.freeze.immuneTimer = Math.max(0, this.freeze.immuneTimer - dt);
      if (this.freeze.active) {
        this.freeze.timer -= dt;
        if (this.freeze.timer <= 0) this.breakFreeze();
      }
      this.freeze.level = lerp(this.freeze.level, this.freeze.active ? 1.0 : 0.0, 1.0 - Math.exp(-8.0 * dt));

      // Flinch & Knockdown
      if (this.flinch.active) {
        this.flinch.timer += dt;
        if (this.flinch.timer >= this.flinch.duration) { this.flinch.active = false; this.flinch.timer = 0; }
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
          this.pos[1] = lerp(this.pos[1], this.groundY + 4.4, 1.0 - Math.exp(-3.6 * dt));
          if (this.gravLift.timer >= this.gravLift.duration + 0.35) this.forceGravitySlam();
        } else {
          this.gravLift.velY -= 26.0 * dt;
          this.pos[1] += this.gravLift.velY * dt;
          if (this.pos[1] <= this.groundY + 0.35) {
            this.pos[1] = this.groundY + 0.35;
            this.gravLift.active = false;
            this.gravLift.slamFall = false;
            this.lastCombatEvents.slams.push({ pos: [this.pos[0], this.groundY, this.pos[2]], intensity: 1.0, type: 'gravitySlam' });
            this.triggerKnockdown(false);
          }
        }
      }

      const frozenOrCocoon = this.freeze.active || !!inp.cocooned;
      const locked = this.down.active || frozenOrCocoon || this.gravLift.active;

      // Arena Movement, Aerial Hover & Skill Physics
      let moveAmt = 0;
      if (hasArenaInput && !locked) {
        let vx = 0, vz = 0;
        const canSteer = !this.excelDash.active && !this.shineStrike.active;
        const speedMult = this.crossLaser.state === 'firing' ? 0.62 : 1.0;
        const baseSpd = 6.8 * speedMult;

        if (canSteer && (Math.abs(inp.worldMoveX || 0) > 0.04 || Math.abs(inp.worldMoveZ || 0) > 0.04)) {
          vx = inp.worldMoveX * baseSpd;
          vz = inp.worldMoveZ * baseSpd;
          moveAmt = Math.min(1, Math.hypot(inp.worldMoveX, inp.worldMoveZ));
          if (this.crossLaser.state === 'idle') {
            const desired = Math.atan2(inp.worldMoveX, inp.worldMoveZ);
            const diff = Math.atan2(Math.sin(desired - this.yaw), Math.cos(desired - this.yaw));
            this.yaw += diff * (1.0 - Math.exp(-8.5 * dt));
          }
        } else if (canSteer && (Math.abs(inp.forward || 0) > 0.04 || Math.abs(inp.turn || 0) > 0.04)) {
          this.yaw += (inp.turn || 0) * 3.0 * dt;
          const spd = baseSpd * (inp.forward || 0);
          vx = Math.sin(this.yaw) * spd;
          vz = Math.cos(this.yaw) * spd;
          moveAmt = Math.min(1, Math.abs(inp.forward || 0));
        }

        if (typeof inp.aimYaw === 'number' && (this.crossLaser.state !== 'idle' || this.mirage.active || this.shineStrike.active)) {
          const diff = Math.atan2(Math.sin(inp.aimYaw - this.yaw), Math.cos(inp.aimYaw - this.yaw));
          this.yaw += clamp(diff, -14.0 * dt, 14.0 * dt);
        }

        // LMB: 超越突擊 Mach Dash physics
        if (this.excelDash.active) {
          this.excelDash.timer += dt;
          const et = this.excelDash.timer;
          if (et < this.excelDash.chargeDur) {
            if (typeof inp.aimYaw === 'number') this.yaw = inp.aimYaw;
            this.excelDash.dirX = Math.sin(this.yaw);
            this.excelDash.dirZ = Math.cos(this.yaw);
          } else if (et < this.excelDash.chargeDur + this.excelDash.dashDur) {
            const u = (et - this.excelDash.chargeDur) / this.excelDash.dashDur;
            const dashSpd = 24.0 * Math.sin(u * Math.PI * 0.85 + 0.15);
            vx += this.excelDash.dirX * dashSpd;
            vz += this.excelDash.dirZ * dashSpd;
            if (!this.excelDash.hitEmitted && u >= 0.18) {
              this.excelDash.hitEmitted = true;
              this.lastCombatEvents.dashHits.push({
                pos: [this.pos[0] + this.excelDash.dirX * 2.2, this.pos[1], this.pos[2] + this.excelDash.dirZ * 2.2],
                dir: [this.excelDash.dirX, 0.12, this.excelDash.dirZ],
                dmg: 48,
                stagger: 24
              });
            }
          }
          if (et >= this.excelDash.duration) {
            this.excelDash.active = false;
            this.excelDash.timer = 0;
          }
        }

        // Altitude & 5-Flap Buoyant Moth Glide Balance
        const minH = this.groundY + this.flight.hoverHeight;
        const maxH = this.groundY + this.flight.maxHeight;
        if (this.shineStrike.active) {
          // Ascend majestically while channeling Shine Strike Buster!
          const wantY = this.groundY + 5.2;
          this.pos[1] = lerp(this.pos[1], wantY, 1.0 - Math.exp(-3.8 * dt));
          this.flight.velY = 0;
        } else {
          // Gentle aerodynamic moth glide on descent (4.0 gravity, smooth -2.15 m/s glide cap!)
          const grav = this.flight.velY > 0 ? 11.2 : (this.flight.energy > 0.5 ? 4.0 : 8.5);
          this.flight.velY -= grav * dt;
          if (this.flight.velY < -2.15 && this.flight.energy > 0.5) this.flight.velY = -2.15;
          this.pos[1] += this.flight.velY * dt;
          if (this.pos[1] <= minH) {
            this.pos[1] = minH;
            this.flight.velY = 0;
            this.flight.energy = Math.min(this.flight.maxEnergy, this.flight.energy + 34.0 * dt);
          } else {
            if (this.pos[1] > maxH) { this.pos[1] = maxH; this.flight.velY = Math.min(0, this.flight.velY); }
            this.flight.energy = Math.max(0, this.flight.energy - 3.8 * dt);
          }
        }

        // Apply launch impulse
        vx += this.launchVel[0];
        vz += this.launchVel[2];
        const lDamp = Math.exp(-5.0 * dt);
        this.launchVel[0] *= lDamp;
        this.launchVel[2] *= lDamp;

        let nx = clamp(this.pos[0] + vx * dt, -36, 36);
        let nz = clamp(this.pos[2] + vz * dt, -36, 36);
        // Building collision only when hovering low below rooftop
        if (buildings && buildings.length) {
          const rad = 1.35;
          for (let i = 0; i < buildings.length; i++) {
            const b = buildings[i];
            if (b.destroyed || b.kind === 'tree' || this.pos[1] >= (b.baseY || 0) + b.h - 0.65) continue;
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
        // Knocked down / frozen drops down to ground level!
        const dropY = this.down.active ? (this.groundY + 0.42) : (this.groundY + 0.85);
        this.pos[1] = lerp(this.pos[1], dropY, 1.0 - Math.exp(-8.0 * dt));
      }

      // Advance Cross Heat Laser state machine (RMB Single-Shot Tri-Node Rainbow Bolt!)
      if (this.crossLaser.state !== 'idle') {
        if (frozenOrCocoon || this.down.active) {
          this.crossLaser.state = 'idle'; this.crossLaser.beamPower = 0;
        } else {
          this.crossLaser.timer += dt;
          if (this.crossLaser.state === 'charging') {
            this.crossLaser.beamPower = 0;
            if (this.crossLaser.timer >= this.crossLaser.chargeDuration) {
              this.crossLaser.state = 'firing'; this.crossLaser.timer = 0;
            }
          } else if (this.crossLaser.state === 'firing') {
            const u = clamp(this.crossLaser.timer / this.crossLaser.fireDuration, 0, 1);
            this.crossLaser.beamPower = Math.sin(clamp(u * 4.0, 0, 1) * Math.PI * 0.5) * (1.0 - u * 0.55);
            if (!this.crossLaser.shotEmitted) {
              this.crossLaser.shotEmitted = true;
              this.lastCombatEvents.laserShots.push({
                origin: this.crossLaser.muzzleWorldPos.slice(),
                dir: this.crossLaser.beamDirWorld.slice()
              });
            }
            if (this.crossLaser.timer >= this.crossLaser.fireDuration) {
              this.crossLaser.state = 'cooling'; this.crossLaser.timer = 0;
              this.crossLaser.beamPower = 0;
              this.crossLaser.cooldownLeft = this.crossLaser.cooldown;
            }
          } else if (this.crossLaser.state === 'cooling') {
            this.crossLaser.beamPower = 0;
            if (this.crossLaser.timer >= this.crossLaser.coolDuration) {
              this.crossLaser.state = 'idle'; this.crossLaser.timer = 0;
            }
          }
        }
      } else {
        this.crossLaser.beamPower = 0;
      }

      // Advance Illusion Mirage (Q)
      if (this.mirage.active) {
        this.mirage.timer += dt;
        if (!this.mirage.spawned && this.mirage.timer >= 0.18) {
          this.mirage.spawned = true;
          this.lastCombatEvents.mirages.push({ origin: this.pos.slice() });
        }
        if (this.mirage.timer >= this.mirage.duration) {
          this.mirage.active = false; this.mirage.timer = 0;
        }
      }

      // Advance Shine Strike Buster (F Ultimate!)
      if (this.shineStrike.active) {
        this.shineStrike.timer += dt;
        if (!this.shineStrike.strikeApplied && this.shineStrike.timer >= this.shineStrike.telegraphDur) {
          this.shineStrike.strikeApplied = true;
          this.lastCombatEvents.shineStrikes.push({ targetPos: this.shineStrike.targetPos.slice() });
        }
        if (this.shineStrike.timer >= this.shineStrike.duration) {
          this.shineStrike.active = false; this.shineStrike.timer = 0;
        }
      }

      // Advance Roar (V)
      if (this.roar.active) {
        this.roar.timer += dt;
        if (this.roar.timer >= this.roar.duration) { this.roar.active = false; this.roar.timer = 0; }
      }

      // ======================== Skeletal Pose Evaluation ========================
      const t = this.time;
      let effMode = hasArenaInput ? 'hover' : this.mode;
      if (hasArenaInput) {
        if (this.shineStrike.active) effMode = 'shineStrike';
        else if (this.excelDash.active) effMode = 'excelDash';
        else if (this.crossLaser.state === 'charging' || this.crossLaser.state === 'firing') effMode = 'crossLaser';
        else if (this.mirage.active) effMode = 'mirage';
      }

      let wingBaseDihedral = 0.56;
      let flapAmp = 0.28;
      let flapFreq = 4.2 + moveAmt * 2.2;
      let outerLag = 0.24;
      let hindAmp = 0.20;
      let bodyBobY = 0;
      let bodyPitch = -0.10 + moveAmt * 0.14;
      let headPitch = 0.08;
      let antWag = 0.07;
      let legTuck = 0.0;
      let abPitch = 0.0;
      let scaleTarget = this.mirror.active ? 0.85 : 0.0;

      if (this.down.active) {
        wingBaseDihedral = 0.08; flapAmp = 0.03; flapFreq = 1.5; outerLag = 0.02; hindAmp = 0.02;
        bodyPitch = 0.22; headPitch = 0.25; legTuck = 0.4;
      } else if (effMode === 'statue') {
        wingBaseDihedral = 0.64; flapAmp = 0.0; outerLag = 0.0; hindAmp = 0.0;
        bodyBobY = 0.0; bodyPitch = -0.12; headPitch = 0.10; antWag = 0.0; abPitch = 0.02;
      } else if (effMode === 'hover') {
        if (!frozenOrCocoon) this.flapPhase += dt * flapFreq;
        bodyBobY = -Math.sin(this.flapPhase - 0.55) * (hasArenaInput ? 0.10 : 0.14);
        bodyPitch = -0.12 + moveAmt * 0.16 + Math.sin(this.flapPhase - 0.3) * 0.04;
        headPitch = 0.10 - Math.sin(this.flapPhase) * 0.03;
        abPitch = 0.04 * Math.sin(this.flapPhase - 0.9);
        legTuck = 0.08 * Math.sin(this.flapPhase - 0.4);
      } else if (effMode === 'crossLaser') {
        wingBaseDihedral = 0.50; flapAmp = 0.16; flapFreq = 5.4; outerLag = 0.14; hindAmp = 0.12;
        this.flapPhase += dt * flapFreq;
        bodyBobY = hasArenaInput ? 0.04 : (0.10 + Math.sin(t * 4.0) * 0.04);
        bodyPitch = -0.04; headPitch = -this.aimPitch * 0.65; abPitch = 0.02; scaleTarget = 0.45;
      } else if (effMode === 'pileload' || effMode === 'scales') {
        wingBaseDihedral = 0.44; flapAmp = 0.14; flapFreq = 16.5; outerLag = 0.12; hindAmp = 0.10;
        this.flapPhase += dt * flapFreq;
        bodyBobY = 0.65 + Math.sin(t * 3.2) * 0.06; bodyPitch = -0.22; headPitch = 0.14; abPitch = -0.18; scaleTarget = 1.0;
      } else if (effMode === 'mirage') {
        wingBaseDihedral = 0.40; flapAmp = 0.34; flapFreq = 7.8; outerLag = 0.28; hindAmp = 0.24;
        this.flapPhase += dt * flapFreq;
        bodyBobY = hasArenaInput ? 0.06 : (0.15 + Math.sin(t * 4.5) * 0.12);
        bodyPitch = 0.08; headPitch = -0.05; abPitch = -0.04; scaleTarget = 0.85;
      } else if (effMode === 'excelDash' || effMode === 'dive') {
        wingBaseDihedral = 0.22; flapAmp = 0.06; flapFreq = 22.0; outerLag = 0.08; hindAmp = 0.05;
        this.flapPhase += dt * flapFreq;
        bodyBobY = Math.sin(t * 24.0) * 0.03; bodyPitch = 0.34; headPitch = -0.22; abPitch = -0.10; legTuck = 0.35; scaleTarget = 0.90;
      } else if (effMode === 'shineStrike') {
        wingBaseDihedral = 0.56; flapAmp = 0.10; flapFreq = 13.0; outerLag = 0.10; hindAmp = 0.08;
        this.flapPhase += dt * flapFreq;
        bodyBobY = hasArenaInput ? (Math.sin(t * 5.0) * 0.08) : (1.65 + Math.sin(t * 3.0) * 0.06);
        bodyPitch = -0.18; headPitch = 0.14; abPitch = -0.06; scaleTarget = 1.0;
      }

      if (this.flinch.active) {
        const fu = Math.sin((this.flinch.timer / this.flinch.duration) * Math.PI);
        bodyPitch -= fu * 0.32 * this.flinch.intensity;
      }
      if (this.roar.active) {
        const ru = Math.sin((this.roar.timer / this.roar.duration) * Math.PI);
        bodyPitch -= ru * 0.28;
        wingBaseDihedral += ru * 0.18;
      }

      this.scalePower = lerp(this.scalePower, scaleTarget, 1.0 - Math.exp(-5.0 * dt));

      const fp = this.flapPhase;
      const flapIn = wingBaseDihedral + Math.sin(fp) * flapAmp;
      const flapOut = -Math.cos(fp) * outerLag + (effMode === 'statue' ? 0.05 : 0.0);
      const wingSweepY = (effMode === 'excelDash' || effMode === 'dive') ? 0.54 : (effMode === 'shineStrike' ? -0.14 : 0.06);
      const wingPitchX = effMode === 'statue' ? -0.38 : ((effMode === 'excelDash' || effMode === 'dive') ? 0.08 : (-0.30 + Math.cos(fp) * 0.14));
      const hindFlap = wingBaseDihedral * 0.42 + Math.sin(fp - 0.35) * hindAmp;

      const rot = Array.from({ length: BONE.COUNT }, () => [0, 0, 0]);
      const transOff = Array.from({ length: BONE.COUNT }, () => [0, 0, 0]);

      const rollBank = this.down.active ? 0.35 : (Math.sin(t * 1.4) * (effMode === 'statue' ? 0 : 0.03));
      transOff[BONE.THORAX] = [0, bodyBobY, 0];
      rot[BONE.THORAX] = [bodyPitch, 0, rollBank];
      rot[BONE.HEAD]   = [headPitch, Math.sin(t * 1.9) * (effMode === 'statue' ? 0 : 0.06), 0];

      rot[BONE.ANTENNA_L] = [Math.sin(t * 4.2) * antWag,  Math.cos(t * 3.1) * antWag,  0.04];
      rot[BONE.ANTENNA_R] = [Math.sin(t * 4.2 + 0.7) * antWag, -Math.cos(t * 3.1 + 0.5) * antWag, -0.04];

      rot[BONE.ABDOMEN_1] = [abPitch, 0, 0];
      rot[BONE.ABDOMEN_2] = [abPitch * 1.35, 0, 0];

      rot[BONE.WING_L_IN]  = [wingPitchX, -wingSweepY,  flapIn];
      rot[BONE.WING_L_OUT] = [0, 0, flapOut];
      rot[BONE.HINDWING_L] = [wingPitchX * 0.88, -wingSweepY * 0.4, hindFlap];

      rot[BONE.WING_R_IN]  = [wingPitchX,  wingSweepY, -flapIn];
      rot[BONE.WING_R_OUT] = [0, 0, -flapOut];
      rot[BONE.HINDWING_R] = [wingPitchX * 0.88,  wingSweepY * 0.4, -hindFlap];

      rot[BONE.LEG_F] = [legTuck + Math.sin(t * 2.8) * (effMode === 'statue' ? 0 : 0.04), 0, 0];
      rot[BONE.LEG_M] = [legTuck + Math.sin(t * 2.8 + 0.9) * (effMode === 'statue' ? 0 : 0.04), 0, 0];
      rot[BONE.LEG_B] = [legTuck + Math.sin(t * 2.8 + 1.8) * (effMode === 'statue' ? 0 : 0.04), 0, 0];

      const rootM = m4.fromTRS(this.pos, 0, this.yaw, 0);
      const sc = this.worldScale;
      if (sc !== 1.0) {
        for (let c = 0; c < 3; c++) {
          rootM[c * 4 + 0] *= sc;
          rootM[c * 4 + 1] *= sc;
          rootM[c * 4 + 2] *= sc;
        }
      }
      this.worldMatrices[BONE.ROOT].set(rootM);

      const defs = this.skeleton.defs;
      const invBind = this.skeleton.invBind;
      for (let i = 1; i < BONE.COUNT; i++) {
        const d = defs[i];
        const o = transOff[i];
        const r = rot[i];
        const local = m4.fromTRS([d.pos[0] + o[0], d.pos[1] + o[1], d.pos[2] + o[2]], r[0], r[1], r[2]);
        m4.mul(this.worldMatrices[d.parent], local, this.worldMatrices[i]);
      }

      const tmp = new Float32Array(16);
      for (let i = 0; i < BONE.COUNT; i++) {
        m4.mul(this.worldMatrices[i], invBind[i], tmp);
        this.skinMatrices.set(tmp, i * 16);
      }

      this.foreheadWorldPos = m4.transformPoint(this.worldMatrices[BONE.HEAD], [0, 0.18, 0.36]);
      this.abdomenWorldPos = m4.transformPoint(this.worldMatrices[BONE.ABDOMEN_1], [0, -0.30, -0.10]);
      this.crossLaser.muzzleWorldPos = this.foreheadWorldPos.slice();
      const cp = Math.cos(this.aimPitch);
      // Note: cam.pitch > 0 means camera is above looking DOWN, so beam vertical pitch is -aimPitch!
      this.crossLaser.beamDirWorld = v3.norm([Math.sin(this.yaw) * cp, -Math.sin(this.aimPitch), Math.cos(this.yaw) * cp]);
    }
  }

  return {
    MAT,
    BONE,
    createSkeleton,
    buildMothraImagoGeometry,
    MothraImagoAnimator
  };
});
