// Shared, deterministic description of the island.
// Imported by BOTH the Node server and the browser client so terrain height,
// cabins, trees and collisions are identical everywhere.

export const SEED = 7331;
export const ISLAND_RADIUS = 250;
export const TERRAIN_SIZE = 760;
export const PLAYER_RADIUS = 0.4;

export const CABIN_W = 20;
export const CABIN_D = 14;
export const CABIN_H = 4.2;
export const WALL_T = 0.5;
export const ROOF_RISE = 3;

// ---------------------------------------------------------------- random / noise
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix, iz) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(SEED, 1013904223)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm(x, z, oct = 5) {
  let s = 0, amp = 0.5, f = 1, norm = 0;
  for (let i = 0; i < oct; i++) {
    s += amp * vnoise(x * f, z * f);
    norm += amp; amp *= 0.5; f *= 2.03;
  }
  return s / norm;
}

export function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// ---------------------------------------------------------------- terrain
export function rawHeight(x, z) {
  const r = Math.hypot(x, z);
  const coast = (fbm(x * 0.006 + 11, z * 0.006 - 7, 4) - 0.5) * 0.45;
  const d = r / ISLAND_RADIUS + coast;
  const island = 1 - smoothstep(0.62, 1.0, d);
  const hills = fbm(x * 0.008, z * 0.008, 5);
  const ridge = 1 - Math.abs(fbm(x * 0.004 + 50, z * 0.004 + 50, 4) * 2 - 1);
  const land = 1.5 + hills * 20 + Math.pow(ridge, 3) * 34 * smoothstep(0.75, 0.15, d);
  return land * island - 16 * (1 - island);
}

// ---------------------------------------------------------------- cabins
export const CABINS = [
  { name: 'North Cabin', x: -85, z: 45, rot: 0.4 },
  { name: 'South Cabin', x: 100, z: -70, rot: -2.3 },
];
const FLAT_R = 15.5;
const FLAT_BLEND = 16;

// ---------------------------------------------------------------- doors / windows
// Every cabin has 2 doors and 6 windows. They are barriers: doors can be barred from
// inside, windows are glazed and boarded up, and the skinwalker can smash any of them.
// OPENINGS are in cabin-local space; n = outward normal.
export const OPENINGS = [];
export const DOOR_HP = 140;
export const WINDOW_HP = 90;
function opening(kind, axis, fixed, c, w, y0, y1, nx, nz) {
  const o = {
    i: OPENINGS.length, kind, axis, w, y0, y1, nx, nz,
    x: axis === 'x' ? c : fixed, z: axis === 'x' ? fixed : c,
    max: kind === 'door' ? DOOR_HP : WINDOW_HP,
  };
  OPENINGS.push(o);
  return { c, w, y0, y1, op: o.i };
}

// Builds a wall out of boxes, leaving holes for doors / windows.
function wall(out, axis, fixed, from, to, openings) {
  const H = CABIN_H, T = WALL_T;
  let cur = from;
  const push = (a, b, y0, y1, extra) => {
    if (b - a < 0.01 || y1 - y0 < 0.01) return;
    const mid = (a + b) / 2, len = b - a;
    const solid = y0 < 0.5;
    if (axis === 'x') out.push({ x: mid, z: fixed, w: len, d: T, y0, y1, mat: 'log', solid, ...extra });
    else out.push({ x: fixed, z: mid, w: T, d: len, y0, y1, mat: 'log', solid, ...extra });
  };
  for (const o of [...openings].sort((a, b) => a.c - b.c)) {
    const a = o.c - o.w / 2, b = o.c + o.w / 2;
    push(cur, a, 0, H);
    push(a, b, 0, o.y0, { op: o.op, sill: true }); // window sill: a skinwalker climbs over it once the window is gone
    push(a, b, o.y1, H);
    if (o.y0 === 0) {
      // the door leaf itself: solid while barred and intact
      const t = T * 0.5;
      if (axis === 'x') out.push({ x: o.c, z: fixed, w: o.w, d: t, y0: 0, y1: o.y1, mat: 'none', solid: true, op: o.op, door: true });
      else out.push({ x: fixed, z: o.c, w: t, d: o.w, y0: 0, y1: o.y1, mat: 'none', solid: true, op: o.op, door: true });
    }
    cur = b;
  }
  push(cur, to, 0, H);
}

function cabinParts() {
  const P = [];
  const W = CABIN_W, D = CABIN_D, H = CABIN_H, T = WALL_T;
  const box = (x, z, w, d, y0, y1, mat, solid = false) => P.push({ x, z, w, d, y0, y1, mat, solid });
  const fz = D / 2 - T / 2, bz = -D / 2 + T / 2, lx = -W / 2 + T / 2, rx = W / 2 - T / 2;
  const win = (axis, fixed, c, nx, nz) => opening('window', axis, fixed, c, 2.2, 1.2, 2.6, nx, nz);

  // floor + porch
  box(0, 0, W + 0.2, D + 0.2, -0.6, 0.04, 'floor');
  box(0, D / 2 + 1.9, 12, 3.6, -0.6, 0.04, 'floor');
  // walls (front = +z has the main door, the west wall a back door)
  wall(P, 'x', fz, -W / 2, W / 2, [opening('door', 'x', fz, 0, 2.6, 0, 3, 0, 1), win('x', fz, -6, 0, 1), win('x', fz, 6, 0, 1)]);
  wall(P, 'x', bz, -W / 2, W / 2, [win('x', bz, -6, 0, -1), win('x', bz, 6, 0, -1)]);
  wall(P, 'z', lx, -D / 2 + T, D / 2 - T, [win('z', lx, -3, -1, 0), opening('door', 'z', lx, 3, 2.2, 0, 2.9, -1, 0)]);
  wall(P, 'z', rx, -D / 2 + T, D / 2 - T, [win('z', rx, -3, 1, 0), win('z', rx, 3, 1, 0)]);
  // corner posts
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(sx * W / 2, sz * D / 2, 0.8, 0.8, 0, H + 0.2, 'post', true);
  // fireplace + chimney
  const hz = -D / 2 + T;
  box(0, hz + 0.6, 3.2, 1.2, 0, 1.7, 'stone', true);
  box(0, hz + 1.22, 1.6, 0.06, 0.25, 1.1, 'ember');
  box(0, hz + 0.7, 3.6, 1.4, 1.7, 1.9, 'wood');
  box(0, hz + 0.4, 1.6, 1.0, 1.9, H + ROOF_RISE + 1.2, 'stone');
  // table + benches
  box(-4, 0.5, 3.2, 1.6, 0.8, 0.95, 'wood');
  box(-4, 0.5, 3.0, 1.4, 0, 0.8, 'none', true);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(-4 + sx * 1.4, 0.5 + sz * 0.6, 0.15, 0.15, 0, 0.8, 'wood');
  box(-4, 1.8, 3, 0.5, 0, 0.5, 'wood', true);
  box(-4, -0.8, 3, 0.5, 0, 0.5, 'wood', true);
  // bunk bed
  box(7.2, -3.6, 2.2, 4.2, 0, 0.55, 'wood', true);
  box(7.2, -3.6, 2.0, 4.0, 0.55, 0.75, 'cloth');
  box(7.2, -3.6, 2.2, 4.2, 1.8, 2.0, 'wood');
  box(7.2, -3.6, 2.0, 4.0, 2.0, 2.2, 'cloth');
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(7.2 + sx * 1.0, -3.6 + sz * 2.0, 0.18, 0.18, 0, 2.4, 'post');
  // crates
  box(-8.3, -5.0, 1.3, 1.3, 0, 1.3, 'crate', true);
  box(-8.4, -3.4, 1.0, 1.0, 0, 1.0, 'crate', true);
  box(-8.3, -5.0, 0.9, 0.9, 1.3, 2.2, 'crate');
  // rug
  box(0, -2.2, 4, 3, 0.04, 0.07, 'rug');
  // porch posts + roof
  for (const sx of [-1, 1]) box(sx * 5.8, D / 2 + 3.5, 0.3, 0.3, 0, 3.1, 'post', true);
  box(0, D / 2 + 1.9, 12.8, 4.0, 3.1, 3.3, 'roofwood');
  return P;
}

export const CABIN_PARTS = cabinParts();
export const LANTERN = { x: -4, y: 1.35, z: 0.5 };
export const FIRE = { x: 0, y: 0.7, z: -CABIN_D / 2 + WALL_T + 1.4 };
const CABIN_COLLIDERS = CABIN_PARTS.filter((p) => p.solid);

// live barrier state, one entry per cabin per opening (server is authoritative, clients mirror it)
export const BARRIERS = CABINS.map(() => OPENINGS.map((o) => ({ hp: o.max, locked: false })));
export function resetBarriers() {
  for (const list of BARRIERS) list.forEach((b, i) => { b.hp = OPENINGS[i].max; b.locked = false; });
}
// can a mover get through this opening right now?
export function passable(ci, oi, beast) {
  const o = OPENINGS[oi], b = BARRIERS[ci][oi];
  if (o.kind === 'door') return !b.locked || b.hp <= 0;
  return beast && b.hp <= 0;
}

for (const [i, c] of CABINS.entries()) {
  c.i = i;
  c.cos = Math.cos(c.rot);
  c.sin = Math.sin(c.rot);
  let s = 0, n = 0;
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { s += rawHeight(c.x + i * 5, c.z + j * 5); n++; }
  c.y = Math.max(s / n, 4);
}

export function cabinToWorld(c, lx, lz) {
  return [c.x + lx * c.cos + lz * c.sin, c.z - lx * c.sin + lz * c.cos];
}

export function height(x, z) {
  let h = rawHeight(x, z);
  for (const c of CABINS) {
    const dd = Math.hypot(x - c.x, z - c.z);
    if (dd < FLAT_R + FLAT_BLEND) {
      const k = smoothstep(FLAT_R + FLAT_BLEND, FLAT_R, dd);
      h += (c.y - h) * k;
    }
  }
  return h;
}

export function toLocal(c, x, z) {
  const dx = x - c.x, dz = z - c.z;
  return [dx * c.cos - dz * c.sin, dx * c.sin + dz * c.cos];
}
// index of the cabin whose interior contains (x,z), or -1
export function cabinAt(x, z, pad = 0) {
  for (const c of CABINS) {
    const [lx, lz] = toLocal(c, x, z);
    if (Math.abs(lx) < CABIN_W / 2 - WALL_T + pad && Math.abs(lz) < CABIN_D / 2 - WALL_T + pad) return c.i;
  }
  return -1;
}
// world-space centre of an opening, plus points just outside / inside it
export function openingInfo(ci, oi, off = 1.3) {
  const c = CABINS[ci], o = OPENINGS[oi];
  const [x, z] = cabinToWorld(c, o.x, o.z);
  const [ox, oz] = cabinToWorld(c, o.x + o.nx * off, o.z + o.nz * off);
  const [ix, iz] = cabinToWorld(c, o.x - o.nx * off, o.z - o.nz * off);
  return { x, z, y: c.y, ox, oz, ix, iz, o };
}

export function isInsideCabin(x, z) {
  for (const c of CABINS) {
    const dx = x - c.x, dz = z - c.z;
    const lx = dx * c.cos - dz * c.sin, lz = dx * c.sin + dz * c.cos;
    if (Math.abs(lx) < CABIN_W / 2 && Math.abs(lz) < CABIN_D / 2) return true;
  }
  return false;
}

// ---------------------------------------------------------------- props
const CELL = 10;
const grid = new Map();
const gkey = (ix, iz) => ix * 10007 + iz;
function addCollider(x, z, r) {
  const k = gkey(Math.floor(x / CELL), Math.floor(z / CELL));
  if (!grid.has(k)) grid.set(k, []);
  grid.get(k).push({ x, z, r });
}

function nearCabin(x, z, pad) {
  for (const c of CABINS) if (Math.hypot(x - c.x, z - c.z) < FLAT_R + pad) return true;
  return false;
}

export const TREES = [];  // {x,y,z,s,type,rot}
export const ROCKS = [];  // {x,y,z,s,rot}
export const BUSHES = []; // {x,y,z,s}

{
  const rng = mulberry32(SEED * 3 + 1);
  for (let tries = 0; tries < 12000 && TREES.length < 1100; tries++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * ISLAND_RADIUS * 1.05;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = height(x, z);
    if (h < 2.2 || h > 46) continue;
    if (nearCabin(x, z, 4)) continue;
    const slope = Math.abs(height(x + 1, z) - height(x - 1, z)) + Math.abs(height(x, z + 1) - height(x, z - 1));
    if (slope > 2.4) continue;
    const forest = fbm(x * 0.012 + 3, z * 0.012 - 9, 3);
    if (forest < 0.47 && rng() > 0.12) continue;
    const s = 0.8 + rng() * 0.8;
    const roll = rng();
    const type = h > 32 ? (roll < 0.7 ? 0 : 2) : roll < 0.62 ? 0 : roll < 0.9 ? 1 : 2;
    TREES.push({ x, y: h, z, s, type, rot: rng() * Math.PI * 2 });
    addCollider(x, z, 0.32 * s);
  }
  for (let tries = 0; tries < 3000 && ROCKS.length < 160; tries++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * ISLAND_RADIUS * 1.1;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = height(x, z);
    if (h < 0.2 || nearCabin(x, z, 3)) continue;
    const s = 0.5 + Math.pow(rng(), 2) * 2.4;
    ROCKS.push({ x, y: h, z, s, rot: rng() * Math.PI * 2 });
    if (s > 0.9) addCollider(x, z, 0.75 * s);
  }
  for (let tries = 0; tries < 6000 && BUSHES.length < 800; tries++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * ISLAND_RADIUS;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = height(x, z);
    if (h < 1.8 || h > 40 || nearCabin(x, z, 1)) continue;
    BUSHES.push({ x, y: h, z, s: 0.5 + rng() * 0.9 });
  }
}

// ---------------------------------------------------------------- collision
// Pushes a circle (x,z,r) out of cabin walls/furniture, tree trunks and rocks.
// beast: skinwalkers can also clamber through smashed windows.
export function collide(x, z, r, beast = false) {
  for (let pass = 0; pass < 2; pass++) {
    for (const c of CABINS) {
      const dx = x - c.x, dz = z - c.z;
      if (dx * dx + dz * dz > 26 * 26) continue;
      let lx = dx * c.cos - dz * c.sin, lz = dx * c.sin + dz * c.cos;
      const bars = BARRIERS[c.i];
      for (const b of CABIN_COLLIDERS) {
        if (b.op !== undefined) {
          const st = bars[b.op];
          if (b.door && (!st.locked || st.hp <= 0)) continue;
          if (b.sill && beast && st.hp <= 0) continue;
        }
        const minx = b.x - b.w / 2, maxx = b.x + b.w / 2, minz = b.z - b.d / 2, maxz = b.z + b.d / 2;
        const px = Math.max(minx, Math.min(lx, maxx)), pz = Math.max(minz, Math.min(lz, maxz));
        const ox = lx - px, oz = lz - pz, d2 = ox * ox + oz * oz;
        if (d2 >= r * r) continue;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          lx = px + (ox / d) * r; lz = pz + (oz / d) * r;
        } else {
          const pl = lx - minx, pr = maxx - lx, pb = lz - minz, pf = maxz - lz;
          const m = Math.min(pl, pr, pb, pf);
          if (m === pl) lx = minx - r; else if (m === pr) lx = maxx + r;
          else if (m === pb) lz = minz - r; else lz = maxz + r;
        }
      }
      x = c.x + lx * c.cos + lz * c.sin;
      z = c.z - lx * c.sin + lz * c.cos;
    }
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const list = grid.get(gkey(cx + i, cz + j));
      if (!list) continue;
      for (const o of list) {
        const dx = x - o.x, dz = z - o.z, rr = r + o.r, d2 = dx * dx + dz * dz;
        if (d2 < rr * rr && d2 > 1e-8) {
          const d = Math.sqrt(d2);
          x = o.x + (dx / d) * rr; z = o.z + (dz / d) * rr;
        }
      }
    }
  }
  return [x, z];
}

// ---------------------------------------------------------------- helpers
export function randomLandPoint(rand = Math.random, minH = 2, maxH = 40) {
  for (let i = 0; i < 400; i++) {
    const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * ISLAND_RADIUS * 0.95;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = height(x, z);
    if (h >= minH && h <= maxH && !isInsideCabin(x, z)) return { x, y: h, z };
  }
  return { x: 0, y: height(0, 0), z: 0 };
}

export const SPAWNS = [];
for (const c of CABINS) {
  for (const lx of [-4, 0, 4]) {
    const [x, z] = cabinToWorld(c, lx, CABIN_D / 2 + 7);
    // camera yaw that looks away from the cabin door
    SPAWNS.push({ x, y: height(x, z), z, yaw: c.rot + Math.PI });
  }
}
