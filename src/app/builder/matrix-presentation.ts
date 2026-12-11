export const matrixViews = [
  ["table", "论文对比大表"], ["bench-group", "按基准并列"], ["poster", "多表合一海报"],
  ["weighted-bar", "加权综合柱图"], ["weight-sensitivity", "双指标权重敏感性"], ["dumbbell", "哑铃区间图"], ["winrate", "两两胜率矩阵"],
  ["stacked", "能力构成堆叠"], ["raw-stack", "AA 原始堆叠"], ["group", "按模型分组"], ["radar", "归一化雷达图"],
  ["coverage", "评测覆盖图"], ["rank-distribution", "名次分布图"],
  ["slope", "排名变化图"], ["delta", "基线差异表"], ["waterfall", "贡献瀑布图"], ["overlay-gain", "双层增益柱图"],
] as const;

export const matrixThemes = [
  { id: "aa", label: "AA 经典白", bg: "#ffffff" },
  { id: "dark", label: "极客暗黑", bg: "#0f172a" },
  { id: "warm", label: "暖纸编辑", bg: "#faf7f2" },
  { id: "academic", label: "学术极简", bg: "#ffffff" },
] as const;

export interface MatrixPresentation {
  viewMode: typeof matrixViews[number][0];
  theme: typeof matrixThemes[number]["id"];
  cellStyle: "academic" | "heatmap" | "bars";
  showAverage: boolean;
  footerMode: "export-hide" | "hidden" | "show";
  showSubtitle: boolean;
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
  return { viewMode, theme, cellStyle: value.cellStyle, footerMode: value.footerMode, showAverage: value.showAverage, showSubtitle: value.showSubtitle,
    ...(sensitivity ? { sensitivity } : {}) };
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
