import { useState } from "react";
import { itemsRoute } from "../../../shared/work-items";
import type { WorkSummary } from "../../../shared/work-library";
import { activeWork } from "../work-attempt";
import { workClient, WorkConflict, request } from "./work-client";
import { WorkHistoryPanel } from "./work-history-panel";
import type { HistoryReceipt } from "./work-history-client";
import styles from "./work-hub.module.css";

type History = Awaited<ReturnType<typeof workClient.history>>["versions"];

/** History is scoped to one exact directory selection. A changed version remounts this control. */
export function CenterHistory({ target, library, run, show, check, afterRecovery, onRestore }: {
  target: WorkSummary; library: string; check: () => void;
  run: (operation: () => Promise<string>) => Promise<void>;
  show: (id: string) => Promise<void>;
  afterRecovery: (work: WorkSummary, receipt: HistoryReceipt) => Promise<void>;
  onRestore: () => void;
}) {
  const [history, setHistory] = useState<History>();
  async function readHistory() {
    setHistory(undefined);
    check();
    const { versions } = await workClient.history(target);
    check();
    if (library) {
      // A held response can describe a superseded head.
      const { items } = await request<{ items: WorkSummary[] }>(itemsRoute);
      check();
      if (activeWork(items, target.id, target.kind)?.version !== target.version ||
          versions.length !== target.version || versions.some((row, i) => row.version !== target.version - i)) {
        throw new WorkConflict("作品已变化，请刷新工作库后重新查看历史。");
      }
    }
    setHistory(versions);
    return "选择一个历史版本，恢复会另建新版本。";
  }

  async function sync(receipt: HistoryReceipt) {
    const message = `「${target.id}」已从 v${receipt.restoredFrom} 恢复为 v${receipt.version}，保留原版本。`;
    try { await afterRecovery(target, receipt); }
    catch (error) { return message + "目录未同步，请刷新原工作库核对。" + (error instanceof Error ? error.message : String(error)); }
    return message;
  }

  async function restore(from: number) {
    setHistory(undefined);
    check();
    if (library) onRestore();
    const response = await workClient.recover(target, from);
    check();
    const saved = response?.snapshot;
    if (saved?.id !== target.id || saved.body?.id !== target.id || ("kind" in saved.body ? saved.body.kind : "ranking") !== target.kind ||
        saved.version !== target.version + 1 || !Number.isSafeInteger(saved.version)) {
      throw new WorkConflict("未能核实恢复回执，请刷新原工作库核对。");
    }
    if (!library) {
      await show(target.id);
      return "已从 v" + from + " 恢复为新版本。";
    }
    return sync({ id: target.id, version: saved.version, head: saved.version, restoredFrom: from });
  }

  if (library && (target.kind === "matrix" || target.kind === "ranking")) {
    return <WorkHistoryPanel library={library} target={target} restored={receipt => {
      onRestore();
      void run(() => sync(receipt));
    }} />;
  }
  return <>
    <button type="button" id="center-history" onClick={() => run(readHistory)}>历史</button>
    {history && <div className={styles.inline}>
      {history.map(v => <button key={v.version} type="button" id={"center-version-" + v.version}
        disabled={target.version === v.version} onClick={() => run(() => restore(v.version))}>
        恢复 v{v.version} · {v.bytes} B</button>)}
    </div>}
  </>;
}
