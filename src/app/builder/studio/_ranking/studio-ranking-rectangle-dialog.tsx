"use client";
import { useLayoutEffect, useRef, useState } from "react";
import type { RankingDataset } from "../../../../shared/ranking";
import { useUnsavedWarning } from "../../use-unsaved-warning";
import dialogs from "../../editor-dialog.module.css";
import ui from "../_matrix/matrix-rect-paste-control.module.css";
import { previewRankingRectangle, validateRankingRectangleCell, type RankingRectangle } from "./studio-ranking-rectangle";

type Props = {
  dataset: RankingDataset;
  origin: RankingRectangle["origin"];
  initialText: string;
  work: { id: string; version: number };
  onCommit: (step: RankingRectangle) => Promise<boolean>;
  close: () => void;
};

export function StudioRankingRectangleDialog({ dataset, origin, initialText, work, onCommit, close }: Props) {
  const root = useRef<HTMLDialogElement>(null), writing = useRef(false);
  const [raw, setRaw] = useState(initialText);
  const [opening] = useState(() => {
    try { return { step: initialText ? previewRankingRectangle(dataset, origin, initialText) : undefined, error: "" }; }
    catch (cause) { return { step: undefined, error: cause instanceof Error ? cause.message : String(cause) }; }
  });
  const [step, setStep] = useState<RankingRectangle | undefined>(opening.step);
  const [error, setError] = useState(opening.error);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0);
  const pageSize = 20;
  const pages = Math.max(1, Math.ceil((step?.cells.length ?? 0) / pageSize));
  const problems = step?.cells.filter(cell => Boolean(cell.issue)).length ?? 0;
  const starting = dataset.models.find(row => row.rowId === origin.rowId);
  useUnsavedWarning(Boolean(raw) || busy);
  function parse(text: string) {
    try {
      const result = previewRankingRectangle(dataset, origin, text);
      setStep(result);setPage(0);setError("");
    } catch (cause) {
      setStep(undefined);
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }
  useLayoutEffect(() => {
    const dialog = root.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  async function commit() {
    if (!step || problems || step.shapeIssues.length || writing.current) return;
    writing.current = true;setBusy(true);setError("");
    try {
      if (await onCommit(step)) close();
      else setError("未核实写入，预览仍保留。请先核对榜单当前版本，再决定是否重试。");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally { writing.current = false;setBusy(false); }
  }
  const firstIssue = step?.cells.findIndex(cell => Boolean(cell.issue)) ?? -1;
  return <dialog ref={root} id="studio-ranking-rectangle-dialog" className={`${dialogs.panel} ${ui.dialog} ${ui.unitDialog} ${ui.rectangleDialog}`} aria-labelledby="studio-ranking-rectangle-heading"
    onCancel={event => { event.preventDefault(); if (!writing.current) close(); }}>
    <header><h2 id="studio-ranking-rectangle-heading">从当前格粘贴矩形</h2></header>
    <div className={ui.rectangleBody}>
    <p>目标作品：<strong>{dataset.title}</strong> · {work.id.slice(-8)} · v{work.version}</p>
    <p>起点：{starting?.name ?? "原模型已移除"} · {starting?.provider} · {origin.field === "score" ? "分数" : dataset.costLabel || "副轴"}</p>
    <p>只覆盖当前行后的分数和副轴。空副轴是缺测，空分数报错。确认前不改榜单。</p>
    <details open={!step}><summary>原始 Excel 内容</summary>
    <label>Excel 矩形内容<textarea id="studio-ranking-rectangle-input" value={raw} rows={3} spellCheck={false} disabled={busy}
      onChange={event => { setRaw(event.target.value);setStep(undefined);setError(""); }}/></label>
    <button type="button" id="studio-ranking-rectangle-preview" disabled={busy || !raw} onClick={() => parse(raw)}>预览覆盖范围</button></details>
    {step && <section aria-label="矩形覆盖预览">
      <p role="status">{step.cells.length} 格 · {step.cells.filter(cell => cell.hidden).length} 格属于隐藏行 · {problems} 格待修</p>
      {step.shapeIssues.map((issue,i) => <p key={i} role="alert">{issue}</p>)}
      {firstIssue >= 0 && <button type="button" disabled={busy}
        onClick={() => setPage(Math.floor(firstIssue / pageSize))}>跳到第一处错误</button>}
      <ol start={page*pageSize+1}>{step.cells.slice(page*pageSize,(page+1)*pageSize).map((cell,i) =>
        <li key={cell.rowId+":"+cell.field}>
          <label>{cell.name} · {cell.provider} · {cell.rowId.slice(-8)}{cell.hidden ? " · 隐藏" : ""}<br />
            剪贴板第 {cell.row} 行第 {cell.column} 列 · {cell.field === "score" ? "分数" : dataset.costLabel || "副轴"} · 原值 {cell.before ?? "缺测"}
            <input value={cell.text} aria-invalid={Boolean(cell.issue)} disabled={busy} onChange={event => {
              const index = page*pageSize+i;
              const corrected = validateRankingRectangleCell(step.context, cell, event.target.value);
              setStep(current => current && ({ ...current, cells: current.cells.map((item,j) => j===index ? corrected : item) }));
            }} />
          </label>
          {cell.issue && <small>{cell.issue}</small>}
        </li>)}</ol>
      {pages > 1 && <p><button type="button" disabled={busy || page===0} onClick={() => setPage(page-1)}>上一页</button>
        {page+1}/{pages}<button type="button" disabled={busy || page+1===pages} onClick={() => setPage(page+1)}>下一页</button></p>}
    </section>}
    {error && <p role="alert">{error}</p>}
    </div>
    <footer className={dialogs.actions}>
    <button type="button" id="studio-ranking-rectangle-cancel" disabled={busy} onClick={close}>取消矩形粘贴</button>
    <button type="button" id="studio-ranking-rectangle-apply" className={ui.unitCommit} disabled={busy || !step || Boolean(problems || step.shapeIssues.length)} onClick={() => void commit()}>
      确认覆盖矩形
    </button>
    </footer>
  </dialog>;
}
