// Solstice Wings — procedural 3D mesh builder producing interleaved vertex buffers
// Format per vertex: [px, py, pz, nx, ny, nz, r, g, b, roughnessOrEmissive] (10 floats).

import { vec3Cross, vec3Norm, vec3Sub } from './math.js';

export class MeshBuilder {
  constructor() {
    this.verts = [];
    this.indices = [];
    this.vertexCount = 0;
  }

  addVertex(p, n, color, mat = 0.0) {
    this.verts.push(p[0], p[1], p[2], n[0], n[1], n[2], color[0], color[1], color[2], mat);
    return this.vertexCount++;
  }

  addTriangle(a, b, c, color, mat = 0.0) {
    const n = vec3Norm(vec3Cross(vec3Sub(b, a), vec3Sub(c, a)));
    const ia = this.addVertex(a, n, color, mat);
    const ib = this.addVertex(b, n, color, mat);
    const ic = this.addVertex(c, n, color, mat);
    this.indices.push(ia, ib, ic);
  }

  addQuad(a, b, c, d, color, mat = 0.0) {
    const n = vec3Norm(vec3Cross(vec3Sub(b, a), vec3Sub(c, a)));
    const ia = this.addVertex(a, n, color, mat);
    const ib = this.addVertex(b, n, color, mat);
    const ic = this.addVertex(c, n, color, mat);
    const id = this.addVertex(d, n, color, mat);
    this.indices.push(ia, ib, ic, ia, ic, id);
  }

  addBox(cx, cy, cz, sx, sy, sz, color, mat = 0.0) {
    const hx = sx * 0.5;
    const hy = sy * 0.5;
    const hz = sz * 0.5;
    const x0 = cx - hx, x1 = cx + hx;
    const y0 = cy - hy, y1 = cy + hy;
    const z0 = cz - hz, z1 = cz + hz;
    // +Z front, -Z back, +X right, -X left, +Y top, -Y bottom
    this.addQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, mat);
    this.addQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color, mat);
    this.addQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color, mat);
    this.addQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color, mat);
    this.addQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color, mat);
    this.addQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color, mat);
  }

  addPrism(bottomQuad, topQuad, color, mat = 0.0) {
    const [b0, b1, b2, b3] = bottomQuad;
    const [t0, t1, t2, t3] = topQuad;
    this.addQuad(t0, t1, t2, t3, color, mat);
    this.addQuad(b3, b2, b1, b0, color, mat);
    this.addQuad(b0, b1, t1, t0, color, mat);
    this.addQuad(b1, b2, t2, t1, color, mat);
    this.addQuad(b2, b3, t3, t2, color, mat);
    this.addQuad(b3, b0, t0, t3, color, mat);
  }

  addCylinderY(cx, y0, y1, cz, rBottom, rTop, segments, color, mat = 0.0, capTop = true, capBottom = false) {
    const startIdx = this.vertexCount;
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const slope = (rBottom - rTop) / Math.max(0.01, y1 - y0);
      const n = vec3Norm([ca, slope, sa]);
      this.addVertex([cx + ca * rBottom, y0, cz + sa * rBottom], n, color, mat);
      this.addVertex([cx + ca * rTop, y1, cz + sa * rTop], n, color, mat);
    }
    for (let i = 0; i < segments; i++) {
      const b0 = startIdx + i * 2;
      const t0 = b0 + 1;
      const b1 = b0 + 2;
      const t1 = b0 + 3;
      this.indices.push(b0, b1, t1, b0, t1, t0);
    }
    if (capTop && rTop > 1e-4) {
      const center = this.addVertex([cx, y1, cz], [0, 1, 0], color, mat);
      const ringStart = this.vertexCount;
      for (let i = 0; i <= segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        this.addVertex([cx + Math.cos(a) * rTop, y1, cz + Math.sin(a) * rTop], [0, 1, 0], color, mat);
      }
      for (let i = 0; i < segments; i++) {
        this.indices.push(center, ringStart + i + 1, ringStart + i);
      }
    }
    if (capBottom && rBottom > 1e-4) {
      const center = this.addVertex([cx, y0, cz], [0, -1, 0], color, mat);
      const ringStart = this.vertexCount;
      for (let i = 0; i <= segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        this.addVertex([cx + Math.cos(a) * rBottom, y0, cz + Math.sin(a) * rBottom], [0, -1, 0], color, mat);
      }
      for (let i = 0; i < segments; i++) {
        this.indices.push(center, ringStart + i, ringStart + i + 1);
      }
    }
  }

  // Loft an axis-Z fuselage or nacelle from an array of cross-sections:
  // [{ z, cy, rx, ry, color, mat }]
  addLoftZ(sections, radialSegs = 14, closeFront = true, closeBack = true) {
    const ringStarts = [];
    for (let s = 0; s < sections.length; s++) {
      const sec = sections[s];
      const prev = sections[Math.max(0, s - 1)];
      const next = sections[Math.min(sections.length - 1, s + 1)];
      const dz = next.z - prev.z || 1;
      const drx = (next.rx - prev.rx) / dz;
      const dry = (next.ry - prev.ry) / dz;
      ringStarts.push(this.vertexCount);
      for (let i = 0; i <= radialSegs; i++) {
        const a = (i / radialSegs) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const px = (sec.cx ?? 0) + ca * sec.rx;
        const py = (sec.cy ?? 0) + sa * sec.ry;
        const pz = sec.z;
        const nx = ca / Math.max(0.05, sec.rx);
        const ny = sa / Math.max(0.05, sec.ry);
        const nz = -(drx * ca * ca + dry * sa * sa);
        const n = vec3Norm([nx, ny, nz]);
        const col = typeof sec.color === 'function' ? sec.color(ca, sa) : sec.color;
        this.addVertex([px, py, pz], n, col, sec.mat ?? 0.0);
      }
    }
    const stride = radialSegs + 1;
    for (let s = 0; s < sections.length - 1; s++) {
      const r0 = ringStarts[s];
      const r1 = ringStarts[s + 1];
      for (let i = 0; i < radialSegs; i++) {
        const a = r0 + i;
        const b = r0 + i + 1;
        const c = r1 + i + 1;
        const d = r1 + i;
        this.indices.push(a, d, c, a, c, b);
      }
    }
    if (closeFront && sections.length > 0 && sections[0].rx > 1e-4) {
      const sec = sections[0];
      const col = typeof sec.color === 'function' ? sec.color(0, 1) : sec.color;
      const center = this.addVertex([sec.cx ?? 0, sec.cy ?? 0, sec.z], [0, 0, -1], col, sec.mat ?? 0.0);
      const r0 = ringStarts[0];
      for (let i = 0; i < radialSegs; i++) {
        this.indices.push(center, r0 + i, r0 + i + 1);
      }
    }
    if (closeBack && sections.length > 0 && sections[sections.length - 1].rx > 1e-4) {
      const sec = sections[sections.length - 1];
      const col = typeof sec.color === 'function' ? sec.color(0, 1) : sec.color;
      const center = this.addVertex([sec.cx ?? 0, sec.cy ?? 0, sec.z], [0, 0, 1], col, sec.mat ?? 0.0);
      const rLast = ringStarts[sections.length - 1];
      for (let i = 0; i < radialSegs; i++) {
        this.indices.push(center, rLast + i + 1, rLast + i);
      }
    }
  }

  // Swept tapered airfoil wing or stabilizer between root and tip chords.
  addAirfoilPanel(rootLead, rootTrail, tipLead, tipTrail, rootThick, tipThick, colorTop, colorBot, mat = 0.0) {
    const rMid = [
      (rootLead[0] + rootTrail[0]) * 0.5,
      (rootLead[1] + rootTrail[1]) * 0.5,
      (rootLead[2] + rootTrail[2]) * 0.5,
    ];
    const tMid = [
      (tipLead[0] + tipTrail[0]) * 0.5,
      (tipLead[1] + tipTrail[1]) * 0.5,
      (tipLead[2] + tipTrail[2]) * 0.5,
    ];
    const rTop = [rMid[0], rMid[1] + rootThick * 0.65, rMid[2]];
    const rBot = [rMid[0], rMid[1] - rootThick * 0.35, rMid[2]];
    const tTop = [tMid[0], tMid[1] + tipThick * 0.65, tMid[2]];
    const tBot = [tMid[0], tMid[1] - tipThick * 0.35, tMid[2]];

    // Upper surface (leading edge -> crest -> trailing edge)
    this.addQuad(rootLead, tipLead, tTop, rTop, colorTop, mat);
    this.addQuad(rTop, tTop, tipTrail, rootTrail, colorTop, mat);
    // Lower surface
    this.addQuad(rootTrail, tipTrail, tBot, rBot, colorBot, mat);
    this.addQuad(rBot, tBot, tipLead, rootLead, colorBot, mat);
    // Tip cap
    this.addTriangle(tipLead, tBot, tTop, colorTop, mat);
    this.addTriangle(tTop, tBot, tipTrail, colorTop, mat);
  }

  // Sculpted glowing torus ring in the XY plane facing +Z/-Z.
  addTorus(majorRadius, minorRadius, majorSegs, minorSegs, color, mat = 1.0) {
    const startIdx = this.vertexCount;
    for (let i = 0; i <= majorSegs; i++) {
      const u = (i / majorSegs) * Math.PI * 2;
      const cu = Math.cos(u);
      const su = Math.sin(u);
      for (let j = 0; j <= minorSegs; j++) {
        const v = (j / minorSegs) * Math.PI * 2;
        const cv = Math.cos(v);
        const sv = Math.sin(v);
        const r = majorRadius + minorRadius * cv;
        const px = r * cu;
        const py = r * su;
        const pz = minorRadius * sv;
        const nx = cv * cu;
        const ny = cv * su;
        const nz = sv;
        const c = typeof color === 'function' ? color(u, v) : color;
        this.addVertex([px, py, pz], [nx, ny, nz], c, mat);
      }
    }
    const stride = minorSegs + 1;
    for (let i = 0; i < majorSegs; i++) {
      for (let j = 0; j < minorSegs; j++) {
        const a = startIdx + i * stride + j;
        const b = startIdx + (i + 1) * stride + j;
        const c = startIdx + (i + 1) * stride + j + 1;
        const d = startIdx + i * stride + j + 1;
        this.indices.push(a, b, c, a, c, d);
      }
    }
  }

  addSphere(cx, cy, cz, rx, ry, rz, latSegs, lonSegs, color, mat = 0.0) {
    const startIdx = this.vertexCount;
    for (let lat = 0; lat <= latSegs; lat++) {
      const theta = (lat / latSegs) * Math.PI;
      const st = Math.sin(theta);
      const ct = Math.cos(theta);
      for (let lon = 0; lon <= lonSegs; lon++) {
        const phi = (lon / lonSegs) * Math.PI * 2;
        const sp = Math.sin(phi);
        const cp = Math.cos(phi);
        const nx = st * cp;
        const ny = ct;
        const nz = st * sp;
        const c = typeof color === 'function' ? color(nx, ny, nz) : color;
        this.addVertex([cx + nx * rx, cy + ny * ry, cz + nz * rz], [nx, ny, nz], c, mat);
      }
    }
    const stride = lonSegs + 1;
    for (let lat = 0; lat < latSegs; lat++) {
      for (let lon = 0; lon < lonSegs; lon++) {
        const a = startIdx + lat * stride + lon;
        const b = a + stride;
        const c = b + 1;
        const d = a + 1;
        this.indices.push(a, b, d, b, c, d);
      }
    }
  }

  build() {
    return {
      vertices: new Float32Array(this.verts),
      indices: this.vertexCount > 65535 ? new Uint32Array(this.indices) : new Uint16Array(this.indices),
      indexCount: this.indices.length,
      useUint32: this.vertexCount > 65535,
    };
  }
}
