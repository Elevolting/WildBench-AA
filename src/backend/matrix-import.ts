import { isScoreMeasure, readChartMeasures, type ChartMeasure, type MetricRow, type ValueFormat } from "../shared/charts/chart-spec";
import presetColumns from "../shared/generated/preset-measures.json";
import { parseRows } from "../shared/delimited-table";
import {
  csvFormats, csvRoles, isoDateCell, missingCell, parseValue, readMatrixImportResult, readWeights, validateMatrixColumnNames,
  type MatrixImportRequest, type ParsedMatrixResult,
} from "../shared/matrix-import";

const presetMeasures = presetColumns.map(columns => readChartMeasures(columns, 1));

function readRequest(input: unknown): MatrixImportRequest {
  if (!input || typeof input !== "object" || !("rawText" in input) || typeof input.rawText !== "string") {
    throw new TypeError("请提供矩阵粘贴原文 rawText。");
  }
  if (!("measures" in input) && !("weights" in input)) return { rawText: input.rawText };
  if (!("measures" in input) || !Array.isArray(input.measures) || !("weights" in input)) {
    throw new TypeError("保留列设置时须同时提供指标和权重。");
  }
  const measures = readChartMeasures(input.measures, 1);
  validateMatrixColumnNames(measures.map(({ label }) => label), 1);
  return { rawText: input.rawText, measures, weights: readWeights(input.weights, measures) };
}

function unboldCell(raw: string): string {
  const text = raw.trim();
  return /^(?:\*\*.+\*\*|__.+__)$/.test(text) ? text.slice(2, -2).trim() : text;
}

function detectFormat(cells: readonly string[]): ValueFormat {
  if (cells.some((cell) => cell.includes("%"))) return "percent";
  if (cells.some((cell) => cell.includes("$"))) return "usd";
  if (cells.some((cell) => isoDateCell.test(unboldCell(cell)))) return "date";
  return "number";
}

interface ImportedMeasure {
  measure: ChartMeasure;
  weight: number;
  retained?: true;
}

function readCsvMeasure(header: string, cells: readonly string[], known: ChartMeasure | undefined, retained: ImportedMeasure | undefined): ImportedMeasure {
  const match = /^(.*)〔(数值|美元|百分比|日期)·(越高越好|越低越好)·(计分|区间|样本数)·权重 (\d+(?:\.\d+)?)〕$/u.exec(header);
  if (match) {
    const [, label, unit, direction, roleLabel, weightText] = match;
    const format = (Object.keys(csvFormats) as ValueFormat[]).find(key => csvFormats[key] === unit)!;
    const role = (Object.keys(csvRoles) as (keyof typeof csvRoles)[]).find(key => csvRoles[key] === roleLabel)!;
    const weight = Number(weightText);
    if (weight > 100) throw new RangeError(`「${label}」的列权重须为 0 到 100。`);
    return { measure: { label, format, role, better: direction === "越低越好" ? "lower" : "higher", scale: "linear", reversed: false }, weight };
  }
  if (retained) return retained;
  if (known) return { measure: known, weight: isScoreMeasure(known) ? 50 : 0 };
  const format = /\bUSD\b|美元/i.test(header) ? "usd" : detectFormat(cells);
  const lower = format === "usd" || /成本|耗时|延迟|用时|\b(?:cost|latency|duration)\b/i.test(header);
  return { measure: { label: header, format, better: lower ? "lower" : "higher", scale: "linear", reversed: false }, weight: 50 };
}

export function importMatrix(input: unknown): ParsedMatrixResult {
  const settings = readRequest(input);
  const [header, ...data] = parseRows(settings.rawText);
  const hasProvider = /^(厂商|提供商|公司|provider|creator|vendor|lab)$/i.test(header?.[1] ?? "");
  const firstMeasure = hasProvider ? 2 : 1;
  if (!header || header.length <= firstMeasure) throw new Error("表格至少需要一列基准指标。");
  const warnings: string[] = [];
  const lastHeader = header.at(-1);
  const hasCsvSummary = header.at(-2) === "加权综合分〔计算结果〕" && lastHeader === "已测/计分〔覆盖数〕";
  const hasMarkdownSummary = (lastHeader === "加权综合分" || lastHeader === "加权综合分〔计算结果〕") &&
    data.length > 0 && data.every(row => /（覆盖 \d+\/\d+）$/.test(row[header.length - 1] ?? ""));
  const labels = header.slice(firstMeasure, hasCsvSummary ? -2 : hasMarkdownSummary ? -1 : undefined);
  const retained = new Map<string, ImportedMeasure>();
  if (settings.measures) {
    for (const [index, measure] of settings.measures.entries()) {
      retained.set(measure.label.trim(), { measure, weight: settings.weights[index], retained: true });
    }
  }
  const known = presetMeasures.find(columns =>
    columns.length === labels.length && columns.every((column, index) => column.label === labels[index]));
  const definitions = labels.map((label, index) => readCsvMeasure(label, data.map(row => row[firstMeasure + index] ?? ""), known?.[index], retained.get(label)));
  const measures = definitions.map(({ measure }) => measure);
  validateMatrixColumnNames(measures.map(({ label }) => label), firstMeasure + 1);
  const rows: MetricRow[] = [];
  data.forEach((cells, index) => {
    const name = cells[0]?.trim() ?? "";
    if (!name) {
      warnings.push(`第 ${index + 2} 行缺少模型名称，已跳过。`);
      return;
    }
    const values = measures.map((measure, column) => {
      const raw = unboldCell(cells[firstMeasure + column] ?? "");
      const value = parseValue(raw, measure.format);
      if (value === null && !missingCell.test(raw)) {
        warnings.push(`第 ${index + 2} 行「${name}」的「${measure.label}」不是有效数值，已留空。`);
      }
      return value;
    });
    const provider = hasProvider ? cells[1]?.trim() : "";
    rows.push({ name, provider: provider || "Custom", group: provider || "未分组", values });
  });
  if (!rows.length) throw new Error("未能解析出有效模型行，请至少提供一行模型数据。");
  return readMatrixImportResult({ measures, weights: definitions.map(({ weight }) => weight), rows, warnings,
    retainedColumns: definitions.filter(({ retained }) => retained).length });
}
