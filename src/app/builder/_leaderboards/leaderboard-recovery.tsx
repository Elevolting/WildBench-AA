import { memo, useState, useSyncExternalStore } from "react";
import type { RankingDataset } from "../../../shared/ranking";
import { downloadJson } from "../download-json";
import {
  archiveDate, leaderboardArchiveIndex, readPreservedLeaderboard, serverArchiveIndex, subscribeArchivedLeaderboards,
} from "./leaderboard-archive";
import { restoreReadableLeaderboards } from "../leaderboard-storage";
import type { LeaderboardRecovery as Recovery } from "../leaderboard-store";
import styles from "../builder.module.css";
import fieldStyles from "../editor-fields.module.css";

interface Props {
  prefix: "studio-ranking" | "builder";
  example: RankingDataset;
  recovery: Recovery | undefined;
}

function RestoreOptions({ prefix, example, recovery }: Props & { recovery: Recovery }) {
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState("");
  const counts = recovery.counts;
  const originalId = prefix === "builder" ? "builder-download-recovery" : "studio-ranking-export-recovery";

  async function restore() {
    if (!counts?.readable || restoring) return;
    if (!window.confirm(`将先在此浏览器中保全并核对完整原件，再恢复 ${counts.readable} 张可读取的榜单。另有 ${counts.damaged} 张只能从原件中查找。确认恢复吗？`)) return;
    setRestoring(true);
    setError("");
    try {
      await restoreReadableLeaderboards(example, recovery.raw);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    } finally {
      setRestoring(false);
    }
  }

  return <>
    <section className={styles.error} id={`${prefix}-recovery`} role="alert" aria-busy={restoring}>
      <strong>本地榜单无法完整读取，已暂停保存。</strong>
      <p id={`${prefix}-recovery-counts`}>{counts
        ? `可读取 ${counts.readable} 张，另有 ${counts.damaged} 张无法直接恢复。`
        : "暂时无法识别存储格式。请下载原件核对数据。"}</p>
      <details>
        <summary>查看原因</summary>
        <p>{recovery.reason}</p>
      </details>
      <div className={fieldStyles.toolRow}>
        <button id={originalId} type="button" className={styles.chipBtn}
          onClick={() => downloadJson(recovery.raw, "leaderboard-recovery.json")}>下载完整原件</button>
        {counts && counts.readable > 0 && <button id={`${prefix}-restore-readable`} type="button"
          className={styles.chipBtn} disabled={restoring} onClick={restore}>
          {restoring ? "正在核对原件…" : `保全原件并恢复 ${counts.readable} 张`}
        </button>}
      </div>
    </section>
    {error && <p className={styles.error} id={`${prefix}-recovery-error`} role="alert">{error}</p>}
  </>;
}

export const LeaderboardRecovery = memo(function LeaderboardRecovery({ prefix, example, recovery }: Props) {
  const archive = useSyncExternalStore(subscribeArchivedLeaderboards, leaderboardArchiveIndex, serverArchiveIndex);
  const [error, setError] = useState("");

  function exportOriginal(key: string) {
    setError("");
    try {
      downloadJson(readPreservedLeaderboard(key), `leaderboard-original-${archiveDate(key).getTime()}.json`);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    }
  }

  return <>
    {recovery && <RestoreOptions prefix={prefix} example={example} recovery={recovery} />}
    {(error || archive.error) && <p className={styles.error} id={`${prefix}-archive-error`} role="alert">{error || archive.error}</p>}
    {archive.keys.length > 0 && <div className={styles.notice}>
      <details>
        <summary id={`${prefix}-preserved-files`}>已保全的榜单原件（{archive.keys.length}）</summary>
        <div className={fieldStyles.toolRow}>
          {archive.keys.map((key, index) => <button key={key} type="button" id={`${prefix}-export-preserved-${index}`}
            className={styles.chipBtn} title={key} onClick={() => exportOriginal(key)}>
            下载 {archiveDate(key).toLocaleString("zh-CN", { hour12: false })} 的原件
          </button>)}
        </div>
      </details>
    </div>}
  </>;
});
