import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ARMOR_SETS, ArmorSetDef, bestRank, classLabel, SET_META, SetBonusDef, slotLabel, TAG_CATEGORIES, TIER_ORDER, tierValue } from '../engine/gameData';
import { CLASS_IDS, SLOT_IDS } from '../engine/types';
import { useStore } from '../store/store';
import { useActiveBuild } from './Planner';

const GROUPS: { id: string; label: string }[] = [{ id: 'damage', label: 'Damage' }, { id: 'survivability', label: 'Survivability' }, { id: 'regeneration', label: 'Regeneration' }, { id: 'utility', label: 'Utility' }];
const tagLabel = new Map(TAG_CATEGORIES.map((t) => [t.id, t.label]));
const TIER_CLASS: Record<string, string> = { S: 'new', A: 'good', B: 'accent', C: '', D: 'warn', E: 'warn', F: 'bad' };
const TIER_MEANING: Record<string, string> = { S: 'game-warping or best-in-class', A: 'common pick, or best under some restrictions', B: 'strict downgrade or fairly niche', C: 'very niche', D: 'next to no endgame use', E: 'never picked for endgame', F: 'unnoticeable in PvE or PvP-only' };
export function TierChip({ p }: { p: SetBonusDef }) {
  const t = p.details?.aegis.tier;
  if (!t) return null;
  return <span className={`chip ${TIER_CLASS[t] ?? ''}`} title={`Aegis endgame tier ${t}: ${TIER_MEANING[t] ?? ''}${p.details?.aegis.rank ? ` (rank ${p.details.aegis.rank} of 112)` : ''}`}>{t}</span>;
}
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
  const [sort, setSort] = useState<'name' | 'source' | 'favorite' | 'tier'>('favorite');
  const [minTier, setMinTier] = useState('');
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
        && (!group || TAG_CATEGORIES.some((t) => t.group === group && ptags.has(t.id)))
        && (!minTier || pieces.some((p) => tierValue(p.details?.aegis.tier) <= tierValue(minTier)));
    }).sort((a, b) => sort === 'tier' ? bestRank(a) - bestRank(b) || a.name.localeCompare(b.name) : sort === 'favorite' ? Number(fav.has(b.hash)) - Number(fav.has(a.hash)) || a.name.localeCompare(b.name) : sort === 'source' ? a.source.localeCompare(b.source) || a.name.localeCompare(b.name) : a.name.localeCompare(b.name));
  }, [q, cls, src, tags, piece, group, sort, minTier, S.settings.favoriteSets]);

  const selected = ARMOR_SETS.find((s) => s.hash === sel) ?? null;
  // Details open in place, under the row of the card that was clicked. Opening one can close another further up
  // (and favoriting can re-sort the list), so pin the card where it was on screen, then scroll only as far as
  // needed to bring the details into view.
  const gridRef = useRef<HTMLDivElement>(null);
  const pin = useRef<{ hash: number; top: number } | null>(null);
  const cardOf = (h: number) => gridRef.current?.querySelector<HTMLElement>(`[data-set="${h}"]`) ?? null;
  const pinCard = (h: number) => { const c = cardOf(h); pin.current = c ? { hash: h, top: c.getBoundingClientRect().top } : null; };
  const open = (h: number) => { pinCard(h); setSel(h === sel ? null : h); };
  const close = () => { if (sel !== null) pinCard(sel); setSel(null); };
  const toggleFav = (h: number) => { if (h === sel) pinCard(h); S.setSettings({ favoriteSets: fav.has(h) ? [...fav].filter((x) => x !== h) : [...fav, h] }); };
  useLayoutEffect(() => {
    const p = pin.current;
    pin.current = null;
    const card = p && cardOf(p.hash);
    const scroller = gridRef.current?.closest<HTMLElement>('.main');
    if (!p || !card || !scroller) return;
    scroller.scrollTop += card.getBoundingClientRect().top - p.top;
    const view = scroller.getBoundingClientRect();
    const cardTop = card.getBoundingClientRect().top - view.top - 12;
    const panel = gridRef.current?.querySelector('.set-details');
    const below = panel ? panel.getBoundingClientRect().bottom - view.bottom + 12 : 0;
    const by = cardTop < 0 ? cardTop : Math.min(Math.max(below, 0), cardTop);
    if (by) scroller.scrollBy({ top: by, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [sel, S.settings.favoriteSets]);

  const details = selected && (
    <section className="panel set-details" aria-label={`${selected.name} details`}>
      <div className="panel-head">
        <div className="stack" style={{ gap: 2 }}><span className="eyebrow">{selected.source}</span><h2>{selected.name}</h2></div>
        <div className="row">
          <button className="icon-btn" aria-pressed={fav.has(selected.hash)} onClick={() => toggleFav(selected.hash)} title="Favorite">★</button>
          {build && selected.classes.includes(build.classType) && <>
            <button className="btn small" onClick={() => saveBuild({ ...build, sets: { ...build.sets, mode: 'fourPiece', requirements: [{ setHash: selected.hash, pieces: 4 }] } })}>Require 4-piece in “{build.name}”</button>
            <button className="btn small" onClick={() => saveBuild({ ...build, sets: { ...build.sets, mode: build.sets.requirements.length && build.sets.mode !== 'fourPiece' ? 'twoPlusTwo' : 'custom', requirements: [...build.sets.requirements.filter((r) => r.setHash !== selected.hash && r.pieces === 2).slice(0, 1), { setHash: selected.hash, pieces: 2 }] } })}>Require 2-piece</button>
          </>}
          <button className="btn small ghost" onClick={close}>Close</button>
        </div>
      </div>
      <div className="grid grid-2">
        {[selected.twoPiece, selected.fourPiece].map((p) => (
          <div key={p.pieces} className="stack">
            <span className="eyebrow">{p.pieces}-piece · official text</span>
            <h3>{p.name}</h3>
            <p style={{ margin: 0, maxWidth: '65ch' }}>{p.description}</p>
            <div className="row">{p.tags.map((t) => <span key={t} className="chip">{tagLabel.get(t)}</span>)}</div>
            {p.details ? <>
              <table>
                <tbody>
                  <tr><td className="muted small">Aegis tier</td><td className="small"><TierChip p={p} /> {TIER_MEANING[p.details.aegis.tier ?? ''] ?? ''}{p.details.aegis.rank ? <span className="faint"> · rank {p.details.aegis.rank} of 112</span> : null}</td></tr>
                  <tr><td className="muted small">Trigger</td><td className="small">{p.details.aegis.trigger || '—'}</td></tr>
                  <tr><td className="muted small">Effect</td><td className="small">{p.details.aegis.effect || '—'}</td></tr>
                  {p.details.aegis.notes && <tr><td className="muted small">Aegis's take</td><td className="small">{p.details.aegis.notes}</td></tr>}
                </tbody>
              </table>
              <span className="eyebrow">Exact values · Destiny Data Compendium</span>
              <p className="small" style={{ margin: 0, maxWidth: '65ch', whiteSpace: 'pre-line' }}>{p.details.compendiumText}</p>
              <span className="small faint">Numbers in [brackets] are PvP values. A ? in Aegis's text marks a value he hasn't confirmed.</span>
            </> : <span className="small faint">Numeric values: Not verified</span>}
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
          {(selected.twoPiece.details || selected.fourPiece.details) && <li>Exact values: {SET_META.valuesSources.compendium.label}. Tiers, triggers and effects: {SET_META.valuesSources.aegis.label}. Both read {SET_META.valuesVersion}; tiers rate how often an optimized endgame PvE loadout picks the bonus.</li>}
          <li>Set hash {selected.hash} · last verified {selected.verification.lastVerified} · numeric details: {selected.verification.numericDetails}.</li>
          <li>Effect tags are derived automatically from the official text by keyword rules; they describe what a bonus does, not how strong it is.</li>
        </ul>
      </div>
    </section>
  );

  return (
    <div className="page">
      <div className="page-head">
        <div><span className="eyebrow">Armor Set Database</span><h1>{SET_META.setCount} Armor 3.0 sets</h1>
          <span className="small muted">Official bonus text from the Bungie manifest {SET_META.manifestVersion.split('-')[0]} · verified {SET_META.generatedAt}. Exact values from the Destiny Data Compendium and endgame tiers (S–F) from Aegis's Endgame Analysis, {SET_META.valuesVersion}.</span></div>
      </div>
      <div className="panel">
        <div className="form-grid">
          <label className="field" style={{ gridColumn: 'span 2' }}>Search<input id="set-q" type="search" placeholder="Set, bonus name or effect text" value={q} onChange={(e) => setQ(e.target.value)} /></label>
          <label className="field">Class<select id="set-cls" value={cls} onChange={(e) => setCls(e.target.value)}><option value="">Any</option>{CLASS_IDS.map((c) => <option key={c} value={c}>{classLabel(c)}</option>)}</select></label>
          <label className="field">Source<select id="set-src" value={src} onChange={(e) => setSrc(e.target.value)}><option value="">Any</option>{kinds.map((k) => <option key={k}>{k}</option>)}</select></label>
          <label className="field">Bonus<select id="set-piece" value={piece} onChange={(e) => setPiece(e.target.value as '' | '2' | '4')}><option value="">2- or 4-piece</option><option value="2">2-piece only</option><option value="4">4-piece only</option></select></label>
          <label className="field">Category<select id="set-group" value={group} onChange={(e) => setGroup(e.target.value)}><option value="">Any</option>{GROUPS.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}</select></label>
          <label className="field">Sort<select id="set-sort" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}><option value="favorite">Favorites first</option><option value="tier">Aegis tier (best first)</option><option value="name">Name</option><option value="source">Source</option></select></label>
          <label className="field">Aegis tier<select id="set-tier" value={minTier} onChange={(e) => setMinTier(e.target.value)}><option value="">Any</option>{TIER_ORDER.slice(0, 4).map((t) => <option key={t} value={t}>{t === 'S' ? 'S only' : `${t} or better`}</option>)}</select></label>
        </div>
        <div className="row">{TAG_CATEGORIES.map((t) => <button key={t.id} className="chip" aria-pressed={tags.includes(t.id)} onClick={() => setTags(tags.includes(t.id) ? tags.filter((x) => x !== t.id) : [...tags, t.id])}>{t.label}</button>)}</div>
        <span className="small muted">{list.length} shown</span>
      </div>

      <div className="sets" ref={gridRef}>
        {list.map((s) => (
          <Fragment key={s.hash}>
          <div data-set={s.hash} className="set-card" role="button" tabIndex={0} aria-expanded={s.hash === sel} onClick={() => open(s.hash)} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) open(s.hash); }}>
            <div className="spread">
              <b style={{ font: '600 1.05rem var(--font-display)' }}>{s.name}</b>
              <button className="icon-btn" aria-pressed={fav.has(s.hash)} title="Favorite" onClick={(e) => { e.stopPropagation(); toggleFav(s.hash); }}>★</button>
            </div>
            <span className="small muted">{s.source}{s.sourceStatus !== 'official' ? <span className="faint"> · {s.sourceStatus === 'community-conflict' ? 'sources disagree' : 'community'}</span> : null}</span>
            <div className="bonus">
              <span className="pc">2pc</span><span><b>{s.twoPiece.name}.</b> <TierChip p={s.twoPiece} /> {s.twoPiece.description}</span>
              <span className="pc">4pc</span><span><b>{s.fourPiece.name}.</b> <TierChip p={s.fourPiece} /> {s.fourPiece.description}</span>
            </div>
            <div className="row">{s.tags.slice(0, 6).map((t) => <span key={t} className="chip">{tagLabel.get(t)}</span>)}</div>
          </div>
          {s.hash === sel && details}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
