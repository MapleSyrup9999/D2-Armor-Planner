import { useMemo, useState } from 'react';
import { classLabel, setByHash, slotLabel, statLabel } from '../engine/gameData';
import { ArmorItem, CLASS_IDS } from '../engine/types';
import { archetypeLabel, DimParse, parseDimArmorCsv, planDimMerge } from '../store/dim';
import { useStore } from '../store/store';

type Tab = 'new' | 'updated' | 'attention' | 'skipped' | 'missing';

export function DimImport({ onClose, onDone }: { onClose: () => void; onDone: (msg: string) => void }) {
  const S = useStore();
  const [parsed, setParsed] = useState<DimParse | null>(null);
  const [fileName, setFileName] = useState('');
  const [skipJunk, setSkipJunk] = useState(true);
  const [removeMissing, setRemoveMissing] = useState(true);
  const [tab, setTab] = useState<Tab>('new');
  const [drag, setDrag] = useState(false);

  const load = (text: string, name: string) => { setParsed(parseDimArmorCsv(text)); setFileName(name); setTab('new'); };
  const readFile = (f?: File | null) => { if (!f) return; const r = new FileReader(); r.onload = () => load(String(r.result), f.name); r.readAsText(f); };

  const plan = useMemo(() => parsed ? planDimMerge(S.items, parsed.ok.map((r) => r.item!), { skipJunk, rows: parsed.rows }) : null, [parsed, S.items, skipJunk]);
  const warned = parsed?.ok.filter((r) => r.warnings.length) ?? [];
  const byClass = (list: ArmorItem[]) => CLASS_IDS.map((c) => `${list.filter((i) => i.classType === c).length} ${classLabel(c)}`).join(' · ');

  const apply = () => {
    if (!plan) return;
    S.saveItems([...plan.added, ...plan.updated.map((u) => u.after)]);
    const removable = plan.missing.filter((i) => !i.locked);
    const touched = removeMissing && removable.length ? S.removeItemsEverywhere(removable.map((i) => i.id)) : [];
    const imported = [...plan.added, ...plan.updated.map((u) => u.after)];
    if (imported.length && !imported.some((i) => i.classType === S.settings.activeClass)) S.setSettings({ activeClass: imported[0].classType });
    onDone(`DIM import: ${plan.added.length} added, ${plan.updated.length} updated${removeMissing && removable.length ? `, ${removable.length} removed` : ''}${touched.length ? `. Unlocked removed pieces from: ${touched.join(', ')}` : ''}.${S.saveFile.status === 'linked' ? ` Saved to ${S.saveFile.name}.` : ''}`);
  };

  const row = (it: ArmorItem, extra?: string) => (
    <tr key={it.id}>
      <td>{it.name}{it.rarity === 'exotic' ? <span className="chip exotic" style={{ marginLeft: 6 }}>Exotic</span> : null}</td>
      <td className="small">{classLabel(it.classType)} · {slotLabel(it.slot)}</td>
      <td className="small">{it.setHash != null ? setByHash.get(it.setHash)?.name : it.rarity === 'exotic' ? '—' : 'No set'}</td>
      <td className="small">{archetypeLabel(it.archetype)} · {it.tertiary ? statLabel(it.tertiary) : '—'}{it.tunedStat ? ` · tuned ${statLabel(it.tunedStat)}` : ''}</td>
      <td className="n">T{it.tier}</td>
      <td className="n">MW {it.masterworkLevel}</td>
      {extra !== undefined && <td className="small muted">{extra}</td>}
    </tr>
  );

  return (
    <div className="modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ width: 'min(980px, 100%)' }}>
        <div className="spread">
          <div className="stack" style={{ gap: 2 }}><span className="eyebrow">Import</span><h2>Armor from DIM</h2></div>
          <button className="btn ghost" onClick={onClose}>Close</button>
        </div>

        {!parsed && (
          <>
            <ol className="plain small" style={{ paddingLeft: '1.2em' }}>
              <li>In DIM, open <b>Organizer</b> and choose <b>Armor</b>.</li>
              <li>Click <b>CSV</b> to download <span className="num">destiny-armor.csv</span>. It covers all characters and your vault.</li>
              <li>Drop that file here. You'll review everything before it's saved.</li>
            </ol>
            <label className="empty" style={{ cursor: 'pointer', borderColor: drag ? 'var(--accent)' : undefined }}
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); readFile(e.dataTransfer.files?.[0]); }}>
              <b>Drop destiny-armor.csv here</b>
              <span className="btn primary">Choose file…</span>
              <input id="dim-file" type="file" accept=".csv,text/csv" hidden onChange={(e) => readFile(e.target.files?.[0])} />
            </label>
            <span className="small faint">Pieces are matched to your inventory by their Bungie instance id, so importing again updates them instead of adding duplicates. Armor set membership comes from Bungie's manifest by item hash, so older look-alike armor without set bonuses is not mislabelled.</span>
          </>
        )}

        {parsed && parsed.headerProblems.length > 0 && (
          <div className="notice bad"><div className="stack"><b>{fileName} can't be imported</b><ul className="plain">{parsed.headerProblems.map((p, i) => <li key={i}>{p}</li>)}</ul>
            <button className="btn small" style={{ alignSelf: 'start' }} onClick={() => setParsed(null)}>Choose another file</button></div></div>
        )}

        {parsed && plan && !parsed.headerProblems.length && (
          <>
            <div className="kpis">
              <div className="kpi"><span className="eyebrow">New pieces</span><b>{plan.added.length}</b><span className="small muted">{byClass(plan.added)}</span></div>
              <div className="kpi"><span className="eyebrow">Updated</span><b>{plan.updated.length}</b><span className="small muted">{plan.unchanged} unchanged{plan.lockedSkipped.length ? ` · ${plan.lockedSkipped.length} locked, left alone` : ''}</span></div>
              <div className="kpi"><span className="eyebrow">Need attention</span><b>{parsed.invalid.length + warned.length}</b><span className="small muted">{parsed.invalid.length} not importable · {warned.length} with notes</span></div>
              <div className="kpi"><span className="eyebrow">Skipped</span><b>{parsed.skipped.length}</b><span className="small muted">Mostly older Armor 2.0</span></div>
            </div>
            <div className="row">
              <div className="seg" role="tablist">
                {([['new', `New (${plan.added.length})`], ['updated', `Updated (${plan.updated.length})`], ['attention', `Attention (${parsed.invalid.length + warned.length})`], ['skipped', `Skipped (${parsed.skipped.length})`], ['missing', `Not in DIM (${plan.missing.length})`]] as [Tab, string][]).map(([t, l]) => <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{l}</button>)}
              </div>
            </div>
            <div className="scroll-x" style={{ maxHeight: 380, overflowY: 'auto' }}>
              <table>
                {tab === 'new' && <tbody>{plan.added.slice(0, 400).map((it) => row(it))}</tbody>}
                {tab === 'updated' && <tbody>{plan.updated.map((u) => row(u.after, u.changes.join(', ')))}</tbody>}
                {tab === 'attention' && <tbody>
                  {parsed.invalid.map((r) => <tr key={r.line}><td>{r.name}<div className="faint small">row {r.line}</div></td><td colSpan={6} className="small"><span className="chip bad">Not imported</span> {r.problems.join(' ')}</td></tr>)}
                  {warned.map((r) => <tr key={r.line}><td>{r.name}<div className="faint small">row {r.line}</div></td><td colSpan={6} className="small"><span className="chip warn">Imported</span> {r.warnings.join(' ')}</td></tr>)}
                </tbody>}
                {tab === 'skipped' && <tbody>{parsed.skipped.slice(0, 400).map((s) => <tr key={s.line}><td>{s.name || '(no name)'}</td><td className="small muted">{s.reason}</td></tr>)}</tbody>}
                {tab === 'missing' && <tbody>{plan.missing.map((it) => row(it, 'In your planner from an earlier import, not in this DIM export'))}</tbody>}
              </table>
              {tab === 'new' && plan.added.length > 400 && <span className="small faint">Showing the first 400.</span>}
            </div>
            <label className="check"><input id="dim-junk" type="checkbox" checked={skipJunk} onChange={(e) => setSkipJunk(e.target.checked)} /> Skip pieces tagged “junk” in DIM</label>
            {plan.missing.length > 0 && (() => {
              const locked = plan.missing.filter((i) => i.locked).length;
              const n = plan.missing.length - locked;
              const builds = S.builds.filter((b) => plan.missing.some((i) => Object.values(b.pinned).includes(i.id) || (b.exotic.kind === 'exotic' && b.exotic.pinnedItemId === i.id))).map((b) => b.name);
              return (
                <div className="stack" style={{ gap: 4 }}>
                  {n > 0 && <label className="check"><input id="dim-missing" type="checkbox" checked={removeMissing} onChange={(e) => setRemoveMissing(e.target.checked)} /> Remove the {n} piece{n === 1 ? '' : 's'} no longer in DIM (dismantled or deleted since your last import)</label>}
                  {locked > 0 && <span className="small muted">{locked} locked piece{locked === 1 ? ' is' : 's are'} not in DIM but will be kept. Unlock in Inventory to remove.</span>}
                  {builds.length > 0 && removeMissing && <span className="small muted">These builds lock a removed piece and will have that slot unlocked: {builds.join(', ')}. Their saved results will show as out of date.</span>}
                </div>
              );
            })()}
            <span className="small faint">Kept from your planner: favorites, locks, notes, and mods on pieces marked “keep these mods”. DIM's “favorite” tag also marks a piece as a favorite.</span>
            <span className="small faint">{S.saveFile.status === 'linked' ? `After import, everything is written to your save file ${S.saveFile.name}.` : S.saveFile.supported ? 'Tip: link a save file in Settings so imported armor is also written to a file on your PC.' : 'Imported armor is stored in this browser. Use Settings → Save backup to keep a file copy.'}</span>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="btn ghost" onClick={() => setParsed(null)}>Choose another file</button>
              <button className="btn primary" disabled={!plan.added.length && !plan.updated.length && !(removeMissing && plan.missing.length)} onClick={apply}>
                Import {plan.added.length + plan.updated.length} piece{plan.added.length + plan.updated.length === 1 ? '' : 's'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
