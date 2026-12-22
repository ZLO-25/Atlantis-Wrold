import {
  type Vec3,
  cl,
  cromPoints,
  crossv,
  mix,
  nrmz,
} from '../core/math';
import {
  type Collider,
  FK,
  MANTAS,
  TOUR_DURATION_SEC,
  TOUR_KEYFRAME_COUNT,
  TOUR_POSES,
} from '../world/landmarks';
import { terrainHeight } from '../world/terrain';

export const PLAYER_RADIUS = 1.35;
export const OUTER_SOFT_RADIUS = 345;
export const OUTER_HARD_RADIUS = 365;
export const WATER_DAMP_Y = 60;
export const WATER_HARD_Y = 75;
export const SONAR_SPEED = 115;
export const SONAR_MAX_RADIUS = 265;

const GRID_MIN = -420;
const GRID_MAX = 420;
const GRID_CELL_SIZE = 16;
const GRID_DIM = Math.ceil((GRID_MAX - GRID_MIN) / GRID_CELL_SIZE); // 53

export interface DiveInput {
  forward: number; // -1..1 (backward..forward)
  strafe: number; // -1..1 (left..right)
  ascend: number; // -1..1 (descend..ascend)
  boost: boolean;
}

export interface MantaHit {
  idx: number;
  dist: number;
  pos: Vec3;
}

export interface CameraBasis {
  pos: Vec3;
  fwd: Vec3;
  right: Vec3;
  up: Vec3;
  fovScale: number;
}

export interface TourCameraState {
  pos: Vec3;
  target: Vec3;
  fwd: Vec3;
  right: Vec3;
  up: Vec3;
}

const FK_CAM_PTS: ReadonlyArray<Vec3> = Array.from({ length: TOUR_KEYFRAME_COUNT }, (_, i) => [
  FK[i * 6],
  FK[i * 6 + 1],
  FK[i * 6 + 2],
]);

const FK_TGT_PTS: ReadonlyArray<Vec3> = Array.from({ length: TOUR_KEYFRAME_COUNT }, (_, i) => [
  FK[i * 6 + 3],
  FK[i * 6 + 4],
  FK[i * 6 + 5],
]);

export function computeMantaWorldPos(mantaIdx: number, t: number): Vec3 {
  const m = MANTAS[mantaIdx];
  if (!m) return [0, 0, 0];
  const a = t * m[4] + m[5];
  return [
    m[0] + Math.cos(a) * m[3],
    m[1] + Math.sin(a * 2) * 3,
    m[2] + Math.sin(a) * m[3] * 0.85,
  ];
}

export function computeMantaFlightDir(mantaIdx: number, t: number): Vec3 {
  const p0 = computeMantaWorldPos(mantaIdx, t);
  const p1 = computeMantaWorldPos(mantaIdx, t + 0.4);
  return nrmz([p1[0] - p0[0] + 1e-5, p1[1] - p0[1], p1[2] - p0[2]]);
}

export function findNearestManta(pos: readonly [number, number, number], t: number, maxDist = 11): MantaHit | null {
  let best: MantaHit | null = null;
  for (let i = 0; i < MANTAS.length; i++) {
    const mp = computeMantaWorldPos(i, t);
    const dist = Math.hypot(mp[0] - pos[0], mp[1] - pos[1], mp[2] - pos[2]);
    if (dist <= maxDist && (!best || dist < best.dist)) {
      best = { idx: i, dist, pos: mp };
    }
  }
  return best;
}

export function currentForce(pos: readonly [number, number, number], t: number): Vec3 {
  const r = Math.hypot(pos[0], pos[2]);
  const ang = Math.atan2(pos[2], pos[0]);
  const canalBand = Math.exp(-Math.pow((r - 85) / 24, 2));
  const trenchDist = Math.hypot(pos[0] + 78, pos[2] + 245);
  const trenchRim = Math.exp(-Math.pow((trenchDist - 60) / 45, 2));

  const swirlSpeed = 0.55 + 1.15 * canalBand + 1.35 * trenchRim;
  const tx = -Math.sin(ang) * swirlSpeed;
  const tz = Math.cos(ang) * swirlSpeed;

  const waveX = Math.sin(pos[2] * 0.03 + t * 0.42) * 0.48;
  const waveY = Math.sin(pos[0] * 0.025 - pos[2] * 0.02 + t * 0.55) * 0.24;
  const waveZ = Math.cos(pos[0] * 0.03 - t * 0.37) * 0.48;

  return [tx + waveX, waveY, tz + waveZ];
}

export function getTourCamera(t: number): TourCameraState {
  const tLoop = ((t % TOUR_DURATION_SEC) + TOUR_DURATION_SEC) % TOUR_DURATION_SEC;
  const pos = cromPoints(FK_CAM_PTS, tLoop, 5);
  const target = cromPoints(FK_TGT_PTS, tLoop, 5);
  const fwd = nrmz([target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]]);
  const upRef: Vec3 = Math.abs(fwd[1]) > 0.96 ? [0, 0, -1] : [0, 1, 0];
  const right = nrmz(crossv(fwd, upRef));
  const up = nrmz(crossv(right, fwd));
  return { pos, target, fwd, right, up };
}

export class SpatialColliderGrid {
  private readonly colliders: ReadonlyArray<Collider>;
  private readonly cells: number[][];
  private readonly visitedStamp: Uint32Array;
  private readonly candidates: number[] = [];
  private stamp = 1;

  constructor(colliders: ReadonlyArray<Collider>) {
    this.colliders = colliders;
    this.cells = Array.from({ length: GRID_DIM * GRID_DIM }, () => []);
    this.visitedStamp = new Uint32Array(colliders.length);

    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      let minX = 0;
      let maxX = 0;
      let minZ = 0;
      let maxZ = 0;

      if (c.kind === 'cyl') {
        minX = c.x - c.r;
        maxX = c.x + c.r;
        minZ = c.z - c.r;
        maxZ = c.z + c.r;
      } else if (c.kind === 'sph') {
        minX = c.x - c.r;
        maxX = c.x + c.r;
        minZ = c.z - c.r;
        maxZ = c.z + c.r;
      } else {
        const ca = Math.abs(Math.cos(c.yaw));
        const sa = Math.abs(Math.sin(c.yaw));
        const ex = ca * c.hx + sa * c.hz;
        const ez = sa * c.hx + ca * c.hz;
        minX = c.cx - ex;
        maxX = c.cx + ex;
        minZ = c.cz - ez;
        maxZ = c.cz + ez;
      }

      const cx0 = cl(Math.floor((minX - GRID_MIN) / GRID_CELL_SIZE), 0, GRID_DIM - 1);
      const cx1 = cl(Math.floor((maxX - GRID_MIN) / GRID_CELL_SIZE), 0, GRID_DIM - 1);
      const cz0 = cl(Math.floor((minZ - GRID_MIN) / GRID_CELL_SIZE), 0, GRID_DIM - 1);
      const cz1 = cl(Math.floor((maxZ - GRID_MIN) / GRID_CELL_SIZE), 0, GRID_DIM - 1);

      for (let cz = cz0; cz <= cz1; cz++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          this.cells[cz * GRID_DIM + cx].push(i);
        }
      }
    }
  }

  queryNear(x: number, z: number, radius: number): ReadonlyArray<number> {
    this.candidates.length = 0;
    this.stamp++;
    if (this.stamp === 0) {
      this.visitedStamp.fill(0);
      this.stamp = 1;
    }

    const cx0 = cl(Math.floor((x - radius - GRID_MIN) / GRID_CELL_SIZE), 0, GRID_DIM - 1);
    const cx1 = cl(Math.floor((x + radius - GRID_MIN) / GRID_CELL_SIZE), 0, GRID_DIM - 1);
    const cz0 = cl(Math.floor((z - radius - GRID_MIN) / GRID_CELL_SIZE), 0, GRID_DIM - 1);
    const cz1 = cl(Math.floor((z + radius - GRID_MIN) / GRID_CELL_SIZE), 0, GRID_DIM - 1);

    const s = this.stamp;
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const list = this.cells[cz * GRID_DIM + cx];
        for (let i = 0; i < list.length; i++) {
          const idx = list[i];
          if (this.visitedStamp[idx] !== s) {
            this.visitedStamp[idx] = s;
            this.candidates.push(idx);
          }
        }
      }
    }
    return this.candidates;
  }

  resolvePlayerCollisions(pos: Vec3, vel: Vec3, radius = PLAYER_RADIUS): void {
    const pushAndSlide = (nx: number, ny: number, nz: number, pen: number): void => {
      if (pen <= 0 || !Number.isFinite(pen)) return;
      pos[0] += nx * pen;
      pos[1] += ny * pen;
      pos[2] += nz * pen;
      const vn = vel[0] * nx + vel[1] * ny + vel[2] * nz;
      if (vn < 0) {
        vel[0] -= vn * nx;
        vel[1] -= vn * ny;
        vel[2] -= vn * nz;
      }
    };

    for (let iter = 0; iter < 3; iter++) {
      const nearby = this.queryNear(pos[0], pos[2], radius + 2);
      for (let i = 0; i < nearby.length; i++) {
        const c = this.colliders[nearby[i]];

        if (c.kind === 'cyl') {
          const yMin = Math.min(c.y0, c.y1);
          const yMax = Math.max(c.y0, c.y1);
          if (pos[1] < yMin - radius || pos[1] > yMax + radius) continue;

          const dx = pos[0] - c.x;
          const dz = pos[2] - c.z;
          const hDist = Math.hypot(dx, dz);
          if (hDist >= c.r + radius) continue;

          if (pos[1] >= yMin && pos[1] <= yMax) {
            if (hDist > c.r) {
              if (hDist > 1e-6) {
                pushAndSlide(dx / hDist, 0, dz / hDist, c.r + radius - hDist);
              } else {
                pushAndSlide(1, 0, 0, c.r + radius);
              }
            } else {
              const penSide = c.r + radius - hDist;
              const penTop = yMax + radius - pos[1];
              const penBot = pos[1] - (yMin - radius);
              if (penTop <= penSide && penTop <= penBot) {
                pushAndSlide(0, 1, 0, penTop);
              } else if (penBot <= penSide && penBot < penTop) {
                pushAndSlide(0, -1, 0, penBot);
              } else if (hDist > 1e-6) {
                pushAndSlide(dx / hDist, 0, dz / hDist, penSide);
              } else {
                pushAndSlide(1, 0, 0, penSide);
              }
            }
          } else {
            const capY = pos[1] > yMax ? yMax : yMin;
            const dy = pos[1] - capY;
            if (hDist <= c.r) {
              const ady = Math.abs(dy);
              if (ady < radius) {
                pushAndSlide(0, dy >= 0 ? 1 : -1, 0, radius - ady);
              }
            } else {
              const rimOut = hDist - c.r;
              const dist = Math.hypot(rimOut, dy);
              if (dist < radius && dist > 1e-6) {
                const hScale = rimOut / (hDist * dist);
                pushAndSlide(dx * hScale, dy / dist, dz * hScale, radius - dist);
              } else if (dist <= 1e-6) {
                pushAndSlide(0, dy >= 0 ? 1 : -1, 0, radius);
              }
            }
          }
        } else if (c.kind === 'box') {
          const dx = pos[0] - c.cx;
          const dy = pos[1] - c.cy;
          const dz = pos[2] - c.cz;
          const cosY = Math.cos(c.yaw);
          const sinY = Math.sin(c.yaw);

          // World -> OBB local using Ry^T (since mk's Ry maps local -> world via [c*lx + s*lz, ly, -s*lx + c*lz])
          const lx = cosY * dx - sinY * dz;
          const ly = dy;
          const lz = sinY * dx + cosY * dz;

          const qx = cl(lx, -c.hx, c.hx);
          const qy = cl(ly, -c.hy, c.hy);
          const qz = cl(lz, -c.hz, c.hz);

          const ox = lx - qx;
          const oy = ly - qy;
          const oz = lz - qz;
          const dist = Math.hypot(ox, oy, oz);

          if (dist >= radius) continue;

          let nlx = 0;
          let nly = 0;
          let nlz = 0;
          let pen = 0;

          if (dist > 1e-6) {
            nlx = ox / dist;
            nly = oy / dist;
            nlz = oz / dist;
            pen = radius - dist;
          } else {
            const px = c.hx - Math.abs(lx);
            const py = c.hy - Math.abs(ly);
            const pz = c.hz - Math.abs(lz);
            if (px <= py && px <= pz) {
              nlx = lx >= 0 ? 1 : -1;
              pen = px + radius;
            } else if (py <= px && py <= pz) {
              nly = ly >= 0 ? 1 : -1;
              pen = py + radius;
            } else {
              nlz = lz >= 0 ? 1 : -1;
              pen = pz + radius;
            }
          }

          // Local -> World via Ry
          const wnx = cosY * nlx + sinY * nlz;
          const wny = nly;
          const wnz = -sinY * nlx + cosY * nlz;
          pushAndSlide(wnx, wny, wnz, pen);
        } else {
          const dx = pos[0] - c.x;
          const dy = pos[1] - c.y;
          const dz = pos[2] - c.z;
          const dist = Math.hypot(dx, dy, dz);
          const minD = c.r + radius;
          if (dist < minD) {
            if (dist > 1e-6) {
              pushAndSlide(dx / dist, dy / dist, dz / dist, minD - dist);
            } else {
              pushAndSlide(0, 1, 0, minD);
            }
          }
        }
      }

      // Terrain floor clamp (allows full exploration from -8m amphitheater down to -95m Abyssal Rift)
      const floorY = terrainHeight(pos[0], pos[2]) + 1.5;
      if (pos[1] < floorY) {
        pos[1] = floorY;
        if (vel[1] < 0) vel[1] = 0;
      }
    }

    // Outer boundary: soft resistance beyond 345m, hard clamp at 365m
    const rHoriz = Math.hypot(pos[0], pos[2]);
    if (rHoriz > OUTER_HARD_RADIUS) {
      const rx = pos[0] / rHoriz;
      const rz = pos[2] / rHoriz;
      pos[0] = rx * OUTER_HARD_RADIUS;
      pos[2] = rz * OUTER_HARD_RADIUS;
      const radialVel = vel[0] * rx + vel[2] * rz;
      if (radialVel > 0) {
        vel[0] -= radialVel * rx;
        vel[2] -= radialVel * rz;
      }
    }

    // Water surface clamp at y <= 75m
    if (pos[1] > WATER_HARD_Y) {
      pos[1] = WATER_HARD_Y;
      if (vel[1] > 0) vel[1] = 0;
    }
  }
}

export class DiveController {
  readonly grid: SpatialColliderGrid;
  pos: Vec3;
  vel: Vec3 = [0, 0, 0];
  yaw: number;
  pitch: number;
  fwd: Vec3 = [0, 0, -1];
  right: Vec3 = [1, 0, 0];
  up: Vec3 = [0, 1, 0];

  fovScale = 1.0;
  currentStrength = 0;
  bobEnabled = true;
  mantaGlideIdx = -1;
  /** Thruster upgrade. */
  boostScale = 1;

  spotlightOn = false;
  spotlightIntensity = 0;
  sonarOrigin: Vec3 = [0, 0, 0];
  sonarRadius = -1;

  private bobPhase = 0;
  private bobAmp = 0;

  constructor(
    colliders: ReadonlyArray<Collider>,
    startPos: Vec3 = [0, 15, 118],
    startYaw = 0,
    startPitch = 0.08,
  ) {
    this.grid = new SpatialColliderGrid(colliders);
    this.pos = [startPos[0], startPos[1], startPos[2]];
    this.yaw = startYaw;
    this.pitch = cl(startPitch, -1.48, 1.48);
    this.updateBasis();
  }

  setLook(yaw: number, pitch: number): void {
    this.yaw = yaw;
    this.pitch = cl(pitch, -1.48, 1.48);
    this.updateBasis();
  }

  addLookDelta(dYaw: number, dPitch: number): void {
    this.yaw += dYaw;
    this.pitch = cl(this.pitch + dPitch, -1.48, 1.48);
    this.updateBasis();
  }

  lookAt(target: readonly [number, number, number]): void {
    const dir = nrmz([target[0] - this.pos[0], target[1] - this.pos[1], target[2] - this.pos[2]]);
    this.yaw = Math.atan2(dir[0], -dir[2]);
    this.pitch = cl(Math.asin(cl(dir[1], -1, 1)), -1.48, 1.48);
    this.updateBasis();
  }

  snapToPose(poseIdx: number): void {
    const pose = TOUR_POSES[cl(poseIdx, 0, TOUR_POSES.length - 1)];
    if (!pose) return;
    this.mantaGlideIdx = -1;
    this.pos = [pose[0], pose[1], pose[2]];
    this.vel = [0, 0, 0];
    this.lookAt([pose[3], pose[4], pose[5]]);
  }

  toggleSpotlight(): boolean {
    this.spotlightOn = !this.spotlightOn;
    return this.spotlightOn;
  }

  triggerSonar(): void {
    this.sonarOrigin = [this.pos[0], this.pos[1], this.pos[2]];
    this.sonarRadius = 0.01;
  }

  attachManta(idx: number): boolean {
    if (idx < 0 || idx >= MANTAS.length) return false;
    this.mantaGlideIdx = idx;
    return true;
  }

  detachManta(preserveMomentum = true): void {
    if (this.mantaGlideIdx < 0) return;
    if (!preserveMomentum) {
      this.vel = [0, 0, 0];
    }
    this.mantaGlideIdx = -1;
  }

  getSpeed(): number {
    return Math.hypot(this.vel[0], this.vel[1], this.vel[2]);
  }

  private updateBasis(): void {
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    const cy = Math.cos(this.yaw);
    const sy = Math.sin(this.yaw);

    this.fwd = [sy * cp, sp, -cy * cp];
    this.right = nrmz(crossv(this.fwd, [0, 1, 0]));
    this.up = nrmz(crossv(this.right, this.fwd));
  }

  update(dt: number, timeSec: number, input: DiveInput): void {
    const safeDt = cl(dt, 0.0001, 0.05);
    this.updateBasis();

    // Spotlight smooth intensity lerp
    const spotTarget = this.spotlightOn ? 1 : 0;
    this.spotlightIntensity = mix(this.spotlightIntensity, spotTarget, 1 - Math.exp(-12 * safeDt));

    // Sonar wave expansion
    if (this.sonarRadius >= 0) {
      this.sonarRadius += SONAR_SPEED * safeDt;
      if (this.sonarRadius > SONAR_MAX_RADIUS) {
        this.sonarRadius = -1;
      }
    }

    const hasDirectionalInput =
      Math.abs(input.forward) > 0.05 ||
      Math.abs(input.strafe) > 0.05 ||
      Math.abs(input.ascend) > 0.05;

    // Manta Ray Slipstream Glide
    if (this.mantaGlideIdx >= 0) {
      if (hasDirectionalInput) {
        this.detachManta(true);
      } else {
        const mPos = computeMantaWorldPos(this.mantaGlideIdx, timeSec);
        const fDir = computeMantaFlightDir(this.mantaGlideIdx, timeSec);
        const targetPos: Vec3 = [
          mPos[0] - fDir[0] * 6.5,
          mPos[1] - fDir[1] * 6.5 + 2.4,
          mPos[2] - fDir[2] * 6.5,
        ];
        const prevX = this.pos[0];
        const prevY = this.pos[1];
        const prevZ = this.pos[2];
        const blend = 1 - Math.exp(-8.5 * safeDt);
        this.pos[0] = mix(this.pos[0], targetPos[0], blend);
        this.pos[1] = mix(this.pos[1], targetPos[1], blend);
        this.pos[2] = mix(this.pos[2], targetPos[2], blend);
        this.vel[0] = (this.pos[0] - prevX) / safeDt;
        this.vel[1] = (this.pos[1] - prevY) / safeDt;
        this.vel[2] = (this.pos[2] - prevZ) / safeDt;

        this.grid.resolvePlayerCollisions(this.pos, this.vel, PLAYER_RADIUS);
        const targetFov = input.boost ? 1.11 : 1.05;
        this.fovScale = mix(this.fovScale, targetFov, 1 - Math.exp(-6 * safeDt));
        this.currentStrength = Math.hypot(...currentForce(this.pos, timeSec));
        return;
      }
    }

    // 6-DOF Submersible Thrust
    let ax =
      this.fwd[0] * input.forward +
      this.right[0] * input.strafe;
    let ay =
      this.fwd[1] * input.forward +
      this.right[1] * input.strafe +
      input.ascend;
    let az =
      this.fwd[2] * input.forward +
      this.right[2] * input.strafe;

    const aLen = Math.hypot(ax, ay, az);
    if (aLen > 1) {
      ax /= aLen;
      ay /= aLen;
      az /= aLen;
    }

    const thrust = input.boost ? 66 * this.boostScale : 34;
    this.vel[0] += ax * thrust * safeDt;
    this.vel[1] += ay * thrust * safeDt;
    this.vel[2] += az * thrust * safeDt;

    // Ocean current drift
    const cf = currentForce(this.pos, timeSec);
    this.currentStrength = Math.hypot(cf[0], cf[1], cf[2]);
    this.vel[0] += cf[0] * safeDt * 1.15;
    this.vel[1] += cf[1] * safeDt * 1.15;
    this.vel[2] += cf[2] * safeDt * 1.15;

    // Outer soft boundary resistance (345m .. 365m)
    const rHoriz = Math.hypot(this.pos[0], this.pos[2]);
    if (rHoriz > OUTER_SOFT_RADIUS) {
      const excess = (rHoriz - OUTER_SOFT_RADIUS) / (OUTER_HARD_RADIUS - OUTER_SOFT_RADIUS);
      const rx = this.pos[0] / rHoriz;
      const rz = this.pos[2] / rHoriz;
      const pushBack = cl(excess, 0, 1.5) * 48 * safeDt;
      this.vel[0] -= rx * pushBack;
      this.vel[2] -= rz * pushBack;
    }

    // Water surface soft buoyancy damping (60m .. 75m)
    if (this.pos[1] > WATER_DAMP_Y) {
      const surfExcess = cl((this.pos[1] - WATER_DAMP_Y) / (WATER_HARD_Y - WATER_DAMP_Y), 0, 1);
      this.vel[1] -= surfExcess * 24 * safeDt;
      if (this.vel[1] > 0) {
        this.vel[1] *= Math.exp(-3.5 * surfExcess * safeDt);
      }
    }

    // Submersible hydrodynamic drag
    const drag = Math.exp(-3.2 * safeDt);
    this.vel[0] *= drag;
    this.vel[1] *= drag;
    this.vel[2] *= drag;

    this.pos[0] += this.vel[0] * safeDt;
    this.pos[1] += this.vel[1] * safeDt;
    this.pos[2] += this.vel[2] * safeDt;

    this.grid.resolvePlayerCollisions(this.pos, this.vel, PLAYER_RADIUS);

    const spd = this.getSpeed();
    const boostActive = input.boost && aLen > 0.05;
    const targetFov = boostActive ? 1.095 : 1 + cl(spd / 45, 0, 1) * 0.035;
    this.fovScale = mix(this.fovScale, targetFov, 1 - Math.exp(-7 * safeDt));

    if (this.bobEnabled) {
      const moveRatio = cl(spd / 14, 0, 1);
      this.bobPhase += safeDt * (2.6 + moveRatio * 3.8);
      this.bobAmp = mix(this.bobAmp, moveRatio * 0.14, 1 - Math.exp(-8 * safeDt));
    } else {
      this.bobAmp = mix(this.bobAmp, 0, 1 - Math.exp(-10 * safeDt));
    }
  }

  getCameraBasis(timeSec = 0): CameraBasis {
    let bx = this.pos[0];
    let by = this.pos[1];
    let bz = this.pos[2];

    if (this.bobEnabled && this.mantaGlideIdx < 0 && this.bobAmp > 1e-4) {
      const swayX = Math.cos(this.bobPhase * 0.5) * this.bobAmp * 0.55;
      const swayY = Math.sin(this.bobPhase) * this.bobAmp;
      bx += this.right[0] * swayX + this.up[0] * swayY;
      by += this.right[1] * swayX + this.up[1] * swayY;
      bz += this.right[2] * swayX + this.up[2] * swayY;
    } else if (this.mantaGlideIdx >= 0 && this.bobEnabled) {
      by += Math.sin(timeSec * 2.2) * 0.08;
    }

    return {
      pos: [bx, by, bz],
      fwd: [this.fwd[0], this.fwd[1], this.fwd[2]],
      right: [this.right[0], this.right[1], this.right[2]],
      up: [this.up[0], this.up[1], this.up[2]],
      fovScale: this.fovScale,
    };
  }
}
