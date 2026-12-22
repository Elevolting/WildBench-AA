import { forwardRef, memo, type ComponentType } from "react";
import { XYView } from "../../chart-library/xy-view";
import type { projectCalibrationSnapshot } from "../../../../shared/charts/calibration-snapshot";
import { formatValue, type XYChartSpec } from "../../../../shared/charts/chart-spec";
import paint from "./studio-calibration-protected-panel.module.css";

type DerivedCalibration = ReturnType<typeof projectCalibrationSnapshot>;
type PlotProps = { spec: XYChartSpec; derivedCalibrationBins: boolean; registeredUnits: boolean };

/** Export captures this same derived card, not the paged editor or any private answer fields. */
export const StudioCalibrationFigure = memo(forwardRef<HTMLElement, {
  derived: DerivedCalibration;
  Plot?: ComponentType<PlotProps>;
}>(function StudioCalibrationFigure({ derived, Plot = XYView }, ref) {
  const { spec, answered, refused, hasDisplayBins } = derived;
  const onlyBin = spec.points.length === 1 ? spec.points[0] : null;
  return <article ref={ref} id="studio-calibration-preview" className={paint.figure} aria-label="已保存的校准派生图">
    <header className={paint.figureHead}>
      <h2>{spec.title}</h2>
      <p data-calibration-author="">{spec.description}</p>
      <p>来源：{spec.source}{spec.referenceUrl !== "#" && <> · {spec.referenceUrl}</>}</p>
      <p data-calibration-derived-method=""><strong>派生分箱：</strong>由本快照所选完整队列的当前观测重算，不是原始答题表，不计算综合分。</p>
      <p>置信度每 0.1 分箱。同一系列内每箱排除拒答，至少 20 个回答才出点；对各基准先分别求平均，再等权合成。</p>
      <p data-calibration-figure-count="">所选原观测 {answered + refused} 条 · 当前回答 {answered} 条 · 拒答 {refused} 条。
        {onlyBin ? " 本图唯一有效分箱的回答数见下方。"
          : hasDisplayBins ? " 各箱样本量只计箱内回答，可在悬停提示或普通派生 JSON 中查看，PNG 不逐点标注。"
          : " 未生成分箱，不显示箱内样本量。"}</p>
    </header>
    {onlyBin && <p data-calibration-bin="" data-x={onlyBin.x} data-y={onlyBin.y} data-samples={onlyBin.samples}>
      派生点：{onlyBin.name} · {onlyBin.provider} · 系列 {onlyBin.series} · 置信度 {formatValue(onlyBin.x, "percent")} ·
      正确率 {formatValue(onlyBin.y, "percent")} · 箱内 {onlyBin.samples} 个回答
    </p>}
    {hasDisplayBins ? <Plot spec={spec} derivedCalibrationBins registeredUnits /> :
      <p data-calibration-no-bins="" className={paint.noBins}>没有达到每箱至少 20 个回答的分箱。不补点，原始答题仍完整保留。</p>}
  </article>;
}));
