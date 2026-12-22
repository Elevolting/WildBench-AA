import { csvCell } from "../../shared/delimited-table";
import type { MetricChartSpec } from "./chart-library/chart-spec";
import type { WeightedRowResult } from "./weighted-ranking";
import { csvFormats, csvRoles } from "../../shared/matrix-import";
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

export async function writeMatrixSnapshot(snapshot: MatrixWriteSnapshot, draftId: string | null, expectedRaw: string | null): Promise<SavedMatrix> {
  const key = draftStorageKey(draftId);
  const { draft, raw } = snapshot;
  try {
    return await withStorageLock(key, async (current, write) => {
      if (current !== expectedRaw) throw new MatrixDraftConflict("另一个标签页已更新这张表。本次更改未保存，请读取最新草稿后重试。");
      await write(raw);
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

export function exportMatrixCsv(spec: MetricChartSpec, weights: readonly number[], results: readonly WeightedRowResult[]): string {
  const nativeRaw = spec.kind === "baseline" || spec.kind === "cumulative";
  const modelHeader = spec.kind === "baseline" ? "模型〔参考线图原值；不含参考线或综合分〕"
    : spec.kind === "cumulative" ? "模型〔累计分布原值；不含累计比例或综合分〕" : "模型";
  const headers = spec.measures.map((measure, index) => `${measure.label}〔${csvFormats[measure.format]}·${measure.better === "higher" ? "越高越好" : "越低越好"}·${csvRoles[measure.role ?? "score"]}·权重 ${nativeRaw ? 0 : weights[index]}〕`);
  const rows = [
    [modelHeader, "厂商", ...headers, ...(nativeRaw ? [] : ["加权综合分〔计算结果〕", "已测/计分〔覆盖数〕"])],
    ...results.map(({ row, weightedScore, measured, possible }) => [row.name, row.provider,
      ...spec.measures.map((_, index) => String(row.values[index] ?? "")),
      ...(nativeRaw ? [] : [String(weightedScore ?? ""), `${measured}/${possible}`])]),
  ];
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
}
