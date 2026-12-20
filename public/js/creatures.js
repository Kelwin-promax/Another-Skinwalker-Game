// The living things of the island (and what is left of them): deer, skinwalkers, meat, rope.
// Built from lofted curves, see shapes.js. Geometry is baked once and shared by every copy.
import * as THREE from 'three';
import { loft, tube, ball, loop, put, mirror, both, bake } from './shapes.js';
import { hitbox } from './models.js';
import { surface } from './surface.js';

const FUR = { scale: [5, 5, 1.6], tint: 0.75, bump: 0.008 };
const HIDE_MAT = surface(new THREE.MeshLambertMaterial({ vertexColors: true }), FUR);
// dead skin stretched over bone: clammy, blotched, creased along the limbs
const GAUNT = { scale: [2.2, 0.8, 2.2], tint: 1.15, bump: 0.022 };
const GAUNT_MAT = surface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0 }), GAUNT);
const WET_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.05 });
const CLOTH_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide });
const LACED_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, emissive: 0x2c4a08, emissiveIntensity: 0.6 });

function part(key, make, material = HIDE_MAT) {
  const m = new THREE.Mesh(bake(key, make), material);
  m.castShadow = m.receiveShadow = true;
  return m;
}
function joint(parent, x, y, z) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

// ------------------------------------------------------------------ deer
// A whitetail: deep chest, tucked belly, arched neck, slim jointed legs, leaf-shaped ears.
// No two coats are quite the same, so colour alone never gives the impostor away.
//
// `uncanny` is the skinwalker wearing the disguise. From afar it is just another deer; through the
// scope the hide hangs off its ribs and spine, the neck is too long and stitched, the knees are
// knobbly, the eyes are pale and face forward, the mouth is cut too wide and it never flags its tail.
const COATS = [0xffffff, 0xe6d6c8, 0xffe2c4, 0xcbbfb4, 0xf2c9a6].map((color) => surface(new THREE.MeshLambertMaterial({ vertexColors: true, color }), FUR));
const D = {
  coat: 0x927050, back: 0x73563b, belly: 0xd8c6a8, white: 0xf3eee2, leg: 0x84654a, shin: 0x9c7d5e, hoof: 0x1d1814,
  nose: 0x15100e, ear: 0xc9a592, eye: 0x0b0706, antler: 0xc2b08a, tip: 0xf1e8cf, gaunt: 0x6b5340, scar: 0x3d2a1f, milk: 0xd9d6c0, tooth: 0xe6dcc0,
};

// the trunk, rump to chest: [z, y, half width, half height]
const TRUNK = [[-0.75, 1.16, 0.05, 0.06], [-0.67, 1.115, 0.145, 0.18], [-0.5, 1.09, 0.2, 0.25], [-0.22, 1.1, 0.2, 0.215], [0.08, 1.065, 0.215, 0.24], [0.36, 1.065, 0.205, 0.275], [0.57, 1.11, 0.155, 0.23], [0.71, 1.17, 0.065, 0.1]];
const TRUNK_U = TRUNK.map(([z, y, rx, ry]) => (z === -0.22 ? [z, 1.115, 0.15, 0.185] : z === 0.08 ? [z, 1.075, 0.18, 0.225] : [z, y, rx, ry]));
function deerBody(u) {
  const T = u ? TRUNK_U : TRUNK;
  const out = [
    loft(T.map(([z, y, rx, ry], i) => ({ p: [0, y, z], rx, ry, c: i > 5 ? D.coat : D.back, b: i < 2 ? D.white : D.belly })), { sides: 16, div: 4, edge: [-0.25, 0.75] }),
    // haunches and shoulders
    ...both(ball([0.1, 1.02, -0.46], [0.11, 0.25, 0.19], D.coat, { rot: [-0.18, 0, 0.06], w: 14, h: 10 })),
    ...both(ball([0.11, 1.03, 0.4], [0.096, 0.24, 0.135], D.coat, { rot: [0.2, 0, 0.05], w: 14, h: 10 })),
    // white rump patch
    ball([0, 1.05, -0.68], [0.1, 0.14, 0.05], D.white, { rot: [-0.2, 0, 0] }),
  ];
  if (u) {
    // ribs, a saw-toothed spine and shoulder blades poke at the skin from inside
    const skin = (z, a, k) => {
      let i = 0;
      while (i < T.length - 2 && T[i + 1][0] < z) i++;
      const t = (z - T[i][0]) / (T[i + 1][0] - T[i][0]), m = (j) => T[i][j] + (T[i + 1][j] - T[i][j]) * t;
      return [Math.cos(a) * m(2) * k, m(1) + Math.sin(a) * m(3) * k, z];
    };
    for (let i = 0; i < 6; i++) {
      const z = -0.2 + i * 0.08;
      out.push(...both(tube([1.15, 0.6, 0.1, -0.4, -0.85].map((a, j) => skin(z + j * 0.018, a, 0.985)), 0.012, 0.008, D.gaunt, D.coat, { sides: 6 })));
    }
    for (let i = 0; i < 10; i++) out.push(ball(skin(-0.5 + i * 0.1, Math.PI / 2, 1), [0.018, 0.022, 0.03], D.gaunt, { w: 7, h: 5 }));
    out.push(...both(ball([0.105, 1.27, 0.34], [0.03, 0.1, 0.06], D.gaunt, { rot: [0.5, 0, 0.6] })));
  }
  return out;
}

function deerNeck(buck, u) {
  const k = buck ? 1.18 : 1, L = u ? 1.14 : 1;
  // the ball it turns on keeps the withers smooth when the head goes down to graze
  const out = [ball([0, 0, 0], [0.132 * k, 0.175 * k, 0.175 * k], D.coat, { w: 14, h: 10 }), loft([
    { p: [0, -0.05, -0.02], rx: 0.13 * k, ry: 0.168 * k, c: D.coat, b: D.coat },
    { p: [0, 0.08, 0.03], rx: 0.115 * k, ry: 0.15 * k, c: D.coat, b: D.belly },
    { p: [0, 0.3 * L, 0.11], rx: 0.085 * k, ry: 0.11 * k, c: D.coat, b: D.belly },
    { p: [0, 0.5 * L, 0.145], rx: 0.072, ry: 0.09, c: D.coat, b: D.white },
    { p: [0, 0.6 * L, 0.17], rx: 0.065, ry: 0.075, c: D.coat, b: D.white },
  ], { sides: 12, div: 3, up: [0, 0, 1], belly: 1, edge: [0.35, 0.95] })];
  if (u) {
    // the seam where the hide was pulled on
    out.push(tube([[0.1 * k, 0.02, 0.02], [0.105 * k, 0.14, 0.09], [0.088 * k, 0.28, 0.12], [0.072, 0.46, 0.14]], 0.008, 0.005, D.scar, D.scar, { sides: 5 }));
    for (let i = 0; i < 6; i++) {
      const y = 0.06 + i * 0.07, x = (0.112 - i * 0.006) * k;
      out.push(tube([[x - 0.004, y, 0.02 + i * 0.014], [x + 0.006, y + 0.012, 0.055 + i * 0.013], [x - 0.004, y + 0.004, 0.09 + i * 0.012]], 0.004, 0.004, 0x1c110b, 0x1c110b, { sides: 4, div: 2 }));
    }
  }
  return out;
}

function deerEar(drop) {
  // a cupped leaf, pink inside
  return [
    loft([
      { p: [0.06, 0.1, -0.06], rx: 0.014, ry: 0.02, c: D.coat },
      { p: [0.12, 0.15 - drop * 0.3, -0.075], rx: 0.018, ry: 0.052, c: D.coat },
      { p: [0.2, 0.2 - drop * 0.8, -0.07], rx: 0.014, ry: 0.05, c: D.back },
      { p: [0.275, 0.235 - drop * 1.5, -0.05], rx: 0.006, ry: 0.008, c: D.nose },
    ], { sides: 8, div: 3 }),
    loft([
      { p: [0.085, 0.118, -0.05], rx: 0.008, ry: 0.012, c: D.ear },
      { p: [0.13, 0.153 - drop * 0.3, -0.056], rx: 0.01, ry: 0.036, c: D.ear },
      { p: [0.2, 0.198 - drop * 0.8, -0.054], rx: 0.008, ry: 0.034, c: D.white },
      { p: [0.25, 0.222 - drop * 1.4, -0.045], rx: 0.004, ry: 0.006, c: D.white },
    ], { sides: 6, div: 3 }),
  ];
}

function deerHead(buck, u) {
  const out = [
    loft([
      { p: [0, 0.015, -0.13], rx: 0.05, ry: 0.06, c: D.coat, b: D.white },
      { p: [0, 0.04, -0.04], rx: 0.09, ry: 0.098, c: D.coat, b: D.white },
      { p: [0, 0.033, 0.07], rx: 0.088, ry: 0.092, c: D.coat, b: D.belly },
      { p: [0, 0.002, 0.17], rx: 0.063, ry: 0.07, c: D.coat, b: D.belly },
      { p: [0, -0.02, 0.28], rx: 0.048, ry: 0.052, c: D.back, b: D.white },
      { p: [0, -0.028, 0.355], rx: 0.047, ry: 0.047, c: 0xcdbda4, b: D.white },
      { p: [0, -0.03, 0.4], rx: 0.028, ry: 0.03, c: D.nose, b: D.white },
    ], { sides: 14, div: 4 }),
    ball([0, -0.01, 0.385], [0.032, 0.025, 0.026], D.nose, { w: 8, h: 6 }),
    loft([ // the line of the mouth
      { p: [0.03, -0.052, 0.385], rx: 0.004, ry: 0.003, c: 0x4a3a30 }, { p: [0.047, -0.046, 0.31], rx: 0.004, ry: 0.003, c: 0x4a3a30 }, { p: [0.055, -0.036, 0.23], rx: 0.003, ry: 0.002, c: 0x4a3a30 },
    ], { sides: 5 }),
    ...deerEar(0), ...deerEar(u ? 0.13 : 0).map(mirror),
  ];
  for (const s of [1, -1]) {
    const flip = (g) => (s > 0 ? g : mirror(g));
    if (u) {
      // clouded eyes, no pupil, sunk in dark sockets and turned to the front like a person's
      out.push(
        flip(ball([0.06, 0.07, 0.112], [0.032, 0.029, 0.03], 0x1a100b, { rot: [0.25, 0.75, 0], w: 10, h: 7 })),
        flip(ball([0.064, 0.069, 0.126], [0.017, 0.013, 0.018], D.milk, { rot: [0.25, 0.75, 0], w: 8, h: 6 })),
        // the mouth is cut back almost to the ear, and those are not a deer's teeth
        flip(tube([[0.03, -0.052, 0.375], [0.05, -0.045, 0.28], [0.066, -0.028, 0.17], [0.091, 0.005, 0.06]], 0.006, 0.004, 0x2a0d0a, 0x2a0d0a, { sides: 5 })),
      );
      for (let i = 0; i < 6; i++) out.push(flip(ball([0.044 + i * 0.0042, -0.05 + i * 0.0035, 0.325 - i * 0.03], [0.005, 0.009, 0.01], D.tooth, { w: 5, h: 4 })));
    } else {
      out.push(
        flip(ball([0.073, 0.054, 0.082], [0.022, 0.029, 0.036], 0xb79c78, { rot: [0, 0.2, 0], w: 10, h: 7 })),
        flip(ball([0.08, 0.055, 0.084], [0.021, 0.025, 0.031], D.eye, { rot: [0, 0.2, 0], w: 10, h: 7 })),
        flip(ball([0.098, 0.067, 0.094], 0.0055, 0xffffff, { w: 5, h: 4 })),
      );
    }
    if (!buck) continue;
    // antlers: one sweeping beam each, with upright tines. The impostor's left one grew wrong.
    const bad = u && s < 0;
    const beam = bad
      ? [[0.045, 0.12, -0.03], [0.12, 0.26, -0.13], [0.27, 0.32, -0.16], [0.36, 0.25, -0.05], [0.33, 0.34, 0.06]]
      : [[0.045, 0.12, -0.03], [0.14, 0.27, -0.12], [0.25, 0.43, -0.08], [0.28, 0.55, 0.06], [0.2, 0.61, 0.2]];
    const tines = bad
      ? [[[0.12, 0.26, -0.13], [0.1, 0.36, -0.2], [0.04, 0.44, -0.2]], [[0.33, 0.27, -0.1], [0.42, 0.2, -0.16], [0.46, 0.1, -0.15]]]
      : [[[0.11, 0.22, -0.09], [0.1, 0.31, 0.0], [0.08, 0.39, 0.06]], [[0.23, 0.39, -0.1], [0.27, 0.53, -0.14], [0.26, 0.66, -0.13]], [[0.285, 0.51, 0.0], [0.31, 0.63, 0.02], [0.29, 0.74, 0.05]]];
    out.push(flip(ball([0.048, 0.125, -0.03], 0.024, 0x9a8560, { w: 7, h: 5 })));
    out.push(flip(tube(beam, 0.019, 0.005, D.antler, D.tip, { sides: 7, up: [0, 0, 1] })));
    for (const t of tines) out.push(flip(tube(t, 0.012, 0.003, D.antler, D.tip, { sides: 6 })));
  }
  return out;
}

function deerLegTop(hind, u) {
  const k = u ? 0.82 : 1;
  return [loft(hind ? [
    { p: [0, 0.1, 0.0], rx: 0.06, ry: 0.11, c: D.coat },
    { p: [0, -0.08, 0.02], rx: 0.068 * k, ry: 0.105 * k, c: D.coat },
    { p: [0, -0.27, -0.02], rx: 0.044 * k, ry: 0.058 * k, c: D.leg },
    { p: [0, -0.4, -0.085], rx: 0.032, ry: 0.041, c: D.leg },
    { p: [0, -0.45, -0.09], rx: 0.012, ry: 0.015, c: D.leg },
  ] : [
    { p: [0, 0.1, 0.0], rx: 0.055, ry: 0.085, c: D.coat },
    { p: [0, -0.1, 0.005], rx: 0.053 * k, ry: 0.07 * k, c: D.coat },
    { p: [0, -0.28, 0.0], rx: 0.036 * k, ry: 0.043 * k, c: D.leg },
    { p: [0, -0.41, 0.005], rx: 0.032, ry: 0.036, c: D.leg },
    { p: [0, -0.46, 0.005], rx: 0.012, ry: 0.014, c: D.leg },
  ], { sides: 9, div: 3, up: [0, 0, 1] })];
}
function deerLegLow(hind, u) {
  const z = hind ? 0.06 : 0.0, k = u ? 0.85 : 1;
  const out = [
    loft([
      { p: [0, 0.05, hind ? 0.01 : 0], rx: 0.012, ry: 0.014, c: D.leg },
      { p: [0, 0.01, hind ? -0.004 : 0], rx: 0.031, ry: 0.037, c: D.leg },
      { p: [0, -0.07, z * 0.15], rx: 0.025 * k, ry: 0.028 * k, c: D.shin },
      { p: [0, -0.24, z * 0.6], rx: 0.019 * k, ry: 0.022 * k, c: D.shin },
      { p: [0, -0.37, z], rx: 0.027, ry: 0.03, c: D.shin },
      { p: [0, -0.42, z + 0.02], rx: 0.022, ry: 0.026, c: D.leg },
    ], { sides: 8, div: 3, up: [0, 0, 1] }),
    ...both(loft([ // cloven hoof
      { p: [0.014, -0.4, z + 0.016], rx: 0.013, ry: 0.024, c: D.hoof },
      { p: [0.018, -0.45, z + 0.032], rx: 0.017, ry: 0.036, c: D.hoof },
      { p: [0.016, -0.497, z + 0.048], rx: 0.017, ry: 0.044, c: D.hoof },
    ], { sides: 7, div: 2, up: [0, 0, 1] })),
  ];
  if (u) out.push(ball([0, 0.015, hind ? -0.02 : 0.012], [0.041, 0.046, 0.046], D.gaunt, { w: 8, h: 6 }));
  return out;
}
const deerTail = () => [loft([
  { p: [0, 0.01, 0.02], rx: 0.03, ry: 0.025, c: D.back, b: D.white },
  { p: [0, -0.09, -0.035], rx: 0.045, ry: 0.024, c: D.back, b: D.white },
  { p: [0, -0.2, -0.04], rx: 0.032, ry: 0.018, c: D.back, b: D.white },
  { p: [0, -0.27, -0.02], rx: 0.006, ry: 0.006, c: D.white },
], { sides: 8, div: 3, up: [0, 0, 1], belly: 1, edge: [-0.2, 0.4] })];

// A bite: two rows of punctures in torn, wet skin, with blood running down from them. The jaws
// closed over the neck, so there is one on each side.
const BITE = [0.2, 1.18, 0.53];
function deerWound() {
  const red = 0x7c0c0c, wet = 0xa31414, deep = 0x240405;
  const side = (k) => {
    const out = [ball([0.17, 1.2, 0.53], [0.03, 0.095, 0.1], red, { rot: [0.3, 0.45, 0.35] }), ball([0.186, 1.2, 0.535], [0.022, 0.055, 0.06], deep, { rot: [0.3, 0.45, 0.35] })];
    for (const r of [1, -1]) for (let i = 0; i < 5; i++) {
      const a = -0.9 + i * 0.45;
      out.push(ball([0.185 - Math.abs(a) * 0.012 - (r > 0 ? 0.03 : 0), 1.2 + r * (0.06 + Math.cos(a) * 0.035), 0.53 + Math.sin(a) * 0.105], [0.012, 0.013, 0.011], i % 2 ? deep : wet, { w: 6, h: 5 }));
    }
    out.push( // runnels down the shoulder and the foreleg
      tube([[0.19, 1.15, 0.5], [0.222, 1.02, 0.47], [0.212, 0.88, 0.46], [0.185, 0.72 - k * 0.1, 0.46]], 0.013, 0.005, wet, red, { sides: 5 }),
      tube([[0.185, 1.14, 0.56], [0.19, 1.02, 0.555], [0.165, 0.9, 0.53]], 0.01, 0.006, red, red, { sides: 5 }),
      tube([[0.2, 1.13, 0.44], [0.228, 1.04, 0.4], [0.226, 0.94 + k * 0.05, 0.385]], 0.009, 0.004, wet, red, { sides: 5 }),
    );
    return out;
  };
  return [...side(1), ...side(0).map(mirror)];
}

export function makeDeer(buck, id, uncanny = false) {
  const g = new THREE.Group();
  const hash = (id * 2654435761) >>> 0;
  const coat = COATS[hash % COATS.length], size = 0.94 + (((hash >>> 8) % 100) / 100) * 0.12;
  const root = joint(g, 0, 0, 0);
  root.scale.setScalar(size * (buck ? 1.04 : 0.98));
  const b = !!buck, u = !!uncanny, tag = `${b ? 'buck' : 'doe'}${u ? '-u' : ''}`;
  root.add(part(`deer-body${u ? '-u' : ''}`, () => deerBody(u), coat));
  const neck = joint(root, 0, 1.2, 0.56);
  neck.add(part(`deer-neck-${tag}`, () => deerNeck(b, u), coat));
  const head = joint(neck, 0, u ? 0.69 : 0.6, 0.2);
  head.add(part(`deer-head-${tag}`, () => deerHead(b, u), coat));
  const tail = joint(root, 0, 1.2, -0.735);
  tail.add(part('deer-tail', deerTail, coat));
  const legs = [], knees = [];
  for (const [lx, lz, hind] of [[-0.135, 0.42, 0], [0.135, 0.42, 0], [-0.135, -0.47, 1], [0.135, -0.47, 1]]) {
    const leg = joint(root, lx, 0.92, lz);
    leg.add(part(`deer-leg-${hind}${u ? '-u' : ''}`, () => deerLegTop(hind, u), coat));
    const knee = joint(leg, 0, -0.42, hind ? -0.09 : 0.005);
    knee.add(part(`deer-shin-${hind}${u ? '-u' : ''}`, () => deerLegLow(hind, u), coat));
    legs.push(leg);
    knees.push(knee);
  }
  const wound = part('deer-wound', deerWound, WET_MAT);
  wound.visible = false;
  root.add(wound);
  const hb = hitbox(0.7, 1.45, 2.0, 0, 1.15, 0.2, { type: 'deer', id });
  g.add(hb);
  return {
    group: g, root, legs, knees, neck, head, tail, wound, hitbox: hb, uncanny: u,
    setBitten(v) { wound.visible = !!v; },
    // where the blood drips from, in world space
    biteAt(side, out) { return root.localToWorld(out.set(BITE[0] * side, BITE[1] - 0.3, BITE[2] - 0.06)); },
  };
}

// What is left once a hunter has been at a carcass with a knife: ribs, spine, skull and a wet patch.
export function makeRemains() {
  const bone = 0xd8ccb0, gore = 0x6e1512;
  return part('remains', () => {
    const out = [
      ball([0, 0.02, 0], [0.75, 0.02, 0.95], 0x3d0c0a, { w: 14, h: 4 }), ball([0.2, 0.05, -0.3], [0.2, 0.05, 0.26], gore), ball([-0.15, 0.05, 0.4], [0.14, 0.05, 0.16], gore),
      tube([[0, 0.1, -0.75], [0.05, 0.13, -0.3], [0.02, 0.15, 0.15], [-0.05, 0.12, 0.6], [-0.15, 0.1, 0.85]], 0.035, 0.028, bone),
    ];
    for (let i = 0; i < 7; i++) {
      const z = -0.3 + i * 0.11, r = 0.26 + Math.sin((i / 6) * Math.PI) * 0.08;
      out.push(tube([[0.02, 0.15, z], [r * 0.7, 0.3 + r * 0.3, z + 0.02], [r * 1.25, 0.22, z + 0.05], [r * 1.35, 0.05, z + 0.07]], 0.016, 0.009, bone, i % 2 ? gore : bone, { sides: 5 }));
      if (i % 3) out.push(tube([[0, 0.14, z], [-r * 0.6, 0.16, z + 0.02], [-r * 1.1, 0.05, z + 0.06]], 0.015, 0.008, bone, gore, { sides: 5 }));
    }
    out.push(put(loft([
      { p: [0, 0.03, -0.12], rx: 0.07, ry: 0.07, c: bone }, { p: [0, 0.04, 0], rx: 0.095, ry: 0.085, c: bone },
      { p: [0, 0.01, 0.14], rx: 0.05, ry: 0.05, c: bone }, { p: [0, -0.01, 0.32], rx: 0.03, ry: 0.03, c: 0xbfb08f },
    ], { sides: 8 }), [-0.25, 0.08, 1.02], [0.1, -0.5, 0.3]));
    for (const [x, z, a] of [[0.55, -0.6, 0.6], [-0.5, -0.55, -0.9], [0.5, 0.65, 2.2]]) {
      out.push(put(tube([[0, 0.04, -0.22], [0.01, 0.06, 0], [0, 0.04, 0.24]], 0.028, 0.022, bone), [x, 0, z], [0, a, 0]));
    }
    return out;
  });
}

// ------------------------------------------------------------------ bait and rope
// a joint of venison; laced meat is the sickly green one
export function makeMeat(laced) {
  const flesh = laced ? 0x6f7a34 : 0x9c2b25, dark = laced ? 0x3f5a1e : 0x6b1714, fat = laced ? 0xb9c77a : 0xe6cdb4, bone = 0xe2d7bd;
  return part(laced ? 'meat-laced' : 'meat-raw', () => {
    const out = [
      loft([
        { p: [0, 0.07, -0.16], rx: 0.03, ry: 0.03, c: flesh, b: fat }, { p: [0.01, 0.08, -0.08], rx: 0.1, ry: 0.07, c: flesh, b: fat },
        { p: [0, 0.085, 0.03], rx: 0.12, ry: 0.08, c: dark, b: fat }, { p: [-0.01, 0.075, 0.12], rx: 0.07, ry: 0.055, c: flesh, b: fat },
        { p: [0, 0.07, 0.17], rx: 0.03, ry: 0.03, c: flesh },
      ], { sides: 10 }),
      tube([[0, 0.07, 0.12], [0.01, 0.08, 0.22], [0, 0.075, 0.3]], 0.02, 0.018, bone),
      ball([0.018, 0.085, 0.31], 0.026, bone, { w: 7, h: 5 }), ball([-0.018, 0.075, 0.31], 0.026, bone, { w: 7, h: 5 }),
      tube([[-0.09, 0.13, -0.06], [-0.02, 0.165, 0], [0.07, 0.14, 0.06]], 0.008, 0.005, fat, fat, { sides: 4 }),
    ];
    if (laced) for (let i = 0; i < 6; i++) out.push(ball([Math.cos(i * 2.4) * 0.08, 0.13 + (i % 2) * 0.02, Math.sin(i * 2.4) * 0.09], 0.014, 0xc6ff4a, { w: 6, h: 5 }));
    return out;
  }, laced ? LACED_MAT : WET_MAT);
}

// a coil of rope on an iron hook; hangs on a cabin's east wall, facing -X
const ROPE = 0xc2a06a, ROPE2 = 0xa88452;
export function makeRopeCoil() {
  const g = new THREE.Group();
  const coil = part('rope-coil', () => {
    const out = [];
    for (let i = 0; i < 6; i++) out.push(put(loop([0, 0, 0], 0.27 + (i % 2) * 0.02, 0.2 + (i % 3) * 0.018, 0.018, i % 2 ? ROPE : ROPE2, { seg: 22 }), [-0.05 - i * 0.022, -0.24, (i % 2) * 0.012], [0, 0, Math.PI / 2 + ((i % 3) - 1) * 0.05]));
    out.push(tube([[-0.02, 0.02, 0.05], [-0.16, 0.0, 0.03], [-0.19, -0.1, -0.02], [-0.17, -0.5, -0.06], [-0.14, -0.72, -0.02]], 0.018, 0.016, ROPE, ROPE2));
    out.push(loop([-0.11, -0.02, 0], 0.085, 0.045, 0.016, 0x8d6f42, { seg: 12 }));
    return out;
  });
  g.add(coil, part('rope-hook', () => [tube([[0.1, 0.06, 0], [-0.06, 0.05, 0], [-0.19, 0.04, 0], [-0.22, 0.12, 0]], 0.014, 0.01, 0x23262b), ball([0.1, 0.06, 0], [0.02, 0.07, 0.05], 0x23262b)]));
  return { group: g, coil };
}

// ------------------------------------------------------------------ skinwalker
// A towering, emaciated thing wearing a deer's skull: digitigrade legs, a ribcage you can count,
// arms that nearly drag on the ground, a torn hide over its back and eyes that glow. Nothing on it
// is straight: the spine is a hook, the ribs are hoops, the antlers and claws all curl.
const S = {
  skin: 0x5d5850, shade: 0x27231f, sinew: 0x1d1613, bone: 0x9b917c, old: 0x6f6653, flesh: 0x4c1512, gore: 0x260807, hide: 0x2f231a, hide2: 0x1a130e,
  antler: 0x241c16, tip: 0x75684f, claw: 0x0c0a09, tooth: 0xb8ab8c, pit: 0x060404,
};
// hanging limbs: ry is depth, shaded on the back
const LIMB = { up: [0, 0, 1], edge: [0, 0.9] };
// sections of bare skin with a shaded back: [y, z, rx, ry]
const skinLoft = (rows, sides = 9) => loft(rows.map(([y, z, rx, ry]) => ({ p: [0, y, z], rx, ry, c: S.skin, b: S.shade })), { sides, ...LIMB });

let glowTex = null;
function eyeGlowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(230,224,205,0.75)');
  g.addColorStop(0.18, 'rgba(170,168,150,0.38)');
  g.addColorStop(0.5, 'rgba(70,74,68,0.14)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

function walkerPelvis() {
  const out = [
    ball([0, 0.0, 0], [0.24, 0.14, 0.16], S.skin, { b: S.shade }),
    ...both(tube([[0.08, 0.02, 0.15], [0.2, 0.1, 0.14], [0.29, 0.12, 0.02], [0.22, 0.06, -0.13]], 0.024, 0.02, S.bone, S.old)),
  ];
  // a filthy scrap of hide around the hips
  [-0.2, -0.1, 0.01, 0.11, 0.2].forEach((x, i) => out.push(tube([[x, 0.02, 0.15 - Math.abs(x) * 0.2], [x * 1.05, -0.18, 0.18], [x * 1.1, -0.4 - (i % 2) * 0.12, 0.14]], 0.05, 0.004, i % 2 ? S.hide : S.hide2, S.hide2, { sides: 5 })));
  [-0.18, -0.06, 0.06, 0.18].forEach((x, i) => out.push(tube([[x, 0.04, -0.14], [x * 1.05, -0.16, -0.2], [x * 1.1, -0.42 - (i % 2) * 0.14, -0.16]], 0.055, 0.004, i % 2 ? S.hide2 : S.hide, S.hide2, { sides: 5 })));
  return out;
}
const walkerThigh = () => [
  skinLoft([[0.07, 0, 0.09, 0.11], [-0.16, 0.025, 0.112, 0.15], [-0.42, 0.01, 0.075, 0.1], [-0.64, -0.01, 0.05, 0.058], [-0.76, 0, 0.055, 0.06]], 11),
  ...both(tube([[0.075, -0.02, 0.11], [0.085, -0.28, 0.13], [0.05, -0.55, 0.065], [0.03, -0.72, 0.045]], 0.014, 0.008, S.sinew, S.skin, { sides: 5 })),
  tube([[0, -0.1, -0.13], [0, -0.35, -0.1], [0, -0.6, -0.06], [0, -0.74, -0.055]], 0.016, 0.012, S.sinew, S.sinew, { sides: 5 }),
];
const walkerShin = () => [
  ball([0, -0.005, 0.02], [0.062, 0.075, 0.065], S.bone, { b: S.old }),
  skinLoft([[0, 0, 0.046, 0.055], [-0.2, -0.025, 0.055, 0.075], [-0.46, -0.005, 0.034, 0.043], [-0.73, 0, 0.036, 0.044]]),
  tube([[0, -0.2, -0.09], [0, -0.45, -0.06], [0, -0.72, -0.05]], 0.012, 0.015, S.sinew, S.sinew, { sides: 5 }),
];
const walkerFoot = () => [
  ball([0, 0, -0.012], [0.046, 0.06, 0.056], S.old),
  loft([
    { p: [0, 0.02, 0], rx: 0.036, ry: 0.042, c: S.skin, b: S.shade }, { p: [0, -0.2, 0.012], rx: 0.026, ry: 0.03, c: S.sinew },
    { p: [0, -0.44, 0.0], rx: 0.03, ry: 0.034, c: S.sinew }, { p: [0, -0.54, 0.02], rx: 0.044, ry: 0.048, c: S.shade }, { p: [0, -0.6, 0.03], rx: 0.03, ry: 0.034, c: S.claw },
  ], { sides: 8, up: [0, 0, 1] }),
  // a split, overgrown hoof that curls up at the points
  ...both(tube([[0.022, -0.54, 0.0], [0.034, -0.635, 0.05], [0.05, -0.665, 0.14], [0.045, -0.645, 0.24]], 0.036, 0.006, S.claw, S.claw, { sides: 7 })),
  tube([[0, -0.46, -0.03], [0, -0.53, -0.075], [0, -0.585, -0.09]], 0.016, 0.003, S.claw, S.claw, { sides: 5 }),
];

function walkerTorso() {
  const out = [
    loft([
      { p: [0, -0.06, 0], rx: 0.17, ry: 0.12, c: S.skin, b: S.shade }, { p: [0, 0.16, 0.035], rx: 0.105, ry: 0.085, c: S.skin, b: S.shade },
      { p: [0, 0.36, 0.02], rx: 0.115, ry: 0.09, c: S.skin, b: S.shade }, { p: [0, 0.6, -0.01], rx: 0.2, ry: 0.145, c: S.shade, b: S.gore },
      { p: [0, 0.88, -0.02], rx: 0.245, ry: 0.17, c: S.shade, b: S.gore }, { p: [0, 1.12, -0.035], rx: 0.24, ry: 0.165, c: S.skin, b: S.shade },
      { p: [0, 1.28, -0.02], rx: 0.15, ry: 0.13, c: S.skin, b: S.shade }, { p: [0, 1.38, 0.02], rx: 0.08, ry: 0.085, c: S.sinew },
    ], { sides: 14, up: [0, 0, 1], belly: 1, edge: [0.1, 0.8] }),
    // the hump it carries its head under, and the slope down to the shoulders
    ball([0, 1.24, -0.12], [0.27, 0.15, 0.15], S.skin, { b: S.shade, rot: [-0.4, 0, 0] }),
    ...both(loft([
      { p: [0.06, 1.27, -0.05], rx: 0.075, ry: 0.09, c: S.skin, b: S.shade }, { p: [0.26, 1.235, -0.03], rx: 0.07, ry: 0.075, c: S.skin, b: S.shade }, { p: [0.47, 1.16, 0.02], rx: 0.055, ry: 0.06, c: S.skin, b: S.shade },
    ], { sides: 9 })),
    // collar bones, shoulder blades, breastbone
    ...both(tube([[0.03, 1.19, 0.16], [0.18, 1.23, 0.16], [0.34, 1.21, 0.08], [0.46, 1.19, 0.04]], 0.018, 0.022, S.bone, S.old)),
    ...both(ball([0.2, 1.02, -0.2], [0.105, 0.17, 0.035], S.old, { rot: [0.12, -0.25, 0.28] })),
    ...both(tube([[0.1, 1.12, -0.225], [0.2, 1.08, -0.245], [0.32, 1.12, -0.18]], 0.014, 0.012, S.bone, S.bone, { sides: 5 })),
    tube([[0, 1.16, 0.175], [0, 0.95, 0.2], [0, 0.72, 0.185], [0, 0.6, 0.165]], 0.028, 0.012, S.bone, S.old),
  ];
  for (let i = 0; i < 8; i++) {
    // hoops hung from the spine, sagging towards the front
    const y = 1.1 - i * 0.092, w = 0.275 - Math.abs(i - 2) * 0.016 - Math.max(0, i - 4) * 0.03;
    const rib = [[0.03, y + 0.03, -0.215], [w * 0.75, y + 0.02, -0.17], [w * 1.04, y - 0.04, -0.01], [w * 0.82, y - 0.1, 0.14], [0.035, y - 0.115 + i * 0.012, 0.2 - i * 0.006]];
    out.push(mirror(tube(rib, 0.019, 0.013, S.bone, S.old)));
    // three on one side are snapped outwards over an open wound
    if (i > 2 && i < 6) out.push(tube([rib[0], rib[1], rib[2], [rib[2][0] + 0.05, rib[2][1] - 0.03, 0.12]], 0.019, 0.004, S.bone, S.flesh));
    else out.push(tube(rib, 0.019, 0.013, S.bone, S.old));
  }
  out.push(
    ball([0.14, 0.72, 0.11], [0.09, 0.14, 0.06], S.flesh), ball([0.15, 0.7, 0.14], [0.05, 0.085, 0.04], S.gore),
    tube([[0.13, 0.62, 0.16], [0.17, 0.5, 0.2], [0.1, 0.4, 0.17], [0.14, 0.27, 0.18], [0.11, 0.16, 0.17]], 0.024, 0.014, S.flesh, S.gore),
  );
  // backbone: every vertebra has a thorn, longest over the hump
  for (let i = 0; i < 13; i++) {
    const y = i * 0.108, k = Math.sin(Math.min(1, i / 10) * Math.PI * 0.6), z = -0.085 - 0.15 * Math.sin((Math.min(1, i / 9) * Math.PI) / 2);
    out.push(ball([0, y, z], [0.042, 0.04, 0.045], S.bone, { b: S.old, w: 7, h: 5 }));
    out.push(tube([[0, y, z - 0.02], [0, y + 0.015, z - 0.06 - k * 0.05], [0, y - 0.03, z - 0.09 - k * 0.1]], 0.022, 0.003, S.bone, S.tip, { sides: 5, up: [0, 1, 0] }));
  }
  return out;
}

// the stolen hide: a curved sheet from shoulder to shoulder with a ragged, moth-eaten hem,
// and a mane of matted fur where it is pulled over the hump
function walkerCape() {
  const NX = 18, NY = 10, pos = [], cols = [], idx = [], a = new THREE.Color(S.hide), b = new THREE.Color(S.hide2), c = new THREE.Color();
  for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) {
    const u = (i / NX) * 2 - 1, v = j / NY;
    const rag = 0.1 * Math.sin(i * 2.7) + 0.08 * Math.sin(i * 5.1 + 1) + 0.07 * (i % 2);
    const len = 0.98 + rag - u * u * 0.3, wide = 0.5 - v * 0.08;
    pos.push(Math.sin(u * 1.25) * wide, 0.06 - u * u * 0.06 - v * len, -0.1 + (1 - Math.cos(u * 1.25)) * 0.3 - Math.sin(v * 2.2) * 0.1 - Math.sin(i * 1.9) * 0.028 * v);
    c.copy(a).lerp(b, Math.min(1, v * 0.8 + (i % 3) * 0.12)).multiplyScalar(0.8 + ((i * 7 + j * 5) % 5) * 0.08);
    cols.push(c.r, c.g, c.b);
    const hole = j > 4 && (i * 5 + j * 3) % 23 === 0;
    if (i < NX && j < NY && !hole) { const p = j * (NX + 1) + i; idx.push(p, p + 1, p + NX + 1, p + 1, p + NX + 2, p + NX + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const out = [g];
  for (let i = 0; i < 26; i++) {
    const u = ((i * 0.618) % 1) * 2 - 1, h = (i * 0.37) % 1, x = Math.sin(u * 1.3) * 0.4, z = -0.1 + (1 - Math.cos(u * 1.3)) * 0.3;
    out.push(tube([[x * 0.85, 0.05 + h * 0.06, z + 0.05], [x, 0.03 + h * 0.05, z - 0.08], [x * 1.12, -0.12 - h * 0.1, z - 0.11 - h * 0.05]], 0.026, 0.002, i % 2 ? S.hide : S.hide2, S.hide2, { sides: 4, up: [0, 1, 0] }));
  }
  return out;
}
const walkerTatter = (k) => [loft([
  { p: [0, 0.08, 0], rx: 0.055, ry: 0.008, c: S.hide }, { p: [0.01, -0.14, -0.02], rx: 0.045, ry: 0.007, c: k ? S.hide : S.hide2 },
  { p: [-0.012, -0.34 - k * 0.07, 0.0], rx: 0.026, ry: 0.006, c: S.hide2 }, { p: [0.004, -0.52 - k * 0.11, -0.02], rx: 0.003, ry: 0.003, c: S.hide2 },
], { sides: 6, up: [0, 0, 1] })];

const walkerUpperArm = () => [
  ball([0, 0.01, 0], [0.085, 0.095, 0.085], S.skin, { b: S.shade }),
  skinLoft([[0.02, 0, 0.07, 0.075], [-0.2, 0.012, 0.058, 0.07], [-0.52, 0, 0.036, 0.043], [-0.94, 0, 0.036, 0.04]]),
  ...both(tube([[0.04, -0.12, 0.06], [0.045, -0.4, 0.045], [0.02, -0.8, 0.035]], 0.012, 0.007, S.flesh, S.sinew, { sides: 5 })),
];
const walkerForearm = () => [
  ball([0, 0, -0.015], [0.052, 0.062, 0.062], S.old, { b: S.bone }),
  tube([[0, 0.01, -0.05], [0, 0.03, -0.1], [0, 0.015, -0.15]], 0.028, 0.003, S.bone, S.tip, { sides: 5, up: [0, 1, 0] }), // a spur of elbow
  skinLoft([[0, 0, 0.038, 0.042], [-0.18, 0.01, 0.05, 0.055], [-0.5, 0, 0.03, 0.032], [-0.94, 0, 0.028, 0.026]]),
  tube([[0.025, -0.15, 0.045], [0.02, -0.5, 0.03], [0.01, -0.92, 0.025]], 0.009, 0.006, S.sinew, S.sinew, { sides: 5 }),
];
const walkerHand = (s) => [
  ball([0, 0, 0], [0.034, 0.036, 0.032], S.old),
  loft([{ p: [0, 0, 0], rx: 0.03, ry: 0.026, c: S.shade }, { p: [0, -0.09, 0.004], rx: 0.07, ry: 0.026, c: S.skin, b: S.shade }, { p: [0, -0.18, 0.008], rx: 0.082, ry: 0.022, c: S.sinew }], { sides: 9, up: [0, 0, 1] }),
  tube([[-s * 0.05, -0.07, 0.01], [-s * 0.115, -0.13, 0.04], [-s * 0.125, -0.23, 0.06]], 0.02, 0.014, S.skin, S.sinew),
  tube([[-s * 0.125, -0.22, 0.06], [-s * 0.125, -0.3, 0.085], [-s * 0.11, -0.36, 0.14]], 0.014, 0.001, S.claw),
];
// one long finger: a swollen knuckle and a sickle of a claw
const walkerFinger = () => [
  tube([[0, 0.02, 0], [0, -0.13, -0.012], [0, -0.25, 0]], 0.017, 0.015, S.skin, S.sinew),
  ball([0, -0.255, 0], [0.02, 0.024, 0.022], S.old, { w: 7, h: 5 }),
  tube([[0, -0.25, 0], [0, -0.35, 0.035], [0, -0.43, 0.075]], 0.014, 0.012, S.sinew),
  tube([[0, -0.41, 0.065], [0, -0.52, 0.11], [0, -0.6, 0.19], [0, -0.63, 0.29]], 0.017, 0.001, S.claw, S.claw, { sides: 7 }),
];

// ---- what the change did to it. The man came out of the deer, and it tore the deer apart on the way:
// the hide split and was left hanging, bones broke and set wrong, and some of them came out through the skin.
const STRAND = (a, b, sag, r = 0.005, c = S.gore) => tube([a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - sag, (a[2] + b[2]) / 2 + sag * 0.6], b], r, r * 0.6, c, S.flesh, { sides: 4 });
// the belly burst open from the breastbone down; the skin either side rolled back, strings of it still across the gap
function walkerBellyWound() {
  const out = [
    ball([0, 0.42, 0.1], [0.085, 0.2, 0.045], S.flesh, { b: S.gore }),
    ball([0.01, 0.36, 0.13], [0.05, 0.11, 0.025], 0x4a1a15, { b: S.gore }),
    // what is spilling out of it
    tube([[0.02, 0.3, 0.13], [0.06, 0.2, 0.17], [0.0, 0.1, 0.18], [-0.05, 0.02, 0.15], [-0.02, -0.08, 0.17]], 0.028, 0.02, 0x4e2a26, 0x2e1210, { sides: 7 }),
    tube([[-0.03, 0.26, 0.14], [-0.06, 0.12, 0.16], [-0.03, 0.0, 0.14]], 0.022, 0.016, 0x5a3530, 0x2e1210, { sides: 6 }),
  ];
  for (const y of [0.28, 0.36, 0.45, 0.53]) out.push(STRAND([-0.085, y, 0.12], [0.085, y + 0.02, 0.12], 0.03 + (y % 0.07) * 0.4, 0.006, S.flesh));
  // long drips
  for (const [x, y, l] of [[0.05, 0.25, 0.2], [-0.04, 0.22, 0.32], [0.0, 0.3, 0.14]]) out.push(tube([[x, y, 0.14], [x * 1.1, y - l * 0.6, 0.15], [x, y - l, 0.15]], 0.006, 0.002, S.gore, S.gore, { sides: 4 }));
  // a long gash down the side, where the ribs split the hide as they spread
  for (const s of [1, -1]) out.push(ball([s * 0.2, 0.78, 0.02], [0.03, 0.2, 0.05], S.gore, { b: S.flesh, rot: [0.1, 0, s * 0.25] }));
  return out;
}
function walkerBellySkin() {
  // the rolled-back lips of the split, and the stretch marks running away from it
  const out = [];
  for (const s of [1, -1]) {
    out.push(tube([[s * 0.06, 0.62, 0.12], [s * 0.105, 0.5, 0.135], [s * 0.115, 0.38, 0.13], [s * 0.1, 0.25, 0.12], [s * 0.05, 0.15, 0.11]], 0.022, 0.014, S.skin, S.flesh, { sides: 6 }));
    for (let i = 0; i < 6; i++) { const y = 0.2 + i * 0.075; out.push(tube([[s * 0.12, y, 0.11], [s * 0.17, y + 0.02, 0.06], [s * 0.2, y + 0.05, 0.0]], 0.006, 0.003, 0x7c5d55, S.shade, { sides: 4 })); }
  }
  return out;
}
// a bone that broke when the leg bent the wrong way, and came out through the front of the shin
const walkerShinBreak = () => [
  ball([0.0, -0.28, 0.05], [0.04, 0.05, 0.03], S.gore, { b: S.flesh }),
  tube([[0.0, -0.32, 0.03], [0.012, -0.27, 0.1], [0.02, -0.22, 0.15]], 0.02, 0.004, S.bone, S.tip, { sides: 6 }),
  tube([[-0.01, -0.3, 0.04], [-0.03, -0.31, 0.09], [-0.03, -0.29, 0.12]], 0.012, 0.002, S.old, S.tip, { sides: 5 }),
  tube([[0.0, -0.31, 0.06], [0.005, -0.4, 0.07], [0.0, -0.5, 0.06]], 0.006, 0.002, S.gore, S.gore, { sides: 4 }),
];
// the forearm grew longer than the skin would stretch: it split along the length and the bone shows
const walkerForearmSplit = () => [
  ball([0.03, -0.42, 0.0], [0.016, 0.22, 0.03], S.gore, { b: S.flesh }),
  tube([[0.035, -0.26, 0.0], [0.042, -0.42, 0.004], [0.035, -0.58, 0.0]], 0.013, 0.013, S.bone, S.old, { sides: 5 }),
  STRAND([0.02, -0.33, 0.03], [0.05, -0.35, -0.02], 0.01, 0.003, S.flesh), STRAND([0.02, -0.48, 0.03], [0.05, -0.5, -0.02], 0.012, 0.003, S.flesh),
];
// the shoulder came out of joint and stayed out: the ball of the bone shoves up through a tear
const walkerShoulderBreak = () => [
  ball([0.0, 0.07, -0.03], [0.06, 0.04, 0.05], S.gore, { b: S.flesh }),
  ball([0.0, 0.1, -0.03], [0.045, 0.04, 0.04], S.bone, { b: S.old }),
  tube([[0.0, 0.03, 0.03], [0.01, -0.05, 0.07], [0.0, -0.18, 0.07]], 0.006, 0.002, S.gore, S.gore, { sides: 4 }),
];
// the neck stretched until the skin gave way in rings
function walkerNeckTears() {
  const out = [];
  for (const [y, r] of [[0.12, 0.078], [0.3, 0.07]]) {
    out.push(loop([0, y, 0.0], r, r * 1.15, 0.013, S.gore, { seg: 16 }));
    out.push(loop([0, y + 0.03, 0.0], r + 0.008, r * 1.15 + 0.008, 0.008, S.skin, { seg: 16 }));
  }
  out.push(STRAND([0.07, 0.1, 0.03], [0.065, 0.16, 0.05], 0.01, 0.004), STRAND([-0.06, 0.28, 0.04], [-0.062, 0.34, 0.03], 0.01, 0.004));
  return out;
}
// patches of the deer's coat that have not come off yet: brown fur stuck to the grey skin, peeling at the edges
function furPatch(p, r, rot = [0, 0, 0], n = 5) {
  const out = [ball(p, r, D.coat, { b: D.back, rot })];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.3, x = p[0] + Math.cos(a) * r[0] * 0.9, y = p[1] + Math.sin(a) * r[1] * 0.9;
    out.push(tube([[x, y, p[2]], [x + Math.cos(a) * r[0] * 0.4, y + Math.sin(a) * r[1] * 0.3 - 0.03, p[2] + r[2] * 0.8], [x + Math.cos(a) * r[0] * 0.6, y - 0.08 - (i % 2) * 0.05, p[2] + r[2] * 1.5]], 0.018, 0.002, i % 2 ? D.coat : D.back, D.back, { sides: 4 }));
  }
  out.push(loop([p[0], p[1], p[2] - r[2] * 0.3], r[0] * 1.02, r[1] * 1.02, 0.007, S.gore, { rot: [Math.PI / 2 + rot[0], rot[1], rot[2]], seg: 14 }));
  return out;
}
const walkerFurThigh = () => [...furPatch([0.02, -0.28, 0.085], [0.085, 0.17, 0.04]), ...furPatch([-0.05, -0.5, -0.05], [0.05, 0.09, 0.03], [0, 0, 0], 3)];
const walkerFurArm = () => furPatch([0.02, -0.3, 0.045], [0.05, 0.15, 0.028]);
const walkerFurTorso = () => [
  ...furPatch([-0.2, 0.62, 0.05], [0.07, 0.16, 0.08], [0, 0, -0.3]),
  ...furPatch([0.1, 0.15, 0.08], [0.09, 0.07, 0.04], [0, 0, 0.2], 4),
];

// the old hoof, split in two when the fingers pushed out through it, still stuck to the back of the hand
const walkerHoofShell = () => [
  ...both(tube([[0.012, 0.03, -0.02], [0.03, -0.04, -0.045], [0.035, -0.12, -0.04]], 0.028, 0.008, S.claw, 0x2a221c, { sides: 6 })),
  ball([0, -0.02, -0.02], [0.03, 0.04, 0.02], S.gore, { b: S.flesh }),
];
// the deer's face, emptied out and left hanging off its shoulder by a strip of hide, upside down
function walkerDeerFace() {
  const C0 = D.coat, C1 = D.back, W0 = 0xa89a86, N = D.nose, X = 0.27, Z = 0.29;
  const out = [
    // the strip of neck hide it hangs by, over the shoulder
    tube([[0.36, 1.3, -0.04], [0.34, 1.26, 0.12], [0.3, 1.16, 0.22]], 0.06, 0.045, C1, C0, { sides: 6 }),
    // forehead to nose, upside down: wide at the brow, the muzzle tapering towards the ground
    loft([
      { p: [X, 1.17, Z - 0.05], rx: 0.07, ry: 0.03, c: C1, b: C1 }, { p: [X, 1.08, Z - 0.01], rx: 0.105, ry: 0.05, c: C1, b: C0 },
      { p: [X, 0.98, Z + 0.01], rx: 0.1, ry: 0.055, c: C0, b: C0 }, { p: [X, 0.88, Z + 0.02], rx: 0.07, ry: 0.048, c: C0, b: C1 },
      { p: [X, 0.78, Z + 0.025], rx: 0.055, ry: 0.042, c: C0, b: C1 }, { p: [X, 0.7, Z + 0.02], rx: 0.05, ry: 0.04, c: W0, b: C1 },
      { p: [X, 0.64, Z + 0.01], rx: 0.045, ry: 0.036, c: N }, { p: [X, 0.61, Z], rx: 0.02, ry: 0.016, c: N },
    ], { sides: 12, up: [0, 0, 1] }),
    // the nostrils
    ...[1, -1].map((s) => ball([X + s * 0.018, 0.625, Z + 0.035], [0.01, 0.014, 0.006], 0x030202)),
    // the slack lower lip hanging open, the white chin
    loft([{ p: [X, 0.7, Z + 0.05], rx: 0.04, ry: 0.012, c: W0 }, { p: [X, 0.62, Z + 0.08], rx: 0.035, ry: 0.012, c: W0, b: N }, { p: [X, 0.56, Z + 0.08], rx: 0.02, ry: 0.008, c: N }], { sides: 7, up: [0, 0, 1] }),
  ];
  for (const s of [1, -1]) {
    // the eyes are holes; the white rings round them are still there, and one lid still has its lashes
    out.push(ball([X + s * 0.066, 1.0, Z + 0.035], [0.028, 0.045, 0.012], 0x3b1a12, { rot: [0, 0, s * 0.5] }));
    out.push(ball([X + s * 0.066, 1.0, Z + 0.042], [0.012, 0.034, 0.01], 0x020101, { rot: [0, 0, s * 0.5] }));
    out.push(tube([[X + s * 0.068, 0.99, Z + 0.05], [X + s * 0.07, 0.95, Z + 0.06], [X + s * 0.068, 0.88, Z + 0.06]], 0.004, 0.002, S.gore, S.gore, { sides: 4 }));
  }
  // one ear flopped down beside it, the other torn off at the root
  out.push(loft([{ p: [X + 0.09, 1.1, Z], rx: 0.02, ry: 0.012, c: C0 }, { p: [X + 0.17, 1.03, Z + 0.01], rx: 0.055, ry: 0.012, c: D.ear, b: C0 }, { p: [X + 0.21, 0.92, Z + 0.02], rx: 0.03, ry: 0.01, c: C0 }, { p: [X + 0.22, 0.86, Z + 0.02], rx: 0.003, ry: 0.003, c: C1 }], { sides: 6, up: [0, 0, 1] }));
  out.push(ball([X - 0.1, 1.1, Z - 0.005], [0.022, 0.018, 0.016], S.gore));
  // the torn edge at the top, and the blood run down to the nose
  out.push(loop([X, 1.15, Z - 0.04], 0.075, 0.035, 0.012, S.gore, { seg: 12 }));
  out.push(tube([[X, 0.61, Z + 0.02], [X + 0.004, 0.52, Z + 0.03], [X, 0.44, Z + 0.03]], 0.006, 0.002, S.gore, S.gore, { sides: 4 }));
  return out;
}
// the deer's hind legs, emptied of the bones that are now its own, hanging off its hips like sleeves
function walkerDeerSleeves() {
  const C0 = 0x7e5c41, C1 = 0x4b3626, out = [];
  for (const s of [1, -1]) {
    const x = s * 0.17, sw = s > 0 ? 0 : 0.06;
    out.push(loft([
      { p: [x, -0.02, -0.15], rx: 0.06, ry: 0.025, c: C0, b: C1 }, { p: [x * 1.1, -0.3, -0.19 - sw], rx: 0.045, ry: 0.016, c: C0, b: C1 },
      { p: [x * 1.12, -0.62, -0.17 - sw], rx: 0.03, ry: 0.012, c: C1 }, { p: [x * 1.1, -0.9 - sw, -0.15 - sw], rx: 0.022, ry: 0.012, c: C1 },
      { p: [x * 1.08, -0.96 - sw, -0.14 - sw], rx: 0.03, ry: 0.024, c: D.hoof }, { p: [x * 1.08, -1.0 - sw, -0.13 - sw], rx: 0.004, ry: 0.004, c: D.hoof },
    ], { sides: 8, up: [0, 0, 1] }));
  }
  return out;
}

function walkerNeck() {
  const out = [loft([
    { p: [0, -0.05, -0.02], rx: 0.1, ry: 0.12, c: S.skin, b: S.shade }, { p: [0, 0.12, 0.0], rx: 0.07, ry: 0.08, c: S.sinew, b: S.shade },
    { p: [0, 0.28, 0.0], rx: 0.06, ry: 0.07, c: S.sinew, b: S.gore }, { p: [0, 0.46, 0.02], rx: 0.075, ry: 0.085, c: S.skin, b: S.shade },
  ], { sides: 10, up: [0, 0, 1], belly: 1 })];
  for (const x of [-0.055, -0.02, 0.025, 0.06]) out.push(tube([[x * 1.5, -0.04, 0.085], [x, 0.16, 0.085], [x * 0.9, 0.4, 0.1]], 0.014, 0.01, S.flesh, S.sinew, { sides: 5 }));
  for (let i = 0; i < 4; i++) {
    const y = 0.03 + i * 0.11;
    out.push(ball([0, y, -0.085], [0.036, 0.042, 0.045], S.bone, { b: S.old, w: 7, h: 5 }), tube([[0, y, -0.1], [0, y + 0.01, -0.15], [0, y - 0.03, -0.2]], 0.018, 0.002, S.bone, S.tip, { sides: 5, up: [0, 1, 0] }));
  }
  return out;
}

function walkerSkull() {
  const out = [
    // a real skull's profile: domed cranium, pinched behind the eyes, long tapering muzzle
    loft([
      { p: [0, 0.05, -0.22], rx: 0.05, ry: 0.06, c: S.old }, { p: [0, 0.09, -0.14], rx: 0.125, ry: 0.125, c: S.bone, b: S.old },
      { p: [0, 0.11, -0.02], rx: 0.15, ry: 0.13, c: S.bone, b: S.old }, { p: [0, 0.095, 0.1], rx: 0.125, ry: 0.112, c: S.bone, b: S.old },
      { p: [0, 0.07, 0.22], rx: 0.088, ry: 0.084, c: S.bone, b: S.old }, { p: [0, 0.035, 0.42], rx: 0.062, ry: 0.06, c: S.bone, b: S.old },
      { p: [0, 0.01, 0.6], rx: 0.056, ry: 0.044, c: S.bone, b: S.old }, { p: [0, -0.008, 0.7], rx: 0.03, ry: 0.02, c: S.old },
    ], { sides: 14, div: 3 }),
    ball([0, 0.052, 0.575], [0.03, 0.02, 0.085], S.pit, { rot: [0.16, 0, 0] }), // open nasal cavity
    // dried blood down the bridge, a crack over the dome
    tube([[0.02, 0.212, 0.06], [0.03, 0.17, 0.18], [0.018, 0.118, 0.32]], 0.012, 0.004, S.flesh, S.gore, { sides: 5 }),
    tube([[-0.02, 0.243, -0.03], [-0.07, 0.222, 0.0], [-0.06, 0.206, 0.06], [-0.095, 0.172, 0.09]], 0.006, 0.003, S.sinew, S.sinew, { sides: 4 }),
  ];
  for (const s of [1, -1]) {
    const f = (g) => out.push(s > 0 ? g : mirror(g));
    f(ball([0.108, 0.105, 0.135], [0.05, 0.062, 0.07], S.pit, { rot: [0, 0.5, 0] }));
    // brow ridge and cheekbone arch around the socket
    f(tube([[0.05, 0.165, 0.2], [0.115, 0.19, 0.16], [0.158, 0.165, 0.09], [0.16, 0.1, 0.04]], 0.02, 0.016, S.bone, S.old));
    f(tube([[0.07, 0.04, 0.26], [0.118, 0.035, 0.18], [0.158, 0.05, 0.08], [0.15, 0.06, -0.06]], 0.018, 0.015, S.bone, S.old));
    // sinew still holding the jaw on
    f(tube([[0.135, 0.04, 0.03], [0.128, -0.03, 0.06], [0.1, -0.1, 0.07]], 0.012, 0.01, S.flesh, S.gore, { sides: 5 }));
    f(tube([[0.115, 0.03, 0.1], [0.11, -0.04, 0.12], [0.085, -0.1, 0.12]], 0.007, 0.006, S.flesh, S.gore, { sides: 5 }));
    // a withered ear
    f(loft([{ p: [0.12, 0.12, -0.1], rx: 0.012, ry: 0.02, c: S.hide }, { p: [0.2, 0.12, -0.16], rx: 0.012, ry: 0.05, c: S.hide, b: S.hide2 }, { p: [0.3, 0.05, -0.2], rx: 0.006, ry: 0.035, c: S.hide2 }, { p: [0.35, -0.03, -0.2], rx: 0.003, ry: 0.006, c: S.hide2 }], { sides: 6 }));
    // fangs in front, then a saw of grinders
    for (let k = 0; k < 9; k++) {
      const z = 0.63 - k * 0.048, h = k === 1 ? 0.12 : k === 0 ? 0.075 : 0.05 + (k % 2) * 0.016, x = 0.034 + Math.min(1, k / 5) * 0.026;
      f(tube([[x, -0.018, z], [x + 0.006, -0.02 - h * 0.55, z + 0.004], [x, -0.02 - h, z - 0.012]], 0.011, 0.001, S.tooth, S.tooth, { sides: 5 }));
    }
    walkerAntlers(f, s, [0, 0, 0]);
  }
  // shreds of hide trailing from the back of the skull
  for (let i = 0; i < 6; i++) { const x = -0.11 + i * 0.044; out.push(tube([[x, 0.06, -0.17], [x * 1.2, -0.08, -0.25], [x * 1.3, -0.26 - (i % 3) * 0.07, -0.22]], 0.026, 0.002, S.hide, S.hide2, { sides: 4 })); }
  return out;
}
// antlers: gnarled beams that sweep out, up and back in over its head. One is broken off.
// They lie back along its neck, so lowering the head is enough to slip under a lintel. off: moves the base.
function walkerAntlers(f, s, off) {
  {
    const broken = s > 0;
    const A0 = ([x, y, z]) => { const dy = (y - 0.2) * 0.66, dz = (z + 0.08) * 0.66; return [0.1 + (x - 0.1) * 0.62, 0.2 + dy * 0.82 + dz * 0.57, -0.08 - dy * 0.57 + dz * 0.82]; };
    const A = (p) => { const [x, y, z] = A0(p); return [x + off[0], y + off[1], z + off[2]]; };
    const beam = [[0.1, 0.2, -0.08], [0.27, 0.36, -0.24], [0.53, 0.62, -0.3], [0.68, 0.98, -0.18], [0.6, 1.32, 0.06], [0.42, 1.5, 0.24]].slice(0, broken ? 4 : 6).map(A);
    const tine = (a, b, c, r) => f(tube([A(a), A(b), A(c)], r * 0.8, 0.003, S.antler, S.tip, { sides: 6, div: 4 }));
    f(ball(A([0.1, 0.2, -0.08]), [0.058, 0.04, 0.058], S.antler));
    f(tube(beam, 0.044, broken ? 0.026 : 0.006, S.antler, broken ? S.old : S.tip, { sides: 8, div: 4, up: [0, 0, 1] }));
    tine([0.2, 0.3, -0.18], [0.26, 0.44, 0.02], [0.2, 0.6, 0.16], 0.032);
    tine([0.42, 0.5, -0.29], [0.64, 0.56, -0.4], [0.84, 0.74, -0.42], 0.028);
    tine([0.58, 0.7, -0.29], [0.6, 0.86, -0.08], [0.5, 1.02, 0.06], 0.028);
    if (broken) for (const [dx, dy] of [[0.02, 0.08], [-0.03, 0.05], [0.03, 0.03]]) tine([0.68, 0.95, -0.18], [0.69 + dx, 1.0 + dy * 0.6, -0.17], [0.69 + dx * 1.5, 1.02 + dy, -0.15], 0.014);
    else {
      tine([0.69, 0.98, -0.18], [0.86, 1.14, -0.22], [0.9, 1.34, -0.16], 0.024);
      tine([0.61, 1.3, 0.05], [0.66, 1.46, 0.02], [0.6, 1.62, -0.04], 0.018);
    }
    // strips of velvet still peeling off them
    f(tube([[0.46, 0.53, -0.3], [0.48, 0.38, -0.31], [0.45, 0.24, -0.29]].map(A), 0.014, 0.002, S.flesh, S.gore, { sides: 4 }));
    f(tube([[0.62, 0.8, -0.25], [0.65, 0.62, -0.26], [0.63, 0.5, -0.23]].map(A), 0.011, 0.002, S.hide, S.hide2, { sides: 4 }));
  }
}

// The original skinwalker wears a man's skull, and it has gone wrong: the cranium too tall, one eye socket
// sunk deeper and lower than the other, a grin of human teeth running back past where the cheeks should end,
// a split down the forehead, and a deer's antlers forced out through the temples.
function walkerHumanSkull() {
  const out = [
    loft([
      { p: [0, 0.1, -0.22], rx: 0.07, ry: 0.07, c: S.old }, { p: [0, 0.16, -0.17], rx: 0.15, ry: 0.17, c: S.bone, b: S.old },
      { p: [0, 0.19, -0.07], rx: 0.178, ry: 0.215, c: S.bone, b: S.old }, { p: [0, 0.18, 0.04], rx: 0.17, ry: 0.205, c: S.bone, b: S.old },
      { p: [0, 0.15, 0.12], rx: 0.145, ry: 0.17, c: S.bone, b: S.old }, { p: [0, 0.12, 0.165], rx: 0.105, ry: 0.12, c: S.bone, b: S.old },
      { p: [0, 0.1, 0.18], rx: 0.04, ry: 0.05, c: S.old },
    ], { sides: 16, div: 3 }),
    // the face below the eyes: cheeks and the upper jaw, pushed forward into a snout it was never meant to have
    loft([
      { p: [0, -0.01, 0.0], rx: 0.13, ry: 0.07, c: S.bone, b: S.old }, { p: [0, -0.02, 0.1], rx: 0.125, ry: 0.07, c: S.bone, b: S.old },
      { p: [0, -0.025, 0.19], rx: 0.1, ry: 0.06, c: S.bone, b: S.old }, { p: [0, -0.03, 0.245], rx: 0.07, ry: 0.045, c: S.old },
    ], { sides: 12 }),
    // the nose: a black hole shaped like an upside-down heart
    ball([0, 0.035, 0.2], [0.03, 0.048, 0.03], S.pit),
    ball([0, 0.06, 0.2], [0.02, 0.025, 0.035], S.gore),
    // the forehead split open from the hairline to the bridge, still wet
    tube([[0, 0.39, -0.04], [0.008, 0.34, 0.08], [-0.006, 0.28, 0.14], [0.004, 0.2, 0.18]], 0.022, 0.01, S.gore, S.flesh, { sides: 5 }),
    tube([[0.03, 0.36, 0.02], [0.06, 0.3, 0.07], [0.05, 0.24, 0.12]], 0.006, 0.003, S.sinew, S.sinew, { sides: 4 }),
    tube([[-0.04, 0.38, -0.08], [-0.09, 0.33, -0.05], [-0.12, 0.27, -0.06], [-0.15, 0.2, -0.03]], 0.006, 0.003, S.sinew, S.sinew, { sides: 4 }),
  ];
  for (const s of [1, -1]) {
    const f = (g) => out.push(s > 0 ? g : mirror(g));
    // the sockets: deep and too big, and not level
    const low = s < 0 ? 0.022 : 0, big = s < 0 ? 1.25 : 1;
    f(ball([0.07, 0.105 - low, 0.138], [0.055 * big, 0.06 * big, 0.048], S.pit));
    f(tube([[0.015, 0.175 - low, 0.19], [0.07, 0.19 - low, 0.185], [0.125, 0.165 - low, 0.15], [0.13, 0.1 - low, 0.13]], 0.022, 0.016, S.bone, S.old));
    // cheekbones, the arch back to the ear hole
    f(tube([[0.06, 0.03, 0.2], [0.13, 0.04, 0.13], [0.165, 0.06, 0.03], [0.16, 0.07, -0.06]], 0.024, 0.016, S.bone, S.old));
    f(ball([0.162, 0.05, -0.07], [0.02, 0.026, 0.024], S.pit));
    // sinew still holding the jaw on
    f(tube([[0.15, 0.04, -0.02], [0.145, -0.04, 0.0], [0.12, -0.1, 0.02]], 0.014, 0.01, S.flesh, S.gore, { sides: 5 }));
    // a man's teeth, square and yellow, all the way along — far further back than a mouth goes
    for (let k = 0; k < 11; k++) {
      const a = k / 10, z = 0.235 - a * 0.25, x = 0.018 + Math.sin(a * 1.45) * 0.115, h = k < 2 ? 0.05 : 0.036 + (k % 3) * 0.006;
      f(tube([[x, -0.04, z], [x * 1.02, -0.04 - h * 0.6, z], [x, -0.04 - h, z - 0.004]], 0.013 - a * 0.003, 0.008, S.tooth, S.old, { sides: 5 }));
    }
    // and on the cheek, more of them, pushing out through the bone
    for (let k = 0; k < 4; k++) f(tube([[0.12 + k * 0.012, 0.0 + k * 0.025, 0.12 - k * 0.03], [0.15 + k * 0.012, -0.005 + k * 0.03, 0.125 - k * 0.03]], 0.011, 0.006, S.tooth, S.old, { sides: 5 }));
    // antlers, forced out through the temples, the skin around them torn
    walkerAntlers(f, s, [0.06, 0.13, 0.04]);
    f(loop([0.17, 0.34, -0.03], 0.055, 0.055, 0.014, S.flesh, { rot: [0, 0, -0.9], seg: 10 }));
  }
  // hair still stuck to the back of it in clumps, and strips of the face it used to wear
  for (let i = 0; i < 7; i++) { const x = -0.13 + i * 0.043; out.push(tube([[x, 0.2, -0.2], [x * 1.25, 0.02, -0.27], [x * 1.35, -0.2 - (i % 3) * 0.09, -0.24]], 0.024, 0.002, i % 2 ? S.hide : S.hide2, S.hide2, { sides: 4 })); }
  return out;
}
// the lower jaw that goes with it: a man's, but long, with a chin that hangs too far down
function walkerHumanJaw() {
  const out = [
    ...both(loft([
      { p: [0.14, 0.05, -0.06], rx: 0.016, ry: 0.045, c: S.old }, { p: [0.14, -0.06, -0.04], rx: 0.02, ry: 0.06, c: S.bone, b: S.old },
      { p: [0.115, -0.12, 0.06], rx: 0.02, ry: 0.04, c: S.bone, b: S.old }, { p: [0.065, -0.14, 0.16], rx: 0.02, ry: 0.035, c: S.bone, b: S.old }, { p: [0.012, -0.15, 0.2], rx: 0.022, ry: 0.04, c: S.old },
    ], { sides: 8 })),
    ball([0, -0.165, 0.2], [0.04, 0.045, 0.03], S.bone, { b: S.old }),
    loft([ // what is left of a tongue
      { p: [0, -0.1, 0.0], rx: 0.045, ry: 0.016, c: S.gore }, { p: [0, -0.09, 0.12], rx: 0.04, ry: 0.014, c: S.flesh }, { p: [0.01, -0.12, 0.22], rx: 0.02, ry: 0.008, c: 0x9c2a22 },
    ], { sides: 8 }),
  ];
  for (let k = 0; k < 10; k++) {
    const a = k / 9, z = 0.19 - a * 0.22, x = 0.016 + Math.sin(a * 1.45) * 0.105, h = 0.03 + (k % 3) * 0.006;
    out.push(...both(tube([[x, -0.12 + a * 0.03, z], [x, -0.12 + a * 0.03 + h * 0.6, z], [x * 0.98, -0.12 + a * 0.03 + h, z + 0.003]], 0.012, 0.007, S.tooth, S.old, { sides: 5 })));
  }
  return out;
}
function walkerJaw() {
  const out = [
    ...both(loft([
      { p: [0.095, 0.07, -0.02], rx: 0.014, ry: 0.04, c: S.old }, { p: [0.096, -0.02, 0.02], rx: 0.018, ry: 0.05, c: S.bone, b: S.old },
      { p: [0.076, -0.05, 0.18], rx: 0.017, ry: 0.032, c: S.bone, b: S.old }, { p: [0.048, -0.05, 0.38], rx: 0.016, ry: 0.024, c: S.bone, b: S.old }, { p: [0.015, -0.045, 0.55], rx: 0.018, ry: 0.018, c: S.old },
    ], { sides: 8 })),
    loft([ // a tongue, too long
      { p: [0, -0.03, 0.06], rx: 0.04, ry: 0.016, c: S.gore }, { p: [0, -0.012, 0.28], rx: 0.036, ry: 0.013, c: S.flesh }, { p: [0.01, -0.02, 0.5], rx: 0.026, ry: 0.01, c: S.flesh },
      { p: [0.03, -0.08, 0.64], rx: 0.016, ry: 0.007, c: 0x9c2a22 }, { p: [0.035, -0.17, 0.67], rx: 0.004, ry: 0.004, c: 0x9c2a22 },
    ], { sides: 8 }),
  ];
  for (let k = 0; k < 8; k++) {
    const z = 0.52 - k * 0.048, h = k === 1 ? 0.1 : 0.045 + (k % 2) * 0.014, x = 0.026 + k * 0.0075;
    out.push(...both(tube([[x, -0.035, z], [x + 0.006, -0.035 + h * 0.55, z + 0.005], [x, -0.035 + h, z - 0.008]], 0.01, 0.001, S.tooth, S.tooth, { sides: 5 })));
  }
  return out;
}
// the lashings once someone has tied it up: round the arms and chest, and round the shins
const chestRopes = () => {
  const out = [0.28, 0.35, 0.62, 0.69, 0.98, 1.05].map((y, i) => loop([0, y, 0.02], (i < 2 ? 0.45 : i < 4 ? 0.5 : 0.56) + (i % 2) * 0.015, i < 2 ? 0.25 : 0.29, 0.024, ROPE, { rot: [i % 2 ? 0.08 : -0.08, 0, i % 2 ? -0.07 : 0.07], seg: 26 }));
  out.push(tube([[-0.28, 1.06, 0.27], [0, 0.84, 0.36], [0.26, 0.62, 0.28]], 0.024, 0.024, ROPE), tube([[0.28, 1.06, 0.27], [0, 0.84, 0.37], [-0.26, 0.62, 0.28]], 0.024, 0.024, ROPE), ball([0, 0.84, 0.385], 0.055, ROPE2));
  return out;
};
const shinRopes = () => [-0.5, -0.44, -0.38].map((y, k) => loop([0, y, 0], 0.07, 0.078, 0.02, ROPE, { rot: [0, 0, k % 2 ? 0.1 : -0.1], seg: 14 }));

export const SKIN_SCALE = 1.3;
export const TURNED_SCALE = 0.72; // a bitten deer that turned: the same horror, a good deal smaller
const EYE_GEO = new THREE.SphereGeometry(0.026, 8, 6);
// a bitten deer that became one is smaller and still has some of its rusty coat
const TURNED_MAT = surface(new THREE.MeshStandardMaterial({ vertexColors: true, color: 0xe0b596, roughness: 0.5 }), GAUNT);

export function makeSkinwalker(turned = false) {
  const g = new THREE.Group();
  const root = joint(g, 0, 0, 0);
  root.scale.setScalar(SKIN_SCALE * (turned ? TURNED_SCALE : 1));
  const p = (key, make, m = turned ? TURNED_MAT : GAUNT_MAT) => part('sw-' + key, make, m);

  // ---- legs: hip -> knee (bends back) -> ankle -> hoof, like a deer's hind leg
  const legs = [];
  const pelvis = joint(root, 0, 1.83, 0);
  pelvis.add(p('pelvis', walkerPelvis));
  pelvis.add(part('sw-sleeves', walkerDeerSleeves, HIDE_MAT));
  for (const s of [-1, 1]) {
    const hip = joint(pelvis, s * 0.21, -0.05, 0);
    hip.rotation.x = -0.6;
    hip.add(p('thigh', walkerThigh));
    if (s < 0) hip.add(part('sw-furthigh', walkerFurThigh, HIDE_MAT));
    const knee = joint(hip, 0, -0.74, 0);
    knee.rotation.x = 1.3;
    knee.add(p('shin', walkerShin));
    if (s > 0) knee.add(part('sw-shinbreak', walkerShinBreak, WET_MAT));
    const ankle = joint(knee, 0, -0.72, 0);
    ankle.rotation.x = -0.85;
    ankle.add(p('foot', walkerFoot));
    legs.push({ hip, knee, ankle });
  }

  // ---- torso: hunched forward from the pelvis
  const torso = joint(root, 0, 1.83, 0);
  torso.rotation.x = 0.55;
  torso.add(p('torso', walkerTorso));
  torso.add(p('bellyskin', walkerBellySkin));
  torso.add(part('sw-belly', walkerBellyWound, WET_MAT));
  torso.add(part('sw-deerface', walkerDeerFace, HIDE_MAT));
  torso.add(part('sw-furtorso', walkerFurTorso, HIDE_MAT));
  const cape = joint(torso, 0, 1.2, -0.2);
  cape.add(p('cape', walkerCape, CLOTH_MAT));
  const tatters = [];
  for (let i = 0; i < 7; i++) {
    const k = i % 3, u = -0.9 + i * 0.3;
    const tg = joint(cape, Math.sin(u * 1.25) * 0.42, -0.78 + u * u * 0.2, -0.16 + (1 - Math.cos(u * 1.25)) * 0.3);
    tg.add(p('tatter' + k, () => walkerTatter(k), CLOTH_MAT));
    tatters.push(tg);
  }

  // ---- arms: absurdly long, three joints, four hooked fingers and a thumb each
  const arms = [];
  for (const s of [-1, 1]) {
    const sh = joint(torso, s * 0.47, 1.15, 0.02);
    sh.rotation.z = s * 0.12;
    sh.add(p('arm', walkerUpperArm));
    if (s > 0) sh.add(part('sw-shoulder', walkerShoulderBreak, WET_MAT));
    else sh.add(part('sw-furarm', walkerFurArm, HIDE_MAT));
    const elbow = joint(sh, 0, -0.95, 0);
    elbow.rotation.x = -0.35;
    elbow.add(p('forearm', walkerForearm));
    if (s < 0) elbow.add(part('sw-forearmsplit', walkerForearmSplit, WET_MAT));
    const wrist = joint(elbow, 0, -0.95, 0);
    wrist.add(p('hand' + s, () => walkerHand(s)));
    wrist.add(part('sw-hoofshell', walkerHoofShell, WET_MAT));
    const fingers = [];
    for (let k = 0; k < 4; k++) {
      const f = joint(wrist, -0.072 + k * 0.048, -0.17, 0.008);
      f.rotation.set(-0.3, 0, (k - 1.5) * 0.09);
      f.scale.setScalar([0.88, 1, 1.02, 0.84][k]);
      f.add(p('finger', walkerFinger));
      fingers.push(f);
    }
    arms.push({ sh, elbow, wrist, fingers, s });
  }

  // ---- neck + the skull
  const neck = joint(torso, 0, 1.25, 0.06);
  neck.rotation.x = -0.5;
  neck.add(p('neck', walkerNeck));
  neck.add(part('sw-necktears', walkerNeckTears, WET_MAT));
  const head = joint(neck, 0, 0.42, 0.02);
  head.scale.setScalar(turned ? 0.95 : 1.4); // the deer skull on a turned one stays deer-sized; the man's skull is swollen
  head.add(turned ? p('skull', walkerSkull) : p('hskull', walkerHumanSkull));
  const eyes = [];
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xc8c3ad, fog: false, toneMapped: false });
  const glowMat = new THREE.SpriteMaterial({ map: eyeGlowTexture(), color: 0xaaa899, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false });
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(EYE_GEO, eyeMat);
    // deep in the sockets of the man's skull (the left one sunk lower), or set in the deer's
    if (turned) eye.position.set(s * 0.128, 0.108, 0.172); else eye.position.set(s * 0.07, 0.105 - (s < 0 ? 0.022 : 0), 0.165);
    head.add(eye);
    const glow = new THREE.Sprite(glowMat);
    if (turned) glow.position.set(s * 0.15, 0.108, 0.22); else glow.position.set(s * 0.075, 0.105 - (s < 0 ? 0.022 : 0), 0.2);
    glow.scale.setScalar(turned ? 0.4 : 0.32);
    head.add(glow);
    eyes.push(glow);
  }
  // lower jaw, hinged so it can gape
  const jaw = joint(head, 0, -0.06, 0.06);
  jaw.add(turned ? p('jaw', walkerJaw) : p('hjaw', walkerHumanJaw));

  const ropes = [part('rope-chest', chestRopes), part('rope-shin', shinRopes), part('rope-shin', shinRopes)];
  [torso, legs[0].knee, legs[1].knee].forEach((o, i) => { ropes[i].visible = false; o.add(ropes[i]); });

  const hb = hitbox(1.1, 3.0, 1.1, 0, 1.6, 0.25, { type: 'skin' });
  root.add(hb);
  return {
    group: g, root, pelvis, legs, arms, torso, neck, head, jaw, eyes, eyeMat, glowMat, tatters, hitbox: hb, turned,
    setTied(v) { for (const r of ropes) r.visible = !!v; },
  };
}

// first-person skinwalker arms (for players who have turned)
export function makeClaws() {
  const g = new THREE.Group();
  const arms = [];
  for (const s of [-1, 1]) {
    const a = joint(g, s * 0.32, -0.32, -0.35);
    a.add(part('fp-arm' + s, () => {
      const out = [
        loft([
          { p: [0, -0.02, 0.2], rx: 0.055, ry: 0.06, c: S.skin, b: S.shade }, { p: [0, 0, -0.02], rx: 0.05, ry: 0.05, c: S.skin, b: S.shade },
          { p: [0, 0, -0.3], rx: 0.03, ry: 0.03, c: S.skin, b: S.shade }, { p: [0, 0.005, -0.42], rx: 0.055, ry: 0.03, c: S.shade }, { p: [0, 0, -0.5], rx: 0.05, ry: 0.022, c: S.shade },
        ], { sides: 9 }),
        tube([[0.02, 0.045, 0.1], [0.015, 0.05, -0.1], [0.005, 0.032, -0.3], [0, 0.03, -0.42]], 0.008, 0.005, S.sinew, S.sinew, { sides: 5 }),
        tube([[-s * 0.05, -0.01, -0.4], [-s * 0.1, 0.0, -0.46], [-s * 0.11, -0.03, -0.55]], 0.014, 0.002, S.skin, S.claw),
      ];
      for (let k = 0; k < 4; k++) {
        const x = -0.045 + k * 0.03, z = -0.49 - Math.sin(((k + 0.5) / 4) * Math.PI) * 0.03;
        out.push(tube([[x, 0, z], [x * 1.25, 0.035, z - 0.09], [x * 1.35, 0.01, z - 0.18]], 0.013, 0.01, S.skin, S.sinew, { bulge: 0.003 }));
        out.push(tube([[x * 1.35, 0.012, z - 0.17], [x * 1.4, 0.012, z - 0.24], [x * 1.4, -0.03, z - 0.31]], 0.011, 0.001, S.claw));
      }
      return out;
    }));
    a.rotation.y = s * 0.15;
    arms.push(a);
  }
  g.traverse((o) => { o.castShadow = false; });
  return { group: g, arms };
}
