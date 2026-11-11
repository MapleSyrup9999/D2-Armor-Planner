import Papa from 'papaparse';
import { describe, expect, it } from 'vitest';
import { ARMOR_SETS, EXOTICS } from '../src/engine/gameData';
import { optimize } from '../src/engine/optimize';
import { newBuild } from '../src/engine/factory';
import { parseDimArmorCsv, planDimMerge } from '../src/store/dim';

// Build a CSV the way DIM does: rows of objects -> Papa.unparse(..., { escapeFormulae: true }),
// Id written as `"${id}"`, perks unpacked to "Perks 0..N", slotted plug suffixed with "*".
const STATS = ['Weapons', 'Health', 'Class', 'Grenade', 'Super', 'Melee'];
function dimCsv(rows: Record<string, unknown>[]) {
  const maxPerks = Math.max(...rows.map((r) => ((r.Perks as string[]) ?? []).length));
  const cols = ['Name', 'Hash', 'Id', 'Tag', 'Rarity', 'Tier', 'Type', 'Source', 'Equippable', 'Power', 'Energy Capacity', 'Archetype', 'Tertiary Stat', 'Tuning Stat', 'Masterwork Tier', 'Location', 'Locked', 'Equipped', 'Year', 'Season',
    ...STATS, 'Total', ...STATS.map((s) => `${s} (Base)`), 'Total (Base)', 'Loadouts', 'Notes', ...Array.from({ length: maxPerks }, (_, i) => `Perks ${i}`)];
  const data = rows.map((r) => {
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(r)) if (k !== 'Perks' && v !== undefined && v !== null) o[k] = v;
    ((r.Perks as string[]) ?? []).forEach((p, i) => { o[`Perks ${i}`] = p; });
    return o;
  });
  return Papa.unparse(data, { columns: cols, escapeFormulae: true });
}
const stats = (cur: number[], base: number[]) => Object.fromEntries([...STATS.map((s, i) => [s, cur[i]]), ['Total', cur.reduce((a, b) => a + b)], ...STATS.map((s, i) => [`${s} (Base)`, base[i]]), ['Total (Base)', base.reduce((a, b) => a + b)]]);

const ss = ARMOR_SETS.find((s) => s.name === 'Seventh Seraph')!;
const ssHelm = ss.itemHashes.find((i) => i.classType === 'warlock' && i.slot === 'helmet')!.itemHash;
const ssLegs = ss.itemHashes.find((i) => i.classType === 'warlock' && i.slot === 'legs')!.itemHash;
const sun = EXOTICS.find((e) => e.name === 'Sunbracers')!;

// Grenadier (Grenade 30 / Super 25), tertiary Class 20, MW 3, tuning +Grenade/-Melee, +10 Grenade mod
const helmBase = [0, 0, 20, 30, 25, 0];
const helmCur = [3, 3, 20, 30 + 5 + 10, 25, 3 - 5];
const rows = [
  { Name: 'Seventh Seraph Hood', Hash: ssHelm, Id: '"6917529901000000001"', Tag: 'favorite', Rarity: 'Legendary', Tier: 5, Type: 'Helmet', Equippable: 'Warlock', 'Energy Capacity': 11, Archetype: 'Grenadier', 'Tertiary Stat': 'class', 'Tuning Stat': 'grenade', 'Masterwork Tier': 3, Locked: true, ...stats(helmCur, helmBase),
    Perks: ['Grenadier*', 'Grenade Mod*', '+Grenade / -Melee*', 'Balanced Tuning', '+Grenade / -Weapons'] },
  // MW 0 is written blank; Demolitionist Grenade 30 / Class 25, tertiary Health 20
  { Name: 'Seventh Seraph Boots', Hash: ssLegs, Id: '"6917529901000000002"', Rarity: 'Legendary', Tier: 5, Type: 'Leg Armor', Equippable: 'Warlock', Archetype: 'Demolitionist', 'Tertiary Stat': 'health', 'Tuning Stat': 'super', ...stats([0, 20, 25, 30, 0, 0], [0, 20, 25, 30, 0, 0]), Perks: ['Demolitionist*'] },
  { Name: 'Sunbracers', Hash: sun.hash, Id: '"6917529901000000003"', Rarity: 'Exotic', Tier: 5, Type: 'Gauntlets', Equippable: 'Warlock', Archetype: 'Grenadier', 'Tertiary Stat': 'class', 'Masterwork Tier': 5, ...stats([5, 5, 20, 30, 25, 5], [0, 0, 20, 30, 25, 0]), Perks: ['Grenadier*'] },
  // Tier 3, no tuning, Specialist (Class 26, Weapons 22) tertiary Grenade 18
  { Name: 'Iron-clad Robes', Hash: 123456789, Id: '"6917529901000000004"', Tag: 'junk', Rarity: 'Legendary', Tier: 3, Type: 'Chest Armor', Equippable: 'Warlock', Archetype: 'Specialist', 'Tertiary Stat': 'grenade', ...stats([22, 0, 26, 18, 0, 0], [22, 0, 26, 18, 0, 0]) },
  // look-alike older Smoke Jumper (hash not in the set) -> no set bonus, warning
  { Name: 'Smoke Jumper Mask', Hash: 999000111, Id: '"6917529901000000005"', Rarity: 'Legendary', Tier: 5, Type: 'Helmet', Equippable: 'Hunter', Archetype: 'Gunner', 'Tertiary Stat': 'super', 'Tuning Stat': 'weapons', 'Masterwork Tier': 5, ...stats([30, 5, 5, 25, 20, 5], [30, 0, 0, 25, 20, 0]) },
  // older Armor 2.0 piece: no archetype, tier 0
  { Name: 'Old Helm', Hash: 111, Id: '"6917529901000000006"', Rarity: 'Legendary', Tier: 0, Type: 'Helmet', Equippable: 'Titan', ...stats([10, 10, 10, 10, 10, 10], [10, 10, 10, 10, 10, 10]) },
  // broken roll: tier 5 but wrong numbers
  { Name: 'Weird Gloves', Hash: 222, Id: '"6917529901000000007"', Rarity: 'Legendary', Tier: 5, Type: 'Gauntlets', Equippable: 'Titan', Archetype: 'Bulwark', 'Tertiary Stat': 'melee', ...stats([0, 31, 25, 0, 0, 20], [0, 31, 25, 0, 0, 20]) },
  // flexible-tuning Legendary (DIM leaves Tuning Stat blank): Specialist Class 30 / Weapons 25, tertiary Super 20, MW 2, +Grenade/-Health
  { Name: 'Triumphal Anthem Helm', Hash: 3855332578, Id: '"6917529901000000009"', Rarity: 'Legendary', Tier: 5, Type: 'Helmet', Equippable: 'Hunter', Archetype: 'Specialist', 'Tertiary Stat': 'super', 'Masterwork Tier': 2, ...stats([25, -3, 30, 7, 20 + 10, 2], [25, 0, 30, 0, 20, 0]), Perks: ['Super Mod*', "+Grenade / -Health*"] },
  // Exotic class item: Paragon (Super 30 / Melee 25), tertiary Health 20, MW 4, two Spirit perks
  { Name: 'Solipsism', Hash: 2273643087, Id: '"6917529901000000010"', Rarity: 'Exotic', Tier: 5, Type: 'Warlock Bond', Equippable: 'Warlock', Archetype: 'Paragon', 'Tertiary Stat': 'health', 'Masterwork Tier': 4, ...stats([4, 20, 4, 4, 30, 25], [0, 20, 0, 0, 30, 25]),
    Perks: ['Paragon*', 'Spirit of Osmiomancy*', 'Spirit of Verity*', 'Empty Mod Socket*'] },
  { Name: 'Solipsism', Hash: 2273643087, Id: '"6917529901000000011"', Rarity: 'Exotic', Tier: 5, Type: 'Warlock Bond', Equippable: 'Warlock', Archetype: 'Paragon', 'Tertiary Stat': 'health', ...stats([0, 20, 0, 0, 30, 25], [0, 20, 0, 0, 30, 25]),
    Perks: ['Paragon*', 'Spirit of Apotheosis*', 'Spirit of Verity*'] },
  // a Hunter cloak identified only by Type text
  { Name: 'Plain Cloak', Hash: 333, Id: '"6917529901000000008"', Rarity: 'Legendary', Tier: 4, Type: 'Hunter Cloak', Equippable: 'Hunter', Archetype: 'Paragon', 'Tertiary Stat': 'weapons', ...stats([18, 0, 0, 0, 28, 24], [18, 0, 0, 0, 28, 24]) },
];

describe('DIM armor CSV import', () => {
  const csv = dimCsv(rows);
  const p = parseDimArmorCsv(csv);

  it('reads DIM’s escaped values exactly', () => {
    expect(csv).toContain(`"""6917529901000000001"""`); // DIM quotes ids, PapaParse quotes again
    expect(csv).toContain(`'+Grenade / -Melee*`); // formula escaping
    expect(p.headerProblems).toEqual([]);
  });

  it('maps a Tier 5 set piece, its masterwork, tuning and mod', () => {
    const h = p.ok.find((r) => r.name === 'Seventh Seraph Hood')!.item!;
    expect(h.setHash).toBe(ss.hash);
    expect(h.classType).toBe('warlock');
    expect(h.slot).toBe('helmet');
    expect(h.archetype).toBe('grenadier');
    expect(h.tertiary).toBe('class');
    expect(h.tunedStat).toBe('grenade');
    expect(h.masterworkLevel).toBe(3);
    expect(h.baseStats).toEqual(helmBase);
    expect(h.equippedStatMod).toEqual({ size: 'major', stat: 'grenade' });
    expect(h.equippedTuning).toEqual({ kind: 'transfer', plus: 'grenade', minus: 'melee' });
    expect(h.bungie?.instanceId).toBe('6917529901000000001');
    expect(h.favorite).toBe(true);
    expect(p.ok.find((r) => r.name === 'Seventh Seraph Hood')!.warnings.filter((w) => /differ/.test(w))).toEqual([]);
  });

  it('treats blank masterwork as 0, identifies exotics and lower tiers', () => {
    expect(p.ok.find((r) => r.name === 'Seventh Seraph Boots')!.item!.masterworkLevel).toBe(0);
    const s = p.ok.find((r) => r.name === 'Sunbracers')!.item!;
    expect(s.rarity).toBe('exotic');
    expect(s.exoticHash).toBe(sun.hash);
    expect(s.setHash).toBeNull();
    const t3 = p.ok.find((r) => r.name === 'Iron-clad Robes')!.item!;
    expect(t3.tier).toBe(3);
    expect(t3.slot).toBe('chest');
    const cloak = p.ok.find((r) => r.name === 'Plain Cloak')!.item!;
    expect(cloak.slot).toBe('classItem');
    expect(cloak.classType).toBe('hunter');
  });

  it('handles flexible-tuning Legendaries and negative piece stats like DIM', () => {
    const r = p.ok.find((x) => x.name === 'Triumphal Anthem Helm')!;
    expect(r.item!.tuneAnyStat).toBe(true);
    expect(r.item!.equippedTuning).toEqual({ kind: 'transfer', plus: 'grenade', minus: 'health' });
    expect(r.warnings).toEqual([]);
  });

  it('does not give look-alike older armor a set bonus', () => {
    const r = p.ok.find((x) => x.name === 'Smoke Jumper Mask')!;
    expect(r.item!.setHash).toBeNull();
    expect(r.warnings.join(' ')).toMatch(/not a member/);
  });

  it('skips Armor 2.0 and rejects impossible rolls', () => {
    expect(p.skipped.map((s) => s.name)).toContain('Old Helm');
    expect(p.invalid.map((r) => r.name)).toContain('Weird Gloves');
  });

  it('re-importing updates by instance id, keeps local fields, finds dismantled pieces', () => {
    const first = planDimMerge([], p.ok.map((r) => r.item!), { skipJunk: true, rows: p.rows });
    expect(first.added.map((i) => i.name)).not.toContain('Iron-clad Robes'); // junk skipped
    const inv = first.added.map((i) => (i.name === 'Sunbracers' ? { ...i, notes: 'my note', locked: false } : i));
    // second export: helmet masterworked to 5, boots dismantled
    const rows2 = rows.filter((r) => r.Name !== 'Seventh Seraph Boots').map((r) => r.Name === 'Seventh Seraph Hood' ? { ...r, 'Masterwork Tier': 5, ...stats([5, 5, 20, 45, 25, 0], helmBase) } : r);
    const p2 = parseDimArmorCsv(dimCsv(rows2));
    const second = planDimMerge(inv, p2.ok.map((r) => r.item!), { skipJunk: true, rows: p2.rows });
    expect(second.added.length).toBe(0);
    expect(second.updated.map((u) => u.after.name)).toEqual(['Seventh Seraph Hood']);
    expect(second.updated[0].changes).toContain('masterwork 3 → 5');
    expect(second.updated[0].after.id).toBe(inv.find((i) => i.name === 'Seventh Seraph Hood')!.id);
    expect(second.missing.map((i) => i.name)).toEqual(['Seventh Seraph Boots']);
    expect(second.unchanged).toBeGreaterThan(0);
  });

  it('imported armor runs through the optimizer', () => {
    const items = p.ok.map((r) => r.item!).filter((i) => i.classType === 'warlock');
    const b = newBuild('warlock');
    b.stats.grenade = { target: 150, priority: 1 };
    const res = optimize(b, items, 'minFarm');
    expect(res.solutions[0].validation.ok).toBe(true);
  });

  it('reads Exotic class items with their two Spirit perks and validates them like other Exotics', () => {
    const ci = p.ok.filter((r) => r.name === 'Solipsism');
    expect(ci.length).toBe(2);
    const a = ci[0].item!;
    expect(a.rarity).toBe('exotic');
    expect(a.slot).toBe('classItem');
    expect(a.archetype).toBe('paragon');
    expect(a.tertiary).toBe('health');
    expect(a.masterworkLevel).toBe(4);
    expect(a.exoticPerks).toEqual(['Spirit of Osmiomancy', 'Spirit of Verity']);
    expect(ci[0].warnings).toEqual([]);
    expect(ci[1].item!.exoticPerks).toEqual(['Spirit of Apotheosis', 'Spirit of Verity']);
  });

  it('builds can require specific class item perks', () => {
    const items = p.ok.map((r) => r.item!).filter((i) => i.classType === 'warlock');
    const sol = EXOTICS.find((e) => e.name === 'Solipsism')!;
    const b = newBuild('warlock');
    b.stats.super = { target: 100, priority: 1 };
    b.exotic = { kind: 'exotic', exoticHash: sol.hash, pinnedItemId: null, requiredPerks: ['Spirit of Apotheosis'] };
    const res = optimize(b, items, 'minFarm');
    const piece = res.solutions[0].pieces.find((x) => x.slot === 'classItem')!;
    expect(piece.exoticPerks).toContain('Spirit of Apotheosis');
    expect(res.solutions[0].validation.ok).toBe(true);
  });

  it('explains wrong files', () => {
    expect(parseDimArmorCsv('Name,Hash,Id,Category,Archetype\nX,1,2,KineticSlot,Adaptive').headerProblems.length).toBeGreaterThan(0);
  });
});
