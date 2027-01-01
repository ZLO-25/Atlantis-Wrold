import { describe, expect, it } from 'vitest';

import type { Vec3 } from '../core/math';
import { BESTIARY } from '../gameplay/bestiary';
import { AIR_SECONDS, ALTAR_HOLD, Expedition, type GameEvent, RACE_SECONDS, SPECIES_IDS, type Tick } from '../gameplay/expedition';
import { DiveController, SpatialColliderGrid, computeMantaWorldPos } from '../gameplay/physics';
import { QuestStateMachine } from '../gameplay/questState';
import { TAKES, TOUR_DURATION_SEC, getTourCamera } from '../gameplay/tour';
import { SHARKS, Wildlife, noticeRadius } from '../gameplay/wildlife';
import { GAME_TEXT } from '../i18n/gameText';
import { GLOW_RES, GROUND_RES, bakeWorld } from '../world/bake';
import { DISTRICTS, MANTAS, TOUR_POSES } from '../world/landmarks';
import { HERO_ANEMONES } from '../world/layout';
import { terrainHeight } from '../world/terrain';

const world = bakeWorld();
const L = world.layout;
const grid = new SpatialColliderGrid(L.colliders);

const DT = 1 / 60;
const at = (o: { x: number; y: number; z: number }): Vec3 => [o.x, o.y, o.z];
const gap = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function start(mode: 'relax' | 'expedition' = 'expedition'): { game: Expedition; quest: QuestStateMachine; wild: Wildlife; log: GameEvent[]; tick: (o: Partial<Tick>) => Vec3 | null; t: () => number } {
  const quest = new QuestStateMachine();
  quest.resetProgress();
  const wild = new Wildlife();
  const game = new Expedition(L, quest, wild);
  game.mode = mode;
  const log: GameEvent[] = [];
  let t = 0;
  return {
    game, quest, wild, log,
    t: () => t,
    tick: (o) => {
      t += o.dt ?? DT;
      const r = game.update({ dt: DT, t, pos: [0, 15, 118], vel: [0, 0, 0], fwd: [0, 0, -1], boosting: false, lampOn: false, holding: false, scanTarget: null, ...o });
      log.push(...game.drain());
      return r;
    },
  };
}

describe('world bundle', () => {
  it('has every part of the game placed at finite positions', () => {
    expect(L.items.length).toBeGreaterThan(5000);
    expect(L.relics).toHaveLength(30);
    expect(new Set(L.relics.map((r) => r.id)).size).toBe(30);
    expect(L.trials.mirrors).toHaveLength(4);
    expect(L.trials.notes).toHaveLength(5);
    expect(L.trials.hoops).toHaveLength(9);
    expect(L.conduits.map((c) => c.id)).toEqual([0, 1, 2, 3]);
    expect(L.stelae).toHaveLength(8);
    for (const r of L.relics) expect(r.y, `relic ${r.id}`).toBeGreaterThan(terrainHeight(r.x, r.z) + 0.8);
    for (const o of [...L.relics, ...L.trials.mirrors, ...L.trials.notes, ...L.trials.hoops, ...L.conduits, ...L.stelae]) expect([o.x, o.y, o.z].every(Number.isFinite)).toBe(true);
  });

  it('bakes the ground and glow volumes at the size the renderer expects', () => {
    expect(world.ground.length).toBe(GROUND_RES * GROUND_RES * 4);
    expect(world.glow.length % (GLOW_RES.x * GLOW_RES.z * (GLOW_RES.city + GLOW_RES.rift))).toBe(0);
    expect(world.glow.some((v) => v > 0)).toBe(true);
  });

  const settle = (p: Vec3): Vec3 => {
    const q: Vec3 = [...p];
    for (let i = 0; i < 40; i++) grid.resolvePlayerCollisions(q, [0, 0, 0], 1.35);
    return q;
  };
  it.each([
    ['relic', L.relics.map(at), 3.0],
    ['mirror', L.trials.mirrors.map(at), 6.2],
    ['hoop', L.trials.hoops.map(at), 4.2],
    ['altar', [at(L.conduits[3])], 7.6],
    ['core', [[0, 14, 0] as Vec3], 18],
    ['stele', L.stelae.map(at), 10],
  ])('leaves room for the diver at every %s', (_name, spots, reach) => {
    const bad = spots.map((s, i) => ({ i, s, d: gap(settle(s), s) })).filter((q) => q.d > reach);
    expect(bad).toEqual([]);
  });

  it('lets the light run from mirror to mirror without crossing stone', () => {
    const path = [...L.trials.mirrors, L.conduits[0]].map(at);
    for (let i = 0; i + 1 < path.length; i++) {
      for (let t = 0.06; t < 0.95; t += 0.01) {
        const p = path[i].map((v, k) => v + (path[i + 1][k] - v) * t) as Vec3;
        const q: Vec3 = [...p];
        grid.resolvePlayerCollisions(q, [0, 0, 0], 0.25);
        expect(gap(p, q), `leg ${i} at ${p.map(Math.round)}`).toBeLessThan(0.01);
      }
    }
  });

  it('points the close-up of the film at the clownfish by the start', () => {
    const c = getTourCamera(TAKES[0].sec + 3);
    expect(c.macro).toBe(true);
    expect(Math.min(...HERO_ANEMONES.map((h) => Math.hypot(c.target[0] - h.x, c.target[2] - h.z)))).toBeLessThan(0.4);
    expect(c.focus).toBeGreaterThan(0.5);
    expect(c.focus).toBeLessThan(3);
  });

  it('keeps the film camera and every warp point out of the stone', () => {
    const push = (p: readonly number[], r: number): number => {
      const q: Vec3 = [p[0], p[1], p[2]];
      grid.resolvePlayerCollisions(q, [0, 0, 0], r);
      return gap(q, [p[0], p[1], p[2]]);
    };
    for (let t = 0; t <= TOUR_DURATION_SEC; t += 0.1) {
      const c = getTourCamera(t);
      if (c.macro) {                                  // a close-up hugs the sand, which the diver's own floor margin would forbid
        const q: Vec3 = [...c.pos];
        grid.resolvePlayerCollisions(q, [0, 0, 0], 0.3);
        expect(Math.hypot(q[0] - c.pos[0], q[2] - c.pos[2]), `close-up at ${t.toFixed(1)} s`).toBeLessThan(0.01);
      } else expect(push(c.pos, 1.6), `tour at ${t.toFixed(1)} s`).toBeLessThan(0.01);
    }
    // animals keep swimming between films, so a take may start anywhere on their round
    const wild = new Wildlife();
    for (let sim = 0; sim < 240; sim += 1.5) {
      wild.update(1.5, sim, null);
      let from = 0;
      for (const k of TAKES) {
        if (k.on) for (const u of [0.01, 0.5, 0.99]) expect(push(getTourCamera(from + u * k.sec, (kind, i) => wild.creatures.filter((c) => c.kind === kind)[i]).pos, 0.8), `${k.on[0]} at ${sim} s`).toBeLessThan(0.01);
        from += k.sec;
      }
    }
    for (const d of DISTRICTS) expect(push(d.pose, 1.6), d.id).toBeLessThan(0.01);
    for (const p of TOUR_POSES) expect(push(p, 1.6)).toBeLessThan(0.01);
    for (let i = 0; i < MANTAS.length; i++) for (let t = 0; t < 200; t += 0.5) expect(push(computeMantaWorldPos(i, t), 1.5), `manta ${i} at ${t} s`).toBeLessThan(0.05);
  });

  it('keeps an air vent within one tank of everywhere the game sends you', () => {
    const { game } = start();
    for (const p of [...L.relics.map(at), ...L.trials.mirrors.map(at), ...L.trials.hoops.map(at), at(L.conduits[1]), at(L.conduits[3])]) expect(game.nearestVent(p).d).toBeLessThan(95);
  });
});

/** Swims with the real physics: up, across and down again, sliding along whatever is in the way. */
function swim(d: DiveController, goal: Vec3, near: number, t0: number, onStep: (t: number) => boolean, limit = 60, direct = false): number {
  let t = t0;
  const cruise = Math.max(d.pos[1], goal[1], direct ? -999 : 44);
  while (t - t0 < limit) {
    t += DT;
    const flat = Math.hypot(goal[0] - d.pos[0], goal[2] - d.pos[2]);
    const aim: Vec3 = direct || flat < 9 ? goal : d.pos[1] < cruise - 4 && flat > 24 ? [d.pos[0], cruise, d.pos[2]] : [goal[0], cruise, goal[2]];
    d.lookAt(aim);
    d.update(DT, t, { forward: 1, strafe: 0, ascend: 0, boost: gap(d.pos, goal) > 12 || direct });
    if (onStep(t) || gap(d.pos, goal) < near) return t;
  }
  throw new Error(`never reached ${goal.map(Math.round)}, stuck at ${d.pos.map(Math.round)}`);
}

/** Like a player who finds a roof in the way: come in level, from another side each time. */
function visit(d: DiveController, goal: Vec3, near: number, t0: number, onStep: (t: number) => boolean): number {
  let t = t0;
  for (let k = 0; k < 25; k++) {
    const a = (k * Math.PI) / 4;
    const r = [0, 30, 16, 55][Math.ceil(k / 8)];
    try {
      if (k > 0) {
        t = swim(d, [d.pos[0], 44, d.pos[2]], 6, t, onStep, 6, true);
        t = swim(d, [goal[0] + Math.sin(a) * r, goal[1] + 3, goal[2] + Math.cos(a) * r], 4, t, onStep, 25);
      }
      return swim(d, goal, near, t, onStep, k ? 12 : 25, k > 0);
    } catch {
      /* try the next side */
    }
  }
  throw new Error(`no way in to ${goal.map(Math.round)}`);
}

describe('a full expedition with real controls', () => {
  it('wins all four trials, wakes the city and brings every relic home', () => {
    const quest = new QuestStateMachine();
    quest.resetProgress();
    const wild = new Wildlife(grid);
    const game = new Expedition(L, quest, wild);
    const d = new DiveController(L.colliders, [0, 15, 118], 0, 0);
    const log: GameEvent[] = [];
    let t = 0;
    const step = (now: number, holding = false): boolean => {
      const back = game.update({ dt: DT, t: now, pos: d.pos, vel: d.vel, fwd: d.fwd, boosting: false, lampOn: false, holding, scanTarget: null });
      if (back) d.pos = back;
      log.push(...game.drain());
      if (game.air < 0.3) game.air = 1; // the bot does not plan its breathing
      return false;
    };
    const wait = (sec: number, holding = false, until: () => boolean = () => false): void => {
      for (let i = 0; i < sec / DT && !until(); i++) {
        t += DT;
        d.update(DT, t, { forward: 0, strafe: 0, ascend: 0, boost: false });
        step(t, holding);
      }
    };

    // 1 mirrors
    L.trials.mirrors.forEach((m, i) => {
      t = swim(d, at(m), 5.5, t, step);
      for (let k = 0; k < 8 && game.lit <= i; k++) game.interact(d.pos, d.fwd, t);
      expect(game.lit).toBeGreaterThan(i);
    });
    wait(1.5);
    expect(quest.isConduitAwakened(0)).toBe(true);

    // 2 melody: listen, then answer by looking at the crystals that rang
    const N = L.trials.notes;
    const stage: Vec3 = [N.reduce((s, q) => s + q.x, 0) / 5, N[0].y + 6, N.reduce((s, q) => s + q.z, 0) / 5];
    t = swim(d, stage, 5, t, step);
    expect(game.interact(d.pos, d.fwd, t)).toBe(true);
    for (let round = 0; round < 3; round++) {
      log.length = 0;
      wait(8, false, () => game.prompt(d.pos, d.fwd)?.kind === 'melodyPlay');
      const seq = log.flatMap((e) => (e.type === 'note' && e.by === 'altar' ? [e.id] : []));
      expect(seq).toHaveLength(3 + round);
      for (const k of seq) {
        d.lookAt(at(N[k]));
        expect(game.interact(d.pos, d.fwd, t)).toBe(true);
      }
    }
    expect(quest.isConduitAwakened(1)).toBe(true);

    // 3 race, flown at full speed
    t = swim(d, at(L.trials.hoops[0]), 4, t, step);
    const t1 = t;
    for (const h of L.trials.hoops.slice(1)) t = swim(d, at(h), 4.2, t, step, 20, true);
    wait(0.1);
    expect(quest.isConduitAwakened(2)).toBe(true);
    expect(t - t1).toBeLessThan(RACE_SECONDS.expedition);
    expect(game.bestRace).toBeGreaterThan(8);

    // 4 altar: drive the giant shark off, then hold on
    for (let tries = 0; tries < 6 && !quest.isConduitAwakened(3); tries++) {
      t = swim(d, at(L.conduits[3]), 6, t, step);
      wild.sonar(d.pos, game.sonarRange);
      wait(ALTAR_HOLD + 0.3, true, () => quest.isConduitAwakened(3));
      wait(0.1);
    }
    expect(quest.isConduitAwakened(3)).toBe(true);

    // finale
    expect(game.current(d.pos).id).toBe('core');
    t = visit(d, [0, 14, 0], 17, t, step);
    expect(game.interact(d.pos, d.fwd, t)).toBe(true);
    step(t);
    expect(log.some((e) => e.type === 'finale')).toBe(true);
    expect(quest.getProgress().astrolabeAwakened).toBe(true);
    expect(game.current(d.pos).id).toBe('free');

    // relics, nearest first
    for (let n = 0; n < 30 && game.relics.size < 30; n++) {
      const r = game.relicsNear(d.pos, 1e4)[0];
      const have = game.relics.size;
      t = visit(d, at(r), 2.4, t, (now) => step(now) || game.relics.size > have);
      step(t);
    }
    expect(game.relics.size).toBe(30);
    expect(game.level).toBe(4);
    expect(log.filter((e) => e.type === 'upgrade')).not.toHaveLength(0);
  }, 60_000);
});

describe('air', () => {
  it('drains in one tank, refills at a vent, and a blackout carries you to the nearest one', () => {
    const g = start();
    const high: Vec3 = [0, 60, 118];
    for (let i = 0; i < 10; i++) g.tick({ dt: 1, pos: high });
    expect(g.game.air).toBeCloseTo(1 - 10 / AIR_SECONDS, 3);
    const vent = L.vents.find((v) => v[3] <= 1.5);
    expect(vent).toBeDefined();
    if (!vent) return;
    for (let i = 0; i < 20; i++) g.tick({ dt: 0.05, pos: [vent[0], vent[1] + 3, vent[2]] });
    expect(g.game.air).toBe(1);
    expect(g.log.some((e) => e.type === 'air' && e.state === 'refill')).toBe(true);

    g.game.air = 0.001;
    let back: Vec3 | null = null;
    for (let i = 0; i < 400; i++) back = g.tick({ pos: high }) ?? back;
    expect(back).not.toBeNull();
    if (back) expect(g.game.nearestVent(back).d).toBeLessThan(4.6);
    expect(g.game.black).toBe(0);
    expect(g.game.air).toBeGreaterThan(0.9);
  });

  it('never runs out in relaxed mode', () => {
    const g = start('relax');
    for (let i = 0; i < 400; i++) g.tick({ dt: 1, pos: [0, 60, 118] });
    expect(g.game.air).toBe(1);
  });
});

describe('trial rules', () => {
  it('starts the melody round again after a wrong note', () => {
    const g = start();
    const N = L.trials.notes;
    const p: Vec3 = [N.reduce((s, q) => s + q.x, 0) / 5, N[0].y + 6, N.reduce((s, q) => s + q.z, 0) / 5];
    const face = (k: number): Vec3 => {
      const v: Vec3 = [N[k].x - p[0], N[k].y - p[1], N[k].z - p[2]];
      const l = Math.hypot(...v);
      return [v[0] / l, v[1] / l, v[2] / l];
    };
    g.game.interact(p, face(0), g.t());
    while (g.game.prompt(p, face(0))?.kind !== 'melodyPlay') g.tick({ pos: p });
    const first = g.log.find((e) => e.type === 'note');
    const right = first?.type === 'note' ? first.id : 0;
    g.game.interact(p, face((right + 1) % 5), g.t());
    g.tick({ pos: p });
    expect(g.log.some((e) => e.type === 'melody' && e.state === 'wrong')).toBe(true);
    expect(g.quest.isConduitAwakened(1)).toBe(false);
    expect(g.game.prompt(p, face(0))?.kind).toBe('melodyListen');
  });

  it('ends a race that takes too long', () => {
    const g = start();
    g.tick({ pos: at(L.trials.hoops[0]) });
    expect(g.game.hoop).toBe(1);
    for (let i = 0; i < 30; i++) g.tick({ dt: 1, pos: [0, 60, 118] });
    expect(g.game.hoop).toBe(-1);
    expect(g.log.some((e) => e.type === 'race' && e.state === 'late')).toBe(true);
  });

  it('records a species after a steady look', () => {
    const g = start();
    for (let i = 0; i < 80; i++) g.tick({ scanTarget: 'whale' });
    expect([...g.game.scans]).toEqual(['whale']);
    for (let i = 0; i < 20; i++) g.tick({ scanTarget: 'manta' });
    g.tick({});
    expect(g.game.scan).toBe(0);
  });
});

describe('sharks', () => {
  const meet = (hunted: boolean, sonarAt = -1): { bites: number; modes: Set<string> } => {
    const wild = new Wildlife();
    const s0 = SHARKS[0];
    const pos: Vec3 = [s0.home[0] + s0.rx, s0.home[1], s0.home[2]];
    const modes = new Set<string>();
    let bites = 0;
    for (let i = 0; i < 60 * 60; i++) {
      const t = i * DT;
      if (wild.update(DT, t, { pos, speed: 14, lampOn: true, hunted })) bites++;
      if (sonarAt >= 0 && wild.sharks[0].mode === 'stalk') wild.sonar(pos, 60);
      modes.add(wild.sharks[0].mode);
    }
    return { bites, modes };
  };
  it('stalk, charge and bite a loud diver on an expedition', () => {
    const r = meet(true);
    expect(r.bites).toBeGreaterThan(0);
    expect(r.modes).toEqual(new Set(['patrol', 'stalk', 'charge', 'flee']));
  });
  it('only look in relaxed mode', () => {
    const r = meet(false);
    expect(r.bites).toBe(0);
    expect(r.modes.has('charge')).toBe(false);
  });
  it('are driven off by sonar', () => {
    const r = meet(true, 0);
    expect(r.bites).toBe(0);
    expect(r.modes.has('flee')).toBe(true);
  });
  it('miss a diver who is still and dark', () => {
    for (const giant of [false, true]) expect(noticeRadius(giant, { speed: 0, lampOn: false })).toBeLessThan(0.6 * noticeRadius(giant, { speed: 14, lampOn: true }));
  });
  it('stay above the seabed', () => {
    const wild = new Wildlife(grid);
    for (let i = 0; i < 60 * 90; i++) {
      wild.update(DT, i * DT, null);
      for (const s of wild.sharks) expect(s.c.pos[1]).toBeGreaterThan(terrainHeight(s.c.pos[0], s.c.pos[2]) + 0.5);
    }
  });
});

describe('game text', () => {
  it('names every species in both languages', () => {
    for (const id of SPECIES_IDS) for (const l of ['zh-TW', 'en'] as const) for (const k of ['name', 'where', 'fact'] as const) expect(BESTIARY[id][k][l].length).toBeGreaterThan(0);
  });
  it('has the same keys in both languages', () => {
    const keys = (o: object): string[] => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? keys(v).map((q) => `${k}.${q}`) : [k])).sort();
    expect(keys(GAME_TEXT['zh-TW'])).toEqual(keys(GAME_TEXT.en));
  });
});
