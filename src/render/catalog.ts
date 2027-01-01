/** Which surface each Blender model wears, and how far away it is still worth drawing. */
import type * as THREE from 'three';
import type { BatchOptions } from './instancer';
import type { MaterialKit } from './materials';

type Family = 'stone' | 'statue' | 'rock' | 'wood' | 'bone' | 'metal' | 'crystal' | 'spire' | 'isle' | 'coral' | 'sponge' | 'soft' | 'frond' | 'fan' | 'anemone' | 'kelp' | 'grass' | 'critter';

const F: Record<Family, (k: MaterialKit) => THREE.RawShaderMaterial> = {
  stone: (k) => k.solid(0, 3.6, [1, 1, 1], [0.24, 0.16, 0.9, 0.9]),
  statue: (k) => k.solid(0, 3.2, [1.05, 1.05, 1.02], [0.36, 0.26, 0.8, 0.96], { CARVED: 1 }),
  rock: (k) => k.solid(1, 3.4, [1, 1, 1], [0.46, 0.42, 0.8, 0.93]),
  wood: (k) => k.solid(7, 2.6, [1.1, 1.1, 1.1], [0.36, 0.3, 0.5, 0.88]),
  bone: (k) => k.solid(0, 6.0, [0.95, 0.9, 0.78], [0.05, 0.1, 0.9, 0.8]),
  metal: (k) => k.solid(6, 2.5, [1, 1, 1], [0.05, 0.05, 0.1, 0.4]),
  crystal: (k) => k.solid(1, 4.0, [0.8, 0.8, 0.85], [0.42, 0.36, 0.7, 0.9], { CRYSTAL: 1, CLIMB: '3.2' }),
  spire: (k) => k.solid(1, 4.0, [0.8, 0.8, 0.85], [0.42, 0.36, 0.7, 0.9], { CRYSTAL: 1, CLIMB: '9.0' }),
  isle: (k) => k.solid(1, 7.0, [0.95, 0.95, 0.95], [0.5, 0.36, 0.7, 0.9], { CRYSTAL: 1, CLIMB: '4.0' }),
  coral: (k) => k.flora([0.0, 0.8], [0, 0.75, 0.25, 0.30], 0.42),
  sponge: (k) => k.flora([0.0, 0.8], [0, 1.0, 0.15, 0.10], 0.30),
  soft: (k) => k.flora([0.05, 1.0], [0, 0.35, 0.6, 0.25], 0.30),
  fan: (k) => k.flora([0.1, 1.1], [0, 0.4, 0.6, 0.15], 0.35),
  anemone: (k) => k.flora([0.09, 1.3], [0, 0.06, 1.1, 0.25], 0.30, { TENTACLE: 1 }),
  frond: (k) => k.flora([0.05, 1.6], [1, 0.35, 0.9, 0], 0.22),
  kelp: (k) => k.flora([1.6, 0.55], [1, 0, 2.6, 0]),
  grass: (k) => k.flora([0.22, 1.3], [1, 0, 1, 0]),
  critter: (k) => k.flora([0, 0], [0, 0.5, 0, 0.05], 0.3),
};

const OF: Record<string, Family> = {
  poseidon: 'statue', poseidon_head: 'statue', trident: 'stone', keeper: 'statue', steed: 'statue',
  rock_a: 'rock', rock_b: 'rock', rock_c: 'rock', spire_rock: 'rock', cliff_a: 'rock', cliff_b: 'rock', arch_rock: 'rock', smoker_a: 'rock', smoker_b: 'rock',
  ship: 'wood', mast: 'wood', chest: 'wood', crate: 'wood', anchor: 'metal', skeleton: 'bone',
  crystal_a: 'crystal', crystal_b: 'crystal', crystal_spire: 'spire', isle_a: 'isle', isle_b: 'isle',
  coral_stag: 'coral', coral_antler: 'coral', coral_table: 'coral', coral_brain: 'coral', coral_bush: 'coral', coral_massive: 'coral', coral_plate: 'coral', coral_fan: 'fan',
  coral_tube: 'sponge', sponge_barrel: 'sponge', coral_soft: 'soft', feather: 'frond', fronds: 'frond', barnacles: 'critter', rubble: 'critter', shell: 'critter',
  bommie_a: 'rock', bommie_b: 'rock', bommie_c: 'rock', bust: 'statue', lion: 'statue',
  anemone: 'anemone', kelp: 'kelp', kelp_b: 'kelp', seagrass: 'grass', starfish: 'critter', urchin: 'critter', clam: 'critter',
};
const OPT: Partial<Record<Family, BatchOptions>> = {
  coral: { far: 120, shadow: true, detail: 0.8 },
  sponge: { far: 110, shadow: true, detail: 1.1 },
  soft: { far: 70, detail: 0.75 },
  frond: { far: 40, detail: 1.0 },
  fan: { far: 120, shadow: true, detail: 0.9 },
  anemone: { far: 60 },
  kelp: { far: 230, shadow: true, detail: 0.5 },
  grass: { far: 62, detail: 0.8 },
  critter: { far: 46 },
  crystal: { far: 420, shadow: true },
  spire: { far: 420, shadow: true },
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
    return !['coral', 'sponge', 'soft', 'frond', 'fan', 'anemone', 'kelp', 'grass', 'critter'].includes(OF[asset] ?? 'stone');
  }
  options(asset: string): BatchOptions {
    return OPT[OF[asset] ?? 'stone'] ?? { far: 420, shadow: true };
  }
}
