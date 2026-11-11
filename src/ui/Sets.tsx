import { useMemo, useState } from 'react';
import { ARMOR_SETS, ArmorSetDef, classLabel, SET_META, slotLabel, TAG_CATEGORIES } from '../engine/gameData';
import { CLASS_IDS, SLOT_IDS } from '../engine/types';
import { useStore } from '../store/store';
import { useActiveBuild } from './Planner';

const GROUPS: { id: string; label: string }[] = [{ id: 'damage', label: 'Damage' }, { id: 'survivability', label: 'Survivability' }, { id: 'regeneration', label: 'Regeneration' }, { id: 'utility', label: 'Utility' }];
const tagLabel = new Map(TAG_CATEGORIES.map((t) => [t.id, t.label]));
const sourceKind = (s: ArmorSetDef) => /raid/i.test(s.source) ? 'Raid' : /dungeon/i.test(s.source) ? 'Dungeon' : /destination/i.test(s.source) || /Exploring/i.test(s.source) ? 'Destination' : /Trials|Iron Banner|Crucible|Glory/i.test(s.source) ? 'PvP' : /Gambit/i.test(s.source) ? 'Gambit' : /strike|Vanguard/i.test(s.source) ? 'Vanguard Ops' : 'Other';

export function SetsDb() {
  const S = useStore();
  const [build, saveBuild] = useActiveBuild();
  const [q, setQ] = useState('');
  const [cls, setCls] = useState('');
  const [src, setSrc] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [piece, setPiece] = useState<'' | '2' | '4'>('');
  const [group, setGroup] = useState('');
  const [sort, setSort] = useState<'name' | 'source' | 'favorite'>('favorite');
  const [sel, setSel] = useState<number | null>(null);
  const fav = new Set(S.settings.favoriteSets);
  const kinds = [...new Set(ARMOR_SETS.map(sourceKind))].sort();

  const list = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return ARMOR_SETS.filter((s) => {
      const pieces = piece === '2' ? [s.twoPiece] : piece === '4' ? [s.fourPiece] : [s.twoPiece, s.fourPiece];
      const ptags = new Set(pieces.flatMap((p) => p.tags));
      return (!ql || s.name.toLowerCase().includes(ql) || s.twoPiece.name.toLowerCase().includes(ql) || s.fourPiece.name.toLowerCase().includes(ql) || s.twoPiece.description.toLowerCase().includes(ql) || s.fourPiece.description.toLowerCase().includes(ql))
        && (!cls || s.classes.includes(cls as never)) && (!src || sourceKind(s) === src)
        && tags.every((t) => ptags.has(t))
        && (!group || TAG_CATEGORIES.some((t) => t.group === group && ptags.has(t.id)));
    }).sort((a, b) => sort === 'favorite' ? Number(fav.has(b.hash)) - Number(fav.has(a.hash)) || a.name.localeCompare(b.name) : sort === 'source' ? a.source.localeCompare(b.source) || a.name.localeCompare(b.name) : a.name.localeCompare(b.name));
  }, [q, cls, src, tags, piece, group, sort, S.settings.favoriteSets]);

  const selected = ARMOR_SETS.find((s) => s.hash === sel) ?? null;
  const toggleFav = (h: number) => S.setSettings({ favoriteSets: fav.has(h) ? [...fav].filter((x) => x !== h) : [...fav, h] });

  return (
    <div className="page">
      <div className="page-head">
        <div><span className="eyebrow">Armor Set Database</span><h1>{SET_META.setCount} Armor 3.0 sets</h1>
          <span className="small muted">Official bonus text from the Bungie manifest {SET_META.manifestVersion.split('-')[0]} · verified {SET_META.generatedAt}. Community numbers are labelled separately and shown as Not verified when unknown.</span></div>
      </div>
      <div className="panel">
        <div className="form-grid">
          <label className="field" style={{ gridColumn: 'span 2' }}>Search<input id="set-q" type="search" placeholder="Set, bonus name or effect text" value={q} onChange={(e) => setQ(e.target.value)} /></label>
          <label className="field">Class<select id="set-cls" value={cls} onChange={(e) => setCls(e.target.value)}><option value="">Any</option>{CLASS_IDS.map((c) => <option key={c} value={c}>{classLabel(c)}</option>)}</select></label>
          <label className="field">Source<select id="set-src" value={src} onChange={(e) => setSrc(e.target.value)}><option value="">Any</option>{kinds.map((k) => <option key={k}>{k}</option>)}</select></label>
          <label className="field">Bonus<select id="set-piece" value={piece} onChange={(e) => setPiece(e.target.value as '' | '2' | '4')}><option value="">2- or 4-piece</option><option value="2">2-piece only</option><option value="4">4-piece only</option></select></label>
          <label className="field">Category<select id="set-group" value={group} onChange={(e) => setGroup(e.target.value)}><option value="">Any</option>{GROUPS.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}</select></label>
          <label className="field">Sort<select id="set-sort" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}><option value="favorite">Favorites first</option><option value="name">Name</option><option value="source">Source</option></select></label>
        </div>
        <div className="row">{TAG_CATEGORIES.map((t) => <button key={t.id} className="chip" aria-pressed={tags.includes(t.id)} onClick={() => setTags(tags.includes(t.id) ? tags.filter((x) => x !== t.id) : [...tags, t.id])}>{t.label}</button>)}</div>
        <span className="small muted">{list.length} shown</span>
      </div>

      {selected && (
        <section className="panel" aria-label="Set details">
          <div className="panel-head">
            <div className="stack" style={{ gap: 2 }}><span className="eyebrow">{selected.source}</span><h2>{selected.name}</h2></div>
            <div className="row">
              <button className="icon-btn" aria-pressed={fav.has(selected.hash)} onClick={() => toggleFav(selected.hash)} title="Favorite">★</button>
              {build && selected.classes.includes(build.classType) && <>
                <button className="btn small" onClick={() => saveBuild({ ...build, sets: { ...build.sets, mode: 'fourPiece', requirements: [{ setHash: selected.hash, pieces: 4 }] } })}>Require 4-piece in “{build.name}”</button>
                <button className="btn small" onClick={() => saveBuild({ ...build, sets: { ...build.sets, mode: build.sets.requirements.length && build.sets.mode !== 'fourPiece' ? 'twoPlusTwo' : 'custom', requirements: [...build.sets.requirements.filter((r) => r.setHash !== selected.hash && r.pieces === 2).slice(0, 1), { setHash: selected.hash, pieces: 2 }] } })}>Require 2-piece</button>
              </>}
              <button className="btn small ghost" onClick={() => setSel(null)}>Close</button>
            </div>
          </div>
          <div className="grid grid-2">
            {[selected.twoPiece, selected.fourPiece].map((p) => (
              <div key={p.pieces} className="stack">
                <span className="eyebrow">{p.pieces}-piece · official text</span>
                <h3>{p.name}</h3>
                <p style={{ margin: 0, maxWidth: '65ch' }}>{p.description}</p>
                <div className="row">{p.tags.map((t) => <span key={t} className="chip">{tagLabel.get(t)}</span>)}</div>
                <table>
                  <tbody>
                    {(() => {
                      const rows = selected.community.filter((c) => c.piece === p.pieces);
                      const fields = ['Numerical values', 'Duration', 'Stack limit', 'Internal cooldown', 'Activation', 'PvE behaviour', 'PvP behaviour'];
                      return fields.map((f) => {
                        const hit = f === 'Numerical values' ? rows[0] : undefined;
                        return <tr key={f}><td className="muted small">{f}</td><td className="small">{f === 'Numerical values' && hit ? <>{hit.value} <span className="chip warn">{hit.status}</span></> : <span className="faint">Not verified</span>}</td></tr>;
                      });
                    })()}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
          <div className="stack small">
            <span className="eyebrow">Availability</span>
            <div className="scroll-x"><table><thead><tr><th>Class</th>{SLOT_IDS.map((s) => <th key={s}>{slotLabel(s)}</th>)}</tr></thead>
              <tbody>{selected.classes.map((c) => <tr key={c}><td>{classLabel(c)}</td>{SLOT_IDS.map((s) => <td key={s}>{selected.slotsByClass[c]?.includes(s) ? '✓' : '—'}</td>)}</tr>)}</tbody></table></div>
            <span className="eyebrow">Sources & verification</span>
            <ul className="plain">
              <li>Bonus names and descriptions: Bungie manifest (DestinyEquipableItemSetDefinition / DestinySandboxPerkDefinition), {selected.verification.manifestVersion}.</li>
              <li>Source: {selected.source} — {selected.sourceStatus === 'official' ? 'official collectible source' : selected.sourceStatus === 'community-conflict' ? 'community sources disagree' : 'community-reported'}{selected.sourceRefs.length ? ` (${selected.sourceRefs.join('; ')})` : ''}.</li>
              {selected.community.map((c, i) => <li key={i}>{c.piece}-piece: {c.value} — {c.source} ({c.status}).</li>)}
              <li>Set hash {selected.hash} · last verified {selected.verification.lastVerified} · numeric details: {selected.verification.numericDetails}.</li>
              <li>Effect tags are derived automatically from the official text by keyword rules; they describe what a bonus does, not how strong it is.</li>
            </ul>
          </div>
        </section>
      )}

      <div className="sets">
        {list.map((s) => (
          <div key={s.hash} className="set-card" role="button" tabIndex={0} aria-selected={s.hash === sel} onClick={() => setSel(s.hash)} onKeyDown={(e) => { if (e.key === 'Enter') setSel(s.hash); }}>
            <div className="spread">
              <b style={{ font: '600 1.05rem var(--font-display)' }}>{s.name}</b>
              <button className="icon-btn" aria-pressed={fav.has(s.hash)} title="Favorite" onClick={(e) => { e.stopPropagation(); toggleFav(s.hash); }}>★</button>
            </div>
            <span className="small muted">{s.source}{s.sourceStatus !== 'official' ? <span className="faint"> · {s.sourceStatus === 'community-conflict' ? 'sources disagree' : 'community'}</span> : null}</span>
            <div className="bonus">
              <span className="pc">2pc</span><span><b>{s.twoPiece.name}.</b> {s.twoPiece.description}</span>
              <span className="pc">4pc</span><span><b>{s.fourPiece.name}.</b> {s.fourPiece.description}</span>
            </div>
            <div className="row">{s.tags.slice(0, 6).map((t) => <span key={t} className="chip">{tagLabel.get(t)}</span>)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
