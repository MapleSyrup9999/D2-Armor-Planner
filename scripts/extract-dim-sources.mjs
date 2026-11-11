// One-off: maps armor-set item hashes to DIM's source tags (d2-additional-info output/source-info-v2.ts).
// Usage: node scripts/extract-dim-sources.mjs <path-to-d2-additional-info>
import fs from 'fs';
const d2ai = process.argv[2];
const src = fs.readFileSync(d2ai + '/output/source-info-v2.ts', 'utf8');
const tagOf = new Map(); let tag = null; let inItems = false;
for (const line of src.split('\n')) {
  const t = line.match(/^  '?([a-z0-9]+)'?: \{/); if (t) { tag = t[1]; inItems = false; continue; }
  if (/itemHashes: \[/.test(line)) { inItems = true; continue; }
  if (/^\s+\],/.test(line)) { inItems = false; continue; }
  const h = inItems && line.match(/^\s+(\d+),/);
  if (h) { const arr = tagOf.get(h[1]) || []; arr.push(tag); tagOf.set(h[1], arr); }
}
const sets = fs.readFileSync('data/manifest-snapshot/armor-sets.txt', 'utf8').split('\n').filter(l => l && !l.startsWith('#'));
const out = {}; let cur;
for (const l of sets) { const [t, ...r] = l.split('|');
  if (t === 'S') { cur = r[0]; out[cur] = new Set(); }
  if (t === 'I') for (const e of r.join('|').split(',')) for (const tg of tagOf.get(e.split(':')[1]) || []) out[cur].add(tg); }
const json = Object.fromEntries(Object.entries(out).map(([k, v]) => [k, [...v].sort()]));
const commit = fs.readFileSync(d2ai + '/.git/HEAD', 'utf8').trim();
fs.writeFileSync('data/manifest-snapshot/dim-source-tags.json', JSON.stringify({ source: 'DestinyItemManager/d2-additional-info output/source-info-v2.ts (MIT)', retrieved: '2026-11-09', tags: json }, null, 1));
console.log(Object.entries(json).filter(([, v]) => v.length).length, 'sets tagged;', JSON.stringify(json).slice(0, 1500));
