import { apiPrefix } from "../../../../shared/import-api";
import { intervalMatrixWorkHeader } from "../../../../shared/matrix-interval-work";
import { assertPairedMatrixWorkUnchanged, pairedMatrixWorkMode } from "../../../../shared/matrix-paired-work";
import { pairedGalleryOperationPrefix, readPairedGallerySource,
  type PairedGallerySource } from "../../../../shared/charts/paired-gallery-copy-proof";
import { readProtectedPairedMatrix, serializeProtectedPairedMatrix } from "../../../../shared/charts/paired-matrix-copy";
import { itemsRoute, type Item } from "../../../../shared/work-items";
import { validId, type WorkSummary } from "../../../../shared/work-library";
import { joinedDirectory } from "../../joined-item";
import { joinedHeaders } from "../../work-session-headers";
import { WorkConflict } from "../work-client";

export class PairedWriteRefused extends WorkConflict {}
export class PairedSaveUnconfirmed extends WorkConflict {}
export type PairedAttempt<T> = { commit: () => Promise<T>; verify: () => Promise<T> };

export function pairedAttempt<T>(write: () => Promise<T>, verify: () => Promise<T>): PairedAttempt<T> {
  let submitted: Promise<T> | undefined;
  return { commit: () => submitted ??= Promise.resolve().then(write), verify };
}

function scope(library: string, id: string, current: () => boolean) {
  function check() {
    if (!validId(library) || !validId(id) || joinedHeaders()["X-WildBench-Library"] !== library || !current()) {
      throw new WorkConflict("工作库、配对作品或当前操作已变化，请回原库核对。");
    }
  }
  check();
  return { check, path: apiPrefix + itemsRoute + "/" + encodeURIComponent(id),
    headers: { ...joinedHeaders(), [intervalMatrixWorkHeader]: pairedMatrixWorkMode } };
}

export function activePairedWork(rows: readonly WorkSummary[], id: string, kind: "chart" | "matrix") {
  const matches = rows.filter(row => row.id === id);
  const row = matches[0];
  return matches.length === 1 && row.kind === kind && row.trashed === false &&
    Number.isSafeInteger(row.version) && row.version > 0 ? row : undefined;
}

function exact(item: Item, id: string, version: number, document: string): boolean {
  return item.id === id && item.body.id === id && item.body.kind === "matrix" &&
    item.version === version && item.body.document === document;
}

async function privateHead(library: string, id: string, current: () => boolean): Promise<Item> {
  const { check, path, headers } = scope(library, id, current);
  const response = await fetch(path, { headers, cache: "no-store", signal: AbortSignal.timeout(8000) });
  const body = await response.json() as Item;
  check();
  if (!response.ok || body?.id !== id || body.body?.id !== id || body.body.kind !== "matrix" ||
      typeof body.body.document !== "string" || !Number.isSafeInteger(body.version) || body.version < 1 ||
      Object.keys(body.body).length !== 3 ||
      readProtectedPairedMatrix(body.body.document).privateOrigin.source.library !== library) {
    throw new WorkConflict("无法核对原库中的专用配对作品。");
  }
  return body;
}

async function privateReceipt(library: string, item: Item, receipt: { version: number; operationId: string },
  current: () => boolean) {
  const { check, path, headers } = scope(library, item.id, current);
  if (!validId(receipt.operationId) || !Number.isSafeInteger(receipt.version) ||
      receipt.version < 1 || receipt.version > item.version) return false;
  const response = await fetch(path + "/receipt", { headers: { ...headers, "X-WildBench-Operation": receipt.operationId },
    cache: "no-store", signal: AbortSignal.timeout(8000) });
  const proof = await response.json();
  check();
  return response.ok && proof?.version === item.version && proof.acceptedVersion === receipt.version;
}

/** Same-library active directory proof before and after the private body and
 * optional acknowledgement. A trashed/detail-only item does not qualify.
 */
export async function proveStudioPairedHead(library: string, id: string, current: () => boolean,
  accept: (item: Item) => boolean = () => true, receipt?: { version: number; operationId: string }): Promise<Item> {
  const { check } = scope(library, id, current);
  const before = activePairedWork(await joinedDirectory(), id, "matrix");
  check();
  if (!before) throw new WorkConflict("配对作品不在当前活动目录。");
  const item = await privateHead(library, id, current);
  if (item.version !== before.version || !accept(item) || (receipt && !await privateReceipt(library, item, receipt, current))) {
    throw new WorkConflict("配对作品正文、活动版本或操作凭据不匹配。");
  }
  check();
  const after = activePairedWork(await joinedDirectory(), id, "matrix");
  check();
  if (after?.version !== item.version) throw new WorkConflict("配对作品已变化，请重新核对。");
  return item;
}

export function readStudioPairedItem(library: string, id: string, current = () => true) {
  return proveStudioPairedHead(library, id, current);
}

/** One PUT using the dedicated mode. All reconciliation is read-only. */
export async function submitStudioPairedItem(library: string, pending: Item, operationId: string,
  current: () => boolean, creation?: PairedGallerySource): Promise<void> {
  const { id, version, body } = pending;
  const { check, path, headers } = scope(library, id, current);
  if (body.id !== id || body.kind !== "matrix" || !validId(operationId) || !Number.isSafeInteger(version) ||
      version < 0 || version >= Number.MAX_SAFE_INTEGER || Boolean(creation) !== (version === 0) ||
      operationId.startsWith(pairedGalleryOperationPrefix) !== (version === 0)) {
    throw new PairedWriteRefused("配对目标、版本或本次操作标识无效。");
  }
  const parsed = readProtectedPairedMatrix(body.document);
  if (parsed.privateOrigin.source.library !== library || serializeProtectedPairedMatrix(parsed) !== body.document) {
    throw new PairedWriteRefused("须提交当前原库的完整规范配对正文。");
  }
  const pairedSource = creation && readPairedGallerySource(creation);
  check();
  const response = await fetch(path, { method: "PUT", headers: { ...headers, "Content-Type": "application/json" },
    cache: "no-store", signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ baseVersion: version, operationId, body: { id, kind: "matrix", document: body.document },
      ...(pairedSource && { pairedSource }) }),
  });
  check();
  if (response.ok) return;
  const problem = await response.json().catch(() => null);
  check();
  if (response.status === 403 || problem?.error === "LIBRARY_CHANGED" || [400, 413, 415, 422].includes(response.status)) {
    throw new PairedWriteRefused("工作库、配对格式或大小未通过核对，本次未写入。");
  }
  // Its conflict code can be either a definite source rejection or an
  // already accepted operation. Verify rather than retry either condition.
  throw new Error("未收到可直接确认的配对写入回执。");
}

export function prepareStudioPairedSave(library: string, base: Item, nextText: string, operationId: string,
  current = () => true): PairedAttempt<Item> {
  const { id, version } = base;
  const { check } = scope(library, id, current);
  if (base.body.kind !== "matrix" || base.body.id !== id || !validId(operationId) ||
      operationId.startsWith(pairedGalleryOperationPrefix) || !Number.isSafeInteger(version) || version < 1 ||
      version >= Number.MAX_SAFE_INTEGER) throw new WorkConflict("当前配对作品或本次编辑版本无效。");
  const previous = base.body.document;
  const before = readProtectedPairedMatrix(previous), after = readProtectedPairedMatrix(nextText);
  if (before.privateOrigin.source.library !== library || after.privateOrigin.source.library !== library) {
    throw new WorkConflict("配对作品不属于当前原库。");
  }
  assertPairedMatrixWorkUnchanged(before, after);
  const document = serializeProtectedPairedMatrix(after);
  const noop = document === previous;
  const expected = noop ? version : version + 1;
  const receipt = noop ? undefined : { version: expected, operationId };
  const pending: Item = { id, version, body: { id, kind: "matrix", document } };
  async function verify() {
    try { return await proveStudioPairedHead(library, id, current, item => exact(item, id, expected, document), receipt); }
    catch (issue) {
      check();
      throw new PairedSaveUnconfirmed("未能确认配对编辑，保留输入。只能只读核对，不重发。", { cause: issue });
    }
  }
  return pairedAttempt(async () => {
    const live = await readStudioPairedItem(library, id, current);
    if (!exact(live, id, version, previous)) {
      if (!noop && exact(live, id, expected, document)) return verify();
      throw new PairedWriteRefused("配对已另存新版本；本次输入保留，不覆盖。");
    }
    if (noop) return live;
    try { await submitStudioPairedItem(library, pending, operationId, current); }
    catch (issue) {
      check();
      if (issue instanceof PairedWriteRefused) throw issue;
    }
    return verify();
  }, verify);
}
