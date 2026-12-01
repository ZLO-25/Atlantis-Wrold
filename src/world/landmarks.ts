export type DistrictId =
  | 'plaza'
  | 'colonnade'
  | 'canal'
  | 'poseidon'
  | 'amphitheater'
  | 'shipwreck'
  | 'gardens'
  | 'abyss';

export interface DistrictDef {
  id: DistrictId;
  x: number;
  y: number;
  z: number;
  radius: number;
  pose: [number, number, number, number, number, number];
  minY?: number;
  maxY?: number;
}

export interface ConduitDef {
  id: number;
  bit: number;
  key: string;
  x: number;
  y: number;
  z: number;
  hue: number;
  district: DistrictId;
}

export interface SteleDef {
  id: number;
  key: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  district: DistrictId;
}

export interface ColliderCylinder {
  kind: 'cyl';
  x: number;
  y0: number;
  y1: number;
  z: number;
  r: number;
}

export interface ColliderBox {
  kind: 'box';
  cx: number;
  cy: number;
  cz: number;
  hx: number;
  hy: number;
  hz: number;
  yaw: number;
}

export interface ColliderSphere {
  kind: 'sph';
  x: number;
  y: number;
  z: number;
  r: number;
}

export type Collider = ColliderCylinder | ColliderBox | ColliderSphere;

export type SchoolSpec = [number, number, number, number, number, number, number, number];
export type MantaSpec = [number, number, number, number, number, number, number, number];

export const DISTRICTS: ReadonlyArray<DistrictDef> = [
  {
    id: 'plaza',
    x: 0,
    y: 15,
    z: 0,
    radius: 42,
    pose: [0, 14, 38, 0, 22, 0],
  },
  {
    id: 'colonnade',
    x: 0,
    y: 12,
    z: 0,
    radius: 74,
    pose: [32, 9, 44, 0, 16, 0],
  },
  {
    id: 'canal',
    x: 60,
    y: 8,
    z: 60,
    radius: 36,
    pose: [60, 16, 60, 0, 10, 0],
  },
  {
    id: 'poseidon',
    x: 57,
    y: 18,
    z: -100,
    radius: 38,
    pose: [57, 18, -68, 57, 30, -100],
  },
  {
    id: 'amphitheater',
    x: 57,
    y: 2,
    z: 100,
    radius: 34,
    pose: [57, 14, 130, 57, 2, 100],
  },
  {
    id: 'shipwreck',
    x: -113,
    y: 10,
    z: 113,
    radius: 42,
    pose: [-88, 14, 128, -113, 8, 113],
  },
  {
    id: 'gardens',
    x: -86,
    y: 4,
    z: -56,
    radius: 46,
    pose: [-70, 6, -45, -90, 4, -62],
  },
  {
    id: 'abyss',
    x: -78,
    y: -80,
    z: -245,
    radius: 90,
    pose: [-54, -76, -252, -78, -90, -245],
    maxY: -36,
  },
];

export const CONDUITS: ReadonlyArray<ConduitDef> = [
  { id: 0, bit: 1, key: 'conduit_poseidon', x: 79, y: 0, z: -118, hue: 0.57, district: 'poseidon' },
  { id: 1, bit: 2, key: 'conduit_amphitheater', x: 72, y: 0, z: 122, hue: 0.42, district: 'amphitheater' },
  { id: 2, bit: 4, key: 'conduit_shipwreck', x: -136, y: 0, z: 128, hue: 0.14, district: 'shipwreck' },
  { id: 3, bit: 8, key: 'conduit_abyss', x: -78, y: -95, z: -245, hue: 0.71, district: 'abyss' },
];

export const STELAE: ReadonlyArray<SteleDef> = [
  { id: 0, key: 'stele_plaza', x: 0, y: 0.6, z: 34, yaw: 0, district: 'plaza' },
  { id: 1, key: 'stele_colonnade', x: -46, y: 0, z: 18, yaw: 1.15, district: 'colonnade' },
  { id: 2, key: 'stele_canal', x: 64, y: 4.5, z: 64, yaw: -2.35, district: 'canal' },
  { id: 3, key: 'stele_poseidon', x: 38, y: 0, z: -88, yaw: 0.65, district: 'poseidon' },
  { id: 4, key: 'stele_amphitheater', x: 40, y: 0, z: 96, yaw: 2.1, district: 'amphitheater' },
  { id: 5, key: 'stele_shipwreck', x: -84, y: 0, z: 108, yaw: -0.95, district: 'shipwreck' },
  { id: 6, key: 'stele_gardens', x: -82, y: 0, z: -48, yaw: 0.35, district: 'gardens' },
  { id: 7, key: 'stele_abyss', x: -64, y: -95, z: -234, yaw: 2.6, district: 'abyss' },
];

export const SCHOOLS: ReadonlyArray<SchoolSpec> = [
  [-108, 10, 105, 22, 0.2, 0, 0.8, 9],
  [0, 20, 0, 62, 0.12, 1.7, 0.7, 12],
  [-60, 8, -62, 28, 0.16, 3.1, 0.6, 8],
  [57, 22, -100, 30, 0.14, 4.4, 0.9, 12],
  [60, 12, 92, 30, 0.17, 5.2, 0.6, 9],
  [0, 46, 0, 105, 0.07, 2.2, 1.0, 16],
];

export const MANTAS: ReadonlyArray<MantaSpec> = [
  [0, 34, 0, 72, 0.055, 0, 1.5, 0],
  [0, 27, 0, 108, -0.04, 2, 1.5, 0],
  [-40, 30, 35, 28, 0.07, 0.8, 1.4, 0],
  [60, 32, -40, 56, -0.05, 1, 1.5, 0],
  [60, 22, 92, 30, 0.06, 1.5, 1.5, 0],
  [20, 18, -10, 40, 0.09, 3, 1.5, 0],
  [-78, -48, -240, 44, 0.045, 0.4, 1.8, 0],
  [-92, -68, -252, 30, -0.06, 2.5, 1.5, 0],
];

export const TOUR_POSES: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
  [0, 15, 118, 0, 24, 0],
  [32, 9, 44, 0, 16, 0],
  [58, 17, -10, 62, 34, -90],
  [-70, 13, 134, -98, 8, 98],
  [-70, 6, -45, -90, 4, -62],
  [100, 48, 165, 40, -4, 88],
  [-54, -76, -252, -78, -90, -245],
  [0, 54, 138, 0, 28, 0],
];

// 15 keyframes -> 14 segments * 5s = 70s cinematic tour (preserving round-5 Poseidon clearance + diving into -95m Abyss)
export const FK: ReadonlyArray<number> = [
  0, 7, 92, 0, 26, 0,
  -2, 9, 59, 0, 24, 0,
  13, 12, 29, 0, 18, 0,
  26, 20, -13, 0, 20, 0,
  30, 34, -52, 57, 26, -100,
  112, 26, -62, 57, 22, -100,
  104, 26, -38, 110, 10, 0,
  106, 14, 60, 57, -4, 100,
  66, 18, 124, 0, 10, 120,
  -39, 19, 121, -113, 6, 113,
  -61, 38, 89, -113, 8, 113,
  -79, 16, 38, -80, 3, -50,
  -66, 42, -188, -76, -50, -245,
  -54, -72, -252, -78, -90, -245,
  -84, 46, -186, 0, 22, 0,
];

export const TOUR_KEYFRAME_COUNT = 15;
export const TOUR_DURATION_SEC = (TOUR_KEYFRAME_COUNT - 1) * 5;
