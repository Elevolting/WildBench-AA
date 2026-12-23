import { apiPrefix } from "../../../shared/import-api";
import { itemsRoute } from "../../../shared/work-items";
import { validId, workRoute, type WorkSummary } from "../../../shared/work-library";
import { joinedHeaders } from "../work-session-headers";

export type ExportHead = { library: string; kind: "ranking" | "matrix" | "chart"; id: string; version: number };

// A successful save receipt is not a statement about the current head. Only
// live Studio and chart outputs need this check; explicitly chosen snapshots stay pinned.
export async function verifyExportHead({ library, kind, id, version }: ExportHead, parentSignal?: AbortSignal) {
  parentSignal?.throwIfAborted();
  const headers = joinedHeaders();
  const mismatch = "工作库或作品已变化，请刷新后核对预览。";
  if (!validId(library) || headers["X-WildBench-Library"] !== library || !validId(id) ||
      !Number.isSafeInteger(version) || version <= 0 ||
      (kind !== "ranking" && kind !== "matrix" && kind !== "chart")) throw new Error(mismatch);
  let rows: WorkSummary[];
  try {
    const timeout=AbortSignal.timeout(7000);
    const signal=parentSignal?AbortSignal.any([parentSignal,timeout]):timeout;
    const response = await fetch(apiPrefix + (kind === "ranking" ? workRoute : itemsRoute), {
      headers, cache: "no-store", signal,
    });
    if (!response.ok) throw new Error("directory unavailable");
    const { items }: { items: WorkSummary[] } = await response.json();
    rows = items.filter(row => row.id === id);
  } catch (cause) {
    parentSignal?.throwIfAborted();
    throw new Error("无法核实工作库版本，请检查连接后重试。", { cause });
  }
  if (joinedHeaders()["X-WildBench-Library"] !== library || rows.length !== 1 || rows[0].kind !== kind ||
      rows[0].trashed !== false || !Number.isSafeInteger(rows[0].version) || rows[0].version <= 0) throw new Error(mismatch);
  if (rows[0].version !== version) {
    throw new Error(`预览是 v${version}，工作库是 v${rows[0].version}。请刷新并核对后再导出。`);
  }
}

// Keep clipboard.write inside the user gesture. Resolve the data only after
// checking the same preview and work; never copy an unverified fallback.
export async function copyExportText(text: string, verify?: () => Promise<void>) {
  if (!verify) return navigator.clipboard.writeText(text);
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
    await verify();
    return navigator.clipboard.writeText(text);
  }
  const blob = verify().then(() => new Blob([text], { type: "text/plain" }));
  const write = navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
  await Promise.all([blob, write]);
}
