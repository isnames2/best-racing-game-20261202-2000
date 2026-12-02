// input.js — keyboard and mouse state for the game. The car is driven with
// arrows or WASD, Space is the handbrake, and the mouse clicks the menu
// buttons. Keys are tracked as a live set so holding a key steers smoothly.

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.mouseX = 0;
    this.mouseY = 0;
    // Clicks are queued with their canvas coordinates and consumed by the
    // screen that owns the button, so one click never fires two buttons.
    this.clickQueue = [];
    this.canvas = canvas;

    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    canvas.addEventListener('mousemove', (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouseX = (e.clientX - r.left) * (canvas.width / r.width);
      this.mouseY = (e.clientY - r.top) * (canvas.height / r.height);
    });
    canvas.addEventListener('click', (e) => {
      const r = canvas.getBoundingClientRect();
      this.clickQueue.push({
        x: (e.clientX - r.left) * (canvas.width / r.width),
        y: (e.clientY - r.top) * (canvas.height / r.height),
      });
    });
  }

  isDown(...codes) {
    return codes.some((c) => this.keys.has(c));
  }

  /** True while any key that means "go" is held. */
  get throttle() {
    return this.isDown('ArrowUp', 'KeyW') ? 1 : 0;
  }

  get brake() {
    return this.isDown('ArrowDown', 'KeyS') ? 1 : 0;
  }

  get steer() {
    let s = 0;
    if (this.isDown('ArrowLeft', 'KeyA')) s -= 1;
    if (this.isDown('ArrowRight', 'KeyD')) s += 1;
    return s;
  }

  get handbrake() {
    return this.isDown('Space');
  }

  /** The driving input for this frame, as the car physics expects it. */
  drivingInput() {
    return { throttle: this.throttle, brake: this.brake, steer: this.steer, handbrake: this.handbrake };
  }

  /** True if a queued click landed inside the rectangle; consumes the click. */
  clickedIn(x, y, w, h) {
    for (let i = 0; i < this.clickQueue.length; i++) {
      const c = this.clickQueue[i];
      if (c.x >= x && c.x <= x + w && c.y >= y && c.y <= y + h) {
        this.clickQueue.splice(i, 1);
        return true;
      }
    }
    return false;
  }

  /** True if Enter or Space was pressed this frame (checked by the caller). */
  get confirmPressed() {
    return this.isDown('Enter', 'NumpadEnter');
  }

  clearClicks() {
    this.clickQueue.length = 0;
  }
}
