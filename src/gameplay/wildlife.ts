/** The large animals: patrol routes, and sharks that notice, stalk, charge and flee. No rendering in here. */
import { type Vec3, cl, crossv, nrmz } from '../core/math';
import { MANTAS } from '../world/landmarks';
import { ABYSS, terrainHeight } from '../world/terrain';
import { type SpatialColliderGrid, computeMantaFlightDir, computeMantaWorldPos } from './physics';

export type CreatureKind = 'shark' | 'manta' | 'whale' | 'turtle' | 'jelly' | 'nettle';

export interface Creature {
  kind: CreatureKind;
  /** Codex entry this animal belongs to. */
  species: string;
  pos: Vec3;
  dir: Vec3;
  scale: number;
  phase: number;
  amp: number;
  turn: number;
  roll: number;
  tint: number;
}

export type SharkMode = 'patrol' | 'stalk' | 'charge' | 'flee';

export interface SharkDef {
  giant: boolean;
  home: Vec3;
  /** Patrol ellipse and angular speed. */
  rx: number;
  rz: number;
  dy: number;
  w: number;
  ph: number;
}

export const SHARKS: ReadonlyArray<SharkDef> = [
  { giant: false, home: [-96, 21, 86], rx: 50, rz: 38, dy: 4, w: 0.075, ph: 0.4 },
  { giant: false, home: [66, 27, -78], rx: 44, rz: 40, dy: 5, w: -0.07, ph: 2.1 },
  { giant: false, home: [-70, 24, -96], rx: 48, rz: 34, dy: 4, w: 0.065, ph: 4.2 },
  { giant: true, home: [ABYSS[0], -84, ABYSS[1]], rx: 25, rz: 19, dy: 3, w: 0.15, ph: 0 },
];

export interface DiverSense {
  pos: Vec3;
  speed: number;
  lampOn: boolean;
  /** False in relaxed mode: sharks stay curious and never bite. */
  hunted: boolean;
}

export interface Bite {
  giant: boolean;
  /** Push for the diver, metres per second. */
  push: Vec3;
}

/** How far a shark notices the diver: light and speed give you away, stillness hides you. */
export function noticeRadius(giant: boolean, d: Pick<DiverSense, 'speed' | 'lampOn'>): number {
  const base = giant ? 19 : 24;
  return base * (d.lampOn ? (giant ? 1.75 : 1.15) : 1) * (0.62 + 0.55 * cl(d.speed / 12, 0, 1));
}

interface Shark {
  def: SharkDef;
  c: Creature;
  mode: SharkMode;
  t: number;
  cooldown: number;
  speed: number;
  fleeDir: Vec3;
}

const JELLIES: ReadonlyArray<readonly [number, number, number, number, number]> = [
  // x, y, z, scale, tint
  [-86, -80, -236, 1.7, 1], [-66, -76, -252, 1.3, 0], [-106, -66, -254, 2.1, 0.6], [-74, -62, -230, 1.5, 0.2], [-60, -84, -238, 1.1, 1], [-104, -84, -240, 1.4, 0], [-82, -54, -248, 1.9, 0.8], [-90, -66, -226, 1.2, 0.4],
  [-48, 20, 96, 1.6, 0], [-40, 26, 88, 1.2, 0.5], [-56, 24, 84, 2.0, 0.2], [88, 30, 20, 1.8, 0.7], [96, 36, 30, 1.3, 0], [80, 34, 8, 1.5, 1], [22, 30, -84, 1.7, 0.3], [12, 36, -94, 1.2, 0.8], [-20, 18, 142, 1.4, 0.1], [34, 24, 138, 1.8, 0.9],
];

/** Sea nettles drift in the sunlit water; the numbers mean the same as above. */
const NETTLES: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [-52, 27, 92, 1.5, 0], [-44, 22, 104, 1.1, 0], [-60, 33, 98, 1.9, 0], [84, 33, 24, 1.6, 0], [92, 27, 12, 1.2, 0], [-26, 24, 136, 1.4, 0], [-14, 30, 148, 1.0, 0], [16, 26, -90, 1.7, 0],
];

const mkCreature = (kind: CreatureKind, species: string, scale = 1, tint = 0): Creature => ({ kind, species, pos: [0, 0, 0], dir: [0, 0, 1], scale, phase: 0, amp: 1, turn: 0, roll: 0, tint });

export class Wildlife {
  readonly creatures: Creature[] = [];
  readonly sharks: Shark[] = [];
  private readonly mantas: Creature[];
  private readonly whale: Creature;
  private readonly turtles: Creature[];
  private readonly jellies: Creature[];
  private readonly nettles: Creature[];
  /** 0..1, how close a hunting shark is to striking. Drives the music. */
  danger = 0;

  constructor(private readonly grid?: SpatialColliderGrid) {
    for (const def of SHARKS) {
      const c = mkCreature('shark', def.giant ? 'giant_shark' : 'reef_shark', def.giant ? 2.3 : 1.05);
      const s: Shark = { def, c, mode: 'patrol', t: 0, cooldown: 0, speed: 4, fleeDir: [0, 0, 1] };
      c.pos = this.route(def, 0);
      const q = this.route(def, 0.5);
      c.dir = nrmz([q[0] - c.pos[0], q[1] - c.pos[1], q[2] - c.pos[2]]);
      this.sharks.push(s);
      this.creatures.push(c);
    }
    this.mantas = MANTAS.map((m) => mkCreature('manta', 'manta', m[6] * 0.9));
    this.whale = mkCreature('whale', 'whale', 1.15);
    this.turtles = [mkCreature('turtle', 'turtle', 1.25), mkCreature('turtle', 'turtle', 1), mkCreature('turtle', 'turtle', 1.1)];
    this.jellies = JELLIES.map((j) => mkCreature('jelly', 'jelly', j[3], j[4]));
    this.nettles = NETTLES.map((j) => mkCreature('nettle', 'nettle', j[3]));
    this.creatures.push(...this.mantas, this.whale, ...this.turtles, ...this.jellies, ...this.nettles);
    this.update(0, 0, null);
  }

  private route(d: SharkDef, t: number): Vec3 {
    const a = t * d.w + d.ph;
    return [d.home[0] + Math.cos(a) * d.rx, d.home[1] + Math.sin(a * 2.3) * d.dy, d.home[2] + Math.sin(a) * d.rz];
  }

  /** Sonar hurts their ears. Returns how many were driven off. */
  sonar(origin: Readonly<Vec3>, range: number): number {
    let n = 0;
    for (const s of this.sharks) {
      const d = Math.hypot(s.c.pos[0] - origin[0], s.c.pos[1] - origin[1], s.c.pos[2] - origin[2]);
      if (d > range || s.mode === 'patrol') continue;
      s.mode = 'flee';
      s.t = 0;
      s.cooldown = s.def.giant ? 5 : 14;
      s.fleeDir = nrmz([s.c.pos[0] - origin[0] + 1e-3, (s.c.pos[1] - origin[1]) * 0.3, s.c.pos[2] - origin[2]]);
      n++;
    }
    return n;
  }

  private steer(s: Shark, want: Vec3, speed: number, agility: number, dt: number): void {
    const c = s.c;
    const d = c.dir;
    const k = Math.min(1, agility * dt);
    const nd = nrmz([d[0] + (want[0] - d[0]) * k + 1e-5, d[1] + (want[1] - d[1]) * k, d[2] + (want[2] - d[2]) * k]);
    nd[1] = cl(nd[1], -0.6, 0.6);
    const side = crossv(d, nd)[1];
    c.turn += (cl((side / Math.max(dt, 1e-3)) * 0.55, -1, 1) - c.turn) * Math.min(1, dt * 3);
    c.roll = -c.turn * 0.35;
    c.dir = nd;
    s.speed += (speed - s.speed) * Math.min(1, dt * 1.8);
    for (let i = 0; i < 3; i++) c.pos[i] += nd[i] * s.speed * dt;
    const vel: Vec3 = [0, 0, 0];
    this.grid?.resolvePlayerCollisions(c.pos, vel, 1.8 * c.scale);
    const floor = terrainHeight(c.pos[0], c.pos[2]) + 2.4 * c.scale;
    if (c.pos[1] < floor) c.pos[1] += (floor - c.pos[1]) * Math.min(1, dt * 4);
    c.phase += dt * (1.6 + s.speed * 0.52);
    c.amp = 0.75 + Math.min(0.7, s.speed * 0.045);
  }

  private hunt(s: Shark, dt: number, t: number, diver: DiverSense | null): Bite | null {
    const c = s.c;
    s.t += dt;
    s.cooldown = Math.max(0, s.cooldown - dt);
    let bite: Bite | null = null;
    let dist = Number.POSITIVE_INFINITY;
    let to: Vec3 = [0, 0, 1];
    if (diver) {
      to = [diver.pos[0] - c.pos[0], diver.pos[1] - c.pos[1], diver.pos[2] - c.pos[2]];
      dist = Math.hypot(to[0], to[1], to[2]) || 1;
      to = [to[0] / dist, to[1] / dist, to[2] / dist];
      const r = noticeRadius(s.def.giant, diver);
      const leash = Math.hypot(diver.pos[0] - s.def.home[0], diver.pos[2] - s.def.home[2]) > Math.max(s.def.rx, s.def.rz) + (s.def.giant ? 24 : 34) || Math.abs(diver.pos[1] - s.def.home[1]) > 30;
      if (s.mode === 'patrol' && dist < r && s.cooldown <= 0 && !leash) {
        s.mode = 'stalk';
        s.t = 0;
      } else if ((s.mode === 'stalk' || s.mode === 'charge') && (dist > r * 1.7 || leash)) {
        s.mode = 'patrol';
        s.cooldown = 3;
      }
      if (s.mode === 'stalk' && diver.hunted && s.t > (s.def.giant ? 2.2 : 5.5)) {
        s.mode = 'charge';
        s.t = 0;
      } else if (s.mode === 'stalk' && !diver.hunted && s.t > 16) {
        s.mode = 'patrol';
        s.cooldown = 22;
      }
      if (s.mode === 'charge') {
        if (dist < 2.6 * c.scale + 0.6) {
          bite = { giant: s.def.giant, push: [to[0] * 17, to[1] * 9 + 3, to[2] * 17] };
          s.mode = 'flee';
          s.t = 0;
          s.cooldown = s.def.giant ? 7 : 22;
          s.fleeDir = nrmz([-to[2] + to[0] * 0.4, 0.15, to[0] + to[2] * 0.4]);
        } else if (s.t > 6) {
          s.mode = 'stalk';
          s.t = 0;
        }
      }
    } else if (s.mode !== 'flee') s.mode = 'patrol';

    if (s.mode === 'flee') {
      this.steer(s, s.fleeDir, s.def.giant ? 10 : 12, 2.6, dt);
      if (s.t > (s.def.giant ? 3.6 : 5)) {
        s.mode = 'patrol';
        s.t = 0;
      }
    } else if (s.mode === 'charge') {
      this.steer(s, to, s.def.giant ? 13.5 : 14.5, 3.0, dt);
    } else if (s.mode === 'stalk' && diver) {
      // circle at a respectful distance, closing slowly
      const want = Math.max(s.def.giant ? 11 : 9, 17 - s.t * 1.3);
      const tan: Vec3 = [-to[2], 0, to[0]];
      const sg = c.dir[0] * tan[0] + c.dir[2] * tan[2] >= 0 ? 1 : -1;
      const pull = cl((dist - want) / 8, -1, 1);
      this.steer(s, nrmz([tan[0] * sg + to[0] * pull, to[1] * 0.8, tan[2] * sg + to[2] * pull]), s.def.giant ? 6.5 : 6, 1.7, dt);
    } else {
      const g = this.route(s.def, t + 2.2);
      const v = nrmz([g[0] - c.pos[0] + 1e-4, g[1] - c.pos[1], g[2] - c.pos[2]]);
      const off = Math.hypot(g[0] - c.pos[0], g[2] - c.pos[2]);
      this.steer(s, v, cl(off * 0.55, 3.2, 9), 1.1, dt);
    }
    if (diver?.hunted && (s.mode === 'charge' || s.mode === 'stalk')) this.danger = Math.max(this.danger, cl((s.mode === 'charge' ? 1.15 : 0.7) - dist / 60, 0.15, 1));
    return bite;
  }

  update(dt: number, t: number, diver: DiverSense | null): Bite | null {
    this.danger = Math.max(0, this.danger - dt * 0.6);
    let bite: Bite | null = null;
    if (dt > 0) for (const s of this.sharks) bite = this.hunt(s, dt, t, diver) ?? bite;

    this.mantas.forEach((c, i) => {
      c.pos = computeMantaWorldPos(i, t);
      const d = computeMantaFlightDir(i, t);
      const n = computeMantaFlightDir(i, t + 1.2);
      c.roll = cl(crossv(d, n)[1] * 3.4, -0.5, 0.5);
      c.dir = d;
      c.phase = t * 1.35 + i * 1.7;
      c.amp = 0.8 + 0.25 * Math.sin(t * 0.23 + i);
    });
    {
      const c = this.whale;
      const at = (q: number): Vec3 => [Math.cos(q) * 104, 59 + Math.sin(q * 1.7) * 6, Math.sin(q) * 92];
      const a = t * 0.026 + 1.15;
      const p = at(a);
      const q = at(a + 0.03);
      c.pos = p;
      c.dir = nrmz([q[0] - p[0], q[1] - p[1], q[2] - p[2]]);
      c.phase = t * 0.62;
      c.roll = 0.05 * Math.sin(t * 0.2);
    }
    this.turtles.forEach((c, i) => {
      const w = [0.05, -0.042, 0.055][i];
      const home = ([[-86, 7.5, -50], [30, 12, 62], [4, 13, 88]] as const)[i];
      const R = [21, 24, 13][i];
      const at = (q: number): Vec3 => [home[0] + Math.cos(q) * R, home[1] + Math.sin(q * 2) * 2, home[2] + Math.sin(q) * R];
      const a = t * w + i * 2;
      c.pos = at(a);
      const q = at(a + 0.05 * Math.sign(w));
      c.dir = nrmz([q[0] - c.pos[0], q[1] - c.pos[1], q[2] - c.pos[2]]);
      c.phase = t * 1.5 + i;
    });
    const drift = (list: Creature[], at: typeof JELLIES, pace: number, lean: number): void => list.forEach((c, i) => {
      const j = at[i];
      const beat = t * pace + i * 1.9;
      c.phase = beat;
      c.pos = [j[0] + Math.sin(t * 0.07 + i) * 3.5, j[1] + Math.sin(t * 0.11 + i * 2) * 3 + 0.18 * Math.sin(beat - 0.8), j[2] + Math.cos(t * 0.06 + i) * 3.5];
      c.dir = nrmz([Math.sin(i), lean * Math.sin(t * 0.13 + i * 1.3), Math.cos(i)]);
      c.roll = lean * Math.cos(t * 0.1 + i);
    });
    drift(this.jellies, JELLIES, 1.25, 0);
    drift(this.nettles, NETTLES, 1.0, 0.5);
    return bite;
  }
}
