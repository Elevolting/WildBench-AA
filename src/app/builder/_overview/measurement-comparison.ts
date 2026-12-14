import { sameDocumentValue } from "../../../shared/document-json";
import type { EvaluationRecord } from "../../../shared/evaluation-record";
import type { RankingDataset } from "../../../shared/ranking";
import { hasMeasurementEdit, manualSource, sameMeasurementIdentity, type SourceMeasurement } from "../../../shared/score-measurement";
import { modelAnalysisIdentity } from "./model-analysis-identity";
import type { PublishedModel } from "./ranking-overview-data";

export type MeasuredRow = PublishedModel & {
  rowId: string;
  originalMeasurement: SourceMeasurement & { evaluation: EvaluationRecord };
};

// The source array is only a cross-check. Never add a filtered or hidden row
// to the picker, including when the same ID or label occurs more than once.
export function measurementHistoryRows(dataset: RankingDataset, rows: readonly PublishedModel[]) {
  const counts = new Map<string, number>();
  for (const { rowId } of dataset.models) if (rowId) counts.set(rowId, (counts.get(rowId) ?? 0) + 1);
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const { rowId } of rows) {
    if (!rowId) continue;
    if (seen.has(rowId)) repeated.add(rowId);
    seen.add(rowId);
  }
  return rows.filter((row): row is MeasuredRow => {
    const source = dataset.models[row.sourceIndex];
    return Boolean(row.rowId && counts.get(row.rowId) === 1 && !repeated.has(row.rowId) &&
      !row.hidden && source && !source.hidden && source.rowId === row.rowId &&
      sameMeasurementIdentity(source, row) && source.score === row.score && source.cost === row.cost &&
      row.originalMeasurement?.evaluation && sameDocumentValue(source.originalMeasurement, row.originalMeasurement) &&
      sameDocumentValue(source.originalIdentity, row.originalIdentity));
  });
}

// Compare full stored URLs, but render only this inert, sanitized citation.
export function measurementSourcePath(url: string) {
  if (url === "#") return null;
  try {
    const parsed = new URL(url);
    return /^https?:$/.test(parsed.protocol) ? parsed.origin + parsed.pathname : null;
  } catch { return null; }
}

function family(row: MeasuredRow) {
  const { name, version, effort } = modelAnalysisIdentity(row);
  const record = row.originalMeasurement.evaluation;
  if (effort && record.reasoningEffort && effort.toLowerCase() !== record.reasoningEffort.toLowerCase()) return null;
  if (!version) return name;
  if (version.replace(/^v(?=\d)/i, "") !== record.modelVersion.replace(/^v(?=\d)/i, "")) return null;
  // Remove only a corroborated, explicit final version marker. Do not merge
  // edition names, numerical model families or endpoint aliases by similarity.
  if (!/^v\d/i.test(version) || !name.endsWith(" " + version)) return name;
  return name.slice(0, -version.length - 1).trimEnd();
}

export function changedMeasurement(row: MeasuredRow) {
  return hasMeasurementEdit(row) || !!(row.originalIdentity && !sameMeasurementIdentity(row, row.originalIdentity));
}

function differences(first: MeasuredRow, second: MeasuredRow) {
  const a = first.originalMeasurement, b = second.originalMeasurement;
  const x = a.evaluation, y = b.evaluation;
  const reasons: string[] = [];
  if (x.date === y.date) reasons.push("日期相同，无法判定先后");
  if (changedMeasurement(first) || changedMeasurement(second)) reasons.push("数值或身份经过编辑");
  const model = family(first);
  if (!model || model !== family(second) || first.provider !== second.provider) reasons.push("无法核实为同一模型系列");
  if (!first.endpoint || !second.endpoint) reasons.push("端点未记录");
  else if (first.endpoint !== second.endpoint) reasons.push("端点不同");
  if (first.serviceTier !== second.serviceTier) reasons.push("服务层级不同");
  if (!x.reasoningEffort || x.reasoningEffort !== y.reasoningEffort) reasons.push("推理档位缺失或不同");
  if (x.dataset !== y.dataset || x.datasetVersion !== y.datasetVersion) reasons.push("数据集或数据集版本不同");
  if (x.task !== y.task) reasons.push("评测任务或定义不同");
  if (x.sampleCount !== y.sampleCount) reasons.push("样本量不同");
  if (a.source === manualSource || a.source !== b.source || a.sourceUrl !== b.sourceUrl) reasons.push("原测来源未核实或不同");
  if (!sameDocumentValue(x.tools, y.tools) || x.seed !== y.seed || x.sampleRef !== y.sampleRef) {
    reasons.push("工具配置、随机种子或样图不同");
  }
  return reasons;
}

// The primary metric and direction are shared by the publication. Compare
// original scores only; a task quote is not a historical price observation.
export function measurementComparison(dataset: RankingDataset, rows: readonly PublishedModel[],
    first: PublishedModel, second: PublishedModel) {
  const eligible = measurementHistoryRows(dataset, rows);
  const a = eligible.find(row => row === first);
  const b = eligible.find(row => row === second);
  if (!a || !b || a === b) return null;
  const [earlier, later] = a.originalMeasurement.evaluation.date <= b.originalMeasurement.evaluation.date ? [a, b] : [b, a];
  const reasons = differences(earlier, later);
  const firstUrl = earlier.originalMeasurement.sourceUrl, secondUrl = later.originalMeasurement.sourceUrl;
  const sameDisplayOnly = firstUrl !== secondUrl && measurementSourcePath(firstUrl) === measurementSourcePath(secondUrl);
  return {
    earlier, later, reasons, sameDisplayOnly, better: dataset.sortDirection === "asc" ? "lower" : "higher",
    scoreDelta: reasons.length ? null : later.originalMeasurement.score - earlier.originalMeasurement.score,
  };
}
