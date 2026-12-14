interface PublishedEntry {
  readonly position: number;
  readonly rank: number;
  readonly row: {
    readonly id: string;
    readonly provider: string;
    readonly values: readonly (number | null)[];
  };
}

interface PublishedColumn {
  readonly id: string;
  readonly better: "lower" | "higher";
}

interface OfflineView {
  /** Null means all. Provider names are matched exactly, not as markup, patterns or aliases. */
  readonly provider: string | null;
  /** Null restores publication order. Labels and column offsets are not stable IDs. */
  readonly columnId: string | null;
}

/**
 * Input is the full, verified, ranked snapshot, not the preceding filtered view.
 * Return a fresh display sequence with the same entries, IDs and published ranks.
 * Keep this function self-contained so the offline reader needs no service or work.
 */
export function selectOfflineRows<T extends PublishedEntry>(
  published: readonly T[], columns: readonly PublishedColumn[], view: OfflineView,
): T[] {
  const selected = published.filter(entry => view.provider === null || entry.row.provider === view.provider);
  if (view.columnId === null) return selected.sort((a, b) => a.position - b.position);

  const index = columns.findIndex(column => column.id === view.columnId);
  if (index < 0 || columns.some((column, i) => i !== index && column.id === view.columnId)) {
    throw new TypeError("请重新选择本期的唯一指标。");
  }
  const direction = columns[index].better;
  if (direction !== "lower" && direction !== "higher") throw new TypeError("本期指标的方向不明确。");
  for (const { row } of selected) {
    const n = row.values[index];
    if (n !== null && !Number.isFinite(n)) throw new TypeError("本期指标的原值无效。");
  }
  return selected.sort((a, b) => {
    const x = a.row.values[index];
    const y = b.row.values[index];
    if (x === y) return a.position - b.position;
    if (x === null) return 1;
    if (y === null) return -1;
    return direction === "lower" ? x - y : y - x;
  });
}
