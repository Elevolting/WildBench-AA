import { appearanceForSpec, supportsVisibleRegisteredUnits, type ChartAppearance, type ChartDocument } from "../../../shared/charts/chart-document";
import type { ChartSpec } from "../../../shared/charts/chart-spec";

function chartMeasurementUnits(spec: ChartSpec): (string | undefined)[] {
  if (spec.kind === "band-line") return [spec.x.unit, spec.measure.unit];
  if (spec.kind === "area-bubble") return [spec.x.unit, spec.y.unit, spec.measure.unit];
  return "points" in spec ? [spec.x.unit, spec.y.unit] :
    "measures" in spec ? spec.measures.map(axis => axis.unit) : [spec.measure.unit];
}

/** Describe precisely what the author is about to apply. An explicit blank appearance is
 * the seed for an independent work (plain default or portable personal template).
 * Never issue an ID, confirm, mutate observations, or persist from this planner. */
export function planGalleryVisualEdit(source: ChartDocument, next: ChartSpec, blankAppearance?: ChartAppearance): {
  appearance: ChartAppearance; confirmation: string | null;
} {
  const before = chartMeasurementUnits(source.spec), after = chartMeasurementUnits(next);
  const unitChanged = before.length === after.length && before.some((unit, i) => unit !== after[i]);
  const appearance = blankAppearance ?? appearanceForSpec(source.appearance, next, source.spec);
  const changes: string[] = [];
  if (!blankAppearance) {
    const old = source.appearance;
    const resetX = (old.xDisplay && !appearance.xDisplay) ||
      (old.xTickDecimals !== undefined && appearance.xTickDecimals === undefined);
    const resetY = (old.yDisplay && !appearance.yDisplay) ||
      (old.yTickDecimals !== undefined && appearance.yTickDecimals === undefined);
    if (unitChanged) changes.push("正在更改登记单位。此操作不会自动换算数值；请核对表中的原值是否已对应新单位。");
    if (resetX || resetY) changes.push(`会恢复自动${resetX && resetY ? "横纵轴" : resetX ? "横轴" : "纵轴"}显示。`);
    if (old.annotations?.length && !appearance.annotations?.length) changes.push("会移除与旧坐标绑定的标注。");
  }

  const previousComponents = "measures" in source.spec ? source.spec.measures.map(m => m.componentOf) : [];
  const compositionChanged = (next.kind === "stack" || next.kind === "share") &&
    next.measures.some((m, i) => m.componentOf !== previousComponents[i]);
  const showUnits = supportsVisibleRegisteredUnits(next) && (blankAppearance || unitChanged || compositionChanged);
  return {
    appearance: showUnits ? { ...appearance, showRegisteredAxisUnits: true } : appearance,
    confirmation: changes.length ? changes.join("\n\n") + "\n\n应用本次修改？" : null,
  };
}
