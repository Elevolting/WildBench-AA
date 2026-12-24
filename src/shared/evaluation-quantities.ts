import { previewEvaluationImport, type EvaluationMapping, type EvaluationTable } from "./evaluation-import";
import { matchEvaluationRows } from "./evaluation-match";
import { RANKING_MODEL_LIMIT, RANKING_TEXT_LIMITS } from "./ranking-limits";
import { hasIdentityChange } from "./score-measurement";
import type { RankedModel, RankingDataset } from "./ranking";
import { numericText, parseDecimalNumber } from "./ranking-number";

export interface QuantitySettings {
  scoreDirection?: string;
  latencyDirection?: string;
  latencyUnit?: string;
  scoreState?: string;
  latencyState?: string;
  cost?: string;
  costUnit?: string;
  costDirection?: string;
  costState?: string;
}

interface Target {
  library: string;
  id: string;
  version: number;
  dataset: Pick<RankingDataset, "sortDirection" | "costLabel" | "models">;
}

const optionalFields = ["scoreState", "latencyState", "cost", "costState"] as const;
type OptionalField = typeof optionalFields[number];
export type Quantity =
  | { state: "measured"; value: number }
  | { state: "missing" | "not-evaluated" };

// A price without a denominator is never a per-task price. Only unambiguous
// labels qualify; don't strip SI prefixes or conflate different token rates.
export function evaluationCostUnit(label?: string) {
  const text = label?.trim().replace(/（/g, "(").replace(/）/g, ")").replace(/\s+/g, "");
  if (!text) return;
  if (/^(?:每任务成本\(USD\)|(?:每任务)?成本\(USD\/(?:task|任务)\)|USD\/(?:task|任务))$/.test(text)) return "USD/task";
  if (/^(?:成本\(USD\/1MTokens?\)|USD\/1MTokens?)$/.test(text)) return "USD/1M Tokens";
}

function quantity(value: number | null, status: unknown, place: string): Quantity {
  if (status === "未参评" || status === "not-evaluated") {
    if (value !== null) throw new TypeError(place + "未参评却有数值，请核对。");
    return { state: "not-evaluated" };
  }
  if (status === "缺测" || status === "missing") {
    if (value !== null) throw new TypeError(place + "标为缺测却有数值，请核对。");
  } else if (status === "有效" || status === "measured") {
    if (value === null) throw new TypeError(place + "标为有效却没有数值。");
  } else if (status !== undefined && status !== "参评" && status !== "entered") {
    throw new TypeError(place + "参评状态应为参评、有效、缺测或未参评。");
  }
  return value === null ? { state: "missing" } : { state: "measured", value };
}

function price(raw: unknown, csv: boolean, place: string) {
  if (raw === null || (csv && raw === "")) return null;
  const n = typeof raw === "number" ? raw : typeof raw === "string" ? parseDecimalNumber(numericText(raw)) : null;
  if (n === null || !Number.isFinite(n) || n < 0 || n > 1e15) throw new TypeError(place + "成本数值无效。");
  return n;
}

function milliseconds(seconds: number, line: number) {
  // Shift the displayed decimal rather than returning e.g. 1000.9999999999999 for 1.001 s.
  const [mantissa, exponent] = String(seconds).split("e");
  const n = parseDecimalNumber(mantissa + "e" + (Number(exponent ?? 0) + 3));
  if (n === null || n > 1e15) throw new RangeError("第 " + line + " 行耗时换算超出允许范围。");
  return n;
}

function extraColumns(table: EvaluationTable, mapping: EvaluationMapping, settings: QuantitySettings) {
  const used = new Set(Object.values(mapping).filter(Boolean));
  const indices = new Map<OptionalField, number>();
  for (const field of optionalFields) {
    const name = settings[field];
    if (!name) continue;
    const index = table.headings.indexOf(name);
    if (index < 0) throw new TypeError("第 " + table.header + " 行找不到「" + name + "」列，不能当作清空。");
    if (used.has(name)) throw new TypeError("第 " + table.header + " 行第 " + (index + 1) + " 列「" + name + "」重复映射。");
    used.add(name);
    indices.set(field, index);
  }
  return indices;
}

// An unknown ID never becomes an addition implicitly. A separate user choice
// belongs to the exact parsed file, column assignments and target revision.
export interface EvaluationAdditions {
  library: string;
  id: string;
  version: number;
  table: EvaluationTable;
  mapping: EvaluationMapping;
  rows: readonly { rowId: string; endpoint: string; effort: string }[];
}

// A new row may combine known endpoint and reasoning labels, but a typo
// cannot silently invent a new endpoint or a tier for an existing row.
export function possibleEvaluationAdditions(input: ReturnType<typeof previewEvaluationImport>, models: readonly RankedModel[]) {
  const candidates = new Set<string>();
  const valid = models.filter(model => !hasIdentityChange(model));
  const endpoints = new Set(valid.map(model => model.endpoint));
  const efforts = new Set(valid.map(model => model.originalMeasurement?.evaluation?.reasoningEffort));
  const seen = new Set(models.map(model => model.rowId));
  for (const { modelId, endpoint, effort } of input) {
    if (seen.has(modelId)) candidates.delete(modelId);
    else if (/^[A-Za-z0-9_-]{1,80}$/.test(modelId) && endpoint && endpoint.length <= RANKING_TEXT_LIMITS.endpoint &&
        endpoints.has(endpoint) && effort && effort.length <= 60 && efforts.has(effort)) candidates.add(modelId);
    seen.add(modelId);
  }
  return candidates;
}

function checkAdditions(input: ReturnType<typeof previewEvaluationImport>, target: Target,
  table: EvaluationTable, mapping: EvaluationMapping, plan?: EvaluationAdditions) {
  const matches = matchEvaluationRows(input, target.dataset.models);
  if (plan && (plan.table !== table || plan.mapping !== mapping || plan.library !== target.library ||
      plan.id !== target.id || plan.version !== target.version)) throw new TypeError("文件、映射或目标已变，请重新核对新增项。");
  const additions = new Map(plan?.rows.map(row => [row.rowId, row] as const));
  if (plan && (additions.size !== plan.rows.length || additions.size + target.dataset.models.length > RANKING_MODEL_LIMIT)) {
    throw new TypeError("新增项有重复 ID 或超出单榜行数上限。");
  }
  const candidates = possibleEvaluationAdditions(input, target.dataset.models);
  const added = new Set<string>();
  input.forEach(({ modelId, endpoint, effort }, i) => {
    const choice = additions.get(modelId);
    if (matches[i].status === "matched" && !choice) return;
    if (matches[i].status !== "unknown-model" || !choice || !candidates.has(modelId) ||
        endpoint !== choice.endpoint || effort !== choice.effort) {
      throw new TypeError("第 " + table.rows[i].line + " 行有未匹配或有歧义的记录，请核对 ID、端点、档位和新增选择。");
    }
    added.add(modelId);
  });
  if (added.size !== additions.size) throw new TypeError("新增选择与本次文件不符。");
  return added;
}

// A review is specific to one parsed file, exact matching attempt and work
// revision. It's neither an import command nor an authorization to persist.
export function reviewEvaluationQuantities(table: EvaluationTable, mapping: EvaluationMapping,
  settings: QuantitySettings, target: Target, plan?: EvaluationAdditions) {
  const { library, id, version, dataset } = target;
  if (!library || !id || !Number.isSafeInteger(version) || version < 1) throw new TypeError("请重新选择作品。");
  const input = previewEvaluationImport(table, mapping);
  const added = checkAdditions(input, target, table, mapping, plan);
  const indices = extraColumns(table, mapping, settings);
  if (dataset.sortDirection !== "desc") throw new TypeError("目标榜未明确按高分优先，不能将质量分套入该榜。");
  if (settings.scoreDirection !== "high" || settings.latencyDirection !== "low") {
    throw new TypeError("请核实源指标方向：仅支持质量高优、耗时低优。方向不明或相反时不能继续。");
  }
  const unit = settings.latencyUnit;
  if (unit !== "s" && unit !== "ms") throw new TypeError("请声明耗时原单位：秒或毫秒。");
  const costUnit = evaluationCostUnit(dataset.costLabel);
  if (settings.cost) {
    if (settings.costDirection !== "low") throw new TypeError("请核实成本方向：仅支持成本低优。");
    if (!costUnit || settings.costUnit !== costUnit) throw new TypeError("成本币种或计价分母不明或不匹配，请核对目标榜单位。");
  } else if (settings.costState || settings.costDirection || settings.costUnit) {
    throw new TypeError("未映射成本列，不能指定成本口径或状态。");
  }

  let conversions = 0;
  const rows = input.map((row, i) => {
    const { line, cells } = table.rows[i];
    function place(field: OptionalField) {
      const index = indices.get(field);
      return "第 " + line + " 行" + (index === undefined ? "" : "第 " + (index + 1) + " 列「" + table.headings[index] + "」");
    }
    function read(field: OptionalField) {
      const index = indices.get(field);
      if (index === undefined) return undefined;
      const value = cells[index];
      if (value === undefined) throw new TypeError(place(field) + "缺列，不能当作清空。");
      return typeof value === "string" ? value.trim() : value;
    }
    const score = quantity(row.score, read("scoreState"), place("scoreState"));
    const latency = quantity(row.latencyMs, read("latencyState"), place("latencyState"));
    const cost = settings.cost ? quantity(price(read("cost"), table.format === "csv", place("cost")),
      read("costState"), place("costState")) : undefined;
    const converted = latency.state === "measured" && unit === "s";
    if (converted) conversions++;
    return {
      line, rowId: row.modelId, addition: added.has(row.modelId), endpoint: row.endpoint, effort: row.effort, source: row.source,
      score, cost, latency,
      latencyMs: converted ? { state: "measured" as const, value: milliseconds(latency.value, line) } : latency,
    };
  });
  return { library, id, version, unit, costUnit: settings.cost ? costUnit : undefined, conversions, rows };
}

export type QuantityReview = ReturnType<typeof reviewEvaluationQuantities>;

// Only the exact in-memory preview that the person saw can be acknowledged.
// Re-reading or remapping even the same file deliberately requires a new click.
export function conversionState(review: QuantityReview, acknowledged?: QuantityReview) {
  return !review.conversions ? "not-required" : review === acknowledged ? "confirmed" : "pending";
}
