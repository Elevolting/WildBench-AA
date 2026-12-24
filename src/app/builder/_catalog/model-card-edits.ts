import type { ModelDescriptionOverride } from "./model-card-records";
import type { ModelCardDetails } from "../../../shared/catalog/model-preset-entries";
import { StorageRevisionConflict } from "../storage-revision";

export function mergeCardField(label: string, base: string | undefined, draft: string | undefined, stored: string | undefined): string | undefined {
  if (base === draft) return stored;
  if (base === stored || draft === stored) return draft;
  throw new StorageRevisionConflict(`其他标签页修改了${label}。本次输入已保留，请先复制需要的内容，再重新打开编辑器核对。`);
}

export function mergeCardDescription(
  base: ModelDescriptionOverride | undefined,
  draft: ModelDescriptionOverride | null,
  stored: ModelDescriptionOverride | undefined,
): ModelDescriptionOverride {
  return {
    summary: mergeCardField("简介", base?.summary, draft?.summary?.trim(), stored?.summary),
    useCase: mergeCardField("用途", base?.useCase, draft?.useCase?.trim(), stored?.useCase),
  };
}

export function mergeCardDetails(
  base: ModelCardDetails | undefined,
  draft: ModelCardDetails | undefined,
  stored: ModelCardDetails | undefined,
): ModelCardDetails {
  const sourceUrl = mergeCardField("来源链接", base?.sourceUrl, draft?.sourceUrl, stored?.sourceUrl);
  return {
    version: mergeCardField("版本", base?.version, draft?.version, stored?.version),
    purpose: mergeCardField("用途", base?.purpose, draft?.purpose, stored?.purpose),
    description: mergeCardField("简介", base?.description, draft?.description, stored?.description),
    sourceUrl,
    sourceKind: sourceUrl === stored?.sourceUrl ? stored?.sourceKind : undefined,
  };
}
