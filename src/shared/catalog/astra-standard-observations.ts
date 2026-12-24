import { splitModelLabel, standardAstraGeneration } from "./model-label";
import type { ModelPreset } from "./model-preset-entries";

type Generation = "6.2" | "6.3";
type FixedEffort = "low" | "medium" | "high" | "xhigh" | "max";
type Configuration = FixedEffort | "persistent";
interface Observation {
  readonly cardId: string;
  readonly referenceKey: string; // identifies the dated table entry, not a run or a card
  readonly configuration: Configuration;
  readonly kind: "fixed-effort" | "run-mode";
  readonly index: number | null;
  readonly usdPerTask: number | null;
  readonly minutesPerTask: number | null;
}

// All three columns come from the same standard-service provider table, checked on this UTC day.
// This is a dated publisher aggregate, not an individual run, a product-version pin or editable board data.
export const AA_ASTRA_OBSERVATION = {
  version: "v5.1", checkedOn: "2026-12-23", source: "https://artificialanalysis.ai/providers/openai",
  methodology: "https://artificialanalysis.ai/articles/artificial-analysis-intelligence-index-v5-1",
  metric: "Intelligence Index", measures: [
    { key: "index", label: "指数", unit: "分", better: "higher" },
    { key: "usdPerTask", label: "每任务成本", unit: "美元/任务", better: "lower" },
    { key: "minutesPerTask", label: "每任务耗时", unit: "分钟/任务", better: "lower" },
  ],
} as const;
const families = {
  "6.2": { cardId: "OpenAI:gpt-6.2-astra", modelId: "gpt-6.2-astra", apiReleasedOn: "2026-11-17" },
  "6.3": { cardId: "effort-family:openai/gpt 6.3 astra", modelId: "gpt-6.3-astra", apiReleasedOn: "2026-12-11" },
} as const;
export const ASTRA_RELEASE_NOTES = "https://help.openai.com/en/articles/9624314-model-release-notes";

function row(g: Generation, configuration: Configuration, index: number|null, usdPerTask: number|null, minutesPerTask: number|null): Observation {
  return { cardId: g === "6.2" ? `OpenAI:GPT-6.2 Astra (${configuration})` : `aa-20261216-gpt-6-3-astra-${configuration}`,
    referenceKey: `aa-standard:${AA_ASTRA_OBSERVATION.version}:${AA_ASTRA_OBSERVATION.checkedOn}:${families[g].modelId}:${configuration}`,
    configuration, kind: configuration === "persistent" ? "run-mode" : "fixed-effort", index, usdPerTask, minutesPerTask };
}
const fixed = ["max", "xhigh", "high", "medium", "low"] as const;
const rows: Record<Generation, readonly Observation[]> = {
  "6.2": fixed.map(effort => row("6.2", effort, null, null, null)),
  "6.3": [row("6.3","max",61,8.06,16.6), row("6.3","xhigh",59,3.37,7.7), row("6.3","high",58,2.39,5.2),
    row("6.3","medium",54,1.20,3.0), row("6.3","low",39,0.41,1.2), row("6.3","persistent",null,null,null)],
};

export function observationFamily(category: string, parent: ModelPreset): Generation | undefined {
  if (category !== "language" || parent.provider !== "OpenAI" || !parent.family) return;
  const gen = standardAstraGeneration(parent.name);
  return gen && families[gen].cardId === parent.id ? gen : undefined;
}

export function astraReferenceForCard(category: string, parent: ModelPreset, variantId: string) {
  const generation = observationFamily(category, parent);
  if (!generation) return;
  let observations = rows[generation];
  if (variantId) {
    const selected = parent.family?.variants.find(v => v.id === variantId && v.provider === "OpenAI");
    if (!selected) return;
    const label = splitModelLabel(selected.name);
    const hit = observations.find(r => r.cardId === selected.id && r.configuration === label.effort.toLowerCase());
    if (!hit || standardAstraGeneration(label.name) !== generation) return;
    observations = [hit];
  }
  return { generation, ...families[generation], observations };
}
export type AstraCardReference = NonNullable<ReturnType<typeof astraReferenceForCard>>;
/** Published table only, for a versioned read-only chart template. No author work or card is selected or written. */
export function astraStandardTable(generation: Generation): AstraCardReference {
  return {generation, ...families[generation], observations: rows[generation]};
}

