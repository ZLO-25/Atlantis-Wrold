import { cl } from '../core/math';
import {
  CONDUITS,
  DISTRICTS,
  type DistrictId,
  STELAE,
} from '../world/landmarks';
import { terrainHeight } from '../world/terrain';

export const QUEST_STORAGE_KEY = 'atlantis_abyssal_epoch_v1';
export const ALL_CONDUITS_MASK = 15;

export interface QuestProgress {
  awakenedBits: number;
  discoveredStelae: number[];
  visitedDistricts: DistrictId[];
  astrolabeAwakened: boolean;
  astrolabeAwakeT: number;
}

export interface NearbyInteractable {
  kind: 'conduit' | 'stele';
  id: number;
  dist: number;
  key: string;
  alreadyDone: boolean;
  worldPos: [number, number, number];
}

export interface QuestListeners {
  onConduitAwakened?: (conduitId: number, awakenedBits: number) => void;
  onSteleDecoded?: (steleId: number) => void;
  onAstrolabeAwakened?: () => void;
  onDistrictEntered?: (district: DistrictId, isFirstVisit: boolean) => void;
}

export interface ResonanceResult {
  awakenedConduits: number[];
  decodedStelae: number[];
  astrolabeJustAwakened: boolean;
}

const VALID_DISTRICTS: ReadonlySet<string> = new Set(DISTRICTS.map((d) => d.id));

interface ResolvedAnchor {
  id: number;
  key: string;
  bit: number;
  x: number;
  y: number;
  z: number;
}

const RESOLVED_CONDUITS: ReadonlyArray<ResolvedAnchor> = CONDUITS.map((c) => {
  const y = c.id === 3 ? terrainHeight(c.x, c.z) + 1.5 : terrainHeight(c.x, c.z);
  return {
    id: c.id,
    key: c.key,
    bit: c.bit,
    x: c.x,
    y: y + 3.5,
    z: c.z,
  };
});

const RESOLVED_STELAE: ReadonlyArray<ResolvedAnchor> = STELAE.map((s) => {
  const y = s.id === 0 ? 0.6 : s.id === 2 ? 4.5 : terrainHeight(s.x, s.z);
  return {
    id: s.id,
    key: s.key,
    bit: 0,
    x: s.x,
    y: y + 2.4,
    z: s.z,
  };
});

function createDefaultProgress(): QuestProgress {
  return {
    awakenedBits: 0,
    discoveredStelae: [],
    visitedDistricts: [],
    astrolabeAwakened: false,
    astrolabeAwakeT: 0,
  };
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) {
      return null;
    }
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function detectDistrict(playerPos: readonly [number, number, number]): DistrictId {
  const [px, py, pz] = playerPos;

  // Priority 1: Abyssal Rift when inside abyss region / below -36m
  const abyss = DISTRICTS.find((d) => d.id === 'abyss');
  if (abyss) {
    const dAbyss = Math.hypot(px - abyss.x, pz - abyss.z);
    if (py <= (abyss.maxY ?? -36) && dAbyss <= abyss.radius + 35) {
      return 'abyss';
    }
    if (py < -28 && dAbyss <= abyss.radius) {
      return 'abyss';
    }
  }

  // Priority 2: Specific outer/inner landmark districts by closest normalized distance
  let bestId: DistrictId = 'colonnade';
  let bestScore = Number.POSITIVE_INFINITY;

  for (const d of DISTRICTS) {
    if (d.id === 'abyss' && py > -28) continue;
    if (d.maxY !== undefined && py > d.maxY) continue;
    if (d.minY !== undefined && py < d.minY) continue;

    // Colonnade is an annular ring [42..74] around origin; handle Plaza (<42m) first
    if (d.id === 'plaza') {
      const rOrigin = Math.hypot(px, pz);
      if (rOrigin <= d.radius) {
        return 'plaza';
      }
      continue;
    }

    if (d.id === 'colonnade') {
      const rOrigin = Math.hypot(px, pz);
      if (rOrigin > 42 && rOrigin <= d.radius) {
        const ringScore = Math.abs(rOrigin - 58) / 24;
        if (ringScore < bestScore) {
          bestScore = ringScore;
          bestId = 'colonnade';
        }
      }
      continue;
    }

    const horizDist = Math.hypot(px - d.x, pz - d.z);
    if (horizDist <= d.radius) {
      const score = horizDist / d.radius;
      if (score < bestScore) {
        bestScore = score;
        bestId = d.id;
      }
    }
  }

  // Fallback by radial distance from plaza center
  if (bestScore === Number.POSITIVE_INFINITY) {
    const rOrigin = Math.hypot(px, pz);
    if (rOrigin <= 42) return 'plaza';
    if (rOrigin <= 76) return 'colonnade';
    if (rOrigin <= 105) return 'canal';

    // Pick closest district center
    let nearestDist = Number.POSITIVE_INFINITY;
    for (const d of DISTRICTS) {
      if (d.id === 'abyss' && py > -25) continue;
      const dist = Math.hypot(px - d.x, py - d.y, pz - d.z);
      if (dist < nearestDist) {
        nearestDist = dist;
        bestId = d.id;
      }
    }
  }

  return bestId;
}

export class QuestStateMachine {
  private progress: QuestProgress;
  private listeners: QuestListeners;
  private currentDistrict: DistrictId | null = null;

  constructor(listeners: QuestListeners = {}) {
    this.listeners = listeners;
    this.progress = this.load();
  }

  setListeners(listeners: QuestListeners): void {
    this.listeners = listeners;
  }

  getProgress(): Readonly<QuestProgress> {
    return {
      ...this.progress,
      discoveredStelae: [...this.progress.discoveredStelae],
      visitedDistricts: [...this.progress.visitedDistricts],
    };
  }

  getAwakenedCount(): number {
    let count = 0;
    for (let i = 0; i < 4; i++) {
      if ((this.progress.awakenedBits & (1 << i)) !== 0) count++;
    }
    return count;
  }

  isConduitAwakened(id: number): boolean {
    if (id < 0 || id >= 4) return false;
    return (this.progress.awakenedBits & (1 << id)) !== 0;
  }

  isSteleDiscovered(id: number): boolean {
    return this.progress.discoveredStelae.includes(id);
  }

  getCurrentDistrict(): DistrictId | null {
    return this.currentDistrict;
  }

  update(dt: number, playerPos: readonly [number, number, number]): DistrictId {
    const district = detectDistrict(playerPos);
    if (district !== this.currentDistrict) {
      this.currentDistrict = district;
      const firstVisit = !this.progress.visitedDistricts.includes(district);
      if (firstVisit) {
        this.progress.visitedDistricts.push(district);
        this.save();
      }
      this.listeners.onDistrictEntered?.(district, firstVisit);
    }

    if (this.progress.astrolabeAwakened && this.progress.astrolabeAwakeT < 1) {
      this.progress.astrolabeAwakeT = cl(this.progress.astrolabeAwakeT + dt * 0.45, 0, 1);
      if (this.progress.astrolabeAwakeT >= 1) {
        this.save();
      }
    }

    return district;
  }

  checkProximity(playerPos: readonly [number, number, number]): NearbyInteractable | null {
    let best: NearbyInteractable | null = null;
    let bestPriorityDist = Number.POSITIVE_INFINITY;

    for (const c of RESOLVED_CONDUITS) {
      const dist = Math.hypot(playerPos[0] - c.x, playerPos[1] - c.y, playerPos[2] - c.z);
      if (dist <= 14) {
        const done = (this.progress.awakenedBits & c.bit) !== 0;
        const score = dist + (done ? 6 : 0);
        if (score < bestPriorityDist) {
          bestPriorityDist = score;
          best = {
            kind: 'conduit',
            id: c.id,
            dist,
            key: c.key,
            alreadyDone: done,
            worldPos: [c.x, c.y, c.z],
          };
        }
      }
    }

    for (const s of RESOLVED_STELAE) {
      const dist = Math.hypot(playerPos[0] - s.x, playerPos[1] - s.y, playerPos[2] - s.z);
      if (dist <= 11) {
        const done = this.progress.discoveredStelae.includes(s.id);
        const score = dist + (done ? 6 : 0);
        if (score < bestPriorityDist) {
          bestPriorityDist = score;
          best = {
            kind: 'stele',
            id: s.id,
            dist,
            key: s.key,
            alreadyDone: done,
            worldPos: [s.x, s.y, s.z],
          };
        }
      }
    }

    return best;
  }

  findNearestUnresolvedOffset(
    playerPos: readonly [number, number, number],
    playerRight: readonly [number, number, number],
    maxRange = 35,
  ): { dist: number; pan: number } | null {
    let bestDist = maxRange;
    let bestAnchor: ResolvedAnchor | null = null;

    for (const c of RESOLVED_CONDUITS) {
      if ((this.progress.awakenedBits & c.bit) !== 0) continue;
      const dist = Math.hypot(playerPos[0] - c.x, playerPos[1] - c.y, playerPos[2] - c.z);
      if (dist < bestDist) {
        bestDist = dist;
        bestAnchor = c;
      }
    }

    for (const s of RESOLVED_STELAE) {
      if (this.progress.discoveredStelae.includes(s.id)) continue;
      const dist = Math.hypot(playerPos[0] - s.x, playerPos[1] - s.y, playerPos[2] - s.z);
      if (dist < bestDist) {
        bestDist = dist;
        bestAnchor = s;
      }
    }

    if (!bestAnchor) return null;

    const dx = bestAnchor.x - playerPos[0];
    const dy = bestAnchor.y - playerPos[1];
    const dz = bestAnchor.z - playerPos[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const pan = cl((dx * playerRight[0] + dy * playerRight[1] + dz * playerRight[2]) / len, -1, 1);
    return { dist: bestDist, pan };
  }

  triggerSonarResonance(playerPos: readonly [number, number, number]): ResonanceResult {
    const awakenedConduits: number[] = [];
    const decodedStelae: number[] = [];
    let changed = false;
    let astrolabeJustAwakened = false;

    for (const c of RESOLVED_CONDUITS) {
      if ((this.progress.awakenedBits & c.bit) !== 0) continue;
      const dist = Math.hypot(playerPos[0] - c.x, playerPos[1] - c.y, playerPos[2] - c.z);
      if (dist <= 18) {
        this.progress.awakenedBits |= c.bit;
        awakenedConduits.push(c.id);
        changed = true;
        this.listeners.onConduitAwakened?.(c.id, this.progress.awakenedBits);
      }
    }

    for (const s of RESOLVED_STELAE) {
      const dist = Math.hypot(playerPos[0] - s.x, playerPos[1] - s.y, playerPos[2] - s.z);
      if (dist <= 15) {
        const isNew = !this.progress.discoveredStelae.includes(s.id);
        if (isNew) {
          this.progress.discoveredStelae.push(s.id);
          this.progress.discoveredStelae.sort((a, b) => a - b);
          changed = true;
        }
        decodedStelae.push(s.id);
        if (isNew) {
          this.listeners.onSteleDecoded?.(s.id);
        }
      }
    }

    if (!this.progress.astrolabeAwakened && this.progress.awakenedBits === ALL_CONDUITS_MASK) {
      this.progress.astrolabeAwakened = true;
      astrolabeJustAwakened = true;
      changed = true;
      this.listeners.onAstrolabeAwakened?.();
    }

    if (changed) {
      this.save();
    }

    return {
      awakenedConduits,
      decodedStelae,
      astrolabeJustAwakened,
    };
  }

  interactWithNearest(playerPos: readonly [number, number, number]): ResonanceResult {
    const near = this.checkProximity(playerPos);
    if (!near) {
      return { awakenedConduits: [], decodedStelae: [], astrolabeJustAwakened: false };
    }

    if (near.kind === 'conduit') {
      const awakenedConduits: number[] = [];
      let astrolabeJustAwakened = false;
      const bit = 1 << near.id;
      if ((this.progress.awakenedBits & bit) === 0) {
        this.progress.awakenedBits |= bit;
        awakenedConduits.push(near.id);
        this.listeners.onConduitAwakened?.(near.id, this.progress.awakenedBits);
        if (!this.progress.astrolabeAwakened && this.progress.awakenedBits === ALL_CONDUITS_MASK) {
          this.progress.astrolabeAwakened = true;
          astrolabeJustAwakened = true;
          this.listeners.onAstrolabeAwakened?.();
        }
        this.save();
      }
      return { awakenedConduits, decodedStelae: [], astrolabeJustAwakened };
    }

    const isNew = !this.progress.discoveredStelae.includes(near.id);
    if (isNew) {
      this.progress.discoveredStelae.push(near.id);
      this.progress.discoveredStelae.sort((a, b) => a - b);
      this.listeners.onSteleDecoded?.(near.id);
      this.save();
    }
    return {
      awakenedConduits: [],
      decodedStelae: [near.id],
      astrolabeJustAwakened: false,
    };
  }

  resetProgress(): void {
    this.progress = createDefaultProgress();
    this.currentDistrict = null;
    const storage = getSafeStorage();
    if (storage) {
      try {
        storage.removeItem(QUEST_STORAGE_KEY);
      } catch {
        // ignore storage restrictions
      }
    }
  }

  private load(): QuestProgress {
    const storage = getSafeStorage();
    if (!storage) return createDefaultProgress();
    try {
      const raw = storage.getItem(QUEST_STORAGE_KEY);
      if (!raw) return createDefaultProgress();
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return createDefaultProgress();
      const rec = parsed as Record<string, unknown>;

      const awakenedBits =
        typeof rec.awakenedBits === 'number' && Number.isFinite(rec.awakenedBits)
          ? (rec.awakenedBits | 0) & ALL_CONDUITS_MASK
          : 0;

      const discoveredStelae = Array.isArray(rec.discoveredStelae)
        ? Array.from(
            new Set(
              rec.discoveredStelae.filter(
                (v): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < STELAE.length,
              ),
            ),
          ).sort((a, b) => a - b)
        : [];

      const visitedDistricts = Array.isArray(rec.visitedDistricts)
        ? Array.from(
            new Set(
              rec.visitedDistricts.filter(
                (v): v is DistrictId => typeof v === 'string' && VALID_DISTRICTS.has(v),
              ),
            ),
          )
        : [];

      const astrolabeAwakened =
        typeof rec.astrolabeAwakened === 'boolean'
          ? rec.astrolabeAwakened || awakenedBits === ALL_CONDUITS_MASK
          : awakenedBits === ALL_CONDUITS_MASK;

      const astrolabeAwakeT =
        typeof rec.astrolabeAwakeT === 'number' && Number.isFinite(rec.astrolabeAwakeT)
          ? cl(rec.astrolabeAwakeT, 0, 1)
          : astrolabeAwakened
            ? 1
            : 0;

      return {
        awakenedBits,
        discoveredStelae,
        visitedDistricts,
        astrolabeAwakened,
        astrolabeAwakeT,
      };
    } catch {
      return createDefaultProgress();
    }
  }

  private save(): void {
    const storage = getSafeStorage();
    if (!storage) return;
    try {
      storage.setItem(QUEST_STORAGE_KEY, JSON.stringify(this.progress));
    } catch {
      // ignore quota / private browsing errors
    }
  }
}
