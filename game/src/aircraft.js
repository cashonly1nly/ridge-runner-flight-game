// The bush plane: an arcade flight model with stall, banked turns, fuel and hull.
import { PLANE, START, RINGS, RUNWAY } from './config.js';
import { terrainHeight } from './terrain.js';
import { clamp, deg2rad, wrapAngleDeg, rad2deg } from './math.js';

export const STATUS = { PARKED: 'parked', FLYING: 'flying', LANDED: 'landed', CRASHED: 'crashed' };

export class Aircraft {
  constructor() {
    this.reset();
  }

  reset() {
    this.pos = [START.x, terrainHeight(START.x, START.z) + 2.2, START.z];
    this.heading = START.headingDeg;
    this.pitch = 0;
    this.roll = 0;
    this.speed = 0;             // m/s along the nose
    this.throttle = 0;
    this.fuel = PLANE.fuelCapacity;
    this.hull = 100;
    this.status = STATUS.PARKED;
    this.ringsPassed = 0;
    this.score = 0;
    this.flightTime = 0;
    this.message = '';
    this.messageUntil = 0;
    this.landingPhase = 0;
    this.propAngle = 0;
    this.verticalSpeed = 0;
    this.groundSpeed = 0;
  }

  get altitudeFt() { return Math.max(0, Math.round((this.pos[1] - terrainHeight(this.pos[0], this.pos[2])) * 3.28084)); }
  get altitudeMslFt() { return Math.round(this.pos[1] * 3.28084); }
  get speedKt() { return Math.round(this.speed * 1.94384); }
  get headingDeg() { return Math.round(((this.heading % 360) + 360) % 360); }
  get nextRing() { return this.ringsPassed < RINGS.length ? RINGS[this.ringsPassed] : null; }
  get airborne() { return this.status === STATUS.FLYING; }

  flash(message, seconds, now) {
    this.message = message;
    this.messageUntil = now + seconds;
  }

  // control: { pitch: -1..1 (pull up positive), roll: -1..1 (right positive),
  //            throttle: -1..1 (change per second), brake: bool }
  step(dt, control, now) {
    if (this.status === STATUS.CRASHED || this.status === STATUS.LANDED) return;

    // Throttle, with fuel starvation cutting the engine.
    const burning = this.throttle > 0.02 && this.fuel > 0;
    this.throttle = clamp(this.throttle + control.throttle * dt, 0, 1);
    if (this.fuel <= 0) this.throttle = 0;
    // fuelBurn is a fraction per second at full throttle, scaled to the 0-100 gauge.
    if (burning) this.fuel = Math.max(0, this.fuel - PLANE.fuelBurn * 100 * (0.25 + this.throttle) * dt);

    const stalled = this.speed < PLANE.stallSpeed;
    const authority = this.speed > 5 ? clamp(this.speed / PLANE.cruiseSpeed, 0.25, 1) : 0.15;

    // Stick: pitch and roll ease toward the commanded bank/attitude.
    const targetPitch = control.pitch * 28;
    const targetRoll = control.roll * 55;
    this.pitch += clamp(targetPitch - this.pitch, -PLANE.pitchRate * authority * dt, PLANE.pitchRate * authority * dt);
    this.roll += clamp(targetRoll - this.roll, -PLANE.rollRate * authority * dt, PLANE.rollRate * authority * dt);
    // Banked turn: the nose follows the bank (coordinated-turn rate g*tan(bank)/v).
    if (this.speed > 5) {
      this.heading = wrapAngleDeg(this.heading
        + (9.8 * Math.tan(deg2rad(this.roll)) / this.speed) * rad2deg(1) * dt * PLANE.turnFactor);
    }
    // Gentle auto-coordination: level the wings when the stick is centred.
    if (Math.abs(control.roll) < 0.05) this.roll *= Math.max(0, 1 - 0.35 * dt);

    // Speed: throttle pulls toward its target speed; drag and brakes fight it.
    const targetSpeed = this.throttle * PLANE.maxSpeed;
    const accel = PLANE.accel - PLANE.drag * this.speed - (control.brake ? 22 : 0);
    this.speed += clamp(targetSpeed - this.speed, -accel * dt * 2.2, accel * dt);
    this.speed = Math.max(0, this.speed);

    // Motion along the nose, plus a stall sink when the wing gives up.
    const h = deg2rad(this.heading);
    const p = deg2rad(this.pitch);
    const forward = [Math.sin(h) * Math.cos(p), Math.sin(p), -Math.cos(h) * Math.cos(p)];
    const prevY = this.pos[1];
    this.pos[0] += forward[0] * this.speed * dt;
    this.pos[1] += forward[1] * this.speed * dt;
    this.pos[2] += forward[2] * this.speed * dt;
    if (stalled && this.status === STATUS.FLYING) {
      this.pos[1] -= (PLANE.stallSpeed - this.speed) * 0.9 * dt;
      this.pitch = Math.max(this.pitch - 12 * dt, -18);
    }
    this.verticalSpeed = (this.pos[1] - prevY) / dt;
    this.groundSpeed = this.speed * Math.cos(p);

    // Takeoff: rolling fast enough on the strip lifts off.
    if (this.status === STATUS.PARKED && this.speed > PLANE.stallSpeed + 4) {
      this.status = STATUS.FLYING;
      this.flash('Airborne — fly the rings!', 3, now);
    }
    if (this.status === STATUS.PARKED) {
      // Keep the parked plane glued to the strip.
      this.pos[1] = terrainHeight(this.pos[0], this.pos[2]) + 2.2;
      this.pitch = 0; this.roll = 0;
    }
    if (this.status === STATUS.FLYING) this.flightTime += dt;

    this.propAngle += (2 + this.throttle * 40) * dt;

    // Ring gates.
    const ring = this.nextRing;
    if (ring && this.status === STATUS.FLYING) {
      const d = Math.hypot(this.pos[0] - ring.x, this.pos[1] - ring.y, this.pos[2] - ring.z);
      if (d < ring.r) {
        this.ringsPassed += 1;
        this.score += 100;
        this.flash(`Ring ${this.ringsPassed} of ${RINGS.length}! +100`, 2.5, now);
        if (this.ringsPassed === RINGS.length) {
          this.score += 50;
          this.flash('All rings! Land on the Pine Creek airstrip', 4, now);
        }
      }
    }

    // Ground contact.
    const ground = terrainHeight(this.pos[0], this.pos[2]);
    if (this.pos[1] <= ground + 2.0) {
      const onRunway = this.onRunway();
      const gentle = Math.abs(this.verticalSpeed) < 4.5 && this.speed < 42 && Math.abs(this.roll) < 18;
      if (onRunway && gentle && this.status === STATUS.FLYING && this.ringsPassed === RINGS.length) {
        this.status = STATUS.LANDED;
        const timeBonus = Math.max(0, 400 - Math.round(this.flightTime) * 2);
        this.score += 500 + timeBonus;
        this.flash(`Landed! +500, time bonus +${timeBonus}`, 6, now);
      } else if (onRunway && gentle && this.status === STATUS.FLYING) {
        // A soft touch-and-go on the strip: bounce back up, no damage.
        this.pos[1] = ground + 2.2;
        this.speed *= 0.94;
        this.pitch = Math.max(this.pitch, 2);
      } else if (this.status === STATUS.FLYING) {
        this.crash(now, ground);
      } else if (this.status === STATUS.PARKED) {
        this.pos[1] = ground + 2.2;
      }
    }

    // World edge: turn the plane back gently.
    const m = 2900;
    if (Math.abs(this.pos[0]) > m || Math.abs(this.pos[2]) > m) {
      this.heading = wrapAngleDeg(this.heading + 180);
      this.pos[0] = clamp(this.pos[0], -m, m);
      this.pos[2] = clamp(this.pos[2], -m, m);
      this.flash('Turning back — edge of the valley', 2, now);
    }
  }

  onRunway() {
    const dx = Math.abs(this.pos[0] - RUNWAY.x);
    const dz = Math.abs(this.pos[2] - RUNWAY.z);
    return dx < RUNWAY.width / 2 + 4 && dz < RUNWAY.length / 2;
  }

  crash(now) {
    this.status = STATUS.CRASHED;
    this.hull = 0;
    this.flash('Crashed! Press R to fly again', 6, now);
  }
}
