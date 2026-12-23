import { isScoreMeasure, readChartMeasures, type ChartMeasure, type MetricRow, type ValueFormat } from "../shared/charts/chart-spec";
import presetColumns from "../shared/generated/preset-measures.json";
import { readParticipantTable } from "../shared/participant-table";
import { decodeMatrixExchange, matrixExchangeColumns } from "../shared/participant-matrix-table";
import { axisCurrency, currencyNumberText, numericText, parseDecimalNumber } from "../shared/ranking-number";
import {
  csvFormats, csvRoles, isoDateCell, missingCell, parseValue, participantMatrixWeight, participantMatrixValue, readMatrixImportResult, readWeights, validateMatrixColumnNames,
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
  const values = cells.map(cell => numericText(unboldCell(cell)));
  if (values.some(cell => cell.endsWith("%"))) return "percent";
  if (values.some(cell => /^(?:US)?\$/i.test(cell))) return "usd";
  if (values.some(cell => isoDateCell.test(cell))) return "date";
  return "number";
}

interface ImportedMeasure {
  measure: ChartMeasure;
  weight: number;
  retained?: true;
  review?: true;
}

function readCsvMeasure(header: string, cells: readonly string[], known: ChartMeasure | undefined, retained: ImportedMeasure | undefined, location: string): ImportedMeasure {
  const match = /^(.*)〔(数值|美元|百分比|日期)·(越高越好|越低越好)·(计分|区间|样本数)·权重 (.*)〕$/u.exec(header);
  if (match) {
    const [, label, unit, direction, roleLabel, weightText] = match;
    const format = (Object.keys(csvFormats) as ValueFormat[]).find(key => csvFormats[key] === unit)!;
    const role = (Object.keys(csvRoles) as (keyof typeof csvRoles)[]).find(key => csvRoles[key] === roleLabel)!;
    const weight = parseDecimalNumber(numericText(weightText));
    if (weight === null || weight < 0 || weight > 100) throw new RangeError(`${location}「${label}」的列权重「${weightText}」须为 0 到 100。`);
    return { measure: { label, format, role, better: direction === "越低越好" ? "lower" : "higher", scale: "linear", reversed: false }, weight };
  }
  if (retained) return retained;
  if (known) return { measure: known, weight: isScoreMeasure(known) ? 50 : 0 };
  const currency = axisCurrency(header);
  const format = currency === "USD" || /\bUSD\b|美元/i.test(header) ? "usd" : currency ? "number" : detectFormat(cells);
  // "Time" can be a timestamp. Only duration labels or an explicit time unit
  // determine that smaller is better. Do not reinterpret dates or metadata.
  const name = header.normalize("NFKC").trim();
  // A reduction in latency is not itself latency. Match the whole metric,
  // allowing a time unit only, and ask about any other qualification.
  const duration = name.replace(/(?:\s*(?:\(|\[|\/|:)\s*|\s+)(?:毫秒|秒|分钟|小时|ms|s|secs?|seconds?|mins?|minutes?|hrs?|hours?)\s*[)\]]?$/i, "").trim();
  const timed = /^(?:耗时|延迟|用时|时长|latency|duration|elapsed time)$/i.test(duration) ||
    (duration !== name && /^(?:时间|time)$/i.test(duration));
  // Currency determines representation, not preference (e.g. profit or cost savings).
  const moneyLabel = currency ? name.replace(/\s*\([^()]+\)$/, "") : name;
  const expense = /^(?:成本|费用|每任务成本|cost|cost per task)$/i.test(moneyLabel);
  const price = Boolean(currency && /^(?:价格|单价|报价|price)$/i.test(moneyLabel));
  const lower = format !== "date" && (expense || price || timed);
  const higher = format !== "date" && /^(?:得分|分数|评分|准确率|正确率|通过率|score|accuracy)(?:\s*\(%\)|\s*%)?$/i.test(name);
  return { measure: { label: header, format, better: lower ? "lower" : "higher", scale: "linear", reversed: false },
    weight: 50, ...(!lower && !higher ? { review: true as const } : {}) };
}

export function importMatrix(input: unknown): ParsedMatrixResult {
  const settings = readRequest(input);
  const {rows:records,table}=readParticipantTable(settings.rawText,"matrix");
  const [heading, ...data] = records;
  const header = heading?.cells;
  const hasProvider = /^(厂商|提供商|公司|provider|creator|vendor|lab)$/i.test(header?.[1] ?? "");
  const firstMeasure = hasProvider ? 2 : 1;
  if (!header || header.length <= firstMeasure) throw new Error("表格至少需要一列基准指标。");
  const warnings: string[] = [];
  const lastHeader = header.at(-1);
  const hasCsvSummary = header.at(-2) === "加权综合分〔计算结果〕" && lastHeader === "已测/计分〔覆盖数〕";
  const hasMarkdownSummary = (lastHeader === "加权综合分" || lastHeader === "加权综合分〔计算结果〕") &&
    data.length > 0 && data.every(({ cells }) => /（覆盖 \d+\/\d+）$/.test(cells[header.length - 1] ?? ""));
  const labels = header.slice(firstMeasure, hasCsvSummary ? -2 : hasMarkdownSummary ? -1 : undefined);
  const retained = new Map<string, ImportedMeasure>();
  if (settings.measures) {
    for (const [index, measure] of settings.measures.entries()) {
      retained.set(measure.label.trim(), { measure, weight: settings.weights[index], retained: true });
    }
  }
  const known = presetMeasures.find(columns =>
    columns.length === labels.length && columns.every((column, index) => column.label === labels[index]));
  const declared=table?matrixExchangeColumns(table,labels.length):undefined;
  const definitions = labels.map((label, index):ImportedMeasure => {
    const column = firstMeasure + index;
    if (declared) {const measure=declared.measures[index];return {measure,weight:participantMatrixWeight(label,measure,`第 ${heading.firstLine} 行第 ${column+1} 列`)};}
    return readCsvMeasure(label, data.map(({ cells }) => cells[column] ?? ""), known?.[index], retained.get(label),
      `第 ${heading.firstLine} 行第 ${column + 1} 列`);
  });
  const measures = definitions.map(({ measure }) => measure);
  validateMatrixColumnNames(measures.map(({ label }) => label), firstMeasure + 1);
  const currencies = measures.map(measure => axisCurrency(measure.label) ?? (measure.format === "usd" ? "USD" : null));
  const rows: MetricRow[] = [];
  data.forEach(({ cells, firstLine, lastLine }) => {
    const line = firstLine === lastLine ? String(firstLine) : `${firstLine}–${lastLine}`;
    const extra = cells.findIndex((cell, index) => index >= header.length && cell.trim() !== "");
    if (extra >= 0) {
      throw new SyntaxError(`第 ${line} 行第 ${extra + 1} 列「${cells[extra]}」超出表头范围。CSV 中含逗号的单元格请加双引号，或粘贴制表符分隔的表格。`);
    }
    const name = cells[0]?.trim() ?? "";
    if (!name && table) throw new TypeError(`第 ${line} 行缺少参评名称，整表未导入。`);
    if (!name) {
      warnings.push(`第 ${line} 行缺少模型名称，已跳过。`);
      return;
    }
    const values = measures.map((measure, column) => {
      if (table) return participantMatrixValue(cells[firstMeasure + column]??"",measure.format,`第 ${line} 行第 ${firstMeasure+column+1} 列「${measure.label}」`);
      const raw = unboldCell(cells[firstMeasure + column] ?? "");
      if (missingCell.test(raw)) return null;
      const location = `第 ${line} 行第 ${firstMeasure + column + 1} 列「${measure.label}」`;
      const model = `（模型「${name}」）`;
      if (currencies[column] && /[%％]/.test(raw)) {
        throw new TypeError(`${location}的「${raw}」${model}混用了 ${currencies[column]} 和百分号，请核对单位。`);
      }
      const literal = currencyNumberText(raw, currencies[column], location, model);
      try {
        const value = parseValue(literal, measure.format);
        if (value === null) warnings.push(`${location}的「${raw}」${model}不是有效数值，已留空。`);
        return value;
      } catch (issue) {
        if (!(issue instanceof RangeError)) throw issue;
        throw new RangeError(`${location}的「${raw}」${model}${issue.message}`, { cause: issue });
      }
    });
    const provider = hasProvider ? cells[1]?.trim() : "";
    const info=table?.cells.get(firstLine);
    rows.push({ name, provider: provider || "Custom", group: info?.group || provider || "未分组", values,
      ...(info?.participant&&{participant:info.participant}),...(info?.publicApi!==undefined&&{publicApi:info.publicApi}) });
  });
  if (!rows.length) throw new Error("未能解析出有效模型行，请至少提供一行模型数据。");
  const exchange=table&&declared?decodeMatrixExchange(table,declared,rows):undefined;
  return readMatrixImportResult({ measures:exchange?.measures??measures, ...(exchange&&{participantExchange:exchange.mapping}), weights: definitions.map(({ weight }) => weight), rows, warnings,
    reviewColumns: definitions.flatMap((def, i) => def.review ? [i] : []),
    retainedColumns: definitions.filter(({ retained }) => retained).length });
}
