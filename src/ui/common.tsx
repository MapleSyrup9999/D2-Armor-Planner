import React, { useEffect, useState } from 'react';
import { archetypeById, exoticByHash, MW_MAX, setByHash, slotLabel, STAT_DISPLAY, statLabel } from '../engine/gameData';
import { currentItemStats, potentialItemStats, tuningKey } from '../engine/stats';
import { ArmorItem, StatId, StatVec, STAT_IDS, TuningChoice } from '../engine/types';

export const STAT_SHORT: Record<StatId, string> = { weapons: 'WPN', health: 'HLT', class: 'CLS', grenade: 'GRN', super: 'SPR', melee: 'MEL' };

/**
 * Stat bars: solid = what you have now (current masterwork), faded = full-masterwork potential.
 * Optional target marker per stat.
 */
export function StatBars({ current, potential, scale, targets, highlight, compact }: {
  current: StatVec; potential?: StatVec; scale: number; targets?: (number | null)[]; highlight?: StatId[]; compact?: boolean;
}) {
  return (
    <div className="stats" role="list">
      {STAT_DISPLAY.map((s) => {
        const k = STAT_IDS.indexOf(s);
        const cur = Math.max(0, current[k]);
        const pot = Math.max(cur, potential?.[k] ?? cur);
        const t = targets?.[k];
        const cls = t != null && t > 0 ? (cur >= t ? 'met' : pot >= t ? '' : 'short') : highlight?.includes(s) ? 'primary' : '';
        return (
          <React.Fragment key={s}>
            <span className="lab" title={statLabel(s)}>{compact ? STAT_SHORT[s] : statLabel(s)}</span>
            <div className={`bar${scale > 100 ? ' big' : ''}`} role="listitem" aria-label={`${statLabel(s)} ${cur}${pot > cur ? `, ${pot} at full masterwork` : ''}${t != null ? `, target ${t}` : ''}`}>
              {pot > cur && <span className="ghost" style={{ width: `${Math.min(100, (pot / scale) * 100)}%` }} />}
              <span className={`cur ${cls}`} style={{ width: `${Math.min(100, (cur / scale) * 100)}%` }} />
              {scale >= 200 && <span className="hundred" />}
              {t != null && t > 0 && <span className="target" style={{ left: `calc(${Math.min(100, (t / scale) * 100)}% - 1px)` }} />}
            </div>
            <span className="val">{current[k]}{pot > cur && <span className="gain"> +{pot - cur}</span>}{t != null && t > 0 && <span className="faint"> / {t}</span>}</span>
          </React.Fragment>
        );
      })}
    </div>
  );
}

/** Key for the stat bars. With targets: green / white / yellow by how the stat compares to its target. */
export function BarLegend({ target }: { target?: boolean }) {
  return (
    <div className="legend" aria-label="Bar colors">
      {target && <span title="The stat already reaches its target with the armor's current masterwork level"><i style={{ background: 'var(--good)' }} /> Target met</span>}
      {target
        ? <span title="Below target right now, but it gets there once every piece is fully masterworked. Stats with no target are white too."><i style={{ background: 'var(--bar)' }} /> Meets target after masterwork (or no target)</span>
        : <span title="Stat value with the piece's current masterwork level. The archetype's two main stats are a brighter white."><i style={{ background: 'var(--bar)' }} /> Current value</span>}
      {target && <span title="Still below target even with every piece fully masterworked"><i style={{ background: 'var(--warn)' }} /> Short of target</span>}
      <span title="Extra points the stat gains when the armor is fully masterworked (MW 5)"><i style={{ background: 'var(--bar-ghost)' }} /> Gain at full masterwork</span>
      <span title="Unused part of the scale (to 200 for builds, 45 for one piece)"><i style={{ background: 'var(--line-soft)', outline: '1px solid var(--line)' }} /> Empty</span>
      {target && <span title="Blue tick: your target. The faint line in the middle marks 100."><i style={{ background: 'var(--accent)', width: 3 }} /> Target · faint line = 100</span>}
    </div>
  );
}

export function MwPips({ level }: { level: number }) {
  return (
    <span className="pips" title={`Masterwork ${level}/${MW_MAX}`} aria-label={`Masterwork ${level} of ${MW_MAX}`}>
      {Array.from({ length: MW_MAX }, (_, i) => <i key={i} className={i < level ? 'on' : ''} />)}
    </span>
  );
}

export const tuningText = (t: TuningChoice | null | undefined) =>
  !t || t.kind === 'none' ? 'No tuner' : t.kind === 'balanced' ? 'Balanced tuner (+1 to the 3 low stats)' : `Tuner ${statLabel(t.minus)} −5 → ${statLabel(t.plus)} +5`;

export const archLabel = (a: string | null) => (a ? archetypeById.get(a)?.label ?? a : '—');

export function ItemCard({ item, onEdit, onDuplicate, onDelete, onToggle, selected, dup }: {
  item: ArmorItem; onEdit?: () => void; onDuplicate?: () => void; onDelete?: () => void;
  onToggle?: (field: 'favorite' | 'locked') => void; selected?: boolean;
  dup?: { copies: number; exact: number; keep: boolean };
}) {
  const cur = currentItemStats(item).total;
  const pot = potentialItemStats(item).total;
  const arch = item.archetype ? archetypeById.get(item.archetype) : undefined;
  const set = item.setHash != null ? setByHash.get(item.setHash) : undefined;
  const ex = item.exoticHash != null ? exoticByHash.get(item.exoticHash) : undefined;
  return (
    <article className={`item${item.rarity === 'exotic' ? ' exotic' : ''}${item.status === 'hypothetical' ? ' hypothetical' : ''}`} aria-selected={selected}>
      <div className="item-head">
        <span className="band" />
        <div className="item-title">{item.name}</div>
        <div className="row" style={{ gap: 2 }}>
          {onToggle && <button className="icon-btn" aria-pressed={item.favorite} title="Favorite" onClick={() => onToggle('favorite')}>★</button>}
          {onToggle && <button className="icon-btn" aria-pressed={item.locked} aria-label={item.locked ? 'Unlock' : 'Lock'} title={item.locked ? 'Locked: protected from edits and deletion' : 'Lock'} onClick={() => onToggle('locked')}><LockIcon closed={item.locked} /></button>}
        </div>
        <div className="item-sub">
          <span>{slotLabel(item.slot)}</span>
          {item.rarity === 'exotic' ? <span className="chip exotic">{ex?.isClassItem ? 'Exotic class item' : 'Exotic'}</span> : set ? <span className="chip legendary">{set.name}</span> : <span className="chip">No set</span>}
          <span className="tier">T{item.tier}{item.isCollectionsRoll ? ' · Collections' : ''}</span>
          <MwPips level={item.masterworkLevel} />
          {item.status === 'hypothetical' && <span className="chip accent">Wishlist</span>}
          {dup && dup.exact > 1 && <span className={`chip ${dup.keep ? 'good' : 'warn'}`} title={dup.keep ? 'Best of identical copies (highest masterwork)' : 'Identical roll to another copy you own'}>{dup.keep ? `Keep · ${dup.exact} identical` : 'Extra copy'}</span>}
          {dup && dup.exact <= 1 && dup.copies > 1 && <span className="chip" title="You own other copies of this item with different rolls">{dup.copies} copies</span>}
        </div>
      </div>
      <div className="item-body">
        <div className="row small muted" style={{ gap: 10 }}>
          <span>{archLabel(item.archetype)}</span>
          {item.tertiary && <span>3rd: {statLabel(item.tertiary)}</span>}
          {item.tier >= 5 && !item.isCollectionsRoll && <span>Tuned: {item.rarity === 'exotic' || item.tuneAnyStat ? 'any' : item.tunedStat ? statLabel(item.tunedStat) : '—'}</span>}
        </div>
        {item.exoticPerks?.length ? <div className="row">{item.exoticPerks.map((p) => <span key={p} className="chip exotic">{p}</span>)}</div> : null}
        <StatBars current={cur} potential={pot} scale={45} compact highlight={arch ? [arch.primary, arch.secondary] : []} />
        {(item.equippedStatMod || (item.equippedTuning && item.equippedTuning.kind !== 'none')) && (
          <div className="row small muted">
            {item.equippedStatMod && <span className="chip">{item.equippedStatMod.size === 'major' ? '+10' : '+5'} {statLabel(item.equippedStatMod.stat)}</span>}
            {item.equippedTuning && item.equippedTuning.kind !== 'none' && <span className="chip">{tuningText(item.equippedTuning)}</span>}
            {item.lockMods && <span className="chip warn">Mods locked</span>}
          </div>
        )}
      </div>
      {(onEdit || onDuplicate || onDelete) && (
        <div className="item-foot">
          <span className="small faint num">{cur.reduce((a, b) => a + b, 0)}{pot.reduce((a, b) => a + b, 0) > cur.reduce((a, b) => a + b, 0) ? ` → ${pot.reduce((a, b) => a + b, 0)}` : ''} total</span>
          <div className="row" style={{ gap: 4 }}>
            {onEdit && <button className="btn small ghost" disabled={item.locked} title={item.locked ? 'Unlock to edit' : undefined} onClick={onEdit}>Edit</button>}
            {onDuplicate && <button className="btn small ghost" onClick={onDuplicate}>Duplicate</button>}
            {onDelete && <ConfirmButton className="btn small ghost" label="Delete" confirmLabel="Delete?" disabled={item.locked} onConfirm={onDelete} />}
          </div>
        </div>
      )}
    </article>
  );
}

function LockIcon({ closed }: { closed: boolean }) {
  return (
    <svg width="12" height="13" viewBox="0 0 12 13" aria-hidden="true" style={{ display: 'block' }}>
      <rect x="1" y="6" width="10" height="7" rx="1" fill="currentColor" />
      <path d={closed ? 'M3 6V4a3 3 0 0 1 6 0v2' : 'M3 6V4a3 3 0 0 1 6 0'} fill="none" stroke="currentColor" strokeWidth="1.5" transform={closed ? undefined : 'translate(3 -1)'} />
    </svg>
  );
}

/** Two-step confirmation inside the page (browser confirm dialogs are not available everywhere). */
export function ConfirmButton({ label, confirmLabel, onConfirm, className, disabled }: { label: string; confirmLabel: string; onConfirm: () => void; className?: string; disabled?: boolean }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 3500); return () => clearTimeout(t); }, [armed]);
  return (
    <button className={`${className ?? 'btn'}${armed ? ' danger' : ''}`} disabled={disabled}
      onClick={() => { if (armed) { setArmed(false); onConfirm(); } else setArmed(true); }}>
      {armed ? confirmLabel : label}
    </button>
  );
}

export function useToast() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(null), 3200); return () => clearTimeout(t); }, [msg]);
  const node = msg ? <div className="toast" role="status">{msg}</div> : null;
  return { toast: setMsg, node };
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { v: T; label: string; icon?: string | null }[]; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => <button key={o.v} type="button" aria-pressed={value === o.v} onClick={() => onChange(o.v)}>{o.icon ? <AbilityIcon src={o.icon} /> : null}{o.label}</button>)}
    </div>
  );
}

export const fmtTuningKey = tuningKey;
export const priorityLabel = (p: number | null) => (p == null ? 'Unrated' : `P${p}`);

/** Small ability / aspect / fragment icon; renders nothing if the icon is missing or fails to load. */
export function AbilityIcon({ src, size = 30, title }: { src: string | null | undefined; size?: number; title?: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return null;
  return <img className="ab-icon" src={src} alt="" title={title} width={size} height={size} loading="lazy" onError={() => setBroken(true)} />;
}
