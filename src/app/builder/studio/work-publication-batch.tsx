import { useRef, useState } from "react";
import { batchTemplates, enqueuePublication, exportPublicationBatch, runPublicationBatch,
  type BatchJob, type BatchTemplate } from "../../../shared/publication-batch";
import type { WorkSummary } from "../../../shared/work-library";
import { joinedHeaders } from "../work-session-headers";
import { publicationClient } from "./work-publication-client";
import { renderBatchPng } from "./publication-batch-render";
import styles from "./work-history-panel.module.css";

const templates = Object.keys(batchTemplates) as BatchTemplate[];
const labels = { queued: "待导出", running: "导出中", failed: "失败", cancelled: "已取消", success: "成功" };
const busyLabels = { list: "读取发布目录…", add: "核对版本…", run: "逐项导图…", zip: "核对图片并打包…" };

export function WorkPublicationBatch({ library, works }: { library: string; works: WorkSummary[] }) {
  const modal = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const operation = useRef<symbol | null>(null);
  const [busy, setBusy] = useState<keyof typeof busyLabels | "">("");
  const [issue, setIssue] = useState("");
  const [selected, setSelected] = useState("");
  const [versions, setVersions] = useState<number[]>([]);
  const [version, setVersion] = useState(0);
  const [included, setIncluded] = useState<BatchTemplate[]>(templates);
  const [jobs, setJobs] = useState<BatchJob[]>([]);
  const [stopping, setStopping] = useState(false);
  const stop = useRef(false);
  const choices = works.filter(w => !w.trashed && w.kind === "matrix");
  const target = choices.find(work => work.id === selected);
  const finished = jobs.length > 0 && jobs.every(job => job.status !== "queued" && job.status !== "running");
  const successes = jobs.filter(job => job.status === "success").length;
  function joined() {
    return !!modal.current?.open && joinedHeaders()["X-WildBench-Library"] === library;
  }

  async function execute(command: keyof typeof busyLabels, id = "") {
    if (operation.current || !modal.current?.open) return;
    if (!joined()) return setIssue("工作库已切换，请回原库重新选择。");
    const token = Symbol(command);
    operation.current = token;
    stop.current = false;
    const active = () => !stop.current && operation.current === token && joined();
    setBusy(command);
    setIssue("");
    try {
      if (command === "list") {
        setSelected(id);
        setVersion(0);
        setVersions([]);
        const work = choices.find(entry => entry.id === id);
        if (!work) return;
        const result = await publicationClient(library, work, active).list();
        if (active()) {
          setVersions(result);
          if (!result.length) setIssue("本作品尚未保存发布快照。");
        }
      } else if (command === "add") {
        if (!target || !versions.includes(version)) return;
        const pinned = await publicationClient(library, target, active).read(version);
        if (active()) setJobs(enqueuePublication(jobs, target, pinned, included));
      } else if (command === "run") {
        await runPublicationBatch(jobs, {
          library, active, render: renderBatchPng,
          read: job => publicationClient(library, job.work, active).read(job.version),
          update: next => { if (operation.current === token) setJobs(next); },
        });
      } else if (finished) {
        const { name, bytes } = await exportPublicationBatch(jobs);
        if (!active()) return;
        const url = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = name;
        document.body.append(link);
        try { link.click(); } finally {
          link.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 2000);
        }
      }
    } catch (error) {
      if (active()) setIssue(error instanceof Error ? error.message : "无法完成本次导图操作。");
    } finally {
      if (operation.current === token) {
        operation.current = null;
        setBusy("");
        setStopping(false);
        if (!joined()) setIssue("工作库已切换，本次操作已停止。");
      }
    }
  }

  function cancel() {
    stop.current = true;
    setStopping(true);
  }
  function close() {
    if (busy === "run") return cancel();
    operation.current = null;
    setBusy("");
    modal.current?.close();
    trigger.current?.focus({ preventScroll: true });
  }
  return <>
    <button type="button" ref={trigger} id="center-batch" onClick={event => {
      if (event.detail < 2 && !modal.current?.open) modal.current?.showModal();
    }}>批量导图 · 发布快照</button>
    <dialog ref={modal} id="batch-dialog" aria-labelledby="batch-title" className={styles.panel}
      data-export-exclude="true" onCancel={event => { event.stopPropagation(); event.preventDefault(); close(); }}
      onKeyDownCapture={event => {
        if ((event.key === "Enter" || event.key === " ") &&
            (event.repeat || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) {
          event.preventDefault(); event.stopPropagation();
        }
      }}>
      <div className={styles.top}>
        <h2 id="batch-title">批量导图 · 矩阵</h2>
        <button id="batch-close" type="button" onClick={close} disabled={busy === "run"}>关闭</button>
      </div>
      <div className={styles.content}>
        <p>每次只处理一张。使用已发布版本，不读取当前草稿或图标。每批最多 16 张，PNG 共 32 MiB 以内。</p>
        <p>关闭作品中心前请下载结果。本批序号对应原件，下载清单不含工作库或作品 ID。</p>
        <div className={styles.controls}>
          <label>作品<select id="batch-work" value={selected} disabled={!!busy} onChange={e => void execute("list", e.target.value)}>
            <option value="">选择矩阵</option>
            {choices.map(work => <option value={work.id} key={work.id}>{work.title} · {work.id}</option>)}
          </select></label>
          <label>发布版本<select id="batch-version" value={version} disabled={!!busy || !versions.length}
            onChange={e => setVersion(Number(e.target.value))}>
            <option value={0}>请选择版本</option>
            {versions.map(n => <option key={n} value={n}>v{n}</option>)}
          </select></label>
        </div>
        <div className={styles.controls}>
          {templates.map(t => <label key={t}><input type="checkbox" id={"batch-" + t} disabled={!!busy}
            checked={included.includes(t)} onChange={e => setIncluded(e.target.checked
              ? templates.filter(v => v === t || included.includes(v)) : included.filter(v => v !== t))} />
            {batchTemplates[t]}</label>)}
          <button type="button" id="batch-add" disabled={!!busy || !target || !included.length || !versions.includes(version)}
            onClick={event => { if (event.detail < 2) void execute("add"); }}>加入队列</button>
        </div>
        {jobs.map(job => <section key={job.ordinal} data-batch-ordinal={job.ordinal} data-batch-work={job.work.id}
          data-batch-template={job.template} data-batch-status={job.status} data-batch-attempts={job.attempts}
          data-batch-digest={job.digest} data-batch-sha256={job.result?.sha256}>
          <strong>#{job.ordinal} · 原件 {job.sourceSlot} · v{job.version} · {batchTemplates[job.template]} · {labels[job.status]}</strong>
          <p>{job.work.title} · {job.work.id} · 快照 {job.digest.slice(0, 12)}</p>
          {job.error && <p>{job.error}</p>}
          {job.result && <p>{job.result.file} · {job.result.png.length} B</p>}
        </section>)}
      </div>
      <div className={styles.bottom}>
        <p role="status">{stopping ? "正在取消，已完成的图片会保留…" : busy ? busyLabels[busy] :
          jobs.length ? "已成功 " + successes + " / " + jobs.length + "，可下载清单核对各项。" : "尚未加入任务。"}</p>
        {issue && <p role="alert">{issue}</p>}
        <div className={styles.controls}>
          {busy === "run" ? <button type="button" id="batch-cancel" onClick={event => { if (event.detail < 2) cancel(); }} disabled={stopping}>取消剩余任务</button>
            : finished ? <button type="button" id="batch-retry" disabled={!!busy || successes === jobs.length}
              onClick={event => { if (event.detail < 2) void execute("run"); }}>仅重试未成功项</button>
            : <button type="button" id="batch-start" disabled={!!busy || !jobs.length}
              onClick={event => { if (event.detail < 2) void execute("run"); }}>开始导图</button>}
          <button type="button" id="batch-download" disabled={!!busy || !finished}
            onClick={event => { if (event.detail < 2) void execute("zip"); }}>下载 ZIP 与清单</button>
          <button type="button" id="batch-clear" disabled={!!busy || !jobs.length} onClick={event => {
            if (event.detail < 2 && window.confirm("清空本批队列及尚未下载的图片？已下载的文件不变。")) {
              setJobs([]);
              setIssue("");
            }
          }}>清空本批</button>
        </div>
      </div>
    </dialog>
  </>;
}
