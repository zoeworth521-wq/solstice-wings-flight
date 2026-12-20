// Solstice Wings — 3D interior cockpit canopy framing, glareshield, HUD glass combiner,
// and live canvas-rendered illuminated avionics instrument panel (ADI, IAS, ALT/VSI, Engine/Fuel, Tactical Radar).

import { CARRIER, ISLAND_RUNWAY, ISLANDS, METERS_TO_FEET, MPS_TO_FPM } from './config.js';
import { MeshBuilder } from './geometry.js';
import { clamp, RAD2DEG } from './math.js';

// Build 3D cockpit interior structural frame in aircraft local coordinates
// (pilot eye sits at local [0, 0.96, -1.52] looking toward -Z).
export function buildCockpitShellMesh() {
  const mb = new MeshBuilder();
  const frameDark = [0.09, 0.11, 0.14];
  const glareMatte = [0.13, 0.15, 0.19];
  const trimSteel = [0.34, 0.38, 0.44];
  const noseWhite = [0.90, 0.92, 0.95];
  const noseOrange = [0.96, 0.36, 0.14];

  // Forward nose cowling visible over the glareshield (gives strong physical aircraft presence!)
  mb.addLoftZ([
    { z: -5.4, cy: 0.16, rx: 0.24, ry: 0.18, color: [0.15, 0.17, 0.21], mat: 0.1 },
    { z: -4.1, cy: 0.36, rx: 0.50, ry: 0.30, color: noseWhite, mat: 0.18 },
    { z: -2.4, cy: 0.54, rx: 0.72, ry: 0.34, color: (ca, sa) => (Math.abs(ca) < 0.25 && sa > 0 ? noseOrange : noseWhite), mat: 0.18 },
  ], 14, true, false);

  // Sculpted matte-charcoal glareshield coaming top lip
  mb.addPrism(
    [[-0.68, 0.84, -2.28], [0.68, 0.84, -2.28], [0.64, 0.84, -2.06], [-0.64, 0.84, -2.06]],
    [[-0.62, 0.875, -2.30], [0.62, 0.875, -2.30], [0.58, 0.875, -2.08], [-0.58, 0.875, -2.08]],
    glareMatte,
    0.05,
  );
  // Lower instrument backing panel & footwell shroud
  mb.addBox(0, 0.66, -2.28, 1.44, 0.46, 0.10, frameDark, 0.05);

  // Side cockpit sills & throttle quadrant on port side
  for (const side of [-1, 1]) {
    mb.addBox(side * 0.69, 0.66, -1.86, 0.16, 0.32, 0.96, glareMatte, 0.06);
    mb.addBox(side * 0.67, 0.83, -1.86, 0.10, 0.035, 0.94, trimSteel, 0.18);
  }
  // Left throttle grip lever
  mb.addBox(-0.58, 0.78, -1.94, 0.055, 0.13, 0.065, frameDark, 0.12);
  mb.addBox(-0.56, 0.84, -1.94, 0.11, 0.04, 0.05, [0.95, 0.40, 0.16], 0.18);

  // Sculpted canopy bow side pillars (framing upper-left & upper-right cleanly without blocking center!)
  for (const side of [-1, 1]) {
    mb.addPrism(
      [[side * 0.65, 0.84, -2.28], [side * 0.73, 0.84, -2.28], [side * 0.73, 0.84, -2.18], [side * 0.65, 0.84, -2.18]],
      [[side * 0.48, 1.40, -1.96], [side * 0.56, 1.40, -1.96], [side * 0.56, 1.40, -1.86], [side * 0.48, 1.40, -1.86]],
      frameDark,
      0.14,
    );
  }
  // Overhead canopy bow bar & miniature rearview mirror pod
  mb.addBox(0, 1.39, -1.91, 1.08, 0.05, 0.085, frameDark, 0.15);
  mb.addBox(0, 1.35, -1.94, 0.15, 0.03, 0.04, trimSteel, 0.25);

  // Open-top fighter HUD Combiner Glass side brackets (no opaque top bar blocking the forward view!)
  for (const side of [-1, 1]) {
    mb.addBox(side * 0.225, 0.97, -2.24, 0.009, 0.19, 0.011, frameDark, 0.22);
    mb.addBox(side * 0.219, 0.97, -2.24, 0.0035, 0.18, 0.004, [0.22, 0.95, 0.78], 0.9);
  }

  // Sleek recessed glareshield master-caution & autopilot indicator strip (subtle, realistic scale)
  mb.addBox(-0.36, 0.882, -2.12, 0.09, 0.014, 0.022, [0.16, 0.95, 0.55], 1.0);
  mb.addBox(-0.26, 0.882, -2.12, 0.05, 0.014, 0.022, [0.24, 0.85, 1.0], 1.0);
  mb.addBox(0.35, 0.882, -2.12, 0.09, 0.014, 0.022, [1.0, 0.72, 0.18], 1.0);

  return mb.build();
}

// Build the tilted 3D quad geometry for the illuminated cockpit instrument canvas texture.
// Vertex layout: [px, py, pz, u, v] (5 floats per vertex).
export function buildCockpitPanelQuad() {
  // Positioned cleanly in lower 38% of pilot FOV so all 5 instruments sit completely unclipped
  const x0 = -0.62, x1 = 0.62;
  const yTop = 0.835, zTop = -2.22;
  const yBot = 0.545, zBot = -2.10;
  const vertices = new Float32Array([
    x0, yTop, zTop, 0, 0,
    x1, yTop, zTop, 1, 0,
    x1, yBot, zBot, 1, 1,
    x0, yBot, zBot, 0, 1,
  ]);
  const indices = new Uint16Array([0, 2, 1, 0, 3, 2]);
  return { vertices, indices, indexCount: 6 };
}

export function createCockpitAvionicsRenderer() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 300;
  const ctx = canvas.getContext('2d');

  function drawGaugeBezel(cx, cy, r, title) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r + 6, 0, Math.PI * 2);
    ctx.fillStyle = '#1b222e';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#3b4a61';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    const g = ctx.createRadialGradient(cx, cy - r * 0.25, r * 0.1, cx, cy, r);
    g.addColorStop(0, '#0f1c29');
    g.addColorStop(1, '#060c14');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#25d4ff55';
    ctx.stroke();

    if (title) {
      ctx.fillStyle = '#7ed4ec';
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(title, cx, cy - r * 0.28);
    }
    ctx.restore();
  }

  function drawAirspeedDial(cx, cy, r, iasKnots) {
    drawGaugeBezel(cx, cy, r, 'IAS KTS');
    ctx.save();
    ctx.translate(cx, cy);
    const startAng = Math.PI * 0.75;
    const sweep = Math.PI * 1.5;

    // Color arcs: white flap range, green normal, red Vne
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, r - 9, startAng + (50 / 340) * sweep, startAng + (115 / 340) * sweep);
    ctx.strokeStyle = '#d9f2ff';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, r - 15, startAng + (68 / 340) * sweep, startAng + (270 / 340) * sweep);
    ctx.strokeStyle = '#2ef299';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, r - 15, startAng + (270 / 340) * sweep, startAng + sweep);
    ctx.strokeStyle = '#ff4b4b';
    ctx.stroke();

    // Ticks & numerals
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let k = 0; k <= 340; k += 20) {
      const a = startAng + (k / 340) * sweep;
      const major = k % 40 === 0;
      const r0 = r - (major ? 22 : 14);
      const r1 = r - 5;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
      ctx.strokeStyle = k >= 280 ? '#ff6464' : '#c6f4ff';
      ctx.lineWidth = major ? 2.4 : 1.3;
      ctx.stroke();
      if (major && k > 0 && k < 340) {
        ctx.fillStyle = '#ddf7ff';
        ctx.fillText(String(k), Math.cos(a) * (r - 36), Math.sin(a) * (r - 36));
      }
    }

    // Digital readout window
    ctx.fillStyle = '#04121d';
    ctx.fillRect(-30, 26, 60, 24);
    ctx.strokeStyle = '#33e5ff';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(-30, 26, 60, 24);
    ctx.fillStyle = '#72fff0';
    ctx.font = 'bold 17px monospace';
    ctx.fillText(String(Math.round(iasKnots)).padStart(3, '0'), 0, 39);

    // Live needle
    const needleAng = startAng + clamp(iasKnots / 340, 0, 1.03) * sweep;
    ctx.rotate(needleAng);
    ctx.beginPath();
    ctx.moveTo(-16, 0);
    ctx.lineTo(r - 14, 0);
    ctx.strokeStyle = '#ffb538';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 7, 0, Math.PI * 2);
    ctx.fillStyle = '#f5f8fc';
    ctx.fill();
    ctx.restore();
  }

  function drawAttitudeIndicator(cx, cy, r, pitchRad, rollRad, gLoad) {
    drawGaugeBezel(cx, cy, r, null);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r - 3, 0, Math.PI * 2);
    ctx.clip();

    ctx.translate(cx, cy);
    ctx.rotate(-rollRad);
    const pitchPx = clamp(pitchRad * RAD2DEG, -45, 45) * 2.45;

    // Sky hemisphere (luminous cobalt cyan)
    const skyGrad = ctx.createLinearGradient(0, -r * 2, 0, pitchPx);
    skyGrad.addColorStop(0, '#0a4a9e');
    skyGrad.addColorStop(1, '#2696df');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(-r * 2, -r * 2, r * 4, r * 2 + pitchPx);

    // Earth hemisphere (warm sunlit umber)
    const gndGrad = ctx.createLinearGradient(0, pitchPx, 0, r * 2);
    gndGrad.addColorStop(0, '#8d5126');
    gndGrad.addColorStop(1, '#43200f');
    ctx.fillStyle = gndGrad;
    ctx.fillRect(-r * 2, pitchPx, r * 4, r * 2);

    // Crisp illuminated artificial horizon bar
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-r * 1.6, pitchPx);
    ctx.lineTo(r * 1.6, pitchPx);
    ctx.stroke();

    // Pitch ladder lines (-30 to +30 deg)
    ctx.font = 'bold 12px monospace';
    ctx.fillStyle = '#eefaff';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let deg = -30; deg <= 30; deg += 10) {
      if (deg === 0) continue;
      const py = pitchPx - deg * 2.45;
      const w = deg % 20 === 0 ? 34 : 20;
      ctx.strokeStyle = '#d7f4ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-w, py);
      ctx.lineTo(w, py);
      ctx.stroke();
      if (deg % 20 === 0) {
        ctx.fillText(String(Math.abs(deg)), -w - 5, py);
      }
    }
    ctx.restore();

    // Fixed bank ticks around top bezel + aircraft yellow wings datum
    ctx.save();
    ctx.translate(cx, cy);
    for (const deg of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
      const a = -Math.PI * 0.5 + (deg * Math.PI) / 180;
      const len = deg % 30 === 0 ? 11 : 6;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (r - 3), Math.sin(a) * (r - 3));
      ctx.lineTo(Math.cos(a) * (r - 3 - len), Math.sin(a) * (r - 3 - len));
      ctx.strokeStyle = deg === 0 ? '#ffcf38' : '#d6f5ff';
      ctx.lineWidth = deg === 0 ? 3 : 1.6;
      ctx.stroke();
    }

    // Glowing yellow fixed aircraft wings symbol
    ctx.strokeStyle = '#ffd138';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-42, 0);
    ctx.lineTo(-14, 0);
    ctx.lineTo(-14, 9);
    ctx.moveTo(42, 0);
    ctx.lineTo(14, 0);
    ctx.lineTo(14, 9);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffd138';
    ctx.fill();

    // Digital pitch/roll/G bottom readout
    ctx.fillStyle = '#06111be0';
    ctx.fillRect(-52, r - 30, 104, 21);
    ctx.fillStyle = '#7dffdb';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`ADI  ${gLoad.toFixed(1)}G`, 0, r - 16);
    ctx.restore();
  }

  function drawAltimeterDial(cx, cy, r, altFeet, vsiFpm) {
    drawGaugeBezel(cx, cy, r, 'ALT FT');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < 50; i++) {
      const a = -Math.PI * 0.5 + (i / 50) * Math.PI * 2;
      const major = i % 5 === 0;
      const r0 = r - (major ? 18 : 11);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      ctx.lineTo(Math.cos(a) * (r - 4), Math.sin(a) * (r - 4));
      ctx.strokeStyle = major ? '#d8f9ff' : '#7cb8cc';
      ctx.lineWidth = major ? 2.4 : 1.1;
      ctx.stroke();
      if (major) {
        ctx.fillStyle = '#e5faff';
        ctx.fillText(String(i / 5), Math.cos(a) * (r - 31), Math.sin(a) * (r - 31));
      }
    }

    // Digital altitude drum
    ctx.fillStyle = '#04121d';
    ctx.fillRect(-35, 22, 70, 24);
    ctx.strokeStyle = '#33e5ff';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(-35, 22, 70, 24);
    ctx.fillStyle = '#72fff0';
    ctx.font = 'bold 16px monospace';
    ctx.fillText(String(Math.max(0, Math.round(altFeet))).padStart(4, '0'), 0, 35);

    // 1000-ft short broad hand
    const a1000 = -Math.PI * 0.5 + ((altFeet % 10000) / 10000) * Math.PI * 2;
    ctx.save();
    ctx.rotate(a1000);
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.lineTo(r * 0.52, 0);
    ctx.strokeStyle = '#62f2ff';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.restore();

    // 100-ft long needle
    const a100 = -Math.PI * 0.5 + ((altFeet % 1000) / 1000) * Math.PI * 2;
    ctx.save();
    ctx.rotate(a100);
    ctx.beginPath();
    ctx.moveTo(-14, 0);
    ctx.lineTo(r - 12, 0);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffb538';
    ctx.fill();
    ctx.restore();

    // Compact vertical VSI bar immediately to the right of altimeter
    const vx = cx + r + 16;
    const vh = r * 1.45;
    ctx.save();
    ctx.fillStyle = '#07131d';
    ctx.fillRect(vx, cy - vh * 0.5, 20, vh);
    ctx.strokeStyle = '#2d7a94';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(vx, cy - vh * 0.5, 20, vh);
    const normVsi = clamp(vsiFpm / 3000, -1, 1);
    const barH = normVsi * (vh * 0.45);
    ctx.fillStyle = vsiFpm < -550 ? '#ff5959' : '#4effb4';
    if (barH >= 0) ctx.fillRect(vx + 3, cy - barH, 14, barH);
    else ctx.fillRect(vx + 3, cy, 14, -barH);
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(vx, cy);
    ctx.lineTo(vx + 20, cy);
    ctx.stroke();
    ctx.fillStyle = '#9ce6ff';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('VSI', vx + 10, cy - vh * 0.5 - 6);
    ctx.restore();
  }

  function drawEngineFuelPanel(x, y, w, h, ac) {
    ctx.save();
    ctx.fillStyle = '#07111b';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#295770';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);

    ctx.fillStyle = '#7ce5ff';
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('SYS / ENG', x + 10, y + 20);

    // RPM bar
    const drawMeter = (label, val, maxVal, my, col, textVal) => {
      ctx.fillStyle = '#a9d2e6';
      ctx.font = 'bold 12px monospace';
      ctx.fillText(label, x + 10, my);
      ctx.textAlign = 'right';
      ctx.fillStyle = col;
      ctx.fillText(textVal, x + w - 10, my);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#122434';
      ctx.fillRect(x + 10, my + 6, w - 20, 14);
      ctx.fillStyle = col;
      ctx.fillRect(x + 10, my + 6, (w - 20) * clamp(val / maxVal, 0, 1), 14);
    };

    const rpmPct = Math.round(ac.engineRpm * 100);
    drawMeter('RPM', rpmPct, 110, y + 44, ac.afterburner ? '#ff9d2e' : '#3bf5b5', `${rpmPct}%`);
    drawMeter('FUEL', ac.fuel, 100, y + 92, ac.fuel < 22 ? '#ff5757' : '#3de3ff', `${Math.round(ac.fuel)}%`);
    drawMeter('HULL', ac.hull, 100, y + 140, ac.hull < 40 ? '#ff5757' : '#56ff8c', `${Math.round(ac.hull)}%`);

    // Backlit mechanical status lamps (GEAR / FLAPS / A/B / BRK)
    const lamps = [
      { label: ac.gearDown ? 'GEAR DN' : 'GEAR UP', on: ac.gearDown, col: '#3cff88' },
      { label: `FLAP ${ac.flaps}`, on: ac.flaps > 0, col: '#4be8ff' },
      { label: 'A/B', on: ac.afterburner, col: '#ff9b2e' },
      { label: 'STALL', on: ac.stallWarning, col: '#ff4242' },
    ];
    const bw = (w - 26) * 0.5;
    lamps.forEach((lp, idx) => {
      const lx = x + 10 + (idx % 2) * (bw + 6);
      const ly = y + 174 + Math.floor(idx / 2) * 32;
      ctx.fillStyle = lp.on ? `${lp.col}38` : '#0d1a26';
      ctx.fillRect(lx, ly, bw, 24);
      ctx.strokeStyle = lp.on ? lp.col : '#25394a';
      ctx.lineWidth = lp.on ? 2 : 1.2;
      ctx.strokeRect(lx, ly, bw, 24);
      ctx.fillStyle = lp.on ? lp.col : '#4d6578';
      ctx.font = 'bold 12px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(lp.label, lx + bw * 0.5, ly + 16);
    });
    ctx.restore();
  }

  function drawTacticalRadarMfd(x, y, w, h, ac, waypoint, elapsed) {
    ctx.save();
    ctx.fillStyle = '#041418';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#25d4a6';
    ctx.lineWidth = 2.2;
    ctx.strokeRect(x, y, w, h);

    const cx = x + w * 0.5;
    const cy = y + h * 0.53;
    const rad = Math.min(w, h) * 0.42;
    const scale = rad / 2100; // 2100m tactical range

    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 3, y + 3, w - 6, h - 6);
    ctx.clip();

    // Concentric range rings & crosshairs
    ctx.strokeStyle = '#146252';
    ctx.lineWidth = 1.2;
    for (const frac of [0.33, 0.66, 1.0]) {
      ctx.beginPath();
      ctx.arc(cx, cy, rad * frac, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - rad, cy);
    ctx.lineTo(cx + rad, cy);
    ctx.moveTo(cx, cy - rad);
    ctx.lineTo(cx, cy + rad);
    ctx.stroke();

    // Animated radar sweep sector
    const sweepA = (elapsed * 1.9) % (Math.PI * 2);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, rad, sweepA - 0.35, sweepA);
    ctx.closePath();
    ctx.fillStyle = 'rgba(46, 255, 190, 0.14)';
    ctx.fill();

    // Rotate map heading-up around aircraft position
    const cosH = Math.cos(ac.headingRad);
    const sinH = Math.sin(ac.headingRad);
    const toMap = (wx, wz) => {
      const dx = wx - ac.pos[0];
      const dz = wz - ac.pos[2];
      // Heading 0 = North (-Z). Rotate world into screen heading-up coordinates.
      const rx = dx * cosH + dz * sinH;
      const rz = -dx * sinH + dz * cosH;
      return [cx + rx * scale, cy + rz * scale];
    };

    // Plot archipelago islands
    ctx.fillStyle = 'rgba(34, 185, 128, 0.32)';
    ctx.strokeStyle = '#31e8a5';
    ctx.lineWidth = 1.3;
    for (const isl of ISLANDS) {
      const [mx, my] = toMap(isl.x, isl.z);
      ctx.beginPath();
      ctx.arc(mx, my, Math.max(5, isl.rx * scale * 0.72), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Plot Island Runway 36
    const [rwX0, rwY0] = toMap(ISLAND_RUNWAY.cx, ISLAND_RUNWAY.cz - 340);
    const [rwX1, rwY1] = toMap(ISLAND_RUNWAY.cx, ISLAND_RUNWAY.cz + 340);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(rwX0, rwY0);
    ctx.lineTo(rwX1, rwY1);
    ctx.stroke();

    // Plot Aircraft Carrier CVN-14 in glowing gold
    const [cvX, cvY] = toMap(CARRIER.cx, CARRIER.cz);
    ctx.fillStyle = '#ffcf38';
    ctx.fillRect(cvX - 4, cvY - 4, 8, 8);
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('CVN', cvX + 7, cvY + 3);

    // Plot Active Waypoint (Target Ring or Carrier) with bearing vector line
    if (waypoint) {
      const [wx, wy] = toMap(waypoint.pos[0], waypoint.pos[2]);
      ctx.strokeStyle = 'rgba(92, 248, 255, 0.65)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(wx, wy);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = '#5ef9ff';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(wx, wy - 7);
      ctx.lineTo(wx + 7, wy);
      ctx.lineTo(wx, wy + 7);
      ctx.lineTo(wx - 7, wy);
      ctx.closePath();
      ctx.stroke();
    }

    // Center ownship triangle
    ctx.fillStyle = '#ffe55c';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 8);
    ctx.lineTo(cx + 6, cy + 6);
    ctx.lineTo(cx - 6, cy + 6);
    ctx.closePath();
    ctx.fill();

    ctx.restore();

    // MFD header labels
    ctx.fillStyle = '#62ffcf';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('TAC RADAR', x + 8, y + 17);
    const hdgDeg = String(Math.round(ac.headingRad * RAD2DEG) % 360).padStart(3, '0');
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffe675';
    ctx.fillText(`HDG ${hdgDeg}°`, x + w - 8, y + 17);
    ctx.restore();
  }

  function renderPanel(ac, mission, waypoint, elapsed) {
    // Dark cockpit console baseplate with subtle brushed gradient
    const bg = ctx.createLinearGradient(0, 0, 0, canvas.height);
    bg.addColorStop(0, '#161c26');
    bg.addColorStop(1, '#0c1018');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Top glareshield backlit annunciator bar
    ctx.fillStyle = '#090e15';
    ctx.fillRect(0, 0, canvas.width, 32);
    ctx.strokeStyle = '#2d3f54';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 32);
    ctx.lineTo(canvas.width, 32);
    ctx.stroke();

    const headerBadges = [
      { txt: 'SX-7 KESTREL AVIONICS', col: '#69dfff', bg: '#0c2738', x: 14, w: 200 },
      { txt: ac.stallWarning ? '!! STALL WARN !!' : 'FLT CTL NORMAL', col: ac.stallWarning ? '#ff4d4d' : '#4eff9d', bg: ac.stallWarning ? '#441010' : '#0b2c1d', x: 228, w: 175 },
      { txt: `GATE ${mission.ringsCleared}/${mission.totalRings} · x${Math.max(1, mission.combo)}`, col: '#ffe066', bg: '#30250a', x: 418, w: 188 },
      { txt: ac.lowFuelWarning ? '!! LOW FUEL !!' : `FUEL ${Math.round(ac.fuel)}%`, col: ac.lowFuelWarning ? '#ff7c3a' : '#65e8ff', bg: ac.lowFuelWarning ? '#3d1c0c' : '#0a2433', x: 620, w: 165 },
      { txt: ac.gearDown ? 'GEAR LOCKED DN' : 'GEAR RETRACTED', col: ac.gearDown ? '#52ff94' : '#7ea8bf', bg: ac.gearDown ? '#0d311d' : '#111d29', x: 800, w: 210 },
    ];
    for (const b of headerBadges) {
      ctx.fillStyle = b.bg;
      ctx.fillRect(b.x, 5, b.w, 22);
      ctx.strokeStyle = b.col;
      ctx.lineWidth = 1.4;
      ctx.strokeRect(b.x, 5, b.w, 22);
      ctx.fillStyle = b.col;
      ctx.font = 'bold 12px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(b.txt, b.x + b.w * 0.5, 20);
    }

    // 5 Illuminated Instrument Modules cleanly centered inside 1024x300 panel
    drawEngineFuelPanel(14, 40, 162, 246, ac);
    drawAirspeedDial(282, 164, 92, ac.iasKnots);
    drawAttitudeIndicator(502, 164, 104, ac.pitchRad, ac.rollRad, ac.gLoad);
    drawAltimeterDial(714, 164, 90, ac.altitudeM * METERS_TO_FEET, ac.vsiMps * MPS_TO_FPM);
    drawTacticalRadarMfd(854, 40, 156, 246, ac, waypoint, elapsed);

    return canvas;
  }

  return { canvas, renderPanel };
}
