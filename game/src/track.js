// track.js — the Amberline Circuit: a closed-loop spline track and everything
// that answers "where on the track is this point?" for the cars, the AI and
// the minimap. The track is a Catmull-Rom loop through hand-placed control
// points: a long start straight, a climbing right-hander, a tight hairpin,
// a fast top straight, an S-curve and a chicane back onto the straight.

// Control points of the centreline, in world units (y grows downwards).
// The loop runs clockwise: start straight, climbing right-hander, fast top
// straight, S-curves, chicane, and a final right-hander back onto the
// straight. The start line sits mid-straight, well past the final corner's
// exit, so cars cross it at speed.
export const TRACK_POINTS = [
  [1100, 1260],
  [1500, 1240],
  [1800, 1120],
  [1990, 880],
  [1980, 620],
  [1830, 430],
  [1500, 360],
  [1150, 310],
  [800, 360],
  [590, 540],
  [470, 790],
  [630, 1000],
  [690, 1090],
  [800, 1210],
];

export const ROAD_HALF_WIDTH = 54;
export const SAMPLE_COUNT = 900;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

/** Build the dense centreline samples, their headings, curvature and length.
 * Samples are re-spaced to a uniform arc length, so a sample index always
 * means the same distance along the track and the curvature measure is
 * comparable in every corner, fast or slow. */
export function buildTrack() {
  const pts = TRACK_POINTS;
  const n = pts.length;
  // Dense raw points along the Catmull-Rom loop.
  const raw = [];
  const stepsPerSeg = 64;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let j = 0; j < stepsPerSeg; j++) {
      raw.push(catmullRom(p0, p1, p2, p3, j / stepsPerSeg));
    }
  }
  // Cumulative distance along the raw loop.
  const cum = [0];
  for (let i = 1; i <= raw.length; i++) {
    const a = raw[i - 1];
    const b = raw[i % raw.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[raw.length];
  const spacing = total / SAMPLE_COUNT;
  // Uniform re-sampling: walk the raw loop and interpolate.
  const samples = [];
  let seg = 0;
  for (let k = 0; k < SAMPLE_COUNT; k++) {
    const target = k * spacing;
    while (seg < raw.length - 1 && cum[seg + 1] < target) seg++;
    const a = raw[seg];
    const b = raw[(seg + 1) % raw.length];
    const segLen = cum[seg + 1] - cum[seg] || 1;
    const t = (target - cum[seg]) / segLen;
    samples.push({ x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, heading: 0, dist: target, curve: 0 });
  }
  const length = total;
  // Headings from neighbours a fixed arc away.
  const step = Math.max(2, Math.round(14 / spacing));
  for (let i = 0; i < samples.length; i++) {
    const a = samples[(i - step + samples.length) % samples.length];
    const b = samples[(i + step) % samples.length];
    samples[i].heading = Math.atan2(b.y - a.y, b.x - a.x);
  }
  // Curvature: heading change over a fixed arc, smoothed.
  for (let i = 0; i < samples.length; i++) {
    const prev = samples[(i - step + samples.length) % samples.length];
    const next = samples[(i + step) % samples.length];
    let d = next.heading - prev.heading;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    samples[i].curve = Math.abs(d) / (2 * step * spacing);
  }
  return { samples, length };
}

/** The sample index nearest to (x, y), searched around a previous index. */
export function nearestSample(track, x, y, hint) {
  const s = track.samples;
  const count = s.length;
  let best = hint % count;
  let bestD = Infinity;
  const window = 70;
  for (let k = -window; k <= window; k++) {
    const i = (((hint + k) % count) + count) % count;
    const dx = s[i].x - x;
    const dy = s[i].y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return { index: best, dist: Math.sqrt(bestD) };
}

/** Centreline point at a fractional lap progress (0..1), plus its heading. */
export function pointAtProgress(track, progress) {
  const s = track.samples;
  const f = ((progress % 1) + 1) % 1 * s.length;
  const i = Math.floor(f) % s.length;
  const j = (i + 1) % s.length;
  const t = f - Math.floor(f);
  return {
    x: s[i].x + (s[j].x - s[i].x) * t,
    y: s[i].y + (s[j].y - s[i].y) * t,
    heading: s[i].heading,
    curve: s[i].curve,
  };
}

/** Signed lateral offset of (x, y) from the centreline at sample i. */
export function lateralOffset(track, i, x, y) {
  const s = track.samples[i];
  const dx = x - s.x;
  const dy = y - s.y;
  const nx = -Math.sin(s.heading);
  const ny = Math.cos(s.heading);
  return dx * nx + dy * ny;
}

/** True when the point is on the asphalt (inside the road edges). */
export function isOnRoad(track, i, x, y) {
  return Math.abs(lateralOffset(track, i, x, y)) <= ROAD_HALF_WIDTH - 4;
}

// Boost pads: short glowing strips on the straights that reward a clean line.
export const BOOST_PADS = [
  { progress: 0.075, lateral: 0 }, // start straight
  { progress: 0.50, lateral: -18 }, // top straight
  { progress: 0.30, lateral: 12 }, // climb out of turn 1
];

/** World position of a boost pad's centre. */
export function boostPadPosition(track, pad) {
  const p = pointAtProgress(track, pad.progress);
  const nx = -Math.sin(p.heading);
  const ny = Math.cos(p.heading);
  return { x: p.x + nx * pad.lateral, y: p.y + ny * pad.lateral, heading: p.heading };
}
