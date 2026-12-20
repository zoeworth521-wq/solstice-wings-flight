// Solstice Wings — crisp aviation Heads-Up Display (HUD), heading compass tape, airspeed &
// altitude tapes, pitch ladder, flight path vector, ILS glideslope, chase mini-instruments,
// and mission briefing / landing debrief overlays.

import { CAMERA_MODES, CARRIER, ISLAND_RUNWAY, ISLANDS, METERS_TO_FEET, MISSION_DEFS, MPS_TO_FPM } from './config.js';
import { clamp, projectPoint, RAD2DEG, vec3Add, vec3Dist, vec3Scale, wrapAnglePi } from './math.js';

function formatClock(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
}

export function createHudRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const hitRegions = [];

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawHeadingCompass(w, hdgDeg, waypointBearingDeg) {
    const tapeW = Math.min(460, w * 0.42);
    const cx = w * 0.5;
    const topY = 18;
    const h = 38;

    ctx.save();
    roundRect(cx - tapeW * 0.5, topY, tapeW, h, 8);
    ctx.fillStyle = 'rgba(7, 15, 26, 0.58)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(92, 245, 224, 0.55)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.save();
    ctx.beginPath();
    ctx.rect(cx - tapeW * 0.5 + 4, topY, tapeW - 8, h);
    ctx.clip();

    const pxPerDeg = tapeW / 96;
    const cardinals = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    const startDeg = Math.floor((hdgDeg - 55) / 5) * 5;
    const endDeg = Math.ceil((hdgDeg + 55) / 5) * 5;

    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    for (let d = startDeg; d <= endDeg; d += 5) {
      const normD = ((d % 360) + 360) % 360;
      const x = cx + (d - hdgDeg) * pxPerDeg;
      const major = normD % 15 === 0;
      ctx.strokeStyle = major ? '#85fff0' : 'rgba(133, 255, 240, 0.48)';
      ctx.lineWidth = major ? 1.8 : 1.1;
      ctx.beginPath();
      ctx.moveTo(x, topY + h);
      ctx.lineTo(x, topY + h - (major ? 12 : 7));
      ctx.stroke();

      if (cardinals[normD]) {
        ctx.fillStyle = normD % 90 === 0 ? '#ffe073' : '#9fffe8';
        ctx.fillText(cardinals[normD], x, topY + 18);
      } else if (normD % 30 === 0) {
        ctx.fillStyle = '#c8f8ff';
        ctx.fillText(String(normD / 10).padStart(2, '0'), x, topY + 18);
      }
    }

    // Gold waypoint heading bug caret on compass tape
    if (waypointBearingDeg !== null) {
      let delta = ((waypointBearingDeg - hdgDeg + 540) % 360) - 180;
      const bx = clamp(cx + delta * pxPerDeg, cx - tapeW * 0.5 + 12, cx + tapeW * 0.5 - 12);
      ctx.fillStyle = '#ffd046';
      ctx.beginPath();
      ctx.moveTo(bx, topY + 2);
      ctx.lineTo(bx + 6, topY + 11);
      ctx.lineTo(bx - 6, topY + 11);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Digital HDG readout box centered under tape
    roundRect(cx - 38, topY + h + 2, 76, 22, 5);
    ctx.fillStyle = 'rgba(7, 17, 29, 0.85)';
    ctx.fill();
    ctx.strokeStyle = '#60f7e0';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#a4fff4';
    ctx.font = 'bold 14px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`HDG ${String(Math.round(hdgDeg) % 360).padStart(3, '0')}°`, cx, topY + h + 17);
    ctx.restore();
  }

  function drawVerticalTape(x, cy, h, value, step, label, unit, alignLeft, extraLines, alertColor) {
    const w = 78;
    const topY = cy - h * 0.5;
    ctx.save();
    roundRect(x, topY, w, h, 8);
    ctx.fillStyle = 'rgba(7, 15, 26, 0.54)';
    ctx.fill();
    ctx.strokeStyle = alertColor ?? 'rgba(92, 245, 224, 0.45)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Header label
    ctx.fillStyle = '#8ef8ff';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(label, x + w * 0.5, topY - 6);

    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 2, topY + 4, w - 4, h - 8);
    ctx.clip();

    const pxPerUnit = h / (step * 5.2);
    const minTick = Math.floor((value - step * 3) / step) * step;
    const maxTick = Math.ceil((value + step * 3) / step) * step;
    ctx.font = 'bold 12px monospace';
    ctx.textBaseline = 'middle';

    for (let v = minTick; v <= maxTick; v += step) {
      if (v < 0) continue;
      const ty = cy - (v - value) * pxPerUnit;
      const tickX0 = alignLeft ? x + w - 12 : x;
      const tickX1 = alignLeft ? x + w : x + 12;
      ctx.strokeStyle = 'rgba(130, 255, 238, 0.72)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(tickX0, ty);
      ctx.lineTo(tickX1, ty);
      ctx.stroke();

      ctx.fillStyle = '#d3faff';
      ctx.textAlign = alignLeft ? 'right' : 'left';
      ctx.fillText(String(v), alignLeft ? x + w - 16 : x + 16, ty);
    }
    ctx.restore();

    // Central digital readout box
    const boxY = cy - 15;
    roundRect(x - 4, boxY, w + 8, 30, 5);
    ctx.fillStyle = 'rgba(6, 16, 28, 0.92)';
    ctx.fill();
    ctx.strokeStyle = alertColor ?? '#60f7e0';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = alertColor ?? '#a6fff4';
    ctx.font = 'bold 17px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${Math.max(0, Math.round(value))}`, x + w * 0.5 - 9, cy);
    ctx.font = 'bold 10px monospace';
    ctx.fillStyle = '#75d8e8';
    ctx.fillText(unit, x + w - 12, cy + 1);

    // Auxiliary numeric lines below tape (e.g. THR / G-LOAD or AGL / VSI)
    ctx.textBaseline = 'alphabetic';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = alignLeft ? 'left' : 'right';
    extraLines.forEach((ln, idx) => {
      ctx.fillStyle = ln.color ?? '#c2f7ff';
      ctx.fillText(ln.text, alignLeft ? x : x + w, topY + h + 18 + idx * 17);
    });
    ctx.restore();
  }

  function drawCenterPitchAndFpv(w, h, ac, cam, viewProj) {
    const cx = w * 0.5;
    const cy = cam.mode === CAMERA_MODES.COCKPIT ? h * 0.44 : h * 0.48;
    ctx.save();

    // Clip pitch ladder neatly around center of screen
    ctx.beginPath();
    ctx.rect(cx - 185, cy - 140, 370, 280);
    ctx.clip();

    ctx.translate(cx, cy);
    ctx.rotate(-ac.rollRad);
    const pxPerDeg = 5.4;
    const pitchOffset = ac.pitchRad * RAD2DEG * pxPerDeg;

    for (let deg = -30; deg <= 30; deg += 10) {
      const py = pitchOffset - deg * pxPerDeg;
      const isHorizon = deg === 0;
      const gap = isHorizon ? 36 : 28;
      const outer = isHorizon ? 128 : 76;
      ctx.strokeStyle = isHorizon ? 'rgba(110, 255, 224, 0.78)' : 'rgba(110, 255, 224, 0.52)';
      ctx.lineWidth = isHorizon ? 2.0 : 1.5;
      if (deg < 0) ctx.setLineDash([7, 5]);
      else ctx.setLineDash([]);

      ctx.beginPath();
      ctx.moveTo(-outer, py);
      ctx.lineTo(-gap, py);
      ctx.moveTo(gap, py);
      ctx.lineTo(outer, py);
      if (!isHorizon) {
        const tickDir = deg > 0 ? 7 : -7;
        ctx.moveTo(-outer, py);
        ctx.lineTo(-outer, py + tickDir);
        ctx.moveTo(outer, py);
        ctx.lineTo(outer, py + tickDir);
      }
      ctx.stroke();

      if (!isHorizon) {
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(145, 255, 232, 0.78)';
        ctx.font = 'bold 11px monospace';
        ctx.textAlign = 'right';
        ctx.fillText(`${deg > 0 ? '+' : ''}${deg}`, -outer - 5, py + 4);
      }
    }
    ctx.restore();

    // Fixed boresight chevron at screen center
    ctx.save();
    ctx.strokeStyle = 'rgba(120, 255, 228, 0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 18, cy);
    ctx.lineTo(cx - 7, cy);
    ctx.lineTo(cx, cy + 7);
    ctx.lineTo(cx + 7, cy);
    ctx.lineTo(cx + 18, cy);
    ctx.stroke();

    // Flight Path Vector (velocity diamond/circle) when airborne
    if (!ac.onGround && ac.speed > 15) {
      const aimWorld = vec3Add(ac.pos, vec3Scale(ac.vel, 4.0));
      const p = projectPoint(aimWorld, viewProj, w, h);
      if (p.visible) {
        const fx = clamp(p.x, cx - 180, cx + 180);
        const fy = clamp(p.y, cy - 130, cy + 130);
        ctx.strokeStyle = '#6dffda';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(fx, fy, 7, 0, Math.PI * 2);
        ctx.moveTo(fx - 17, fy);
        ctx.lineTo(fx - 7, fy);
        ctx.moveTo(fx + 7, fy);
        ctx.lineTo(fx + 17, fy);
        ctx.moveTo(fx, fy - 7);
        ctx.lineTo(fx, fy - 14);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawWaypointMarker(w, h, ac, waypoint, viewProj) {
    if (!waypoint) return;
    const distM = Math.round(vec3Dist(ac.pos, waypoint.pos));
    const proj = projectPoint(waypoint.pos, viewProj, w, h);
    const col = waypoint.kind === 'ring' ? '#5ef9ff' : '#ffd24a';

    ctx.save();
    if (proj.visible && !proj.behind) {
      const x = clamp(proj.x, 42, w - 42);
      const y = clamp(proj.y, 68, h - 90);
      const r = 15;
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r, y);
      ctx.closePath();
      ctx.stroke();

      // Label pill above diamond
      ctx.font = 'bold 12px monospace';
      const distTxt = distM >= 1000 ? `${(distM / 1000).toFixed(2)} KM` : `${distM} M`;
      const tag = `${waypoint.label} · ${distTxt}`;
      const tw = ctx.measureText(tag).width + 14;
      roundRect(x - tw * 0.5, y - r - 25, tw, 20, 5);
      ctx.fillStyle = 'rgba(6, 16, 28, 0.72)';
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.textAlign = 'center';
      ctx.fillText(tag, x, y - r - 11);
    } else {
      // Off-screen directional indicator arrow near viewport margin
      let dx = proj.x - w * 0.5;
      let dy = proj.y - h * 0.5;
      if (proj.behind) { dx = -dx; dy = -dy; }
      const ang = Math.atan2(dy, dx);
      const marginX = 128;
      const marginY = 112;
      const ex = clamp(w * 0.5 + Math.cos(ang) * (w * 0.39), marginX, w - marginX);
      const ey = clamp(h * 0.5 + Math.sin(ang) * (h * 0.34), marginY, h - marginY);
      ctx.translate(ex, ey);
      ctx.rotate(ang);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(-8, -9);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-8, 9);
      ctx.closePath();
      ctx.fill();
      ctx.rotate(-ang);
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${distM}M`, 0, 22);
    }
    ctx.restore();
  }

  function drawIlsGlideslope(w, h, ac) {
    // Show glideslope guidance when gear is down or within 1200m of Carrier / Island Runway
    const distCv = Math.hypot(ac.pos[0] - CARRIER.cx, ac.pos[2] - CARRIER.cz);
    const distRw = Math.hypot(ac.pos[0] - ISLAND_RUNWAY.cx, ac.pos[2] - ISLAND_RUNWAY.cz);
    const nearest = distCv < distRw
      ? { name: 'ILS CVN-14', cx: CARRIER.cx, cz: CARRIER.cz, elev: CARRIER.deckY, dist: distCv }
      : { name: 'ILS RWY 36', cx: ISLAND_RUNWAY.cx, cz: ISLAND_RUNWAY.cz, elev: ISLAND_RUNWAY.elevation, dist: distRw };

    if (nearest.dist > 1150 || ac.onGround) return;

    const idealAlt = nearest.elev + Math.max(8, nearest.dist * Math.tan((4.5 * Math.PI) / 180));
    const altErr = clamp((ac.pos[1] - idealAlt) / 45, -1, 1);
    const gx = w * 0.5 + 148;
    const gy = h * 0.48;
    const gh = 110;

    ctx.save();
    ctx.strokeStyle = 'rgba(255, 214, 92, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(gx, gy - gh * 0.5);
    ctx.lineTo(gx, gy + gh * 0.5);
    ctx.moveTo(gx - 8, gy);
    ctx.lineTo(gx + 8, gy);
    ctx.stroke();

    // Glideslope diamond (centered = on optimal glidepath)
    const dy = gy - altErr * (gh * 0.46);
    ctx.fillStyle = Math.abs(altErr) < 0.28 ? '#5aff9c' : '#ffba42';
    ctx.beginPath();
    ctx.moveTo(gx, dy - 6);
    ctx.lineTo(gx + 6, dy);
    ctx.lineTo(gx, dy + 6);
    ctx.lineTo(gx - 6, dy);
    ctx.closePath();
    ctx.fill();

    ctx.font = 'bold 10px monospace';
    ctx.fillStyle = '#ffe285';
    ctx.textAlign = 'center';
    ctx.fillText(nearest.name, gx, gy - gh * 0.5 - 8);
    ctx.fillText(altErr > 0.25 ? 'HIGH' : altErr < -0.25 ? 'LOW' : 'ON PATH', gx, gy + gh * 0.5 + 14);
    ctx.restore();
  }

  function drawChaseMiniInstruments(w, h, ac, waypoint) {
    // Sleek bottom avionics bar visible in Chase/Orbit view so lit flight instruments are always readable
    const barW = 540;
    const barH = 74;
    const bx = (w - barW) * 0.5;
    const by = h - barH - 12;

    ctx.save();
    roundRect(bx, by, barW, barH, 12);
    ctx.fillStyle = 'rgba(8, 16, 28, 0.76)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(92, 232, 255, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 1. Mini Lit Artificial Horizon (left of bar)
    const ax = bx + 44;
    const ay = by + barH * 0.5;
    const ar = 27;
    ctx.save();
    ctx.beginPath();
    ctx.arc(ax, ay, ar, 0, Math.PI * 2);
    ctx.clip();
    ctx.translate(ax, ay);
    ctx.rotate(-ac.rollRad);
    const py = clamp(ac.pitchRad * RAD2DEG, -40, 40) * 0.75;
    ctx.fillStyle = '#1b78cc';
    ctx.fillRect(-ar * 2, -ar * 2, ar * 4, ar * 2 + py);
    ctx.fillStyle = '#7d4620';
    ctx.fillRect(-ar * 2, py, ar * 4, ar * 2);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-ar * 2, py);
    ctx.lineTo(ar * 2, py);
    ctx.stroke();
    ctx.restore();
    ctx.beginPath();
    ctx.arc(ax, ay, ar, 0, Math.PI * 2);
    ctx.strokeStyle = '#5ef2ff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = '#ffd138';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(ax - 12, ay);
    ctx.lineTo(ax + 12, ay);
    ctx.stroke();

    // 2. Fuel, Throttle, and Hull lit gauges
    const drawMiniBar = (mx, my, mw, label, pct, col) => {
      ctx.fillStyle = '#a3d9eb';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(label, mx, my);
      ctx.textAlign = 'right';
      ctx.fillStyle = col;
      ctx.fillText(`${Math.round(pct)}%`, mx + mw, my);
      ctx.fillStyle = '#132436';
      ctx.fillRect(mx, my + 4, mw, 8);
      ctx.fillStyle = col;
      ctx.fillRect(mx, my + 4, mw * clamp(pct / 100, 0, 1), 8);
    };

    drawMiniBar(bx + 86, by + 20, 112, 'THROTTLE', ac.afterburner ? 100 : ac.throttle * 100, ac.afterburner ? '#ff9d2e' : '#52ffbe');
    drawMiniBar(bx + 86, by + 48, 112, 'FUEL', ac.fuel, ac.fuel < 22 ? '#ff5959' : '#4ce3ff');
    drawMiniBar(bx + 214, by + 20, 108, 'HULL', ac.hull, ac.hull < 40 ? '#ff5959' : '#5cff8d');

    // Lit annunciator lamps
    const lamps = [
      { t: ac.gearDown ? 'GEAR DN' : 'GEAR UP', on: ac.gearDown, c: '#4dff98', x: bx + 214, y: by + 44, w: 52 },
      { t: `FLAP ${ac.flaps}`, on: ac.flaps > 0, c: '#54e8ff', x: bx + 270, y: by + 44, w: 52 },
      { t: 'A/B', on: ac.afterburner, c: '#ffa133', x: bx + 334, y: by + 16, w: 50 },
      { t: ac.stallWarning ? 'STALL' : 'TRIM OK', on: ac.stallWarning, c: ac.stallWarning ? '#ff4a4a' : '#65e8c8', x: bx + 334, y: by + 44, w: 50 },
    ];
    for (const lp of lamps) {
      roundRect(lp.x, lp.y, lp.w, 19, 4);
      ctx.fillStyle = lp.on ? `${lp.c}33` : 'rgba(20, 34, 52, 0.8)';
      ctx.fill();
      ctx.strokeStyle = lp.on ? lp.c : '#344c63';
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.fillStyle = lp.on ? lp.c : '#7090a8';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(lp.t, lp.x + lp.w * 0.5, lp.y + 13);
    }

    // 3. Mini Archipelago Radar (right end of strip)
    const rx = bx + barW - 74;
    const ry = by + barH * 0.5;
    const rr = 29;
    ctx.save();
    ctx.beginPath();
    ctx.arc(rx, ry, rr, 0, Math.PI * 2);
    ctx.fillStyle = '#04171c';
    ctx.fill();
    ctx.clip();

    const scale = rr / 2200;
    const cosH = Math.cos(ac.headingRad);
    const sinH = Math.sin(ac.headingRad);
    const mapPt = (wx, wz) => {
      const dx = wx - ac.pos[0];
      const dz = wz - ac.pos[2];
      return [rx + (dx * cosH + dz * sinH) * scale, ry + (-dx * sinH + dz * cosH) * scale];
    };
    ctx.fillStyle = 'rgba(46, 224, 152, 0.45)';
    for (const isl of ISLANDS) {
      const [ix, iy] = mapPt(isl.x, isl.z);
      ctx.beginPath();
      ctx.arc(ix, iy, Math.max(2.5, isl.rx * scale * 0.7), 0, Math.PI * 2);
      ctx.fill();
    }
    const [cvx, cvy] = mapPt(CARRIER.cx, CARRIER.cz);
    ctx.fillStyle = '#ffd142';
    ctx.fillRect(cvx - 2.5, cvy - 2.5, 5, 5);
    if (waypoint) {
      const [wx, wy] = mapPt(waypoint.pos[0], waypoint.pos[2]);
      ctx.fillStyle = '#5ef9ff';
      ctx.beginPath();
      ctx.arc(wx, wy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(rx, ry - 4);
    ctx.lineTo(rx + 3.5, ry + 3.5);
    ctx.lineTo(rx - 3.5, ry + 3.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(rx, ry, rr, 0, Math.PI * 2);
    ctx.strokeStyle = '#36e6b8';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Small camera toggle hint on right edge
    ctx.fillStyle = '#9fe9ff';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('RADAR', bx + barW - 24, by + 26);
    ctx.fillStyle = '#ffd666';
    ctx.fillText('[V]', bx + barW - 24, by + 44);
    ctx.fillStyle = '#9fe9ff';
    ctx.fillText('VIEW', bx + barW - 24, by + 56);
    ctx.restore();
  }

  function drawTopMissionCards(w, ac, mission, cam, muted) {
    ctx.save();
    // Top-Left Mission & Score Card
    const cardW = 294;
    const cardH = 84;
    roundRect(16, 16, cardW, cardH, 10);
    ctx.fillStyle = 'rgba(7, 15, 26, 0.68)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(94, 245, 224, 0.45)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = '#ffd662';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${mission.def.code} · ${mission.def.title.toUpperCase()}`, 28, 35);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 20px monospace';
    ctx.fillText(`SCORE ${mission.score.toLocaleString('en-US')}`, 28, 60);

    ctx.fillStyle = '#8ef5ff';
    ctx.font = 'bold 12px monospace';
    ctx.fillText(`TIME ${formatClock(mission.elapsed)}`, 28, 80);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#5ef9c8';
    ctx.fillText(`GATES ${mission.ringsCleared}/${mission.totalRings}`, 16 + cardW - 12, 80);

    // Active Combo Pill right below top-left card
    if (mission.combo > 1 && mission.comboTimer > 0) {
      roundRect(16, 106, 170, 28, 7);
      ctx.fillStyle = 'rgba(255, 165, 36, 0.24)';
      ctx.fill();
      ctx.strokeStyle = '#ffbf42';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = '#ffe375';
      ctx.font = 'bold 14px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`x${mission.combo} RING COMBO`, 28, 125);
      // Decay progress bar
      ctx.fillStyle = '#ffbf42';
      ctx.fillRect(28, 129, 146 * clamp(mission.comboTimer / 18, 0, 1), 2.5);
    }

    // Top-Right Quick Flight Controls & View Toggle Card
    const rw = 276;
    const rh = 84;
    const rx = w - rw - 16;
    roundRect(rx, 16, rw, rh, 10);
    ctx.fillStyle = 'rgba(7, 15, 26, 0.68)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(94, 245, 224, 0.45)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = '#7bf5ff';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`CAM [V]: ${cam.mode}`, rx + 12, 36);
    ctx.textAlign = 'right';
    ctx.fillStyle = muted ? '#ff8a8a' : '#6bffad';
    ctx.fillText(`SFX [U]: ${muted ? 'OFF' : 'ON'}`, rx + rw - 12, 36);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#c8e4f4';
    ctx.font = '11px monospace';
    ctx.fillText('W/S Pitch · A/D Roll · Q/E Yaw', rx + 12, 56);
    ctx.fillText('Shift/Ctrl Thr · Space A/B · G Gear', rx + 12, 72);
    ctx.fillStyle = '#ffe073';
    ctx.fillText('F Flaps · B Brk · T A/P · M Menu', rx + 12, 88);

    // Clickable Camera Toggle & Mission Menu pills
    hitRegions.push({ x: rx, y: 16, w: rw * 0.5, h: 32, action: { type: 'camera' } });
    hitRegions.push({ x: rx + rw * 0.5, y: 16, w: rw * 0.5, h: 32, action: { type: 'mute' } });
    ctx.restore();
  }

  function drawAlertsAndBanners(w, h, ac, mission) {
    ctx.save();
    // Active warnings (STALL, LOW FUEL, PULL UP)
    const warnings = [];
    if (ac.stallWarning) warnings.push({ txt: 'STALL WARNING — LOWER NOSE & ADD THROTTLE', col: '#ff4d4d' });
    if (ac.pullUpWarning) warnings.push({ txt: 'TERRAIN — PULL UP', col: '#ff4d4d' });
    if (ac.lowFuelWarning && !ac.crashed) warnings.push({ txt: `LOW FUEL (${Math.round(ac.fuel)}%) — LAND ON CVN-14 OR RWY 36 TO REFUEL`, col: '#ffae3d' });
    if (ac.refueling) warnings.push({ txt: `DECK CREW REFUELING & REPAIRING (${Math.round(ac.fuel)}% FUEL · ${Math.round(ac.hull)}% HULL)`, col: '#5effa8' });

    warnings.forEach((warn, idx) => {
      const wy = 94 + idx * 30;
      ctx.font = 'bold 13px monospace';
      const tw = ctx.measureText(warn.txt).width + 26;
      roundRect((w - tw) * 0.5, wy, tw, 24, 6);
      ctx.fillStyle = 'rgba(20, 8, 10, 0.84)';
      ctx.fill();
      ctx.strokeStyle = warn.col;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = warn.col;
      ctx.textAlign = 'center';
      ctx.fillText(warn.txt, w * 0.5, wy + 16);
    });

    // Mission event banner (Gate Cleared / Touchdown Grade) — auto-sized to prevent overflow
    if (mission.banner) {
      const b = mission.banner;
      const alpha = clamp(b.timer * 2, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.font = 'bold 17px monospace';
      const titleW = ctx.measureText(b.title).width;
      ctx.font = 'bold 12px monospace';
      const subW = ctx.measureText(b.subtitle).width;
      const bw = clamp(Math.max(460, titleW + 44, subW + 44), 460, w - 72);
      const bh = 58;
      const bx = (w - bw) * 0.5;
      const by = 114 + warnings.length * 30;
      roundRect(bx, by, bw, bh, 10);
      ctx.fillStyle = 'rgba(7, 16, 28, 0.86)';
      ctx.fill();
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = b.color;
      ctx.font = 'bold 17px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(b.title, w * 0.5, by + 25);
      ctx.fillStyle = '#e4f7ff';
      ctx.font = 'bold 12px monospace';
      ctx.fillText(b.subtitle, w * 0.5, by + 46);
      ctx.globalAlpha = 1;
    }

    // Ring pass screen edge flash
    if (mission.ringFlash > 0.01) {
      ctx.strokeStyle = `rgba(94, 249, 224, ${mission.ringFlash * 0.55})`;
      ctx.lineWidth = 12;
      ctx.strokeRect(6, 6, w - 12, h - 12);
    }
    if (ac.damageFlash > 0.01) {
      ctx.fillStyle = `rgba(255, 52, 42, ${ac.damageFlash * 0.32})`;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();
  }

  function drawBriefingOverlay(w, h, missionIndex) {
    ctx.save();
    ctx.fillStyle = 'rgba(6, 12, 24, 0.52)';
    ctx.fillRect(0, 0, w, h);

    const pw = Math.min(720, w - 48);
    const ph = 420;
    const px = (w - pw) * 0.5;
    const py = (h - ph) * 0.5;

    roundRect(px, py, pw, ph, 16);
    ctx.fillStyle = 'rgba(9, 18, 32, 0.90)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(104, 242, 255, 0.65)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#ffb85c';
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SX-7 KESTREL · NAVAL ARCHIPELAGO FLIGHT SIMULATOR', w * 0.5, py + 36);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 34px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('SOLSTICE WINGS', w * 0.5, py + 76);

    ctx.fillStyle = '#a8d9ee';
    ctx.font = '14px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('Select a sunset sortie across the volcanic archipelago & CVN-14 Solstice carrier.', w * 0.5, py + 104);

    // 3 Selectable Mission Cards
    const cardTop = py + 124;
    const cardH = 66;
    MISSION_DEFS.forEach((def, idx) => {
      const cy = cardTop + idx * (cardH + 10);
      const selected = idx === missionIndex;
      roundRect(px + 28, cy, pw - 56, cardH, 10);
      ctx.fillStyle = selected ? 'rgba(38, 178, 212, 0.24)' : 'rgba(16, 30, 48, 0.72)';
      ctx.fill();
      ctx.strokeStyle = selected ? '#5ef9ff' : 'rgba(120, 170, 200, 0.3)';
      ctx.lineWidth = selected ? 2.2 : 1.2;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = selected ? '#ffe066' : '#8ac6df';
      ctx.font = 'bold 12px monospace';
      ctx.fillText(`[${idx + 1}] ${def.code}`, px + 44, cy + 23);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 16px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(def.title, px + 150, cy + 24);

      ctx.fillStyle = '#b9d8e8';
      ctx.font = '12.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(def.subtitle, px + 44, cy + 48);

      hitRegions.push({ x: px + 28, y: cy, w: pw - 56, h: cardH, action: { type: 'selectAndStart', index: idx } });
    });

    // Launch Sortie button
    const btnW = 240;
    const btnH = 44;
    const bx = (w - btnW) * 0.5;
    const by = py + ph - 62;
    roundRect(bx, by, btnW, btnH, 10);
    ctx.fillStyle = '#ff8a2b';
    ctx.fill();
    ctx.fillStyle = '#09111c';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('LAUNCH SORTIE [ENTER]', w * 0.5, by + 28);
    hitRegions.push({ x: bx, y: by, w: btnW, h: btnH, action: { type: 'start' } });

    ctx.restore();
  }

  function drawDebriefCard(w, h, ac, mission) {
    const crashed = ac.crashed;
    const summary = mission.completionSummary;
    const pw = 420;
    const ph = crashed ? 235 : 268;
    const px = crashed ? (w - pw) * 0.5 : w - pw - 122;
    const py = crashed ? (h - ph) * 0.5 : h - ph - 102;

    ctx.save();
    roundRect(px, py, pw, ph, 14);
    ctx.fillStyle = 'rgba(8, 16, 28, 0.88)';
    ctx.fill();
    ctx.strokeStyle = crashed ? '#ff5454' : '#56ffab';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = crashed ? '#ff6464' : '#5effae';
    ctx.font = 'bold 21px monospace';
    ctx.fillText(crashed ? 'SORTIE TERMINATED — CRASH REPORT' : 'SORTIE COMPLETE — CARRIER DEBRIEF', px + pw * 0.5, py + 36);

    ctx.font = 'bold 13px monospace';
    ctx.fillStyle = '#ffe378';
    if (crashed) {
      ctx.fillText(ac.crashReason, px + pw * 0.5, py + 66);
      ctx.fillStyle = '#c8e8f8';
      ctx.fillText(`GATES: ${mission.ringsCleared}/${mission.totalRings} · SCORE: ${mission.score} · TIME: ${formatClock(mission.elapsed)}`, px + pw * 0.5, py + 102);
      ctx.fillText(`IMPACT SPEED: ${Math.round(ac.iasKnots)} KT · GEAR: ${ac.gearDown ? 'DOWN' : 'UP'} · FUEL: ${Math.round(ac.fuel)}%`, px + pw * 0.5, py + 128);
    } else if (summary) {
      const wireTxt = summary.wire > 0 ? ` · WIRE #${summary.wire}` : '';
      ctx.fillText(`${summary.landingGrade} LANDING (-${summary.sinkFpm} FPM${wireTxt})`, px + pw * 0.5, py + 66);
      ctx.fillStyle = '#d4f6ff';
      ctx.textAlign = 'left';
      const rows = [
        ['DECK / STRIP', summary.surface],
        ['GATES CLEARED', `${summary.ringsCleared} / ${summary.totalRings} (MAX x${summary.maxCombo})`],
        ['SORTIE TIME', formatClock(summary.elapsed)],
        ['FUEL / HULL', `${summary.fuelRemaining}% FUEL · ${summary.hullRemaining}% HULL`],
        ['TOTAL SCORE', summary.score.toLocaleString('en-US')],
      ];
      rows.forEach(([k, v], i) => {
        const ry = py + 100 + i * 24;
        ctx.fillStyle = '#8cc7df';
        ctx.fillText(k, px + 28, ry);
        ctx.textAlign = 'right';
        ctx.fillStyle = i === 4 ? '#ffe066' : '#ffffff';
        ctx.fillText(v, px + pw - 28, ry);
        ctx.textAlign = 'left';
      });
    }

    // Restart / Next Mission action buttons
    const by = py + ph - 52;
    const bw = 185;
    roundRect(px + 28, by, bw, 36, 8);
    ctx.fillStyle = '#ff9234';
    ctx.fill();
    ctx.fillStyle = '#09121e';
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('REFLY SORTIE [R]', px + 28 + bw * 0.5, by + 22);
    hitRegions.push({ x: px + 28, y: by, w: bw, h: 36, action: { type: 'restart' } });

    roundRect(px + pw - 28 - bw, by, bw, 36, 8);
    ctx.fillStyle = '#265c78';
    ctx.fill();
    ctx.strokeStyle = '#62eaff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#e8fbff';
    ctx.fillText('NEXT MISSION [M]', px + pw - 28 - bw * 0.5, by + 22);
    hitRegions.push({ x: px + pw - 28 - bw, y: by, w: bw, h: 36, action: { type: 'menu' } });
    ctx.restore();
  }

  function draw(state) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    hitRegions.length = 0;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const { ac, mission, waypoint, cam, viewProj, screenMode, muted, ctrl } = state;
    const hdgDeg = (ac.headingRad * RAD2DEG + 360) % 360;
    let wpBearingDeg = null;
    if (waypoint) {
      const dx = waypoint.pos[0] - ac.pos[0];
      const dz = waypoint.pos[2] - ac.pos[2];
      wpBearingDeg = ((Math.atan2(dx, -dz) * RAD2DEG) + 360) % 360;
    }

    // Core aviation HUD instruments
    drawHeadingCompass(w, hdgDeg, wpBearingDeg);

    const tapeH = Math.min(250, h * 0.36);
    const tapeCy = cam.mode === CAMERA_MODES.COCKPIT ? h * 0.41 : h * 0.48;
    const spdColor = ac.stallWarning ? '#ff5252' : null;
    drawVerticalTape(
      24,
      tapeCy,
      tapeH,
      ac.iasKnots,
      20,
      'AIRSPEED',
      'KT',
      true,
      [
        { text: `THR ${Math.round(ac.throttle * 100)}%${ac.afterburner ? ' A/B' : ''}`, color: ac.afterburner ? '#ffa83a' : '#7dffd4' },
        { text: `G-LD ${ac.gLoad.toFixed(1)}G`, color: ac.gLoad > 6.5 ? '#ff7c4d' : '#a8e6ff' },
      ],
      spdColor,
    );

    const altFt = ac.altitudeM * METERS_TO_FEET;
    const aglFt = Math.round(ac.aglM * METERS_TO_FEET);
    const vsiFpm = Math.round(ac.vsiMps * MPS_TO_FPM);
    const altColor = ac.pullUpWarning ? '#ff5252' : null;
    drawVerticalTape(
      w - 102,
      tapeCy,
      tapeH,
      altFt,
      100,
      'ALTITUDE',
      'FT',
      false,
      [
        { text: `AGL ${aglFt} FT`, color: aglFt < 120 && !ac.onGround ? '#ffd15c' : '#a8e6ff' },
        { text: `VSI ${vsiFpm >= 0 ? '+' : ''}${vsiFpm}`, color: vsiFpm < -650 ? '#ff6969' : '#7dffd4' },
      ],
      altColor,
    );

    drawCenterPitchAndFpv(w, h, ac, cam, viewProj);
    drawWaypointMarker(w, h, ac, waypoint, viewProj);
    drawIlsGlideslope(w, h, ac);
    drawTopMissionCards(w, ac, mission, cam, muted);

    // Show bottom mini-instrument strip in Chase/Orbit views (Cockpit view shows the full 3D lit dashboard instead!)
    if (cam.mode !== CAMERA_MODES.COCKPIT) {
      drawChaseMiniInstruments(w, h, ac, waypoint);
    }

    // Subtle mouse yoke reticle when dragging/yoke active
    if (ctrl.mouseActive && screenMode === 'PLAYING') {
      const mx = w * 0.5 + ctrl.mouseX * Math.min(w, h) * 0.38;
      const my = h * 0.5 + ctrl.mouseY * Math.min(w, h) * 0.38;
      ctx.strokeStyle = 'rgba(255, 224, 115, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(w * 0.5, h * 0.5);
      ctx.lineTo(mx, my);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(mx, my, 8, 0, Math.PI * 2);
      ctx.stroke();
    }

    drawAlertsAndBanners(w, h, ac, mission);

    if (screenMode === 'BRIEFING') {
      drawBriefingOverlay(w, h, mission.index);
    } else if (screenMode === 'PAUSED') {
      ctx.fillStyle = 'rgba(6, 12, 24, 0.55)';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 30px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('FLIGHT PAUSED — PRESS [P] TO RESUME', w * 0.5, h * 0.5);
    } else if (ac.crashed || mission.completed) {
      drawDebriefCard(w, h, ac, mission);
    }

    ctx.restore();
  }

  function hitTest(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    for (let i = hitRegions.length - 1; i >= 0; i--) {
      const r = hitRegions[i];
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
        return r.action;
      }
    }
    return null;
  }

  return { draw, hitTest };
}
