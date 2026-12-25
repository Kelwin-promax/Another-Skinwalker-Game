// Skinwalker Island — client
import * as THREE from 'three';
import * as W from '/shared/world.js';
import { buildWorld, groundAt } from './world3d.js';
import * as M from './models.js';
import * as Creatures from './creatures.js';
import { Sfx } from './audio.js';
import { LIGHTWEIGHT } from './surface.js';
import { Vhs } from './vhs.js';

const $ = (id) => document.getElementById(id);
const sfx = new Sfx();
const SHOT_CD = 1.4;
const TRAP_CD = 0.8;
const CLAW_CD = 1.0;
const DEER_STEP = 0.13;      // seconds a deer takes to reach its last known spot: a bit over the 0.1 between updates
const PROXY = 1000;          // entity ids >= this are players disguised as deer / skinwalkers
const SCOPE_LENS_DEG = 40;   // angular size of the eyepiece on screen; scope fov = this / zoom
const ZOOM_MIN = 2, ZOOM_MAX = 16;
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// [distance from its middle to the window frame, how much higher it has to be at that moment]
const DIVE = [[-1.2, 0.01], [-1, -0.05], [-0.7, 0], [-0.4, -0.05], [-0.1, -0.07], [0.5, -0.07], [0.65, 0.02], [0.95, 0.05], [1.1, 0.11], [1.4, 0.17], [1.6, 0.14], [1.85, -0.07], [2.05, -0.1], [2.28, -0.15]];
const lerpAngle = (a, b, k) => a + wrapAngle(b - a) * k;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hex = (c) => '#' + (c >>> 0).toString(16).padStart(6, '0');

// ------------------------------------------------------------------ renderer / scene
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.CustomToneMapping; // graded in surface.js
renderer.autoClear = false;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.05, 1500);
camera.rotation.order = 'YXZ';
scene.add(camera);
const world = buildWorld(scene);

// ---- doors & windows: every opening of every cabin is a breakable barrier
const bars = world.cabins.map((cb) => W.OPENINGS.map((o) => {
  const m = o.kind === 'door' ? M.makeDoor(o) : M.makeWindow(o);
  m.group.position.set(o.x, 0, o.z);
  m.group.rotation.y = Math.atan2(o.nx, o.nz);
  cb.group.add(m.group);
  return m;
}));
// the rope hangs in one of the cabins; each has the hook
const ropeCoils = world.cabins.map((cb) => {
  const r = Creatures.makeRopeCoil();
  r.group.position.set(W.ROPE_HOOK.x, W.ROPE_HOOK.y, W.ROPE_HOOK.z);
  r.coil.visible = false;
  cb.group.add(r.group);
  return r.coil;
});
const OPEN_NAME = ['front door', 'front window', 'front window', 'back window', 'back window', 'side window', 'back door', 'side window', 'side window'];
function barPos(ci, oi, y = 1.4, off = 0) {
  const info = W.openingInfo(ci, oi, off);
  return new THREE.Vector3(off ? info.ox : info.x, W.CABINS[ci].y + y, off ? info.oz : info.z);
}

// first-person viewmodels live in their own scene so they never clip into walls
const vmScene = new THREE.Scene();
const vmCam = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.01, 10);
vmScene.add(vmCam);
const vmHemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1.3);
vmScene.add(vmHemi);
const vmDir = new THREE.DirectionalLight(0xffffff, 1.2);
vmDir.position.set(1, 2, 1);
vmScene.add(vmDir);
const rifle = M.makeRifle();
vmCam.add(rifle.group);
const RIFLE_SCALE = 0.72;
rifle.group.scale.setScalar(RIFLE_SCALE);
const VM_POS = new THREE.Vector3(0.17, -0.17, -0.62);
// aiming down sights: the eyepiece (local 0, 0.1, 0.1605) sits dead centre, close to the eye
const ADS_POS = new THREE.Vector3(0, -0.1 * RIFLE_SCALE, -0.062 - 0.1605 * RIFLE_SCALE);
rifle.group.position.copy(VM_POS);
const flashMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.95 }));
flashMesh.scale.set(1, 1, 2.2);
flashMesh.visible = false;
rifle.muzzle.add(flashMesh);
const claws = Creatures.makeClaws();
claws.group.visible = false;
vmCam.add(claws.group);

// ---- working rifle scope: a second camera renders a zoomed view onto the eyepiece
const scopeRT = new THREE.WebGLRenderTarget(512, 512, { samples: 2 });
const scopeCam = new THREE.PerspectiveCamera(SCOPE_LENS_DEG / 6, 1, 0.1, 1500);
// The eyepiece only carries the live picture while it is being drawn. The rest of the time it is
// just dark coated glass, otherwise the last frame seen through it would stay frozen on the lens.
const lensLive = new THREE.MeshBasicMaterial({ map: scopeRT.texture });
const lensGlass = new THREE.MeshBasicMaterial({ map: makeGlassTexture() });
rifle.eyepiece.material = lensGlass;
function makeGlassTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(50, 42, 4, 64, 64, 66);
  g.addColorStop(0, '#2c3d55');
  g.addColorStop(0.45, '#141d2b');
  g.addColorStop(1, '#05070b');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  x.strokeStyle = 'rgba(150,180,215,0.22)'; // a soft glint along the rim
  x.lineWidth = 5;
  x.beginPath();
  x.arc(64, 64, 46, Math.PI * 1.08, Math.PI * 1.55);
  x.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
rifle.reticle.material.map = makeReticleTexture();
rifle.reticle.material.needsUpdate = true;
function makeReticleTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const x = c.getContext('2d');
  const C = 256;
  // dark rim
  const g = x.createRadialGradient(C, C, C * 0.72, C, C, C);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.75, 'rgba(0,0,0,0.75)');
  g.addColorStop(1, 'rgba(0,0,0,1)');
  x.fillStyle = g;
  x.fillRect(0, 0, 512, 512);
  x.fillStyle = '#000';
  // thin crosshair + thick outer posts
  x.fillRect(C - 1, 40, 2, 432);
  x.fillRect(40, C - 1, 432, 2);
  x.fillRect(C - 5, 330, 10, 182);
  x.fillRect(0, C - 5, 182, 10);
  x.fillRect(330, C - 5, 182, 10);
  // mil dots
  for (let i = 1; i <= 4; i++) {
    for (const [dx, dy] of [[i, 0], [-i, 0], [0, i], [0, -i]]) {
      x.beginPath();
      x.arc(C + dx * 18, C + dy * 18, 3, 0, Math.PI * 2);
      x.fill();
    }
  }
  x.fillStyle = '#ff2a1a';
  x.beginPath();
  x.arc(C, C, 2.2, 0, Math.PI * 2);
  x.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---- lights
const BEAM = 62, BEAM_REACH = 120, BEAM_ANGLE = 0.8; // brightness at night, metres, half the cone in radians
const flashlight = new THREE.SpotLight(0xfff0d4, 0, BEAM_REACH, BEAM_ANGLE, 0.6, 0.9);
if (!LIGHTWEIGHT) {
  // trees and bodies throw long shadows that move with your hand
  flashlight.castShadow = true;
  flashlight.shadow.mapSize.set(1024, 1024);
  flashlight.shadow.camera.near = 0.6;
  flashlight.shadow.bias = -0.004;
  flashlight.shadow.normalBias = 0.12;
}
flashlight.position.set(0.25, -0.2, 0);
camera.add(flashlight);
flashlight.target.position.set(0, 0, -10);
camera.add(flashlight.target);
const muzzleLight = new THREE.PointLight(0xffc870, 0, 14, 2);
muzzleLight.position.set(0.2, -0.1, -1);
camera.add(muzzleLight);
// every hunter carries a flashlight; the closest few actually light the world
const REMOTE_LIGHTS = 4;
const remoteLights = [];
for (let i = 0; i < REMOTE_LIGHTS; i++) {
  const l = new THREE.SpotLight(0xfff0d4, 0, BEAM_REACH, BEAM_ANGLE, 0.6, 0.9);
  scene.add(l);
  scene.add(l.target);
  remoteLights.push(l);
}

// ------------------------------------------------------------------ state
const me = {
  id: 0, color: 0xffffff, pos: new THREE.Vector3(0, 30, 0), vel: new THREE.Vector3(), velY: 0, yaw: 0, pitch: 0,
  onGround: true, hp: 100, alive: false, crouch: false, scoped: false, flash: true, holdBreath: false,
  trappedUntil: 0, lastShot: -10, lastTrap: -10, lastClaw: -10, eye: 1.65, recoil: 0, bobT: 0, stepT: 0, shake: 0,
  moving: false, respawnAt: 0, ads: 0, zoom: 6, range: 0,
  form: 'human', isSkin: false, infectedDays: null, stunUntil: 0,
  lastLife: false, spectator: false, specId: 0,
};
let joined = false, locked = false, chatting = false, wantsConnection = false, retryTimer = 0, retryDelay = 1000;
const net = { ws: null, sendT: 0, resume: null };
const phase = { night: false, left: 300, misses: 0, need: 4, skins: 1 };
const inv = { meat: 0, dosed: 0, rope: 0 };
const ropeAt = { c: 0, up: 0, spoiled: false }; // spoiled: one tore loose, no skinwalker takes the bait again
let act = null;                                 // hold-to-use action in progress: { k, t0, dur }
let nightF = 0, clockT = 0, damageA = 0, fearA = 0, nextBeat = 0, rangeT = 0, scopeDownT = 0;
const vhs = new Vhs(LIGHTWEIGHT);
let tapeNo = 1;
const searchingMe = new Set(); // skinwalkers going through the cabin looking for this hunter, hidden in a wardrobe
let musicI = 0, sightedMeT = -99, chaseUntil = -99, lastBashNear = -99, lastHurtT = -99, gameOverT = 0, matchOver = false;
const roster = new Map();
const remotes = new Map();
const deers = new Map();
const corpses = [];
const carcasses = new Map(); // server id -> the corpse that can still be butchered
const traps = new Map();
const effects = [];
const skins = new Map(); // sid -> skinwalker entity (0 = the island's own, PROXY+id = a turned hunter)
const keys = {};

function lockPointer() {
  try { const p = renderer.domElement.requestPointerLock?.(); if (p && p.catch) p.catch(() => {}); } catch { /* needs a user gesture */ }
}
function send(msg) { if (net.ws && net.ws.readyState === 1) net.ws.send(JSON.stringify(msg)); }

// ------------------------------------------------------------------ HUD helpers
let spreadT = -10; // when we last told everyone the infection spread
let centerTimer = 0;
function showCenter(big, small = '', color = '#fff', dur = 4) {
  $('centerBig').textContent = big;
  $('centerBig').style.color = color;
  $('centerSmall').textContent = small;
  $('center').classList.add('show');
  clearTimeout(centerTimer);
  centerTimer = setTimeout(() => $('center').classList.remove('show'), dur * 1000);
}
function addFeed(html) {
  const d = document.createElement('div');
  d.innerHTML = html;
  $('feed').prepend(d);
  while ($('feed').children.length > 6) $('feed').lastChild.remove();
  setTimeout(() => d.remove(), 8000);
}
function addChat(text, name, color, sys) {
  const d = document.createElement('div');
  if (sys) { d.className = 'sys'; d.textContent = text; }
  else d.innerHTML = `<b style="color:${hex(color)}">${esc(name)}:</b> ${esc(text)}`;
  $('chatLog').append(d);
  while ($('chatLog').children.length > 8) $('chatLog').firstChild.remove();
}
const pname = (name, id) => {
  const info = roster.get(id);
  return `<b style="color:${info ? hex(info.color) : '#fff'}">${esc(name)}</b>`;
};
function renderScoreboard() {
  const rows = [...roster.values()].sort((a, b) => (b.skinKills * 5 + b.deerKills + b.kills * 2) - (a.skinKills * 5 + a.deerKills + a.kills * 2));
  $('scoreBody').innerHTML = rows.map((p) => `<tr class="${p.id === me.id ? 'me' : ''}"><td style="color:${hex(p.color)}">${esc(p.name)}</td><td>${p.deerKills}</td><td>${p.kills}</td><td>${p.skinKills}</td><td>${p.deaths}</td></tr>`).join('');
}

// ------------------------------------------------------------------ effects
const partGeo = new THREE.BoxGeometry(0.07, 0.07, 0.07);
function puff(pos, color, n = 8, speed = 3, life = 0.7, size = 1) {
  const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, depthWrite: false });
  for (let i = 0; i < n; i++) {
    const p = new THREE.Mesh(partGeo, m);
    p.position.copy(pos);
    p.scale.setScalar(size * (0.6 + Math.random()));
    scene.add(p);
    const v = new THREE.Vector3((Math.random() - 0.5) * speed, Math.random() * speed, (Math.random() - 0.5) * speed);
    effects.push({ obj: p, life, max: life, vel: v, grav: 6, mat: i === n - 1 ? m : null, fadeMat: m });
  }
}
function smoke(pos, color = 0x111111, n = 30) {
  const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false });
  const geo = new THREE.IcosahedronGeometry(0.5, 0);
  for (let i = 0; i < n; i++) {
    const p = new THREE.Mesh(geo, m);
    p.position.copy(pos).add(new THREE.Vector3((Math.random() - 0.5) * 2, Math.random() * 2.5, (Math.random() - 0.5) * 2));
    p.scale.setScalar(0.6 + Math.random() * 1.4);
    scene.add(p);
    effects.push({ obj: p, life: 2.5, max: 2.5, vel: new THREE.Vector3((Math.random() - 0.5) * 2, 1 + Math.random() * 2, (Math.random() - 0.5) * 2), grav: -0.5, grow: 0.8, fadeMat: m, mat: i === n - 1 ? m : null, geo: i === n - 1 ? geo : null });
  }
}
function tracer(a, b) {
  const len = a.distanceTo(b);
  if (len < 0.5) return;
  const m = new THREE.MeshBasicMaterial({ color: 0xffe6a0, transparent: true, opacity: 0.75, depthWrite: false });
  const geo = new THREE.BoxGeometry(0.03, 0.03, len);
  const t = new THREE.Mesh(geo, m);
  t.position.copy(a).lerp(b, 0.5);
  t.lookAt(b);
  scene.add(t);
  effects.push({ obj: t, life: 0.3, max: 0.3, fadeMat: m, mat: m, geo });
}
// blood on the ground: a ring buffer of flat splats, so a bleeding deer leaves a trail to follow
const SPLATS = 300;
const splats = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 9).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x5e0909, roughness: 0.35, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), SPLATS);
splats.frustumCulled = false;
splats.receiveShadow = true;
let splatN = 0;
const splatM = new THREE.Matrix4(), splatQ = new THREE.Quaternion(), splatUp = new THREE.Vector3(0, 1, 0), splatNrm = new THREE.Vector3();
function clearSplats() {
  splatM.makeScale(0, 0, 0);
  for (let i = 0; i < SPLATS; i++) splats.setMatrixAt(i, splatM);
  splats.instanceMatrix.needsUpdate = true;
}
clearSplats();
scene.add(splats);
function splat(x, z, size) {
  const y = groundAt(x, z, splatNrm);
  splatQ.setFromUnitVectors(splatUp, splatNrm);
  splatM.compose(new THREE.Vector3(x, y + 0.02, z), splatQ, new THREE.Vector3(size * (0.7 + Math.random() * 0.6), 1, size * (0.7 + Math.random() * 0.6)));
  splats.setMatrixAt(splatN, splatM);
  splats.instanceMatrix.needsUpdate = true;
  splatN = (splatN + 1) % SPLATS;
}
const dropGeo = new THREE.SphereGeometry(0.022, 6, 5).scale(1, 1.7, 1), dropMat = new THREE.MeshStandardMaterial({ color: 0x8e0f0f, roughness: 0.2 });
function drip(pos) {
  const p = new THREE.Mesh(dropGeo, dropMat);
  p.position.copy(pos);
  scene.add(p);
  effects.push({ obj: p, life: 3, max: 3, vel: new THREE.Vector3((Math.random() - 0.5) * 0.2, 0, (Math.random() - 0.5) * 0.2), grav: 9, floor: groundAt(pos.x, pos.z) });
}
function updateEffects(dt) {
  for (let i = effects.length - 1; i >= 0; i--) {
    const e = effects[i];
    e.life -= dt;
    if (e.floor !== undefined && e.obj.position.y <= e.floor) { splat(e.obj.position.x, e.obj.position.z, 0.07); e.life = 0; }
    if (e.vel) {
      e.vel.y -= (e.grav ?? 0) * dt;
      e.obj.position.addScaledVector(e.vel, dt);
    }
    if (e.grow) e.obj.scale.multiplyScalar(1 + e.grow * dt);
    if (e.fadeMat && e.mat) e.fadeMat.opacity = Math.max(0, e.life / e.max);
    if (e.life <= 0) {
      scene.remove(e.obj);
      if (e.mat) e.mat.dispose();
      if (e.geo) e.geo.dispose();
      effects.splice(i, 1);
    }
  }
}

// ------------------------------------------------------------------ entities
function makeBeam() {
  const geo = new THREE.ConeGeometry(2.2, 16, 16, 1, true);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, 8);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xfff2c0, transparent: true, opacity: 0.05, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  m.position.set(0.22, 0, 0.52);
  m.visible = false;
  return m;
}
function getRemote(id) {
  let r = remotes.get(id);
  const info = roster.get(id) || { name: '…', color: 0xbbbbbb };
  if (r && r.name !== info.name) { scene.remove(r.model.group); remotes.delete(id); r = null; }
  if (!r) {
    const model = M.makeHunter(info.color, info.name, id);
    const beam = makeBeam();
    model.arms.add(beam);
    scene.add(model.group);
    r = { id, model, beam, name: info.name, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, tx: 0, ty: 0, tz: 0, tyaw: 0, tpitch: 0, flags: 1, walk: 0, fresh: true };
    remotes.set(id, r);
  }
  return r;
}
function removeRemote(id) { const r = remotes.get(id); if (r) { scene.remove(r.model.group); remotes.delete(id); } }

// flags: 1 buck, 2 bitten (bleeding), 4 not really a deer
function getDeer(id, flags) {
  let d = deers.get(id);
  const kind = flags & 5;
  if (d && d.kind !== kind) { scene.remove(d.model.group); deers.delete(id); d = null; }
  if (!d) {
    const model = Creatures.makeDeer(flags & 1, id, flags & 4);
    model.group.rotation.order = 'YXZ';
    scene.add(model.group);
    d = { kind, model, x: 0, y: 0, z: 0, rot: 0, tx: 0, ty: 0, tz: 0, trot: 0, state: 0, walk: Math.random() * 10, fresh: true, neck: 0, tail: 0, dripT: 0 };
    deers.set(id, d);
  }
  d.bitten = !!(flags & 2);
  d.model.setBitten(d.bitten);
  return d;
}
const CORPSE_DARK = new THREE.MeshStandardMaterial({ color: 0x1a1210, roughness: 0.9 });
// c: { x, y, z, rot, buck, bitten }. at: already lying there when we joined
function deerToCorpse(id, c, { dark, at } = {}) {
  const d = deers.get(id);
  const model = d ? d.model : Creatures.makeDeer(c.buck, id);
  if (d) deers.delete(id); else scene.add(model.group);
  if (c.bitten) model.setBitten(true);
  model.group.position.set(c.x, c.y, c.z);
  model.group.rotation.y = c.rot;
  model.group.rotation.order = 'YXZ';
  model.hitbox.userData = {};
  if (dark) model.group.traverse((o) => { if (o.isMesh && o !== model.hitbox) o.material = CORPSE_DARK; });
  // it may have to fall a little to the side to find room on the ground
  const from = d && !at ? { x: d.x, y: d.y, z: d.z, rot: d.rot } : null;
  const corpse = { obj: model.group, model, t: at ? 9 : 0, life: 30, lie: W.layOn(c.x, c.z, c.rot, W.BODIES.carcass), from, to: { x: c.x, y: c.y, z: c.z, rot: c.rot } };
  if (from) { model.group.position.set(from.x, from.y, from.z); model.group.rotation.y = from.rot; }
  corpses.push(corpse);
  return corpse;
}
// a deer shot by a hunter: it lies there until someone butchers it or it rots away
function addCarcass(c, at) {
  const corpse = deerToCorpse(c.deer ?? c.id, c, { at });
  corpse.life = Infinity;
  carcasses.set(c.id, { ...c, corpse });
  if (c.cut) cutCarcass(c.id);
}
function cutCarcass(id) {
  const c = carcasses.get(id);
  if (!c) return;
  c.cut = 1;
  scene.remove(c.corpse.obj);
  const r = Creatures.makeRemains();
  r.position.set(c.x, groundAt(c.x, c.z, splatNrm), c.z);
  r.quaternion.setFromUnitVectors(splatUp, splatNrm).multiply(splatQ.setFromAxisAngle(splatUp, c.rot));
  scene.add(r);
  Object.assign(c.corpse, { obj: r, model: null });
}
function removeCarcass(id) {
  const c = carcasses.get(id);
  if (c) { c.corpse.life = 0; carcasses.delete(id); }
}
function clearCorpses() {
  for (const c of corpses) scene.remove(c.obj);
  corpses.length = 0;
  carcasses.clear();
  clearSplats();
}

// flags: 1 poisoned, 2 was an ordinary deer until it got bitten
function getSkin(sid, flags = 0) {
  let s = skins.get(sid);
  if (!s) {
    const model = Creatures.makeSkinwalker(!!(flags & 2));
    model.hitbox.userData = { type: 'skin', sid };
    scene.add(model.group);
    s = { sid, model, x: 0, y: 0, z: 0, rot: 0, tx: 0, ty: 0, tz: 0, trot: 0, mode: 0, anim: 0, fresh: true };
    skins.set(sid, s);
  }
  return s;
}

function applySnap(s) {
  phase.night = s.ph === 1;
  phase.left = s.tl;
  phase.misses = s.m;
  phase.skins = s.k ?? 1;
  const seen = new Set();
  for (const [id, x, y, z, yaw, pitch, flags] of s.P) {
    if (id === me.id) continue;
    seen.add(id);
    const r = getRemote(id);
    Object.assign(r, { tx: x, ty: y, tz: z, tyaw: yaw, tpitch: pitch, flags });
    if (r.fresh) Object.assign(r, { x, y, z, yaw, pitch, fresh: false });
  }
  for (const id of [...remotes.keys()]) if (!seen.has(id)) removeRemote(id);

  const dseen = new Set();
  for (const [id, x, y, z, rot, st, flags] of s.D) {
    if (id === PROXY + me.id) continue; // that deer is me
    dseen.add(id);
    const d = getDeer(id, flags);
    Object.assign(d, { tx: x, ty: y, tz: z, trot: rot, state: st, due: DEER_STEP });
    if (d.fresh) Object.assign(d, { x, y, z, rot, fresh: false });
  }
  // with a list of the ones gone, the rest of the herd just hasn't changed
  for (const id of s.gone || [...deers.keys()].filter((i) => !dseen.has(i))) {
    const d = deers.get(id);
    if (d) { scene.remove(d.model.group); deers.delete(id); }
  }

  const sseen = new Set();
  for (const [sid, x, y, z, rot, mode, flags = 0, strain = 0] of s.S || []) {
    if (sid === PROXY + me.id) continue; // that monster is me
    sseen.add(sid);
    const e = getSkin(sid, flags);
    if (mode < DOWN) e.lie = null;
    else if (e.mode !== mode || !e.lie) e.lie = W.layOn(x, z, rot, W.BODIES.fallen);
    e.model.setTied(mode === TIED || mode === CAPTURED);
    e.poisoned = !!(flags & 1);
    e.cling = !!(flags & 4); e.peek = !!(flags & 8); e.rage = !!(flags & 16);
    e.strain = strain;
    if (e.fresh || Math.hypot(x - e.x, z - e.z) > 20) Object.assign(e, { x, y, z, rot, fresh: false }); // teleport
    Object.assign(e, { tx: x, ty: y, tz: z, trot: rot, mode });
  }
  for (const [sid, e] of [...skins]) if (!sseen.has(sid)) { scene.remove(e.model.group); skins.delete(sid); }
}

const DOWN = 5, TIED = 6, CAPTURED = 7; // skinwalker modes from here up can't hurt anyone
function nearestSkin() {
  let best = null, bd = Infinity;
  for (const e of skins.values()) {
    if (e.mode >= DOWN) continue;
    const d = Math.hypot(e.x - me.pos.x, e.z - me.pos.z);
    if (d < bd) { bd = d; best = e; }
  }
  return [best, bd];
}

// On all fours: for every angle of the shoulder (or hip) there is one bend of the elbow (or knee) that
// puts the hand (or hoof) on the ground. They go through these, so nothing digs in as it walks.
const ELBOW = [[-2.5, -0.33], [-2.3, -0.62], [-2.1, -0.92], [-1.9, -1.39], [-1.8, -1.75]], KNEE = [[-1.9, 2.32], [-1.7, 2.38], [-1.5, 2.44], [-1.1, 2.41]];
function bendAt(table, a) {
  const i = clamp(table.findIndex((p) => p[0] >= a), 1, table.length - 1), [a0, b0] = table[i - 1], [a1, b1] = table[i];
  return b0 + (b1 - b0) * clamp((a - a0) / (a1 - a0), 0, 1);
}
function crawlArm(ph, amp, room, curl = 0.2) {
  const a = -1.92 - room * 0.14 + Math.sin(ph) * (0.05 + room * 0.17) * amp;
  return [a - Math.max(0, -Math.cos(ph)) * 0.1 * amp, bendAt(ELBOW, a), curl]; // lifted on its way forward
}
function crawlLeg(ph, amp) {
  const a = -1.52 + Math.sin(ph) * 0.33 * amp;
  return [a, bendAt(KNEE, a) + Math.max(0, -Math.cos(ph)) * 0.28 * amp, -0.55];
}

// ---- the gallop: every hand and hoof is placed on the ground and the joints are worked out from there
// (two-bone IK in the side plane, in the skeleton's own units). Angle 0 points a bone straight down,
// a negative one forwards.
function twoBone(by, bz, ty, tz, l1, l2, sign) {
  const dy = ty - by, dz = tz - bz, d = Math.min(Math.hypot(dy, dz), (l1 + l2) * 0.999), base = Math.atan2(-dz, -dy);
  const a1 = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
  const a2 = Math.PI - Math.acos(clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1));
  return [base + sign * a1, base + sign * (a1 - a2)];
}
// where a foot is at a point of its stride: planted and sliding back, or lifted and swung forward
function stride(p, z0, z1, lift, DUTY = 0.42) {
  const u = (((p % 6.2832) + 6.2832) % 6.2832) / 6.2832;
  if (u < DUTY) { const k = u / DUTY; return [0, z0 + (z1 - z0) * k, true, k]; }
  const k = (u - DUTY) / (1 - DUTY);
  return [Math.sin(k * Math.PI) * lift, z1 + (z0 - z1) * k * k * (3 - 2 * k), false, k];
}
// Low, head thrust out between its shoulders, jaw hanging open, the long arms clawing far ahead and
// dragging it on while the legs drive behind. sc: the model's scale.
function gallopPose(ph) {
  const rootY = -0.72 + 0.25 * Math.max(0, Math.cos(ph - 0.5)), ground = -rootY / Creatures.SKIN_SCALE;
  const torsoX = 1.42 + 0.14 * Math.sin(ph);
  const sy = 1.83 + 1.15 * Math.cos(torsoX) - 0.02 * Math.sin(torsoX), sz = 1.15 * Math.sin(torsoX) + 0.02 * Math.cos(torsoX);
  const arm = [], leg = [];
  for (let i = 0; i < 2; i++) {
    // a hand lands far out in front with the claws spread, rakes back under the chest, then curls up on the way forward
    const [hy, hz, down, k] = stride(ph + 2.83 + i * 0.35, sz + 2.15, sz + 0.25, 0.3);
    const dir = down ? -0.5 + k : 1;
    const [a1, a2] = twoBone(sy, sz, ground + hy + 0.62 * Math.cos(dir), hz + 0.62 * Math.sin(dir), 0.95, 0.95, 1);
    arm.push([a1 - torsoX, a2 - a1, down ? 0.5 : 1, dir - a2]);
    // the hooves strike under the belly and push back
    const [fy, fz, planted] = stride(ph + i * 0.35, 0.75, -1.15, 0.45);
    const hoof = planted ? -0.35 : 0.3;
    const [l1, l2] = twoBone(1.78, 0, ground + fy + 0.64 * Math.cos(hoof), fz + 0.64 * Math.sin(hoof), 0.74, 0.72, -1);
    leg.push([l1, l2 - l1, hoof - l2]);
  }
  return { rootY, torsoX, neckX: 0.05 + 0.08 * Math.sin(ph), arm, leg };
}
// How far a planted hand or hoof slides back in one stride, in the skeleton's units, and how much of
// the stride it is down for. The phase is advanced so that it slides back exactly as fast as the body
// moves on: nothing skates, nothing floats.
const GAIT = { walk: { duty: 0.6 }, crawl: { stride: 1.2, duty: 0.62 } };
const walkStride = (v) => clamp(0.3 + v * 0.13, 0.3, 1.4);
const gaitRate = (v, strideLen, duty, sc) => (Math.PI * 2 * v * duty) / (strideLen * sc);
// On two legs: each hoof is put down ahead, carried back under the hips at the speed of the ground going by,
// and swung forward again. Standing still it settles back into its stance. drop: how far the hips sink (stooping).
function walkLegs(ph, v, drop = 0) {
  const S = walkStride(v), k = clamp(v / 1.2, 0, 1), ground = drop / Creatures.SKIN_SCALE, leg = [];
  for (let i = 0; i < 2; i++) {
    const [fy, fz, planted] = stride(ph + i * Math.PI, S / 2 + 0.08, -S / 2 + 0.08, 0.1 + S * 0.2, GAIT.walk.duty);
    const hoof = planted ? -0.15 : 0.45 * k - 0.15 * (1 - k);
    const [l1, l2] = twoBone(1.78, 0, ground + fy * k + 0.64 * Math.cos(hoof), 0.08 + (fz - 0.08) * k + 0.64 * Math.sin(hoof), 0.74, 0.72, -1);
    leg.push([l1, l2 - l1, hoof - l2]);
  }
  return leg;
}
// Low and slow, belly a hand's width off the floor: a hand reaches out and is put down flat, the opposite
// hoof follows it, the shoulder blades roll under the skin.
function crawlPose(ph, v) {
  const k = clamp(v / 1.0, 0, 1), S = GAIT.crawl.stride, D = GAIT.crawl.duty;
  const rootY = -0.84 + 0.03 * Math.sin(ph * 2) * k, ground = -rootY / Creatures.SKIN_SCALE, torsoX = 1.58 + 0.05 * Math.sin(ph * 2) * k;
  const sy = 1.83 + 1.15 * Math.cos(torsoX) - 0.02 * Math.sin(torsoX), sz = 1.15 * Math.sin(torsoX) + 0.02 * Math.cos(torsoX);
  const arm = [], leg = [], hc = sz + 0.85;
  for (let i = 0; i < 2; i++) {
    const [hy, hz, down, kk] = stride(ph + (1 - i) * Math.PI + 0.45, hc + S / 2, hc - S / 2, 0.24, D);
    const dir = down ? -0.35 + kk * 0.6 : 0.9 * k;
    const [a1, a2] = twoBone(sy, sz, ground + hy * k + 0.62 * Math.cos(dir), hc + (hz - hc) * k + 0.62 * Math.sin(dir), 0.95, 0.95, 1);
    arm.push([a1 - torsoX, a2 - a1, down ? 0.35 : 0.9, dir - a2]);
    const [fy, fz, planted] = stride(ph + i * Math.PI, -0.1 + S / 2, -0.1 - S / 2, 0.3, D);
    const hoof = planted ? -0.3 : 0.35;
    const [l1, l2] = twoBone(1.78, 0, ground + fy * k + 0.64 * Math.cos(hoof), -0.1 + (fz + 0.1) * k + 0.64 * Math.sin(hoof), 0.74, 0.72, -1);
    leg.push([l1, l2 - l1, hoof - l2]);
  }
  return { rootY, torsoX, arm, leg };
}

// Where did the hands and hooves really end up? Anything that went into a slope, a trunk or a wall gets
// pulled back: hands fold up towards the chest, legs bend at the knee.
const HAND = new THREE.Vector3(0, -0.62, 0.2), HOOF = new THREE.Vector3(0, -0.64, 0.1), limbV = new THREE.Vector3();
function groundLimbs(e, dt, speed, arm, leg) {
  const m = e.model, fix = e.limbs ??= [0, 0, 0, 0, 0, 0], k = Math.min(1, dt * 15);
  const ahead = speed * 0.1, fx = Math.sin(e.rot) * ahead, fz = Math.cos(e.rot) * ahead;
  for (let i = 0; i < 4; i++) {
    const isHand = i < 2, joint = isHand ? m.arms[i].wrist : m.legs[i - 2].ankle;
    limbV.copy(isHand ? HAND : HOOF).applyMatrix4(joint.matrixWorld);
    const { x, y, z } = limbV, ground = Math.max(W.footing(x, z, e.y + 0.3), W.footing(x + fx, z + fz, e.y + 0.3)) + (isHand ? 0.08 : 0);
    const under = ground - y;
    fix[i] = clamp(fix[i] + (under > 0 ? under * 1.3 : under * 0.2) * k, 0, isHand ? 1.5 : 1.2);
    if (!isHand) { leg[i - 2][1] += fix[i]; continue; }
    const [cx, cz] = W.collide(x + fx * 0.5, z + fz * 0.5, 0.15, true), inside = Math.hypot(cx - x - fx * 0.5, cz - z - fz * 0.5);
    fix[i + 4] = clamp(fix[i + 4] + (inside > 0.01 ? (inside + 0.1) * 1.5 : -fix[i + 4] * 0.2) * k, 0, 1);
    arm[i][0] += fix[i + 4] * 0.9 - fix[i] * 0.15;
    arm[i][1] -= fix[i + 4] * 1.1 + fix[i];
  }
}

// ---- skinwalker body language: stalking, sprinting, convulsing, battering doors, crawling in
function animateSkin(e, dt, speed) {
  const m = e.model, t = clockT;
  const rx = (o, v, r = 12) => { o.rotation.x += (v - o.rotation.x) * Math.min(1, dt * r); };
  let mode = e.mode;
  if (mode !== 3 && clockT - (e.bashT ?? -9) < 0.8) mode = 3; // skinwalker players clawing at a barrier
  const amp = Math.min(1, speed * 0.13);
  const g = e.anim;
  const organicPhase = g + Math.sin(t * 1.7 + e.sid * 2.1) * 0.08;
  const shoulderSway = Math.sin(organicPhase * 0.5) * amp * 0.11;
  const hipSway = Math.cos(organicPhase * 0.48) * amp * 0.09;
  // occasional violent twitch of the head, the way it never quite moves like an animal
  const twitch = Math.sin(t * 1.3 + e.sid) > 0.9 ? Math.sin(t * 63) * 0.4 : 0;
  let torsoX = 0.55 + Math.min(0.5, speed * 0.05), neckX = -0.5 - Math.min(0.4, speed * 0.03), headX = 0;
  let headZ = Math.sin(t * 0.7 + e.sid) * 0.25 + twitch, jawX = 0.1 + Math.max(0, Math.sin(t * 2.3)) * 0.12, rootY = 0;
  // it only stretches out its arms and neck as far as there is room in front of it
  const sinR = Math.sin(e.rot), cosR = Math.cos(e.rot);
  const ahead = (side, y) => clamp((W.reach(e.x + cosR * side, e.z - sinR * side, sinR, cosR, e.y + y, 5) - 2.3 - speed * 0.07) / 1.5, 0, 1);
  const hand = m.arms.map((A) => Math.min(ahead(A.s * 0.75, 1), ahead(A.s * 0.75, 2.2))), room = Math.min(ahead(0, 2.2), ...hand);
  torsoX = 0.35 + (torsoX - 0.35) * (0.4 + room * 0.6);
  const reach = hand.map((r) => Math.min(1, speed / 8) * r);
  // indoors, under a porch and among low branches it comes down on all fours, and in the open to run
  const wind = clockT - (e.windT ?? -9), hit = clockT - (e.hitT ?? -9), leap = clockT - (e.leapT ?? -9);
  const claw = e.windK === 'claw' && wind < 1 && hit < 0.4 ? 1 + clamp(hit / 0.16, 0, 1) : e.windK === 'claw' && wind < 0.5 && wind < hit ? clamp(wind / 0.28, 0, 1) : 0;
  const pounce = e.windK === 'lunge' && wind < 0.75 && leap > wind ? 1 : leap < (e.leapDur ?? 0) + 0.1 ? 2 : leap < (e.leapDur ?? 0) + 0.9 && mode === 0 && speed < 3 ? 3 : 0;
  e.pace = (e.pace ?? 0) + (speed - (e.pace ?? 0)) * Math.min(1, dt * 6);
  e.gallop = mode < 2 && !claw && !pounce && e.pace > (e.gallop ? 7.6 : 8.5);
  if (W.cramped(e.x, e.z)) e.lowT = clockT + 0.8;
  // Inside a cabin it isn't kept to the floor: it stalks through stooped on two legs, or goes along a wall
  // like a spider, or crawls; every few seconds it changes its mind.
  const indoors = W.isInsideCabin(e.x, e.z) && mode < 2;
  if (!indoors) e.istyle = null;
  else if (!e.istyle || clockT > e.istyleT) { const r = Math.random(); e.istyle = r < 0.45 ? 'stoop' : r < 0.82 ? 'wall' : 'crawl'; e.istyleT = clockT + 5 + Math.random() * 7; }
  const stoop = indoors && e.istyle === 'stoop' && !e.gallop;
  const cramped = clockT < (e.lowT ?? 0) && !stoop, low = cramped || e.gallop;
  // the gait clocks: each runs at the rate that keeps its planted feet still on the ground
  const fullSc = Creatures.SKIN_SCALE * (m.turned ? Creatures.TURNED_SCALE : 1);
  e.wph = (e.wph ?? 0) + gaitRate(speed, walkStride(speed), GAIT.walk.duty, fullSc) * dt;
  e.cph = (e.cph ?? 0) + gaitRate(speed, GAIT.crawl.stride, GAIT.crawl.duty, fullSc) * dt;
  e.gph = (e.gph ?? 0) + gaitRate(speed, 1.9, 0.42, fullSc) * dt;
  // along a wall: which one, and is it going along it rather than at it
  let wallT = 0;
  if (indoors && e.istyle === 'wall' && mode === 0 && !claw && !pounce && !e.gallop && speed > 0.4) {
    const ci = W.cabinAt(e.x, e.z), c = W.CABINS[ci], [lx, lz] = W.toLocal(c, e.x, e.z);
    const [ax, az] = W.toLocal(c, e.x + Math.sin(e.rot), e.z + Math.cos(e.rot)), hdx = ax - lx, hdz = az - lz;
    const dX = W.CABIN_W / 2 - W.WALL_T - Math.abs(lx), dZ = W.CABIN_D / 2 - W.WALL_T - Math.abs(lz);
    const alongX = dX < dZ, d = alongX ? dX : dZ, along = alongX ? Math.abs(hdx) < 0.45 : Math.abs(hdz) < 0.45;
    const stairs = lz < -2.6 && lx > -3.4 && lx < 5.4; // nothing to hold on to behind the staircase
    if (d < 3.4 && along && !stairs) {
      const [wx, wz] = W.cabinToWorld(c, lx + (alongX ? Math.sign(lx) : 0), lz + (alongX ? 0 : Math.sign(lz)));
      e.iwN = [wx - e.x, wz - e.z]; e.iwD = d; wallT = 1;
    }
  }
  e.iw = (e.iw ?? 0) + (wallT - (e.iw ?? 0)) * Math.min(1, dt * (wallT ? 2.5 : 5));
  let rootZ = 0, neckY = 0, neckZ = 0, headY = 0, pin = 0.12;
  let arm = [
    [-0.25 - reach[0] + Math.sin(e.wph) * 0.6 * amp * (0.3 + hand[0] * 0.7) + shoulderSway, -0.35 - reach[0] * 0.3, 0.25 + Math.sin(t * 3) * 0.15],
    [-0.25 - reach[1] - Math.sin(e.wph) * 0.6 * amp * (0.3 + hand[1] * 0.7) - shoulderSway, -0.35 - reach[1] * 0.3, 0.25 + Math.sin(t * 3 + 1) * 0.15],
  ];
  // the body dips a little as each hoof takes its weight; stooping indoors it sinks into its knees
  rootY = (speed > 3 ? -Math.abs(Math.cos(e.wph)) * 0.07 * amp : 0) - (stoop ? 0.32 : 0);
  const step = 0.8 + speed * 0.08; // on a steep slope it rides higher, so the uphill leg has room; the legs reach down for it
  rootY += clamp((Math.max(W.height(e.x + sinR * step, e.z + cosR * step), W.height(e.x - sinR * 0.8, e.z - cosR * 0.8)) - e.y) * 0.45, 0, 0.6);
  const steps = walkLegs(e.wph, speed, -rootY);
  let leg = [0, 1].map((i) => {
    // its hands almost drag on the ground: going uphill it has to lift them
    const gx = e.x + cosR * m.arms[i].s * 0.75, gz = e.z - sinR * m.arms[i].s * 0.75;
    const rise = Math.min(2, Math.max(0, W.height(gx + sinR * 1.3, gz + cosR * 1.3), W.height(gx + sinR * 2.5, gz + cosR * 2.5)) - e.y);
    if (rise > 0) { arm[i][0] -= rise * 0.2; arm[i][1] -= rise * 0.6; }
    arm[i][0] += (1 - hand[i]) * 0.4; // something in the way: they trail behind instead
    return steps[i];
  });
  if (low) {
    // the antlers lie flat along its back, the skull juts out between its arms
    torsoX = 1.65; neckX = -1.29; headX = -1.1 + Math.sin(t * 1.1) * 0.06; headZ *= 0.35; rootY = -0.81; rootZ = -1.6;
    const C = crawlPose(e.cph, speed);
    ({ arm, leg } = C); rootY = C.rootY; torsoX = C.torsoX;
    // no room ahead: the hands come in close
    for (let i = 0; i < 2; i++) if (hand[i] < 1) { arm[i][0] += (1 - hand[i]) * 0.5; arm[i][1] -= (1 - hand[i]) * 0.5; }
    if (e.gallop) {
      const ph = e.gph, G = gallopPose(ph);
      ({ torsoX, neckX, arm, leg } = G);
      rootY = G.rootY; rootZ = -1.3; headX = -1.08 + Math.sin(ph) * 0.06; headZ = twitch * 0.4; jawX = 0.6 + Math.sin(ph * 2) * 0.12; pin = 0.2;
      // no room for the arms out in front: they fold back in
      for (let i = 0; i < 2; i++) if (hand[i] < 1) { arm[i][0] += (1 - hand[i]) * 1.2; arm[i][1] -= (1 - hand[i]) * 0.8; }
    }
  } else if (stoop && !claw) {
    // through a room on two legs, bent under the ceiling, the skull low and swinging from side to side
    torsoX = 1.0 + Math.sin(e.wph * 2) * 0.03 * amp; neckX = -0.85; headX = -0.25; headZ = Math.sin(t * 0.9 + e.sid) * 0.35 + twitch * 0.4;
    for (let i = 0; i < 2; i++) { arm[i][0] -= 0.35; arm[i][2] = 0.5; }
  } else if (mode === 0 && speed < 1) {
    // standing over something: slow, uneven breaths
    const b = Math.sin(t * 1.9 + e.sid) * 0.5 + Math.sin(t * 3.1) * 0.2;
    torsoX += b * 0.05; neckX -= b * 0.04; jawX += 0.06 + b * 0.05;
  }
  if (mode === 0 && !cramped && claw) {
    // one arm cocked behind its skull, then the whole body follows it down and across
    const h = e.windH ? 1 : 0, up = Math.min(1, claw), down = Math.max(0, claw - 1);
    torsoX = 0.5 - up * 0.32 + down * 0.85; neckX = -0.55 - down * 0.35; headY = (h ? -1 : 1) * m.arms[0].s * (0.25 - down * 0.5); headZ = 0; jawX = 0.6;
    arm[h] = [-3.0 * up + down * 2.35, -1.25 * up + down * 1.1, 0.05];
    arm[1 - h] = [-0.2 + down * 0.7, -0.7, 0.5];
    leg[h] = [-0.35, 1.0, -0.65]; leg[1 - h] = [-1.0, 1.35, -0.4];
    rootY = -0.12 - down * 0.15;
  } else if (mode === 0 && !cramped && pounce === 1) {
    // coiled, shaking, everything pulled in under it
    const k = clamp(wind / 0.35, 0, 1);
    torsoX = 0.6 + k * 0.75; neckX = -0.6 - k * 0.65; headX = -0.4 * k; headZ = Math.sin(t * 47) * 0.05; jawX = 0.25 + k * 0.5; rootY = -0.75 * k;
    arm = [0, 1].map((i) => [-0.9 * k + Math.sin(t * 43 + i) * 0.03, -0.75, 0.6]);
    leg = [[-1.35 * k - 0.3, 1.1 + k * 1.05, -0.75], [-1.2 * k - 0.3, 1.1 + k * 0.95, -0.75]];
  } else if (mode === 0 && pounce === 2) {
    // in the air: arms out ahead with the claws open, legs trailing
    torsoX = 1.45; neckX = -1.25; headX = -0.5; headZ = 0; jawX = 0.85; rootY = -0.35; pin = 0.4;
    arm = [[-2.75, -0.25, -0.15], [-2.6, -0.35, -0.15]]; leg = [[0.75, 0.5, 0.1], [0.5, 0.75, 0.1]];
  } else if (mode === 0 && !cramped && pounce === 3) {
    // missed: down on its knuckles, gathering itself
    const k = 1 - clamp((leap - e.leapDur) / 0.9, 0, 1);
    torsoX += 0.75 * k; neckX -= 0.5 * k; rootY -= 0.55 * k; headZ = Math.sin(t * 21) * 0.22 * k;
    leg = leg.map(([a, b, c]) => [a - 0.6 * k, b + 0.75 * k, c]);
  }

  if (mode === 2) {
    // stunned: convulsing, limbs jerking at random
    torsoX = 1.1 + Math.sin(t * 37) * 0.1; neckX = -0.1 + Math.sin(t * 23) * 0.25; headZ = Math.sin(t * 31) * 0.6; jawX = 0.55 + Math.sin(t * 19) * 0.25;
    arm = [[-0.6 + Math.sin(t * 17) * 0.9, -1.2 + Math.sin(t * 13) * 0.5, 1], [-0.6 + Math.sin(t * 19 + 2) * 0.9, -1.1 + Math.sin(t * 11) * 0.5, 1]];
    if (low) {
      torsoX = 1.6 + Math.sin(t * 37) * 0.05; neckX = -1.25 + Math.sin(t * 23) * 0.12; headZ *= 0.4;
      arm = [crawlArm(t * 17, 0.6, hand[0], 1), crawlArm(t * 19 + 2, 0.6, hand[1], 1)];
    } else {
      leg = [[-1.0, 1.9, -0.6], [-0.8 + Math.sin(t * 29) * 0.15, 1.8, -0.6]];
      rootY = -0.35;
    }
  } else if (mode === 3) {
    const kk = clockT - (e.bashT ?? -9);
    if (e.bashKind === 'window') {
      // shoves its arms through the window and rakes at the boards, jaw working
      const jab = kk < 0.3 ? Math.sin((kk / 0.3) * Math.PI) : 0;
      torsoX = 1.48 + jab * 0.04; neckX = -1.13; headX = -1.1 + jab * 0.1; rootY = -0.93; rootZ = -1.3 + jab * 0.08;
      const rake = (p) => [-2.58 - jab * 0.04 + Math.sin(t * 11 + p) * 0.05, -0.82 + Math.sin(t * 11 + p) * 0.08, 0.36 + Math.sin(t * 15 + p) * 0.22];
      arm = [rake(0), rake(2.6)];
      jawX = 0.4 + Math.sin(t * 8) * 0.3;
      headZ = Math.sin(t * 5) * 0.15 + twitch * 0.3;
      leg = [[-1.64, 1.04, 0], [-1.5, 1.04, -0.1]];
    } else {
      // draws back as far as the porch roof lets it… then throws its whole weight at the door
      const up = kk < 0.16 ? 0 : clamp((kk - 0.35) / 0.55, 0, 1);
      const e2 = up * up * (3 - 2 * up);
      torsoX = 1.54 + e2 * 0.05; neckX = -1.25; headX = -1.01 - e2 * 0.09 + (kk < 0.3 ? 0.06 : 0);
      jawX = 0.15 + e2 * 0.7 + (kk < 0.3 ? 0.3 : 0);
      headZ = (kk < 0.6 ? Math.sin(t * 40) * 0.12 : Math.sin(t * 2) * 0.1) + twitch * 0.3;
      rootY = -0.97; rootZ = -1.72 - e2 * 0.4;
      arm = [0, 1].map((i) => [-2.46 + e2 * 0.25 + Math.sin(t * 9 + i) * 0.04, -1.3 - e2 * 0.35, 0.3 + e2 * 0.6]);
      leg = [[-0.83 - e2 * 0.3, 2.24, -0.2], [-0.83 - e2 * 0.15, 2.24, -0.3]];
    }
  } else if (mode === 4) {
    // squeezing through a doorway / scrabbling over a window sill
    const kk = clamp((clockT - (e.climbT ?? 0)) / (e.climbDur || 1), 0, 1);
    if (e.climbKind === 'window') {
      // head first through the hole, stretched out flat. Whatever part of it is passing the frame
      // decides how high it carries itself, so it threads the opening from claws to hooves.
      const at = 2.28 - 4.8 * kk, i = DIVE.findIndex((d) => d[0] >= at), [z0, y0] = DIVE[Math.max(0, i - 1)], [z1, y1] = DIVE[Math.max(0, i)];
      torsoX = 1.87; neckX = -1.15; neckY = -0.05; neckZ = 0.05; headX = -1.37; headY = -0.33; headZ = 0.31;
      const settle = Math.max(0, 1 - kk * 6); // the arms are already through: they only stretch out
      rootZ = -0.54; rootY = -0.4 + y0 + (y1 - y0) * clamp((at - z0) / (z1 - z0 || 1), 0, 1);
      arm = [[-3.4 + Math.sin(t * 13) * 0.05 + settle * 0.35, -0.71, 0], [-3.4 - Math.sin(t * 13) * 0.05 + settle * 0.35, -0.71, 0]];
      leg = [[1.52 + Math.sin(t * 15) * 0.05, 0.07, 0.11], [1.52 - Math.sin(t * 15) * 0.05, 0.07, 0.11]];
      pin = 0;
    } else if (e.climbKind === 'chimney') {
      // hand over hand up the logs, then down the flue
      const s = Math.sin(t * 9);
      torsoX = 0.12; neckX = -0.35; headX = -0.2; headZ = twitch * 0.3;
      arm = [[-2.75 + s * 0.4, -0.45 - s * 0.35, 0.7], [-2.75 - s * 0.4, -0.45 + s * 0.35, 0.7]];
      leg = [[-0.95 + s * 0.45, 1.6 - s * 0.35, -0.5], [-0.95 - s * 0.45, 1.6 + s * 0.35, -0.5]];
    } else {
      torsoX = 1.65; neckX = -1.29; headX = -1.1; headZ = twitch * 0.3; rootY = -0.81; rootZ = -1.6;
      arm = [crawlArm(t * 13, 1, 1), crawlArm(t * 13 + Math.PI, 1, 1)];
      leg = [crawlLeg(t * 13 + Math.PI, 1), crawlLeg(t * 13, 1)];
    }
    jawX = 0.45;
  }

  if (e.cling || (mode === 4 && e.climbKind === 'wall')) {
    // up the wall like a spider: limbs splayed wide, the skull craned up at the window
    const climbing = mode === 4, smash = mode === 3, s = climbing ? t * 13 : 0;
    torsoX = 1.6; neckX = -1.05; headX = -0.35; rootY = -0.55; rootZ = -1.1; jawX = 0.55 + Math.sin(t * 3) * 0.1; pin = 0.75;
    arm = [crawlArm(s, climbing ? 1.3 : 0.3, 1), crawlArm(s + Math.PI, climbing ? 1.3 : 0.3, 1)];
    leg = [crawlLeg(s + Math.PI, climbing ? 1.2 : 0.2), crawlLeg(s, climbing ? 1.2 : 0.2)];
    for (const a of arm) a[0] -= 0.35; // reaching up for the sill
    if (e.peek) {
      // pressed to the glass, the skull turning slowly from one side to the other
      neckX = -1.35; headX = -0.15; headZ = Math.sin(t * 0.6 + e.sid) * 0.55; jawX = 0.15 + Math.max(0, Math.sin(t * 0.9)) * 0.3;
      arm = [[-2.9, -0.5, 0.9], [-2.85, -0.45, 0.9]];
    } else if (smash) {
      const kk = clockT - (e.bashT ?? -9), h = Math.floor((e.bashT ?? 0) * 7) % 2, jab = kk < 0.35 ? Math.sin((kk / 0.35) * Math.PI) : 0;
      arm[h] = [-3.1 - jab * 0.35, -0.2 - jab * 0.6, 0.2]; jawX = 0.7 + jab * 0.2; headZ = Math.sin(t * 9) * 0.12;
    } else headZ = twitch * 0.5 + Math.sin(t * 1.3) * 0.2;
  } else if (e.peek && mode === 0) {
    // bent double at a window downstairs, hands flat on the logs either side, its face to the glass
    const b = Math.sin(t * 1.6 + e.sid) * 0.03;
    torsoX = 1.25 + b; neckX = -0.7; headX = -0.45; headZ = Math.sin(t * 0.55 + e.sid) * 0.6; headY = 0; jawX = 0.12 + Math.max(0, Math.sin(t * 0.8)) * 0.25;
    rootY = -0.75; rootZ = -0.55; pin = 0.55;
    arm = [[-2.45, -0.55, 0.9], [-2.4, -0.6, 0.9]];
    leg = [[-1.25, 2.05, -0.7], [-1.15, 1.95, -0.7]];
  }

  // it never stopped hurting: a constant shiver, and every few seconds a spasm racks the whole body,
  // the spine arching back, the skull wrenched round, the jaw gaping, the fingers clawing at nothing.
  // Bones crack audibly when you are close enough.
  if (mode < 2 && !e.cling && !e.peek && !claw && speed < 6) {
    if (e.spasmAt === undefined) e.spasmAt = clockT + 2 + Math.random() * 6;
    if (clockT > e.spasmAt) {
      e.spasmT = clockT; e.spasmAt = clockT + 4 + Math.random() * 9; e.spasmS = Math.random() < 0.5 ? -1 : 1;
      if (Math.hypot(me.pos.x - e.x, me.pos.z - e.z) < 40) sfx.boneCrack([e.x, e.y + 2.5, e.z]);
    }
    const sp = clockT - (e.spasmT ?? -9);
    if (sp < 1.1) {
      const k = Math.sin(Math.min(1, sp / 1.1) * Math.PI) * (sp < 0.12 ? sp / 0.12 : 1), jit = Math.sin(t * 47) * 0.5 + Math.sin(t * 71) * 0.5, s = e.spasmS;
      torsoX -= 0.55 * k; neckX -= 0.5 * k; headX -= 0.6 * k + jit * 0.08 * k;
      headZ += s * 0.9 * k + jit * 0.25 * k; jawX = Math.max(jawX, 0.95 * k);
      for (let i = 0; i < 2; i++) { arm[i][0] += (-0.5 + Math.sin(t * 23 + i * 2) * 0.3) * k; arm[i][1] -= (0.6 + jit * 0.2) * k; arm[i][2] = (arm[i][2] ?? 0) + 0.9 * k; }
    }
    headZ += Math.sin(t * 29 + e.sid) * 0.025; // the shiver
  }
  let roll = 0, rootX = 0, eye = 1;
  if (mode >= DOWN) {
    // flat on its side, the skull twisted round so the antlers lie along the ground:
    // out cold and curled up, or lashed together and fighting the rope
    const breath = Math.sin(t * 1.6) * 0.03;
    if (mode === DOWN) {
      roll = 1.49; rootX = 2.44; rootY = 0.54; rootZ = -0.77;
      torsoX = 0.2 + breath; neckX = 0; neckY = 1.07; neckZ = 0.49; headX = 0.8; headY = 1.23; headZ = 0.74; jawX = 0.45 + breath;
      arm = [[-1.2 + breath, -1.4, 0.4], [-0.06, -1.18, 0.4]];
      leg = [[-1.3, 0.98, -0.75], [-1.17, 0.82, -0.75]];
      eye = 0.12 + Math.max(0, breath) * 4;
    } else {
      const k = mode === TIED ? 0.05 + (e.strain / 100) * 0.28 : 0, j = (f, p) => Math.sin(t * f + p) * k;
      roll = 1.6 + j(8, 1) * 0.15; rootX = 2.5; rootY = 0.8 + Math.abs(j(7, 2)) * 0.2; rootZ = 0.39;
      torsoX = 0.17 + j(9, 0) * 0.6; neckX = -0.8 + j(13, 1) * 0.5; neckY = 0.35; neckZ = -0.25; headX = -0.73 + j(7, 0) * 0.5; headY = -1.1 + j(11, 2) * 0.6; headZ = 0.67;
      jawX = mode === TIED ? 0.3 + Math.abs(j(6, 0)) * 1.5 : 0.35;
      arm = [[0.05 + j(17, 0) * 0.2, -0.19, 0.7 + j(15, 0)], [0.05 + j(19, 2) * 0.2, -0.19, 0.7 + j(15, 2)]];
      leg = [[-0.1 + j(10, 0) * 0.6, 1.2 + j(10, 1), 0], [-0.1 + j(10, 0.4) * 0.6, 1.2 + j(10, 1.4), 0]];
      pin = -0.04;
      if (mode === CAPTURED) eye = 0;
    }
  } else if (e.poisoned) {
    // the meat was laced: it sways, its head lolls, it drools
    roll = Math.sin(t * 2.1) * 0.16;
    headZ += Math.sin(t * 1.7) * (low ? 0.12 : 0.5);
    if (low) roll *= 0.4;
    jawX += 0.35;
    eye = 0.45 + Math.sin(t * 5) * 0.2;
    if (clockT > (e.droolT ?? 0)) { e.droolT = clockT + 0.35; puff(m.jaw.getWorldPosition(new THREE.Vector3()), 0x9fce3a, 1, 0.5, 0.7, 0.6); }
  }
  if (mode < 2 && !e.cling && !e.peek) {
    // it leans into its turns, and the skull stays on you while the body goes elsewhere
    const spin = wrapAngle(e.rot - (e.wasRot ?? e.rot)) / Math.max(dt, 1e-3);
    e.spin = (e.spin ?? 0) + (clamp(spin, -4, 4) - (e.spin ?? 0)) * Math.min(1, dt * 6);
    if (!e.poisoned) roll = -e.spin * 0.045 * Math.min(1, speed / 6);
    const dx = me.pos.x - e.x, dz = me.pos.z - e.z;
    if (!low && !claw && Math.hypot(dx, dz) < 35) headY = clamp(wrapAngle(Math.atan2(dx, dz) - e.rot), -1, 1) * 0.75;
  }
  e.wasRot = e.rot;
  const fast = mode === 3 || e.gallop ? 22 : claw || pounce === 2 ? 26 : mode < 2 && !e.cling && !e.peek ? 20 : 12;
  // walking, crawling, galloping: the limbs follow the planted-foot solution without lag (any lag is a skid),
  // except for a moment when it changes from one gait to another
  const gaitNow = e.gallop ? 2 : low ? 1 : 0;
  if (gaitNow !== e.gaitWas) { e.gaitWas = gaitNow; e.gaitT = clockT; }
  const stepping = mode < 2 && !claw && !pounce && !e.cling && !e.peek && !(e.iw > 0.05) && clockT - (e.gaitT ?? -9) > 0.35;
  const limb = stepping ? 60 : fast;
  rx(m.torso, torsoX, limb);
  rx(m.neck, neckX, fast);
  rx(m.head, headX, fast);
  m.head.rotation.z += (headZ - m.head.rotation.z) * Math.min(1, dt * 18);
  m.head.rotation.y += (headY - m.head.rotation.y) * Math.min(1, dt * 8);
  m.neck.rotation.y += (neckY - m.neck.rotation.y) * Math.min(1, dt * 8);
  m.neck.rotation.z += (neckZ - m.neck.rotation.z) * Math.min(1, dt * 8);
  rx(m.jaw, jawX, 16);
  const fall = stepping ? 1 : Math.min(1, dt * (mode >= DOWN ? 4 : mode === 4 ? 24 : e.gallop ? 18 : 10)), sc = m.turned ? Creatures.TURNED_SCALE : 1;
  rootX *= sc; rootY *= sc; rootZ *= sc;
  // bullets have to hit it where it is: lying on its side, on all fours or upright
  const [hx, hy, hz, ...size] = mode >= DOWN ? [-0.3, 0.65, 0.1, 3.8, 0.4, 2] : low || mode === 3 || mode === 4 ? [0, 1.3, 0, 1.35, 0.73, 3.3] : [0, 2.15, 0.6, 1.2, 1.4, 1.7];
  m.hitbox.position.set(hx, hy, hz);
  m.hitbox.scale.set(...size);
  m.root.position.y += (rootY - m.root.position.y) * fall;
  m.root.position.x += (rootX - m.root.position.x) * fall;
  m.root.position.z += (rootZ - m.root.position.z) * fall;
  m.root.rotation.z += (roll - m.root.rotation.z) * fall;
  if (mode < 3 && !(e.wall > 0.3) && !(e.iw > 0.3)) groundLimbs(e, dt, speed, arm, leg);
  for (let i = 0; i < 2; i++) {
    const A = m.arms[i], L = m.legs[i];
    A.sh.rotation.z += (A.s * pin - A.sh.rotation.z) * fall;
    rx(A.sh, arm[i][0], limb);
    rx(A.elbow, arm[i][1], limb);
    rx(A.wrist, arm[i][3] ?? 0, limb);
    for (const [j, f] of A.fingers.entries()) rx(f, -0.3 - arm[i][2] - Math.sin(t * 7 + j) * 0.08, 14);
    rx(L.hip, leg[i][0], limb);
    rx(L.knee, leg[i][1], limb);
    rx(L.ankle, leg[i][2], limb);
  }
  for (const [i, tg] of m.tatters.entries()) {
    tg.rotation.x = Math.sin(t * 2.2 + i * 1.3) * 0.18 + Math.min(0.9, speed * 0.08);
    tg.rotation.z = Math.sin(t * 1.7 + i) * 0.12;
  }
  e.eye = (e.eye ?? 1) + (eye - (e.eye ?? 1)) * Math.min(1, dt * 4);
  const glow = (0.025 + nightF * 0.055 + Math.sin(t * 0.9 + e.sid) * 0.008) * e.eye;
  for (const s of m.eyes) s.scale.setScalar(Math.max(0.001, glow));
  m.eyeMat.color.setRGB(0.04 + 0.78 * e.eye, 0.04 + 0.74 * e.eye, 0.03 + 0.63 * e.eye); // they go dark when it goes down
}

// A rifle is 1.4 m long. Close to a wall, a trunk or a rock the barrel has to point up: by this angle.
const RIFLE_LEN = 1.4;
function tuckAngle(x, z, yaw, y) {
  const s = Math.sin(yaw), c = Math.cos(yaw);
  let free = RIFLE_LEN;
  for (const side of [0, 0.28]) free = Math.min(free, W.reach(x + c * side, z - s * side, -s, -c, y, RIFLE_LEN)); // it is held on the right
  return free >= RIFLE_LEN ? 0 : Math.acos(Math.max(0.2, (free - 0.05) / RIFLE_LEN));
}
// a yaw for a fallen hunter (who tips over to one side) that doesn't put them through a wall
function freeSide(x, z, yaw) {
  let best = yaw, bd = -1;
  for (let i = 0; i < 8; i++) {
    const a = yaw + i * Math.PI / 4;
    const free = W.reach(x, z, Math.cos(a), -Math.sin(a), W.height(x, z) + 0.3, 2);
    if (free > bd + 0.05) { bd = free; best = a; }
  }
  return best;
}

// graze, walk, bound away with the tail up, freeze and stare… or be fed on
function animateDeer(d, dt, speed) {
  const m = d.model, t = clockT, st = d.state, gallop = speed > 5;
  const gait = gallop ? 1.25 : speed > 3 ? 0.78 : speed > 0.2 ? 0.48 : 0;
  const amp = gait;
  const phases = gallop
    ? [0.15, 2.55, 3.25, 5.65]
    : [0, Math.PI * 0.92, Math.PI, Math.PI * 1.92];
  for (let i = 0; i < 4; i++) {
    const ph = d.walk + phases[i];
    const stride = Math.sin(ph) * amp;
    const lift = Math.max(0, -Math.cos(ph)) * amp;
    m.legs[i].rotation.x += (stride - m.legs[i].rotation.x) * Math.min(1, dt * 12);
    m.knees[i].rotation.x += (((i < 2 ? lift * 1.15 : -lift * 1.05) + (speed < 0.2 ? Math.sin(t * 0.8 + i) * 0.015 : 0)) - m.knees[i].rotation.x) * Math.min(1, dt * 15);
    // keep the hoof from toe-flicking: it plants, rolls forward, then lifts softly
    const ankle = i < 2 ? -lift * 0.16 : lift * 0.22;
    m.knees[i].rotation.z += (Math.sin(ph + i * 0.25) * 0.025 - m.knees[i].rotation.z) * Math.min(1, dt * 8);
    m.knees[i].children[0]?.rotation?.set(ankle, 0, 0);
  }
  const bitten = st === 6, drinking = st === 5, graze = st === 0;
  const neckT = graze ? 2.3 : drinking ? 0.62 : bitten ? -0.35 : st === 3 ? -0.3 : gallop ? 0.35 : 0.12;
  d.neck += (neckT - d.neck) * Math.min(1, dt * (bitten ? 8 : 3));
  m.neck.rotation.x = d.neck + (graze ? Math.sin(t * 6 + d.walk) * 0.04 : drinking ? Math.sin(t * 5) * 0.07 : 0);
  m.neck.rotation.z = bitten ? Math.sin(t * 31) * 0.05 + 0.25 : 0;
  // the head keeps level while the neck moves
  m.head.rotation.x = graze ? -0.8 + Math.sin(t * 9 + d.walk) * 0.06 : drinking ? -0.35 + Math.sin(t * 5 + 1) * 0.06 : gallop ? -0.3 : -0.08;
  m.head.rotation.y = st === 4 || st === 1 ? Math.sin(t * 0.5 + d.walk) * 0.25 : 0;
  const pitch = graze ? 0.13 : gallop ? Math.sin(d.walk) * 0.1 : 0;
  m.root.rotation.x += (pitch - m.root.rotation.x) * Math.min(1, dt * 8);
  m.root.rotation.z = bitten ? Math.sin(t * 37) * 0.02 : 0;
  m.root.position.y = gallop ? Math.abs(Math.sin(d.walk)) * 0.16 : Math.max(0, m.root.rotation.x) * 0.5; // leaning down must not push its hooves into the ground
  // a frightened whitetail throws its tail up like a flag; the impostor never does
  const tailT = m.uncanny ? 0 : st === 2 || bitten ? 2.5 : Math.max(0, Math.sin(t * 0.9 + d.walk * 3) - 0.93) * 12;
  d.tail += (tailT - d.tail) * Math.min(1, dt * 9);
  m.tail.rotation.set(d.tail, 0, d.tail > 1 ? Math.sin(t * 12) * 0.25 : m.uncanny ? 0 : Math.sin(t * 7 + d.walk) * 0.12);
}

function updateEntities(dt) {
  const k = 1 - Math.exp(-dt * 10);
  for (const r of remotes.values()) {
    const px = r.x, pz = r.z;
    r.x += (r.tx - r.x) * k; r.y += (r.ty - r.y) * k; r.z += (r.tz - r.z) * k;
    r.yaw = lerpAngle(r.yaw, r.tyaw, k);
    r.pitch += (r.tpitch - r.pitch) * k;
    const speed = Math.hypot(r.x - px, r.z - pz) / Math.max(dt, 1e-4);
    r.walk += speed * dt * 2.4;
    const m = r.model, alive = r.flags & 1, crouch = r.flags & 2, flash = r.flags & 4;
    m.group.position.set(r.x, r.y, r.z);
    m.body.rotation.y = r.yaw + Math.PI;
    const amp = Math.min(1, speed / 5) * 0.7;
    m.legs[0].rotation.x = Math.sin(r.walk) * amp;
    m.legs[1].rotation.x = -Math.sin(r.walk) * amp;
    m.body.scale.y = crouch ? 0.7 : 1;
    m.arms.rotation.x = -Math.max(r.pitch, alive ? tuckAngle(r.x, r.z, r.yaw, r.y + (crouch ? 1 : 1.42)) : 0);
    if (!alive) {
      // falls towards wherever there is room
      r.fallYaw ??= freeSide(r.x, r.z, r.yaw);
      m.body.rotation.y = r.fallYaw + Math.PI;
    } else r.fallYaw = undefined;
    m.body.rotation.z = alive ? 0 : Math.PI / 2;
    m.body.position.y = alive ? 0 : 0.3;
    const dist = Math.hypot(r.x - me.pos.x, r.z - me.pos.z);
    r.dist = dist;
    m.tag.visible = !!alive && dist < 80;
    m.lensMat.color.setHex(flash ? 0xfff6c0 : 0x333333);
    r.beam.visible = !!(flash && alive && nightF > 0.3);
  }
  // the nearest hunters' flashlights cast real light
  const lit = [...remotes.values()].filter((r) => (r.flags & 1) && (r.flags & 4)).sort((a, b) => a.dist - b.dist);
  for (let i = 0; i < REMOTE_LIGHTS; i++) {
    const l = remoteLights[i], r = lit[i];
    l.visible = i < remotes.size; // every light in the scene costs, even a dark one
    if (!r || r.dist > 120) { l.intensity = 0; continue; }
    const cp = Math.cos(r.pitch);
    const fx = -Math.sin(r.yaw) * cp, fy = Math.sin(r.pitch), fz = -Math.cos(r.yaw) * cp;
    const eye = (r.flags & 2) ? 1.0 : 1.45;
    l.position.set(r.x + fx * 0.5, r.y + eye, r.z + fz * 0.5);
    l.target.position.set(r.x + fx * 10, r.y + eye + fy * 10, r.z + fz * 10);
    l.intensity = 2 + (BEAM - 2) * nightF;
  }

  for (const d of deers.values()) {
    const px = d.x, pz = d.z;
    // an even pace from one update to the next, so the legs don't stutter
    const part = d.due > dt ? dt / d.due : 1;
    d.due -= dt;
    d.x += (d.tx - d.x) * part; d.y += (d.ty - d.y) * part; d.z += (d.tz - d.z) * part;
    d.rot = lerpAngle(d.rot, d.trot, part);
    const speed = Math.hypot(d.x - px, d.z - pz) / Math.max(dt, 1e-4);
    d.walk += speed * dt * (speed > 5 ? 1.6 : 3.4);
    const m = d.model;
    m.group.position.set(d.x, d.y, d.z);
    m.group.rotation.y = d.rot;
    d.dist = Math.hypot(d.x - camera.position.x, d.z - camera.position.z);
    m.group.visible = d.dist < scene.fog.far + 20; // the far side of the island is lost in the haze anyway
    if (!m.group.visible) continue;
    if (d.dist < 90) {
      // stand square on a slope, so no hoof sinks in or hangs in the air
      const s = Math.sin(d.rot), c = Math.cos(d.rot), at = (f, r) => W.height(d.x + s * f + c * r, d.z + c * f - s * r);
      const front = at(0.42, 0), back = at(-0.47, 0), tilt = -Math.atan2(front - back, 0.89), lean = Math.atan2(at(0, 0.3) - at(0, -0.3), 0.6) * 0.6;
      d.tilt = (d.tilt ?? tilt) + (tilt - (d.tilt ?? tilt)) * k; d.lean = (d.lean ?? lean) + (lean - (d.lean ?? lean)) * k;
      m.group.rotation.x = d.tilt; m.group.rotation.z = d.lean;
      m.group.position.y = d.y + (front * 0.53 + back * 0.47 - at(0, 0)) * 0.9;
    }
    animateDeer(d, dt, speed);
    if (d.bitten && d.dist < 130 && clockT > d.dripT) {
      d.dripT = clockT + 0.25 + Math.random() * 0.55;
      m.group.updateMatrixWorld();
      drip(m.biteAt(Math.random() < 0.6 ? 1 : -1, tmpV));
    }
  }
  for (let i = corpses.length - 1; i >= 0; i--) {
    const c = corpses[i];
    c.t += dt;
    if (c.model) {
      // it topples over, its legs fold and its neck goes slack
      const k = Math.min(1, c.t * 2.5), m = c.model;
      const a = c.from || c.to;
      c.obj.position.set(a.x + (c.to.x - a.x) * k, a.y + (c.lie.y - a.y) * k, a.z + (c.to.z - a.z) * k);
      c.obj.rotation.y = lerpAngle(a.rot, c.to.rot, k);
      c.obj.rotation.x += (c.lie.tilt - c.obj.rotation.x) * k;
      c.obj.rotation.z = k * ((Math.PI / 2) * 0.97 + c.lie.lean);
      m.root.position.set(0.2 * k, -0.95 * k, 0); // in the tipped-over frame: lifted off the ground, centred
      m.neck.rotation.x += (0.35 - m.neck.rotation.x) * k;
      for (let j = 0; j < 4; j++) { m.legs[j].rotation.x = [-0.5, -0.2, 0.35, 0.1][j] * k; m.knees[j].rotation.x = [0.7, 0.4, -0.5, -0.2][j] * k; }
      m.tail.rotation.x = 0.3 * k;
    }
    if (c.t > c.life) { scene.remove(c.obj); corpses.splice(i, 1); }
  }
  for (const t of traps.values()) t.model.update(dt);

  for (const e of skins.values()) {
    const m = e.model;
    const px = e.x, pz = e.z;
    e.x += (e.tx - e.x) * k; e.y += (e.ty - e.y) * k; e.z += (e.tz - e.z) * k;
    e.rot = lerpAngle(e.rot, e.trot, k);
    const speed = Math.hypot(e.x - px, e.z - pz) / Math.max(dt, 1e-4);
    e.anim += speed * dt * 1.25;
    // on all fours (or flat on the ground) the whole length of it follows the slope
    let tilt = 0, lean = 0, lift = 0;
    // on a wall it is turned up on end: its belly to the logs, its skull towards the sky
    const onWall = e.cling || (e.mode === 4 && e.climbKind === 'wall');
    e.wall = (e.wall ?? 0) + ((onWall ? 1 : 0) - (e.wall ?? 0)) * Math.min(1, dt * 6);
    if (e.lie) { tilt = e.lie.tilt; lean = e.lie.lean; lift = e.lie.y - e.y; }
    else if (e.wall > 0.02) tilt = -1.57 * e.wall;
    else if (clockT < (e.lowT ?? 0) && e.mode !== 4) {
      const lie = W.layOn(e.x, e.z, e.rot, W.BODIES.crawling);
      tilt = lie.tilt; lean = lie.lean; lift = lie.y - e.y;
    }
    e.tilt = (e.tilt ?? 0) + (tilt - (e.tilt ?? 0)) * k; e.lift = (e.lift ?? 0) + (lift - (e.lift ?? 0)) * k;
    e.lean = (e.lean ?? 0) + (lean - (e.lean ?? 0)) * k;
    // turned up on end its feet are where the server puts it: slide it in against the logs, its skull up to the window
    const wf = (e.wall ?? 0) * 1.15, wu = (e.wall ?? 0) * 1.2;
    let ix = 0, iy = 0, iz = 0, iroll = 0;
    if ((e.iw ?? 0) > 0.001 && e.iwN) {
      const n = e.iwN, side = Math.sign(n[0] * Math.cos(e.rot) - n[1] * Math.sin(e.rot)) || 1;
      ix = n[0] * e.iwD * e.iw; iz = n[1] * e.iwD * e.iw; iy = 1.5 * e.iw; iroll = side * Math.PI / 2 * e.iw;
    }
    m.group.position.set(e.x + Math.sin(e.rot) * wf + ix, e.y + e.lift + wu + iy, e.z + Math.cos(e.rot) * wf + iz);
    m.group.rotation.set(e.tilt, e.rot, e.lean + iroll, 'YXZ');
    animateSkin(e, dt, speed);
  }
  for (const list of bars) for (const b of list) b.update(dt, clockT);
  // wardrobe doors: they swing open when someone gets in or out, and judder while something tears at them
  for (const cb of world.cabins) for (const cl of cb.closets) {
    const open = clockT < cl.until ? (cl.wide ?? 1) : 0, shake = clockT < (cl.rattle ?? 0);
    for (const d of cl.doors) {
      d.open += (open - d.open) * Math.min(1, dt * 8);
      d.pivot.rotation.y = d.s * (d.open + (shake ? Math.abs(Math.sin(clockT * 47 + d.s)) * 0.14 : 0));
    }
  }
}

// ------------------------------------------------------------------ barriers
function setBar(ci, oi, hp, lk, fx) {
  const st = W.BARRIERS[ci]?.[oi];
  if (!st) return;
  st.hp = hp;
  if (lk !== undefined) st.locked = !!lk;
  const m = bars[ci][oi];
  if (m.setLocked) m.setLocked(st.locked);
  const events = m.setHp(hp);
  if (!fx) return;
  const pos = barPos(ci, oi, m.kind === 'door' ? 1.5 : 1.9);
  const dist = pos.distanceTo(camera.position);
  for (const ev of events) {
    if (ev === 'splinter') puff(pos, 0xc8a070, 10, 4, 0.8, 1.6);
    if (ev === 'shatter') { puff(pos, 0xcfe6f0, 26, 4.5, 1.0, 1.2); sfx.glass(pos.toArray()); }
    if (ev === 'board') { puff(pos, 0x8a6038, 8, 3, 0.8, 2.2); sfx.woodBreak(pos.toArray(), 0.7); }
    if (ev === 'break') {
      puff(pos, 0x9a7048, 30, 6, 1.4, 2.2);
      smoke(pos, 0x3a3028, 10);
      sfx.woodBreak(pos.toArray(), 1.3);
      if (dist < 30 && !me.isSkin) showCenter(m.kind === 'door' ? 'THE DOOR IS DOWN' : 'THE WINDOW IS BROKEN', 'It is coming in.', '#ff4a3a', 3);
    }
  }
}
function applyBars(list) { for (const [ci, oi, hp, lk] of list) setBar(ci, oi, hp, lk, false); }

// nearest opening to the player (for prompts / barring doors)
function nearestBarrier(maxD, doorsOnly) {
  let best = null, bd = maxD;
  for (const c of W.CABINS) {
    if (Math.hypot(c.x - me.pos.x, c.z - me.pos.z) > 20) continue;
    for (const o of W.OPENINGS) {
      if (doorsOnly && o.kind !== 'door') continue;
      const info = W.openingInfo(c.i, o.i, 0);
      if (Math.abs(info.y - me.pos.y) > 2.5) continue; // the other storey
      const d = Math.hypot(info.x - me.pos.x, info.z - me.pos.z);
      if (d < bd) { bd = d; best = { ci: c.i, oi: o.i, o, d }; }
    }
  }
  return best;
}
// the wardrobe in front of the player, if there is one
function nearestCloset(maxD = 1.9) {
  let best = null, bd = maxD;
  for (const c of W.CABINS) {
    if (Math.hypot(c.x - me.pos.x, c.z - me.pos.z) > 20) continue;
    for (let k = 0; k < W.CLOSETS.length; k++) {
      const s = W.closetSpot(c.i, k, 1.2);
      if (Math.abs(s.y - me.pos.y) > 1.5) continue;
      const d = Math.hypot(s.x - me.pos.x, s.z - me.pos.z);
      if (d < bd) { bd = d; best = { c: c.i, k, d }; }
    }
  }
  return best;
}
function toggleLock() {
  if (!me.alive || me.form !== 'human') return;
  if (me.hidden) { send({ t: 'unhide' }); return; }
  const cl = nearestCloset();
  if (cl) { const b = nearestBarrier(2.4, true); if (!b || b.d > cl.d) { send({ t: 'hide', c: cl.c, k: cl.k }); return; } }
  const b = nearestBarrier(2.4, true);
  if (b && W.BARRIERS[b.ci][b.oi].hp > 0) send({ t: 'lock', c: b.ci, o: b.oi });
}

// ------------------------------------------------------------------ butchering, poison, bait, rope
const roomForMeat = () => inv.meat + inv.dosed < 4;
// What holding [G] would do right here: { k, id, text }, or only a hint when something is missing.
function interaction() {
  if (!me.alive || me.form !== 'human' || matchOver) return null;
  const dist = (o) => Math.hypot(o.x - me.pos.x, o.z - me.pos.z);
  const nearest = (list, max) => { let best = null; for (const o of list) { const d = dist(o); if (d < max) { max = d; best = o; } } return best; };
  const down = nearest([...skins.values()].filter((e) => e.mode === DOWN), 3.8);
  if (down) return inv.rope ? { k: 'tie', id: down.sid, text: 'tie it up' } : { text: 'YOU NEED THE ROPE · it hangs in one of the cabins' };
  if (ropeAt.up) {
    const [x, z] = W.cabinToWorld(W.CABINS[ropeAt.c], W.ROPE_HOOK.x, W.ROPE_HOOK.z);
    if (dist({ x, z }) < 2.6) return { k: 'rope', id: 0, text: 'take the rope' };
  }
  if (!ropeAt.spoiled && (inv.meat || inv.dosed)) {
    const tr = nearest([...traps.values()].filter((o) => o.armed && (inv.dosed ? o.bait !== 2 : !o.bait)), 2.8);
    if (tr) return { k: 'bait', id: tr.id, text: inv.dosed ? 'bait the trap with poisoned meat' : 'bait the trap with raw meat' };
  }
  const c = nearest([...carcasses.values()].filter((o) => !o.cut), 3);
  if (c) return roomForMeat() ? { k: 'butcher', id: c.id, text: 'butcher the deer' } : { text: 'YOU CAN\'T CARRY MORE MEAT' };
  return null;
}
let using = false; // the key is down and we asked the server to start something
function startUse(k, id) { using = true; send({ t: 'use', k, id }); }
function stopUse() { if (!using) return; using = false; act = null; send({ t: 'unuse' }); }
function setRope(r) {
  Object.assign(ropeAt, { c: r.c, up: r.up });
  ropeCoils.forEach((o, i) => { o.visible = !!r.up && i === r.c; });
}
const ACT_LABEL = { butcher: 'BUTCHERING', poison: 'POISONING THE MEAT', bait: 'BAITING THE TRAP', rope: 'TAKING THE ROPE', tie: 'TYING IT UP' };
function setTrapBait(t, bait) {
  t.bait = bait;
  t.model.setBait(bait, bait ? Creatures.makeMeat(bait === 2) : null);
}

// ------------------------------------------------------------------ traps
function addTrap(t) {
  if (traps.has(t.id)) return;
  const model = M.makeTrap(t.owner === me.id);
  model.group.position.set(t.x, t.y, t.z);
  model.group.rotation.y = Math.random() * Math.PI;
  model.setClosed(!t.armed);
  model.update(1);
  scene.add(model.group);
  const tr = { ...t, model };
  traps.set(t.id, tr);
  if (t.bait) setTrapBait(tr, t.bait);
}
function removeTrap(id) { const t = traps.get(id); if (t) { scene.remove(t.model.group); traps.delete(id); } }

// ------------------------------------------------------------------ messages
function onMsg(m) {
  switch (m.t) {
    case 'welcome':
      me.id = m.id; me.color = m.color; joined = true;
      retryDelay = 1000;
      net.resume = m.resumeToken || net.resume;
      phase.night = m.phase === 'night'; phase.left = m.left; phase.misses = m.misses; phase.need = m.need;
      nightF = phase.night ? 1 : 0;
      if (m.resumed) {
        for (const id of traps.keys()) removeTrap(id);
        clearCorpses();
      }
      for (const t of m.traps) addTrap(t);
      for (const c of m.carcasses || []) addCarcass(c, true);
      ropeAt.spoiled = !!m.spoiled;
      if (m.rope) setRope(m.rope);
      applyBars(m.bars || []);
      if (m.resumed) {
        me.pos.set(m.spawn.x, m.spawn.y, m.spawn.z);
        me.yaw = m.spawn.yaw;
      } else spawnAt(m.spawn);
      $('menu').classList.add('hidden');
      $('hud').classList.remove('hidden');
      if (!m.resumed) showCenter(phase.night ? 'NIGHT' : 'DAY ' + m.round, phase.night ? 'Something is hunting. Find light.' : 'Somewhere in the herd, something is only pretending to be a deer.', phase.night ? '#ff4a3a' : '#fff', 5);
      break;
    case 's': applySnap(m); break;
    case 'roster':
      roster.clear();
      for (const p of m.list) roster.set(p.id, p);
      if (!$('scoreboard').classList.contains('hidden')) renderScoreboard();
      break;
    case 'shot': {
      const a = new THREE.Vector3(...m.o), b = new THREE.Vector3(...m.e);
      sfx.gunshot(m.o);
      const r = remotes.get(m.id);
      const start = r ? new THREE.Vector3().copy(a).lerp(b, Math.min(1, 1.2 / Math.max(1, a.distanceTo(b)))) : a;
      tracer(start, b);
      puff(b, 0x9a8a70, 6, 2.5);
      if (r) puff(start, 0xffd27a, 4, 1.5, 0.15);
      break;
    }
    case 'hitConfirm': {
      const hm = $('hitmarker');
      hm.classList.toggle('head', !!m.head);
      hm.classList.add('show');
      setTimeout(() => hm.classList.remove('show'), 60);
      sfx.hitmarker(m.head);
      break;
    }
    case 'hp': me.hp = m.hp; me.regenT = clockT; break;
    case 'hurt':
      me.hp = m.hp;
      lastHurtT = clockT;
      damageA = 1;
      me.shake = Math.max(me.shake, 0.3);
      sfx.hurt();
      break;
    case 'kill': {
      const icon = m.cause === 'headshot' ? '⌖ HEADSHOT' : m.cause === 'skinwalker' ? '☠' : m.cause === 'beartrap' ? '⚙ trap' : m.cause === 'slain' ? '✝' : '⌖';
      if (m.killerId) addFeed(`${pname(m.killer, m.killerId)} ${icon} ${pname(m.victim, m.victimId)}`);
      else addFeed(`<b style="color:#ff4a3a">${esc(m.killer || 'The island')}</b> ${icon} ${pname(m.victim, m.victimId)}`);
      if (m.victimId === me.id) {
        me.alive = false; me.scoped = false;
        me.respawnAt = clockT + m.respawn;
        $('death').classList.remove('hidden');
        $('deathBy').textContent = m.cause === 'slain' ? `${m.killer} saw through your disguise.` : m.killerId ? `Shot by ${m.killer}` : m.cause === 'skinwalker' ? 'A skinwalker got you.' : 'You died.';
        if (m.final) {
          // no more lives: from now on you only watch
          me.spectator = true;
          $('deathTimer').textContent = 'You will not come back. Watching the others…';
          setTimeout(() => { if (me.spectator) $('death').classList.add('hidden'); }, 3500);
        }
      } else if (m.final) addFeed(`<i style="color:#aaa">${esc(m.victim)} is gone for good.</i>`);
      if (m.killerId === me.id && m.victimId !== me.id) showCenter('', `You killed ${m.victim}`, '#fff', 2);
      break;
    }
    case 'respawn': spawnAt(m.spawn); break;
    case 'deerDown': {
      const c = m.c, pos = new THREE.Vector3(c.x, c.y + 1, c.z);
      addCarcass({ ...c, deer: m.id });
      puff(pos, 0x8a0e0e, 14, 3);
      for (let i = 0; i < 5; i++) splat(c.x + (Math.random() - 0.5) * 1.4, c.z + (Math.random() - 0.5) * 1.4, 0.1 + Math.random() * 0.14);
      sfx.thud([c.x, c.y, c.z]);
      if (!phase.night) {
        phase.misses = m.misses;
        addFeed(`${pname(m.by, m.byId)} shot a ${c.bitten ? 'bitten ' : ''}deer… <span style="color:#ff6a5a">${c.bitten ? 'it hadn\'t turned yet' : 'just a deer'} (${m.misses}/${m.need})</span>`);
        if (m.misses === m.need - 1) showCenter('THE FOREST IS WATCHING', 'One more wrong kill and night falls.', '#ff8a5a', 4);
        else if (m.byId === me.id && m.misses < m.need) showCenter('', c.bitten ? 'It was bitten, but it was still a deer. That counts against you.' : 'Just a deer. The skinwalker is still out there.', '#ddd', 3);
      } else if (m.byId) addFeed(`${pname(m.by, m.byId)} shot a deer`);
      break;
    }
    case 'deerBitten': {
      // no announcement. the deer walks away from it, dripping
      const d = deers.get(m.id);
      if (d) { d.bitten = true; d.model.setBitten(true); }
      puff(new THREE.Vector3(m.x, m.y + 1.2, m.z), 0x8a0a0a, 12, 2, 0.9);
      if (Math.hypot(m.x - me.pos.x, m.z - me.pos.z) < 90) sfx.bleat([m.x, m.y + 1, m.z]);
      break;
    }
    case 'deerTurned':
      phase.skins = m.count;
      spreadT = clockT;
      if (!me.isSkin) showCenter('THE BITE HAS TAKEN HOLD', `${m.n > 1 ? m.n + ' bitten deer' : 'A bitten deer'} didn't wake up as ${m.n > 1 ? 'deer' : 'a deer'}. There are ${m.count} skinwalkers on the island.`, '#ff4a3a', 7);
      addFeed(`<span style="color:#ff6a5a">The infection spreads. Skinwalkers on the island: ${m.count}</span>`);
      sfx.scream(null, false);
      break;
    case 'skinSlain': {
      deerToCorpse(m.id, m, { dark: true });
      smoke(new THREE.Vector3(m.x, m.y + 0.5, m.z), 0x0a0a0a, 30);
      sfx.scream([m.x, m.y, m.z], true);
      if (m.player) {
        showCenter('A SKINWALKER IS DEAD', `${m.by} shot the deer — it was ${m.name}. They'll come back human… once.`, '#ffcf5a', 6);
        addFeed(`${pname(m.by, m.byId)} <span style="color:#ffcf5a">exposed and slew</span> <b>${esc(m.name)}</b>, a skinwalker`);
      } else {
        phase.misses = 0;
        addFeed(`${pname(m.by, m.byId)} <span style="color:#ffcf5a">slew ${m.left ? 'a' : 'the last'} SKINWALKER</span>`);
        if (m.left) showCenter('A SKINWALKER IS DEAD', `${m.left} more ${m.left > 1 ? 'are' : 'is'} still hiding in the herd.`, '#ffcf5a', 6);
      }
      break;
    }
    // ---- meat, bait and capture
    case 'inv': Object.assign(inv, { meat: m.meat, dosed: m.dosed, rope: m.rope }); break;
    case 'act':
      act = m.k ? { k: m.k, t0: clockT, dur: m.dur } : null;
      if (m.k) { if (m.k === 'butcher') sfx.chop([me.pos.x, me.pos.y + 0.5, me.pos.z]); if (m.k === 'tie') sfx.ropeCreak(null); break; }
      using = false;
      if (m.done === 'butcher') showCenter('', `Venison. ${inv.meat} raw piece${inv.meat === 1 ? '' : 's'}: hold [X] to poison it.`, '#ddd', 3);
      if (m.done === 'poison') showCenter('', 'Poisoned. Put it on a bear trap before nightfall.', '#b6e05a', 3);
      if (m.done === 'bait') showCenter('', 'The trap is baited. At night they will smell it.', '#ddd', 3);
      if (m.done === 'rope') showCenter('', 'You have the rope. It only holds something that can\'t fight back.', '#ffcf7a', 4);
      break;
    case 'carcassCut': cutCarcass(m.id); break;
    case 'carcassGone': removeCarcass(m.id); break;
    case 'trapBait': { const t = traps.get(m.id); if (t) { setTrapBait(t, m.bait); sfx.chop([t.x, t.y, t.z]); } break; }
    case 'rope':
      setRope(m);
      if (m.byId) addFeed(`${pname(m.by, m.byId)} took <span style="color:#ffcf7a">the rope</span>`);
      break;
    case 'skinDown':
      sfx.thud([m.x, m.y, m.z]);
      sfx.growl([m.x, m.y, m.z]);
      addFeed('<span style="color:#b6e05a">The poison has brought a skinwalker down</span>');
      if (!me.isSkin) showCenter('THE POISON TOOK IT', inv.rope ? 'You have the rope: get to it and tie it up before it wakes.' : 'Get the rope from a cabin and tie it up before it wakes.', '#b6e05a', 6);
      break;
    case 'skinWakes':
      sfx.scream([m.x, m.y + 1, m.z], false);
      addFeed('<span style="color:#ff6a5a">The skinwalker is on its feet again</span>');
      if (!me.isSkin) showCenter('IT\'S AWAKE', 'The poison wore off.', '#ff4a3a', 4);
      break;
    case 'skinTied':
      sfx.ropeCreak([m.x, m.y, m.z]);
      addFeed(`${pname(m.by, m.byId)} <span style="color:#ffcf7a">tied up a skinwalker</span>`);
      if (!me.isSkin) showCenter('IT\'S TIED UP', 'Somebody has to watch it until dawn. Look away and it tears loose.', '#ffcf7a', 6);
      break;
    case 'ropeTorn':
      ropeAt.spoiled = true;
      sfx.ropeSnap([m.x, m.y, m.z]);
      sfx.scream([m.x, m.y + 1, m.z], true);
      puff(new THREE.Vector3(m.x, m.y + 0.8, m.z), 0xc2a06a, 26, 5, 1.2, 1.4);
      me.shake = Math.max(me.shake, 0.4);
      addFeed('<span style="color:#ff6a5a">The skinwalker tore the rope and escaped</span>');
      if (!me.isSkin) showCenter('NOBODY WAS WATCHING', 'It tore the rope apart. They won\'t fall for the bait again.', '#ff4a3a', 7);
      break;
    case 'captured':
      addFeed(`<span style="color:#ffcf5a">${m.by ? esc(m.by) + '\'s' : 'The'} skinwalker is captured for good</span>`);
      if (m.left && !me.isSkin) showCenter('CAPTURED', `The rope held until dawn. ${m.left} more out there.`, '#ffcf5a', 6);
      break;
    case 'newTurned':
      if (!me.isSkin) showCenter('SOMEONE HAS TURNED', `One of the hunters is now a skinwalker. There are ${m.count} on the island.`, '#ff4a3a', 7);
      addFeed(`<span style="color:#ff6a5a">A hunter has turned. Skinwalkers on the island: ${m.count}</span>`);
      sfx.scream(null, false);
      break;
    case 'night': {
      phase.night = true; phase.left = m.left;
      for (const [, x, y, z] of m.spots) {
        if (Math.hypot(x - camera.position.x, z - camera.position.z) < 250) smoke(new THREE.Vector3(x, y + 0.5, z), 0x080808, 24);
        sfx.scream([x, y, z], true);
      }
      me.shake = 0.6;
      // the broadcast cuts in over the picture
      if (!me.isSkin && joined) { vhs.alert(undefined, 4.5); sfx.easTone(3.2); }
      if (me.isSkin) showCenter('THE HUNGER TAKES YOU', 'Hunt the hunters. Bullets only stagger you; traps hold you.', '#ff4a3a', 6);
      else showCenter('NIGHT FALLS', m.spots.length > 1 ? `${m.spots.length} skinwalkers shed their disguise. Shoot them to drive them off. Trap them to stun them.` : m.reason === 'misses' ? 'Too many wrong kills. The skinwalker is hunting you.' : 'The skinwalker sheds its disguise. Shoot it to drive it away. Trap it to stun it.', '#ff4a3a', 10);
      break;
    }
    case 'day':
      phase.night = false; phase.left = m.left; phase.misses = 0; searchingMe.clear();
      if (matchOver) break;
      if (joined) { tapeNo++; vhs.title(`TAPE ${String(tapeNo).padStart(2, '0')}`, 'RECOVERED FROM THE NORTH CABIN', 2.2); sfx.tapeStatic(0.9); }
      if (me.isSkin) showCenter('DAWN', 'You look human again. [Q] to take a deer\'s shape.', '#ffe7a8', 5);
      else showCenter('DAWN', 'It hides among the deer again. Find it before nightfall.', '#ffe7a8', 5);
      break;
    case 'infected':
      me.infectedDays = m.days;
      if (m.fresh) showCenter('YOU\'VE BEEN WOUNDED', `The wound won't stop burning. Survive ${m.days} dawns and you'll become one of them.`, '#ff6a5a', 6);
      else {
        const say = () => { if (!matchOver) showCenter('', m.days === 1 ? 'The next dawn, you change.' : `The wound festers. ${m.days} dawns left.`, '#ff6a5a', 4); };
        if (clockT - spreadT < 2) setTimeout(say, 5500); else say(); // don't talk over the news about the herd
      }
      break;
    case 'cured':
      me.infectedDays = null;
      if (m.wasSkin) {
        me.isSkin = false; me.form = 'human';
        if (m.lastLife) {
          me.lastLife = true;
          setTimeout(() => showCenter('HUMAN AGAIN', 'You will wake up as a hunter. Die once more and you are gone for good.', '#ffe7a8', 6), 1500);
        }
      }
      break;
    case 'turned':
      me.isSkin = true; me.infectedDays = null; me.hp = 100;
      showCenter('YOU HAVE TURNED', 'You are a skinwalker. [Q] shapeshift into a deer by day. At night you hunt. The others must not find out.', '#ff4a3a', 8);
      break;
    case 'form':
      me.form = m.form;
      me.scoped = false;
      me.crouch = false;
      smoke(me.pos.clone(), 0x111111, 8);
      break;
    case 'stunned':
      me.stunUntil = clockT + m.dur;
      if (m.trap) showCenter('', 'A bear trap bites into your leg!', '#ff6a5a', 3);
      else if (m.shot) me.shake = 0.4;
      break;
    case 'trapAdd': addTrap(m.trap); if (m.trap.owner === me.id) sfx.trapSet([m.trap.x, m.trap.y, m.trap.z]); break;
    case 'trapRemove': removeTrap(m.id); break;
    case 'trapSnap': {
      const t = traps.get(m.id);
      if (t) { t.armed = false; t.model.setClosed(true); sfx.trapSnap([t.x, t.y, t.z]); puff(new THREE.Vector3(t.x, t.y + 0.3, t.z), 0x777777, 6, 2, 0.4); }
      if (m.ate) {
        addFeed(`A skinwalker <span style="color:#b6e05a">${m.ate === 2 ? 'ate the poisoned meat' : 'took the bait'}</span> in <b>${esc(m.by)}</b>'s trap`);
        if (!me.isSkin) showCenter('', m.ate === 2 ? 'It swallowed the poison! Stay alive until it takes effect.' : 'A skinwalker took the bait and is caught in the trap!', '#b6e05a', 4);
      } else if (m.who === 'skin') { addFeed(`<b>${esc(m.by)}</b>'s trap <span style="color:#ffcf5a">caught a skinwalker!</span>`); if (!me.isSkin) showCenter('', 'A skinwalker is caught in a bear trap!', '#ffcf5a', 3); }
      else addFeed(`${esc(m.victim)} stepped in <b>${esc(m.by)}</b>'s bear trap`);
      break;
    }
    case 'trapped':
      me.trappedUntil = clockT + m.dur;
      break;
    case 'skinWind': { // it is about to strike
      const e = skins.get(m.sid);
      if (!e) break;
      Object.assign(e, { windT: clockT, windK: m.k, windH: m.h });
      sfx.snarl([e.x, e.y + 2, e.z], m.k === 'lunge');
      break;
    }
    case 'skinLeap': {
      const e = skins.get(m.sid);
      if (e) Object.assign(e, { leapT: clockT, leapDur: m.dur });
      if (!sfx.screamRecorded([m.x, m.y + 2, m.z], 1.4)) sfx.scream([m.x, m.y + 2, m.z], false);
      puff(new THREE.Vector3(m.x, m.y + 0.3, m.z), 0x3a3226, 12, 2.5, 0.8);
      break;
    }
    case 'skinAttack': {
      const e = skins.get(m.sid ?? 0);
      if (e) {
        if (clockT - (e.windT ?? -9) > 0.9) Object.assign(e, { windT: clockT - 0.2, windK: 'claw', windH: (e.windH ?? 0) ? 0 : 1 }); // a skinwalker player strikes at once
        e.hitT = clockT;
      }
      const pos = m.x !== undefined ? [m.x, m.y + 2, m.z] : e ? [e.x, e.y + 2, e.z] : null;
      sfx.slash(pos);
      if (m.id === me.id) me.shake = 0.8;
      break;
    }
    case 'skinShot':
      sfx.scream([m.x, m.y + 2, m.z], false);
      addFeed(`${esc(m.by)} <span style="color:#ff8a5a">drove a skinwalker back</span>`);
      break;
    case 'growl': {
      const e = skins.get(m.sid);
      if (e) sfx.growl([e.x, e.y + 2, e.z]);
      break;
    }
    case 'closet': {
      const doors = world.cabins[m.c]?.closets[m.k];
      if (doors) { doors.until = clockT + (m.torn ? 4 : 0.7); doors.wide = m.torn ? 1.9 : 1.1; }
      const s = W.closetSpot(m.c, m.k, 0);
      sfx.ropeCreak([s.x, s.y + 1.2, s.z]);
      if (m.id !== me.id) break;
      if (m.in) {
        const inner = W.closetSpot(m.c, m.k, 0.3);
        me.hidden = { c: m.c, k: m.k, yaw: inner.rot + Math.PI, spot: { x: inner.x, y: inner.y, z: inner.z } };
        me.yaw = me.hidden.yaw; me.pitch = 0;
      } else {
        me.hidden = null; searchingMe.clear();
        me.pos.set(m.x, m.y, m.z); me.yaw = m.rot + Math.PI;
        if (m.torn) { me.shake = 1; sfx.woodBreak([m.x, m.y + 1.2, m.z], 1.2); vhs.glitch(1.6); showCenter('IT FOUND YOU', '', '#ff4a3a', 2); }
      }
      break;
    }
    case 'closetRip': {
      const doors = world.cabins[m.c]?.closets[m.k];
      if (doors) { doors.until = clockT + 1.2; doors.rattle = clockT + 1.2; doors.wide = 0.25; }
      const s = W.closetSpot(m.c, m.k, 0);
      sfx.bash([s.x, s.y + 1.4, s.z], 'door', 0.8, false);
      if (me.hidden && me.hidden.c === m.c && me.hidden.k === m.k) { me.shake = 0.8; vhs.glitch(1.2); }
      break;
    }
    case 'skinSearch':
      if (m.id !== me.id) break;
      if (m.on) searchingMe.add(m.sid);
      else {
        searchingMe.delete(m.sid);
        if (m.gone && !searchingMe.size) { chaseUntil = -99; addFeed('<span style="color:#9a9a9a">It gave up. You hear it going away.</span>'); }
      }
      break;
    case 'skinSighting':
      if (m.id === me.id) sightedMeT = clockT;
      sfx.agonizingSighting(m.x !== undefined ? [m.x, m.y + 2.4, m.z] : null);
      // the ground only shakes for the one it found, and for whoever is close
      me.shake = Math.max(me.shake, m.id === me.id ? 0.75 : 0.75 * Math.max(0, 1 - Math.hypot(m.x - me.pos.x, m.z - me.pos.z) / 60));
      break;
    case 'bleat':
      sfx.bleat([m.x, m.y + 1, m.z]);
      break;
    case 'chat': addChat(m.text, m.name, m.color, m.sys); break;
    case 'bars': applyBars(m.list); break;
    case 'bar': {
      setBar(m.c, m.o, m.hp, m.lk, false);
      const pos = barPos(m.c, m.o, 1.2);
      sfx.lock(pos.toArray(), !!m.lk);
      if (m.by === me.id) showCenter('', m.lk ? 'Door barred.' : 'Door unbarred.', '#ddd', 1.5);
      break;
    }
    case 'bash': {
      const bm = bars[m.c]?.[m.o];
      if (!bm) break;
      const before = W.BARRIERS[m.c][m.o].hp;
      setBar(m.c, m.o, m.hp, undefined, true);
      bm.hit(1);
      const f = 1 - m.hp / bm.max;
      const pos = barPos(m.c, m.o, bm.kind === 'door' ? 1.6 : 1.9, 0.4);
      puff(pos, 0xb08a5a, 6 + Math.round(f * 10), 3, 0.7, 1.3);
      puff(barPos(m.c, m.o, bm.kind === 'door' ? 2.9 : 2.6, -0.3), 0x8a7a66, 6, 1, 1.2, 0.8); // dust shaken loose inside
      sfx.bash(pos.toArray(), bm.kind, f, before > 0 && m.hp <= 0);
      const d = pos.distanceTo(me.pos);
      if (d < 12) me.shake = Math.max(me.shake, 0.35 * (1 - d / 12));
      if (d < 25) lastBashNear = clockT;
      const e = skins.get(m.sid ?? 0);
      if (e) { e.bashT = clockT; e.bashKind = bm.kind; }
      break;
    }
    case 'climb': {
      const e = skins.get(m.sid ?? 0);
      const kind = m.kind || W.OPENINGS[m.o]?.kind, c = W.CABINS[m.c];
      if (e) { e.climbT = clockT; e.climbKind = kind; e.climbDur = kind === 'chimney' ? 5 : kind === 'door' ? 0.6 : kind === 'wall' ? 1.5 : 1.3; }
      if (kind === 'chimney') {
        // claws on the roof, then soot coming down into the fire
        const [fx, fz] = W.cabinToWorld(c, 0, W.FIRE.z);
        sfx.growl([fx, c.y + 7, fz]);
        for (let i = 0; i < 4; i++) setTimeout(() => puff(new THREE.Vector3(fx, c.y + 1, fz), 0x1c1a18, 8, 1.4, 1, 0.8), 2200 + i * 550);
      } else if (kind === 'wall') { if (e) sfx.skitter([e.x, e.y + 1, e.z]); }
      else sfx.growl(barPos(m.c, m.o).toArray());
      break;
    }
    case 'skinRage': { // it saw someone through the glass
      const pos = [m.x, m.y + 2.4, m.z];
      if (!sfx.screamRecorded(pos, 4.2, 1.7)) sfx.scream(pos, true);
      const near = Math.hypot(m.x - me.pos.x, m.z - me.pos.z);
      me.shake = Math.max(me.shake, m.id === me.id ? 0.9 : 0.9 * Math.max(0, 1 - near / 50));
      if (m.id === me.id) { sightedMeT = clockT; if (!me.isSkin) showCenter('IT SEES YOU', '', '#ff4a3a', 2.5); }
      if (near < 60) vhs.glitch(m.id === me.id ? 1.6 : 0.8);
      break;
    }
    case 'skinDrop':
      sfx.thud([m.x, m.y, m.z]);
      break;
    case 'gameOver': {
      matchOver = true;
      $('center').classList.remove('show');
      gameOverT = clockT + m.next;
      me.scoped = false;
      const go = $('gameOver');
      let big, small;
      if (m.win) {
        big = me.isSkin ? 'THE HUNTERS SURVIVED' : me.spectator ? 'THE HUNTERS SURVIVED' : 'YOU SURVIVED';
        const deed = m.how === 'captured' ? `${m.by ? m.by + '\'s' : 'The'} rope held until dawn: the last skinwalker is captured.` : `${m.by} killed the last skinwalker.`;
        small = me.isSkin ? `${deed} Your curse dies with it.` : deed;
      } else {
        big = me.isSkin ? 'THE ISLAND IS YOURS' : 'NO ONE SURVIVED';
        small = me.isSkin ? 'There is no one left to hunt you.' : 'The skinwalkers took every last hunter.';
      }
      $('goBig').textContent = big;
      $('goSmall').textContent = small;
      go.classList.toggle('lose', !m.win || me.isSkin);
      go.classList.remove('hidden');
      $('death').classList.add('hidden');
      sfx.sting(m.win && !me.isSkin);
      break;
    }
    case 'newMatch': {
      matchOver = false;
      $('gameOver').classList.add('hidden');
      Object.assign(me, { isSkin: false, infectedDays: null, lastLife: false, spectator: false });
      phase.night = m.phase === 'night'; phase.left = m.left; phase.misses = 0;
      applyBars(m.bars || []);
      clearCorpses();
      Object.assign(inv, { meat: 0, dosed: 0, rope: 0 });
      ropeAt.spoiled = false;
      if (m.rope) setRope(m.rope);
      spawnAt(m.spawn);
      showCenter('A NEW HUNT', 'One of the deer is not a deer. Find it before nightfall.', '#fff', 5);
      break;
    }
  }
}

function spawnAt(s) {
  me.pos.set(s.x, s.y, s.z);
  me.yaw = s.yaw; me.pitch = 0;
  me.vel.set(0, 0, 0); me.velY = 0;
  me.hp = 100; me.alive = true; me.trappedUntil = 0; me.crouch = false; me.stunUntil = 0;
  me.form = 'human';
  me.spectator = false;
  $('death').classList.add('hidden');
}

// ------------------------------------------------------------------ connect / menu
$('nameInput').value = localStorage.getItem('swi-name') || '';
function play() {
  sfx.init();
  const name = $('nameInput').value.trim() || 'Hunter';
  localStorage.setItem('swi-name', name);
  lockPointer();
  if (net.ws || wantsConnection) return;
  wantsConnection = true;
  retryDelay = 1000;
  connectSocket(name);
}
function connectSocket(name) {
  if (!wantsConnection || net.ws) return;
  $('status').textContent = 'Connecting… (a sleeping server can take ~30s to wake up)';
  $('playBtn').disabled = true;
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  net.ws = ws;
  let welcomed = false;
  const helloTimeout = setTimeout(() => { if (!welcomed && ws.readyState < WebSocket.CLOSING) ws.close(); }, 20000);
  ws.onopen = () => {
    if (net.ws !== ws || !wantsConnection) return;
    ws.send(JSON.stringify({ t: 'join', name, partial: true, resume: net.resume }));
  };
  ws.onmessage = (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    if (m.t === 'welcome') { welcomed = true; clearTimeout(helloTimeout); }
    onMsg(m);
  };
  ws.onerror = () => { if (ws.readyState < WebSocket.CLOSING) ws.close(); };
  ws.onclose = () => {
    clearTimeout(helloTimeout);
    if (net.ws !== ws) return;
    net.ws = null;
    joined = false;
    document.exitPointerLock?.();
    $('menu').classList.remove('hidden');
    $('hud').classList.add('hidden');
    $('pause').classList.add('hidden');
    if (!wantsConnection) { $('playBtn').disabled = false; return; }
    const delay = retryDelay;
    retryDelay = Math.min(retryDelay * 2, 15000);
    $('status').textContent = `Connection interrupted. Reconnecting in ${Math.ceil(delay / 1000)}s…`;
    retryTimer = setTimeout(() => {
      retryTimer = 0;
      connectSocket(name);
    }, delay);
  };
}
$('playBtn').addEventListener('click', play);
$('nameInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') play(); e.stopPropagation(); });

// ------------------------------------------------------------------ input
renderer.domElement.addEventListener('click', () => { if (joined && !locked && !chatting) lockPointer(); });
$('pause').addEventListener('click', () => { sfx.init(); lockPointer(); });
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === renderer.domElement;
  if (!locked) { for (const k in keys) keys[k] = false; me.scoped = false; stopUse(); }
  $('pause').classList.toggle('hidden', locked || !joined || chatting);
});
document.addEventListener('mousemove', (e) => {
  if (!locked || !me.alive) return;
  // slower look while zoomed in so you can actually line a shot up
  const sens = 0.0022 * (me.ads > 0.5 ? clamp(1.4 / me.zoom, 0.08, 1) : 1);
  me.yaw = wrapAngle(me.yaw - e.movementX * sens);
  me.pitch = clamp(me.pitch - e.movementY * sens, -1.5, 1.5);
  if (me.hidden) lookFromCloset();
});
function lookFromCloset() {
  const off = wrapAngle(me.yaw - me.hidden.yaw);
  me.yaw = wrapAngle(me.hidden.yaw + clamp(off, -0.85, 0.85));
  me.pitch = clamp(me.pitch, -0.45, 0.35);
}
const canScope = () => me.alive && me.form === 'human' && !me.hidden;
document.addEventListener('mousedown', (e) => {
  if (!locked) return;
  if (me.spectator) { if (e.button === 0) nextSpecTarget(); return; }
  if (e.button === 0) primaryAction();
  if (e.button === 2 && canScope()) {
    // click toggles the scope; holding it scopes only while held
    me.scoped = !me.scoped;
    scopeDownT = clockT;
  }
});
document.addEventListener('mouseup', (e) => {
  if (e.button === 2 && me.scoped && clockT - scopeDownT > 0.3) me.scoped = false;
});
document.addEventListener('wheel', (e) => {
  if (!locked || !me.scoped) return;
  me.zoom = clamp(me.zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2), ZOOM_MIN, ZOOM_MAX);
}, { passive: true });
document.addEventListener('contextmenu', (e) => e.preventDefault());

function openChat() {
  chatting = true;
  $('chatInput').classList.add('open');
  $('chatInput').value = '';
  document.exitPointerLock?.();
  setTimeout(() => $('chatInput').focus(), 0);
}
function closeChat() {
  chatting = false;
  $('chatInput').classList.remove('open');
  $('chatInput').blur();
  lockPointer();
}
$('chatInput').addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') { const text = $('chatInput').value.trim(); if (text) send({ t: 'chat', text }); closeChat(); }
  else if (e.key === 'Escape') closeChat();
});

addEventListener('keydown', (e) => {
  if (!joined || chatting) return;
  if (e.code === 'Tab') { e.preventDefault(); renderScoreboard(); $('scoreboard').classList.remove('hidden'); return; }
  if (e.code === 'KeyT' || e.code === 'Enter') { e.preventDefault(); openChat(); return; }
  if (!locked) return;
  keys[e.code] = true;
  if (e.code === 'Space') e.preventDefault();
  if (e.repeat) return;
  if (e.code === 'KeyF' && me.form === 'human') { me.flash = !me.flash; sfx.ctx && sfx._click(0, 2400, 0.3); }
  if (e.code === 'KeyE') placeTrap();
  if (e.code === 'KeyC') me.crouch = !me.crouch;
  if (e.code === 'KeyV' && canScope()) me.scoped = !me.scoped;
  if (e.code === 'KeyQ' && me.isSkin && me.alive && !phase.night) send({ t: 'shift' });
  if (e.code === 'KeyR') toggleLock();
  if (e.code === 'KeyG') { const i = interaction(); if (i && i.k) startUse(i.k, i.id); }
  if (e.code === 'KeyX' && me.alive && me.form === 'human') {
    if (ropeAt.spoiled) showCenter('', 'No use. They won\'t touch the bait again.', '#ddd', 2);
    else if (inv.meat) startUse('poison', 0);
    else showCenter('', 'You have no raw meat. Butcher a deer first.', '#ddd', 2);
  }
  if (e.code === 'KeyM') { sfx.musicOn = !sfx.musicOn; showCenter('', sfx.musicOn ? 'Music on' : 'Music off', '#ddd', 1.2); }
  if (e.code === 'Space' && me.spectator) nextSpecTarget();
});
addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if (e.code === 'KeyG' || e.code === 'KeyX') stopUse();
  if (e.code === 'Tab') $('scoreboard').classList.add('hidden');
});
addEventListener('blur', () => { for (const k in keys) keys[k] = false; stopUse(); });
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = vmCam.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  vmCam.updateProjectionMatrix();
});

// ------------------------------------------------------------------ actions
const raycaster = new THREE.Raycaster();
raycaster.far = 900;
const tmpV = new THREE.Vector3();

function primaryAction() {
  if (me.form === 'human') shoot();
  else if (me.form === 'beast') claw();
}

function claw() {
  if (!me.alive || clockT - me.lastClaw < CLAW_CD || clockT < me.stunUntil) return;
  me.lastClaw = clockT;
  send({ t: 'claw' });
  sfx.slash(null);
}

function shoot() {
  if (!me.alive || !joined || me.hidden) return;
  if (clockT - me.lastShot < SHOT_CD) return;
  me.lastShot = clockT;
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  const aimed = me.ads > 0.85;
  const spread = aimed ? (me.moving ? 0.004 : 0) : 0.035;
  if (spread) {
    dir.x += (Math.random() - 0.5) * spread * 2;
    dir.y += (Math.random() - 0.5) * spread * 2;
    dir.z += (Math.random() - 0.5) * spread * 2;
    dir.normalize();
  }
  const origin = camera.position.clone();
  raycaster.set(origin, dir);
  const targets = world.solids.slice();
  for (const r of remotes.values()) if (r.flags & 1) targets.push(...r.model.hitboxes);
  for (const d of deers.values()) targets.push(d.model.hitbox);
  for (const e of skins.values()) targets.push(e.model.hitbox);
  const hits = raycaster.intersectObjects(targets, false);
  const end = origin.clone().addScaledVector(dir, 900);
  let hit = null;
  if (hits.length) {
    const h = hits[0];
    end.copy(h.point);
    const ud = h.object.userData;
    if (ud.type === 'player') hit = { type: 'player', id: ud.id, head: !!ud.head };
    else if (ud.type === 'deer') hit = { type: 'deer', id: ud.id };
    else if (ud.type === 'skin') hit = { type: 'skin', sid: ud.sid };
  }
  window.__swi && (window.__swi.last = { hit, obj: hits[0]?.object?.userData, dist: hits[0]?.distance, n: hits.length });
  send({ t: 'shoot', o: [r2(origin.x), r2(origin.y), r2(origin.z)], e: [r2(end.x), r2(end.y), r2(end.z)], hit });

  // local effects
  sfx.gunshot(null);
  setTimeout(() => sfx.bolt(), 380);
  const muzzle = aimed ? camera.localToWorld(tmpV.set(0, -0.12, -0.6)).clone() : camera.localToWorld(tmpV.set(0.2, -0.16, -1.1)).clone();
  tracer(muzzle, end);
  if (hits.length) puff(end, hit && hit.type !== 'skin' ? 0x8a0e0e : hit ? 0x2a2a2a : 0x9a8a70, 8, 3);
  flashMesh.visible = !aimed;
  flashMesh.rotation.z = Math.random() * 3;
  muzzleLight.intensity = 30;
  setTimeout(() => { flashMesh.visible = false; muzzleLight.intensity = 0; }, 55);
  me.recoil = 1;
  me.pitch = clamp(me.pitch + (aimed ? 0.008 : 0.02), -1.5, 1.5);
}

function placeTrap() {
  if (!me.alive || me.form !== 'human' || me.hidden || clockT - me.lastTrap < TRAP_CD) return;
  me.lastTrap = clockT;
  const fx = me.pos.x - Math.sin(me.yaw) * 1.6, fz = me.pos.z - Math.cos(me.yaw) * 1.6;
  const [cx, cz] = W.collide(fx, fz, 0.3, false, me.pos.y);
  send({ t: 'trap', p: [r2(cx), r2(W.footing(cx, cz, me.pos.y)), r2(cz)] });
}

// ------------------------------------------------------------------ movement
// every other body close by: [x, z, rot, plan, lying still]
function* bodiesNear() {
  const near = (o) => Math.abs(o.x - me.pos.x) < 6 && Math.abs(o.z - me.pos.z) < 6, B = W.BODIES;
  for (const r of remotes.values()) if ((r.flags & 1) && near(r)) yield [r.x, r.z, r.yaw + Math.PI, B.human];
  for (const d of deers.values()) if (near(d)) yield [d.x, d.z, d.rot, !(d.kind & 1) ? B.deer : d.state === 0 ? B.buckGrazing : B.buck];
  for (const e of skins.values()) if (near(e)) yield [e.x, e.z, e.rot, e.mode >= DOWN ? B.fallen : W.cramped(e.x, e.z) ? B.crawling : B.beast, e.mode >= DOWN];
  for (const c of carcasses.values()) if (near(c)) yield [c.x, c.z, c.rot, c.cut ? B.remains : B.carcass, true];
}
const myPlan = () => (me.form === 'deer' ? W.BODIES.deer : me.form === 'beast' ? (W.cramped(me.pos.x, me.pos.z) ? W.BODIES.crawling : W.BODIES.beast) : W.BODIES.human);

const FORM = {
  //        walk  run   crouch eye   crouchEye
  human: { walk: 4.8, run: 8.2, crouch: 2.3, eye: 1.65, crouchEye: 1.05 },
  deer: { walk: 4.2, run: 11, crouch: 1.2, eye: 1.25, crouchEye: 0.85 },
  beast: { walk: 6.2, run: 9.6, crouch: 3, eye: 2.75, crouchEye: 2.0 },
};
function updateMe(dt) {
  const F = FORM[me.form] || FORM.human;
  if (me.hidden && !me.alive) { me.hidden = null; searchingMe.clear(); }
  if (me.hidden) {
    // shut in the dark, the doors a hand's width from your face
    const s = me.hidden.spot;
    me.pos.set(s.x, s.y, s.z); me.vel.set(0, 0, 0); me.velY = 0; me.moving = false; me.onGround = true;
    me.flash = false; me.scoped = false; me.crouch = false; me.eye = FORM.human.eye;
    lookFromCloset();
    return;
  }
  const rooted = clockT < me.trappedUntil || clockT < me.stunUntil;
  let fwd = 0, side = 0;
  if (locked && !chatting) {
    if (keys.KeyW) fwd += 1;
    if (keys.KeyS) fwd -= 1;
    if (keys.KeyD) side += 1;
    if (keys.KeyA) side -= 1;
  }
  const moving = !!(fwd || side);
  const shift = keys.ShiftLeft || keys.ShiftRight;
  // stamina is infinite: sprint as long as you like, hold your breath as long as you like
  const sprint = shift && moving && fwd > 0 && !me.crouch && !me.scoped;
  me.holdBreath = shift && me.scoped;

  let speed = me.crouch ? F.crouch : sprint ? F.run : F.walk;
  if (me.scoped) speed *= 0.5;
  if (rooted) speed = 0;
  const s = Math.sin(me.yaw), c = Math.cos(me.yaw);
  let wx = -s * fwd + c * side, wz = -c * fwd - s * side;
  const l = Math.hypot(wx, wz);
  if (l > 0) { wx /= l; wz /= l; }
  const accel = me.onGround ? 14 : 3;
  me.vel.x += (wx * speed - me.vel.x) * Math.min(1, accel * dt);
  me.vel.z += (wz * speed - me.vel.z) * Math.min(1, accel * dt);
  if (me.onGround && keys.Space && !rooted) { me.velY = me.form === 'deer' ? 7.5 : 6.5; me.onGround = false; }
  me.velY -= 20 * dt;

  let nx = me.pos.x + me.vel.x * dt, nz = me.pos.z + me.vel.z * dt;
  const plan = myPlan(), rot = me.yaw + Math.PI, o = { beast: me.form === 'beast' };
  if (!rooted) for (const [x, z, r, p, still] of bodiesNear()) {
    let push = W.bodyPush(nx, nz, rot, plan, x, z, r, p);
    if (still) for (let i = 0; i < 4 && push; i++) { nx += push[0]; nz += push[1]; push = W.bodyPush(nx, nz, rot, plan, x, z, r, p); }
    if (!push || still) continue;
    // your own step never takes you further in. What walked into you shoves gently instead of teleporting you
    const was = W.bodyPush(me.pos.x, me.pos.z, rot, plan, x, z, r, p), d1 = Math.hypot(...push), d0 = Math.min(d1, was ? Math.hypot(...was) : 0);
    const k = d1 > 0 ? (d1 - d0 + d0 * Math.min(1, dt * 14)) / d1 : 0;
    nx += push[0] * k; nz += push[1] * k;
  }
  o.y = me.pos.y;
  [nx, nz] = W.collideBody(nx, nz, rot, plan, o);
  if (W.height(nx, nz) < -0.8) { nx = me.pos.x; nz = me.pos.z; me.vel.x = me.vel.z = 0; }
  me.pos.x = nx; me.pos.z = nz;
  me.pos.y += me.velY * dt;
  const g = W.footing(nx, nz, me.pos.y);
  // and the ceiling: no jumping through a porch roof, and a monster ducks under what it can't clear
  const roof = W.headroom(nx, nz) - 0.25, tall = me.eye;
  if (me.pos.y + tall > g + roof && me.velY > 0) me.velY = 0;
  if (me.pos.y <= g) { me.pos.y = g; me.velY = 0; me.onGround = true; }
  else if (me.onGround && me.velY <= 0 && me.pos.y - g < 0.6) { me.pos.y = g; me.velY = 0; }
  else me.onGround = false;

  const hs = Math.hypot(me.vel.x, me.vel.z);
  me.moving = hs > 0.5;
  if (me.onGround && hs > 1) {
    me.bobT += dt * hs * 1.7;
    me.stepT += dt * hs;
    if (me.stepT > 2.3) { me.stepT = 0; sfx.step(sprint); }
  }
  const duck = me.form === 'beast' && W.cramped(nx, nz) ? F.crouchEye : Math.max(0.8, W.headroom(nx, nz, 0.4) - 0.25);
  me.eye += (Math.min(duck, me.crouch ? F.crouchEye : F.eye) - me.eye) * Math.min(1, dt * 10);
}

function updateCamera(dt) {
  if (!joined) {
    // menu fly-by
    const a = clockT * 0.04;
    camera.position.set(Math.cos(a) * 330, 105, Math.sin(a) * 330);
    camera.lookAt(0, 15, 0);
    camera.fov = 60;
    camera.updateProjectionMatrix();
    return;
  }
  if (me.spectator && !me.alive) { spectateCamera(dt); return; }
  const bob = me.moving && me.onGround ? Math.sin(me.bobT) * 0.05 : 0;
  me.shake = Math.max(0, me.shake - dt);
  const sh = me.shake * 0.08;
  if (me.alive) camera.position.set(me.pos.x, me.pos.y + me.eye + bob * (1 - me.ads), me.pos.z);
  else camera.position.set(me.pos.x, me.pos.y + 0.35, me.pos.z);

  // with something right in front of the barrel the rifle goes up, and there is no aiming
  const tuckT = canScope() ? tuckAngle(me.pos.x, me.pos.z, me.yaw, me.pos.y + me.eye - 0.12) : 0;
  me.tuck = (me.tuck ?? 0) + (tuckT - (me.tuck ?? 0)) * Math.min(1, dt * 10);
  me.ads += ((me.scoped && canScope() && tuckT < 0.75 ? 1 : 0) - me.ads) * Math.min(1, dt * 12);
  let swayX = 0, swayY = 0;
  if (me.ads > 0.1) {
    // breathing sway, magnified by the zoom; Shift steadies it
    const a = (me.holdBreath ? 0.00025 : 0.0022 + (me.moving ? 0.004 : 0)) * me.ads * Math.min(1, 4 / me.zoom + 0.35);
    swayX = Math.sin(clockT * 0.9) * a + Math.sin(clockT * 2.3) * a * 0.4;
    swayY = Math.sin(clockT * 1.4) * a * 0.8;
  }
  camera.rotation.set(
    me.pitch + me.recoil * 0.05 + swayY + (Math.random() - 0.5) * sh,
    me.yaw + swayX + (Math.random() - 0.5) * sh,
    me.alive ? 0 : 0.7,
  );
  me.recoil *= Math.exp(-dt * 9);
  const fovT = 75 - me.ads * 20;
  if (Math.abs(camera.fov - fovT) > 0.01) { camera.fov = fovT; camera.updateProjectionMatrix(); }
  $('crosshair').style.display = me.ads > 0.3 || !me.alive || me.hidden || me.form !== 'human' ? 'none' : '';

  // viewmodels
  rifle.group.visible = me.alive && me.form === 'human';
  claws.group.visible = me.alive && me.form === 'beast';
  const since = clockT - me.lastShot;
  const cyc = since > 0.3 && since < SHOT_CD ? Math.sin(((since - 0.3) / (SHOT_CD - 0.3)) * Math.PI) : 0;
  const run = me.moving && !me.scoped && (keys.ShiftLeft || keys.ShiftRight) ? 1 : 0;
  const hip = 1 - me.ads;
  rifle.group.position.set(
    VM_POS.x * hip + ADS_POS.x * me.ads + (me.moving ? Math.cos(me.bobT * 0.5) * 0.012 * hip : 0) - cyc * 0.05 * hip,
    VM_POS.y * hip + ADS_POS.y * me.ads + bob * 0.4 * hip - cyc * 0.05 - run * 0.04,
    VM_POS.z * hip + ADS_POS.z * me.ads + me.recoil * 0.06,
  );
  const tk = me.tuck * hip;
  rifle.group.position.y -= tk * 0.1;
  rifle.group.position.z += tk * 0.12;
  rifle.group.rotation.set(me.recoil * (0.25 - me.ads * 0.18) + cyc * 0.12 * hip + tk * 0.85, run * 0.5 * (1 - tk * 0.6), cyc * 0.25 * hip + tk * 0.15);
  rifle.bolt.position.z = 0.12 + cyc * 0.08;
  rifle.reticle.visible = me.ads > 0.6;
  if (me.form === 'beast') {
    const sw = clockT - me.lastClaw < 0.35 ? Math.sin(((clockT - me.lastClaw) / 0.35) * Math.PI) : 0;
    claws.arms[0].rotation.x = -sw * 0.9 + Math.sin(me.bobT) * 0.05;
    claws.arms[1].rotation.x = -sw * 0.9 - Math.sin(me.bobT) * 0.05;
    claws.group.position.z = -sw * 0.25;
  }

  // the scope camera looks exactly where the bullet goes
  scopeCam.position.copy(camera.position);
  scopeCam.quaternion.copy(camera.quaternion);
  const sf = SCOPE_LENS_DEG / me.zoom;
  if (Math.abs(scopeCam.fov - sf) > 0.001) { scopeCam.fov = sf; scopeCam.updateProjectionMatrix(); }
}

// ------------------------------------------------------------------ spectating
function specCandidates() { return [...remotes.values()].filter((r) => r.flags & 1).sort((a, b) => a.id - b.id); }
function nextSpecTarget() {
  const list = specCandidates();
  if (!list.length) return;
  const i = list.findIndex((r) => r.id === me.specId);
  me.specId = list[(i + 1) % list.length].id;
}
const specPos = new THREE.Vector3(), specLook = new THREE.Vector3();
function spectateCamera(dt) {
  let r = remotes.get(me.specId);
  if (!r || !(r.flags & 1)) { const list = specCandidates(); r = list[0]; me.specId = r ? r.id : 0; }
  rifle.group.visible = claws.group.visible = false;
  $('crosshair').style.display = 'none';
  if (!r) {
    // nobody left to watch: drift over the island
    const a = clockT * 0.05;
    camera.position.set(Math.cos(a) * 200, 85, Math.sin(a) * 200);
    camera.lookAt(0, 10, 0);
    return;
  }
  // over-the-shoulder, third person
  const fx = -Math.sin(r.yaw), fz = -Math.cos(r.yaw);
  const inside = W.cabinAt(r.x, r.z) >= 0;
  const back = inside ? 1.6 : 3.6, up = inside ? 0.6 : 1.2;
  specPos.set(r.x - fx * back + fz * 0.6, r.y + 1.6 + up, r.z - fz * back - fx * 0.6);
  specPos.y = Math.max(specPos.y, W.height(specPos.x, specPos.z) + 0.6);
  if (inside) specPos.y = Math.min(specPos.y, r.y + 3.6);
  camera.position.lerp(specPos, Math.min(1, dt * 8));
  const cp = Math.cos(r.pitch);
  specLook.set(r.x + fx * 8 * cp, r.y + 1.6 + Math.sin(r.pitch) * 8, r.z + fz * 8 * cp);
  camera.lookAt(specLook);
  if (Math.abs(camera.fov - 70) > 0.01) { camera.fov = 70; camera.updateProjectionMatrix(); }
}

// ------------------------------------------------------------------ HUD + compass
let hudT = 0;
// the panel about a skinwalker that is down or tied: whichever is closest
function updateCapture() {
  let html = '', cls = '';
  let best = null, bd = Infinity;
  for (const e of skins.values()) {
    if (e.mode !== DOWN && e.mode !== TIED) continue;
    const d = Math.hypot(e.x - me.pos.x, e.z - me.pos.z) - (e.mode === TIED ? 1000 : 0);
    if (d < bd) { bd = d; best = e; }
  }
  if (best && !me.isSkin && !matchOver) {
    const m = Math.round(Math.hypot(best.x - me.pos.x, best.z - me.pos.z));
    if (best.mode === DOWN) html = `<b>IT'S DOWN</b> · ${m} m<small>${inv.rope ? 'tie it up before it wakes' : 'it has to be tied up: find the rope in a cabin'}</small>`;
    else {
      const slack = best.strain > 12;
      cls = slack ? 'warn' : '';
      html = `<b>${slack ? 'NOBODY IS WATCHING IT' : 'KEEP YOUR EYES ON IT'}</b> · ${m} m<div class="strain"><div style="width:${100 - best.strain}%"></div></div><small>the rope has to hold until dawn</small>`;
    }
  }
  const box = $('capture');
  box.className = html ? cls : 'hidden';
  box.innerHTML = html;
}
const CARD = [['N', 0], ['NE', -Math.PI / 4], ['E', -Math.PI / 2], ['SE', -3 * Math.PI / 4], ['S', Math.PI], ['SW', 3 * Math.PI / 4], ['W', Math.PI / 2], ['NW', Math.PI / 4]];
function updateHud(dt) {
  damageA = Math.max(0, damageA - dt * 1.5);
  $('damage').style.opacity = damageA;
  $('fear').style.opacity = fearA * (0.75 + Math.sin(clockT * 7) * 0.25);
  $('beastVision').style.opacity = me.form === 'beast' && me.alive ? 1 : 0;
  $('scopeInfo').style.opacity = me.ads > 0.6 ? 1 : 0;
  $('act').classList.toggle('hidden', !act);
  if (act) { $('actFill').style.width = clamp((clockT - act.t0) / act.dur, 0, 1) * 100 + '%'; $('actText').textContent = ACT_LABEL[act.k] || ''; }
  hudT -= dt;
  if (hudT > 0) return;
  hudT = 0.1;
  const L = Math.max(0, phase.left | 0);
  $('phaseLabel').textContent = phase.night ? 'NIGHT' : 'DAY';
  $('phaseLabel').classList.toggle('night', phase.night);
  $('phaseTime').textContent = `${Math.floor(L / 60)}:${String(L % 60).padStart(2, '0')}`;
  const sk = phase.skins > 1 ? ` · <span style="color:#ff6a5a">${phase.skins} skinwalkers</span>` : '';
  if (phase.night) $('misses').innerHTML = `<span style="color:#ff6a5a">${phase.skins > 1 ? phase.skins + ' SKINWALKERS HUNT' : 'THE SKINWALKER HUNTS'} · survive until dawn</span>`;
  else {
    let h = 'wrong kills ';
    for (let i = 0; i < phase.need; i++) h += `<i class="${i < phase.misses ? 'on' : ''}"></i>`;
    $('misses').innerHTML = h + sk;
  }
  $('hpFill').style.width = clamp(me.hp, 0, 100) + '%';
  $('hpText').textContent = Math.max(0, me.hp | 0);

  // status line: infection / curse
  let status = '';
  if (me.isSkin) status = `<span class="curse">YOU ARE A SKINWALKER</span>`;
  else if (me.infectedDays != null) status = `<span class="curse">INFECTED · you turn in ${me.infectedDays} dawn${me.infectedDays === 1 ? '' : 's'}</span>`;
  if (me.lastLife && !me.isSkin) status += `${status ? ' · ' : ''}<span style="color:#ffcf5a">LAST LIFE</span>`;
  if (me.alive && clockT - (me.regenT ?? -9) < 0.6) status += `${status ? ' · ' : ''}<span style="color:#9fd99f">HEALING</span>`;
  $('statusLine').innerHTML = status;

  // doors / windows nearby: barring prompt + how close they are to giving way
  let prompt = '';
  if (me.alive && !matchOver) {
    const b = nearestBarrier(3.2, false);
    if (b) {
      const st = W.BARRIERS[b.ci][b.oi], pct = Math.round((st.hp / b.o.max) * 100), name = OPEN_NAME[b.oi].toUpperCase();
      const cond = st.hp <= 0 ? 'SMASHED' : pct < 30 ? 'ABOUT TO GIVE WAY' : pct < 65 ? 'SPLINTERING' : pct < 100 ? 'DAMAGED' : 'INTACT';
      const line = `${name}${b.o.kind === 'door' && st.hp > 0 ? (st.locked ? ' · BARRED' : ' · OPEN') : ''} · ${cond}${st.hp > 0 ? ' ' + pct + '%' : ''}`;
      prompt = pct < 30 && st.hp > 0 ? `<span class="warn">${line}</span>` : line;
      if (b.o.kind === 'door' && st.hp > 0 && b.d < 2.4 && me.form === 'human') prompt += `\n<span class="key">R</span>${st.locked ? 'unbar the door' : 'bar the door'}`;
    }
  }
  if (me.alive && me.form === 'human' && !matchOver) {
    if (me.hidden) prompt = `IN THE WARDROBE · it won't find you unless it saw you get in\n<span class="key">R</span>get out`;
    else if (nearestCloset()) { const b = nearestBarrier(2.4, true); if (!b || b.d > nearestCloset().d) prompt = `<span class="key">R</span>hide in the wardrobe`; }
  }
  const use = !act && !me.hidden && interaction();
  if (use) prompt += `${prompt ? '\n' : ''}${use.k ? '<span class="key">G</span>hold to ' : ''}${use.text}`;
  $('prompt').innerHTML = prompt;
  updateCapture();

  // spectating
  $('spectate').classList.toggle('hidden', !(me.spectator && !me.alive));
  if (me.spectator && !me.alive) {
    const r = remotes.get(me.specId), info = r && roster.get(r.id);
    $('spectate').innerHTML = info ? `SPECTATING <span style="color:${hex(info.color)}">${esc(info.name)}</span><small>you are out · [click] next hunter</small>` : 'NO ONE LEFT TO WATCH<small>you are out</small>';
  }
  if (matchOver) $('goTimer').textContent = `New hunt in ${Math.max(0, Math.ceil(gameOverT - clockT))}…`;

  if (me.form === 'human') {
    const cycling = clockT - me.lastShot < SHOT_CD;
    $('rifleState').textContent = cycling ? 'CYCLING BOLT…' : me.ads > 0.6 ? `SCOPE ${me.zoom.toFixed(1)}x · scroll to zoom` : 'RIFLE READY · ∞ · [RMB] scope';
    $('rifleState').classList.toggle('cycling', cycling);
    let mine = 0;
    for (const t of traps.values()) if (t.owner === me.id && t.armed) mine++;
    $('trapState').textContent = `BEAR TRAPS ${mine}/3 set [E]`;
    $('flashState').textContent = `FLASHLIGHT ${me.flash ? 'ON' : 'OFF'} · ∞ battery [F]`;
    $('formState').textContent = me.isSkin ? (phase.night ? '' : '[Q] SHIFT INTO A DEER') : '';
    const bag = [];
    if (inv.meat) bag.push(`RAW MEAT ${inv.meat}${ropeAt.spoiled ? '' : ' [X] poison'}`);
    if (inv.dosed) bag.push(`<span style="color:#b6e05a">POISONED MEAT ${inv.dosed}</span>`);
    if (inv.rope) bag.push('<span style="color:#ffcf7a">ROPE</span>');
    $('cargo').innerHTML = bag.join(' · ');
  } else if (me.form === 'deer') {
    $('rifleState').textContent = 'DEER FORM';
    $('rifleState').classList.remove('cycling');
    $('trapState').textContent = '[C] graze · [Shift] bolt';
    $('flashState').textContent = 'one bullet and they\'ll know';
    $('formState').textContent = '[Q] SHIFT BACK';
  } else {
    $('rifleState').textContent = clockT < me.stunUntil ? 'STUNNED' : 'SKINWALKER · [LMB] claw';
    $('rifleState').classList.toggle('cycling', clockT < me.stunUntil);
    $('trapState').textContent = 'bullets only stagger you';
    $('flashState').textContent = 'you see in the dark';
    $('formState').textContent = '';
  }
  if (me.form !== 'human') $('cargo').innerHTML = '';
  $('trappedMsg').classList.toggle('hidden', clockT >= me.trappedUntil || !me.alive);
  if (!me.alive && !me.spectator) $('deathTimer').textContent = `Respawning in ${Math.max(0, Math.ceil(me.respawnAt - clockT))}…`;

  // scope range finder
  if (me.ads > 0.6) {
    rangeT -= 0.1;
    if (rangeT <= 0) {
      rangeT = 0.2;
      const dir = new THREE.Vector3();
      camera.getWorldDirection(dir);
      raycaster.set(camera.position, dir);
      const h = raycaster.intersectObjects(world.solids, false)[0];
      me.range = h ? h.distance : 0;
    }
    $('scopeInfo').textContent = `${me.zoom.toFixed(1)}x  ·  ${me.range ? Math.round(me.range) + ' m' : '— m'}${me.holdBreath ? '  ·  holding breath' : ''}`;
  }

  // compass
  const items = [];
  const place = (h, html, cls) => {
    const rel = wrapAngle(h - me.yaw);
    if (Math.abs(rel) > 1.25) return;
    items.push(`<span class="${cls}" style="left:${220 - (rel / 1.25) * 220}px">${html}</span>`);
  };
  for (const [n, h] of CARD) place(h, n, n.length > 1 ? 'minor' : '');
  for (const c of W.CABINS) {
    const dx = c.x - me.pos.x, dz = c.z - me.pos.z;
    place(Math.atan2(-dx, -dz), `⌂ ${Math.round(Math.hypot(dx, dz))}m`, 'cabin');
  }
  for (const r of remotes.values()) {
    const dx = r.x - me.pos.x, dz = r.z - me.pos.z, d = Math.hypot(dx, dz);
    if (d > 500 || !(r.flags & 1)) continue;
    const info = roster.get(r.id);
    place(Math.atan2(-dx, -dz), `<span style="color:${info ? hex(info.color) : '#fff'}">▼</span>`, 'mate');
  }
  for (const t of traps.values()) if (t.armed && t.bait) place(Math.atan2(-(t.x - me.pos.x), -(t.z - me.pos.z)), '◆', 'bait');
  for (const e of skins.values()) if (e.mode === DOWN || e.mode === TIED) place(Math.atan2(-(e.x - me.pos.x), -(e.z - me.pos.z)), `☠ ${Math.round(Math.hypot(e.x - me.pos.x, e.z - me.pos.z))}m`, 'prey');
  $('compassStrip').innerHTML = items.join('');
}

// ------------------------------------------------------------------ main loop
const clock = new THREE.Clock();
// A slow graphics card gets a slightly softer picture instead of a slower one.
const SHARP = Math.min(window.devicePixelRatio, 1.5);
let sharp = 1, sharpest = 1, paceT = 0, paceN = 0, paceWait = 3;
function keepPace(dt) {
  if (LIGHTWEIGHT || document.hidden || !joined || dt > 0.25) return; // the app has its own setting
  if ((paceWait -= dt) > 0) return;
  paceT += dt;
  if (++paceN < 60) return;
  const fps = paceN / paceT, want = fps < 27 ? Math.max(0.7, sharp - 0.1) : fps > 29 ? Math.min(sharpest, sharp + 0.1) : sharp;
  paceT = paceN = 0;
  if (Math.abs(want - sharp) < 0.01) return;
  if (want < sharp) sharpest = want; // it has been tried, don't keep going back and forth
  paceWait = want > sharp ? 8 : 1.5; // quick to give way, slow to try again
  sharp = want;
  renderer.setPixelRatio(SHARP * sharp);
}
function frame() {
  requestAnimationFrame(frame);
  const dt = clock.getDelta();
  keepPace(dt);
  step(Math.min(dt, 0.05));
}
function step(dt) {
  clockT += dt;
  if (joined && me.alive) updateMe(dt);
  updateCamera(dt);
  updateEntities(dt);
  updateEffects(dt);

  const target = phase.night ? 1 : 0;
  nightF += clamp(target - nightF, -dt * 0.35, dt * 0.35);
  world.update(nightF, clockT, camera.position);
  if (me.form === 'beast' && me.alive) {
    // skinwalkers see in the dark
    scene.fog.near = 25;
    scene.fog.far = 180;
    world.hemi.intensity += 1.2;
  }
  flashlight.intensity = me.flash && me.alive && me.form === 'human' ? 2 + (BEAM - 2) * nightF : 0;
  flashlight.shadow.autoUpdate = flashlight.intensity > 8;
  vmHemi.intensity = THREE.MathUtils.lerp(1.3, 0.12, nightF) + (me.flash ? 0.7 : 0) + (me.form === 'beast' ? 0.8 : 0);
  vmDir.intensity = THREE.MathUtils.lerp(1.2, 0.05, nightF);
  sfx.setListener(camera.position.x, camera.position.y, camera.position.z, me.yaw);
  sfx.setNight(nightF);

  // fear of the thing in the dark
  let fearT = 0;
  const [ns, nd] = nearestSkin();
  if (ns && me.alive && joined && !me.isSkin) {
    fearT = clamp(1 - nd / 28, 0, 1);
    if (!sfx.musicOn && nd < 36 && clockT > nextBeat) { sfx.heartbeat(0.25 + fearT * 0.6); nextBeat = clockT + 0.35 + (nd / 36) * 0.85; }
    if (nd < 6) me.shake = Math.max(me.shake, 0.15);
  }
  fearA += (fearT * 0.8 - fearA) * Math.min(1, dt * 3);
  vhs.update(dt, { night: phase.night, fear: me.isSkin ? 0 : fearT, joined, canvas: renderer.domElement });

  // chase music: a pulse that quickens as it gets closer
  let mt = 0;
  if (joined && !matchOver && phase.night) {
    if (me.isSkin) mt = 0.5;
    else {
      const sd = ns ? Math.hypot(ns.x - camera.position.x, ns.z - camera.position.z) : 999;
      mt = 0.2 + 0.8 * clamp(1 - (sd - 8) / 75, 0, 1);
      if (clockT - lastBashNear < 3) mt = Math.max(mt, 0.88);
      if (clockT - lastHurtT < 4) mt = Math.max(mt, 1);
    }
  }
  musicI += (mt - musicI) * Math.min(1, dt * (mt > musicI ? 1.5 : 0.3));
  // being chased: one of them is hunting and close, or has found this player and is still on its way
  if (joined && !matchOver && phase.night && !me.isSkin && me.alive) {
    let chased = clockT - lastHurtT < 4 || clockT - lastBashNear < 3 || searchingMe.size > 0;
    let cabinChased = false;
    const playerCabin = me.hidden ? me.hidden.c : W.cabinAt(me.pos.x, me.pos.z, 12);
    for (const e of skins.values()) {
      if (e.mode !== 0 && e.mode !== 3 && e.mode !== 4) continue; // hunting, smashing in, climbing in
      const d = Math.hypot(e.x - me.pos.x, e.z - me.pos.z);
      if (!me.hidden && (d < 24 || (d < 80 && clockT - sightedMeT < 14))) chased = true;
      if (playerCabin >= 0 && d < 40 && W.cabinAt(e.x, e.z, 12) === playerCabin) cabinChased = true;
    }
    if (chased || cabinChased) chaseUntil = clockT + 5;
    sfx.setChase(musicI, clockT < chaseUntil, cabinChased);
  } else chaseUntil = -99;
  if (!joined || matchOver || !phase.night || me.isSkin || !me.alive) sfx.setChase(musicI, false, false);

  if (joined) {
    updateHud(dt);
    if (me.alive && clockT - net.sendT > 0.05) {
      net.sendT = clockT;
      send({ t: 'st', p: [r2(me.pos.x), r2(me.pos.y), r2(me.pos.z)], yw: r3(me.yaw), pt: r3(me.pitch), f: (me.crouch ? 2 : 0) | (me.flash && me.form === 'human' ? 4 : 0) | (me.scoped ? 8 : 0) });
    }
  }

  // live scope picture (only while aiming, to keep the frame rate up)
  const aiming = joined && me.ads > 0.4 && rifle.group.visible;
  rifle.eyepiece.material = aiming ? lensLive : lensGlass;
  lensLive.color.setScalar(THREE.MathUtils.smoothstep(me.ads, 0.4, 0.8));
  lensGlass.color.setScalar(0.5 - nightF * 0.4);
  if (aiming) {
    const auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(scopeRT);
    renderer.clear();
    renderer.render(scene, scopeCam);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = auto;
  }

  renderer.clear();
  renderer.render(scene, camera);
  $('slats').style.display = me.hidden && me.alive ? '' : 'none';
  if (joined && !me.hidden && (rifle.group.visible || claws.group.visible)) {
    renderer.clearDepth();
    renderer.render(vmScene, vmCam);
  }
}
frame();

// handy for debugging from the browser console
window.__swi = { inv, ropeAt, carcasses, interaction, onMsg, me, camera, shoot, placeTrap, phase, deers, remotes, traps, skins, scene, send, bars, setBar, sfx, step, animateSkin, get nightF() { return nightF; }, set nightF(v) { nightF = v; }, get musicI() { return musicI; } };
