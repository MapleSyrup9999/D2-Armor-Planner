// For every new drop in a solution, test every legal Tier 5 roll in that slot (other pieces
// held fixed, stat mods re-optimized) and report all rolls that are equivalent or close.
import { ARCHETYPES, energyCapacity, MAJOR, MINOR, MW_MAX, setByHash, STAT_MAX } from './gameData';
import { assemble, clampStat, lexCompare, ObjCtx, outcomeLength, solveMods, unitsToMods } from './objective';
import { breakdown, legalTunings, tier5Base, tuningKey } from './stats';
import { AlternativeRoll, Build, FarmTarget, Solution, StatId, STAT_IDS, TuningChoice } from './types';
import { ArmorItem } from './types';

const CLOSE_POINTS = 5;

export function farmTargets(sol: Solution, build: Build, ctx: ObjCtx, items: ArmorItem[]): FarmTarget[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const out: FarmTarget[] = [];
  const pref = sol.pieces.filter((p) => p.setHash != null && build.sets.preferred.includes(p.setHash)).length;
  const modClass = (free: number) => (!build.allowStatMods ? 0 : free >= MAJOR.cost ? 3 : free >= MINOR.cost ? 1 : 0);
  const shortPts = (tot: number[]) => STAT_IDS.reduce((a, s, k) => a + (ctx.rated[k] ? Math.max(0, ctx.goal[k] - clampStat(tot[k])) : 0), 0);
  const bestShort = shortPts(sol.totals);
  const L = outcomeLength(ctx);
  const bestOutcome = sol.objective.slice(0, L);

  for (const p of sol.pieces) {
    if (p.kind !== 'newDrop') continue;
    // totals without this piece and without optimizer-placed mods on the others
    const others = sol.pieces.filter((x) => x.slot !== p.slot);
    const base = [...sol.fragmentStats];
    let P3 = 0, P1 = 0;
    for (const o of others) {
      const locked = o.itemId ? byId.get(o.itemId)?.lockMods : false;
      for (let k = 0; k < 6; k++) base[k] += o.breakdown.total[k] - (locked ? 0 : o.breakdown.mod[k]);
      const free = locked ? 0 : o.energyCapacity - o.energyReserved;
      const mc = modClass(free);
      if (mc === 3) P3++; else if (mc === 1) P1++;
    }
    const myFree = energyCapacity(5) - (build.reservedEnergy[p.slot] ?? 0);
    const myClass = modClass(myFree);
    const p3 = P3 + (myClass === 3 ? 1 : 0), p1 = P1 + (myClass === 1 ? 1 : 0);
    const mw = build.assumeMasterwork ? MW_MAX : 0;
    const tunings: TuningChoice[] = build.allowTuning ? legalTunings({ tier: 5, rarity: 'exotic', tunedStat: null, isCollectionsRoll: false }) : [{ kind: 'none' }];

    const alternatives: AlternativeRoll[] = [];
    const acceptable = new Set<string>();
    const closeSet = new Set<string>();
    let legal = 0;
    for (const a of ARCHETYPES) for (const t of STAT_IDS) {
      if (t === a.primary || t === a.secondary) continue;
      legal += p.rarity === 'exotic' ? 1 : 6;
      const b0 = tier5Base(a.id, t);
      const results = tunings.map((tu) => {
        const v = breakdown(b0, mw, tu, null).total;
        const tot = base.map((x, k) => x + v[k]);
        const ms = solveMods(ctx, tot, p3, p1);
        const obj = assemble(ctx, ms.part, sol.farmCost ?? sol.newPieceCount, pref);
        const final = tot.map((x, k) => x + ms.units[k] * MINOR.value);
        const eq = lexCompare(obj.slice(0, L), bestOutcome) <= 0;
        const close = !eq && ms.part.violation === 0 && ms.part.unsat <= (sol.satisfiesAll ? 0 : 1) &&
          ctx.groups.length > 0 && ms.part.groups[0] === sol.objective[ctx.mode === 'minFarm' ? 3 : 1] &&
          shortPts(final) - bestShort <= CLOSE_POINTS;
        return { tu, obj, ms, final, eq, close };
      });
      const pick = (q: 'eq' | 'close') => {
        const ok = results.filter((r) => r[q]);
        if (!ok.length) return;
        const free = ok.find((r) => r.tu.kind !== 'transfer');
        if (free) {
          alternatives.push(mkAlt(a.id, t, 'any', free, q, p3, p1));
          for (const s of STAT_IDS) (q === 'eq' ? acceptable : closeSet).add(`${a.id}|${t}|${p.rarity === 'exotic' ? '*' : s}`);
          return;
        }
        const plusStats = [...new Set(ok.map((r) => (r.tu as { plus: StatId }).plus))];
        if (p.rarity === 'exotic') {
          const bestR = ok.slice().sort((x, y) => lexCompare(x.obj, y.obj))[0];
          alternatives.push(mkAlt(a.id, t, 'any', bestR, q, p3, p1));
          (q === 'eq' ? acceptable : closeSet).add(`${a.id}|${t}|*`);
          return;
        }
        for (const plus of plusStats) {
          const bestR = ok.filter((r) => (r.tu as { plus: StatId }).plus === plus).sort((x, y) => lexCompare(x.obj, y.obj))[0];
          alternatives.push(mkAlt(a.id, t, [plus], bestR, q, p3, p1));
          (q === 'eq' ? acceptable : closeSet).add(`${a.id}|${t}|${plus}`);
        }
      };
      pick('eq');
      pick('close');
    }
    alternatives.sort((x, y) => (x.quality === y.quality ? 0 : x.quality === 'equivalent' ? -1 : 1));
    const set = p.setHash != null ? setByHash.get(p.setHash) : undefined;
    out.push({
      slot: p.slot,
      setOptions: p.anySet ? (build.sets.preferred.length ? build.sets.preferred : 'any') : p.setHash != null ? [p.setHash] : 'any',
      rarity: p.rarity, exoticHash: p.exoticHash,
      requiredPerks: p.rarity === 'exotic' && build.exotic.kind === 'exotic' ? build.exotic.requiredPerks : undefined,
      primaryRoll: p.roll!,
      alternatives,
      acceptableCombos: acceptable.size,
      closeCombos: [...closeSet].filter((k) => !acceptable.has(k)).length,
      totalLegalCombos: legal,
      source: set ? set.source : null,
    });
  }
  return out;
}

function mkAlt(archetype: string, tertiary: StatId, tunedStats: StatId[] | 'any', r: { tu: TuningChoice; ms: { units: number[] }; final: number[] }, q: 'eq' | 'close', p3: number, p1: number): AlternativeRoll {
  return {
    archetype, tertiary, tunedStats, tuning: r.tu,
    statMods: unitsToMods(r.ms.units, p3, p1),
    quality: q === 'eq' ? 'equivalent' : 'close',
    total: r.final.map((x) => Math.min(x, STAT_MAX)),
  };
}

export const describeTuning = (t: TuningChoice) => tuningKey(t);
