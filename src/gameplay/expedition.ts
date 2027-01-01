/** Rules of the dive: air, trials, relics, scans and what to do next. Pure logic, every effect leaves as an event. */
import { type Vec3, cl, rr } from '../core/math';
import type { Layout, RelicKind } from '../world/layout';
import type { QuestStateMachine } from './questState';
import { type Bite, Wildlife } from './wildlife';

export type GameMode = 'relax' | 'expedition';
export const SAVE_KEY = 'atlantis_expedition_v1';

export const RELIC_GOALS = [8, 16, 24, 30] as const;
export const SPECIES_IDS = ['tang', 'angel', 'butterfly', 'anthias', 'jack', 'sardine', 'grouper', 'lantern', 'turtle', 'manta', 'jelly', 'reef_shark', 'giant_shark', 'whale', 'clown', 'idol', 'nettle'] as const;
export type SpeciesId = (typeof SPECIES_IDS)[number];

export const AIR_SECONDS = 170;
export const MELODY_ROUNDS = [3, 4, 5] as const;
export const RACE_SECONDS: Record<GameMode, number> = { expedition: 27, relax: 48 };
export const ALTAR_HOLD = 4;
const MIRROR_STEP = Math.PI / 4;
const MIRROR_START = [3, 6, 2, 5] as const;

export type GameEvent =
  | { type: 'mirror'; id: number; aligned: boolean }
  | { type: 'note'; id: number; by: 'altar' | 'diver'; ok: boolean }
  | { type: 'melody'; state: 'listen' | 'round' | 'wrong' | 'done'; round: number }
  | { type: 'race'; state: 'start' | 'hoop' | 'late' | 'done'; hoop: number; seconds: number }
  | { type: 'altar'; state: 'start' | 'broken' | 'done' }
  | { type: 'relic'; id: number; kind: RelicKind; count: number }
  | { type: 'upgrade'; level: number }
  | { type: 'scan'; species: SpeciesId; count: number }
  | { type: 'bite'; giant: boolean }
  | { type: 'air'; state: 'low' | 'refill' | 'out' | 'back' }
  | { type: 'finale' };

export type ObjectiveId = 'stele' | 'poseidon' | 'amphitheater' | 'shipwreck' | 'abyss' | 'core' | 'free';
export interface Objective {
  id: ObjectiveId;
  target: Vec3 | null;
  /** Steps done and needed, for the progress bar. */
  done: number;
  total: number;
}

export type Prompt =
  | { kind: 'mirror' | 'melodyStart' | 'melodyPlay' | 'melodyListen' | 'altar' | 'altarHold' | 'core' | 'coreLocked' | 'raceStart' | 'race' | 'trialHint'; value?: number }
  | null;

interface SaveData {
  relics: number[];
  scans: SpeciesId[];
  bestRace: number;
  mode: GameMode;
}

export interface Tick {
  dt: number;
  t: number;
  pos: Vec3;
  vel: Vec3;
  fwd: Vec3;
  boosting: boolean;
  lampOn: boolean;
  /** Interact key is down. */
  holding: boolean;
  /** Species under the reticle while the scanner is held, if any. */
  scanTarget: SpeciesId | null;
  paused?: boolean;
}

const dist = (a: Readonly<Vec3>, b: { x: number; y: number; z: number }): number => Math.hypot(a[0] - b.x, a[1] - b.y, a[2] - b.z);
const angle = (a: number): number => Math.abs(((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI);

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export class Expedition {
  mode: GameMode = 'expedition';
  /** 0..1 */
  air = 1;
  hurt = 0;
  /** 0 clear .. 1 blacked out. */
  black = 0;
  private fainting = -1;
  private lowSaid = false;
  private refilling = false;

  readonly mirrorYaw: number[];
  private readonly mirrorGoal: number[];
  beam: Vec3[] = [];
  private beamHeld = 0;

  readonly notes = [0, 0, 0, 0, 0];
  private melody: { round: number; seq: number[]; step: number; playAt: number; playIdx: number; listening: boolean; attempt: number } | null = null;

  hoop = -1;
  raceClock = 0;
  bestRace = 0;

  altarHeld = 0;
  private holdLatch = false;

  readonly relics = new Set<number>();
  readonly scans = new Set<SpeciesId>();
  scan = 0;
  private scanOf: SpeciesId | null = null;

  private tracked: ObjectiveId | null = null;
  private readonly events: GameEvent[] = [];

  constructor(
    readonly layout: Layout,
    readonly quest: QuestStateMachine,
    readonly wild: Wildlife,
  ) {
    this.mirrorGoal = layout.trials.mirrors.map((m) => m.yawSolved);
    this.mirrorYaw = this.mirrorGoal.map((g, i) => (quest.isConduitAwakened(0) ? g : g + MIRROR_START[i] * MIRROR_STEP));
    this.load();
    this.traceBeam();
  }

  /* ---------------------------------------------------------------- save */
  private load(): void {
    try {
      const raw = storage()?.getItem(SAVE_KEY);
      if (!raw) return;
      const d = JSON.parse(raw) as Partial<SaveData>;
      for (const r of d.relics ?? []) if (this.layout.relics.some((q) => q.id === r)) this.relics.add(r);
      for (const s of d.scans ?? []) if (SPECIES_IDS.includes(s)) this.scans.add(s);
      this.bestRace = Number(d.bestRace) > 0 ? Number(d.bestRace) : 0;
      if (d.mode === 'relax' || d.mode === 'expedition') this.mode = d.mode;
    } catch {
      /* a broken save starts a fresh dive */
    }
  }
  save(): void {
    const d: SaveData = { relics: [...this.relics], scans: [...this.scans], bestRace: this.bestRace, mode: this.mode };
    try {
      storage()?.setItem(SAVE_KEY, JSON.stringify(d));
    } catch {
      /* private browsing: keep playing without a save */
    }
  }
  reset(): void {
    this.relics.clear();
    this.scans.clear();
    this.bestRace = 0;
    this.hoop = -1;
    this.melody = null;
    this.altarHeld = 0;
    this.air = 1;
    this.mirrorGoal.forEach((g, i) => (this.mirrorYaw[i] = g + MIRROR_START[i] * MIRROR_STEP));
    this.beamHeld = 0;
    this.traceBeam();
    this.save();
  }

  drain(): GameEvent[] {
    return this.events.splice(0);
  }

  /* ---------------------------------------------------------------- upgrades */
  get level(): number {
    return RELIC_GOALS.filter((g) => this.relics.size >= g).length;
  }
  /** Seconds of air in a full tank. */
  get tank(): number {
    return AIR_SECONDS * (this.level >= 1 ? 1.5 : 1);
  }
  get boost(): number {
    return this.level >= 2 ? 1.3 : 1;
  }
  get sonarRange(): number {
    return this.level >= 3 ? 48 : 30;
  }

  /* ---------------------------------------------------------------- mirrors */
  private aligned(i: number): boolean {
    return angle(this.mirrorYaw[i] - this.mirrorGoal[i]) < 0.05;
  }
  private traceBeam(): void {
    const m = this.layout.trials.mirrors;
    const p: Vec3[] = [[m[0].x + 26, 88, m[0].z + 27], [m[0].x, m[0].y, m[0].z]];
    let i = 0;
    while (i < m.length && this.aligned(i)) {
      i++;
      if (i < m.length) p.push([m[i].x, m[i].y, m[i].z]);
    }
    if (i === m.length) {
      const c = this.layout.conduits[0];
      p.push([c.x, c.y, c.z]);
    } else {
      const y = this.mirrorYaw[i];
      p.push([m[i].x + Math.sin(y) * 34, m[i].y, m[i].z + Math.cos(y) * 34]);
    }
    this.beam = p;
  }
  /** How many mirrors in a row send the light on. */
  get lit(): number {
    let i = 0;
    while (i < this.mirrorYaw.length && this.aligned(i)) i++;
    return i;
  }
  private nearMirror(p: Vec3): number {
    let best = -1;
    let bd = 6.5;
    this.layout.trials.mirrors.forEach((m, i) => {
      const d = dist(p, m);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  }

  /* ---------------------------------------------------------------- melody */
  private startRound(round: number, attempt: number, t: number): void {
    const n = MELODY_ROUNDS[round];
    const seq: number[] = [];
    for (let i = 0; i < n; i++) {
      let k = Math.floor(rr(attempt * 31 + round * 7 + i, 811) * 5) % 5;
      if (k === seq[i - 1]) k = (k + 2) % 5;
      seq.push(k);
    }
    this.melody = { round, seq, step: 0, playAt: t + 0.9, playIdx: 0, listening: false, attempt };
    this.events.push({ type: 'melody', state: 'listen', round });
  }
  private aimedNote(p: Vec3, f: Vec3): number {
    let best = -1;
    let score = 0.93;
    this.layout.trials.notes.forEach((n, i) => {
      const d = dist(p, n) || 1;
      const c = ((n.x - p[0]) * f[0] + (n.y - p[1]) * f[1] + (n.z - p[2]) * f[2]) / d;
      if (d < 30 && c > score) {
        score = c;
        best = i;
      }
    });
    return best;
  }
  private get stage(): { x: number; y: number; z: number } {
    const n = this.layout.trials.notes;
    return { x: n.reduce((s, q) => s + q.x, 0) / 5, y: n[0].y, z: n.reduce((s, q) => s + q.z, 0) / 5 };
  }

  /* ---------------------------------------------------------------- interact */
  /** The interact key was pressed. True when something answered. */
  interact(p: Vec3, f: Vec3, t: number): boolean {
    if (this.fainting >= 0) return false;
    const m = this.quest.isConduitAwakened(0) ? -1 : this.nearMirror(p);
    if (m >= 0) {
      this.mirrorYaw[m] += MIRROR_STEP;
      this.traceBeam();
      this.events.push({ type: 'mirror', id: m, aligned: this.aligned(m) });
      return true;
    }
    if (!this.quest.isConduitAwakened(1) && dist(p, this.stage) < 24) {
      const q = this.melody;
      if (!q) {
        this.startRound(0, Math.floor(t * 10) % 997, t);
        return true;
      }
      if (!q.listening) return true;
      const k = this.aimedNote(p, f);
      if (k < 0) return false;
      const ok = q.seq[q.step] === k;
      this.notes[k] = 1;
      this.events.push({ type: 'note', id: k, by: 'diver', ok });
      if (!ok) {
        this.events.push({ type: 'melody', state: 'wrong', round: q.round });
        this.startRound(q.round, q.attempt + 1, t + 0.8);
      } else if (++q.step === q.seq.length) {
        if (q.round + 1 === MELODY_ROUNDS.length) {
          this.melody = null;
          this.events.push({ type: 'melody', state: 'done', round: q.round });
          this.quest.awakenConduit(1);
        } else {
          this.events.push({ type: 'melody', state: 'round', round: q.round });
          this.startRound(q.round + 1, q.attempt, t + 0.9);
        }
      }
      return true;
    }
    if (this.quest.canAwakenAstrolabe() && Math.hypot(p[0], p[1] - 14, p[2]) < 19) {
      this.quest.awakenAstrolabe();
      this.events.push({ type: 'finale' });
      return true;
    }
    return !this.quest.isConduitAwakened(3) && dist(p, this.layout.conduits[3]) < 8;
  }

  prompt(p: Vec3, f: Vec3): Prompt {
    if (this.hoop >= 0) return { kind: 'race', value: Math.max(0, RACE_SECONDS[this.mode] - this.raceClock) };
    if (!this.quest.isConduitAwakened(0) && this.nearMirror(p) >= 0) return { kind: 'mirror', value: this.lit };
    if (!this.quest.isConduitAwakened(1) && dist(p, this.stage) < 24) {
      if (!this.melody) return { kind: 'melodyStart' };
      if (!this.melody.listening) return { kind: 'melodyListen', value: this.melody.round + 1 };
      return { kind: 'melodyPlay', value: this.aimedNote(p, f) };
    }
    if (!this.quest.isConduitAwakened(3) && dist(p, this.layout.conduits[3]) < 8) return this.altarHeld > 0 ? { kind: 'altarHold', value: this.altarHeld / ALTAR_HOLD } : { kind: 'altar' };
    if (Math.hypot(p[0], p[1] - 14, p[2]) < 19 && !this.quest.getProgress().astrolabeAwakened) return { kind: this.quest.canAwakenAstrolabe() ? 'core' : 'coreLocked', value: this.quest.getAwakenedCount() };
    const h = this.layout.trials.hoops[0];
    if (!this.quest.isConduitAwakened(2) && dist(p, h) < 26) return { kind: 'raceStart' };
    for (const c of this.layout.conduits) if (c.id !== 3 && !this.quest.isConduitAwakened(c.id) && dist(p, c) < 10) return { kind: 'trialHint', value: c.id };
    return null;
  }

  /* ---------------------------------------------------------------- objectives */
  objectives(p: Vec3): Objective[] {
    const q = this.quest;
    const L = this.layout;
    const out: Objective[] = [];
    if (!q.isSteleDiscovered(0) && q.getAwakenedCount() === 0) out.push({ id: 'stele', target: [L.stelae[0].x, L.stelae[0].y, L.stelae[0].z], done: 0, total: 1 });
    if (!q.isConduitAwakened(0)) {
      const m = L.trials.mirrors[Math.min(this.lit, 3)];
      out.push({ id: 'poseidon', target: [m.x, m.y, m.z], done: this.lit, total: 4 });
    }
    if (!q.isConduitAwakened(1)) {
      const s = this.stage;
      out.push({ id: 'amphitheater', target: [s.x, s.y + 1, s.z], done: this.melody?.round ?? 0, total: MELODY_ROUNDS.length });
    }
    if (!q.isConduitAwakened(2)) {
      const h = L.trials.hoops[Math.max(0, this.hoop)];
      out.push({ id: 'shipwreck', target: [h.x, h.y, h.z], done: Math.max(0, this.hoop), total: L.trials.hoops.length });
    }
    if (!q.isConduitAwakened(3)) {
      const c = L.conduits[3];
      // lead the diver over the rim first, then down
      const far = Math.hypot(p[0] - c.x, p[2] - c.z) > 46 && p[1] > -20;
      out.push({ id: 'abyss', target: far ? [-62, 8, -198] : [c.x, c.y, c.z], done: Math.floor((this.altarHeld / ALTAR_HOLD) * 4), total: 4 });
    }
    if (q.getAwakenedCount() === 4) out.push(q.getProgress().astrolabeAwakened ? { id: 'free', target: null, done: 1, total: 1 } : { id: 'core', target: [0, 14.2, 0], done: 4, total: 5 });
    return out;
  }
  current(p: Vec3): Objective {
    const list = this.objectives(p);
    if (this.hoop >= 0) this.tracked = 'shipwreck';
    const hit = list.find((o) => o.id === this.tracked);
    if (hit) return hit;
    // nearest open task, the welcome stele first
    const first = list.find((o) => o.id === 'stele' || o.id === 'core' || o.id === 'free');
    const near = first ?? list.reduce((a, b) => (this.far(p, a) <= this.far(p, b) ? a : b));
    this.tracked = near.id;
    return near;
  }
  private far(p: Vec3, o: Objective): number {
    return o.target ? Math.hypot(o.target[0] - p[0], o.target[1] - p[1], o.target[2] - p[2]) : 1e9;
  }
  nextObjective(p: Vec3): Objective {
    const list = this.objectives(p);
    const i = list.findIndex((o) => o.id === this.current(p).id);
    this.tracked = list[(i + 1) % list.length].id;
    return this.current(p);
  }

  /** Relics still out there, nearest first. */
  relicsNear(p: readonly [number, number, number], range: number): { x: number; y: number; z: number; d: number }[] {
    return this.layout.relics
      .filter((r) => !this.relics.has(r.id))
      .map((r) => ({ x: r.x, y: r.y, z: r.z, d: Math.hypot(r.x - p[0], r.y - p[1], r.z - p[2]) }))
      .filter((r) => r.d < range)
      .sort((a, b) => a.d - b.d);
  }

  nearestVent(p: Vec3): { pos: Vec3; d: number } {
    let best: { pos: Vec3; d: number } = { pos: [0, 0, 0], d: 1e9 };
    for (const v of this.layout.vents) {
      if (v[3] > 1.5) continue; // black smokers are not for breathing
      const d = Math.hypot(v[0] - p[0], cl(p[1], v[1], v[1] + 16) - p[1], v[2] - p[2]);
      if (d < best.d) best = { pos: [v[0], v[1] + 3, v[2]], d };
    }
    return best;
  }

  /* ---------------------------------------------------------------- frame */
  /** Returns where to put the diver after a blackout, otherwise null. */
  update(q: Tick): Vec3 | null {
    const { dt, t, pos } = q;
    this.hurt = Math.max(0, this.hurt - dt * 0.7);
    for (let i = 0; i < 5; i++) this.notes[i] = Math.max(0, this.notes[i] - dt * 1.9);
    if (q.paused) return null;

    const bite = this.wild.update(dt, t, this.fainting >= 0 ? null : { pos, speed: Math.hypot(...q.vel), lampOn: q.lampOn, hunted: this.mode === 'expedition' });
    if (bite) this.bitten(bite, q);
    const back = this.breathe(q);
    this.playMelody(t);
    this.race(q);
    this.altar(q);
    this.scanning(q);

    if (this.lit === this.mirrorYaw.length && !this.quest.isConduitAwakened(0)) {
      this.beamHeld += dt;
      if (this.beamHeld > 1.1) this.quest.awakenConduit(0);
    } else this.beamHeld = 0;

    for (const r of this.layout.relics) {
      if (this.relics.has(r.id) || dist(pos, r) > 3.1) continue;
      const before = this.level;
      this.relics.add(r.id);
      this.events.push({ type: 'relic', id: r.id, kind: r.kind, count: this.relics.size });
      if (this.level > before) this.events.push({ type: 'upgrade', level: this.level });
      this.save();
    }
    return back;
  }

  private bitten(b: Bite, q: Tick): void {
    this.hurt = 1;
    this.air = Math.max(0, this.air - (b.giant ? 0.28 : 0.18));
    for (let i = 0; i < 3; i++) q.vel[i] += b.push[i];
    this.events.push({ type: 'bite', giant: b.giant });
    if (this.altarHeld > 0) {
      this.altarHeld = 0;
      this.holdLatch = true;
      this.events.push({ type: 'altar', state: 'broken' });
    }
  }

  private breathe(q: Tick): Vec3 | null {
    const { dt } = q;
    if (this.fainting >= 0) {
      this.fainting += dt;
      this.black = this.fainting < 1.4 ? cl(this.fainting / 1.2, 0, 1) : cl(1 - (this.fainting - 1.9) / 1.2, 0, 1);
      if (this.fainting >= 1.5 && this.air <= 0) {
        this.air = 1;
        this.lowSaid = false;
        this.events.push({ type: 'air', state: 'back' });
        const v = this.nearestVent(q.pos).pos;
        return [v[0] + 1.5, v[1] + 1, v[2] + 2.5];
      }
      if (this.fainting > 3.1) {
        this.fainting = -1;
        this.black = 0;
      }
      return null;
    }
    if (this.mode === 'relax') {
      this.air = 1;
      return null;
    }
    const near = this.nearestVent(q.pos).d < 4.6 || q.pos[1] > 70;
    if (near && this.air < 1) {
      this.air = Math.min(1, this.air + dt * 0.34);
      if (!this.refilling) this.events.push({ type: 'air', state: 'refill' });
      this.refilling = true;
      this.lowSaid = false;
    } else {
      if (!near) this.refilling = false;
      if (!near) this.air = Math.max(0, this.air - (dt / this.tank) * (q.boosting ? 1.9 : 1));
    }
    if (this.air < 0.25 && !this.lowSaid) {
      this.lowSaid = true;
      this.events.push({ type: 'air', state: 'low' });
    }
    if (this.air <= 0) {
      this.fainting = 0;
      this.hoop = -1;
      this.altarHeld = 0;
      this.events.push({ type: 'air', state: 'out' });
    }
    return null;
  }

  private playMelody(t: number): void {
    const m = this.melody;
    if (!m || m.listening || t < m.playAt) return;
    if (m.playIdx < m.seq.length) {
      const k = m.seq[m.playIdx++];
      this.notes[k] = 1;
      this.events.push({ type: 'note', id: k, by: 'altar', ok: true });
      m.playAt = t + 0.62;
    } else m.listening = true;
  }

  private race(q: Tick): void {
    if (this.quest.isConduitAwakened(2)) return;
    const H = this.layout.trials.hoops;
    if (this.hoop < 0) {
      if (dist(q.pos, H[0]) < 4.4 && this.fainting < 0) {
        this.hoop = 1;
        this.raceClock = 0;
        this.events.push({ type: 'race', state: 'start', hoop: 0, seconds: 0 });
      }
      return;
    }
    this.raceClock += q.dt;
    if (dist(q.pos, H[this.hoop]) < 4.7) {
      this.hoop++;
      if (this.hoop === H.length) {
        const s = this.raceClock;
        this.hoop = -1;
        if (!this.bestRace || s < this.bestRace) this.bestRace = s;
        this.events.push({ type: 'race', state: 'done', hoop: H.length, seconds: s });
        this.quest.awakenConduit(2);
        this.save();
        return;
      }
      this.events.push({ type: 'race', state: 'hoop', hoop: this.hoop, seconds: this.raceClock });
    }
    if (this.raceClock > RACE_SECONDS[this.mode]) {
      this.events.push({ type: 'race', state: 'late', hoop: this.hoop, seconds: this.raceClock });
      this.hoop = -1;
    }
  }

  private altar(q: Tick): void {
    if (this.quest.isConduitAwakened(3)) return;
    if (!q.holding) this.holdLatch = false;
    const ok = q.holding && !this.holdLatch && dist(q.pos, this.layout.conduits[3]) < 8 && this.fainting < 0;
    if (ok) {
      if (this.altarHeld === 0) this.events.push({ type: 'altar', state: 'start' });
      this.altarHeld += q.dt;
      if (this.altarHeld >= ALTAR_HOLD) {
        this.altarHeld = 0;
        this.events.push({ type: 'altar', state: 'done' });
        this.quest.awakenConduit(3);
      }
    } else this.altarHeld = Math.max(0, this.altarHeld - q.dt * 1.5);
  }

  private scanning(q: Tick): void {
    if (!q.scanTarget || this.scans.has(q.scanTarget)) {
      this.scan = 0;
      this.scanOf = null;
      return;
    }
    if (this.scanOf !== q.scanTarget) {
      this.scanOf = q.scanTarget;
      this.scan = 0;
    }
    this.scan += q.dt / 1.1;
    if (this.scan >= 1) {
      this.scans.add(q.scanTarget);
      this.scan = 0;
      this.events.push({ type: 'scan', species: q.scanTarget, count: this.scans.size });
      this.save();
    }
  }
}
