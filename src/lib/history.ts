export const DEFAULT_MAX_HISTORY_ENTRIES = 200;

/**
 * Undo/redo stack with a byte budget and an entry cap.
 *
 * Entries are snapshots (for PaintEngine these are ImageData-sized records).
 * When the budget is exceeded the oldest entries are dropped, always keeping at least two
 * entries so that one undo step remains available for large canvases.
 */
export class SnapshotHistory<T> {
  private entries: T[] = [];
  private cursor = 0;
  private bytes = 0;
  private readonly maxEntries: number;

  constructor(
    private readonly maxBytes: number,
    private readonly sizeOf: (snapshot: T) => number,
    maxEntries: number = DEFAULT_MAX_HISTORY_ENTRIES
  ) {
    this.maxEntries = Number.isFinite(maxEntries) ? Math.max(2, Math.floor(maxEntries)) : 2;
  }

  reset(snapshot: T) {
    this.entries = [snapshot];
    this.cursor = 0;
    this.bytes = this.sizeOf(snapshot);
  }

  push(snapshot: T) {
    // Anything after the cursor is redo history and is discarded by a new edit.
    if (this.cursor < this.entries.length - 1) {
      this.entries = this.entries.slice(0, this.cursor + 1);
      this.recount();
    }
    this.entries.push(snapshot);
    this.cursor = this.entries.length - 1;
    this.bytes += this.sizeOf(snapshot);
    this.prune();
  }

  undo(): T | null {
    if (!this.canUndo) return null;
    this.cursor -= 1;
    return this.entries[this.cursor];
  }

  redo(): T | null {
    if (!this.canRedo) return null;
    this.cursor += 1;
    return this.entries[this.cursor];
  }

  current(): T {
    return this.entries[this.cursor];
  }

  get canUndo(): boolean {
    return this.cursor > 0;
  }

  get canRedo(): boolean {
    return this.cursor < this.entries.length - 1;
  }

  get length(): number {
    return this.entries.length;
  }

  get position(): number {
    return this.cursor;
  }

  get byteSize(): number {
    return this.bytes;
  }

  private recount() {
    this.bytes = this.entries.reduce((total, entry) => total + this.sizeOf(entry), 0);
  }

  private prune() {
    while (
      (this.bytes > this.maxBytes || this.entries.length > this.maxEntries) &&
      this.entries.length > 2
    ) {
      const dropped = this.entries.shift();
      if (dropped === undefined) break;
      this.bytes -= this.sizeOf(dropped);
      this.cursor = Math.max(0, this.cursor - 1);
    }
  }
}
