// Import/export: full JSON backups and inventory CSV. Also the file-save adapter that works both
// when self-hosted (normal browser download) and inside a claude.ai artifact (downloads capability).
import { archetypeById, DATA_VERSIONS, exoticByHash, setByHash } from '../engine/gameData';
import { validateItem } from '../engine/stats';
import { ArmorItem, Build, CLASS_IDS, SLOT_IDS, StatId, STAT_IDS } from '../engine/types';
import { newItem } from '../engine/factory';
import { desktop } from './fileSave';

export interface Backup {
  app: 'd2-armor-planner';
  schema: 1;
  exportedAt: string;
  dataVersions: typeof DATA_VERSIONS;
  items: ArmorItem[];
  builds: Build[];
  presets: unknown[];
  kv: unknown[];
}

type ClaudeWin = { claude?: { use?: (n: string) => Promise<{ save: (r: { filename: string; data: string }) => Promise<{ status: string }> } | null> } };

const MIME: Record<string, string> = { csv: 'text/csv', json: 'application/json', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };

/** Save a text or binary file. Returns a status line for the UI. */
export async function saveFile(filename: string, data: string | Uint8Array): Promise<string> {
  const d = desktop();
  if (d && typeof data !== 'string') {
    if (d.saveAsBytes) {
      try { return (await d.saveAsBytes(filename, data)) === 'saved' ? `Saved ${filename}.` : 'Save cancelled.'; }
      catch (e) { return `Could not save the file: ${(e as Error).message}`; }
    }
  } else if (d && typeof data === 'string') {
    try { return (await d.saveAs(filename, data)) === 'saved' ? `Saved ${filename}.` : 'Save cancelled.'; }
    catch (e) { return `Could not save the file: ${(e as Error).message}`; }
  }
  const w = window as unknown as ClaudeWin;
  if (w.claude?.use && typeof data === 'string') {
    try {
      const dl = await w.claude.use('downloads');
      if (dl) {
        await dl.save({ filename, data });
        return `Saved ${filename}.`;
      }
    } catch (e) {
      const code = (e as { code?: string })?.code;
      if (code === 'declined') return 'Save cancelled.';
      if (code && code !== 'unavailable' && code !== 'not_granted') return `Could not save the file (${code}). Use Copy instead.`;
    }
  }
  try {
    const url = URL.createObjectURL(new Blob([data as BlobPart], { type: MIME[filename.split('.').pop() ?? ''] ?? 'application/octet-stream' }));
    const a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return `Downloaded ${filename}.`;
  } catch {
    return 'This view cannot save files. Use Copy instead.';
  }
}

export function makeBackup(items: ArmorItem[], builds: Build[], presets: unknown[], kv: unknown[]): Backup {
  return { app: 'd2-armor-planner', schema: 1, exportedAt: new Date().toISOString(), dataVersions: DATA_VERSIONS, items, builds, presets, kv };
}

export function parseBackup(text: string): Backup {
  const b = JSON.parse(text);
  if (b?.app !== 'd2-armor-planner' || !Array.isArray(b.items)) throw new Error('This file is not a D2 Armor Planner backup.');
  return { builds: [], presets: [], kv: [], ...b };
}

/** Merge imported items into the inventory. Bungie instance ids and record ids prevent duplicates. */
export function mergeItems(existing: ArmorItem[], incoming: ArmorItem[]): { merged: ArmorItem[]; added: number; updated: number; skipped: number } {
  const byId = new Map(existing.map((i) => [i.id, i]));
  const byInstance = new Map(existing.filter((i) => i.bungie?.instanceId).map((i) => [i.bungie!.instanceId!, i]));
  let added = 0, updated = 0, skipped = 0;
  for (const it of incoming) {
    const match = (it.bungie?.instanceId && byInstance.get(it.bungie.instanceId)) || byId.get(it.id);
    if (match) {
      if (match.locked) { skipped++; continue; }
      byId.set(match.id, { ...it, id: match.id, updatedAt: Date.now() });
      updated++;
    } else { byId.set(it.id, it); added++; }
  }
  return { merged: [...byId.values()], added, updated, skipped };
}

const CSV_COLS = ['id', 'name', 'class', 'slot', 'rarity', 'set', 'exotic', 'tier', 'collectionsRoll', 'archetype', 'tertiary', 'tunedStat',
  ...STAT_IDS.map((s) => `base_${s}`), 'masterwork', 'statMod', 'tuning', 'lockMods', 'favorite', 'status', 'bungieItemHash', 'bungieInstanceId', 'exoticPerks', 'notes'] as const;

const esc = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export function itemsToCsv(items: ArmorItem[]): string {
  const rows = items.map((i) => [
    i.id, i.name, i.classType, i.slot, i.rarity, i.setHash != null ? setByHash.get(i.setHash)?.name ?? i.setHash : '',
    i.exoticHash != null ? exoticByHash.get(i.exoticHash)?.name ?? i.exoticHash : '', i.tier, i.isCollectionsRoll ? 'yes' : '',
    i.archetype ?? '', i.tertiary ?? '', i.tuneAnyStat ? 'any' : i.tunedStat ?? '', ...i.baseStats, i.masterworkLevel,
    i.equippedStatMod ? `${i.equippedStatMod.size}:${i.equippedStatMod.stat}` : '',
    !i.equippedTuning || i.equippedTuning.kind === 'none' ? '' : i.equippedTuning.kind === 'balanced' ? 'balanced' : `${i.equippedTuning.plus}>${i.equippedTuning.minus}`,
    i.lockMods ? 'yes' : '', i.favorite ? 'yes' : '', i.status, i.bungie?.itemHash ?? '', i.bungie?.instanceId ?? '', (i.exoticPerks ?? []).join(' + '), i.notes ?? '',
  ].map(esc).join(','));
  return [CSV_COLS.join(','), ...rows].join('\n');
}

function parseCsvLine(line: string): string[] {
  const out: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
}

export function csvToItems(text: string): { items: ArmorItem[]; errors: string[] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return { items: [], errors: ['The file is empty.'] };
  const head = parseCsvLine(lines[0]);
  const col = (r: string[], n: string) => r[head.indexOf(n)] ?? '';
  const items: ArmorItem[] = []; const errors: string[] = [];
  const setByName = (n: string) => [...setByHash.values()].find((s) => s.name.toLowerCase() === n.toLowerCase() || s.manifestName.toLowerCase() === n.toLowerCase())?.hash ?? null;
  const exByName = (n: string, cls: string) => [...exoticByHash.values()].find((e) => e.name.toLowerCase() === n.toLowerCase() && e.classType === cls)?.hash ?? null;
  lines.slice(1).forEach((line, li) => {
    const r = parseCsvLine(line);
    const cls = col(r, 'class') as ArmorItem['classType'];
    const slot = col(r, 'slot') as ArmorItem['slot'];
    if (!CLASS_IDS.includes(cls) || !SLOT_IDS.includes(slot)) { errors.push(`Row ${li + 2}: unknown class or slot.`); return; }
    const mod = col(r, 'statMod');
    const tun = col(r, 'tuning');
    const it = newItem({
      classType: cls, slot,
      id: col(r, 'id') || undefined,
      name: col(r, 'name'),
      rarity: col(r, 'rarity') === 'exotic' ? 'exotic' : 'legendary',
      setHash: col(r, 'set') ? setByName(col(r, 'set')) : null,
      exoticHash: col(r, 'exotic') ? exByName(col(r, 'exotic'), cls) : null,
      tier: Number(col(r, 'tier')) || 5,
      isCollectionsRoll: col(r, 'collectionsRoll') === 'yes',
      archetype: archetypeById.has(col(r, 'archetype')) ? col(r, 'archetype') : null,
      tertiary: (STAT_IDS as readonly string[]).includes(col(r, 'tertiary')) ? (col(r, 'tertiary') as StatId) : null,
      tunedStat: (STAT_IDS as readonly string[]).includes(col(r, 'tunedStat')) ? (col(r, 'tunedStat') as StatId) : null,
      tuneAnyStat: col(r, 'tunedStat') === 'any',
      baseStats: STAT_IDS.map((s) => Number(col(r, `base_${s}`)) || 0),
      masterworkLevel: Number(col(r, 'masterwork')) || 0,
      equippedStatMod: mod ? { size: mod.split(':')[0] as 'major' | 'minor', stat: mod.split(':')[1] as StatId } : null,
      equippedTuning: !tun ? { kind: 'none' } : tun === 'balanced' ? { kind: 'balanced' } : { kind: 'transfer', plus: tun.split('>')[0] as StatId, minus: tun.split('>')[1] as StatId },
      lockMods: col(r, 'lockMods') === 'yes', favorite: col(r, 'favorite') === 'yes',
      status: col(r, 'status') === 'hypothetical' ? 'hypothetical' : 'owned',
      bungie: col(r, 'bungieInstanceId') || col(r, 'bungieItemHash') ? { instanceId: col(r, 'bungieInstanceId') || undefined, itemHash: Number(col(r, 'bungieItemHash')) || undefined } : undefined,
      notes: col(r, 'notes') || undefined,
      exoticPerks: col(r, 'exoticPerks') ? col(r, 'exoticPerks').split(' + ') : undefined,
    });
    if (!it.id) it.id = crypto.randomUUID();
    const errs = validateItem(it).filter((x) => x.level === 'error');
    if (errs.length) errors.push(`Row ${li + 2} (${it.name}): ${errs.map((e) => e.message).join(' ')}`);
    else items.push(it);
  });
  return { items, errors };
}

export function buildsToJson(builds: Build[]) {
  return JSON.stringify({ app: 'd2-armor-planner', kind: 'builds', exportedAt: new Date().toISOString(), dataVersions: DATA_VERSIONS, builds }, null, 2);
}
