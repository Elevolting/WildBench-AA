import { ImagePlus } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import type { ModelArtwork } from "../../shared/model-artwork";
import { rankingProviderBrand } from "./_leaderboards/ranking-artwork";
import { getCustomProvider, logoFileTypes, useCustomProviders } from "./custom-logos";
import type { ProviderLogoWrites } from "./use-provider-logo-writes";
import styles from "./editor-fields.module.css";

type Props = {
  rows: readonly { provider: string }[];
  title: string;
  actions?: ReactNode;
  artwork?: ModelArtwork;
  logos?: ProviderLogoWrites;
  palette?: { values: Readonly<Record<string, string>>; update: (provider: string, color: string) => void };
};

export function ProviderSwatches({ rows, title, actions, artwork, logos, palette }: Props) {
  const providers = useMemo(() => [...new Set(rows.map(row => row.provider.trim()).filter(Boolean))], [rows]);
  useCustomProviders();
  if (!providers.length) return null;
  return <section className={styles.editorSection} data-testid="provider-swatches">
    <h3><span>{title}</span>{actions}</h3>
    <div className={styles.colorSwatches}>
      {providers.map(provider => {
        const brand = rankingProviderBrand(artwork, provider);
        const entry = logos && !brand.imported ? getCustomProvider(provider) : null;
        return <div key={provider} className={styles.colorChip} data-provider={provider}>
          {palette && <input type="color" data-testid="provider-color" aria-label={`${provider} 品牌色`}
            value={palette.values[provider] ?? brand.color}
            onChange={event => palette.update(provider, event.currentTarget.value)} />}
          {brand.logo && (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img src={brand.logo} alt="" width={16} height={16} className={styles.logoPreview} />
          )}
          <span>{provider}</span>
          {brand.imported ? <small title="随 JSON 导入，仅在本作品中使用">作品素材</small> : logos && <>
            <label className={styles.logoUploadBtn}>
              <ImagePlus size={13} aria-hidden="true" />
              {entry?.logo ? "更换 Logo" : "上传 Logo"}
              <input className="sr-only" type="file" data-testid="provider-logo-file" accept={logoFileTypes}
                aria-label={`上传 ${provider} Logo`} disabled={logos.pending}
                onChange={event => logos.upload(provider, entry, event.currentTarget)} />
            </label>
            {entry?.logo && <button type="button" data-testid="provider-logo-reset" className={styles.logoResetBtn}
              disabled={logos.pending} onClick={() => logos.remove(provider, entry)}
              title="恢复默认 Logo" aria-label={`移除 ${provider} 自定义 Logo`}>×</button>}
          </>}
        </div>;
      })}
    </div>
  </section>;
}
