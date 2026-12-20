// Solstice Wings — custom WebGL2 GLSL ES 3.00 shaders for sunset sky, Gerstner ocean,
// lit archipelago terrain & aircraft, volumetric clouds, additive energy rings/plumes,
// and illuminated 3D cockpit instrument panels.

export const SKY_VERT = `#version 300 es
precision highp float;
in vec2 aPos;
out vec2 vNdc;
void main() {
  vNdc = aPos;
  gl_Position = vec4(aPos, 0.9999, 1.0);
}
`;

export const SKY_FRAG = `#version 300 es
precision highp float;
in vec2 vNdc;
uniform mat4 uInvViewProj;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform float uTime;
out vec4 outColor;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += noise(p) * a;
    p = p * 2.07 + vec2(13.1, 7.3);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec4 worldFar = uInvViewProj * vec4(vNdc, 1.0, 1.0);
  vec3 dir = normalize(worldFar.xyz / worldFar.w - uCamPos);
  float elev = clamp(dir.y, -0.25, 1.0);
  float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);

  vec3 zenithCol = vec3(0.07, 0.14, 0.34);
  vec3 midCol = vec3(0.45, 0.28, 0.44);
  vec3 horizonCol = vec3(1.00, 0.54, 0.26);
  vec3 antiHorizonCol = vec3(0.56, 0.42, 0.52);

  vec3 baseHorizon = mix(antiHorizonCol, horizonCol, pow(sunAmt * 0.5 + 0.5, 1.6));
  vec3 sky = mix(baseHorizon, midCol, smoothstep(-0.02, 0.26, elev));
  sky = mix(sky, zenithCol, smoothstep(0.18, 0.78, elev));

  // Warm atmospheric horizon band + Mie solar scattering
  float horizonBand = exp(-abs(dir.y) * 8.5);
  sky += vec3(1.0, 0.56, 0.24) * horizonBand * (0.30 + 0.45 * pow(sunAmt, 3.0));
  sky += vec3(1.0, 0.78, 0.42) * pow(sunAmt, 12.0) * 0.52;
  sky += vec3(1.0, 0.90, 0.68) * pow(sunAmt, 120.0) * 1.10;

  // Blazing molten golden-white solar disc (additive so core is always brighter than halo)
  float sunDisc = smoothstep(0.9986, 0.99945, sunAmt);
  sky += vec3(3.4, 2.75, 1.75) * sunDisc;

  // High-altitude golden sunset cirrus cloud wisps
  if (dir.y > 0.03) {
    vec2 cloudUv = dir.xz / (dir.y + 0.18) * 1.35 + vec2(uTime * 0.004, -uTime * 0.002);
    float c = fbm(cloudUv * vec2(1.4, 2.2));
    float wisp = smoothstep(0.53, 0.82, c) * smoothstep(0.03, 0.22, dir.y) * smoothstep(0.85, 0.32, dir.y);
    vec3 wispCol = mix(vec3(0.95, 0.56, 0.44), vec3(1.12, 0.84, 0.54), pow(sunAmt, 2.0));
    sky = mix(sky, wispCol, wisp * 0.45);
  }

  // Below horizon haze blend
  if (dir.y < 0.0) {
    sky = mix(sky, vec3(0.24, 0.24, 0.36), smoothstep(0.0, -0.18, dir.y));
  }

  sky = sky / (sky + vec3(0.72)) * 1.24;
  outColor = vec4(pow(max(sky, 0.0), vec3(0.92)), 1.0);
}
`;

export const OCEAN_VERT = `#version 300 es
precision highp float;
in vec2 aPos;
uniform mat4 uViewProj;
uniform vec3 uCamPos;
out vec3 vWorldPos;

void main() {
  // Follow camera XZ on a snapped grid so the ocean stretches seamlessly to the horizon.
  vec2 snap = floor(uCamPos.xz / 120.0) * 120.0;
  vec3 world = vec3(aPos.x + snap.x, 0.0, aPos.y + snap.y);
  vWorldPos = world;
  gl_Position = uViewProj * vec4(world, 1.0);
}
`;

export const OCEAN_FRAG = `#version 300 es
precision highp float;
in vec3 vWorldPos;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform float uTime;
uniform vec4 uIslandCircles[7]; // (x, z, rx, rz)
out vec4 outColor;

vec3 waveNormal(vec2 p, float t, float distFade) {
  float dx = 0.0;
  float dz = 0.0;
  // 5 directional Gerstner-like wave octaves
  float w1 = dot(p, vec2(0.042, 0.025)) + t * 1.35;
  dx += cos(w1) * 0.042 * 0.42;
  dz += cos(w1) * 0.025 * 0.42;

  float w2 = dot(p, vec2(-0.031, 0.054)) + t * 1.65;
  dx += cos(w2) * -0.031 * 0.32;
  dz += cos(w2) * 0.054 * 0.32;

  float w3 = dot(p, vec2(0.088, -0.062)) + t * 2.25;
  dx += cos(w3) * 0.088 * 0.16 * distFade;
  dz += cos(w3) * -0.062 * 0.16 * distFade;

  float w4 = dot(p, vec2(-0.145, -0.112)) + t * 2.90;
  dx += cos(w4) * -0.145 * 0.09 * distFade;
  dz += cos(w4) * -0.112 * 0.09 * distFade;

  float w5 = dot(p, vec2(0.24, 0.19)) - t * 3.40;
  dx += cos(w5) * 0.24 * 0.045 * distFade;
  dz += cos(w5) * 0.19 * 0.045 * distFade;

  return normalize(vec3(-dx, 1.0, -dz));
}

void main() {
  vec3 toCam = uCamPos - vWorldPos;
  float dist = length(toCam);
  vec3 V = toCam / max(dist, 0.001);
  vec3 L = normalize(uSunDir);

  float detailFade = 1.0 - smoothstep(400.0, 4200.0, dist);
  vec3 N = waveNormal(vWorldPos.xz, uTime, detailFade);

  // Fresnel sky reflection
  float ndotv = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = 0.04 + 0.96 * pow(1.0 - ndotv, 4.2);

  // Compute lagoon shallowness & surf foam ring near archipelago islands
  float shallow = 0.0;
  float foam = 0.0;
  for (int i = 0; i < 7; i++) {
    vec4 isl = uIslandCircles[i];
    vec2 d = (vWorldPos.xz - isl.xy) / isl.zw;
    float r = length(d);
    shallow = max(shallow, 1.0 - smoothstep(0.88, 1.42, r));
    float ring = exp(-pow((r - 1.03) / 0.075, 2.0));
    float surfWave = 0.55 + 0.45 * sin(r * 38.0 - uTime * 2.8 + float(i));
    foam = max(foam, ring * surfWave);
  }

  vec3 deepWater = vec3(0.02, 0.14, 0.30);
  vec3 lagoonWater = vec3(0.05, 0.54, 0.56);
  vec3 waterBody = mix(deepWater, lagoonWater, shallow * 0.88);

  vec3 reflDir = reflect(-V, N);
  float reflSun = max(dot(reflDir, L), 0.0);
  vec3 skyRefl = mix(vec3(0.20, 0.26, 0.48), vec3(1.02, 0.56, 0.28), smoothstep(0.52, 0.0, max(reflDir.y, 0.0)));
  skyRefl += vec3(1.0, 0.76, 0.40) * pow(reflSun, 7.0) * 0.65;

  vec3 col = mix(waterBody, skyRefl, clamp(fresnel * 0.82, 0.10, 0.90));

  // Shimmering golden sunset specular glitter path across ocean swells
  vec3 H = normalize(L + V);
  float ndoth = max(dot(N, H), 0.0);
  float broadGlint = pow(ndoth, 38.0) * 0.52;
  float sharpGlint = pow(ndoth, 320.0) * 2.85;
  col += vec3(1.0, 0.80, 0.44) * (broadGlint + sharpGlint);

  // Coastal surf foam
  col = mix(col, vec3(0.96, 0.94, 0.90), clamp(foam * 0.72 * detailFade, 0.0, 0.76));

  // Seamless warm sunset horizon blend matching sky dome horizon
  float sunView = max(dot(-V, L), 0.0);
  vec3 fogCol = mix(vec3(0.56, 0.42, 0.52), vec3(1.00, 0.54, 0.26), pow(sunView * 0.5 + 0.5, 1.6));
  fogCol += vec3(1.0, 0.56, 0.24) * (0.28 + 0.42 * pow(sunView, 3.0));
  float expFog = 1.0 - exp(-pow(dist * 0.00021, 1.45));
  float edgeFog = smoothstep(4800.0, 8100.0, dist);
  col = mix(col, fogCol, clamp(max(expFog, edgeFog), 0.0, 1.0));

  col = col / (col + vec3(0.75)) * 1.22;
  outColor = vec4(pow(max(col, 0.0), vec3(0.92)), 1.0);
}
`;

export const WORLD_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in float aMat;

uniform mat4 uModel;
uniform mat4 uViewProj;

out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vColor;
out float vMat;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(uModel) * aNormal);
  vColor = aColor;
  vMat = aMat;
  gl_Position = uViewProj * wp;
}
`;

export const WORLD_FRAG = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vColor;
in float vMat;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform float uFogScale;
out vec4 outColor;

void main() {
  vec3 N = normalize(vNormal);
  vec3 L = normalize(uSunDir);
  vec3 toCam = uCamPos - vWorldPos;
  float dist = length(toCam);
  vec3 V = toCam / max(dist, 0.001);

  // Self-illuminated elements (nav lights, runway beacons, cockpit interior glow, lighthouse)
  if (vMat > 0.75) {
    vec3 emissive = vColor * 1.35;
    float fog = 1.0 - exp(-dist * 0.00014 * uFogScale);
    vec3 fogCol = vec3(0.95, 0.58, 0.34);
    outColor = vec4(mix(emissive, fogCol, clamp(fog * 0.55, 0.0, 0.65)), 1.0);
    return;
  }

  float ndotl = max(dot(N, L), 0.0);
  float wrapDiff = max(dot(N, L) * 0.65 + 0.35, 0.0);
  float hemi = N.y * 0.5 + 0.5;

  // Procedural micro-detail variation on matte terrain/rocks for sculpted volcanic texture
  vec3 baseCol = vColor;
  if (vMat < 0.02) {
    float strata = sin(vWorldPos.y * 0.42 + sin(vWorldPos.x * 0.04) * 2.5) * 0.5 + 0.5;
    float grain = fract(sin(dot(floor(vWorldPos.xz * 0.45), vec2(12.9898, 78.233))) * 43758.5453);
    float slopeMask = smoothstep(0.18, 0.55, 1.0 - clamp(N.y, 0.0, 1.0));
    baseCol *= mix(0.94 + grain * 0.12, 0.84 + strata * 0.28, slopeMask);
  }

  vec3 sunLight = vec3(1.24, 0.82, 0.50) * ndotl;
  vec3 skyAmbient = mix(vec3(0.19, 0.16, 0.28), vec3(0.38, 0.44, 0.68), hemi) * 0.70;
  vec3 warmFill = vec3(0.46, 0.25, 0.18) * (1.0 - hemi) * 0.28 + vec3(0.20, 0.14, 0.16) * wrapDiff * 0.26;

  vec3 lit = baseCol * (sunLight + skyAmbient + warmFill);

  // Specular highlights (stronger on painted metal & tinted glass canopy)
  vec3 H = normalize(L + V);
  float gloss = mix(18.0, 96.0, clamp(vMat * 2.2, 0.0, 1.0));
  float specPow = mix(0.06, 0.68, clamp(vMat * 2.2, 0.0, 1.0));
  float spec = pow(max(dot(N, H), 0.0), gloss) * specPow;
  lit += vec3(1.0, 0.86, 0.65) * spec;

  // Rim light from low sunset glow
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.2) * max(dot(-V, L) * 0.5 + 0.5, 0.0);
  lit += vec3(0.98, 0.58, 0.32) * rim * (0.08 + vMat * 0.35);

  // Cohesive warm golden-hour atmospheric distance perspective
  float sunView = max(dot(-V, L), 0.0);
  vec3 fogCol = mix(vec3(0.52, 0.39, 0.49), vec3(0.99, 0.58, 0.32), pow(sunView * 0.5 + 0.5, 1.7));
  float fog = 1.0 - exp(-pow(dist * 0.00021 * uFogScale, 1.35));
  lit = mix(lit, fogCol, clamp(fog, 0.0, 0.92));

  lit = lit / (lit + vec3(0.82)) * 1.18;
  outColor = vec4(lit, 1.0);
}
`;

export const CLOUD_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in float aMat;

uniform mat4 uModel;
uniform mat4 uViewProj;

out vec3 vWorldPos;
out vec3 vNormal;
out float vLocalY;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(uModel) * aNormal);
  vLocalY = aPos.y;
  gl_Position = uViewProj * wp;
}
`;

export const CLOUD_FRAG = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in float vLocalY;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
out vec4 outColor;

void main() {
  vec3 N = normalize(vNormal);
  vec3 L = normalize(uSunDir);
  vec3 toCam = uCamPos - vWorldPos;
  float dist = length(toCam);
  vec3 V = toCam / max(dist, 0.001);

  float sunDot = dot(N, L) * 0.5 + 0.5;
  float forwardScatter = pow(max(dot(-V, L), 0.0), 4.0);
  float topGrad = smoothstep(-0.7, 0.85, N.y);

  vec3 bellyCol = vec3(0.68, 0.42, 0.44);
  vec3 litTop = vec3(1.06, 0.84, 0.64);
  vec3 col = mix(bellyCol, litTop, clamp(topGrad * 0.65 + sunDot * 0.45, 0.0, 1.0));
  col += vec3(1.0, 0.76, 0.42) * forwardScatter * 0.36;

  // Soft volumetric edge falloff + distance blend
  float edge = pow(clamp(abs(dot(N, V)), 0.0, 1.0), 0.72);
  float fog = 1.0 - exp(-dist * 0.00018);
  vec3 fogCol = vec3(0.92, 0.56, 0.36);
  col = mix(col, fogCol, clamp(fog * 0.75, 0.0, 0.8));

  float alpha = clamp(edge * 0.82 * (1.0 - smoothstep(2800.0, 4600.0, dist)), 0.0, 0.84);
  outColor = vec4(col, alpha);
}
`;

export const ADDITIVE_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in float aMat;

uniform mat4 uModel;
uniform mat4 uViewProj;

out vec3 vColor;
out float vAlpha;
out vec3 vNormal;
out vec3 vWorldPos;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(uModel) * aNormal);
  vColor = aColor;
  vAlpha = aMat;
  gl_Position = uViewProj * wp;
}
`;

export const ADDITIVE_FRAG = `#version 300 es
precision highp float;
in vec3 vColor;
in float vAlpha;
in vec3 vNormal;
in vec3 vWorldPos;

uniform vec3 uCamPos;
uniform vec3 uTint;
uniform float uIntensity;
out vec4 outColor;

void main() {
  vec3 V = normalize(uCamPos - vWorldPos);
  float rim = 0.45 + 0.55 * abs(dot(normalize(vNormal), V));
  vec3 col = vColor * uTint * uIntensity * rim;
  outColor = vec4(col, clamp(vAlpha * uIntensity, 0.0, 1.0));
}
`;

export const COCKPIT_PANEL_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUv;

uniform mat4 uModel;
uniform mat4 uViewProj;

out vec2 vUv;

void main() {
  vUv = aUv;
  gl_Position = uViewProj * uModel * vec4(aPos, 1.0);
}
`;

export const COCKPIT_PANEL_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uPanelTex;
out vec4 outColor;

void main() {
  vec4 tex = texture(uPanelTex, vUv);
  // Boost illuminated avionics readability inside shaded 3D cockpit
  vec3 glow = tex.rgb * 1.15;
  outColor = vec4(glow, tex.a);
}
`;
