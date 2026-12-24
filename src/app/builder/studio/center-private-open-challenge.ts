import { validId, type WorkSummary } from "../../../shared/work-library";
import {
  isCenterGalleryIntervalDenied, isCenterGalleryLinkedDenied, isCenterGalleryPairedDenied,
  verifyCenterGalleryInterval, verifyCenterGalleryLinked, verifyCenterGalleryPaired,
} from "./center-gallery-interval-open";
import {
  verifyCenterLinked, verifyCenterCalibration, verifyCenterPaired, verifyCenterQuarter, verifyCenterRawMetric,
  verifyCenterBenchmarkEdition, verifyCenterPersonality, type PrivateMatrixOpenMode,
} from "./center-studio-private-open";
import { CenterTimelineRequired, isCenterTimelineDenied, verifyCenterTimeline } from "./center-timeline-open";
import { WorkConflict } from "./work-client";
import { privateMatrixSelectionMode, StudioPrivateMatrixSelection } from "./_matrix/studio-interval-work";

const matrixActions = {
  "personality": { id: "center-open-studio-personality", label: "在 Studio 打开人格原值", subject: "人格原值",
    verify: verifyCenterPersonality },
  "benchmark-editions": { id: "center-open-studio-benchmark-editions", label: "在 Studio 打开版本并排原值", subject: "版本并排原值",
    verify: verifyCenterBenchmarkEdition },
  "raw-metric": { id: "center-open-studio-raw-metric", label: "在 Studio 打开原始指标表", subject: "的原始指标表",
    verify: verifyCenterRawMetric },
  "quarter": { id: "center-open-studio-quarter", label: "在 Studio 打开季度原始观测", subject: "季度原始观测",
    verify: verifyCenterQuarter },
  "paired": { id: "center-open-studio-paired", label: "在 Studio 打开配对原值表", subject: "配对原值",
    verify: verifyCenterPaired },
  "calibration": { id: "center-open-studio-calibration", label: "在 Studio 打开校准原始观测", subject: "校准观测",
    verify: verifyCenterCalibration },
  "linked": { id: "center-open-studio-linked", label: "在 Studio 打开档位连线原值表", subject: "档位连线",
    verify: verifyCenterLinked },
} as const;

export const centerPrivateActions = {
  "interval-chart": { id: "center-open-protected-interval", label: "在图表库打开受保护区间图",
    verify: verifyCenterGalleryInterval },
  "paired-chart": { id: "center-open-protected-paired", label: "在图表库打开受保护配对图",
    verify: verifyCenterGalleryPaired },
  "linked-chart": { id: "center-open-protected-linked", label: "在图表库打开受保护档位连线",
    verify: verifyCenterGalleryLinked },
  "timeline": { id: "center-open-studio-timeline", label: "在 Studio 打开时序原值表",
    verify: verifyCenterTimeline },
  ...matrixActions,
} as const;

export type CenterPrivateOpenChallenge = {
  kind: keyof typeof centerPrivateActions;
  library: string;
  id: string;
  version: number;
};

export class CenterProtectedMatrixRequired extends WorkConflict {
  constructor(readonly mode: PrivateMatrixOpenMode) {
    const action = matrixActions[mode];
    super(`这是受保护${action.subject}。请明确选择「${action.label}」。`);
  }
}

export function matrixOpenRequirement(challenge: CenterPrivateOpenChallenge) {
  const { kind } = challenge;
  if (kind === "timeline") return new CenterTimelineRequired();
  if (kind === "interval-chart" || kind === "linked-chart" || kind === "paired-chart") return undefined;
  return new CenterProtectedMatrixRequired(kind);
}

function privateMatrixDenial(issue: unknown, id: string) {
  if (issue instanceof CenterProtectedMatrixRequired) return issue.mode;
  if (isCenterTimelineDenied(issue)) return "timeline";
  const prefix = "请求未完成：";
  if (issue instanceof StudioPrivateMatrixSelection && issue.id !== id) return undefined;
  const code = issue instanceof StudioPrivateMatrixSelection ? issue.code :
    issue instanceof Error && issue.message.startsWith(prefix) ? issue.message.slice(prefix.length) : undefined;
  const mode = code ? privateMatrixSelectionMode(code) : undefined;
  return mode === "interval" ? undefined : mode;
}

/** Passive selection is never a challenge. Only an actual ordinary-read
 * refusal of the selected joined, active version enables its dedicated action. */
export function privateOpenChallenge(issue: unknown, target: WorkSummary, library: unknown): CenterPrivateOpenChallenge | undefined {
  if (!validId(library) || !validId(target.id) || target.trashed ||
      !Number.isSafeInteger(target.version) || target.version < 1) return undefined;
  const kind = target.kind === "chart" && isCenterGalleryIntervalDenied(issue) ? "interval-chart" :
    target.kind === "chart" && isCenterGalleryLinkedDenied(issue) ? "linked-chart" :
    target.kind === "chart" && isCenterGalleryPairedDenied(issue) ? "paired-chart" :
    target.kind === "matrix" ? privateMatrixDenial(issue, target.id) : undefined;
  return kind ? { kind, library, id: target.id, version: target.version } : undefined;
}
export function matchesPrivateOpenChallenge(challenge: CenterPrivateOpenChallenge | undefined, target: WorkSummary | undefined,
  library: string, trash: boolean, kind: CenterPrivateOpenChallenge["kind"]): boolean {
  return Boolean(challenge && target && !trash && !target.trashed && challenge.kind === kind &&
    challenge.library === library && challenge.id === target.id && challenge.version === target.version &&
    target.kind === ((kind === "interval-chart" || kind==="linked-chart"||kind==="paired-chart") ? "chart" : "matrix"));
}
