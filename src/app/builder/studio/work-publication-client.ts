import { apiPrefix } from "../../../shared/import-api";
import { recomputePublication, type PublicationIndex, type PublicationRecord } from "../../../shared/matrix-publication-snapshot";
import { itemsRoute } from "../../../shared/work-items";
import type { RankingPublicationSnapshot } from "../../../shared/ranking-publication-snapshot";
import { sameDocumentValue } from "../../../shared/document-json";
import { workRoute, validId, type WorkSummary } from "../../../shared/work-library";
import { storageDigest } from "../storage-receipts";
import { joinedHeaders } from "../work-session-headers";

function version(n: number) {
  return Number.isSafeInteger(n) && n > 0;
}

export function publicationClient(library: string, work: WorkSummary, active: () => boolean) {
  const { id, version: head } = work;
  const base = apiPrefix + (work.kind === "ranking" ? workRoute : itemsRoute) + "/" + id;
  const url = base + "/publications";
  const mismatch = "发布记录与作品或版本不符，请回原工作库核对。";
  function guard() {
    const headers = joinedHeaders();
    if (!library || headers["X-WildBench-Library"] !== library || !active() ||
        !validId(id) || (work.kind !== "matrix" && work.kind !== "ranking") || work.trashed || !version(head)) throw new Error(mismatch);
    return headers;
  }
  async function get(path: string, route = url) {
    const response = await fetch(route + path, { headers: guard(), cache: "no-store", signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error("无法读取发布记录，请刷新工作库。");
    const data = await response.json();
    guard();
    if (data?.library !== library || data.id !== id) throw new Error(mismatch);
    return data;
  }
  async function preview(): Promise<RankingPublicationSnapshot> {
    if (work.kind !== "ranking") throw new Error(mismatch);
    const result = await get("/publication-preview/" + head, base);
    const snapshot = result.snapshot;
    if (result.version !== head || snapshot?.kind !== "ranking" ||
        result.digest !== await storageDigest(JSON.stringify(snapshot))) throw new Error(mismatch);
    guard();
    recomputePublication(snapshot);
    return snapshot;
  }
  async function list() {
    const { versions }: PublicationIndex = await get("");
    if (!Array.isArray(versions) || versions.some((v, i) => !version(v) || v > head || (i > 0 && v >= versions[i - 1]))) {
      throw new Error("发布目录已变化，请刷新工作库后重选作品。");
    }
    return versions;
  }
  async function read(v: number) {
    if (!version(v) || v > head) throw new Error(mismatch);
    const record: PublicationRecord = await get("/" + v);
    const { snapshot, digest } = record;
    if (snapshot?.kind !== work.kind || record.version !== v || !digest || digest !== await storageDigest(JSON.stringify(snapshot))) {
      throw new Error("快照版本或摘要不符，未展示该记录。");
    }
    guard();
    const scores = recomputePublication(snapshot);
    if (scores.length !== snapshot.rows.length || scores.some((score, i) =>
      !Number.isFinite(score) || score !== snapshot.rows[i].weightedScore)) {
      throw new Error("快照原值与综合分不一致，未展示该记录。");
    }
    return record;
  }
  async function save(review?: RankingPublicationSnapshot, includePublicSources = false) {
    if (work.kind === "ranking" && (!review || (includePublicSources && !review.citations.length))) throw new Error(mismatch);
    const request = work.kind === "ranking" ? { baseVersion: head, includePublicSources } : { baseVersion: head };
    // One explicit POST. An interrupted response is not permission to publish again.
    const headers = { ...guard(), "Content-Type": "application/json" };
    const response = await fetch(url, {
      method: "POST", headers, body: JSON.stringify(request), cache: "no-store", signal: AbortSignal.timeout(10000),
    }).catch(() => null);
    guard();
    if (response && response.status >= 400 && response.status < 500) {
      throw new Error(response.status === 409 ? "当前版本已变化，请刷新工作库后重新选择。"
        : "无法保存。请核对工作库、稳定行列 ID 与可计分的发布名单。");
    }
    try {
      // Only the exact persisted version, with digest and scores checked, can be displayed as saved.
      const result = await read(head);
      if (work.kind === "ranking" && review && !sameDocumentValue(result.snapshot, {
        ...review, includePublicSources, citations: includePublicSources ? review.citations : [],
      })) throw new Error(mismatch);
      return result;
    } catch (cause) {
      throw new Error("暂未核实 v" + head + " 的发布结果。请刷新发布目录后再核对。", { cause });
    }
  }
  return { list, read, save, preview };
}
