// Skinwalker Island — authoritative game server (Express static files + WebSocket game loop)
import express from 'express';
import http from 'http';
import path from 'path';
import { randomBytes } from 'crypto';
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
  DEER_COUNT: 80,            // a big herd: harder to tell which one is wrong
  DEER_RESPAWN: 35,
  PLAYER_RESPAWN: 5,
  RECONNECT_GRACE: 45,
  MAX_TRAPS: 3,              // active traps per player
  SHOT_COOLDOWN: 1.0,        // server-side min time between shots (client uses 1.4)
  BODY_DMG: 55,
  HEAD_DMG: 100,
  TRAP_PLAYER_DMG: 25,
  TRAP_PLAYER_ROOT: 3,
  SKIN_SPEED: 8.6,           // a little faster than a hunter can run
  SKIN_REACH: 3.1,           // how close it has to get to claw at someone (its head alone is 2 m ahead of its feet)
  SKIN_FLEE_SPEED: 13,
  SKIN_DMG: 34,
  // --- wardrobes: a hunter it did not see getting in is not found. It searches, gives up and goes away
  SEARCH_TIME: 14,           // how long it hunts through the cabin for someone it lost
  LEAVE_TIME: 25,            // then it walks away from that cabin for this long
  RIP_TIME: 1.1,             // tearing the doors off a wardrobe it saw you get into
  // --- how it fights: three swipes, then it backs off and circles; from further out it leaps
  CLAW_WINDUP: 0.3,          // the arm goes up: get out of reach before it comes down
  CLAW_ARC: 1.05,            // radians either side of where it faces
  CLAW_AGAIN: 0.3,
  CLAW_COMBO: 3,
  CLAW_REST: 0.9,
  LUNGE_MIN: 4.6, LUNGE_MAX: 15,
  LUNGE_WINDUP: 0.5,         // crouched and snarling. it leaps at where you are when this ends
  LUNGE_SPEED: 23,
  LUNGE_HIT: 2.1,
  LUNGE_RECOVER: 0.75,       // a missed leap leaves it sprawling
  LUNGE_CD: 3,
  SKIN_ACCEL: 17, SKIN_BRAKE: 26,
  SKIN_GALLOP: 8.4,          // faster than this it runs on all fours
  SKIN_FLEE_TIME: 4.5,
  SKIN_STUN_TIME: 5,
  NEW_SKIN_DELAY: 8,
  SKIN_TRANSFORM: 5,         // seconds the skinwalker spends transforming at nightfall
  SKIN_TELEPORT_CD: 12,
  SPAWN_PROTECT: 8,          // the skinwalker ignores freshly respawned hunters this long
  // --- the skinwalker feeding on deer during the day: it bites and drinks, the deer lives,
  // and after one night a bitten deer is a skinwalker too
  HUNT_FIRST: Number(process.env.HUNT_FIRST) || 35, // seconds after becoming the skinwalker before it first goes hunting
  BITES_PER_DAY: 1,          // deer each skinwalker infects per day
  MAX_WALKERS: 5,            // the infection stops spreading at this many (bitten deer included)
  STALK_SPEED: 5.5,
  BITE_TIME: 6,              // how long it stays latched on, if nobody looks
  LOOK_ANGLE: 0.95,          // radians from a hunter's view centre that count as "being watched"
  LOOK_RANGE: 170,
  // --- infection: survive a skinwalker wound for this many dawns and you turn
  INFECTION_DAYS: Number(process.env.INFECTION_DAYS) || 3,
  BEAST_DMG: 34,
  BEAST_CLAW_CD: 1.0,
  BEAST_CLAW_RANGE: 3.1,
  BEAST_STAGGER: 1.6,        // a bullet staggers a skinwalker player this long
  SHIFT_CD: 3,
  PROXY: 1000,               // entity id offset for players shown as deer / skinwalkers
  // --- health regeneration
  REGEN_DELAY: 8,            // seconds without damage before health starts coming back
  REGEN_RATE: 15,            // hp per second
  // --- cabin sieges
  LOCK_RANGE: 2.6,
  BASH_CD: 0.95,             // the skinwalker slams a door / window this often
  BASH_DMG: 10,
  BEAST_BASH_DMG: 12,        // a skinwalker *player* clawing at a barrier
  CLIMB_DOOR: 0.6,
  CLIMB_WINDOW: 1.3,
  CLIMB_CHIMNEY: 5,          // up the wall, over the top and down the flue
  CHIMNEY_AFTER: 13,         // seconds at a cabin that won't give way before it tries the chimney…
  CHIMNEY_WATCHED: 7,       // …or this long if hunters are watching the way in it picked
  CLIMB_WALL: 1.5,           // up the outside of a cabin to a window of the upper storey
  PEEK_TIME: 2.6,            // its face against the glass, looking for you
  PEEKS: 3,                  // windows it looks through before it just breaks in
  RAGE_TIME: 30,             // once it has seen you inside: it smashes its way in
  RAGE_SMASH: 3,             // how many windows it tears out on the way
  RAGE_BASH_CD: 0.42,
  RAGE_BASH_DMG: 26,
  // --- a night that falls by itself: it feeds on the herd first, then comes for the hunters
  HERD_TIME: 14,             // seconds of feeding before it goes looking for them
  SKIN_SIGHT: 170,
  SKIN_HEARING: 55,          // this close it notices a hunter without seeing them
  FEED_TIME: 5,
  // --- meat, bait and capture
  MEAT_PER_DEER: 2,
  MAX_MEAT: 4,               // pieces a hunter can carry, raw and poisoned together
  CARCASS_TIME: 150,         // an untouched carcass rots away after this long
  REMAINS_TIME: 45,
  LURE_RANGE: 150,           // how far a skinwalker smells baited traps at night
  LURE_IGNORE: 9,            // …unless a hunter is this close
  POISON_DELAY: Number(process.env.POISON_DELAY) || 20, // seconds between eating and collapsing
  DOWN_TIME: 45,             // how long it lies there before the poison wears off
  ROPE_HOLD: 2.5,            // seconds nobody has to be watching before it tears the rope
  GUARD_RANGE: 40,
  GUARD_ANGLE: 0.6,          // radians from the centre of a hunter's view that count as "keeping an eye on it"
  ROPE_RETURN: 10,           // a lost rope is back on a hook after this long
  ACTIONS: { butcher: 2.5, poison: 1.5, bait: 1, rope: 0.6, tie: 3 }, // seconds to hold the key
  // --- the match
  MATCH_RESET: Number(process.env.MATCH_RESET) || 15, // seconds between the end of a match and the next one
  DEBUG: !!process.env.SWI_DEBUG, // test hook: tells clients which deer is the skinwalker
};

const app = express();
app.use(express.static(path.join(__dirname, 'public')));
app.use('/shared', express.static(path.join(__dirname, 'shared')));
app.get('/health', (_req, res) => res.send('ok'));
const server = http.createServer(app);
const wss = new WebSocketServer({ server, maxPayload: 16 * 1024, perMessageDeflate: { threshold: 512, zlibDeflateOptions: { level: 1, memLevel: 7 } } });

const now = () => performance.now() / 1000;
const rnd = Math.random;
const r2 = (v) => Math.round(v * 100) / 100;
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const COLORS = [0x3d7bd9, 0xd94b3d, 0x3dba5a, 0xd9b23d, 0x9a4fd9, 0x3dc7d9, 0xd96fb4, 0x8fd93d, 0xe0e0e0, 0x6b4a2b];

// ------------------------------------------------------------------ state
const players = new Map();
const resumeSessions = new Map();
let nextId = 1;
const deer = [];
const traps = new Map();
let nextTrapId = 1;
const carcasses = new Map(); // deer shot by hunters, waiting to be butchered
let nextCarcassId = 1;

const cycle = { phase: 'day', endsAt: now() + CFG.DAY_SECONDS, misses: 0, round: 1, dayCount: 1 };
const match = { over: false, resetAt: 0, n: 1 };
// The island's own skinwalkers, keyed by the deer they hide in. The match starts with one; every
// bitten deer that lives through a night adds another.
const walkers = new Map();
const captives = [];              // tied up, watched until dawn, out of the game
let nextCaptiveId = 500;
// one rope, hanging in one of the cabins. spoiled: a skinwalker tore loose, they won't fall for it again
const rope = { cabin: Math.floor(Math.random() * W.CABINS.length), holder: 0, backAt: 0, spoiled: false };

function makeWalker(d, original) {
  d.isSkin = true;
  d.bitten = false;
  d.bitesLeft = CFG.BITES_PER_DAY;
  d.nextHuntAt = now() + CFG.HUNT_FIRST + rnd() * 20;
  walkers.set(d.id, {
    sid: d.id, original, mode: 'disguised', x: d.x, y: d.y, z: d.z, rot: d.rot,
    stunUntil: 0, fleeUntil: 0, fleeFrom: null, attackCd: 0, teleportAt: 0, stuckT: 0, sidestepUntil: 0, sideDir: 1, growlAt: 0,
    bash: null, bashAt: 0, climb: null,
    atePoisonAt: 0, collapseAt: 0, downUntil: 0, tied: false, tiedBy: 0, strain: 0,
    sawPlayerId: 0, sawUntil: 0, screamAt: 0, cling: null, peek: null, peeked: new Map(), peekC: -1, peeksLeft: 0, rageUntil: 0, rageC: -1, smash: null,
    v: 0, strike: null, swipes: 0, circleUntil: 0, lungeAt: 0, hand: 0,
    knows: new Set(), search: null, leave: null, rip: null, lastTargetId: 0, lastSeen: null,
    hunting: true, herdUntil: 0, feedUntil: 0, siegeC: -1, siegeT: 0, watched: [], watchAt: 0,
  });
}

// ------------------------------------------------------------------ net helpers
function sendText(ws, text) {
  if (!ws || ws.readyState !== 1) return;
  ws.send(text, (error) => {
    if (error) console.warn('WebSocket send failed:', error.message);
  });
}
function send(ws, msg) { sendText(ws, JSON.stringify(msg)); }
function broadcast(msg, except) {
  const s = JSON.stringify(msg);
  for (const p of players.values()) if (p.ws !== except && p.joined) sendText(p.ws, s);
}
function roster() {
  return [...players.values()].filter((p) => p.joined).map((p) => ({
    id: p.id, name: p.name, color: p.color, kills: p.kills, deerKills: p.deerKills,
    deaths: p.deaths, skinKills: p.skinKills, out: p.spectator ? 1 : 0,
  }));
}
function sendRoster() { broadcast({ t: 'roster', list: roster() }); }
function phaseInfo() {
  const info = { phase: cycle.phase, left: Math.max(0, cycle.endsAt - now()), misses: cycle.misses, need: CFG.MISSES_FOR_NIGHT, round: cycle.round, spoiled: rope.spoiled };
  if (CFG.DEBUG) info.dbgSkins = [...walkers.keys()];
  return info;
}

// ------------------------------------------------------------------ deer
// somewhere on the island with room for a whole animal
function landPoint() {
  for (let k = 0; ; k++) {
    const p = W.randomLandPoint(rnd, 2.5, 34);
    const [x, z, rot] = W.collideBody(p.x, p.z, rnd() * Math.PI * 2, W.BODIES.buck, { turn: true, passes: 6 });
    if (k < 20 && W.height(x, z) < 1.5) continue;
    return { x, y: W.footing(x, z), z, rot };
  }
}
function makeDeer(id) {
  const p = landPoint();
  return {
    id, x: p.x, y: p.y, z: p.z, rot: p.rot, alive: true, hidden: false, isSkin: false,
    state: 'graze', timer: 2 + rnd() * 5, tx: p.x, tz: p.z, speed: 0, fleeX: 0, fleeZ: 0,
    buck: rnd() < 0.45, respawnAt: 0, stareAt: 0, preyId: 0, nextHuntAt: 0, bitesLeft: 0,
    bitten: false, bittenDay: 0, heldBy: 0,
  };
}
for (let i = 0; i < CFG.DEER_COUNT; i++) deer.push(makeDeer(i + 1));

function deerById(id) { return deer.find((d) => d.id === id); }

function pickSkin() {
  walkers.clear();
  makeWalker(deer[Math.floor(rnd() * deer.length)], true);
}
pickSkin();

const STATE_CODE = { graze: 0, walk: 1, flee: 2, stare: 3, idle: 4, stalk: 1, eat: 5, held: 6 };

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
// can this skinwalker go after this hunter? Not one shut in a wardrobe, unless it saw them get in
const huntable = (w, p, t) => isHunter(p) && t >= p.protectUntil && (!p.hidden || (w.knows && w.knows.has(p.id)));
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

// Can this player see the spot: in their view cone, in range, no hill or cabin wall in the way?
function sees(p, x, y, z, angle, range) {
  const ex = p.x, ey = p.y + 1.6, ez = p.z;
  const dx = x - ex, dy = y - ey, dz = z - ez;
  const dist = Math.hypot(dx, dy, dz);
  if (dist > range) return false;
  const cp = Math.cos(p.pitch);
  const fx = -Math.sin(p.yaw) * cp, fy = Math.sin(p.pitch), fz = -Math.cos(p.yaw) * cp;
  const dot = (fx * dx + fy * dy + fz * dz) / (dist || 1);
  if (Math.acos(Math.max(-1, Math.min(1, dot))) > angle) return false;
  return !W.sightBlocked(ex, ey, ez, x, y, z);
}

// Is any hunter looking at this spot right now?
function observed(x, y, z) {
  for (const p of players.values()) {
    if (!p.joined || !p.alive || p.form === 'beast') continue;
    if (Math.hypot(x - p.x, z - p.z) < 4) return true; // right next to it: it can feel you there
    if (sees(p, x, y + 1.1, z, CFG.LOOK_ANGLE, CFG.LOOK_RANGE)) return true;
  }
  return false;
}

// It sinks its teeth in and drinks. The deer lives, with a wound that won't stop dripping.
function biteDeer(d, prey, t) {
  prey.bitten = true;
  prey.bittenDay = cycle.dayCount;
  prey.state = 'held';
  prey.heldBy = d.id;
  prey.timer = CFG.BITE_TIME + 1;
  d.bitesLeft--;
  d.state = 'eat';
  d.timer = CFG.BITE_TIME;
  // latch on to the side of the neck
  const a = angleTo(prey.x, prey.z, d.x, d.z);
  const side = Math.sin(a - prey.rot) < 0 ? -1 : 1;
  const nx = prey.x + Math.sin(prey.rot) * 0.5, nz = prey.z + Math.cos(prey.rot) * 0.5;
  const bx = nx + Math.sin(prey.rot + side * 1.2) * 1.35, bz = nz + Math.cos(prey.rot + side * 1.2) * 1.35;
  [d.x, d.z, d.rot] = W.collideBody(bx, bz, angleTo(bx, bz, nx, nz), W.BODIES.deer);
  broadcast({ t: 'deerBitten', id: prey.id, x: r2(nx), y: r2(prey.y), z: r2(nz) });
}
// skinwalkers there are, plus the ones already on their way
function infectionSize() {
  return walkers.size + deer.reduce((n, d) => n + (d.alive && d.bitten ? 1 : 0), 0);
}

function updateDeer(d, dt, t) {
  if (!d.alive) {
    if (t > d.respawnAt) {
      const nd = makeDeer(d.id);
      // keep away from players
      for (let k = 0; k < 10; k++) {
        const [, pd] = nearestPlayer(nd.x, nd.z);
        if (pd > 60) break;
        Object.assign(nd, landPoint());
      }
      Object.assign(d, nd);
    }
    return;
  }
  if (d.hidden) return;
  if (d.state === 'held') {
    // pinned by the neck until the thing lets go
    const biter = deerById(d.heldBy);
    d.timer -= dt;
    if (d.timer > 0 && biter && biter.alive && !biter.hidden && biter.state === 'eat') return;
    if (biter) setFlee(d, biter.x, biter.z, 4); else setFlee(d, d.x + 1, d.z, 4);
  }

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
    if (cycle.phase === 'day' && d.bitesLeft > 0 && !busy && d.state !== 'flee' && t > d.nextHuntAt && infectionSize() < CFG.MAX_WALKERS) {
      let prey = null, pd = 120;
      for (const o of deer) {
        if (o === d || !o.alive || o.hidden || o.isSkin || o.bitten) continue;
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
      if (!prey || !prey.alive || prey.hidden || prey.bitten || d.timer <= 0) {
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
      if (Math.hypot(prey.x - d.x, prey.z - d.z) < 2.5) { biteDeer(d, prey, t); speed = 0; want = d.rot; }
      break;
    }
    case 'eat':
      if (observed(d.x, d.y, d.z) || d.timer <= 0) {
        d.state = 'walk'; d.timer = 6;
        d.tx = d.x + (rnd() - 0.5) * 40; d.tz = d.z + (rnd() - 0.5) * 40;
        d.nextHuntAt = t + CFG.HUNT_FIRST + rnd() * 30;
      }
      break;
    case 'stare': {
      const p = players.get(d.stareAt);
      if (p && p.alive) want = angleTo(d.x, d.z, p.x, p.z);
      if (d.timer <= 0) { d.state = 'walk'; d.timer = 5; d.tx = d.x + (rnd() - 0.5) * 50; d.tz = d.z + (rnd() - 0.5) * 50; }
      break;
    }
  }
  // pushing against something without getting anywhere: go around it for a moment
  if (t < (d.detourUntil || 0)) want += d.detourSide * 1.5;
  d.rot = turnToward(d.rot, want, (speed > 5 ? 5 : 2.5) * dt);
  if (speed > 0) moveCreature(d, speed, dt, 1.3);
  else [d.x, d.z, d.rot] = W.collideBody(d.x, d.z, d.rot, deerPlan(d), { turn: true, passes: 1 }); // lowering its head takes room too
  d.y = W.footing(d.x, d.z);
}
const beastPlan = (b) => (W.cramped(b.x, b.z) || b.v > CFG.SKIN_GALLOP ? W.BODIES.crawling : W.BODIES.beast);
const deerPlan = (d) => !d.buck && !d.isSkin ? W.BODIES.deer : d.state === 'graze' ? W.BODIES.buckGrazing : W.BODIES.buck;

// Nobody stands inside anybody else: animals, skinwalkers, hunters and whatever is lying around.
// Hunters move themselves (their own game keeps them out of the rest), so here they only push.
function keepApart() {
  const list = [];
  for (const d of deer) {
    if (d.alive && !d.hidden) list.push({ e: d, rot: d.rot, plan: deerPlan(d), free: d.state === 'eat' || d.state === 'held' ? 0 : 1 });
  }
  if (cycle.phase === 'night') for (const w of walkers.values()) {
    const flat = w.downUntil || w.tied;
    if (w.climb) continue;
    list.push({ e: w, rot: w.rot, plan: flat ? W.BODIES.fallen : beastPlan(w), free: flat || w.bash || w.mode === 'stunned' ? 0 : 2, beast: true });
  }
  const movers = list.length;
  for (const c of captives) list.push({ e: c, rot: c.rot, plan: W.BODIES.fallen, free: 0 });
  for (const c of carcasses.values()) list.push({ e: c, rot: c.rot, plan: c.cut ? W.BODIES.remains : W.BODIES.carcass, free: 0 });
  for (const p of players.values()) {
    if (!p.joined || !p.alive || p.spectator || p.hidden) continue;
    list.push({ e: p, rot: p.yaw + Math.PI, plan: p.form === 'beast' ? beastPlan(p) : p.form === 'deer' ? W.BODIES.deer : W.BODIES.human, free: 0 });
  }
  for (let i = 0; i < movers; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    if (!a.free && !b.free) continue;
    const dx = a.e.x - b.e.x, dz = a.e.z - b.e.z;
    if (dx * dx + dz * dz > 25) continue;
    if (Math.abs((a.e.y ?? 0) - (b.e.y ?? 0)) > 1.8) continue; // one upstairs, one below
    const push = W.bodyPush(a.e.x, a.e.z, a.rot, a.plan, b.e.x, b.e.z, b.rot, b.plan);
    if (!push) continue;
    // a deer gives way to a skinwalker; equals share
    const ka = !b.free ? 1 : !a.free ? 0 : a.free < b.free ? 1 : a.free > b.free ? 0 : 0.5;
    for (const [o, k] of [[a, ka], [b, ka - 1]]) {
      if (!k) continue;
      const [x, z] = W.collideBody(o.e.x + push[0] * k, o.e.z + push[1] * k, o.rot, o.plan, { beast: o.beast, passes: 1, y: o.e.y });
      if (W.height(x, z) < 0.3) continue;
      o.e.x = x; o.e.z = z; o.e.y = W.footing(x, z, (o.e.y ?? 0) + 0.3);
    }
  }
}

// Moves a creature along its rot, sliding off obstacles and refusing to walk into the sea.
function moveCreature(c, speed, dt, minH) {
  const steps = 2, x0 = c.x, z0 = c.z;
  for (let i = 0; i < steps; i++) {
    const nx = c.x + Math.sin(c.rot) * speed * dt / steps;
    const nz = c.z + Math.cos(c.rot) * speed * dt / steps;
    if (W.height(nx, nz) < minH) {
      c.rot += Math.PI * (0.6 + rnd() * 0.8);
      if (c.state === 'walk') { c.tx = c.x - (nx - c.x) * 30; c.tz = c.z - (nz - c.z) * 30; }
      return;
    }
    [c.x, c.z, c.rot] = W.collideBody(nx, nz, c.rot, deerPlan(c), { turn: true, passes: 1 });
  }
  c.stuck = Math.max(0, (c.stuck || 0) + (Math.hypot(c.x - x0, c.z - z0) < speed * dt * 0.4 ? dt : -dt));
  if (c.stuck > 0.35) {
    const t = now();
    // the other side if the last try led nowhere either, and for longer every time
    const again = t - (c.detourUntil || 0) < 3;
    c.detourSide = again ? -c.detourSide : rnd() < 0.5 ? -1 : 1;
    c.detourFor = again ? Math.min(4, c.detourFor * 1.6) : 0.8;
    c.detourUntil = t + c.detourFor;
    c.stuck = 0;
  }
}

// A bitten deer is still just a deer until dawn: shooting it is a wrong kill like any other.
// p is null when a skinwalker caught it at night.
function killDeer(d, p) {
  d.alive = false;
  d.respawnAt = now() + CFG.DEER_RESPAWN;
  if (p) p.deerKills++;
  let forced = false;
  if (cycle.phase === 'day') {
    cycle.misses++;
    if (cycle.misses >= CFG.MISSES_FOR_NIGHT) forced = true;
  }
  const [x, z, rot] = W.settle(d.x, d.z, d.rot, W.BODIES.carcass); // it needs room to lie down
  const c = { id: nextCarcassId++, deer: d.id, x, y: W.height(x, z), z, rot, buck: d.buck, bitten: d.bitten, cut: false, until: now() + CFG.CARCASS_TIME };
  carcasses.set(c.id, c);
  broadcast({ t: 'deerDown', id: d.id, by: p ? p.name : '', byId: p ? p.id : 0, misses: cycle.misses, need: CFG.MISSES_FOR_NIGHT, c: carcassView(c) });
  sendRoster();
  if (forced) startNight('misses');
}
const carcassView = (c) => ({ id: c.id, x: r2(c.x), y: r2(c.y), z: r2(c.z), rot: r2(c.rot), buck: c.buck ? 1 : 0, bitten: c.bitten ? 1 : 0, cut: c.cut ? 1 : 0 });

// A skinwalker shot in its disguise is dead for good. When the last one falls the curse goes with
// it (bitten deer heal, turned hunters are freed) and the hunters win the match.
function skinSlain(d, p) {
  d.alive = false; d.isSkin = false;
  d.respawnAt = now() + CFG.DEER_RESPAWN;
  p.skinKills++;
  cycle.misses = 0;
  walkers.delete(d.id);
  const left = walkers.size;
  broadcast({ t: 'skinSlain', id: d.id, buck: d.buck ? 1 : 0, by: p.name, byId: p.id, x: r2(d.x), y: r2(d.y), z: r2(d.z), rot: r2(d.rot), round: cycle.round, final: !left, left });
  sendRoster();
  if (!left) endMatch(true, p, 'slain');
}

function endMatch(huntersWin, hero, how) {
  if (match.over) return;
  match.over = true;
  match.resetAt = now() + CFG.MATCH_RESET;
  broadcast({ t: 'gameOver', win: huntersWin, by: hero ? hero.name : '', how, next: CFG.MATCH_RESET });
}

function resetMatch() {
  match.over = false;
  match.n++;
  for (const tr of traps.values()) broadcast({ t: 'trapRemove', id: tr.id });
  traps.clear();
  carcasses.clear();
  captives.length = 0;
  deer.length = 0;
  for (let i = 0; i < CFG.DEER_COUNT; i++) deer.push(makeDeer(i + 1));
  Object.assign(cycle, { phase: 'day', endsAt: now() + CFG.DAY_SECONDS, misses: 0, round: 1, dayCount: 1 });
  pickSkin();
  hangRope(true);
  W.resetBarriers();
  for (const p of players.values()) {
    if (!p.joined) continue;
    const s = spawnPoint();
    Object.assign(p, {
      x: s.x, y: s.y, z: s.z, hp: 100, alive: true, trappedUntil: 0, protectUntil: now() + CFG.SPAWN_PROTECT,
      form: 'human', stunUntil: 0, infected: false, isSkin: false, lastLife: false, spectator: false,
      kills: 0, deaths: 0, deerKills: 0, skinKills: 0, lastHurt: 0, meat: 0, dosed: 0, rope: false, act: null, hidden: null,
    });
    send(p.ws, { t: 'newMatch', spawn: s, bars: barView(), rope: ropeView(), ...phaseInfo() });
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
  let n = walkers.size;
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
  cycle.phase = 'night';
  cycle.endsAt = now() + CFG.NIGHT_SECONDS;
  const spots = [];
  for (const w of walkers.values()) {
    const d = deerById(w.sid);
    d.hidden = true;
    [d.x, d.z] = W.collideBody(d.x, d.z, d.rot, W.BODIES.beast, { passes: 6 }); // it is about to get a lot bigger
    // a few seconds of grotesque transformation before it moves: a head start for the hunters
    Object.assign(w, {
      x: d.x, y: d.y, z: d.z, rot: d.rot, mode: 'hunt', stunUntil: now() + CFG.SKIN_TRANSFORM, fleeUntil: 0, attackCd: now() + CFG.SKIN_TRANSFORM + 1, stuckT: 0,
      bash: null, climb: null, atePoisonAt: 0, collapseAt: 0, downUntil: 0, tied: false, tiedBy: 0, strain: 0,
      sawPlayerId: 0, sawUntil: 0, screamAt: 0, cling: null, peek: null, peeked: new Map(), peekC: -1, peeksLeft: 0, rageUntil: 0, rageC: -1, smash: null,
      v: 0, strike: null, swipes: 0, circleUntil: 0, lungeAt: 0,
      knows: new Set(), search: null, leave: null, rip: null, lastTargetId: 0, lastSeen: null,
      hunting: reason !== 'time', herdUntil: now() + CFG.SKIN_TRANSFORM + CFG.HERD_TIME * (0.8 + rnd() * 0.4), feedUntil: 0, siegeC: -1, siegeT: 0, watched: [], watchAt: 0,
    });
    spots.push([w.sid, r2(w.x), r2(w.y), r2(w.z)]);
  }
  // whatever a skinwalker was still holding on to gets away
  for (const d of deer) if (d.alive && d.state === 'held') { d.state = 'walk'; d.timer = 3; }
  broadcast({ t: 'night', reason, spots, ...phaseInfo() });
  // infected hunters who already turned become beasts too
  for (const p of players.values()) {
    if (!p.joined || !p.isSkin) continue;
    p.stunUntil = now() + CFG.SKIN_TRANSFORM;
    p.hp = 100;
    dropCargo(p); // claws can't hold on to a rope
    setForm(p, 'beast');
    send(p.ws, { t: 'stunned', dur: CFG.SKIN_TRANSFORM });
  }
}

function startDay() {
  cycle.phase = 'day';
  cycle.endsAt = now() + CFG.DAY_SECONDS;
  cycle.misses = 0;
  cycle.dayCount++;
  let hero = null;
  for (const w of [...walkers.values()]) {
    const d = deerById(w.sid);
    if (w.tied) {
      // held until daybreak: this one is never getting up again
      walkers.delete(w.sid);
      captives.push({ sid: nextCaptiveId++, x: w.x, y: w.y, z: w.z, rot: w.rot, original: w.original });
      Object.assign(d, { alive: false, hidden: false, isSkin: false, bitten: false, respawnAt: now() + CFG.DEER_RESPAWN });
      hero = players.get(w.tiedBy) || null;
      if (hero) hero.skinKills++;
      broadcast({ t: 'captured', by: hero ? hero.name : '', byId: hero ? hero.id : 0, left: walkers.size, x: r2(w.x), y: r2(w.y), z: r2(w.z) });
      hangRope();
      sendRoster();
      if (!walkers.size) endMatch(true, hero, 'captured');
      continue;
    }
    let x = w.x, z = w.z;
    if (W.height(x, z) < 2 || W.cabinAt(x, z, 1.5) >= 0) { const p = W.randomLandPoint(rnd, 2.5, 34); x = p.x; z = p.z; }
    Object.assign(d, { x, z, y: W.height(x, z), hidden: false, alive: true, state: 'walk', timer: 4, tx: x + 20, tz: z, bitesLeft: CFG.BITES_PER_DAY, nextHuntAt: now() + CFG.HUNT_FIRST + rnd() * 20 });
    Object.assign(w, { mode: 'disguised', bash: null, climb: null, collapseAt: 0, downUntil: 0, cling: null, peek: null, rageUntil: 0, smash: null, peekC: -1 });
  }
  // the deer that were bitten yesterday and lived through the night are not deer any more
  let turned = 0;
  for (const d of deer) {
    if (match.over || !d.alive || !d.bitten || d.bittenDay >= cycle.dayCount || walkers.size >= CFG.MAX_WALKERS) continue;
    makeWalker(d, false);
    turned++;
  }
  // the island mends itself by daylight
  for (const list of W.BARRIERS) for (const [i, b] of list.entries()) {
    if (b.hp <= 0) b.locked = false;
    b.hp = W.OPENINGS[i].max;
  }
  broadcast({ t: 'bars', list: barView() });
  broadcast({ t: 'day', ...phaseInfo() });
  if (turned) broadcast({ t: 'deerTurned', n: turned, count: skinCount() });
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
// Where it stands to break in or climb through: [fx, fz] on one side, [ex, ez] on the other. Far enough
// back that its head and antlers stay out of the wall. cramped: furniture in the way.
const SIEGE_OFF = 2.4;
const SIEGE = W.CABINS.map((c) => W.OPENINGS.map((o) => {
  const i = W.openingInfo(c.i, o.i, SIEGE_OFF);
  const side = (x, z, y) => { const [px, pz] = W.collide(x, z, 0.6, true, y); return { x: px, z: pz, cramped: Math.hypot(px - x, pz - z) > 0.3 }; };
  return { out: side(i.ox, i.oz), in: side(i.ix, i.iz, i.y) };
}));
// Up the wall: where it clings under a window of the upper storey (or any window, to look in), face to the logs.
// Its feet are 1.5 m under the sill, so its skull is level with the glass.
function wallSpot(ci, oi, off) {
  const c = W.CABINS[ci], o = W.OPENINGS[oi];
  const [x, z] = W.cabinToWorld(c, o.x + o.nx * off, o.z + o.nz * off), [ox, oz] = W.cabinToWorld(c, o.x, o.z);
  return { x, z, rot: angleTo(x, z, ox, oz) };
}
const clingSpot = (ci, oi) => ({ ...wallSpot(ci, oi, W.WALL_T / 2 + 0.2), y: W.CABINS[ci].y + W.OPENINGS[oi].y0 - 1.5 });
const peekSpot = (ci, oi) => wallSpot(ci, oi, W.WALL_T / 2 + 1.05); // downstairs it stands, bent double, at the glass
// steer toward (tx,tz) without walking face-first into a cabin: the shortest way past its corners.
// A corner counts as reached from a few steps away, so it runs a curve around it instead of circling it.
const CORNERS = [[KX, KZ], [KX, -KZ], [-KX, -KZ], [-KX, KZ]], CORNER_NEAR = 2.6;
function pastCorners(ax, az, bx, bz, used) {
  if (!segHitsBox(ax, az, bx, bz, BX, BZ)) return { d: Math.hypot(bx - ax, bz - az), via: null };
  let best = null;
  CORNERS.forEach(([cx, cz], i) => {
    if (used & (1 << i) || segHitsBox(ax, az, cx, cz, BX, BZ)) return;
    const rest = pastCorners(cx, cz, bx, bz, used | (1 << i));
    const d = rest ? rest.d + Math.hypot(cx - ax, cz - az) : Infinity;
    if (rest && (!best || d < best.d)) best = { d, via: CORNERS[i] };
  });
  return best;
}
function routeAround(x, z, tx, tz) {
  for (const c of W.CABINS) {
    let [ax, az] = W.toLocal(c, x, z);
    const [bx, bz] = W.toLocal(c, tx, tz);
    if (!segHitsBox(ax, az, bx, bz, BX, BZ)) continue;
    const near = CORNERS.findIndex(([cx, cz]) => Math.hypot(cx - ax, cz - az) < CORNER_NEAR);
    if (near >= 0) [ax, az] = CORNERS[near];
    else if (Math.abs(ax) < BX && Math.abs(az) < BZ) {
      // right up against the logs: fine if what it wants is on this side, otherwise along the wall
      if (!segHitsBox(ax, az, bx, bz, W.CABIN_W / 2, W.CABIN_D / 2)) continue;
      if (BX - Math.abs(ax) < BZ - Math.abs(az)) ax = Math.sign(ax) * KX; else az = Math.sign(az) * KZ;
    }
    const way = pastCorners(ax, az, bx, bz, near >= 0 ? 1 << near : 0);
    if (way?.via) return W.cabinToWorld(c, way.via[0], way.via[1]);
  }
  return [tx, tz];
}

const hunterSees = (x, y, z) => [...players.values()].some((p) => isHunter(p) && p.form === 'human' && sees(p, x, y, z, 0.72, 36));
// the way over the roof, in cabin space: [share of the climb, z, height]
const BACK_WALL = -W.CABIN_D / 2, CHIMNEY_TOP = W.CABIN_H + W.ROOF_RISE + 1.3;
const FLUE = [[0, BACK_WALL - SIEGE_OFF, 0], [0.1, BACK_WALL - 1.1, 0.3], [0.5, BACK_WALL - 1.1, CHIMNEY_TOP], [0.62, BACK_WALL + W.WALL_T + 0.4, CHIMNEY_TOP], [0.88, BACK_WALL + W.WALL_T + 0.4, 0.2], [1, BACK_WALL + W.WALL_T + 2.8, 0]];
const BACK_WINDOW = W.OPENINGS.findIndex((o) => o.nz === -1); // what clients that know no chimney are told
// The skinwalker and its prey are on opposite sides of a cabin wall: pick a way through.
// Open doors and smashed windows are cheap; intact barriers cost time to break.
// ty: the height of what it is after, to know which storey it has to get to.
function siegeStep(w, tx, tz, ty) {
  const sc = W.cabinAt(w.x, w.z), tc = W.cabinAt(tx, tz);
  if (sc === tc) return null;
  const ci = sc >= 0 ? sc : tc, leaving = sc >= 0, want = leaving || ty === undefined ? 0 : W.storeyAt(tx, tz, ty);
  let best = null, bd = Infinity;
  // which ways in are the hunters looking at? it checks every few seconds, not every time a head turns
  if (now() > w.watchAt || w.watchC !== ci) {
    w.watchAt = now() + 3; w.watchC = ci;
    w.watched = W.OPENINGS.map((o) => { const s = leaving ? SIEGE[ci][o.i].in : SIEGE[ci][o.i].out; return hunterSees(s.x, W.CABINS[ci].y + 1.8, s.z); });
  }
  for (const o of W.OPENINGS) {
    if (leaving && o.lv) continue; // it leaves downstairs
    const s = SIEGE[ci][o.i], { x: fx, z: fz, cramped } = leaving ? s.in : s.out, { x: ex, z: ez } = leaving ? s.out : s.in;
    const open = W.passable(ci, o.i, true);
    let cost = Math.hypot(fx - w.x, fz - w.z) * 1.3 + Math.hypot(tx - ex, tz - ez);
    if (o.lv !== want) cost += o.lv ? 25 : 10; // the wrong storey: the stairs, or a climb for nothing
    if (cramped || s.in.cramped) cost += 12;
    if (!open) cost += 8 + W.BARRIERS[ci][o.i].hp * 0.3;
    if (w.bash && w.bash.c === ci && w.bash.o === o.i) cost -= 30; // keep at it
    if (w.watched[o.i]) cost += 18; // it prefers a way in that nobody is watching
    if (cost < bd) { bd = cost; best = { c: ci, o: o.i, fx, fz, ex, ez, open, kind: o.kind, upper: !!o.lv }; }
  }
  // The last resort: the cabin holds, or its way in is being watched. Over the roof and down the chimney.
  if (!leaving && best && !best.open && w.siegeC === ci && w.siegeT > (w.watched[best.o] ? CFG.CHIMNEY_WATCHED : CFG.CHIMNEY_AFTER)) {
    const [[fx, fz], [ex, ez]] = [FLUE[0], FLUE.at(-1)].map(([, z]) => W.cabinToWorld(W.CABINS[ci], 0, z));
    if (!hunterSees(fx, W.CABINS[ci].y + 2, fz)) best = { c: ci, o: BACK_WINDOW, fx, fz, ex, ez, open: true, kind: 'chimney' };
  }
  return best;
}

// Between the storeys of the cabin it is in: where to head for to take the stairs up or down. null when it is
// already on the storey it wants (gy: height of the goal, undefined for anything on the ground).
function stairsStep(w, gx, gz, gy) {
  const ci = W.cabinAt(w.x, w.z);
  if (ci < 0) return null;
  const c = W.CABINS[ci], from = W.storeyAt(w.x, w.z, w.y);
  const to = W.cabinAt(gx, gz) === ci && gy !== undefined ? W.storeyAt(gx, gz, gy) : 0;
  if (from === to) return null;
  const S = W.STAIRS, zm = (S.z0 + S.z1) / 2, [lx, lz] = W.toLocal(c, w.x, w.z), up = to > from;
  const onStairs = lx > S.x0 - 0.5 && lx < S.x1 + 0.5 && lz > S.z0 - 0.4 && lz < S.z1 + 0.4;
  const end = up ? S.x1 + 2 : S.x0 - 2, foot = up ? S.x0 - 1.7 : S.x1 + 1.7;
  if (onStairs) return W.cabinToWorld(c, end, zm);
  const [fx, fz] = W.cabinToWorld(c, foot, zm);
  return Math.hypot(fx - w.x, fz - w.z) < 1.1 ? W.cabinToWorld(c, end, zm) : [fx, fz];
}

// The prey is inside. Before it breaks in, it goes round the windows and looks: the one nearest to where
// they are, then the next. Upstairs it climbs the wall to look.
function peekStep(w, target, t) {
  const tc = W.cabinAt(target.x, target.z);
  if (tc < 0 || W.cabinAt(w.x, w.z) >= 0 || t < w.rageUntil) return null;
  if (w.peekC !== tc) { w.peekC = tc; w.peeksLeft = CFG.PEEKS; }
  if (w.peeksLeft <= 0) return null;
  const lv = W.storeyAt(target.x, target.z, target.y), c = W.CABINS[tc];
  let best = null, bd = Infinity;
  for (const o of W.OPENINGS) {
    if (o.kind !== 'window' || o.lv !== lv || W.BARRIERS[tc][o.i].hp <= 0 || t - (w.peeked.get(tc * 100 + o.i) ?? -99) < 25) continue;
    const [ox, oz] = W.cabinToWorld(c, o.x, o.z), d = Math.hypot(ox - target.x, oz - target.z) + Math.hypot(ox - w.x, oz - w.z) * 0.3;
    if (d < bd) { bd = d; best = o; }
  }
  if (!best) return null;
  const s = best.lv ? SIEGE[tc][best.i].out : peekSpot(tc, best.i);
  return { c: tc, o: best.i, fx: s.x, fz: s.z, open: false, kind: 'window', upper: !!best.lv, peek: true };
}
// Raging: the windows it means to tear out, one after the other, before it goes in
function smashStep(w, t) {
  if (t >= w.rageUntil || !w.smash) return null;
  while (w.smash.length && W.BARRIERS[w.rageC][w.smash[0]].hp <= 0) w.smash.shift();
  if (!w.smash.length) return null;
  const oi = w.smash[0], o = W.OPENINGS[oi], s = SIEGE[w.rageC][oi];
  return { c: w.rageC, o: oi, fx: s.out.x, fz: s.out.z, ex: s.in.x, ez: s.in.z, open: false, kind: 'window', upper: !!o.lv, smash: true };
}
// It has seen you through the glass.
function enrage(w, target, t) {
  const ci = W.cabinAt(target.x, target.z), lv = W.storeyAt(target.x, target.z, target.y), c = W.CABINS[ci];
  w.rageUntil = t + CFG.RAGE_TIME; w.rageC = ci; w.peek = null;
  const near = (o) => { const [x, z] = W.cabinToWorld(c, o.x, o.z); return Math.hypot(x - w.x, z - w.z); };
  w.smash = W.OPENINGS.filter((o) => o.kind === 'window' && o.lv === lv && W.BARRIERS[ci][o.i].hp > 0).sort((a, b) => near(a) - near(b)).slice(0, CFG.RAGE_SMASH).map((o) => o.i);
  w.screamAt = t + 6;
  broadcast({ t: 'skinRage', sid: w.sid, id: target.id, x: r2(w.x), y: r2(w.y), z: r2(w.z) });
}
// Looking in, from the ground or from the wall. Returns true while it keeps looking.
function peekTick(w, target, t) {
  const pk = w.peek, c = W.CABINS[pk.c], o = W.OPENINGS[pk.o];
  if (!target || W.cabinAt(target.x, target.z) !== pk.c || W.BARRIERS[pk.c][pk.o].hp <= 0) { w.peek = null; return false; }
  const [ex, ez] = W.cabinToWorld(c, o.x + o.nx * 0.45, o.z + o.nz * 0.45), ey = c.y + (o.y0 + o.y1) / 2;
  if (t > pk.t0 + 0.7 && Math.hypot(target.x - ex, target.z - ez) < 34 && !W.sightBlocked(ex, ey, ez, target.x, target.y + 1.5, target.z)) {
    enrage(w, target, t);
    return false;
  }
  if (t > pk.t0 + CFG.PEEK_TIME) { w.peeked.set(pk.c * 100 + pk.o, t); w.peeksLeft--; w.peek = null; return false; }
  w.mode = 'hunt'; w.v = 0; w.bash = null;
  return true;
}
// Hanging on the outside wall under a window of the upper storey.
function updateCling(w, dt, t) {
  const cl = w.cling, s = clingSpot(cl.c, cl.o), b = W.BARRIERS[cl.c][cl.o];
  Object.assign(w, { x: s.x, z: s.z, y: s.y, rot: s.rot, v: 0, strike: null });
  const [target] = nearestPlayer(w.x, w.z, 1e9, (p) => huntable(w, p, t));
  const drop = () => {
    const [x, z] = W.cabinToWorld(W.CABINS[cl.c], W.OPENINGS[cl.o].x + W.OPENINGS[cl.o].nx * 2.2, W.OPENINGS[cl.o].z + W.OPENINGS[cl.o].nz * 2.2);
    Object.assign(w, { cling: null, peek: null, bash: null, x, z, y: W.footing(x, z) });
    broadcast({ t: 'skinDrop', sid: w.sid, x: r2(x), y: r2(w.y), z: r2(z) });
    return false;
  };
  // a bullet or a trap shakes it off; and it doesn't hang there once there is nobody inside
  if (t < w.stunUntil || t < w.fleeUntil || (w.collapseAt && t >= w.collapseAt) || !target || W.cabinAt(target.x, target.z) !== cl.c) return drop();
  if (w.peek) { if (peekTick(w, target, t)) return true; if (t >= w.rageUntil && b.hp > 0) return drop(); }
  if (cl.peek && b.hp > 0 && t >= w.rageUntil) { cl.peek = false; w.peek = { c: cl.c, o: cl.o, t0: t }; w.mode = 'hunt'; return true; }
  if (b.hp > 0) {
    w.mode = 'bash';
    if (!w.bash || w.bash.c !== cl.c || w.bash.o !== cl.o) { w.bash = { c: cl.c, o: cl.o }; w.bashAt = t + 0.5; broadcast({ t: 'growl', sid: w.sid }); }
    if (t > w.bashAt) {
      const rage = t < w.rageUntil;
      w.bashAt = t + (rage ? CFG.RAGE_BASH_CD : CFG.BASH_CD) * (0.75 + rnd() * 0.5);
      damageBarrier(cl.c, cl.o, (rage ? CFG.RAGE_BASH_DMG : CFG.BASH_DMG) * (0.7 + rnd() * 0.6), w.sid);
    }
    return true;
  }
  // that one is gone. Raging, it scuttles along the wall to the next window up here; otherwise in it goes
  const next = smashStep(w, t);
  if (next && next.upper && next.c === cl.c) {
    const o = W.OPENINGS[cl.o], n = W.OPENINGS[next.o];
    if (o.nx === n.nx && o.nz === n.nz) {
      const to = clingSpot(next.c, next.o);
      w.climb = { fx: w.x, fz: w.z, ex: to.x, ez: to.z, y0: w.y, ey: to.y, t0: t, dur: CFG.CLIMB_WALL * 0.8, c: cl.c, cling: { c: next.c, o: next.o } };
      w.cling = null; w.bash = null;
      broadcast({ t: 'climb', sid: w.sid, c: next.c, o: next.o, kind: 'wall' });
      return true;
    }
  }
  if (next && next.c === cl.c && !next.upper) return drop();
  const inn = SIEGE[cl.c][cl.o].in;
  w.climb = { fx: w.x, fz: w.z, ex: inn.x, ez: inn.z, y0: w.y, ey: W.CABINS[cl.c].y + W.STOREY, t0: t, dur: CFG.CLIMB_WINDOW, c: cl.c };
  w.cling = null; w.bash = null; w.smash = null;
  broadcast({ t: 'climb', sid: w.sid, c: cl.c, o: cl.o, kind: 'window' });
  return true;
}

// the nearest baited trap it can smell, or null
function smellBait(w) {
  if (rope.spoiled) return null; // they have learned
  let best = null, bd = CFG.LURE_RANGE;
  for (const tr of traps.values()) {
    if (!tr.armed || !tr.bait || (w.atePoisonAt && tr.bait === 2)) continue;
    const d = Math.hypot(tr.x - w.x, tr.z - w.z);
    if (d < bd) { bd = d; best = tr; }
  }
  return best;
}

// the hunters keeping an eye on a tied skinwalker
function isGuarded(w) {
  for (const p of players.values()) {
    if (isHunter(p) && p.form === 'human' && sees(p, w.x, w.y + 0.7, w.z, CFG.GUARD_ANGLE, CFG.GUARD_RANGE)) return true;
  }
  return false;
}

function tearRope(w, t) {
  const [p] = nearestPlayer(w.x, w.z, 1e9, isHunter);
  Object.assign(w, { tied: false, tiedBy: 0, strain: 0, mode: 'flee', downUntil: 0, atePoisonAt: 0, attackCd: t + 2, fleeUntil: t + CFG.SKIN_FLEE_TIME * 1.3, fleeFrom: p ? { x: p.x, z: p.z } : { x: w.x + 1, z: w.z } });
  rope.spoiled = true;
  for (const q of players.values()) if (q.rope) { q.rope = false; sendInv(q); }
  broadcast({ t: 'ropeTorn', sid: w.sid, x: r2(w.x), y: r2(w.y), z: r2(w.z) });
  broadcast({ t: 'rope', ...ropeView() });
}

function walkerSeesPlayer(w, p) {
  if (!p || !p.joined || !p.alive || p.isSkin || p.hidden) return false;
  const dx = p.x - w.x, dz = p.z - w.z;
  const dist = Math.hypot(dx, dz);
  if (dist > CFG.SKIN_SIGHT || W.sightBlocked(w.x, w.y + 1.8, w.z, p.x, p.y + 1.6, p.z)) return false;
  const aim = angleTo(w.x, w.z, p.x, p.z);
  return Math.abs(Math.atan2(Math.sin(aim - w.rot), Math.cos(aim - w.rot))) < 1.18;
}

function nearestDeer(w) {
  let best = null, bd = 180;
  for (const d of deer) {
    if (!d.alive || d.hidden || d.isSkin) continue;
    const dist = Math.hypot(d.x - w.x, d.z - w.z);
    if (dist < bd) { bd = dist; best = d; }
  }
  return [best, bd];
}

// Claws and leaps. Both show themselves first, and both can miss.
function clawAt(w, target, t) {
  w.hand = 1 - w.hand;
  w.strike = { kind: 'claw', id: target.id, at: t + CFG.CLAW_WINDUP };
  broadcast({ t: 'skinWind', sid: w.sid, k: 'claw', h: w.hand });
}
function lungeAt(w, target, t) {
  w.lungeAt = t + CFG.LUNGE_CD + rnd() * 2.5;
  w.strike = { kind: 'lunge', id: target.id, at: t + CFG.LUNGE_WINDUP };
  broadcast({ t: 'skinWind', sid: w.sid, k: 'lunge', h: 0 });
}
function land(w, target) {
  broadcast({ t: 'skinAttack', sid: w.sid, id: target.id });
  damagePlayer(target, CFG.SKIN_DMG, null, 'skinwalker');
}
// returns false once it is over
function updateStrike(w, dt, t) {
  const s = w.strike, p = players.get(s.id);
  w.mode = 'hunt';
  w.bash = null;
  const there = p && isHunter(p) && t >= p.protectUntil && W.cabinAt(w.x, w.z) === W.cabinAt(p.x, p.z);
  const move = (speed, rot) => {
    const steps = Math.max(1, Math.ceil((speed * dt) / 0.35));
    for (let i = 0; i < steps; i++) {
      const nx = w.x + Math.sin(rot) * speed * dt / steps, nz = w.z + Math.cos(rot) * speed * dt / steps;
      if (W.height(nx, nz) < 0.3) return;
      [w.x, w.z] = W.collideBody(nx, nz, w.rot, beastPlan(w), { beast: true, passes: 1, y: w.y });
    }
  };
  if (s.kind === 'claw') {
    const d = there ? Math.hypot(p.x - w.x, p.z - w.z) : Infinity;
    if (there) w.rot = turnToward(w.rot, angleTo(w.x, w.z, p.x, p.z), 2 * dt); // committed: step aside and it misses
    if (d > 1.9) move(d < 6 ? 4.5 : 0, w.rot); // steps into the blow
    w.y = W.footing(w.x, w.z, w.y);
    if (t < s.at) return true;
    const off = there ? angleTo(w.x, w.z, p.x, p.z) - w.rot : 0;
    if (there && d < CFG.SKIN_REACH + 0.2 && Math.abs(p.y - w.y) < 2.6 && Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < CFG.CLAW_ARC && t - p.lastHurt > 0.5) land(w, p);
    else broadcast({ t: 'skinAttack', sid: w.sid, id: 0 });
    if (++w.swipes < CFG.CLAW_COMBO) w.attackCd = t + CFG.CLAW_AGAIN;
    else { w.swipes = 0; w.attackCd = t + CFG.CLAW_REST; w.circleUntil = t + CFG.CLAW_REST * 0.85; w.sideDir = rnd() < 0.5 ? -1 : 1; }
    return false;
  }
  if (t < s.at) {
    if (there) w.rot = turnToward(w.rot, angleTo(w.x, w.z, p.x, p.z), 6 * dt);
    w.y = W.footing(w.x, w.z, w.y);
    return true;
  }
  if (!s.until) {
    const d = p ? Math.hypot(p.x - w.x, p.z - w.z) : 6;
    s.rot = p ? angleTo(w.x, w.z, p.x, p.z) : w.rot;
    s.dur = Math.max(0.3, Math.min(0.68, (d + 1.2) / CFG.LUNGE_SPEED));
    s.until = t + s.dur;
    s.base = w.y; // the floor it jumps from: upstairs it must land upstairs
    broadcast({ t: 'skinLeap', sid: w.sid, dur: r2(s.dur), x: r2(w.x), y: r2(w.y), z: r2(w.z) });
  }
  if (t < s.until) {
    w.rot = s.rot;
    move(CFG.LUNGE_SPEED, s.rot);
    s.base = W.footing(w.x, w.z, (s.base ?? w.y) + 0.3);
    w.y = s.base + Math.sin(Math.max(0, 1 - (s.until - t) / s.dur) * Math.PI) * 1.1;
    if (there && !s.hit && Math.hypot(p.x - w.x, p.z - w.z) < CFG.LUNGE_HIT && Math.abs(p.y - w.y) < 2.6) { s.hit = true; land(w, p); s.until = Math.min(s.until, t + 0.08); }
    return true;
  }
  w.y = W.footing(w.x, w.z, (s.base ?? w.y) + 0.3);
  w.v = 0;
  if (t < s.until + (s.hit ? 0.35 : CFG.LUNGE_RECOVER)) return true;
  w.attackCd = t + 0.2;
  return false;
}

function updateWalker(w, dt, t) {
  // climbing through a doorway / window: finish the move no matter what
  if (w.climb) {
    const k = Math.min(1, (t - w.climb.t0) / w.climb.dur);
    w.x = w.climb.fx + (w.climb.ex - w.climb.fx) * k;
    w.z = w.climb.fz + (w.climb.ez - w.climb.fz) * k;
    w.y = w.climb.y0 !== undefined ? w.climb.y0 + (w.climb.ey - w.climb.y0) * k : W.height(w.x, w.z);
    if (w.climb.flue) {
      const c = W.CABINS[w.climb.c], i = Math.max(1, FLUE.findIndex((s) => s[0] >= k)), a = FLUE[i - 1], b = FLUE[i], f = (k - a[0]) / (b[0] - a[0]);
      [w.x, w.z] = W.cabinToWorld(c, 0, a[1] + (b[1] - a[1]) * f);
      w.y = k >= 1 ? W.footing(w.x, w.z) : Math.max(W.height(w.x, w.z), c.y + a[2] + (b[2] - a[2]) * f);
    }
    w.mode = 'climb';
    if (k >= 1) {
      if (w.climb.cling) w.cling = w.climb.cling;
      else if (w.climb.y0 !== undefined) w.y = W.footing(w.x, w.z, w.y + 0.3);
      w.climb = null;
    }
    return;
  }
  if (w.cling && updateCling(w, dt, t)) return;

  if (w.tied) {
    // bound, and waiting for everybody to look somewhere else
    w.mode = 'tied';
    w.strain = isGuarded(w) ? Math.max(0, w.strain - dt * 0.8) : w.strain + dt;
    if (w.strain >= CFG.ROPE_HOLD) tearRope(w, t);
    return;
  }

  // the poison finally bites: it drops where it stands
  if (w.collapseAt && t >= w.collapseAt) {
    const [x, z, rot] = W.settle(w.x, w.z, w.rot, W.BODIES.fallen);
    Object.assign(w, { x, z, rot, y: W.footing(x, z, w.y), collapseAt: 0, downUntil: t + CFG.DOWN_TIME, bash: null, stunUntil: 0, fleeUntil: 0 });
    broadcast({ t: 'skinDown', sid: w.sid, x: r2(w.x), y: r2(w.y), z: r2(w.z), dur: CFG.DOWN_TIME });
  }
  if (w.downUntil) {
    const beingTied = [...players.values()].some((p) => p.act && p.act.kind === 'tie' && p.act.id === w.sid);
    if (t < w.downUntil || beingTied) { w.mode = 'down'; return; }
    w.downUntil = 0; w.atePoisonAt = 0; w.attackCd = t + 1.5;
    broadcast({ t: 'skinWakes', sid: w.sid, x: r2(w.x), y: r2(w.y), z: r2(w.z) });
  }

  // bear traps stun it — and if there is meat on the plate it gulps that down first
  for (const tr of traps.values()) {
    if (!tr.armed) continue;
    if (Math.hypot(tr.x - w.x, tr.z - w.z) < 1.6 && Math.abs(tr.y - w.y) < 1.5) {
      tr.armed = false; tr.sprungAt = t;
      w.stunUntil = t + CFG.SKIN_STUN_TIME;
      w.fleeUntil = 0;
      w.bash = null;
      const ate = rope.spoiled ? 0 : tr.bait;
      if (ate === 2 && !w.atePoisonAt) { w.atePoisonAt = t; w.collapseAt = t + CFG.POISON_DELAY * (0.85 + rnd() * 0.3); }
      const owner = players.get(tr.owner);
      broadcast({ t: 'trapSnap', id: tr.id, who: 'skin', ate, by: owner ? owner.name : '?' });
      break;
    }
  }

  if (t < w.stunUntil) { w.mode = 'stunned'; w.strike = null; w.v = 0; return; }
  if (w.strike) {
    if (t < w.fleeUntil || w.downUntil) w.strike = null; // a bullet breaks it off
    else { if (!updateStrike(w, dt, t)) w.strike = null; return; }
  }

  let speed = 0, want = w.rot, gx = null, gz = null, goalY;
  let target = null, td = Infinity, drift = 0;
  if (t < w.fleeUntil && w.fleeFrom) {
    w.mode = 'flee';
    w.bash = null;
    speed = CFG.SKIN_FLEE_SPEED;
    const a = angleTo(w.fleeFrom.x, w.fleeFrom.z, w.x, w.z);
    gx = w.x + Math.sin(a) * 40; gz = w.z + Math.cos(a) * 40;
  } else {
    w.mode = 'hunt';
    const prey = (p) => huntable(w, p, t);
    // the one it was after just vanished into a wardrobe, and it didn't see where: it goes looking
    const lost = w.lastTargetId ? players.get(w.lastTargetId) : null;
    if (lost && lost.hidden && !w.knows.has(lost.id) && !w.search && w.hunting && Math.hypot(lost.x - w.x, lost.z - w.z) < 70) startSearch(w, lost, t);
    [target, td] = nearestPlayer(w.x, w.z, 1e9, prey);
    if (target) w.lastTargetId = target.id;
    const spotted = target && walkerSeesPlayer(w, target);
    if (spotted) { w.lastSeen = { id: target.id, x: target.x, z: target.z }; w.leave = null; }
    if (w.search) {
      const s = w.search, still = players.get(s.id);
      if (spotted || !still || !still.hidden || w.knows.has(s.id)) endSearch(w, t, false);
      else if (t > s.until) endSearch(w, t, true);
    }
    if (w.leave && t > w.leave.until) w.leave = null;
    if (!w.hunting) {
      // after a natural nightfall it goes for the herd, until it notices a hunter or has had enough of deer
      const seen = [...players.values()].find((p) => prey(p) && walkerSeesPlayer(w, p));
      if (t > w.herdUntil || seen || td < CFG.SKIN_HEARING) w.hunting = true;
      else { target = null; td = Infinity; }
    }
    const bait = td > CFG.LURE_IGNORE ? smellBait(w) : null;
    if (bait) {
      // fresh meat. nothing else matters
      gx = bait.x; gz = bait.z;
      speed = CFG.SKIN_SPEED * 1.15;
      if (t > w.growlAt && td < 60) { w.growlAt = t + 3 + rnd() * 4; broadcast({ t: 'growl', sid: w.sid }); }
    } else if (!w.hunting && t < w.feedUntil) {
      w.bash = null; // head down in what it caught
    } else if (!w.hunting) {
      const [food, dist] = nearestDeer(w);
      w.bash = null;
      if (food && dist < 2.6) {
        w.feedUntil = t + CFG.FEED_TIME;
        broadcast({ t: 'bleat', x: r2(food.x), y: r2(food.y), z: r2(food.z) });
        killDeer(food, null);
      } else if (food) { gx = food.x; gz = food.z; speed = CFG.SKIN_SPEED * 1.25; } else speed = 1.5;
    } else if (w.search) {
      // creeping from room to room, stopping to listen
      const s = w.search;
      goalY = s.y; w.bash = null;
      if (!s.inside && W.cabinAt(w.x, w.z) === s.c) { s.inside = true; s.until = t + CFG.SEARCH_TIME; }
      if (Math.hypot(s.gx - w.x, s.gz - w.z) < 1.6 && Math.abs(w.y - s.y) < 1.5) {
        if (!s.waitUntil) s.waitUntil = t + 0.8 + rnd() * 1.6;
        else if (t > s.waitUntil) { [s.gx, s.gz] = searchSpot(s); s.waitUntil = 0; }
      } else { gx = s.gx; gz = s.gz; speed = CFG.SKIN_SPEED * 0.42; }
    } else if (w.leave && (!target || (!spotted && td > 25))) {
      // it gave up on that cabin: it goes back out into the dark
      const c = W.CABINS[w.leave.c], a = angleTo(c.x, c.z, w.x, w.z);
      gx = c.x + Math.sin(a) * 70; gz = c.z + Math.cos(a) * 70; goalY = undefined;
      speed = CFG.SKIN_SPEED * 0.6; w.bash = null;
    } else if (!target) {
      speed = 1.5;
      want = w.rot + (rnd() - 0.5) * 0.4;
      w.bash = null;
    } else if (target.hidden) {
      // it saw you get in there
      const s = W.closetSpot(target.hidden.c, target.hidden.k, 1.3), d = Math.hypot(s.x - w.x, s.z - w.z);
      goalY = s.y; w.bash = null;
      if (d < 1.8 && Math.abs(w.y - s.y) < 1.5) {
        w.rot = turnToward(w.rot, s.rot + Math.PI, 8 * dt); w.v = 0; w.mode = 'bash';
        if (!w.rip) { w.rip = { until: t + CFG.RIP_TIME }; broadcast({ t: 'closetRip', c: target.hidden.c, k: target.hidden.k, sid: w.sid }); }
        else if (t > w.rip.until) { w.rip = null; leaveCloset(target, true); w.attackCd = 0; }
        return;
      }
      w.rip = null;
      gx = s.x; gz = s.z; speed = CFG.SKIN_SPEED;
    } else {
      if (walkerSeesPlayer(w, target)) {
        // it screams when it finds someone, not again and again while it has them in sight
        if ((w.sawPlayerId !== target.id || t > w.sawUntil) && t > w.screamAt) {
          w.screamAt = t + 8;
          broadcast({ t: 'skinSighting', sid: w.sid, id: target.id, x: r2(w.x), y: r2(w.y), z: r2(w.z) });
        }
        w.sawPlayerId = target.id; w.sawUntil = t + 12;
        // there you are, behind the glass
        if (t >= w.rageUntil && W.cabinAt(target.x, target.z) >= 0 && W.cabinAt(w.x, w.z) < 0) enrage(w, target, t);
      }
      if (w.peek) {
        if (!w.cling) { const s = peekSpot(w.peek.c, w.peek.o); w.rot = turnToward(w.rot, s.rot, 6 * dt); }
        if (peekTick(w, target, t)) return;
      }
      goalY = target.y;
      if (td > 90 && t > w.teleportAt) {
        w.teleportAt = t + CFG.SKIN_TELEPORT_CD;
        // it doesn't walk the long way. it just... arrives. somewhere behind you.
        // (with the sea or a cabin at your back it settles for further and further round the side)
        for (let k = 0; k < 16; k++) {
          const r = 32 + rnd() * 14, behind = target.yaw + (rnd() - 0.5) * Math.min(6.28, 1.6 + k * 0.4);
          const x = target.x + Math.sin(behind) * r, z = target.z + Math.cos(behind) * r;
          if (W.height(x, z) > 1.5 && !W.isInsideCabin(x, z) && W.cabinAt(x, z, 4) < 0) { [w.x, w.z] = W.collideBody(x, z, w.rot, W.BODIES.beast, { passes: 6 }); break; }
        }
        td = Math.hypot(target.x - w.x, target.z - w.z);
      }
      gx = target.x; gz = target.z;
      speed = td < 25 ? CFG.SKIN_SPEED : CFG.SKIN_SPEED * 1.25;
      const sameRoom = W.cabinAt(w.x, w.z) === W.cabinAt(target.x, target.z);
      const level = Math.abs(target.y - w.y) < 2.6, outside = W.cabinAt(w.x, w.z) < 0, aim = angleTo(w.x, w.z, target.x, target.z);
      const facing = Math.abs(Math.atan2(Math.sin(aim - w.rot), Math.cos(aim - w.rot)));
      if (sameRoom && level && td < CFG.SKIN_REACH && t > w.attackCd) { clawAt(w, target, t); return; }
      if (sameRoom && level && outside && td > CFG.LUNGE_MIN && td < CFG.LUNGE_MAX && facing < 0.4 && t > w.lungeAt && t > w.attackCd && !W.cramped(w.x, w.z)
        && !W.sightBlocked(w.x, w.y + 1.8, w.z, target.x, target.y + 1.4, target.z)) { lungeAt(w, target, t); return; }
      const watched = isHunter(target) && sees(target, w.x, w.y + 1.8, w.z, 0.6, 90);
      if (sameRoom && t < w.circleUntil) { drift = w.sideDir * (td < 5.4 ? 2.5 : 1.45); speed = 5.5; } // backs off, circling
      else if (sameRoom && td < CFG.SKIN_REACH - 0.6) speed = 0;
      else if (outside && watched && td > 13 && td < 70) drift = Math.sin(t * 2.1 + w.sid) * 0.75; // hard to hit: it comes at you in swerves
      // it only makes itself heard when it has been seen. otherwise it comes quietly
      if (t > w.growlAt && td < 45 && (watched || !sameRoom)) { w.growlAt = t + 4 + rnd() * 5; broadcast({ t: 'growl', sid: w.sid }); }
    }
  }
  // poisoned: it slows down and starts to stagger well before it falls
  const woozy = w.collapseAt ? Math.max(0, 1 - (w.collapseAt - t) / (CFG.POISON_DELAY * 0.7)) : 0;
  speed *= 1 - woozy * 0.5;

  // walls in the way? find a door or window — and break it if it has to
  if (gx !== null) {
    const stairs = stairsStep(w, gx, gz, goalY);
    if (stairs) [gx, gz] = stairs;
    const step = stairs ? null : (goalY !== undefined && target && !target.hidden && !w.search ? peekStep(w, target, t) || smashStep(w, t) : null) || siegeStep(w, gx, gz, goalY);
    if (step && Math.hypot(W.CABINS[step.c].x - w.x, W.CABINS[step.c].z - w.z) < 18) {
      if (w.siegeC !== step.c) { w.siegeC = step.c; w.siegeT = 0; }
      w.siegeT += dt;
    }
    if (!step) w.bash = null;
    else {
      drift = 0;
      const dd = Math.hypot(step.fx - w.x, step.fz - w.z);
      if (dd < (step.peek && !step.upper ? 1.7 : 0.9)) {
        // line up square with the opening first, so it fits through
        const k = Math.min(1, dt * 7), fx = w.x, fz = w.z;
        [w.x, w.z] = W.collide(w.x + (step.fx - w.x) * k, w.z + (step.fz - w.z) * k, 0.55, true, w.y);
        const face = step.peek && !step.upper ? peekSpot(step.c, step.o).rot : step.upper ? clingSpot(step.c, step.o).rot : angleTo(step.fx, step.fz, step.ex, step.ez);
        w.rot = turnToward(w.rot, face, 8 * dt);
        w.y = W.footing(w.x, w.z, w.y);
        const lined = dd < 0.35 || Math.hypot(w.x - fx, w.z - fz) < 0.01;
        if (step.upper) {
          // up the wall like a spider, to the window
          if (!lined) return;
          const to = clingSpot(step.c, step.o);
          w.climb = { fx: w.x, fz: w.z, ex: to.x, ez: to.z, y0: w.y, ey: to.y, t0: t, dur: CFG.CLIMB_WALL, c: step.c, cling: { c: step.c, o: step.o, peek: !!step.peek } };
          w.rot = to.rot; w.bash = null;
          broadcast({ t: 'climb', sid: w.sid, c: step.c, o: step.o, kind: 'wall' });
          return;
        }
        if (step.peek) {
          // face to the glass
          if (!lined) return;
          w.peek = { c: step.c, o: step.o, t0: t };
          w.mode = 'hunt'; w.v = 0;
          return;
        }
        if (step.open) {
          if (!lined) return;
          w.climb = { fx: w.x, fz: w.z, ex: step.ex, ez: step.ez, t0: t, dur: step.kind === 'door' ? CFG.CLIMB_DOOR : step.kind === 'chimney' ? CFG.CLIMB_CHIMNEY : CFG.CLIMB_WINDOW, flue: step.kind === 'chimney', c: step.c };
          if (w.climb.flue) w.siegeT = 0;
          w.bash = null;
          broadcast({ t: 'climb', sid: w.sid, c: step.c, o: step.o, kind: step.kind });
          return;
        }
        if (!w.bash || w.bash.c !== step.c || w.bash.o !== step.o) {
          w.bash = { c: step.c, o: step.o };
          w.bashAt = t + 0.7; // wind up
          broadcast({ t: 'growl', sid: w.sid });
        }
        w.mode = 'bash';
        if (t > w.bashAt) {
          const rage = t < w.rageUntil;
          w.bashAt = t + (rage ? CFG.RAGE_BASH_CD : CFG.BASH_CD) * (0.75 + rnd() * 0.5);
          damageBarrier(step.c, step.o, (rage ? CFG.RAGE_BASH_DMG : CFG.BASH_DMG) * (0.7 + rnd() * 0.6), w.sid);
        }
        return;
      }
      w.bash = null;
      gx = step.fx; gz = step.fz;
      if (dd < 3) speed = Math.min(speed, 2 + dd * 2);
    }
    if (W.cabinAt(w.x, w.z) < 0) [gx, gz] = routeAround(w.x, w.z, gx, gz);
    want = angleTo(w.x, w.z, gx, gz) + Math.sin(t * 2.6) * 0.7 * woozy;
    if (t < w.sidestepUntil) want += w.sideDir * 1.2;
    else if (drift && Math.abs(drift) < 1) { want += drift; drift = 0; }
  }

  // it has weight: it needs a moment to get going, and slows down into a sharp turn
  const turn = Math.abs(Math.atan2(Math.sin(want - w.rot), Math.cos(want - w.rot)));
  if (turn > 0.9) speed *= 0.55;
  w.v += Math.max(-CFG.SKIN_BRAKE * dt, Math.min(CFG.SKIN_ACCEL * dt, speed - w.v));
  speed = w.v;
  w.rot = turnToward(w.rot, want, (7 - Math.min(3, speed * 0.25)) * dt);
  const ox = w.x, oz = w.z;
  if (speed > 0.05) {
    const steps = 3, plan = beastPlan(w);
    for (let i = 0; i < steps; i++) {
      const nx = w.x + Math.sin(w.rot + drift) * speed * dt / steps;
      const nz = w.z + Math.cos(w.rot + drift) * speed * dt / steps;
      if (W.height(nx, nz) < 0.3) { if (drift) w.sideDir *= -1; else w.rot += 1.5; break; }
      [w.x, w.z, w.rot] = W.collideBody(nx, nz, w.rot, plan, { beast: true, turn: true, passes: 1, y: w.y });
    }
    // stuck detection -> sidestep around obstacles
    const moved = Math.hypot(w.x - ox, w.z - oz);
    if (moved < speed * dt * 0.3) w.stuckT += dt; else w.stuckT = Math.max(0, w.stuckT - dt);
    if (w.stuckT > 0.6) { w.stuckT = 0; w.sidestepUntil = t + 1.0 + rnd(); w.sideDir = rnd() < 0.5 ? -1 : 1; }
    // wedged in a corner, head one way and body the other: it pulls itself free
    if (!w.anchor || speed < 2 || Math.hypot(w.x - w.anchor.x, w.z - w.anchor.z) > 1.5) w.anchor = { x: w.x, z: w.z, t };
    else if (t - w.anchor.t > 2) {
      const [px, pz] = W.collide(w.x, w.z, 1.5, true, w.y);
      if (Math.hypot(px - w.x, pz - w.z) > 0.05) { w.rot = angleTo(w.x, w.z, px, pz); w.x = px; w.z = pz; w.v = 0; }
      w.anchor = null;
    }
  }
  w.y = W.footing(w.x, w.z, w.y);
}

// ------------------------------------------------------------------ meat, poison, bait, rope
const ropeView = () => ({ c: rope.cabin, up: !rope.holder && !rope.backAt && !rope.spoiled ? 1 : 0 });
function sendInv(p) { send(p.ws, { t: 'inv', meat: p.meat, dosed: p.dosed, rope: p.rope ? 1 : 0 }); }
// a fresh rope on a hook in one of the cabins
function hangRope(newMatch) {
  if (newMatch) rope.spoiled = false;
  Object.assign(rope, { cabin: Math.floor(rnd() * W.CABINS.length), holder: 0, backAt: 0 });
  broadcast({ t: 'rope', ...ropeView() });
}
// everything a hunter was carrying is gone; the rope finds its way back to a cabin
function dropCargo(p) {
  p.act = null;
  if (p.rope) { rope.holder = 0; rope.backAt = now() + CFG.ROPE_RETURN; }
  p.meat = 0; p.dosed = 0; p.rope = false;
  sendInv(p);
}

// What a hold-to-use action is aimed at, or null when it isn't possible (any more).
function actTarget(p, kind, id) {
  if (!p.alive || p.form !== 'human' || match.over) return null;
  const near = (o, d) => o && Math.hypot(o.x - p.x, o.z - p.z) < d;
  switch (kind) {
    case 'butcher': { const c = carcasses.get(id); return near(c, 3.2) && !c.cut && p.meat + p.dosed < CFG.MAX_MEAT ? c : null; }
    case 'poison': return p.meat > 0 && !rope.spoiled ? p : null;
    case 'bait': { const tr = traps.get(id); return near(tr, 3) && tr.armed && !rope.spoiled && (p.dosed ? tr.bait < 2 : p.meat && !tr.bait) ? tr : null; }
    case 'rope': {
      const c = W.CABINS[rope.cabin], [x, z] = W.cabinToWorld(c, W.ROPE_HOOK.x, W.ROPE_HOOK.z);
      return ropeView().up && near({ x, z }, 2.8) ? rope : null;
    }
    case 'tie': { const w = walkers.get(id); return p.rope && w && w.downUntil && !w.tied && near(w, 4) ? w : null; }
  }
  return null;
}
function handleUse(p, m) {
  const kind = String(m.k), id = m.id | 0;
  if (!Object.hasOwn(CFG.ACTIONS, kind) || !actTarget(p, kind, id)) { stopUse(p); return; }
  p.act = { kind, id, until: now() + CFG.ACTIONS[kind] };
  send(p.ws, { t: 'act', k: kind, dur: CFG.ACTIONS[kind] });
}
function stopUse(p) { p.act = null; send(p.ws, { t: 'act' }); }

function updateAction(p, t) {
  const { kind, id, until } = p.act, o = actTarget(p, kind, id);
  if (!o) { stopUse(p); return; }
  if (t < until) return;
  switch (kind) {
    case 'butcher':
      o.cut = true; o.until = t + CFG.REMAINS_TIME;
      p.meat += Math.min(CFG.MEAT_PER_DEER, CFG.MAX_MEAT - p.meat - p.dosed);
      broadcast({ t: 'carcassCut', id: o.id, by: p.id });
      break;
    case 'poison': p.meat--; p.dosed++; break;
    case 'bait':
      if (p.dosed) { p.dosed--; if (o.bait) p.meat++; o.bait = 2; } else { p.meat--; o.bait = 1; }
      broadcast({ t: 'trapBait', id: o.id, bait: o.bait, by: p.id });
      break;
    case 'rope':
      rope.holder = p.id; p.rope = true;
      broadcast({ t: 'rope', ...ropeView(), by: p.name, byId: p.id });
      break;
    case 'tie':
      Object.assign(o, { tied: true, tiedBy: p.id, strain: 0, downUntil: 0, mode: 'tied' });
      p.rope = false;
      broadcast({ t: 'skinTied', sid: o.sid, by: p.name, byId: p.id, x: r2(o.x), y: r2(o.y), z: r2(o.z) });
      break;
  }
  sendInv(p);
  p.act = null;
  send(p.ws, { t: 'act', done: kind });
}

function updateCargo(t) {
  for (const p of players.values()) if (p.act) updateAction(p, t);
  if (rope.backAt && t > rope.backAt) hangRope();
  for (const c of carcasses.values()) if (t > c.until) { carcasses.delete(c.id); broadcast({ t: 'carcassGone', id: c.id }); }
}

// ------------------------------------------------------------------ players
function spawnPoint() {
  const s = W.SPAWNS[Math.floor(rnd() * W.SPAWNS.length)];
  // not on top of another hunter
  let x = s.x, z = s.z;
  for (let k = 0; k < 12; k++) {
    [x, z] = W.collide(s.x + (rnd() - 0.5) * (2 + k * 0.4), s.z + (rnd() - 0.5) * (2 + k * 0.4), W.PLAYER_RADIUS);
    if (![...players.values()].some((p) => p.joined && p.alive && Math.hypot(p.x - x, p.z - z) < 1)) break;
  }
  return { x, y: W.footing(x, z), z, yaw: s.yaw };
}

function damagePlayer(v, dmg, attacker, cause) {
  if (!v.alive || match.over) return;
  v.hp -= dmg;
  v.lastHurt = now();
  send(v.ws, { t: 'hurt', hp: Math.max(0, v.hp), cause, from: attacker ? [r2(attacker.x), r2(attacker.y), r2(attacker.z)] : null });
  if (v.hp <= 0) {
    v.alive = false; v.hidden = null;
    dropCargo(v);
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
    if (!d.alive || d.hidden || d.isSkin || d.state === 'held') continue;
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
    const w = walkers.get(hit.sid);
    if (!w || cycle.phase !== 'night' || w.mode === 'disguised') return;
    if (Math.hypot(w.x - e[0], w.z - e[2]) > 6) return;
    send(p.ws, { t: 'hitConfirm', head: false, kind: 'skin' });
    if (w.downUntil || w.tied) return; // out cold or bound: it can't run, and bullets don't kill it
    w.hunting = true; // now it knows about you
    w.lungeAt = 0; // it comes back angry
    w.fleeUntil = t >= w.stunUntil ? t + CFG.SKIN_FLEE_TIME : w.stunUntil + CFG.SKIN_FLEE_TIME * 0.6;
    w.fleeFrom = { x: p.x, z: p.z };
    broadcast({ t: 'skinShot', by: p.name, x: r2(w.x), y: r2(w.y), z: r2(w.z) });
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

// ---- wardrobes
const closetTaken = (ci, k) => [...players.values()].some((q) => q.hidden && q.hidden.c === ci && q.hidden.k === k);
function handleHide(p, m) {
  if (!isHunter(p) || p.form !== 'human' || p.hidden || p.act) return;
  const ci = m.c | 0, k = m.k | 0;
  if (!W.CABINS[ci] || !W.CLOSETS[k] || closetTaken(ci, k)) return;
  const front = W.closetSpot(ci, k, 1.3);
  if (Math.hypot(p.x - front.x, p.z - front.z) > 2.3 || Math.abs(p.y - front.y) > 1.5 || now() < p.trappedUntil) return;
  // a skinwalker watching as you get in knows exactly where you are
  if (cycle.phase === 'night') for (const w of walkers.values()) if (walkerSeesPlayer(w, p)) w.knows.add(p.id);
  const s = W.closetSpot(ci, k, 0);
  p.hidden = { c: ci, k };
  p.x = s.x; p.z = s.z; p.y = s.y;
  broadcast({ t: 'closet', c: ci, k, id: p.id, in: 1 });
}
function leaveCloset(p, torn = false) {
  const { c, k } = p.hidden, s = W.closetSpot(c, k, 1.15);
  p.hidden = null;
  p.x = s.x; p.z = s.z; p.y = W.footing(s.x, s.z, s.y + 0.3);
  broadcast({ t: 'closet', c, k, id: p.id, in: 0, torn: torn ? 1 : 0, x: r2(p.x), y: r2(p.y), z: r2(p.z), rot: r2(s.rot) });
}
// it lost the one it was after: it goes through the cabin looking, for a while
function startSearch(w, p, t) {
  const c = W.CABINS[p.hidden.c], from = w.lastSeen && w.lastSeen.id === p.id ? w.lastSeen : { x: c.x, z: c.z };
  // the clock only starts once it is in the cabin
  w.search = { id: p.id, c: p.hidden.c, y: p.y, gx: from.x, gz: from.z, until: t + 45, inside: false, waitUntil: 0 };
  w.bash = null;
  broadcast({ t: 'skinSearch', sid: w.sid, id: p.id, on: 1 });
}
function endSearch(w, t, gaveUp) {
  broadcast({ t: 'skinSearch', sid: w.sid, id: w.search.id, on: 0, gone: gaveUp ? 1 : 0 });
  if (gaveUp) { w.leave = { c: w.search.c, until: t + CFG.LEAVE_TIME }; w.lastTargetId = 0; }
  w.search = null;
}
// somewhere on that floor of the cabin to look next
function searchSpot(s) {
  const c = W.CABINS[s.c];
  for (let i = 0; i < 12; i++) {
    const [x, z] = W.cabinToWorld(c, (rnd() - 0.5) * 16, (rnd() - 0.5) * 10);
    if (Math.abs(W.footing(x, z, s.y + 0.3) - s.y) < 0.5 && Math.hypot(...W.collide(x, z, 0.8, true, s.y).map((v, j) => v - [x, z][j])) < 0.05) return [x, z];
  }
  return [c.x, c.z];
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
  const floorY = W.footing(x, z, p.y);
  if (Math.hypot(x - p.x, z - p.z) > 4) return;
  if (W.height(x, z) < 0.3) return;
  const mine = [...traps.values()].filter((tr) => tr.owner === p.id).sort((a, b) => a.id - b.id);
  while (mine.length >= CFG.MAX_TRAPS) {
    const old = mine.shift();
    traps.delete(old.id);
    broadcast({ t: 'trapRemove', id: old.id });
  }
  const tr = { id: nextTrapId++, owner: p.id, x, z, y: floorY, armed: true, sprungAt: 0, placedAt: now(), bait: 0 };
  traps.set(tr.id, tr);
  broadcast({ t: 'trapAdd', trap: trapView(tr) });
}
const trapView = (tr) => ({ id: tr.id, owner: tr.owner, x: r2(tr.x), y: r2(tr.y), z: r2(tr.z), armed: tr.armed, bait: tr.bait });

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
  let p = {
    id, ws, joined: false, name: 'Hunter' + id, color: COLORS[id % COLORS.length],
    resumeToken: randomBytes(24).toString('base64url'),
    x: sp.x, y: sp.y, z: sp.z, yaw: sp.yaw, pitch: 0, crouch: false, flash: false, scoped: false, moving: false,
    hp: 100, alive: false, respawnAt: 0, lastShot: 0, trappedUntil: 0, protectUntil: 0,
    kills: 0, deaths: 0, deerKills: 0, skinKills: 0, lastChat: 0,
    infected: false, infectedDay: 0, isSkin: false, form: 'human', stunUntil: 0, lastClaw: 0, lastShift: 0,
    speed: 0, lastSt: now(), lastHurt: 0, hpSent: 0, lastLife: false, spectator: false,
    meat: 0, dosed: 0, rope: false, act: null, // act: the hold-to-use action in progress
  };
  players.set(id, p);
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('error', (error) => console.warn(`WebSocket error for connection ${id}:`, error.message));

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'join' && !p.joined) {
      const saved = typeof m.resume === 'string' ? resumeSessions.get(m.resume) : null;
      const resumed = !!saved && saved.expires > now();
      if (resumed) {
        players.delete(id);
        resumeSessions.delete(m.resume);
        p = saved.player;
        p.ws = ws;
        p.hasHerd = false;
        players.set(p.id, p);
      } else {
        p.name = String(m.name || '').replace(/[^\w \-\.]/g, '').trim().slice(0, 16) || 'Hunter' + id;
        p.alive = true; p.hp = 100;
      }
      p.joined = true;
      p.partial = !!m.partial;
      send(ws, {
        t: 'welcome', id: p.id, color: p.color, spawn: resumed ? { x: p.x, y: p.y, z: p.z, yaw: p.yaw } : sp,
        resumed, resumeToken: p.resumeToken, cfg: { maxTraps: CFG.MAX_TRAPS, misses: CFG.MISSES_FOR_NIGHT },
        traps: [...traps.values()].map(trapView), bars: barView(), carcasses: [...carcasses.values()].map(carcassView), rope: ropeView(), ...phaseInfo(),
      });
      sendRoster();
      broadcast({ t: 'chat', sys: true, text: resumed ? `${p.name} returned to the island.` : `${p.name} washed up on the island.` });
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
        if (!p.hidden) { p.x = x; p.y = y; p.z = z; }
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
      case 'hide': handleHide(p, m); break;
      case 'unhide': if (p.hidden) leaveCloset(p); break;
      case 'use': handleUse(p, m); break;
      case 'unuse': if (p.act) stopUse(p); break;
      case 'chat': {
        const text = String(m.text || '').slice(0, 140).trim();
        if (text && now() - p.lastChat > 0.5) { p.lastChat = now(); broadcast({ t: 'chat', name: p.name, color: p.color, text }); }
        break;
      }
    }
  });

  ws.on('close', () => {
    if (p.ws !== ws) return;
    players.delete(p.id);
    if (!p.joined) return;
    p.act = null;
    const session = { player: p, expires: now() + CFG.RECONNECT_GRACE };
    resumeSessions.set(p.resumeToken, session);
    sendRoster();
    const expiry = setTimeout(() => {
      if (resumeSessions.get(p.resumeToken) !== session) return;
      resumeSessions.delete(p.resumeToken);
      dropCargo(p);
      for (const tr of [...traps.values()]) if (tr.owner === p.id) { traps.delete(tr.id); broadcast({ t: 'trapRemove', id: tr.id }); }
      broadcast({ t: 'chat', sys: true, text: `${p.name} vanished.` });
      sendRoster();
      checkHuntersLeft();
    }, CFG.RECONNECT_GRACE * 1000);
    expiry.unref?.();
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
const SKIN_MODE = { hunt: 0, flee: 1, stunned: 2, bash: 3, climb: 4, down: 5, tied: 6, captured: 7 };
const TICK = 1 / 20;
// The herd is nearly all of the traffic. A player gets the whole of it once, and from then on only the deer
// that changed, each of them every other tick.
let herd = new Map(), beat = 0; // deer id -> the last row sent
function herdNews(rows) {
  const next = new Map(), news = [];
  beat++;
  for (const r of rows) {
    const was = herd.get(r[0]);
    if (was && ((r[0] + beat) % 2 || r.every((v, i) => v === was[i]))) { next.set(r[0], was); continue; }
    next.set(r[0], r); news.push(r);
  }
  const gone = [...herd.keys()].filter((id) => !next.has(id));
  herd = next;
  return { news, gone };
}
let last = now();
setInterval(() => {
  const t = now();
  const dt = Math.min(0.1, t - last);
  last = t;

  if (match.over) { if (t > match.resetAt) resetMatch(); }
  else if (t > cycle.endsAt) { if (cycle.phase === 'day') startNight('time'); else startDay(); }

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
  if (cycle.phase === 'night' && !match.over) for (const w of walkers.values()) updateWalker(w, dt, t);
  keepApart();
  checkPlayerTraps(t);
  updateCargo(t);

  if (!players.size) { herd.clear(); return; }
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
    if (p.hidden) continue;
    const flags = (p.alive ? 1 : 0) | (p.crouch ? 2 : 0) | (p.flash ? 4 : 0) | (p.scoped ? 8 : 0) | (t < p.trappedUntil ? 16 : 0);
    P.push([p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.yaw), r2(p.pitch), flags]);
  }
  for (const d of deer) if (d.alive && !d.hidden) D.push([d.id, r2(d.x), r2(d.y), r2(d.z), r2(d.rot), STATE_CODE[d.state] ?? 0, (d.buck ? 1 : 0) | (d.bitten ? 2 : 0) | (d.isSkin ? 4 : 0)]);
  if (cycle.phase === 'night') {
    // flags: 1 = poison at work, 2 = used to be an ordinary deer. last field: how close the rope is to tearing, 0-100
    for (const w of walkers.values()) S.push([w.sid, r2(w.x), r2(w.y), r2(w.z), r2(w.rot), SKIN_MODE[w.mode] ?? 0, (w.collapseAt ? 1 : 0) | (w.original ? 0 : 2) | (w.cling ? 4 : 0) | (w.peek ? 8 : 0) | (now() < w.rageUntil ? 16 : 0), Math.round((w.strain / CFG.ROPE_HOLD) * 100)]);
  }
  for (const c of captives) S.push([c.sid, r2(c.x), r2(c.y), r2(c.z), r2(c.rot), SKIN_MODE.captured, c.original ? 0 : 2, 0]);
  const snap = { t: 's', ph: cycle.phase === 'day' ? 0 : 1, tl: Math.ceil(cycle.endsAt - t), m: cycle.misses, k: skinCount(), P, S };
  const { news, gone } = herdNews(D);
  const part = JSON.stringify({ ...snap, D: news, gone });
  let whole;
  for (const p of players.values()) {
    if (!p.joined || p.ws.readyState !== 1) continue;
    if (p.partial && p.hasHerd) { sendText(p.ws, part); continue; }
    p.hasHerd = true;
    sendText(p.ws, whole ??= JSON.stringify({ ...snap, D: [...herd.values()] }));
  }
}, TICK * 1000);

server.listen(PORT, () => console.log(`Skinwalker Island running on http://localhost:${PORT}`));
