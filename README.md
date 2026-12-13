# Thorntide Tactics

[![make.fun competition](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/m1651/makefun-best-turn-based-tactics-game/rank.svg)](https://make.fun/leaderboard)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/m1651/makefun-best-turn-based-tactics-game/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)

A complete turn-based tactics battle in a handful of static files. Five
souls land west of a tidal channel; seven of the Ashen Company hold the
east bank and the Tidefort. Cross the causeway, use the thornwood for
cover, and seize the fort — or rout them all.

## How to play

1. Click a squad member. Blue tiles show everywhere they can walk this
   turn (thornwood and high rocks cost 2 movement; tidewater is
   impassable; enemies block your path).
2. Click a tile to move there. Red corner-ticks show your strike range,
   and red rings mark enemies you can actually hit.
3. Click a target to see the **damage preview**: damage, hit chance,
   splash victims, and the counterattack you would eat. Confirm, or back
   out and choose differently.
4. Each squad member acts once per turn. Press **End Turn** (or Space)
   and the Ashen Company answers, one unit at a time.
5. **Win** by seizing the Tidefort (end a unit's action on it) or
   defeating all seven Ashen. **Lose** if your whole squad falls.

Keyboard: arrow keys move the cursor, Enter selects/confirms, Esc steps
back, Space or E ends the turn, M mutes.

## Your squad

- **Bram, knight** — armoured anchor, heavy close-range hits.
- **Wren, archer** — range 2–3, but cannot counter adjacent attacks.
- **Solace, storm mage** — blasts splash damage onto neighbours.
- **Maren, tide healer** — restores 10 HP at range 1–2.
- **Tamsin, thorn rider** — 7 movement; built to rush the Tidefort.

## Features

- 12×9 hand-built island map: meadow, thornwood (cover), high rocks
  (+range), tidewater, a causeway chokepoint, and the Tidefort objective.
- Full tactics loop: movement-range and strike-range overlays, terrain
  defence/evasion, damage previews with counterattack forecasts, splash
  damage, healing, misses with reasons ("Missed — thornwood cover!").
- Readable enemy AI: advances, gangs up on the wounded, prefers finishing
  blows, and takes cover — animated unit by unit in the enemy phase.
- Phase banners, turn counter, roster strip showing who has acted,
  battle log, floating damage numbers, HP bars, victory/defeat screens
  with battle statistics.
- Synthesised WebAudio sound effects (no audio files) with a mute toggle.
- Zero network requests, zero dependencies, zero build step: open
  `game/index.html` through any static file server and play.
- Deterministic seeds via `?seed=N`; staged screenshot scenes via
  `?shot=cover|title|enemy|victory&seed=1` (see `shots.json`).

## Layout

- `game/index.html` — page shell; scales the 1280×800 canvas to fit.
- `game/src/data.js` — terrain, map, classes, rosters.
- `game/src/state.js` — battle state, seeded RNG, screenshot staging.
- `game/src/pathfinding.js` — movement ranges and strike reach.
- `game/src/combat.js` — previews, hit rolls, counters, win/lose.
- `game/src/ai.js` — Ashen Company decision-making.
- `game/src/render.js` — all canvas drawing and button geometry.
- `game/src/audio.js` — WebAudio bleeps.
- `game/src/main.js` — input, phase sequencing, animation.
- `main.ts` — packaging entry point for the competition harness.

## License

MIT — see `LICENSE`.
