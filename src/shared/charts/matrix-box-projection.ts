import { readBoxMatrixTransfer, type BoxMatrixTransfer } from "./box-matrix-transfer";
import { readChartSpec, type BoxChartSpec, type MetricRow } from "./chart-spec";
import type { MatrixDraft } from "../matrix-document";
import { validId } from "../work-library";

export interface MatrixBoxOrigin {
  library: string;
  id: string;
  version: number;
}

export interface BoxChartMatrixProvenance {
  source: MatrixBoxOrigin;
  sourceColumns: BoxMatrixTransfer["columnIds"];
  rows: {
    targetRowId: string;
    sourceRowId: string;
    sourceObservation?: number;
    group: string;
    publicApi?: boolean | null;
  }[];
}

export interface ProtectedBoxProjection {
  spec: BoxChartSpec;
  provenance: BoxChartMatrixProvenance;
}

type Statistic = "low" | "q1" | "median" | "q3" | "high";

/** Projection only. Do not save spec alone: the target must protect the source mapping. */
export function projectProtectedBoxToGallery(draft: MatrixDraft, origin: MatrixBoxOrigin,
  selected: readonly string[]): ProtectedBoxProjection {
  if (!validId(origin.library) || !validId(origin.id) || !Number.isSafeInteger(origin.version) || origin.version < 1) {
    throw new TypeError("只能从已核对工作库、作品和版本的矩阵复制。");
  }
  if (!draft.boxTransfer) throw new TypeError("该矩阵没有受保护的原箱线定义；不能从可变列名推测。");
  if (draft.publicMeasurements !== undefined) throw new TypeError("所选原矩阵含逐格出处，箱线新副本无法无损承载；未创建。");
  const { rowIds, columnIds, spec } = draft;
  if (!rowIds || rowIds.length !== spec.rows.length || new Set(rowIds).size !== rowIds.length ||
      !Array.from(rowIds).every(validId) || !columnIds) throw new TypeError("来源矩阵缺少稳定行列标识。");
  if (!Array.isArray(selected) || !selected.length || selected.length > 100 ||
      new Set(selected).size !== selected.length || !Array.from(selected).every(validId)) {
    throw new TypeError("请明确选择 1 至 100 条不重复的箱线来源记录。");
  }
  const protectedSource = readBoxMatrixTransfer(draft.boxTransfer, spec, columnIds, rowIds);
  const positions = new Map(rowIds.map((id, i) => [id, i]));
  for (const id of selected) {
    const position = positions.get(id);
    if (position === undefined) throw new TypeError("箱线来源行已变化，请重新核对选择。");
    if (spec.rows[position].hidden) throw new TypeError("所选箱线来源记录含隐藏项，未创建。");
  }

  const picked = new Set(selected);
  const mapped = spec.rows.flatMap((row, index) => picked.has(rowIds[index]) ? [{ row, sourceRowId: rowIds[index] }] : []);
  const indexByColumn = new Map(columnIds.map((id, i) => [id, i]));
  function value(row: MetricRow, key: Statistic): number {
    const index = indexByColumn.get(protectedSource.columnIds[key]);
    const raw = index === undefined ? undefined : row.values[index];
    if (typeof raw !== "number" || !Number.isFinite(raw)) throw new TypeError("箱线五数未完整保存，原矩阵未更改。");
    return raw;
  }

  const rows = mapped.map(({ row }) => ({
    name: row.name, provider: row.provider, low: value(row, "low"), q1: value(row, "q1"),
    median: value(row, "median"), q3: value(row, "q3"), high: value(row, "high"),
  }));
  const native = readChartSpec(JSON.stringify({
    kind: "box", title: spec.title, description: spec.description, source: spec.source, referenceUrl: spec.referenceUrl,
    measure: protectedSource.sourceMeasure, ...(protectedSource.whiskerPercentiles && { whiskerPercentiles: protectedSource.whiskerPercentiles }),
    rows,
  }));
  if (native.kind !== "box") throw new TypeError("无法构建原生箱线图。");

  const provenance: BoxChartMatrixProvenance = {
    source: { library: origin.library, id: origin.id, version: origin.version },
    sourceColumns: { ...protectedSource.columnIds },
    rows: mapped.map(({ row, sourceRowId }, i) => {
      if (row.sourceObservation !== undefined && (!Number.isSafeInteger(row.sourceObservation) ||
          row.sourceObservation < 1 || row.sourceObservation > 500)) throw new TypeError("箱线原记录序号无效。");
      if (row.publicApi !== undefined && row.publicApi !== null && typeof row.publicApi !== "boolean") {
        throw new TypeError("箱线来源行的公开 API 标识无效。");
      }
      return { targetRowId: "box-row-" + (i + 1), sourceRowId, group: row.group,
        ...(row.sourceObservation === undefined ? {} : { sourceObservation: row.sourceObservation }),
        ...(row.publicApi === undefined ? {} : { publicApi: row.publicApi }) };
    }),
  };
  return { spec: native, provenance };
}
