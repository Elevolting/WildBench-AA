import { readDocumentJson, sameDocumentValue } from "../document-json";
import type { MatrixDraft } from "../matrix-document";
import { requireIntervalProjection } from "../matrix-interval-transfer";
import { validId } from "../work-library";
import { defaultChartAppearance, readChartDocument, type ChartAppearance } from "./chart-document";
import type { IntervalChartSpec, IntervalRow } from "./chart-spec";
import { projectProtectedIntervalToGallery, type MatrixIntervalOrigin, type NativeIntervalProvenance } from "./matrix-interval-projection";

const format = "wildbench-protected-interval";
const roles = ["low", "value", "high", "samples"] as const;
type TaggedIntervalRow = { targetRowId: string; value: Omit<IntervalRow, "rankRange"> };
type ProtectedIntervalSpec = Omit<IntervalChartSpec, "rows"> & { rows: TaggedIntervalRow[] };
type PublicIntervalDocument = { spec: IntervalChartSpec; appearance: ChartAppearance };

/** Private recovery only. Original ranks live once, in the bindings keyed by targetRowId. */
export interface ProtectedIntervalDocument {
  type: typeof format;
  version: 1;
  document: { spec: ProtectedIntervalSpec; appearance: ChartAppearance };
  privateOrigin: NativeIntervalProvenance;
}

function fields(input: unknown, required: readonly string[], label: string, optional: readonly string[] = []): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) || !required.every(key => Object.hasOwn(input, key)) ||
      Object.keys(input).some(key => !required.includes(key) && !optional.includes(key))) {
    throw new TypeError(label + "缺少字段或含有未知字段。");
  }
  return input as Record<string, unknown>;
}

function id(value: unknown, field: string): string {
  if (!validId(value)) throw new TypeError(field + "不是有效的稳定标识。");
  return value;
}

function roster(input: unknown, label: string): unknown[] {
  if (!Array.isArray(input) || !input.length || input.length > 100 || Object.keys(input).length !== input.length ||
      Array.from(input, (_, i) => i).some(i => !Object.hasOwn(input, i))) throw new TypeError(label + "须为 1 至 100 条完整记录。");
  return input;
}

function publicAppearance(appearance: ChartAppearance): void {
  const style = appearance.figureStyle, frame = style?.frame;
  const layouts = frame ? [frame, ...Object.values(frame.layouts ?? {})] : [];
  if (style?.rowColors?.length || style?.series?.length ||
      layouts.some(layout => layout.rankColumns?.length || layout.rankOrder?.length || layout.rowEmphasis?.length)) {
    throw new TypeError("受保护区间不接受绑定到原行、列或系列的外观覆盖。");
  }
}

function json(input: unknown, spacing?: number): string {
  return JSON.stringify(input, (_, value: unknown) => {
    if (typeof value === "number" && (!Number.isFinite(value) || Object.is(value, -0))) {
      throw new TypeError("受保护区间不能无损保存非有限数或负零。");
    }
    return value;
  }, spacing);
}

function readOrigin(input: unknown, targets: ReadonlySet<string>): NativeIntervalProvenance {
  const data = fields(input, ["source", "sourceColumns", "rows"], "私有区间来源");
  const source = fields(data.source, ["library", "id", "version"], "私有来源版本");
  if (typeof source.version !== "number" || !Number.isSafeInteger(source.version) || source.version < 1) {
    throw new TypeError("私有区间来源版本无效。");
  }
  const columns = fields(data.sourceColumns, roles, "原始区间列映射");
  const sourceColumns = { low: id(columns.low, "下界列"), value: id(columns.value, "主值列"),
    high: id(columns.high, "上界列"), samples: id(columns.samples, "样本列") };
  if (new Set(Object.values(sourceColumns)).size !== roles.length) throw new TypeError("原始区间来源列不能重复。");
  const remaining = new Set(targets), sourceIds = new Set<string>();
  const rows = roster(data.rows, "私有区间来源行").map(value => {
    const row = fields(value, ["targetRowId", "sourceRowId", "originalRankRange", "group"], "私有区间来源行",
      ["sourceObservation", "publicApi"]);
    const targetRowId = id(row.targetRowId, "目标行"), sourceRowId = id(row.sourceRowId, "来源行");
    if (!remaining.delete(targetRowId) || sourceIds.has(sourceRowId)) throw new TypeError("来源行与目标行须一一对应，不能重复或断开。");
    sourceIds.add(sourceRowId);
    const { originalRankRange, group, sourceObservation, publicApi } = row;
    if (typeof originalRankRange !== "string" || !originalRankRange || originalRankRange.length > 32 ||
        originalRankRange !== originalRankRange.trim()) throw new TypeError("缺少有效的原名次区间。");
    if (typeof group !== "string" || !group.length || group.length > 70 || group !== group.trim() ||
        (publicApi !== undefined && publicApi !== null && typeof publicApi !== "boolean")) {
      throw new TypeError("区间来源行的原组别或公开 API 标记无效。");
    }
    if (sourceObservation !== undefined && (typeof sourceObservation !== "number" ||
        !Number.isSafeInteger(sourceObservation) || sourceObservation < 1 || sourceObservation > 500)) {
      throw new TypeError("区间来源记录序号无效。");
    }
    return { targetRowId, sourceRowId, originalRankRange, group,
      ...(sourceObservation === undefined ? {} : { sourceObservation }), ...(publicApi === undefined ? {} : { publicApi }) };
  });
  if (remaining.size) throw new TypeError("来源行与目标行须一一对应，不能缺少来源行。");
  return { source: { library: id(source.library, "来源工作库"), id: id(source.id, "来源作品"), version: source.version }, sourceColumns, rows };
}

function normalize(input: unknown): { protectedDocument: ProtectedIntervalDocument; visual: PublicIntervalDocument } {
  const wire = fields(input, ["type", "version", "document", "privateOrigin"], "私有区间草案");
  if (wire.type !== format || wire.version !== 1) throw new TypeError("需要受保护的私有区间草案 v1。");
  const content = fields(wire.document, ["spec", "appearance"], "私有区间内容");
  const { rows, ...header } = fields(content.spec, ["kind", "title", "description", "source", "referenceUrl", "measure", "rows"],
    "原生区间内容");
  if (header.kind !== "interval") throw new TypeError("私有区间草案只接受原生区间图。");
  const targets = new Set<string>();
  const tagged = roster(rows, "目标区间行").map(item => {
    const row = fields(item, ["targetRowId", "value"], "目标区间行");
    const targetRowId = id(row.targetRowId, "目标行");
    if (targets.has(targetRowId)) throw new TypeError("目标行稳定标识不能重复。");
    targets.add(targetRowId);
    const value = fields(row.value, ["name", "provider", "low", "value", "high", "samples"], "区间原值");
    return { targetRowId, value };
  });
  const privateOrigin = readOrigin(wire.privateOrigin, targets);
  const ranks = new Map(privateOrigin.rows.map(row => [row.targetRowId, row.originalRankRange]));
  const source = { ...header, rows: tagged.map(row => ({ ...row.value, rankRange: ranks.get(row.targetRowId)! })) };
  const { spec, appearance } = readChartDocument(json({ ...source, libraryAppearance: content.appearance }));
  if (spec.kind !== "interval" || spec.measure.format === "date") throw new TypeError("受保护区间须为数值轴。");
  requireIntervalProjection(source, spec, "区间图");
  requireIntervalProjection(content.appearance, appearance, "外观");
  publicAppearance(appearance);
  const protectedSpec: ProtectedIntervalSpec = {
    ...spec, rows: spec.rows.map(({ rankRange: _rank, ...value }, i) => {
      void _rank;
      return { targetRowId: tagged[i].targetRowId, value };
    }),
  };
  return { protectedDocument: { type: format, version: 1, document: { spec: protectedSpec, appearance }, privateOrigin },
    visual: { spec, appearance } };
}

/** Once assigned from an untouched projection, target IDs move with each row value. */
export function createProtectedIntervalDocument(draft: MatrixDraft, origin: MatrixIntervalOrigin, selected: readonly string[],
  appearance: ChartAppearance = defaultChartAppearance): ProtectedIntervalDocument {
  const { spec, provenance } = projectProtectedIntervalToGallery(draft, origin, selected);
  const rows = spec.rows.map(({ rankRange, ...value }, i) => {
    const { targetRowId, originalRankRange } = provenance.rows[i];
    if (rankRange !== originalRankRange) throw new TypeError("区间原名次与来源不一致。");
    return { targetRowId, value };
  });
  return normalize({ type: format, version: 1, document: { spec: { ...spec, rows }, appearance }, privateOrigin: provenance }).protectedDocument;
}

export function readProtectedIntervalDocument(text: string): ProtectedIntervalDocument {
  const input = readDocumentJson(text);
  // Reject duplicate decoded keys, not merely repeated escape spellings.
  const objects: Set<string>[] = [];
  for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (match[0] === "{") objects.push(new Set());
    else if (match[0] === "}") objects.pop();
    else if (match[1]) {
      const key: string = JSON.parse(match[0].slice(0, -match[1].length));
      const own = objects.at(-1);
      if (own?.has(key)) throw new TypeError("私有区间草案含有重复字段。");
      own?.add(key);
    }
  }
  return normalize(input).protectedDocument;
}

/** Explicit private recovery bytes. This is not a normal portable chart. */
export function serializeProtectedIntervalDocument(document: ProtectedIntervalDocument): string {
  return json(normalize(document).protectedDocument, 2);
}

/** Public visual/ordinary chart only. It is not sufficient for private recovery. */
export function projectPublicIntervalDocument(document: ProtectedIntervalDocument): PublicIntervalDocument {
  const visual = normalize(document).visual;
  // Like a protected box copy, the public rendering must show its registered
  // unit. Keep the private acknowledged revision and its appearance unchanged.
  return visual.spec.measure.unit
    ? { ...visual, appearance: { ...visual.appearance, showRegisteredAxisUnits: true } }
    : visual;
}

/** Use with the acknowledged before-image. A standalone valid file cannot authenticate its original source. */
export function assertProtectedIntervalUpdate(before: ProtectedIntervalDocument, after: ProtectedIntervalDocument): void {
  const previous = normalize(before).protectedDocument, next = normalize(after).protectedDocument;
  const a = previous.privateOrigin, b = next.privateOrigin;
  const bindings = new Map(a.rows.map(row => [row.targetRowId, row]));
  if (!sameDocumentValue(a.source, b.source) || !sameDocumentValue(a.sourceColumns, b.sourceColumns) ||
      bindings.size !== b.rows.length || b.rows.some(row => !sameDocumentValue(bindings.get(row.targetRowId), row))) {
    throw new TypeError("不能改绑区间来源、原名次或目标稳定行标识。");
  }
  const { title: _beforeName, rows: beforeRows, ...original } = previous.document.spec;
  const { title: _afterName, rows: afterRows, ...updated } = next.document.spec;
  void _beforeName; void _afterName;
  const names = new Map(beforeRows.map(row => [row.targetRowId, [row.value.name, row.value.provider]]));
  if (!sameDocumentValue(original, updated) ||
      afterRows.some(row => !sameDocumentValue(names.get(row.targetRowId), [row.value.name, row.value.provider]))) {
    throw new TypeError("不能改写所绑定的原轴、出处或原行身份。");
  }
}
