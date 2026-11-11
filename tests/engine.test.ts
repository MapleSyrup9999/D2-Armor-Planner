import { describe, expect, it } from 'vitest';
import {
  ARCHETYPES, ARMOR_SETS, EXOTICS, FRAGMENTS, fragmentVec, rules, SET_META, setByHash,
} from '../src/engine/gameData';
import {
  allRolls, breakdown, currentItemStats, isTuningLegal, legalTunings, masterworkVec, potentialItemStats, sum, tier5Base, tuningVec, validateItem,
} from '../src/engine/stats';
import { newBuild, newItem } from '../src/engine/factory';
import { assemble, compileObjective, lexCompare, scoreTotals, solveMods } from '../src/engine/objective';
import { optimize } from '../src/engine/optimize';
import { duplicateInfo } from '../src/engine/duplicates';
import { ArmorItem, Build, ClassId, SlotId, SLOT_IDS, StatId, STAT_IDS } from '../src/engine/types';

// deterministic PRNG
function rng(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }; }

const GH = ARMOR_SETS.find((s) => s.name === 'Great Hunt')!.hash;
const SS = ARMOR_SETS.find((s) => s.name === 'Seventh Seraph')!.hash;
const CODA = ARMOR_SETS.find((s) => s.name === 'CODA')!.hash;

function t5(cls: ClassId, slot: SlotId, archetype: string, tertiary: StatId, extra: Partial<ArmorItem> = {}): ArmorItem {
  return newItem({ classType: cls, slot, archetype, tertiary, tier: 5, baseStats: tier5Base(archetype, tertiary), masterworkLevel: 5, tunedStat: 'class', ...extra });
}

function exotic(cls: ClassId, name: string, archetype: string, tertiary: StatId, extra: Partial<ArmorItem> = {}) {
  const e = EXOTICS.find((x) => x.name === name && x.classType === cls)!;
  return newItem({ classType: cls, slot: e.slot, rarity: 'exotic', exoticHash: e.hash, archetype, tertiary, tier: 5, baseStats: tier5Base(archetype, tertiary), masterworkLevel: 5, ...extra });
}

describe('game data', () => {
  it('has all 56 manifest armor sets with both bonuses and a source', () => {
    expect(SET_META.setCount).toBe(56);
    expect(ARMOR_SETS.length).toBe(56);
    expect(SET_META.problems).toEqual([]);
    for (const s of ARMOR_SETS) {
      expect(s.twoPiece.name && s.twoPiece.description, s.name).toBeTruthy();
      expect(s.fourPiece.name && s.fourPiece.description, s.name).toBeTruthy();
      expect(s.source).toBeTruthy();
    }
    for (const n of ['Great Hunt', 'Seventh Seraph', 'Exodus Down', 'CODA', 'Thunderhead', 'Yearning Echo', "Atheon's Memory", 'Sage Protector', 'Spacewalk', 'Iron Battalion', 'Collective Psyche', "Nezarec's Nightmare", "Techeun's Regalia", 'Smoke Jumper'])
      expect(ARMOR_SETS.some((s) => s.name === n), n).toBe(true);
    expect(setByHash.get(GH)!.twoPiece.name).toBe('Taken Barrier');
    expect(setByHash.get(GH)!.fourPiece.name).toBe('Taken Armaments');
  });
  it('has 12 archetypes with distinct primary/secondary', () => {
    expect(ARCHETYPES.length).toBe(12);
    expect(new Set(ARCHETYPES.map((a) => `${a.primary}/${a.secondary}`)).size).toBe(12);
  });
  it('has Armor 3.0 exotics and fragments', () => {
    expect(EXOTICS.length).toBe(141);
    expect(FRAGMENTS.length).toBe(99);
  });
});

describe('piece stats', () => {
  it('all 12 archetypes: Tier 5 base 30/25/20 and 90 at full masterwork', () => {
    for (const a of ARCHETYPES) for (const t of STAT_IDS) {
      if (t === a.primary || t === a.secondary) continue;
      const b = tier5Base(a.id, t);
      expect(sum(b)).toBe(75);
      expect(b[STAT_IDS.indexOf(a.primary)]).toBe(30);
      expect(b[STAT_IDS.indexOf(a.secondary)]).toBe(25);
      expect(b[STAT_IDS.indexOf(t)]).toBe(20);
      const full = breakdown(b, 5, null, null).total;
      expect(sum(full)).toBe(90);
      expect(full.filter((x) => x === 5).length).toBe(3);
    }
  });
  it('masterwork adds +1 per level only to zero-base stats', () => {
    const b = tier5Base('grenadier', 'weapons');
    for (let l = 0; l <= 5; l++) {
      const mw = masterworkVec(b, l);
      expect(sum(mw)).toBe(3 * l);
      mw.forEach((x, k) => expect(x).toBe(b[k] === 0 ? l : 0));
    }
  });
  it('current vs potential stats track masterwork level', () => {
    const it0 = t5('warlock', 'helmet', 'grenadier', 'weapons', { masterworkLevel: 0 });
    expect(sum(currentItemStats(it0).total)).toBe(75);
    expect(sum(potentialItemStats(it0).total)).toBe(90);
  });
  it('stat mods: +10 costs 3, +5 costs 1', () => {
    expect(rules.statMods.major).toEqual({ value: 10, cost: 3 });
    expect(rules.statMods.minor).toEqual({ value: 5, cost: 1 });
    const b = breakdown(tier5Base('gunner', 'class'), 5, null, { stat: 'super', size: 'major' });
    expect(b.mod[STAT_IDS.indexOf('super')]).toBe(10);
  });
  it('tuning: legendary only boosts its tuned stat; exotic any; balanced hits zero-base stats', () => {
    const leg = t5('hunter', 'legs', 'brawler', 'grenade', { tunedStat: 'super' });
    const lt = legalTunings(leg);
    expect(lt.length).toBe(1 + 1 + 5);
    expect(isTuningLegal(leg, { kind: 'transfer', plus: 'super', minus: 'class' })).toBe(true);
    expect(isTuningLegal(leg, { kind: 'transfer', plus: 'melee', minus: 'class' })).toBe(false);
    const ex = exotic('hunter', 'Celestial Nighthawk', 'paragon', 'weapons');
    expect(legalTunings(ex).length).toBe(2 + 30);
    const bal = tuningVec(tier5Base('brawler', 'grenade'), { kind: 'balanced' });
    expect(sum(bal)).toBe(3);
    const tr = tuningVec(tier5Base('brawler', 'grenade'), { kind: 'transfer', plus: 'super', minus: 'melee' });
    expect(tr[STAT_IDS.indexOf('super')]).toBe(5);
    expect(tr[STAT_IDS.indexOf('melee')]).toBe(-5);
  });
  it('lower tiers and Collections rolls have no tuning', () => {
    const t3 = newItem({ classType: 'titan', slot: 'chest', archetype: 'bulwark', tertiary: 'melee', tier: 3, baseStats: [0, 26, 22, 0, 0, 18] });
    expect(legalTunings(t3)).toEqual([{ kind: 'none' }]);
    const col = exotic('titan', 'Synthoceps', 'brawler', 'grenade', { isCollectionsRoll: true, tier: 3 });
    expect(legalTunings(col)).toEqual([{ kind: 'none' }]);
  });
  it('rejects impossible stat distributions', () => {
    const bad = t5('warlock', 'helmet', 'grenadier', 'weapons');
    bad.baseStats = [20, 0, 5, 30, 25, 0];
    expect(validateItem(bad).some((i) => i.level === 'error')).toBe(true);
    const badTert = t5('warlock', 'helmet', 'grenadier', 'grenade');
    expect(validateItem(badTert).some((i) => i.level === 'error')).toBe(true);
    expect(validateItem(t5('warlock', 'helmet', 'grenadier', 'weapons')).filter((i) => i.level === 'error')).toEqual([]);
  });
  it('legal roll counts', () => {
    expect(allRolls('legendary').length).toBe(12 * 4 * 6);
    expect(allRolls('exotic').length).toBe(48);
  });
});

describe('fragments', () => {
  const byName = (n: string) => FRAGMENTS.find((f) => f.name === n)!.hash;
  it('positive and negative stats', () => {
    expect(fragmentVec(byName('Facet of Courage'), 'warlock')[STAT_IDS.indexOf('grenade')]).toBe(10);
    expect(fragmentVec(byName('Facet of Purpose'), 'warlock')[STAT_IDS.indexOf('class')]).toBe(-10);
    expect(fragmentVec(byName('Whisper of Hunger'), 'titan')[STAT_IDS.indexOf('melee')]).toBe(-20);
  });
  it('class-conditional penalty (Spark of Focus)', () => {
    const h = byName('Spark of Focus');
    expect(fragmentVec(h, 'hunter')).toEqual([-10, 0, 0, 0, 0, 0]);
    expect(fragmentVec(h, 'titan')).toEqual([0, -10, 0, 0, 0, 0]);
    expect(fragmentVec(h, 'warlock')).toEqual([0, 0, -10, 0, 0, 0]);
  });
});

describe('mod solver is exact', () => {
  it('matches brute force over every per-piece mod assignment', () => {
    const r = rng(7);
    for (let trial = 0; trial < 40; trial++) {
      const b = newBuild('hunter');
      for (const s of STAT_IDS) {
        const pr = r() < 0.75 ? 1 + Math.floor(r() * 3) : null;
        b.stats[s] = { target: 40 + Math.floor(r() * 16) * 10, priority: pr, min: r() < 0.15 ? 60 + Math.floor(r() * 50) : null, max: r() < 0.08 ? 150 : null, maximize: r() < 0.1 };
      }
      const mode = (['owned', 'minFarm', 'priorityFirst'] as const)[trial % 3];
      const ctx = compileObjective(b, mode);
      const totals = STAT_IDS.map(() => 30 + Math.floor(r() * 150));
      const P3 = Math.floor(r() * 4), P1 = Math.floor(r() * (5 - P3 + 1)) % (6 - P3);
      const got = solveMods(ctx, totals, P3, P1);
      // brute force: each P3 piece: none/+5/+10 on any stat; each P1 piece: none/+5
      let best: number[] | null = null;
      const opts3 = [null, ...STAT_IDS.flatMap((_, k) => [[k, 5], [k, 10]])] as ([number, number] | null)[];
      const opts1 = [null, ...STAT_IDS.map((_, k) => [k, 5])] as ([number, number] | null)[];
      const pieces = [...Array(P3).fill(opts3), ...Array(P1).fill(opts1)];
      const rec = (i: number, t: number[], energy: number) => {
        if (i === pieces.length) {
          const p = scoreTotals(ctx, t);
          p.modEnergy = energy;
          const v = assemble(ctx, p, 0, 0);
          if (!best || lexCompare(v, best) < 0) best = v;
          return;
        }
        for (const o of pieces[i]) {
          if (!o) { rec(i + 1, t, energy); continue; }
          const t2 = t.slice(); t2[o[0]] += o[1];
          rec(i + 1, t2, energy + (o[1] === 10 ? 3 : 1));
        }
      };
      rec(0, totals, 0);
      const mine = assemble(ctx, got.part, 0, 0);
      expect(mine, `trial ${trial}`).toEqual(best);
    }
  });
});

function goals(b: Build, g: Partial<Record<StatId, [number, number | null, number?]>>) {
  for (const s of STAT_IDS) b.stats[s] = { target: g[s]?.[0] ?? 0, priority: g[s]?.[1] ?? null, min: g[s]?.[2] ?? null, max: null, maximize: false };
}

function randomInventory(cls: ClassId, perSlot: number, seed: number): ArmorItem[] {
  const r = rng(seed);
  const items: ArmorItem[] = [];
  for (const slot of SLOT_IDS) for (let i = 0; i < perSlot; i++) {
    const a = ARCHETYPES[Math.floor(r() * 12)];
    const terts = STAT_IDS.filter((s) => s !== a.primary && s !== a.secondary);
    const t = terts[Math.floor(r() * 4)];
    const set = ARMOR_SETS[Math.floor(r() * 4)].hash;
    items.push(t5(cls, slot, a.id, t, { setHash: set, tunedStat: STAT_IDS[Math.floor(r() * 6)], masterworkLevel: Math.floor(r() * 6) }));
  }
  return items;
}

describe('branch-and-bound search is optimal', () => {
  it('matches brute force on random small inventories', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const cls: ClassId = 'titan';
      const items = randomInventory(cls, 2, seed);
      const b = newBuild(cls);
      const r = rng(seed * 99);
      goals(b, { grenade: [60 + Math.floor(r() * 14) * 10, 1], health: [100, 2], class: [80, 2], super: [70, 3], weapons: [50, 4] });
      if (seed % 2) b.sets = { mode: 'custom', requirements: [{ setHash: items[0].setHash!, pieces: 2 }], preferred: [], excluded: [] };
      const res = optimize(b, items, 'owned');
      const ctx = compileObjective(b, 'owned');
      // brute force over items x tunings
      const bySlot = SLOT_IDS.map((s) => items.filter((i) => i.slot === s).flatMap((it) => legalTunings(it).map((t) => ({ it, t }))));
      let best: number[] | null = null;
      const rec = (i: number, tot: number[], chosen: ArmorItem[]) => {
        if (i === 5) {
          for (const req of b.sets.requirements) if (chosen.filter((c) => c.setHash === req.setHash).length < req.pieces) return;
          const ms = solveMods(ctx, tot, 5, 0);
          const v = assemble(ctx, ms.part, 0, 0);
          if (!best || lexCompare(v, best) < 0) best = v;
          return;
        }
        for (const { it, t } of bySlot[i]) rec(i + 1, tot.map((x, k) => x + breakdown(it.baseStats, 5, t, null).total[k]), [...chosen, it]);
      };
      rec(0, [0, 0, 0, 0, 0, 0], []);
      if (best === null) { expect(res.solutions.length).toBe(0); continue; }
      expect(res.solutions[0].objective, `seed ${seed}`).toEqual(best);
      expect(res.solutions[0].validation.ok).toBe(true);
    }
  });
});

describe('optimizer behaviour', () => {
  it('respects the exotic slot, set bonuses and validates', () => {
    const cls: ClassId = 'warlock';
    const ex = exotic(cls, 'Sunbracers', 'grenadier', 'class');
    const items = [ex,
      ...(['helmet', 'chest', 'legs', 'classItem'] as SlotId[]).map((s) => t5(cls, s, 'demolitionist', 'super', { setHash: SS })),
      t5(cls, 'gauntlets', 'demolitionist', 'super', { setHash: SS })];
    const b = newBuild(cls);
    b.exotic = { kind: 'exotic', exoticHash: ex.exoticHash! };
    b.sets = { mode: 'fourPiece', requirements: [{ setHash: SS, pieces: 4 }], preferred: [], excluded: [] };
    goals(b, { grenade: [200, 1], class: [100, 2] });
    const res = optimize(b, items, 'owned');
    const s = res.solutions[0];
    expect(s.pieces.find((p) => p.slot === 'gauntlets')!.rarity).toBe('exotic');
    expect(s.pieces.filter((p) => p.rarity === 'exotic').length).toBe(1);
    expect(s.activeSetBonuses[0]).toMatchObject({ setHash: SS, pieces: 4, twoPiece: true, fourPiece: true });
    expect(s.validation.ok).toBe(true);
  });

  it('never awards a set bonus without enough pieces (2+2)', () => {
    const cls: ClassId = 'hunter';
    const items = [
      t5(cls, 'helmet', 'grenadier', 'class', { setHash: GH }), t5(cls, 'gauntlets', 'grenadier', 'class', { setHash: GH }),
      t5(cls, 'chest', 'grenadier', 'class', { setHash: CODA }), t5(cls, 'legs', 'grenadier', 'class', { setHash: SS }),
      t5(cls, 'classItem', 'grenadier', 'class', { setHash: SS }),
    ];
    const b = newBuild(cls);
    b.sets = { mode: 'twoPlusTwo', requirements: [{ setHash: GH, pieces: 2 }, { setHash: CODA, pieces: 2 }], preferred: [], excluded: [] };
    goals(b, { grenade: [100, 1] });
    const res = optimize(b, items, 'owned');
    expect(res.solutions.length).toBe(0); // only one CODA piece owned
    const res2 = optimize(b, items, 'minFarm');
    const s = res2.solutions[0];
    expect(s.pieces.filter((p) => p.setHash === CODA).length).toBeGreaterThanOrEqual(2);
    expect(s.newPieceCount).toBe(1);
    expect(s.validation.ok).toBe(true);
  });

  it('tied priorities balance shortfalls; unrated stats do not influence the result', () => {
    const cls: ClassId = 'titan';
    const items = SLOT_IDS.flatMap((s) => [t5(cls, s, 'bulwark', 'grenade', { tunedStat: 'health' }), t5(cls, s, 'demolitionist', 'health', { tunedStat: 'class' })]);
    const b = newBuild(cls);
    goals(b, { health: [150, 1], class: [150, 1] });
    b.allowStatMods = false; b.allowTuning = false;
    const res = optimize(b, items, 'owned');
    const l = res.solutions[0].statLines;
    const h = l[STAT_IDS.indexOf('health')].value, c = l[STAT_IDS.indexOf('class')].value;
    expect(Math.abs(h - c)).toBeLessThanOrEqual(25);
    // making melee unrated vs absent must not change the objective
    b.stats.melee = { target: 200, priority: null };
    const res2 = optimize(b, items, 'owned');
    expect(res2.solutions[0].objective).toEqual(res.solutions[0].objective);
  });

  it('enforces hard minimums before priorities and reports impossible targets', () => {
    const cls: ClassId = 'warlock';
    const items = SLOT_IDS.map((s) => t5(cls, s, 'grenadier', 'super'));
    const b = newBuild(cls);
    goals(b, { grenade: [200, 1], health: [0, 4, 90] });
    const res = optimize(b, items, 'owned');
    const s = res.solutions[0];
    expect(s.feasible).toBe(false);
    expect(res.infeasibleReasons.join(' ')).toMatch(/Health must be at least 90/);
    // with Health-heavy options available the minimum is met even though it is P4
    const items2 = [...items, ...SLOT_IDS.map((sl) => t5(cls, sl, 'siegebreaker', 'super'))];
    const s2 = optimize(b, items2, 'owned').solutions[0];
    expect(s2.feasible).toBe(true);
    expect(s2.statLines[STAT_IDS.indexOf('health')].value).toBeGreaterThanOrEqual(90);
  });

  it('minimum farming finds the single missing piece and lists equivalent rolls', () => {
    const cls: ClassId = 'warlock';
    // four good grenade pieces; the gauntlets are poor
    const items = [
      ...(['helmet', 'chest', 'legs', 'classItem'] as SlotId[]).map((s) => t5(cls, s, 'grenadier', 'class', { setHash: SS, tunedStat: 'grenade' })),
      t5(cls, 'gauntlets', 'brawler', 'weapons', { setHash: SS, tunedStat: 'melee' }),
    ];
    const b = newBuild(cls);
    goals(b, { grenade: [180, 1], class: [100, 2] });
    b.sets = { mode: 'fourPiece', requirements: [{ setHash: SS, pieces: 4 }], preferred: [], excluded: [] };
    const res = optimize(b, items, 'minFarm');
    const s = res.solutions[0];
    expect(s.satisfiesAll).toBe(true);
    expect(s.newPieceCount).toBe(1);
    const newPiece = s.pieces.find((p) => p.kind === 'newDrop')!;
    expect(newPiece.slot).toBe('gauntlets');
    const ft = res.farmTargets[0];
    expect(ft.slot).toBe('gauntlets');
    expect(ft.alternatives.filter((a) => a.quality === 'equivalent').length).toBeGreaterThan(1);
    expect(ft.acceptableCombos).toBeGreaterThan(1);
    expect(res.baseline).not.toBeNull();
    expect(s.validation.ok).toBe(true);
  });

  it('perfect-roll planner and priority-first produce validated results', () => {
    const b = newBuild('hunter');
    const ex = EXOTICS.find((e) => e.name === 'Celestial Nighthawk')!;
    b.exotic = { kind: 'exotic', exoticHash: ex.hash, allowHypothetical: true };
    goals(b, { grenade: [200, 1], health: [100, 2], class: [100, 2], super: [100, 3], weapons: [100, 4] });
    const res = optimize(b, [], 'perfect', { maxMs: 60000 });
    expect(res.solutions.length).toBeGreaterThan(0);
    const s = res.solutions[0];
    expect(s.validation.ok).toBe(true);
    expect(s.pieces.every((p) => p.kind === 'newDrop')).toBe(true);
    expect(res.stats.complete).toBe(true);
    // Grenade (P1) should be maxed in a perfect-roll world
    expect(s.statLines[STAT_IDS.indexOf('grenade')].value).toBe(200);
    const pf = optimize(b, randomInventory('hunter', 3, 5), 'priorityFirst', { maxMs: 60000 });
    expect(pf.solutions[0].validation.ok).toBe(true);
    expect(lexCompare(pf.solutions[0].objective.slice(0, 1 + 2 * 4), s.objective.slice(0, 1 + 2 * 4))).toBeGreaterThanOrEqual(0);
  });
});

describe('Exotic class items and duplicates', () => {
  it('validates Exotic class items with archetype + tertiary like other Exotics', () => {
    const it1 = exotic('hunter', 'Relativism', 'paragon', 'health', { exoticPerks: ['Spirit of Galanor', 'Spirit of Synthoceps'] });
    expect(validateItem(it1)).toEqual([]);
  });

  it('plans a new class-item roll that keeps the required perks', () => {
    const items = SLOT_IDS.filter((s) => s !== 'classItem').map((s) => t5('hunter', s, 'paragon', 'health', { setHash: GH }));
    items.push(exotic('hunter', 'Relativism', 'gunner', 'weapons', { exoticPerks: ['Spirit of Galanor', 'Spirit of the Coyote'] }));
    const rel = EXOTICS.find((e) => e.name === 'Relativism')!;
    const b = newBuild('hunter');
    b.stats.super = { target: 200, priority: 1 };
    b.exotic = { kind: 'exotic', exoticHash: rel.hash, allowHypothetical: true, requiredPerks: ['Spirit of Galanor', 'Spirit of the Coyote'] };
    const res = optimize(b, items, 'minFarm');
    const ci = res.solutions[0].pieces.find((p) => p.slot === 'classItem')!;
    expect(ci.exoticPerks).toEqual(['Spirit of Galanor', 'Spirit of the Coyote']);
    expect(res.solutions[0].validation.ok).toBe(true);
    // a copy missing a required perk is never used
    b.exotic = { kind: 'exotic', exoticHash: rel.hash, requiredPerks: ['Spirit of Caliban'] };
    expect(optimize(b, items, 'owned').solutions.length).toBe(0);
  });

  it('groups exact duplicates and picks the best copy to keep', () => {
    const a = exotic('titan', 'Stoicism', 'specialist', 'grenade', { masterworkLevel: 1, exoticPerks: ['Spirit of the Horn', 'Spirit of the Abeyant'] });
    const b = exotic('titan', 'Stoicism', 'specialist', 'grenade', { masterworkLevel: 5, exoticPerks: ['Spirit of the Abeyant', 'Spirit of the Horn'] });
    const c = exotic('titan', 'Stoicism', 'specialist', 'grenade', { exoticPerks: ['Spirit of the Abeyant', 'Spirit of Alpha Lupi'] });
    const d = exotic('titan', 'Stoicism', 'paragon', 'class');
    const info = duplicateInfo([a, b, c, d]);
    expect(info.get(a.id)).toEqual({ copies: 4, exact: 2, keep: false });
    expect(info.get(b.id)).toEqual({ copies: 4, exact: 2, keep: true });
    expect(info.get(c.id)!.exact).toBe(1); // different perks = different roll
    expect(info.get(d.id)!.exact).toBe(1);
  });
});
