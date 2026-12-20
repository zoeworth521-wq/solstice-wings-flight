// Solstice Wings — unified Keyboard + Mouse flight yoke input controller.

import { clamp } from './math.js';

export function createFlightInput(canvas) {
  const keys = new Set();
  const actions = [];

  let mouseYokeEnabled = false;
  let mouseDragging = false;
  let mouseNormX = 0; // -1..1 roll
  let mouseNormY = 0; // -1..1 pitch
  let wheelThrottleImpulse = 0;
  let invertPitch = false;

  const preventKeys = new Set([
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space',
  ]);

  function onKeyDown(e) {
    if (preventKeys.has(e.code)) e.preventDefault();
    if (!e.repeat) {
      if (e.code === 'KeyV' || e.code === 'KeyC') actions.push({ type: 'camera' });
      else if (e.code === 'KeyG') actions.push({ type: 'gear' });
      else if (e.code === 'KeyF') actions.push({ type: 'flaps' });
      else if (e.code === 'KeyP' || e.code === 'Escape') actions.push({ type: 'pause' });
      else if (e.code === 'KeyM') actions.push({ type: 'menu' });
      else if (e.code === 'KeyR') actions.push({ type: 'restart' });
      else if (e.code === 'KeyU') actions.push({ type: 'mute' });
      else if (e.code === 'KeyT') actions.push({ type: 'autopilot' });
      else if (e.code === 'KeyI') invertPitch = !invertPitch;
      else if (e.code === 'KeyX') {
        mouseYokeEnabled = !mouseYokeEnabled;
        if (!mouseYokeEnabled) { mouseNormX = 0; mouseNormY = 0; }
      } else if (e.code === 'Digit1') actions.push({ type: 'mission', index: 0 });
      else if (e.code === 'Digit2') actions.push({ type: 'mission', index: 1 });
      else if (e.code === 'Digit3') actions.push({ type: 'mission', index: 2 });
      else if (e.code === 'Enter') actions.push({ type: 'start' });
    }
    keys.add(e.code);
  }

  function onKeyUp(e) {
    keys.delete(e.code);
  }

  function updatePointer(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const scale = Math.min(rect.width, rect.height) * 0.38;
    const nx = clamp((clientX - cx) / Math.max(80, scale), -1, 1);
    const ny = clamp((clientY - cy) / Math.max(80, scale), -1, 1);
    // Small deadzone in screen center for rock-steady level flight
    mouseNormX = Math.abs(nx) < 0.06 ? 0 : nx;
    mouseNormY = Math.abs(ny) < 0.06 ? 0 : ny;
  }

  function onPointerDown(e) {
    actions.push({ type: 'pointerClick', x: e.clientX, y: e.clientY });
    if (e.button === 0) {
      mouseDragging = true;
      updatePointer(e.clientX, e.clientY);
    }
  }

  function onPointerMove(e) {
    if (mouseDragging || mouseYokeEnabled) {
      updatePointer(e.clientX, e.clientY);
    }
  }

  function onPointerUp() {
    mouseDragging = false;
    if (!mouseYokeEnabled) {
      mouseNormX = 0;
      mouseNormY = 0;
    }
  }

  function onWheel(e) {
    e.preventDefault();
    wheelThrottleImpulse += e.deltaY < 0 ? 0.08 : -0.08;
  }

  window.addEventListener('keydown', onKeyDown, { passive: false });
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  function sampleControls() {
    // Standard flight sim pitch: S / ArrowDown pulls stick back (nose UP +1), W / ArrowUp pushes nose DOWN (-1)
    let pitch = 0;
    if (keys.has('KeyS') || keys.has('ArrowDown')) pitch += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) pitch -= 1;

    let roll = 0;
    if (keys.has('KeyD') || keys.has('ArrowRight')) roll += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) roll -= 1;

    let yaw = 0;
    if (keys.has('KeyE')) yaw += 1;
    if (keys.has('KeyQ')) yaw -= 1;

    let throttleDelta = 0;
    if (keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('Equal')) throttleDelta += 1;
    if (keys.has('ControlLeft') || keys.has('ControlRight') || keys.has('Minus')) throttleDelta -= 1;

    if (wheelThrottleImpulse !== 0) {
      throttleDelta += wheelThrottleImpulse * 12;
      wheelThrottleImpulse = 0;
    }

    if (mouseDragging || mouseYokeEnabled) {
      if (roll === 0) roll = mouseNormX;
      if (pitch === 0) pitch = mouseNormY;
    }

    if (invertPitch) pitch = -pitch;

    return {
      pitch: clamp(pitch, -1, 1),
      roll: clamp(roll, -1, 1),
      yaw: clamp(yaw, -1, 1),
      throttleDelta,
      boost: keys.has('Space'),
      airbrake: keys.has('KeyB'),
      mouseActive: mouseDragging || mouseYokeEnabled,
      mouseX: mouseNormX,
      mouseY: mouseNormY,
    };
  }

  function consumeActions() {
    if (actions.length === 0) return [];
    return actions.splice(0, actions.length);
  }

  return {
    sampleControls,
    consumeActions,
    get mouseYokeEnabled() { return mouseYokeEnabled; },
    setMouseYoke(v) { mouseYokeEnabled = Boolean(v); if (!v) { mouseNormX = 0; mouseNormY = 0; } },
  };
}
