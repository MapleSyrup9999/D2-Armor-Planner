import { useMemo, useState } from 'react';
import {
  ARCHETYPES, ARMOR_SETS, archetypeById, classLabel, EXOTICS, exoticByHash, MW_MAX, rules, setAvailable, slotLabel, statLabel,
  STAT_DISPLAY,
} from '../engine/gameData';
import { autoBaseStats, defaultName, lowerTierGuess } from '../engine/factory';
import { currentItemStats, legalTunings, potentialItemStats, tuningKey, validateItem } from '../engine/stats';
import { ArmorItem, CLASS_IDS, SLOT_IDS, StatId, STAT_IDS } from '../engine/types';
import { BarLegend, StatBars, tuningText } from './common';

export function ItemEditor({ initial, onSave, onClose, knownPerks = [] }: { initial: ArmorItem; onSave: (it: ArmorItem) => void; onClose: () => void; knownPerks?: string[] }) {
  const [it, setIt] = useState<ArmorItem>(initial);
  const [nameTouched, setNameTouched] = useState(initial.name !== defaultName(initial));
  const isExotic = it.rarity === 'exotic';
  const exDef = it.exoticHash != null ? exoticByHash.get(it.exoticHash) : undefined;
  const isExClassItem = !!exDef?.isClassItem;
  const arch = it.archetype ? archetypeById.get(it.archetype) : undefined;
  const autoBase = autoBaseStats(it);
  const manualBase = !autoBase;

  const update = (patch: Partial<ArmorItem>) => {
    setIt((prev) => {
      let next = { ...prev, ...patch };
      if (next.rarity === 'exotic') {
        next.setHash = null;
        const ex = next.exoticHash != null ? exoticByHash.get(next.exoticHash) : undefined;
        if (ex) { next.slot = ex.slot; next.classType = ex.classType; }
        next.tunedStat = null;
      } else next.exoticHash = null;
      if (next.archetype && next.tertiary) {
        const a = archetypeById.get(next.archetype)!;
        if (next.tertiary === a.primary || next.tertiary === a.secondary) next.tertiary = null;
      }
      const auto = autoBaseStats(next);
      if (auto) next.baseStats = auto;
      else if (('tier' in patch || 'archetype' in patch || 'tertiary' in patch) && next.archetype && next.tertiary && next.tier < 5) {
        next.baseStats = lowerTierGuess(next.archetype, next.tertiary, next.tier);
      }
      if (next.equippedTuning && !legalTunings(next).some((t) => tuningKey(t) === tuningKey(next.equippedTuning))) next.equippedTuning = { kind: 'none' };
      if (!nameTouched) next.name = defaultName(next);
      return next;
    });
  };

  const issues = useMemo(() => validateItem(it), [it]);
  const setIssues = !isExotic && it.setHash != null && !setAvailable(it.setHash, it.classType, it.slot)
    ? [{ level: 'error' as const, message: `This set has no ${slotLabel(it.slot)} for ${classLabel(it.classType)}.` }] : [];
  const allIssues = [...issues, ...setIssues];
  const errors = allIssues.filter((i) => i.level === 'error');
  const setsHere = ARMOR_SETS.filter((s) => setAvailable(s.hash, it.classType, it.slot));
  const exoticsHere = EXOTICS.filter((e) => e.classType === it.classType);
  const tertOptions = STAT_DISPLAY.filter((s) => !arch || (s !== arch.primary && s !== arch.secondary));
  const tunings = legalTunings(it);
  const cur = currentItemStats(it).total, pot = potentialItemStats(it).total;
  const tierRange = (rules.tiers.lowerTierTotals.ranges as Record<string, number[]>)[String(it.tier)];

  return (
    <div className="modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="modal" onSubmit={(e) => { e.preventDefault(); if (!errors.length) onSave({ ...it, updatedAt: Date.now() }); }}>
        <div className="spread">
          <div className="stack" style={{ gap: 2 }}>
            <span className="eyebrow">{initial.createdAt === initial.updatedAt && !initial.archetype ? 'Add armor' : 'Edit armor'}</span>
            <h2>{it.name || 'Armor piece'}</h2>
          </div>
          <button type="button" className="btn ghost" onClick={onClose}>Close</button>
        </div>

        <div className="form-grid">
          <label className="field">Class
            <select id="ed-class" value={it.classType} onChange={(e) => update({ classType: e.target.value as ArmorItem['classType'], exoticHash: null })}>
              {CLASS_IDS.map((c) => <option key={c} value={c}>{classLabel(c)}</option>)}
            </select>
          </label>
          <label className="field">Rarity
            <select id="ed-rarity" value={it.rarity} onChange={(e) => update({ rarity: e.target.value as ArmorItem['rarity'] })}>
              <option value="legendary">Legendary</option><option value="exotic">Exotic</option>
            </select>
          </label>
          {isExotic ? (
            <label className="field" style={{ gridColumn: 'span 2' }}>Exotic
              <select id="ed-exotic" value={it.exoticHash ?? ''} onChange={(e) => update({ exoticHash: e.target.value ? Number(e.target.value) : null })}>
                <option value="">Choose…</option>
                {SLOT_IDS.map((sl) => (
                  <optgroup key={sl} label={slotLabel(sl)}>
                    {exoticsHere.filter((e) => e.slot === sl).map((e) => <option key={e.hash} value={e.hash}>{e.name}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
          ) : (
            <>
              <label className="field">Slot
                <select id="ed-slot" value={it.slot} onChange={(e) => update({ slot: e.target.value as ArmorItem['slot'] })}>
                  {SLOT_IDS.map((s) => <option key={s} value={s}>{slotLabel(s)}</option>)}
                </select>
              </label>
              <label className="field">Armor set
                <select id="ed-set" value={it.setHash ?? ''} onChange={(e) => update({ setHash: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">No set bonus</option>
                  {setsHere.map((s) => <option key={s.hash} value={s.hash}>{s.name}</option>)}
                </select>
              </label>
            </>
          )}
          <label className="field">Gear tier
            <select id="ed-tier" value={it.tier} onChange={(e) => update({ tier: Number(e.target.value) })}>
              {[5, 4, 3, 2, 1].map((t) => <option key={t} value={t}>Tier {t}</option>)}
            </select>
          </label>
          {(
            <>
              <label className="field">Archetype
                <select id="ed-arch" value={it.archetype ?? ''} onChange={(e) => update({ archetype: e.target.value || null })}>
                  <option value="">Choose…</option>
                  {ARCHETYPES.map((a) => <option key={a.id} value={a.id}>{a.label} ({statLabel(a.primary)} / {statLabel(a.secondary)})</option>)}
                </select>
              </label>
              <label className="field">Tertiary stat
                <select id="ed-tert" value={it.tertiary ?? ''} onChange={(e) => update({ tertiary: (e.target.value || null) as StatId | null })}>
                  <option value="">Choose…</option>
                  {tertOptions.map((s) => <option key={s} value={s}>{statLabel(s)}</option>)}
                </select>
              </label>
            </>
          )}
          {it.tier >= 5 && !isExotic && (
            <label className="field">Tuned stat
              <select id="ed-tuned" value={it.tuneAnyStat ? '*' : it.tunedStat ?? ''} onChange={(e) => update({ tunedStat: (e.target.value && e.target.value !== '*' ? e.target.value : null) as StatId | null, tuneAnyStat: e.target.value === '*' })}>
                <option value="">Unknown</option>
                <option value="*">Any stat (flexible tuning)</option>
                {STAT_DISPLAY.map((s) => <option key={s} value={s}>{statLabel(s)}</option>)}
              </select>
            </label>
          )}
          <label className="field">Status
            <select id="ed-status" value={it.status} onChange={(e) => update({ status: e.target.value as ArmorItem['status'] })}>
              <option value="owned">Owned</option><option value="hypothetical">Wishlist (hypothetical)</option>
            </select>
          </label>
        </div>

        {isExClassItem && (
          <div className="form-grid">
            {[0, 1].map((n) => (
              <label key={n} className="field">Perk {n + 1}
                <input id={`ed-perk-${n}`} type="text" list="ed-perk-list" placeholder="Spirit of …" value={it.exoticPerks?.[n] ?? ''}
                  onChange={(e) => { const p = [...(it.exoticPerks ?? ['', ''])]; p[n] = e.target.value; setIt({ ...it, exoticPerks: p.some((x) => x.trim()) ? p.map((x) => x.trim()) : undefined }); }} />
              </label>
            ))}
            <datalist id="ed-perk-list">{knownPerks.map((p) => <option key={p} value={p} />)}</datalist>
          </div>
        )}
        {isExotic && <label className="check"><input id="ed-coll" type="checkbox" checked={!!it.isCollectionsRoll} onChange={(e) => update({ isCollectionsRoll: e.target.checked, tier: e.target.checked ? Math.min(it.tier, 4) : 5 })} /> Collections roll (not Tier 5, no tuning)</label>}

        <div className="stack">
          <div className="spread">
            <span className="eyebrow">Base stats {manualBase ? '— enter what the game shows' : '— set by archetype and tier'}</span>
            {manualBase && tierRange && <span className="small faint">Tier {it.tier} totals are reported as {tierRange[0]}–{tierRange[1]} (Not verified)</span>}
          </div>
          <div className="form-grid">
            {STAT_DISPLAY.map((s) => [s, STAT_IDS.indexOf(s)] as const).map(([s, k]) => (
              <label key={s} className="field">{statLabel(s)}
                <input id={`ed-base-${s}`} type="number" min={0} max={60} value={it.baseStats[k]} disabled={!manualBase}
                  onChange={(e) => { const v = [...it.baseStats]; v[k] = Math.max(0, Math.min(60, Math.trunc(Number(e.target.value) || 0))); setIt({ ...it, baseStats: v }); }} />
              </label>
            ))}
          </div>
        </div>

        <div className="form-grid">
          <label className="field">Masterwork level: <b className="num">{it.masterworkLevel}/{MW_MAX}</b>
            <input id="ed-mw" type="range" min={0} max={MW_MAX} value={it.masterworkLevel} onChange={(e) => update({ masterworkLevel: Number(e.target.value) })} />
          </label>
          <label className="field">Equipped stat mod
            <select id="ed-mod" value={it.equippedStatMod ? `${it.equippedStatMod.size}:${it.equippedStatMod.stat}` : ''} onChange={(e) => {
              const v = e.target.value; update({ equippedStatMod: v ? { size: v.split(':')[0] as 'major' | 'minor', stat: v.split(':')[1] as StatId } : null });
            }}>
              <option value="">None</option>
              {STAT_DISPLAY.flatMap((s) => [<option key={`M${s}`} value={`major:${s}`}>+10 {statLabel(s)} (3 energy)</option>, <option key={`m${s}`} value={`minor:${s}`}>+5 {statLabel(s)} (1 energy)</option>])}
            </select>
          </label>
          <label className="field">Equipped tuning
            <select id="ed-tuning" value={tuningKey(it.equippedTuning)} disabled={tunings.length < 2} onChange={(e) => update({ equippedTuning: tunings.find((t) => tuningKey(t) === e.target.value) ?? { kind: 'none' } })}>
              {tunings.map((t) => <option key={tuningKey(t)} value={tuningKey(t)}>{tuningText(t)}</option>)}
            </select>
          </label>
        </div>
        <label className="check"><input id="ed-lockmods" type="checkbox" checked={it.lockMods} onChange={(e) => update({ lockMods: e.target.checked })} /> Keep these mods — the optimizer will not change this piece's stat mod or tuning</label>

        <div className="panel" style={{ background: 'var(--bg)' }}>
          <div className="spread"><span className="eyebrow">Preview</span><BarLegend /></div>
          <StatBars current={cur} potential={pot} scale={45} highlight={arch ? [arch.primary, arch.secondary] : []} />
        </div>

        <div className="form-grid">
          <label className="field" style={{ gridColumn: '1 / -1' }}>Name
            <input id="ed-name" type="text" value={it.name} onChange={(e) => { setNameTouched(true); setIt({ ...it, name: e.target.value }); }} />
          </label>
        </div>
        <details>
          <summary>Bungie identifiers and notes</summary>
          <div className="form-grid" style={{ marginTop: 8 }}>
            <label className="field">Item hash<input id="ed-hash" type="text" inputMode="numeric" value={it.bungie?.itemHash ?? ''} onChange={(e) => setIt({ ...it, bungie: { ...it.bungie, itemHash: Number(e.target.value) || undefined } })} /></label>
            <label className="field">Instance ID<input id="ed-inst" type="text" value={it.bungie?.instanceId ?? ''} onChange={(e) => setIt({ ...it, bungie: { ...it.bungie, instanceId: e.target.value || undefined } })} /></label>
            <label className="field" style={{ gridColumn: '1 / -1' }}>Notes<input id="ed-notes" type="text" value={it.notes ?? ''} onChange={(e) => setIt({ ...it, notes: e.target.value })} /></label>
          </div>
        </details>

        {allIssues.length > 0 && (
          <div className={`notice ${errors.length ? 'bad' : 'warn'}`}>
            <ul className="plain">{allIssues.map((i, n) => <li key={n}>{i.level === 'error' ? 'Fix: ' : 'Note: '}{i.message}</li>)}</ul>
          </div>
        )}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary" disabled={errors.length > 0}>Save armor</button>
        </div>
      </form>
    </div>
  );
}
