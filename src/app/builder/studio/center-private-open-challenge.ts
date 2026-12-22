import { validId, type WorkSummary } from "../../../shared/work-library";
import { isCenterGalleryIntervalDenied,isCenterGalleryLinkedDenied,isCenterGalleryPairedDenied } from "./center-gallery-interval-open";
import { isCenterTimelineDenied } from "./center-timeline-open";
import { WorkConflict } from "./work-client";

export type CenterPrivateOpenChallenge = {
  kind: "interval-chart" | "linked-chart" | "paired-chart" | "timeline" | "linked" | "calibration" | "paired" | "quarter" | "raw-metric" | "benchmark-editions" | "personality";
  library: string;
  id: string;
  version: number;
};

export class CenterProtectedMatrixRequired extends WorkConflict {
  constructor(readonly mode:"linked"|"calibration"|"paired"|"quarter"|"raw-metric"|"benchmark-editions"|"personality"){
    super(mode==="linked"?"这是受保护档位连线。请明确选择「在 Studio 打开档位连线原值表」。":
      mode==="calibration"?"这是受保护校准观测。请明确选择「在 Studio 打开校准原始观测」。":
      mode==="paired"?"这是受保护配对原值。请明确选择「在 Studio 打开配对原值表」。":
      mode==="quarter"?"这是受保护季度原始观测。请明确选择「在 Studio 打开季度原始观测」。":
      mode==="raw-metric"?"这是受保护的原始指标表。请明确选择「在 Studio 打开原始指标表」。":
      mode==="benchmark-editions"?"这是受保护版本并排原值。请明确选择「在 Studio 打开版本并排原值」。":
      "这是受保护人格原值。请明确选择「在 Studio 打开人格原值」。");
  }
}
function privateMatrixDenial(issue:unknown):"linked"|"calibration"|"paired"|"quarter"|"raw-metric"|"benchmark-editions"|"personality"|undefined {
  if(issue instanceof CenterProtectedMatrixRequired)return issue.mode;
  if(issue instanceof Error&&issue.message==="请求未完成：PRIVATE_LINKED_WORK_REQUIRED")return "linked";
  if(issue instanceof Error&&issue.message==="请求未完成：PRIVATE_CALIBRATION_WORK_REQUIRED")return "calibration";
  if(issue instanceof Error&&issue.message==="请求未完成：PRIVATE_PAIRED_WORK_REQUIRED")return "paired";
  if(issue instanceof Error&&issue.message==="请求未完成：PRIVATE_QUARTER_WORK_REQUIRED")return "quarter";
  if(issue instanceof Error&&issue.message==="请求未完成：PRIVATE_RAW_METRIC_WORK_REQUIRED")return "raw-metric";
  if(issue instanceof Error&&issue.message==="请求未完成：PRIVATE_BENCHMARK_EDITION_WORK_REQUIRED")return "benchmark-editions";
  if(issue instanceof Error&&issue.message==="请求未完成：PRIVATE_PERSONALITY_WORK_REQUIRED")return "personality";
  return undefined;
}

/** Passive selection is never a challenge. Only an actual ordinary-read
 * refusal of the selected joined, active version enables its dedicated action. */
export function privateOpenChallenge(issue: unknown, target: WorkSummary, library: unknown): CenterPrivateOpenChallenge | undefined {
  if (!validId(library) || !validId(target.id) || target.trashed ||
      !Number.isSafeInteger(target.version) || target.version < 1) return undefined;
  const kind = target.kind === "chart" && isCenterGalleryIntervalDenied(issue) ? "interval-chart" :
    target.kind === "chart" && isCenterGalleryLinkedDenied(issue) ? "linked-chart" :
    target.kind === "chart" && isCenterGalleryPairedDenied(issue) ? "paired-chart" :
    target.kind === "matrix" && isCenterTimelineDenied(issue) ? "timeline" :
    target.kind === "matrix" ? privateMatrixDenial(issue) : undefined;
  return kind ? { kind, library, id: target.id, version: target.version } : undefined;
}
export function matchesPrivateOpenChallenge(challenge: CenterPrivateOpenChallenge | undefined, target: WorkSummary | undefined,
  library: string, trash: boolean, kind: CenterPrivateOpenChallenge["kind"]): boolean {
  return Boolean(challenge && target && !trash && !target.trashed && challenge.kind === kind &&
    challenge.library === library && challenge.id === target.id && challenge.version === target.version &&
    target.kind === ((kind === "interval-chart" || kind==="linked-chart"||kind==="paired-chart") ? "chart" : "matrix"));
}
