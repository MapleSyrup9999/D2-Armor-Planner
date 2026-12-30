// "Build check": explains, before and after a search, why a build may be impossible or why some
// targets can't be reached. Everything here is an upper or lower bound computed from the same
// candidate lists the optimizer uses, so a reported problem is always real (never a guess).
import { buildStages } from './candidates';
import { classLabel, displayRank, exoticByHash, MAJOR, MINOR, setAvailable, setByHash, slotLabel, STAT_DISPLAY, STAT_MAX, statLabel } from './gameData';
import { compileObjective } from './objective';
import { ArmorItem, Build, OptimizerMode, SlotId, SLOT_IDS, StatId, STAT_IDS } from './types';

export type CheckLevel = 'impossible' | 'warning' | 'info';
export interface BuildCheck {
  level: CheckLevel;
  /** Which searches this affects. */
  modes: OptimizerMode[];
  title: string;
  detail: string;
  fix?: string;
}

interface Vec { v: number[]; mod: number }
export interface PlanBounds { ok: boolean; stages: { id: string; vecs: Vec[] }[]; missing: string[] }
export interface Bounds { owned: PlanBounds; farm: PlanBounds; perfect: PlanBounds }
type PlanKey = keyof Bounds;

export const ALL_MODES: OptimizerMode[] = ['owned', 'minFarm', 'priorityFirst', 'perfect'];
const PLAN_MODES: Record<PlanKey, OptimizerMode[]> = { owned: ['owned'], farm: ['minFarm', 'priorityFirst'], perfect: ['perfect'] };
const PLAN_MODE: Record<PlanKey, OptimizerMode> = { owned: 'owned', farm: 'minFarm', perfect: 'perfect' };
const PLANS: PlanKey[] = ['owned', 'farm', 'perfect'];

/** Cache key: everything the bounds depend on (not targets, priorities or hard mins). */
export function boundsKey(build: Build, items: ArmorItem[]): string {
  const b = {
    c: build.classType, e: build.exotic, s: build.sets, sc: build.subclass, p: build.pinned, r: build.reservedEnergy,
    mw: build.assumeMasterwork, m: build.allowStatMods, t: build.allowTuning,
  };
  const inv = items.filter((i) => i.classType === build.classType).map((i) => `${i.id}:${i.updatedAt}:${i.status}`).join(',');
  return JSON.stringify(b) + '|' + inv;
}

function planBounds(build: Build, items: ArmorItem[], mode: OptimizerMode): PlanBounds {
  const plan = buildStages(build, items, mode, compileObjective(build, mode), { noPrune: true });
  const modVal = (mc: number) => (mc === 3 ? MAJOR.value : mc === 1 ? MINOR.value : 0);
  // only distinct (stats, mod room) pairs matter for the bounds
  const dedupe = (cs: typeof plan.stages[number]['candidates']) => {
    const seen = new Map<string, Vec>();
    for (const c of cs) { const m = modVal(c.modClass); const k = `${c.stats.join(',')}|${m}`; if (!seen.has(k)) seen.set(k, { v: c.stats, mod: m }); }
    return [...seen.values()];
  };
  return {
    ok: !plan.infeasible.length && plan.stages.every((s) => s.candidates.length > 0),
    stages: plan.stages.map((s) => ({ id: s.id, vecs: dedupe(s.candidates) })),
    missing: plan.infeasible,
  };
}

export function computeBounds(build: Build, items: ArmorItem[]): Bounds {
  return { owned: planBounds(build, items, 'owned'), farm: planBounds(build, items, 'minFarm'), perfect: planBounds(build, items, 'perfect') };
}

/** Per stage and stat: best value (with stat mod) and lowest value (without). Cached per plan. */
const extremaCache = new WeakMap<PlanBounds, { id: string; hi: number[]; lo: number[] }[]>();
function extrema(p: PlanBounds) {
  const hit = extremaCache.get(p);
  if (hit) return hit;
  const out = p.stages.map((s) => {
    const hi = [-Infinity, -Infinity, -Infinity, -Infinity, -Infinity, -Infinity];
    const lo = [Infinity, Infinity, Infinity, Infinity, Infinity, Infinity];
    for (const x of s.vecs) for (let k = 0; k < 6; k++) { if (x.v[k] + x.mod > hi[k]) hi[k] = x.v[k] + x.mod; if (x.v[k] < lo[k]) lo[k] = x.v[k]; }
    return { id: s.id, hi, lo };
  });
  extremaCache.set(p, out);
  return out;
}
/** Highest value one stat can reach (each piece's best for that stat, plus its stat mod). */
export function statCeiling(p: PlanBounds, k: number): number | null {
  return p.ok ? extrema(p).reduce((a, s) => a + s.hi[k], 0) : null;
}
const slotBest = (p: PlanBounds, k: number) => extrema(p).map((s) => ({ id: s.id, best: s.hi[k] }));
/** Lowest value a stat can be held to (no stat mod, the lowest roll/tuning per slot). */
function statFloor(p: PlanBounds, k: number): number | null {
  return p.ok ? extrema(p).reduce((a, s) => a + s.lo[k], 0) : null;
}
/** Most points a group of stats can get at the same time, for every group (bit mask over the six stats). */
const budgetCache = new WeakMap<PlanBounds, number[]>();
function budgets(p: PlanBounds): number[] {
  const hit = budgetCache.get(p);
  if (hit) return hit;
  const total = new Array(64).fill(0);
  const sums = new Array(64).fill(0);
  for (const st of p.stages) {
    const best = new Array(64).fill(-Infinity);
    for (const x of st.vecs) {
      sums[0] = 0;
      for (let m = 1; m < 64; m++) { const low = m & -m; sums[m] = sums[m ^ low] + x.v[31 - Math.clz32(low)]; }
      const mod = st.id === 'fragments' ? 0 : x.mod;
      for (let m = 1; m < 64; m++) if (sums[m] + mod > best[m]) best[m] = sums[m] + mod;
    }
    for (let m = 1; m < 64; m++) total[m] += best[m];
  }
  budgetCache.set(p, total);
  return total;
}
const groupBudget = (p: PlanBounds, ks: number[]) => budgets(p)[ks.reduce((m, k) => m | (1 << k), 0)];

const stageName = (id: string) => (id === 'fragments' ? 'fragments' : slotLabel(id as SlotId));
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const clamp = (x: number) => Math.max(0, Math.min(STAT_MAX, x));
const modesOf = (keys: PlanKey[]) => keys.flatMap((k) => PLAN_MODES[k]);

/** Stat points your targets ask for, and the most those stats can hold together. */
export interface StatBudget {
  /** Stats with a target (ranked) or a hard min, in-game order. */
  stats: StatId[];
  /** Points asked for: each stat's target (ranked) or hard min, whichever is higher, capped at 200. */
  allocated: number;
  /** Most points those stats can hold together: your armor only / with new drops (null if no build exists). */
  owned: number | null;
  drops: number | null;
}

export function statBudget(build: Build, bounds: Bounds): StatBudget {
  const stats = STAT_DISPLAY.filter((s) => build.stats[s].priority != null || (build.stats[s].min ?? 0) > 0);
  const ks = stats.map((s) => STAT_IDS.indexOf(s));
  const allocated = stats.reduce((a, s) => {
    const g = build.stats[s];
    return a + clamp(Math.max(g.priority != null ? g.target : 0, g.min ?? 0));
  }, 0);
  const cap = (p: PlanBounds) => {
    if (!p.ok || !ks.length) return null;
    // a stat can't count past 200, so cap each stat's share too
    return Math.min(groupBudget(p, ks), ks.reduce((a, k) => a + Math.min(STAT_MAX, statCeiling(p, k) ?? 0), 0));
  };
  return { stats, allocated, owned: cap(bounds.owned), drops: cap(bounds.farm) };
}

export interface StatRow { stat: StatId; target: number | null; min: number | null; max: number | null; owned: number | null; drops: number | null }

export interface BuildReport { checks: BuildCheck[]; rows: StatRow[] }

export function checkBuild(build: Build, items: ArmorItem[], bounds: Bounds): BuildReport {
  const checks: BuildCheck[] = [];
  const cls = build.classType;
  const exotic = build.exotic.kind === 'exotic' ? build.exotic : null;
  const exDef = exotic ? exoticByHash.get(exotic.exoticHash) : undefined;
  const exSlot = exDef?.slot;
  const mine = items.filter((i) => i.classType === cls);

  // ---------- stats with no priority ----------
  if (!STAT_IDS.some((s) => build.stats[s].priority != null || build.stats[s].min)) {
    checks.push({ level: 'info', modes: ALL_MODES, title: 'No stats ranked', detail: 'Every search will run, but with nothing ranked it has nothing to aim for.', fix: 'Give at least one stat a priority (P1 is most important).' });
  }

  // ---------- conflicting limits on one stat ----------
  for (const s of STAT_DISPLAY) {
    const g = build.stats[s];
    const L = statLabel(s);
    if (g.min && g.min > STAT_MAX) checks.push({ level: 'impossible', modes: ALL_MODES, title: `${L} hard min is above ${STAT_MAX}`, detail: `Stats stop counting at ${STAT_MAX}, so a hard min of ${g.min} can never be met.`, fix: `Set the ${L} hard min to ${STAT_MAX} or less.` });
    if (g.min && g.max != null && g.min > g.max) checks.push({ level: 'impossible', modes: ALL_MODES, title: `${L}: hard min ${g.min} is above hard max ${g.max}`, detail: `No value of ${L} can be at least ${g.min} and at most ${g.max} at the same time.`, fix: 'Lower the hard min or raise the hard max.' });
    else if (g.priority != null && g.max != null && g.target > g.max) checks.push({ level: 'warning', modes: ALL_MODES, title: `${L} target ${g.target} is above its hard max ${g.max}`, detail: `The hard max wins, so ${L} stops at ${g.max} and this target always shows as missed.`, fix: `Lower the target to ${g.max}, or raise the hard max.` });
  }

  // ---------- Exotic ----------
  if (exotic && exDef) {
    const perks = exotic.requiredPerks ?? [];
    const copies = mine.filter((i) => i.exoticHash === exDef.hash);
    const usable = (st: 'owned' | 'any') => copies.filter((c) => (st === 'any' || c.status === 'owned') && !(exotic.excludedItemIds ?? []).includes(c.id) && perks.every((p) => (c.exoticPerks ?? []).includes(p)));
    if (!exotic.pinnedItemId && !usable('owned').length) {
      const why = !copies.length ? `You haven't recorded a copy of ${exDef.name}.`
        : perks.length && !copies.some((c) => perks.every((p) => (c.exoticPerks ?? []).includes(p))) ? `None of your ${copies.length} cop${copies.length === 1 ? 'y has' : 'ies have'} ${perks.join(' + ')}.`
        : copies.every((c) => c.status !== 'owned') ? `Your only ${exDef.name} is a wishlist roll, which Owned Armor ignores.`
        : `Every copy of ${exDef.name} you own is excluded.`;
      const farmOk = !!exotic.allowHypothetical || !!exotic.exoticFirst || usable('any').length > 0;
      checks.push({
        level: 'impossible', modes: farmOk ? ['owned'] : ['owned', 'minFarm', 'priorityFirst'],
        title: `No usable ${exDef.name}`,
        detail: `${why} ${farmOk ? 'Owned Armor needs a copy you own; the farming searches can plan a new roll.' : 'Owned Armor needs a copy you own, and Minimum Farming and Priority-First only plan a new Exotic roll when "Also plan around a better future roll" is on.'} Perfect-Roll can still plan around an ideal copy.`,
        fix: farmOk ? 'Add your copy in Inventory (or import from DIM), or use a farming search.' : 'Add your copy in Inventory, turn on "Also plan around a better future roll", remove the required perks, or use Perfect-Roll.',
      });
    }
  }

  // ---------- locked pieces ----------
  for (const sl of SLOT_IDS) {
    const id = build.pinned[sl] ?? (sl === exSlot ? exotic?.pinnedItemId ?? undefined : undefined);
    if (id && !mine.some((i) => i.id === id)) checks.push({ level: 'impossible', modes: ALL_MODES, title: `Locked ${slotLabel(sl)} is missing`, detail: `The piece locked into the ${slotLabel(sl)} slot isn't in your inventory any more (deleted, dismantled or re-imported).`, fix: `Set the ${slotLabel(sl)} back to "Optimizer chooses" in Rules for this build${sl === exSlot ? ', or pick another copy under Exotic' : ''}.` });
  }

  // ---------- armor set requirements ----------
  const reqs = build.sets.requirements;
  const excludedReq = reqs.filter((r) => build.sets.excluded.includes(r.setHash));
  for (const r of excludedReq) checks.push({ level: 'impossible', modes: ALL_MODES, title: `${setByHash.get(r.setHash)?.name} is both required and excluded`, detail: 'An excluded set can never count toward a required set bonus.', fix: 'Remove it from Excluded sets.' });
  if (reqs.length && !excludedReq.length) {
    const pinnedSet = (sl: SlotId) => { const id = build.pinned[sl]; const it = id ? mine.find((i) => i.id === id) : undefined; return it ? it.setHash ?? -1 : undefined; };
    const rulesOk = (sl: SlotId, h: number) => sl !== exSlot && setAvailable(h, cls, sl) && (pinnedSet(sl) === undefined || pinnedSet(sl) === h);
    const ownedOk = (sl: SlotId, h: number) => rulesOk(sl, h) && (pinnedSet(sl) === h || mine.some((i) => i.status === 'owned' && i.slot === sl && i.rarity === 'legendary' && i.setHash === h));
    const need = reqs.reduce((a, r) => a + r.pieces, 0);
    const names = reqs.map((r) => `${r.pieces}-piece ${setByHash.get(r.setHash)?.name}`);
    if (!setsFit(reqs, rulesOk)) {
      const free = SLOT_IDS.filter((sl) => sl !== exSlot);
      const parts = reqs.map((r) => {
        const s = setByHash.get(r.setHash)!;
        const slots = SLOT_IDS.filter((sl) => rulesOk(sl, r.setHash));
        return `${s.name} can fill ${slots.length ? list(slots.map(slotLabel)) : 'no slot'}${slots.length < r.pieces ? ` (needs ${r.pieces})` : ''}`;
      });
      const blockers = [exDef ? `${exDef.name} takes the ${slotLabel(exSlot!)}` : '', ...SLOT_IDS.filter((sl) => pinnedSet(sl) !== undefined).map((sl) => `your locked ${slotLabel(sl)} is ${pinnedSet(sl) === -1 ? 'not from a set' : setByHash.get(pinnedSet(sl)!)?.name}`)].filter(Boolean);
      checks.push({
        level: 'impossible', modes: ALL_MODES, title: 'Set requirements don\'t fit in five slots',
        detail: `${list(names)} need${reqs.length === 1 ? 's' : ''} ${need} slot${need === 1 ? '' : 's'}${need > free.length ? `, but only ${free.length} slots are left for Legendaries` : ''}. ${parts.join('; ')} for ${classLabel(cls)}${blockers.length ? `, because ${list(blockers)}` : ''}.`,
        fix: 'Choose a different set or set configuration, move the Exotic to another slot, or unlock a piece.',
      });
    } else if (!setsFit(reqs, ownedOk)) {
      const parts = reqs.map((r) => { const slots = SLOT_IDS.filter((sl) => ownedOk(sl, r.setHash)); return `${setByHash.get(r.setHash)?.name}: you own ${slots.length ? list(slots.map(slotLabel)) : 'no usable pieces'}`; });
      checks.push({
        level: 'impossible', modes: ['owned'], title: 'You don\'t own enough set pieces',
        detail: `Owned Armor can only use pieces you have. ${parts.join('; ')}, which isn't enough for ${list(names)}.`,
        fix: 'Run Minimum Farming to see which set pieces to farm.',
      });
    }
  }

  // ---------- energy reserved for other mods ----------
  if (build.allowStatMods) {
    const tight = SLOT_IDS.map((sl) => ({ sl, r: build.reservedEnergy[sl] ?? 0 })).filter((x) => x.r > 11 - MAJOR.cost);
    if (tight.length) checks.push({
      level: 'info', modes: ALL_MODES, title: 'Reserved energy limits stat mods',
      detail: `A Tier 5 piece has 11 energy; a +10 stat mod costs ${MAJOR.cost} and a +5 costs ${MINOR.cost}. ${tight.map((x) => `${slotLabel(x.sl)} reserves ${x.r}, leaving ${Math.max(0, 11 - x.r)} (${11 - x.r >= MINOR.cost ? 'only a +5 fits' : 'no stat mod fits'})`).join('; ')}.`,
      fix: 'Lower the reserved energy in Rules for this build if you can spare it.',
    });
  } else {
    checks.push({ level: 'info', modes: ALL_MODES, title: 'Stat mods are turned off', detail: 'Each piece could otherwise add +10 to a stat, up to +50 in total. The limits below already leave them out.', fix: 'Turn on "Let the optimizer choose stat mods" in Rules for this build.' });
  }

  // ---------- what each stat can reach ----------
  const rows: StatRow[] = STAT_IDS.map((s, k) => {
    const g = build.stats[s];
    return { stat: s, target: g.priority != null ? g.target : null, min: g.min || null, max: g.max ?? null, owned: statCeiling(bounds.owned, k), drops: statCeiling(bounds.farm, k) };
  });
  const ceilBy = (k: number) => Object.fromEntries(PLANS.map((p) => [p, statCeiling(bounds[p], k)])) as Record<PlanKey, number | null>;
  const failingSingles: Record<PlanKey, Set<number>> = { owned: new Set(), farm: new Set(), perfect: new Set() };

  STAT_DISPLAY.map((s) => [s, STAT_IDS.indexOf(s)] as const).forEach(([s, k]) => {
    const g = build.stats[s];
    const L = statLabel(s);
    const c = ceilBy(k);
    const reachText = (plans: PlanKey[]) => {
      // per-slot breakdown from the most generous search that still falls short
      const best = plans.filter((p) => c[p] != null).sort((a, b) => (c[b] ?? 0) - (c[a] ?? 0))[0];
      const parts = [c.owned != null ? `${clamp(c.owned)} with your armor` : '', c.farm != null ? `${clamp(c.farm)} with new drops` : ''].filter(Boolean);
      const sb = best ? slotBest(bounds[best], k).filter((x) => x.best !== 0).map((x) => `${stageName(x.id)} ${x.best > 0 ? '+' : ''}${x.best}`).join(', ') : '';
      const whose = best === 'owned' ? 'your best piece' : best === 'farm' ? 'the best owned piece or new drop' : 'a perfect roll';
      return `${L} tops out at ${parts.join(' and ')}.${sb ? ` Per slot, ${whose} gives at most: ${sb} (including tuning and a stat mod).` : ''}`;
    };
    if (g.min && g.min <= STAT_MAX && !(g.max != null && g.min > g.max)) {
      const fail = PLANS.filter((p) => c[p] != null && c[p]! < g.min!);
      fail.forEach((p) => failingSingles[p].add(k));
      if (fail.length) checks.push({
        level: 'impossible', modes: modesOf(fail),
        title: fail.length === 3 ? `No build can reach ${L} ${g.min}` : `${L} ${g.min} is out of reach for ${fail.length === 1 && fail[0] === 'owned' ? 'your armor' : 'some searches'}`,
        detail: reachText(fail),
        fix: fail.includes('farm') || fail.length === 3 ? `Lower the ${L} hard min to ${Math.max(...fail.map((p) => clamp(c[p]!)))} or less, or turn on stat mods / tuning if they're off.` : 'Run Minimum Farming: new drops can reach it.',
      });
    }
    if (g.max != null && g.max < STAT_MAX) {
      const floors = Object.fromEntries(PLANS.map((p) => [p, statFloor(bounds[p], k)])) as Record<PlanKey, number | null>;
      const fail = PLANS.filter((p) => floors[p] != null && floors[p]! > g.max!);
      if (fail.length) checks.push({
        level: 'impossible', modes: modesOf(fail), title: `${L} can't stay at or below ${g.max}`,
        detail: `Even picking the lowest ${L} roll in every slot (and tuning it down where possible), ${L} is at least ${Math.min(...fail.map((p) => floors[p]!))}. Fragments with a ${L} bonus count too.`,
        fix: `Raise or clear the ${L} hard max, or remove fragments that add ${L}.`,
      });
    }
    if (g.priority != null && g.target > 0) {
      const t = clamp(g.target);
      const fail = PLANS.filter((p) => c[p] != null && c[p]! < t);
      if (fail.length && !(g.min && g.min >= t)) checks.push({
        level: 'warning', modes: modesOf(fail), title: `${L} target ${t} can't be reached${fail.length === 1 && fail[0] === 'owned' ? ' with your armor' : ''}`,
        detail: `${reachText(fail)} The search still runs and gets as close as it can.`,
        fix: fail.includes('farm') ? `Lower the target to ${clamp(Math.max(...fail.map((p) => c[p]!)))} to make it reachable.` : 'Minimum Farming can reach it with new drops.',
      });
    }
  });

  // ---------- several stats at once (the usual reason a build is "illegal") ----------
  const groupCheck = (level: CheckLevel, req: (k: number) => number | null, what: string) => {
    const ks = STAT_IDS.map((_, k) => k).filter((k) => (req(k) ?? 0) > 0).sort((a, b) => displayRank(STAT_IDS[a]) - displayRank(STAT_IDS[b]));
    if (ks.length < 2) return;
    const results = PLANS.map((p) => {
      if (!bounds[p].ok) return null;
      let worst: { mask: number[]; need: number; have: number } | null = null;
      for (let m = 1; m < 1 << ks.length; m++) {
        const mask = ks.filter((_, i) => m & (1 << i));
        if (mask.length < 2 || mask.some((k) => failingSingles[p].has(k) || (level === 'warning' && (statCeiling(bounds[p], k) ?? 0) < clamp(req(k)!)))) continue;
        const need = mask.reduce((a, k) => a + clamp(req(k)!), 0);
        const have = groupBudget(bounds[p], mask);
        if (need > have && (!worst || need - have > worst.need - worst.have)) worst = { mask, need, have };
      }
      return worst ? { p, ...worst } : null;
    }).filter(Boolean) as { p: PlanKey; mask: number[]; need: number; have: number }[];
    if (!results.length) return;
    // merge plans that hit the same limit
    const merged: { plans: PlanKey[]; mask: number[]; need: number; have: number }[] = [];
    for (const r of results.sort((a, b) => b.have - a.have)) {
      const m = merged.find((x) => x.need === r.need && x.have === r.have && x.mask.join() === r.mask.join());
      if (m) m.plans.push(r.p); else merged.push({ plans: [r.p], mask: r.mask, need: r.need, have: r.have });
    }
    const okPlans = PLANS.filter((p) => bounds[p].ok);
    const allFail = results.length === okPlans.length;
    const shown = allFail ? [{ ...merged[0], plans: okPlans }] : merged;
    for (const r of shown) {
      const names = r.mask.map((k) => `${statLabel(STAT_IDS[k])} ${clamp(req(k)!)}`);
      const every = okPlans.every((p) => r.plans.includes(p));
      const NAME: Record<PlanKey, string> = { owned: 'your armor', farm: 'your armor plus new drops', perfect: 'perfect rolls' };
      const scope = every ? 'any legal build' : list(r.plans.map((p) => NAME[p]));
      checks.push({
        level, modes: every ? ALL_MODES : modesOf(r.plans),
        title: `${list(r.mask.map((k) => statLabel(STAT_IDS[k])))} can't all hit their ${what}${every ? '' : ` with ${scope}`}`,
        detail: `${list(names)} add up to ${r.need}, but ${scope} can put at most ${r.have} points into those ${r.mask.length} stats together. Each stat can reach its number on its own; the problem is doing it at the same time. A Tier 5 piece splits its 75 base points 30 / 25 / 20 across three stats, and masterwork only adds to its other three, so a piece can give about ${r.mask.length >= 3 ? 90 : 70} points at most to ${r.mask.length >= 3 ? 'three' : 'two'} stats (with tuning and a +10 mod).${level === 'warning' ? ' The search still runs and shows the best trade-off for your priority order.' : ''}`,
        fix: `Lower these by about ${r.need - r.have} points in total${level === 'warning' ? ', or unrate one of them' : ''}.`,
      });
    }
  };
  groupCheck('impossible', (k) => build.stats[STAT_IDS[k]].min || null, 'hard mins');
  groupCheck('warning', (k) => (build.stats[STAT_IDS[k]].priority != null ? build.stats[STAT_IDS[k]].target : null), 'targets');

  const order: Record<CheckLevel, number> = { impossible: 0, warning: 1, info: 2 };
  checks.sort((a, b) => order[a.level] - order[b.level]);
  return { checks, rows };
}

/** Can the required set pieces be placed in distinct slots? (Five slots: brute force.) */
function setsFit(reqs: { setHash: number; pieces: number }[], ok: (sl: SlotId, h: number) => boolean): boolean {
  const n = reqs.length;
  const rec = (i: number, counts: number[]): boolean => {
    if (i === SLOT_IDS.length) return counts.every((c, j) => c >= reqs[j].pieces);
    if (rec(i + 1, counts)) return true;
    for (let j = 0; j < n; j++) {
      if (counts[j] >= reqs[j].pieces || !ok(SLOT_IDS[i], reqs[j].setHash)) continue;
      counts[j]++;
      if (rec(i + 1, counts)) { counts[j]--; return true; }
      counts[j]--;
    }
    return false;
  };
  return rec(0, reqs.map(() => 0));
}

export const checksFor = (r: BuildReport, mode: OptimizerMode) => r.checks.filter((c) => c.modes.includes(mode));
export { PLAN_MODE };

// Small cache so several panels on one page share one computation.
const cache: { key: string; bounds: Bounds }[] = [];
export function cachedBounds(build: Build, items: ArmorItem[]): Bounds {
  const key = boundsKey(build, items);
  const hit = cache.find((c) => c.key === key);
  if (hit) return hit.bounds;
  const bounds = computeBounds(build, items);
  cache.unshift({ key, bounds });
  cache.length = Math.min(cache.length, 4);
  return bounds;
}
