import { apiPrefix } from "../../../../shared/import-api";
import { intervalMatrixWorkHeader } from "../../../../shared/matrix-interval-work";
import { itemsRoute, type Item } from "../../../../shared/work-items";
import { validId } from "../../../../shared/work-library";
import { joinedDirectory } from "../../joined-item";
import { storageDigest } from "../../storage-receipts";
import { joinedHeaders } from "../../work-session-headers";
import { WorkConflict } from "../work-client";
import { activeLinkedWork, linkedAttempt, type LinkedAttempt } from "./studio-linked-work";

export class ProtectedMatrixWriteRefused extends WorkConflict {}
export class ProtectedMatrixSaveUnconfirmed extends WorkConflict {}

type Alive = () => boolean;
type Receipt = { acceptedVersion: number; operationId: string };
type Lane<T> = {
  mode: string; idPrefix: string; creationPrefix: string; conflictCode: string; label: string;
  read(wire: string): T;
  write(value: T): string;
  libraryOf(value: T): string;
  assertEdit(before: T, after: T): void;
};

/** Shared exact-read/one-write protocol for independently scoped matrix formats.
 * Ordinary work-client merging and reads are never used for the protected body. */
export function createProtectedMatrixTransport<T>(lane: Lane<T>) {
  function scope(library: string, id: string, current: Alive) {
    const check = () => {
      if (!validId(library) || !validId(id) || !id.startsWith(lane.idPrefix) ||
          joinedHeaders()["X-WildBench-Library"] !== library || !current()) {
        throw new WorkConflict("工作库、" + lane.label + "作品或本次操作已变化，请重新核对。");
      }
    };
    check();
    return { check, headers: { ...joinedHeaders(), [intervalMatrixWorkHeader]: lane.mode },
      path: apiPrefix + itemsRoute + "/" + encodeURIComponent(id) };
  }

  function own(wire: string, library: string) {
    const value = lane.read(wire);
    if (lane.libraryOf(value) !== library) throw new WorkConflict("只允许读写已加入的原工作库作品。");
    return value;
  }

  async function prove(library: string, id: string, current: Alive,
    accept: (item: Item) => boolean = () => true, receipt?: Receipt): Promise<Item> {
    const { check, headers, path } = scope(library, id, current);
    const active = activeLinkedWork(await joinedDirectory(), id, "matrix");
    check();
    if (!active) throw new WorkConflict("指定作品不在原库活动目录。");
    const response = await fetch(path, { headers, cache: "no-store", signal: AbortSignal.timeout(8000) });
    const item = await response.json() as Item;
    check();
    if (!response.ok || item?.id !== id || item.body?.id !== id || item.body.kind !== "matrix" ||
        typeof item.body.document !== "string" || Object.keys(item.body).length !== 3 || item.version !== active.version) {
      throw new WorkConflict("未能核对指定保护作品、活动版本与完整正文。");
    }
    own(item.body.document, library);
    if (!accept(item)) throw new WorkConflict("指定保护作品正文与本次操作不符。");
    if (receipt) {
      const { acceptedVersion, operationId } = receipt;
      if (!validId(operationId) || !Number.isSafeInteger(acceptedVersion) || acceptedVersion < 1 || acceptedVersion > item.version) {
        throw new WorkConflict("回执目标无效。");
      }
      const received = await fetch(path + "/receipt", { cache: "no-store", signal: AbortSignal.timeout(8000),
        headers: { ...headers, "X-WildBench-Operation": operationId } });
      const proof = await received.json();
      check();
      if (!received.ok || proof?.version !== item.version || proof.acceptedVersion !== acceptedVersion) {
        throw new WorkConflict("原操作的回执与活动版本不符。");
      }
    }
    const latest = activeLinkedWork(await joinedDirectory(), id, "matrix");
    check();
    if (latest?.version !== item.version) throw new WorkConflict("作品活动版本已变化，请重新读回。");
    return item;
  }

  function read(library: string, id: string, current: Alive = () => true) { return prove(library, id, current); }

  async function submit(library: string, item: Item, operationId: string, current: Alive): Promise<void> {
    const { id, version, body } = item, { check, headers, path } = scope(library, id, current);
    if (body.id !== id || body.kind !== "matrix" || !validId(operationId) || !Number.isSafeInteger(version) ||
        version < 0 || version >= Number.MAX_SAFE_INTEGER || operationId.startsWith(lane.creationPrefix) !== (version === 0)) {
      throw new ProtectedMatrixWriteRefused("目标、原版本或操作标识无效，没有写入。");
    }
    const document = lane.write(own(body.document, library));
    check();
    const response = await fetch(path, { method: "PUT", cache: "no-store", signal: AbortSignal.timeout(8000),
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ baseVersion: version, operationId, body: { id, kind: "matrix", document } }) });
    check();
    if (response.ok) return;
    const issue = await response.json().catch(() => null);
    check();
    if (issue?.error === lane.conflictCode) {
      throw new ProtectedMatrixWriteRefused("原图、原始绑定或框选已变化，没有写入，请重新核对。");
    }
    if (response.status === 403 || issue?.error === "LIBRARY_CHANGED") {
      throw new ProtectedMatrixWriteRefused("工作库未加入或已切换，没有写入。");
    }
    if ([400, 413, 415, 422].includes(response.status)) {
      throw new ProtectedMatrixWriteRefused(lane.label + "格式未通过核对，没有写入。");
    }
    throw new Error("未收到可核对的保存回执。");
  }

  function checked(library: string, base: Item, nextWire: string) {
    if (base.body.id !== base.id || base.body.kind !== "matrix" || !Number.isSafeInteger(base.version) ||
        base.version < 1 || base.version >= Number.MAX_SAFE_INTEGER) throw new WorkConflict("必须从明确已保存版本开始编辑。");
    const old = own(base.body.document, library), next = own(nextWire, library);
    lane.assertEdit(old, next);
    return lane.write(next);
  }

  async function editOperation(library: string, base: Item, nextWire: string, current: Alive = () => true) {
    const { check } = scope(library, base.id, current);
    const raw = checked(library, base, nextWire);
    const digest = await storageDigest(JSON.stringify(["studio-protected-matrix-edit-v1", lane.mode, library, base.id, base.version, raw]));
    check();
    if (!digest) throw new WorkConflict("无法核对本次编辑的稳定操作标识。");
    return "studio-matrix-edit-" + digest;
  }

  function prepareSave(library: string, base: Item, nextWire: string, operationId: string, current: Alive = () => true): LinkedAttempt<Item> {
    const { id, version, body } = base, { check } = scope(library, id, current);
    if (!validId(operationId) || operationId.startsWith(lane.creationPrefix)) throw new WorkConflict("原值编辑操作标识无效。");
    const previous = body.document, next = checked(library, base, nextWire), noop = next === previous;
    const expected = noop ? version : version + 1;
    const matches = (item: Item, v: number, raw: string) => item.version === v && item.body.document === raw;
    async function verify() {
      try {
        return await prove(library, id, current, head => matches(head, expected, next),
          noop ? undefined : { acceptedVersion: expected, operationId });
      } catch (cause) {
        check();
        throw new ProtectedMatrixSaveUnconfirmed("本次保存未能核实，保留输入；只核对原操作，不会再发送。", { cause });
      }
    }
    return linkedAttempt(async () => {
      const head = await read(library, id, current);
      if (!matches(head, version, previous)) {
        if (!noop && matches(head, expected, next)) return verify();
        throw new WorkConflict("活动作品已变化，保留草稿，不覆盖。");
      }
      if (noop) return head;
      try { await submit(library, { id, version, body: { id, kind: "matrix", document: next } }, operationId, current); }
      catch (problem) { check(); if (problem instanceof ProtectedMatrixWriteRefused) throw problem; }
      return verify();
    }, verify);
  }

  return { prove, read, submit, editOperation, prepareSave };
}
