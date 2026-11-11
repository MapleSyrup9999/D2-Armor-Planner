# D2 Armor Planner

Destiny 2 Armor 3.0 inventory tracker, build optimizer and farming planner for Titan, Hunter and Warlock.

It answers two questions:

1. **What is the best build I can make with the armor I own?**
2. **Exactly which armor rolls do I still need to farm to hit my stats and set bonuses?**

Everything runs in the browser. Your inventory is stored in this browser's IndexedDB and only leaves it when you export a backup.

## Desktop app (Windows)

Build the installer the same way as your other apps:

```powershell
cd "C:\Destiny 2 Armor Tracker"
npm install          # first time only (downloads Electron)
npm run dist
```

`dist-electron\` then contains:

| File | What it is |
|---|---|
| `D2-Armor-Planner-Setup-X.Y.Z.exe` | Installer: Start menu + desktop shortcut, choose install folder |
| `D2-Armor-Planner-X.Y.Z-portable.exe` | Portable: runs without installing |
| `win-unpacked\D2 Armor Planner.exe` | Unpacked app, handy for testing |

`npm run app` builds and opens the desktop app without packaging it.

### Automatic updates

The installed app updates itself from this repo's GitHub Releases: it checks at start-up and every 4 hours, downloads a new version in the background, and installs it when you close the app (a **Restart to update** card appears in the sidebar if you'd rather do it right away). Settings → App updates has **Check for updates now** and an on/off switch. Your armor, builds and save file are not touched. The portable exe does not update itself.

The repo must be **public** (a private repo would need a GitHub token inside the app). The update source is `build.publish` in `package.json`.

### Save file (desktop)

The desktop app saves automatically to **`Documents\D2 Armor Planner\d2-armor-save.json`** about a second after every change (imports, edits, removals, builds). Nothing to set up. If you reinstall or move to a new PC, put that file back in the same place and the app loads it on launch. Settings → Save file shows the path, opens the folder, and lets you switch to another file. The file uses the same format as Save backup; your Bungie API key is never written to it.

### Browser version

`D2 Armor Planner.html` is the same app as a single file for Edge/Chrome. In the browser, link a save file once from Settings → Create save file….

## Developing

| Command | What it does |
|---|---|
| `npm run dev` | Browser dev server at http://localhost:5173 |
| `npm run app` | Build and open the desktop app |
| `npm run dist` | Windows installer + portable exe in `dist-electron/` |
| `npm test` | 35 tests (~30 s), including brute-force optimality checks and DIM import |
| `npm run typecheck` | TypeScript check |
| `npm run data` | Regenerates `src/data/generated/*` from `data/manifest-snapshot/*`; fails if any armor set is incomplete |
| `npm run release` | Tests, then builds `release/` (standalone HTML + web zip) |

## GitHub

Pushing to `main` runs CI (typecheck, tests, build). Pushing a tag like `v1.0.0` runs the Release workflow, which builds the Windows installer and portable exe on a Windows runner plus the browser files, and publishes them as a GitHub Release with `CHANGELOG.md` as the notes, together with `latest.yml` and the `.blockmap` file that installed apps use to update themselves. To ship an update: bump `version` in `package.json`, add a CHANGELOG entry, commit, then `git tag vX.Y.Z` and `git push --follow-tags`. `pages.yml` can also host the browser version on GitHub Pages (enable under Settings → Pages → Source: GitHub Actions).

## Importing from DIM

1. In DIM open **Organizer → Armor** and click **CSV** (downloads `destiny-armor.csv`, all characters + vault).
2. In the planner: **Armor Inventory → Import from DIM** (or Settings), drop the file in.
3. Review the tabs (New, Updated, Attention, Skipped, Not in DIM) and confirm.

What it reads: item hash, instance id, name, rarity, gear tier, slot, class, archetype, tertiary stat, tuned stat, masterwork tier, base stats, and the slotted stat mod / tuning mod from the Perks columns. DIM's "favorite" tag marks favorites; "junk" pieces are skipped by default.

- Re-importing updates pieces by Bungie instance id (no duplicates). Your favorites, locks, notes and "keep these mods" pieces are preserved; locked pieces are left untouched.
- Pieces dismantled since the last import are listed under "Not in DIM" and removed in the same step (on by default, untick to keep them). Locked pieces are never removed. Builds that locked a removed piece get that slot unlocked, and their saved results are flagged as out of date. Only pieces that came from DIM are considered; armor you added by hand is never removed.
- Set membership comes from the manifest's set item list by item hash, so older look-alike armor without a set bonus is never labelled as a set piece.
- Armor 2.0 pieces (no archetype/tier) are skipped. Exotic class items import like any other Armor 3.0 Exotic, including their two Spirit perks.
- Duplicates: each copy is its own record. The Inventory's **Show** filter has "Items with several copies", "Exact duplicates" and "Extra copies only"; identical rolls (same item, archetype, tertiary, tuning, tier and class-item perks) mark the highest-masterwork copy as **Keep**.
- Each piece's current stats are recomputed and compared to DIM's numbers; any mismatch is flagged for review.
- DIM's language should be English (archetype names are localized in the export).

## Masterwork tracking

Every piece records its current masterwork level (0–5; new drops are 0). Armor 3.0 masterworking adds +1 per level to the three stats with a base of 0, up to +5 each.

- Stat bars everywhere show **current** stats as a solid bar and the **full-masterwork potential** as a faded bar behind it, with the gain printed (e.g. `5 +3`).
- The optimizer plans with full masterwork by default (switch off per build to plan with current levels).
- Results list both "Planned" and "With current MW" totals and flag each piece that still needs masterworking.

## Screens

Dashboard · Armor Inventory · Build Planner · Stat Priorities · Optimization Results · Farming Targets · Armor Set Database · Saved Builds · Settings.

First run loads clearly-labelled **example** Warlock armor and an example build so every screen has something to show. Remove them with one click.

## Optimization modes

| Mode | Uses | Objective |
|---|---|---|
| A — Owned Armor | Owned pieces only | Best build by priority order |
| B — Minimum Farming | Owned + hypothetical Tier 5 drops | Fewest new pieces that meet every target, then priorities |
| C — Priority-First | Owned + hypothetical drops | Best stats by priority order, then fewest new pieces (also reports what Mode B would need) |
| D — Perfect-Roll | Any legal Tier 5 roll | Ideal farming blueprint |

Each new drop comes with every equally-good and close alternative roll (archetype, tertiary, required tuned stat), the tuning and stat mods to use, and a count of how many of the 288 legal Legendary combinations (48 for Exotics) work. No drop chances are invented.

See `ARCHITECTURE.md` for how it works and what was verified.
