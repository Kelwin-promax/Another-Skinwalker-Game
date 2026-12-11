# Skinwalker Island

A multiplayer, low-poly, first-person deer hunting game built with **three.js** and a **Node.js WebSocket** server.

Hunters are stranded on an island with two big cabins. Each hunter has a sniper rifle with infinite ammo and bear traps. You can work together or shoot each other. One of the deer is a **skinwalker** in disguise.

## Rules

- **Day:** one of the **40 deer** is the skinwalker. Shoot it in deer form and the match is won: every hunter sees **YOU SURVIVED**, and a new hunt starts 15 seconds later.
- Each *real* deer killed during the day is a **wrong kill**. After **4 wrong kills**, night falls immediately.
- Night also comes on its own when the day timer runs out (5 min day, 2 min night).
- **Night:** the skinwalker sheds its disguise and hunts the nearest hunter. It can't be killed:
  - **shoot it** to make it run away for a few seconds
  - get it to step in a **bear trap** to stun it
- **It feeds by day.** When no hunter is looking at it, the skinwalker stalks a real deer and eats it. If anyone looks its way, it stops and acts like a normal deer. The only evidence is a mauled carcass.
- **Infection.** A hunter wounded by a skinwalker who survives **3 dawns** turns into one, and everyone is told how many skinwalkers there are now (but not who). A turned hunter:
  - by day can look like a hunter or **shapeshift into a deer** (`Q`). Other players see an ordinary deer. Shooting that deer kills them and lifts the curse.
  - by night becomes a **monster**: claws (`LMB`) deal 34 damage and infect whoever survives. Bullets only stagger them and traps stun them. They can see in the dark.
  - Dying in any form lifts the curse, and so does dying while infected.
- Bear traps also catch other hunters (25 damage, and they can't move for 3 seconds). Your own traps don't catch you.
- Day tells: the skinwalker never grazes, it stops to stare at hunters, it ignores gunshots, and it bolts unnaturally fast if you get close.
- Every hunter has a flashlight that never runs out, and stamina is unlimited.
- **Health regenerates** once you have gone 8 seconds without taking damage.
- **Cabin sieges.** Doors can be **barred** from either side (`R`). When its prey is inside a cabin, the skinwalker walks around to the weakest way in and **smashes through doors and windows**: it rears up and slams the door, or reaches through the window and rips the boards off. Doors and windows show the damage as cracks, splinters, missing planks, shattered glass and boards hanging off one nail. Close to giving way, they shake on their own and the HUD flashes a warning. When a window breaks it climbs in, and a smashed door just lets it walk in. Shoot it (it runs off) and trap it (it's stunned) until dawn, when the island repairs every door and window. Bullets go through doors and boarded windows.
- **One last life.** A turned hunter who gets killed comes back as a normal hunter, but only once. Die again and you're out: you watch the other hunters in third person (click to switch). If no hunters are left, the skinwalkers win.
- **Chase music.** Procedural music (heartbeat kick, bass, stabs, tremolo strings) starts at night and gets faster and heavier as the skinwalker gets closer or breaks in. `M` toggles it.

## Controls

| Key | Action |
| --- | --- |
| WASD | move |
| Shift | sprint (hold breath while scoped) |
| Space / C | jump / toggle crouch (a deer grazes) |
| Left mouse | fire (monster form: claw) |
| Right mouse or V | scope: click to toggle, or hold |
| Mouse wheel | scope zoom 2x–16x (with a rangefinder) |
| E | place bear trap (up to 3 active) |
| R | bar / unbar the nearest door |
| F | flashlight |
| Q | shapeshift between hunter and deer (turned players, daytime) |
| Tab / T | scoreboard / chat |
| M | music on / off |
| Click / Space | next hunter (while spectating) |

## Run locally

```bash
npm install
npm start
# open http://localhost:3000 in two or more browser tabs
```

## Deploy on Render

1. Push this folder to a GitHub repository.
2. In Render, choose **New → Blueprint** and pick the repo. `render.yaml` sets up a free Node web service.
   Or choose **New → Web Service** with build command `npm install` and start command `npm start`.
3. Share the `https://<name>.onrender.com` URL. WebSockets use the same origin (`wss://`), so you don't need to configure anything else.

On the free plan, Render puts the service to sleep when nobody is using it. The first visit after that takes about 30 seconds to wake it up.

## Project layout

```
server.js            authoritative game server: deer AI, skinwalker AI, day/night, hits, traps
shared/world.js      deterministic island (terrain, cabins, trees, collisions), used by server AND client
public/index.html    menu + HUD
public/js/main.js    client: input, movement, shooting, networking, HUD
public/js/world3d.js terrain, water, forest, sky, lighting
public/js/models.js  low-poly deer, hunters, skinwalker, rifle, traps, cabins
public/js/audio.js   synthesized WebAudio sound effects
```

Gameplay numbers (day length, misses before night, damage, skinwalker speed, how often it eats, infection length and more) are in the `CFG` block at the top of `server.js`.

To try the infection quickly, shorten the cycle with environment variables:

```bash
DAY_SECONDS=60 NIGHT_SECONDS=30 INFECTION_DAYS=1 npm start
```

`MATCH_RESET` sets the pause between matches. `SWI_DEBUG=1` tells clients which deer is the skinwalker, for testing only; never set it on a real server.
