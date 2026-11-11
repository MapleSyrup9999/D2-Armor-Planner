// Armor 3.0 piece stat calculation and legality rules. Integer arithmetic only.
import {
  ARCHETYPES, archetypeById, BALANCED, energyCapacity, exoticByHash, MAJOR, MINOR, MW_MAX, rules, T5, TUNE,
} from './gameData';
import { ArmorItem, PieceBreakdown, RollSpec, StatId, StatModChoice, StatVec, STAT_IDS, TuningChoice } from './types';

export const zero = (): StatVec => [0, 0, 0, 0, 0, 0];
export const add = (a: StatVec, b: StatVec): StatVec => a.map((x, i) => x + b[i]);
export const idx = (s: StatId) => STAT_IDS.indexOf(s);
export const sum = (v: StatVec) => v.reduce((a, b) => a + b, 0);

/** Tier 5 base stats for an archetype + tertiary (before masterwork). */
export function tier5Base(archetype: string, tertiary: StatId): StatVec {
  const a = archetypeById.get(archetype);
  if (!a) throw new Error(`Unknown archetype ${archetype}`);
  const v = zero();
  v[idx(a.primary)] = T5.primary;
  v[idx(a.secondary)] = T5.secondary;
  v[idx(tertiary)] = T5.tertiary;
  return v;
}

/** Stats that receive masterwork and Balanced Tuning bonuses: those with a base of 0. */
export const zeroBaseMask = (base: StatVec) => base.map((x) => (x === 0 ? 1 : 0));

export function masterworkVec(base: StatVec, level: number): StatVec {
  const l = Math.max(0, Math.min(MW_MAX, Math.trunc(level)));
  return base.map((x) => (x === 0 ? l * rules.masterwork.perLevelBonus : 0));
}

export function tuningVec(base: StatVec, t: TuningChoice | null | undefined): StatVec {
  const v = zero();
  if (!t || t.kind === 'none') return v;
  if (t.kind === 'balanced') return base.map((x) => (x === 0 ? BALANCED : 0));
  v[idx(t.plus)] += TUNE;
  v[idx(t.minus)] -= TUNE;
  return v;
}

export function modVec(m: StatModChoice | null | undefined): StatVec {
  const v = zero();
  if (m) v[idx(m.stat)] += m.size === 'major' ? MAJOR.value : MINOR.value;
  return v;
}

export const modCost = (m: StatModChoice | null | undefined) => (!m ? 0 : m.size === 'major' ? MAJOR.cost : MINOR.cost);

export function breakdown(base: StatVec, mwLevel: number, tuning: TuningChoice | null, mod: StatModChoice | null): PieceBreakdown {
  const masterwork = masterworkVec(base, mwLevel);
  const tun = tuningVec(base, tuning);
  const m = modVec(mod);
  return { base: [...base], masterwork, tuning: tun, mod: m, total: base.map((x, i) => x + masterwork[i] + tun[i] + m[i]) };
}

/** Does this item have a working tuning socket? */
export function canTune(item: Pick<ArmorItem, 'tier' | 'isCollectionsRoll'>): boolean {
  return item.tier >= 5 && !item.isCollectionsRoll;
}

/** Every legal tuning choice for an item (including 'none'). */
export function legalTunings(item: Pick<ArmorItem, 'tier' | 'isCollectionsRoll' | 'rarity' | 'tunedStat' | 'tuneAnyStat'>): TuningChoice[] {
  const out: TuningChoice[] = [{ kind: 'none' }];
  if (!canTune(item)) return out;
  out.push({ kind: 'balanced' });
  const plusStats: StatId[] = item.rarity === 'exotic' || item.tuneAnyStat ? [...STAT_IDS] : item.tunedStat ? [item.tunedStat] : [];
  for (const plus of plusStats) for (const minus of STAT_IDS) if (minus !== plus) out.push({ kind: 'transfer', plus, minus });
  return out;
}

export function isTuningLegal(item: Pick<ArmorItem, 'tier' | 'isCollectionsRoll' | 'rarity' | 'tunedStat' | 'tuneAnyStat'>, t: TuningChoice | null): boolean {
  if (!t || t.kind === 'none') return true;
  if (!canTune(item)) return false;
  if (t.kind === 'balanced') return true;
  if (t.plus === t.minus) return false;
  return item.rarity === 'exotic' || !!item.tuneAnyStat || t.plus === item.tunedStat;
}

export const tuningKey = (t: TuningChoice | null | undefined) =>
  !t || t.kind === 'none' ? 'none' : t.kind === 'balanced' ? 'balanced' : `+${t.plus}/-${t.minus}`;

/** Energy capacity for an item. Armor 3.0 drops at max energy (masterwork no longer gates energy). */
export const itemEnergy = (item: Pick<ArmorItem, 'tier'>) => energyCapacity(item.tier);

/** Stats of a recorded item with its CURRENT masterwork, tuning and stat mod (what the game shows today). */
export function currentItemStats(item: ArmorItem): PieceBreakdown {
  return breakdown(item.baseStats, item.masterworkLevel, item.equippedTuning, item.equippedStatMod);
}

/** Same item at full masterwork (potential). */
export function potentialItemStats(item: ArmorItem): PieceBreakdown {
  return breakdown(item.baseStats, MW_MAX, item.equippedTuning, item.equippedStatMod);
}

/** All legal hypothetical Tier 5 rolls. Legendary: archetype x tertiary x tuned stat. Exotic: tuned stat irrelevant. */
export function allRolls(rarity: 'legendary' | 'exotic'): RollSpec[] {
  const out: RollSpec[] = [];
  for (const a of ARCHETYPES) {
    for (const t of STAT_IDS) {
      if (t === a.primary || t === a.secondary) continue;
      if (rarity === 'exotic') out.push({ archetype: a.id, tertiary: t, tunedStat: null });
      else for (const tuned of STAT_IDS) out.push({ archetype: a.id, tertiary: t, tunedStat: tuned });
    }
  }
  return out;
}

export interface ValidationIssue { level: 'error' | 'warning'; message: string }

/** Validates an inventory record against Armor 3.0 rules. Errors block saving; warnings are informational. */
export function validateItem(item: ArmorItem): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const err = (message: string) => issues.push({ level: 'error', message });
  const warn = (message: string) => issues.push({ level: 'warning', message });
  if (item.baseStats.length !== 6 || item.baseStats.some((x) => !Number.isInteger(x) || x < 0 || x > 60)) err('Base stats must be six whole numbers between 0 and 60.');
  if (!Number.isInteger(item.masterworkLevel) || item.masterworkLevel < 0 || item.masterworkLevel > MW_MAX) err(`Masterwork level must be 0–${MW_MAX}.`);
  if (!Number.isInteger(item.tier) || item.tier < 1 || item.tier > 5) err('Tier must be 1–5.');
  if (item.rarity === 'exotic') {
    const ex = item.exoticHash != null ? exoticByHash.get(item.exoticHash) : undefined;
    if (!ex) warn('Exotic not found in the Armor 3.0 Exotic list (it may be an older Armor 2.0 Exotic).');
    else {
      if (ex.slot !== item.slot) err(`${ex.name} is a ${ex.slot}, not ${item.slot}.`);
      if (ex.classType !== item.classType) err(`${ex.name} is a ${ex.classType} Exotic.`);
    }
    if (item.setHash != null) err('Exotics do not belong to armor sets.');
  }
  const arch = item.archetype ? archetypeById.get(item.archetype) : undefined;
  {
    if (!arch) err('Choose an archetype.');
    if (arch && item.tertiary && (item.tertiary === arch.primary || item.tertiary === arch.secondary)) err('Tertiary stat must differ from the primary and secondary stats.');
    if (!item.tertiary) err('Choose a tertiary stat.');
  }
  if (arch && item.tertiary) {
    const nonzero = STAT_IDS.filter((_, i) => item.baseStats[i] > 0);
    const expected = new Set([arch.primary, arch.secondary, item.tertiary]);
    if (nonzero.some((s) => !expected.has(s))) err('Only the primary, secondary and tertiary stats can have base points on Armor 3.0 gear.');
    const p = item.baseStats[idx(arch.primary)], s = item.baseStats[idx(arch.secondary)], t = item.baseStats[idx(item.tertiary)];
    if (item.tier === 5 && !item.isCollectionsRoll) {
      if (p !== T5.primary || s !== T5.secondary || t !== T5.tertiary) err(`Tier 5 base stats are ${T5.primary}/${T5.secondary}/${T5.tertiary} (primary/secondary/tertiary).`);
    } else {
      if (!(p >= s && s >= t && t > 0)) warn('Expected primary ≥ secondary ≥ tertiary > 0 for this archetype.');
      const range = (rules.tiers.lowerTierTotals.ranges as Record<string, number[]>)[String(item.tier)];
      const total = sum(item.baseStats);
      if (range && (total < range[0] || total > range[1])) warn(`Base total ${total} is outside the community-reported Tier ${item.tier} range ${range[0]}–${range[1]} (Not verified).`);
    }
  }
  if (item.tier === 5 && item.rarity === 'legendary' && !item.tunedStat && !item.tuneAnyStat) warn('Tier 5 Legendaries have a tuned stat; set it so the optimizer can use tuning.');
  if (item.tier < 5 && item.tunedStat) warn('Only Tier 5 armor has a tuning socket; the tuned stat will be ignored.');
  if (!isTuningLegal(item, item.equippedTuning)) err('Equipped tuning mod is not legal for this item.');
  if (modCost(item.equippedStatMod) > itemEnergy(item)) err('Stat mod costs more energy than this item has.');
  if (item.setHash != null && item.rarity === 'legendary') {
    // set availability checked by caller with set data (avoid circular import)
  }
  return issues;
}
