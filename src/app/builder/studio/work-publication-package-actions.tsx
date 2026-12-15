import { useRef, useState } from "react";
import { rankPublishedRows } from "../../../shared/matrix-publication-diff";
import { buildMatrixPublicationPackage, verifiedPublicProjection } from "../../../shared/matrix-publication-package";
import { buildOfflinePublicationPackage } from "../../../shared/offline-publication-package";
import { publishedIdentity, type PublicationRecord } from "../../../shared/matrix-publication-snapshot";
import { publicationExportLabels, PublicationScopeError, type PublicationExport } from "../../../shared/publication-scope";
import { downloadJson } from "../download-json";

// Both ZIPs and the dialog's JSON button share a single in-flight export per
// selection. Switching snapshots invalidates a late result, even on re-read.
export function usePublicationDownload(record: PublicationRecord | undefined, isCurrent: () => boolean,
  onIssue: (message: string) => void) {
  const downloading = useRef<PublicationRecord | undefined>(undefined);
  const [pending, setPending] = useState<{ record: PublicationRecord; format: PublicationExport }>();

  async function download(format: PublicationExport) {
    if (!record || !isCurrent()) return onIssue("请回原工作库重新读取快照。");
    if (downloading.current === record) return;
    downloading.current = record;
    setPending({ record, format });
    onIssue("");
    try {
      if (format === "json") {
        const { body, version, digest } = await verifiedPublicProjection(record, "json");
        if (isCurrent()) downloadJson(body, "publication-v" + version + "-" + digest.slice(0, 12) + ".json");
        return;
      }
      const offline = format === "offline";
      const bytes = await (offline ? buildOfflinePublicationPackage : buildMatrixPublicationPackage)(record);
      if (!isCurrent()) return;
      const link = document.createElement("a");
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }));
      link.download = (offline ? "offline-v" : "publication-v") + record.version + "-" + record.digest.slice(0, 12) + ".zip";
      link.href = url;
      document.body.append(link);
      try { link.click(); } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (error) {
      if (isCurrent()) onIssue(error instanceof PublicationScopeError ? error.message :
        "未生成" + publicationExportLabels[format] + "。请重新读取快照后重试。");
    } finally {
      if (downloading.current === record) {
        downloading.current = undefined;
        setPending(undefined);
      }
    }
  }
  return { busy: record && pending?.record === record ? pending?.format : undefined, download };
}

export function PublicationPackageActions({ record, busy, download }: {
  record: PublicationRecord; busy: PublicationExport | undefined; download: (format: PublicationExport) => Promise<void>;
}) {
  const [left, setLeft] = useState("");
  const [right, setRight] = useState("");
  const { rows, columns } = record.snapshot;
  const selected = rankPublishedRows(record.snapshot).filter(({ row }) => row.id === left || row.id === right);

  return <section aria-label="单期快照复算与 PK">
    <p id="publication-package-scope">v{record.version} · {rows.length} 项公开名单 · {record.snapshot.citations?.length ?? 0} 条公开出处。分享前请核对文字与来源。</p>
    <p id="publication-pack-scope">复算包提供原值、成绩表、复算方法、出处和校验清单。</p>
    <button type="button" id="publication-download-pack" aria-describedby="publication-package-scope publication-pack-scope"
      disabled={!!busy && busy !== "standard"} aria-disabled={busy === "standard" || undefined} aria-busy={busy === "standard" || undefined} onClick={event => {
      if (event.detail < 2) void download("standard");
    }}>下载可复算发布包</button>
    <p id="publication-offline-scope">离线包另含只读榜单。解压后打开 index.html，可筛选、对比和导出批注。</p>
    <button type="button" id="publication-download-offline" aria-describedby="publication-package-scope publication-offline-scope"
      disabled={!!busy && busy !== "offline"} aria-disabled={busy === "offline" || undefined} aria-busy={busy === "offline" || undefined}
      onClick={event => { if (event.detail < 2) void download("offline"); }}>下载离线只读包</button>
    <div id="publication-public-sources">
      {record.snapshot.schema === 1 ? <p>快照未冻结外部评测来源。未记录的出处不会从现稿补齐。</p> :
        record.snapshot.kind === "ranking" && !record.snapshot.includePublicSources ?
        <p>本期未公开测量出处，不从现稿补齐。</p> : <>
        <p>发布时的公开测量出处。未列出的格子没有已冻结的公开出处，网址未经联网核实。</p>
        {record.snapshot.citations?.map(c => <p key={c.rowId + ":" + c.columnId}
          data-source-row={c.rowId} data-source-column={c.columnId} style={{ overflowWrap: "anywhere" }}>
          <strong>{c.rowId} · {c.columnId}</strong>：{c.dataset} · 版本 {c.datasetVersion} · 手改：{c.handEdited ? "是" : "否"}
          <br />{c.sourceUrl}
        </p>)}
      </>}
    </div>
    <p>快照 PK 只使用本期已上榜的稳定 ID。按已发布顺序展示；未上榜的档位不代填。</p>
    {(["left", "right"] as const).map((side, i) => <label key={side}>
      {i === 0 ? "对比项一" : "对比项二"}
      <select id={"publication-pk-" + side} value={i === 0 ? left : right} onChange={event => {
        (i === 0 ? setLeft : setRight)(event.target.value);
      }}>
        <option value="">显式选择</option>
        {rows.map(row => <option key={row.id} value={row.id}>
          {publishedIdentity(row)} · {row.id}
        </option>)}
      </select>
    </label>)}
    {left && right && left === right && <p role="status">请选择两个不同的稳定 ID。</p>}
    {left && right && left !== right && selected.length === 2 && <div id="publication-pk" data-version={record.version}>
      {selected.map(({ row, position, rank }) => <div key={row.id} data-pk-row={row.id} data-position={position} data-rank={rank} data-score={row.weightedScore}
        data-coverage={row.measured + "/" + row.possible}>
        <strong>{publishedIdentity(row)} · {row.id}</strong>
        <p>名次 {rank} · 综合分 {row.weightedScore} · 覆盖 {row.measured}/{row.possible}</p>
        {columns.map((col, j) => <p key={col.id} data-pk-column={col.id} data-raw={row.values[j] ?? ""}>
          {col.label}：{row.values[j] ?? "缺测"}{row.values[j] !== null && col.unit && " " + col.unit}
        </p>)}
      </div>)}
    </div>}
  </section>;
}
