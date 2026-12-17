import type { MatrixDraft } from "../matrix-document";
import { rawStackIssue } from "./matrix-chart-compatibility";
import { readChartSpec, type MetricChartSpec } from "./chart-spec";

export interface MatrixChartRequest {
  kind: "column" | "group" | "multiples" | "stack";
  columns: readonly string[];
  rows: readonly string[];
}

export function projectMatrixToGallery(draft: MatrixDraft, request: MatrixChartRequest) {
  const { columnIds, rowIds, spec } = draft;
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
    const issue=rawStackIssue(isolated,undefined);
    if (issue) throw new Error(issue);
  }
  const readback=readChartSpec(JSON.stringify(isolated));
  if (!("measures" in readback) || readback.kind!==request.kind) throw new Error("无法建立独立图表。");
  const omittedCellSources = draft.publicMeasurements?.filter(entry=>selectedRows.has(entry.rowId)&&request.columns.includes(entry.columnId)).length ?? 0;
  return { spec:readback, omittedCellSources, rows:rows.length, columns:measures.length };
}
