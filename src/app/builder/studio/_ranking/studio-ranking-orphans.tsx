import type { StoredLeaderboard } from "../../leaderboard-store";
import { hasNewRowInput, type useNewRankingRows } from "../../new-ranking-row";
import type { useRankingPasteDraft } from "../../ranking-paste";
import styles from "../../builder.module.css";

interface OrphanProps {
  boards: readonly StoredLeaderboard[];
  newRows: ReturnType<typeof useNewRankingRows>;
  paste: ReturnType<typeof useRankingPasteDraft>;
  onReveal: () => void;
}

/** Restoring a draft only populates the form. Committing it requires an explicit user action. */
export function StudioRankingOrphans({ boards, newRows, paste, onReveal }: OrphanProps) {
  const ids = new Set(boards.map(board => board.id));
  const rows = [...newRows.drafts].filter(([id, row]) => !ids.has(id) && hasNewRowInput(row));
  const tables = [...paste.drafts].filter(([id, draft]) => !ids.has(id) && draft.text.trim());

  function reveal(inputId: string) {
    onReveal();
    requestAnimationFrame(() => document.getElementById(inputId)?.focus());
  }

  return <>
    {rows.map(([id, row]) => <div key={id} className={styles.notice} data-testid="studio-removed-new-row" role="status">
      <span>原榜单已删除，新增行「{row.name || row.provider || row.score || "未命名"}」尚未提交。</span>
      <button type="button" className={styles.chipBtn} data-testid="studio-recover-new-row"
        disabled={newRows.active && hasNewRowInput(newRows.active)}
        onClick={() => {
          newRows.change(row);
          newRows.discard(id);
          reveal("studio-new-row-name");
        }}>填入当前榜的新增行</button>
      <button type="button" className={styles.chipBtn} data-testid="studio-discard-new-row"
        onClick={() => newRows.discard(id)}>放弃此输入</button>
    </div>)}
    {tables.map(([id, draft]) => <div key={id} className={styles.notice} data-testid="studio-removed-paste" role="status">
      <span>原榜单已删除，粘贴内容尚未导入。{draft.text.trim().slice(0, 48)}</span>
      <button type="button" className={styles.chipBtn} data-testid="studio-recover-paste"
        disabled={paste.pending || Boolean(paste.draft.text.trim())}
        onClick={() => {
          paste.change({ ...draft, open: true });
          paste.discard(id);
          reveal("studio-paste-input");
        }}>填入当前榜的粘贴框</button>
      <button type="button" className={styles.chipBtn} data-testid="studio-discard-paste"
        onClick={() => paste.discard(id)}>放弃此输入</button>
    </div>)}
  </>;
}
