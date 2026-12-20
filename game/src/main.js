// Solstice Wings — main application entry, fixed-timestep simulation loop,
// autopilot flyover for mission briefing, and event coordination across physics, HUD, audio, and WebGL2.

import { createFlightAudioEngine } from './audio.js';
import { createCameraRig } from './camera.js';
import { CAMERA_MODES, CARRIER, FIXED_DT, MAX_FRAME_DT } from './config.js';
import { createAircraftState, stepFlightPhysics } from './flightModel.js';
import { createHudRenderer } from './hud.js';
import { createFlightInput } from './input.js';
import { clamp, wrapAnglePi } from './math.js';
import { createMissionDirector } from './missions.js';
import { createSceneRenderer } from './renderer.js';
import { sampleTerrainHeight } from './terrain.js';

const glCanvas = document.getElementById('gl');
const hudCanvas = document.getElementById('hud');
const statusEl = document.getElementById('status');

const params = new URLSearchParams(window.location.search);
const initialMission = Number.parseInt(params.get('mission') ?? '0', 10) || 0;
const autoPlay = params.get('play') === '1';
const initialView = (params.get('view') ?? '').toUpperCase();

const renderer = createSceneRenderer(glCanvas);
const hud = createHudRenderer(hudCanvas);
const input = createFlightInput(hudCanvas);
const audio = createFlightAudioEngine();
const camera = createCameraRig();
const missions = createMissionDirector(initialMission);

let screenMode = autoPlay ? 'PLAYING' : 'BRIEFING';
let autopilotOn = false;
let aircraft = createAircraftState(missions.state.def);
let elapsed = 0;
let accumulator = 0;
let lastNow = performance.now();

if (initialView === CAMERA_MODES.COCKPIT || initialView === CAMERA_MODES.ORBIT || initialView === CAMERA_MODES.CHASE) {
  camera.setMode(initialView);
}
camera.snapTo(aircraft);

function announce(msg) {
  statusEl.textContent = msg;
}

function startMission(index = missions.state.index, enterPlay = true) {
  missions.selectMission(index);
  autopilotOn = false;
  aircraft = createAircraftState(missions.state.def);
  renderer.clearEffects();
  camera.snapTo(aircraft);
  screenMode = enterPlay ? 'PLAYING' : 'BRIEFING';
  if (enterPlay) {
    missions.showBanner(
      `${missions.state.def.code} — ${missions.state.def.title.toUpperCase()}`,
      missions.state.def.subtitle,
      '#66f7ff',
      2.4,
    );
    announce(`Started ${missions.state.def.title}.`);
  }
}

// Tactical Flight Director Autopilot: tracks active aerial gates or glideslope approach onto CVN-14 / RWY 36.
function computeFlightDirectorAutopilot(ac, waypoint) {
  const target = waypoint ? waypoint.pos : [CARRIER.cx, 125, CARRIER.cz];
  const dx = target[0] - ac.pos[0];
  const dz = target[2] - ac.pos[2];
  const horizDist = Math.hypot(dx, dz);

  // Final landing approach profile onto Carrier or Runway
  if (waypoint && (waypoint.kind === 'carrier' || waypoint.kind === 'runway')) {
    const deckH = waypoint.kind === 'carrier' ? CARRIER.deckY : 18.0;
    const desiredHeading = Math.atan2(dx, -dz);
    const hdgErr = wrapAnglePi(desiredHeading - ac.headingRad);
    const desiredBank = clamp(hdgErr * 1.45, -0.32, 0.32);
    const roll = clamp((desiredBank - ac.rollRad) * 2.4, -0.8, 0.8);

    if (horizDist < 780 && !ac.gearDown) ac.gearDown = true;
    if (horizDist < 720 && ac.flaps < 2) ac.flaps = 2;

    const glideAlt = deckH + clamp((horizDist - 30) * 0.072, 1.8, 130);
    const flare = horizDist < 175 && ac.aglM < 18;
    const altErr = glideAlt - ac.pos[1];
    const desiredPitch = flare ? 0.065 : clamp(altErr * 0.011, -0.11, 0.14);
    const pitch = clamp((desiredPitch - ac.pitchRad) * 3.0, -0.75, 0.75);
    const targetSpeed = horizDist < 220 ? 50 : horizDist < 650 ? 60 : 78;
    const throttleDelta = ac.onGround ? -1.8 : ac.speed < targetSpeed ? 0.65 : -0.75;
    return {
      pitch,
      roll,
      yaw: clamp(hdgErr * 0.8, -0.4, 0.4),
      throttleDelta,
      boost: false,
      airbrake: ac.onGround || ac.speed > targetSpeed + 9,
      mouseActive: false,
      mouseX: 0,
      mouseY: 0,
    };
  }

  // Ring-tracking navigation with crisp coordinated banks & terrain-following clearance
  const desiredHeading = Math.atan2(dx, -dz);
  const hdgErr = wrapAnglePi(desiredHeading - ac.headingRad);
  const desiredBank = clamp(hdgErr * 1.75, -0.78, 0.78);
  const roll = clamp((desiredBank - ac.rollRad) * 2.5, -0.95, 0.95);
  const lookAheadX = ac.pos[0] + Math.sin(ac.headingRad) * 180;
  const lookAheadZ = ac.pos[2] - Math.cos(ac.headingRad) * 180;
  const minSafeAlt = Math.max(sampleTerrainHeight(ac.pos[0], ac.pos[2]), sampleTerrainHeight(lookAheadX, lookAheadZ)) + 48;
  const targetAlt = Math.max(target[1], horizDist > 260 ? minSafeAlt : target[1]);
  const altErr = targetAlt - ac.pos[1];
  const desiredPitch = clamp(altErr * 0.013, -0.25, 0.28);
  const turnLiftComp = Math.abs(ac.rollRad) > 0.35 ? 0.12 : 0;
  const pitch = clamp((desiredPitch - ac.pitchRad) * 2.8 + turnLiftComp, -0.85, 0.85);
  const targetSpeed = ac.onGround ? 92 : Math.abs(hdgErr) > 0.65 ? 78 : 96;
  const throttleDelta = ac.speed < targetSpeed ? 0.7 : -0.45;
  return {
    pitch: ac.onGround && ac.speed > 44 ? 0.55 : pitch,
    roll: ac.onGround ? 0 : roll,
    yaw: ac.onGround ? clamp(hdgErr * 1.2, -0.6, 0.6) : clamp(hdgErr * 0.45, -0.35, 0.35),
    throttleDelta,
    boost: !ac.onGround && horizDist > 420 && Math.abs(hdgErr) < 0.35 && ac.fuel > 38 && ac.speed < 104,
    airbrake: !ac.onGround && Math.abs(hdgErr) > 0.85 && ac.speed > 86,
    mouseActive: false,
    mouseX: 0,
    mouseY: 0,
  };
}

function handleAction(action) {
  audio.ensureStarted();
  switch (action.type) {
    case 'start':
      if (screenMode === 'BRIEFING') startMission(missions.state.index, true);
      else if (screenMode === 'PAUSED') screenMode = 'PLAYING';
      break;
    case 'selectAndStart':
      startMission(action.index, true);
      break;
    case 'mission':
      startMission(action.index, screenMode === 'PLAYING');
      break;
    case 'camera': {
      const next = camera.cycleMode();
      camera.snapTo(aircraft);
      announce(`Camera switched to ${next} view.`);
      break;
    }
    case 'gear':
      if (screenMode === 'PLAYING' && !aircraft.crashed) {
        aircraft.gearDown = !aircraft.gearDown;
        audio.playGearToggle();
        missions.showBanner(
          aircraft.gearDown ? 'LANDING GEAR DEPLOYED' : 'LANDING GEAR RETRACTED',
          aircraft.gearDown ? 'Cleared for Runway 36 or CVN-14 carrier touchdown' : 'Airframe clean for high-speed cruise',
          aircraft.gearDown ? '#5effa8' : '#7ae8ff',
          1.8,
        );
      }
      break;
    case 'flaps':
      if (screenMode === 'PLAYING' && !aircraft.crashed) {
        aircraft.flaps = (aircraft.flaps + 1) % 3;
        audio.playGearToggle();
        missions.showBanner(
          `FLAPS POSITION ${aircraft.flaps} (${aircraft.flaps * 15}°)`,
          aircraft.flaps > 0 ? 'Increased low-speed lift for carrier/runway approach' : 'Clean wing configuration',
          '#66e8ff',
          1.6,
        );
      }
      break;
    case 'pause':
      if (screenMode === 'PLAYING') screenMode = 'PAUSED';
      else if (screenMode === 'PAUSED') screenMode = 'PLAYING';
      break;
    case 'menu':
      screenMode = screenMode === 'BRIEFING' ? 'PLAYING' : 'BRIEFING';
      break;
    case 'restart':
      startMission(missions.state.index, true);
      break;
    case 'mute':
      audio.toggleMute();
      break;
    case 'autopilot':
      if (screenMode === 'PLAYING' && !aircraft.crashed) {
        autopilotOn = !autopilotOn;
        missions.showBanner(
          autopilotOn ? 'FLIGHT DIRECTOR AUTOPILOT ENGAGED' : 'MANUAL STICK CONTROL RESTORED',
          autopilotOn ? 'Tracking active mission waypoint & glideslope [T to disengage]' : 'Pilot has full flight control authority',
          autopilotOn ? '#5ef7d4' : '#ffd666',
          1.8,
        );
      }
      break;
    case 'pointerClick': {
      const hit = hud.hitTest(action.x, action.y);
      if (hit) handleAction(hit);
      break;
    }
    default:
      break;
  }
}

function stepSimulation(dt) {
  elapsed += dt;
  const waypoint = missions.getActiveWaypoint();
  let ctrl = input.sampleControls();

  if (screenMode === 'BRIEFING') {
    ctrl = computeFlightDirectorAutopilot(aircraft, waypoint);
    // Keep briefing aircraft safely airborne on scenic loop
    aircraft.fuel = 100;
    aircraft.hull = 100;
    if (aircraft.onGround) {
      aircraft.pos[1] = 126;
      aircraft.onGround = false;
      aircraft.vel = [0, 0, -90];
    }
    stepFlightPhysics(aircraft, ctrl, dt, elapsed);
    renderer.stepEffects(aircraft, dt);
    audio.update(aircraft, false, dt);
    return ctrl;
  }

  if (screenMode === 'PLAYING') {
    // Disengage autopilot automatically if pilot moves stick manually
    if (autopilotOn && (Math.abs(ctrl.pitch) > 0.1 || Math.abs(ctrl.roll) > 0.1)) {
      autopilotOn = false;
    }
    if (autopilotOn && !aircraft.crashed) {
      ctrl = computeFlightDirectorAutopilot(aircraft, waypoint);
    }
    const physicsEvents = stepFlightPhysics(aircraft, ctrl, dt, elapsed);
    const missionEvents = missions.update(aircraft, physicsEvents, dt);
    renderer.stepEffects(aircraft, dt);
    audio.update(aircraft, true, dt);

    if (missionEvents.ringPassed) audio.playRingPass(missions.state.combo);
    if (physicsEvents.touchdown) audio.playTouchdown(physicsEvents.touchdown.wire);
    if (physicsEvents.crashed) audio.playCrash();
  } else {
    audio.update(aircraft, false, dt);
  }
  return ctrl;
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - lastNow) / 1000, MAX_FRAME_DT);
  lastNow = now;

  for (const act of input.consumeActions()) {
    handleAction(act);
  }

  let latestCtrl = input.sampleControls();
  if (screenMode !== 'PAUSED') {
    accumulator += dt;
    while (accumulator >= FIXED_DT) {
      latestCtrl = stepSimulation(FIXED_DT);
      accumulator -= FIXED_DT;
    }
  }

  const aspect = (glCanvas.clientWidth || window.innerWidth) / Math.max(1, glCanvas.clientHeight || window.innerHeight);
  const cam = camera.update(aircraft, Math.max(dt, 0.001), aspect, elapsed);
  const waypoint = missions.getActiveWaypoint();
  const viewProj = renderer.render(aircraft, missions.state, waypoint, cam, elapsed);

  hud.draw({
    ac: aircraft,
    mission: missions.state,
    waypoint,
    cam,
    viewProj,
    screenMode,
    muted: audio.muted,
    ctrl: latestCtrl,
  });
}

// Pause safely when browser tab is hidden
document.addEventListener('visibilitychange', () => {
  if (document.hidden && screenMode === 'PLAYING') {
    screenMode = 'PAUSED';
  }
});

// Expose read-only telemetry & standard flight commands for interactive testing/verification
window.__solstice = {
  getState: () => ({
    screenMode,
    cameraMode: camera.mode,
    aircraft: {
      pos: [...aircraft.pos],
      iasKnots: Math.round(aircraft.iasKnots),
      altitudeM: Math.round(aircraft.altitudeM),
      aglM: Math.round(aircraft.aglM),
      headingDeg: Math.round((aircraft.headingRad * 180) / Math.PI),
      pitchDeg: Math.round((aircraft.pitchRad * 180) / Math.PI),
      rollDeg: Math.round((aircraft.rollRad * 180) / Math.PI),
      throttle: Number(aircraft.throttle.toFixed(2)),
      fuel: Math.round(aircraft.fuel),
      hull: Math.round(aircraft.hull),
      gearDown: aircraft.gearDown,
      flaps: aircraft.flaps,
      onGround: aircraft.onGround,
      surfaceKind: aircraft.surfaceKind,
      crashed: aircraft.crashed,
      crashReason: aircraft.crashReason,
      lastTouchdown: aircraft.lastTouchdown,
    },
    mission: {
      id: missions.state.def.id,
      ringsCleared: missions.state.ringsCleared,
      totalRings: missions.state.totalRings,
      combo: missions.state.combo,
      score: missions.state.score,
      completed: missions.state.completed,
      waypoint: missions.getActiveWaypoint(),
    },
  }),
  action: (act) => handleAction(act),
  setCamera: (mode) => { camera.setMode(mode); camera.snapTo(aircraft); },
  setAutopilot: (on) => { autopilotOn = Boolean(on); },
  stepFrames: (n, ctrlOverride = null) => {
    for (let i = 0; i < n; i++) {
      elapsed += FIXED_DT;
      const wp = missions.getActiveWaypoint();
      const ctrl = ctrlOverride ?? (autopilotOn ? computeFlightDirectorAutopilot(aircraft, wp) : input.sampleControls());
      const pe = stepFlightPhysics(aircraft, ctrl, FIXED_DT, elapsed);
      missions.update(aircraft, pe, FIXED_DT);
      renderer.stepEffects(aircraft, FIXED_DT);
    }
    camera.snapTo(aircraft);
    return window.__solstice.getState();
  },
};

announce('Solstice Wings loaded. Press Enter or click Launch Sortie to fly.');
requestAnimationFrame(frame);
