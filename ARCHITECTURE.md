# Architecture

## Layout

```
data/
  manifest-snapshot/      Raw extracts from the Bungie manifest (Oct 13 2026, v245114.26.10.13), checksummed against the live manifest
    armor-sets.txt        56 sets: hashes, official 2/4-piece names + descriptions, item hashes per class/slot
    exotic-armor.txt      141 Armor 3.0 Exotics (items with the Armor 3.0 tuning socket)
    subclass-plugs.txt    75 aspects (fragment slots) and 99 fragments (stat investments)
    dim-source-tags.json  DIM d2-additional-info activity tags for sets without a manifest source
  community-notes.json    Community-researched sources/numbers, each with its own reference + status
  set-bonus-values.json   Exact bonus values (Destiny Data Compendium) + endgame tiers (Aegis Endgame Analysis) for all 112 bonuses, matched by set name
  effect-tag-rules.json   Keyword rules that tag sets by effect category from the official text
electron/
  main.cjs                Desktop shell: loads dist/, native save/open dialogs, atomic save-file writes
  preload.cjs             Narrow file API exposed as window.desktop (contextIsolation + sandbox)
build/                    App icon (svg/png/ico) used by electron-builder
scripts/
  build-data.mjs          Snapshot -> src/data/generated/*.json; fails on any incomplete set
  extract-dim-sources.mjs One-off DIM tag extraction
  to-artifact.mjs         Single-file build -> claude.ai artifact page
  smoke-test.cjs          Headless boot test of the built app
src/
  data/game-rules.json    Versioned rules: archetypes, tiers, masterwork, energy, stat mods, tuning, exotics, set rules
  data/generated/         Generated, do not edit by hand
  engine/                 Pure TypeScript, no UI dependencies
    types.ts              Domain model (ArmorItem, Build, Solution, FarmTarget…)
    gameData.ts           Typed access to all data files
    stats.ts              Piece stats, masterwork, tuning legality, item validation
    objective.ts          Lexicographic objective, exact mod solver, relaxation bound
    candidates.ts         Candidate generation + dominance pruning
    feasibility.ts        Build check: per-stat and stat-group limits, set/Exotic/lock conflicts, plain-English reasons
    solver.ts             Branch-and-bound search
    results.ts            Solution assembly, independent validator, explanations
    farming.ts            Alternative-roll analysis for every needed drop
    optimize.ts           Mode orchestration (baseline, comparisons, diagnostics)
    worker.ts             Web Worker entry (progress + cancel)
  store/                  IndexedDB persistence, import/export (JSON backup, CSV), DIM CSV import (dim.ts), examples
  integrations/bungie.ts  Phase-6 seam: OAuth helpers, instance mapper, manifest version check
  ui/                     React screens
tests/engine.test.ts      22 engine tests
tests/dim-import.test.ts  8 DIM import tests (CSV generated with DIM's own PapaParse settings)
tests/set-values.test.ts  3 tests: every set bonus has Compendium values and an Aegis tier
tests/feasibility.test.ts 9 tests (incl. the stat points counter): build check limits, conflicts, and agreement with the optimizer
tests/armor-export.test.ts 3 tests: spreadsheet grid (archetype × tertiary, Exotics ignored), list order (set → primary → secondary → tertiary), class tabs and the armor sets tab
tests/easier-set.test.ts  4 tests: "Easier set to farm" puts new drops in that set (2 + 2 and flexible builds)
tests/exotic-first.test.ts 5 tests: Exotic first (fewest Legendary drops; Exotic + 1 Legendary beats 2 Legendaries; 1 Legendary beats Exotic + 1)
```

Game rules and data never live in code. Destiny changes → edit `game-rules.json` or refresh the snapshot and run `npm run data`.

## Verified game rules (and corrections to the original spec)

All verified on 2026-11-09 against the live Bungie manifest (read through the desktop app's browser) and DIM's source code.

| Rule | Verified value | Source |
|---|---|---|
| Archetypes | 12 (the 6 added in Monument of Triumph are already in the spec's table) | `armor_archetypes` plugs |
| Tier 5 base | 30 / 25 / 20, other three 0 | spec; consistent with 90 total at MW5 |
| Masterwork | +1 per level (max 5) to stats whose base is 0 | "Upgrade Armor" plugs + DIM `archetypeArmorMasterwork` |
| Energy | Tier 5 = 11, others = 10; armor drops at max energy (not gated by masterwork) | MW plug capacity; DIM |
| Stat mods | +10 costs 3, +5 costs 1, one stat mod per piece | General Armor Mod plugs |
| Tuning (Legendary T5) | +5 to its fixed tuned stat, −5 to **any** of the other five; or Balanced Tuning; 0 energy | 30 tuning plugs |
| Balanced Tuning | +1 to the three **zero-base** stats (same stats masterwork boosts) — not a dynamic "lowest stat" check | manifest conditional stats + DIM |
| Exotics | All Armor 3.0 Exotics have Tier 5 stats and can use **any** of the 30 tuning mods; Collections rolls excluded; Exotic class items follow the same rules (verified against a real DIM export: 30 class items, all Tier 5 archetype rolls); their Spirit perks don't change stats | Bungie Monument of Triumph notes; DIM `getArmor3TuningStat` |
| Set bonuses | 2 and 4 pieces; Exotics never count | `DestinyEquipableItemSetDefinition` |
| Fragments | Fixed ±10 (Whisper of Hunger −20). Spark of Focus / Echo of Persistence: −10 to Weapons (Hunter), Health (Titan) or Class (Warlock) | manifest + DIM |
| Fragment slots | Sum of the two aspects' capacity (Harvest aspects now 2) | aspect `energyCapacity` |
| Armor sets | 56 in manifest 245114.26.10.13 — matches the spec | manifest |

Still **Not verified** (shown as such in the app): lower-tier stat totals (community ranges only), whether a −5 donor on a 0 stat floors at 0 (the engine does not floor it, so it never overstates), numeric strength/duration of set bonuses beyond what the Destiny Data Compendium and Aegis's sheet report (shown with their source in the app).

Context: Bungie ended content updates with Monument of Triumph (June 9 2026); the game stays live, so this data should stay stable.

## Optimizer

Deterministic, exact, and tested against brute force.

1. **Candidates.** Each slot gets every owned piece × every legal tuning (locked mods respected), plus in farming modes every legal Tier 5 roll (archetype × tertiary × tuning). Fragments are a stage too when "optimize fragments" is on. Candidates dominated on every relevant stat (and on energy, set membership, newness) are pruned; identical owned pieces are kept as "interchangeable" alternatives.
2. **Objective** (all integers, lexicographic, lower is better):
   - Mode A/D: `[hard-limit violation, P1 worst shortfall, P1 total shortfall, P2…, preferred sets, wasted points >200, mod energy]`
   - Mode B: `[violation, targets-unmet flag, new pieces, priority groups…, tie-breakers]`
   - Mode C: `[violation, priority groups…, new pieces, tie-breakers]`
   Shortfalls are normalized by target. Unrated stats contribute nothing. Hard min/max come first.
3. **Exact stat-mod allocation** per complete build: a small dynamic program over (mod units, +10 pairs) with Pareto-pruned partial objectives; closed-form feasibility for +10/+5 slots given each piece's free energy. Verified against brute force over every per-piece mod assignment.
4. **Branch-and-bound.** Depth-first over slots with a relaxation bound: remaining slots become per-stat-subset point capacities (`capMask`, e.g. one Tier 5 piece can add at most 60 to any two stats), mods become a point budget, and a water-filling solve gives a lexicographic lower bound. Proven-safe pruning; symmetry breaking for interchangeable slots. Search runs in a Web Worker with progress and cancel; if the time limit hits, results are labelled "not proven optimal".
5. **Validation.** Every proposed build is recomputed independently from the item records (stats, tuning legality, energy, set counts, locked pieces, exotic slot). Failing builds are rejected and reported.
6. **Farming alternatives.** For each needed drop, every legal roll is re-scored with the other pieces fixed and mods re-optimized; rolls are reported as "best" (same outcome) or "close" (same P1, within 5 points).

Typical times: owned-only < 0.1 s; Minimum Farming < 1 s; Priority-First 3–20 s; Perfect-Roll 3–6 s.

## Storage and privacy

IndexedDB in the app; nothing is uploaded. The desktop app mirrors everything to Documents\D2 Armor Planner\d2-armor-save.json (temp-file + rename, so a crash never leaves a half-written save) and loads it when its own storage is empty. In Edge/Chrome the same mirror uses a user-picked file via the File System Access API. Backups are JSON; inventory also exports/imports as CSV. Imports merge by record id and Bungie instance id (no duplicates, locked pieces untouched). `engine/duplicates.ts` groups owned copies of the same item and identical rolls (item + archetype + tertiary + tuning + tier + sorted class-item perks); the copy to keep is the highest masterwork, then favorite, locked, newest.

## DIM import

`src/store/dim.ts` parses DIM's armor spreadsheet (format taken from DIM's source: `organizer/Columns.tsx`, `inventory/spreadsheets.ts`, `utils/csv.ts`): quoted ids, PapaParse formula escaping (`'+Grenade / -Melee`), blank masterwork = 0, slotted plugs marked `*` in `Perks N`. Slot/class/set/exotic are resolved from manifest item hashes first, DIM's text columns second. `planDimMerge` matches by Bungie instance id, preserves local-only fields, and reports dismantled pieces.

## Bungie / DIM integration (Phase 6)

`src/integrations/bungie.ts` holds the seam: OAuth authorize/token helpers (official flow, no passwords), an instance → `ArmorItem` mapper keyed by instance id, set lookup by item hash, and a manifest version check. To switch it on you need an API key and OAuth client from bungie.net/en/Application and an HTTPS host (e.g. GitHub Pages) as the redirect. DIM Community Insights / Clarity have no documented public API for this use, so the app keeps manual entry for community numbers.

## Refreshing game data

1. Open `https://www.bungie.net/Platform/Destiny2/Manifest/` (an API key is needed outside bungie.net).
2. Re-extract the three snapshot files (format documented at the top of each file).
3. `npm run data` — the build fails if any set is missing a bonus name, description or source.
4. `npm test`.

## Desktop updates

`electron/main.cjs` uses electron-updater with the GitHub provider (`build.publish` in package.json → `resources/app-update.yml`). Enabled only in the packaged NSIS install on Windows (not the portable exe, not dev). Checks 5 s after start and every 4 h, `autoDownload` on, `autoInstallOnAppQuit` follows the user's switch (stored in `%APPDATA%\D2 Armor Planner\updater.json`). State is pushed to the renderer over `desktop:update`; the sidebar shows a "Restart to update" card and Settings → App updates shows status. The Release workflow uploads `latest.yml` and the installer `.blockmap` alongside the installer so differential downloads work. Updates replace only program files; app data (IndexedDB in userData) and the Documents save file are untouched.
