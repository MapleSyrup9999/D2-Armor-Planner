import { useState } from 'react';
import { classLabel, exoticByHash, setByHash, STAT_DISPLAY, statLabel } from '../engine/gameData';
import { uid } from '../engine/factory';
import { MODE_LABELS } from '../engine/optimize';
import { Build, STAT_IDS } from '../engine/types';
import { buildsToJson, saveFile } from '../store/io';
import { useStore } from '../store/store';
import { BarLegend, ConfirmButton, priorityLabel, StatBars, useToast } from './common';
import { SolutionView } from './Results';

function staleItems(b: Build, items: ReturnType<typeof useStore>['items']): string[] {
  const fp = b.savedResult?.inventoryFingerprint;
  if (!fp) return [];
  const used = new Set(b.savedResult!.solutions.flatMap((s) => s.pieces.map((p) => p.itemId).filter(Boolean) as string[]));
  const out: string[] = [];
  for (const id of used) {
    const it = items.find((i) => i.id === id);
    if (!it) out.push('a piece was deleted');
    else if (fp[id] !== it.updatedAt) out.push(`${it.name} changed`);
  }
  return out;
}

export function Builds({ go }: { go: (v: string) => void }) {
  const S = useStore();
  const { toast, node } = useToast();
  const cls = S.settings.activeClass;
  const mine = S.builds.filter((b) => b.classType === cls).sort((a, b) => b.updatedAt - a.updatedAt);
  const [cmp, setCmp] = useState<string[]>([]);
  const [view, setView] = useState<string | null>(null);
  const cmpBuilds = cmp.map((id) => S.builds.find((b) => b.id === id)).filter(Boolean) as Build[];
  const viewing = S.builds.find((b) => b.id === view);

  return (
    <div className="page">
      <div className="page-head">
        <div><span className="eyebrow">{classLabel(cls)} · Saved Builds</span><h1>{mine.length} build{mine.length === 1 ? '' : 's'}</h1>
          <span className="small muted">A build shows here with stats once you click "Save result to build" on the Results page. Saved results never change on their own. If armor they use changes, you will see a notice and can re-run.</span>
          <BarLegend target /></div>
        <button className="btn" disabled={!mine.length} onClick={async () => toast(await saveFile(`d2-builds-${cls}.json`, buildsToJson(mine)))}>Export builds</button>
      </div>
      {mine.length === 0 && <div className="empty"><h3>No builds yet</h3><button className="btn primary" onClick={() => go('planner')}>Open the Build Planner</button></div>}
      <div className="grid grid-2">
        {mine.map((b) => {
          const sr = b.savedResult;
          const best = sr?.solutions[0];
          const stale = staleItems(b, S.items);
          const ex = b.exotic.kind === 'exotic' ? exoticByHash.get(b.exotic.exoticHash)?.name : null;
          return (
            <section key={b.id} className="panel">
              <div className="panel-head">
                <div className="stack" style={{ gap: 2 }}>
                  <h3>{b.name}</h3>
                  <span className="small muted">{ex ?? 'No Exotic'} · {b.sets.requirements.map((r) => `${r.pieces}pc ${setByHash.get(r.setHash)?.name}`).join(' + ') || 'flexible sets'}</span>
                </div>
                <label className="check small"><input id={`cmp-${b.id}`} type="checkbox" checked={cmp.includes(b.id)} onChange={(e) => setCmp(e.target.checked ? [...cmp, b.id].slice(-2) : cmp.filter((x) => x !== b.id))} /> Compare</label>
              </div>
              <div className="small muted">{STAT_IDS.filter((s) => b.stats[s].priority != null).sort((x, y) => b.stats[x].priority! - b.stats[y].priority!).map((s) => `${priorityLabel(b.stats[s].priority)} ${statLabel(s)} ${b.stats[s].target}`).join(' · ') || 'No priorities set'}</div>
              {best ? (
                <>
                  <span className="small">Saved {MODE_LABELS[sr!.mode]} result · {new Date(sr!.createdAt).toLocaleDateString()} · {best.newPieceCount} new drop{best.newPieceCount === 1 ? '' : 's'}</span>
                  <StatBars current={best.totalsCurrentMw.map((x) => Math.max(0, Math.min(200, x)))} potential={best.totals.map((x) => Math.max(0, Math.min(200, x)))} scale={200} targets={STAT_IDS.map((s) => b.stats[s].target)} compact />
                </>
              ) : <span className="small faint">No saved result. Run an optimization and choose “Save result to build”.</span>}
              {stale.length > 0 && <div className="notice warn small"><span>Inventory changed since this result was saved: {stale.slice(0, 3).join(', ')}{stale.length > 3 ? '…' : ''}.</span></div>}
              <div className="row">
                <button className="btn small primary" onClick={() => { S.setSettings({ activeBuildId: b.id }); go('planner'); }}>Open</button>
                {best && <button className="btn small" onClick={() => setView(view === b.id ? null : b.id)}>{view === b.id ? 'Hide result' : 'View result'}</button>}
                <button className="btn small" onClick={() => { const nb = { ...structuredClone(b), id: uid(), name: `${b.name} (copy)`, createdAt: Date.now(), updatedAt: Date.now() }; S.saveBuild(nb); toast('Build duplicated.'); }}>Duplicate</button>
                {stale.length > 0 && <button className="btn small" onClick={() => { S.setSettings({ activeBuildId: b.id }); go('planner'); }}>Recalculate</button>}
                <ConfirmButton className="btn small ghost" label="Delete" confirmLabel="Delete build?" onConfirm={() => S.deleteBuild(b.id)} />
              </div>
            </section>
          );
        })}
      </div>
      {viewing?.savedResult?.solutions[0] && (
        <div className="stack">
          <h2>{viewing.name} — saved result</h2>
          <SolutionView sol={viewing.savedResult.solutions[0]} res={{ mode: viewing.savedResult.mode, baseline: null }} build={viewing} />
        </div>
      )}
      {cmpBuilds.length === 2 && (
        <section className="panel">
          <div className="panel-head"><h3>Side by side</h3><button className="btn small ghost" onClick={() => setCmp([])}>Clear</button></div>
          <div className="scroll-x">
            <table>
              <thead><tr><th>Stat</th>{cmpBuilds.map((b) => <th key={b.id} className="n">{b.name}</th>)}<th className="n">Difference</th></tr></thead>
              <tbody>
                {STAT_DISPLAY.map((s) => {
                  const k = STAT_IDS.indexOf(s);
                  const v = cmpBuilds.map((b) => b.savedResult?.solutions[0]?.statLines[k].value);
                  return <tr key={s}><td>{statLabel(s)}</td>{v.map((x, i) => <td key={i} className="n">{x ?? '—'}</td>)}<td className="n">{v[0] != null && v[1] != null ? `${v[1] - v[0] > 0 ? '+' : ''}${v[1] - v[0]}` : '—'}</td></tr>;
                })}
                <tr><td>New drops</td>{cmpBuilds.map((b) => <td key={b.id} className="n">{b.savedResult?.solutions[0]?.newPieceCount ?? '—'}</td>)}<td /></tr>
                <tr><td>Set bonuses</td>{cmpBuilds.map((b) => <td key={b.id} className="n small">{b.savedResult?.solutions[0]?.activeSetBonuses.filter((x) => x.twoPiece).map((x) => `${setByHash.get(x.setHash)?.name} ${x.fourPiece ? '4' : '2'}pc`).join(', ') || '—'}</td>)}<td /></tr>
              </tbody>
            </table>
          </div>
          {cmpBuilds.some((b) => !b.savedResult) && <span className="small muted">Save a result to each build to compare stats.</span>}
        </section>
      )}
      {node}
    </div>
  );
}
