// The valley: a seeded heightfield with a river valley carved along a winding
// corridor the rings follow, and a flat shelf for the Pine Creek airstrip.
import { WORLD, RUNWAY, RINGS } from './config.js';
import { makeNoise2D, fbm, mulberry32 } from './random.js';
import { clamp } from './math.js';

// The valley centreline: a smooth path through the ring positions, extended north.
const PATH_POINTS = [
  [-40, -1450], [-40, -1150], [120, -700], [520, -350], [900, 150],
  [700, 700], [150, 1050], [-450, 900], [-850, 350], [-600, -350], [-350, -900], [-40, -1450],
];

function distToPath(x, z) {
  let best = Infinity;
  for (let i = 0; i < PATH_POINTS.length - 1; i += 1) {
    const [ax, az] = PATH_POINTS[i];
    const [bx, bz] = PATH_POINTS[i + 1];
    const dx = bx - ax; const dz = bz - az;
    const len2 = dx * dx + dz * dz || 1;
    let t = ((x - ax) * dx + (z - az) * dz) / len2;
    t = clamp(t, 0, 1);
    const px = ax + dx * t; const pz = az + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best) best = d;
  }
  return best;
}

function runwayDistance(x, z) {
  // Distance from the runway centreline segment (heading north).
  const half = RUNWAY.length / 2;
  const dz = clamp(z - RUNWAY.z, -half, half);
  const cx = RUNWAY.x; const cz = RUNWAY.z + dz;
  return Math.hypot(x - cx, z - cz);
}

// Distance from the straight-in approach corridor: the runway centreline
// extended 700 m south, so a landing final has flat valley floor under it.
function corridorDistance(x, z) {
  const cz = clamp(z, RUNWAY.z - RUNWAY.length / 2, RUNWAY.z + RUNWAY.length / 2 + 700);
  return Math.hypot(x - RUNWAY.x, z - cz);
}

const noise = makeNoise2D(1337);
const detailNoise = makeNoise2D(777);

export function terrainHeight(x, z) {
  const half = WORLD.size / 2;
  const nx = clamp(x, -half, half); const nz = clamp(z, -half, half);
  // Base mountains: ridged fBm, rising toward the edges of the map.
  const edge = Math.max(Math.abs(nx), Math.abs(nz)) / half; // 0 centre, 1 edge
  const base = fbm(noise, nx * 0.0009 + 5, nz * 0.0009 + 5, 4);
  const ridged = 1 - Math.abs(base);
  let h = 40 + ridged * ridged * 420 * (0.35 + 0.65 * edge * edge);
  h += fbm(detailNoise, nx * 0.004, nz * 0.004, 3) * 18;
  // Carve the valley: within ~260 m of the flight path the ground sinks to the floor.
  const d = distToPath(nx, nz);
  const valley = clamp((d - 130) / 260, 0, 1);
  const floor = 12 + fbm(detailNoise, nx * 0.002 + 9, nz * 0.002 + 9, 2) * 4;
  h = floor + (h - floor) * valley * valley * (3 - 2 * valley);
  // Flatten the airstrip shelf.
  const rd = runwayDistance(nx, nz);
  const flat = clamp((rd - 40) / 120, 0, 1);
  const shelf = 14;
  h = shelf + (h - shelf) * flat * flat * (3 - 2 * flat);
  // Flatten the straight-in approach corridor south of the strip.
  const cd = corridorDistance(nx, nz);
  const cflat = clamp((cd - 60) / 140, 0, 1);
  h = shelf + (h - shelf) * cflat * cflat * (3 - 2 * cflat);
  return h;
}

// Colour by height and slope: valley grass, rock faces, snow on the peaks.
function terrainColor(x, z, h, slope) {
  const rand = mulberry32(Math.floor(x * 0.37 + z * 0.73 + 11) >>> 0)();
  const jitter = (rand - 0.5) * 0.07;
  let r; let g; let b;
  if (h > 380) { r = 0.92; g = 0.93; b = 0.96; }              // snow
  else if (h > 300 || slope > 0.55) { r = 0.42; g = 0.38; b = 0.36; } // rock
  else if (h > 170) { r = 0.36; g = 0.42; b = 0.24; }        // high meadow
  else if (h > 60) { r = 0.30; g = 0.48; b = 0.22; }         // forest floor
  else { r = 0.38; g = 0.55; b = 0.26; }                      // valley grass
  // A winding river along the valley floor.
  const d = distToPath(x, z);
  if (h < 30 && d < 26) { r = 0.16; g = 0.42; b = 0.62; }
  return [clamp(r + jitter, 0, 1), clamp(g + jitter, 0, 1), clamp(b + jitter, 0, 1)];
}

export function buildTerrainMesh() {
  const n = WORLD.grid;
  const half = WORLD.size / 2;
  const step = WORLD.size / (n - 1);
  const positions = [];
  const normals = [];
  const colors = [];
  const indices = [];
  const heights = new Float32Array(n * n);
  for (let j = 0; j < n; j += 1) {
    for (let i = 0; i < n; i += 1) {
      const x = -half + i * step;
      const z = -half + j * step;
      heights[j * n + i] = terrainHeight(x, z);
    }
  }
  for (let j = 0; j < n; j += 1) {
    for (let i = 0; i < n; i += 1) {
      const x = -half + i * step;
      const z = -half + j * step;
      const h = heights[j * n + i];
      const hx = heights[j * n + Math.min(i + 1, n - 1)] - heights[j * n + Math.max(i - 1, 0)];
      const hz = heights[Math.min(j + 1, n - 1) * n + i] - heights[Math.max(j - 1, 0) * n + i];
      const nx = -hx / (2 * step); const nz = -hz / (2 * step);
      const nl = Math.hypot(nx, 1, nz);
      const slope = Math.hypot(hx, hz) / (2 * step);
      positions.push(x, h, z);
      normals.push(nx / nl, 1 / nl, nz / nl);
      colors.push(...terrainColor(x, z, h, slope));
    }
  }
  for (let j = 0; j < n - 1; j += 1) {
    for (let i = 0; i < n - 1; i += 1) {
      const a = j * n + i; const b = a + 1; const c = a + n; const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  return { positions, normals, colors, indices };
}

// Pine trees: low-poly cones merged into one mesh, scattered on grassy slopes.
export function buildTreeMesh() {
  const rand = mulberry32(4242);
  const positions = []; const normals = []; const colors = []; const indices = [];
  let base = 0;
  const addTri = (a, b, c, color) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    n = [n[0] / l, n[1] / l, n[2] / l];
    for (const p of [a, b, c]) { positions.push(...p); normals.push(...n); colors.push(...color); }
    indices.push(base, base + 1, base + 2);
    base += 3;
  };
  let placed = 0;
  let tries = 0;
  while (placed < 420 && tries < 6000) {
    tries += 1;
    const x = (rand() - 0.5) * WORLD.size * 0.92;
    const z = (rand() - 0.5) * WORLD.size * 0.92;
    const h = terrainHeight(x, z);
    if (h < 30 || h > 240) continue;
    if (distToPath(x, z) < 70) continue;
    if (runwayDistance(x, z) < 60) continue;
    const s = 5 + rand() * 7;
    const trunk = [0.42, 0.30, 0.20];
    const leaf = [0.10 + rand() * 0.05, 0.32 + rand() * 0.08, 0.12];
    const tip = [x, h + s * 2.1, z];
    const ring = [];
    for (let k = 0; k < 5; k += 1) {
      const a = (k / 5) * Math.PI * 2;
      ring.push([x + Math.cos(a) * s * 0.55, h + s * 0.7, z + Math.sin(a) * s * 0.55]);
    }
    for (let k = 0; k < 5; k += 1) {
      const p0 = ring[k]; const p1 = ring[(k + 1) % 5];
      addTri(tip, p0, p1, leaf);
      addTri([x, h, z], p0, p1, trunk);
    }
    placed += 1;
  }
  return { positions, normals, colors, indices };
}

export { RINGS };
