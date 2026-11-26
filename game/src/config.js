// Ridge Runner — tuning constants. Units: metres, seconds, degrees where named.
export const SEED = 20261126;

export const WORLD = {
  size: 6000,          // terrain spans -3000..3000 m on x and z
  grid: 120,           // heightfield vertices per side
  maxHeight: 520,      // highest peak, metres above sea level
  valleyDepth: 0,      // valley floor height
};

export const PLANE = {
  maxSpeed: 92,        // m/s at full throttle (~179 kt)
  cruiseSpeed: 55,
  stallSpeed: 22,      // below this the wing stops flying
  accel: 14,           // m/s^2 toward throttle target speed
  drag: 0.12,
  pitchRate: 55,       // deg/s at full stick
  rollRate: 110,       // deg/s at full stick
  turnFactor: 0.9,     // how much bank turns the nose
  climbFactor: 1.0,
  fuelBurn: 0.0016,    // fraction per second at full throttle
  fuelCapacity: 100,
};

export const RUNWAY = {
  // Pine Creek airstrip: a flat strip in the valley, heading north (0 deg).
  x: -40, z: -1150, length: 620, width: 34, headingDeg: 0,
};

export const RINGS = [
  { x: 120,  z: -700,  y: 150, r: 26 },
  { x: 520,  z: -350,  y: 185, r: 26 },
  { x: 900,  z: 150,   y: 210, r: 24 },
  { x: 700,  z: 700,   y: 235, r: 24 },
  { x: 150,  z: 1050,  y: 250, r: 24 },
  { x: -450, z: 900,   y: 230, r: 24 },
  { x: -850, z: 350,   y: 205, r: 26 },
  { x: -600, z: -350,  y: 175, r: 26 },
];

export const START = {
  // Parked at the north end of the strip, facing south down the valley toward ring 1.
  x: -40, z: -1420, y: 0, headingDeg: 180,
};

export const CAMERA = {
  chaseDistance: 15,
  chaseHeight: 4.5,
  cockpitOffset: [0, 1.35, 1.2],
};

export const SHOTS = {
  startSeconds: 0,
  playSeconds: 34,
  approachSeconds: 96,
  completeSeconds: 300,
};
