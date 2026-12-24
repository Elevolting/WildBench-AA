import type { ModelIdentity, ModelPreset } from "./model-preset-entries";
import results from "./omnidoc-library-data.json";

const SOURCE_URL = "https://github.com/opendatalab/OmniDocBench/blob/3b9b0bb6c778fff2a28c9123e2616443f1888296/README.md#end-to-end-evaluation";
const TITLE = "OmniDocBench v1.6_full";
const METHOD_LABELS = new Map([
  ["specialized", "专用视觉语言模型"],
  ["general", "通用视觉语言模型"],
  ["omni", "全模态解析器"],
  ["pipeline", "文档解析流水线"],
]);
const METRIC_LABELS = [
  ["overall", "综合 ↑"],
  ["textEdit", "文本编辑距离 ↓"],
  ["formulaCdm", "公式 CDM ↑"],
  ["tableTeds", "表格 TEDS ↑"],
  ["tableTedsStructure", "表格 TEDS-S ↑"],
  ["readingOrderEdit", "阅读顺序编辑距离 ↓"],
] as const;

interface OmniDocResult extends ModelIdentity {
  method: string;
  parameters: string | null;
  publicationUrl: string;
  evaluationVersion: string | null;
  nameAliases?: readonly string[];
  providerAliases?: readonly string[];
  scores: Record<typeof METRIC_LABELS[number][0], string>;
}

interface OmniDocBenchmark {
  title: string;
  metrics: string;
  source: string;
  sourceUrl: string;
}

function identityKey(name: string, provider: string): string {
  const normalizedName = name.normalize("NFKC").toLowerCase().replace(/[\s._-]+/g, "");
  return `${provider.trim().toLowerCase()}:${normalizedName}`;
}

function resultCard(result: OmniDocResult): ModelPreset {
  const method = METHOD_LABELS.get(result.method);
  if (!method) throw new Error(`Unrecognized OmniDocBench method ${result.method} for ${result.name}`);

  return {
    id: `omnidoc:${result.name}`,
    name: result.name,
    provider: result.provider,
    keywords: [TITLE, "OCR 文档解析", result.provider, method, result.publicationUrl, ...(result.nameAliases ?? []), ...(result.providerAliases ?? [])].join(" "),
    details: {
      purpose: "整页文档解析",
      description: "端到端测试将页面解析成 Markdown。综合分取文本相似度（1 − 编辑距离）× 100、表格 TEDS 和公式 CDM 的平均，阅读顺序与 TEDS-S 单独报告。",
      sourceKind: "first-party",
      sourceUrl: result.publicationUrl,
      facts: [
        { label: "榜单方法类型", value: method },
        ...(result.parameters ? [{ label: "榜单标注参数量", value: result.parameters }] : []),
        ...(result.evaluationVersion ? [{ label: "榜单评测配置", value: result.evaluationVersion }] : []),
      ],
    },
  };
}

export const OMNIDOC_MODEL_CARDS: readonly ModelPreset[] = results.map(resultCard);

const resultByIdentity = new Map<string, OmniDocResult>(results.flatMap(result => {
  const providers = [result.provider, ...(result.providerAliases ?? [])];
  const names = [result.name, ...(result.nameAliases ?? [])];
  return providers.flatMap(provider => names.map(name => [identityKey(name, provider), result] as const));
}));

export function omniDocModelKey(model: ModelIdentity): string | undefined {
  const result = resultByIdentity.get(identityKey(model.name, model.provider));
  return result && identityKey(result.name, result.provider);
}

export function omniDocBenchmarks(model: ModelIdentity): readonly OmniDocBenchmark[] {
  const result = resultByIdentity.get(identityKey(model.name, model.provider));
  if (!result) return [];

  const metrics = METRIC_LABELS.map(([key, label]) => `${label} ${result.scores[key]}`).join(" · ");
  return [{
    title: TITLE,
    metrics,
    source: "OpenDataLab 官方整页文档解析榜 · 1,651 页",
    sourceUrl: SOURCE_URL,
  }];
}
