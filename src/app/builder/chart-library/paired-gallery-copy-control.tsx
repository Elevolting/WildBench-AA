"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import type { Item } from "../../../shared/work-items";
import { validId } from "../../../shared/work-library";
import { joinedHeaders } from "../work-session-headers";
import { useUnsavedWarning } from "../use-unsaved-warning";
import styles from "../builder.module.css";
import dialogs from "../editor-dialog.module.css";
import ui from "./library.module.css";
import { isExactPairedGallerySource, pairedGalleryCopyPreview, pairedGalleryOriginalIndices,
  type PairedGalleryCopyPreview } from "./paired-gallery-copy-preview";

type Receipt = { id: string; version: number };
type Prepared = { id: string; commit: () => Promise<Receipt>; verify: () => Promise<Receipt> };
type Selection = { library: string; item: Item; originalIndices: readonly number[] };
type Props = { library?: string; base?: Item; disabled: boolean; matches: (item: Item) => boolean;
  prepare: (selection: Selection, stillCurrent: () => boolean) => Promise<Prepared> };
type Capture = { library: string; item: Item; frozen: Item; preview: PairedGalleryCopyPreview };
type Pending = { prepared: Prepared; capture: Capture; verifyOnly: boolean };

function raw(value: number | null) {
  return value === null ? "缺测" : String(value);
}

export function PairedGalleryCopyReview({ preview, version, checked, disabled, toggle }: {
  preview: PairedGalleryCopyPreview; version: number; checked: ReadonlySet<number>; disabled: boolean;
  toggle: (index: number, checked: boolean) => void;
}) {
  return <>
    <p>原图「{preview.title}」 · v{version}。左右端原值作为完整一对复制，不能拆列、换算或计算差值。</p>
    <p style={{ overflowWrap: "anywhere" }}>
      左端：{preview.left.label}（{preview.left.unit ?? "单位未登记"}）；
      右端：{preview.right.label}（{preview.right.unit ?? "单位未登记"}）。
    </p>
    {!preview.blocked && <p style={{ overflowWrap: "anywhere" }}>
      比较口径：{preview.left.comparisonGroup} · 线性尺度 · {preview.left.better === "lower" ? "越低越好" : "越高越好"} ·
      {preview.left.reversed ? "反向轴" : "正向轴"}。已选 {checked.size} 条原记录；保留实测 0 和缺测。
    </p>}
    {preview.blocked && <p role="alert">{preview.blocked}</p>}
    <fieldset disabled={disabled || !!preview.blocked} className={ui.editableCopyRoster} style={{ minWidth: 0, overflowWrap: "anywhere" }}>
      <legend>原配对记录，按保存顺序</legend>
      {preview.rows.filter(row => !row.hidden).map(row => <label key={row.index}>
        <input type="checkbox" checked={checked.has(row.index)} aria-label={`选择原图库第 ${row.index + 1} 条`}
          onChange={event => toggle(row.index, event.currentTarget.checked)} />
        <span>原图库第 {row.index + 1} 条 · {row.name} · {row.provider} · {row.group}
          {row.sourceObservation === undefined ? "" : ` · 原观测号 ${row.sourceObservation}`}
          <br />
          左端 {raw(row.values[0])} · 右端 {raw(row.values[1])}
        </span>
      </label>)}
    </fieldset>
  </>;
}

/** Pending verification is retained across dialog close while mounted. The
 * injected prepare performs no writes; only commit may submit, exactly once.
 * Mount only for the joined paired source. No local storage, navigation or
 * production transport is implied here.
 */
export function PairedGalleryCopyControl(props: Props) {
  const { library, base, disabled } = props;
  const [capture, setCapture] = useState<Capture>();
  const [checked, setChecked] = useState<ReadonlySet<number>>(() => new Set());
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingLibrary, setPendingLibrary] = useState<string>();
  const pending = pendingLibrary !== undefined;
  const [receipt, setReceipt] = useState<Receipt>();
  const dialog = useRef<HTMLDialogElement>(null), trigger = useRef<HTMLButtonElement>(null);
  const currentProps = useRef(props), currentCapture = useRef<Capture | undefined>(undefined);
  const currentPicks = useRef<ReadonlySet<number>>(new Set());
  const action = useRef<symbol | null>(null), retained = useRef<Pending | undefined>(undefined);
  const completed = useRef<Receipt | undefined>(undefined);
  const titleId = useId();
  useLayoutEffect(() => { currentProps.current = props; }, [props]);
  useLayoutEffect(() => {
    const visible = currentCapture.current;
    if (visible && visible.library !== library) dialog.current?.close();
  }, [library]);
  useLayoutEffect(() => () => { currentCapture.current = undefined; action.current = null; }, []);
  useUnsavedWarning(busy || pending || Boolean(capture && checked.size && !receipt));

  function setPicks(picks: ReadonlySet<number>) {
    currentPicks.current = picks;
    setChecked(picks);
  }

  function worksIn(library: string) {
    return currentProps.current.library === library && joinedHeaders()["X-WildBench-Library"] === library;
  }

  function inScope(target: Capture) {
    return currentCapture.current === target && worksIn(target.library) && Boolean(dialog.current?.open);
  }

  function isFresh(target: Capture) {
    const latest = currentProps.current;
    return inScope(target) && !latest.disabled && latest.matches(target.item) &&
      isExactPairedGallerySource(latest.base, target.frozen);
  }

  function open() {
    const latest = currentProps.current;
    if (!latest.library || latest.disabled || action.current || !worksIn(latest.library)) return;
    const old = retained.current;
    if (old) {
      if (old.capture.library === latest.library) dialog.current?.showModal();
      return;
    }
    if (!latest.base || !latest.matches(latest.base)) return;
    completed.current = undefined;
    setIssue(""); setReceipt(undefined); setPicks(new Set());
    currentCapture.current = undefined;
    setCapture(undefined);
    try {
      const frozen = { ...latest.base, body: { ...latest.base.body } };
      const next = { library: latest.library, item: latest.base, frozen, preview: pairedGalleryCopyPreview(latest.library, frozen) };
      currentCapture.current = next;
      setCapture(next);
    } catch (error) {
      setIssue(error instanceof Error ? error.message : "无法读取原配对图。");
    }
    dialog.current?.showModal();
  }

  function close() {
    if (action.current) return;
    dialog.current?.close();
    if (!retained.current) {
      currentCapture.current = undefined;
      setCapture(undefined);
      setPicks(new Set());
      completed.current = undefined;
      setReceipt(undefined);
      setIssue("");
    }
    trigger.current?.focus({ preventScroll: true });
  }

  function toggle(index: number, selected: boolean) {
    const target = currentCapture.current;
    if (!target || action.current || retained.current || !isFresh(target) || target.preview.blocked ||
        !target.preview.rows.some(row => row.index === index && !row.hidden)) return;
    const next = new Set(currentPicks.current);
    if (selected) next.add(index);
    else next.delete(index);
    setPicks(next); setIssue("");
  }

  async function run(verifyOnly = false) {
    const target = currentCapture.current;
    if (!target || action.current || !inScope(target) || (!verifyOnly && (completed.current || retained.current))) return;
    const previous = retained.current;
    if (verifyOnly && (!previous || previous.capture !== target)) return;
    if (verifyOnly && currentProps.current.disabled) return;
    if (!verifyOnly && !isFresh(target)) { setIssue("原图或工作库已变化，请重新选择。"); return; }
    const indices = verifyOnly ? [] : pairedGalleryOriginalIndices(target.preview, currentPicks.current);
    if (!verifyOnly && !indices.length) return;

    const job = Symbol();
    action.current = job;
    setBusy(true); setIssue("");
    let submitted = previous;
    try {
      // The guard handed to the adapter uses the original head for a write.
      // A receipt check can still read the same operation after that source advances.
      const mode = previous ?? { verifyOnly: false };
      mode.verifyOnly = verifyOnly;
      const stillCurrent = () => inScope(target) && (mode.verifyOnly ? !currentProps.current.disabled : isFresh(target));
      if (!stillCurrent()) return;
      if (!submitted) {
        const prepared = await currentProps.current.prepare({ library: target.library, item: target.frozen, originalIndices: indices },
          stillCurrent);
        if (!stillCurrent()) return;
        if (!validId(prepared?.id) || prepared.id === target.frozen.id || typeof prepared.commit !== "function" ||
            typeof prepared.verify !== "function") throw new TypeError("无法核对独立副本标识；未提交。");
        // Keep the same guard object for the lifetime of the operation.
        submitted = Object.assign(mode, { prepared, capture: target });
        retained.current = submitted;
        setPendingLibrary(submitted.capture.library);
      }
      const confirmed = await (verifyOnly ? submitted.prepared.verify() : submitted.prepared.commit());
      if (confirmed?.id !== submitted.prepared.id || confirmed.version !== 1) throw new Error("回执与本次初建不一致。");
      // The exact receipt is useful even if the original source is no longer live.
      if (inScope(target)) {
        retained.current = undefined;
        setPendingLibrary(undefined);
        completed.current = confirmed;
        setReceipt(confirmed);
      }
    } catch {
      if (inScope(target)) setIssue(submitted
        ? "尚未核对本次创建结果。保留同一操作，只读核对，不再提交。"
        : "未能准备可核对的配对副本，未提交。请刷新原图。");
    } finally {
      if (action.current === job) {
        action.current = null;
        setBusy(false);
      }
    }
  }

  const pendingHere = pending && pendingLibrary === library;
  const fresh = !!capture && capture.library === library && !!base && !disabled &&
    isExactPairedGallerySource(base, capture.frozen);
  const available = !!library && !!base && !disabled;
  if (!available && !pendingHere && !capture && !issue) return null;
  return <>
    <button type="button" id="library-editable-copy" ref={trigger} className={styles.iconBtn} disabled={disabled || (!available && !pendingHere)} onClick={open}>
      {pendingHere ? "核对待确认配对副本…" : "复制配对原值…"}
    </button>
    <dialog ref={dialog} aria-labelledby={titleId} className={`${dialogs.panel} ${styles.formControls} ${ui.editableCopyDialog}`} data-export-exclude="true"
      onCancel={event => { event.preventDefault(); close(); }}>
      <h2 id={titleId}>复制完整配对原值</h2>
      {capture?.library === library && capture && <PairedGalleryCopyReview preview={capture.preview} version={capture.frozen.version}
        checked={checked} disabled={!fresh || busy || pendingHere || !!receipt} toggle={toggle} />}
      {capture && !fresh && !pendingHere && !receipt && <p role="alert">原图或工作库已变化，未提交。</p>}
      {issue && <p role="alert">{issue}</p>}
      {pendingHere && <p>本次提交尚未确认。暂时关闭后，可在此对同一操作只读核对。</p>}
      {receipt && <p role="status">已核对独立配对副本 v{receipt.version}。</p>}
      <div className={dialogs.actions}>
        <button type="button" className={styles.iconBtn} disabled={busy} onClick={close}>{pendingHere ? "暂不核对" : receipt ? "关闭" : "取消"}</button>
        {fresh && capture && !pendingHere && !receipt && <button type="button" className={styles.presetApplyBtn}
          disabled={busy || disabled || !!capture.preview.blocked || !checked.size} onClick={() => void run()}>创建独立配对副本</button>}
        {receipt && <a className={styles.presetApplyBtn} href={"/builder/studio?open="+encodeURIComponent(receipt.id)+"&protected=paired"}>到 Studio 编辑副本</a>}
        {pendingHere && <button type="button" className={styles.presetApplyBtn} disabled={busy || disabled}
          onClick={() => void run(true)}>只读核对本次创建</button>}
      </div>
    </dialog>
  </>;
}
