// Downloads subclass icons (fragments, aspects, supers, grenades, melees, class abilities and
// each class's subclass icon) from the Destiny Data Compendium, a public Google Sheet, into
// public/icons/, and writes the name -> file index to src/data/generated/icons.json.
// Run with `npm run icons` on a PC with internet access, then commit the results.
import { createHash } from 'node:crypto';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const SHEET_ID = '1WaxvbLx7UoSZaBqdFr1u32F2uWVLo-CJunJB4nlGUE4';
const SHEETS = { Arc: '618967225', Solar: '1186062409', Void: '1907852650', Stasis: '1088259962', Strand: '1870531554', Prismatic: '1918152785', 'Class Abilities': '527596209' };
const OUT_DIR = path.resolve('public/icons');
const INDEX = path.resolve('src/data/generated/icons.json');
const CLASS_ORDER = ['hunter', 'titan', 'warlock'];
const classOfRow = (t) => (t.match(/^(hunter|titan|warlock)s?$/i) || [])[1]?.toLowerCase() ?? null;

const decode = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/\s+/g, ' ').trim();
const slug = (s) => s.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function kindOf(section, name) {
  const s = section.toLowerCase();
  if (s.includes('fragment')) return 'fragment';
  if (s.includes('aspect')) return 'aspect';
  if (s.includes('super')) return 'super';
  if (s.includes('melee')) return 'melee';
  if (s.includes('class abilit')) return 'classAbility';
  if (s.includes('grenade') || s.startsWith('numbers in')) return /touch of|mindspun|chaos accelerant/i.test(name) ? 'aspectVariant' : 'grenade';
  if (s.includes('glossary') || s.includes('elemental effect')) return 'keyword';
  return 'other';
}

async function getText(url) {
  const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 D2-Armor-Planner icon fetch' } });
  if (!r.ok) throw new Error(`${r.status} for ${url}`);
  return r.text();
}

function parseSheet(html, element) {
  const body = html.slice(html.indexOf('<tbody'));
  const out = [];
  let section = '';
  let classType = 'warlock'; // so the first header row becomes Hunter
  let sawClass = false;
  for (const row of body.split(/<tr[\s>]/).slice(1)) {
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => ({ t: decode(m[1]), img: (m[1].match(/<img[^>]*src="([^"]+)"/) || [])[1] }));
    const filled = cells.filter((c) => c.t || c.img);
    if (!filled.length) continue;
    const ii = cells.findIndex((c) => c.img);
    if (ii < 0) {
      if (classOfRow(filled[0].t) || (filled.length <= 4 && !/Base Cooldown/.test(filled.map((c) => c.t).join(' ')))) section = filled[0].t;
      continue;
    }
    let name = '';
    for (let i = ii - 1; i >= 0; i--) if (cells[i].t) { name = cells[i].t; break; }
    const src = cells[ii].img.replace(/&amp;/g, '&');
    // a row holding only an image is a class's subclass header (the Void sheet labels Titans "-")
    if (!name && filled.length === 1) { classType = classOfRow(section) ?? CLASS_ORDER[(CLASS_ORDER.indexOf(classType) + 1) % 3]; sawClass = true; out.push({ element, kind: 'subclass', name: `${element} ${classType}`, classType, src }); continue; }
    if (!name || name === '-') continue;
    out.push({ element, kind: kindOf(section, name), name, classType: element === 'Class Abilities' || !sawClass ? null : classType, src });
  }
  return out;
}

async function download(src) {
  // ask Google for a crisper 96 px copy; fall back to the URL as published
  const big = src.replace(/=s\d+[^/]*$/, '=s96');
  for (const url of big !== src ? [big, src] : [src]) {
    try {
      const r = await fetch(url);
      if (!r.ok) continue;
      const type = r.headers.get('content-type') || '';
      const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : type.includes('gif') ? 'gif' : 'jpg';
      return { bytes: Buffer.from(await r.arrayBuffer()), ext };
    } catch { /* try the next URL */ }
  }
  throw new Error(`Could not download ${src}`);
}

const entries = [];
for (const [element, gid] of Object.entries(SHEETS)) {
  const html = await getText(`https://docs.google.com/spreadsheets/d/${SHEET_ID}/htmlview/sheet?headers=true&gid=${gid}`);
  const rows = parseSheet(html, element);
  console.log(`${element}: ${rows.length} icons`);
  entries.push(...rows);
}
if (entries.length < 100) throw new Error(`Only ${entries.length} icons found; the Compendium layout may have changed.`);

await mkdir(OUT_DIR, { recursive: true });
for (const f of await readdir(OUT_DIR)) await rm(path.join(OUT_DIR, f));
const bySrc = new Map();
const byHash = new Map();
const icons = [];
for (const e of entries) {
  let file = bySrc.get(e.src);
  if (!file) {
    const { bytes, ext } = await download(e.src);
    const h = createHash('sha1').update(bytes).digest('hex');
    file = byHash.get(h);
    if (!file) {
      file = `${slug(e.element)}-${e.kind}-${slug(e.name)}.${ext}`;
      let n = 2;
      while ([...byHash.values()].includes(file)) file = `${slug(e.element)}-${e.kind}-${slug(e.name)}-${n++}.${ext}`;
      await writeFile(path.join(OUT_DIR, file), bytes);
      byHash.set(h, file);
    }
    bySrc.set(e.src, file);
  }
  icons.push({ element: e.element, kind: e.kind, name: e.name, classType: e.classType, file });
}
await writeFile(INDEX, JSON.stringify({ source: 'Destiny Data Compendium (icons)', fetchedAt: new Date().toISOString(), icons }, null, 1) + '\n');
console.log(`Saved ${byHash.size} icon files for ${icons.length} entries to public/icons and ${path.relative(process.cwd(), INDEX)}.`);
