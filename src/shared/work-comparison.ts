import type { JsonObject } from "./document-json";
import { readMatrixFile } from "./matrix-document";
import { readDatasetFields } from "./ranking";
import { hasIdentityChange } from "./score-measurement";
import { object, validateBoard } from "./work-library";

export interface RevisionInfo {
  version: number;
  title: string;
  bodyUpdatedAt: string | null;
  eventAt: string | null;
  completeOnly: boolean | null;
}

export interface RevisionColumn {
  position: number;
  label: string;
  unit: string | null;
  format: string;
  role: string;
  better: "higher" | "lower" | null;
  weight: number | null;
}

export interface RevisionRow {
  position: number;
  name: string;
  provider: string;
  endpoint: string | null;
  serviceTier: string | null;
  modelVersion: string | null;
  reasoningEffort: string | null;
  hidden: boolean;
  measured: number;
  possible: number;
  // Index by this side's column.position - 1, not by the other revision.
  values: (number | null)[];
  participants: boolean[];
}

export interface RevisionPair<T> {
  id: string;
  from: T | null;
  to: T | null;
  changes: string[];
}

interface Scope {
  library: string;
  id: string;
  kind: "ranking" | "matrix";
  head: number;
}

export interface WorkComparison extends Scope {
  from: RevisionInfo;
  to: RevisionInfo;
  columns: RevisionPair<RevisionColumn>[];
  rows: RevisionPair<RevisionRow>[];
}

interface Revision {
  id: string;
  version: number;
  body: Record<string, unknown>;
  eventAt: string | null;
}

interface Projection {
  info: RevisionInfo;
  columns: Map<string, RevisionColumn>;
  rows: Map<string, RevisionRow>;
}

function timestamp(value: unknown) {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
}

function project(scope: Scope, record: Revision): Projection {
  const { id, body, version } = record;
  if (id !== scope.id || body.id !== id || !Number.isSafeInteger(version) || version <= 0 || version > scope.head) {
    throw new TypeError("历史版本与所选作品不符。");
  }
  const times = { version, bodyUpdatedAt: timestamp(body.updatedAt),
    eventAt: version === scope.head ? timestamp(record.eventAt) : null };
  const columns = new Map<string, RevisionColumn>();
  const rows = new Map<string, RevisionRow>();
  if (scope.kind === "ranking") {
    const data = body as JsonObject;
    if ("kind" in body || "document" in body) throw new TypeError("不是单榜。");
    if (!object(data.dataset)) throw new TypeError("单榜缺少数据集。");
    const dataset = readDatasetFields(data.dataset);
    validateBoard(data, id);
    columns.set("score", { position: 1, label: dataset.metric, format: "number", unit: null,
      better: dataset.sortDirection === "asc" ? "lower" : "higher", role: "score", weight: null });
    columns.set("cost", { position: 2, label: dataset.costLabel ?? "副轴", format: "number", unit: null,
      better: null, role: "secondary", weight: null });
    dataset.models.forEach((model, i) => {
      if (!model.rowId || rows.has(model.rowId)) throw new TypeError("单榜缺少唯一行标识。");
      const { name, provider, endpoint, serviceTier } = model;
      // An edited identity does not inherit the original model's version or tier.
      const evaluation = hasIdentityChange(model) ? undefined : model.originalMeasurement?.evaluation;
      rows.set(model.rowId, { position: i + 1, name, provider, endpoint: endpoint ?? null,
        serviceTier: serviceTier ?? null, modelVersion: evaluation?.modelVersion ?? null,
        reasoningEffort: evaluation?.reasoningEffort ?? null, hidden: !!model.hidden,
        measured: 1, possible: 1, values: [model.score, model.cost], participants: [true, true] });
    });
    return { info: { ...times, title: dataset.title, completeOnly: null }, columns, rows };
  }

  if (body.kind !== "matrix" || typeof body.document !== "string") throw new TypeError("不是矩阵。");
  // Do not call normalizeDocument: legacy drafts without IDs must not acquire
  // positional fallbacks for a version-to-version join.
  const { rowIds, columnIds, spec, weights, appearance, completeOnly } = readMatrixFile(body.document);
  if (!rowIds || !columnIds) throw new TypeError("矩阵缺少稳定行列标识。");
  const scored: number[] = [];
  const rosters = spec.measures.map((measure, i) => {
    const role = measure.role ?? "score";
    const weight = role === "score" ? weights[i] : 0;
    if (weight > 0) scored.push(i);
    columns.set(columnIds[i], { position: i + 1, label: measure.label, unit: measure.unit ?? null,
      format: measure.format, role, better: measure.better, weight });
    const roster = appearance.participation[i];
    return roster === undefined ? null : new Set(roster);
  });
  spec.rows.forEach(({ name, provider, hidden, values }, i) => {
    rows.set(rowIds[i], { position: i + 1, name, provider, endpoint: null, serviceTier: null,
      modelVersion: null, reasoningEffort: null, hidden: !!hidden, values,
      measured: scored.filter(j => values[j] !== null).length, possible: scored.length,
      // The visual roster is separate from visibility and weighted coverage.
      participants: rosters.map(roster => roster === null || roster.has(i)) });
  });
  return { info: { ...times, title: spec.title, completeOnly: completeOnly === true }, columns, rows };
}

function pair<T>(before: Map<string, T>, after: Map<string, T>, diff: (a: T, b: T) => string[]): RevisionPair<T>[] {
  return Array.from(new Set([...before.keys(), ...after.keys()]), id => {
    const from = before.get(id) ?? null;
    const to = after.get(id) ?? null;
    return { id, from, to, changes: from === null ? ["新增"] : to === null ? ["移除"] : diff(from, to) };
  });
}

// Project only cells and labels needed by the local preview. Never return
// serialized work documents, artwork, source URLs, or receipt tokens.
export function compareWorkRevisions(scope: Scope, selected: { from: Revision; to: Revision }): WorkComparison {
  const a = project(scope, selected.from);
  const b = selected.from === selected.to ? a : project(scope, selected.to);
  const columns = pair(a.columns, b.columns, (before, after) => {
    const changes = [];
    if (before.position !== after.position) changes.push("顺序");
    if (before.label !== after.label || before.format !== after.format ||
        before.unit !== after.unit || before.role !== after.role) changes.push("口径");
    if (before.better !== after.better) changes.push("方向");
    if (before.weight !== after.weight) changes.push("权重");
    return changes;
  });
  const common = columns.flatMap(({ from, to }) => from && to ? [[from.position - 1, to.position - 1]] : []);
  const rows = pair(a.rows, b.rows, (before, after) => {
    const changes = [];
    if (before.position !== after.position) changes.push("顺序");
    if (before.name !== after.name || before.provider !== after.provider || before.endpoint !== after.endpoint ||
        before.serviceTier !== after.serviceTier || before.modelVersion !== after.modelVersion ||
        before.reasoningEffort !== after.reasoningEffort) changes.push("身份");
    if (before.hidden !== after.hidden) changes.push(after.hidden ? "隐藏" : "显示");
    if (common.some(([i, j]) => before.values[i] !== after.values[j])) changes.push("原值");
    if (common.some(([i, j]) => before.participants[i] !== after.participants[j])) changes.push("图示参评");
    if (before.measured !== after.measured || before.possible !== after.possible) changes.push("覆盖");
    return changes;
  });
  return { library: scope.library, id: scope.id, kind: scope.kind, head: scope.head,
    from: a.info, to: b.info, columns, rows };
}
