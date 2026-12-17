import { type ReactNode, type RefObject, useState, useSyncExternalStore } from "react";
import { Copy, PanelLeftClose, PanelLeftOpen, Redo2, RotateCcw, Trash2, Undo2 } from "lucide-react";
import { onBoardAction } from "../../board-action";
import { saveFeedback } from "../../save-feedback";
import { RankingBoardOptions } from "../../_leaderboards/ranking-board-controls";
import { HISTORICAL_EXAMPLE_WORK } from "../../ranking-snapshot-data";
import { hasNewRowInput } from "../../new-ranking-row";
import type { useRankingPasteDraft } from "../../ranking-paste";
import type { StudioRankingEditor } from "./studio-ranking-editor";
import { StudioRankingExport } from "./studio-ranking-export";
import type { StudioRankingRows } from "./studio-ranking-rows";
import type { RankingAppearance } from "./use-ranking-appearance";
import type { useStudioDrawer } from "../../use-studio-drawer";
import type { StudioPublication } from "./use-studio-publication";
import styles from "../../builder.module.css";
import toolbar from "../../studio-toolbar.module.css";

type SaveState = "saving" | "saved" | "failed";

// A valid cell can start saving on blur between pointerdown and click. Only a completed click requests a copy.
function DuplicateButton({ busy, blocked, duplicate }: {
  busy: boolean;
  blocked: boolean;
  duplicate: StudioRankingEditor["duplicateRanking"];
}) {
  const [pressed, setPressed] = useState(false);
  return <button type="button" id="studio-duplicate-board" className={styles.chipBtn}
    disabled={blocked || (busy && !pressed)}
    onPointerDown={event => { if (!busy && !blocked && event.isPrimary && event.button === 0) setPressed(true); }}
    onPointerLeave={event => { if (event.buttons & 1) setPressed(false); }}
    onPointerCancel={() => setPressed(false)}
    onBlur={() => setPressed(false)}
    onKeyDown={event => { if (event.key === "Escape") setPressed(false); }}
    onClick={event => {
      setPressed(false);
      if (event.detail === 0 || (event.detail === 1 && pressed)) void duplicate();
    }}>
    <Copy size={13} /> 复制
  </button>;
}

function SaveIndicator({ rows, board, state, hasInput, stored, readOnly, verify, conflict, changing }: {
  verify: boolean;
  conflict: boolean;
  changing: boolean;
  rows: StudioRankingRows;
  board: string;
  state: SaveState;
  hasInput: boolean;
  stored: boolean;
  readOnly: boolean;
}) {
  const { labels, numericDrafts } = rows;
  const hasText = () => [...labels.drafts.snapshot().values()].some(entry => entry.boardId === board);
  const hasNumber = () => [...numericDrafts.snapshot().values()].some(entry => entry.boardId === board);
  const text = useSyncExternalStore(labels.drafts.subscribe, hasText, hasText);
  const number = useSyncExternalStore(numericDrafts.subscribe, hasNumber, hasNumber);
  const status = readOnly ? "readonly" : state === "saved" && (hasInput || text || number) ? "draft" : state;
  const feedback = saveFeedback(readOnly ? "readonly" : changing ? "busy" : state === "saving" ? "saving" :
    conflict ? "conflict" : state === "saved" && !stored ? "idle" : state, {
    draft: hasInput || text || number, review: verify,
  });
  return <small id="studio-ranking-save-status" role="status" className={toolbar.status}
    data-state={verify && status === "saved" ? "draft" : status} {...feedback.attributes}>
    {feedback.caption || "自动保存"}
  </small>;
}

interface Props {
  editor: StudioRankingEditor;
  appearance: RankingAppearance;
  publication: StudioPublication;
  rows: StudioRankingRows;
  paste: ReturnType<typeof useRankingPasteDraft>;
  drawer: ReturnType<typeof useStudioDrawer>;
  previewCardRef: RefObject<HTMLElement | null>;
  modeSwitch: ReactNode;
  boardBusy: boolean;
  sample?: boolean;
}

export function StudioRankingToolbar({
  editor, appearance, publication, rows, paste, drawer, previewCardRef, modeSwitch, boardBusy, sample,
}: Props) {
  const { store, activeBoard, activeSave, undo } = editor;
  const directory = store.directory;
  function shortWorkId(id: string) {
    let length = 6;
    while (length < id.length && directory?.some(
      work => work.id !== id && work.id.slice(-length) === id.slice(-length),
    )) length++;
    return id.slice(-length);
  }
  const { newRows, invalidRow } = rows;
  const { displayModels, comparison, themeBg, previewTab, canExportImage } = publication;
  const theme = appearance.presentation.theme;
  const editorCollapsed = drawer.collapsed;
  const changingView = editor.changingBoard || undo.applying;
  const failed = appearance.failed || activeSave?.status === "failed";
  const state: SaveState = failed ? "failed" : editor.logoWrites.pending || appearance.saving || activeSave || changingView ? "saving" : "saved";
  const hasInput = Boolean(paste.draft.text.trim() || appearance.activeNumberDraft ||
    (newRows.active && hasNewRowInput(newRows.active)));
  const exportBlocked = editor.logoWrites.pending || failed || appearance.invalidNumber || invalidRow || paste.pending || changingView;

  return (
    <div className={`${styles.studioTopBar} ${toolbar.bar}`} data-format="ranking" data-testid="studio-ranking-toolbar" data-save-state={state === "saved" && (undo.verify || appearance.figures.items.length || editor.recoveries?.found.length) ? "draft" : state}>
      <div className={styles.boardSwitcherRow}>
        <div className={toolbar.mode}>
          <button
            type="button"
            id="studio-toggle-drawer"
            title={editorCollapsed ? "展开编辑区" : "收起编辑区"}
            aria-expanded={!editorCollapsed}
            className={styles.iconBtn}
            onClick={() => drawer.toggle(previewCardRef)}
          >
            {editorCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
            <span className={styles.mobileDrawerLabel}>{editorCollapsed ? "编辑" : "预览"}</span>
          </button>
          {modeSwitch}
          <SaveIndicator rows={rows} board={activeBoard.id} state={state} hasInput={hasInput}
            conflict={undo.conflict} changing={editor.changingBoard}
            verify={Boolean(undo.verify || appearance.figures.items.length || editor.recoveries?.found.length ||
              (activeSave?.status === "failed" && activeSave.draft.recovery))}
            stored={Boolean(activeBoard.updatedAt)} readOnly={Boolean(store.recovery || store.readError)} />
        </div>
        <select
          id="studio-board-select"
          aria-label="选择正在编辑的榜单"
          className={styles.boardSelect}
          value={activeBoard.id}
          disabled={changingView || (sample && (boardBusy || invalidRow))}
          onChange={(event) => {
            const boardId = event.target.value;
            void editor.switchRanking(boardId);
          }}
        >
          {directory ? directory.map(item =>
            <option key={item.id} value={item.id}>
              {item.id === HISTORICAL_EXAMPLE_WORK ? "历史" : shortWorkId(item.id)} · {item.title}
            </option>)
            : <RankingBoardOptions boards={store.boards} />}
        </select>
        <button
          type="button"
          id="studio-undo"
          className={styles.chipBtn}
          disabled={!undo.count || boardBusy || undo.redoVerify}
          onClick={undo.undo}
          title="撤销上一步数据修改"
        >
          <Undo2 size={13} /> 撤销{undo.count > 0 && <span className={toolbar.secondary}>({undo.count})</span>}
        </button>
        <button type="button" id="studio-redo" className={styles.chipBtn}
          disabled={!undo.redoCount || boardBusy || undo.conflict} onClick={undo.redo}
          title="重做刚撤销的数据修改"><Redo2 size={13} /> {undo.redoVerify ? "核对重做" : "重做"}</button>
        {undo.redoNotice && <small role="status">{undo.redoNotice}</small>}
        {undo.newer && <small role="status">已核实撤销，当前榜单还有更新，已保留最新版本。</small>}
        <button
          type="button"
          id="studio-revert-all"
          className={styles.chipBtn}
          disabled={!undo.canRevert || undo.verify || boardBusy}
          onClick={undo.revertAll}
          title="还原本标签页对当前榜单的全部数据修改"
        >
          <RotateCcw size={13} /> <span><span className={toolbar.secondary}>一键</span>还原</span>
        </button>
        <DuplicateButton busy={boardBusy} blocked={exportBlocked} duplicate={editor.duplicateRanking} />
        {sample ? null : store.boards.length > 1 ? (
          <button
            type="button"
            id="studio-delete-board"
            className={`${styles.chipBtn} ${styles.dangerBtn}`}
            disabled={boardBusy || invalidRow || Boolean(newRows.active) || Boolean(paste.draft.text.trim())}
            title={newRows.active || paste.draft.text.trim() ? "请先完成或取消当前草稿" : "删除当前榜单"}
            onClick={onBoardAction(editor.deleteRanking)}
          >
            <Trash2 size={13} /> 删除
          </button>
        ) : (
          <button
            type="button"
            id="studio-reset-example"
            className={styles.chipBtn}
            title="新建示例榜并保留当前作品"
            disabled={changingView}
            onClick={onBoardAction(editor.restoreExample)}
          >
            <RotateCcw size={13} /> 恢复示例
          </button>
        )}
      </div>
      <StudioRankingExport editor={editor} previewCardRef={previewCardRef} displayModels={displayModels}
        comparison={comparison} appearance={appearance}
        theme={theme} themeBg={themeBg} previewTab={previewTab} canExportImage={canExportImage} blocked={exportBlocked}
        formatScore={publication.formatStudioScore} source={publication.source} direction={publication.sortDirection} />
    </div>
  );
}
