# Condense Peek Rows Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the plugin's two sibling footer rows ("Show N more…" and "Show all (X)") with a single row that contains a primary "Show N more" target on the left and a muted secondary "all X" target on the right.

**Architecture:** One wrapper `.folder-peek-row` appended to `.nav-folder-children` per capped folder, containing `.folder-peek-more` (flex-grown primary) and optionally `.folder-peek-all` (content-sized muted secondary). Reconciliation in `applyRows` operates on the wrapper as a single unit. Primary keeps the `chevron-down` icon; secondary is text-only with its own click/keyboard handlers that `stopPropagation`.

**Tech Stack:** Plain CommonJS, Obsidian plugin API (`Plugin`, `setIcon`, `registerDomEvent`), vanilla DOM, CSS custom properties from Obsidian's theme. No build, no tests, no linter. Verification via the `obsidian` CLI.

**Note on testing:** The project has no test framework (no `package.json`, no runner). Each task's verification is a concrete manual check using `obsidian eval`, `obsidian dev:errors`, and/or `obsidian dev:screenshot`. These are the project's established verification tools — see `CLAUDE.md` "Verification commands."

---

## File Structure

- **Modify:** `main.js` — refactor `applyRows` to manage one wrapper row per capped folder instead of two sibling rows. Click handlers on primary/secondary retain their current reveal logic; secondary gains `stopPropagation`.
- **Modify:** `styles.css` — add `.folder-peek-row` (flex, space-between), scope existing `.folder-peek-more` rules so they work as an inner flex child, reshape `.folder-peek-all` as a right-aligned muted text target with its own hover state.
- **Modify:** `CLAUDE.md` — update "What this is" and the `applyRows` architecture bullet to describe a single row with two inner targets.

No new files. All three files are small and focused today; the refactor keeps them that way.

---

## Task 1: Update styles for single-row layout

**Files:**
- Modify: `styles.css`

Replace the existing rules for `.folder-peek-more` and `.folder-peek-all` so they work as inner flex children of a new `.folder-peek-row` wrapper, and add the wrapper rule. Read the current `styles.css` first so you preserve any padding/focus/icon rules that are still needed — the names below assume the existing structure; confirm before editing.

- [ ] **Step 1: Read current styles**

Run:
```bash
cat "/Users/andrewbertino/ObsidianVault/My awesome vault/.obsidian/plugins/folder-peek/styles.css"
```

Note which CSS variables and selectors are currently in use (`--nav-item-padding`, `--nav-item-children-padding-start`, `--nav-item-background-hover`, `--icon-s`, `--text-muted`, `--interactive-accent`, `.folder-peek-icon`, focus-visible outlines). All of these stay.

- [ ] **Step 2: Rewrite `styles.css` with the new layout**

The file becomes:

```css
.folder-peek-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-inline-start: var(--nav-item-children-padding-start);
}

.folder-peek-more,
.folder-peek-all {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: var(--nav-item-padding);
  border-radius: var(--radius-s);
  cursor: pointer;
  color: var(--text-muted);
  user-select: none;
}

.folder-peek-more {
  flex: 1 1 auto;
  min-width: 0;
}

.folder-peek-more:hover {
  background-color: var(--nav-item-background-hover);
  color: var(--text-normal);
}

.folder-peek-all {
  flex: 0 0 auto;
}

.folder-peek-all:hover,
.folder-peek-all:focus-visible {
  color: var(--text-normal);
  text-decoration: underline;
}

.folder-peek-more:focus-visible,
.folder-peek-all:focus-visible {
  outline: 2px solid var(--interactive-accent);
  outline-offset: -2px;
}

.folder-peek-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.folder-peek-icon svg {
  width: var(--icon-s);
  height: var(--icon-s);
}

.folder-peek-text {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
```

If the existing file defines these same selectors with additional rules you want to preserve (e.g. a different `gap`, transition, or font-size), merge them rather than discarding — but keep the structure above for the flex wrapper and the primary/secondary split.

- [ ] **Step 3: Reload the plugin**

Run:
```bash
obsidian plugin:reload id=folder-peek
```

Expected: command exits 0.

- [ ] **Step 4: Verify no error on reload**

Run:
```bash
obsidian dev:errors
```

Expected: no new errors mentioning `folder-peek`. (Row layout will still be broken visually until Task 2 — that's fine.)

- [ ] **Step 5: Commit**

```bash
cd "/Users/andrewbertino/ObsidianVault/My awesome vault/.obsidian/plugins/folder-peek"
git add styles.css
git commit -m "Add single-row wrapper styles for condensed peek row"
```

---

## Task 2: Refactor `applyRows` to manage one wrapper row

**Files:**
- Modify: `main.js` (specifically the `applyRows` method and the row-construction block inside it)

Replace the current logic that creates two sibling rows with logic that creates/updates one wrapper `.folder-peek-row` containing a primary `.folder-peek-more` (always) and optionally a secondary `.folder-peek-all`. Preserve idempotency: every mutation is gated on a desired-vs-current diff.

- [ ] **Step 1: Read `main.js` to confirm current structure**

Run:
```bash
cat "/Users/andrewbertino/ObsidianVault/My awesome vault/.obsidian/plugins/folder-peek/main.js"
```

Confirm:
- `LIMIT`, `MORE_CLASS`, `ALL_CLASS` constants at top.
- `applyRows(root, view)` is the only method that writes rows.
- Click/keyboard handlers live inside `applyRows` at row-creation time.
- The collapse-reset loop at the top of `applyRows` is unchanged by this refactor and must remain.

- [ ] **Step 2: Add a `ROW_CLASS` constant**

Near the existing `MORE_CLASS` / `ALL_CLASS` lines at the top of `main.js`, add:

```js
const ROW_CLASS = 'folder-peek-row';
```

- [ ] **Step 3: Update `onunload` to also remove the wrapper**

The existing loop in `onunload` removes `.folder-peek-more` and `.folder-peek-all` elements. Add the wrapper:

```js
const root = view.containerEl;
if (root) {
  root.querySelectorAll('.' + ROW_CLASS).forEach((el) => el.remove());
  root.querySelectorAll('.' + MORE_CLASS).forEach((el) => el.remove());
  root.querySelectorAll('.' + ALL_CLASS).forEach((el) => el.remove());
}
```

(The `MORE_CLASS`/`ALL_CLASS` removals stay — they're safe no-ops if the elements are already inside the removed wrapper, and they protect against stale rows from a previous version of the plugin still in the DOM.)

- [ ] **Step 4: Replace the row-construction block inside `applyRows`**

Locate the block in `applyRows` that currently starts with:

```js
const existingMore = container.querySelector(':scope > .' + MORE_CLASS);
const existingAll = container.querySelector(':scope > .' + ALL_CLASS);
```

…and extends down through the final `container.appendChild(moreRow); if (allRow) container.appendChild(allRow);` reorder.

Replace that entire block with:

```js
const existingRow = container.querySelector(':scope > .' + ROW_CLASS);
const isCollapsed = folderEl.classList.contains('is-collapsed');
const capped = isCollapsed ? null : this.cappedMap.get(path);

if (!capped) {
  if (existingRow) existingRow.remove();
  // Defensive: strip any legacy stray rows from older plugin versions.
  container.querySelectorAll(':scope > .' + MORE_CLASS + ', :scope > .' + ALL_CLASS).forEach((el) => el.remove());
  continue;
}

const remaining = capped.total - capped.shown;
const batchSize = Math.min(LIMIT, remaining);
const moreText = `Show ${batchSize} more…`;
const allText = `all ${remaining}`;
const needAllRow = remaining > LIMIT;

let rowEl = existingRow;
let moreRow = rowEl ? rowEl.querySelector(':scope > .' + MORE_CLASS) : null;
let allRow = rowEl ? rowEl.querySelector(':scope > .' + ALL_CLASS) : null;

if (!rowEl) {
  rowEl = container.createDiv({ cls: ROW_CLASS });
}

if (!moreRow) {
  moreRow = rowEl.createDiv({
    cls: MORE_CLASS,
    attr: { role: 'button', tabindex: '0' },
  });
  setIcon(moreRow.createSpan({ cls: 'folder-peek-icon' }), 'chevron-down');
  moreRow.createSpan({ cls: 'folder-peek-text', text: moreText });
  const revealMore = () => {
    const c = this.cappedMap.get(path);
    if (!c) return;
    const current = this.shownMap.get(path) ?? LIMIT;
    const next = current + LIMIT;
    if (next >= c.total) {
      this.expandedSet.add(path);
      this.shownMap.delete(path);
    } else {
      this.shownMap.set(path, next);
    }
    if (view && typeof view.requestSort === 'function') view.requestSort();
  };
  this.registerDomEvent(moreRow, 'click', revealMore);
  this.registerDomEvent(moreRow, 'keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); revealMore(); }
  });
} else {
  const t = moreRow.querySelector('.folder-peek-text');
  if (t && t.textContent !== moreText) t.textContent = moreText;
}

if (needAllRow) {
  if (!allRow) {
    allRow = rowEl.createDiv({
      cls: ALL_CLASS,
      attr: { role: 'button', tabindex: '0' },
    });
    allRow.textContent = allText;
    const revealAll = (e) => {
      if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
      this.expandedSet.add(path);
      this.shownMap.delete(path);
      if (view && typeof view.requestSort === 'function') view.requestSort();
    };
    this.registerDomEvent(allRow, 'click', revealAll);
    this.registerDomEvent(allRow, 'keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        revealAll(e);
      }
    });
  } else if (allRow.textContent !== allText) {
    allRow.textContent = allText;
  }
} else if (allRow) {
  allRow.remove();
  allRow = null;
}

// Enforce DOM order inside the wrapper: primary first, secondary second.
if (rowEl.firstElementChild !== moreRow) rowEl.insertBefore(moreRow, rowEl.firstElementChild);
if (allRow && moreRow.nextElementSibling !== allRow) rowEl.appendChild(allRow);

// Wrapper must be the last child of the children container.
if (container.lastElementChild !== rowEl) container.appendChild(rowEl);
```

Key properties of this replacement:
- One `querySelector` for the wrapper; primary/secondary are looked up inside it.
- Primary row is always created if the folder is capped (existing semantics — even if `remaining <= LIMIT`, primary still shows "Show N more" where N = remaining).
- Secondary row only exists when `remaining > LIMIT`.
- Text updates use the existing `.folder-peek-text` span for primary (preserves the icon). For secondary, textContent on the target element is safe — it has no icon.
- Secondary's click and keydown both call `stopPropagation` so the wrapper's eventual bubbling never activates primary (even though primary's handler is on its own element, `stopPropagation` is cheap insurance against future wrapper-level handlers).
- Reconciliation stays idempotent: every write is diff-gated.

- [ ] **Step 5: Reload the plugin**

```bash
obsidian plugin:reload id=folder-peek
```

- [ ] **Step 6: Verify no errors**

```bash
obsidian dev:errors
```

Expected: no new errors mentioning `folder-peek`.

- [ ] **Step 7: Verify wrapper count equals capped-folder count**

```bash
obsidian eval code="(() => { const rows = document.querySelectorAll('.folder-peek-row'); const more = document.querySelectorAll('.folder-peek-more'); return JSON.stringify({ rows: rows.length, more: more.length, match: rows.length === more.length }); })()"
```

Expected: `{"rows": N, "more": N, "match": true}` where N > 0 if any folder in the vault has more than 5 children. If your test vault has no large folders, create one temporarily or confirm N = 0 is expected.

- [ ] **Step 8: Verify no stray legacy sibling rows**

```bash
obsidian eval code="(() => { const stray = document.querySelectorAll('.nav-folder-children > .folder-peek-more, .nav-folder-children > .folder-peek-all'); return stray.length; })()"
```

Expected: `0` — primary and secondary now live inside `.folder-peek-row`, not as direct children of `.nav-folder-children`.

- [ ] **Step 9: Visual check**

```bash
obsidian dev:screenshot path=/tmp/folder-peek-condensed.png
```

Read `/tmp/folder-peek-condensed.png` and confirm: for a capped folder, one row shows `▾ Show 5 more` on the left and `all N` (muted) on the right of the same line.

- [ ] **Step 10: Commit**

```bash
cd "/Users/andrewbertino/ObsidianVault/My awesome vault/.obsidian/plugins/folder-peek"
git add main.js
git commit -m "Condense peek footer into single row with primary + secondary targets"
```

---

## Task 3: End-to-end behavioral verification

**Files:**
- None modified. This task is verification-only — all behavioral checks from the spec executed in Obsidian.

- [ ] **Step 1: Initial capped state**

In Obsidian, expand a folder with >10 children (create one temporarily if needed). Confirm:
- 5 items render.
- Below them, one row: `▾ Show 5 more` (left) and `all T-5` muted (right), where T is the folder's total child count.

- [ ] **Step 2: Incremental reveal**

Click `Show 5 more`. Confirm:
- 10 items now render.
- The row text reads `▾ Show 5 more` (or fewer if remaining dropped below 5) and the right-side text decrements to `all T-10`.

Click again. Confirm counts keep moving by `LIMIT`, and when `remaining <= 5` the right-side `all N` disappears while the primary keeps showing `Show N more…` for the remaining N.

Run:
```bash
obsidian eval code="(() => { const rows = [...document.querySelectorAll('.folder-peek-row')]; return JSON.stringify(rows.map(r => ({ more: r.querySelector('.folder-peek-more .folder-peek-text')?.textContent, all: r.querySelector('.folder-peek-all')?.textContent ?? null }))); })()"
```

Expected: one entry per visible capped folder, each with a `more` string and an `all` string that is either "all N" or `null` depending on whether N > 5.

- [ ] **Step 3: Show all**

Click `all N` on a folder where it is visible. Confirm:
- Full list renders.
- Both primary and secondary disappear (entire wrapper removed).

Run:
```bash
obsidian eval code="(() => document.querySelectorAll('.folder-peek-row').length)()"
```

Expected: the count decrements by 1 (or becomes 0 if that was the only capped folder).

- [ ] **Step 4: Collapse + re-expand reset**

Collapse the folder you just fully expanded, then re-expand. Confirm:
- Back to 5 items.
- Row returns with `▾ Show 5 more` and `all T-5`.

- [ ] **Step 5: Keyboard access**

Focus Obsidian's sidebar. Tab through until focus lands on a peek row. Confirm:
- Tab lands on the primary (outline visible on `.folder-peek-more`).
- Tab again lands on the secondary (outline visible on `.folder-peek-all`, which also shows the underline + normal-color hover styling).
- Enter on primary reveals a batch; Enter on secondary reveals all.

- [ ] **Step 6: Virtualizer alignment**

Scroll past the expanded folder in the sidebar. Confirm no collisions — items below continue to render without overlap.

Run:
```bash
obsidian eval code="const s=document.querySelector('.nav-files-container');JSON.stringify({scrollH:s.scrollHeight,clientH:s.clientHeight})"
```

Expected: `scrollH >= clientH`, and scrolling the sidebar by mouse wheel does not reveal gaps or overlapping rows.

- [ ] **Step 7: Pop-out window (if applicable)**

If you use pop-out windows, open one with a file explorer leaf, confirm the same single-row behavior, then close it and confirm the main window is unaffected.

- [ ] **Step 8: Commit only if any fixes were needed**

If any of the above checks revealed a bug, fix it in `main.js` or `styles.css`, then commit with a message naming the specific defect. If everything passed, skip this step — there is nothing to commit.

---

## Task 4: Update project architecture notes

**Files:**
- Modify: `CLAUDE.md` (the plugin-local one at `.obsidian/plugins/folder-peek/CLAUDE.md`, not the vault's `CLAUDE.md`)

Two places in `CLAUDE.md` describe the two-row structure and need to match the new reality. Update them precisely.

- [ ] **Step 1: Read the relevant section of `CLAUDE.md`**

Run:
```bash
sed -n '1,40p' "/Users/andrewbertino/ObsidianVault/My awesome vault/.obsidian/plugins/folder-peek/CLAUDE.md"
```

Locate the "What this is" paragraph and the architecture bullet that describes `applyRows` adding `.folder-peek-more` and `.folder-peek-all`.

- [ ] **Step 2: Rewrite the "What this is" paragraph**

Current:
> An Obsidian community plugin that caps the number of files shown per folder in the file-explorer (default `LIMIT = 5`) and appends two rows — `Show N more (shown/total)` (reveals `LIMIT` more at a time) and `Show all (remaining)` (reveals everything remaining) — to let the user expand incrementally or jump to the full list. Each row has a Lucide icon (`chevron-down` / `chevrons-down`) and matches nav-item hover styling. Collapsing and re-expanding the folder resets both rows. Lives inside the vault at `.obsidian/plugins/folder-peek/` as its own git repo.

Replace with:
> An Obsidian community plugin that caps the number of files shown per folder in the file-explorer (default `LIMIT = 5`) and appends a single condensed row — a primary `Show N more…` target on the left (with a `chevron-down` icon) and a muted secondary `all X` text target on the right — so the user can expand incrementally or jump to the full list without eating two row-heights. The secondary is hidden when `remaining ≤ LIMIT` (the batch click would reveal the same set). Collapsing and re-expanding the folder resets the row. Lives inside the vault at `.obsidian/plugins/folder-peek/` as its own git repo.

- [ ] **Step 3: Rewrite the architecture bullet about row markup**

Current:
> - **Two rows as pure DOM decoration.** Because the virtualizer renders exactly `shown` real items per capped folder, we can safely append decorative rows to `.nav-folder-children` without fighting the virtualizer. `applyRows(root, view)` — called from a `MutationObserver(childList + class attribute, subtree)` on each file-explorer root — adds `.folder-peek-more` (increments `shown` by `LIMIT`) and, when `remaining > LIMIT`, also `.folder-peek-all` (sets `shown = total` via `expandedSet`).

Replace with:
> - **One wrapper row as pure DOM decoration.** Because the virtualizer renders exactly `shown` real items per capped folder, we can safely append decorative rows to `.nav-folder-children` without fighting the virtualizer. `applyRows(root, view)` — called from a `MutationObserver(childList + class attribute, subtree)` on each file-explorer root — appends one `.folder-peek-row` wrapper containing `.folder-peek-more` (increments `shown` by `LIMIT`) and, when `remaining > LIMIT`, `.folder-peek-all` (sets `shown = total` via `expandedSet`). The secondary's click/keydown handlers `stopPropagation` so they never bubble into the primary.

- [ ] **Step 4: Update the "Row markup" paragraph under "Style / CSS"**

Current:
> - **Row markup.** Each row is `<div class="folder-peek-{more,all}"><span class="folder-peek-icon">...svg...</span><span class="folder-peek-text">...</span></div>`. The icon is injected via Obsidian's `setIcon(el, name)` helper (so it picks up any future icon-pack theming). Text updates target `.folder-peek-text` specifically — never `row.textContent` — so we don't blow away the icon.

Replace with:
> - **Row markup.** One wrapper: `<div class="folder-peek-row"><div class="folder-peek-more" role="button" tabindex="0"><span class="folder-peek-icon">...svg...</span><span class="folder-peek-text">Show N more…</span></div><div class="folder-peek-all" role="button" tabindex="0">all N</div></div>`. The primary icon is injected via Obsidian's `setIcon(el, name)` helper (so it picks up any future icon-pack theming). Primary text updates target `.folder-peek-text` specifically — never the primary's `textContent` — so we don't blow away the icon. The secondary has no icon, so text updates write `textContent` directly.

- [ ] **Step 5: Update the "Style / CSS" intro bullet**

Current:
> - `styles.css` contains only `.folder-peek-more`, `.folder-peek-all`, and `.folder-peek-icon` styling (flex layout for icon + text, padding, colors, hover background, focus-visible outline, and SVG sizing) using Obsidian's CSS variables (`--nav-item-padding`, `--nav-item-children-padding-start`, `--nav-item-background-hover`, `--icon-s`, `--text-muted`, `--interactive-accent`) so it inherits theme changes automatically. No `min-height`, `height`, or any other override that would fight the virtualizer — all heavy lifting is done at the tree-model layer in `main.js`.

Replace with:
> - `styles.css` contains only `.folder-peek-row`, `.folder-peek-more`, `.folder-peek-all`, `.folder-peek-icon`, and `.folder-peek-text` styling (flex layout for the wrapper and each inner target, padding, colors, per-target hover states — background on primary, color + underline on secondary — focus-visible outline, and SVG sizing) using Obsidian's CSS variables (`--nav-item-padding`, `--nav-item-children-padding-start`, `--nav-item-background-hover`, `--icon-s`, `--text-muted`, `--text-normal`, `--interactive-accent`, `--radius-s`) so it inherits theme changes automatically. No `min-height`, `height`, or any other override that would fight the virtualizer — all heavy lifting is done at the tree-model layer in `main.js`.

- [ ] **Step 6: Update the manual-test paragraph at the bottom**

Current:
> Manual test: expand a folder with >5 files, confirm 5 items + `Show 5 more (5/T)` + `Show all (T-5)`. Click `Show 5 more` a few times, confirm the `(shown/total)` count grows by `LIMIT` and `Show all (...)` decrements accordingly. Click `Show all`, confirm full list and both rows disappear. Collapse and re-expand the folder, confirm it comes back capped at 5 with both rows restored. Scroll well past the folder to confirm items below still render without collisions.

Replace with:
> Manual test: expand a folder with >5 files, confirm 5 items + one row containing `▾ Show 5 more` on the left and `all T-5` (muted) on the right. Click `Show 5 more` a few times, confirm the primary's batch count updates and the secondary's `all N` decrements accordingly; when `remaining ≤ 5` the secondary disappears. Click `all N`, confirm full list and the row disappears. Collapse and re-expand the folder, confirm it comes back capped at 5 with the row restored. Scroll well past the folder to confirm items below still render without collisions.

- [ ] **Step 7: Commit**

```bash
cd "/Users/andrewbertino/ObsidianVault/My awesome vault/.obsidian/plugins/folder-peek"
git add CLAUDE.md
git commit -m "Update architecture notes for condensed single-row footer"
```

---

## Self-review results

Run through spec coverage, placeholder scan, and type-consistency check before handoff:

- **Spec coverage:**
  - Layout → Task 1 (styles) + Task 2 (markup construction).
  - Interaction (hover / click / keyboard / stopPropagation) → Task 1 (hover CSS) + Task 2 (handlers with stopPropagation and independent `tabindex`). Task 3 exercises all three manually.
  - Collapse rule (secondary hidden when `remaining ≤ LIMIT`) → Task 2 Step 4 (`needAllRow = remaining > LIMIT`), verified in Task 3 Step 2.
  - Markup shape → Task 2 Step 4.
  - `.folder-peek-row` wrapper → Task 1 (CSS) + Task 2 (DOM).
  - Reconciliation idempotency preserved → Task 2 Step 4 (every write gated on diff).
  - Unchanged behavior (patch, state maps, collapse reset, attach/unload, pop-out cleanup) → explicitly preserved in Task 2 Step 3 and not touched elsewhere.
  - Testing plan → Task 3 covers all six spec checks + keyboard + pop-out.
  - Architecture docs → Task 4.
- **Placeholder scan:** none found. All code shown inline; all commands exact.
- **Type consistency:** `ROW_CLASS` is used consistently; `MORE_CLASS` / `ALL_CLASS` constants and class-name strings in CSS / HTML / verification commands match (`folder-peek-row`, `folder-peek-more`, `folder-peek-all`, `folder-peek-icon`, `folder-peek-text`).
