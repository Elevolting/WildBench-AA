import { useEffect, useState } from "react";
import { useJoinedLibrary } from "../work-session";
import { dismissRankingCreate, rankingCreatePending, watchRankingCreates, type RankingCreateIntent } from "../studio/ranking-create";
import { onBoardAction } from "../board-action";
import type { StoredLeaderboard } from "../leaderboard-store";
import { projectMenuLabels, workMenuCodes } from "../project-menu-labels";
import { HISTORICAL_EXAMPLE_WORK } from "../../../shared/catalog/ranking-snapshot-data";
import type { WorkSummary } from "../../../shared/work-library";
import type { useBoardCommands } from "./use-ranking-boards";
import styles from "../builder.module.css";

export function RankingBoardOptions({ boards, directory }: {
  boards: readonly StoredLeaderboard[];
  directory?: readonly WorkSummary[];
}) {
  if (directory) {
    const codes = workMenuCodes(directory.map(work => work.id));
    return directory.map((work, i) => <option key={work.id} value={work.id}>
      {work.title}（{work.count} 项） · {work.id === HISTORICAL_EXAMPLE_WORK ? "历史" : codes[i]}
    </option>);
  }
  const titles = projectMenuLabels(boards.map(board => board.dataset.title));
  return boards.map((board, index) => (
    <option key={board.id} value={board.id}>{titles[index]}（{board.dataset.models.length} 项）</option>
  ));
}

interface RemovalProps {
  commands: Pick<ReturnType<typeof useBoardCommands>, "removed" | "restoreRemoved" | "dismissRemoved" | "verifyCreation">;
  blocked: boolean;
}

export function RankingRemovalNotice({ commands, blocked }: RemovalProps) {
  return <>
    <RankingCreationNotice blocked={blocked} verify={commands.verifyCreation} />
    {commands.removed && <div className={styles.notice} role="status" data-testid="ranking-removed">
    <span>已删除「{commands.removed.label}」</span>
    <button type="button" id="ranking-restore-removed" className={styles.chipBtn} disabled={blocked}
      onClick={onBoardAction(commands.restoreRemoved)}>撤销删除</button>
    <button type="button" id="ranking-dismiss-removed" className={styles.chipBtn} disabled={blocked}
      onClick={commands.dismissRemoved}>关闭</button>
  </div>}
  </>;
}

const descriptions = {
  "draft-copy": "另存未保存稿", "undo-copy": "另存撤销副本",
  blank: "空白榜", preset: "预设榜", archive: "榜单原件", duplicate: "复制榜单", pack: "资料包",
  "center-create": "从模板新建", "center-copy": "复制单榜", "center-import": "便携单榜",
};

export function RankingCreationNotice({ center = false, blocked, verify }: {
  center?: boolean; blocked: boolean; verify: (intent: RankingCreateIntent) => Promise<unknown>;
}) {
  const library = useJoinedLibrary()?.identity.id;
  const [pending, setPending] = useState<RankingCreateIntent[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!library) return;
    function refresh() {
      try {
        setPending(rankingCreatePending(library!).filter(item =>
          item.action === "pack" || item.action.startsWith("center-") === center));
        setError("");
      } catch (issue) { setError(String(issue)); }
    }
    const stop = watchRankingCreates(refresh);
    refresh();
    return stop;
  }, [library, center]);
  async function run(intent: RankingCreateIntent, dismiss: boolean) {
    if (busy || blocked || library !== intent.library) return;
    if (dismiss && !window.confirm("只清除此操作的本机记录，不删除作品。请先确认原库中是否已经创建；清除后再次创建会是另一份。")) return;
    setBusy(true);
    try {
      if (dismiss) await dismissRankingCreate(intent);
      else await verify(intent);
    } catch (issue) { setError(issue instanceof Error ? issue.message : String(issue)); }
    finally { setBusy(false); }
  }
  if (!library) return null;
  return <>
    {error && <p className={styles.error} role="alert">{error}</p>}
    {pending.filter(item => item.library === library).map(item => (
      <div className={styles.notice} key={item.operationId} role="status"
        data-ranking-create-id={item.id} data-ranking-action={item.action}>
        <span>{descriptions[item.action]}待核对 · {item.id}</span>
        <button type="button" data-testid="ranking-create-verify" className={styles.chipBtn} disabled={blocked || busy}
          onClick={onBoardAction(() => run(item, false))}>{center ? "核对并选中" : "核对并打开"}</button>
        <button type="button" data-testid="ranking-create-dismiss" className={styles.chipBtn} disabled={blocked || busy}
          onClick={onBoardAction(() => run(item, true))}>清除此条记录</button>
      </div>
    ))}
  </>;
}
