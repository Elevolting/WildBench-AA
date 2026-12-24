import { createContext, useContext, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from "react";
import type { RankedModel, RankingDataset } from "../../../../shared/ranking";
import { fillShortcut } from "../entrant-navigation";
import { RankingFillHandle, StudioRankingFill } from "./studio-ranking-fill";
import { StudioRankingRectangleDialog } from "./studio-ranking-rectangle-dialog";
import type { RankingRectangle } from "./studio-ranking-rectangle";
import { StudioRankingRowActions } from "./studio-ranking-row-actions";
import type { RankingRectangleWrite, RankingRelativeRowWrite, StudioRankingEditor } from "./studio-ranking-editor";
import motion from "../../motion.module.css";
import styles from "../../builder.module.css";
import fieldStyles from "../../editor-fields.module.css";

type Cell = RankingRectangle["origin"];
export const numberFields = ["score", "cost"] as const;

type RowAction = { kind: "row"; model: RankedModel; title: string; position: { index: number; count: number };
  work: RankingRelativeRowWrite; adjacent?: HTMLElement };
type NumberAction = { origin: Cell; dataset: RankingDataset; work: RankingRectangleWrite } &
  ({ kind: "paste"; seed: string } | { kind: "fill"; through?: string });
type Dialog = (RowAction | NumberAction) & { trigger?: HTMLElement };

function numberInput(index: number, row: string, field: Cell["field"]) {
  const input = document.getElementById(`studio-model-${field}-${index}`);
  if (!(input instanceof HTMLInputElement) || input.matches(":disabled, [inert] *")) return;
  const cell = input.closest<HTMLElement>("[data-rectangle-row]");
  if (cell?.dataset.rectangleRow === row && cell.dataset.rectangleField === field) return input;
}

export function useRankingGrid(editor: StudioRankingEditor, entrants: ReadonlyMap<string, string>, setNotice: (message: string) => void) {
  const { activeBoard, dataset } = editor;
  const [dialog, setDialog] = useState<Dialog>();
  const opener = useRef<Element | null>(null);
  const closing = useRef<Dialog | undefined>(undefined);

  function show(next: Dialog) {
    opener.current = document.activeElement;
    setDialog(next);
  }

  function ready(message: string) {
    const scope = editor.numberScope();
    if (scope && !editor.hasPendingWrites() && !editor.hasUnsavedData()) return scope;
    setNotice(message);
  }

  function openRowAction(model: RankedModel, trigger: HTMLElement | undefined) {
    const target = ready("请先完成当前保存，再打开稳定模型行的操作。");
    if (!target) return;
    const rows = activeBoard.dataset.models;
    const index = rows.findIndex(row => row.rowId === model.rowId);
    if (!model.rowId || index < 0) { setNotice("该行已不在此榜单。"); return; }
    const element = trigger?.closest("tr");
    const adjacent = element?.nextElementSibling ?? element?.previousElementSibling;
    show({ kind: "row", model, title: activeBoard.dataset.title, position: { index, count: rows.length }, work: { target },
      trigger, adjacent: adjacent?.querySelector<HTMLElement>("[data-row-action-open]") ?? undefined });
  }

  function closeDialog() {
    closing.current = dialog;
    setDialog(undefined);
  }

  // The native dialog restores its opener during unmount. Return to the exact
  // cell only after that cleanup and only while this board still owns focus.
  useLayoutEffect(() => {
    if (dialog) return;
    const pending = closing.current;
    closing.current = undefined;
    if (!pending || !document.hasFocus() || document.querySelector("dialog:modal") ||
        (document.activeElement !== document.body && document.activeElement !== opener.current)) return;
    if (pending.trigger?.isConnected) pending.trigger.focus({ preventScroll: true });
    else if (pending.kind === "row") {
      const next = pending.adjacent?.isConnected ? pending.adjacent : document.getElementById("studio-ranking-batch-table");
      next?.focus({ preventScroll: true });
    }
  }, [dialog]);

  function startRectangle(cell: Cell, seed: string) {
    const target = ready("请先完成当前保存，再从该数值格粘贴矩形。");
    if (!target) return;
    const index = dataset.models.findIndex(row => row.rowId === cell.rowId);
    const trigger = numberInput(index, cell.rowId, cell.field);
    if (!trigger) { setNotice("原数值格已变化，请重新选择。"); return; }
    show({ kind: "paste", origin: cell, seed, work: { target }, trigger, dataset: activeBoard.dataset });
  }

  function pasteRectangle(event: ClipboardEvent<HTMLElement>, rowId: string | undefined, field: Cell["field"]) {
    if (!rowId) return;
    const text = event.clipboardData.getData("text/plain");
    // Preserve browser/default editing for a single number, including a single trailing newline.
    if (!/[\t]/.test(text) && !/\r?\n[\s\S]*\S/.test(text)) return;
    event.preventDefault();
    event.stopPropagation();
    startRectangle({ rowId, field }, text);
  }

  function startFill(cell: Cell, through?: string) {
    const target = ready("请先完成当前保存，再从数值格向下填充。");
    if (!target) return;
    const rows = activeBoard.dataset.models;
    const from = rows.findIndex(row => row.rowId === cell.rowId);
    if (from < 0) { setNotice("原数值格已变化，请重新选择。"); return; }
    if (through && rows.findIndex(row => row.rowId === through) <= from) {
      setNotice("请选择当前数值格同列下方的终点。");
      return;
    }
    const current = document.activeElement;
    show({ kind: "fill", origin: cell, through, work: { target }, dataset: activeBoard.dataset,
      trigger: current instanceof HTMLElement ? current : undefined });
  }

  function navigateNumbers(event: KeyboardEvent<HTMLElement>, source: number) {
    const field = event.currentTarget.dataset.rectangleField;
    const rowId = event.currentTarget.dataset.rectangleRow;
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !rowId || (field !== "score" && field !== "cost") ||
      event.nativeEvent.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey) return;
    if (event.altKey) {
      fillShortcut(event, () => {
        if (input.dataset.studioNumberDraft) setNotice("请先提交当前输入，再向下填充。");
        else startFill({ rowId, field });
      });
      return;
    }
    const key = event.key;
    if (key === "Enter" && (event.repeat || input.getAttribute("aria-invalid") === "true")) {
      event.preventDefault(); event.stopPropagation(); return;
    }
    if (dataset.models[source]?.rowId !== rowId) return;
    const fields = numberFields;
    const col = fields.indexOf(field);
    let nextRow = source, nextCol = col;
    if (key === "Enter" && !event.shiftKey) {
      nextRow++;
    } else if (key === "Tab") {
      const next = source * fields.length + col + (event.shiftKey ? -1 : 1);
      if (next < 0) return;
      nextRow = Math.floor(next / fields.length);
      nextCol = next % fields.length;
    } else {
      const editing = input.dataset.studioNumberDraft === "true" || input.selectionStart !== input.selectionEnd;
      if (editing || event.shiftKey) return;
      if (key === "ArrowLeft") nextCol--;
      else if (key === "ArrowRight") nextCol++;
      else if (key === "ArrowUp") nextRow--;
      else if (key === "ArrowDown") nextRow++;
      else return;
    }
    const nextId = dataset.models[nextRow]?.rowId, nextField = fields[nextCol];
    if (!nextId || !nextField) return;
    const target = numberInput(nextRow, nextId, nextField);
    if (target && target.closest("table") === input.closest("table")) {
      event.preventDefault();
      event.stopPropagation();
      target.focus();
    }
  }

  function cell(rowId: string | undefined, field: Cell["field"], index: number) {
    return {
      "data-rectangle-row": rowId, "data-rectangle-field": field,
      onPasteCapture: (event: ClipboardEvent<HTMLElement>) => pasteRectangle(event, rowId, field),
      onKeyDownCapture: (event: KeyboardEvent<HTMLElement>) => navigateNumbers(event, index),
    };
  }

  const modal = <>
    {dialog?.kind === "row" && <StudioRankingRowActions identity={entrants.get(dialog.model.rowId ?? "") ?? dialog.model.name} row={dialog.model} title={dialog.title} work={dialog.work.target} position={dialog.position}
      close={closeDialog} commit={async command => {
        await editor.commitRelativeRow(command, dialog.work);
        setNotice(command.kind === "copy" ? "已复制为独立行，原件不变。" :
          command.kind === "insert" ? "新行已插入所选位置，可撤销。" :
          command.kind === "set-hidden" ? (command.hidden ? "已隐藏该行，可撤销。" : "已显示该行，可撤销。") :
          command.kind === "move" ? "已移动该行，榜单使用手动顺序。可撤销。" : "已删除所选单行，可撤销。");
      }} />}
    {dialog?.kind === "fill" && <StudioRankingFill dataset={dialog.dataset} origin={dialog.origin} initialTarget={dialog.through} work={dialog.work.target}
      close={closeDialog}
      commit={async step => {
        const result = await editor.commitRectangle(step, dialog.work);
        setNotice(result === "saved" ? "已填充数值，可一次整体撤销。" : "数值未改变，没有写入。");
      }} />}
    {dialog?.kind === "paste" && <StudioRankingRectangleDialog dataset={dialog.dataset} origin={dialog.origin} initialText={dialog.seed}
      work={{ id: dialog.work.target.id, version: dialog.work.target.version }}
      close={closeDialog}
      onCommit={async preview => {
        const result = await editor.commitRectangle(preview, dialog.work);
        setNotice(result === "saved" ? "已覆盖矩形数值，可一次整体撤销。" : "数值未改变，没有写入。");
        return true;
      }} />}
  </>;
  return { modal, cell, startRectangle, startFill, openRowAction };
}

const CurrentCell = createContext<Cell | undefined>(undefined);
type Grid = ReturnType<typeof useRankingGrid>;

/** A focus move updates only the toolbar and fill affordances. The table's inputs
 * and editors keep their existing render, focus and partial number text. */
export function RankingGrid({ grid, rows, setNotice, children }: {
  grid: Grid; rows: readonly RankedModel[]; setNotice: (message: string) => void; children: ReactNode;
}) {
  const [origin, select] = useState<Cell>();
  const selected = origin && rows.some(row => row.rowId === origin.rowId) ? origin : undefined;
  const controls = <div className={fieldStyles.toolRow}>
    <button type="button" id="studio-ranking-rect-open" className={styles.chipBtn} aria-haspopup="dialog"
      onClick={() => selected ? grid.startRectangle(selected, "") : setNotice("请先选中批量表格中的分数或副轴数值格。")}>从当前格粘贴矩形…</button>
    <button type="button" id="studio-ranking-fill-open" className={styles.chipBtn} aria-haspopup="dialog"
      onClick={() => selected ? grid.startFill(selected) : setNotice("请先选中批量表格中的分数或副轴数值格。")}>向下填充…</button>
  </div>;
  return <>
    {controls}
    <div className={`${fieldStyles.editorTableWrap} ${motion.detailReveal}`} onFocusCapture={event => {
      const cell = event.target.closest<HTMLElement>("[data-rectangle-row]");
      const rowId = cell?.dataset.rectangleRow, field = cell?.dataset.rectangleField;
      if (rowId && (field === "score" || field === "cost") && (rowId !== origin?.rowId || field !== origin.field)) {
        select({ rowId, field });
      }
    }}>
      <CurrentCell.Provider value={selected}>{children}</CurrentCell.Provider>
    </div>
  </>;
}

export function CellFillHandle({ rowId, field, identity, begin }: {
  rowId: string | undefined; field: Cell["field"]; identity: string; begin: Grid["startFill"];
}) {
  const current = useContext(CurrentCell);
  return rowId && current?.rowId === rowId && current.field === field
    ? <RankingFillHandle identity={identity} origin={current} begin={begin} /> : null;
}
