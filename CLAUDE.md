# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

An Obsidian community plugin that caps the number of files shown per folder in the file-explorer (default `LIMIT = 5`) and appends a "Show N more…" row to reveal the rest. Lives inside the vault at `.obsidian/plugins/folder-limit/` as its own git repo.

## Project shape

No build system. Three source files, shipped as-is:
- `main.js` — CommonJS, loaded directly by Obsidian via `require('obsidian')`
- `manifest.json` — plugin metadata (id, version, minAppVersion)
- `styles.css` — autoloaded by Obsidian alongside `main.js`

There is no `package.json`, `tsconfig.json`, bundler, test runner, or linter. Edits to `main.js` / `styles.css` are the final artifact.

## Development loop

1. Edit `main.js` or `styles.css` in place.
2. Reload the plugin: `obsidian plugin:reload id=folder-limit` — or toggle it in **Settings → Community plugins**. A plain `Cmd+R` in Obsidian also works (full window reload).
3. Verify via `obsidian dev:errors`, `obsidian dev:screenshot`, and `obsidian eval` (all read-only). See "Verification commands" below.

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

- **"Show N more…" row is pure DOM decoration.** Because the virtualizer now renders exactly `LIMIT` real items per capped folder, we can safely append one extra DOM row to `.nav-folder-children` without fighting the virtualizer. The row is added by `applyRows(root, view)`, called from a `MutationObserver(childList, subtree)` on each file-explorer root.

- **Idempotent `applyRows`, by design.** The observer watches the subtree we mutate, so every write is gated on a desired-vs-current diff (row missing when `cappedMap` has this path → add; row present when it doesn't → remove; text stale → update). Preserve this discipline when editing.

- **Two state maps, both in-memory:**
  - `expandedSet: Set<string>` — folder paths the user has clicked "Show more" on. The patch returns the full list for these. Cleared on unload.
  - `cappedMap: Map<string, {total, shown}>` — populated by the patch, consumed by `applyRows` to know which folders need a row and what count to show.

- **Click → `view.requestSort()`.** The reveal handler adds the path to `expandedSet` and calls `view.requestSort()`. That triggers re-sort → our patched `getSortedFolderItems` returns the full list → virtualizer re-renders all items → `applyRows` sees no entry in `cappedMap` → removes the row.

- **Attach on layout-ready + layout-change.** `onload` waits for `workspace.onLayoutReady`, then re-attaches on every `layout-change` event. A `WeakMap` (`patched`) prevents double-patching a view; a `WeakSet` (`boundRoots`) prevents duplicate `MutationObserver`s.

- **Pop-out-window-safe cleanup.** `onunload` iterates `workspace.getLeavesOfType('file-explorer')` and scopes `querySelectorAll` to each leaf's `view.containerEl` — pop-out windows have their own `document` and wouldn't be reached by a global query.

- **Fail-safe if Obsidian drops the API.** `getSortedFolderItems` and `requestSort` are not public. Both are existence-checked with `typeof === 'function'`; if they're missing, the plugin logs a warning and becomes a no-op instead of crashing.

## Known limitations

- **Search-filter interaction.** When Obsidian's search-filter narrows the explorer, we still cap at `LIMIT`. If all matches are in the filtered-out tail, the user needs to click "Show more" to see them. Accepted trade-off.

- **Expanded state resets on plugin reload.** `expandedSet` is in-memory only. Deliberate — avoids persisting per-vault state for such a small UX.

- **Cross-version fragility.** `getSortedFolderItems` / `requestSort` / `view.fileItems` are internal. A minor Obsidian update could rename them. The fail-safe above keeps the plugin from breaking the explorer if that happens.

## Decisions on record

- **Personal plugin, not a community submission (for now).** Plain CommonJS, no bundler. If we ever submit to community-plugins.json, revisit the sample-plugin layout and add `versions.json` + a `LICENSE`.

## Style / CSS

- `styles.css` contains only `.folder-limit-more` styling (padding, colors, focus-visible outline) using Obsidian's CSS variables (`--nav-item-padding`, `--nav-item-children-padding-start`, `--text-muted`, `--interactive-accent`) so it inherits theme changes automatically. No `min-height`, `height`, or any other override that would fight the virtualizer — all heavy lifting is done at the tree-model layer in `main.js`.

## Verification commands

Read-only inspection via the `obsidian` CLI (Obsidian must be running):

```bash
obsidian plugin:reload id=folder-limit
obsidian dev:errors
obsidian dev:screenshot path=/tmp/fl.png   # then Read /tmp/fl.png
obsidian eval code="document.querySelectorAll('.folder-limit-more').length"
obsidian eval code="const s=document.querySelector('.nav-files-container');JSON.stringify({scrollH:s.scrollHeight,clientH:s.clientHeight})"
```

Manual test: expand a folder with >5 files, confirm 5 items + "Show N more…", click the row, confirm full list and no leftover row. Scroll well past the folder to confirm items below still render without collisions.
