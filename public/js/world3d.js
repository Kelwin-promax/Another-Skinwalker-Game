// Island scenery: terrain, water, forest, rocks, cabins, sky and day/night lighting.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import * as W from '/shared/world.js';
import { makeCabin } from './models.js';
import { surface, foliage, needleTexture, leafTexture, wind, NOISE, LIGHTWEIGHT } from './surface.js';

const C = (hex) => new THREE.Color(hex);

// The ground is cut into tiles so that only the ones in view are drawn, and a rifle shot only has to
// be tested against the few it passes over.
const TILES = 8, TILE_SEG = 58;
function buildTerrain() {
  const group = new THREE.Group(), size = W.TERRAIN_SIZE / TILES;
  const material = surface(new THREE.MeshLambertMaterial({ vertexColors: true }), { scale: [0.23, 0.23, 0.23], tint: 0.75, bump: 0.07, world: true, dirt: 0.85 });
  for (let i = 0; i < TILES; i++) for (let j = 0; j < TILES; j++) {
    group.add(terrainTile((i + 0.5) * size - W.TERRAIN_SIZE / 2, (j + 0.5) * size - W.TERRAIN_SIZE / 2, size, material));
  }
  return group;
}

// Height of the drawn ground, which is flat between the corners of the mesh while W.height() is not.
// Things painted on it (blood) need this one. n: receives the surface normal.
const STEP = W.TERRAIN_SIZE / (TILES * TILE_SEG);
export function groundAt(x, z, n) {
  const gx = (x + W.TERRAIN_SIZE / 2) / STEP, gz = (z + W.TERRAIN_SIZE / 2) / STEP;
  const ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz;
  const at = (i, j) => W.height((ix + i) * STEP - W.TERRAIN_SIZE / 2, (iz + j) * STEP - W.TERRAIN_SIZE / 2);
  const b = at(0, 1), d = at(1, 0);
  let y, sx, sz;
  if (fx + fz < 1) { const a = at(0, 0); sx = d - a; sz = b - a; y = a + sx * fx + sz * fz; }
  else { const c = at(1, 1); sx = c - b; sz = c - d; y = c - sx * (1 - fx) - sz * (1 - fz); }
  if (n) n.set(-sx / STEP, 1, -sz / STEP).normalize();
  return y;
}

function terrainTile(cx, cz, size, material) {
  const sample = () => {
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (W.height(cx + (a * size) / 4, cz + (b * size) / 4) > -15.5) return TILE_SEG;
    return 1; // open sea bed: flat
  };
  const seg = sample();
  const base = new THREE.PlaneGeometry(size, size, seg, seg);
  base.rotateX(-Math.PI / 2);
  base.translate(cx, 0, cz);
  const pos = base.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, W.height(pos.getX(i), pos.getZ(i)));
  base.deleteAttribute('uv');
  const geo = base, e = size / seg;
  // normals from the height field itself, so tiles meet without a seam
  if (seg > 1) for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), nx = W.height(x - e, z) - W.height(x + e, z), nz = W.height(x, z - e) - W.height(x, z + e), l = Math.hypot(nx, 2 * e, nz);
    geo.attributes.normal.setXYZ(i, nx / l, (2 * e) / l, nz / l);
  }
  const p = geo.attributes.position, nrm = geo.attributes.normal;
  const colors = new Float32Array(p.count * 3);
  const sand = C(0x8f8468), wetSand = C(0x57503f), grassA = C(0x2c3620), grassB = C(0x454a2b), dry = C(0x5c5636);
  const rock = C(0x47443f), rock2 = C(0x5a554c), under = C(0x2f3129);
  const col = new THREE.Color(), S = W.smoothstep;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), ny = nrm.getY(i);
    col.copy(grassA).lerp(grassB, W.fbm(x * 0.03, z * 0.03, 2));
    col.lerp(dry, S(26, 36, y)).lerp(rock2, 1 - S(0.83, 0.9, ny)).lerp(rock, 1 - S(0.7, 0.8, ny));
    col.lerp(sand, 1 - S(1.4, 2.6, y)).lerp(wetSand, 1 - S(0.2, 1.0, y)).lerp(under, 1 - S(-1, 0, y));
    colors[i * 3] = col.r; colors[i * 3 + 1] = col.g; colors[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.userData.type = 'terrain';
  return mesh;
}

function buildWater() {
  const geo = new THREE.PlaneGeometry(2400, 2400, 90, 90);
  geo.rotateX(-Math.PI / 2);
  const time = { value: 0 }, material = new THREE.MeshStandardMaterial({ color: 0x16242a, transparent: true, opacity: 0.93, roughness: 0.16, metalness: 0.2 });
  material.onBeforeCompile = (sh) => { // ripples
    sh.uniforms.wT = time; sh.uniforms.wN = { value: NOISE };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position.xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vW; uniform float wT; uniform sampler2D wN;
      float ripple( vec2 p ) { return texture2D( wN, p * 0.05 + wT * vec2( 0.012, 0.007 ) ).r + texture2D( wN, p.yx * 0.021 - wT * vec2( 0.006, 0.01 ) ).b; }`)
      .replace('#include <normal_fragment_maps>', `float w0 = ripple( vW );
      normal = normalize( normal + mat3( viewMatrix ) * vec3( w0 - ripple( vW + vec2( 0.4, 0.0 ) ), 0.0, w0 - ripple( vW + vec2( 0.0, 0.4 ) ) ) * 0.9 );`);
  };
  const m = new THREE.Mesh(geo, material);
  m.position.y = 0;
  const base = Float32Array.from(geo.attributes.position.array);
  m.userData.animate = (t) => {
    time.value = t;
    const a = geo.attributes.position.array;
    for (let i = 0; i < a.length; i += 3) {
      const x = base[i], z = base[i + 2];
      a[i + 1] = Math.sin(x * 0.05 + t * 0.9) * 0.22 + Math.cos(z * 0.06 + t * 0.7) * 0.22;
    }
    geo.attributes.position.needsUpdate = true;
  };
  return m;
}

function instanced(geo, material, items, makeMatrix, shadow = true) {
  const im = new THREE.InstancedMesh(geo, material, items.length);
  const m4 = new THREE.Matrix4();
  items.forEach((it, i) => { makeMatrix(it, m4); im.setMatrixAt(i, m4); });
  im.instanceMatrix.needsUpdate = true;
  im.castShadow = shadow;
  im.receiveShadow = true;
  im.computeBoundingSphere();
  return im;
}

// Same thing split over a coarse grid, so whole stretches of forest behind you cost nothing.
const SECTOR = 170;
function sectors(geo, material, items, makeMatrix, shadow, each) {
  const cells = new Map();
  for (const it of items) {
    const k = Math.floor(it.x / SECTOR) + ',' + Math.floor(it.z / SECTOR);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(it);
  }
  return [...cells.values()].map((list) => {
    const im = instanced(geo, material, list, makeMatrix, shadow);
    if (each) list.forEach((it, i) => each(im, it, i));
    return im;
  });
}

function trs(x, y, z, ry, s, out) {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry);
  return out.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s, s));
}

// Cards of foliage: quads with their own normals, so the crown is lit as one soft volume.
//   list: [{ at, dir (along the bough), side, w, l, dark }]
function cards(list, centre) {
  const pos = [], nrm = [], uv = [], col = [], idx = [], v = new THREE.Vector3(), n = new THREE.Vector3();
  for (const q of list) {
    const b = pos.length / 3;
    for (const [s, t] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
      v.copy(q.at).addScaledVector(q.side, (s * q.w) / 2).addScaledVector(q.dir, t * q.l);
      pos.push(v.x, v.y, v.z);
      n.copy(v).sub(centre); n.y = Math.abs(n.y) * 0.4 + 0.9; n.normalize();
      nrm.push(n.x, n.y, n.z); uv.push((s + 1) / 2, t);
      const k = q.dark * (q.flat ? 1 : 0.5 + t * 0.5);
      col.push(k, k, k);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}
const UP = new THREE.Vector3(0, 1, 0), vec = (x, y, z) => new THREE.Vector3(x, y, z);
function firCrown() {
  const r = W.mulberry32(21), list = [], tiers = LIGHTWEIGHT ? 7 : 10;
  for (let i = 0; i < tiers; i++) {
    const k = i / (tiers - 1), y = 3.5 + k * 4.5, len = (2.3 - k * 1.75) * (0.85 + r() * 0.3), n = k > 0.85 ? 4 : LIGHTWEIGHT ? 5 : 6, turn = r() * 6.28;
    for (let j = 0; j < n; j++) {
      const a = turn + (j / n) * 6.28 + (r() - 0.5) * 0.4, droop = -0.32 + k * 0.7 + (r() - 0.5) * 0.15;
      const dir = vec(Math.cos(a), droop, Math.sin(a)).normalize(), side = vec(-Math.sin(a), 0, Math.cos(a)), q = { at: vec(0, y, 0), dir, l: len, dark: 0.6 + k * 0.4 };
      list.push({ ...q, side, w: len * 0.95 });
      if (!LIGHTWEIGHT) list.push({ ...q, side: vec(0, 0, 0).crossVectors(dir, side), w: len * 0.6 }); // what hangs below the bough
    }
  }
  for (const a of [0, 1.57]) list.push({ at: vec(0, 7.3, 0), dir: UP, side: vec(Math.cos(a), 0, Math.sin(a)), l: 1.6, w: 0.8, dark: 1 });
  return cards(list, vec(0, 4.5, 0));
}
// clumps: [x, y, z, radius]
function leafCrown(clumps, per, seed) {
  const r = W.mulberry32(seed), list = [], centre = vec(0, 0, 0);
  let top = -Infinity, low = Infinity;
  for (const [x, y, z, s] of clumps) { centre.add(vec(x, y, z).divideScalar(clumps.length)); top = Math.max(top, y + s); low = Math.min(low, y - s); }
  for (const [x, y, z, s] of clumps) for (let i = 0; i < per; i++) {
    const u = r() * 1.7 - 0.7, a = r() * 6.28, q = Math.sqrt(Math.max(0, 1 - u * u)), n = vec(Math.cos(a) * q, u, Math.sin(a) * q);
    const side = vec(0, 0, 0).crossVectors(Math.abs(n.y) > 0.9 ? vec(1, 0, 0) : UP, n).normalize(), dir = vec(0, 0, 0).crossVectors(n, side), w = s * (1.15 + r() * 0.35);
    const at = vec(x, y, z).addScaledVector(n, s * 0.62).addScaledVector(dir, -w / 2);
    list.push({ at, dir, side, w, l: w, flat: true, dark: 0.45 + 0.55 * Math.min(1, Math.max(0, (at.y + w / 2 - low) / (top - low))) });
  }
  return cards(list, centre.setY(low));
}
// bare wood, tapering along a crooked line
function limb(pts, r0, r1, sides = 6) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => vec(...p))), seg = pts.length * 2, g = new THREE.TubeGeometry(curve, seg, 1, sides, false);
  const p = g.attributes.position, c = vec(0, 0, 0), v = vec(0, 0, 0);
  for (let i = 0; i < p.count; i++) {
    const t = Math.floor(i / (sides + 1)) / seg;
    curve.getPointAt(t, c);
    v.fromBufferAttribute(p, i).sub(c).multiplyScalar(r0 + (r1 - r0) * t).add(c);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

function buildForest(group, solids) {
  const pines = W.TREES.filter((t) => t.type === 0);
  const broads = W.TREES.filter((t) => t.type === 1);
  const deads = W.TREES.filter((t) => t.type === 2);
  // even the smallest tree keeps its branches above a hunter's head and a deer's ears
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.3, 3.4, 6); trunkGeo.translate(0, 1.7, 0);
  const pineGeo = mergeGeometries([
    new THREE.ConeGeometry(1.9, 3.2, 7).translate(0, 4.4, 0),
    new THREE.ConeGeometry(1.5, 2.8, 7).translate(0, 5.9, 0),
    new THREE.ConeGeometry(1.0, 2.4, 7).translate(0, 7.2, 0),
  ]);
  const broadGeo = mergeGeometries([
    new THREE.IcosahedronGeometry(1.9, 0).translate(0, 4.7, 0),
    new THREE.IcosahedronGeometry(1.4, 0).translate(0.9, 4.2, 0.5),
    new THREE.IcosahedronGeometry(1.3, 0).translate(-0.8, 4.3, -0.4),
  ]);
  const deadGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.12, 0.28, 5, 5).translate(0, 2.5, 0),
    new THREE.CylinderGeometry(0.05, 0.09, 1.6, 4).rotateZ(0.9).translate(0.55, 3.2, 0),
    new THREE.CylinderGeometry(0.05, 0.08, 1.3, 4).rotateZ(-0.8).translate(-0.45, 3.8, 0),
  ]);
  const m4 = (t, out) => trs(t.x, t.y - 0.15, t.z, t.rot, t.s, out);
  // what a bullet is tested against; what you see is drawn separately below
  const unseen = new THREE.MeshBasicMaterial();
  solids.push(
    ...sectors(trunkGeo, unseen, [...pines, ...broads], m4, false),
    ...sectors(pineGeo, unseen, pines, m4, false),
    ...sectors(broadGeo, unseen, broads, m4, false),
    ...sectors(deadGeo, unseen, deads, m4, false),
  );
  const rocks = buildRocks();
  solids.push(...rocks);

  const bark = surface(new THREE.MeshLambertMaterial({ color: 0x4a3e33 }), { scale: [1.5, 0.22, 1.5], tint: 1.1, bump: 0.07 });
  const grey = surface(new THREE.MeshLambertMaterial({ color: 0x625b52 }), { scale: [1.7, 0.2, 1.7], tint: 1.1, bump: 0.06 });
  const root = (g) => { // the foot of the trunk flares out
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const foot = Math.max(0, 1 - p.getY(i) / 0.7), k = 1 + 0.55 * foot * foot * (0.7 + 0.3 * Math.sin(Math.atan2(p.getZ(i), p.getX(i)) * 5));
      p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k);
    }
    g.computeVertexNormals();
    return g;
  };
  const firTrunk = root(new THREE.CylinderGeometry(0.05, 0.29, 8, 8, 10).translate(0, 4, 0));
  const oakWood = mergeGeometries([
    root(new THREE.CylinderGeometry(0.17, 0.3, 3.6, 8, 8).translate(0, 1.8, 0)),
    limb([[0, 3.3, 0], [0.5, 4.1, 0.2], [1.2, 4.7, 0.6]], 0.14, 0.04), limb([[0, 3.2, 0], [-0.5, 3.9, -0.3], [-1.2, 4.6, -0.6]], 0.13, 0.04), limb([[0, 3.4, 0], [0.1, 4.4, -0.2], [0.1, 5.6, 0]], 0.15, 0.04),
  ]);
  const deadWood = mergeGeometries([
    limb([[0, -0.1, 0], [0.04, 1.2, 0.03], [-0.06, 2.6, 0], [0.05, 3.9, 0.05], [0.16, 5.2, -0.06]], 0.28, 0.035, 8),
    limb([[0, 2.75, 0], [0.5, 3.15, 0.1], [0.95, 3.3, 0.02], [1.35, 3.85, 0.2]], 0.09, 0.015), limb([[0.8, 3.25, 0.05], [1.2, 3.2, -0.2], [1.55, 3.4, -0.35]], 0.04, 0.01),
    limb([[0, 3.3, 0], [-0.4, 3.75, -0.1], [-0.75, 3.85, 0.1], [-1.1, 4.4, 0]], 0.08, 0.015), limb([[-0.6, 3.8, 0], [-0.95, 3.7, 0.25], [-1.3, 3.9, 0.4]], 0.035, 0.01),
    limb([[0.03, 4.0, 0], [0.2, 4.35, -0.35], [0.1, 4.8, -0.7]], 0.06, 0.012), limb([[0, 3.1, 0], [0.1, 3.4, 0.45], [-0.1, 3.9, 0.85]], 0.065, 0.012),
  ]);
  const leaves = leafTexture();
  const visible = [
    ...sectors(firTrunk, bark, pines, m4, true),
    ...sectors(oakWood, bark, broads, m4, true),
    ...sectors(deadWood, grey, deads, m4, true),
    ...sectors(firCrown(), foliage(needleTexture(), 0xc4d0b8, 0.03), pines, m4, true),
    ...sectors(leafCrown([[0, 4.8, 0, 1.75], [1.05, 4.5, 0.5, 1.2], [-0.95, 4.5, -0.45, 1.2]], LIGHTWEIGHT ? 8 : 13, 5), foliage(leaves, 0xd0ccb0, 0.04), broads, m4, true),
    ...rocks,
  ];
  for (const m of visible) group.add(m);
  const bushGeo = leafCrown([[0, 0.42, 0, 0.62], [0.5, 0.32, 0.2, 0.45]], LIGHTWEIGHT ? 6 : 9, 8);
  for (const m of sectors(bushGeo, foliage(leaves, 0xb8b89a, 0.03), W.BUSHES, (b, out) => trs(b.x, b.y, b.z, b.x * 13.1, b.s, out), false)) group.add(m);
}

// ---------------------------------------------------------------- grass
// Tufts only grow around whoever is looking. Every spot always gets the same tuft.
const GRASS_CELL = LIGHTWEIGHT ? 1.25 : 0.72, GRASS_R = LIGHTWEIGHT ? 17 : 27;
const onPorch = (x, z) => W.CABINS.some((c) => { const [lx, lz] = W.toLocal(c, x, z); return Math.abs(lx) < 6.4 && lz > 0 && lz < W.CABIN_D / 2 + 4.1; });
function buildGrass() {
  const r = W.mulberry32(4), pos = [], col = [], nrm = [];
  for (let i = 0; i < 9; i++) {
    const a = r() * 6.28, d = r() * 0.32, x = Math.cos(a) * d, z = Math.sin(a) * d, h = 0.16 + r() * 0.3, b = r() * 6.28, w = 0.022, lx = (r() - 0.5) * 0.36, lz = (r() - 0.5) * 0.36;
    pos.push(x - Math.cos(b) * w, -0.05, z - Math.sin(b) * w, x + Math.cos(b) * w, -0.05, z + Math.sin(b) * w, x + lx, h, z + lz);
    for (const k of [0.35, 0.35, 1.25]) { col.push(k, k, k); nrm.push(0, 1, 0); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  const max = Math.ceil(Math.PI * (GRASS_R / GRASS_CELL + 1) ** 2);
  const im = new THREE.InstancedMesh(geo, foliage(null, 0x4a4e2c, 0.12), max), tint = new THREE.Color(), q = new THREE.Quaternion(), p = vec(0, 0, 0), s = vec(1, 1, 1), m = new THREE.Matrix4();
  im.setColorAt(0, tint);
  im.frustumCulled = false; im.receiveShadow = true; im.count = 0;
  let at = null;
  im.userData.follow = (c) => {
    if (at && Math.hypot(c.x - at.x, c.z - at.z) < 2.5) return;
    at = { x: c.x, z: c.z };
    let n = 0;
    const R = Math.ceil(GRASS_R / GRASS_CELL), ci = Math.round(c.x / GRASS_CELL), cj = Math.round(c.z / GRASS_CELL);
    for (let i = ci - R; i <= ci + R; i++) for (let j = cj - R; j <= cj + R; j++) {
      const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453, a = h - Math.floor(h), b = (a * 977) % 1, e = (a * 7919) % 1;
      const x = (i + a - 0.5) * GRASS_CELL, z = (j + b - 0.5) * GRASS_CELL, d = Math.hypot(x - c.x, z - c.z);
      if (d > GRASS_R || n >= max) continue;
      const y = W.height(x, z);
      if (y < 2.4 || Math.abs(W.height(x + 0.5, z) - y) > 0.4 || W.cabinAt(x, z, 0.5) >= 0 || onPorch(x, z)) continue;
      const k = (0.65 + e * 0.8) * Math.min(1, (GRASS_R - d) / 7 + 0.15);
      im.setMatrixAt(n, m.compose(p.set(x, y, z), q.setFromAxisAngle(UP, a * 6.28), s.set(0.9 + e * 0.5, k, 0.9 + e * 0.5)));
      im.setColorAt(n, tint.setRGB(0.75 + b * 0.6, 0.8 + a * 0.35, 0.7 + a * 0.3));
      n++;
    }
    im.count = n;
    im.instanceMatrix.needsUpdate = im.instanceColor.needsUpdate = true;
  };
  return im;
}

// ---------------------------------------------------------------- rocks
// Each shape starts as a watertight sphere (shared vertices, so faces can never come apart), gets
// lumpy, and is then cut by random planes the way stone splits: flat faces, hard edges, worn corners.
const ROCK_SHAPES = [
  { detail: 4, size: [1.05, 0.82, 0.95], cuts: 13, depth: [0.66, 0.9], lump: 0.16 },  // boulder
  { detail: 4, size: [1.0, 0.95, 0.86], cuts: 8, depth: [0.55, 0.74], lump: 0.06 },   // block
  { detail: 4, size: [1.25, 0.4, 0.95], cuts: 10, depth: [0.62, 0.86], lump: 0.1 },   // slab
  { detail: 4, size: [0.72, 1.45, 0.66], cuts: 12, depth: [0.52, 0.8], lump: 0.12 },  // crag
  { detail: 2, size: [1.0, 0.72, 0.9], cuts: 6, depth: [0.72, 0.92], lump: 0.1 },     // cobble
  { detail: 2, size: [1.1, 0.62, 0.68], cuts: 8, depth: [0.5, 0.75], lump: 0.06 },    // shard
];
function rockGeometry({ detail, size, cuts, depth, lump }, seed) {
  const rng = W.mulberry32(seed * 7919 + 3);
  let g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g, 1e-4);
  const pos = g.attributes.position, v = new THREE.Vector3();
  const planes = [];
  for (let i = 0; i < cuts; i++) {
    // spread the cuts evenly around the stone, then shake them a little
    const y = 1 - ((i + 0.5) / cuts) * 1.75, a = i * 2.39996 + rng() * 0.9, r = Math.sqrt(Math.max(0, 1 - y * y));
    const n = new THREE.Vector3(Math.cos(a) * r + (rng() - 0.5) * 0.4, y + (rng() - 0.5) * 0.35, Math.sin(a) * r + (rng() - 0.5) * 0.4).normalize();
    planes.push({ n, d: depth[0] + rng() * (depth[1] - depth[0]) });
  }
  const ph = [rng() * 9, rng() * 9, rng() * 9];
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = Math.sin(v.x * 2.3 + ph[0]) * Math.cos(v.z * 2.7 + ph[1]) + 0.5 * Math.sin(v.y * 4.1 + v.x * 3.3 + ph[2]);
    v.multiplyScalar(1 + n * lump);
    for (const c of planes) {
      const over = v.dot(c.n) - c.d;
      if (over > 0) v.addScaledVector(c.n, -over * 0.94);
    }
    v.x *= size[0]; v.y *= size[1]; v.z *= size[2];
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g = g.toNonIndexed();
  g.computeVertexNormals();
  // colour by face: darker towards the buried foot, pale worn tops, moss where rain collects
  const p = g.attributes.position, nrm = g.attributes.normal, cols = new Float32Array(p.count * 3);
  const deep = C(0x25231f), stone = C(0x4e4b46), pale = C(0x6b675f), rust = C(0x57473a), moss = C(0x343f22), col = new THREE.Color();
  for (let i = 0; i < p.count; i += 3) {
    const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3, z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
    const up = nrm.getY(i), k = y / size[1];
    const patch = W.fbm(x * 2.1 + ph[0] * 5, z * 2.1 + y * 1.4 + ph[1] * 5, 3);
    col.copy(deep).lerp(stone, W.smoothstep(-0.55, 0.25, k)).lerp(pale, W.smoothstep(0.35, 0.95, up) * 0.6);
    col.lerp(rust, W.smoothstep(0.58, 0.72, patch) * 0.35);
    if (detail > 2) col.lerp(moss, W.smoothstep(0.35, 0.8, up + (0.5 - patch) * 1.5) * 0.8);
    col.multiplyScalar(0.94 + rng() * 0.12);
    for (let j = 0; j < 3; j++) cols.set([col.r, col.g, col.b], (i + j) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}
function buildRocks() {
  const material = surface(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { scale: [0.6, 0.6, 0.6], tint: 0.8, bump: 0.08 });
  const e = new THREE.Euler(), q = new THREE.Quaternion(), spin = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3(), sc = new THREE.Vector3(), tint = new THREE.Color();
  const place = (r, out) => {
    q.setFromEuler(e.set(r.tx, 0, r.tz)).multiply(spin.setFromAxisAngle(up, r.rot));
    return out.compose(at.set(r.x, r.y + r.s * W.ROCK_LIFT, r.z), q, sc.set(r.k[0], r.k[1], r.k[2]).multiplyScalar(r.s));
  };
  // stones of one formation share a tone: some outcrops are grey, some warm, some bluish
  const paint = (im, r, i) => im.setColorAt(i, tint.setHSL(r.tone < 0.5 ? 0.09 : 0.6, 0.1, 0.86 + ((r.rot * 7) % 1) * 0.1));
  const out = [];
  ROCK_SHAPES.forEach((shape, v) => {
    // two castings of every shape so neighbours don't look alike
    for (let cast = 0; cast < 2; cast++) {
      const list = W.ROCKS.filter((r, i) => r.v === v && i % 2 === cast);
      out.push(...sectors(rockGeometry(shape, v * 2 + cast + 1), material, list, place, true, paint));
    }
  });
  return out;
}

function buildSky() {
  const geo = new THREE.SphereGeometry(1000, 24, 12);
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: C(0) }, bottom: { value: C(0) }, cloud: { value: C(0) }, lit: { value: C(0) }, night: { value: 0 }, t: { value: 0 }, noise: { value: NOISE },
      sunDir: { value: new THREE.Vector3() }, moonDir: { value: new THREE.Vector3() },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top, bottom, cloud, lit, sunDir, moonDir; uniform float night, t; uniform sampler2D noise; varying vec3 vP;
    void main() {
      vec3 d = normalize( vP );
      float up = max( d.y, 0.0 );
      vec3 c = mix( bottom, top, clamp( up * 1.7, 0.0, 1.0 ) );
      // the moon, and a sun that never quite gets through
      float m = max( dot( d, moonDir ), 0.0 ), s = max( dot( d, sunDir ), 0.0 );
      float disc = smoothstep( 0.9991, 0.9993, m );
      c += night * ( disc * vec3( 0.78, 0.8, 0.76 ) * ( 0.55 + 0.6 * texture2D( noise, ( d.xy - moonDir.xy ) * 9.0 ).r ) + vec3( 0.05, 0.065, 0.08 ) * pow( m, 90.0 ) );
      // two sheets of cloud sliding over each other
      vec2 p = d.xz / ( up + 0.18 );
      float a = texture2D( noise, p * 0.11 + t * 0.0011 ).r * 0.65 + texture2D( noise, p * 0.31 - t * 0.0017 ).b * 0.35;
      float cover = smoothstep( mix( 0.36, 0.47, night ), 0.72, a ) * smoothstep( 0.0, 0.16, d.y );
      float glow = ( 1.0 - night ) * pow( s, 14.0 ) + night * pow( m, 22.0 ) * 0.8;
      c = mix( c, mix( cloud, lit, clamp( ( 0.62 - a ) * 2.2 + glow, 0.0, 1.0 ) ), cover * 0.94 );
      c += ( 1.0 - night ) * vec3( 0.28, 0.27, 0.24 ) * pow( s, 60.0 );
      gl_FragColor = vec4( c, 1.0 );
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  });
  const sky = new THREE.Mesh(geo, m);
  sky.renderOrder = -10;
  return sky;
}

function buildStars() {
  const n = 1400, a = new Float32Array(n * 3), r = W.mulberry32(42);
  for (let i = 0; i < n; i++) {
    const u = r() * 2 - 1, th = r() * Math.PI * 2, y = Math.abs(u);
    const s = Math.sqrt(1 - y * y);
    a[i * 3] = Math.cos(th) * s * 900; a[i * 3 + 1] = y * 900 + 20; a[i * 3 + 2] = Math.sin(th) * s * 900;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a, 3));
  return new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0, depthWrite: false }));
}

export function buildWorld(scene) {
  const solids = [];
  const terrain = buildTerrain();
  scene.add(terrain);
  solids.push(...terrain.children);
  const water = buildWater();
  scene.add(water);
  const props = new THREE.Group();
  scene.add(props);
  buildForest(props, solids);

  const cabins = W.CABINS.map((c) => {
    const cb = makeCabin(c);
    scene.add(cb.group);
    solids.push(...cb.solids);
    return cb;
  });

  const sky = buildSky();
  scene.add(sky);
  const stars = buildStars();
  scene.add(stars);
  const grass = buildGrass();
  scene.add(grass);
  const hemi = new THREE.HemisphereLight(0xcfe8ff, 0x4a5a3a, 1.0);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -75; sc.right = 75; sc.top = 75; sc.bottom = -75; sc.near = 1; sc.far = 450;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.06;
  scene.add(sun);
  scene.add(sun.target);

  scene.fog = new THREE.Fog(0x8d989b, 30, 430);

  const D = {
    top: C(0x56626c), bottom: C(0x8d989b), hemiSky: C(0xaebcc4), hemiGround: C(0x33352b), sun: C(0xfff0d8), cloud: C(0x4b545c), lit: C(0x9aa3a6),
  };
  const N = {
    top: C(0x010205), bottom: C(0x05080c), hemiSky: C(0x24344a), hemiGround: C(0x07090a), sun: C(0x8fa6c4), cloud: C(0x020304), lit: C(0x141b22),
  };
  const sunDir = new THREE.Vector3(0.45, 0.8, 0.35).normalize();
  const moonDir = new THREE.Vector3(-0.5, 0.55, -0.6).normalize();
  const dir = new THREE.Vector3();

  let tick = 0;
  sun.shadow.autoUpdate = false;
  function update(nightF, t, camPos) {
    // nothing casts a shadow that moves fast enough to need a new one every frame
    if (tick++ % (nightF > 0.9 ? 4 : 2) === 0) sun.shadow.needsUpdate = true;
    water.userData.animate(t);
    wind.value = t;
    grass.userData.follow(camPos);
    sky.position.copy(camPos);
    stars.position.copy(camPos);
    const sm = sky.material.uniforms;
    sm.top.value.copy(D.top).lerp(N.top, nightF);
    sm.bottom.value.copy(D.bottom).lerp(N.bottom, nightF);
    sm.cloud.value.copy(D.cloud).lerp(N.cloud, nightF);
    sm.lit.value.copy(D.lit).lerp(N.lit, nightF);
    sm.night.value = nightF; sm.t.value = t; sm.sunDir.value.copy(sunDir); sm.moonDir.value.copy(moonDir);
    scene.fog.color.copy(sm.bottom.value);
    scene.fog.near = THREE.MathUtils.lerp(30, 8, nightF);
    scene.fog.far = THREE.MathUtils.lerp(430, 105, Math.pow(nightF, 0.7));
    hemi.color.copy(D.hemiSky).lerp(N.hemiSky, nightF);
    hemi.groundColor.copy(D.hemiGround).lerp(N.hemiGround, nightF);
    hemi.intensity = THREE.MathUtils.lerp(3.0, 0.6, nightF);
    sun.color.copy(D.sun).lerp(N.sun, nightF);
    sun.intensity = THREE.MathUtils.lerp(4.4, 0.4, nightF);
    dir.copy(sunDir).lerp(moonDir, nightF).normalize();
    sun.position.copy(camPos).addScaledVector(dir, 200);
    sun.target.position.copy(camPos);
    stars.material.opacity = Math.max(0, nightF * 0.6 - 0.2);
    for (const cb of cabins) {
      cb.fireLight.intensity = 5 + Math.sin(t * 9) * 1.2 + Math.sin(t * 23.7) * 0.8;
      cb.lanternLight.intensity = 9 + Math.sin(t * 3.1) * 0.4;
    }
  }

  return { solids, update, sun, hemi, cabins };
}
