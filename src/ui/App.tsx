import { useEffect, useState } from 'react';
import { useUpdates, useCountdown } from './useUpdates';
import { classLabel, exoticByHash, MW_MAX, SET_META, slotLabel, statLabel } from '../engine/gameData';
import { MODE_LABELS } from '../engine/optimize';
import { CLASS_IDS, SLOT_IDS, STAT_IDS } from '../engine/types';
import pkg from '../../package.json';
import { EXAMPLE_NOTE, useStore } from '../store/store';
import { Builds } from './Builds';
import { Inventory } from './Inventory';
import { Planner, Priorities, RunPanel, useActiveBuild } from './Planner';
import { Farming, Results } from './Results';
import { useRun } from './runContext';
import { SetsDb } from './Sets';
import { SettingsPage } from './Settings';
import { BarLegend, StatBars } from './common';

const VIEWS = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'inventory', label: 'Armor Inventory' },
  { id: 'planner', label: 'Build Planner' },
  { id: 'priorities', label: 'Stat Priorities' },
  { id: 'results', label: 'Optimization Results' },
  { id: 'farming', label: 'Farming Targets' },
  { id: 'sets', label: 'Armor Set Database' },
  { id: 'builds', label: 'Saved Builds' },
  { id: 'options', label: 'Settings' },
] as const;
type View = (typeof VIEWS)[number]['id'];
const isView = (v: string): v is View => VIEWS.some((x) => x.id === v);

export function App() {
  const S = useStore();
  const [view, setView] = useState<View>(() => { const h = location.hash.slice(1); return isView(h) ? h : 'dashboard'; });
  useEffect(() => {
    const on = () => { const h = location.hash.slice(1); if (isView(h)) setView(h); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const go = (v: string) => { if (!isView(v)) return; setView(v); try { history.replaceState(null, '', `#${v}`); } catch { /* sandboxed */ } document.querySelector('.main')?.scrollTo(0, 0); };
  const cls = S.settings.activeClass;
  const counts: Partial<Record<View, number>> = {
    inventory: S.items.filter((i) => i.classType === cls).length,
    builds: S.builds.filter((b) => b.classType === cls).length,
    sets: SET_META.setCount,
  };
  const upd = useUpdates();
  const secs = useCountdown(upd.state?.status === 'downloaded' ? upd.state.restartAt : undefined);
  if (!S.ready) return <div className="page"><span className="muted">Loading your armor…</span></div>;
  return (
    <div className="shell">
      <aside className="rail">
        <div className="brand"><b>Armor Planner</b><span>Destiny 2 · Armor 3.0</span></div>
        <div className="classes" role="group" aria-label="Character class">
          {CLASS_IDS.map((c) => <button key={c} aria-pressed={cls === c} onClick={() => S.setSettings({ activeClass: c })}>{classLabel(c)}</button>)}
        </div>
        <nav className="nav" aria-label="Sections">
          {VIEWS.map((v) => (
            <a key={v.id} href={`#${v.id}`} aria-current={view === v.id ? 'page' : undefined} onClick={(e) => { e.preventDefault(); go(v.id); }}>
              {v.label}{counts[v.id] != null && <span className="count">{counts[v.id]}</span>}
            </a>
          ))}
        </nav>
        {upd.state?.status === 'downloaded' && (secs != null ? (
          <div className="update-card" role="status">
            <b>Updating to v{upd.state.version}</b>
            <span>Restarting in {secs} s. Your armor and builds are saved.</span>
            <div className="row">
              <button className="btn small primary" onClick={upd.install}>Update now</button>
              <button className="btn small" onClick={upd.postpone}>Later</button>
            </div>
          </div>
        ) : (
          <div className="update-card" role="status">
            <b>v{upd.state.version} is ready</b>
            <span>Installs when you close the app, or now:</span>
            <button className="btn small primary" onClick={upd.install}>Restart to update</button>
          </div>
        ))}
        {upd.state?.status === 'downloading' && <div className="rail-foot">Downloading v{upd.state.version}… {upd.state.percent ?? 0}%</div>}
        <div className="rail-foot">
          {S.saveFile.status === 'linked' ? <>Saving to {S.saveFile.name}{S.saveFile.lastSaved ? ` · ${new Date(S.saveFile.lastSaved).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}</>
            : S.saveFile.status === 'needsPermission' ? <a href="#options" onClick={(e) => { e.preventDefault(); go('options'); }}>Save file needs permission</a>
            : 'Stored in this browser'}
          <br />v{pkg.version} · manifest {SET_META.manifestVersion.split('.').slice(0, 4).join('.')}
        </div>
      </aside>
      <main className="main">
        {view === 'dashboard' && <Dashboard go={go} />}
        {view === 'inventory' && <Inventory />}
        {view === 'planner' && <Planner go={go} />}
        {view === 'priorities' && <Priorities go={go} />}
        {view === 'results' && <Results go={go} />}
        {view === 'farming' && <Farming go={go} />}
        {view === 'sets' && <SetsDb />}
        {view === 'builds' && <Builds go={go} />}
        {view === 'options' && <SettingsPage />}
      </main>
    </div>
  );
}

function Dashboard({ go }: { go: (v: string) => void }) {
  const S = useStore();
  const run = useRun();
  const [b] = useActiveBuild();
  const cls = S.settings.activeClass;
  const mine = S.items.filter((i) => i.classType === cls);
  const owned = mine.filter((i) => i.status === 'owned');
  const needMw = owned.filter((i) => i.masterworkLevel < MW_MAX);
  const mwGain = needMw.reduce((a, i) => a + (MW_MAX - i.masterworkLevel) * 3, 0);
  const exotics = owned.filter((i) => i.rarity === 'exotic');
  const last = b ? S.results[`${b.id}:last`] : null;
  const sol = last?.solutions[0];
  return (
    <div className="page">
      <div className="page-head">
        <div><span className="eyebrow">{classLabel(cls)}</span><h1>Dashboard</h1>
          <span className="muted small">Track your armor, rank your stats, and find out exactly which drops finish the build.</span></div>
        <div className="row"><button className="btn" onClick={() => go('inventory')}>Import from DIM</button><button className="btn primary" onClick={() => go('planner')}>Plan a build</button></div>
      </div>
      {S.settings.examplesLoaded && mine.some((i) => i.notes === EXAMPLE_NOTE) && (
        <div className="notice"><span>You're looking at <b>example armor and an example Warlock build</b>. Try the optimizer, then remove the examples and add your own pieces.</span><button className="btn small" onClick={S.removeExamples}>Remove examples</button></div>
      )}
      <div className="kpis">
        <div className="kpi"><span className="eyebrow">Armor recorded</span><b>{owned.length}</b><span className="small muted">{exotics.length} Exotic · {mine.length - owned.length} wishlist</span></div>
        <div className="kpi"><span className="eyebrow">Not fully masterworked</span><b>{needMw.length}</b><span className="small muted">{mwGain ? `+${mwGain} stat points waiting` : 'Nothing left to gain'}</span></div>
        <div className="kpi"><span className="eyebrow">Builds</span><b>{S.builds.filter((x) => x.classType === cls).length}</b><span className="small muted">{b ? `Active: ${b.name}` : 'None yet'}</span></div>
        <div className="kpi"><span className="eyebrow">Armor sets tracked</span><b>{SET_META.setCount}</b><span className="small muted">Official text, manifest {SET_META.generatedAt}</span></div>
      </div>
      <div className="grid grid-2">
        <section className="panel">
          <div className="panel-head"><h3>Slots covered</h3><span className="small muted">Owned {classLabel(cls)} pieces per slot</span></div>
          <table><tbody>{SLOT_IDS.map((s) => {
            const n = owned.filter((i) => i.slot === s);
            const t5 = n.filter((i) => i.tier >= 5).length;
            return <tr key={s}><td>{slotLabel(s)}</td><td className="n">{n.length}</td><td className="small muted">{t5} Tier 5{n.some((i) => i.rarity === 'exotic') ? ` · ${n.filter((i) => i.rarity === 'exotic').map((i) => exoticByHash.get(i.exoticHash!)?.name).join(', ')}` : ''}</td></tr>;
          })}</tbody></table>
        </section>
        <section className="panel">
          <div className="panel-head"><h3>{b ? b.name : 'Active build'}</h3>{last && <span className="chip">{MODE_LABELS[last.mode]}</span>}</div>
          {sol && b ? (
            <>
              <StatBars current={sol.totalsCurrentMw.map((x) => Math.max(0, Math.min(200, x)))} potential={sol.totals.map((x) => Math.max(0, Math.min(200, x)))} scale={200} targets={STAT_IDS.map((s) => (b.stats[s].priority != null ? b.stats[s].target : null))} compact />
              <BarLegend target />
              <span className="small muted">{sol.satisfiesAll ? 'All targets met' : 'Best trade-off for your priorities'} · {sol.newPieceCount} new drop{sol.newPieceCount === 1 ? '' : 's'} · {STAT_IDS.filter((s) => b.stats[s].priority === 1).map(statLabel).join(', ') || 'no P1'} first</span>
              <button className="btn small" style={{ alignSelf: 'start' }} onClick={() => go('results')}>Open results</button>
            </>
          ) : b ? <RunPanel build={b} onStart={(m) => { run.start(b, m); go('results'); }} /> : <button className="btn primary" onClick={() => go('planner')}>Create a build</button>}
        </section>
      </div>
    </div>
  );
}
