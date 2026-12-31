# D2 Armor Planner v1.0.18

- Armor Set Database: a set's details open right under the set you click instead of at the top of the page, and the page scrolls just enough to show them. Click the set again (or Close) to close them.

# D2 Armor Planner v1.0.17

- New drops in the Armor table use a soft, flat blue fade across the slot column instead of the curved arc.

# D2 Armor Planner v1.0.16

- In-game icons (from the Destiny Data Compendium) for every aspect, fragment and subclass:
  - Build Planner: aspects and fragments are larger buttons with a 48 px icon, in columns, with the stat effect or fragment slots under the name. Element buttons show your class's subclass icon.
  - Optimization Results: the fragments row shows each fragment's icon.
- Icons are bundled with the app, so they work offline. `npm run icons` refreshes them from the Compendium.

# D2 Armor Planner v1.0.15

- New drops stand out in the Armor table: a glowing "NEW DROP" badge next to the set, a shallow curved blue arc across the slot cell (its tips reach the next column at the top and bottom of the row, the curved edge is softly feathered, and the blue fades to the right and out completely toward the middle of the arc) and a faint blue tint across the row.
- Slot names (Helmet, Gauntlets…) are centered in their column.

# D2 Armor Planner v1.0.14

- Easier-to-read Armor table on Optimization Results:
  - Roll shows just the archetype and the tertiary stat ("Skirmisher · 3rd Grenade"; hover the archetype for its two stats) and which stat the piece's tuner slot accepts. Stat numbers only appear for pieces below Tier 5, whose stats vary.
  - "Changes to make" (was "Tuning · Mod") lists each step on its own line: Masterwork 0 → 5 (and which stats it raises), Tuner shown as a trade ("Melee −5 → Grenade +5"), and the stat mod.
  - Each piece shows one status line ("New drop · Seventh Seraph") instead of stacked tags; new drops are marked with a blue edge.
  - The "base / MW / tuning / mod" rows are hidden by default. "Show where each point comes from" brings them back, color-coded: roll, then masterwork (grey), tuner (green/red) and mod (blue).
- Tuners read as trades everywhere (Farming Targets, the Exotic step).
- Wider pages: the center column now uses up to about 1700 px on big screens, and the Search panel is a little wider.

# D2 Armor Planner v1.0.13

- New Search panel on the side of Build Planner, Stat Priorities, Optimization Results and Farming Targets. It stays in view while you scroll and holds the four searches, each with Run / Re-run, when it last ran and how it turned out, plus progress and Cancel. Click a search's name to open its result.
- On Optimization Results the panel also holds what used to sit at the bottom of the page: Re-run, alternatives (#1, #2…), Save result to build, Farming targets and the search stats. The mode tabs at the top are gone; the panel replaces them.
- On narrower windows the panel moves above the page instead of beside it.

# D2 Armor Planner v1.0.12

- New "Easier set to farm" option in the Build Planner's Armor set bonuses panel. Pick the set that's easiest for you to get (for example one of the two sets in a 2 + 2 build): when new drops are needed, Minimum Farming and Priority-First use the fewest drops from other sets first and plan the rest from the easier set. In a 2 + 2 build this decides which set your new drops come from and which set you keep owned pieces for. It also works for flexible builds and with "Farm a new Exotic roll first" (the Exotic still comes first). Results say how the drops split, and Farming Targets lists the easier set's drops first.

# D2 Armor Planner v1.0.11

- Export a spreadsheet of your Legendary armor (Exotics are left out): "Export spreadsheet" on Armor Inventory (also in Settings) saves an Excel workbook with a tab for every class.
  - Titan, Hunter and Warlock grid tabs: a table for each slot with the 12 archetypes (primary / secondary) down the side and the tertiary stat across the top. Green = you own that roll (a number = how many copies), pink = on your wishlist, white = missing, dark grey = can't roll. Each table says how many of the 48 rolls you own.
  - Titan, Hunter and Warlock list tabs, grouped by armor set, then primary, secondary and tertiary stat (in-game order), with base stats, masterwork, totals, owned/wishlist and notes. Frozen, filterable header.
  - "Sets summary": pieces per set and slot, and the rolls you have.
  - "Armor sets": every Armor 3.0 set with its source, classes, and the 2- and 4-piece bonuses: name, official effect, the exact values (Destiny Data Compendium) and Aegis's tier.
- Stat Priorities has a Stat points counter: how many points your targets ask for, how many the ranked stats can hold together (with new drops and with your armor), and how many are left or how far over you are.

# D2 Armor Planner v1.0.10

- "Farm a new Exotic roll first" now finds the plan with the fewest Legendary drops and only adds a new Exotic roll when it saves at least one, since Exotics can be focused: a new Exotic alone beats 1 Legendary, Exotic + 1 Legendary beats 2 Legendaries, and 1 Legendary alone beats Exotic + 1 Legendary. The Exotic roll and the Legendaries are chosen together, so the roll is the one that saves the most Legendary farming. Priority-First applies the same rule among builds with the best stats.
- Results show the plan in two steps: Step 1, the new Exotic roll, with a preview of the stats it reaches with only the Legendaries you own; Step 2, the Legendary drops still needed. Farming Targets labels the cards "Step 1" and "Step 2". If a new roll wouldn't save any Legendary drops, it says so and keeps your copy.

# D2 Armor Planner v1.0.9

- New Exotic option "Farm a new Exotic roll first" for Minimum Farming and Priority-First. Exotics can be focused, so a new roll counts as easier than a Legendary drop: the search uses a new Exotic roll whenever it saves a Legendary drop, and picks it over a Legendary when either would do. Results say whether the new roll is worth it, and Farming Targets lists the Exotic first. Turning it on also turns on "Also plan around a better future roll".

# D2 Armor Planner v1.0.8

- Stats are listed in the in-game order everywhere (Health, Melee, Grenade, Super, Class, Weapons): stat bars, Stat Priorities, results and armor tables, the item editor, Inventory filters, Saved Builds and the Build check. Saved armor and builds are unchanged.
- A color key for the stat bars: green = target met, white = meets the target once masterworked (or the stat has no target), yellow = short of target even fully masterworked, light grey = gain at full masterwork, dark = empty, blue tick = target. Hover any key entry for more detail. Shown on Results, the Dashboard, Saved Builds, Inventory and the item editor.
- Unrated stats no longer get target colors from their unused default target.
- "Save result to build" explains what it does, says when it replaces an earlier saved result, and confirms when it's saved.

# D2 Armor Planner v1.0.7

- Editable fields stand out: text boxes, number boxes and dropdowns have a brighter edge, a recessed background and a highlight on hover and focus; dropdowns show a blue arrow. The build name is now a clearly marked editable title with a pencil icon.
- Stat Priorities has all four searches (Owned Armor, Minimum Farming, Priority-First, Perfect-Roll) right under the table.
- New Build check (Stat Priorities, Build Planner and Results) explains why a build is impossible or why targets can't be reached, before you search: the most each stat can reach with your armor and with new drops, stats that can't all hit their numbers at once (the usual reason a build is "illegal"), hard min/max conflicts, set requirements that don't fit in five slots or that you don't own, a missing or excluded Exotic, missing locked pieces, and reserved energy that blocks stat mods. Each reason says which searches it affects and how to fix it. Search buttons show "Can't succeed" or "Some targets out of reach".

# D2 Armor Planner v1.0.6

- Updates install when you open the app: it checks GitHub as soon as it starts, downloads any new version, and restarts into it after a 10-second countdown in the sidebar ("Update now" or "Later"; Later installs it when you close the app). Turning off "Update automatically" in Settings stops this.
- Updates found by the background check every 4 hours still wait until you close the app, so you're never restarted mid-session.

# D2 Armor Planner v1.0.5

- Armor Set Database now shows real numbers for every set bonus: the exact values from the Destiny Data Compendium (durations, cooldowns, percentages, stack limits; PvP values in [brackets]) under each bonus's official text.
- Every bonus carries Aegis's endgame tier (S–F) and rank from his Endgame Analysis sheet, with his short trigger, effect and notes. Tiers show as badges on each set card.
- New "Aegis tier (best first)" sort and an "Aegis tier" filter (S only, A or better, …) in the Armor Set Database.
- Data lives in data/set-bonus-values.json; the build checks that all 56 sets and 112 bonus names match the Bungie manifest.

# D2 Armor Planner v1.0.3

- Automatic updates: the installed app checks GitHub Releases at start-up and every 4 hours, downloads new versions in the background, and installs them when you close the app (or right away with "Restart to update"). Settings → App updates shows your version, a "Check for updates now" button and an on/off switch. The portable .exe doesn't update itself.
- Releases now publish from GitHub (MapleSyrup9999/D2-Armor-Planner). Install this version once by hand; later versions install themselves.

# D2 Armor Planner v1.0.2

- Exotic class items (Stoicism, Relativism, Solipsism) are now full Armor 3.0 Exotics: archetype, tertiary, Tier 5 stats, masterwork and any-stat tuning, validated like every other Exotic.
- DIM import reads each class item's two Spirit perks; they show on the item card and in the editor (perk fields suggest the perks you already own).
- Build Planner: when the Exotic is a class item, pick up to two required perks — only copies with those perks are used, and "better future roll" farming targets keep them.
- Duplicates: every copy stays its own record (DIM instance id). Inventory now marks identical rolls ("Keep" on the best copy — highest masterwork, then favorite/locked — "Extra copy" on the rest) and items you own several rolls of, with filters for "Items with several copies", "Exact duplicates" and "Extra copies only".
- Installing this version upgrades v1.0.0/v1.0.1 in place; your armor, builds and save file are kept. Re-import your DIM CSV once to read in class item perks.

# D2 Armor Planner v1.0.1

- New grey hexagon "D2" icon for the app window, installer, Start menu and desktop shortcut.
- Installing this version upgrades an existing v1.0.0 install in place; your armor, builds and save file are kept.
- Build scripts work on Windows paths; electron-builder no longer tries to publish on its own.

# D2 Armor Planner v1.0.0

First release.

- Windows desktop app (installer and portable) built with `npm run dist`; saves automatically to Documents\D2 Armor Planner\d2-armor-save.json and restores from it after a reinstall.

- Armor inventory for Titan, Hunter and Warlock with masterwork tracking (current stats solid, full-masterwork potential faded).
- DIM import: Organizer/Settings → Armor CSV, matched by Bungie instance id; dismantled pieces detected and removed on re-import.
- Auto-saving save file (Edge/Chrome) plus JSON backup and CSV export.
- Build Planner: Exotic, armor set combinations (4-piece, 2 + 2, one 2-piece, flexible), Super element with filtered aspects and fragments, stat priorities P1–P6 with targets and hard limits.
- Four optimizer modes (Owned, Minimum Farming, Priority-First, Perfect-Roll) with exact, validated results and farming targets listing every acceptable roll.
- Armor Set Database: all 56 sets with official 2- and 4-piece text from the Bungie manifest (Oct 13 2026).
