import { useMatrixRangeCells } from "./matrix-range-control";
import { matrixCellKey } from "../../../../shared/matrix-cell-appearance";
import { MatrixFillHandle } from "./matrix-fill-control";
import type { useEntrantNavigation } from "../entrant-navigation";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { dropPartial, keepPartial, type NumberPartial } from "../partial-number";
import { refreshPartials, PartialNumberShelf } from "../partial-number-shelf";
import { parseMatrixCellEdit } from "../../../../shared/matrix-import";
import { useUnsavedWarning } from "../../use-unsaved-warning";
import type { MatrixSession } from "./studio-matrix-session";
import { Trash2 } from "lucide-react";
import { guardPointerContinuation, onBoardAction } from "../../board-action";
import type { MatrixRowAction } from "./matrix-edits";
import type { MetricRow } from "../../../../shared/charts/chart-spec";
import { MatrixCellInput, MatrixColorInput, MatrixProviderInput, MatrixTextInput } from "./studio-matrix-inputs";
import type { MatrixVisuals } from "./studio-matrix-visuals";
import { StudioCoveredColor, StudioRowColorHint, StudioColumnHeader, StudioRowVisibility } from "../../studio-table-controls";
import styles from "../../builder.module.css";
import fieldStyles from "../../editor-fields.module.css";
import motion from "../../motion.module.css";
import dialogs from "../../editor-dialog.module.css";
import rowUi from "./matrix-rect-paste-control.module.css";

interface BatchActions {
  editMeasureLabel: (index: number, label: string) => string | null;
  currentProvider: (row: number) => string | undefined;
  updateRow: (row: number, patch: Partial<MetricRow>) => Promise<boolean>;
  setRowColor: (row: number, value: string | null) => Promise<boolean>;
  updateCellValue: (metric: number, row: number, score: number | null) => Promise<boolean>;
  editStableRow: (rowId: string, action: MatrixRowAction | "visibility" | "delete") => Promise<boolean>;
}

interface PartialCell {
  work: string;
  version: number;
  generation: number;
  row: string;
  column: string;
  label: string;
  text: string;
  issue: string;
  fragment?: NumberPartial;
  warning?: string;
  phase: "editing" | "invalid" | "saving" | "held";
}

// Event-time ledger for this MatrixEditor only. React state is its render snapshot.
// The object reference, not a row index or the input text, is the CAS token.
export function useBatchPartials({ joined, draftId, sessionKey, saved, currentDraft, slotGeneration, review, saveStatus }: MatrixSession) {
  const live = useRef(new Map<string, PartialCell>());
  const inFlight = useRef(new Map<string, PartialCell>());
  const [items, setItems] = useState<ReadonlyMap<string, PartialCell>>(() => new Map());
  useUnsavedWarning(items.size > 0);
  const work = joined && joined.id === draftId ? JSON.stringify([joined.library, draftId]) : null;
  const version = joined?.version ?? 0;
  const draft = saved.draft;
  const scope = joined && work && version > 0 ?
    { library: joined.library, kind: "matrix" as const, id: joined.id, version } : undefined;
  const [warning, warn] = useState("");

  function clear(fragment?: NumberPartial) {
    if (!fragment) return;
    warn(dropPartial(fragment, fragment) ?? "");
    refreshPartials();
  }

  function identity(data: typeof draft, r: number, c: number) {
    const row = data.spec.rows[r], measure = data.spec.measures[c];
    const rowId = data.rowIds?.[r], columnId = data.columnIds?.[c];
    if (!work || !rowId || !columnId || !row || !measure) return null;
    return JSON.stringify([work, sessionKey, version, rowId, columnId,
      row.name, row.provider, measure, row.values[c]]);
  }

  function replace(key: string, before: PartialCell | undefined, next?: PartialCell) {
    const map = live.current;
    if (map.get(key) !== before) return false;
    if (next) map.set(key, next);
    else {
      map.delete(key);
      clear(before?.fragment);
    }
    setItems(new Map(map));
    return true;
  }

  function cell(r: number, c: number, commit: BatchActions["updateCellValue"]) {
    const key = identity(draft, r, c);
    const row = draft.rowIds?.[r], column = draft.columnIds?.[c];
    if (!joined || !key || !work || !row || !column) return;
    const item = items.get(key);
    const lane = JSON.stringify([work, row, column]);
    const sameSession = (token: PartialCell) => slotGeneration.current === token.generation &&
      joined.id === draftId && JSON.stringify([joined.library, joined.id]) === token.work;
    return {
      text: item?.text ?? null,
      issue: item?.issue ?? "",
      edit(text: string) {
        const prior = live.current.get(key);
        if (prior?.text === text) return;
        const priorFile = prior?.phase === "saving" ? undefined : prior?.fragment;
        const local = scope && keepPartial({ ...scope, row, field: column, initial: draft.spec.rows[r].values[c] ?? null },
          text, priorFile);
        replace(key, prior, { work, version, row, column, text, generation: slotGeneration.current,
          fragment: local?.item ?? priorFile, warning: local?.issue,
          label: draft.spec.rows[r].name + " / " + draft.spec.measures[c].label,
          phase: "editing", issue: "" });
        if (priorFile && local?.item && priorFile.token !== local.item.token) refreshPartials();
      },
      cancel(text: string) {
        const entry = live.current.get(key);
        if (entry && entry.phase !== "saving" && entry.text === text && sameSession(entry)) replace(key, entry);
      },
      async blur(text: string, parse: () => number | null) {
        const entry = live.current.get(key);
        if (!entry || entry.phase !== "editing" || entry.text !== text) return;
        try {
          if (!sameSession(entry) || joined.version !== entry.version || identity(currentDraft(), r, c) !== key) {
            replace(key, entry, { ...entry, phase: "held", issue: "当前版本或单元格已变化，未提交这条输入。" });
            return;
          }
        } catch (error) {
          const issue = "无法核对单元格，未提交。" + (error instanceof Error ? error.message : String(error));
          replace(key, entry, { ...entry, phase: "held", issue });
          return;
        }
        let parsed: number | null;
        try {
          parsed = parse();
        } catch (error) {
          const issue = "输入未保存，旧值已保留。" + (error instanceof Error ? error.message : String(error));
          replace(key, entry, { ...entry, phase: "invalid", issue });
          return;
        }
        // A new token can replace the visible entry before the old promise settles.
        // Never mistake an optimistic value for a confirmed no-op while that save is pending.
        if (inFlight.current.has(lane)) {
          replace(key, entry, { ...entry, phase: "held", issue: "该格仍在保存，已保留新输入，请核对后再编辑。" });
          return;
        }
        if (parsed === (draft.spec.rows[r].values[c] ?? null)) {
          if (review || saveStatus.state !== "saved") {
            replace(key, entry, { ...entry, phase: "held", issue: "显示值尚待核实，请先核对原保存状态。" });
            return;
          }
          replace(key, entry);
          return;
        }
        const sending: PartialCell = { ...entry, phase: "saving" };
        if (!replace(key, entry, sending)) return;
        inFlight.current.set(lane, sending);
        let issue = "未确认保存，请查看原保存提示。若已有待核对记录，请使用原记录核对。";
        try {
          const accepted = await commit(c, r, parsed);
          if (accepted === true && sameSession(sending)) {
            if (!replace(key, sending)) clear(sending.fragment);
            return;
          }
        } catch (error) {
          issue = "未确认保存。" + (error instanceof Error ? error.message : String(error));
        } finally {
          if (inFlight.current.get(lane) === sending) inFlight.current.delete(lane);
        }
        replace(key, sending, { ...sending, phase: "held", issue });
      },
    };
  }

  const notices = [];
  let hasDraft = false;
  for (const [key, item] of items) {
    if (item.work !== work || item.phase === "saving") continue;
    hasDraft = true;
    const r = draft.rowIds?.indexOf(item.row) ?? -1, c = draft.columnIds?.indexOf(item.column) ?? -1;
    if (identity(draft, r, c) === key) {
      if (item.issue) notices.push(
        <small key={key} role="status">{item.label}：{item.issue} {item.fragment && !item.warning ? "数字片段已暂存于本浏览器。" : "本次输入仅在本页保留。"}不替代原表的保存和核对记录。请展开数据表修正，或在该格按 Esc 放弃本页输入。</small>
      );
      continue;
    }
    notices.push(<div key={key} role="status" className={styles.error}>
      原 v{item.version} 的本页输入，不自动套用。{item.issue} 离开页面前请自行复制：
      {item.label}（行 {item.row}，列 {item.column}）<code>{JSON.stringify(item.text)}</code>
      <button type="button" className={styles.chipBtn} onClick={event => onBoardAction(() => {
        if (window.confirm("只放弃这条本页输入？不会修改工作库或删除待核对记录。")) replace(key, item);
      })(event)}>放弃此条输入</button>
    </div>);
  }
  function shelf(blocked: boolean, reveal: (r: number, c: number) => void) {
    if (!scope || !joined) return null;
    const local = [...items.values()].filter(entry => entry.work === work);
    return <PartialNumberShelf key={JSON.stringify(scope)} scope={scope}
      currentScope={() => ({ library: joined.library, kind: "matrix", id: joined.id, version: joined.version })}
      active={new Set(local.flatMap(entry => entry.fragment ? [entry.fragment.token] : []))}
      warning={local.find(entry => entry.warning)?.warning ?? warning}
      matchesHead={item => {
        if (saveStatus.state !== "saved" || review || joined.id !== draftId ||
            joined.version !== version || currentDraft() !== draft || saved.issue) return false;
        const r = draft.rowIds?.indexOf(item.row) ?? -1, c = draft.columnIds?.indexOf(item.field) ?? -1;
        if (r < 0 || c < 0) return false;
        try {
          return parseMatrixCellEdit(item.text, draft.spec.measures[c].format) === (draft.spec.rows[r].values[c] ?? null);
        } catch { return false; }
      }}
      target={item => {
        if (blocked || joined.id !== draftId || joined.version !== version || currentDraft() !== draft) return;
        const row = item.row, column = item.field;
        const r = draft.rowIds?.indexOf(row) ?? -1, c = draft.columnIds?.indexOf(column) ?? -1;
        const key = identity(draft, r, c);
        if (!work || !key || live.current.has(key)) return;
        const model = draft.spec.rows[r], measure = draft.spec.measures[c];
        return { cell: { ...scope, row, field: column, initial: model.values[c] ?? null }, fill() {
          let issue = "";
          try { parseMatrixCellEdit(item.text, measure.format); }
          catch { issue = "数值尚未输入完整。"; }
          // A recovery click and subsequent focus changes can never initiate a write.
          replace(key, undefined, { work, version, row, column, text: item.text, generation: slotGeneration.current,
            fragment: item, label: model.name + " / " + measure.label, phase: "held",
            issue: "已取回，尚未提交。" + issue + "请修改后再保存。" });
          reveal(r, c);
        } };
      }} />;
  }
  return { cell, notices, hasDraft, shelf };
}

interface CellRecoveryHint {
  row: string;
  column: string;
  operationId: string;
  action: RefObject<HTMLButtonElement | null>;
}

function hasEditingFocus() {
  return !!document.activeElement?.closest("input, textarea, [contenteditable=true], [role=textbox]");
}

function MatrixCellSaveNotice({ action, operationId, row, column }: CellRecoveryHint) {
  const [offscreen, setOffscreen] = useState(false);
  useEffect(() => {
    const original = action.current;
    if (original?.dataset.operationId !== operationId) return;
    const narrow = window.matchMedia("(max-width: 680px)");
    let observer: IntersectionObserver | undefined;
    function observe() {
      observer?.disconnect();
      observer = undefined;
      if (!narrow.matches || !original) return;
      observer = new IntersectionObserver(([entry]) => setOffscreen(!entry.isIntersecting));
      observer.observe(original);
    }
    observe();
    narrow.addEventListener("change", observe);
    return () => {
      narrow.removeEventListener("change", observe);
      observer?.disconnect();
    };
  }, [action, operationId]);

  if (!offscreen) return null;
  function viewOperation(pointer?: MouseEvent) {
    const original = action.current;
    if (hasEditingFocus() || original?.dataset.operationId !== operationId || original.disabled) return;
    // This is a link to the already presented action, not that action.
    // A quick second tap at the old position can land on a different
    // control after native focus scrolls the target into the viewport.
    if (pointer) guardPointerContinuation(pointer, original.ownerDocument.defaultView);
    original.focus();
  }
  return <span className={styles.studioNumberSaveNotice} data-testid="studio-matrix-cell-save-notice"
    data-row-id={row} data-column-id={column} data-operation-id={operationId}>
    <span aria-hidden="true">待核对</span>
    <button type="button" className={styles.chipBtn} aria-label="查看矩阵单元格保存问题"
      onPointerDown={event => { if (hasEditingFocus()) event.preventDefault(); }}
      onMouseDown={event => { if (hasEditingFocus()) event.preventDefault(); }}
      onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }}
      onKeyUp={event => {
        // Retain held Enter on the read-only control until release. A held
        // key must not continue into the focused Retry button.
        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          viewOperation();
        }
      }}
      onClick={event => { if (event.detail <= 1) viewOperation(event.nativeEvent); }}>查看</button>
  </span>;
}

export function MatrixBatchTable({ visuals, colorKey, actions, partial, failedCell, entrants, cellProps }: {
  entrants: ReadonlyMap<string, string>;
  cellProps: ReturnType<typeof useEntrantNavigation>["cell"];
  partial: ReturnType<typeof useBatchPartials>["cell"];
  visuals: MatrixVisuals;
  colorKey: string;
  actions: BatchActions;
  failedCell?: CellRecoveryHint;
}) {
  const { draft: { spec, appearance: { rowColorOverrides } }, rowColors, baseRowColors } = visuals;
  const overrides = new Map(visuals.presentation.figureStyle?.rowColors?.map(({ id, color }) => [id, color]));
  const { editMeasureLabel, currentProvider, updateRow, setRowColor, updateCellValue, editStableRow } = actions;
  const rangeCells=useMatrixRangeCells();
  const dialog = useRef<HTMLDialogElement>(null);
  const table = useRef<HTMLDivElement>(null);
  const focusOrigin = useRef<HTMLElement | null>(null);
  const [menu, setMenu] = useState<{ id: string; draft: MatrixVisuals["draft"] }>();
  const deleteTrigger = useRef<HTMLButtonElement>(null);
  const cancelDelete = useRef<HTMLButtonElement>(null);
  const [askDelete, setAskDelete] = useState(false);
  const [running,setRunning] = useState(false);
  const runningRef = useRef(false);
  const index = menu ? visuals.draft.rowIds?.indexOf(menu.id) ?? -1 : -1;
  const stale = Boolean(menu && (index < 0 || menu.draft !== visuals.draft));
  const originalIndex = menu ? menu.draft.rowIds?.indexOf(menu.id) ?? -1 : -1;
  const selected = menu?.draft.spec.rows[originalIndex];
  useLayoutEffect(() => {
    const el = dialog.current;
    if (!menu || !el) return;
    if (!el.open) el.showModal();
    else if (!askDelete) deleteTrigger.current?.focus();
    if (askDelete) cancelDelete.current?.focus();
  }, [menu, askDelete]);

  function openRow(id: string, trigger: HTMLElement | null, removing: boolean) {
    if (runningRef.current || !dialog.current || dialog.current.open) return;
    focusOrigin.current = trigger;
    setAskDelete(removing);
    setMenu({ id, draft: visuals.draft });
  }
  function closeRow() {
    if (runningRef.current) return;
    dialog.current?.close();
    setMenu(undefined);
    setAskDelete(false);
    const origin = focusOrigin.current;
    requestAnimationFrame(() => {
      if (origin?.isConnected) origin.focus({ preventScroll: true });
      else table.current?.focus({ preventScroll: true });
    });
  }
  async function invoke(action: MatrixRowAction | "visibility" | "delete") {
    if (!menu || stale || runningRef.current) return;
    runningRef.current = true;
    setRunning(true);
    let done = false;
    try { done = await editStableRow(menu.id, action); }
    finally {
      runningRef.current = false;
      setRunning(false);
      if (done) closeRow();
    }
  }
  useUnsavedWarning(Boolean(menu) || running);
  return (
    <div id="studio-matrix-batch-table" ref={table} tabIndex={-1} className={`${fieldStyles.editorTableWrap} ${motion.detailReveal}`}>
      {overrides.size > 0 && <StudioRowColorHint />}
      <small>数值格内 Enter 下移，Tab 横移，Alt + Enter 预览向下填充。未改值时可用方向键。</small>
      <table className={fieldStyles.editorTable} aria-label="矩阵批量编辑">
        <thead>
          <tr>
            <th style={{ width: 32 }} scope="col">显示</th>
            <th style={{ minWidth: 175, width: 185 }}>模型 / 对象</th>
            <th style={{ minWidth: 112 }}>厂商</th>
            <th style={{ width: 44, minWidth: 44 }}>配色</th>
            {spec.measures.map((m, idx) => (
              <th key={idx} style={{ minWidth: 78 }} scope="col">
                <StudioColumnHeader id={`studio-matrix-benchmark-header-${idx}`} label={`第 ${idx + 1} 列基准名`}
                  value={m.label} maxLength={60} onEdit={label => editMeasureLabel(idx, label)} />
              </th>
            ))}
            <th style={{ width: 90 }}>行操作</th>
          </tr>
        </thead>
        <tbody>
          {spec.rows.map((row, rIdx) => {
            const override = overrides.get(visuals.draft.rowIds?.[rIdx] ?? "");
            const rowId = visuals.draft.rowIds?.[rIdx];
            const entrant = rowId && entrants.get(rowId);
            const identity = entrant || row.name;
            return <tr key={rowId??rIdx} data-studio-row-hidden={row.hidden || undefined} data-studio-matrix-row={rowId}
              onContextMenu={event=>{
                if(!rowId||(event.target instanceof HTMLElement&&event.target.closest("input,textarea,select,button,summary")))return;
                event.preventDefault();openRow(rowId, document.getElementById(`studio-matrix-row-actions-${rowId}`), false);
              }}>
              <td style={{ textAlign: "center" }}>
                <StudioRowVisibility testId={`studio-matrix-model-visibility-${rIdx}`} name={identity}
                  hidden={Boolean(row.hidden)} onToggle={() => updateRow(rIdx, { hidden: row.hidden ? undefined : true })} />
              </td>
              <td>
                <MatrixTextInput maxLength={120} id={`studio-matrix-model-name-${rIdx}`} label={`第 ${rIdx + 1} 行模型名称 · ${identity}`}
                  value={row.name} onCommit={(name) => updateRow(rIdx, { name })} />
                {row.sourceObservation !== undefined && <small>{row.group} · 来源记录 {row.sourceObservation}</small>}
              </td>
              <td>
                <MatrixProviderInput index={rIdx} identity={identity} value={row.provider} onCommit={provider => {
                  if (provider !== currentProvider(rIdx)) {
                    void updateRow(rIdx, visuals.presentation.showObservationMetadata ? { provider } : { provider, group: provider });
                  }
                }} />
              </td>
              <td>
                {override ? <StudioCoveredColor id={`studio-matrix-color-${rIdx}`} label={`${identity} 自定义颜色`} value={override} /> :
                <MatrixColorInput key={colorKey} rowIndex={rIdx} name={identity}
                  color={rowColors[rIdx]} baseColor={baseRowColors[rIdx]} hasOverride={rowColorOverrides[`row-${rIdx}`] !== undefined}
                  onCommit={value => setRowColor(rIdx, value)} />}
              </td>
              {spec.measures.map((measure, cIdx) => (
                <td key={visuals.draft.columnIds?.[cIdx] ?? cIdx} {...cellProps(rowId, visuals.draft.columnIds?.[cIdx])}
                  style={rangeCells?.has(matrixCellKey({ row: rowId ?? "", column: visuals.draft.columnIds?.[cIdx] ?? "" }))
                    ? { outline: "2px solid #5b21b6", outlineOffset: -2 } : undefined}
                  data-paste-row={rowId} data-paste-column={visuals.draft.columnIds?.[cIdx]}>
                  <MatrixCellInput
                    partial={partial(rIdx, cIdx, updateCellValue)}
                    onNavigate={(input, rowDelta, columnDelta) => {
                      const nextRow = rIdx + rowDelta, nextColumn = cIdx + columnDelta;
                      if (nextRow < 0 || nextRow >= spec.rows.length ||
                          nextColumn < 0 || nextColumn >= spec.measures.length) return false;
                      const table = input.closest("table");
                      const target = table?.querySelector<HTMLInputElement>(`#studio-matrix-score-${nextRow}-${nextColumn}`);
                      if (!target || target.disabled) return false;
                      target.focus();
                      return input.ownerDocument.activeElement === target;
                    }}
                    id={`studio-matrix-score-${rIdx}-${cIdx}`}
                    label={`${identity} · ${measure.label} · 第 ${rIdx + 1} 行第 ${cIdx + 1} 列`}
                    value={row.values[cIdx]}
                    format={measure.format}
                    onCommit={(next) => updateCellValue(cIdx, rIdx, next)}
                  />
                  <MatrixFillHandle label={identity + " · " + measure.label} rowId={rowId} columnId={visuals.draft.columnIds?.[cIdx]} />
                  {failedCell && failedCell.row === visuals.draft.rowIds?.[rIdx] &&
                    failedCell.column === visuals.draft.columnIds?.[cIdx] &&
                    <MatrixCellSaveNotice key={failedCell.operationId} {...failedCell} />}
                </td>
              ))}
              <td style={{ textAlign: "center" }}>
                {rowId && <button type="button" id={`studio-matrix-row-actions-${rowId}`} className={rowUi.rowTrigger}
                  aria-label={`第 ${rIdx+1} 行操作 · ${identity}`} aria-haspopup="dialog"
                  onClick={event=>openRow(rowId, event.currentTarget, false)}>行操作</button>}
                {rowId && <button type="button" id={`studio-matrix-remove-row-${rIdx}`} className={`${styles.chipBtn} ${styles.dangerBtn}`}
                  disabled={spec.rows.length===1} aria-haspopup="dialog" aria-label={`删除 ${identity}`}
                  onClick={event=>openRow(rowId,event.currentTarget,true)}>
                  <Trash2 size={13} />
                </button>}
              </td>
            </tr>;
          })}
        </tbody>
      </table>
      <dialog id="studio-matrix-row-dialog" ref={dialog} className={`${dialogs.panel} ${rowUi.dialog} ${rowUi.unitDialog} ${rowUi.rectangleDialog} ${rowUi.rowActionDialog}`}
        aria-labelledby="matrix-stable-row-action-title" onCancel={event => {
          event.preventDefault();
          if (runningRef.current) return;
          if (askDelete) setAskDelete(false);
          else closeRow();
        }}>
        <header><h2 id="matrix-stable-row-action-title">行操作</h2></header>
        <div className={rowUi.rectangleBody}>
          {selected && menu && <>
            <p><strong>{entrants.get(menu.id) ?? selected.name}</strong> · {selected.provider}</p>
            <p>第 {originalIndex + 1} 行 · 记录 {menu.id.slice(-8)}
              {selected.sourceObservation !== undefined && ` · ${selected.group} · 来源记录 ${selected.sourceObservation}`}</p>
            {stale && <p role="alert">作品已有更新。请关闭后重新选择这一行，未写入。</p>}
            {askDelete ? <p>只删除这一个已标明的条目，其他同名条目保留。可以撤销。</p> :
              <div className={rowUi.rowActions} role="group" aria-label="所选行可用操作">
                <button type="button" disabled={running||stale} id="studio-matrix-row-before" onClick={()=>void invoke("before")}>上方插入</button>
                <button type="button" disabled={running||stale} id="studio-matrix-row-after" onClick={()=>void invoke("after")}>下方插入</button>
                <button type="button" disabled={running||stale} id="studio-matrix-row-duplicate" onClick={()=>void invoke("duplicate")}>复制整行</button>
                <button type="button" disabled={running||stale||index===0} id="studio-matrix-row-up" onClick={()=>void invoke("up")}>上移一行</button>
                <button type="button" disabled={running||stale||index+1===spec.rows.length} id="studio-matrix-row-down" onClick={()=>void invoke("down")}>下移一行</button>
                <button type="button" disabled={running||stale} id="studio-matrix-row-visibility" onClick={()=>void invoke("visibility")}>{selected.hidden?"显示此行":"隐藏此行"}</button>
                <button type="button" disabled={running||stale||spec.rows.length===1} id="studio-matrix-row-ask-delete" ref={deleteTrigger} onClick={()=>setAskDelete(true)}>删除此行…</button>
              </div>}
          </>}
        </div>
        <footer className={dialogs.actions}>
          {askDelete ? <>
            <button type="button" disabled={running} id="studio-matrix-row-cancel-delete" ref={cancelDelete} onClick={()=>setAskDelete(false)}>取消删除</button>
            <button type="button" className={rowUi.unitCommit} disabled={running||stale} id="studio-matrix-row-delete" onClick={()=>void invoke("delete")}>确认删除此行</button>
          </> : <button type="button" id="studio-matrix-row-close" disabled={running} onClick={closeRow}>关闭</button>}
        </footer>
      </dialog>
    </div>
  );
}
