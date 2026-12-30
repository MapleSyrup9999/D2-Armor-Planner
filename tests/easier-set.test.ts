import { describe, expect, it } from 'vitest';
import { ARMOR_SETS, EXOTICS, setAvailable } from '../src/engine/gameData';
import { newBuild, newItem } from '../src/engine/factory';
import { tier5Base } from '../src/engine/stats';
import { optimize } from '../src/engine/optimize';
import { ArmorItem, SlotId, StatId } from '../src/engine/types';

// Warlock, owned Sunbracers (Bulwark: 20 Weapons). Four Gunner Legendaries tuned Health give
// 40 Weapons each = 180. Target 185 needs one new Gunner tuned Weapons (45). With a 2 + 2 of
// set A (helmet, chest) and set B (legs, class item), the new drop can come from either set.
const cls = 'warlock' as const;
const sun = EXOTICS.find((e) => e.name === 'Sunbracers' && e.classType === cls)!;
const LEG: SlotId[] = ['helmet', 'chest', 'legs', 'classItem'];
const sets = ARMOR_SETS.filter((s) => LEG.every((sl) => setAvailable(s.hash, cls, sl)));
const A = sets[0].hash, B = sets[1].hash;
const t5 = (slot: SlotId, archetype: string, tertiary: StatId, extra: Partial<ArmorItem> = {}) =>
  newItem({ classType: cls, slot, archetype, tertiary, tier: 5, baseStats: tier5Base(archetype, tertiary), masterworkLevel: 5, ...extra });
function setup(focus: number | null, mode: 'twoPlusTwo' | 'flexible' = 'twoPlusTwo') {
  const items = [
    t5('helmet', 'gunner', 'health', { tunedStat: 'health', setHash: A }),
    t5('chest', 'gunner', 'health', { tunedStat: 'health', setHash: A }),
    t5('legs', 'gunner', 'health', { tunedStat: 'health', setHash: B }),
    t5('classItem', 'gunner', 'health', { tunedStat: 'health', setHash: B }),
    t5(sun.slot, 'bulwark', 'melee', { rarity: 'exotic', exoticHash: sun.hash }),
  ];
  const b = newBuild(cls);
  b.exotic = { kind: 'exotic', exoticHash: sun.hash, allowHypothetical: false };
  b.sets = mode === 'twoPlusTwo'
    ? { mode, requirements: [{ setHash: A, pieces: 2 }, { setHash: B, pieces: 2 }], preferred: [], excluded: [], focus }
    : { mode, requirements: [], preferred: [], excluded: [], focus };
  b.stats.weapons = { ...b.stats.weapons, priority: 1, target: 185 };
  return { b, items };
}
const newDrops = (x: ReturnType<typeof setup>, mode: 'minFarm' | 'priorityFirst' = 'minFarm') => {
  const r = optimize(x.b, x.items, mode, { maxMs: 20_000 });
  return { r, drops: r.solutions[0].pieces.filter((p) => p.kind !== 'owned') };
};

describe('Easier set to farm', () => {
  it('2 + 2: the new drop comes from the easier set (either way round)', () => {
    for (const focus of [A, B]) {
      const { r, drops } = newDrops(setup(focus));
      expect(r.solutions[0].satisfiesAll).toBe(true);
      expect(drops.length).toBe(1);
      expect(drops[0].setHash).toBe(focus);
      expect(r.messages.some((m) => m.startsWith('Easier set: 1 of the 1 Legendary drop'))).toBe(true);
    }
  }, 60_000);

  it('Priority-First uses it too', () => {
    const { drops } = newDrops(setup(B), 'priorityFirst');
    expect(drops.every((p) => p.setHash === B)).toBe(true);
  }, 60_000);

  it('flexible build: new drops are planned from the easier set instead of "any set"', () => {
    const { drops } = newDrops(setup(A, 'flexible'));
    expect(drops.length).toBe(1);
    expect(drops[0].setHash).toBe(A);
  }, 60_000);

  it('without an easier set nothing changes (one drop, either set)', () => {
    const { drops } = newDrops(setup(null));
    expect(drops.length).toBe(1);
  }, 60_000);
});
