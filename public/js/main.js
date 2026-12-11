// Skinwalker Island — client
import * as THREE from 'three';
import * as W from '/shared/world.js';
import { buildWorld } from './world3d.js';
import * as M from './models.js';
import { Sfx } from './audio.js';

const $ = (id) => document.getElementById(id);
const sfx = new Sfx();
const SHOT_CD = 1.4;
const TRAP_CD = 0.8;
const CLAW_CD = 1.0;
const PROXY = 1000;          // entity ids >= this are players disguised as deer / skinwalkers
const SCOPE_LENS_DEG = 40;   // angular size of the eyepiece on screen; scope fov = this / zoom
const ZOOM_MIN = 2, ZOOM_MAX = 16;
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const lerpAngle = (a, b, k) => a + wrapAngle(b - a) * k;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hex = (c) => '#' + (c >>> 0).toString(16).padStart(6, '0');

// ------------------------------------------------------------------ renderer / scene
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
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
const claws = M.makeClaws();
claws.group.visible = false;
vmCam.add(claws.group);

// ---- working rifle scope: a second camera renders a zoomed view onto the eyepiece
const scopeRT = new THREE.WebGLRenderTarget(512, 512, { samples: 2 });
const scopeCam = new THREE.PerspectiveCamera(SCOPE_LENS_DEG / 6, 1, 0.1, 1500);
rifle.eyepiece.material = new THREE.MeshBasicMaterial({ map: scopeRT.texture });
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
const flashlight = new THREE.SpotLight(0xfff2d6, 0, 60, 0.42, 0.55, 1.2);
flashlight.position.set(0.25, -0.2, 0);
camera.add(flashlight);
flashlight.target.position.set(0, 0, -10);
camera.add(flashlight.target);
const muzzleLight = new THREE.PointLight(0xffc870, 0, 14, 2);
muzzleLight.position.set(0.2, -0.1, -1);
camera.add(muzzleLight);
const skinLight = new THREE.PointLight(0xff2010, 0, 8, 1.5);
scene.add(skinLight);
// every hunter carries a flashlight; the closest few actually light the world
const REMOTE_LIGHTS = 4;
const remoteLights = [];
for (let i = 0; i < REMOTE_LIGHTS; i++) {
  const l = new THREE.SpotLight(0xfff2d6, 0, 55, 0.42, 0.55, 1.2);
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
let joined = false, locked = false, chatting = false, reloadOnPlay = false;
const net = { ws: null, sendT: 0 };
const phase = { night: false, left: 300, misses: 0, need: 4, skins: 1 };
let nightF = 0, clockT = 0, damageA = 0, fearA = 0, nextBeat = 0, rangeT = 0, scopeDownT = 0;
let musicI = 0, lastBashNear = -99, lastHurtT = -99, gameOverT = 0, matchOver = false;
const roster = new Map();
const remotes = new Map();
const deers = new Map();
const corpses = [];
const traps = new Map();
const effects = [];
const skins = new Map(); // sid -> skinwalker entity (0 = the island's own, PROXY+id = a turned hunter)
const keys = {};

function lockPointer() {
  try { const p = renderer.domElement.requestPointerLock?.(); if (p && p.catch) p.catch(() => {}); } catch { /* needs a user gesture */ }
}
function send(msg) { if (net.ws && net.ws.readyState === 1) net.ws.send(JSON.stringify(msg)); }

// ------------------------------------------------------------------ HUD helpers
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
function updateEffects(dt) {
  for (let i = effects.length - 1; i >= 0; i--) {
    const e = effects[i];
    e.life -= dt;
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

function getDeer(id, buck) {
  let d = deers.get(id);
  if (!d) {
    const model = M.makeDeer(!!buck, id);
    scene.add(model.group);
    d = { model, x: 0, y: 0, z: 0, rot: 0, tx: 0, ty: 0, tz: 0, trot: 0, state: 0, walk: Math.random() * 10, fresh: true, neck: 0 };
    deers.set(id, d);
  }
  return d;
}
const CORPSE_DARK = new THREE.MeshStandardMaterial({ color: 0x1a1210, flatShading: true });
const CORPSE_MAULED = new THREE.MeshStandardMaterial({ color: 0x5a1410, flatShading: true });
function deerToCorpse(id, x, y, z, rot, tint) {
  const d = deers.get(id);
  let model;
  if (d) { model = d.model; deers.delete(id); }
  else { model = M.makeDeer(false, id); scene.add(model.group); }
  model.group.position.set(x, y, z);
  model.group.rotation.y = rot;
  model.hitbox.userData = {};
  if (tint) {
    const m = tint === 'mauled' ? CORPSE_MAULED : CORPSE_DARK;
    let i = 0;
    model.group.traverse((o) => { if (o.isMesh && o !== model.hitbox && (tint !== 'mauled' || i++ % 2 === 0)) o.material = m; });
  }
  corpses.push({ model, t: 0, life: tint === 'mauled' ? 70 : 25 });
}

function getSkin(sid) {
  let s = skins.get(sid);
  if (!s) {
    const model = M.makeSkinwalker();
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
  for (const [id, x, y, z, rot, st, buck] of s.D) {
    if (id === PROXY + me.id) continue; // that deer is me
    dseen.add(id);
    const d = getDeer(id, buck);
    Object.assign(d, { tx: x, ty: y, tz: z, trot: rot, state: st });
    if (d.fresh) Object.assign(d, { x, y, z, rot, fresh: false });
  }
  for (const [id, d] of [...deers]) if (!dseen.has(id)) { scene.remove(d.model.group); deers.delete(id); }

  const sseen = new Set();
  for (const [sid, x, y, z, rot, mode] of s.S || []) {
    if (sid === PROXY + me.id) continue; // that monster is me
    sseen.add(sid);
    const e = getSkin(sid);
    if (e.fresh || Math.hypot(x - e.x, z - e.z) > 20) Object.assign(e, { x, y, z, rot, fresh: false }); // teleport
    Object.assign(e, { tx: x, ty: y, tz: z, trot: rot, mode });
  }
  for (const [sid, e] of [...skins]) if (!sseen.has(sid)) { scene.remove(e.model.group); skins.delete(sid); }
}

function nearestSkin() {
  let best = null, bd = Infinity;
  for (const e of skins.values()) {
    const d = Math.hypot(e.x - me.pos.x, e.z - me.pos.z);
    if (d < bd) { bd = d; best = e; }
  }
  return [best, bd];
}

// ---- skinwalker body language: stalking, sprinting, convulsing, battering doors, crawling in
function animateSkin(e, dt, speed) {
  const m = e.model, t = clockT;
  const rx = (o, v, r = 12) => { o.rotation.x += (v - o.rotation.x) * Math.min(1, dt * r); };
  let mode = e.mode;
  if (mode !== 3 && clockT - (e.bashT ?? -9) < 0.8) mode = 3; // skinwalker players clawing at a barrier
  const amp = Math.min(1, speed * 0.13);
  const g = e.anim;
  // occasional violent twitch of the head, the way it never quite moves like an animal
  const twitch = Math.sin(t * 1.3 + e.sid) > 0.9 ? Math.sin(t * 63) * 0.4 : 0;
  let torsoX = 0.55 + Math.min(0.5, speed * 0.05), neckX = -0.5 - Math.min(0.4, speed * 0.03), headX = 0;
  let headZ = Math.sin(t * 0.7 + e.sid) * 0.25 + twitch, jawX = 0.1 + Math.max(0, Math.sin(t * 2.3)) * 0.12, rootY = 0;
  const reach = Math.min(1, speed / 8);
  let arm = [
    [-0.25 - reach * 1.0 + Math.sin(g) * 0.6 * amp, -0.35 - reach * 0.3, 0.25 + Math.sin(t * 3) * 0.15],
    [-0.25 - reach * 1.0 - Math.sin(g) * 0.6 * amp, -0.35 - reach * 0.3, 0.25 + Math.sin(t * 3 + 1) * 0.15],
  ];
  let leg = [0, 1].map((i) => {
    const ph = g + i * Math.PI;
    return [-0.6 + Math.sin(ph) * 0.6 * amp, 1.3 + Math.max(0, -Math.cos(ph)) * 0.8 * amp, -0.85 - Math.max(0, Math.sin(ph)) * 0.35 * amp];
  });
  if (speed > 7) rootY = Math.abs(Math.sin(g)) * 0.15;

  if (mode === 2) {
    // stunned: convulsing, limbs jerking at random
    torsoX = 1.1 + Math.sin(t * 37) * 0.1; neckX = -0.1 + Math.sin(t * 23) * 0.25; headZ = Math.sin(t * 31) * 0.6; jawX = 0.55 + Math.sin(t * 19) * 0.25;
    arm = [[-0.6 + Math.sin(t * 17) * 0.9, -1.2 + Math.sin(t * 13) * 0.5, 1], [-0.6 + Math.sin(t * 19 + 2) * 0.9, -1.1 + Math.sin(t * 11) * 0.5, 1]];
    leg = [[-1.0, 1.9, -0.6], [-0.8 + Math.sin(t * 29) * 0.15, 1.8, -0.6]];
    rootY = -0.35;
  } else if (mode === 3) {
    const kk = clockT - (e.bashT ?? -9);
    if (e.bashKind === 'window') {
      // shoves its arms through the window and rakes at the boards, jaw working
      const jab = kk < 0.3 ? Math.sin((kk / 0.3) * Math.PI) : 0;
      torsoX = 0.8 + jab * 0.15; neckX = -0.8; headX = -0.15 + jab * 0.2;
      arm = [
        [-1.5 - jab * 0.35 + Math.sin(t * 11) * 0.22, -0.25 + Math.sin(t * 11) * 0.45, 0.9 + Math.sin(t * 15) * 0.4],
        [-1.5 - jab * 0.35 + Math.sin(t * 11 + 2.6) * 0.22, -0.25 + Math.sin(t * 11 + 2.6) * 0.45, 0.9 + Math.sin(t * 15 + 2) * 0.4],
      ];
      jawX = 0.4 + Math.sin(t * 8) * 0.3;
      headZ = Math.sin(t * 5) * 0.45 + twitch;
      leg = [[-0.9, 1.6, -0.7], [-0.7, 1.5, -0.8]];
    } else {
      // rears up to its full height, arms over its head… then throws its whole weight at the door
      const up = kk < 0.16 ? 0 : clamp((kk - 0.35) / 0.55, 0, 1);
      const e2 = up * up * (3 - 2 * up);
      torsoX = 1.05 - e2 * 1.15; neckX = -0.3 - e2 * 0.5; headX = -e2 * 0.35 + (kk < 0.3 ? 0.4 : 0);
      jawX = 0.15 + e2 * 0.7 + (kk < 0.3 ? 0.3 : 0);
      headZ = (kk < 0.6 ? Math.sin(t * 40) * 0.35 : Math.sin(t * 2) * 0.3) + twitch;
      const slam = [-1.35, -0.1, 0.2], raised = [-3.0, -0.7, 1.0];
      arm = [0, 1].map((i) => slam.map((v, j) => v + (raised[j] - v) * e2 + (j === 0 ? Math.sin(t * 9 + i) * 0.05 : 0)));
      leg = [[-0.95 + e2 * 0.35, 1.7 - e2 * 0.4, -0.7], [-0.4 + e2 * 0.1, 1.4, -0.9]];
      rootY = -0.1 + e2 * 0.15;
    }
  } else if (mode === 4) {
    // squeezing through a doorway / scrabbling over a window sill
    const kk = clamp((clockT - (e.climbT ?? 0)) / (e.climbDur || 1), 0, 1);
    torsoX = 1.4; neckX = -1.05; headZ = twitch;
    arm = [[-2.3 + Math.sin(t * 13) * 0.45, -0.4, 1], [-2.3 + Math.sin(t * 13 + Math.PI) * 0.45, -0.4, 1]];
    leg = [[-1.3, 2.2, -0.5], [-1.1 + Math.sin(t * 13) * 0.3, 2.0, -0.5]];
    rootY = e.climbKind === 'window' ? Math.sin(kk * Math.PI) * 1.1 : -0.45;
    jawX = 0.45;
  }
  const fast = mode === 3 ? 22 : 12;
  rx(m.torso, torsoX, fast);
  rx(m.neck, neckX, fast);
  rx(m.head, headX, fast);
  m.head.rotation.z += (headZ - m.head.rotation.z) * Math.min(1, dt * 18);
  rx(m.jaw, jawX, 16);
  m.root.position.y += (rootY - m.root.position.y) * Math.min(1, dt * 10);
  for (let i = 0; i < 2; i++) {
    const A = m.arms[i], L = m.legs[i];
    rx(A.sh, arm[i][0], fast);
    rx(A.elbow, arm[i][1], fast);
    for (const [j, f] of A.fingers.entries()) rx(f, -0.3 - arm[i][2] - Math.sin(t * 7 + j) * 0.08, 14);
    rx(L.hip, leg[i][0], fast);
    rx(L.knee, leg[i][1], fast);
    rx(L.ankle, leg[i][2], fast);
  }
  for (const [i, tg] of m.tatters.entries()) {
    tg.rotation.x = Math.sin(t * 2.2 + i * 1.3) * 0.18 + Math.min(0.9, speed * 0.08);
    tg.rotation.z = Math.sin(t * 1.7 + i) * 0.12;
  }
  const glow = 0.25 + nightF * 0.25 + Math.sin(t * 4 + e.sid) * 0.03;
  for (const s of m.eyes) s.scale.setScalar(glow);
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
    m.arms.rotation.x = -r.pitch;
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
    if (!r || r.dist > 120) { l.intensity = 0; continue; }
    const cp = Math.cos(r.pitch);
    const fx = -Math.sin(r.yaw) * cp, fy = Math.sin(r.pitch), fz = -Math.cos(r.yaw) * cp;
    const eye = (r.flags & 2) ? 1.0 : 1.45;
    l.position.set(r.x + fx * 0.5, r.y + eye, r.z + fz * 0.5);
    l.target.position.set(r.x + fx * 10, r.y + eye + fy * 10, r.z + fz * 10);
    l.intensity = 2 + 43 * nightF;
  }

  for (const d of deers.values()) {
    const px = d.x, pz = d.z;
    d.x += (d.tx - d.x) * k; d.y += (d.ty - d.y) * k; d.z += (d.tz - d.z) * k;
    d.rot = lerpAngle(d.rot, d.trot, k);
    const speed = Math.hypot(d.x - px, d.z - pz) / Math.max(dt, 1e-4);
    d.walk += speed * dt * (speed > 5 ? 1.6 : 3.4);
    const m = d.model;
    m.group.position.set(d.x, d.y, d.z);
    m.group.rotation.y = d.rot;
    const amp = Math.min(0.75, speed * 0.14);
    const gallop = speed > 5;
    m.legs[0].rotation.x = Math.sin(d.walk) * amp;
    m.legs[1].rotation.x = Math.sin(d.walk + (gallop ? 0.4 : Math.PI)) * amp;
    m.legs[2].rotation.x = Math.sin(d.walk + Math.PI) * amp;
    m.legs[3].rotation.x = Math.sin(d.walk + (gallop ? Math.PI + 0.4 : 0)) * amp;
    const eating = d.state === 5;
    const neckT = d.state === 0 || eating ? 1.15 : d.state === 3 ? -0.3 : d.state === 2 ? -0.15 : 0.15;
    d.neck += (neckT - d.neck) * Math.min(1, dt * 3);
    m.neck.rotation.x = d.neck + (d.state === 0 ? Math.sin(clockT * 6 + d.walk) * 0.05 : eating ? Math.sin(clockT * 14) * 0.18 : 0);
  }
  for (let i = corpses.length - 1; i >= 0; i--) {
    const c = corpses[i];
    c.t += dt;
    c.model.group.rotation.z = Math.min(1, c.t * 2.5) * (Math.PI / 2) * 0.95;
    if (c.t > c.life) { scene.remove(c.model.group); corpses.splice(i, 1); }
  }
  for (const t of traps.values()) t.model.update(dt);

  for (const e of skins.values()) {
    const m = e.model;
    const px = e.x, pz = e.z;
    e.x += (e.tx - e.x) * k; e.y += (e.ty - e.y) * k; e.z += (e.tz - e.z) * k;
    e.rot = lerpAngle(e.rot, e.trot, k);
    const speed = Math.hypot(e.x - px, e.z - pz) / Math.max(dt, 1e-4);
    e.anim += speed * dt * 1.25;
    m.group.position.set(e.x, e.y, e.z);
    m.group.rotation.y = e.rot;
    animateSkin(e, dt, speed);
  }
  const [ns] = nearestSkin();
  if (ns) { skinLight.position.set(ns.x, ns.y + 4.2, ns.z); skinLight.intensity = 5; } else skinLight.intensity = 0;
  for (const list of bars) for (const b of list) b.update(dt, clockT);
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
      const d = Math.hypot(info.x - me.pos.x, info.z - me.pos.z);
      if (d < bd) { bd = d; best = { ci: c.i, oi: o.i, o, d }; }
    }
  }
  return best;
}
function toggleLock() {
  if (!me.alive || me.form !== 'human') return;
  const b = nearestBarrier(2.4, true);
  if (b && W.BARRIERS[b.ci][b.oi].hp > 0) send({ t: 'lock', c: b.ci, o: b.oi });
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
  traps.set(t.id, { ...t, model });
}
function removeTrap(id) { const t = traps.get(id); if (t) { scene.remove(t.model.group); traps.delete(id); } }

// ------------------------------------------------------------------ messages
function onMsg(m) {
  switch (m.t) {
    case 'welcome':
      me.id = m.id; me.color = m.color; joined = true;
      phase.night = m.phase === 'night'; phase.left = m.left; phase.misses = m.misses; phase.need = m.need;
      nightF = phase.night ? 1 : 0;
      for (const t of m.traps) addTrap(t);
      applyBars(m.bars || []);
      spawnAt(m.spawn);
      $('menu').classList.add('hidden');
      $('hud').classList.remove('hidden');
      showCenter(phase.night ? 'NIGHT' : 'DAY ' + m.round, phase.night ? 'Something is hunting. Find light.' : 'One of the deer is not a deer. Find it.', phase.night ? '#ff4a3a' : '#fff', 5);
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
      const pos = new THREE.Vector3(m.x, m.y + 1, m.z);
      deerToCorpse(m.id, m.x, m.y, m.z, m.rot, false);
      puff(pos, 0x8a0e0e, 14, 3);
      sfx.thud([m.x, m.y, m.z]);
      if (!phase.night) {
        phase.misses = m.misses;
        addFeed(`${pname(m.by, m.byId)} shot a deer… <span style="color:#ff6a5a">just a deer (${m.misses}/${m.need})</span>`);
        if (m.misses === m.need - 1) showCenter('THE FOREST IS WATCHING', 'One more wrong kill and night falls.', '#ff8a5a', 4);
        else if (m.byId === me.id && m.misses < m.need) showCenter('', 'Just a deer. The skinwalker is still out there.', '#ddd', 3);
      } else addFeed(`${pname(m.by, m.byId)} shot a deer`);
      break;
    }
    case 'deerEaten': {
      // no announcement. you only find what's left.
      deerToCorpse(m.id, m.x, m.y, m.z, m.rot, 'mauled');
      puff(new THREE.Vector3(m.x, m.y + 0.6, m.z), 0x6a0808, 18, 2.5, 1.2);
      if (Math.hypot(m.x - me.pos.x, m.z - me.pos.z) < 60) sfx.thud([m.x, m.y, m.z]);
      break;
    }
    case 'skinSlain': {
      deerToCorpse(m.id, m.x, m.y, m.z, m.rot, 'dark');
      smoke(new THREE.Vector3(m.x, m.y + 0.5, m.z), 0x0a0a0a, 30);
      sfx.scream([m.x, m.y, m.z], true);
      if (m.player) {
        showCenter('A SKINWALKER IS DEAD', `${m.by} shot the deer — it was ${m.name}. They'll come back human… once.`, '#ffcf5a', 6);
        addFeed(`${pname(m.by, m.byId)} <span style="color:#ffcf5a">exposed and slew</span> <b>${esc(m.name)}</b>, a skinwalker`);
      } else {
        phase.misses = 0;
        addFeed(`${pname(m.by, m.byId)} <span style="color:#ffcf5a">slew the ORIGINAL SKINWALKER</span>`);
      }
      break;
    }
    case 'newSkin': addFeed('<i style="color:#bbb">Something has crawled into another deer\'s skin…</i>'); break;
    case 'newTurned':
      if (!me.isSkin) showCenter('SOMEONE HAS TURNED', `One of the hunters is now a skinwalker. There are ${m.count} on the island.`, '#ff4a3a', 7);
      addFeed(`<span style="color:#ff6a5a">A hunter has turned. Skinwalkers on the island: ${m.count}</span>`);
      sfx.scream(null, false);
      break;
    case 'night': {
      phase.night = true; phase.left = m.left;
      smoke(new THREE.Vector3(m.x, m.y + 0.5, m.z), 0x080808, 36);
      sfx.scream([m.x, m.y, m.z], true);
      me.shake = 0.6;
      if (me.isSkin) showCenter('THE HUNGER TAKES YOU', 'Hunt the hunters. Bullets only stagger you; traps hold you.', '#ff4a3a', 6);
      else showCenter('NIGHT FALLS', m.reason === 'misses' ? 'Too many wrong kills. The skinwalker is hunting you.' : 'The skinwalker sheds its disguise. Shoot it to drive it away. Trap it to stun it.', '#ff4a3a', 6);
      break;
    }
    case 'day':
      phase.night = false; phase.left = m.left; phase.misses = 0;
      if (me.isSkin) showCenter('DAWN', 'You look human again. [Q] to take a deer\'s shape.', '#ffe7a8', 5);
      else showCenter('DAWN', 'It hides among the deer again. Find it before nightfall.', '#ffe7a8', 5);
      break;
    case 'infected':
      me.infectedDays = m.days;
      if (m.fresh) showCenter('YOU\'VE BEEN WOUNDED', `The wound won't stop burning. Survive ${m.days} dawns and you'll become one of them.`, '#ff6a5a', 6);
      else showCenter('', m.days === 1 ? 'The next dawn, you change.' : `The wound festers. ${m.days} dawns left.`, '#ff6a5a', 4);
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
      if (m.who === 'skin') { addFeed(`<b>${esc(m.by)}</b>'s trap <span style="color:#ffcf5a">caught a skinwalker!</span>`); if (!me.isSkin) showCenter('', 'A skinwalker is caught in a bear trap!', '#ffcf5a', 3); }
      else addFeed(`${esc(m.victim)} stepped in <b>${esc(m.by)}</b>'s bear trap`);
      break;
    }
    case 'trapped':
      me.trappedUntil = clockT + m.dur;
      break;
    case 'skinAttack': {
      const e = skins.get(m.sid ?? 0);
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
      const e = skins.get(0);
      if (e) sfx.growl([e.x, e.y + 2, e.z]);
      break;
    }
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
      const o = W.OPENINGS[m.o];
      if (e && o) { e.climbT = clockT; e.climbKind = o.kind; e.climbDur = o.kind === 'door' ? 0.6 : 1.3; }
      sfx.growl(barPos(m.c, m.o).toArray());
      break;
    }
    case 'gameOver': {
      matchOver = true;
      gameOverT = clockT + m.next;
      me.scoped = false;
      const go = $('gameOver');
      let big, small;
      if (m.win) {
        big = me.isSkin ? 'THE HUNTERS SURVIVED' : me.spectator ? 'THE HUNTERS SURVIVED' : 'YOU SURVIVED';
        small = me.isSkin ? `${m.by} killed the original skinwalker. Your curse dies with it.` : `${m.by} killed the original skinwalker.`;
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
      for (const c of corpses) scene.remove(c.model.group);
      corpses.length = 0;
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
  if (reloadOnPlay) { sessionStorage.setItem('swi-autoplay', '1'); location.reload(); return; }
  lockPointer();
  if (net.ws) return;
  $('status').textContent = 'Connecting… (a sleeping server can take ~30s to wake up)';
  $('playBtn').disabled = true;
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  net.ws = ws;
  ws.onopen = () => ws.send(JSON.stringify({ t: 'join', name }));
  ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } onMsg(m); };
  ws.onclose = () => {
    net.ws = null;
    $('playBtn').disabled = false;
    if (joined) {
      joined = false; reloadOnPlay = true;
      document.exitPointerLock?.();
      $('menu').classList.remove('hidden');
      $('hud').classList.add('hidden');
      $('pause').classList.add('hidden');
      $('status').textContent = 'Disconnected from the island. Press PLAY to rejoin.';
    } else $('status').textContent = 'Could not reach the server. Try again.';
  };
}
$('playBtn').addEventListener('click', play);
$('nameInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') play(); e.stopPropagation(); });
if (sessionStorage.getItem('swi-autoplay')) {
  sessionStorage.removeItem('swi-autoplay');
  $('status').textContent = 'Click PLAY to jump back in.';
}

// ------------------------------------------------------------------ input
renderer.domElement.addEventListener('click', () => { if (joined && !locked && !chatting) lockPointer(); });
$('pause').addEventListener('click', () => { sfx.init(); lockPointer(); });
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === renderer.domElement;
  if (!locked) { for (const k in keys) keys[k] = false; me.scoped = false; }
  $('pause').classList.toggle('hidden', locked || !joined || chatting);
});
document.addEventListener('mousemove', (e) => {
  if (!locked || !me.alive) return;
  // slower look while zoomed in so you can actually line a shot up
  const sens = 0.0022 * (me.ads > 0.5 ? clamp(1.4 / me.zoom, 0.08, 1) : 1);
  me.yaw = wrapAngle(me.yaw - e.movementX * sens);
  me.pitch = clamp(me.pitch - e.movementY * sens, -1.5, 1.5);
});
const canScope = () => me.alive && me.form === 'human';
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
  if (e.code === 'KeyM') { sfx.musicOn = !sfx.musicOn; showCenter('', sfx.musicOn ? 'Music on' : 'Music off', '#ddd', 1.2); }
  if (e.code === 'Space' && me.spectator) nextSpecTarget();
});
addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if (e.code === 'Tab') $('scoreboard').classList.add('hidden');
});
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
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
  if (!me.alive || !joined) return;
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
  if (!me.alive || me.form !== 'human' || clockT - me.lastTrap < TRAP_CD) return;
  me.lastTrap = clockT;
  const fx = me.pos.x - Math.sin(me.yaw) * 1.6, fz = me.pos.z - Math.cos(me.yaw) * 1.6;
  const [cx, cz] = W.collide(fx, fz, 0.3);
  send({ t: 'trap', p: [r2(cx), r2(W.height(cx, cz)), r2(cz)] });
}

// ------------------------------------------------------------------ movement
const FORM = {
  //        walk  run   crouch eye   crouchEye
  human: { walk: 4.8, run: 8.2, crouch: 2.3, eye: 1.65, crouchEye: 1.05 },
  deer: { walk: 4.2, run: 11, crouch: 1.2, eye: 1.25, crouchEye: 0.85 },
  beast: { walk: 6.2, run: 9.6, crouch: 3, eye: 2.75, crouchEye: 2.0 },
};
function updateMe(dt) {
  const F = FORM[me.form] || FORM.human;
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
  [nx, nz] = W.collide(nx, nz, W.PLAYER_RADIUS, me.form === 'beast');
  if (W.height(nx, nz) < -0.8) { nx = me.pos.x; nz = me.pos.z; me.vel.x = me.vel.z = 0; }
  me.pos.x = nx; me.pos.z = nz;
  me.pos.y += me.velY * dt;
  const g = W.height(nx, nz);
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
  me.eye += ((me.crouch ? F.crouchEye : F.eye) - me.eye) * Math.min(1, dt * 10);
}

function updateCamera(dt) {
  if (!joined) {
    // menu fly-by
    const a = clockT * 0.04;
    camera.position.set(Math.cos(a) * 180, 70, Math.sin(a) * 180);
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

  me.ads += ((me.scoped && canScope() ? 1 : 0) - me.ads) * Math.min(1, dt * 12);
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
  $('crosshair').style.display = me.ads > 0.3 || !me.alive || me.form !== 'human' ? 'none' : '';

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
  rifle.group.rotation.set(me.recoil * (0.25 - me.ads * 0.18) + cyc * 0.12 * hip, run * 0.5, cyc * 0.25 * hip);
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
    camera.position.set(Math.cos(a) * 120, 60, Math.sin(a) * 120);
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
const CARD = [['N', 0], ['NE', -Math.PI / 4], ['E', -Math.PI / 2], ['SE', -3 * Math.PI / 4], ['S', Math.PI], ['SW', 3 * Math.PI / 4], ['W', Math.PI / 2], ['NW', Math.PI / 4]];
function updateHud(dt) {
  damageA = Math.max(0, damageA - dt * 1.5);
  $('damage').style.opacity = damageA;
  $('fear').style.opacity = fearA * (0.75 + Math.sin(clockT * 7) * 0.25);
  $('beastVision').style.opacity = me.form === 'beast' && me.alive ? 1 : 0;
  $('scopeInfo').style.opacity = me.ads > 0.6 ? 1 : 0;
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
  $('prompt').innerHTML = prompt;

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
    if (d > 250 || !(r.flags & 1)) continue;
    const info = roster.get(r.id);
    place(Math.atan2(-dx, -dz), `<span style="color:${info ? hex(info.color) : '#fff'}">▼</span>`, 'mate');
  }
  $('compassStrip').innerHTML = items.join('');
}

// ------------------------------------------------------------------ main loop
const clock = new THREE.Clock();
function frame() {
  requestAnimationFrame(frame);
  step(Math.min(clock.getDelta(), 0.05));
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
  flashlight.intensity = me.flash && me.alive && me.form === 'human' ? 2 + 43 * nightF : 0;
  vmHemi.intensity = THREE.MathUtils.lerp(1.3, 0.12, nightF) + (me.flash ? 0.25 : 0) + (me.form === 'beast' ? 0.8 : 0);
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
  sfx.setChase(musicI);

  if (joined) {
    updateHud(dt);
    if (me.alive && clockT - net.sendT > 0.05) {
      net.sendT = clockT;
      send({ t: 'st', p: [r2(me.pos.x), r2(me.pos.y), r2(me.pos.z)], yw: r3(me.yaw), pt: r3(me.pitch), f: (me.crouch ? 2 : 0) | (me.flash && me.form === 'human' ? 4 : 0) | (me.scoped ? 8 : 0) });
    }
  }

  // live scope picture (only while aiming, to keep the frame rate up)
  if (joined && me.ads > 0.4 && rifle.group.visible) {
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
  if (joined && (rifle.group.visible || claws.group.visible)) {
    renderer.clearDepth();
    renderer.render(vmScene, vmCam);
  }
}
frame();

// handy for debugging from the browser console
window.__swi = { me, camera, shoot, placeTrap, phase, deers, remotes, traps, skins, scene, send, bars, setBar, sfx, step, animateSkin, get nightF() { return nightF; }, set nightF(v) { nightF = v; }, get musicI() { return musicI; } };
