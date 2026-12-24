import { numberFields, RankingGrid, CellFillHandle, useRankingGrid } from "./use-ranking-grid";
import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, GripVertical, MoreHorizontal, RotateCcw, Star, Trash2 } from "lucide-react";
import { type RankedModel } from "../../model-ranking";
import { ModelLabelEditor } from "../../model-label-editor";
import { useEntrantNavigation } from "../entrant-navigation";
import { participantCaption } from "../../../../shared/participant-display";
import { splitModelLabel } from "../../../../shared/catalog/model-label";
import { StudioRowProvider } from "./studio-row-provider";
import { onBoardAction } from "../../board-action";
import { StudioCoveredColor, StudioRowColorHint, StudioColumnHeader, StudioRowVisibility } from "../../studio-table-controls";
import { RankingNumberInput } from "../../studio-number-drafts";
import styles from "../../builder.module.css";
import fieldStyles from "../../editor-fields.module.css";
import numericGrid from "../_matrix/matrix-rect-paste-control.module.css";
import type { StudioRankingEditor } from "./studio-ranking-editor";
import type { RankingAppearance } from "./use-ranking-appearance";
import type { StudioRankingRows } from "./studio-ranking-rows";
import type { StudioPublication } from "./use-studio-publication";

interface BatchProps {
  editor: StudioRankingEditor;
  rows: StudioRankingRows;
  appearance: RankingAppearance;
  publication: StudioPublication;
  setNotice: (message: string) => void;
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
      if (!narrow.matches || !source) { setOffscreen(false); return; }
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

function failedNumber(editor: StudioRankingEditor) {
  const { dataset, activeBoard } = editor;
  const failure = editor.activeSave?.status === "failed" && editor.activeSave.draft.boardId === activeBoard.id
    ? editor.activeSave.draft : undefined;
  // Locate an actual changed stable identity, never the first displayed row
  // or an unrelated work's older retry. Prefer the last submitted change.
  const lastChange = failure?.steps.at(-1);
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
  return failedCell;
}

export function StudioRankingBatchTable({ editor, rows, appearance, publication, setNotice }: BatchProps) {
  const { dataset, activeBoard, editText, flushText } = editor;
  const { numberInputProps, batchDrag, updateRow, moveAdjacentInputRow, removeModelRow } = rows;
  const { costLabel, coloredRows, customEfforts } = publication;
  const failedCell = failedNumber(editor);
  const { patch: style, presentation: { highlightIds } } = appearance;
  const overrides = new Map(appearance.presentation.figureStyle?.rowColors?.map(({ id, color }) => [id, color]));
  const entrants = new Map<string, string>();
  for (const row of coloredRows) {
    const detail = participantCaption(row);
    if (row.rowId && detail) entrants.set(row.rowId, row.name + " · " + detail);
  }
  const navigation = useEntrantNavigation({
    prefix: "studio", board: activeBoard.id, library: () => editor.numberScope()?.library,
    rows: dataset.models.map(row => row.rowId), entrants, firstField: "score", busy: editor.undo.applying,
    hasDraft: () => editor.hasPendingWrites() || editor.hasUnsavedData(), move: moveAdjacentInputRow, setNotice,
  });
  const labelHints = useMemo(() => repeatedLabelHints(dataset.models), [dataset.models]);

  function toggleHighlight(rowId: string | undefined) {
    if (!rowId) throw new Error("模型行缺少行 ID，无法高亮。");
    style({ highlightIds: highlightIds.includes(rowId)
      ? highlightIds.filter(id => id !== rowId)
      : [...highlightIds, rowId] });
  }
  const grid = useRankingGrid(editor, entrants, setNotice);

  return <>
    {grid.modal}
    {navigation.controls}
    <small>数值格内 Enter 下移，Tab 横移，Alt + Enter 预览向下填充。未改值时可用方向键。</small>
    {dataset.models.some(row => row.rowId && overrides.has(row.rowId)) && <StudioRowColorHint />}
    <RankingGrid grid={grid} rows={dataset.models} setNotice={setNotice}>
      <table className={fieldStyles.editorTable} aria-label="单榜批量编辑" data-ranking-drag-zone>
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
                  grid.openRowAction(row,event.currentTarget.querySelector<HTMLElement>("[data-row-action-open]") ?? undefined);
                }}>
                <td style={{ textAlign: "center" }}>
                  <button type="button" className={styles.chipBtn} style={{minInlineSize:44,minBlockSize:44}} data-row-action-open=""
                    id={`studio-ranking-row-actions-${index}`} aria-haspopup="dialog" aria-label={`行操作：${identity} · ${row.provider}`}
                    onClick={event=>grid.openRowAction(row,event.currentTarget)}><MoreHorizontal size={14} aria-hidden /></button>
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
                    recordHint={row.rowId ? labelHints.get(row.rowId) : undefined}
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
                {numberFields.map(field => {
                  const label = field === "score" ? "分数" : costLabel;
                  const shortcuts = field === "score" ? navigation.cell(row.rowId, field) : { "aria-keyshortcuts": "Alt+Enter" };
                  return <td key={field} {...shortcuts} {...grid.cell(row.rowId, field, index)}>
                    <div className={numericGrid.rankNumberWithFill}>
                      <div className={numericGrid.rankNumberInputSlot}>
                        <RankingNumberInput {...numberInputProps} row={row} field={field} inputId={`studio-model-${field}-${index}`}
                          ariaLabel={detail ? `${identity} · ${label}` : `第 ${index + 1} 行${label}`} />
                        {failedCell && failedCell.rowId === row.rowId && failedCell.field === field &&
                          <NumberSaveNotice boardId={activeBoard.id} />}
                      </div>
                      <div className={numericGrid.rankFillSlot}><CellFillHandle rowId={row.rowId} field={field} identity={identity} begin={grid.startFill} /></div>
                    </div>
                  </td>;
                })}
                <td>
                  <span style={{ display: "inline-flex", gap: 2 }}>
                    <button type="button" className={fieldStyles.logoResetBtn} {...batchDrag.handleProps(row.rowId)}
                      aria-label={`拖动 ${identity}`} title={`拖动 ${identity}`}>
                      <GripVertical size={12} aria-hidden="true" />
                    </button>
                    <button type="button" className={fieldStyles.logoResetBtn} disabled={!row.rowId || index === 0}
                      onClick={() => { if (row.rowId) moveAdjacentInputRow(row.rowId, -1); }} title="上移" aria-label={`上移 ${identity}`}>
                      <ArrowUp size={12} />
                    </button>
                    <button type="button" className={fieldStyles.logoResetBtn} disabled={!row.rowId || index === dataset.models.length - 1}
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
    </RankingGrid>
  </>;
}
