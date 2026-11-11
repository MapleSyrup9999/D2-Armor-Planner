// Import DIM's armor spreadsheet (DIM → Organizer → Armor → CSV, file "destiny-armor.csv").
// Column format follows DIM's source (app/organizer/Columns.tsx, app/inventory/spreadsheets.ts,
// app/utils/csv.ts as of Nov 2026):
//   Name, Hash, Id ("123" wrapped in quotes), Tag, Rarity, Tier (gear tier), Type, Equippable,
//   Energy Capacity, Archetype, Tertiary Stat, Tuning Stat, Masterwork Tier (blank = 0), Locked,
//   Weapons..Melee (current), "Weapons (Base)".."Melee (Base)", Notes, Perks 0..N
//   (plug names; the slotted plug ends with "*"). PapaParse escapeFormulae prefixes values that
//   start with + - = @ with an apostrophe, e.g. "'+Grenade / -Melee*".
import {
  ARCHETYPES, archetypeById, ARMOR_SETS, EXOTICS, exoticByHash, MW_MAX, setByItemHash,
} from '../engine/gameData';
import { newItem } from '../engine/factory';
import { breakdown, isTuningLegal, validateItem } from '../engine/stats';
import { ArmorItem, ClassId, SlotId, StatId, StatModChoice, STAT_IDS, TuningChoice } from '../engine/types';

export interface DimRow { line: number; name: string; item: ArmorItem | null; problems: string[]; warnings: string[]; dimTag: string }

export interface DimParse {
  rows: DimRow[];
  /** Pieces ready to import (Armor 3.0, valid). */
  ok: DimRow[];
  /** Armor 3.0 pieces that failed validation. */
  invalid: DimRow[];
  /** Rows skipped on purpose (older armor, non-armor, unknown class). */
  skipped: { line: number; name: string; reason: string }[];
  headerProblems: string[];
}

const STAT_LABEL: Record<StatId, string> = { weapons: 'Weapons', health: 'Health', class: 'Class', grenade: 'Grenade', super: 'Super', melee: 'Melee' };
const CLASS_BY_NAME: Record<string, ClassId> = { titan: 'titan', hunter: 'hunter', warlock: 'warlock' };
const SLOT_BY_TYPE: Record<string, SlotId> = {
  helmet: 'helmet', gauntlets: 'gauntlets', 'chest armor': 'chest', 'leg armor': 'legs',
  'hunter cloak': 'classItem', 'titan mark': 'classItem', 'warlock bond': 'classItem', 'class armor': 'classItem', 'class item': 'classItem',
};
const ARCH_BY_NAME = new Map(ARCHETYPES.map((a) => [a.label.toLowerCase(), a.id]));
const EXOTIC_BY_NAME = new Map(EXOTICS.map((e) => [`${e.classType}|${e.name.toLowerCase()}`, e]));

/** RFC 4180 parser (quoted fields, doubled quotes, newlines inside quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cur = '', q = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

/** Undo PapaParse formula escaping and DIM's quoted ids. */
const clean = (v: string | undefined) => {
  let x = (v ?? '').trim();
  if (/^'[=+\-@\t\r]/.test(x)) x = x.slice(1);
  if (x.length >= 2 && x.startsWith('"') && x.endsWith('"')) x = x.slice(1, -1);
  return x;
};

const statFromName = (v: string): StatId | null => {
  const k = v.trim().toLowerCase();
  if ((STAT_IDS as readonly string[]).includes(k)) return k as StatId;
  // DIM's older search names
  const old: Record<string, StatId> = { mobility: 'weapons', resilience: 'health', recovery: 'class', discipline: 'grenade', intellect: 'super', strength: 'melee' };
  return old[k] ?? null;
};

export function parseDimArmorCsv(text: string): DimParse {
  const table = parseCsv(text);
  const headerProblems: string[] = [];
  if (!table.length) return { rows: [], ok: [], invalid: [], skipped: [], headerProblems: ['The file is empty.'] };
  const head = table[0].map((h) => clean(h));
  const col = (name: string) => head.indexOf(name);
  const need = ['Name', 'Hash', 'Id', 'Type', 'Archetype', 'Tertiary Stat', 'Tier', ...STAT_IDS.map((s) => `${STAT_LABEL[s]} (Base)`)];
  const missing = need.filter((n) => col(n) < 0);
  if (missing.length) {
    if (col('Archetype') < 0 && col('Mobility') >= 0) headerProblems.push('This looks like an older DIM export without Armor 3.0 columns. Update DIM and export again.');
    else if (col('Category') >= 0 && col('Archetype') >= 0 && col('Weapons (Base)') < 0) headerProblems.push('This is DIM’s weapon export. Export armor instead (Organizer → Armor → CSV).');
    headerProblems.push(`Missing DIM columns: ${missing.join(', ')}.`);
    return { rows: [], ok: [], invalid: [], skipped: [], headerProblems };
  }
  const perkCols = head.map((h, i) => (/^Perks \d+$/.test(h) ? i : -1)).filter((i) => i >= 0);
  const get = (r: string[], name: string) => { const i = col(name); return i < 0 ? '' : clean(r[i]); };

  const rows: DimRow[] = [];
  const skipped: DimParse['skipped'] = [];
  table.slice(1).forEach((r, idx) => {
    const line = idx + 2;
    const name = get(r, 'Name');
    const hash = Number(get(r, 'Hash')) || 0;
    const type = get(r, 'Type').toLowerCase();
    const archName = get(r, 'Archetype');
    const tier = Number(get(r, 'Tier')) || 0;
    const exoticByH = exoticByHash.get(hash);
    const set = setByItemHash.get(hash);
    const rarity = get(r, 'Rarity').toLowerCase() === 'exotic' ? 'exotic' : 'legendary';
    if (get(r, 'Rarity') && !['legendary', 'exotic'].includes(get(r, 'Rarity').toLowerCase())) { skipped.push({ line, name, reason: `${get(r, 'Rarity')} rarity` }); return; }

    // slot & class: manifest data first (language independent), then DIM's text columns
    const setItem = set?.itemHashes.find((x) => x.itemHash === hash);
    let slot: SlotId | undefined = setItem?.slot ?? exoticByH?.slot ?? SLOT_BY_TYPE[type];
    let cls: ClassId | undefined = setItem?.classType ?? exoticByH?.classType ?? CLASS_BY_NAME[get(r, 'Equippable').toLowerCase()];
    if (!cls && slot === 'classItem') cls = type.startsWith('hunter') ? 'hunter' : type.startsWith('titan') ? 'titan' : type.startsWith('warlock') ? 'warlock' : undefined;
    const exotic = exoticByH ?? (rarity === 'exotic' && cls ? EXOTIC_BY_NAME.get(`${cls}|${name.toLowerCase()}`) : undefined);
    if (exotic) { slot = exotic.slot; cls = exotic.classType; }
    if (!slot) { skipped.push({ line, name, reason: `Not armor (${get(r, 'Type') || 'unknown type'})` }); return; }
    if (!cls) { skipped.push({ line, name, reason: 'Class not recognised (set DIM’s language to English or check the Equippable column)' }); return; }
    if (!archName || tier === 0) { skipped.push({ line, name, reason: 'Older armor (no Armor 3.0 archetype/tier)' }); return; }

    const problems: string[] = [];
    const warnings: string[] = [];
    const archetype = ARCH_BY_NAME.get(archName.toLowerCase()) ?? null;
    if (!archetype) problems.push(`Unknown archetype “${archName}”.`);
    const tertiary = statFromName(get(r, 'Tertiary Stat'));
    const tunedRaw = get(r, 'Tuning Stat');
    const tunedStat = tunedRaw ? statFromName(tunedRaw) : null;
    const base = STAT_IDS.map((s) => Number(get(r, `${STAT_LABEL[s]} (Base)`)) || 0);
    const current = STAT_IDS.map((s) => Number(get(r, STAT_LABEL[s])));
    const mwRaw = get(r, 'Masterwork Tier');
    const mw = Math.max(0, Math.min(MW_MAX, Number(mwRaw) || 0));

    // equipped stat mod and tuning from the slotted ("*") perk names
    let statMod: StatModChoice | null = null;
    const spirits: string[] = [];
    let tuning: TuningChoice = { kind: 'none' };
    for (const i of perkCols) {
      const p = clean(r[i]);
      if (!p.endsWith('*')) continue;
      const n = p.slice(0, -1).trim();
      const m = n.match(/^(Minor )?(Weapons|Health|Class|Grenade|Super|Melee) Mod$/i);
      if (m) { statMod = { size: m[1] ? 'minor' : 'major', stat: m[2].toLowerCase() as StatId }; continue; }
      const t = n.match(/^\+(Weapons|Health|Class|Grenade|Super|Melee) \/ -(Weapons|Health|Class|Grenade|Super|Melee)$/i);
      if (t) { tuning = { kind: 'transfer', plus: t[1].toLowerCase() as StatId, minus: t[2].toLowerCase() as StatId }; continue; }
      if (/^Balanced Tuning$/i.test(n)) { tuning = { kind: 'balanced' }; continue; }
      if (/^Spirit of /i.test(n)) spirits.push(n);
    }

    // set membership comes only from the manifest's set item list (avoids look-alike older armor)
    let setHash: number | null = rarity === 'exotic' ? null : set?.hash ?? null;
    if (rarity === 'legendary' && !set) {
      const look = ARMOR_SETS.find((s) => name.toLowerCase().startsWith(s.name.toLowerCase() + ' ') || name.toLowerCase().startsWith(s.manifestName.toLowerCase()));
      if (look) warnings.push(`Named like ${look.name}, but this item is not a member of that set in the manifest, so it gives no set bonus.`);
      setHash = null;
    }
    const isCollectionsRoll = rarity === 'exotic' && tier < 5;
    const tag = get(r, 'Tag').toLowerCase();
    const it = newItem({
      classType: cls, slot, rarity, setHash, exoticHash: exotic?.hash ?? null, tier, isCollectionsRoll,
      archetype, tertiary, tunedStat: rarity === 'exotic' ? null : tunedStat,
      // DIM leaves Tuning Stat blank when the socket offers tuners for several stats
      tuneAnyStat: rarity === 'legendary' && tier >= 5 && !tunedStat,
      baseStats: base, masterworkLevel: mw, equippedStatMod: statMod, equippedTuning: tuning,
      exoticPerks: exotic?.isClassItem && spirits.length ? spirits : undefined,
      favorite: tag === 'favorite', status: 'owned', name: name || undefined,
      bungie: { itemHash: hash || undefined, instanceId: get(r, 'Id') || undefined },
      notes: get(r, 'Notes') || undefined,
    });
    if (rarity === 'exotic' && !exotic) warnings.push('Exotic not in the Armor 3.0 Exotic list; it can still be used as recorded.');
    if (!isTuningLegal(it, tuning)) { warnings.push('Slotted tuning mod does not match this item’s tuned stat; ignored.'); it.equippedTuning = { kind: 'none' }; }
    for (const v of validateItem(it)) (v.level === 'error' ? problems : warnings).push(v.message);
    // cross-check our math against DIM's current stat totals
    if (current.every((x) => Number.isFinite(x)) && !problems.length) {
      const ours = breakdown(base, mw, it.equippedTuning, it.equippedStatMod).total;
      const diff = STAT_IDS.filter((_, k) => ours[k] !== current[k]);
      if (diff.length) warnings.push(`Current stats differ from DIM for ${diff.map((s) => STAT_LABEL[s]).join(', ')} (DIM ${diff.map((s) => current[STAT_IDS.indexOf(s)]).join('/')}, calculated ${diff.map((s) => ours[STAT_IDS.indexOf(s)]).join('/')}). Other mods or effects may be slotted; base stats are used for planning.`);
    }
    rows.push({ line, name, item: problems.length ? null : it, problems, warnings, dimTag: tag });
  });
  return { rows, ok: rows.filter((r) => r.item), invalid: rows.filter((r) => !r.item), skipped, headerProblems };
}

export interface DimMergePlan {
  added: ArmorItem[];
  updated: { before: ArmorItem; after: ArmorItem; changes: string[] }[];
  unchanged: number;
  lockedSkipped: ArmorItem[];
  /** Previously imported pieces (have a Bungie instance id) that are no longer in DIM. */
  missing: ArmorItem[];
}

/** Plan how DIM rows merge into the inventory, keyed by Bungie instance id. Keeps local-only fields. */
export function planDimMerge(existing: ArmorItem[], incoming: ArmorItem[], opts: { skipJunk: boolean; rows: DimRow[] }): DimMergePlan {
  const byInst = new Map(existing.filter((i) => i.bungie?.instanceId).map((i) => [i.bungie!.instanceId!, i]));
  const junk = new Set(opts.rows.filter((r) => r.dimTag === 'junk' && r.item).map((r) => r.item!.id));
  const plan: DimMergePlan = { added: [], updated: [], unchanged: 0, lockedSkipped: [], missing: [] };
  const seen = new Set<string>();
  for (const it of incoming) {
    const inst = it.bungie?.instanceId;
    if (inst) seen.add(inst);
    if (opts.skipJunk && junk.has(it.id)) continue;
    const prev = inst ? byInst.get(inst) : undefined;
    if (!prev) { plan.added.push(it); continue; }
    if (prev.locked) { plan.lockedSkipped.push(prev); continue; }
    const after: ArmorItem = {
      ...prev,
      name: it.name, classType: it.classType, slot: it.slot, rarity: it.rarity, setHash: it.setHash, exoticHash: it.exoticHash,
      tier: it.tier, isCollectionsRoll: it.isCollectionsRoll, archetype: it.archetype, tertiary: it.tertiary, tunedStat: it.tunedStat,
      baseStats: it.baseStats, masterworkLevel: it.masterworkLevel, exoticPerks: it.exoticPerks,
      equippedStatMod: prev.lockMods ? prev.equippedStatMod : it.equippedStatMod,
      equippedTuning: prev.lockMods ? prev.equippedTuning : it.equippedTuning,
      favorite: prev.favorite || it.favorite, status: 'owned', bungie: it.bungie,
      notes: prev.notes || it.notes,
    };
    const changes: string[] = [];
    if (prev.masterworkLevel !== after.masterworkLevel) changes.push(`masterwork ${prev.masterworkLevel} → ${after.masterworkLevel}`);
    if (prev.baseStats.join() !== after.baseStats.join()) changes.push('base stats');
    if (prev.tier !== after.tier) changes.push(`tier ${prev.tier} → ${after.tier}`);
    if (prev.archetype !== after.archetype || prev.tertiary !== after.tertiary || prev.tunedStat !== after.tunedStat) changes.push('roll');
    if (JSON.stringify(prev.equippedStatMod) !== JSON.stringify(after.equippedStatMod) || JSON.stringify(prev.equippedTuning) !== JSON.stringify(after.equippedTuning)) changes.push('mods');
    if (prev.setHash !== after.setHash) changes.push('set');
    if ((prev.exoticPerks ?? []).join() !== (after.exoticPerks ?? []).join()) changes.push('perks');
    if (prev.name !== after.name) changes.push('name');
    if (changes.length) plan.updated.push({ before: prev, after, changes });
    else plan.unchanged++;
  }
  plan.missing = existing.filter((i) => i.bungie?.instanceId && !seen.has(i.bungie.instanceId) && i.status === 'owned');
  return plan;
}

export const archetypeLabel = (a: string | null) => (a ? archetypeById.get(a)?.label ?? a : '—');
