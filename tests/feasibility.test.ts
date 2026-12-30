import { describe, expect, it } from 'vitest';
import { ARMOR_SETS, EXOTICS } from '../src/engine/gameData';
import { newBuild, newItem } from '../src/engine/factory';
import { tier5Base } from '../src/engine/stats';
import { checkBuild, checksFor, computeBounds, statBudget, statCeiling } from '../src/engine/feasibility';
import { optimize } from '../src/engine/optimize';
import { ArmorItem, Build, ClassId, SlotId, SLOT_IDS, StatId, STAT_IDS } from '../src/engine/types';

const cls: ClassId = 'warlock';
const [W, H, C, G] = STAT_IDS as unknown as StatId[];
const t5 = (slot: SlotId, archetype: string, tertiary: StatId, extra: Partial<ArmorItem> = {}) =>
  newItem({ classType: cls, slot, archetype, tertiary, tier: 5, baseStats: tier5Base(archetype, tertiary), masterworkLevel: 5, tunedStat: tertiary, ...extra });
const inv = () => SLOT_IDS.map((sl) => t5(sl, 'gunner', H));
const report = (b: Build, items: ArmorItem[]) => checkBuild(b, items, computeBounds(b, items));
const goal = (b: Build, s: StatId, p: Partial<Build['stats'][StatId]>) => { b.stats[s] = { ...b.stats[s], ...p }; };

describe('build check', () => {
  it('a reasonable build has no impossible checks', () => {
    const b = newBuild(cls);
    goal(b, W, { priority: 1, target: 100 }); goal(b, H, { priority: 2, target: 80 });
    const r = report(b, inv());
    expect(r.checks.filter((c) => c.level === 'impossible')).toEqual([]);
  });

  it('per-stat ceiling with new drops is 5 x (30 + 5 tuning + 10 mod)', () => {
    const b = newBuild(cls);
    const bounds = computeBounds(b, inv());
    expect(statCeiling(bounds.farm, 0)).toBe(225);
  });

  it('stat points counter: Weapons 200 + Grenade 200 is 50 over with new drops', () => {
    const b = newBuild(cls);
    goal(b, W, { priority: 1, target: 200 }); goal(b, G, { priority: 2, target: 200 });
    const bud = statBudget(b, computeBounds(b, inv()));
    expect(bud.stats).toEqual(['grenade', 'weapons']);
    expect(bud.allocated).toBe(400);
    expect(bud.drops).toBe(350); // 5 x (30 + 25 + 5 tuning + 10 mod)
    expect(bud.owned).toBeLessThanOrEqual(350);
  });

  it('min above max is impossible everywhere', () => {
    const b = newBuild(cls);
    goal(b, W, { min: 150, max: 100 });
    const c = report(b, inv()).checks.find((x) => x.title.includes('hard min 150 is above hard max 100'));
    expect(c?.level).toBe('impossible');
    expect(c?.modes.length).toBe(4);
  });

  it('two stats at 200 can each be reached alone but not together', () => {
    const b = newBuild(cls);
    goal(b, W, { min: 200 }); goal(b, G, { min: 200 });
    const r = report(b, inv());
    const c = r.checks.find((x) => x.title.includes("can't all hit their hard mins"));
    expect(c?.level).toBe('impossible');
    expect(c?.modes).toEqual(expect.arrayContaining(['minFarm', 'priorityFirst', 'perfect']));
    // with new drops each stat reaches 200 on its own; only together is it impossible
    expect(r.checks.some((x) => x.title.startsWith('No build can reach'))).toBe(false);
  });

  it('targets out of reach together are a warning, not impossible', () => {
    const b = newBuild(cls);
    goal(b, W, { priority: 1, target: 200 }); goal(b, G, { priority: 1, target: 200 });
    const r = report(b, inv());
    expect(r.checks.some((x) => x.level === 'warning' && x.title.includes("can't all hit their targets"))).toBe(true);
    expect(r.checks.some((x) => x.level === 'impossible')).toBe(false);
  });

  it('a missing Exotic blocks Owned Armor only when future rolls are allowed', () => {
    const e = EXOTICS.find((x) => x.classType === cls && !x.isClassItem)!;
    const b = newBuild(cls);
    b.exotic = { kind: 'exotic', exoticHash: e.hash, allowHypothetical: true };
    const c = report(b, inv()).checks.find((x) => x.title.startsWith('No usable'));
    expect(c?.modes).toEqual(['owned']);
    b.exotic = { kind: 'exotic', exoticHash: e.hash, allowHypothetical: false };
    expect(report(b, inv()).checks.find((x) => x.title.startsWith('No usable'))?.modes).toEqual(['owned', 'minFarm', 'priorityFirst']);
  });

  it('set pieces you do not own block Owned Armor but not farming', () => {
    const s = ARMOR_SETS.find((x) => (x.slotsByClass[cls]?.length ?? 0) === 5)!;
    const b = newBuild(cls);
    b.sets = { mode: 'fourPiece', requirements: [{ setHash: s.hash, pieces: 4 }], preferred: [], excluded: [] };
    const r = report(b, inv());
    const c = r.checks.find((x) => x.title.includes("don't own enough set pieces"));
    expect(c?.modes).toEqual(['owned']);
    b.sets.excluded = [s.hash];
    expect(report(b, inv()).checks.some((x) => x.title.includes('both required and excluded'))).toBe(true);
  });

  it('agrees with the optimizer: reported-impossible hard mins really fail', () => {
    const b = newBuild(cls);
    goal(b, W, { priority: 1, target: 150, min: 150 }); goal(b, C, { priority: 2, target: 150, min: 150 }); goal(b, G, { priority: 3, target: 100, min: 100 });
    const items = inv();
    const r = report(b, items);
    const owned = checksFor(r, 'owned').some((x) => x.level === 'impossible');
    const res = optimize(b, items, 'owned', { maxMs: 10_000 });
    const sol = res.solutions[0];
    expect(owned).toBe(true);
    expect(!sol || !sol.feasible).toBe(true);
  }, 30_000);
});
