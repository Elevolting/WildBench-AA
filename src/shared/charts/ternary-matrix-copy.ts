import { readDocumentJson, sameDocumentValue } from "../document-json";
import { defaultMatrixAppearance, prepareMatrixWrite, readMatrixFile, serializeMatrixFile, type MatrixDraft } from "../matrix-document";
import { requireIntervalProjection } from "../matrix-interval-transfer";
import { defaultMatrixPresentation } from "../matrix-presentation";
import { validId } from "../work-library";
import { defaultChartAppearance, readChartDocument } from "./chart-document";
import { readChartSpec, type MetricChartSpec } from "./chart-spec";

type Triple<T> = [T, T, T];
type NativeTernary = MetricChartSpec & { kind: "ternary" };
type SourceHead = { library: string; id: string; version: number; raw: string };
type SourceProof = Omit<SourceHead, "raw"> & { rawSha256: string; originalIndices: number[] };

export interface TernaryMatrixCopyPlan {
  draft: MatrixDraft;
  /** Initial authority proof travels separately; Matrix v1 does not preserve
   * unknown root fields. Do not pass only `draft` as proof of provenance. */
  source: SourceProof;
  originalRows: { sourceIndex: number; rowId: string }[];
  originalColumns: Triple<string>;
}

function safeJson(value: unknown): string {
  return JSON.stringify(value, (_, n: unknown) => {
    if (typeof n === "number" && (!Number.isFinite(n) || Object.is(n, -0))) {
      throw new TypeError("原组成量无法无损保留负零或非有限数。");
    }
    return n;
  });
}

function rawSource(text: string): NativeTernary {
  const raw = readDocumentJson(text);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new TypeError("原三元构成作品格式无效。");
  const fields: Set<string>[] = [];
  for (const token of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (token[0] === "{") fields.push(new Set());
    else if (token[0] === "}") fields.pop();
    else if (token[1]) {
      const canonical: string = JSON.parse(token[0].slice(0, -token[1].length));
      const current = fields.at(-1);
      if (current?.has(canonical)) throw new TypeError("原三元构成图含重复字段。");
      current?.add(canonical);
    }
  }
  const { spec, appearance } = readChartDocument(text);
  if (spec.kind !== "ternary") throw new TypeError("需要原生三元构成的三个原始组成项。");
  const { libraryAppearance, ...data } = raw;
  safeJson(data);
  requireIntervalProjection(data, spec, "三元构成原图");
  if (libraryAppearance !== undefined) requireIntervalProjection(libraryAppearance, appearance, "三元构成原图外观");
  if (!sameDocumentValue(appearance, defaultChartAppearance)) {
    throw new TypeError("三元构成的作者外观不能无损复制到普通矩阵；未生成副本。");
  }
  return { ...spec, kind: "ternary" };
}

function utf8(text: string) {
  const bytes = new TextEncoder().encode(text);
  if (new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) !== text) {
    throw new TypeError("原组成文件含无法按 UTF-8 原样保存的字符。");
  }
  return bytes;
}

async function sha(bytes: Uint8Array<ArrayBuffer>) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, n => n.toString(16).padStart(2, "0")).join("");
}

function originalRows(spec: NativeTernary): number[] {
  const roster = new Set(spec.selection ?? spec.rows.map((_, i) => i));
  // The native ternary renderer uses selection membership, not selection-array
  // order. Coincident data remain separate rows in original source order.
  return spec.rows.flatMap((row, i) => !row.hidden && roster.has(i) ? [i] : []);
}

function plan(head: SourceHead, selected: readonly number[]) {
  const { library, id, version, raw } = head;
  if (!validId(library) || !validId(id) || !Number.isSafeInteger(version) || version < 1 || typeof raw !== "string") {
    throw new TypeError("三元构成复制须来自已核对工作库、作品和版本。");
  }
  const spec = rawSource(raw);
  if (!Array.isArray(selected) || !selected.length || selected.length > 200 ||
      Array.from(selected).some(i => !Number.isSafeInteger(i) || Object.is(i, -0))) throw new TypeError("请选择有效的原组成观测。");
  const requested = new Set(selected);
  const originalIndices = originalRows(spec).filter(i => requested.has(i));
  if (originalIndices.length !== selected.length) throw new TypeError("原组成观测重复、隐藏或不在已选原图中。");
  return { spec, source: { library, id, version, originalIndices }, raw };
}

const digestPattern = /^[a-f0-9]{64}$/;
function key(proof: SourceProof) {
  return safeJson(["ternary-original-matrix-v1", proof.library, proof.id, proof.version, proof.rawSha256, proof.originalIndices]);
}

function finish(proposed: ReturnType<typeof plan>, source: SourceProof, namespace: string): TernaryMatrixCopyPlan {
  if (!digestPattern.test(source.rawSha256) || !digestPattern.test(namespace)) throw new TypeError("无法核对原三元组成文件摘要。");
  const { selection: _sourceFilter, ...spec } = proposed.spec;
  void _sourceFilter;
  const originalColumns: Triple<string> = ["a", "b", "c"].map(k => "ternary-col-" + namespace + "-" + k) as Triple<string>;
  const rows = source.originalIndices.map(i => ({ sourceIndex: i, rowId: "ternary-row-" + namespace + "-" + i }));
  const draft: MatrixDraft = {
    spec: { ...spec, rows: rows.map(({ sourceIndex }) => spec.rows[sourceIndex]) },
    rowIds: rows.map(row => row.rowId), columnIds: [...originalColumns],
    weights: [0, 0, 0], sortByWeighted: false, completeOnly: false, presetId: "custom-saved", appearance: defaultMatrixAppearance,
    presentation: { ...defaultMatrixPresentation("table"), showAverage: false, footerMode: "show" },
    artwork: { logos: [], entries: [] },
  };
  prepareMatrixWrite(draft);
  const cold = readMatrixFile(serializeMatrixFile(draft));
  if (!sameDocumentValue(cold, draft)) throw new TypeError("现有矩阵格式不能保留全部原组成、单位或身份。");
  return { draft: cold, source, originalRows: rows, originalColumns };
}

/** Originals only. This candidate does not add an ordinary UI or write path. */
export async function makeTernaryMatrixCopy(head: SourceHead, selected: readonly number[]): Promise<TernaryMatrixCopyPlan> {
  const proposed = plan(head, selected);
  const source = { ...proposed.source, rawSha256: await sha(utf8(proposed.raw)) };
  return finish(proposed, source, await sha(utf8(key(source))));
}

/** The future caller must use its exact active joined record inside the save
 * transaction; cold Matrix v1 alone is not an authority for the source. */
export function verifyNewTernaryMatrixCopySync(candidate: TernaryMatrixCopyPlan, head: SourceHead,
  hash: (bytes: Uint8Array) => string): void {
  const proposed = plan(head, candidate.source.originalIndices);
  const source = { ...proposed.source, rawSha256: hash(utf8(proposed.raw)) };
  if (!sameDocumentValue(candidate.source, source)) throw new TypeError("库、原三元图、活动版本或原字节不一致。");
  const expected = finish(proposed, source, hash(utf8(key(source))));
  safeJson(candidate);
  if (!sameDocumentValue(candidate, expected)) throw new TypeError("原始三个组成、行列绑定或原始观测被换成其他数据。");
}

/** The cold public spec is native raw composition. Display percentages and
 * internal proof/IDs are not part of this file, including when original input
 * itself used an explicitly registered percent format. */
export function projectTernaryMatrixToGallery(draft: MatrixDraft): NativeTernary {
  if (draft.spec.kind !== "ternary" || draft.spec.measures.length !== 3 ||
      draft.publicMeasurements || draft.intervalTransfer || draft.boxTransfer) {
    throw new TypeError("三元投影须有原图类型和恰好三个组成，不能遗漏逐格出处。");
  }
  const spec = readChartSpec(safeJson(draft.spec));
  if (spec.kind !== "ternary" || !sameDocumentValue(draft.spec, spec)) {
    throw new TypeError("普通原生三元图不能无损保留当前数据或单位。");
  }
  return { ...spec, kind: "ternary" };
}

type Composition =
  | { status: "missing"; raw: Triple<number | null> }
  | { status: "zero-total"; raw: Triple<number>; total: 0 }
  | { status: "plottable"; raw: Triple<number>; total: number; shares: Triple<number>; belowNumericResolution: Triple<boolean> };

/** Only for a plot. Positive originals that divide below the platform's
 * resolution are distinguishable from actual zero even in this derived view. */
export function classifyTernaryMatrixRows(draft: MatrixDraft): ({ rowId: string } & Composition)[] {
  const spec = projectTernaryMatrixToGallery(draft);
  const { rowIds, columnIds } = draft;
  if (!rowIds || rowIds.length !== spec.rows.length || !columnIds || columnIds.length !== 3 ||
      ![...rowIds, ...columnIds].every(validId) || new Set([...rowIds, ...columnIds]).size !== rowIds.length + columnIds.length) {
    throw new TypeError("原组成行及三个列角色须保留稳定身份。");
  }
  return originalRows(spec).map(index => {
    const values = spec.rows[index].values;
    const [a, b, c] = values;
    const rowId = rowIds[index];
    if (a === null || b === null || c === null) return { rowId, status: "missing", raw: [a, b, c] };
    const raw: Triple<number> = [a, b, c];
    const total = a + b + c;
    if (total === 0) return { rowId, status: "zero-total", raw, total: 0 };
    const shares: Triple<number> = [a / total, b / total, c / total];
    return { rowId, status: "plottable", raw, total, shares, belowNumericResolution: [
      a > 0 && shares[0] === 0, b > 0 && shares[1] === 0, c > 0 && shares[2] === 0,
    ] };
  });
}
