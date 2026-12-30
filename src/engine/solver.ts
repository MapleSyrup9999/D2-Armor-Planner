// Deterministic branch-and-bound over the stages (fragments, then armor slots).
// At every node a relaxation bound (objective.ts) is compared lexicographically against the
// K-th best complete build found so far; any branch that cannot beat it is cut. Leaves are
// scored exactly, including the optimal stat-mod allocation.
import { Candidate, StagePlan } from './candidates';
import { assemble, clearModMemo, lexCompare, ObjCtx, relaxedBound, solveMods } from './objective';
import { Build, OptimizerMode } from './types';

export interface RawSolution {
  choice: Candidate[]; // index-aligned with plan.stages
  objective: number[];
  units: number[];
  P3: number;
  P1: number;
  newPieces: number;
  /** Farming cost (see farmCostOf). */
  cost: number;
}

/**
 * Farming cost of one candidate. Normally every new piece costs 1. Two options make some drops
 * count as easier, so plans use the fewest hard drops first:
 *  - Exotic first: a new Exotic roll costs 1 and a new Legendary 2 (Exotics can be focused).
 *    Exotic alone < 1 Legendary < Exotic + 1 Legendary < 2 Legendaries < ...
 *  - Easier set (sets.focus): a new piece from that set costs 2 and any other new Legendary 12
 *    (more than five easy drops plus an Exotic), so one hard drop always outweighs any number
 *    of easy ones. Without Exotic first, a new Exotic counts as hard.
 */
export function farmCostOf(c: Pick<Candidate, 'isNew' | 'rarity' | 'setHash'>, build: Build): number {
  if (!c.isNew) return 0;
  const exFirst = build.exotic.kind === 'exotic' && !!build.exotic.exoticFirst;
  const focus = build.sets.focus != null && !build.sets.excluded.includes(build.sets.focus) ? build.sets.focus : null;
  if (focus == null) return exFirst ? (c.rarity === 'exotic' ? 1 : 2) : 1;
  if (c.rarity === 'exotic') return exFirst ? 1 : 12;
  return c.setHash === focus ? 2 : 12;
}

export interface SearchOptions {
  topK: number;
  maxMs: number;
  maxNewPieces: number | null;
  onProgress?: (p: { nodes: number; leaves: number; best: number[] | null }) => void;
}

export interface SearchResult { solutions: RawSolution[]; nodes: number; leaves: number; complete: boolean; ms: number }

export function search(plan: StagePlan, build: Build, ctx: ObjCtx, mode: OptimizerMode, opts: SearchOptions): SearchResult {
  clearModMemo();
  const t0 = Date.now();
  // order: fragments first, then armor stages by ascending candidate count
  const frag = plan.stages[0];
  const armor = plan.stages.slice(1).slice().sort((a, b) => a.candidates.length - b.candidates.length);
  const stages = [frag, ...armor].map((s) => ({ ...s, candidates: s.candidates.slice().sort((a, b) => a.isNew - b.isNew || b.heuristic - a.heuristic) }));
  const n = stages.length;
  if (stages.some((s) => !s.candidates.length)) return { solutions: [], nodes: 0, leaves: 0, complete: true, ms: 0 };

  const req = build.sets.requirements;
  const reqIdx = new Map(req.map((r, i) => [r.setHash, i]));
  // suffix data for the bound
  const capS: number[][] = [], lowS: number[][] = [], m3S: number[] = [], m1S: number[] = [], prefS: number[] = [];
  const setAvailS: number[][] = []; // per stage suffix: count of stages that can provide each required set
  for (let i = n; i >= 0; i--) {
    if (i === n) { capS[i] = new Array(64).fill(0); lowS[i] = [0, 0, 0, 0, 0, 0]; m3S[i] = 0; m1S[i] = 0; prefS[i] = 0; setAvailS[i] = req.map(() => 0); continue; }
    const c = stages[i].candidates;
    const mn = [0, 1, 2, 3, 4, 5].map((k) => Math.min(...c.map((x) => x.stats[k])));
    const best = Math.max(...c.map((x) => x.modClass));
    const mm = new Array(64).fill(0);
    for (const x of c) {
      const pos = x.stats.map((v) => (v > 0 ? v : 0));
      for (let m = 1; m < 64; m++) {
        let t = 0;
        for (let k = 0; k < 6; k++) if (m & (1 << k)) t += pos[k];
        if (t > mm[m]) mm[m] = t;
      }
    }
    capS[i] = capS[i + 1].map((v, m) => v + mm[m]);
    lowS[i] = lowS[i + 1].map((v, k) => v + mn[k]);
    m3S[i] = m3S[i + 1] + (best === 3 ? 1 : 0);
    m1S[i] = m1S[i + 1] + (best === 1 ? 1 : 0);
    prefS[i] = prefS[i + 1] + (c.some((x) => x.preferred) ? 1 : 0);
    setAvailS[i] = req.map((r, j) => setAvailS[i + 1][j] + (c.some((x) => x.setKey === r.setHash) ? 1 : 0));
  }
  const armorStagesFrom = (i: number) => n - Math.max(i, 1);

  const best: RawSolution[] = [];
  const sigOf = (choice: Candidate[]) => choice.map((c) => (c.kind === 'newDrop' ? `N:${c.stage}` : c.kind === 'fragments' ? `F:${(c.fragments ?? []).join('.')}` : `I:${c.item?.id}`)).join('|');
  const sigs = new Map<string, number>();
  let nodes = 0, leaves = 0, aborted = false;
  const choice: Candidate[] = new Array(n);
  const totals = [0, 0, 0, 0, 0, 0];
  const setCounts = req.map(() => 0);
  let P3 = 0, P1 = 0, newPieces = 0, cost = 0, pref = 0;
  const costs = stages.map((s) => s.candidates.map((c) => farmCostOf(c, build)));
  const maxNew = mode === 'owned' ? 0 : opts.maxNewPieces;

  const worst = () => (best.length >= opts.topK ? best[best.length - 1].objective : null);
  // Interchangeable stages (identical candidate lists, e.g. new-drop-only slots in the
  // Perfect-Roll planner) only need one ordering: force non-decreasing candidate indices.
  const stageSig = stages.map((s) => s.candidates.map((c) => `${c.stats.join(',')}|${c.modClass}|${c.setKey}|${c.isNew}|${c.easy}|${c.preferred}|${c.kind}|${c.item?.id ?? ''}`).join(';'));
  const sameAsPrev = stages.map((_, i) => i > 1 && stageSig[i] === stageSig[i - 1]);
  const chosenIdx: number[] = new Array(n).fill(0);

  const offer = (sol: RawSolution) => {
    const sig = sigOf(sol.choice);
    const existing = sigs.get(sig);
    if (existing != null) {
      const idx = best.findIndex((b) => sigOf(b.choice) === sig);
      if (idx >= 0 && lexCompare(sol.objective, best[idx].objective) < 0) best.splice(idx, 1);
      else return;
    }
    let pos = best.findIndex((b) => lexCompare(sol.objective, b.objective) < 0);
    if (pos < 0) pos = best.length;
    best.splice(pos, 0, sol);
    sigs.clear();
    if (best.length > opts.topK) best.length = opts.topK;
    for (const b of best) sigs.set(sigOf(b.choice), 1);
  };

  const rec = (i: number) => {
    if (aborted) return;
    nodes++;
    if ((nodes & 4095) === 0) {
      if (Date.now() - t0 > opts.maxMs) { aborted = true; return; }
      opts.onProgress?.({ nodes, leaves, best: best[0]?.objective ?? null });
    }
    if (i === n) {
      // set requirements
      for (let j = 0; j < req.length; j++) if (setCounts[j] < req[j].pieces) return;
      leaves++;
      const ms = solveMods(ctx, totals, build.allowStatMods ? P3 : 0, build.allowStatMods ? P1 : 0);
      const objective = assemble(ctx, ms.part, cost, pref);
      const w = worst();
      if (w && lexCompare(objective, w) >= 0) return;
      offer({ choice: choice.slice(), objective, units: ms.units, P3, P1, newPieces, cost });
      return;
    }
    // set feasibility
    if (req.length) {
      let needTotal = 0;
      for (let j = 0; j < req.length; j++) {
        const need = Math.max(0, req[j].pieces - setCounts[j]);
        if (need > setAvailS[i][j]) return;
        needTotal += need;
      }
      if (needTotal > armorStagesFrom(i)) return;
    }
    const w = worst();
    if (w && i > 0) {
      const bound = relaxedBound(ctx, {
        totals, capMask: capS[i], lowPerStat: lowS[i],
        modSlots3: build.allowStatMods ? P3 + m3S[i] : 0, modSlots1: build.allowStatMods ? P1 + m1S[i] : 0,
        newPiecesLB: cost, preferredUB: pref + prefS[i],
      });
      if (lexCompare(bound, w) >= 0) return;
    }
    const list = stages[i].candidates;
    for (let ci = sameAsPrev[i] ? chosenIdx[i - 1] : 0; ci < list.length; ci++) {
      const c = list[ci];
      if (c.isNew && maxNew != null && newPieces + 1 > maxNew) continue;
      choice[i] = c;
      chosenIdx[i] = ci;
      for (let k = 0; k < 6; k++) totals[k] += c.stats[k];
      const sj = c.setKey ? reqIdx.get(c.setKey) : undefined;
      if (sj != null) setCounts[sj]++;
      if (c.modClass === 3) P3++; else if (c.modClass === 1) P1++;
      const cc = costs[i][ci];
      newPieces += c.isNew; cost += cc; pref += c.preferred;
      rec(i + 1);
      newPieces -= c.isNew; cost -= cc; pref -= c.preferred;
      if (c.modClass === 3) P3--; else if (c.modClass === 1) P1--;
      if (sj != null) setCounts[sj]--;
      for (let k = 0; k < 6; k++) totals[k] -= c.stats[k];
      if (aborted) return;
    }
  };
  rec(0);
  // map choices back to original stage order
  const order = stages.map((s) => plan.stages.findIndex((p) => p.id === s.id));
  for (const b of best) {
    const re: Candidate[] = new Array(n);
    b.choice.forEach((c, i) => { re[order[i]] = c; });
    b.choice = re;
  }
  return { solutions: best, nodes, leaves, complete: !aborted, ms: Date.now() - t0 };
}

export { assemble };
