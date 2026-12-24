import { type StudioSubtitle, type StudioSubtitlePosition, STUDIO_SUBTITLE_PRESETS,
  STUDIO_SUBTITLE_TEXT_LIMIT } from "../../model-ranking";
import { STUDIO_SUBTITLE_LABELS } from "../../studio-subtitle";
import styles from "../../builder.module.css";
import fieldStyles from "../../editor-fields.module.css";
import type { StudioRankingEditor } from "./studio-ranking-editor";

export function RankingMetadata({ editor }: { editor: StudioRankingEditor }) {
  const { dataset, editText, flushText, patchDataset } = editor;
  function subtitlePatch(position: StudioSubtitlePosition, part: NonNullable<StudioSubtitle[StudioSubtitlePosition]>) {
    return { studioSubtitle: { ...editor.currentDataset().studioSubtitle, [position]: part } };
  }

  return <section className={fieldStyles.editorSection}>
    <label className={fieldStyles.field}>
      榜单标题
      <input id="studio-title-input" type="text" value={dataset.title} maxLength={100}
        onChange={event => editText({ title: event.currentTarget.value })} onBlur={flushText} />
    </label>
    <details className={fieldStyles.metadata} id="studio-metadata">
      <summary id="studio-metadata-toggle">指标、来源与图卡副标题</summary>
      <div className={fieldStyles.metaGrid}>
        <label className={fieldStyles.field}>
          核心指标名称
          <input id="studio-metric-input" type="text" value={dataset.metric} maxLength={50}
            onChange={event => editText({ metric: event.currentTarget.value })} onBlur={flushText} />
        </label>
        <label className={fieldStyles.field}>
          副轴名称与单位
          <input id="studio-cost-label-input" type="text" value={dataset.costLabel ?? ""} placeholder="如 Latency (ms) 或成本（USD）" maxLength={60}
            onChange={event => editText({ costLabel: event.currentTarget.value.trim() ? event.currentTarget.value : undefined })} onBlur={flushText} />
        </label>
        <label className={fieldStyles.field}>
          数据来源说明
          <input id="studio-source-input" type="text" value={dataset.source} maxLength={160}
            onChange={event => editText({ source: event.currentTarget.value })} onBlur={flushText} />
        </label>
      </div>
      <h3>
        <span>图卡副标题</span>
        <button
          type="button"
          id="studio-reset-subtitle"
          className={styles.chipBtn}
          disabled={dataset.studioSubtitle === undefined}
          onClick={() => patchDataset({ studioSubtitle: undefined })}
        >
          恢复默认
        </button>
      </h3>
      <div className={fieldStyles.metaGrid}>
        {(["primary", "secondary"] as const).map((position) => {
          const part = dataset.studioSubtitle?.[position];
          const label = position === "primary" ? "第一段" : "第二段";
          return (
            <div key={position}>
              <label className={fieldStyles.field}>
                {label}
                <select
                  id={`studio-subtitle-${position}-preset`}
                  value={part?.preset ?? "auto"}
                  onChange={(event) => {
                    const preset = STUDIO_SUBTITLE_PRESETS.find((option) => option === event.target.value);
                    if (preset) void patchDataset(subtitlePatch(position, { ...part, preset }));
                  }}
                >
                  {STUDIO_SUBTITLE_PRESETS.map((preset) => (
                    <option key={preset} value={preset}>{STUDIO_SUBTITLE_LABELS[preset]}</option>
                  ))}
                </select>
              </label>
              {part?.preset === "custom" && (
                <label className={fieldStyles.field}>
                  {label}自定义文案
                  <input
                    id={`studio-subtitle-${position}-text`}
                    type="text"
                    value={part.text ?? ""}
                    placeholder="可用 {n} 插入项数"
                    maxLength={STUDIO_SUBTITLE_TEXT_LIMIT}
                    onChange={event => editText(subtitlePatch(position, { ...part, text: event.currentTarget.value }))}
                    onBlur={flushText}
                  />
                </label>
              )}
            </div>
          );
        })}
      </div>
    </details>
  </section>;
}
