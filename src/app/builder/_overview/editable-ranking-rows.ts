import type { RankedModel, RankingDataset } from "../../../shared/ranking";
import { parseNumeric } from "../../../shared/ranking-number";
import { applyMeasurement, manualSource, preserveMeasurement, retainMeasurement } from "../../../shared/score-measurement";
import { parseRankingInput } from "../_leaderboards/ranking-input";

export interface EditableRow {
  id: string;
  rowId?: string;
  participant?: RankedModel["participant"];
  customColor?: string;
  hidden?: boolean;
  name: string;
  provider: string;
  score: string;
  cost: string;
  endpoint?: string;
  serviceTier?: string;
  taskMinutes?: string;
  publicApi: "true" | "false" | "null";
  featured: boolean | undefined;
  ci?: number;
  votes?: number;
  originalMeasurement?: RankedModel["originalMeasurement"];
  originalIdentity?: RankedModel["originalIdentity"];
  manual?: true;
  pasted?: { model: RankedModel; source: string; sourceUrl: string };
}

export function toEditableRows(models: readonly RankedModel[], group: string): EditableRow[] {
  return models.map((model, index) => ({
    id: `${group}-${index}`,
    rowId: model.rowId,
    ...(model.participant ? { participant:model.participant } : {}),
    customColor: model.customColor,
    hidden: model.hidden,
    name: model.name,
    provider: model.provider,
    score: String(model.score),
    cost: model.cost === null ? "" : String(model.cost),
    endpoint: model.endpoint,
    serviceTier: model.serviceTier,
    taskMinutes: model.taskMinutes === undefined ? undefined : model.taskMinutes === null ? "" : String(model.taskMinutes),
    publicApi: model.publicApi === null ? "null" : model.publicApi ? "true" : "false",
    featured: model.featured,
    ci: model.ci,
    votes: model.votes,
    originalMeasurement: model.originalMeasurement,
    originalIdentity: model.originalIdentity,
  }));
}

/** Pasted rows have no saved row ID until the overview editor commits them. */
export function toPastedRows(dataset: RankingDataset, start: number, group: string): EditableRow[] {
  const { source, sourceUrl } = dataset;
  const models = dataset.models.slice(start);
  return toEditableRows(models, group).map((row, index) => ({ ...row, pasted: { model: models[index], source, sourceUrl } }));
}

export function hasModelData(row: EditableRow): boolean {
  return [row.name, row.provider, row.score, row.cost, row.endpoint, row.serviceTier, row.taskMinutes]
    .some(value => Boolean(value?.trim())) || Boolean(row.featured || row.customColor || row.publicApi !== "null");
}

export function parseEditableRows(rows: readonly EditableRow[], dataset: RankingDataset, costLabel: string | undefined): RankedModel[] {
  const result: RankedModel[] = [];
  const originalRows = new Map(dataset.models.map(model => [model.rowId, model]));
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const name = row.name.trim();
    const provider = row.provider.trim();
    if (!hasModelData(row) && row.rowId === undefined) continue;
    if (!name) throw new Error(`第 ${index + 1} 行缺少模型名称。`);
    if (!provider) throw new Error(`第 ${index + 1} 行（${name}）缺少厂商名称。`);
    const parsedScore = parseRankingInput("score", row.score, costLabel);
    const location = `第 ${index + 1} 行（${name}）`;
    if ("error" in parsedScore) throw new TypeError(`${location}的分数无效。${parsedScore.error}`);
    if (parsedScore.value === null) throw new TypeError(`${location}缺少分数。`);
    const score = parsedScore.value;
    const parsedCost = parseRankingInput("cost", row.cost, costLabel);
    if ("error" in parsedCost) throw new TypeError(`${location}的副指标无效。${parsedCost.error}`);
    const cost = parsedCost.value;
    const minutes = row.taskMinutes?.trim();
    const taskMinutes = minutes ? parseNumeric(minutes, "decimal-point") : null;
    if (minutes && (taskMinutes === null || taskMinutes < 0 || taskMinutes > 1e9)) {
      throw new RangeError(`${location}的每任务耗时必须是非负数字或留空。`);
    }
    const publicApi = row.publicApi === "null" ? null : row.publicApi === "true";
    const next: RankedModel = {
      ...(row.participant ? { participant:row.participant } : {}),
      ...(row.rowId === undefined ? {} : { rowId: row.rowId }),
      ...(row.customColor === undefined ? {} : { customColor: row.customColor }),
      ...(row.hidden === undefined ? {} : { hidden: row.hidden }),
      name,
      provider,
      score,
      cost,
      publicApi,
      ...(row.endpoint?.trim() ? { endpoint: row.endpoint.trim() } : {}),
      ...(row.serviceTier?.trim() ? { serviceTier: row.serviceTier.trim() } : {}),
      ...(row.taskMinutes === undefined ? {} : { taskMinutes }),
      ...(row.featured === undefined ? {} : { featured: row.featured }),
      ...(row.ci !== undefined ? { ci: row.ci } : {}),
      ...(row.votes !== undefined ? { votes: row.votes } : {}),
      ...(row.originalIdentity ? { originalIdentity: row.originalIdentity } : {}),
    };
    const original = row.pasted?.model ?? (row.rowId === undefined ? undefined : originalRows.get(row.rowId));
    const measured = row.originalMeasurement ? applyMeasurement(next, row.originalMeasurement) : next;
    result.push(original ? preserveMeasurement(original, measured, row.pasted ?? dataset) :
      row.manual ? retainMeasurement(measured, manualSource, "#") : measured);
  }
  if (!result.length) {
    throw new Error("榜单至少需要保留 1 条有效模型数据。");
  }
  return result;
}
