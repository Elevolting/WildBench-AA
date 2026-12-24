"use client";

import { useRef, useState, type ClipboardEvent, type ReactNode } from "react";
import { applyMatrixRectPreview, matrixRectPreview, type MatrixRectPreview } from "../../../../shared/matrix-rect-paste";
import type { MatrixDraft } from "../../../../shared/matrix-document";
import { useUnsavedWarning } from "../../use-unsaved-warning";
import styles from "../../builder.module.css";
import dialogs from "../../editor-dialog.module.css";
import ui from "./matrix-rect-paste-control.module.css";
import { MatrixColumnUnitControl } from "./matrix-column-unit-control";
import { MatrixRangeControl } from "./matrix-range-control";
import { MatrixFillControl } from "./matrix-fill-control";

type Origin = { rowId: string; columnId: string };
type Scope = { library?: string; work?: string | null; version?: number };

export function MatrixRectPasteControl({ draft, scope, disabled, commit, children }: {
  draft: MatrixDraft;
  scope: Scope;
  disabled: boolean;
  commit: (next: MatrixDraft, expected: Scope) => Promise<boolean>;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const focus = useRef<HTMLElement | null>(null);
  const originElement = useRef<HTMLElement | null>(null);
  const writing = useRef(false);
  const [cursor, setCursor] = useState<Origin>();
  const [target, setTarget] = useState<{ origin?: Origin; scope: Scope }>();
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState("");
  useUnsavedWarning(Boolean(target && text.trim()) || saving);
  const ready = scope.library && scope.work && scope.version && draft.rowIds && draft.columnIds && !disabled;
  function locate(target: HTMLElement): Origin | undefined {
    const tagged = target.closest<HTMLElement>("[data-paste-row][data-paste-column]");
    const rowId = tagged?.dataset.pasteRow;
    const columnId = tagged?.dataset.pasteColumn;
    return rowId && columnId ? { rowId, columnId } : undefined;
  }
  const selectedRow = draft.rowIds?.indexOf(cursor?.rowId ?? "") ?? -1;
  const selectedCol = draft.columnIds?.indexOf(cursor?.columnId ?? "") ?? -1;

  function open(origin: Origin | undefined, initial: string) {
    const panel = dialog.current;
    if (writing.current || !panel || panel.open) return;
    if (!ready) {
      setNote("请先核对当前已保存版本，并完成或取消未保存的单元格。剪贴板没有被修改。");
      return;
    }
    focus.current = originElement.current?.isConnected ? originElement.current :
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setTarget({ origin, scope });
    setText(initial);
    setNote("");
    setProblem("");
    panel.showModal();
  }
  function intercept(event: ClipboardEvent<HTMLElement>) {
    if (!(event.target instanceof HTMLInputElement)) return;
    const origin = locate(event.target);
    const content = event.clipboardData.getData("text/plain");
    // Leave ordinary one-cell paste with the existing explicit cell editor.
    if (!origin || !/[\t\n\r]/.test(content)) return;
    event.preventDefault();
    setCursor(origin);
    open(origin, content);
  }
  function close() {
    if (writing.current) return;
    dialog.current?.close();
    setTarget(undefined);
    setText("");
    setProblem("");
    focus.current?.focus({ preventScroll: true });
  }
  const stale = Boolean(target && (scope.library !== target.scope.library || scope.work !== target.scope.work ||
    scope.version !== target.scope.version));
  let preview: MatrixRectPreview | undefined;
  let parseIssue = "";
  if (target?.origin?.rowId && target.origin.columnId && text && !stale) {
    try { preview = matrixRectPreview(draft, target.origin, text); }
    catch (error) { parseIssue = error instanceof Error ? error.message : String(error); }
  }
  const changes = preview?.cells.filter(cell => cell.previous !== cell.value || cell.error) ?? [];
  async function save() {
    if (writing.current || disabled || !target || !preview || stale || preview.errors.length) return;
    writing.current = true;
    setSaving(true);
    setProblem("");
    let done = false;
    try {
      const next = applyMatrixRectPreview(draft, preview);
      if (next === draft) { done = true; setNote("没有变化，没有写入。"); }
      else if (await commit(next, target.scope)) {
        done = true; setNote(`已保存 ${changes.length} 格，可撤销这一整次粘贴。`);
      } else setProblem("本次未确认保存，原始粘贴仍在。请核对当前版本或复制输入备用。");
    } catch (error) { setProblem(error instanceof Error ? error.message : String(error)); }
    finally {
      writing.current = false;
      setSaving(false);
      if (done) close();
    }
  }
  function remember(element: EventTarget) {
    if (!(element instanceof HTMLElement)) return;
    const origin = locate(element);
    if (!origin) return;
    originElement.current = element instanceof HTMLInputElement ? element : element.closest("td")?.querySelector("input") ?? null;
    setCursor(origin);
  }
  return <section onPasteCapture={intercept} onFocusCapture={event => remember(event.target)}
    onPointerDownCapture={event => { if (event.isPrimary && event.button === 0) remember(event.target); }}>
    <div className={ui.tools}>
      <button id="studio-matrix-paste-rectangle" className={styles.chipBtn} type="button"
        disabled={!ready}
        onClick={() => open(selectedRow < 0 || selectedCol < 0 ? undefined : cursor, "")}>{cursor ? "从这格粘贴区域…" : "粘贴区域…"}</button>
      <small>{selectedRow >= 0 && selectedCol >= 0
        ? `起点：第 ${selectedRow + 1} 行 · ${draft.spec.measures[selectedCol]?.label}`
        : "可以先点数值格，也可在预览中设起点。"}</small>
    </div>
    {note && <p role="status">{note}</p>}
    <MatrixColumnUnitControl draft={draft} scope={scope} disabled={disabled || Boolean(target) || saving} commit={commit} />
    <MatrixRangeControl draft={draft} scope={scope} disabled={disabled || Boolean(target) || saving} commit={commit}>
      <MatrixFillControl draft={draft} scope={scope} disabled={disabled || Boolean(target) || saving} commit={commit}>{children}</MatrixFillControl>
    </MatrixRangeControl>
    <dialog ref={dialog} className={`${dialogs.panel} ${ui.dialog}`} aria-labelledby="matrix-rect-title"
      onCancel={event => { event.preventDefault(); close(); }}>
      <h2 id="matrix-rect-title">预览矩形粘贴</h2>
      {target && <div className={ui.tools}>
        <label>起始行 <select value={target.origin?.rowId ?? ""} disabled={saving || stale}
          onChange={event => setTarget({ ...target, origin: { rowId: event.target.value, columnId: target.origin?.columnId ?? "" } })}>
          <option value="">选择行</option>
          {draft.spec.rows.map((row, index) => <option key={draft.rowIds?.[index]} value={draft.rowIds?.[index]}>
            第 {index + 1} 行 · {row.name}{row.hidden ? "（已隐藏）" : ""}
          </option>)}
        </select></label>
        <label>起始列 <select value={target.origin?.columnId ?? ""} disabled={saving || stale}
          onChange={event => setTarget({ ...target, origin: { rowId: target.origin?.rowId ?? "", columnId: event.target.value } })}>
          <option value="">选择列</option>
          {draft.spec.measures.map((measure, index) => <option key={draft.columnIds?.[index]} value={draft.columnIds?.[index]}>
            {measure.label}{measure.unit ? `（${measure.unit}）` : ""}
          </option>)}
        </select></label>
      </div>}
      <label htmlFor="matrix-rect-input">粘贴内容（可在这里更正）</label>
      <textarea id="matrix-rect-input" spellCheck={false} disabled={saving} value={text}
        onChange={event => setText(event.target.value)} />
      <p>从选中格向右、向下覆盖。留空的格会设为缺测；0 保留为有效值。不会增加行列，确认前不保存。</p>
      {stale && <p role="alert">当前作品版本已变化。本次输入仍在，复制备用后请重新选择起点。</p>}
      {(parseIssue || problem) && <p role="alert">{parseIssue || problem}</p>}
      {preview && <>
        <p>预览 {preview.height} 行 × {preview.width} 列；{changes.length} 格不同。</p>
        <div className={ui.readout} tabIndex={0} role="region" aria-label="粘贴差异">
          {preview.errors.length > 0 && <ul>{preview.errors.map((item, index) => <li key={index}>{item}</li>)}</ul>}
          <ol>{changes.map(cell => <li key={cell.rowId + "/" + cell.columnId}>
            第 {cell.row} 行 / {cell.column} 列 · {cell.rowLabel}{cell.hidden ? "（已隐藏）" : ""} / {cell.columnLabel}{cell.unit ? `（${cell.unit}）` : ""}：
            {cell.previous ?? "缺测"} → {cell.error ? `输入「${cell.text}」待修` : cell.value ?? "缺测"}
          </li>)}</ol>
        </div>
      </>}
      <div className={dialogs.actions}>
        <button type="button" className={styles.iconBtn} onClick={close} disabled={saving}>取消</button>
        <button type="button" className={styles.presetApplyBtn} disabled={saving || disabled || stale || !preview || !!preview.errors.length}
          onClick={() => void save()}>{saving ? "正在核对保存…" : "确认应用区域"}</button>
      </div>
    </dialog>
  </section>;
}
