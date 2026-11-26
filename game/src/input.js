// Keyboard and mouse: the stick is the mouse position around the screen centre
// (or the arrow keys / WASD), Shift/Ctrl work the throttle, Space brakes.
import { clamp } from './math.js';

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.mouseX = 0;   // -1..1 across the screen, 0 at centre
    this.mouseY = 0;   // -1..1 down the screen, 0 at centre
    this.mouseActive = false;
    this.onStart = null;   // called on Enter / click when the title is up
    this.onRestart = null; // called on R
    this.onPause = null;   // called on P
    this.onMute = null;    // called on M
    this.onCamera = null;  // called on C
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'Enter' && this.onStart) this.onStart();
      if (e.code === 'KeyR' && this.onRestart) this.onRestart();
      if (e.code === 'KeyP' && this.onPause) this.onPause();
      if (e.code === 'KeyM' && this.onMute) this.onMute();
      if (e.code === 'KeyC' && this.onCamera) this.onCamera();
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    window.addEventListener('mousemove', (e) => {
      this.mouseX = clamp((e.clientX / window.innerWidth) * 2 - 1, -1, 1);
      this.mouseY = clamp((e.clientY / window.innerHeight) * 2 - 1, -1, 1);
      this.mouseActive = true;
    });
    canvas.addEventListener('mousedown', () => { if (this.onStart) this.onStart(); });
  }

  // Returns the stick for this frame: { pitch, roll, throttle, brake }.
  // Pitch positive pulls the nose up; roll positive banks right.
  read() {
    const k = this.keys;
    let pitch = 0; let roll = 0;
    if (k.has('ArrowUp') || k.has('KeyW')) pitch += 1;
    if (k.has('ArrowDown') || k.has('KeyS')) pitch -= 1;
    if (k.has('ArrowLeft') || k.has('KeyA')) roll -= 1;
    if (k.has('ArrowRight') || k.has('KeyD')) roll += 1;
    if (pitch === 0 && roll === 0 && this.mouseActive) {
      // Mouse: push the stick toward the pointer; dead zone near the centre.
      const dead = 0.08;
      const mx = Math.abs(this.mouseX) < dead ? 0 : this.mouseX;
      const my = Math.abs(this.mouseY) < dead ? 0 : this.mouseY;
      roll = clamp(mx * 1.4, -1, 1);
      pitch = clamp(-my * 1.4, -1, 1);
    }
    let throttle = 0;
    if (k.has('ShiftLeft') || k.has('ShiftRight') || k.has('KeyE')) throttle += 0.9;
    if (k.has('ControlLeft') || k.has('ControlRight') || k.has('KeyQ')) throttle -= 0.9;
    return { pitch: clamp(pitch, -1, 1), roll: clamp(roll, -1, 1), throttle, brake: k.has('Space') };
  }
}
