import { figureFields, type FigureStyle } from "./figure-style";
import { MODEL_LABEL_MAX_LENGTH, RANKING_MODEL_LIMIT } from "./ranking-limits";
import type { RankingDataset } from "./ranking";

export type WatermarkPosition = "left" | "center" | "right";
export interface GenerationArrow {
  enabled: boolean;
  from: string;
  to: string;
}

export const rankingThemes = [
  { id: "aa", label: "AA 经典白", bg: "#ffffff", accent: "#8842fd" },
  { id: "dark", label: "极客暗黑", bg: "#0f172a", accent: "#38bdf8" },
  { id: "warm", label: "暖纸编辑", bg: "#faf7f2", accent: "#b45309" },
  { id: "academic", label: "学术极简", bg: "#ffffff", accent: "#111111" },
] as const;
export const rankingLimits = [0, 5, 10, 15, 20] as const;

export interface RankingPair {
  left: string;
  right: string;
}

export const providerSortOptions = {
  bestScore: "最优值",
  avgScore: "平均值",
  modelCount: "上榜数量",
} as const;
export type ProviderSort = keyof typeof providerSortOptions;
export type TierMode = "spread" | "rank";

export interface RankingPresentation {
  figureStyle?: FigureStyle;
  gapAnchorId?: string;
  tierMode?: TierMode;
  providerSort?: ProviderSort;
  comparison?: RankingPair;
  multiSelection?: readonly string[];
  version: 1;
  theme: typeof rankingThemes[number]["id"];
  topN: typeof rankingLimits[number];
  previewWidth: "auto" | "960" | "780" | "520";
  orientation: "vertical" | "horizontal";
  paletteMode: "provider" | "distinct" | "protagonist" | "protagonist-brand";
  labelPosition: "auto" | "top" | "inside";
  barRadius: 0 | 4 | 8;
  showGrid: boolean;
  footerMode: "show" | "export-hide" | "hidden";
  showWatermark: boolean;
  showSubtitle: boolean;
  watermarkText: string;
  connectEfforts: boolean;
  xScaleMode: "log" | "linear";
  yBaselineMode: "auto" | "zero";
  labelPreference: "none" | "frontier" | "all" | null;
  referenceValue: number | null;
  referenceLabel: string;
  highlightIds: readonly string[];
}

export type PresentationEdit = Partial<Omit<RankingPresentation, "version">>;

export interface RankingOptions {
  studioPresentation?: RankingPresentation;
  watermarkPosition?: WatermarkPosition;
  generationArrow?: GenerationArrow;
}

export const defaultPresentation: Readonly<RankingPresentation> = {
  version: 1, theme: "aa", topN: 0, previewWidth: "auto", orientation: "vertical",
  paletteMode: "provider", labelPosition: "auto", barRadius: 4, showGrid: true, footerMode: "show",
  showWatermark: true, showSubtitle: true, watermarkText: "", connectEfforts: false,
  xScaleMode: "log", yBaselineMode: "auto", labelPreference: null, referenceValue: null,
  referenceLabel: "参考基线", highlightIds: [],
};

function choice<const T extends string | number | null>(value: unknown, allowed: readonly T[], label: string): T {
  const result = allowed.find(item => item === value);
  if (result === undefined) throw new TypeError(`单榜外观的「${label}」无效，请检查作品文件。`);
  return result;
}

function toggle(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") throw new TypeError(`单榜外观的「${label}」必须是开关值。`);
  return value;
}

function text(value: unknown, max: number, label: string): string {
  if (typeof value !== "string" || value.length > max) {
    throw new TypeError(`单榜外观的「${label}」应为不超过 ${max} 个字符的文字。`);
  }
  return value;
}

function readComparison(value: unknown): RankingPair {
  if (!value || typeof value !== "object" || !("left" in value) || !("right" in value)) {
    throw new TypeError("PK 设置须包含左右两项。");
  }
  const left = text(value.left, 80, "模型 A");
  const right = text(value.right, 80, "模型 B");
  if (left !== left.trim() || right !== right.trim() || left === right) throw new TypeError("PK 的两侧须选择不同的模型。");
  return { left, right };
}

export const multiSelectionLimits = { minimum: 2, maximum: 6 } as const;

function rowIds(value: unknown, minimum: number, maximum: number, label: string): string[] {
  if (!Array.isArray(value) || value.length < minimum || value.length > maximum ||
      value.some(id => typeof id !== "string" || !id || id !== id.trim() || id.length > 80) ||
      new Set(value).size !== value.length) {
    throw new TypeError(`单榜${label}必须包含 ${minimum} 到 ${maximum} 个不同的有效行 ID。`);
  }
  return [...value];
}

function readHighlights(record: object, dataset: RankingDataset): string[] {
  if ("highlightIds" in record) return rowIds(record.highlightIds, 0, RANKING_MODEL_LIMIT, "高亮名单");
  // Early project files applied one name to every matching configuration.
  if (!("highlightNames" in record) || !Array.isArray(record.highlightNames) || record.highlightNames.length > RANKING_MODEL_LIMIT ||
      record.highlightNames.some(name => typeof name !== "string" || !name.trim() || name.length > MODEL_LABEL_MAX_LENGTH)) {
    throw new TypeError(`单榜高亮名单含有无效的模型名称或超过 ${RANKING_MODEL_LIMIT} 项。`);
  }
  const names = new Set<string>(record.highlightNames);
  return dataset.models.flatMap(row => row.rowId && names.has(row.name) ? [row.rowId] : []);
}

export function readRankingPresentation(value: unknown, dataset: RankingDataset): RankingPresentation {
  if (!value || typeof value !== "object" || Array.isArray(value) || !("version" in value) || value.version !== 1) {
    throw new TypeError("不支持此单榜外观版本，请使用版本 1 的作品文件。");
  }
  const fields = value as Partial<Record<keyof RankingPresentation, unknown>>;
  const { referenceValue, multiSelection, gapAnchorId, tierMode, providerSort } = fields;
  if (gapAnchorId !== undefined && (typeof gapAnchorId !== "string" || !gapAnchorId || gapAnchorId !== gapAnchorId.trim() || gapAnchorId.length > 80)) {
    throw new TypeError("差距图的基准行 ID 无效，请检查作品文件。");
  }
  if (referenceValue !== null && (typeof referenceValue !== "number" || !Number.isFinite(referenceValue) || Math.abs(referenceValue) > 1e9)) {
    throw new RangeError("单榜参考线须为 −10 亿到 10 亿之间的数字，或留空。");
  }
  return {
    version: 1,
    ...figureFields(value),
    ...(gapAnchorId === undefined ? {} : { gapAnchorId }),
    ...(tierMode === undefined ? {} : { tierMode: choice(tierMode, ["spread", "rank"], "梯队划分") }),
    ...(providerSort === undefined ? {} : {
      providerSort: choice(providerSort, Object.keys(providerSortOptions) as ProviderSort[], "厂商汇总排序"),
    }),
    ...(fields.comparison === undefined ? {} : { comparison: readComparison(fields.comparison) }),
    theme: choice(fields.theme, rankingThemes.map(theme => theme.id), "主题"),
    topN: choice(fields.topN, rankingLimits, "显示数量"),
    previewWidth: choice(fields.previewWidth, ["auto", "960", "780", "520"], "画布宽度"),
    orientation: choice(fields.orientation, ["vertical", "horizontal"], "柱图方向"),
    paletteMode: choice(fields.paletteMode, ["provider", "distinct", "protagonist", "protagonist-brand"], "配色"),
    labelPosition: choice(fields.labelPosition, ["auto", "top", "inside"], "标签位置"),
    barRadius: choice(fields.barRadius, [0, 4, 8], "圆角"),
    showGrid: toggle(fields.showGrid, "网格"),
    footerMode: choice(fields.footerMode, ["show", "export-hide", "hidden"], "底部来源"),
    showWatermark: toggle(fields.showWatermark, "水印"),
    showSubtitle: toggle(fields.showSubtitle, "副标题"),
    watermarkText: text(fields.watermarkText, 40, "水印文字"),
    connectEfforts: toggle(fields.connectEfforts, "档位连线"),
    xScaleMode: choice(fields.xScaleMode, ["log", "linear"], "横轴"),
    yBaselineMode: choice(fields.yBaselineMode, ["auto", "zero"], "纵轴"),
    labelPreference: choice(fields.labelPreference, [null, "none", "frontier", "all"], "散点标签"),
    referenceValue, referenceLabel: text(fields.referenceLabel, 160, "参考线文字"),
    highlightIds: readHighlights(value, dataset),
    ...(multiSelection === undefined ? {} : {
      multiSelection: rowIds(multiSelection, multiSelectionLimits.minimum, multiSelectionLimits.maximum, "多模型对比"),
    }),
  };
}

export function availableGenerationArrow(arrow: GenerationArrow, dataset: RankingDataset): GenerationArrow {
  const ids = new Set(dataset.models.map(({ rowId }) => rowId));
  const from = ids.has(arrow.from) ? arrow.from : "";
  const to = arrow.to !== from && ids.has(arrow.to) ? arrow.to : "";
  return { ...arrow, from, to };
}

function readArrow(value: unknown, dataset: RankingDataset): GenerationArrow {
  if (!value || typeof value !== "object" ||
      !("enabled" in value) || typeof value.enabled !== "boolean" ||
      !("from" in value) || typeof value.from !== "string" ||
      !("to" in value) || typeof value.to !== "string") {
    throw new TypeError("代际箭头必须包含开关、旧版行 ID 和新版行 ID。");
  }
  return availableGenerationArrow({ enabled: value.enabled, from: value.from, to: value.to }, dataset);
}

export function readRankingOptions(record: object, dataset: RankingDataset): RankingOptions {
  const result: RankingOptions = {};
  if ("studioPresentation" in record && record.studioPresentation !== undefined) {
    result.studioPresentation = readRankingPresentation(record.studioPresentation, dataset);
  }
  if ("watermarkPosition" in record && record.watermarkPosition !== undefined) {
    result.watermarkPosition = choice(record.watermarkPosition, ["left", "center", "right"], "水印位置");
  }
  if ("generationArrow" in record && record.generationArrow !== undefined) {
    result.generationArrow = readArrow(record.generationArrow, dataset);
  }
  return result;
}
