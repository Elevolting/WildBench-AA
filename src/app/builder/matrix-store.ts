import { readChartSpec, type ChartMeasure, type MetricChartSpec, type MetricRow, type ValueFormat } from "./chart-library/chart-spec";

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

function hasLegacyBuiltInModels(spec: MetricChartSpec): boolean {
  const legacyModel = /^(?:Claude (?:Opus|Sonnet) 4\.5|GPT-5\.1|Gemini 3 Pro)(?:$|[\s(-])/i;
  return spec.rows.some((row) => legacyModel.test(row.name.trim()));
}

export function loadSavedMatrix(fallback: MetricChartSpec): MetricChartSpec {
  if (typeof window === "undefined") return fallback;
  try {
    const saved = window.localStorage.getItem(storageKey);
    if (saved === null) return fallback;
    const draft: unknown = JSON.parse(saved);
    const repaired = draft && typeof draft === "object" && "rows" in draft && Array.isArray(draft.rows)
      ? { ...draft, kind: "matrix", rows: draft.rows.map(repairSavedGroup) }
      : draft;
    const spec = readChartSpec(JSON.stringify(repaired));
    return "measures" in spec && "rows" in spec && !hasLegacyBuiltInModels(spec) ? spec : fallback;
  } catch {
    return fallback;
  }
}

export function saveSavedMatrix(spec: MetricChartSpec): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(spec));
  } catch {
    return;
  }
}

function splitDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"' && quoted && text[index + 1] === '"') {
      cell += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      row.push(cell.trim());
      cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell.trim());
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  if (quoted) throw new Error("表格中存在未闭合的引号，请检查粘贴内容。");
  row.push(cell.trim());
  if (row.some((value) => value !== "")) rows.push(row);
  return rows;
}

function parseRows(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, "");
  const firstLine = text.split(/\r?\n/).find((line) => line.trim() !== "") ?? "";
  if (firstLine.includes("\t")) return splitDelimited(text, "\t");
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  const divider = lines[1]?.trim().replace(/^\|/, "").replace(/\|$/, "");
  const markdown = firstLine.trim().startsWith("|") || (divider?.includes("|") && divider.split("|").every((cell) => /^:?-{3,}:?$/.test(cell.trim())));
  if (!markdown) return splitDelimited(text, ",");
  return lines.map((line) => {
    const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
    return trimmed.split("|").map((cell) => cell.trim());
  }).filter((row) => !row.every((cell) => /^:?-{3,}:?$/.test(cell)));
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
  const measures: ChartMeasure[] = header.slice(firstMeasure).map((label, index) => ({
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

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function exportMatrixCsv(spec: MetricChartSpec): string {
  const rows = [
    ["模型", "厂商", ...spec.measures.map((measure) => measure.label)],
    ...spec.rows.map((row) => [row.name, row.provider, ...spec.measures.map((_, index) => String(row.values[index] ?? ""))]),
  ];
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
}
