import { useStylePreview } from "../../chart-library/chart-preview";
import { figureSurface } from "../../figure-paint";
import { selectWaterfallRow, type MatrixRowPair } from "../../../../shared/matrix-chart-selections";
import { MatrixImageNotice } from "./matrix-image-notice";
import type { MatrixAppearance } from "../../matrix-store";
import { MatrixDeltaBaselineView } from "../../studio-matrix-extra-views";
import type { MatrixVisuals } from "./studio-matrix-visuals";
import { MatrixWaterfallDeltaView } from "../../studio-publishing-views";
import styles from "../../builder.module.css";

export function MatrixRowComparison({ visuals, updateAppearance }: {
  visuals: MatrixVisuals;
  updateAppearance: (patch: Partial<MatrixAppearance>) => Promise<boolean>;
}) {
  const sample = useStylePreview();
  const { draft, presentation, publication, visibleIndexByRow, rowLabels, previewLabels, comparisonProps } = visuals;
  const { visibleIndices, effectiveWeights } = publication;
  const { baselineIndex, waterfallPair } = draft.appearance;
  const tokens = figureSurface(comparisonProps.dark, comparisonProps.figureStyle);

  // Persist source indices. Only the chart receives indices into the filtered rows.
  function picker(id: string, label: string, source: number | null, select: (index: number) => void) {
    const index = source === null ? undefined : visibleIndexByRow.get(source);
    return <label>{label} <select id={id} value={index ?? ""} className={styles.boardSelect}
      style={{ background: tokens.surface, color: tokens.ink, border: `1px solid ${tokens.border}`, borderRadius: 6, fontSize: 12 }}
      onChange={event => select(visibleIndices[Number(event.target.value)])}>
      {index === undefined && <option value="" disabled>{source === null ? "已移除，请重选" : `${rowLabels[source]}（已隐藏）`}</option>}
      {previewLabels.map((name, row) => <option key={row} value={row}>{name}</option>)}
    </select></label>;
  }

  if (presentation.viewMode === "delta") {
    const source = baselineIndex === undefined ? visibleIndices[0] : baselineIndex;
    const index = source === null ? undefined : visibleIndexByRow.get(source);
    return <>
      {!sample && <div data-export-exclude="true" style={{ marginBottom: 14 }}>
        {picker("studio-matrix-baseline", "Baseline / 对照模型", source, row => void updateAppearance({ baselineIndex: row }))}
      </div>}
      {index === undefined ? <MatrixImageNotice>请重新显示或选择对照模型。</MatrixImageNotice>
        : <MatrixDeltaBaselineView {...comparisonProps} baselineIndex={index} rowLabels={previewLabels} />}
    </>;
  }

  if (visibleIndices.length < 2) return <MatrixImageNotice className={styles.empty}>
    {visuals.hiddenCount ? "请重新显示模型，至少需要两个可见对象才能比较逐项贡献。" : "请添加至少两个模型以比较逐项贡献。"}
  </MatrixImageNotice>;
  const pair: MatrixRowPair = waterfallPair ?? [visibleIndices[0], visibleIndices[1]];
  const [a, b] = pair.map(index => index === null ? undefined : visibleIndexByRow.get(index));
  return <>
    {!sample && <div data-export-exclude="true" style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
      {([0, 1] as const).map(role => <span key={role}>
        {picker(role === 0 ? "studio-waterfall-a" : "studio-waterfall-b", role === 0 ? "基准模型 A" : "对比模型 B",
          pair[role], row => void updateAppearance({ waterfallPair: selectWaterfallRow(pair, role, row) }))}
      </span>)}
    </div>}
    {a === undefined || b === undefined ? <MatrixImageNotice>请重新显示或选择要比较的两个模型。</MatrixImageNotice>
      : <MatrixWaterfallDeltaView {...comparisonProps} weights={effectiveWeights} a={a} b={b} rowLabels={previewLabels} />}
  </>;
}
