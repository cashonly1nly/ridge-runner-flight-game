// The instrument panel: DOM readouts plus a canvas artificial horizon, compass
// tape and the arrow that points at the next ring.
import { RINGS } from './config.js';
import { clamp, deg2rad, wrapAngleDeg } from './math.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.horizon = $('horizon');
    this.hctx = this.horizon.getContext('2d');
    this.lastRing = -1;
    this.lastStatus = '';
  }

  update(plane, cameraMode, now) {
    $('altVal').textContent = plane.altitudeMslFt.toLocaleString('en-US');
    $('spdVal').textContent = plane.speedKt;
    const hdg = plane.headingDeg;
    $('hdgVal').textContent = `${String(hdg).padStart(3, '0')}°`;
    $('compassHdg').textContent = `${String(hdg).padStart(3, '0')}°`;
    $('scoreVal').textContent = plane.score.toLocaleString('en-US');
    $('ringVal').textContent = `RINGS ${plane.ringsPassed} / ${RINGS.length}`;
    $('thrPct').textContent = `${Math.round(plane.throttle * 100)}%`;
    $('thrFill').style.width = `${plane.throttle * 100}%`;
    $('fuelPct').textContent = `${Math.round(plane.fuel)}%`;
    $('fuelFill').style.width = `${plane.fuel}%`;
    $('fuelFill').style.background = plane.fuel < 20
      ? 'linear-gradient(90deg, #ff5a4e, #ff9a8a)' : 'linear-gradient(90deg, #ffb347, #ffd76a)';
    $('hullPct').textContent = `${Math.round(plane.hull)}%`;
    $('hullFill').style.width = `${plane.hull}%`;
    $('missionVal').textContent = plane.ringsPassed < RINGS.length
      ? 'Fly through the rings' : 'Land on Pine Creek strip';
    $('missionSub').textContent = plane.ringsPassed < RINGS.length
      ? `Next ring ${plane.ringsPassed + 1} of ${RINGS.length} — then land`
      : 'Gentle touchdown, slow and level, on the strip';
    const fuelEl = $('fuelPct');
    if (plane.fuel < 20) fuelEl.classList.add('warn'); else fuelEl.classList.remove('warn');

    // Centre message, fading after its time.
    const msg = now < plane.messageUntil ? plane.message : '';
    $('centerMsg').textContent = msg;
    $('centerSub').textContent = '';
    if (plane.status === 'crashed') {
      $('centerMsg').textContent = 'CRASHED';
      $('centerSub').textContent = 'Press R to fly again';
    } else if (plane.status === 'landed') {
      $('centerMsg').textContent = 'MISSION COMPLETE';
      $('centerSub').textContent = `Score ${plane.score} — press R to fly again`;
    }

    this.drawHorizon(plane);
    this.updateRingArrow(plane);
    $('status').textContent = `Altitude ${plane.altitudeMslFt} feet, speed ${plane.speedKt} knots, `
      + `heading ${hdg} degrees, ${plane.ringsPassed} of ${RINGS.length} rings, score ${plane.score}.`;
  }

  drawHorizon(plane) {
    const ctx = this.hctx;
    const w = this.horizon.width; const h = this.horizon.height;
    const cx = w / 2; const cy = h / 2;
    ctx.save();
    ctx.clearRect(0, 0, w, h);
    // Rounded window.
    ctx.beginPath();
    ctx.roundRect(0, 0, w, h, 10);
    ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(deg2rad(-plane.roll));
    const pitchPx = clamp(plane.pitch, -30, 30) * 2.2;
    ctx.translate(0, pitchPx);
    // Sky and ground halves.
    ctx.fillStyle = '#2f7fc9';
    ctx.fillRect(-w, -h, w * 2, h);
    ctx.fillStyle = '#7a5a34';
    ctx.fillRect(-w, 0, w * 2, h);
    // Horizon line and pitch ladder.
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-w, 0); ctx.lineTo(w, 0); ctx.stroke();
    ctx.lineWidth = 1;
    for (const p of [-20, -10, 10, 20]) {
      const y = -p * 2.2;
      ctx.beginPath(); ctx.moveTo(-26, y); ctx.lineTo(26, y); ctx.stroke();
    }
    ctx.restore();
    // Fixed wings marker and centre dot.
    ctx.save();
    ctx.strokeStyle = '#ffd76a'; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 52, cy); ctx.lineTo(cx - 18, cy);
    ctx.moveTo(cx + 18, cy); ctx.lineTo(cx + 52, cy);
    ctx.moveTo(cx, cy - 4); ctx.lineTo(cx, cy + 4);
    ctx.stroke();
    ctx.fillStyle = '#ffd76a';
    ctx.beginPath(); ctx.arc(cx, cy, 3, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  updateRingArrow(plane) {
    const ring = plane.nextRing;
    const arrow = $('ringArrow');
    if (!ring || plane.status !== 'flying') { arrow.style.display = 'none'; return; }
    const dx = ring.x - plane.pos[0];
    const dz = ring.z - plane.pos[2];
    const dy = ring.y - plane.pos[1];
    // Bearing of the ring relative to the nose (north = 0, east = +90).
    const targetBearing = Math.atan2(dx, -dz);
    const rel = wrapAngleDeg((targetBearing * 180) / Math.PI - plane.heading);
    const dist = Math.hypot(dx, dy, dz);
    // Show the arrow only when the ring is off-screen ahead; point left/right.
    const offScreen = Math.abs(rel) > 28;
    arrow.style.display = offScreen ? 'block' : 'none';
    if (!offScreen) return;
    const angle = clamp(rel, -70, 70);
    $('ringPtr').style.transform = `rotate(${angle}deg)`;
    $('ringPtr').textContent = Math.abs(rel) > 90 ? '▼' : '▲';
    $('ringDist').textContent = `${Math.round(dist)} m`;
    $('ringDist').style.transform = `rotate(0deg)`;
  }

  showTitle(best) {
    $('overlay').style.display = 'flex';
    $('overlayCard').innerHTML = `
      <h1>RIDGE RUNNER</h1>
      <h2>SKY COURIER · PINE CREEK VALLEY</h2>
      <p>Fly the bush plane through all <b>8 glowing rings</b> over the valley,
      then bring her home: a gentle landing on the <b>Pine Creek airstrip</b>.
      Watch your fuel — an empty tank only glides.</p>
      <p class="keys">MOUSE steers · ARROWS / WASD pitch &amp; roll<br>
      SHIFT throttle up · CTRL throttle down · SPACE brake<br>
      C camera · P pause · M mute · R restart</p>
      <p class="big">Click or press Enter to fly</p>
      ${best > 0 ? `<p>Best score so far: <b>${best}</b></p>` : ''}`;
  }

  showPaused() {
    $('overlay').style.display = 'flex';
    $('overlayCard').innerHTML = `
      <h1>PAUSED</h1>
      <h2>RIDGE RUNNER</h2>
      <p>Press P to keep flying.</p>`;
  }

  hideOverlay() {
    $('overlay').style.display = 'none';
  }
}
