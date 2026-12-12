import { onBoardAction } from "../board-action";
import type { StoredLeaderboard } from "../leaderboard-store";
import { projectMenuLabels } from "../project-menu-labels";
import type { useBoardCommands } from "./use-ranking-boards";
import styles from "../builder.module.css";

export function RankingBoardOptions({ boards }: { boards: readonly StoredLeaderboard[] }) {
  const titles = projectMenuLabels(boards.map(board => board.dataset.title));
  return boards.map((board, index) => (
    <option key={board.id} value={board.id}>{titles[index]}（{board.dataset.models.length} 项）</option>
  ));
}

interface RemovalProps {
  commands: Pick<ReturnType<typeof useBoardCommands>, "removed" | "restoreRemoved" | "dismissRemoved">;
  blocked: boolean;
}

export function RankingRemovalNotice({ commands, blocked }: RemovalProps) {
  if (!commands.removed) return null;
  return <div className={styles.notice} role="status" data-testid="ranking-removed">
    <span>已删除「{commands.removed.label}」</span>
    <button type="button" id="ranking-restore-removed" className={styles.chipBtn} disabled={blocked}
      onClick={onBoardAction(commands.restoreRemoved)}>撤销删除</button>
    <button type="button" id="ranking-dismiss-removed" className={styles.chipBtn} disabled={blocked}
      onClick={commands.dismissRemoved}>关闭</button>
  </div>;
}
