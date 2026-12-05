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

    // Twist-free sagittal limb alignment: locks bx to character lateral (+X) so bending knee/hock across any angle NEVER flips 180°!
    const alignLegSeg = (from, to, latRight) => {
      const upAxis = v3.scale(v3.norm(v3.sub(to, from)), -1);
      let bz = v3.cross(latRight, upAxis);
      bz = v3.len(bz) < 1e-4 ? [0, 0, 1] : v3.norm(bz);
      const bx = v3.norm(v3.cross(upAxis, bz));
      return m4.fromBasisPos(bx, upAxis, bz, from);
    };

    // Align 3-segment Dinosaur Leg Bind Matrices (HIP->KNEE, KNEE->HOCK, HOCK->FOOT)
    const legPoleL = computePole(BONE.HIP_L, BONE.KNEE_L, BONE.HOCK_L);
    const legPoleR = computePole(BONE.HIP_R, BONE.KNEE_R, BONE.HOCK_R);
    bindWorld[BONE.HIP_L]  = alignLegSeg(worldPos[BONE.HIP_L],  worldPos[BONE.KNEE_L], [1, 0, 0]);
    bindWorld[BONE.KNEE_L] = alignLegSeg(worldPos[BONE.KNEE_L], worldPos[BONE.HOCK_L], [1, 0, 0]);
    bindWorld[BONE.HOCK_L] = alignLegSeg(worldPos[BONE.HOCK_L], worldPos[BONE.FOOT_L], [1, 0, 0]);
    bindWorld[BONE.FOOT_L] = m4.fromTRS(worldPos[BONE.FOOT_L], 0, 0, 0);

    bindWorld[BONE.HIP_R]  = alignLegSeg(worldPos[BONE.HIP_R],  worldPos[BONE.KNEE_R], [1, 0, 0]);
    bindWorld[BONE.KNEE_R] = alignLegSeg(worldPos[BONE.KNEE_R], worldPos[BONE.HOCK_R], [1, 0, 0]);
    bindWorld[BONE.HOCK_R] = alignLegSeg(worldPos[BONE.HOCK_R], worldPos[BONE.FOOT_R], [1, 0, 0]);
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
    // 1. FORWARD-PITCHED LEAN ATHLETIC DRAGON TORSO (Seamless Sacral Twin-Tail Split -> Tapered Trapezius Nape!)
    // -------------------------------------------------------------------------
    const torsoKfs = [
      { p: [0, 1.05, -1.06], rx: 0.14, ry: 0.10, bp: 0.00 }, // Tapered sacral tip tucked cleanly inside twin-tail divergence!
      { p: [0, 1.21, -0.84], rx: 0.29, ry: 0.23, bp: 0.08 }, // Smoothly sloping bilobed sacral croup (zero flat butt shelf!)
      { p: [0, 1.34, -0.60], rx: 0.39, ry: 0.35, bp: 0.20 }, // Lean athletic dinosaur pelvis
      { p: [0, 1.53, -0.25], rx: 0.44, ry: 0.40, bp: 0.45 }, // Taut muscular reptile waist & abdomen
      { p: [0, 1.73, 0.05],  rx: 0.51, ry: 0.405, bp: 0.74 }, // Broad V-flared dragon ribcage & sternal keel
      { p: [0, 1.89, 0.24],  rx: 0.47, ry: 0.34,  bp: 0.90 }, // Smoothly rounded shoulder-girdle & pectoral collar
      { p: [0, 2.04, 0.40],  rx: 0.35, ry: 0.24, bp: 0.97 }, // Rounded trapezius shoulder-slope (zero flat horizontal back roof!)
      { p: [0, 2.16, 0.52],  rx: 0.21, ry: 0.13, bp: 1.00 }  // Tapered nape core completely enveloped inside the 3 neck bases!
    ];
    const torsoChain = [BONE.PELVIS, BONE.PELVIS, BONE.CHEST, BONE.CHEST];
    const torsoStations = [];
    for (let i = 0; i <= 30; i++) {
      const u = i / 30;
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
          const scuteWave = ventralMask * Math.sin(u * 74.0) * 0.011;
          const triChest = Math.exp(-Math.pow((u - 0.76) / 0.16, 2)) * ventralMask * Math.cos(ct * 6.0) * 0.026;
          // Smooth dorsal keel along mid-back, fading out cleanly into sacral split (u<0.18) & trapezius nape (u>0.82)
          const keelEnv = smoothstep(0.10, 0.28, u) * (1.0 - smoothstep(0.76, 0.94, u));
          const dorsalKeel = smoothstep(0.55, 1.0, stSin) * 0.034 * keelEnv;
          // Subtle median sacral furrow at lower croup (u < 0.24) so the lower back flows naturally into the 2 tails!
          const sacralSplit = (1.0 - smoothstep(0.02, 0.24, u)) * Math.exp(-Math.pow(ct / 0.28, 2)) * 0.036;
          // Ribcage latissimus flare peaks across mid-chest (u ~ 0.68) and tapers smoothly inward at top shoulders (u > 0.80) so zero boxy corner!
          const latBell = smoothstep(0.30, 0.68, u) * (1.0 - smoothstep(0.76, 0.96, u));

          const modLx = lx * (1.0 + 0.13 * Math.pow(Math.abs(ct), 1.35) * latBell);
          const modLy = (ly + dorsalKeel - triChest - scuteWave) * (1.0 - sacralSplit);
          const isScute = ventralMask > 0.48 && u > 0.14;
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
    mb.addLoft(torsoStations, 28, true, true);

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
        chain: [BONE.CHEST, BONE.CHEST, BONE.NECK_C0, BONE.NECK_C1, BONE.NECK_C2, BONE.NECK_C3, BONE.NECK_C4, BONE.HEAD_C],
        headBone: BONE.HEAD_C,
        jawBone: BONE.JAW_C,
        rootDeep: [0, 1.66, 0.06],
        collarMid: [0, 1.88, 0.30],
        baseR: 0.215,
        topR: 0.124,
        hornScale: 1.10,
        headYaw: 0.0,
        sideSign: 0
      },
      {
        chain: [BONE.CHEST, BONE.CHEST, BONE.NECK_L0, BONE.NECK_L1, BONE.NECK_L2, BONE.NECK_L3, BONE.NECK_L4, BONE.HEAD_L],
        headBone: BONE.HEAD_L,
        jawBone: BONE.JAW_L,
        rootDeep: [0.22, 1.64, 0.04],
        collarMid: [0.245, 1.84, 0.27],
        baseR: 0.198,
        topR: 0.116,
        hornScale: 1.00,
        headYaw: 0.16,
        sideSign: 1
      },
      {
        chain: [BONE.CHEST, BONE.CHEST, BONE.NECK_R0, BONE.NECK_R1, BONE.NECK_R2, BONE.NECK_R3, BONE.NECK_R4, BONE.HEAD_R],
        headBone: BONE.HEAD_R,
        jawBone: BONE.JAW_R,
        rootDeep: [-0.22, 1.64, 0.04],
        collarMid: [-0.245, 1.84, 0.27],
        baseR: 0.198,
        topR: 0.116,
        hornScale: 1.00,
        headYaw: -0.16,
        sideSign: -1
      }
    ];

    for (let nIdx = 0; nIdx < neckConfigs.length; nIdx++) {
      const cfg = neckConfigs[nIdx];
      const ctrlPts = [
        cfg.rootDeep,
        cfg.collarMid,
        wp[cfg.chain[2]],
        wp[cfg.chain[3]],
        wp[cfg.chain[4]],
        wp[cfg.chain[5]],
        wp[cfg.chain[6]],
        v3.lerp(wp[cfg.chain[6]], wp[cfg.headBone], 0.85)
      ];

      const neckStations = [];
      const neckSub = 32;
      for (let i = 0; i <= neckSub; i++) {
        const u = i / neckSub;
        const c = catmullVec3(ctrlPts, u);
        // Smooth 360-degree muscular merge: BOTH ventral breastplate AND dorsal trapezius upper-back!
        const rootTuck = smoothstep(0.0, 0.12, u);
        const collarFlare = Math.pow(1.0 - smoothstep(0.06, 0.36, u), 1.75) * rootTuck;
        const dorsalCollar = Math.pow(1.0 - smoothstep(0.05, 0.42, u), 1.65) * rootTuck;
        const rBase = lerp(cfg.baseR, cfg.topR, Math.pow(clamp((u - 0.14) / 0.86, 0, 1), 0.78));
        const r = rBase * (0.56 + 0.44 * rootTuck);
        const sk = chainSkinWeights(cfg.chain, u * 0.95);

        neckStations.push({
          center: c,
          rx: r * 0.96 + collarFlare * (cfg.sideSign === 0 ? 0.090 : 0.095),
          ry: r * 1.06 + collarFlare * 0.105,
          up: [0, 0, -1],
          j4: sk.j4,
          w4: sk.w4,
          shapeFn: (th, lx, ly) => {
            const ct = Math.cos(th), stSin = Math.sin(th);
            const throatMask = smoothstep(-0.18, -0.85, stSin);
            const segRing = Math.sin(u * 96.0) * 0.0055;
            const scutePlate = throatMask * Math.sin(u * 104.0) * 0.0125;
            const lateralGroove = Math.exp(-Math.pow((stSin + 0.12) / 0.22, 2)) * 0.014 * (r / 0.19) * (1.0 - dorsalCollar * 0.75);
            const scuteFlankCord = Math.exp(-Math.pow((stSin + 0.42) / 0.16, 2)) * (0.010 + 0.014 * collarFlare);
            // Ventral breastplate sweep (stSin < 0 -> +Z) AND Dorsal Trapezius sweep into upper back (stSin > 0 -> -Z)!
            const ventralFlare = smoothstep(0.08, -0.96, stSin) * collarFlare * 0.068;
            const dorsalFlare = smoothstep(-0.08, 0.96, stSin) * dorsalCollar * 0.142;
            const outerTrapFlare = cfg.sideSign !== 0 ? Math.max(0, ct * cfg.sideSign) * dorsalCollar * 0.072 : 0.0;

            const modLx = lx + ct * segRing - Math.sign(ct) * lateralGroove + Math.sign(ct) * scuteFlankCord + cfg.sideSign * outerTrapFlare;
            const modLy = ly + stSin * segRing - scutePlate - ventralFlare + dorsalFlare;

            const isScute = throatMask > 0.44;
            const chargeOrder = lerp(0.08, 0.98, u);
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

        // Golden Dorsal Neck Spines along the BACK (-Z) crest of each S-neck (start cleanly above collar merge!)
        if (i >= 7 && i <= neckSub - 2 && i % 2 === 1) {
          const cPrev = catmullVec3(ctrlPts, Math.max(0, u - 0.035));
          const cNext = catmullVec3(ctrlPts, Math.min(1, u + 0.035));
          const tan = v3.norm(v3.sub(cNext, cPrev));
          const backDir = v3.norm(v3.cross(tan, [1, 0, 0]));
          const spRoot = v3.add(c, v3.scale(backDir, r * 0.84));
          const spDir = v3.norm(v3.add(backDir, v3.scale(tan, 0.38)));
          const hookBend = v3.scale(tan, -0.22);
          const spLen = lerp(0.11, 0.055, (u - 0.20) / 0.80) * (i % 4 === 1 ? 1.12 : 0.90);
          addCurvedHorn(mb, spRoot, spDir, hookBend, spLen, r * 0.15, 5, MAT.HORN_CLAW, sk.j4, sk.w4, 5, { aspectY: 1.38, p2: 0.25 });
        }
      }
      mb.addLoft(neckStations, 20, true, false);

      // Build Broad Fierce Golden Dragon Head with Curved Crescent/Lyre Crown Horns (`3c3302ec.jpg`!)
      buildDragonHead(mb, wp[cfg.headBone], wp[cfg.jawBone], cfg.headBone, cfg.jawBone, cfg.chain[6], cfg.hornScale);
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
      // Muscular Scaled Wing-Arm with Smooth Deltoid-Scapular Shoulder Root Merge
      const shDeep = v3.lerp(wp[BONE.CHEST], SH, 0.36);
      const armChain = [BONE.CHEST, shId, shId, elId, elId, wrId];
      const armPts = [
        { p: [shDeep[0], shDeep[1] - 0.04, shDeep[2] - 0.02], rx: 0.26, ry: 0.28, bp: 0.04 },
        { p: SH,                     rx: 0.21, ry: 0.23, bp: 0.24 },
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

      // 7 Scalloped Dragon Wing Rays + Continuous Forearm/Upper-Arm/Flank Seam Attachment:
      //   Rays 0..3: Driven by individual fanning finger bones `f0Id..f3Id`, rooted at `WR`!
      //   Ray 4: Mid-forearm wing ray (`0.5 WR + 0.5 EL`), locked 100% to `elId` at root!
      //   Ray 5: Elbow wing ray (`EL`), locked 100% to `elId/shId` at elbow joint!
      //   Ray 6: Mid-upper-arm wing ray (`0.5 EL + 0.5 SH`), locked 100% to `shId` at root!
      //   Ray 7 (`flankRay`): Runs continuously from `SH` socket down torso flank (`CHEST -> PELVIS`)!
      const midFore = v3.lerp(WR, EL, 0.50);
      const midUpper = v3.lerp(EL, SH, 0.52);
      const rayDefs = [
        { root: WR,       tip: [side * 3.56, 4.46, -0.22], bow: [side * 0.12, 0.26, -0.04], r0: 0.048, r1: 0.016, claw: 0.28, rootJ: elId, tipJ4: [f0Id, elId, 0, 0], tipW4: [1, 0, 0, 0] },
        { root: WR,       tip: [side * 4.58, 3.58, -0.34], bow: [side * 0.18, 0.20, -0.08], r0: 0.046, r1: 0.015, claw: 0.28, rootJ: elId, tipJ4: [f1Id, elId, 0, 0], tipW4: [1, 0, 0, 0] },
        { root: WR,       tip: [side * 4.42, 2.38, -0.42], bow: [side * 0.16, 0.12, -0.10], r0: 0.042, r1: 0.014, claw: 0.26, rootJ: elId, tipJ4: [f2Id, elId, 0, 0], tipW4: [1, 0, 0, 0] },
        { root: WR,       tip: [side * 3.64, 1.38, -0.44], bow: [side * 0.10, 0.06, -0.10], r0: 0.038, r1: 0.013, claw: 0.24, rootJ: elId, tipJ4: [f3Id, elId, 0, 0], tipW4: [1, 0, 0, 0] },
        { root: midFore,  tip: [side * 2.68, 1.04, -0.46], bow: [side * 0.06, 0.02, -0.06], r0: 0.032, r1: 0.012, claw: 0.20, rootJ: elId, tipJ4: [f3Id, elId, 0, 0], tipW4: [0.54, 0.46, 0, 0] },
        { root: EL,       tip: [side * 1.82, 0.98, -0.50], bow: [side * 0.03, 0.00, -0.05], r0: 0.028, r1: 0.011, claw: 0.16, rootJ: elId, tipJ4: [elId, shId, BONE.CHEST, 0], tipW4: [0.46, 0.36, 0.18, 0] },
        { root: midUpper, tip: [side * 1.12, 1.06, -0.54], bow: [side * 0.01, 0.00, -0.04], r0: 0.024, r1: 0.010, claw: 0.00, rootJ: shId, tipJ4: [shId, BONE.CHEST, BONE.PELVIS, 0], tipW4: [0.52, 0.34, 0.14, 0] }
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
          // At u = 0, lock 100% to rd.rootJ (buried dead-center inside forearm `elId` or upper-arm `shId`!), then blend smoothly outward!
          const tipBlend = rIdx <= 3 ? smoothstep(0.02, 0.28, u) : smoothstep(0.04, 0.78, u);
          const j4 = [rd.rootJ, rd.tipJ4[0], rd.tipJ4[1], rd.tipJ4[2]];
          const w4 = [
            1.0 - tipBlend,
            tipBlend * rd.tipW4[0],
            tipBlend * rd.tipW4[1],
            tipBlend * rd.tipW4[2]
          ];
          const wSum = (w4[0] + w4[1] + w4[2] + w4[3]) || 1.0;
          w4[0] /= wSum; w4[1] /= wSum; w4[2] /= wSum; w4[3] /= wSum;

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
        if (rd.claw > 0.01) {
          mb.addLoft(ribStations, 7, true, true);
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
        raySamples.push(pts);
      }

      // Flank Anchor Ray: starts directly inside Shoulder `SH` (`100% shId` at s=0 so upper-arm seam `EL->SH` is 100% watertight!)
      // and runs deep inside the torso side down to the lower flank/hip!
      const flankRay = [];
      for (let s = 0; s <= segsAlongRay; s++) {
        const u = s / segsAlongRay;
        const torsoAnchor = v3.lerp([side * 0.36, 1.88, 0.12], [side * 0.30, 1.28, -0.60], u);
        const p = v3.lerp(SH, torsoAnchor, smoothstep(0.0, 0.22, u));
        const shLock = 1.0 - smoothstep(0.0, 0.32, u);
        const bodyBlend = 1.0 - shLock;
        flankRay.push({
          p,
          j4: [shId, BONE.CHEST, BONE.PELVIS, 0],
          w4: [shLock, bodyBlend * (1.0 - u * 0.85), bodyBlend * (u * 0.85), 0]
        });
      }
      raySamples.push(flankRay);

      // Stitch Double-Sided Scalloped Leathery Wing Membranes between adjacent rays!
      const subWeb = 6;
      for (let w = 0; w < raySamples.length - 1; w++) {
        const rayA = raySamples[w];
        const rayB = raySamples[w + 1];
        // Enforce exact rigid bone-axis lock along the arm seam (s = 0):
        //   w <= 4 (`WR -> midFore -> EL`): s=0 lies directly inside forearm `elId`!
        //   w >= 5 (`EL -> midUpper -> SH`): s=0 lies directly inside upper-arm `shId`!
        const seamBone = (w <= 4) ? elId : shId;

        for (const faceSign of [1, -1]) {
          const grid = [];
          for (let s = 0; s <= segsAlongRay; s++) {
            const u = s / segsAlongRay;
            const row = [];
            for (let k = 0; k <= subWeb; k++) {
              const v = k / subWeb;
              const baseP = v3.lerp(rayA[s].p, rayB[s].p, v);
              const scallopScale = w >= 5 ? 0.14 : 0.24;
              const scallop = Math.sin(v * Math.PI) * Math.pow(u, 2.2) * scallopScale;
              const rootMid = v3.lerp(rayA[0].p, rayB[0].p, v);
              const rawInward = v3.sub(rootMid, baseP);
              const inwardDir = v3.len(rawInward) > 1e-4 ? v3.norm(rawInward) : [0, 1, 0];
              const camberZ = -Math.sin(v * Math.PI) * Math.sin(u * Math.PI) * 0.075 + faceSign * 0.008;

              const p = [
                baseP[0] + inwardDir[0] * scallop,
                baseP[1] + inwardDir[1] * scallop,
                baseP[2] + inwardDir[2] * scallop + camberZ
              ];

              // Exact 8-candidate bone weight merge & top-4 normalization so zero weight loss or tearing!
              let j4, w4;
              if (s === 0) {
                j4 = [seamBone, 0, 0, 0];
                w4 = [1.0, 0.0, 0.0, 0.0];
              } else {
                const mapW = new Map();
                for (let idx = 0; idx < 4; idx++) {
                  const wA = (1 - v) * rayA[s].w4[idx];
                  if (wA > 1e-4) mapW.set(rayA[s].j4[idx], (mapW.get(rayA[s].j4[idx]) || 0) + wA);
                  const wB = v * rayB[s].w4[idx];
                  if (wB > 1e-4) mapW.set(rayB[s].j4[idx], (mapW.get(rayB[s].j4[idx]) || 0) + wB);
                }
                const sorted = Array.from(mapW.entries()).sort((a, b) => b[1] - a[1]).slice(0, 4);
                let tot = 0;
                for (const item of sorted) tot += item[1];
                tot = tot || 1.0;
                j4 = [0, 0, 0, 0];
                w4 = [0, 0, 0, 0];
                for (let idx = 0; idx < sorted.length; idx++) {
                  j4[idx] = sorted[idx][0];
                  w4[idx] = sorted[idx][1] / tot;
                }
              }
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

      const kFillet = v3.lerp(K, v3.lerp(v3.lerp(H, K, 0.82), v3.lerp(K, HK, 0.18), 0.5), 0.42);
      const hkFillet = v3.lerp(HK, v3.lerp(v3.lerp(K, HK, 0.82), v3.lerp(HK, FT, 0.18), 0.5), 0.38);

      // Multi-ring filleted dinosaur leg with explicit smooth joint weights & twist-free sagittal ring frames!
      const legPts = [
        { p: hipRoot,                rx: 0.25,  ry: 0.30,  j4: [BONE.PELVIS, hipId, 0, 0], w4: [0.62, 0.38, 0, 0] },
        { p: H,                      rx: 0.29,  ry: 0.35,  j4: [hipId, BONE.PELVIS, 0, 0], w4: [0.76, 0.24, 0, 0] },
        { p: v3.lerp(H, K, 0.44),    rx: 0.26,  ry: 0.31,  j4: [hipId, BONE.PELVIS, 0, 0], w4: [0.96, 0.04, 0, 0] },
        { p: v3.lerp(H, K, 0.76),    rx: 0.215, ry: 0.25,  j4: [hipId, kneeId, 0, 0],      w4: [0.84, 0.16, 0, 0] },
        { p: v3.lerp(H, K, 0.90),    rx: 0.196, ry: 0.222, j4: [hipId, kneeId, 0, 0],      w4: [0.68, 0.32, 0, 0] },
        { p: kFillet,                rx: 0.184, ry: 0.205, j4: [hipId, kneeId, 0, 0],      w4: [0.50, 0.50, 0, 0] }, // Smoothly rounded patellar arc!
        { p: v3.lerp(K, HK, 0.12),   rx: 0.178, ry: 0.198, j4: [kneeId, hipId, 0, 0],      w4: [0.70, 0.30, 0, 0] },
        { p: v3.lerp(K, HK, 0.28),   rx: 0.172, ry: 0.194, j4: [kneeId, hipId, 0, 0],      w4: [0.88, 0.12, 0, 0] },
        { p: v3.lerp(K, HK, 0.56),   rx: 0.162, ry: 0.184, j4: [kneeId, hockId, 0, 0],     w4: [0.92, 0.08, 0, 0] },
        { p: v3.lerp(K, HK, 0.84),   rx: 0.140, ry: 0.156, j4: [kneeId, hockId, 0, 0],     w4: [0.72, 0.28, 0, 0] },
        { p: hkFillet,               rx: 0.128, ry: 0.142, j4: [kneeId, hockId, 0, 0],     w4: [0.46, 0.54, 0, 0] }, // Smoothly rounded calcaneal hock!
        { p: v3.lerp(HK, FT, 0.20),  rx: 0.118, ry: 0.128, j4: [hockId, kneeId, 0, 0],     w4: [0.82, 0.18, 0, 0] },
        { p: v3.lerp(HK, FT, 0.58),  rx: 0.110, ry: 0.116, j4: [hockId, footId, 0, 0],     w4: [0.86, 0.14, 0, 0] },
        { p: FT,                     rx: 0.110, ry: 0.100, j4: [footId, hockId, 0, 0],     w4: [0.78, 0.22, 0, 0] }
      ];

      mb.addLoft(legPts.map((st, idx) => {
        const u = idx / (legPts.length - 1);
        const pPrev = legPts[Math.max(0, idx - 1)].p;
        const pNext = legPts[Math.min(legPts.length - 1, idx + 1)].p;
        const tan = v3.norm(v3.sub(pNext, pPrev));
        // Sagittal anterior normal `tan × [1, 0, 0]` keeps Bx strictly lateral (+X) on every ring with zero Z-bend twist!
        const sagUp = v3.norm(v3.cross(tan, [1, 0, 0]));
        return {
          center: st.p,
          rx: st.rx,
          ry: st.ry,
          up: sagUp,
          j4: st.j4,
          w4: st.w4,
          shapeFn: (th, lx, ly) => {
            const stSin = Math.sin(th);
            // Transverse dinosaur scute ridges along anterior knee & shin
            const dinoScute = stSin > 0.25 ? Math.sin(u * 85.0) * 0.011 : 0;
            return { lx, ly: ly + dinoScute, lz: 0, mat: MAT.GOLD_SCALE, p1: 0, p2: 1.0 + dinoScute * 7.0 };
          }
        };
      }), 18, true, true);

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
    // 5. TWIN WHIP TAILS WITH SEAMLESS SACRAL-GLUTEAL PELVIC MERGE & SPIKED BARBED CLUBS!
    // -------------------------------------------------------------------------
    for (const side of [1, -1]) {
      const tBase = side > 0 ? BONE.TAIL_L0 : BONE.TAIL_R0;
      const tailChain = [BONE.PELVIS, BONE.PELVIS, tBase, tBase + 1, tBase + 2, tBase + 3, tBase + 4, tBase + 5];
      const ctrlPts = [
        [side * 0.11, 1.40, -0.50],  // Deep lumbar-pelvic muscle anchor inside lower back
        [side * 0.145, 1.28, -0.78], // Smooth sacral-gluteal slope merging lower back into twin tails!
        wp[tBase],
        wp[tBase + 1],
        wp[tBase + 2],
        wp[tBase + 3],
        wp[tBase + 4],
        wp[tBase + 5]
      ];

      const tailStations = [];
      const tailSub = 36;
      for (let i = 0; i <= tailSub; i++) {
        const u = i / tailSub;
        const c = catmullVec3(ctrlPts, u);
        const rootTuck = smoothstep(0.0, 0.10, u);
        const sacralFlare = Math.pow(1.0 - smoothstep(0.05, 0.34, u), 1.70) * rootTuck;
        const uShaft = clamp((u - 0.14) / 0.86, 0, 1);
        const clubEnv = Math.exp(-Math.pow((uShaft - 0.88) / 0.08, 2));
        const rShaft = lerp(0.172, 0.038, Math.pow(uShaft, 0.72)) + clubEnv * 0.042;
        const r = rShaft * (0.62 + 0.38 * rootTuck);
        const sk = chainSkinWeights(tailChain, u);

        tailStations.push({
          center: c,
          rx: r * (1.0 + clubEnv * 0.25) + sacralFlare * 0.088,
          ry: r + sacralFlare * 0.095,
          up: [0, 1, 0],
          j4: sk.j4,
          w4: sk.w4,
          shapeFn: (th, lx, ly) => {
            const ct = Math.cos(th), stSin = Math.sin(th);
            const ring = Math.sin(u * 124.0) * 0.0065 * (1 - u * 0.45) * smoothstep(0.10, 0.28, u);
            // Dorsal sacral muscle sweep (+Y) & outer gluteal hip blend so twin tails grow organically from the lower back!
            const dorsalSacral = smoothstep(-0.10, 0.95, stSin) * sacralFlare * 0.056;
            const outerGlute = Math.max(0, ct * side) * sacralFlare * 0.052;
            const innerMeet = Math.max(0, -ct * side) * sacralFlare * 0.024;
            return {
              lx: lx + ct * ring + side * (outerGlute - innerMeet),
              ly: ly + stSin * ring + dorsalSacral,
              lz: 0,
              mat: (stSin < -0.45 && u > 0.18) ? MAT.GOLD_SCUTE : MAT.GOLD_SCALE,
              p1: 0,
              p2: 1.0 + ring * 16.0
            };
          }
        });

        if (i >= 28 && i <= 35) {
          const cPrev = catmullVec3(ctrlPts, u - 0.03);
          const cNext = catmullVec3(ctrlPts, Math.min(1, u + 0.03));
          const tan = v3.norm(v3.sub(cNext, cPrev));
          const bx = v3.norm(v3.cross([0, 1, 0], tan));
          const by = v3.norm(v3.cross(tan, bx));
          const spikeCount = 5;
          const phase = (i % 2) * (Math.PI / spikeCount);
          const barbEnv = Math.sin(((i - 27) / 9) * Math.PI);
          for (let k = 0; k < spikeCount; k++) {
            const ang = phase + (k / spikeCount) * Math.PI * 2;
            const radial = v3.norm(v3.add(v3.scale(bx, Math.cos(ang)), v3.scale(by, Math.sin(ang))));
            const spDir = v3.norm(v3.add(radial, v3.scale(tan, 0.40)));
            const spRoot = v3.add(c, v3.scale(radial, r * 0.65));
            addCurvedHorn(mb, spRoot, spDir, v3.scale(tan, 0.25), 0.13 + 0.13 * barbEnv, 0.024 * (0.7 + 0.4 * barbEnv), 5, MAT.HORN_CLAW, sk.j4, sk.w4, 4, { p2: 0.80 });
          }
        }
      }
      mb.addLoft(tailStations, 16, true, true);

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

    // Thickened, Muscular Sculpted Dragon Lower Jaw + Beveled Chin Beard-Spikes + Forked Tongue (Ref 2, 3, 4!)
    const jawProfiles = [
      { dz: -0.08, dy: -0.006, rx: 0.136, ry: 0.062, nb: 0.42 }, // Deep muscular gular-throat merge
      { dz: 0.03,  dy: -0.008, rx: 0.126, ry: 0.068, nb: 0.10 }, // Heavy angular dragon jawbone corner
      { dz: 0.14,  dy: -0.005, rx: 0.106, ry: 0.062, nb: 0.0  }, // Full-bodied mid-mandible ramus
      { dz: 0.25,  dy: -0.002, rx: 0.086, ry: 0.054, nb: 0.0  }, // Strong sculpted lower jaw body
      { dz: 0.35,  dy: -0.001, rx: 0.068, ry: 0.049, nb: 0.0  }, // Thick powerful dragon chin mass
      { dz: 0.415, dy: 0.002,  rx: 0.050, ry: 0.041, nb: 0.0  }, // Bold square-beveled dragon chin symphysis (Ref 3 & 4!)
      { dz: 0.446, dy: 0.013,  rx: 0.030, ry: 0.023, nb: 0.0  }  // Sculpted upturned lower lip tip
    ];
    mb.addLoft(jawProfiles.map((p) => ({
      center: [jO[0], jO[1] + p.dy, jO[2] + p.dz],
      rx: p.rx, ry: p.ry, up: [0, 1, 0],
      j4: [jawId, neckTopId, 0, 0], w4: [1 - p.nb, p.nb, 0, 0],
      shapeFn: (th, lx, ly) => {
        const ct = Math.cos(th), stSin = Math.sin(th);
        let sx = lx, sy = ly;
        if (stSin > 0.16) {
          const deckY = lerp(0.026, 0.020, smoothstep(-0.04, 0.42, p.dz)) - p.dy;
          const oralTrough = (Math.abs(ct) < 0.68 && p.dz > 0.02 && p.dz < 0.40) ? 0.009 : 0.0;
          sy = deckY - oralTrough;
        } else {
          // Chiseled ventrolateral mandible bone ridge + dragon chin keel (Ref 3 & Ref 4!)
          const jawBoneRidge = Math.pow(Math.abs(ct), 0.8) * smoothstep(0.10, -0.65, stSin) * 0.008;
          const chinKeel = Math.exp(-Math.pow((p.dz - 0.39) / 0.048, 2)) * smoothstep(-0.35, -1.0, stSin) * 0.009;
          sx += Math.sign(ct) * jawBoneRidge * 0.65;
          sy -= jawBoneRidge * 0.55 + chinKeel;
        }
        return { lx: sx, ly: sy, lz: 0, mat: stSin < -0.52 ? MAT.GOLD_SCUTE : MAT.GOLD_SCALE, p1: 0.98, p2: 1.0 };
      }
    })), 18, true, true);

    mb.addLoft([
      { dz: 0.06, dy: 0.022, rx: 0.072, ry: 0.008 },
      { dz: 0.22, dy: 0.022, rx: 0.052, ry: 0.008 },
      { dz: 0.38, dy: 0.020, rx: 0.024, ry: 0.006 }
    ].map((p) => ({
      center: [jO[0], hO[1] !== undefined ? jO[1] + p.dy : 0, jO[2] + p.dz],
      rx: p.rx, ry: p.ry, up: [0, 1, 0], mat: MAT.MOUTH_IN, p1: 0.32, p2: 0.88,
      j4: [jawId, 0, 0, 0], w4: [1, 0, 0, 0]
    })), 10, true, true);

    // Prominent Central Chin Beard-Spike + Flanking Sub-Mandibular & Jaw-Angle Spikes (Ref 3 & Ref 4!)
    addCurvedHorn(mb, [jO[0], jO[1] - 0.032, jO[2] + 0.405], [0, -0.66, 0.75], [0, -0.06, -0.04], 0.046, 0.016, 5, MAT.HORN_CLAW, [jawId, 0, 0, 0], [1, 0, 0, 0], 4, { p2: 0.25 });
    for (const side of [-1, 1]) {
      addCurvedHorn(mb, [jO[0] + side * 0.032, jO[1] - 0.034, jO[2] + 0.355], [side * 0.26, -0.68, 0.68], [0, -0.04, -0.05], 0.035, 0.013, 5, MAT.HORN_CLAW, [jawId, 0, 0, 0], [1, 0, 0, 0], 4, { p2: 0.25 });
      addCurvedHorn(mb, [jO[0] + side * 0.094, jO[1] - 0.044, jO[2] + 0.075], [side * 0.48, -0.36, -0.80], [0, 0.04, 0], 0.068, 0.018, 5, MAT.HORN_CLAW, [jawId, 0, 0, 0], [1, 0, 0, 0], 4, { p2: 0.25 });
    }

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
        chargeDuration: 0.82,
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
        flapDuration: 0.86,
        strokeBoostPending: false,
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

      this.groundY = 0;
      this.waterDepth = 0;
      this.knockVel = [0, 0, 0];
      // Folded-Wing Grounded Spacebar: Quadruped Predatory Forward Pounce Dash (4.5s CD, NO invulnerability!)
      this.pounceDash = { active: false, timer: 0, duration: 0.48, cooldown: 4.5, cooldownLeft: 0, blend: 0, stompEmitted: false };
      this.evade = { active: false, timer: 0, duration: 1.16, sideSign: 1, localSide: 1, moveDirX: 1, moveDirZ: 0, brakeEmitted: false, cooldownLeft: 0, blend: 0 };
      this.gravWave = {
        active: false,
        phase: 'idle',
        timer: 0,
        chargeDur: 0.34,
        beamDur: 0.55,
        holdDur: 1.50,
        slamDur: 0.44,
        beamPower: 0,
        neckBlueGlow: 0,
        vortexPower: 0,
        grabEmitted: false,
        slamEmitted: false,
        caughtTarget: false,
        fieldCenter: [0, 0, 0],
        fieldRadius: 5.8,
        cooldownLeft: 0,
        cooldown: 14.0
      };
      this.freeze = { active: false, timer: 0, duration: 2.0, immuneTimer: 0, dmgAccum: 0, level: 0 };
      this.gravLift = { active: false, timer: 0, liftDuration: 1.50, slamming: false, blend: 0 };
      this.roar = { active: false, timer: 0, duration: 2.65 };


      this.arenaLimit = 36;
      this.update(0.016, {}, []);
    }

    toggleWingsSpread() {
      if (this.down.active || this.freeze.active || this.gravLift.active) return this.wingsSpread;
      this.wingsSpread = !this.wingsSpread;
      if (!this.wingsSpread) this.flight.gliding = false;
      else this.pounceDash.active = false;
      return this.wingsSpread;
    }

    triggerRoar() {
      if (this.down.active || this.freeze.active || this.gravLift.active) return false;
      this.bite.active = false;
      this.pounceDash.active = false;
      this.evade.active = false;
      this.gravWave.active = false;
      this.gravWave.phase = 'idle';
      if (this.beam.state === 'charging' || this.beam.state === 'cooling') {
        this.beam.state = 'idle';
        this.beam.timer = 0;
      }
      this.roar.active = true;
      this.roar.timer = 0;
      return true;
    }

    triggerGravityBeams() {
      if (this.down.active || this.freeze.active || this.gravLift.active || this.evade.active || this.gravWave.active || this.beam.state !== 'idle' || this.beam.cooldownLeft > 0.01 || this.bite.active) return false;
      this.beam.state = 'charging';
      this.beam.timer = 0;
      return true;
    }

    triggerSnakeBiteCombo() {
      if (this.down.active || this.freeze.active || this.gravLift.active || this.evade.active || this.gravWave.active || this.bite.active || this.bite.cooldownLeft > 0.01 || this.beam.state !== 'idle') return false;
      this.bite.active = true;
      this.bite.timer = 0;
      this.bite.snapTriggered = [false, false, false];
      return true;
    }

    // Spacebar:
    //   Folded Quadruped Stance (wingsSpread === false): 四足伏地疾撲 (Pure forward quadruped pounce dash, 4.5s CD, NO invuln!)
    //   Spread-Wing Stance (wingsSpread === true): Wing-Beat Liftoff & Consecutive-Space Flight/Glide (+50% flight speed!)
    triggerJumpOrFlap() {
      if (this.down.active || this.freeze.active || this.gravLift.active || this.evade.active || this.gravWave.active) return false;
      const fl = this.flight;

      // Folded Grounded Quadruped Stance -> Fast Forward Quadruped Pounce Dash!
      if (!this.wingsSpread) {
        if (fl.airborne || this.pounceDash.active || this.pounceDash.cooldownLeft > 0.01 || this.beam.state === 'firing') return false;
        if (this.beam.state === 'charging') {
          this.beam.state = 'idle';
          this.beam.timer = 0;
        }
        this.bite.active = false;
        this.pounceDash.active = true;
        this.pounceDash.timer = 0;
        this.pounceDash.stompEmitted = false;
        return { mode: 'dash' };
      }

      // Spread-Wing Colossal Dragon Flap Liftoff & Aerial Wing-Beat Boost!
      if (fl.energy < 16 || (fl.flapActive && fl.flapTimer < 0.34)) {
        return false;
      }
      fl.energy = Math.max(0, fl.energy - 18);
      const wasGrounded = !fl.airborne;
      fl.airborne = true;
      fl.gliding = true;
      fl.flapActive = true;
      fl.flapTimer = 0;
      fl.strokeBoostPending = true;
      // Initial crouch/hop on liftoff, then the massive hurricane lift surge hits on the downstroke (`t = 0.34s`)!
      if (wasGrounded) {
        fl.velY = 3.2;
      } else {
        fl.velY = Math.max(fl.velY, -0.6);
      }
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
      this.pounceDash.active = false;
      this.evade.active = false;
      this.roar.active = false;
      this.gravWave.active = false;
      this.gravWave.phase = 'idle';
      this.gravWave.beamPower = 0;
      this.gravWave.vortexPower = 0;
      this.flight.gliding = false;
      this.flight.flapActive = false;
      this.flight.bankRoll = 0;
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
      this.groundY = 0;
      this.waterDepth = 0;
      this.knockVel = [0, 0, 0];
      this.pounceDash = { active: false, timer: 0, duration: 0.48, cooldown: 4.5, cooldownLeft: 0, blend: 0, stompEmitted: false };
      this.evade.active = false;
      this.evade.timer = 0;
      this.evade.cooldownLeft = 0;
      this.gravWave.active = false;
      this.gravWave.phase = 'idle';
      this.gravWave.timer = 0;
      this.gravWave.beamPower = 0;
      this.gravWave.neckBlueGlow = 0;
      this.gravWave.vortexPower = 0;
      this.gravWave.cooldownLeft = 0;
      this.freeze.active = false;
      this.freeze.timer = 0;
      this.freeze.immuneTimer = 0;
      this.gravLift = { active: false, timer: 0, liftDuration: 1.50, slamming: false, blend: 0 };
    }

    triggerEvade(sideSign = 1, worldRightX, worldRightZ) {
      if (this.down.active || this.freeze.active || this.gravLift.active || this.evade.active || this.evade.cooldownLeft > 0 || this.gravWave.active || this.beam.state === 'firing') return false;
      if (this.flight.airborne) {
        if (this.flight.energy < 12) return false;
        this.flight.energy = Math.max(0, this.flight.energy - 15);
      }
      if (this.beam.state === 'charging') {
        this.beam.state = 'idle';
        this.beam.timer = 0;
      }
      this.bite.active = false;
      this.pounceDash.active = false;
      const wx = typeof worldRightX === 'number' ? worldRightX * sideSign : Math.cos(this.yaw) * sideSign;
      const wz = typeof worldRightX === 'number' ? worldRightZ * sideSign : -Math.sin(this.yaw) * sideSign;
      // Exact local +X side dot product (`+1` = dodging toward Left Wing `+X`, `-1` = dodging toward Right Wing `-X`)
      const dotLocalX = wx * Math.cos(this.yaw) - wz * Math.sin(this.yaw);
      this.evade.active = true;
      this.evade.timer = 0;
      this.evade.sideSign = sideSign >= 0 ? 1 : -1;
      this.evade.localSide = Math.abs(dotLocalX) > 0.15 ? Math.sign(dotLocalX) : (sideSign >= 0 ? -1 : 1);
      this.evade.moveDirX = wx;
      this.evade.moveDirZ = wz;
      this.evade.brakeEmitted = false;
      return true;
    }

    isInvulnerable() {
      // First 0.68s of E Side-Evade = full invulnerability; tail 0.68s~1.16s braking phase grants -45% damage reduction!
      return this.evade.active && this.evade.timer <= 0.68;
    }

    isEvadeBraking() {
      return this.evade.active && this.evade.timer > 0.68;
    }

    hasSuperArmor() {
      // Folded-wing quadruped predator finisher (3rd center head snap) gains brief Super-Armor!
      return !this.wingsSpread && this.bite.active && !this.down.active && this.bite.timer >= 1.10 && this.bite.timer <= 1.58;
    }

    isEvadeVulnerable() {
      return false;
    }

    triggerGravityWave() {
      if (this.down.active || this.freeze.active || this.gravLift.active || this.gravWave.active || this.gravWave.cooldownLeft > 0 || this.evade.active || this.bite.active || this.beam.state !== 'idle') return false;
      this.pounceDash.active = false;
      const fieldCenter = [this.pos[0] + Math.sin(this.yaw) * 6.5, this.groundY, this.pos[2] + Math.cos(this.yaw) * 6.5];
      this.gravWave.active = true;
      this.gravWave.phase = 'charging';
      this.gravWave.timer = 0;
      this.gravWave.beamPower = 0;
      this.gravWave.neckBlueGlow = 0;
      this.gravWave.vortexPower = 0;
      this.gravWave.grabEmitted = false;
      this.gravWave.slamEmitted = false;
      this.gravWave.caughtTarget = false;
      this.gravWave.fieldCenter = fieldCenter;
      return true;
    }

    lockGravityBeamImpact(impactPt, caught) {
      if (!this.gravWave.active) return;
      this.gravWave.fieldCenter = [impactPt[0], impactPt[1], impactPt[2]];
      this.gravWave.caughtTarget = !!caught;
      this.gravWave.grabEmitted = true;
      if (this.gravWave.phase === 'firingBeam') {
        this.gravWave.phase = 'channeling';
        this.gravWave.timer = 0;
      }
    }

    notifyGravityWaveCaught(caught) {
      this.gravWave.caughtTarget = !!caught;
    }

    triggerGravitySuspension(liftDur = 1.50) {
      if (this.isInvulnerable() || (this.down.active && this.down.fatal)) return false;
      this.bite.active = false;
      this.pounceDash.active = false;
      this.evade.active = false;
      this.roar.active = false;
      this.gravWave.active = false;
      this.gravWave.phase = 'idle';
      this.gravWave.beamPower = 0;
      this.gravWave.vortexPower = 0;
      this.beam.state = 'idle';
      this.beam.beamPower = 0;
      this.beam.mouthGlow = 0;
      this.beam.neckIntensity = 0;
      this.down.active = false;
      this.down.blend = 0;
      this.flight.airborne = true;
      this.flight.gliding = false;
      this.flight.flapActive = false;
      this.flight.velY = 0;
      this.gravLift = { active: true, timer: 0, liftDuration: liftDur, slamming: false, blend: 0 };
      return true;
    }

    forceGravitySlam() {
      if (this.gravLift && this.gravLift.active && !this.gravLift.slamming) {
        this.gravLift.slamming = true;
        this.flight.velY = -21.0;
      }
    }

    triggerFreeze(dur = 2.0) {
      if (this.freeze.immuneTimer > 0 || this.isInvulnerable()) return false;
      this.evade.active = false;
      this.pounceDash.active = false;
      this.gravWave.active = false;
      this.bite.active = false;
      if (this.beam.state === 'charging') this.beam.state = 'idle';
      this.freeze.active = true;
      this.freeze.timer = dur;
      this.freeze.duration = dur;
      this.freeze.dmgAccum = 0;
      this.freeze.level = 1.0;
      return true;
    }

    breakFreeze() {
      this.freeze.active = false;
      this.freeze.timer = 0;
      this.freeze.dmgAccum = 0;
      this.freeze.immuneTimer = 5.0;
      this.freeze.level = 0;
    }

    applyLaunchImpulse(dx, dz, liftY = 1.2) {
      this.knockVel = [dx, 0, dz];
      if (liftY > 0) {
        this.flight.airborne = true;
        this.flight.gliding = false;
        this.flight.velY = Math.max(this.flight.velY, liftY * 5.2);
      }
    }

    updateCombatStates(dt) {
      if (this.bite.cooldownLeft > 0) this.bite.cooldownLeft = Math.max(0, this.bite.cooldownLeft - dt);
      if (this.bite.active) {
        // Folded-wing quadruped hunting stance executes Triple-Viper Bite 15% faster!
        this.bite.timer += dt * (this.wingsSpread ? 1.0 : 1.15);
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
          // Unified cooldown model: starts immediately when beam finishes (3.5s total wait, parallel with 1.15s cooling visual!)
          b.cooldownLeft = 3.50;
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
        }
      }
    }

    update(dt, input, obstacles) {
      dt = clamp(dt, 0.0001, 0.08);
      this.time += dt;
      input = input || {};
      obstacles = obstacles || [];
      const events = { stomps: [], biteSnaps: [], slams: [], wingGusts: [], gravityGrab: null, gravitySlamCmd: false };

      const groundY = (input && typeof input.groundY === 'number') ? input.groundY : 0.0;
      const waterDepth = (input && typeof input.waterDepth === 'number') ? Math.max(0, input.waterDepth) : 0.0;
      this.groundY = groundY;
      this.waterDepth = waterDepth;
      
      if (this.evade.cooldownLeft > 0) this.evade.cooldownLeft = Math.max(0, this.evade.cooldownLeft - dt);
      if (this.gravWave.cooldownLeft > 0) this.gravWave.cooldownLeft = Math.max(0, this.gravWave.cooldownLeft - dt);
      if (this.freeze.immuneTimer > 0) this.freeze.immuneTimer = Math.max(0, this.freeze.immuneTimer - dt);

      // Knockvel
      this.knockVel[0] *= Math.exp(-5.5 * dt);
      this.knockVel[2] *= Math.exp(-5.5 * dt);
      
      if (this.freeze.active) {
        this.freeze.timer -= dt;
        this.freeze.level = lerp(this.freeze.level, 1.0, 1 - Math.exp(-12 * dt));
        if (this.freeze.timer <= 0) {
          this.breakFreeze();
        } else {
          const prevX = this.pos[0], prevY = this.pos[1], prevZ = this.pos[2];
          if (this.flight.airborne || this.pos[1] > this.groundY + 0.001) {
            this.flight.velY -= 17.2 * dt;
            this.pos[1] += this.flight.velY * dt;
            if (this.pos[1] <= this.groundY) {
              this.pos[1] = this.groundY;
              this.flight.velY = 0;
              this.flight.airborne = false;
              this.flight.gliding = false;
            }
          } else {
            this.pos[1] = lerp(this.pos[1], this.groundY, 1 - Math.exp(-16 * dt));
          }
          if (Math.hypot(this.knockVel[0], this.knockVel[2]) > 0.01) {
            const lim = this.arenaLimit || 36;
            this.pos[0] = clamp(this.pos[0] + this.knockVel[0] * dt, -lim, lim);
            this.pos[2] = clamp(this.pos[2] + this.knockVel[2] * dt, -lim, lim);
          }
          const dpx = this.pos[0] - prevX, dpy = this.pos[1] - prevY, dpz = this.pos[2] - prevZ;
          if (Math.abs(dpx) + Math.abs(dpy) + Math.abs(dpz) > 1e-6) {
            for (let i = 0; i < BONE.COUNT; i++) {
              this.worldMatrices[i][12] += dpx;
              this.worldMatrices[i][13] += dpy;
              this.worldMatrices[i][14] += dpz;
              m4.mul(this.worldMatrices[i], this.skeleton.invBind[i], this.skinMatrices.subarray(i * 16, i * 16 + 16));
            }
          }
          this.lastCombatEvents = events;
          return events;
        }
      } else if (this.freeze.level > 0) {
        this.freeze.level = Math.max(0, this.freeze.level - dt * 3.5);
      }

      const fl = this.flight;
      if (fl.cooldownLeft > 0) fl.cooldownLeft = Math.max(0, fl.cooldownLeft - dt);
      if (this.pounceDash.cooldownLeft > 0) this.pounceDash.cooldownLeft = Math.max(0, this.pounceDash.cooldownLeft - dt);
      fl.landSquash = Math.max(0, fl.landSquash - dt * 3.8);
      this.flinch = Math.max(0, this.flinch - dt * 2.8);

      // Update Colossal 9.2m Dragon Wing-Flap Cycle (0.86s biomechanical upstroke -> power downstroke!)
      if (fl.flapActive) {
        fl.flapTimer += dt;
        if (fl.strokeBoostPending && fl.flapTimer >= 0.34) {
          fl.strokeBoostPending = false;
          // Use altitude RELATIVE to terrain groundY (fixes Osaka Castle Honmaru +1.65m elevation choking flight lift!)
          const relAlt = Math.max(0, this.pos[1] - this.groundY);
          const altFactor = clamp(1.0 - Math.max(0, relAlt - 7.5) / 5.5, 0.44, 1.0);
          fl.velY = Math.max(fl.velY * 0.45 + 7.6 * altFactor, 6.8 * altFactor);
          events.wingGusts.push({ pos: [this.pos[0], Math.max(0.05, this.pos[1]), this.pos[2]], intensity: 1.28 });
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
        if (!this.down.crashTriggered && t >= 0.72 && this.pos[1] <= this.groundY + 0.10) {
          this.down.crashTriggered = true;
          events.slams.push({ pos: [this.pos[0], this.groundY + 0.02, this.pos[2]], intensity: 1.5, type: 'knockdown' });
        }
      } else {
        this.down.blend = lerp(this.down.blend, 0, 1.0 - Math.exp(-8.0 * dt));
      }

      // Update Gravity Suspension Levitation & Heavy Slam (when caught by another Ghidorah's Q Blue Gravity Wave!)
      if (this.gravLift.active) {
        this.gravLift.timer += dt;
        if (!this.gravLift.slamming) {
          if (this.gravLift.timer < this.gravLift.liftDuration) {
            const floatTargetY = this.groundY + 3.15 + 0.16 * Math.sin(this.gravLift.timer * 7.6);
            this.pos[1] = lerp(this.pos[1], floatTargetY, 1 - Math.exp(-4.6 * dt));
            this.gravLift.blend = lerp(this.gravLift.blend, 1.0, 1 - Math.exp(-8.5 * dt));
          } else {
            this.gravLift.slamming = true;
            fl.velY = -21.0;
          }
        } else {
          this.gravLift.blend = lerp(this.gravLift.blend, 0.25, 1 - Math.exp(-7.0 * dt));
          this.pos[1] += fl.velY * dt;
          fl.velY -= 30.0 * dt;
          if (this.pos[1] <= this.groundY + 0.02) {
            this.pos[1] = this.groundY;
            fl.velY = 0;
            fl.airborne = false;
            fl.gliding = false;
            this.gravLift.active = false;
            this.gravLift.slamming = false;
            this.gravLift.blend = 0.0;
            events.slams.push({ pos: [this.pos[0], this.groundY + 0.02, this.pos[2]], intensity: 1.90, type: 'gravitySlam' });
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

      // Update Vertical Jump / Wing-Beat Flight & Aerodynamic Glide Physics (skip while levitating in Gravity Field!)
      if (!this.gravLift.active && (fl.airborne || this.pos[1] > this.groundY + 0.001)) {
        this.pos[1] = Math.min(this.groundY + 12.0, this.pos[1] + fl.velY * dt);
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

        if (this.pos[1] <= this.groundY) {
          this.pos[1] = this.groundY;
          const impactSpd = Math.abs(fl.velY);
          fl.velY = 0;
          fl.airborne = false;
          fl.gliding = false;
          if (impactSpd > 2.2) {
            fl.landSquash = clamp(impactSpd / 7.5, 0.35, 1.1);
            events.slams.push({ pos: [this.pos[0], this.groundY + 0.02, this.pos[2]], intensity: clamp(impactSpd / 5.5, 0.8, 1.4), type: 'jumpLand' });
          }
        }
      } else {
        this.pos[1] = lerp(this.pos[1], this.groundY, 1 - Math.exp(-16 * dt));
        // Recharge wing-flight stamina while grounded (30/s -> ~3.3s full recharge)
        fl.energy = Math.min(fl.maxEnergy, fl.energy + dt * 30.0);
      }

      const downLock = (this.down.active || this.gravLift.active) ? 0.0 : 1.0;
      const isGlidingNow = fl.airborne && this.wingsSpread && !this.down.active && !this.gravLift.active;
      const moveMult = ((this.beam.state === 'firing' || this.bite.active) ? (isGlidingNow ? 0.55 : 0.25) : 1.0) * downLock * (this.gravWave.active ? 0.15 : 1.0);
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
      const isAirborneWing = (fl.airborne && this.wingsSpread);
      const waterSlow = isAirborneWing ? 1.0 : (1.0 - clamp(this.waterDepth / 1.70, 0, 1) * 0.52);
      const maxMoveSpeed = stanceSpeed * moveMult * waterSlow;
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
        // Single-stage damped tracking toward camera/crosshair aimYaw (prevents double-dt turn lag!)
        const aimDiff = Math.atan2(Math.sin(input.aimYaw - this.yaw), Math.cos(input.aimYaw - this.yaw));
        const trackRate = this.beam.state === 'firing' ? 8.0 : this.beam.state === 'charging' ? 10.0 : 12.0;
        const maxTrackSpeed = (this.beam.state === 'firing' ? 2.2 : 5.6) * downLock;
        const rawStep = aimDiff * (1.0 - Math.exp(-trackRate * dt));
        const yawStep = clamp(rawStep, -maxTrackSpeed * dt, maxTrackSpeed * dt);
        this.yaw += yawStep;
        this.targetYaw = this.yaw;
        this.turnRate = lerp(this.turnRate, yawStep / dt, 1.0 - Math.exp(-8.0 * dt));
      } else {
        this.targetYaw += turnInput * maxTurnSpeed * dt;
        const dampRate = this.beam.state === 'firing' ? 2.5 : this.beam.state === 'charging' ? 4.2 : 6.8;
        const yawDiff = Math.atan2(Math.sin(this.targetYaw - this.yaw), Math.cos(this.targetYaw - this.yaw));
        const yawStep = yawDiff * (1.0 - Math.exp(-dampRate * dt));
        this.yaw += yawStep;
        this.turnRate = lerp(this.turnRate, yawStep / dt, 1.0 - Math.exp(-8.0 * dt));
      }
      const evadeBankTarget = this.evade.active
        ? (-this.evade.localSide * 0.34 * smoothstep(0.04, 0.22, this.evade.timer) * (1.0 - smoothstep(0.70, 1.14, this.evade.timer)))
        : (isGlidingNow ? clamp(-this.turnRate * 0.22, -0.34, 0.34) : 0);
      fl.bankRoll = lerp(fl.bankRoll, evadeBankTarget, 1.0 - Math.exp(-(this.evade.active ? 10.5 : 6.0) * dt));

      const targetAimPitch = typeof input.aimPitch === 'number' ? clamp(input.aimPitch, -0.55, 0.98) : 0;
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
      
      // Update Folded-Wing Quadruped Pounce Dash (Spacebar while wings folded — 6.2m forward predator sprint, NO invuln!)
      if (this.pounceDash.active) {
        this.pounceDash.timer += dt;
        const pt = this.pounceDash.timer;
        this.pounceDash.blend = (pt < this.pounceDash.duration - 0.12)
          ? lerp(this.pounceDash.blend, 1.0, 1 - Math.exp(-16.0 * dt))
          : lerp(this.pounceDash.blend, 0.0, 1 - Math.exp(-10.0 * dt));
        if (pt >= 0.02 && pt <= 0.46) {
          const pu = (pt - 0.02) / 0.44;
          const dashSpd = 16.0 * Math.sin(Math.pow(pu, 0.72) * Math.PI) * waterSlow;
          velX += fwdX * dashSpd;
          velZ += fwdZ * dashSpd;
        }
        if (!this.pounceDash.stompEmitted && pt >= 0.36) {
          this.pounceDash.stompEmitted = true;
          events.slams.push({ pos: [this.pos[0], this.groundY + 0.02, this.pos[2]], intensity: 0.78, type: 'heavyStep' });
        }
        if (pt >= this.pounceDash.duration) {
          this.pounceDash.active = false;
          this.pounceDash.cooldownLeft = this.pounceDash.cooldown;
        }
      } else {
        this.pounceDash.blend = lerp(this.pounceDash.blend, 0.0, 1 - Math.exp(-9.0 * dt));
      }

      let evEnv = 0, evCrouch = 0, evBrake = 0;
      if (this.evade.active) {
        this.evade.timer += dt;
        const et = this.evade.timer;
        evCrouch = smoothstep(0.0, 0.11, et) * (1.0 - smoothstep(0.12, 0.24, et));
        evEnv = smoothstep(0.05, 0.22, et) * (1.0 - smoothstep(0.68, 1.12, et));
        evBrake = smoothstep(0.64, 0.78, et) * (1.0 - smoothstep(0.94, 1.16, et));
        if (et >= 0.09 && et <= 0.78) {
          const eu = (et - 0.09) / 0.69;
          // Powerful winged side-vault burst with weighty deceleration!
          const dashSpeed = Math.sin(Math.pow(eu, 0.68) * Math.PI) * 10.2;
          velX += this.evade.moveDirX * dashSpeed;
          velZ += this.evade.moveDirZ * dashSpeed;
        }
        if (!this.evade.brakeEmitted && et >= 0.72 && !fl.airborne) {
          this.evade.brakeEmitted = true;
          events.slams.push({ pos: [this.pos[0], this.groundY + 0.02, this.pos[2]], intensity: 0.92, type: 'evadeBrake' });
        }
        if (et >= this.evade.duration) {
          this.evade.active = false;
          this.evade.cooldownLeft = 6.0;
        }
      }

      if (this.gravWave.active) {
        this.gravWave.timer += dt;
        const gw = this.gravWave;
        if (gw.phase === 'charging') {
          const u = clamp(gw.timer / gw.chargeDur, 0, 1);
          gw.neckBlueGlow = smoothstep(0.0, 1.0, u);
          gw.beamPower = 0;
          gw.vortexPower = 0;
          const fc = [this.pos[0] + Math.sin(this.yaw) * 6.8, this.groundY, this.pos[2] + Math.cos(this.yaw) * 6.8];
          gw.fieldCenter[0] = lerp(gw.fieldCenter[0], fc[0], dt * 10);
          gw.fieldCenter[1] = this.groundY;
          gw.fieldCenter[2] = lerp(gw.fieldCenter[2], fc[2], dt * 10);
          if (gw.timer >= gw.chargeDur) {
            gw.phase = 'firingBeam';
            gw.timer = 0;
          }
        } else if (gw.phase === 'firingBeam') {
          gw.neckBlueGlow = 1.20;
          gw.beamPower = smoothstep(0.0, 0.06, gw.timer) * (0.94 + 0.10 * Math.sin(this.time * 54.0));
          gw.vortexPower = smoothstep(0.05, 0.35, gw.timer) * 0.65;
          if (gw.timer >= gw.beamDur) {
            if (!gw.grabEmitted) {
              gw.grabEmitted = true;
              events.gravityGrab = { center: gw.fieldCenter.slice(), radius: gw.fieldRadius };
            }
            gw.phase = 'channeling';
            gw.timer = 0;
          }
        } else if (gw.phase === 'channeling') {
          const holdTotal = gw.caughtTarget ? gw.holdDur : 0.75;
          gw.neckBlueGlow = 1.05;
          gw.beamPower = gw.caughtTarget
            ? (0.76 + 0.16 * Math.sin(this.time * 42.0))
            : Math.max(0, 1.0 - gw.timer * 2.4);
          gw.vortexPower = 1.0;
          if (gw.timer >= holdTotal) {
            gw.phase = 'slamming';
            gw.timer = 0;
            gw.beamPower = 0;
            if (!gw.slamEmitted) {
              events.gravitySlamCmd = true;
              gw.slamEmitted = true;
            }
          }
        } else if (gw.phase === 'slamming') {
          const su = clamp(gw.timer / gw.slamDur, 0, 1);
          gw.beamPower = 0;
          gw.neckBlueGlow = (1.0 - su) * 0.8;
          gw.vortexPower = 1.0 - su;
          if (gw.timer >= gw.slamDur) {
            gw.active = false;
            gw.phase = 'idle';
            gw.beamPower = 0;
            gw.neckBlueGlow = 0;
            gw.vortexPower = 0;
            gw.cooldownLeft = gw.cooldown;
          }
        }
      } else {
        this.gravWave.beamPower = 0;
        this.gravWave.neckBlueGlow = lerp(this.gravWave.neckBlueGlow || 0, 0, 1 - Math.exp(-8 * dt));
        this.gravWave.vortexPower = 0;
      }

      velX += this.knockVel[0];
      velZ += this.knockVel[2];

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
          if (ob.kind !== 'tree' && ob.h && this.pos[1] >= (ob.baseY || 0) + ob.h - 0.65) continue;
          const hx = (ob.halfX || 1.2) + bodyRad, hz = (ob.halfZ || 1.2) + bodyRad;
          const dx = rx - ob.x, dz = rz - ob.z;
          if (Math.abs(dx) < hx && Math.abs(dz) < hz) {
            if (ob.kind === 'tree') {
              if (ob.destructible) ob.crushHit = (ob.crushHit || 0) + dt * 160;
              continue;
            }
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
      const airBlend = clamp((this.pos[1] - this.groundY) / 0.55, 0, 1);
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

      // Smoothly transition between Grounded Wing-Walker (0.0) and Spread-Wing Display / Flight / KOTM Winged Evade (1.0)!
      const beamWingFlare = this.beam.state === 'charging'
        ? smoothstep(0.05, 0.85, this.beam.timer / this.beam.chargeDuration)
        : this.beam.state === 'firing' ? 1.0 : this.beam.state === 'cooling' ? (1.0 - this.beam.timer / this.beam.coolDuration) * 0.7 : 0.0;
      // Update Skyward Alpha Roar state (2.65s: Colossal wing flare + 3 necks arching skyward in Triad Alpha Call!)
      let roarPrep = 0, roarPeak = 0;
      if (this.roar.active) {
        this.roar.timer += dt;
        const rt = this.roar.timer;
        if (rt >= this.roar.duration || this.down.active || this.freeze.active) {
          this.roar.active = false;
          this.roar.timer = 0;
        } else {
          roarPrep = smoothstep(0.0, 0.24, rt) * (1.0 - smoothstep(0.22, 0.44, rt));
          roarPeak = smoothstep(0.16, 0.46, rt) * (1.0 - smoothstep(1.98, this.roar.duration, rt));
        }
      }

      const evadeWingFlare = this.evade.active
        ? smoothstep(0.0, 0.13, this.evade.timer) * (this.wingsSpread ? 1.0 : (1.0 - smoothstep(0.84, 1.16, this.evade.timer)))
        : 0.0;
      const gl = this.gravLift.blend;
      const wantSpread = Math.max(this.wingsSpread ? 1.0 : 0.0, beamWingFlare, evadeWingFlare, roarPeak, gl * 0.95, db * 0.92);
      this.wingSpreadBlend = lerp(this.wingSpreadBlend, wantSpread, 1.0 - Math.exp(-(this.evade.active ? 15.0 : 6.5) * dt));

      const ws = this.wingSpreadBlend;
      const sb = this.strideBlend * (1.0 - db);
      const dbl = this.walkPhase * 2.0;
      const breathIdle = Math.sin(this.time * 1.8);
      const flinchBack = Math.sin(clamp(this.flinch, 0, 1) * Math.PI * 0.5) * 0.22 + downReel * 0.36;
      const evLocalSide = this.evade.localSide || 1;

      // Active Colossal Wing-Flap Vertical Body Heave (sinks on upstroke, surges upward on power downstroke!)
      let flapBodyBob = 0, flapBodyPitch = 0;
      if (fl.flapActive) {
        const fu = fl.flapTimer / fl.flapDuration;
        const sinkEnv = Math.sin(clamp(fu / 0.38, 0, 1) * Math.PI);
        const surgeEnv = Math.sin(clamp((fu - 0.34) / 0.50, 0, 1) * Math.PI);
        flapBodyBob = -0.18 * sinkEnv + 0.26 * surgeEnv;
        flapBodyPitch = -0.08 * sinkEnv + 0.12 * surgeEnv;
      } else if (isGlidingNow) {
        flapBodyBob = Math.sin(this.time * 2.6) * 0.08;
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

      const pd = this.pounceDash.blend;
      const pelvisBob = -0.060 * Math.cos(dbl) * sb
                      + 0.018 * breathIdle * (1 - sb * 0.5)
                      + 0.16 * ws * (1.0 - db)
                      + 0.14 * roarPeak * (1.0 - db)
                      - 0.08 * roarPrep * (1.0 - db)
                      + flapBodyBob
                      - 0.24 * pd * (1.0 - db)
                      - 0.20 * evCrouch
                      + 0.22 * evEnv * (fl.airborne ? 0.4 : 1.0)
                      - 0.22 * evBrake
                      - 0.22 * fl.landSquash
                      - 0.86 * db; // Drops pelvis to ~0.48m when collapsed prone!
      const latSway = 0.075 * Math.sin(this.walkPhase) * sb + evLocalSide * 0.24 * evEnv;

      m4.fromTRS(this.pos, 0, this.yaw, fl.bankRoll, this.worldMatrices[BONE.ROOT]);

      const pelvRest = this.skeleton.defs[BONE.PELVIS].pos;
      const glidePitch = isGlidingNow ? 0.16 : 0.0;
      // KOTM Oblique Side-Slip Body Twist: turns chest/pelvis ~36° sideways away from incoming attack while heads glare back!
      const evadeBodyYaw = -evLocalSide * 0.46 * evEnv;
      const evadeBodyRoll = -evLocalSide * 0.18 * evEnv;
      m4.mul(
        this.worldMatrices[BONE.ROOT],
        m4.fromTRS(
          [pelvRest[0] + latSway, pelvRest[1] + pelvisBob, pelvRest[2] + 0.16 * ws * (1.0 - db) + biteBodyZ + 0.14 * pd - 0.12 * evEnv],
          (-0.22 * ws - 0.16 * roarPeak + 0.06 * roarPrep + biteBodyPitch + 0.16 * pd + flapBodyPitch + 0.08 * evEnv + 0.04 * sb + glidePitch - flinchBack * 0.5) * (1.0 - db) + 0.34 * db + 0.52 * gl,
          -0.05 * Math.sin(this.walkPhase) * sb + evadeBodyYaw + Math.sin(this.time * 7.8) * 0.18 * gl,
          -0.04 * Math.sin(this.walkPhase) * sb - clamp(this.turnRate * 0.04, -0.08, 0.08) + evadeBodyRoll - 0.16 * db + Math.sin(this.time * 10.5) * 0.24 * gl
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
        (0.025 * breathIdle - 0.10 * ws - 0.14 * roarPeak + biteBodyPitch * 0.7 + flapBodyPitch * 0.6 + 0.08 * this.beam.beamPower - flinchBack * 0.4) * (1.0 - db) + 0.12 * db,
        turnTwist * 0.5 + 0.04 * Math.sin(this.walkPhase) * sb - evLocalSide * 0.18 * evEnv,
        0.02 * Math.sin(this.walkPhase) * sb - evLocalSide * 0.10 * evEnv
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
        const gwActive = this.gravWave && this.gravWave.active;
        const gwCenter = gwActive && hIdx === 0;
        const gwSide = gwActive && hIdx !== 0;
        const beamSteady = (1.0 - 0.82 * (this.beam.beamPower + (this.beam.state === 'charging' ? 0.5 : 0) + (gwCenter ? 0.95 : 0))) * (1.0 - db * 0.8);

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

        const gwCharge = gwCenter && this.gravWave.phase === 'charging' ? Math.sin(clamp(this.gravWave.timer / this.gravWave.chargeDur, 0, 1) * Math.PI * 0.85) : 0;
        const gwFire = gwCenter && (this.gravWave.phase === 'firingBeam' || this.gravWave.phase === 'channeling') ? 1.0 : 0;
        const gwSlam = gwCenter && this.gravWave.phase === 'slamming' ? Math.sin(clamp(this.gravWave.timer / this.gravWave.slamDur, 0, 1) * Math.PI) : 0;

        for (let seg = 0; seg < 5; seg++) {
          const u = (seg + 1) / 5;
          const snakeYaw = (Math.sin(ph - seg * 0.65) * 0.08 + Math.sin(this.walkPhase - seg * 0.5 + hs.phaseOff) * 0.06 * sb) * beamSteady;
          const snakePitch = Math.cos(ph * 0.85 - seg * 0.55) * 0.04 * beamSteady;

          const spreadFanYaw = hs.sideSign * (seg < 3 ? 0.07 : -0.03) * ws * beamSteady + (gwSide ? hs.sideSign * (seg < 3 ? 0.14 : 0.06) : 0);
          const coilPitch = (seg < 2 ? -0.24 : 0.22) * coilAmt;
          const lungePitch = (seg < 3 ? 0.27 : -0.22) * lungeAmt + (seg < 3 ? 0.14 : -0.10) * pd;
          const lungeInwardYaw = -hs.sideSign * (0.12 * lungeAmt + 0.06 * pd) + ripTwist * u * 0.55;
          const lungeStretchZ = lungeAmt * 0.075 + pd * 0.045 + gwFire * 0.035;

          const beamChargeArch = this.beam.state === 'charging'
            ? (seg < 2 ? -0.07 : 0.06) * Math.sin((this.beam.timer / this.beam.chargeDuration) * Math.PI * 0.85)
            : 0;
          const beamFireLock = this.beam.beamPower * (seg < 2 ? 0.06 : -0.04);
          const gwNeckPitch = (seg < 2 ? -0.10 : 0.08) * gwCharge + (seg < 3 ? 0.11 : -0.06) * gwFire + (seg < 3 ? 0.18 : 0.08) * gwSlam + (gwSide ? (seg < 2 ? -0.10 : 0.06) : 0);

          // Asymmetric sprawling 3-neck collapse when knocked down!
          const downPitch = (seg < 2 ? 0.26 : -0.18) * db - flinchBack * 0.14 * (1.0 - db);
          const downYaw = (hs.sideSign === 0 ? 0.10 : hs.sideSign * 0.18) * (seg < 3 ? 1.0 : 0.4) * db;
          const downRoll = (hs.sideSign === 0 ? 0.08 : hs.sideSign * 0.12) * db;
          // Iconic Alpha Triad Skyward Roar arch (center head tallest skyward, outer heads fan outward & skyward!)
          const roarNeckPitch = ((seg < 2 ? -0.13 : -0.11) + (hs.sideSign === 0 ? -0.02 : 0.01)) * roarPeak;
          const roarFanYaw = hs.sideSign * (seg < 3 ? 0.13 : 0.05) * roarPeak;

          // Helpless mid-air writhing when suspended in a Gravity Field!
          const glWritheYaw = Math.sin(this.time * 13.5 + hIdx * 2.1 - seg * 0.7) * 0.24 * gl;
          const glWrithePitch = Math.cos(this.time * 11.2 + hIdx * 1.6 - seg * 0.5) * 0.14 * gl;

          setLocalChain(
            hs.neck0 + seg,
            (snakePitch + coilPitch + lungePitch + beamChargeArch + beamFireLock + gwNeckPitch + roarNeckPitch + 0.04 * ws + glWrithePitch) * (1.0 - db) + downPitch,
            snakeYaw + spreadFanYaw + roarFanYaw + turnTwist * 0.32 * beamSteady + lungeInwardYaw + evLocalSide * 0.13 * evEnv + downYaw + glWritheYaw,
            ripTwist * u * 0.45 + evLocalSide * 0.06 * evEnv + downRoll,
            lungeStretchZ > 0.001 ? [0, 0, lungeStretchZ] : null
          );
        }

        const ap = (this.aimPitch || 0) * (1.0 - db);
        const roarTremor = roarPeak * Math.sin(this.time * 48.0 + hIdx * 1.9) * 0.024;
        const headTremor = (this.beam.beamPower + gwFire * 0.8) * Math.sin(this.time * 54.0 + hIdx * 2.0) * 0.014 + roarTremor;
        const headLookYaw = hs.sideSign * (0.10 * beamSteady + (gwSide ? 0.22 : 0) + 0.16 * roarPeak) + Math.sin(ph * 0.7 + 0.9) * 0.09 * beamSteady - hs.sideSign * 0.14 * this.beam.beamPower + ripTwist * 0.75 + evLocalSide * 0.22 * evEnv;
        const headPitch = (0.08 + 0.08 * ws + headTremor - 0.18 * coilAmt + 0.08 * lungeAmt - 0.06 * this.beam.beamPower - 0.12 * gwCharge + 0.04 * gwFire + 0.30 * gwSlam - 0.42 * roarPeak + ap * (gwCenter ? 0.98 : 0.88)) * (1.0 - db) - 0.20 * db;
        const headRoll = Math.sin(ph * 0.6) * 0.05 * beamSteady + ripTwist * 0.95 + (hs.sideSign === 0 ? 0.24 : hs.sideSign * 0.32) * db;

        setLocalChain(hs.head, headPitch, headLookYaw, headRoll);

        let jawAngle = 0.34 + 0.06 * Math.sin(ph * 1.1);
        if (gwCenter) {
          if (this.gravWave.phase === 'charging') {
            jawAngle = lerp(0.18, 0.80, smoothstep(0.35, 1.0, this.gravWave.timer / this.gravWave.chargeDur));
          } else if (this.gravWave.phase === 'firingBeam' || this.gravWave.phase === 'channeling') {
            jawAngle = 0.82 + 0.03 * Math.sin(this.time * 44.0);
          } else {
            jawAngle = 0.28;
          }
        } else if (gwSide) {
          jawAngle = 0.18 + 0.04 * Math.sin(ph);
        } else if (this.beam.state === 'charging') {
          jawAngle = lerp(0.16, 0.74, smoothstep(0.72, 1.0, this.beam.timer / this.beam.chargeDuration));
        } else if (this.beam.state === 'firing') {
          jawAngle = 0.76 + 0.03 * Math.sin(this.time * 42.0 + hIdx);
        } else if (this.bite.active) {
          jawAngle = clamp(0.18 + biteJaw, 0.02, 0.92);
        } else if (roarPeak > 0.02) {
          jawAngle = Math.max(jawAngle, (0.88 + 0.04 * Math.sin(this.time * 46.0 + hIdx)) * roarPeak);
        } else if (gl > 0.15) {
          jawAngle = Math.max(jawAngle, (0.68 + 0.12 * Math.sin(this.time * 18.0 + hIdx)) * gl);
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
          const combatLash = (this.beam.beamPower * 0.12 + (this.bite.active ? 0.10 : 0)) * Math.sin(this.time * 9.0 - i * 0.7 + sgn) - evLocalSide * 0.11 * u * evEnv;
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
      const airBlend = clamp((this.pos[1] - this.groundY) / 0.55, 0, 1);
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

      // Compute Colossal Biomechanical Dragon Wing-Beat (`flapActive`), KOTM Asymmetric Evade Sail (`evade.active`), & Soaring Glide!
      const fl = this.flight;
      let wingBeatX = 0, wingBeatY = 0, wingBeatZ = 0, fingerCupRz = 0, fingerSweepRy = 0, fingerPitchRx = 0;
      let flapPhaseU = -1;
      if (fl.flapActive) {
        const fu = fl.flapTimer / fl.flapDuration;
        flapPhaseU = fu;
        // 0.00..0.38: Deep Folding Upstroke (wrist draws slightly inward & rises high, fingers trail relaxed downward!)
        const upStroke = Math.sin(clamp(fu / 0.38, 0, 1) * Math.PI);
        // 0.34..0.84: Colossal Power Downstroke (full 108% span extension + heavy forward-cupping downward sweep!)
        const downStroke = Math.sin(clamp((fu - 0.32) / 0.52, 0, 1) * Math.PI);
        wingBeatX = -0.28 * upStroke + 0.16 * downStroke;
        wingBeatY = 1.16 * upStroke - 1.52 * downStroke;
        wingBeatZ = -0.26 * upStroke + 0.58 * downStroke;
        fingerCupRz = 0.42 * upStroke - 0.62 * downStroke;
        fingerSweepRy = -0.24 * upStroke + 0.38 * downStroke;
        fingerPitchRx = 0.22 * upStroke - 0.16 * downStroke;
      } else if (this.evade.active) {
        // KOTM Antarctica Winged Sidestep Evade (`waUWr13LabU`):
        //   Trailing/Shield-side wing (`side * localSide < 0`) flares HIGH & forward like a dragon shield-sail!
        //   Leading/Dodge-side wing (`side * localSide > 0`) sweeps LOW & wide to bank/vault laterally!
        const et = this.evade.timer;
        const evW = smoothstep(0.03, 0.20, et) * (1.0 - smoothstep(0.72, 1.14, et));
        const isLeadingWing = (side * (this.evade.localSide || 1)) > 0;
        if (isLeadingWing) {
          wingBeatX = 0.18 * evW;
          wingBeatY = -0.68 * evW;
          wingBeatZ = -0.32 * evW;
          fingerCupRz = -0.28 * evW;
          fingerSweepRy = -0.22 * evW;
        } else {
          wingBeatX = 0.12 * evW;
          wingBeatY = 0.92 * evW;
          wingBeatZ = 0.48 * evW;
          fingerCupRz = 0.36 * evW;
          fingerSweepRy = 0.30 * evW;
          fingerPitchRx = -0.18 * evW;
        }
      } else if (this.gravWave.active) {
        if (this.gravWave.phase === 'slamming') {
          wingBeatY = -1.25;
          wingBeatZ = 0.48;
          fingerCupRz = -0.52;
        } else {
          wingBeatY = 0.85 + 0.16 * Math.sin(this.time * 9.0);
          wingBeatZ = -0.24;
          fingerCupRz = 0.32;
        }
      } else if (fl.airborne && ws > 0.4) {
        // Slow, majestic colossal dragon soaring undulation
        const soar = Math.sin(this.time * 2.5);
        wingBeatY = soar * 0.30;
        wingBeatZ = Math.cos(this.time * 2.5) * 0.10;
        fingerCupRz = soar * 0.16;
      }

      const flap = (Math.sin(this.time * 1.65) * 0.14 + Math.sin(this.walkPhase * 2.0) * 0.18 * this.strideBlend) * ws * (1.0 - airBlend);
      const groundWrChar = [
        side * 1.36 + side * 0.03 * sbGround,
        this.wristGroundHeight + liftY * sbGround + airBlend * 0.34,
        0.70 + strideZ * sbGround - airBlend * 0.16
      ];
      const spreadWrChar = [
        side * (1.94 + wingBeatX - Math.abs(wingBeatY) * 0.08),
        3.08 + flap * 0.45 + wingBeatY,
        0.06 + wingBeatZ
      ];
      const activeWrChar = v3.lerp(groundWrChar, spreadWrChar, ws);
      const collapsedWrChar = [side * 1.82, 0.18, 0.24];
      const targetWrChar = v3.lerp(activeWrChar, collapsedWrChar, db);

      const rootMat = this.worldMatrices[BONE.ROOT];
      const WR_world = m4.transformPoint(rootMat, targetWrChar);
      const footIdx = 2 + wIdx;
      this.footWorldPos[footIdx] = [WR_world[0], Math.max(this.groundY, WR_world[1] - this.wristGroundHeight), WR_world[2]];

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
        // Biomechanical outer-finger wave lag during colossal dragon wing-beats (`flapPhaseU >= 0`)!
        let lagCup = fingerCupRz, lagSweep = fingerSweepRy, lagPitch = fingerPitchRx;
        if (flapPhaseU >= 0) {
          const fuLag = clamp(flapPhaseU - f * 0.052, 0, 1);
          const upL = Math.sin(clamp(fuLag / 0.38, 0, 1) * Math.PI);
          const dnL = Math.sin(clamp((fuLag - 0.32) / 0.52, 0, 1) * Math.PI);
          lagCup = 0.44 * upL - 0.66 * dnL;
          lagSweep = -0.25 * upL + 0.40 * dnL;
          lagPitch = 0.24 * upL - 0.18 * dnL;
        }
        const spreadFlapRz = side * ((flap + lagCup) * (0.16 + f * 0.045) + idleBreath * ws) * (1.0 - db);
        const rx = fs.rx * foldAmt + lagPitch * ws * (1.0 - db) + 0.22 * db;
        const ry = fs.ry * foldAmt - side * ((flap * 0.06 + lagSweep) * ws * (1.0 - db));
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
      const airBlend = clamp((this.pos[1] - this.groundY) / 0.55, 0, 1);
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
      // Raptor-style tucked aerial talons when flying/gliding (balanced flexion so thigh & calf never self-intersect!)
      const airTuckY = airBlend * 0.24;
      const airTuckZ = airBlend * (-0.20);
      const activeFootChar = [
        restFoot[0] + side * 0.03 * ws + side * 0.02 * sb,
        this.footHeight + liftY * sb + airTuckY,
        restFoot[2] + 0.12 * ws + strideZ * sb + airTuckZ
      ];
      const downFootChar = [side * 0.72, this.footHeight * 0.9, -0.58];
      const FOOT_world = m4.transformPoint(rootMat, v3.lerp(activeFootChar, downFootChar, db));

      this.footWorldPos[legIdx] = [FOOT_world[0], Math.max(this.groundY, FOOT_world[1] - this.footHeight), FOOT_world[2]];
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
        (hOff[1] + 0.05 * ws + hockFlex * sb - 0.04 * airBlend) * (1.0 - db * 0.45),
        hOff[2] + 0.04 * ws - hockFlex * 0.6 * sb - 0.06 * airBlend
      ];
      const HOCK_world = v3.add(FOOT_world, m4.transformDir(rootMat, hockLocalChar));

      const HIP_world = m4.transformPoint(this.worldMatrices[BONE.PELVIS], this.skeleton.defs[hipId].pos);
      const L1 = this.legL1, L2 = this.legL2;
      const dVec = v3.sub(HOCK_world, HIP_world);
      const rawDist = v3.len(dVec) || 1e-4;
      const d = clamp(rawDist, Math.abs(L1 - L2) + 0.16, (L1 + L2) * 0.985);
      const dirHat = v3.scale(dVec, 1 / rawDist);

      const cosA = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
      const x = L1 * cosA;
      const h = Math.sqrt(Math.max(0, L1 * L1 - x * x));

      // Sagittal anterior knee pole (`latRight × dirHat`) so the dinosaur knee ALWAYS bends cleanly forward (+Z/+Y) without pole singularities!
      const latRight = v3.norm(m4.transformDir(rootMat, [1, 0, 0]));
      let polePerp = v3.cross(latRight, dirHat);
      if (v3.len(polePerp) < 1e-4) {
        polePerp = v3.norm(m4.transformDir(rootMat, bindPoleChar));
      } else {
        polePerp = v3.norm(polePerp);
        if (v3.dot(polePerp, m4.transformDir(rootMat, bindPoleChar)) < 0) {
          polePerp = v3.scale(polePerp, -1);
        }
      }

      const KNEE_world = v3.add(HIP_world, v3.add(v3.scale(dirHat, x), v3.scale(polePerp, h)));
      const HOCK_clamped = v3.add(HIP_world, v3.scale(dirHat, d));

      // Twist-free sagittal limb basis matching `alignLegSeg` in `createBindSkeleton` (zero 180° roll flip at high knee flexion!)
      const buildLegSegMat = (from, to, out) => {
        const upAxis = v3.scale(v3.norm(v3.sub(to, from)), -1);
        let bz = v3.cross(latRight, upAxis);
        bz = v3.len(bz) < 1e-4 ? m4.transformDir(rootMat, [0, 0, 1]) : v3.norm(bz);
        const bx = v3.norm(v3.cross(upAxis, bz));
        return m4.fromBasisPos(bx, upAxis, bz, from, out);
      };

      buildLegSegMat(HIP_world, KNEE_world, this.worldMatrices[hipId]);
      buildLegSegMat(KNEE_world, HOCK_clamped, this.worldMatrices[kneeId]);
      buildLegSegMat(HOCK_clamped, FOOT_world, this.worldMatrices[hockId]);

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
