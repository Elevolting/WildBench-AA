import { PendingFigureNotice } from "../studio-figure-recovery";
import type { RankingProject } from "../../../../shared/ranking";
import { useRankingFile } from "../../_leaderboards/ranking-project-file";
import { onBoardAction } from "../../board-action";
import { downloadJson } from "../../download-json";
import { appearanceProject } from "./ranking-appearance";
import { protectsPendingColors } from "./studio-ranking-session";
import type { StudioRankingEditor } from "./studio-ranking-editor";
import type { RankingAppearance } from "./use-ranking-appearance";
import styles from "../../builder.module.css";

interface UnsavedProps {
  editor: StudioRankingEditor;
  appearance: RankingAppearance;
  notifyBoard: (id: string, message: string) => void;
}

export function StudioUnsavedRankings({ editor, appearance, notifyBoard }: UnsavedProps) {
  const ids = new Set(appearance.failures.map(save => save.board.id));
  for (const [id, save] of editor.saves) {
    if (save.status === "failed") ids.add(id);
  }
  const pending = editor.recoveries;
  const pendingBusy = !!pending?.verifying || editor.changingBoard || editor.undo.applying || appearance.saving || appearance.failed;
  return <>
    <PendingFigureNotice recovery={appearance.figures} saved={editor.activeBoard.studioPresentation?.figureStyle}
      busy={Boolean(pendingBusy || editor.activeSave || appearance.activeNumberDraft)}
      active={appearance.activeFigure} retry={item => appearance.applyFigure(item.intent.after ?? undefined, item)} />
    {pending?.warning && <p role="alert" className={styles.error}>{pending.warning}</p>}
    {pending?.found.map(item => {
      const op = item.operation;
      const label = `v${op.baseVersion} · ${new Date(op.updatedAt).toLocaleString()} · ${op.operationId.slice(0, 8)}`;
      return <div key={op.operationId} className={styles.notice}
        data-testid="studio-recovery-pending" data-operation-id={op.operationId} role="status">
        <span>此榜有待核对的本机暂存 · {label}</span>
        <button type="button" className={styles.chipBtn} data-testid="studio-recovery-open" disabled={pendingBusy}
          onClick={() => editor.recover(item)}>恢复到编辑区</button>
        <button type="button" className={styles.chipBtn} data-testid="studio-recovery-download" disabled={pendingBusy}
          title="仅含本次变更，不是可导入的完整榜单" onClick={() => pending.manage(item, "download")}>下载暂存差量</button>
        <button type="button" className={styles.chipBtn} data-testid="studio-recovery-verify-metric" disabled={pendingBusy}
          title="从原工作库历史版本核对指标，下载供人工核对的修改摘录，不是可导入的完整榜单"
          onClick={() => { void pending.verifyMetric(item); }}>
          {pending.verifying === op.operationId ? "正在核对原稿…" : "核对原指标并下载"}
        </button>
        <button type="button" className={styles.chipBtn} data-testid="studio-recovery-clear" disabled={pendingBusy}
          onClick={() => {
            if (window.confirm(`清除此条本机暂存（${label}）？清除后无法恢复，不影响工作库或其他暂存。建议先下载暂存差量。`)) {
              pending.manage(item, "clear");
            }
          }}>清除此条暂存</button>
      </div>;
    })}
    {[...ids].map(id =>
      <UnsavedRanking key={id} boardId={id} editor={editor} appearance={appearance} notifyBoard={notifyBoard} />)}
  </>;
}

function UnsavedRanking({ boardId, editor, appearance, notifyBoard }: UnsavedProps & { boardId: string }) {
  const serializeFile = useRankingFile();
  const save = editor.saves.get(boardId);
  const data = save?.status === "failed" ? save : undefined;
  const style = appearance.failures.find(item => item.board.id === boardId);
  const board = editor.store.boards.find(item => item.id === boardId) ?? data?.draft.originalBoard ?? style?.board;
  if (!board) throw new Error("无法读取未保存榜单的原稿。");
  const useOriginal = data && protectsPendingColors(data.draft, board);
  const base = useOriginal ? data.draft.originalBoard : board;
  const basedOn = data?.draft.recovery?.operation.baseVersion;
  const draft = data ? { ...base, dataset: data.draft.dataset, customColors: data.draft.colors?.draft ?? base.customColors } : base;
  const title = draft.dataset.title || board.dataset.title;
  const busy = editor.changingBoard || save?.status === "saving" || (boardId === editor.activeBoard.id && appearance.saving);

  function project(): RankingProject {
    return style ? appearanceProject(draft, style) : draft;
  }

  function download() {
    try {
      downloadJson(serializeFile(project()), data ? "ranking-unsaved.json" : "ranking-style-unsaved.json");
    } catch (issue) {
      editor.setError(`下载未保存稿失败。${issue instanceof Error ? issue.message : String(issue)}`);
    }
  }

  async function saveCopy() {
    try {
      const result = await editor.copyProject(project(), boardId);
      if (!result) return;
      if (style) appearance.discard(style);
      if (data) editor.discard(data.draft);
      notifyBoard(result.activeId, `已将「${title}」的修改另存为副本，原榜单保持不变。`);
    } catch (issue) {
      editor.setError(`另存副本失败。${issue instanceof Error ? issue.message : String(issue)}`);
    }
  }

  return <div className={styles.notice} data-testid={style ? "studio-appearance-failed" : "studio-data-failed"} role="alert">
    <span>「{title}」{data && style ? "的数据和外观" : style ? "的外观" : "的数据"}{data?.draft.recovery && /回执|核对/.test(data.message) ? "待核对。" : "未保存。"}
      {data && boardId !== editor.activeBoard.id && data.message}{style?.error}
      {useOriginal && ` 下载与另存按你编辑时的底稿${basedOn ? `（v${basedOn}）` : ""}保留本次修改，不套用他人新加的行色覆盖。`}
      {style?.figure && " 继续调整外观不会自动重试。重试先核对原样式，再保存后续调整。"}
    </span>
    <button type="button" data-testid="studio-ranking-copy-unsaved" className={styles.chipBtn} disabled={busy}
      onClick={onBoardAction(saveCopy)}>另存副本</button>
    <button type="button" data-testid="studio-ranking-export-unsaved" className={styles.chipBtn} onClick={download}>
      下载未保存稿
    </button>
    {data && <>
      <button type="button" id={`studio-ranking-retry-${boardId}`} data-testid="studio-ranking-retry-unsaved" className={styles.chipBtn} disabled={busy}
        onClick={() => editor.retry(data.draft)}>重试保存数据</button>
      <button type="button" data-testid="studio-ranking-discard-unsaved" className={styles.chipBtn} disabled={busy}
        onClick={() => editor.discard(data.draft)}>放弃数据修改</button>
    </>}
    {style && <>
      <button type="button" data-testid="studio-style-retry-unsaved" className={styles.chipBtn} disabled={busy}
        onClick={() => appearance.retry(style)}>重试保存外观</button>
      <button type="button" data-testid="studio-style-discard-unsaved" className={styles.chipBtn} disabled={busy}
        onClick={() => appearance.discard(style)}>放弃外观修改</button>
    </>}
  </div>;
}
