import { readDocumentJson } from "../document-json";
import type { MatrixDraft } from "../matrix-document";
import { validId } from "../work-library";
import { defaultChartAppearance, readChartDocument, type ChartAppearance } from "./chart-document";
import type { BoxChartSpec, BoxRow } from "./chart-spec";
import { projectProtectedBoxToGallery, type BoxChartMatrixProvenance, type MatrixBoxOrigin } from "./matrix-box-projection";

const protectedBoxType = "wildbench-protected-box";
const numberLoss = "受保护箱线图不能无损保存非有限数或负零。";
type TaggedBoxSpec = Omit<BoxChartSpec, "rows"> & { rows: { targetRowId: string; value: BoxRow }[] };
type PublicBoxDocument = { spec: BoxChartSpec; appearance: ChartAppearance };

/** Opt-in, private recovery data. Never pass this object to a normal gallery export. */
export interface ProtectedBoxDocument {
  type: typeof protectedBoxType;
  version: 1;
  document: { spec: TaggedBoxSpec; appearance: ChartAppearance };
  privateOrigin: BoxChartMatrixProvenance;
}

function fields(input: unknown, required: readonly string[], label: string, optional: readonly string[] = []): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      !required.every(key => Object.hasOwn(input, key)) ||
      Object.keys(input).some(key => !required.includes(key) && !optional.includes(key))) {
    throw new TypeError(label + "缺少字段或含有未知字段。");
  }
  return input as Record<string, unknown>;
}

function stableId(value: unknown, label: string): string {
  if (!validId(value)) throw new TypeError(label + "不是有效的稳定标识。");
  return value;
}

function readRoster(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 100 ||
      Object.keys(value).length !== value.length || Array.from(value, (_, i) => i).some(i => !Object.hasOwn(value, i))) {
    throw new TypeError(label + "须为 1 至 100 条完整记录。");
  }
  return value;
}

// Unlike the legacy display parser, a protected envelope may not drop nested fields.
function sameFields(input: unknown, projected: unknown): boolean {
  if (Object.is(input, projected)) return true;
  if (!input || !projected || typeof input !== "object" || typeof projected !== "object") return false;
  if (Array.isArray(input)) {
    return Array.isArray(projected) && input.length === projected.length && Object.keys(input).length === input.length &&
      projected.every((item, i) => Object.hasOwn(input, i) && sameFields(input[i], item));
  }
  if (Array.isArray(projected)) return false;
  const supplied = Object.entries(input).filter(([, value]) => value !== undefined);
  const out = projected as Record<string, unknown>;
  return supplied.length === Object.values(out).filter(value => value !== undefined).length &&
    supplied.every(([key, value]) => Object.hasOwn(out, key) && sameFields(value, out[key]));
}

function checkAppearanceBindings(appearance: ChartAppearance): void {
  const style = appearance.figureStyle;
  const frame = style?.frame;
  const frames = frame ? [frame, ...Object.values(frame.layouts ?? {})] : [];
  // Native boxes don't use table row/column or per-series identities. Do not
  // carry source-bound IDs through an otherwise public appearance snapshot.
  if (style?.rowColors?.length || style?.series?.length ||
      frames.some(f => f.rankColumns?.length || f.rankOrder?.length || f.rowEmphasis?.length)) {
    throw new TypeError("受保护箱线图不接受绑定到原行、列或系列的外观覆盖。");
  }
}

function encode(input: unknown, space?: number): string {
  return JSON.stringify(input, (_, value: unknown) => {
    if (typeof value === "number" && (!Number.isFinite(value) || Object.is(value, -0))) {
      throw new TypeError(numberLoss);
    }
    return value;
  }, space);
}

function readOrigin(input: unknown, targetIds: ReadonlySet<string>): BoxChartMatrixProvenance {
  const origin = fields(input, ["source", "sourceColumns", "rows"], "私有箱线来源");
  const source = fields(origin.source, ["library", "id", "version"], "私有来源版本");
  if (typeof source.version !== "number" || !Number.isSafeInteger(source.version) || source.version < 1) {
    throw new TypeError("私有箱线来源版本无效。");
  }
  const roles = fields(origin.sourceColumns, ["low", "q1", "median", "q3", "high"], "私有五数列映射");
  const sourceColumns = {
    low: stableId(roles.low, "下须列"), q1: stableId(roles.q1, "P25 列"), median: stableId(roles.median, "P50 列"),
    q3: stableId(roles.q3, "P75 列"), high: stableId(roles.high, "上须列"),
  };
  if (new Set(Object.values(sourceColumns)).size !== 5) throw new TypeError("五数的来源列不能重复。");
  const remaining = new Set(targetIds);
  const sourceIds = new Set<string>();
  const rows = readRoster(origin.rows, "私有箱线来源行").map(value => {
    const row = fields(value, ["targetRowId", "sourceRowId", "group"], "私有箱线来源行", ["sourceObservation", "publicApi"]);
    const targetRowId = stableId(row.targetRowId, "目标行"), sourceRowId = stableId(row.sourceRowId, "来源行");
    if (!remaining.delete(targetRowId) || sourceIds.has(sourceRowId)) {
      throw new TypeError("来源行与目标行须一一对应，不可重复或断开。");
    }
    sourceIds.add(sourceRowId);
    const { group, publicApi, sourceObservation } = row;
    if (typeof group !== "string" || !group.length || group.length > 70 || group !== group.trim() ||
        (publicApi !== undefined && publicApi !== null && typeof publicApi !== "boolean")) {
      throw new TypeError("箱线来源行的原组别或公开 API 标记无效。");
    }
    if (sourceObservation !== undefined && (typeof sourceObservation !== "number" ||
        !Number.isSafeInteger(sourceObservation) || sourceObservation < 1 || sourceObservation > 500)) {
      throw new TypeError("箱线来源记录序号无效。");
    }
    return { targetRowId, sourceRowId, group,
      ...(sourceObservation === undefined ? {} : { sourceObservation }),
      ...(publicApi === undefined ? {} : { publicApi }) };
  });
  if (remaining.size) throw new TypeError("来源行与目标行须一一对应，不能缺少来源行。");
  return { source: { library: stableId(source.library, "来源工作库"), id: stableId(source.id, "来源作品"),
    version: source.version }, sourceColumns, rows };
}

function normalize(input: unknown): { protectedDocument: ProtectedBoxDocument; visual: PublicBoxDocument } {
  const wire = fields(input, ["type", "version", "document", "privateOrigin"], "私有箱线草案");
  if (wire.type !== protectedBoxType || wire.version !== 1) throw new TypeError("需要受保护的私有箱线草案 v1。");
  const content = fields(wire.document, ["spec", "appearance"], "私有箱线内容");
  const { rows, ...header } = fields(content.spec, ["kind", "title", "description", "source", "referenceUrl", "measure", "rows"],
    "原生箱线内容", ["whiskerPercentiles"]);
  if (header.kind !== "box") throw new TypeError("私有箱线草案只接受原生箱线图。");
  const targetIds = new Set<string>();
  const tagged = readRoster(rows, "目标箱线行").map(value => {
    const row = fields(value, ["targetRowId", "value"], "目标箱线行");
    const targetRowId = stableId(row.targetRowId, "目标行");
    if (targetIds.has(targetRowId)) throw new TypeError("目标行稳定标识不能重复。");
    targetIds.add(targetRowId);
    return { targetRowId, value: row.value };
  });
  const spec = { ...header, rows: tagged.map(row => row.value) };
  const visual = readChartDocument(encode({ ...spec, libraryAppearance: content.appearance }));
  if (visual.spec.kind !== "box" || !sameFields(spec, visual.spec) || !sameFields(content.appearance, visual.appearance)) {
    throw new TypeError("箱线图或外观含有无法无损保存的字段。");
  }
  checkAppearanceBindings(visual.appearance);
  const privateOrigin = readOrigin(wire.privateOrigin, targetIds);
  const protectedSpec: TaggedBoxSpec = { ...visual.spec,
    rows: visual.spec.rows.map((value, index) => ({ targetRowId: tagged[index].targetRowId, value })) };
  return {
    protectedDocument: { type: protectedBoxType, version: 1, document: { spec: protectedSpec, appearance: visual.appearance }, privateOrigin },
    visual: { spec: visual.spec, appearance: visual.appearance },
  };
}

/** Only creation assigns tags from an untouched projection, never by re-binding a reopened chart's positions. */
export function createProtectedBoxDocument(draft: MatrixDraft, origin: MatrixBoxOrigin, selectedRowIds: readonly string[],
  appearance: ChartAppearance = defaultChartAppearance): ProtectedBoxDocument {
  const { spec, provenance } = projectProtectedBoxToGallery(draft, origin, selectedRowIds);
  // The ordinary chart projection serializes numbers. Refuse a source value
  // that would become ordinary zero before it reaches the protected encoder.
  const selected = new Set(selectedRowIds);
  if (draft.rowIds?.some((id, i) => selected.has(id) && draft.spec.rows[i].values.some(v => Object.is(v, -0)))) {
    throw new TypeError(numberLoss);
  }
  const rows = spec.rows.map((value, index) => ({ targetRowId: provenance.rows[index].targetRowId, value }));
  return normalize({ type: protectedBoxType, version: 1, document: { spec: { ...spec, rows }, appearance },
    privateOrigin: provenance }).protectedDocument;
}

/** Explicit private input only. The ordinary chart reader intentionally rejects it. */
export function readProtectedBoxDocument(text: string): ProtectedBoxDocument {
  const input = readDocumentJson(text);
  // JSON syntax is already valid here. Check duplicate decoded object keys,
  // even when one spelling uses escapes; JSON.parse alone keeps only the last.
  const levels: Set<string>[] = [];
  for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (match[0] === "{") levels.push(new Set());
    else if (match[0] === "}") levels.pop();
    else if (match[1]) {
      const key: string = JSON.parse(match[0].slice(0, -match[1].length));
      const keys = levels.at(-1);
      if (keys?.has(key)) throw new TypeError("私有箱线草案含有重复字段。");
      keys?.add(key);
    }
  }
  return normalize(input).protectedDocument;
}

/** Explicit private recovery JSON, including the source library, work and revision. */
export function serializeProtectedBoxDocument(document: ProtectedBoxDocument): string {
  return encode(normalize(document).protectedDocument, 2);
}

/** Rendering and ordinary portable output only; not a source-recovery document. */
export function projectPublicBoxDocument(document: ProtectedBoxDocument): PublicBoxDocument {
  const visual = normalize(document).visual;
  // Public visual exports of a protected copy must expose its registered
  // axis unit. The private revision (and its authored appearance) remains
  // byte-compatible; this is a presentation-only projection.
  return visual.spec.measure.unit
    ? { ...visual, appearance: { ...visual.appearance, showRegisteredAxisUnits: true } }
    : visual;
}
