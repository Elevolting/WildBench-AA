import type { ReactNode } from "react";
import { visibleBasePublishers } from "./model-base-publishers";
import { modelBrand } from "./model-brand";
import { ProviderMark } from "./provider-mark";
import type { ModelIdentity } from "../../shared/catalog/model-preset-entries";
import styles from "./model-library.module.css";

export { visibleBasePublishers };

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
