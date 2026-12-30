import { useMemo } from 'react';
import { displayRank, statLabel } from '../engine/gameData';
import { ALL_MODES, BuildCheck, BuildReport, cachedBounds, checkBuild, checksFor, statBudget } from '../engine/feasibility';
import { MODE_LABELS } from '../engine/optimize';
import { Build, OptimizerMode } from '../engine/types';
import { useStore } from '../store/store';

/** Build check for the current settings (bounds are cached; only targets/limits are re-checked as you type). */
export function useBuildReport(b: Build | null): BuildReport | null {
  const S = useStore();
  return useMemo(() => {
    if (!b) return null;
    try { return checkBuild(b, S.items, cachedBounds(b, S.items)); } catch { return null; }
  }, [b, S.items]);
}

const LEVEL_LABEL: Record<BuildCheck['level'], string> = { impossible: 'Impossible', warning: 'Out of reach', info: 'Note' };
const LEVEL_CHIP: Record<BuildCheck['level'], string> = { impossible: 'bad', warning: 'warn', info: '' };
const scope = (modes: OptimizerMode[]) => (ALL_MODES.every((m) => modes.includes(m)) ? 'Every search' : modes.map((m) => MODE_LABELS[m]).join(', '));

export function BuildCheckPanel({ build, mode, onlyIfIssues }: { build: Build; mode?: OptimizerMode; onlyIfIssues?: boolean }) {
  const r = useBuildReport(build);
  if (!r) return null;
  const checks = mode ? checksFor(r, mode) : r.checks;
  const imp = checks.filter((c) => c.level === 'impossible').length;
  const warn = checks.filter((c) => c.level === 'warning').length;
  if (onlyIfIssues && !imp && !warn) return null;
  const rows = r.rows.filter((x) => x.target != null || x.min != null || x.max != null).sort((a, c) => displayRank(a.stat) - displayRank(c.stat));
  return (
    <section className="panel" aria-label="Build check">
      <div className="panel-head">
        <h3>Build check{mode ? ` · ${MODE_LABELS[mode]}` : ''}</h3>
        <span className={`chip ${imp ? 'bad' : warn ? 'warn' : 'good'}`}>{imp ? `${imp} reason${imp === 1 ? '' : 's'} it can't be built` : warn ? `${warn} target${warn === 1 ? '' : 's'} out of reach` : 'Looks possible'}</span>
      </div>
      <span className="small muted">
        Checked before searching, from the same armor and Tier 5 drops the optimizer uses. <b>Impossible</b> means no build follows your rules, so the search can't succeed until you change something. <b>Out of reach</b> means the search still runs but can't hit that target.
      </span>
      {rows.length > 0 && (
        <div className="scroll-x">
          <table>
            <thead><tr><th>Stat</th><th className="n">Target</th><th className="n">Hard min</th><th className="n">Hard max</th><th className="n" title="Highest this stat can go on its own using only armor you own">Max · your armor</th><th className="n" title="Highest this stat can go on its own with new Tier 5 drops">Max · with new drops</th></tr></thead>
            <tbody>{rows.map((x) => {
              const lim = (v: number | null) => (v == null ? '—' : Math.min(200, v));
              const short = (need: number | null, have: number | null) => need != null && have != null && have < need;
              return (
                <tr key={x.stat}>
                  <td>{statLabel(x.stat)}</td>
                  <td className={`n ${short(x.target, x.drops) ? 'bad' : short(x.target, x.owned) ? 'over' : ''}`}>{x.target ?? '—'}</td>
                  <td className={`n ${short(x.min, x.drops) ? 'bad' : short(x.min, x.owned) ? 'over' : ''}`}>{x.min ?? '—'}</td>
                  <td className="n">{x.max ?? '—'}</td>
                  <td className="n">{lim(x.owned)}</td>
                  <td className="n">{lim(x.drops)}</td>
                </tr>
              );
            })}</tbody>
          </table>
          <span className="small faint">Each max is for that stat alone and ignores set requirements, so the real best can be lower. Pushing one stat to its max takes points from the others, so stats can also be out of reach together (see below).</span>
        </div>
      )}
      {checks.length > 0 ? (
        <ul className="checks">
          {checks.map((c, i) => (
            <li key={i} className={c.level}>
              <div className="row" style={{ gap: 6 }}>
                <span className={`chip ${LEVEL_CHIP[c.level]}`}>{LEVEL_LABEL[c.level]}</span>
                <b>{c.title}</b>
                {!mode && <span className="small faint">· {scope(c.modes)}</span>}
              </div>
              <span className="small">{c.detail}</span>
              {c.fix && <span className="small muted"><b>Fix:</b> {c.fix}</span>}
            </li>
          ))}
        </ul>
      ) : <div className="notice good small">No conflicts found. Every target can be reached on its own, and the hard limits fit together.</div>}
    </section>
  );
}

/** Per-mode status for the search buttons. */
export function modeStatus(r: BuildReport | null, m: OptimizerMode): { level: 'impossible' | 'warning' | null; text: string } {
  if (!r) return { level: null, text: '' };
  const c = checksFor(r, m);
  if (c.some((x) => x.level === 'impossible')) return { level: 'impossible', text: "Can't succeed — see Build check" };
  if (c.some((x) => x.level === 'warning')) return { level: 'warning', text: 'Some targets out of reach' };
  return { level: null, text: '' };
}

/** Counter: how many stat points your targets use, and how many are left before you over-allocate. */
export function StatBudgetPanel({ build }: { build: Build }) {
  const S = useStore();
  const bud = useMemo(() => { try { return statBudget(build, cachedBounds(build, S.items)); } catch { return null; } }, [build, S.items]);
  if (!bud) return null;
  if (!bud.stats.length) return <div className="notice small">Rank a stat or give it a hard min, and this shows how many stat points are left to hand out.</div>;
  const left = (cap: number | null) => (cap == null ? null : cap - bud.allocated);
  const dl = left(bud.drops), ol = left(bud.owned);
  const scale = Math.max(bud.allocated, bud.drops ?? 0, 1);
  const pct = (x: number) => `${Math.min(100, (x / scale) * 100)}%`;
  const fmt = (n: number | null) => (n == null ? '—' : n >= 0 ? `${n} left` : `${-n} over`);
  return (
    <section className="panel" aria-label="Stat points">
      <div className="panel-head">
        <h3>Stat points</h3>
        <div className="row" style={{ gap: 6 }}>
          <span className={`chip ${dl == null ? '' : dl >= 0 ? 'good' : 'bad'}`} title="With new Tier 5 drops (what the farming searches can reach)">With new drops: <b className="num">{fmt(dl)}</b></span>
          <span className={`chip ${ol == null ? '' : ol >= 0 ? 'good' : 'warn'}`} title="Using only armor you own">Your armor: <b className="num">{fmt(ol)}</b></span>
        </div>
      </div>
      <div className="budget" role="img" aria-label={`Targets use ${bud.allocated} points; at most ${bud.drops ?? '?'} with new drops and ${bud.owned ?? '?'} with your armor`}>
        <span className="used" style={{ width: pct(Math.min(bud.allocated, bud.drops ?? bud.allocated)) }} />
        {dl != null && dl < 0 && <span className="over" style={{ left: pct(bud.drops!), width: pct(-dl) }} />}
        {bud.owned != null && <span className="mark owned" style={{ left: `calc(${pct(bud.owned)} - 1px)` }} title={`Your armor: ${bud.owned}`} />}
        {bud.drops != null && <span className="mark drops" style={{ left: `calc(${pct(bud.drops)} - 1px)` }} title={`With new drops: ${bud.drops}`} />}
      </div>
      <span className="small muted">
        Your targets ask for <b className="num">{bud.allocated}</b> points across {bud.stats.map(statLabel).join(', ')}.
        Together those stats can hold at most <b className="num">{bud.drops ?? '—'}</b> with new drops and <b className="num">{bud.owned ?? '—'}</b> with the armor you own
        {dl != null && dl < 0 ? <>, so you're <b style={{ color: 'var(--bad)' }}>{-dl} over</b>: lower some targets or unrank a stat.</> : dl != null ? <>, so you have <b style={{ color: 'var(--good)' }}>{dl}</b> left to hand out.</> : '.'}
      </span>
      <span className="small faint">Counts each ranked stat's target (or hard min, if higher), up to 200 each. The limit is how many points armor can put into those stats at the same time, including masterwork, tuning and a +10 mod per piece; fragments count too. Set requirements can lower it further.</span>
    </section>
  );
}
