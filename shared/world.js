// Shared, deterministic description of the island.
// Imported by BOTH the Node server and the browser client so terrain height,
// cabins, trees and collisions are identical everywhere.

export const SEED = 7331;
export const ISLAND_RADIUS = 500;
export const TERRAIN_SIZE = 1520;
export const PLAYER_RADIUS = 0.4;

export const CABIN_W = 20;
export const CABIN_D = 14;
export const CABIN_H = 4.2;
export const WALL_T = 0.5;
export const ROOF_RISE = 3;
// two storeys: the upper floor is STOREY above the ground floor, the eaves are at CABIN_TOP
export const STOREY = 4.4;
export const CABIN_TOP = STOREY + CABIN_H;
// the staircase, in cabin space: it climbs along x from (x0, floor) to (x1, upper floor), between z0 and z1,
// under an open stairwell with a railing round it
export const STAIRS = { x0: -2.6, x1: 4.6, z0: -5.4, z1: -3.2 };
// how high the stairs are here (cabin space), from 0 to STOREY
export const stairRise = (lx) => STOREY * Math.max(0, Math.min(1, (lx - STAIRS.x0) / (STAIRS.x1 - STAIRS.x0)));
const inStairs = (lx, lz, pad = 0) => lx > STAIRS.x0 - pad && lx < STAIRS.x1 + pad && lz > STAIRS.z0 - pad && lz < STAIRS.z1 + pad;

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
  const cf = 1.5 / ISLAND_RADIUS; // the coastline scales with the island, hills keep their size
  const coast = (fbm(x * cf + 11, z * cf - 7, 5) - 0.5) * 0.45;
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
// Every cabin has 2 doors and 6 windows downstairs, and 6 more windows upstairs. They are barriers: doors can be
// barred from inside, windows are glazed and boarded up, and the skinwalker can smash any of them.
// lv: the storey (0 or 1).
// OPENINGS are in cabin-local space; n = outward normal.
export const OPENINGS = [];
export const DOOR_HP = 140;
export const WINDOW_HP = 90;
function opening(kind, axis, fixed, c, w, y0, y1, nx, nz) {
  const o = {
    i: OPENINGS.length, kind, axis, w, y0, y1, nx, nz, lv: y0 >= STOREY ? 1 : 0,
    x: axis === 'x' ? c : fixed, z: axis === 'x' ? fixed : c,
    max: kind === 'door' ? DOOR_HP : WINDOW_HP,
  };
  OPENINGS.push(o);
  return { c, w, y0, y1, op: o.i };
}

// Builds a wall out of boxes, leaving holes for doors / windows.
// base: the floor it stands on (0 downstairs, STOREY upstairs).
function wall(out, axis, fixed, from, to, openings, base = 0) {
  const H = base + CABIN_H, T = WALL_T;
  let cur = from;
  const push = (a, b, y0, y1, extra) => {
    if (b - a < 0.01 || y1 - y0 < 0.01) return;
    const mid = (a + b) / 2, len = b - a;
    const solid = y0 - base < 0.5;
    if (axis === 'x') out.push({ x: mid, z: fixed, w: len, d: T, y0, y1, mat: 'log', solid, ...extra });
    else out.push({ x: fixed, z: mid, w: T, d: len, y0, y1, mat: 'log', solid, ...extra });
  };
  for (const o of [...openings].sort((a, b) => a.c - b.c)) {
    const a = o.c - o.w / 2, b = o.c + o.w / 2;
    push(cur, a, base, H);
    push(a, b, base, o.y0, { op: o.op, sill: true }); // window sill: a skinwalker climbs over it once the window is gone
    push(a, b, o.y1, H);
    if (o.y0 === 0) {
      // the door leaf itself: solid while barred and intact
      const t = T * 0.5;
      if (axis === 'x') out.push({ x: o.c, z: fixed, w: o.w, d: t, y0: 0, y1: o.y1, mat: 'none', solid: true, op: o.op, door: true });
      else out.push({ x: fixed, z: o.c, w: t, d: o.w, y0: 0, y1: o.y1, mat: 'none', solid: true, op: o.op, door: true });
    }
    cur = b;
  }
  push(cur, to, base, H);
}

// Two wardrobes in every cabin, one on each floor, their doors facing into the room (nx, nz).
// A hunter can get in, shut the slatted doors and watch the room through the gaps.
// w: width along the wall, d: depth, h: height.
export const CLOSETS = [
  { x: CABIN_W / 2 - WALL_T - 0.5, z: 5.2, base: 0, nx: -1, nz: 0, w: 1.4, d: 1.0, h: 2.6 },
  { x: -CABIN_W / 2 + WALL_T + 0.5, z: -4.6, base: STOREY, nx: 1, nz: 0, w: 1.4, d: 1.0, h: 2.6 },
];
// where a closet is in the world: inside it (off 0), or off its doors by `off` metres; rot faces out of it
export function closetSpot(ci, k, off = 0) {
  const c = CABINS[ci], cl = CLOSETS[k];
  const [x, z] = cabinToWorld(c, cl.x + cl.nx * off, cl.z + cl.nz * off);
  const [ox, oz] = cabinToWorld(c, cl.x + cl.nx, cl.z + cl.nz), [cx, cz] = cabinToWorld(c, cl.x, cl.z);
  return { x, z, y: c.y + cl.base, rot: Math.atan2(ox - cx, oz - cz) };
}

function cabinParts() {
  const P = [];
  const W = CABIN_W, D = CABIN_D, H = CABIN_H, T = WALL_T;
  const box = (x, z, w, d, y0, y1, mat, solid = false) => P.push({ x, z, w, d, y0, y1, mat, solid });
  const fz = D / 2 - T / 2, bz = -D / 2 + T / 2, lx = -W / 2 + T / 2, rx = W / 2 - T / 2;
  const win = (axis, fixed, c, nx, nz, base = 0) => opening('window', axis, fixed, c, 2.2, base + 1.2, base + 2.6, nx, nz);

  // floor + porch
  box(0, 0, W + 0.2, D + 0.2, -0.6, 0.04, 'floor');
  box(0, D / 2 + 1.9, 12, 3.6, -0.6, 0.04, 'floor');
  // walls (front = +z has the main door, the west wall a back door)
  wall(P, 'x', fz, -W / 2, W / 2, [opening('door', 'x', fz, 0, 2.6, 0, 3, 0, 1), win('x', fz, -6, 0, 1), win('x', fz, 6, 0, 1)]);
  wall(P, 'x', bz, -W / 2, W / 2, [win('x', bz, -6, 0, -1), win('x', bz, 6, 0, -1)]);
  wall(P, 'z', lx, -D / 2 + T, D / 2 - T, [win('z', lx, -3, -1, 0), opening('door', 'z', lx, 3, 2.2, 0, 2.9, -1, 0)]);
  wall(P, 'z', rx, -D / 2 + T, D / 2 - T, [win('z', rx, -3, 1, 0), win('z', rx, 3, 1, 0)]);
  // the upper storey: its floor (with the stairwell left open), walls and windows
  const U = STOREY, S = STAIRS;
  const slab = (x0, x1, z0, z1) => P.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, y0: H, y1: U, mat: 'floor', ceil: true });
  slab(-W / 2 - 0.1, W / 2 + 0.1, S.z1, D / 2 + 0.1);
  slab(-W / 2 - 0.1, W / 2 + 0.1, -D / 2 - 0.1, S.z0);
  slab(-W / 2 - 0.1, S.x0, S.z0, S.z1);
  slab(S.x1, W / 2 + 0.1, S.z0, S.z1);
  wall(P, 'x', fz, -W / 2, W / 2, [win('x', fz, -6, 0, 1, U), win('x', fz, 6, 0, 1, U)], U);
  wall(P, 'x', bz, -W / 2, W / 2, [win('x', bz, -6, 0, -1, U), win('x', bz, 6, 0, -1, U)], U);
  wall(P, 'z', lx, -D / 2 + T, D / 2 - T, [win('z', lx, 1.5, -1, 0, U)], U);
  wall(P, 'z', rx, -D / 2 + T, D / 2 - T, [win('z', rx, 1.5, 1, 0, U)], U);
  // the stairs: steps to look at, one ramp to walk on
  const steps = 14;
  for (let i = 0; i < steps; i++) {
    const a = S.x0 + ((S.x1 - S.x0) * i) / steps, b = S.x0 + ((S.x1 - S.x0) * (i + 1)) / steps;
    box((a + b) / 2, (S.z0 + S.z1) / 2, b - a, S.z1 - S.z0, 0, (U * (i + 1)) / steps, 'wood');
  }
  P.push({ x: (S.x0 + S.x1) / 2, z: (S.z0 + S.z1) / 2, w: S.x1 - S.x0, d: S.z1 - S.z0, y0: 0, y1: U, mat: 'none', solid: true, ramp: true });
  // railing round the stairwell upstairs, open at the top of the stairs
  const rail = (x, z, w, d) => { box(x, z, w, d, U, U + 1.05, 'post', true); };
  rail((S.x0 + S.x1) / 2, S.z1 + 0.05, S.x1 - S.x0, 0.12);
  rail((S.x0 + S.x1) / 2, S.z0 - 0.05, S.x1 - S.x0, 0.12);
  rail(S.x0 - 0.05, (S.z0 + S.z1) / 2, 0.12, S.z1 - S.z0 + 0.2);
  // a bare room up there: two cots and some crates
  for (const x of [-2.6, 2.6]) {
    box(x, 5.4, 4.2, 2.0, U, U + 0.55, 'wood', true);
    box(x, 5.4, 4.0, 1.8, U + 0.55, U + 0.72, 'cloth');
  }
  box(8.6, -1.2, 1.2, 1.2, U, U + 1.2, 'crate', true);
  box(-8.6, -1.0, 1.0, 1.0, U, U + 1.0, 'crate', true);
  // the wardrobes: solid, and nothing can see into them (models.js draws them)
  for (const [k, cl] of CLOSETS.entries()) P.push({ x: cl.x, z: cl.z, w: cl.nx ? cl.d : cl.w, d: cl.nx ? cl.w : cl.d, y0: cl.base, y1: cl.base + cl.h, mat: 'none', solid: true, closet: k });
  // corner posts
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(sx * W / 2, sz * D / 2, 0.8, 0.8, 0, CABIN_TOP + 0.2, 'post', true);
  // fireplace + chimney
  const hz = -D / 2 + T;
  box(0, hz + 0.6, 3.2, 1.2, 0, 1.7, 'stone', true);
  box(0, hz + 1.22, 1.6, 0.06, 0.25, 1.1, 'ember');
  box(0, hz + 0.7, 3.6, 1.4, 1.7, 1.9, 'wood');
  box(0, hz + 0.4, 1.6, 1.0, 1.9, CABIN_TOP + ROOF_RISE + 1.2, 'stone', true);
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
  for (const sx of [-1, 1]) box(sx * 4.3, D / 2 + 3.5, 0.3, 0.3, 0, 3.1, 'post', true);
  box(0, D / 2 + 1.9, 12.8, 4.0, 3.1, 3.3, 'roofwood');
  return P;
}

export const CABIN_PARTS = cabinParts();
export const LANTERN = { x: -4, y: 1.35, z: 0.5 };
export const FIRE = { x: 0, y: 0.7, z: -CABIN_D / 2 + WALL_T + 1.4 };
// where a coil of rope can hang: on the east wall, between the two side windows
export const ROPE_HOOK = { x: CABIN_W / 2 - WALL_T - 0.12, y: 1.7, z: 0.4 };
const CABIN_COLLIDERS = CABIN_PARTS.filter((p) => p.solid);
const CABIN_BLINDS = CABIN_PARTS.filter((p) => p.door || p.mat === 'log' || p.mat === 'stone' || p.ceil || p.closet !== undefined);
const STAIR_RAMP = CABIN_PARTS.find((p) => p.ramp);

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
  return { x, z, y: c.y + (o.lv ? STOREY : 0), ox, oz, ix, iz, o };
}

export function isInsideCabin(x, z) {
  for (const c of CABINS) {
    const dx = x - c.x, dz = z - c.z;
    const lx = dx * c.cos - dz * c.sin, lz = dx * c.sin + dz * c.cos;
    if (Math.abs(lx) < CABIN_W / 2 && Math.abs(lz) < CABIN_D / 2) return true;
  }
  return false;
}

// Is the straight line a->b cut off by a hill or by a cabin wall?
export function sightBlocked(ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const n = Math.max(6, Math.min(24, Math.ceil(Math.hypot(dx, dz) / 7)));
  for (let i = 1; i < n; i++) {
    const k = i / n;
    if (height(ax + dx * k, az + dz * k) > ay + dy * k + 0.2) return true;
  }
  const len2 = dx * dx + dz * dz || 1e-9;
  for (const c of CABINS) {
    const k = Math.max(0, Math.min(1, ((c.x - ax) * dx + (c.z - az) * dz) / len2));
    if (Math.hypot(ax + dx * k - c.x, az + dz * k - c.z) > 14) continue;
    const [lx, lz] = toLocal(c, ax, az), [mx, mz] = toLocal(c, bx, bz);
    const o = [lx, ay - c.y, lz], d = [mx - lx, dy, mz - lz];
    for (const b of CABIN_BLINDS) {
      if (b.door) { const st = BARRIERS[c.i][b.op]; if (!st.locked || st.hp <= 0) continue; }
      const lo = [b.x - b.w / 2, b.y0, b.z - b.d / 2], hi = [b.x + b.w / 2, b.y1, b.z + b.d / 2];
      let t0 = 0, t1 = 1;
      for (let a = 0; a < 3 && t0 <= t1; a++) {
        if (Math.abs(d[a]) < 1e-9) { if (o[a] < lo[a] || o[a] > hi[a]) t0 = 2; continue; }
        const u = (lo[a] - o[a]) / d[a], v = (hi[a] - o[a]) / d[a];
        t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
      }
      if (t0 <= t1) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------- props
const CELL = 10;
const grid = new Map(), pebbles = new Map();
grid.near = new Map(); pebbles.near = new Map();
const gkey = (ix, iz) => ix * 10007 + iz;
function put(map, o) {
  const k = gkey(Math.floor(o.x / CELL), Math.floor(o.z / CELL));
  if (!map.has(k)) map.set(k, []);
  map.get(k).push(o);
  map.near.clear();
}
// Everything in this cell and the eight around it. Asked thousands of times a second, so each answer is kept.
function around(map, x, z) {
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), k = gkey(cx, cz);
  let list = map.near.get(k);
  if (!list) {
    list = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) list.push(...(map.get(gkey(cx + i, cz + j)) || []));
    map.near.set(k, list);
  }
  return list;
}
// Something solid seen from above: an ellipse with half-axes a, b turned by rot. top: world height of its tip.
function addCollider(x, z, a, b = a, rot = 0, top = Infinity) {
  const o = { x, z, a, b, r: Math.max(a, b), cos: Math.cos(rot), sin: Math.sin(rot), top };
  put(grid, o);
  return o;
}

function nearCabin(x, z, pad) {
  for (const c of CABINS) if (Math.hypot(x - c.x, z - c.z) < FLAT_R + pad) return true;
  return false;
}

// is anything solid (tree, boulder) closer than r to this spot?
function crowded(x, z, r) {
  const n = Math.ceil(r / CELL), cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    for (const o of grid.get(gkey(cx + i, cz + j)) || []) if (Math.hypot(o.x - x, o.z - z) < r + o.r) return true;
  }
  return false;
}

export const TREES = [];  // {x,y,z,s,type,rot}
export const ROCKS = [];  // {x,y,z,s,rot,v,tx,tz,k:[x,y,z stretch],tone}
export const BUSHES = []; // {x,y,z,s}
// Rock shapes, modelled in world3d.js. Every shape has two castings, used by turns (index % 2).
// Each one lists [half length, half width, height] of a stone of size 1, measured on the real model.
export const ROCK_KINDS = [
  { name: 'boulder', cast: [[1.15, 0.86, 0.8], [1.06, 0.95, 0.77]] }, { name: 'block', cast: [[0.88, 0.73, 0.84], [1.0, 0.8, 0.79]] },
  { name: 'slab', cast: [[1.17, 0.95, 0.35], [1.21, 1.0, 0.36]] }, { name: 'crag', cast: [[0.72, 0.56, 1.14], [0.7, 0.7, 1.2]] },
  { name: 'cobble', cast: [[1.04, 0.92, 0.64], [1.01, 0.9, 0.73]] }, { name: 'shard', cast: [[0.9, 0.62, 0.49], [1.0, 0.56, 0.52]] },
];
export const ROCK_LIFT = 0.2;    // a stone's centre sits this far (times its size) above its y
const STEP_OVER = 0.32;          // anything lower than this is stepped on, not walked around

{
  const rng = mulberry32(SEED * 3 + 1);
  const area = (ISLAND_RADIUS / 250) ** 2; // keep the woods as dense as they were on the small island
  for (let tries = 0; tries < 12000 * area && TREES.length < 1100 * area; tries++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * ISLAND_RADIUS * 1.05;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = height(x, z);
    if (h < 2.2 || h > 46) continue;
    if (nearCabin(x, z, 4)) continue;
    const slope = Math.abs(height(x + 1, z) - height(x - 1, z)) + Math.abs(height(x, z + 1) - height(x, z - 1));
    if (slope > 2.4) continue;
    const forest = fbm(x * 0.012 + 3, z * 0.012 - 9, 3);
    if (forest < 0.47 && rng() > 0.12) continue;
    const s = 1 + rng() * 0.65;
    const roll = rng();
    const type = h > 32 ? (roll < 0.7 ? 0 : 2) : roll < 0.62 ? 0 : roll < 0.9 ? 1 : 2;
    TREES.push({ x, y: h, z, s, type, rot: rng() * Math.PI * 2 });
    const trunk = addCollider(x, z, 0.3 * s + 0.03, undefined, 0, h + 2.5 * s);
    if (type < 2) Object.assign(trunk, { crown: (type ? 2.2 : 1.9) * s, under: 2.8 * s - 0.15 }); // dead trees have no crown
  }

  // Rocks come in formations: a big stone (or two) with smaller ones leaning on it and rubble
  // around its foot, all sunk into the ground and tilted with the slope.
  const stone = (x, z, s, v, tone, tilt = 0.25) => {
    const h = height(x, z);
    if (h < -0.4 || nearCabin(x, z, 2)) return;
    const e = Math.max(0.5, s * 0.6);
    const gx = (height(x + e, z) - height(x - e, z)) / (2 * e), gz = (height(x, z + e) - height(x, z - e)) / (2 * e);
    const size = ROCK_KINDS[v].cast[ROCKS.length % 2];
    const r = {
      x, y: h - s * (0.1 + Math.min(0.35, Math.hypot(gx, gz) * 0.4)), z, s, v, tone, rot: rng() * Math.PI * 2,
      tx: Math.atan(gz) * 0.7 + (rng() - 0.5) * tilt, tz: -Math.atan(gx) * 0.7 + (rng() - 0.5) * tilt,
      k: [0.88 + rng() * 0.3, 0.85 + rng() * 0.35, 0.88 + rng() * 0.3],
    };
    ROCKS.push(r);
    const top = r.y + s * (ROCK_LIFT + size[2] * r.k[1]), a = size[0] * s * r.k[0], b = size[1] * s * r.k[2];
    if (top - h < 0.05) return;
    if (top - h < STEP_OVER) { put(pebbles, { x, z, r: Math.max(a, b) + 0.12, up: top - h }); return; }
    // it leans, so what you bump into is not quite above its centre
    const lx = -Math.sin(r.tz) * size[2] * s * 0.5, lz = Math.sin(r.tx) * size[2] * s * 0.5, more = Math.hypot(lx, lz) * 0.5;
    addCollider(x + lx, z + lz, a + more, b + more, r.rot, top);
  };
  let groups = 0;
  for (let tries = 0; tries < 4000 * area && groups < 46 * area; tries++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * ISLAND_RADIUS * 1.02;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = height(x, z);
    if (h < 0.1 || nearCabin(x, z, 6)) continue;
    const slope = Math.abs(height(x + 2, z) - height(x - 2, z)) + Math.abs(height(x, z + 2) - height(x, z - 2));
    // stones belong on the shore, on steep ground and up on the hills; the meadows get only a few
    if (rng() > (h < 2.2 ? 0.8 : h > 24 ? 0.85 : 0.18 + slope * 0.22)) continue;
    const big = 1.1 + Math.pow(rng(), 1.6) * 2.3;
    if (crowded(x, z, big + 0.6)) continue;
    groups++;
    const tone = rng(), roll = rng();
    const main = roll < 0.4 ? 0 : roll < 0.68 ? 1 : roll < 0.84 ? 3 : 2;
    stone(x, z, big, main, tone, 0.2);
    let dir = rng() * Math.PI * 2;
    const mids = 1 + Math.floor(rng() * 3.4);
    for (let i = 0; i < mids; i++) {
      const s = big * (0.34 + rng() * 0.36), d = (big + s) * (0.62 + rng() * 0.2);
      dir += 0.9 + rng() * 1.5;
      stone(x + Math.cos(dir) * d, z + Math.sin(dir) * d, s, [0, 1, 2, 5][Math.floor(rng() * 4)], tone, 0.7);
    }
    const bits = 4 + Math.floor(rng() * 6);
    for (let i = 0; i < bits; i++) {
      const d = big * (0.95 + Math.pow(rng(), 1.5) * 1.3), t = rng() * Math.PI * 2;
      stone(x + Math.cos(t) * d, z + Math.sin(t) * d, 0.12 + rng() * 0.3, rng() < 0.7 ? 4 : 5, tone, 1.2);
    }
  }

  for (let tries = 0; tries < 6000 * area && BUSHES.length < 800 * area; tries++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * ISLAND_RADIUS;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = height(x, z);
    if (h < 1.8 || h > 40 || nearCabin(x, z, 1)) continue;
    const s = 0.5 + rng() * 0.9, t = x * 13.1; // t: the turn world3d.js gives it
    BUSHES.push({ x, y: h, z, s });
    addCollider(x, z, 0.6 * s, undefined, 0, h + 1.1 * s);
    addCollider(x + (0.5 * Math.cos(t) + 0.2 * Math.sin(t)) * s, z + (0.2 * Math.cos(t) - 0.5 * Math.sin(t)) * s, 0.42 * s, undefined, 0, h + 0.8 * s);
  }
}

// ---------------------------------------------------------------- collision
// Where feet end up: the ground, or the small stones lying on it.
// What it stands on. y: where its feet are now, inside a cabin that picks the floor (or stair) it is on:
// the highest one no more than a step above its feet. Without y it is always the ground floor.
export function footing(x, z, y) {
  let up = 0;
  for (const p of around(pebbles, x, z)) {
    const d2 = ((x - p.x) ** 2 + (z - p.z) ** 2) / (p.r * p.r);
    if (d2 < 1) up = Math.max(up, p.up * (1 - d2 * d2));
  }
  const g = height(x, z) + up;
  if (y === undefined) return g;
  const ci = cabinAt(x, z, 0.3);
  if (ci < 0) return g;
  const c = CABINS[ci], [lx, lz] = toLocal(c, x, z), ly = y - c.y;
  let best = g;
  const consider = (h) => { if (h <= ly + 0.65 && c.y + h > best) best = c.y + h; };
  if (!inStairs(lx, lz)) consider(STOREY);
  else consider(stairRise(lx));
  return best;
}
// which storey a body at height y is on, in the cabin around (x,z): 0 downstairs (or outside), 1 upstairs.
export function storeyAt(x, z, y) {
  const ci = cabinAt(x, z, 0.3);
  return ci >= 0 && y - CABINS[ci].y > STOREY * 0.75 ? 1 : 0;
}

// Pushes a circle (x,z,r) out of cabin walls/furniture, tree trunks, rocks and bushes.
// beast: skinwalkers can also clamber through smashed windows.
// y: where its feet are (cabins have two storeys); without it, the ground floor.
export function collide(x, z, r, beast = false, y) {
  for (let pass = 0; pass < 2; pass++) {
    for (const c of CABINS) {
      const dx = x - c.x, dz = z - c.z;
      if (dx * dx + dz * dz > 26 * 26) continue;
      let lx = dx * c.cos - dz * c.sin, lz = dx * c.sin + dz * c.cos;
      const bars = BARRIERS[c.i], ly = y === undefined ? 0 : y - c.y;
      for (const b of CABIN_COLLIDERS) {
        // only what is at the height of its body: from a step above its feet to above its head
        if (b.ramp) { if (ly + 0.65 >= stairRise(Math.min(lx, b.x + b.w / 2))) continue; }
        else if (b.y1 <= ly + 0.3 || b.y0 >= ly + 1.6) continue;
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
    for (const o of around(grid, x, z)) {
      const dx = x - o.x, dz = z - o.z;
      if (dx * dx + dz * dz >= (r + o.r) ** 2) continue;
      const lx = dx * o.cos - dz * o.sin, lz = dx * o.sin + dz * o.cos;
      const q = Math.hypot(lx / (o.a + r), lz / (o.b + r));
      if (q >= 1) continue;
      if (q < 1e-4) { x += o.b + r; continue; }
      x = o.x + dx / q; z = o.z + dz / q;
    }
  }
  return [x, z];
}

// ---- whole bodies
// A body is a few circles seen from above: [how far ahead of its centre, radius, how far to its right].
// Sizes are measured on the models, so heads, rumps and antlers stay out of things too.
export const BODIES = {
  human: [[0, PLAYER_RADIUS]],
  deer: [[-0.48, 0.34], [0.3, 0.34], [1.12, 0.34]],
  buck: [[-0.48, 0.34], [0.3, 0.34], [1.02, 0.42]],
  buckGrazing: [[-0.4, 0.34], [0.35, 0.36], [1.35, 0.42]],
  beast: [[0, 0.6], [1.35, 0.65]],
  crawling: [[0, 0.75], [1.4, 0.9], [-1.2, 0.6]], // on all fours: indoors and under the trees
  // lying on their side
  carcass: [[-0.45, 0.4], [0.35, 0.42], [1.1, 0.34], [-0.35, 0.3, 0.65], [0.4, 0.3, 0.65]],
  remains: [[0.2, 0.5]],
  fallen: [[0.15, 1.1, 1.1], [0.1, 1.3, 0], [0.15, 1.5, -1.1], [0.2, 1.3, -1.9]],
};
const spotOf = (x, z, rot, [o, , s = 0]) => [x + Math.sin(rot) * o + Math.cos(rot) * s, z + Math.cos(rot) * o - Math.sin(rot) * s];

// Moves a body out of everything solid. With turn, a bumped head also swings the body away from the
// obstacle, so an animal steers around a tree instead of pushing against it. Returns [x, z, rot].
export function collideBody(x, z, rot, plan, { beast = false, turn = false, passes = 2, y } = {}) {
  for (let pass = 0; pass < passes; pass++) {
    let moved = false;
    for (const spot of plan) {
      const [sx, sz] = spotOf(x, z, rot, spot);
      const [cx, cz] = collide(sx, sz, spot[1], beast, y);
      if (cx === sx && cz === sz) continue;
      moved = true;
      if (turn && spot[0] > 0.2) {
        const side = (cx - sx) * Math.cos(rot) - (cz - sz) * Math.sin(rot);
        rot += Math.max(-0.12, Math.min(0.12, (side / spot[0]) * 0.6));
      }
      const [nx, nz] = spotOf(0, 0, rot, spot);
      x = cx - nx; z = cz - nz;
    }
    if (!moved) break;
  }
  return [x, z, rot];
}

// How far body a has to move to stop touching body b: [dx, dz], or null when they don't touch.
export function bodyPush(ax, az, arot, aplan, bx, bz, brot, bplan) {
  let best = null, deepest = 1e-3;
  for (const p of aplan) {
    const [px, pz] = spotOf(ax, az, arot, p);
    for (const q of bplan) {
      const [qx, qz] = spotOf(bx, bz, brot, q);
      const dx = px - qx, dz = pz - qz, d = Math.hypot(dx, dz), deep = p[1] + q[1] - d;
      if (deep <= deepest) continue;
      deepest = deep;
      best = d > 1e-3 ? [(dx / d) * deep, (dz / d) * deep] : [deep, 0];
    }
  }
  return best;
}

// Room for a body that is about to fall over here: the nearest spot and direction where it doesn't
// end up inside something. Returns [x, z, rot].
// How a body lies on uneven ground without sinking in: the plane that fits best under all of it.
// tilt and lean are rotations around the body's own x and z axes, y is where its middle ends up.
export function layOn(x, z, rot, plan) {
  const pts = [];
  for (const [o, r, s = 0] of plan) for (const [da, ds] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
    const a = o + da * 0.9, b = s + ds * 0.9, [px, pz] = spotOf(x, z, rot, [a, 0, b]);
    pts.push([a, b, height(px, pz)]);
  }
  const mean = (i) => pts.reduce((sum, p) => sum + p[i], 0) / pts.length, A = mean(0), B = mean(1), H = mean(2);
  let aa = 0, bb = 0, ab = 0, ah = 0, bh = 0;
  for (const [a, b, h] of pts) { aa += (a - A) ** 2; bb += (b - B) ** 2; ab += (a - A) * (b - B); ah += (a - A) * (h - H); bh += (b - B) * (h - H); }
  const det = aa * bb - ab * ab || 1, ka = (ah * bb - bh * ab) / det, kb = (bh * aa - ah * ab) / det;
  let lift = 0;
  for (const [a, b, h] of pts) lift = Math.max(lift, h - H - ka * (a - A) - kb * (b - B) - 0.04);
  return { tilt: -Math.atan(ka), lean: Math.atan(kb * Math.cos(Math.atan(ka))), y: H - ka * A - kb * B + lift, lift };
}

export function settle(x, z, rot, plan) {
  let best = null, bs = Infinity;
  for (let i = 0; i < 16; i++) {
    const a = rot + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 8);
    const [px, pz] = collideBody(x, z, a, plan, { passes: 5 });
    let inside = 0;
    for (const spot of plan) {
      const [sx, sz] = spotOf(px, pz, a, spot), [cx, cz] = collide(sx, sz, spot[1]);
      inside += Math.hypot(cx - sx, cz - sz);
    }
    const score = inside * 12 + Math.hypot(px - x, pz - z) + Math.abs(a - rot) * 0.2 + layOn(px, pz, a, plan).lift;
    if (score < bs) { bs = score; best = [px, pz, a]; }
    if (score < 0.05) break;
  }
  return best;
}

// ---- how much room there is
// Distance to the first solid thing straight ahead (dx,dz: unit vector) at world height y, up to max.
// Open doorways and window holes count as free.
const CABIN_SOLIDS = CABIN_PARTS.filter((p) => p.mat !== 'floor' && p.mat !== 'rug');
export function reach(x, z, dx, dz, y, max) {
  let free = max;
  for (const o of around(grid, x, z)) {
    if (o.top < y || Math.hypot(o.x - x, o.z - z) > max + o.r) continue;
    const px = x - o.x, pz = z - o.z;
    const ox = (px * o.cos - pz * o.sin) / o.a, oz = (px * o.sin + pz * o.cos) / o.b;
    const vx = (dx * o.cos - dz * o.sin) / o.a, vz = (dx * o.sin + dz * o.cos) / o.b;
    const a = vx * vx + vz * vz, b = ox * vx + oz * vz, c = ox * ox + oz * oz - 1, q = b * b - a * c;
    if (q <= 0) continue;
    const t = (-b - Math.sqrt(q)) / a;
    if (t > -0.3 && t < free) free = Math.max(0, t);
  }
  for (const c of CABINS) {
    if (Math.hypot(x - c.x, z - c.z) > 17 + max) continue;
    const [lx, lz] = toLocal(c, x, z), vx = dx * c.cos - dz * c.sin, vz = dx * c.sin + dz * c.cos, ly = y - c.y;
    for (const b of CABIN_SOLIDS) {
      if (ly < b.y0 || ly > b.y1) continue;
      if (b.door) { const st = BARRIERS[c.i][b.op]; if (!st.locked || st.hp <= 0) continue; }
      let t0 = 0, t1 = free;
      for (const [o, v, lo, hi] of [[lx, vx, b.x - b.w / 2, b.x + b.w / 2], [lz, vz, b.z - b.d / 2, b.z + b.d / 2]]) {
        if (Math.abs(v) < 1e-9) { if (o < lo || o > hi) t0 = Infinity; continue; }
        t0 = Math.max(t0, Math.min((lo - o) / v, (hi - o) / v)); t1 = Math.min(t1, Math.max((lo - o) / v, (hi - o) / v));
      }
      if (t0 < t1 && t0 < free) free = t0;
    }
  }
  return free;
}

// Height above the floor of whatever is overhead: branches, porch roof, door lintel, beams. Infinity in the open.
// pad widens it, for things that have to start ducking before they get there.
export function headroom(x, z, pad = 0) {
  for (const c of CABINS) {
    const [lx, lz] = toLocal(c, x, z), ax = Math.abs(lx);
    if (ax > CABIN_W / 2 + 1 + pad || Math.abs(lz) > CABIN_D / 2 + 4 + pad) continue;
    for (const o of OPENINGS) {
      const along = o.axis === 'x' ? lx - o.x : lz - o.z, off = o.axis === 'x' ? lz - o.z : lx - o.x;
      if (Math.abs(along) < o.w / 2 && Math.abs(off) < WALL_T / 2 + 0.3 + pad) return o.y1;
    }
    if (lz > CABIN_D / 2 && ax < 6.4 + pad && lz < CABIN_D / 2 + 3.9 + pad) return 3.1;
    if (ax < CABIN_W / 2 + pad && Math.abs(lz) < CABIN_D / 2 + pad) return CABIN_H;
  }
  let low = Infinity;
  for (const o of around(grid, x, z)) if (o.crown && o.under < low && Math.hypot(o.x - x, o.z - z) < o.crown + pad) low = o.under;
  return low;
}
// A skinwalker upright is six metres of antlers: does it have to go on all fours here?
export const cramped = (x, z) => headroom(x, z, 1.8) < 6.5;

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
