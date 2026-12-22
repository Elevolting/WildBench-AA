import { readDocumentJson, sameDocumentValue } from "../document-json";
import { defaultMatrixAppearance, prepareMatrixWrite, readMatrixFile, serializeMatrixFile, type MatrixDraft } from "../matrix-document";
import { requireIntervalProjection } from "../matrix-interval-transfer";
import { defaultMatrixPresentation } from "../matrix-presentation";
import { validId } from "../work-library";
import { defaultChartAppearance, readChartDocument } from "./chart-document";
import { readChartSpec, type MetricChartSpec } from "./chart-spec";

type NativeCorrelation = MetricChartSpec & { kind: "rank-correlation" };
export type RankCorrelationSourceHead = { library: string; id: string; version: number; raw: string };

export interface RankCorrelationCopyPlan {
  draft: MatrixDraft;
  /** Separate initial copy proof. Do not append this field to a v1 Matrix file:
   * ordinary readers intentionally have no persistent provenance slot. */
  source: Omit<RankCorrelationSourceHead, "raw"> & { rawSha256: string; selectedIndices: number[] };
  rowBindings: { rowId: string; sourceIndex: number }[];
  columnBindings: { columnId: string; sourceIndex: number }[];
}

function plainJson(input: unknown): string {
  return JSON.stringify(input, (_, value: unknown) => {
    if (typeof value === "number" && (!Number.isFinite(value) || Object.is(value, -0))) {
      throw new TypeError("不能把非有限数字或负零静默转换成原值。");
    }
    return value;
  });
}

function rejectDuplicateFields(raw: string) {
  const levels: Set<string>[] = [];
  for (const part of raw.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (part[0] === "{") levels.push(new Set());
    else if (part[0] === "}") levels.pop();
    else if (part[1]) {
      const key: string = JSON.parse(part[0].slice(0, -part[1].length));
      const seen = levels.at(-1);
      if (seen?.has(key)) throw new TypeError("秩相关原图含重复字段。");
      seen?.add(key);
    }
  }
}

function original(raw: string): NativeCorrelation {
  const input = readDocumentJson(raw);
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("秩相关原图格式无效。");
  rejectDuplicateFields(raw);
  const { spec, appearance } = readChartDocument(raw);
  if (spec.kind !== "rank-correlation" || spec.measures.length < 2 || spec.measures.length > 8) {
    throw new TypeError("秩相关复制需要 2 至 8 列原始指标。");
  }
  const { libraryAppearance, ...authored } = input;
  requireIntervalProjection(authored, spec, "秩相关原图");
  plainJson(authored);
  if (libraryAppearance !== undefined) requireIntervalProjection(libraryAppearance, appearance, "秩相关原图外观");
  if (!sameDocumentValue(appearance, defaultChartAppearance)) {
    throw new TypeError("秩相关原图的作者外观不能无损复制到普通矩阵，未生成副本。");
  }
  return { ...spec, kind: "rank-correlation" };
}

function exactUtf8(raw: string) {
  const bytes = new TextEncoder().encode(raw);
  if (new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) !== raw) {
    throw new TypeError("秩相关原文件含不能逐字保存的 UTF-8 字符。");
  }
  return bytes;
}

async function sha(input: Uint8Array<ArrayBuffer>) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", input)),
    byte => byte.toString(16).padStart(2, "0")).join("");
}

function define(head: RankCorrelationSourceHead, indices: readonly number[]) {
  const { library, id, version, raw } = head;
  if (!validId(library) || !validId(id) || !Number.isSafeInteger(version) || version < 1 || typeof raw !== "string") {
    throw new TypeError("原始秩相关图须来自已核对的库内作品和版本。");
  }
  const spec = original(raw);
  const visible = (spec.selection ?? spec.rows.map((_, i) => i)).filter(i => !spec.rows[i].hidden);
  if (!Array.isArray(indices) || !indices.length || indices.length > 200) throw new TypeError("请明确选择可见原记录。");
  const requested = new Set(Array.from(indices));
  const selectedIndices = visible.filter(i => requested.has(i));
  if (requested.size !== indices.length || selectedIndices.length !== requested.size ||
      Array.from(indices).some(i => !Number.isSafeInteger(i) || Object.is(i, -0))) {
    throw new TypeError("原观测重复、不可见或不在同一原图。");
  }
  return { spec, source: { library, id, version, selectedIndices }, raw };
}

const digestPattern = /^[a-f0-9]{64}$/;
function key(source: RankCorrelationCopyPlan["source"]) {
  return plainJson(["rank-correlation-raw-copy-v1", source.library, source.id, source.version, source.rawSha256, source.selectedIndices]);
}

function finish(input: ReturnType<typeof define>, source: RankCorrelationCopyPlan["source"], namespace: string): RankCorrelationCopyPlan {
  if (!digestPattern.test(source.rawSha256) || !digestPattern.test(namespace)) throw new TypeError("原图或所选原值缺少精确摘要。");
  const { selection: _oldSelection, ...spec } = input.spec;
  void _oldSelection;
  const rowBindings = source.selectedIndices.map(sourceIndex => ({
    sourceIndex, rowId: "row-rank-correlation-" + namespace + "-" + sourceIndex,
  }));
  const columnBindings = spec.measures.map((_, sourceIndex) => ({
    sourceIndex, columnId: "column-rank-correlation-" + namespace + "-" + sourceIndex,
  }));
  const draft: MatrixDraft = {
    spec: { ...spec, rows: source.selectedIndices.map(i => spec.rows[i]) }, presetId: "custom-saved",
    rowIds: rowBindings.map(row => row.rowId), columnIds: columnBindings.map(column => column.columnId),
    appearance: defaultMatrixAppearance, weights: spec.measures.map(() => 0), sortByWeighted: false, completeOnly: false,
    presentation: { ...defaultMatrixPresentation("table"), showAverage: false, footerMode: "show" },
    artwork: { logos: [], entries: [] },
  };
  prepareMatrixWrite(draft);
  const cold = readMatrixFile(serializeMatrixFile(draft));
  if (!sameDocumentValue(draft, cold)) throw new TypeError("现稿无法无损冷读秩相关原值或原轴。");
  return { draft: cold, source, rowBindings, columnBindings };
}

/** Initial-copy plan only. No application, WorkStore or ordinary handoff is
 * connected. The existing v1 codec preserves the raw native kind and controls. */
export async function makeRankCorrelationMatrixCopy(head: RankCorrelationSourceHead,
  indices: readonly number[]): Promise<RankCorrelationCopyPlan> {
  const proposed = define(head, indices);
  const source = { ...proposed.source, rawSha256: await sha(exactUtf8(proposed.raw)) };
  return finish(proposed, source, await sha(exactUtf8(key(source))));
}

/** A future write gate must supply the actual same-library active file from
 * its own transaction. Unknown/staged v1 fields are not an authority. */
export function verifyNewRankCorrelationMatrixCopySync(candidate: RankCorrelationCopyPlan, actual: RankCorrelationSourceHead,
  hash: (bytes: Uint8Array) => string): void {
  const proposed = define(actual, candidate.source.selectedIndices);
  const source = { ...proposed.source, rawSha256: hash(exactUtf8(proposed.raw)) };
  if (!sameDocumentValue(source, candidate.source)) throw new TypeError("秩相关原库、版本、选取或 UTF-8 字节已变化。");
  const expected = finish(proposed, source, hash(exactUtf8(key(source))));
  plainJson(candidate); // A signed -0 must not compare equal to a saved 0.
  if (!sameDocumentValue(expected, candidate)) throw new TypeError("初始原样本、角色或同名稳定行列与原图不一致。");
}

function native(draft: MatrixDraft): NativeCorrelation {
  if (draft.spec.kind !== "rank-correlation" || draft.spec.measures.length < 2 || draft.spec.measures.length > 8 ||
      draft.boxTransfer || draft.intervalTransfer || draft.publicMeasurements) {
    throw new TypeError("仅支持保留 2 至 8 原值列及秩相关图型的独立原生投影；不能遗漏逐格出处。");
  }
  const spec = readChartSpec(plainJson(draft.spec));
  if (spec.kind !== "rank-correlation" || !sameDocumentValue(draft.spec, spec)) {
    throw new TypeError("现稿含不能在秩相关原图公开投影保留的数据。");
  }
  return { ...spec, kind: "rank-correlation" };
}

/** Public visual raw spec only. No rank values, column/row IDs or source proof. */
export function projectRankCorrelationMatrixToGallery(draft: MatrixDraft): NativeCorrelation {
  return native(draft);
}

/** A transient per-pair sample list for the existing Spearman/average-rank
 * calculation. Each pair uses only its own jointly observed rows; no
 * placeholder, imputation, weight, raw-unit conversion, or rank is saved. */
export function rankCorrelationMatrixPairs(draft: MatrixDraft) {
  const spec = native(draft);
  const { rowIds, columnIds } = draft;
  if (!rowIds || rowIds.length !== spec.rows.length || !columnIds || columnIds.length !== spec.measures.length ||
      ![...rowIds, ...columnIds].every(validId) || new Set([...rowIds, ...columnIds]).size !== rowIds.length + columnIds.length) {
    throw new TypeError("秩相关派生视图缺少可核对的原行列身份。");
  }
  const visible = (spec.selection ?? spec.rows.map((_, i) => i)).filter(i => !spec.rows[i].hidden);
  const oriented = (value: number, better: "lower" | "higher") => value !== 0 && better === "lower" ? -value : value;
  return spec.measures.flatMap((first, left) => spec.measures.slice(left + 1).map((second, offset) => {
    const right = left + 1 + offset;
    const observations = visible.flatMap(i => {
      const a = spec.rows[i].values[left], b = spec.rows[i].values[right];
      return a === null || b === null ? [] : [{ rowId: rowIds[i], left: oriented(a, first.better), right: oriented(b, second.better) }];
    });
    return { leftId: columnIds[left], rightId: columnIds[right], visibleCount: visible.length, commonCount: observations.length, observations };
  }));
}
