// Solstice Wings — articulated SX-7 Kestrel jet trainer / coastal interceptor 3D model.
// Nose faces -Z, right wing +X, canopy +Y. Each moving surface is its own sub-mesh with pivot metadata.

import { MeshBuilder } from './geometry.js';

const LIVERY_WHITE = [0.92, 0.94, 0.96];
const LIVERY_NAVY = [0.12, 0.21, 0.36];
const LIVERY_ORANGE = [0.96, 0.36, 0.14];
const LIVERY_DARK = [0.16, 0.18, 0.22];
const LIVERY_METAL = [0.52, 0.56, 0.62];
const CANOPY_GLASS = [0.09, 0.19, 0.30];

export function buildKestrelAircraftParts() {
  const body = new MeshBuilder();

  // --- 1. Multi-section lofted sleek fuselage (nose at z = -6.2, exhaust at z = +5.1) ---
  const fuselageSections = [
    { z: -6.3, cy: -0.08, rx: 0.03, ry: 0.03, color: LIVERY_DARK, mat: 0.05 },
    { z: -5.4, cy: -0.06, rx: 0.28, ry: 0.24, color: LIVERY_DARK, mat: 0.08 },
    { z: -4.2, cy: -0.02, rx: 0.52, ry: 0.44, color: (ca, sa) => (sa > 0.1 ? LIVERY_WHITE : LIVERY_NAVY), mat: 0.15 },
    { z: -2.4, cy: 0.05, rx: 0.72, ry: 0.60, color: (ca, sa) => (sa > -0.05 ? LIVERY_WHITE : LIVERY_NAVY), mat: 0.15 },
    { z: -0.4, cy: 0.08, rx: 0.86, ry: 0.72, color: (ca, sa) => (sa > -0.1 ? LIVERY_WHITE : LIVERY_NAVY), mat: 0.15 },
    { z: 1.8, cy: 0.06, rx: 0.80, ry: 0.68, color: (ca, sa) => (sa > 0.35 ? LIVERY_ORANGE : sa > -0.15 ? LIVERY_WHITE : LIVERY_NAVY), mat: 0.15 },
    { z: 3.7, cy: 0.04, rx: 0.62, ry: 0.56, color: (ca, sa) => (sa > -0.1 ? LIVERY_NAVY : LIVERY_DARK), mat: 0.18 },
    { z: 4.85, cy: 0.04, rx: 0.48, ry: 0.46, color: LIVERY_METAL, mat: 0.25 },
    { z: 5.2, cy: 0.04, rx: 0.40, ry: 0.39, color: LIVERY_DARK, mat: 0.1 },
  ];
  body.addLoftZ(fuselageSections, 16, true, true);

  // Dorsal avionics spine running behind canopy toward tail
  body.addBox(0, 0.72, 1.35, 0.46, 0.34, 4.4, LIVERY_ORANGE, 0.15);

  // Twin side jet intakes with dark intake apertures
  for (const side of [-1, 1]) {
    body.addLoftZ([
      { z: -1.65, cx: side * 0.88, cy: -0.10, rx: 0.28, ry: 0.32, color: LIVERY_DARK, mat: 0.05 },
      { z: -1.25, cx: side * 0.90, cy: -0.10, rx: 0.34, ry: 0.38, color: LIVERY_ORANGE, mat: 0.15 },
      { z: 0.60, cx: side * 0.86, cy: -0.08, rx: 0.34, ry: 0.38, color: LIVERY_WHITE, mat: 0.15 },
      { z: 2.60, cx: side * 0.64, cy: -0.06, rx: 0.26, ry: 0.30, color: LIVERY_NAVY, mat: 0.15 },
    ], 10, true, true);
    // Dark engine inlet face
    body.addBox(side * 0.88, -0.10, -1.67, 0.42, 0.46, 0.08, [0.04, 0.05, 0.07], 0.0);
  }

  // Glossy tinted bubble canopy + cockpit frame arch + pilot helmet inside
  body.addLoftZ([
    { z: -3.25, cy: 0.46, rx: 0.18, ry: 0.10, color: LIVERY_DARK, mat: 0.2 },
    { z: -2.45, cy: 0.68, rx: 0.50, ry: 0.40, color: CANOPY_GLASS, mat: 0.42 },
    { z: -1.35, cy: 0.82, rx: 0.54, ry: 0.48, color: CANOPY_GLASS, mat: 0.42 },
    { z: -0.25, cy: 0.78, rx: 0.46, ry: 0.38, color: CANOPY_GLASS, mat: 0.42 },
    { z: 0.65, cy: 0.62, rx: 0.26, ry: 0.18, color: LIVERY_DARK, mat: 0.2 },
  ], 14, true, true);
  // Canopy structural arch rib & glowing cockpit HUD reflection inside
  body.addBox(0, 0.88, -2.05, 0.92, 0.09, 0.12, LIVERY_DARK, 0.15);
  body.addSphere(0, 0.78, -1.55, 0.22, 0.25, 0.24, 6, 8, [0.95, 0.95, 0.92], 0.1); // Pilot helmet
  body.addBox(0, 0.64, -2.35, 0.52, 0.16, 0.14, [0.15, 0.98, 0.72], 1.0); // Illuminated interior avionics glow!

  // --- 2. Swept Tapered Main Wings (Left & Right) + Wingtip Pods + Nav Lights ---
  for (const side of [-1, 1]) {
    // Inner structural wing section
    body.addAirfoilPanel(
      [side * 0.78, -0.05, -0.95],
      [side * 0.78, -0.08, 1.65],
      [side * 3.85, 0.04, 0.45],
      [side * 3.85, 0.02, 2.05],
      0.34,
      0.20,
      LIVERY_WHITE,
      LIVERY_NAVY,
      0.16,
    );
    // Outer high-vis orange swept wingtip section
    body.addAirfoilPanel(
      [side * 3.85, 0.04, 0.45],
      [side * 3.85, 0.02, 2.05],
      [side * 6.35, 0.14, 1.55],
      [side * 6.35, 0.12, 2.48],
      0.20,
      0.11,
      LIVERY_ORANGE,
      LIVERY_NAVY,
      0.16,
    );
    // Wingtip fairing rail & glowing navigation lights (Port RED, Starboard GREEN)
    body.addBox(side * 6.44, 0.13, 1.98, 0.22, 0.16, 1.45, LIVERY_DARK, 0.2);
    const navCol = side < 0 ? [1.0, 0.18, 0.14] : [0.16, 1.0, 0.42];
    body.addSphere(side * 6.55, 0.14, 1.45, 0.16, 0.16, 0.18, 6, 8, navCol, 1.0);

    // Underwing fuel drop tank pods
    body.addLoftZ([
      { z: -0.55, cx: side * 2.55, cy: -0.42, rx: 0.03, ry: 0.03, color: LIVERY_ORANGE, mat: 0.15 },
      { z: 0.05, cx: side * 2.55, cy: -0.42, rx: 0.22, ry: 0.22, color: LIVERY_WHITE, mat: 0.15 },
      { z: 1.55, cx: side * 2.55, cy: -0.42, rx: 0.22, ry: 0.22, color: LIVERY_WHITE, mat: 0.15 },
      { z: 2.15, cx: side * 2.55, cy: -0.42, rx: 0.04, ry: 0.04, color: LIVERY_NAVY, mat: 0.15 },
    ], 10, true, true);
    body.addBox(side * 2.55, -0.22, 0.72, 0.12, 0.34, 1.25, LIVERY_DARK, 0.15);
  }

  // --- 3. Twin Canted Vertical Stabilizers & Tail Strobe ---
  for (const side of [-1, 1]) {
    body.addPrism(
      [
        [side * 0.48, 0.32, 2.55],
        [side * 0.64, 0.32, 2.55],
        [side * 0.62, 0.32, 4.55],
        [side * 0.46, 0.32, 4.55],
      ],
      [
        [side * 1.18, 2.28, 3.85],
        [side * 1.28, 2.28, 3.85],
        [side * 1.26, 2.28, 4.88],
        [side * 1.16, 2.28, 4.88],
      ],
      LIVERY_NAVY,
      0.16,
    );
    // High-vis orange fin tip cap
    body.addBox(side * 1.24, 2.34, 4.38, 0.14, 0.26, 1.05, LIVERY_ORANGE, 0.16);
  }
  // White anti-collision tail beacon on top of right vertical fin
  body.addSphere(1.25, 2.52, 4.72, 0.14, 0.14, 0.14, 6, 8, [1.0, 0.98, 0.92], 1.0);

  // Glowing inner turbine core inside exhaust nozzle
  body.addSphere(0, 0.04, 5.08, 0.34, 0.33, 0.18, 6, 10, [1.0, 0.56, 0.16], 1.0);

  // --- 4. Articulated Control Surfaces ---
  function buildSurface(width, height, length, color) {
    const sb = new MeshBuilder();
    // Local origin at leading hinge edge (z = 0), extending aft to +length
    sb.addBox(0, 0, length * 0.5, width, height, length, color, 0.16);
    return sb.build();
  }

  const aileronLeft = buildSurface(1.95, 0.09, 0.48, LIVERY_ORANGE);
  const aileronRight = buildSurface(1.95, 0.09, 0.48, LIVERY_ORANGE);
  const flapLeft = buildSurface(2.05, 0.11, 0.58, LIVERY_WHITE);
  const flapRight = buildSurface(2.05, 0.11, 0.58, LIVERY_WHITE);

  // Horizontal stabilators (all-moving elevators)
  const elevLeftMb = new MeshBuilder();
  elevLeftMb.addAirfoilPanel(
    [0, 0, -0.52], [0, 0, 0.58],
    [-2.15, -0.08, 0.18], [-2.15, -0.08, 0.85],
    0.16, 0.09, LIVERY_WHITE, LIVERY_NAVY, 0.16,
  );
  const elevRightMb = new MeshBuilder();
  elevRightMb.addAirfoilPanel(
    [0, 0, -0.52], [0, 0, 0.58],
    [2.15, -0.08, 0.18], [2.15, -0.08, 0.85],
    0.16, 0.09, LIVERY_WHITE, LIVERY_NAVY, 0.16,
  );

  // --- 5. Retractable Tricycle Landing Gear ---
  const gear = new MeshBuilder();
  // Nose gear strut & wheel + bright landing taxi light
  gear.addCylinderY(0, -1.65, -0.35, -3.55, 0.09, 0.11, 8, LIVERY_METAL, 0.25);
  gear.addBox(0, -1.68, -3.55, 0.24, 0.48, 0.48, LIVERY_DARK, 0.05);
  gear.addSphere(0, -1.25, -3.72, 0.14, 0.14, 0.10, 6, 8, [1.0, 0.96, 0.82], 1.0);
  // Twin main gear struts & tires
  for (const side of [-1, 1]) {
    gear.addCylinderY(side * 1.65, -1.62, -0.18, 0.95, 0.11, 0.13, 8, LIVERY_METAL, 0.25);
    gear.addBox(side * 1.65, -1.66, 0.95, 0.34, 0.62, 0.62, LIVERY_DARK, 0.05);
  }

  // --- 6. Additive Glowing Afterburner Exhaust Plume (local z=0 at nozzle extending to +z) ---
  const plume = new MeshBuilder();
  plume.addLoftZ([
    { z: 0.0, cy: 0, rx: 0.35, ry: 0.34, color: [0.68, 0.90, 1.0], mat: 1.0 },
    { z: 0.9, cy: 0, rx: 0.31, ry: 0.30, color: [1.0, 0.72, 0.28], mat: 1.0 },
    { z: 2.2, cy: 0, rx: 0.19, ry: 0.19, color: [1.0, 0.40, 0.12], mat: 1.0 },
    { z: 3.6, cy: 0, rx: 0.02, ry: 0.02, color: [0.95, 0.22, 0.06], mat: 1.0 },
  ], 12, false, true);

  return {
    airframe: body.build(),
    aileronLeft: { mesh: aileronLeft, pivot: [-4.95, 0.07, 2.22] },
    aileronRight: { mesh: aileronRight, pivot: [4.95, 0.07, 2.22] },
    flapLeft: { mesh: flapLeft, pivot: [-2.35, -0.02, 1.78] },
    flapRight: { mesh: flapRight, pivot: [2.35, -0.02, 1.78] },
    elevatorLeft: { mesh: elevLeftMb.build(), pivot: [-0.55, 0.08, 3.85] },
    elevatorRight: { mesh: elevRightMb.build(), pivot: [0.55, 0.08, 3.85] },
    landingGear: gear.build(),
    afterburner: plume.build(),
  };
}
