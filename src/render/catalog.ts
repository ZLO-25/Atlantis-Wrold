/** Which surface each Blender model wears, and how far away it is still worth drawing. */
import type * as THREE from 'three';
import type { BatchOptions } from './instancer';
import type { MaterialKit } from './materials';

type Family = 'stone' | 'statue' | 'rock' | 'wood' | 'bone' | 'metal' | 'crystal' | 'isle' | 'coral' | 'fan' | 'anemone' | 'kelp' | 'grass' | 'critter';

const F: Record<Family, (k: MaterialKit) => THREE.RawShaderMaterial> = {
  stone: (k) => k.solid(0, 4.2, [1.32, 1.24, 1.10], [0.20, 0.06, 0.9, 0.84]),
  statue: (k) => k.solid(0, 5.0, [1.42, 1.38, 1.28], [0.12, 0.05, 0.6, 0.8], { CARVED: 1 }),
  rock: (k) => k.solid(1, 6.0, [0.95, 0.95, 0.95], [0.42, 0.34, 0.8, 0.9]),
  wood: (k) => k.solid(7, 3.0, [0.95, 0.9, 0.85], [0.36, 0.3, 0.5, 0.85]),
  bone: (k) => k.solid(0, 6.0, [0.95, 0.9, 0.78], [0.05, 0.1, 0.9, 0.8]),
  metal: (k) => k.solid(6, 2.5, [1, 1, 1], [0.05, 0.05, 0.1, 0.4]),
  crystal: (k) => k.solid(1, 4.0, [0.8, 0.8, 0.85], [0.3, 0.25, 0.6, 0.9], { CRYSTAL: 1 }),
  isle: (k) => k.solid(1, 7.0, [0.95, 0.95, 0.95], [0.5, 0.36, 0.7, 0.9], { CRYSTAL: 1 }),
  coral: (k) => k.flora([0.02, 0.8], [0, 0.8, 0.25, 0.5]),
  fan: (k) => k.flora([0.1, 1.1], [0, 0.4, 0.6, 0.35]),
  anemone: (k) => k.flora([0.16, 1.5], [0, 0.15, 0.7, 0.5]),
  kelp: (k) => k.flora([1.6, 0.55], [1, 0, 1.2, 0]),
  grass: (k) => k.flora([0.22, 1.3], [1, 0, 1, 0]),
  critter: (k) => k.flora([0, 0], [0, 0.5, 0, 0.1]),
};

const OF: Record<string, Family> = {
  poseidon: 'statue', poseidon_head: 'statue', trident: 'stone', maiden: 'statue', maiden_b: 'statue', warrior: 'statue', torso: 'statue',
  rock_a: 'rock', rock_b: 'rock', rock_c: 'rock', spire_rock: 'rock', cliff_a: 'rock', cliff_b: 'rock', arch_rock: 'rock', smoker_a: 'rock', smoker_b: 'rock',
  ship: 'wood', mast: 'wood', chest: 'wood', crate: 'wood', anchor: 'metal', skeleton: 'bone',
  crystal_a: 'crystal', crystal_b: 'crystal', crystal_spire: 'crystal', isle_a: 'isle', isle_b: 'isle',
  coral_stag: 'coral', coral_antler: 'coral', coral_table: 'coral', coral_brain: 'coral', coral_tube: 'coral', coral_finger: 'coral', coral_plate: 'coral', coral_fan: 'fan',
  anemone: 'anemone', kelp: 'kelp', kelp_b: 'kelp', seagrass: 'grass', starfish: 'critter', urchin: 'critter', clam: 'critter',
};
const OPT: Partial<Record<Family, BatchOptions>> = {
  coral: { far: 150, shadow: true },
  fan: { far: 150, shadow: true },
  anemone: { far: 60 },
  kelp: { far: 230, shadow: true, detail: 0.7 },
  grass: { far: 62, detail: 0.8 },
  critter: { far: 46 },
  crystal: { far: 420, shadow: true },
  isle: { far: 420, shadow: true, detail: 1.3 },
  statue: { far: 420, shadow: true, detail: 1.5 },
};

export class Catalog {
  private readonly cache = new Map<Family, THREE.RawShaderMaterial>();
  constructor(private readonly kit: MaterialKit) {}
  material(asset: string): THREE.RawShaderMaterial {
    const f = OF[asset] ?? 'stone';
    let m = this.cache.get(f);
    if (!m) {
      m = F[f](this.kit);
      this.cache.set(f, m);
    }
    return m;
  }
  isSolid(asset: string): boolean {
    return !['coral', 'fan', 'anemone', 'kelp', 'grass', 'critter'].includes(OF[asset] ?? 'stone');
  }
  options(asset: string): BatchOptions {
    return OPT[OF[asset] ?? 'stone'] ?? { far: 420, shadow: true };
  }
}
