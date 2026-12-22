import { assertCalibrationSnapshotUpdate, serializeCalibrationSnapshot,
  type CalibrationSnapshot } from "../../../../shared/charts/calibration-snapshot";
import { apiPrefix } from "../../../../shared/import-api";
import { calibrationMatrixWorkMode, readCalibrationMatrixWorkDocument } from "../../../../shared/matrix-calibration-work";
import { intervalMatrixWorkHeader } from "../../../../shared/matrix-interval-work";
import { itemsRoute, type Item } from "../../../../shared/work-items";
import { validId } from "../../../../shared/work-library";
import { joinedHeaders } from "../../work-session-headers";
import { verifyExportHead } from "../live-export-head";
import { WorkConflict } from "../work-client";

export class CalibrationWriteRefused extends WorkConflict {}
export class CalibrationSaveUnconfirmed extends WorkConflict {}

function scope(library: string, id: string, stillCurrent: () => boolean) {
  const check = () => {
    if (!validId(library) || !validId(id) || joinedHeaders()["X-WildBench-Library"] !== library || !stillCurrent()) {
      throw new WorkConflict("工作库、原校准副本或当前操作已变化，请回原库核对。");
    }
  };
  check();
  const headers = { ...joinedHeaders(), [intervalMatrixWorkHeader]: calibrationMatrixWorkMode };
  return { check, headers, path: apiPrefix + itemsRoute + "/" + encodeURIComponent(id) };
}

function matches(item: Item, id: string, version: number, document: string) {
  return item.id === id && item.body.id === id && item.body.kind === "matrix" &&
    item.version === version && item.body.document === document;
}

export async function readStudioCalibrationItem(library: string, id: string, stillCurrent = () => true): Promise<Item> {
  const { check, headers, path } = scope(library, id, stillCurrent);
  const response = await fetch(path, { headers, cache: "no-store", signal: AbortSignal.timeout(8000) });
  const item = await response.json();
  check();
  if (!response.ok || item?.id !== id || item.body?.id !== id || item.body.kind !== "matrix" ||
      typeof item.body.document !== "string" || !Number.isSafeInteger(item.version) || item.version < 1) {
    throw new WorkConflict("无法核对工作库中的指定校准副本及版本。");
  }
  if (readCalibrationMatrixWorkDocument(item.body.document).origin.source.library !== library) {
    throw new WorkConflict("校准副本尚未核对原库归属。");
  }
  return item;
}

export async function studioCalibrationReceipt(library: string, id: string, headVersion: number, acceptedVersion: number,
  operationId: string, stillCurrent = () => true): Promise<boolean> {
  const { check, headers, path } = scope(library, id, stillCurrent);
  if (!validId(operationId) || !Number.isSafeInteger(headVersion) || !Number.isSafeInteger(acceptedVersion) ||
      acceptedVersion < 1 || headVersion < acceptedVersion) return false;
  const response = await fetch(path + "/receipt", {
    headers: { ...headers, "X-WildBench-Operation": operationId },
    cache: "no-store", signal: AbortSignal.timeout(8000),
  });
  const receipt = await response.json();
  check();
  return response.ok && receipt?.version === headVersion && receipt.acceptedVersion === acceptedVersion;
}

/** Only one PUT. An ambiguous transport failure never falls back to a generic writer. */
export async function submitStudioCalibrationItem(library: string, pending: Item, operationId: string,
  stillCurrent: () => boolean): Promise<void> {
  const { id, version, body } = pending, { check, headers, path } = scope(library, id, stillCurrent);
  if (body.id !== id || body.kind !== "matrix" || !validId(operationId) || !Number.isSafeInteger(version) ||
      version < 0 || version >= Number.MAX_SAFE_INTEGER) throw new CalibrationWriteRefused("校准副本提交标识无效。");
  const next = readCalibrationMatrixWorkDocument(body.document);
  if (next.origin.source.library !== library) throw new CalibrationWriteRefused("校准副本必须留在已核对的原工作库。");
  const document = serializeCalibrationSnapshot(next);
  check();
  const response = await fetch(path, { method: "PUT", headers: { ...headers, "Content-Type": "application/json" },
    cache: "no-store", signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ baseVersion: version, operationId, body: { id, kind: "matrix", document } }),
  });
  check();
  if (response.ok) return;
  const issue = await response.json().catch(() => null);
  check();
  if (issue?.error === "CALIBRATION_MATRIX_SOURCE_CONFLICT") {
    throw new CalibrationWriteRefused("原图、原始观测或完整队列已变化；没有写入，请重新核对。");
  }
  if (response.status === 403 || issue?.error === "LIBRARY_CHANGED") {
    throw new CalibrationWriteRefused("校准副本的原工作库未加入或已切换；没有写入。");
  }
  if (response.status === 400 || response.status === 422) throw new CalibrationWriteRefused("校准观测未通过格式核对；没有写入。");
  throw new Error("未收到可核对的校准副本保存回执。");
}

function checkedEdit(base: Item, next: CalibrationSnapshot, operationId: string) {
  if (base.body.id !== base.id || base.body.kind !== "matrix" || !validId(operationId) ||
      !Number.isSafeInteger(base.version) || base.version < 1 || base.version >= Number.MAX_SAFE_INTEGER) {
    throw new WorkConflict("当前校准副本版本无效。");
  }
  const checked = readCalibrationMatrixWorkDocument(serializeCalibrationSnapshot(next));
  assertCalibrationSnapshotUpdate(readCalibrationMatrixWorkDocument(base.body.document), checked);
  return serializeCalibrationSnapshot(checked);
}

/** Resolves a prior attempt by exact head and receipt, with no PUT even when the head is still old. */
export async function verifyStudioCalibrationSave(library: string, base: Item, next: CalibrationSnapshot, operationId: string,
  stillCurrent = () => true): Promise<Item> {
  const { check } = scope(library, base.id, stillCurrent);
  const document = checkedEdit(base, next, operationId);
  try {
    const current = await readStudioCalibrationItem(library, base.id, stillCurrent);
    if (!matches(current, base.id, base.version + 1, document) ||
        !await studioCalibrationReceipt(library, current.id, current.version, current.version, operationId, stillCurrent)) {
      throw new Error("receipt mismatch");
    }
    return current;
  } catch (error) {
    check();
    throw new CalibrationSaveUnconfirmed("未能核实本次校准编辑，请保留输入；只能读取回执，不会重发。", { cause: error });
  }
}

export async function saveStudioCalibrationItem(library: string, base: Item, next: CalibrationSnapshot, operationId: string,
  stillCurrent = () => true): Promise<Item> {
  const { check } = scope(library, base.id, stillCurrent);
  const document = checkedEdit(base, next, operationId);
  const head = await readStudioCalibrationItem(library, base.id, stillCurrent);
  if (!matches(head, base.id, base.version, base.body.document)) {
    if (matches(head, base.id, base.version + 1, document) &&
        await studioCalibrationReceipt(library, head.id, head.version, head.version, operationId, stillCurrent)) return head;
    throw new WorkConflict("已保存版本不是本次校准编辑的回执，请保留输入后核对。");
  }
  await verifyExportHead({ library, kind: "matrix", id: head.id, version: head.version });
  check();
  if (document === base.body.document) return head;
  try {
    await submitStudioCalibrationItem(library, { ...base, body: { ...base.body, document } }, operationId, stillCurrent);
  } catch (error) {
    check();
    if (error instanceof CalibrationWriteRefused) throw error;
  }
  return verifyStudioCalibrationSave(library, base, next, operationId, stillCurrent);
}
