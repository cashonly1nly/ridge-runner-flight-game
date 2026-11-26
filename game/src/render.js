// WebGL renderer: sky dome, terrain, pines, airstrip, rings, the bush plane and clouds.
// No libraries, no network: every texture is drawn on an offscreen canvas at start-up.
import { WORLD, RUNWAY, RINGS, CAMERA } from './config.js';
import { buildTerrainMesh, buildTreeMesh, terrainHeight } from './terrain.js';
import {
  mat4Identity, mat4Multiply, mat4Perspective, mat4LookAt, mat4Translate,
  mat4RotateY, mat4RotateX, mat4RotateZ, mat4Scale, mat4FromEuler,
  vec3Transform, deg2rad, rad2deg, clamp,
} from './math.js';
import { mulberry32 } from './random.js';

const VERT = `
attribute vec3 aPos; attribute vec3 aNormal; attribute vec3 aColor;
uniform mat4 uProj; uniform mat4 uView; uniform mat4 uModel;
varying vec3 vNormal; varying vec3 vColor; varying float vDepth;
void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  vec4 view = uView * world;
  vNormal = mat3(uModel) * aNormal;
  vColor = aColor;
  vDepth = -view.z;
  gl_Position = uProj * view;
}`;
const FRAG = `
precision mediump float;
uniform vec3 uLightDir; uniform vec3 uFogColor; uniform vec2 uFogRange;
uniform float uEmissive; uniform float uFogOn;
varying vec3 vNormal; varying vec3 vColor; varying float vDepth;
void main() {
  vec3 n = normalize(vNormal);
  float diff = max(dot(n, normalize(uLightDir)), 0.0);
  vec3 col = vColor * (0.38 + 0.72 * diff);
  col = mix(col, vColor, uEmissive);
  if (uFogOn > 0.5) {
    float f = clamp((vDepth - uFogRange.x) / (uFogRange.y - uFogRange.x), 0.0, 1.0);
    col = mix(col, uFogColor, f);
  }
  gl_FragColor = vec4(col, 1.0);
}`;

const CLOUD_VERT = `
attribute vec3 aPos; attribute vec2 aUv;
uniform mat4 uProj; uniform mat4 uView; uniform mat4 uModel;
varying vec2 vUv; varying float vDepth;
void main() {
  vec4 view = uView * uModel * vec4(aPos, 1.0);
  vUv = aUv; vDepth = -view.z;
  gl_Position = uProj * view;
}`;
const CLOUD_FRAG = `
precision mediump float;
uniform sampler2D uTex; uniform vec3 uFogColor; uniform vec2 uFogRange;
varying vec2 vUv; varying float vDepth;
void main() {
  vec4 tex = texture2D(uTex, vUv);
  float f = clamp((vDepth - uFogRange.x) / (uFogRange.y - uFogRange.x), 0.0, 1.0);
  vec3 col = mix(tex.rgb, uFogColor, f);
  gl_FragColor = vec4(col, tex.a * (1.0 - f * 0.7));
}`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    throw new Error(`shader: ${gl.getShaderInfoLog(sh)}`);
  }
  return sh;
}

function makeProgram(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`link: ${gl.getProgramInfoLog(p)}`);
  return p;
}

// A triangle-soup mesh with per-vertex colour.
class Mesh {
  constructor(gl, data) {
    this.count = data.indices.length;
    this.vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    const verts = new Float32Array(data.positions.length * 3);
    // Interleave pos/normal/color: 9 floats per vertex.
    const n = data.positions.length / 3;
    const interleaved = new Float32Array(n * 9);
    for (let i = 0; i < n; i += 1) {
      interleaved.set(data.positions.slice(i * 3, i * 3 + 3), i * 9);
      interleaved.set(data.normals.slice(i * 3, i * 3 + 3), i * 9 + 3);
      interleaved.set(data.colors.slice(i * 3, i * 3 + 3), i * 9 + 6);
    }
    gl.bufferData(gl.ARRAY_BUFFER, interleaved, gl.STATIC_DRAW);
    this.ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(data.indices), gl.STATIC_DRAW);
  }

  draw(gl, prog) {
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
    const stride = 36;
    gl.enableVertexAttribArray(prog.aPos);
    gl.vertexAttribPointer(prog.aPos, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(prog.aNormal);
    gl.vertexAttribPointer(prog.aNormal, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(prog.aColor);
    gl.vertexAttribPointer(prog.aColor, 3, gl.FLOAT, false, stride, 24);
    gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_INT, 0);
  }
}

// --- geometry builders (triangle soup, flat shading) ---
function pushTri(out, a, b, c, color) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const l = Math.hypot(n[0], n[1], n[2]) || 1;
  n = [n[0] / l, n[1] / l, n[2] / l];
  const base = out.positions.length / 3;
  for (const p of [a, b, c]) { out.positions.push(...p); out.normals.push(...n); out.colors.push(...color); }
  out.indices.push(base, base + 1, base + 2);
}

function pushQuad(out, a, b, c, d, color) {
  pushTri(out, a, b, c, color);
  pushTri(out, a, c, d, color);
}

function pushBox(out, cx, cy, cz, sx, sy, sz, color) {
  const x0 = cx - sx / 2; const x1 = cx + sx / 2;
  const y0 = cy - sy / 2; const y1 = cy + sy / 2;
  const z0 = cz - sz / 2; const z1 = cz + sz / 2;
  pushQuad(out, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color); // front
  pushQuad(out, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color); // back
  pushQuad(out, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color); // top
  pushQuad(out, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color); // bottom
  pushQuad(out, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color); // right
  pushQuad(out, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color); // left
}

function buildSkyDome() {
  const out = { positions: [], normals: [], colors: [], indices: [] };
  const seg = 24; const rings = 10; const R = 8500;
  const zenith = [0.16, 0.45, 0.78];
  const horizon = [0.78, 0.88, 0.95];
  const below = [0.35, 0.45, 0.50];
  for (let j = 0; j <= rings; j += 1) {
    const phi = (j / rings) * Math.PI; // 0 top, PI bottom
    for (let i = 0; i <= seg; i += 1) {
      const theta = (i / seg) * Math.PI * 2;
      const x = R * Math.sin(phi) * Math.cos(theta);
      const y = R * Math.cos(phi);
      const z = R * Math.sin(phi) * Math.sin(theta);
      out.positions.push(x, y, z);
      out.normals.push(0, 1, 0);
      const t = Math.cos(phi); // 1 top, -1 bottom
      let c;
      if (t >= 0) c = horizon.map((hc, k) => hc + (zenith[k] - hc) * t);
      else c = horizon.map((hc, k) => hc + (below[k] - hc) * -t);
      out.colors.push(...c);
    }
  }
  for (let j = 0; j < rings; j += 1) {
    for (let i = 0; i < seg; i += 1) {
      const a = j * (seg + 1) + i; const b = a + 1; const c = a + seg + 1; const d = c + 1;
      out.indices.push(a, b, c, b, d, c);
    }
  }
  return out;
}

function buildRunway() {
  const out = { positions: [], normals: [], colors: [], indices: [] };
  const y = 14.3;
  const hw = RUNWAY.width / 2; const hl = RUNWAY.length / 2;
  const x = RUNWAY.x; const z = RUNWAY.z;
  const asphalt = [0.16, 0.16, 0.18];
  const white = [0.92, 0.92, 0.90];
  const yellow = [0.95, 0.75, 0.15];
  // Strip.
  pushQuad(out, [x - hw, y, z - hl], [x + hw, y, z - hl], [x + hw, y, z + hl], [x - hw, y, z + hl], asphalt);
  // Edge lines.
  pushQuad(out, [x - hw + 1, y + 0.06, z - hl], [x - hw + 2.4, y + 0.06, z - hl], [x - hw + 2.4, y + 0.06, z + hl], [x - hw + 1, y + 0.06, z + hl], white);
  pushQuad(out, [x + hw - 2.4, y + 0.06, z - hl], [x + hw - 1, y + 0.06, z - hl], [x + hw - 1, y + 0.06, z + hl], [x + hw - 2.4, y + 0.06, z + hl], white);
  // Centre dashes.
  for (let dz = -hl + 30; dz < hl - 20; dz += 40) {
    pushQuad(out, [x - 1.1, y + 0.06, z + dz], [x + 1.1, y + 0.06, z + dz], [x + 1.1, y + 0.06, z + dz + 18], [x - 1.1, y + 0.06, z + dz + 18], white);
  }
  // Threshold bars at both ends.
  for (const end of [-hl + 12, hl - 22]) {
    for (let k = -2; k <= 2; k += 1) {
      const bx = x + k * 5;
      pushQuad(out, [bx - 1.6, y + 0.06, z + end], [bx + 1.6, y + 0.06, z + end], [bx + 1.6, y + 0.06, z + end + 10], [bx - 1.6, y + 0.06, z + end + 10], white);
    }
  }
  // A small windsock pole beside the strip.
  pushQuad(out, [x + hw + 12, y, z - hl + 60], [x + hw + 12.6, y, z - hl + 60], [x + hw + 12.6, y + 9, z - hl + 60], [x + hw + 12, y + 9, z - hl + 60], [0.7, 0.7, 0.72]);
  pushQuad(out, [x + hw + 12.3, y + 8.2, z - hl + 60], [x + hw + 12.3, y + 8.2, z - hl + 72], [x + hw + 12.3, y + 6.8, z - hl + 72], [x + hw + 12.3, y + 6.8, z - hl + 60], [0.95, 0.45, 0.1]);
  return out;
}

function buildRingMesh(radius, tube) {
  const out = { positions: [], normals: [], colors: [], indices: [] };
  const seg = 28; const sides = 10;
  for (let i = 0; i <= seg; i += 1) {
    const a = (i / seg) * Math.PI * 2;
    const cx = Math.cos(a) * radius; const cy = Math.sin(a) * radius;
    for (let j = 0; j <= sides; j += 1) {
      const b = (j / sides) * Math.PI * 2;
      const nx = Math.cos(a) * Math.cos(b); const ny = Math.sin(a) * Math.cos(b); const nz = Math.sin(b);
      out.positions.push(cx + nx * tube, cy + ny * tube, nz * tube);
      out.normals.push(nx, ny, nz);
      out.colors.push(1, 1, 1); // colour set per draw via a uniform-free trick: overwritten below
    }
  }
  for (let i = 0; i < seg; i += 1) {
    for (let j = 0; j < sides; j += 1) {
      const a = i * (sides + 1) + j; const b = a + 1; const c = a + sides + 1; const d = c + 1;
      out.indices.push(a, b, c, b, d, c);
    }
  }
  return out;
}

// The bush plane, nose toward -Z: red fuselage, white wings, spinning prop.
function buildPlaneMesh() {
  const out = { positions: [], normals: [], colors: [], indices: [] };
  const red = [0.78, 0.16, 0.10];
  const white = [0.93, 0.92, 0.88];
  const cream = [0.96, 0.88, 0.66];
  const dark = [0.12, 0.14, 0.18];
  const glass = [0.16, 0.35, 0.48];
  // Fuselage: tapered boxes from tail to nose.
  pushBox(out, 0, 0.55, 2.4, 1.1, 1.1, 2.4, red);
  pushBox(out, 0, 0.55, 0.4, 1.25, 1.25, 2.2, red);
  pushBox(out, 0, 0.5, -1.6, 1.05, 1.05, 2.0, red);
  pushBox(out, 0, 0.45, -3.0, 0.8, 0.8, 0.9, red);
  // Cream cheatline stripe along the fuselage.
  pushBox(out, 0, 0.72, 0.4, 1.28, 0.16, 2.2, cream);
  pushBox(out, 0, 0.68, -1.6, 1.08, 0.14, 2.0, cream);
  // Canopy.
  pushBox(out, 0, 1.25, -0.6, 0.85, 0.55, 1.5, glass);
  pushBox(out, 0, 1.2, 0.9, 0.8, 0.45, 0.9, glass);
  // Main wing (high wing) and struts.
  pushBox(out, 0, 1.35, -0.4, 11.4, 0.22, 1.7, white);
  pushBox(out, -5.35, 1.35, -0.4, 0.7, 0.22, 1.7, red);
  pushBox(out, 5.35, 1.35, -0.4, 0.7, 0.22, 1.7, red);
  pushBox(out, -1.1, 0.85, -0.4, 0.12, 1.0, 0.12, dark);
  pushBox(out, 1.1, 0.85, -0.4, 0.12, 1.0, 0.12, dark);
  // Tail: fin and stabiliser.
  pushBox(out, 0, 1.35, 3.3, 0.18, 1.5, 1.1, red);
  pushBox(out, 0, 0.85, 3.4, 3.6, 0.18, 1.0, white);
  // Landing gear.
  pushBox(out, -0.7, -0.15, -0.9, 0.14, 0.9, 0.14, dark);
  pushBox(out, 0.7, -0.15, -0.9, 0.14, 0.9, 0.14, dark);
  pushBox(out, -0.7, -0.6, -0.9, 0.3, 0.55, 0.55, dark);
  pushBox(out, 0.7, -0.6, -0.9, 0.3, 0.55, 0.55, dark);
  pushBox(out, 0, -0.35, 2.9, 0.12, 0.6, 0.12, dark);
  return out;
}

function buildPropMesh() {
  const out = { positions: [], normals: [], colors: [], indices: [] };
  const dark = [0.14, 0.12, 0.10];
  const tip = [0.95, 0.8, 0.1];
  pushBox(out, 0, 0, -3.55, 0.28, 0.28, 0.3, dark);
  // Two blades along Y, yellow tips.
  pushBox(out, 0, 1.15, -3.6, 0.22, 1.9, 0.08, dark);
  pushBox(out, 0, 2.0, -3.6, 0.22, 0.3, 0.08, tip);
  pushBox(out, 0, -2.0, -3.6, 0.22, 0.3, 0.08, tip);
  pushBox(out, 0, -1.15, -3.6, 0.22, 1.9, 0.08, dark);
  return out;
}

// What the pilot sees of their own plane: the engine cowling ahead and the
// instrument panel below it. Drawn only in cockpit view, where the full plane
// mesh is hidden (the camera sits inside it).
function buildCockpitMesh() {
  const out = { positions: [], normals: [], colors: [], indices: [] };
  const red = [0.78, 0.16, 0.10];
  const dark = [0.10, 0.12, 0.16];
  const dial = [0.55, 0.95, 1.0];
  // Cowling: the nose ahead of the windscreen, kept small so it reads as a
  // nose and not a wall.
  pushBox(out, 0, 0.5, -2.6, 0.9, 0.75, 2.2, red);
  pushBox(out, 0, 0.45, -3.55, 0.5, 0.5, 0.25, dark);
  // Instrument panel: a dark slab low in the frame, its dials lit.
  pushBox(out, 0, 0.75, -1.2, 1.1, 0.35, 0.15, dark);
  for (const dx of [-0.36, -0.12, 0.12, 0.36]) {
    pushQuad(out, [dx - 0.09, 0.68, -1.11], [dx + 0.09, 0.68, -1.11], [dx + 0.09, 0.84, -1.11], [dx - 0.09, 0.84, -1.11], dial);
  }
  return out;
}

function makeCloudTexture(gl) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 128);
  const rand = mulberry32(99);
  for (let i = 0; i < 26; i += 1) {
    const x = 30 + rand() * 196; const y = 45 + rand() * 40; const r = 18 + rand() * 30;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.7, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: true });
    if (!this.gl) throw new Error('WebGL is not available');
    const gl = this.gl;
    gl.getExtension('OES_element_index_uint');
    this.prog = makeProgram(gl, VERT, FRAG);
    this.prog.aPos = gl.getAttribLocation(this.prog, 'aPos');
    this.prog.aNormal = gl.getAttribLocation(this.prog, 'aNormal');
    this.prog.aColor = gl.getAttribLocation(this.prog, 'aColor');
    this.prog.uProj = gl.getUniformLocation(this.prog, 'uProj');
    this.prog.uView = gl.getUniformLocation(this.prog, 'uView');
    this.prog.uModel = gl.getUniformLocation(this.prog, 'uModel');
    this.prog.uLightDir = gl.getUniformLocation(this.prog, 'uLightDir');
    this.prog.uFogColor = gl.getUniformLocation(this.prog, 'uFogColor');
    this.prog.uFogRange = gl.getUniformLocation(this.prog, 'uFogRange');
    this.prog.uEmissive = gl.getUniformLocation(this.prog, 'uEmissive');
    this.prog.uFogOn = gl.getUniformLocation(this.prog, 'uFogOn');
    this.cloudProg = makeProgram(gl, CLOUD_VERT, CLOUD_FRAG);
    this.cloudProg.aPos = gl.getAttribLocation(this.cloudProg, 'aPos');
    this.cloudProg.aUv = gl.getAttribLocation(this.cloudProg, 'aUv');
    this.cloudProg.uProj = gl.getUniformLocation(this.cloudProg, 'uProj');
    this.cloudProg.uView = gl.getUniformLocation(this.cloudProg, 'uView');
    this.cloudProg.uModel = gl.getUniformLocation(this.cloudProg, 'uModel');
    this.cloudProg.uTex = gl.getUniformLocation(this.cloudProg, 'uTex');
    this.cloudProg.uFogColor = gl.getUniformLocation(this.cloudProg, 'uFogColor');
    this.cloudProg.uFogRange = gl.getUniformLocation(this.cloudProg, 'uFogRange');

    this.sky = new Mesh(gl, buildSkyDome());
    this.terrain = new Mesh(gl, buildTerrainMesh());
    this.trees = new Mesh(gl, buildTreeMesh());
    this.runway = new Mesh(gl, buildRunway());
    this.plane = new Mesh(gl, buildPlaneMesh());
    this.prop = new Mesh(gl, buildPropMesh());
    this.cockpit = new Mesh(gl, buildCockpitMesh());
    this.ringGeo = buildRingMesh(1, 0.06);
    this.ringMesh = new Mesh(gl, this.ringGeo);

    // Cloud quads: a unit quad, instanced by model matrix per cloud.
    const cq = { positions: [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], indices: [0, 1, 2, 0, 2, 3] };
    this.cloudVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cloudVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(cq.positions), gl.STATIC_DRAW);
    this.cloudUv = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cloudUv);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]), gl.STATIC_DRAW);
    this.cloudIbo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.cloudIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(cq.indices), gl.STATIC_DRAW);
    this.cloudTex = makeCloudTexture(gl);
    const rand = mulberry32(2026);
    this.clouds = [];
    for (let i = 0; i < 16; i += 1) {
      this.clouds.push({
        x: (rand() - 0.5) * 5200, y: 620 + rand() * 260, z: (rand() - 0.5) * 5200,
        w: 380 + rand() * 420, h: 120 + rand() * 120, drift: 1.5 + rand() * 2,
      });
    }
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.floor(this.canvas.clientWidth * dpr);
    const h = Math.floor(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w; this.canvas.height = h;
    }
    this.gl.viewport(0, 0, w, h);
    this.aspect = w / h;
  }

  // Ring i faces the next ring (or the runway for the last one).
  ringYaw(i) {
    const ring = RINGS[i];
    const next = i + 1 < RINGS.length ? RINGS[i + 1] : { x: RUNWAY.x, z: RUNWAY.z };
    const dx = next.x - ring.x; const dz = next.z - ring.z;
    return rad2deg(Math.atan2(dx, -dz));
  }

  render(plane, cameraMode, timeSec) {
    const gl = this.gl;
    this.resize();
    gl.clearColor(0.62, 0.78, 0.9, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);

    const h = deg2rad(plane.heading);
    const p = deg2rad(plane.pitch);
    const forward = [Math.sin(h) * Math.cos(p), Math.sin(p), -Math.cos(h) * Math.cos(p)];
    let eye; let target;
    if (cameraMode === 'cockpit') {
      const model = mat4FromEuler(plane.heading, plane.pitch, -plane.roll);
      const head = vec3Transform(model, CAMERA.cockpitOffset);
      eye = [plane.pos[0] + head[0], plane.pos[1] + head[1], plane.pos[2] + head[2]];
      // Aim a touch below the nose so the cowling sits in the lower frame.
      target = [eye[0] + forward[0] * 60, eye[1] + forward[1] * 60 - 3, eye[2] + forward[2] * 60];
    } else {
      eye = [
        plane.pos[0] - forward[0] * CAMERA.chaseDistance,
        plane.pos[1] - forward[1] * CAMERA.chaseDistance + CAMERA.chaseHeight,
        plane.pos[2] - forward[2] * CAMERA.chaseDistance,
      ];
      // Keep the camera out of the hillside.
      const minY = terrainHeight(eye[0], eye[2]) + 3;
      if (eye[1] < minY) eye[1] = minY;
      target = [
        plane.pos[0] + forward[0] * 30,
        plane.pos[1] + forward[1] * 30 + 1,
        plane.pos[2] + forward[2] * 30,
      ];
    }
    const view = mat4LookAt(eye, target, [0, 1, 0]);
    const proj = mat4Perspective(62, this.aspect, 0.5, 20000);
    const fogColor = [0.72, 0.83, 0.92];
    const fogRange = [900, 5200];

    // Sky dome first, unlit and unfogged, centred on the camera.
    gl.useProgram(this.prog);
    gl.uniform3fv(this.prog.uLightDir, [0.35, 0.8, 0.45]);
    gl.uniform3fv(this.prog.uFogColor, fogColor);
    gl.uniform2fv(this.prog.uFogRange, fogRange);
    gl.uniformMatrix4fv(this.prog.uProj, false, proj);
    gl.uniformMatrix4fv(this.prog.uView, false, view);
    gl.uniform1f(this.prog.uEmissive, 1);
    gl.uniform1f(this.prog.uFogOn, 0);
    gl.depthMask(false);
    gl.uniformMatrix4fv(this.prog.uModel, false, mat4Translate(eye[0], eye[1], eye[2]));
    this.sky.draw(gl, this.prog);
    gl.depthMask(true);

    const drawLit = (mesh, model, emissive) => {
      gl.uniformMatrix4fv(this.prog.uModel, false, model);
      gl.uniform1f(this.prog.uEmissive, emissive);
      gl.uniform1f(this.prog.uFogOn, 1);
      mesh.draw(gl, this.prog);
    };
    const ident = mat4Identity();
    drawLit(this.terrain, ident, 0);
    drawLit(this.trees, ident, 0);
    drawLit(this.runway, ident, 0);

    // Rings: the next one glows amber, passed ones green, later ones pale.
    for (let i = 0; i < RINGS.length; i += 1) {
      const ring = RINGS[i];
      const yaw = this.ringYaw(i);
      const model = mat4Multiply(
        mat4Translate(ring.x, ring.y, ring.z),
        mat4Multiply(mat4RotateY(deg2rad(180 - yaw)), mat4Scale(ring.r, ring.r, ring.r)),
      );
      // Recolour the shared ring mesh per state.
      const col = i < plane.ringsPassed ? [0.15, 0.8, 0.35]
        : i === plane.ringsPassed ? [1.0, 0.62, 0.08] : [0.65, 0.72, 0.8];
      this.tintRing(col);
      drawLit(this.ringMesh, model, i === plane.ringsPassed ? 0.55 : 0.15);
    }

    // The plane (chase view only; in the cockpit the nose is ahead of the camera).
    const planeModel = mat4Multiply(
      mat4Translate(plane.pos[0], plane.pos[1], plane.pos[2]),
      mat4FromEuler(plane.heading, plane.pitch, -plane.roll),
    );
    if (cameraMode !== 'cockpit') {
      drawLit(this.plane, planeModel, 0);
    } else {
      // Cockpit: the cowling, wing roots and lit panel of the pilot's own plane.
      drawLit(this.cockpit, planeModel, 0.15);
    }
    const propModel = mat4Multiply(planeModel, mat4RotateZ(deg2rad(plane.propAngle * 57.2958)));
    drawLit(this.prop, propModel, 0);

    // Clouds, billboarded around the camera's up/right.
    gl.useProgram(this.cloudProg);
    gl.uniformMatrix4fv(this.cloudProg.uProj, false, proj);
    gl.uniformMatrix4fv(this.cloudProg.uView, false, view);
    gl.uniform3fv(this.cloudProg.uFogColor, fogColor);
    gl.uniform2fv(this.cloudProg.uFogRange, fogRange);
    gl.uniform1i(this.cloudProg.uTex, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.cloudTex);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    const right = [view[0], view[4], view[8]];
    const up = [view[1], view[5], view[9]];
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cloudVbo);
    gl.enableVertexAttribArray(this.cloudProg.aPos);
    gl.vertexAttribPointer(this.cloudProg.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cloudUv);
    gl.enableVertexAttribArray(this.cloudProg.aUv);
    gl.vertexAttribPointer(this.cloudProg.aUv, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.cloudIbo);
    for (const c of this.clouds) {
      const cx = c.x + timeSec * c.drift;
      const model = new Float32Array(16);
      // Columns: right*w, up*h, forward(0,0,1), translation.
      model[0] = right[0] * c.w; model[1] = right[1] * c.w; model[2] = right[2] * c.w;
      model[4] = up[0] * c.h; model[5] = up[1] * c.h; model[6] = up[2] * c.h;
      model[10] = 1;
      model[12] = cx; model[13] = c.y; model[14] = c.z; model[15] = 1;
      gl.uniformMatrix4fv(this.cloudProg.uModel, false, model);
      gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  // The ring mesh shares one vertex-colour array; rewrite it for the next draw.
  tintRing(col) {
    const gl = this.gl;
    const n = this.ringGeo.positions.length / 3;
    const interleaved = new Float32Array(n * 9);
    for (let i = 0; i < n; i += 1) {
      interleaved.set(this.ringGeo.positions.slice(i * 3, i * 3 + 3), i * 9);
      interleaved.set(this.ringGeo.normals.slice(i * 3, i * 3 + 3), i * 9 + 3);
      interleaved.set(col, i * 9 + 6);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ringMesh.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, interleaved, gl.STATIC_DRAW);
  }
}
