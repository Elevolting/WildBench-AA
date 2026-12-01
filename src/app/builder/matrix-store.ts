import { parseRows, csvCell } from "./delimited-table";
import { readChartSpec, type ChartMeasure, type MetricChartSpec, type MetricRow, type ValueFormat } from "./chart-library/chart-spec";

import { defaultMeasureWeights } from "./weighted-ranking";

const storageKey = "aa-builder-matrix-v2";

export interface ParsedMatrixResult {
  measures: ChartMeasure[];
  rows: MetricRow[];
  warnings: string[];
}

function repairSavedGroup(row: unknown): unknown {
  if (!row || typeof row !== "object") return row;
  if ("group" in row && row.group !== null && (typeof row.group !== "string" || row.group.trim())) return row;
  const provider = "provider" in row && typeof row.provider === "string" ? row.provider.trim() : "";
  return { ...row, group: provider || "未分组" };
}

export interface MatrixDraft {
  presetId: string;
  spec: MetricChartSpec;
  weights: number[];
  sortByWeighted: boolean;
}

export interface SavedMatrix {
  draft: MatrixDraft;
  raw: string | null;
  issue: string | null;
}

export class MatrixDraftConflict extends Error {
  constructor() {
    super("另一个标签页已更新这张表。本次更改未保存，请读取最新草稿后重试。");
    this.name = "MatrixDraftConflict";
  }
}

function draftStorageKey(draftId: string | null): string {
  return draftId === null ? storageKey : `${storageKey}:${draftId}`;
}

export function validateMatrixColumnNames(labels: readonly string[], firstColumn: number): void {
  const seen = new Map<string, number>();
  labels.forEach((label, index) => {
    const name = label.trim();
    const column = firstColumn + index;
    if (!name) throw new TypeError(`第 ${column} 列缺少指标名。`);
    const first = seen.get(name);
    if (first !== undefined) throw new TypeError(`第 ${column} 列与第 ${first} 列的指标名「${name}」重复。`);
    seen.set(name, column);
  });
}

function readDraftSpec(value: unknown): MetricChartSpec {
  const repaired = value && typeof value === "object" && "rows" in value && Array.isArray(value.rows)
    ? { ...value, rows: value.rows.map(repairSavedGroup) }
    : value;
  const spec = readChartSpec(JSON.stringify(repaired));
  if (!("measures" in spec)) throw new TypeError("草稿不是可编辑的多指标表。");
  return spec;
}

function readWeights(weights: unknown, measures: readonly ChartMeasure[]): number[] {
  if (weights === undefined) return defaultMeasureWeights(measures);
  if (!Array.isArray(weights) || weights.length !== measures.length ||
      !weights.every((weight) => typeof weight === "number" && Number.isFinite(weight) && weight >= 0 && weight <= 100)) {
    throw new TypeError("草稿权重必须与指标列一一对应，取值为 0–100。");
  }
  return weights;
}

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
    const stored: unknown = JSON.parse(raw);
    if (stored !== null && typeof stored === "object" && "version" in stored) {
      if (stored.version !== 1 || !("spec" in stored) || !("presetId" in stored) || typeof stored.presetId !== "string") {
        throw new TypeError("草稿版本或模板 ID 无效。");
      }
      const spec = readDraftSpec(stored.spec);
      const weights = readWeights("weights" in stored ? stored.weights : undefined, spec.measures);
      const sortByWeighted = "sortByWeighted" in stored ? stored.sortByWeighted : false;
      if (typeof sortByWeighted !== "boolean") throw new TypeError("草稿的加权排序选项必须为布尔值。");
      return { draft: { spec, presetId: stored.presetId, weights, sortByWeighted }, raw, issue: null };
    }
    const legacy = stored && typeof stored === "object" ? { ...stored, kind: "matrix" } : stored;
    const spec = readDraftSpec(legacy);
    return { draft: migrateLegacyDraft(spec), raw, issue: null };
  } catch (issue) {
    return { draft: fallback, raw, issue: issue instanceof Error ? issue.message : String(issue) };
  }
}

export function serializeMatrixDraft(draft: MatrixDraft): string {
  return JSON.stringify({ version: 1, ...draft });
}

export async function saveSavedMatrix(draft: MatrixDraft, draftId: string | null, expectedRaw: string | null): Promise<SavedMatrix> {
  validateMatrixColumnNames(draft.spec.measures.map((measure) => measure.label), 1);
  readDraftSpec(draft.spec);
  readWeights(draft.weights, draft.spec.measures);
  const key = draftStorageKey(draftId);
  const raw = serializeMatrixDraft(draft);
  if (!navigator.locks) throw new Error("浏览器未提供草稿写入锁。请通过 localhost 或 HTTPS 打开工作台。");
  return navigator.locks.request(key, () => {
    if (window.localStorage.getItem(key) !== expectedRaw) throw new MatrixDraftConflict();
    window.localStorage.setItem(key, raw);
    return { draft, raw, issue: null };
  });
}

function parseValue(raw: string): number | null {
  const text = raw.trim();
  if (!text || /^(?:-|—|n\/a)$/i.test(text)) return null;
  const cleaned = text.replace(/[%$,]/g, "").trim();
  if (!cleaned) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

function detectFormat(cells: readonly string[]): ValueFormat {
  if (cells.some((cell) => cell.includes("%"))) return "percent";
  if (cells.some((cell) => cell.includes("$"))) return "usd";
  return "number";
}

export function parsePastedMatrix(rawText: string): ParsedMatrixResult {
  const [header, ...data] = parseRows(rawText);
  const hasProvider = /^(厂商|提供商|公司|provider|creator|vendor|lab)$/i.test(header?.[1] ?? "");
  const firstMeasure = hasProvider ? 2 : 1;
  if (!header || header.length <= firstMeasure) throw new Error("表格至少需要一列基准指标。");
  const warnings: string[] = [];
  const labels = header.slice(firstMeasure);
  validateMatrixColumnNames(labels, firstMeasure + 1);
  const measures: ChartMeasure[] = labels.map((label, index) => ({
    label,
    format: detectFormat(data.map((row) => row[firstMeasure + index] ?? "")),
    better: "higher",
    scale: "linear",
    reversed: false,
  }));
  const rows: MetricRow[] = [];
  data.forEach((cells, index) => {
    const name = cells[0]?.trim() ?? "";
    if (!name) {
      warnings.push(`第 ${index + 2} 行缺少模型名称，已跳过。`);
      return;
    }
    const values = measures.map((measure, column) => {
      const raw = (cells[firstMeasure + column] ?? "").trim();
      const value = parseValue(raw);
      if (value === null && raw && !/^(?:-|—|n\/a)$/i.test(raw)) {
        warnings.push(`第 ${index + 2} 行的「${measure.label}」不是有效数值，已留空。`);
      }
      return value;
    });
    const provider = hasProvider ? cells[1]?.trim() : "";
    rows.push({ name, provider: provider || "Custom", group: provider || "未分组", values });
  });
  if (!rows.length) throw new Error("未能解析出有效模型行，请至少提供一行模型数据。");
  return { measures, rows, warnings };
}

export function exportMatrixCsv(spec: MetricChartSpec): string {
  const rows = [
    ["模型", "厂商", ...spec.measures.map((measure) => measure.label)],
    ...spec.rows.map((row) => [row.name, row.provider, ...spec.measures.map((_, index) => String(row.values[index] ?? ""))]),
  ];
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
}
