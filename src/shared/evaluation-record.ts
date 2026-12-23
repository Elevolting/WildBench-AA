import { benchmarkParticipantKey } from "./benchmark-participant";
import type { JsonObject, JsonValue } from "./document-json";
import { RANKING_MODEL_LIMIT } from "./ranking-limits";
import type { RankedModel } from "./ranking";

// One record belongs to one original measurement. The original source, score and
// endpoint already exist there or on the recorded identity and are never guessed.
export interface EvaluationRecord {
  dataset: string;
  datasetVersion: string;
  task: string;
  date: string;
  sampleCount: number;
  modelVersion: string;
  reasoningEffort?: string;
  tools?: { id: string; version: string; mode: string }[];
  seed?: number;
  sampleRef?: string;
}

function fields(value: JsonValue | undefined, path: string, allowed: string[]): JsonObject {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some(key => !allowed.includes(key))) {
    throw new TypeError(path + " 应为仅含指定字段的评测记录。");
  }
  return value;
}

function text(value: JsonValue | undefined, path: string, max: number, token?: RegExp): string {
  if (typeof value !== "string" || !value.trim() || value.length > max ||
      Array.from(value).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) ||
      (token ? !token.test(value) : /(?:[a-z]+:\/\/|file:|data:|\\|(?:^|\s)(?:[a-z]:\/|\.{1,2}\/|\/)|Bearer\s|[?&](?:key|token|signature)=)/i.test(value))) {
    throw new TypeError(path + " 的文本格式不正确。");
  }
  return value.trim();
}

function integer(value: JsonValue | undefined, path: string, minimum: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum) {
    throw new RangeError(path + " 必须是大于或等于 " + minimum + " 的安全整数。");
  }
  return value;
}

export function readEvaluationRecord(value: JsonValue, path: string): EvaluationRecord {
  const raw = fields(value, path, ["dataset", "datasetVersion", "task", "date", "sampleCount",
    "modelVersion", "reasoningEffort", "tools", "seed", "sampleRef"]);
  const date = text(raw.date, path + ".date", 10, /^\d{4}-\d{2}-\d{2}$/);
  const midnight = new Date(date + "T00:00:00Z");
  if (date.startsWith("0000") || !Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== date) {
    throw new RangeError(path + ".date 必须是有效的年月日。");
  }
  const result: EvaluationRecord = {
    dataset: text(raw.dataset, path + ".dataset", 120),
    datasetVersion: text(raw.datasetVersion, path + ".datasetVersion", 80),
    task: text(raw.task, path + ".task", 160),
    date,
    sampleCount: integer(raw.sampleCount, path + ".sampleCount", 1),
    modelVersion: text(raw.modelVersion, path + ".modelVersion", 120),
  };
  if (raw.reasoningEffort !== undefined) result.reasoningEffort = text(raw.reasoningEffort, path + ".reasoningEffort", 60);
  if (raw.tools !== undefined) {
    if (!Array.isArray(raw.tools) || !raw.tools.length || raw.tools.length > 16) {
      throw new TypeError(path + ".tools 应包含 1 至 16 项工具配置。");
    }
    const ids = new Set<string>();
    const token = /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/;
    result.tools = raw.tools.map((entry, index) => {
      const key = path + ".tools[" + index + "]";
      const tool = fields(entry, key, ["id", "version", "mode"]);
      const id = text(tool.id, key + ".id", 64, token);
      if (ids.has(id)) throw new TypeError(key + ".id 重复。");
      ids.add(id);
      return { id, version: text(tool.version, key + ".version", 64, token), mode: text(tool.mode, key + ".mode", 64, token) };
    });
  }
  if (raw.seed !== undefined) result.seed = integer(raw.seed, path + ".seed", 0);
  if (raw.sampleRef !== undefined) result.sampleRef = text(raw.sampleRef, path + ".sampleRef", 96, /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/);
  return result;
}

// One undo scan, not a database or a cross-request cache. The path includes
// the row index. Reuse only complete, successful flat JSON reads; tools and
// any differing input still go through the full parser at their own path.
export class HistoryEvaluationChecks {
  readonly #checked = new Map<string, { keys: string[]; raw: JsonObject; result: EvaluationRecord }>();

  get size() { return this.#checked.size; }

  read(value: JsonValue, path: string): EvaluationRecord {
    if (path.length > 80 || !value || typeof value !== "object" || Array.isArray(value) || "tools" in value) {
      return readEvaluationRecord(value, path);
    }
    const prior = this.#checked.get(path);
    if (prior) {
      const { keys, raw } = prior;
      let same = keys.length === Object.keys(value).length;
      for (let i = 0; same && i < keys.length; i++) {
        const key = keys[i];
        same = Object.hasOwn(value, key) && Object.is(value[key], raw[key]);
      }
      if (same) return { ...prior.result };
    }
    const result = readEvaluationRecord(value, path);
    // The parser bounds every accepted string. Do not retain row objects,
    // images, raw documents, or a result mutable by the caller.
    if (prior || this.size < RANKING_MODEL_LIMIT) {
      this.#checked.set(path, { keys: Object.keys(value), raw: { ...value }, result: { ...result } });
    }
    return result;
  }
}

// Stable field order for both work-library history and local pending edit checks.
// A local edit may alter the current row, but not this original evaluation binding.
export function evaluationBinding(row: RankedModel) {
  const origin = row.originalMeasurement;
  if (!origin?.evaluation) return undefined;
  const record = origin.evaluation;
  const identity = row.originalIdentity ?? row;
  return [
    ...(origin.participant ? [["participant-v1",origin.participant.id,benchmarkParticipantKey(origin.participant)]] :
      [identity.name, identity.provider]), identity.endpoint, identity.serviceTier,
    origin.score, origin.cost, origin.source, origin.sourceUrl,
    record.dataset, record.datasetVersion, record.task, record.date, record.sampleCount,
    record.modelVersion, record.reasoningEffort, record.tools?.map(tool => [tool.id, tool.version, tool.mode]),
    record.seed, record.sampleRef,
  ];
}
