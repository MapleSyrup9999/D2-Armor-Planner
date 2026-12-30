import { useState } from 'react';
import { abilityIcon, archetypeById, classLabel, DISPLAY_IDX, displayRank, exoticByHash, fragmentByHash, setByHash, slotLabel, STAT_DISPLAY, statLabel } from '../engine/gameData';
import { newItem } from '../engine/factory';
import { MODE_LABELS } from '../engine/optimize';
import { tier5Base } from '../engine/stats';
import { Build, FarmTarget, OptimizeResult, OptimizerMode, Solution, SolutionPiece, STAT_IDS } from '../engine/types';
import { useStore } from '../store/store';
import { AbilityIcon, archLabel, BarLegend, priorityLabel, StatBars, tuningText, useToast } from './common';
import { BuildPicker, useActiveBuild } from './Planner';
import { WithRail } from './SearchRail';
import { useRun } from './runContext';
import { BuildCheckPanel } from './BuildCheck';

function useResultFor(b: Build | null, mode?: OptimizerMode): OptimizeResult | null {
  const S = useStore();
  if (!b) return null;
  return (mode ? S.results[`${b.id}:${mode}`] : S.results[`${b.id}:last`]) ?? null;
}

export function Results({ go }: { go: (v: string) => void }) {
  const S = useStore();
  const [b] = useActiveBuild();
  const run = useRun();
  const last = useResultFor(b);
  const shownMode = run.view ?? last?.mode ?? 'owned';
  const res = useResultFor(b, shownMode);
  const [rankState, setRankState] = useState<{ key: string; rank: number }>({ key: '', rank: 0 });
  const resKey = res ? `${res.buildId}:${res.mode}:${res.createdAt}` : '';
  const rank = rankState.key === resKey ? rankState.rank : 0;
  const setRank = (r: number) => setRankState({ key: resKey, rank: r });
  const { toast, node: toastNode } = useToast();
  if (!b) return <div className="page"><div className="empty">Create a build in the Build Planner first.</div></div>;
  const sol = res?.solutions[Math.min(rank, (res?.solutions.length ?? 1) - 1)];

  const saveToBuild = () => {
    if (!res) return;
    const fp = Object.fromEntries(S.items.filter((i) => i.classType === b.classType).map((i) => [i.id, i.updatedAt]));
    S.saveBuild({ ...b, savedResult: { mode: res.mode, solutions: res.solutions, farmTargets: res.farmTargets, createdAt: res.createdAt, dataVersions: res.dataVersions, inventoryFingerprint: fp } });
    toast(`Saved to "${b.name}". Find it under Saved Builds.`);
  };

  const actions = res && (
    <section className="panel rail-card" aria-label="This result">
      <div className="stack" style={{ gap: 2 }}>
        <h3>This result</h3>
        <span className="small muted">{MODE_LABELS[res.mode]} · {new Date(res.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
      </div>
      {res.solutions.length > 1 && (
        <div className="stack" style={{ gap: 4 }}>
          <span className="small muted">Alternatives</span>
          <div className="row" style={{ gap: 4 }}>{res.solutions.map((s, i) => <button key={i} className="chip" aria-pressed={i === rank} onClick={() => setRank(i)}>#{i + 1}{s.satisfiesAll ? ' · all targets' : ''}</button>)}</div>
        </div>
      )}
      <button className="btn" onClick={saveToBuild} title={`Keep this result with "${b.name}" so it survives closing the app. It shows on Saved Builds, where you can reopen it, compare two builds and see if the armor it uses has changed. It doesn't change your armor or build settings${b.savedResult ? '; it replaces the result saved earlier' : ''}.`}>{b.savedResult ? 'Replace saved result' : 'Save result to build'}</button>
      {res.farmTargets.length > 0 && <button className="btn" onClick={() => go('farming')}>Farming targets ({res.farmTargets.length})</button>}
      <span className="small faint">Results disappear when you close the app. Saving keeps this one with the build (one per build) for Saved Builds; it doesn't lock pieces or change any settings.</span>
      <span className="small faint num">{res.stats.nodes.toLocaleString()} branches, {res.stats.leaves.toLocaleString()} builds scored in {(res.stats.ms / 1000).toFixed(1)} s · {res.stats.complete ? 'proven optimal for these rules' : 'stopped at time limit (not proven optimal)'} · data {res.dataVersions.rules}</span>
    </section>
  );

  return (
    <div className="page">
      <div className="page-head">
        <div><span className="eyebrow">{classLabel(b.classType)} · Optimization Results</span><h1>{b.name}</h1>
          <span className="small muted">{res ? `Showing ${MODE_LABELS[res.mode]}. Pick another search or re-run in the panel on the side.` : 'Run a search from the panel on the side.'}</span></div>
        <BuildPicker />
      </div>
      <WithRail build={b} go={go} onResults rail={actions}>
        {!res ? (
          <div className="empty">
            <h3>No {MODE_LABELS[shownMode]} result yet</h3>
            <span>Run it from the Search panel, or here.</span>
            <button className="btn primary" disabled={run.state.running} onClick={() => run.start(b, shownMode)}>Run {MODE_LABELS[shownMode]}</button>
          </div>
        ) : (
          <>
            {res.infeasibleReasons.length > 0 && (
              <div className="notice bad"><div className="stack"><b>These requirements cannot all be met</b><ul className="plain">{res.infeasibleReasons.map((r, i) => <li key={i}>{r}</li>)}</ul></div></div>
            )}
            {res.messages.map((m, i) => <div key={i} className="notice warn">{m}</div>)}
            <BuildCheckPanel build={b} mode={res.mode} onlyIfIssues />
            {res.exoticStep?.improved && sol && <ExoticStepPanel step={res.exoticStep.solution} final={sol} build={b} />}
            {res.exoticStep?.improved && sol && <h2 style={{ marginTop: 4 }}>Step 2 · {(() => { const n = sol.pieces.filter((p) => p.rarity === 'legendary' && p.kind !== 'owned').length; return n ? `${n} Legendary drop${n === 1 ? '' : 's'} with the new Exotic roll` : sol.satisfiesAll ? 'No Legendary drops needed with the new Exotic roll' : 'No Legendary drop gets you closer with the new Exotic roll'; })()}</h2>}
            {sol && <SolutionView sol={sol} res={res} build={b} />}
          </>
        )}
      </WithRail>
      {toastNode}
    </div>
  );
}

export function SolutionView({ sol, res, build }: { sol: Solution; res: Pick<OptimizeResult, 'mode' | 'baseline'>; build: Build }) {
  const S = useStore();
  const [showBreakdown, setShowBreakdown] = useState(false);
  const targets = STAT_IDS.map((s) => (build.stats[s].priority != null ? build.stats[s].target : null));
  const ex = sol.pieces.find((p) => p.rarity === 'exotic');
  return (
    <>
      <div className="kpis">
        <div className="kpi"><span className="eyebrow">Result</span><b style={{ fontSize: '1.05rem', fontFamily: 'var(--font-display)' }}>{!sol.feasible ? 'Hard limits missed' : sol.satisfiesAll ? 'All targets met' : 'Best trade-off'}</b><span className={`chip ${sol.validation.ok ? 'good' : 'bad'}`} style={{ alignSelf: 'start' }}>{sol.validation.ok ? 'Validated' : 'Validation failed'}</span></div>
        <div className="kpi"><span className="eyebrow">New drops needed</span><b>{sol.newPieceCount}</b><span className="small muted">{5 - sol.newPieceCount} owned piece{5 - sol.newPieceCount === 1 ? '' : 's'} kept</span></div>
        <div className="kpi"><span className="eyebrow">Exotic</span><b style={{ fontSize: '1.05rem', fontFamily: 'var(--font-display)', color: ex ? 'var(--exotic)' : undefined }}>{ex ? exoticByHash.get(ex.exoticHash!)?.name : 'None'}</b><span className="small muted">{build.subclass.element ? `${build.subclass.element[0].toUpperCase()}${build.subclass.element.slice(1)} subclass` : 'No subclass set'}</span></div>
        <div className="kpi"><span className="eyebrow">Set bonuses</span>
          {sol.activeSetBonuses.filter((x) => x.twoPiece).length ? sol.activeSetBonuses.filter((x) => x.twoPiece).map((x) => <span key={x.setHash} className="small"><b>{setByHash.get(x.setHash)?.name}</b> {x.fourPiece ? '2 + 4 piece' : '2 piece'}</span>) : <span className="small muted">None active</span>}
          {sol.pieces.some((p) => p.anySet) && <span className="small faint">Plus {sol.pieces.filter((p) => p.anySet).length} new piece{sol.pieces.filter((p) => p.anySet).length === 1 ? '' : 's'} from any set</span>}
        </div>
      </div>

      <section className="panel">
        <div className="panel-head"><h3>Final stats</h3><BarLegend target /></div>
        <StatBars current={sol.totalsCurrentMw.map((x) => Math.max(0, Math.min(200, x)))} potential={sol.totals.map((x) => Math.max(0, Math.min(200, x)))} scale={200} targets={targets} />
        <div className="scroll-x">
          <table>
            <thead><tr><th>Stat</th><th>Priority</th><th className="n">Planned</th><th className="n">With current MW</th><th className="n">Target</th><th className="n">Difference</th><th>Hard limits</th><th>Capped</th></tr></thead>
            <tbody>{[...sol.statLines].sort((a, c) => displayRank(a.stat) - displayRank(c.stat)).map((l) => (
              <tr key={l.stat}>
                <td>{statLabel(l.stat)}</td><td>{priorityLabel(l.priority)}</td>
                <td className="n">{l.value}{l.raw > 200 ? <span className="faint"> ({l.raw})</span> : null}</td>
                <td className="n">{l.currentMw}</td>
                <td className="n">{l.priority == null ? '—' : l.target}</td>
                <td className="n" style={{ color: l.priority == null ? undefined : l.diff >= 0 ? 'var(--good)' : 'var(--warn)' }}>{l.priority == null ? '—' : `${l.diff > 0 ? '+' : ''}${l.diff}`}</td>
                <td>{l.minOk == null && l.maxOk == null ? <span className="faint">—</span> : <>{l.minOk != null && <span className={`chip ${l.minOk ? 'good' : 'bad'}`}>min {build.stats[l.stat].min}</span>} {l.maxOk != null && <span className={`chip ${l.maxOk ? 'good' : 'bad'}`}>max {build.stats[l.stat].max}</span>}</>}</td>
                <td>{l.capped ? <span className="chip">200 cap</span> : ''}</td>
              </tr>))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head"><h3>Armor</h3>
          <label className="check small"><input id="res-breakdown" type="checkbox" checked={showBreakdown} onChange={(e) => setShowBreakdown(e.target.checked)} /> Show where each point comes from</label></div>
        <div className="scroll-x">
          <table className="armor-table">
            <thead><tr><th>Slot</th><th>Piece</th><th>Roll</th><th>Changes to make</th>{STAT_DISPLAY.map((s) => <th key={s} className="n">{statLabel(s).slice(0, 3)}</th>)}</tr></thead>
            <tbody>{sol.pieces.map((p) => <PieceRows key={p.slot} p={p} breakdown={showBreakdown} />)}
              {sol.fragments.length > 0 && (
                <tr><td>Fragments</td><td colSpan={3} className="small"><span className="row" style={{ gap: 10 }}>{sol.fragments.map((h) => { const f = fragmentByHash.get(h); return f ? <span key={h} className="row" style={{ gap: 4 }}><AbilityIcon size={28} src={abilityIcon('fragment', f.element, f.name)} />{f.name}</span> : null; })}</span></td>{DISPLAY_IDX.map((k) => <td key={k} className="n">{sol.fragmentStats[k] || ''}</td>)}</tr>
              )}
              <tr className="total"><td colSpan={4}><b>Total</b></td>{DISPLAY_IDX.map((k) => <td key={k} className="n"><b>{sol.totals[k]}</b></td>)}</tr>
            </tbody>
          </table>
        </div>
        {sol.pieces.some((p) => p.equivalentItemIds.length) && (
          <span className="small muted">Interchangeable owned pieces: {sol.pieces.filter((p) => p.equivalentItemIds.length).map((p) => `${slotLabel(p.slot)}: ${p.equivalentItemIds.map((id) => S.items.find((i) => i.id === id)?.name).filter(Boolean).join(', ')}`).join(' · ')}</span>
        )}
      </section>

      <section className="panel">
        <div className="panel-head"><h3>Why this build</h3></div>
        <ul className="plain">{sol.explanation.map((e, i) => <li key={i}>{e}</li>)}</ul>
        {res.baseline && res.mode !== 'owned' && (
          <details><summary>Compare with your best owned-only build</summary>
            <div style={{ marginTop: 8 }}><StatBars current={res.baseline.totals.map((x) => Math.max(0, Math.min(200, x)))} scale={200} targets={targets} /></div>
          </details>
        )}
        {!sol.validation.ok && <div className="notice bad"><ul className="plain">{sol.validation.problems.map((p, i) => <li key={i}>{p}</li>)}</ul></div>}
      </section>
    </>
  );
}

/** Exotic-first step 1: the new Exotic roll with the Legendaries you own. */
function ExoticStepPanel({ step, final, build }: { step: Solution | null; final: Solution; build: Build }) {
  const ex = final.pieces.find((p) => p.rarity === 'exotic')!;
  const targets = STAT_IDS.map((s) => (build.stats[s].priority != null ? build.stats[s].target : null));
  const short = (step?.statLines ?? []).filter((l) => l.priority != null && l.diff < 0).sort((a, c) => displayRank(a.stat) - displayRank(c.stat));
  return (
    <section className="panel" style={{ borderColor: 'color-mix(in srgb, var(--exotic) 45%, var(--line))' }}>
      <div className="panel-head">
        <div className="stack" style={{ gap: 2 }}>
          <span className="eyebrow">Step 1 · Farm the Exotic first</span>
          <h3>New {exoticByHash.get(ex.exoticHash!)?.name} roll: {archLabel(ex.archetype)} · 3rd {ex.tertiary ? statLabel(ex.tertiary) : '?'}</h3>
          <span className="small muted">{tuningText(ex.tuning)} · {ex.statMod ? `${ex.statMod.size === 'major' ? '+10' : '+5'} ${statLabel(ex.statMod.stat)} mod` : 'no stat mod'} · masterwork to 5. Exotics can be focused, so this is the first drop to chase.</span>
        </div>
        {step && <span className={`chip ${step.satisfiesAll ? 'good' : 'warn'}`}>{step.satisfiesAll ? 'Meets every target with your Legendaries' : 'Still short with your Legendaries'}</span>}
      </div>
      {step ? (
        <>
          <div className="spread"><span className="small muted">With this roll and only the Legendaries you own</span><BarLegend target /></div>
          <StatBars current={step.totals.map((x) => Math.max(0, Math.min(200, x)))} scale={200} targets={targets} />
          <span className="small">{step.satisfiesAll ? 'No Legendary farming needed if you get this roll.' : `Still short: ${short.map((l) => `${statLabel(l.stat)} ${l.value}/${l.target}`).join(', ')}. Step 2 below adds the Legendary drops that close the gap.`}</span>
        </>
      ) : <span className="small muted">No preview with only armor you own: you're missing a Legendary in some slot or for a set requirement.</span>}
      <span className="small faint">The roll is picked together with the Legendaries, so the whole plan needs the fewest Legendary drops: a new Exotic is only part of it when it saves at least one (Exotic + 1 Legendary beats 2 Legendaries; 1 Legendary alone beats Exotic + 1 Legendary).</span>
    </section>
  );
}

const sign = (n: number) => (n > 0 ? `+${n}` : `${n}`);
const statsWhere = (v: number[], pred: (x: number) => boolean) => STAT_DISPLAY.filter((s) => pred(v[STAT_IDS.indexOf(s)])).map(statLabel);

/** "Health −5 → Melee +5", "Balanced: +1 Health, Super, Class" or null. */
export function TuningTrade({ p }: { p: Pick<SolutionPiece, 'tuning' | 'breakdown'> }) {
  const t = p.tuning;
  if (!t || t.kind === 'none') return null;
  if (t.kind === 'balanced') return <span>Balanced: <span className="gain">+1</span> {statsWhere(p.breakdown.tuning, (x) => x > 0).join(', ')}</span>;
  return <span><span className="loss">{statLabel(t.minus)} −5</span> → <span className="gain">{statLabel(t.plus)} +5</span></span>;
}

function PieceRows({ p, breakdown }: { p: SolutionPiece; breakdown: boolean }) {
  const a = p.archetype ? archetypeById.get(p.archetype) : undefined;
  const base = (s: (typeof STAT_IDS)[number]) => p.breakdown.base[STAT_IDS.indexOf(s)];
  const status = p.kind === 'newDrop' ? 'New drop' : p.kind === 'inventoryHypothetical' ? 'Wishlist roll' : 'Owned';
  const where = p.rarity === 'exotic' ? 'Exotic' : p.anySet ? 'any set' : p.setHash != null ? setByHash.get(p.setHash)?.name ?? 'set' : 'no set';
  const needMw = p.masterworkLevelCurrent < p.masterworkLevelPlanned;
  const tunerSlot = p.rarity === 'exotic' || p.tier < 5 ? (p.tier >= 5 ? 'any stat' : null) : p.tunedStat ? statLabel(p.tunedStat) : 'any stat';
  const mwGain = statsWhere(p.breakdown.masterwork, (x) => x > 0);
  return (
    <>
      <tr className={p.kind === 'newDrop' ? 'new-drop' : undefined}>
        <td><b>{slotLabel(p.slot)}</b></td>
        <td>
          <div className="stack" style={{ gap: 2 }}>
            <span>{p.name.replace(/ \(new drop\)$/, '')}</span>
            {p.kind === 'newDrop'
              ? <span className="row small" style={{ gap: 6 }}><span className="new-badge">New drop</span><span className="accent-text">{where}</span></span>
              : <span className="small muted">{status} · {where}</span>}
            {(p.exoticPerks ?? []).length > 0 && <span className="small" style={{ color: 'var(--exotic)' }}>{p.exoticPerks!.join(' + ')}</span>}
          </div>
        </td>
        <td className="small">
          {a ? (
            <div className="stack" style={{ gap: 2 }}>
              <span title={`${a.label} = ${statLabel(a.primary)} / ${statLabel(a.secondary)}`}><b>{a.label}</b>{p.tertiary ? <> <span className="muted">·</span> 3rd {statLabel(p.tertiary)}</> : null}</span>
              {p.tier >= 5
                ? null
                : <span>{statLabel(a.primary)} {base(a.primary)} · {statLabel(a.secondary)} {base(a.secondary)}{p.tertiary ? <> · {statLabel(p.tertiary)} {base(p.tertiary)}</> : null}</span>}
              {tunerSlot && <span className="muted" title={p.rarity === 'exotic' ? 'Exotics accept a tuner for any stat.' : 'A Tier 5 Legendary has one tuned stat: its tuner slot only accepts tuners that raise that stat.'}>Tuner slot: {tunerSlot}</span>}
              {p.tier < 5 && <span className="faint">Tier {p.tier}</span>}
            </div>
          ) : <span className="muted">No archetype recorded{p.tier < 5 ? ` · Tier ${p.tier}` : ''}</span>}
        </td>
        <td className="small">
          <dl className="changes">
            {needMw && <><dt>Masterwork</dt><dd>{p.masterworkLevelCurrent} → {p.masterworkLevelPlanned}{mwGain.length ? <span className="muted"> (+{p.masterworkLevelPlanned - p.masterworkLevelCurrent} to {mwGain.join(', ')})</span> : null}</dd></>}
            <dt>Tuner</dt><dd>{p.tuning && p.tuning.kind !== 'none' ? <TuningTrade p={p} /> : <span className="faint">none</span>}</dd>
            <dt>Mod</dt><dd>{p.statMod ? <span className="accent-text">{p.statMod.size === 'major' ? '+10' : '+5'} {statLabel(p.statMod.stat)}</span> : <span className="faint">none</span>}</dd>
          </dl>
        </td>
        {DISPLAY_IDX.map((k) => <td key={k} className="n"><b>{p.breakdown.total[k]}</b></td>)}
      </tr>
      {breakdown && (
        <tr className={`sub${p.kind === 'newDrop' ? ' new-drop' : ''}`}><td /><td colSpan={3}>Roll <span className="faint">+ masterwork</span> <span className="gain">+ tuner</span> <span className="accent-text">+ mod</span></td>{DISPLAY_IDX.map((k) => (
          <td key={k} className="n">
            {p.breakdown.base[k]}
            {p.breakdown.masterwork[k] ? <span className="faint"> {sign(p.breakdown.masterwork[k])}</span> : null}
            {p.breakdown.tuning[k] ? <span className={p.breakdown.tuning[k] > 0 ? 'gain' : 'loss'}> {sign(p.breakdown.tuning[k])}</span> : null}
            {p.breakdown.mod[k] ? <span className="accent-text"> {sign(p.breakdown.mod[k])}</span> : null}
          </td>
        ))}</tr>
      )}
    </>
  );
}

// ---------------- Farming ----------------
export function Farming({ go }: { go: (v: string) => void }) {
  const S = useStore();
  const [b] = useActiveBuild();
  const run = useRun();
  const res = b ? (['minFarm', 'priorityFirst', 'perfect'] as OptimizerMode[]).map((m) => S.results[`${b.id}:${m}`]).filter(Boolean).sort((x, y) => y!.createdAt - x!.createdAt)[0] ?? null : null;
  if (!b) return <div className="page"><div className="empty">Create a build in the Build Planner first.</div></div>;
  const sol = res?.solutions[0];
  const addWishlist = (ft: FarmTarget, archetype: string, tertiary: (typeof STAT_IDS)[number], tuned: (typeof STAT_IDS)[number] | null) => {
    const setHash = ft.setOptions === 'any' ? null : ft.setOptions[0];
    S.saveItem(newItem({ classType: b.classType, slot: ft.slot, rarity: ft.rarity, exoticHash: ft.exoticHash, setHash: ft.rarity === 'exotic' ? null : setHash, archetype, tertiary, tunedStat: ft.rarity === 'exotic' ? null : tuned, tier: 5, baseStats: tier5Base(archetype, tertiary), status: 'hypothetical', notes: `Farming target for ${b.name}` }));
  };
  return (
    <div className="page">
      <div className="page-head">
        <div><span className="eyebrow">{classLabel(b.classType)} · Farming Targets</span><h1>{b.name}</h1>
          {res && <span className="muted small">From the latest {MODE_LABELS[res.mode]} run. Drop chances are not published, so targets are ranked by how many roll combinations work, never by invented odds.</span>}</div>
        <BuildPicker />
      </div>
      <WithRail build={b} go={go}>
      {!res || !sol ? (
        <div className="empty"><h3>No farming plan yet</h3><span>Run Minimum Farming or Priority-First to see which drops you need.</span>
          <div className="row"><button className="btn primary" disabled={run.state.running} onClick={() => { run.start(b, 'minFarm'); go('results'); }}>Run Minimum Farming</button>
            <button className="btn" disabled={run.state.running} onClick={() => { run.start(b, 'priorityFirst'); go('results'); }}>Run Priority-First</button></div></div>
      ) : (
        <>
          <div className="kpis">
            <div className="kpi"><span className="eyebrow">Missing pieces</span><b>{sol.newPieceCount}</b></div>
            <div className="kpi"><span className="eyebrow">Owned pieces kept</span><b>{5 - sol.newPieceCount}</b></div>
            <div className="kpi"><span className="eyebrow">Targets</span><b style={{ fontSize: '1.05rem', fontFamily: 'var(--font-display)' }}>{sol.satisfiesAll ? 'All met' : 'Best trade-off'}</b></div>
            {res.baseline && <div className="kpi"><span className="eyebrow">Gain over owned armor</span><span className="small">{STAT_DISPLAY.map((s) => [s, STAT_IDS.indexOf(s)] as const).map(([s, k]) => ({ s, d: Math.min(200, sol.totals[k]) - Math.min(200, res.baseline!.totals[k]) })).filter((x) => x.d && build_rated(b, x.s)).map((x) => `${x.d > 0 ? '+' : ''}${x.d} ${statLabel(x.s)}`).join(', ') || 'No change'}</span></div>}
          </div>
          {res.farmTargets.length === 0 && <div className="notice good">No new drops needed — your owned armor already gets the best result for these rules.</div>}
          {res.farmTargets.map((ft) => <FarmCard key={ft.slot} ft={ft} sol={sol} onAdd={addWishlist} step={res.exoticStep?.improved ? (ft.rarity === 'exotic' ? 1 : 2) : undefined} />)}
        </>
      )}
      </WithRail>
    </div>
  );
}

const build_rated = (b: Build, s: (typeof STAT_IDS)[number]) => b.stats[s].priority != null;

function FarmCard({ ft, sol, onAdd, step }: { ft: FarmTarget; sol: Solution; onAdd: (ft: FarmTarget, a: string, t: (typeof STAT_IDS)[number], tuned: (typeof STAT_IDS)[number] | null) => void; step?: number }) {
  const [showAll, setShowAll] = useState(false);
  const piece = sol.pieces.find((p) => p.slot === ft.slot)!;
  const ex = ft.exoticHash != null ? exoticByHash.get(ft.exoticHash) : undefined;
  const title = ex ? `${ex.name}${ft.requiredPerks?.length ? ` (${ft.requiredPerks.join(' + ')})` : ''} — better roll` : `${ft.setOptions === 'any' ? 'Any set' : ft.setOptions.map((h) => setByHash.get(h)?.name).join(' or ')} ${slotLabel(ft.slot)}`;
  const eq = ft.alternatives.filter((a) => a.quality === 'equivalent');
  const close = ft.alternatives.filter((a) => a.quality === 'close');
  const byArch = new Map<string, typeof eq>();
  for (const a of eq) byArch.set(a.archetype, [...(byArch.get(a.archetype) ?? []), a]);
  const archs = [...byArch.entries()];
  const shown = showAll ? archs : archs.slice(0, 4);
  const pa = archetypeById.get(ft.primaryRoll.archetype)!;
  return (
    <section className="panel">
      <div className="panel-head">
        <div className="stack" style={{ gap: 2 }}>
          <span className="eyebrow">{step ? `Step ${step} · ` : ''}{slotLabel(ft.slot)} · Tier 5 {ft.rarity === 'exotic' ? 'Exotic' : 'Legendary'}</span>
          <h3>{title}</h3>
          <span className="small muted">Source: {ex ? 'Exotic drops / focusing (source details Not verified)' : ft.source ?? (ft.setOptions === 'any' ? 'any Armor 3.0 set you like' : 'Not verified')}</span>
        </div>
        <span className="chip accent num">{ft.acceptableCombos} best{ft.closeCombos ? ` · ${ft.closeCombos} close` : ''} of {ft.totalLegalCombos} rolls</span>
      </div>
      <div className="grid grid-2">
        <div className="stack">
          <span className="eyebrow">Recommended roll</span>
          <div className="small"><b>{pa.label}</b> — {statLabel(pa.primary)} 30 / {statLabel(pa.secondary)} 25 / {statLabel(ft.primaryRoll.tertiary)} 20 (tertiary){ft.rarity === 'legendary' ? <> · tuned stat <b>{ft.primaryRoll.tunedStat ? statLabel(ft.primaryRoll.tunedStat) : 'any'}</b></> : null}</div>
          <div className="small muted">Then: {tuningText(piece.tuning)} · {piece.statMod ? `${piece.statMod.size === 'major' ? '+10' : '+5'} ${statLabel(piece.statMod.stat)} mod` : 'no stat mod'} · masterwork to 5</div>
          <StatBars current={piece.totalCurrentMw} potential={piece.breakdown.total} scale={45} compact highlight={[pa.primary, pa.secondary]} />
          <button className="btn small" style={{ alignSelf: 'start' }} onClick={() => onAdd(ft, ft.primaryRoll.archetype, ft.primaryRoll.tertiary, ft.primaryRoll.tunedStat)}>Add to wishlist</button>
        </div>
        <div className="stack">
          <span className="eyebrow">{eq.length > 1 ? `Equally good rolls (${eq.length})` : 'Only this roll gives the exact best result'}</span>
          {shown.map(([arch, list]) => {
            const a = archetypeById.get(arch)!;
            return (
              <div key={arch} className="small">
                <b>{a.label}</b> <span className="muted">({statLabel(a.primary)}/{statLabel(a.secondary)})</span>: {list.map((x) => `3rd ${statLabel(x.tertiary)}${ft.rarity === 'legendary' ? `, tuned ${x.tunedStats === 'any' ? 'any' : x.tunedStats.map(statLabel).join('/')}` : ''}`).join(' · ')}
              </div>
            );
          })}
          {archs.length > 4 && <button className="btn small ghost" style={{ alignSelf: 'start' }} onClick={() => setShowAll(!showAll)}>{showAll ? 'Show fewer' : `Show ${archs.length - 4} more archetypes`}</button>}
          {close.length > 0 && <details><summary>{close.length} close alternatives (within 5 stat points)</summary>
            <ul className="plain small" style={{ marginTop: 6 }}>{close.slice(0, 30).map((x, i) => <li key={i}>{archLabel(x.archetype)} · 3rd {statLabel(x.tertiary)}{ft.rarity === 'legendary' ? ` · tuned ${x.tunedStats === 'any' ? 'any' : x.tunedStats.map(statLabel).join('/')}` : ''} · {tuningText(x.tuning)}</li>)}</ul>
          </details>}
          <span className="small faint">Alternatives assume your other pieces stay as recommended; stat mods are re-optimized for each roll.</span>
        </div>
      </div>
    </section>
  );
}
