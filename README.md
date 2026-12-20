# Skinwalker Island

A multiplayer, first-person deer hunting game built with **three.js** and a **Node.js WebSocket** server.

Hunters are stranded on an island with two big cabins. Each hunter has a sniper rifle with infinite ammo and bear traps. You can work together or shoot each other. One of the deer is a **skinwalker** in disguise, and its bite turns other deer into more of them.

## Rules

- **Day:** one of the **80 deer** is the skinwalker. Shoot it in deer form to kill it. When **no skinwalker is left**, killed or captured, the match is won: every hunter sees **YOU SURVIVED**, and a new hunt starts 15 seconds later.
- Each *real* deer killed during the day is a **wrong kill**. After **4 wrong kills**, night falls immediately.
- Night also comes on its own when the day timer runs out (5 min day, 2 min night).
- **Night:** the skinwalker sheds its disguise and hunts the nearest hunter. It can't be killed:
  - **shoot it** to make it run away for a few seconds
  - get it to step in a **bear trap** to stun it
- **It bites by day.** When no hunter is looking at it, a skinwalker stalks a real deer, bites its neck and drinks (once per day each). If anyone looks its way, it stops and acts like a normal deer. The bitten deer walks away with an open wound and leaves a trail of blood drops.
  - A bitten deer is **still just a deer**: shooting it is a wrong kill.
  - After **one night** it becomes **another skinwalker**, and everyone is told how many there are now. There are never more than 5.
  - If the last skinwalker is eliminated before that, the bitten deer recover.
- **Infected hunters.** A hunter wounded by a skinwalker who survives **3 dawns** turns into one, and everyone is told how many skinwalkers there are now (but not who). A turned hunter:
  - by day can look like a hunter or **shapeshift into a deer** (`Q`). Other players see an ordinary deer. Shooting that deer kills them and lifts the curse.
  - by night becomes a **monster**: claws (`LMB`) deal 34 damage and infect whoever survives. Bullets only stagger them and traps stun them. They can see in the dark.
  - Dying in any form lifts the curse, and so does dying while infected.
- **Catching one alive:**
  1. **Butcher** a dead deer (hold `G`) for 2 pieces of meat. You can carry 4.
  2. **Poison** a piece (hold `X`).
  3. **Bait** one of the bear traps with it (hold `G`). At night a skinwalker that smells it goes for the bait instead of the hunters, unless a hunter is right next to it. Raw meat works as a lure too, but nothing more.
  4. The poison doesn't kill. It keeps hunting, and still runs away when shot, until the poison works about 20 seconds later and it **collapses** for 45 seconds.
  5. Take the **rope** that hangs in one of the two cabins (hold `G`) and **tie it up** while it is down (hold `G`).
  6. **One hunter has to keep looking at it until dawn**, from up to 40 m and with nothing in the way. Then it is captured for good. If everyone looks away the rope strains and, after a few seconds, **snaps**: it escapes, and no skinwalker falls for the bait again for the rest of the match.
- **Everything is solid.** Hunters, deer and skinwalkers have bodies as long as they look: heads, antlers, legs and rifle barrels stay out of walls, furniture, trunks, rocks, bushes and each other. Close to a wall the rifle points up and you can't aim. Skinwalkers go down on all fours under low branches, on the porch and indoors, and squeeze through windows lying flat. Only leaves are soft.
- **Two kinds of night.** When night falls by itself, the skinwalker feeds on the herd first, for about a quarter of a minute, and only then comes looking for the hunters. If it sees you, hears you within 55 m or gets shot, it comes at once. After 4 wrong kills it hunts you straight away. It makes no sound but its breathing, and it screams when it finds someone.
- **The chimney** is its last resort: when a barred cabin holds for too long, or the hunters keep watching the way in, it climbs over the roof and comes down the fireplace. Soot falling into the fire is the warning. Watch the back wall and it won't try.
- Bear traps also catch other hunters (25 damage, and they can't move for 3 seconds). Your own traps don't catch you.
- Day tells: the skinwalker never grazes, it stops to stare at hunters, it ignores gunshots, and it bolts unnaturally fast if you get close, with its tail down (a real deer raises it). Through the scope you can also see it is wearing a hide that doesn't fit: ribs and spine showing, a neck that is too long and stitched, swollen knees, forward-facing eyes and a mouth with too many teeth. Turned hunters in deer form have none of that.
- **How it fights.** It shows every blow before it lands. Up close an arm goes up and comes down a third of a second later: step aside or back and it misses. After three quick swipes it backs off for a moment and circles. It is slightly faster than you, so running in a straight line only buys time. From 5 to 15 m, in the open, it crouches, snarls and **leaps** at where you are standing; if it misses it sprawls for a moment. It drops to all fours to run, swerves when you are watching it come, and makes no sound when you are not.
- Every hunter has a wide flashlight that never runs out, and stamina is unlimited.
- **Health regenerates** once you have gone 8 seconds without taking damage.
- **Cabin sieges.** Doors can be **barred** from either side (`R`). When its prey is inside a cabin, the skinwalker walks around to the weakest way in and **smashes through doors and windows**: it rears up and slams the door, or reaches through the window and rips the boards off. Doors and windows show the damage as cracks, splinters, missing planks, shattered glass and boards hanging off one nail. Close to giving way, they shake on their own and the HUD flashes a warning. When a window breaks it climbs in, and a smashed door just lets it walk in. Shoot it (it runs off) and trap it (it's stunned) until dawn, when the island repairs every door and window. Bullets go through doors and boarded windows.
- **Two storeys.** Both cabins have an upper floor, reached by the stairs at the back. Up there you are harder to reach, but it is also harder to get out and drive the skinwalker off with a shot.
- **Wardrobes.** Each cabin has a wardrobe, one downstairs and one upstairs. Step up to it and press `R` (on the phone: **Hide**) to shut yourself in and watch the room through the slats; `R` again gets you out. A skinwalker that didn't see you get in loses you: it searches the cabin for a while, then gives up and leaves, and the chase music stops. If it saw you get in, it tears the doors open and drags you out.
- **Indoors it is not held to the floor.** Inside a cabin a skinwalker stalks the rooms stooped on two legs, crawls, or runs along the walls like a spider, changing every few seconds. Its hands and hooves stay planted where they land: every gait is paced to its speed, so nothing slides or floats.
- **It looks in.** Before it breaks in, the skinwalker walks around the cabin and puts its face to the windows, and climbs the outside walls like a spider to look into the upper ones. If it sees you inside, it flies into a rage (the screen reads **IT SEES YOU**): it smashes every window it can reach, upstairs and down, faster and harder, to get in.
- **The tape.** The whole hunt looks like a found VHS tape: grain, tracking lines, a REC counter, and a picture that tears when something is close. At nightfall an emergency broadcast cuts in, each dawn is a new tape, and every so often a frame flashes by that should not be there.
- **What it looks like.** The original skinwalker wears a human skull gone wrong, with a deer's antlers forced out through the temples. Deer it turned keep the deer skull, and are noticeably smaller.
- **One last life.** A turned hunter who gets killed comes back as a normal hunter, but only once. Die again and you're out: you watch the other hunters in third person (click to switch). If no hunters are left, the skinwalkers win.
- **Chase music.** When a skinwalker is after you (it has found you, it is close, it hurts you or breaks in), `public/audio/chase.mp3` plays from the start, pitched down, and then only its most harrowing stretch loops until the chase is over. The rest of the night is silent but for the island. Its scream (`public/audio/scream.mp3`) is heard when it finds you and when it leaps. Until the files load, a procedural score and scream stand in. `M` toggles the music.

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
| G (hold) | butcher a dead deer / bait a trap / take the rope / tie up a skinwalker |
| X (hold) | poison a piece of meat |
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
public/js/surface.js  procedural textures, foliage, grass wind and the colour grade
public/js/creatures.js deer, skinwalkers, claws, carcass remains, meat and rope
public/js/shapes.js  smooth lofted shapes the creatures are sculpted from
public/js/models.js  low-poly hunters, rifle, traps, cabins
public/js/audio.js   WebAudio sound effects, chase music and scream
public/js/vhs.js     the found-tape look: grain, tracking, REC counter, glitches, emergency broadcast
public/audio/        chase.mp3 (chase music), scream.mp3 (skinwalker scream)
```

Gameplay numbers (day length, misses before night, damage, skinwalker speed, how often it bites, poison and rope timings, infection length and more) are in the `CFG` block at the top of `server.js`.

To try the infection quickly, shorten the cycle with environment variables:

```bash
DAY_SECONDS=60 NIGHT_SECONDS=30 INFECTION_DAYS=1 npm start
```

`MATCH_RESET` sets the pause between matches, `HUNT_FIRST` how many seconds pass before the first bite and `POISON_DELAY` how long the poison takes to work. `SWI_DEBUG=1` tells clients which deer are skinwalkers, for testing only; never set it on a real server.
