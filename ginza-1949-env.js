/**
 * 1949 War-Torn Bombed-Out Ginza District & Tokyo Bay Destructible 3D Environment
 * Features:
 *  - Ginza 4-Chome Wako Clock Tower (和光鐘樓殘骸), Scorched Department Stores (三越/松屋半毀大樓),
 *    Red-Brick Meiji Ruins, Post-War Wooden Shanties (戰後黑市木造棚屋), Derailed 1949 Toden Streetcars (都電路面電車),
 *    Glowing Bomb Craters & Telegraph Poles
 *  - Tsukiji / Tokyo Bay Concrete Seawall (防波堤), Harbor Piers, Steel Cranes & Half-Sunk 1949 Cargo Ships
 *  - Real-time Building Destruction (collapsing vertex geometry + blue/gold beam heat glow!)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Ginza1949Env = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const WATER_LEVEL = -0.58;

  function smoothstep(edge0, edge1, x) {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }

  function shoreSignedDist(x, z) {
    const coastX = 13.5 - Math.sin(z * 0.09) * 1.8;
    const coastZ = -14.5 + Math.cos(x * 0.08) * 1.6;
    const dx = x - coastX;
    const dz = coastZ - z;
    const dCoast = (dx > 0 && dz > 0) ? Math.sqrt(dx * dx + dz * dz) : Math.max(dx, dz);

    const dPierX = Math.max(12.0 - x, x - 23.5);
    const dPierZ = Math.max(-4.2 - z, z - -1.2);
    const dPier = Math.max(dPierX, dPierZ);

    return Math.min(dCoast, dPier);
  }

  function isWaterAt(x, z) {
    return shoreSignedDist(x, z) > 0;
  }

  function getGroundHeight(x, z) {
    const sd = shoreSignedDist(x, z);
    if (sd <= 0) return 0.0;

    let baseH = -0.68 - 1.57 * smoothstep(0, 22.0, sd);

    const dSlipX = Math.max(11.5 - x, x - 16.5);
    const dSlipZ = Math.max(-8.2 - z, z - -5.0);
    const dSlip = Math.max(dSlipX, dSlipZ);
    if (dSlip <= 2.0) {
      const slipInfluence = 1.0 - smoothstep(0, 2.0, dSlip);
      const rampH = -0.68 * smoothstep(0, 4.0, sd);
      baseH = baseH * (1 - slipInfluence) + rampH * slipInfluence;
    }
    return baseH;
  }

  function getWaterDepth(x, z) {
    return isWaterAt(x, z) ? Math.max(0, WATER_LEVEL - getGroundHeight(x, z)) : 0.0;
  }

  function buildGinza1949Environment() {
    const pos = [];
    const nrm = [];
    const col = [];
    const idx = [];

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

    const pushRotBox = (cx, y0, cz, hx, h, hz, yaw, cSide, cTop, alphaVal, roll = 0, pitch = 0) => {
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const cr = Math.cos(roll), sr = Math.sin(roll);
      const cp = Math.cos(pitch), sp = Math.sin(pitch);
      const xf = (lx, ly, lz) => {
        const x1 = lx * cr - ly * sr;
        const y1 = lx * sr + ly * cr;
        const y2 = y1 * cp - lz * sp;
        const z2 = y1 * sp + lz * cp;
        return [
          cx + x1 * cy + z2 * sy,
          y0 + y2,
          cz - x1 * sy + z2 * cy
        ];
      };
      const nxf = (nx, ny, nz) => {
        const x1 = nx * cr - ny * sr;
        const y1 = nx * sr + ny * cr;
        const y2 = y1 * cp - nz * sp;
        const z2 = y1 * sp + nz * cp;
        return [x1 * cy + z2 * sy, y2, -x1 * sy + z2 * cy];
      };
      const cs = [cSide[0], cSide[1], cSide[2], alphaVal];
      const ct = [cTop[0], cTop[1], cTop[2], alphaVal];
      pushQuad(xf(-hx, 0, hz), xf(hx, 0, hz), xf(hx, h, hz), xf(-hx, h, hz), nxf(0, 0, 1), cs);
      pushQuad(xf(hx, 0, -hz), xf(-hx, 0, -hz), xf(-hx, h, -hz), xf(hx, h, -hz), nxf(0, 0, -1), cs);
      pushQuad(xf(hx, 0, hz), xf(hx, 0, -hz), xf(hx, h, -hz), xf(hx, h, hz), nxf(1, 0, 0), cs);
      pushQuad(xf(-hx, 0, -hz), xf(-hx, 0, hz), xf(-hx, h, hz), xf(-hx, h, -hz), nxf(-1, 0, 0), cs);
      pushQuad(xf(-hx, h, hz), xf(hx, h, hz), xf(hx, h, -hz), xf(-hx, h, -hz), nxf(0, 1, 0), ct);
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
        const nx = (c0x + c1x)*0.5, nz = (s0z + s1z)*0.5;
        const len = Math.sqrt(nx*nx + nz*nz);
        pushQuad(
          [cx + c0x * rBot, y0, cz + s0z * rBot],
          [cx + c1x * rBot, y0, cz + s1z * rBot],
          [cx + c1x * rTop, y1, cz + s1z * rTop],
          [cx + c0x * rTop, y1, cz + s0z * rTop],
          [nx/len, 0, nz/len], cs
        );
        if (rTop > 0) {
            pushQuad(
              [cx, y1, cz],
              [cx + c0x * rTop, y1, cz + s0z * rTop],
              [cx + c1x * rTop, y1, cz + s1z * rTop],
              [cx, y1, cz],
              [0, 1, 0], ct
            );
        }
      }
    };

    const pushHorizontalCylinder = (cx, cy, cz, r, h, segs, cSide, cCap, alphaVal, yaw=0) => {
      const cs = [cSide[0], cSide[1], cSide[2], alphaVal];
      const cc = [cCap[0], cCap[1], cCap[2], alphaVal];
      const cyaw = Math.cos(yaw), syaw = Math.sin(yaw);
      const x0 = -h/2, x1 = h/2;
      
      const xf = (lx, ly, lz) => {
        return [cx + lx * cyaw + lz * syaw, ly, cz - lx * syaw + lz * cyaw];
      };
      const nxf = (nx, ny, nz) => {
        return [nx * cyaw + nz * syaw, ny, -nx * syaw + nz * cyaw];
      };

      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        const c0y = Math.cos(a0), s0z = Math.sin(a0);
        const c1y = Math.cos(a1), s1z = Math.sin(a1);
        const ny = (c0y + c1y)*0.5, nz = (s0z + s1z)*0.5;
        const len = Math.sqrt(ny*ny + nz*nz);
        pushQuad(
          xf(x0, cy + c0y * r, s0z * r),
          xf(x1, cy + c0y * r, s0z * r),
          xf(x1, cy + c1y * r, s1z * r),
          xf(x0, cy + c1y * r, s1z * r),
          nxf(0, ny/len, nz/len), cs
        );
        pushQuad(xf(x0, cy, 0), xf(x0, cy + c0y * r, s0z * r), xf(x0, cy + c1y * r, s1z * r), xf(x0, cy, 0), nxf(-1, 0, 0), cc);
        pushQuad(xf(x1, cy, 0), xf(x1, cy + c1y * r, s1z * r), xf(x1, cy + c0y * r, s0z * r), xf(x1, cy, 0), nxf(1, 0, 0), cc);
      }
    };

    const pushDome = (cx, y0, cz, r, h, segs, c, alphaVal) => {
      const cs = [c[0], c[1], c[2], alphaVal];
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        const c0 = Math.cos(a0), s0 = Math.sin(a0);
        const c1 = Math.cos(a1), s1 = Math.sin(a1);
        pushQuad(
          [cx + c0*r, y0, cz + s0*r],
          [cx + c1*r, y0, cz + s1*r],
          [cx + c1*r*0.4, y0+h*0.8, cz + s1*r*0.4],
          [cx + c0*r*0.4, y0+h*0.8, cz + s0*r*0.4],
          [c0, 0.5, s0], cs
        );
        pushQuad(
          [cx + c0*r*0.4, y0+h*0.8, cz + s0*r*0.4],
          [cx + c1*r*0.4, y0+h*0.8, cz + s1*r*0.4],
          [cx, y0+h, cz],
          [cx, y0+h, cz],
          [0, 1, 0], cs
        );
      }
    };
    
    const pushArch = (cx, y0, cz, r, h, w, c, alphaVal) => {
      pushBox(cx, y0, cz, w, h, w, c, c, alphaVal); // simple box for now
    };
    const pushCornice = (cx, y0, cz, hx, h, hz, c, alphaVal) => {
      pushBox(cx, y0, cz, hx, h, hz, c, c, alphaVal);
    };

    // =========================================================================
    // 1. 1949 SCORCHED GINZA LANDMASS, BOULEVARDS, SEAWALL & SEABED
    // =========================================================================
    const S = 58;
    // Subdivided seabed grid (4m tiles across [-58..58]) whose vertex y uses getGroundHeight(x, z)
    for (let bx = -S; bx < S; bx += 4.0) {
      for (let bz = -S; bz < S; bz += 4.0) {
        if (!isWaterAt(bx+2, bz+2)) continue; // Optimization: mostly sea
        const y00 = getGroundHeight(bx, bz);
        const y10 = getGroundHeight(bx+4, bz);
        const y11 = getGroundHeight(bx+4, bz+4);
        const y01 = getGroundHeight(bx, bz+4);
        const cSea = [0.05, 0.065, 0.075, 0.0]; // alpha=0.0 for muddy seabed
        pushQuad(
          [bx, y00, bz], [bx+4, y10, bz], [bx+4, y11, bz+4], [bx, y01, bz+4],
          [0, 1, 0], cSea
        );
      }
    }

    const tileStep = 4.0;
    for (let gx = -44; gx < 16; gx += tileStep) {
      for (let gz = -18; gz < 44; gz += tileStep) {
        const cx = gx + tileStep * 0.5;
        const cz = gz + tileStep * 0.5;
        if (isWaterAt(cx, cz)) continue;

        const onMainAve = Math.abs(cx + 2.0) < 3.4 || Math.abs(cz - 2.0) < 3.4;
        const ashNoise = 0.88 + 0.24 * Math.sin(cx * 0.37 + cz * 0.29);
        const cGround = onMainAve
          ? [0.125 * ashNoise, 0.120 * ashNoise, 0.118 * ashNoise, 0.0]
          : [0.145 * ashNoise, 0.128 * ashNoise, 0.108 * ashNoise, 0.0];

        // Subtle 1949 curb elevation (0.016 = ~24cm real-world curb, keeping planar shadows 100% continuous!)
        const hGround = onMainAve ? 0.0 : 0.016;

        pushQuad(
          [gx, hGround, gz + tileStep],
          [gx + tileStep, hGround, gz + tileStep],
          [gx + tileStep, hGround, gz],
          [gx, hGround, gz],
          [0, 1, 0],
          cGround
        );

        // Tall Concrete Seawall Cliff + Coping Ledge + Buttresses (reaches down to y = -1.45 below -0.58 sea level!)
        if (isWaterAt(cx + tileStep, cz)) {
          pushBox(gx + tileStep, -1.45, cz, 0.44, 1.58, tileStep * 0.52, [0.25, 0.24, 0.22], [0.34, 0.33, 0.30], 0.5);
          pushBox(gx + tileStep + 0.08, 0.08, cz, 0.48, 0.09, tileStep * 0.52, [0.33, 0.32, 0.29], [0.38, 0.37, 0.34], 0.5);
          pushBox(gx + tileStep + 0.38, -1.45, cz, 0.18, 1.48, 0.42, [0.20, 0.19, 0.18], [0.26, 0.25, 0.23], 0.5);
        }
        if (isWaterAt(cx, cz - tileStep)) {
          pushBox(cx, -1.45, gz, tileStep * 0.52, 1.58, 0.44, [0.25, 0.24, 0.22], [0.34, 0.33, 0.30], 0.5);
          pushBox(cx, 0.08, gz - 0.08, tileStep * 0.52, 0.09, 0.48, [0.33, 0.32, 0.29], [0.38, 0.37, 0.34], 0.5);
          pushBox(cx, -1.45, gz - 0.38, 0.42, 1.48, 0.18, [0.20, 0.19, 0.18], [0.26, 0.25, 0.23], 0.5);
        }
      }
    }

    // Sloped Concrete Harbor Slipway Ramp descending smoothly from Ginza into Tokyo Bay!
    pushRotBox(14.6, -0.46, -6.6, 2.6, 0.28, 1.65, 0.0, [0.26, 0.25, 0.23], [0.31, 0.30, 0.27], 0.5, -0.21, 0.0);

    // Tsukiji Harbor Pier + Deep Timber Pilings + Steel Lattice Crane
    pushBox(17.8, -0.15, -2.7, 6.0, 0.28, 1.55, [0.22, 0.20, 0.18], [0.29, 0.27, 0.24], 0.5);
    pushBox(17.8, 0.13, -4.15, 5.9, 0.09, 0.10, [0.26, 0.24, 0.21], [0.30, 0.28, 0.24], 0.5);
    pushBox(17.8, 0.13, -1.25, 5.9, 0.09, 0.10, [0.26, 0.24, 0.21], [0.30, 0.28, 0.24], 0.5);
    for (let px = 13.0; px <= 23.0; px += 2.0) {
      pushCylinder(px, -1.85, -4.1, 0.16, 0.16, 2.02, 8, [0.16, 0.13, 0.10], [0.20, 0.16, 0.12], 0.5);
      pushCylinder(px, -1.85, -1.3, 0.16, 0.16, 2.02, 8, [0.16, 0.13, 0.10], [0.20, 0.16, 0.12], 0.5);
    }
    pushRotBox(21.2, 0.12, -2.7, 0.45, 2.8, 0.45, 0.2, [0.22, 0.14, 0.10], [0.25, 0.16, 0.11], 0.5, 0.14, 0.08);
    pushRotBox(22.1, 2.65, -2.5, 1.85, 0.22, 0.22, 0.2, [0.24, 0.15, 0.10], [0.26, 0.16, 0.11], 0.5, -0.32, 0.0);

    // Vintage 1949 Ginza Cast-Iron Streetlamps along Main Avenues (Full City Span)
    for (let lz = -10; lz <= 38; lz += 8.0) {
      for (const lx of [-3.65, -0.35]) {
        pushCylinder(lx, 0.02, lz, 0.08, 0.05, 1.35, 6, [0.14, 0.15, 0.15], [0.16, 0.17, 0.17], 0.5);
        pushBox(lx, 1.36, lz, 0.11, 0.16, 0.11, [0.92, 0.84, 0.62], [0.30, 0.28, 0.25], 0.75);
      }
    }
    for (let lx = -38; lx <= 10; lx += 8.0) {
      if (Math.abs(lx + 2.0) < 4.2) continue;
      for (const lz of [0.35, 3.65]) {
        pushCylinder(lx, 0.02, lz, 0.08, 0.05, 1.35, 6, [0.14, 0.15, 0.15], [0.16, 0.17, 0.17], 0.5);
        pushBox(lx, 1.36, lz, 0.11, 0.16, 0.11, [0.92, 0.84, 0.62], [0.30, 0.28, 0.25], 0.75);
      }
    }

    // =========================================================================
    // 2. 1949 GINZA STREETCAR RAILS, WRECKED TODEN TRAMS & BOMB CRATERS
    // =========================================================================
    for (const rx of [-2.45, -1.55]) {
      pushBox(rx, 0.002, 13.5, 0.04, 0.010, 28.5, [0.28, 0.26, 0.25], [0.36, 0.34, 0.32], 0.5);
    }
    for (const rz of [1.55, 2.45]) {
      pushBox(-15.0, 0.002, rz, 27.5, 0.010, 0.04, [0.28, 0.26, 0.25], [0.36, 0.34, 0.32], 0.5);
    }

    const trams = [
      { x: -2.1, z: 9.8, yaw: 0.22, roll: 0.12 },
      { x: -9.4, z: 1.8, yaw: 1.38, roll: -0.16 },
      { x: -24.5, z: 2.1, yaw: 1.62, roll: 0.14 },
      { x: -1.8, z: 31.2, yaw: -0.18, roll: -0.11 }
    ];
    for (const tr of trams) {
      pushRotBox(tr.x, 0.02, tr.z, 0.44, 0.36, 1.35, tr.yaw, [0.16, 0.24, 0.17], [0.14, 0.20, 0.15], 0.5, tr.roll, 0);
      pushRotBox(tr.x, 0.36, tr.z, 0.42, 0.28, 1.30, tr.yaw, [0.44, 0.40, 0.28], [0.22, 0.20, 0.18], 0.5, tr.roll, 0);
    }

    for (let pz = -10; pz <= 38; pz += 7.5) {
      pushRotBox(-5.2, 0.0, pz, 0.07, 1.95, 0.07, 0.0, [0.18, 0.13, 0.09], [0.20, 0.15, 0.10], 0.5, (pz % 2 === 0 ? 0.14 : -0.11), 0.06);
    }

    const craters = [
      { x: -2.2, z: -5.2, r: 2.1 },
      { x: 4.8,  z: 2.2,  r: 1.8 },
      { x: -12.5, z: 8.6, r: 2.4 },
      { x: 3.2,  z: 15.4, r: 1.9 },
      { x: -8.2, z: -9.5, r: 2.0 },
      { x: -25.5, z: 12.4, r: 2.3 },
      { x: -19.2, z: 27.6, r: 2.2 }
    ];
    for (const cr of craters) {
      const segs = 10;
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        const rIn = cr.r * 0.55, rOut = cr.r;
        pushQuad(
          [cr.x, 0.008, cr.z],
          [cr.x + Math.cos(a0) * rIn, 0.008, cr.z + Math.sin(a0) * rIn],
          [cr.x + Math.cos(a1) * rIn, 0.008, cr.z + Math.sin(a1) * rIn],
          [cr.x, 0.008, cr.z],
          [0, 1, 0],
          [0.32, 0.11, 0.03, 0.25]
        );
        pushQuad(
          [cr.x + Math.cos(a0) * rIn, 0.010, cr.z + Math.sin(a0) * rIn],
          [cr.x + Math.cos(a0) * rOut, 0.020, cr.z + Math.sin(a0) * rOut],
          [cr.x + Math.cos(a1) * rOut, 0.020, cr.z + Math.sin(a1) * rOut],
          [cr.x + Math.cos(a1) * rIn, 0.010, cr.z + Math.sin(a1) * rIn],
          [0, 1, 0],
          [0.09, 0.08, 0.075, 0.5]
        );
      }
    }

    // =========================================================================
    // 3. HALF-SUNK 1949 RUSTED SHIPS IN TOKYO BAY
    // =========================================================================
    pushRotBox(22.5, -0.68, -9.5, 1.35, 1.15, 4.4, 0.38, [0.22, 0.12, 0.09], [0.18, 0.14, 0.12], 0.5, 0.22, -0.09);
    pushRotBox(22.3, 0.22, -8.8, 0.85, 0.95, 1.35, 0.38, [0.30, 0.27, 0.23], [0.24, 0.22, 0.20], 0.5, 0.22, -0.09);
    pushRotBox(22.2, 0.92, -9.8, 0.28, 1.15, 0.28, 0.38, [0.14, 0.10, 0.09], [0.10, 0.08, 0.08], 0.5, 0.22, -0.09);

    pushRotBox(4.5, -0.65, -21.5, 0.85, 0.82, 2.8, -1.15, [0.20, 0.21, 0.23], [0.16, 0.17, 0.18], 0.5, -0.26, 0.11);
    pushRotBox(4.3, -0.01, -21.3, 0.52, 0.68, 0.85, -1.15, [0.25, 0.26, 0.28], [0.20, 0.21, 0.22], 0.5, -0.26, 0.11);

    for (let i = 0; i < 42; i++) {
      const ang = (i / 42) * Math.PI * 2;
      const dist = 47 + (i % 3) * 3.5;
      const sx = Math.cos(ang) * dist;
      const sz = Math.sin(ang) * dist;
      if (isWaterAt(sx, sz) || sx > 11.0 || sz < -13.0) continue;
      const sh = 2.4 + (i * 1.4 % 3.8);
      pushBox(sx, -0.2, sz, 1.9 + (i % 2) * 0.9, sh, 1.7, [0.10, 0.095, 0.095], [0.08, 0.08, 0.08], 0.5);
    }

    // =========================================================================
    // 4. DESTRUCTIBLE 1949 BOMBED-OUT GINZA BUILDINGS & LANDMARKS (Full City Grid)
    // =========================================================================
    const buildingDefs = [
      // Core Ginza 4-Chome & Tsukiji Frontline
      { name: '銀座和光鐘樓', kind: 'wako', x: -8.6, z: 7.8, halfX: 1.75, halfZ: 1.65, h: 2.55, c: [0.40, 0.36, 0.30], hp: 180 },
      { name: '三越焦黑百貨殘骸', kind: 'ruinTall', x: 6.8, z: 8.6, halfX: 1.70, halfZ: 1.55, h: 2.75, c: [0.27, 0.24, 0.22], hp: 150 },
      { name: '松屋銀座半毀大樓', kind: 'ruinTall', x: 6.9, z: 15.6, halfX: 1.65, halfZ: 1.75, h: 2.65, c: [0.28, 0.26, 0.23], hp: 145 },
      { name: '銀座紅磚商館殘骸', kind: 'brick', x: -8.8, z: 15.2, halfX: 1.50, halfZ: 1.50, h: 2.15, c: [0.36, 0.17, 0.12], hp: 115 },
      { name: '日劇風圓頂半毀劇院', kind: 'theater', x: -16.2, z: -5.2, halfX: 2.05, halfZ: 1.75, h: 2.60, c: [0.33, 0.29, 0.24], hp: 165 },
      { name: '服部舊館紅磚樓', kind: 'brick', x: -9.2, z: -5.4, halfX: 1.45, halfZ: 1.35, h: 2.05, c: [0.35, 0.16, 0.12], hp: 110 },
      { name: '築地報社焦土大樓', kind: 'ruinTall', x: 6.8, z: -5.8, halfX: 1.55, halfZ: 1.45, h: 2.45, c: [0.25, 0.23, 0.21], hp: 130 },
      { name: '京橋電話局殘骸', kind: 'ruinTall', x: -9.0, z: 22.8, halfX: 1.70, halfZ: 1.50, h: 2.70, c: [0.27, 0.25, 0.23], hp: 140 },
      { name: '銀座一丁目紅磚倉庫', kind: 'brick', x: 10.4, z: 7.4, halfX: 1.45, halfZ: 1.35, h: 1.95, c: [0.34, 0.15, 0.11], hp: 105 },
      { name: '木挽町燒夷彈殘樓', kind: 'ruinTall', x: 10.5, z: 12.2, halfX: 1.45, halfZ: 1.45, h: 2.35, c: [0.23, 0.21, 0.20], hp: 120 },
      { name: '數寄屋橋半塌銀行', kind: 'ruinTall', x: -16.4, z: 7.4, halfX: 1.70, halfZ: 1.50, h: 2.50, c: [0.30, 0.28, 0.25], hp: 135 },
      { name: '有樂町紅磚高架殘骸', kind: 'brick', x: -16.2, z: 15.5, halfX: 1.60, halfZ: 1.65, h: 2.15, c: [0.33, 0.16, 0.12], hp: 115 },
      { name: '新橋焦黑事務所', kind: 'ruinTall', x: -15.2, z: -10.5, halfX: 1.55, halfZ: 1.40, h: 2.30, c: [0.24, 0.22, 0.21], hp: 120 },
      { name: '銀座七丁目殘樓', kind: 'brick', x: 5.8, z: -10.8, halfX: 1.40, halfZ: 1.30, h: 1.95, c: [0.32, 0.16, 0.13], hp: 100 },
      { name: '戰後黑市木造棚屋群 A', kind: 'shanty', x: -11.4, z: -9.8, halfX: 1.20, halfZ: 1.10, h: 1.05, c: [0.26, 0.18, 0.12], hp: 55 },
      { name: '戰後黑市木造棚屋群 B', kind: 'shanty', x: -8.6, z: -10.8, halfX: 1.25, halfZ: 1.05, h: 1.00, c: [0.25, 0.17, 0.11], hp: 55 },
      { name: '築地港灣倉庫 A', kind: 'shanty', x: 10.6, z: -7.2, halfX: 1.40, halfZ: 1.15, h: 1.35, c: [0.24, 0.19, 0.16], hp: 75 },
      { name: '銀座裏通木造居酒屋', kind: 'shanty', x: -12.4, z: 22.0, halfX: 1.25, halfZ: 1.15, h: 1.15, c: [0.27, 0.18, 0.12], hp: 60 },
      { name: '晴海通角樓殘骸', kind: 'ruinTall', x: 10.2, z: 17.8, halfX: 1.55, halfZ: 1.50, h: 2.50, c: [0.26, 0.24, 0.22], hp: 130 },

      // Newly Populated Mid-Blocks, Rear Yurakucho / Hibiya (-X) & Kyobashi / Nihonbashi (+Z) Districts!
      { name: '有樂町朝日舊社屋', kind: 'ruinTall', x: -16.4, z: 22.8, halfX: 1.70, halfZ: 1.55, h: 2.80, c: [0.29, 0.27, 0.24], hp: 150 },
      { name: '日比谷市政會館殘樓', kind: 'ruinTall', x: -23.4, z: 7.6, halfX: 1.85, halfZ: 1.65, h: 2.95, c: [0.27, 0.25, 0.23], hp: 160 },
      { name: '帝國劇場風圓頂舊館', kind: 'theater', x: -24.2, z: 16.2, halfX: 2.00, halfZ: 1.75, h: 2.75, c: [0.34, 0.30, 0.25], hp: 170 },
      { name: '丸之內紅磚舊銀行', kind: 'brick', x: -23.6, z: 23.8, halfX: 1.70, halfZ: 1.55, h: 2.35, c: [0.36, 0.16, 0.12], hp: 130 },
      { name: '內幸町勸業大樓', kind: 'ruinTall', x: -23.2, z: -4.8, halfX: 1.75, halfZ: 1.55, h: 2.65, c: [0.26, 0.24, 0.22], hp: 145 },
      { name: '新橋西口紅磚機關庫', kind: 'brick', x: -23.5, z: -10.6, halfX: 1.65, halfZ: 1.45, h: 2.15, c: [0.34, 0.16, 0.11], hp: 120 },
      { name: '日比谷黑市棚屋街', kind: 'shanty', x: -19.6, z: -10.0, halfX: 1.30, halfZ: 1.15, h: 1.12, c: [0.26, 0.18, 0.13], hp: 60 },
      { name: '西銀座木造商舖群', kind: 'shanty', x: -12.6, z: -5.4, halfX: 1.25, halfZ: 1.10, h: 1.10, c: [0.25, 0.17, 0.12], hp: 60 },

      // Deep Rear-West Marunouchi / Kasumigaseki Skyline Blocks (x = -31 .. -39)
      { name: '馬場先門明治紅磚館', kind: 'brick', x: -31.4, z: 7.4, halfX: 1.80, halfZ: 1.65, h: 2.45, c: [0.37, 0.17, 0.12], hp: 135 },
      { name: '丸之內第一生命風大樓', kind: 'ruinTall', x: -31.8, z: 15.8, halfX: 1.95, halfZ: 1.75, h: 3.15, c: [0.31, 0.29, 0.26], hp: 175 },
      { name: '東京驛前郵政殘樓', kind: 'ruinTall', x: -31.5, z: 24.4, halfX: 1.85, halfZ: 1.65, h: 2.85, c: [0.28, 0.26, 0.24], hp: 155 },
      { name: '大手町電信局殘骸', kind: 'ruinTall', x: -31.2, z: 32.8, halfX: 1.80, halfZ: 1.65, h: 2.75, c: [0.25, 0.24, 0.22], hp: 150 },
      { name: '霞關官廳街舊館', kind: 'ruinTall', x: -31.4, z: -4.4, halfX: 1.80, halfZ: 1.60, h: 2.70, c: [0.28, 0.26, 0.23], hp: 145 },
      { name: '虎之門紅磚變電所', kind: 'brick', x: -31.2, z: -10.8, halfX: 1.60, halfZ: 1.45, h: 2.10, c: [0.33, 0.15, 0.11], hp: 115 },
      { name: '皇居外苑前石造商館', kind: 'ruinTall', x: -38.8, z: 8.2, halfX: 1.85, halfZ: 1.70, h: 2.95, c: [0.30, 0.28, 0.25], hp: 160 },
      { name: '丸之內仲通紅磚長屋', kind: 'brick', x: -38.6, z: 17.6, halfX: 1.75, halfZ: 1.70, h: 2.40, c: [0.36, 0.16, 0.12], hp: 130 },
      { name: '永樂町銀行集會所', kind: 'theater', x: -38.5, z: 26.8, halfX: 1.95, halfZ: 1.75, h: 2.80, c: [0.32, 0.29, 0.25], hp: 165 },
      { name: '常盤橋焦黑倉庫群', kind: 'ruinTall', x: -38.4, z: 35.6, halfX: 1.80, halfZ: 1.65, h: 2.70, c: [0.24, 0.22, 0.21], hp: 145 },
      { name: '內幸町西端殘樓', kind: 'ruinTall', x: -38.6, z: -4.6, halfX: 1.75, halfZ: 1.55, h: 2.55, c: [0.26, 0.24, 0.22], hp: 140 },

      // North Kyobashi / Takaracho / Hatchobori Districts (z = 23 .. 39)
      { name: '京橋明治屋風鐘塔樓', kind: 'wako', x: -9.2, z: 28.6, halfX: 1.70, halfZ: 1.60, h: 2.45, c: [0.37, 0.33, 0.28], hp: 170 },
      { name: '鍛冶橋焦黑商事大樓', kind: 'ruinTall', x: -16.8, z: 29.8, halfX: 1.75, halfZ: 1.60, h: 2.75, c: [0.26, 0.24, 0.22], hp: 145 },
      { name: '八重洲南口紅磚館', kind: 'brick', x: -24.4, z: 32.4, halfX: 1.70, halfZ: 1.60, h: 2.30, c: [0.35, 0.16, 0.12], hp: 125 },
      { name: '京橋交叉點半毀百貨', kind: 'ruinTall', x: 6.2, z: 23.4, halfX: 1.70, halfZ: 1.60, h: 2.75, c: [0.28, 0.26, 0.24], hp: 150 },
      { name: '寶町紅磚印刷廠', kind: 'brick', x: 10.2, z: 24.8, halfX: 1.50, halfZ: 1.45, h: 2.15, c: [0.34, 0.16, 0.12], hp: 115 },
      { name: '京橋三丁目石造殘樓', kind: 'ruinTall', x: 5.8, z: 30.8, halfX: 1.70, halfZ: 1.60, h: 2.65, c: [0.27, 0.25, 0.23], hp: 145 },
      { name: '八丁堀運河倉庫', kind: 'brick', x: 10.0, z: 32.6, halfX: 1.50, halfZ: 1.50, h: 2.20, c: [0.33, 0.15, 0.11], hp: 120 },
      { name: '日本橋南詰大樓殘骸', kind: 'ruinTall', x: -8.8, z: 36.8, halfX: 1.80, halfZ: 1.65, h: 2.90, c: [0.29, 0.27, 0.24], hp: 155 },
      { name: '吳服橋圓頂商館', kind: 'theater', x: -17.4, z: 37.6, halfX: 1.95, halfZ: 1.70, h: 2.70, c: [0.33, 0.29, 0.25], hp: 165 },
      { name: '八重洲北口焦土大樓', kind: 'ruinTall', x: -25.2, z: 38.4, halfX: 1.80, halfZ: 1.60, h: 2.80, c: [0.25, 0.23, 0.21], hp: 150 },
      { name: '通三丁目紅磚洋館', kind: 'brick', x: 5.6, z: 38.2, halfX: 1.65, halfZ: 1.55, h: 2.35, c: [0.35, 0.16, 0.12], hp: 125 },
      { name: '茅場町臨海倉庫殘骸', kind: 'ruinTall', x: 9.8, z: 38.8, halfX: 1.50, halfZ: 1.45, h: 2.45, c: [0.24, 0.22, 0.21], hp: 130 },
      { name: '京橋北裏木造棚屋', kind: 'shanty', x: 9.8, z: 28.8, halfX: 1.25, halfZ: 1.15, h: 1.12, c: [0.26, 0.18, 0.12], hp: 60 },
      { name: '築地川畔木造魚市場棚', kind: 'shanty', x: 8.8, z: -11.2, halfX: 1.35, halfZ: 1.10, h: 1.20, c: [0.25, 0.19, 0.15], hp: 65 }
    ];

    const buildings = [];
    for (let bIdx = 0; bIdx < buildingDefs.length; bIdx++) {
      const d = buildingDefs[bIdx];
      const startVert = pos.length / 3;
      const hx = d.halfX, hz = d.halfZ, h = d.h;
      const c = d.c;
      const trimC = [Math.min(1, c[0] * 1.18 + 0.04), Math.min(1, c[1] * 1.16 + 0.04), Math.min(1, c[2] * 1.14 + 0.03)];
      const darkC = [c[0] * 0.62, c[1] * 0.59, c[2] * 0.56];

      // 3D Foundation Plinth + Main Architectural Mass
      pushBox(d.x, 0, d.z, hx * 1.03, 0.22, hz * 1.03, darkC, trimC, 0.5);
      pushBox(d.x, 0.20, d.z, hx, h * 0.78 - 0.20, hz, c, darkC, 1.0);

      // 3D Corner Pilasters & Projecting Stone Belt Cornices on Multi-Story Buildings
      if (d.kind !== 'shanty') {
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            pushBox(d.x + sx * (hx - 0.06), 0, d.z + sz * (hz - 0.06), 0.12, h * 0.79, 0.12, trimC, trimC, 0.5);
          }
        }
        // Mid-facade pilasters for real 3D window-bay relief!
        for (const sx of [-0.36, 0.36]) {
          pushBox(d.x + sx * hx, 0.20, d.z + hz + 0.02, 0.07, h * 0.58, 0.04, trimC, trimC, 0.5);
          pushBox(d.x + sx * hx, 0.20, d.z - hz - 0.02, 0.07, h * 0.58, 0.04, trimC, trimC, 0.5);
        }
        for (const sz of [-0.36, 0.36]) {
          pushBox(d.x + hx + 0.02, 0.20, d.z + sz * hz, 0.04, h * 0.58, 0.07, trimC, trimC, 0.5);
          pushBox(d.x - hx - 0.02, 0.20, d.z + sz * hz, 0.04, h * 0.58, 0.07, trimC, trimC, 0.5);
        }
        // Projecting Ground-Floor Entablature & Roofline Cornice Ledges
        pushCornice(d.x, Math.min(0.68, h * 0.32), d.z, hx + 0.07, 0.07, hz + 0.07, trimC, 0.5);
        pushCornice(d.x, h * 0.78, d.z, hx + 0.09, 0.08, hz + 0.09, trimC, 0.5);
      }

      if (d.kind === 'wako') {
        // Iconic Wako Neo-Renaissance Upper Tier + Chamfered Clock Tower + 3D Hands + Cupola Spire!
        pushBox(d.x, h * 0.80, d.z, hx * 0.84, h * 0.24, hz * 0.84, [c[0] * 0.98, c[1] * 0.95, c[2] * 0.90], darkC, 1.0);
        pushCornice(d.x, h * 1.04, d.z, hx * 0.88, 0.08, hz * 0.88, trimC, 0.5);
        const twH = 1.95;
        const twY = h * 1.05;
        pushBox(d.x, twY, d.z, 0.60, twH, 0.60, [0.43, 0.40, 0.34], [0.24, 0.27, 0.25], 0.5);
        pushCornice(d.x, twY + twH * 0.92, d.z, 0.68, 0.08, 0.68, trimC, 0.5);
        const cy = twY + twH * 0.56;
        const cr = 0.27;
        pushQuad([d.x - cr, cy - cr, d.z + 0.61], [d.x + cr, cy - cr, d.z + 0.61], [d.x + cr, cy + cr, d.z + 0.61], [d.x - cr, cy + cr, d.z + 0.61], [0, 0, 1], [0.96, 0.88, 0.64, 0.75]);
        pushQuad([d.x + cr, cy - cr, d.z - 0.61], [d.x - cr, cy - cr, d.z - 0.61], [d.x - cr, cy + cr, d.z - 0.61], [d.x + cr, cy + cr, d.z - 0.61], [0, 0, -1], [0.96, 0.88, 0.64, 0.75]);
        pushQuad([d.x + 0.61, cy - cr, d.z + cr], [d.x + 0.61, cy - cr, d.z - cr], [d.x + 0.61, cy + cr, d.z - cr], [d.x + 0.61, cy + cr, d.z + cr], [1, 0, 0], [0.96, 0.88, 0.64, 0.75]);
        pushQuad([d.x - 0.61, cy - cr, d.z - cr], [d.x - 0.61, cy - cr, d.z + cr], [d.x - 0.61, cy + cr, d.z + cr], [d.x - 0.61, cy + cr, d.z - cr], [-1, 0, 0], [0.96, 0.88, 0.64, 0.75]);
        // 3D Clock Hands on front face
        pushBox(d.x, cy + 0.08, d.z + 0.62, 0.02, 0.14, 0.015, [0.08, 0.08, 0.08], [0.08, 0.08, 0.08], 0.5);
        pushBox(d.x + 0.06, cy, d.z + 0.62, 0.10, 0.02, 0.015, [0.08, 0.08, 0.08], [0.08, 0.08, 0.08], 0.5);
        pushDome(d.x, twY + twH, d.z, 0.48, 0.42, 10, [0.18, 0.27, 0.24], 0.5);
        pushCylinder(d.x, twY + twH + 0.38, d.z, 0.06, 0.01, 0.55, 6, [0.22, 0.28, 0.25], [0.22, 0.28, 0.25], 0.5);
      } else if (d.kind === 'theater') {
        // Grand Nichigeki Curved Rotunda Drum + Half-Shattered Dome + Entrance Marquee!
        pushCylinder(d.x + hx * 0.22, 0.15, d.z + hz * 0.18, 1.38, 1.32, h * 0.96, 14, trimC, darkC, 1.0);
        pushCornice(d.x, 0.65, d.z + hz + 0.22, hx * 0.68, 0.12, 0.28, [0.38, 0.33, 0.26], 0.5);
        pushDome(d.x + hx * 0.22, h * 1.08, d.z + hz * 0.18, 1.22, 0.62, 12, [0.20, 0.24, 0.23], 0.5);
        pushRotBox(d.x - hx * 0.35, h * 0.80, d.z - hz * 0.25, 0.07, 0.45, 0.07, 0.3, [0.14, 0.10, 0.09], [0.14, 0.10, 0.09], 0.5, 0.24, -0.15);
      } else if (d.kind === 'ruinTall') {
        const scorchC = [c[0] * 0.65, c[1] * 0.62, c[2] * 0.59];
        pushBox(d.x - hx * 0.26, h * 0.82, d.z + hz * 0.20, hx * 0.66, h * 0.24, hz * 0.68, scorchC, [0.14, 0.13, 0.13], 1.0);
        pushBox(d.x + hx * 0.35, h * 0.82, d.z - hz * 0.28, hx * 0.46, h * 0.15, hz * 0.50, scorchC, [0.14, 0.13, 0.13], 1.0);
        // Rooftop Elevated Cylindrical Concrete/Steel Water Tank + Bent Rebar!
        if (bIdx % 2 === 1) {
          const wx = d.x + hx * 0.32, wz = d.z - hz * 0.26, wy = h * 0.96;
          pushBox(wx, h * 0.82, wz, 0.26, 0.22, 0.26, [0.16, 0.15, 0.15], [0.16, 0.15, 0.15], 0.5);
          pushCylinder(wx, wy + 0.06, wz, 0.34, 0.34, 0.48, 10, [0.30, 0.31, 0.32], [0.25, 0.26, 0.27], 0.5);
          pushDome(wx, wy + 0.54, wz, 0.34, 0.14, 10, [0.26, 0.27, 0.28], 0.5);
        }
        pushRotBox(d.x + hx * 0.18, h * 0.82, d.z + hz * 0.12, 0.06, h * 0.34, 0.06, 0.2, [0.14, 0.10, 0.09], [0.14, 0.10, 0.09], 0.5, 0.18, -0.12);
        pushRotBox(d.x - hx * 0.32, h * 0.82, d.z - hz * 0.30, 0.06, h * 0.30, 0.06, -0.4, [0.14, 0.10, 0.09], [0.14, 0.10, 0.09], 0.5, -0.22, 0.10);
      } else if (d.kind === 'brick') {
        // Stepped Meiji Red-Brick Parapet + Tall Brick Smokestack!
        pushBox(d.x, h * 0.82, d.z + hz - 0.10, hx * 0.72, 0.24, 0.12, c, trimC, 0.5);
        pushBox(d.x, h * 1.02, d.z + hz - 0.10, hx * 0.38, 0.18, 0.12, trimC, trimC, 0.5);
        pushCylinder(d.x - hx * 0.48, h * 0.78, d.z - hz * 0.42, 0.20, 0.15, 0.85, 8, [0.28, 0.12, 0.09], [0.10, 0.08, 0.08], 0.5);
      } else if (d.kind === 'shanty') {
        pushRotBox(d.x, h * 0.76, d.z, hx * 1.08, 0.16, hz * 1.08, 0.0, [0.30, 0.19, 0.13], [0.25, 0.17, 0.12], 0.5, 0.10, 0);
        pushRotBox(d.x - hx * 0.15, h * 0.88, d.z + 0.1, hx * 0.65, 0.08, hz * 0.75, 0.05, [0.34, 0.35, 0.36], [0.38, 0.39, 0.40], 0.5, -0.08, 0.04);
        pushBox(d.x, 0.35, d.z + hz + 0.05, 0.13, 0.22, 0.06, [0.95, 0.62, 0.22], [0.95, 0.62, 0.22], 0.75);
      }

      pushBox(d.x + hx * 0.6, 0, d.z + hz * 0.7, 0.44, 0.22, 0.38, [0.20, 0.18, 0.16], [0.23, 0.21, 0.19], 0.5);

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

      buildings.push({
        id: bIdx,
        name: d.name,
        kind: d.kind,
        x: d.x,
        z: d.z,
        halfX: d.halfX,
        halfZ: d.halfZ,
        h: d.kind === 'wako' ? d.h + 2.4 : d.h,
        maxH: d.kind === 'wako' ? d.h + 2.4 : d.h,
        hp: d.hp,
        maxHp: d.hp,
        destroyed: false,
        destructible: true,
        crushHit: 0,
        collapseScale: 1.0,
        heatBlue: 0,
        heatGold: 0,
        startVert,
        vertCount,
        origY,
        origCol
      });
    }

    // =========================================================================
    // 5. INTERACTIVE 3D TRAPS (Oil Pipe Towers, Oil Tanker Trucks & Liquid Nitrogen Cryo Towers)
    // =========================================================================
    const trapDefs = [
      { kind: 'oilTower', label: '港灣重油儲存塔', x: 11.4, z: -2.6, radius: 1.32, h: 2.45, blastRadius: 6.0, damage: 115, stagger: 45, yaw: 0.2 },
      { kind: 'oilTower', label: '新橋燃料油管塔', x: -6.2, z: -11.8, radius: 1.32, h: 2.45, blastRadius: 6.0, damage: 115, stagger: 45, yaw: 1.1 },
      { kind: 'oilTower', label: '京橋高壓儲油塔', x: 10.8, z: 13.8, radius: 1.32, h: 2.45, blastRadius: 6.0, damage: 115, stagger: 45, yaw: -0.6 },

      { kind: 'oilTruck', label: '銀座通油罐車', x: -2.2, z: 6.2, radius: 0.95, h: 1.10, blastRadius: 4.2, damage: 75, stagger: 30, yaw: 1.48 },
      { kind: 'oilTruck', label: '晴海通油罐車', x: 3.2, z: -1.8, radius: 0.95, h: 1.10, blastRadius: 4.2, damage: 75, stagger: 30, yaw: 0.12 },
      { kind: 'oilTruck', label: '數寄屋橋油罐車', x: -11.8, z: -5.8, radius: 0.95, h: 1.10, blastRadius: 4.2, damage: 75, stagger: 30, yaw: 0.45 },
      { kind: 'oilTruck', label: '一丁目油罐車', x: 2.6, z: 18.2, radius: 0.95, h: 1.10, blastRadius: 4.2, damage: 75, stagger: 30, yaw: -1.42 },

      { kind: 'cryoTower', label: '銀座液態氮冷卻塔', x: -5.8, z: 3.6, radius: 1.20, h: 2.55, blastRadius: 5.5, damage: 25, stagger: 15, freezeSec: 2.0 },
      { kind: 'cryoTower', label: '東銀座液態氮塔', x: 7.2, z: 3.2, radius: 1.20, h: 2.55, blastRadius: 5.5, damage: 25, stagger: 15, freezeSec: 2.0 },
      { kind: 'cryoTower', label: '有樂町急凍氮氣塔', x: -11.5, z: 11.8, radius: 1.20, h: 2.55, blastRadius: 5.5, damage: 25, stagger: 15, freezeSec: 2.0 }
    ];

    const traps = [];
    for (let tIdx = 0; tIdx < trapDefs.length; tIdx++) {
      const d = trapDefs[tIdx];
      const startVert = pos.length / 3;

      if (d.kind === 'oilTower') {
        // Concrete bund pad + 16-sided Rust-Red Steel Oil Tank + Yellow Hazard Band + Catwalk Ring + Overhead Oil Pipe!
        pushCylinder(d.x, 0, d.z, d.radius * 1.08, d.radius * 1.05, 0.18, 14, [0.22, 0.21, 0.20], [0.26, 0.25, 0.24], 0.5);
        pushCylinder(d.x, 0.18, d.z, d.radius * 0.88, d.radius * 0.88, d.h * 0.82, 16, [0.46, 0.14, 0.09], [0.35, 0.12, 0.08], 0.5);
        // Bright yellow industrial hazard band around mid-tank
        pushCylinder(d.x, d.h * 0.46, d.z, d.radius * 0.90, d.radius * 0.90, 0.26, 16, [0.82, 0.56, 0.10], [0.82, 0.56, 0.10], 0.5);
        // Steel catwalk ring + spherical tank dome + overhead bent oil pipeline + glowing warning beacon!
        pushCylinder(d.x, d.h * 0.86, d.z, d.radius * 0.98, d.radius * 0.98, 0.07, 16, [0.18, 0.17, 0.17], [0.24, 0.23, 0.22], 0.5);
        pushDome(d.x, d.h * 0.98, d.z, d.radius * 0.88, 0.38, 14, [0.40, 0.13, 0.09], 0.5);
        pushHorizontalCylinder(d.x + 0.55, 0.85, d.z, 0.16, 1.55, 8, [0.52, 0.18, 0.08], [0.30, 0.12, 0.06], 0.5, d.yaw || 0);
        pushBox(d.x, d.h + 0.36, d.z, 0.11, 0.22, 0.11, [1.0, 0.42, 0.08], [1.0, 0.65, 0.15], 0.75);
      } else if (d.kind === 'oilTruck') {
        const yw = d.yaw || 0;
        const cy = Math.cos(yw), sy = Math.sin(yw);
        const off = (lx, lz) => [d.x + lx * cy + lz * sy, d.z - lx * sy + lz * cy];
        // Chassis + Cab + Windshield + 6 Tires + Cylindrical Red/Orange Fuel Tanker!
        pushRotBox(d.x, 0.16, d.z, 1.18, 0.14, 0.44, yw, [0.14, 0.14, 0.15], [0.18, 0.18, 0.19], 0.5);
        const cabP = off(0.82, 0);
        pushRotBox(cabP[0], 0.28, cabP[1], 0.36, 0.52, 0.42, yw, [0.26, 0.28, 0.22], [0.30, 0.32, 0.25], 0.5);
        const tankP = off(-0.26, 0);
        pushHorizontalCylinder(tankP[0], 0.62, tankP[1], 0.40, 1.52, 12, [0.76, 0.22, 0.09], [0.58, 0.16, 0.07], 0.5, yw);
        pushHorizontalCylinder(tankP[0], 0.62, tankP[1], 0.415, 0.34, 12, [0.88, 0.64, 0.12], [0.88, 0.64, 0.12], 0.5, yw);
        for (const wx of [-0.78, -0.15, 0.78]) {
          for (const wz of [-0.42, 0.42]) {
            const wp = off(wx, wz);
            pushRotBox(wp[0], 0.02, wp[1], 0.18, 0.28, 0.08, yw, [0.08, 0.08, 0.09], [0.10, 0.10, 0.11], 0.5);
          }
        }
      } else if (d.kind === 'cryoTower') {
        // Cryogenic Concrete Pad + Twin Brushed-Silver LN2 Pressure Cylinders (0.85) + Spherical Cryo Header + Cyan Gauge!
        pushCylinder(d.x, 0, d.z, d.radius * 1.05, d.radius * 1.02, 0.18, 12, [0.26, 0.29, 0.33], [0.32, 0.36, 0.40], 0.5);
        pushCylinder(d.x - 0.42, 0.18, d.z - 0.12, 0.40, 0.40, d.h * 0.86, 12, [0.78, 0.88, 0.96], [0.85, 0.93, 1.0], 0.85);
        pushCylinder(d.x + 0.42, 0.18, d.z + 0.12, 0.40, 0.40, d.h * 0.86, 12, [0.78, 0.88, 0.96], [0.85, 0.93, 1.0], 0.85);
        pushDome(d.x - 0.42, d.h * 0.86 + 0.18, d.z - 0.12, 0.40, 0.26, 12, [0.84, 0.93, 1.0], 0.85);
        pushDome(d.x + 0.42, d.h * 0.86 + 0.18, d.z + 0.12, 0.40, 0.26, 12, [0.84, 0.93, 1.0], 0.85);
        // Central Ice-Blue Cryogenic Condenser Core + Insulated Piping + Glowing Cyan Beacon
        pushCylinder(d.x, 0.55, d.z, 0.54, 0.54, 0.95, 12, [0.24, 0.72, 0.96], [0.35, 0.82, 1.0], 0.85);
        pushBox(d.x, d.h * 0.72, d.z, 0.62, 0.10, 0.22, [0.45, 0.82, 0.98], [0.55, 0.88, 1.0], 0.85);
        pushBox(d.x, d.h + 0.22, d.z, 0.14, 0.22, 0.14, [0.25, 0.90, 1.0], [0.45, 0.96, 1.0], 0.75);
      }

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

      traps.push({
        id: tIdx,
        name: d.kind + '_' + tIdx,
        kind: d.kind,
        x: d.x,
        z: d.z,
        radius: d.radius,
        halfX: d.radius,
        halfZ: d.radius,
        h: d.h,
        maxH: d.h,
        blastRadius: d.blastRadius,
        damage: d.damage,
        stagger: d.stagger,
        freezeSec: d.freezeSec || 0,
        triggered: false,
        respawnTimer: 0,
        collapseScale: 1.0,
        startVert,
        vertCount,
        origY,
        origCol
      });
    }

    return {
      positions: new Float32Array(pos),
      normals: new Float32Array(nrm),
      colors: new Float32Array(col),
      indices: pos.length / 3 > 65535 ? new Uint32Array(idx) : new Uint16Array(idx),
      buildings,
      craters,
      traps,
      isWaterAt,
      WATER_LEVEL,
      shoreSignedDist,
      getGroundHeight,
      getWaterDepth
    };
  }

  return {
    WATER_LEVEL,
    isWaterAt,
    shoreSignedDist,
    getGroundHeight,
    getWaterDepth,
    buildGinza1949Environment
  };
});
