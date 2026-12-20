// Solstice Wings — 6-DOF quaternion flight physics, aerodynamics, fuel burn,
// G-load telemetry, landing gear / carrier arrestor wire dynamics, and crash diagnostics.

import { AIRCRAFT_SPECS, GRAVITY, MPS_TO_FPM, MPS_TO_KNOTS } from './config.js';
import {
  basisFromQuat,
  clamp,
  damp,
  eulerFromQuat,
  quatFromAxisAngle,
  quatFromHeadingPitchRoll,
  quatMul,
  quatNormalize,
  vec3Add,
  vec3Dot,
  vec3Len,
  vec3Scale,
} from './math.js';
import { sampleLandingSurface } from './terrain.js';

export function createAircraftState(mission) {
  const q = quatFromHeadingPitchRoll(mission.startHeading, 0, 0);
  const { forward } = basisFromQuat(q);
  const speed = mission.startSpeed;
  return {
    pos: [...mission.startPos],
    vel: vec3Scale(forward, speed),
    quat: q,
    angVel: [0, 0, 0], // [pitchRate, yawRate, rollRate] in body space
    throttle: mission.startMode === 'airborne' ? 0.68 : 0.0,
    engineRpm: mission.startMode === 'airborne' ? 0.68 : 0.14,
    afterburner: false,
    flaps: 0, // 0, 1, 2
    flapDeploy: 0,
    gearDown: Boolean(mission.gearDown),
    gearDeploy: mission.gearDown ? 1 : 0,
    airbrake: false,
    fuel: mission.startFuel,
    hull: 100,
    speed,
    iasKnots: speed * MPS_TO_KNOTS,
    altitudeM: mission.startPos[1],
    aglM: 0,
    vsiMps: 0,
    aoaRad: 0,
    gLoad: 1.0,
    headingRad: mission.startHeading,
    pitchRad: 0,
    rollRad: 0,
    stallWarning: false,
    lowFuelWarning: false,
    pullUpWarning: false,
    onGround: mission.startMode !== 'airborne',
    surfaceKind: mission.startMode === 'carrier' ? 'carrier' : mission.startMode === 'runway' ? 'runway' : 'air',
    surfaceName: '',
    arrestorWire: 0,
    catapultTimer: 0,
    refueling: false,
    crashed: false,
    crashReason: '',
    lastTouchdown: null, // { grade, sinkFpm, surface, wire, speedKt, time }
    controlVisual: { aileron: 0, elevator: 0, rudder: 0 },
    touchdownFxTimer: 0,
    damageFlash: 0,
    shake: 0,
  };
}

export function stepFlightPhysics(ac, ctrl, dt, elapsedTime) {
  const events = {
    touchdown: null,
    crashed: null,
    arrestorCaught: 0,
    refueled: false,
    gearToggled: false,
  };

  ac.damageFlash = Math.max(0, ac.damageFlash - dt * 2.2);
  ac.touchdownFxTimer = Math.max(0, ac.touchdownFxTimer - dt);

  if (ac.crashed) {
    ac.vel = vec3Scale(ac.vel, Math.exp(-2.8 * dt));
    ac.pos = vec3Add(ac.pos, vec3Scale(ac.vel, dt));
    ac.engineRpm = damp(ac.engineRpm, 0, 4.0, dt);
    ac.afterburner = false;
    ac.shake = damp(ac.shake, 0, 5.0, dt);
    return events;
  }

  // Smooth gear and flap mechanical actuation
  ac.gearDeploy = damp(ac.gearDeploy, ac.gearDown ? 1 : 0, 4.5, dt);
  ac.flapDeploy = damp(ac.flapDeploy, ac.flaps * 0.5, 5.0, dt);

  // Throttle & Afterburner management
  const targetThrottle = clamp(ac.throttle + ctrl.throttleDelta * dt * 0.72, 0, 1);
  ac.throttle = targetThrottle;
  const hasFuel = ac.fuel > 0.01;
  const abEngaged = hasFuel && (ctrl.boost || ac.throttle > 0.91);
  ac.afterburner = abEngaged;
  const targetRpm = hasFuel ? (abEngaged ? 1.08 : 0.14 + ac.throttle * 0.86) : 0.0;
  ac.engineRpm = damp(ac.engineRpm, targetRpm, 3.2, dt);

  // Fuel consumption (rewards throttle discipline!)
  if (hasFuel && !ac.refueling) {
    const burnRate = abEngaged
      ? AIRCRAFT_SPECS.fuelBurnAfterburner
      : AIRCRAFT_SPECS.fuelBurnIdle + ac.throttle * AIRCRAFT_SPECS.fuelBurnCruise;
    ac.fuel = Math.max(0, ac.fuel - burnRate * dt);
  }
  ac.lowFuelWarning = ac.fuel < 22;

  const { forward, right, up } = basisFromQuat(ac.quat);
  const speed = vec3Len(ac.vel);
  const forwardSpeed = Math.max(0, vec3Dot(ac.vel, forward));
  const verticalBodyVel = vec3Dot(ac.vel, up);
  const lateralBodyVel = vec3Dot(ac.vel, right);

  // Angle of attack (positive when nose points above velocity vector)
  const aoaRad = speed > 6 ? Math.atan2(-verticalBodyVel, Math.max(6, forwardSpeed)) : 0;
  ac.aoaRad = aoaRad;

  // Control authority scales smoothly with dynamic pressure so plane answers crisply at every speed
  const speedFactor = clamp((speed - 14) / 52, 0.22, 1.0);
  const highSpeedDamp = 1.0 - clamp((speed - 125) / 140, 0, 0.30);
  const auth = speedFactor * highSpeedDamp;

  // Visual control surface deflections
  ac.controlVisual.elevator = damp(ac.controlVisual.elevator, ctrl.pitch, 14, dt);
  ac.controlVisual.aileron = damp(ac.controlVisual.aileron, ctrl.roll, 14, dt);
  ac.controlVisual.rudder = damp(ac.controlVisual.rudder, ctrl.yaw, 12, dt);

  // --- Surface / Ground / Carrier Deck check ---
  const surf = sampleLandingSurface(ac.pos[0], ac.pos[2], ac.pos[1]);
  const clearance = ac.gearDown ? AIRCRAFT_SPECS.gearHeight : 0.92;
  const surfaceContactY = surf.height + clearance;
  ac.aglM = Math.max(0, ac.pos[1] - surf.height);

  if (ac.onGround) {
    // Check if rolled off carrier deck edge into air!
    if (ac.pos[1] > surfaceContactY + 1.8) {
      ac.onGround = false;
      ac.arrestorWire = 0;
    }
  }

  // Stall detection
  const stallSpeed = AIRCRAFT_SPECS.stallSpeedClean - ac.flapDeploy * (AIRCRAFT_SPECS.stallSpeedClean - AIRCRAFT_SPECS.stallSpeedFlaps);
  ac.stallWarning = !ac.onGround && (speed < stallSpeed + 4.5 || Math.abs(aoaRad) > 0.30);

  if (ac.onGround) {
    // Ground rolling physics (Runway 36/18 or Carrier CVN-14 Deck)
    const euler = eulerFromQuat(ac.quat);
    const steerYaw = (ctrl.yaw + ctrl.roll * 0.65) * clamp(speed / 18, 0.15, 1.0) * 0.95;
    const newHeading = euler.heading + steerYaw * dt;
    // Allow nose rotation for takeoff once above rotation speed
    const canRotate = speed > 36 && ctrl.pitch > 0.08;
    const targetPitch = canRotate ? clamp(ctrl.pitch * 0.24, 0, 0.22) : 0.015;
    const newPitch = damp(euler.pitch, targetPitch, 6.0, dt);
    ac.quat = quatFromHeadingPitchRoll(newHeading, newPitch, 0);
    const groundBasis = basisFromQuat(ac.quat);

    // Carrier catapult assist when taking off from CVN-14 with high throttle
    let thrustN = hasFuel
      ? (abEngaged ? AIRCRAFT_SPECS.afterburnerThrust : ac.throttle * AIRCRAFT_SPECS.maxThrust)
      : 0;
    if (surf.kind === 'carrier' && ac.throttle > 0.75 && ac.arrestorWire === 0 && speed < 64) {
      thrustN += 36000;
      ac.catapultTimer = 0.6;
    } else {
      ac.catapultTimer = Math.max(0, ac.catapultTimer - dt);
    }

    const brakeActive = ctrl.airbrake || ac.throttle < 0.08;
    const rollingDrag = 0.018 * AIRCRAFT_SPECS.mass * GRAVITY + (brakeActive ? 17500 : 0) + (ac.arrestorWire > 0 ? 52000 : 0);
    const aeroDrag = 0.34 * speed * speed;
    const accel = (thrustN - rollingDrag - aeroDrag) / AIRCRAFT_SPECS.mass;
    const nextSpeed = Math.max(0, speed + accel * dt);
    ac.vel = vec3Scale(groundBasis.forward, nextSpeed);
    ac.pos = vec3Add(ac.pos, vec3Scale(ac.vel, dt));

    // Re-evaluate surface under new position
    const nextSurf = sampleLandingSurface(ac.pos[0], ac.pos[2], ac.pos[1]);
    if (nextSurf.kind === 'carrier' || nextSurf.kind === 'runway') {
      ac.pos[1] = nextSurf.height + clearance;
      ac.surfaceKind = nextSurf.kind;
      ac.surfaceName = nextSurf.name;
      // Release arrestor wire once stopped and pilot throttles up again
      if (ac.arrestorWire > 0 && nextSpeed < 1.5 && ac.throttle > 0.45) {
        ac.arrestorWire = 0;
      }
      // Refuel & repair when slowed on carrier or runway!
      if (nextSpeed < 8 && (ac.fuel < 99.5 || ac.hull < 99.5)) {
        ac.refueling = true;
        ac.fuel = Math.min(AIRCRAFT_SPECS.fuelCapacity, ac.fuel + 22 * dt);
        ac.hull = Math.min(100, ac.hull + 18 * dt);
        if (ac.fuel >= 99.5 && ac.hull >= 99.5) events.refueled = true;
      } else {
        ac.refueling = false;
      }
      // Liftoff transition!
      const liftSpeed = stallSpeed + 5;
      if (nextSpeed > liftSpeed && (ctrl.pitch > 0.12 || nextSpeed > liftSpeed + 22)) {
        ac.onGround = false;
        ac.arrestorWire = 0;
        ac.refueling = false;
        ac.vel[1] = Math.max(ac.vel[1], 4.8);
      }
    } else if (nextSurf.kind === 'water' && ac.pos[1] > 4) {
      // Launched cleanly off the carrier bow!
      ac.onGround = false;
      ac.arrestorWire = 0;
      ac.refueling = false;
      ac.vel[1] = Math.max(ac.vel[1], 2.5);
    } else {
      // Rolled off runway onto uneven grass/terrain
      ac.pos[1] = nextSurf.height + clearance;
      ac.vel = vec3Scale(ac.vel, Math.exp(-1.2 * dt));
      ac.surfaceKind = nextSurf.kind;
      ac.refueling = false;
    }
    ac.gLoad = damp(ac.gLoad, 1.0, 8, dt);
    ac.shake = damp(ac.shake, nextSpeed > 12 ? 0.08 : 0.0, 8, dt);
  } else {
    // --- Full 6-DOF Airborne Aerodynamic Simulation ---
    ac.refueling = false;
    ac.surfaceKind = 'air';

    const euler = eulerFromQuat(ac.quat);
    // Natural bank-to-turn yaw coupling for agile coordinated jet turns + pilot rudder
    const bankTurnYaw = Math.sin(euler.roll) * Math.cos(euler.pitch) * 0.78 * clamp(speed / 72, 0.30, 1.15);
    const stallNoseDrop = ac.stallWarning && speed < stallSpeed ? -0.45 * (1 - speed / Math.max(1, stallSpeed)) : 0;

    const targetPitchRate = ctrl.pitch * AIRCRAFT_SPECS.pitchRate * auth + stallNoseDrop;
    const targetRollRate = ctrl.roll * AIRCRAFT_SPECS.rollRate * auth;
    const targetYawRate = ctrl.yaw * AIRCRAFT_SPECS.yawRate * auth + bankTurnYaw;

    ac.angVel[0] = damp(ac.angVel[0], targetPitchRate, 9.5, dt);
    ac.angVel[1] = damp(ac.angVel[1], targetYawRate, 7.5, dt);
    ac.angVel[2] = damp(ac.angVel[2], targetRollRate, 11.0, dt);

    // Integrate quaternion in aircraft body frame
    const dqPitch = quatFromAxisAngle([1, 0, 0], ac.angVel[0] * dt);
    const dqYaw = quatFromAxisAngle([0, 1, 0], -ac.angVel[1] * dt);
    const dqRoll = quatFromAxisAngle([0, 0, 1], -ac.angVel[2] * dt);
    ac.quat = quatNormalize(quatMul(ac.quat, quatMul(dqYaw, quatMul(dqPitch, dqRoll))));

    const b = basisFromQuat(ac.quat);

    // Atmospheric air density falloff with altitude
    const rho = 1.225 * Math.exp(-Math.max(0, ac.pos[1]) / 8500);
    const qDyn = 0.5 * rho * speed * speed;

    // Aerodynamic lift coefficient curve C_L(AoA) with flap boost & smooth post-stall rolloff
    const cl0 = 0.24 + ac.flapDeploy * 0.42;
    const effectiveAoa = clamp(aoaRad, -0.42, 0.46);
    let cl = cl0 + effectiveAoa * 4.45;
    if (Math.abs(effectiveAoa) > 0.29) {
      const over = Math.abs(effectiveAoa) - 0.29;
      cl *= Math.max(0.32, 1.0 - over * 3.4);
    }
    const liftForce = clamp(qDyn * AIRCRAFT_SPECS.wingArea * cl, -145000, 195000);

    // Parasitic + induced + flaps + gear + airbrake drag
    const cd0 =
      0.022 +
      ac.flapDeploy * 0.048 +
      ac.gearDeploy * 0.032 +
      (ctrl.airbrake ? 0.115 : 0);
    const cdInduced = (cl * cl) / (Math.PI * 5.6);
    const dragForce = qDyn * AIRCRAFT_SPECS.wingArea * (cd0 + cdInduced);

    // Engine thrust
    const thrustForce = hasFuel
      ? (abEngaged ? AIRCRAFT_SPECS.afterburnerThrust : ac.engineRpm * AIRCRAFT_SPECS.maxThrust)
      : 0;

    // Sideforce weathercock damping (eliminates awkward sliding)
    const sideForce = -lateralBodyVel * (42 + speed * 2.1) * AIRCRAFT_SPECS.mass * 0.015;

    // Combine forces in world coordinates
    const speedDir = speed > 1 ? vec3Scale(ac.vel, 1 / speed) : b.forward;
    const fx = b.forward[0] * thrustForce + b.up[0] * liftForce + b.right[0] * sideForce - speedDir[0] * dragForce;
    const fy = b.forward[1] * thrustForce + b.up[1] * liftForce + b.right[1] * sideForce - speedDir[1] * dragForce - AIRCRAFT_SPECS.mass * GRAVITY;
    const fz = b.forward[2] * thrustForce + b.up[2] * liftForce + b.right[2] * sideForce - speedDir[2] * dragForce;

    // Gentle velocity alignment toward nose (prevents mushy drift while keeping real energy & AoA)
    const alignRate = clamp(1.15 + speed * 0.014, 1.0, 2.6);
    ac.vel[0] += (fx / AIRCRAFT_SPECS.mass) * dt;
    ac.vel[1] += (fy / AIRCRAFT_SPECS.mass) * dt;
    ac.vel[2] += (fz / AIRCRAFT_SPECS.mass) * dt;

    const newSpd = clamp(vec3Len(ac.vel), 12, AIRCRAFT_SPECS.maxSpeed);
    const targetVel = vec3Scale(b.forward, newSpd);
    const alignBlend = 1 - Math.exp(-alignRate * dt * (ac.stallWarning ? 0.35 : 0.85));
    ac.vel[0] += (targetVel[0] - ac.vel[0]) * alignBlend;
    ac.vel[1] += (targetVel[1] - ac.vel[1]) * alignBlend * 0.55; // Keep vertical glide/energy realistic!
    ac.vel[2] += (targetVel[2] - ac.vel[2]) * alignBlend;

    ac.pos = vec3Add(ac.pos, vec3Scale(ac.vel, dt));

    // Compute realistic vertical G-load
    const rawG = liftForce / (AIRCRAFT_SPECS.mass * GRAVITY);
    ac.gLoad = damp(ac.gLoad, clamp(rawG, -2.5, 9.5), 8.0, dt);

    // High-G structural stress & stall buffet shake
    if (ac.gLoad > 7.8) {
      ac.hull = Math.max(5, ac.hull - (ac.gLoad - 7.8) * 3.5 * dt);
      ac.shake = Math.max(ac.shake, 0.35);
    } else if (ac.stallWarning) {
      ac.shake = damp(ac.shake, 0.28, 8, dt);
    } else if (abEngaged) {
      ac.shake = damp(ac.shake, 0.12, 8, dt);
    } else {
      ac.shake = damp(ac.shake, 0.0, 8, dt);
    }

    // --- Collision & Landing Contact Resolution ---
    const hitSurf = sampleLandingSurface(ac.pos[0], ac.pos[2], ac.pos[1]);
    const contactY = hitSurf.height + clearance;
    if (ac.pos[1] <= contactY) {
      const sinkMps = Math.max(0, -ac.vel[1]);
      const sinkFpm = Math.round(sinkMps * MPS_TO_FPM);
      const hitEuler = eulerFromQuat(ac.quat);
      const bankDeg = Math.abs(hitEuler.roll) * (180 / Math.PI);
      const pitchDeg = hitEuler.pitch * (180 / Math.PI);

      if (hitSurf.kind === 'water') {
        ac.pos[1] = 0.6;
        ac.crashed = true;
        ac.crashReason = `OCEAN DITCH AT ${Math.round(speed * MPS_TO_KNOTS)} KT (-${sinkFpm} FPM)`;
        ac.hull = 0;
        ac.damageFlash = 1.0;
        ac.shake = 1.0;
        events.crashed = ac.crashReason;
      } else if (hitSurf.kind === 'structure') {
        ac.crashed = true;
        ac.crashReason = `COLLISION WITH ${hitSurf.name}`;
        ac.hull = 0;
        ac.damageFlash = 1.0;
        ac.shake = 1.0;
        events.crashed = ac.crashReason;
      } else if (hitSurf.kind === 'terrain') {
        ac.pos[1] = hitSurf.height + 0.8;
        ac.crashed = true;
        ac.crashReason = `TERRAIN IMPACT ON ARCHIPELAGO RIDGE (-${sinkFpm} FPM)`;
        ac.hull = 0;
        ac.damageFlash = 1.0;
        ac.shake = 1.0;
        events.crashed = ac.crashReason;
      } else {
        // Carrier Deck or Island Runway Touchdown!
        const gearMissing = ac.gearDeploy < 0.72;
        const badAttitude = bankDeg > 26 || pitchDeg < -14;
        const fatalSink = sinkMps > AIRCRAFT_SPECS.maxSafeSinkMps;

        if (gearMissing) {
          ac.pos[1] = hitSurf.height + 0.85;
          ac.crashed = true;
          ac.crashReason = `GEAR-UP BELLY IMPACT ON ${hitSurf.name} (PRESS G FOR GEAR)`;
          ac.hull = 0;
          ac.damageFlash = 1.0;
          ac.shake = 1.0;
          events.crashed = ac.crashReason;
        } else if (fatalSink || badAttitude) {
          ac.pos[1] = contactY;
          ac.crashed = true;
          ac.crashReason = badAttitude
            ? `UNSTABLE TOUCHDOWN ON ${hitSurf.name} (BANK ${Math.round(bankDeg)}°)`
            : `EXCESSIVE SINK RATE ON ${hitSurf.name} (-${sinkFpm} FPM)`;
          ac.hull = 0;
          ac.damageFlash = 1.0;
          ac.shake = 1.0;
          events.crashed = ac.crashReason;
        } else {
          // Successful Touchdown!
          ac.pos[1] = contactY;
          ac.onGround = true;
          ac.vel[1] = 0;
          ac.surfaceKind = hitSurf.kind;
          ac.surfaceName = hitSurf.name;
          ac.touchdownFxTimer = 1.8;

          let grade = 'FIRM';
          let bonus = 250;
          let dmg = 0;
          if (sinkMps <= AIRCRAFT_SPECS.greasedLandingSinkMps && bankDeg < 8) {
            grade = 'BUTTER';
            bonus = 500;
          } else if (sinkMps <= AIRCRAFT_SPECS.hardLandingSinkMps && bankDeg < 14) {
            grade = 'GREASED';
            bonus = 350;
          } else if (sinkMps > 2.8) {
            grade = 'HARD';
            bonus = 100;
            dmg = 18;
            ac.damageFlash = 0.65;
            ac.shake = 0.55;
          } else {
            dmg = 4;
          }
          ac.hull = Math.max(10, ac.hull - dmg);

          // Carrier Arresting Wire Catch!
          let wire = 0;
          if (hitSurf.kind === 'carrier' && hitSurf.arrestorZone) {
            wire = clamp(Math.floor(Math.random() * 2) + 2, 1, 4); // Wire #2 or #3 sweet spot
            ac.arrestorWire = wire;
            events.arrestorCaught = wire;
          }

          // Level wings cleanly on deck
          ac.quat = quatFromHeadingPitchRoll(hitEuler.heading, 0.015, 0);
          const td = {
            grade,
            bonus,
            sinkFpm,
            speedKt: Math.round(speed * MPS_TO_KNOTS),
            surface: hitSurf.name,
            surfaceKind: hitSurf.kind,
            wire,
            time: elapsedTime,
          };
          ac.lastTouchdown = td;
          events.touchdown = td;
        }
      }
    }
  }

  // Soft world boundary gentle turn-back notice (keeps pilot inside scenic archipelago)
  const distOrigin = Math.hypot(ac.pos[0], ac.pos[2]);
  if (distOrigin > 3200) {
    const pull = (distOrigin - 3200) * 0.012;
    ac.vel[0] -= (ac.pos[0] / distOrigin) * pull * dt;
    ac.vel[2] -= (ac.pos[2] / distOrigin) * pull * dt;
  }

  // Sync derived HUD telemetry
  const finalEuler = eulerFromQuat(ac.quat);
  ac.headingRad = finalEuler.heading;
  ac.pitchRad = finalEuler.pitch;
  ac.rollRad = finalEuler.roll;
  ac.speed = vec3Len(ac.vel);
  ac.iasKnots = ac.speed * MPS_TO_KNOTS;
  ac.altitudeM = ac.pos[1];
  ac.vsiMps = ac.vel[1];
  const latestSurf = sampleLandingSurface(ac.pos[0], ac.pos[2], ac.pos[1]);
  ac.aglM = Math.max(0, ac.pos[1] - latestSurf.height);
  ac.pullUpWarning = !ac.onGround && ac.aglM < 34 && ac.vsiMps < -6.5 && !ac.gearDown;

  return events;
}
