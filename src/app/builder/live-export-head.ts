import { readActiveHead, type LiveHead } from "./live-work-head";
export type { LiveHead as ExportHead } from "./live-work-head";

// Live previews check the current work. Explicitly chosen snapshots stay pinned.
export async function verifyExportHead(scope: LiveHead, parentSignal?: AbortSignal) {
  const { id, version } = scope;
  const mismatch = "工作库或作品已变化，请刷新后核对预览。";
  if (!Number.isSafeInteger(version) || version <= 0) throw new Error(mismatch);
  let head;
  try {
    head = await readActiveHead(scope, parentSignal);
  } catch (cause) {
    parentSignal?.throwIfAborted();
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new Error(`无法核实工作库版本（${id} v${version}）。${detail}`, { cause });
  }
  parentSignal?.throwIfAborted();
  if (!head) throw new Error(mismatch);
  if (head.version !== version) {
    throw new Error(`预览是 v${version}，工作库是 v${head.version}。请刷新并核对后再导出。`);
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
