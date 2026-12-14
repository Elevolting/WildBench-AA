import { readDocumentJson } from "./document-json";
import { numericText, parseDecimalNumber } from "./ranking-number";

const fields = { modelId: "模型标识", score: "得分", latencyMs: "耗时（ms）", source: "来源", endpoint: "端点", effort: "推理档位" };
type Field = keyof typeof fields;
export type EvaluationMapping = Partial<Record<Field, string>>;
type Cell = string | number | boolean | null | undefined;

export interface EvaluationTable {
  format: "csv" | "json";
  headings: readonly string[];
  header: number;
  rows: readonly { line: number; cells: readonly Cell[] }[];
}

// This is a file of a declared type, not the multi-format paste box. Never
// infer Markdown/TSV from the text, and only skip physically empty lines.
function csvTable(text: string): EvaluationTable {
  const records: { line: number; cells: string[] }[] = [];
  let line = 1;
  let i = text.startsWith("\uFEFF") ? 1 : 0;
  function newline() {
    i += text[i] === "\r" && text[i + 1] === "\n" ? 2 : 1;
    line++;
  }
  const atBreak = () => text[i] === "\n" || text[i] === "\r";
  while (i < text.length) {
    if (atBreak()) { newline(); continue; }
    if (records.length > 2000) throw new RangeError("第 " + line + " 行：CSV 最多允许 2000 条记录。");
    const row = { line, cells: [] as string[] };
    for (;;) {
      const location = "第 " + line + " 行第 " + (row.cells.length + 1) + " 列";
      if (row.cells.length >= 64) throw new RangeError(location + "：最多允许 64 列。");
      if (text[i] === '"') {
        const start = ++i;
        while (i < text.length) {
          if (atBreak()) newline();
          else if (text[i] !== '"') i++;
          else if (text[i + 1] === '"') i += 2;
          else break;
        }
        if (i >= text.length) throw new SyntaxError(location + "的引号未闭合。");
        row.cells.push(text.slice(start, i).replace(/""/g, '"').trim());
        i++;
        if (i < text.length && text[i] !== "," && !atBreak()) {
          throw new SyntaxError(location + "的引号闭合后只能接逗号或换行。");
        }
      } else {
        const start = i;
        while (i < text.length && text[i] !== "," && !atBreak()) {
          if (text[i] === '"') throw new SyntaxError(location + "中存在未转义的引号。");
          i++;
        }
        row.cells.push(text.slice(start, i).trim());
      }
      if (text[i] !== ",") break;
      i++;
    }
    records.push(row);
    if (atBreak()) newline();
  }
  const [first, ...rows] = records;
  if (!first || !rows.length) throw new TypeError("CSV 需要表头和 1–2000 条记录。");
  return { format: "csv", header: first.line, headings: first.cells, rows };
}

function jsonTable(text: string): EvaluationTable {
  const data = readDocumentJson(text);
  if (!Array.isArray(data) || !data.length || data.length > 2000) {
    throw new TypeError("JSON 需要包含 1–2000 条记录的数组。");
  }
  // JSON.parse takes the last duplicate key. Scan validated strings in the
  // original text too, including escaped keys, before trusting parsed values.
  let row = 0;
  let inside = false;
  const names = new Set<string>();
  for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}\[]/g)) {
    if (match[0] === "[") {
      if (inside || row > 0) throw new TypeError("第 " + Math.max(row, 1) + " 行不支持嵌套数组。");
      continue;
    }
    if (match[0] === "{") {
      if (inside) throw new TypeError("第 " + row + " 行不支持嵌套对象。");
      inside = true;
      names.clear();
      row++;
      continue;
    }
    if (match[0] === "}") { inside = false; continue; }
    let after = match.index! + match[0].length;
    while (after < text.length && /\s/.test(text[after])) after++;
    if (text[after] !== ":") continue;
    const name = JSON.parse(match[0]) as string;
    if (names.has(name)) throw new TypeError("第 " + row + " 行的「" + name + "」列重复。");
    names.add(name);
  }
  const records = data.map((record, i) => {
    if (!record || typeof record !== "object" || Array.isArray(record)) throw new TypeError("第 " + (i + 1) + " 行需要扁平对象。");
    for (const [key, value] of Object.entries(record)) {
      if (value !== null && typeof value === "object") throw new TypeError("第 " + (i + 1) + " 行「" + key + "」列不支持嵌套值。");
    }
    return record;
  });
  const headings = [...new Set(records.flatMap(record => Object.keys(record)))];
  if (headings.length > 64) throw new RangeError("最多允许 64 列。");
  return { format: "json", headings, header: 1, rows: records.map((record, i) => ({
    line: i + 1, cells: headings.map(name => Object.hasOwn(record, name) ? record[name] as Cell : undefined),
  })) };
}

export function prepareEvaluationImport(format: "csv" | "json", text: string): EvaluationTable {
  if (typeof text !== "string" || !text.trim() || text.length > 1024 * 1024) throw new TypeError("请选择非空、至多 1048576 字符的文件。");
  let table: EvaluationTable;
  if (format === "json") table = jsonTable(text);
  else if (format === "csv") table = csvTable(text);
  else throw new TypeError("仅接受 CSV 或 JSON。");
  if (!table.headings.length || table.headings.length > 64) throw new RangeError("请选择 1–64 列。");
  const seen = new Map<string, number>();
  table.headings.forEach((label, i) => {
    const name = label.trim();
    const head = "第 " + table.header + " 行第 " + (i + 1) + " 列";
    if (!name || label.length > 128) throw new TypeError(head + "需 1–128 字符的列名。");
    if (seen.has(name)) throw new TypeError(head + "与第 " + seen.get(name) + " 列重名。");
    seen.set(name, i + 1);
  });
  for (const row of table.rows) {
    if (row.cells.length > table.headings.length) {
      throw new TypeError("第 " + row.line + " 行第 " + (table.headings.length + 1) + " 列超出表头。");
    }
  }
  return table;
}

// Pure preflight: no matching by name, implicit units, network requests, writes
// or score-derived sorting. A missing field is not an explicit missing value.
export function previewEvaluationImport(table: EvaluationTable, mapping: EvaluationMapping) {
  const used = new Map<number, Field>();
  const columns = new Map<Field, number>();
  for (const field of Object.keys(fields) as Field[]) {
    const name = mapping[field];
    if (!name && (field === "endpoint" || field === "effort")) continue;
    const index = name ? table.headings.indexOf(name) : -1;
    const header = "第 " + table.header + " 行";
    if (index < 0) throw new TypeError(header + "找不到「" + (name || fields[field]) + "」列，请映射" + fields[field] + "。");
    const previous = used.get(index);
    if (previous) throw new TypeError(header + "第 " + (index + 1) + " 列「" + name + "」重复映射到" + fields[previous] + "与" + fields[field] + "。");
    used.set(index, field);
    columns.set(field, index);
  }
  return table.rows.map(({ line, cells }) => {
    function issue(field: Field, why: string): never {
      const i = columns.get(field)!;
      throw new TypeError("第 " + line + " 行第 " + (i + 1) + " 列「" + table.headings[i] + "」" + why + "。");
    }
    function read(field: Field) {
      const value = cells[columns.get(field)!];
      if (value === undefined) issue(field, "缺列，不能当作清空");
      return value;
    }
    function text(field: Field) {
      const value = read(field);
      if (typeof value !== "string" || !value.trim() || value.length > 1024) issue(field, "应为 1–1024 字符的文本");
      return value.trim();
    }
    function number(field: "score" | "latencyMs") {
      const value = read(field);
      if (value === null || (table.format === "csv" && value === "")) return null;
      const n = typeof value === "number" ? value : typeof value === "string" ? parseDecimalNumber(numericText(value)) : null;
      if (n === null || !Number.isFinite(n) || Math.abs(n) > 1e15 || (field === "latencyMs" && n < 0)) issue(field, "数值无效");
      return n;
    }
    return { modelId: text("modelId"), endpoint: columns.has("endpoint") ? text("endpoint") : null,
      effort: columns.has("effort") ? text("effort") : null,
      score: number("score"), latencyMs: number("latencyMs"), source: text("source") };
  });
}
