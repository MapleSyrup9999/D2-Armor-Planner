// Clearly-labelled example data so the app opens in a working state. Removable in one click.
import { ARMOR_SETS, EXOTICS } from '../engine/gameData';
import { newBuild, newItem } from '../engine/factory';
import { tier5Base } from '../engine/stats';
import { ArmorItem, SlotId, StatId } from '../engine/types';

const NOTE = 'Example item — remove when you add your own armor';
const setH = (n: string) => ARMOR_SETS.find((s) => s.name === n)!.hash;

export function exampleInventory(): ArmorItem[] {
  const SS = setH('Seventh Seraph'), GH = setH('Great Hunt'), CODA = setH('CODA');
  const leg = (slot: SlotId, set: number, archetype: string, tertiary: StatId, tuned: StatId, mw: number, extra: Partial<ArmorItem> = {}) =>
    newItem({ classType: 'warlock', slot, setHash: set, archetype, tertiary, tunedStat: tuned, tier: 5, baseStats: tier5Base(archetype, tertiary), masterworkLevel: mw, notes: NOTE, ...extra });
  const sun = EXOTICS.find((e) => e.name === 'Sunbracers')!;
  return [
    newItem({ classType: 'warlock', slot: 'gauntlets', rarity: 'exotic', exoticHash: sun.hash, archetype: 'grenadier', tertiary: 'class', tier: 5, baseStats: tier5Base('grenadier', 'class'), masterworkLevel: 5, notes: NOTE, favorite: true }),
    leg('helmet', SS, 'grenadier', 'class', 'grenade', 5),
    leg('chest', SS, 'demolitionist', 'health', 'super', 2),
    leg('legs', SS, 'bulwark', 'grenade', 'class', 0),
    leg('classItem', SS, 'grenadier', 'health', 'melee', 5),
    leg('gauntlets', SS, 'brawler', 'weapons', 'melee', 1),
    leg('helmet', GH, 'siegebreaker', 'class', 'health', 3),
    leg('legs', CODA, 'gunner', 'class', 'grenade', 5),
    newItem({ classType: 'warlock', slot: 'chest', setHash: GH, archetype: 'specialist', tertiary: 'grenade', tier: 3, baseStats: [22, 0, 26, 18, 0, 0], masterworkLevel: 0, notes: NOTE }),
  ];
}

export function exampleBuild() {
  const b = newBuild('warlock', 'Sunbracers grenade build (example)');
  const sun = EXOTICS.find((e) => e.name === 'Sunbracers')!;
  b.exotic = { kind: 'exotic', exoticHash: sun.hash, allowHypothetical: false };
  b.notes = NOTE;
  b.sets = { mode: 'fourPiece', requirements: [{ setHash: setH('Seventh Seraph'), pieces: 4 }], preferred: [], excluded: [] };
  b.stats.grenade = { target: 200, priority: 1, min: null, max: null };
  b.stats.health = { target: 100, priority: 2, min: 70, max: null };
  b.stats.class = { target: 100, priority: 2, min: null, max: null };
  b.stats.super = { target: 100, priority: 3, min: null, max: null };
  b.stats.weapons = { target: 100, priority: 4, min: null, max: null };
  b.stats.melee = { target: 0, priority: null, min: null, max: null };
  b.subclass = { element: 'solar', aspects: [], fragments: [], fragmentMode: 'manual' };
  return b;
}
