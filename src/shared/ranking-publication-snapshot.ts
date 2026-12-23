import { sameDocumentValue, type JsonObject } from "./document-json";
import type { MatrixPublicationSnapshot } from "./matrix-publication-snapshot";
import { readPublicMeasurements, type PublicMeasurement } from "./matrix-public-sources";
import { compareMetric, competitionRanks, readDatasetFields, readRankingProjectFields, type RankedModel } from "./ranking";
import { RANKING_MODEL_LIMIT, MODEL_LABEL_MAX_LENGTH, RANKING_TEXT_LIMITS } from "./ranking-limits";
import { defaultPresentation, rankingLimits } from "./ranking-presentation";
import { selectRankingPublication } from "./ranking-roster";
import { hasIdentityChange } from "./score-measurement";
import { object, validId } from "./work-library";

export interface RankingPublicationSnapshot extends Omit<MatrixPublicationSnapshot, "schema" | "kind" | "mode" | "completeOnly" | "citations"> {
  schema: 3;
  kind: "ranking";
  mode: "raw";
  completeOnly: false;
  displayOrder: "manual" | "score";
  topN: number;
  includePublicSources: boolean;
  citations: PublicMeasurement[];
}

type Row = RankingPublicationSnapshot["rows"][number];

function label(value: string, limit: number): string {
  if (typeof value !== "string" || !value || value.trim() !== value || value.length > limit ||
      Array.from(value).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) ||
      /(?:[a-z]+:\/\/|file:|data:|\\|(?:^|\s)(?:[a-z]:\/|\.{1,2}\/|\/[^\s])|Bearer\s|[?&](?:key|token|signature)=)/i.test(value)) {
    throw new TypeError("单榜公开文字不允许凭据、网址或私有路径。");
  }
  return value;
}

/** Use the identical public-text boundary for later publication protocols, without modifying schema 3. */
export {label as rankingPublicText};

function publicRow(id: string, name: string, provider: string, endpoint: string | undefined,
  serviceTier: string | undefined, score: number | null, modelVersion?: string, reasoningEffort?: string): Row {
  if (!validId(id) || id.length > 80 || score === null || !Number.isFinite(score) || Math.abs(score) > 1e9) {
    throw new TypeError("单榜需要稳定的公开行 ID 和有效成绩。");
  }
  return { id, name: label(name, MODEL_LABEL_MAX_LENGTH), provider: label(provider, RANKING_TEXT_LIMITS.provider),
    ...(endpoint !== undefined && { endpoint: label(endpoint, RANKING_TEXT_LIMITS.endpoint) }),
    ...(serviceTier !== undefined && { serviceTier: label(serviceTier, RANKING_TEXT_LIMITS.serviceTier) }),
    ...(modelVersion !== undefined && { modelVersion: label(modelVersion, 120) }),
    ...(reasoningEffort !== undefined && { reasoningEffort: label(reasoningEffort, 60) }),
    values: [score], participants: [true], measured: 1, possible: 1, weightedScore: score };
}

// Do not infer attribution from the dataset, a vendor or another tier. Only
// original, identity-matched measurements with a public-format URL are offered
// for explicit review. Invalid/private metadata is not a publication error.
function candidate(row: RankedModel): PublicMeasurement[] {
  const origin = row.originalMeasurement;
  const evaluation = origin?.evaluation;
  if (!row.rowId || !origin || !evaluation || hasIdentityChange(row)) return [];
  try {
    return readPublicMeasurements([{ rowId: row.rowId, columnId: "score", dataset: evaluation.dataset,
      datasetVersion: evaluation.datasetVersion, sourceUrl: origin.sourceUrl, handEdited: row.score !== origin.score }],
    [row.rowId], ["score"]);
  } catch { return []; }
}

function assemble(input: Pick<RankingPublicationSnapshot,
  "title" | "displayOrder" | "topN" | "includePublicSources" | "citations" | "rows">,
  metric: string, better: "lower" | "higher"): RankingPublicationSnapshot {
  const { title, displayOrder, topN, includePublicSources, rows } = input;
  const ids = rows.map(row => row.id);
  if (!["lower", "higher"].includes(better) || !["manual", "score"].includes(displayOrder) ||
      !rankingLimits.some(n => n === topN) || !rows.length || rows.length > (topN || RANKING_MODEL_LIMIT) ||
      new Set(ids).size !== ids.length) throw new TypeError("单榜发布顺序或名单无效。");
  if (displayOrder === "score" && rows.some((row, i) => i > 0 &&
      compareMetric(rows[i - 1].weightedScore, row.weightedScore, better === "lower" ? "asc" : "desc") > 0)) {
    throw new TypeError("单榜发布顺序与指标方向不一致。");
  }
  const citations = readPublicMeasurements(input.citations, ids, ["score"]);
  if (includePublicSources !== (citations.length > 0) ||
      citations.some((c, i) => i > 0 && ids.indexOf(c.rowId) <= ids.indexOf(citations[i - 1].rowId))) {
    throw new TypeError("单榜出处与发布范围不一致。");
  }
  return { schema: 3, kind: "ranking", title: label(title, 100), mode: "raw", completeOnly: false, displayOrder, topN,
    includePublicSources, columns: [{ id: "score", label: label(metric, 50), unit: null,
      format: "number", better, role: "score", weight: 1, range: null }], rows, citations };
}

export function publishRankingBoard(body: JsonObject, includePublicSources: boolean): RankingPublicationSnapshot {
  if (!object(body.dataset) || "kind" in body || "document" in body) throw new TypeError("不是单榜。");
  const dataset = readDatasetFields(body.dataset);
  const { studioPresentation = defaultPresentation } = readRankingProjectFields(body, dataset);
  const { topN } = studioPresentation;
  const { displayModels } = selectRankingPublication(dataset.models, dataset, "visible", String(topN));
  if (displayModels.some(row => row.participant || row.originalMeasurement?.participant || row.originalIdentity?.participant)) {
    throw new TypeError("现行公开单榜格式不能保留参评配置；请保留可编辑 JSON，不能作为单项发布。");
  }
  const rows = displayModels.map(row => {
    // Service class is not inference effort. Never project identity from a
    // measurement recorded under another endpoint, tier, model or provider.
    const evaluation = hasIdentityChange(row) ? undefined : row.originalMeasurement?.evaluation;
    return publicRow(row.rowId ?? "", row.name, row.provider, row.endpoint, row.serviceTier,
      row.score, evaluation?.modelVersion, evaluation?.reasoningEffort);
  });
  const citations = includePublicSources ? displayModels.flatMap(candidate) : [];
  return assemble({ title: dataset.title, displayOrder: dataset.displayOrder ?? "score",
    topN, includePublicSources: Boolean(citations.length), rows, citations },
  dataset.metric, dataset.sortDirection === "asc" ? "lower" : "higher");
}

export function recomputeRanking(snapshot: RankingPublicationSnapshot): number[] {
  if (snapshot.schema !== 3 || !Array.isArray(snapshot.columns) || snapshot.columns.length !== 1 ||
      !Array.isArray(snapshot.rows) || snapshot.rows.length > RANKING_MODEL_LIMIT) throw new TypeError("单榜快照格式无效。");
  const rows = snapshot.rows.map(row => publicRow(row.id, row.name, row.provider, row.endpoint, row.serviceTier,
    row.values[0], row.modelVersion, row.reasoningEffort));
  const result = assemble({ ...snapshot, rows }, snapshot.columns[0].label, snapshot.columns[0].better);
  if (!sameDocumentValue(result, snapshot)) throw new TypeError("单榜快照复算不一致。");
  return result.rows.map(row => row.weightedScore);
}

export function rankedPublicationRows(snapshot: RankingPublicationSnapshot) {
  const scores = recomputeRanking(snapshot);
  const ranks = competitionRanks(scores.map(score => ({ name: "", provider: "", score, cost: null, publicApi: null })),
    snapshot.columns[0].better === "lower" ? "asc" : "desc");
  return snapshot.rows.map((row, i) => ({ row, position: i + 1, rank: ranks.get(row.weightedScore)! }));
}
