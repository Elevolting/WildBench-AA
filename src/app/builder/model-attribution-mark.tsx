import type { ReactNode } from "react";
import { publisherName } from "./catalog-browse-groups";
import { modelLineage } from "./model-lineage";
import { modelBrand } from "./model-brand";
import { ProviderMark } from "./provider-mark";
import type { ModelIdentity } from "./model-preset-entries";
import styles from "./model-library.module.css";

export function visibleBasePublishers(model: ModelIdentity): string[] {
  const canonical = (name: string) => publisherName({ provider: name }).trim().toLowerCase();
  const publishers = new Map<string, string>();
  const issuer = canonical(model.provider);
  for (const base of modelLineage(model)) {
    const key = canonical(base.publisher);
    const baseOwner = base.repo.split("/")[0];
    if (canonical(baseOwner) !== issuer && key !== issuer) publishers.set(key, base.publisher);
  }
  return [...publishers.values()];
}

export function ModelAttributionMark({ model, size, children }: { model: ModelIdentity; size: number; children?: ReactNode }) {
  const base = visibleBasePublishers(model);
  const primary = children ?? <ProviderMark provider={model.provider} modelName={model.name} size={size} />;
  if (!base.length) return primary;
  const source = modelBrand(model).sourceOnly ? "（Hugging Face 来源标）" : "";
  const label = `发布方：${model.provider}${source}；基座发布方：${base.join("、")}`;
  return <span className={styles.attributionMarks} role="img" aria-label={label} title={label} data-base-publisher={base.join(", ")}>
    {primary}
    <span className={styles.baseMark}><ProviderMark provider={base[0]} size={Math.max(14, Math.round(size * 0.75))} /></span>
    {base.length > 1 && <small>+{base.length - 1}</small>}
  </span>;
}
