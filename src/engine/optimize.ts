// Orchestrates a full optimization run for one mode.
import { buildStages } from './candidates';
import { DATA_VERSIONS, exoticByHash, setByHash, statLabel } from './gameData';
import { compileObjective, ObjCtx } from './objective';
import { explain, toSolution } from './results';
import { search } from './solver';
import { farmTargets } from './farming';
import { ArmorItem, Build, OptimizeResult, OptimizerMode, Solution, STAT_IDS } from './types';

export interface OptimizeOptions {
  maxMs?: number;
  onProgress?: (p: { phase: string; nodes: number; leaves: number }) => void;
}

export const MODE_LABELS: Record<OptimizerMode, string> = {
  owned: 'Owned Armor',
  minFarm: 'Minimum Farming',
  priorityFirst: 'Priority-First',
  perfect: 'Perfect-Roll Planner',
};

function runOnce(build: Build, items: ArmorItem[], mode: OptimizerMode, topK: number, opts: OptimizeOptions, phase: string) {
  const ctx = compileObjective(build, mode);
  const plan = buildStages(build, items, mode, ctx);
  if (plan.infeasible.length) return { ctx, plan, sr: null, sols: [] as Solution[], rejected: [] as string[] };
  const sr = search(plan, build, ctx, mode, {
    topK, maxMs: opts.maxMs ?? 45_000, maxNewPieces: build.maxNewPieces,
    onProgress: (p) => opts.onProgress?.({ phase, nodes: p.nodes, leaves: p.leaves }),
  });
  const sols: Solution[] = [];
  const rejected: string[] = [];
  sr.solutions.forEach((raw, i) => {
    const s = toSolution(raw, plan, build, ctx, i + 1, items);
    if (s.validation.ok) sols.push(s);
    else rejected.push(`Rejected a candidate build that failed validation: ${s.validation.problems.join('; ')}`);
  });
  sols.forEach((s, i) => { s.rank = i + 1; });
  return { ctx, plan, sr, sols, rejected };
}

export function optimize(build: Build, items: ArmorItem[], mode: OptimizerMode, opts: OptimizeOptions = {}): OptimizeResult {
  const t0 = Date.now();
  const messages: string[] = [];
  const infeasibleReasons: string[] = [];
  const main = runOnce(build, items, mode, mode === 'owned' ? 5 : 1, opts, MODE_LABELS[mode]);
  messages.push(...main.plan.messages, ...main.rejected);
  infeasibleReasons.push(...main.plan.infeasible);

  let baseline: Solution | null = null;
  if (mode !== 'owned' && !main.plan.infeasible.length) {
    const b = runOnce(build, items, 'owned', 1, { ...opts, maxMs: Math.min(opts.maxMs ?? 45_000, 15_000) }, 'Baseline (owned armor)');
    baseline = b.sols[0] ?? null;
    if (!baseline && !b.plan.infeasible.length) messages.push('Your current armor cannot form a complete build for these requirements.');
  }

  const best = main.sols[0];
  if (best) {
    for (const s of main.sols) s.explanation = explain(s, mode === 'owned' ? null : baseline, build, main.ctx, items);
    if (!best.feasible) infeasibleReasons.push(...diagnose(best, build, main.ctx));
    if (mode === 'minFarm' && !best.satisfiesAll && best.feasible) {
      messages.push('Your targets cannot all be reached, even with new drops. Showing the closest result; Priority-First explains the best trade-off.');
    }
    if (mode === 'priorityFirst') {
      const mf = runOnce(build, items, 'minFarm', 1, { ...opts, maxMs: 15_000 }, 'Comparison (minimum farming)');
      const m = mf.sols[0];
      if (m && m.satisfiesAll) {
        if (m.newPieceCount < best.newPieceCount) messages.push(`Minimum Farming meets every target with ${m.newPieceCount} new piece${m.newPieceCount === 1 ? '' : 's'}; Priority-First uses ${best.newPieceCount} to push your priorities further: ${gainText(best, m)}.`);
        else messages.push(`Minimum Farming and Priority-First agree: ${best.newPieceCount} new piece${best.newPieceCount === 1 ? '' : 's'}.`);
      } else if (m) messages.push(`Minimum Farming cannot meet every target, so Priority-First shows the best stats reachable for your priority order.`);
    }
  } else if (!infeasibleReasons.length && main.sr) {
    infeasibleReasons.push(main.sr.complete ? 'No legal build satisfies the armor set requirements, locked pieces and new-piece limit together.' : 'The search hit its time limit before finding any build.');
  }
  if (main.sr && !main.sr.complete) messages.push('The search reached its time limit. Results are the best found so far and are not proven optimal; try locking pieces or narrowing sets.');

  const ft = best && mode !== 'owned' ? farmTargets(best, build, main.ctx, items) : [];
  const exFirst = build.exotic.kind === 'exotic' && build.exotic.exoticFirst ? exoticByHash.get(build.exotic.exoticHash) : undefined;
  if (exFirst && best && (mode === 'minFarm' || mode === 'priorityFirst')) {
    ft.sort((a, b) => Number(b.rarity === 'exotic') - Number(a.rarity === 'exotic'));
    const newEx = best.pieces.some((p) => p.rarity === 'exotic' && p.kind !== 'owned');
    const legs = best.pieces.filter((p) => p.rarity === 'legendary' && p.kind !== 'owned').length;
    messages.push(newEx
      ? `Exotic first: farm a new ${exFirst.name} roll first (Exotics can be focused).${legs ? ` ${legs} Legendary drop${legs === 1 ? ' is' : 's are'} still needed after that.` : ' No Legendary drops are needed after that.'}`
      : `Exotic first: a new ${exFirst.name} roll wouldn't save any Legendary drops here, so this plan keeps your copy.`);
  }
  return {
    mode, buildId: build.id, solutions: main.sols, farmTargets: ft, baseline, messages, infeasibleReasons,
    stats: {
      nodes: main.sr?.nodes ?? 0, leaves: main.sr?.leaves ?? 0, ms: Date.now() - t0, complete: main.sr?.complete ?? true,
      candidatesPerSlot: Object.fromEntries(main.plan.stages.map((s) => [s.id, s.candidates.length])),
    },
    dataVersions: DATA_VERSIONS,
    createdAt: Date.now(),
  };
}

function gainText(a: Solution, b: Solution) {
  const d = STAT_IDS.map((s, k) => ({ s, d: a.statLines[k].value - b.statLines[k].value })).filter((x) => x.d !== 0);
  return d.length ? d.map((x) => `${x.d > 0 ? '+' : ''}${x.d} ${statLabel(x.s)}`).join(', ') : 'the same stat totals';
}

function diagnose(best: Solution, build: Build, ctx: ObjCtx): string[] {
  const out: string[] = [];
  for (const l of best.statLines) {
    const g = build.stats[l.stat];
    if (g.min && l.value < g.min) out.push(`${statLabel(l.stat)} must be at least ${g.min}, but the best legal build reaches ${l.value}.`);
    if (g.max != null && g.max < 200 && l.raw > g.max) out.push(`${statLabel(l.stat)} must stay at or below ${g.max}, but every legal build has at least ${l.raw}.`);
  }
  if (build.exotic.kind === 'exotic') out.push(`Exotic: ${exoticByHash.get(build.exotic.exoticHash)?.name}.`);
  for (const r of build.sets.requirements) out.push(`Required: ${r.pieces}-piece ${setByHash.get(r.setHash)?.name}.`);
  void ctx;
  return out;
}
