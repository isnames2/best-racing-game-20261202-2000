// opponents.js — the AI rivals: each one chases a point ahead on the racing
// line, brakes for corners by their curvature, and rubber-bands gently so
// the field stays close for a whole race instead of spreading out.

// How far ahead of the car the AI aims, in world units.
const LOOKAHEAD = 85;
// Corner speed from curvature: v = sqrt(K / kappa). K = 24 matches the
// player's own steering limit (turn rate falls with speed) with a small
// margin, so the rivals brake where the player must, and the field stays
// honest through the corners instead of cheating them flat out.
const CORNER_K = 24;

export class AiDriver {
  constructor(car, skill) {
    this.car = car;
    // skill: 0..1, higher is faster and braver. Rival cars sit near the
    // player's pace so the fight lasts all three laps.
    this.skill = skill;
    this.lineOffset = (Math.random() * 2 - 1) * 26;
    this.targetSpeed = 0;
  }

  /** Drive one step. Returns the input the car should use this frame. */
  drive(dt, track, sampleIndex, playerProgress) {
    const car = this.car;
    const s = track.samples;
    const count = s.length;

    // Aim at a point a little ahead, on a personal racing line.
    const ahead = s[(sampleIndex + Math.round(LOOKAHEAD / (track.length / count))) % count];
    const nx = -Math.sin(ahead.heading);
    const ny = Math.cos(ahead.heading);
    const tx = ahead.x + nx * this.lineOffset;
    const ty = ahead.y + ny * this.lineOffset;
    const dx = tx - car.x;
    const dy = ty - car.y;
    const want = Math.atan2(dy, dx);
    let diff = want - car.heading;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;
    const steer = Math.max(-1, Math.min(1, diff * 2.2));

    // Corner speed: slow for the bend ahead, flat out on the straight.
    // Look at the worst curvature in the next stretch of road.
    let worstCurve = 0;
    const span = Math.round(150 / (track.length / count));
    for (let k = 0; k < span; k++) {
      const c = s[(sampleIndex + k) % count].curve;
      if (c > worstCurve) worstCurve = c;
    }
    let cornerSpeed = worstCurve > 0.0008 ? Math.sqrt(CORNER_K / worstCurve) : car.def.topSpeed;
    cornerSpeed = Math.min(car.def.topSpeed, cornerSpeed);
    // Braver drivers carry a little more speed into the corner.
    cornerSpeed *= 0.9 + this.skill * 0.12;

    // Rubber band: reel a straggler back in, hold a runaway leader back.
    const myProgress = sampleIndex / count;
    let gap = myProgress - playerProgress;
    if (gap > 0.5) gap -= 1;
    if (gap < -0.5) gap += 1;
    let target = cornerSpeed;
    if (gap < -0.06) target *= 1.07;
    else if (gap > 0.06) target *= 0.94;

    this.targetSpeed = target;
    const throttle = car.speed < target ? 1 : 0;
    const brake = car.speed > target * 1.04 ? 1 : 0;
    return { throttle, brake, steer, handbrake: false };
  }
}

/** The three rivals, each a different car with its own pace. */
export function makeRivals() {
  return [
    { defKey: 'vex', skill: 0.92 },
    { defKey: 'juno', skill: 0.85 },
    { defKey: 'pip', skill: 0.78 },
  ];
}
