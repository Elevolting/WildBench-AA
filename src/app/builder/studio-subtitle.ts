import type { RankingDataset, StudioSubtitlePreset } from "./model-ranking";

export const STUDIO_SUBTITLE_LABELS: Record<StudioSubtitlePreset, string> = {
  auto: "随图表默认",
  metric: "核心指标",
  "count-zh": "中文数量 · 共 N 项",
  "count-en": "英文数量 · N entries",
  source: "数据来源",
  highlight: "高亮摘要",
  custom: "自定义文本",
  hidden: "留空",
};

export function formatStudioSubtitle(
  dataset: Pick<RankingDataset, "metric" | "studioSubtitle" | "source">,
  count: number,
  defaults: [string, string, string?],
  highlightSummary: string,
): string {
  const { primary, secondary } = dataset.studioSubtitle ?? {};
  const automaticHighlight = [primary, secondary].every(
    (part) => !part || part.preset === "auto" || part.preset === "hidden",
  );
  const presetText: Record<StudioSubtitlePreset, string> = {
    auto: "",
    metric: dataset.metric,
    "count-zh": `共 ${count} 项`,
    "count-en": `${count} ${count === 1 ? "entry" : "entries"}`,
    source: dataset.source,
    highlight: highlightSummary,
    custom: "",
    hidden: "",
  };
  const parts = [primary, secondary].map((part, index) => {
    if (!part || part.preset === "auto") return defaults[index];
    if (part.preset === "custom") return (part.text ?? "").trim().replaceAll("{n}", String(count));
    return presetText[part.preset];
  });
  if (automaticHighlight && parts.some(Boolean) && defaults[2]) parts.push(defaults[2]);
  return parts.filter(Boolean).join(" · ");
}
