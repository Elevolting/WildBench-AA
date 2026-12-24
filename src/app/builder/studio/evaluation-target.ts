import { apiPrefix } from "../../../shared/import-api";
import { parseSnapshot, validId, workRoute, type WorkSummary } from "../../../shared/work-library";
import { joinedHeaders } from "../work-session-headers";

export async function readEvaluationTarget(library: string, target: WorkSummary, signal: AbortSignal) {
  const { id, version } = target;
  function verify() {
    signal.throwIfAborted();
    if (!library || joinedHeaders()["X-WildBench-Library"] !== library ||
        !validId(id) || target.kind !== "ranking" || target.trashed !== false ||
        !Number.isSafeInteger(version) || version < 1) {
      throw new Error("请重新选择工作库和目标单榜。");
    }
  }
  async function get(path: string) {
    verify();
    const response = await fetch(apiPrefix + workRoute + path, {
      headers: joinedHeaders(), cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    });
    if (!response.ok) throw new Error("无法读取目标单榜。");
    const value = await response.json();
    verify();
    return value;
  }

  const work = parseSnapshot(await get("/" + encodeURIComponent(id)));
  // The detail route also returns recycled works. Recheck the active catalog.
  const { items }: { items: WorkSummary[] } = await get("");
  verify();
  const found = items.filter(item => item.id === id);
  if (work.id !== id || work.version !== version || found.length !== 1 ||
      found[0].kind !== "ranking" || found[0].trashed !== false || found[0].version !== version) {
    throw new Error("目标单榜或版本已变化，请刷新目录。");
  }
  return work;
}
