import { StudioRankingBatchTable } from "./studio-ranking-batch-table";
import { RankingMetadata } from "./ranking-metadata";
import { ArrowDownWideNarrow, Plus } from "lucide-react";
import { RankingPaste, useRankingPasteDraft } from "../../ranking-paste";
import { rankingGainTarget } from "../participant-gain-target";
import { fixedRankingTarget } from "../fixed-side-source-target";
import { ParticipantTools } from "../participant-add-control";
import { rankingParticipantTarget } from "../participant-add-target";
import { NewRankingRow } from "../../new-ranking-row";
import { StudioHiddenRows } from "../../studio-table-controls";
import styles from "../../builder.module.css";
import fieldStyles from "../../editor-fields.module.css";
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

export function StudioRankingData({ editor, rows, appearance, publication, paste, setNotice, openCapsules, openModels, batchRowsOpen, toggleBatch }: Props) {
  const { dataset, activeBoard, patchDataset, setError } = editor;
  const { newRows, showAllModels, commitNewModel, sortModels } = rows;
  const { scoreSuffix, hiddenCount, sortDirection } = publication;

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

      <section className={fieldStyles.editorSection}>
        <div className={fieldStyles.editorActionHeader}>
          <h3>模型与排序 · {dataset.models.length} 条</h3>
          <div className={fieldStyles.toolRow}>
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
            <button type="button" id="studio-open-model-library" aria-haspopup="dialog" className={styles.chipBtn} onClick={openModels}>
              模型库
            </button>
          </div>
        </div>
        <ParticipantTools key={activeBoard.id + "-entrants"} kind="ranking" rows={dataset.models}
          begin={derive => rankingParticipantTarget(editor, derive)}
          source={{ stored: Boolean(editor.numberScope()?.version), fixed: () => fixedRankingTarget(editor), gain: () => rankingGainTarget(editor) }} />
        {newRows.active &&
          <NewRankingRow key={activeBoard.id} metric={dataset.metric} draft={newRows.active} onChange={newRows.change}
            onAdd={commitNewModel} onCancel={() => newRows.discard(activeBoard.id)} />}
        {batchRowsOpen && <StudioRankingBatchTable key={activeBoard.id} editor={editor} rows={rows}
          appearance={appearance} publication={publication} setNotice={setNotice} />}
      </section>
      <RankingMetadata key={activeBoard.id} editor={editor} />
    </div>
  );
}
