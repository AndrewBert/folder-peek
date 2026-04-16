'use strict';

const { Plugin } = require('obsidian');

const LIMIT = 5;
const HIDDEN_CLASS = 'folder-limit-hidden';
const MORE_CLASS = 'folder-limit-more';
const EXPANDED_FLAG = 'folderLimitExpanded';

class FolderLimitPlugin extends Plugin {
  async onload() {
    this._boundContainers = new WeakSet();
    this._observers = [];
    this._rafPending = false;

    this.app.workspace.onLayoutReady(() => {
      this.attach();
      this.registerEvent(this.app.workspace.on('layout-change', () => this.attach()));
    });
  }

  onunload() {
    for (const obs of this._observers) obs.disconnect();
    this._observers = [];
    document.querySelectorAll('.' + MORE_CLASS).forEach((el) => el.remove());
    document.querySelectorAll('.' + HIDDEN_CLASS).forEach((el) => el.classList.remove(HIDDEN_CLASS));
  }

  attach() {
    const leaves = this.app.workspace.getLeavesOfType('file-explorer');
    for (const leaf of leaves) {
      const root = leaf.view && leaf.view.containerEl;
      if (!root || this._boundContainers.has(root)) continue;
      this._boundContainers.add(root);

      const observer = new MutationObserver(() => this.scheduleApply(root));
      observer.observe(root, { childList: true, subtree: true });
      this._observers.push(observer);

      this.scheduleApply(root);
    }
  }

  scheduleApply(root) {
    if (this._rafPending) return;
    this._rafPending = true;
    requestAnimationFrame(() => {
      this._rafPending = false;
      this.applyTo(root);
    });
  }

  // Idempotent — only writes to the DOM when current state differs from desired state.
  // That keeps the MutationObserver from looping on our own changes.
  applyTo(root) {
    const containers = root.querySelectorAll('.nav-folder-children');
    for (const container of containers) {
      // Skip the vault root: top-level .nav-folder-children has no enclosing .nav-folder
      if (!container.parentElement || !container.parentElement.closest('.nav-folder')) continue;

      const fileEls = Array.from(
        container.querySelectorAll(':scope > .nav-file:not(.is-hidden)')
      );
      const expanded = container.dataset[EXPANDED_FLAG] === 'true';
      const existingRow = container.querySelector(':scope > .' + MORE_CLASS);

      if (expanded || fileEls.length <= LIMIT) {
        for (const f of fileEls) {
          if (f.classList.contains(HIDDEN_CLASS)) f.classList.remove(HIDDEN_CLASS);
        }
        if (existingRow) existingRow.remove();
        continue;
      }

      for (let i = 0; i < fileEls.length; i++) {
        const shouldHide = i >= LIMIT;
        const isHidden = fileEls[i].classList.contains(HIDDEN_CLASS);
        if (shouldHide !== isHidden) fileEls[i].classList.toggle(HIDDEN_CLASS, shouldHide);
      }

      const overflowCount = fileEls.length - LIMIT;
      const text = `Show ${overflowCount} more…`;

      if (!existingRow) {
        const row = document.createElement('div');
        row.className = MORE_CLASS;
        row.setAttribute('role', 'button');
        row.setAttribute('tabindex', '0');
        row.textContent = text;
        const reveal = () => {
          container.dataset[EXPANDED_FLAG] = 'true';
          for (const f of container.querySelectorAll(':scope > .nav-file')) {
            f.classList.remove(HIDDEN_CLASS);
          }
          row.remove();
        };
        row.addEventListener('click', reveal);
        row.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            reveal();
          }
        });
        container.appendChild(row);
      } else {
        if (existingRow.textContent !== text) existingRow.textContent = text;
        if (container.lastElementChild !== existingRow) container.appendChild(existingRow);
      }
    }
  }
}

module.exports = FolderLimitPlugin;
