import { describe, expect, it } from 'vitest';
import { ARMOR_SETS, bestRank, SET_META, TIER_ORDER } from '../src/engine/gameData';

describe('set bonus values (Compendium + Aegis)', () => {
  it('every set has exact values and an Aegis tier for both bonuses', () => {
    expect(ARMOR_SETS).toHaveLength(56);
    for (const s of ARMOR_SETS) {
      for (const p of [s.twoPiece, s.fourPiece]) {
        expect(p.details, `${s.name} ${p.pieces}-piece`).not.toBeNull();
        expect(p.details!.compendiumText.length).toBeGreaterThan(20);
        expect(TIER_ORDER).toContain(p.details!.aegis.tier);
      }
    }
  });
  it('every bonus has an Aegis rank from 1 to 112 (his sheet shares one number, 11)', () => {
    const ranks = ARMOR_SETS.flatMap((s) => [s.twoPiece.details!.aegis.rank!, s.fourPiece.details!.aegis.rank!]);
    expect(ranks.every((r) => r >= 1 && r <= 112)).toBe(true);
    expect(new Set(ranks).size).toBeGreaterThanOrEqual(110);
    expect(SET_META.valuesVersion).toBeTruthy();
  });
  it('known values come through', () => {
    const c = ARMOR_SETS.find((s) => s.name === 'Crystocrene')!;
    expect(c.twoPiece.details!.compendiumText).toContain('+20% Heavy Ammo Progress');
    const w = ARMOR_SETS.find((s) => s.name === 'Wayward Psyche')!;
    expect(w.twoPiece.details!.aegis.tier).toBeTruthy();
    expect(bestRank(ARMOR_SETS.find((s) => s.name === "Atheon's Memory")!)).toBe(1);
  });
});
