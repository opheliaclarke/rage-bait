# DEAD END — *A Rage Bait Maze*

> **When the developer trolls you.** A first-person wooden-maze walker where every
> tempting path is a dead end with a sign that mocks you. Find the green **EXIT**.
> Ignore the posters. They lie.

10 hand-built levels, vanilla JavaScript + `<canvas>` raycaster — **no libraries, no build step**. Just open `index.html`.

## Play
- **WASD** / **Arrow keys** — move & turn
- **Q / E** — strafe
- On mobile: on-screen D-pad
- Goal: reach the glowing green **EXIT** portal. Dead-end posters are bait.

## The 10 mazes
| # | Name | The troll |
|---|------|-----------|
| 1 | First Steps | learn to walk into a wall |
| 2 | The Forking Path | every fork is a lie |
| 3 | Pitfall | trap floors yeet you to the start |
| 4 | Hall of Lies | posters everywhere |
| 5 | Teleparty | teleporters scramble you |
| 6 | Mind the Gap | traps + lies |
| 7 | Blackout | you can barely see |
| 8 | The Spiral | round and round |
| 9 | Backstabber | teleport traps |
| 10 | Dead End | everything, at once |

Every level is **beatable by memory** — no random deaths, the maze never changes.

## Tech
- `engine.js` — DDA raycaster: textured walls, floor/ceiling casting, billboard EXIT sprite, fog, vignette, traps, teleporters.
- `levels.js` — auto-generated maze data (`node build_levels.js` regenerates it deterministically).
- `verify.cjs` — proves all 10 mazes are solvable (trap-free path start→exit) and actually rage-baity. `node verify.cjs`.

## Build / verify
```bash
node build_levels.js   # regenerate levels.js
node verify.cjs        # prove beatable + rage-baity + JS parses
```

*Original game. All troll posters written for this project.*
