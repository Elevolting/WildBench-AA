import { useEffect, useState } from "react";
import { ArrowDown, ArrowDownWideNarrow, ArrowUp, GripVertical, Plus, RotateCcw, Star, Trash2 } from "lucide-react";
import { RankingPaste, useRankingPasteDraft } from "../../ranking-paste";
import {
  type RankedModel,
  type StudioSubtitle,
  type StudioSubtitlePosition,
  STUDIO_SUBTITLE_PRESETS,
  STUDIO_SUBTITLE_TEXT_LIMIT,
} from "../../model-ranking";
import { ModelLabelEditor } from "../../model-label-editor";
import { splitModelLabel } from "../../model-label";
import { NewRankingRow } from "../../new-ranking-row";
import { StudioRowProvider } from "./studio-row-provider";
import { onBoardAction } from "../../board-action";
import { STUDIO_SUBTITLE_LABELS } from "../../studio-subtitle";
import { StudioCoveredColor, StudioRowColorHint, StudioColumnHeader, StudioHiddenRows, StudioRowVisibility } from "../../studio-table-controls";
import { RankingNumberInput } from "../../studio-number-drafts";
import styles from "../../builder.module.css";
import motion from "../../motion.module.css";
import type { StudioRankingEditor } from "./studio-ranking-editor";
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

  const labelHints = batchRowsOpen ? repeatedLabelHints(dataset.models) : undefined;

  function toggleHighlight(rowId: string | undefined) {
    if (!rowId) throw new Error("模型行缺少行 ID，无法高亮。");
    style({ highlightIds: highlightIds.includes(rowId)
      ? highlightIds.filter(id => id !== rowId)
      : [...highlightIds, rowId] });
  }

  return (
    <div className={`${motion.stackedContent} ${motion.panelSwitch}`}>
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
        {newRows.active &&
          <NewRankingRow key={activeBoard.id} metric={dataset.metric} draft={newRows.active} onChange={newRows.change}
            onAdd={commitNewModel} onCancel={() => newRows.discard(activeBoard.id)} />}
        {batchRowsOpen && dataset.models.some(row => row.rowId && overrides.has(row.rowId)) && <StudioRowColorHint />}
        {batchRowsOpen && <div className={`${styles.editorTableWrap} ${motion.detailReveal}`}>
          <table className={styles.editorTable} data-ranking-drag-zone>
            <thead>
              <tr>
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
                const isStarred = Boolean(row.rowId && highlightIds.includes(row.rowId));
                return (
                  <tr key={row.rowId ?? index} data-studio-row-hidden={row.hidden || undefined} {...batchDrag.rowProps(row.rowId)}>
                    <td style={{ textAlign: "center" }}>
                      <button
                        type="button"
                        className={styles.starBtn}
                        aria-pressed={isStarred}
                        title={isStarred ? "取消主角高亮" : "设为主角高亮（主角配色下其余模型降灰）"}
                        data-testid={`studio-highlight-${index}`} aria-label={`高亮第 ${index + 1} 行 ${row.name}`}
                        onClick={() => toggleHighlight(row.rowId)}
                      >
                        <Star size={14} fill={isStarred ? "currentColor" : "none"} />
                      </button>
                    </td>
                    <td style={{ textAlign: "center" }}>
                      <StudioRowVisibility testId={`studio-model-visibility-${index}`} name={row.name}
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
                    <td>
                      <RankingNumberInput {...numberInputProps} row={row} field="score" inputId={`studio-model-score-${index}`}
                        ariaLabel={`第 ${index + 1} 行分数`} />
                      {failedCell && failedCell.rowId === row.rowId && failedCell.field === "score" && <NumberSaveNotice key={activeBoard.id} boardId={activeBoard.id} />}
                    </td>
                    <td>
                      <RankingNumberInput {...numberInputProps} row={row} field="cost" inputId={`studio-model-cost-${index}`}
                        ariaLabel={`第 ${index + 1} 行${costLabel}`} />
                      {failedCell && failedCell.rowId === row.rowId && failedCell.field === "cost" && <NumberSaveNotice key={activeBoard.id} boardId={activeBoard.id} />}
                    </td>
                    <td>
                      <span style={{ display: "inline-flex", gap: 2 }}>
                        <button type="button" className={styles.logoResetBtn} {...batchDrag.handleProps(row.rowId)}
                          aria-label={`拖动 ${row.name}`} title={`拖动 ${row.name}`}>
                          <GripVertical size={12} aria-hidden="true" />
                        </button>
                        <button type="button" className={styles.logoResetBtn} disabled={!row.rowId || index === 0}
                          onClick={() => { if (row.rowId) moveAdjacentInputRow(row.rowId, -1); }} title="上移" aria-label={`上移 ${row.name}`}>
                          <ArrowUp size={12} />
                        </button>
                        <button type="button" className={styles.logoResetBtn} disabled={!row.rowId || index === dataset.models.length - 1}
                          onClick={() => { if (row.rowId) moveAdjacentInputRow(row.rowId, 1); }} title="下移" aria-label={`下移 ${row.name}`}>
                          <ArrowDown size={12} />
                        </button>
                      </span>
                    </td>
                    <td style={{ textAlign: "center" }}>
                      <button type="button" className={`${styles.chipBtn} ${styles.dangerBtn}`} data-testid={`studio-delete-model-${index}`}
                        onClick={onBoardAction(() => removeModelRow(row.rowId))} aria-label={`删除 ${row.name}`}>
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
