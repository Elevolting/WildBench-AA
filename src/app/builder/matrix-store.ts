import { entryHeader, entryModelHeader } from "../../shared/participant-table";
import { matrixExchangeCell, matrixExchangeSource, type CsvMatrixContext } from "../../shared/participant-matrix-table";
import { csvCell } from "../../shared/delimited-table";
import type { MetricChartSpec } from "../../shared/charts/chart-spec";
import type { WeightedRowResult } from "./weighted-ranking";
import { csvFormats, csvRoles, participantMatrixHeader } from "../../shared/matrix-import";
import { draftStorageKey } from "./studio/_matrix/matrix-directory";
import { StorageRevisionConflict, withStorageLock } from "./storage-revision";
import { MatrixDraftConflict, decodeMatrixDraft, prepareMatrixWrite,
  type SavedMatrix, type MatrixDraft, type MatrixWriteSnapshot } from "../../shared/matrix-document";

export * from "../../shared/matrix-document";

export function loadSavedMatrix(
  fallback: MatrixDraft,
  draftId: string | null,
  migrateLegacyDraft: (spec: MetricChartSpec) => MatrixDraft,
): SavedMatrix {
  if (typeof window === "undefined") return { draft: fallback, raw: null, issue: null };

  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(draftStorageKey(draftId));
    if (raw === null) return { draft: fallback, raw, issue: null };
    return { draft: decodeMatrixDraft(raw, migrateLegacyDraft), raw, issue: null };
  } catch (issue) {
    return { draft: fallback, raw, issue: issue instanceof Error ? issue.message : String(issue) };
  }
}

export async function writeMatrixSnapshot(snapshot: MatrixWriteSnapshot, draftId: string | null, expectedRaw: string | null, beforeCommit?:()=>void): Promise<SavedMatrix> {
  const key = draftStorageKey(draftId);
  const { draft, raw } = snapshot;
  try {
    return await withStorageLock(key, async (current, write) => {
      if (current !== expectedRaw) throw new MatrixDraftConflict("另一个标签页已更新这张表。本次更改未保存，请读取最新草稿后重试。");
      if(beforeCommit){beforeCommit();await write(raw,beforeCommit);} else await write(raw);
      return { draft, raw, issue: null };
    });
  } catch (issue) {
    if (issue instanceof StorageRevisionConflict) throw new MatrixDraftConflict(issue.message);
    throw issue;
  }
}

export async function saveSavedMatrix(draft: MatrixDraft, draftId: string | null, expectedRaw: string | null): Promise<SavedMatrix> {
  return writeMatrixSnapshot(prepareMatrixWrite(draft), draftId, expectedRaw);
}

export { parseMatrixCellEdit } from "../../shared/matrix-import";

export function exportMatrixCsv(spec: MetricChartSpec, weights: readonly number[], results: readonly WeightedRowResult[], context?:CsvMatrixContext): string {
  if (context?.draft.fixedSideOrigin || context?.draft.gainOrigin) throw new TypeError("组合派生图的来源及原测须保留完整可编辑 JSON；普通 CSV 不支持该协议。");
  const nativeRaw = spec.kind === "baseline" || spec.kind === "cumulative";
  const modelHeader = spec.kind === "baseline" ? "模型〔参考线图原值；不含参考线或综合分〕"
    : spec.kind === "cumulative" ? "模型〔累计分布原值；不含累计比例或综合分〕" : "模型";
  const typed=results.some(r=>r.row.participant);
  if (!typed && context?.draft.spec.rows.some(row=>row.participant)) throw new TypeError("可见导出名单没有组合项，普通 CSV 不能保留该稿的参评声明；请导出完整可编辑 JSON。");
  const headers = spec.measures.map((measure, index) => typed?participantMatrixHeader(measure,weights[index]): `${measure.label}〔${csvFormats[measure.format]}·${measure.better === "higher" ? "越高越好" : "越低越好"}·${csvRoles[measure.role ?? "score"]}·权重 ${nativeRaw ? 0 : weights[index]}〕`);
  const rows = [
    [typed ? entryModelHeader("matrix") : modelHeader, "厂商", ...headers, ...(nativeRaw ? [] : ["加权综合分〔计算结果〕", "已测/计分〔覆盖数〕"]), ...(typed?[entryHeader]:[])],
    ...results.map((result,index) => {const {weightedScore,measured,possible}=result;const row=typed?matrixExchangeSource(context,result,spec.rows):result.row;return [row.name, row.provider,
      ...spec.measures.map((_, index) => String(row.values[index] ?? "")),
      ...(nativeRaw ? [] : [String(weightedScore ?? ""), `${measured}/${possible}`]),
      ...(typed?[matrixExchangeCell(context,result,spec.rows,index===0)]:[])];}),
  ];
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
}
