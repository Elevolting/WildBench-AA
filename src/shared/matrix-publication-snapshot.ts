import { recomputeRanking, type RankingPublicationSnapshot } from "./ranking-publication-snapshot";
import type { PublicMeasurement } from "./matrix-public-sources";
import type { ChartMeasure } from "./charts/chart-spec";
import { sameDocumentValue } from "./document-json";
import { defaultMatrixAppearance, readMatrixFile, serializeMatrixDraft, type MatrixDraft } from "./matrix-document";
import { defaultMatrixPresentation } from "./matrix-presentation";
import { matrixPublication } from "./matrix-scoring";

interface PublishedColumn {
  id: string;
  label: string;
  unit: string | null;
  format: ChartMeasure["format"];
  better: ChartMeasure["better"];
  role: NonNullable<ChartMeasure["role"]>;
  weight: number;
  range: { min: number; max: number } | null;
}

interface PublishedRow {
  id: string;
  name: string;
  provider: string;
  endpoint?: string;
  serviceTier?: string;
  modelVersion?: string;
  reasoningEffort?: string;
  values: (number | null)[];
  participants: boolean[];
  measured: number;
  possible: number;
  weightedScore: number;
}

// Public data is an allowlist, never a work document minus a few blacklisted keys.
// This schema pins the weighted-bar algorithm, the original units and tie order.
export interface MatrixPublicationSnapshot {
  schema: 1 | 2;
  citations?: PublicMeasurement[];
  kind: "matrix";
  title: string;
  mode: "normalized" | "raw";
  completeOnly: boolean;
  columns: PublishedColumn[];
  rows: PublishedRow[];
}

export interface PublicationIndex {
  library: string;
  id: string;
  versions: number[];
}

export function publishedIdentity(row: PublishedRow) {
  return [row.name, row.provider, row.endpoint, row.serviceTier,
    row.modelVersion && "模型版本 " + row.modelVersion, row.reasoningEffort && "推理 " + row.reasoningEffort].filter(Boolean).join(" · ");
}

export type PublicationSnapshot = MatrixPublicationSnapshot | RankingPublicationSnapshot;

export interface PublicationRecord {
  library: string;
  id: string;
  version: number;
  digest: string;
  publishedAt: string;
  snapshot: PublicationSnapshot;
}

function project(draft: MatrixDraft): MatrixPublicationSnapshot {
  if (draft.gainOrigin) throw new TypeError("现有公开矩阵不发布本地增益测量声明或私有来源映射。");
  if (draft.fixedSideOrigin) throw new TypeError("当前公开矩阵格式不能保留固定侧定义；请在原工作库查看本地副本，不会发布私有来源。");
  if (draft.boxTransfer) throw new TypeError("发布快照无法保留箱线原指标与尾须口径，请改用完整可编辑矩阵 JSON。");
  const { rowIds, columnIds, spec, appearance } = draft;
  if (!rowIds || !columnIds) throw new TypeError("不能为缺少稳定行列标识的旧稿生成发布快照。");
  const { publishedRows, visibleIndices, effectiveWeights, isNormalizedWeighted, completeOnly } =
    matrixPublication(draft, defaultMatrixPresentation("weighted-bar"), "historical");
  if (!publishedRows.length) throw new TypeError("没有可发布的计分行。");
  const rosters = spec.measures.map((_, j) => {
    const roster = appearance.participation[j];
    return roster === undefined ? null : new Set(roster);
  });
  const rows = publishedRows.map(({ originalIndex, row, measured, possible, weightedScore }) => {
    if (weightedScore === null || !Number.isFinite(weightedScore)) throw new TypeError("发布分数无效。");
    // originalIndex refers to visible rows, not to the source table or the final rank.
    const index = visibleIndices[originalIndex];
    if (spec.rows[index].participant) throw new TypeError("现行公开矩阵格式不能保留参评配置；请保留可编辑 JSON，不能作为单项发布。");
    return { id: rowIds[index], name: row.name, provider: row.provider, values: [...row.values],
      participants: rosters.map(roster => roster === null || roster.has(index)), measured, possible, weightedScore };
  });
  const columns = spec.measures.map(({ label, unit, format, better, role }, j) => {
    const weight = effectiveWeights[j];
    // In weighted-bar, all rows that can contribute a value to a scoring
    // range are published; incomplete rows under completeOnly are excluded.
    const domain = isNormalizedWeighted && weight > 0
      ? rows.flatMap(row => row.values[j] === null ? [] : [row.values[j]]) : [];
    const range = domain.length ? { min: Math.min(...domain), max: Math.max(...domain) } : null;
    return { id: columnIds[j], label, unit: unit ?? null, format, better, role: role ?? "score", weight, range };
  });
  // Walk the final roster, not the draft or the input citation list. This
  // also rejects foreign, unmeasured or reordered citations during replay.
  const byCell = new Map(draft.publicMeasurements?.map(c => [c.rowId + ":" + c.columnId, c]));
  const citations: PublicMeasurement[] = [];
  if (byCell.size) for (const row of rows) columns.forEach(({ id, role, weight }, j) => {
    if (role !== "score" || weight <= 0 || row.values[j] === null) return;
    const source = byCell.get(row.id + ":" + id);
    if (source) citations.push(source);
  });
  return { schema: citations.length ? 2 : 1, kind: "matrix", title: spec.title, mode: isNormalizedWeighted ? "normalized" : "raw",
    completeOnly, columns, rows, ...(citations.length ? { citations } : {}) };
}

export function publishMatrixDocument(document: string) {
  const draft = readMatrixFile(document);
  if (draft.spec.kind === "baseline" || draft.spec.kind === "cumulative") {
    throw new TypeError("综合发布快照不保留原参考线或累计分布口径，请改用可编辑 JSON 或原值导出。");
  }
  return project(draft);
}

/** Verify an already frozen body against its immutable source using the old
 * score-table projection. Never use this to preview or create a publication. */
export function frozenMatrixMatchesSource(document: string, frozenWire: unknown): boolean {
  if (typeof frozenWire !== "string") return false;
  const draft = readMatrixFile(document);
  const candidate = draft.spec.kind === "baseline" || draft.spec.kind === "cumulative"
    ? project({ ...draft, spec: { ...draft.spec, kind: "matrix" } }) : project(draft);
  return JSON.stringify(candidate) === frozenWire;
}

// Rebuild solely from the frozen roster. The live work, even its title, must
// never influence playback. Re-projecting also rejects unknown/private fields,
// changed ranges, duplicate IDs, missing coverage, wrong scores or a bad order.
export function recomputePublication(snapshot: PublicationSnapshot): number[] {
  if (snapshot.kind === "ranking") return recomputeRanking(snapshot);
  const { title, columns, rows, completeOnly } = snapshot;
  if ((snapshot.schema !== 1 && snapshot.schema !== 2) || snapshot.kind !== "matrix" || !Array.isArray(columns) || !columns.length ||
      columns.length > 64 || !Array.isArray(rows) || !rows.length || rows.length > 200) {
    throw new TypeError("发布快照格式无效。");
  }
  const participation = Object.fromEntries(columns.map((_, j) =>
    [j, rows.flatMap((row, i) => row.participants[j] ? [i] : [])]));
  const draft: MatrixDraft = {
    presetId: "publication-v1", sortByWeighted: true, completeOnly,
    rowIds: rows.map(row => row.id), columnIds: columns.map(column => column.id),
    weights: columns.map(column => column.weight),
    ...(snapshot.schema === 2 ? { publicMeasurements: snapshot.citations } : {}),
    appearance: { ...defaultMatrixAppearance, participation },
    spec: { kind: "matrix", title, source: "发布快照", description: "复算", referenceUrl: "#",
      measures: columns.map(({ label, unit, format, better, role }) => ({
        label, ...(unit !== null ? { unit } : {}), format, better, role, scale: "linear", reversed: false,
      })),
      rows: rows.map(({ name, provider, values }) => ({ name, provider, values, group: "发布" })) },
  };
  const result = publishMatrixDocument(serializeMatrixDraft(draft));
  if (!sameDocumentValue(result, snapshot)) throw new TypeError("发布快照复算不一致。");
  return result.rows.map(row => row.weightedScore);
}
