import { useEffect, useRef, useState } from "react";
import { compareMatrixPublications, rankPublishedRows } from "../../../shared/matrix-publication-diff";
import { checkComparisonScope, PublicationScopeError } from "../../../shared/publication-scope";
import type { RankingPublicationSnapshot } from "../../../shared/ranking-publication-snapshot";
import { publishedIdentity, type PublicationRecord } from "../../../shared/matrix-publication-snapshot";
import type { WorkSummary } from "../../../shared/work-library";
import motion from "../motion.module.css";
import { retainDialogEntrance } from "../dialog-entry-motion";
import { hasUnsavedChanges, warnUntilSaved } from "../use-unsaved-warning";
import { joinedHeaders } from "../work-session-headers";
import styles from "./work-history-panel.module.css";
import { publicationClient } from "./work-publication-client";
import { PublicationReview } from "./work-publication-review";
import { PublicationPackageActions, usePublicationDownload } from "./work-publication-package-actions";
import { PublicationFormats } from "./work-publication-formats";
import { PublicationDifference } from "./publication-difference";
import table from "./publication-difference.module.css";
import { publicationReport, type PublicationReport } from "./publication-poster";

function PublishedRows({ record }: { record: PublicationRecord }) {
  const { snapshot: { title, columns, rows, mode, completeOnly }, digest, id, version } = record;
  return <div id="publication-result" data-version={version} data-work-id={id} data-digest={digest}>
    <h3>v{version} · {title}</h3>
    {record.snapshot.kind === "ranking" ? <p>已按主指标原值复算 {rows.length} 行 ·
      {record.snapshot.displayOrder === "manual" ? "手动顺序展示，名次按成绩另算" : "按成绩展示"}</p> :
      <p>已按快照原值复算 {rows.length} 行 · {mode === "normalized" ? "归一化加权" : "原值加权"} ·
        {completeOnly ? "仅完整记录" : "按已测项计分"}</p>}
    {columns.map(col => <p key={col.id} data-publication-column={col.id} data-weight={col.weight} data-better={col.better}>
      {col.label}{col.unit && " · " + col.unit} · {col.role !== "score" ? "不计分" :
        (col.better === "higher" ? "越高越好" : "越低越好") + " · 权重 " + col.weight}
      {col.range && " · 范围 " + col.range.min + " 至 " + col.range.max}
    </p>)}
    {rankPublishedRows(record.snapshot).map(({ row, rank }) => <section key={row.id} data-rank={rank} data-publication-row={row.id}
      data-score={row.weightedScore} data-coverage={row.measured + "/" + row.possible}>
      <strong>#{rank} · {publishedIdentity(row)}</strong>
      <p>{row.id} · 综合分 {row.weightedScore} · 覆盖 {row.measured}/{row.possible}</p>
      {columns.map((col, i) => <p key={col.id} data-cell-column={col.id} data-raw={row.values[i] ?? ""}>
        {col.label}：{row.values[i] ?? "缺测"}{row.values[i] !== null && col.unit && " " + col.unit}
        {!row.participants[i] && " · 图示未参评"}
      </p>)}
    </section>)}
    <p>SHA-256 · {digest}</p>
  </div>;
}

export function WorkPublicationPanel({ library, target }: { library: string; target: WorkSummary }) {
  const modal = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const releaseEntrance = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => releaseEntrance.current?.(), []);
  const request = useRef<symbol | null>(null);
  const writing = useRef(false);
  const [versions, setVersions] = useState<number[]>();
  const visibleRecord = useRef<PublicationRecord | undefined>(undefined);
  const [record, setRecord] = useState<PublicationRecord>();
  // Keep both verified bodies for export checks, outside the downloadable report.
  const [pair, setPair] = useState<{
    previous: PublicationRecord; current: PublicationRecord; report: PublicationReport;
  }>();
  const report = pair?.report;
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(0);
  const [pending, setPending] = useState<"" | "read" | "save">("");
  const [issue, setIssue] = useState("");
  const [ack, setAck] = useState(false);
  const [review, setReview] = useState<RankingPublicationSnapshot>();
  const [includeSources, setIncludeSources] = useState(false);
  const { version: head } = target;
  const current = () => !!modal.current?.open;
  const [reviewWriting, setReviewWriting] = useState(false);
  const canSave = !pending && !!versions && !versions.includes(head) && (target.kind === "matrix" || !!review);

  function resetPair(list: number[] = []) {
    setFrom(list[1] ?? 0);
    setTo(list[0] ?? 0);
  }
  async function run(action: "index" | "save" | "compare" | number) {
    if (!current() || request.current || writing.current) return;
    if (action === "save" && (!canSave || !ack || hasUnsavedChanges())) {
      return setIssue("请先处理待稿，再确认保存当前版的发布快照。");
    }
    if (action === "compare" && (from === to || !versions?.includes(from) || !versions.includes(to))) {
      return setIssue("请选择两个不同的发布版本。");
    }
    const operation = Symbol();
    request.current = operation;
    writing.current = action === "save";
    const active = () => current() && request.current === operation;
    const client = publicationClient(library, target, active);
    const release = action === "save" ? warnUntilSaved() : undefined;
    setAck(false);
    visibleRecord.current = undefined;
    setRecord(undefined);
    setPair(undefined);
    setIssue("");
    setIncludeSources(false);
    if (action === "index" || action === "save") {
      setVersions(undefined);
      setReview(undefined);
    }
    setPending(action === "save" ? "save" : "read");
    try {
      if (action === "index") {
        const list = await client.list();
        if (active()) { setVersions(list); resetPair(list); }
        if (active() && target.kind === "ranking" && !list.includes(head)) {
          const visible = await client.preview();
          if (active()) setReview(visible);
        }
      } else if (action === "compare") {
        const previous = await client.read(from);
        const next = await client.read(to);
        if (active()) setPair({ previous, current: next,
          report: publicationReport(previous, next, compareMatrixPublications(previous, next)) });
      } else {
        const result = action === "save" ? await client.save(review, includeSources) : await client.read(action);
        if (active()) {
          visibleRecord.current = result;
          setRecord(result);
          if (action === "save" && versions) {
            setVersions([head, ...versions]);
            resetPair([head, ...versions]);
          }
        }
      }
    } catch (error) {
      if (active()) setIssue(error instanceof Error ? error.message : "无法核实发布记录。");
    } finally {
      release?.();
      if (active()) {
        request.current = null;
        writing.current = false;
        setPending("");
      }
    }
  }
  function close() {
    if (!current() || writing.current) return;
    request.current = null;
    setPending("");
    releaseEntrance.current?.();
    releaseEntrance.current = undefined;
    modal.current?.close();
    visibleRecord.current = undefined;
    setRecord(undefined);
    setPair(undefined);
    setVersions(undefined);
    setReview(undefined);
    setIncludeSources(false);
    setAck(false);
    if (document.activeElement === document.body) trigger.current?.focus({ preventScroll: true });
  }
  function changePair(update: (value: number) => void, value: number) {
    setPair(undefined);
    visibleRecord.current = undefined;
    setRecord(undefined);
    setIssue("");
    setAck(false);
    setIncludeSources(false);
    update(value);
  }
  const { busy, download } = usePublicationDownload(record, () =>
    current() && !request.current && visibleRecord.current === record &&
    joinedHeaders()["X-WildBench-Library"] === library, setIssue);
  return <>
    <button type="button" id="center-publications" ref={trigger} aria-haspopup="dialog" onClick={event => {
      if (event.detail > 1 || current() || request.current) return;
      const dialog = modal.current!;
      dialog.showModal();
      releaseEntrance.current?.();
      releaseEntrance.current = retainDialogEntrance(dialog);
      void run("index");
    }}>发布快照</button>
    <dialog id="publication-dialog" ref={modal} data-export-exclude="true" aria-labelledby="publication-title"
      className={styles.panel + " " + motion.dialogEnter}
      onCancel={event => { event.preventDefault(); event.stopPropagation(); close(); }}
      onKeyDownCapture={event => {
        if ((event.key === "Enter" || event.key === " ") &&
          (event.repeat || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault();
      }}>
      <div className={styles.top}>
        <h2 id="publication-title">发布快照 · 打开时 v{head}</h2>
        <button type="button" id="publication-close" onClick={close} disabled={pending === "save" || reviewWriting}>关闭</button>
      </div>
      <div className={styles.content}>
        <strong>{target.title} · {target.id}</strong>
        <p>保存{target.kind === "ranking" ? "单榜可见主指标" : "综合排名"}的有序名单与计分数据，仅存本库，不上传。后续编辑不会修改快照。</p>
        <div className={styles.controls}>
          <button type="button" id="publication-reload" disabled={!!pending || reviewWriting} onClick={() => void run("index")}>刷新发布目录</button>
          {versions?.map(v => <button key={v} type="button" id={"publication-read-" + v}
            disabled={!!pending || reviewWriting} onClick={() => void run(v)}>复算 v{v}</button>)}
        </div>
        {versions?.length === 0 && <p>尚无发布快照。</p>}
        {versions && versions.length > 1 && <div className={styles.controls}>
          <label>基准版 <select id="publication-diff-from" className={table.version} value={from} disabled={!!pending || reviewWriting}
            onChange={e => changePair(setFrom, Number(e.target.value))}>
            {versions.map(v => <option key={v} value={v}>v{v}</option>)}
          </select></label>
          <label>目标版 <select id="publication-diff-to" className={table.version} value={to} disabled={!!pending || reviewWriting}
            onChange={e => changePair(setTo, Number(e.target.value))}>
            {versions.map(v => <option key={v} value={v}>v{v}</option>)}
          </select></label>
          <button type="button" id="publication-compare" disabled={!!pending || reviewWriting || from === to}
            onClick={() => void run("compare")}>生成升降榜</button>
        </div>}
        {canSave && review && !record && !report && <section id="ranking-publication-preview">
          <h3>核对本期公开范围 · {review.title}</h3>
          <p>{review.columns[0].label} · {review.columns[0].better === "lower" ? "越低越好" : "越高越好"} ·
            {review.topN ? "前 " + review.topN + " 项" : "全部可见行"} ·
            {review.displayOrder === "manual" ? "手动顺序展示，名次按成绩另算" : "按成绩展示"}。仅主指标，不含附列、图标和隐藏行。</p>
          {rankPublishedRows(review).map(({ row, rank }) => <p key={row.id} data-preview-row={row.id}>
            #{rank} · {publishedIdentity(row)} · {row.id}：{row.weightedScore}
          </p>)}
          {review.citations.length > 0 && <>
            <h3>可选公开出处 · 请逐项核对</h3>
            {review.citations.map(c => <p key={c.rowId} data-preview-source={c.rowId}>{c.rowId} · {c.dataset} ·
              版本 {c.datasetVersion} · 手改：{c.handEdited ? "是" : "否"}<br />{c.sourceUrl}</p>)}
            <label><input id="publication-source-ack" type="checkbox" checked={includeSources} onChange={e => {
              setAck(false);
              setIncludeSources(e.target.checked);
            }} /> 已核对上述 {review.citations.length} 条出处可公开，一并冻结</label>
          </>}
        </section>}
        {pair && <PublicationDifference report={pair.report} onDownload={(mode, save) => {
          if (!current() || request.current || joinedHeaders()["X-WildBench-Library"] !== library) {
            return setIssue("请回原工作库重新读取快照。");
          }
          setIssue("");
          try {
            checkComparisonScope(pair.previous, pair.current, mode);
            save();
          } catch (error) {
            setIssue(error instanceof PublicationScopeError ? error.message : "未生成对比文件，请重新读取两期快照后重试。");
          }
        }} />}
        {record && <PublicationReview key={"reviews-" + record.version + "-" + record.digest} record={record}
          active={() => current() && !request.current && visibleRecord.current === record &&
            joinedHeaders()["X-WildBench-Library"] === library}
          lock={value => { writing.current = value; setReviewWriting(value); }} />}
        {record && <PublicationPackageActions key={record.version + "-" + record.digest}
          record={record} busy={busy} download={download} />}
        {record && <PublicationFormats key={"formats-" + record.version + "-" + record.digest}
          record={record} onIssue={setIssue} isCurrent={() => current() && !request.current && visibleRecord.current === record &&
            joinedHeaders()["X-WildBench-Library"] === library} />}
        {record && <PublishedRows record={record} />}
      </div>
      <div className={styles.bottom}>
        {issue && <p role="alert">{issue}</p>}
        {pending && <p role="status">{pending === "save" ? "正在保存并回读…" : "正在核对发布记录…"}</p>}
        {canSave && !record && !report && <p>{target.kind === "ranking" ?
          "单榜快照需要库格式 8 或更高。低于 8 时，保存会升级；请先整库备份，旧程序可能无法打开升级后的库。" + (includeSources ? "将包含已核对的出处。" : "本期不含外部出处。") :
          "矩阵快照至少需要库格式 6；包含公开测量出处时至少需要格式 7。仅在当前库格式较低时升级，请先整库备份，旧程序可能无法打开升级后的库。"}</p>}
        <div className={styles.controls}>
          {record && <button type="button" id="publication-download"
            disabled={!!busy && busy !== "json"} aria-disabled={busy === "json" || undefined} aria-busy={busy === "json" || undefined}
            onKeyDown={event => {
              // In this native nested dialog, Firefox can leave forward Tab
              // on the final button indefinitely. Keep reverse Tab untouched.
              if (event.key !== "Tab" || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey ||
                event.nativeEvent.isComposing || event.defaultPrevented || !current()) return;
              const start = modal.current?.querySelector<HTMLButtonElement>("#publication-close:enabled");
              if (!start) return;
              event.preventDefault();
              start.focus({ preventScroll: true });
            }}
            onClick={event => { if (event.detail < 2) void download("json"); }}>下载 v{record.version} 快照 JSON</button>}
          {canSave && !record && !report && <>
            <label><input type="checkbox" id="publication-ack" checked={ack}
              onChange={event => setAck(event.target.checked)} /> {target.kind === "ranking" ? "确认上述身份和成绩可公开，保留" : "确认保留已保存的"} v{head}</label>
            <button type="button" id="publication-save" disabled={!ack || !!pending}
              onClick={event => { if (event.detail < 2) void run("save"); }}>保存 v{head} 快照</button>
          </>}
        </div>
      </div>
    </dialog>
  </>;
}
