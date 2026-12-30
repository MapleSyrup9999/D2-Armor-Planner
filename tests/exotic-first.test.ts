import { describe, expect, it } from 'vitest';
import { EXOTICS } from '../src/engine/gameData';
import { newBuild, newItem } from '../src/engine/factory';
import { tier5Base } from '../src/engine/stats';
import { optimize } from '../src/engine/optimize';
import { ArmorItem, Build, SlotId, StatId } from '../src/engine/types';

// Weapons per piece (masterworked, +10 mod each):
//   good Legendary (Gunner, tuned Health) 40 · bad Legendary (Bulwark) 16 · new Legendary (Gunner, tuned Weapons) 45
//   bad Sunbracers (Bulwark) 20 · good / new Sunbracers (Gunner, any-stat tuning) 45
const cls = 'warlock' as const;
const sun = EXOTICS.find((e) => e.name === 'Sunbracers' && e.classType === cls)!;
const LEG: SlotId[] = (['helmet', 'chest', 'legs', 'classItem'] as SlotId[]).filter((s) => s !== sun.slot);
function setup(bad: number, goodExotic: boolean, weapons: number, exotic: Partial<Extract<Build['exotic'], { kind: 'exotic' }>> = { exoticFirst: true }) {
  const t5 = (slot: SlotId, archetype: string, tertiary: StatId, extra: Partial<ArmorItem> = {}) =>
    newItem({ classType: cls, slot, archetype, tertiary, tier: 5, baseStats: tier5Base(archetype, tertiary), masterworkLevel: 5, ...extra });
  const items = LEG.map((s, i) => (i < bad ? t5(s, 'bulwark', 'melee', { tunedStat: 'melee' }) : t5(s, 'gunner', 'health', { tunedStat: 'health' })));
  items.push(goodExotic ? t5(sun.slot, 'gunner', 'health', { rarity: 'exotic', exoticHash: sun.hash }) : t5(sun.slot, 'bulwark', 'melee', { rarity: 'exotic', exoticHash: sun.hash }));
  const b = newBuild(cls);
  b.exotic = { kind: 'exotic', exoticHash: sun.hash, ...exotic };
  b.stats.weapons = { ...b.stats.weapons, priority: 1, target: weapons };
  return { b, items };
}
const run = (x: ReturnType<typeof setup>, mode: 'minFarm' | 'priorityFirst' = 'minFarm') => optimize(x.b, x.items, mode, { maxMs: 20_000 });
const drops = (r: ReturnType<typeof run>) => {
  const s = r.solutions[0];
  return { ok: s.satisfiesAll, legendary: s.pieces.filter((p) => p.rarity === 'legendary' && p.kind !== 'owned').length, exotic: s.pieces.filter((p) => p.rarity === 'exotic' && p.kind !== 'owned').length };
};

describe('Exotic first', () => {
  it('only the Exotic needs re-rolling: plan is just the Exotic', () => {
    // 4 good + bad Exotic = 180; target 185. New Exotic alone (205) or one Legendary (185) both work.
    const r = run(setup(0, false, 185));
    expect(drops(r)).toEqual({ ok: true, legendary: 0, exotic: 1 });
    expect(r.exoticStep?.improved).toBe(true);
    expect(r.exoticStep?.solution?.satisfiesAll).toBe(true);
    expect(r.farmTargets.map((f) => f.rarity)).toEqual(['exotic']);
    expect(r.messages[0]).toMatch(/^Step 1: farm a new Sunbracers roll/);
  }, 60_000);

  it('Exotic + 1 Legendary beats 2 Legendaries', () => {
    // 2 bad + 2 good + bad Exotic = 132; target 185.
    // 2 Legendaries: 190 ✓ · Legendary + Exotic: 186 ✓ · Exotic alone 157 ✗ · 1 Legendary 161 ✗
    const r = run(setup(2, false, 185));
    expect(drops(r)).toEqual({ ok: true, legendary: 1, exotic: 1 });
    expect(r.farmTargets[0].rarity).toBe('exotic');
    // the step 1 preview uses that same roll with owned Legendaries and is short
    expect(r.exoticStep?.solution?.satisfiesAll).toBe(false);
    const e1 = r.exoticStep!.solution!.pieces.find((p) => p.rarity === 'exotic')!;
    const e2 = r.solutions[0].pieces.find((p) => p.rarity === 'exotic')!;
    expect([e1.archetype, e1.tertiary]).toEqual([e2.archetype, e2.tertiary]);
  }, 60_000);

  it('1 Legendary alone beats Exotic + 1 Legendary (keeps your copy)', () => {
    // 1 bad + 3 good + good Exotic = 181; target 200. One new Legendary: 210. A new Exotic adds nothing.
    const r = run(setup(1, true, 200));
    expect(drops(r)).toEqual({ ok: true, legendary: 1, exotic: 0 });
    expect(r.exoticStep?.improved).toBe(false);
    expect(r.messages[0]).toMatch(/wouldn't save any Legendary drops/);
  }, 60_000);

  it('Priority-First uses the same tie-break once stats are equal', () => {
    const r = run(setup(2, false, 185), 'priorityFirst');
    expect(drops(r).legendary + drops(r).exotic).toBeGreaterThan(0);
    expect(drops(r).legendary).toBeLessThanOrEqual(1);
  }, 60_000);

  it('is off by default', () => {
    expect(run(setup(0, false, 185, { allowHypothetical: true })).exoticStep ?? null).toBeNull();
  }, 60_000);
});
