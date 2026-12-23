import { nativePasteRowLimit } from "../../../shared/charts/native-observation-table";

type Rows = readonly { id: string }[] | undefined;

/** Synchronous admission precedes both the view key and observation UUID.
 * Replayed React state updaters must not reserve or allocate anything. */
export function nativeManualRowCapacity(initial: Rows) {
  let visible = initial, count = initial?.length ?? 0, changing = false;
  return {
    commit(rows: Rows) {
      if (rows === visible) return;
      visible = rows; count = rows?.length ?? 0; changing = false;
    },
    changing(rows: Rows) {
      // A replacement, reorder, mode switch or deletion already accepted by
      // the editor invalidates callbacks on the old table before the next paint.
      if (rows !== undefined && rows === visible) changing = true;
    },
    take(rows: Rows): boolean {
      if (rows !== visible || changing) return false;
      if (rows === undefined) return true; // legacy kinds retain their own rules.
      if (count >= nativePasteRowLimit) return false;
      count++; return true;
    },
  };
}
