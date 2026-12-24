import { readDatasetFields, readRankingProjectFields, type RankingProject } from "./ranking";
import type { HistoryEvaluationChecks } from "./evaluation-record";
import type { JsonObject, JsonValue } from "./document-json";

export const workRoute = "/work-library";
export const sampleHeaders = { "X-WildBench-Sample": "1" };
export const workHeadHeader = "X-WildBench-Head-Id";
export interface WorkBoard extends RankingProject { id: string; updatedAt: string }
export interface WorkSnapshot { id: string; version: number; body: WorkBoard }

export function validId(id: unknown): id is string {
  return typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

export function object(value: JsonValue | undefined): value is JsonObject {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

// Validate with the same parsers as Studio, without replacing the submitted document
// with a projected subset. Legacy files without stable row IDs aren't a migration input.
export function validateBoard(value: JsonValue | undefined, id: string, checks?: HistoryEvaluationChecks): asserts value is JsonObject & WorkBoard {
  if (!validId(id) || !object(value) || value.id !== id || !object(value.dataset) ||
      typeof value.updatedAt !== "string" || !Number.isFinite(Date.parse(value.updatedAt)) ||
      !object(value.customColors)) throw new TypeError("无效的工作库榜单。");
  const dataset = readDatasetFields(value.dataset, checks);
  if (dataset.models.some(model => !model.rowId)) throw new TypeError("每一行都需要稳定的行 ID。");
  readRankingProjectFields(value, dataset);
}

export function parseSnapshot(value: JsonValue, checks?: HistoryEvaluationChecks): WorkSnapshot {
  if (!object(value) || !validId(value.id) || typeof value.version !== "number" ||
      !Number.isSafeInteger(value.version) || value.version < 1) throw new TypeError("无法识别样例快照。");
  validateBoard(value.body, value.id, checks);
  return { id: value.id, version: value.version, body: value.body };
}

export interface WorkSummary {
  id: string; version: number; title: string; kind: "ranking" | "matrix" | "chart" | "asset";
  updatedAt: string; count: number; trashed: boolean; lastOpened: string | null;
}
