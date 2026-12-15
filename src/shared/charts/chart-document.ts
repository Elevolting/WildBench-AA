import { figureFields, type FigureStyle } from "../figure-style";
import { readDocumentJson } from "../document-json";
import { readChartSpec, type ChartSpec } from "./chart-spec";

export interface ChartAppearance {
  figureStyle?: FigureStyle;
  theme: "aa" | "dark" | "warm" | "academic";
  paletteMode: "provider" | "distinct";
  labelPosition: "auto" | "top" | "inside";
  metricLabel?: string;
  groupAxis?: "model" | "benchmark";
  groupColor?: "brand" | "benchmark";
}

export interface ChartDocument {
  spec: ChartSpec;
  appearance: ChartAppearance;
}

export const defaultChartAppearance: ChartAppearance = { theme: "aa", paletteMode: "provider", labelPosition: "auto" };

export function appearanceForSpec(appearance: ChartAppearance, spec: ChartSpec): ChartAppearance {
  const next = { ...appearance };
  if (spec.kind !== "column" || !spec.measures.some(item => item.label === next.metricLabel)) delete next.metricLabel;
  if (spec.kind !== "group") {
    delete next.groupAxis;
    delete next.groupColor;
  }
  return next;
}

function readAppearance(value: unknown, spec: ChartSpec): ChartAppearance {
  if (!value || typeof value !== "object" ||
      !("theme" in value) || (value.theme !== "aa" && value.theme !== "dark" && value.theme !== "warm" && value.theme !== "academic") ||
      !("paletteMode" in value) || (value.paletteMode !== "provider" && value.paletteMode !== "distinct") ||
      !("labelPosition" in value) || (value.labelPosition !== "auto" && value.labelPosition !== "top" && value.labelPosition !== "inside")) {
    throw new TypeError("图卡皮肤、模型配色或柱值位置无效。");
  }
  const appearance: ChartAppearance = { ...figureFields(value), theme: value.theme, paletteMode: value.paletteMode, labelPosition: value.labelPosition };
  if ("metricLabel" in value) {
    if (spec.kind !== "column" || typeof value.metricLabel !== "string" ||
        !spec.measures.some(item => item.label === value.metricLabel)) throw new TypeError("图卡选中的指标不在当前数据中。");
    appearance.metricLabel = value.metricLabel;
  }
  if ("groupAxis" in value) {
    if (spec.kind !== "group" || (value.groupAxis !== "model" && value.groupAxis !== "benchmark")) {
      throw new TypeError("分组柱图的横坐标设置无效。");
    }
    appearance.groupAxis = value.groupAxis;
  }
  if ("groupColor" in value) {
    if (spec.kind !== "group" || (value.groupColor !== "brand" && value.groupColor !== "benchmark")) {
      throw new TypeError("分组柱图的柱色设置无效。");
    }
    appearance.groupColor = value.groupColor;
  }
  return appearance;
}

export function readChartDocument(text: string): ChartDocument {
  const spec = readChartSpec(text);
  const data = readDocumentJson(text);
  const appearance = data && typeof data === "object" && "libraryAppearance" in data
    ? readAppearance(data.libraryAppearance, spec) : defaultChartAppearance;
  return { spec, appearance };
}

export function serializeChartDocument({ spec, appearance }: ChartDocument): string {
  const defaults = defaultChartAppearance;
  const plain = !appearance.figureStyle && appearance.theme === defaults.theme && appearance.paletteMode === defaults.paletteMode &&
    appearance.labelPosition === defaults.labelPosition && !appearance.metricLabel && !appearance.groupAxis && !appearance.groupColor;
  return JSON.stringify(plain ? spec : { ...spec, libraryAppearance: appearance }, null, 2);
}
