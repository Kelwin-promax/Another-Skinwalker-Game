// Low-poly models built from primitives (no external assets needed).
import * as THREE from 'three';
import * as W from '/shared/world.js';

const matCache = new Map();
export function mat(color, opts = {}) {
  const key = color + '|' + JSON.stringify(opts);
  if (!matCache.has(key)) {
    matCache.set(key, new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.9, metalness: 0, ...opts }));
  }
  return matCache.get(key);
}
const geoCache = new Map();
function boxGeo(w, h, d) {
  const k = `${w}|${h}|${d}`;
  if (!geoCache.has(k)) geoCache.set(k, new THREE.BoxGeometry(w, h, d));
  return geoCache.get(k);
}
export function box(w, h, d, color, x = 0, y = 0, z = 0, opts) {
  const m = new THREE.Mesh(boxGeo(w, h, d), color && color.isMaterial ? color : mat(color, opts));
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
const HIT_MAT = new THREE.MeshBasicMaterial({ visible: false });
function hitbox(w, h, d, x, y, z, data) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), HIT_MAT);
  m.position.set(x, y, z);
  m.userData = data;
  return m;
}

// ------------------------------------------------------------------ deer
export function makeDeer(buck, id) {
  const g = new THREE.Group();
  const brown = 0x8a5a32, light = 0xc9a374, dark = 0x2e2216, white = 0xeee8dc;
  g.add(box(0.5, 0.55, 1.25, brown, 0, 1.05, 0));
  g.add(box(0.42, 0.18, 1.0, light, 0, 0.8, 0));
  g.add(box(0.46, 0.5, 0.4, brown, 0, 1.12, 0.55));
  g.add(box(0.13, 0.24, 0.1, white, 0, 1.22, -0.66));

  const neck = new THREE.Group();
  neck.position.set(0, 1.25, 0.62);
  g.add(neck);
  const nm = box(0.24, 0.65, 0.26, brown, 0, 0.28, 0.08);
  nm.rotation.x = 0.35;
  neck.add(nm);
  const head = new THREE.Group();
  head.position.set(0, 0.6, 0.2);
  neck.add(head);
  head.add(box(0.27, 0.27, 0.36, brown, 0, 0, 0.05));
  head.add(box(0.18, 0.17, 0.28, light, 0, -0.05, 0.3));
  head.add(box(0.1, 0.08, 0.06, 0x111111, 0, -0.01, 0.45));
  for (const s of [-1, 1]) {
    head.add(box(0.05, 0.05, 0.05, 0x080808, s * 0.14, 0.05, 0.12));
    const ear = box(0.06, 0.22, 0.13, brown, s * 0.17, 0.18, -0.06);
    ear.rotation.z = -s * 0.7;
    head.add(ear);
    if (buck) {
      const ant = 0xd8c8a0;
      const beam = box(0.05, 0.45, 0.05, ant, s * 0.12, 0.36, -0.04);
      beam.rotation.z = -s * 0.4;
      head.add(beam);
      const t1 = box(0.04, 0.24, 0.04, ant, s * 0.2, 0.5, 0.06);
      t1.rotation.x = 0.6;
      head.add(t1);
      const t2 = box(0.04, 0.28, 0.04, ant, s * 0.27, 0.62, -0.02);
      t2.rotation.z = -s * 0.15;
      head.add(t2);
    }
  }
  const legs = [];
  for (const [lx, lz] of [[-0.17, 0.48], [0.17, 0.48], [-0.17, -0.45], [0.17, -0.45]]) {
    const leg = new THREE.Group();
    leg.position.set(lx, 0.88, lz);
    leg.add(box(0.11, 0.84, 0.12, brown, 0, -0.42, 0));
    leg.add(box(0.12, 0.08, 0.14, dark, 0, -0.84, 0.01));
    g.add(leg);
    legs.push(leg);
  }
  const hb = hitbox(0.7, 1.45, 2.0, 0, 1.15, 0.2, { type: 'deer', id });
  g.add(hb);
  return { group: g, legs, neck, hitbox: hb };
}

// ------------------------------------------------------------------ rifle
export function makeRifle() {
  const g = new THREE.Group();
  const wood = 0x7a4a26, metal = 0x3a3e44, dark = 0x23262b;
  g.add(box(0.07, 0.13, 0.36, wood, 0, -0.035, 0.26));
  g.add(box(0.065, 0.06, 0.32, wood, 0, -0.03, -0.12));
  g.add(box(0.06, 0.08, 0.36, metal, 0, 0.02, -0.02, { metalness: 0.6, roughness: 0.4 }));
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.72, 8), mat(metal, { metalness: 0.7, roughness: 0.35 }));
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.03, -0.55);
  g.add(barrel);
  const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.034, 0.34, 20), mat(dark, { metalness: 0.5, roughness: 0.35 }));
  scope.rotation.x = Math.PI / 2;
  scope.position.set(0, 0.1, -0.04);
  g.add(scope);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.03, 10), new THREE.MeshStandardMaterial({ color: 0x3355aa, metalness: 0.9, roughness: 0.1, emissive: 0x112244 }));
  lens.position.set(0, 0.1, -0.215);
  lens.rotation.y = Math.PI;
  g.add(lens);
  for (const z of [-0.1, 0.05]) g.add(box(0.04, 0.05, 0.03, metal, 0, 0.065, z));
  const bolt = box(0.07, 0.02, 0.02, metal, 0.05, 0.035, 0.12);
  g.add(bolt);
  g.add(box(0.03, 0.05, 0.08, metal, 0, -0.04, 0.05));
  // eyepiece: the lens you look through. main.js puts a live zoomed render on it.
  const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.034, 0.05, 32), mat(dark, { metalness: 0.5, roughness: 0.35 }));
  bell.rotation.x = Math.PI / 2;
  bell.position.set(0, 0.1, 0.135);
  g.add(bell);
  const eyepiece = new THREE.Mesh(new THREE.CircleGeometry(0.039, 32), new THREE.MeshBasicMaterial({ color: 0x0a0d12 }));
  eyepiece.position.set(0, 0.1, 0.1605);
  g.add(eyepiece);
  const reticle = new THREE.Mesh(new THREE.CircleGeometry(0.039, 32), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
  reticle.position.set(0, 0.1, 0.161);
  reticle.visible = false;
  g.add(reticle);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.03, -0.93);
  g.add(muzzle);
  g.traverse((o) => { o.castShadow = false; });
  return { group: g, muzzle, bolt, eyepiece, reticle };
}

// first-person skinwalker arms (for players who have turned)
export function makeClaws() {
  const g = new THREE.Group();
  const pale = 0x5b554c, dark = 0x1c1816;
  const arms = [];
  for (const s of [-1, 1]) {
    const a = new THREE.Group();
    a.position.set(s * 0.32, -0.32, -0.35);
    const fore = box(0.09, 0.09, 0.55, pale, 0, 0, -0.2);
    a.add(fore);
    for (let k = -1; k <= 1; k++) {
      const c = box(0.018, 0.018, 0.22, dark, k * 0.03, 0.01, -0.56);
      c.rotation.x = -0.25;
      a.add(c);
    }
    a.rotation.y = s * 0.15;
    g.add(a);
    arms.push(a);
  }
  g.traverse((o) => { o.castShadow = false; });
  return { group: g, arms };
}

// ------------------------------------------------------------------ hunter
function nameSprite(name, color) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const x = c.getContext('2d');
  x.font = 'bold 30px system-ui, sans-serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.lineWidth = 6;
  x.strokeStyle = 'rgba(0,0,0,0.85)';
  x.strokeText(name, 128, 32);
  x.fillStyle = '#' + color.toString(16).padStart(6, '0');
  x.fillText(name, 128, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
  s.scale.set(1.6, 0.4, 1);
  s.position.y = 2.25;
  return s;
}

export function makeHunter(color, name, id) {
  const g = new THREE.Group();
  const body = new THREE.Group(); // everything that rotates with yaw
  g.add(body);
  const pants = 0x3b3f2a, boot = 0x2a1c10, skinC = 0xd9a77c, orange = 0xff6a00;
  const legs = [];
  for (const s of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(s * 0.14, 0.86, 0);
    leg.add(box(0.2, 0.86, 0.24, pants, 0, -0.43, 0));
    leg.add(box(0.22, 0.14, 0.32, boot, 0, -0.8, 0.04));
    body.add(leg);
    legs.push(leg);
  }
  const torso = new THREE.Group();
  torso.position.y = 0.86;
  body.add(torso);
  torso.add(box(0.56, 0.64, 0.32, color, 0, 0.32, 0));
  torso.add(box(0.58, 0.1, 0.34, orange, 0, 0.5, 0));
  torso.add(box(0.4, 0.5, 0.2, 0x4a3a22, 0, 0.34, -0.26));
  torso.add(box(0.3, 0.32, 0.3, skinC, 0, 0.82, 0));
  torso.add(box(0.34, 0.12, 0.34, orange, 0, 1.02, 0));
  torso.add(box(0.34, 0.04, 0.18, orange, 0, 0.97, 0.22));
  torso.add(box(0.05, 0.05, 0.02, 0x111111, -0.07, 0.86, 0.15));
  torso.add(box(0.05, 0.05, 0.02, 0x111111, 0.07, 0.86, 0.15));
  const arms = new THREE.Group();
  arms.position.set(0, 0.56, 0);
  torso.add(arms);
  arms.add(box(0.13, 0.13, 0.55, color, 0.22, -0.05, 0.22));
  arms.add(box(0.13, 0.13, 0.5, color, -0.16, -0.05, 0.32));
  const rifle = makeRifle();
  rifle.group.rotation.y = Math.PI;
  rifle.group.scale.setScalar(1.1);
  rifle.group.position.set(0.08, 0.02, 0.35);
  rifle.group.traverse((o) => { o.castShadow = true; });
  arms.add(rifle.group);
  // flashlight lens (glows when the flashlight is on)
  const lensMat = new THREE.MeshBasicMaterial({ color: 0x333333 });
  const lens = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.04), lensMat);
  lens.position.set(0.22, 0.0, 0.5);
  arms.add(lens);

  const hbBody = hitbox(0.62, 1.48, 0.5, 0, 0.74, 0, { type: 'player', id, head: false });
  const hbHead = hitbox(0.42, 0.42, 0.42, 0, 1.69, 0, { type: 'player', id, head: true });
  body.add(hbBody, hbHead);
  const tag = nameSprite(name, color);
  g.add(tag);
  return { group: g, body, torso, legs, arms, hitboxes: [hbBody, hbHead], hbHead, tag, lensMat, muzzle: rifle.muzzle };
}

// ------------------------------------------------------------------ skinwalker
// A towering, emaciated thing wearing a deer's skull: digitigrade legs, a ribcage you can
// count, arms that nearly drag on the ground, a torn hide over its back and eyes that glow.
let glowTex = null;
function eyeGlowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,240,220,1)');
  g.addColorStop(0.18, 'rgba(255,60,30,0.95)');
  g.addColorStop(0.5, 'rgba(160,10,0,0.35)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

export const SKIN_SCALE = 1.3;
export function makeSkinwalker() {
  const g = new THREE.Group();
  const root = new THREE.Group();
  root.scale.setScalar(SKIN_SCALE);
  g.add(root);
  const skinC = 0x6a6359, sinew = 0x2b2420, bone = 0xd6ccb4, flesh = 0x6e1d16, hide = 0x3b2a1e, antlerC = 0x4a3a2b, clawC = 0x0e0c0b;
  const fleshMat = mat(flesh, { roughness: 0.5 });

  // ---- legs: hip -> knee (bends back) -> ankle -> hoof, like a deer's hind leg
  const legs = [];
  const pelvis = new THREE.Group();
  pelvis.position.y = 1.72;
  root.add(pelvis);
  pelvis.add(box(0.5, 0.26, 0.34, skinC, 0, 0, 0));
  for (const s of [-1, 1]) pelvis.add(box(0.1, 0.12, 0.14, bone, s * 0.27, 0.08, 0.1)); // jutting hip bones
  for (const s of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(s * 0.21, -0.05, 0);
    hip.rotation.x = -0.6;
    hip.add(box(0.24, 0.78, 0.3, skinC, 0, -0.36, -0.02));
    hip.add(box(0.06, 0.5, 0.06, sinew, s * 0.1, -0.38, 0.13)); // stringy tendon down the thigh
    const knee = new THREE.Group();
    knee.position.y = -0.74;
    knee.rotation.x = 1.3;
    hip.add(knee);
    knee.add(box(0.13, 0.12, 0.13, bone, 0, 0, 0));
    knee.add(box(0.12, 0.72, 0.13, skinC, 0, -0.36, 0));
    const ankle = new THREE.Group();
    ankle.position.y = -0.72;
    ankle.rotation.x = -0.85;
    knee.add(ankle);
    ankle.add(box(0.09, 0.6, 0.1, sinew, 0, -0.3, 0));
    ankle.add(box(0.13, 0.12, 0.2, clawC, 0, -0.62, 0.05)); // split hoof
    ankle.add(box(0.03, 0.1, 0.16, 0x000000, 0, -0.63, 0.1));
    pelvis.add(hip);
    legs.push({ hip, knee, ankle });
  }

  // ---- torso: hunched forward from the pelvis
  const torso = new THREE.Group();
  torso.position.y = 1.72;
  torso.rotation.x = 0.55;
  root.add(torso);
  torso.add(box(0.3, 0.55, 0.22, skinC, 0, 0.3, 0.02)); // starved waist
  torso.add(box(0.56, 0.62, 0.36, 0x3a332d, 0, 0.84, 0)); // dark chest cavity
  for (let i = 0; i < 6; i++) {
    // ribs, pale and pronounced
    const y = 0.6 + i * 0.09, wid = 0.6 - Math.abs(i - 2.5) * 0.03;
    torso.add(box(wid, 0.035, 0.05, bone, 0, y, 0.19));
    for (const s of [-1, 1]) {
      const r = box(0.05, 0.035, 0.34, bone, s * (wid / 2), y - 0.02, 0.02);
      r.rotation.x = 0.12;
      torso.add(r);
    }
  }
  torso.add(box(0.06, 0.55, 0.06, bone, 0, 0.84, 0.21)); // sternum
  torso.add(box(0.14, 0.18, 0.05, fleshMat, 0.12, 0.42, 0.12)); // an open wound
  for (let i = 0; i < 9; i++) torso.add(box(0.09, 0.07, 0.09, bone, 0, 0.1 + i * 0.14, -0.2 - Math.sin(i / 8 * Math.PI) * 0.04)); // spine
  for (const s of [-1, 1]) {
    const blade = box(0.24, 0.3, 0.06, bone, s * 0.2, 1.05, -0.2);
    blade.rotation.z = s * 0.3;
    torso.add(blade);
  }
  torso.add(box(0.86, 0.2, 0.3, skinC, 0, 1.18, 0)); // bony shoulders
  // a stolen hide draped over its back, rotting into tatters
  const hideG = new THREE.Group();
  hideG.position.set(0, 1.2, -0.24);
  torso.add(hideG);
  const cape = box(0.95, 1.0, 0.05, hide, 0, -0.45, -0.03);
  cape.rotation.x = -0.12;
  hideG.add(cape);
  const tatters = [];
  for (let i = 0; i < 7; i++) {
    const tg = new THREE.Group();
    tg.position.set(-0.42 + i * 0.14, -0.95, -0.08);
    const len = 0.35 + ((i * 37) % 5) * 0.12;
    tg.add(box(0.1, len, 0.03, i % 3 === 0 ? 0x2a1d14 : hide, 0, -len / 2, 0));
    hideG.add(tg);
    tatters.push(tg);
  }

  // ---- arms: absurdly long, three joints, four hooked fingers each
  const arms = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Group();
    sh.position.set(s * 0.47, 1.15, 0.02);
    sh.rotation.z = s * 0.12;
    torso.add(sh);
    sh.add(box(0.16, 0.16, 0.16, bone, 0, 0, 0));
    sh.add(box(0.12, 0.95, 0.13, skinC, 0, -0.47, 0));
    sh.add(box(0.05, 0.4, 0.05, fleshMat, s * 0.06, -0.5, 0.05));
    const elbow = new THREE.Group();
    elbow.position.y = -0.95;
    elbow.rotation.x = -0.35;
    sh.add(elbow);
    elbow.add(box(0.11, 0.11, 0.11, bone, 0, 0, 0));
    elbow.add(box(0.09, 0.95, 0.1, skinC, 0, -0.47, 0));
    const wrist = new THREE.Group();
    wrist.position.y = -0.95;
    elbow.add(wrist);
    wrist.add(box(0.17, 0.2, 0.07, sinew, 0, -0.08, 0));
    const fingers = [];
    for (let k = 0; k < 4; k++) {
      const f = new THREE.Group();
      f.position.set(-0.075 + k * 0.05, -0.17, 0.01);
      f.rotation.x = -0.3;
      f.add(box(0.03, 0.26, 0.03, skinC, 0, -0.13, 0));
      const tip = new THREE.Group();
      tip.position.y = -0.26;
      tip.rotation.x = -0.5;
      f.add(tip);
      tip.add(box(0.026, 0.2, 0.026, sinew, 0, -0.1, 0));
      const claw = box(0.022, 0.2, 0.03, clawC, 0, -0.27, 0.03);
      claw.rotation.x = -0.45;
      tip.add(claw);
      wrist.add(f);
      fingers.push(f);
    }
    arms.push({ sh, elbow, wrist, fingers, s });
  }

  // ---- neck + the skull
  const neck = new THREE.Group();
  neck.position.set(0, 1.25, 0.06);
  neck.rotation.x = -0.5;
  torso.add(neck);
  for (let i = 0; i < 3; i++) neck.add(box(0.17 - i * 0.015, 0.15, 0.17, i % 2 ? sinew : skinC, 0, 0.08 + i * 0.13, 0));
  // hunched mass of muscle between the shoulders and the neck
  const hump = box(0.5, 0.3, 0.36, skinC, 0, 1.3, -0.08);
  hump.rotation.x = -0.4;
  torso.add(hump);
  const head = new THREE.Group();
  head.position.set(0, 0.42, 0.02);
  head.scale.setScalar(1.4);
  neck.add(head);
  head.add(box(0.34, 0.3, 0.38, bone, 0, 0.08, -0.02));              // cranium
  head.add(box(0.24, 0.17, 0.42, bone, 0, 0.02, 0.36));              // long snout
  head.add(box(0.17, 0.13, 0.16, bone, 0, 0.0, 0.62));               // snout tip
  head.add(box(0.05, 0.05, 0.08, 0x0a0806, -0.04, 0.06, 0.68));      // nasal holes
  head.add(box(0.05, 0.05, 0.08, 0x0a0806, 0.04, 0.06, 0.68));
  head.add(box(0.2, 0.04, 0.3, 0x9c927d, 0, 0.12, 0.38));            // cracks along the bridge
  for (let k = 0; k < 7; k++) for (const s of [-1, 1]) head.add(box(0.025, 0.06, 0.025, 0xeee6d2, s * 0.09, -0.08, 0.2 + k * 0.07)); // upper teeth
  const eyes = [];
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff2a10, fog: false, toneMapped: false });
  const glowMat = new THREE.SpriteMaterial({ map: eyeGlowTexture(), color: 0xff3a1a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false });
  for (const s of [-1, 1]) {
    head.add(box(0.11, 0.11, 0.08, 0x050404, s * 0.12, 0.1, 0.16)); // sunken sockets
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.03), eyeMat);
    eye.position.set(s * 0.12, 0.1, 0.2);
    head.add(eye);
    const glow = new THREE.Sprite(glowMat);
    glow.position.set(s * 0.12, 0.1, 0.24);
    glow.scale.setScalar(0.32);
    head.add(glow);
    eyes.push(glow);
  }
  // lower jaw, hinged so it can gape
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.06, 0.06);
  head.add(jaw);
  jaw.add(box(0.18, 0.07, 0.56, 0xc4b99f, 0, -0.04, 0.27));
  for (let k = 0; k < 6; k++) for (const s of [-1, 1]) jaw.add(box(0.022, 0.06, 0.022, 0xeee6d2, s * 0.07, 0.02, 0.18 + k * 0.07));
  jaw.add(box(0.1, 0.02, 0.4, 0x3a0b08, 0, 0.0, 0.25)); // tongue / gore
  // antlers: a main beam that branches, gnarled and uneven on each side
  const antlerMat = mat(antlerC);
  for (const s of [-1, 1]) {
    let cur = new THREE.Group();
    cur.position.set(s * 0.12, 0.2, -0.08);
    cur.rotation.set(-0.35, 0, -s * 0.55);
    head.add(cur);
    const segs = s < 0 ? 4 : 5;
    for (let i = 0; i < segs; i++) {
      const len = 0.42 - i * 0.04, th = 0.07 - i * 0.01;
      cur.add(box(th, len, th, antlerMat, 0, len / 2, 0));
      const tine = new THREE.Group();
      tine.position.y = len * 0.7;
      tine.rotation.set(0.9 - (i % 2) * 0.4, 0, s * (i % 2 ? 0.6 : -0.2));
      tine.add(box(th * 0.7, 0.32 - i * 0.03, th * 0.7, antlerMat, 0, 0.15, 0));
      cur.add(tine);
      const nxt = new THREE.Group();
      nxt.position.y = len;
      nxt.rotation.set(-0.3 + (i % 2) * 0.15, 0, -s * 0.28);
      cur.add(nxt);
      cur = nxt;
    }
  }
  // shreds of hide hanging from the neck
  for (let i = 0; i < 4; i++) {
    const strip = box(0.06, 0.3 + i * 0.05, 0.02, hide, -0.12 + i * 0.08, -0.1, -0.12);
    strip.rotation.x = 0.2;
    head.add(strip);
  }

  const hb = hitbox(1.1, 3.0, 1.1, 0, 1.6, 0.25, { type: 'skin' });
  root.add(hb);
  return { group: g, root, pelvis, legs, arms, torso, neck, head, jaw, eyes, tatters, hitbox: hb };
}

// ------------------------------------------------------------------ cabin doors & windows
// Built facing +Z (outside) in a local frame centred on the opening; main.js rotates them into place.
// setHp() shows the damage: cracks, splinters, missing planks, boards hanging off their nails…
const BAR_WOOD = 0x6b4426;
export function makeDoor(o) {
  const g = new THREE.Group();
  const w = o.w, h = o.y1, T = W.WALL_T;
  const woodMat = mat(0x7d5433), dark = mat(0x3a2414), raw = mat(0xd8b583), crackMat = mat(0x0b0705);
  g.add(box(0.14, h, T + 0.06, dark, -w / 2 - 0.02, h / 2, 0));
  g.add(box(0.14, h, T + 0.06, dark, w / 2 + 0.02, h / 2, 0));
  g.add(box(w + 0.3, 0.16, T + 0.06, dark, 0, h + 0.02, 0));
  const hinge = new THREE.Group();
  hinge.position.set(-w / 2 + 0.06, 0, -0.08);
  g.add(hinge);
  const leaf = new THREE.Group();
  hinge.add(leaf);
  const lw = w - 0.12, n = 4, pw = lw / n;
  const pieces = [];
  for (let i = 0; i < n; i++) {
    // each plank is three pieces so holes can be knocked through it
    const segs = [0, 0.33, 0.66, 1].map((k) => k * (h - 0.06));
    for (let j = 0; j < 3; j++) {
      const ph = segs[j + 1] - segs[j];
      const m = box(pw - 0.015, ph - 0.01, 0.09, woodMat, pw * (i + 0.5), 0.03 + segs[j] + ph / 2, 0);
      leaf.add(m);
      pieces.push({ m, f: 0.5 + ((i * 3 + j) * 0.37 % 1) * 0.45, i, j });
    }
  }
  for (const y of [0.5, h - 0.5]) leaf.add(box(lw - 0.06, 0.16, 0.05, dark, lw / 2, y, -0.07));
  const diag = box(0.13, Math.hypot(lw, h - 1), 0.05, dark, lw / 2, h / 2, -0.07);
  diag.rotation.z = Math.atan2(lw, h - 1);
  leaf.add(diag);
  leaf.add(box(0.06, 0.06, 0.24, mat(0x222222, { metalness: 0.6 }), lw - 0.15, 1.05, 0));
  // cracks + fresh splinters revealed as the door takes hits
  const scars = [];
  for (let k = 0; k < 14; k++) {
    const i = k % n, y = 0.4 + ((k * 0.618) % 1) * (h - 0.8);
    const len = 0.25 + ((k * 0.43) % 1) * 0.6;
    const c = box(0.02, len, 0.1, k % 3 === 2 ? raw : crackMat, pw * (i + 0.2 + ((k * 0.29) % 0.6)), y, 0.004);
    c.rotation.z = ((k * 0.77) % 1 - 0.5) * 0.7;
    c.visible = false;
    leaf.add(c);
    scars.push({ m: c, f: 0.08 + (k / 14) * 0.7 });
  }
  // the bar (trava): rests in two iron brackets on the inside wall when the door is locked
  const iron = mat(0x2a2a2a, { metalness: 0.6, roughness: 0.5 });
  for (const s of [-1, 1]) {
    g.add(box(0.06, 0.24, 0.22, iron, s * (w / 2 + 0.16), 1.2, -T / 2 - 0.1));
    g.add(box(0.2, 0.05, 0.22, iron, s * (w / 2 + 0.1), 1.09, -T / 2 - 0.1));
  }
  const bar = box(w + 0.55, 0.16, 0.12, BAR_WOOD, 0, 0, 0);
  g.add(bar);
  const barOn = { x: 0, y: 1.2, z: -T / 2 - 0.12, rz: 0 }, barOff = { x: w / 2 + 0.5, y: 1.25, z: -T / 2 - 0.12, rz: 1.42 };

  const api = {
    group: g, kind: 'door', hp: o.max, max: o.max, locked: false, open: 1, barT: 0, kick: 0, fall: 0, broken: false,
    setHp(hp) {
      const events = [];
      const f = 1 - hp / api.max;
      for (const sc of scars) sc.m.visible = f >= sc.f;
      for (const p of pieces) {
        const gone = f >= p.f && !(p.j === 0 && p.i % 2 === 0); // keep the bottoms so it doesn't look hollow
        if (gone && p.m.visible) events.push('splinter');
        p.m.visible = !gone;
      }
      if (hp <= 0 && !api.broken) { api.broken = true; events.push('break'); }
      if (hp > 0 && api.broken) { api.broken = false; api.fall = 0; }
      api.hp = hp;
      return events;
    },
    setLocked(l) { api.locked = l; },
    hit(k = 1) { api.kick = Math.min(1.4, api.kick + k); },
    update(dt, t) {
      const f = 1 - api.hp / api.max;
      const closed = api.locked && !api.broken;
      api.open += ((closed ? 0 : 1) - api.open) * Math.min(1, dt * 5);
      api.barT += ((closed ? 1 : 0) - api.barT) * Math.min(1, dt * 7);
      api.kick *= Math.exp(-dt * 7);
      if (api.broken) api.fall = Math.min(1, api.fall + dt * 1.6);
      // near the limit the whole door shudders on its own
      const tremble = f > 0.7 && !api.broken ? (f - 0.7) * 0.06 * Math.sin(t * 47) : 0;
      hinge.rotation.y = api.broken ? 0.15 : api.open * 1.45 + api.kick * 0.05 + tremble;
      hinge.rotation.x = -api.fall * api.fall * 1.5;
      leaf.position.z = -api.kick * 0.14 - f * 0.05 + tremble;
      leaf.rotation.z = api.broken ? 0.08 : tremble * 0.5;
      if (api.broken) {
        bar.position.set(0.3, 0.1, -T / 2 - 0.9);
        bar.rotation.set(0, 0.5, 0.05);
      } else {
        const k = api.barT;
        bar.position.set(barOff.x + (barOn.x - barOff.x) * k, barOff.y + (barOn.y - barOff.y) * k + api.kick * 0.04, barOff.z);
        bar.rotation.set(0, 0, barOff.rz * (1 - k));
      }
    },
  };
  api.update(1, 0);
  return api;
}

export function makeWindow(o) {
  const g = new THREE.Group();
  const w = o.w, y0 = o.y0, y1 = o.y1, hgt = y1 - y0, T = W.WALL_T, cy = (y0 + y1) / 2;
  const dark = mat(0x3a2414), plank = mat(0x8a6038), nail = mat(0x1d1d1d, { metalness: 0.6 }), raw = mat(0xd8b583);
  g.add(box(w + 0.2, 0.12, T + 0.12, dark, 0, y0 + 0.02, 0));
  g.add(box(w + 0.2, 0.12, T + 0.06, dark, 0, y1, 0));
  g.add(box(0.1, hgt, T + 0.06, dark, -w / 2, cy, 0));
  g.add(box(0.1, hgt, T + 0.06, dark, w / 2, cy, 0));
  // glazing with a cross mullion
  const glass = new THREE.Group();
  g.add(glass);
  const gm = new THREE.MeshStandardMaterial({ color: 0x9fbccc, transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0.2, depthWrite: false });
  const pane = new THREE.Mesh(new THREE.BoxGeometry(w - 0.1, hgt - 0.1, 0.02), gm);
  pane.position.set(0, cy, 0.12);
  glass.add(pane);
  glass.add(box(0.06, hgt - 0.1, 0.06, dark, 0, cy, 0.12));
  glass.add(box(w - 0.1, 0.06, 0.06, dark, 0, cy, 0.12));
  const cracks = new THREE.Group();
  const crackMat = new THREE.MeshBasicMaterial({ color: 0xe8eef2, transparent: true, opacity: 0.7 });
  for (let k = 0; k < 9; k++) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.25 + (k % 3) * 0.15, 0.012), crackMat);
    const a = (k / 9) * Math.PI * 2;
    c.position.set(-w / 4 + Math.cos(a) * 0.18, cy + Math.sin(a) * 0.18, 0.135);
    c.rotation.z = a + Math.PI / 2;
    cracks.add(c);
  }
  cracks.visible = false;
  glass.add(cracks);
  // three boards nailed across the inside
  const boards = [];
  const ys = [y0 + hgt * 0.2, cy, y1 - hgt * 0.2];
  const hangF = [0.42, 0.62, 0.8], fallF = [0.6, 0.8, 1.0];
  ys.forEach((y, i) => {
    const pivot = new THREE.Group();
    pivot.position.set(-w / 2 - 0.12, y, -T / 2 - 0.06);
    g.add(pivot);
    const bl = w + 0.34;
    const bd = box(bl, 0.24, 0.05, plank, bl / 2, 0, 0);
    bd.rotation.z = (i - 1) * 0.04;
    pivot.add(bd);
    pivot.add(box(0.05, 0.05, 0.07, nail, 0.06, 0, -0.01));
    const far = box(0.05, 0.05, 0.07, nail, bl - 0.06, 0, -0.01);
    pivot.add(far);
    const splint = box(0.3, 0.05, 0.055, raw, bl * 0.4, 0.06, 0);
    splint.visible = false;
    pivot.add(splint);
    boards.push({ pivot, bd, far, splint, y, hang: hangF[i], fall: fallF[i], state: 0, swing: 0, drop: 0, vy: 0 });
  });

  const api = {
    group: g, kind: 'window', hp: o.max, max: o.max, kick: 0, broken: false, shattered: false,
    setHp(hp) {
      const events = [];
      const f = 1 - hp / api.max;
      const shatter = f >= 0.18;
      cracks.visible = f >= 0.05 && !shatter;
      if (shatter && !api.shattered) events.push('shatter');
      api.shattered = shatter;
      pane.visible = !shatter;
      for (const b of boards) {
        b.splint.visible = f >= b.hang - 0.15;
        const st = f >= b.fall ? 2 : f >= b.hang ? 1 : 0;
        if (st === 2 && b.state !== 2) { events.push('board'); b.vy = 0; b.drop = 0; }
        if (st < 2) { b.pivot.position.y = b.y; b.drop = 0; }
        b.state = st;
      }
      if (hp <= 0 && !api.broken) events.push('break');
      api.broken = hp <= 0;
      api.hp = hp;
      return events;
    },
    hit(k = 1) { api.kick = Math.min(1.4, api.kick + k); },
    update(dt, t) {
      api.kick *= Math.exp(-dt * 7);
      for (const [i, b] of boards.entries()) {
        if (b.state === 0) {
          b.pivot.visible = true;
          b.pivot.rotation.z = Math.sin(t * 50 + i) * api.kick * 0.03;
          b.pivot.position.z = -T / 2 - 0.06 - api.kick * 0.06;
          b.far.visible = true;
        } else if (b.state === 1) {
          // torn off one nail: dangles and twitches
          b.pivot.visible = true;
          b.far.visible = false;
          b.swing += (-1.25 - b.swing) * Math.min(1, dt * 6);
          b.pivot.rotation.z = b.swing + Math.sin(t * 3 + i) * 0.05 + Math.sin(t * 40) * api.kick * 0.12;
        } else {
          b.vy -= 12 * dt;
          b.drop = Math.min(b.y - 0.1, b.drop - b.vy * dt);
          b.pivot.position.y = b.y - b.drop;
          b.pivot.position.z = -T / 2 - 0.6;
          b.pivot.rotation.z = -1.5;
        }
      }
      glass.position.z = -api.kick * 0.02;
    },
  };
  api.update(1, 0);
  return api;
}

// ------------------------------------------------------------------ bear trap
export function makeTrap(mine) {
  const g = new THREE.Group();
  const steel = mat(0x5d5f63, { metalness: 0.7, roughness: 0.45 });
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.04, 8), mat(0x3a2f26, { metalness: 0.5 }));
  plate.position.y = 0.03;
  g.add(plate);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.03, 4, 14), steel);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.03;
  g.add(ring);
  g.add(box(0.9, 0.03, 0.06, steel, 0, 0.03, 0));
  const jaws = [];
  for (const s of [-1, 1]) {
    const jaw = new THREE.Group();
    jaw.position.set(0, 0.04, s * 0.015);
    for (let k = 0; k < 7; k++) {
      const a = (k + 0.5) / 7 * Math.PI;
      const seg = box(0.2, 0.04, 0.035, steel, Math.cos(a) * 0.38, Math.sin(a) * 0.38, 0);
      seg.rotation.z = a + Math.PI / 2;
      jaw.add(seg);
      const tooth = box(0.03, 0.1, 0.025, steel, Math.cos(a) * 0.31, Math.sin(a) * 0.31, 0);
      tooth.rotation.z = a + Math.PI / 2;
      jaw.add(tooth);
    }
    g.add(jaw);
    jaws.push({ jaw, s });
  }
  if (mine) {
    const marker = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.56, 20), new THREE.MeshBasicMaterial({ color: 0xffaa33, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }));
    marker.rotation.x = -Math.PI / 2;
    marker.position.y = 0.05;
    g.add(marker);
  }
  const api = {
    group: g, closed: false, anim: 0,
    setClosed(c) { api.closed = c; },
    update(dt) {
      const target = api.closed ? 1 : 0;
      api.anim += Math.sign(target - api.anim) * Math.min(Math.abs(target - api.anim), dt * 14);
      for (const { jaw, s } of jaws) jaw.rotation.x = s * (Math.PI / 2) * (1 - api.anim) * 0.97;
    },
  };
  api.update(1);
  return api;
}

// ------------------------------------------------------------------ cabin
const CABIN_MATS = {
  log: 0x7a4b2a, post: 0x553620, floor: 0x8c6239, roofwood: 0x4b3a2e, stone: 0x77736b,
  wood: 0x9a6b3f, cloth: 0x7a2e2e, crate: 0xa07840, rug: 0x6b2d2d,
};
export function makeCabin(c) {
  const g = new THREE.Group();
  g.position.set(c.x, c.y, c.z);
  g.rotation.y = c.rot;
  const solids = [];
  for (const p of W.CABIN_PARTS) {
    if (p.mat === 'none') continue;
    let m;
    if (p.mat === 'ember') m = box(p.w, p.y1 - p.y0, p.d, new THREE.MeshBasicMaterial({ color: 0xff6a1a }), p.x, (p.y0 + p.y1) / 2, p.z);
    else m = box(p.w, p.y1 - p.y0, p.d, CABIN_MATS[p.mat] ?? 0x888888, p.x, (p.y0 + p.y1) / 2, p.z);
    g.add(m);
    solids.push(m);
  }
  // log stripes on the outside walls for texture
  const stripeMat = mat(0x5e3a20);
  const W2 = W.CABIN_W / 2, D2 = W.CABIN_D / 2;
  for (let y = 0.5; y < W.CABIN_H; y += 0.55) {
    for (const s of [-1, 1]) {
      g.add(box(W.CABIN_W + 0.1, 0.06, 0.06, stripeMat, 0, y, s * (D2 + 0.01)));
      g.add(box(0.06, 0.06, W.CABIN_D + 0.1, stripeMat, s * (W2 + 0.01), y, 0));
    }
  }
  // roof
  const H = W.CABIN_H, R = W.ROOF_RISE, over = 0.9;
  const slope = R / D2;
  const s = D2 + over;
  const len = s * Math.sqrt(1 + slope * slope);
  const ang = Math.atan(slope);
  const roofMat = mat(0x3d3029);
  for (const side of [-1, 1]) {
    const slab = box(W.CABIN_W + 1.4, 0.28, len, roofMat, 0, 0, 0);
    slab.rotation.x = side * ang;
    slab.position.set(0, H + R - (s / 2) * slope + 0.18, side * s / 2);
    g.add(slab);
    solids.push(slab);
  }
  // gables
  const shape = new THREE.Shape();
  shape.moveTo(-D2, 0); shape.lineTo(D2, 0); shape.lineTo(0, R); shape.lineTo(-D2, 0);
  const gGeo = new THREE.ExtrudeGeometry(shape, { depth: W.WALL_T, bevelEnabled: false });
  gGeo.rotateY(Math.PI / 2);
  for (const side of [-1, 1]) {
    const gm = new THREE.Mesh(gGeo, mat(CABIN_MATS.log));
    gm.castShadow = gm.receiveShadow = true;
    gm.position.set(side > 0 ? W2 - W.WALL_T : -W2, H, 0);
    g.add(gm);
    solids.push(gm);
  }
  // ridge beam
  g.add(box(W.CABIN_W + 1.6, 0.3, 0.3, mat(0x2e241e), 0, H + R + 0.2, 0));
  // lantern + fire light
  const lantern = box(0.18, 0.28, 0.18, new THREE.MeshBasicMaterial({ color: 0xffc070 }), W.LANTERN.x, 1.1, W.LANTERN.z);
  g.add(lantern);
  const ll = new THREE.PointLight(0xffb060, 10, 18, 1.4);
  ll.position.set(W.LANTERN.x, W.LANTERN.y, W.LANTERN.z);
  g.add(ll);
  const fl = new THREE.PointLight(0xff6a2a, 6, 11, 1.4);
  fl.position.set(W.FIRE.x, W.FIRE.y, W.FIRE.z);
  g.add(fl);
  return { group: g, solids, fireLight: fl, lanternLight: ll };
}
