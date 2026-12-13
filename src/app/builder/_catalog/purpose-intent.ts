import { parseCustomData, readDetails, serializeCustomData } from "../../../shared/model-card-records";
import type { ModelOperation } from "../joined-model-description";

type Value = string | null;
export type PurposeSource = { library: string; baseVersion: number; cardId: string; original: Value };
export type PurposeIntent = {
  operation: ModelOperation; cardId: string; original: Value; target: Value; attempted?: Value;
};

// Lives in this editor only. The original command can have committed even
// when the next input is identical to the value the form opened with.
export function stagePurpose(source: PurposeSource, target: Value, prior?: PurposeIntent): PurposeIntent {
  const { library, baseVersion, cardId, original } = source;
  if (!library || !cardId.startsWith("custom:") || !Number.isSafeInteger(baseVersion) || baseVersion < 1 ||
      (prior && (prior.operation.library !== library || prior.operation.baseVersion !== baseVersion ||
        prior.cardId !== cardId || prior.original !== original))) throw new Error("用途与原模型卡不符，请核对工作库。");
  if (prior?.target === target) return prior;
  const operation: ModelOperation = { library, id: "workspace-models", baseVersion, operationId: crypto.randomUUID() };
  if (!prior) return { operation, cardId, original, target };
  const first = prior.operation.previous ?? prior.operation;
  operation.previous = { operationId: first.operationId, baseVersion: first.baseVersion };
  return { operation, cardId, original, target, attempted: prior.attempted === undefined ? prior.target : prior.attempted };
}

export function purposeDraft(models: string, intent: PurposeIntent) {
  const data = parseCustomData(models);
  const card = data.models.find(item => item.id === intent.cardId);
  if (!card || Object.hasOwn(data.descriptions, intent.cardId)) throw new Error("未找到原自建卡，未写入用途。");
  card.details = readDetails({ ...card.details, purpose: intent.target ?? undefined });
  return serializeCustomData(data);
}
