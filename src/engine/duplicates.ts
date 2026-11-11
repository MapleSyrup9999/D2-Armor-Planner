// Duplicate detection. Every DIM copy is its own record (unique Bungie instance id); this groups
// copies that are the same item with the same roll, so extras can be spotted and cleared in DIM.
import { ArmorItem } from './types';

/** Same item: same class, slot, Exotic or set, and the same item name. */
export const itemKey = (i: ArmorItem) => `${i.classType}|${i.slot}|${i.rarity}|${i.exoticHash ?? i.setHash ?? ''}|${i.name.toLowerCase()}`;

/** Same roll: same item + archetype, tertiary, tuned stat, tier, and Exotic class item perks. */
export const rollKey = (i: ArmorItem) =>
  `${itemKey(i)}|${i.archetype}|${i.tertiary}|${i.tuneAnyStat ? '*' : i.tunedStat ?? ''}|T${i.tier}|${i.isCollectionsRoll ? 'C' : ''}|${[...(i.exoticPerks ?? [])].sort().join('+')}`;

export interface DupInfo {
  /** Copies of the same item (any roll), including this one. */
  copies: number;
  /** Exact duplicates (same roll), including this one. */
  exact: number;
  /** For exact duplicates: is this the copy to keep (highest masterwork, then favorite/locked, then newest)? */
  keep: boolean;
}

export function duplicateInfo(items: ArmorItem[]): Map<string, DupInfo> {
  const owned = items.filter((i) => i.status === 'owned');
  const byItem = new Map<string, ArmorItem[]>();
  const byRoll = new Map<string, ArmorItem[]>();
  for (const i of owned) {
    const a = itemKey(i), b = rollKey(i);
    byItem.set(a, [...(byItem.get(a) ?? []), i]);
    byRoll.set(b, [...(byRoll.get(b) ?? []), i]);
  }
  const out = new Map<string, DupInfo>();
  for (const group of byRoll.values()) {
    const best = group.slice().sort((x, y) =>
      y.masterworkLevel - x.masterworkLevel || Number(y.favorite) - Number(x.favorite) || Number(y.locked) - Number(x.locked) || y.updatedAt - x.updatedAt)[0];
    for (const i of group) out.set(i.id, { copies: byItem.get(itemKey(i))!.length, exact: group.length, keep: i.id === best.id });
  }
  return out;
}
