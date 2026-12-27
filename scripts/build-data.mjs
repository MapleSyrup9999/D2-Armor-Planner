// Converts the manifest snapshot (data/manifest-snapshot/*) + community notes into the
// app's versioned JSON (src/data/generated/*). Run with `npm run data`.
// Fails loudly if the armor-set database is incomplete.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const snap = (f) => fs.readFileSync(path.join(root, 'data/manifest-snapshot', f), 'utf8');
const readJson = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const rows = (txt) => txt.split('\n').filter((l) => l.trim() && !l.startsWith('#'));
const manifestVersion = (snap('armor-sets.txt').match(/Manifest version: (\S+)/) || [])[1];
const CLASS = { T: 'titan', H: 'hunter', W: 'warlock' };
const SLOT = { H: 'helmet', G: 'gauntlets', C: 'chest', L: 'legs', K: 'classItem' };

// ---------- armor sets ----------
const notes = readJson('data/community-notes.json');
const tagRules = readJson('data/effect-tag-rules.json');
const dimTags = readJson('data/manifest-snapshot/dim-source-tags.json');
const values = readJson('data/set-bonus-values.json');
const normName = (n) => n.toLowerCase().replace(/ set$/, '').replace(/[^a-z0-9]/g, '');
const valuesByName = new Map();
for (const v of values.sets) for (const n of [v.name, ...(v.aliases || [])]) valuesByName.set(normName(n), v);
const usedValues = new Set();
const compiled = tagRules.categories.map((c) => ({ ...c, re: c.patterns.map((p) => new RegExp(p, 'i')) }));
const tagText = (text) => compiled.filter((c) => c.re.some((r) => r.test(text))).map((c) => c.id);

const sets = [];
let cur = null;
for (const line of rows(snap('armor-sets.txt'))) {
  const [type, ...rest] = line.split('|');
  if (type === 'S') {
    cur = { hash: Number(rest[0]), name: rest[1], manifestSources: rest[2] ? rest[2].split(';') : [], bonuses: [], items: [] };
    sets.push(cur);
  } else if (type === 'P2' || type === 'P4') {
    cur.bonuses.push({ pieces: Number(type[1]), perkHash: Number(rest[0]), name: rest[1], description: rest.slice(2).join('|') });
  } else if (type === 'I') {
    for (const e of rest.join('|').split(',')) {
      const [cs, hash] = e.split(':');
      cur.items.push({ classType: CLASS[cs[0]], slot: SLOT[cs[1]], itemHash: Number(hash) });
    }
  }
}

const problems = [];
const out = sets.map((s) => {
  const two = s.bonuses.find((b) => b.pieces === 2);
  const four = s.bonuses.find((b) => b.pieces === 4);
  if (!two?.name || !two?.description) problems.push(`${s.name}: missing 2-piece name/description`);
  if (!four?.name || !four?.description) problems.push(`${s.name}: missing 4-piece name/description`);
  const override = notes.sourceOverrides[String(s.hash)];
  const dim = (dimTags.tags[String(s.hash)] || []).map((t) => notes.dimTagLabels[t] || t);
  let source, sourceStatus, sourceRefs;
  if (s.manifestSources.length) { source = s.manifestSources.join('; '); sourceStatus = 'official'; sourceRefs = ['Bungie manifest (collectible source string)']; }
  else if (override) { source = override.source; sourceStatus = override.conflict ? 'community-conflict' : 'community'; sourceRefs = override.refs; }
  else if (dim.length) { source = dim.join('; '); sourceStatus = 'community'; sourceRefs = ['DIM d2-additional-info source tags']; }
  else { source = 'Not verified'; sourceStatus = 'unknown'; sourceRefs = []; problems.push(`${s.name}: no source found`); }
  const classes = [...new Set(s.items.map((i) => i.classType))].sort();
  const slotsByClass = Object.fromEntries(classes.map((c) => [c, s.items.filter((i) => i.classType === c).map((i) => i.slot)]));
  const vset = valuesByName.get(normName(s.name));
  if (vset) usedValues.add(vset); else problems.push(`${s.name}: no entry in data/set-bonus-values.json`);
  const details = (b) => {
    const v = vset?.bonuses.find((x) => x.pieces === b?.pieces);
    if (!v) return null;
    if (normName(v.name) !== normName(b.name)) problems.push(`${s.name} ${b.pieces}-piece: values file says "${v.name}", manifest says "${b.name}"`);
    return { compendiumText: v.compendiumText, aegis: v.aegis };
  };
  const twoTags = tagText(two?.description || '');
  const fourTags = tagText(four?.description || '');
  return {
    hash: s.hash,
    name: s.name.replace(/ Set$/, ''),
    manifestName: s.name,
    source, sourceStatus, sourceRefs,
    classes, slotsByClass,
    itemHashes: s.items,
    twoPiece: { ...two, tags: twoTags, details: details(two) },
    fourPiece: { ...four, tags: fourTags, details: details(four) },
    tags: [...new Set([...twoTags, ...fourTags])],
    community: notes.numericDetails[String(s.hash)] || [],
    verification: {
      officialText: 'verified (manifest)',
      numericDetails: vset ? `Destiny Data Compendium + Aegis Endgame Analysis (${values.version})` : 'Not verified',
      lastVerified: '2026-11-09',
      manifestVersion,
    },
  };
}).sort((a, b) => a.name.localeCompare(b.name));

for (const v of values.sets) if (!usedValues.has(v)) problems.push(`set-bonus-values.json: "${v.name}" matches no manifest set`);

// ---------- exotics ----------
const exotics = rows(snap('exotic-armor.txt')).map((l) => {
  const [cs, name, hash] = l.split('|');
  return { hash: Number(hash), name, classType: CLASS[cs[0]], slot: SLOT[cs[1]], isClassItem: cs[1] === 'K' };
});

// ---------- subclass plugs ----------
const subclassRows = rows(snap('subclass-plugs.txt'));
const parseStats = (s) => Object.fromEntries((s || '').split(',').filter(Boolean).map((p) => {
  const [stat, v] = p.split(':'); return [stat, parseInt(v, 10)];
}));
const aspects = subclassRows.filter((l) => l.startsWith('A|')).map((l) => {
  const [, hash, cat, name, slots] = l.split('|');
  const [classType, element] = cat.split('.');
  return { hash: Number(hash), classType, element: element === 'prism' ? 'prismatic' : element, name, fragmentSlots: Number(slots) };
});
const rules = readJson('src/data/game-rules.json');
const fragments = subclassRows.filter((l) => l.startsWith('F|')).map((l) => {
  const [, hash, cat, name, stats] = l.split('|');
  const element = cat.split('.')[1];
  const cond = rules.fragments.classConditional[hash];
  const parsed = parseStats(stats);
  return {
    hash: Number(hash), element: element === 'prism' ? 'prismatic' : element, name,
    stats: cond ? {} : parsed,
    classConditionalStat: cond ? { value: -10, statByClass: cond.stat } : undefined,
  };
});

// ---------- validation ----------
if (sets.length !== new Set(sets.map((s) => s.hash)).size) problems.push('duplicate set hashes');
if (exotics.length === 0) problems.push('no exotics');
for (const s of out) if (!s.classes.length) problems.push(`${s.name}: no items`);

const meta = { manifestVersion, valuesVersion: values.version, valuesSources: values.sources, generatedAt: new Date().toISOString().slice(0, 10), setCount: out.length, exoticCount: exotics.length, aspectCount: aspects.length, fragmentCount: fragments.length, problems };
const dir = path.join(root, 'src/data/generated');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'armor-sets.json'), JSON.stringify({ meta, tagCategories: tagRules.categories.map(({ id, label, group }) => ({ id, label, group })), sets: out }));
fs.writeFileSync(path.join(dir, 'exotics.json'), JSON.stringify({ manifestVersion, exotics }));
fs.writeFileSync(path.join(dir, 'subclasses.json'), JSON.stringify({ manifestVersion, aspects, fragments }));
console.log(JSON.stringify(meta, null, 1));
if (problems.length) { console.error('DATA PROBLEMS:\n' + problems.join('\n')); process.exit(1); }
