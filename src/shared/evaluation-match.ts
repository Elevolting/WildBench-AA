import type { RankedModel } from "./ranking";
import { hasIdentityChange } from "./score-measurement";

type Identity = { modelId: string; endpoint: string | null; effort: string | null };

export const unresolved = {
  "missing-participant": "此单项评测没有参评配置签名，不与已登记参评项匹配",
  "unknown-model": "未找到该行 ID",
  "missing-endpoint": "缺少端点",
  "unknown-endpoint": "未知端点或与该行不符",
  "missing-effort": "缺档或与该行的推理档位不符",
  "stale-identity": "原评测与现行身份不符",
  ambiguous: "作品行 ID 有歧义",
  "ambiguous-input": "文件内多条记录指向该行",
} as const;

export type EvaluationMatch =
  | { status: "matched"; rowId: string }
  | { status: keyof typeof unresolved; rowId?: never };

// The import identifier is explicitly a stable row ID within the selected work.
// Neither a short version, display label, service tier nor array order is an identity.
export function matchEvaluationRows(rows: readonly Identity[], models: readonly RankedModel[]): EvaluationMatch[] {
  const index = new Map<string, RankedModel | null>();
  for (const model of models) {
    if (model.rowId) index.set(model.rowId, index.has(model.rowId) ? null : model);
  }
  const counts = new Map<string, number>();
  for (const { modelId } of rows) counts.set(modelId, (counts.get(modelId) ?? 0) + 1);
  return rows.map(({ modelId, endpoint, effort }): EvaluationMatch => {
    const model = index.get(modelId);
    if (model === null) return { status: "ambiguous" };
    if (!model?.rowId) return { status: "unknown-model" };
    if (model.participant) return { status: "missing-participant" };
    if (hasIdentityChange(model)) return { status: "stale-identity" };
    if (!endpoint || !model.endpoint) return { status: "missing-endpoint" };
    if (model.endpoint !== endpoint) return { status: "unknown-endpoint" };
    if (!effort || model.originalMeasurement?.evaluation?.reasoningEffort !== effort) return { status: "missing-effort" };
    if (counts.get(modelId) !== 1) return { status: "ambiguous-input" };
    return { status: "matched", rowId: model.rowId };
  });
}
