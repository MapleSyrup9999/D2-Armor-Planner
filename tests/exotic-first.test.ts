import { describe, expect, it } from 'vitest';
import { EXOTICS } from '../src/engine/gameData';
import { newBuild, newItem } from '../src/engine/factory';
import { tier5Base } from '../src/engine/stats';
import { optimize } from '../src/engine/optimize';
import { ArmorItem, Build, SlotId, StatId } from '../src/engine/types';

// Owned: four Gunner Legendaries (tuned Health, so no +5 Weapons tuning) and a Bulwark Sunbracers.
// Weapons: 4 x (30 + 10 mod) + Exotic (0 base + 5 MW + 5 tuning + 10 mod) = 180. Target 185.
// One new Legendary (+5) or one new Exotic (+25) both reach it.
const cls = 'warlock' as const;
const sun = EXOTICS.find((e) => e.name === 'Sunbracers' && e.classType === cls)!;
function setup(exotic: Partial<Extract<Build['exotic'], { kind: 'exotic' }>>) {
  const t5 = (slot: SlotId, archetype: string, tertiary: StatId, extra: Partial<ArmorItem> = {}) =>
    newItem({ classType: cls, slot, archetype, tertiary, tier: 5, baseStats: tier5Base(archetype, tertiary), masterworkLevel: 5, ...extra });
  const items = (['helmet', 'chest', 'legs', 'classItem'] as SlotId[]).filter((s) => s !== sun.slot)
    .map((s) => t5(s, 'gunner', 'health', { tunedStat: 'health' }));
  items.push(t5(sun.slot, 'bulwark', 'melee', { rarity: 'exotic', exoticHash: sun.hash }));
  const b = newBuild(cls);
  b.exotic = { kind: 'exotic', exoticHash: sun.hash, ...exotic };
  b.stats.weapons = { ...b.stats.weapons, priority: 1, target: 185 };
  return { b, items };
}
const newPieces = (r: ReturnType<typeof optimize>) => r.solutions[0].pieces.filter((p) => p.kind !== 'owned');

describe('Exotic first', () => {
  it('without it, a new Legendary is used when a new Exotic roll is not allowed', () => {
    const { b, items } = setup({ allowHypothetical: false });
    const r = optimize(b, items, 'minFarm', { maxMs: 20_000 });
    expect(r.solutions[0].satisfiesAll).toBe(true);
    expect(newPieces(r).map((p) => p.rarity)).toEqual(['legendary']);
  }, 60_000);

  it('with it, Minimum Farming picks the new Exotic roll over a Legendary drop', () => {
    const { b, items } = setup({ exoticFirst: true });
    const r = optimize(b, items, 'minFarm', { maxMs: 20_000 });
    expect(r.solutions[0].satisfiesAll).toBe(true);
    expect(newPieces(r).map((p) => p.rarity)).toEqual(['exotic']);
    expect(r.farmTargets[0].rarity).toBe('exotic');
    expect(r.messages.some((m) => m.startsWith('Exotic first: farm a new Sunbracers roll'))).toBe(true);
  }, 60_000);

  it('Priority-First also prefers the Exotic roll when stats are equal', () => {
    const { b, items } = setup({ exoticFirst: true });
    const r = optimize(b, items, 'priorityFirst', { maxMs: 20_000 });
    expect(newPieces(r).some((p) => p.rarity === 'exotic')).toBe(true);
    expect(newPieces(r).filter((p) => p.rarity === 'legendary').length).toBe(0);
  }, 60_000);
});
