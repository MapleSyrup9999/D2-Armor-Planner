// Integration layer for the future Bungie.net sync (Phase 6). Nothing here runs automatically.
//
// Design:
//  - InventorySource is the seam: the app consumes ImportCandidate[] and shows them for review
//    before merging (dedupe by Bungie instance id in store/io.ts mergeItems).
//  - LocalManualSource = today's behaviour (records typed into the app).
//  - BungieSource uses Bungie's official OAuth (authorization code + PKCE-style state) — the
//    app never sees a password. It needs an API key and a registered OAuth client id from
//    https://www.bungie.net/en/Application, and an HTTPS redirect URL (the hosted app).
//  - ManifestSync refreshes the armor-set / exotic / fragment snapshot directly from Bungie's
//    manifest, using the same extraction rules as scripts/build-data.mjs.
import { archetypeById, setByItemHash, exoticByHash } from '../engine/gameData';
import { newItem } from '../engine/factory';
import { ArmorItem, ClassId, SlotId, STAT_IDS } from '../engine/types';

export interface ImportCandidate { item: ArmorItem; warnings: string[] }
export interface InventorySource { id: string; label: string; available(): Promise<boolean>; fetch(): Promise<ImportCandidate[]> }

export const LocalManualSource: InventorySource = {
  id: 'manual', label: 'Manual entry (this device)', available: async () => true, fetch: async () => [],
};

const BASE = 'https://www.bungie.net';
const STAT_HASH: Record<number, (typeof STAT_IDS)[number]> = { 2996146975: 'weapons', 392767087: 'health', 1943323491: 'class', 1735777505: 'grenade', 144602215: 'super', 4244567218: 'melee' };
const BUCKET: Record<number, SlotId> = { 3448274439: 'helmet', 3551918588: 'gauntlets', 14239492: 'chest', 20886954: 'legs', 1585787867: 'classItem' };
const CLASS: Record<number, ClassId> = { 0: 'titan', 1: 'hunter', 2: 'warlock' };
const ARCHETYPE_BY_PLUG = new Map([...archetypeById.values()].map((a) => [a.plugHash, a.id]));

export interface BungieConfig { apiKey: string; clientId: string; redirectUri: string }

/** Step 1 of OAuth: send the user to Bungie's consent page. */
export function bungieAuthorizeUrl(cfg: BungieConfig, state: string) {
  return `${BASE}/en/OAuth/Authorize?client_id=${encodeURIComponent(cfg.clientId)}&response_type=code&state=${encodeURIComponent(state)}`;
}

/** Step 2: exchange the code for a token (public client). */
export async function exchangeCode(cfg: BungieConfig, code: string): Promise<{ access_token: string; membership_id: string }> {
  const r = await fetch(`${BASE}/Platform/App/OAuth/Token/`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-API-Key': cfg.apiKey },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: cfg.clientId }),
  });
  if (!r.ok) throw new Error(`Bungie token exchange failed (${r.status})`);
  return r.json();
}

/**
 * Map one armor instance (from GetProfile components 102/201/205/300/304/305) to an inventory record.
 * Base stats come from investment stats minus plug contributions; until verified against live
 * responses this mapper marks its output with warnings for review.
 */
export function mapArmorInstance(args: {
  itemHash: number; instanceId: string; classType: number; bucketHash: number; gearTier: number;
  baseStats: Record<number, number>; archetypePlugHash?: number; masterworkLevel: number;
}): ImportCandidate | null {
  const slot = BUCKET[args.bucketHash];
  const cls = CLASS[args.classType];
  if (!slot || !cls) return null;
  const warnings: string[] = [];
  const set = setByItemHash.get(args.itemHash);
  const ex = exoticByHash.get(args.itemHash);
  const base = STAT_IDS.map((s) => {
    const h = Number(Object.entries(STAT_HASH).find(([, v]) => v === s)![0]);
    return args.baseStats[h] ?? 0;
  });
  const archetype = args.archetypePlugHash != null ? ARCHETYPE_BY_PLUG.get(args.archetypePlugHash) ?? null : null;
  if (!archetype) warnings.push('Archetype not found on the item — set it manually.');
  const a = archetype ? archetypeById.get(archetype) : undefined;
  const tertiary = a ? STAT_IDS.filter((s, k) => base[k] > 0 && s !== a.primary && s !== a.secondary)[0] ?? null : null;
  warnings.push('Imported from Bungie: please confirm tuned stat and stats before optimizing.');
  return {
    item: newItem({
      classType: cls, slot, rarity: ex ? 'exotic' : 'legendary', exoticHash: ex?.hash ?? null, setHash: set?.hash ?? null,
      tier: args.gearTier || 1, archetype, tertiary, baseStats: base, masterworkLevel: args.masterworkLevel,
      bungie: { itemHash: args.itemHash, instanceId: args.instanceId },
    }),
    warnings,
  };
}

/** Pull the current manifest version (requires an API key outside bungie.net). */
export async function manifestVersion(apiKey: string): Promise<string> {
  const r = await fetch(`${BASE}/Platform/Destiny2/Manifest/`, { headers: { 'X-API-Key': apiKey } });
  if (!r.ok) throw new Error(`Manifest request failed (${r.status})`);
  const j = await r.json();
  return j.Response.version as string;
}
