// Side panel beside the main column on Build Planner, Stat Priorities and Results: the four
// searches with Run / Re-run, progress and Cancel, and (on Results) actions for the shown result.
import React from 'react';
import { statLabel, STAT_DISPLAY } from '../engine/gameData';
import { MODE_LABELS } from '../engine/optimize';
import { Build, OptimizerMode } from '../engine/types';
import { useStore } from '../store/store';
import { modeStatus, useBuildReport } from './BuildCheck';
import { useRun } from './runContext';

export const SEARCH_MODES: { m: OptimizerMode; tag: string; text: string }[] = [
  { m: 'owned', tag: 'Mode A', text: 'Best build from armor you own.' },
  { m: 'minFarm', tag: 'Mode B', text: 'Fewest new drops that meet every target.' },
  { m: 'priorityFirst', tag: 'Mode C', text: 'Best stats for your priority order, then fewest drops.' },
  { m: 'perfect', tag: 'Mode D', text: 'Ideal blueprint assuming any legal roll.' },
];

export function SearchRail({ build, go, onResults, children }: { build: Build; go: (v: string) => void; onResults?: boolean; children?: React.ReactNode }) {
  const S = useStore();
  const run = useRun();
  const report = useBuildReport(build);
  const last = S.results[`${build.id}:last`];
  const shown = run.view ?? last?.mode ?? null;
  const rated = STAT_DISPLAY.filter((s) => build.stats[s].priority != null);
  const start = (m: OptimizerMode) => { run.start(build, m); if (!onResults) go('results'); };
  const open = (m: OptimizerMode) => { run.setView(m); if (!onResults) go('results'); };
  const anyWarn = SEARCH_MODES.some(({ m }) => modeStatus(report, m).level === 'warning');
  return (
    <aside className="search-rail" aria-label="Searches">
      <section className="panel rail-card">
        <div className="stack" style={{ gap: 2 }}>
          <h3>Search</h3>
          <span className="small muted">{rated.length ? [1, 2, 3, 4, 5, 6].filter((p) => rated.some((s) => build.stats[s].priority === p)).map((p) => `P${p} ${rated.filter((s) => build.stats[s].priority === p).map(statLabel).join(' = ')}`).join(' › ') : 'No stats ranked yet: set priorities first.'}</span>
        </div>
        {anyWarn && <span className="chip warn" style={{ alignSelf: 'start', whiteSpace: 'normal' }} title="See the Build check for details">Some targets out of reach</span>}
        {SEARCH_MODES.map(({ m, tag, text }) => {
          const r = S.results[`${build.id}:${m}`];
          const sol = r?.solutions[0];
          const st = modeStatus(report, m);
          const isShown = onResults && shown === m;
          return (
            <div key={m} className={`rail-mode${isShown ? ' on' : ''}`}>
              <button className="rail-mode-name" onClick={() => (r ? open(m) : start(m))} disabled={!r && run.state.running} aria-pressed={isShown || undefined}
                title={`${text} ${r ? (onResults ? 'Click to show this result.' : 'Click to open this result.') : 'Click to run this search.'}`}>
                <span className="eyebrow">{tag}</span>
                <b>{MODE_LABELS[m]}</b>
                {!onResults && <span className="small muted">{text}</span>}
                <span className="small faint">{r ? `Ran ${new Date(r.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}${sol ? ` · ${sol.satisfiesAll ? 'all targets' : 'best trade-off'}${m !== 'owned' ? ` · ${sol.newPieceCount} new` : ''}` : ' · no build'}` : 'Not run yet'}</span>
                {st.level === 'impossible' && <span className="chip bad" style={{ alignSelf: 'start', whiteSpace: 'normal' }}>{st.text}</span>}
              </button>
              <button className={`btn small${r ? '' : ' primary'}`} disabled={run.state.running} onClick={() => start(m)}>{r ? 'Re-run' : 'Run'}</button>
            </div>
          );
        })}
        {run.state.running && (
          <div className="stack" style={{ gap: 6 }}>
            <div className="progress"><i /></div>
            <span className="small muted">{run.state.phase} · {run.state.nodes.toLocaleString()} branches</span>
            <button className="btn small" style={{ alignSelf: 'start' }} onClick={run.cancel}>Cancel</button>
          </div>
        )}
        {run.state.error && <div className="notice bad small">The optimizer stopped: {run.state.error}</div>}
        <span className="small faint">Search time limit: {S.settings.maxSearchSeconds} s (Settings).</span>
      </section>
      {children}
    </aside>
  );
}

/** Two-column layout: the page's main column plus the search side panel. */
export function WithRail({ build, go, onResults, rail, children }: { build: Build; go: (v: string) => void; onResults?: boolean; rail?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="with-rail">
      <div className="main-col">{children}</div>
      <SearchRail build={build} go={go} onResults={onResults}>{rail}</SearchRail>
    </div>
  );
}
