import type { JsonValue } from "../../shared/document-json";
import { apiPrefix } from "../../shared/import-api";
import { itemsRoute } from "../../shared/work-items";
import { object, validId, workHeadHeader, workRoute } from "../../shared/work-library";
import { activeWork } from "./work-attempt";
import { joinedHeaders, pinWorkDestination } from "./work-session-headers";
import { WorkConflict } from "./studio/work-conflict";

export type LiveHead = { library: string; kind: "ranking" | "matrix" | "chart"; id: string; version: number };

function readHeadRow(row: JsonValue) {
  if (!object(row) || !validId(row.id) || typeof row.version !== "number" ||
      typeof row.trashed !== "boolean" || typeof row.kind !== "string") {
    throw new TypeError("工作库回复缺少有效的作品标识、版本、类型或回收站状态。");
  }
  return { id: row.id, version: row.version, trashed: row.trashed, kind: row.kind };
}

/** Check just one visible work, with the same access rules as its full directory. */
export async function readActiveHead({ library, kind, id }: Omit<LiveHead, "version">, parentSignal?: AbortSignal) {
  parentSignal?.throwIfAborted();
  const current = pinWorkDestination(library);
  const mismatch = "工作库或作品已变化，请刷新后核对预览。";
  if (!validId(library) || !current() || !validId(id) ||
      (kind !== "ranking" && kind !== "matrix" && kind !== "chart")) throw new WorkConflict(mismatch);
  const timeout = AbortSignal.timeout(7000);
  const signal = parentSignal ? AbortSignal.any([parentSignal, timeout]) : timeout;
  const response = await fetch(apiPrefix + (kind === "ranking" ? workRoute : itemsRoute), {
    method: "GET", headers: { ...joinedHeaders(), [workHeadHeader]: id }, cache: "no-store", signal,
  });
  if (!response.ok) throw new Error(`核对作品 ${id} 失败，HTTP ${response.status}，${await response.text()}`);
  const data: JsonValue = await response.json();
  signal.throwIfAborted();
  if (!current()) throw new WorkConflict(mismatch);
  if (!object(data) || !Array.isArray(data.items)) throw new TypeError("工作库回复缺少作品列表。");
  return activeWork(data.items.map(readHeadRow), id, kind);
}
