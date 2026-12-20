// Solstice Wings — global physics parameters, world geography, palette, and mission definitions.

export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.1;

export const MPS_TO_KNOTS = 1.94384;
export const METERS_TO_FEET = 3.28084;
export const MPS_TO_FPM = 196.8504;

export const GRAVITY = 9.81;

export const AIRCRAFT_SPECS = {
  name: 'SX-7 KESTREL',
  mass: 2450,
  wingArea: 18.5,
  maxThrust: 29500,
  afterburnerThrust: 45500,
  cruiseSpeed: 88,
  maxSpeed: 162,
  stallSpeedClean: 35,
  stallSpeedFlaps: 27,
  pitchRate: 1.55,
  rollRate: 2.35,
  yawRate: 0.72,
  fuelCapacity: 100,
  fuelBurnIdle: 0.22,
  fuelBurnCruise: 0.95,
  fuelBurnAfterburner: 3.4,
  gearHeight: 1.85,
  maxSafeSinkMps: 3.9,
  hardLandingSinkMps: 2.1,
  greasedLandingSinkMps: 0.95,
};

// Golden-hour sunset sun direction (normalized vector pointing toward the sun, low in NW sky).
export const SUN_DIR = (() => {
  const x = -0.34;
  const y = 0.21;
  const z = -0.916;
  const len = Math.hypot(x, y, z);
  return [x / len, y / len, z / len];
})();

export const SKY_PALETTE = {
  zenith: [0.09, 0.17, 0.36],
  midSky: [0.46, 0.31, 0.44],
  horizon: [0.99, 0.56, 0.29],
  sunGlow: [1.0, 0.86, 0.58],
  fogColor: [0.89, 0.54, 0.36],
  fogDensity: 0.00024,
};

// Island runway located on Solstice Atoll (heading 000/180 aligned North-South for scenic departures).
export const ISLAND_RUNWAY = {
  name: 'SOLSTICE AFB RWY 36/18',
  cx: 0,
  cz: 180,
  elevation: 18.0,
  length: 720,
  width: 38,
  headingRad: 0, // 0 = aligned North (-Z)
};

// Offshore Aircraft Carrier CVN-14 Solstice anchored in the golden western channel.
export const CARRIER = {
  name: 'CVN-14 SOLSTICE',
  cx: -760,
  cz: -480,
  deckY: 21.5,
  length: 280,
  beam: 58,
  headingRad: 0.22, // Slight angle into the sunset swell (NNE-ish)
  arrestorZMin: -95,
  arrestorZMax: 45,
};

// Sculpted islands of the Solstice Archipelago.
export const ISLANDS = [
  { id: 'solstice-atoll', name: 'Solstice Atoll', x: 0, z: 180, rx: 460, rz: 580, peak: 88, flatTop: true, seed: 11 },
  { id: 'caldera-peak', name: 'Caldera Peak', x: 960, z: -1240, rx: 620, rz: 560, peak: 315, caldera: true, seed: 23 },
  { id: 'beacon-crag', name: 'Beacon Crag', x: -1260, z: -1220, rx: 380, rz: 360, peak: 142, lighthouse: true, seed: 37 },
  { id: 'archway-reef', name: 'Archway Reef', x: -240, z: -1680, rx: 410, rz: 340, peak: 175, arch: true, seed: 53 },
  { id: 'emerald-cay', name: 'Emerald Cay', x: 1320, z: -160, rx: 360, rz: 420, peak: 128, seed: 71 },
  { id: 'coral-haven', name: 'Coral Haven', x: 840, z: 960, rx: 420, rz: 330, peak: 112, seed: 89 },
  { id: 'west-spire', name: 'West Spire', x: -1580, z: 220, rx: 310, rz: 340, peak: 158, seed: 101 },
];

export const LIGHTHOUSE_POS = { x: -1190, z: -1170 };

export const CAMERA_MODES = {
  CHASE: 'CHASE',
  COCKPIT: 'COCKPIT',
  ORBIT: 'ORBIT',
};

export const MISSION_DEFS = [
  {
    id: 'archipelago-ring-run',
    code: 'SORTIE 01',
    title: 'Archipelago Ring Run',
    subtitle: 'Thread 10 sunset aerial gates past the sea arch, volcano & lighthouse, then trap on CVN-14.',
    startMode: 'airborne',
    startPos: [0, 128, 380],
    startHeading: 0.0,
    startSpeed: 92,
    startFuel: 100,
    gearDown: false,
    requireLanding: 'carrier-or-runway',
    ringRadius: 27,
    rings: [
      { pos: [0, 124, -120], heading: 0.0, label: 'RUNWAY OVERFLY', bonusFuel: 2 },
      { pos: [-80, 118, -680], heading: -0.22, label: 'CHANNEL GATE', bonusFuel: 2 },
      { pos: [-220, 114, -1240], heading: -0.18, label: 'SEA ARCH ENTRY', bonusFuel: 3 },
      { pos: [-240, 108, -1680], heading: 0.22, label: 'ARCHWAY PASS', bonusFuel: 3 },
      { pos: [260, 195, -2060], heading: 1.05, label: 'VOLCANO CLIMB', bonusFuel: 3 },
      { pos: [980, 336, -1360], heading: 2.15, label: 'CALDERA RIDGE', bonusFuel: 4 },
      { pos: [1480, 224, -840], heading: 2.85, label: 'EMERALD DESCENT', bonusFuel: 3 },
      { pos: [720, 128, 120], heading: -1.95, label: 'LAGOON TURN', bonusFuel: 3 },
      { pos: [-895, 76, 125], heading: 0.22, label: 'CARRIER LINEUP', bonusFuel: 2 },
      { pos: [-817, 46, -226], heading: 0.22, label: 'FINAL APPROACH', bonusFuel: 2 },
    ],
  },
  {
    id: 'beacon-rescue-drop',
    code: 'SORTIE 02',
    title: 'Distress Beacon Patrol',
    subtitle: 'Take off from Runway 36, deliver low-pass relief drops across 6 island beacons on tight fuel, and land.',
    startMode: 'runway',
    startPos: [0, ISLAND_RUNWAY.elevation + AIRCRAFT_SPECS.gearHeight, ISLAND_RUNWAY.cz + 260],
    startHeading: 0.0,
    startSpeed: 0,
    startFuel: 68,
    gearDown: true,
    requireLanding: 'any',
    ringRadius: 30,
    rings: [
      { pos: [0, 74, -360], heading: -0.25, label: 'DEPARTURE GATE', bonusFuel: 4 },
      { pos: [-1060, 96, -1020], heading: -0.95, label: 'BEACON CRAG DROP', bonusFuel: 8 },
      { pos: [-340, 102, -1660], heading: 0.85, label: 'ARCHWAY COVE DROP', bonusFuel: 8 },
      { pos: [760, 154, -1480], heading: 1.45, label: 'CALDERA CAMP DROP', bonusFuel: 10 },
      { pos: [1220, 92, -320], heading: 2.65, label: 'EMERALD HARBOR DROP', bonusFuel: 8 },
      { pos: [580, 86, 560], heading: -2.15, label: 'RETURN CORRIDOR', bonusFuel: 6 },
    ],
  },
  {
    id: 'carrier-trap-circuit',
    code: 'SORTIE 03',
    title: 'Carrier Catapult & Trap',
    subtitle: 'Launch off CVN-14 Solstice, fly a tight naval circuit with flaps discipline, and catch the arrestor wire.',
    startMode: 'carrier',
    startPos: [CARRIER.cx - 12, CARRIER.deckY + AIRCRAFT_SPECS.gearHeight, CARRIER.cz + 62],
    startHeading: CARRIER.headingRad,
    startSpeed: 0,
    startFuel: 75,
    gearDown: true,
    requireLanding: 'carrier',
    ringRadius: 26,
    rings: [
      { pos: [-660, 82, -1020], heading: 0.15, label: 'CATAPULT CLIMB', bonusFuel: 4 },
      { pos: [-960, 128, -1480], heading: -1.1, label: 'CROSSWIND TURN', bonusFuel: 5 },
      { pos: [-1460, 132, -880], heading: -2.95, label: 'DOWNWIND ABEAM', bonusFuel: 5 },
      { pos: [-1380, 108, -120], heading: 2.95, label: 'BASE ENTRY', bonusFuel: 5 },
      { pos: [-1020, 82, 160], heading: 0.55, label: 'FINAL TURN', bonusFuel: 6 },
      { pos: [-817, 44, -226], heading: 0.22, label: 'GLIDESLOPE BALL', bonusFuel: 4 },
    ],
  },
];
