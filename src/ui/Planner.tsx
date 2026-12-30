import { useMemo, useState } from 'react';
import {
  abilityIcon, ARMOR_SETS, ASPECTS, classLabel, EXOTICS, exoticByHash, FRAGMENTS, fragmentSlotCount, fragmentVec, setByHash, slotLabel, STAT_DISPLAY, statLabel, subclassIcon, TAG_CATEGORIES,
} from '../engine/gameData';
import { newBuild, uid } from '../engine/factory';
import { MODE_LABELS } from '../engine/optimize';
import { Build, Element, ELEMENTS, OptimizerMode, SetRequirement, SLOT_IDS, StatGoal, StatId, STAT_IDS } from '../engine/types';
import { useStore } from '../store/store';
import { AbilityIcon, priorityLabel, Seg } from './common';
import { useRun } from './runContext';
import { BuildCheckPanel, modeStatus, StatBudgetPanel, useBuildReport } from './BuildCheck';
import { WithRail } from './SearchRail';

export function useActiveBuild(): [Build | null, (b: Build) => void] {
  const S = useStore();
  const cls = S.settings.activeClass;
  const b = S.builds.find((x) => x.id === S.settings.activeBuildId && x.classType === cls) ?? S.builds.filter((x) => x.classType === cls).sort((a, c) => c.updatedAt - a.updatedAt)[0] ?? null;
  return [b, (nb: Build) => { S.saveBuild(nb); if (S.settings.activeBuildId !== nb.id) S.setSettings({ activeBuildId: nb.id }); }];
}

export function BuildPicker() {
  const S = useStore();
  const [b, save] = useActiveBuild();
  const cls = S.settings.activeClass;
  const mine = S.builds.filter((x) => x.classType === cls).sort((a, c) => a.name.localeCompare(c.name));
  return (
    <div className="row">
      <label className="field" style={{ minWidth: 220 }}>Build
        <select id="bp-build" value={b?.id ?? ''} onChange={(e) => S.setSettings({ activeBuildId: e.target.value })}>
          {mine.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </label>
      <button className="btn" style={{ alignSelf: 'end' }} onClick={() => { const nb = newBuild(cls, `New ${classLabel(cls)} build`); save(nb); }}>New build</button>
    </div>
  );
}

const ELEMENT_LABEL: Record<Element, string> = { solar: 'Solar', arc: 'Arc', void: 'Void', strand: 'Strand', stasis: 'Stasis', prismatic: 'Prismatic' };

export function Planner({ go }: { go: (v: string) => void }) {
  const S = useStore();
  const [b, save] = useActiveBuild();
  const run = useRun();
  const cls = S.settings.activeClass;
  if (!b) {
    return (
      <div className="page">
        <div className="empty"><h3>No {classLabel(cls)} build yet</h3><button className="btn primary" onClick={() => save(newBuild(cls, `New ${classLabel(cls)} build`))}>Create a build</button></div>
      </div>
    );
  }
  const set = (patch: Partial<Build>) => save({ ...b, ...patch });
  const owned = S.items.filter((i) => i.classType === cls && i.status === 'owned');
  const exDef = b.exotic.kind === 'exotic' ? exoticByHash.get(b.exotic.exoticHash) : undefined;
  const exCopies = exDef ? S.items.filter((i) => i.exoticHash === exDef.hash && i.classType === cls) : [];

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <span className="eyebrow">{classLabel(cls)} · Build Planner</span>
          <input id="bp-name" className="title-input" type="text" aria-label="Build name" title="Click to rename this build" size={Math.max(14, b.name.length + 2)} value={b.name} onChange={(e) => set({ name: e.target.value })} />
          <span className="edit-hint">Click the name to rename this build</span>
        </div>
        <BuildPicker />
      </div>

      <WithRail build={b} go={go}>
      <BuildCheckPanel build={b} onlyIfIssues />

      <div className="grid grid-2">
        {/* Exotic */}
        <section className="panel">
          <div className="panel-head"><h3>Exotic</h3>{exDef && <span className="chip exotic">{slotLabel(exDef.slot)}</span>}</div>
          <label className="field">Required Exotic
            <select id="bp-exotic" value={b.exotic.kind === 'exotic' ? b.exotic.exoticHash : ''} onChange={(e) => set({ exotic: e.target.value ? { kind: 'exotic', exoticHash: Number(e.target.value), allowHypothetical: false } : { kind: 'none' }, pinned: { ...b.pinned, ...(exDef ? { [exDef.slot]: undefined } : {}) } })}>
              <option value="">No Exotic (five Legendaries)</option>
              {SLOT_IDS.map((sl) => (
                <optgroup key={sl} label={slotLabel(sl)}>
                  {EXOTICS.filter((e) => e.classType === cls && e.slot === sl).map((e) => <option key={e.hash} value={e.hash}>{e.name}{S.items.some((i) => i.exoticHash === e.hash) ? ' ✓' : ''}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          {b.exotic.kind === 'exotic' && exDef && (
            <>
              <span className="small muted">{exCopies.length ? `${exCopies.length} cop${exCopies.length === 1 ? 'y' : 'ies'} recorded. The optimizer compares all of them unless you lock one.` : 'No copies recorded — add one in Inventory, or allow planning for a future roll.'}</span>
              {exCopies.length > 0 && (
                <label className="field">Use copy
                  <select id="bp-excopy" value={b.exotic.pinnedItemId ?? ''} onChange={(e) => set({ exotic: { ...b.exotic, kind: 'exotic', exoticHash: exDef.hash, pinnedItemId: e.target.value || null } })}>
                    <option value="">Best of all copies</option>
                    {exCopies.map((c) => <option key={c.id} value={c.id}>{c.name} — {c.archetype ?? '?'} / {c.tertiary ?? '?'}{c.exoticPerks?.length ? ` · ${c.exoticPerks.join(' + ')}` : ''} · MW {c.masterworkLevel}{c.status === 'hypothetical' ? ' (wishlist)' : ''}</option>)}
                  </select>
                </label>
              )}
              {exCopies.length > 1 && !b.exotic.pinnedItemId && (
                <div className="stack">
                  <span className="small muted">Exclude rolls</span>
                  <div className="row">{exCopies.map((c) => {
                    const ex = b.exotic.kind === 'exotic' ? b.exotic.excludedItemIds ?? [] : [];
                    return <button key={c.id} className="chip" aria-pressed={ex.includes(c.id)} onClick={() => set({ exotic: { ...(b.exotic as Extract<Build['exotic'], { kind: 'exotic' }>), excludedItemIds: ex.includes(c.id) ? ex.filter((x) => x !== c.id) : [...ex, c.id] } })}>{ex.includes(c.id) ? 'Excluded: ' : ''}{c.archetype} / {c.tertiary}{c.exoticPerks?.length ? ` · ${c.exoticPerks.map((x) => x.replace(/^Spirit of (the )?/i, '')).join(' + ')}` : ''} · MW{c.masterworkLevel}</button>;
                  })}</div>
                </div>
              )}
              {exDef.isClassItem && (() => {
                const ex = b.exotic as Extract<Build['exotic'], { kind: 'exotic' }>;
                const req = ex.requiredPerks ?? [];
                const perks = [...new Set(exCopies.flatMap((c) => c.exoticPerks ?? []))].sort();
                return (
                  <div className="stack" style={{ gap: 4 }}>
                    <span className="small muted">Required perks (pick up to two){perks.length ? '' : ' — none recorded on your copies yet; import from DIM to read them in'}</span>
                    <div className="row">{perks.map((p) => (
                      <button key={p} className="chip" aria-pressed={req.includes(p)} onClick={() => set({ exotic: { ...ex, requiredPerks: req.includes(p) ? req.filter((x) => x !== p) : [...req, p].slice(-2), pinnedItemId: null } })}>{p}</button>
                    ))}</div>
                    {req.length > 0 && <span className="small faint">{exCopies.filter((c) => req.every((p) => (c.exoticPerks ?? []).includes(p))).length} of your copies have {req.join(' + ')}.</span>}
                  </div>
                );
              })()}
              <label className="check"><input id="bp-exhypo" type="checkbox" checked={!!b.exotic.allowHypothetical || !!b.exotic.exoticFirst} onChange={(e) => set({ exotic: { ...(b.exotic as Extract<Build['exotic'], { kind: 'exotic' }>), allowHypothetical: e.target.checked, exoticFirst: e.target.checked ? (b.exotic as Extract<Build['exotic'], { kind: 'exotic' }>).exoticFirst : false } })} /> Also plan around a better future roll (farming modes)</label>
              <label className="check" title="Exotics can be focused, so a new roll is easier to get than a specific Legendary drop."><input id="bp-exfirst" type="checkbox" checked={!!b.exotic.exoticFirst} onChange={(e) => set({ exotic: { ...(b.exotic as Extract<Build['exotic'], { kind: 'exotic' }>), exoticFirst: e.target.checked, allowHypothetical: e.target.checked ? true : (b.exotic as Extract<Build['exotic'], { kind: 'exotic' }>).allowHypothetical } })} /> Farm a new Exotic roll first, then Legendaries (Minimum Farming and Priority-First)</label>
              {b.exotic.exoticFirst && <span className="small faint">A new {exDef.name} roll counts as easier than a Legendary drop. The search finds the plan with the fewest Legendary drops and only adds a new Exotic roll when it saves at least one (Exotic + 1 Legendary beats 2 Legendaries; 1 Legendary alone beats Exotic + 1 Legendary). Results show it as two steps: the Exotic roll first, then the Legendaries.</span>}
            </>
          )}
        </section>

        {/* Sets */}
        <SetsPanel build={b} set={set} />

        {/* Subclass */}
        <SubclassPanel build={b} set={set} />

        {/* Options */}
        <section className="panel">
          <div className="panel-head"><h3>Rules for this build</h3></div>
          <label className="check"><input id="bp-mw" type="checkbox" checked={b.assumeMasterwork} onChange={(e) => set({ assumeMasterwork: e.target.checked })} /> Plan with every piece fully masterworked (recommended — new drops arrive at MW 0)</label>
          <label className="check"><input id="bp-mods" type="checkbox" checked={b.allowStatMods} onChange={(e) => set({ allowStatMods: e.target.checked })} /> Let the optimizer choose stat mods (+10 = 3 energy, +5 = 1 energy)</label>
          <label className="check"><input id="bp-tune" type="checkbox" checked={b.allowTuning} onChange={(e) => set({ allowTuning: e.target.checked })} /> Let the optimizer choose tuning mods (Tier 5 only)</label>
          <label className="field" style={{ maxWidth: 260 }}>Max new pieces (farming modes)
            <select id="bp-maxnew" value={b.maxNewPieces ?? ''} onChange={(e) => set({ maxNewPieces: e.target.value === '' ? null : Number(e.target.value) })}>
              <option value="">No limit</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <div className="stack">
            <span className="eyebrow">Per slot: energy reserved for other mods · locked piece</span>
            <div className="slot-grid">
              {SLOT_IDS.map((sl) => {
                const isEx = exDef?.slot === sl;
                const pool = owned.filter((i) => i.slot === sl && (isEx ? i.exoticHash === exDef?.hash : i.rarity === 'legendary'));
                return (
                  <div key={sl} className="stack" style={{ gap: 4 }}>
                    <span className="small"><b>{slotLabel(sl)}</b>{isEx ? <span className="chip exotic" style={{ marginLeft: 6 }}>Exotic</span> : null}</span>
                    <label className="field">Reserve energy
                      <input id={`bp-res-${sl}`} type="number" min={0} max={11} value={b.reservedEnergy[sl] ?? 0} onChange={(e) => set({ reservedEnergy: { ...b.reservedEnergy, [sl]: Math.max(0, Math.min(11, Number(e.target.value) || 0)) } })} />
                    </label>
                    {!isEx && (
                      <label className="field">Locked piece
                        <select id={`bp-pin-${sl}`} value={b.pinned[sl] ?? ''} onChange={(e) => set({ pinned: { ...b.pinned, [sl]: e.target.value || undefined } })}>
                          <option value="">Optimizer chooses</option>
                          {pool.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.archetype}/{i.tertiary})</option>)}
                        </select>
                      </label>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </div>
      </WithRail>
    </div>
  );
}

export function RunPanel({ build, onStart, title = 'Optimize' }: { build: Build; onStart: (m: OptimizerMode) => void; title?: string }) {
  const run = useRun();
  const report = useBuildReport(build);
  const rated = STAT_DISPLAY.filter((s) => build.stats[s].priority != null);
  const modes: { m: OptimizerMode; text: string }[] = [
    { m: 'owned', text: 'Best build from armor you own.' },
    { m: 'minFarm', text: 'Fewest new drops that meet every target.' },
    { m: 'priorityFirst', text: 'Best stats for your priority order, then fewest drops.' },
    { m: 'perfect', text: 'Ideal blueprint assuming any legal roll.' },
  ];
  return (
    <section className="panel">
      <div className="panel-head">
        <h3>{title}</h3>
        <span className="small muted">{rated.length ? `Priorities: ${[1, 2, 3, 4, 5, 6].filter((p) => rated.some((s) => build.stats[s].priority === p)).map((p) => `P${p} ${rated.filter((s) => build.stats[s].priority === p).map(statLabel).join(' = ')}`).join(' › ')}` : 'No stats ranked yet — set priorities first.'}</span>
      </div>
      <div className="grid grid-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 10 }}>
        {modes.map(({ m, text }) => (
          <button key={m} className="set-card" disabled={run.state.running} onClick={() => onStart(m)} style={{ cursor: run.state.running ? 'wait' : 'pointer' }}>
            <span className="eyebrow">{m === 'owned' ? 'Mode A' : m === 'minFarm' ? 'Mode B' : m === 'priorityFirst' ? 'Mode C' : 'Mode D'}</span>
            <b style={{ font: '600 1.05rem var(--font-display)' }}>{MODE_LABELS[m]}</b>
            <span className="small muted">{text}</span>
            {(() => { const st = modeStatus(report, m); return st.level ? <span className={`chip ${st.level === 'impossible' ? 'bad' : 'warn'}`} style={{ alignSelf: 'start' }}>{st.text}</span> : null; })()}
          </button>
        ))}
      </div>
      {run.state.running && (
        <div className="stack">
          <div className="progress"><i /></div>
          <div className="spread small muted"><span>{run.state.phase} · {run.state.nodes.toLocaleString()} branches checked</span><button className="btn small" onClick={run.cancel}>Cancel</button></div>
        </div>
      )}
      {run.state.error && <div className="notice bad">The optimizer stopped: {run.state.error}</div>}
    </section>
  );
}

function SetsPanel({ build: b, set }: { build: Build; set: (p: Partial<Build>) => void }) {
  const cls = b.classType;
  const avail = ARMOR_SETS.filter((s) => s.classes.includes(cls));
  const req = b.sets.requirements;
  const mode = b.sets.mode;
  const setReq = (r: SetRequirement[], m = mode) => set({ sets: { ...b.sets, mode: m, requirements: r } });
  const [want, setWant] = useState<string[]>([]);
  const recs = useMemo(() => want.length ? avail.map((s) => ({ s, hits: want.filter((w) => s.tags.includes(w)).length })).filter((x) => x.hits > 0).sort((a, c) => c.hits - a.hits || a.s.name.localeCompare(c.s.name)).slice(0, 8) : [], [want, avail]);
  const pick = (i: number, pieces: 2 | 4) => (
    <select id={`bp-setreq-${i}`} value={req[i]?.setHash ?? ''} onChange={(e) => {
      const next = req.slice(); if (e.target.value) next[i] = { setHash: Number(e.target.value), pieces }; else next.splice(i, 1);
      setReq(next.filter(Boolean));
    }}>
      <option value="">Choose a set…</option>
      {avail.map((s) => <option key={s.hash} value={s.hash}>{s.name} — {(pieces === 4 ? s.fourPiece : s.twoPiece).name}</option>)}
    </select>
  );
  return (
    <section className="panel">
      <div className="panel-head"><h3>Armor set bonuses</h3></div>
      <Seg value={mode} label="Set configuration" onChange={(m) => setReq(m === 'flexible' ? [] : m === 'fourPiece' ? req.slice(0, 1).map((r) => ({ ...r, pieces: 4 })) : m === 'twoPlusTwo' ? req.slice(0, 2).map((r) => ({ ...r, pieces: 2 })) : req, m)}
        options={[{ v: 'flexible', label: 'Flexible' }, { v: 'fourPiece', label: '4-piece' }, { v: 'twoPlusTwo', label: '2 + 2' }, { v: 'custom', label: 'One 2-piece' }]} />
      {mode === 'fourPiece' && <label className="field">Four pieces of{pick(0, 4)}</label>}
      {mode === 'twoPlusTwo' && <div className="form-grid"><label className="field">Two pieces of{pick(0, 2)}</label><label className="field">Two pieces of{pick(1, 2)}</label></div>}
      {mode === 'custom' && <label className="field">Two pieces of (rest flexible){pick(0, 2)}</label>}
      {mode === 'flexible' && <span className="small muted">No set requirement. Preferred sets break ties.</span>}
      {req.map((r) => { const s = setByHash.get(r.setHash); return s && (
        <div key={r.setHash} className="bonus">
          <span className="pc">2pc</span><span><b>{s.twoPiece.name}.</b> {s.twoPiece.description}</span>
          {r.pieces === 4 && <><span className="pc">4pc</span><span><b>{s.fourPiece.name}.</b> {s.fourPiece.description}</span></>}
        </div>); })}
      <div className="form-grid">
        <SetMulti label="Preferred sets (tie-breaker)" id="pref" values={b.sets.preferred} options={avail} onChange={(v) => set({ sets: { ...b.sets, preferred: v } })} />
        <SetMulti label="Excluded sets" id="excl" values={b.sets.excluded} options={avail} onChange={(v) => set({ sets: { ...b.sets, excluded: v } })} />
      </div>
      <label className="field" title="Some sets are much easier to farm (for example a world drop or one you can focus). When new drops are needed, Minimum Farming and Priority-First plan them from this set first and keep hard-to-farm drops to a minimum.">Easier set to farm (prioritize its drops)
        <select id="bp-focus" value={b.sets.focus ?? ''} onChange={(e) => set({ sets: { ...b.sets, focus: e.target.value ? Number(e.target.value) : null } })}>
          <option value="">None: every drop counts the same</option>
          {req.length > 0 && <optgroup label="Your required sets">{req.map((r) => <option key={r.setHash} value={r.setHash}>{setByHash.get(r.setHash)?.name}</option>)}</optgroup>}
          <optgroup label="All sets">{avail.filter((s) => !req.some((r) => r.setHash === s.hash) && !b.sets.excluded.includes(s.hash)).map((s) => <option key={s.hash} value={s.hash}>{s.name}</option>)}</optgroup>
        </select>
      </label>
      {b.sets.focus != null && <span className="small faint">New {setByHash.get(b.sets.focus)?.name} drops count as easy: the farming searches use the fewest drops from other sets first, then fill in from {setByHash.get(b.sets.focus)?.name}{b.sets.mode === 'twoPlusTwo' ? '. In a 2 + 2 build this decides which set your new drops come from and which set you keep owned pieces for' : ''}.</span>}
      <details>
        <summary>Recommend sets by effect</summary>
        <div className="stack" style={{ marginTop: 8 }}>
          <div className="row">{TAG_CATEGORIES.map((t) => <button key={t.id} className="chip" aria-pressed={want.includes(t.id)} onClick={() => setWant(want.includes(t.id) ? want.filter((x) => x !== t.id) : [...want, t.id])}>{t.label}</button>)}</div>
          {recs.length > 0 && <span className="small faint">Matched against tags derived from the official bonus text. No strength scores are invented.</span>}
          {recs.map(({ s, hits }) => (
            <div key={s.hash} className="spread small">
              <span><b>{s.name}</b> <span className="muted">· {s.source}</span> <span className="chip">{hits} match{hits === 1 ? '' : 'es'}</span></span>
              <span className="row">
                <button className="btn small" onClick={() => set({ sets: { ...b.sets, preferred: [...new Set([...b.sets.preferred, s.hash])] } })}>Prefer</button>
                <button className="btn small" onClick={() => setReq([...req.filter((r) => r.setHash !== s.hash), { setHash: s.hash, pieces: 2 }], 'custom')}>Require 2pc</button>
              </span>
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}

function SetMulti({ label, id, values, options, onChange }: { label: string; id: string; values: number[]; options: typeof ARMOR_SETS; onChange: (v: number[]) => void }) {
  return (
    <div className="stack" style={{ gap: 4 }}>
      <label className="field">{label}
        <select id={`bp-${id}`} value="" onChange={(e) => { if (e.target.value) onChange([...new Set([...values, Number(e.target.value)])]); }}>
          <option value="">Add…</option>
          {options.filter((s) => !values.includes(s.hash)).map((s) => <option key={s.hash} value={s.hash}>{s.name}</option>)}
        </select>
      </label>
      <div className="row">{values.map((h) => <button key={h} className="chip" onClick={() => onChange(values.filter((x) => x !== h))} title="Remove">{setByHash.get(h)?.name} ×</button>)}</div>
    </div>
  );
}

function SubclassPanel({ build: b, set }: { build: Build; set: (p: Partial<Build>) => void }) {
  const S = useStore();
  const sc = b.subclass;
  const cls = b.classType;
  const aspects = ASPECTS.filter((a) => a.classType === cls && a.element === sc.element);
  const frags = FRAGMENTS.filter((f) => f.element === sc.element);
  const slots = fragmentSlotCount(sc.aspects);
  const upd = (p: Partial<Build['subclass']>) => set({ subclass: { ...sc, ...p } });
  const vec = sc.fragments.reduce((v, h) => v.map((x, k) => x + fragmentVec(h, cls)[k]), [0, 0, 0, 0, 0, 0]);
  const presets = S.presets.filter((p) => p.kind === 'subclass' && p.classType === cls);
  const fragLabel = (h: number) => {
    const v = fragmentVec(h, cls);
    const parts = STAT_DISPLAY.map((s) => { const k = STAT_IDS.indexOf(s); return v[k] ? `${v[k] > 0 ? '+' : ''}${v[k]} ${statLabel(s)}` : ''; }).filter(Boolean);
    return parts.join(', ');
  };
  return (
    <section className="panel">
      <div className="panel-head"><h3>Subclass & fragments</h3>
        <span className="small muted num">{sc.aspects.length ? `${sc.fragments.length}/${slots} fragment slots` : 'Pick aspects for slot count'}</span>
      </div>
      <span className="small muted">Super element — filters aspects and fragments to that subclass</span>
      <Seg value={(sc.element ?? '') as Element} label="Super element" onChange={(el) => upd({ element: el, aspects: [], fragments: [], fragmentPool: [] })}
        options={ELEMENTS.map((e) => ({ v: e, label: ELEMENT_LABEL[e], icon: subclassIcon(e, cls) }))} />
      {sc.element && (
        <>
          <div className="stack" style={{ gap: 4 }}>
            <span className="small muted">Aspects (choose two)</span>
            <div className="row">{aspects.map((a) => (
              <button key={a.hash} className="chip ab-chip" aria-pressed={sc.aspects.includes(a.hash)} onClick={() => {
                const has = sc.aspects.includes(a.hash);
                const next = has ? sc.aspects.filter((x) => x !== a.hash) : [...sc.aspects, a.hash].slice(-2);
                const cap = fragmentSlotCount(next);
                upd({ aspects: next, fragments: sc.fragments.slice(0, next.length ? cap : sc.fragments.length) });
              }}><AbilityIcon size={48} src={abilityIcon('aspect', a.element, a.name)} /><span className="ab-text"><span>{a.name}</span><span className="faint">{a.fragmentSlots} fragment slots</span></span></button>
            ))}</div>
          </div>
          <div className="stack" style={{ gap: 4 }}>
            <span className="small muted">Fragments {sc.fragmentMode === 'optimize' ? '(locked — the optimizer may fill the remaining slots)' : ''}</span>
            <div className="row">{frags.map((f) => {
              const on = sc.fragments.includes(f.hash);
              const full = sc.aspects.length > 0 && !on && sc.fragments.length >= slots;
              return <button key={f.hash} className="chip ab-chip" disabled={full} aria-pressed={on} title={fragLabel(f.hash) || 'No stat effect'}
                onClick={() => upd({ fragments: on ? sc.fragments.filter((x) => x !== f.hash) : [...sc.fragments, f.hash] })}>
                <AbilityIcon size={48} src={abilityIcon('fragment', f.element, f.name)} /><span className="ab-text"><span>{f.name}</span>{fragLabel(f.hash) ? <span className="faint">{fragLabel(f.hash)}</span> : null}</span>
              </button>;
            })}</div>
          </div>
          <label className="check"><input id="bp-fragopt" type="checkbox" checked={sc.fragmentMode === 'optimize'} onChange={(e) => upd({ fragmentMode: e.target.checked ? 'optimize' : 'manual' })} /> Let the optimizer fill free fragment slots with stat fragments</label>
          <div className="small">Fragment stats: {STAT_IDS.some((_, k) => vec[k]) ? STAT_DISPLAY.map((s) => STAT_IDS.indexOf(s)).map((k) => [STAT_IDS[k], k] as const).map(([s, k]) => vec[k] ? <span key={s} className={`chip ${vec[k] > 0 ? 'good' : 'bad'}`} style={{ marginRight: 4 }}>{vec[k] > 0 ? '+' : ''}{vec[k]} {statLabel(s)}</span> : null) : <span className="muted">none</span>}</div>
        </>
      )}
      <div className="row">
        <select id="bp-scpreset" aria-label="Load subclass preset" value="" onChange={(e) => { const p = presets.find((x) => x.id === e.target.value); if (p?.subclass) upd(p.subclass); }}>
          <option value="">Load subclass preset…</option>
          {presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <button className="btn small" disabled={!sc.element} onClick={() => S.savePreset({ id: uid(), kind: 'subclass', classType: cls, name: `${ELEMENT_LABEL[sc.element!]} — ${b.name}`, subclass: sc })}>Save as preset</button>
      </div>
    </section>
  );
}

// ---------------- Stat priorities ----------------
export function Priorities({ go }: { go: (v: string) => void }) {
  const S = useStore();
  const [b, save] = useActiveBuild();
  const run = useRun();
  if (!b) return <div className="page"><div className="empty">Create a build in the Build Planner first.</div></div>;
  const upd = (s: StatId, p: Partial<StatGoal>) => save({ ...b, stats: { ...b.stats, [s]: { ...b.stats[s], ...p } } });
  const presets = S.presets.filter((p) => p.kind === 'priorities');
  const groups = [1, 2, 3, 4, 5, 6].map((p) => ({ p, stats: STAT_DISPLAY.filter((s) => b.stats[s].priority === p) })).filter((g) => g.stats.length);
  const unrated = STAT_DISPLAY.filter((s) => b.stats[s].priority == null);
  return (
    <div className="page">
      <div className="page-head">
        <div><span className="eyebrow">{classLabel(b.classType)} · Stat Priorities</span><h1>{b.name}</h1>
          <span className="muted small">Priority decides what the optimizer protects first; targets decide when a stat is “done”. Ties share a rank.</span></div>
        <BuildPicker />
      </div>
      <WithRail build={b} go={go}>
      <StatBudgetPanel build={b} />
      <div className="panel">
        <div className="scroll-x">
          <table>
            <thead><tr><th>Stat</th><th>Priority</th><th style={{ minWidth: 200 }}>Target (0–200)</th><th>Hard min</th><th>Hard max</th><th>Value above target</th></tr></thead>
            <tbody>
              {STAT_DISPLAY.map((s) => {
                const g = b.stats[s];
                return (
                  <tr key={s}>
                    <td><b>{statLabel(s)}</b></td>
                    <td>
                      <select id={`pr-${s}`} value={g.priority ?? ''} onChange={(e) => upd(s, { priority: e.target.value ? Number(e.target.value) : null })}>
                        <option value="">Unrated</option>{[1, 2, 3, 4, 5, 6].map((p) => <option key={p} value={p}>P{p}</option>)}
                      </select>
                    </td>
                    <td>
                      <div className="row" style={{ flexWrap: 'nowrap' }}>
                        <input id={`tg-r-${s}`} type="range" min={0} max={200} step={5} value={g.target} onChange={(e) => upd(s, { target: Number(e.target.value) })} aria-label={`${statLabel(s)} target`} />
                        <input id={`tg-${s}`} type="number" min={0} max={200} value={g.target} style={{ width: 70 }} onChange={(e) => upd(s, { target: Math.max(0, Math.min(200, Number(e.target.value) || 0)) })} />
                      </div>
                    </td>
                    <td><input id={`mn-${s}`} type="number" min={0} max={200} placeholder="—" value={g.min ?? ''} style={{ width: 70 }} onChange={(e) => upd(s, { min: e.target.value === '' ? null : Math.max(0, Math.min(200, Number(e.target.value))) })} /></td>
                    <td><input id={`mx-${s}`} type="number" min={0} max={200} placeholder="—" value={g.max ?? ''} style={{ width: 70 }} onChange={(e) => upd(s, { max: e.target.value === '' ? null : Math.max(0, Math.min(200, Number(e.target.value))) })} /></td>
                    <td><label className="check"><input id={`mz-${s}`} type="checkbox" checked={!!g.maximize} disabled={g.priority == null} onChange={(e) => upd(s, { maximize: e.target.checked })} /> Keep maximizing</label></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="stack small">
          <span className="eyebrow">How the optimizer reads this</span>
          {groups.length ? (
            <ol className="plain" style={{ listStyle: 'none', paddingLeft: 0 }}>
              {groups.map((g) => <li key={g.p}><b>{priorityLabel(g.p)}</b> — {g.stats.map((s) => `${statLabel(s)} ${b.stats[s].maximize ? `${b.stats[s].target}+ (keep going to 200)` : b.stats[s].target}`).join(' = ')}{g.stats.length > 1 ? ' (balanced: smallest worst shortfall, then smallest total shortfall)' : ''}</li>)}
              {unrated.length > 0 && <li className="muted">Unrated — {unrated.map(statLabel).join(', ')}: shown in results, never traded for.</li>}
            </ol>
          ) : <span className="muted">Rank at least one stat.</span>}
          {STAT_IDS.some((s) => b.stats[s].min || b.stats[s].max != null) && <span className="muted">Hard limits apply before any priority: {STAT_DISPLAY.filter((s) => b.stats[s].min || b.stats[s].max != null).map((s) => `${statLabel(s)} ${b.stats[s].min ? `≥ ${b.stats[s].min}` : ''}${b.stats[s].max != null ? ` ≤ ${b.stats[s].max}` : ''}`).join(', ')}.</span>}
        </div>
      </div>
      <div className="row">
        <select id="pr-preset" aria-label="Load priority preset" value="" style={{ maxWidth: 280 }} onChange={(e) => { const p = presets.find((x) => x.id === e.target.value); if (p?.stats) save({ ...b, stats: p.stats }); }}>
          <option value="">Load priority preset…</option>
          {presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <button className="btn" onClick={() => S.savePreset({ id: uid(), kind: 'priorities', name: `Priorities — ${b.name}`, stats: b.stats })}>Save as preset</button>
      </div>
      <BuildCheckPanel build={b} />
      </WithRail>
    </div>
  );
}
