# Condense Peek Rows — Design

**Date:** 2026-04-16
**Status:** Approved
**Scope:** `main.js`, `styles.css`

## Goal

Collapse the plugin's two footer rows ("Show N more…" and "Show all (X)") into a single row to save vertical space and present a cleaner, more Obsidian-native look, without removing either action.

## Current behavior

Each capped folder appends two sibling rows to `.nav-folder-children`:

1. `.folder-peek-more` — `chevron-down` icon + "Show N more…". Click reveals `LIMIT` more items.
2. `.folder-peek-all` — `chevrons-down` icon + "Show all (X)". Click reveals everything remaining. Hidden when `remaining ≤ LIMIT`.

Both rows match nav-item hover styling and together occupy two row-heights per capped folder.

## New behavior

One row per capped folder, split into a primary and a secondary click target.

### Layout

```
[▾] Show 5 more                              all 42
└─────── primary target ────────────────┘  └ secondary ┘
```

- **Primary target** (left): `chevron-down` icon + "Show N more" text. Flex-grows to fill the row.
- **Secondary target** (right): plain "all X" text in `--text-muted`. No icon. Sized to content.
- Wrapper `.folder-peek-row` uses flex with `justify-content: space-between` and aligns both children to the same baseline used by nav-items.

### Interaction

- **Hover:** primary region gets `--nav-item-background-hover` over the area it occupies. Secondary region, on hover, shifts from `--text-muted` to `--text-normal` and gains `text-decoration: underline` — distinct enough to read as its own target without introducing a second background color.
- **Click:** secondary calls `stopPropagation` so it never also triggers the primary.
- **Keyboard:** both targets are independently focusable (`role="button"`, `tabindex="0"`) and activate on Enter/Space. Tab order: primary, then secondary.

### Collapse rule

When `remaining ≤ LIMIT`, the secondary is omitted. "Show N more" and "Show all (N)" would reveal the same set, so the secondary would be redundant. Only the primary renders.

## Markup

```html
<div class="folder-peek-row">
  <div class="folder-peek-more" role="button" tabindex="0">
    <span class="folder-peek-icon"><!-- chevron-down svg --></span>
    <span class="folder-peek-text">Show 5 more</span>
  </div>
  <div class="folder-peek-all" role="button" tabindex="0">all 42</div>
</div>
```

Class names `.folder-peek-more` and `.folder-peek-all` are retained so existing CSS selectors and the `applyRows` reconciliation logic keep their anchors. A new wrapper class `.folder-peek-row` is introduced.

## Code impact

### `main.js` — `applyRows`

- Manage one wrapper `.folder-peek-row` per capped folder instead of two sibling rows. The wrapper is the element reconciled against the `.nav-folder-children` container.
- Primary (`.folder-peek-more`) is always present inside the wrapper. Text updates target `.folder-peek-text` (same as today).
- Secondary (`.folder-peek-all`) is conditionally present based on `remaining > LIMIT`. Text updates target the element's textContent directly (no inner span — the label is plain text without an icon).
- `stopPropagation` added to the secondary click and keydown handlers.
- Reconciliation remains idempotent: the observer still watches the subtree we mutate, and every write is gated on a desired-vs-current diff.
- Click handlers (`revealMore`, `revealAll`) and their calls to `view.requestSort()` are unchanged.

### `styles.css`

- New `.folder-peek-row` — flex container, `justify-content: space-between`, `align-items: center`, inherits nav-item padding and children-padding-start. No `min-height` or explicit height — consistent with the existing rule that no CSS fights the virtualizer.
- `.folder-peek-more` — now an inner element of the row, not a standalone row. Retains icon + text flex layout. Hover state applies to this element rather than to the outer row.
- `.folder-peek-all` — now an inner element, right-aligned by the wrapper's flex, `color: var(--text-muted)`. On `:hover` / `:focus-visible`, color becomes `var(--text-normal)` and `text-decoration: underline` is applied.
- Focus-visible outlines remain on the two inner targets.

### Unchanged

- `getSortedFolderItems` patch and all state maps (`expandedSet`, `shownMap`, `cappedMap`).
- Collapse-reset logic in `applyRows`.
- Attach / unload / pop-out-window cleanup.
- `LIMIT` constant and all reveal arithmetic.

## Testing

Manual, via the verification commands in the project `CLAUDE.md`:

1. Expand a folder with >10 files. Confirm: 5 items + one row containing "Show 5 more" (primary) and "all X" (secondary).
2. Click the primary several times. Confirm the "Show N more" batch text updates and "all X" decrements. When `remaining ≤ 5`, the secondary disappears.
3. Click the secondary. Confirm full list shown and the row disappears.
4. Collapse and re-expand. Confirm the row returns in its capped initial state.
5. Keyboard: Tab to each target, activate with Enter/Space. Confirm independent focus rings and correct actions.
6. Scroll past the folder. Confirm items below render without collisions (virtualizer still aligned).

## Known limitations (unchanged from current)

- Search-filter interaction: cap still applies when search is active.
- Expanded state resets on plugin reload (in-memory only).
- Cross-version fragility of internal APIs; existing fail-safes remain.
