import { rankedPublicationRows } from "./ranking-publication-snapshot";
import { recomputePublication, type PublicationSnapshot, type PublicationRecord } from "./matrix-publication-snapshot";

type PublishedRow = PublicationSnapshot["rows"][number];

export interface MatrixPublicationDiffRow {
  rowId: string;
  kind: "entered" | "exited" | "both";
  before: PublishedRow | null;
  after: PublishedRow | null;
  beforeRank: number | null;
  afterRank: number | null;
  beforePosition: number | null;
  afterPosition: number | null;
  rankDelta: number | null;
  scoreDelta: number | null;
  reason: string | null;
}

export interface MatrixPublicationDiff {
  rows: MatrixPublicationDiffRow[];
  warnings: string[];
  methodChanged: boolean;
  rangesChanged: boolean;
  rosterChanged: boolean;
}

// Display order belongs to the publication, not the comparison. A tie can
// change position without changing competition rank (1, 1, 3). Never round
// before ranking or use the current draft as a tie breaker.
export function rankPublishedRows(snapshot: PublicationSnapshot) {
  if (snapshot.kind === "ranking") return rankedPublicationRows(snapshot);
  let rank = 0;
  const seen = new Set<string>();
  return snapshot.rows.map((row, i, rows) => {
    if (!row.id || seen.has(row.id) || !Number.isFinite(row.weightedScore) ||
        (i > 0 && rows[i - 1].weightedScore < row.weightedScore)) {
      throw new TypeError("发布行标识、分数或顺序无效。");
    }
    seen.add(row.id);
    if (!i || rows[i - 1].weightedScore !== row.weightedScore) rank = i + 1;
    return { row, position: i + 1, rank };
  });
}

function activeColumns(snapshot: PublicationSnapshot) {
  return new Map(snapshot.columns.flatMap((column, i) =>
    column.weight > 0 && column.role === "score" ? [[column.id, { column, i }] as const] : []));
}

// The caller verifies each record's digest and requested revision on read.
// Only these immutable public bodies may contribute to the comparison.
// v1 knows row IDs and display labels, not structured model endpoint or tier.
export function compareMatrixPublications(previous: PublicationRecord, current: PublicationRecord): MatrixPublicationDiff {
  if (!previous.library || previous.library !== current.library || !previous.id || previous.id !== current.id ||
      previous.version === current.version || ![previous.version, current.version].every(v => Number.isSafeInteger(v) && v > 0)) {
    throw new TypeError("请选择同一工作库、同一作品的两个不同发布版本。");
  }
  const a = previous.snapshot;
  const b = current.snapshot;
  if (a.kind !== b.kind) throw new TypeError("不能跨作品类型比较。");
  recomputePublication(a);
  recomputePublication(b);
  function provenance(snapshot: PublicationSnapshot) {
    return new Map(snapshot.citations?.map(c => [c.rowId + ":" + c.columnId,
      JSON.stringify([c.dataset, c.datasetVersion, c.sourceUrl])]));
  }
  const oldSources = provenance(a);
  const newSources = provenance(b);
  const before = new Map(rankPublishedRows(a).map(entry => [entry.row.id, entry]));
  const after = new Map(rankPublishedRows(b).map(entry => [entry.row.id, entry]));
  const oldCols = activeColumns(a);
  const newCols = activeColumns(b);
  let methodChanged = a.mode !== b.mode || a.completeOnly !== b.completeOnly || oldCols.size !== newCols.size;
  let rangesChanged = false;
  const pairs: [number, number][] = [];
  for (const [id, { column: left, i }] of oldCols) {
    const right = newCols.get(id);
    if (!right) {
      methodChanged = true;
      continue;
    }
    const col = right.column;
    if (left.label !== col.label || left.better !== col.better || left.format !== col.format ||
        left.unit !== col.unit || left.weight !== col.weight) methodChanged = true;
    if (left.range?.min !== col.range?.min || left.range?.max !== col.range?.max) rangesChanged = true;
    pairs.push([i, right.i]);
  }
  const exits = [...before.keys()].filter(id => !after.has(id));
  const rosterChanged = exits.length > 0 || before.size !== after.size;
  const warnings: string[] = [];
  if (a.kind === "ranking" && b.kind === "ranking") {
    if (a.displayOrder === "manual" || b.displayOrder === "manual") warnings.push("手动顺序仅控制展示，名次按成绩和方向另算。");
    if (a.topN !== b.topN) warnings.push("发布数量设置有变，名次只按各版已发布名单计算。");
    if (b.columns[0].better === "lower") warnings.push("目标版原值越低越好，分差为目标减基准，不等于名次变化。");
  }
  if (methodChanged) warnings.push("计分指标、单位、方向、权重或计分规则有变，不计算分差。");
  if (rangesChanged) warnings.push("归一化范围有变，原值不变也可能改分，不计算分差。");
  if (rosterChanged) warnings.push("上榜名单有变，未上榜不代表已删除。");
  if (a.title !== b.title) warnings.push("榜单标题有变，未确认口径，不计算分差。");

  function blocked(left: PublishedRow, right: PublishedRow) {
    if (methodChanged) return "计分口径有变";
    if (a.title !== b.title) return "榜单标题有变";
    if (rangesChanged) return pairs.every(([i, j]) => left.values[i] === right.values[j])
      ? "计分原值未变，归一化范围有变" : "归一化范围有变";
    // Coverage must match by stable column, not just by count. Graphic
    // participation is independent of the weighted table's measured inputs.
    if (pairs.some(([i, j]) => (left.values[i] === null) !== (right.values[j] === null))) return "实测指标有变";
    if (pairs.some(([i, j]) => oldSources.get(left.id + ":" + a.columns[i].id) !==
        newSources.get(right.id + ":" + b.columns[j].id))) return "测量出处或数据集版本有变";
    if (!Number.isFinite(right.weightedScore - left.weightedScore)) return "分差超出可表示范围";
    return null;
  }

  const rows = [...after.keys(), ...exits].map((rowId): MatrixPublicationDiffRow => {
    const from = before.get(rowId);
    const to = after.get(rowId);
    // A reused ID carrying a different display identity is inspectable, not
    // evidence of a gain for the same model, service endpoint or tier.
    const differentConfiguration = from && to && (from.row.endpoint !== to.row.endpoint || from.row.serviceTier !== to.row.serviceTier ||
      from.row.modelVersion !== to.row.modelVersion || from.row.reasoningEffort !== to.row.reasoningEffort);
    const relabeled = from && to && (differentConfiguration || from.row.name !== to.row.name || from.row.provider !== to.row.provider);
    const reason = !from ? "本期新增上榜" : !to ? "本期未上榜" :
      differentConfiguration ? "同一行的端点、模型版本或档位有变，未核实为同一配置" :
      relabeled ? "同一行的名称或厂商标识有变，未核实为同一配置" : blocked(from.row, to.row);
    return {
      rowId, kind: !from ? "entered" : !to ? "exited" : "both",
      before: from?.row ?? null, after: to?.row ?? null,
      beforeRank: from?.rank ?? null, afterRank: to?.rank ?? null,
      beforePosition: from?.position ?? null, afterPosition: to?.position ?? null,
      rankDelta: from && to && !relabeled ? from.rank - to.rank : null,
      scoreDelta: from && to && !reason ? to.row.weightedScore - from.row.weightedScore : null,
      reason,
    };
  });
  return { rows, warnings, methodChanged, rangesChanged, rosterChanged };
}
