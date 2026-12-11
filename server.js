// Skinwalker Island — authoritative game server (Express static files + WebSocket game loop)
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import * as W from './shared/world.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;

// ------------------------------------------------------------------ tuning
const CFG = {
  DAY_SECONDS: Number(process.env.DAY_SECONDS) || 300,     // natural day length
  NIGHT_SECONDS: Number(process.env.NIGHT_SECONDS) || 120, // how long a night lasts
  MISSES_FOR_NIGHT: 4,       // wrong deer killed during the day before night is forced
  DEER_COUNT: 40,            // a big herd: harder to tell which one is wrong
  DEER_RESPAWN: 35,
  PLAYER_RESPAWN: 5,
  MAX_TRAPS: 3,              // active traps per player
  SHOT_COOLDOWN: 1.0,        // server-side min time between shots (client uses 1.4)
  BODY_DMG: 55,
  HEAD_DMG: 100,
  TRAP_PLAYER_DMG: 25,
  TRAP_PLAYER_ROOT: 3,
  SKIN_SPEED: 7.4,
  SKIN_FLEE_SPEED: 13,
  SKIN_DMG: 34,
  SKIN_ATTACK_CD: 1.3,
  SKIN_FLEE_TIME: 7,
  SKIN_STUN_TIME: 6,
  NEW_SKIN_DELAY: 8,
  SKIN_TRANSFORM: 5,         // seconds the skinwalker spends transforming at nightfall
  SKIN_TELEPORT_CD: 20,
  SPAWN_PROTECT: 8,          // the skinwalker ignores freshly respawned hunters this long
  // --- the skinwalker feeding on deer during the day
  HUNT_FIRST: 35,            // seconds after becoming the skinwalker before it first goes hunting
  HUNT_GAP_MIN: 40,          // pause between meals
  HUNT_GAP_MAX: 80,
  STALK_SPEED: 5.5,
  EAT_TIME: 7,
  LOOK_ANGLE: 0.95,          // radians from a hunter's view centre that count as "being watched"
  LOOK_RANGE: 170,
  // --- infection: survive a skinwalker wound for this many dawns and you turn
  INFECTION_DAYS: Number(process.env.INFECTION_DAYS) || 3,
  BEAST_DMG: 34,
  BEAST_CLAW_CD: 1.0,
  BEAST_CLAW_RANGE: 2.8,
  BEAST_STAGGER: 1.6,        // a bullet staggers a skinwalker player this long
  SHIFT_CD: 3,
  PROXY: 1000,               // entity id offset for players shown as deer / skinwalkers
  // --- health regeneration
  REGEN_DELAY: 8,            // seconds without damage before health starts coming back
  REGEN_RATE: 15,            // hp per second
  // --- cabin sieges
  LOCK_RANGE: 2.6,
  BASH_CD: 1.25,             // the skinwalker slams a door / window this often
  BASH_DMG: 8,
  BEAST_BASH_DMG: 12,        // a skinwalker *player* clawing at a barrier
  CLIMB_DOOR: 0.6,
  CLIMB_WINDOW: 1.3,
  // --- the match
  MATCH_RESET: Number(process.env.MATCH_RESET) || 15, // seconds between the end of a match and the next one
  DEBUG: !!process.env.SWI_DEBUG, // test hook: tells clients which deer is the skinwalker
};

const app = express();
app.use(express.static(path.join(__dirname, 'public')));
app.use('/shared', express.static(path.join(__dirname, 'shared')));
app.get('/health', (_req, res) => res.send('ok'));
const server = http.createServer(app);
const wss = new WebSocketServer({ server, maxPayload: 16 * 1024 });

const now = () => performance.now() / 1000;
const rnd = Math.random;
const r2 = (v) => Math.round(v * 100) / 100;
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const COLORS = [0x3d7bd9, 0xd94b3d, 0x3dba5a, 0xd9b23d, 0x9a4fd9, 0x3dc7d9, 0xd96fb4, 0x8fd93d, 0xe0e0e0, 0x6b4a2b];

// ------------------------------------------------------------------ state
const players = new Map();
let nextId = 1;
const deer = [];
const traps = new Map();
let nextTrapId = 1;

const cycle = { phase: 'day', endsAt: now() + CFG.DAY_SECONDS, misses: 0, round: 1, dayCount: 1 };
const match = { over: false, resetAt: 0, n: 1 };
const skin = {
  deerId: -1, mode: 'disguised', x: 0, y: 0, z: 0, rot: 0,
  stunUntil: 0, fleeUntil: 0, fleeFrom: null, attackCd: 0,
  pendingPickAt: 0, lastPos: null, teleportAt: 0, stuckT: 0, sidestepUntil: 0, sideDir: 1, growlAt: 0,
  bash: null, bashAt: 0, climb: null,
};

// ------------------------------------------------------------------ net helpers
function send(ws, msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function broadcast(msg, except) {
  const s = JSON.stringify(msg);
  for (const p of players.values()) if (p.ws !== except && p.ws.readyState === 1 && p.joined) p.ws.send(s);
}
function roster() {
  return [...players.values()].filter((p) => p.joined).map((p) => ({
    id: p.id, name: p.name, color: p.color, kills: p.kills, deerKills: p.deerKills,
    deaths: p.deaths, skinKills: p.skinKills, out: p.spectator ? 1 : 0,
  }));
}
function sendRoster() { broadcast({ t: 'roster', list: roster() }); }
function phaseInfo() {
  const info = { phase: cycle.phase, left: Math.max(0, cycle.endsAt - now()), misses: cycle.misses, need: CFG.MISSES_FOR_NIGHT, round: cycle.round };
  if (CFG.DEBUG) info.dbgSkin = skin.deerId;
  return info;
}

// ------------------------------------------------------------------ deer
function makeDeer(id) {
  const p = W.randomLandPoint(rnd, 2.5, 34);
  return {
    id, x: p.x, y: p.y, z: p.z, rot: rnd() * Math.PI * 2, alive: true, hidden: false, isSkin: false,
    state: 'graze', timer: 2 + rnd() * 5, tx: p.x, tz: p.z, speed: 0, fleeX: 0, fleeZ: 0,
    buck: rnd() < 0.45, respawnAt: 0, stareAt: 0, preyId: 0, nextHuntAt: now() + CFG.HUNT_FIRST,
  };
}
for (let i = 0; i < CFG.DEER_COUNT; i++) deer.push(makeDeer(i + 1));

function deerById(id) { return deer.find((d) => d.id === id); }

function pickSkin(announce) {
  const cands = deer.filter((d) => d.alive && !d.hidden);
  if (!cands.length) { skin.deerId = -1; skin.pendingPickAt = now() + 5; return; }
  for (const d of deer) d.isSkin = false;
  const d = cands[Math.floor(rnd() * cands.length)];
  d.isSkin = true;
  d.nextHuntAt = now() + CFG.HUNT_FIRST + rnd() * 20;
  skin.deerId = d.id;
  skin.mode = 'disguised';
  skin.pendingPickAt = 0;
  if (announce) broadcast({ t: 'newSkin' });
}
pickSkin(false);

const STATE_CODE = { graze: 0, walk: 1, flee: 2, stare: 3, idle: 4, stalk: 1, eat: 5 };

function setFlee(d, fromX, fromZ, time = 5) {
  d.state = 'flee'; d.timer = time + rnd() * 2; d.fleeX = fromX; d.fleeZ = fromZ;
}

function angleTo(fromX, fromZ, toX, toZ) { return Math.atan2(toX - fromX, toZ - fromZ); }
function turnToward(cur, target, maxStep) {
  let diff = ((target - cur + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  if (Math.abs(diff) < maxStep) return target;
  return cur + Math.sign(diff) * maxStep;
}

// Hunters the AI cares about: alive, joined, and (for most purposes) not a skinwalker themselves.
const isHunter = (p) => p.joined && p.alive && !p.isSkin;
const isHumanShaped = (p) => p.joined && p.alive && p.form === 'human';

function nearestPlayer(x, z, maxD = 1e9, filter = isHumanShaped) {
  let best = null, bd = maxD;
  for (const p of players.values()) {
    if (!filter(p)) continue;
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < bd) { bd = d; best = p; }
  }
  return [best, bd];
}

// Is any hunter looking at this spot right now (in view cone, in range, terrain not in the way)?
function observed(x, y, z) {
  for (const p of players.values()) {
    if (!p.joined || !p.alive || p.form === 'beast') continue;
    const ex = p.x, ey = p.y + 1.6, ez = p.z;
    const dx = x - ex, dy = y + 1.1 - ey, dz = z - ez;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > CFG.LOOK_RANGE) continue;
    if (dist < 4) return true; // right next to it: it can feel you there
    const cp = Math.cos(p.pitch);
    const fx = -Math.sin(p.yaw) * cp, fy = Math.sin(p.pitch), fz = -Math.cos(p.yaw) * cp;
    const dot = (fx * dx + fy * dy + fz * dz) / dist;
    if (Math.acos(Math.max(-1, Math.min(1, dot))) > CFG.LOOK_ANGLE) continue;
    let blocked = false;
    for (let i = 1; i < 10; i++) {
      const k = i / 10;
      if (W.height(ex + dx * k, ez + dz * k) > ey + dy * k + 0.2) { blocked = true; break; }
    }
    if (!blocked) return true;
  }
  return false;
}

function eatDeer(d, prey, t) {
  prey.alive = false;
  prey.respawnAt = t + CFG.DEER_RESPAWN;
  d.state = 'eat';
  d.timer = CFG.EAT_TIME;
  d.rot = angleTo(d.x, d.z, prey.x, prey.z);
  broadcast({ t: 'deerEaten', id: prey.id, x: r2(prey.x), y: r2(prey.y), z: r2(prey.z), rot: r2(prey.rot) });
}

function updateDeer(d, dt, t) {
  if (!d.alive) {
    if (t > d.respawnAt) {
      const nd = makeDeer(d.id);
      // keep away from players
      for (let k = 0; k < 10; k++) {
        const [, pd] = nearestPlayer(nd.x, nd.z);
        if (pd > 60) break;
        const p = W.randomLandPoint(rnd, 2.5, 34); nd.x = p.x; nd.z = p.z; nd.y = p.y;
      }
      Object.assign(d, nd);
      if (skin.deerId === -1 && skin.pendingPickAt && t > skin.pendingPickAt) pickSkin(true);
    }
    return;
  }
  if (d.hidden) return;

  const [np, nd] = nearestPlayer(d.x, d.z, 80);
  const busy = d.state === 'stalk' || d.state === 'eat';
  if (!d.isSkin) {
    if (np && d.state !== 'flee') {
      const scare = np.crouch ? 8 : np.moving ? 17 : 12;
      if (nd < scare) setFlee(d, np.x, np.z);
    }
  } else {
    // the impostor behaves *almost* like a deer: it never grazes, it stares at hunters,
    // and it bolts unnaturally fast if someone gets close.
    if (np && nd < 6 && d.state !== 'flee') setFlee(d, np.x, np.z, 3);
    else if (np && nd < 60 && !busy && d.state !== 'stare' && d.state !== 'flee' && rnd() < dt * 0.12) {
      d.state = 'stare'; d.timer = 3 + rnd() * 5; d.stareAt = np.id;
    }
    // when it gets hungry — and nobody is watching — it goes after a real deer
    if (cycle.phase === 'day' && !busy && d.state !== 'flee' && t > d.nextHuntAt) {
      let prey = null, pd = 90;
      for (const o of deer) {
        if (o === d || !o.alive || o.hidden || o.isSkin) continue;
        const dd = Math.hypot(o.x - d.x, o.z - d.z);
        if (dd < pd) { pd = dd; prey = o; }
      }
      if (prey && !observed(d.x, d.y, d.z)) { d.state = 'stalk'; d.preyId = prey.id; d.timer = 25; }
      else d.nextHuntAt = t + 5;
    }
  }

  d.timer -= dt;
  let speed = 0, want = d.rot;
  switch (d.state) {
    case 'graze':
    case 'idle':
      if (d.timer <= 0) {
        const a = rnd() * Math.PI * 2, r = 10 + rnd() * 30;
        d.tx = d.x + Math.cos(a) * r; d.tz = d.z + Math.sin(a) * r;
        d.state = 'walk'; d.timer = 6 + rnd() * 8;
      }
      break;
    case 'walk': {
      speed = d.isSkin ? 2.1 : 1.7;
      want = angleTo(d.x, d.z, d.tx, d.tz);
      if (Math.hypot(d.tx - d.x, d.tz - d.z) < 1.5 || d.timer <= 0) {
        d.state = d.isSkin ? (rnd() < 0.5 ? 'idle' : 'walk') : rnd() < 0.7 ? 'graze' : 'idle';
        d.timer = 3 + rnd() * 6;
        if (d.state === 'walk') { const a = rnd() * 6.28; d.tx = d.x + Math.cos(a) * 25; d.tz = d.z + Math.sin(a) * 25; }
      }
      break;
    }
    case 'flee':
      speed = d.isSkin ? 14 : 10.5;
      want = angleTo(d.fleeX, d.fleeZ, d.x, d.z);
      if (d.timer <= 0) { d.state = 'walk'; d.timer = 3; d.tx = d.x + Math.sin(d.rot) * 15; d.tz = d.z + Math.cos(d.rot) * 15; }
      break;
    case 'stalk': {
      const prey = deerById(d.preyId);
      if (!prey || !prey.alive || prey.hidden || d.timer <= 0) {
        d.state = 'walk'; d.timer = 5; d.nextHuntAt = t + 15 + rnd() * 15; break;
      }
      if (observed(d.x, d.y, d.z)) {
        // someone is looking — act natural
        d.state = 'walk'; d.timer = 4; d.tx = d.x + (rnd() - 0.5) * 30; d.tz = d.z + (rnd() - 0.5) * 30;
        d.nextHuntAt = t + 8 + rnd() * 10;
        break;
      }
      want = angleTo(d.x, d.z, prey.x, prey.z);
      speed = CFG.STALK_SPEED;
      if (Math.hypot(prey.x - d.x, prey.z - d.z) < 1.8) { eatDeer(d, prey, t); speed = 0; want = d.rot; }
      break;
    }
    case 'eat':
      if (observed(d.x, d.y, d.z) || d.timer <= 0) {
        d.state = 'walk'; d.timer = 6;
        d.tx = d.x + (rnd() - 0.5) * 40; d.tz = d.z + (rnd() - 0.5) * 40;
        d.nextHuntAt = t + CFG.HUNT_GAP_MIN + rnd() * (CFG.HUNT_GAP_MAX - CFG.HUNT_GAP_MIN);
      }
      break;
    case 'stare': {
      const p = players.get(d.stareAt);
      if (p && p.alive) want = angleTo(d.x, d.z, p.x, p.z);
      if (d.timer <= 0) { d.state = 'walk'; d.timer = 5; d.tx = d.x + (rnd() - 0.5) * 50; d.tz = d.z + (rnd() - 0.5) * 50; }
      break;
    }
  }
  d.rot = turnToward(d.rot, want, (speed > 5 ? 5 : 2.5) * dt);
  if (speed > 0) moveCreature(d, speed, dt, 0.45, 1.3);
  d.y = W.height(d.x, d.z);
}

// Moves a creature along its rot, sliding off obstacles and refusing to walk into the sea.
function moveCreature(c, speed, dt, radius, minH) {
  const steps = 2;
  for (let i = 0; i < steps; i++) {
    const nx = c.x + Math.sin(c.rot) * speed * dt / steps;
    const nz = c.z + Math.cos(c.rot) * speed * dt / steps;
    if (W.height(nx, nz) < minH) {
      c.rot += Math.PI * (0.6 + rnd() * 0.8);
      if (c.state === 'walk') { c.tx = c.x - (nx - c.x) * 30; c.tz = c.z - (nz - c.z) * 30; }
      return;
    }
    const [cx, cz] = W.collide(nx, nz, radius);
    c.x = cx; c.z = cz;
  }
}

function killDeer(d, p) {
  d.alive = false;
  d.respawnAt = now() + CFG.DEER_RESPAWN;
  p.deerKills++;
  let forced = false;
  if (cycle.phase === 'day') {
    cycle.misses++;
    if (cycle.misses >= CFG.MISSES_FOR_NIGHT) forced = true;
  }
  broadcast({ t: 'deerDown', id: d.id, by: p.name, byId: p.id, misses: cycle.misses, need: CFG.MISSES_FOR_NIGHT, x: r2(d.x), y: r2(d.y), z: r2(d.z), rot: r2(d.rot) });
  sendRoster();
  if (forced) startNight('misses');
}

// The original skinwalker is dead: the hunters win the match.
function skinSlain(d, p) {
  d.alive = false; d.isSkin = false;
  d.respawnAt = now() + CFG.DEER_RESPAWN;
  p.skinKills++;
  cycle.misses = 0;
  skin.deerId = -1;
  skin.pendingPickAt = 0;
  broadcast({ t: 'skinSlain', id: d.id, by: p.name, byId: p.id, x: r2(d.x), y: r2(d.y), z: r2(d.z), rot: r2(d.rot), round: cycle.round, final: true });
  sendRoster();
  endMatch(true, p);
}

function endMatch(huntersWin, hero) {
  if (match.over) return;
  match.over = true;
  match.resetAt = now() + CFG.MATCH_RESET;
  broadcast({ t: 'gameOver', win: huntersWin, by: hero ? hero.name : '', next: CFG.MATCH_RESET });
}

function resetMatch() {
  match.over = false;
  match.n++;
  for (const tr of traps.values()) broadcast({ t: 'trapRemove', id: tr.id });
  traps.clear();
  deer.length = 0;
  for (let i = 0; i < CFG.DEER_COUNT; i++) deer.push(makeDeer(i + 1));
  Object.assign(cycle, { phase: 'day', endsAt: now() + CFG.DAY_SECONDS, misses: 0, round: 1, dayCount: 1 });
  Object.assign(skin, { mode: 'disguised', bash: null, climb: null, stunUntil: 0, fleeUntil: 0 });
  pickSkin(false);
  W.resetBarriers();
  for (const p of players.values()) {
    if (!p.joined) continue;
    const s = spawnPoint();
    Object.assign(p, {
      x: s.x, y: s.y, z: s.z, hp: 100, alive: true, trappedUntil: 0, protectUntil: now() + CFG.SPAWN_PROTECT,
      form: 'human', stunUntil: 0, infected: false, isSkin: false, lastLife: false, spectator: false,
      kills: 0, deaths: 0, deerKills: 0, skinKills: 0, lastHurt: 0,
    });
    send(p.ws, { t: 'newMatch', spawn: s, bars: barView(), ...phaseInfo() });
  }
  sendRoster();
}

// skinwalkers win when nobody human is left to fight them
function checkHuntersLeft() {
  if (match.over) return;
  let joined = 0, hunters = 0;
  for (const p of players.values()) {
    if (!p.joined) continue;
    joined++;
    if (!p.spectator && !p.isSkin) hunters++;
  }
  if (joined && !hunters) endMatch(false, null);
}

// A hunter in deer form who turned out to be a skinwalker
function playerSkinSlain(v, p) {
  p.skinKills++;
  broadcast({ t: 'skinSlain', player: true, name: v.name, id: CFG.PROXY + v.id, by: p.name, byId: p.id, x: r2(v.x), y: r2(v.y), z: r2(v.z), rot: r2(v.yaw + Math.PI) });
  damagePlayer(v, 9999, p, 'slain');
}

function skinCount() {
  let n = skin.deerId !== -1 || (cycle.phase === 'night' && skin.mode !== 'disguised') ? 1 : 0;
  for (const p of players.values()) if (p.joined && p.isSkin) n++;
  return n;
}

function setForm(p, form) {
  if (p.form === form) return;
  p.form = form;
  send(p.ws, { t: 'form', form });
}

function turnPlayer(p) {
  p.isSkin = true;
  p.infected = false;
  p.hp = 100;
  p.form = 'human';
  send(p.ws, { t: 'turned' });
  broadcast({ t: 'newTurned', count: skinCount() });
  checkHuntersLeft();
}

// ------------------------------------------------------------------ day / night
function startNight(reason) {
  if (cycle.phase === 'night') return;
  if (skin.deerId === -1) pickSkin(false);
  const d = deerById(skin.deerId);
  cycle.phase = 'night';
  cycle.endsAt = now() + CFG.NIGHT_SECONDS;
  if (d && d.alive) {
    d.hidden = true;
    // a few seconds of grotesque transformation before it moves — a head start for the hunters
    Object.assign(skin, { x: d.x, y: d.y, z: d.z, rot: d.rot, mode: 'hunt', stunUntil: now() + CFG.SKIN_TRANSFORM, fleeUntil: 0, attackCd: now() + CFG.SKIN_TRANSFORM + 1, stuckT: 0 });
  } else {
    const p = W.randomLandPoint(rnd);
    Object.assign(skin, { x: p.x, y: p.y, z: p.z, rot: 0, mode: 'hunt', stunUntil: now() + CFG.SKIN_TRANSFORM, fleeUntil: 0, attackCd: now() + CFG.SKIN_TRANSFORM + 1 });
  }
  broadcast({ t: 'night', reason, x: r2(skin.x), y: r2(skin.y), z: r2(skin.z), deerId: d ? d.id : -1, ...phaseInfo() });
  // infected hunters who already turned become beasts too
  for (const p of players.values()) {
    if (!p.joined || !p.isSkin) continue;
    p.stunUntil = now() + CFG.SKIN_TRANSFORM;
    p.hp = 100;
    setForm(p, 'beast');
    send(p.ws, { t: 'stunned', dur: CFG.SKIN_TRANSFORM });
  }
}

function startDay() {
  cycle.phase = 'day';
  cycle.endsAt = now() + CFG.DAY_SECONDS;
  cycle.misses = 0;
  const d = deerById(skin.deerId);
  if (d) {
    let x = skin.x, z = skin.z;
    if (W.height(x, z) < 2 || W.isInsideCabin(x, z)) { const p = W.randomLandPoint(rnd, 2.5, 34); x = p.x; z = p.z; }
    Object.assign(d, { x, z, y: W.height(x, z), hidden: false, alive: true, state: 'walk', timer: 4, tx: x + 20, tz: z });
  }
  skin.mode = 'disguised';
  skin.bash = null; skin.climb = null;
  cycle.dayCount++;
  // the island mends itself by daylight
  for (const list of W.BARRIERS) for (const [i, b] of list.entries()) {
    if (b.hp <= 0) b.locked = false;
    b.hp = W.OPENINGS[i].max;
  }
  broadcast({ t: 'bars', list: barView() });
  broadcast({ t: 'day', ...phaseInfo() });
  for (const p of players.values()) {
    if (!p.joined) continue;
    if (p.isSkin) { p.stunUntil = 0; if (p.alive) setForm(p, 'human'); continue; }
    if (p.infected && p.alive) {
      const left = CFG.INFECTION_DAYS - (cycle.dayCount - p.infectedDay);
      if (left <= 0) turnPlayer(p);
      else send(p.ws, { t: 'infected', days: left });
    }
  }
}

// ------------------------------------------------------------------ cabin sieges
function barView() {
  const out = [];
  W.BARRIERS.forEach((list, ci) => list.forEach((b, oi) => out.push([ci, oi, Math.round(b.hp), b.locked ? 1 : 0])));
  return out;
}

function damageBarrier(ci, oi, dmg, sid) {
  const b = W.BARRIERS[ci][oi];
  if (b.hp <= 0) return;
  b.hp = Math.max(0, b.hp - dmg);
  broadcast({ t: 'bash', c: ci, o: oi, hp: Math.round(b.hp), sid });
}

// does the segment a->b (cabin-local) cross the box |x|<hx, |z|<hz ?  (Liang–Barsky)
function segHitsBox(ax, az, bx, bz, hx, hz) {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dz = bz - az;
  for (const [p, q] of [[-dx, ax + hx], [dx, hx - ax], [-dz, az + hz], [dz, hz - az]]) {
    if (Math.abs(p) < 1e-9) { if (q < 0) return false; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
    else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return t0 < t1;
}
const BX = W.CABIN_W / 2 + 0.3, BZ = W.CABIN_D / 2 + 0.3;     // the cabin footprint
const KX = W.CABIN_W / 2 + 2.4, KZ = W.CABIN_D / 2 + 2.4;     // corners to walk around it
// steer toward (tx,tz) without walking face-first into a cabin: go via its corners
function routeAround(x, z, tx, tz) {
  for (const c of W.CABINS) {
    const [ax, az] = W.toLocal(c, x, z), [bx, bz] = W.toLocal(c, tx, tz);
    if (Math.abs(ax) < BX && Math.abs(az) < BZ) continue;
    if (!segHitsBox(ax, az, bx, bz, BX, BZ)) continue;
    let best = null, bd = Infinity;
    for (const [cx, cz] of [[KX, KZ], [-KX, KZ], [KX, -KZ], [-KX, -KZ]]) {
      if (Math.hypot(cx - ax, cz - az) < 1 || segHitsBox(ax, az, cx, cz, BX, BZ)) continue;
      const d = Math.hypot(cx - ax, cz - az) + Math.hypot(bx - cx, bz - cz);
      if (d < bd) { bd = d; best = [cx, cz]; }
    }
    if (best) return W.cabinToWorld(c, best[0], best[1]);
  }
  return [tx, tz];
}

// The skinwalker and its prey are on opposite sides of a cabin wall: pick a way through.
// Open doors and smashed windows are cheap; intact barriers cost time to break.
function siegeStep(tx, tz) {
  const sc = W.cabinAt(skin.x, skin.z), tc = W.cabinAt(tx, tz);
  if (sc === tc) return null;
  const ci = sc >= 0 ? sc : tc, leaving = sc >= 0;
  let best = null, bd = Infinity;
  for (const o of W.OPENINGS) {
    const info = W.openingInfo(ci, o.i);
    const fx = leaving ? info.ix : info.ox, fz = leaving ? info.iz : info.oz;
    const ex = leaving ? info.ox : info.ix, ez = leaving ? info.oz : info.iz;
    const open = W.passable(ci, o.i, true);
    let cost = Math.hypot(fx - skin.x, fz - skin.z) * 1.3 + Math.hypot(tx - ex, tz - ez);
    if (!open) cost += 8 + W.BARRIERS[ci][o.i].hp * 0.3;
    if (skin.bash && skin.bash.c === ci && skin.bash.o === o.i) cost -= 15; // keep at it
    if (cost < bd) { bd = cost; best = { c: ci, o: o.i, fx, fz, ex, ez, open, kind: o.kind }; }
  }
  return best;
}

function updateSkin(dt, t) {
  if (cycle.phase !== 'night' || skin.mode === 'disguised' || match.over) return;

  // climbing through a doorway / window: finish the move no matter what
  if (skin.climb) {
    const k = Math.min(1, (t - skin.climb.t0) / skin.climb.dur);
    skin.x = skin.climb.fx + (skin.climb.ex - skin.climb.fx) * k;
    skin.z = skin.climb.fz + (skin.climb.ez - skin.climb.fz) * k;
    skin.y = W.height(skin.x, skin.z);
    skin.mode = 'climb';
    if (k >= 1) skin.climb = null;
    return;
  }

  // bear traps stun it
  for (const tr of traps.values()) {
    if (!tr.armed) continue;
    if (Math.hypot(tr.x - skin.x, tr.z - skin.z) < 1.6) {
      tr.armed = false; tr.sprungAt = t;
      skin.stunUntil = t + CFG.SKIN_STUN_TIME;
      skin.fleeUntil = 0;
      skin.bash = null;
      const owner = players.get(tr.owner);
      broadcast({ t: 'trapSnap', id: tr.id, who: 'skin', by: owner ? owner.name : '?' });
      break;
    }
  }

  if (t < skin.stunUntil) { skin.mode = 'stunned'; return; }

  let speed = 0, want = skin.rot, gx = null, gz = null;
  let target = null, td = Infinity;
  if (t < skin.fleeUntil && skin.fleeFrom) {
    skin.mode = 'flee';
    skin.bash = null;
    speed = CFG.SKIN_FLEE_SPEED;
    const a = angleTo(skin.fleeFrom.x, skin.fleeFrom.z, skin.x, skin.z);
    gx = skin.x + Math.sin(a) * 40; gz = skin.z + Math.cos(a) * 40;
  } else {
    skin.mode = 'hunt';
    [target, td] = nearestPlayer(skin.x, skin.z, 1e9, (p) => isHunter(p) && t >= p.protectUntil);
    if (!target) {
      speed = 1.5;
      want = skin.rot + (rnd() - 0.5) * 0.4;
      skin.bash = null;
    } else {
      if (td > 90 && t > skin.teleportAt) {
        skin.teleportAt = t + CFG.SKIN_TELEPORT_CD;
        // it doesn't walk the long way. it just... arrives. somewhere behind you.
        const behind = target.yaw + (rnd() - 0.5) * 1.6;
        for (let k = 0; k < 12; k++) {
          const r = 32 + rnd() * 14;
          const x = target.x + Math.sin(behind) * r, z = target.z + Math.cos(behind) * r;
          if (W.height(x, z) > 1.5 && !W.isInsideCabin(x, z) && W.cabinAt(x, z, 3) < 0) { skin.x = x; skin.z = z; break; }
        }
        td = Math.hypot(target.x - skin.x, target.z - skin.z);
      }
      gx = target.x; gz = target.z;
      speed = td < 25 ? CFG.SKIN_SPEED : CFG.SKIN_SPEED * 1.25;
      const sameRoom = W.cabinAt(skin.x, skin.z) === W.cabinAt(target.x, target.z);
      if (sameRoom && td < 2.6 && Math.abs(target.y - skin.y) < 2.6 && t > skin.attackCd) {
        skin.attackCd = t + CFG.SKIN_ATTACK_CD;
        broadcast({ t: 'skinAttack', id: target.id });
        damagePlayer(target, CFG.SKIN_DMG, null, 'skinwalker');
      }
      if (sameRoom && td < 2.0) speed = 0;
      if (t > skin.growlAt && td < 45) { skin.growlAt = t + 4 + rnd() * 5; broadcast({ t: 'growl' }); }
    }
  }

  // walls in the way? find a door or window — and break it if it has to
  if (gx !== null) {
    const step = siegeStep(gx, gz);
    if (!step) skin.bash = null;
    else {
      const dd = Math.hypot(step.fx - skin.x, step.fz - skin.z);
      if (dd < 0.9) {
        skin.rot = angleTo(skin.x, skin.z, step.ex, step.ez);
        if (step.open) {
          skin.climb = { fx: skin.x, fz: skin.z, ex: step.ex, ez: step.ez, t0: t, dur: step.kind === 'door' ? CFG.CLIMB_DOOR : CFG.CLIMB_WINDOW };
          skin.bash = null;
          broadcast({ t: 'climb', sid: 0, c: step.c, o: step.o });
          return;
        }
        if (!skin.bash || skin.bash.c !== step.c || skin.bash.o !== step.o) {
          skin.bash = { c: step.c, o: step.o };
          skin.bashAt = t + 0.7; // wind up
          broadcast({ t: 'growl' });
        }
        skin.mode = 'bash';
        if (t > skin.bashAt) {
          skin.bashAt = t + CFG.BASH_CD * (0.75 + rnd() * 0.5);
          damageBarrier(step.c, step.o, CFG.BASH_DMG * (0.7 + rnd() * 0.6), 0);
        }
        skin.y = W.height(skin.x, skin.z);
        return;
      }
      skin.bash = null;
      gx = step.fx; gz = step.fz;
      if (dd < 3) speed = Math.min(speed, 2 + dd * 2);
    }
    if (W.cabinAt(skin.x, skin.z) < 0) [gx, gz] = routeAround(skin.x, skin.z, gx, gz);
    want = angleTo(skin.x, skin.z, gx, gz);
    if (t < skin.sidestepUntil) want += skin.sideDir * 1.2;
  }

  skin.rot = turnToward(skin.rot, want, 7 * dt);
  const ox = skin.x, oz = skin.z;
  if (speed > 0) {
    const steps = 3;
    for (let i = 0; i < steps; i++) {
      const nx = skin.x + Math.sin(skin.rot) * speed * dt / steps;
      const nz = skin.z + Math.cos(skin.rot) * speed * dt / steps;
      if (W.height(nx, nz) < 0.3) { skin.rot += 1.5; break; }
      const [cx, cz] = W.collide(nx, nz, 0.5, true);
      skin.x = cx; skin.z = cz;
    }
    // stuck detection -> sidestep around obstacles
    const moved = Math.hypot(skin.x - ox, skin.z - oz);
    if (moved < speed * dt * 0.3) skin.stuckT += dt; else skin.stuckT = Math.max(0, skin.stuckT - dt);
    if (skin.stuckT > 0.6) { skin.stuckT = 0; skin.sidestepUntil = t + 1.0 + rnd(); skin.sideDir = rnd() < 0.5 ? -1 : 1; }
  }
  skin.y = W.height(skin.x, skin.z);
}

// ------------------------------------------------------------------ players
function spawnPoint() {
  const s = W.SPAWNS[Math.floor(rnd() * W.SPAWNS.length)];
  return { x: s.x + (rnd() - 0.5) * 2, y: s.y, z: s.z + (rnd() - 0.5) * 2, yaw: s.yaw };
}

function damagePlayer(v, dmg, attacker, cause) {
  if (!v.alive || match.over) return;
  v.hp -= dmg;
  v.lastHurt = now();
  send(v.ws, { t: 'hurt', hp: Math.max(0, v.hp), cause, from: attacker ? [r2(attacker.x), r2(attacker.y), r2(attacker.z)] : null });
  if (v.hp <= 0) {
    v.alive = false;
    v.deaths++;
    v.respawnAt = now() + CFG.PLAYER_RESPAWN;
    if (attacker && attacker !== v) attacker.kills++;
    // a hunter who already came back from being a skinwalker gets no further chances
    const final = v.lastLife;
    if (final) { v.spectator = true; v.respawnAt = Infinity; }
    // a skinwalker player's identity is never revealed by the kill feed
    const anon = cause === 'skinwalker';
    broadcast({
      t: 'kill', killer: anon ? 'A Skinwalker' : attacker ? attacker.name : '', killerId: anon || !attacker ? 0 : attacker.id,
      victim: v.name, victimId: v.id, cause, respawn: final ? -1 : CFG.PLAYER_RESPAWN, final,
    });
    // death ends the curse
    if (v.infected) { v.infected = false; send(v.ws, { t: 'cured' }); }
    if (v.isSkin) {
      v.isSkin = false;
      v.form = 'human';
      v.lastLife = true; // back as a hunter — but only once
      send(v.ws, { t: 'cured', wasSkin: true, lastLife: !final });
    }
    sendRoster();
    checkHuntersLeft();
  } else if (cause === 'skinwalker' && !v.isSkin && !v.infected) {
    v.infected = true;
    v.infectedDay = cycle.dayCount;
    send(v.ws, { t: 'infected', days: CFG.INFECTION_DAYS, fresh: true });
  }
}

function handleShoot(p, m) {
  const t = now();
  if (!p.alive || p.form !== 'human' || match.over || t - p.lastShot < CFG.SHOT_COOLDOWN) return;
  p.lastShot = t;
  const o = Array.isArray(m.o) ? m.o.map(Number) : [p.x, p.y + 1.6, p.z];
  const e = Array.isArray(m.e) ? m.e.map(Number) : o;
  if (![...o, ...e].every(Number.isFinite)) return;
  broadcast({ t: 'shot', id: p.id, o: o.map(r2), e: e.map(r2) }, p.ws);

  // gunshots spook nearby (real) deer
  for (const d of deer) {
    if (!d.alive || d.hidden || d.isSkin) continue;
    const dShooter = Math.hypot(d.x - p.x, d.z - p.z), dImpact = Math.hypot(d.x - e[0], d.z - e[2]);
    if (dShooter < 35 || dImpact < 30) setFlee(d, p.x, p.z, 4);
  }

  const hit = m.hit;
  if (!hit || typeof hit !== 'object') return;
  const range = Math.hypot(e[0] - o[0], e[1] - o[1], e[2] - o[2]);
  if (range > 900) return;
  if (hit.type === 'player') {
    const v = players.get(hit.id);
    if (!v || !v.alive || v === p || v.form !== 'human') return;
    if (Math.hypot(v.x - e[0], v.z - e[2]) > 4) return; // loose sanity check
    const head = !!hit.head;
    send(p.ws, { t: 'hitConfirm', head, kind: 'player' });
    damagePlayer(v, head ? CFG.HEAD_DMG : CFG.BODY_DMG, p, head ? 'headshot' : 'rifle');
  } else if (hit.type === 'deer' && hit.id >= CFG.PROXY) {
    const v = players.get(hit.id - CFG.PROXY);
    if (!v || !v.alive || v.form !== 'deer' || v === p) return;
    if (Math.hypot(v.x - e[0], v.z - e[2]) > 5) return;
    send(p.ws, { t: 'hitConfirm', head: false, kind: 'deer' });
    playerSkinSlain(v, p);
  } else if (hit.type === 'deer') {
    const d = deerById(hit.id);
    if (!d || !d.alive || d.hidden) return;
    if (Math.hypot(d.x - e[0], d.z - e[2]) > 5) return;
    send(p.ws, { t: 'hitConfirm', head: false, kind: 'deer' });
    if (d.isSkin) skinSlain(d, p);
    else killDeer(d, p);
  } else if (hit.type === 'skin' && hit.sid >= CFG.PROXY) {
    const v = players.get(hit.sid - CFG.PROXY);
    if (!v || !v.alive || v.form !== 'beast') return;
    if (Math.hypot(v.x - e[0], v.z - e[2]) > 5) return;
    send(p.ws, { t: 'hitConfirm', head: false, kind: 'skin' });
    v.stunUntil = Math.max(v.stunUntil, t + CFG.BEAST_STAGGER);
    send(v.ws, { t: 'stunned', dur: v.stunUntil - t, shot: true });
    broadcast({ t: 'skinShot', by: p.name, x: r2(v.x), y: r2(v.y), z: r2(v.z) });
  } else if (hit.type === 'skin') {
    if (cycle.phase !== 'night' || skin.mode === 'disguised') return;
    if (Math.hypot(skin.x - e[0], skin.z - e[2]) > 5) return;
    send(p.ws, { t: 'hitConfirm', head: false, kind: 'skin' });
    if (t >= skin.stunUntil) {
      skin.fleeUntil = t + CFG.SKIN_FLEE_TIME;
      skin.fleeFrom = { x: p.x, z: p.z };
    } else {
      skin.fleeUntil = skin.stunUntil + CFG.SKIN_FLEE_TIME * 0.6;
      skin.fleeFrom = { x: p.x, z: p.z };
    }
    broadcast({ t: 'skinShot', by: p.name, x: r2(skin.x), y: r2(skin.y), z: r2(skin.z) });
  }
}

function handleClaw(p) {
  const t = now();
  if (!p.alive || p.form !== 'beast' || match.over || t < p.stunUntil || t - p.lastClaw < CFG.BEAST_CLAW_CD) return;
  p.lastClaw = t;
  broadcast({ t: 'skinAttack', sid: CFG.PROXY + p.id, x: r2(p.x), y: r2(p.y), z: r2(p.z) });
  const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
  let best = null, bd = CFG.BEAST_CLAW_RANGE;
  for (const v of players.values()) {
    if (v === p || !isHunter(v)) continue;
    const dx = v.x - p.x, dz = v.z - p.z, d = Math.hypot(dx, dz);
    if (d > bd || Math.abs(v.y - p.y) > 2.6) continue;
    if (d > 0.8 && (dx * fx + dz * fz) / d < 0.35) continue;
    best = v; bd = d;
  }
  if (best) {
    send(p.ws, { t: 'hitConfirm', head: false, kind: 'player' });
    damagePlayer(best, CFG.BEAST_DMG, p, 'skinwalker');
    return;
  }
  // nobody in reach: tear at the nearest door / window instead
  let bar = null, bb = 3.0;
  for (const c of W.CABINS) {
    if (Math.hypot(c.x - p.x, c.z - p.z) > 20) continue;
    for (const o of W.OPENINGS) {
      if (W.passable(c.i, o.i, true)) continue;
      const info = W.openingInfo(c.i, o.i, 0);
      const dx = info.x - p.x, dz = info.z - p.z, d = Math.hypot(dx, dz);
      if (d < bb && (d < 1 || (dx * fx + dz * fz) / d > 0.3)) { bb = d; bar = [c.i, o.i]; }
    }
  }
  if (bar) damageBarrier(bar[0], bar[1], CFG.BEAST_BASH_DMG, CFG.PROXY + p.id);
}

function handleLock(p, m) {
  const ci = m.c | 0, oi = m.o | 0, o = W.OPENINGS[oi];
  if (!p.alive || p.form !== 'human' || !o || o.kind !== 'door' || !W.BARRIERS[ci]) return;
  const b = W.BARRIERS[ci][oi];
  if (b.hp <= 0) return;
  const info = W.openingInfo(ci, oi, 0);
  if (Math.hypot(p.x - info.x, p.z - info.z) > CFG.LOCK_RANGE) return;
  b.locked = !b.locked;
  broadcast({ t: 'bar', c: ci, o: oi, hp: Math.round(b.hp), lk: b.locked ? 1 : 0, by: p.id });
}

function handleShift(p) {
  const t = now();
  if (!p.alive || !p.isSkin || cycle.phase !== 'day' || t - p.lastShift < CFG.SHIFT_CD) return;
  p.lastShift = t;
  setForm(p, p.form === 'deer' ? 'human' : 'deer');
}

function handleTrap(p, m) {
  if (!p.alive || p.form !== 'human' || !Array.isArray(m.p)) return;
  const [x, , z] = m.p.map(Number);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return;
  if (Math.hypot(x - p.x, z - p.z) > 4) return;
  if (W.height(x, z) < 0.3) return;
  const mine = [...traps.values()].filter((tr) => tr.owner === p.id).sort((a, b) => a.id - b.id);
  while (mine.length >= CFG.MAX_TRAPS) {
    const old = mine.shift();
    traps.delete(old.id);
    broadcast({ t: 'trapRemove', id: old.id });
  }
  const tr = { id: nextTrapId++, owner: p.id, x, z, y: W.height(x, z), armed: true, sprungAt: 0, placedAt: now() };
  traps.set(tr.id, tr);
  broadcast({ t: 'trapAdd', trap: trapView(tr) });
}
const trapView = (tr) => ({ id: tr.id, owner: tr.owner, x: r2(tr.x), y: r2(tr.y), z: r2(tr.z), armed: tr.armed });

function checkPlayerTraps(t) {
  for (const p of players.values()) {
    if (!p.alive || !p.joined) continue;
    for (const tr of traps.values()) {
      if (!tr.armed || tr.owner === p.id || t - tr.placedAt < 1.5) continue;
      if (Math.hypot(tr.x - p.x, tr.z - p.z) < (p.form === 'beast' ? 1.3 : 0.75) && Math.abs(tr.y - p.y) < 1.2) {
        tr.armed = false; tr.sprungAt = t;
        const owner = players.get(tr.owner);
        if (p.form === 'beast') {
          // a trapped skinwalker player is stunned, not hurt
          p.stunUntil = Math.max(p.stunUntil, t + CFG.SKIN_STUN_TIME);
          broadcast({ t: 'trapSnap', id: tr.id, who: 'skin', by: owner ? owner.name : '?' });
          send(p.ws, { t: 'stunned', dur: CFG.SKIN_STUN_TIME, trap: true });
          continue;
        }
        broadcast({ t: 'trapSnap', id: tr.id, who: 'player', victim: p.name, by: owner ? owner.name : '?' });
        p.trappedUntil = t + CFG.TRAP_PLAYER_ROOT;
        send(p.ws, { t: 'trapped', dur: CFG.TRAP_PLAYER_ROOT });
        damagePlayer(p, CFG.TRAP_PLAYER_DMG, owner && owner !== p ? owner : null, 'beartrap');
      }
    }
  }
  for (const tr of traps.values()) {
    if (!tr.armed && t - tr.sprungAt > 5) { traps.delete(tr.id); broadcast({ t: 'trapRemove', id: tr.id }); }
  }
}

// ------------------------------------------------------------------ connections
wss.on('connection', (ws) => {
  const id = nextId++;
  const sp = spawnPoint();
  const p = {
    id, ws, joined: false, name: 'Hunter' + id, color: COLORS[id % COLORS.length],
    x: sp.x, y: sp.y, z: sp.z, yaw: sp.yaw, pitch: 0, crouch: false, flash: false, scoped: false, moving: false,
    hp: 100, alive: false, respawnAt: 0, lastShot: 0, trappedUntil: 0, protectUntil: 0,
    kills: 0, deaths: 0, deerKills: 0, skinKills: 0, lastChat: 0,
    infected: false, infectedDay: 0, isSkin: false, form: 'human', stunUntil: 0, lastClaw: 0, lastShift: 0,
    speed: 0, lastSt: now(), lastHurt: 0, hpSent: 0, lastLife: false, spectator: false,
  };
  players.set(id, p);
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'join' && !p.joined) {
      p.name = String(m.name || '').replace(/[^\w \-\.]/g, '').trim().slice(0, 16) || 'Hunter' + id;
      p.joined = true; p.alive = true; p.hp = 100;
      send(ws, {
        t: 'welcome', id, color: p.color, spawn: sp, cfg: { maxTraps: CFG.MAX_TRAPS, misses: CFG.MISSES_FOR_NIGHT },
        traps: [...traps.values()].map(trapView), bars: barView(), ...phaseInfo(),
      });
      sendRoster();
      broadcast({ t: 'chat', sys: true, text: `${p.name} washed up on the island.` });
      return;
    }
    if (!p.joined) return;
    switch (m.t) {
      case 'st': {
        if (!p.alive || !Array.isArray(m.p)) break;
        const [x, y, z] = m.p.map(Number);
        if (![x, y, z].every(Number.isFinite)) break;
        const moved = Math.hypot(x - p.x, z - p.z), tn = now();
        p.moving = moved > 0.05;
        p.speed = p.speed * 0.6 + (moved / Math.max(0.02, tn - p.lastSt)) * 0.4;
        p.lastSt = tn;
        p.x = x; p.y = y; p.z = z;
        p.yaw = Number(m.yw) || 0; p.pitch = Number(m.pt) || 0;
        const f = m.f | 0;
        p.crouch = !!(f & 2); p.flash = !!(f & 4); p.scoped = !!(f & 8);
        break;
      }
      case 'shoot': handleShoot(p, m); break;
      case 'trap': handleTrap(p, m); break;
      case 'claw': handleClaw(p); break;
      case 'shift': handleShift(p); break;
      case 'lock': handleLock(p, m); break;
      case 'chat': {
        const text = String(m.text || '').slice(0, 140).trim();
        if (text && now() - p.lastChat > 0.5) { p.lastChat = now(); broadcast({ t: 'chat', name: p.name, color: p.color, text }); }
        break;
      }
    }
  });

  ws.on('close', () => {
    players.delete(id);
    for (const tr of [...traps.values()]) if (tr.owner === id) { traps.delete(tr.id); broadcast({ t: 'trapRemove', id: tr.id }); }
    if (p.joined) { broadcast({ t: 'chat', sys: true, text: `${p.name} vanished.` }); sendRoster(); checkHuntersLeft(); }
  });
});

// heartbeat: drop dead sockets
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false; ws.ping();
  }
}, 30000);

// ------------------------------------------------------------------ main loop
const TICK = 1 / 20;
let last = now();
setInterval(() => {
  const t = now();
  const dt = Math.min(0.1, t - last);
  last = t;

  if (match.over) { if (t > match.resetAt) resetMatch(); }
  else if (t > cycle.endsAt) { if (cycle.phase === 'day') startNight('time'); else startDay(); }
  if (skin.deerId === -1 && skin.pendingPickAt && t > skin.pendingPickAt && cycle.phase === 'day') pickSkin(true);

  for (const p of players.values()) {
    if (p.joined && p.alive && p.hp < 100 && t - p.lastHurt > CFG.REGEN_DELAY) {
      // wounds close up if you can stay out of trouble for a while
      p.hp = Math.min(100, p.hp + CFG.REGEN_RATE * dt);
      if (t - p.hpSent > 0.25 || p.hp >= 100) { p.hpSent = t; send(p.ws, { t: 'hp', hp: Math.round(p.hp) }); }
    }
    if (p.joined && !p.alive && !p.spectator && t > p.respawnAt) {
      const s = spawnPoint();
      Object.assign(p, { x: s.x, y: s.y, z: s.z, hp: 100, alive: true, trappedUntil: 0, protectUntil: t + CFG.SPAWN_PROTECT, form: 'human', stunUntil: 0 });
      send(p.ws, { t: 'respawn', spawn: s });
    }
  }
  for (const d of deer) updateDeer(d, dt, t);
  updateSkin(dt, t);
  checkPlayerTraps(t);

  if (!players.size) return;
  const P = [], D = [], S = [];
  for (const p of players.values()) {
    if (!p.joined || p.spectator) continue;
    if (p.alive && p.form === 'deer') {
      // indistinguishable from a real deer — except it's a person
      const st = p.speed > 6 ? 2 : p.speed > 0.4 ? 1 : p.crouch ? 0 : 4;
      D.push([CFG.PROXY + p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.yaw + Math.PI), st, p.id % 2]);
      continue;
    }
    if (p.alive && p.form === 'beast') {
      S.push([CFG.PROXY + p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.yaw + Math.PI), t < p.stunUntil ? 2 : 0]);
      continue;
    }
    const flags = (p.alive ? 1 : 0) | (p.crouch ? 2 : 0) | (p.flash ? 4 : 0) | (p.scoped ? 8 : 0) | (t < p.trappedUntil ? 16 : 0);
    P.push([p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.yaw), r2(p.pitch), flags]);
  }
  for (const d of deer) if (d.alive && !d.hidden) D.push([d.id, r2(d.x), r2(d.y), r2(d.z), r2(d.rot), STATE_CODE[d.state] ?? 0, d.buck ? 1 : 0]);
  const SM = { hunt: 0, flee: 1, stunned: 2, bash: 3, climb: 4 };
  if (cycle.phase === 'night' && skin.mode !== 'disguised') S.push([0, r2(skin.x), r2(skin.y), r2(skin.z), r2(skin.rot), SM[skin.mode] ?? 0]);
  broadcast({ t: 's', ph: cycle.phase === 'day' ? 0 : 1, tl: Math.ceil(cycle.endsAt - t), m: cycle.misses, k: skinCount(), P, D, S });
}, TICK * 1000);

server.listen(PORT, () => console.log(`Skinwalker Island running on http://localhost:${PORT}`));
