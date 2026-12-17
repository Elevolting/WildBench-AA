import { activeFigure, figureFields, reusableStyle, type FigureStyle } from "./figure-style";
import { rankingThemes as matrixThemes } from "./ranking-presentation";

export { matrixThemes };

export const matrixViews = [
  ["table", "论文对比大表"], ["bench-group", "按基准并列"], ["poster", "多表合一海报"],
  ["weighted-bar", "加权综合柱图"], ["weight-sensitivity", "双指标权重敏感性"], ["dumbbell", "哑铃区间图"], ["winrate", "两两胜率矩阵"],
  ["stacked", "能力构成堆叠"], ["raw-stack", "AA 原始堆叠"], ["group", "按模型分组"], ["radar", "归一化雷达图"],
  ["coverage", "评测覆盖图"], ["rank-distribution", "名次分布图"],
  ["slope", "排名变化图"], ["delta", "基线差异表"], ["waterfall", "贡献瀑布图"], ["overlay-gain", "双层增益柱图"],
] as const;

export interface MatrixPlotOptions {
  rawStackOrder?: "asc" | "desc" | "original";
  benchmarkScale?: "raw" | "normalized";
  benchmarkSort?: "model" | "desc";
  breakdownMode?: "contribution" | "share";
  overlaySort?: "upper" | "base" | "gain" | "original";
}

export interface MatrixPlotControls {
  options: MatrixPlotOptions;
  onOptionsChange: (patch: MatrixPlotOptions) => void;
}

export interface MatrixPresentation extends MatrixPlotOptions {
  figureStyle?: FigureStyle;
  viewMode: typeof matrixViews[number][0];
  theme: typeof matrixThemes[number]["id"];
  cellStyle: "academic" | "heatmap" | "bars";
  showAverage: boolean;
  footerMode: "export-hide" | "hidden" | "show";
  showSubtitle: boolean;
  showObservationMetadata?: true;
  sensitivity?: MatrixSensitivitySettings;
}

export interface MatrixSensitivitySettings {
  metricA: string;
  metricB: string;
  weightA: number;
}

export function defaultMatrixPresentation(viewMode: MatrixPresentation["viewMode"]): MatrixPresentation {
  return { viewMode, theme: "aa", cellStyle: "academic", showAverage: true, footerMode: "export-hide", showSubtitle: true };
}

export function replacementPresentation(current: MatrixPresentation, viewMode: MatrixPresentation["viewMode"]): MatrixPresentation {
  const { theme, cellStyle, showAverage, footerMode, showSubtitle, showObservationMetadata } = current;
  const global = activeFigure(current.figureStyle);
  return { viewMode, theme, cellStyle, showAverage, footerMode, showSubtitle,
    ...(showObservationMetadata && { showObservationMetadata }),
    ...(global ? { figureStyle: reusableStyle(global) } : {}) };
}

function readChoice<const T extends string>(value: unknown, choices: readonly T[], label: string): T {
  const selected = choices.find(choice => choice === value);
  if (!selected) throw new TypeError(`作品的${label}设置无效。`);
  return selected;
}

function readPlotOptions(value: object): MatrixPlotOptions {
  const options: MatrixPlotOptions = {};
  if ("rawStackOrder" in value) options.rawStackOrder = readChoice(value.rawStackOrder, ["asc", "desc", "original"], "原始堆叠排序");
  if ("benchmarkScale" in value) options.benchmarkScale = readChoice(value.benchmarkScale, ["raw", "normalized"], "并列图刻度");
  if ("benchmarkSort" in value) options.benchmarkSort = readChoice(value.benchmarkSort, ["model", "desc"], "并列图排序");
  if ("breakdownMode" in value) options.breakdownMode = readChoice(value.breakdownMode, ["contribution", "share"], "能力构成模式");
  if ("overlaySort" in value) options.overlaySort = readChoice(value.overlaySort, ["upper", "base", "gain", "original"], "增益图排序");
  return options;
}

export function readMatrixPresentation(value: unknown): MatrixPresentation {
  if (!value || typeof value !== "object") throw new TypeError("作品的视图设置须为对象。");
  const viewMode = "viewMode" in value && matrixViews.find(([id]) => id === value.viewMode)?.[0];
  const theme = "theme" in value && matrixThemes.find(({ id }) => id === value.theme)?.id;
  if (!viewMode || !theme) throw new TypeError("作品的图形或主题不受支持。");
  if (!("cellStyle" in value) || (value.cellStyle !== "academic" && value.cellStyle !== "heatmap" && value.cellStyle !== "bars") ||
      !("footerMode" in value) || (value.footerMode !== "export-hide" && value.footerMode !== "hidden" && value.footerMode !== "show") ||
      !("showAverage" in value) || typeof value.showAverage !== "boolean" ||
      !("showSubtitle" in value) || typeof value.showSubtitle !== "boolean") {
    throw new TypeError("作品的单元格、加权分、副标题或来源栏设置无效。");
  }
  const sensitivity = "sensitivity" in value && value.sensitivity !== undefined ? readSensitivity(value.sensitivity) : undefined;
  const showObservationMetadata = "showObservationMetadata" in value ? value.showObservationMetadata : undefined;
  if (showObservationMetadata !== undefined && showObservationMetadata !== true) {
    throw new TypeError("作品的观测元数据显示设置无效。");
  }
  return { viewMode, theme, cellStyle: value.cellStyle, footerMode: value.footerMode, showAverage: value.showAverage, showSubtitle: value.showSubtitle,
    ...(showObservationMetadata && { showObservationMetadata }),
    ...figureFields(value), ...readPlotOptions(value), ...(sensitivity ? { sensitivity } : {}) };
}

function readSensitivity(value: unknown): MatrixSensitivitySettings {
  if (!value || typeof value !== "object" ||
      !("metricA" in value) || typeof value.metricA !== "string" || !value.metricA.trim() || value.metricA.length > 60 ||
      !("metricB" in value) || typeof value.metricB !== "string" || !value.metricB.trim() || value.metricB.length > 60 ||
      value.metricA.trim() === value.metricB.trim() ||
      !("weightA" in value) || typeof value.weightA !== "number" || !Number.isInteger(value.weightA) || value.weightA < 0 || value.weightA > 100) {
    throw new TypeError("双指标权重敏感性需保存两个不同的指标名称，A 权重须为 0 到 100 的整数。");
  }
  return { metricA: value.metricA.trim(), metricB: value.metricB.trim(), weightA: value.weightA };
}
