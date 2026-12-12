import type { RankedModel } from "../../../shared/ranking";
import { multiSelectionLimits } from "../../../shared/ranking-presentation";

const { minimum, maximum } = multiSelectionLimits;
const initial = 4;

/** An explicit pick survives reordering and remains reserved while outside the visible range. */
export function multiModelSelection(
  models: readonly RankedModel[],
  selectedIds: readonly string[] | undefined,
  onSelect: (ids: readonly string[] | undefined) => void,
) {
  const available = new Map<string, number>();
  models.forEach(({ rowId }, index) => {
    if (rowId) available.set(rowId, index);
  });
  const ids = selectedIds ?? Array.from(available.keys()).slice(0, initial);
  const selectedIndices: number[] = [];
  const missingIds: string[] = [];
  for (const id of ids) {
    const index = available.get(id);
    if (index === undefined) missingIds.push(id);
    else selectedIndices.push(index);
  }

  function selectionIssue(): string | null {
    if (available.size !== models.length) return "当前名单含缺失或重复的模型行标识，无法确定对比对象。";
    if (missingIds.length) return `有 ${missingIds.length} 个已选模型不在当前名单。请恢复显示、调整 Top N 或重新选择。`;
    if (models.length < minimum) return "多模型对比至少需要两个可见模型。";
    if (ids.length < minimum || ids.length > maximum || new Set(ids).size !== ids.length) {
      return `请选择 ${minimum} 至 ${maximum} 个不同的模型。`;
    }
    return null;
  }

  const issue = selectionIssue();
  const canExport = issue === null;
  const sourceRows = canExport ? selectedIndices.map(index => models[index]) : [];

  function toggle(index: number): string | null {
    if (issue) return issue;
    const id = models[index]?.rowId;
    if (!id) return "该模型已不在当前名单中。";
    if (ids.includes(id)) {
      if (ids.length === minimum) return `至少保留 ${minimum} 项，请先添加其他模型。`;
      onSelect(ids.filter(item => item !== id));
    } else {
      if (ids.length === maximum) return `最多选择 ${maximum} 项，请先取消一项。`;
      onSelect([...ids, id]);
    }
    return null;
  }

  return {
    selectedIds: ids, selectedIndices, missingIds, sourceRows, canExport, issue, limits: multiSelectionLimits,
    hasPicks: selectedIds !== undefined,
    toggle, clear: () => onSelect(undefined),
  };
}
