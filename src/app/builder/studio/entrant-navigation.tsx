import { useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { pinWorkDestination } from "../work-session-headers";
import styles from "../builder.module.css";
import grid from "./_matrix/matrix-rect-paste-control.module.css";

interface EntrantNavigation {
  prefix: "studio" | "studio-matrix";
  board: string | null;
  library: () => string | undefined;
  rows: readonly (string | undefined)[];
  entrants: ReadonlyMap<string, string>;
  firstField: string | undefined;
  busy: boolean;
  hasDraft: () => boolean;
  move: (row: string, delta: -1 | 1) => void;
  setNotice: (message: string) => void;
}

function scoreInput(prefix: string, row: string, field: string) {
  const cell = `[data-entrant-grid="${prefix}"][data-entrant-row="${CSS.escape(row)}"][data-entrant-field="${CSS.escape(field)}"]`;
  return document.querySelector<HTMLInputElement>(`${cell} input:not(:disabled)`);
}

/** A keyboard-only entry before the toolbar. It never selects or edits a value. */
export function EntrantJump({ prefix, reveal }: { prefix: EntrantNavigation["prefix"]; reveal: () => void }) {
  return <button type="button" id={prefix + "-jump-entrant"} className={grid.entrantJump}
    onClick={event => {
      const trigger = event.currentTarget;
      reveal();
      requestAnimationFrame(() => {
        if (trigger.isConnected && (document.activeElement === trigger || document.activeElement === document.body)) {
          document.getElementById(prefix + "-entrant-select")?.focus();
        }
      });
    }}>跳到参评配置</button>;
}

export function fillShortcut(event: KeyboardEvent<HTMLElement>, open: () => void) {
  if (!event.altKey || event.key !== "Enter" || event.shiftKey || event.ctrlKey || event.metaKey ||
    event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat) open();
}

export function useEntrantNavigation({ prefix, board, library, rows, entrants, firstField, busy, hasDraft, move, setNotice }: EntrantNavigation) {
  const [chosen, setChosen] = useState<{ board: string; row: string }>();
  const selected = chosen && chosen.board === board && entrants.has(chosen.row) ? chosen.row : "";
  const pending = useRef<{ board: string; row: string; field: string; current: () => boolean } | null>(null);

  useLayoutEffect(() => {
    if (busy) return;
    const target = pending.current;
    pending.current = null;
    if (!target || !target.current() || target.board !== board) return;
    // Undo may remount the grid. Only the same work, row and field may reclaim lost focus.
    const input = scoreInput(prefix, target.row, target.field);
    if (!input) return;
    if (document.activeElement === document.body) input.focus({ preventScroll: true });
    if (document.activeElement === input) input.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [board, busy, prefix, rows]);

  function choose(row: string) {
    if (board && row !== selected) setChosen({ board, row });
  }

  function cell(row: string | undefined, field: string | undefined) {
    if (!board || !row || !field || !entrants.has(row)) return { "aria-keyshortcuts": "Alt+Enter" };
    return {
      "data-entrant-grid": prefix,
      "data-entrant-row": row,
      "data-entrant-field": field,
      "aria-keyshortcuts": "Alt+Enter Alt+ArrowUp Alt+ArrowDown Alt+U Alt+P",
      "aria-describedby": prefix + "-entrant-keys",
      onFocus(event: FocusEvent<HTMLElement>) {
        if (event.target instanceof HTMLInputElement) choose(row);
      },
      onKeyDown(event: KeyboardEvent<HTMLElement>) {
        const input = event.target;
        if (!(input instanceof HTMLInputElement) || event.defaultPrevented || event.nativeEvent.isComposing ||
          event.keyCode === 229 || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const key = event.key.toLowerCase();
        if (!["arrowup", "arrowdown", "u", "p"].includes(key)) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) return;
        if (busy || input.dataset.studioNumberDraft || hasDraft()) {
          setNotice("请先提交当前输入并等待保存，再使用参评行快捷键。");
          return;
        }
        const target = { board, row, field, current: pinWorkDestination(library()) };
        if (!target.current()) return;
        setNotice("");
        if (key === "u" || key === "p") {
          // Keep the toolbar's receipt checks, permissions and pending locks.
          const button = document.getElementById(prefix + (key === "u" ? "-undo" : "-export-png"));
          if (!(button instanceof HTMLButtonElement) || button.disabled || button.ariaDisabled === "true") {
            setNotice(key === "u" ? "当前没有可撤销的修改。" : "当前预览暂不能导出 PNG。");
            return;
          }
          if (key === "u") pending.current = target;
          button.click();
          return;
        }
        const offset = key === "arrowup" ? -1 : 1;
        const index = rows.indexOf(row);
        if (index < 0 || !rows[index + offset]) {
          setNotice(offset === -1 ? "已在第一行。" : "已在最后一行。");
          return;
        }
        pending.current = target;
        move(row, offset);
      },
    };
  }

  const controls = entrants.size > 0 && board && firstField ? <div className={grid.entrantNavigation}>
    <label htmlFor={prefix + "-entrant-select"}>定位参评配置</label>
    <select id={prefix + "-entrant-select"} value={selected} onChange={event => choose(event.currentTarget.value)}>
      <option value="">选择成员与档位</option>
      {Array.from(entrants, ([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select>
    <button id={prefix + "-entrant-score"} type="button" className={styles.chipBtn} disabled={!selected} onClick={() => {
      const input = scoreInput(prefix, selected, firstField);
      if (!input) { setNotice("当前参评行不可编辑，请重新选择。"); return; }
      input.focus();
      input.select();
    }}>编辑分数</button>
    <small role="status">{selected && `第 ${rows.indexOf(selected) + 1} 行 · ${entrants.get(selected)}`}</small>
    <small id={prefix + "-entrant-keys"}>在参评分数格按 Alt + ↑ / ↓ 移动整行，Alt + U 撤销上一步，Alt + P 导出当前 PNG。</small>
  </div> : null;
  return { controls, cell };
}
