// render.js — everything the eye sees: the circuit and its scenery, the cars
// with their own silhouettes, skid marks and smoke, the start lights, the
// HUD (lap, speed, position, minimap) and the title and results screens.
// The camera follows the player without rotating, so the track's shape stays
// readable and the minimap always matches the world.

import { ROAD_HALF_WIDTH, BOOST_PADS, boostPadPosition, pointAtProgress } from './track.js';

const VIEW_W = 1280;
const VIEW_H = 720;

// A tiny deterministic random generator, so the scenery is the same every run.
function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function formatTime(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '--:--.---';
  const total = ms / 1000;
  const m = Math.floor(total / 60);
  const s = total - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

export class Renderer {
  constructor(canvas, track) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.track = track;
    this.skidMarks = [];
    this.particles = [];
    this.buildTrackPath();
    this.buildScenery();
  }

  buildTrackPath() {
    const s = this.track.samples;
    const path = new Path2D();
    path.moveTo(s[0].x, s[0].y);
    for (let i = 1; i < s.length; i++) path.lineTo(s[i].x, s[i].y);
    path.closePath();
    this.trackPath = path;
    // Centre dashes: short segments every few samples.
    this.dashPath = new Path2D();
    for (let i = 0; i < s.length; i += 14) {
      const a = s[i];
      const b = s[(i + 5) % s.length];
      this.dashPath.moveTo(a.x, a.y);
      this.dashPath.lineTo(b.x, b.y);
    }
    // Curb runs: only the tight corners get red-and-white edges.
    this.curbPath = new Path2D();
    let inRun = false;
    for (let i = 0; i < s.length; i++) {
      if (s[i].curve > 0.005) {
        if (!inRun) {
          this.curbPath.moveTo(s[i].x, s[i].y);
          inRun = true;
        } else {
          this.curbPath.lineTo(s[i].x, s[i].y);
        }
      } else {
        inRun = false;
      }
    }
  }

  buildScenery() {
    // Trees and tyre stacks placed off the asphalt, seeded so they never move.
    const rand = mulberry32(20261203);
    this.trees = [];
    this.tyres = [];
    const s = this.track.samples;
    const farFromRoad = (x, y) => {
      let best = Infinity;
      for (let i = 0; i < s.length; i += 3) {
        const dx = s[i].x - x;
        const dy = s[i].y - y;
        const d = dx * dx + dy * dy;
        if (d < best) best = d;
      }
      return Math.sqrt(best) > ROAD_HALF_WIDTH + 30;
    };
    for (let gx = 60; gx < 2300; gx += 110) {
      for (let gy = 60; gy < 1500; gy += 110) {
        const x = gx + (rand() - 0.5) * 90;
        const y = gy + (rand() - 0.5) * 90;
        if (farFromRoad(x, y)) {
          this.trees.push({ x, y, r: 13 + rand() * 10, shade: 0.85 + rand() * 0.3 });
        }
      }
    }
    // Tyre stacks guard the outside of the tight corners.
    for (let i = 0; i < s.length; i++) {
      if (s[i].curve > 0.008 && i % 6 === 0) {
        const side = i % 12 === 0 ? 1 : -1;
        const nx = -Math.sin(s[i].heading) * side;
        const ny = Math.cos(s[i].heading) * side;
        this.tyres.push({ x: s[i].x + nx * (ROAD_HALF_WIDTH + 16), y: s[i].y + ny * (ROAD_HALF_WIDTH + 16) });
      }
    }
    // A grandstand and a gantry watch the start straight.
    const start = pointAtProgress(this.track, 0);
    const nx = -Math.sin(start.heading);
    const ny = Math.cos(start.heading);
    this.grandstand = { x: start.x + nx * 130, y: start.y + ny * 130, heading: start.heading };
  }

  addSkidMark(x1, y1, x2, y2) {
    this.skidMarks.push({ x1, y1, x2, y2, life: 1 });
    if (this.skidMarks.length > 700) this.skidMarks.splice(0, this.skidMarks.length - 700);
  }

  addSmoke(x, y, boosting) {
    if (this.particles.length > 220) return;
    this.particles.push({
      x, y,
      vx: (Math.random() - 0.5) * 14,
      vy: (Math.random() - 0.5) * 14 - 6,
      life: 1,
      size: boosting ? 4 : 9,
      boost: boosting,
    });
  }

  updateParticles(dt) {
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt * (p.boost ? 2.4 : 1.1);
      p.size += dt * 14;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const m of this.skidMarks) m.life -= dt * 0.02;
    this.skidMarks = this.skidMarks.filter((m) => m.life > 0);
  }

  drawWorld(game) {
    const ctx = this.ctx;
    const player = game.playerCar;
    const speedRatio = Math.min(1, Math.abs(player.speed) / 70);
    const zoom = 1.06 - speedRatio * 0.22;
    // Camera: player centred, a little lookahead in the driving direction.
    const look = 46 * speedRatio;
    const camX = player.x + Math.cos(player.heading) * look;
    const camY = player.y + Math.sin(player.heading) * look;
    // A touch of shake on the grass, none on the asphalt.
    const shake = player.onRoad ? 0 : 1.6;
    const shX = (Math.random() - 0.5) * shake;
    const shY = (Math.random() - 0.5) * shake;

    ctx.save();
    ctx.fillStyle = '#4d8a3f';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.translate(VIEW_W / 2, VIEW_H / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-camX + shX, -camY + shY);

    this.drawGrassDetail(camX, camY);
    this.drawTrack();
    this.drawBoostPads(game.raceTime);
    this.drawSkidMarks();
    this.drawScenery();
    this.drawStartLine();
    for (const c of game.allCars) this.drawCar(c, c === player);
    this.drawParticles();
    ctx.restore();

    if (speedRatio > 0.55) this.drawSpeedLines(speedRatio);
  }

  drawGrassDetail(camX, camY) {
    const ctx = this.ctx;
    // Mown stripes across the infield, cheap and cheerful.
    ctx.save();
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = '#2f6b28';
    const step = 150;
    const x0 = Math.floor((camX - 800) / step) * step;
    const y0 = Math.floor((camY - 500) / step) * step;
    for (let x = x0; x < camX + 800; x += step) {
      for (let y = y0; y < camY + 500; y += step) {
        if (((x + y) / step) % 2 === 0) ctx.fillRect(x, y, step, step);
      }
    }
    ctx.restore();
  }

  drawTrack() {
    const ctx = this.ctx;
    // Gravel shoulder, then red-and-white curbs on the tight corners (a
    // wide stroke the asphalt then covers in the middle, so the colour
    // shows only on the road's edges), then asphalt and centre dashes.
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#8a7a5c';
    ctx.lineWidth = ROAD_HALF_WIDTH * 2 + 22;
    ctx.stroke(this.trackPath);
    ctx.save();
    ctx.strokeStyle = '#f2f2f2';
    ctx.lineWidth = ROAD_HALF_WIDTH * 2 + 16;
    ctx.stroke(this.curbPath);
    ctx.strokeStyle = '#d23c2e';
    ctx.setLineDash([26, 26]);
    ctx.stroke(this.curbPath);
    ctx.restore();
    ctx.strokeStyle = '#3a3a40';
    ctx.lineWidth = ROAD_HALF_WIDTH * 2;
    ctx.stroke(this.trackPath);
    ctx.strokeStyle = 'rgba(232,232,232,0.55)';
    ctx.lineWidth = 3;
    ctx.setLineDash([18, 26]);
    ctx.stroke(this.dashPath);
    ctx.setLineDash([]);
  }

  drawBoostPads(raceTime) {
    const ctx = this.ctx;
    const pulse = 0.65 + 0.35 * Math.sin(raceTime * 5);
    for (const pad of BOOST_PADS) {
      const p = boostPadPosition(this.track, pad);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.heading);
      ctx.globalAlpha = pulse;
      ctx.fillStyle = '#19d3e6';
      for (let i = -1; i <= 1; i++) {
        const ox = i * 18;
        ctx.beginPath();
        ctx.moveTo(-14 + ox, -26);
        ctx.lineTo(10 + ox, 0);
        ctx.lineTo(-14 + ox, 26);
        ctx.lineTo(-4 + ox, 0);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  drawSkidMarks() {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = 'rgba(20,20,22,0.5)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    for (const m of this.skidMarks) {
      ctx.globalAlpha = Math.max(0, m.life) * 0.5;
      ctx.beginPath();
      ctx.moveTo(m.x1, m.y1);
      ctx.lineTo(m.x2, m.y2);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawScenery() {
    const ctx = this.ctx;
    for (const t of this.trees) {
      ctx.fillStyle = `rgba(28,92,32,${t.shade})`;
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(46,140,52,0.9)';
      ctx.beginPath();
      ctx.arc(t.x - t.r * 0.25, t.y - t.r * 0.25, t.r * 0.62, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const t of this.tyres) {
      ctx.fillStyle = '#1c1c1e';
      ctx.beginPath();
      ctx.arc(t.x, t.y, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3c3c40';
      ctx.beginPath();
      ctx.arc(t.x, t.y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    // Grandstand: a striped block with a roof, watching the start straight.
    const g = this.grandstand;
    ctx.save();
    ctx.translate(g.x, g.y);
    ctx.rotate(g.heading);
    ctx.fillStyle = '#5a4632';
    ctx.fillRect(-90, -34, 180, 68);
    ctx.fillStyle = '#e8e4da';
    for (let i = 0; i < 6; i++) ctx.fillRect(-84 + i * 30, -28, 22, 56);
    ctx.fillStyle = '#b03a2e';
    ctx.fillRect(-96, -44, 192, 14);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('AMBERLINE', 0, -48);
    ctx.restore();
  }

  drawStartLine() {
    const ctx = this.ctx;
    const p = pointAtProgress(this.track, 0);
    const nx = -Math.sin(p.heading);
    const ny = Math.cos(p.heading);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.heading);
    for (let row = -1; row <= 1; row++) {
      for (let col = 0; col < 12; col++) {
        ctx.fillStyle = (row + col) % 2 === 0 ? '#111111' : '#f5f5f5';
        ctx.fillRect(-7 + row * 7, -ROAD_HALF_WIDTH + col * 9, 7, 9);
      }
    }
    ctx.restore();
  }

  drawCar(car, isPlayer) {
    const ctx = this.ctx;
    const d = car.def;
    ctx.save();
    ctx.translate(car.x, car.y);
    // Soft shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(2, 4, 24, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(car.heading);
    // Body silhouette by type: wedge is long and pointed, hatch is short and
    // tall, coupe sits in between. Length ~44, width ~22 world units.
    ctx.fillStyle = d.dark;
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (d.body === 'wedge') {
      ctx.moveTo(26, 0);
      ctx.lineTo(12, -11);
      ctx.lineTo(-20, -11);
      ctx.lineTo(-23, -6);
      ctx.lineTo(-23, 6);
      ctx.lineTo(-20, 11);
      ctx.lineTo(12, 11);
    } else if (d.body === 'hatch') {
      ctx.moveTo(20, -8);
      ctx.lineTo(14, -11);
      ctx.lineTo(-16, -11);
      ctx.lineTo(-21, -7);
      ctx.lineTo(-21, 7);
      ctx.lineTo(-16, 11);
      ctx.lineTo(14, 11);
      ctx.lineTo(20, 8);
    } else {
      ctx.moveTo(24, -6);
      ctx.lineTo(18, -11);
      ctx.lineTo(-18, -11);
      ctx.lineTo(-22, -6);
      ctx.lineTo(-22, 6);
      ctx.lineTo(-18, 11);
      ctx.lineTo(18, 11);
      ctx.lineTo(24, 6);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Cabin and stripe in the car's own colour.
    ctx.fillStyle = d.color;
    ctx.beginPath();
    if (d.body === 'wedge') {
      ctx.moveTo(14, 0);
      ctx.lineTo(2, -8);
      ctx.lineTo(-14, -8);
      ctx.lineTo(-14, 8);
      ctx.lineTo(2, 8);
    } else {
      ctx.roundRect(-8, -8, 18, 16, 4);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(20,24,32,0.85)';
    ctx.beginPath();
    ctx.roundRect(-2, -7, 10, 14, 3);
    ctx.fill();
    // Spoiler.
    ctx.fillStyle = d.dark;
    ctx.fillRect(-25, -12, 4, 24);
    // Headlights.
    ctx.fillStyle = '#fff6c0';
    ctx.fillRect(22, -9, 3, 4);
    ctx.fillRect(22, 5, 3, 4);
    // Boost flame.
    if (car.boosting) {
      ctx.fillStyle = 'rgba(25,211,230,0.9)';
      ctx.beginPath();
      ctx.moveTo(-25, -6);
      ctx.lineTo(-38 - Math.random() * 8, 0);
      ctx.lineTo(-25, 6);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // Player marker: a small chevron above the player's car.
    if (isPlayer) {
      ctx.save();
      ctx.translate(car.x, car.y - 34);
      ctx.fillStyle = '#ffb020';
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, 8);
      ctx.lineTo(-8, -4);
      ctx.lineTo(8, -4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  drawParticles() {
    const ctx = this.ctx;
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, p.life) * (p.boost ? 0.9 : 0.45);
      ctx.fillStyle = p.boost ? '#19d3e6' : '#cfcfcf';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  drawSpeedLines(ratio) {
    // Short streaks hugging the screen's edges, so the speed reads without
    // scratching up the middle of the frame.
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = `rgba(255,255,255,${0.16 * ratio})`;
    ctx.lineWidth = 2;
    const cx = VIEW_W / 2;
    const cy = VIEW_H / 2;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.35;
      const r1 = 430 + (i % 3) * 30;
      const r2 = r1 + 30 + ratio * 40;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ---- HUD and screens (screen space) ----

  drawHud(game) {
    const ctx = this.ctx;
    const g = game;
    ctx.save();
    ctx.textBaseline = 'alphabetic';

    // Top-left: lap and times.
    this.panel(16, 14, 250, 108, 0.82);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`LAP ${Math.min(g.lap, 3)}/3`, 32, 54);
    ctx.font = '16px sans-serif';
    ctx.fillStyle = '#ffd76a';
    ctx.fillText(`TIME  ${formatTime(g.raceTime * 1000)}`, 32, 82);
    ctx.fillStyle = '#c9c9c9';
    ctx.fillText(`LAST  ${formatTime(g.lastLapMs)}`, 32, 104);
    ctx.fillText(`BEST  ${formatTime(g.bestLapMs)}`, 148, 104);

    // Top-right: position.
    this.panel(VIEW_W - 186, 14, 170, 108, 0.82);
    ctx.fillStyle = '#ffb020';
    ctx.font = 'bold 44px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`P${g.position}`, VIEW_W - 101, 62);
    ctx.fillStyle = '#c9c9c9';
    ctx.font = '16px sans-serif';
    ctx.fillText(`of ${g.allCars.length}`, VIEW_W - 101, 88);
    ctx.fillText(g.gapText, VIEW_W - 101, 108);

    // Bottom-right: speed.
    this.panel(VIEW_W - 226, VIEW_H - 104, 210, 88, 0.82);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 52px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`${g.playerCar.speedKmh}`, VIEW_W - 66, VIEW_H - 38);
    ctx.font = '16px sans-serif';
    ctx.fillStyle = '#c9c9c9';
    ctx.fillText('km/h', VIEW_W - 32, VIEW_H - 38);
    const ratio = Math.min(1, Math.abs(g.playerCar.speed) / 74);
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(VIEW_W - 210, VIEW_H - 26, 178, 6);
    ctx.fillStyle = g.playerCar.boosting ? '#19d3e6' : '#ffb020';
    ctx.fillRect(VIEW_W - 210, VIEW_H - 26, 178 * ratio, 6);
    if (!g.playerCar.onRoad) {
      ctx.fillStyle = '#ff5a4d';
      ctx.font = 'bold 15px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('OFF TRACK', VIEW_W - 121, VIEW_H - 112);
    }

    // Bottom-left: minimap.
    this.drawMinimap(game);

    // Centre banners.
    if (g.banner) {
      ctx.font = 'bold 46px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      const w = ctx.measureText(g.banner).width + 48;
      ctx.fillRect(VIEW_W / 2 - w / 2, 128, w, 66);
      ctx.fillStyle = '#ffd76a';
      ctx.fillText(g.banner, VIEW_W / 2, 176);
    }
    ctx.restore();
  }

  drawMinimap(game) {
    const ctx = this.ctx;
    const s = this.track.samples;
    const scale = 0.082;
    const ox = 30;
    const oy = VIEW_H - 178;
    ctx.save();
    this.panel(16, VIEW_H - 192, 216, 176, 0.82);
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);
    ctx.strokeStyle = '#e8e8e8';
    ctx.lineWidth = 26;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(s[0].x, s[0].y);
    for (let i = 1; i < s.length; i++) ctx.lineTo(s[i].x, s[i].y);
    ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = '#3a3a40';
    ctx.lineWidth = 18;
    ctx.stroke();
    // Start line tick.
    const p0 = s[0];
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(p0.x - 20, p0.y);
    ctx.lineTo(p0.x + 20, p0.y);
    ctx.stroke();
    for (const c of game.allCars) {
      ctx.fillStyle = c.def.color;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c === game.playerCar ? 34 : 24, 0, Math.PI * 2);
      ctx.fill();
      if (c === game.playerCar) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 8;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  panel(x, y, w, h, alpha) {
    const ctx = this.ctx;
    ctx.fillStyle = `rgba(12,14,18,${alpha})`;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  drawStartLights(countdown) {
    const ctx = this.ctx;
    const cx = VIEW_W / 2;
    const cy = 210;
    ctx.save();
    this.panel(cx - 150, cy - 44, 300, 88, 0.9);
    for (let i = 0; i < 3; i++) {
      const lit = countdown <= 3 - i && countdown > 0;
      const x = cx - 88 + i * 88;
      ctx.fillStyle = lit ? '#ff2e2e' : '#4a2020';
      ctx.beginPath();
      ctx.arc(x, cy, 26, 0, Math.PI * 2);
      ctx.fill();
      if (lit) {
        ctx.fillStyle = 'rgba(255,46,46,0.35)';
        ctx.beginPath();
        ctx.arc(x, cy, 34, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (countdown <= 0) {
      ctx.fillStyle = '#39d353';
      ctx.font = 'bold 44px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('GO!', cx, cy + 130);
    }
    ctx.restore();
  }

  drawTitle(game) {
    const ctx = this.ctx;
    ctx.save();
    // Dim the track behind the menu.
    ctx.fillStyle = 'rgba(8,10,14,0.72)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffb020';
    ctx.font = 'bold 84px sans-serif';
    ctx.fillText('AMBERLINE', VIEW_W / 2, 148);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 40px sans-serif';
    ctx.fillText('G R A N D   P R I X', VIEW_W / 2, 196);
    ctx.fillStyle = '#c9c9c9';
    ctx.font = '20px sans-serif';
    ctx.fillText('3 laps · 4 cars · one circuit that bites back', VIEW_W / 2, 232);

    // Car select: three cards, click to pick.
    const cards = [
      { key: 'comet', x: 290 },
      { key: 'viper', x: 560 },
      { key: 'badger', x: 830 },
    ];
    for (const card of cards) {
      const def = game.carDefs[card.key];
      const selected = game.selectedCar === card.key;
      const x = card.x - 120;
      const y = 268;
      ctx.fillStyle = selected ? 'rgba(255,176,32,0.22)' : 'rgba(255,255,255,0.07)';
      ctx.beginPath();
      ctx.roundRect(x, y, 240, 150, 12);
      ctx.fill();
      ctx.strokeStyle = selected ? '#ffb020' : 'rgba(255,255,255,0.25)';
      ctx.lineWidth = selected ? 3 : 1;
      ctx.stroke();
      // Little top-down car drawing on the card.
      ctx.save();
      ctx.translate(card.x, y + 52);
      ctx.rotate(Math.PI / 2);
      ctx.fillStyle = def.dark;
      ctx.beginPath();
      ctx.roundRect(-13, -26, 26, 52, 8);
      ctx.fill();
      ctx.fillStyle = def.color;
      ctx.beginPath();
      ctx.roundRect(-9, -12, 18, 24, 5);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 24px sans-serif';
      ctx.fillText(def.name, card.x, y + 108);
      ctx.fillStyle = '#c9c9c9';
      ctx.font = '14px sans-serif';
      ctx.fillText(def.blurb, card.x, y + 132);
    }
    ctx.fillStyle = '#c9c9c9';
    ctx.font = '16px sans-serif';
    ctx.fillText('Click a car to pick it — Viper is fastest, Badger grips hardest.', VIEW_W / 2, 448);

    // Start button.
    const bx = VIEW_W / 2 - 150;
    const by = 486;
    ctx.fillStyle = '#ffb020';
    ctx.beginPath();
    ctx.roundRect(bx, by, 300, 64, 12);
    ctx.fill();
    ctx.fillStyle = '#1a1a1a';
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText('START RACE', VIEW_W / 2, by + 42);
    ctx.fillStyle = '#9a9a9a';
    ctx.font = '16px sans-serif';
    ctx.fillText('Arrows / WASD to drive · Space to drift · P pause · M mute · R restart', VIEW_W / 2, 596);
    ctx.fillText('Brake early for the S-curves — the grass is slow and the field will not wait.', VIEW_W / 2, 624);
    ctx.restore();
  }

  drawResults(game) {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = 'rgba(8,10,14,0.78)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffb020';
    ctx.font = 'bold 54px sans-serif';
    ctx.fillText(game.playerFinished ? 'RACE COMPLETE' : 'RACE OVER', VIEW_W / 2, 110);
    ctx.fillStyle = '#ffffff';
    ctx.font = '22px sans-serif';
    ctx.fillText(
      game.playerFinished
        ? `You finished P${game.position} — best lap ${formatTime(game.bestLapMs)}`
        : 'The field finished — press R to race again',
      VIEW_W / 2,
      150,
    );
    // Standings table.
    const rows = [...game.allCars].sort((a, b) => (a.finishTime || Infinity) - (b.finishTime || Infinity));
    const x0 = VIEW_W / 2 - 300;
    const y0 = 200;
    ctx.font = '20px sans-serif';
    ctx.textAlign = 'left';
    rows.forEach((c, i) => {
      const y = y0 + i * 56;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.03)';
      ctx.beginPath();
      ctx.roundRect(x0, y, 600, 48, 8);
      ctx.fill();
      ctx.fillStyle = c.def.color;
      ctx.beginPath();
      ctx.arc(x0 + 34, y + 24, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`${i + 1}.  ${c.def.name}${c.isPlayer ? '  (you)' : ''}`, x0 + 58, y + 31);
      ctx.textAlign = 'right';
      ctx.fillText(c.finishTime ? formatTime(c.finishTime * 1000) : '—', x0 + 580, y + 31);
      ctx.textAlign = 'left';
    });
    // Race again button.
    ctx.fillStyle = '#ffb020';
    ctx.beginPath();
    ctx.roundRect(VIEW_W / 2 - 130, 470, 260, 56, 12);
    ctx.fill();
    ctx.fillStyle = '#1a1a1a';
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('RACE AGAIN', VIEW_W / 2, 507);
    ctx.fillStyle = '#9a9a9a';
    ctx.font = '16px sans-serif';
    ctx.fillText('or press R', VIEW_W / 2, 560);
    ctx.restore();
  }

  drawPaused() {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = 'rgba(8,10,14,0.6)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 48px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('PAUSED', VIEW_W / 2, VIEW_H / 2 - 10);
    ctx.font = '20px sans-serif';
    ctx.fillStyle = '#c9c9c9';
    ctx.fillText('Press P to keep racing', VIEW_W / 2, VIEW_H / 2 + 30);
    ctx.restore();
  }
}
