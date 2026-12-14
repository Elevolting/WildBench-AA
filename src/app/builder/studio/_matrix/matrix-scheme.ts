import { readDocumentJson } from "../../../../shared/document-json";
import { readWeights, validateMatrixColumnNames } from "../../../../shared/matrix-import";
import type { ChartMeasure } from "../../chart-library/chart-spec";
import type { MatrixPresentation } from "../../matrix-presentation";
import type { MatrixDraft } from "../../matrix-store";
import { matrixPublication } from "./matrix-publication";

export const maxSchemeBytes = 64 * 1024;

export interface MatrixSchemeColumn {
  id: string;
  label: string;
  format: Exclude<ChartMeasure["format"], "date">;
  unit: string | null;
  role: NonNullable<ChartMeasure["role"]>;
  better: ChartMeasure["better"];
  weight: number;
}

export interface MatrixScheme {
  type: "wildbench-matrix-scheme";
  version: 1;
  method: "weighted-ranking-v1";
  name: string;
  completeOnly: boolean;
  columns: MatrixSchemeColumn[];
}

function fields(input: unknown, keys: string[]): asserts input is Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).length !== keys.length || keys.some(key => !Object.hasOwn(input, key))) {
    throw new TypeError("评分方案字段缺失或包含多余内容。请使用独立的方案 JSON，不要导入整份作品。");
  }
}

function text(input: unknown, label: string, max: number) {
  if (typeof input !== "string" || !input || input !== input.trim() || input.length > max ||
      Array.from(input).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) ||
      /(?:[a-z]+:\/\/|file:|data:|\\|^(?:\/|\.{1,2}\/)|Bearer\s|[?&](?:key|token|signature)=)/i.test(input)) {
    throw new TypeError(label + "须为 1 至 " + max + " 个字符的纯文本，不含链接或首尾空格。");
  }
  return input;
}

function readColumn(input: unknown): MatrixSchemeColumn {
  fields(input, ["id", "label", "format", "unit", "role", "better", "weight"]);
  const { id, format, role, better, weight } = input;
  if (typeof id !== "string" || !/^[a-z0-9_-]{1,128}$/i.test(id)) throw new TypeError("评分方案需要有效的列 ID。");
  const label = text(input.label, "指标名", 60);
  const unit = input.unit === null ? null : text(input.unit, "指标单位", 32);
  if (format !== "number" && format !== "usd" && format !== "percent") throw new TypeError("仅支持纯数字、美元和百分比格式。");
  if (role !== "score" && role !== "uncertainty" && role !== "sample-count") throw new TypeError("未知的指标角色。");
  if (better !== "higher" && better !== "lower") throw new TypeError("请明确选择指标的优劣方向。");
  if (typeof weight !== "number" || !Number.isFinite(weight) || weight < 0 || weight > 100) {
    throw new RangeError("每项权重须为 0 至 100 的有限数字。");
  }
  if (role !== "score" && weight !== 0) throw new TypeError("统计信息列不计分，权重必须为 0。");
  return { id, label, format, unit, role, better, weight };
}

function validate(input: unknown, mode: "ready" | "editor" = "ready"): MatrixScheme {
  fields(input, ["type", "version", "method", "name", "completeOnly", "columns"]);
  const { type, version, method, completeOnly } = input;
  if (type !== "wildbench-matrix-scheme" || version !== 1 || method !== "weighted-ranking-v1") {
    throw new TypeError("无法识别此方案的文件版本或计分方法。");
  }
  const name = text(input.name, "方案名", 100);
  if (typeof completeOnly !== "boolean") throw new TypeError("方案须说明是否仅完整记录参与计分。");
  if (!Array.isArray(input.columns) || !input.columns.length || input.columns.length > 64) {
    throw new RangeError("评分方案须包含 1 至 64 个维度。");
  }
  const columns = Array.from(input.columns, readColumn);
  if (new Set(columns.map(c => c.id)).size !== columns.length) throw new TypeError("方案中存在重复的列 ID。");
  validateMatrixColumnNames(columns.map(c => c.label), 1);
  if (!columns.some(c => c.role === "score")) throw new TypeError("当前矩阵没有可计分的维度。");
  if (mode === "ready" && !columns.some(c => c.weight > 0)) throw new TypeError("请至少为一项计分指标设置正权重。");
  return { type, version, method, name, completeOnly, columns };
}

export function readMatrixScheme(raw: string): MatrixScheme {
  if (raw.length > maxSchemeBytes || new TextEncoder().encode(raw).length > maxSchemeBytes) {
    throw new RangeError("评分方案不能超过 64 KiB。");
  }
  const input = readDocumentJson(raw);
  // JSON.parse otherwise silently keeps the last of conflicting fields.
  const levels: Set<string>[] = [];
  for (const match of raw.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    const token = match[0];
    if (token === "{") levels.push(new Set());
    else if (token === "}") levels.pop();
    else if (levels.length && match[1]) {
      const key: string = JSON.parse(token.slice(0, -match[1].length));
      const level = levels[levels.length - 1];
      if (level.has(key)) throw new TypeError("评分方案中存在重复字段。");
      level.add(key);
    }
  }
  return validate(input);
}

export function serializeMatrixScheme(scheme: MatrixScheme) {
  // Project each allowed field instead of serializing the editor or its rows.
  return JSON.stringify(validate(scheme), null, 2);
}

function dimensions(draft: MatrixDraft) {
  const { columnIds, spec: { measures } } = draft;
  if (!columnIds || columnIds.length !== measures.length || new Set(columnIds).size !== measures.length) {
    throw new TypeError("当前矩阵没有完整且唯一的列 ID。请先在工作库中另存新作品，不会修改旧稿。");
  }
  readWeights(draft.weights, measures);
  return measures.map((m, index) => {
    if (m.comparisonGroup !== undefined || m.componentOf !== undefined) {
      throw new TypeError("当前方案不支持带比较组或总量定义的指标。");
    }
    return readColumn({
      id: columnIds[index], label: m.label, format: m.format, unit: m.unit ?? null,
      role: m.role ?? "score", better: m.better, weight: draft.weights[index],
    });
  });
}

function fromDraft(draft: MatrixDraft, name: string) {
  return {
    type: "wildbench-matrix-scheme", version: 1, method: "weighted-ranking-v1",
    name, completeOnly: draft.completeOnly ?? false, columns: dimensions(draft),
  };
}

// Only local editor initialization may carry zero total weight. Every preview,
// export, import and application validates again without this exception.
export function initialMatrixScheme(draft: MatrixDraft, name: string): MatrixScheme {
  return validate(fromDraft(draft, name), "editor");
}

export function createMatrixScheme(draft: MatrixDraft, name: string): MatrixScheme {
  return validate(fromDraft(draft, name));
}

// IDs are mandatory but not sufficient: legacy IDs can be positional. A renamed
// measure or changed unit must not inherit old weights via a matching ID alone.
export function matchMatrixScheme(draft: MatrixDraft, scheme: MatrixScheme): MatrixScheme {
  const checked = validate(scheme);
  const source = dimensions(draft);
  const byId = new Map(checked.columns.map(column => [column.id, column]));
  if (byId.size !== source.length) throw new TypeError("方案和矩阵的指标数量不同，无法应用。");
  const columns = source.map(current => {
    const next = byId.get(current.id);
    if (!next) throw new TypeError("指标列 ID 不匹配，不会按同名或位置替换。");
    if (next.label !== current.label || next.format !== current.format || next.unit !== current.unit ||
        next.role !== current.role || (current.role !== "score" && next.better !== current.better)) {
      throw new TypeError("指标名、单位、格式、角色或统计列方向不匹配，无法应用。");
    }
    return next;
  });
  return { ...checked, columns };
}

function copy(draft: MatrixDraft, scheme: MatrixScheme): MatrixDraft {
  const measures = draft.spec.measures.map((measure, i) => ({ ...measure, better: scheme.columns[i].better }));
  return {
    ...draft, presetId: "custom-saved", spec: { ...draft.spec, title: scheme.name, measures },
    weights: scheme.columns.map(column => column.weight), completeOnly: scheme.completeOnly,
  };
}

export function applyMatrixScheme(draft: MatrixDraft, scheme: MatrixScheme): MatrixDraft {
  return copy(draft, matchMatrixScheme(draft, scheme));
}

// Ranges are observed on the target's actual scoring population, never stored
// in the portable scheme. Coverage still counts all nonhidden observations.
export function previewMatrixScheme(source: MatrixDraft, presentation: MatrixPresentation, scheme: MatrixScheme) {
  const checked = matchMatrixScheme(source, scheme);
  const draft = { ...copy(source, checked), presentation };
  const publication = matrixPublication(draft, presentation);
  const columns = checked.columns.map((column, index) => {
    let measured = 0, counted = 0;
    let range: { min: number; max: number } | null = null;
    for (const { row, weightedScore } of publication.weightedRows) {
      const value = row.values[index];
      if (value == null) continue;
      measured++;
      if (!column.weight || weightedScore === null) continue;
      counted++;
      if (!range) range = { min: value, max: value };
      else {
        range.min = Math.min(range.min, value);
        range.max = Math.max(range.max, value);
      }
    }
    return { ...column, measured, possible: publication.weightedRows.length, counted, range };
  });
  return { draft, publication, columns };
}
