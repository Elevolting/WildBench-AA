import { downloadJson } from "../download-json";
import { identityRule, labels, movement, publicationPoster, rankRule, type PublicationReport } from "./publication-poster";
import styles from "./work-history-panel.module.css";
import table from "./publication-difference.module.css";

export function PublicationDifference({ report, onDownload }: {
  report: PublicationReport;
  onDownload: (mode: "poster" | "changes", save: () => void) => void;
}) {
  const { from, to, rows, warnings } = report;
  const base = "changes-v" + from.version + "-to-v" + to.version + "-" + to.digest.slice(0, 12);
  function downloadPoster() {
    const url = URL.createObjectURL(new Blob([publicationPoster(report)], { type: "image/svg+xml;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = base + ".svg";
    try { anchor.click(); } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  return <div id="publication-diff" data-from={from.version} data-to={to.version}>
    <h3>升降榜 · v{from.version} → v{to.version}</h3>
    <p>{rankRule}{identityRule}</p>
    {warnings.map(note => <p key={note}><strong>{note}</strong></p>)}
    <div className={styles.controls}>
      <button type="button" id="publication-poster" onClick={event => {
        if (event.detail < 2) onDownload("poster", downloadPoster);
      }}>下载更新海报 SVG</button>
      <button type="button" id="publication-diff-data" onClick={event => {
        if (event.detail < 2) onDownload("changes", () => downloadJson(JSON.stringify(report), base + ".json"));
      }}>下载升降表 JSON</button>
    </div>
    <div className={table.scroll} role="region" aria-label="升降表，可横向滚动" tabIndex={0}>
      <table className={table.diff}>
        <thead><tr><th scope="col">模型与行 ID</th><th scope="col">名次</th><th scope="col">变化</th>
          <th scope="col">综合分（前 → 后）</th><th scope="col">分差</th></tr></thead>
        <tbody>
          {rows.map(row => <tr key={row.rowId} data-diff-row={row.rowId} data-kind={row.kind}
            data-before-rank={row.beforeRank ?? ""} data-after-rank={row.afterRank ?? ""}
            data-rank-delta={row.rankDelta ?? ""} data-score-delta={row.scoreDelta ?? ""}>
            <th scope="row">{labels(row).map(label => <div key={label}>{label}</div>)}<small>{row.rowId}</small></th>
            <td>{row.beforeRank ?? "—"} → {row.afterRank ?? "—"}</td>
            <td>{movement(row)}</td>
            <td>{row.before?.weightedScore ?? "—"} → {row.after?.weightedScore ?? "—"}</td>
            <td>{row.scoreDelta !== null ? (row.scoreDelta > 0 ? "+" : "") + row.scoreDelta : row.reason || "—"}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
  </div>;
}
