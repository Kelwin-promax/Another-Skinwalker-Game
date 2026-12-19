// Island scenery: terrain, water, forest, rocks, cabins, sky and day/night lighting.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import * as W from '/shared/world.js';
import { makeCabin, mat } from './models.js';

const C = (hex) => new THREE.Color(hex);

// The ground is cut into tiles so that only the ones in view are drawn, and a rifle shot only has to
// be tested against the few it passes over.
const TILES = 8, TILE_SEG = 58;
function buildTerrain() {
  const group = new THREE.Group(), size = W.TERRAIN_SIZE / TILES;
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 });
  for (let i = 0; i < TILES; i++) for (let j = 0; j < TILES; j++) {
    group.add(terrainTile((i + 0.5) * size - W.TERRAIN_SIZE / 2, (j + 0.5) * size - W.TERRAIN_SIZE / 2, size, material, i * TILES + j));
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

function terrainTile(cx, cz, size, material, n) {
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
  const geo = base.toNonIndexed();
  geo.computeVertexNormals();
  const p = geo.attributes.position, nrm = geo.attributes.normal;
  const colors = new Float32Array(p.count * 3);
  const sand = C(0xd9c48e), wetSand = C(0xb8a477), grassA = C(0x4f7a32), grassB = C(0x6e9440), dry = C(0x8c9a4a);
  const rock = C(0x7a7266), rock2 = C(0x948b7c), under = C(0x8a7d5a);
  const col = new THREE.Color();
  const rng = W.mulberry32(99 + n);
  for (let i = 0; i < p.count; i += 3) {
    const y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3;
    const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3;
    const z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
    const ny = (nrm.getY(i) + nrm.getY(i + 1) + nrm.getY(i + 2)) / 3;
    if (y < -0.5) col.copy(under);
    else if (y < 0.6) col.copy(wetSand);
    else if (y < 1.9) col.copy(sand);
    else {
      const v = W.fbm(x * 0.03, z * 0.03, 2);
      col.copy(grassA).lerp(grassB, v);
      if (y > 26) col.lerp(dry, Math.min(1, (y - 26) / 10));
      if (ny < 0.82) col.copy(ny < 0.7 ? rock : rock2);
    }
    col.multiplyScalar(0.92 + rng() * 0.12);
    for (let k = 0; k < 3; k++) { colors[(i + k) * 3] = col.r; colors[(i + k) * 3 + 1] = col.g; colors[(i + k) * 3 + 2] = col.b; }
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
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    color: 0x2a6f8f, transparent: true, opacity: 0.86, flatShading: true, roughness: 0.25, metalness: 0.1,
  }));
  m.position.y = 0;
  const base = Float32Array.from(geo.attributes.position.array);
  m.userData.animate = (t) => {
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
  const meshes = [
    ...sectors(trunkGeo, mat(0x5a3d24), [...pines, ...broads], m4, true),
    ...sectors(pineGeo, mat(0x2f5a2c), pines, m4, true),
    ...sectors(broadGeo, mat(0x4d7a2e), broads, m4, true),
    ...sectors(deadGeo, mat(0x6f655a), deads, m4, true),
    ...buildRocks(),
  ];
  for (const m of meshes) { group.add(m); solids.push(m); }

  const bushGeo = mergeGeometries([
    new THREE.IcosahedronGeometry(0.7, 0).translate(0, 0.45, 0),
    new THREE.IcosahedronGeometry(0.5, 0).translate(0.5, 0.35, 0.2),
  ]);
  for (const m of sectors(bushGeo, mat(0x3f6b2a), W.BUSHES, (b, out) => trs(b.x, b.y, b.z, b.x * 13.1, b.s, out), false)) group.add(m);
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
  const deep = C(0x4a4640), stone = C(0x85807a), pale = C(0xa39d92), rust = C(0x8a7058), moss = C(0x5c7434), col = new THREE.Color();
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
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 });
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
    uniforms: { top: { value: C(0x5d9fe0) }, bottom: { value: C(0xcfe3ef) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = clamp(vP.y*1.6+0.05,0.0,1.0); gl_FragColor = vec4(mix(bottom, top, h),1.0); }',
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

function buildClouds() {
  const g = new THREE.Group();
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x9a9a9a, flatShading: true, fog: false, transparent: true, opacity: 0.92 });
  const r = W.mulberry32(7);
  for (let i = 0; i < 22; i++) {
    const c = new THREE.Group();
    const parts = 3 + Math.floor(r() * 4);
    for (let k = 0; k < parts; k++) {
      const b = new THREE.Mesh(new THREE.IcosahedronGeometry(8 + r() * 10, 0), m);
      b.position.set(k * 12 - parts * 6, r() * 5, (r() - 0.5) * 10);
      b.scale.y = 0.55;
      c.add(b);
    }
    const a = r() * Math.PI * 2, d = 250 + r() * 450;
    c.position.set(Math.cos(a) * d, 150 + r() * 80, Math.sin(a) * d);
    g.add(c);
  }
  g.userData.mat = m;
  return g;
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
  const clouds = buildClouds();
  scene.add(clouds);
  const moon = new THREE.Mesh(new THREE.IcosahedronGeometry(30, 1), new THREE.MeshBasicMaterial({ color: 0xe8ecff, fog: false }));
  scene.add(moon);
  const sunDisk = new THREE.Mesh(new THREE.IcosahedronGeometry(34, 1), new THREE.MeshBasicMaterial({ color: 0xfff3c4, fog: false }));
  scene.add(sunDisk);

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

  scene.fog = new THREE.Fog(0xcfe3ef, 80, 600);

  const D = {
    top: C(0x5d9fe0), bottom: C(0xcfe3ef), hemiSky: C(0xcfe8ff), hemiGround: C(0x4a5a3a), sun: C(0xfff1d6), cloud: C(0xffffff),
  };
  const N = {
    top: C(0x01020a), bottom: C(0x0a0f1c), hemiSky: C(0x2a3a66), hemiGround: C(0x0a0c10), sun: C(0x7f93cc), cloud: C(0x1a1f2c),
  };
  const sunDir = new THREE.Vector3(0.45, 0.8, 0.35).normalize();
  const moonDir = new THREE.Vector3(-0.5, 0.55, -0.6).normalize();
  const dir = new THREE.Vector3();
  const tmp = new THREE.Color();

  function update(nightF, t, camPos) {
    water.userData.animate(t);
    sky.position.copy(camPos);
    stars.position.copy(camPos);
    const sm = sky.material.uniforms;
    sm.top.value.copy(D.top).lerp(N.top, nightF);
    sm.bottom.value.copy(D.bottom).lerp(N.bottom, nightF);
    scene.fog.color.copy(sm.bottom.value);
    scene.fog.near = THREE.MathUtils.lerp(80, 6, nightF);
    scene.fog.far = THREE.MathUtils.lerp(600, 70, Math.pow(nightF, 0.7));
    hemi.color.copy(D.hemiSky).lerp(N.hemiSky, nightF);
    hemi.groundColor.copy(D.hemiGround).lerp(N.hemiGround, nightF);
    hemi.intensity = THREE.MathUtils.lerp(1.0, 0.5, nightF);
    sun.color.copy(D.sun).lerp(N.sun, nightF);
    sun.intensity = THREE.MathUtils.lerp(2.4, 0.25, nightF);
    dir.copy(sunDir).lerp(moonDir, nightF).normalize();
    sun.position.copy(camPos).addScaledVector(dir, 200);
    sun.target.position.copy(camPos);
    stars.material.opacity = Math.max(0, nightF * 1.2 - 0.2);
    moon.position.copy(camPos).addScaledVector(moonDir, 800);
    moon.visible = nightF > 0.05;
    sunDisk.position.copy(camPos).addScaledVector(sunDir, 800);
    sunDisk.visible = nightF < 0.95;
    clouds.userData.mat.color.copy(D.cloud).lerp(N.cloud, nightF);
    clouds.userData.mat.emissive.setRGB(0.6, 0.6, 0.62).multiplyScalar(1 - nightF * 0.92);
    clouds.rotation.y = t * 0.002;
    clouds.position.set(camPos.x, 0, camPos.z);
    for (const cb of cabins) {
      cb.fireLight.intensity = 5 + Math.sin(t * 9) * 1.2 + Math.sin(t * 23.7) * 0.8;
      cb.lanternLight.intensity = 9 + Math.sin(t * 3.1) * 0.4;
    }
    void tmp;
  }

  return { solids, update, sun, hemi, cabins };
}
