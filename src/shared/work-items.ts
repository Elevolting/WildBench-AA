import { privateMatrixKind } from "./matrix-work-kind";
import { decodeDocumentBytes } from "./document-text";
import { readUniqueDocumentJson, type JsonObject, type JsonValue } from "./document-json";
import { readMatrixFile, prepareMatrixWrite, serializeMatrixFile } from "./matrix-document";
import { defaultMatrixPresentation } from "./matrix-presentation";
import { normalizeIntervalMatrixWorkDocument } from "./matrix-interval-work";
import { readLinkedMatrixWorkDocument, writeLinkedMatrixWorkDocument } from "./matrix-linked-work";
import { normalizeTimelineMatrixWorkDocument } from "./matrix-timeline-work";
import { normalizeCalibrationMatrixWorkDocument } from "./matrix-calibration-work";
import { normalizePairedMatrixWorkDocument } from "./matrix-paired-work";
import { normalizeRawMetricMatrixWorkDocument } from "./matrix-raw-metric-work";
import { normalizeQuarterMatrixWorkDocument } from "./matrix-quarter-work";
import { normalizePersonalityMatrixWorkDocument } from "./matrix-personality-work";
import { normalizeBenchmarkEditionMatrixWorkDocument } from "./matrix-benchmark-edition-work";
import { readChartDocument, serializeChartDocument } from "./charts/chart-document";
import { normalizeChartWorkDocument } from "./charts/chart-work-document";
import { readModelArtwork } from "./model-artwork";
import { parseCustomData, serializeCustomData } from "./model-card-records";
import { object, validId, parseSnapshot, type WorkSnapshot } from "./work-library";

export const itemsRoute = "/work-items";
export const migrationRoute = "/migrations";
export type ItemKind = "matrix" | "chart" | "asset";
export interface ItemBody { kind: ItemKind; document: string }
export interface Item { id: string; version: number; body: ItemBody & { id: string } }
export interface LegacyEntry { key: string; raw: string }
export interface LegacyRow { key: string; id: string; status: "new" | "duplicate" | "damaged" | "conflict"; reason?: string; title?: string; bytes?: number; sameTitle?: boolean }
export interface LegacyPlan { planId: string; rows: LegacyRow[] }
export interface Batch { batchId: string; source: string; createdAt: string; rolledBack: boolean; rows: LegacyRow[] }

export function readAsset(text: string) {
  const value = readUniqueDocumentJson(text, "素材中存在重复字段。");
  if (!object(value) || typeof value.name !== "string" || !value.name.trim() || value.name.length > 60 ||
      typeof value.color !== "string" || !/^#[\da-f]{6}$/i.test(value.color) ||
      (value.alias !== undefined && (typeof value.alias !== "string" || value.alias.length > 200)) ||
      (value.logoVariant !== undefined && typeof value.logoVariant !== "string") ||
      (value.logo !== null && typeof value.logo !== "string")) throw new TypeError("素材缺少名称、配色或图标。");
  if (value.logo !== null) readModelArtwork({ logos: [value.logo], entries: [] });
  if ("modelLibrary" in value && typeof value.modelLibrary !== "string") throw new TypeError("模型卡库格式无效。");
  return { ...(typeof value.modelLibrary === "string" ? {
    modelLibrary: serializeCustomData(parseCustomData(value.modelLibrary)),
  } : {}), name: value.name, color: value.color, logo: value.logo, alias: value.alias ?? "",
    ...(value.logoVariant !== undefined ? { logoVariant: value.logoVariant } : {}) };
}

type DocumentAccess = "ordinary" | "private-work";

export function normalizeDocument(kind: ItemKind, text: string, access: DocumentAccess = "ordinary") {
  if (kind === "chart") return access === "private-work"
    ? normalizeChartWorkDocument(text) : serializeChartDocument(readChartDocument(text));
  if (kind === "asset") return JSON.stringify(readAsset(text));
  if (access === "private-work") {
    switch (privateMatrixKind(text)) {
      case "interval": return normalizeIntervalMatrixWorkDocument(text);
      case "timeline": return normalizeTimelineMatrixWorkDocument(text);
      case "linked": return writeLinkedMatrixWorkDocument(readLinkedMatrixWorkDocument(text));
      case "calibration": return normalizeCalibrationMatrixWorkDocument(text);
      case "paired": return normalizePairedMatrixWorkDocument(text);
      case "quarter": return normalizeQuarterMatrixWorkDocument(text);
      case "rawMetric": return normalizeRawMetricMatrixWorkDocument(text);
      case "personality": return normalizePersonalityMatrixWorkDocument(text);
      case "benchmarkEdition": return normalizeBenchmarkEditionMatrixWorkDocument(text);
    }
  }
  const draft = readMatrixFile(text);
  prepareMatrixWrite(draft);
  return serializeMatrixFile({
    ...draft,
    rowIds: draft.rowIds ?? draft.spec.rows.map((_, i) => "r-" + i),
    columnIds: draft.columnIds ?? draft.spec.measures.map((_, i) => "c-" + i),
    artwork: draft.artwork ?? { logos: [], entries: [] },
    presentation: draft.presentation ?? defaultMatrixPresentation("table"),
  });
}

function assertItemShape(value: JsonValue | undefined, id: string):
  asserts value is JsonObject & ItemBody & { id: string } {
  if (!validId(id) || !object(value) || value.id !== id || typeof value.document !== "string" ||
      (value.kind !== "matrix" && value.kind !== "chart" && value.kind !== "asset")) throw new TypeError("无效的工作库条目。");
}

export function validateItem(value: JsonValue | undefined, id: string, access: DocumentAccess = "ordinary"):
  asserts value is JsonObject & ItemBody & { id: string } {
  assertItemShape(value, id);
  normalizeDocument(value.kind, value.document, access);
}

export function checkPortableSize(bytes: number): void {
  if (bytes > 32 * 1024 * 1024) throw new RangeError("请使用 32 MiB 以内的便携作品。");
}

export function readPortableBytes(bytes: ArrayBuffer | Uint8Array) {
  checkPortableSize(bytes.byteLength);
  return readPortable(decodeDocumentBytes(bytes));
}

// Validate the original IDs before making an independent copy. Never "repair" a
// mixed, lossy or incomplete envelope by assigning the destination ID first.
export function readPortable(text: string): Item | WorkSnapshot {
  const input = readUniqueDocumentJson(text, "便携作品中存在重复字段。");
  if (!object(input) || !validId(input.id) || typeof input.version !== "number" ||
      !Number.isSafeInteger(input.version) || input.version < 1 || !object(input.body) ||
      input.body.id !== input.id) throw new TypeError("便携作品缺少有效版本，或内外 ID 不一致。");
  if ("kind" in input.body) {
    if ("dataset" in input.body) throw new TypeError("便携作品含有多种正文。");
    assertItemShape(input.body, input.id);
    if (input.body.kind === "matrix") {
      const draft = readMatrixFile(input.body.document);
      if (draft.privateHandoff) throw new TypeError("私有交接作品不是普通便携文件；请使用专用交接入口，不自动重绑来源。");
      if (draft.gainOrigin) throw new TypeError("增益作品的原行及作者声明不自动导入其他库；请在原库打开独立图，可另存完整本地文件。");
      if (draft.fixedSideOrigin) throw new TypeError("这是带原库版本映射的固定侧矩阵。可在原库打开或核对完整 JSON，普通跨库导入不会重连私有来源。");
      prepareMatrixWrite(draft);
    } else {
      normalizeDocument(input.body.kind, input.body.document);
    }
    return { id: input.id, version: input.version, body: input.body };
  }
  if ("document" in input.body) throw new TypeError("便携作品缺少类型。");
  return parseSnapshot(input);
}
