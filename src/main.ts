import { Plugin, setIcon, TAbstractFile, TFolder, View, WorkspaceLeaf } from "obsidian";

const LIMIT = 5;
const ROW_CLASS = "folder-peek-row";
const MORE_CLASS = "folder-peek-more";
const ALL_CLASS = "folder-peek-all";
const VIEW_TYPE = "file-explorer";

// Shape of the internal file-explorer view methods we monkey-patch. These are
// not part of the public API — fail-safed at call sites via typeof checks.
interface FileExplorerView extends View {
	getSortedFolderItems?: (folder: TFolder) => TAbstractFile[];
	requestSort?: () => void;
	containerEl: HTMLElement;
}

type Uninstall = () => void;

// Wrap a method on a single instance. Returns an uninstall fn that restores
// the original only if we're still on top of the wrapper stack — so if another
// plugin layered on top of us, we don't strip their wrapper off.
function around<T extends object, K extends keyof T>(
	obj: T,
	name: K,
	wrapperFactory: (original: T[K]) => T[K],
): Uninstall {
	const original = obj[name];
	if (typeof original !== "function") return () => {};
	const wrapped = wrapperFactory(original);
	obj[name] = wrapped;
	return () => {
		if (obj[name] === wrapped) obj[name] = original;
	};
}

export default class FolderPeekPlugin extends Plugin {
	private expandedSet = new Set<string>();
	private shownMap = new Map<string, number>();
	private cappedMap = new Map<string, { total: number; shown: number }>();
	private patched = new WeakMap<FileExplorerView, Uninstall>();
	private boundRoots = new WeakSet<HTMLElement>();

	async onload(): Promise<void> {
		this.app.workspace.onLayoutReady(() => {
			this.attach();
			this.registerEvent(this.app.workspace.on("layout-change", () => this.attach()));
		});
	}

	onunload(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
			const view = leaf.view as FileExplorerView | null;
			if (!view) continue;
			const uninstall = this.patched.get(view);
			if (uninstall) {
				uninstall();
				this.patched.delete(view);
				if (typeof view.requestSort === "function") view.requestSort();
			}
			const root = view.containerEl;
			if (root) {
				root.querySelectorAll("." + ROW_CLASS).forEach((el) => el.remove());
				root.querySelectorAll("." + MORE_CLASS).forEach((el) => el.remove());
				root.querySelectorAll("." + ALL_CLASS).forEach((el) => el.remove());
			}
		}
		this.expandedSet.clear();
		this.shownMap.clear();
		this.cappedMap.clear();
	}

	private attach(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE) as WorkspaceLeaf[]) {
			const view = leaf.view as FileExplorerView | null;
			if (!view) continue;

			if (!this.patched.has(view)) {
				if (typeof view.getSortedFolderItems !== "function") {
					console.warn("[folder-peek] view.getSortedFolderItems missing — plugin no-op on this view");
				} else {
					const uninstall = around(view, "getSortedFolderItems", (original) => {
						return ((folder: TFolder) => {
							const items = (original as (folder: TFolder) => TAbstractFile[]).call(view, folder);
							if (!folder) return items;
							const path = folder.path;
							const isRoot =
								(typeof (folder as TFolder & { isRoot?: () => boolean }).isRoot === "function" &&
									(folder as TFolder & { isRoot: () => boolean }).isRoot()) ||
								path === "" ||
								path === "/";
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
						}) as FileExplorerView["getSortedFolderItems"];
					});
					this.patched.set(view, uninstall);
					if (typeof view.requestSort === "function") view.requestSort();
				}
			}

			const root = view.containerEl;
			if (!root || this.boundRoots.has(root)) continue;
			this.boundRoots.add(root);
			const observer = new MutationObserver(() => this.applyRows(root, view));
			observer.observe(root, {
				childList: true,
				subtree: true,
				attributes: true,
				attributeFilter: ["class"],
			});
			this.register(() => observer.disconnect());
			this.warmCappedMap(root, view);
			this.applyRows(root, view);
			requestAnimationFrame(() => this.applyRows(root, view));
		}
	}

	// Populate cappedMap synchronously for already-rendered folders. Needed on
	// plugin:reload: view.requestSort() is debounced (~100ms), so cappedMap is
	// empty when the two attach-time applyRows calls run; and after the sort
	// lands the virtualizer short-circuits DOM updates when items don't change
	// shape — no mutation, no observer fire, no applyRows. Invoking the patched
	// getSortedFolderItems directly fills cappedMap in time for the sync applyRows.
	private warmCappedMap(root: HTMLElement, view: FileExplorerView): void {
		if (typeof view.getSortedFolderItems !== "function") return;
		const containers = root.querySelectorAll(".nav-folder-children");
		for (const container of Array.from(containers)) {
			const folderEl = container.parentElement;
			if (!folderEl) continue;
			const titleEl = folderEl.querySelector(":scope > .nav-folder-title") as HTMLElement | null;
			const path = titleEl?.dataset.path;
			if (!path) continue;
			const folder = this.app.vault.getAbstractFileByPath(path);
			if (folder instanceof TFolder) view.getSortedFolderItems(folder);
		}
	}

	// Idempotent: compares current row state to desired, writes only on diff.
	private applyRows(root: HTMLElement, view: FileExplorerView): void {
		// Reset reveal state for any folder that is currently collapsed, so
		// re-expanding starts capped again and the row reappears. Obsidian
		// caches sorted items across collapse/expand, so we re-run requestSort
		// if we actually cleared anything — otherwise cappedMap stays stale.
		let cleared = false;
		for (const folderEl of Array.from(root.querySelectorAll(".nav-folder.is-collapsed"))) {
			const titleEl = folderEl.querySelector(":scope > .nav-folder-title") as HTMLElement | null;
			const path = titleEl?.dataset.path ?? null;
			if (!path) continue;
			const hadShown = this.shownMap.delete(path);
			const hadExpanded = this.expandedSet.delete(path);
			if (hadShown || hadExpanded) {
				this.cappedMap.delete(path);
				cleared = true;
			}
		}
		if (cleared && typeof view.requestSort === "function") {
			view.requestSort();
		}

		const containers = root.querySelectorAll(".nav-folder-children");
		for (const container of Array.from(containers) as HTMLElement[]) {
			const folderEl = container.parentElement;
			if (!folderEl || !folderEl.classList.contains("nav-folder")) continue;
			const titleEl = folderEl.querySelector(":scope > .nav-folder-title") as HTMLElement | null;
			const path = titleEl?.dataset.path ?? null;
			if (!path) continue;

			const existingRow = container.querySelector(":scope > ." + ROW_CLASS) as HTMLElement | null;
			const isCollapsed = folderEl.classList.contains("is-collapsed");
			const capped = isCollapsed ? null : this.cappedMap.get(path);

			if (!capped) {
				existingRow?.remove();
				container
					.querySelectorAll(":scope > ." + MORE_CLASS + ", :scope > ." + ALL_CLASS)
					.forEach((el) => el.remove());
				continue;
			}

			const remaining = capped.total - capped.shown;
			const batchSize = Math.min(LIMIT, remaining);
			const moreText = `Show ${batchSize} more…`;
			const allText = `all ${remaining}`;
			const needAllRow = remaining > LIMIT;

			let rowEl: HTMLElement = existingRow ?? container.createDiv({ cls: ROW_CLASS });

			let moreRow = rowEl.querySelector(":scope > ." + MORE_CLASS) as HTMLElement | null;
			let allRow = rowEl.querySelector(":scope > ." + ALL_CLASS) as HTMLElement | null;

			if (!moreRow) {
				moreRow = rowEl.createDiv({
					cls: MORE_CLASS,
					attr: { role: "button", tabindex: "0" },
				});
				setIcon(moreRow.createSpan({ cls: "folder-peek-icon" }), "chevron-down");
				moreRow.createSpan({ cls: "folder-peek-text", text: moreText });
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
					if (typeof view.requestSort === "function") view.requestSort();
				};
				this.registerDomEvent(moreRow, "click", revealMore);
				this.registerDomEvent(moreRow, "keydown", (e: KeyboardEvent) => {
					if (e.key === "Enter" || e.key === " ") {
						e.preventDefault();
						revealMore();
					}
				});
			} else {
				const t = moreRow.querySelector(".folder-peek-text");
				if (t && t.textContent !== moreText) t.textContent = moreText;
			}

			if (needAllRow) {
				if (!allRow) {
					allRow = rowEl.createDiv({
						cls: ALL_CLASS,
						attr: { role: "button", tabindex: "0" },
					});
					allRow.textContent = allText;
					const revealAll = (e?: Event) => {
						e?.stopPropagation();
						this.expandedSet.add(path);
						this.shownMap.delete(path);
						if (typeof view.requestSort === "function") view.requestSort();
					};
					this.registerDomEvent(allRow, "click", revealAll);
					this.registerDomEvent(allRow, "keydown", (e: KeyboardEvent) => {
						if (e.key === "Enter" || e.key === " ") {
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
