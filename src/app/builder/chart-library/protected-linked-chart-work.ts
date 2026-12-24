import { singleWrite, type WorkAttempt } from "../work-attempt";
import { intervalChartWorkHeader, linkedChartWorkMode, protectedLinkedChartOperationPrefix, protectedLinkedChartWorkPrefix }
  from "../../../shared/charts/chart-work-document";
import { assertProtectedLinkedUpdate, readProtectedLinkedDocument, serializeProtectedLinkedDocument }
  from "../../../shared/charts/protected-linked-document";
import { apiPrefix } from "../../../shared/import-api";
import { itemsRoute, type Item } from "../../../shared/work-items";
import { validId } from "../../../shared/work-library";
import { readActiveHead } from "../live-work-head";
import { storageDigest } from "../storage-receipts";
import { LinkedSaveUnconfirmed, LinkedWriteRefused } from "../studio/_matrix/studio-linked-work";
import { WorkConflict } from "../studio/work-client";
import { joinedHeaders } from "../work-session-headers";

export class ProtectedLinkedChartWriteRefused extends LinkedWriteRefused {}
export class ProtectedLinkedChartSaveUnconfirmed extends LinkedSaveUnconfirmed {}

function scope(library: string, id: string, stillCurrent: () => boolean) {
  function check() {
    if (!validId(library) || !validId(id) || !id.startsWith(protectedLinkedChartWorkPrefix) ||
        joinedHeaders()["X-WildBench-Library"] !== library || !stillCurrent()) {
      throw new WorkConflict("工作库、受保护档位图或当前操作已变化，请回原库核对。");
    }
  }
  check();
  return { check, path: apiPrefix + itemsRoute + "/" + encodeURIComponent(id),
    headers: { ...joinedHeaders(), [intervalChartWorkHeader]: linkedChartWorkMode } };
}

function privateInLibrary(text: string, library: string) {
  const document = readProtectedLinkedDocument(text);
  if (document.privateOrigin.source.library !== library || document.privateOrigin.nativeSource.library !== library) {
    throw new WorkConflict("档位图的两段来源不在当前原库。");
  }
  return document;
}

async function readPrivateHead(library: string, id: string, stillCurrent: () => boolean): Promise<Item> {
  const { check, path, headers } = scope(library, id, stillCurrent);
  const response = await fetch(path, { headers, cache: "no-store", signal: AbortSignal.timeout(8000) });
  const item = await response.json() as Item;
  check();
  if (!response.ok || item?.id !== id || item.body?.id !== id || item.body.kind !== "chart" ||
      typeof item.body.document !== "string" || !Number.isSafeInteger(item.version) || item.version < 1 ||
      Object.keys(item.body).length !== 3) throw new WorkConflict("未能核对原库的受保护档位图。");
  privateInLibrary(item.body.document, library);
  return item;
}

async function hasReceipt(library: string, id: string, activeVersion: number, acceptedVersion: number, operationId: string,
  stillCurrent: () => boolean): Promise<boolean> {
  const { check, path, headers } = scope(library, id, stillCurrent);
  if (!validId(operationId) || !Number.isSafeInteger(acceptedVersion) || acceptedVersion < 1 || acceptedVersion > activeVersion) return false;
  const response = await fetch(path + "/receipt", {
    headers: { ...headers, "X-WildBench-Operation": operationId, "X-WildBench-Receipt-Kind": "chart" },
    cache: "no-store", signal: AbortSignal.timeout(8000),
  });
  const receipt = await response.json();
  check();
  return response.ok && receipt?.version === activeVersion && receipt.acceptedVersion === acceptedVersion;
}

export async function proveProtectedLinkedChartHead(library: string, id: string, stillCurrent: () => boolean,
  accept: (item: Item) => boolean = () => true, receipt?: { version: number; operationId: string }): Promise<Item> {
  const { check } = scope(library, id, stillCurrent);
  const active = await readActiveHead({ library, id, kind: "chart" });
  check();
  if (!active) throw new WorkConflict("受保护档位图不在当前原库的活动目录。");
  const head = await readPrivateHead(library, id, stillCurrent);
  if (head.version !== active.version || !accept(head) ||
      (receipt && !await hasReceipt(library, id, head.version, receipt.version, receipt.operationId, stillCurrent))) {
    throw new WorkConflict("档位图正文、活动版本或原操作回执不匹配。");
  }
  check();
  const latest = await readActiveHead({ library, id, kind: "chart" });
  check();
  if (latest?.version !== head.version) throw new WorkConflict("活动档位图已变化，请重开核对。");
  return head;
}

export function readProtectedLinkedChartItem(library: string, id: string, stillCurrent = () => true): Promise<Item> {
  return proveProtectedLinkedChartHead(library, id, stillCurrent);
}

export async function submitProtectedLinkedChartItem(library: string, pending: Item, operationId: string,
  stillCurrent: () => boolean): Promise<void> {
  const { id, version, body } = pending;
  const { check, headers, path } = scope(library, id, stillCurrent);
  if (body.id !== id || body.kind !== "chart" || !validId(operationId) ||
      !Number.isSafeInteger(version) || version < 0 || version >= Number.MAX_SAFE_INTEGER ||
      operationId.startsWith(protectedLinkedChartOperationPrefix) !== (version === 0)) {
    throw new ProtectedLinkedChartWriteRefused("档位图的保存版本、身份或提交标识无效。");
  }
  const document = serializeProtectedLinkedDocument(privateInLibrary(body.document, library));
  check();
  const response = await fetch(path, { method: "PUT", headers: { ...headers, "Content-Type": "application/json" },
    cache: "no-store", signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ baseVersion: version, operationId, body: { id, kind: "chart", document } }),
  });
  check();
  if (response.ok) return;
  const issue = await response.json().catch(() => null);
  check();
  if (issue?.error === "LINKED_CHART_SOURCE_CONFLICT") {
    throw new ProtectedLinkedChartWriteRefused("来源矩阵、完整连线或原始绑定已变化，未写入；请回原库核对。");
  }
  if (response.status === 403 || issue?.error === "LIBRARY_CHANGED") {
    throw new ProtectedLinkedChartWriteRefused("工作库未加入或已切换，未写入。");
  }
  if ([400, 413, 415, 422].includes(response.status)) throw new ProtectedLinkedChartWriteRefused("受保护档位正文未通过核对，未写入。");
  throw new Error("未收到可核对的受保护档位图回执。");
}

function checkedEdit(library: string, base: Item, nextText: string) {
  if (!validId(base.id) || base.body.id !== base.id || base.body.kind !== "chart" ||
      !Number.isSafeInteger(base.version) || base.version < 1 || base.version >= Number.MAX_SAFE_INTEGER) {
    throw new WorkConflict("必须按受保护档位图的已保存版本编辑。");
  }
  const before = privateInLibrary(base.body.document, library);
  const after = privateInLibrary(nextText, library);
  assertProtectedLinkedUpdate(before, after);
  return serializeProtectedLinkedDocument(after);
}

/** Optional deterministic edit token, useful when a draft must be prepared
 * twice. Pending attempts should retain their token and only call verify. */
export async function protectedLinkedChartEditOperation(library: string, base: Item, nextText: string,
  stillCurrent = () => true): Promise<string> {
  const { check } = scope(library, base.id, stillCurrent);
  const raw = checkedEdit(library, base, nextText);
  const hash = await storageDigest(JSON.stringify(["protected-linked-chart-edit-v1", library, base.id, base.version, raw]));
  check();
  if (!hash) throw new WorkConflict("无法取得档位图本次编辑的稳定标识。");
  return "linked-chart-edit-" + hash;
}

/** No generic merge or ordinary save. Call verify, not a write retry, after
 * ambiguous I/O. The original chart author and both lineage hops stay frozen. */
export function prepareProtectedLinkedChartSave(library: string, base: Item, nextText: string, operationId: string,
  stillCurrent = () => true): WorkAttempt<Item> {
  const { id, version } = base;
  const { check } = scope(library, id, stillCurrent);
  if (!validId(operationId) || operationId.startsWith(protectedLinkedChartOperationPrefix)) {
    throw new WorkConflict("这不是当前受保护档位图的编辑标识。");
  }
  const previous = base.body.document;
  const raw = checkedEdit(library, base, nextText);
  const noop = raw === previous, expected = noop ? version : version + 1;
  const receipt = noop ? undefined : { version: expected, operationId };
  const pending: Item = { id, version, body: { id, kind: "chart", document: raw } };
  const matches = (item: Item, wantedVersion: number, text: string) => item.version === wantedVersion && item.body.document === text;

  async function verify() {
    try {
      return await proveProtectedLinkedChartHead(library, id, stillCurrent, item => matches(item, expected, raw), receipt);
    } catch (issue) {
      check();
      throw new ProtectedLinkedChartSaveUnconfirmed("未确认档位图保存，保留草稿。请只读核对，不会重发。", { cause: issue });
    }
  }

  return singleWrite(async () => {
    const head = await readProtectedLinkedChartItem(library, id, stillCurrent);
    if (!matches(head, version, previous)) {
      if (matches(head, expected, raw)) return verify();
      throw new WorkConflict("已保存图表版本并非本次预期，保留草稿，不覆盖。");
    }
    if (noop) return head;
    try { await submitProtectedLinkedChartItem(library, pending, operationId, stillCurrent); }
    catch (issue) { check(); if (issue instanceof ProtectedLinkedChartWriteRefused) throw issue; }
    return verify();
  }, verify);
}

/** Undo appends the confirmed preceding private body as a new revision. It
 * may not change identity or restore a competing newer head implicitly. */
export function prepareProtectedLinkedChartUndo(library: string, base: Item, preceding: Item, operationId: string,
  stillCurrent = () => true): WorkAttempt<Item> {
  if (preceding.id !== base.id || preceding.body.id !== base.id || preceding.body.kind !== "chart" ||
      !Number.isSafeInteger(preceding.version) || preceding.version < 1 || preceding.version + 1 !== base.version) {
    throw new WorkConflict("只能撤销到上一个已核对的同一图表版本。");
  }
  return prepareProtectedLinkedChartSave(library, base, preceding.body.document, operationId, stillCurrent);
}
