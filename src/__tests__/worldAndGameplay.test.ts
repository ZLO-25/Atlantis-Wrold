import { describe, expect, it } from 'vitest';

import type { Vec3 } from '../core/math';
import { CONDUIT_LORE, DISTRICT_LORE, STELE_LORE } from '../gameplay/loreData';
import {
  DiveController,
  OUTER_HARD_RADIUS,
  SpatialColliderGrid,
  WATER_HARD_Y,
  computeMantaWorldPos,
  getTourCamera,
} from '../gameplay/physics';
import {
  ALL_CONDUITS_MASK,
  QuestStateMachine,
  detectDistrict,
} from '../gameplay/questState';
import { LOCALES } from '../i18n/locales';
import { CONDUITS, type Collider, DISTRICTS, STELAE } from '../world/landmarks';
import { buildMeshes } from '../world/meshes';
import { buildWorldData } from '../world/sceneBuilder';
import { ABYSS, AMPH, POS, SHIP, terrainHeight } from '../world/terrain';

describe('terrainHeight', () => {
  it('preserves inner-city elevations (r < 175m) and carves -95m Abyssal Rift outside r > 176m', () => {
    const hOrigin = terrainHeight(0, 0);
    const hPos = terrainHeight(POS[0], POS[1]);
    const hAmph = terrainHeight(AMPH[0], AMPH[1]);
    const hShip = terrainHeight(SHIP[0], SHIP[1]);
    const hCanal = terrainHeight(85, 0);
    const hAbyss = terrainHeight(ABYSS[0], ABYSS[1]);

    expect(Number.isFinite(hOrigin)).toBe(true);
    expect(Math.abs(hOrigin)).toBeLessThan(1e-6);
    expect(Math.abs(hPos)).toBeLessThan(0.5);
    expect(hAmph).toBeCloseTo(-8, 1);
    expect(hShip).toBeGreaterThan(2.5);
    expect(hCanal).toBeLessThan(-1.5);
    expect(hAbyss).toBeCloseTo(-95, 1);
  });

  it('keeps abyss trench strictly outside r = 175m', () => {
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      const x = Math.cos(ang) * 170;
      const z = Math.sin(ang) * 170;
      expect(terrainHeight(x, z)).toBeGreaterThan(-15);
    }
  });
});

describe('buildMeshes', () => {
  it('generates all 46 meshes with valid triangle indices and finite bounding boxes', () => {
    const { vb, ib, meshes } = buildMeshes();
    const names = Object.keys(meshes);
    expect(names.length).toBe(46);

    const requiredMeshes = [
      'stele',
      'conduit',
      'chimney',
      'rib',
      'terrain',
      'col',
      'stBody',
      'hull',
      'manta',
      'fish',
    ];
    for (const key of requiredMeshes) {
      expect(meshes[key]).toBeDefined();
    }

    const vertCount = vb.length / 10;
    expect(vertCount).toBeGreaterThan(1000);
    expect(ib.length % 3).toBe(0);

    for (const name of names) {
      const m = meshes[name];
      expect(m.n).toBeGreaterThan(0);
      expect(m.n % 3).toBe(0);
      expect(m.fi).toBeGreaterThanOrEqual(0);
      expect(m.fi + m.n).toBeLessThanOrEqual(ib.length);
      expect(Number.isFinite(m.r)).toBe(true);
      for (const coord of m.bb) {
        expect(Number.isFinite(coord)).toBe(true);
      }
    }
  });
});

describe('buildWorldData', () => {
  const world = buildWorldData();

  it('produces valid conduit, stele, torus, light grid, and collider counts', () => {
    expect(world.conduitMeta.length).toBe(4);
    expect(world.steleMeta.length).toBe(8);
    expect(world.torusMeta.length).toBe(4);
    expect(world.grid.length).toBe(32 * 32 * 4);
    expect(world.colliders.length).toBeGreaterThan(100);
    expect(world.stats.draws).toBeGreaterThan(20);
  });

  it('packs valid light indices into the 32x32 light grid', () => {
    for (let i = 0; i < world.grid.length; i++) {
      const idx = world.grid[i];
      expect(idx === 255 || idx < world.lightCount).toBe(true);
    }
  });
});

describe('SpatialColliderGrid', () => {
  it('resolves cylinder, rotated OBB box, sphere, terrain floor, and outer 365m clamp with tangential sliding', () => {
    const colliders: Collider[] = [
      { kind: 'cyl', x: 0, y0: 0, y1: 12, z: 0, r: 2 },
      { kind: 'box', cx: 20, cy: 4, cz: 0, hx: 3, hy: 4, hz: 2, yaw: Math.PI / 4 },
      { kind: 'sph', x: -20, y: 5, z: 0, r: 3 },
    ];
    const grid = new SpatialColliderGrid(colliders);

    // Cylinder push + slide
    const pCyl: Vec3 = [2.2, 5, 0];
    const vCyl: Vec3 = [-5, 0, 3];
    grid.resolvePlayerCollisions(pCyl, vCyl, 1.35);
    expect(Math.hypot(pCyl[0], pCyl[2])).toBeGreaterThanOrEqual(3.34);
    expect(vCyl[0]).toBeGreaterThanOrEqual(0);
    expect(vCyl[2]).toBeCloseTo(3, 5);

    // Rotated OBB box
    const pBox: Vec3 = [20.5, 4, 0.5];
    const vBox: Vec3 = [-4, 0, -4];
    grid.resolvePlayerCollisions(pBox, vBox, 1.35);
    expect(Number.isFinite(pBox[0])).toBe(true);
    expect(Number.isFinite(pBox[1])).toBe(true);
    expect(Number.isFinite(pBox[2])).toBe(true);

    // Sphere
    const pSph: Vec3 = [-17.5, 5, 0];
    const vSph: Vec3 = [-6, 2, 0];
    grid.resolvePlayerCollisions(pSph, vSph, 1.35);
    expect(Math.hypot(pSph[0] + 20, pSph[1] - 5, pSph[2])).toBeGreaterThanOrEqual(4.34);

    // Terrain floor clamp
    const pFloor: Vec3 = [0, -10, 0];
    const vFloor: Vec3 = [0, -8, 0];
    grid.resolvePlayerCollisions(pFloor, vFloor, 1.35);
    expect(pFloor[1]).toBeGreaterThanOrEqual(terrainHeight(0, 0) + 1.49);
    expect(vFloor[1]).toBe(0);

    // Outer 365m hard clamp & water surface clamp
    const pOuter: Vec3 = [400, 90, 0];
    const vOuter: Vec3 = [10, 5, 2];
    grid.resolvePlayerCollisions(pOuter, vOuter, 1.35);
    expect(Math.hypot(pOuter[0], pOuter[2])).toBeCloseTo(OUTER_HARD_RADIUS, 4);
    expect(pOuter[1]).toBeLessThanOrEqual(WATER_HARD_Y);
    expect(vOuter.every(Number.isFinite)).toBe(true);
  });
});

describe('DiveController', () => {
  it('supports 6-DOF thrust, positive-right mouse yaw, spotlight toggle, sonar expansion, and manta glide', () => {
    const diver = new DiveController([], [0, 15, 118], 0, 0);
    expect(diver.fwd[2]).toBeCloseTo(-1, 5);

    // Turning right (positive dYaw) moves fwd.x positive
    diver.addLookDelta(Math.PI / 2, 0);
    expect(diver.fwd[0]).toBeCloseTo(1, 5);
    expect(diver.fwd[2]).toBeCloseTo(0, 5);

    // lookAt aligns fwd toward target
    diver.lookAt([0, 15, 0]);
    expect(diver.fwd[2]).toBeCloseTo(-1, 5);

    // Thrust forward moves along -Z
    const z0 = diver.pos[2];
    diver.update(0.05, 1, { forward: 1, strafe: 0, ascend: 0, boost: true });
    expect(diver.pos[2]).toBeLessThan(z0);

    // Spotlight & Sonar
    expect(diver.toggleSpotlight()).toBe(true);
    diver.triggerSonar();
    expect(diver.sonarRadius).toBeGreaterThan(0);
    diver.update(0.05, 1.05, { forward: 0, strafe: 0, ascend: 0, boost: false });
    expect(diver.sonarRadius).toBeGreaterThan(1);

    // Manta glide attach & detach
    expect(diver.attachManta(0)).toBe(true);
    const mPos = computeMantaWorldPos(0, 2);
    diver.pos = [mPos[0], mPos[1], mPos[2]];
    diver.update(0.05, 2, { forward: 0, strafe: 0, ascend: 0, boost: false });
    expect(diver.mantaGlideIdx).toBe(0);
    diver.update(0.05, 2.05, { forward: 1, strafe: 0, ascend: 0, boost: false });
    expect(diver.mantaGlideIdx).toBe(-1);
  });
});

describe('QuestStateMachine & detectDistrict', () => {
  it('detects all landmarks including abyss at [-78, -90, -245]', () => {
    expect(detectDistrict([0, 15, 0])).toBe('plaza');
    expect(detectDistrict([-78, -90, -245])).toBe('abyss');
    for (const d of DISTRICTS) {
      if (d.id === 'abyss') {
        expect(detectDistrict([d.x, -80, d.z])).toBe('abyss');
      } else {
        expect(typeof detectDistrict([d.x, d.y, d.z])).toBe('string');
      }
    }
  });

  it('awakens 4 conduits -> Grand Astrolabe, decodes 8 stelae, and resets cleanly', () => {
    const events: string[] = [];
    const quest = new QuestStateMachine({
      onConduitAwakened: (id) => events.push(`conduit:${id}`),
      onSteleDecoded: (id) => events.push(`stele:${id}`),
      onAstrolabeAwakened: () => events.push('astrolabe'),
    });
    quest.resetProgress();

    for (const c of CONDUITS) {
      const y = (c.id === 3 ? terrainHeight(c.x, c.z) + 1.5 : terrainHeight(c.x, c.z)) + 3.5;
      quest.triggerSonarResonance([c.x, y, c.z]);
    }
    const progAfterConduits = quest.getProgress();
    expect(progAfterConduits.awakenedBits).toBe(ALL_CONDUITS_MASK);
    expect(progAfterConduits.astrolabeAwakened).toBe(true);
    expect(events).toContain('astrolabe');

    for (const s of STELAE) {
      const y = (s.id === 0 ? 0.6 : s.id === 2 ? 4.5 : terrainHeight(s.x, s.z)) + 2.4;
      quest.triggerSonarResonance([s.x, y, s.z]);
    }
    expect(quest.getProgress().discoveredStelae.length).toBe(8);

    quest.resetProgress();
    const resetProg = quest.getProgress();
    expect(resetProg.awakenedBits).toBe(0);
    expect(resetProg.discoveredStelae.length).toBe(0);
    expect(resetProg.astrolabeAwakened).toBe(false);
  });
});

describe('LOCALES bilingual parity', () => {
  it('maintains 100% key parity and non-empty strings between zh-TW and en', () => {
    const zhKeys = Object.keys(LOCALES['zh-TW']).sort();
    const enKeys = Object.keys(LOCALES.en).sort();
    expect(zhKeys).toEqual(enKeys);

    for (const key of zhKeys) {
      const k = key as keyof typeof LOCALES['zh-TW'];
      const zhVal = LOCALES['zh-TW'][k];
      const enVal = LOCALES.en[k];
      if (Array.isArray(zhVal)) {
        expect(Array.isArray(enVal)).toBe(true);
        expect(zhVal.length).toBe((enVal as readonly string[]).length);
        for (const item of zhVal) expect(item.trim().length).toBeGreaterThan(0);
        for (const item of enVal as readonly string[]) expect(item.trim().length).toBeGreaterThan(0);
      } else {
        expect(typeof zhVal).toBe('string');
        expect(typeof enVal).toBe('string');
        expect((zhVal as string).trim().length).toBeGreaterThan(0);
        expect((enVal as string).trim().length).toBeGreaterThan(0);
      }
    }
  });
});

describe('Lore data & Tour camera coverage', () => {
  it('provides non-empty zh-TW and en texts across all 8 stelae, 4 conduits, and 8 districts', () => {
    expect(STELE_LORE.length).toBe(8);
    for (const s of STELE_LORE) {
      expect(s.epoch['zh-TW'].trim().length).toBeGreaterThan(0);
      expect(s.epoch.en.trim().length).toBeGreaterThan(0);
      expect(s.title['zh-TW'].trim().length).toBeGreaterThan(0);
      expect(s.title.en.trim().length).toBeGreaterThan(0);
      expect(s.chronicle['zh-TW'].length).toBeGreaterThan(0);
      expect(s.chronicle.en.length).toBeGreaterThan(0);
      for (const p of s.chronicle['zh-TW']) expect(p.trim().length).toBeGreaterThan(0);
      for (const p of s.chronicle.en) expect(p.trim().length).toBeGreaterThan(0);
    }

    expect(CONDUIT_LORE.length).toBe(4);
    for (const c of CONDUIT_LORE) {
      expect(c.name['zh-TW'].trim().length).toBeGreaterThan(0);
      expect(c.name.en.trim().length).toBeGreaterThan(0);
      expect(c.epithet['zh-TW'].trim().length).toBeGreaterThan(0);
      expect(c.epithet.en.trim().length).toBeGreaterThan(0);
      expect(c.directionHint['zh-TW'].trim().length).toBeGreaterThan(0);
      expect(c.directionHint.en.trim().length).toBeGreaterThan(0);
      expect(c.description['zh-TW'].trim().length).toBeGreaterThan(0);
      expect(c.description.en.trim().length).toBeGreaterThan(0);
    }

    expect(Object.keys(DISTRICT_LORE).length).toBe(8);
    for (const dist of DISTRICTS) {
      const d = DISTRICT_LORE[dist.id];
      expect(d).toBeDefined();
      expect(d.title['zh-TW'].trim().length).toBeGreaterThan(0);
      expect(d.title.en.trim().length).toBeGreaterThan(0);
      expect(d.subtitle['zh-TW'].trim().length).toBeGreaterThan(0);
      expect(d.subtitle.en.trim().length).toBeGreaterThan(0);
      expect(d.depthRange['zh-TW'].trim().length).toBeGreaterThan(0);
      expect(d.depthRange.en.trim().length).toBeGreaterThan(0);
      expect(d.summary['zh-TW'].trim().length).toBeGreaterThan(0);
      expect(d.summary.en.trim().length).toBeGreaterThan(0);
    }
  });

  it('ensures all 8 district warp poses land inside their own district above terrain floor', () => {
    for (const dist of DISTRICTS) {
      const [px, py, pz] = dist.pose;
      const floorY = terrainHeight(px, pz);
      expect(py).toBeGreaterThan(floorY + 1.6);
      expect(detectDistrict([px, py, pz])).toBe(dist.id);
    }
  });

  it('produces finite normalized tour camera basis vectors with terrain clearance across t = 0..70s', () => {
    let minTourY = Number.POSITIVE_INFINITY;
    for (let t = 0; t <= 70; t += 0.5) {
      const cam = getTourCamera(t);
      expect(cam.pos.every(Number.isFinite)).toBe(true);
      expect(cam.target.every(Number.isFinite)).toBe(true);
      expect(cam.fwd.every(Number.isFinite)).toBe(true);
      expect(cam.right.every(Number.isFinite)).toBe(true);
      expect(cam.up.every(Number.isFinite)).toBe(true);

      expect(Math.hypot(...cam.fwd)).toBeCloseTo(1, 5);
      expect(Math.hypot(...cam.right)).toBeCloseTo(1, 5);
      expect(Math.hypot(...cam.up)).toBeCloseTo(1, 5);

      const floorY = terrainHeight(cam.pos[0], cam.pos[2]);
      expect(cam.pos[1]).toBeGreaterThan(floorY + 1.8);
      if (cam.pos[1] < minTourY) minTourY = cam.pos[1];
    }
    expect(minTourY).toBeLessThan(-60);
  });
});

