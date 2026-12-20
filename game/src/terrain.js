// Solstice Wings — procedural sunset archipelago terrain, island runway, lighthouse,
// natural sea arch, and CVN-14 Solstice aircraft carrier geometry + surface collision queries.

import { CARRIER, ISLAND_RUNWAY, ISLANDS, LIGHTHOUSE_POS } from './config.js';
import { MeshBuilder } from './geometry.js';
import { clamp, lerp, smoothstep, vec3Cross, vec3Norm, vec3Sub } from './math.js';

function hash2D(ix, iz) {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
}

function fbm(x, z, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, z * freq) * amp;
    freq *= 2.04;
    amp *= 0.5;
  }
  return sum;
}

// Deterministic terrain elevation (meters above sea level; negative under ocean).
export function sampleTerrainHeight(x, z) {
  let height = -16.0;

  for (let i = 0; i < ISLANDS.length; i++) {
    const isl = ISLANDS[i];
    const dx = (x - isl.x) / isl.rx;
    const dz = (z - isl.z) / isl.rz;
    const r2 = dx * dx + dz * dz;
    if (r2 > 2.35) continue;

    const r = Math.sqrt(r2);
    const angle = Math.atan2(dz, dx);
    const coastWarp =
      0.16 * Math.sin(angle * 3 + isl.seed) +
      0.09 * Math.cos(angle * 5 - isl.seed * 0.7) +
      0.08 * (fbm(x * 0.0045 + isl.seed, z * 0.0045, 3) - 0.5);
    const nr = Math.max(0, r + coastWarp);
    if (nr >= 1.25) continue;

    let profile = Math.pow(clamp(1 - nr / 1.15, 0, 1), 1.65);
    const ridgeNoise = fbm(x * 0.0042 + isl.seed * 3.1, z * 0.0042 + isl.seed * 1.7, 4);
    const fineNoise = fbm(x * 0.015 + isl.seed, z * 0.015, 2);

    let h = -14 + profile * (isl.peak * (0.68 + 0.55 * ridgeNoise) + 14) + (fineNoise - 0.5) * 14 * profile;

    if (isl.caldera) {
      // Sculpt a volcanic caldera rim with a scenic flight saddle across the crater.
      const rim = Math.exp(-Math.pow((nr - 0.42) / 0.22, 2)) * 96;
      const bowl = Math.exp(-Math.pow(nr / 0.26, 2)) * 115;
      h += rim - bowl;
    }

    if (isl.arch) {
      // Carve a coastal channel right through the center so our 3D stone sea arch bridges it cleanly.
      const chan = Math.exp(-Math.pow((x - isl.x) / 62, 2)) * Math.exp(-Math.pow((z - isl.z) / 260, 2));
      h = lerp(h, -9.0, clamp(chan * 1.35, 0, 1));
    }

    if (isl.flatTop) {
      // Solstice Atoll: gently sculpted western ridge + broad flat airfield plateau.
      const hill = Math.exp(-Math.pow((x - (isl.x - 210)) / 145, 2) - Math.pow((z - (isl.z + 40)) / 240, 2)) * 66;
      const eastRidge = Math.exp(-Math.pow((x - (isl.x + 240)) / 120, 2) - Math.pow((z - (isl.z - 120)) / 190, 2)) * 52;
      h = Math.max(h * 0.32 + 12 * profile, -14 + profile * 34) + hill + eastRidge;
    }

    if (h > height) height = h;
  }

  // Smoothly flatten the Island Runway 36/18 pad and apron on Solstice Atoll.
  const rdx = Math.abs(x - ISLAND_RUNWAY.cx);
  const rdz = Math.abs(z - ISLAND_RUNWAY.cz);
  const padHalfW = ISLAND_RUNWAY.width * 0.5 + 34;
  const padHalfL = ISLAND_RUNWAY.length * 0.5 + 55;
  if (rdx < padHalfW + 85 && rdz < padHalfL + 95) {
    const bx = 1 - smoothstep(padHalfW, padHalfW + 85, rdx);
    const bz = 1 - smoothstep(padHalfL, padHalfL + 95, rdz);
    const blend = bx * bz;
    height = lerp(height, ISLAND_RUNWAY.elevation, blend);
  }

  return height;
}

// Convert world (x, z) into Carrier CVN-14 local coordinates:
// localZ negative = toward bow, localX positive = starboard (toward island tower).
export function worldToCarrierLocal(x, z) {
  const dx = x - CARRIER.cx;
  const dz = z - CARRIER.cz;
  const c = Math.cos(CARRIER.headingRad);
  const s = Math.sin(CARRIER.headingRad);
  // Heading 0 -> forward is -Z. Rotating world by +headingRad aligns forward with -Z.
  const localX = dx * c + dz * s;
  const localZ = -dx * s + dz * c;
  return { localX, localZ };
}

export function carrierLocalToWorld(localX, localY, localZ) {
  const c = Math.cos(CARRIER.headingRad);
  const s = Math.sin(CARRIER.headingRad);
  return [
    CARRIER.cx + localX * c - localZ * s,
    localY,
    CARRIER.cz + localX * s + localZ * c,
  ];
}

// Exact surface query used by flight physics & landing gear contact.
export function sampleLandingSurface(x, z, aircraftY = 0) {
  // Check Aircraft Carrier CVN-14 deck first.
  const { localX, localZ } = worldToCarrierLocal(x, z);
  const halfLen = CARRIER.length * 0.5;
  const halfBeam = CARRIER.beam * 0.5;
  if (Math.abs(localX) <= halfBeam && Math.abs(localZ) <= halfLen) {
    // Superstructure tower collision zone on starboard side.
    const inTower = localX > 16 && localX < 28 && localZ > -38 && localZ < 32;
    if (inTower && aircraftY < CARRIER.deckY + 34) {
      return {
        kind: 'structure',
        name: `${CARRIER.name} ISLAND TOWER`,
        height: CARRIER.deckY + 36,
        arrestorZone: false,
        centerOffset: localX,
      };
    }
    if (aircraftY >= CARRIER.deckY - 6) {
      const arrestorZone =
        localX > -22 &&
        localX < 14 &&
        localZ >= CARRIER.arrestorZMin &&
        localZ <= CARRIER.arrestorZMax;
      return {
        kind: 'carrier',
        name: CARRIER.name,
        height: CARRIER.deckY,
        arrestorZone,
        centerOffset: localX + 3,
        headingRad: CARRIER.headingRad,
      };
    }
  }

  // Check Island Runway 36/18 on Solstice Atoll.
  const rdx = x - ISLAND_RUNWAY.cx;
  const rdz = z - ISLAND_RUNWAY.cz;
  if (Math.abs(rdx) <= ISLAND_RUNWAY.width * 0.5 + 4 && Math.abs(rdz) <= ISLAND_RUNWAY.length * 0.5 + 8) {
    return {
      kind: 'runway',
      name: ISLAND_RUNWAY.name,
      height: ISLAND_RUNWAY.elevation,
      arrestorZone: false,
      centerOffset: rdx,
      headingRad: ISLAND_RUNWAY.headingRad,
    };
  }

  const terrainH = sampleTerrainHeight(x, z);
  if (terrainH > 0.15) {
    return { kind: 'terrain', name: 'ISLAND TERRAIN', height: terrainH, arrestorZone: false, centerOffset: 0 };
  }
  return { kind: 'water', name: 'OPEN OCEAN', height: 0, arrestorZone: false, centerOffset: 0 };
}

function terrainBiomeColor(x, y, z, ny) {
  const slope = 1 - clamp(ny, 0, 1);
  const variation = fbm(x * 0.012, z * 0.012, 3);
  if (y < 2.8) {
    // Wet golden-coral shoreline sand
    const t = smoothstep(-2, 2.8, y);
    return [lerp(0.68, 0.90, t), lerp(0.56, 0.77, t), lerp(0.38, 0.54, t)];
  }
  if (y < 7.5 && slope < 0.28) {
    // Dry warm beach transitioning into coastal scrub
    const t = smoothstep(2.8, 7.5, y);
    return [lerp(0.90, 0.34, t), lerp(0.77, 0.56, t), lerp(0.54, 0.28, t)];
  }
  if (slope > 0.34 || y > 210) {
    // Dramatic volcanic basalt rock & sunlit cliff strata
    const rock = 0.25 + 0.18 * variation;
    const warm = smoothstep(140, 290, y) * 0.12;
    return [rock + 0.09 + warm, rock + 0.03 + warm * 0.5, rock + 0.02];
  }
  // Lush tropical emerald canopy & highland meadow
  const alt = smoothstep(12, 180, y);
  const gBase = lerp(0.46, 0.32, alt) + (variation - 0.5) * 0.12;
  const rBase = lerp(0.20, 0.34, alt) + (variation - 0.5) * 0.08;
  const bBase = lerp(0.18, 0.19, alt);
  return [clamp(rBase, 0.1, 0.8), clamp(gBase, 0.15, 0.7), clamp(bBase, 0.1, 0.5)];
}

export function buildArchipelagoTerrainMesh() {
  const gridN = 192;
  const halfSpan = 2400;
  const step = (halfSpan * 2) / gridN;
  const vertsPerSide = gridN + 1;
  const heights = new Float32Array(vertsPerSide * vertsPerSide);

  for (let gz = 0; gz < vertsPerSide; gz++) {
    const z = -halfSpan + gz * step;
    for (let gx = 0; gx < vertsPerSide; gx++) {
      const x = -halfSpan + gx * step;
      heights[gz * vertsPerSide + gx] = sampleTerrainHeight(x, z);
    }
  }

  const verts = new Float32Array(vertsPerSide * vertsPerSide * 10);
  const indices = [];

  for (let gz = 0; gz < vertsPerSide; gz++) {
    const z = -halfSpan + gz * step;
    for (let gx = 0; gx < vertsPerSide; gx++) {
      const x = -halfSpan + gx * step;
      const idx = gz * vertsPerSide + gx;
      const y = heights[idx];

      const hL = heights[gz * vertsPerSide + Math.max(0, gx - 1)];
      const hR = heights[gz * vertsPerSide + Math.min(gridN, gx + 1)];
      const hD = heights[Math.max(0, gz - 1) * vertsPerSide + gx];
      const hU = heights[Math.min(gridN, gz + 1) * vertsPerSide + gx];
      const n = vec3Norm([hL - hR, 2 * step, hD - hU]);
      const col = terrainBiomeColor(x, y, z, n[1]);

      const o = idx * 10;
      verts[o] = x;
      verts[o + 1] = y;
      verts[o + 2] = z;
      verts[o + 3] = n[0];
      verts[o + 4] = n[1];
      verts[o + 5] = n[2];
      verts[o + 6] = col[0];
      verts[o + 7] = col[1];
      verts[o + 8] = col[2];
      verts[o + 9] = 0.0;
    }
  }

  for (let gz = 0; gz < gridN; gz++) {
    for (let gx = 0; gx < gridN; gx++) {
      const i00 = gz * vertsPerSide + gx;
      const i10 = i00 + 1;
      const i01 = i00 + vertsPerSide;
      const i11 = i01 + 1;
      // Skip purely submerged deep ocean quads to keep draw fast.
      if (heights[i00] < -6 && heights[i10] < -6 && heights[i01] < -6 && heights[i11] < -6) continue;
      indices.push(i00, i01, i10, i10, i01, i11);
    }
  }

  return {
    vertices: verts,
    indices: new Uint32Array(indices),
    indexCount: indices.length,
    useUint32: true,
  };
}

// Build static world landmarks: Island Runway 36/18 + ATC Tower + Hangars + Lighthouse + Sea Arch + Palm Trees.
export function buildLandmarksMesh() {
  const mb = new MeshBuilder();
  const rwY = ISLAND_RUNWAY.elevation;
  const cx = ISLAND_RUNWAY.cx;
  const cz = ISLAND_RUNWAY.cz;
  const rwW = ISLAND_RUNWAY.width;
  const rwL = ISLAND_RUNWAY.length;

  // --- 1. Island Runway 36/18 Asphalt Deck & Shoulder ---
  mb.addBox(cx, rwY - 0.15, cz, rwW + 8, 0.5, rwL + 24, [0.46, 0.44, 0.39], 0.0);
  mb.addBox(cx, rwY + 0.08, cz, rwW, 0.25, rwL, [0.16, 0.17, 0.20], 0.0);

  // Parallel taxiway + connecting ramps to East hangars
  mb.addBox(cx + 52, rwY + 0.05, cz, 14, 0.22, rwL - 120, [0.22, 0.23, 0.26], 0.0);
  mb.addBox(cx + 28, rwY + 0.06, cz - 220, 38, 0.22, 16, [0.22, 0.23, 0.26], 0.0);
  mb.addBox(cx + 28, rwY + 0.06, cz + 220, 38, 0.22, 16, [0.22, 0.23, 0.26], 0.0);
  mb.addBox(cx + 28, rwY + 0.06, cz + 15, 38, 0.22, 22, [0.24, 0.25, 0.28], 0.0);

  // Crisp white runway edge lines & dashed centerline
  const markY = rwY + 0.23;
  mb.addBox(cx - rwW * 0.46, markY, cz, 0.9, 0.06, rwL - 18, [0.92, 0.93, 0.95], 0.0);
  mb.addBox(cx + rwW * 0.46, markY, cz, 0.9, 0.06, rwL - 18, [0.92, 0.93, 0.95], 0.0);
  for (let z = -rwL * 0.42; z <= rwL * 0.42; z += 30) {
    mb.addBox(cx, markY, cz + z, 1.3, 0.06, 15, [0.96, 0.96, 0.94], 0.0);
  }
  // Piano-key threshold markings on both ends (36 South end & 18 North end)
  for (const endSign of [-1, 1]) {
    const tz = cz + endSign * (rwL * 0.5 - 20);
    for (let k = -3; k <= 3; k++) {
      if (k === 0) continue;
      mb.addBox(cx + k * 4.4, markY, tz, 2.2, 0.06, 22, [0.95, 0.96, 0.98], 0.0);
    }
    // Aiming point blocks
    mb.addBox(cx - 9, markY, cz + endSign * (rwL * 0.5 - 76), 5.5, 0.06, 28, [0.95, 0.95, 0.95], 0.0);
    mb.addBox(cx + 9, markY, cz + endSign * (rwL * 0.5 - 76), 5.5, 0.06, 28, [0.95, 0.95, 0.95], 0.0);
  }

  // Emissive runway edge lights, green/red threshold bars, and glowing PAPI glideslope array
  for (let z = -rwL * 0.5; z <= rwL * 0.5; z += 45) {
    const isEnd = Math.abs(z) > rwL * 0.42;
    const edgeColor = isEnd ? [1.0, 0.72, 0.18] : [0.96, 0.97, 1.0];
    mb.addBox(cx - rwW * 0.53, rwY + 0.75, cz + z, 1.1, 1.1, 1.1, edgeColor, 1.0);
    mb.addBox(cx + rwW * 0.53, rwY + 0.75, cz + z, 1.1, 1.1, 1.1, edgeColor, 1.0);
  }
  for (let i = -3; i <= 3; i++) {
    mb.addBox(cx + i * 5.2, rwY + 0.7, cz + rwL * 0.5 + 3, 1.3, 1.0, 1.3, [0.22, 1.0, 0.45], 1.0);
    mb.addBox(cx + i * 5.2, rwY + 0.7, cz - rwL * 0.5 - 3, 1.3, 1.0, 1.3, [1.0, 0.25, 0.20], 1.0);
  }
  // 4-lamp PAPI glideslope bar beside South approach end
  for (let p = 0; p < 4; p++) {
    const papiCol = p < 2 ? [1.0, 0.96, 0.88] : [1.0, 0.22, 0.16];
    mb.addBox(cx - rwW * 0.5 - 12 - p * 4.5, rwY + 1.1, cz + rwL * 0.5 - 95, 2.2, 1.6, 2.2, papiCol, 1.0);
  }

  // --- 2. Airfield Control Tower & Twin Hangars ---
  const twX = cx + 82;
  const twZ = cz - 28;
  mb.addBox(twX, rwY + 7, twZ, 12, 14, 12, [0.84, 0.82, 0.78], 0.0);
  mb.addBox(twX, rwY + 17, twZ, 15, 6, 15, [0.20, 0.36, 0.52], 0.25); // Tinted observation cab
  mb.addBox(twX, rwY + 21, twZ, 17, 1.8, 17, [0.92, 0.34, 0.18], 0.0); // High-vis orange roof rim
  mb.addCylinderY(twX, rwY + 21.8, rwY + 28.5, twZ, 0.5, 0.35, 8, [0.75, 0.78, 0.82], 0.0);
  mb.addBox(twX, rwY + 28.8, twZ, 5.5, 1.4, 1.0, [0.96, 0.96, 0.98], 0.0); // Radar dish
  mb.addSphere(twX, rwY + 30.2, twZ, 1.1, 1.1, 1.1, 6, 8, [1.0, 0.25, 0.15], 1.0); // Red obstruction beacon

  for (const hz of [cz + 38, cz + 92]) {
    const hx = cx + 86;
    mb.addBox(hx, rwY + 6.5, hz, 32, 13, 28, [0.74, 0.77, 0.81], 0.0);
    mb.addBox(hx, rwY + 14.0, hz, 34, 2.6, 30, [0.20, 0.31, 0.44], 0.0);
    mb.addBox(hx - 16.1, rwY + 5.2, hz, 0.4, 10.2, 20, [0.11, 0.14, 0.20], 0.0); // Open hangar bay
    mb.addBox(hx - 16.2, rwY + 11.2, hz, 0.6, 1.2, 24, [1.0, 0.76, 0.28], 1.0); // Warm hangar fascia light
  }

  // --- 3. Coastal Lighthouse on Beacon Crag ---
  const lhX = LIGHTHOUSE_POS.x;
  const lhZ = LIGHTHOUSE_POS.z;
  const lhBase = Math.max(12, sampleTerrainHeight(lhX, lhZ) - 3);
  const stripeH = 8.5;
  for (let s = 0; s < 5; s++) {
    const y0 = lhBase + s * stripeH;
    const y1 = y0 + stripeH;
    const r0 = lerp(8.5, 4.8, s / 5);
    const r1 = lerp(8.5, 4.8, (s + 1) / 5);
    const col = s % 2 === 0 ? [0.95, 0.94, 0.90] : [0.88, 0.20, 0.16];
    mb.addCylinderY(lhX, y0, y1, lhZ, r0, r1, 14, col, 0.0, false, false);
  }
  const lanternY = lhBase + 5 * stripeH;
  mb.addCylinderY(lhX, lanternY, lanternY + 2.2, lhZ, 6.2, 6.2, 14, [0.18, 0.20, 0.24], 0.0, true, true);
  mb.addCylinderY(lhX, lanternY + 2.2, lanternY + 8.5, lhZ, 4.5, 4.5, 14, [1.0, 0.88, 0.46], 1.0, true, false);
  mb.addCylinderY(lhX, lanternY + 8.5, lanternY + 14.5, lhZ, 5.2, 0.3, 14, [0.85, 0.18, 0.14], 0.0, true, false);

  // --- 4. Natural Volcanic Sea Arch on Archway Reef (fly-through landmark!) ---
  const archX = -240;
  const archZ = -1680;
  const spanHalf = 66;
  const archCrest = 148;
  const archSegs = 14;
  const rockCol = [0.36, 0.30, 0.27];
  const rockMoss = [0.24, 0.42, 0.24];
  for (let i = 0; i < archSegs; i++) {
    const t0 = i / archSegs;
    const t1 = (i + 1) / archSegs;
    const a0 = t0 * Math.PI;
    const a1 = t1 * Math.PI;
    const cx0 = archX + Math.cos(a0) * spanHalf;
    const cy0 = Math.sin(a0) * archCrest;
    const cx1 = archX + Math.cos(a1) * spanHalf;
    const cy1 = Math.sin(a1) * archCrest;
    const thick0 = lerp(28, 16, Math.sin(a0));
    const thick1 = lerp(28, 16, Math.sin(a1));
    const depth0 = lerp(42, 26, Math.sin(a0));
    const depth1 = lerp(42, 26, Math.sin(a1));

    const midX = (cx0 + cx1) * 0.5;
    const midY = (cy0 + cy1) * 0.5;
    const segLen = Math.hypot(cx1 - cx0, cy1 - cy0) + 6;
    const col = Math.sin((a0 + a1) * 0.5) > 0.78 ? rockMoss : rockCol;
    mb.addBox(midX, midY, archZ, Math.max(thick0, segLen * 0.9), Math.max(thick1, segLen * 0.9), (depth0 + depth1) * 0.5, col, 0.0);
  }
  // Anchor pillars plunging into the turquoise lagoon
  mb.addCylinderY(archX - spanHalf - 8, -14, 34, archZ, 30, 22, 10, rockCol, 0.0);
  mb.addCylinderY(archX + spanHalf + 8, -14, 34, archZ, 30, 22, 10, rockCol, 0.0);

  // --- 5. Coastal Palm / Tropical Tree Clusters scattered across islands ---
  for (let i = 0; i < 165; i++) {
    const isl = ISLANDS[i % ISLANDS.length];
    const ang = hash2D(i * 3.1, isl.seed) * Math.PI * 2;
    const rad = (0.28 + 0.56 * hash2D(i * 7.3, isl.seed + 5));
    const tx = isl.x + Math.cos(ang) * isl.rx * rad;
    const tz = isl.z + Math.sin(ang) * isl.rz * rad;
    // Keep clear of Solstice Atoll runway and apron
    if (Math.abs(tx - cx) < 115 && Math.abs(tz - cz) < rwL * 0.5 + 80) continue;
    const ty = sampleTerrainHeight(tx, tz);
    if (ty < 4.5 || ty > 120) continue;
    const scale = 0.8 + hash2D(i, 19) * 0.85;
    mb.addCylinderY(tx, ty - 1, ty + 9 * scale, tz, 0.9 * scale, 0.45 * scale, 5, [0.42, 0.29, 0.18], 0.0, false, false);
    mb.addSphere(tx, ty + 10.5 * scale, tz, 6.2 * scale, 3.6 * scale, 6.2 * scale, 5, 7, [0.16, 0.45 + 0.08 * hash2D(i, 9), 0.19], 0.0);
  }

  return mb.build();
}

// Build Aircraft Carrier CVN-14 Solstice in its own local frame (transformed via CARRIER model matrix).
export function buildCarrierMesh() {
  const mb = new MeshBuilder();
  const L = CARRIER.length;
  const B = CARRIER.beam;
  const deckY = CARRIER.deckY;

  const hullGrey = [0.33, 0.37, 0.43];
  const waterlineRed = [0.48, 0.16, 0.14];
  const deckAsphalt = [0.18, 0.20, 0.24];
  const yellowLine = [0.96, 0.78, 0.18];
  const whiteMark = [0.94, 0.95, 0.97];
  const islandGrey = [0.45, 0.49, 0.55];

  // Lower hull + flared bow + waterline boot-top
  mb.addBox(0, 2.0, 0, B * 0.64, 8.0, L * 0.82, waterlineRed, 0.0);
  mb.addBox(0, 12.0, 0, B * 0.72, 14.0, L * 0.88, hullGrey, 0.0);

  // Tapered bow prow
  mb.addPrism(
    [[-B * 0.34, 1, -L * 0.42], [B * 0.34, 1, -L * 0.42], [B * 0.12, 1, -L * 0.54], [-B * 0.12, 1, -L * 0.54]],
    [[-B * 0.48, deckY - 1.2, -L * 0.42], [B * 0.48, deckY - 1.2, -L * 0.42], [B * 0.32, deckY - 1.2, -L * 0.52], [-B * 0.32, deckY - 1.2, -L * 0.52]],
    hullGrey,
    0.0,
  );

  // Flight deck overhang slab
  mb.addBox(0, deckY - 0.8, 0, B, 1.8, L, hullGrey, 0.0);
  mb.addBox(0, deckY - 0.05, 0, B - 2.2, 0.35, L - 2.2, deckAsphalt, 0.0);

  // Angled landing strip markings (offset slightly port so aircraft clears the starboard island)
  const stripX = -4.5;
  const markY = deckY + 0.18;
  mb.addBox(stripX - 18, markY, 10, 0.9, 0.06, L * 0.76, yellowLine, 0.0);
  mb.addBox(stripX + 18, markY, 10, 0.9, 0.06, L * 0.76, yellowLine, 0.0);
  for (let z = -L * 0.38; z <= L * 0.42; z += 22) {
    mb.addBox(stripX, markY, z, 1.3, 0.06, 11.5, whiteMark, 0.0);
  }
  // Stern threshold stripes
  for (let k = -2; k <= 2; k++) {
    mb.addBox(stripX + k * 6.5, markY, L * 0.44, 2.8, 0.06, 12, whiteMark, 0.0);
  }
  // 4 Arresting cables stretched across the landing recovery zone
  for (let w = 0; w < 4; w++) {
    const wz = CARRIER.arrestorZMax - 25 - w * 22;
    mb.addBox(stripX, markY + 0.06, wz, 34, 0.16, 0.55, [0.06, 0.07, 0.09], 0.0);
  }
  // Catapult tracks on bow
  mb.addBox(-8, markY, -L * 0.25, 0.8, 0.06, 95, [0.38, 0.40, 0.44], 0.0);
  mb.addBox(8, markY, -L * 0.25, 0.8, 0.06, 95, [0.38, 0.40, 0.44], 0.0);

  // Starboard Island Superstructure (Bridge + Pri-Fly + Radar Mast)
  const ix = B * 0.5 - 6.5;
  mb.addBox(ix, deckY + 8.5, -4, 11, 17, 56, islandGrey, 0.0);
  mb.addBox(ix, deckY + 19.5, -8, 12.5, 5.5, 24, [0.12, 0.22, 0.34], 0.35); // Bridge glass
  mb.addBox(ix, deckY + 23.2, -8, 13.0, 2.0, 26, [0.38, 0.42, 0.48], 0.0);
  // Funnel stack + mast + radar array
  mb.addBox(ix + 1, deckY + 21, 12, 7, 10, 12, [0.22, 0.24, 0.28], 0.0);
  mb.addCylinderY(ix, deckY + 24, deckY + 42, -10, 1.3, 0.5, 8, [0.68, 0.72, 0.76], 0.0);
  mb.addBox(ix, deckY + 37, -10, 11, 2.2, 1.2, whiteMark, 0.0);
  mb.addSphere(ix, deckY + 43, -10, 1.2, 1.2, 1.2, 6, 8, [1.0, 0.24, 0.15], 1.0); // Masthead red beacon

  // Glowing deck edge perimeter lights & Fresnel Optical Landing Lens ("Meatball" on port edge)
  for (let z = -L * 0.46; z <= L * 0.46; z += 26) {
    mb.addBox(-B * 0.49, deckY + 0.6, z, 1.2, 1.0, 1.2, [1.0, 0.76, 0.25], 1.0);
    mb.addBox(B * 0.49, deckY + 0.6, z, 1.2, 1.0, 1.2, [0.28, 0.96, 0.52], 1.0);
  }
  // Stern red/green lineup lights
  mb.addBox(stripX, deckY + 0.9, L * 0.49, 12, 1.0, 1.2, [0.20, 1.0, 0.46], 1.0);
  // Port-side Fresnel Optical Landing System (green datum bars + glowing amber meatball)
  mb.addBox(-B * 0.5 - 2.2, deckY + 3.2, 24, 1.2, 1.2, 9.0, [0.20, 1.0, 0.45], 1.0);
  mb.addBox(-B * 0.5 - 2.2, deckY + 3.6, 24, 1.5, 2.2, 2.4, [1.0, 0.68, 0.12], 1.0);

  // Subtle foaming wake ribbon extending behind stern (+Z)
  for (let k = 0; k < 6; k++) {
    const wz = L * 0.5 + 14 + k * 28;
    const width = B * (0.48 + k * 0.11);
    const fade = 1 - k * 0.12;
    mb.addBox(0, 0.35, wz, width, 0.15, 24, [0.85 * fade, 0.92 * fade, 0.96 * fade], 0.45);
  }

  return mb.build();
}
