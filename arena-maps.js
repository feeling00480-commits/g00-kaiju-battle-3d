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

  const MAP_LIST = ['ginza', 'forest', 'himeji', 'metropolis'];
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
      name: '姬路城・現代古都',
      shortName: '姬路古都',
      theme: 2,
      hasWater: true,
      desc: '中央白鷺大天守＆石垣高台・環城護城河涉水・外圍現代都市'
    },
    metropolis: {
      id: 'metropolis',
      name: '深夜霓虹・摩天大都會',
      shortName: '霓虹都會',
      theme: 3,
      hasWater: false,
      desc: '深夜暗黑摩天樓峽谷・四周霓虹光影看板・油罐車＆高壓變電站'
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
            barkCol:    [0.32, 0.20, 0.13],
            leafTint:   [0.82 + rand(0.18, -0.10), 0.94 + rand(0.10, -0.10), 0.72 + rand(0.12, -0.08)],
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
            barkCol:    isSakura ? [0.27, 0.18, 0.15] : [0.28, 0.20, 0.13],
            leafTint:   isSakura ? [1.0, 0.86, 0.91] : [0.76 + rand(0.18, -0.08), 0.92 + rand(0.10, -0.08), 0.66],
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
      let r = 0.20 + grassPatch * 0.08 + hiSun * 0.05 + rockiness * 0.22;
      let g = 0.44 + grassPatch * 0.08 - hiSun * 0.04 - rockiness * 0.08;
      let b = 0.15 + rockiness * 0.13;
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
  // MAP 3: 姬路城・現代古都 (Himeji Castle White Tenshukaku + Moat + Modern City)
  // =========================================================================
  function buildHimejiEnvironment(lowPoly) {
    const isLow = !!lowPoly;
    const mb = createMeshBuilder();
    const WATER_LEVEL = -0.45;

    // Square Castle Moat ring around the Castle & Sannomaru Plaza (inner island [-18..18] x [-16..18], moat width ~4.2m, with bridges at south/east/west!)
    const shoreSignedDist = (x, z) => {
      const boxDist = Math.max(Math.abs(x) - 18.0, Math.abs(z - 1.0) - 17.5);
      // Moat band lies where boxDist is in [0, 4.4]
      const moatCenter = Math.abs(boxDist - 2.2) - 2.2; // < 0 inside moat water!
      // Stone entrance bridges across South (Sakuramon Bridge), West & East
      const onSouthBridge = (Math.abs(x) < 3.4 && z > 16.0 && z < 25.0);
      const onWestBridge  = (Math.abs(z - 5.0) < 2.6 && x < -16.0 && x > -25.0);
      const onEastBridge  = (Math.abs(z - 5.0) < 2.6 && x > 16.0 && x < 25.0);
      if (onSouthBridge || onWestBridge || onEastBridge) return -2.0;
      return -moatCenter; // > 0 inside water!
    };

    const isWaterAt = (x, z) => shoreSignedDist(x, z) > 0;

    const getGroundHeight = (x, z) => {
      const sd = shoreSignedDist(x, z);
      if (sd > 0) {
        return -0.60 - 0.85 * smoothstep(0, 1.8, sd);
      }
      // Elevated castle mound (Honmaru) centered around (0, -7.5)
      const castleMound = 2.15 * Math.exp(-((x * x) / 68.0 + ((z + 8.5) * (z + 8.5)) / 52.0));
      return castleMound > 0.12 ? castleMound : 0.0;
    };

    const getWaterDepth = (x, z) => isWaterAt(x, z) ? Math.max(0, WATER_LEVEL - getGroundHeight(x, z)) : 0.0;

    // 1. Terrain: Sannomaru Grass Lawn, White Gravel Paths, Castle Moat Bed, Outer Modern Asphalt Avenue!
    mb.buildTerrainGrid(getGroundHeight, (x, y, z) => {
      if (y < -0.25) return [0.09, 0.14, 0.15, 0.05]; // Moat seabed
      const inOuterCity = Math.abs(x) > 22.5 || Math.abs(z - 1.0) > 22.0;
      if (inOuterCity) {
        // Modern paved avenue & sidewalks surrounding the historic moat
        const isRoad = Math.abs(Math.abs(x) - 25.5) < 2.6 || Math.abs(z - 25.5) < 2.8 || Math.abs(z + 23.5) < 2.6;
        return isRoad ? [0.22, 0.23, 0.25, 0.05] : [0.34, 0.35, 0.36, 0.05];
      }
      // Sannomaru Wide Grassy Lawn (center-south open battle plaza!)
      if (Math.abs(x) < 10.5 && z > 1.5 && z < 14.5) {
        return [0.36, 0.50, 0.26, 0.05];
      }
      // Castle gravel courtyard & white-stone paths
      if (Math.abs(x) < 14.5 && z > -14.0 && z < 16.5) {
        return [0.66, 0.63, 0.56, 0.05];
      }
      return [0.30, 0.44, 0.24, 0.05];
    }, isLow ? 52 : 84, 54);

    // Stone Bridge Decks spanning the moat (Sakuramon South Bridge, West & East bridges)
    mb.pushBox(0, -0.15, 20.7, 3.3, 0.28, 3.0, [0.58, 0.56, 0.52], [0.64, 0.62, 0.58], 0.5);
    mb.pushBox(-20.2, -0.15, 5.0, 3.0, 0.28, 2.5, [0.58, 0.56, 0.52], [0.64, 0.62, 0.58], 0.5);
    mb.pushBox(20.2, -0.15, 5.0, 3.0, 0.28, 2.5, [0.58, 0.56, 0.52], [0.64, 0.62, 0.58], 0.5);

    // Outer Castle White Plaster Wall (城壁) & Stone Moat Embankment along inner moat edge
    const wallCol = [0.88, 0.87, 0.84], roofSlate = [0.24, 0.27, 0.31], stoneCol = [0.44, 0.43, 0.41];
    mb.pushBox(-11.0, 0.0, 17.6, 6.8, 0.85, 0.45, wallCol, roofSlate, 0.5);
    mb.pushBox( 11.0, 0.0, 17.6, 6.8, 0.85, 0.45, wallCol, roofSlate, 0.5);
    mb.pushBox(-17.6, 0.0, -5.5, 0.45, 0.85, 9.2, wallCol, roofSlate, 0.5);
    mb.pushBox( 17.6, 0.0, -5.5, 0.45, 0.85, 9.2, wallCol, roofSlate, 0.5);

    const buildings = [];

    // 2. GRAND HIMEJI CASTLE TENSHUKAKU (白鷺大天守閣 — Authentic 55m-Kaiju Scale Centerpiece!)
    {
      const cx = 0.0, cz = -8.2;
      const gy = getGroundHeight(cx, cz);
      const startVert = mb.pos.length / 3;
      const cs = 0.68; // Realistic landmark scale relative to 55m Godzilla!
      // Stepped Battered Stone Ishigaki Foundation (雄偉石垣高台!)
      mb.pushSlopedBox(cx, gy - 0.5, cz, 5.2, 4.4, 4.1, 3.4, 2.0 * cs + 0.5, stoneCol, [0.50, 0.49, 0.46], 0.5);
      // 5 Snow-White Plastered Castle Tiers with Dark-Slate Kawara Swept Roof Eaves!
      const tiers = [
        { y: 1.95 * cs, hx: 3.55, hz: 2.90, h: 1.50 * cs, rHx: 4.10, rHz: 3.45 },
        { y: 3.45 * cs, hx: 2.95, hz: 2.40, h: 1.35 * cs, rHx: 3.48, rHz: 2.92 },
        { y: 4.80 * cs, hx: 2.35, hz: 1.90, h: 1.22 * cs, rHx: 2.86, rHz: 2.40 },
        { y: 6.02 * cs, hx: 1.82, hz: 1.46, h: 1.08 * cs, rHx: 2.32, rHz: 1.92 },
        { y: 7.10 * cs, hx: 1.32, hz: 1.05, h: 0.98 * cs, rHx: 1.86, rHz: 1.54 }
      ];
      for (let ti = 0; ti < tiers.length; ti++) {
        const t = tiers[ti];
        mb.pushBox(cx, gy + t.y, cz, t.hx, t.h, t.hz, [0.94, 0.93, 0.90], [0.90, 0.89, 0.86], 0.5);
        mb.pushBox(cx, gy + t.y + t.h * 0.45, cz + t.hz + 0.03, t.hx * 0.68, 0.18, 0.05, [0.16, 0.14, 0.12], [0.16, 0.14, 0.12], 0.5);
        mb.pushBox(cx, gy + t.y + t.h * 0.45, cz - t.hz - 0.03, t.hx * 0.68, 0.18, 0.05, [0.16, 0.14, 0.12], [0.16, 0.14, 0.12], 0.5);
        mb.pushSlopedBox(cx, gy + t.y + t.h - 0.06, cz, t.rHx, t.rHz, t.hx * 0.82, t.hz * 0.82, 0.42, roofSlate, [0.32, 0.36, 0.41], 0.5);
      }
      // Top Irimoya Ridge Roof + Twin Golden Shachihoko (金鯱)!
      mb.pushSlopedBox(cx, gy + 8.05 * cs, cz, 1.85, 1.48, 1.22, 0.24, 0.64, roofSlate, [0.34, 0.38, 0.42], 0.5);
      mb.pushBox(cx - 1.12, gy + 8.05 * cs + 0.62, cz, 0.12, 0.38, 0.12, [0.96, 0.78, 0.22], [1.0, 0.86, 0.30], 0.72);
      mb.pushBox(cx + 1.12, gy + 8.05 * cs + 0.62, cz, 0.12, 0.38, 0.12, [0.96, 0.78, 0.22], [1.0, 0.86, 0.30], 0.72);

      const snap = mb.snapshotRegion(startVert);
      buildings.push({
        id: buildings.length, name: '姬路城・白鷺大天守', kind: 'castle',
        x: cx, z: cz, baseY: gy, halfX: 4.6, halfZ: 3.9,
        h: 6.6, maxH: 6.6, hp: 280, maxHp: 280,
        destroyed: false, destructible: true, crushHit: 0, collapseScale: 1.0,
        heatBlue: 0, heatGold: 0,
        startVert, vertCount: snap.vertCount, origY: snap.origY, origCol: snap.origCol
      });
    }

    // 3. Twin Castle Sub-Keep Watchtowers (西小天守＆東小天守) + Corner Yagura Turrets (櫓)
    const turrets = [
      { name: '西小天守', x: -8.6, z: -7.5, hx: 2.0, hz: 1.8, h: 3.6, hp: 145 },
      { name: '東小天守', x:  8.6, z: -7.5, hx: 2.0, hz: 1.8, h: 3.6, hp: 145 },
      { name: '菱之門櫓', x: -13.5, z: -1.5, hx: 1.8, hz: 1.6, h: 2.8, hp: 105 },
      { name: '東丸箭樓', x:  13.5, z: -1.5, hx: 1.8, hz: 1.6, h: 2.8, hp: 105 }
    ];
    for (const tu of turrets) {
      const gy = getGroundHeight(tu.x, tu.z);
      const startVert = mb.pos.length / 3;
      mb.pushSlopedBox(tu.x, gy - 0.3, tu.z, tu.hx * 1.15, tu.hz * 1.15, tu.hx * 0.92, tu.hz * 0.92, 1.4, stoneCol, stoneCol, 0.5);
      mb.pushBox(tu.x, gy + 1.1, tu.z, tu.hx * 0.85, tu.h * 0.38, tu.hz * 0.85, [0.93, 0.92, 0.89], wallCol, 0.5);
      mb.pushSlopedBox(tu.x, gy + 1.1 + tu.h * 0.36, tu.z, tu.hx * 1.08, tu.hz * 1.08, tu.hx * 0.62, tu.hz * 0.62, 0.45, roofSlate, roofSlate, 0.5);
      mb.pushBox(tu.x, gy + 1.55 + tu.h * 0.36, tu.z, tu.hx * 0.60, tu.h * 0.28, tu.hz * 0.60, [0.95, 0.94, 0.91], wallCol, 0.5);
      mb.pushSlopedBox(tu.x, gy + 1.55 + tu.h * 0.62, tu.z, tu.hx * 0.86, tu.hz * 0.86, tu.hx * 0.22, tu.hz * 0.22, 0.58, roofSlate, roofSlate, 0.5);
      const snap = mb.snapshotRegion(startVert);
      buildings.push({
        id: buildings.length, name: tu.name, kind: 'yagura',
        x: tu.x, z: tu.z, baseY: gy, halfX: tu.hx, halfZ: tu.hz,
        h: tu.h, maxH: tu.h, hp: tu.hp, maxHp: tu.hp,
        destroyed: false, destructible: true, crushHit: 0, collapseScale: 1.0,
        heatBlue: 0, heatGold: 0,
        startVert, vertCount: snap.vertCount, origY: snap.origY, origCol: snap.origCol
      });
    }

    // 4. Realistic Sakura & Pine Trees flanking Sannomaru Plaza (55m kaiju scale: 1.25..1.65 units!)
    const parkTrees = [
      [-12.8, 5.2, 1.35, true], [-13.4, 11.2, 1.45, true], [12.8, 5.2, 1.35, true], [13.4, 11.2, 1.45, true],
      [-14.2, 14.8, 1.55, false], [14.2, 14.8, 1.55, false], [-14.0, -12.5, 1.65, false], [14.0, -12.5, 1.65, false],
      [-11.5, 8.2, 1.25, true], [11.5, 8.2, 1.25, true], [-15.2, 1.2, 1.45, false], [15.2, 1.2, 1.45, false]
    ];
    for (const [tx, tz, sc, isSakura] of parkTrees) {
      const gy = getGroundHeight(tx, tz);
      const startVert = mb.pos.length / 3;
      const fStartVert = mb.fPos.length / 3;
      mb.pushPineTree(tx, gy - 0.06, tz, sc, isSakura, isLow);
      const snap = mb.snapshotRegion(startVert);
      const fSnap = mb.snapshotFoliageRegion(fStartVert);
      buildings.push({
        id: buildings.length, name: isSakura ? '城園櫻樹' : '古松', kind: 'tree',
        x: tx, z: tz, baseY: gy, halfX: 0.42 * sc, halfZ: 0.42 * sc,
        h: sc, maxH: sc, hp: 24, maxHp: 24,
        destroyed: false, destructible: true, crushHit: 0, collapseScale: 1.0,
        heatBlue: 0, heatGold: 0,
        startVert, vertCount: snap.vertCount, origY: snap.origY, origCol: snap.origCol,
        fStartVert: fSnap.fStartVert, fVertCount: fSnap.fVertCount, fOrigY: fSnap.fOrigY
      });
    }

    // 5. Outer Modern Himeji City Blocks ringing the Historic Castle Moat (現代＋古代交錯背景!)
    const modernBlocks = [
      { x: -29.5, z: -18.0, hx: 3.2, hz: 2.8, h: 6.2, c: [0.68, 0.72, 0.76] },
      { x: -29.5, z: -8.0,  hx: 2.8, hz: 3.2, h: 7.5, c: [0.58, 0.64, 0.72] },
      { x: -29.5, z:  12.5, hx: 3.0, hz: 3.0, h: 5.8, c: [0.76, 0.73, 0.68] },
      { x: -29.5, z:  22.5, hx: 3.4, hz: 2.8, h: 8.2, c: [0.52, 0.60, 0.70] },
      { x:  29.5, z: -18.0, hx: 3.0, hz: 2.8, h: 6.5, c: [0.72, 0.69, 0.65] },
      { x:  29.5, z: -7.5,  hx: 3.2, hz: 3.0, h: 7.8, c: [0.56, 0.63, 0.72] },
      { x:  29.5, z:  12.5, hx: 2.9, hz: 3.2, h: 6.4, c: [0.70, 0.72, 0.74] },
      { x:  29.5, z:  22.5, hx: 3.2, hz: 2.8, h: 8.6, c: [0.48, 0.56, 0.66] },
      { x: -16.5, z:  29.5, hx: 3.4, hz: 2.8, h: 7.2, c: [0.64, 0.68, 0.73] },
      { x:  -6.5, z:  30.0, hx: 3.0, hz: 2.6, h: 6.0, c: [0.74, 0.70, 0.64] },
      { x:   7.0, z:  30.0, hx: 3.2, hz: 2.6, h: 7.6, c: [0.54, 0.62, 0.72] },
      { x:  17.0, z:  29.5, hx: 3.4, hz: 2.8, h: 6.8, c: [0.68, 0.70, 0.72] },
      { x: -14.0, z: -28.5, hx: 3.5, hz: 2.8, h: 6.6, c: [0.62, 0.66, 0.70] },
      { x:   0.0, z: -29.5, hx: 4.0, hz: 2.8, h: 8.0, c: [0.52, 0.58, 0.68] },
      { x:  14.0, z: -28.5, hx: 3.5, hz: 2.8, h: 6.4, c: [0.70, 0.68, 0.65] }
    ];
    for (let i = 0; i < modernBlocks.length; i++) {
      const m = modernBlocks[i];
      const startVert = mb.pos.length / 3;
      mb.pushBox(m.x, 0, m.z, m.hx, m.h, m.hz, m.c, [0.42, 0.44, 0.46], 1.0);
      // Rooftop modern mechanical penthouse
      mb.pushBox(m.x, m.h, m.z, m.hx * 0.45, 0.65, m.hz * 0.45, [0.36, 0.38, 0.40], [0.42, 0.44, 0.46], 0.5);
      const snap = mb.snapshotRegion(startVert);
      buildings.push({
        id: buildings.length, name: '現代市區大樓', kind: 'modern',
        x: m.x, z: m.z, baseY: 0, halfX: m.hx, halfZ: m.hz,
        h: m.h + 0.65, maxH: m.h + 0.65, hp: 110, maxHp: 110,
        destroyed: false, destructible: true, crushHit: 0, collapseScale: 1.0,
        heatBlue: 0, heatGold: 0,
        startVert, vertCount: snap.vertCount, origY: snap.origY, origCol: snap.origCol
      });
    }

    // 6. Interactive Traps (2 Electric Pylons + 3 Modern Fuel Trucks on the outer modern avenue & park edges!)
    const traps = [];
    const himejiTraps = [
      { kind: 'electricPylon', x: -12.5, z: 15.2, yaw: 0.2, label: '城外高壓電塔' },
      { kind: 'electricPylon', x:  12.5, z: 15.2, yaw: -0.2, label: '東門高壓電塔' },
      { kind: 'oilTruck', x: -5.5, z: 24.8, yaw: 0.05, label: '大手前大道油罐車' },
      { kind: 'oilTruck', x:  6.2, z: 24.8, yaw: 3.10, label: '城南大道油罐車' },
      { kind: 'oilTruck', x: -24.5, z: 5.0, yaw: 1.55, label: '西環道油罐車' }
    ];
    for (let tIdx = 0; tIdx < himejiTraps.length; tIdx++) {
      const td = himejiTraps[tIdx];
      const gy = getGroundHeight(td.x, td.z);
      const startVert = mb.pos.length / 3;
      if (td.kind === 'electricPylon') mb.pushElectricPylon(td.x, gy - 0.08, td.z, 4.4, td.yaw, isLow, getGroundHeight);
      else mb.pushOilTruck(td.x, gy, td.z, td.yaw);
      const snap = mb.snapshotRegion(startVert);
      traps.push({
        id: tIdx, name: td.kind + '_' + tIdx, label: td.label, kind: td.kind,
        x: td.x, z: td.z, baseY: gy,
        radius: td.kind === 'electricPylon' ? 1.3 : 0.95,
        halfX: td.kind === 'electricPylon' ? 1.3 : 0.95,
        halfZ: td.kind === 'electricPylon' ? 1.3 : 0.95,
        h: td.kind === 'electricPylon' ? 4.8 : 1.1,
        maxH: td.kind === 'electricPylon' ? 4.8 : 1.1,
        blastRadius: td.kind === 'electricPylon' ? 6.2 : 4.4,
        damage: td.kind === 'electricPylon' ? 55 : 80,
        stagger: td.kind === 'electricPylon' ? 35 : 32,
        shockSec: td.kind === 'electricPylon' ? 2.0 : 0,
        triggered: false, respawnTimer: 0, collapseScale: 1.0,
        startVert, vertCount: snap.vertCount, origY: snap.origY, origCol: snap.origCol
      });
    }

    return {
      mapId: 'himeji', theme: 2, hasWater: true, lowPoly: isLow,
      spawnA: [-4.2, 0.0,  5.5],
      spawnB: [ 4.2, 0.0, 12.2],
      grassConfig: {
        count: isLow ? 650 : 3800,
        span: 15.0,
        minH: 0.08,
        maxH: 0.16,
        minW: 0.025,
        maxW: 0.045,
        canGrowAt: (x, z) => Math.abs(x) < 10.2 && z > 1.8 && z < 14.2
      },
      foliage: mb.exportFoliage(),
      positions: new Float32Array(mb.pos),
      normals: new Float32Array(mb.nrm),
      colors: new Float32Array(mb.col),
      indices: mb.pos.length / 3 > 65535 ? new Uint32Array(mb.idx) : new Uint16Array(mb.idx),
      buildings, craters: [{ x: 0, z: 9, r: 2.0 }], traps,
      isWaterAt, WATER_LEVEL, shoreSignedDist, getGroundHeight, getWaterDepth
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

    // 2. Dense Manhattan Glass & Steel Skyscrapers (6.5m ~ 15.5m tall — ALL Destructible!)
    const buildings = [];
    const blockCenters = [
      // 4 Iconic Inner Midtown Blocks surrounding the Grand Crossroads!
      { x: -10.5, z: -10.5, hx: 3.4, hz: 3.4, h: 13.8, spire: true,  c: [0.34, 0.48, 0.62], name: '帝國尖塔摩天樓' },
      { x:  10.5, z: -10.5, hx: 3.5, hz: 3.2, h: 12.2, spire: false, c: [0.40, 0.52, 0.64], name: '中城玻璃雙塔' },
      { x: -10.5, z:  10.5, hx: 3.3, hz: 3.5, h: 11.4, spire: false, c: [0.46, 0.50, 0.56], name: '第五大道金融大廈' },
      { x:  10.5, z:  10.5, hx: 3.6, hz: 3.3, h: 14.5, spire: true,  c: [0.30, 0.44, 0.58], name: '世紀貿易摩天樓' },
      // Mid-Ring High-Rise Clusters along the Avenues
      { x: -10.5, z: -26.5, hx: 3.6, hz: 3.4, h: 11.8, spire: false, c: [0.42, 0.48, 0.55], name: '北區玻璃大廈' },
      { x:  10.5, z: -26.5, hx: 3.4, hz: 3.4, h: 12.8, spire: true,  c: [0.36, 0.50, 0.64], name: '北中城高塔' },
      { x: -10.5, z:  26.5, hx: 3.5, hz: 3.4, h: 10.6, spire: false, c: [0.50, 0.52, 0.56], name: '時代廣場商辦' },
      { x:  10.5, z:  26.5, hx: 3.6, hz: 3.4, h: 13.2, spire: false, c: [0.34, 0.46, 0.60], name: '南城摩天大廈' },
      { x: -26.5, z: -10.5, hx: 3.4, hz: 3.6, h: 12.5, spire: true,  c: [0.38, 0.48, 0.60], name: '哈德遜河高樓' },
      { x: -26.5, z:  10.5, hx: 3.4, hz: 3.4, h: 10.8, spire: false, c: [0.48, 0.52, 0.58], name: '西城金融中心' },
      { x:  26.5, z: -10.5, hx: 3.4, hz: 3.6, h: 13.0, spire: false, c: [0.35, 0.47, 0.61], name: '東河玻璃摩天樓' },
      { x:  26.5, z:  10.5, hx: 3.4, hz: 3.4, h: 11.6, spire: true,  c: [0.44, 0.52, 0.62], name: '中央公園大廈' },
      // Outer Skyline Corners
      { x: -26.5, z: -26.5, hx: 3.8, hz: 3.8, h: 14.2, spire: true,  c: [0.32, 0.44, 0.58], name: '西北天際線高塔' },
      { x:  26.5, z: -26.5, hx: 3.8, hz: 3.8, h: 13.4, spire: false, c: [0.40, 0.49, 0.60], name: '東北都會高塔' },
      { x: -26.5, z:  26.5, hx: 3.8, hz: 3.8, h: 12.6, spire: false, c: [0.45, 0.50, 0.56], name: '西南摩天大樓' },
      { x:  26.5, z:  26.5, hx: 3.8, hz: 3.8, h: 15.0, spire: true,  c: [0.30, 0.45, 0.62], name: '曼哈頓雙尖塔' },
      // Extra smaller street-corner mid-rises for dense NY feel
      { x: -10.5, z: -18.5, hx: 2.3, hz: 2.1, h: 7.4,  spire: false, c: [0.54, 0.50, 0.46], name: '紅石商辦樓' },
      { x:  10.5, z:  18.5, hx: 2.3, hz: 2.1, h: 8.0,  spire: false, c: [0.50, 0.54, 0.58], name: '街角玻璃樓' },
      { x: -18.5, z:  10.5, hx: 2.1, hz: 2.3, h: 7.8,  spire: false, c: [0.52, 0.52, 0.54], name: '百老匯戲院大樓' },
      { x:  18.5, z: -10.5, hx: 2.1, hz: 2.3, h: 8.4,  spire: false, c: [0.44, 0.52, 0.60], name: '證券交易大廈' }
    ];

    const neonPalette = [
      [0.10, 0.92, 1.00], // Cyber Cyan
      [1.00, 0.16, 0.68], // Neon Magenta
      [1.00, 0.72, 0.12], // Electric Amber
      [0.48, 0.26, 1.00], // Neon Violet
      [1.00, 0.22, 0.28]  // Crimson Neon
    ];
    for (let i = 0; i < blockCenters.length; i++) {
      const b = blockCenters[i];
      const startVert = mb.pos.length / 3;
      const neonA = neonPalette[i % neonPalette.length];
      const neonB = neonPalette[(i + 2) % neonPalette.length];
      // Lower dark-granite podium + Towering dark-glass shaft + Stepped Art-Deco crown!
      mb.pushBox(b.x, 0, b.z, b.hx * 1.04, 1.4, b.hz * 1.04, [0.14, 0.15, 0.18], [0.18, 0.20, 0.24], 0.5);
      mb.pushBox(b.x, 1.4, b.z, b.hx, b.h * 0.72, b.hz, b.c, [0.16, 0.18, 0.22], 1.0);
      // Glowing Street-Level & Upper Neon Rim Strips + Times-Square Neon Billboards (tag = 0.72 emissive!)
      mb.pushBox(b.x, 1.32, b.z, b.hx * 1.06, 0.14, b.hz * 1.06, neonA, neonA, 0.72);
      const topY = 1.4 + b.h * 0.72;
      mb.pushBox(b.x, topY - 0.10, b.z, b.hx * 1.02, 0.16, b.hz * 1.02, neonB, neonB, 0.72);
      // Glowing Neon Billboard Panel on the avenue-facing facade!
      const signY = 2.6 + (i % 3) * 1.4;
      const sx = b.x < 0 ? (b.x + b.hx + 0.06) : (b.x - b.hx - 0.06);
      const sz = b.z < 0 ? (b.z + b.hz + 0.06) : (b.z - b.hz - 0.06);
      mb.pushBox(sx, signY, b.z, 0.08, 1.25, b.hz * 0.58, neonA, neonA, 0.72);
      mb.pushBox(b.x, signY + 1.5, sz, b.hx * 0.56, 1.05, 0.08, neonB, neonB, 0.72);
      // Upper stepped setback tier + rooftop neon crown
      mb.pushBox(b.x, topY, b.z, b.hx * 0.76, b.h * 0.24, b.hz * 0.76, [b.c[0] * 1.12, b.c[1] * 1.12, b.c[2] * 1.15], [0.20, 0.22, 0.26], 1.0);
      let totalH = topY + b.h * 0.24;
      mb.pushBox(b.x, totalH - 0.08, b.z, b.hx * 0.78, 0.14, b.hz * 0.78, neonA, neonA, 0.72);
      if (b.spire) {
        mb.pushBox(b.x, totalH, b.z, b.hx * 0.40, 1.1, b.hz * 0.40, [0.28, 0.32, 0.38], [0.34, 0.38, 0.44], 0.5);
        mb.pushCylinder(b.x, totalH + 1.1, b.z, 0.14, 0.04, 2.8, 6, [0.45, 0.50, 0.58], [1.0, 0.25, 0.20], 0.5);
        mb.pushBox(b.x, totalH + 3.85, b.z, 0.14, 0.26, 0.14, [1.0, 0.18, 0.22], [1.0, 0.35, 0.25], 0.75);
        totalH += 4.0;
      }
      const snap = mb.snapshotRegion(startVert);
      buildings.push({
        id: i, name: b.name, kind: 'skyscraper',
        x: b.x, z: b.z, baseY: 0, halfX: b.hx, halfZ: b.hz,
        h: totalH, maxH: totalH, hp: 145, maxHp: 145,
        destroyed: false, destructible: true, crushHit: 0, collapseScale: 1.0,
        heatBlue: 0, heatGold: 0,
        startVert, vertCount: snap.vertCount, origY: snap.origY, origCol: snap.origCol
      });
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
    if (mapId === 'metropolis') return buildMetropolisEnvironment(lowPoly);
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
