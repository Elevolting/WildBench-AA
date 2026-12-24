import { MODEL_LABEL_MAX_LENGTH, RANKING_MODEL_LIMIT, RANKING_TEXT_LIMITS, type RankedModel, type RankingDataset } from "../../../../shared/ranking";
import { validId } from "../../../../shared/work-library";
import { manualSource, retainMeasurement } from "../../../../shared/score-measurement";
import { parseRankingInput } from "../../_leaderboards/ranking-input";

export type RankingRelativeRow = { anchor: string } & (
  { kind: "copy"; newId: string } |
  { kind: "insert"; newId: string; side: "before" | "after"; name: string; provider: string; score: string } |
  { kind: "set-hidden"; hidden: boolean } |
  { kind: "move"; direction: -1 | 1 } |
  { kind: "delete" }
);

/** Model row operations in stored table order; do not change build/publish sort direction. */
export function rankRelativeRows(dataset: RankingDataset, command: RankingRelativeRow): RankedModel[] {
  const rows = dataset.models;
  const positions = new Map(rows.map((row, index) => [row.rowId, index]));
  if (positions.size !== rows.length || rows.some(row => !row.rowId || !validId(row.rowId))) {
    throw new Error("榜单行缺少唯一标识，未插行。");
  }
  const at = positions.get(command.anchor);
  if (at === undefined) throw new Error("原位置的模型已不在表格中。请选择新位置。");
  if (command.kind === "set-hidden") {
    if (Boolean(rows[at].hidden) === command.hidden) return rows;
    return rows.map((row, index) => index === at ? { ...row, hidden: command.hidden || undefined } : row);
  }
  if (command.kind === "move") {
    const adjacent = at + command.direction;
    if ((command.direction !== -1 && command.direction !== 1) || !rows[adjacent]) throw new Error("模型已在该方向的边缘。");
    const result = [...rows];
    [result[at], result[adjacent]] = [result[adjacent], result[at]];
    return result;
  }
  if (command.kind === "delete") {
    if (rows.length <= 1) throw new Error("榜单至少保留一行，未删除。");
    return rows.filter((_, index) => index !== at);
  }
  if (!validId(command.newId) || positions.has(command.newId)) throw new Error("无法分配独立的行标识。");
  if (rows.length >= RANKING_MODEL_LIMIT) throw new Error(`当前榜单已到 ${RANKING_MODEL_LIMIT} 条上限。`);
  let row: RankedModel, offset: number;
  if (command.kind === "copy") {
    row = { ...structuredClone(rows[at]), rowId: command.newId };
    offset = 1;
  } else {
    const name=command.name.trim(),provider=command.provider.trim();
    if (!name || name.length > MODEL_LABEL_MAX_LENGTH || !provider || provider.length > RANKING_TEXT_LIMITS.provider) {
      throw new Error("请输入有效的模型名称和厂商。");
    }
    const score=parseRankingInput("score",command.score,dataset.costLabel);
    if ("error" in score || score.value === null) throw new Error("error" in score ? score.error : "请输入明确分数，未把空值当作零。");
    row=retainMeasurement({ rowId: command.newId, name, provider, score: score.value, cost: null, publicApi: null }, manualSource, "#");
    offset=command.side==="before"?0:1;
  }
  return [...rows.slice(0,at+offset),row,...rows.slice(at+offset)];
}


export function applyRankingRelativeChange(dataset: RankingDataset, command: RankingRelativeRow): RankingDataset {
  const models = rankRelativeRows(dataset, command);
  return models === dataset.models ? dataset : {
    ...dataset, models, ...(command.kind === "move" ? { displayOrder: "manual" as const } : {}),
  };
}
