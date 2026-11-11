// Lexicographic objective, exact stat-mod allocation, and the relaxation bound used by the
// branch-and-bound search. Every value is an integer; lower objective vectors are better.
import { MAJOR, MINOR, STAT_MAX } from './gameData';
import { Build, OptimizerMode, StatId, StatModChoice, StatVec, STAT_IDS } from './types';

const SCALE = 1_000_000;
const UNIT = MINOR.value; // 5 points: the stat-mod granularity (major = 2 units)
if (MAJOR.value !== 2 * UNIT) throw new Error('Mod solver assumes a major mod is exactly two minor mods');

export const clampStat = (x: number) => (x < 0 ? 0 : x > STAT_MAX ? STAT_MAX : x);
export const norm = (shortfall: number, goal: number) => (goal <= 0 ? 0 : Math.floor((shortfall * SCALE) / goal));

export interface ObjCtx {
  mode: OptimizerMode;
  groups: number[][];
  goal: number[];
  /** Threshold that counts as 'target met' (the target itself, even for maximize stats). */
  satGoal: number[];
  rated: boolean[];
  min: (number | null)[];
  max: (number | null)[];
  /** Stats whose value can matter to the objective (used for dominance projection). */
  relevant: boolean[];
  hasMax: boolean[];
  componentLabels: string[];
}

export function compileObjective(build: Build, mode: OptimizerMode): ObjCtx {
  const goal: number[] = [], satGoal: number[] = [], rated: boolean[] = [], min: (number | null)[] = [], max: (number | null)[] = [];
  const byPriority = new Map<number, number[]>();
  STAT_IDS.forEach((s: StatId, i) => {
    const g = build.stats[s];
    const isRated = g.priority != null;
    rated.push(isRated);
    goal.push(isRated ? (g.maximize ? STAT_MAX : clampStat(g.target)) : 0);
    satGoal.push(isRated ? clampStat(g.target) : 0);
    min.push(g.min != null && g.min > 0 ? g.min : null);
    max.push(g.max != null && g.max < STAT_MAX ? g.max : null);
    if (isRated) {
      const p = g.priority as number;
      if (!byPriority.has(p)) byPriority.set(p, []);
      byPriority.get(p)!.push(i);
    }
  });
  const groups = [...byPriority.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
  const relevant = STAT_IDS.map((_, i) => rated[i] || min[i] != null || max[i] != null);
  const hasMax = max.map((m) => m != null);
  const ctx: ObjCtx = { mode, groups, goal, satGoal, rated, min, max, relevant, hasMax, componentLabels: [] };
  ctx.componentLabels = assemble(ctx, { violation: 0, unsat: 0, groups: groups.flatMap(() => [0, 0]), waste: 0, modEnergy: 0 }, 0, 0)
    .map((_, i) => labelFor(ctx, i));
  return ctx;
}

export interface ModPart {
  violation: number;
  unsat: number;
  /** [max_g1, sum_g1, max_g2, sum_g2, ...] normalized shortfalls (SCALE = 100%). */
  groups: number[];
  waste: number;
  modEnergy: number;
}

/** Arrange the parts in the mode's lexicographic order. */
export function assemble(ctx: ObjCtx, p: ModPart, newPieces: number, preferred: number): number[] {
  switch (ctx.mode) {
    case 'minFarm':
      return [p.violation, p.unsat, newPieces, ...p.groups, -preferred, p.waste, p.modEnergy];
    case 'priorityFirst':
      return [p.violation, ...p.groups, newPieces, -preferred, p.waste, p.modEnergy];
    default:
      return [p.violation, ...p.groups, -preferred, p.waste, p.modEnergy, newPieces];
  }
}

function labelFor(ctx: ObjCtx, i: number): string {
  const g = ctx.groups.flatMap((_, k) => [`P-group ${k + 1} worst shortfall`, `P-group ${k + 1} total shortfall`]);
  const order = ctx.mode === 'minFarm'
    ? ['hard limits', 'targets unmet', 'new pieces', ...g, 'preferred sets', 'wasted points', 'mod energy']
    : ctx.mode === 'priorityFirst'
      ? ['hard limits', ...g, 'new pieces', 'preferred sets', 'wasted points', 'mod energy']
      : ['hard limits', ...g, 'preferred sets', 'wasted points', 'mod energy', 'new pieces'];
  return order[i];
}

/** Length of the objective prefix that describes the build's outcome (excludes pure tie-breakers). */
export function outcomeLength(ctx: ObjCtx): number {
  const g = ctx.groups.length * 2;
  return ctx.mode === 'minFarm' ? 3 + g : ctx.mode === 'priorityFirst' ? 2 + g : 1 + g;
}

export function lexCompare(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
}

/** Score a final stat vector exactly (no mods added). */
export function scoreTotals(ctx: ObjCtx, totals: StatVec): ModPart {
  let violation = 0, waste = 0, unsat = 0;
  for (let k = 0; k < 6; k++) {
    const e = clampStat(totals[k]);
    if (ctx.min[k] != null && e < (ctx.min[k] as number)) violation += (ctx.min[k] as number) - e;
    if (ctx.max[k] != null && totals[k] > (ctx.max[k] as number)) violation += totals[k] - (ctx.max[k] as number);
    if (totals[k] > STAT_MAX) waste += totals[k] - STAT_MAX;
    if (ctx.rated[k] && e < ctx.satGoal[k]) unsat = 1;
  }
  const groups: number[] = [];
  for (const g of ctx.groups) {
    let mx = 0, sm = 0;
    for (const k of g) {
      const s = Math.max(0, ctx.goal[k] - clampStat(totals[k]));
      const n = norm(s, ctx.goal[k]);
      if (n > mx) mx = n;
      sm += n;
    }
    groups.push(mx, sm);
  }
  return { violation, unsat, groups, waste, modEnergy: 0 };
}

// ---------------------------------------------------------------------------
// Exact stat-mod allocation.
// A build has P3 pieces with >=3 free energy (can hold a +10) and P1 pieces with 1-2 free energy
// (can hold a +5). Each piece holds at most one stat mod. With u_k five-point units on stat k,
// U = sum u_k and pairs = sum floor(u_k/2), the allocation is feasible iff
//   U - min(P3, pairs) <= P3 + P1,
// and the minimum energy is U + max(0, U - (P3 + P1)) (use +5s where slots allow).
// A dynamic program over (U, pairs) with Pareto-pruned partial objectives finds the exact
// lexicographic optimum.
// ---------------------------------------------------------------------------

interface Partial {
  v: number; // min/max violation so far
  prefix: number[]; // completed groups [max,sum,...]
  curMax: number;
  curSum: number;
  waste: number;
  unsatAny: number;
  units: number[];
}

export interface ModSolution { part: ModPart; units: number[] }

const memo = new Map<string, ModSolution>();
export const clearModMemo = () => memo.clear();

export function solveMods(ctx: ObjCtx, totals: StatVec, P3: number, P1: number): ModSolution {
  const key = `${totals.join(',')}|${P3}|${P1}`;
  const hit = memo.get(key);
  if (hit) return hit;
  const res = solveModsUncached(ctx, totals, P3, P1);
  if (memo.size > 400_000) memo.clear();
  memo.set(key, res);
  return res;
}

function statOrder(ctx: ObjCtx): { k: number; group: number }[] {
  const order: { k: number; group: number }[] = [];
  ctx.groups.forEach((g, gi) => g.forEach((k) => order.push({ k, group: gi })));
  for (let k = 0; k < 6; k++) if (!ctx.rated[k]) order.push({ k, group: -1 });
  return order;
}

const orderCache = new WeakMap<ObjCtx, { k: number; group: number }[]>();

function solveModsUncached(ctx: ObjCtx, totals: StatVec, P3: number, P1: number): ModSolution {
  const maxUnits = 2 * P3 + P1;
  const unsatFirst = ctx.mode === 'minFarm';
  let order = orderCache.get(ctx);
  if (!order) { order = statOrder(ctx); orderCache.set(ctx, order); }

  // states: index = U * 6 + min(pairs,5)
  let states = new Map<number, Partial[]>();
  states.set(0, [{ v: 0, prefix: [], curMax: 0, curSum: 0, waste: 0, unsatAny: 0, units: [0, 0, 0, 0, 0, 0] }]);

  for (let oi = 0; oi < order.length; oi++) {
    const { k, group } = order[oi];
    const closesGroup = group >= 0 && (oi + 1 >= order.length || order[oi + 1].group !== group);
    const t = totals[k];
    const goal = ctx.goal[k];
    const mn = ctx.min[k], mx = ctx.max[k];
    const e0 = clampStat(t);
    const need = Math.max(mn != null ? mn - e0 : 0, ctx.rated[k] ? goal - e0 : 0, 0);
    let uMax = Math.min(maxUnits, Math.ceil(need / UNIT));
    if (mx != null) uMax = Math.min(uMax, Math.max(0, Math.floor((mx - t) / UNIT)));
    const next = new Map<number, Partial[]>();
    for (const [key, list] of states) {
      const U = Math.floor(key / 6), pairs = key % 6;
      for (let u = 0; u <= uMax && U + u <= maxUnits; u++) {
        const val = t + u * UNIT;
        const e = clampStat(val);
        let dv = 0;
        if (mn != null && e < mn) dv += mn - e;
        if (mx != null && val > mx) dv += val - mx;
        const wasteAdd = val > STAT_MAX ? val - STAT_MAX : 0;
        const nU = U + u, nPairs = Math.min(5, pairs + Math.floor(u / 2));
        const nKey = nU * 6 + nPairs;
        for (const p of list) {
          let curMax = p.curMax, curSum = p.curSum, prefix = p.prefix, unsatAny = p.unsatAny;
          if (group >= 0) {
            const s = Math.max(0, goal - e);
            if (e < ctx.satGoal[k]) unsatAny = 1;
            const n = norm(s, goal);
            if (n > curMax) curMax = n;
            curSum += n;
            if (closesGroup) { prefix = [...prefix, curMax, curSum]; curMax = 0; curSum = 0; }
          }
          const units = u === 0 ? p.units : p.units.slice();
          if (u) units[k] = u;
          insertPareto(next, nKey, { v: p.v + dv, prefix, curMax, curSum, waste: p.waste + wasteAdd, unsatAny, units }, unsatFirst);
        }
      }
    }
    states = next;
  }

  let best: ModSolution | null = null;
  let bestVec: number[] | null = null;
  for (const [key, list] of states) {
    const U = Math.floor(key / 6), pairs = key % 6;
    const J = Math.min(P3, pairs);
    if (U - J > P3 + P1) continue;
    const modEnergy = U + Math.max(0, U - (P3 + P1));
    for (const p of list) {
      const part: ModPart = { violation: p.v, unsat: p.unsatAny, groups: p.prefix, waste: p.waste, modEnergy };
      const vec = assemble(ctx, part, 0, 0);
      if (!bestVec || lexCompare(vec, bestVec) < 0) { bestVec = vec; best = { part, units: p.units }; }
    }
  }
  return best!;
}

/** Keep only non-dominated partials for a DP state. */
function insertPareto(map: Map<number, Partial[]>, key: number, cand: Partial, unsatFirst: boolean) {
  const list = map.get(key);
  if (!list) { map.set(key, [cand]); return; }
  for (let i = 0; i < list.length; i++) {
    const d = dominance(list[i], cand, unsatFirst);
    if (d <= 0) return; // existing dominates or equals
    if (d === 2) { list.splice(i, 1); i--; } // candidate dominates existing
  }
  list.push(cand);
}

/** -1/0: a dominates/equals b. 2: b dominates a. 1: incomparable. */
function dominance(a: Partial, b: Partial, unsatFirst: boolean): number {
  const c = cmpPrefixed(a, b, unsatFirst);
  if (c !== 0) {
    // violation and completed-prefix are decided lexicographically and fully determine order
    // only if the remaining structure is identical, which holds for the same DP state.
    return c < 0 ? -1 : 2;
  }
  const aBetter = a.curMax <= b.curMax && a.curSum <= b.curSum && a.waste <= b.waste && a.unsatAny <= b.unsatAny;
  const bBetter = b.curMax <= a.curMax && b.curSum <= a.curSum && b.waste <= a.waste && b.unsatAny <= a.unsatAny;
  if (aBetter) return 0;
  if (bBetter) return 2;
  return 1;
}

function cmpPrefixed(a: Partial, b: Partial, unsatFirst: boolean): number {
  // violation is additive across all stats -> smaller is always better for the same future.
  if (a.v !== b.v) return a.v < b.v ? -1 : 1;
  // 'targets unmet' is an OR over stats -> a 0 can only stay 0 or match the other's future.
  if (unsatFirst && a.unsatAny !== b.unsatAny) return a.unsatAny < b.unsatAny ? -1 : 1;
  for (let i = 0; i < a.prefix.length; i++) if (a.prefix[i] !== b.prefix[i]) return a.prefix[i] < b.prefix[i] ? -1 : 1;
  return 0;
}

/** Convert a units vector into concrete mods, using as few +10s as the slot count allows. */
export function unitsToMods(units: number[], P3: number, P1: number): StatModChoice[] {
  const U = units.reduce((a, b) => a + b, 0);
  let majors = Math.max(0, U - (P3 + P1));
  const rem = units.slice();
  const out: StatModChoice[] = [];
  const order = rem.map((u, k) => ({ u, k })).sort((a, b) => b.u - a.u || a.k - b.k);
  for (const { k } of order) while (majors > 0 && rem[k] >= 2) { out.push({ stat: STAT_IDS[k], size: 'major' }); rem[k] -= 2; majors--; }
  if (majors > 0) throw new Error('Infeasible mod allocation');
  for (let k = 0; k < 6; k++) for (; rem[k] > 0; rem[k]--) out.push({ stat: STAT_IDS[k], size: 'minor' });
  if (out.filter((m) => m.size === 'major').length > P3 || out.length > P3 + P1) throw new Error('Infeasible mod allocation');
  return out;
}

// ---------------------------------------------------------------------------
// Relaxation bound for branch-and-bound. Remaining slots are replaced by free points with
// per-stat caps and a total budget; mods are relaxed to point budget too. The result is
// lexicographically <= every real completion, so pruning on it never discards an optimum.
// ---------------------------------------------------------------------------
export interface RelaxInput {
  totals: StatVec; // chosen armor + fragments
  /** capMask[m] = max points the remaining armor can add to the stats in bitmask m (per-stage max, summed). */
  capMask: number[];
  lowPerStat: number[]; // min additional points per stat from remaining armor
  modSlots3: number; // optimistic count of pieces able to hold a +10
  modSlots1: number;
  newPiecesLB: number;
  preferredUB: number;
}

const ALL = 63;

export function relaxedBound(ctx: ObjCtx, r: RelaxInput): number[] {
  const modPts = r.modSlots3 * MAJOR.value + r.modSlots1 * MINOR.value;
  // capacity of any stat subset: remaining armor's best for that subset + all mod points
  const capOf = (m: number) => (m === 0 ? 0 : r.capMask[m] + modPts);
  const T = r.totals.slice();
  const given = [0, 0, 0, 0, 0, 0];
  const givenIn = (m: number) => { let s = 0; for (let k = 0; k < 6; k++) if (m & (1 << k)) s += given[k]; return s; };
  let priorMask = 0, usedPrior = 0;
  // effective capacity for subset m of the current group, given prior allocations
  const capEff = (m: number) => {
    const own = capOf(m) - givenIn(m);
    const withPrior = capOf(m | priorMask) - usedPrior - givenIn(m | priorMask);
    return Math.min(own, withPrior, capOf(ALL) - usedPrior - givenIn(ALL));
  };
  // hard max violations from forced minimum contributions
  let vMax = 0;
  for (let k = 0; k < 6; k++) if (ctx.max[k] != null) vMax += Math.max(0, T[k] + r.lowPerStat[k] - (ctx.max[k] as number));
  // hard minimums (forced for any zero-violation completion)
  let vMin = 0, unsat = 0;
  const needV = [0, 0, 0, 0, 0, 0];
  for (let k = 0; k < 6; k++) {
    const e = clampStat(T[k]);
    const mDef = ctx.min[k] != null ? Math.max(0, (ctx.min[k] as number) - e) : 0;
    const gDef = ctx.rated[k] ? Math.max(0, ctx.satGoal[k] - e) : 0;
    needV[k] = Math.max(mDef, gDef);
    if (mDef > 0) {
      const give = Math.max(0, Math.min(mDef, capOf(1 << k) - given[k], capOf(ALL) - givenIn(ALL)));
      vMin += mDef - give;
      given[k] += give; T[k] += give;
    }
  }
  const violation = vMin + vMax;
  const nGroups = ctx.groups.length;
  if (violation > 0) {
    const part: ModPart = { violation, unsat: 0, groups: new Array(nGroups * 2).fill(0), waste: 0, modEnergy: 0 };
    return assemble(ctx, part, r.newPiecesLB, r.preferredUB);
  }
  // 'targets unmet' lower bound: some subset cannot absorb its required points
  for (let m = 1; m <= ALL && !unsat; m++) {
    let need = 0;
    for (let k = 0; k < 6; k++) if (m & (1 << k)) need += needV[k];
    if (need > capOf(m)) unsat = 1;
  }
  const groups: number[] = [];
  for (const g of ctx.groups) {
    const gm = g.reduce((m, k) => m | (1 << k), 0);
    const d = g.map((k) => Math.max(0, ctx.goal[k] - clampStat(T[k])));
    const a = g.map((k) => Math.max(0, capEff(1 << k)));
    // subset capacities restricted to this group
    const subs: { m: number; idx: number[]; cap: number }[] = [];
    for (let sm = gm; sm > 0; sm = (sm - 1) & gm) {
      const idx: number[] = [];
      g.forEach((k, i) => { if (sm & (1 << k)) idx.push(i); });
      if (idx.length > 1) subs.push({ m: sm, idx, cap: capEff(sm) });
    }
    const feasible = (L: number) => {
      const x = new Array(g.length);
      for (let i = 0; i < g.length; i++) {
        const G = ctx.goal[g[i]];
        const sAllowed = G <= 0 ? d[i] : Math.floor(((L + 1) * G - 1) / SCALE);
        x[i] = Math.max(0, d[i] - sAllowed);
        if (x[i] > a[i]) return false;
      }
      for (const s of subs) { let t = 0; for (const i of s.idx) t += x[i]; if (t > s.cap) return false; }
      return true;
    };
    let lo = 0, hi = SCALE;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (feasible(mid)) hi = mid; else lo = mid + 1; }
    // upper bound on points this group can absorb
    let used = d.reduce((s, x, i) => s + Math.min(x, a[i]), 0);
    for (const s of subs) {
      let rest = 0;
      g.forEach((_, i) => { if (!s.idx.includes(i)) rest += Math.min(d[i], a[i]); });
      used = Math.min(used, Math.max(0, s.cap) + rest);
    }
    used = Math.max(0, Math.min(used, capEff(gm)));
    groups.push(lo, sumNormAfter(ctx, g, d, a, used));
    usedPrior += used;
    priorMask |= gm;
  }
  return assemble(ctx, { violation: 0, unsat, groups, waste: 0, modEnergy: 0 }, r.newPiecesLB, r.preferredUB);
}

/** Lower bound on the normalized sum of shortfalls after distributing `used` points optimally. */
function sumNormAfter(ctx: ObjCtx, g: number[], d: number[], a: number[], used: number): number {
  // Continuous relaxation: a point on stat i lowers the normalized sum by SCALE/G_i, so spend
  // points where G is smallest. Summed floors can be at most g.length below the real sum.
  const items = g.map((k, i) => ({ G: ctx.goal[k], d: d[i], a: a[i] })).sort((x, y) => x.G - y.G);
  let left = used;
  let real = 0;
  for (const it of items) {
    const give = Math.min(left, it.d, it.a);
    left -= give;
    if (it.G > 0) real += ((it.d - give) * SCALE) / it.G;
  }
  return Math.max(0, Math.floor(real) - g.length);
}

export function totalsAddUnits(totals: StatVec, units: number[]): StatVec {
  return totals.map((x, k) => x + units[k] * UNIT);
}
