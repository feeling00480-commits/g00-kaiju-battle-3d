/**
 * Multi-Arena 3D Procedural Map Builder for Kaiju Battle 3D
 * Maps:
 *  1) 'ginza'      - 1949 銀座＆東京灣 (delegates to Ginza1949Env)
 *  2) 'forest'     - 山林霧谷・高壓電塔區 (rolling low hills, slopes, destructible pine woods & 8 High-Voltage Electric Pylons -> 2s Shock CC!)
 *  3) 'himeji'     - 姬路城・現代古都 (grand white multi-tier Himeji Tenshukaku, stepped stone Ishigaki, Sannomaru plaza, wadeable moat & outer modern city!)
 *  4) 'metropolis' - 摩天大都會 (New York-style dense glass skyscrapers, urban canyons, fuel tankers & high-voltage substations -> 2s Shock CC!)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(root);
  } else {
    root.ArenaMaps = factory(root);
  }
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  const MAP_LIST = ['ginza', 'forest', 'himeji'];
  const MAP_META = {
    ginza: {
      id: 'ginza',
      name: '1949 銀座＆東京灣',
      shortName: '1949 銀座',
      theme: 0,
      hasWater: true,
      desc: '昭和戰後街區・東京灣涉水・油槽爆破＆液態氮冰塔'
    },
    forest: {
      id: 'forest',
      name: '晴空山林・高壓電塔區',
      shortName: '晴空山林',
      theme: 1,
      hasWater: false,
      desc: '晴朗無霧山坡・草地＆泥地（減速 20%）・6 座分散高壓電塔（破壞電擊 2 秒）'
    },
    himeji: {
      id: 'himeji',
      name: '大阪城・本丸古都',
      shortName: '大阪古城',
      theme: 2,
      hasWater: true,
      desc: '大阪城本丸石垣高台＆運河護城河・55m 天守閣・日本庭園＆紅磚歷史城樓'
    },
    metropolis: {
      id: 'metropolis',
      name: '深夜霓虹・摩天大都會（重製中）',
      shortName: '霓虹都會',
      theme: 3,
      hasWater: false,
      desc: '重製中'
    }
  };

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function smoothstep(e0, e1, x) {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function hash2(x, z) {
    const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
    return s - Math.floor(s);
  }

  // Shared geometry builder helper (Main Solid Mesh + Dedicated Alpha-Cutout Foliage Branch-Card Mesh!)
  function createMeshBuilder() {
    const pos = [];
    const nrm = [];
    const col = [];
    const idx = [];
    const fPos = [];
    const fNrm = [];
    const fUV  = [];
    const fCol = [];
    const fIdx = [];

    const pushFoliageQuad = (p0, p1, p2, p3, uv0, uv1, uv2, uv3, n, c) => {
      const base = fPos.length / 3;
      fPos.push(
        p0[0], p0[1], p0[2],
        p1[0], p1[1], p1[2],
        p2[0], p2[1], p2[2],
        p3[0], p3[1], p3[2]
      );
      fUV.push(uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1], uv3[0], uv3[1]);
      for (let k = 0; k < 4; k++) {
        fNrm.push(n[0], n[1], n[2]);
        fCol.push(c[0], c[1], c[2], c[3]);
      }
      fIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };

    const pushTri = (p0, p1, p2, n, c) => {
      const base = pos.length / 3;
      pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
      for (let k = 0; k < 3; k++) {
        nrm.push(n[0], n[1], n[2]);
        col.push(c[0], c[1], c[2], c[3]);
      }
      idx.push(base, base + 1, base + 2);
    };

    const pushQuad = (p0, p1, p2, p3, n, c) => {
      const base = pos.length / 3;
      pos.push(
        p0[0], p0[1], p0[2],
        p1[0], p1[1], p1[2],
        p2[0], p2[1], p2[2],
        p3[0], p3[1], p3[2]
      );
      for (let k = 0; k < 4; k++) {
        nrm.push(n[0], n[1], n[2]);
        col.push(c[0], c[1], c[2], c[3]);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };

    const pushBox = (cx, y0, cz, hx, h, hz, cSide, cTop, alphaVal) => {
      const x0 = cx - hx, x1 = cx + hx;
      const z0 = cz - hz, z1 = cz + hz;
      const y1 = y0 + h;
      const cs = [cSide[0], cSide[1], cSide[2], alphaVal];
      const ct = [cTop[0], cTop[1], cTop[2], alphaVal === 1.0 ? 0.5 : alphaVal];
      pushQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], cs);
      pushQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], cs);
      pushQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], cs);
      pushQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], cs);
      pushQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], ct);
    };

    const pushSlopedBox = (cx, y0, cz, hxBot, hzBot, hxTop, hzTop, h, cSide, cTop, alphaVal) => {
      const y1 = y0 + h;
      const cs = [cSide[0], cSide[1], cSide[2], alphaVal];
      const ct = [cTop[0], cTop[1], cTop[2], alphaVal];
      const b00 = [cx - hxBot, y0, cz + hzBot], b10 = [cx + hxBot, y0, cz + hzBot];
      const b11 = [cx + hxBot, y0, cz - hzBot], b01 = [cx - hxBot, y0, cz - hzBot];
      const t00 = [cx - hxTop, y1, cz + hzTop], t10 = [cx + hxTop, y1, cz + hzTop];
      const t11 = [cx + hxTop, y1, cz - hzTop], t01 = [cx - hxTop, y1, cz - hzTop];
      pushQuad(b00, b10, t10, t00, [0, 0.25, 0.96], cs);
      pushQuad(b11, b01, t01, t11, [0, 0.25, -0.96], cs);
      pushQuad(b10, b11, t11, t10, [0.96, 0.25, 0], cs);
      pushQuad(b01, b00, t00, t01, [-0.96, 0.25, 0], cs);
      pushQuad(t00, t10, t11, t01, [0, 1, 0], ct);
    };

    const pushRotBox = (cx, y0, cz, hx, h, hz, yaw, cSide, cTop, alphaVal) => {
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const xf = (lx, ly, lz) => [cx + lx * cy + lz * sy, y0 + ly, cz - lx * sy + lz * cy];
      const nxf = (nx, ny, nz) => [nx * cy + nz * sy, ny, -nx * sy + nz * cy];
      const cs = [cSide[0], cSide[1], cSide[2], alphaVal];
      const ct = [cTop[0], cTop[1], cTop[2], alphaVal];
      pushQuad(xf(-hx, 0, hz), xf(hx, 0, hz), xf(hx, h, hz), xf(-hx, h, hz), nxf(0, 0, 1), cs);
      pushQuad(xf(hx, 0, -hz), xf(-hx, 0, -hz), xf(-hx, h, -hz), xf(hx, h, -hz), nxf(0, 0, -1), cs);
      pushQuad(xf(hx, 0, hz), xf(hx, 0, -hz), xf(hx, h, -hz), xf(hx, h, hz), nxf(1, 0, 0), cs);
      pushQuad(xf(-hx, 0, -hz), xf(-hx, 0, hz), xf(-hx, h, hz), xf(-hx, h, -hz), nxf(-1, 0, 0), cs);
      pushQuad(xf(-hx, h, hz), xf(hx, h, hz), xf(hx, h, -hz), xf(-hx, h, -hz), nxf(0, 1, 0), ct);
    };

    const pushBeamStrut = (p0, p1, rad, c, alphaVal) => {
      const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
      const len = Math.hypot(dx, dy, dz) || 1;
      const d = [dx / len, dy / len, dz / len];
      const up = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
      let rx = up[1] * d[2] - up[2] * d[1], ry = up[2] * d[0] - up[0] * d[2], rz = up[0] * d[1] - up[1] * d[0];
      const rl = Math.hypot(rx, ry, rz) || 1; rx /= rl; ry /= rl; rz /= rl;
      const ux = d[1] * rz - d[2] * ry, uy = d[2] * rx - d[0] * rz, uz = d[0] * ry - d[1] * rx;
      const cs = [c[0], c[1], c[2], alphaVal];
      const dirs = [[rx, ry, rz], [ux, uy, uz], [-rx, -ry, -rz], [-ux, -uy, -uz]];
      for (let i = 0; i < 4; i++) {
        const a = dirs[i], b = dirs[(i + 1) % 4];
        const nx = (a[0] + b[0]) * 0.707, ny = (a[1] + b[1]) * 0.707, nz = (a[2] + b[2]) * 0.707;
        pushQuad(
          [p0[0] + a[0] * rad, p0[1] + a[1] * rad, p0[2] + a[2] * rad],
          [p0[0] + b[0] * rad, p0[1] + b[1] * rad, p0[2] + b[2] * rad],
          [p1[0] + b[0] * rad, p1[1] + b[1] * rad, p1[2] + b[2] * rad],
          [p1[0] + a[0] * rad, p1[1] + a[1] * rad, p1[2] + a[2] * rad],
          [nx, ny, nz], cs
        );
      }
    };

    const pushCylinder = (cx, y0, cz, rBot, rTop, h, segs, cSide, cTop, alphaVal) => {
      const cs = [cSide[0], cSide[1], cSide[2], alphaVal];
      const ct = [cTop[0], cTop[1], cTop[2], alphaVal];
      const y1 = y0 + h;
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        const c0x = Math.cos(a0), s0z = Math.sin(a0);
        const c1x = Math.cos(a1), s1z = Math.sin(a1);
        const nx = (c0x + c1x) * 0.5, nz = (s0z + s1z) * 0.5;
        const len = Math.hypot(nx, nz) || 1;
        pushQuad(
          [cx + c0x * rBot, y0, cz + s0z * rBot],
          [cx + c1x * rBot, y0, cz + s1z * rBot],
          [cx + c1x * rTop, y1, cz + s1z * rTop],
          [cx + c0x * rTop, y1, cz + s0z * rTop],
          [nx / len, 0.15, nz / len], cs
        );
        if (rTop > 0.01) {
          pushTri([cx, y1, cz], [cx + c0x * rTop, y1, cz + s0z * rTop], [cx + c1x * rTop, y1, cz + s1z * rTop], [0, 1, 0], ct);
        }
      }
    };

    const pushCone = (cx, y0, cz, rad, h, segs, cSide, alphaVal) => {
      const cs = [cSide[0], cSide[1], cSide[2], alphaVal];
      const apex = [cx, y0 + h, cz];
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        const p0 = [cx + Math.cos(a0) * rad, y0, cz + Math.sin(a0) * rad];
        const p1 = [cx + Math.cos(a1) * rad, y0, cz + Math.sin(a1) * rad];
        const am = (a0 + a1) * 0.5;
        pushTri(p0, p1, apex, [Math.cos(am) * 0.85, 0.52, Math.sin(am) * 0.85], cs);
      }
    };

    // Ultra-Detailed High-Voltage Steel Lattice Transmission Tower (參照真實山區三層雙迴路高壓電塔：艾菲爾弧形塔身＋頂端避雷架＋三層三角懸臂＋斜掛瓷瓶礙子串＋弧形跳線!)
    const pushElectricPylon = (cx, y0, cz, h, yaw, lowPoly, getH) => {
      const cy = Math.cos(yaw || 0), sy = Math.sin(yaw || 0);
      const pt = (lx, ly, lz) => [cx + lx * cy + lz * sy, y0 + ly, cz - lx * sy + lz * cy];
      const steel = [0.56, 0.61, 0.68];
      const brightSteel = [0.68, 0.73, 0.79];
      const darkSteel = [0.34, 0.39, 0.46];
      const porcelain = [0.74, 0.88, 0.96];
      const jumperCol = [0.16, 0.20, 0.26];
      const warnRed = [0.95, 0.24, 0.16];
      const s = h / 7.8;

      // 4 Concrete Footing Pedestals seated cleanly into sloped hillsides
      const baseW = 1.28 * s;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const fp = pt(sx * baseW, 0, sz * baseW);
          const legGround = getH ? getH(fp[0], fp[2]) : y0;
          const footBot = Math.min(y0 - 0.18, legGround - 0.25);
          const footH = (y0 + 0.32 * s) - footBot;
          pushBox(fp[0], footBot, fp[2], 0.22 * s, Math.max(0.28, footH), 0.22 * s, [0.42, 0.43, 0.44], [0.50, 0.51, 0.52], 0.5);
        }
      }

      // Graceful Eiffel-Tapered Curved Steel Lattice Tower Body (7 bays desktop / 5 bays mobile!)
      const tiers = lowPoly
        ? [
            { y: 0.24 * s, w: 1.24 * s },
            { y: h * 0.26, w: 0.78 * s },
            { y: h * 0.52, w: 0.46 * s },
            { y: h * 0.74, w: 0.36 * s },
            { y: h * 0.92, w: 0.28 * s },
            { y: h,        w: 0.16 * s }
          ]
        : [
            { y: 0.24 * s, w: 1.28 * s },
            { y: h * 0.17, w: 0.94 * s },
            { y: h * 0.33, w: 0.66 * s },
            { y: h * 0.49, w: 0.46 * s },
            { y: h * 0.64, w: 0.40 * s },
            { y: h * 0.78, w: 0.35 * s },
            { y: h * 0.90, w: 0.29 * s },
            { y: h,        w: 0.16 * s }
          ];

      for (let t = 0; t < tiers.length - 1; t++) {
        const t0 = tiers[t], t1 = tiers[t + 1];
        const c0 = [pt(-t0.w, t0.y, -t0.w), pt(t0.w, t0.y, -t0.w), pt(t0.w, t0.y, t0.w), pt(-t0.w, t0.y, t0.w)];
        const c1 = [pt(-t1.w, t1.y, -t1.w), pt(t1.w, t1.y, -t1.w), pt(t1.w, t1.y, t1.w), pt(-t1.w, t1.y, t1.w)];
        const legR = (t < 2 ? 0.056 : 0.042) * s;
        const braceR = (t < 2 ? 0.024 : 0.019) * s;
        for (let k = 0; k < 4; k++) {
          const kn = (k + 1) % 4;
          // Heavy corner angle-iron leg
          pushBeamStrut(c0[k], c1[k], legR, brightSteel, 0.5);
          // Delicate X-lattice cross bracing on each face
          pushBeamStrut(c0[k], c1[kn], braceR, steel, 0.5);
          pushBeamStrut(c0[kn], c1[k], braceR, steel, 0.5);
          // Horizontal collar tie
          pushBeamStrut(c1[k], c1[kn], braceR * 1.15, darkSteel, 0.5);
          // Lower-bay K-sub-braces for ultra-crisp real-tower lattice density (desktop only!)
          if (!lowPoly && t < 3) {
            const mBot = [(c0[k][0] + c0[kn][0]) * 0.5, (c0[k][1] + c0[kn][1]) * 0.5, (c0[k][2] + c0[kn][2]) * 0.5];
            const mMidL = [(c0[k][0] + c1[k][0]) * 0.5, (c0[k][1] + c1[k][1]) * 0.5, (c0[k][2] + c1[k][2]) * 0.5];
            const mMidR = [(c0[kn][0] + c1[kn][0]) * 0.5, (c0[kn][1] + c1[kn][1]) * 0.5, (c0[kn][2] + c1[kn][2]) * 0.5];
            pushBeamStrut(mBot, mMidL, braceR * 0.78, darkSteel, 0.5);
            pushBeamStrut(mBot, mMidR, braceR * 0.78, darkSteel, 0.5);
          }
        }
      }

      // Top Twin-Wing Overhead Earth-Wire Peak (頂端避雷線雙翼三角架!)
      const peakY = h;
      const peakSpan = 1.28 * s;
      const pPeakL = pt(-peakSpan, peakY + 0.08 * s, 0);
      const pPeakR = pt( peakSpan, peakY + 0.08 * s, 0);
      const pNeckFL = pt(-0.22 * s, h * 0.90,  0.22 * s);
      const pNeckBL = pt(-0.22 * s, h * 0.90, -0.22 * s);
      const pNeckFR = pt( 0.22 * s, h * 0.90,  0.22 * s);
      const pNeckBR = pt( 0.22 * s, h * 0.90, -0.22 * s);
      pushBeamStrut(pPeakL, pPeakR, 0.028 * s, brightSteel, 0.5);
      pushBeamStrut(pPeakL, pNeckFL, 0.022 * s, steel, 0.5);
      pushBeamStrut(pPeakL, pNeckBL, 0.022 * s, steel, 0.5);
      pushBeamStrut(pPeakR, pNeckFR, 0.022 * s, steel, 0.5);
      pushBeamStrut(pPeakR, pNeckBR, 0.022 * s, steel, 0.5);

      // 3 Pairs of Tapered 3D Triangular Steel Crossarms + Angled Porcelain Insulator Strings + Curved Jumper Loops!
      const arms = [
        { y: h * 0.55, span: 2.38 * s, rootW: 0.42 * s, armH: 0.58 * s },
        { y: h * 0.72, span: 2.68 * s, rootW: 0.36 * s, armH: 0.54 * s },
        { y: h * 0.87, span: 2.15 * s, rootW: 0.30 * s, armH: 0.48 * s }
      ];
      for (let ai = 0; ai < arms.length; ai++) {
        const arm = arms[ai];
        for (const side of [-1, 1]) {
          const tip = pt(side * arm.span, arm.y, 0);
          const rootF = pt(side * arm.rootW, arm.y - 0.04 * s,  arm.rootW * 0.92);
          const rootB = pt(side * arm.rootW, arm.y - 0.04 * s, -arm.rootW * 0.92);
          const rootTop = pt(side * arm.rootW * 0.88, arm.y + arm.armH, 0);
          // 3D Tapered Pyramidal Crossarm Chords
          pushBeamStrut(rootF, tip, 0.030 * s, brightSteel, 0.5);
          pushBeamStrut(rootB, tip, 0.030 * s, brightSteel, 0.5);
          pushBeamStrut(rootTop, tip, 0.028 * s, steel, 0.5);
          // Internal diagonal lattice struts along crossarm (desktop!)
          if (!lowPoly) {
            const midF = [(rootF[0] + tip[0]) * 0.5, (rootF[1] + tip[1]) * 0.5, (rootF[2] + tip[2]) * 0.5];
            const midB = [(rootB[0] + tip[0]) * 0.5, (rootB[1] + tip[1]) * 0.5, (rootB[2] + tip[2]) * 0.5];
            const midT = [(rootTop[0] + tip[0]) * 0.5, (rootTop[1] + tip[1]) * 0.5, (rootTop[2] + tip[2]) * 0.5];
            pushBeamStrut(midF, midB, 0.017 * s, darkSteel, 0.5);
            pushBeamStrut(midF, midT, 0.017 * s, darkSteel, 0.5);
            pushBeamStrut(midB, midT, 0.017 * s, darkSteel, 0.5);
            pushBeamStrut(rootTop, midF, 0.016 * s, steel, 0.5);
            pushBeamStrut(rootTop, midB, 0.016 * s, steel, 0.5);
          }

          // Twin Angled Ribbed Porcelain Insulator Strings + Curved Under-Arm Jumper Loop (參照照片招牌細節!)
          if (lowPoly) {
            const insEnd = pt(side * (arm.span + 0.25 * s), arm.y - 0.42 * s, 0);
            pushBeamStrut(tip, insEnd, 0.045 * s, porcelain, 0.72);
          } else {
            const insLen = 0.62 * s;
            const insF = pt(side * (arm.span + 0.14 * s), arm.y - 0.26 * s,  insLen);
            const insB = pt(side * (arm.span + 0.14 * s), arm.y - 0.26 * s, -insLen);
            // Fore & Aft tension insulator strings with ceramic shed discs
            for (const endP of [insF, insB]) {
              pushBeamStrut(tip, endP, 0.022 * s, darkSteel, 0.5);
              for (let d = 1; d <= 4; d++) {
                const u = d / 5;
                const dx = tip[0] + (endP[0] - tip[0]) * u;
                const dy = tip[1] + (endP[1] - tip[1]) * u;
                const dz = tip[2] + (endP[2] - tip[2]) * u;
                pushCylinder(dx, dy - 0.025 * s, dz, 0.068 * s, 0.055 * s, 0.048 * s, 6, porcelain, porcelain, 0.72);
              }
            }
            // Graceful Hanging Catenary Jumper Cable looping underneath the crossarm tip!
            const jSegs = 4;
            for (let js = 0; js < jSegs; js++) {
              const u0 = js / jSegs, u1 = (js + 1) / jSegs;
              const sag0 = Math.sin(u0 * Math.PI) * 0.46 * s;
              const sag1 = Math.sin(u1 * Math.PI) * 0.46 * s;
              const jp0 = [insB[0] + (insF[0] - insB[0]) * u0, insB[1] - sag0, insB[2] + (insF[2] - insB[2]) * u0];
              const jp1 = [insB[0] + (insF[0] - insB[0]) * u1, insB[1] - sag1, insB[2] + (insF[2] - insB[2]) * u1];
              pushBeamStrut(jp0, jp1, 0.015 * s, jumperCol, 0.5);
            }
          }
        }
      }

      // Subtle Top Aviation Warning Beacon & Base Hazard Transformer Box
      const topTip = pt(0, peakY + 0.08 * s, 0);
      pushBox(topTip[0], topTip[1], topTip[2], 0.09 * s, 0.18 * s, 0.09 * s, warnRed, [1.0, 0.62, 0.22], 0.75);
      pushRotBox(cx, y0 + 0.02, cz, 0.46 * s, 0.58 * s, 0.46 * s, yaw || 0, [0.26, 0.30, 0.35], [0.34, 0.38, 0.42], 0.5);
      pushRotBox(cx, y0 + 0.28 * s, cz, 0.48 * s, 0.11 * s, 0.48 * s, yaw || 0, [0.94, 0.80, 0.12], [0.94, 0.80, 0.12], 0.72);
    };

    // Street-level Fuel Oil Tanker Truck (shared interactive trap!)
    const pushOilTruck = (cx, y0, cz, yaw) => {
      const yw = yaw || 0;
      const cy = Math.cos(yw), sy = Math.sin(yw);
      const off = (lx, lz) => [cx + lx * cy + lz * sy, cz - lx * sy + lz * cy];
      pushRotBox(cx, y0 + 0.16, cz, 1.18, 0.14, 0.44, yw, [0.14, 0.14, 0.15], [0.18, 0.18, 0.19], 0.5);
      const cabP = off(0.82, 0);
      pushRotBox(cabP[0], y0 + 0.28, cabP[1], 0.36, 0.52, 0.42, yw, [0.24, 0.28, 0.34], [0.28, 0.32, 0.38], 0.5);
      const tankP = off(-0.26, 0);
      pushRotBox(tankP[0], y0 + 0.30, tankP[1], 0.78, 0.66, 0.42, yw, [0.78, 0.22, 0.09], [0.64, 0.18, 0.08], 0.5);
      pushRotBox(tankP[0], y0 + 0.54, tankP[1], 0.80, 0.14, 0.43, yw, [0.92, 0.68, 0.12], [0.92, 0.68, 0.12], 0.72);
    };

    // ==================== Zero-Dependency Port of dgreenheck/ez-tree ====================
    // Faithful port of EZ-Tree's recursive skeleton growth (gnarliness, world-axis force,
    // stratified child branches with shuffled radial slots, tapered branch rings & double-billboard
    // rounded-normal leaves) with Pine (pine_medium.json), Oak & Sakura presets + mobile LOD!
    const qMul = (a, b) => [
      a[3]*b[0] + a[0]*b[3] + a[1]*b[2] - a[2]*b[1],
      a[3]*b[1] - a[0]*b[2] + a[1]*b[3] + a[2]*b[0],
      a[3]*b[2] + a[0]*b[1] - a[1]*b[0] + a[2]*b[3],
      a[3]*b[3] - a[0]*b[0] - a[1]*b[1] - a[2]*b[2]
    ];
    const qAxis = (ax, ay, az, rad) => {
      const h = rad * 0.5, s = Math.sin(h);
      return [ax * s, ay * s, az * s, Math.cos(h)];
    };
    const qNorm = (q) => {
      const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
      return [q[0]/l, q[1]/l, q[2]/l, q[3]/l];
    };
    const qApply = (q, vx, vy, vz) => {
      const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
      const ix =  qw * vx + qy * vz - qz * vy;
      const iy =  qw * vy + qz * vx - qx * vz;
      const iz =  qw * vz + qx * vy - qy * vx;
      const iw = -qx * vx - qy * vy - qz * vz;
      return [
        ix * qw + iw * -qx + iy * -qz - iz * -qy,
        iy * qw + iw * -qy + iz * -qx - ix * -qz,
        iz * qw + iw * -qz + ix * -qy - iy * -qx
      ];
    };
    const qSlerp = (a, b, t) => {
      let dot = a[0]*b[0] + a[1]*b[1] + a[2]*b[2] + a[3]*b[3];
      let bx = b[0], by = b[1], bz = b[2], bw = b[3];
      if (dot < 0) { dot = -dot; bx = -bx; by = -by; bz = -bz; bw = -bw; }
      if (dot > 0.9995) return qNorm([a[0]+(bx-a[0])*t, a[1]+(by-a[1])*t, a[2]+(bz-a[2])*t, a[3]+(bw-a[3])*t]);
      const th0 = Math.acos(clamp(dot, -1, 1));
      const th = th0 * t, s0 = Math.cos(th) - dot * Math.sin(th) / Math.sin(th0), s1 = Math.sin(th) / Math.sin(th0);
      return [a[0]*s0 + bx*s1, a[1]*s0 + by*s1, a[2]*s0 + bz*s1, a[3]*s0 + bw*s1];
    };

    const pushPineTree = (cx, y0, cz, targetH, isSakura, lowPoly, speciesHint) => {
      // Deterministic EZ-Tree RNG seeded by world position
      let seedState = Math.floor(Math.abs(cx * 73856093 ^ cz * 19349663)) >>> 0;
      if (seedState === 0) seedState = 13977;
      const rand = (hi = 1, lo = 0) => {
        seedState = (seedState * 1664525 + 1013904223) >>> 0;
        return lo + (seedState / 4294967296) * (hi - lo);
      };
      const shuffled = (n) => {
        const a = [];
        for (let i = 0; i < n; i++) a.push(i);
        for (let i = n - 1; i > 0; i--) {
          const j = Math.floor(rand() * (i + 1));
          const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
        }
        return a;
      };

      const isDeciduous = isSakura || speciesHint === 'oak';
      // Faithful EZ-Tree presets (scaled from EZ-Tree's 50-unit canonical height to targetH!)
      const opt = !isDeciduous
        ? {
            // Exact dgreenheck/ez-tree pine_medium.json proportions!
            type: 'evergreen',
            levels: 1,
            length:     [50.0, 23.87],
            radius:     [1.15, 0.36],
            sections:   lowPoly ? [5, 2] : [9, 4],
            segments:   lowPoly ? [4, 3] : [6, 4],
            children:   lowPoly ? [10] : [26],
            start:      [0, 0.25],
            angle:      [0, 108],
            taper:      [1.0, 1.0],
            gnarliness: [0.05, 0.08],
            forceDir:   [0, 1, 0],
            forceStr:   -0.003,
            leafCount:  lowPoly ? 4 : 6,
            leafStart:  0.09,
            leafAngle:  39,
            leafSize:   lowPoly ? 8.6 : 6.4,
            leafVar:    0.22,
            doubleCard: !lowPoly,
            barkCol:    [0.26, 0.17, 0.11],
            leafTint:   [0.58 + rand(0.14, -0.08), 0.68 + rand(0.10, -0.08), 0.40 + rand(0.08, -0.06)],
            texVariant: 0.0
          }
        : {
            // EZ-Tree Deciduous Oak / Sakura preset!
            type: 'deciduous',
            levels: 2,
            length:     [26.0, 17.5, 11.5],
            radius:     [1.45, 0.58, 0.62],
            sections:   lowPoly ? [5, 3, 2] : [7, 4, 3],
            segments:   lowPoly ? [5, 3, 3] : [6, 4, 3],
            children:   lowPoly ? [4, 3] : [5, 4],
            start:      [0, 0.44, 0.32],
            angle:      [0, 46, 52],
            taper:      [0.65, 0.68, 0.75],
            gnarliness: [0.07, 0.12, 0.14],
            forceDir:   [0, 1, 0],
            forceStr:   0.006,
            leafCount:  lowPoly ? 3 : 5,
            leafStart:  0.15,
            leafAngle:  45,
            leafSize:   lowPoly ? 11.5 : 9.5,
            leafVar:    0.25,
            doubleCard: !lowPoly,
            barkCol:    isSakura ? [0.24, 0.16, 0.13] : [0.24, 0.17, 0.11],
            leafTint:   isSakura ? [0.98 + rand(0.02, -0.02), 0.78 + rand(0.11, -0.06), 0.86 + rand(0.08, -0.05)] : [0.54 + rand(0.14, -0.08), 0.65 + rand(0.10, -0.08), 0.36 + rand(0.08, -0.06)],
            texVariant: isSakura ? 1.0 : 0.0
          };

      const scaleFactor = targetH / (isDeciduous ? 46.0 : 50.0);
      const queue = [{
        origin: [0, 0, 0],
        q: qAxis(0, 1, 0, rand(Math.PI * 2, 0)),
        length: opt.length[0],
        radius: opt.radius[0],
        level: 0,
        sectionsCount: opt.sections[0],
        segmentsCount: opt.segments[0]
      }];
      const skelBranches = [];
      const skelLeaves = [];

      const recordLeaf = (origin, q) => {
        const sz = opt.leafSize * (1 + rand(opt.leafVar, -opt.leafVar));
        skelLeaves.push({ origin: origin.slice(), q: q.slice(), size: sz });
      };

      while (queue.length > 0) {
        const br = queue.shift();
        let qSec = br.q.slice();
        let orig = br.origin.slice();
        const secLen = br.length / br.sectionsCount;
        const sections = [];

        for (let i = 0; i <= br.sectionsCount; i++) {
          let r = br.radius;
          if (i === br.sectionsCount && br.level === opt.levels) r = 0.02;
          else if (opt.type === 'evergreen') r *= (1 - i / br.sectionsCount);
          else r *= (1 - opt.taper[br.level] * (i / br.sectionsCount));
          r = Math.max(0.02, r);
          sections.push({ origin: orig.slice(), q: qSec.slice(), radius: r });

          const stepV = qApply(qSec, 0, secLen, 0);
          orig = [orig[0] + stepV[0], orig[1] + stepV[1], orig[2] + stepV[2]];

          // EZ-Tree gnarliness perturbation
          const gn = Math.max(1, 1 / Math.sqrt(r)) * opt.gnarliness[br.level];
          qSec = qMul(qSec, qAxis(1, 0, 0, rand(gn, -gn)));
          qSec = qMul(qSec, qAxis(0, 0, 1, rand(gn, -gn)));

          // EZ-Tree world-axis growth force (sectionUp × forceDir)
          const sUp = qApply(qSec, 0, 1, 0);
          const fx = opt.forceDir[0], fy = opt.forceDir[1], fz = opt.forceDir[2];
          const ax = sUp[1]*fz - sUp[2]*fy, ay = sUp[2]*fx - sUp[0]*fz, az = sUp[0]*fy - sUp[1]*fx;
          const sinF = Math.hypot(ax, ay, az);
          if (sinF > 1e-5) {
            const fullA = Math.atan2(sinF, sUp[0]*fx + sUp[1]*fy + sUp[2]*fz);
            const stp = clamp(opt.forceStr / r, -fullA, fullA);
            qSec = qMul(qAxis(ax/sinF, ay/sinF, az/sinF, stp), qSec);
          }
          qSec = qNorm(qSec);
        }
        skelBranches.push({ sections, segments: br.segmentsCount });

        // Deciduous terminal continuation branch
        if (opt.type === 'deciduous') {
          const lastS = sections[sections.length - 1];
          if (br.level < opt.levels) {
            queue.push({
              origin: lastS.origin, q: lastS.q,
              length: opt.length[br.level + 1], radius: lastS.radius,
              level: br.level + 1, sectionsCount: br.sectionsCount, segmentsCount: br.segmentsCount
            });
          } else {
            recordLeaf(lastS.origin, lastS.q);
          }
        }

        if (br.level === opt.levels) {
          // EZ-Tree generateLeaves along final branch level (stratified + shuffled radial angles!)
          const cnt = opt.leafCount;
          const radOff = rand();
          const hStep = (1.0 - opt.leafStart) / cnt;
          const slots = shuffled(cnt);
          const lAngRad = opt.leafAngle * Math.PI / 180;
          for (let i = 0; i < cnt; i++) {
            const tPos = clamp(opt.leafStart + (i + rand()) * hStep, 0, 0.999);
            const sIdx = Math.floor(tPos * (sections.length - 1));
            const sA = sections[sIdx], sB = sections[Math.min(sections.length - 1, sIdx + 1)];
            const alpha = tPos * (sections.length - 1) - sIdx;
            const lOrig = [
              sA.origin[0] + (sB.origin[0] - sA.origin[0]) * alpha,
              sA.origin[1] + (sB.origin[1] - sA.origin[1]) * alpha,
              sA.origin[2] + (sB.origin[2] - sA.origin[2]) * alpha
            ];
            const pQ = qSlerp(sA.q, sB.q, alpha);
            const rAng = 2.0 * Math.PI * (radOff + (slots[i] + rand(0.5, -0.5)) / cnt);
            const lQ = qNorm(qMul(pQ, qMul(qAxis(0, 1, 0, rAng), qAxis(1, 0, 0, lAngRad))));
            recordLeaf(lOrig, lQ);
          }
        } else {
          // EZ-Tree generateChildBranches (stratified height + shuffled radial slots!)
          const nextLvl = br.level + 1;
          const cnt = opt.children[br.level];
          const radOff = rand();
          const startMin = opt.start[nextLvl];
          const hStep = (1.0 - startMin) / cnt;
          const slots = shuffled(cnt);
          const bAngRad = opt.angle[nextLvl] * Math.PI / 180;
          for (let i = 0; i < cnt; i++) {
            const tPos = clamp(startMin + (i + rand()) * hStep, 0, 0.999);
            const sIdx = Math.floor(tPos * (sections.length - 1));
            const sA = sections[sIdx], sB = sections[Math.min(sections.length - 1, sIdx + 1)];
            const alpha = tPos * (sections.length - 1) - sIdx;
            const cOrig = [
              sA.origin[0] + (sB.origin[0] - sA.origin[0]) * alpha,
              sA.origin[1] + (sB.origin[1] - sA.origin[1]) * alpha,
              sA.origin[2] + (sB.origin[2] - sA.origin[2]) * alpha
            ];
            const cRad = opt.radius[nextLvl] * ((1 - alpha) * sA.radius + alpha * sB.radius);
            const pQ = qSlerp(sA.q, sB.q, alpha);
            const rAng = 2.0 * Math.PI * (radOff + (slots[i] + rand(0.5, -0.5)) / cnt);
            const cQ = qNorm(qMul(pQ, qMul(qAxis(0, 1, 0, rAng), qAxis(1, 0, 0, bAngRad))));
            const cLen = opt.length[nextLvl] * (opt.type === 'evergreen' ? (1.0 - tPos * 0.88) : 1.0);
            queue.push({
              origin: cOrig, q: cQ, length: cLen, radius: cRad,
              level: nextLvl, sectionsCount: opt.sections[nextLvl], segmentsCount: opt.segments[nextLvl]
            });
          }
        }
      }

      // Mesh EZ-Tree tapered branch rings into main solid env buffer (tag = 0.5)
      const bc = opt.barkCol;
      for (let bi = 0; bi < skelBranches.length; bi++) {
        const sb = skelBranches[bi];
        const segs = sb.segments;
        const secs = sb.sections;
        const baseV = pos.length / 3;
        for (let si = 0; si < secs.length; si++) {
          const sc = secs[si];
          const shade = 0.84 + 0.28 * (si / Math.max(1, secs.length - 1));
          for (let j = 0; j < segs; j++) {
            const ang = (j / segs) * Math.PI * 2;
            const lx = Math.cos(ang), lz = Math.sin(ang);
            const rn = qApply(sc.q, lx, 0, lz);
            pos.push(
              cx + (sc.origin[0] + rn[0] * sc.radius) * scaleFactor,
              y0 + (sc.origin[1] + rn[1] * sc.radius) * scaleFactor,
              cz + (sc.origin[2] + rn[2] * sc.radius) * scaleFactor
            );
            nrm.push(rn[0], rn[1], rn[2]);
            col.push(bc[0] * shade, bc[1] * shade, bc[2] * shade, 0.5);
          }
        }
        for (let si = 0; si < secs.length - 1; si++) {
          const r0 = baseV + si * segs, r1 = baseV + (si + 1) * segs;
          for (let j = 0; j < segs; j++) {
            const jn = (j + 1) % segs;
            idx.push(r0 + j, r0 + jn, r1 + j, r0 + jn, r1 + jn, r1 + j);
          }
        }
      }

      // Mesh EZ-Tree Double-Billboard Crossed Leaves with Rounded Canopy Normals into foliage buffer!
      const lt = opt.leafTint;
      const emitLeafQuad = (lf, rotY) => {
        const w = lf.size * scaleFactor * 0.5;
        const l = lf.size * scaleFactor;
        const qRot = rotY ? qMul(lf.q, qAxis(0, 1, 0, rotY)) : lf.q;
        const ox = cx + lf.origin[0] * scaleFactor;
        const oy = y0 + lf.origin[1] * scaleFactor;
        const oz = cz + lf.origin[2] * scaleFactor;
        const p0 = qApply(qRot, -w, l, 0);
        const p1 = qApply(qRot, -w, 0, 0);
        const p2 = qApply(qRot,  w, 0, 0);
        const p3 = qApply(qRot,  w, l, 0);
        // EZ-Tree rounded canopy normal (blends leaf facing normal + upward sunlit bias!)
        const hFrac = clamp(lf.origin[1] / (isDeciduous ? 44.0 : 48.0), 0, 1);
        const nBase = qApply(qRot, 0, 0.45, 0.85);
        const nl = Math.hypot(nBase[0], nBase[1] + 0.55, nBase[2]) || 1;
        const nVec = [nBase[0] / nl, (nBase[1] + 0.55) / nl, nBase[2] / nl];
        const sunMul = 0.62 + 0.46 * hFrac;
        const lc = [lt[0] * sunMul, lt[1] * sunMul, lt[2] * sunMul, opt.texVariant];
        pushFoliageQuad(
          [ox + p0[0], oy + p0[1], oz + p0[2]],
          [ox + p1[0], oy + p1[1], oz + p1[2]],
          [ox + p2[0], oy + p2[1], oz + p2[2]],
          [ox + p3[0], oy + p3[1], oz + p3[2]],
          [0, 1], [0, 0], [1, 0], [1, 1],
          nVec, lc
        );
      };
      for (let li = 0; li < skelLeaves.length; li++) {
        const lf = skelLeaves[li];
        emitLeafQuad(lf, 0);
        if (opt.doubleCard) emitLeafQuad(lf, Math.PI * 0.5);
      }
    };

    // Build continuous displaced terrain mesh over [-54..54] x [-54..54]
    const buildTerrainGrid = (getH, getCol, gridN, halfSpan) => {
      const N = gridN || 76;
      const S = halfSpan || 54;
      const baseV = pos.length / 3;
      const step = (S * 2) / N;
      const eps = 0.45;
      for (let iz = 0; iz <= N; iz++) {
        const z = -S + iz * step;
        for (let ix = 0; ix <= N; ix++) {
          const x = -S + ix * step;
          const y = getH(x, z);
          const hx = getH(x + eps, z) - getH(x - eps, z);
          const hz = getH(x, z + eps) - getH(x, z - eps);
          let nx = -hx, ny = 2 * eps, nz = -hz;
          const nl = Math.hypot(nx, ny, nz) || 1;
          nx /= nl; ny /= nl; nz /= nl;
          const c = getCol(x, y, z, ny);
          pos.push(x, y, z);
          nrm.push(nx, ny, nz);
          col.push(c[0], c[1], c[2], c[3]);
        }
      }
      const stride = N + 1;
      for (let iz = 0; iz < N; iz++) {
        for (let ix = 0; ix < N; ix++) {
          const a = baseV + iz * stride + ix;
          const b = a + 1;
          const c = a + stride;
          const d = c + 1;
          idx.push(a, c, b, b, c, d);
        }
      }
    };

    const snapshotRegion = (startVert) => {
      const vertCount = pos.length / 3 - startVert;
      const origY = new Float32Array(vertCount);
      const origCol = new Float32Array(vertCount * 4);
      for (let v = 0; v < vertCount; v++) {
        origY[v] = pos[(startVert + v) * 3 + 1];
        origCol[v * 4]     = col[(startVert + v) * 4];
        origCol[v * 4 + 1] = col[(startVert + v) * 4 + 1];
        origCol[v * 4 + 2] = col[(startVert + v) * 4 + 2];
        origCol[v * 4 + 3] = col[(startVert + v) * 4 + 3];
      }
      return { vertCount, origY, origCol };
    };

    const snapshotFoliageRegion = (fStartVert) => {
      const fVertCount = fPos.length / 3 - fStartVert;
      const fOrigY = new Float32Array(fVertCount);
      for (let v = 0; v < fVertCount; v++) {
        fOrigY[v] = fPos[(fStartVert + v) * 3 + 1];
      }
      return { fStartVert, fVertCount, fOrigY };
    };

    const exportFoliage = () => fIdx.length > 0 ? {
      positions: new Float32Array(fPos),
      normals: new Float32Array(fNrm),
      uvs: new Float32Array(fUV),
      colors: new Float32Array(fCol),
      indices: fPos.length / 3 > 65535 ? new Uint32Array(fIdx) : new Uint16Array(fIdx)
    } : null;

    return {
      pos, nrm, col, idx, fPos, fNrm, fUV, fCol, fIdx,
      pushTri, pushQuad, pushBox, pushSlopedBox, pushRotBox, pushBeamStrut,
      pushCylinder, pushCone,
      pushElectricPylon, pushOilTruck, pushPineTree,
      buildTerrainGrid, snapshotRegion, snapshotFoliageRegion, exportFoliage
    };
  }

  // =========================================================================
  // MAP 2: 晴空山林・高壓電塔區 (Wide-Spread Hills, Instanced Wind Grass, Mud(-20% Slow), Organic Trees & 6 Detailed 3-Arm Pylons)
  // =========================================================================
  function buildForestEnvironment(lowPoly) {
    const isLow = !!lowPoly;
    const mb = createMeshBuilder();
    const WATER_LEVEL = -10.0;
    const isWaterAt = () => false;
    const shoreSignedDist = () => -99.0;
    const getWaterDepth = () => 0.0;

    // 4 Wide-Spread Natural Valley Mud Patches (分散於廣闊山谷的 4 處有機泥地，踩入移速 -20%!)
    const mudZones = [
      { x: -10.5, z:   4.2, rx: 5.2, rz: 3.8 },
      { x:  12.2, z:  -5.5, rx: 5.4, rz: 4.0 },
      { x:   1.5, z:  18.0, rx: 5.8, rz: 3.8 },
      { x:  -8.5, z: -16.5, rx: 5.0, rz: 3.8 }
    ];
    const getMudFactor = (x, z) => {
      let best = 0.0;
      const warp = Math.sin(x * 0.36 + z * 0.28) * 0.16 + Math.cos(x * 0.24 - z * 0.42) * 0.12;
      for (let i = 0; i < mudZones.length; i++) {
        const m = mudZones[i];
        const nx = (x - m.x) / m.rx;
        const nz = (z - m.z) / m.rz;
        const d = Math.hypot(nx, nz) + warp;
        const f = 1.0 - smoothstep(0.60, 1.05, d);
        if (f > best) best = f;
      }
      return best;
    };
    const isMudAt = (x, z) => getMudFactor(x, z) > 0.42;

    // Wide sweeping navigable valley & rolling outer mountain ridges across [-56..+56]!
    const getGroundHeight = (x, z) => {
      const r = Math.hypot(x, z);
      const valley = 0.65
                   + Math.sin(x * 0.068) * Math.cos(z * 0.064) * 0.85
                   + Math.sin((x + z) * 0.045) * 0.55
                   + Math.cos((x - z * 1.1) * 0.095) * 0.25;
      // 4 broad scenic hills set wide around the 35m perimeter!
      const h1 = 4.2 * Math.exp(-((x + 30) * (x + 30) + (z + 24) * (z + 24)) / 240.0);
      const h2 = 4.8 * Math.exp(-((x - 31) * (x - 31) + (z - 22) * (z - 22)) / 260.0);
      const h3 = 3.9 * Math.exp(-((x + 32) * (x + 32) + (z - 26) * (z - 26)) / 220.0);
      const h4 = 4.4 * Math.exp(-((x - 28) * (x - 28) + (z + 29) * (z + 29)) / 250.0);
      const rim = smoothstep(32.0, 54.0, r) * 7.6;
      const mudDip = getMudFactor(x, z) * 0.24;
      const roadDist = Math.abs(x - Math.sin(z * 0.065) * 6.8);
      const roadFlat = 1.0 - smoothstep(2.0, 5.5, roadDist);
      const raw = valley * (1.0 - roadFlat * 0.42) + h1 + h2 + h3 + h4 + rim - mudDip;
      return Math.max(0.06, raw);
    };

    const getRoadFactor = (x, z) => {
      const roadDist = Math.abs(x - Math.sin(z * 0.065) * 6.8);
      return 1.0 - smoothstep(1.6, 3.3, roadDist);
    };

    // 1. Sunlit Rolling Forest Terrain Grid (alpha 0.05 = meadow grass / dry earth; alpha 0.11 = damp muddy soil!)
    mb.buildTerrainGrid(getGroundHeight, (x, y, z, ny) => {
      const mudF = getMudFactor(x, z);
      const roadF = getRoadFactor(x, z);
      const rockiness = clamp((1.0 - ny) * 5.8, 0, 1);
      const hiSun = smoothstep(1.8, 6.5, y);

      const grassPatch = 0.5 + 0.5 * Math.sin(x * 0.22 + Math.cos(z * 0.19) * 1.6);
      let r = 0.17 + grassPatch * 0.07 + hiSun * 0.06 + rockiness * 0.20;
      let g = 0.30 + grassPatch * 0.07 - hiSun * 0.03 - rockiness * 0.06;
      let b = 0.10 + rockiness * 0.11;
      let tag = 0.05;

      if (roadF > 0.01) {
        r = r * (1 - roadF) + 0.46 * roadF;
        g = g * (1 - roadF) + 0.36 * roadF;
        b = b * (1 - roadF) + 0.24 * roadF;
      }
      if (mudF > 0.01) {
        r = r * (1 - mudF) + 0.23 * mudF;
        g = g * (1 - mudF) + 0.16 * mudF;
        b = b * (1 - mudF) + 0.10 * mudF;
        tag = 0.05 + 0.065 * mudF;
      }
      return [r, g, b, tag];
    }, isLow ? 56 : 84, 56);

    // 2. 115 EZ-Tree Procedural Mountain Trees (78% Evergreen Pine + 22% Deciduous Oak, 1.6..2.4 units ≈ 20..30m vs 55m Godzilla!)
    const buildings = [];
    const wantTrees = isLow ? 42 : 115;
    let tRng = 902107;
    const tRand = () => { tRng = (tRng * 1664525 + 1013904223) >>> 0; return tRng / 4294967296; };
    const placedTrees = [];
    for (let attempt = 0; attempt < 1500 && placedTrees.length < wantTrees; attempt++) {
      const ang = tRand() * Math.PI * 2;
      const rad = 9.0 + Math.sqrt(tRand()) * 38.0;
      const tx = Math.cos(ang) * rad;
      const tz = Math.sin(ang) * rad;
      if (getRoadFactor(tx, tz) > 0.25 || getMudFactor(tx, tz) > 0.30) continue;
      let tooClose = false;
      for (const p of placedTrees) {
        if (Math.hypot(tx - p[0], tz - p[1]) < 2.6) { tooClose = true; break; }
      }
      if (tooClose) continue;
      const treeH = 1.60 + tRand() * 0.85;
      const sp = tRand() < 0.22 ? 'oak' : 'pine';
      placedTrees.push([tx, tz, treeH, sp]);
    }
    for (let i = 0; i < placedTrees.length; i++) {
      const [tx, tz, treeH, sp] = placedTrees[i];
      const gy = getGroundHeight(tx, tz);
      const startVert = mb.pos.length / 3;
      const fStartVert = mb.fPos.length / 3;
      mb.pushPineTree(tx, gy - 0.06, tz, treeH, false, isLow, sp);
      const snap = mb.snapshotRegion(startVert);
      const fSnap = mb.snapshotFoliageRegion(fStartVert);
      buildings.push({
        id: i, name: sp === 'oak' ? '山林櫟樹' : '山林松樹', kind: 'tree',
        x: tx, z: tz, baseY: gy, halfX: 0.38 * treeH, halfZ: 0.38 * treeH,
        h: treeH, maxH: treeH,
        hp: 24, maxHp: 24,
        destroyed: false, destructible: true, crushHit: 0, collapseScale: 1.0,
        heatBlue: 0, heatGold: 0,
        startVert, vertCount: snap.vertCount, origY: snap.origY, origCol: snap.origCol,
        fStartVert: fSnap.fStartVert, fVertCount: fSnap.fVertCount, fOrigY: fSnap.fOrigY
      });
    }

    // 3. 6 Tall Ultra-Detailed 3-Arm High-Voltage Transmission Towers at realistic ~60m scale (4.9 units!) spread wide across the hills!
    const pylonH = 4.9;
    const pylonCoords = [
      { x: -22.5, z: -18.5, yaw:  0.42, label: '西北山脊高壓主塔' },
      { x:  22.0, z: -17.5, yaw: -0.38, label: '東北山脊高壓主塔' },
      { x: -26.0, z:   4.0, yaw:  0.14, label: '西坡雙迴路鐵塔' },
      { x:  25.5, z:   5.0, yaw: -0.16, label: '東谷雙迴路鐵塔' },
      { x: -18.0, z:  24.5, yaw:  0.30, label: '西南林區輸電塔' },
      { x:  19.0, z:  23.8, yaw: -0.32, label: '東南山谷輸電塔' }
    ];

    // Sweeping Multi-Conductor Catenary High-Voltage Transmission Lines (3-tier twin circuit + top earth wire!)
    const linePairs = [[0, 2], [2, 4], [1, 3], [3, 5], [0, 1]];
    const pScale = pylonH / 7.8;
    const wireOffsets = isLow
      ? [{ yFrac: 0.72, side: -2.68 * pScale }, { yFrac: 0.72, side: 2.68 * pScale }]
      : [
          { yFrac: 1.01, side:  0.0 },
          { yFrac: 0.87, side: -2.15 * pScale }, { yFrac: 0.87, side:  2.15 * pScale },
          { yFrac: 0.72, side: -2.68 * pScale }, { yFrac: 0.72, side:  2.68 * pScale },
          { yFrac: 0.55, side: -2.38 * pScale }, { yFrac: 0.55, side:  2.38 * pScale }
        ];
    for (const [aIdx, bIdx] of linePairs) {
      const a = pylonCoords[aIdx], b = pylonCoords[bIdx];
      const ga = getGroundHeight(a.x, a.z), gb = getGroundHeight(b.x, b.z);
      const cA = Math.cos(a.yaw), sA = Math.sin(a.yaw);
      const cB = Math.cos(b.yaw), sB = Math.sin(b.yaw);
      const segs = isLow ? 4 : 8;
      for (const wo of wireOffsets) {
        const ax = a.x + wo.side * cA, az = a.z - wo.side * sA, ay = ga + pylonH * wo.yFrac - 0.14;
        const bx = b.x + wo.side * cB, bz = b.z - wo.side * sB, by = gb + pylonH * wo.yFrac - 0.14;
        const spanLen = Math.hypot(bx - ax, bz - az);
        const maxSag = Math.min(1.65, spanLen * 0.048);
        for (let s = 0; s < segs; s++) {
          const u0 = s / segs, u1 = (s + 1) / segs;
          const sag0 = -Math.sin(u0 * Math.PI) * maxSag;
          const sag1 = -Math.sin(u1 * Math.PI) * maxSag;
          const p0 = [ax + (bx - ax) * u0, ay + (by - ay) * u0 + sag0, az + (bz - az) * u0];
          const p1 = [ax + (bx - ax) * u1, ay + (by - ay) * u1 + sag1, az + (bz - az) * u1];
          mb.pushBeamStrut(p0, p1, 0.015, [0.15, 0.19, 0.25], 0.5);
        }
      }
    }

    const traps = [];
    for (let tIdx = 0; tIdx < pylonCoords.length; tIdx++) {
      const p = pylonCoords[tIdx];
      const gy = getGroundHeight(p.x, p.z);
      const startVert = mb.pos.length / 3;
      mb.pushElectricPylon(p.x, gy - 0.08, p.z, pylonH, p.yaw, isLow, getGroundHeight);
      const snap = mb.snapshotRegion(startVert);
      traps.push({
        id: tIdx, name: 'electricPylon_' + tIdx, label: p.label,
        kind: 'electricPylon',
        x: p.x, z: p.z, baseY: gy,
        radius: 1.25, halfX: 1.25, halfZ: 1.25,
        h: pylonH, maxH: pylonH,
        blastRadius: 6.4, damage: 55, stagger: 35, shockSec: 2.0,
        triggered: false, respawnTimer: 0, collapseScale: 1.0,
        startVert, vertCount: snap.vertCount, origY: snap.origY, origCol: snap.origCol
      });
    }

    const craters = [
      { x: -14, z: -4, r: 2.2 }, { x: 15, z: 3, r: 2.4 }, { x: 0, z: 14, r: 2.0 }
    ];

    return {
      mapId: 'forest', theme: 1, hasWater: false, lowPoly: isLow,
      spawnA: [-4.5, getGroundHeight(-4.5, -5.5), -5.5],
      spawnB: [ 4.8, getGroundHeight( 4.8,  6.5),  6.5],
      grassConfig: {
        count: isLow ? 2600 : 22000,
        span: 44.0,
        minH: 0.10,
        maxH: 0.21,
        minW: 0.028,
        maxW: 0.052,
        canGrowAt: (x, z) => getMudFactor(x, z) < 0.34 && getRoadFactor(x, z) < 0.32
      },
      foliage: mb.exportFoliage(),
      positions: new Float32Array(mb.pos),
      normals: new Float32Array(mb.nrm),
      colors: new Float32Array(mb.col),
      indices: mb.pos.length / 3 > 65535 ? new Uint32Array(mb.idx) : new Uint16Array(mb.idx),
      buildings, craters, traps, mudZones,
      isWaterAt, WATER_LEVEL, shoreSignedDist, getGroundHeight, getWaterDepth,
      getMudFactor, isMudAt
    };
  }

  // =========================================================================
  // MAP 3: 大阪城・本丸古都 (Osaka Castle Aerial Layout: Zigzag Granite Ishigaki Citadel,
  //        Emerald Moat Canal, Iconic Green-Roof & Black-Gold Tenshukaku, Miraiza Long Brick Building,
  //        SW Japanese Pond Garden, Sakuramon Bridge & 360° Lush Park Forest Ring!)
  // =========================================================================
  function buildHimejiEnvironment(lowPoly) {
    const isLow = !!lowPoly;
    const mb = createMeshBuilder();
    const WATER_LEVEL = -0.35;
    const HONMARU_Y = 1.65;

    // Honmaru Island SDF matching top-down Osaka Castle bird's-eye plan (exact alignment with stone walls!)
    // North wing: x ∈ [-10.7, +13.7], z ∈ [-15.8, -1.0]
    // South wing: x ∈ [-15.0, +13.7], z ∈ [-3.4, +13.1]
    const honmaruSignedDist = (x, z) => {
      const northWing = Math.max(Math.abs(x - 1.5) - 12.2, Math.abs(z + 8.4) - 7.4);
      const southWing = Math.max(Math.abs(x + 0.65) - 14.35, Math.abs(z - 4.85) - 8.25);
      return Math.min(northWing, southWing);
    };

    // 360° Complete Deep Moat Canal SDF (> 0 inside shimmering water all the way around Honmaru, including South!)
    // Continuous visual water mesh flows right underneath North Gokurakubashi piers while stopping cleanly at South Sakuramon stone causeway!
    const moatWaterDist = (x, z) => {
      const onSouthBridge = (Math.abs(x - 2.2) < 2.20 && z > 12.2 && z < 23.4);
      if (onSouthBridge) return -2.6;
      const hd = honmaruSignedDist(x, z);
      return 4.7 - Math.abs(hd - 5.4);
    };
    const shoreSignedDist = (x, z) => {
      const onSouthBridge = (Math.abs(x - 2.2) < 2.35 && z > 12.2 && z < 23.6);
      const onNorthBridge = (Math.abs(x - 1.5) < 1.85 && z < -15.0 && z > -26.2);
      if (onSouthBridge || onNorthBridge) return -2.6;
      const hd = honmaruSignedDist(x, z);
      // Unbroken 360° wide deep canal encircling all 4 sides of Honmaru (hd ∈ [0.7, 10.1])
      const moatBand = 4.7 - Math.abs(hd - 5.4);
      return moatBand; // > 0 inside moat water!
    };

    const isWaterAt = (x, z) => shoreSignedDist(x, z) > 0;

    // SW Japanese Garden Pond inside Honmaru (x ≈ -9.4, z ≈ +5.2)
    const gardenPondDist = (x, z) => {
      const dx = (x + 9.4) / 3.6, dz = (z - 5.2) / 2.8;
      return 1.0 - Math.hypot(dx, dz); // > 0 inside pond
    };

    const getGroundHeight = (x, z) => {
      // Solid level Sakuramon Stone Bridge across South Canal (z ∈ [12.5..22.8] flush at HONMARU_Y, gentle outer ramp 22.8..25.6!)
      if (Math.abs(x - 2.2) < 2.35 && z >= 12.4 && z <= 25.6) {
        if (z <= 22.8) return HONMARU_Y;
        const u = clamp((25.6 - z) / (25.6 - 22.8), 0, 1);
        return 0.20 + (HONMARU_Y - 0.20) * smoothstep(0.0, 1.0, u);
      }
      // North Gokurakubashi Bridge across North Canal
      if (Math.abs(x - 1.5) < 1.85 && z <= -15.0 && z >= -26.8) {
        if (z >= -24.6) return HONMARU_Y;
        const u = clamp((z + 26.8) / (-24.6 + 26.8), 0, 1);
        return 0.20 + (HONMARU_Y - 0.20) * smoothstep(0.0, 1.0, u);
      }
      const hd = honmaruSignedDist(x, z);
      if (hd <= 0.0) {
        const gp = gardenPondDist(x, z);
        if (gp > 0.0) return HONMARU_Y - 0.32 * smoothstep(0.0, 0.65, gp);
        return HONMARU_Y;
      }
      const sd = shoreSignedDist(x, z);
      if (sd > 0.0) {
        // +30% deeper canal seabed (plunge to -1.93m below 0 / ~1.58m water depth!)
        return -0.78 - 1.15 * smoothstep(0.0, 1.8, sd);
      }
      // Steep battered drop between Honmaru edge and deep canal
      if (hd < 1.2) {
        return HONMARU_Y * (1.0 - smoothstep(0.0, 1.1, hd)) - 0.78 * smoothstep(0.0, 1.1, hd);
      }
      // Outer Osaka Castle Park gentle lush ground
      return 0.18 + Math.sin(x * 0.06) * Math.cos(z * 0.06) * 0.14;
    };

    const getWaterDepth = (x, z) => isWaterAt(x, z) ? Math.max(0, WATER_LEVEL - getGroundHeight(x, z)) : 0.0;

    // 1. Terrain Grid (keeps bridge deck recessed below bridge meshes; under North Gokurakubashi plunges to full canal depth!)
    const getTerrainGridH = (x, z) => {
      if (Math.abs(x - 2.2) < 2.45 && z >= 12.6 && z <= 23.4) return -0.85;
      if (Math.abs(x - 1.5) < 2.15 && z <= -15.6 && z >= -24.8) return -1.85;
      return getGroundHeight(x, z);
    };
    mb.buildTerrainGrid(getTerrainGridH, (x, y, z) => {
      if (y < -0.15) return [0.05, 0.11, 0.08, 0.05]; // Deep emerald canal bed
      const hd = honmaruSignedDist(x, z);
      if (hd <= 0.35) {
        if (gardenPondDist(x, z) > 0.02) return [0.09, 0.18, 0.14, 0.05];
        if (x > -0.5 && x < 7.8 && z > -14.2 && z < -6.8) {
          return [0.20, 0.29, 0.11, 0.05];
        }
        if ((x < -5.8 && z > 0.5) || hd > -1.8) {
          return [0.17, 0.26, 0.10, 0.05];
        }
        return [0.55, 0.50, 0.41, 0.05];
      }
      // Outer Osaka Castle Park: deep olive-forest turf + clean gravel promenade ringing the canal!
      const ringDist = Math.abs(hd - 12.2);
      const isOuterWalk = ringDist < 1.7 || (Math.abs(x - 2.2) < 2.8 && z > 22.0 && z < 36.0) || (x > 16.0 && z > 20.0 && Math.hypot(x - 22.0, z - 27.5) < 6.5);
      if (isOuterWalk) return [0.52, 0.47, 0.38, 0.05];
      const gVar = 0.5 + 0.5 * Math.sin(x * 0.16 + Math.cos(z * 0.14));
      const earthMix = smoothstep(0.55, 0.95, 0.5 + 0.5 * Math.cos(x * 0.09 - z * 0.11)) * 0.32;
      const gr = (0.14 + gVar * 0.04) * (1 - earthMix) + 0.32 * earthMix;
      const gg = (0.23 + gVar * 0.05) * (1 - earthMix) + 0.28 * earthMix;
      const gb = (0.08 + gVar * 0.02) * (1 - earthMix) + 0.15 * earthMix;
      return [gr, gg, gb, 0.05];
    }, isLow ? 56 : 92, 54);

    // 2. Precision-Aligned Battered Granite Stone Fortress Walls (花崗岩石垣 — 100%對齊本丸邊界，無懸空破圖!)
    const ishigakiWall = [0.45, 0.43, 0.39];
    const ishigakiTop  = [0.53, 0.50, 0.45];
    const wallBot = -2.05, wallH = HONMARU_Y - wallBot + 0.03;
    // South wall (flush left & right of Sakuramon Gate!)
    mb.pushSlopedBox(-7.6, wallBot, 13.0, 8.2, 1.8, 7.4, 0.95, wallH, ishigakiWall, ishigakiTop, 0.5);
    mb.pushSlopedBox( 9.2, wallBot, 13.0, 5.4, 1.8, 4.6, 0.95, wallH, ishigakiWall, ishigakiTop, 0.5);
    // North wall (flush from x=-10.7 to x=+13.7!)
    mb.pushSlopedBox( 1.5, wallBot, -15.7, 13.0, 1.9, 12.2, 1.0, wallH, ishigakiWall, ishigakiTop, 0.5);
    // East straight wall (flush at x=+13.7 from z=-15.8 to z=+13.1!)
    mb.pushSlopedBox(13.6, wallBot, -1.35, 1.9, 15.2, 1.0, 14.45, wallH, ishigakiWall, ishigakiTop, 0.5);
    // West stepped walls (exact T-shape: SW wing at x=-14.9, shoulder at z=-3.4, NW Tenshukaku flank at x=-10.6!)
    mb.pushSlopedBox(-14.8, wallBot,  4.85, 1.9, 9.0, 1.0, 8.25, wallH, ishigakiWall, ishigakiTop, 0.5);
    mb.pushSlopedBox(-12.7, wallBot, -3.4,  3.0, 1.8, 2.2, 0.95, wallH, ishigakiWall, ishigakiTop, 0.5);
    mb.pushSlopedBox(-10.5, wallBot, -9.6,  1.9, 7.0, 1.0, 6.2,  wallH, ishigakiWall, ishigakiTop, 0.5);
    // Authentic Lower Yamazatomaru Terrace (山里丸下層石垣平台) tucked beside NW Tenshukaku flank!
    mb.pushSlopedBox(-12.8, wallBot, -11.4, 2.6, 4.6, 1.9, 3.8, 2.75, [0.42, 0.40, 0.36], [0.46, 0.44, 0.38], 0.5);
    // (Note: osaka-jo.glb already includes the authentic front Kinmeisui Well stone terrace & stairs — no duplicate stone box!)

    // Zero-Clip Solid Stone Sakuramon Causeway Bridge (櫻門花崗岩巨石橋 — 頂面齊平本丸高台、兩側斜坡石垣直落深水運河!)
    const brH = HONMARU_Y - wallBot;
    mb.pushSlopedBox(2.2, wallBot, 17.8, 2.75, 5.75, 2.15, 5.25, brH, ishigakiWall, [0.58, 0.54, 0.46], 0.5);
    // Clean Stone Bridge Parapet Curbs (左右護欄石墩) + Outer Approach Ramp connecting flush to South Promenade!
    mb.pushBox(0.18, HONMARU_Y, 17.8, 0.18, 0.24, 5.15, [0.50, 0.48, 0.44], [0.58, 0.56, 0.51], 0.5);
    mb.pushBox(4.22, HONMARU_Y, 17.8, 0.18, 0.24, 5.15, [0.50, 0.48, 0.44], [0.58, 0.56, 0.51], 0.5);
    // Sloped outer stone ramp (z = 22.8 -> 25.6) so kaiju walk smoothly up onto Sakuramon Bridge!
    for (let rs = 0; rs < 4; rs++) {
      const z0 = 23.0 + rs * 0.65;
      const rh = (HONMARU_Y - 0.20) * (1.0 - (rs + 0.5) / 4.2) + 0.20;
      mb.pushBox(2.2, 0.0, z0 + 0.32, 2.18, rh, 0.36, [0.52, 0.49, 0.44], [0.58, 0.54, 0.46], 0.5);
    }
    // North Gokurakubashi Bridge (北側極樂橋 — 實景水泥古代風格假木橋：纖細混擬土橋墩架空於深水運河之上，兩側仿木欄干與擬寶珠橋柱!)
    {
      const gx = 1.5, gzMid = -20.1, gHalfLen = 4.75, gHalfW = 1.38;
      const deckBot = HONMARU_Y - 0.24;
      const concLight = [0.64, 0.62, 0.58];
      const concMid   = [0.52, 0.50, 0.47];
      const concDeck  = [0.46, 0.45, 0.43];
      const fauxWood  = [0.40, 0.32, 0.24];
      const fauxWoodDk= [0.28, 0.22, 0.17];
      const bronzeCap = [0.22, 0.20, 0.16];
      // Main concrete deck slab & darker weathered pedestrian surface
      mb.pushBox(gx, deckBot, gzMid, gHalfW, 0.24, gHalfLen, concLight, concLight, 0.5);
      mb.pushBox(gx, HONMARU_Y - 0.01, gzMid, gHalfW - 0.22, 0.03, gHalfLen - 0.04, concDeck, concDeck, 0.5);
      // Longitudinal concrete girder beams underneath deck
      mb.pushBox(gx - 0.78, deckBot - 0.18, gzMid, 0.16, 0.18, gHalfLen - 0.2, concMid, concMid, 0.5);
      mb.pushBox(gx + 0.78, deckBot - 0.18, gzMid, 0.16, 0.18, gHalfLen - 0.2, concMid, concMid, 0.5);
      // Two pairs of slender concrete T-piers rising from deep canal bed through flowing water
      for (const pz of [-18.3, -21.9]) {
        const pierH = (deckBot - 0.18) - wallBot;
        mb.pushBox(gx - 0.78, wallBot, pz, 0.20, pierH, 0.22, concLight, concLight, 0.5);
        mb.pushBox(gx + 0.78, wallBot, pz, 0.20, pierH, 0.22, concLight, concLight, 0.5);
        // Horizontal pier cross-beam cap right beneath the girders
        mb.pushBox(gx, deckBot - 0.40, pz, gHalfW - 0.12, 0.22, 0.26, concLight, concMid, 0.5);
      }
      // Stone-concrete bank abutments at both ends (flanking water cleanly without blocking middle canal!)
      mb.pushBox(gx, wallBot, -15.45, gHalfW + 0.12, HONMARU_Y - wallBot, 0.45, ishigakiWall, concLight, 0.5);
      mb.pushBox(gx, wallBot, -24.75, gHalfW + 0.12, HONMARU_Y - wallBot, 0.52, ishigakiWall, concLight, 0.5);
      // Gentle outer concrete approach ramp (z = -24.9 -> -26.8) connecting down to North outer park path
      for (let rs = 0; rs < 4; rs++) {
        const z0 = -25.15 - rs * 0.48;
        const rh = (HONMARU_Y - 0.20) * (1.0 - (rs + 0.5) / 4.2) + 0.20;
        mb.pushBox(gx, 0.0, z0, gHalfW + 0.04, rh, 0.26, concMid, concLight, 0.5);
      }
      // Traditional Japanese Faux-Wood Concrete Railings (左右仿古木欄干：底檻、中橫木、上扶手、柱與擬寶珠!)
      for (const side of [-1, 1]) {
        const rx = gx + side * (gHalfW - 0.11);
        // Low concrete curb + two faux-wood horizontal rails (top handrail & mid rail)
        mb.pushBox(rx, HONMARU_Y, gzMid, 0.10, 0.10, gHalfLen, concLight, concLight, 0.5);
        mb.pushBox(rx, HONMARU_Y + 0.24, gzMid, 0.06, 0.07, gHalfLen, fauxWood, fauxWood, 0.5);
        mb.pushBox(rx, HONMARU_Y + 0.46, gzMid, 0.085, 0.08, gHalfLen + 0.06, fauxWood, fauxWoodDk, 0.5);
        // Vertical balustrade posts + giboshi ornamental caps on end/mid posts
        for (let pi = 0; pi <= 6; pi++) {
          const pz = -15.55 - pi * ((gHalfLen * 2 - 0.4) / 6);
          const isMajor = (pi === 0 || pi === 3 || pi === 6);
          const postW = isMajor ? 0.11 : 0.065;
          const postH = isMajor ? 0.58 : 0.48;
          mb.pushBox(rx, HONMARU_Y + 0.06, pz, postW, postH, postW, fauxWoodDk, fauxWood, 0.5);
          if (isMajor) {
            mb.pushBox(rx, HONMARU_Y + 0.64, pz, 0.085, 0.11, 0.085, bronzeCap, bronzeCap, 0.5);
          }
        }
      }
    }

    // Japanese Garden Pond Mossy Granite Boulders (西南日本庭園池塘水體改由統一 WATER_FS 繪製，此處僅留景石!)
    const gardenRocks = [[-12.2, 4.4, 0.55], [-11.4, 7.2, 0.48], [-6.8, 6.6, 0.52], [-7.6, 3.0, 0.44]];
    for (const [rx, rz, rs] of gardenRocks) {
      mb.pushSlopedBox(rx, HONMARU_Y - 0.1, rz, rs * 1.2, rs, rs * 0.7, rs * 0.6, rs * 0.85, [0.36, 0.38, 0.34], [0.42, 0.46, 0.38], 0.5);
    }

    const buildings = [];

    // 2b) Destructible Physical Sakuramon Main Gatehouse (櫻門城門 — 具備實體碰撞防穿模，且可被怪獸撞毀坍塌通過!)
    {
      const startVert = mb.pos.length / 3;
      mb.pushBox(-0.25, HONMARU_Y, 12.6, 0.85, 1.15, 0.85, ishigakiWall, ishigakiTop, 0.5);
      mb.pushBox( 4.65, HONMARU_Y, 12.6, 0.85, 1.15, 0.85, ishigakiWall, ishigakiTop, 0.5);
      mb.pushBox( 2.2, HONMARU_Y + 0.95, 12.6, 3.4, 0.52, 0.95, [0.88, 0.86, 0.82], [0.22, 0.44, 0.38], 0.5);
      mb.pushSlopedBox(2.2, HONMARU_Y + 1.45, 12.6, 3.9, 1.45, 2.8, 0.35, 0.52, [0.20, 0.42, 0.36], [0.25, 0.48, 0.42], 0.5);
      const snap = mb.snapshotRegion(startVert);
      buildings.push({
        id: buildings.length, name: '大阪城・櫻門', kind: 'gate',
        x: 2.2, z: 12.6, baseY: HONMARU_Y, halfX: 3.55, halfZ: 1.05,
        h: 2.02, maxH: 2.02, hp: 55, maxHp: 55,
        destroyed: false, destructible: true, crushHit: 0, collapseScale: 1.0,
        heatBlue: 0, heatGold: 0,
        startVert, vertCount: snap.vertCount, origY: snap.origY, origCol: snap.origCol
      });
    }

    // 3. HERO LANDMARK 1: REAL OSAKA CASTLE TENSHUKAKU GLB (osaka-jo.glb — 55m authentic scale ≈ 5.1 units, same height as Godzilla, with real gold tigers, cranes, copper tiles & stonework!)
    const glbInstances = [];
    const addOsakaGlb = (model, name, x, z, yaw, targetH, hx, hz, hp) => {
      const gy = getGroundHeight(x, z);
      const inst = { model, x, y: gy, z, yaw, targetH, collapseScale: 1.0, heat: 0.0 };
      glbInstances.push(inst);
      buildings.push({
        id: buildings.length, name, kind: 'glb', isGlb: true, glbRef: inst,
        x, z, baseY: gy, halfX: hx, halfZ: hz,
        h: targetH, maxH: targetH, hp, maxHp: hp,
        destroyed: false, destructible: true, crushHit: 0, collapseScale: 1.0,
        heatBlue: 0, heatGold: 0,
        startVert: 0, vertCount: 0, origY: null, origCol: null
      });
    };
    // Positioned cleanly centered at the North-West Honmaru plaza axis facing South toward Sakuramon! (High landmark HP: 850)
    addOsakaGlb('osaka-jo', '大阪城・天守閣', -2.4, -10.5, 0.0, 5.15, 3.2, 3.8, 850);

    // 4. HERO LANDMARK 2: LONG LOW HISTORIC BRICK BUILDING (ミライザ大阪城 / 舊第四師團司令部 — 東側矮長紅棕磚西洋城樓!)
    {
      const mx = 10.0, mz = -2.2, gy = HONMARU_Y;
      const startVert = mb.pos.length / 3;
      const brickCol = [0.34, 0.19, 0.13];
      const brickDark = [0.25, 0.14, 0.10];
      const creamTrim = [0.64, 0.58, 0.48];
      const roofDark  = [0.16, 0.15, 0.14];
      // Main long low symmetrical wings (16.4 units long × 4.4 wide × 1.85 tall — authentic low-slung silhouette!)
      mb.pushBox(mx, gy, mz, 2.20, 1.85, 8.2, brickCol, roofDark, 1.0);
      mb.pushBox(mx, gy + 1.80, mz, 2.28, 0.14, 8.28, creamTrim, creamTrim, 0.5);
      mb.pushBox(mx, gy + 0.92, mz, 2.24, 0.09, 8.24, creamTrim, creamTrim, 0.5);
      // Central raised medieval-revival entrance tower pavilion
      mb.pushBox(mx - 0.15, gy, mz, 2.55, 2.65, 2.25, brickDark, roofDark, 1.0);
      mb.pushBox(mx - 0.15, gy + 2.58, mz, 2.64, 0.16, 2.34, creamTrim, creamTrim, 0.5);
      // North & South slightly projecting corner wing pavilions
      mb.pushBox(mx - 0.10, gy, mz - 6.8, 2.45, 2.15, 1.80, brickDark, roofDark, 1.0);
      mb.pushBox(mx - 0.10, gy, mz + 6.8, 2.45, 2.15, 1.80, brickDark, roofDark, 1.0);
      mb.pushBox(mx - 0.10, gy + 2.08, mz - 6.8, 2.52, 0.12, 1.88, creamTrim, creamTrim, 0.5);
      mb.pushBox(mx - 0.10, gy + 2.08, mz + 6.8, 2.52, 0.12, 1.88, creamTrim, creamTrim, 0.5);

      const snap = mb.snapshotRegion(startVert);
      buildings.push({
        id: buildings.length, name: '舊第四師團司令部（Miraiza）', kind: 'historic_long',
        x: mx, z: mz, baseY: gy, halfX: 2.60, halfZ: 8.35,
        h: 2.75, maxH: 2.75, hp: 580, maxHp: 580,
        destroyed: false, destructible: true, crushHit: 0, collapseScale: 1.0,
        heatBlue: 0, heatGold: 0,
        startVert, vertCount: snap.vertCount, origY: snap.origY, origCol: snap.origCol
      });
    }

    // 5. FULL SPRING PINK SAKURA OSAKA CASTLE PARK (185 Desktop / 72 Mobile EZ-Tree Sakura — Honmaru Garden + Full 360° Outer Park Sakura Ring!)
    const treePlacements = [];
    // 5a) Bird's-Eye Matched Honmaru Sakura Clusters: dense SW Japanese Pond Garden + East lawn tree-line + North keep backdrop + Plaza islands!
    const honmaruTrees = [
      // Dense SW Japanese Pond Garden sakura canopy
      [-13.5, 2.0, 1.95, 'sakura'], [-14.2, 5.2, 2.10, 'sakura'], [-13.6, 8.8, 2.05, 'sakura'],
      [-10.8, 9.8, 1.90, 'sakura'], [ -8.2, 9.5, 1.85, 'sakura'], [ -6.2, 7.6, 1.65, 'sakura'],
      [-11.8, 1.2, 1.75, 'sakura'], [ -8.4, 1.8, 1.65, 'sakura'], [-12.2, 6.2, 1.80, 'sakura'],
      // East sakura belt bordering the NE green lawn & North of Miraiza
      [ 11.4, -12.8, 2.00, 'sakura'], [ 11.8, -9.2, 1.95, 'sakura'], [ 10.6, -6.4, 1.75, 'sakura'],
      // Dense sakura belts flanking West Yamazatomaru & East slope right beside Osaka Castle Keep
      [ -8.8, -13.5, 2.05, 'sakura'], [ -8.4, -10.2, 2.10, 'sakura'], [ -8.6,  -7.2, 1.95, 'sakura'],
      [ -9.0,  -4.6, 1.85, 'sakura'], [ -6.8, -14.6, 1.95, 'sakura'], [  1.2, -13.4, 1.95, 'sakura'],
      [  0.8, -10.2, 1.90, 'sakura'], [  1.4,  -7.4, 1.85, 'sakura'], [  6.2, -14.4, 1.85, 'sakura'],
      // Sculpted sakura tree islands along Honmaru Plaza
      [ -4.6, -3.6, 1.45, 'sakura'], [ -1.8, -3.8, 1.40, 'sakura'], [  3.6, -2.5, 1.55, 'sakura'],
      [  5.2,  1.2, 1.50, 'sakura'], [  4.8,  6.8, 1.65, 'sakura'], [ -3.6,  8.8, 1.55, 'sakura'],
      [  8.8, 10.6, 1.80, 'sakura'], [-12.6, -1.6, 1.85, 'sakura']
    ];
    for (const t of honmaruTrees) treePlacements.push(t);

    // 5b) Dense 360° Outer Osaka Castle Park Full-Bloom Sakura Forest ringing the Moat Canal!
    let pRng = 771903;
    const pRand = () => { pRng = (pRng * 1664525 + 1013904223) >>> 0; return pRng / 4294967296; };
    const wantTotalTrees = isLow ? 72 : 185;
    for (let att = 0; att < 2800 && treePlacements.length < wantTotalTrees; att++) {
      const ang = pRand() * Math.PI * 2;
      const rad = 24.5 + Math.sqrt(pRand()) * 24.5;
      const tx = Math.cos(ang) * rad;
      const tz = Math.sin(ang) * rad;
      if (Math.abs(tx) > 49 || Math.abs(tz) > 49) continue;
      if (shoreSignedDist(tx, tz) > -0.6) continue;
      // Keep South Sakuramon approach & SE Hokoku Shrine courtyard clear
      if (Math.abs(tx - 2.2) < 3.2 && tz > 16.0 && tz < 35.0) continue;
      if (Math.hypot(tx - 21.5, tz - 26.5) < 5.0) continue;
      let tooClose = false;
      for (const p of treePlacements) {
        if (Math.hypot(tx - p[0], tz - p[1]) < (isLow ? 2.9 : 1.95)) { tooClose = true; break; }
      }
      if (tooClose) continue;
      const th = 2.10 + pRand() * 1.45;
      const sp = 'sakura';
      treePlacements.push([tx, tz, th, sp]);
    }
    for (let i = 0; i < treePlacements.length; i++) {
      const [tx, tz, th, sp] = treePlacements[i];
      const gy = getGroundHeight(tx, tz);
      const startVert = mb.pos.length / 3;
      const fStartVert = mb.fPos.length / 3;
      mb.pushPineTree(tx, gy - 0.06, tz, th, sp === 'sakura', isLow, sp);
      const snap = mb.snapshotRegion(startVert);
      const fSnap = mb.snapshotFoliageRegion(fStartVert);
      buildings.push({
        id: buildings.length, name: sp === 'sakura' ? '大阪城櫻樹' : (sp === 'oak' ? '公園闊葉樹' : '城園古松'), kind: 'tree',
        x: tx, z: tz, baseY: gy, halfX: 0.36 * th, halfZ: 0.36 * th,
        h: th, maxH: th, hp: 24, maxHp: 24,
        destroyed: false, destructible: true, crushHit: 0, collapseScale: 1.0,
        heatBlue: 0, heatGold: 0,
        startVert, vertCount: snap.vertCount, origY: snap.origY, origCol: snap.origCol,
        fStartVert: fSnap.fStartVert, fVertCount: fSnap.fVertCount, fOrigY: fSnap.fOrigY
      });
    }

    // 6. Outer SE Corner Hokoku Shrine (豐國神社 — matches bottom-right corner of Google Maps screenshot using free GLB Torii & Temple Hall!)
    addOsakaGlb('torii-gate', '豐國神社鳥居', 22.8, 29.8, -0.35, 1.55, 1.0, 0.45, 45);
    addOsakaGlb('temple-hall-01', '豐國神社本殿', 19.6, 25.4, -0.35, 2.85, 2.1, 1.9, 110);

    // 7. Interactive Traps (Park Utility Power Pylons & Service Fuel Tankers outside the inner plaza)
    const traps = [];
    const osakaTraps = [
      { kind: 'electricPylon', x: -13.0, z: 11.0, yaw: 0.25, label: '西隅高壓電塔' },
      { kind: 'electricPylon', x:  11.8, z: 10.8, yaw: -0.25, label: '東隅高壓電塔' },
      { kind: 'oilTruck', x: -4.2, z: 26.2, yaw: 0.12, label: '櫻門外油罐車' },
      { kind: 'oilTruck', x:  9.2, z: 26.0, yaw: 3.05, label: '南濠大道油罐車' }
    ];
    for (let tIdx = 0; tIdx < osakaTraps.length; tIdx++) {
      const td = osakaTraps[tIdx];
      const gy = getGroundHeight(td.x, td.z);
      const startVert = mb.pos.length / 3;
      if (td.kind === 'electricPylon') mb.pushElectricPylon(td.x, gy - 0.08, td.z, 4.2, td.yaw, isLow, getGroundHeight);
      else mb.pushOilTruck(td.x, gy, td.z, td.yaw);
      const snap = mb.snapshotRegion(startVert);
      traps.push({
        id: tIdx, name: td.kind + '_' + tIdx, label: td.label, kind: td.kind,
        x: td.x, z: td.z, baseY: gy,
        radius: td.kind === 'electricPylon' ? 1.25 : 0.95,
        halfX: td.kind === 'electricPylon' ? 1.25 : 0.95,
        halfZ: td.kind === 'electricPylon' ? 1.25 : 0.95,
        h: td.kind === 'electricPylon' ? 4.4 : 1.1,
        maxH: td.kind === 'electricPylon' ? 4.4 : 1.1,
        blastRadius: td.kind === 'electricPylon' ? 6.0 : 4.4,
        damage: td.kind === 'electricPylon' ? 55 : 80,
        stagger: td.kind === 'electricPylon' ? 35 : 32,
        shockSec: td.kind === 'electricPylon' ? 2.0 : 0,
        triggered: false, respawnTimer: 0, collapseScale: 1.0,
        startVert, vertCount: snap.vertCount, origY: snap.origY, origCol: snap.origCol
      });
    }

    return {
      mapId: 'himeji', theme: 2, hasWater: true, lowPoly: isLow,
      spawnA: [ 2.4, HONMARU_Y,  8.5],
      spawnB: [-2.2, HONMARU_Y, -1.5],
      grassConfig: {
        count: isLow ? 1400 : 8500,
        span: 44.0,
        minH: 0.08,
        maxH: 0.17,
        minW: 0.025,
        maxW: 0.048,
        canGrowAt: (x, z) => {
          const hd = honmaruSignedDist(x, z);
          if (hd <= 0.0) {
            if (gardenPondDist(x, z) > -0.05) return false;
            return (x > -0.4 && x < 7.6 && z > -14.0 && z < -7.0) || (x < -5.8 && z > 0.8);
          }
          return shoreSignedDist(x, z) < -1.0 && Math.abs(hd - 10.6) > 2.1;
        }
      },
      foliage: mb.exportFoliage(),
      glbInstances,
      glbModelNames: ['osaka-jo', 'torii-gate', 'temple-hall-01'],
      positions: new Float32Array(mb.pos),
      normals: new Float32Array(mb.nrm),
      colors: new Float32Array(mb.col),
      indices: mb.pos.length / 3 > 65535 ? new Uint32Array(mb.idx) : new Uint16Array(mb.idx),
      buildings, craters: [{ x: 0.5, z: 5.5, r: 2.0 }], traps,
      isWaterAt, WATER_LEVEL, shoreSignedDist, moatWaterDist,
      pondSurface: { cx: -9.4, cz: 5.2, rx: 3.35, rz: 2.55, y: HONMARU_Y - 0.14 },
      getGroundHeight, getWaterDepth
    };
  }

  // =========================================================================
  // MAP 4: 摩天大都會（紐約風 — Towering Glass Skyscrapers & Urban Canyons）
  // =========================================================================
  function buildMetropolisEnvironment(lowPoly) {
    const isLow = !!lowPoly;
    const mb = createMeshBuilder();
    const WATER_LEVEL = -10.0;
    const isWaterAt = () => false;
    const shoreSignedDist = () => -99.0;
    const getGroundHeight = () => 0.0;
    const getWaterDepth = () => 0.0;

    // 1. Manhattan Grid Asphalt Avenues & Sidewalks
    mb.buildTerrainGrid(() => 0.0, (x, y, z) => {
      const onMainAveX = Math.abs(x) < 4.6 || Math.abs(Math.abs(x) - 18.0) < 3.6;
      const onMainAveZ = Math.abs(z) < 4.6 || Math.abs(Math.abs(z) - 18.0) < 3.6;
      if (onMainAveX || onMainAveZ) {
        // Subtle yellow center lane dash on main avenues
        const centerX = Math.abs(x) < 0.22 && (Math.abs(z) % 4.0) < 1.8;
        const centerZ = Math.abs(z) < 0.22 && (Math.abs(x) % 4.0) < 1.8;
        if (centerX || centerZ) return [0.82, 0.68, 0.22, 0.05];
        return [0.16, 0.17, 0.19, 0.05];
      }
      return [0.34, 0.35, 0.37, 0.05]; // Concrete city block sidewalks
    }, isLow ? 40 : 64, 54);

    // 2. Authentic New York Midtown Manhattan & Times-Square Night Skyline (GLB Models via Three.js GLTFLoader!)
    const buildings = [];
    const glbInstances = [];
    const addMetroGlb = (model, name, x, z, yaw, targetH, hx, hz, hp, destructible = true) => {
      const inst = { model, x, y: 0.0, z, yaw, targetH, collapseScale: 1.0, heat: 0.0 };
      glbInstances.push(inst);
      if (destructible) {
        buildings.push({
          id: buildings.length, name, kind: 'glb', isGlb: true, glbRef: inst,
          x, z, baseY: 0.0, halfX: hx, halfZ: hz,
          h: targetH, maxH: targetH, hp, maxHp: hp,
          destroyed: false, destructible: true, crushHit: 0, collapseScale: 1.0,
          heatBlue: 0, heatGold: 0,
          startVert: 0, vertCount: 0, origY: null, origCol: null
        });
      }
    };

    // Towering NY Glass Supertall Skyscrapers (only 2,970 tris each -> super fast even on mobile!)
    const supertalls = isLow
      ? [
          [-10.5, -10.5, 0.0, 15.8, '帝國尖塔摩天樓'], [ 10.5, -10.5, 1.57, 14.2, '中城玻璃雙塔'],
          [-10.5,  10.5, 3.14, 13.6, '第五大道金融大廈'], [ 10.5,  10.5, -1.57, 16.5, '世紀貿易摩天樓'],
          [-26.5, -12.5, 0.0, 14.8, '哈德遜河高樓'], [ 26.5, -12.5, 1.57, 15.2, '東河玻璃摩天樓'],
          [-26.5,  14.5, 0.0, 13.8, '西城金融中心'], [ 26.5,  14.5, 3.14, 15.6, '曼哈頓雙尖塔']
        ]
      : [
          [-10.5, -10.5, 0.0, 16.0, '帝國尖塔摩天樓'], [ 10.5, -10.5, 1.57, 14.4, '中城玻璃雙塔'],
          [-10.5,  10.5, 3.14, 13.8, '第五大道金融大廈'], [ 10.5,  10.5, -1.57, 16.8, '世紀貿易摩天樓'],
          [-10.5, -26.5, 1.57, 14.6, '北區玻璃大廈'], [ 10.5, -26.5, 0.0, 15.8, '北中城高塔'],
          [-10.5,  26.5, 3.14, 13.4, '時代廣場高塔'], [ 10.5,  26.5, -1.57, 15.2, '南城摩天大廈'],
          [-26.5, -10.5, 0.0, 15.0, '哈德遜河高樓'], [-26.5,  10.5, 1.57, 13.6, '西城金融中心'],
          [ 26.5, -10.5, 3.14, 15.4, '東河玻璃摩天樓'], [ 26.5,  10.5, -1.57, 14.2, '中央公園大廈'],
          [-26.5, -26.5, 0.0, 16.4, '西北天際線高塔'], [ 26.5,  26.5, 1.57, 17.2, '曼哈頓雙尖塔']
        ];
    for (const [sx, sz, syaw, sh, sname] of supertalls) {
      addMetroGlb('glass-supertall-01', sname, sx, sz, syaw, sh, 2.6, 2.6, 155, true);
    }

    // Neon Times-Square Mixed-Use Highrises & Corner Landmarks flanking the Central Crossroads!
    addMetroGlb('corner-tower-01', '時代廣場圓筒地標', -9.2, -19.2, 0.5, 9.8, 2.4, 2.4, 145, true);
    addMetroGlb('corner-tower-01', '百老匯霓虹中心',    9.2,  19.2, -2.6, 10.4, 2.4, 2.4, 145, true);

    const neonHighrises = isLow
      ? [
          [-18.8,  10.5, Math.PI * 0.5, 7.6], [ 18.8, -10.5, -Math.PI * 0.5, 8.2],
          [ 10.5, -18.8, 0.0, 7.8]
        ]
      : [
          [-18.8,  10.5, Math.PI * 0.5, 7.8], [ 18.8, -10.5, -Math.PI * 0.5, 8.4],
          [ 10.5, -18.8, 0.0, 8.0],           [-10.5,  18.8, Math.PI, 7.4],
          [-26.5,  26.5, 0.78, 9.0],          [ 26.5, -26.5, -2.35, 8.8]
        ];
    for (const [nx, nz, nyaw, nh] of neonHighrises) {
      addMetroGlb('mixed-use-highrise', '霓虹都會商辦樓', nx, nz, nyaw, nh, 2.3, 2.3, 125, true);
    }

    // Urban Neon Street Lampposts lining the main Manhattan Avenues (decorative props, zero collision!)
    const lampSpots = isLow
      ? [[-4.8, -8.5, 0], [4.8, -8.5, Math.PI], [-4.8, 8.5, 0], [4.8, 8.5, Math.PI], [-12.5, -4.8, 1.57], [12.5, 4.8, -1.57]]
      : [
          [-4.8, -12.0, 0], [4.8, -12.0, Math.PI], [-4.8, -4.8, 0], [4.8, -4.8, Math.PI],
          [-4.8,   4.8, 0], [4.8,   4.8, Math.PI], [-4.8, 12.0, 0], [4.8, 12.0, Math.PI],
          [-13.5, -4.8, 1.57], [13.5, 4.8, -1.57]
        ];
    for (const [lx, lz, lyaw] of lampSpots) {
      addMetroGlb('neon-lamppost', '霓虹街燈', lx, lz, lyaw, 1.55, 0.25, 0.25, 10, false);
    }

    // 3. Urban Interactive Traps: High-Voltage Street Substations (2s Shock!) & Heavy Oil Tankers!
    const traps = [];
    const metroTraps = [
      { kind: 'electricPylon', x: -5.4, z: -5.2, yaw: 0.0, label: '中城高壓變電塔' },
      { kind: 'electricPylon', x:  5.4, z:  5.2, yaw: 1.57, label: '第五大道變電塔' },
      { kind: 'electricPylon', x:  5.4, z: -15.5, yaw: 0.78, label: '北街高壓配電塔' },
      { kind: 'electricPylon', x: -5.4, z:  15.5, yaw: -0.78, label: '南街高壓配電塔' },
      { kind: 'oilTruck', x: -2.2, z:  0.8, yaw: 1.55, label: '百老匯油罐車' },
      { kind: 'oilTruck', x:  2.4, z: -11.5, yaw: 1.55, label: '中城燃料車' },
      { kind: 'oilTruck', x: -14.2, z: 0.2, yaw: 0.05, label: '西大道油罐車' },
      { kind: 'oilTruck', x:  14.2, z: -0.2, yaw: 3.12, label: '東大道油罐車' }
    ];
    for (let tIdx = 0; tIdx < metroTraps.length; tIdx++) {
      const td = metroTraps[tIdx];
      const startVert = mb.pos.length / 3;
      if (td.kind === 'electricPylon') mb.pushElectricPylon(td.x, 0, td.z, 4.3, td.yaw, isLow);
      else mb.pushOilTruck(td.x, 0, td.z, td.yaw);
      const snap = mb.snapshotRegion(startVert);
      traps.push({
        id: tIdx, name: td.kind + '_' + tIdx, label: td.label, kind: td.kind,
        x: td.x, z: td.z, baseY: 0,
        radius: td.kind === 'electricPylon' ? 1.3 : 0.95,
        halfX: td.kind === 'electricPylon' ? 1.3 : 0.95,
        halfZ: td.kind === 'electricPylon' ? 1.3 : 0.95,
        h: td.kind === 'electricPylon' ? 4.4 : 1.1,
        maxH: td.kind === 'electricPylon' ? 4.4 : 1.1,
        blastRadius: td.kind === 'electricPylon' ? 6.2 : 4.6,
        damage: td.kind === 'electricPylon' ? 55 : 85,
        stagger: td.kind === 'electricPylon' ? 35 : 34,
        shockSec: td.kind === 'electricPylon' ? 2.0 : 0,
        triggered: false, respawnTimer: 0, collapseScale: 1.0,
        startVert, vertCount: snap.vertCount, origY: snap.origY, origCol: snap.origCol
      });
    }

    return {
      mapId: 'metropolis', theme: 3, hasWater: false,
      spawnA: [-1.8, 0.0, -5.5],
      spawnB: [ 1.8, 0.0,  6.5],
      glbInstances,
      glbModelNames: ['glass-supertall-01', 'corner-tower-01', 'mixed-use-highrise', 'neon-lamppost'],
      positions: new Float32Array(mb.pos),
      normals: new Float32Array(mb.nrm),
      colors: new Float32Array(mb.col),
      indices: mb.pos.length / 3 > 65535 ? new Uint32Array(mb.idx) : new Uint16Array(mb.idx),
      buildings, craters: [{ x: 0, z: 0, r: 2.2 }, { x: 0, z: 16, r: 2.0 }], traps,
      isWaterAt, WATER_LEVEL, shoreSignedDist, getGroundHeight, getWaterDepth
    };
  }

  function buildEnvironment(mapId, opts) {
    const lowPoly = !!(opts && opts.lowPoly);
    if (mapId === 'forest') return buildForestEnvironment(lowPoly);
    if (mapId === 'himeji') return buildHimejiEnvironment(lowPoly);
    // Metropolis temporarily disabled pending major visual overhaul -> fallback to 1949 Ginza!
    // Default: 1949 Ginza & Tokyo Bay
    const Ginza = root && root.Ginza1949Env ? root.Ginza1949Env : (typeof require === 'function' ? require('./ginza-1949-env.js') : null);
    const env = Ginza.buildGinza1949Environment();
    env.mapId = 'ginza';
    env.theme = 0;
    env.hasWater = true;
    env.isMudAt = () => false;
    env.getMudFactor = () => 0.0;
    env.spawnA = [-3.2, 0.0, -2.5];
    env.spawnB = [ 3.4, 0.0,  8.2];
    return env;
  }

  return {
    MAP_LIST,
    MAP_META,
    buildEnvironment
  };
});
