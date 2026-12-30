// Builds the per-stage candidate lists for the search: owned items with each legal tuning,
// hypothetical Tier 5 drops, and fragment combinations. Dominated candidates are pruned and
// remembered as "equivalents" so the UI can still show alternatives.
import {
  ARCHETYPES, exoticByHash, FRAGMENTS, fragmentSlotCount, fragmentVec, MW_MAX, setAvailable, setByHash,
} from './gameData';
import { ObjCtx } from './objective';
import {
  add, breakdown, canTune, itemEnergy, legalTunings, modCost, tier5Base, tuningKey, zero,
} from './stats';
import {
  ArmorItem, Build, OptimizerMode, Rarity, SlotId, SLOT_IDS, StatId, StatModChoice, StatVec, STAT_IDS, TuningChoice,
} from './types';
import { MAJOR, MINOR } from './gameData';

export interface Candidate {
  stage: string; // slot id or 'fragments'
  stats: StatVec; // planned contribution (assumed masterwork) incl. tuning and locked mod
  statsCurrentMw: StatVec;
  modClass: 0 | 1 | 3; // capacity for an optimizer-chosen stat mod
  free: number;
  setHash: number | null;
  setKey: number; // required-set hash this piece counts toward, else 0
  isNew: 0 | 1;
  /** New drop from the build's easier set (sets.focus): cheaper to farm. */
  easy: 0 | 1;
  preferred: 0 | 1;
  kind: 'owned' | 'inventoryHypothetical' | 'newDrop' | 'fragments';
  item?: ArmorItem;
  rarity: Rarity;
  exoticHash: number | null;
  archetype: string | null;
  tertiary: StatId | null;
  tuning: TuningChoice;
  lockedMod: StatModChoice | null;
  base: StatVec;
  mwPlanned: number;
  mwCurrent: number;
  tier: number;
  fragments?: number[];
  equivalents: Candidate[];
  heuristic: number;
}

export interface StagePlan {
  stages: { id: string; candidates: Candidate[] }[];
  messages: string[];
  infeasible: string[];
}

const modClassOf = (free: number): 0 | 1 | 3 => (free >= MAJOR.cost ? 3 : free >= MINOR.cost ? 1 : 0);

export interface StageOptions {
  /** Keep every candidate (the build check only needs raw stat vectors). */
  noPrune?: boolean;
  /** Exotic-first step 1: Legendary slots use only armor you own (no new drops, no wishlist rolls). */
  ownedLegendariesOnly?: boolean;
  /** Exotic-first step 2: the Exotic slot is a new roll with exactly this archetype and tertiary. */
  exoticRoll?: { archetype: string; tertiary: StatId };
}

export function buildStages(build: Build, items: ArmorItem[], mode: OptimizerMode, ctx: ObjCtx, opts: StageOptions = {}): StagePlan {
  const messages: string[] = [];
  const infeasible: string[] = [];
  const cls = build.classType;
  const required = new Set(build.sets.requirements.map((r) => r.setHash));
  const preferred = new Set(build.sets.preferred);
  const excluded = new Set(build.sets.excluded);
  const exotic = build.exotic.kind === 'exotic' ? build.exotic : null;
  const exoticDef = exotic ? exoticByHash.get(exotic.exoticHash) : undefined;
  if (exotic && !exoticDef) infeasible.push('The selected Exotic is not in the Armor 3.0 Exotic list.');
  const exoticSlot = exoticDef?.slot;
  const useOwned = mode !== 'perfect';
  const useNew = mode !== 'owned';

  const weights = STAT_IDS.map((s) => {
    const g = build.stats[s];
    if (g.min) return 40;
    return g.priority == null ? 0 : (7 - g.priority) ** 2;
  });
  const heur = (v: StatVec) => v.reduce((a, x, k) => a + x * weights[k], 0);

  const stages: { id: string; candidates: Candidate[] }[] = [];

  // ---------- fragments ----------
  const frag = fragmentStage(build, ctx, messages, !!opts.noPrune);
  stages.push({ id: 'fragments', candidates: frag });

  for (const slot of SLOT_IDS) {
    const out: Candidate[] = [];
    const isExoticSlot = slot === exoticSlot;
    const pinnedId = build.pinned[slot] ?? (isExoticSlot ? exotic?.pinnedItemId ?? undefined : undefined);
    const reserve = Math.max(0, build.reservedEnergy[slot] ?? 0);

    const pool = items.filter((it) => {
      if (it.classType !== cls || it.slot !== slot) return false;
      if (pinnedId) return it.id === pinnedId;
      if (isExoticSlot && opts.exoticRoll) return false;
      if (!isExoticSlot && opts.ownedLegendariesOnly && it.status !== 'owned') return false;
      if (isExoticSlot) return it.rarity === 'exotic' && it.exoticHash === exotic!.exoticHash && !(exotic!.excludedItemIds ?? []).includes(it.id)
        && (exotic!.requiredPerks ?? []).every((p) => (it.exoticPerks ?? []).includes(p));
      if (it.rarity === 'exotic') return false;
      if (it.setHash != null && excluded.has(it.setHash)) return false;
      return true;
    });
    if (pinnedId && !pool.length) infeasible.push(`The ${slot} locked into this build is no longer in your inventory.`);

    for (const it of pool) {
      const isHypo = it.status === 'hypothetical';
      if (isHypo && !useNew) continue;
      if (!isHypo && !useOwned && !pinnedId) continue;
      const tunings: TuningChoice[] = it.lockMods || !build.allowTuning
        ? [it.equippedTuning ?? { kind: 'none' }]
        : legalTunings(it);
      const lockedMod = it.lockMods ? it.equippedStatMod : null;
      const cap = itemEnergy(it);
      const free = it.lockMods ? 0 : cap - reserve;
      const mwPlanned = build.assumeMasterwork ? MW_MAX : it.masterworkLevel;
      for (const t of tunings) {
        const b = breakdown(it.baseStats, mwPlanned, t, lockedMod);
        const cur = breakdown(it.baseStats, it.masterworkLevel, t, lockedMod);
        out.push({
          stage: slot, stats: b.total, statsCurrentMw: cur.total,
          modClass: build.allowStatMods ? modClassOf(free) : 0, free: free - (lockedMod ? modCost(lockedMod) : 0),
          setHash: it.rarity === 'exotic' ? null : it.setHash,
          setKey: it.setHash != null && required.has(it.setHash) ? it.setHash : 0,
          isNew: isHypo ? 1 : 0, easy: isHypo && it.setHash != null && it.setHash === build.sets.focus ? 1 : 0,
          preferred: it.setHash != null && preferred.has(it.setHash) ? 1 : 0,
          kind: isHypo ? 'inventoryHypothetical' : 'owned', item: it, rarity: it.rarity, exoticHash: it.exoticHash,
          archetype: it.archetype, tertiary: it.tertiary, tuning: t, lockedMod, base: it.baseStats,
          mwPlanned, mwCurrent: it.masterworkLevel, tier: it.tier, equivalents: [], heuristic: 0,
        });
      }
    }

    // ---------- hypothetical new drops ----------
    const wantNew = useNew && !pinnedId && (isExoticSlot
      ? (mode === 'perfect' || !!exotic?.allowHypothetical || !!exotic?.exoticFirst || !!opts.exoticRoll)
      : !opts.ownedLegendariesOnly);
    if (wantNew) {
      {
        const rarity: Rarity = isExoticSlot ? 'exotic' : 'legendary';
        const setOptions: (number | null)[] = isExoticSlot ? [null] : [null];
        const focus = build.sets.focus ?? null;
        if (!isExoticSlot) for (const h of new Set([...required, ...preferred, ...(focus != null ? [focus] : [])])) if (!excluded.has(h) && setAvailable(h, cls, slot)) setOptions.push(h);
        const energy = 11;
        const free = energy - reserve;
        const mwPlanned = build.assumeMasterwork ? MW_MAX : 0;
        for (const a of ARCHETYPES) for (const tert of STAT_IDS) {
          if (tert === a.primary || tert === a.secondary) continue;
          if (isExoticSlot && opts.exoticRoll && (a.id !== opts.exoticRoll.archetype || tert !== opts.exoticRoll.tertiary)) continue;
          const base = tier5Base(a.id, tert);
          const tunings: TuningChoice[] = build.allowTuning
            ? legalTunings({ tier: 5, rarity: 'exotic', tunedStat: null, isCollectionsRoll: false })
            : [{ kind: 'none' }];
          for (const t of tunings) {
            const b = breakdown(base, mwPlanned, t, null);
            const cur = breakdown(base, 0, t, null);
            for (const sh of setOptions) {
              out.push({
                stage: slot, stats: b.total, statsCurrentMw: cur.total,
                modClass: build.allowStatMods ? modClassOf(free) : 0, free,
                setHash: sh, setKey: sh != null && required.has(sh) ? sh : 0, isNew: 1, easy: sh != null && sh === build.sets.focus ? 1 : 0,
                preferred: sh != null && preferred.has(sh) ? 1 : 0,
                kind: 'newDrop', rarity, exoticHash: isExoticSlot ? exotic!.exoticHash : null,
                archetype: a.id, tertiary: tert, tuning: t, lockedMod: null, base,
                mwPlanned, mwCurrent: 0, tier: 5, equivalents: [], heuristic: 0,
              });
            }
          }
        }
      }
    }
    if (!out.length) {
      const what = isExoticSlot ? `${exoticDef?.name ?? 'the selected Exotic'} (${slot})` : `${slot} (Legendary, ${cls})`;
      infeasible.push(mode === 'owned' || mode === 'perfect'
        ? `No usable armor for ${what}${mode === 'owned' ? ' in your inventory' : ''}.`
        : `No candidates for ${what}.`);
    }
    for (const c of out) c.heuristic = heur(c.stats);
    stages.push({ id: slot, candidates: opts.noPrune ? out : prune(out, ctx) });
  }
  return { stages, messages, infeasible };
}

function fragmentStage(build: Build, ctx: ObjCtx, messages: string[], noPrune = false): Candidate[] {
  const cls = build.classType;
  const fixed = build.subclass.fragments;
  const baseVec = fixed.reduce((v, h) => add(v, fragmentVec(h, cls)), zero());
  const mk = (frags: number[], v: StatVec): Candidate => ({
    stage: 'fragments', stats: v, statsCurrentMw: v, modClass: 0, free: 0, setHash: null, setKey: 0, isNew: 0, easy: 0, preferred: 0,
    kind: 'fragments', rarity: 'legendary', exoticHash: null, archetype: null, tertiary: null, tuning: { kind: 'none' },
    lockedMod: null, base: zero(), mwPlanned: 0, mwCurrent: 0, tier: 0, fragments: frags, equivalents: [], heuristic: 0,
  });
  if (build.subclass.fragmentMode !== 'optimize' || !build.subclass.element) return [mk([...fixed], baseVec)];
  const slots = fragmentSlotCount(build.subclass.aspects);
  const free = Math.max(0, slots - fixed.length);
  if (!build.subclass.aspects.length) messages.push('No aspects selected, so no free fragment slots can be optimized.');
  const el = build.subclass.element;
  const pool = (build.subclass.fragmentPool?.length ? build.subclass.fragmentPool : FRAGMENTS.filter((f) => f.element === el).map((f) => f.hash))
    .filter((h) => !fixed.includes(h))
    .filter((h) => fragmentVec(h, cls).some((x) => x !== 0));
  const out: Candidate[] = [];
  const rec = (start: number, chosen: number[], v: StatVec) => {
    out.push(mk([...fixed, ...chosen], v));
    if (chosen.length === free) return;
    for (let i = start; i < pool.length; i++) rec(i + 1, [...chosen, pool[i]], add(v, fragmentVec(pool[i], cls)));
  };
  rec(0, [], baseVec);
  return noPrune ? out : prune(out, ctx);
}

/** Remove candidates dominated within the same stage; keep identical ones as equivalents. */
export function prune(list: Candidate[], ctx: ObjCtx): Candidate[] {
  const sorted = list.slice().sort((a, b) =>
    a.isNew - b.isNew || b.heuristic - a.heuristic || b.preferred - a.preferred ||
    Number(!!b.item?.favorite) - Number(!!a.item?.favorite) || (a.item?.id ?? '').localeCompare(b.item?.id ?? '') ||
    tuningKey(a.tuning).localeCompare(tuningKey(b.tuning)));
  const kept: Candidate[] = [];
  outer: for (const c of sorted) {
    for (const k of kept) {
      const rel = relation(k, c, ctx);
      if (rel === 'equal') { if (c.item && c.item.id !== k.item?.id && !k.equivalents.some((e) => e.item?.id === c.item!.id)) k.equivalents.push(c); continue outer; }
      if (rel === 'dominates') continue outer;
    }
    for (let i = kept.length - 1; i >= 0; i--) if (relation(c, kept[i], ctx) === 'dominates') kept.splice(i, 1);
    kept.push(c);
  }
  return kept;
}

function relation(a: Candidate, b: Candidate, ctx: ObjCtx): 'dominates' | 'equal' | 'none' {
  if (a.setKey !== b.setKey) return 'none';
  if (a.modClass < b.modClass || a.isNew > b.isNew || a.preferred < b.preferred || (a.isNew && a.easy < b.easy)) return 'none';
  let strictly = a.modClass > b.modClass || a.isNew < b.isNew || a.preferred > b.preferred || (a.isNew === 1 && a.easy > b.easy);
  for (let k = 0; k < 6; k++) {
    if (!ctx.relevant[k]) continue;
    if (ctx.hasMax[k]) { if (a.stats[k] !== b.stats[k]) return 'none'; continue; }
    if (a.stats[k] < b.stats[k]) return 'none';
    if (a.stats[k] > b.stats[k]) strictly = true;
  }
  if (strictly) return 'dominates';
  // identical on everything that matters
  return a.kind === b.kind && a.setHash === b.setHash ? 'equal' : 'dominates';
}

export const setName = (h: number | null) => (h == null ? 'Any set' : setByHash.get(h)?.name ?? `Set ${h}`);
export { canTune };
