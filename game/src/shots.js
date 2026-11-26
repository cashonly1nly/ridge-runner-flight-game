// Screenshot scenes: each one plays the real flight model forward from a fresh
// world for a fixed time, steered by a simple autopilot, so the frame is what a
// real flight looks like and the same seed always gives the same frame.
import { SHOTS, RINGS, RUNWAY } from './config.js';
import { terrainHeight } from './terrain.js';
import { deg2rad, rad2deg, wrapAngleDeg, clamp } from './math.js';

const STEP = 1 / 60;
const G = 9.8;

/**
 * Pitch stick for a wanted vertical speed: the pitch angle that gives it at the
 * current speed, eased toward proportionally — a direct position loop, so the
 * nose settles instead of seesawing around the target.
 */
function pitchForVs(plane, vsTarget) {
  const need = rad2deg(Math.asin(clamp(vsTarget / Math.max(plane.speed, 8), -0.9, 0.9)));
  return clamp((need - plane.pitch) * 0.15, -1, 1);
}

/**
 * Coordinated-turn autopilot toward a point: pick the turn rate that closes the
 * heading error, then the bank that gives that rate; pick the vertical speed
 * that closes the altitude error, then the pitch that gives it. Slows down when
 * close so the turn radius stays small enough to hit the gate.
 */
function steerTo(plane, target, cruiseSpeed) {
  const dx = target.x - plane.pos[0];
  const dz = target.z - plane.pos[2];
  const dy = target.y - plane.pos[1];
  const dist = Math.hypot(dx, dy, dz);
  const horiz = Math.hypot(dx, dz);
  const wantHeading = (Math.atan2(dx, -dz) * 180) / Math.PI;
  const headingErr = wrapAngleDeg(wantHeading - plane.heading);

  // Turn rate proportional to the error, capped; bank from the coordinated-turn law.
  const turnRate = clamp(deg2rad(headingErr) * 0.9, -0.38, 0.38); // rad/s
  const wantBank = clamp(rad2deg(Math.atan((plane.speed * turnRate) / G)), -48, 48);
  const rollCmd = clamp(wantBank / 55, -1, 1);

  // Altitude: vertical speed proportional to the error, then pitch from its error.
  const vsTarget = clamp(dy * 0.35, -9, 9);
  let pitchCmd = pitchForVs(plane, vsTarget);
  // Terrain clearance: pull up hard if the ground ahead is close.
  const aheadX = plane.pos[0] + Math.sin(deg2rad(plane.heading)) * 130;
  const aheadZ = plane.pos[2] - Math.cos(deg2rad(plane.heading)) * 130;
  const clearance = plane.pos[1] - terrainHeight(aheadX, aheadZ);
  if (clearance < 80) pitchCmd = Math.max(pitchCmd, 0.7);
  if (clearance < 40) pitchCmd = 1;

  const speedTarget = dist < 180 ? Math.min(cruiseSpeed, 38) : cruiseSpeed;
  const throttleCmd = plane.speed < speedTarget - 2 ? 0.9 : plane.speed > speedTarget + 2 ? -0.9 : 0;
  return { pitch: pitchCmd, roll: rollCmd, throttle: throttleCmd, brake: false };
}

function autopilot(plane) {
  const ring = plane.nextRing;
  if (ring) return steerTo(plane, { x: ring.x, y: ring.y, z: ring.z }, 46);
  // All rings done: line up for the runway, descending to the threshold.
  // Latch onto the final once close to the approach fix, so the two targets
  // never fight each other.
  const approach = { x: RUNWAY.x, y: 60, z: RUNWAY.z + RUNWAY.length / 2 + 540 };
  const dist = Math.hypot(approach.x - plane.pos[0], approach.z - plane.pos[2]);
  if (dist < 150) plane.landingPhase = 1;
  if (!plane.landingPhase) return steerTo(plane, approach, 44);
  // Final: fly the centreline like an ILS — heading corrects the cross-track
  // error, altitude follows a glide slope down to the threshold.
  const crosstrack = plane.pos[0] - RUNWAY.x;
  const wantHeading = clamp(-crosstrack * 0.12, -25, 25); // north is 0
  const headingErr = wrapAngleDeg(wantHeading - plane.heading);
  const turnRate = clamp(deg2rad(headingErr) * 0.9, -0.38, 0.38);
  const wantBank = clamp(rad2deg(Math.atan((plane.speed * turnRate) / G)), -48, 48);
  const southOfThreshold = Math.max(0, plane.pos[2] - (RUNWAY.z + RUNWAY.length / 2));
  // Over the strip, aim below the surface so the wheels find the ground.
  const glideAlt = southOfThreshold > 0 ? 15 + southOfThreshold * 0.055 : 12;
  // Steady descent until low, then flare onto the slope: a proportional-only
  // descent would float the whole strip and run out of runway.
  const vsTarget = plane.pos[1] > 22 ? -5.5 : clamp((glideAlt - plane.pos[1]) * 0.3, -3, 2);
  const pitchCmd = pitchForVs(plane, vsTarget);
  const throttleCmd = plane.speed < 31 ? 0.9 : plane.speed > 35 ? -0.9 : 0;
  return { pitch: pitchCmd, roll: clamp(wantBank / 55, -1, 1), throttle: throttleCmd, brake: false };
}

function simulate(plane, seconds, now) {
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    const t = now + i * STEP;
    if (plane.status === 'crashed' || plane.status === 'landed') break;
    if (plane.status === 'parked') {
      // Spool up on the strip, then roll.
      plane.step(STEP, { pitch: 0, roll: 0, throttle: 1, brake: false }, t);
      continue;
    }
    plane.step(STEP, autopilot(plane), t);
  }
}

/**
 * Set `plane` to the named scene and return { screen, camera, best }:
 * screen is 'title' | 'play' | 'landed' | 'crashed', camera 'chase' | 'cockpit'.
 */
export function stageShot(name, plane, now) {
  plane.reset();
  if (name === 'play') {
    plane.throttle = 0.65;
    simulate(plane, SHOTS.playSeconds, now);
    return { screen: plane.status === 'crashed' ? 'crashed' : 'play', camera: 'chase', best: plane.score };
  }
  if (name === 'approach') {
    plane.throttle = 0.65;
    simulate(plane, SHOTS.approachSeconds, now);
    return { screen: 'play', camera: 'cockpit', best: plane.score };
  }
  if (name === 'complete') {
    plane.throttle = 0.65;
    simulate(plane, SHOTS.completeSeconds, now);
    return { screen: plane.status === 'landed' ? 'landed' : 'play', camera: 'chase', best: plane.score };
  }
  // Default: title screen, plane parked on the strip, engine idling.
  plane.throttle = 0.25;
  plane.step(0, { pitch: 0, roll: 0, throttle: 0, brake: false }, now);
  return { screen: 'title', camera: 'chase', best: 0 };
}
