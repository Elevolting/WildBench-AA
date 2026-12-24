import { type RefObject, useState } from "react";
import { onBoardAction } from "../../board-action";
import { IntervalReceiptNotice } from "./studio-interval-receipt-notice";
import { type MatrixWrite } from "./studio-matrix-session";
import { serializeMatrixDraft } from "../../matrix-store";
import { downloadJson } from "../../download-json";
import type { useMatrixPasteDrafts } from "./studio-matrix-paste-drafts";
import { PendingFigureNotice } from "../studio-figure-recovery";
import styles from "../../builder.module.css";
import type { MatrixEditorState } from "./matrix-editor-state";

export function MatrixNotices({ view, writes, pasteDrafts, originalCellAction, modelColorsError }: {
  view: MatrixEditorState; writes: RefObject<Map<string | null, MatrixWrite>>;
  pasteDrafts: ReturnType<typeof useMatrixPasteDrafts>; originalCellAction: RefObject<HTMLButtonElement | null>;
  modelColorsError: string;
}) {
  const { session, docs, partials, intervalReceipt, switching } = view;
  const { joined, draftId, saved, error, recovery, conflict, saveStatus,
    cellFiles, cells, review, openCell, discardCell, retryCell } = session;
  const { directory, missing, removed, creating, restoringDraft, notice, setNotice, matrixPasteWarnings, paste,
    openMatrix, changeJoined, discardRecovery, restoreMatrixCopy } = docs;
  const unreadableList = recovery.unreadable?.raw;
  const [retryingOperation, setRetryingOperation] = useState<string>();
  return <>
    {error && <p id="studio-matrix-error" className={styles.error} role="alert">{error}</p>}
    {directory.issue && <p className={styles.error} role="alert">读取矩阵作品列表失败。{directory.issue}</p>}
    {modelColorsError && <p id="studio-matrix-model-colors-error" className={styles.error} role="alert">{modelColorsError}</p>}
    {joined && intervalReceipt && <IntervalReceiptNotice pending={intervalReceipt} busy={switching}
      verify={() => changeJoined(() => joined.verifyPendingIntervalReceipt())}
      download={() => downloadJson(intervalReceipt.wire, "interval-pending-v3.json")}
      abandon={() => {
        if (window.confirm("可能已保存了这次操作。放弃此页待核对记录，只重新读取工作库中的活动版本吗？")) {
          void changeJoined(() => joined.abandonPendingIntervalReceipt());
        }
      }} />}
    {conflict && !removed && !intervalReceipt && (
      <button type="button" id="studio-matrix-reload-draft" className={styles.chipBtn} onClick={() => openMatrix(draftId)}>
        读取最新草稿
      </button>
    )}
    {recovery.issue && <p id="studio-matrix-recovery-warning" className={styles.error} role="alert">
      {recovery.issue}
      {recovery.unreadable && "新待保存稿仅保留在当前页面内存中，刷新或关闭前请及时下载或保存为独立副本。"}
      {typeof unreadableList === "string" && (
        <button type="button" id="studio-matrix-export-recovery-list" className={styles.chipBtn}
          onClick={() => downloadJson(unreadableList, "matrix-recovery-list.json")}>
          下载清单原文
        </button>
      )}
    </p>}
    <PendingFigureNotice recovery={session.figures} saved={saved.draft.presentation?.figureStyle}
      busy={Boolean(switching || missing || removed || saved.issue || partials.hasDraft || cellFiles.length ||
        recovery.files.length || paste.text.trim() || (saveStatus.state === "failed" && !session.failedFigure))}
      retry={item => session.applyFigure(item.intent.after ?? undefined, item)} clear={session.clearFigure} />
    {cells.issue && <div className={styles.error} role="alert" id="studio-matrix-cell-warning">
      {cells.issue}
      {cells.unmatched.map((file, i) => <div className={styles.actions} key={file.entry.operation.operationId}>
        <span>v{file.entry.operation.baseVersion} · {file.entry.original ?? "缺测"} → {file.entry.target ?? "缺测"}</span>
        <button type="button" className={styles.chipBtn} id={`studio-matrix-download-unmatched-${i}`}
          onClick={() => downloadJson(file.text, "matrix-cell-change.json")}>下载未匹配的数值记录 {i + 1}</button>
        <button type="button" className={styles.chipBtn} id={`studio-matrix-dismiss-unmatched-${i}`} disabled={switching}
          onClick={onBoardAction(() => {
            if (window.confirm("只清除这条本机暂存？清除后无法找回，建议先下载数值记录。原表不会改变。")) discardCell(file);
          })}>清除本条暂存</button>
      </div>)}
    </div>}
    {cellFiles.map((file, index) => {
      const { row, column, original, target, operation } = file.entry;
      const retryingHere = retryingOperation === operation.operationId;
      const r = file.draft.rowIds!.indexOf(row);
      const c = file.draft.columnIds!.indexOf(column);
      return <div key={operation.operationId} className={styles.error} id={`studio-matrix-pending-${index}`}
        data-work-id={operation.id} data-version={operation.baseVersion} data-row-id={row} data-column-id={column}>
        <span>待核对 · v{operation.baseVersion} · {file.draft.spec.rows[r].name} / {file.draft.spec.measures[c].label}：
          原值 {original ?? "缺测"}，待保存 {target ?? "缺测"}。{file.issue}</span>
        <button type="button" id={`studio-matrix-export-unsaved-${index}`} className={styles.chipBtn}
          onClick={() => downloadJson(serializeMatrixDraft(file.draft), "matrix-draft-unsaved.json")}>下载未保存稿</button>
        {/* Restoring the second row can put Retry under the same pointer. */}
        {review === file ?
          <button type="button" id={`studio-matrix-retry-unsaved-${index}`} className={styles.chipBtn}
            disabled={switching && !retryingHere} aria-disabled={retryingHere || undefined} aria-busy={retryingHere || undefined}
            style={retryingHere ? { cursor: "progress" } : undefined}
            ref={originalCellAction} data-operation-id={operation.operationId}
            onKeyDown={event => {
              if ((event.key === "Enter" || event.key === " ") && (retryingHere || event.repeat)) event.preventDefault();
            }}
            onClick={onBoardAction(() => {
              // Keep the initiating control focused while checking its own
              // operation, without admitting another activation before render.
              if (switching || retryingHere || writes.current.has(operation.id)) return;
              setRetryingOperation(operation.operationId);
              void retryCell(file).finally(() => {
                setRetryingOperation(current => current === operation.operationId ? undefined : current);
              });
            })}>{retryingHere ? "核对中…" : "核对并重试原表"}</button> :
          <button type="button" id={`studio-matrix-open-unsaved-${index}`} className={styles.chipBtn} disabled={switching}
            onClick={onBoardAction(() => openCell(file))}>恢复到编辑区</button>}
        <button type="button" id={`studio-matrix-discard-unsaved-${index}`} className={styles.chipBtn} disabled={switching}
          onClick={event => { if (event.detail <= 1) discardCell(file); }}>清除本条暂存</button>
      </div>;
    })}
    {recovery.files.map((file, index) => (
      <div key={index} className={styles.error}>
        {file.deletedId
          ? <span id={file.deletedId === draftId ? "studio-matrix-deleted" : undefined}>「{file.title}」已在其他标签页删除。可将本页内容保存为副本。</span>
          : <span>「{file.title}」有待保存的更改。</span>}
        <button type="button" id={`studio-matrix-export-unsaved-${index + cellFiles.length}`} className={styles.chipBtn}
          onClick={() => downloadJson(file.text, "matrix-draft-unsaved.json")}>
          下载未保存稿
        </button>
        <button type="button" id={`studio-matrix-restore-unsaved-${index + cellFiles.length}`} className={styles.chipBtn}
          disabled={creating || restoringDraft !== null} onClick={() => void restoreMatrixCopy(file)}>
          {restoringDraft === file ? "正在保存…" : "保存为独立副本"}
        </button>
        <button type="button" id={`studio-matrix-discard-unsaved-${index + cellFiles.length}`} className={styles.chipBtn}
          disabled={creating || restoringDraft !== null} onClick={event => { if (event.detail <= 1) discardRecovery(file); }}>
          {file.deletedId && pasteDrafts.read(file.deletedId).text.trim() ? "清除待保存稿和粘贴内容" : "清除待保存稿"}
        </button>
      </div>
    ))}
    {saved.issue !== null && !removed && (
      <div className={styles.error} role="alert">
        <p>{!missing && "本地草稿无法读取，原稿已保留。"}{saved.issue}</p>
        {saved.raw !== null && <button type="button" id="studio-matrix-export-recovery" className={styles.chipBtn}
          onClick={() => { if (saved.raw !== null) downloadJson(saved.raw, "matrix-draft-recovery.json"); }}>
          下载原稿
        </button>}
      </div>
    )}
    {notice && (
      <div className={styles.notice}>
        <span role="status">{notice}</span>
        {matrixPasteWarnings.length > 0 && <details id="studio-matrix-paste-warnings">
          <summary>{matrixPasteWarnings.length} 条粘贴提示</summary>
          <ul>{matrixPasteWarnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
        </details>}
        <button type="button" className={styles.chipBtn} onClick={() => setNotice("")}>知道了</button>
      </div>
    )}

  </>;
}
