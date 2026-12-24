import { useContext } from "react";
import { localArtworkBrand, MatrixArtworkContext } from "./matrix-artwork";
import { modelBrand } from "./model-brand";
import { providerBrand, providerMonogram } from "./model-ranking";
import styles from "./builder.module.css";

export function ProviderMark({ provider, size, modelName }: { provider: string; size: number; modelName?: string }) {
  const artwork = useContext(MatrixArtworkContext);
  const fallback = modelName === undefined ? { ...providerBrand(provider), mark: provider, sourceOnly: false } : modelBrand({ name: modelName, provider });
  const brand = localArtworkBrand(artwork, { name: modelName ?? "", provider }, fallback);
  return <span className={styles.mark} aria-hidden="true" title={brand.sourceOnly ? "Hugging Face 来源标" : brand.mark}
    data-mark-fallback={brand.logo ? undefined : ""}
    data-mark-role={brand.sourceOnly ? "source" : "brand"} style={{ width: size, height: size }}>
    {brand.logo ? <svg width={size * 0.85} height={size * 0.85} viewBox="0 0 22 22">
      <image href={brand.logo} width={22} height={22} preserveAspectRatio="xMidYMid meet" />
    </svg> : <span style={{ color: `var(--catalog-monogram-ink, ${brand.color})` }}>{providerMonogram(brand.mark)}</span>}
  </span>;
}
