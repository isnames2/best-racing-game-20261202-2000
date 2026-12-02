// car.js — the race car: arcade physics with a drift feel, and the four cars
// of the Amberline grid. Each car is one set of handling numbers, so the
// three cars the player can pick and the three rivals all drive differently:
// top speed, acceleration, grip and how eagerly they slide.

// Handling presets. topSpeed in world units per second (≈ km/h = speed * 3.1).
export const CAR_DEFS = {
  comet: {
    name: 'Comet',
    color: '#ffb020',
    dark: '#c47f00',
    topSpeed: 66,
    accel: 30,
    brake: 52,
    grip: 5.2,
    steerRate: 2.5,
    drift: 1.0,
    body: 'coupe',
    blurb: 'Balanced — quick everywhere.',
  },
  viper: {
    name: 'Viper',
    color: '#ff4d4d',
    dark: '#a81e1e',
    topSpeed: 74,
    accel: 26,
    brake: 46,
    grip: 4.2,
    steerRate: 2.7,
    drift: 1.35,
    body: 'wedge',
    blurb: 'Fastest, loosest in corners.',
  },
  badger: {
    name: 'Badger',
    color: '#39c26d',
    dark: '#1d7a3e',
    topSpeed: 60,
    accel: 34,
    brake: 58,
    grip: 6.4,
    steerRate: 2.3,
    drift: 0.7,
    body: 'hatch',
    blurb: 'Grips hardest, tops out early.',
  },
  vex: {
    name: 'Vex',
    color: '#2ec8d8',
    dark: '#0f7d8c',
    topSpeed: 70,
    accel: 27,
    brake: 48,
    grip: 4.6,
    steerRate: 2.6,
    drift: 1.2,
    body: 'wedge',
    blurb: 'A rival: quick, twitchy, always hunting.',
  },
  juno: {
    name: 'Juno',
    color: '#b678f0',
    dark: '#6d34a8',
    topSpeed: 62,
    accel: 33,
    brake: 54,
    grip: 5.8,
    steerRate: 2.4,
    drift: 0.85,
    body: 'coupe',
    blurb: 'A rival: launches hard, neat through the S-curves.',
  },
  pip: {
    name: 'Pip',
    color: '#7ee081',
    dark: '#3d8f43',
    topSpeed: 64,
    accel: 29,
    brake: 50,
    grip: 5.6,
    steerRate: 2.4,
    drift: 0.9,
    body: 'hatch',
    blurb: 'A rival: metronome-steady, never makes a mistake.',
  },
};

export const KMH_PER_UNIT = 3.1;

export class RaceCar {
  constructor(defKey, isPlayer) {
    this.defKey = defKey;
    this.def = CAR_DEFS[defKey];
    this.isPlayer = isPlayer;
    this.x = 0;
    this.y = 0;
    this.heading = 0;
    // Velocity is split: forward speed along the heading plus a lateral slip
    // vector that makes the car drift. Grip pulls the slip back to zero.
    this.speed = 0;
    this.slipX = 0;
    this.slipY = 0;
    this.steer = 0;
    this.onRoad = true;
    this.offRoadTime = 0;
    this.boostTime = 0;
    this.skidding = false;
    this.boosting = false;
    this.distance = 0;
    this.finished = false;
    this.finishTime = 0;
  }

  place(x, y, heading) {
    this.x = x;
    this.y = y;
    this.heading = heading;
    this.speed = 0;
    this.slipX = 0;
    this.slipY = 0;
  }

  /** One physics step. input: {throttle 0..1, brake 0..1, steer -1..1, handbrake}. */
  step(dt, input, onRoad) {
    const d = this.def;
    this.onRoad = onRoad;
    const top = d.topSpeed * (onRoad ? 1 : 0.55) * (this.boostTime > 0 ? 1.35 : 1);
    this.boosting = this.boostTime > 0;
    if (this.boostTime > 0) this.boostTime -= dt;

    // Longitudinal: engine, brakes, drag, reverse.
    if (input.throttle > 0) {
      const pull = d.accel * (1 - Math.max(0, this.speed) / (top * 1.15));
      this.speed += Math.max(0, pull) * input.throttle * dt;
    }
    if (input.brake > 0) {
      if (this.speed > 0.5) {
        this.speed -= d.brake * input.brake * dt;
      } else {
        this.speed -= d.accel * 0.45 * input.brake * dt; // reverse
        if (this.speed < -13) this.speed = -13;
      }
    }
    this.speed -= this.speed * (onRoad ? 0.12 : 0.55) * dt; // drag + grass drag
    if (Math.abs(this.speed) < 0.05 && input.throttle === 0 && input.brake === 0) this.speed = 0;

    // Steering: sharper when slow, gentler flat-out — at top speed the car
    // cannot turn tightly enough for the hairpin, so corners reward braking.
    const speedFactor = Math.min(1, Math.abs(this.speed) / 26);
    const speedFalloff = 1 / (1 + Math.max(0, Math.abs(this.speed) - 15) * 0.1);
    const steerAmount = input.steer * d.steerRate * speedFactor * speedFalloff * (this.speed >= 0 ? 1 : -1);
    this.heading += steerAmount * dt;
    this.steer = input.steer;

    // Lateral slip: steering at speed throws the tail out, away from the
    // turn; grip reels it back in. Slip points opposite the steering side.
    const gripNow = d.grip * (onRoad ? 1 : 0.45) * (input.handbrake ? 0.35 : 1);
    const slipGain = Math.abs(input.steer) * Math.abs(this.speed) * 0.55 * d.drift;
    const perpX = -Math.sin(this.heading);
    const perpY = Math.cos(this.heading);
    this.slipX += -perpX * slipGain * input.steer * dt * 2;
    this.slipY += -perpY * slipGain * input.steer * dt * 2;
    const decay = Math.exp(-gripNow * dt);
    this.slipX *= decay;
    this.slipY *= decay;

    const vx = Math.cos(this.heading) * this.speed + this.slipX;
    const vy = Math.sin(this.heading) * this.speed + this.slipY;
    this.x += vx * dt;
    this.y += vy * dt;
    this.distance += Math.hypot(vx, vy) * dt;

    const slipMag = Math.hypot(this.slipX, this.slipY);
    this.skidding = (slipMag > 9 && Math.abs(this.speed) > 18) || (input.handbrake && Math.abs(this.speed) > 14);
    if (!onRoad) this.offRoadTime += dt;
  }

  get speedKmh() {
    return Math.round(Math.abs(this.speed) * KMH_PER_UNIT);
  }
}
