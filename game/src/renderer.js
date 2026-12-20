// Solstice Wings — WebGL2 3D scene renderer: atmospheric sunset sky, Gerstner ocean,
// archipelago terrain & landmarks, CVN-14 carrier, articulated SX-7 Kestrel jet, glowing
// target rings, volumetric clouds, wingtip contrails, smoke particles, and 3D lit cockpit.

import { buildKestrelAircraftParts } from './aircraft.js';
import { buildCockpitPanelQuad, buildCockpitShellMesh, createCockpitAvionicsRenderer } from './cockpit.js';
import { CAMERA_MODES, CARRIER, ISLANDS, SUN_DIR } from './config.js';
import { MeshBuilder } from './geometry.js';
import {
  basisFromQuat,
  clamp,
  mat4FromPosQuatScale,
  mat4Identity,
  mat4Invert,
  mat4Mul,
  mat4TranslateRotateY,
  quatFromAxisAngle,
  vec3Add,
  vec3Scale,
} from './math.js';
import {
  ADDITIVE_FRAG,
  ADDITIVE_VERT,
  CLOUD_FRAG,
  CLOUD_VERT,
  COCKPIT_PANEL_FRAG,
  COCKPIT_PANEL_VERT,
  OCEAN_FRAG,
  OCEAN_VERT,
  SKY_FRAG,
  SKY_VERT,
  WORLD_FRAG,
  WORLD_VERT,
} from './shaders.js';
import { buildArchipelagoTerrainMesh, buildCarrierMesh, buildLandmarksMesh } from './terrain.js';

function compileShader(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`Shader compile error: ${info}`);
  }
  return sh;
}

function createProgram(gl, vertSrc, fragSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog);
    throw new Error(`Program link error: ${info}`);
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  return prog;
}

function uploadStandardMesh(gl, data) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, data.vertices, gl.STATIC_DRAW);

  const stride = 10 * 4;
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 24);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 36);

  const ibo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  return {
    vao,
    indexCount: data.indexCount,
    indexType: data.useUint32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
  };
}

function buildCloudBank() {
  // 58 multi-puff sunset cloud clusters floating gracefully across the archipelago sky
  const mb = new MeshBuilder();
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let c = 0; c < 58; c++) {
    const angle = (c / 58) * Math.PI * 2 + rand() * 0.4;
    const dist = 420 + rand() * 2550;
    const cx = Math.cos(angle) * dist;
    const cz = Math.sin(angle) * dist - 420;
    const cy = 245 + rand() * 340;
    const baseScale = 0.85 + rand() * 1.45;
    const puffs = 4 + Math.floor(rand() * 3);
    for (let p = 0; p < puffs; p++) {
      const ox = (rand() - 0.5) * 145 * baseScale;
      const oy = (rand() - 0.35) * 32 * baseScale;
      const oz = (rand() - 0.5) * 105 * baseScale;
      const rx = (42 + rand() * 44) * baseScale;
      const ry = (20 + rand() * 19) * baseScale;
      const rz = (36 + rand() * 38) * baseScale;
      mb.addSphere(cx + ox, cy + oy, cz + oz, rx, ry, rz, 6, 9, [1, 1, 1], 0.0);
    }
  }
  return mb.build();
}

function buildTargetRingMesh() {
  const mb = new MeshBuilder();
  // Rich golden-cyan banded outer race hoop with 3D cylindrical depth
  mb.addTorus(1.0, 0.062, 40, 12, (u, v) => {
    const stripe = Math.sin(u * 12) * 0.5 + 0.5;
    const rim = Math.cos(v) * 0.25 + 0.75;
    return [
      (0.12 + stripe * 0.88) * rim,
      (0.86 - stripe * 0.14) * rim,
      (0.98 - stripe * 0.80) * rim,
    ];
  }, 0.92);
  // 4 cardinal accent chevrons pointing inward around the ring
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    mb.addBox(ca * 0.89, sa * 0.89, 0, k % 2 === 0 ? 0.16 : 0.065, k % 2 === 0 ? 0.065 : 0.16, 0.16, [1.0, 0.78, 0.18], 1.0);
  }
  return mb.build();
}

function buildBeaconBeamMesh() {
  const mb = new MeshBuilder();
  mb.addCylinderY(0, 0, 1.0, 0, 1.0, 0.25, 10, [0.45, 0.95, 1.0], 0.35, false, false);
  return mb.build();
}

function buildParticleMesh() {
  const mb = new MeshBuilder();
  mb.addSphere(0, 0, 0, 1, 1, 1, 5, 7, [1, 1, 1], 0.68);
  return mb.build();
}

export function createSceneRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
  if (!gl) {
    throw new Error('WebGL2 is required to render Solstice Wings.');
  }

  // Compile all 6 specialized shader programs
  const skyProg = createProgram(gl, SKY_VERT, SKY_FRAG);
  const oceanProg = createProgram(gl, OCEAN_VERT, OCEAN_FRAG);
  const worldProg = createProgram(gl, WORLD_VERT, WORLD_FRAG);
  const cloudProg = createProgram(gl, CLOUD_VERT, CLOUD_FRAG);
  const addProg = createProgram(gl, ADDITIVE_VERT, ADDITIVE_FRAG);
  const panelProg = createProgram(gl, COCKPIT_PANEL_VERT, COCKPIT_PANEL_FRAG);

  // Fullscreen triangle VAO for Sky Dome
  const skyVao = gl.createVertexArray();
  gl.bindVertexArray(skyVao);
  const skyBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  // High-resolution ocean mesh grid stretching 9000m in every direction
  const oceanVao = gl.createVertexArray();
  gl.bindVertexArray(oceanVao);
  const oceanRes = 72;
  const oceanHalf = 8500;
  const oceanVerts = [];
  const oceanIdx = [];
  for (let z = 0; z <= oceanRes; z++) {
    const vz = -oceanHalf + (z / oceanRes) * oceanHalf * 2;
    for (let x = 0; x <= oceanRes; x++) {
      const vx = -oceanHalf + (x / oceanRes) * oceanHalf * 2;
      oceanVerts.push(vx, vz);
    }
  }
  const oRow = oceanRes + 1;
  for (let z = 0; z < oceanRes; z++) {
    for (let x = 0; x < oceanRes; x++) {
      const i00 = z * oRow + x;
      oceanIdx.push(i00, i00 + oRow, i00 + 1, i00 + 1, i00 + oRow, i00 + oRow + 1);
    }
  }
  const oceanVbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, oceanVbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(oceanVerts), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const oceanIbo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, oceanIbo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(oceanIdx), gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  // Upload static 3D world geometry
  const terrainMesh = uploadStandardMesh(gl, buildArchipelagoTerrainMesh());
  const landmarksMesh = uploadStandardMesh(gl, buildLandmarksMesh());
  const carrierMesh = uploadStandardMesh(gl, buildCarrierMesh());
  const cloudMesh = uploadStandardMesh(gl, buildCloudBank());
  const ringMesh = uploadStandardMesh(gl, buildTargetRingMesh());
  const beamMesh = uploadStandardMesh(gl, buildBeaconBeamMesh());
  const particleMesh = uploadStandardMesh(gl, buildParticleMesh());

  // Upload articulated SX-7 Kestrel aircraft parts
  const rawParts = buildKestrelAircraftParts();
  const aircraft = {
    airframe: uploadStandardMesh(gl, rawParts.airframe),
    aileronLeft: { gpu: uploadStandardMesh(gl, rawParts.aileronLeft.mesh), pivot: rawParts.aileronLeft.pivot },
    aileronRight: { gpu: uploadStandardMesh(gl, rawParts.aileronRight.mesh), pivot: rawParts.aileronRight.pivot },
    flapLeft: { gpu: uploadStandardMesh(gl, rawParts.flapLeft.mesh), pivot: rawParts.flapLeft.pivot },
    flapRight: { gpu: uploadStandardMesh(gl, rawParts.flapRight.mesh), pivot: rawParts.flapRight.pivot },
    elevatorLeft: { gpu: uploadStandardMesh(gl, rawParts.elevatorLeft.mesh), pivot: rawParts.elevatorLeft.pivot },
    elevatorRight: { gpu: uploadStandardMesh(gl, rawParts.elevatorRight.mesh), pivot: rawParts.elevatorRight.pivot },
    landingGear: uploadStandardMesh(gl, rawParts.landingGear),
    afterburner: uploadStandardMesh(gl, rawParts.afterburner),
  };

  // Upload 3D Cockpit interior shell + dynamic Canvas Texture Quad
  const cockpitShell = uploadStandardMesh(gl, buildCockpitShellMesh());
  const panelQuad = buildCockpitPanelQuad();
  const panelVao = gl.createVertexArray();
  gl.bindVertexArray(panelVao);
  const panelVbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, panelVbo);
  gl.bufferData(gl.ARRAY_BUFFER, panelQuad.vertices, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
  const panelIbo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, panelIbo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, panelQuad.indices, gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  const avionics = createCockpitAvionicsRenderer();
  const panelTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, panelTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, avionics.canvas);

  // Dynamic wingtip ribbon contrails buffer (two ribbons of 44 segments each)
  const TRAIL_SEGMENTS = 44;
  const leftTrail = [];
  const rightTrail = [];
  const trailVao = gl.createVertexArray();
  gl.bindVertexArray(trailVao);
  const trailVbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, trailVbo);
  const trailData = new Float32Array(TRAIL_SEGMENTS * 2 * 2 * 10);
  gl.bufferData(gl.ARRAY_BUFFER, trailData.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 40, 24);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 40, 36);
  gl.bindVertexArray(null);

  // Lightweight smoke & touchdown particle pool
  const particles = [];

  // Uniform locations cached once
  const skyLoc = {
    invViewProj: gl.getUniformLocation(skyProg, 'uInvViewProj'),
    camPos: gl.getUniformLocation(skyProg, 'uCamPos'),
    sunDir: gl.getUniformLocation(skyProg, 'uSunDir'),
    time: gl.getUniformLocation(skyProg, 'uTime'),
  };
  const oceanLoc = {
    viewProj: gl.getUniformLocation(oceanProg, 'uViewProj'),
    camPos: gl.getUniformLocation(oceanProg, 'uCamPos'),
    sunDir: gl.getUniformLocation(oceanProg, 'uSunDir'),
    time: gl.getUniformLocation(oceanProg, 'uTime'),
    islands: gl.getUniformLocation(oceanProg, 'uIslandCircles'),
  };
  const worldLoc = {
    model: gl.getUniformLocation(worldProg, 'uModel'),
    viewProj: gl.getUniformLocation(worldProg, 'uViewProj'),
    camPos: gl.getUniformLocation(worldProg, 'uCamPos'),
    sunDir: gl.getUniformLocation(worldProg, 'uSunDir'),
    fogScale: gl.getUniformLocation(worldProg, 'uFogScale'),
  };
  const cloudLoc = {
    model: gl.getUniformLocation(cloudProg, 'uModel'),
    viewProj: gl.getUniformLocation(cloudProg, 'uViewProj'),
    camPos: gl.getUniformLocation(cloudProg, 'uCamPos'),
    sunDir: gl.getUniformLocation(cloudProg, 'uSunDir'),
  };
  const addLoc = {
    model: gl.getUniformLocation(addProg, 'uModel'),
    viewProj: gl.getUniformLocation(addProg, 'uViewProj'),
    camPos: gl.getUniformLocation(addProg, 'uCamPos'),
    tint: gl.getUniformLocation(addProg, 'uTint'),
    intensity: gl.getUniformLocation(addProg, 'uIntensity'),
  };
  const panelLoc = {
    model: gl.getUniformLocation(panelProg, 'uModel'),
    viewProj: gl.getUniformLocation(panelProg, 'uViewProj'),
    tex: gl.getUniformLocation(panelProg, 'uPanelTex'),
  };

  // Precompute island circle uniform array for ocean turquoise lagoon shading
  const islandUniforms = new Float32Array(7 * 4);
  for (let i = 0; i < 7; i++) {
    const isl = ISLANDS[i % ISLANDS.length];
    islandUniforms[i * 4] = isl.x;
    islandUniforms[i * 4 + 1] = isl.z;
    islandUniforms[i * 4 + 2] = isl.rx;
    islandUniforms[i * 4 + 3] = isl.rz;
  }

  const carrierModel = mat4TranslateRotateY(CARRIER.cx, 0, CARRIER.cz, CARRIER.headingRad);
  const identity = mat4Identity();
  let trailSampleTimer = 0;

  function clearEffects() {
    leftTrail.length = 0;
    rightTrail.length = 0;
    particles.length = 0;
  }

  function spawnSmokeBurst(pos, count, color, spread = 3.5, size = 2.4, life = 1.6) {
    for (let i = 0; i < count; i++) {
      particles.push({
        pos: [
          pos[0] + (Math.random() - 0.5) * spread,
          pos[1] + Math.random() * spread * 0.5,
          pos[2] + (Math.random() - 0.5) * spread,
        ],
        vel: [
          (Math.random() - 0.5) * 7,
          2.5 + Math.random() * 6,
          (Math.random() - 0.5) * 7,
        ],
        color,
        size: size * (0.7 + Math.random() * 0.7),
        age: 0,
        life: life * (0.7 + Math.random() * 0.6),
      });
    }
  }

  function stepEffects(ac, dt) {
    const b = basisFromQuat(ac.quat);
    trailSampleTimer += dt;
    if (trailSampleTimer >= 0.032) {
      trailSampleTimer = 0;
      const showTrail = !ac.onGround && !ac.crashed && (ac.speed > 84 || Math.abs(ac.gLoad) > 1.55 || ac.afterburner);
      const wingSpan = 6.38;
      const aft = 1.98;
      const leftPos = vec3Add(ac.pos, vec3Add(vec3Scale(b.right, -wingSpan), vec3Scale(b.forward, -aft)));
      const rightPos = vec3Add(ac.pos, vec3Add(vec3Scale(b.right, wingSpan), vec3Scale(b.forward, -aft)));
      leftTrail.unshift({ pos: leftPos, up: [...b.up], active: showTrail });
      rightTrail.unshift({ pos: rightPos, up: [...b.up], active: showTrail });
      if (leftTrail.length > TRAIL_SEGMENTS) leftTrail.pop();
      if (rightTrail.length > TRAIL_SEGMENTS) rightTrail.pop();
    }

    // Crisp, realistic touchdown tire smoke puffs trailing behind main wheels
    if (ac.touchdownFxTimer > 0 && Math.random() < 0.45) {
      const wheelPos = vec3Add(ac.pos, vec3Add(vec3Scale(b.up, -1.55), vec3Scale(b.forward, -2.4)));
      spawnSmokeBurst(wheelPos, 1, [0.92, 0.94, 0.98], 1.2, 0.65, 0.95);
    }
    if (ac.crashed && particles.length < 48 && Math.random() < 0.6) {
      spawnSmokeBurst(ac.pos, 2, Math.random() < 0.45 ? [1.0, 0.52, 0.14] : [0.28, 0.28, 0.30], 4.0, 2.2, 1.8);
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        particles.splice(i, 1);
      } else {
        p.pos[0] += p.vel[0] * dt * 0.45;
        p.pos[1] += p.vel[1] * dt * 0.35;
        p.pos[2] += p.vel[2] * dt * 0.45;
        p.size += dt * 1.15;
      }
    }
  }

  function drawMesh(gpu, model, fogScale = 1.0) {
    gl.uniformMatrix4fv(worldLoc.model, false, model);
    gl.uniform1f(worldLoc.fogScale, fogScale);
    gl.bindVertexArray(gpu.vao);
    gl.drawElements(gl.TRIANGLES, gpu.indexCount, gpu.indexType, 0);
  }

  function drawWingtipTrail(trail, viewProj, camPos) {
    if (trail.length < 2) return;
    let count = 0;
    for (let i = 0; i < trail.length; i++) {
      const pt = trail[i];
      const frac = i / trail.length;
      const fade = Math.pow(1 - frac, 1.8) * (pt.active ? 0.30 : 0.0);
      const halfW = 0.065 + frac * 0.16;
      const pTop = [pt.pos[0] + pt.up[0] * halfW, pt.pos[1] + pt.up[1] * halfW, pt.pos[2] + pt.up[2] * halfW];
      const pBot = [pt.pos[0] - pt.up[0] * halfW, pt.pos[1] - pt.up[1] * halfW, pt.pos[2] - pt.up[2] * halfW];

      const o1 = count * 10;
      trailData[o1] = pTop[0]; trailData[o1 + 1] = pTop[1]; trailData[o1 + 2] = pTop[2];
      trailData[o1 + 3] = 0; trailData[o1 + 4] = 1; trailData[o1 + 5] = 0;
      trailData[o1 + 6] = 0.92; trailData[o1 + 7] = 0.96; trailData[o1 + 8] = 1.0; trailData[o1 + 9] = fade;
      count++;

      const o2 = count * 10;
      trailData[o2] = pBot[0]; trailData[o2 + 1] = pBot[1]; trailData[o2 + 2] = pBot[2];
      trailData[o2 + 3] = 0; trailData[o2 + 4] = 1; trailData[o2 + 5] = 0;
      trailData[o2 + 6] = 0.92; trailData[o2 + 7] = 0.96; trailData[o2 + 8] = 1.0; trailData[o2 + 9] = fade;
      count++;
    }

    gl.useProgram(addProg);
    gl.uniformMatrix4fv(addLoc.viewProj, false, viewProj);
    gl.uniformMatrix4fv(addLoc.model, false, identity);
    gl.uniform3fv(addLoc.camPos, camPos);
    gl.uniform3f(addLoc.tint, 1.0, 0.96, 0.92);
    gl.uniform1f(addLoc.intensity, 0.85);
    gl.bindVertexArray(trailVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, trailVbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, trailData.subarray(0, count * 10));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, count);
  }

  function render(ac, mission, waypoint, cam, elapsed) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round((canvas.clientWidth || window.innerWidth) * dpr));
    const height = Math.max(1, Math.round((canvas.clientHeight || window.innerHeight) * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    gl.viewport(0, 0, width, height);
    gl.clearColor(0.08, 0.12, 0.24, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const viewProj = mat4Mul(cam.proj, cam.view);
    const invViewProj = mat4Invert(viewProj);

    // --- 1. Atmospheric Golden-Hour Sky Dome ---
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(skyProg);
    gl.uniformMatrix4fv(skyLoc.invViewProj, false, invViewProj);
    gl.uniform3fv(skyLoc.camPos, cam.eye);
    gl.uniform3fv(skyLoc.sunDir, SUN_DIR);
    gl.uniform1f(skyLoc.time, elapsed);
    gl.bindVertexArray(skyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // --- 2. Animated Gerstner Sunset Ocean with Turquoise Lagoons & Surf Foam ---
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    gl.useProgram(oceanProg);
    gl.uniformMatrix4fv(oceanLoc.viewProj, false, viewProj);
    gl.uniform3fv(oceanLoc.camPos, cam.eye);
    gl.uniform3fv(oceanLoc.sunDir, SUN_DIR);
    gl.uniform1f(oceanLoc.time, elapsed);
    gl.uniform4fv(oceanLoc.islands, islandUniforms);
    gl.bindVertexArray(oceanVao);
    gl.drawElements(gl.TRIANGLES, oceanIdx.length, gl.UNSIGNED_SHORT, 0);

    // --- 3. Sculpted Volcanic Archipelago, Runway 36/18, Lighthouse, Sea Arch & CVN-14 Carrier ---
    gl.useProgram(worldProg);
    gl.uniformMatrix4fv(worldLoc.viewProj, false, viewProj);
    gl.uniform3fv(worldLoc.camPos, cam.eye);
    gl.uniform3fv(worldLoc.sunDir, SUN_DIR);

    drawMesh(terrainMesh, identity, 1.0);
    drawMesh(landmarksMesh, identity, 1.0);
    drawMesh(carrierMesh, carrierModel, 1.0);

    // --- 4. Articulated SX-7 Kestrel External Model (in Chase & Orbit Cameras) ---
    const acModel = mat4FromPosQuatScale(ac.pos, ac.quat);
    if (cam.mode !== CAMERA_MODES.COCKPIT) {
      drawMesh(aircraft.airframe, acModel, 0.55);

      // Deflected ailerons, flaps, and horizontal elevators
      const drawSurface = (surf, angleX) => {
        const localM = mat4FromPosQuatScale(surf.pivot, quatFromAxisAngle([1, 0, 0], angleX));
        drawMesh(surf.gpu, mat4Mul(acModel, localM), 0.55);
      };
      drawSurface(aircraft.aileronLeft, ac.controlVisual.aileron * 0.42);
      drawSurface(aircraft.aileronRight, -ac.controlVisual.aileron * 0.42);
      drawSurface(aircraft.flapLeft, -ac.flapDeploy * 0.58);
      drawSurface(aircraft.flapRight, -ac.flapDeploy * 0.58);
      drawSurface(aircraft.elevatorLeft, -ac.controlVisual.elevator * 0.34);
      drawSurface(aircraft.elevatorRight, -ac.controlVisual.elevator * 0.34);

      if (ac.gearDeploy > 0.05) {
        const gearScale = [1, ac.gearDeploy, 1];
        const gearM = mat4Mul(acModel, mat4FromPosQuatScale([0, (1 - ac.gearDeploy) * 0.85, 0], [0, 0, 0, 1], gearScale));
        drawMesh(aircraft.landingGear, gearM, 0.55);
      }
    }

    // --- 5. Volumetric Backlit Sunset Cloud Clusters ---
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.useProgram(cloudProg);
    const cloudDrift = mat4TranslateRotateY(Math.sin(elapsed * 0.015) * 45, 0, elapsed * 2.2 % 600 - 300, 0);
    gl.uniformMatrix4fv(cloudLoc.model, false, cloudDrift);
    gl.uniformMatrix4fv(cloudLoc.viewProj, false, viewProj);
    gl.uniform3fv(cloudLoc.camPos, cam.eye);
    gl.uniform3fv(cloudLoc.sunDir, SUN_DIR);
    gl.bindVertexArray(cloudMesh.vao);
    gl.drawElements(gl.TRIANGLES, cloudMesh.indexCount, cloudMesh.indexType, 0);

    // --- 6. Additive Glowing Sky Target Rings, Afterburner Plume, Contrails & Particles ---
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(addProg);
    gl.uniformMatrix4fv(addLoc.viewProj, false, viewProj);
    gl.uniform3fv(addLoc.camPos, cam.eye);

    // Draw Target Rings with vibrant translucent alpha (rich cyan-gold contrast against sunset sky!)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    for (let i = mission.nextRingIdx; i < Math.min(mission.rings.length, mission.nextRingIdx + 4); i++) {
      const r = mission.rings[i];
      const isNext = i === mission.nextRingIdx;
      const pulse = isNext ? 1.0 + Math.sin(elapsed * 4.5) * 0.04 : 1.0;
      const rad = r.radius * pulse;
      const rModel = mat4TranslateRotateY(r.pos[0], r.pos[1], r.pos[2], r.heading, rad, rad, rad);
      gl.uniformMatrix4fv(addLoc.model, false, rModel);
      if (isNext) {
        gl.uniform3f(addLoc.tint, 1.05, 1.02, 1.05);
        gl.uniform1f(addLoc.intensity, 0.95);
      } else {
        gl.uniform3f(addLoc.tint, 1.0, 0.78, 0.34);
        gl.uniform1f(addLoc.intensity, 0.56);
      }
      gl.bindVertexArray(ringMesh.vao);
      gl.drawElements(gl.TRIANGLES, ringMesh.indexCount, ringMesh.indexType, 0);

      // Vertical sky beacon shaft below the active target ring for long-range visual acquisition
      if (isNext) {
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        const bModel = mat4TranslateRotateY(r.pos[0], 0, r.pos[2], elapsed * 0.6, 4.0, r.pos[1] - r.radius, 4.0);
        gl.uniformMatrix4fv(addLoc.model, false, bModel);
        gl.uniform3f(addLoc.tint, 0.28, 0.95, 1.05);
        gl.uniform1f(addLoc.intensity, 0.22);
        gl.bindVertexArray(beamMesh.vao);
        gl.drawElements(gl.TRIANGLES, beamMesh.indexCount, beamMesh.indexType, 0);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      }
    }
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);

    // Glowing Afterburner / Turbine Exhaust Plume
    if (cam.mode !== CAMERA_MODES.COCKPIT && !ac.crashed && ac.engineRpm > 0.28) {
      const flicker = 0.92 + Math.sin(elapsed * 58) * 0.08;
      const lenScale = (0.35 + ac.engineRpm * 0.75 + (ac.afterburner ? 0.95 : 0)) * flicker;
      const radScale = ac.afterburner ? 1.15 : 0.88;
      const plumeLocal = mat4FromPosQuatScale([0, 0.04, 5.15], [0, 0, 0, 1], [radScale, radScale, lenScale]);
      gl.uniformMatrix4fv(addLoc.model, false, mat4Mul(acModel, plumeLocal));
      gl.uniform3f(addLoc.tint, ac.afterburner ? 0.95 : 1.0, ac.afterburner ? 0.85 : 0.62, ac.afterburner ? 1.25 : 0.35);
      gl.uniform1f(addLoc.intensity, ac.afterburner ? 1.35 : 0.78);
      gl.bindVertexArray(aircraft.afterburner.vao);
      gl.drawElements(gl.TRIANGLES, aircraft.afterburner.indexCount, aircraft.afterburner.indexType, 0);
    }

    // Wingtip ribbon contrails
    if (cam.mode !== CAMERA_MODES.COCKPIT) {
      drawWingtipTrail(leftTrail, viewProj, cam.eye);
      drawWingtipTrail(rightTrail, viewProj, cam.eye);
    }

    // Touchdown tire smoke & crash fire particles
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    for (const p of particles) {
      const alpha = clamp(1 - p.age / p.life, 0, 1) * 0.36;
      const pm = mat4TranslateRotateY(p.pos[0], p.pos[1], p.pos[2], 0, p.size, p.size * 0.85, p.size);
      gl.uniformMatrix4fv(addLoc.model, false, pm);
      gl.uniform3fv(addLoc.tint, p.color);
      gl.uniform1f(addLoc.intensity, alpha);
      gl.bindVertexArray(particleMesh.vao);
      gl.drawElements(gl.TRIANGLES, particleMesh.indexCount, particleMesh.indexType, 0);
    }

    // --- 7. 3D Illuminated Interior Cockpit (Cockpit Camera Mode) ---
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    if (cam.mode === CAMERA_MODES.COCKPIT) {
      gl.clear(gl.DEPTH_BUFFER_BIT);
      // Render 3D cockpit canopy bow, glareshield, HUD pillars & visible aircraft nose
      gl.useProgram(worldProg);
      gl.uniformMatrix4fv(worldLoc.viewProj, false, viewProj);
      gl.uniform3fv(worldLoc.camPos, cam.eye);
      gl.uniform3fv(worldLoc.sunDir, SUN_DIR);
      drawMesh(cockpitShell, acModel, 0.0);

      // Update live illuminated instrument panel canvas and draw onto 3D console quad
      avionics.renderPanel(ac, mission, waypoint, elapsed);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, panelTex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, avionics.canvas);

      gl.disable(gl.CULL_FACE);
      gl.useProgram(panelProg);
      gl.uniformMatrix4fv(panelLoc.model, false, acModel);
      gl.uniformMatrix4fv(panelLoc.viewProj, false, viewProj);
      gl.uniform1i(panelLoc.tex, 0);
      gl.bindVertexArray(panelVao);
      gl.drawElements(gl.TRIANGLES, panelQuad.indexCount, gl.UNSIGNED_SHORT, 0);
      gl.enable(gl.CULL_FACE);
    }

    gl.bindVertexArray(null);
    return viewProj;
  }

  return { render, stepEffects, clearEffects };
}
