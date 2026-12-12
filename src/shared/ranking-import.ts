import { readDataset, type RankingDataset, type SortDirection } from "./ranking";

export type PasteNumberFormat = "decimal-point" | "decimal-comma";
export type ImportMode = "replace" | "append";

export interface PasteScoreColumn {
  index: number;
  label: string;
}

export interface RankingImportRequest {
  rawText: string;
  format: PasteNumberFormat;
  mode: ImportMode;
  dataset: RankingDataset;
  draftCount: number;
  selectedScore: number | null;
  direction: SortDirection | null;
}

export type RankingImportResult =
  | { kind: "choose-column"; columns: PasteScoreColumn[]; costLabel: string | null }
  | { kind: "choose-direction"; column: PasteScoreColumn | null; costLabel: string | null }
  | { kind: "ready"; dataset: RankingDataset; report: string };

function readColumn(value: unknown): PasteScoreColumn {
  if (!value || typeof value !== "object" || !("index" in value) || typeof value.index !== "number" ||
      !Number.isSafeInteger(value.index) || value.index < 0 || !("label" in value) || typeof value.label !== "string") {
    throw new TypeError("导入响应中的分数列无效。");
  }
  return { index: value.index, label: value.label };
}

export function readRankingImportResult(value: unknown): RankingImportResult {
  if (!value || typeof value !== "object" || !("kind" in value)) {
    throw new TypeError("榜单导入响应缺少处理结果。");
  }
  if (value.kind === "ready" && "dataset" in value && "report" in value && typeof value.report === "string") {
    return { kind: value.kind, dataset: readDataset(JSON.stringify(value.dataset)), report: value.report };
  }
  if ("costLabel" in value && (value.costLabel === null || typeof value.costLabel === "string")) {
    if (value.kind === "choose-column" && "columns" in value && Array.isArray(value.columns) && value.columns.length) {
      return { kind: value.kind, columns: value.columns.map(readColumn), costLabel: value.costLabel };
    }
    if (value.kind === "choose-direction" && "column" in value) {
      return { kind: value.kind, column: value.column === null ? null : readColumn(value.column), costLabel: value.costLabel };
    }
  }
  throw new TypeError("榜单导入响应的字段不完整，请检查本机程序版本。");
}
