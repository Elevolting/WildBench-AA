import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { ArrowDown, ArrowDownWideNarrow, ArrowUp, GripVertical, MoreHorizontal, Plus, RotateCcw, Star, Trash2 } from "lucide-react";
import { RankingPaste, useRankingPasteDraft } from "../../ranking-paste";
import {
  type RankedModel,
  type StudioSubtitle,
  type StudioSubtitlePosition,
  STUDIO_SUBTITLE_PRESETS,
  STUDIO_SUBTITLE_TEXT_LIMIT,
} from "../../model-ranking";
import { ModelLabelEditor } from "../../model-label-editor";
import { pinWorkDestination } from "../../work-session-headers";
import { participantCaption } from "../../../../shared/participant-display";
import { splitModelLabel } from "../../model-label";
import {ParticipantGainPanel} from "../participant-gain-panel";
import {rankingGainTarget} from "../participant-gain-target";
import { FixedSidePanel } from "../fixed-side-panel";
import { fixedRankingTarget } from "../fixed-side-source-target";
import { ParticipantAddControl } from "../participant-add-control";
import { rankingParticipantTarget } from "../participant-add-target";
import { NewRankingRow } from "../../new-ranking-row";
import { StudioRowProvider } from "./studio-row-provider";
import { onBoardAction } from "../../board-action";
import { STUDIO_SUBTITLE_LABELS } from "../../studio-subtitle";
import { StudioCoveredColor, StudioRowColorHint, StudioColumnHeader, StudioHiddenRows, StudioRowVisibility } from "../../studio-table-controls";
import { RankingNumberInput } from "../../studio-number-drafts";
import styles from "../../builder.module.css";
import motion from "../../motion.module.css";
import numericGrid from "../_matrix/matrix-rect-paste-control.module.css";
import { RankingFillHandle, StudioRankingFill } from "./studio-ranking-fill";
import { StudioRankingRectangleDialog } from "./studio-ranking-rectangle-dialog";
import type { RankingRectangle } from "./studio-ranking-rectangle";
import { StudioRankingRowActions } from "./studio-ranking-row-actions";
import type { RankingRectangleWrite, RankingRelativeRowWrite, StudioRankingEditor } from "./studio-ranking-editor";
import type { RankingAppearance } from "./use-ranking-appearance";
import type { StudioRankingRows } from "./studio-ranking-rows";
import type { StudioPublication } from "./use-studio-publication";

interface Props {
  editor: StudioRankingEditor;
  rows: StudioRankingRows;
  appearance: RankingAppearance;
  publication: StudioPublication;
  paste: ReturnType<typeof useRankingPasteDraft>;
  setNotice: (message: string) => void;
  batchRowsOpen: boolean;
  toggleBatch: () => void;
  openCapsules: () => void;
  openModels: () => void;
}

// Use identity, not row order: sorting or reopening the same records should
// not change the hint. Prefer short original ID fragments over invented names.
function repeatedLabelHints(models: readonly RankedModel[]): Map<string, string> {
  const groups = new Map<string, string[]>();
  for (const row of models) {
    if (!row.rowId) continue;
    const label = splitModelLabel(row.name);
    const key = JSON.stringify([label.name.normalize("NFKC").toLowerCase(), label.effort.toLowerCase()]);
    const ids = groups.get(key);
    if (ids) ids.push(row.rowId);
    else groups.set(key, [row.rowId]);
  }
  const hints = new Map<string, string>();
  for (const ids of groups.values()) {
    if (ids.length < 2) continue;
    for (const width of [6, 8, 12]) {
      for (const end of [false, true]) {
        const parts = ids.map(id => end ? id.slice(-width) : id.slice(0, width));
        if (new Set(parts).size !== ids.length) continue;
        ids.forEach((id, i) => hints.set(id, parts[i]));
        break;
      }
      if (hints.has(ids[0])) break;
    }
    if (!hints.has(ids[0])) ids.forEach(id => hints.set(id, id));
  }
  return hints;
}

// At phone widths the workspace header scrolls away. Expose the existing
// action next to the submitted value without a second live announcement.
function NumberSaveNotice({ boardId }: { boardId: string }) {
  const [offscreen, setOffscreen] = useState(false);
  useEffect(() => {
    const source = document.getElementById("studio-ranking-save-status");
    if (!source) return;
    const narrow = window.matchMedia("(max-width: 680px)");
    let observer: IntersectionObserver | undefined;
    function observe() {
      observer?.disconnect();
      observer = undefined;
      if (!narrow.matches || !source) return;
      observer = new IntersectionObserver(([entry]) => setOffscreen(!entry.isIntersecting));
      observer.observe(source);
    }
    observe();
    narrow.addEventListener("change", observe);
    return () => {
      narrow.removeEventListener("change", observe);
      observer?.disconnect();
    };
  }, []);

  if (!offscreen) return null;
  return <span className={styles.studioNumberSaveNotice} data-testid="studio-number-save-notice">
    <span aria-hidden="true">待核对</span>
    <button type="button" className={styles.chipBtn} aria-label="查看数据保存问题" onClick={() => {
      const retry = document.getElementById(`studio-ranking-retry-${boardId}`);
      if (!(retry instanceof HTMLButtonElement) || retry.disabled) return;
      retry.focus();
    }}>查看</button>
  </span>;
}

export function StudioRankingData({ editor, rows, appearance, publication, paste, setNotice, openCapsules, openModels, batchRowsOpen, toggleBatch }: Props) {
  const { dataset, activeBoard, editText, flushText, patchDataset, setError } = editor;
  const { newRows, numberInputProps, batchDrag, updateRow, showAllModels,
    moveAdjacentInputRow, commitNewModel, removeModelRow, sortModels } = rows;
  const { patch: style, presentation: { highlightIds } } = appearance;
  const overrides = new Map(appearance.presentation.figureStyle?.rowColors?.map(({ id, color }) => [id, color]));
  const { costLabel, scoreSuffix, hiddenCount, sortDirection, coloredRows, customEfforts } = publication;
  const rectFocus = useRef<HTMLElement | undefined>(undefined);
  const rowActionFocus = useRef<HTMLElement | undefined>(undefined);
  const rowActionFallback = useRef<HTMLElement | undefined>(undefined);
  const [rowAction, setRowAction] = useState<{ model: RankedModel; title: string; position: { index: number; count: number }; work: RankingRelativeRowWrite }>();
  function openRowAction(model: RankedModel, trigger: HTMLElement | undefined) {
    const scope=editor.numberScope();
    if (!scope || !model.rowId || editor.hasPendingWrites() || editor.hasUnsavedData()) {
      setNotice("请先完成当前保存，再打开稳定模型行的操作。");return;
    }
    const ar = activeBoard.dataset.models;
    const index = ar.findIndex(row => row.rowId === model.rowId);
    if (index < 0) { setNotice("该行已不在此榜单。"); return; }
    const element = trigger?.closest("tr");
    const adjacent = element?.nextElementSibling ?? element?.previousElementSibling;
    rowActionFocus.current=trigger;
    rowActionFallback.current=adjacent?.querySelector<HTMLElement>("[data-row-action-open]") ?? undefined;
    setRowAction({model,title:activeBoard.dataset.title,position:{index,count:ar.length},work:{target:scope}});
  }
  function closeRowAction() {
    const trigger=rowActionFocus.current;
    setRowAction(undefined);
    const fallback = rowActionFallback.current;
    requestAnimationFrame(()=>{
      const next = trigger?.isConnected ? trigger : fallback?.isConnected ? fallback : document.getElementById("studio-ranking-batch-table");
      next?.focus({preventScroll:true});
    });
  }

  const [rectOrigin, setRectOrigin] = useState<RankingRectangle["origin"] & { workId: string }>();
  const [rectangle, setRectangle] = useState<{ origin: RankingRectangle["origin"]; seed: string;
    work: RankingRectangleWrite; dataset: typeof dataset }>();
  function startRectangle(origin: RankingRectangle["origin"], seed = "") {
    const scope = editor.numberScope();
    if (!scope || editor.hasPendingWrites() || editor.hasUnsavedData()) {
      setNotice("请先完成当前保存，再从该数值格粘贴矩形。");
      return;
    }
    const cell = Array.from(document.querySelectorAll<HTMLInputElement>("[data-rectangle-row][data-rectangle-field] input"))
      .find(input => input.closest("[data-rectangle-row]")?.getAttribute("data-rectangle-row") === origin.rowId &&
        input.closest("[data-rectangle-field]")?.getAttribute("data-rectangle-field") === origin.field);
    rectFocus.current = cell ?? (document.activeElement instanceof HTMLElement ? document.activeElement : undefined);
    setRectangle({ origin, seed, work: { target: scope }, dataset: activeBoard.dataset });
  }
  function pasteRectangle(event: ClipboardEvent<HTMLElement>, rowId: string | undefined, field: "score" | "cost") {
    if (!rowId) return;
    const text = event.clipboardData.getData("text/plain");
    // Preserve browser/default editing for a single number, including a single trailing newline.
    if (!/[\t]/.test(text) && !/\r?\n[\s\S]*\S/.test(text)) return;
    event.preventDefault();
    event.stopPropagation();
    startRectangle({ rowId, field }, text);
  }
  const fillFocus = useRef<HTMLElement | undefined>(undefined);
  const [fill, setFill] = useState<{ origin: RankingRectangle["origin"]; through?: string;
    work: RankingRectangleWrite; dataset: typeof dataset }>();
  function startFill(origin: RankingRectangle["origin"], through?: string) {
    const scope = editor.numberScope(), rows = activeBoard.dataset.models;
    const from = rows.findIndex(row => row.rowId === origin.rowId);
    if (!scope || editor.hasPendingWrites() || editor.hasUnsavedData() || from < 0) {
      setNotice("请先完成当前保存，再从数值格向下填充。");return;
    }
    if (through && rows.findIndex(row => row.rowId === through) <= from) {
      setNotice("请选择当前数值格同列下方的终点。");return;
    }
    const current = document.activeElement;
    fillFocus.current = current instanceof HTMLElement ? current : undefined;
    setFill({ origin, through, work: { target: scope }, dataset: activeBoard.dataset });
  }
  function closeFill() {
    const anchor = fillFocus.current;
    setFill(undefined);
    requestAnimationFrame(() => { if (anchor?.isConnected) anchor.focus({ preventScroll: true }); });
  }
  function fillHandle(rowId: string | undefined, field: "score" | "cost") {
    return rowId && rectOrigin?.rowId === rowId && rectOrigin.field === field && rectOrigin.workId === activeBoard.id
      ? <RankingFillHandle origin={{ rowId, field }} begin={startFill} /> : null;
  }

  const scoreFocus = useRef<{ input: HTMLInputElement; board: string; row: string; current: () => boolean } | null>(null);
  useLayoutEffect(() => {
    // The grid is inert during undo. Restore only the original connected
    // field after commit, without overriding a subsequent focus choice.
    if (editor.undo.applying) return;
    const target = scoreFocus.current;
    scoreFocus.current = null;
    if (!target || !target.current() || target.board !== activeBoard.id || !target.input.isConnected ||
      target.input.closest("tr")?.dataset.rankingRowId !== target.row) return;
    if (document.activeElement === document.body) target.input.focus({ preventScroll: true });
    if (document.activeElement === target.input) target.input.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeBoard.id, dataset.models, editor.undo.applying]);

  function participantCommand(event: KeyboardEvent<HTMLElement>, input: HTMLInputElement, rowId: string) {
    const key = event.key.toLowerCase();
    if (event.shiftKey || !["arrowup", "arrowdown", "u", "p"].includes(key)) return;
    const index = dataset.models.findIndex(row => row.rowId === rowId);
    if (!dataset.models[index]?.participant) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    if (input.dataset.studioNumberDraft || editor.hasPendingWrites() || editor.hasUnsavedData()) {
      setNotice("请先提交当前输入并等待保存，再使用参评行快捷键。");
      return;
    }
    const target = { input, board: activeBoard.id, row: rowId, current: pinWorkDestination(editor.numberScope()?.library) };
    if (!target.current()) return;
    setNotice("");
    if (key === "u" || key === "p") {
      // Use the toolbar's live permissions, receipt checks and pending lock.
      const button = document.getElementById(key === "u" ? "studio-undo" : "studio-export-png");
      if (!(button instanceof HTMLButtonElement) || button.disabled || button.ariaDisabled === "true") {
        setNotice(key === "u" ? "当前没有可撤销的修改。" : "当前预览暂不能导出 PNG。");
        return;
      }
      if (key === "u") scoreFocus.current = target;
      button.click();
      return;
    }
    const offset = key === "arrowup" ? -1 : 1;
    if (!dataset.models[index + offset]) {
      setNotice(offset === -1 ? "已在第一行。" : "已在最后一行。");
      return;
    }
    scoreFocus.current = target;
    moveAdjacentInputRow(rowId, offset);
  }

  function navigateNumbers(event: KeyboardEvent<HTMLElement>) {
    const field = event.currentTarget.dataset.rectangleField;
    const rowId = event.currentTarget.dataset.rectangleRow;
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !rowId || (field !== "score" && field !== "cost") ||
      event.nativeEvent.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey) return;
    if (event.altKey) {
      if (field === "score") participantCommand(event, input, rowId);
      return;
    }
    const key = event.key;
    if (key === "Enter" && (event.repeat || input.getAttribute("aria-invalid") === "true")) {
      event.preventDefault();event.stopPropagation();return;
    }
    const source = dataset.models.findIndex(row => row.rowId === rowId);
    if (source < 0) return;
    const fields = ["score", "cost"] as const;
    const col = fields.indexOf(field);
    let nextRow = source, nextCol = col;
    if (key === "Enter" && !event.shiftKey) {
      nextRow++;
    } else if (key === "Tab") {
      const next = source*2+col+(event.shiftKey ? -1 : 1);
      if (next < 0) return;
      nextRow = Math.floor(next/2);nextCol = next%2;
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
    const table = event.currentTarget.closest("table");
    const target = table && Array.from(table.querySelectorAll<HTMLElement>("[data-rectangle-row][data-rectangle-field]"))
      .find(cell => cell.dataset.rectangleRow === nextId && cell.dataset.rectangleField === nextField)
      ?.querySelector<HTMLInputElement>("input:not(:disabled)");
    if (target) {
      event.preventDefault();event.stopPropagation();target.focus();
    }
  }

  function closeRectangle() {
    const origin = rectFocus.current;
    setRectangle(undefined);
    requestAnimationFrame(() => { if (origin?.isConnected) origin.focus({ preventScroll: true }); });
  }


  const failure = editor.activeSave?.status === "failed" && editor.activeSave.draft.boardId === activeBoard.id
    ? editor.activeSave.draft : undefined;
  // Locate an actual changed stable identity, never the first displayed row
  // or an unrelated work's older retry. Prefer the last submitted change.
  const lastChange = batchRowsOpen ? failure?.steps.at(-1) : undefined;
  const previous = lastChange && new Map(lastChange.before.models.map(model => [model.rowId, model]));
  let failedCell: { rowId: string; field: "score" | "cost" } | undefined;
  if (previous && lastChange) {

    for (const row of lastChange.after.models) {
      const old = previous.get(row.rowId);
      if (!row.rowId || !old) continue;
      const scoreChanged = old.score !== row.score;
      const costChanged = old.cost !== row.cost;
      if (!scoreChanged && !costChanged) continue;
      if (failedCell || (scoreChanged && costChanged)) {
        failedCell = undefined;
        break;
      }
      failedCell = { rowId: row.rowId, field: scoreChanged ? "score" : "cost" };
    }
  }
  const changedId = failedCell?.rowId;
  if (changedId && !dataset.models.some(model => model.rowId === changedId)) failedCell = undefined;

  function subtitlePatch(position: StudioSubtitlePosition, part: NonNullable<StudioSubtitle[StudioSubtitlePosition]>) {
    return { studioSubtitle: { ...editor.currentDataset().studioSubtitle, [position]: part } };
  }

  const entrants = new Map<string, string>();
  if (batchRowsOpen) for (const row of coloredRows) {
    const detail = participantCaption(row);
    if (row.rowId && detail) entrants.set(row.rowId, row.name + " · " + detail);
  }
  const [chosen, setChosen] = useState<{ board: string; row: string }>();
  const selected = chosen?.board === activeBoard.id && entrants.has(chosen.row) ? chosen.row : "";
  const labelHints = batchRowsOpen ? repeatedLabelHints(dataset.models) : undefined;

  function toggleHighlight(rowId: string | undefined) {
    if (!rowId) throw new Error("模型行缺少行 ID，无法高亮。");
    style({ highlightIds: highlightIds.includes(rowId)
      ? highlightIds.filter(id => id !== rowId)
      : [...highlightIds, rowId] });
  }

  return (
    <div className={`${motion.stackedContent} ${motion.panelSwitch}`}>
      {rowAction && <StudioRankingRowActions row={rowAction.model} title={rowAction.title} work={rowAction.work.target} position={rowAction.position}
        close={closeRowAction} commit={async command => {
          await editor.commitRelativeRow(command, rowAction.work);
          setNotice(command.kind === "copy" ? "已复制为独立行，原件不变。" :
            command.kind === "insert" ? "新行已插入所选位置，可撤销。" :
            command.kind === "set-hidden" ? (command.hidden ? "已隐藏该行，可撤销。" : "已显示该行，可撤销。") :
            command.kind === "move" ? "已移动该行，榜单使用手动顺序。可撤销。" : "已删除所选单行，可撤销。");
        }} />}
      {fill && <StudioRankingFill dataset={fill.dataset} origin={fill.origin} initialTarget={fill.through} work={fill.work.target}
        close={closeFill}
        commit={async step => {
          const result = await editor.commitRectangle(step, fill.work);
          setNotice(result === "saved" ? "已填充数值，可一次整体撤销。" : "数值未改变，没有写入。");
        }} />}
      {rectangle && <StudioRankingRectangleDialog dataset={rectangle.dataset} origin={rectangle.origin} initialText={rectangle.seed}
        work={{ id: rectangle.work.target.id, version: rectangle.work.target.version }}
        close={closeRectangle}
        onCommit={async preview => {
          const result = await editor.commitRectangle(preview, rectangle.work);
          setNotice(result === "saved" ? "已覆盖矩形数值，可一次整体撤销。" : "数值未改变，没有写入。");
          return true;
        }} />}
      <RankingPaste key={activeBoard.id} prefix="studio" session={paste} dataset={dataset}
        savedDataset={activeBoard.dataset} draftSources={[rows.labels.drafts, rows.numericDrafts]}
        draftCount={dataset.models.length} scoreSuffix={scoreSuffix}
        onStart={() => { setError(""); setNotice(""); }}
        onReady={async (imported, _mode, report) => {
          // JSON omits undefined fields. An automatic sort must clear a previous manual order.
          if (!await patchDataset({ ...imported, displayOrder: imported.displayOrder, studioPreview: imported.studioPreview })) return false;
          setNotice(report);
          return true;
        }} />

      <section className={styles.editorSection}>
        <div className={styles.editorActionHeader}>
          <h3>模型与排序 · {dataset.models.length} 条</h3>
          <div className={styles.toolRow}>
            <StudioHiddenRows id="studio-model-show-all" count={hiddenCount} onShowAll={showAllModels} />
            <button type="button" id="studio-ranking-edit-models" className={styles.presetApplyBtn}
              onClick={openCapsules}>
              编辑模型
            </button>
            <button type="button" id="studio-ranking-batch-table" className={styles.chipBtn} aria-expanded={batchRowsOpen}
              onClick={toggleBatch}>
              {batchRowsOpen ? "收起批量表格" : "打开批量表格"}
            </button>
            {batchRowsOpen && <button type="button" id="studio-ranking-rect-open" className={styles.chipBtn}
              onClick={() => {
                if (rectOrigin?.workId === activeBoard.id && dataset.models.some(row => row.rowId === rectOrigin.rowId)) {
                  startRectangle({ rowId: rectOrigin.rowId, field: rectOrigin.field });
                }
                else setNotice("请先选中批量表格中的分数或副轴数值格。");
              }}>从当前格粘贴矩形…</button>}
            {batchRowsOpen && <button type="button" id="studio-ranking-fill-open" className={styles.chipBtn}
              onClick={() => {
                if (rectOrigin?.workId === activeBoard.id) startFill({ rowId: rectOrigin.rowId, field: rectOrigin.field });
                else setNotice("请先选中批量表格中的分数或副轴数值格。");
              }}>向下填充…</button>}
            <button type="button" className={styles.chipBtn} onClick={sortModels}>
              <ArrowDownWideNarrow size={14} /> {sortDirection === "asc" ? "按分升序" : "按分降序"}
            </button>
            <button type="button" id="studio-add-row" className={styles.chipBtn} onClick={newRows.open}
              aria-expanded={Boolean(newRows.active)}
              aria-controls={newRows.active ? "studio-new-row-form" : undefined}>
              <Plus size={14} /> 添加行
            </button>
            <button type="button" id="studio-open-model-library" className={styles.chipBtn} onClick={openModels}>
              模型库
            </button>
          </div>
        </div>
        <ParticipantAddControl key={"entrant-"+activeBoard.id} kind="ranking"
          offerRecipe={Boolean(editor.numberScope()?.version && dataset.models.some(r=>r.participant&&!r.hidden))} begin={derive=>rankingParticipantTarget(editor,derive)} />
        {activeBoard.dataset.models.some(r=>r.participant && r.participant.mode!=="solo" && !r.hidden) && <><FixedSidePanel key={"fixed-"+activeBoard.id} begin={()=>fixedRankingTarget(editor)} /><ParticipantGainPanel key={"gain-"+activeBoard.id} begin={()=>rankingGainTarget(editor)}/></>}
        {newRows.active &&
          <NewRankingRow key={activeBoard.id} metric={dataset.metric} draft={newRows.active} onChange={newRows.change}
            onAdd={commitNewModel} onCancel={() => newRows.discard(activeBoard.id)} />}
        {entrants.size > 0 && <div className={numericGrid.entrantNavigation}>
          <label htmlFor="studio-entrant-select">定位参评配置</label>
          <select id="studio-entrant-select" value={selected} onChange={event => setChosen({ board: activeBoard.id, row: event.currentTarget.value })}>
            <option value="">选择成员与档位</option>
            {Array.from(entrants, ([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <button id="studio-entrant-score" type="button" className={styles.chipBtn} disabled={!selected} onClick={() => {
            const cell = document.querySelector<HTMLInputElement>(`[data-rectangle-row="${CSS.escape(selected)}"][data-rectangle-field="score"] input`);
            if (!cell || cell.disabled) { setNotice("当前参评行不可编辑，请重新选择。"); return; }
            cell.focus();
            cell.select();
          }}>编辑分数</button>
          <small role="status">{selected && `第 ${dataset.models.findIndex(row => row.rowId === selected) + 1} 行 · ${entrants.get(selected)}`}</small>
          <small id="studio-entrant-keys">在参评分数格按 Alt + ↑ / ↓ 移动整行，Alt + U 撤销上一步，Alt + P 导出当前 PNG。</small>
        </div>}
        {batchRowsOpen && <small>数值格：Enter 下移，Tab 横移。未改值时可用方向键，改值时保留文本光标。</small>}
        {batchRowsOpen && dataset.models.some(row => row.rowId && overrides.has(row.rowId)) && <StudioRowColorHint />}
        {batchRowsOpen && <div className={`${styles.editorTableWrap} ${motion.detailReveal}`}>
          <table className={styles.editorTable} data-ranking-drag-zone>
            <thead>
              <tr>
                <th style={{ width: 52 }} scope="col">操作</th>
                <th style={{ width: 28 }} title="点亮星标高亮主角模型">★</th>
                <th style={{ width: 32 }} scope="col">显示</th>
                <th style={{ width: 32 }}>色</th>
                <th style={{ width: 185, minWidth: 175 }}>名称 / 思考档位</th>
                <th style={{ width: "20%" }}>厂商</th>
                <th style={{ width: "13%" }} scope="col" onBlur={flushText}>
                  <StudioColumnHeader id="studio-score-column-header" label="分数列名" value={dataset.metric} maxLength={50}
                    onEdit={metric => {
                      if (!metric) return "请输入分数列名。";
                      if (metric !== dataset.metric) editText({ metric });
                      return null;
                    }} />
                </th>
                <th style={{ width: "13%" }} scope="col" onBlur={flushText}>
                  <StudioColumnHeader id="studio-cost-column-header" label="副轴名称与单位" value={dataset.costLabel ?? ""}
                    placeholder={costLabel} maxLength={60} onEdit={value => {
                      const next = value || undefined;
                      if (next !== dataset.costLabel) editText({ costLabel: next });
                      return null;
                    }} />
                </th>
                <th style={{ width: 70 }}>序</th>
                <th style={{ width: 36 }}>删</th>
              </tr>
            </thead>
            <tbody>
              {dataset.models.map((row, index) => {
                const override = row.rowId && overrides.get(row.rowId);
                const detail = row.rowId && entrants.get(row.rowId);
                const identity = detail || row.name;
                const isStarred = Boolean(row.rowId && highlightIds.includes(row.rowId));
                return (
                  <tr key={row.rowId ?? index} data-studio-row-hidden={row.hidden || undefined} {...batchDrag.rowProps(row.rowId)}
                    onContextMenu={event=>{
                      if (!(event.target instanceof Element) || event.target.closest("input, textarea, button, select, a, [contenteditable=true]")) return;
                      if (!row.rowId) return;
                      event.preventDefault();
                      openRowAction(row,event.currentTarget.querySelector<HTMLElement>("[data-row-action-open]") ?? undefined);
                    }}>
                    <td style={{ textAlign: "center" }}>
                      <button type="button" className={styles.chipBtn} style={{minInlineSize:44,minBlockSize:44}} data-row-action-open=""
                        id={`studio-ranking-row-actions-${index}`} aria-haspopup="dialog" aria-label={`行操作：${identity} · ${row.provider}`}
                        onClick={event=>openRowAction(row,event.currentTarget)}><MoreHorizontal size={14} aria-hidden /></button>
                    </td>
                    <td style={{ textAlign: "center" }}>
                      <button
                        type="button"
                        className={styles.starBtn}
                        aria-pressed={isStarred}
                        title={isStarred ? "取消主角高亮" : "设为主角高亮（主角配色下其余模型降灰）"}
                        data-testid={`studio-highlight-${index}`} aria-label={`高亮第 ${index + 1} 行 ${identity}`}
                        onClick={() => toggleHighlight(row.rowId)}
                      >
                        <Star size={14} fill={isStarred ? "currentColor" : "none"} />
                      </button>
                    </td>
                    <td style={{ textAlign: "center" }}>
                      <StudioRowVisibility testId={`studio-model-visibility-${index}`} name={identity}
                        hidden={Boolean(row.hidden)} onToggle={() => updateRow(row.rowId, { hidden: row.hidden ? undefined : true })} />
                    </td>
                    <td>
                      {override ? <StudioCoveredColor testId={`studio-model-color-${index}`} label={`第 ${index + 1} 行模型颜色`} value={override} /> :
                      <input type="color" data-testid={`studio-model-color-${index}`}
                        aria-label={`第 ${index + 1} 行模型颜色`} value={coloredRows[index].color}
                        style={{ width: 24, height: 24, padding: 1, cursor: "pointer" }}
                        onChange={(event) => updateRow(row.rowId, { customColor: event.currentTarget.value })} />}
                      {!override && row.customColor !== undefined && (
                        <button type="button" id={`studio-reset-model-color-${index}`} className={styles.chipBtn}
                          aria-label={`重置第 ${index + 1} 行模型颜色`} onClick={() => updateRow(row.rowId, { customColor: undefined })}>
                          <RotateCcw size={12} />
                        </button>
                      )}
                    </td>
                    <td>
                      <ModelLabelEditor
                        customEfforts={customEfforts}
                        phoneTierLayout
                        recordHint={row.rowId ? labelHints?.get(row.rowId) : undefined}
                        key={activeBoard.id}
                        field={rows.labels.field(row.rowId, row.name)}
                        rowNumber={index + 1}
                        nameTestId={`studio-model-name-${index}`}
                        effortTestId={`studio-model-effort-${index}`}
                        onCommit={(name) => updateRow(row.rowId, { name })}
                      />
                    </td>
                    <td>
                      <StudioRowProvider id={`studio-model-provider-${index}`} ariaLabel={`第 ${index + 1} 行厂商`}
                        field={rows.labels.field(row.rowId, row.provider)} compact
                        onCommit={provider => updateRow(row.rowId, { provider })} />
                    </td>
                    <td data-rectangle-row={row.rowId} data-rectangle-field="score"
                      aria-keyshortcuts={detail ? "Alt+ArrowUp Alt+ArrowDown Alt+U Alt+P" : undefined}
                      aria-describedby={detail ? "studio-entrant-keys" : undefined} onKeyDownCapture={navigateNumbers}
                      onFocusCapture={() => {
                        if (!row.rowId) return;
                        if (detail) setChosen({ board: activeBoard.id, row: row.rowId });
                        setRectOrigin({ rowId: row.rowId, field: "score", workId: activeBoard.id });
                      }}
                      onPasteCapture={event => pasteRectangle(event, row.rowId, "score")}>
                      <div className={numericGrid.rankNumberWithFill}><div className={numericGrid.rankNumberInputSlot}>
                      <RankingNumberInput {...numberInputProps} row={row} field="score" inputId={`studio-model-score-${index}`}
                        ariaLabel={detail ? `${identity} · 分数` : `第 ${index + 1} 行分数`} />
                      {failedCell && failedCell.rowId === row.rowId && failedCell.field === "score" && <NumberSaveNotice key={activeBoard.id} boardId={activeBoard.id} />}
                      </div><div className={numericGrid.rankFillSlot}>{fillHandle(row.rowId, "score")}</div></div>
                    </td>
                    <td data-rectangle-row={row.rowId} data-rectangle-field="cost" onKeyDownCapture={navigateNumbers}
                      onFocusCapture={() => { if (row.rowId) setRectOrigin({ rowId: row.rowId, field: "cost", workId: activeBoard.id }); }}
                      onPasteCapture={event => pasteRectangle(event, row.rowId, "cost")}>
                      <div className={numericGrid.rankNumberWithFill}><div className={numericGrid.rankNumberInputSlot}>
                      <RankingNumberInput {...numberInputProps} row={row} field="cost" inputId={`studio-model-cost-${index}`}
                        ariaLabel={detail ? `${identity} · ${costLabel}` : `第 ${index + 1} 行${costLabel}`} />
                      {failedCell && failedCell.rowId === row.rowId && failedCell.field === "cost" && <NumberSaveNotice key={activeBoard.id} boardId={activeBoard.id} />}
                      </div><div className={numericGrid.rankFillSlot}>{fillHandle(row.rowId, "cost")}</div></div>
                    </td>
                    <td>
                      <span style={{ display: "inline-flex", gap: 2 }}>
                        <button type="button" className={styles.logoResetBtn} {...batchDrag.handleProps(row.rowId)}
                          aria-label={`拖动 ${identity}`} title={`拖动 ${identity}`}>
                          <GripVertical size={12} aria-hidden="true" />
                        </button>
                        <button type="button" className={styles.logoResetBtn} disabled={!row.rowId || index === 0}
                          onClick={() => { if (row.rowId) moveAdjacentInputRow(row.rowId, -1); }} title="上移" aria-label={`上移 ${identity}`}>
                          <ArrowUp size={12} />
                        </button>
                        <button type="button" className={styles.logoResetBtn} disabled={!row.rowId || index === dataset.models.length - 1}
                          onClick={() => { if (row.rowId) moveAdjacentInputRow(row.rowId, 1); }} title="下移" aria-label={`下移 ${identity}`}>
                          <ArrowDown size={12} />
                        </button>
                      </span>
                    </td>
                    <td style={{ textAlign: "center" }}>
                      <button type="button" className={`${styles.chipBtn} ${styles.dangerBtn}`} data-testid={`studio-delete-model-${index}`}
                        onClick={onBoardAction(() => removeModelRow(row.rowId))} aria-label={`删除 ${identity}`}>
                        <Trash2 size={12} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>}
      </section>

      <section className={styles.editorSection}>
        <h3>榜单元信息</h3>
        <div className={styles.metaGrid}>
          <label className={styles.field}>
            榜单标题
            <input id="studio-title-input" type="text" value={dataset.title} maxLength={100}
              onChange={event => editText({ title: event.currentTarget.value })} onBlur={flushText} />
          </label>
          <label className={styles.field}>
            核心指标名称
            <input id="studio-metric-input" type="text" value={dataset.metric} maxLength={50}
              onChange={event => editText({ metric: event.currentTarget.value })} onBlur={flushText} />
          </label>
          <label className={styles.field}>
            副轴名称与单位
            <input id="studio-cost-label-input" type="text" value={dataset.costLabel ?? ""} placeholder="如 Latency (ms) 或成本（USD）" maxLength={60}
              onChange={event => editText({ costLabel: event.currentTarget.value.trim() ? event.currentTarget.value : undefined })} onBlur={flushText} />
          </label>
          <label className={styles.field}>
            数据来源说明
            <input id="studio-source-input" type="text" value={dataset.source} maxLength={160}
              onChange={event => editText({ source: event.currentTarget.value })} onBlur={flushText} />
          </label>
        </div>
      </section>

      <section className={styles.editorSection}>
        <h3>
          <span>图卡副标题</span>
          <button
            type="button"
            id="studio-reset-subtitle"
            className={styles.chipBtn}
            disabled={dataset.studioSubtitle === undefined}
            onClick={() => patchDataset({ studioSubtitle: undefined })}
          >
            恢复默认
          </button>
        </h3>
        <div className={styles.metaGrid}>
          {(["primary", "secondary"] as const).map((position) => {
            const part = dataset.studioSubtitle?.[position];
            const label = position === "primary" ? "第一段" : "第二段";
            return (
              <div key={position}>
                <label className={styles.field}>
                  {label}
                  <select
                    id={`studio-subtitle-${position}-preset`}
                    value={part?.preset ?? "auto"}
                    onChange={(event) => {
                      const preset = STUDIO_SUBTITLE_PRESETS.find((option) => option === event.target.value);
                      if (preset) void patchDataset(subtitlePatch(position, { ...part, preset }));
                    }}
                  >
                    {STUDIO_SUBTITLE_PRESETS.map((preset) => (
                      <option key={preset} value={preset}>{STUDIO_SUBTITLE_LABELS[preset]}</option>
                    ))}
                  </select>
                </label>
                {part?.preset === "custom" && (
                  <label className={styles.field}>
                    {label}自定义文案
                    <input
                      id={`studio-subtitle-${position}-text`}
                      type="text"
                      value={part.text ?? ""}
                      placeholder="可用 {n} 插入项数"
                      maxLength={STUDIO_SUBTITLE_TEXT_LIMIT}
                      onChange={event => editText(subtitlePatch(position, { ...part, text: event.currentTarget.value }))}
                      onBlur={flushText}
                    />
                  </label>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
