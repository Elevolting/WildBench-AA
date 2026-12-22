import { formatExactValue, type ValueFormat } from "../../../../shared/charts/chart-spec";
import { parseMatrixCellEdit } from "../../../../shared/matrix-import";
import { numericText } from "../../../../shared/ranking-number";
import type { TimelineSnapshotCodec } from "../../../../shared/matrix-timeline-snapshot";

export function timelinePanelRows({ draft, capture }: TimelineSnapshotCodec) {
  const origins = new Map(capture.rows.map(row => [row.rowId, row]));
  return draft.spec.rows.map((row, index) => {
    const id = draft.rowIds?.[index];
    const origin = id && origins.get(id);
    if (!id || !origin || row.values.length !== 1) throw new TypeError("当前时序表缺少稳定系列来源。");
    return { id, row, origin, value: row.values[0] };
  });
}

export function timelinePanelValue(value: number | null, format: ValueFormat) {
  return value === null ? "—（缺测）" : formatExactValue(value, format);
}

export class TimelineInputError extends TypeError {
  constructor(readonly rowId: string, message: string) { super(message); }
}

/** Applies staged values only. Never reconstructs or mutates UTC, capture, axes or author text. */
export function applyTimelinePanelValues(snapshot: TimelineSnapshotCodec, edits: ReadonlyMap<string, string>): TimelineSnapshotCodec {
  const rows = timelinePanelRows(snapshot);
  const known = new Set(rows.map(row => row.id));
  for (const id of edits.keys()) if (!known.has(id)) throw new TimelineInputError(id, "待保存系列已变化，请核对稳定行。");
  const axis = snapshot.draft.spec.measures[0];
  const nextRows = rows.map(({ id, row, origin }) => {
    const text = edits.get(id);
    if (text === undefined) return row;
    let value: number | null;
    try {
      value = parseMatrixCellEdit(text, axis.format);
      // The ordinary parser folds a signed zero to 0. Protect the explicit sign here.
      const literal = numericText(text).replace(/^(?:US\$|\$)\s*/i, "");
      const signedZero = value === 0 && literal.startsWith("-");
      if (value !== null && (signedZero || !Number.isFinite(value) || Math.abs(value) > 1e15 ||
          (axis.scale === "log" && value < 1e-15))) throw new TypeError(axis.scale === "log"
        ? "对数指标至少为 10⁻¹⁵ 或留空。" : "请输入绝对值不超过 10¹⁵ 的有限数值，不能填写负零。");
    } catch (issue) {
      throw new TimelineInputError(id, "系列「" + origin.series + "」（原首条 " + origin.firstObservation + "）：" +
        (issue instanceof Error ? issue.message : "当前数值无效。"));
    }
    return { ...row, values: [value] };
  });
  return { ...snapshot, draft: { ...snapshot.draft, spec: { ...snapshot.draft.spec, rows: nextRows } } };
}
