import { useMemo, type RefObject } from "react";
import { ClipboardPaste, Plus } from "lucide-react";
import type { matrixColumnActions } from "./studio-matrix-columns";
import { FixedSideFrozenPanel } from "../fixed-side-frozen-panel";
import { FrozenGainOriginDetails } from "../gain-work-controls";
import { matrixGainTarget } from "../participant-gain-target";
import { fixedMatrixTarget } from "../fixed-side-source-target";
import { ParticipantTools } from "../participant-add-control";
import { matrixParticipantTarget } from "../participant-add-target";
import { StudioHiddenRows } from "../../studio-table-controls";
import type { useMatrixPasteDrafts } from "./studio-matrix-paste-drafts";
import { MatrixRectPasteControl } from "./matrix-rect-paste-control";
import { useEntrantNavigation } from "../entrant-navigation";
import { MatrixBatchTable } from "./studio-matrix-batch-table";
import styles from "../../builder.module.css";
import fieldStyles from "../../editor-fields.module.css";
import motion from "../../motion.module.css";
import type { MatrixEditorState } from "./matrix-editor-state";
import type { MatrixVisuals } from "./studio-matrix-visuals";
import type { MatrixEditing } from "./studio-matrix-editing";

type Props = {
  view: MatrixEditorState;
  visuals: MatrixVisuals;
  editing: MatrixEditing;
  columns: ReturnType<typeof matrixColumnActions>;
  pasteDrafts: ReturnType<typeof useMatrixPasteDrafts>;
  originalCellAction: RefObject<HTMLButtonElement | null>;
  noticesInTable: boolean;
  modelLibOpen: boolean;
  openLibrary: () => void;
  openRecords: () => void;
  batchTableOpen: boolean;
  toggleBatch: () => void;
};

function PastePanel({ view, pasteDrafts }: Pick<Props, "view" | "pasteDrafts">) {
  const { session: { draftId }, docs: { paste, directionReview, pastePending, applyPaste, chooseDirection } } = view;
  const { text: pasteText, keepMeasures: keepPasteMeasures } = paste;
  return (
    <div className={`${motion.stackedContent} ${motion.detailReveal}`}>
      <textarea
        id="studio-matrix-paste-input" aria-label="粘贴矩阵数据"
        className={fieldStyles.pasteBox}
        value={pasteText}
        onChange={(e) => pasteDrafts.change(draftId, { text: e.target.value })}
        placeholder={"直接粘贴论文表格或 Excel（首行为表头，如：模型, 厂商, AIME 2025, GPQA, SWE-bench）"}
      />
      {directionReview && <fieldset id="studio-matrix-paste-review" disabled={pastePending}>
        <legend>请先确认以下指标的计分方向，原表尚未替换</legend>
        <div className={fieldStyles.toolRow}>
          {directionReview.parsed.reviewColumns?.map(i => <label key={i}>
            {directionReview.parsed.measures[i].label}
            <select id={"studio-matrix-paste-direction-" + i} value={directionReview.choices[i] ?? ""}
              onChange={e => chooseDirection(i, e.target.value)}>
              <option value="" disabled>请选择方向</option>
              <option value="higher">越高越好</option>
              <option value="lower">越低越好</option>
            </select>
          </label>)}
        </div>
      </fieldset>}
      <div className={fieldStyles.toolRow}>
        <label className={styles.chipBtn}>
          <input id="studio-matrix-paste-keep-measures" type="checkbox" checked={keepPasteMeasures}
            onChange={event => pasteDrafts.change(draftId, { keepMeasures: event.target.checked })} /> 保留同名指标的单位、方向和权重
        </label>
        <button type="button" id="studio-matrix-paste-apply" className={styles.presetApplyBtn} onClick={applyPaste}
          disabled={pastePending || directionReview?.parsed.reviewColumns?.some(i => !directionReview.choices[i])}>
          {pastePending ? "正在导入…" : directionReview ? "确认方向并替换当前对比表" : "解析并替换当前对比表"}
        </button>
      </div>
      <small>表头明示的列设置优先。其余列按勾选项沿用同名设置，或按列名和数值识别；无法判定时请先选择方向。计分列默认权重 50。</small>
    </div>
  );
}

export function MatrixDataInspector({ view, visuals, editing, columns, pasteDrafts, noticesInTable,
    originalCellAction, modelLibOpen, openLibrary, openRecords, batchTableOpen, toggleBatch }: Props) {
  const { session, partials, docs, switching, unpublished, blocked } = view;
  const { saved, draftId, joined, review, saveStatus, currentDraft, commitDraft, conflict } = session;
  const { setNotice, paste: { open: pasteOpen }, directionReview } = docs;
  const { spec, presetId, rowIds } = saved.draft;
  const { updateRow, setRowColor, updateCellValue, editStableRow, commitSpec, addRow } = editing;
  const { hiddenCount, rowLabels } = visuals;
  const operation = review?.entry.operation;
  const failedCell = noticesInTable && !switching && !saved.issue && saveStatus.state === "failed" &&
    joined && review && operation && draftId === joined.id && operation.id === joined.id &&
    operation.library === joined.library
    ? { row: review.entry.row, column: review.entry.column, operationId: operation.operationId, action: originalCellAction }
    : undefined;
  const entrants = useMemo(() => {
    const names = new Map<string, string>();
    if (batchTableOpen && rowIds && draftId === joined?.id) {
      spec.rows.forEach((row, index) => {
        if (rowIds[index] && row.participant) names.set(rowIds[index], rowLabels[index]);
      });
    }
    return names;
  }, [batchTableOpen, draftId, joined?.id, spec.rows, rowIds, rowLabels]);
  const navigation = useEntrantNavigation({
    prefix: "studio-matrix", board: draftId, library: () => joined?.library, rows: rowIds ?? [],
    entrants, firstField: saved.draft.columnIds?.[0], busy: switching,
    hasDraft: () => Boolean(blocked || unpublished || conflict || review || partials.hasDraft ||
      directionReview || currentDraft() !== saved.draft),
    move: (row, delta) => { void editStableRow(row, delta < 0 ? "up" : "down"); }, setNotice,
  });
  return (
    <section className={`${fieldStyles.editorSection} ${motion.panelSwitch}`}>
      <div className={fieldStyles.editorActionHeader}>
        <h3>数据表 · {spec.rows.length} 行</h3>
        <div className={fieldStyles.toolRow}>
          <StudioHiddenRows id="studio-matrix-show-all" count={hiddenCount} onShowAll={() => commitSpec(current => ({
            ...current, rows: current.rows.map(row => row.hidden ? { ...row, hidden: undefined } : row),
          }))} />
          <button type="button" id="studio-matrix-edit-models" className={styles.presetApplyBtn}
            aria-haspopup="dialog" onClick={openRecords}>编辑模型 / Agent</button>
          <button type="button" id="studio-matrix-toggle-batch-table" className={styles.chipBtn}
            aria-expanded={batchTableOpen} aria-controls={batchTableOpen ? "studio-matrix-batch-table" : undefined}
            onClick={toggleBatch}>
            {batchTableOpen ? "收起批量表格" : "批量表格"}
          </button>
          <button type="button" id="studio-matrix-add-row" className={styles.chipBtn} onClick={addRow}>
            <Plus size={13} /> 添加模型行
          </button>
          <button type="button" id="studio-matrix-open-model-library" aria-haspopup="dialog" aria-expanded={modelLibOpen} className={styles.chipBtn} onClick={openLibrary}>
            模型库
          </button>
          <button type="button" id="studio-matrix-toggle-paste" className={styles.chipBtn} aria-expanded={pasteOpen} onClick={() => pasteDrafts.change(draftId, { open: !pasteOpen })}>
            <ClipboardPaste size={13} /> {pasteOpen ? "收起粘贴" : "批量粘贴"}
          </button>
        </div>
      </div>
      {saved.draft.gainOrigin&&<FrozenGainOriginDetails draft={saved.draft} library={joined?.library} workId={draftId??undefined}/>}
      {saved.draft.fixedSideOrigin && <FixedSideFrozenPanel draft={saved.draft} library={joined?.library} />}
      {spec.kind === "matrix" && !saved.draft.boxTransfer &&
        <ParticipantTools key={"entrant-" + session.sessionKey + "-" + draftId} kind="matrix" rows={spec.rows}
          begin={derive => matrixParticipantTarget(session, derive)}
          source={saved.draft.fixedSideOrigin || saved.draft.gainOrigin ? undefined : {
            stored: Boolean(joined?.version), fixed: () => fixedMatrixTarget(session), gain: () => matrixGainTarget(session),
          }} />}
      {pasteOpen && <PastePanel view={view} pasteDrafts={pasteDrafts} />}
      {navigation.controls}
      {batchTableOpen && <MatrixRectPasteControl key={session.sessionKey} draft={saved.draft}
        scope={{ library: joined?.library, work: draftId, version: joined?.version }}
        disabled={blocked || !!review || partials.hasDraft}
        commit={(next, expected) => {
          if (!joined || joined.library !== expected.library || joined.id !== expected.work ||
              joined.version !== expected.version || currentDraft() !== saved.draft) return Promise.resolve(false);
          return commitDraft(next);
        }}>
        <MatrixBatchTable entrants={entrants} cellProps={navigation.cell} partial={partials.cell} visuals={visuals} colorKey={draftId ?? presetId}
        failedCell={failedCell}
        actions={{ editMeasureLabel: columns.editMeasureLabel, updateRow, setRowColor, updateCellValue, editStableRow,
          currentProvider: index => currentDraft().spec.rows[index]?.provider }} />
      </MatrixRectPasteControl>}
      {noticesInTable && joined && (
        <div role="region" aria-label="批量表格输入提示" tabIndex={0}
          style={{ blockSize: "4.5em", minInlineSize: 0, overflow: "auto", overflowWrap: "anywhere",
            display: "grid", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
          {partials.notices.length ? partials.notices :
            <small>离开单元格时保存有效数值。清空表示缺测；按 Esc 放弃当前输入。</small>}
        </div>
      )}
    </section>
  );
}
