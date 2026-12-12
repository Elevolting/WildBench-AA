import { memo } from "react";
import { ImagePlus, RotateCcw } from "lucide-react";
import { getCustomProvider, useCustomProviders } from "../custom-logos";
import { rankingProviderBrand } from "../_leaderboards/ranking-artwork";
import type { OverviewEditor } from "./use-overview-editor";
import styles from "../builder.module.css";

type ChipProps = Pick<OverviewEditor, "setColors" | "logoWrites" | "artwork"> & {
  provider: string;
  color: string | undefined;
};

const ProviderChip = memo(function ProviderChip({ provider, color, artwork, setColors, logoWrites }: ChipProps) {
  useCustomProviders();
  const brand = rankingProviderBrand(artwork, provider);
  const resolved = color ?? brand.color;
  const entry = getCustomProvider(provider);

  return (
    <div className={styles.colorChip}>
      <input
        type="color"
        aria-label={`${provider} 品牌色`}
        value={resolved}
        onChange={(event) => setColors((previous) => ({ ...previous, [provider]: event.target.value }))}
      />
      {brand.logo && (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img src={brand.logo} alt="" width={16} height={16} className={styles.logoPreview} />
      )}
      <span>{provider}</span>
      {brand.imported ? <small title="随 JSON 导入，仅在本作品中使用">作品素材</small> :
      <label className={styles.logoUploadBtn} title={`为 ${provider} 上传自定义 Logo`}>
        <ImagePlus size={12} />
        <span>{entry?.logo ? "更换" : "传 Logo"}</span>
        <input
          type="file"
          accept="image/png,image/svg+xml,image/jpeg,image/webp"
          aria-label={`上传 ${provider} Logo`} disabled={logoWrites.pending}
          onChange={event => logoWrites.upload(provider, entry, event.currentTarget)}
          hidden
        />
      </label>}
      {!brand.imported && entry?.logo && (
        <button
          type="button"
          className={styles.logoResetBtn}
          disabled={logoWrites.pending} onClick={() => logoWrites.remove(provider, entry)}
          title="恢复默认 Logo"
          aria-label={`移除 ${provider} 自定义 Logo`}
        >
          ×
        </button>
      )}
    </div>
  );
});

export function OverviewProviderSwatches({ editor }: { editor: OverviewEditor }) {
  const { activeProviders, colors, setColors, logoWrites } = editor;
  if (!activeProviders.length) return null;
  return (
    <section className={styles.editorSection}>
      <h3>
        <span>自定义厂商配色与 Logo（点击色块改色，点击上传自定义 Logo）</span>
        {Object.keys(colors).length > 0 && (
          <button type="button" className={styles.chipBtn} onClick={() => setColors({})}>
            <RotateCcw size={13} /> 恢复默认厂商色
          </button>
        )}
      </h3>
      <div className={styles.colorSwatches}>
        {activeProviders.map(provider => <ProviderChip key={provider} provider={provider} color={colors[provider]} artwork={editor.artwork}
          setColors={setColors} logoWrites={logoWrites} />)}
      </div>
    </section>
  );
}
