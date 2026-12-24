import type { PendingIntervalReceipt } from "./joined-matrices";
import styles from "../../builder.module.css";

const verb = { edit: "保存", create: "新建副本", undo: "撤销", redo: "重做" } as const;

export function IntervalReceiptNotice({ pending, busy, verify, download, abandon }: {
  pending: PendingIntervalReceipt; busy: boolean;
  verify(): void | Promise<void>; download(): void; abandon(): void;
}) {
  return <section id="studio-interval-receipt-pending" data-work-id={pending.targetId} data-base-version={pending.baseVersion}
    className={styles.error} aria-label="区间操作待核对">
    <p>上次{verb[pending.action]}的结果尚未核对。仅检查原操作和该作品的活动版本，不会重发或另建。</p>
    <button id="studio-interval-verify-operation" type="button" disabled={busy} className={styles.presetApplyBtn}
      onClick={() => { void verify(); }}>只读核对本次操作</button>
    <button id="studio-interval-download-pending" type="button" disabled={busy}
      className={styles.chipBtn} onClick={download}>下载待核对区间 JSON</button>
    <button id="studio-interval-abandon-operation" type="button" disabled={busy}
      className={styles.chipBtn} onClick={abandon}>放弃核对并重新读回</button>
  </section>;
}
