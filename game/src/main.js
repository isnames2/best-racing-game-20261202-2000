// main.js — Amberline Grand Prix: the race itself. A state machine (title,
// countdown, racing, finished) owns the cars, the laps, the timing and the
// positions; the modules do the track, the physics, the rivals, the input,
// the sound and the drawing. Start the race from the title screen, drive
// three laps, and mind the S-curves.
//
// Shot mode (?shot=1..4) stages a finished-looking moment of the race for
// screenshots: it places the cars mid-race and pre-steps the physics, so the
// frame is a real render of the game in motion. Autodrive (?autodrive=1)
// lets the player car drive itself, for a hands-free demo.

import { buildTrack, nearestSample, pointAtProgress, isOnRoad, BOOST_PADS, boostPadPosition } from './track.js';
import { RaceCar, CAR_DEFS } from './car.js';
import { AiDriver, makeRivals } from './opponents.js';
import { Input } from './input.js';
import { SoundEngine } from './audio.js';
import { Renderer } from './render.js';

const TOTAL_LAPS = 3;
const VIEW_W = 1280;
const VIEW_H = 720;

const params = new URLSearchParams(window.location.search);
const SHOT = Number(params.get('shot') || 0);
const AUTODRIVE = params.get('autodrive') === '1';

class AmberlineGame {
  constructor() {
    this.canvas = document.getElementById('game');
    this.canvas.width = VIEW_W;
    this.canvas.height = VIEW_H;
    this.track = buildTrack();
    this.input = new Input(this.canvas);
    this.sound = new SoundEngine();
    this.renderer = new Renderer(this.canvas, this.track);
    this.carDefs = CAR_DEFS;
    this.selectedCar = 'comet';
    this.screen = 'title';
    this.raceTime = 0;
    this.lap = 1;
    this.lapStart = 0;
    this.lastLapMs = 0;
    this.bestLapMs = 0;
    this.position = 4;
    this.gapText = '';
    this.banner = '';
    this.bannerTime = 0;
    this.countdown = 3;
    this.countdownClock = 0;
    this.lastBeep = 4;
    this.paused = false;
    this.playerFinished = false;
    this.allCars = [];
    this.playerCar = null;
    this.drivers = [];
    this.progressOf = new Map();
    this.boostCooldown = new Map();
    this.lastTime = 0;
    this.shotStaged = false;

    this.input.canvas.addEventListener('pointerdown', () => this.sound.ensure(), { once: false });
    window.addEventListener('keydown', () => this.sound.ensure());
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
    if (SHOT >= 1 && SHOT <= 4) this.stageShot(SHOT);

    // A small read-only window for play-testing and screenshots.
    window.__amberline = {
      snapshot: () => ({
        screen: this.screen,
        lap: this.lap,
        speedKmh: this.playerCar ? this.playerCar.speedKmh : 0,
        heading: this.playerCar ? this.playerCar.heading : 0,
        x: this.playerCar ? Math.round(this.playerCar.x) : 0,
        y: this.playerCar ? Math.round(this.playerCar.y) : 0,
        position: this.position,
        raceTime: this.raceTime,
        finished: this.playerFinished,
        playerProgress: this.progressOf.get(this.playerCar) || 0,
        cars: this.allCars.map((c) => ({ name: c.def.name, progress: this.progressOf.get(c) || 0, speed: c.speedKmh, heading: +c.heading.toFixed(2), x: Math.round(c.x), y: Math.round(c.y) })),
      }),
    };
  }

  // ---- race setup ----

  startRace() {
    this.allCars = [];
    this.drivers = [];
    this.progressOf = new Map();
    this.boostCooldown = new Map();
    this.raceTime = 0;
    this.lap = 1;
    this.lapStart = 0;
    this.lastLapMs = 0;
    this.bestLapMs = 0;
    this.playerFinished = false;
    this.banner = '';
    this.bannerTime = 0;

    // Grid: four cars in two rows behind the line, player at the back.
    const grid = [
      { defKey: 'vex', player: false, row: 0, side: -1 },
      { defKey: 'juno', player: false, row: 0, side: 1 },
      { defKey: 'pip', player: false, row: 1, side: -1 },
      { defKey: this.selectedCar, player: true, row: 1, side: 1 },
    ];
    for (const slot of grid) {
      const car = new RaceCar(slot.defKey, slot.player);
      const back = 26 + slot.row * 46;
      const ahead = pointAtProgress(this.track, 1 - back / this.track.length);
      const nx = -Math.sin(ahead.heading);
      const ny = Math.cos(ahead.heading);
      car.place(ahead.x + nx * slot.side * 26, ahead.y + ny * slot.side * 26, ahead.heading);
      this.allCars.push(car);
      this.progressOf.set(car, 0);
      if (slot.player) this.playerCar = car;
      else this.drivers.push(new AiDriver(car, makeRivals().find((r) => r.defKey === slot.defKey).skill));
    }
    this.screen = 'countdown';
    this.countdown = 3;
    this.countdownClock = 0;
    this.lastBeep = 4;
    this.sound.ensure();
  }

  // ---- per-frame ----

  loop(now) {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000 || 0.016));
    this.lastTime = now;
    // Shot mode freezes the staged moment: the frame is the screenshot.
    if (SHOT > 0 && this.shotStaged) {
      this.render();
      return;
    }
    if (this.paused) {
      // Unpause is handled here because update() does not run while paused.
      if (this.input.isDown('KeyP')) {
        this.paused = false;
        this.input.keys.delete('KeyP');
      }
      this.render();
      return;
    }
    this.update(dt);
    this.render();
  }

  update(dt) {
    if (this.screen === 'title') {
      this.updateTitle();
      return;
    }
    if (this.screen === 'countdown') {
      this.countdownClock += dt;
      const step = Math.floor(this.countdownClock);
      const shown = 3 - step;
      if (shown !== this.lastBeep && shown >= 0) {
        this.lastBeep = shown;
        this.sound.countdownBeep(shown === 0);
      }
      this.countdown = shown;
      if (this.countdownClock >= 3.4) {
        this.screen = 'racing';
        this.lapStart = 0;
        this.raceTime = 0;
        this.sound.countdownBeep(true);
      }
      return;
    }
    if (this.screen === 'racing' || this.screen === 'finished') {
      this.raceTime += dt;
      this.updateRace(dt);
      if (this.screen === 'racing') this.updatePlayerInput(dt);
      if (this.input.isDown('KeyP')) {
        this.paused = true;
        this.input.keys.delete('KeyP');
      }
      if (this.input.isDown('KeyM')) {
        this.sound.setMuted(!this.sound.muted);
        this.input.keys.delete('KeyM');
      }
      if (this.input.isDown('KeyR')) {
        this.input.keys.delete('KeyR');
        this.startRace();
      }
    }
    if (this.bannerTime > 0) {
      this.bannerTime -= dt;
      if (this.bannerTime <= 0) this.banner = '';
    }
    const p = this.playerCar;
    if (p) this.sound.updateEngine(Math.min(1, Math.abs(p.speed) / 70), p.skidding, this.screen === 'racing');
  }

  updateTitle() {
    // A lone car laps the circuit behind the menu, so the title sits on a
    // living track rather than a still image.
    if (!this._idle) {
      const car = new RaceCar('comet', true);
      const p = pointAtProgress(this.track, 0.02);
      car.place(p.x, p.y, p.heading);
      car.speed = 40;
      car._sample = Math.round(0.02 * this.track.samples.length);
      car._raw = car._sample;
      this._idle = { car, driver: new AiDriver(car, 0.8) };
    }
    const idle = this._idle;
    const near = nearestSample(this.track, idle.car.x, idle.car.y, idle.car._sample || 0);
    const input = idle.driver.drive(1 / 60, this.track, near.index, 0);
    idle.car.step(1 / 60, input, isOnRoad(this.track, near.index, idle.car.x, idle.car.y));
    idle.car._sample = near.index;
    // Car select cards.
    const cards = [
      { key: 'comet', x: 290 },
      { key: 'viper', x: 560 },
      { key: 'badger', x: 830 },
    ];
    for (const card of cards) {
      if (this.input.clickedIn(card.x - 120, 268, 240, 150)) this.selectedCar = card.key;
    }
    if (this.input.clickedIn(VIEW_W / 2 - 150, 486, 300, 64) || this.input.confirmPressed) {
      this.input.clearClicks();
      this.startRace();
    }
  }

  updatePlayerInput() {
    // The player drives with keys; autodrive hands the wheel to the AI.
    const p = this.playerCar;
    if (!p || p.finished) return;
    // Autodrive reuses one driver, so its racing line stays steady.
    if (!this._autoDriver) this._autoDriver = new AiDriver(p, 0.9);
    const input = AUTODRIVE
      ? this._autoDriver.drive(0, this.track, this.sampleIndexOf(p), this.progressOf.get(p) || 0)
      : this.input.drivingInput();
    const near = nearestSample(this.track, p.x, p.y, this.sampleIndexOf(p));
    const onRoad = isOnRoad(this.track, near.index, p.x, p.y);
    const prevX = p.x;
    const prevY = p.y;
    p.step(1 / 60, input, onRoad);
    this.noteSkids(p, prevX, prevY);
    this.noteBoost(p, near.index);
  }

  updateRace(dt) {
    // Rivals drive, everyone advances, laps and positions are tallied.
    for (const driver of this.drivers) {
      const car = driver.car;
      if (car.finished) continue;
      const idx = this.sampleIndexOf(car);
      const near = nearestSample(this.track, car.x, car.y, idx);
      const input = driver.drive(dt, this.track, near.index, this.progressOf.get(this.playerCar) || 0);
      const prevX = car.x;
      const prevY = car.y;
      car.step(dt, input, isOnRoad(this.track, near.index, car.x, car.y));
      this.noteSkids(car, prevX, prevY);
      this.noteBoost(car, near.index);
      this.trackProgress(car, near.index);
    }
    if (this.screen === 'racing') {
      const p = this.playerCar;
      if (!p.finished) {
        const near = nearestSample(this.track, p.x, p.y, this.sampleIndexOf(p));
        this.trackProgress(p, near.index);
      }
      this.updatePositions();
      this.checkFinish();
    }
    this.resolveCarCollisions();
    this.renderer.updateParticles(dt);
  }

  sampleIndexOf(car) {
    return car._sample || 0;
  }

  trackProgress(car, sampleIndex) {
    const count = this.track.samples.length;
    const prev = car._sample || 0;
    car._sample = sampleIndex;
    // Forward wrap past the line: the sample index jumps from near the end
    // of the loop back to near the start. Only count it as a lap when the
    // car really crossed, not when it reverses across the line.
    let delta = sampleIndex - prev;
    if (delta < -count / 2) delta += count;
    if (delta > count / 2) delta -= count;
    car._raw = (car._raw || 0) + delta;
    const progress = (((car._raw % count) + count) % count) / count;
    const lapsDone = Math.floor(((car._raw || 0) + count) / count) - 1;
    const prevLaps = car._laps || 0;
    if (lapsDone > prevLaps) {
      car._laps = lapsDone;
      if (car.isPlayer) this.onPlayerLap(lapsDone);
      else if (lapsDone >= TOTAL_LAPS && !car.finished) {
        car.finished = true;
        car.finishTime = this.raceTime;
      }
    }
    this.progressOf.set(car, progress);
  }

  onPlayerLap(lapsDone) {
    const lapMs = (this.raceTime - this.lapStart) * 1000;
    this.lastLapMs = lapMs;
    if (!this.bestLapMs || lapMs < this.bestLapMs) this.bestLapMs = lapMs;
    this.lapStart = this.raceTime;
    if (lapsDone >= TOTAL_LAPS) {
      this.playerCar.finished = true;
      this.playerCar.finishTime = this.raceTime;
      this.playerFinished = true;
      this.screen = 'finished';
      this.banner = '';
      this.sound.fanfare();
    } else {
      this.lap = lapsDone + 1;
      this.banner = lapsDone + 1 === TOTAL_LAPS ? 'FINAL LAP!' : `LAP ${lapsDone + 1}`;
      this.bannerTime = 2.5;
    }
  }

  updatePositions() {
    // Rank by total race distance: laps completed, then progress on the lap.
    const scored = this.allCars.map((c) => ({
      car: c,
      total: (c._laps || 0) * this.track.length + (this.progressOf.get(c) || 0) * this.track.length,
    }));
    scored.sort((a, b) => b.total - a.total);
    this.position = scored.findIndex((s) => s.car === this.playerCar) + 1;
    const leader = scored[0];
    const me = scored.find((s) => s.car === this.playerCar);
    if (this.position === 1) {
      const second = scored[1];
      this.gapText = `lead +${((leader.total - second.total) / 66).toFixed(1)}s`;
    } else {
      this.gapText = `gap ${(leader.total - me.total) / 66 < 10 ? ((leader.total - me.total) / 66).toFixed(1) : Math.round((leader.total - me.total) / 66)}s`;
    }
  }

  checkFinish() {
    // The race ends when the player finishes, or when every rival has.
    if (this.playerFinished) return;
    if (this.allCars.every((c) => c.finished)) {
      this.screen = 'finished';
      this.playerFinished = false;
    }
  }

  resolveCarCollisions() {
    // Simple circle push-apart so cars cannot drive through each other.
    for (let i = 0; i < this.allCars.length; i++) {
      for (let j = i + 1; j < this.allCars.length; j++) {
        const a = this.allCars[i];
        const b = this.allCars[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const min = 44;
        if (d > 0.01 && d < min) {
          const push = (min - d) / 2;
          const ux = dx / d;
          const uy = dy / d;
          a.x -= ux * push;
          a.y -= uy * push;
          b.x += ux * push;
          b.y += uy * push;
        }
      }
    }
  }

  noteSkids(car, prevX, prevY) {
    if (!car.skidding) return;
    // Two rear-wheel marks, laid from where the wheels were to where they are.
    const bx = Math.cos(car.heading);
    const by = Math.sin(car.heading);
    const px = -by;
    const py = bx;
    for (const side of [-9, 9]) {
      this.renderer.addSkidMark(
        prevX - bx * 20 + px * side, prevY - by * 20 + py * side,
        car.x - bx * 20 + px * side, car.y - by * 20 + py * side,
      );
    }
    this.renderer.addSmoke(car.x - bx * 22, car.y - by * 22, false);
  }

  noteBoost(car, sampleIndex) {
    const now = this.raceTime;
    const last = this.boostCooldown.get(car) || -10;
    if (now - last < 2) return;
    for (const pad of BOOST_PADS) {
      const p = boostPadPosition(this.track, pad);
      if (Math.hypot(car.x - p.x, car.y - p.y) < 42) {
        car.boostTime = 1.2;
        this.boostCooldown.set(car, now);
        if (car.isPlayer) this.sound.boostWhoosh();
        this.renderer.addSmoke(car.x, car.y, true);
        break;
      }
    }
  }

  // ---- rendering ----

  render() {
    if (this.screen === 'title') {
      this.renderer.drawWorld(this.idleScene());
      this.renderer.drawTitle(this);
      return;
    }
    this.renderer.drawWorld(this);
    if (this.screen === 'countdown') this.renderer.drawStartLights(this.countdown);
    else if (this.screen === 'racing' || this.screen === 'finished') this.renderer.drawHud(this);
    if (this.screen === 'finished') this.renderer.drawResults(this);
    if (this.paused) this.renderer.drawPaused();
  }

  /** A slow camera drift over the circuit behind the title screen. */
  idleScene() {
    if (!this._idle) {
      const car = new RaceCar('comet', true);
      const p = pointAtProgress(this.track, 0.02);
      car.place(p.x, p.y, p.heading);
      car.speed = 40;
      car._sample = Math.round(0.02 * this.track.samples.length);
      car._raw = car._sample;
      this._idle = { car, driver: new AiDriver(car, 0.8) };
    }
    const c = this._idle.car;
    return {
      playerCar: c,
      allCars: [c],
      raceTime: (Date.now() / 1000) % 100,
      lap: 1,
      position: 1,
      gapText: '',
      banner: '',
    };
  }

  // ---- screenshot staging ----

  stageShot(n) {
    // Build the race, then run the physics forward without rendering, so the
    // screenshot is a real moment of a race already in motion.
    this.startRace();
    this.screen = 'racing';
    const placeAt = (car, progress, speed, laps, lateral) => {
      const p = pointAtProgress(this.track, progress);
      const lat = lateral !== undefined ? lateral : (Math.random() - 0.5) * 40;
      const nx = -Math.sin(p.heading);
      const ny = Math.cos(p.heading);
      car.place(p.x + nx * lat, p.y + ny * lat, p.heading);
      car.speed = speed;
      car._sample = Math.round(progress * this.track.samples.length) % this.track.samples.length;
      // _raw counts every sample crossed since the start, laps included, so
      // the lap tally and the progress agree.
      car._laps = laps;
      car._raw = car._sample + laps * this.track.samples.length;
      this.progressOf.set(car, progress);
    };
    if (n === 1) {
      // Cover: lap 2, chasing the leader into the S-curves at speed.
      this.lap = 2;
      this.lapStart = 0;
      this.raceTime = 95;
      this.lastLapMs = 74483;
      this.bestLapMs = 71983;
      placeAt(this.playerCar, 0.77, 56, 1, -22);
      placeAt(this.allCars[0], 0.785, 58, 1, 18);
      placeAt(this.allCars[1], 0.755, 54, 1, -8);
      placeAt(this.allCars[2], 0.74, 53, 1, 24);
      this.stepRace(3.2, true);
      this.banner = '';
    } else if (n === 2) {
      // The start: lights on red, four cars on the grid.
      this.startRace();
      this.screen = 'countdown';
      this.countdown = 2;
      this.countdownClock = 1.0;
      this.lastBeep = 2;
    } else if (n === 3) {
      // S-curve drift: lap 3, player sliding through the tightest corner.
      this.lap = 3;
      this.lapStart = 0;
      this.raceTime = 170;
      this.bestLapMs = 61234;
      this.lastLapMs = 62480;
      placeAt(this.playerCar, 0.79, 34, 2, -20);
      placeAt(this.allCars[0], 0.805, 36, 2, 16);
      placeAt(this.allCars[1], 0.775, 33, 2, -6);
      placeAt(this.allCars[2], 0.75, 32, 2, 22);
      this.stepRace(1.6, true);
    } else if (n === 4) {
      // The finish: results screen after a close three-lap race.
      // Times are per car so the table and the P2 banner agree.
      this.lap = 3;
      this.raceTime = 218.4;
      this.bestLapMs = 60812;
      this.lastLapMs = 61455;
      const finishTimes = { vex: 214.2, comet: 218.4, juno: 221.8, pip: 226.1 };
      this.allCars.forEach((c) => {
        c.finished = true;
        c.finishTime = finishTimes[c.defKey];
      });
      this.playerFinished = true;
      this.playerCar.finished = true;
      this.screen = 'finished';
      this.position = 2;
      this.gapText = 'gap 4.2s';
    }
    this.shotStaged = true;
  }

  /** Run the race forward in fixed steps without rendering. */
  stepRace(seconds, autodrivePlayer) {
    const dt = 1 / 60;
    const steps = Math.round(seconds / dt);
    // One driver for the player for the whole pre-roll, so its line is steady.
    const playerDriver = autodrivePlayer ? new AiDriver(this.playerCar, 0.92) : null;
    for (let i = 0; i < steps; i++) {
      this.raceTime += dt;
      // Player: autopilot in shot mode so the car holds a racing line.
      const p = this.playerCar;
      if (!p.finished && playerDriver) {
        const near = nearestSample(this.track, p.x, p.y, this.sampleIndexOf(p));
        const input = playerDriver.drive(dt, this.track, near.index, this.progressOf.get(p) || 0);
        const prevX = p.x;
        const prevY = p.y;
        p.step(dt, input, isOnRoad(this.track, near.index, p.x, p.y));
        this.noteSkids(p, prevX, prevY);
        this.noteBoost(p, near.index);
        this.trackProgress(p, near.index);
      }
      for (const driver of this.drivers) {
        const car = driver.car;
        if (car.finished) continue;
        const near = nearestSample(this.track, car.x, car.y, this.sampleIndexOf(car));
        const input = driver.drive(dt, this.track, near.index, this.progressOf.get(this.playerCar) || 0);
        const prevX = car.x;
        const prevY = car.y;
        car.step(dt, input, isOnRoad(this.track, near.index, car.x, car.y));
        this.noteSkids(car, prevX, prevY);
        this.noteBoost(car, near.index);
        this.trackProgress(car, near.index);
      }
      this.resolveCarCollisions();
      this.renderer.updateParticles(dt);
    }
    this.updatePositions();
  }
}

new AmberlineGame();
