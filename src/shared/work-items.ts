import { privateDerivedHandoffBindingOf } from "./private-derived-handoff-binding";
import {gainOriginOf} from "./participant-gain-origin";
import { fixedOriginOf } from "./participant-fixed-origin";
import { readDocumentJson, type JsonObject, type JsonValue } from "./document-json";
import { readMatrixFile, prepareMatrixWrite, serializeMatrixFile } from "./matrix-document";
import { defaultMatrixPresentation } from "./matrix-presentation";
import { isIntervalMatrixWorkText, normalizeIntervalMatrixWorkDocument } from "./matrix-interval-work";
import { isLinkedMatrixWorkText, readLinkedMatrixWorkDocument, writeLinkedMatrixWorkDocument } from "./matrix-linked-work";
import { isTimelineMatrixWorkText, normalizeTimelineMatrixWorkDocument } from "./matrix-timeline-work";
import { isCalibrationMatrixWorkText, normalizeCalibrationMatrixWorkDocument } from "./matrix-calibration-work";
import { isPairedMatrixWorkText, normalizePairedMatrixWorkDocument } from "./matrix-paired-work";
import { isRawMetricMatrixWorkText, normalizeRawMetricMatrixWorkDocument } from "./matrix-raw-metric-work";
import { isQuarterMatrixWorkText, normalizeQuarterMatrixWorkDocument } from "./matrix-quarter-work";
import { isPersonalityMatrixWorkText, normalizePersonalityMatrixWorkDocument } from "./matrix-personality-work";
import { isBenchmarkEditionMatrixWorkText, normalizeBenchmarkEditionMatrixWorkDocument } from "./matrix-benchmark-edition-work";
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
  const value = readDocumentJson(text);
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
  if (access === "private-work" && isIntervalMatrixWorkText(text)) return normalizeIntervalMatrixWorkDocument(text);
  if (access === "private-work" && isTimelineMatrixWorkText(text)) return normalizeTimelineMatrixWorkDocument(text);
  if (access === "private-work" && isLinkedMatrixWorkText(text)) return writeLinkedMatrixWorkDocument(readLinkedMatrixWorkDocument(text));
  if (access === "private-work" && isCalibrationMatrixWorkText(text)) return normalizeCalibrationMatrixWorkDocument(text);
  if (access === "private-work" && isPairedMatrixWorkText(text)) return normalizePairedMatrixWorkDocument(text);
  if (access === "private-work" && isQuarterMatrixWorkText(text)) return normalizeQuarterMatrixWorkDocument(text);
  if (access === "private-work" && isRawMetricMatrixWorkText(text)) return normalizeRawMetricMatrixWorkDocument(text);
  if (access === "private-work" && isPersonalityMatrixWorkText(text)) return normalizePersonalityMatrixWorkDocument(text);
  if (access === "private-work" && isBenchmarkEditionMatrixWorkText(text)) return normalizeBenchmarkEditionMatrixWorkDocument(text);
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

export function validateItem(value: JsonValue | undefined, id: string, access: DocumentAccess = "ordinary"):
  asserts value is JsonObject & ItemBody & { id: string } {
  if (!validId(id) || !object(value) || value.id !== id || typeof value.document !== "string" ||
      (value.kind !== "matrix" && value.kind !== "chart" && value.kind !== "asset")) throw new TypeError("无效的工作库条目。");
  normalizeDocument(value.kind, value.document, access);
}

// Validate the original IDs before making an independent copy. Never "repair" a
// mixed, lossy or incomplete envelope by assigning the destination ID first.
export function readPortable(text: string): Item | WorkSnapshot {
  const input = readDocumentJson(text);
  if (!object(input) || !validId(input.id) || typeof input.version !== "number" ||
      !Number.isSafeInteger(input.version) || input.version < 1 || !object(input.body) ||
      input.body.id !== input.id) throw new TypeError("便携作品缺少有效版本，或内外 ID 不一致。");
  if ("kind" in input.body) {
    if ("dataset" in input.body) throw new TypeError("便携作品含有多种正文。");
    if(input.body.kind==="matrix"&&privateDerivedHandoffBindingOf(input.body.document))throw new TypeError("私有交接作品不是普通便携文件；请使用专用交接入口，不自动重绑来源。");
    if(input.body.kind==="matrix"&&gainOriginOf(input.body.document))throw new TypeError("增益作品的原行及作者声明不自动导入其他库；请在原库打开独立图，可另存完整本地文件。");
    if(input.body.kind==="matrix"&&fixedOriginOf(input.body.document))throw new TypeError("这是带原库版本映射的固定侧矩阵。可在原库打开或核对完整 JSON，普通跨库导入不会重连私有来源。");
    validateItem(input.body, input.id);
    return { id: input.id, version: input.version, body: input.body };
  }
  if ("document" in input.body) throw new TypeError("便携作品缺少类型。");
  return parseSnapshot(input);
}
