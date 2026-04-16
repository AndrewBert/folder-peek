'use strict';

const { Plugin } = require('obsidian');

const LIMIT = 5;
const MORE_CLASS = 'folder-limit-more';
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

class FolderLimitPlugin extends Plugin {
  async onload() {
    this.expandedSet = new Set();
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
      if (root) root.querySelectorAll('.' + MORE_CLASS).forEach((el) => el.remove());
    }
    this.expandedSet.clear();
    this.cappedMap.clear();
  }

  attach() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      const view = leaf.view;
      if (!view) continue;

      if (!this.patched.has(view)) {
        if (typeof view.getSortedFolderItems !== 'function') {
          console.warn('[folder-limit] view.getSortedFolderItems missing — plugin no-op on this view');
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
              if (items.length > LIMIT) {
                this.cappedMap.set(path, { total: items.length, shown: LIMIT });
                return items.slice(0, LIMIT);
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
      observer.observe(root, { childList: true, subtree: true });
      this.register(() => observer.disconnect());
      this.applyRows(root, view);
    }
  }

  // Idempotent: compares current row state to desired, writes only on diff.
  applyRows(root, view) {
    const containers = root.querySelectorAll('.nav-folder-children');
    for (const container of containers) {
      const folderEl = container.parentElement;
      if (!folderEl || !folderEl.classList.contains('nav-folder')) continue;
      const titleEl = folderEl.querySelector(':scope > .nav-folder-title');
      const path = titleEl && titleEl.dataset ? titleEl.dataset.path : null;
      if (!path) continue;

      const existingRow = container.querySelector(':scope > .' + MORE_CLASS);
      const capped = this.cappedMap.get(path);

      if (!capped) {
        if (existingRow) existingRow.remove();
        continue;
      }

      const text = `Show ${capped.total - capped.shown} more…`;

      if (!existingRow) {
        const row = container.createDiv({
          cls: MORE_CLASS,
          text,
          attr: { role: 'button', tabindex: '0' },
        });
        const reveal = () => {
          this.expandedSet.add(path);
          if (view && typeof view.requestSort === 'function') view.requestSort();
        };
        this.registerDomEvent(row, 'click', reveal);
        this.registerDomEvent(row, 'keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            reveal();
          }
        });
      } else {
        if (existingRow.textContent !== text) existingRow.textContent = text;
        if (container.lastElementChild !== existingRow) container.appendChild(existingRow);
      }
    }
  }
}

module.exports = FolderLimitPlugin;
