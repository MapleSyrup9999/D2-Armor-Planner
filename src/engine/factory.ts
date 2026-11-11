// Factories for new records with sensible defaults.
import { archetypeById, exoticByHash, setByHash, slotLabel, T5 } from './gameData';
import { idx, tier5Base } from './stats';
import { ArmorItem, Build, ClassId, SlotId, SLOT_IDS, StatGoal, StatId, STAT_IDS } from './types';

export const uid = () => (globalThis.crypto?.randomUUID?.() ?? `id-${Date.now()}-${Math.random().toString(36).slice(2)}`);

export function newItem(partial: Partial<ArmorItem> & { classType: ClassId; slot: SlotId }): ArmorItem {
  const now = Date.now();
  const it: ArmorItem = {
    id: uid(), name: '', rarity: 'legendary', setHash: null, exoticHash: null, tier: 5, isCollectionsRoll: false,
    archetype: null, tertiary: null, tunedStat: null, baseStats: [0, 0, 0, 0, 0, 0], masterworkLevel: 0,
    equippedStatMod: null, equippedTuning: { kind: 'none' }, lockMods: false, locked: false, favorite: false,
    status: 'owned', createdAt: now, updatedAt: now, ...partial,
  };
  if (!it.name) it.name = defaultName(it);
  return it;
}

/** Tier 5 items get exact base stats from their archetype + tertiary. */
export function autoBaseStats(it: ArmorItem): number[] | null {
  if (it.tier !== 5 || it.isCollectionsRoll || !it.archetype || !it.tertiary) return null;
  const a = archetypeById.get(it.archetype);
  if (!a || it.tertiary === a.primary || it.tertiary === a.secondary) return null;
  return tier5Base(it.archetype, it.tertiary);
}

export function defaultName(it: Pick<ArmorItem, 'rarity' | 'exoticHash' | 'setHash' | 'slot'>): string {
  if (it.rarity === 'exotic' && it.exoticHash != null) return exoticByHash.get(it.exoticHash)?.name ?? 'Exotic';
  const s = it.setHash != null ? setByHash.get(it.setHash)?.name : null;
  return `${s ?? 'Legendary'} ${slotLabel(it.slot)}`;
}

/** Lower-tier starting values: proportionally scaled from Tier 5 (user should overwrite with real numbers). */
export function lowerTierGuess(archetype: string, tertiary: StatId, tier: number): number[] {
  const a = archetypeById.get(archetype)!;
  const v = [0, 0, 0, 0, 0, 0];
  const scale = [0, 0.7, 0.77, 0.85, 0.95][tier - 1] ?? 1;
  v[idx(a.primary)] = Math.round(T5.primary * scale);
  v[idx(a.secondary)] = Math.round(T5.secondary * scale);
  v[idx(tertiary)] = Math.round(T5.tertiary * scale);
  return v;
}

export function defaultGoals(): Record<StatId, StatGoal> {
  return Object.fromEntries(STAT_IDS.map((s) => [s, { target: 100, priority: null, min: null, max: null, maximize: false }])) as Record<StatId, StatGoal>;
}

export function newBuild(classType: ClassId, name = 'New build'): Build {
  const now = Date.now();
  return {
    id: uid(), name, classType, exotic: { kind: 'none' },
    subclass: { element: null, aspects: [], fragments: [], fragmentMode: 'manual' },
    stats: defaultGoals(),
    sets: { mode: 'flexible', requirements: [], preferred: [], excluded: [] },
    pinned: {}, reservedEnergy: Object.fromEntries(SLOT_IDS.map((s) => [s, 0])) as Record<SlotId, number>,
    assumeMasterwork: true, allowStatMods: true, allowTuning: true, maxNewPieces: null,
    createdAt: now, updatedAt: now, savedResult: null,
  };
}

export const setLabel = (h: number | null) => (h == null ? '—' : setByHash.get(h)?.name ?? String(h));
