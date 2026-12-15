import { LogoWriteFeedback } from "../../use-provider-logo-writes";
import type { RowTextField } from "../../_leaderboards/model-label-drafts";
import { useRowDrafts } from "../../_leaderboards/row-draft-store";
import { invalidNumberFor, RankingNumberPartials } from "../../studio-number-drafts";
import { StudioUnsavedRankings } from "./studio-unsaved-rankings";
import { StudioRankingOrphans } from "./studio-ranking-orphans";
import { useRankingPasteDraft } from "../../ranking-paste";
import styles from "../../builder.module.css";
import type { StudioRankingEditor } from "./studio-ranking-editor";
import type { RankingAppearance } from "./use-ranking-appearance";
import type { StudioRankingRows } from "./studio-ranking-rows";

interface StatusProps {
  editor: StudioRankingEditor;
  rows: StudioRankingRows;
  appearance: RankingAppearance;
  paste: ReturnType<typeof useRankingPasteDraft>;
  boardBusy: boolean;
  onReveal: () => void;
  onEditField: (index: number, field: RowTextField | "score" | "cost") => void;
  error: string;
  modelColorsError: string;
  notice: string;
  notifyBoard: (id: string, message: string) => void;
}

export function StudioRankingStatus({
  editor, rows, appearance, paste, boardBusy, onReveal, onEditField, error, modelColorsError, notice, notifyBoard,
}: StatusProps) {
  const { activeBoard, store, undo } = editor;
  const { labels, boards, newRows, numericDrafts } = rows;
  const names = useRowDrafts(labels.drafts);
  const numbers = useRowDrafts(numericDrafts);
  const invalidText = labels.invalidFor(editor.dataset.models);
  const invalidNumber = invalidNumberFor(numbers, activeBoard.id);
  const removed = ([, draft]: [string, { boardId: string; rowId: string }]) =>
    !boards.some(board => board.id === draft.boardId && board.dataset.models.some(row => row.rowId === draft.rowId));
  return <>
    {store.readError && <p id="studio-storage-read-error" className={styles.error} role="alert">{store.readError}</p>}
    {invalidText && <div id="studio-invalid-name" className={styles.notice} role="alert">
      <span>第 {invalidText.index + 1} 行{invalidText.draft.field === "name" ? "名称" : "厂商"}尚未保存。{invalidText.error}</span>
      <button type="button" id="studio-fix-name" className={styles.chipBtn} onClick={() => onEditField(invalidText.index, invalidText.draft.field)}>定位到此行</button>
      <button type="button" id="studio-discard-name" className={styles.chipBtn}
        onClick={() => labels.cancel(invalidText.draft.rowId, invalidText.draft.field)}>取消输入</button>
    </div>}
    {[...names].filter(removed).map(([key, draft]) => <div key={key} data-testid="studio-removed-name" className={styles.notice} role="status">
      <span>「{draft.original}」所在行已移除。未提交的{draft.field === "name" ? "名称" : "厂商"}为「{draft.text}」。</span>
      <button type="button" className={styles.chipBtn} onClick={() => labels.drafts.discard(key)}>放弃此输入</button>
    </div>)}
    {invalidNumber && <p id="studio-invalid-number" className={styles.error} role="alert">
      {invalidNumber.label}尚未通过校验，请修正或取消输入后再导出。
    </p>}
    <RankingNumberPartials {...rows.numberInputProps} blocked={boardBusy} onReveal={onEditField} />
    <StudioUnsavedRankings editor={editor} appearance={appearance} notifyBoard={notifyBoard} />
    {[...appearance.reference.drafts].filter(([id]) => !store.boards.some(board => board.id === id)).map(([id, draft]) =>
      <div key={id} data-testid="studio-removed-reference" className={styles.notice} role="status">
        <span>原榜已删除，参考线输入「{draft.text}」尚未保存。</span>
        <button data-testid="studio-discard-removed-reference" className={styles.chipBtn} type="button" onClick={() => appearance.reference.remove(id)}>放弃此输入</button>
      </div>)}
    {appearance.reference.error && <p className={styles.error} id="studio-reference-error" role="alert">
      参考线数值无效。{appearance.reference.error}
      <button id="studio-clear-reference-draft" type="button" className={styles.chipBtn}
        onClick={appearance.reference.discard}>撤销本次输入</button>
    </p>}
    {[...appearance.budget.drafts].filter(([id]) => !store.boards.some(board => board.id === id)).map(([id, draft]) =>
      <div key={id} data-testid="studio-removed-budget" className={styles.notice} role="status">
        <span>原榜已删除，预算输入「{draft.text}」尚未保存。</span>
        <button data-testid="studio-discard-removed-budget" className={styles.chipBtn} type="button" onClick={() => appearance.budget.remove(id)}>放弃此输入</button>
      </div>)}
    {appearance.budget.error && <div className={styles.notice} role="status">
      <span>预算上限「{appearance.budget.text}」尚未保存。请在预算覆盖图中修改或撤销输入。</span>
      <button id="studio-budget-discard" className={styles.chipBtn} type="button" onClick={appearance.budget.discard}>撤销本次输入</button>
    </div>}
    <StudioRankingOrphans boards={store.boards} newRows={newRows} paste={paste}
      onReveal={onReveal} />
    {[...numbers].filter(removed).map(([key, draft]) => <div key={key} data-testid="studio-removed-numeric-draft" className={styles.notice} role="status">
      <span>{draft.label}有未提交输入「{draft.text}」。此行已移除，恢复原行后可继续编辑。</span>
      <button type="button" className={styles.chipBtn} onClick={() => numericDrafts.discard(key)}>放弃此输入</button>
    </div>)}
    <LogoWriteFeedback writes={editor.logoWrites} />
    {error && <p id="studio-ranking-error" className={styles.error} role="alert">{error}</p>}
    {undo.conflict && <div id="studio-undo-conflict" className={styles.notice} role="alert">
      <span>另一个标签页已修改同一处数据。当前榜单已保留，可将撤销结果另存为副本。若撤销的行色被覆盖，仅在副本中解除该行覆盖。</span>
      <button type="button" id="studio-undo-save-copy" className={styles.chipBtn} disabled={boardBusy} onClick={undo.saveCopy}>另存撤销副本</button>
      <button type="button" id="studio-undo-keep-current" className={styles.chipBtn} disabled={undo.applying} onClick={undo.keepCurrent}>保留当前版本</button>
    </div>}
    {modelColorsError && <p id="studio-model-colors-error" className={styles.error} role="alert">{modelColorsError}</p>}
    {notice && (
      <div id="studio-ranking-notice" className={styles.notice} role="status">
        <span>{notice}</span>
        <button type="button" className={styles.chipBtn} onClick={() => notifyBoard(activeBoard.id, "")}>知道了</button>
      </div>
    )}
  </>;
}
