import { apiPrefix } from "../../../../shared/import-api";
import { intervalMatrixWorkHeader } from "../../../../shared/matrix-interval-work";
import { rawMetricMatrixOperationPrefix, rawMetricMatrixWorkMode, rawMetricMatrixWorkPrefix } from "../../../../shared/matrix-raw-metric-work";
import { assertRawMetricMatrixWorkUnchanged, readRawMetricMatrixWorkDocument, writeRawMetricMatrixWorkDocument }
  from "../../../../shared/charts/raw-metric-matrix-work";
import { itemsRoute, type Item } from "../../../../shared/work-items";
import { validId } from "../../../../shared/work-library";
import { joinedDirectory } from "../../joined-item";
import { storageDigest } from "../../storage-receipts";
import { joinedHeaders } from "../../work-session-headers";
import { activeLinkedWork, linkedAttempt, type LinkedAttempt } from "./studio-linked-work";
import { WorkConflict } from "../work-client";

export class RawMetricWriteRefused extends WorkConflict {}
export class RawMetricSaveUnconfirmed extends WorkConflict {}

function scope(library: string, id: string, stillCurrent: () => boolean) {
  const check = () => {
    if (!validId(library) || !validId(id) || !id.startsWith(rawMetricMatrixWorkPrefix) ||
        joinedHeaders()["X-WildBench-Library"] !== library || !stillCurrent()) {
      throw new WorkConflict("原工作库、原值作品或此次操作已经变化，请重新核对。");
    }
  };
  check();
  return { check, headers: { ...joinedHeaders(), [intervalMatrixWorkHeader]: rawMetricMatrixWorkMode },
    path: apiPrefix + itemsRoute + "/" + encodeURIComponent(id) };
}

function own(wire: string, library: string) {
  const document = readRawMetricMatrixWorkDocument(wire);
  if (document.source.library !== library) throw new WorkConflict("原值作品不属于已加入的原工作库。");
  return document;
}

async function detail(library: string, id: string, current: () => boolean): Promise<Item> {
  const { check, headers, path } = scope(library, id, current);
  const result = await fetch(path, { headers, cache: "no-store", signal: AbortSignal.timeout(8000) });
  const item = await result.json() as Item;
  check();
  if (!result.ok || item?.id !== id || item.body?.id !== id || item.body.kind !== "matrix" ||
      !Number.isSafeInteger(item.version) || item.version < 1 || typeof item.body.document !== "string" ||
      Object.keys(item.body).length !== 3) throw new WorkConflict("未能核对原库中的专用原值作品。");
  own(item.body.document, library);
  return item;
}

async function received(library: string, item: Item, version: number, operationId: string, current: () => boolean) {
  const { check, headers, path } = scope(library, item.id, current);
  if (!validId(operationId) || !Number.isSafeInteger(version) || version < 1 || version > item.version) return false;
  const res = await fetch(path + "/receipt", { headers: { ...headers, "X-WildBench-Operation": operationId },
    cache: "no-store", signal: AbortSignal.timeout(8000) });
  const reply = await res.json();
  check();
  return res.ok && reply?.version === item.version && reply.acceptedVersion === version;
}

/** Require two matching active listings around the private body and any receipt.
 * A generic direct detail can include trashed records; it is never used here. */
export async function proveStudioRawMetricHead(library: string, id: string, current: () => boolean,
  accept: (item: Item) => boolean = () => true, receipt?: { version: number; operationId: string }): Promise<Item> {
  const { check } = scope(library, id, current);
  const active = activeLinkedWork(await joinedDirectory(), id, "matrix");
  check();
  if (!active) throw new WorkConflict("原值作品不在原库活动目录。");
  const item = await detail(library, id, current);
  if (item.version !== active.version || !accept(item) ||
      (receipt && !await received(library, item, receipt.version, receipt.operationId, current))) {
    throw new WorkConflict("原值作品正文、活动版本或回执不匹配。");
  }
  const latest = activeLinkedWork(await joinedDirectory(), id, "matrix");
  check();
  if (latest?.version !== item.version) throw new WorkConflict("活动原值作品已变化，请重开核对。");
  return item;
}

export function readStudioRawMetricItem(library: string, id: string, current = () => true): Promise<Item> {
  return proveStudioRawMetricHead(library, id, current);
}

export async function submitStudioRawMetricItem(library: string, item: Item, operationId: string,
  current: () => boolean): Promise<void> {
  const { id, version, body } = item;
  const { check, path, headers } = scope(library, id, current);
  if (body.id !== id || body.kind !== "matrix" || !validId(operationId) || !Number.isSafeInteger(version) ||
      version < 0 || version >= Number.MAX_SAFE_INTEGER || operationId.startsWith(rawMetricMatrixOperationPrefix) !== (version === 0)) {
    throw new RawMetricWriteRefused("私有原值作品、活动版本或操作标识无效。");
  }
  const document = writeRawMetricMatrixWorkDocument(own(body.document, library));
  check();
  const response = await fetch(path, { method: "PUT", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ baseVersion: version, operationId, body: { id, kind: "matrix", document } }),
    cache: "no-store", signal: AbortSignal.timeout(8000) });
  check();
  if (response.ok) return;
  const reply = await response.json().catch(() => null);
  check();
  if (reply?.error === "RAW_METRIC_MATRIX_SOURCE_CONFLICT") throw new RawMetricWriteRefused("原图、原始行列或所选原值已变化，未写入。");
  if (response.status === 403 || reply?.error === "LIBRARY_CHANGED") throw new RawMetricWriteRefused("工作库未加入或已切换，未写入。");
  if ([400, 413, 415, 422].includes(response.status)) throw new RawMetricWriteRefused("私有原值格式未通过核对，未写入。");
  throw new Error("未收到可核对的原值作品回执。");
}

function checked(library: string, base: Item, nextWire: string) {
  if (base.body.id !== base.id || base.body.kind !== "matrix" || !Number.isSafeInteger(base.version) ||
      base.version < 1 || base.version >= Number.MAX_SAFE_INTEGER) throw new WorkConflict("编辑须从已保存的专用原值版本开始。");
  const before = own(base.body.document, library), next = own(nextWire, library);
  assertRawMetricMatrixWorkUnchanged(before, next);
  return writeRawMetricMatrixWorkDocument(next);
}

export async function rawMetricEditOperation(library: string, base: Item, nextWire: string, current = () => true) {
  const { check } = scope(library, base.id, current);
  const raw = checked(library, base, nextWire);
  const digest = await storageDigest(JSON.stringify(["studio-raw-metric-edit-v1", library, base.id, base.version, raw]));
  check();
  if (!digest) throw new WorkConflict("无法取得本次原值编辑的稳定标识。");
  return "studio-raw-metric-edit-" + digest;
}

export function prepareStudioRawMetricSave(library: string, base: Item, nextWire: string, operationId: string,
  current = () => true): LinkedAttempt<Item> {
  const { id, version } = base;
  const { check } = scope(library, id, current);
  if (!validId(operationId) || operationId.startsWith(rawMetricMatrixOperationPrefix)) throw new WorkConflict("原值编辑标识无效。");
  const previous = base.body.document, next = checked(library, base, nextWire);
  const noop = previous === next, expected = noop ? version : version + 1;
  const matches = (item: Item, v: number, raw: string) => item.version === v && item.body.document === raw;

  async function verify() {
    try {
      const receipt = noop ? undefined : { version: expected, operationId };
      return await proveStudioRawMetricHead(library, id, current, item => matches(item, expected, next), receipt);
    } catch (cause) {
      check();
      throw new RawMetricSaveUnconfirmed("未能核实私有原值保存；保留草稿并只读核对，不会重发。", { cause });
    }
  }

  return linkedAttempt(async () => {
    const head = await readStudioRawMetricItem(library, id, current);
    if (!matches(head, version, previous)) {
      if (!noop && matches(head, expected, next)) return verify();
      throw new WorkConflict("活动原值版本已变化，保留草稿，不覆盖。");
    }
    if (noop) return head;
    try { await submitStudioRawMetricItem(library, { id, version, body: { id, kind: "matrix", document: next } }, operationId, current); }
    catch (error) { check(); if (error instanceof RawMetricWriteRefused) throw error; }
    return verify();
  }, verify);
}
