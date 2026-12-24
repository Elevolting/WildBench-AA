import { isIntervalMatrixWorkText } from "../../../shared/matrix-interval-work";
import { readStudioMatrixItem } from "./_matrix/studio-interval-work";
import { isProtectedChartWorkText } from "../../../shared/charts/chart-work-document";
import { joinedHeaders, pinWorkVisit } from "../work-session-headers";
import { stagePayload, type Transfer } from "./stage-upload";
import { apiPrefix } from "../../../shared/import-api";
import { validId, workRoute, type WorkSnapshot, type WorkSummary } from "../../../shared/work-library";
import { itemsRoute, migrationRoute, normalizeDocument, type Batch, type Item, type LegacyEntry, type LegacyPlan } from "../../../shared/work-items";

import {WorkConflict} from "./work-conflict";
export {WorkConflict} from "./work-conflict";
export class ItemListUnavailable extends Error {}
export class WorkTrashed extends WorkConflict {
  readonly code = "INVALID";
  readonly reason = "WORK_TRASHED";
}

/** Only a joined, ordinary GET of this exact saved item can issue this challenge.
 * Keep the legacy error text for existing callers; don't infer a challenge from text. */
export class ProtectedChartDetailRequired extends Error {
  constructor(readonly library: string, readonly itemId: string, readonly code: string) { super("请求未完成：" + code); }
}

export async function request<T>(path: string, data?: unknown, method = "POST", transfer?: Transfer,
    verify?: () => void, readSignal?: AbortSignal, sendOnce?: () => void): Promise<T> {
  const headers:Record<string,string> = { ...joinedHeaders(), "Content-Type": "application/json" };
  const write = data !== undefined;
  // Cancellation is a read option only. A mutating call with an unclear
  // receipt keeps its existing protocol and operation-ID retry rules.
  if(write && readSignal)throw new TypeError("取消信号仅用于只读请求。");
  readSignal?.throwIfAborted();
  const checkVisit = write ? pinWorkVisit(headers["X-WildBench-Library"]) : undefined;
  const payload = write ? await stagePayload(JSON.stringify(data), transfer) : undefined;
  for (let attempt = 0; ; attempt++) {
    readSignal?.throwIfAborted();
    // Staging can yield. The receipt callback below may have side effects and is not a preflight check.
    sendOnce?.();
    checkVisit?.();
    let response: Response;
    let json;
    try {
      const timeout=AbortSignal.timeout(8000);
      response = await fetch(apiPrefix + path, {
        method: write ? method : "GET", headers,
        body: payload, cache: "no-store", signal: readSignal ? AbortSignal.any([readSignal,timeout]) : timeout,
      });
      json = await response.json();
    } catch (error) {
      readSignal?.throwIfAborted(); // A cancelled GET must not start its normal retry.
      verify?.();
      if (!attempt && !sendOnce) continue;
      throw new Error("未收到工作库回执，请先核对已保存版本。", { cause: error });
    }
    readSignal?.throwIfAborted();
    if (response.status === 422 && json?.error === "INVALID" && json.reason === "WORK_TRASHED") {
      throw new WorkTrashed("作品已移入回收站。请刷新目录，或从回收站还原后再打开。");
    }
    if (response.status === 409) throw new WorkConflict("工作库已变化，未覆盖其他修改。");
    if (!write && path === itemsRoute && response.status === 503) {
      throw new ItemListUnavailable("请求未完成：" + (json.error ?? response.status));
    }
    if (!response.ok) {
      const code=json?.error, library=headers["X-WildBench-Library"];
      const itemId=path.startsWith(itemsRoute+"/") ? path.slice(itemsRoute.length+1) : undefined;
      if(!write && response.status===403 && validId(library) && validId(itemId) &&
        (code==="PRIVATE_INTERVAL_CHART_REQUIRED" || code==="PRIVATE_LINKED_CHART_REQUIRED" || code==="PRIVATE_PAIRED_CHART_REQUIRED")){
        throw new ProtectedChartDetailRequired(library,itemId,code);
      }
      throw new Error("请求未完成：" + (json.error ?? response.status));
    }
    return json;
  }
}

// Only an explicit open requires this exact target. A general refresh can
// still choose the first available item when its former selection disappears.
function activeTarget(items: WorkSummary[], id: string) {
  const matches = items.filter(row => row.id === id);
  const row = matches[0];
  return matches.length === 1 && row.trashed === false && Number.isSafeInteger(row.version) && row.version > 0 &&
    (row.kind === "asset" || row.kind === "chart" || row.kind === "matrix") ? row : null;
}

type ImportSource = { source: string; entries: LegacyEntry[] };
export const workClient = {
  read: (id: string, signal?: AbortSignal) => request<Item>(itemsRoute + "/" + id, undefined, "GET", undefined, undefined, signal),
  async directory(id?: string, mode?: "exact" | "list" | "studio-exact") {
    const library = joinedHeaders()["X-WildBench-Library"];
    const verifyLibrary = pinWorkVisit(library);
    const [works, history, singles] = await Promise.all([
      request<{ items: WorkSummary[] }>(itemsRoute), request<{ batches: Batch[] }>(migrationRoute),
      request<{ items: WorkSummary[] }>(workRoute),
    ]);
    verifyLibrary();
    const result = { items: works.items, rankings: singles.items, current: null, batches: history.batches };
    if (mode === "list") return result;
    if (mode === "exact" || mode === "studio-exact") {
      if (!validId(id)) throw new WorkConflict("作品标识无效，请重新选择。");
      const target = activeTarget(works.items, id);
      if (!target) return result;

      // GET /:id can also return a trashed revision. A stale detail response
      // therefore cannot authorize editing without a second active listing.
      // Only a verified Studio handoff/explicit joined launch may use the
      // dedicated interval-work reader. General WorkCenter opens stay ordinary.
      const privateStudioMatrix = mode === "studio-exact" && target.kind === "matrix" && validId(library);
      const item = privateStudioMatrix
        ? await readStudioMatrixItem(library, id, () => joinedHeaders()["X-WildBench-Library"] === library)
        : await request<Item>(itemsRoute + "/" + id);
      verifyLibrary();
      const { items } = await request<{ items: WorkSummary[] }>(itemsRoute);
      verifyLibrary();
      const latest = activeTarget(items, id);
      if (!latest || latest.kind !== target.kind || latest.version !== target.version ||
          item?.id !== id || item.body?.id !== id || item.body.kind !== target.kind || item.version !== target.version) {
        return { ...result, items };
      }
      const protectedBox = item.body.kind === "chart" && isProtectedChartWorkText(item.body.document);
      if (protectedBox && !validId(library)) throw new WorkConflict("请先加入原工作库，再打开受保护箱线图。");
      // Exact, joined reads may validate the private work; portable input never uses this branch.
      const interval = privateStudioMatrix && isIntervalMatrixWorkText(item.body.document);
      normalizeDocument(item.body.kind, item.body.document, protectedBox || interval ? "private-work" : "ordinary");
      return { ...result, items, current: item };
    }
    const items = works.items;
    const target = items.find(it => it.id === id && !it.trashed) ?? items.find(it => !it.trashed);
    const current = target ? await request<Item>(itemsRoute + "/" + target.id) : null;
    verifyLibrary();
    return { ...result, current };
  },
  preview: (input: ImportSource, transfer?: Transfer) => request<LegacyPlan>(migrationRoute + "/preview", input, "POST", transfer),
  async commit(input: ImportSource, planId: string) {
    const check = pinWorkVisit(joinedHeaders()["X-WildBench-Library"]);
    const payload = JSON.parse(await stagePayload(JSON.stringify(input)));
    check();
    return request<Batch>(migrationRoute + "/commit", { ...payload, planId });
  },
  rollback: (id: string) => request<Batch>(migrationRoute + "/" + id + "/rollback", {}),
  raw: (id: string) => request<{ records: LegacyEntry[] }>(migrationRoute + "/" + id + "/raw"),
  history: (item: WorkSummary) => request<{ versions: { version: number; bytes: number }[] }>(route(item) + "/history"),
  recent: (item: WorkSummary) => request(route(item) + "/recent", {}),
  recover: (item: WorkSummary, targetVersion: number) => request<{ snapshot: Item | WorkSnapshot }>(route(item) + "/recover",
    { baseVersion: item.version, targetVersion, operationId: crypto.randomUUID() }),
  trash: (item: WorkSummary) => request(route(item) + "/trash", { baseVersion: item.version, trashed: !item.trashed }),
  async matrixReceipt(head: Item, token: string): Promise<{ version: number; acceptedVersion: number | null }> {
    const message = "无法核对矩阵操作与活动版本，请保留待稿并检查工作库和回收站。";
    try {
      const response = await fetch(apiPrefix + itemsRoute + "/" + encodeURIComponent(head.id) + "/receipt", {
        headers: { ...joinedHeaders(), "X-WildBench-Operation": token },
        cache: "no-store", signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(message);
      const { version, acceptedVersion } = await response.json();
      if (!Number.isSafeInteger(version) || version < head.version || (acceptedVersion !== null && (!Number.isSafeInteger(acceptedVersion) ||
          acceptedVersion < 2 || acceptedVersion > version))) throw new Error(message);
      return { version, acceptedVersion };
    } catch (issue) {
      // An unavailable or invalid proof does not establish a write conflict.
      throw new Error(message, { cause: issue });
    }
  },
  async save(item: Item, document: string, intent?: { operationId: string; modelBatch?: string; providerBatch?: string; verify: () => void; sendOnce?: true }) {
    const body = { ...item.body, id: item.id, document: normalizeDocument(item.body.kind, document) };
    const data = await request<{ snapshot: Item; replayed?: boolean }>(itemsRoute + "/" + item.id, {
      body, baseVersion: item.version, operationId: intent?.operationId ?? crypto.randomUUID(),
      ...(intent?.modelBatch ? { modelBatch: intent.modelBatch } : {}),
      ...(intent?.providerBatch !== undefined ? { providerBatch: intent.providerBatch } : {}),
    }, "PUT", undefined, intent?.verify, undefined, intent?.sendOnce ? intent.verify : undefined);
    if (data.replayed) intent?.verify();
    return data.snapshot;
  },
};

function route(item: WorkSummary) {
  return (item.kind === "ranking" ? workRoute : itemsRoute) + "/" + item.id;
}
