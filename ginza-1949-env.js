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

  // Vertex aColor.a encoding for ENV_FS shader:
  //   0.0 = Cracked 1949 Ginza asphalt / scorched dirt ground & streetcar avenue
  //   0.25 = Bomb crater glowing charcoal-ember ground
  //   0.50 = Concrete seawall / piers / rubble / rusted ships (no building windows)
  //   0.75 = Wako Clock face / warm post-war lantern emissive accent
  //   >= 1.0 = 1949 Building facade (1.0 base + heatGlow; positive fractional = window mask + scorch!)
  //            Note: separate `heatType` uniform/attribute or encoded in alpha:
  //            1.0 .. 2.5 = Building with cyan/fire scorch; we store RGB heat directly when updating VBO!

  function isWaterAt(x, z) {
    // Curved 1949 Tsukiji / Tokyo Bay coastline on East (+X > 13.5) and South (-Z < -14.5)
    const coastX = 13.5 - Math.sin(z * 0.09) * 1.8;
    const coastZ = -14.5 + Math.cos(x * 0.08) * 1.6;
    // Exclude the main harbor pier jutting into Tokyo Bay at z in [-4.2, -1.2], x in [12, 24]
    if (x >= 12.0 && x <= 23.5 && z >= -4.2 && z <= -1.2) return false;
    return x > coastX || z < coastZ;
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
        // Apply roll (Z), pitch (X), then yaw (Y)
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

    // =========================================================================
    // 1. 1949 SCORCHED GINZA LANDMASS, BOULEVARDS, SEAWALL & SEABED
    // =========================================================================
    // Dark muddy seabed beneath entire arena (y = -0.36)
    const S = 58;
    pushQuad([-S, -0.36, -S], [-S, -0.36, S], [S, -0.36, S], [S, -0.36, -S], [0, 1, 0], [0.05, 0.065, 0.075, 0.5]);

    // Tiled Ginza Landmass Grid (-44..14 in X, -15..44 in Z) following the curved seawall!
    const tileStep = 4.0;
    for (let gx = -44; gx < 16; gx += tileStep) {
      for (let gz = -18; gz < 44; gz += tileStep) {
        const cx = gx + tileStep * 0.5;
        const cz = gz + tileStep * 0.5;
        if (isWaterAt(cx, cz)) continue;

        // Determine if on Ginza-dori (x near -2) or Harumi-dori (z near 2)
        const onMainAve = Math.abs(cx + 2.0) < 3.4 || Math.abs(cz - 2.0) < 3.4;
        const ashNoise = 0.88 + 0.24 * Math.sin(cx * 0.37 + cz * 0.29);
        const cGround = onMainAve
          ? [0.125 * ashNoise, 0.120 * ashNoise, 0.118 * ashNoise, 0.0]
          : [0.145 * ashNoise, 0.128 * ashNoise, 0.108 * ashNoise, 0.0];

        pushQuad(
          [gx, 0.0, gz + tileStep],
          [gx + tileStep, 0.0, gz + tileStep],
          [gx + tileStep, 0.0, gz],
          [gx, 0.0, gz],
          [0, 1, 0],
          cGround
        );

        // Concrete Seawall Skirt along tiles bordering Tokyo Bay!
        if (isWaterAt(cx + tileStep, cz)) {
          pushBox(gx + tileStep, -0.38, cz, 0.38, 0.50, tileStep * 0.52, [0.24, 0.23, 0.21], [0.30, 0.29, 0.26], 0.5);
        }
        if (isWaterAt(cx, cz - tileStep)) {
          pushBox(cx, -0.38, gz, tileStep * 0.52, 0.50, 0.38, [0.24, 0.23, 0.21], [0.30, 0.29, 0.26], 0.5);
        }
      }
    }

    // Tokyo Bay Harbor Pier (築地棧橋) jutting into the water at z = -2.7, x = 12..23.5
    pushBox(17.8, -0.15, -2.7, 6.0, 0.28, 1.55, [0.22, 0.20, 0.18], [0.27, 0.25, 0.22], 0.5);
    for (let px = 13.0; px <= 23.0; px += 2.5) {
      pushBox(px, -0.40, -4.1, 0.18, 0.72, 0.18, [0.16, 0.13, 0.10], [0.20, 0.16, 0.12], 0.5);
      pushBox(px, -0.40, -1.3, 0.18, 0.72, 0.18, [0.16, 0.13, 0.10], [0.20, 0.16, 0.12], 0.5);
    }
    // Bombed-out Harbor Lattice Steel Crane on Pier
    pushRotBox(21.2, 0.12, -2.7, 0.45, 2.8, 0.45, 0.2, [0.22, 0.14, 0.10], [0.25, 0.16, 0.11], 0.5, 0.14, 0.08);
    pushRotBox(22.1, 2.65, -2.5, 1.85, 0.22, 0.22, 0.2, [0.24, 0.15, 0.10], [0.26, 0.16, 0.11], 0.5, -0.32, 0.0);

    // =========================================================================
    // 2. 1949 GINZA STREETCAR RAILS, WRECKED TODEN TRAMS & BOMB CRATERS
    // =========================================================================
    // Toden Streetcar Steel Rails along Ginza-dori (x = -2.0) & Harumi-dori (z = 2.0)
    for (const rx of [-2.45, -1.55]) {
      pushBox(rx, 0.005, 13.5, 0.04, 0.02, 27.5, [0.28, 0.26, 0.25], [0.36, 0.34, 0.32], 0.5);
    }
    for (const rz of [1.55, 2.45]) {
      pushBox(-13.5, 0.005, rz, 26.5, 0.02, 0.04, [0.28, 0.26, 0.25], [0.36, 0.34, 0.32], 0.5);
    }

    // Two Burned/Derailed 1949 Tokyo Toden Streetcars (東京都電綠米雙色電車殘骸)
    const trams = [
      { x: -2.1, z: 9.8, yaw: 0.22, roll: 0.12 },
      { x: -9.4, z: 1.8, yaw: 1.38, roll: -0.16 }
    ];
    for (const tr of trams) {
      pushRotBox(tr.x, 0.02, tr.z, 0.44, 0.36, 1.35, tr.yaw, [0.16, 0.24, 0.17], [0.14, 0.20, 0.15], 0.5, tr.roll, 0);
      pushRotBox(tr.x, 0.36, tr.z, 0.42, 0.28, 1.30, tr.yaw, [0.44, 0.40, 0.28], [0.22, 0.20, 0.18], 0.5, tr.roll, 0);
    }

    // Tilted 1949 Wooden Telegraph Poles along Ginza-dori
    for (let pz = -10; pz <= 26; pz += 7.5) {
      pushRotBox(-5.2, 0.0, pz, 0.07, 1.95, 0.07, 0.0, [0.18, 0.13, 0.09], [0.20, 0.15, 0.10], 0.5, (pz % 2 === 0 ? 0.14 : -0.11), 0.06);
    }

    // Smoldering Air-Raid / Artillery Bomb Craters (焦黑彈坑與餘燼)
    const craters = [
      { x: -2.2, z: -5.2, r: 2.1 },
      { x: 4.8,  z: 2.2,  r: 1.8 },
      { x: -12.5, z: 8.6, r: 2.4 },
      { x: 3.2,  z: 15.4, r: 1.9 },
      { x: -8.2, z: -9.5, r: 2.0 }
    ];
    for (const cr of craters) {
      const segs = 10;
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        const rIn = cr.r * 0.55, rOut = cr.r;
        // Raised ash rim + glowing ember pit center (alpha = 0.25)
        pushQuad(
          [cr.x, 0.012, cr.z],
          [cr.x + Math.cos(a0) * rIn, 0.012, cr.z + Math.sin(a0) * rIn],
          [cr.x + Math.cos(a1) * rIn, 0.012, cr.z + Math.sin(a1) * rIn],
          [cr.x, 0.012, cr.z],
          [0, 1, 0],
          [0.32, 0.11, 0.03, 0.25]
        );
        pushQuad(
          [cr.x + Math.cos(a0) * rIn, 0.015, cr.z + Math.sin(a0) * rIn],
          [cr.x + Math.cos(a0) * rOut, 0.08, cr.z + Math.sin(a0) * rOut],
          [cr.x + Math.cos(a1) * rOut, 0.08, cr.z + Math.sin(a1) * rOut],
          [cr.x + Math.cos(a1) * rIn, 0.015, cr.z + Math.sin(a1) * rIn],
          [0, 1, 0],
          [0.09, 0.08, 0.075, 0.5]
        );
      }
    }

    // =========================================================================
    // 3. HALF-SUNK 1949 RUSTED SHIPS IN TOKYO BAY (東京灣半沉貨輪與巡邏艇)
    // =========================================================================
    // Ship #1: Half-sunk wartime steel cargo freighter at [22.5, -9.5]
    pushRotBox(22.5, -0.25, -9.5, 1.35, 1.15, 4.4, 0.38, [0.22, 0.12, 0.09], [0.18, 0.14, 0.12], 0.5, 0.22, -0.09);
    pushRotBox(22.3, 0.65, -8.8, 0.85, 0.95, 1.35, 0.38, [0.30, 0.27, 0.23], [0.24, 0.22, 0.20], 0.5, 0.22, -0.09);
    pushRotBox(22.2, 1.35, -9.8, 0.28, 1.15, 0.28, 0.38, [0.14, 0.10, 0.09], [0.10, 0.08, 0.08], 0.5, 0.22, -0.09);

    // Ship #2: Listing patrol boat near southern bay [4.5, -21.5]
    pushRotBox(4.5, -0.22, -21.5, 0.85, 0.82, 2.8, -1.15, [0.20, 0.21, 0.23], [0.16, 0.17, 0.18], 0.5, -0.26, 0.11);
    pushRotBox(4.3, 0.42, -21.3, 0.52, 0.68, 0.85, -1.15, [0.25, 0.26, 0.28], [0.20, 0.21, 0.22], 0.5, -0.26, 0.11);

    // Distant War-Torn Tokyo Ruin Skyline Silhouette ONLY on inland West/North Ginza horizon
    // (Keep Eastern & Southern Tokyo Bay sea 100% open with ZERO large buildings on the water!)
    for (let i = 0; i < 24; i++) {
      const ang = (i / 24) * Math.PI * 2;
      const dist = 47 + (i % 3) * 3.5;
      const sx = Math.cos(ang) * dist;
      const sz = Math.sin(ang) * dist;
      if (isWaterAt(sx, sz) || sx > 10.0 || sz < -12.0) continue;
      const sh = 2.2 + (i * 1.4 % 3.6);
      pushBox(sx, -0.2, sz, 1.8 + (i % 2) * 0.9, sh, 1.6, [0.10, 0.095, 0.095], [0.08, 0.08, 0.08], 0.5);
    }

    // =========================================================================
    // 4. DESTRUCTIBLE 1949 BOMBED-OUT GINZA BUILDINGS & LANDMARKS
    //    Authentic 1949 Post-War Scale: 2-6 story bombed pre-war structures (1.1m..2.8m)
    //    framing the central Ginza 4-Chome Plaza so 50m+ Kaiju tower colossally over Ginza!
    // =========================================================================
    const buildingDefs = [
      // Landmark: 1949 Ginza 4-Chome Wako Clock Tower (銀座和光本館鐘樓殘骸) overlooking the central intersection!
      { name: '銀座和光鐘樓', kind: 'wako', x: -8.6, z: 7.8, halfX: 1.75, halfZ: 1.65, h: 2.55, c: [0.40, 0.36, 0.30], hp: 180 },
      // Scorched Department Stores & Pre-War Concrete Shells framing Ginza-dori & Harumi-dori
      { name: '三越焦黑百貨殘骸', kind: 'ruinTall', x: 6.8, z: 8.6, halfX: 1.70, halfZ: 1.55, h: 2.75, c: [0.27, 0.24, 0.22], hp: 150 },
      { name: '松屋銀座半毀大樓', kind: 'ruinTall', x: 6.9, z: 15.6, halfX: 1.65, halfZ: 1.75, h: 2.65, c: [0.28, 0.26, 0.23], hp: 145 },
      { name: '銀座紅磚商館殘骸', kind: 'brick', x: -8.8, z: 15.2, halfX: 1.50, halfZ: 1.50, h: 2.15, c: [0.36, 0.17, 0.12], hp: 115 },
      { name: '日劇風圓頂半毀劇院', kind: 'theater', x: -16.2, z: -2.4, halfX: 2.05, halfZ: 1.80, h: 2.60, c: [0.33, 0.29, 0.24], hp: 165 },
      { name: '服部舊館紅磚樓', kind: 'brick', x: -9.2, z: -5.4, halfX: 1.45, halfZ: 1.35, h: 2.05, c: [0.35, 0.16, 0.12], hp: 110 },
      { name: '築地報社焦土大樓', kind: 'ruinTall', x: 6.8, z: -5.8, halfX: 1.55, halfZ: 1.45, h: 2.45, c: [0.25, 0.23, 0.21], hp: 130 },
      { name: '京橋電話局殘骸', kind: 'ruinTall', x: -2.2, z: 22.5, halfX: 1.80, halfZ: 1.50, h: 2.70, c: [0.27, 0.25, 0.23], hp: 140 },
      { name: '銀座一丁目紅磚倉庫', kind: 'brick', x: 10.2, z: 2.2, halfX: 1.45, halfZ: 1.35, h: 1.95, c: [0.34, 0.15, 0.11], hp: 105 },
      { name: '木挽町燒夷彈殘樓', kind: 'ruinTall', x: 10.5, z: 10.2, halfX: 1.45, halfZ: 1.45, h: 2.35, c: [0.23, 0.21, 0.20], hp: 120 },
      { name: '數寄屋橋半塌銀行', kind: 'ruinTall', x: -16.4, z: 7.2, halfX: 1.70, halfZ: 1.50, h: 2.50, c: [0.30, 0.28, 0.25], hp: 135 },
      { name: '有樂町紅磚高架殘骸', kind: 'brick', x: -16.2, z: 15.5, halfX: 1.60, halfZ: 1.65, h: 2.15, c: [0.33, 0.16, 0.12], hp: 115 },
      { name: '新橋焦黑事務所', kind: 'ruinTall', x: -15.2, z: -10.5, halfX: 1.55, halfZ: 1.40, h: 2.30, c: [0.24, 0.22, 0.21], hp: 120 },
      { name: '銀座七丁目殘樓', kind: 'brick', x: 4.8, z: -10.8, halfX: 1.40, halfZ: 1.30, h: 1.95, c: [0.32, 0.16, 0.13], hp: 100 },
      { name: '戰後黑市木造棚屋群 A', kind: 'shanty', x: -12.2, z: 2.2, halfX: 1.20, halfZ: 1.10, h: 1.05, c: [0.26, 0.18, 0.12], hp: 55 },
      { name: '戰後黑市木造棚屋群 B', kind: 'shanty', x: -2.4, z: -10.8, halfX: 1.25, halfZ: 1.05, h: 1.00, c: [0.25, 0.17, 0.11], hp: 55 },
      { name: '築地港灣倉庫 A', kind: 'shanty', x: 10.6, z: -7.2, halfX: 1.40, halfZ: 1.15, h: 1.35, c: [0.24, 0.19, 0.16], hp: 75 },
      { name: '銀座裏通木造居酒屋', kind: 'shanty', x: -8.5, z: 21.2, halfX: 1.25, halfZ: 1.15, h: 1.15, c: [0.27, 0.18, 0.12], hp: 60 },
      { name: '晴海通角樓殘骸', kind: 'ruinTall', x: 10.2, z: 17.8, halfX: 1.55, halfZ: 1.50, h: 2.50, c: [0.26, 0.24, 0.22], hp: 130 }
    ];

    const buildings = [];
    for (let bIdx = 0; bIdx < buildingDefs.length; bIdx++) {
      const d = buildingDefs[bIdx];
      const startVert = pos.length / 3;
      const hx = d.halfX, hz = d.halfZ, h = d.h;
      const c = d.c;

      // Main scarred lower/mid structure
      pushBox(d.x, 0, d.z, hx, h * 0.78, hz, c, [c[0] * 0.65, c[1] * 0.63, c[2] * 0.60], 1.0);

      if (d.kind === 'wako') {
        // Iconic Wako Neo-Renaissance Upper Tier + Square Clock Tower + Clock Faces + Turret Spire!
        pushBox(d.x, h * 0.78, d.z, hx * 0.82, h * 0.24, hz * 0.82, [c[0] * 0.95, c[1] * 0.92, c[2] * 0.88], [0.24, 0.22, 0.20], 1.0);
        const twH = 1.95;
        const twY = h * 1.02;
        pushBox(d.x, twY, d.z, 0.58, twH, 0.58, [0.40, 0.37, 0.31], [0.22, 0.25, 0.24], 0.5);
        // Glowing warm vintage clock faces on all 4 sides of Wako Clock Tower (alpha = 0.75)
        const cy = twY + twH * 0.58;
        const cr = 0.26;
        pushQuad([d.x - cr, cy - cr, d.z + 0.59], [d.x + cr, cy - cr, d.z + 0.59], [d.x + cr, cy + cr, d.z + 0.59], [d.x - cr, cy + cr, d.z + 0.59], [0, 0, 1], [0.95, 0.84, 0.55, 0.75]);
        pushQuad([d.x + cr, cy - cr, d.z - 0.59], [d.x - cr, cy - cr, d.z - 0.59], [d.x - cr, cy + cr, d.z - 0.59], [d.x + cr, cy + cr, d.z - 0.59], [0, 0, -1], [0.95, 0.84, 0.55, 0.75]);
        pushQuad([d.x + 0.59, cy - cr, d.z + cr], [d.x + 0.59, cy - cr, d.z - cr], [d.x + 0.59, cy + cr, d.z - cr], [d.x + 0.59, cy + cr, d.z + cr], [1, 0, 0], [0.95, 0.84, 0.55, 0.75]);
        pushBox(d.x, twY + twH, d.z, 0.32, 0.55, 0.32, [0.18, 0.24, 0.22], [0.15, 0.20, 0.18], 0.5);
      } else if (d.kind === 'ruinTall' || d.kind === 'brick' || d.kind === 'theater') {
        // Bombed-out asymmetric shattered upper roofline + charred steel girders sticking out!
        const scorchC = [c[0] * 0.58, c[1] * 0.54, c[2] * 0.52];
        pushBox(d.x - hx * 0.28, h * 0.78, d.z + hz * 0.22, hx * 0.65, h * 0.26, hz * 0.68, scorchC, [0.12, 0.11, 0.11], 1.0);
        pushBox(d.x + hx * 0.35, h * 0.78, d.z - hz * 0.30, hx * 0.45, h * 0.15, hz * 0.52, scorchC, [0.12, 0.11, 0.11], 1.0);
        // Exposed dark rusted steel I-beams / rebar on bombed roof
        pushBox(d.x + hx * 0.2, h * 0.78, d.z + hz * 0.1, 0.07, h * 0.36, 0.07, [0.12, 0.09, 0.08], [0.12, 0.09, 0.08], 0.5);
        pushBox(d.x - hx * 0.3, h * 0.78, d.z - hz * 0.3, 0.07, h * 0.32, 0.07, [0.12, 0.09, 0.08], [0.12, 0.09, 0.08], 0.5);
      } else if (d.kind === 'shanty') {
        // Slanted corrugated tin / wooden plank roof + warm izakaya doorway lantern!
        pushRotBox(d.x, h * 0.76, d.z, hx * 1.04, 0.24, hz * 1.04, 0.0, [0.28, 0.16, 0.11], [0.22, 0.14, 0.10], 0.5, 0.08, 0);
        pushBox(d.x, 0.35, d.z + hz + 0.04, 0.14, 0.22, 0.06, [0.95, 0.55, 0.18], [0.95, 0.55, 0.18], 0.75);
      }

      // Bomb rubble skirt around building base
      pushBox(d.x + hx * 0.6, 0, d.z + hz * 0.7, 0.48, 0.26, 0.42, [0.18, 0.16, 0.14], [0.20, 0.18, 0.16], 0.5);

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

    return {
      positions: new Float32Array(pos),
      normals: new Float32Array(nrm),
      colors: new Float32Array(col),
      indices: pos.length / 3 > 65535 ? new Uint32Array(idx) : new Uint16Array(idx),
      buildings,
      craters,
      isWaterAt
    };
  }

  return {
    isWaterAt,
    buildGinza1949Environment
  };
});
