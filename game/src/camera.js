// Solstice Wings — smooth spring-damped Chase, 3D Cockpit, and Cinematic Orbit camera rig.

import { CAMERA_MODES } from './config.js';
import { basisFromQuat, clamp, damp, mat4LookAt, mat4Perspective, vec3Add, vec3Lerp, vec3Scale } from './math.js';

export function createCameraRig() {
  let mode = CAMERA_MODES.CHASE;
  let eye = [0, 134, 405];
  let target = [0, 128, 360];
  let camUp = [0, 1, 0];
  let fovDeg = 60;
  let orbitAngle = 0.55;
  let initialized = false;

  function setMode(nextMode) {
    mode = nextMode;
  }

  function cycleMode() {
    if (mode === CAMERA_MODES.CHASE) mode = CAMERA_MODES.COCKPIT;
    else if (mode === CAMERA_MODES.COCKPIT) mode = CAMERA_MODES.ORBIT;
    else mode = CAMERA_MODES.CHASE;
    return mode;
  }

  function snapTo(ac) {
    const b = basisFromQuat(ac.quat);
    if (mode === CAMERA_MODES.COCKPIT) {
      eye = vec3Add(ac.pos, vec3Add(vec3Scale(b.up, 1.00), vec3Scale(b.forward, 1.44)));
      target = vec3Add(eye, vec3Add(vec3Scale(b.forward, 95), vec3Scale(b.up, -4.6)));
      camUp = [...b.up];
      fovDeg = 64;
    } else if (mode === CAMERA_MODES.ORBIT) {
      const dist = 21;
      eye = [
        ac.pos[0] + Math.sin(orbitAngle) * dist,
        ac.pos[1] + 5.5,
        ac.pos[2] + Math.cos(orbitAngle) * dist,
      ];
      target = [...ac.pos];
      camUp = [0, 1, 0];
      fovDeg = 56;
    } else {
      const back = 15.2;
      const lift = 5.1;
      eye = vec3Add(ac.pos, vec3Add(vec3Scale(b.forward, -back), vec3Scale(b.up, lift)));
      target = vec3Add(ac.pos, vec3Add(vec3Scale(b.forward, 34), vec3Scale(b.up, 0.4)));
      camUp = vec3Lerp([0, 1, 0], b.up, 0.35);
      fovDeg = 60;
    }
    initialized = true;
  }

  function update(ac, dt, aspect, elapsed) {
    if (!initialized) snapTo(ac);
    const b = basisFromQuat(ac.quat);

    // Subtle organic cockpit / engine micro-vibration
    const shakeMag = ac.shake * 0.16;
    const jx = shakeMag * Math.sin(elapsed * 43.1);
    const jy = shakeMag * Math.cos(elapsed * 51.7);

    if (mode === CAMERA_MODES.COCKPIT) {
      // Locked tightly to pilot head inside 3D cockpit with full unclipped view of lit gauges + horizon
      const gDip = clamp((ac.gLoad - 1.0) * 0.015, -0.03, 0.05);
      const localEye = vec3Add(
        vec3Scale(b.forward, 1.44),
        vec3Add(vec3Scale(b.up, 1.00 - gDip), vec3Scale(b.right, jx * 0.2)),
      );
      eye = vec3Add(ac.pos, localEye);
      target = vec3Add(eye, vec3Add(vec3Scale(b.forward, 95), vec3Scale(b.up, -4.6 + jy * 0.5)));
      camUp = [...b.up];
      fovDeg = damp(fovDeg, ac.afterburner ? 67 : 63, 6, dt);
    } else if (mode === CAMERA_MODES.ORBIT) {
      orbitAngle += dt * 0.32;
      const dist = 22;
      const desiredEye = [
        ac.pos[0] + Math.sin(orbitAngle) * dist,
        Math.max(4, ac.pos[1] + 5.2),
        ac.pos[2] + Math.cos(orbitAngle) * dist,
      ];
      eye = vec3Lerp(eye, desiredEye, 1 - Math.exp(-5 * dt));
      target = vec3Lerp(target, vec3Add(ac.pos, vec3Scale(b.forward, 6)), 1 - Math.exp(-8 * dt));
      camUp = vec3Lerp(camUp, [0, 1, 0], 1 - Math.exp(-8 * dt));
      fovDeg = damp(fovDeg, 56, 6, dt);
    } else {
      // Smooth spring-damped Chase Camera angled slightly above to showcase sculpted wings & archipelago
      const speedExtra = clamp((ac.speed - 70) / 90, 0, 1) * 2.4;
      const backDist = 14.8 + speedExtra + (ac.afterburner ? 1.6 : 0);
      const liftDist = 5.1 - clamp(ac.pitchRad * 1.2, -1.0, 1.0);
      const desiredEye = vec3Add(
        ac.pos,
        vec3Add(vec3Scale(b.forward, -backDist), vec3Scale(b.up, liftDist)),
      );
      desiredEye[1] = Math.max(3.2, desiredEye[1]);
      desiredEye[0] += jx;
      desiredEye[1] += jy;

      const desiredTarget = vec3Add(
        ac.pos,
        vec3Add(vec3Scale(b.forward, 36), vec3Scale(b.up, 0.3)),
      );
      // Partial horizon leveling keeps bank intuitive while feeling dynamic
      const desiredUp = vec3Lerp([0, 1, 0], b.up, 0.38);

      const follow = 1 - Math.exp(-8.5 * dt);
      const aim = 1 - Math.exp(-12.5 * dt);
      eye = vec3Lerp(eye, desiredEye, follow);
      target = vec3Lerp(target, desiredTarget, aim);
      camUp = vec3Lerp(camUp, desiredUp, 1 - Math.exp(-7 * dt));

      const targetFov = 58 + clamp((ac.speed - 65) / 95, 0, 1) * 10 + (ac.afterburner ? 4 : 0);
      fovDeg = damp(fovDeg, targetFov, 5, dt);
    }

    const view = mat4LookAt(eye, target, camUp);
    const near = mode === CAMERA_MODES.COCKPIT ? 0.14 : 0.6;
    const proj = mat4Perspective((fovDeg * Math.PI) / 180, aspect, near, 9500);
    return { mode, eye, target, up: camUp, view, proj, fovDeg };
  }

  return {
    get mode() { return mode; },
    setMode,
    cycleMode,
    snapTo,
    update,
  };
}
