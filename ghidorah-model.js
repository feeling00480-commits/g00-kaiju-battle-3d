/**
 * King Ghidorah — Dual-Stance (-0.0 Grounded Wing-Walker <-> 2019 Spread-Wing Display) 3D Engine
 * Zero external dependencies. Runs in Vanilla WebGL2 (`ghidorah-viewer.js`) and Three.js (`ghidorah-three.js`).
 *
 * Core Sculpt & Rig Highlights:
 *  1. 58-Bone GPU-Skinned Dual-Stance Rig:
 *     - True Dual-Stance Toggle (`F` key / UI button):
 *       * Stance A (Default — "-0.0 趴地折翼四足姿"): Predatory ~40° forward-pitched body, folded gothic wings with
 *         wrist-talons planted on the ground via 2-Bone IK, alternating 4-limb quadruped walk!
 *       * Stance B ("2019 展翼威嚇展示姿"): Body rears up on Z-jointed dinosaur legs while 4 individual wing-finger
 *         bones (`WING_F0..F3`) fan radially open into a colossal 9.2m scalloped dragon wingspan!
 *     - True Theropod Dinosaur Digitigrade Hind Legs (`HIP -> KNEE -> elevated HOCK -> grounded FOOT`):
 *       Forward femur, backward tibia to an elevated dinosaur hock/ankle joint, and forward tarsometatarsus to talons!
 *     - Broad Fierce Dragon Heads + Spline-Sculpted Crescent/Lyre Curved Golden Crown Horns (matched to S.H.MonsterArts ref!)
 *     - Twin Segmented Whip Tails with Barbed Scythe-Clubs
 *  2. Dual Combat Attacks:
 *     - Attack 1 ("三頭蛇撲接續撕咬"): Coiled viper windup -> Left head lunge & rip -> Right head cross-snap -> Center alpha slam & thrash!
 *     - Attack 2 ("引力射線"): Chest-to-throat sequential golden bio-electric charge -> Rears & spreads wings -> Triple golden lightning beams!
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.GhidorahEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAT = {
    GOLD_SCALE: 0,    // Burnished 24k metallic golden dragon scales (matId 0)
    GOLD_SCUTE: 1,    // Segmented golden-champagne throat & breastplate armor scutes (matId 1)
    WING_MEMBRANE: 2, // Golden-ochre dragon ribs -> warm reddish-bronze / golden-bronze leathery wing membrane (matId 2)
    HORN_CLAW: 3,     // p2 < 0.5: Body-matched burnished gold curved crown horns; p2 >= 0.5: champagne-ivory claws/fangs (matId 3)
    MOUTH_IN: 4,      // Wet crimson-rose dragon gums, rictus & forked tongue (matId 4)
    EYE: 5            // Fierce glowing crimson-amber dragon eyes (matId 5)
  };

  const BONE = {
    ROOT: 0,
    PELVIS: 1,
    CHEST: 2,
    // Center Head (Ichi: 3..9)
    NECK_C0: 3, NECK_C1: 4, NECK_C2: 5, NECK_C3: 6, NECK_C4: 7, HEAD_C: 8, JAW_C: 9,
    // Left Head (Ni: 10..16, +X side)
    NECK_L0: 10, NECK_L1: 11, NECK_L2: 12, NECK_L3: 13, NECK_L4: 14, HEAD_L: 15, JAW_L: 16,
    // Right Head (San: 17..23, -X side)
    NECK_R0: 17, NECK_R1: 18, NECK_R2: 19, NECK_R3: 20, NECK_R4: 21, HEAD_R: 22, JAW_R: 23,
    // Left Colossal Dragon Wing with 4 Independent Fanning Finger Bones (24..30)
    WING_SH_L: 24, WING_EL_L: 25, WING_WR_L: 26, WING_F0_L: 27, WING_F1_L: 28, WING_F2_L: 29, WING_F3_L: 30,
    // Right Colossal Dragon Wing with 4 Independent Fanning Finger Bones (31..37)
    WING_SH_R: 31, WING_EL_R: 32, WING_WR_R: 33, WING_F0_R: 34, WING_F1_R: 35, WING_F2_R: 36, WING_F3_R: 37,
    // Left & Right Theropod Dinosaur Digitigrade Hind Legs (HIP -> KNEE -> elevated HOCK -> grounded FOOT: 38..45)
    HIP_L: 38, KNEE_L: 39, HOCK_L: 40, FOOT_L: 41,
    HIP_R: 42, KNEE_R: 43, HOCK_R: 44, FOOT_R: 45,
    // Twin Segmented Barbed Whip Tails (6 bones each: 46..57)
    TAIL_L0: 46, TAIL_L1: 47, TAIL_L2: 48, TAIL_L3: 49, TAIL_L4: 50, TAIL_L5: 51,
    TAIL_R0: 52, TAIL_R1: 53, TAIL_R2: 54, TAIL_R3: 55, TAIL_R4: 56, TAIL_R5: 57,
    COUNT: 58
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

  // ======================== 58-Bone Hybrid Bind Skeleton ========================
  function createBindSkeleton() {
    const defs = [
      { id: BONE.ROOT,       name: 'root',       parent: -1,            pos: [0, 0, 0] },
      // Forward-pitched predatory dragon spine (~40 deg forward lean!)
      { id: BONE.PELVIS,     name: 'pelvis',     parent: BONE.ROOT,     pos: [0, 1.34, -0.58] },
      { id: BONE.CHEST,      name: 'chest',      parent: BONE.PELVIS,   pos: [0, 0.50, 0.80] }, // world [0, 1.84, 0.22]

      // Center Alpha Neck & Head (Ichi) — Towering muscular S-curve
      { id: BONE.NECK_C0,    name: 'neck_c0',    parent: BONE.CHEST,    pos: [0, 0.20, 0.34] },
      { id: BONE.NECK_C1,    name: 'neck_c1',    parent: BONE.NECK_C0,  pos: [0, 0.36, 0.16] },
      { id: BONE.NECK_C2,    name: 'neck_c2',    parent: BONE.NECK_C1,  pos: [0, 0.44, -0.06] },
      { id: BONE.NECK_C3,    name: 'neck_c3',    parent: BONE.NECK_C2,  pos: [0, 0.42, 0.06] },
      { id: BONE.NECK_C4,    name: 'neck_c4',    parent: BONE.NECK_C3,  pos: [0, 0.32, 0.26] },
      { id: BONE.HEAD_C,     name: 'head_c',     parent: BONE.NECK_C4,  pos: [0, 0.06, 0.25] },
      { id: BONE.JAW_C,      name: 'jaw_c',      parent: BONE.HEAD_C,   pos: [0, -0.072, 0.04] },

      // Left Neck & Head (Ni, +X side) — Serpentine S-curve framing center head (`3c3302ec.jpg` & `0265e540.webp`)
      { id: BONE.NECK_L0,    name: 'neck_l0',    parent: BONE.CHEST,    pos: [0.24, 0.14, 0.30] },
      { id: BONE.NECK_L1,    name: 'neck_l1',    parent: BONE.NECK_L0,  pos: [0.20, 0.32, 0.14] },
      { id: BONE.NECK_L2,    name: 'neck_l2',    parent: BONE.NECK_L1,  pos: [0.22, 0.38, -0.06] },
      { id: BONE.NECK_L3,    name: 'neck_l3',    parent: BONE.NECK_L2,  pos: [0.16, 0.36, 0.08] },
      { id: BONE.NECK_L4,    name: 'neck_l4',    parent: BONE.NECK_L3,  pos: [0.08, 0.26, 0.26] },
      { id: BONE.HEAD_L,     name: 'head_l',     parent: BONE.NECK_L4,  pos: [0.03, 0.05, 0.24] },
      { id: BONE.JAW_L,      name: 'jaw_l',      parent: BONE.HEAD_L,   pos: [0, -0.068, 0.04] },

      // Right Neck & Head (San, -X side)
      { id: BONE.NECK_R0,    name: 'neck_r0',    parent: BONE.CHEST,    pos: [-0.24, 0.14, 0.30] },
      { id: BONE.NECK_R1,    name: 'neck_r1',    parent: BONE.NECK_R0,  pos: [-0.20, 0.32, 0.14] },
      { id: BONE.NECK_R2,    name: 'neck_r2',    parent: BONE.NECK_R1,  pos: [-0.22, 0.38, -0.06] },
      { id: BONE.NECK_R3,    name: 'neck_r3',    parent: BONE.NECK_R2,  pos: [-0.16, 0.36, 0.08] },
      { id: BONE.NECK_R4,    name: 'neck_r4',    parent: BONE.NECK_R3,  pos: [-0.08, 0.26, 0.26] },
      { id: BONE.HEAD_R,     name: 'head_r',     parent: BONE.NECK_R4,  pos: [-0.03, 0.05, 0.24] },
      { id: BONE.JAW_R,      name: 'jaw_r',      parent: BONE.HEAD_R,   pos: [0, -0.068, 0.04] },

      // Left Wing (Bind = Spread Neutral Plane so 4 Finger Bones `F0..F3` both Fan Wide AND Fold Tight cleanly!)
      // L1 (SH->EL) = 1.09m, L2 (EL->WR) = 1.40m => Total reach 2.49m (easily plants on floor y=0.11 OR lifts to y=3.2!)
      { id: BONE.WING_SH_L,  name: 'wing_sh_L',  parent: BONE.CHEST,    pos: [0.42, 0.14, 0.00] },   // world [0.42, 1.98, 0.22]
      { id: BONE.WING_EL_L,  name: 'wing_el_L',  parent: BONE.WING_SH_L,pos: [0.84, -0.44, -0.54] }, // world [1.26, 1.54, -0.32]
      { id: BONE.WING_WR_L,  name: 'wing_wr_L',  parent: BONE.WING_EL_L,pos: [0.58, 1.24, 0.28] },   // world [1.84, 2.78, -0.04]
      { id: BONE.WING_F0_L,  name: 'wing_f0_L',  parent: BONE.WING_WR_L,pos: [0, 0, 0] },
      { id: BONE.WING_F1_L,  name: 'wing_f1_L',  parent: BONE.WING_WR_L,pos: [0, 0, 0] },
      { id: BONE.WING_F2_L,  name: 'wing_f2_L',  parent: BONE.WING_WR_L,pos: [0, 0, 0] },
      { id: BONE.WING_F3_L,  name: 'wing_f3_L',  parent: BONE.WING_WR_L,pos: [0, 0, 0] },

      // Right Wing
      { id: BONE.WING_SH_R,  name: 'wing_sh_R',  parent: BONE.CHEST,    pos: [-0.42, 0.14, 0.00] },
      { id: BONE.WING_EL_R,  name: 'wing_el_R',  parent: BONE.WING_SH_R,pos: [-0.84, -0.44, -0.54] },
      { id: BONE.WING_WR_R,  name: 'wing_wr_R',  parent: BONE.WING_EL_R,pos: [-0.58, 1.24, 0.28] },
      { id: BONE.WING_F0_R,  name: 'wing_f0_R',  parent: BONE.WING_WR_R,pos: [0, 0, 0] },
      { id: BONE.WING_F1_R,  name: 'wing_f1_R',  parent: BONE.WING_WR_R,pos: [0, 0, 0] },
      { id: BONE.WING_F2_R,  name: 'wing_f2_R',  parent: BONE.WING_WR_R,pos: [0, 0, 0] },
      { id: BONE.WING_F3_R,  name: 'wing_f3_R',  parent: BONE.WING_WR_R,pos: [0, 0, 0] },

      // Left Theropod Dinosaur Digitigrade Hind Leg (Z-folded: Femur forward -> Tibia back to elevated Hock -> Metatarsus forward!)
      { id: BONE.HIP_L,      name: 'hip_L',      parent: BONE.PELVIS,   pos: [0.32, -0.06, 0.02] },   // world [0.32, 1.28, -0.56]
      { id: BONE.KNEE_L,     name: 'knee_L',     parent: BONE.HIP_L,    pos: [0.16, -0.38, 0.56] },   // world [0.48, 0.90, 0.00] (Forward Dino Knee!)
      { id: BONE.HOCK_L,     name: 'hock_L',     parent: BONE.KNEE_L,   pos: [0.05, -0.44, -0.48] },  // world [0.53, 0.46, -0.48] (Elevated Dino Hock!)
      { id: BONE.FOOT_L,     name: 'foot_L',     parent: BONE.HOCK_L,   pos: [0.04, -0.37, 0.30] },   // world [0.57, 0.09, -0.18] (Grounded Talons!)

      // Right Theropod Dinosaur Digitigrade Hind Leg
      { id: BONE.HIP_R,      name: 'hip_R',      parent: BONE.PELVIS,   pos: [-0.32, -0.06, 0.02] },
      { id: BONE.KNEE_R,     name: 'knee_R',     parent: BONE.HIP_R,    pos: [-0.16, -0.38, 0.56] },
      { id: BONE.HOCK_R,     name: 'hock_R',     parent: BONE.KNEE_R,   pos: [-0.05, -0.44, -0.48] },
      { id: BONE.FOOT_R,     name: 'foot_R',     parent: BONE.HOCK_R,   pos: [-0.04, -0.37, 0.30] },

      // Left Twin Tail (Sweeps down behind dinosaur legs, arches high & curls with spiked club — `766778b2.jpg`!)
      { id: BONE.TAIL_L0,    name: 'tail_l0',    parent: BONE.PELVIS,   pos: [0.16, -0.18, -0.44] },
      { id: BONE.TAIL_L1,    name: 'tail_l1',    parent: BONE.TAIL_L0,  pos: [0.16, -0.32, -0.56] },
      { id: BONE.TAIL_L2,    name: 'tail_l2',    parent: BONE.TAIL_L1,  pos: [0.20, -0.18, -0.60] },
      { id: BONE.TAIL_L3,    name: 'tail_l3',    parent: BONE.TAIL_L2,  pos: [0.22, 0.16, -0.58] },
      { id: BONE.TAIL_L4,    name: 'tail_l4',    parent: BONE.TAIL_L3,  pos: [0.16, 0.48, -0.44] },
      { id: BONE.TAIL_L5,    name: 'tail_l5',    parent: BONE.TAIL_L4,  pos: [-0.04, 0.50, -0.14] },

      // Right Twin Tail
      { id: BONE.TAIL_R0,    name: 'tail_r0',    parent: BONE.PELVIS,   pos: [-0.16, -0.18, -0.44] },
      { id: BONE.TAIL_R1,    name: 'tail_r1',    parent: BONE.TAIL_R0,  pos: [-0.16, -0.32, -0.56] },
      { id: BONE.TAIL_R2,    name: 'tail_r2',    parent: BONE.TAIL_R1,  pos: [-0.20, -0.18, -0.60] },
      { id: BONE.TAIL_R3,    name: 'tail_r3',    parent: BONE.TAIL_R2,  pos: [-0.22, 0.16, -0.58] },
      { id: BONE.TAIL_R4,    name: 'tail_r4',    parent: BONE.TAIL_R3,  pos: [-0.16, 0.48, -0.44] },
      { id: BONE.TAIL_R5,    name: 'tail_r5',    parent: BONE.TAIL_R4,  pos: [0.04, 0.50, -0.14] }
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

    const computePole = (aId, bId, cId) => {
      const A = worldPos[aId], B = worldPos[bId], C = worldPos[cId];
      const u = v3.sub(B, A);
      const d = v3.sub(C, A);
      const proj = v3.scale(d, v3.dot(u, d) / (v3.dot(d, d) || 1));
      return v3.norm(v3.sub(u, proj));
    };

    const alignSeg = (from, to, pole) => {
      const upAxis = v3.scale(v3.norm(v3.sub(to, from)), -1);
      const bx = v3.norm(v3.cross(upAxis, pole));
      const bz = v3.norm(v3.cross(bx, upAxis));
      return m4.fromBasisPos(bx, upAxis, bz, from);
    };

    // Align 3-segment Dinosaur Leg Bind Matrices (HIP->KNEE, KNEE->HOCK, HOCK->FOOT)
    const legPoleL = computePole(BONE.HIP_L, BONE.KNEE_L, BONE.HOCK_L);
    const legPoleR = computePole(BONE.HIP_R, BONE.KNEE_R, BONE.HOCK_R);
    bindWorld[BONE.HIP_L]  = alignSeg(worldPos[BONE.HIP_L],  worldPos[BONE.KNEE_L], legPoleL);
    bindWorld[BONE.KNEE_L] = alignSeg(worldPos[BONE.KNEE_L], worldPos[BONE.HOCK_L], legPoleL);
    bindWorld[BONE.HOCK_L] = alignSeg(worldPos[BONE.HOCK_L], worldPos[BONE.FOOT_L], [0, 0, 1]);
    bindWorld[BONE.FOOT_L] = m4.fromTRS(worldPos[BONE.FOOT_L], 0, 0, 0);

    bindWorld[BONE.HIP_R]  = alignSeg(worldPos[BONE.HIP_R],  worldPos[BONE.KNEE_R], legPoleR);
    bindWorld[BONE.KNEE_R] = alignSeg(worldPos[BONE.KNEE_R], worldPos[BONE.HOCK_R], legPoleR);
    bindWorld[BONE.HOCK_R] = alignSeg(worldPos[BONE.HOCK_R], worldPos[BONE.FOOT_R], [0, 0, 1]);
    bindWorld[BONE.FOOT_R] = m4.fromTRS(worldPos[BONE.FOOT_R], 0, 0, 0);

    // Align 2-segment Wing-Arm Bind Matrices (SH->EL, EL->WR) + Identity Wrist/Finger Pivots at WR
    const wingPoleL = computePole(BONE.WING_SH_L, BONE.WING_EL_L, BONE.WING_WR_L);
    const wingPoleR = computePole(BONE.WING_SH_R, BONE.WING_EL_R, BONE.WING_WR_R);
    bindWorld[BONE.WING_SH_L] = alignSeg(worldPos[BONE.WING_SH_L], worldPos[BONE.WING_EL_L], wingPoleL);
    bindWorld[BONE.WING_EL_L] = alignSeg(worldPos[BONE.WING_EL_L], worldPos[BONE.WING_WR_L], wingPoleL);
    bindWorld[BONE.WING_WR_L] = m4.fromTRS(worldPos[BONE.WING_WR_L], 0, 0, 0);
    for (let f = 0; f < 4; f++) bindWorld[BONE.WING_F0_L + f] = m4.fromTRS(worldPos[BONE.WING_WR_L], 0, 0, 0);

    bindWorld[BONE.WING_SH_R] = alignSeg(worldPos[BONE.WING_SH_R], worldPos[BONE.WING_EL_R], wingPoleR);
    bindWorld[BONE.WING_EL_R] = alignSeg(worldPos[BONE.WING_EL_R], worldPos[BONE.WING_WR_R], wingPoleR);
    bindWorld[BONE.WING_WR_R] = m4.fromTRS(worldPos[BONE.WING_WR_R], 0, 0, 0);
    for (let f = 0; f < 4; f++) bindWorld[BONE.WING_F0_R + f] = m4.fromTRS(worldPos[BONE.WING_WR_R], 0, 0, 0);

    for (let i = 0; i < BONE.COUNT; i++) {
      invBind[i] = m4.invertRigid(bindWorld[i]);
    }

    return { defs, worldPos, bindWorld, invBind, legPoleL, legPoleR, wingPoleL, wingPoleR };
  }

  // ======================== Procedural Mesh Builder ========================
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
          let mat = st.mat !== undefined ? st.mat : MAT.GOLD_SCALE;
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
          st0.mat !== undefined ? st0.mat : MAT.GOLD_SCALE,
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
          stE.mat !== undefined ? stE.mat : MAT.GOLD_SCALE,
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
        positions: pos,
        normals,
        matData: new Float32Array(this.matData),
        joints: new Float32Array(this.joints),
        weights: new Float32Array(this.weights),
        indices: idx,
        vertexCount: nV,
        triangleCount: idx.length / 3
      };
    }
  }

  function chainSkinWeights(boneChain, u) {
    const f = clamp(u, 0, 1) * (boneChain.length - 1);
    const i0 = Math.min(boneChain.length - 2, Math.floor(f));
    const i1 = i0 + 1;
    const t = smoothstep(0, 1, f - i0);
    if (boneChain[i0] === boneChain[i1]) {
      return { j4: [boneChain[i0], 0, 0, 0], w4: [1, 0, 0, 0] };
    }
    return {
      j4: [boneChain[i0], boneChain[i1], 0, 0],
      w4: [1 - t, t, 0, 0]
    };
  }

  function catmullVec3(pts, u) {
    const f = clamp(u, 0, 1) * (pts.length - 1);
    const k1 = Math.min(pts.length - 2, Math.floor(f));
    const k0 = Math.max(0, k1 - 1);
    const k2 = k1 + 1;
    const k3 = Math.min(pts.length - 1, k1 + 2);
    const t = f - k1;
    const t2 = t * t, t3 = t2 * t;
    const cm = (p0, p1, p2, p3) => 0.5 * (
      2 * p1 + (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3
    );
    return [
      cm(pts[k0][0], pts[k1][0], pts[k2][0], pts[k3][0]),
      cm(pts[k0][1], pts[k1][1], pts[k2][1], pts[k3][1]),
      cm(pts[k0][2], pts[k1][2], pts[k2][2], pts[k3][2])
    ];
  }

  function addCurvedHorn(mb, basePos, dir, bendVec, len, baseR, radialSegs, mat, j4, w4, ringsCount, opts) {
    const d = v3.norm(dir);
    const nRings = ringsCount || 6;
    const aspectY = (opts && opts.aspectY) || 0.90;
    const p2Flag = (opts && opts.p2 !== undefined) ? opts.p2 : undefined;
    const stations = [];
    for (let i = 0; i < nRings; i++) {
      const u = i / (nRings - 1);
      const curve = v3.scale(bendVec, u * u * len);
      const c = v3.add(v3.add(basePos, v3.scale(d, len * u)), curve);
      const r = Math.max(0.0022, baseR * Math.pow(1 - u, 1.02));
      stations.push({
        center: c,
        rx: r,
        ry: r * aspectY,
        mat,
        p1: u,
        p2: p2Flag !== undefined ? p2Flag : (1.0 - 0.15 * (1 - u)),
        j4,
        w4,
        shapeFn: (th, lx, ly) => {
          const ridge = 1.0 + 0.06 * Math.cos(th * 5.0);
          return { lx: lx * ridge, ly: ly * ridge, lz: 0 };
        }
      });
    }
    mb.addLoft(stations, radialSegs, true, true);
  }

  // Dedicated 3D Spline Horn Builder for Iconic Lyre / S-Curved Golden Crown Horns (`3c3302ec.jpg`!)
  function addSplineHorn(mb, ctrlPts, baseR, radialSegs, mat, j4, w4, samples, p2Val) {
    const nS = samples || 12;
    const stations = [];
    for (let i = 0; i < nS; i++) {
      const u = i / (nS - 1);
      const c = catmullVec3(ctrlPts, u);
      const r = Math.max(0.0025, baseR * Math.pow(1 - u, 0.92));
      stations.push({
        center: c,
        rx: r,
        ry: r * 0.86,
        mat,
        p1: u,
        p2: p2Val !== undefined ? p2Val : 0.25,
        j4,
        w4,
        shapeFn: (th, lx, ly) => {
          // Sculpted longitudinal golden dragon-horn ridges (`3c3302ec.jpg`!)
          const ridge = 1.0 + 0.09 * Math.cos(th * 5.0);
          return { lx: lx * ridge, ly: ly * ridge, lz: 0 };
        }
      });
    }
    mb.addLoft(stations, radialSegs, true, true);
  }

  // ======================== Sculpted King Ghidorah Geometry ========================
  function buildGhidorahGeometry() {
    const skel = createBindSkeleton();
    const wp = skel.worldPos;
    const mb = new MeshBuilder();

    // -------------------------------------------------------------------------
    // 1. FORWARD-PITCHED LEAN ATHLETIC DRAGON TORSO (`0265e540.webp` & `3c3302ec.jpg`!)
    //    Lean dinosaur-dragon waist -> broad V-flared 3-neck breastplate -> rear-swept golden dorsal spines!
    // -------------------------------------------------------------------------
    const torsoKfs = [
      { p: [0, 1.18, -0.92], rx: 0.28, ry: 0.26, bp: 0.00 }, // Sacral dual-tail root
      { p: [0, 1.32, -0.62], rx: 0.39, ry: 0.36, bp: 0.18 }, // Lean athletic dinosaur pelvis (`0265e540.webp`!)
      { p: [0, 1.52, -0.26], rx: 0.43, ry: 0.39, bp: 0.44 }, // Taut muscular reptile waist & abdomen
      { p: [0, 1.76, 0.08],  rx: 0.54, ry: 0.46, bp: 0.72 }, // V-flared dragon ribcage
      { p: [0, 1.94, 0.36],  rx: 0.58, ry: 0.44, bp: 0.92 }, // Sculpted 3-lobed triple-neck pectoral breastplate (`3c3302ec.jpg`!)
      { p: [0, 2.06, 0.56],  rx: 0.46, ry: 0.32, bp: 1.00 }  // Triple-clavicle collar merging into 3 necks
    ];
    const torsoChain = [BONE.PELVIS, BONE.PELVIS, BONE.CHEST, BONE.CHEST];
    const torsoStations = [];
    for (let i = 0; i <= 24; i++) {
      const u = i / 24;
      const pos = catmullVec3(torsoKfs.map((k) => k.p), u);
      const f = u * (torsoKfs.length - 1);
      const i0 = Math.min(torsoKfs.length - 2, Math.floor(f));
      const t = f - i0;
      const rx = lerp(torsoKfs[i0].rx, torsoKfs[i0 + 1].rx, t);
      const ry = lerp(torsoKfs[i0].ry, torsoKfs[i0 + 1].ry, t);
      const sk = chainSkinWeights(torsoChain, lerp(torsoKfs[i0].bp, torsoKfs[i0 + 1].bp, t));

      torsoStations.push({
        center: pos,
        rx,
        ry,
        up: [0, 1, 0],
        j4: sk.j4,
        w4: sk.w4,
        shapeFn: (th, lx, ly) => {
          const ct = Math.cos(th), stSin = Math.sin(th);
          const ventralMask = smoothstep(-0.20, -0.88, stSin);
          const scuteWave = ventralMask * Math.sin(u * 68.0) * 0.012;
          const triChest = Math.exp(-Math.pow((u - 0.82) / 0.18, 2)) * ventralMask * Math.cos(ct * 6.0) * 0.032;
          const dorsalKeel = smoothstep(0.55, 1.0, stSin) * 0.038;

          const modLx = lx * (1.0 + 0.14 * Math.pow(Math.abs(ct), 1.35) * smoothstep(0.35, 0.92, u));
          const modLy = ly + dorsalKeel - triChest - scuteWave;
          const isScute = ventralMask > 0.48;
          return {
            lx: modLx,
            ly: modLy,
            lz: 0,
            mat: isScute ? MAT.GOLD_SCUTE : MAT.GOLD_SCALE,
            p1: isScute ? u * 0.14 : 0.0,
            p2: clamp(1.0 + scuteWave * 8.0, 0.58, 1.20)
          };
        }
      });
    }
    mb.addLoft(torsoStations, 26, true, true);

    // Sleek Rear-Swept Golden Dorsal & Shoulder Dragon Spines (`0265e540.webp` & `766778b2.jpg`!)
    const backSpines = [
      { pos: [0.00, 2.12, 0.06],  dir: [0.00, 0.56, -0.83], len: 0.48, r: 0.044, b: BONE.CHEST },
      { pos: [0.00, 1.98, -0.16], dir: [0.00, 0.46, -0.89], len: 0.62, r: 0.048, b: BONE.CHEST },
      { pos: [0.00, 1.78, -0.40], dir: [0.00, 0.36, -0.93], len: 0.48, r: 0.040, b: BONE.PELVIS },
      { pos: [0.00, 1.56, -0.62], dir: [0.00, 0.28, -0.96], len: 0.36, r: 0.034, b: BONE.PELVIS }
    ];
    for (const bs of backSpines) {
      addCurvedHorn(mb, bs.pos, bs.dir, [0, 0.05, -0.04], bs.len, bs.r, 6, MAT.GOLD_SCALE, [bs.b, 0, 0, 0], [1, 0, 0, 0], 6);
    }
    for (const side of [-1, 1]) {
      for (const ss of [
        { pos: [side * 0.24, 2.04, 0.04],  dir: [side * 0.26, 0.52, -0.81], len: 0.54, r: 0.040, b: BONE.CHEST },
        { pos: [side * 0.32, 1.92, -0.12], dir: [side * 0.32, 0.42, -0.85], len: 0.68, r: 0.044, b: BONE.CHEST },
        { pos: [side * 0.26, 1.74, -0.32], dir: [side * 0.28, 0.30, -0.91], len: 0.46, r: 0.036, b: BONE.PELVIS }
      ]) {
        addCurvedHorn(mb, ss.pos, ss.dir, [0, 0.04, -0.04], ss.len, ss.r, 6, MAT.GOLD_SCALE, [ss.b, 0, 0, 0], [1, 0, 0, 0], 6);
      }
    }

    // -------------------------------------------------------------------------
    // 2. THREE SERPENTINE S-NECKS + BROAD CURVED-HORN GOLDEN DRAGON HEADS (`3c3302ec.jpg`!)
    // -------------------------------------------------------------------------
    const neckConfigs = [
      {
        chain: [BONE.CHEST, BONE.NECK_C0, BONE.NECK_C1, BONE.NECK_C2, BONE.NECK_C3, BONE.NECK_C4, BONE.HEAD_C],
        headBone: BONE.HEAD_C,
        jawBone: BONE.JAW_C,
        baseAnchor: [0, 1.96, 0.38],
        baseR: 0.205,
        topR: 0.124,
        hornScale: 1.10,
        headYaw: 0.0
      },
      {
        chain: [BONE.CHEST, BONE.NECK_L0, BONE.NECK_L1, BONE.NECK_L2, BONE.NECK_L3, BONE.NECK_L4, BONE.HEAD_L],
        headBone: BONE.HEAD_L,
        jawBone: BONE.JAW_L,
        baseAnchor: [0.25, 1.88, 0.32],
        baseR: 0.190,
        topR: 0.116,
        hornScale: 1.00,
        headYaw: 0.16
      },
      {
        chain: [BONE.CHEST, BONE.NECK_R0, BONE.NECK_R1, BONE.NECK_R2, BONE.NECK_R3, BONE.NECK_R4, BONE.HEAD_R],
        headBone: BONE.HEAD_R,
        jawBone: BONE.JAW_R,
        baseAnchor: [-0.25, 1.88, 0.32],
        baseR: 0.190,
        topR: 0.116,
        hornScale: 1.00,
        headYaw: -0.16
      }
    ];

    for (let nIdx = 0; nIdx < neckConfigs.length; nIdx++) {
      const cfg = neckConfigs[nIdx];
      const ctrlPts = [
        cfg.baseAnchor,
        wp[cfg.chain[1]],
        wp[cfg.chain[2]],
        wp[cfg.chain[3]],
        wp[cfg.chain[4]],
        wp[cfg.chain[5]],
        v3.lerp(wp[cfg.chain[5]], wp[cfg.headBone], 0.85)
      ];

      const neckStations = [];
      const neckSub = 26;
      for (let i = 0; i <= neckSub; i++) {
        const u = i / neckSub;
        const c = catmullVec3(ctrlPts, u);
        const r = lerp(cfg.baseR, cfg.topR, Math.pow(u, 0.78));
        const sk = chainSkinWeights(cfg.chain, u * 0.94);

        neckStations.push({
          center: c,
          rx: r * 0.96,
          ry: r * 1.06,
          up: [0, 0, -1],
          j4: sk.j4,
          w4: sk.w4,
          shapeFn: (th, lx, ly) => {
            const ct = Math.cos(th), stSin = Math.sin(th);
            const throatMask = smoothstep(-0.18, -0.85, stSin);
            const segRing = Math.sin(u * 88.0) * 0.006;
            const scutePlate = throatMask * Math.sin(u * 96.0) * 0.012;
            const lateralGroove = Math.exp(-Math.pow((stSin + 0.15) / 0.22, 2)) * 0.016 * (r / 0.19);
            const modLx = lx + ct * segRing - Math.sign(ct) * lateralGroove;
            const modLy = ly + stSin * segRing - scutePlate;

            const isScute = throatMask > 0.45;
            const chargeOrder = lerp(0.12, 0.98, u);
            return {
              lx: modLx,
              ly: modLy,
              lz: 0,
              mat: isScute ? MAT.GOLD_SCUTE : MAT.GOLD_SCALE,
              p1: isScute ? chargeOrder : chargeOrder * 0.35,
              p2: clamp(1.0 + (scutePlate + segRing) * 9.0, 0.55, 1.22)
            };
          }
        });

        // Golden Dorsal Neck Spines along the BACK (-Z) crest of each S-neck
        if (i >= 2 && i <= neckSub - 2 && i % 2 === 0) {
          const cPrev = catmullVec3(ctrlPts, Math.max(0, u - 0.04));
          const cNext = catmullVec3(ctrlPts, Math.min(1, u + 0.04));
          const tan = v3.norm(v3.sub(cNext, cPrev));
          const backDir = v3.norm(v3.cross(tan, [1, 0, 0]));
          const spRoot = v3.add(c, v3.scale(backDir, r * 0.84));
          const spDir = v3.norm(v3.add(backDir, v3.scale(tan, 0.38)));
          const hookBend = v3.scale(tan, -0.22);
          const spLen = lerp(0.11, 0.055, u) * (i % 4 === 0 ? 1.12 : 0.90);
          addCurvedHorn(mb, spRoot, spDir, hookBend, spLen, r * 0.15, 5, MAT.HORN_CLAW, sk.j4, sk.w4, 5, { aspectY: 1.38, p2: 0.25 });
        }
      }
      mb.addLoft(neckStations, 18, true, false);

      // Build Broad Fierce Golden Dragon Head with Curved Crescent/Lyre Crown Horns (`3c3302ec.jpg`!)
      buildDragonHead(mb, wp[cfg.headBone], wp[cfg.jawBone], cfg.headBone, cfg.jawBone, cfg.chain[5], cfg.hornScale);
    }

    // -------------------------------------------------------------------------
    // 3. DUAL-STANCE 4-FINGER FANNING / FOLDING DRAGON WINGS (`766778b2.jpg` <-> `20e052c9.jpg`!)
    //    Each wing ray skins to its own dedicated finger bone (`WING_F0..F3`) so it folds into a
    //    compact gothic grounded wing-walker OR fans open into a colossal 9.2m scalloped dragon wing!
    // -------------------------------------------------------------------------
    for (const side of [1, -1]) {
      const shId = side > 0 ? BONE.WING_SH_L : BONE.WING_SH_R;
      const elId = side > 0 ? BONE.WING_EL_L : BONE.WING_EL_R;
      const wrId = side > 0 ? BONE.WING_WR_L : BONE.WING_WR_R;
      const f0Id = side > 0 ? BONE.WING_F0_L : BONE.WING_F0_R;
      const f1Id = side > 0 ? BONE.WING_F1_L : BONE.WING_F1_R;
      const f2Id = side > 0 ? BONE.WING_F2_L : BONE.WING_F2_R;
      const f3Id = side > 0 ? BONE.WING_F3_L : BONE.WING_F3_R;

      const SH = wp[shId], EL = wp[elId], WR = wp[wrId];
      const shRoot = v3.lerp(wp[BONE.CHEST], SH, 0.52);

      // Muscular Scaled Wing-Arm (Shoulder -> Elbow -> Wrist)
      const armChain = [BONE.CHEST, shId, shId, elId, elId, wrId];
      const armPts = [
        { p: shRoot,                 rx: 0.22, ry: 0.24, bp: 0.06 },
        { p: SH,                     rx: 0.20, ry: 0.22, bp: 0.24 },
        { p: v3.lerp(SH, EL, 0.50),  rx: 0.16, ry: 0.18, bp: 0.38 },
        { p: EL,                     rx: 0.14, ry: 0.16, bp: 0.56 },
        { p: v3.lerp(EL, WR, 0.52),  rx: 0.11, ry: 0.12, bp: 0.76 },
        { p: WR,                     rx: 0.10, ry: 0.10, bp: 0.98 }
      ];
      mb.addLoft(armPts.map((st) => {
        const sk = chainSkinWeights(armChain, st.bp);
        return { center: st.p, rx: st.rx, ry: st.ry, up: [0, 0, 1], mat: MAT.GOLD_SCALE, p1: 0, p2: 1.06, j4: sk.j4, w4: sk.w4 };
      }), 14, true, true);

      // Elbow Spur + 3 Heavy Wrist-Knuckle Talons (grips ground in Wing-Walker pose, forms alula claws in Spread pose!)
      addCurvedHorn(mb, v3.add(EL, [side * 0.04, -0.04, -0.08]), [side * 0.35, -0.25, -0.90], [0, 0.04, -0.04], 0.22, 0.038, 5, MAT.HORN_CLAW, [elId, 0, 0, 0], [1, 0, 0, 0], 5, { p2: 0.85 });
      for (const kc of [
        { ox: -0.05, oy: -0.02, oz: 0.08, yaw: -0.32, len: 0.22, r: 0.038 },
        { ox: 0.02,  oy: -0.02, oz: 0.10, yaw: 0.04,  len: 0.27, r: 0.044 },
        { ox: 0.08,  oy: -0.02, oz: 0.07, yaw: 0.36,  len: 0.20, r: 0.036 }
      ]) {
        const cBase = [WR[0] + side * kc.ox, WR[1] + kc.oy, WR[2] + kc.oz];
        const cYaw = side * (0.18 + kc.yaw);
        addCurvedHorn(mb, cBase, [Math.sin(cYaw) * 0.85, -0.45, Math.cos(cYaw) * 0.85], [0, -0.10, 0.04], kc.len, kc.r, 6, MAT.HORN_CLAW, [wrId, 0, 0, 0], [1, 0, 0, 0], 5, { p2: 0.88 });
      }

      // 6 Scalloped Dragon Wing Rays + Flank Attachment:
      //   Rays 0..3: Driven by individual fanning finger bones `f0Id..f3Id`!
      //   Ray 4: Sub-forearm mid-wing ray
      //   Ray 5: Elbow inner wing ray
      //   Ray 6: Body flank attachment
      const rayDefs = [
        { root: WR,                    tip: [side * 3.56, 4.46, -0.22], bow: [side * 0.12, 0.26, -0.04], r0: 0.048, r1: 0.016, claw: 0.28, bA: f0Id, bB: wrId },
        { root: WR,                    tip: [side * 4.58, 3.58, -0.34], bow: [side * 0.18, 0.20, -0.08], r0: 0.046, r1: 0.015, claw: 0.28, bA: f1Id, bB: wrId },
        { root: WR,                    tip: [side * 4.42, 2.38, -0.42], bow: [side * 0.16, 0.12, -0.10], r0: 0.042, r1: 0.014, claw: 0.26, bA: f2Id, bB: wrId },
        { root: WR,                    tip: [side * 3.64, 1.38, -0.44], bow: [side * 0.10, 0.06, -0.10], r0: 0.038, r1: 0.013, claw: 0.24, bA: f3Id, bB: wrId },
        { root: v3.lerp(WR, EL, 0.55), tip: [side * 2.52, 0.96, -0.44], bow: [side * 0.06, 0.02, -0.06], r0: 0.032, r1: 0.012, claw: 0.20, bA: f3Id, bB: elId, mixB: 0.52 },
        { root: EL,                    tip: [side * 1.48, 0.92, -0.52], bow: [side * 0.02, 0.00, -0.04], r0: 0.028, r1: 0.011, claw: 0.16, bA: elId, bB: BONE.CHEST, mixB: 0.22 }
      ];

      const segsAlongRay = 9;
      const raySamples = [];

      for (let rIdx = 0; rIdx < rayDefs.length; rIdx++) {
        const rd = rayDefs[rIdx];
        const pts = [];
        const ribStations = [];

        for (let s = 0; s <= segsAlongRay; s++) {
          const u = s / segsAlongRay;
          const p = v3.add(v3.lerp(rd.root, rd.tip, u), v3.scale(rd.bow, Math.sin(u * Math.PI)));
          const wA = rd.mixB !== undefined ? (1.0 - rd.mixB) * smoothstep(0.05, 0.85, u) : smoothstep(0.04, 0.35, u);
          const j4 = [rd.bA, rd.bB, 0, 0];
          const w4 = [wA, 1.0 - wA, 0, 0];

          pts.push({ p, j4, w4 });
          const ribR = lerp(rd.r0, rd.r1, Math.pow(u, 0.82));
          ribStations.push({
            center: p,
            rx: ribR,
            ry: ribR * 1.08,
            up: [0, 0, 1],
            mat: MAT.GOLD_SCALE,
            p1: u * 0.5,
            p2: 1.12,
            j4,
            w4
          });
        }
        mb.addLoft(ribStations, 7, true, true);
        raySamples.push(pts);

        const dirTip = v3.norm(v3.sub(pts[segsAlongRay].p, pts[segsAlongRay - 1].p));
        addCurvedHorn(
          mb,
          rd.tip,
          dirTip,
          [side * 0.04, -0.08, -0.04],
          rd.claw,
          rd.r1 * 1.15,
          5,
          MAT.HORN_CLAW,
          pts[segsAlongRay].j4,
          pts[segsAlongRay].w4,
          5,
          { p2: 0.88 }
        );
      }

      // Flank Anchor Ray along torso side
      const flankRay = [];
      for (let s = 0; s <= segsAlongRay; s++) {
        const u = s / segsAlongRay;
        const p = v3.lerp([side * 0.44, 1.84, 0.04], [side * 0.34, 1.32, -0.62], u);
        flankRay.push({
          p,
          j4: [BONE.CHEST, BONE.PELVIS, elId, 0],
          w4: [(1 - u) * 0.8, u * 0.8, 0.2, 0]
        });
      }
      raySamples.push(flankRay);

      // Stitch Double-Sided Scalloped Leathery Wing Membranes between adjacent rays!
      const subWeb = 6;
      for (let w = 0; w < raySamples.length - 1; w++) {
        const rayA = raySamples[w];
        const rayB = raySamples[w + 1];

        for (const faceSign of [1, -1]) {
          const grid = [];
          for (let s = 0; s <= segsAlongRay; s++) {
            const u = s / segsAlongRay;
            const row = [];
            for (let k = 0; k <= subWeb; k++) {
              const v = k / subWeb;
              const baseP = v3.lerp(rayA[s].p, rayB[s].p, v);
              const scallop = Math.sin(v * Math.PI) * Math.pow(u, 2.2) * 0.25;
              const rootMid = v3.lerp(rayA[0].p, rayB[0].p, v);
              const inwardDir = v3.norm(v3.sub(rootMid, baseP));
              const camberZ = -Math.sin(v * Math.PI) * Math.sin(u * Math.PI) * 0.08 + faceSign * 0.008;

              const p = [
                baseP[0] + inwardDir[0] * scallop,
                baseP[1] + inwardDir[1] * scallop,
                baseP[2] + inwardDir[2] * scallop + camberZ
              ];

              // Smooth 4-bone skin weight blend across web so membrane folds & fans seamlessly!
              const j4 = [rayA[s].j4[0], rayB[s].j4[0], rayA[s].j4[1], rayB[s].j4[1]];
              const w4 = [
                (1 - v) * rayA[s].w4[0],
                v * rayB[s].w4[0],
                (1 - v) * rayA[s].w4[1],
                v * rayB[s].w4[1]
              ];
              row.push(mb.addVertex(p, MAT.WING_MEMBRANE, Math.sin(v * Math.PI), u, j4, w4));
            }
            grid.push(row);
          }

          for (let s = 0; s < segsAlongRay; s++) {
            for (let k = 0; k < subWeb; k++) {
              const a = grid[s][k], b = grid[s][k + 1], c = grid[s + 1][k + 1], d = grid[s + 1][k];
              if ((side > 0) === (faceSign > 0)) {
                mb.addQuad(a, d, c, b);
              } else {
                mb.addQuad(a, b, c, d);
              }
            }
          }
        }
      }
    }

    // -------------------------------------------------------------------------
    // 4. THEROPOD DINOSAUR DIGITIGRADE HIND LEGS (`0265e540.webp` & `766778b2.jpg`!)
    //    Z-Folded Anatomy: Muscular Forward Thigh -> Backward Shin -> Elevated Hock -> Forward Metatarsus -> Splayed Talons!
    // -------------------------------------------------------------------------
    for (const side of [1, -1]) {
      const hipId  = side > 0 ? BONE.HIP_L  : BONE.HIP_R;
      const kneeId = side > 0 ? BONE.KNEE_L : BONE.KNEE_R;
      const hockId = side > 0 ? BONE.HOCK_L : BONE.HOCK_R;
      const footId = side > 0 ? BONE.FOOT_L : BONE.FOOT_R;

      const H = wp[hipId], K = wp[kneeId], HK = wp[hockId], FT = wp[footId];
      const hipRoot = v3.lerp(wp[BONE.PELVIS], H, 0.45);
      const legChain = [BONE.PELVIS, hipId, hipId, kneeId, kneeId, hockId, hockId, footId];

      const legPts = [
        { p: hipRoot,                rx: 0.25, ry: 0.30, bp: 0.06 }, // Muscular pelvic-hip junction
        { p: H,                      rx: 0.29, ry: 0.35, bp: 0.18 }, // Heavy dinosaur thigh root
        { p: v3.lerp(H, K, 0.52),    rx: 0.26, ry: 0.31, bp: 0.28 }, // Forward-reaching scaly femur (`0265e540.webp`!)
        { p: K,                      rx: 0.19, ry: 0.22, bp: 0.42 }, // Prominent forward dinosaur knee!
        { p: v3.lerp(K, HK, 0.50),   rx: 0.17, ry: 0.20, bp: 0.56 }, // Backward-angled muscular calf/tibia
        { p: HK,                     rx: 0.13, ry: 0.15, bp: 0.72 }, // Elevated dinosaur hock/ankle joint (`y = 0.46`)!
        { p: v3.lerp(HK, FT, 0.52),  rx: 0.11, ry: 0.12, bp: 0.86 }, // Forward-sloping avian/dinosaur tarsometatarsus!
        { p: FT,                     rx: 0.11, ry: 0.10, bp: 0.98 }  // Grounded digitigrade foot pad
      ];

      mb.addLoft(legPts.map((st, idx) => {
        const u = idx / (legPts.length - 1);
        const sk = chainSkinWeights(legChain, st.bp);
        return {
          center: st.p,
          rx: st.rx,
          ry: st.ry,
          up: [side * 0.22, 0.65, 0.72],
          j4: sk.j4,
          w4: sk.w4,
          shapeFn: (th, lx, ly) => {
            const stSin = Math.sin(th);
            // Transverse dinosaur scute ridges along knee & shin (`0265e540.webp` bottom!)
            const dinoScute = stSin > 0.25 ? Math.sin(u * 85.0) * 0.013 : 0;
            return { lx, ly: ly + dinoScute, lz: 0, mat: MAT.GOLD_SCALE, p1: 0, p2: 1.0 + dinoScute * 7.0 };
          }
        };
      }), 16, true, true);

      // Splayed Dinosaur Foot Pad + 3 Forward Hooked Talons + Inner-Rear Hallux Dewclaw
      const footYaw = side * 0.26;
      const fS = Math.sin(footYaw), fC = Math.cos(footYaw);
      const fPt = (lx, y, lz) => [FT[0] + lx * fC + lz * fS, y, FT[2] - lx * fS + lz * fC];

      mb.addLoft([
        { c: fPt(0, 0.08, -0.10), rx: 0.13, ry: 0.08 },
        { c: fPt(0, 0.10, 0.04),  rx: 0.17, ry: 0.09 },
        { c: fPt(0, 0.06, 0.20),  rx: 0.19, ry: 0.07 }
      ].map((f) => ({
        center: f.c, rx: f.rx, ry: f.ry, up: [0, 1, 0], mat: MAT.GOLD_SCALE,
        j4: [footId, hockId, 0, 0], w4: [0.95, 0.05, 0, 0]
      })), 12, true, true);

      const talons = [
        { ry: -0.44, ox: -0.10, oz: 0.16, len: 0.26, rad: 0.046, claw: 0.19 },
        { ry: 0.00,  ox: 0.00,  oz: 0.20, len: 0.32, rad: 0.054, claw: 0.23 },
        { ry: 0.44,  ox: 0.10,  oz: 0.16, len: 0.26, rad: 0.046, claw: 0.19 },
        { ry: -2.50, ox: -0.07, oz: -0.08,len: 0.15, rad: 0.036, claw: 0.13 }
      ];
      for (const tl of talons) {
        const yw = footYaw + tl.ry * side;
        const dx = Math.sin(yw), dz = Math.cos(yw);
        const s0 = fPt(tl.ox * side, 0.055, tl.oz);
        const s1 = [s0[0] + dx * tl.len * 0.55, 0.045, s0[2] + dz * tl.len * 0.55];
        const s2 = [s0[0] + dx * tl.len, 0.035, s0[2] + dz * tl.len];
        mb.addLoft([
          { center: s0, rx: tl.rad, ry: tl.rad * 0.80 },
          { center: s1, rx: tl.rad * 0.80, ry: tl.rad * 0.66 },
          { center: s2, rx: tl.rad * 0.60, ry: tl.rad * 0.50 }
        ].map((st) => ({ center: st.center, rx: st.rx, ry: st.ry, up: [0, 1, 0], mat: MAT.GOLD_SCALE, j4: [footId, 0, 0, 0], w4: [1, 0, 0, 0] })), 8, true, true);

        addCurvedHorn(mb, [s2[0], 0.036, s2[2]], [dx * 0.95, -0.18, dz * 0.95], [0, -0.08, 0], tl.claw, tl.rad * 0.58, 6, MAT.HORN_CLAW, [footId, 0, 0, 0], [1, 0, 0, 0], 5, { p2: 0.85 });
      }
    }

    // -------------------------------------------------------------------------
    // 5. TWIN WHIP TAILS WITH SPIKED BARBED CLUBS (`766778b2.jpg` & `8bfe5313.jpg`!)
    // -------------------------------------------------------------------------
    for (const side of [1, -1]) {
      const tBase = side > 0 ? BONE.TAIL_L0 : BONE.TAIL_R0;
      const tailChain = [BONE.PELVIS, tBase, tBase + 1, tBase + 2, tBase + 3, tBase + 4, tBase + 5];
      const ctrlPts = [
        [side * 0.14, 1.24, -0.82],
        wp[tBase],
        wp[tBase + 1],
        wp[tBase + 2],
        wp[tBase + 3],
        wp[tBase + 4],
        wp[tBase + 5]
      ];

      const tailStations = [];
      const tailSub = 30;
      for (let i = 0; i <= tailSub; i++) {
        const u = i / tailSub;
        const c = catmullVec3(ctrlPts, u);
        const clubEnv = Math.exp(-Math.pow((u - 0.88) / 0.08, 2));
        const r = lerp(0.165, 0.038, Math.pow(u, 0.72)) + clubEnv * 0.042;
        const sk = chainSkinWeights(tailChain, u);

        tailStations.push({
          center: c,
          rx: r * (1.0 + clubEnv * 0.25),
          ry: r,
          up: [0, 1, 0],
          j4: sk.j4,
          w4: sk.w4,
          shapeFn: (th, lx, ly) => {
            const stSin = Math.sin(th);
            const ring = Math.sin(u * 112.0) * 0.007 * (1 - u * 0.45);
            return {
              lx: lx + Math.cos(th) * ring,
              ly: ly + stSin * ring,
              lz: 0,
              mat: stSin < -0.45 ? MAT.GOLD_SCUTE : MAT.GOLD_SCALE,
              p1: 0,
              p2: 1.0 + ring * 18.0
            };
          }
        });

        if (i >= 23 && i <= 29) {
          const cPrev = catmullVec3(ctrlPts, u - 0.03);
          const cNext = catmullVec3(ctrlPts, Math.min(1, u + 0.03));
          const tan = v3.norm(v3.sub(cNext, cPrev));
          const bx = v3.norm(v3.cross([0, 1, 0], tan));
          const by = v3.norm(v3.cross(tan, bx));
          const spikeCount = 5;
          const phase = (i % 2) * (Math.PI / spikeCount);
          const barbEnv = Math.sin(((i - 22) / 8) * Math.PI);
          for (let k = 0; k < spikeCount; k++) {
            const ang = phase + (k / spikeCount) * Math.PI * 2;
            const radial = v3.norm(v3.add(v3.scale(bx, Math.cos(ang)), v3.scale(by, Math.sin(ang))));
            const spDir = v3.norm(v3.add(radial, v3.scale(tan, 0.40)));
            const spRoot = v3.add(c, v3.scale(radial, r * 0.65));
            addCurvedHorn(mb, spRoot, spDir, v3.scale(tan, 0.25), 0.13 + 0.13 * barbEnv, 0.024 * (0.7 + 0.4 * barbEnv), 5, MAT.HORN_CLAW, sk.j4, sk.w4, 4, { p2: 0.80 });
          }
        }
      }
      mb.addLoft(tailStations, 14, true, true);

      const tipP = catmullVec3(ctrlPts, 1.0);
      const tipTan = v3.norm(v3.sub(tipP, catmullVec3(ctrlPts, 0.94)));
      const tipSk = chainSkinWeights(tailChain, 1.0);
      addCurvedHorn(mb, tipP, tipTan, [0, 0.03, 0], 0.20, 0.028, 5, MAT.HORN_CLAW, tipSk.j4, tipSk.w4, 5, { p2: 0.80 });
    }

    return { mesh: mb.finalize(), skeleton: skel };
  }

  // ======================== Broad Fierce Golden Dragon Head + Curved Lyre/Crescent Crown Horns (`3c3302ec.jpg`!!) ========================
  function buildDragonHead(mb, hO, jO, headId, jawId, neckTopId, hornScale) {
    // Wider, fiercer, angular golden dragon skull (`頭部比現在略寬` — matched to `3c3302ec.jpg`!)
    const craniumProfiles = [
      { dz: -0.16, dy: -0.018, rx: 0.132, ry: 0.118 }, // Muscular neck-occiput blend
      { dz: -0.03, dy: 0.016,  rx: 0.168, ry: 0.134 }, // Broad flared dragon occiput & cheekbones (`3c3302ec.jpg`!)
      { dz: 0.08,  dy: 0.025,  rx: 0.172, ry: 0.128 }, // Wide fierce temporal skull
      { dz: 0.18,  dy: 0.018,  rx: 0.144, ry: 0.110 }, // Heavy angry V-shaped supraorbital brow
      { dz: 0.25,  dy: -0.004, rx: 0.108, ry: 0.080 }, // Steep forehead stop into broad dragon snout
      { dz: 0.35,  dy: -0.009, rx: 0.094, ry: 0.070 }, // Broad snarling dragon muzzle
      { dz: 0.42,  dy: 0.002,  rx: 0.084, ry: 0.072 }, // Upturned dragon nasal boss
      { dz: 0.46,  dy: -0.018, rx: 0.060, ry: 0.052 },
      { dz: 0.49,  dy: -0.040, rx: 0.030, ry: 0.026 }  // Sharp predatory upper beak hook
    ];

    mb.addLoft(craniumProfiles.map((p) => {
      const wH = smoothstep(-0.15, 0.02, p.dz);
      return {
        center: [hO[0], hO[1] + p.dy, hO[2] + p.dz],
        rx: p.rx,
        ry: p.ry,
        up: [0, 1, 0],
        j4: [headId, neckTopId, 0, 0],
        w4: [wH, 1 - wH, 0, 0],
        shapeFn: (th, lx, ly) => {
          const ct = Math.cos(th), stSin = Math.sin(th);
          let sx = lx, sy = ly, p2 = 1.0;

          // Angular dragon cheekbone flare + snarling snout ridges (`3c3302ec.jpg`!)
          if (p.dz > -0.02 && p.dz < 0.22 && Math.abs(stSin) < 0.45) {
            sx *= 1.0 + 0.09 * (1.0 - Math.abs(stSin) / 0.45);
          }
          if (stSin > 0.42 && p.dz > 0.18 && p.dz < 0.40) {
            const snarl = Math.cos(p.dz * 88.0) * 0.0055 * smoothstep(0.42, 0.95, stSin);
            sy += snarl;
            p2 += snarl * 24.0;
          }
          const noseBoss = Math.exp(-Math.pow((p.dz - 0.42) / 0.032, 2)) * smoothstep(0.35, 0.95, stSin);
          sy += noseBoss * 0.011;
          const nostril = Math.exp(-Math.pow((p.dz - 0.42) / 0.022, 2))
                        * Math.exp(-Math.pow((stSin - 0.32) / 0.18, 2))
                        * smoothstep(0.48, 0.92, Math.abs(ct));
          sx -= Math.sign(ct) * nostril * 0.021;
          sy -= nostril * 0.008;
          p2 -= nostril * 0.72;

          const eyeSock = Math.exp(-Math.pow((p.dz - 0.18) / 0.046, 2))
                        * Math.exp(-Math.pow((stSin - 0.18) / 0.22, 2))
                        * smoothstep(0.55, 0.95, Math.abs(ct));
          sx -= Math.sign(ct) * eyeSock * 0.034;
          p2 -= eyeSock * 0.68;

          if (stSin < -0.12 && p.dz > 0.02) {
            sy = lerp(-0.022, -0.048, smoothstep(0.02, 0.44, p.dz)) - p.dy;
            if (Math.abs(ct) < 0.72 && p.dz < 0.43) {
              sy += 0.024;
              p2 = 0.25;
            }
          }
          return { lx: sx, ly: sy, lz: 0, mat: MAT.GOLD_SCALE, p1: 0, p2: clamp(p2, 0.18, 1.25) };
        }
      };
    }), 24, false, true);

    // Upper Oral Roof Liner
    mb.addLoft([
      { dz: 0.05, dy: -0.018, rx: 0.112, ry: 0.012 },
      { dz: 0.22, dy: -0.028, rx: 0.086, ry: 0.012 },
      { dz: 0.40, dy: -0.042, rx: 0.052, ry: 0.010 }
    ].map((p) => ({
      center: [hO[0], hO[1] + p.dy, hO[2] + p.dz],
      rx: p.rx, ry: p.ry, up: [0, 1, 0], mat: MAT.MOUTH_IN, p1: 0.65, p2: 0.55,
      j4: [headId, 0, 0, 0], w4: [1, 0, 0, 0]
    })), 10, true, true);

    // Central Sculpted Golden Crown Crest between Main Horns (`3c3302ec.jpg` center head crown!)
    addSplineHorn(
      mb,
      [
        [hO[0], hO[1] + 0.095, hO[2] + 0.05],
        [hO[0], hO[1] + 0.155, hO[2] - 0.03],
        [hO[0], hO[1] + 0.225, hO[2] - 0.09],
        [hO[0], hO[1] + 0.285 * hornScale, hO[2] - 0.12]
      ],
      0.040 * hornScale,
      6,
      MAT.HORN_CLAW,
      [headId, 0, 0, 0],
      [1, 0, 0, 0],
      8,
      0.25
    );

    for (const side of [-1, 1]) {
      // Twin Inner Crown Spires flanking the central crest (`3c3302ec.jpg`!)
      addSplineHorn(
        mb,
        [
          [hO[0] + side * 0.036, hO[1] + 0.092, hO[2] + 0.04],
          [hO[0] + side * 0.058, hO[1] + 0.165, hO[2] - 0.04],
          [hO[0] + side * 0.068, hO[1] + 0.245, hO[2] - 0.10],
          [hO[0] + side * 0.055, hO[1] + 0.315 * hornScale, hO[2] - 0.12]
        ],
        0.028 * hornScale,
        6,
        MAT.HORN_CLAW,
        [headId, 0, 0, 0],
        [1, 0, 0, 0],
        8,
        0.25
      );

      // PAIR 1: ICONIC LYRE / S-CURVED MAIN GOLDEN DRAGON HORNS (`3c3302ec.jpg` 1:1!)
      // Sweeps outward & backward from skull, curves strongly upward through mid-section, and flares into a regal S-lyre tip!
      const hs = hornScale;
      addSplineHorn(
        mb,
        [
          [hO[0] + side * 0.066,       hO[1] + 0.082,       hO[2] + 0.03],
          [hO[0] + side * 0.142 * hs,  hO[1] + 0.185 * hs,  hO[2] - 0.09 * hs],
          [hO[0] + side * 0.152 * hs,  hO[1] + 0.325 * hs,  hO[2] - 0.17 * hs],
          [hO[0] + side * 0.182 * hs,  hO[1] + 0.460 * hs,  hO[2] - 0.20 * hs]
        ],
        0.052 * hs,
        9,
        MAT.HORN_CLAW,
        [headId, 0, 0, 0],
        [1, 0, 0, 0],
        14,
        0.25
      );

      // PAIR 2: Secondary Curved Golden Temporal Horn (`3c3302ec.jpg` outer frill curve!)
      addSplineHorn(
        mb,
        [
          [hO[0] + side * 0.112,       hO[1] + 0.048,       hO[2] + 0.02],
          [hO[0] + side * 0.180 * hs,  hO[1] + 0.115 * hs,  hO[2] - 0.09 * hs],
          [hO[0] + side * 0.212 * hs,  hO[1] + 0.215 * hs,  hO[2] - 0.17 * hs],
          [hO[0] + side * 0.228 * hs,  hO[1] + 0.310 * hs,  hO[2] - 0.20 * hs]
        ],
        0.038 * hs,
        7,
        MAT.HORN_CLAW,
        [headId, 0, 0, 0],
        [1, 0, 0, 0],
        10,
        0.25
      );

      // PAIR 3 & 4: Flared Cheek & Jaw-Angle Golden Frill Spikes (`3c3302ec.jpg`!)
      addCurvedHorn(
        mb,
        [hO[0] + side * 0.132, hO[1] + 0.008, hO[2] + 0.02],
        [side * 0.58, 0.12, -0.80],
        [-side * 0.06, 0.18, 0.04],
        0.22 * hs,
        0.030,
        6,
        MAT.HORN_CLAW,
        [headId, 0, 0, 0],
        [1, 0, 0, 0],
        6,
        { p2: 0.25 }
      );
      addCurvedHorn(
        mb,
        [hO[0] + side * 0.124, hO[1] - 0.028, hO[2] + 0.03],
        [side * 0.60, -0.14, -0.78],
        [0, 0.08, 0],
        0.16,
        0.024,
        5,
        MAT.HORN_CLAW,
        [headId, 0, 0, 0],
        [1, 0, 0, 0],
        5,
        { p2: 0.25 }
      );

      // Heavy Angry V-Shaped Supraorbital Brow Ridge (`3c3302ec.jpg`!)
      const browPts = [
        { p: [hO[0] + side * 0.020, hO[1] + 0.048, hO[2] + 0.245], r: 0.020 },
        { p: [hO[0] + side * 0.072, hO[1] + 0.070, hO[2] + 0.215], r: 0.027 },
        { p: [hO[0] + side * 0.122, hO[1] + 0.090, hO[2] + 0.150], r: 0.028 },
        { p: [hO[0] + side * 0.146, hO[1] + 0.102, hO[2] + 0.080], r: 0.020 }
      ];
      mb.addLoft(browPts.map((b) => ({
        center: b.p, rx: b.r, ry: b.r * 0.78, up: [side * 0.35, 0.92, 0.12],
        mat: MAT.GOLD_SCALE, p1: 0, p2: 1.22, j4: [headId, 0, 0, 0], w4: [1, 0, 0, 0]
      })), 7, true, true);

      // Corner Rictus Membrane
      const rictusSt = [
        { c: [hO[0] + side * 0.088, hO[1] - 0.020, hO[2] + 0.125], rx: 0.009, ry: 0.032, j4: [headId, jawId, 0, 0], w4: [0.92, 0.08, 0, 0] },
        { c: [lerp(hO[0], jO[0], 0.5) + side * 0.085, lerp(hO[1] - 0.020, jO[1] + 0.018, 0.5), hO[2] + 0.110], rx: 0.011, ry: 0.040, j4: [headId, jawId, 0, 0], w4: [0.50, 0.50, 0, 0] },
        { c: [jO[0] + side * 0.082, jO[1] + 0.018, jO[2] + 0.120], rx: 0.009, ry: 0.032, j4: [jawId, headId, 0, 0], w4: [0.92, 0.08, 0, 0] }
      ];
      mb.addLoft(rictusSt.map((rs) => ({
        center: rs.c, rx: rs.rx, ry: rs.ry, up: [0, 0, 1],
        mat: MAT.MOUTH_IN, p1: 0.25, p2: 0.92, j4: rs.j4, w4: rs.w4
      })), 8, true, true);

      // Fierce Glowing Crimson-Amber Dragon Eye
      const eC = [hO[0] + side * 0.106, hO[1] + 0.045, hO[2] + 0.185];
      const gFwd = v3.norm([side * 0.44, -0.05, 0.89]);
      const gRt = v3.norm(v3.cross([0, 1, 0], gFwd));
      const gUp = v3.norm(v3.cross(gFwd, gRt));
      const eR = 0.020;
      const eSt = [];
      for (let i = 0; i <= 8; i++) {
        const phi = (i / 8) * Math.PI, sp = Math.max(0.04, Math.sin(phi)), cp = -Math.cos(phi), fF = cp > 0 ? 1.0 : 2.5;
        eSt.push({
          center: v3.add(eC, v3.scale(gFwd, cp * eR)),
          rx: eR * sp, ry: eR * 0.84 * sp, up: gUp,
          j4: [headId, 0, 0, 0], w4: [1, 0, 0, 0],
          shapeFn: (th, lx, ly) => ({ lx, ly, lz: 0, mat: MAT.EYE, p1: (lx / eR) * fF, p2: (ly / eR) * fF })
        });
      }
      mb.addLoft(eSt, 10, true, true);
    }

    // Broad Spiked Dragon Lower Jaw + Forked Tongue + Fangs
    const jawProfiles = [
      { dz: -0.06, dy: 0.002, rx: 0.132, ry: 0.050, nb: 0.30 },
      { dz: 0.05,  dy: 0.006, rx: 0.120, ry: 0.045, nb: 0.0  },
      { dz: 0.18,  dy: 0.010, rx: 0.094, ry: 0.038, nb: 0.0  },
      { dz: 0.32,  dy: 0.012, rx: 0.068, ry: 0.032, nb: 0.0  },
      { dz: 0.42,  dy: 0.016, rx: 0.038, ry: 0.022, nb: 0.0  }
    ];
    mb.addLoft(jawProfiles.map((p) => ({
      center: [jO[0], jO[1] + p.dy, jO[2] + p.dz],
      rx: p.rx, ry: p.ry, up: [0, 1, 0],
      j4: [jawId, neckTopId, 0, 0], w4: [1 - p.nb, p.nb, 0, 0],
      shapeFn: (th, lx, ly) => {
        const stSin = Math.sin(th);
        const sy = stSin > 0.2 ? (0.026 - p.dy) : ly;
        return { lx, ly: sy, lz: 0, mat: stSin < -0.45 ? MAT.GOLD_SCUTE : MAT.GOLD_SCALE, p1: 0.98, p2: 1.0 };
      }
    })), 16, true, true);

    mb.addLoft([
      { dz: 0.06, dy: 0.023, rx: 0.072, ry: 0.008 },
      { dz: 0.22, dy: 0.024, rx: 0.052, ry: 0.008 },
      { dz: 0.38, dy: 0.023, rx: 0.024, ry: 0.006 }
    ].map((p) => ({
      center: [jO[0], hO[1] !== undefined ? jO[1] + p.dy : 0, jO[2] + p.dz],
      rx: p.rx, ry: p.ry, up: [0, 1, 0], mat: MAT.MOUTH_IN, p1: 0.32, p2: 0.88,
      j4: [jawId, 0, 0, 0], w4: [1, 0, 0, 0]
    })), 10, true, true);

    addCurvedHorn(mb, [jO[0], jO[1] + 0.006, jO[2] + 0.41], [0, -0.45, 0.89], [0, -0.05, 0], 0.038, 0.015, 5, MAT.HORN_CLAW, [jawId, 0, 0, 0], [1, 0, 0, 0], 4, { p2: 0.25 });

    mb.addLoft([
      { c: [jO[0], jO[1] + 0.026, jO[2] + 0.08], rx: 0.040, ry: 0.012 },
      { c: [jO[0], jO[1] + 0.034, jO[2] + 0.20], rx: 0.030, ry: 0.010 },
      { c: [jO[0], jO[1] + 0.036, jO[2] + 0.31], rx: 0.018, ry: 0.007 }
    ].map((t) => ({ center: t.c, rx: t.rx, ry: t.ry, up: [0, 1, 0], mat: MAT.MOUTH_IN, p1: 0.22, p2: 0.92, j4: [jawId, 0, 0, 0], w4: [1, 0, 0, 0] })), 8, true, true);
    for (const side of [-1, 1]) {
      addCurvedHorn(mb, [jO[0] + side * 0.007, jO[1] + 0.036, jO[2] + 0.30], [side * 0.20, -0.02, 0.98], [0, -0.06, 0], 0.13, 0.009, 5, MAT.MOUTH_IN, [jawId, 0, 0, 0], [1, 0, 0, 0], 4, { p2: 0.92 });
    }

    const addFangRow = (isUpper, count) => {
      for (const side of [-1, 1]) {
        for (let t = 0; t < count; t++) {
          const u = t / (count - 1);
          const zR = isUpper ? lerp(0.08, 0.45, u) : lerp(0.07, 0.40, u);
          const arch = (isUpper ? lerp(0.118, 0.040, u) : lerp(0.100, 0.032, u)) * (u > 0.85 ? lerp(1, 0.28, (u - 0.85) / 0.15) : 1);
          const lipY = lerp(-0.020, -0.044, u);
          const isCanine = (t === count - 2 || t === count - 3 || t === 2);
          const fS = (isCanine ? 1.28 : 0.84) + 0.22 * Math.sin(u * Math.PI);
          const base = isUpper
            ? [hO[0] + side * arch, hO[1] + lipY, hO[2] + zR]
            : [jO[0] + side * arch, jO[1] + 0.026, jO[2] + zR];
          const bId = isUpper ? headId : jawId;
          addCurvedHorn(mb, base, isUpper ? [side * 0.05, -1.0, -0.08] : [side * 0.05, 1.0, 0.05], [0, 0, -0.03], (isUpper ? 0.032 : 0.026) * fS, 0.0066 * fS, 5, MAT.HORN_CLAW, [bId, 0, 0, 0], [1, 0, 0, 0], 4, { p2: 0.92 });
        }
      }
    };
    addFangRow(true, 10);
    addFangRow(false, 9);
  }

  // ======================== Dual-Stance Combat & Dinosaur-Leg / 4-Finger-Wing Animator ========================
  class GhidorahAnimator {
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

      // TRUE DUAL-STANCE TOGGLE:
      //   wingsSpread = false (Default): "-0.0 趴地折翼四足動作" (Grounded Wing-Walker Quadruped!)
      //   wingsSpread = true  (Toggled): "2019 巨翼展開威嚇展示" (Colossal 9.2m Spread-Wing Display!)
      this.wingsSpread = false;
      this.wingSpreadBlend = 0.0;

      this.prevFootDown = [true, true, true, true]; // [DinoFootL, DinoFootR, WingWristL, WingWristR]
      this.footWorldPos = [
        [0.57, 0, -0.18],
        [-0.57, 0, -0.18],
        [1.36, 0, 0.72],
        [-1.36, 0, 0.72]
      ];

      const wp = skeleton.worldPos;
      this.legL1 = v3.dist(wp[BONE.HIP_L], wp[BONE.KNEE_L]);
      this.legL2 = v3.dist(wp[BONE.KNEE_L], wp[BONE.HOCK_L]);
      this.hockOffset = v3.sub(wp[BONE.HOCK_L], wp[BONE.FOOT_L]); // [-0.04, +0.37, -0.30]
      this.footHeight = wp[BONE.FOOT_L][1];

      this.wingL1 = v3.dist(wp[BONE.WING_SH_L], wp[BONE.WING_EL_L]);
      this.wingL2 = v3.dist(wp[BONE.WING_EL_L], wp[BONE.WING_WR_L]);
      this.wristGroundHeight = 0.12;

      this.beam = {
        state: 'idle',
        timer: 0,
        chargeDuration: 1.05,
        fireDuration: 2.25,
        coolDuration: 1.15,
        cooldownLeft: 0,
        neckProgress: 0,
        neckIntensity: 0,
        mouthGlow: 0,
        beamPower: 0,
        residualSpark: 0
      };

      this.bite = {
        active: false,
        timer: 0,
        duration: 2.05,
        cooldownLeft: 0,
        snapTriggered: [false, false, false]
      };

      this.muzzles = [
        { pos: [0, 3.6, 1.7], dir: [0, -0.08, 1] },
        { pos: [0.9, 3.3, 1.6], dir: [-0.08, -0.08, 1] },
        { pos: [-0.9, 3.3, 1.6], dir: [0.08, -0.08, 1] }
      ];

      // Jump + Spread-Wing Flap Liftoff & Short Aerial Glide Physics (Space / Multi-Space!)
      this.flight = {
        velY: 0,
        airborne: false,
        gliding: false,
        energy: 100,
        maxEnergy: 100,
        flapActive: false,
        flapTimer: 0,
        flapDuration: 0.52,
        bankRoll: 0,
        landSquash: 0,
        cooldownLeft: 0
      };

      // Hit Flinch & Knockdown / Defeat Collapse
      this.flinch = 0;
      this.down = {
        active: false,
        fatal: false,
        timer: 0,
        blend: 0,
        crashTriggered: false,
        duration: 3.05
      };

      this.arenaLimit = 36;
      this.update(0.016, {}, []);
    }

    toggleWingsSpread() {
      if (this.down.active) return this.wingsSpread;
      this.wingsSpread = !this.wingsSpread;
      if (!this.wingsSpread) this.flight.gliding = false;
      return this.wingsSpread;
    }

    triggerGravityBeams() {
      if (this.down.active || this.beam.state !== 'idle' || this.beam.cooldownLeft > 0.01 || this.bite.active) return false;
      this.beam.state = 'charging';
      this.beam.timer = 0;
      return true;
    }

    triggerSnakeBiteCombo() {
      if (this.down.active || this.bite.active || this.bite.cooldownLeft > 0.01 || this.beam.state !== 'idle') return false;
      this.bite.active = true;
      this.bite.timer = 0;
      this.bite.snapTriggered = [false, false, false];
      return true;
    }

    // Spacebar:
    //   Folded Quadruped Stance (wingsSpread === false): Agile Quadruped Jump only (+30% ground rush stance!)
    //   Spread-Wing Stance (wingsSpread === true): Wing-Beat Liftoff & Consecutive-Space Flight/Glide (+50% flight speed!)
    triggerJumpOrFlap() {
      if (this.down.active) return false;
      const fl = this.flight;

      // Folded Grounded Quadruped Stance -> Pure Quadruped Leap (must toggle F to spread wings for flight!)
      if (!this.wingsSpread) {
        if (fl.airborne || fl.cooldownLeft > 0.01) return false;
        fl.airborne = true;
        fl.gliding = false;
        fl.velY = 7.6;
        fl.cooldownLeft = 0.22;
        return { mode: 'jump' };
      }

      // Spread-Wing Flap Liftoff & Aerial Wing-Beat Boost!
      if (fl.energy < 18 || (fl.flapActive && fl.flapTimer < 0.16)) {
        return false;
      }
      fl.energy = Math.max(0, fl.energy - 22);
      fl.airborne = true;
      fl.gliding = true;
      fl.flapActive = true;
      fl.flapTimer = 0;
      const altFactor = clamp(1.0 - Math.max(0, this.pos[1] - 3.6) / 2.8, 0.25, 1.0);
      fl.velY = Math.max(fl.velY * 0.42 + 6.8 * altFactor, 5.8 * altFactor);
      return { mode: 'flap' };
    }

    triggerFlinch(amount = 1.0) {
      if (!this.down.active) {
        this.flinch = Math.min(1.3, this.flinch + amount * 0.75);
      }
    }

    triggerKnockdown(isFatal = false) {
      if (this.down.active && this.down.fatal && !isFatal) return false;
      this.beam.state = 'idle';
      this.beam.beamPower = 0;
      this.beam.mouthGlow = 0;
      this.beam.neckIntensity = 0;
      this.bite.active = false;
      this.flight.gliding = false;
      this.flight.flapActive = false;
      this.down.active = true;
      this.down.fatal = !!isFatal;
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
      this.flight.energy = this.flight.maxEnergy;
    }

    updateCombatStates(dt) {
      if (this.bite.cooldownLeft > 0) this.bite.cooldownLeft = Math.max(0, this.bite.cooldownLeft - dt);
      if (this.bite.active) {
        this.bite.timer += dt;
        if (this.bite.timer >= this.bite.duration) {
          this.bite.active = false;
          this.bite.timer = 0;
          this.bite.cooldownLeft = this.wingsSpread ? 0.45 : 0.34;
        }
      }

      const b = this.beam;
      if (b.cooldownLeft > 0) b.cooldownLeft = Math.max(0, b.cooldownLeft - dt);
      if (b.state === 'idle') {
        b.neckProgress = 0;
        b.neckIntensity = lerp(b.neckIntensity, 0, 1.0 - Math.exp(-8.0 * dt));
        b.mouthGlow = lerp(b.mouthGlow, 0, 1.0 - Math.exp(-10.0 * dt));
        b.beamPower = 0;
        b.residualSpark = lerp(b.residualSpark, 0, 1.0 - Math.exp(-4.0 * dt));
        return;
      }

      b.timer += dt;
      if (b.state === 'charging') {
        const u = clamp(b.timer / b.chargeDuration, 0, 1);
        b.neckProgress = Math.pow(u, 0.82) * 1.12;
        b.neckIntensity = smoothstep(0.0, 0.20, u) * (0.88 + 0.20 * Math.sin(b.timer * 34.0));
        b.mouthGlow = smoothstep(0.22, 0.96, u) * (0.85 + 0.18 * Math.sin(b.timer * 40.0));
        b.beamPower = 0;
        b.residualSpark = u * 0.40;
        if (b.timer >= b.chargeDuration) {
          b.state = 'firing';
          b.timer = 0;
        }
      } else if (b.state === 'firing') {
        const u = clamp(b.timer / b.fireDuration, 0, 1);
        const pulse = 0.92 + 0.12 * Math.sin(this.time * 52.0);
        b.neckProgress = 1.25;
        b.neckIntensity = 1.25 * pulse;
        b.mouthGlow = 1.40 * pulse;
        b.beamPower = smoothstep(0.0, 0.08, b.timer) * smoothstep(1.0, 0.88, u) * pulse;
        b.residualSpark = 0.85;
        if (b.timer >= b.fireDuration) {
          b.state = 'cooling';
          b.timer = 0;
        }
      } else if (b.state === 'cooling') {
        const u = clamp(b.timer / b.coolDuration, 0, 1);
        const fade = Math.pow(1.0 - u, 1.7);
        b.neckProgress = 1.25;
        b.neckIntensity = fade * 0.65;
        b.mouthGlow = Math.pow(1.0 - u, 2.8) * 0.5;
        b.beamPower = 0;
        b.residualSpark = Math.sin(u * Math.PI * 0.85) * (1.0 - u * 0.4) * 0.95;
        if (b.timer >= b.coolDuration) {
          b.state = 'idle';
          b.timer = 0;
          b.cooldownLeft = 0.55;
        }
      }
    }

    update(dt, input, obstacles) {
      dt = clamp(dt, 0.0001, 0.08);
      this.time += dt;
      input = input || {};
      obstacles = obstacles || [];
      const events = { stomps: [], biteSnaps: [], slams: [], wingGusts: [] };

      const fl = this.flight;
      if (fl.cooldownLeft > 0) fl.cooldownLeft = Math.max(0, fl.cooldownLeft - dt);
      fl.landSquash = Math.max(0, fl.landSquash - dt * 3.8);
      this.flinch = Math.max(0, this.flinch - dt * 2.8);

      // Update Wing-Flap Cycle
      if (fl.flapActive) {
        const prevT = fl.flapTimer;
        fl.flapTimer += dt;
        if (prevT < 0.26 && fl.flapTimer >= 0.26) {
          events.wingGusts.push({ pos: [this.pos[0], Math.max(0.05, this.pos[1]), this.pos[2]], intensity: 1.15 });
        }
        if (fl.flapTimer >= fl.flapDuration) {
          fl.flapActive = false;
          fl.flapTimer = 0;
        }
      }

      // Update Knockdown / Collapse State
      let downReel = 0;
      if (this.down.active) {
        this.down.timer += dt;
        const t = this.down.timer;
        downReel = smoothstep(0.0, 0.16, t) * (1.0 - smoothstep(0.22, 0.55, t));
        const crashTarget = t < 0.25 ? 0.0 : smoothstep(0.25, 0.85, t);
        if (!this.down.fatal && t > 2.10) {
          this.down.blend = 1.0 - smoothstep(2.10, this.down.duration, t);
          if (t >= this.down.duration) {
            this.down.active = false;
            this.down.blend = 0;
          }
        } else {
          this.down.blend = lerp(this.down.blend, crashTarget, 1.0 - Math.exp(-11.0 * dt));
        }
        if (!this.down.crashTriggered && t >= 0.72 && this.pos[1] <= 0.10) {
          this.down.crashTriggered = true;
          events.slams.push({ pos: [this.pos[0], 0.02, this.pos[2]], intensity: 1.5, type: 'knockdown' });
        }
      } else {
        this.down.blend = lerp(this.down.blend, 0, 1.0 - Math.exp(-8.0 * dt));
      }

      // Update Vertical Jump / Wing-Beat Flight & Aerodynamic Glide Physics!
      if (fl.airborne || this.pos[1] > 0.001) {
        this.pos[1] = Math.min(6.4, this.pos[1] + fl.velY * dt);
        let grav = 17.2;
        if (this.down.active) {
          grav = 25.0;
        } else if (this.wingsSpread && fl.gliding) {
          // True Aerodynamic Dragon Glide when descending!
          grav = fl.velY < 0 ? 3.85 : 13.8;
          fl.energy = Math.max(0, fl.energy - dt * 5.5);
          if (fl.energy <= 0.5 && fl.velY < 0) grav = 9.5;
        }
        fl.velY -= grav * dt;
        if (fl.gliding && this.wingsSpread && !this.down.active) {
          fl.velY = Math.max(fl.velY, -2.65); // Smooth terminal glide descent!
        }

        if (this.pos[1] <= 0) {
          this.pos[1] = 0;
          const impactSpd = Math.abs(fl.velY);
          fl.velY = 0;
          fl.airborne = false;
          fl.gliding = false;
          if (impactSpd > 2.2) {
            fl.landSquash = clamp(impactSpd / 7.5, 0.35, 1.1);
            events.slams.push({ pos: [this.pos[0], 0.02, this.pos[2]], intensity: clamp(impactSpd / 5.5, 0.8, 1.4), type: 'jumpLand' });
          }
        }
      } else {
        // Rapidly recharge wing-flight stamina while grounded!
        fl.energy = Math.min(fl.maxEnergy, fl.energy + dt * 42.0);
      }

      const downLock = this.down.active ? 0.0 : 1.0;
      const isGlidingNow = fl.airborne && this.wingsSpread && !this.down.active;
      const moveMult = ((this.beam.state === 'firing' || this.bite.active) ? (isGlidingNow ? 0.55 : 0.25) : 1.0) * downLock;
      const beamTurnMult = this.beam.state === 'firing'
        ? 0.21
        : this.beam.state === 'charging'
          ? 0.44
          : this.bite.active
            ? 0.45
            : 1.0;
      // Asymmetric F-Key Stance Speeds (Base = 2.55 m/s):
      //  - Folded Quadruped (趴地四足): +30% speed (3.32 m/s) for ferocious ground pursuit!
      //  - Spread-Wing Ground Walk (展翅步行): -10% speed (2.30 m/s)
      //  - Spread-Wing Aerial Flight/Glide (展翅飛行): +50% speed (3.83 m/s)!
      const baseSpeed = 2.55;
      const stanceSpeed = isGlidingNow
        ? baseSpeed * 1.50
        : (this.wingsSpread ? baseSpeed * 0.90 : baseSpeed * 1.30);
      const maxMoveSpeed = stanceSpeed * moveMult;
      const maxTurnSpeed = (isGlidingNow ? 2.15 : (!this.wingsSpread ? 2.00 : 1.75)) * beamTurnMult * downLock;

      let desiredSpeed = input.demoWalk ? maxMoveSpeed * 0.88 : (input.forward || 0) * maxMoveSpeed;
      // Natural forward aerodynamic glide carry while soaring!
      if (isGlidingNow && (input.forward || 0) >= -0.05) {
        desiredSpeed = Math.max(desiredSpeed, 1.65 * downLock);
      }
      // Forward lunge during Triple-Viper Bite
      if (this.bite.active && !this.down.active && this.bite.timer > 0.32 && this.bite.timer < 1.48) {
        desiredSpeed += 1.25;
      }

      const turnInput = (input.turn || 0) * downLock;
      if (typeof input.aimYaw === 'number' && downLock > 0.01) {
        const aimDiff = Math.atan2(Math.sin(input.aimYaw - this.yaw), Math.cos(input.aimYaw - this.yaw));
        const maxStep = maxTurnSpeed * dt;
        this.targetYaw = this.yaw + clamp(aimDiff, -maxStep, maxStep);
      } else {
        this.targetYaw += turnInput * maxTurnSpeed * dt;
      }

      const dampRate = this.beam.state === 'firing' ? 2.5 : this.beam.state === 'charging' ? 4.2 : 6.8;
      const yawDiff = Math.atan2(Math.sin(this.targetYaw - this.yaw), Math.cos(this.targetYaw - this.yaw));
      const yawStep = yawDiff * (1.0 - Math.exp(-dampRate * dt));
      this.yaw += yawStep;
      this.turnRate = lerp(this.turnRate, yawStep / dt, 1.0 - Math.exp(-8.0 * dt));
      fl.bankRoll = lerp(fl.bankRoll, isGlidingNow ? clamp(-this.turnRate * 0.22, -0.34, 0.34) : 0, 1.0 - Math.exp(-6.0 * dt));

      const targetAimPitch = typeof input.aimPitch === 'number' ? clamp(input.aimPitch, -0.46, 0.48) : 0;
      const pitchRate = this.beam.state === 'firing' ? 2.1 : 5.5;
      this.aimPitch = lerp(this.aimPitch || 0, targetAimPitch, 1.0 - Math.exp(-pitchRate * dt));

      const fwdX = Math.sin(this.yaw), fwdZ = Math.cos(this.yaw);
      let velX = 0, velZ = 0;
      const hasWorldMove = typeof input.worldMoveX === 'number' && typeof input.worldMoveZ === 'number';
      const biteFwd = (this.bite.active && !this.down.active && this.bite.timer > 0.32 && this.bite.timer < 1.48) ? 1.35 : 0;
      if (hasWorldMove) {
        velX = input.worldMoveX * maxMoveSpeed + fwdX * biteFwd;
        velZ = input.worldMoveZ * maxMoveSpeed + fwdZ * biteFwd;
        if (isGlidingNow && Math.hypot(input.worldMoveX, input.worldMoveZ) < 0.1) {
          velX += fwdX * 1.55 * downLock;
          velZ += fwdZ * 1.55 * downLock;
        }
      } else {
        velX = fwdX * desiredSpeed;
        velZ = fwdZ * desiredSpeed;
      }

      let actualMovedDist = 0;
      const velMag = Math.hypot(velX, velZ);
      const moveSign = (velX * fwdX + velZ * fwdZ) >= -0.15 ? 1 : -1;
      const lim = this.arenaLimit || 36;

      if (input.demoWalk) {
        actualMovedDist = Math.abs(desiredSpeed) * dt;
      } else if (velMag > 0.01) {
        let rx = clamp(this.pos[0] + velX * dt, -lim, lim);
        let rz = clamp(this.pos[2] + velZ * dt, -lim, lim);
        const bodyRad = 1.30;
        for (let i = 0; i < obstacles.length; i++) {
          const ob = obstacles[i];
          if (ob.destroyed) continue;
          if (ob.h && this.pos[1] > ob.h + 0.15) continue;
          const hx = (ob.halfX || 1.2) + bodyRad, hz = (ob.halfZ || 1.2) + bodyRad;
          const dx = rx - ob.x, dz = rz - ob.z;
          if (Math.abs(dx) < hx && Math.abs(dz) < hz) {
            if (ob.destructible && (fl.airborne || this.bite.active || velMag > 2.0)) {
              ob.crushHit = (ob.crushHit || 0) + dt * 75;
            }
            if (hx - Math.abs(dx) < hz - Math.abs(dz)) rx = ob.x + (dx >= 0 ? hx : -hx);
            else rz = ob.z + (dz >= 0 ? hz : -hz);
          }
        }
        actualMovedDist = Math.hypot(rx - this.pos[0], rz - this.pos[2]);
        this.pos[0] = rx;
        this.pos[2] = rz;
      }

      const db = this.down.blend;
      const airBlend = clamp(this.pos[1] / 0.55, 0, 1);
      const groundActive = (1.0 - airBlend) * (1.0 - db);
      const effSpd = (actualMovedDist / dt + Math.min(0.35, Math.abs(this.turnRate) * 0.28)) * groundActive;
      const targetBlend = clamp(effSpd / (2.55 * 0.58), 0, 1);
      this.strideBlend = lerp(this.strideBlend, targetBlend, 1.0 - Math.exp(-(targetBlend > this.strideBlend ? 7.5 : 5.2) * dt));

      const strideHalf = 0.54;
      const cycleDist = strideHalf * 4.0 / 1.12;
      this.walkPhase += (actualMovedDist * moveSign / cycleDist) * Math.PI * 2.0 * groundActive;
      if (effSpd > 0.05 && actualMovedDist < 0.001 && Math.abs(this.turnRate) > 0.25) {
        this.walkPhase += Math.abs(this.turnRate) * 1.4 * dt * groundActive;
      }

      this.updateCombatStates(dt);

      // Smoothly transition between Grounded Wing-Walker (0.0) and Spread-Wing Display / Flight (1.0)!
      const beamWingFlare = this.beam.state === 'charging'
        ? smoothstep(0.05, 0.85, this.beam.timer / this.beam.chargeDuration)
        : this.beam.state === 'firing' ? 1.0 : this.beam.state === 'cooling' ? (1.0 - this.beam.timer / this.beam.coolDuration) * 0.7 : 0.0;
      const wantSpread = Math.max(this.wingsSpread ? 1.0 : 0.0, beamWingFlare, db * 0.92);
      this.wingSpreadBlend = lerp(this.wingSpreadBlend, wantSpread, 1.0 - Math.exp(-6.5 * dt));

      const ws = this.wingSpreadBlend;
      const sb = this.strideBlend * (1.0 - db);
      const dbl = this.walkPhase * 2.0;
      const breathIdle = Math.sin(this.time * 1.8);
      const flinchBack = Math.sin(clamp(this.flinch, 0, 1) * Math.PI * 0.5) * 0.22 + downReel * 0.36;

      // Active Wing-Flap Vertical Body Recoil
      let flapBodyBob = 0;
      if (fl.flapActive) {
        const fu = fl.flapTimer / fl.flapDuration;
        flapBodyBob = Math.sin(fu * Math.PI * 2.0 - 0.8) * 0.14;
      } else if (isGlidingNow) {
        flapBodyBob = Math.sin(this.time * 4.2) * 0.07;
      }

      let biteBodyZ = 0, biteBodyPitch = 0;
      if (this.bite.active) {
        const bt = this.bite.timer;
        const coil = Math.exp(-Math.pow((bt - 0.16) / 0.12, 2));
        const s1 = Math.exp(-Math.pow((bt - 0.46) / 0.15, 2));
        const s2 = Math.exp(-Math.pow((bt - 0.88) / 0.15, 2));
        const s3 = Math.exp(-Math.pow((bt - 1.34) / 0.20, 2));
        biteBodyZ = -0.18 * coil + 0.22 * s1 + 0.24 * s2 + 0.46 * s3;
        biteBodyPitch = -0.10 * coil + 0.08 * s1 + 0.08 * s2 + 0.18 * s3;
      }

      const pelvisBob = -0.060 * Math.cos(dbl) * sb
                      + 0.018 * breathIdle * (1 - sb * 0.5)
                      + 0.16 * ws * (1.0 - db)
                      + flapBodyBob
                      - 0.22 * fl.landSquash
                      - 0.86 * db; // Drops pelvis to ~0.48m when collapsed prone!
      const latSway = 0.075 * Math.sin(this.walkPhase) * sb;

      m4.fromTRS(this.pos, 0, this.yaw, fl.bankRoll, this.worldMatrices[BONE.ROOT]);

      const pelvRest = this.skeleton.defs[BONE.PELVIS].pos;
      const glidePitch = isGlidingNow ? 0.16 : 0.0;
      m4.mul(
        this.worldMatrices[BONE.ROOT],
        m4.fromTRS(
          [pelvRest[0] + latSway, pelvRest[1] + pelvisBob, pelvRest[2] + 0.16 * ws * (1.0 - db) + biteBodyZ],
          (-0.22 * ws + biteBodyPitch + 0.04 * sb + glidePitch - flinchBack * 0.5) * (1.0 - db) + 0.34 * db,
          -0.05 * Math.sin(this.walkPhase) * sb,
          -0.04 * Math.sin(this.walkPhase) * sb - clamp(this.turnRate * 0.04, -0.08, 0.08) - 0.16 * db
        ),
        this.worldMatrices[BONE.PELVIS]
      );

      const setLocalChain = (id, rx, ry, rz, extraOffset) => {
        const d = this.skeleton.defs[id];
        const p = extraOffset ? v3.add(d.pos, extraOffset) : d.pos;
        m4.mul(this.worldMatrices[d.parent], m4.fromTRS(p, rx, ry, rz), this.worldMatrices[id]);
      };

      const turnTwist = clamp(this.turnRate * 0.09, -0.18, 0.18) * (1.0 - db);
      setLocalChain(
        BONE.CHEST,
        (0.025 * breathIdle - 0.10 * ws + biteBodyPitch * 0.7 + 0.08 * this.beam.beamPower - flinchBack * 0.4) * (1.0 - db) + 0.12 * db,
        turnTwist * 0.5 + 0.04 * Math.sin(this.walkPhase) * sb,
        0.02 * Math.sin(this.walkPhase) * sb
      );

      // -----------------------------------------------------------------------
      // ANIMATE 3 SERPENTINE S-NECKS & HEADS (Including Prone Sprawled Collapse!)
      // -----------------------------------------------------------------------
      const headSpecs = [
        { neck0: BONE.NECK_C0, head: BONE.HEAD_C, jaw: BONE.JAW_C, phaseOff: 0.0,  sideSign: 0,  strikeCenter: 1.34, strikeIdx: 2 },
        { neck0: BONE.NECK_L0, head: BONE.HEAD_L, jaw: BONE.JAW_L, phaseOff: 2.15, sideSign: +1, strikeCenter: 0.46, strikeIdx: 0 },
        { neck0: BONE.NECK_R0, head: BONE.HEAD_R, jaw: BONE.JAW_R, phaseOff: 4.30, sideSign: -1, strikeCenter: 0.88, strikeIdx: 1 }
      ];

      for (let hIdx = 0; hIdx < 3; hIdx++) {
        const hs = headSpecs[hIdx];
        const ph = this.time * 2.05 + hs.phaseOff;
        const beamSteady = (1.0 - 0.82 * (this.beam.beamPower + (this.beam.state === 'charging' ? 0.5 : 0))) * (1.0 - db * 0.8);

        let coilAmt = 0, lungeAmt = 0, ripTwist = 0, biteJaw = 0;
        if (this.bite.active) {
          const bt = this.bite.timer;
          const tS = hs.strikeCenter;
          coilAmt = smoothstep(tS - 0.42, tS - 0.16, bt) * (1.0 - smoothstep(tS - 0.16, tS - 0.02, bt));
          const lungeUp = smoothstep(tS - 0.16, tS, bt);
          const lungeHold = 1.0 - smoothstep(tS + 0.06, tS + 0.36, bt);
          lungeAmt = lungeUp * lungeHold * (hs.sideSign === 0 ? 1.22 : 1.08);

          const ripEnv = smoothstep(tS, tS + 0.09, bt) * (1.0 - smoothstep(tS + 0.14, tS + 0.38, bt));
          ripTwist = hs.sideSign === 0
            ? Math.sin((bt - tS) * 38.0) * ripEnv * 0.48
            : -hs.sideSign * ripEnv * 0.45;

          const gapeOpen = smoothstep(tS - 0.22, tS - 0.04, bt) * (1.0 - smoothstep(tS - 0.03, tS + 0.015, bt));
          const chompClamp = smoothstep(tS - 0.02, tS + 0.02, bt) * (1.0 - smoothstep(tS + 0.20, tS + 0.36, bt));
          biteJaw = gapeOpen * 0.82 - chompClamp * 0.22;
        }

        for (let seg = 0; seg < 5; seg++) {
          const u = (seg + 1) / 5;
          const snakeYaw = (Math.sin(ph - seg * 0.65) * 0.08 + Math.sin(this.walkPhase - seg * 0.5 + hs.phaseOff) * 0.06 * sb) * beamSteady;
          const snakePitch = Math.cos(ph * 0.85 - seg * 0.55) * 0.04 * beamSteady;

          const spreadFanYaw = hs.sideSign * (seg < 3 ? 0.07 : -0.03) * ws * beamSteady;
          const coilPitch = (seg < 2 ? -0.24 : 0.22) * coilAmt;
          const lungePitch = (seg < 3 ? 0.27 : -0.22) * lungeAmt;
          const lungeInwardYaw = -hs.sideSign * 0.12 * lungeAmt + ripTwist * u * 0.55;
          const lungeStretchZ = lungeAmt * 0.075;

          const beamChargeArch = this.beam.state === 'charging'
            ? (seg < 2 ? -0.07 : 0.06) * Math.sin((this.beam.timer / this.beam.chargeDuration) * Math.PI * 0.85)
            : 0;
          const beamFireLock = this.beam.beamPower * (seg < 2 ? 0.06 : -0.04);

          // Asymmetric sprawling 3-neck collapse when knocked down!
          const downPitch = (seg < 2 ? 0.26 : -0.18) * db - flinchBack * 0.14 * (1.0 - db);
          const downYaw = (hs.sideSign === 0 ? 0.10 : hs.sideSign * 0.18) * (seg < 3 ? 1.0 : 0.4) * db;
          const downRoll = (hs.sideSign === 0 ? 0.08 : hs.sideSign * 0.12) * db;

          setLocalChain(
            hs.neck0 + seg,
            (snakePitch + coilPitch + lungePitch + beamChargeArch + beamFireLock + 0.04 * ws) * (1.0 - db) + downPitch,
            snakeYaw + spreadFanYaw + turnTwist * 0.32 * beamSteady + lungeInwardYaw + downYaw,
            ripTwist * u * 0.45 + downRoll,
            lungeStretchZ > 0.001 ? [0, 0, lungeStretchZ] : null
          );
        }

        const ap = (this.aimPitch || 0) * (1.0 - db);
        const headTremor = this.beam.beamPower * Math.sin(this.time * 54.0 + hIdx * 2.0) * 0.014;
        const headLookYaw = hs.sideSign * 0.10 * beamSteady + Math.sin(ph * 0.7 + 0.9) * 0.09 * beamSteady - hs.sideSign * 0.14 * this.beam.beamPower + ripTwist * 0.75;
        const headPitch = (0.08 + 0.08 * ws + headTremor - 0.18 * coilAmt + 0.08 * lungeAmt - 0.06 * this.beam.beamPower + ap * 0.65) * (1.0 - db) - 0.20 * db;
        const headRoll = Math.sin(ph * 0.6) * 0.05 * beamSteady + ripTwist * 0.95 + (hs.sideSign === 0 ? 0.24 : hs.sideSign * 0.32) * db;

        setLocalChain(hs.head, headPitch, headLookYaw, headRoll);

        let jawAngle = 0.34 + 0.06 * Math.sin(ph * 1.1);
        if (this.beam.state === 'charging') {
          jawAngle = lerp(0.16, 0.74, smoothstep(0.72, 1.0, this.beam.timer / this.beam.chargeDuration));
        } else if (this.beam.state === 'firing') {
          jawAngle = 0.76 + 0.03 * Math.sin(this.time * 42.0 + hIdx);
        } else if (this.bite.active) {
          jawAngle = clamp(0.18 + biteJaw, 0.02, 0.92);
        } else if (this.flinch > 0.2 || downReel > 0.2) {
          jawAngle = 0.72;
        } else if (db > 0.5) {
          jawAngle = 0.26 + 0.04 * breathIdle;
        }
        setLocalChain(hs.jaw, jawAngle, 0, 0);

        const hm = this.worldMatrices[hs.head];
        const muzPos = m4.transformPoint(hm, [0, -0.03, 0.45]);
        const muzDir = v3.norm(m4.transformDir(hm, [0, -0.04, 1.0]));
        this.muzzles[hIdx] = { pos: muzPos, dir: muzDir };

        if (this.bite.active && !this.bite.snapTriggered[hs.strikeIdx] && this.bite.timer >= hs.strikeCenter) {
          this.bite.snapTriggered[hs.strikeIdx] = true;
          events.biteSnaps.push({
            headIndex: hIdx,
            pos: v3.add(muzPos, v3.scale(muzDir, 0.18)),
            dir: muzDir,
            isFinisher: hs.sideSign === 0
          });
        }
      }

      this.solveDualStanceWing(0, BONE.WING_SH_L, BONE.WING_EL_L, BONE.WING_WR_L, BONE.WING_F0_L, +1, this.skeleton.wingPoleL, this.walkPhase + Math.PI, strideHalf, events.stomps);
      this.solveDualStanceWing(1, BONE.WING_SH_R, BONE.WING_EL_R, BONE.WING_WR_R, BONE.WING_F0_R, -1, this.skeleton.wingPoleR, this.walkPhase, strideHalf, events.stomps);

      this.solveDinoLegIK(0, BONE.HIP_L, BONE.KNEE_L, BONE.HOCK_L, BONE.FOOT_L, +1, this.skeleton.legPoleL, this.walkPhase, strideHalf, events.stomps);
      this.solveDinoLegIK(1, BONE.HIP_R, BONE.KNEE_R, BONE.HOCK_R, BONE.FOOT_R, -1, this.skeleton.legPoleR, this.walkPhase + Math.PI, strideHalf, events.stomps);

      for (let tSide = 0; tSide < 2; tSide++) {
        const baseId = tSide === 0 ? BONE.TAIL_L0 : BONE.TAIL_R0;
        const sgn = tSide === 0 ? 1 : -1;
        for (let i = 0; i < 6; i++) {
          const u = (i + 1) / 6;
          const whipWave = Math.sin(this.time * (isGlidingNow ? 3.8 : 2.2) - i * 0.65 + tSide * 1.8) * (0.04 + 0.11 * u) * (1.0 - db * 0.7);
          const walkWhip = Math.sin(this.walkPhase - i * 0.55 + tSide * Math.PI * 0.5) * (0.05 + 0.09 * u) * sb;
          const turnLag = -clamp(this.turnRate * (0.05 + 0.09 * u), -0.26, 0.26) * (1.0 - db);
          const combatLash = (this.beam.beamPower * 0.12 + (this.bite.active ? 0.10 : 0)) * Math.sin(this.time * 9.0 - i * 0.7 + sgn);
          const vWave = Math.cos(this.time * 1.7 - i * 0.5 + tSide) * 0.035 * u;
          const airStream = airBlend * (i >= 3 ? 0.11 : -0.03);
          const downSlump = db * (i < 2 ? -0.14 : 0.15);
          setLocalChain(baseId + i, vWave - 0.04 * ws * (1.0 - db) + airStream + downSlump, whipWave + walkWhip + turnLag + combatLash, 0);
        }
      }

      for (let i = 0; i < BONE.COUNT; i++) {
        m4.mul(this.worldMatrices[i], this.skeleton.invBind[i], this.skinMatrices.subarray(i * 16, i * 16 + 16));
      }

      this.lastCombatEvents = events;
      return events;
    }

    solveDualStanceWing(wIdx, shId, elId, wrId, f0BaseId, side, bindPoleChar, rawPhase, strideHalf, stompEvents) {
      const ws = smoothstep(0, 1, this.wingSpreadBlend);
      const db = this.down.blend;
      const airBlend = clamp(this.pos[1] / 0.55, 0, 1);
      const sbGround = this.strideBlend * (1.0 - ws) * (1.0 - airBlend) * (1.0 - db);
      const t = ((rawPhase / (Math.PI * 2)) % 1 + 1) % 1;
      const stanceRatio = 0.58;
      const isStance = (ws > 0.25 || airBlend > 0.12 || db > 0.25) ? false : (sbGround < 0.06 || t < stanceRatio);

      let strideZ = 0, liftY = 0;
      if (t < stanceRatio) {
        strideZ = lerp(strideHalf * 0.90, -strideHalf * 0.90, t / stanceRatio);
      } else {
        const u = (t - stanceRatio) / (1.0 - stanceRatio);
        strideZ = lerp(-strideHalf * 0.90, strideHalf * 0.90, smoothstep(0, 1, u));
        liftY = Math.sin(Math.pow(u, 0.82) * Math.PI) * 0.34;
      }

      // Compute Dynamic Wing-Beat Downstroke (`flapActive`) & Soaring Glide!
      const fl = this.flight;
      let wingBeatY = 0, wingBeatZ = 0, fingerCupRz = 0, fingerSweepRy = 0;
      if (fl.flapActive) {
        const fu = fl.flapTimer / fl.flapDuration;
        const upStroke = Math.sin(clamp(fu / 0.28, 0, 1) * Math.PI);
        const downStroke = Math.sin(clamp((fu - 0.22) / 0.48, 0, 1) * Math.PI);
        wingBeatY = 0.92 * upStroke - 1.38 * downStroke;
        wingBeatZ = -0.22 * upStroke + 0.46 * downStroke;
        fingerCupRz = 0.38 * upStroke - 0.56 * downStroke;
        fingerSweepRy = -0.20 * upStroke + 0.32 * downStroke;
      } else if (fl.airborne && ws > 0.4) {
        const soar = Math.sin(this.time * 4.4);
        wingBeatY = soar * 0.26;
        fingerCupRz = soar * 0.14;
      }

      const flap = (Math.sin(this.time * 2.2) * 0.16 + Math.sin(this.walkPhase * 2.0) * 0.18 * this.strideBlend) * ws * (1.0 - airBlend);
      const groundWrChar = [
        side * 1.36 + side * 0.03 * sbGround,
        this.wristGroundHeight + liftY * sbGround + airBlend * 0.34,
        0.70 + strideZ * sbGround - airBlend * 0.16
      ];
      const spreadWrChar = [
        side * (1.94 - Math.abs(wingBeatY) * 0.12),
        3.08 + flap * 0.45 + wingBeatY,
        0.06 + wingBeatZ
      ];
      const activeWrChar = v3.lerp(groundWrChar, spreadWrChar, ws);
      const collapsedWrChar = [side * 1.82, 0.18, 0.24];
      const targetWrChar = v3.lerp(activeWrChar, collapsedWrChar, db);

      const rootMat = this.worldMatrices[BONE.ROOT];
      const WR_world = m4.transformPoint(rootMat, targetWrChar);
      const footIdx = 2 + wIdx;
      this.footWorldPos[footIdx] = [WR_world[0], Math.max(0, WR_world[1] - this.wristGroundHeight), WR_world[2]];

      if (isStance && !this.prevFootDown[footIdx] && sbGround > 0.22) {
        stompEvents.push({
          side: side > 0 ? 'WL' : 'WR',
          pos: [WR_world[0], 0.02, WR_world[2]],
          intensity: clamp(sbGround * 0.85, 0.3, 0.9)
        });
      }
      this.prevFootDown[footIdx] = isStance;

      const SH_world = m4.transformPoint(this.worldMatrices[BONE.CHEST], this.skeleton.defs[shId].pos);
      const L1 = this.wingL1, L2 = this.wingL2;
      const dVec = v3.sub(WR_world, SH_world);
      const rawDist = v3.len(dVec) || 1e-4;
      const d = clamp(rawDist, Math.abs(L1 - L2) + 0.04, (L1 + L2) * 0.985);
      const dirHat = v3.scale(dVec, 1 / rawDist);

      const cosA = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
      const x = L1 * cosA;
      const h = Math.sqrt(Math.max(0, L1 * L1 - x * x));

      const foldedPole = v3.norm([side * 0.45, 0.35, -0.82]);
      const spreadPole = v3.norm([side * 0.25, -0.65, -0.72]);
      const poleWorld = v3.norm(m4.transformDir(rootMat, v3.norm(v3.lerp(foldedPole, spreadPole, ws))));
      let polePerp = v3.sub(poleWorld, v3.scale(dirHat, v3.dot(poleWorld, dirHat)));
      polePerp = v3.len(polePerp) < 1e-4 ? m4.transformDir(rootMat, [0, 1, 0]) : v3.norm(polePerp);

      const EL_world = v3.add(SH_world, v3.add(v3.scale(dirHat, x), v3.scale(polePerp, h)));
      const WR_clamped = v3.add(SH_world, v3.scale(dirHat, d));

      const buildSeg = (from, to, out) => {
        const upAxis = v3.scale(v3.norm(v3.sub(to, from)), -1);
        const bx = v3.norm(v3.cross(upAxis, poleWorld));
        const bz = v3.norm(v3.cross(bx, upAxis));
        return m4.fromBasisPos(bx, upAxis, bz, from, out);
      };
      buildSeg(SH_world, EL_world, this.worldMatrices[shId]);
      buildSeg(EL_world, WR_clamped, this.worldMatrices[elId]);

      const wrMat = m4.copy(rootMat);
      wrMat[12] = WR_clamped[0];
      wrMat[13] = WR_clamped[1];
      wrMat[14] = WR_clamped[2];
      m4.copy(wrMat, this.worldMatrices[wrId]);

      const foldSpec = [
        { rx: -0.22, ry: -side * 0.24, rz: side * 0.52 },
        { rx: -0.30, ry: -side * 0.30, rz: side * 0.84 },
        { rx: -0.36, ry: -side * 0.35, rz: side * 1.14 },
        { rx: -0.40, ry: -side * 0.38, rz: side * 1.40 }
      ];
      const idleBreath = Math.sin(this.time * 1.8) * 0.025;

      for (let f = 0; f < 4; f++) {
        const fs = foldSpec[f];
        const foldAmt = (1.0 - ws) * (1.0 - db);
        const spreadFlapRz = side * ((flap + fingerCupRz) * (0.14 + f * 0.04) + idleBreath * ws) * (1.0 - db);
        const rx = fs.rx * foldAmt + 0.22 * db;
        const ry = fs.ry * foldAmt - side * ((flap * 0.06 + fingerSweepRy) * ws * (1.0 - db));
        const rz = fs.rz * foldAmt + (side * (0.10 - f * 0.02) * ws * (1.0 - db)) + spreadFlapRz - side * (0.48 + f * 0.04) * db;

        const fMat = m4.mul(rootMat, m4.fromTRS([0, 0, 0], rx, ry, rz));
        fMat[12] = WR_clamped[0];
        fMat[13] = WR_clamped[1];
        fMat[14] = WR_clamped[2];
        m4.copy(fMat, this.worldMatrices[f0BaseId + f]);
      }
    }

    solveDinoLegIK(legIdx, hipId, kneeId, hockId, footId, side, bindPoleChar, rawPhase, strideHalf, stompEvents) {
      const db = this.down.blend;
      const airBlend = clamp(this.pos[1] / 0.55, 0, 1);
      const sb = this.strideBlend * (1.0 - db) * (1.0 - airBlend * 0.85);
      const ws = this.wingSpreadBlend;
      const t = ((rawPhase / (Math.PI * 2)) % 1 + 1) % 1;
      const stanceRatio = 0.58;
      const isStance = (airBlend < 0.12 && db < 0.25) && (sb < 0.06 || t < stanceRatio);

      let strideZ = 0, liftY = 0, footPitch = 0, hockFlex = 0;
      if (t < stanceRatio) {
        const u = t / stanceRatio;
        strideZ = lerp(strideHalf, -strideHalf, u);
        footPitch = u > 0.86 ? smoothstep(0.86, 1.0, u) * 0.24 : 0;
        hockFlex = Math.sin(u * Math.PI) * 0.05;
      } else {
        const u = (t - stanceRatio) / (1.0 - stanceRatio);
        strideZ = lerp(-strideHalf, strideHalf, smoothstep(0, 1, u));
        liftY = Math.sin(Math.pow(u, 0.82) * Math.PI) * 0.36;
        footPitch = Math.sin(u * Math.PI * 1.3) * 0.26 * (1 - u * 0.6);
        hockFlex = -Math.sin(u * Math.PI) * 0.08;
      }

      const restFoot = this.skeleton.worldPos[footId];
      const rootMat = this.worldMatrices[BONE.ROOT];
      // Raptor-style tucked aerial talons when flying/gliding, or folded underneath when knocked down!
      const airTuckY = airBlend * 0.36;
      const airTuckZ = airBlend * (-0.28);
      const activeFootChar = [
        restFoot[0] + side * 0.03 * ws + side * 0.02 * sb,
        this.footHeight + liftY * sb + airTuckY,
        restFoot[2] + 0.12 * ws + strideZ * sb + airTuckZ
      ];
      const downFootChar = [side * 0.72, this.footHeight * 0.9, -0.58];
      const FOOT_world = m4.transformPoint(rootMat, v3.lerp(activeFootChar, downFootChar, db));

      this.footWorldPos[legIdx] = [FOOT_world[0], Math.max(0, FOOT_world[1] - this.footHeight), FOOT_world[2]];
      if (isStance && !this.prevFootDown[legIdx] && sb > 0.22) {
        stompEvents.push({
          side: side > 0 ? 'L' : 'R',
          pos: [FOOT_world[0], 0.02, FOOT_world[2]],
          intensity: clamp(sb, 0.35, 1.0)
        });
      }
      this.prevFootDown[legIdx] = isStance;

      const hOff = this.hockOffset;
      const hockLocalChar = [
        side * hOff[0],
        (hOff[1] + 0.05 * ws + hockFlex * sb) * (1.0 - db * 0.45),
        hOff[2] + 0.04 * ws - hockFlex * 0.6 * sb - 0.10 * airBlend
      ];
      const HOCK_world = v3.add(FOOT_world, m4.transformDir(rootMat, hockLocalChar));

      const HIP_world = m4.transformPoint(this.worldMatrices[BONE.PELVIS], this.skeleton.defs[hipId].pos);
      const L1 = this.legL1, L2 = this.legL2;
      const dVec = v3.sub(HOCK_world, HIP_world);
      const rawDist = v3.len(dVec) || 1e-4;
      const d = clamp(rawDist, Math.abs(L1 - L2) + 0.03, (L1 + L2) * 0.985);
      const dirHat = v3.scale(dVec, 1 / rawDist);

      const cosA = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
      const x = L1 * cosA;
      const h = Math.sqrt(Math.max(0, L1 * L1 - x * x));

      const poleWorld = v3.norm(m4.transformDir(rootMat, bindPoleChar));
      let polePerp = v3.sub(poleWorld, v3.scale(dirHat, v3.dot(poleWorld, dirHat)));
      polePerp = v3.len(polePerp) < 1e-4 ? m4.transformDir(rootMat, [0, 0, 1]) : v3.norm(polePerp);

      const KNEE_world = v3.add(HIP_world, v3.add(v3.scale(dirHat, x), v3.scale(polePerp, h)));
      const HOCK_clamped = v3.add(HIP_world, v3.scale(dirHat, d));

      const buildSegMat = (from, to, pole, out) => {
        const upAxis = v3.scale(v3.norm(v3.sub(to, from)), -1);
        const bx = v3.norm(v3.cross(upAxis, pole));
        const bz = v3.norm(v3.cross(bx, upAxis));
        return m4.fromBasisPos(bx, upAxis, bz, from, out);
      };

      const fwdPole = m4.transformDir(rootMat, [0, 0, 1]);
      buildSegMat(HIP_world, KNEE_world, poleWorld, this.worldMatrices[hipId]);
      buildSegMat(KNEE_world, HOCK_clamped, poleWorld, this.worldMatrices[kneeId]);
      buildSegMat(HOCK_clamped, FOOT_world, fwdPole, this.worldMatrices[hockId]);

      const footMat = m4.mul(rootMat, m4.fromTRS([0, 0, 0], footPitch * sb + 0.42 * airBlend + 0.35 * db, 0, 0));
      footMat[12] = FOOT_world[0];
      footMat[13] = FOOT_world[1];
      footMat[14] = FOOT_world[2];
      m4.copy(footMat, this.worldMatrices[footId]);
    }
  }

  function exportToOBJ(mesh, animator) {
    const lines = [
      '# King Ghidorah 3D Model (Dual-Stance -0.0 Wing-Walker <-> 2019 Spread-Wing Edition)',
      `# Vertices: ${mesh.vertexCount}, Triangles: ${mesh.triangleCount}`,
      'o King_Ghidorah_3D'
    ];
    const p = mesh.positions, n = mesh.normals, j = mesh.joints, w = mesh.weights;
    const sk = animator ? animator.skinMatrices : null;

    for (let v = 0; v < mesh.vertexCount; v++) {
      let px = p[v * 3], py = p[v * 3 + 1], pz = p[v * 3 + 2];
      let nx = n[v * 3], ny = n[v * 3 + 1], nz = n[v * 3 + 2];
      if (sk) {
        px = py = pz = nx = ny = nz = 0;
        for (let k = 0; k < 4; k++) {
          const wt = w[v * 4 + k];
          if (wt <= 0) continue;
          const m = sk.subarray(j[v * 4 + k] * 16, j[v * 4 + k] * 16 + 16);
          px += (m[0] * p[v * 3] + m[4] * p[v * 3 + 1] + m[8] * p[v * 3 + 2] + m[12]) * wt;
          py += (m[1] * p[v * 3] + m[5] * p[v * 3 + 1] + m[9] * p[v * 3 + 2] + m[13]) * wt;
          pz += (m[2] * p[v * 3] + m[6] * p[v * 3 + 1] + m[10] * p[v * 3 + 2] + m[14]) * wt;
          nx += (m[0] * n[v * 3] + m[4] * n[v * 3 + 1] + m[8] * n[v * 3 + 2]) * wt;
          ny += (m[1] * n[v * 3] + m[5] * n[v * 3 + 1] + m[9] * n[v * 3 + 2]) * wt;
          nz += (m[2] * n[v * 3] + m[6] * n[v * 3 + 1] + m[10] * n[v * 3 + 2]) * wt;
        }
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;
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
    buildGhidorahGeometry,
    GhidorahAnimator,
    exportToOBJ
  };
});
