# Folder Peek

An [Obsidian](https://obsidian.md) plugin that caps how many files each folder shows in the file-explorer, then lets you reveal the rest on demand.

When you expand a folder with lots of files, the first 5 are shown and two rows appear at the bottom:

- **Show 5 more (shown/total)** — reveals `LIMIT` more files each click. Incremental.
- **Show all (remaining)** — reveals everything still hidden. One click.

Collapsing and re-expanding the folder resets the view back to capped. No configuration, no persisted state.

## Install

### Via BRAT (recommended, works today)

1. Install [Obsidian42 - BRAT](https://github.com/TfTHacker/obsidian42-brat) from the community plugins directory.
2. Open BRAT's settings → **Add Beta plugin**.
3. Paste: `AndrewBert/folder-peek`.
4. Enable **Folder Peek** under Settings → Community plugins.

### Manual

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/AndrewBert/folder-peek/releases/latest).
2. Drop them into `<vault>/.obsidian/plugins/folder-peek/`.
3. Enable **Folder Peek** in Obsidian's Community plugins settings.

## How it works

Obsidian's file-explorer is a single flattened virtualizer — every visible folder and file is a sibling inside one container, and only the items on screen are rendered. The naive DOM-level approaches to "hide items past a cap" all desync the virtualizer (items collide, scroll thumb jumps, items past the cap vanish).

Folder Peek operates at the tree-model layer instead. It monkey-patches each file-explorer view's internal `getSortedFolderItems(folder)` method so that when Obsidian asks for a folder's contents, it receives only the capped list. The virtualizer's spacer shrinks automatically to match — correctly, for free.

The "Show more" and "Show all" rows are pure DOM decoration appended to `.nav-folder-children`, kept in sync by a `MutationObserver` that watches for collapse/expand state and reconciles idempotently.

Inspired by [File Explorer++](https://github.com/kelszo/obsidian-file-explorer-plus)'s monkey-around approach.

## Known limitations

- **Search filter.** When Obsidian's search narrows the explorer, Folder Peek still caps at 5. If all matches are in the filtered-out tail, you'll need to click "Show more" to reveal them. Accepted trade-off.
- **Expanded state resets on plugin reload / Obsidian restart.** Deliberate — the in-memory-only state keeps the plugin tiny and predictable.
- **Internal API.** `getSortedFolderItems` and `requestSort` aren't public Obsidian APIs. A minor Obsidian update could rename them. The plugin fail-safes to a no-op if they go missing (logs a warning) rather than breaking the file-explorer.

## License

MIT. See [LICENSE](LICENSE).
