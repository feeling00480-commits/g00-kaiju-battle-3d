/* ============================================================================
 * kiryu-model.js — MFS-3 Kiryu (2002 Heavy Armed Twin-Pack)
 * Single-Draw-Call 24-Bone Skinned WebGL2 Mesh + Full-Body Hydraulic Animator
 * Exposes window.KiryuModel = { buildKiryuSkeleton, buildKiryuMeshFromGLB, KiryuAnimator, BONE }
 * ============================================================================ */
(function (global) {
  'use strict';

  const S = 0.066; // 61.4 model units * 0.066 ~= 4.05 world units tall (1:1 canonical Toho scale vs Godzilla!)
  const GROUND_Y_RAW = 0.30; // raw GLB foot sole minY

  const BONE = {
    PELVIS: 0,
    HIP_L: 1, KNEE_L: 2, ANKLE_L: 3,
    HIP_R: 4, KNEE_R: 5, ANKLE_R: 6,
    WAIST: 7, TORSO: 8, BACKPACK: 9,
    HATCH_L: 10, HATCH_R: 11, CHEST_CORE: 12,
    NECK: 13, HEAD: 14, JAW: 15,
    SHOULDER_L: 16, ELBOW_L: 17, BLADE_L: 18,
    SHOULDER_R: 19, ELBOW_R: 20, BLADE_R: 21,
    TAIL_1: 22, TAIL_2: 23
  };
  const NUM_BONES = 24;

  const rawP = (x, y, z) => [x * S, (y - GROUND_Y_RAW) * S, z * S];

  const REST_WORLD = [
    rawP(0, 26.5, -1.3),     // 0 PELVIS
    rawP(7.2, 24.5, 1.8),    // 1 HIP_L
    rawP(7.5, 15.0, 2.2),    // 2 KNEE_L
    rawP(7.5, 4.4, 1.4),     // 3 ANKLE_L
    rawP(-7.2, 24.5, 1.8),   // 4 HIP_R
    rawP(-7.5, 15.0, 2.2),   // 5 KNEE_R
    rawP(-7.5, 4.4, 1.4),    // 6 ANKLE_R
    rawP(0, 35.0, -4.0),     // 7 WAIST
    rawP(0, 41.0, -2.0),     // 8 TORSO
    rawP(0, 46.5, -5.5),     // 9 BACKPACK
    rawP(5.6, 41.2, 8.2),    // 10 HATCH_L
    rawP(-5.6, 41.2, 8.2),   // 11 HATCH_R
    rawP(0, 41.2, 7.2),      // 12 CHEST_CORE
    rawP(0, 50.0, 2.0),      // 13 NECK
    rawP(0, 54.5, 5.5),      // 14 HEAD
    rawP(0, 55.0, 7.5),      // 15 JAW
    rawP(7.0, 43.2, 0.9),    // 16 SHOULDER_L
    rawP(16.4, 43.0, 1.0),   // 17 ELBOW_L
    rawP(30.9, 45.4, 3.4),   // 18 BLADE_L
    rawP(-7.0, 43.2, 0.9),   // 19 SHOULDER_R
    rawP(-16.4, 43.0, 1.0),  // 20 ELBOW_R
    rawP(-30.9, 45.4, 3.4),  // 21 BLADE_R
    rawP(0, 17.5, -14.0),    // 22 TAIL_1
    rawP(0, 9.0, -34.0)      // 23 TAIL_2
  ];

  const PARENTS = [
    -1,         // 0 PELVIS
    0, 1, 2,    // 1..3 LEFT LEG
    0, 4, 5,    // 4..6 RIGHT LEG
    0, 7,       // 7 WAIST, 8 TORSO
    8, 8, 8, 8, // 9 BACKPACK, 10 HATCH_L, 11 HATCH_R, 12 CHEST_CORE
    8, 13, 14,  // 13 NECK, 14 HEAD, 15 JAW
    8, 16, 17,  // 16 SHOULDER_L, 17 ELBOW_L, 18 BLADE_L
    8, 19, 20,  // 19 SHOULDER_R, 20 ELBOW_R, 21 BLADE_R
    0, 22       // 22 TAIL_1, 23 TAIL_2
  ];

  // Map each GLB mesh Object_0..Object_40 (omitting Object_36) to its bone
  const OBJ_TO_BONE = {
    0: BONE.JAW,
    1: BONE.NECK, 2: BONE.NECK, 3: BONE.NECK, 4: BONE.NECK,
    5: BONE.TORSO, 6: BONE.TORSO,
    7: BONE.HATCH_L, 8: BONE.HATCH_R,
    9: BONE.WAIST, 10: BONE.WAIST,
    11: BONE.PELVIS,
    12: BONE.HIP_L, 13: BONE.HIP_L, 14: BONE.KNEE_L, 15: BONE.KNEE_L, 16: BONE.ANKLE_L, 17: BONE.ANKLE_L,
    18: BONE.HIP_R, 19: BONE.HIP_R, 20: BONE.KNEE_R, 21: BONE.KNEE_R, 22: BONE.ANKLE_R, 23: BONE.ANKLE_R,
    24: BONE.SHOULDER_L, 25: BONE.SHOULDER_L, 26: BONE.SHOULDER_L,
    27: BONE.ELBOW_L, 28: BONE.ELBOW_L, 29: BONE.ELBOW_L,
    30: BONE.SHOULDER_R, 31: BONE.SHOULDER_R, 32: BONE.SHOULDER_R,
    33: BONE.ELBOW_R, 34: BONE.ELBOW_R, 35: BONE.ELBOW_R,
    37: BONE.PELVIS, // Tail: smooth blended weights across PELVIS, TAIL_1, TAIL_2
    38: BONE.BACKPACK,
    39: BONE.HEAD,   // Eyes (matId = 1.0)
    40: BONE.HEAD
  };

  function buildKiryuSkeleton() {
    const restLocal = [];
    const invBind = [];
    for (let i = 0; i < NUM_BONES; i++) {
      const p = PARENTS[i];
      const w = REST_WORLD[i];
      if (p < 0) restLocal.push([w[0], w[1], w[2]]);
      else {
        const pw = REST_WORLD[p];
        restLocal.push([w[0] - pw[0], w[1] - pw[1], w[2] - pw[2]]);
      }
      const m = new Float32Array(16);
      m[0] = 1; m[5] = 1; m[10] = 1; m[15] = 1;
      m[12] = -w[0]; m[13] = -w[1]; m[14] = -w[2];
      invBind.push(m);
    }
    return { count: NUM_BONES, parents: PARENTS, restWorld: REST_WORLD, restLocal, invBind };
  }

  // Build single merged WebGL2 Skinned Mesh from GlbModelBank's kiryu-2002 data + procedural Chest Core & Wrist Laser Blades
  function buildKiryuMeshFromGLB(glbData) {
    const parts = (glbData && glbData.parts) ? glbData.parts : [];
    const off = (glbData && glbData.offset) ? glbData.offset : [0, 0, 0];

    const posList = [], nrmList = [], matList = [], uvList = [], jntList = [], wgtList = [], idxList = [];
    let vCount = 0;

    const pushVert = (px, py, pz, nx, ny, nz, m0, m1, m2, u, v, j0, j1, j2, w0, w1, w2) => {
      posList.push(px, py, pz);
      nrmList.push(nx, ny, nz);
      matList.push(m0, m1, m2);
      uvList.push(u, v);
      jntList.push(j0, j1, j2, 0);
      wgtList.push(w0, w1, w2, 0);
      return vCount++;
    };

    for (let pi = 0; pi < parts.length; pi++) {
      const part = parts[pi];
      const mMatch = /Object_(\d+)/.exec(part.name || '');
      const objIdx = mMatch ? parseInt(mMatch[1], 10) : pi;
      if (objIdx === 36) continue; // omit drill spike if present
      const boneId = (OBJ_TO_BONE[objIdx] !== undefined) ? OBJ_TO_BONE[objIdx] : BONE.TORSO;
      const isEye = (objIdx === 39);
      const isTail = (objIdx === 37);

      const pArr = part.positions;
      const nArr = part.normals;
      const uArr = part.uvs;
      const iArr = part.indices;
      const baseV = vCount;
      const nVerts = pArr.length / 3;

      for (let i = 0; i < nVerts; i++) {
        // Recover exact raw model coordinates -> scale to canonical game world height!
        const rx = pArr[i * 3]     + off[0];
        const ry = pArr[i * 3 + 1] + off[1];
        const rz = pArr[i * 3 + 2] + off[2];
        const px = rx * S;
        const py = (ry - GROUND_Y_RAW) * S;
        const pz = rz * S;
        const nx = nArr[i * 3], ny = nArr[i * 3 + 1], nz = nArr[i * 3 + 2];
        const u = uArr[i * 2], v = uArr[i * 2 + 1];

        let j0 = boneId, j1 = 0, j2 = 0, w0 = 1.0, w1 = 0.0, w2 = 0.0;
        if (isTail) {
          // Smoothly blend tail vertices along -Z across PELVIS -> TAIL_1 -> TAIL_2
          const t = Math.max(0, Math.min(1, (-rz - 4.0) / 50.0));
          if (t < 0.45) {
            const k = t / 0.45;
            j0 = BONE.PELVIS; j1 = BONE.TAIL_1; j2 = BONE.TAIL_2;
            w0 = 1.0 - k; w1 = k; w2 = 0.0;
          } else {
            const k = (t - 0.45) / 0.55;
            j0 = BONE.TAIL_1; j1 = BONE.TAIL_2; j2 = BONE.PELVIS;
            w0 = 1.0 - k; w1 = k; w2 = 0.0;
          }
        }
        pushVert(px, py, pz, nx, ny, nz, isEye ? 1.0 : 0.0, 0.0, 0.0, u, v, j0, j1, j2, w0, w1, w2);
      }
      for (let i = 0; i < iArr.length; i++) {
        idxList.push(baseV + iArr[i]);
      }
    }

    // Add Procedural Chest Absolute Zero Cryo Core Prism (bound to BONE.CHEST_CORE, matId = 2.0)
    const addCoreOcta = (cx, cy, cz, rx, ry, rz) => {
      const pts = [
        [cx, cy + ry, cz], [cx, cy - ry, cz],
        [cx + rx, cy, cz], [cx - rx, cy, cz],
        [cx, cy, cz + rz], [cx, cy, cz - rz]
      ];
      const faces = [
        [0, 4, 2], [0, 2, 5], [0, 5, 3], [0, 3, 4],
        [1, 2, 4], [1, 5, 2], [1, 3, 5], [1, 4, 3]
      ];
      for (const f of faces) {
        const a = pts[f[0]], b = pts[f[1]], c = pts[f[2]];
        const ab = [b[0]-a[0], b[1]-a[1], b[2]-a[2]];
        const ac = [c[0]-a[0], c[1]-a[1], c[2]-a[2]];
        let nx = ab[1]*ac[2]-ab[2]*ac[1], ny = ab[2]*ac[0]-ab[0]*ac[2], nz = ab[0]*ac[1]-ab[1]*ac[0];
        const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        const i0 = pushVert(a[0], a[1], a[2], nx, ny, nz, 2.0, 1.0, 1.0, 0.5, 0.5, BONE.CHEST_CORE, 0, 0, 1, 0, 0);
        const i1 = pushVert(b[0], b[1], b[2], nx, ny, nz, 2.0, 1.0, 0.7, 0.5, 0.5, BONE.CHEST_CORE, 0, 0, 1, 0, 0);
        const i2 = pushVert(c[0], c[1], c[2], nx, ny, nz, 2.0, 1.0, 0.7, 0.5, 0.5, BONE.CHEST_CORE, 0, 0, 1, 0, 0);
        idxList.push(i0, i1, i2);
      }
    };
    const cc = REST_WORLD[BONE.CHEST_CORE];
    addCoreOcta(cc[0], cc[1], cc[2] + 0.04, 1.55 * S, 1.55 * S, 1.1 * S);

    // Add Procedural Wrist Laser Blades (bound to BONE.BLADE_L & BONE.BLADE_R, matId = 3.0)
    const addLaserBlade = (boneId, dirX) => {
      const origin = REST_WORLD[boneId];
      const len = 14.5 * S;
      const rad = 0.55 * S;
      const basePts = [
        [origin[0], origin[1] + rad, origin[2]],
        [origin[0], origin[1], origin[2] + rad],
        [origin[0], origin[1] - rad, origin[2]],
        [origin[0], origin[1], origin[2] - rad]
      ];
      const tip = [origin[0] + dirX * len, origin[1], origin[2]];
      for (let i = 0; i < 4; i++) {
        const p0 = basePts[i], p1 = basePts[(i + 1) % 4];
        const i0 = pushVert(p0[0], p0[1], p0[2], 0, 1, 0, 3.0, 1.0, 0.15, 0.5, 0.0, boneId, 0, 0, 1, 0, 0);
        const i1 = pushVert(p1[0], p1[1], p1[2], 0, 1, 0, 3.0, 1.0, 0.15, 0.5, 0.0, boneId, 0, 0, 1, 0, 0);
        const i2 = pushVert(tip[0], tip[1], tip[2], dirX, 0, 0, 3.0, 1.0, 1.0, 0.5, 1.0, boneId, 0, 0, 1, 0, 0);
        idxList.push(i0, i1, i2);
      }
    };
    addLaserBlade(BONE.BLADE_L, +1);
    addLaserBlade(BONE.BLADE_R, -1);

    return {
      positions: new Float32Array(posList),
      normals:   new Float32Array(nrmList),
      matData:   new Float32Array(matList),
      uvs:       new Float32Array(uvList),
      joints:    new Uint16Array(jntList),
      weights:   new Float32Array(wgtList),
      indices:   vCount > 65535 ? new Uint32Array(idxList) : new Uint16Array(idxList)
    };
  }

  // ==================== Matrix Math Helpers ====================
  function mat4Mul(out, a, b) {
    for (let c = 0; c < 4; c++) {
      const b0 = b[c*4], b1 = b[c*4+1], b2 = b[c*4+2], b3 = b[c*4+3];
      out[c*4]   = a[0]*b0 + a[4]*b1 + a[8]*b2  + a[12]*b3;
      out[c*4+1] = a[1]*b0 + a[5]*b1 + a[9]*b2  + a[13]*b3;
      out[c*4+2] = a[2]*b0 + a[6]*b1 + a[10]*b2 + a[14]*b3;
      out[c*4+3] = a[3]*b0 + a[7]*b1 + a[11]*b2 + a[15]*b3;
    }
  }
  function makeTRS(out, tx, ty, tz, rx, ry, rz, sx, sy, sz, orderYXZ) {
    const cx = Math.cos(rx), sxr = Math.sin(rx);
    const cy = Math.cos(ry), syr = Math.sin(ry);
    const cz = Math.cos(rz), szr = Math.sin(rz);
    let r00, r01, r02, r10, r11, r12, r20, r21, r22;
    if (orderYXZ) {
      // Three.js YXZ: R = Ry * Rx * Rz
      r00 = cy*cz + syr*sxr*szr; r01 = syr*sxr*cz - cy*szr; r02 = syr*cx;
      r10 = cx*szr;              r11 = cx*cz;               r12 = -sxr;
      r20 = cy*sxr*szr - syr*cz; r21 = syr*szr + cy*sxr*cz; r22 = cy*cx;
    } else {
      // Standard XYZ: R = Rx * Ry * Rz
      r00 = cy*cz;                      r01 = -cy*szr;                     r02 = syr;
      r10 = sxr*syr*cz + cx*szr;        r11 = cx*cz - sxr*syr*szr;         r12 = -sxr*cy;
      r20 = sxr*szr - cx*syr*cz;        r21 = cx*syr*szr + sxr*cz;         r22 = cx*cy;
    }
    out[0] = r00*sx; out[1] = r10*sx; out[2]  = r20*sx; out[3]  = 0;
    out[4] = r01*sy; out[5] = r11*sy; out[6]  = r21*sy; out[7]  = 0;
    out[8] = r02*sz; out[9] = r12*sz; out[10] = r22*sz; out[11] = 0;
    out[12] = tx;    out[13] = ty;    out[14] = tz;     out[15] = 1;
  }
  function xformPt(m, x, y, z) {
    return [
      m[0]*x + m[4]*y + m[8]*z + m[12],
      m[1]*x + m[5]*y + m[9]*z + m[13],
      m[2]*x + m[6]*y + m[10]*z + m[14]
    ];
  }
  function mechStep(u) {
    const c = Math.max(0, Math.min(1, u));
    return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
  }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function norm3(v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0]/l, v[1]/l, v[2]/l];
  }

  // ==================== Kiryu Full-Body Hydraulic Combat Animator ====================
  class KiryuAnimator {
    constructor(skeleton) {
      this.skeleton = skeleton || buildKiryuSkeleton();
      this.worldScale = 1.0;
      this.skinMatrices = new Float32Array(NUM_BONES * 16);
      this.worldMats = Array.from({ length: NUM_BONES }, () => new Float32Array(16));
      this.localMats = Array.from({ length: NUM_BONES }, () => new Float32Array(16));
      this.rootMat = new Float32Array(16);

      this.pos = [0, 0, 0];
      this.vel = [0, 0, 0];
      this.yaw = 0;
      this.groundY = 0;
      this.time = 0;
      this.walkPhase = 0;
      this.walkBlend = 0;
      this.moveSpeed = 0;
      this.lastWalkStep = -1;
      this.stompImpulse = 0;
      this.stompSide = 1;
      this.coreSpin = 0;

      // Balanced 2002 MFS-3 Skill States (LMB: Laser Blades, RMB: Short-CD Wrist Railgun, E: Oral Lightning Maser, Q: Homing Rockets, Space: 2.8s Thruster Hover, F: Abs Zero)
      this.slash = { active: false, timer: 0, duration: 1.95, cooldown: 1.2, cooldownLeft: 0, hit1: false, hit2: false, hit3: false };
      this.railgun = {
        active: false, timer: 0, duration: 0.92, cooldown: 2.0, cooldownLeft: 0, shotsFired: 0
      };
      this.oralMaser = {
        state: 'idle', timer: 0, chargeDur: 0.18, fireDur: 1.35, coolDur: 0.25,
        cooldown: 6.8, cooldownLeft: 0, beamPower: 0, _shockInterrupted: false,
        muzzleWorldPos: [0, 3.5, 0.7], beamDirWorld: [0, 0, 1]
      };
      this.rockets = {
        active: false, timer: 0, duration: 1.48, cooldown: 9.5, cooldownLeft: 0, shotsFired: 0
      };
      this.jump = {
        state: 'idle', timer: 0, coilDur: 0.08, airborne: false,
        velY: 0, velFwd: 0, dirX: 0, dirZ: 1, cooldown: 1.65, cooldownLeft: 0, landTimer: 0
      };
      this.thruster = {
        fuel: 2.8, maxFuel: 2.8, active: false, regenDelay: 0, takeoffTimer: 0,
        nozzleL: [0, 2.5, -0.5], nozzleR: [0, 2.5, -0.5], nozzleDir: [0, -0.7, -0.7]
      };
      this.dash = {
        active: false, timer: 0, duration: 0.34, cooldown: 2.5, cooldownLeft: 0, dirX: 0, dirZ: 1
      };
      this.absZero = {
        active: false, timer: 0, duration: 2.15, chargeDur: 0.74, fireEnd: 1.72,
        cooldown: 16.0, cooldownLeft: 0, ultEnergy: 10, maxUltEnergy: 100, cost: 60,
        hitApplied: false, muzzleWorldPos: [0, 2.7, 0.6], beamDirWorld: [0, 0, 1],
        firingPower: 0, chargePower: 0
      };
      this.roar = { active: false, timer: 0, duration: 1.4 };
      this.flinch = { active: false, timer: 0, duration: 0.32, intensity: 0 };
      this.down = { active: false, timer: 0, duration: 2.25, fatal: false, fallSign: 1, impactDone: false };
      this.freeze = { active: false, timer: 0, duration: 0, dmgAccum: 0, isAbsoluteZero: false, immuneTimer: 0 };
      this.gravityLift = { active: false, timer: 0, duration: 0, vy: 0 };
      this.gravitySusp = { active: false, timer: 0, duration: 0 };
      this.gravBlend = 0;
      this.launchVel = [0, 0, 0];

      this.headWorldPos = [0, 3.6, 0.4];
      this.chestWorldPos = [0, 2.7, 0.5];
      this.lastCombatEvents = {
        slashHits: [], slashRibbons: [], railShots: [], rocketShots: [],
        jumpSlams: [], absZeroBeam: null, stomps: []
      };

      this.update(0.016, { groundY: 0, waterDepth: 0 }, []);
    }

    reset(x = 0, z = 0, yaw = 0) {
      this.pos = [x, 0, z];
      this.vel = [0, 0, 0];
      this.yaw = yaw;
      this.groundY = 0;
      this.walkBlend = 0;
      this.moveSpeed = 0;
      this.slash.active = false; this.slash.cooldownLeft = 0;
      this.oralMaser.state = 'idle'; this.oralMaser.cooldownLeft = 0; this.oralMaser.beamPower = 0;
      this.railgun.active = false; this.railgun.cooldownLeft = 0;
      this.rockets.active = false; this.rockets.cooldownLeft = 0;
      this.jump.state = 'idle'; this.jump.airborne = false; this.jump.cooldownLeft = 0; this.jump.landTimer = 0;
      this.thruster.fuel = this.thruster.maxFuel; this.thruster.active = false; this.thruster.regenDelay = 0; this.thruster.takeoffTimer = 0;
      this.dash.active = false; this.dash.cooldownLeft = 0;
      this.absZero.active = false; this.absZero.cooldownLeft = 0; this.absZero.ultEnergy = 10; this.absZero.firingPower = 0; this.absZero.chargePower = 0;
      this.roar.active = false;
      this.flinch.active = false;
      this.down.active = false; this.down.fatal = false;
      this.freeze.active = false; this.freeze.dmgAccum = 0; this.freeze.isAbsoluteZero = false; this.freeze.immuneTimer = 0;
      this.gravityLift.active = false; this.gravitySusp.active = false;
      this.launchVel = [0, 0, 0];
    }

    revive() {
      this.reset(this.pos[0], this.pos[2], this.yaw);
    }

    addUltEnergy(amount) {
      this.absZero.ultEnergy = clamp(this.absZero.ultEnergy + amount, 0, this.absZero.maxUltEnergy);
    }

    isBusyAction() {
      return this.slash.active || this.railgun.active || this.rockets.active || this.absZero.active ||
             this.oralMaser.state === 'charging' || this.oralMaser.state === 'firing' ||
             this.down.active || this.freeze.active;
    }

    triggerRoar() {
      if (this.down.active || this.freeze.active) return false;
      this.roar.active = true; this.roar.timer = 0;
      return true;
    }

    triggerSlash() {
      if (this.isBusyAction() || this.slash.cooldownLeft > 0) return false;
      this.slash.active = true; this.slash.timer = 0;
      this.slash.hit1 = false; this.slash.hit2 = false; this.slash.hit3 = false;
      this.slash.cooldownLeft = this.slash.cooldown;
      return true;
    }

    triggerOralMaser() {
      if (this.down.active || this.freeze.active || this.absZero.active || this.slash.active || this.railgun.active || this.rockets.active) return false;
      if (this.oralMaser.state !== 'idle' || this.oralMaser.cooldownLeft > 0) return false;
      this.oralMaser.state = 'charging'; this.oralMaser.timer = 0; this.oralMaser._shockInterrupted = false;
      return true;
    }

    triggerRailgun() {
      if (this.isBusyAction() || this.railgun.cooldownLeft > 0) return false;
      this.railgun.active = true; this.railgun.timer = 0; this.railgun.shotsFired = 0;
      this.railgun.cooldownLeft = this.railgun.cooldown;
      return true;
    }

    triggerRockets() {
      if (this.isBusyAction() || this.rockets.cooldownLeft > 0) return false;
      this.rockets.active = true; this.rockets.timer = 0; this.rockets.shotsFired = 0;
      this.rockets.cooldownLeft = this.rockets.cooldown;
      return true;
    }

    triggerJump(dirX, dirZ) {
      if (this.down.active || this.freeze.active || this.absZero.active) return false;
      if (this.jump.state !== 'idle' || this.jump.cooldownLeft > 0 || this.thruster.fuel < 0.30) return false;
      // Allow crisp reactive thruster-leap cancel out of standard attack recovery
      this.slash.active = false;
      this.railgun.active = false;
      this.rockets.active = false;
      const l = Math.hypot(dirX || 0, dirZ || 0);
      this.jump.dirX = l > 0.01 ? dirX / l : Math.sin(this.yaw);
      this.jump.dirZ = l > 0.01 ? dirZ / l : Math.cos(this.yaw);
      if (l > 0.01) this.yaw = Math.atan2(this.jump.dirX, this.jump.dirZ);
      this.jump.state = 'coil'; this.jump.timer = 0;
      this.jump.cooldownLeft = this.jump.cooldown;
      return true;
    }

    triggerThrusterDash(dirX, dirZ) {
      if (this.down.active || this.freeze.active || this.absZero.active) return false;
      if (this.dash.active || this.dash.cooldownLeft > 0 || this.thruster.fuel < 0.85) return false;
      // Cancel initial jump coil/small hop if double-tap happened right after first tap
      if (this.jump.state === 'coil') { this.jump.state = 'idle'; this.jump.timer = 0; }
      const l = Math.hypot(dirX || 0, dirZ || 0);
      this.dash.dirX = l > 0.01 ? dirX / l : Math.sin(this.yaw);
      this.dash.dirZ = l > 0.01 ? dirZ / l : Math.cos(this.yaw);
      this.yaw = Math.atan2(this.dash.dirX, this.dash.dirZ);
      this.dash.active = true;
      this.dash.timer = 0;
      this.dash.cooldownLeft = this.dash.cooldown;
      this.thruster.fuel = Math.max(0, this.thruster.fuel - 0.95);
      this.thruster.regenDelay = 0.60;
      this.thruster.takeoffTimer = 0.36;
      this.thruster.active = true;
      return true;
    }

    triggerAbsZero(forceAllow) {
      if (this.down.active || this.freeze.active || this.absZero.active) return false;
      if (!forceAllow && (this.absZero.cooldownLeft > 0 || this.absZero.ultEnergy < this.absZero.cost)) return false;
      // Interrupt other light skills cleanly
      this.slash.active = false; this.railgun.active = false; this.rockets.active = false;
      if (this.oralMaser.state !== 'idle') { this.oralMaser.state = 'idle'; this.oralMaser.beamPower = 0; }
      this.absZero.active = true; this.absZero.timer = 0; this.absZero.hitApplied = false;
      if (!forceAllow) {
        this.absZero.ultEnergy = Math.max(0, this.absZero.ultEnergy - this.absZero.cost);
        this.absZero.cooldownLeft = this.absZero.cooldown;
      }
      return true;
    }

    triggerFlinch(intensity = 0.6) {
      if (this.down.active || this.freeze.active) return;
      // Balance valve: Absolute Zero 0.74s charge window has NO super-armor — heavy hits can interrupt it!
      if (this.absZero.active && this.absZero.timer < this.absZero.chargeDur && intensity >= 0.72) {
        this.absZero.active = false;
        this.absZero.chargePower = 0;
        this.absZero.firingPower = 0;
      }
      this.flinch.active = true; this.flinch.timer = 0; this.flinch.intensity = Math.min(1.0, intensity);
    }

    triggerKnockdown(fatal = false) {
      this.slash.active = false; this.railgun.active = false; this.rockets.active = false;
      this.absZero.active = false; this.absZero.firingPower = 0; this.absZero.chargePower = 0;
      this.oralMaser.state = 'idle'; this.oralMaser.beamPower = 0;
      this.down.active = true; this.down.timer = 0; this.down.fatal = !!fatal;
      this.down.fallSign = (Math.random() < 0.5) ? 1 : -1;
      this.down.impactDone = false;
    }

    triggerFreeze(duration = 2.2) {
      if (this.down.active && this.down.fatal) return false;
      if (this.freeze.active || this.freeze.immuneTimer > 0) return false;
      this.slash.active = false; this.railgun.active = false; this.rockets.active = false;
      this.absZero.active = false; this.absZero.firingPower = 0; this.absZero.chargePower = 0;
      this.oralMaser.state = 'idle'; this.oralMaser.beamPower = 0;
      this.freeze.active = true; this.freeze.timer = 0; this.freeze.duration = duration; this.freeze.dmgAccum = 0;
      return true;
    }

    breakFreeze() {
      this.freeze.active = false; this.freeze.timer = 0; this.freeze.dmgAccum = 0; this.freeze.isAbsoluteZero = false;
      this.freeze.immuneTimer = 5.0;
    }

    triggerGravityLift(duration = 1.6) {
      if (this.down.active && this.down.fatal) return;
      this.gravityLift.active = true; this.gravityLift.timer = 0; this.gravityLift.duration = duration; this.gravityLift.vy = 4.6;
    }
    triggerGravitySuspension(duration = 1.2) {
      this.gravitySusp.active = true; this.gravitySusp.timer = 0; this.gravitySusp.duration = duration;
    }
    applyLaunch(vx, vy, vz) {
      this.launchVel[0] = vx; this.launchVel[1] = vy; this.launchVel[2] = vz;
    }
    applyLaunchImpulse(vx, vz, liftY = 0) {
      this.launchVel[0] += vx; this.launchVel[2] += vz;
      if (liftY > 0) this.launchVel[1] = Math.max(this.launchVel[1], liftY * 5.0);
    }

    update(dt, input, buildings) {
      dt = Math.min(0.05, Math.max(0.0001, dt || 0.016));
      input = input || {};
      this.time += dt;
      this.groundY = input.groundY || 0;

      const ev = { slashHits: [], slashRibbons: [], railShots: [], rocketShots: [], jumpSlams: [], absZeroBeam: null, stomps: [] };
      this.lastCombatEvents = ev;

      // Cooldowns
      if (this.slash.cooldownLeft > 0) this.slash.cooldownLeft = Math.max(0, this.slash.cooldownLeft - dt);
      if (this.oralMaser.cooldownLeft > 0) this.oralMaser.cooldownLeft = Math.max(0, this.oralMaser.cooldownLeft - dt);
      if (this.railgun.cooldownLeft > 0) this.railgun.cooldownLeft = Math.max(0, this.railgun.cooldownLeft - dt);
      if (this.rockets.cooldownLeft > 0) this.rockets.cooldownLeft = Math.max(0, this.rockets.cooldownLeft - dt);
      if (this.jump.cooldownLeft > 0) this.jump.cooldownLeft = Math.max(0, this.jump.cooldownLeft - dt);
      if (this.dash.cooldownLeft > 0) this.dash.cooldownLeft = Math.max(0, this.dash.cooldownLeft - dt);
      if (this.absZero.cooldownLeft > 0) this.absZero.cooldownLeft = Math.max(0, this.absZero.cooldownLeft - dt);
      if (this.jump.landTimer > 0) this.jump.landTimer = Math.max(0, this.jump.landTimer - dt);

      // Freeze / Down / Flinch / Roar timers
      if (this.freeze.immuneTimer > 0) this.freeze.immuneTimer = Math.max(0, this.freeze.immuneTimer - dt);
      if (this.freeze.active) {
        this.freeze.timer += dt;
        if (this.freeze.timer >= this.freeze.duration) this.breakFreeze();
      }
      if (this.down.active) {
        this.down.timer += dt;
        if (!this.down.fatal && this.down.timer >= this.down.duration) {
          this.down.active = false;
        }
      }
      if (this.flinch.active) {
        this.flinch.timer += dt;
        if (this.flinch.timer >= this.flinch.duration) this.flinch.active = false;
      }
      if (this.roar.active) {
        this.roar.timer += dt;
        if (this.roar.timer >= this.roar.duration) this.roar.active = false;
      }

      // Gravity Lift / Launch Velocity Integration
      if (this.gravityLift.active) {
        this.gravityLift.timer += dt;
        this.pos[1] += this.gravityLift.vy * dt;
        this.gravityLift.vy -= 5.2 * dt;
        if (this.gravityLift.timer >= this.gravityLift.duration) this.gravityLift.active = false;
      }
      if (this.gravitySusp.active) {
        this.gravitySusp.timer += dt;
        if (this.gravitySusp.timer >= this.gravitySusp.duration) this.gravitySusp.active = false;
      }
      if (Math.hypot(this.launchVel[0], this.launchVel[1], this.launchVel[2]) > 0.02) {
        this.pos[0] += this.launchVel[0] * dt;
        this.pos[1] += this.launchVel[1] * dt;
        this.pos[2] += this.launchVel[2] * dt;
        this.launchVel[0] *= Math.max(0, 1 - dt * 5.0);
        this.launchVel[2] *= Math.max(0, 1 - dt * 5.0);
        if (this.pos[1] > this.groundY) this.launchVel[1] -= 18.0 * dt;
        else { this.pos[1] = this.groundY; this.launchVel[1] = 0; }
      }

      // Locomotion & Movement (Balanced base moveSpeed = 3.15 with responsive strafing!)
      const locked = this.down.active || this.freeze.active || this.absZero.active;
      const waterSlow = (input.waterDepth || 0) > 0.25 ? 0.80 : 1.0;
      const webMult = input.slowMult !== undefined ? input.slowMult : 1.0;
      let moveMult = 1.0;
      if (this.railgun.active) moveMult = 0.55;
      else if (this.oralMaser.state === 'firing') moveMult = 0.45;
      else if (this.rockets.active) moveMult = 0.58;
      else if (this.slash.active) moveMult = 0.50;
      else if (this.jump.state === 'coil') moveMult = 0.30;

      const maxMoveSpeed = (locked ? 0 : 3.15) * moveMult * waterSlow * webMult;
      let vx = 0, vz = 0;
      const hasWorldMove = input.worldMoveX !== undefined && input.worldMoveZ !== undefined &&
                           (Math.abs(input.worldMoveX) > 0.01 || Math.abs(input.worldMoveZ) > 0.01);
      if (!locked && !input.demoWalk) {
        if (hasWorldMove) {
          const ml = Math.hypot(input.worldMoveX, input.worldMoveZ) || 1;
          const mx = input.worldMoveX / Math.max(1, ml), mz = input.worldMoveZ / Math.max(1, ml);
          vx = mx * maxMoveSpeed;
          vz = mz * maxMoveSpeed;
          if (!this.oralMaser.beamPower && !this.railgun.active && !this.absZero.active) {
            const targetYaw = Math.atan2(mx, mz);
            const rawDy = targetYaw - this.yaw;
            const dy = Number.isFinite(rawDy) ? Math.atan2(Math.sin(rawDy), Math.cos(rawDy)) : 0;
            this.yaw += dy * Math.min(1, dt * 8.5);
          }
        } else if (Math.abs(input.forward || 0) > 0.01) {
          const f = input.forward;
          vx = Math.sin(this.yaw) * f * maxMoveSpeed;
          vz = Math.cos(this.yaw) * f * maxMoveSpeed;
        }
        if (input.turn) this.yaw += input.turn * dt * 2.2;
      }
      if (input.aimYaw !== undefined && (this.oralMaser.state !== 'idle' || this.railgun.active || this.rockets.active || this.absZero.active || this.slash.active)) {
        const rawDy = input.aimYaw - this.yaw;
        const dy = Number.isFinite(rawDy) ? Math.atan2(Math.sin(rawDy), Math.cos(rawDy)) : 0;
        this.yaw += dy * Math.min(1, dt * 10.0);
      }

      // Thruster Hover Physics (Every jump ignites backpack thrusters; Space Hold = 2.8s Hover; Release = Instant Heavy Drop with NO slow-fall!)
      this.thruster.active = false;
      if (this.thruster.takeoffTimer > 0) this.thruster.takeoffTimer = Math.max(0, this.thruster.takeoffTimer - dt);
      if (this.jump.state === 'coil') {
        this.jump.timer += dt;
        if (this.jump.timer >= this.jump.coilDur) {
          this.jump.state = 'air';
          this.jump.airborne = true;
          this.jump.velY = 8.4;
          this.jump.velFwd = 12.6;
          this.thruster.fuel = Math.max(0, this.thruster.fuel - 0.30);
          this.thruster.regenDelay = 0.50;
          this.thruster.takeoffTimer = 0.38;
          this.thruster.active = true;
        }
      } else if (this.jump.state === 'air') {
        if (input.hoverHeld && this.thruster.fuel > 0.02 && !this.down.active && !this.freeze.active) {
          this.thruster.active = true;
          this.thruster.fuel = Math.max(0, this.thruster.fuel - dt);
          this.thruster.regenDelay = 0.50;
          // Smooth thruster hover / gentle climb (2.8s total fuel)
          const targetVy = (this.pos[1] - this.groundY < 5.8) ? 1.45 : 0.0;
          this.jump.velY += (targetVy - this.jump.velY) * Math.min(1, dt * 8.5);
          if (hasWorldMove) {
            const ml = Math.hypot(input.worldMoveX, input.worldMoveZ) || 1;
            vx = (input.worldMoveX / Math.max(1, ml)) * 4.10;
            vz = (input.worldMoveZ / Math.max(1, ml)) * 4.10;
          }
        } else {
          // Thrusters off -> ZERO slow-fall deceleration! Heavy 36,000-ton drop!
          if (this.thruster.takeoffTimer > 0) this.thruster.active = true;
          this.jump.velY -= 22.5 * dt;
        }
        this.pos[1] += this.jump.velY * dt;
        vx += this.jump.dirX * this.jump.velFwd;
        vz += this.jump.dirZ * this.jump.velFwd;
        this.jump.velFwd *= Math.max(0, 1 - dt * 2.5);
        if (this.pos[1] <= this.groundY && this.jump.velY <= 0) {
          this.pos[1] = this.groundY;
          this.jump.state = 'idle';
          this.jump.airborne = false;
          this.thruster.active = false;
          this.jump.landTimer = 0.34;
          ev.jumpSlams.push({ pos: [this.pos[0], this.groundY, this.pos[2]], radius: 4.4, dmg: 28, stagger: 26 });
          ev.stomps.push({ pos: [this.pos[0], this.groundY, this.pos[2]], heavy: true });
        }
      } else {
        if (this.thruster.regenDelay > 0) this.thruster.regenDelay = Math.max(0, this.thruster.regenDelay - dt);
        else this.thruster.fuel = Math.min(this.thruster.maxFuel, this.thruster.fuel + dt * 0.85);
        if (!this.gravityLift.active && !this.gravitySusp.active && this.launchVel[1] <= 0) {
          this.pos[1] += (this.groundY - this.pos[1]) * Math.min(1, dt * 16.0);
        }
      }

      // Double-Tap Space Forward Thruster Dash (Pure horizontal jet boost — NO damage reduction / NO invulnerability!)
      if (this.dash.active) {
        this.dash.timer += dt;
        if (this.dash.timer < this.dash.duration) {
          this.thruster.active = true;
          const u = this.dash.timer / this.dash.duration;
          const dashSpd = 18.5 * Math.pow(1.0 - u * 0.65, 0.85);
          vx = this.dash.dirX * dashSpd;
          vz = this.dash.dirZ * dashSpd;
          if (this.jump.state === 'air') this.jump.velY = Math.max(this.jump.velY, -1.5);
        } else {
          this.dash.active = false;
        }
      }

      // Heavy Grounded Slash Step-In Burst (Brace -> Explosive Hydraulic Step -> Hard Foot-Plant Anchor!)
      if (this.slash.active) {
        const tS = this.slash.timer;
        let lunge = 0;
        if (tS > 0.17 && tS < 0.33) {
          const u = (tS - 0.17) / 0.16;
          lunge = Math.sin(u * Math.PI) * 7.4;
        } else if (tS > 0.75 && tS < 0.91) {
          const u = (tS - 0.75) / 0.16;
          lunge = Math.sin(u * Math.PI) * 8.0;
        } else if (tS > 1.40 && tS < 1.58) {
          const u = (tS - 1.40) / 0.18;
          lunge = Math.sin(u * Math.PI) * 11.8;
        }
        vx = vx * 0.25 + Math.sin(this.yaw) * lunge;
        vz = vz * 0.25 + Math.cos(this.yaw) * lunge;
      }

      // Stride-Synced Propulsion & Exact Distance-Synced Foot Plant (Eliminates Ice-Skating!)
      const rawSpd = input.demoWalk ? 2.4 : Math.hypot(vx, vz);
      const isNormalWalk = (!this.jump.airborne && !this.down.active && !this.freeze.active && !this.slash.active && rawSpd > 0.25);
      if (isNormalWalk && !input.demoWalk) {
        const strideMod = 0.72 + 0.46 * Math.pow(Math.abs(Math.sin(this.walkPhase)), 0.85);
        vx *= strideMod;
        vz *= strideMod;
      }

      // Apply XZ movement + Arena & Building Collision (Trees are crushed & toppled instead of blocking!)
      const prevPosX = this.pos[0], prevPosZ = this.pos[2];
      let resolvedX = clamp(this.pos[0] + vx * dt, -36, 36);
      let resolvedZ = clamp(this.pos[2] + vz * dt, -36, 36);
      const bodyRadius = 1.15;
      if (buildings && buildings.length) {
        for (let i = 0; i < buildings.length; i++) {
          const ob = buildings[i];
          if (!ob || ob.destroyed || ob.passThrough) continue;
          if (ob.kind !== 'tree' && this.pos[1] > (ob.topY || ob.h || 6) - 0.3) continue;
          const dx = resolvedX - ob.x, dz = resolvedZ - ob.z;
          const hx = (ob.halfX || 1.2) + bodyRadius, hz = (ob.halfZ || 1.2) + bodyRadius;
          if (Math.abs(dx) < hx && Math.abs(dz) < hz) {
            if (ob.kind === 'tree') {
              if (ob.destructible) ob.crushHit = (ob.crushHit || 0) + dt * 240;
              continue;
            }
            if (ob.destructible && (this.jump.airborne || this.slash.active || rawSpd > 1.8)) {
              ob.crushHit = (ob.crushHit || 0) + dt * (this.slash.active ? 115 : 60);
            }
            const ox = hx - Math.abs(dx), oz = hz - Math.abs(dz);
            if (ox < oz) resolvedX = ob.x + (dx >= 0 ? hx : -hx);
            else resolvedZ = ob.z + (dz >= 0 ? hz : -hz);
          }
        }
      }
      this.pos[0] = resolvedX;
      this.pos[2] = resolvedZ;

      const actualMovedDist = input.demoWalk ? (2.4 * dt) : Math.hypot(resolvedX - prevPosX, resolvedZ - prevPosZ);
      const spd = input.demoWalk ? 2.4 : (actualMovedDist / dt);
      this.moveSpeed = spd;
      const wantWalk = (!this.jump.airborne && !this.down.active && !this.freeze.active && !this.slash.active && spd > 0.25) ? Math.min(1, spd / 2.0) : 0;
      this.walkBlend += (wantWalk - this.walkBlend) * Math.min(1, dt * 10.0);
      this.stompImpulse = Math.max(0, this.stompImpulse - dt * 5.2);
      if (this.walkBlend > 0.04) {
        // Exact 1:1 Ground-Distance Synced Cadence (2.15m per full 2-step cycle -> ZERO foot sliding!)
        const cycleDist = 2.15;
        this.walkPhase += (actualMovedDist / cycleDist) * Math.PI * 2.0;
        const stepIdx = Math.floor((this.walkPhase + Math.PI * 0.5) / Math.PI);
        if (stepIdx !== this.lastWalkStep) {
          this.lastWalkStep = stepIdx;
          this.stompImpulse = 1.0;
          this.stompSide = (stepIdx % 2 === 0) ? 1 : -1;
          const footBone = (this.stompSide > 0) ? BONE.ANKLE_L : BONE.ANKLE_R;
          const fp = xformPt(this.worldMats[footBone], 0, -0.22, 0.08);
          ev.stomps.push({ pos: [fp[0], this.groundY, fp[2]], heavy: false, intensity: 0.92 });
        }
      }

      // ==================== Compute Full-Body Joint Pose ====================
      const t = this.time;
      let pelX = 0, pelY = 0, pelZ = 0;
      let pelPitch = 0.03, pelYaw = 0, pelRoll = 0;
      let waistYaw = 0, waistPitch = 0.02;
      let torsoPitch = Math.sin(t * 2.2) * 0.02, torsoYaw = 0, torsoRoll = 0;
      let neckPitch = -0.02, headPitch = Math.sin(t * 1.6) * 0.02, headYaw = 0;
      let jawOpen = 0.04 + Math.sin(t * 2.0) * 0.02;
      let hatchOpen = 0;
      let backpackPitch = 0;

      // Arms (YXZ order matching preview-kiryu.html)
      let shLX = 0.14, shLY = 0.10, shLZ = -0.66, elLY = -0.82;
      let shRX = 0.14, shRY = -0.10, shRZ = +0.66, elRY = +0.82;

      // Legs (Hip -> Knee -> Ankle ground-planted squat solver)
      let legBendL = 0.16, strideL = -0.04, splayL = 0.06, footExtraL = 0;
      let legBendR = 0.16, strideR = +0.04, splayR = -0.06, footExtraR = 0;
      let bladeScaleL = 0, bladeScaleR = 0;
      let tailSwayAmp = 1.0;

      // 1) Symmetric Heavy Mech Walk Cycle (Zero Limp — Equal L/R 180° Phase + Double-Frequency Stomp Cushion!)
      if (this.walkBlend > 0.02 && !this.slash.active && !this.absZero.active) {
        const wb = this.walkBlend;
        const w = this.walkPhase;
        const sL = Math.sin(w), sR = Math.sin(w + Math.PI);
        const liftL = Math.pow(Math.max(0, Math.cos(w)), 1.15);
        const liftR = Math.pow(Math.max(0, Math.cos(w + Math.PI)), 1.15);
        // Symmetric double-frequency foot-plant cushion (peaks identically at both Left & Right heel strikes!)
        const plantPulse = Math.pow(Math.abs(Math.sin(w)), 2.2);
        pelY += (-0.08 - 0.11 * plantPulse) * wb;
        pelX += Math.cos(w) * 0.10 * wb;
        pelRoll += -Math.cos(w) * 0.068 * wb;
        pelYaw += Math.sin(w) * 0.085 * wb;
        waistYaw += -Math.sin(w) * 0.11 * wb;
        torsoPitch += (0.08 + 0.05 * plantPulse) * wb;
        torsoRoll += Math.cos(w) * 0.038 * wb;
        backpackPitch += 0.045 * plantPulse * wb;
        headPitch += 0.032 * plantPulse * wb;
        legBendL += (liftL * 0.54 + 0.12 * plantPulse) * wb;
        strideL  += -sL * 0.50 * wb;
        footExtraL += liftL * 0.30 * wb;
        legBendR += (liftR * 0.54 + 0.12 * plantPulse) * wb;
        strideR  += -sR * 0.50 * wb;
        footExtraR += liftR * 0.30 * wb;
        shLY += -sL * 0.28 * wb; shRY += sR * 0.28 * wb;
        tailSwayAmp = 1.0 + 0.85 * wb;
      }

      // 2) Roar overlay
      if (this.roar.active) {
        const p = Math.sin(Math.min(1, this.roar.timer / this.roar.duration) * Math.PI);
        torsoPitch -= 0.14 * p; neckPitch -= 0.15 * p; jawOpen = 0.46 * p;
        shLZ -= 0.18 * p; shRZ += 0.18 * p;
      }

      // 3) Jump coil / airborne / landing squash
      if (this.jump.state === 'coil') {
        const c = mechStep(this.jump.timer / this.jump.coilDur);
        pelY -= 0.34 * c; torsoPitch += 0.26 * c;
        legBendL = legBendR = 0.16 + 0.68 * c;
      } else if (this.jump.airborne) {
        torsoPitch += 0.24;
        legBendL = 0.50; strideL = +0.30; footExtraL = 0.32;
        legBendR = 0.62; strideR = -0.18; footExtraR = 0.32;
        shLZ = -0.45; shLY = -0.35; shRZ = +0.45; shRY = +0.35;
      } else if (this.jump.landTimer > 0) {
        const sq = Math.sin((this.jump.landTimer / 0.34) * Math.PI);
        pelY -= 0.30 * sq; torsoPitch += 0.20 * sq;
        legBendL = legBendR = 0.16 + 0.60 * sq;
      }

      // 3b) Double-Tap Forward Thruster Dash Pose (Sleek Low Jet-Boost Forward Lean!)
      if (this.dash.active) {
        const dp = Math.sin(Math.min(1, this.dash.timer / this.dash.duration) * Math.PI);
        pelY -= 0.16 * dp;
        torsoPitch += 0.34 * dp;
        neckPitch -= 0.18 * dp;
        backpackPitch -= 0.16 * dp;
        legBendL = 0.42 + 0.24 * dp; strideL = +0.36 * dp; footExtraL = 0.28 * dp;
        legBendR = 0.56 + 0.18 * dp; strideR = -0.24 * dp; footExtraR = 0.32 * dp;
        shLZ = -0.52; shLY = -0.45 * dp; elLY = -0.55;
        shRZ = +0.52; shRY = +0.45 * dp; elRY = +0.55;
      }

      // 4) Left-Click: Full-Body 3-Hit Laser Blade Slash Combo
      if (this.slash.active) {
        this.slash.timer += dt;
        const e = this.slash.timer;
        const fwdX = Math.sin(this.yaw), fwdZ = Math.cos(this.yaw);
        if (e < this.slash.duration) {
          if (e < 0.60) {
            const u = e / 0.60;
            const snap = mechStep(clamp((u - 0.20) / 0.42, 0, 1));
            const wind = Math.sin(Math.min(1, u / 0.34) * Math.PI * 0.5) * (1 - snap);
            bladeScaleL = Math.min(1, u * 5);
            pelY -= 0.16 + 0.08 * snap;
            pelYaw = +0.26 * wind - 0.34 * snap;
            waistYaw = +0.34 * wind - 0.44 * snap;
            torsoPitch = 0.14 * snap; headYaw = -waistYaw * 0.55;
            legBendL = 0.32 + 0.26 * snap; strideL = -0.34 * snap;
            legBendR = 0.24 + 0.12 * snap; strideR = +0.32 * snap;
            shLZ = -0.35 - 0.18 * wind; shLY = +0.58 * wind - 0.92 * snap; elLY = -0.35 - 0.78 * snap;
            shRZ = +0.72; shRY = -0.25; elRY = +0.85;
            if (!this.slash.hit1 && u > 0.42) {
              this.slash.hit1 = true;
              this.stompImpulse = 0.85;
              ev.stomps.push({ pos: [this.pos[0] + fwdX * 0.6, this.groundY, this.pos[2] + fwdZ * 0.6], heavy: false, intensity: 0.90 });
              ev.slashHits.push({ pos: [this.pos[0] + fwdX * 2.5, this.pos[1] + 2.2, this.pos[2] + fwdZ * 2.5], radius: 3.1, dmg: 26, stagger: 16, shock: 0 });
              ev.slashRibbons.push({ pos: [this.pos[0] + fwdX * 0.5, this.pos[1] + 2.4, this.pos[2] + fwdZ * 0.5], yaw: this.yaw, tilt: 0.10, dirSign: -1, radius: 2.9, isFinisher: false });
            }
          } else if (e < 1.20) {
            const u = (e - 0.60) / 0.60;
            const snap = mechStep(clamp((u - 0.18) / 0.40, 0, 1));
            const wind = Math.sin(Math.min(1, u / 0.32) * Math.PI * 0.5) * (1 - snap);
            bladeScaleL = 1.0; bladeScaleR = 1.0;
            pelY -= 0.20 + 0.10 * snap;
            pelYaw = -0.30 * wind + 0.38 * snap;
            waistYaw = -0.40 * wind + 0.48 * snap;
            torsoPitch = -0.08 * wind + 0.20 * snap; headYaw = -waistYaw * 0.5;
            legBendR = 0.36 + 0.28 * snap; strideR = -0.38 * snap;
            legBendL = 0.25; strideL = +0.34 * snap;
            shRZ = +0.30 + 0.24 * snap; shRX = -0.18 * wind + 0.24 * snap; shRY = -0.58 * wind + 0.94 * snap; elRY = +0.35 + 0.78 * snap;
            shLZ = -0.78; shLY = +0.35; elLY = -0.65;
            if (!this.slash.hit2 && u > 0.42) {
              this.slash.hit2 = true;
              this.stompImpulse = 0.92;
              ev.stomps.push({ pos: [this.pos[0] + fwdX * 0.6, this.groundY, this.pos[2] + fwdZ * 0.6], heavy: false, intensity: 0.95 });
              ev.slashHits.push({ pos: [this.pos[0] + fwdX * 2.6, this.pos[1] + 2.2, this.pos[2] + fwdZ * 2.6], radius: 3.2, dmg: 30, stagger: 20, shock: 0 });
              ev.slashRibbons.push({ pos: [this.pos[0] + fwdX * 0.6, this.pos[1] + 2.35, this.pos[2] + fwdZ * 0.6], yaw: this.yaw, tilt: -0.16, dirSign: +1, radius: 3.0, isFinisher: false });
            }
          } else {
            const u = (e - 1.20) / 0.75;
            const crouch = Math.sin(Math.min(1, u / 0.28) * Math.PI);
            const thrust = mechStep(clamp((u - 0.22) / 0.26, 0, 1)) * (1 - mechStep(clamp((u - 0.68) / 0.32, 0, 1)));
            bladeScaleL = bladeScaleR = u < 0.72 ? 1.12 : Math.max(0, (0.88 - u) / 0.16);
            pelY -= crouch * 0.30 + thrust * 0.15;
            torsoPitch = 0.22 * crouch + 0.24 * thrust; jawOpen = 0.28 * thrust;
            legBendL = 0.16 + crouch * 0.58 + thrust * 0.42; strideL = -0.34 * thrust;
            legBendR = 0.16 + crouch * 0.58 + thrust * 0.28; strideR = +0.38 * thrust;
            shLZ = -0.58 + 0.32 * thrust; shLY = +0.52 * crouch - 0.92 * thrust; elLY = -0.38 - 0.72 * thrust;
            shRZ = +0.58 - 0.32 * thrust; shRY = -0.52 * crouch + 0.92 * thrust; elRY = +0.38 + 0.72 * thrust;
            if (!this.slash.hit3 && u > 0.36) {
              this.slash.hit3 = true;
              this.stompImpulse = 1.0;
              ev.stomps.push({ pos: [this.pos[0] + fwdX * 0.8, this.groundY, this.pos[2] + fwdZ * 0.8], heavy: true, intensity: 1.05 });
              ev.slashHits.push({ pos: [this.pos[0] + fwdX * 2.9, this.pos[1] + 2.2, this.pos[2] + fwdZ * 2.9], radius: 3.4, dmg: 44, stagger: 36, shock: 0.45 });
              ev.slashRibbons.push({ pos: [this.pos[0] + fwdX * 0.8, this.pos[1] + 2.35, this.pos[2] + fwdZ * 0.8], yaw: this.yaw, tilt: +0.18, dirSign: -1, radius: 3.15, isFinisher: true });
              ev.slashRibbons.push({ pos: [this.pos[0] + fwdX * 0.8, this.pos[1] + 2.35, this.pos[2] + fwdZ * 0.8], yaw: this.yaw, tilt: -0.18, dirSign: +1, radius: 3.15, isFinisher: true });
            }
          }
        } else {
          this.slash.active = false;
        }
      }

      // 5) Right-Click: 99-Type Oral Twin Lightning Maser
      if (this.oralMaser.state !== 'idle') {
        this.oralMaser.timer += dt;
        const st = this.oralMaser.state;
        let ramp = 0;
        if (st === 'charging') {
          ramp = mechStep(this.oralMaser.timer / this.oralMaser.chargeDur);
          this.oralMaser.beamPower = 0;
          if (this.oralMaser.timer >= this.oralMaser.chargeDur) {
            this.oralMaser.state = 'firing'; this.oralMaser.timer = 0;
          }
        } else if (st === 'firing') {
          ramp = 1.0;
          this.oralMaser.beamPower = 1.0;
          if (this.oralMaser.timer >= this.oralMaser.fireDur) {
            this.oralMaser.state = 'cooling'; this.oralMaser.timer = 0;
            this.oralMaser.cooldownLeft = this.oralMaser.cooldown;
          }
        } else if (st === 'cooling') {
          ramp = 1.0 - mechStep(this.oralMaser.timer / this.oralMaser.coolDur);
          this.oralMaser.beamPower = ramp * 0.3;
          if (this.oralMaser.timer >= this.oralMaser.coolDur) {
            this.oralMaser.state = 'idle'; this.oralMaser.beamPower = 0;
          }
        }
        pelY -= 0.16 * ramp;
        torsoPitch -= 0.10 * ramp; neckPitch -= 0.12 * ramp;
        headPitch -= 0.08 * ramp; jawOpen = 0.04 + 0.46 * ramp;
        legBendL += 0.32 * ramp; strideL -= 0.22 * ramp; splayL += 0.10 * ramp;
        legBendR += 0.28 * ramp; strideR += 0.22 * ramp; splayR -= 0.10 * ramp;
        shLZ -= 0.14 * ramp; shLY -= 0.20 * ramp; elLY = -0.58;
        shRZ += 0.14 * ramp; shRY += 0.20 * ramp; elRY = +0.58;
      } else {
        this.oralMaser.beamPower = 0;
      }

      // 6) RMB Skill: Type-0 Wrist Collinear Thin Focused Railgun Rapid-Fire (4 snappy volleys, 9 dmg each, short 2.2s CD!)
      let pendingRailShot = null;
      if (this.railgun.active) {
        this.railgun.timer += dt;
        const e = this.railgun.timer;
        if (e < this.railgun.duration) {
          const aim = mechStep(Math.min(1, e / 0.14)) * (1 - mechStep(clamp((e - 0.74) / 0.18, 0, 1)));
          const kL = (this.railgun.shotsFired % 2 === 1 && e > 0.13 && e < 0.74) ? Math.max(0, 1 - ((e - 0.14) % 0.17) * 8) : 0;
          const kR = (this.railgun.shotsFired % 2 === 0 && e > 0.13 && e < 0.74) ? Math.max(0, 1 - ((e - 0.14) % 0.17) * 8) : 0;
          pelY -= 0.14 * aim; waistYaw = (kL - kR) * 0.04; torsoPitch = 0.02 * aim;
          legBendL += 0.30 * aim; strideL -= 0.16 * aim; splayL += 0.12 * aim;
          legBendR += 0.30 * aim; strideR += 0.16 * aim; splayR -= 0.12 * aim;
          // Exact +0.06 horizontal compensation so wrist railguns sit DEAD LEVEL pointing +Z!
          shLZ = -0.66 * (1 - aim) + (+0.06) * aim; shLX = 0.14 * (1 - aim) + (-0.02 - 0.04 * kL) * aim; shLY = 0.10 * (1 - aim) + (-0.42) * aim; elLY = -0.82 * (1 - aim) + (-1.15 + 0.05 * kL) * aim;
          shRZ = +0.66 * (1 - aim) + (-0.06) * aim; shRX = 0.14 * (1 - aim) + (-0.02 - 0.04 * kR) * aim; shRY = -0.10 * (1 - aim) + (+0.42) * aim; elRY = +0.82 * (1 - aim) + (+1.15 - 0.05 * kR) * aim;

          const nextT = 0.14 + this.railgun.shotsFired * 0.17;
          if (this.railgun.shotsFired < 4 && e >= nextT) {
            pendingRailShot = { isLeft: (this.railgun.shotsFired % 2 === 0) };
            this.railgun.shotsFired++;
          }
        } else {
          this.railgun.active = false;
        }
      }

      // 7) Q Skill: Shoulder Twin Rocket Cannons (lifted -0.44 rad, 6 sleek rockets 3L+3R across ~1.15s!)
      let pendingRocketShot = null;
      if (this.rockets.active) {
        this.rockets.timer += dt;
        const e = this.rockets.timer;
        if (e < this.rockets.duration) {
          const p = mechStep(Math.min(1, e / 0.15)) * (1 - mechStep(clamp((e - 1.26) / 0.22, 0, 1)));
          pelY -= 0.15 * p; torsoPitch = -0.06 * p; neckPitch = -0.06 * p; jawOpen = 0.16 * p;
          backpackPitch = -0.44 * p; // exact lift matching preview!
          legBendL += 0.36 * p; strideL -= 0.18 * p; splayL += 0.14 * p;
          legBendR += 0.36 * p; strideR += 0.18 * p; splayR -= 0.14 * p;
          shLZ = -0.58; shLY = +0.06 * p; elLY = -0.92;
          shRZ = +0.58; shRY = -0.06 * p; elRY = +0.92;

          const nextT = 0.15 + this.rockets.shotsFired * 0.19;
          if (this.rockets.shotsFired < 6 && e >= nextT) {
            pendingRocketShot = { sx: (this.rockets.shotsFired % 2 === 0) ? 1 : -1 };
            this.rockets.shotsFired++;
          }
        } else {
          this.rockets.active = false;
        }
      }

      // 8) F Skill: Type-3 Absolute Zero Cannon (0.74s smooth charge -> instant continuous blast!)
      if (this.absZero.active) {
        this.absZero.timer += dt;
        const e = this.absZero.timer;
        if (e < this.absZero.duration) {
          hatchOpen = e < 0.34 ? mechStep(e / 0.34) : (e > 1.78 ? 1 - mechStep((e - 1.78) / 0.37) : 1.0);
          const openU   = Math.min(1, e / 0.34);
          const chargeU = e < this.absZero.chargeDur ? mechStep(clamp((e - 0.18) / 0.56, 0, 1)) : 1.0;
          const fireU   = (e >= this.absZero.chargeDur && e < this.absZero.fireEnd) ? mechStep(Math.min(1, (e - this.absZero.chargeDur) / 0.12)) : 0;
          const recU    = e > this.absZero.fireEnd ? 1 - mechStep((e - this.absZero.fireEnd) / 0.43) : 1.0;
          const brace   = openU * recU;
          const blastRec = fireU * (1.0 + Math.sin(e * 32) * 0.08);

          this.absZero.chargePower = (e >= 0.18 && e < this.absZero.chargeDur) ? chargeU : 0;
          this.absZero.firingPower = fireU;
          this.coreSpin += dt * (fireU > 0 ? 22.0 : 5.0 + 12.0 * chargeU);

          pelY -= (0.16 + 0.12 * chargeU) * brace - 0.04 * blastRec;
          pelZ += 0.08 * chargeU * (1 - fireU) * recU - 0.18 * blastRec;
          torsoPitch = (0.09 * chargeU * (1 - fireU) - 0.18 * blastRec) * recU;
          neckPitch = (-0.04 * chargeU - 0.12 * blastRec) * recU;
          jawOpen = (0.14 * chargeU + 0.28 * fireU) * recU;

          legBendL += (0.34 + 0.20 * chargeU) * brace; strideL -= 0.24 * brace; splayL += 0.18 * brace;
          legBendR += (0.34 + 0.20 * chargeU) * brace; strideR += 0.24 * brace; splayR -= 0.18 * brace;

          const armOpen = (0.72 * chargeU + 0.28 * fireU) * recU;
          shLZ = -0.66 * (1 - armOpen) + (-0.32) * armOpen; shLY = +0.42 * armOpen; elLY = -0.82 * (1 - armOpen) + (-0.32) * armOpen;
          shRZ = +0.66 * (1 - armOpen) + (+0.32) * armOpen; shRY = -0.42 * armOpen; elRY = +0.82 * (1 - armOpen) + (+0.32) * armOpen;
        } else {
          this.absZero.active = false;
          this.absZero.chargePower = 0;
          this.absZero.firingPower = 0;
        }
      } else {
        this.absZero.chargePower = 0;
        this.absZero.firingPower = 0;
      }

      // 5) RMB / E / F Vertical Aim Pitch Tracking (Allows aiming smoothly at sky or ground!)
      const aimP = (typeof input.aimPitch === 'number') ? clamp(input.aimPitch, -0.55, 0.85) : 0;
      if (!this.down.active && !this.freeze.active && !this.slash.active && !this.rockets.active) {
        if (this.oralMaser.state !== 'idle') {
          const ramp = this.oralMaser.state === 'firing' ? 1.0 : (this.oralMaser.state === 'charging' ? mechStep(this.oralMaser.timer / this.oralMaser.chargeDur) : 0.4);
          torsoPitch += aimP * 0.30 * ramp;
          neckPitch  += aimP * 0.32 * ramp;
          headPitch  += aimP * 0.38 * ramp;
        } else if (this.railgun.active) {
          torsoPitch += aimP * 0.28;
          neckPitch  += aimP * 0.22;
          headPitch  += aimP * 0.24;
          shLX       += aimP * 0.72;
          shRX       += aimP * 0.72;
        } else if (this.absZero.active) {
          torsoPitch += aimP * 0.52;
          neckPitch  += aimP * 0.22;
          headPitch  += aimP * 0.20;
        } else {
          neckPitch  += aimP * 0.14;
          headPitch  += aimP * 0.20;
        }
      }

      // 9) Flinch / Anti-Gravity Suspension Struggle / Multi-Phase Mechanical Knockdown & Hydraulic Get-Up
      if (this.flinch.active) {
        const fp = Math.sin((this.flinch.timer / this.flinch.duration) * Math.PI) * this.flinch.intensity;
        torsoPitch -= 0.24 * fp; headPitch -= 0.22 * fp; jawOpen = Math.max(jawOpen, 0.28 * fp);
      }

      // 9a) Anti-Gravity Tractor Beam Lift & Helpless Struggling Pose (Smoothly blended!)
      const isGrav = !!(this.gravityLift.active || this.gravitySusp.active);
      this.gravBlend += ((isGrav ? 1 : 0) - (this.gravBlend || 0)) * Math.min(1, dt * 7.5);
      if (this.gravBlend > 0.02 && !this.down.active) {
        const gb = this.gravBlend;
        const f1 = Math.sin(t * 11.5), f2 = Math.cos(t * 9.2), f3 = Math.sin(t * 15.8);
        pelPitch = pelPitch * (1 - gb) + (-0.46 + 0.14 * f2) * gb;
        pelRoll  = pelRoll  * (1 - gb) + (0.24 * f1) * gb;
        waistYaw += 0.22 * f2 * gb;
        torsoPitch += (-0.18 + 0.12 * f1) * gb;
        neckPitch += (-0.22 + 0.10 * f3) * gb;
        headPitch += (-0.18 + 0.12 * f2) * gb;
        headYaw += 0.26 * f1 * gb;
        jawOpen = Math.max(jawOpen, (0.34 + 0.14 * Math.abs(f3)) * gb);
        // Frantic alternating leg thrashing & dangling ankles
        legBendL = legBendL * (1 - gb) + (0.48 + 0.34 * Math.max(0, f1)) * gb;
        legBendR = legBendR * (1 - gb) + (0.48 + 0.34 * Math.max(0, -f1)) * gb;
        strideL  = strideL  * (1 - gb) + (0.44 * f1) * gb;
        strideR  = strideR  * (1 - gb) + (-0.44 * f1) * gb;
        splayL += 0.18 * gb; splayR -= 0.18 * gb;
        footExtraL = footExtraL * (1 - gb) + (0.52 + 0.18 * f3) * gb;
        footExtraR = footExtraR * (1 - gb) + (0.52 - 0.18 * f3) * gb;
        // Arms flailing wide & reaching out against zero-G pull
        shLZ = shLZ * (1 - gb) + (-0.18 + 0.24 * f2) * gb;
        shLX = shLX * (1 - gb) + (-0.35 + 0.32 * f1) * gb;
        shLY = shLY * (1 - gb) + (0.48 * f3) * gb;
        elLY = elLY * (1 - gb) + (-0.42 - 0.38 * Math.abs(f2)) * gb;
        shRZ = shRZ * (1 - gb) + (0.18 - 0.24 * f2) * gb;
        shRX = shRX * (1 - gb) + (-0.35 - 0.32 * f1) * gb;
        shRY = shRY * (1 - gb) + (-0.48 * f3) * gb;
        elRY = elRY * (1 - gb) + (0.42 + 0.38 * Math.abs(f2)) * gb;
        tailSwayAmp = 2.6;
      }

      // 9b) 4-Stage Mechanical Knockdown -> Ground Slam Bounce -> Struggling -> Hydraulic Push-Up Recovery!
      if (this.down.active) {
        const dtT = this.down.timer;
        const fs = this.down.fallSign;
        if (dtT < 0.52) {
          // Stage 1: Heavy Stagger & Backward Topple + Arm Flail
          const u = dtT / 0.52;
          const fall = Math.pow(u, 1.85);
          const flail = Math.sin(u * Math.PI);
          pelY -= 1.24 * fall;
          pelPitch = -1.36 * fall;
          pelRoll = 0.28 * fs * fall;
          torsoPitch = -0.26 * flail + 0.10 * fall;
          neckPitch = -0.24 * flail + 0.16 * fall;
          headYaw = 0.32 * fs * fall;
          jawOpen = 0.42 * flail + 0.16 * fall;
          legBendL = 0.22 + 0.44 * fall; strideL = -0.32 * fall; footExtraL = 0.45 * fall;
          legBendR = 0.18 + 0.20 * fall; strideR = +0.26 * fall; footExtraR = 0.38 * fall;
          splayL = 0.16 * fall; splayR = -0.22 * fall;
          shLZ = -0.15 * flail - 0.52 * fall; shLY = +0.55 * flail + 0.25 * fall; elLY = -0.35 - 0.45 * fall;
          shRZ = +0.15 * flail + 0.52 * fall; shRY = -0.55 * flail - 0.25 * fall; elRY = +0.35 + 0.45 * fall;
        } else if (this.down.fatal || dtT < 1.48) {
          // Stage 2: Ground Impact Bounce + Splayed Mech Body + Subtle Servo Shudder
          if (!this.down.impactDone) {
            this.down.impactDone = true;
            ev.stomps.push({ pos: [this.pos[0], this.groundY, this.pos[2]], heavy: true, intensity: 1.15 });
          }
          const sinceHit = dtT - 0.52;
          const bounce = Math.exp(-sinceHit * 9.0) * Math.sin(sinceHit * 22.0) * 0.12;
          const twitch = this.down.fatal ? Math.exp(-sinceHit * 2.2) * Math.sin(t * 28) * 0.04 : Math.sin(t * 16) * 0.035;
          pelY -= (1.24 - bounce);
          pelPitch = -1.36 + bounce * 0.4;
          pelRoll = 0.28 * fs + twitch;
          torsoPitch = 0.10 + twitch;
          neckPitch = 0.18 + (this.down.fatal ? 0.08 : Math.sin(t * 8) * 0.06);
          headYaw = 0.34 * fs;
          jawOpen = this.down.fatal ? 0.10 : 0.18 + Math.abs(Math.sin(t * 6)) * 0.08;
          legBendL = 0.66 + twitch; strideL = -0.34; footExtraL = 0.48;
          legBendR = 0.34 - twitch; strideR = +0.28; footExtraR = 0.42;
          splayL = 0.18; splayR = -0.24;
          shLZ = -0.52; shLY = +0.28 + twitch; elLY = -0.78;
          shRZ = +0.52; shRY = -0.28 - twitch; elRY = +0.78;
        } else if (dtT < 1.90) {
          // Stage 3: Hydraulic Push-Up onto Knees & Hands Bracing Forward
          const u = mechStep((dtT - 1.48) / 0.42);
          pelY -= 1.24 * (1 - u) + 0.46 * u;
          pelPitch = -1.36 * (1 - u) + 0.18 * u;
          pelRoll = 0.28 * fs * (1 - u);
          torsoPitch = 0.10 * (1 - u) + 0.34 * u;
          neckPitch = 0.18 * (1 - u) - 0.14 * u;
          headYaw = 0.34 * fs * (1 - u);
          jawOpen = 0.18 * (1 - u);
          legBendL = 0.66 * (1 - u) + 0.72 * u; strideL = -0.34 * (1 - u) - 0.26 * u; footExtraL = 0.48 * (1 - u);
          legBendR = 0.34 * (1 - u) + 0.58 * u; strideR = +0.28 * (1 - u) + 0.22 * u; footExtraR = 0.42 * (1 - u);
          splayL = 0.18 * (1 - u) + 0.12 * u; splayR = -0.24 * (1 - u) - 0.12 * u;
          shLZ = -0.52 * (1 - u) - 0.40 * u; shLY = +0.28 * (1 - u) - 0.45 * u; elLY = -0.78 * (1 - u) - 0.65 * u;
          shRZ = +0.52 * (1 - u) + 0.40 * u; shRY = -0.28 * (1 - u) + 0.45 * u; elRY = +0.78 * (1 - u) + 0.65 * u;
        } else {
          // Stage 4: Servo Stand-Up & Stabilize into Combat Guard
          const u = mechStep(clamp((dtT - 1.90) / 0.35, 0, 1));
          const inv = 1 - u;
          pelY -= 0.46 * inv;
          pelPitch = 0.18 * inv + 0.03 * u;
          torsoPitch = 0.34 * inv;
          neckPitch = -0.14 * inv;
          legBendL = 0.72 * inv + 0.16 * u; strideL = -0.26 * inv;
          legBendR = 0.58 * inv + 0.16 * u; strideR = +0.22 * inv;
          splayL = 0.12 * inv + 0.06 * u; splayR = -0.12 * inv - 0.06 * u;
          shLZ = -0.40 * inv - 0.66 * u; shLY = -0.45 * inv + 0.10 * u; elLY = -0.65 * inv - 0.82 * u;
          shRZ = +0.40 * inv + 0.66 * u; shRY = +0.45 * inv - 0.10 * u; elRY = +0.65 * inv + 0.82 * u;
        }
      }

      // ==================== Solve All 24 Bone Matrices ====================
      const skel = this.skeleton;
      makeTRS(this.rootMat, this.pos[0], this.pos[1], this.pos[2], 0, this.yaw, 0, this.worldScale, this.worldScale, this.worldScale, false);

      const rl = skel.restLocal;
      const setL = (id, tx, ty, tz, rx, ry, rz, s = 1, yxz = false) => {
        makeTRS(this.localMats[id], rl[id][0] + tx, rl[id][1] + ty, rl[id][2] + tz, rx, ry, rz, s, s, s, yxz);
      };

      setL(BONE.PELVIS, pelX, pelY, pelZ, pelPitch, pelYaw, pelRoll);

      // Ground-planted legs: hipX < 0 swings thigh forward (+Z), kneeX > 0 bends shin back, ankleX cancels to keep foot flat!
      const hLX = -legBendL * 0.72 + strideL, kLX = +legBendL * 1.44, aLX = -(hLX + kLX) + footExtraL;
      setL(BONE.HIP_L, 0, 0, 0, hLX, 0, splayL);
      setL(BONE.KNEE_L, 0, 0, 0, kLX, 0, 0);
      setL(BONE.ANKLE_L, 0, 0, 0, aLX, 0, -splayL);

      const hRX = -legBendR * 0.72 + strideR, kRX = +legBendR * 1.44, aRX = -(hRX + kRX) + footExtraR;
      setL(BONE.HIP_R, 0, 0, 0, hRX, 0, splayR);
      setL(BONE.KNEE_R, 0, 0, 0, kRX, 0, 0);
      setL(BONE.ANKLE_R, 0, 0, 0, aRX, 0, -splayR);

      setL(BONE.WAIST, 0, 0, 0, waistPitch, waistYaw, 0);
      setL(BONE.TORSO, 0, 0, 0, torsoPitch, torsoYaw, torsoRoll);
      setL(BONE.BACKPACK, 0, 0, 0, backpackPitch, 0, 0);
      setL(BONE.HATCH_L, 0, 0, 0, 0, +1.38 * hatchOpen, 0);
      setL(BONE.HATCH_R, 0, 0, 0, 0, -1.38 * hatchOpen, 0);
      setL(BONE.CHEST_CORE, 0, 0, 0, 0, 0, this.coreSpin, hatchOpen > 0.05 ? 1.0 : 0.01);

      setL(BONE.NECK, 0, 0, 0, neckPitch, 0, 0);
      setL(BONE.HEAD, 0, 0, 0, headPitch, headYaw, 0);
      setL(BONE.JAW, 0, 0, 0, jawOpen, 0, 0);

      setL(BONE.SHOULDER_L, 0, 0, 0, shLX, shLY, shLZ, 1, true);
      setL(BONE.ELBOW_L, 0, 0, 0, 0, elLY, 0);
      setL(BONE.BLADE_L, 0, 0, 0, 0, 0, 0, bladeScaleL > 0.02 ? bladeScaleL : 0.0001);

      setL(BONE.SHOULDER_R, 0, 0, 0, shRX, shRY, shRZ, 1, true);
      setL(BONE.ELBOW_R, 0, 0, 0, 0, elRY, 0);
      setL(BONE.BLADE_R, 0, 0, 0, 0, 0, 0, bladeScaleR > 0.02 ? bladeScaleR : 0.0001);

      // Tail hydraulic sway
      const tSway1 = Math.sin(t * 2.2) * 0.14 * tailSwayAmp;
      const tSway2 = Math.sin(t * 2.2 - 1.2) * 0.22 * tailSwayAmp;
      setL(BONE.TAIL_1, 0, 0, 0, 0, tSway1, 0);
      setL(BONE.TAIL_2, 0, 0, 0, 0, tSway2, 0);

      // Hierarchy multiply -> World & Skinning matrices
      for (let i = 0; i < NUM_BONES; i++) {
        const p = PARENTS[i];
        mat4Mul(this.worldMats[i], p < 0 ? this.rootMat : this.worldMats[p], this.localMats[i]);
        const dst = this.skinMatrices.subarray(i * 16, i * 16 + 16);
        mat4Mul(dst, this.worldMats[i], skel.invBind[i]);
      }

      // Extract World-Space Weapon Muzzles & Twin Backpack Thruster Nozzles from Solved Bone Matrices!
      this.headWorldPos = xformPt(this.worldMats[BONE.HEAD], 0, 0, 0.25);
      this.chestWorldPos = xformPt(this.worldMats[BONE.CHEST_CORE], 0, 0, 0.10);
      const mTor = this.worldMats[BONE.TORSO];
      this.thruster.nozzleL = xformPt(mTor, +4.2 * S, -1.2 * S, -9.8 * S);
      this.thruster.nozzleR = xformPt(mTor, -4.2 * S, -1.2 * S, -9.8 * S);
      const tTail = xformPt(mTor, 0, -5.0 * S, -14.0 * S);
      const tOrig = xformPt(mTor, 0, -1.2 * S, -9.8 * S);
      this.thruster.nozzleDir = norm3([tTail[0] - tOrig[0], tTail[1] - tOrig[1], tTail[2] - tOrig[2]]);

      // 1) Oral Maser Exact Mouth Cavity World Origin (`[0, -1.1, +5.1] * S` in HEAD bone space!)
      const fwdX = Math.sin(this.yaw), fwdZ = Math.cos(this.yaw);
      const safeAimP = (typeof input.aimPitch === 'number') ? clamp(input.aimPitch, -0.55, 0.85) : 0;
      const safeFwd = norm3([fwdX * Math.cos(safeAimP), -Math.sin(safeAimP), fwdZ * Math.cos(safeAimP)]);
      const clampBeamDir = (origin, targetPt) => {
        if (!targetPt) return safeFwd;
        const dx = targetPt[0] - origin[0], dy = targetPt[1] - origin[1], dz = targetPt[2] - origin[2];
        const dist = Math.hypot(dx, dy, dz);
        if (dist < 3.2) return safeFwd; // Prevent 0-distance over-the-shoulder parallax sideways deflection!
        const dir = [dx / dist, dy / dist, dz / dist];
        const hLen = Math.hypot(dir[0], dir[2]) || 1e-4;
        const hDot = (dir[0] * fwdX + dir[2] * fwdZ) / hLen;
        // Require target to stay inside a clean forward horizontal cone (<= ~35 deg) so beams never veer sideways!
        if (hDot < 0.82) return safeFwd;
        return dir;
      };
      const mouthPos = xformPt(this.worldMats[BONE.HEAD], 0, -1.1 * S, 5.1 * S);
      this.oralMaser.muzzleWorldPos = mouthPos;
      this.oralMaser.beamDirWorld = clampBeamDir(mouthPos, input.aimWorldPt);

      // 2) Wrist Railgun Collinear Barrel Events (Uses center-chest convergence to prevent cross-eyed/0-distance veer!)
      if (pendingRailShot) {
        const isL = pendingRailShot.isLeft;
        const mEl = this.worldMats[isL ? BONE.ELBOW_L : BONE.ELBOW_R];
        const dirX = isL ? +1 : -1;
        const sharedAxis = clampBeamDir(this.chestWorldPos, input.aimWorldPt);
        for (const bz of [-0.05, 3.05]) {
          const muz = xformPt(mEl, dirX * 14.6 * S, 2.75 * S, bz * S);
          ev.railShots.push({ pos: muz, dir: sharedAxis, dmg: 4.5 }); // 2 twin barrels per volley = 9 dmg/volley (4 volleys = 36 dmg)!
        }
      }

      // 3) Shoulder Rocket Collinear Cannon Events (`rear -> mouth` in BACKPACK local space!)
      if (pendingRocketShot) {
        const sx = pendingRocketShot.sx;
        const mBp = this.worldMats[BONE.BACKPACK];
        const rear = xformPt(mBp, sx * 9.02 * S, 6.69 * S, 5.5 * S);
        const muz  = xformPt(mBp, sx * 7.67 * S, 3.26 * S, 15.7 * S);
        const dir  = norm3([muz[0] - rear[0], muz[1] - rear[1], muz[2] - rear[2]]);
        ev.rocketShots.push({ pos: muz, dir, dmg: 16 });
      }

      // 4) Absolute Zero Chest Cannon Beam Event
      this.absZero.muzzleWorldPos = this.chestWorldPos;
      this.absZero.beamDirWorld = clampBeamDir(this.chestWorldPos, input.aimWorldPt);
      if (this.absZero.firingPower > 0.1) {
        ev.absZeroBeam = {
          pos: this.absZero.muzzleWorldPos,
          dir: this.absZero.beamDirWorld,
          power: this.absZero.firingPower
        };
      }
    }
  }

  global.KiryuModel = {
    BONE,
    NUM_BONES,
    MODEL_SCALE: S,
    buildKiryuSkeleton,
    buildKiryuMeshFromGLB,
    KiryuAnimator
  };
})(window);
