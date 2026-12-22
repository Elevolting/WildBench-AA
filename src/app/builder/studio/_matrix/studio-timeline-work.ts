import { apiPrefix } from "../../../../shared/import-api";
import { intervalMatrixWorkHeader } from "../../../../shared/matrix-interval-work";
import { readTimelineSnapshotCodec, serializeTimelineSnapshotCodec, type TimelineSnapshotCodec } from "../../../../shared/matrix-timeline-snapshot";
import { assertTimelineMatrixWorkUnchanged, timelineMatrixWorkMode, type TimelineGallerySource } from "../../../../shared/matrix-timeline-work";
import { itemsRoute, type Item } from "../../../../shared/work-items";
import { validId } from "../../../../shared/work-library";
import { joinedHeaders } from "../../work-session-headers";
import { WorkConflict } from "../work-client";

export class TimelineWriteRefused extends WorkConflict {}
export class TimelineSaveUnconfirmed extends WorkConflict {}

function scope(library: string, id: string, stillCurrent: () => boolean) {
  const check = () => {
    if (!validId(library) || !validId(id) || joinedHeaders()["X-WildBench-Library"] !== library || !stillCurrent()) {
      throw new WorkConflict("工作库、原时序快照或当前操作已变化，请回原库核对。");
    }
  };
  check();
  const headers = { ...joinedHeaders(), [intervalMatrixWorkHeader]: timelineMatrixWorkMode };
  return { check, headers, path: apiPrefix + itemsRoute + "/" + encodeURIComponent(id) };
}

function matches(item: Item, id: string, version: number, document: string) {
  return item.id === id && item.body.id === id && item.body.kind === "matrix" &&
    item.version === version && item.body.document === document;
}

/** Opt-in private read only. Does not accept a v1 ordinary or v3 interval matrix as a timeline snapshot. */
export async function readStudioTimelineItem(library: string, id: string, stillCurrent = () => true): Promise<Item> {
  const { check, headers, path } = scope(library, id, stillCurrent);
  const response = await fetch(path, { headers, cache: "no-store", signal: AbortSignal.timeout(8000) });
  const item = await response.json();
  check();
  if (!response.ok || item?.id !== id || item.body?.id !== id || item.body.kind !== "matrix" ||
      typeof item.body.document !== "string" || !Number.isSafeInteger(item.version) || item.version < 1) {
    throw new WorkConflict("无法核对工作库的指定时序快照及版本。");
  }
  readTimelineSnapshotCodec(item.body.document);
  return item;
}

export async function studioTimelineReceipt(library: string, id: string, version: number, operationId: string,
  stillCurrent = () => true): Promise<boolean> {
  const { check, headers, path } = scope(library, id, stillCurrent);
  if (!validId(operationId) || !Number.isSafeInteger(version) || version < 1) return false;
  const response = await fetch(path + "/receipt", {
    headers: { ...headers, "X-WildBench-Operation": operationId },
    cache: "no-store", signal: AbortSignal.timeout(8000),
  });
  const receipt = await response.json();
  check();
  return response.ok && receipt?.version === version && receipt.acceptedVersion === version;
}

/** Single PUT, never a generic-save retry. The caller verifies the private head and receipt. */
export async function submitStudioTimelineItem(library: string, pending: Item, operationId: string,
  stillCurrent: () => boolean, timelineSource?: TimelineGallerySource): Promise<void> {
  const { id, version, body } = pending;
  const { check, headers, path } = scope(library, id, stillCurrent);
  if (body.id !== id || body.kind !== "matrix" || !validId(operationId) || !Number.isSafeInteger(version) ||
      version < 0 || version >= Number.MAX_SAFE_INTEGER || (version === 0) !== !!timelineSource) {
    throw new TimelineWriteRefused("时序快照的保存标识或来源版本无效。");
  }
  const document = serializeTimelineSnapshotCodec(readTimelineSnapshotCodec(body.document));
  check();
  const response = await fetch(path, { method: "PUT", headers: { ...headers, "Content-Type": "application/json" },
    cache: "no-store", signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ baseVersion: version, operationId, timelineSource, body: { id, kind: "matrix", document } }),
  });
  check();
  if (response.ok) return;
  const issue = await response.json().catch(() => null);
  check();
  if (issue?.error === "TIMELINE_MATRIX_SOURCE_CONFLICT") {
    throw new TimelineWriteRefused("原时序图、UTC 时刻、原值或记录绑定已变化；没有写入。");
  }
  if (response.status === 403 || issue?.error === "LIBRARY_CHANGED") {
    throw new TimelineWriteRefused("工作库未加入或已切换；没有写入。");
  }
  if (response.status === 400 || response.status === 422) throw new TimelineWriteRefused("时序快照格式未通过核对；没有写入。");
  throw new Error("未收到可核对的时序快照回执。");
}

function checkedUpdate(base: Item, next: TimelineSnapshotCodec, operationId: string): string {
  if (base.body.id !== base.id || base.body.kind !== "matrix" || !validId(operationId) ||
      !Number.isSafeInteger(base.version) || base.version < 1 || base.version >= Number.MAX_SAFE_INTEGER) {
    throw new WorkConflict("当前时序快照版本无效。");
  }
  const raw = serializeTimelineSnapshotCodec(next);
  assertTimelineMatrixWorkUnchanged(readTimelineSnapshotCodec(base.body.document), readTimelineSnapshotCodec(raw));
  return raw;
}

/** Reconcile a prior write without issuing a PUT, even when the head is still the old version. */
export async function verifyStudioTimelineSave(library: string, base: Item, next: TimelineSnapshotCodec, operationId: string,
  stillCurrent = () => true): Promise<Item> {
  const { check } = scope(library, base.id, stillCurrent);
  const raw = checkedUpdate(base, next, operationId);
  try {
    const saved = await readStudioTimelineItem(library, base.id, stillCurrent);
    if (!matches(saved, base.id, base.version + 1, raw) ||
        !await studioTimelineReceipt(library, saved.id, saved.version, operationId, stillCurrent)) throw new Error("receipt mismatch");
    return saved;
  } catch (issue) {
    check();
    throw new TimelineSaveUnconfirmed("未能核实时序快照保存。已保留输入，可继续只读核对，不会重发。", { cause: issue });
  }
}

/** Existing work only. Exact CAS, source capture preserved, and GET-only after an ambiguous acknowledgement. */
export async function saveStudioTimelineItem(library: string, base: Item, next: TimelineSnapshotCodec, operationId: string,
  stillCurrent = () => true): Promise<Item> {
  const { check } = scope(library, base.id, stillCurrent);
  const raw = checkedUpdate(base, next, operationId);
  const current = await readStudioTimelineItem(library, base.id, stillCurrent);
  if (!matches(current, base.id, base.version, base.body.document)) {
    if (matches(current, base.id, base.version + 1, raw) &&
        await studioTimelineReceipt(library, current.id, current.version, operationId, stillCurrent)) return current;
    throw new WorkConflict("已保存版本不是本次操作的回执，请保留输入并重新核对。");
  }
  if (raw === base.body.document) return current;
  try {
    await submitStudioTimelineItem(library, { ...base, body: { ...base.body, document: raw } }, operationId, stillCurrent);
  } catch (issue) {
    check();
    if (issue instanceof TimelineWriteRefused) throw issue;
  }
  return verifyStudioTimelineSave(library, base, next, operationId, stillCurrent);
}
