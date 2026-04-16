# Folder Peek — future ideas

## Per-folder drag-to-resize limit

**Idea:** Replace or complement the "Show N more…" row with a draggable divider the user can slide up/down to set how many items a specific folder shows.

**Motivation:** The right cap varies by folder — some folders you want 5 items visible, others only 2. A global `LIMIT` can't express that, and clicking "Show more" repeatedly is friction for folders you always want bigger/smaller.

**Sketch:**
- The condensed row (or a thin handle on/near it) becomes a drag target.
- Dragging down reveals more items; dragging up hides them. Snap to whole items (each drag unit = one item height).
- Persist per-folder overrides (path → shown count) so the preference survives reloads — unlike the current in-memory `expandedSet`/`shownMap`, which is deliberately ephemeral.
- Could coexist with "Show more" (click = batch reveal, drag = fine-tune) or replace it if drag feels good enough.

**Open questions:**
- Does a drag handle fight the virtualizer the way `display:none` / `removeChild` did? Probably not, since we'd still route through `getSortedFolderItems` — just with a per-folder `shown` count instead of a global `LIMIT`.
- Where does the handle live visually? On the row itself, or as a separate thin strip below the last visible item?
- Do we need a "reset to default" gesture (double-click the handle?) once overrides are persistent?
