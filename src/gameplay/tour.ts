/** The 70-second film: ten takes cut together, each with its own lens. Some follow an animal wherever it happens to swim. */
import { cl, cromPoints, crossv, mix, nrmz, type Vec3 } from '../core/math';

export interface TourCameraState {
  pos: Vec3;
  target: Vec3;
  fwd: Vec3;
  right: Vec3;
  up: Vec3;
  /** 1 is the diver's own eye, smaller is a longer lens. */
  fovScale: number;
  /** Focus distance in metres and aperture; aperture 0 keeps everything sharp. */
  focus: number;
  aperture: number;
  /** Shot from a hand's breadth away: the camera may sit inside the reef's safety margin. */
  macro: boolean;
}

/** Where an animal is right now. */
export type Live = (kind: string, index: number) => { pos: Readonly<Vec3>; dir: Readonly<Vec3> } | undefined;

interface Take {
  sec: number;
  /** Camera and target path. With `on`, both are offsets in the animal's frame: right, up, ahead. */
  cam: readonly Vec3[];
  look: readonly Vec3[];
  fov: readonly [number, number];
  aperture?: number;
  /** Distance to hold sharp when it is not the target. */
  focus?: number;
  on?: readonly [kind: string, index: number, home: Vec3];
  macro?: boolean;
}

export const TAKES: readonly Take[] = [
  { sec: 9, cam: [[6.6, 2.9, 120], [6.2, 3.3, 114], [3.6, 5.2, 105], [1, 7.4, 96]], look: [[-2, 7.5, 80], [0, 9, 70], [0, 11, 50], [0, 13, 30]], fov: [0.95, 0.9], aperture: 0.004, focus: 14 },
  { sec: 6, cam: [[14.5, 0.5, 104.4], [14.35, 0.35, 104.15], [14.0, 0.25, 104.0]], look: [[13.3, -0.3, 102.7], [13.2, -0.3, 102.6], [13.1, -0.25, 102.5]], fov: [0.62, 0.55], aperture: 0.019, focus: 1.95, macro: true },
  { sec: 6, cam: [[18.0, 1.9, 91.0], [18.8, 2.0, 92.4], [19.4, 2.3, 94.2]], look: [[13.6, 1.5, 97.3], [13.5, 1.6, 97.2], [13.4, 1.7, 97.0]], fov: [0.82, 0.78], aperture: 0.007, macro: true },
  { sec: 7, on: ['turtle', 2, [4, 15, 88]], cam: [[2.7, 0.9, 2.2], [2.4, 0.8, 1.7], [1.9, 1.0, 1.9]], look: [[0, 0, 0.3], [0, 0, 0.3], [0, 0, 0.4]], fov: [0.72, 0.66], aperture: 0.012 },
  { sec: 9, cam: [[10, 16, 73], [12.5, 17.5, 76.5], [15.5, 19.5, 80.5]], look: [[21.9, 27, 81.9], [22.7, 28.5, 83.1], [23.5, 30.5, 84.3]], fov: [0.96, 0.84] },
  { sec: 7, on: ['manta', 2, [-40, 32, 62]], cam: [[2.4, -2.9, 4.2], [1.3, -3.1, 2.8], [0.2, -3.3, 1.2]], look: [[0, 0, 0.4], [0, 0, 0.1], [0, 0, -0.4]], fov: [0.95, 0.9] },
  { sec: 6, on: ['nettle', 2, [-60, 33, 98]], cam: [[3.6, -2.6, 3.4], [3.0, -2.4, 4.0], [2.2, -2.2, 4.5]], look: [[0, -1.2, 0], [0, -1.1, 0], [0, -1.0, 0]], fov: [0.85, 0.8] },
  { sec: 7, on: ['whale', 0, [42, 58, 84]], cam: [[-13, -5, 9], [-12, -4.6, 6], [-11.5, -4, 2.5]], look: [[0, 0, 1], [0, 0, 0.6], [0, 0, 0]], fov: [1, 1] },
  { sec: 6, cam: [[-96, -72, -262], [-94, -75, -260], [-90, -77.5, -256]], look: [[-76, -86, -241], [-75, -88, -240], [-75, -88, -241]], fov: [1, 0.95] },
  { sec: 7, cam: [[-6.5, 6.0, 56], [-7, 8.2, 48], [-6, 11.5, 40]], look: [[1, 11, 10], [0.5, 13, 0], [0, 14.4, 0]], fov: [1, 0.9] },
];
export const TOUR_DURATION_SEC = TAKES.reduce((s, t) => s + t.sec, 0);

const along = (p: readonly Vec3[], u: number): Vec3 => cromPoints(p, u * (p.length - 1), 1);

export function getTourCamera(t: number, live?: Live): TourCameraState {
  let q = ((t % TOUR_DURATION_SEC) + TOUR_DURATION_SEC) % TOUR_DURATION_SEC;
  let i = 0;
  while (i < TAKES.length - 1 && q >= TAKES[i].sec) q -= TAKES[i++].sec;
  const k = TAKES[i];
  const u = cl(q / k.sec, 0, 1);
  let pos = along(k.cam, u);
  let target = along(k.look, u);
  if (k.on) {
    const a = live?.(k.on[0], k.on[1]) ?? { pos: k.on[2], dir: [0, 0, 1] as Vec3 };
    const f = nrmz([a.dir[0], 0, a.dir[2]]);
    const r: Vec3 = [f[2], 0, -f[0]];
    const put = (o: Vec3): Vec3 => [a.pos[0] + r[0] * o[0] + f[0] * o[2], a.pos[1] + o[1], a.pos[2] + r[2] * o[0] + f[2] * o[2]];
    pos = put(pos);
    target = put(target);
  }
  // a hand holds this camera
  const sway = k.macro ? 0.012 : 0.05;
  target = [target[0] + sway * Math.sin(t * 0.9), target[1] + sway * Math.sin(t * 1.3 + 1), target[2] + sway * Math.cos(t * 0.7)];
  const fwd = nrmz([target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]]);
  const right = nrmz(crossv(fwd, Math.abs(fwd[1]) > 0.96 ? [0, 0, -1] : [0, 1, 0]));
  const up = nrmz(crossv(right, fwd));
  return { pos, target, fwd, right, up, fovScale: mix(k.fov[0], k.fov[1], u), focus: k.focus ?? Math.hypot(target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]), aperture: k.aperture ?? 0, macro: k.macro ?? false };
}
