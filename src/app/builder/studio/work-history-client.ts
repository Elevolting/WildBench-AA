import type { WorkComparison } from "../../../shared/work-comparison";
import { apiPrefix } from "../../../shared/import-api";
import { itemsRoute } from "../../../shared/work-items";
import { validId, workRoute, type WorkSummary } from "../../../shared/work-library";
import { storageDigest } from "../storage-receipts";
import { joinedHeaders } from "../work-session-headers";
import { request } from "./work-client";

function route(kind: string, id: string) {
  if ((kind !== "matrix" && kind !== "ranking") || !validId(id)) throw new Error("请选择有效的单榜或矩阵。");
  return (kind === "matrix" ? itemsRoute : workRoute) + "/" + id;
}

function guard(library: string, active: () => boolean) {
  const headers = joinedHeaders();
  if (!library || headers["X-WildBench-Library"] !== library || !active()) {
    throw new Error("已切换工作库或作品，请回原库核对版本。");
  }
  return headers;
}

function version(value: number, head: number) {
  return Number.isSafeInteger(value) && value > 0 && value <= head;
}

export async function compareVersions(library: string, work: WorkSummary, from: number, to: number, active: () => boolean) {
  const { id, kind, version: head } = work;
  if (work.trashed || !version(head, head) || !version(from, head) || !version(to, head)) {
    throw new Error("请选择当前作品中存在的版本。");
  }
  const url = apiPrefix + route(kind, id) + "/history/" + from + "/compare/" + to;
  const response = await fetch(url, {
    headers: { ...guard(library, active), "X-WildBench-Head-Version": String(head) },
    cache: "no-store", signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("版本已变化或无法对照，请刷新工作库核对。");
  const result: WorkComparison = await response.json();
  guard(library, active);
  if (result?.library !== library || result.id !== id || result.kind !== kind || result.head !== head ||
      result.from?.version !== from || result.to?.version !== to ||
      !Array.isArray(result.rows) || !Array.isArray(result.columns)) {
    throw new Error("历史读回与选定的作品或版本不符。");
  }
  return result;
}

export interface HistoryReceipt {
  id: string;
  version: number;
  head: number;
  restoredFrom: number;
}

// A receipt, not a matching body or timestamp, proves this exact restoration.
// The same source + base + operation remain stable across explicit retries.
export async function recoverVersion(comparison: WorkComparison, active: () => boolean): Promise<HistoryReceipt> {
  const { library, id, kind, head, from: { version: targetVersion } } = comparison;
  if (!version(head, head) || !version(targetVersion, head - 1) || !Number.isSafeInteger(head + 1)) {
    throw new Error("只能恢复早于当前版本的快照。");
  }
  const path = route(kind, id);
  guard(library, active);
  const digest = await storageDigest(JSON.stringify(["history-restore-v1", library, kind, id, head, targetVersion]));
  if (!digest) throw new Error("无法核对恢复标识。");
  const operationId = "restore-" + digest;
  const expected = head + 1;
  const uncertain = "未能确认「" + id + "」的恢复结果。请留在原库核对，同一操作不会重复创建版本。";

  async function receipt() {
    const response = await fetch(apiPrefix + path + "/receipt", {
      headers: { ...guard(library, active), "X-WildBench-Operation": operationId },
      cache: "no-store", signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(uncertain);
    const found = await response.json();
    guard(library, active);
    if (!Number.isSafeInteger(found?.version) || found.version < head ||
        (found.acceptedVersion !== null && (found.acceptedVersion !== expected || found.version < expected))) {
      throw new Error(uncertain);
    }
    if (found.acceptedVersion === expected) return { id, version: expected, head: found.version, restoredFrom: targetVersion };
    if (found.version !== head) throw new Error("当前版本已变化，未核到这次恢复操作。请关闭并刷新工作库。");
    return null;
  }

  const previous = await receipt();
  if (previous) return previous;
  guard(library, active);
  try {
    await request(path + "/recover", { baseVersion: head, targetVersion, operationId }, "POST", undefined,
      () => { throw new Error(uncertain); });
  } catch {
    // The server may already have committed. Do not send a second POST here.
  }
  guard(library, active);
  const result = await receipt();
  if (!result) throw new Error(uncertain);
  return result;
}
