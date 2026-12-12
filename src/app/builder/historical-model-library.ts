import type { ModelPreset } from "./model-preset-entries";
import historicalResults from "./historical-model-library-data.json";

const SNAPSHOT_URL = "https://huggingface.co/datasets/open-llm-leaderboard/contents/blob/9c09a7cae43334062a82cb164f2ef255013dafa2/data/train-00000-of-00001.parquet";
const BENCHMARK_TITLE = "Hugging Face Open LLM Leaderboard v2";
const SCORE_FORMAT = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });

const SCORE_LABELS = [
  ["average", "平均"],
  ["ifeval", "IFEval"],
  ["bbh", "BBH"],
  ["math", "MATH Lvl 5"],
  ["gpqa", "GPQA"],
  ["musr", "MuSR"],
  ["mmluPro", "MMLU-Pro"],
] as const;

interface HistoricalResult {
  repo: string;
  revision: string;
  precision: string;
  submitted: string;
  scores: Record<typeof SCORE_LABELS[number][0], number>;
}

interface HistoricalBenchmark {
  title: string;
  metrics: string;
  source: string;
  sourceUrl: string;
}

function historicalCard(result: HistoricalResult): ModelPreset {
  const separator = result.repo.indexOf("/");
  const provider = result.repo.slice(0, separator);
  const name = result.repo.slice(separator + 1);
  return {
    id: `historical-hf:${result.repo}`,
    name,
    provider,
    ...(result.submitted ? { timelineDate: { value: result.submitted, kind: "submission" } as const } : {}),
    keywords: `${result.repo} ${BENCHMARK_TITLE} IFEval BBH MATH GPQA MuSR MMLU-Pro`,
    details: {
      version: name,
      purpose: "语言模型历史基准评估",
      description: "展示同一份历史榜单快照中该仓库的评测记录。分数对应表中登记的模型版本与推理精度。",
      sourceKind: "reference",
      sourceUrl: `https://huggingface.co/${result.repo}/tree/${result.revision}`,
      facts: [
        { label: "Hugging Face 仓库", value: result.repo },
        ...(result.submitted ? [{ label: "榜单提交日期", value: result.submitted }] : []),
        { label: "评测精度", value: result.precision },
      ],
    },
  };
}

// The pinned 2025-03-20 snapshot contains 4,576 evaluations. Keep every result marked
// available on the Hub and unflagged, with an owner/model ID, a 40-digit hex model SHA,
// and seven finite scores in [0, 100]. Availability refers to the archived snapshot.
// Deduplicate the 2,885 qualifying evaluations by case-insensitive repository ID, keeping
// the latest submission, then preferring bfloat16 over float16 or 4bit within that date.
// Revision and evaluation name break remaining ties. All 2,824 repositories are included.
export const HISTORICAL_MODEL_CARDS: readonly ModelPreset[] = historicalResults.map(historicalCard);

const resultsByRepo = new Map(historicalResults.map(result => [result.repo.toLowerCase(), result]));

function historicalResult(model: ModelPreset): HistoricalResult | undefined {
  const repo = /^https:\/\/huggingface\.co\/([^/?#]+\/[^/?#]+)(?:\/|\?|#|$)/i.exec(model.details?.sourceUrl ?? "")?.[1];
  return repo ? resultsByRepo.get(repo.toLowerCase()) : undefined;
}

export function historicalAverage(model: ModelPreset): string | undefined {
  if (!model.id.startsWith("historical-hf:")) return undefined;
  const result = historicalResult(model);
  return result && SCORE_FORMAT.format(result.scores.average);
}

export function historicalBenchmarks(model: ModelPreset): readonly HistoricalBenchmark[] {
  const result = historicalResult(model);
  if (!result) return [];

  const scores = SCORE_LABELS.map(([key, label]) => `${label} ${SCORE_FORMAT.format(result.scores[key])}`);
  return [{
    title: BENCHMARK_TITLE,
    metrics: `榜单归一化分数（0–100） · ${scores.join(" · ")}`,
    source: `Hugging Face 评测快照 2025-03-20 · ${result.precision} · ${result.revision.slice(0, 8)}`,
    sourceUrl: SNAPSHOT_URL,
  }];
}
