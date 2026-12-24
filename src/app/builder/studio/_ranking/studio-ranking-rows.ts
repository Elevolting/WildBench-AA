import { RANKING_MODEL_LIMIT, type RankedModel, type RankingDataset } from "../../../../shared/ranking";
import { manualSource, retainMeasurement } from "../../../../shared/score-measurement";
import { updateBoardDataset } from "../../leaderboard-store";
import type { ModelPreset } from "../../../../shared/catalog/model-preset-entries";
import { useModelLabelDrafts } from "../../_leaderboards/model-label-drafts";
import { useSyncExternalStore } from "react";
import { useNewRankingRows } from "../../new-ranking-row";
import { selectRankingPublication } from "../../ranking-publication";
import { moveRankingRow, useRankingDrag } from "../../ranking-reorder";
import { invalidNumberFor, useRankingNumberDrafts } from "../../studio-number-drafts";
import { appendPresetModel, type PresetTarget, type RankingNumberField } from "../../_leaderboards/ranking-input";
import type { StudioRankingEditor } from "./studio-ranking-editor";
import { editRankingRow, removeRankingRow } from "./studio-ranking-session";

export function useStudioRankingRows(editor: StudioRankingEditor) {
  const { activeBoard, currentDataset, patchDataset, rowExists, saves, setError, store } = editor;
  const newRows = useNewRankingRows(activeBoard.id);
  const boards = store.boards.map(board => {
    const draft = saves.get(board.id)?.draft;
    return draft ? { ...board, dataset: draft.dataset } : board;
  });
  const numericDrafts = useRankingNumberDrafts(editor.numberScope);
  const labels = useModelLabelDrafts(activeBoard.id);
  const hasNameError = () => Boolean(labels.invalidFor(editor.dataset.models));
  const hasNumberError = () => Boolean(invalidNumberFor(numericDrafts.snapshot(), activeBoard.id));
  const invalidName = useSyncExternalStore(labels.drafts.subscribe, hasNameError, hasNameError);
  const invalidNumber = useSyncExternalStore(numericDrafts.subscribe, hasNumberError, hasNumberError);
  const invalidRow = invalidName || invalidNumber;
  const numberInputProps = {
    board: { ...activeBoard, dataset: editor.dataset }, editor: numericDrafts, onCommit: commitNumber, rowExists,
  };
  const batchDrag = useRankingDrag(moveInputRows);

  function updateRow(rowId: string | undefined, patch: Partial<Omit<RankedModel, "rowId">>) {
    try {
      if (!rowId) throw new Error("模型行缺少行 ID，无法保存。");
      return patchDataset({ models: editRankingRow(currentDataset(), rowId, patch) });
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
      return Promise.resolve(false);
    }
  }

  function commitNumber(rowId: string, field: RankingNumberField, value: number | null) {
    if (field === "cost") return updateRow(rowId, { cost: value });
    return value !== null ? updateRow(rowId, { score: value }) : Promise.resolve(false);
  }

  function showAllModels() {
    const { models } = currentDataset();
    void patchDataset({ models: models.map(row => row.hidden ? { ...row, hidden: undefined } : row) });
  }

  function resetRowColors(covered: ReadonlySet<string>) {
    const { models } = currentDataset();
    // The batch action must follow exactly the same boundary as the row
    // controls. Resetting an invisible base color is a destructive edit.
    const next = models.map(row => row.customColor && !(row.rowId && covered.has(row.rowId))
      ? { ...row, customColor: undefined } : row);
    if (next.some((row, i) => row !== models[i])) void patchDataset({ models: next });
  }

  function moveRows(rows: readonly RankedModel[], from: string, to: string) {
    const next = moveRankingRow(rows, rows.findIndex(row => row.rowId === from), rows.findIndex(row => row.rowId === to));
    if (next) void patchDataset({ models: next, displayOrder: "manual" });
  }

  function moveInputRows(from: string, to: string) {
    moveRows(currentDataset().models, from, to);
  }

  function movePreviewRows(from: string, to: string) {
    const current = currentDataset();
    const { orderedRows } = selectRankingPublication(current.models, current, "all", "all");
    moveRows(orderedRows, from, to);
  }

  function moveAdjacentInputRow(rowId: string, offset: -1 | 1) {
    const { models } = currentDataset();
    const index = models.findIndex(row => row.rowId === rowId);
    const adjacent = index < 0 ? undefined : models[index + offset]?.rowId;
    if (adjacent) moveRows(models, rowId, adjacent);
  }

  function addRow(row: RankedModel): boolean {
    const { models } = currentDataset();
    if (models.length >= RANKING_MODEL_LIMIT) {
      setError(`单榜最多容纳 ${RANKING_MODEL_LIMIT} 行，请先移除不需要的模型。`);
      return false;
    }
    void patchDataset({ models: [...models, retainMeasurement(row, manualSource, "#")] });
    return true;
  }

  function commitNewModel(row: RankedModel) {
    if (addRow(row)) newRows.discard(activeBoard.id);
  }

  async function addPresetModel(model: ModelPreset, score: number, target: PresetTarget) {
    if (saves.get(target.id)?.status === "failed") throw new Error("当前榜单有未保存的修改，请先处理保存错误。");
    const pending = editor.writesFor(target.id);
    if (pending.length && (await Promise.all(pending)).includes(null)) {
      throw new Error("当前榜单的上一次修改保存失败，请先处理保存错误。");
    }
    let failure = "";
    const saved = await editor.write(target.id, state => {
      const dataset = appendPresetModel(state, target, model, score);
      return updateBoardDataset(state, target.id, dataset, new Date().toISOString());
    }, message => { failure = message; });
    const after = saved?.boards.find(board => board.id === target.id)?.dataset;
    if (!after) throw new Error(failure || "保存结果缺少目标榜单，请核对当前单榜。");
    // Reconstruct only the append operation, excluding any changes committed while the picker was open.
    const before = { ...after, models: after.models.slice(0, -1) };
    editor.undo.record(target.id, [{ before, after }]);
  }

  function removeModelRow(rowId: string | undefined) {
    try {
      if (!rowId) throw new Error("模型行缺少行 ID，无法删除。");
      void patchDataset({ models: removeRankingRow(currentDataset(), rowId) });
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    }
  }

  function sortModels() {
    const current: RankingDataset = { ...currentDataset(), displayOrder: undefined };
    const { orderedRows } = selectRankingPublication(current.models, current, "all", "all");
    void patchDataset({ models: orderedRows, displayOrder: undefined });
  }

  return {
    newRows, labels, invalidRow, boards, numericDrafts, numberInputProps, batchDrag, updateRow, showAllModels, resetRowColors,
    movePreviewRows, moveAdjacentInputRow, commitNewModel, addPresetModel, removeModelRow, sortModels,
  };
}

export type StudioRankingRows = ReturnType<typeof useStudioRankingRows>;
