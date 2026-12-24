import { frontierModels } from "./frontier-snapshot";
import { omniscienceModels, omniscienceSource, omniscienceUrl } from "./omniscience-snapshot";
import example from "../example.json";
import { taskReleaseMinutes } from "../aa-task-snapshot";
import { brandExamples } from "../brand-examples";
import { calibrationPoints, thresholdPoints, type CalibrationObservation } from "../../charts/aggregate-series";
import type { ChartMeasure, ChartSpec, MetricRow, PlotPoint } from "../../charts/chart-spec";

const site = "https://artificialanalysis.ai";
const frontierSource = "Artificial Analysis 模型榜、基准与能力指数 · 2026-11-29 至 30 日快照";
const arenaSource = `${site}/image/leaderboard/text-to-image`;
const trendsSource = `${site}/trends`;
const snapshot = "Artificial Analysis 公开数据节选 · 2026-11-29 快照";
const demo = "演示数据（模拟） · 模型身份仅用于图表模板展示";

function axis(label: string, format: ChartMeasure["format"], better: ChartMeasure["better"], scale: ChartMeasure["scale"]): ChartMeasure {
  return { label, format, better, scale, reversed: false };
}

function row(name: string, provider: string, group: string, values: MetricRow["values"]): MetricRow {
  return { name, provider, group, values };
}

function point(name: string, provider: string, series: string, x: number, y: number): PlotPoint {
  return { name, provider, series, x, y };
}

const score = axis("Intelligence Index", "number", "higher", "linear");
const cost = axis("每任务成本（USD，对数）", "usd", "lower", "log");
const time = axis("每任务耗时（分钟）", "number", "lower", "linear");
const date = axis("日期", "date", "higher", "linear");
const elo = axis("Elo", "number", "higher", "linear");

const scoreRows = example.models.map((model) => ({
  ...row(model.name, model.provider, "模型", [model.score, model.cost]),
  publicApi: model.publicApi,
}));

const costPoints = example.models.flatMap((model) => model.cost !== null && model.cost > 0
  ? [point(model.name, model.provider, model.provider, model.cost, model.score)]
  : [],
);

const releaseRows = [
  row("Claude Fable 5.2 (max)", "Anthropic", "Claude Fable 5.2", [65, 26.54, taskReleaseMinutes.get("Claude Fable 5.2 (max)" + "\n" + "Anthropic")!, 235.02, 1_000_000]),
  row("GPT-6.2 Astra (max)", "OpenAI", "GPT-6.2 Astra", [62, 4, taskReleaseMinutes.get("GPT-6.2 Astra (max)" + "\n" + "OpenAI")!, 188.56, 1_000_000]),
  row("Claude Fable 5.2 (high)", "Anthropic", "Claude Fable 5.2", [62, 9.08, taskReleaseMinutes.get("Claude Fable 5.2 (high)" + "\n" + "Anthropic")!, 26.62, 1_000_000]),
  row("GPT-6.2 Astra (high)", "OpenAI", "GPT-6.2 Astra", [60, 2.07, taskReleaseMinutes.get("GPT-6.2 Astra (high)" + "\n" + "OpenAI")!, 26.72, 1_000_000]),
  row("Claude Fable 5.2 (low)", "Anthropic", "Claude Fable 5.2", [54, 3.10, taskReleaseMinutes.get("Claude Fable 5.2 (low)" + "\n" + "Anthropic")!, 8.91, 1_000_000]),
  row("GPT-6.2 Astra (low)", "OpenAI", "GPT-6.2 Astra", [46, 0.66, taskReleaseMinutes.get("GPT-6.2 Astra (low)" + "\n" + "OpenAI")!, 2.98, 1_000_000]),
];

const benchmarkMeasures = ["AutomationBench-AA", "Terminal-Bench 4.1", "FrontierCode-AA 2.0", "HLE-Diamond"].map((label) => axis(label, "percent", "higher", "linear"));
const benchmarkRows = frontierModels.map(model => row(model.name, model.provider, model.provider, model.benchmarks));
const capabilityRows = frontierModels.map(model => row(model.name, model.provider, model.provider, model.capabilities));
const tokenMeasures = ["输入", "推理", "回答"].map(label => ({
  ...axis(label, "number", "lower", "linear"), unit: "token", componentOf: "评测总用量",
}));
const tokenRows = omniscienceModels.map(model => row(model.name, model.provider, "模型", model.tokens));

function timePoints(series: string, provider: string, values: number[]): PlotPoint[] {
  return values.map((value, index) => point(series, provider, series, Date.UTC(2026, 9, 1 + index * 6), value));
}

const thresholdHistory = {
  indexName: "Progress Index",
  thresholds: [260, 280, 300, 320, 340],
  observations: [
    { x: Date.UTC(2026, 9, 1), y: 4, progress: 267 },
    { x: Date.UTC(2026, 9, 7), y: 10, progress: 288 },
    { x: Date.UTC(2026, 9, 13), y: 3.1, progress: 273 },
    { x: Date.UTC(2026, 9, 19), y: 12, progress: 304 },
    { x: Date.UTC(2026, 9, 25), y: 18, progress: 325 },
    { x: Date.UTC(2026, 9, 31), y: 2.1, progress: 285 },
    { x: Date.UTC(2026, 10, 6), y: 4.8, progress: 312 },
    { x: Date.UTC(2026, 10, 12), y: 25, progress: 346 },
    { x: Date.UTC(2026, 10, 18), y: 0.9, progress: 272 },
    { x: Date.UTC(2026, 10, 24), y: 9, progress: 344 },
  ].map((item, index) => ({ ...item, ...brandExamples[index % brandExamples.length], series: "观测" })),
};

const calibrationObservations: CalibrationObservation[] = brandExamples.slice(0, 2).flatMap(({ name, provider }, model) =>
  [0.15, 0.35, 0.55, 0.75, 0.95].flatMap((confidence, bin) =>
    Array.from({ length: 40 }, (_, index) => ({
      name, provider, series: name, benchmark: index < 20 ? "基准一" : "基准二",
      confidence, correct: index % 20 < Math.min(20, Math.max(0, Math.round(confidence * 20) - (model === 0 ? bin + 1 : 0))),
    })),
  ),
);

export interface ChartExample {
  id: string;
  spec: ChartSpec;
}

export const chartExamples: ChartExample[] = [
  {
    id: "metrics",
    spec: {
      kind: "column", title: "模型指标排名", description: "切换智能、任务耗时、首答延迟、成本或上下文长度。按每个指标的优劣方向排序。",
      source: frontierSource, referenceUrl: example.sourceUrl,
      measures: [score, axis("每任务成本（USD）", "usd", "lower", "linear"), time, axis("首答延迟（秒）", "number", "lower", "linear"), axis("上下文长度（token）", "number", "higher", "linear")],
      rows: frontierModels.map(model => row(model.name, model.provider, model.provider, [model.score, model.cost, model.minutes, model.firstAnswerSeconds, model.contextTokens])),
    },
  },
  {
    id: "regions",
    spec: {
      kind: "category", title: "按国家比较领先模型", description: "各国使用同一分数尺度，点击国家图例可突出该国模型。",
      source: "Artificial Analysis 国家榜公开快照 · 2026-11-30", referenceUrl: `${site}/#intelligence-category-tabs`, measures: [score],
      rows: [
        "Claude Fable 5.2 (max)", "GPT-6.2 Astra (max)", "Gemini 4 Neon (xhigh)", "Gemini 4 Carbon (high)",
        "Claude Opus 5.5 (max)", "GPT-6.2 Sol (max)", "Claude Sonnet 5.5 (max)", "Gemini 4 Hydrogen (xhigh)",
        "GPT-6.1 Terra (max)", "Muse Wonder Full (max)", "Kimi K3.1 Pro", "Muse Wonder (max)", "Qwen4 Max",
        "Claude Haiku 5.5 (max)", "Muse Ember (max)", "Grok 4.7 (xhigh)", "Tencent Hy4",
        "DeepSeek V4.1 Flash 1017 (max)", "GLM-5.3 (max)", "Inkling 2 Small", "MiMo-V2.6-Pro",
        "Ling 3.1 Flash 1019", "GPT-6 Luna (max)", "Mistral Large 4 (high)", "Qwen3.8 27B (xhigh)",
        "K2 Horizon 375B A23B", "Beam 1.0", "Nemotron 3.5 Super VL",
      ].map((name) => {
        const item = name === "K2 Horizon 375B A23B"
          ? row(name, "Institute of Foundation Models", "阿联酋", [18])
          : scoreRows.find((candidate) => candidate.name === name);
        if (!item) throw new Error(`国家榜快照缺少模型：${name}`);
        return {
          ...item,
          group: ["Kimi", "Alibaba", "DeepSeek", "Z AI", "Tencent", "InclusionAI", "Xiaomi"].includes(item.provider)
            ? "中国" : item.provider === "Mistral" ? "法国" : item.group === "阿联酋" ? "阿联酋" : "美国",
          values: [item.values[0]],
        };
      }),
    },
  },
  {
    id: "benchmark-groups",
    spec: {
      kind: "group", title: "多项基准并列对照", description: "可按模型或测评榜单分组。点击图例可高亮一项基准或一个模型。",
      source: frontierSource, referenceUrl: example.sourceUrl, measures: benchmarkMeasures, rows: benchmarkRows,
    },
  },
  {
    id: "cost-stack",
    spec: {
      kind: "stack", title: "知识评测每题的估算成本",
      description: "按 AA-Omniscience v1.1 的 3,000 题均摊。输入按标准输入价，推理与回答按输出价估算，未计缓存折扣。柱色识别厂商，深浅区分费用组成。",
      source: omniscienceSource + " · 按公开用量和价格估算", referenceUrl: omniscienceUrl,
      measures: ["输入", "推理", "回答"].map(label => axis(label, "usd", "lower", "linear")),
      rows: omniscienceModels.map(model => row(model.name, model.provider, "模型",
        model.tokens.map((tokens, index) => tokens * (index === 0 ? model.inputPrice : model.outputPrice) / 1_000_000 / 3_000))),
    },
  },
  {
    id: "token-share",
    spec: {
      kind: "share", title: "知识评测的 token 构成", description: "每个模型的输入、推理和回答用量以总 token 数归一化。悬停可查看各项原始用量。",
      source: omniscienceSource, referenceUrl: omniscienceUrl,
      measures: tokenMeasures,
      rows: tokenRows,
    },
  },
  {
    id: "token-ternary",
    spec: {
      kind: "ternary", title: "知识评测 Token 三元构成",
      description: "比较各模型在同一次评测中的输入、推理和最终回答用量占比。",
      source: omniscienceSource, referenceUrl: omniscienceUrl + "#token-usage",
      measures: tokenMeasures, rows: tokenRows,
    },
  },
  {
    id: "capability",
    spec: {
      kind: "matrix", title: "各项能力的模型排名", description: "每列是一项能力，线连接同一模型的名次。可以切换到数值表查具体分数。",
      source: frontierSource, referenceUrl: `${site}/#capability-indexes`,
      measures: ["金融与会计", "战略与运营", "法律", "医疗", "工程", "经济"].map((label) => axis(label, "number", "higher", "linear")), rows: capabilityRows,
    },
  },
  {
    id: "benchmark-cards",
    spec: {
      kind: "multiples", title: "独立基准小多图", description: "每个基准单独成图，保留自己的单位和排列方向。",
      source: frontierSource, referenceUrl: `${site}/#evaluations`, measures: benchmarkMeasures, rows: benchmarkRows,
    },
  },
  {
    id: "personality",
    spec: {
      kind: "radar", title: "模型个性轮廓", description: "每条轴表示一个维度，使用同一量纲的百分位。点击模型名称可单独突出轮廓。",
      source: "Artificial Analysis · AA-PersonalityBench · 2026-11-30 快照", referenceUrl: `${site}/evaluations/aa-personalitybench#personality-indexes-chart`,
      measures: ["Expressiveness", "Organization", "Informativeness", "Transparency", "Warmth", "Conviction", "Imagination", "Slop"].map((label) => axis(label, "percent", "higher", "linear")),
      rows: frontierModels.map(model => row(model.name, model.provider, model.provider, model.personality)),
    },
  },
  {
    id: "cost-time",
    spec: {
      kind: "scatter", title: "任务成本与耗时", description: "二维关系散点可用于价格对速度、上下文对分数、模型尺寸对性能等任意成对指标。",
      source: frontierSource, referenceUrl: example.sourceUrl, x: cost, y: time,
      points: frontierModels.flatMap(model => model.cost !== null && model.cost > 0 ? [point(model.name, model.provider, model.provider, model.cost, model.minutes)] : []),
    },
  },
  {
    id: "cost-frontier",
    spec: {
      kind: "frontier", title: "智能与成本的帕累托前沿", description: "左上方是低成本高分区。前沿由不同成本档位上的非支配模型自动计算。",
      source: snapshot, referenceUrl: `${site}/#intelligence-index-vs-cost-per-task-chart`, x: cost, y: score, points: costPoints,
    },
  },
  {
    id: "release-variants",
    spec: {
      kind: "linked", title: "推理档位的成本轨迹", description: "实线连接同一发布的推理档位，点线标出全部配置的成本与分数前沿。",
      source: snapshot, referenceUrl: site + "/#intelligence-index-vs-cost-per-task-by-model-release-chart", x: cost, y: score,
      points: releaseRows.map((item) => point(item.name, item.provider, item.group, Number(item.values[1]), Number(item.values[0]))),
    },
  },
  {
    id: "performance-history",
    spec: {
      kind: "line", title: "模型响应耗时随时间变化", description: "模拟耗时序列。每条线沿用模型厂商色，可用下方滑块缩小日期范围。",
      source: demo, referenceUrl: `${site}/image/models`, x: date, y: axis("生成耗时（秒）", "number", "lower", "linear"),
      points: [
        ...timePoints(brandExamples[0].name, brandExamples[0].provider, [16, 15.9, 16.4, 13.3, 10.8, 11.4, 9.9, 8.8, 9.2, 8.7]),
        ...timePoints(brandExamples[1].name, brandExamples[1].provider, [14, 12.9, 15.9, 15.2, 13, 11.6, 12.8, 13.1, 11.9, 10.8]),
        ...timePoints(brandExamples[2].name, brandExamples[2].provider, [19.5, 18.3, 17.5, 17.3, 16, 17.5, 15.2, 14.8, 14.2, 13.6]),
      ],
    },
  },
  {
    id: "threshold-history",
    spec: {
      kind: "step", title: "同等能力的最低成本如何变化", description: "五条线采用 AA Progress Index 门槛及对应颜色。成本和能力观测为模拟数据。",
      source: demo, referenceUrl: trendsSource + "#language-model-cost-per-intelligence-index-task-by-progress-index-threshold-over-time-chart", x: date, y: axis("最低每任务成本（USD，对数）", "usd", "lower", "log"),
      thresholdHistory, points: thresholdPoints(thresholdHistory.observations, thresholdHistory.thresholds, "lower", thresholdHistory.indexName),
    },
  },
  {
    id: "calibration",
    spec: {
      kind: "calibration", title: "置信度与实际正确率", description: "模拟回答数据。每个点为一个概率分箱。对角虚线代表完美校准，在线下的点表示置信度高于实际正确率。",
      source: demo, referenceUrl: `${site}/evaluations/artificial-analysis-decision-index#artificial-analysis-decision-index-calibration-chart`,
      x: axis("模型给出的置信度", "percent", "higher", "linear"), y: axis("实际正确率", "percent", "higher", "linear"),
      calibrationObservations, points: calibrationPoints(calibrationObservations),
    },
  },
  {
    id: "generation-variance",
    spec: {
      kind: "box", title: "模型响应耗时的分位分布", description: "模拟耗时样本。须线展示 P5 和 P95，箱体展示 P25 到 P75，箱内短线标注中位数。适用于生成时间、token 量和成本分布。",
      source: demo, referenceUrl: `${site}/image/models#api-generation-time-variance-chart`, measure: axis("生成耗时（秒）", "number", "lower", "linear"),
      whiskerPercentiles: [5, 95],
      rows: [
        { name: brandExamples[0].name, provider: brandExamples[0].provider, low: 18, q1: 25, median: 31, q3: 36, high: 52 },
        { name: brandExamples[1].name, provider: brandExamples[1].provider, low: 22, q1: 29, median: 38, q3: 49, high: 57 },
        { name: brandExamples[2].name, provider: brandExamples[2].provider, low: 12, q1: 20, median: 24, q3: 31, high: 43 },
        { name: brandExamples[3].name, provider: brandExamples[3].provider, low: 24, q1: 40, median: 42, q3: 51, high: 65 },
        { name: brandExamples[4].name, provider: brandExamples[4].provider, low: 11, q1: 24, median: 33, q3: 47, high: 61 },
      ],
    },
  },
  {
    id: "arena-interval",
    spec: {
      kind: "interval", title: "Arena Elo 排名与置信区间", description: "条形末端是 Elo 估计值，须线表示 95% 区间。横轴按当前数据范围缩放，右列显示名次范围和样本量。",
      source: snapshot, referenceUrl: arenaSource, measure: elo,
      rows: [
        { name: "GPT Image 2.6 Sunburst (max)", provider: "OpenAI", value: 1266, low: 1252, high: 1280, samples: 5622, rankRange: "1" },
        { name: "GPT Image 2.5 Sunburst (max)", provider: "OpenAI", value: 1230, low: 1220, high: 1240, samples: 13965, rankRange: "2–4" },
        { name: "GPT Image 2.6 Flare (max)", provider: "OpenAI", value: 1227, low: 1215, high: 1239, samples: 7495, rankRange: "2–4" },
        { name: "MAI-Image-2.7", provider: "Microsoft AI", value: 1216, low: 1202, high: 1230, samples: 5275, rankRange: "3–5" },
        { name: "GPT Image 2.5 Flare (max)", provider: "OpenAI", value: 1212, low: 1202, high: 1222, samples: 13331, rankRange: "4–5" },
        { name: "GPT Image 2 (high)", provider: "OpenAI", value: 1197, low: 1186, high: 1208, samples: 13771, rankRange: "6" },
        { name: "Kling Image 4.0", provider: "KlingAI", value: 1181, low: 1169, high: 1193, samples: 5833, rankRange: "7–9" },
        { name: "Nano Banana 2.1", provider: "Google", value: 1174, low: 1163, high: 1185, samples: 7090, rankRange: "7–10" },
      ],
    },
  },
];
