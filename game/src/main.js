// Ridge Runner — game loop: title, flying, paused, landed, crashed.
// ?shot=start|play|approach|complete&seed=1 stages a deterministic scene for screenshots.
import { Aircraft, STATUS } from './aircraft.js';
import { Renderer } from './render.js';
import { Hud } from './hud.js';
import { Input } from './input.js';
import { AudioEngine } from './audio.js';
import { stageShot } from './shots.js';

const canvas = document.getElementById('game');
const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const shotMode = shotName !== null;

const plane = new Aircraft();
const renderer = new Renderer(canvas);
const hud = new Hud();
const input = new Input(canvas);
const audio = new AudioEngine();

let screen = 'title';       // title | play | paused | landed | crashed
let cameraMode = 'chase';   // chase | cockpit
let best = 0;
let paused = false;
let lastRing = 0;
let lastStatus = plane.status;

function startFlight() {
  if (screen === 'title' || screen === 'landed' || screen === 'crashed') {
    if (screen === 'landed' || screen === 'crashed') {
      best = Math.max(best, plane.score);
      plane.reset();
    }
    screen = 'play';
    hud.hideOverlay();
    audio.ensure();
  }
}

input.onStart = () => { audio.ensure(); startFlight(); };
input.onRestart = () => {
  best = Math.max(best, plane.score);
  plane.reset();
  screen = 'play';
  paused = false;
  hud.hideOverlay();
  audio.ensure();
};
input.onPause = () => {
  if (screen === 'play') { paused = true; screen = 'paused'; hud.showPaused(); }
  else if (screen === 'paused') { paused = false; screen = 'play'; hud.hideOverlay(); }
};
input.onMute = () => { audio.ensure(); audio.toggleMute(); };
input.onCamera = () => { cameraMode = cameraMode === 'chase' ? 'cockpit' : 'chase'; };

if (shotMode) {
  const staged = stageShot(shotName, plane, 0);
  screen = staged.screen === 'title' ? 'title' : staged.screen;
  cameraMode = staged.camera;
  best = staged.best;
  if (screen === 'title') hud.showTitle(0);
  else hud.hideOverlay();
  // Keep the frame alive: render once now, then keep rendering so a headless
  // screenshot taken a moment later still shows the staged frame.
  const renderOnce = () => {
    renderer.render(plane, cameraMode, 0);
    hud.update(plane, cameraMode, 0);
    if (screen === 'title') hud.showTitle(0);
  };
  renderOnce();
  window.addEventListener('load', renderOnce);
  // Re-render on a slow timer so fonts/layout settle before the capture.
  setInterval(renderOnce, 500);
} else {
  hud.showTitle(0);
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = now / 1000;
    if (!paused && (screen === 'play' || screen === 'landed' || screen === 'crashed')) {
      const control = screen === 'play' ? input.read() : { pitch: 0, roll: 0, throttle: -0.5, brake: true };
      plane.step(dt, control, t);
      if (plane.ringsPassed > lastRing) { audio.chime(); lastRing = plane.ringsPassed; }
      if (plane.status === 'crashed' && lastStatus !== 'crashed') audio.thud();
      if (plane.status === 'landed' && lastStatus !== 'landed') audio.fanfare();
      lastStatus = plane.status;
      if (plane.status === 'crashed') screen = 'crashed';
      if (plane.status === 'landed') { screen = 'landed'; best = Math.max(best, plane.score); }
      audio.update(plane.throttle, plane.speed, plane.status === 'flying');
    }
    renderer.render(plane, cameraMode, t);
    hud.update(plane, cameraMode, t);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
