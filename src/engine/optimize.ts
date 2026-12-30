// Orchestrates a full optimization run for one mode.
import { buildStages, StageOptions } from './candidates';
import { archetypeById, DATA_VERSIONS, exoticByHash, setByHash, statLabel } from './gameData';
import { compileObjective, ObjCtx } from './objective';
import { explain, toSolution } from './results';
import { search } from './solver';
import { farmTargets } from './farming';
import { ArmorItem, Build, ExoticStep, OptimizeResult, OptimizerMode, Solution, STAT_IDS } from './types';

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

function runOnce(build: Build, items: ArmorItem[], mode: OptimizerMode, topK: number, opts: OptimizeOptions, phase: string, stageOpts: StageOptions = {}) {
  const ctx = compileObjective(build, mode);
  const plan = buildStages(build, items, mode, ctx, stageOpts);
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

  // Exotic first: one search over the Exotic and the Legendaries together, where a new Exotic
  // roll costs less than a Legendary drop (see farmCostOf). The plan is then shown in two steps.
  const ex = build.exotic.kind === 'exotic' && build.exotic.exoticFirst && !build.exotic.pinnedItemId && (mode === 'minFarm' || mode === 'priorityFirst') ? build.exotic : null;
  const exName = ex ? exoticByHash.get(ex.exoticHash)?.name ?? 'Exotic' : '';
  let exoticStep: ExoticStep | null = null;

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
  if (ex && best) {
    const exP = best.pieces.find((p) => p.rarity === 'exotic');
    const legs = best.pieces.filter((p) => p.rarity === 'legendary' && p.kind !== 'owned').length;
    const legText = (n: number) => `${n} Legendary drop${n === 1 ? '' : 's'}`;
    if (exP && exP.kind !== 'owned' && exP.archetype && exP.tertiary) {
      // Step 1 preview: that same roll with only the Legendaries you own.
      const s1 = runOnce(build, items, 'priorityFirst', 1, { ...opts, maxMs: Math.min(opts.maxMs ?? 45_000, 15_000) }, 'Step 1 preview', { ownedLegendariesOnly: true, exoticRoll: { archetype: exP.archetype, tertiary: exP.tertiary } });
      const sol1 = s1.sols[0] ?? null;
      exoticStep = { solution: sol1, improved: true, note: sol1 ? undefined : 'You are missing a Legendary in some slot (or for a set requirement), so there is no step 1 preview with only armor you own.' };
      ft.sort((a, b) => Number(b.rarity === 'exotic') - Number(a.rarity === 'exotic'));
      messages.unshift(`Step 1: farm a new ${exName} roll (${archetypeById.get(exP.archetype)?.label ?? exP.archetype}, 3rd ${statLabel(exP.tertiary)}). ${sol1 ? `With the Legendaries you own that ${sol1.satisfiesAll ? 'already meets every target' : 'gets you part of the way'}. ` : ''}Step 2: ${legs ? `${legText(legs)} on top of that roll${best.satisfiesAll ? ' to meet every target' : ''}.` : best.satisfiesAll ? 'no Legendary drops needed.' : mode === 'minFarm' ? "no Legendary drop would meet any more of your targets (they can't all be reached), so none are added. Priority-First shows which drops raise your stats the most." : 'no Legendary drop raises your priority stats any further.'} ${mode === 'minFarm' ? 'This is the plan with the fewest Legendary drops' : 'Of the builds with the best stats for your priorities, this one needs the fewest Legendary drops'}; a new Exotic is only included when it saves at least one.`);
    } else {
      exoticStep = { solution: null, improved: false, note: `Exotic first: a new ${exName} roll wouldn't save any Legendary drops here, so this plan keeps your copy${legs ? ` and needs ${legText(legs)}` : ''}.` };
      messages.unshift(exoticStep.note!);
    }
  }
  // Easier set: say how the drops split, and list that set's targets first.
  const focus = build.sets.focus != null && !build.sets.excluded.includes(build.sets.focus) ? setByHash.get(build.sets.focus) : undefined;
  if (focus && best && mode !== 'owned' && mode !== 'perfect') {
    const fresh = best.pieces.filter((p) => p.rarity === 'legendary' && p.kind !== 'owned');
    const easy = fresh.filter((p) => p.setHash === focus.hash).length;
    const hard = fresh.length - easy;
    ft.sort((a, b) => Number(b.rarity === 'exotic' && !!ex) - Number(a.rarity === 'exotic' && !!ex)
      || Number(Array.isArray(b.setOptions) && b.setOptions.includes(focus.hash)) - Number(Array.isArray(a.setOptions) && a.setOptions.includes(focus.hash)));
    if (fresh.length) messages.push(`Easier set: ${easy ? `${easy} of the ${fresh.length} Legendary drop${fresh.length === 1 ? '' : 's'} come${easy === 1 ? 's' : ''} from ${focus.name}` : `no drop can come from ${focus.name} here`}${hard ? `; ${hard} from other sets ${easy ? "can't be avoided" : 'are needed'}` : ''}. The plan keeps the hard-to-farm drops to a minimum and gets the rest from ${focus.name}.`);
  }
  return {
    mode, buildId: build.id, solutions: main.sols, farmTargets: ft, baseline, messages, infeasibleReasons, exoticStep,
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
