import type { MatrixDraft } from "../matrix-document";
import { readMatrixIntervalTransfer, requireIntervalProjection, type MatrixIntervalTransfer } from "../matrix-interval-transfer";
import { validId } from "../work-library";
import { readChartSpec, type IntervalChartSpec, type MetricRow } from "./chart-spec";

export interface MatrixIntervalOrigin {
  library: string;
  id: string;
  version: number;
}
export interface NativeIntervalProvenance {
  source: MatrixIntervalOrigin;
  sourceColumns: MatrixIntervalTransfer["columnIds"];
  rows: {
    targetRowId: string;
    sourceRowId: string;
    originalRankRange: string;
    sourceObservation?: number;
    group: string;
    publicApi?: boolean | null;
  }[];
}

/** Pure native projection. Do not save the bare visual as a private
 * editable copy: a persistent target must protect stable source bindings. */
export function projectProtectedIntervalToGallery(draft: MatrixDraft, origin: MatrixIntervalOrigin,
  selected: readonly string[]): { spec: IntervalChartSpec; provenance: NativeIntervalProvenance } {
  if (!validId(origin.library) || !validId(origin.id) || !Number.isSafeInteger(origin.version) || origin.version < 1) {
    throw new TypeError("只能从已核对工作库、作品和版本的区间矩阵复制。");
  }
  if (draft.intervalTransfer === undefined || draft.boxTransfer !== undefined || draft.publicMeasurements !== undefined) {
    throw new TypeError("需要受保护区间原指标和完整原名次；不从列名猜测或遗漏逐格出处。");
  }
  const { rowIds, columnIds, spec } = draft;
  if (!rowIds || !columnIds || !Array.isArray(selected) || !selected.length || selected.length > 100 ||
      new Set(selected).size !== selected.length || !Array.from(selected).every(validId)) {
    throw new TypeError("请明确选择不重复的稳定区间来源行。");
  }
  const transfer = readMatrixIntervalTransfer(draft.intervalTransfer, spec, rowIds, columnIds);
  const positions = new Map(rowIds.map((id, index) => [id, index]));
  for (const id of selected) {
    const index = positions.get(id);
    if (index === undefined || spec.rows[index].hidden) throw new TypeError("区间来源行已变化或被隐藏。");
  }
  const picked = new Set(selected);
  const ranks = new Map(transfer.rankRanges.map(row => [row.rowId, row.text]));
  const columns = new Map(columnIds.map((id, index) => [id, index]));
  const mapped = spec.rows.flatMap((row, index) => picked.has(rowIds[index]) ? [{ row, id: rowIds[index] }] : []);
  function value(row: MetricRow, role: keyof MatrixIntervalTransfer["columnIds"]): number | null {
    const position = columns.get(transfer.columnIds[role]);
    if (position === undefined) throw new TypeError("区间原始角色列不存在。");
    const v = row.values[position];
    if (v === null && role === "samples") return null;
    if (typeof v !== "number" || !Number.isFinite(v) || Object.is(v, -0)) throw new TypeError("区间原值无法无损保存。");
    return v;
  }
  const rows = mapped.map(({ row, id }) => ({
    name: row.name, provider: row.provider, low: value(row, "low")!,
    value: value(row, "value")!, high: value(row, "high")!,
    samples: value(row, "samples"), rankRange: ranks.get(id)!,
  }));
  const requested = { kind: "interval", title: spec.title, description: spec.description, source: spec.source,
    referenceUrl: spec.referenceUrl, measure: transfer.sourceMeasure, rows };
  const native = readChartSpec(JSON.stringify(requested));
  if (native.kind !== "interval") throw new TypeError("无法创建原生区间图。");
  requireIntervalProjection(requested, native, "gallery");
  return { spec: native, provenance: {
    source: { ...origin }, sourceColumns: { ...transfer.columnIds },
    rows: mapped.map(({ row, id }, i) => ({ targetRowId: "interval-row-" + (i + 1), sourceRowId: id,
      originalRankRange: ranks.get(id)!, group: row.group,
      ...(row.sourceObservation === undefined ? {} : { sourceObservation: row.sourceObservation }),
      ...(row.publicApi === undefined ? {} : { publicApi: row.publicApi }),
    })),
  } };
}
