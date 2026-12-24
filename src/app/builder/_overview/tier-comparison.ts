import { sameDocumentValue } from "../../../shared/document-json";
import type { RankingDataset } from "../../../shared/ranking";
import { measureParts, quoteMeasure } from "../../../shared/ranking-measures";
import { hasIdentityChange, hasMeasurementEdit, manualSource, sameMeasurementIdentity } from "../../../shared/score-measurement";
import { modelAnalysisIdentity } from "./model-analysis-identity";
import type { PublishedModel } from "./ranking-overview-data";

type Tier = "low" | "max";
interface Measurement {
  rowId: string;
  endpoint: string;
  score: number;
  cost: number | null;
}

type Comparison =
  | { state: "missing"; missing: Tier }
  | { state: "ambiguous" | "edited" | "mismatch" | "unverified" }
  | { state: "ok"; low: Measurement; max: Measurement; scoreDelta: number; better: "higher" | "lower";
      costLabel: string | null; costDelta: number | null };

function tier(row: PublishedModel): Tier | null {
  const effort = row.originalMeasurement?.evaluation?.reasoningEffort?.toLowerCase();
  return effort === "low" || effort === "max" ? effort : null;
}

function edited(row: PublishedModel) {
  return hasMeasurementEdit(row) || hasIdentityChange(row) ||
    (row.originalIdentity && !sameMeasurementIdentity(row, row.originalIdentity));
}

function version(value: string) {
  return value.replace(/^v(?=\d)/i, "");
}

// Prove that the published row is still the source of this measurement. A tier
// suffix can contradict an explicit record, but cannot stand in for one.
function measurement(dataset: RankingDataset, row: PublishedModel): Measurement | null {
  const source = dataset.models[row.sourceIndex];
  const original = row.originalMeasurement;
  const record = original?.evaluation;
  if (!row.rowId || !row.endpoint || !row.selectionKey || !source || source.hidden || source.rowId !== row.rowId ||
      !sameMeasurementIdentity(source, row) || source.score !== row.score || source.cost !== row.cost ||
      !sameDocumentValue(source.originalMeasurement, original) || !sameDocumentValue(source.originalIdentity, row.originalIdentity) ||
      !original || !record || original.source === manualSource) return null;
  const label = modelAnalysisIdentity(row);
  if ((label.effort && label.effort.toLowerCase() !== tier(row)) ||
      (label.version && version(label.version) !== version(record.modelVersion))) return null;
  return { rowId: row.rowId, endpoint: row.endpoint, score: original.score, cost: original.cost };
}

function protocol(row: PublishedModel) {
  const original = row.originalMeasurement;
  const record = original?.evaluation;
  if (!original || !record) return null;
  return [
    record.modelVersion, row.serviceTier, original.source, original.sourceUrl,
    record.dataset, record.datasetVersion, record.task, record.date, record.sampleCount,
    record.tools, record.seed, record.sampleRef,
  ];
}

// quoteMeasure is intentionally permissive for display. A difference needs
// one complete rate, not merely a nonempty suffix such as "task + USD/token".
function singleRate(label: string | undefined): string | null {
  if (!label) return null;
  const rate = quoteMeasure(label);
  if (!rate?.denominator) return null;
  const { caption, denominator } = measureParts(label);
  const task = /^(?:task|任务)$/i.test(rate.denominator);
  const tokens = /^(?:(?:(?:[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)\s*(?:[kmb]|千|万|百万|亿)?|千|万|百万|亿)\s*)?(?:tokens?|词元)$/i;
  if (!task && !tokens.test(rate.denominator)) return null;
  if (!caption) return label;
  if (denominator !== undefined) return /^(?:成本|单价|价格|费用|报价|cost|price)$/i.test(caption) ? label : null;
  if (task) {
    return /^(?:(?:AA 智能指数)?(?:每(?:个|项)?任务|单个?任务|任务)(?:的)?(?:平均|参考|预估|实际)?(?:成本|单价|价格|费用|报价)?|(?:price|cost) per task)$/i.test(caption) ? label : null;
  }
  const unit = caption.replace(/^(?:每个?|单个?)\s*/, "").replace(/\s*(?:成本|单价|价格|费用|报价)$/, "");
  return tokens.test(unit) ? label : null;
}

// Compare the two measurements in this publication only. Never widen the list
// to find a hidden, filtered, or similarly named substitute.
export function tierComparison(dataset: RankingDataset, rows: readonly PublishedModel[], model: PublishedModel): Comparison {
  if (!rows.includes(model) || model.hidden || !tier(model)) return { state: "unverified" };
  if (edited(model)) return { state: "edited" };
  const family = modelAnalysisIdentity(model).name;
  const members = rows.filter(row => {
    if (row.hidden || !tier(row)) return false;
    const identity = row.originalIdentity ?? row;
    return identity.provider === model.provider && modelAnalysisIdentity(identity).name === family;
  });
  const lows = members.filter(row => tier(row) === "low");
  const maxes = members.filter(row => tier(row) === "max");
  if (lows.length > 1 || maxes.length > 1) return { state: "ambiguous" };
  if (!lows.length || !maxes.length) return { state: "missing", missing: lows.length ? "max" : "low" };
  const a = lows[0], b = maxes[0];
  if (edited(a) || edited(b)) return { state: "edited" };
  const low = measurement(dataset, a), max = measurement(dataset, b);
  if (!low || !max || low.rowId === max.rowId || a.selectionKey === b.selectionKey) return { state: "unverified" };
  if (!sameDocumentValue(protocol(a), protocol(b))) return { state: "mismatch" };

  const costLabel = singleRate(dataset.costLabel);
  return {
    state: "ok", low, max,
    scoreDelta: max.score - low.score, better: dataset.sortDirection === "asc" ? "lower" : "higher",
    costLabel, costDelta: costLabel && max.cost !== null && low.cost !== null ? max.cost - low.cost : null,
  };
}
