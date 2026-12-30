import { useMemo, useState } from 'react';
import { ARCHETYPES, ARMOR_SETS, classLabel, MW_MAX, slotLabel, STAT_DISPLAY, statLabel } from '../engine/gameData';
import { newItem, uid } from '../engine/factory';
import { currentItemStats, potentialItemStats, sum } from '../engine/stats';
import { ArmorItem, SLOT_IDS, STAT_IDS } from '../engine/types';
import { EXAMPLE_NOTE, useStore } from '../store/store';
import { duplicateInfo, itemKey } from '../engine/duplicates';
import { BarLegend, ItemCard } from './common';
import { ItemEditor } from './ItemEditor';
import { DimImport } from './DimImport';
import { useToast } from './common';
import { armorWorkbook } from '../store/armorExport';
import { saveFile } from '../store/io';

type Filter = { q: string; slot: string; set: string; arch: string; tert: string; tuned: string; tier: string; rarity: string; flag: string; sort: string };
const EMPTY: Filter = { q: '', slot: '', set: '', arch: '', tert: '', tuned: '', tier: '', rarity: '', flag: '', sort: 'slot' };

export function Inventory() {
  const S = useStore();
  const cls = S.settings.activeClass;
  const [f, setF] = useState<Filter>(EMPTY);
  const [editing, setEditing] = useState<ArmorItem | null>(null);
  const [importing, setImporting] = useState(false);
  const { toast, node } = useToast();
  const mine = S.items.filter((i) => i.classType === cls);
  const dups = useMemo(() => duplicateInfo(mine), [mine]);

  const shown = useMemo(() => {
    const q = f.q.trim().toLowerCase();
    const list = mine.filter((i) =>
      (!q || i.name.toLowerCase().includes(q) || (i.notes ?? '').toLowerCase().includes(q)) &&
      (!f.slot || i.slot === f.slot) && (!f.set || String(i.setHash) === f.set) && (!f.arch || i.archetype === f.arch) &&
      (!f.tert || i.tertiary === f.tert) && (!f.tuned || i.tunedStat === f.tuned) && (!f.tier || String(i.tier) === f.tier) &&
      (!f.rarity || i.rarity === f.rarity) &&
      (!f.flag || (f.flag === 'favorite' && i.favorite) || (f.flag === 'locked' && i.locked) || (f.flag === 'unmw' && i.masterworkLevel < MW_MAX) || (f.flag === 'wishlist' && i.status === 'hypothetical') || (f.flag === 'owned' && i.status === 'owned') ||
        (f.flag === 'exact' && (dups.get(i.id)?.exact ?? 0) > 1) || (f.flag === 'extra' && (dups.get(i.id)?.exact ?? 0) > 1 && !dups.get(i.id)?.keep) || (f.flag === 'copies' && (dups.get(i.id)?.copies ?? 0) > 1)));
    const tot = (i: ArmorItem) => sum(currentItemStats(i).total);
    const cmp: Record<string, (a: ArmorItem, b: ArmorItem) => number> = {
      slot: (a, b) => SLOT_IDS.indexOf(a.slot) - SLOT_IDS.indexOf(b.slot) || Number(b.rarity === 'exotic') - Number(a.rarity === 'exotic') || a.name.localeCompare(b.name),
      name: (a, b) => a.name.localeCompare(b.name),
      total: (a, b) => tot(b) - tot(a),
      recent: (a, b) => b.updatedAt - a.updatedAt,
      ...Object.fromEntries(STAT_IDS.map((s, k) => [s, (a: ArmorItem, b: ArmorItem) => potentialItemStats(b).total[k] - potentialItemStats(a).total[k]])),
    };
    const sorted = list.sort(cmp[f.sort] ?? cmp.slot);
    // keep copies of the same item next to each other when looking at duplicates
    return ['exact', 'extra', 'copies'].includes(f.flag) ? sorted.sort((a, b) => itemKey(a).localeCompare(itemKey(b))) : sorted;
  }, [mine, f, dups]);

  const usedSets = ARMOR_SETS.filter((s) => mine.some((i) => i.setHash === s.hash));
  const field = (k: keyof Filter, label: string, opts: [string, string][]) => (
    <label className="field">{label}
      <select id={`inv-${k}`} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })}>
        <option value="">Any</option>
        {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
  const needMw = mine.filter((i) => i.status === 'owned' && i.masterworkLevel < MW_MAX).length;
  const hasExamples = mine.some((i) => i.notes === EXAMPLE_NOTE);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <span className="eyebrow">{classLabel(cls)} · Armor Inventory</span>
          <h1>{mine.length} pieces</h1>
          {(() => { const extra = [...dups.values()].filter((d) => d.exact > 1 && !d.keep).length; return extra ? <button className="chip warn" style={{ alignSelf: 'start' }} onClick={() => setF({ ...EMPTY, flag: 'extra' })}>{extra} extra identical cop{extra === 1 ? 'y' : 'ies'} — show</button> : null; })()}
          <span className="muted small">{needMw ? `${needMw} owned piece${needMw === 1 ? '' : 's'} not fully masterworked — faded bars show what masterworking adds.` : 'All owned pieces are fully masterworked.'}</span>
        </div>
        <div className="row">
          <button className="btn" disabled={!S.items.length} title="Excel workbook of your Legendary armor: for each class a roll grid (archetype × tertiary per slot) and a list grouped by set, then primary, secondary and tertiary stat; plus a per-set summary and every armor set's 2- and 4-piece bonuses" onClick={async () => toast(await saveFile(`d2-armor-by-set-${new Date().toLocaleDateString('en-CA')}.xlsx`, armorWorkbook(S.items)))}>Export spreadsheet</button>
          <button className="btn" onClick={() => setImporting(true)}>Import from DIM</button>
          <button className="btn primary" onClick={() => setEditing(newItem({ classType: cls, slot: 'helmet' }))}>Add armor</button>
        </div>
      </div>
      {S.saveFile.status === 'needsPermission' && (
        <div className="notice warn"><span>Your save file <b>{S.saveFile.name}</b> needs permission again before changes are written to it.</span><button className="btn small" onClick={async () => toast(await S.reconnectSaveFile())}>Reconnect save file</button></div>
      )}
      {S.saveFile.supported && S.saveFile.status === 'none' && mine.length > 0 && !hasExamples && (
        <div className="notice"><span>Your armor is stored in this browser only. Link a save file to keep it in a file on your PC that updates automatically.</span><button className="btn small" onClick={async () => toast(await S.linkNewSaveFile())}>Link save file</button></div>
      )}
      {hasExamples && (
        <div className="notice">
          <span>These are <b>example</b> pieces so you can try the planner. Remove them when you import or add your own armor.</span>
          <button className="btn small" onClick={S.removeExamples}>Remove examples</button>
        </div>
      )}
      <div className="panel">
        <div className="form-grid">
          <label className="field" style={{ gridColumn: 'span 2' }}>Search<input id="inv-q" type="search" placeholder="Name or note" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /></label>
          {field('slot', 'Slot', SLOT_IDS.map((s) => [s, slotLabel(s)]))}
          {field('rarity', 'Rarity', [['legendary', 'Legendary'], ['exotic', 'Exotic']])}
          {field('set', 'Set', usedSets.map((s) => [String(s.hash), s.name]))}
          {field('arch', 'Archetype', ARCHETYPES.map((a) => [a.id, a.label]))}
          {field('tert', 'Tertiary', STAT_DISPLAY.map((s) => [s, statLabel(s)]))}
          {field('tuned', 'Tuned stat', STAT_DISPLAY.map((s) => [s, statLabel(s)]))}
          {field('tier', 'Tier', ['5', '4', '3', '2', '1'].map((t) => [t, `Tier ${t}`]))}
          {field('flag', 'Show', [['favorite', 'Favorites'], ['locked', 'Locked'], ['unmw', 'Not fully masterworked'], ['owned', 'Owned only'], ['wishlist', 'Wishlist only'], ['copies', 'Items with several copies'], ['exact', 'Exact duplicates'], ['extra', 'Extra copies only']])}
          <label className="field">Sort
            <select id="inv-sort" value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value })}>
              <option value="slot">Slot</option><option value="name">Name</option><option value="total">Total stats</option><option value="recent">Recently edited</option>
              {STAT_DISPLAY.map((s) => <option key={s} value={s}>{statLabel(s)} (potential)</option>)}
            </select>
          </label>
        </div>
        <div className="spread">
          <span className="small muted">Showing {shown.length} of {mine.length}</span>
          <div className="row"><BarLegend />{JSON.stringify(f) !== JSON.stringify(EMPTY) && <button className="btn small ghost" onClick={() => setF(EMPTY)}>Clear filters</button>}</div>
        </div>
      </div>
      {mine.length === 0 ? (
        <div className="empty">
          <h3>No {classLabel(cls)} armor yet</h3>
          <span>Import your armor from a DIM CSV export, or add pieces with dropdowns: set, archetype, tertiary, tuned stat and masterwork level.</span>
          <div className="row"><button className="btn primary" onClick={() => setImporting(true)}>Import from DIM</button><button className="btn" onClick={() => setEditing(newItem({ classType: cls, slot: 'helmet' }))}>Add a piece</button></div>
        </div>
      ) : (
        <div className="items">
          {shown.map((i) => (
            <ItemCard key={i.id} item={i}
              onEdit={() => setEditing(i)}
              onDuplicate={() => setEditing({ ...i, id: uid(), locked: false, bungie: undefined, createdAt: Date.now(), updatedAt: Date.now() })}
              onDelete={() => { const t = S.removeItemsEverywhere([i.id]); if (t.length) toast(`Also unlocked it from: ${t.join(', ')}`); }}
              onToggle={(fld) => S.saveItem({ ...i, [fld]: !i[fld] })} dup={dups.get(i.id)} />
          ))}
        </div>
      )}
      {importing && <DimImport onClose={() => setImporting(false)} onDone={(m) => { setImporting(false); toast(m); }} />}
      {node}
      {editing && (
        <ItemEditor initial={editing} knownPerks={[...new Set(S.items.flatMap((i) => i.exoticPerks ?? []))].sort()} onClose={() => setEditing(null)} onSave={(it) => {
          const old = S.items.find((x) => x.id === it.id);
          if (old?.locked && it.locked) { /* allow edits only via unlock */ }
          S.saveItem(it); setEditing(null);
          if (it.classType !== cls) S.setSettings({ activeClass: it.classType });
        }} />
      )}
    </div>
  );
}
