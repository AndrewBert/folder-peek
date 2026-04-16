# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

An Obsidian community plugin that caps the number of files shown per folder in the file-explorer (default `LIMIT = 5`) and appends a single condensed row — a primary `Show N more…` target on the left (with a `chevron-down` icon) and a muted secondary `all X` text target on the right — so the user can expand incrementally or jump to the full list without eating two row-heights. The secondary is hidden when `remaining ≤ LIMIT` (the batch click would reveal the same set). Collapsing and re-expanding the folder resets the row. Lives inside the vault at `.obsidian/plugins/folder-peek/` as its own git repo.

## Project shape

Standard Obsidian-sample-plugin layout: TypeScript source, esbuild bundler, `main.js` is a generated artifact (gitignored).

- `src/main.ts` — plugin entry; compiled to `main.js` via esbuild (CommonJS, ES2018)
- `manifest.json` — plugin metadata (id, version, minAppVersion, …)
- `styles.css` — autoloaded by Obsidian alongside `main.js`
- `versions.json` — maps plugin version → minimum compatible Obsidian version
- `package.json` — deps + scripts (`dev`, `build`, `lint`, `version`)
- `esbuild.config.mjs` — bundler config (externals: `obsidian`, `electron`, `@codemirror/*`, `@lezer/*`, node builtins)
- `tsconfig.json` — strict TS (`noUncheckedIndexedAccess`, `strictNullChecks`, `noImplicitAny`)
- `eslint.config.mts` — ESLint flat config with `eslint-plugin-obsidianmd` recommended rules
- `version-bump.mjs` — run by `npm version` to sync `manifest.json` + `versions.json`
- `.github/workflows/release.yml` — tags trigger a release with `main.js`, `manifest.json`, `styles.css` attached

## Development loop

1. Edit `src/main.ts` or `styles.css`.
2. Run `npm run dev` (esbuild watch mode) to regenerate `main.js` on save. For a one-shot minified build, `npm run build` (also runs `tsc --noEmit` for type checking).
3. Reload the plugin: `obsidian plugin:reload id=folder-peek` — or toggle it in **Settings → Community plugins**. `Cmd+R` in Obsidian does a full window reload.
4. Verify via `obsidian dev:errors`, `obsidian dev:screenshot`, and `obsidian eval` (all read-only). See "Verification commands" below.

`main.js` is gitignored — do not edit it directly. On a fresh clone, run `npm install && npm run build` before the plugin will load.

The parent vault has its own `CLAUDE.md` — it does not apply to this plugin subdirectory.

## Architecture notes

**Operate at the internal tree-model layer, not the DOM.** Obsidian's file-explorer is a single flattened virtualizer — every folder and file in the vault lives as a sibling inside one classless `<div>` with an inline `min-height` proportional to the full item count; only ~18 items are rendered at a time. Three previous DOM-level approaches all desynced this virtualizer:

- `display: none` — thumb jumped/resized as virtualizer spacer and content height disagreed.
- `removeChild` detachment — virtualizer's position map went stale, items below the cap collided (two rows at the same `offsetTop`).
- Global `.nav-folder-children { min-height: 0 !important }` — the real spacer is the classless `<div>`, not `.nav-folder-children`; our selector missed it, items past the cap silently vanished.

The working approach (current code), inspired by [File Explorer++](https://github.com/kelszo/obsidian-file-explorer-plus):

- **Monkey-patch `view.getSortedFolderItems(folder)` per view instance.** This is the internal method the virtualizer consumes to decide what to render for a given folder. If we return fewer items, the virtualizer's spacer shrinks to match — automatically, correctly, for free. The patch is installed on each `file-explorer` leaf's `view` (not the class prototype), and a per-view `uninstall` fn is stored in a `WeakMap<view, fn>` so we only restore if we're still on top of any wrapper stack.

- **`around(obj, name, wrapperFactory)` helper (~10 lines).** Vendored pattern from `monkey-around`. Survives other plugins wrapping the same method after us — we only restore when we're still the top wrapper.

- **Skip vault root.** The patch checks `folder.isRoot?.() || folder.path === '' || folder.path === '/'` and returns the full list unchanged — capping only applies to real folders.

- **One wrapper row as pure DOM decoration.** Because the virtualizer renders exactly `shown` real items per capped folder, we can safely append a decorative wrapper to `.nav-folder-children` without fighting the virtualizer. `applyRows(root, view)` — called from a `MutationObserver(childList + class attribute, subtree)` on each file-explorer root — appends one `.folder-peek-row` wrapper containing `.folder-peek-more` (increments `shown` by `LIMIT`) and, when `remaining > LIMIT`, `.folder-peek-all` (sets `shown = total` via `expandedSet`). The secondary's click/keydown handlers `stopPropagation` so they never bubble into the primary or outside the wrapper.

- **Idempotent `applyRows`, by design.** The observer watches the subtree we mutate, so every write is gated on a desired-vs-current diff (row missing when `cappedMap` has this path → add; row present when it doesn't → remove; text stale → update; wrong order → reorder). Preserve this discipline when editing.

- **Three state maps, all in-memory:**
  - `expandedSet: Set<string>` — folder paths the user has fully expanded via "Show all" (or by clicking "Show more" until nothing remains). The patch returns the full list for these.
  - `shownMap: Map<string, number>` — current `shown` count per folder for partial reveals via "Show more". Absent → default to `LIMIT`.
  - `cappedMap: Map<string, {total, shown}>` — populated by the patch, consumed by `applyRows` to decide whether rows are needed and what counts to display.

- **Clicks → `view.requestSort()`.**
  - Primary (`Show N more…`): increments `shownMap[path]` by `LIMIT`; if that reaches `total`, promotes to `expandedSet` instead. Then `view.requestSort()`.
  - Secondary (`all X`): adds the path to `expandedSet` and clears `shownMap[path]`. Then `view.requestSort()`.
  - Each click forces `getSortedFolderItems` to re-run, which updates `cappedMap`. The observer then reconciles the rows.

- **Collapse resets state.** The observer also watches `.nav-folder` class changes. On each mutation pass, `applyRows` first iterates `.nav-folder.is-collapsed` elements and deletes their paths from `expandedSet` / `shownMap` / `cappedMap`. If anything was actually cleared, it calls `view.requestSort()` — Obsidian caches sorted items across collapse/expand and would otherwise keep the old partially-revealed list on re-expand. With the forced re-sort, re-expanding a previously-expanded folder always comes back capped at `LIMIT` with the row restored.

- **Attach on layout-ready + layout-change.** `onload` waits for `workspace.onLayoutReady`, then re-attaches on every `layout-change` event. A `WeakMap` (`patched`) prevents double-patching a view; a `WeakSet` (`boundRoots`) prevents duplicate `MutationObserver`s. `view.requestSort()` is debounced (~100ms `setTimeout`), so before the sync `applyRows`, `attach` runs `warmCappedMap(root, view)` — iterates already-rendered `.nav-folder-children`, resolves each title's `dataset.path` to a `TFolder`, and invokes the patched `getSortedFolderItems` directly to fill `cappedMap` synchronously. Without this, `plugin:reload` leaves rows missing until a user interaction: the patched method eventually runs from the deferred sort, but the virtualizer short-circuits DOM updates when items don't change shape (DOM already holds the capped 5 from the previous session), so no mutation fires and `applyRows` is never called. A trailing `requestAnimationFrame`-scheduled `applyRows` is kept as a harmless second pass.

- **Pop-out-window-safe cleanup.** `onunload` iterates `workspace.getLeavesOfType('file-explorer')` and scopes `querySelectorAll` to each leaf's `view.containerEl` — pop-out windows have their own `document` and wouldn't be reached by a global query.

- **Fail-safe if Obsidian drops the API.** `getSortedFolderItems` and `requestSort` are not public. Both are existence-checked with `typeof === 'function'`; if they're missing, the plugin logs a warning and becomes a no-op instead of crashing.

## Known limitations

- **Search-filter interaction.** When Obsidian's search-filter narrows the explorer, we still cap at `LIMIT`. If all matches are in the filtered-out tail, the user needs to click "Show more" to see them. Accepted trade-off.

- **Expanded state resets on plugin reload.** `expandedSet` is in-memory only. Deliberate — avoids persisting per-vault state for such a small UX.

- **Cross-version fragility.** `getSortedFolderItems` / `requestSort` / `view.fileItems` are internal. A minor Obsidian update could rename them. The fail-safe above keeps the plugin from breaking the explorer if that happens.

## Decisions on record

- **TypeScript + esbuild, following the official sample-plugin layout.** `main.js` is a generated artifact, gitignored, and uploaded to GitHub releases rather than committed.
- **Personal plugin, not yet submitted to community-plugins.** Layout is submission-ready (`versions.json`, `LICENSE`, `manifest.json` with required fields, release workflow) — to publish, add the entry to `community-plugins.json` and open the review PR.

## Style / CSS

- `styles.css` contains only `.folder-peek-row`, `.folder-peek-more`, `.folder-peek-all`, `.folder-peek-icon`, and `.folder-peek-text` styling (flex layout for the wrapper and each inner target, padding, colors, per-target hover states — background on the primary, color + underline on the secondary — focus-visible outline, and SVG sizing) using Obsidian's CSS variables (`--nav-item-padding`, `--nav-item-children-padding-start`, `--nav-item-background-hover`, `--nav-item-color-hover`, `--nav-item-size`, `--nav-item-line-height`, `--icon-s`, `--text-muted`, `--text-normal`, `--text-faint`, `--interactive-accent`, `--radius-s`) so it inherits theme changes automatically. No `min-height`, `height`, or any other override that would fight the virtualizer — all heavy lifting is done at the tree-model layer in `src/main.ts`.

- **Row markup.** One wrapper: `<div class="folder-peek-row"><div class="folder-peek-more" role="button" tabindex="0"><span class="folder-peek-icon">...svg...</span><span class="folder-peek-text">Show N more…</span></div><div class="folder-peek-all" role="button" tabindex="0">all N</div></div>`. The primary icon is injected via Obsidian's `setIcon(el, name)` helper (so it picks up any future icon-pack theming). Primary text updates target `.folder-peek-text` specifically — never the primary's `textContent` — so we don't blow away the icon. The secondary has no icon, so text updates write its `textContent` directly.

## Verification commands

Read-only inspection via the `obsidian` CLI (Obsidian must be running):

```bash
obsidian plugin:reload id=folder-peek
obsidian dev:errors
obsidian dev:screenshot path=/tmp/fl.png   # then Read /tmp/fl.png
obsidian eval code="document.querySelectorAll('.folder-peek-row').length"
obsidian eval code="const s=document.querySelector('.nav-files-container');JSON.stringify({scrollH:s.scrollHeight,clientH:s.clientHeight})"
```

Manual test: expand a folder with >5 files, confirm 5 items + one row containing `▾ Show 5 more` on the left and `all T-5` (muted) on the right. Click `Show 5 more` a few times, confirm the primary's batch count updates and the secondary's `all N` decrements accordingly; when `remaining ≤ 5` the secondary disappears and the primary stays. Click `all N`, confirm full list and the row disappears. Collapse and re-expand the folder, confirm it comes back capped at 5 with the row restored. Scroll well past the folder to confirm items below still render without collisions.
