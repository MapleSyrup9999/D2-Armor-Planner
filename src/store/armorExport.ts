// Spreadsheet export of recorded Legendary armor (Exotics are left out). For every class: a grid
// sheet (each slot as archetype x tertiary, colored by what you own) and a list sheet grouped by
// armor set, then primary, secondary and tertiary stat (in-game stat order). Plus a per-set
// summary and a sheet of every armor set's 2- and 4-piece bonuses.
import { archetypeById, ARMOR_SETS, classLabel, DISPLAY_IDX, displayRank, setByHash, SetBonusDef, slotLabel, STAT_DISPLAY, statLabel } from '../engine/gameData';
import { currentItemStats } from '../engine/stats';
import { ArmorItem, CLASS_IDS, SlotId, SLOT_IDS, StatId, STAT_IDS } from '../engine/types';
import { buildXlsx, Cell, cellRef, SheetSpec, StyleBook } from './xlsx';

export interface RollStats { primary: StatId | null; secondary: StatId | null; tertiary: StatId | null; fromArchetype: boolean }

/** Primary/secondary from the archetype and tertiary from the roll; without an archetype, the three highest base stats. */
export function rollStats(it: ArmorItem): RollStats {
  const a = it.archetype ? archetypeById.get(it.archetype) : undefined;
  if (a) return { primary: a.primary, secondary: a.secondary, tertiary: it.tertiary, fromArchetype: true };
  const top = STAT_IDS.map((s, k) => ({ s, v: it.baseStats[k] })).filter((x) => x.v > 0)
    .sort((x, y) => y.v - x.v || displayRank(x.s) - displayRank(y.s)).map((x) => x.s);
  return { primary: top[0] ?? null, secondary: top[1] ?? null, tertiary: top[2] ?? null, fromArchetype: false };
}

const groupOf = (it: ArmorItem) => (it.rarity === 'exotic' ? 'Exotic' : it.setHash != null ? setByHash.get(it.setHash)?.name ?? `Set ${it.setHash}` : 'No set');
const groupRank = (g: string) => (g === 'Exotic' ? 2 : g === 'No set' ? 1 : 0);
const statRank = (s: StatId | null) => (s == null ? 99 : displayRank(s));

/** Set → primary → secondary → tertiary → slot → name. Exotics last, then "No set". */
export function sortForExport(items: ArmorItem[]): ArmorItem[] {
  return items.slice().sort((a, b) => {
    const ga = groupOf(a), gb = groupOf(b);
    const ra = rollStats(a), rb = rollStats(b);
    return groupRank(ga) - groupRank(gb) || ga.localeCompare(gb)
      || statRank(ra.primary) - statRank(rb.primary) || statRank(ra.secondary) - statRank(rb.secondary) || statRank(ra.tertiary) - statRank(rb.tertiary)
      || SLOT_IDS.indexOf(a.slot) - SLOT_IDS.indexOf(b.slot) || a.name.localeCompare(b.name);
  });
}

const label = (s: StatId | null) => (s ? statLabel(s) : '');

// ---------- grid (archetype x tertiary per slot) ----------
/** Row order of the grid: archetypes paired so each stat leads twice. */
export const GRID_ARCHETYPES = ['bulwark', 'brawler', 'grenadier', 'specialist', 'paragon', 'gunner', 'siegebreaker', 'skirmisher', 'demolitionist', 'colossus', 'reaver', 'powerhouse'];
export type GridState = 'impossible' | 'owned' | 'wishlist' | 'missing';
export interface GridCell { state: GridState; count: number }

/** Legendary rolls you have for one slot: [archetype][tertiary in display order]. Exotics are ignored. */
export function slotGrid(items: ArmorItem[], slot: SlotId): GridCell[][] {
  const archs = GRID_ARCHETYPES.filter((a) => archetypeById.has(a)).concat([...archetypeById.keys()].filter((a) => !GRID_ARCHETYPES.includes(a)));
  return archs.map((id) => {
    const a = archetypeById.get(id)!;
    return STAT_DISPLAY.map((t) => {
      if (t === a.primary || t === a.secondary) return { state: 'impossible', count: 0 };
      const here = items.filter((i) => i.rarity === 'legendary' && i.slot === slot && i.archetype === id && i.tertiary === t);
      const owned = here.filter((i) => i.status === 'owned').length;
      const wish = here.length - owned;
      return owned ? { state: 'owned', count: owned } : wish ? { state: 'wishlist', count: wish } : { state: 'missing', count: 0 };
    });
  });
}

export const GRID_STYLES: StyleBook = {
  title: { bold: true, size: 14 },
  tableTitle: { bold: true, size: 12, center: true, border: true },
  head: { bold: true, center: true, border: true },
  label: { center: true, border: true },
  owned: { fill: '92D050', center: true, border: true },
  wishlist: { fill: 'E6A0E6', center: true, border: true },
  impossible: { fill: '808080', center: true, border: true },
  missing: { center: true, border: true },
  note: { color: '595959' },
  text: { wrap: true, border: true },
  textBold: { wrap: true, border: true, bold: true },
};

function gridSheet(cls: (typeof CLASS_IDS)[number], items: ArmorItem[]): SheetSpec {
  const rows: Cell[][] = [];
  const merges: string[] = [];
  const put = (r: number, c: number, cell: Cell) => { while (rows.length <= r) rows.push([]); rows[r][c] = cell; };
  const archs = GRID_ARCHETYPES.filter((a) => archetypeById.has(a)).concat([...archetypeById.keys()].filter((a) => !GRID_ARCHETYPES.includes(a)));
  const legal = archs.length * (STAT_DISPLAY.length - 2);
  const table = (slot: SlotId, r0: number, c0: number) => {
    const g = slotGrid(items, slot);
    const have = g.flat().filter((x) => x.state === 'owned').length;
    put(r0, c0, { v: `${slotLabel(slot)} · ${have} of ${legal} rolls owned`, s: 'tableTitle' });
    for (let c = 1; c < 8; c++) put(r0, c0 + c, { v: '', s: 'tableTitle' });
    merges.push(`${cellRef(c0, r0)}:${cellRef(c0 + 7, r0)}`);
    put(r0 + 1, c0, { v: 'Primary / secondary', s: 'head' }); put(r0 + 1, c0 + 1, { v: 'Archetype', s: 'head' });
    STAT_DISPLAY.forEach((t, j) => put(r0 + 1, c0 + 2 + j, { v: statLabel(t), s: 'head' }));
    archs.forEach((id, i) => {
      const a = archetypeById.get(id)!;
      put(r0 + 2 + i, c0, { v: `${statLabel(a.primary)}/${statLabel(a.secondary)}`, s: 'label' });
      put(r0 + 2 + i, c0 + 1, { v: a.label, s: 'label' });
      g[i].forEach((x, j) => put(r0 + 2 + i, c0 + 2 + j, { v: x.count > 1 ? x.count : '', s: x.state }));
    });
  };
  put(0, 1, { v: `${classLabel(cls)} · Legendary armor rolls you own (archetype × tertiary stat)`, s: 'title' });
  const H = archs.length + 3; // table height incl. gap
  table('helmet', 2, 1); table('gauntlets', 2 + H, 1); table('chest', 2 + 2 * H, 1);
  table('legs', 2, 10); table('classItem', 2 + H, 10);
  // legend
  const L = 2 + 2 * H;
  put(L, 10, { v: 'Key', s: 'head' }); put(L, 11, { v: '', s: 'head' }); merges.push(`${cellRef(10, L)}:${cellRef(11, L)}`);
  ([
    ['owned', 'You own this roll (a number = how many copies)'],
    ['wishlist', 'On your wishlist'],
    ['missing', "You don't have it"],
    ['impossible', "Can't roll: the tertiary is never the primary or secondary stat"],
  ] as [string, string][]).forEach(([st, text], i) => { put(L + 1 + i, 10, { v: '', s: st }); put(L + 1 + i, 11, { v: text, s: 'note' }); });
  put(L + 6, 10, { v: 'Legendary armor only, all sets combined. Pieces without an archetype are only on the list sheet.', s: 'note' });
  const widths = [2, 19, 14, ...STAT_DISPLAY.map(() => 9), 3, 19, 14, ...STAT_DISPLAY.map(() => 9)];
  return { name: classLabel(cls), rows, widths, header: false, merges };
}

export function armorSheets(items: ArmorItem[]): SheetSpec[] {
  const header: Cell[] = ['Set', 'Slot', 'Name', 'Primary', 'Secondary', 'Tertiary', 'Archetype', 'Tier', 'Masterwork',
    ...STAT_DISPLAY.map((s) => `${statLabel(s)} (base)`), 'Base total', 'Current total', 'Status', 'Notes'];
  const widths = [22, 11, 30, 11, 11, 11, 15, 6, 11, ...STAT_DISPLAY.map(() => 13), 10, 13, 10, 30];
  const legendary = items.filter((i) => i.rarity === 'legendary');
  const grids: SheetSpec[] = [];
  const lists: SheetSpec[] = [];
  for (const c of CLASS_IDS) {
    const mine = sortForExport(legendary.filter((i) => i.classType === c));
    const rows: Cell[][] = [header];
    for (const it of mine) {
      const r = rollStats(it);
      const cur = currentItemStats(it).total;
      rows.push([
        groupOf(it),
        slotLabel(it.slot), it.name, label(r.primary), label(r.secondary), label(r.tertiary),
        it.archetype ? archetypeById.get(it.archetype)?.label ?? it.archetype : '(from base stats)',
        it.tier, it.masterworkLevel,
        ...DISPLAY_IDX.map((k) => it.baseStats[k]),
        it.baseStats.reduce((a, x) => a + x, 0), cur.reduce((a, x) => a + x, 0),
        it.status === 'owned' ? 'Owned' : 'Wishlist', it.notes ?? '',
      ]);
    }
    grids.push(gridSheet(c, mine));
    lists.push({ name: `${classLabel(c)} list`, rows, widths });
  }
  const sheets: SheetSpec[] = [...grids, ...lists];
  // summary: one row per class + set
  const sum: Cell[][] = [['Class', 'Set', 'Pieces', ...SLOT_IDS.map(slotLabel), 'Primary / secondary / tertiary rolls']];
  for (const c of CLASS_IDS) {
    const mine = legendary.filter((i) => i.classType === c);
    const groups = [...new Set(sortForExport(mine).map(groupOf))];
    for (const g of groups) {
      const inG = sortForExport(mine.filter((i) => groupOf(i) === g));
      const combos = new Map<string, number>();
      for (const it of inG) { const r = rollStats(it); const k = [r.primary, r.secondary, r.tertiary].map(label).filter(Boolean).join(' / ') || '?'; combos.set(k, (combos.get(k) ?? 0) + 1); }
      sum.push([classLabel(c), g, inG.length, ...SLOT_IDS.map((s) => inG.filter((i) => i.slot === s).length || ''),
        [...combos.entries()].map(([k, n]) => (n > 1 ? `${k} ×${n}` : k)).join('; ')]);
    }
  }
  sheets.push({ name: 'Sets summary', rows: sum, widths: [10, 24, 8, 9, 11, 8, 8, 10, 70] });
  sheets.push(setBonusSheet());
  return sheets;
}

/** Every Armor 3.0 set: source, classes, and both bonuses with their exact values and Aegis's tier. */
export function setBonusSheet(): SheetSpec {
  const b = (x: SetBonusDef, s: string) => [{ v: x.name, s: 'textBold' }, { v: x.description, s }, { v: x.details?.compendiumText ?? '', s }, { v: x.details?.aegis.tier ?? '', s: 'label' }] as Cell[];
  const rows: Cell[][] = [[
    'Set', 'Source', 'Classes',
    '2-piece bonus', '2-piece effect', '2-piece values (Destiny Data Compendium)', '2-piece Aegis tier',
    '4-piece bonus', '4-piece effect', '4-piece values (Destiny Data Compendium)', '4-piece Aegis tier',
  ]];
  for (const s of ARMOR_SETS.slice().sort((a, c) => a.name.localeCompare(c.name))) {
    rows.push([{ v: s.name, s: 'textBold' }, { v: s.source, s: 'text' }, { v: s.classes.map(classLabel).join(', '), s: 'text' }, ...b(s.twoPiece, 'text'), ...b(s.fourPiece, 'text')]);
  }
  return { name: 'Armor sets', rows, widths: [20, 22, 12, 20, 45, 55, 9, 20, 45, 55, 9] };
}

export const armorWorkbook = (items: ArmorItem[]) => buildXlsx(armorSheets(items), GRID_STYLES);
