// Converts raw search output into user-facing solutions, and independently re-validates them.
import { Candidate, setName, StagePlan } from './candidates';
import {
  energyCapacity, exoticByHash, fragmentSlotCount, fragmentVec, MAJOR, MINOR, MW_MAX, setAvailable, setByHash, slotLabel, statLabel, STAT_MAX,
} from './gameData';
import { assemble, clampStat, ObjCtx, scoreTotals, unitsToMods } from './objective';
import { RawSolution } from './solver';
import {
  add, breakdown, isTuningLegal, legalTunings, modCost, tier5Base, tuningKey, zero,
} from './stats';
import {
  ArmorItem, Build, SlotId, SLOT_IDS, Solution, SolutionPiece, StatLine, StatModChoice, StatVec, STAT_IDS,
} from './types';

export function toSolution(raw: RawSolution, plan: StagePlan, build: Build, ctx: ObjCtx, rank: number, items: ArmorItem[]): Solution {
  const fragCand = raw.choice[0];
  const armor = raw.choice.slice(1);
  const mods = unitsToMods(raw.units, raw.P3, raw.P1);
  // assign mods to pieces: +10s to the pieces with the most free energy, then +5s.
  const assigned = new Map<Candidate, StatModChoice>();
  const byFree = armor.filter((c) => c.modClass > 0).sort((a, b) => b.free - a.free || SLOT_IDS.indexOf(a.stage as SlotId) - SLOT_IDS.indexOf(b.stage as SlotId));
  for (const m of mods.filter((x) => x.size === 'major')) {
    const c = byFree.find((x) => !assigned.has(x) && x.modClass === 3);
    if (!c) throw new Error('Mod assignment failed (major)');
    assigned.set(c, m);
  }
  for (const m of mods.filter((x) => x.size === 'minor')) {
    const c = byFree.slice().reverse().find((x) => !assigned.has(x) && x.modClass >= 1);
    if (!c) throw new Error('Mod assignment failed (minor)');
    assigned.set(c, m);
  }

  // which required sets are satisfied without a given new drop's set label?
  const req = build.sets.requirements;
  const counts = new Map<number, number>();
  for (const c of armor) if (c.setHash != null) counts.set(c.setHash, (counts.get(c.setHash) ?? 0) + 1);

  const pieces: SolutionPiece[] = SLOT_IDS.map((slot) => {
    const c = armor.find((x) => x.stage === slot)!;
    const mod = c.lockedMod ?? assigned.get(c) ?? null;
    const bd = breakdown(c.base, c.mwPlanned, c.tuning, mod);
    const cur = breakdown(c.base, c.mwCurrent, c.tuning, mod).total;
    let anySet = c.kind === 'newDrop' && c.rarity === 'legendary' && c.setHash == null;
    let setHash = c.setHash;
    if (c.kind === 'newDrop' && setHash != null && !build.sets.preferred.includes(setHash)) {
      const r = req.find((x) => x.setHash === setHash);
      if (r && (counts.get(setHash) ?? 0) - 1 >= r.pieces) { anySet = true; setHash = null; }
    }
    const tunedStat = c.kind === 'newDrop' && c.rarity === 'legendary'
      ? (c.tuning.kind === 'transfer' ? c.tuning.plus : null)
      : c.item?.tunedStat ?? null;
    const exName = c.exoticHash != null ? exoticByHash.get(c.exoticHash)?.name : undefined;
    const name = c.item?.name ?? (c.rarity === 'exotic' ? `${exName}${build.exotic.kind === 'exotic' && build.exotic.requiredPerks?.length ? ` (${build.exotic.requiredPerks.join(' + ')})` : ''} (new roll)` : `${anySet ? 'Any set' : setName(setHash)} ${slotLabel(slot)} (new drop)`);
    return {
      slot, kind: c.kind as SolutionPiece['kind'], itemId: c.item?.id ?? null, name, rarity: c.rarity,
      setHash, anySet, exoticHash: c.exoticHash,
      exoticPerks: c.item?.exoticPerks ?? (c.kind === 'newDrop' && build.exotic.kind === 'exotic' && c.rarity === 'exotic' ? build.exotic.requiredPerks : undefined),
      tier: c.tier, archetype: c.archetype, tertiary: c.tertiary, tunedStat,
      roll: c.kind === 'newDrop' ? { archetype: c.archetype!, tertiary: c.tertiary!, tunedStat } : undefined,
      tuning: c.tuning, statMod: mod, masterworkLevelPlanned: c.mwPlanned, masterworkLevelCurrent: c.mwCurrent,
      breakdown: bd, totalCurrentMw: cur,
      energyCapacity: c.item ? energyCapacity(c.item.tier) : energyCapacity(5),
      energyReserved: build.reservedEnergy[slot] ?? 0,
      equivalentItemIds: c.equivalents.map((e) => e.item!.id).filter(Boolean),
    };
  });

  const fragmentStats = fragCand.stats;
  const totals = pieces.reduce((v, p) => add(v, p.breakdown.total), [...fragmentStats]);
  const totalsCurrentMw = pieces.reduce((v, p) => add(v, p.totalCurrentMw), [...fragmentStats]);
  const statLines: StatLine[] = STAT_IDS.map((s, k) => {
    const g = build.stats[s];
    const value = clampStat(totals[k]);
    return {
      stat: s, value, raw: totals[k], currentMw: clampStat(totalsCurrentMw[k]), target: g.target, priority: g.priority,
      diff: value - g.target, minOk: g.min ? value >= g.min : null, maxOk: g.max != null && g.max < STAT_MAX ? totals[k] <= g.max : null,
      capped: totals[k] >= STAT_MAX,
    };
  });
  const setTally = new Map<number, number>();
  for (const p of pieces) if (p.setHash != null && p.rarity === 'legendary') setTally.set(p.setHash, (setTally.get(p.setHash) ?? 0) + 1);
  const activeSetBonuses = [...setTally.entries()].map(([setHash, n]) => ({ setHash, pieces: n, twoPiece: n >= 2, fourPiece: n >= 4 }))
    .sort((a, b) => b.pieces - a.pieces);
  const score = scoreTotals(ctx, totals);
  const sol: Solution = {
    rank, pieces, fragments: fragCand.fragments ?? [], fragmentStats, totals, totalsCurrentMw, statLines, activeSetBonuses,
    newPieceCount: raw.newPieces, farmCost: raw.cost, objective: raw.objective, satisfiesAll: score.violation === 0 && score.unsat === 0,
    feasible: score.violation === 0, modEnergyUsed: mods.reduce((a, m) => a + modCost(m), 0), explanation: [],
    validation: { ok: true, problems: [] },
  };
  sol.validation = validateSolution(sol, build, ctx, items);
  return sol;
}

/**
 * Independent re-check of a proposed build, recomputed from the item records and game rules
 * (not from the optimizer's cached vectors). Any problem marks the solution invalid.
 */
export function validateSolution(sol: Solution, build: Build, ctx: ObjCtx, items: ArmorItem[]): { ok: boolean; problems: string[] } {
  const problems: string[] = [];
  const byId = new Map(items.map((i) => [i.id, i]));
  if (sol.pieces.length !== 5 || new Set(sol.pieces.map((p) => p.slot)).size !== 5) problems.push('Build must have exactly one piece per slot.');
  const exotics = sol.pieces.filter((p) => p.rarity === 'exotic');
  if (exotics.length > 1) problems.push('More than one Exotic.');
  if (build.exotic.kind === 'exotic') {
    const ex = exoticByHash.get(build.exotic.exoticHash);
    if (!exotics.length || exotics[0].exoticHash !== build.exotic.exoticHash || exotics[0].slot !== ex?.slot) problems.push('Selected Exotic is not equipped in its slot.');
  } else if (exotics.length) problems.push('Build was set to no Exotic.');
  let energyOk = true;
  let recomputed = [...sol.fragmentStats];
  // fragments
  const fragVec = sol.fragments.reduce((v, h) => add(v, fragmentVec(h, build.classType)), zero());
  if (fragVec.join() !== sol.fragmentStats.join()) problems.push('Fragment stat total mismatch.');
  if (build.subclass.fragmentMode === 'optimize' && build.subclass.aspects.length) {
    const slots = fragmentSlotCount(build.subclass.aspects);
    if (sol.fragments.length > slots) problems.push(`Uses ${sol.fragments.length} fragments but the aspects allow ${slots}.`);
  }
  for (const p of sol.pieces) {
    let base: StatVec;
    const label = slotLabel(p.slot);
    if (p.itemId) {
      const it = byId.get(p.itemId);
      if (!it) { problems.push(`${label}: item no longer exists.`); continue; }
      if (it.classType !== build.classType) problems.push(`${label}: wrong class.`);
      if (it.slot !== p.slot) problems.push(`${label}: item is not a ${label}.`);
      if (!isTuningLegal(it, p.tuning)) problems.push(`${label}: illegal tuning ${tuningKey(p.tuning)}.`);
      if (it.lockMods && (tuningKey(it.equippedTuning) !== tuningKey(p.tuning) || JSON.stringify(it.equippedStatMod) !== JSON.stringify(p.statMod))) problems.push(`${label}: locked mods were changed.`);
      if (build.pinned[p.slot] && build.pinned[p.slot] !== it.id) problems.push(`${label}: locked piece was replaced.`);
      if (it.rarity === 'legendary' && it.setHash != null && build.sets.excluded.includes(it.setHash)) problems.push(`${label}: uses an excluded set.`);
      base = it.baseStats;
      if (p.masterworkLevelPlanned !== (build.assumeMasterwork ? MW_MAX : it.masterworkLevel)) problems.push(`${label}: masterwork assumption mismatch.`);
    } else {
      if (!p.roll || !p.archetype || !p.tertiary) { problems.push(`${label}: new drop is missing roll details.`); continue; }
      base = tier5Base(p.archetype, p.tertiary);
      const legal = legalTunings({ tier: 5, rarity: p.rarity, tunedStat: p.rarity === 'legendary' ? (p.tunedStat ?? null) : null, isCollectionsRoll: false });
      if (!legal.some((t) => tuningKey(t) === tuningKey(p.tuning))) problems.push(`${label}: tuning ${tuningKey(p.tuning)} needs a matching tuned stat.`);
      if (p.setHash != null && !setAvailable(p.setHash, build.classType, p.slot)) problems.push(`${label}: ${setName(p.setHash)} has no ${label} for this class.`);
    }
    const bd = breakdown(base, p.masterworkLevelPlanned, p.tuning, p.statMod);
    if (bd.total.join() !== p.breakdown.total.join()) problems.push(`${label}: stat recomputation mismatch.`);
    const cap = p.energyCapacity - p.energyReserved;
    if (p.statMod && modCost(p.statMod) > cap) { energyOk = false; problems.push(`${label}: stat mod needs ${modCost(p.statMod)} energy, only ${cap} free.`); }
    if (p.statMod && !build.allowStatMods && !(p.itemId && byId.get(p.itemId)?.lockMods)) problems.push(`${label}: stat mods are disabled for this build.`);
    recomputed = add(recomputed, bd.total);
  }
  if (recomputed.join() !== sol.totals.join()) problems.push('Stat totals do not match an independent recomputation.');
  for (const r of build.sets.requirements) {
    const n = sol.pieces.filter((p) => p.setHash === r.setHash).length;
    const nAny = sol.pieces.filter((p) => p.anySet).length;
    if (n < r.pieces && n + nAny < r.pieces) problems.push(`${setName(r.setHash)} needs ${r.pieces} pieces, build has ${n}.`);
  }
  for (const b of sol.activeSetBonuses) {
    const n = sol.pieces.filter((p) => p.setHash === b.setHash && p.rarity === 'legendary').length;
    if (b.twoPiece && n < 2) problems.push(`${setName(b.setHash)} 2-piece claimed with ${n} pieces.`);
    if (b.fourPiece && n < 4) problems.push(`${setName(b.setHash)} 4-piece claimed with ${n} pieces.`);
  }
  const score = scoreTotals(ctx, recomputed);
  if (sol.feasible !== (score.violation === 0)) problems.push('Feasibility flag mismatch.');
  void energyOk; void MAJOR; void MINOR;
  return { ok: problems.length === 0, problems };
}

/** Plain-language tradeoffs versus a baseline build (e.g., your best owned-only build). */
export function explain(sol: Solution, baseline: Solution | null, build: Build, ctx: ObjCtx, items: ArmorItem[]): string[] {
  const out: string[] = [];
  const byId = new Map(items.map((i) => [i.id, i]));
  const fmt = (d: number[]) => {
    const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
    const ups = STAT_IDS.map((s, k) => ({ s, d: d[k] })).filter((x) => x.d > 0).map((x) => `${statLabel(x.s)} by ${x.d}`);
    const downs = STAT_IDS.map((s, k) => ({ s, d: d[k] })).filter((x) => x.d < 0).map((x) => `${statLabel(x.s)} by ${-x.d}`);
    const parts: string[] = [];
    if (ups.length) parts.push(`increases ${list(ups)}`);
    if (downs.length) parts.push(`${ups.length ? 'but ' : ''}reduces ${list(downs)}`);
    return parts.join(', ') || 'keeps the same armor stats';
  };
  if (baseline) {
    for (const p of sol.pieces) {
      const b = baseline.pieces.find((x) => x.slot === p.slot)!;
      const same = p.itemId && p.itemId === b.itemId;
      if (same) continue;
      const pre = p.breakdown.total.map((x, k) => x - (p.breakdown.mod[k]));
      const preB = b.breakdown.total.map((x, k) => x - (b.breakdown.mod[k]));
      const d = pre.map((x, k) => x - preB[k]);
      const what = p.kind === 'newDrop' ? `a new ${p.rarity === 'exotic' ? 'Exotic roll' : 'drop'}` : `“${p.name}”`;
      out.push(`Replacing your ${slotLabel(p.slot).toLowerCase()} (“${b.name}”) with ${what} ${fmt(d)} before stat mods.`);
    }
    const tot = sol.totals.map((x, k) => clampStat(x) - clampStat(baseline.totals[k]));
    if (tot.some((x) => x !== 0)) out.push(`Overall, compared with the best build from your current armor, this ${fmt(tot)}.`);
  }
  // priorities
  ctx.groups.forEach((g, gi) => {
    const lines = g.map((k) => sol.statLines[k]);
    const met = lines.filter((l) => l.value >= l.target);
    const pr = build.stats[STAT_IDS[g[0]]].priority;
    if (met.length === lines.length) out.push(`P${pr}: ${lines.map((l) => `${statLabel(l.stat)} ${l.value}`).join(', ')} — ${lines.length > 1 ? 'all reach their targets' : 'target reached'}.`);
    else out.push(`P${pr}: ${lines.map((l) => `${statLabel(l.stat)} ${l.value}/${l.target}`).join(', ')} — this is the best achievable without lowering a higher priority.`);
  });
  for (const l of sol.statLines) {
    if (l.minOk === false) out.push(`Hard minimum for ${statLabel(l.stat)} is not met (${l.value}).`);
    if (l.maxOk === false) out.push(`Hard maximum for ${statLabel(l.stat)} is exceeded (${l.raw}).`);
  }
  const mods = sol.pieces.filter((p) => p.statMod && !(p.itemId && byId.get(p.itemId)?.lockMods));
  if (mods.length) out.push(`Stat mods: ${mods.map((p) => `${p.statMod!.size === 'major' ? '+10' : '+5'} ${statLabel(p.statMod!.stat)} on ${slotLabel(p.slot).toLowerCase()}`).join(', ')} (${sol.modEnergyUsed} energy).`);
  const tuned = sol.pieces.filter((p) => p.tuning.kind !== 'none');
  if (tuned.length) out.push(`Tuning: ${tuned.map((p) => `${slotLabel(p.slot).toLowerCase()} ${p.tuning.kind === 'transfer' ? `+${statLabel(p.tuning.plus)} / −${statLabel(p.tuning.minus)}` : 'Balanced Tuning'}`).join(', ')}.`);
  if (sol.activeSetBonuses.some((b) => b.twoPiece)) out.push(`Active set bonuses: ${sol.activeSetBonuses.filter((b) => b.twoPiece).map((b) => `${setByHash.get(b.setHash)?.name} (${b.fourPiece ? '2 + 4' : '2'}-piece)`).join(', ')}.`);
  const unmw = sol.pieces.filter((p) => p.kind !== 'newDrop' && p.masterworkLevelCurrent < p.masterworkLevelPlanned);
  if (unmw.length) out.push(`Masterwork needed: ${unmw.map((p) => `${slotLabel(p.slot).toLowerCase()} (MW ${p.masterworkLevelCurrent} → ${p.masterworkLevelPlanned})`).join(', ')}. The faded bars show these gains.`);
  void assemble;
  return out;
}
