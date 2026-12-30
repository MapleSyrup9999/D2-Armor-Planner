// Core domain types. Stat vectors are plain 6-element number arrays in STAT_IDS order
// so the optimizer can work with tight integer loops.

export const STAT_IDS = ['weapons', 'health', 'class', 'grenade', 'super', 'melee'] as const;
export type StatId = (typeof STAT_IDS)[number];
export type StatVec = number[]; // length 6, STAT_IDS order, integers

export const SLOT_IDS = ['helmet', 'gauntlets', 'chest', 'legs', 'classItem'] as const;
export type SlotId = (typeof SLOT_IDS)[number];

export const CLASS_IDS = ['titan', 'hunter', 'warlock'] as const;
export type ClassId = (typeof CLASS_IDS)[number];

export const ELEMENTS = ['solar', 'arc', 'void', 'strand', 'stasis', 'prismatic'] as const;
export type Element = (typeof ELEMENTS)[number];

export type Rarity = 'legendary' | 'exotic';
export type ItemStatus = 'owned' | 'hypothetical';

export type TuningChoice =
  | { kind: 'none' }
  | { kind: 'balanced' }
  | { kind: 'transfer'; plus: StatId; minus: StatId };

export interface StatModChoice {
  stat: StatId;
  size: 'major' | 'minor';
}

/** One armor record in the player's inventory (or a manually added wishlist piece). */
export interface ArmorItem {
  id: string;
  name: string;
  classType: ClassId;
  slot: SlotId;
  rarity: Rarity;
  /** Legendary armor set hash (manifest DestinyEquipableItemSetDefinition). null = no set / not tracked. */
  setHash: number | null;
  /** Exotic item hash for Exotics. */
  exoticHash: number | null;
  /** Gear tier 1-5. Armor 3.0 Exotics (non-Collections) are Tier 5 since Monument of Triumph. */
  tier: number;
  /** Exotic Collections rolls have no Tier 5 stats or tuning. */
  isCollectionsRoll?: boolean;
  archetype: string | null;
  tertiary: StatId | null;
  /** The Tier 5 Legendary's fixed tuned stat. Exotics may tune any stat. */
  tunedStat: StatId | null;
  /** Tier 5 Legendary whose tuning socket accepts every stat (DIM shows no single Tuning Stat). */
  tuneAnyStat?: boolean;
  /** Exotic class items: the two perks (e.g. "Spirit of Inmost Light"). They define the item but do not change stats. */
  exoticPerks?: string[];
  /** Base stats before masterwork and mods, STAT_IDS order. */
  baseStats: StatVec;
  /** Current masterwork level 0-5. New drops are 0. */
  masterworkLevel: number;
  equippedStatMod: StatModChoice | null;
  equippedTuning: TuningChoice | null;
  /** Optimizer must keep this item's equipped stat mod and tuning. */
  lockMods: boolean;
  /** Protects the record from accidental edits/deletion. */
  locked: boolean;
  favorite: boolean;
  status: ItemStatus;
  bungie?: { itemHash?: number; instanceId?: string };
  notes?: string;
  createdAt: number;
  updatedAt: number;
}

export interface StatGoal {
  /** 0-200 */
  target: number;
  /** 1 (highest) .. 6, or null = Unrated */
  priority: number | null;
  min?: number | null;
  max?: number | null;
  /** Keep valuing points above target (up to 200). */
  maximize?: boolean;
}

export type ExoticChoice =
  | { kind: 'none' }
  | {
      kind: 'exotic';
      exoticHash: number;
      /** Restrict to this owned copy. */
      pinnedItemId?: string | null;
      excludedItemIds?: string[];
      /** Allow planning around a better future roll of this Exotic. */
      allowHypothetical?: boolean;
      /** Farming modes: a new Exotic roll (easy to focus) costs less than a Legendary drop, so plans use the fewest Legendary drops and add a new Exotic only when it saves one. Shown as two steps. Implies allowHypothetical. */
      exoticFirst?: boolean;
      /** Exotic class items: only copies with these perks qualify (a new roll must have them too). */
      requiredPerks?: string[];
    };

export interface SetRequirement {
  setHash: number;
  pieces: 2 | 4;
}

export interface SetConfig {
  mode: 'flexible' | 'fourPiece' | 'twoPlusTwo' | 'custom';
  requirements: SetRequirement[];
  preferred: number[];
  excluded: number[];
  /** Easier set to farm: when new drops are needed, plan them from this set first (farming modes). */
  focus?: number | null;
}

export interface SubclassConfig {
  element: Element | null;
  aspects: number[];
  fragments: number[];
  /** 'optimize': the optimizer may fill free fragment slots from `fragmentPool` for stats. */
  fragmentMode: 'manual' | 'optimize';
  fragmentPool?: number[];
}

export interface Build {
  id: string;
  name: string;
  classType: ClassId;
  exotic: ExoticChoice;
  subclass: SubclassConfig;
  stats: Record<StatId, StatGoal>;
  sets: SetConfig;
  /** Armor pieces the user locked into this build. */
  pinned: Partial<Record<SlotId, string>>;
  /** Mod energy reserved per slot for non-stat mods. */
  reservedEnergy: Record<SlotId, number>;
  /** Plan with every piece fully masterworked (recommended). Off = use current masterwork levels. */
  assumeMasterwork: boolean;
  allowStatMods: boolean;
  allowTuning: boolean;
  /** Farming modes: cap on new pieces (null = no cap). */
  maxNewPieces: number | null;
  notes?: string;
  createdAt: number;
  updatedAt: number;
  /** Snapshot of the last optimization, saved explicitly by the user. */
  savedResult?: SavedResult | null;
}

export type OptimizerMode = 'owned' | 'minFarm' | 'priorityFirst' | 'perfect';

/** A hypothetical Tier 5 drop description. */
export interface RollSpec {
  archetype: string;
  tertiary: StatId;
  /** Legendary: the tuned stat that must roll. null = Exotic (tunes any stat) or tuning unused. */
  tunedStat: StatId | null;
}

export interface PieceBreakdown {
  base: StatVec;
  masterwork: StatVec;
  tuning: StatVec;
  mod: StatVec;
  total: StatVec;
}

export interface SolutionPiece {
  slot: SlotId;
  kind: 'owned' | 'inventoryHypothetical' | 'newDrop';
  itemId: string | null;
  name: string;
  rarity: Rarity;
  setHash: number | null;
  /** For new drops with no set requirement: any set works. */
  anySet: boolean;
  exoticHash: number | null;
  exoticPerks?: string[];
  tier: number;
  archetype: string | null;
  tertiary: StatId | null;
  tunedStat: StatId | null;
  roll?: RollSpec;
  tuning: TuningChoice;
  statMod: StatModChoice | null;
  masterworkLevelPlanned: number;
  masterworkLevelCurrent: number;
  breakdown: PieceBreakdown;
  /** Same stats with the piece's current masterwork (new drops: 0). */
  totalCurrentMw: StatVec;
  energyCapacity: number;
  energyReserved: number;
  /** Other owned items that would perform identically in this slot. */
  equivalentItemIds: string[];
}

export interface StatLine {
  stat: StatId;
  value: number; // capped 0..200
  raw: number; // uncapped
  currentMw: number; // capped value with current masterwork levels
  target: number;
  priority: number | null;
  diff: number; // value - target
  minOk: boolean | null;
  maxOk: boolean | null;
  capped: boolean;
}

export interface AlternativeRoll {
  archetype: string;
  tertiary: StatId;
  tunedStats: StatId[] | 'any';
  tuning: TuningChoice;
  statMods: StatModChoice[];
  quality: 'equivalent' | 'close';
  total: StatVec;
}

export interface FarmTarget {
  slot: SlotId;
  setOptions: number[] | 'any';
  rarity: Rarity;
  exoticHash: number | null;
  /** Exotic class items: perks the new roll must also have. */
  requiredPerks?: string[];
  primaryRoll: RollSpec;
  alternatives: AlternativeRoll[];
  /** Roll combinations (archetype x tertiary x tuned stat; Exotic: archetype x tertiary) that match the best outcome. */
  acceptableCombos: number;
  /** Additional combinations within 5 stat points of the best, same P1 result. */
  closeCombos: number;
  totalLegalCombos: number;
  source: string | null;
}

export interface Solution {
  rank: number;
  pieces: SolutionPiece[];
  fragments: number[];
  fragmentStats: StatVec;
  totals: StatVec; // raw
  totalsCurrentMw: StatVec;
  statLines: StatLine[];
  activeSetBonuses: { setHash: number; pieces: number; twoPiece: boolean; fourPiece: boolean }[];
  newPieceCount: number;
  /** Farming cost used by the objective (new pieces). */
  farmCost?: number;
  objective: number[];
  satisfiesAll: boolean;
  feasible: boolean;
  modEnergyUsed: number;
  explanation: string[];
  validation: { ok: boolean; problems: string[] };
}

export interface OptimizeResult {
  mode: OptimizerMode;
  buildId: string;
  solutions: Solution[];
  farmTargets: FarmTarget[];
  baseline: Solution | null;
  messages: string[];
  infeasibleReasons: string[];
  /** Exotic-first: how the plan splits into step 1 (Exotic roll) and step 2 (Legendaries). */
  exoticStep?: ExoticStep | null;
  stats: { nodes: number; leaves: number; ms: number; complete: boolean; candidatesPerSlot: Record<string, number> };
  dataVersions: { rules: string; manifest: string };
  createdAt: number;
}

export type SavedResult = Pick<OptimizeResult, 'mode' | 'solutions' | 'farmTargets' | 'createdAt' | 'dataVersions'> & {
  inventoryFingerprint: Record<string, number>;
};

export interface ExoticStep {
  /** Step 1 preview: the plan's new Exotic roll with only Legendaries you own. Null if no such build exists. */
  solution: Solution | null;
  /** True when the plan includes a new Exotic roll (it saves at least one Legendary drop). */
  improved: boolean;
  /** Extra explanation (no preview possible, or why your copy is kept). */
  note?: string;
}
