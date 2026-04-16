'use strict';

const { Plugin, setIcon } = require('obsidian');

const LIMIT = 5;
const ROW_CLASS = 'folder-peek-row';
const MORE_CLASS = 'folder-peek-more';
const ALL_CLASS = 'folder-peek-all';
const VIEW_TYPE = 'file-explorer';

// Wrap a method on a single instance. Returns an uninstall fn that restores the
// original only if we're still on top of the wrapper stack — so if another
// plugin layered on top of us, we don't strip their wrapper off.
function around(obj, name, wrapperFactory) {
  const original = obj[name];
  if (typeof original !== 'function') return () => {};
  const wrapped = wrapperFactory(original);
  obj[name] = wrapped;
  return () => {
    if (obj[name] === wrapped) obj[name] = original;
  };
}

class FolderPeekPlugin extends Plugin {
  async onload() {
    this.expandedSet = new Set();
    this.shownMap = new Map();
    this.cappedMap = new Map();
    this.patched = new WeakMap();
    this.boundRoots = new WeakSet();

    this.app.workspace.onLayoutReady(() => {
      this.attach();
      this.registerEvent(this.app.workspace.on('layout-change', () => this.attach()));
    });
  }

  onunload() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      const view = leaf.view;
      if (!view) continue;
      const uninstall = this.patched.get(view);
      if (uninstall) {
        uninstall();
        this.patched.delete(view);
        if (typeof view.requestSort === 'function') view.requestSort();
      }
      const root = view.containerEl;
      if (root) {
        root.querySelectorAll('.' + ROW_CLASS).forEach((el) => el.remove());
        root.querySelectorAll('.' + MORE_CLASS).forEach((el) => el.remove());
        root.querySelectorAll('.' + ALL_CLASS).forEach((el) => el.remove());
      }
    }
    this.expandedSet.clear();
    this.shownMap.clear();
    this.cappedMap.clear();
  }

  attach() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      const view = leaf.view;
      if (!view) continue;

      if (!this.patched.has(view)) {
        if (typeof view.getSortedFolderItems !== 'function') {
          console.warn('[folder-peek] view.getSortedFolderItems missing — plugin no-op on this view');
        } else {
          const uninstall = around(view, 'getSortedFolderItems', (original) => {
            return (folder) => {
              const items = original.call(view, folder);
              if (!folder) return items;
              const path = folder.path;
              const isRoot = (typeof folder.isRoot === 'function' && folder.isRoot()) || path === '' || path === '/';
              if (isRoot) return items;
              if (this.expandedSet.has(path)) {
                this.cappedMap.delete(path);
                return items;
              }
              const shown = this.shownMap.get(path) ?? LIMIT;
              if (items.length > shown) {
                this.cappedMap.set(path, { total: items.length, shown });
                return items.slice(0, shown);
              }
              this.cappedMap.delete(path);
              return items;
            };
          });
          this.patched.set(view, uninstall);
          if (typeof view.requestSort === 'function') view.requestSort();
        }
      }

      const root = view.containerEl;
      if (!root || this.boundRoots.has(root)) continue;
      this.boundRoots.add(root);
      const observer = new MutationObserver(() => this.applyRows(root, view));
      observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
      this.register(() => observer.disconnect());
      this.applyRows(root, view);
      requestAnimationFrame(() => this.applyRows(root, view));
    }
  }

  // Idempotent: compares current row state to desired, writes only on diff.
  applyRows(root, view) {
    // Reset reveal state for any folder that is currently collapsed, so
    // re-expanding starts capped again and both rows reappear. Obsidian caches
    // sorted items across collapse/expand, so we re-run requestSort if we
    // actually cleared anything — otherwise cappedMap stays stale.
    let cleared = false;
    for (const folderEl of root.querySelectorAll('.nav-folder.is-collapsed')) {
      const titleEl = folderEl.querySelector(':scope > .nav-folder-title');
      const path = titleEl && titleEl.dataset ? titleEl.dataset.path : null;
      if (!path) continue;
      const hadShown = this.shownMap.delete(path);
      const hadExpanded = this.expandedSet.delete(path);
      if (hadShown || hadExpanded) {
        this.cappedMap.delete(path);
        cleared = true;
      }
    }
    if (cleared && view && typeof view.requestSort === 'function') {
      view.requestSort();
    }

    const containers = root.querySelectorAll('.nav-folder-children');
    for (const container of containers) {
      const folderEl = container.parentElement;
      if (!folderEl || !folderEl.classList.contains('nav-folder')) continue;
      const titleEl = folderEl.querySelector(':scope > .nav-folder-title');
      const path = titleEl && titleEl.dataset ? titleEl.dataset.path : null;
      if (!path) continue;

      const existingRow = container.querySelector(':scope > .' + ROW_CLASS);
      const isCollapsed = folderEl.classList.contains('is-collapsed');
      const capped = isCollapsed ? null : this.cappedMap.get(path);

      if (!capped) {
        if (existingRow) existingRow.remove();
        container.querySelectorAll(':scope > .' + MORE_CLASS + ', :scope > .' + ALL_CLASS).forEach((el) => el.remove());
        continue;
      }

      const remaining = capped.total - capped.shown;
      const batchSize = Math.min(LIMIT, remaining);
      const moreText = `Show ${batchSize} more…`;
      const allText = `all ${remaining}`;
      const needAllRow = remaining > LIMIT;

      let rowEl = existingRow;
      if (!rowEl) {
        rowEl = container.createDiv({ cls: ROW_CLASS });
      }

      let moreRow = rowEl.querySelector(':scope > .' + MORE_CLASS);
      let allRow = rowEl.querySelector(':scope > .' + ALL_CLASS);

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

      if (rowEl.firstElementChild !== moreRow) rowEl.insertBefore(moreRow, rowEl.firstElementChild);
      if (allRow && moreRow.nextElementSibling !== allRow) rowEl.appendChild(allRow);

      if (container.lastElementChild !== rowEl) container.appendChild(rowEl);
    }
  }
}

module.exports = FolderPeekPlugin;
