import type { JsonValue } from "./document-json";
import { readDatasetFields, type RankingDataset, type SortDirection } from "./ranking";
import { mixedSource } from "./score-measurement";

export type PasteNumberFormat = "decimal-point" | "decimal-comma";
export type ImportMode = "replace" | "append";

type PresetSource = Pick<RankingDataset, "title" | "metric" | "source" | "sourceUrl">;

export function replacementTitle(dataset: RankingDataset, presets: readonly PresetSource[]): string {
  const title = dataset.title.replace(/(?:（副本(?: \d+)?）)+$/u, "");
  const mixed = dataset.source === mixedSource && dataset.sourceUrl === "#";
  const generated = presets.some(preset => title === preset.title && dataset.metric === preset.metric && (
    (dataset.source === preset.source && dataset.sourceUrl === preset.sourceUrl) ||
    (mixed && dataset.models.some(row => row.originalMeasurement?.source === preset.source &&
      row.originalMeasurement.sourceUrl === preset.sourceUrl))
  ));
  return generated ? "自定义榜单" : dataset.title;
}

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

function readColumn(value: JsonValue | undefined): PasteScoreColumn {
  if (!value || typeof value !== "object" || !("index" in value) || typeof value.index !== "number" ||
      !Number.isSafeInteger(value.index) || value.index < 0 || !("label" in value) || typeof value.label !== "string" || !value.label.trim()) {
    throw new TypeError("导入响应中的分数列无效。");
  }
  return { index: value.index, label: value.label };
}

export function readRankingImportResult(value: JsonValue): RankingImportResult {
  if (!value || typeof value !== "object" || Array.isArray(value) || !("kind" in value)) {
    throw new TypeError("榜单导入响应缺少处理结果。");
  }
  if (value.kind === "ready" && "dataset" in value && "report" in value && typeof value.report === "string") {
    const { dataset } = value;
    if (!dataset || typeof dataset !== "object" || Array.isArray(dataset)) {
      throw new TypeError("单榜导入响应缺少有效的榜单对象。");
    }
    return { kind: value.kind, dataset: readDatasetFields(dataset), report: value.report };
  }
  if ("costLabel" in value && (value.costLabel === null || typeof value.costLabel === "string")) {
    if (value.kind === "choose-column" && "columns" in value && Array.isArray(value.columns) && value.columns.length) {
      const columns = value.columns.map(readColumn);
      if (new Set(columns.map(column => column.index)).size !== columns.length) {
        throw new TypeError("单榜导入响应包含重复的分数列编号。");
      }
      return { kind: value.kind, columns, costLabel: value.costLabel };
    }
    if (value.kind === "choose-direction" && "column" in value) {
      return { kind: value.kind, column: value.column === null ? null : readColumn(value.column), costLabel: value.costLabel };
    }
  }
  throw new TypeError("榜单导入响应的字段不完整，请检查本机程序版本。");
}
