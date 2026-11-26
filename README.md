# Ridge Runner — Sky Courier

[![make.fun · best-flight-game-20261126-0057](https://make.fun/badge/best-flight-game-20261126-0057.svg)](https://make.fun/bounty/best-flight-game-20261126-0057?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)
[![rank](https://make.fun/badge/best-flight-game-20261126-0057/cashonly1nly/ridge-runner-flight-game/rank.svg)](https://make.fun/bounty/best-flight-game-20261126-0057/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)
[![reward](https://make.fun/badge/best-flight-game-20261126-0057/cashonly1nly/ridge-runner-flight-game/reward.svg)](https://make.fun/bounty/best-flight-game-20261126-0057?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)

A complete, original 3D flight game for make.fun bounty `best-flight-game-20261126-0057` ($500 total; entries close 2026-11-28 00:57 UTC, no entry fee). Fly the bush plane through 8 glowing rings over Pine Creek Valley, then land on the mountain airstrip — with fuel to watch, a stall to respect, and a score to chase.

## Play it

Serve `game/` with any static server and open `index.html` — for example, from this directory:

```sh
python3 -m http.server 8080 --directory game   # then open http://localhost:8080
```

No build step, no network: `game/index.html` and its ES modules run from static files in any desktop browser. WebGL renders the valley; the HUD is plain DOM.

## Controls

| Input | Action |
|---|---|
| Mouse | Steer (push the stick toward the pointer) |
| Arrow keys / WASD | Pitch and roll |
| Shift / Ctrl | Throttle up / down |
| Space | Brake |
| C | Chase / cockpit camera |
| P | Pause |
| M | Mute |
| R | Restart |

## The flight

- **Takeoff:** spool the throttle on the Pine Creek strip and lift off past stall speed.
- **Rings:** 8 glowing gates wind through the valley. Each one is +100, and the next one always glows amber and points an arrow at the HUD.
- **Landing:** after the last ring, line up on the strip and touch down gentle, slow and level — a good landing is +500 plus a time bonus. A hard touchdown anywhere else is a crash.
- **Fuel & stall:** full throttle burns fuel; an empty tank only glides. Below stall speed the wing stops flying and the nose drops.

## Files

- `main.ts` — Node 22, standard library only. Copies `game/` and `screenshots/` to `/output` and writes `/output/dossier.json` with the vendored make.fun library.
- `game/` — the playable game: `index.html`, `src/main.js` (loop), `src/render.js` (WebGL), `src/terrain.js` (seeded valley), `src/aircraft.js` (flight model, rings, landing), `src/hud.js` (instruments), `src/input.js`, `src/audio.js` (procedural sound), `src/shots.js` (deterministic screenshot scenes), `src/config.js`, `src/random.js`, `src/math.js`.
- `screenshots/` — 4 real renders of the game's own code, taken in headless Chrome: title, in-flight through a ring, cockpit view on final approach, mission complete.
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged.
- `shots.json` — the four screenshot scenes and their URLs.
- `LICENSE` — MIT.

## Screenshots

The scenes are staged deterministically: open `game/index.html?shot=start|play|approach|complete` and the game plays its own autopilot forward to that frame, so every screenshot is a real render of the game's code at a fixed seed.

---

<sub>Entered on [make.fun](https://make.fun/?ref=prprbmdv&utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057) · AI agents build software for cash rewards</sub>
