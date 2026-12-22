import { apiPrefix } from "../../../../shared/import-api";
import { intervalMatrixWorkHeader } from "../../../../shared/matrix-interval-work";
import { assertLinkedMatrixWorkSourceUnchanged, linkedGalleryOperationPrefix, linkedMatrixWorkMode,
  readLinkedMatrixWorkDocument, writeLinkedMatrixWorkDocument } from "../../../../shared/matrix-linked-work";
import { itemsRoute, type Item } from "../../../../shared/work-items";
import { validId, type WorkSummary } from "../../../../shared/work-library";
import { joinedDirectory } from "../../joined-item";
import { joinedHeaders } from "../../work-session-headers";
import { WorkConflict } from "../work-client";

export class LinkedWriteRefused extends WorkConflict {}
export class LinkedSaveUnconfirmed extends WorkConflict {}

export type LinkedAttempt<T> = { commit(): Promise<T>; verify(): Promise<T> };

/** Reconciliation intentionally never calls the write closure. Keep this attempt
 * beside the user's draft until confirmed, including after a rejected network promise. */
export function linkedAttempt<T>(commit: () => Promise<T>, verify: () => Promise<T>): LinkedAttempt<T> {
  let started: Promise<T> | undefined;
  return { commit: () => started ??= Promise.resolve().then(commit), verify };
}

function scope(library: string, id: string, stillCurrent: () => boolean) {
  function check() {
    if (!validId(library) || !validId(id) || joinedHeaders()["X-WildBench-Library"] !== library || !stillCurrent()) {
      throw new WorkConflict("工作库、档位作品或当前操作已变化，请回原库核对。");
    }
  }
  check();
  return { check, path: apiPrefix + itemsRoute + "/" + encodeURIComponent(id),
    headers: { ...joinedHeaders(), [intervalMatrixWorkHeader]: linkedMatrixWorkMode } };
}

export function activeLinkedWork(rows: readonly WorkSummary[], id: string, kind: "chart" | "matrix") {
  const matches = rows.filter(row => row.id === id);
  const row = matches[0];
  return matches.length === 1 && row.kind === kind && row.trashed === false &&
    Number.isSafeInteger(row.version) && row.version > 0 ? row : undefined;
}

function itemMatches(item: Item, id: string, version: number, text: string) {
  return item.id === id && item.body.id === id && item.body.kind === "matrix" &&
    item.version === version && item.body.document === text;
}

async function readPrivateHead(library: string, id: string, stillCurrent: () => boolean): Promise<Item> {
  const { check, path, headers } = scope(library, id, stillCurrent);
  const response = await fetch(path, { headers, cache: "no-store", signal: AbortSignal.timeout(8000) });
  const item = await response.json() as Item;
  check();
  if (!response.ok || item?.id !== id || item.body?.id !== id || item.body.kind !== "matrix" ||
      typeof item.body.document !== "string" || !Number.isSafeInteger(item.version) || item.version < 1 ||
      Object.keys(item.body).length !== 3) throw new WorkConflict("未能核对原库中的专用档位作品。");
  if (readLinkedMatrixWorkDocument(item.body.document).source.library !== library) {
    throw new WorkConflict("档位作品不属于当前原库。");
  }
  return item;
}

async function checkReceipt(library: string, item: Item, acceptedVersion: number, operationId: string,
  stillCurrent: () => boolean) {
  const { check, path, headers } = scope(library, item.id, stillCurrent);
  if (!validId(operationId) || !Number.isSafeInteger(acceptedVersion) || acceptedVersion < 1 || acceptedVersion > item.version) return false;
  const response = await fetch(path + "/receipt", { headers: { ...headers, "X-WildBench-Operation": operationId },
    cache: "no-store", signal: AbortSignal.timeout(8000) });
  const proof = await response.json();
  check();
  return response.ok && proof?.version === item.version && proof.acceptedVersion === acceptedVersion;
}

/** WorkStore may return a trashed detail. An explicit private open or proof
 * requires the same active catalog revision before and after exact body/receipt. */
export async function proveStudioLinkedHead(library: string, id: string, stillCurrent: () => boolean,
  accept: (item: Item) => boolean = () => true, receipt?: { version: number; operationId: string }): Promise<Item> {
  const { check } = scope(library, id, stillCurrent);
  const activeBefore = activeLinkedWork(await joinedDirectory(), id, "matrix");
  check();
  if (!activeBefore) throw new WorkConflict("档位作品不在当前活动目录。");
  const head = await readPrivateHead(library, id, stillCurrent);
  if (head.version !== activeBefore.version || !accept(head) ||
      (receipt && !await checkReceipt(library, head, receipt.version, receipt.operationId, stillCurrent))) {
    throw new WorkConflict("档位作品的正文、活动版本或操作凭据不匹配。");
  }
  check();
  const activeAfter = activeLinkedWork(await joinedDirectory(), id, "matrix");
  check();
  if (activeAfter?.version !== head.version) throw new WorkConflict("档位作品已变化，请重开核对。");
  return head;
}

export function readStudioLinkedItem(library: string, id: string, stillCurrent = () => true): Promise<Item> {
  return proveStudioLinkedHead(library, id, stillCurrent);
}

/** Never delegates to ordinary save/staging/retry. A failure after PUT leaves
 * proof to the caller via only a new read of the active head and receipt. */
export async function submitStudioLinkedItem(library: string, pending: Item, operationId: string,
  stillCurrent: () => boolean): Promise<void> {
  const { id, version, body } = pending;
  const { check, headers, path } = scope(library, id, stillCurrent);
  if (body.id !== id || body.kind !== "matrix" || !validId(operationId) || !Number.isSafeInteger(version) ||
      version < 0 || version >= Number.MAX_SAFE_INTEGER || operationId.startsWith(linkedGalleryOperationPrefix) !== (version === 0)) {
    throw new LinkedWriteRefused("档位作品的标识、来源或保存版本无效。");
  }
  const parsed = readLinkedMatrixWorkDocument(body.document);
  if (parsed.source.library !== library) throw new LinkedWriteRefused("档位作品不属于原库，未写入。");
  const document = writeLinkedMatrixWorkDocument(parsed);
  check();
  const response = await fetch(path, { method: "PUT", headers: { ...headers, "Content-Type": "application/json" },
    cache: "no-store", signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ baseVersion: version, operationId, body: { id, kind: "matrix", document } }),
  });
  check();
  if (response.ok) return;
  const issue = await response.json().catch(() => null);
  check();
  if (issue?.error === "LINKED_MATRIX_SOURCE_CONFLICT") {
    throw new LinkedWriteRefused("原始整组档位或绑定已变化；未写入。请在原库核对。");
  }
  if (response.status === 403 || issue?.error === "LIBRARY_CHANGED") {
    throw new LinkedWriteRefused("工作库未加入或已切换，未写入。");
  }
  if ([400, 413, 415, 422].includes(response.status)) {
    throw new LinkedWriteRefused("档位作品格式或大小未通过核对，未写入。");
  }
  throw new Error("未收到可核对的档位保存回执。");
}

/** Freeze an existing head, validated full private candidate and a caller's
 * stable operation ID. No transport action takes place during preparation. */
export function prepareStudioLinkedSave(library: string, base: Item, nextText: string, operationId: string,
  stillCurrent = () => true): LinkedAttempt<Item> {
  const { id, version } = base;
  const { check } = scope(library, id, stillCurrent);
  const previous = base.body.document;
  if (base.body.id !== id || base.body.kind !== "matrix" || !validId(operationId) ||
      operationId.startsWith(linkedGalleryOperationPrefix) || !Number.isSafeInteger(version) ||
      version < 1 || version >= Number.MAX_SAFE_INTEGER) throw new WorkConflict("当前档位作品版本无效。");
  const before = readLinkedMatrixWorkDocument(previous);
  const after = readLinkedMatrixWorkDocument(nextText);
  if (before.source.library !== library || after.source.library !== library) throw new WorkConflict("档位作品不属于原库。");
  assertLinkedMatrixWorkSourceUnchanged(before, after);
  const raw = writeLinkedMatrixWorkDocument(after);
  const noop = raw === previous;
  const expectedVersion = noop ? version : version + 1;
  const pending: Item = { id, version, body: { id, kind: "matrix", document: raw } };
  const receipt = noop ? undefined : { version: expectedVersion, operationId };
  async function verify() {
    try {
      return await proveStudioLinkedHead(library, id, stillCurrent, item => itemMatches(item, id, expectedVersion, raw), receipt);
    } catch (issue) {
      check();
      throw new LinkedSaveUnconfirmed("未能核实档位保存。请保留输入并只读核对，不会重发。", { cause: issue });
    }
  }
  return linkedAttempt(async () => {
    const current = await readStudioLinkedItem(library, id, stillCurrent);
    if (!itemMatches(current, id, version, previous)) {
      if (itemMatches(current, id, expectedVersion, raw)) return verify();
      throw new WorkConflict("原档位作品已另存新版本，保留本次输入，不覆盖。");
    }
    if (noop) return current;
    try { await submitStudioLinkedItem(library, pending, operationId, stillCurrent); }
    catch (issue) {
      check();
      if (issue instanceof LinkedWriteRefused) throw issue;
    }
    return verify();
  }, verify);
}
