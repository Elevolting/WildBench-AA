import { readDocumentJson, sameDocumentValue } from "./document-json";
import { isTimelineEpochMs, isTimelineSnapshotEnvelope, planTimelineSnapshotCodec, readTimelineSnapshotCodec,
  serializeTimelineSnapshotCodec, type TimelineSnapshotCodec } from "./matrix-timeline-snapshot";
import { validId } from "./work-library";

export const timelineMatrixWorkMode = "timeline-v1";
export const timelineGalleryOperationPrefix = "gallery-timeline-";

export interface TimelineGallerySource {
  id: string;
  version: number;
  utcEpochMs: number;
  firstObservations?: readonly number[];
}

export function isTimelineMatrixWorkText(text: unknown): text is string {
  if (typeof text !== "string") return false;
  try { return isTimelineSnapshotEnvelope(readDocumentJson(text)); }
  catch { return false; } // Malformed bodies still reach the appropriate ordinary validator.
}

export function readTimelineGallerySource(raw: unknown): TimelineGallerySource {
  const fields = ["id", "version", "utcEpochMs"];
  if (!raw || typeof raw !== "object" || Array.isArray(raw) ||
      !fields.every(key => Object.hasOwn(raw, key)) ||
      Object.keys(raw).some(key => !fields.includes(key) && key !== "firstObservations")) {
    throw new TypeError("时序快照缺少来源版本或 UTC 时刻。");
  }
  const { id, version, utcEpochMs, firstObservations } = raw as Record<string, unknown>;
  if (!validId(id) || typeof version !== "number" || !Number.isSafeInteger(version) || version < 1 ||
      !isTimelineEpochMs(utcEpochMs)) throw new TypeError("时序快照来源版本或 UTC 时刻无效。");
  if (!Object.hasOwn(raw, "firstObservations")) return { id, version, utcEpochMs };
  if (!Array.isArray(firstObservations) || !firstObservations.length || firstObservations.length > 200) {
    throw new TypeError("请选择至少一条、最多 200 条原系列。");
  }
  const ordinals = Array.from(firstObservations);
  if (ordinals.some((n, i) => !Number.isSafeInteger(n) || n < 1 || n > 500 || (i > 0 && n <= ordinals[i - 1]))) {
    throw new TypeError("原系列首记录须有序且不重复。");
  }
  return { id, version, utcEpochMs, firstObservations: ordinals };
}

/** A source revision determines stable series IDs across its different UTC snapshots.
 * A different instant still gives an independently scoped destination and operation. */
export function timelineGalleryAxesInput(library: string, from: TimelineGallerySource): string {
  return JSON.stringify(["gallery-timeline-axes-v1", library, from.id, from.version]);
}

export function timelineGalleryDocument(source: string, from: TimelineGallerySource, axes: string): string {
  if (!/^[a-f0-9]{64}$/.test(axes)) throw new TypeError("时序快照的稳定标识无效。");
  const request = readTimelineGallerySource(from);
  const payload = planTimelineSnapshotCodec(source, request.utcEpochMs,
    (dimension, originalIndex) => dimension + "-" + axes + "-" + (originalIndex + 1));
  if (request.firstObservations === undefined) return serializeTimelineSnapshotCodec(payload);
  const selected = new Set(request.firstObservations);
  const captureRows = payload.capture.rows.filter(row => selected.has(row.firstObservation));
  if (captureRows.length !== selected.size) throw new TypeError("本次选择不是原系列首条记录，不能按同名或排列位置替换。");
  const ids = new Set(captureRows.map(row => row.rowId));
  const draft = payload.draft;
  const originalIds = draft.rowIds!;
  return serializeTimelineSnapshotCodec({
    capture: { ...payload.capture, rows: captureRows },
    draft: { ...draft, rowIds: originalIds.filter(id => ids.has(id)),
      spec: { ...draft.spec, rows: draft.spec.rows.filter((_, index) => ids.has(originalIds[index])) } },
  });
}

export function timelineGalleryTargetInput(library: string, from: TimelineGallerySource, document: string): string {
  return JSON.stringify(["gallery-timeline-copy-v1", library, from.id, from.version, from.utcEpochMs, document]);
}

export function timelineGalleryTokens(digest: string | null): { id: string; operationId: string } {
  if (!digest || !/^[a-f0-9]{64}$/.test(digest)) throw new TypeError("无法为时序快照分配可核对的标识。");
  return { id: "work-" + digest, operationId: timelineGalleryOperationPrefix + digest };
}

export function normalizeTimelineMatrixWorkDocument(text: string): string {
  return serializeTimelineSnapshotCodec(readTimelineSnapshotCodec(text));
}

export class TimelineMatrixWorkConflict extends Error {}

export function assertTimelineMatrixWorkUnchanged(before: TimelineSnapshotCodec | undefined,
  after: TimelineSnapshotCodec | undefined): void {
  if (!before && !after) return;
  if (!before || !after) throw new TimelineMatrixWorkConflict("已有矩阵不能升级为时序快照，也不能移除原始时序信息。");
  const old = before.draft, next = after.draft;
  if (!sameDocumentValue(before.capture, after.capture) || !sameDocumentValue(old.columnIds, next.columnIds) ||
      !sameDocumentValue(old.spec.measures, next.spec.measures)) {
    throw new TimelineMatrixWorkConflict("不能改写原始 UTC 时刻、记录值、行列绑定或数值轴。");
  }
  const attribution = (d: TimelineSnapshotCodec["draft"]) => [d.spec.description, d.spec.source, d.spec.referenceUrl];
  if (!sameDocumentValue(attribution(old), attribution(next))) {
    throw new TimelineMatrixWorkConflict("不能覆盖原作者说明或原图出处。");
  }
  // The codec already checks current names, grouping and ordinals against capture
  // by stable row ID. Do not allow unrelated source annotations to be introduced.
  const earlier = new Map(old.rowIds!.map((id, index) => [id,
    [old.spec.rows[index].publicApi, old.spec.rows[index].galleryRowId]]));
  if (next.rowIds!.some((id, index) => !sameDocumentValue(earlier.get(id),
    [next.spec.rows[index].publicApi, next.spec.rows[index].galleryRowId]))) {
    throw new TimelineMatrixWorkConflict("不能给时序快照换绑原记录的来源身份。");
  }
}
