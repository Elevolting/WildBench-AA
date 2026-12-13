import { joinedHeaders } from "../work-session-headers";
import { stagePayload, type Transfer } from "./stage-upload";
import { apiPrefix } from "../../../shared/import-api";
import { workRoute, type WorkSummary } from "../../../shared/work-library";
import { itemsRoute, migrationRoute, normalizeDocument, type Batch, type Item, type LegacyEntry, type LegacyPlan } from "../../../shared/work-items";

export class WorkConflict extends Error {}
export class ItemListUnavailable extends Error {}

export async function request<T>(path: string, data?: unknown, method = "POST", transfer?: Transfer,
    verify?: () => void): Promise<T> {
  const headers = { ...joinedHeaders(), "Content-Type": "application/json" };
  const write = data !== undefined;
  const payload = write ? await stagePayload(JSON.stringify(data), transfer) : undefined;
  for (let attempt = 0; ; attempt++) {
    let response: Response;
    let json;
    try {
      response = await fetch(apiPrefix + path, {
        method: write ? method : "GET", headers,
        body: payload, cache: "no-store", signal: AbortSignal.timeout(8000),
      });
      json = await response.json();
    } catch (error) {
      verify?.();
      if (!attempt) continue;
      throw new Error("未收到工作库回执，请先核对已保存版本。", { cause: error });
    }
    if (response.status === 409) throw new WorkConflict("工作库已变化，未覆盖其他修改。");
    if (!write && path === itemsRoute && response.status === 503) {
      throw new ItemListUnavailable("请求未完成：" + (json.error ?? response.status));
    }
    if (!response.ok) throw new Error("请求未完成：" + (json.error ?? response.status));
    return json;
  }
}

type ImportSource = { source: string; entries: LegacyEntry[] };
export const workClient = {
  read: (id: string) => request<Item>(itemsRoute + "/" + id),
  async directory(id?: string) {
    const [works, history, singles] = await Promise.all([
      request<{ items: WorkSummary[] }>(itemsRoute), request<{ batches: Batch[] }>(migrationRoute),
      request<{ items: WorkSummary[] }>(workRoute),
    ]);
    const items = works.items;
    const target = items.find(it => it.id === id && !it.trashed) ?? items.find(it => !it.trashed);
    const current = target ? await request<Item>(itemsRoute + "/" + target.id) : null;
    return { items, rankings: singles.items, current, batches: history.batches };
  },
  preview: (input: ImportSource, transfer?: Transfer) => request<LegacyPlan>(migrationRoute + "/preview", input, "POST", transfer),
  async commit(input: ImportSource, planId: string) {
    const payload = JSON.parse(await stagePayload(JSON.stringify(input)));
    return request<Batch>(migrationRoute + "/commit", { ...payload, planId });
  },
  rollback: (id: string) => request<Batch>(migrationRoute + "/" + id + "/rollback", {}),
  raw: (id: string) => request<{ records: LegacyEntry[] }>(migrationRoute + "/" + id + "/raw"),
  history: (item: WorkSummary) => request<{ versions: { version: number; bytes: number }[] }>(route(item) + "/history"),
  recent: (item: WorkSummary) => request(route(item) + "/recent", {}),
  recover: (item: WorkSummary, targetVersion: number) => request(route(item) + "/recover",
    { baseVersion: item.version, targetVersion, operationId: crypto.randomUUID() }),
  trash: (item: WorkSummary) => request(route(item) + "/trash", { baseVersion: item.version, trashed: !item.trashed }),
  async matrixReceipt(head: Item, token: string): Promise<number | null> {
    const message = "无法核对矩阵操作与活动版本，请保留待稿并检查工作库和回收站。";
    try {
      const response = await fetch(apiPrefix + itemsRoute + "/" + encodeURIComponent(head.id) + "/receipt", {
        headers: { ...joinedHeaders(), "X-WildBench-Operation": token },
        cache: "no-store", signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(message);
      const { version, acceptedVersion } = await response.json();
      if (version !== head.version || (acceptedVersion !== null && (!Number.isSafeInteger(acceptedVersion) ||
          acceptedVersion < 2 || acceptedVersion > version))) throw new Error(message);
      return acceptedVersion;
    } catch (issue) { throw new WorkConflict(message, { cause: issue }); }
  },
  async save(item: Item, document: string, intent?: { operationId: string; verify: () => void }) {
    const body = { ...item.body, id: item.id, document: normalizeDocument(item.body.kind, document) };
    const data = await request<{ snapshot: Item; replayed?: boolean }>(itemsRoute + "/" + item.id, {
      body, baseVersion: item.version, operationId: intent?.operationId ?? crypto.randomUUID(),
    }, "PUT", undefined, intent?.verify);
    if (data.replayed) intent?.verify();
    return data.snapshot;
  },
};

function route(item: WorkSummary) {
  return (item.kind === "ranking" ? workRoute : itemsRoute) + "/" + item.id;
}
