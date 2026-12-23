import type { MatrixDraft } from "../matrix-document";
import { projectEditableBaselineToGallery } from "./baseline-matrix-copy";
import { projectEditableCumulativeToGallery } from "./cumulative-matrix-copy";
import { rawStackIssue } from "./matrix-chart-compatibility";
import { readChartSpec, type MetricChartSpec } from "./chart-spec";

export interface MatrixChartRequest {
  kind: "column" | "group" | "multiples" | "stack" | "baseline" | "cumulative";
  columns: readonly string[];
  rows: readonly string[];
}

export const originalRelationshipRestoreNotice =
  "旧坐标矩阵没有可核验的原图来源，不能反向生成原生散点图或帕累托图。请从图库打开原生图，重新明确选择原始坐标。当前普通复制只建立新的原值矩阵，不改变旧作品。";

/** Existing Gallery documents cannot reopen the fixed selection, per-row runs,
 * participation, or declared comparable assay. A new native chart is not a
 * faithful alternate representation of either derived Studio work. */
export function derivedMatrixGalleryNotice(draft: Pick<MatrixDraft, "fixedSideOrigin" | "gainOrigin">): string | undefined {
  const noun = draft.gainOrigin ? "组合增益图" : draft.fixedSideOrigin ? "固定侧对照矩阵" : undefined;
  if (noun) return noun + "不能作为普通矩阵复制或新建图库图：图库格式不保留逐行来源、参评状态和比较口径。请在 Studio 继续编辑；保存完整可编辑 JSON 可保留来源，当前图面可用时可导出 PNG。";
}

export function projectMatrixToGallery(draft: MatrixDraft, request: MatrixChartRequest) {
  const derived = derivedMatrixGalleryNotice(draft);
  if (derived) throw new TypeError(derived);
  // A caller outside the typed control must not infer axes or native lineage
  // from a generic pair of columns or from ordinary row metadata.
  const requestedKind: string = request.kind;
  if (requestedKind === "scatter" || requestedKind === "frontier") throw new TypeError(originalRelationshipRestoreNotice);
  // No available Gallery output preserves the protected native box definition.
  // Keep it intact until a dedicated BoxSpec projection can bind all five roles.
  if (draft.boxTransfer) {
    throw new Error("当前图库图型不能无损保留此箱线来源定义。请导出可编辑矩阵 JSON 保留完整原指标和尾须；原矩阵未更改。");
  }
  if (draft.intervalTransfer !== undefined) {
    throw new Error("普通图库复制不能无损保留原名次区间；请导出专用区间矩阵 v3 JSON，原矩阵未更改。");
  }
  const { columnIds, rowIds, spec } = draft;
  const native = spec.kind === "baseline" || spec.kind === "cumulative";
  if (native || request.kind === "baseline" || request.kind === "cumulative") {
    if (!native || spec.kind !== request.kind) {
      throw new Error("原参考线或累计分布口径必须用对应原生图型；不能从列名猜测或静默丢弃。");
    }
    const projected = spec.kind === "baseline"
      ? projectEditableBaselineToGallery(draft, request.rows, request.columns)
      : projectEditableCumulativeToGallery(draft, request.rows, request.columns);
    const selected = new Set(request.rows);
    const omittedCellSources = draft.publicMeasurements?.filter(entry => selected.has(entry.rowId) && request.columns.includes(entry.columnId)).length ?? 0;
    return { spec: projected, omittedCellSources, rows: projected.rows.length, columns: projected.measures.length };
  }
  if (!columnIds || !rowIds || columnIds.length !== spec.measures.length || rowIds.length !== spec.rows.length ||
      new Set(columnIds).size !== columnIds.length || new Set(rowIds).size !== rowIds.length) {
    throw new Error("当前矩阵缺少稳定行列标识。请先保存或重开原作品。");
  }
  if (!request.rows.length || !request.columns.length ||
      new Set(request.columns).size !== request.columns.length || new Set(request.rows).size !== request.rows.length) {
    throw new Error("请明确勾选不重复的模型行和指标列。");
  }
  const rawColumns=request.columns.map(id=>columnIds.indexOf(id));
  const selectedRows=new Set(request.rows);
  if (rawColumns.some(at=>at<0) || request.rows.some(id=>!rowIds.includes(id))) {
    throw new Error("所选行列已经变化。请回原矩阵重新选择。");
  }
  const measures=rawColumns.map(at=>({...spec.measures[at]}));
  if (request.kind==="column" && measures.length!==1) throw new Error("指标柱图只选一列；多列可用基准小多图。");
  if (request.kind==="group" && (measures.length<2 || measures.some(m=>m.unit!==measures[0].unit || m.format!==measures[0].format))) {
    throw new Error("并列柱图需要至少两列相同单位和格式；混合单位请用基准小多图。");
  }
  if (measures.some(m=>m.format==="date")) {
    throw new Error("日期列不能自动当柱高。请选择数值列，或先指定时序映射。");
  }
  const rows=spec.rows.flatMap((row,i)=>selectedRows.has(rowIds[i])&&!row.hidden
    ? [{ ...row, values:rawColumns.map(at=>row.values[at]??null) }] : []);
  if (rows.length!==request.rows.length) throw new Error("已选行中有隐藏项，请先在原矩阵明确显示或取消勾选。");
  const isolated: MetricChartSpec={kind:request.kind,title:spec.title,description:spec.description,
    source:spec.source,referenceUrl:spec.referenceUrl,measures,rows};
  if (request.kind==="stack") {
    const issue=rawStackIssue(isolated,undefined,"matrix-gallery-copy");
    if (issue) throw new Error(issue);
  }
  const readback=readChartSpec(JSON.stringify(isolated));
  if (!("measures" in readback) || readback.kind!==request.kind) throw new Error("无法建立独立图表。");
  const omittedCellSources = draft.publicMeasurements?.filter(entry=>selectedRows.has(entry.rowId)&&request.columns.includes(entry.columnId)).length ?? 0;
  return { spec:readback, omittedCellSources, rows:rows.length, columns:measures.length };
}
