// Curved building blocks for the creatures: everything is lofted along a spline, coloured per
// vertex and merged, so a whole limb is one mesh no matter how much detail goes into it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const colCache = new Map();
function col(c) {
  if (!colCache.has(c)) colCache.set(c, new THREE.Color(c));
  return colCache.get(c);
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Sweeps an ellipse along a smooth curve through the sections.
//   secs: [{ p:[x,y,z], rx, ry, c, b }]  rx = half width sideways, ry = half depth along `up`,
//         c = colour, b = colour of the underside (the -up side; set belly:1 for the +up side)
//   up:   which way ry points. Use [0,0,1] for limbs that hang down.
export function loft(secs, { sides = 10, div = 3, up = [0, 1, 0], belly = -1, edge = [0.15, 0.75] } = {}) {
  const n = secs.length, rings = [];
  const at = (i) => secs[Math.max(0, Math.min(n - 1, i))];
  for (let i = 0; i < n - 1; i++) {
    const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
    const steps = i === n - 2 ? div + 1 : div;
    for (let k = 0; k < steps; k++) {
      const t = k / div, f = (g) => cr(g(a), g(b), g(c), g(d), t);
      const mix = (x, y) => col(x).clone().lerp(col(y), t);
      const cb = b.c, cc = c.c ?? cb;
      rings.push({
        p: new THREE.Vector3(f((s) => s.p[0]), f((s) => s.p[1]), f((s) => s.p[2])),
        rx: Math.max(0.0015, f((s) => s.rx)), ry: Math.max(0.0015, f((s) => s.ry ?? s.rx)),
        c: mix(cb, cc), b: mix(b.b ?? cb, c.b ?? cc),
      });
    }
  }
  const pos = [], cols = [], idx = [];
  const upV = V(up), T = new THREE.Vector3(), S = new THREE.Vector3(), U = new THREE.Vector3(), q = new THREE.Vector3(), cc = new THREE.Color();
  rings.forEach((r, i) => {
    T.subVectors(rings[Math.min(rings.length - 1, i + 1)].p, rings[Math.max(0, i - 1)].p).normalize();
    S.crossVectors(upV, T);
    if (S.lengthSq() < 1e-4) S.set(1, 0, 0);
    S.normalize();
    U.crossVectors(T, S).normalize();
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      q.copy(r.p).addScaledVector(S, ca * r.rx).addScaledVector(U, sa * r.ry);
      pos.push(q.x, q.y, q.z);
      cc.copy(r.c).lerp(r.b, smooth(edge[0], edge[1], sa * belly));
      cols.push(cc.r, cc.g, cc.b);
      if (i) {
        const A = (i - 1) * sides + k, B = (i - 1) * sides + ((k + 1) % sides), C = i * sides + k, D = i * sides + ((k + 1) % sides);
        idx.push(A, B, C, B, D, C);
      }
    }
  });
  for (const [ri, flip] of [[0, true], [rings.length - 1, false]]) {
    const r = rings[ri], c0 = pos.length / 3;
    pos.push(r.p.x, r.p.y, r.p.z);
    cols.push(r.c.r, r.c.g, r.c.b);
    for (let k = 0; k < sides; k++) {
      const a = ri * sides + k, b = ri * sides + ((k + 1) % sides);
      idx.push(...(flip ? [c0, b, a] : [c0, a, b]));
    }
  }
  return finish(pos, cols, idx);
}
function finish(pos, cols, idx) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// a curved, tapering rod (antler, rib, claw, tendon, rope…). bulge thickens the middle.
export function tube(pts, r0, r1, c0, c1 = c0, { sides = 6, div = 3, up, bulge = 0 } = {}) {
  const n = pts.length - 1;
  const d = [pts[n][0] - pts[0][0], pts[n][1] - pts[0][1], pts[n][2] - pts[0][2]];
  const steep = Math.abs(d[1]) > Math.hypot(d[0], d[2]);
  const a = col(c0), b = col(c1);
  return loft(pts.map((p, i) => {
    const t = i / n, r = r0 + (r1 - r0) * t + Math.sin(t * Math.PI) * bulge;
    return { p, rx: r, ry: r, c: a.clone().lerp(b, t).getHex() };
  }), { sides, div, up: up ?? (steep ? [0, 0, 1] : [0, 1, 0]) });
}

// an ellipsoid; b tints its underside
export function ball(p, r, c, { b, rot, w = 10, h = 8 } = {}) {
  const g = new THREE.SphereGeometry(1, w, h);
  g.deleteAttribute('uv');
  const n = g.attributes.position, cols = new Float32Array(n.count * 3), cc = new THREE.Color();
  for (let i = 0; i < n.count; i++) {
    cc.copy(col(c));
    if (b !== undefined) cc.lerp(col(b), smooth(0.1, 0.8, -n.getY(i)));
    cols.set([cc.r, cc.g, cc.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return put(g, p, rot, Array.isArray(r) ? r : [r, r, r]);
}

// a closed loop of rope around an ellipse in the xz plane
export function loop(p, rx, rz, r, c, { rot, seg = 18 } = {}) {
  const g = new THREE.TorusGeometry(1, 1, 6, seg), pos = g.attributes.position;
  for (let i = 0, j = 0; j <= 6; j++) for (let k = 0; k <= seg; k++, i++) {
    const v = (j / 6) * Math.PI * 2, u = (k / seg) * Math.PI * 2;
    pos.setXYZ(i, Math.cos(u) * (rx + r * Math.cos(v)), r * Math.sin(v), Math.sin(u) * (rz + r * Math.cos(v)));
  }
  g.deleteAttribute('uv');
  const cols = new Float32Array(pos.count * 3), cc = col(c);
  for (let i = 0; i < pos.count; i++) { const k = i % 2 ? 1 : 0.72; cols.set([cc.r * k, cc.g * k, cc.b * k], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  // the rows above run the other way round from three's own torus
  const ix = g.index.array;
  for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; }
  g.computeVertexNormals();
  return put(g, p, rot);
}

const E = new THREE.Euler(), Q = new THREE.Quaternion(), M4 = new THREE.Matrix4();
export function put(g, p = [0, 0, 0], rot, s) {
  E.set(...(rot || [0, 0, 0]));
  return g.applyMatrix4(M4.compose(V(p), Q.setFromEuler(E), s ? V(s) : new THREE.Vector3(1, 1, 1)));
}
// mirror across x = 0 (keeps the faces pointing outwards)
export function mirror(g) {
  const m = g.clone().applyMatrix4(M4.makeScale(-1, 1, 1)), ix = m.index.array;
  for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; }
  return m;
}
export const both = (g) => [g, mirror(g)];

// merge parts into one geometry, once per key
const baked = new Map();
export function bake(key, make) {
  if (!baked.has(key)) {
    const parts = make().flat().map((g) => {
      for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(a)) g.deleteAttribute(a);
      return g;
    });
    const g = mergeGeometries(parts);
    g.computeBoundingSphere();
    baked.set(key, g);
  }
  return baked.get(key);
}
