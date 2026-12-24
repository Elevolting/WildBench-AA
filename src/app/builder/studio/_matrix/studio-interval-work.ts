import { apiPrefix } from "../../../../shared/import-api";
import { assertIntervalMatrixWorkUnchanged, intervalMatrixWorkHeader, intervalMatrixWorkMode,
  isIntervalMatrixWorkText, readIntervalMatrixWorkDocument, writeIntervalMatrixWorkDocument } from "../../../../shared/matrix-interval-work";
import { type IntervalMatrixCodec, type MatrixDraft, type MatrixWriteSnapshot } from "../../../../shared/matrix-document";
import { itemsRoute, type Item } from "../../../../shared/work-items";
import { validId } from "../../../../shared/work-library";
import { joinedHeaders } from "../../work-session-headers";
import { WorkConflict } from "../work-conflict";
import type { PrivateMatrixOpenMode } from "../center-studio-private-open";

export function studioIntervalPayload(draft: MatrixDraft): IntervalMatrixCodec {
  const { intervalTransfer, ...plain } = draft;
  if (!intervalTransfer || draft.boxTransfer !== undefined) throw new WorkConflict("需要完整且独立的私有区间矩阵。");
  return { draft: plain, intervalTransfer };
}

export function readStudioIntervalMatrix(text: string): MatrixDraft {
  const { draft, intervalTransfer } = readIntervalMatrixWorkDocument(text);
  return { ...draft, intervalTransfer };
}

export function prepareStudioIntervalMatrix(draft: MatrixDraft): MatrixWriteSnapshot {
  const raw = writeIntervalMatrixWorkDocument(studioIntervalPayload(draft));
  return { raw, draft: readStudioIntervalMatrix(raw) };
}

export function assertStudioIntervalUpdate(before: MatrixDraft, after: MatrixDraft) {
  assertIntervalMatrixWorkUnchanged(before.intervalTransfer ? studioIntervalPayload(before) : undefined,
    after.intervalTransfer ? studioIntervalPayload(after) : undefined);
}

const changed = "工作库、区间矩阵或版本已变化；请重新打开并核对，未覆盖。";
const privateSelectionModes = new Map<string, PrivateMatrixOpenMode | "interval" | "timeline">([
  ["PRIVATE_INTERVAL_WORK_REQUIRED", "interval"], ["PRIVATE_TIMELINE_WORK_REQUIRED", "timeline"],
  ["PRIVATE_LINKED_WORK_REQUIRED", "linked"], ["PRIVATE_CALIBRATION_WORK_REQUIRED", "calibration"],
  ["PRIVATE_PAIRED_WORK_REQUIRED", "paired"], ["PRIVATE_QUARTER_WORK_REQUIRED", "quarter"],
  ["PRIVATE_RAW_METRIC_WORK_REQUIRED", "raw-metric"], ["PRIVATE_PERSONALITY_WORK_REQUIRED", "personality"],
  ["PRIVATE_BENCHMARK_EDITION_WORK_REQUIRED", "benchmark-editions"],
]);

export function privateMatrixSelectionMode(code: string) {
  return privateSelectionModes.get(code);
}

export class StudioPrivateMatrixSelection extends WorkConflict {
  constructor(readonly id: string, readonly code?: string, listing?: { id: string; title: string; version: number }) {
    const suffix = "#" + id.slice(-12);
    const subject = listing?.id === id && listing.title.trim() && Number.isSafeInteger(listing.version) && listing.version > 0
      ? `「${listing.title}」v${listing.version} · ${suffix}` : "矩阵 " + suffix;
    super(`${subject} 是受保护作品。请到作品中心选中同一作品并打开原值，或选择其他普通矩阵；未切换。`);
  }

  withDirectorySummary(listing: { id: string; title: string; version: number }) {
    return new StudioPrivateMatrixSelection(this.id, this.code, listing);
  }
}

function scope(library: string, id: string, stillCurrent = () => true, intervalAccess = true) {
  const check = () => {
    if (!validId(library) || joinedHeaders()["X-WildBench-Library"] !== library || !validId(id) || !stillCurrent()) {
      throw new WorkConflict(changed);
    }
  };
  check();
  const headers = { ...joinedHeaders(), ...(intervalAccess && { [intervalMatrixWorkHeader]: intervalMatrixWorkMode }), "Content-Type": "application/json" };
  return { check, headers, path: apiPrefix + itemsRoute + "/" + encodeURIComponent(id) };
}

/** The existing explicit interval handoff may use its dedicated mode.
 * Passive directory reads must set intervalAccess false and never try another mode. */
export async function readStudioMatrixItem(library: string, id: string, stillCurrent?: () => boolean, intervalAccess = true): Promise<Item> {
  const { check, headers, path } = scope(library, id, stillCurrent, intervalAccess);
  for (let attempt = 0; ; attempt++) {
    let response: Response, item: Item & { error?: unknown };
    try {
      response = await fetch(path, { headers, cache: "no-store", signal: AbortSignal.timeout(8000) });
      item = await response.json();
    } catch (issue) {
      check();
      if (attempt === 0) continue; // Reads only. Never apply this loop to a write.
      throw new Error("无法读取工作库中的矩阵。", { cause: issue });
    }
    check();
    if (response.status === 403 && typeof item?.error === "string" && privateMatrixSelectionMode(item.error)) {
      throw new StudioPrivateMatrixSelection(id, item.error);
    }
    if (!response.ok || item?.id !== id || item.body?.id !== id || item.body.kind !== "matrix" ||
        typeof item.body.document !== "string" || !Number.isSafeInteger(item.version) || item.version < 1) throw new WorkConflict(changed);
    return item;
  }
}

function sameHead(a: Item, b: Item) {
  return a.id === b.id && a.body.id === b.body.id && a.body.kind === b.body.kind &&
    a.version === b.version && a.body.document === b.body.document;
}

export class StudioIntervalSaveUnconfirmed extends WorkConflict {}

function checkedIntervalWrite(base: Item, nextText: string, operationId: string) {
  if (base.body.id !== base.id || base.body.kind !== "matrix" || !validId(operationId) ||
      !Number.isSafeInteger(base.version) || base.version < 0 || base.version >= Number.MAX_SAFE_INTEGER) {
    throw new WorkConflict(changed);
  }
  const next = readStudioIntervalMatrix(nextText);
  const raw = prepareStudioIntervalMatrix(next).raw;
  if (base.version > 0) {
    if (!isIntervalMatrixWorkText(base.body.document)) throw new WorkConflict("普通矩阵不能改成私有区间格式。");
    assertStudioIntervalUpdate(readStudioIntervalMatrix(base.body.document), next);
  }
  return { ...base, version: base.version + 1, body: { ...base.body, document: raw } };
}

const uncertain = "未能核实区间矩阵保存。已保留输入；可只读核对同一操作，不自动重写。";
async function verifyIntervalWrite(library: string, expected: Item, operationId: string, current: () => boolean, observed?: Item) {
  const { check, headers, path } = scope(library, expected.id, current);
  try {
    const after = observed ?? await readStudioMatrixItem(library, expected.id, current);
    check();
    if (!sameHead(after, expected)) throw new Error("unexpected saved head");
    const receipt = await fetch(path + "/receipt", { headers: { ...headers, "X-WildBench-Operation": operationId },
      cache: "no-store", signal: AbortSignal.timeout(8000) });
    const proof = await receipt.json();
    check();
    if (!receipt.ok || proof?.version !== after.version || proof.acceptedVersion !== after.version) throw new Error("receipt not confirmed");
    return after;
  } catch (issue) {
    check();
    throw new StudioIntervalSaveUnconfirmed(uncertain, { cause: issue });
  }
}

/** Reconcile only the original operation. Even if the active head is still
 * the before-image, this function never issues a PUT. */
export async function verifyStudioIntervalSave(library: string, base: Item, nextText: string, operationId: string,
  stillCurrent = () => true): Promise<Item> {
  const expected = checkedIntervalWrite(base, nextText, operationId);
  return verifyIntervalWrite(library, expected, operationId, stillCurrent);
}

/** No generic merge and no second PUT after ambiguous I/O. Exact current head and revision receipt must agree. */
export async function saveStudioIntervalItem(library: string, base: Item, nextText: string, operationId: string,
  stillCurrent = () => true): Promise<Item> {
  const { check, headers, path } = scope(library, base.id, stillCurrent);
  const expected = checkedIntervalWrite(base, nextText, operationId);
  if (base.version > 0) {
    const current = await readStudioMatrixItem(library, base.id, stillCurrent);
    check();
    if (!sameHead(current, base)) {
      if (expected.body.document !== base.body.document && sameHead(current, expected)) {
        return verifyIntervalWrite(library, expected, operationId, stillCurrent, current);
      }
      throw new WorkConflict(changed);
    }
    if (expected.body.document === base.body.document) return current;
  }
  let response: Response | undefined;
  try {
    check();
    response = await fetch(path, { method: "PUT", headers, cache: "no-store", signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ baseVersion: base.version, operationId, body: expected.body }) });
  } catch { check(); } // A committed PUT may have lost its response; only GET follows.
  check();
  if (response && !response.ok) {
    const error = await response.json().catch(() => null);
    check();
    if (error?.error === "INTERVAL_MATRIX_SOURCE_CONFLICT") {
      throw new WorkConflict("区间原轴、列角色或原名次绑定已变化；未保存。");
    }
    if (response.status === 403 || response.status === 409) throw new WorkConflict(changed);
    if (response.status === 400 || response.status === 422) throw new WorkConflict("本次区间数值或作品格式未通过核对。");
  }
  return verifyIntervalWrite(library, expected, operationId, stillCurrent);
}
