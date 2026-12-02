# Amberline Grand Prix

[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/isnames2/best-racing-game-20261202-2000/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/isnames2/best-racing-game-20261202-2000/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

An original 2D canvas racing game for the make.fun **best-racing-game-20261202-2000** bounty: three laps of the Amberline Circuit against three rivals, with a start-lights countdown, boost pads, drifting, and a finish that actually finishes.

## The game

**Amberline Grand Prix** — a top-down circuit racer, pure hand-written JavaScript, no library, no network. Open `game/index.html` in desktop Chrome (or serve `game/` with any static server) and drive.

- **The circuit:** a 4 km loop with a shape you can remember — a long start straight, a climbing right-hander, a fast top straight, an S-curve complex that punishes late braking, a chicane, and a final corner back onto the straight. A minimap always shows where you are on it.
- **The race:** 3 laps, 4 cars, grid start behind three rivals. Lap counter, race time, last and best lap, live position (P1–P4) with the gap to the leader, and a big speed readout. The chequered line ends the race and the results table shows everyone's time.
- **The driving:** steering that goes light at speed, so the S-curves reward braking early; Space is a handbrake for drifting (skid marks and smoke included); glowing boost pads on the straights give a 1.2 s shove. Grass is slow, the tyre stacks are not soft.
- **The cars:** three cars to pick — **Comet** (balanced), **Viper** (fastest, loosest), **Badger** (grips hardest, tops out early) — against three rivals with their own pace: **Vex**, **Juno** and **Pip**. The rivals rubber-band gently, so the field stays close for all three laps.
- **The sound:** everything is synthesised with WebAudio — engine hum that follows your speed, tyre hiss when you slide, countdown beeps, a boost whoosh and a finish fanfare. No audio files. `M` mutes.

## Controls

| Key | Action |
| --- | --- |
| Arrows / WASD | Steer, accelerate, brake / reverse |
| Space | Handbrake (drift) |
| P | Pause |
| M | Mute |
| R | Restart the race |
| Mouse | Pick a car, click START RACE |

## Layout

```
game/
  index.html        the page (loads src/main.js as a module)
  src/
    track.js        the Amberline Circuit spline, curvature, boost pads
    car.js          car physics (drift, grip, boost) and the car roster
    opponents.js    the AI rivals: racing line, corner speed, rubber band
    input.js        keyboard + mouse
    audio.js        WebAudio synth: engine, skid, beeps, fanfare
    render.js       track, cars, skid marks, HUD, minimap, menus
    main.js         the race: states, laps, timing, positions, screenshots
main.ts             hands the game in (copies game/ + screenshots/, writes dossier.json)
vendor/makefun-game.ts   the kit's dossier library, unchanged
screenshots/       real renders of the game in a browser
```

## Play it

```sh
cd game && python3 -m http.server 8080
# open http://localhost:8080/
```

## License

MIT — see `LICENSE`.
