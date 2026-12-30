import { describe, expect, it } from 'vitest';
import { ARMOR_SETS, EXOTICS } from '../src/engine/gameData';
import { newItem } from '../src/engine/factory';
import { tier5Base } from '../src/engine/stats';
import { armorSheets, armorWorkbook, GRID_ARCHETYPES, rollStats, slotGrid, sortForExport } from '../src/store/armorExport';
import { ArmorItem, SlotId, StatId } from '../src/engine/types';

const GH = ARMOR_SETS.find((s) => s.name === 'Great Hunt')!.hash;
const AM = ARMOR_SETS.find((s) => s.name === "Atheon's Memory")!.hash;
const t5 = (slot: SlotId, archetype: string, tertiary: StatId, extra: Partial<ArmorItem> = {}) =>
  newItem({ classType: 'hunter', slot, archetype, tertiary, tier: 5, baseStats: tier5Base(archetype, tertiary), masterworkLevel: 5, ...extra });

describe('armor spreadsheet export', () => {
  const items = [
    t5('legs', 'gunner', 'health', { setHash: GH }),          // Weapons / Grenade / Health
    t5('helmet', 'brawler', 'class', { setHash: GH }),        // Melee / Health / Class
    t5('chest', 'bulwark', 'melee', { setHash: AM }),         // Health / Class / Melee
    t5('helmet', 'bulwark', 'grenade', { setHash: GH }),      // Health / Class / Grenade
    t5(EXOTICS.find((e) => e.classType === 'hunter')!.slot, 'grenadier', 'class', { rarity: 'exotic', exoticHash: EXOTICS.find((e) => e.classType === 'hunter')!.hash }),
    newItem({ classType: 'hunter', slot: 'gauntlets', tier: 3, baseStats: [5, 12, 0, 18, 0, 9] }), // no archetype
  ];
  it('orders by set, then primary, secondary and tertiary in in-game order', () => {
    const rows = sortForExport(items).map((i) => { const r = rollStats(i); return [i.rarity === 'exotic' ? 'Exotic' : i.setHash, r.primary, r.secondary, r.tertiary]; });
    expect(rows).toEqual([
      [AM, 'health', 'class', 'melee'],
      [GH, 'health', 'class', 'grenade'],
      [GH, 'melee', 'health', 'class'],
      [GH, 'weapons', 'grenade', 'health'],
      [null, 'grenade', 'health', 'melee'],   // "No set", stats from base values 18 / 12 / 9
      ['Exotic', 'grenade', 'super', 'class'],
    ]);
  });
  it('builds a workbook with a sheet per class and a summary', () => {
    const sheets = armorSheets(items);
    expect(sheets.map((s) => s.name)).toEqual(['Titan', 'Hunter', 'Warlock', 'Titan list', 'Hunter list', 'Warlock list', 'Sets summary', 'Armor sets']);
    const list = sheets[4];
    expect(list.rows[0].slice(0, 6)).toEqual(['Set', 'Slot', 'Name', 'Primary', 'Secondary', 'Tertiary']);
    expect(list.rows.length).toBe(items.filter((i) => i.rarity === 'legendary').length + 1); // Exotics left out
    expect(sheets[3].rows.length).toBe(1); // empty classes still get their tabs
    const sets = sheets[7];
    expect(sets.rows.length).toBe(ARMOR_SETS.length + 1);
    const cr = sets.rows.find((r) => (r[0] as { v: string }).v === 'Crystocrene')!;
    expect(JSON.stringify(cr)).toContain('Heavy Ammo Progress');
    const bytes = armorWorkbook(items);
    expect([bytes[0], bytes[1]]).toEqual([0x50, 0x4b]); // "PK"
    const text = new TextDecoder().decode(bytes);
    for (const f of ['[Content_Types].xml', 'xl/workbook.xml', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet8.xml']) expect(text).toContain(f);
  });
  it('grid marks owned, wishlist and impossible rolls and ignores Exotics', () => {
    const grid = [
      t5('helmet', 'gunner', 'super', { rarity: 'exotic', exoticHash: EXOTICS.find((e) => e.classType === 'hunter')!.hash }),
      t5('helmet', 'gunner', 'health', { setHash: GH }),
      t5('helmet', 'gunner', 'health', { setHash: AM }),
      t5('helmet', 'bulwark', 'melee', { status: 'hypothetical' }),
    ];
    const g = slotGrid(grid, 'helmet');
    const row = (a: string) => g[GRID_ARCHETYPES.indexOf(a)];
    // columns: Health, Melee, Grenade, Super, Class, Weapons
    expect(row('gunner').map((c) => c.state)).toEqual(['owned', 'missing', 'impossible', 'missing', 'missing', 'impossible']);
    expect(row('gunner')[0].count).toBe(2);
    expect(row('bulwark').map((c) => c.state)).toEqual(['impossible', 'wishlist', 'missing', 'missing', 'impossible', 'missing']);
  });
});
