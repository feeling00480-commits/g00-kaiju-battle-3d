/**
 * Realistic Kaiju Godzilla 3D Skinned Mesh, IK Locomotion & Atomic Breath Engine
 * Refined per user redline draw-over:
 * 1. Slightly domed cranium/skull roof + seamless neck-to-head dorsal curve (zero step/notch)
 * 2. Thicker, fuller dorsal torso & smooth continuous catenary tail curve
 * 3. Lowered, subtler pectoral chest + slightly convex heavy kaiju belly ("胸肌降低減少凸出、肚子微凸")
 * 4. Moderated stout sawtooth jagged dorsal fins (~45% height of oversized spires, matching redline profile)
 * 5. Atomic Breath (charcoal -> tail-to-neck blue -> beam) + Post-Blast Bellows-Fanned Chest Charcoal Red Glow
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.GodzillaEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAT = {
    SKIN: 0.0,
    BELLY: 1.0,
    DORSAL: 2.0,
    TEETH_CLAW: 3.0,
    MOUTH_IN: 4.0,
    EYE: 5.0
  };

  const BONE = {
    ROOT: 0,
    PELVIS: 1,
    SPINE: 2,
    CHEST: 3,
    NECK1: 4,
    NECK2: 5,
    HEAD: 6,
    JAW: 7,
    TAIL0: 8,
    TAIL1: 9,
    TAIL2: 10,
    TAIL3: 11,
    TAIL4: 12,
    TAIL5: 13,
    TAIL6: 14,
    TAIL7: 15,
    SHOULDER_L: 16,
    ELBOW_L: 17,
    HAND_L: 18,
    SHOULDER_R: 19,
    ELBOW_R: 20,
    HAND_R: 21,
    HIP_L: 22,
    KNEE_L: 23,
    ANKLE_L: 24,
    HIP_R: 25,
    KNEE_R: 26,
    ANKLE_R: 27,
    COUNT: 28
  };

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smoothstep = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0 || 1e-6), 0, 1);
    return t * t * (3 - 2 * t);
  };

  const v3 = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    lerp: (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)],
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
    },
    dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  };

  const m4 = {
    identity: () => {
      const o = new Float32Array(16);
      o[0] = o[5] = o[10] = o[15] = 1;
      return o;
    },
    copy: (src, dst) => {
      dst = dst || new Float32Array(16);
      dst.set(src);
      return dst;
    },
    mul: (a, b, out) => {
      out = out || new Float32Array(16);
      const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
      const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
      const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
      const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
      for (let c = 0; c < 4; c++) {
        const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
        out[c * 4]     = a00 * b0 + a10 * b1 + a20 * b2 + a30 * b3;
        out[c * 4 + 1] = a01 * b0 + a11 * b1 + a21 * b2 + a31 * b3;
        out[c * 4 + 2] = a02 * b0 + a12 * b1 + a22 * b2 + a32 * b3;
        out[c * 4 + 3] = a03 * b0 + a13 * b1 + a23 * b2 + a33 * b3;
      }
      return out;
    },
    fromTRS: (pos, rx, ry, rz, out) => {
      out = out || new Float32Array(16);
      const cx = Math.cos(rx), sx = Math.sin(rx);
      const cy = Math.cos(ry), sy = Math.sin(ry);
      const cz = Math.cos(rz), sz = Math.sin(rz);
      out[0] = cy * cz + sy * sx * sz;
      out[1] = cx * sz;
      out[2] = -sy * cz + cy * sx * sz;
      out[3] = 0;
      out[4] = -cy * sz + sy * sx * cz;
      out[5] = cx * cz;
      out[6] = sy * sz + cy * sx * cz;
      out[7] = 0;
      out[8] = sy * cx;
      out[9] = -sx;
      out[10] = cy * cx;
      out[11] = 0;
      out[12] = pos[0];
      out[13] = pos[1];
      out[14] = pos[2];
      out[15] = 1;
      return out;
    },
    fromBasisPos: (bx, by, bz, pos, out) => {
      out = out || new Float32Array(16);
      out[0] = bx[0]; out[1] = bx[1]; out[2] = bx[2]; out[3] = 0;
      out[4] = by[0]; out[5] = by[1]; out[6] = by[2]; out[7] = 0;
      out[8] = bz[0]; out[9] = bz[1]; out[10] = bz[2]; out[11] = 0;
      out[12] = pos[0]; out[13] = pos[1]; out[14] = pos[2]; out[15] = 1;
      return out;
    },
    invertRigid: (m, out) => {
      out = out || new Float32Array(16);
      const r00 = m[0], r01 = m[1], r02 = m[2];
      const r10 = m[4], r11 = m[5], r12 = m[6];
      const r20 = m[8], r21 = m[9], r22 = m[10];
      const tx = m[12], ty = m[13], tz = m[14];
      out[0] = r00; out[1] = r10; out[2] = r20; out[3] = 0;
      out[4] = r01; out[5] = r11; out[6] = r21; out[7] = 0;
      out[8] = r02; out[9] = r12; out[10] = r22; out[11] = 0;
      out[12] = -(r00 * tx + r01 * ty + r02 * tz);
      out[13] = -(r10 * tx + r11 * ty + r12 * tz);
      out[14] = -(r20 * tx + r21 * ty + r22 * tz);
      out[15] = 1;
      return out;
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

  // ======================== Skeleton Bind Pose ========================
  function createBindSkeleton() {
    const defs = [
      { id: BONE.ROOT,       name: 'root',       parent: -1,              pos: [0, 0, 0] },
      { id: BONE.PELVIS,     name: 'pelvis',     parent: BONE.ROOT,       pos: [0, 1.44, -0.26] },
      { id: BONE.SPINE,      name: 'spine',      parent: BONE.PELVIS,     pos: [0, 0.44, 0.22] },
      { id: BONE.CHEST,      name: 'chest',      parent: BONE.SPINE,      pos: [0, 0.48, 0.28] },
      { id: BONE.NECK1,      name: 'neck1',      parent: BONE.CHEST,      pos: [0, 0.46, 0.28] },
      { id: BONE.NECK2,      name: 'neck2',      parent: BONE.NECK1,      pos: [0, 0.32, 0.25] },
      { id: BONE.HEAD,       name: 'head',       parent: BONE.NECK2,      pos: [0, 0.10, 0.16] },
      { id: BONE.JAW,        name: 'jaw',        parent: BONE.HEAD,       pos: [0, -0.132, 0.024] },
      // Smoothly Curved 8-Segment Tail matching redline catenary sweep!
      { id: BONE.TAIL0,      name: 'tail0',      parent: BONE.PELVIS,     pos: [0, -0.28, -0.52] },
      { id: BONE.TAIL1,      name: 'tail1',      parent: BONE.TAIL0,      pos: [0, -0.26, -0.60] },
      { id: BONE.TAIL2,      name: 'tail2',      parent: BONE.TAIL1,      pos: [0, -0.22, -0.66] },
      { id: BONE.TAIL3,      name: 'tail3',      parent: BONE.TAIL2,      pos: [0, -0.17, -0.70] },
      { id: BONE.TAIL4,      name: 'tail4',      parent: BONE.TAIL3,      pos: [0, -0.11, -0.72] },
      { id: BONE.TAIL5,      name: 'tail5',      parent: BONE.TAIL4,      pos: [0, -0.05, -0.70] },
      { id: BONE.TAIL6,      name: 'tail6',      parent: BONE.TAIL5,      pos: [0, 0.03, -0.68] },
      { id: BONE.TAIL7,      name: 'tail7',      parent: BONE.TAIL6,      pos: [0, 0.10, -0.64] },
      // Left Arm (Positioned cleanly with lowered chest)
      { id: BONE.SHOULDER_L, name: 'shoulder_L', parent: BONE.CHEST,      pos: [0.64, 0.06, 0.04] },
      { id: BONE.ELBOW_L,    name: 'elbow_L',    parent: BONE.SHOULDER_L, pos: [0.26, -0.38, 0.08] },
      { id: BONE.HAND_L,     name: 'hand_L',     parent: BONE.ELBOW_L,    pos: [-0.05, -0.08, 0.44] },
      // Right Arm
      { id: BONE.SHOULDER_R, name: 'shoulder_R', parent: BONE.CHEST,      pos: [-0.64, 0.06, 0.04] },
      { id: BONE.ELBOW_R,    name: 'elbow_R',    parent: BONE.SHOULDER_R, pos: [-0.26, -0.38, 0.08] },
      { id: BONE.HAND_R,     name: 'hand_R',     parent: BONE.ELBOW_R,    pos: [0.05, -0.08, 0.44] },
      // Left Leg (Outward-Splayed Wide Kaiju Thunder-Thigh Stance)
      { id: BONE.HIP_L,      name: 'hip_L',      parent: BONE.PELVIS,     pos: [0.44, -0.02, 0.10] },
      { id: BONE.KNEE_L,     name: 'knee_L',     parent: BONE.HIP_L,      pos: [0.34, -0.58, 0.50] },
      { id: BONE.ANKLE_L,    name: 'ankle_L',    parent: BONE.KNEE_L,     pos: [0.02, -0.62, -0.26] },
      // Right Leg
      { id: BONE.HIP_R,      name: 'hip_R',      parent: BONE.PELVIS,     pos: [-0.44, -0.02, 0.10] },
      { id: BONE.KNEE_R,     name: 'knee_R',     parent: BONE.HIP_R,      pos: [-0.34, -0.58, 0.50] },
      { id: BONE.ANKLE_R,    name: 'ankle_R',    parent: BONE.KNEE_R,     pos: [-0.02, -0.62, -0.26] }
    ];

    const worldPos = new Array(BONE.COUNT);
    const bindWorld = new Array(BONE.COUNT);
    const invBind = new Array(BONE.COUNT);

    for (let i = 0; i < BONE.COUNT; i++) {
      const d = defs[i];
      const local = m4.fromTRS(d.pos, 0, 0, 0);
      bindWorld[i] = d.parent >= 0 ? m4.mul(bindWorld[d.parent], local) : local;
      worldPos[i] = [bindWorld[i][12], bindWorld[i][13], bindWorld[i][14]];
    }

    const computeExactLegPole = (hipId, kneeId, ankleId) => {
      const H = worldPos[hipId], K = worldPos[kneeId], A = worldPos[ankleId];
      const u = v3.sub(K, H);
      const d = v3.sub(A, H);
      const proj = v3.scale(d, v3.dot(u, d) / (v3.dot(d, d) || 1));
      return v3.norm(v3.sub(u, proj));
    };

    const poleL = computeExactLegPole(BONE.HIP_L, BONE.KNEE_L, BONE.ANKLE_L);
    const poleR = computeExactLegPole(BONE.HIP_R, BONE.KNEE_R, BONE.ANKLE_R);

    const alignLegBind = (hipId, kneeId, ankleId, pole) => {
      const H = worldPos[hipId], K = worldPos[kneeId], A = worldPos[ankleId];
      const buildSegFrame = (from, to) => {
        const upAxis = v3.scale(v3.norm(v3.sub(to, from)), -1);
        const bx = v3.norm(v3.cross(upAxis, pole));
        const bz = v3.norm(v3.cross(bx, upAxis));
        return m4.fromBasisPos(bx, upAxis, bz, from);
      };
      bindWorld[hipId] = buildSegFrame(H, K);
      bindWorld[kneeId] = buildSegFrame(K, A);
      bindWorld[ankleId] = m4.fromTRS(A, 0, 0, 0);
    };
    alignLegBind(BONE.HIP_L, BONE.KNEE_L, BONE.ANKLE_L, poleL);
    alignLegBind(BONE.HIP_R, BONE.KNEE_R, BONE.ANKLE_R, poleR);

    for (let i = 0; i < BONE.COUNT; i++) {
      invBind[i] = m4.invertRigid(bindWorld[i]);
    }

    return { defs, worldPos, bindWorld, invBind, poleL, poleR };
  }

  // ======================== Geometry Builder Accumulator ========================
  class MeshBuilder {
    constructor() {
      this.positions = [];
      this.matData = [];
      this.joints = [];
      this.weights = [];
      this.indices = [];
    }

    get vertCount() {
      return this.positions.length / 3;
    }

    addVertex(pos, matType, p1, p2, j4, w4) {
      const idx = this.vertCount;
      this.positions.push(pos[0], pos[1], pos[2]);
      this.matData.push(matType, p1 || 0, p2 === undefined ? 1.0 : p2);
      const ws = (w4[0] + w4[1] + w4[2] + w4[3]) || 1;
      this.joints.push(j4[0], j4[1], j4[2], j4[3]);
      this.weights.push(w4[0] / ws, w4[1] / ws, w4[2] / ws, w4[3] / ws);
      return idx;
    }

    addTri(a, b, c) {
      this.indices.push(a, b, c);
    }

    addQuad(v00, v01, v11, v10) {
      this.indices.push(v00, v01, v11, v00, v11, v10);
    }

    addLoft(stations, radialSegs, capStart, capEnd) {
      const nS = stations.length;
      const rings = [];
      let prevUp = stations[0].up ? v3.norm(stations[0].up) : [0, 1, 0];

      for (let i = 0; i < nS; i++) {
        const pPrev = stations[Math.max(0, i - 1)].center;
        const pNext = stations[Math.min(nS - 1, i + 1)].center;
        let T = v3.sub(pNext, pPrev);
        if (v3.len(T) < 1e-5) T = [0, 0, 1];
        T = v3.norm(T);

        let upHint = stations[i].up ? v3.norm(stations[i].up) : prevUp;
        if (Math.abs(v3.dot(T, upHint)) > 0.96) {
          upHint = Math.abs(T[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1];
        }
        const Bx = v3.norm(v3.cross(upHint, T));
        const By = v3.norm(v3.cross(T, Bx));
        prevUp = By;

        const st = stations[i];
        const ring = [];
        for (let j = 0; j < radialSegs; j++) {
          const theta = (j / radialSegs) * Math.PI * 2;
          let lx = Math.cos(theta) * st.rx;
          let ly = Math.sin(theta) * st.ry;
          let lz = 0;
          let mat = st.mat !== undefined ? st.mat : MAT.SKIN;
          let p1 = st.p1 || 0;
          let p2 = st.p2 !== undefined ? st.p2 : 1.0;

          if (st.shapeFn) {
            const mod = st.shapeFn(theta, lx, ly, i / (nS - 1));
            lx = mod.lx;
            ly = mod.ly;
            lz = mod.lz || 0;
            if (mod.mat !== undefined) mat = mod.mat;
            if (mod.p1 !== undefined) p1 = mod.p1;
            if (mod.p2 !== undefined) p2 = mod.p2;
          }

          const worldP = [
            st.center[0] + Bx[0] * lx + By[0] * ly + T[0] * lz,
            st.center[1] + Bx[1] * lx + By[1] * ly + T[1] * lz,
            st.center[2] + Bx[2] * lx + By[2] * ly + T[2] * lz
          ];
          ring.push(this.addVertex(worldP, mat, p1, p2, st.j4 || [0, 0, 0, 0], st.w4 || [1, 0, 0, 0]));
        }
        rings.push(ring);
      }

      for (let i = 0; i < nS - 1; i++) {
        for (let j = 0; j < radialSegs; j++) {
          const jn = (j + 1) % radialSegs;
          this.addQuad(rings[i][j], rings[i][jn], rings[i + 1][jn], rings[i + 1][j]);
        }
      }

      if (capStart) {
        const st0 = stations[0];
        const cIdx = this.addVertex(
          st0.center,
          st0.mat !== undefined ? st0.mat : MAT.SKIN,
          st0.p1 || 0,
          st0.p2 !== undefined ? st0.p2 : 1.0,
          st0.j4 || [0, 0, 0, 0],
          st0.w4 || [1, 0, 0, 0]
        );
        for (let j = 0; j < radialSegs; j++) {
          this.addTri(cIdx, rings[0][(j + 1) % radialSegs], rings[0][j]);
        }
      }

      if (capEnd) {
        const stE = stations[nS - 1];
        const cIdx = this.addVertex(
          stE.center,
          stE.mat !== undefined ? stE.mat : MAT.SKIN,
          stE.p1 || 0,
          stE.p2 !== undefined ? stE.p2 : 1.0,
          stE.j4 || [0, 0, 0, 0],
          stE.w4 || [1, 0, 0, 0]
        );
        for (let j = 0; j < radialSegs; j++) {
          this.addTri(cIdx, rings[nS - 1][j], rings[nS - 1][(j + 1) % radialSegs]);
        }
      }
    }

    finalize() {
      const nV = this.vertCount;
      const pos = new Float32Array(this.positions);
      const normals = new Float32Array(nV * 3);
      const idx = new Uint32Array(this.indices);

      for (let i = 0; i < idx.length; i += 3) {
        const i0 = idx[i] * 3, i1 = idx[i + 1] * 3, i2 = idx[i + 2] * 3;
        const e1x = pos[i1] - pos[i0], e1y = pos[i1 + 1] - pos[i0 + 1], e1z = pos[i1 + 2] - pos[i0 + 2];
        const e2x = pos[i2] - pos[i0], e2y = pos[i2 + 1] - pos[i0 + 1], e2z = pos[i2 + 2] - pos[i0 + 2];
        const nx = e1y * e2z - e1z * e2y;
        const ny = e1z * e2x - e1x * e2z;
        const nz = e1x * e2y - e1y * e2x;
        normals[i0] += nx; normals[i0 + 1] += ny; normals[i0 + 2] += nz;
        normals[i1] += nx; normals[i1 + 1] += ny; normals[i1 + 2] += nz;
        normals[i2] += nx; normals[i2 + 1] += ny; normals[i2 + 2] += nz;
      }

      for (let v = 0; v < nV; v++) {
        const o = v * 3;
        const l = Math.hypot(normals[o], normals[o + 1], normals[o + 2]) || 1;
        normals[o] /= l;
        normals[o + 1] /= l;
        normals[o + 2] /= l;
      }

      return {
        vertexCount: nV,
        triangleCount: idx.length / 3,
        positions: pos,
        normals,
        matData: new Float32Array(this.matData),
        joints: new Uint8Array(this.joints),
        weights: new Float32Array(this.weights),
        indices: nV < 65535 ? new Uint16Array(this.indices) : idx
      };
    }
  }

  function chainSkinWeights(boneChain, s) {
    const f = clamp(s, 0, 1) * (boneChain.length - 1);
    const i0 = Math.min(boneChain.length - 2, Math.floor(f));
    const t = smoothstep(0, 1, f - i0);
    return {
      j4: [boneChain[i0], boneChain[i0 + 1], 0, 0],
      w4: [1 - t, t, 0, 0]
    };
  }

  // ======================== Redline-Matched Godzilla Geometry ========================
  function buildGodzillaGeometry() {
    const skel = createBindSkeleton();
    const wp = skel.worldPos;
    const mb = new MeshBuilder();

    // -------------------------------------------------------------------------
    // 1. CONTINUOUS BODY + THICK BACK + LOWERED CHEST + SLIGHTLY CONVEX BELLY
    //    + SMOOTH CATENARY TAIL CURVE (1:1 Matched to User Redline Overlay!)
    // -------------------------------------------------------------------------
    const axialBoneChain = [
      BONE.TAIL7, BONE.TAIL7, BONE.TAIL6, BONE.TAIL5, BONE.TAIL4, BONE.TAIL3,
      BONE.TAIL2, BONE.TAIL1, BONE.TAIL0, BONE.PELVIS, BONE.SPINE, BONE.CHEST,
      BONE.NECK1, BONE.NECK2
    ];

    // Monotonically smooth catenary tail -> thick sacral/lumbar back -> slightly convex heavy belly ->
    // lowered subtle chest -> tucked throat -> seamless nape tucked cleanly inside skull!
    const bodyKeyframes = [
      { y: 0.44, z: -5.66, rx: 0.050, ry: 0.058, bonePos: 0.00 }, // Smooth tail tip
      { y: 0.36, z: -5.18, rx: 0.088, ry: 0.098, bonePos: 0.08 },
      { y: 0.31, z: -4.58, rx: 0.138, ry: 0.152, bonePos: 0.16 },
      { y: 0.31, z: -3.92, rx: 0.198, ry: 0.218, bonePos: 0.24 },
      { y: 0.37, z: -3.24, rx: 0.268, ry: 0.296, bonePos: 0.32 },
      { y: 0.49, z: -2.54, rx: 0.348, ry: 0.382, bonePos: 0.40 },
      { y: 0.67, z: -1.86, rx: 0.432, ry: 0.472, bonePos: 0.48 },
      { y: 0.90, z: -1.22, rx: 0.510, ry: 0.558, bonePos: 0.56 }, // Smooth thick tail root (no kink!)
      { y: 1.16, z: -0.68, rx: 0.575, ry: 0.635, bonePos: 0.63 }, // Thick sacral transition
      { y: 1.44, z: -0.26, rx: 0.620, ry: 0.695, bonePos: 0.70 }, // Full heavy pelvis & convex lower belly!
      { y: 1.76, z: -0.02, rx: 0.625, ry: 0.685, bonePos: 0.76 }, // Heavy convex belly + thick muscular lumbar back!
      { y: 2.10, z: 0.16,  rx: 0.645, ry: 0.625, bonePos: 0.81 }, // Lowered subtle chest + thick mid-back!
      { y: 2.46, z: 0.34,  rx: 0.590, ry: 0.520, bonePos: 0.86 }, // Upper chest pulled back + meaty mid-back
      { y: 2.76, z: 0.54,  rx: 0.450, ry: 0.415, bonePos: 0.90 }, // Tucked concave throat + smooth lower-neck slope!
      { y: 3.01, z: 0.74,  rx: 0.322, ry: 0.330, bonePos: 0.94 }, // Smooth straight-sloping nape
      { y: 3.17, z: 0.90,  rx: 0.236, ry: 0.242, bonePos: 0.97 }, // Grazing tangent match with narrowed cranium (zero lump/step!)
      { y: 3.24, z: 1.01,  rx: 0.188, ry: 0.180, bonePos: 1.00 }  // Tucked cleanly inside cranium!
    ];

    const axialStations = [];
    const totalSub = 50;
    for (let sIdx = 0; sIdx <= totalSub; sIdx++) {
      const u = sIdx / totalSub;
      const kfFloat = u * (bodyKeyframes.length - 1);
      const k1 = Math.min(bodyKeyframes.length - 2, Math.floor(kfFloat));
      const k0 = Math.max(0, k1 - 1);
      const k2 = k1 + 1;
      const k3 = Math.min(bodyKeyframes.length - 1, k1 + 2);
      const t = kfFloat - k1;
      const catmull = (p0, p1, p2, p3) => {
        const t2 = t * t, t3 = t2 * t;
        return 0.5 * (
          2 * p1 + (-p0 + p2) * t +
          (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
          (-p0 + 3 * p1 - 3 * p2 + p3) * t3
        );
      };

      const cy = catmull(bodyKeyframes[k0].y, bodyKeyframes[k1].y, bodyKeyframes[k2].y, bodyKeyframes[k3].y);
      const cz = catmull(bodyKeyframes[k0].z, bodyKeyframes[k1].z, bodyKeyframes[k2].z, bodyKeyframes[k3].z);
      const rx = Math.max(0.03, catmull(bodyKeyframes[k0].rx, bodyKeyframes[k1].rx, bodyKeyframes[k2].rx, bodyKeyframes[k3].rx));
      const ry = Math.max(0.035, catmull(bodyKeyframes[k0].ry, bodyKeyframes[k1].ry, bodyKeyframes[k2].ry, bodyKeyframes[k3].ry));
      const bPos = lerp(bodyKeyframes[k1].bonePos, bodyKeyframes[k2].bonePos, t);
      const skin = chainSkinWeights(axialBoneChain, bPos);

      axialStations.push({
        center: [0, cy, cz],
        rx,
        ry,
        j4: skin.j4,
        w4: skin.w4,
        shapeFn: (theta, lx, ly) => {
          const ct = Math.cos(theta);    // +/-1 left/right
          const stSin = Math.sin(theta); // +1 dorsal (back/top), -1 ventral (front/belly/throat)

          // 1) Broad thick shoulder/latissimus mass on upper-mid back
          const latMask = Math.exp(-Math.pow((u - 0.80) / 0.085, 2));
          const latBulge = latMask * Math.pow(Math.abs(ct), 1.3) * (stSin > -0.30 ? 0.14 : 0.04);

          // 2) LOWERED & SUBTLER Pectorals ("胸肌位置降低並減少凸出"):
          const pecZone = Math.exp(-Math.pow((u - 0.795) / 0.042, 2)) * smoothstep(-0.22, -0.85, stSin);
          const pecPlate = Math.sin(clamp(Math.abs(ct) * 1.40, 0, 1) * Math.PI) - 0.22 * Math.exp(-Math.pow(ct / 0.13, 2));
          const pecBulge = pecZone * pecPlate * 0.072;

          // 3) Concave Tucked Throat & Upper Chest ("收斂上胸凸出") around u = 0.86..0.94:
          const throatTuck = Math.exp(-Math.pow((u - 0.895) / 0.052, 2)) * smoothstep(-0.20, -0.95, stSin) * 0.105;

          // 4) SLIGHTLY CONVEX HEAVY BELLY ("肚子微凸") around u = 0.69..0.75 (y ~ 1.40..1.85) with subtle diaphragm dip at u=0.765:
          const diaphragmDip = Math.exp(-Math.pow((u - 0.762) / 0.020, 2)) * smoothstep(-0.30, -0.92, stSin) * 0.032;
          const bellyZone = Math.exp(-Math.pow((u - 0.718) / 0.048, 2)) * smoothstep(-0.20, -0.92, stSin);
          const bellyRound = Math.cos(clamp(ct, -1, 1) * Math.PI * 0.36);
          const bellyBulge = bellyZone * bellyRound * 0.105 - diaphragmDip;

          // 5) THICKER MEATY DORSAL BACK (tapered out smoothly before neck so zero lump behind head!):
          const backThickZone = smoothstep(0.42, 0.70, u) * smoothstep(0.90, 0.76, u);
          const backPad = smoothstep(0.20, 1.0, stSin) * backThickZone * 0.135;

          // Segmented crocodilian ventral scute ripples & subtle tail rings
          const ventralMask = smoothstep(-0.30, -0.92, stSin);
          const scuteGrooves = ventralMask * Math.sin(u * 160.0) * 0.016 * (0.45 + 0.55 * smoothstep(0.15, 0.75, u));
          const tailRingCrease = smoothstep(0.60, 0.10, u) * Math.sin(u * 106.0) * 0.014 * rx;

          let modLx = lx * (1.0 + latBulge) + Math.sign(ct) * tailRingCrease;
          // Note: on front/ventral side (stSin < 0), subtracting from ly pushes vertex OUTWARD (+Z / down-front)!
          let modLy = ly + backPad - pecBulge - bellyBulge + throatTuck - scuteGrooves + (stSin < 0 ? -tailRingCrease : tailRingCrease);
          if (stSin < 0 && u < 0.65) modLy *= 0.93;

          // Align Chest Charcoal Ember Heat Mask to the lowered chest & upper belly (u ~ 0.80)!
          const chestAxial = Math.exp(-Math.pow((u - 0.805) / 0.095, 2));
          const chestFront = smoothstep(-0.08, -0.78, stSin);
          const emberMask = clamp(chestAxial * chestFront * (1.15 - 0.25 * Math.abs(ct)), 0, 1);

          const isBelly = ventralMask > 0.50 && u > 0.15;
          const creaseAO = clamp(1.0 - throatTuck * 3.0 + scuteGrooves * 7.5, 0.45, 1.15);

          return {
            lx: modLx,
            ly: modLy,
            lz: pecBulge * 0.35,
            mat: isBelly ? MAT.BELLY : MAT.SKIN,
            p1: emberMask,
            p2: creaseAO
          };
        }
      });
    }
    mb.addLoft(axialStations, 28, true, false);

    // -------------------------------------------------------------------------
    // 2. REDLINE-CALIBRATED SLEEK HEAD SCULPT WITH SEAMLESS OCCIPUT-TO-NAPE MERGE:
    //    - Zero top head spikes ("頭頂尖刺不要")
    //    - Slightly restored natural skull height ("頭型稍微回高一點")
    //    - Seamless grazing-angle occiput-to-nape merge ("把後腦後面那塊凸起的區域修順")
    //    - Retracted, thinner, sleeker lower jaw ("下巴收一點薄一點")
    // -------------------------------------------------------------------------
    const headOrigin = wp[BONE.HEAD];
    const jawOrigin = wp[BONE.JAW];
    const headSkinBlend = (zLocal) => {
      if (zLocal < -0.18) {
        const wN2 = smoothstep(-0.34, -0.18, zLocal);
        return { j4: [BONE.NECK2, BONE.NECK1, 0, 0], w4: [0.65 + 0.35 * wN2, 0.35 * (1 - wN2), 0, 0] };
      }
      const wHead = smoothstep(-0.18, 0.04, zLocal);
      return { j4: [BONE.HEAD, BONE.NECK2, 0, 0], w4: [wHead, 1 - wHead, 0, 0] };
    };

    const craniumProfiles = [
      { dz: -0.32, dy: -0.095,rx: 0.210, ry: 0.168 }, // Tucked deep inside neck loft along exact neck tangent (zero seam/step!)
      { dz: -0.19, dy: -0.018,rx: 0.230, ry: 0.186 }, // Seamless grazing occiput-to-nape transition (-8% X width!)
      { dz: -0.07, dy: 0.034, rx: 0.239, ry: 0.198 }, // Smoothly rounded-back occipital slope
      { dz: 0.03,  dy: 0.052, rx: 0.246, ry: 0.210 }, // Balanced cranium crown with ~8% narrower front width
      { dz: 0.11,  dy: 0.044, rx: 0.226, ry: 0.192 }, // Smooth frontal forehead slope
      { dz: 0.18,  dy: 0.028, rx: 0.193, ry: 0.162 }, // Crisp Godzilla brow plane
      { dz: 0.23,  dy: -0.002,rx: 0.123, ry: 0.114 }, // Crisp brow-to-snout transition WITHOUT concave dip
      { dz: 0.30,  dy: -0.004,rx: 0.131, ry: 0.110 }, // Level, full-bodied compact snout bridge
      { dz: 0.355, dy: -0.012,rx: 0.125, ry: 0.100 }, // Rounded rugose snout boss
      { dz: 0.390, dy: -0.028,rx: 0.101, ry: 0.080 }, // Blunt rounded nose front aligned to redline
      { dz: 0.408, dy: -0.050,rx: 0.068, ry: 0.052 }  // Retracted upper lip tip aligned 1:1 to redline!
    ];

    const headStations = craniumProfiles.map((p) => {
      const sk = headSkinBlend(p.dz);
      return {
        center: [headOrigin[0], headOrigin[1] + p.dy, headOrigin[2] + p.dz],
        rx: p.rx,
        ry: p.ry,
        up: [0, 1, 0],
        j4: sk.j4,
        w4: sk.w4,
        shapeFn: (theta, lx, ly) => {
          const ct = Math.cos(theta);
          const stSin = Math.sin(theta);
          let sx = lx;
          let sy = ly;
          let mat = MAT.SKIN;
          let p1 = 0.0;
          let p2 = 1.0;

          if (p.dz < 0.21) {
            // ~8% narrower front cheek & crown profile while preserving 100% of the side silhouette!
            const jugalFlare = smoothstep(-0.14, 0.02, p.dz) * Math.exp(-Math.pow((p.dz - 0.06) / 0.11, 2)) * Math.exp(-Math.pow((stSin + 0.16) / 0.26, 2));
            sx += Math.sign(ct) * jugalFlare * 0.043;
            if (stSin > 0.08) {
              const templeTaper = smoothstep(0.06, 0.21, p.dz) * smoothstep(0.08, 0.38, stSin) * (1.0 - smoothstep(0.45, 0.78, stSin));
              sx *= (1.0 - 0.26 * templeTaper);
              if (stSin > 0.25 && p.dz > -0.16) {
                const crownBlend = smoothstep(-0.16, 0.02, p.dz);
                sx += Math.sign(ct) * Math.pow(Math.abs(ct), 0.6) * smoothstep(0.30, 0.86, stSin) * 0.022 * crownBlend;
                sy *= 1.0 - 0.08 * Math.pow(smoothstep(0.25, 1.0, stSin), 1.4) * crownBlend;
              }
            }
          } else {
            // Keep dorsal snout bridge level & dip-free while giving eyes a 100% clear forward sightline!
            const preOrbitalTaper = smoothstep(0.14, 0.58, stSin) * smoothstep(0.32, 0.21, p.dz) * 0.18;
            const maxFlare = smoothstep(0.10, -0.45, stSin) * smoothstep(0.39, 0.20, p.dz) * 0.032;
            sx = sx * (1.0 - preOrbitalTaper) + Math.sign(ct) * (Math.pow(Math.abs(ct), 0.6) * p.rx * 0.15 + maxFlare);
          }

          // Deep Darkened Charcoal Eyelid / Orbital Socket Pocket around dz ~ 0.18
          const eyePocketZ = Math.exp(-Math.pow((p.dz - 0.180) / 0.050, 2));
          const eyePocketAng = Math.exp(-Math.pow((stSin - 0.28) / 0.22, 2)) * Math.exp(-Math.pow((Math.abs(ct) - 0.72) / 0.24, 2));
          sx -= Math.sign(ct) * eyePocketZ * eyePocketAng * 0.040;
          sy -= eyePocketZ * eyePocketAng * 0.018;
          p2 -= eyePocketZ * eyePocketAng * 0.78;

          // Subtle rugose reptilian snout scales
          if (stSin > -0.05 && p.dz > 0.19) {
            const wart = Math.sin(p.dz * 64.0) * Math.cos(ct * 8.0) * 0.006 + Math.cos(p.dz * 38.0) * 0.004;
            sy += wart * smoothstep(-0.05, 0.75, stSin);
          }

          // Upward-sweeping predatory mouth cleft + Recessed Dark Roof!
          if (stSin < -0.12 && p.dz > 0.03) {
            const smileSweep = lerp(-0.032, -0.078, smoothstep(0.04, 0.37, p.dz));
            const lipScallop = Math.sin(p.dz * 42.0) * 0.005;
            sy = (smileSweep + lipScallop) - p.dy + (stSin + 0.12) * 0.012;
            if (Math.abs(ct) < 0.76 && p.dz < 0.39) {
              sy += 0.036;
              p2 = 0.12;
            }
          }

          return { lx: sx, ly: sy, lz: 0, mat, p1, p2: clamp(p2, 0.12, 1.25) };
        }
      };
    });
    mb.addLoft(headStations, 32, false, true);

    // Dedicated Upper Palate / Oral Roof Liner (pure MAT.MOUTH_IN)
    mb.addLoft([
      { dz: 0.06, dy: -0.018, rx: 0.149, ry: 0.016 },
      { dz: 0.18, dy: -0.034, rx: 0.132, ry: 0.016 },
      { dz: 0.29, dy: -0.050, rx: 0.101, ry: 0.014 },
      { dz: 0.37, dy: -0.062, rx: 0.059, ry: 0.011 }
    ].map((p) => ({
      center: [headOrigin[0], headOrigin[1] + p.dy, headOrigin[2] + p.dz],
      rx: p.rx, ry: p.ry, up: [0, 1, 0], mat: MAT.MOUTH_IN, p1: 0.92, p2: 0.35,
      j4: [BONE.HEAD, 0, 0, 0], w4: [1, 0, 0, 0]
    })), 12, true, true);

    // Sleek Wet Pinkish-Crimson Upper Gum Line right along upper tooth roots
    for (const side of [-1, 1]) {
      const gumStations = [];
      for (let i = 0; i <= 7; i++) {
        const u = i / 7;
        const zR = lerp(0.08, 0.38, u);
        const lipY = lerp(-0.034, -0.074, smoothstep(0.0, 0.85, u));
        const wArch = lerp(0.171, 0.072, smoothstep(0.0, 0.80, u)) * (u > 0.80 ? lerp(1.0, 0.18, (u - 0.80) / 0.20) : 1.0);
        gumStations.push({
          center: [headOrigin[0] + side * wArch, headOrigin[1] + lipY, headOrigin[2] + zR],
          rx: 0.014,
          ry: 0.012,
          up: [0, 1, 0],
          mat: MAT.MOUTH_IN,
          p1: 0.36,
          p2: 0.90,
          j4: [BONE.HEAD, 0, 0, 0],
          w4: [1, 0, 0, 0]
        });
      }
      mb.addLoft(gumStations, 8, true, true);
    }

    // SLEEK LOW-PROFILE ANGRY V-BROW VISOR (-8% narrower X to match narrowed front face!)
    for (const side of [-1, 1]) {
      const browPath = [
        { p: [headOrigin[0] + side * 0.015, headOrigin[1] + 0.092, headOrigin[2] + 0.222], rx: 0.023, ry: 0.019 },
        { p: [headOrigin[0] + side * 0.066, headOrigin[1] + 0.114, headOrigin[2] + 0.215], rx: 0.033, ry: 0.023 },
        { p: [headOrigin[0] + side * 0.127, headOrigin[1] + 0.138, headOrigin[2] + 0.188], rx: 0.038, ry: 0.026 },
        { p: [headOrigin[0] + side * 0.182, headOrigin[1] + 0.154, headOrigin[2] + 0.132], rx: 0.033, ry: 0.023 },
        { p: [headOrigin[0] + side * 0.218, headOrigin[1] + 0.158, headOrigin[2] + 0.075], rx: 0.021, ry: 0.017 }
      ];
      mb.addLoft(browPath.map((b, idx) => ({
        center: b.p,
        rx: b.rx,
        ry: b.ry,
        up: [side * 0.35, 0.92, 0.15],
        j4: [BONE.HEAD, 0, 0, 0],
        w4: [1, 0, 0, 0],
        shapeFn: (th, lx, ly) => {
          const craggy = 1.0 + 0.18 * Math.cos(th * 4.0 + idx * 1.9);
          const outerEdge = (Math.cos(th) * side > 0.15 || Math.sin(th) < -0.2) ? 1.36 : 0.85;
          return { lx: lx * craggy, ly: ly * 0.78 * craggy, lz: 0, mat: MAT.SKIN, p1: 0, p2: outerEdge };
        }
      })), 10, true, true);
    }

    // FIERCE SMALL KAIJU EYES (-30% radius, tucked menacingly beneath brow ridge — Ref 5!)
    for (const side of [-1, 1]) {
      const eyeCenter = [headOrigin[0] + side * 0.135, headOrigin[1] + 0.088, headOrigin[2] + 0.204];
      const gazeFwd = v3.norm([side * 0.42, -0.02, 0.91]);
      const gazeRight = v3.norm(v3.cross([0, 1, 0], gazeFwd));
      const gazeUp = v3.norm(v3.cross(gazeFwd, gazeRight));
      const eyeR = 0.0182;

      const eyeStations = [];
      const uS = 10, vS = 12;
      for (let i = 0; i <= uS; i++) {
        const phi = (i / uS) * Math.PI;
        const sp = Math.max(0.03, Math.sin(phi));
        const cp = -Math.cos(phi);
        eyeStations.push({
          center: v3.add(eyeCenter, v3.scale(gazeFwd, cp * eyeR)),
          rx: eyeR * sp,
          ry: eyeR * 0.92 * sp,
          up: gazeUp,
          j4: [BONE.HEAD, 0, 0, 0],
          w4: [1, 0, 0, 0],
          shapeFn: (th, lx, ly) => {
            const frontFactor = cp > 0 ? 1.0 : 2.5;
            return { lx, ly, lz: 0, mat: MAT.EYE, p1: (lx / eyeR) * frontFactor, p2: (ly / eyeR) * frontFactor };
          }
        });
      }
      mb.addLoft(eyeStations, vS, true, true);

      // Sculpted Nostril Cavity Pit on front-sides of snout
      addEllipsoid(mb, [headOrigin[0] + side * 0.061, headOrigin[1] - 0.002, headOrigin[2] + 0.365], [0.015, 0.013, 0.018], 6, 6, MAT.SKIN, 0.0, 0.10, [BONE.HEAD, 0, 0, 0], [1, 0, 0, 0]);
    }

    // EMBEDDED CHEEK OSTEODERM SPURS (Rooted ~3.5cm deep inside the narrowed cheek mesh so ZERO floating gap from any angle!)
    for (const side of [-1, 1]) {
      const cheekSpurs = [
        { x: 0.188, y: 0.036, z: 0.08,  dx: 0.86, dy: 0.08, dz: -0.46, len: 0.085, r: 0.026, nw: 0.05 },
        { x: 0.198, y: 0.010, z: 0.01,  dx: 0.88, dy: 0.04, dz: -0.44, len: 0.095, r: 0.029, nw: 0.15 },
        { x: 0.190, y: -0.026,z: -0.06, dx: 0.88, dy: -0.06,dz: -0.46, len: 0.098, r: 0.030, nw: 0.32 }
      ];
      for (const dh of cheekSpurs) {
        addCurvedCone(
          mb,
          [headOrigin[0] + side * dh.x, headOrigin[1] + dh.y, headOrigin[2] + dh.z],
          [side * dh.dx, dh.dy, dh.dz],
          dh.len,
          dh.r,
          5,
          MAT.SKIN,
          [BONE.HEAD, BONE.NECK2, 0, 0],
          [1 - dh.nw, dh.nw, 0, 0]
        );
      }
    }

    // RETRACTED, THINNER, SLEEKER LOWER JAW (-8% narrower X to match narrowed upper head!)
    const jawProfiles = [
      { dz: -0.14, dy: -0.002, rx: 0.210, ry: 0.076, neckBlend: 0.55 },
      { dz: -0.02, dy: 0.006,  rx: 0.195, ry: 0.068, neckBlend: 0.20 },
      { dz: 0.09,  dy: 0.012,  rx: 0.162, ry: 0.056, neckBlend: 0.0  },
      { dz: 0.19,  dy: 0.015,  rx: 0.132, ry: 0.050, neckBlend: 0.0  },
      { dz: 0.28,  dy: 0.016,  rx: 0.105, ry: 0.046, neckBlend: 0.0  },
      { dz: 0.335, dy: 0.016,  rx: 0.079, ry: 0.042, neckBlend: 0.0  }, // Clean beveled chin corner matching redline!
      { dz: 0.355, dy: 0.024,  rx: 0.053, ry: 0.032, neckBlend: 0.0  }  // Retracted front lower lip tip!
    ];

    mb.addLoft(jawProfiles.map((p) => ({
      center: [jawOrigin[0], jawOrigin[1] + p.dy, jawOrigin[2] + p.dz],
      rx: p.rx,
      ry: p.ry,
      up: [0, 1, 0],
      j4: [BONE.JAW, BONE.NECK2, 0, 0],
      w4: [1 - p.neckBlend, p.neckBlend, 0, 0],
      shapeFn: (theta, lx, ly) => {
        const ct = Math.cos(theta), stSin = Math.sin(theta);
        const chinRidges = stSin < 0 ? Math.cos(ct * 10.0) * 0.003 : 0;
        let sx = lx * (1.0 + 0.12 * Math.pow(Math.abs(ct), 0.6));
        let sy = ly + chinRidges;
        let mat = stSin < -0.45 && p.dz < 0.16 ? MAT.BELLY : MAT.SKIN;
        let p1 = p.dz < 0.05 ? 0.48 * (1.0 - smoothstep(-0.14, 0.05, p.dz)) : 0.0;
        let p2 = 1.0;

        if (stSin > 0.18 && p.dz > -0.01) {
          sy = 0.042 - p.dy;
          if (Math.abs(ct) < 0.78 && p.dz < 0.325) {
            sy = (0.010 - p.dy) - (0.78 - Math.abs(ct)) * 0.026;
            p2 = 0.14;
          }
        }
        return { lx: sx, ly: sy, lz: 0, mat, p1, p2 };
      }
    })), 24, true, true);

    for (const side of [-1, 1]) {
      const lowGum = [];
      for (let i = 0; i <= 7; i++) {
        const u = i / 7;
        const zR = lerp(0.04, 0.335, u);
        const wArch = lerp(0.144, 0.057, smoothstep(0.0, 0.80, u)) * (u > 0.80 ? lerp(1.0, 0.18, (u - 0.80) / 0.20) : 1.0);
        lowGum.push({
          center: [jawOrigin[0] + side * wArch, jawOrigin[1] + 0.042, jawOrigin[2] + zR],
          rx: 0.015,
          ry: 0.012,
          up: [0, 1, 0],
          mat: MAT.MOUTH_IN,
          p1: 0.36,
          p2: 0.90,
          j4: [BONE.JAW, 0, 0, 0],
          w4: [1, 0, 0, 0]
        });
      }
      mb.addLoft(lowGum, 8, true, true);

      // Corner-of-Mouth Stretched Rictus Muscle tucked cleanly inside narrowed cheek & jaw hinge!
      const rictusStations = [
        {
          center: [headOrigin[0] + side * 0.145, headOrigin[1] - 0.032, headOrigin[2] + 0.09],
          rx: 0.019, ry: 0.050, up: [0, 0, 1], mat: MAT.MOUTH_IN, p1: 0.32, p2: 0.76,
          j4: [BONE.HEAD, BONE.JAW, 0, 0], w4: [0.88, 0.12, 0, 0]
        },
        {
          center: [headOrigin[0] + side * 0.138, headOrigin[1] - 0.060, headOrigin[2] + 0.10],
          rx: 0.019, ry: 0.054, up: [0, 0, 1], mat: MAT.MOUTH_IN, p1: 0.26, p2: 0.74,
          j4: [BONE.HEAD, BONE.JAW, 0, 0], w4: [0.50, 0.50, 0, 0]
        },
        {
          center: [jawOrigin[0] + side * 0.131, jawOrigin[1] + 0.032, jawOrigin[2] + 0.09],
          rx: 0.019, ry: 0.050, up: [0, 0, 1], mat: MAT.MOUTH_IN, p1: 0.32, p2: 0.76,
          j4: [BONE.JAW, BONE.HEAD, 0, 0], w4: [0.88, 0.12, 0, 0]
        }
      ];
      mb.addLoft(rictusStations, 10, true, true);
    }

    // Dedicated Lower Oral Floor Liner + Dark Back-of-Throat Pharynx Wall (pure MAT.MOUTH_IN!)
    mb.addLoft([
      { dz: 0.04, dy: 0.014, rx: 0.131, ry: 0.014 },
      { dz: 0.15, dy: 0.016, rx: 0.116, ry: 0.014 },
      { dz: 0.24, dy: 0.018, rx: 0.086, ry: 0.012 },
      { dz: 0.31, dy: 0.022, rx: 0.050, ry: 0.010 }
    ].map((p) => ({
      center: [jawOrigin[0], jawOrigin[1] + p.dy, jawOrigin[2] + p.dz],
      rx: p.rx, ry: p.ry, up: [0, 1, 0], mat: MAT.MOUTH_IN, p1: 0.92, p2: 0.32,
      j4: [BONE.JAW, 0, 0, 0], w4: [1, 0, 0, 0]
    })), 12, true, true);

    mb.addLoft([
      { center: [headOrigin[0], headOrigin[1] - 0.022, headOrigin[2] + 0.055], rx: 0.142, ry: 0.044, up: [0, 0, 1], mat: MAT.MOUTH_IN, p1: 0.96, p2: 0.22, j4: [BONE.HEAD, 0, 0, 0], w4: [1, 0, 0, 0] },
      { center: [jawOrigin[0],  jawOrigin[1] + 0.022,  jawOrigin[2] + 0.048], rx: 0.131, ry: 0.044, up: [0, 0, 1], mat: MAT.MOUTH_IN, p1: 0.96, p2: 0.22, j4: [BONE.JAW,  0, 0, 0], w4: [1, 0, 0, 0] }
    ], 12, true, true);

    // Glossy Deep-Crimson Tongue scaled cleanly to narrowed lower jaw
    const tongueStations = [
      { dz: 0.04, dy: 0.018, rx: 0.070, ry: 0.020 },
      { dz: 0.13, dy: 0.022, rx: 0.061, ry: 0.022 },
      { dz: 0.22, dy: 0.022, rx: 0.046, ry: 0.018 },
      { dz: 0.29, dy: 0.018, rx: 0.029, ry: 0.011 }
    ].map((t) => ({
      center: [jawOrigin[0], jawOrigin[1] + t.dy, jawOrigin[2] + t.dz],
      rx: t.rx,
      ry: t.ry,
      up: [0, 1, 0],
      mat: MAT.MOUTH_IN,
      p1: 0.62,
      p2: 0.72,
      j4: [BONE.JAW, 0, 0, 0],
      w4: [1, 0, 0, 0],
      shapeFn: (th, lx, ly) => {
        const groove = Math.sin(th) > 0.2 ? -0.006 * Math.exp(-Math.pow(Math.cos(th) / 0.28, 2)) : 0;
        return { lx, ly: ly + groove, lz: 0, mat: MAT.MOUTH_IN, p1: 0.62, p2: 0.72 };
      }
    }));
    mb.addLoft(tongueStations, 12, true, true);

    // 50 Sharp Irregular Stained-Ivory Fangs fitted cleanly to narrowed upper/lower arches!
    const addToothRow = (isUpper, count) => {
      for (const side of [-1, 1]) {
        for (let t = 0; t < count; t++) {
          const u = t / (count - 1);
          const zRel = isUpper ? lerp(0.085, 0.386, u) : lerp(0.05, 0.335, u);
          const archWidth = (isUpper
            ? lerp(0.167, 0.072, smoothstep(0, 0.78, u))
            : lerp(0.142, 0.057, smoothstep(0, 0.78, u))
          ) * (u > 0.78 ? lerp(1.0, 0.16, (u - 0.78) / 0.22) : 1.0);

          const upperLipY = lerp(-0.036, -0.076, smoothstep(0.0, 0.85, u));
          const fangScale = 0.86 + 0.34 * Math.sin(u * Math.PI) + (t % 2 === 0 ? 0.18 : -0.10);
          const toothLen = (isUpper ? 0.032 : 0.028) * fangScale;
          const toothRad = 0.0082 * (0.85 + 0.22 * fangScale);
          const basePos = isUpper
            ? [headOrigin[0] + side * archWidth, headOrigin[1] + upperLipY, headOrigin[2] + zRel]
            : [jawOrigin[0] + side * archWidth, jawOrigin[1] + 0.042, jawOrigin[2] + zRel];
          const boneId = isUpper ? BONE.HEAD : BONE.JAW;
          const outPush = u > 0.78 ? 0.12 : 0.03;
          const tipDir = isUpper
            ? [side * 0.03, -1.0, outPush - 0.06]
            : [side * 0.03, 1.0, outPush + 0.04];
          addCurvedCone(mb, basePos, tipDir, toothLen, toothRad, 5, MAT.TEETH_CLAW, [boneId, 0, 0, 0], [1, 0, 0, 0]);
        }
      }
    };
    addToothRow(true, 13);
    addToothRow(false, 12);

    // -------------------------------------------------------------------------
    // 3. MODERATED SAWTOOTH JAGGED DORSAL FINS ("背鰭不要那麼高", Matched to Redline!)
    //    Compact, stout jagged multi-prong fins hugging the thickened spine & tail!
    // -------------------------------------------------------------------------
    const sampleSpineAt = (u) => {
      const f = clamp(u, 0, 1) * (axialStations.length - 1);
      const i0 = Math.min(axialStations.length - 2, Math.floor(f));
      const t = f - i0;
      const st0 = axialStations[i0], st1 = axialStations[i0 + 1];
      const c = v3.lerp(st0.center, st1.center, t);
      const tan = v3.norm(v3.sub(st1.center, st0.center));
      const normalUp = v3.norm(v3.cross(tan, [1, 0, 0]));
      return {
        pos: c,
        rx: lerp(st0.rx, st1.rx, t),
        ry: lerp(st0.ry, st1.ry, t),
        tangent: tan,
        dorsalDir: normalUp,
        j4: t < 0.5 ? st0.j4 : st1.j4,
        w4: t < 0.5 ? st0.w4 : st1.w4
      };
    };

    // Center Row: 22 Jagged Sawtooth Clusters (stopped cleanly at 0.915 behind nape per redline!)
    const centerCount = 22;
    for (let i = 0; i < centerCount; i++) {
      const pOrder = i / (centerCount - 1);
      const spineU = lerp(0.08, 0.915, pOrder);
      const sp = sampleSpineAt(spineU);

      const backEnvelope = Math.exp(-Math.pow((spineU - 0.775) / 0.145, 2)) * 0.94;
      const lumbarBridge = Math.exp(-Math.pow((spineU - 0.57) / 0.165, 2)) * 0.58;
      const tailSawtooth = smoothstep(0.06, 0.48, spineU) * 0.34 + 0.08;
      const neckTaper = smoothstep(0.955, 0.865, spineU);

      const irreg = 0.90 + 0.18 * Math.sin(i * 2.5 + 0.4);
      const height = Math.max(tailSawtooth, backEnvelope, lumbarBridge) * neckTaper * irreg;

      // ~52 deg upward-back rake matching the exact angle of the redline zig-zag teeth!
      const finUp = v3.norm(v3.lerp(sp.dorsalDir, [0, 1.0, -0.28], 0.52));

      addSpikedDorsalCluster(mb, {
        rootPos: v3.add(sp.pos, v3.scale(sp.dorsalDir, sp.ry * 0.90)),
        upDir: finUp,
        fwdDir: sp.tangent,
        height,
        chordScale: 1.38,
        prongCount: height > 0.45 ? 4 : 3,
        plateOrder: pOrder,
        seed: i * 1.9 + 0.5,
        j4: sp.j4,
        w4: sp.w4
      });
    }

    // Left & Right Flanking Rows: 16 Staggered Stout Jagged Lateral Fins per side (stopped at 0.90 behind nape!)
    const sideCount = 16;
    for (let i = 0; i < sideCount; i++) {
      const pOrder = (i + 0.4) / sideCount;
      const spineU = lerp(0.14, 0.90, pOrder);
      const sp = sampleSpineAt(spineU);
      const mainZone = Math.exp(-Math.pow((spineU - 0.76) / 0.16, 2));
      const baseH = (0.10 + 0.48 * mainZone + 0.16 * smoothstep(0.14, 0.6, spineU)) * smoothstep(0.94, 0.85, spineU);
      const finBase = v3.norm(v3.lerp(sp.dorsalDir, [0, 1.0, -0.28], 0.46));

      for (const side of [-1, 1]) {
        const h = baseH * (0.88 + 0.18 * Math.cos(i * 3.3 + side));
        const latAngle = side * 0.46;
        const outDir = v3.norm([
          Math.sin(latAngle),
          finBase[1] * Math.cos(latAngle),
          finBase[2] * Math.cos(latAngle)
        ]);
        const rootPos = [
          sp.pos[0] + side * sp.rx * 0.46,
          sp.pos[1] + sp.dorsalDir[1] * sp.ry * 0.78,
          sp.pos[2] + sp.dorsalDir[2] * sp.ry * 0.78
        ];

        addSpikedDorsalCluster(mb, {
          rootPos,
          upDir: outDir,
          fwdDir: sp.tangent,
          height: h,
          chordScale: 1.35,
          prongCount: 3,
          plateOrder: clamp(pOrder - 0.02, 0, 1),
          seed: i * 3.1 + (side > 0 ? 1.3 : 4.7),
          j4: sp.j4,
          w4: sp.w4
        });
      }
    }

    // -------------------------------------------------------------------------
    // 4. OUTWARD-SPLAYED THUNDER-THIGHS, LAYERED ARMOR FOLDS & GIANT 4-TOED FEET
    // -------------------------------------------------------------------------
    for (const side of [1, -1]) {
      const hipId = side > 0 ? BONE.HIP_L : BONE.HIP_R;
      const kneeId = side > 0 ? BONE.KNEE_L : BONE.KNEE_R;
      const ankleId = side > 0 ? BONE.ANKLE_L : BONE.ANKLE_R;

      const H = wp[hipId];
      const K = wp[kneeId];
      const A = wp[ankleId];

      const legChain = [BONE.PELVIS, hipId, hipId, kneeId, kneeId, ankleId];
      const hipRoot = v3.lerp(wp[BONE.PELVIS], H, 0.52);

      const legPts = [
        { p: [hipRoot[0], hipRoot[1] + 0.06, hipRoot[2] - 0.04], rx: 0.36, ry: 0.40, bp: 0.08 },
        { p: H,                                                   rx: 0.43, ry: 0.48, bp: 0.20 },
        { p: v3.lerp(H, K, 0.46),                                 rx: 0.44, ry: 0.52, bp: 0.32 },
        { p: v3.lerp(H, K, 0.84),                                 rx: 0.34, ry: 0.39, bp: 0.45 },
        { p: K,                                                   rx: 0.31, ry: 0.35, bp: 0.56 },
        { p: v3.lerp(K, A, 0.38),                                 rx: 0.31, ry: 0.36, bp: 0.68 },
        { p: v3.lerp(K, A, 0.76),                                 rx: 0.25, ry: 0.28, bp: 0.82 },
        { p: A,                                                   rx: 0.23, ry: 0.25, bp: 0.96 }
      ];

      const legStations = legPts.map((st, idx) => {
        const u = idx / (legPts.length - 1);
        const sk = chainSkinWeights(legChain, st.bp);
        return {
          center: st.p,
          rx: st.rx,
          ry: st.ry,
          up: [side * 0.32, 0, 0.95],
          j4: sk.j4,
          w4: sk.w4,
          shapeFn: (theta, lx, ly) => {
            const ct = Math.cos(theta);
            const stSin = Math.sin(theta);
            let sx = lx, sy = ly, p2 = 1.0;

            if (u > 0.12 && u < 0.55) {
              const fold = Math.sin(u * 68.0 + stSin * 1.8) * 0.025 * smoothstep(-0.3, 0.8, stSin + Math.abs(ct) * 0.5);
              sx += Math.sign(ct) * fold * 0.8;
              sy += fold;
              p2 += fold * 6.5;
            }

            const kneeCap = Math.exp(-Math.pow((u - 0.56) / 0.08, 2)) * smoothstep(0.45, 1.0, stSin);
            sy += kneeCap * 0.072;

            if (u > 0.58 && stSin > 0.35) {
              const shinPlate = Math.sin(u * 56.0) * 0.022 * smoothstep(0.35, 1.0, stSin);
              sy += 0.030 + shinPlate;
              p2 += shinPlate * 6.0;
            } else if (stSin < -0.35 && u > 0.52 && u < 0.86) {
              sy -= 0.046 * smoothstep(-0.35, -1.0, stSin);
            }

            return { lx: sx, ly: sy, lz: 0, mat: MAT.SKIN, p1: 0.0, p2: clamp(p2, 0.45, 1.2) };
          }
        };
      });
      mb.addLoft(legStations, 18, true, true);

      const footOutYaw = side * 0.36;
      const fSin = Math.sin(footOutYaw), fCos = Math.cos(footOutYaw);
      const footPt = (localX, y, localZ) => [
        A[0] + localX * fCos + localZ * fSin,
        y,
        A[2] - localX * fSin + localZ * fCos
      ];

      const footStations = [
        { center: footPt(0, 0.11, -0.22), rx: 0.22, ry: 0.11 },
        { center: footPt(0, 0.16, 0.02),  rx: 0.28, ry: 0.16 },
        { center: footPt(0, 0.11, 0.28),  rx: 0.34, ry: 0.11 },
        { center: footPt(0, 0.07, 0.42),  rx: 0.30, ry: 0.07 }
      ].map((f, fIdx) => ({
        center: f.center,
        rx: f.rx,
        ry: f.ry,
        up: [0, 1, 0],
        j4: [ankleId, kneeId, 0, 0],
        w4: [0.95, 0.05, 0, 0],
        shapeFn: (theta, lx, ly) => {
          const stSin = Math.sin(theta);
          const topScute = stSin > 0.3 ? Math.sin(fIdx * 2.4 + Math.cos(theta) * 3.0) * 0.018 : 0;
          const worldY = f.center[1] + ly + topScute;
          const clampedLy = worldY < 0.002 ? (0.002 - f.center[1]) : (ly + topScute);
          return { lx, ly: clampedLy, lz: 0, mat: MAT.SKIN, p1: 0.0, p2: worldY < 0.03 ? 0.55 : 1.05 };
        }
      }));
      mb.addLoft(footStations, 14, true, true);

      const toeSpecs = [
        { relYaw: -0.68, ox: -0.18, oz: 0.14, len: 0.22, rad: 0.062, claw: 0.14 },
        { relYaw: -0.26, ox: -0.12, oz: 0.35, len: 0.34, rad: 0.082, claw: 0.19 },
        { relYaw: 0.04,  ox: 0.02,  oz: 0.38, len: 0.38, rad: 0.088, claw: 0.21 },
        { relYaw: 0.34,  ox: 0.16,  oz: 0.34, len: 0.31, rad: 0.076, claw: 0.17 }
      ];

      for (const ts of toeSpecs) {
        const yaw = footOutYaw + ts.relYaw * side;
        const dx = Math.sin(yaw), dz = Math.cos(yaw);
        const tStart = footPt(ts.ox * side, 0.068, ts.oz);
        const tMid = [tStart[0] + dx * ts.len * 0.52, 0.058, tStart[2] + dz * ts.len * 0.52];
        const tEnd = [tStart[0] + dx * ts.len, 0.042, tStart[2] + dz * ts.len];

        mb.addLoft([
          { center: tStart, rx: ts.rad,        ry: ts.rad * 0.82 },
          { center: tMid,   rx: ts.rad * 0.86, ry: ts.rad * 0.72 },
          { center: tEnd,   rx: ts.rad * 0.66, ry: ts.rad * 0.56 }
        ].map((st, sI) => ({
          center: st.center,
          rx: st.rx,
          ry: st.ry,
          up: [0, 1, 0],
          j4: [ankleId, 0, 0, 0],
          w4: [1, 0, 0, 0],
          shapeFn: (th, lx, ly) => {
            const topRidge = Math.sin(th) > 0.35 ? 0.012 * (sI % 2 === 0 ? 1 : -0.4) : 0;
            const wy = st.center[1] + ly + topRidge;
            return { lx, ly: wy < 0.002 ? 0.002 - st.center[1] : ly + topRidge, lz: 0, mat: MAT.SKIN, p1: 0, p2: 1.0 };
          }
        })), 8, true, true);

        addCurvedCone(
          mb,
          [tEnd[0], 0.040, tEnd[2] - 0.01],
          [dx * 0.96, -0.20, dz * 0.96],
          ts.claw,
          ts.rad * 0.62,
          6,
          MAT.TEETH_CLAW,
          [ankleId, 0, 0, 0],
          [1, 0, 0, 0]
        );
      }
    }

    // -------------------------------------------------------------------------
    // 5. MUSCULAR GRAPPLING ARMS, SHOULDER OSTEODERM SPIKES, ELBOW SPURS & CLAWS
    // -------------------------------------------------------------------------
    for (const side of [1, -1]) {
      const shId = side > 0 ? BONE.SHOULDER_L : BONE.SHOULDER_R;
      const elId = side > 0 ? BONE.ELBOW_L : BONE.ELBOW_R;
      const haId = side > 0 ? BONE.HAND_L : BONE.HAND_R;

      const S = wp[shId];
      const E = wp[elId];
      const Hnd = wp[haId];
      const chestAnchor = v3.lerp(wp[BONE.CHEST], S, 0.56);

      const armChain = [BONE.CHEST, shId, shId, elId, elId, haId];
      const armPts = [
        { p: chestAnchor,          rx: 0.28, ry: 0.30, bp: 0.05, ember: 0.72 },
        { p: S,                    rx: 0.25, ry: 0.27, bp: 0.22, ember: 0.42 },
        { p: v3.lerp(S, E, 0.52),  rx: 0.19, ry: 0.21, bp: 0.36, ember: 0.12 },
        { p: E,                    rx: 0.165,ry: 0.175,bp: 0.54, ember: 0.0  },
        { p: v3.lerp(E, Hnd, 0.5), rx: 0.16, ry: 0.17, bp: 0.72, ember: 0.0  },
        { p: Hnd,                  rx: 0.12, ry: 0.105,bp: 0.94, ember: 0.0  },
        { p: [Hnd[0] - side * 0.01, Hnd[1] - 0.04, Hnd[2] + 0.14], rx: 0.13, ry: 0.08, bp: 1.0, ember: 0.0 }
      ];

      mb.addLoft(armPts.map((st) => {
        const sk = chainSkinWeights(armChain, st.bp);
        return {
          center: st.p,
          rx: st.rx,
          ry: st.ry,
          up: [0, 1, 0],
          mat: MAT.SKIN,
          p1: st.ember,
          p2: 1.0,
          j4: sk.j4,
          w4: sk.w4
        };
      }), 14, true, true);

      // Deeply embedded shoulder & elbow osteoderm spurs (zero floating gap even during arm swings!)
      addCurvedCone(mb, [S[0] + side * 0.11, S[1] + 0.12, S[2] - 0.02], [side * 0.48, 0.85, -0.20], 0.15, 0.044, 5, MAT.SKIN, [shId, BONE.CHEST, 0, 0], [0.72, 0.28, 0, 0]);
      addCurvedCone(mb, [S[0] + side * 0.16, S[1] + 0.04, S[2] - 0.04], [side * 0.72, 0.62, -0.25], 0.13, 0.038, 5, MAT.SKIN, [shId, BONE.CHEST, 0, 0], [0.76, 0.24, 0, 0]);
      addCurvedCone(mb, [E[0] + side * 0.04, E[1] - 0.02, E[2] - 0.08], [side * 0.35, -0.25, -0.90], 0.15, 0.042, 5, MAT.SKIN, [elId, shId, 0, 0], [0.85, 0.15, 0, 0]);

      const palmBase = [Hnd[0] - side * 0.01, Hnd[1] - 0.04, Hnd[2] + 0.13];
      const fingerSpecs = [
        { ox: -side * 0.095, oy: 0.025, oz: -0.02, dir: [-side * 0.58, -0.18, 0.78], len: 0.13, claw: 0.12 },
        { ox: -side * 0.045, oy: 0.015, oz: 0.03,  dir: [-side * 0.18, -0.28, 0.94], len: 0.17, claw: 0.15 },
        { ox: side * 0.020,  oy: 0.010, oz: 0.04,  dir: [side * 0.08,  -0.34, 0.93], len: 0.18, claw: 0.16 },
        { ox: side * 0.080,  oy: -0.01, oz: 0.02,  dir: [side * 0.32,  -0.42, 0.85], len: 0.15, claw: 0.13 }
      ];

      for (const fg of fingerSpecs) {
        const dNorm = v3.norm(fg.dir);
        const f0 = [palmBase[0] + fg.ox, palmBase[1] + fg.oy, palmBase[2] + fg.oz];
        const f1 = v3.add(f0, v3.scale(dNorm, fg.len * 0.55));
        const f2 = v3.add(f0, v3.scale(dNorm, fg.len));
        const clawDir = v3.norm([dNorm[0] - side * 0.25, dNorm[1] - 0.52, dNorm[2] + 0.15]);

        mb.addLoft([
          { center: f0, rx: 0.035, ry: 0.032, up: [0, 1, 0], j4: [haId, 0, 0, 0], w4: [1, 0, 0, 0] },
          { center: f1, rx: 0.029, ry: 0.027, up: [0, 1, 0], j4: [haId, 0, 0, 0], w4: [1, 0, 0, 0] },
          { center: f2, rx: 0.023, ry: 0.022, up: [0, 1, 0], j4: [haId, 0, 0, 0], w4: [1, 0, 0, 0] }
        ], 6, true, true);

        addCurvedCone(mb, f2, clawDir, fg.claw, 0.024, 6, MAT.TEETH_CLAW, [haId, 0, 0, 0], [1, 0, 0, 0]);
      }
    }

    return { mesh: mb.finalize(), skeleton: skel };
  }

  function addEllipsoid(mb, center, radii, uSegs, vSegs, mat, p1, p2, j4, w4) {
    const stations = [];
    for (let i = 0; i <= uSegs; i++) {
      const phi = (i / uSegs) * Math.PI;
      const rScale = Math.max(0.04, Math.sin(phi));
      stations.push({
        center: [center[0], center[1], center[2] - Math.cos(phi) * radii[2]],
        rx: radii[0] * rScale,
        ry: radii[1] * rScale,
        up: [0, 1, 0],
        mat, p1, p2, j4, w4
      });
    }
    mb.addLoft(stations, vSegs, true, true);
  }

  function addCurvedCone(mb, basePos, dir, len, baseRad, radialSegs, mat, j4, w4) {
    const d = v3.norm(dir);
    const curve = [0, -0.18 * len, -0.10 * len];
    const steps = 4;
    const stations = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const r = Math.max(0.0025, baseRad * Math.pow(1 - t, 0.85));
      stations.push({
        center: [
          basePos[0] + d[0] * len * t + curve[0] * t * t,
          basePos[1] + d[1] * len * t + curve[1] * t * t,
          basePos[2] + d[2] * len * t + curve[2] * t * t
        ],
        rx: r,
        ry: r * 1.12,
        mat,
        p1: mat === MAT.TEETH_CLAW ? t : 0,
        p2: 1.0,
        j4,
        w4
      });
    }
    mb.addLoft(stations, radialSegs, true, true);
  }

  /**
   * Compact Stout Sawtooth Multi-Prong Dorsal Cluster (Matches Redline Zig-Zag Proportion!)
   */
  function addSpikedDorsalCluster(mb, cfg) {
    const { rootPos, upDir, fwdDir, height, chordScale = 1.35, prongCount, plateOrder, seed, j4, w4 } = cfg;
    const U = v3.norm(upDir);
    const F = v3.norm(v3.sub(fwdDir, v3.scale(U, v3.dot(fwdDir, U))));
    const S = v3.norm(v3.cross(U, F));

    const prongs = [
      // 1) Main stout jagged sawtooth peak
      { pitchF: -0.18, rollS: 0.02 * Math.sin(seed), lenScale: 1.00, wScale: 1.05, zOff: 0.0 },
      // 2) Leading serrated step spur
      { pitchF: 0.36,  rollS: 0.10,                  lenScale: 0.58, wScale: 0.78, zOff: height * 0.16 },
      // 3) Trailing serrated step spur
      { pitchF: -0.54, rollS: -0.11,                 lenScale: 0.68, wScale: 0.82, zOff: -height * 0.15 }
    ];

    if (prongCount >= 4) {
      prongs.push({ pitchF: -0.82, rollS: 0.08, lenScale: 0.46, wScale: 0.68, zOff: -height * 0.25 });
    }

    for (let pIdx = 0; pIdx < prongs.length; pIdx++) {
      const pr = prongs[pIdx];
      const pLen = height * pr.lenScale;
      const baseChord = Math.max(0.022, pLen * 0.28 * pr.wScale * chordScale);
      const baseThick = Math.max(0.013, pLen * 0.13 * pr.wScale);

      const dir = v3.norm([
        U[0] + F[0] * pr.pitchF + S[0] * pr.rollS,
        U[1] + F[1] * pr.pitchF + S[1] * pr.rollS,
        U[2] + F[2] * pr.pitchF + S[2] * pr.rollS
      ]);

      const origin = [
        rootPos[0] + F[0] * pr.zOff - U[0] * 0.04,
        rootPos[1] + F[1] * pr.zOff - U[1] * 0.04,
        rootPos[2] + F[2] * pr.zOff - U[2] * 0.04
      ];

      const steps = 5;
      const stations = [];
      for (let i = 0; i <= steps; i++) {
        const v = i / steps;
        const stepNotch = (i > 0 && i < steps) ? (1.0 + 0.16 * Math.sin(v * 11.0 + seed + pIdx * 1.7)) : 1.0;
        const taper = Math.pow(1.0 - v, 0.82) * stepNotch;
        const hook = -0.08 * pLen * v * v;

        stations.push({
          center: [
            origin[0] + dir[0] * pLen * v + F[0] * hook,
            origin[1] + dir[1] * pLen * v + F[1] * hook,
            origin[2] + dir[2] * pLen * v + F[2] * hook
          ],
          rx: Math.max(0.0025, baseThick * taper),
          ry: Math.max(0.0035, baseChord * taper),
          up: F,
          mat: MAT.DORSAL,
          j4,
          w4,
          shapeFn: (theta, lx, ly) => {
            const stSin = Math.sin(theta);
            const starFacet = 0.80 + 0.25 * Math.abs(Math.cos(theta * 3.0));
            const vein = clamp(0.32 + 0.55 * (1.0 - Math.abs(stSin) * 0.5) + 0.38 * smoothstep(0.55, 1.0, v), 0.15, 1.35);
            return {
              lx: lx * starFacet,
              ly: ly * starFacet,
              lz: 0,
              mat: MAT.DORSAL,
              p1: plateOrder,
              p2: vein
            };
          }
        });
      }
      mb.addLoft(stations, 6, false, true);
    }
  }

  // ======================== IK Locomotion + Atomic Breath + Chest Ember Animator ========================
  class GodzillaAnimator {
    constructor(skeleton) {
      this.skeleton = skeleton;
      this.worldMatrices = Array.from({ length: BONE.COUNT }, () => m4.identity());
      this.skinMatrices = new Float32Array(BONE.COUNT * 16);

      this.pos = [0, 0, 0];
      this.yaw = 0;
      this.targetYaw = 0;
      this.turnRate = 0;

      this.walkPhase = 0;
      this.strideBlend = 0;
      this.time = 0;
      this.prevFootDown = [true, true];
      this.footWorldPos = [[0.80, 0, 0.08], [-0.80, 0, 0.08]];

      const wp = skeleton.worldPos;
      this.L1 = v3.dist(wp[BONE.HIP_L], wp[BONE.KNEE_L]);
      this.L2 = v3.dist(wp[BONE.KNEE_L], wp[BONE.ANKLE_L]);
      this.ankleHeight = wp[BONE.ANKLE_L][1];

      this.breath = {
        state: 'idle',
        timer: 0,
        chargeDuration: 0.95,
        fireDuration: 2.15,
        coolDuration: 2.50,
        cooldownLeft: 0,
        dorsalProgress: 0,
        dorsalIntensity: 0,
        mouthGlow: 0,
        beamPower: 0,
        chestEmber: 0,
        previewEmberLock: false,
        jawOpen: 0,
        muzzleWorldPos: [0, 3.26, 1.66],
        chestWorldPos: [0, 2.18, 0.62],
        beamDirWorld: [0, -0.04, 1]
      };

      // Heavy Colossal Predator Lunge & Full-Torso Wrench Bite (Left Click)
      this.bite = {
        active: false,
        timer: 0,
        duration: 1.48,
        cooldownLeft: 0,
        clampTriggered: false,
        ripTriggered: false
      };

      // New Heavy Kaiju Jump & Seismic Slam (Space)
      this.jump = {
        velY: 0,
        airborne: false,
        fwdBoost: 0,
        landSquash: 0,
        cooldownLeft: 0
      };

      // Hit Flinch & Knockdown / Defeat Prone Collapse
      this.flinch = 0;
      this.down = {
        active: false,
        fatal: false,
        timer: 0,
        blend: 0,
        crashTriggered: false,
        duration: 2.95
      };

      this.groundY = 0;
      this.waterDepth = 0;
      this.guard = { active: false, timer: 0, raiseDur: 0.22, holdDur: 1.00, recoverDur: 0.34, duration: 1.56, bashEmitted: false, brakeEmitted: false, cooldownLeft: 0, cooldown: 6.0, blend: 0 };
      this.tailWhip = { active: false, timer: 0, duration: 2.36, hitEmitted: false, plantEmitted: false, cooldownLeft: 0, cooldown: 9.0, spinAngle: 0 };
      this.gravLift = { active: false, timer: 0, liftDuration: 1.50, slamming: false, blend: 0 };
      this.freeze = { active: false, timer: 0, duration: 2.0, immuneTimer: 0, dmgAccum: 0, level: 0 };

      // F-Key Tactical Form Toggle:
      //   overheatMode = false (Default — 普通防禦型態): Zero chest red glow (unless in 2s post-Atomic-Breath window)
      //   overheatMode = true  (過載灼傷型態): Blazing chest charcoal ember glow, -34% Atomic Breath recovery time, +12% attack!
      this.overheatMode = false;
      this.postBreathEmberTimer = 0;

      this.arenaLimit = 36;
      this.update(0.016, {}, []);
    }

    toggleOverheatMode() {
      if (this.down.active) return this.overheatMode;
      this.overheatMode = !this.overheatMode;
      this.breath.previewEmberLock = this.overheatMode;
      return this.overheatMode;
    }

    toggleEmberPreview() {
      return this.toggleOverheatMode();
    }

    triggerGuard() {
      if (this.down.active || this.gravLift.active || this.freeze.active || this.guard.active || this.guard.cooldownLeft > 0 || this.tailWhip.active || this.bite.active || this.breath.state === 'firing') {
        return false;
      }
      if (this.breath.state === 'charging') {
        this.breath.state = 'idle';
        this.breath.timer = 0;
      }
      this.guard.active = true;
      this.guard.timer = 0;
      this.guard.bashEmitted = false;
      this.guard.brakeEmitted = false;
      return true;
    }

    isGuarding() {
      return this.guard.active && this.guard.timer >= 0.05 && this.guard.timer <= (this.guard.raiseDur + this.guard.holdDur);
    }

    isPerfectGuardWindow() {
      return this.guard.active && this.guard.timer >= 0.04 && this.guard.timer <= 0.42;
    }

    onPerfectGuard() {
      this.guard.cooldownLeft = Math.max(0, this.guard.cooldownLeft - 1.5);
      if (this.guard.active) {
        this.guard.perfectTriggered = true;
      }
    }

    triggerTailWhip() {
      if (this.down.active || this.gravLift.active || this.freeze.active || this.tailWhip.active || this.tailWhip.cooldownLeft > 0 || this.guard.active || this.bite.active || this.breath.state !== 'idle') {
        return false;
      }
      this.tailWhip.active = true;
      this.tailWhip.timer = 0;
      this.tailWhip.hitEmitted = false;
      this.tailWhip.plantEmitted = false;
      this.tailWhip.spinAngle = 0;
      return true;
    }

    triggerGravitySuspension(liftDur = 1.50) {
      if (this.isGuarding()) return false;
      this.bite.active = false;
      this.guard.active = false;
      this.tailWhip.active = false;
      this.tailWhip.spinAngle = 0;
      this.breath.state = 'idle';
      this.breath.beamPower = 0;
      this.breath.mouthGlow = 0;
      this.breath.dorsalIntensity = 0;
      this.down.active = false;
      this.down.blend = 0;
      this.gravLift = { active: true, timer: 0, liftDuration: liftDur, slamming: false, blend: 0 };
      this.jump.airborne = false;
      this.jump.velY = 0;
      return true;
    }

    forceGravitySlam() {
      if (this.gravLift && this.gravLift.active && !this.gravLift.slamming) {
        this.gravLift.slamming = true;
        this.jump.velY = -20.5;
      }
    }

    triggerFreeze(dur = 2.0) {
      if (this.freeze.immuneTimer > 0 || this.isGuarding()) return false;
      const effDur = this.overheatMode ? Math.min(dur, 1.30) : dur;
      this.freeze.active = true;
      this.freeze.timer = effDur;
      this.freeze.duration = effDur;
      this.freeze.dmgAccum = 0;
      this.freeze.level = 1.0;
      if (this.breath.state === 'charging') this.breath.state = 'idle';
      this.bite.active = false;
      this.tailWhip.active = false;
      return true;
    }

    breakFreeze() {
      this.freeze.active = false;
      this.freeze.timer = 0;
      this.freeze.dmgAccum = 0;
      this.freeze.immuneTimer = 5.0;
      this.freeze.level = 0;
    }

    triggerAtomicBreath() {
      if (this.freeze.active || this.gravLift.active || this.guard.active || this.tailWhip.active || this.down.active || this.bite.active || this.breath.state !== 'idle' || this.breath.cooldownLeft > 0.01) {
        return false;
      }
      // Overheat Scorch Mode accelerates charge (-16%) and recovery; post-blast red glow lasts 2.0s!
      this.breath.chargeDuration = this.overheatMode ? 0.80 : 0.95;
      this.breath.coolDuration = 2.00;
      this.breath.state = 'charging';
      this.breath.timer = 0;
      return true;
    }

    triggerBite() {
      if (this.freeze.active || this.gravLift.active || this.guard.active || this.tailWhip.active || this.down.active || this.bite.active || this.bite.cooldownLeft > 0.01 || this.breath.state === 'charging' || this.breath.state === 'firing') {
        return false;
      }
      if (this.breath.state === 'cooling') {
        this.breath.state = 'idle';
        this.breath.timer = 0;
      }
      this.bite.active = true;
      this.bite.timer = 0;
      this.bite.clampTriggered = false;
      this.bite.ripTriggered = false;
      return true;
    }

    triggerJump() {
      if (this.freeze.active || this.gravLift.active || this.guard.active || this.tailWhip.active || this.down.active || this.jump.airborne || this.jump.cooldownLeft > 0.01 || this.breath.state === 'firing') {
        return false;
      }
      this.jump.airborne = true;
      this.jump.velY = 7.6;
      this.jump.fwdBoost = 2.4;
      this.jump.cooldownLeft = 0.25;
      return true;
    }

    hasSuperArmor() {
      return (this.bite.active && !this.down.active && this.bite.timer >= 0.06 && this.bite.timer <= 1.12) || this.isGuarding();
    }

    triggerFlinch(amount = 1.0) {
      if (!this.down.active && !this.hasSuperArmor()) {
        this.flinch = Math.min(1.3, this.flinch + amount * 0.75);
      }
    }

    triggerKnockdown(isFatal = false) {
      if (this.down.active && this.down.fatal && !isFatal) return false;
      this.breath.state = 'idle';
      this.breath.beamPower = 0;
      this.breath.mouthGlow = 0;
      this.breath.dorsalIntensity = 0;
      this.bite.active = false;
      this.guard.active = false;
      this.tailWhip.active = false;
      this.down.active = true;
      this.down.fatal = !!isFatal;
      this.down.duration = 2.95;
      this.down.timer = 0;
      this.down.crashTriggered = false;
      return true;
    }

    revive() {
      this.down.active = false;
      this.down.fatal = false;
      this.down.timer = 0;
      this.down.blend = 0;
      this.flinch = 0;
      this.overheatMode = false;
      this.postBreathEmberTimer = 0;
      this.breath.previewEmberLock = false;
      this.breath.chestEmber = 0;

      this.groundY = 0;
      this.waterDepth = 0;
      this.guard = { active: false, timer: 0, raiseDur: 0.22, holdDur: 1.00, recoverDur: 0.34, duration: 1.56, bashEmitted: false, brakeEmitted: false, cooldownLeft: 0, cooldown: 6.0, blend: 0 };
      this.tailWhip = { active: false, timer: 0, duration: 2.36, hitEmitted: false, plantEmitted: false, cooldownLeft: 0, cooldown: 9.0, spinAngle: 0 };
      this.gravLift = { active: false, timer: 0, liftDuration: 1.50, slamming: false, blend: 0 };
      this.freeze = { active: false, timer: 0, duration: 2.0, immuneTimer: 0, dmgAccum: 0, level: 0 };
    }

    getBreathStatus() {
      const b = this.breath;
      if (b.state === 'idle') {
        return {
          state: b.cooldownLeft > 0 ? 'cooldown' : 'ready',
          ready: b.cooldownLeft <= 0.01,
          cooldownLeft: b.cooldownLeft
        };
      }
      return { state: b.state, ready: false, cooldownLeft: b.cooldownLeft };
    }

    update(dt, input, obstacles) {
      dt = clamp(dt, 0.0001, 0.08);
      this.time += dt;
      input = input || {};
      obstacles = obstacles || [];
      const stompEvents = [];
      const combatEvents = { stomps: stompEvents, biteHits: [], slams: [], tailWhipHits: [], guardChargeHits: [] };

      if (this.bite.cooldownLeft > 0) this.bite.cooldownLeft = Math.max(0, this.bite.cooldownLeft - dt);
      if (this.jump.cooldownLeft > 0) this.jump.cooldownLeft = Math.max(0, this.jump.cooldownLeft - dt);
      if (this.guard.cooldownLeft > 0) this.guard.cooldownLeft = Math.max(0, this.guard.cooldownLeft - dt);
      if (this.tailWhip.cooldownLeft > 0) this.tailWhip.cooldownLeft = Math.max(0, this.tailWhip.cooldownLeft - dt);
      if (this.freeze.immuneTimer > 0) this.freeze.immuneTimer = Math.max(0, this.freeze.immuneTimer - dt);

      this.flinch = Math.max(0, this.flinch - dt * 2.8);
      this.jump.landSquash = Math.max(0, this.jump.landSquash - dt * 3.8);

      const groundY = (input && typeof input.groundY === 'number') ? input.groundY : 0.0;
      const waterDepth = (input && typeof input.waterDepth === 'number') ? Math.max(0, input.waterDepth) : 0.0;
      this.groundY = groundY;
      this.waterDepth = waterDepth;

      if (!this.jump.airborne && !this.gravLift.active) {
        this.pos[1] = lerp(this.pos[1], groundY, 1 - Math.exp(-14 * dt));
      }

      const waterSlow = 1.0 - clamp(waterDepth / 1.75, 0, 1) * 0.32;

      if (this.freeze.active) {
        this.freeze.timer -= dt;
        this.freeze.level = lerp(this.freeze.level, 1.0, 1 - Math.exp(-12 * dt));
        if (this.freeze.timer <= 0) {
          this.breakFreeze();
        } else {
          const prevY = this.pos[1];
          if (this.jump.airborne || this.pos[1] > groundY + 0.001) {
            this.pos[1] += this.jump.velY * dt;
            this.jump.velY -= 17.8 * dt;
            if (this.pos[1] <= groundY) {
              this.pos[1] = groundY;
              this.jump.velY = 0;
              this.jump.airborne = false;
            }
          }
          const dpy = this.pos[1] - prevY;
          if (Math.abs(dpy) > 1e-6) {
            for (let i = 0; i < BONE.COUNT; i++) {
              this.worldMatrices[i][13] += dpy;
              m4.mul(this.worldMatrices[i], this.skeleton.invBind[i], this.skinMatrices.subarray(i * 16, i * 16 + 16));
            }
          }
          this.lastCombatEvents = combatEvents;
          return stompEvents;
        }
      } else {
        this.freeze.level = Math.max(0, this.freeze.level - dt * 3.5);
      }

      if (this.gravLift.active) {
        this.gravLift.timer += dt;
        if (!this.gravLift.slamming) {
          if (this.gravLift.timer < this.gravLift.liftDuration) {
            const floatTargetY = groundY + 2.95 + 0.14 * Math.sin(this.gravLift.timer * 7.8);
            this.pos[1] = lerp(this.pos[1], floatTargetY, 1 - Math.exp(-4.6 * dt));
            this.gravLift.blend = lerp(this.gravLift.blend, 1.0, 1 - Math.exp(-8.5 * dt));
          } else {
            this.gravLift.slamming = true;
            this.jump.velY = -20.5;
          }
        } else {
          this.gravLift.blend = lerp(this.gravLift.blend, 0.25, 1 - Math.exp(-7.0 * dt));
          this.pos[1] += this.jump.velY * dt;
          this.jump.velY -= 30.0 * dt;
          if (this.pos[1] <= groundY + 0.02) {
            this.pos[1] = groundY;
            this.jump.velY = 0;
            this.jump.airborne = false;
            this.gravLift.active = false;
            this.gravLift.slamming = false;
            this.gravLift.blend = 0.0;
            combatEvents.slams.push({ pos: [this.pos[0], groundY + 0.02, this.pos[2]], intensity: 1.90, type: 'gravitySlam' });
            this.triggerKnockdown(false);
            this.down.duration = 2.05;
            this.down.timer = 0.28;
            this.down.blend = 0.88;
            this.down.crashTriggered = true;
          }
        }
      } else if (this.gravLift.blend > 0.0001) {
        this.gravLift.blend = lerp(this.gravLift.blend, 0.0, 1 - Math.exp(-12.0 * dt));
        if (this.gravLift.blend < 0.005) this.gravLift.blend = 0.0;
      }

      let guardPlant = 0, guardPlow = 0, guardBrake = 0;
      if (this.guard.active) {
        this.guard.timer += dt;
        const gt = this.guard.timer;
        // Heavy arm raise (7.5 rate instead of snappy 18!) & deliberate heavy lower
        this.guard.blend = (gt < this.guard.raiseDur + this.guard.holdDur)
          ? lerp(this.guard.blend, 1.0, 1 - Math.exp(-8.5 * dt))
          : lerp(this.guard.blend, 0.0, 1 - Math.exp(-6.5 * dt));
        // 0.00s~0.24s: Deep 20,000-ton knee-sink brace before plowing forward!
        guardPlant = smoothstep(0.0, 0.16, gt) * (1.0 - smoothstep(0.20, 0.36, gt));
        // 0.20s~0.94s: Heavy shoulder-first bull-plow lean
        guardPlow = smoothstep(0.18, 0.42, gt) * (1.0 - smoothstep(0.84, 1.24, gt));
        // 0.88s~1.48s: Heavy braking ground-skid compression as mass grinds to a halt!
        guardBrake = smoothstep(0.86, 1.04, gt) * (1.0 - smoothstep(1.18, 1.54, gt));

        if (gt >= 0.40 && !this.guard.bashEmitted) {
          this.guard.bashEmitted = true;
          combatEvents.guardChargeHits.push({
            pos: [this.pos[0] + Math.sin(this.yaw) * 1.25, this.pos[1] + 1.75, this.pos[2] + Math.cos(this.yaw) * 1.25],
            dir: [Math.sin(this.yaw), 0, Math.cos(this.yaw)],
            radius: 3.5,
            dmg: 45,
            stagger: 42,
            knockback: 3.8
          });
        }
        if (gt >= 0.94 && !this.guard.brakeEmitted) {
          this.guard.brakeEmitted = true;
          combatEvents.slams.push({ pos: [this.pos[0], groundY + 0.02, this.pos[2]], intensity: 1.05, type: 'heavyStep' });
        }
        if (gt >= this.guard.duration) {
          this.guard.active = false;
          this.guard.cooldownLeft = this.guard.perfectTriggered ? (this.guard.cooldown - 1.5) : this.guard.cooldown;
          this.guard.perfectTriggered = false;
        }
      } else {
        this.guard.blend = lerp(this.guard.blend, 0.0, 1 - Math.exp(-7.5 * dt));
      }

      // Godzilla -1.0 / -0.0 Colossal 20,000-Ton Spinning Tail Whip (2.36s total, deep coil + inertia overshoot + heavy settle!)
      let twBrace = 0, twRoar = 0, twSweepEnv = 0, twOvershoot = 0;
      if (this.tailWhip.active) {
        this.tailWhip.timer += dt;
        const u = clamp(this.tailWhip.timer / this.tailWhip.duration, 0, 1);
        if (u < 0.26) {
          // 0.00s ~ 0.61s: Heavy wide-planted roaring crouch & deep counter-coil (-0.68 rad)
          const wu = smoothstep(0.0, 0.26, u);
          this.tailWhip.spinAngle = lerp(0, -0.68, wu * wu * (3.0 - 2.0 * wu));
          twBrace = wu;
          twRoar = smoothstep(0.06, 0.26, u);
          twSweepEnv = wu * 0.30;
        } else if (u < 0.71) {
          // 0.61s ~ 1.68s: Colossal 1.07s momentum sweep with real heavy slow-in & rotational inertia overshoot (+0.22 rad)!
          const su = (u - 0.26) / 0.45;
          const eased = su * su * su * (su * (su * 6.0 - 15.0) + 10.0); // Quintic heavy-mass ease!
          this.tailWhip.spinAngle = lerp(-0.68, 2 * Math.PI + 0.22, eased);
          twBrace = 1.0;
          twRoar = 1.0 - smoothstep(0.58, 0.71, u) * 0.40;
          twSweepEnv = 0.30 + 0.70 * Math.sin(su * Math.PI * 0.88);
          twOvershoot = smoothstep(0.55, 0.71, u);
        } else {
          // 1.68s ~ 2.36s: Heavy counter-balance stomp & slow mass settle (0.68s)
          const ru = smoothstep(0.71, 1.0, u);
          this.tailWhip.spinAngle = lerp(2 * Math.PI + 0.22, 2 * Math.PI, ru);
          twBrace = 1.0 - ru;
          twRoar = (1.0 - ru) * 0.55;
          twSweepEnv = (1.0 - ru) * 0.82;
          twOvershoot = 1.0 - ru;
          if (!this.tailWhip.plantEmitted && u >= 0.73) {
            this.tailWhip.plantEmitted = true;
            combatEvents.slams.push({ pos: [this.pos[0], groundY + 0.02, this.pos[2]], intensity: 1.15, type: 'heavyStep' });
          }
        }

        if (this.tailWhip.timer >= 1.08 && !this.tailWhip.hitEmitted) {
          this.tailWhip.hitEmitted = true;
          combatEvents.tailWhipHits.push({ pos: [this.pos[0], this.pos[1] + 1.65, this.pos[2]], radius: 5.9, dmg: 62, stagger: 70, knockback: 4.8, liftY: 1.35 });
        }

        if (this.tailWhip.timer >= this.tailWhip.duration) {
          this.tailWhip.active = false;
          this.tailWhip.spinAngle = 0;
          this.tailWhip.cooldownLeft = this.tailWhip.cooldown;
        }
      }

      // Update Knockdown / Collapse state
      let downReel = 0;
      if (this.down.active) {
        this.down.timer += dt;
        const t = this.down.timer;
        downReel = smoothstep(0.0, 0.16, t) * (1.0 - smoothstep(0.22, 0.55, t));
        const crashTarget = t < 0.25 ? 0.0 : smoothstep(0.25, 0.78, t);
        const recStart = Math.min(2.05, this.down.duration - 0.60);
        if (!this.down.fatal && t > recStart) {
          const rec = 1.0 - smoothstep(recStart, this.down.duration, t);
          this.down.blend = rec;
          if (t >= this.down.duration) {
            this.down.active = false;
            this.down.blend = 0;
          }
        } else {
          this.down.blend = lerp(this.down.blend, crashTarget, 1.0 - Math.exp(-12.0 * dt));
        }
        if (!this.down.crashTriggered && t >= 0.72 && this.pos[1] <= this.groundY + 0.08) {
          this.down.crashTriggered = true;
          combatEvents.slams.push({ pos: [this.pos[0], this.groundY + 0.02, this.pos[2]], intensity: 1.45, type: 'knockdown' });
        }
      } else {
        this.down.blend = lerp(this.down.blend, 0, 1.0 - Math.exp(-8.0 * dt));
      }

      // Update Bite state
      if (this.bite.active) {
        this.bite.timer += dt;
        if (this.bite.timer >= this.bite.duration) {
          this.bite.active = false;
          this.bite.timer = 0;
          this.bite.cooldownLeft = 0.32;
        }
      }

      // Update Jump Vertical Physics (skip while levitating in Ghidorah's Gravity Field!)
      if (!this.gravLift.active && (this.jump.airborne || this.pos[1] > groundY + 0.001)) {
        this.pos[1] += this.jump.velY * dt;
        this.jump.velY -= (this.down.active ? 24.0 : 17.8) * dt;
        if (this.pos[1] <= groundY) {
          this.pos[1] = groundY;
          const impactSpd = Math.abs(this.jump.velY);
          this.jump.velY = 0;
          this.jump.airborne = false;
          this.jump.fwdBoost = 0;
          if (impactSpd > 2.5) {
            this.jump.landSquash = clamp(impactSpd / 8.0, 0.4, 1.15);
            combatEvents.slams.push({ pos: [this.pos[0], groundY + 0.02, this.pos[2]], intensity: 1.35, type: 'jumpLand' });
          }
        }
      }

      const downLock = (this.down.active || this.gravLift.active) ? 0.0 : 1.0;
      const breathTurnMult = this.breath.state === 'firing'
        ? 0.21
        : this.breath.state === 'charging'
          ? 0.44
          : 1.0;
      const isFiringLock = breathTurnMult * downLock * (this.tailWhip.active ? 0.15 : 1.0);
      let maxMoveSpeed = 2.35 * (this.breath.state === 'firing' ? 0.25 : 1.0) * downLock;
      maxMoveSpeed *= waterSlow;
      if (this.guard.active) maxMoveSpeed *= 0.30;
      if (this.tailWhip.active) maxMoveSpeed *= 0.20;
      const maxTurnSpeed = 1.85 * isFiringLock;

      let desiredSpeed = 0;
      const turnInput = (input.turn || 0) * downLock;
      if (input.demoWalk) {
        desiredSpeed = maxMoveSpeed * 0.88;
      } else if (input.forward || input.turn) {
        desiredSpeed = (input.forward || 0) * maxMoveSpeed;
      }

      // Heavy Kaiju Forward Momentum Curves (20,000-ton acceleration + plowing deceleration!)
      let lungeBurst = 0;
      if (this.bite.active && !this.down.active) {
        const bt = this.bite.timer;
        if (bt > 0.24 && bt < 0.82) {
          const bu = (bt - 0.24) / 0.58;
          lungeBurst = 5.6 * Math.sin(Math.pow(bu, 0.72) * Math.PI) * waterSlow;
        }
      } else if (this.guard.active && !this.down.active) {
        const gt = this.guard.timer;
        // Wait for initial 0.18s heavy foot-plant, then plow forward with thunderous momentum & heavy braking!
        if (gt > 0.18 && gt < 0.96) {
          const gu = (gt - 0.18) / 0.78;
          lungeBurst = 5.8 * Math.sin(Math.pow(gu, 0.78) * Math.PI) * waterSlow;
        }
      }
      if (this.jump.airborne && (input.forward || 0) > 0.1) {
        desiredSpeed += this.jump.fwdBoost * 0.65;
      }

      if (typeof input.aimYaw === 'number' && downLock > 0.01) {
        // Single-stage damped tracking toward camera/crosshair aimYaw (prevents double-dt turn lag!)
        const aimDiff = Math.atan2(Math.sin(input.aimYaw - this.yaw), Math.cos(input.aimYaw - this.yaw));
        const trackRate = this.breath.state === 'firing' ? 8.0 : this.breath.state === 'charging' ? 10.0 : 12.0;
        const maxTrackSpeed = (this.breath.state === 'firing' ? 2.2 : 5.4) * downLock;
        const rawStep = aimDiff * (1.0 - Math.exp(-trackRate * dt));
        const yawStep = clamp(rawStep, -maxTrackSpeed * dt, maxTrackSpeed * dt);
        this.yaw += yawStep;
        this.targetYaw = this.yaw;
        this.turnRate = lerp(this.turnRate, yawStep / dt, 1.0 - Math.exp(-8.0 * dt));
      } else {
        this.targetYaw += turnInput * maxTurnSpeed * dt;
        const dampRate = this.breath.state === 'firing' ? 2.6 : this.breath.state === 'charging' ? 4.2 : 6.8;
        const yawDiff = Math.atan2(Math.sin(this.targetYaw - this.yaw), Math.cos(this.targetYaw - this.yaw));
        const yawStep = yawDiff * (1.0 - Math.exp(-dampRate * dt));
        this.yaw += yawStep;
        this.turnRate = lerp(this.turnRate, yawStep / dt, 1.0 - Math.exp(-8.0 * dt));
      }

      const targetAimPitch = typeof input.aimPitch === 'number' ? clamp(input.aimPitch, -0.42, 0.42) : 0;
      const pitchRate = this.breath.state === 'firing' ? 2.1 : 5.5;
      this.aimPitch = lerp(this.aimPitch || 0, targetAimPitch, 1.0 - Math.exp(-pitchRate * dt));

      const fwdX = Math.sin(this.yaw);
      const fwdZ = Math.cos(this.yaw);

      // Compute World Translation Velocity (supports pure camera-relative WASD strafing + forward bite dash!)
      let velX = 0, velZ = 0;
      const hasWorldMove = typeof input.worldMoveX === 'number' && typeof input.worldMoveZ === 'number';
      if (hasWorldMove) {
        const moveScale = maxMoveSpeed * (this.jump.airborne ? 1.25 : 1.0);
        velX = input.worldMoveX * moveScale + fwdX * lungeBurst;
        velZ = input.worldMoveZ * moveScale + fwdZ * lungeBurst;
      } else {
        const totalForwardVel = desiredSpeed + lungeBurst;
        velX = fwdX * totalForwardVel;
        velZ = fwdZ * totalForwardVel;
      }

      let actualMovedDist = 0;
      const velMag = Math.hypot(velX, velZ);
      const moveSign = (velX * fwdX + velZ * fwdZ) >= -0.15 ? 1 : -1;
      const lim = this.arenaLimit || 36;

      if (input.demoWalk) {
        actualMovedDist = Math.abs(desiredSpeed) * dt;
      } else if (velMag > 0.01) {
        let resolvedX = clamp(this.pos[0] + velX * dt, -lim, lim);
        let resolvedZ = clamp(this.pos[2] + velZ * dt, -lim, lim);
        const bodyRadius = 1.15;

        for (let i = 0; i < obstacles.length; i++) {
          const ob = obstacles[i];
          if (ob.destroyed) continue;
          const halfX = (ob.halfX || 1.2) + bodyRadius;
          const halfZ = (ob.halfZ || 1.2) + bodyRadius;
          const dx = resolvedX - ob.x;
          const dz = resolvedZ - ob.z;
          if (Math.abs(dx) < halfX && Math.abs(dz) < halfZ) {
            if (ob.destructible && (this.jump.airborne || lungeBurst > 0.8 || velMag > 1.8)) {
              ob.crushHit = (ob.crushHit || 0) + dt * (lungeBurst > 1.0 ? 115 : 65);
            }
            if (halfX - Math.abs(dx) < halfZ - Math.abs(dz)) {
              resolvedX = ob.x + (dx >= 0 ? halfX : -halfX);
            } else {
              resolvedZ = ob.z + (dz >= 0 ? halfZ : -halfZ);
            }
          }
        }

        const stepDX = resolvedX - this.pos[0];
        const stepDZ = resolvedZ - this.pos[2];
        actualMovedDist = Math.hypot(stepDX, stepDZ);
        this.pos[0] = resolvedX;
        this.pos[2] = resolvedZ;
      }

      const relH = Math.max(0, this.pos[1] - groundY);
      const airSuppress = clamp(1.0 - relH * 1.4, 0, 1) * (1.0 - this.down.blend) * (1.0 - this.gravLift.blend);
      const effectiveSpeed = (actualMovedDist / dt + Math.min(0.35, Math.abs(this.turnRate) * 0.28)) * airSuppress;
      const targetBlend = clamp(effectiveSpeed / (2.35 * 0.58), 0, 1);
      const blendRate = targetBlend > this.strideBlend ? 7.5 : 5.2;
      this.strideBlend = lerp(this.strideBlend, targetBlend, 1.0 - Math.exp(-blendRate * dt));

      const strideHalf = 0.54;
      const cycleDistance = strideHalf * 4.0 / 1.1;
      this.walkPhase += (actualMovedDist * moveSign / cycleDistance) * Math.PI * 2.0 * airSuppress;
      if (effectiveSpeed > 0.05 && actualMovedDist < 0.001 && Math.abs(this.turnRate) > 0.25) {
        this.walkPhase += Math.abs(this.turnRate) * 1.4 * dt * airSuppress;
      }

      this.updateAtomicBreath(dt);

      const b = this.breath;
      const db = this.down.blend;
      const breathIdle = Math.sin(this.time * 1.65);
      const sb = this.strideBlend * (1.0 - db);
      const doublePhase = this.walkPhase * 2.0;
      const airBlend = clamp(relH / 0.65, 0, 1);

      // Compute Colossal Godzilla Bite & Full-Torso Wrench Envelopes (1.48s weighty cadence — zero fast dog-shake!)
      let biteCoil = 0, biteLunge = 0, biteCrunch = 0, biteRip = 0, biteJaw = 0;
      if (this.bite.active) {
        const bt = this.bite.timer;
        // 0.00s~0.32s: Heavy rear-back anticipation coil
        biteCoil = smoothstep(0.0, 0.24, bt) * (1.0 - smoothstep(0.26, 0.42, bt));
        // 0.30s~1.12s: Heavy forward body surge
        biteLunge = smoothstep(0.28, 0.50, bt) * (1.0 - smoothstep(1.06, 1.44, bt));
        // 0.48s~0.68s: Heavy downward jaw-clamp impact compression!
        biteCrunch = smoothstep(0.46, 0.53, bt) * (1.0 - smoothstep(0.58, 0.80, bt));
        // 0.62s~1.18s: Slow, massive 1.8Hz full-torso kaiju neck-wrench (replaces fast 32 rad/s buzz!)
        const ripEnv = smoothstep(0.60, 0.72, bt) * (1.0 - smoothstep(1.08, 1.42, bt));
        biteRip = Math.sin((bt - 0.60) * 10.8) * ripEnv;
        const gape = smoothstep(0.04, 0.36, bt) * (1.0 - smoothstep(0.44, 0.52, bt));
        const chomp = smoothstep(0.48, 0.54, bt) * (1.0 - smoothstep(1.10, 1.44, bt));
        biteJaw = gape * 0.68 - chomp * 0.24;
      }

      const flinchBack = Math.sin(clamp(this.flinch, 0, 1) * Math.PI * 0.5) * 0.24 + downReel * 0.38;
      const pelvisBob = -0.082 * Math.cos(doublePhase) * sb
                      + 0.015 * breathIdle * (1 - sb * 0.5)
                      - 0.26 * this.jump.landSquash
                      - 0.20 * biteCoil
                      - 0.16 * biteCrunch
                      - 0.26 * guardPlant
                      - 0.22 * guardBrake
                      - 0.86 * db; // Drops pelvis from 1.44m down to ~0.58m when knocked down prone!
      const lateralSway = 0.095 * Math.sin(this.walkPhase) * sb + 0.16 * twOvershoot + 0.10 * biteRip + 0.08 * db;
      const hipRoll = -0.058 * Math.sin(this.walkPhase) * sb - clamp(this.turnRate * 0.04, -0.08, 0.08) + 0.14 * twOvershoot + 0.08 * biteRip + 0.26 * db;
      const hipYawCounter = -0.060 * Math.sin(this.walkPhase) * sb - 0.18 * biteCoil + 0.12 * biteLunge + 0.18 * biteRip;

      m4.fromTRS(this.pos, 0, this.yaw + this.tailWhip.spinAngle, 0, this.worldMatrices[BONE.ROOT]);

      const gb = this.guard.blend;
      const gl = this.gravLift.blend;
      const pelvisRest = this.skeleton.defs[BONE.PELVIS].pos;
      const pelvisPitch = 0.04 * sb - 0.16 * biteCoil + 0.24 * biteLunge + 0.08 * biteCrunch - 0.06 * guardPlant + 0.20 * guardPlow + 0.10 * guardBrake + 0.25 * twBrace + 0.12 * this.jump.landSquash - 0.08 * airBlend - flinchBack * 0.45 + 1.06 * db + 0.95 * gl;
      m4.mul(
        this.worldMatrices[BONE.ROOT],
        m4.fromTRS(
          [pelvisRest[0] + lateralSway, pelvisRest[1] + pelvisBob - 0.18 * gb - 0.26 * twBrace, pelvisRest[2] - 0.20 * biteCoil + 0.42 * biteLunge - 0.08 * guardPlant + 0.22 * guardPlow - 0.22 * db],
          pelvisPitch,
          hipYawCounter,
          hipRoll
        ),
        this.worldMatrices[BONE.PELVIS]
      );

      const chargeArch = b.state === 'charging' ? Math.sin(clamp(b.timer / b.chargeDuration, 0, 1) * Math.PI * 0.88) : 0;
      const fireBrace = b.beamPower;
      const emberBellows = b.chestEmber * (0.65 + 0.35 * Math.sin(this.time * 6.2));
      const recoilTremor = fireBrace * (Math.sin(this.time * 52.0) * 0.008 + Math.cos(this.time * 37.0) * 0.006);

      const setLocalChain = (id, rx, ry, rz) => {
        const d = this.skeleton.defs[id];
        m4.mul(this.worldMatrices[d.parent], m4.fromTRS(d.pos, rx, ry, rz), this.worldMatrices[id]);
      };

      const turnSpineTwist = clamp(this.turnRate * 0.085, -0.16, 0.16) * (1.0 - db);
      const headSteady = (1.0 - 0.82 * fireBrace) * (1.0 - db * 0.75);

      setLocalChain(
        BONE.SPINE,
        (0.02 * breathIdle - 0.06 * chargeArch + 0.08 * fireBrace - 0.05 * emberBellows + 0.025 * Math.cos(doublePhase) * sb - 0.10 * biteCoil + 0.16 * biteLunge + 0.10 * twBrace - flinchBack * 0.5) * (1.0 - db) + 0.08 * db,
        turnSpineTwist * 0.5 + 0.03 * Math.sin(this.walkPhase) * sb - 0.10 * biteCoil + biteRip * 0.16 + 0.14 * twBrace,
        0.025 * Math.sin(this.walkPhase) * sb
      );
      setLocalChain(
        BONE.CHEST,
        (0.025 * breathIdle - 0.09 * chargeArch + 0.10 * fireBrace - 0.08 * emberBellows + recoilTremor - 0.10 * biteCoil + 0.16 * biteLunge + 0.08 * twBrace - flinchBack * 0.4) * (1.0 - db) - 0.16 * db + 0.03 * breathIdle * db + 0.20 * gb,
        turnSpineTwist * 0.6 + 0.04 * Math.sin(this.walkPhase) * sb - 0.12 * biteCoil + biteRip * 0.22 + 0.18 * twBrace,
        0.02 * Math.sin(this.walkPhase) * sb
      );
      const ap = (this.aimPitch || 0) * (1.0 - db);
      setLocalChain(
        BONE.NECK1,
        (-0.02 * breathIdle - 0.11 * chargeArch + 0.06 * fireBrace - 0.07 * emberBellows + recoilTremor * 0.8 - 0.12 * biteCoil + 0.14 * biteLunge - 0.10 * twRoar - flinchBack * 0.35 + ap * 0.28) * (1.0 - db) - 0.30 * db + 0.08 * gb,
        (turnSpineTwist * 0.7 - 0.03 * Math.sin(this.walkPhase) * sb) * headSteady + biteRip * 0.32 - 0.22 * twBrace,
        biteRip * 0.18
      );
      setLocalChain(
        BONE.NECK2,
        (0.04 + 0.015 * Math.sin(this.time * 1.2) * headSteady - 0.09 * chargeArch + 0.03 * fireBrace - 0.06 * emberBellows + 0.08 * biteLunge - 0.12 * twRoar + ap * 0.34) * (1.0 - db) - 0.28 * db,
        turnSpineTwist * 0.7 * headSteady + biteRip * 0.36 - 0.20 * twBrace + 0.18 * db,
        biteRip * 0.24 - 0.16 * db
      );
      setLocalChain(
        BONE.HEAD,
        (0.06 + 0.02 * Math.sin(this.time * 1.6 + 0.6) * headSteady - 0.06 * chargeArch - 0.06 * fireBrace - 0.14 * emberBellows + recoilTremor - 0.14 * biteCoil - 0.08 * biteLunge - 0.14 * twRoar - flinchBack * 0.4 + ap * 0.42) * (1.0 - db) - 0.26 * db - 0.18 * gb,
        Math.sin(this.time * 0.75) * 0.045 * headSteady * (1 - sb * 0.5) + biteRip * 0.45 - 0.18 * twBrace + 0.12 * db + gl * 0.1 * Math.sin(this.time * 12.0),
        Math.sin(this.time * 0.55) * 0.025 * headSteady - 0.22 * biteCoil + biteRip * 0.52 - 0.22 * db
      );

      let finalJaw = b.jawOpen;
      if (this.bite.active) finalJaw = clamp(0.30 + biteJaw, 0.06, 0.92);
      else if (twRoar > 0.05) finalJaw = Math.max(finalJaw, 0.80 * twRoar);
      else if (gb > 0.2) finalJaw = Math.max(finalJaw, 0.26 * gb);
      else if (this.flinch > 0.2 || downReel > 0.2) finalJaw = Math.max(finalJaw, 0.65);
      else if (db > 0.5) finalJaw = 0.22 + 0.06 * breathIdle;
      setLocalChain(BONE.JAW, finalJaw, 0, 0);

      for (let i = 0; i < 8; i++) {
        const u = (i + 1) / 8;
        const walkSway = Math.sin(this.walkPhase - i * 0.52) * (0.048 + 0.082 * u) * sb;
        const idleSway = Math.sin(this.time * 1.15 - i * 0.45) * (0.025 + 0.052 * u) * (1 - sb * 0.45) * (1.0 - db * 0.7);
        const turnLag = -clamp(this.turnRate * (0.055 + 0.090 * u), -0.26, 0.26) * (1.0 - db);
        const vertWave = Math.cos(doublePhase - i * 0.45) * 0.022 * u * sb + Math.sin(this.time * 1.4 - i * 0.3) * 0.012 * u;
        const airWhip = airBlend * (-0.05 + 0.08 * u);
        // Counter-bend tail upward at base when prone, OR bend downward (-0.23 * gl) so tail droops toward ground when levitated!
        const downTailCounter = db * (i < 3 ? -0.34 : 0.04) - 0.23 * gl * (i < 5 ? 1.0 : 0.45);
        // Horizontal Shoulder-Height Tail Sweep (PELVIS forward pitch +0.22 already raises -Z tail to back level; keep segments horizontal!)
        const whipLift = twSweepEnv * (i === 0 ? 0.06 : i === 1 ? 0.02 : i < 5 ? -0.025 : -0.035);
        const whipLag = this.tailWhip.active
          ? twSweepEnv * (-0.13 - 0.10 * u)
          : 0;
        setLocalChain(BONE.TAIL0 + i, vertWave + airWhip + downTailCounter + whipLift, walkSway + idleSway + turnLag + whipLag, 0);
      }

      for (const side of [1, -1]) {
        const shId = side > 0 ? BONE.SHOULDER_L : BONE.SHOULDER_R;
        const elId = side > 0 ? BONE.ELBOW_L : BONE.ELBOW_R;
        const haId = side > 0 ? BONE.HAND_L : BONE.HAND_R;

        const armSwing = Math.sin(this.walkPhase + (side > 0 ? Math.PI : 0)) * 0.20 * sb;
        const roarSpread = chargeArch * 0.22 + fireBrace * 0.28 + emberBellows * 0.36 + twRoar * 0.48 + flinchBack * 0.55;
        const clawGrapple = biteLunge * 0.55 - biteCoil * 0.35;

        const armFrantic = gl * 0.5 * Math.sin(this.time * 16.5 + side * 1.5);
        // E Guard Pose: Negative rx (-1.06) swings -Y upper arms FORWARD (+Z), while inward ry/rz + elbow fold crosses both clawed forearms squarely across Godzilla's chest!
        const guardShRx = -1.06 * gb;
        const guardShRy = -side * 0.28 * gb;
        const guardShRz = -side * 0.48 * gb;
        const guardElRx = (0.24 + (side > 0 ? 0.08 : -0.06)) * gb;
        const guardElRy = -side * 0.58 * gb;
        const guardElRz = side * 0.24 * gb;

        setLocalChain(
          shId,
          (armSwing - roarSpread * 0.28 + clawGrapple * 0.45 + 0.03 * breathIdle - 0.25 * airBlend) * (1.0 - db) * (1.0 - gb) - 0.62 * db + guardShRx + armFrantic,
          -side * (0.10 + roarSpread * 0.32 - clawGrapple * 0.52) * (1.0 - db) * (1.0 - gb) - side * 0.25 * db + guardShRy,
          side * (0.06 + roarSpread * 0.26) * (1.0 - db) * (1.0 - gb) + side * 0.58 * db + guardShRz
        );
        setLocalChain(
          elId,
          (-0.08 - Math.max(0, armSwing) * 0.22 - roarSpread * 0.18 - clawGrapple * 0.38 + 0.03 * Math.sin(this.time * 1.9 + side)) * (1.0 - db) * (1.0 - gb) - 0.35 * db + guardElRx + armFrantic * 0.5,
          guardElRy,
          guardElRz
        );
        setLocalChain(
          haId,
          (0.06 + roarSpread * 0.22 + clawGrapple * 0.25 + 0.04 * Math.sin(this.time * 2.3)) * (1.0 - gb) + 0.42 * gb,
          -side * 0.18 * gb,
          side * (0.06 + 0.22 * gb)
        );
      }

      this.solveLegIK(0, BONE.HIP_L, BONE.KNEE_L, BONE.ANKLE_L, +1, this.skeleton.poleL, this.walkPhase, strideHalf, stompEvents);
      this.solveLegIK(1, BONE.HIP_R, BONE.KNEE_R, BONE.ANKLE_R, -1, this.skeleton.poleR, this.walkPhase + Math.PI, strideHalf, stompEvents);

      for (let i = 0; i < BONE.COUNT; i++) {
        m4.mul(this.worldMatrices[i], this.skeleton.invBind[i], this.skinMatrices.subarray(i * 16, i * 16 + 16));
      }

      const headMat = this.worldMatrices[BONE.HEAD];
      b.muzzleWorldPos = m4.transformPoint(headMat, [0, -0.05, 0.42]);
      b.beamDirWorld = v3.norm(m4.transformDir(headMat, [0, -0.04, 1.0]));

      const spineMat = this.worldMatrices[BONE.SPINE];
      b.chestWorldPos = m4.transformPoint(spineMat, [0, 0.22, 0.58]);

      // Emit Bite Hit Events (Heavy Jaw Clamp at 0.50s + Brutal Full-Body Wrench at 0.92s!)
      if (this.bite.active) {
        if (!this.bite.clampTriggered && this.bite.timer >= 0.50) {
          this.bite.clampTriggered = true;
          combatEvents.biteHits.push({
            pos: v3.add(b.muzzleWorldPos, v3.scale(b.beamDirWorld, 0.28)),
            dir: b.beamDirWorld,
            isRip: false
          });
          combatEvents.slams.push({ pos: [this.pos[0], groundY + 0.02, this.pos[2]], intensity: 0.95, type: 'heavyStep' });
        }
        if (!this.bite.ripTriggered && this.bite.timer >= 0.92) {
          this.bite.ripTriggered = true;
          combatEvents.biteHits.push({
            pos: v3.add(b.muzzleWorldPos, v3.scale(b.beamDirWorld, 0.24)),
            dir: b.beamDirWorld,
            isRip: true
          });
        }
      }

      this.lastCombatEvents = combatEvents;
      return stompEvents;
    }

    solveLegIK(legIndex, hipId, kneeId, ankleId, side, bindPoleChar, rawPhase, strideHalf, stompEvents) {
      const db = this.down.blend;
      const airBlend = clamp(Math.max(0, this.pos[1] - this.groundY) / 0.65, 0, 1);
      const sb = this.strideBlend * (1.0 - db) * (1.0 - airBlend * 0.85);
      const t = ((rawPhase / (Math.PI * 2)) % 1 + 1) % 1;
      const stanceRatio = 0.56;
      const isStance = (airBlend < 0.1 && db < 0.25) && (sb < 0.06 || t < stanceRatio);

      let strideZ = 0, liftY = 0, footPitch = 0;
      if (t < stanceRatio) {
        const u = t / stanceRatio;
        strideZ = lerp(strideHalf, -strideHalf, u);
        footPitch = u > 0.88 ? smoothstep(0.88, 1.0, u) * 0.26 : 0.0;
      } else {
        const u = (t - stanceRatio) / (1.0 - stanceRatio);
        strideZ = lerp(-strideHalf, strideHalf, smoothstep(0.0, 1.0, u));
        liftY = Math.sin(Math.pow(u, 0.82) * Math.PI) * 0.36;
        footPitch = Math.sin(u * Math.PI * 1.35) * 0.28 * (1 - u * 0.65);
      }

      const gl = this.gravLift.blend;
      const legFranticY = gl * 0.4 * Math.sin(this.time * 16.5 + side * 2.0);
      const legFranticZ = gl * 0.3 * Math.cos(this.time * 16.5 + side * 2.0);
      const restAnkleChar = this.skeleton.worldPos[ankleId];
      // Tuck feet upward when jumping, or splay naturally backward when collapsed prone!
      const jumpTuckY = airBlend * (0.28 + 0.08 * (side > 0 ? 1 : -1));
      const jumpTuckZ = airBlend * (-0.16 * (side > 0 ? 1 : 0.4));
      const normalCharPos = [
        restAnkleChar[0] + side * 0.02 * sb,
        this.ankleHeight + liftY * sb + jumpTuckY + legFranticY,
        restAnkleChar[2] + strideZ * sb + jumpTuckZ + legFranticZ
      ];
      const downCharPos = [
        side * 0.94,
        this.ankleHeight * 0.92,
        -0.96 + (side > 0 ? 0.10 : -0.14)
      ];
      const targetCharPos = v3.lerp(normalCharPos, downCharPos, db);
      footPitch = footPitch * sb + airBlend * 0.32 + db * 0.55;

      const rootMat = this.worldMatrices[BONE.ROOT];
      const A_world = m4.transformPoint(rootMat, targetCharPos);
      const footSoleWorld = [A_world[0], A_world[1] - this.ankleHeight, A_world[2]];
      this.footWorldPos[legIndex] = footSoleWorld;

      if (isStance && !this.prevFootDown[legIndex] && sb > 0.22) {
        stompEvents.push({
          side: side > 0 ? 'L' : 'R',
          pos: [footSoleWorld[0], this.groundY + 0.02, footSoleWorld[2]],
          intensity: clamp(sb, 0.35, 1.0)
        });
      }
      this.prevFootDown[legIndex] = isStance;

      const H_world = m4.transformPoint(this.worldMatrices[BONE.PELVIS], this.skeleton.defs[hipId].pos);
      const L1 = this.L1, L2 = this.L2;
      const dVec = v3.sub(A_world, H_world);
      const rawDist = v3.len(dVec) || 1e-4;
      const d = clamp(rawDist, Math.abs(L1 - L2) + 0.04, (L1 + L2) * 0.985);
      const dHat = v3.scale(dVec, 1 / rawDist);

      const cosAlpha = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
      const x = L1 * cosAlpha;
      const h = Math.sqrt(Math.max(0, L1 * L1 - x * x));

      const poleWorld = v3.norm(m4.transformDir(rootMat, bindPoleChar));
      let pPerp = v3.sub(poleWorld, v3.scale(dHat, v3.dot(poleWorld, dHat)));
      if (v3.len(pPerp) < 1e-4) pPerp = m4.transformDir(rootMat, [0, 0, 1]);
      pPerp = v3.norm(pPerp);

      const K_world = v3.add(H_world, v3.add(v3.scale(dHat, x), v3.scale(pPerp, h)));
      const A_clamped = v3.add(H_world, v3.scale(dHat, d));

      const buildLimbMat = (from, to, outMat) => {
        const upAxis = v3.scale(v3.norm(v3.sub(to, from)), -1);
        const bx = v3.norm(v3.cross(upAxis, poleWorld));
        const bz = v3.norm(v3.cross(bx, upAxis));
        return m4.fromBasisPos(bx, upAxis, bz, from, outMat);
      };

      buildLimbMat(H_world, K_world, this.worldMatrices[hipId]);
      buildLimbMat(K_world, A_clamped, this.worldMatrices[kneeId]);

      const ankleLocal = m4.fromTRS([0, 0, 0], footPitch, 0, 0);
      const rootRotAndAnkle = m4.mul(rootMat, ankleLocal);
      rootRotAndAnkle[12] = A_clamped[0];
      rootRotAndAnkle[13] = A_clamped[1];
      rootRotAndAnkle[14] = A_clamped[2];
      m4.copy(rootRotAndAnkle, this.worldMatrices[ankleId]);
    }

    updateAtomicBreath(dt) {
      const b = this.breath;
      if (b.cooldownLeft > 0) {
        b.cooldownLeft = Math.max(0, b.cooldownLeft - dt);
      }
      if (this.postBreathEmberTimer > 0) {
        this.postBreathEmberTimer = Math.max(0, this.postBreathEmberTimer - dt);
      }

      const computeActiveEmber = () => {
        if (this.overheatMode || b.previewEmberLock) {
          const bellowsGust = 0.88 + 0.34 * Math.sin(this.time * 5.8) + 0.16 * Math.sin(this.time * 13.5);
          return lerp(b.chestEmber, bellowsGust, 1 - Math.exp(-6 * dt));
        }
        if (this.postBreathEmberTimer > 0) {
          const elapsed = 2.00 - this.postBreathEmberTimer;
          const surgeIn = smoothstep(0.0, 0.15, elapsed);
          const fadeOut = Math.pow(smoothstep(2.00, 0.45, elapsed), 1.25);
          const windGust = 0.85 + 0.35 * Math.sin(elapsed * 8.5) + 0.18 * Math.sin(elapsed * 17.5);
          return surgeIn * fadeOut * windGust * 1.25;
        }
        return lerp(b.chestEmber, 0, 1 - Math.exp(-10 * dt));
      };

      if (b.state === 'idle') {
        b.dorsalProgress = 0;
        b.dorsalIntensity = lerp(b.dorsalIntensity, 0, 1 - Math.exp(-8 * dt));
        b.mouthGlow = lerp(b.mouthGlow, 0, 1 - Math.exp(-10 * dt));
        b.beamPower = 0;
        b.chestEmber = computeActiveEmber();
        if (b.chestEmber < 0.004) b.chestEmber = 0;

        if (this.overheatMode || b.previewEmberLock) {
          b.jawOpen = lerp(b.jawOpen, 0.56 + 0.04 * Math.sin(this.time * 5.8), 1 - Math.exp(-6 * dt));
        } else {
          b.jawOpen = lerp(b.jawOpen, 0.30 + 0.026 * Math.sin(this.time * 1.65), 1 - Math.exp(-8 * dt));
        }
        return;
      }

      b.timer += dt;

      if (b.state === 'charging') {
        const u = clamp(b.timer / b.chargeDuration, 0, 1);
        b.dorsalProgress = Math.pow(u, 0.85) * 1.12;
        b.dorsalIntensity = smoothstep(0.0, 0.22, u) * (0.88 + 0.18 * Math.sin(b.timer * 28.0));
        b.mouthGlow = smoothstep(0.18, 0.96, u) * (0.85 + 0.15 * Math.sin(b.timer * 34.0));
        b.beamPower = 0;
        b.chestEmber = computeActiveEmber();
        const preSnap = smoothstep(0.84, 1.0, u);
        b.jawOpen = lerp(0.12 + 0.10 * u, 0.68, preSnap);

        if (b.timer >= b.chargeDuration) {
          b.state = 'firing';
          b.timer = 0;
        }
      } else if (b.state === 'firing') {
        const u = clamp(b.timer / b.fireDuration, 0, 1);
        const ignite = smoothstep(0.0, 0.09, b.timer);
        const tailOff = smoothstep(1.0, 0.88, u);
        const pulse = 0.94 + 0.08 * Math.sin(this.time * 42.0);

        b.dorsalProgress = 1.25;
        b.dorsalIntensity = 1.22 * pulse;
        b.mouthGlow = 1.35 * pulse;
        b.beamPower = ignite * tailOff * pulse;
        b.chestEmber = computeActiveEmber();
        b.jawOpen = 0.72 + 0.025 * Math.sin(this.time * 36.0);

        if (b.timer >= b.fireDuration) {
          b.state = 'cooling';
          b.timer = 0;
          b.cooldownLeft = this.overheatMode ? 0.62 : 0.95;
          // Trigger exact 2.0-second post-Atomic-Breath chest red glow!
          this.postBreathEmberTimer = 2.00;
        }
      } else if (b.state === 'cooling') {
        const u = clamp(b.timer / b.coolDuration, 0, 1);
        b.beamPower = 0;
        b.mouthGlow = Math.pow(1.0 - clamp(u * 3.8, 0, 1), 2.0);
        b.dorsalProgress = 1.25;
        b.dorsalIntensity = Math.pow(1.0 - clamp(u * 1.85, 0, 1), 1.65);
        b.chestEmber = computeActiveEmber();
        b.jawOpen = lerp(0.68, 0.14, smoothstep(0.28, 0.78, u));

        if (b.timer >= b.coolDuration) {
          b.state = 'idle';
          b.timer = 0;
          b.dorsalIntensity = 0;
          b.mouthGlow = 0;
          if (!this.overheatMode && !b.previewEmberLock && this.postBreathEmberTimer <= 0) b.chestEmber = 0;
        }
      }
    }
  }

  function exportToOBJ(mesh, animator) {
    const lines = [
      '# Godzilla 3D Model (Redline Refined, Web-Game Ready)',
      `# Vertices: ${mesh.vertexCount}, Triangles: ${mesh.triangleCount}`,
      'o Godzilla_3D'
    ];
    const pos = mesh.positions, nrm = mesh.normals, jts = mesh.joints, wts = mesh.weights;
    const skin = animator ? animator.skinMatrices : null;

    for (let v = 0; v < mesh.vertexCount; v++) {
      let px = pos[v * 3], py = pos[v * 3 + 1], pz = pos[v * 3 + 2];
      let nx = nrm[v * 3], ny = nrm[v * 3 + 1], nz = nrm[v * 3 + 2];
      if (skin) {
        let sx = 0, sy = 0, sz = 0, snx = 0, sny = 0, snz = 0;
        for (let k = 0; k < 4; k++) {
          const w = wts[v * 4 + k];
          if (w <= 0) continue;
          const m = skin.subarray(jts[v * 4 + k] * 16, jts[v * 4 + k] * 16 + 16);
          sx += (m[0] * px + m[4] * py + m[8] * pz + m[12]) * w;
          sy += (m[1] * px + m[5] * py + m[9] * pz + m[13]) * w;
          sz += (m[2] * px + m[6] * py + m[10] * pz + m[14]) * w;
          snx += (m[0] * nx + m[4] * ny + m[8] * nz) * w;
          sny += (m[1] * nx + m[5] * ny + m[9] * nz) * w;
          snz += (m[2] * nx + m[6] * ny + m[10] * nz) * w;
        }
        px = sx; py = sy; pz = sz;
        const nl = Math.hypot(snx, sny, snz) || 1;
        nx = snx / nl; ny = sny / nl; nz = snz / nl;
      }
      lines.push(`v ${px.toFixed(4)} ${py.toFixed(4)} ${pz.toFixed(4)}`);
      lines.push(`vn ${nx.toFixed(4)} ${ny.toFixed(4)} ${nz.toFixed(4)}`);
    }

    const idx = mesh.indices;
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] + 1, b = idx[i + 1] + 1, c = idx[i + 2] + 1;
      lines.push(`f ${a}//${a} ${b}//${b} ${c}//${c}`);
    }
    return lines.join('\n');
  }

  return {
    MAT,
    BONE,
    v3,
    m4,
    buildGodzillaGeometry,
    GodzillaAnimator,
    exportToOBJ
  };
});
