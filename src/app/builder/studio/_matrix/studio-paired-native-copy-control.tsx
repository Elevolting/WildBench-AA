"use client";

import type { WorkAttempt } from "../../work-attempt";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { readProtectedPairedMatrix, type ProtectedPairedMatrix } from "../../../../shared/charts/paired-matrix-copy";
import type { Item } from "../../../../shared/work-items";
import { NativePairedRefused, type NativePairedCopyInput, type NativePairedCopyResult } from "./studio-paired-native-actions";
import { pairedPanelLayout } from "./studio-paired-panel-model";
import {useUnsavedWarning} from "../../use-unsaved-warning";
import styles from "../../builder.module.css";
import dialogs from "../../editor-dialog.module.css";
import ui from "./matrix-rect-paste-control.module.css";

type Attempt = WorkAttempt<NativePairedCopyResult> & { id: string };
type Capture = { library: string; item: Item; paired: ProtectedPairedMatrix };
export type NativePairedCopyPrepare = (input: NativePairedCopyInput, current: () => boolean) => Promise<Attempt>;

export function StudioPairedNativeCopyControl({ library, base, disabled, matches, prepare, openTarget }: {
  library: string; base: Item; disabled?: boolean; matches: (source: Item) => boolean; prepare: NativePairedCopyPrepare;
  openTarget?: (result: NativePairedCopyResult) => void;
}) {
  const heading = useId();
  const dialog = useRef<HTMLDialogElement>(null), trigger = useRef<HTMLButtonElement>(null);
  const generation = useRef(0);
  const owner = useRef({ library, id: base.id }), latest = useRef(matches);
  const busyLock = useRef<symbol | null>(null), checking = useRef(false);
  const attempt = useRef<Attempt | undefined>(undefined), chosen = useRef<ReadonlySet<string>>(new Set());
  const [capture, setCapture] = useState<Capture>(), [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const count = picked.size;
  const [busy, setBusy] = useState(false), [pending, setPending] = useState(false);
  const [saved, setSaved] = useState<NativePairedCopyResult>(), [issue, setIssue] = useState("");
  useUnsavedWarning(busy||pending||Boolean(capture&&count&&!saved));
  useLayoutEffect(() => {
    latest.current = matches;
    if (owner.current.library === library && owner.current.id === base.id) return;
    owner.current = { library, id: base.id };
    generation.current += 1;
    busyLock.current = null;
    checking.current = false;
    dialog.current?.close();
    attempt.current = undefined;
    chosen.current = new Set();
    setCapture(undefined); setPicked(new Set()); setBusy(false); setPending(false); setSaved(undefined); setIssue("");
  }, [base.id, library, matches]);
  useLayoutEffect(() => () => {
    generation.current += 1;
    busyLock.current = null;
  }, []);

  function open() {
    if (busyLock.current) return;
    if (pending && attempt.current && capture) { dialog.current?.showModal(); return; }
    if (disabled || !matches(base)) return;
    generation.current += 1;
    chosen.current = new Set();
    attempt.current = undefined;
    setPicked(new Set()); setSaved(undefined); setIssue("");
    try {
      const item: Item = { ...base, body: { ...base.body } };
      if (item.body.kind !== "matrix" || item.body.id !== item.id) throw new Error("未核对原作品的实际保存版本。");
      const paired = readProtectedPairedMatrix(item.body.document);
      if (paired.privateOrigin.source.library !== library) throw new Error("配对来源不属于当前工作库。");
      setCapture({ library, item, paired });
    } catch (error) {
      setCapture(undefined);
      setIssue(error instanceof Error ? error.message : String(error));
    }
    dialog.current?.showModal();
  }

  function close() {
    if (busyLock.current) return;
    dialog.current?.close();
    if (!pending) {
      generation.current += 1;
      attempt.current = undefined;
      chosen.current = new Set();
      setCapture(undefined); setPicked(new Set()); setSaved(undefined); setIssue("");
    }
    trigger.current?.focus({ preventScroll: true });
  }

  const layout = capture ? pairedPanelLayout(capture.paired) : undefined;
  const stale = !!capture && (disabled || capture.library !== library || capture.item.id !== base.id || capture.item.version !== base.version || capture.item.body.document !== base.body.document);
  async function confirm(readOnly: boolean) {
    if (!capture || !layout || busyLock.current || saved || (!readOnly && (stale || !latest.current(capture.item) || !chosen.current.size))) return;
    const token = Symbol(), session = generation.current;
    const owns = () => generation.current === session && owner.current.library === capture.library && owner.current.id === capture.item.id;
    const current = () => owns() && (checking.current || latest.current(capture.item));
    busyLock.current = token;
    checking.current = readOnly;
    setBusy(true);
    setIssue("");
    let task = attempt.current;
    let submitted = readOnly;
    try {
      if (!task && !readOnly) {
        const rows = layout.rows.filter(row => !row.row.hidden && chosen.current.has(row.id)).map(row => row.id);
        if (!rows.length || !current()) return;
        task = await prepare({ library: capture.library, item: capture.item,
          left: layout.sides[0].columnId, right: layout.sides[1].columnId, rows }, current);
        if (!current()) return;
        attempt.current = task;
      }
      if (!task || !current()) return;
      submitted = true;
      const receipt = await (readOnly ? task.verify() : task.commit());
      if (!owns()) return;
      if (receipt.id !== task.id || receipt.version !== 1 || !Number.isSafeInteger(receipt.headVersion) || receipt.headVersion < 1) {
        throw new Error("未收到对应原生配对副本的确认。");
      }
      setSaved(receipt); setPending(false); attempt.current = undefined;
    } catch (error) {
      if (owns()) {
        setIssue(error instanceof Error ? error.message : String(error));
        const uncertain = submitted && !!task && (readOnly || !(error instanceof NativePairedRefused));
        setPending(uncertain);
        if (!uncertain) attempt.current = undefined;
      }
    } finally {
      if (busyLock.current === token) {
        busyLock.current = null; checking.current = false;
        if (owns()) setBusy(false);
      }
    }
  }

  return <>
    <button type="button" id="studio-paired-copy-gallery" ref={trigger} className={styles.chipBtn} disabled={busy || (disabled && !pending)} onClick={open}>
      {pending ? "核对未确认的配对副本…" : "复制回图表库…"}
    </button>
    <dialog ref={dialog} aria-labelledby={heading} className={`${dialogs.panel} ${ui.dialog} ${ui.rectangleDialog} ${ui.unitDialog}`}
      onCancel={event => { event.preventDefault(); close(); }}>
      <header><h2 id={heading}>复制回原生可编辑配对图</h2></header>
      <div className={ui.rectangleBody}>
        {capture && layout && <>
          <p>「{capture.paired.draft.spec.title}」 · 已保存 v{capture.item.version}。须明确选择原记录；固定成对复制，不拆开左右端。</p>
          <p>口径：{layout.sides[0].measure.comparisonGroup}；{layout.sides.map(side =>
            `${side.label}：${side.measure.label}（${side.measure.unit}，${side.measure.reversed ? "反向轴" : "正向轴"}）`).join("；")}。</p>
          <fieldset className={ui.matrixCopyChoices} disabled={busy || pending || stale || !!saved}>
            <legend>选择原记录（已选 {count} 条）</legend>
            {layout.rows.filter(({ row }) => !row.hidden).map(({ row, id, origin }) => <label key={id}>
              <input type="checkbox" checked={picked.has(id)} onChange={event => {
                if (busyLock.current) return;
                const next = new Set(chosen.current);
                if (event.currentTarget.checked) next.add(id); else next.delete(id);
                chosen.current = next; setPicked(next);
              }} />
              <span>{row.name} · {row.provider} · {row.group} · 原图库第 {origin.sourceIndex + 1} 条
                {row.sourceObservation !== undefined ? ` · 来源记录 ${row.sourceObservation}` : ""}：
                {layout.sides.map(side => `${side.label} ${row.values[side.index] ?? "缺测"}`).join("；")}</span>
            </label>)}
          </fieldset>
          <p>保留原顺序、单位、作者、原值 0 和缺测；不改原作品，也不计算差值。公共图表 JSON 不带私有来源。</p>
        </>}
        {stale && !pending && !saved && <p role="alert">已保存的原版本已变化，请重新打开并选择。</p>}
        {issue && <p role="alert">{issue}</p>}
        {pending && <p role="status">创建尚未确认，可以只读核对同一操作，不会重发。</p>}
        {saved && <p role="status">已核实原生配对副本 · 当前 v{saved.headVersion}</p>}
      </div>
      <footer className={dialogs.actions}>
        <button type="button" disabled={busy} onClick={close}>{pending ? "暂不核对" : saved ? "关闭" : "取消复制"}</button>
        {!pending && !saved && <button type="button" className={ui.unitCommit} disabled={!capture || busy || stale || !count}
          onClick={() => void confirm(false)}>确认创建独立配对图</button>}
        {pending && <button type="button" className={ui.unitCommit} disabled={busy} onClick={() => void confirm(true)}>只读核对本次创建</button>}
        {saved && openTarget && <button type="button" onClick={() => openTarget(saved)}>打开已核实的图库副本</button>}
      </footer>
    </dialog>
  </>;
}
