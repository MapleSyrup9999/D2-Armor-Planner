// Typed access to the versioned data files. All game numbers come from here, never from code.
import rulesJson from '../data/game-rules.json';
import setsJson from '../data/generated/armor-sets.json';
import exoticsJson from '../data/generated/exotics.json';
import subclassJson from '../data/generated/subclasses.json';
import iconsJson from '../data/generated/icons.json';
import { ClassId, Element, SlotId, StatId, STAT_IDS } from './types';

export const rules = rulesJson;

export interface ArchetypeDef { id: string; label: string; primary: StatId; secondary: StatId; plugHash: number }
export const ARCHETYPES: ArchetypeDef[] = rules.archetypes as ArchetypeDef[];
export const archetypeById = new Map(ARCHETYPES.map((a) => [a.id, a]));
export const statLabel = (s: StatId) => rules.stats.find((x) => x.id === s)!.label;
export const slotLabel = (s: SlotId) => rules.slots.find((x) => x.id === s)!.label;
export const classLabel = (c: ClassId) => rules.classes.find((x) => x.id === c)!.label;
export const statIndex = (s: StatId) => STAT_IDS.indexOf(s);
/** In-game order, top to bottom on the armor screen. Stat vectors keep STAT_IDS order internally (saved data depends on it). */
export const STAT_DISPLAY: StatId[] = ['health', 'melee', 'grenade', 'super', 'class', 'weapons'];
/** Vector indexes in display order: DISPLAY_IDX.map((k) => vec[k]). */
export const DISPLAY_IDX = STAT_DISPLAY.map((s) => STAT_IDS.indexOf(s));
export const displayRank = (s: StatId) => STAT_DISPLAY.indexOf(s);

export const STAT_MAX = rules.statRange.max;
export const MW_MAX = rules.masterwork.maxLevel;
export const T5 = rules.tiers.tier5;
export const MAJOR = rules.statMods.major;
export const MINOR = rules.statMods.minor;
export const TUNE = rules.tuning.transferValue;
export const BALANCED = rules.tuning.balancedValue;
export const energyCapacity = (tier: number) => (tier >= 5 ? rules.energy.tier5Capacity : rules.energy.otherCapacity);

export interface AegisRating { tier: string | null; rank: number | null; tags: string[]; trigger: string; effect: string; notes: string }
/** Exact values (Destiny Data Compendium) and endgame rating (Aegis) for one bonus; null if the values file has no entry. */
export interface SetBonusDetails { compendiumText: string; aegis: AegisRating }
export interface SetBonusDef { pieces: number; perkHash: number; name: string; description: string; tags: string[]; details: SetBonusDetails | null }
export const TIER_ORDER = ['S', 'A', 'B', 'C', 'D', 'E', 'F'];
export const tierValue = (t: string | null | undefined) => { const i = TIER_ORDER.indexOf(t ?? ''); return i < 0 ? TIER_ORDER.length : i; };
/** Best (lowest) Aegis rank of a set's two bonuses, for sorting. */
export const bestRank = (s: { twoPiece: SetBonusDef; fourPiece: SetBonusDef }) =>
  Math.min(s.twoPiece.details?.aegis.rank ?? 999, s.fourPiece.details?.aegis.rank ?? 999);
export interface CommunityDetail { piece: number; field: string; value: string; scope: string; source: string; status: string }
export interface ArmorSetDef {
  hash: number; name: string; manifestName: string;
  source: string; sourceStatus: string; sourceRefs: string[];
  classes: ClassId[]; slotsByClass: Partial<Record<ClassId, SlotId[]>>;
  itemHashes: { classType: ClassId; slot: SlotId; itemHash: number }[];
  twoPiece: SetBonusDef; fourPiece: SetBonusDef; tags: string[];
  community: CommunityDetail[];
  verification: { officialText: string; numericDetails: string; lastVerified: string; manifestVersion: string };
}
export const ARMOR_SETS = setsJson.sets as unknown as ArmorSetDef[];
export const SET_META = setsJson.meta;
export const TAG_CATEGORIES = setsJson.tagCategories as { id: string; label: string; group: string }[];
export const setByHash = new Map(ARMOR_SETS.map((s) => [s.hash, s]));
export const setAvailable = (setHash: number, cls: ClassId, slot: SlotId) =>
  !!setByHash.get(setHash)?.slotsByClass[cls]?.includes(slot);
/** Look up a set by any of its member item hashes (used by Bungie imports). */
export const setByItemHash = new Map<number, ArmorSetDef>();
for (const s of ARMOR_SETS) for (const i of s.itemHashes) setByItemHash.set(i.itemHash, s);

export interface ExoticDef { hash: number; name: string; classType: ClassId; slot: SlotId; isClassItem: boolean }
export const EXOTICS = exoticsJson.exotics as ExoticDef[];
export const exoticByHash = new Map(EXOTICS.map((e) => [e.hash, e]));

export interface AspectDef { hash: number; classType: ClassId; element: Element; name: string; fragmentSlots: number }
export interface FragmentDef {
  hash: number; element: Element; name: string;
  stats: Partial<Record<StatId, number>>;
  classConditionalStat?: { value: number; statByClass: Record<ClassId, StatId> };
}
export const ASPECTS = subclassJson.aspects as AspectDef[];
export const FRAGMENTS = subclassJson.fragments as FragmentDef[];
export const fragmentByHash = new Map(FRAGMENTS.map((f) => [f.hash, f]));
export const aspectByHash = new Map(ASPECTS.map((a) => [a.hash, a]));

/** Net always-on stat vector of a fragment for a given class. */
export function fragmentVec(hash: number, cls: ClassId): number[] {
  const v = [0, 0, 0, 0, 0, 0];
  const f = fragmentByHash.get(hash);
  if (!f) return v;
  for (const [s, val] of Object.entries(f.stats)) v[STAT_IDS.indexOf(s as StatId)] += val as number;
  if (f.classConditionalStat) v[STAT_IDS.indexOf(f.classConditionalStat.statByClass[cls])] += f.classConditionalStat.value;
  return v;
}

export function fragmentSlotCount(aspects: number[]): number {
  return aspects.reduce((n, h) => n + (aspectByHash.get(h)?.fragmentSlots ?? 0), 0);
}

export const DATA_VERSIONS = { rules: rules.version, manifest: rules.manifestVersion };

// ---------- icons (Destiny Data Compendium; downloaded by `npm run icons` into public/icons) ----------
export type IconKind = 'fragment' | 'aspect' | 'super' | 'melee' | 'grenade' | 'classAbility' | 'subclass' | 'keyword' | 'aspectVariant' | 'other';
export interface IconEntry { element: string; kind: IconKind; name: string; classType: ClassId | null; file: string }
const SHEET_OF: Record<Element, string> = { solar: 'Solar', arc: 'Arc', void: 'Void', stasis: 'Stasis', strand: 'Strand', prismatic: 'Prismatic' };
const FRAGMENT_PREFIX = /^(ember|spark|echo|whisper|thread|facet) of (the )?/i;
const iconKey = (s: string) => s.toLowerCase().replace(FRAGMENT_PREFIX, '').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Build a lookup over icon entries (exported for tests). */
export function makeIconIndex(entries: IconEntry[]) {
  const map = new Map<string, string>();
  const put = (k: string, file: string) => { if (!map.has(k)) map.set(k, file); };
  for (const e of entries) {
    put(`${e.kind}|${e.element}|${iconKey(e.name)}`, e.file);
    put(`${e.kind}|*|${iconKey(e.name)}`, e.file);
    if (e.kind === 'subclass' && e.classType) put(`subclass|${e.element}|${e.classType}`, e.file);
  }
  return (kind: IconKind, element: Element | null, name: string): string | null => {
    const k = iconKey(name);
    const file = (element && map.get(`${kind}|${SHEET_OF[element]}|${k}`)) ?? map.get(`${kind}|*|${k}`) ?? null;
    return file ? `icons/${file}` : null;
  };
}
const iconLookup = makeIconIndex((iconsJson.icons ?? []) as IconEntry[]);
const subclassIcons = new Map(((iconsJson.icons ?? []) as IconEntry[]).filter((e) => e.kind === 'subclass' && e.classType).map((e) => [`${e.element}|${e.classType}`, e.file]));
/** Relative URL of an ability's icon, or null if the icon set doesn't have it. */
export const abilityIcon = (kind: IconKind, element: Element | null, name: string) => iconLookup(kind, element, name);
/** Icon of a class's subclass for an element (no Prismatic icon in the Compendium). */
export const subclassIcon = (element: Element, cls: ClassId) => { const f = subclassIcons.get(`${SHEET_OF[element]}|${cls}`); return f ? `icons/${f}` : null; };
export const ICONS_FETCHED_AT = (iconsJson as { fetchedAt: string | null }).fetchedAt;
