const effortLevels = ["minimal", "low", "medium", "high", "xhigh", "max"] as const;

export const PRIMARY_MODEL_EFFORT_OPTIONS = [
  ...effortLevels,
  "thinking", "non-thinking", "reasoning", "non-reasoning", "adaptive",
] as const;

export const MODEL_EFFORT_OPTIONS: readonly string[] = [
  ...effortLevels,
  "non-reasoning", "reasoning", "non-thinking", "thinking", "adaptive",
  ...["low", "medium", "high", "xhigh", "max"].map(level => `${level}, Default Fallback`),
];

const knownEfforts = new Set(MODEL_EFFORT_OPTIONS.map(option => option.toLowerCase()));
// Exact family and configurations from the 2026-12-16 AA standard-service selection.
const astra63 = "gpt-6.3 astra";
const astra63Efforts = ["low", "medium", "high", "xhigh", "max", "persistent"] as const;

export function isAstra63Family(name: string): boolean {
  return name.trim().toLowerCase().replace(/\s+/g, " ") === astra63;
}

export function modelReasoningOptions(name: string): readonly string[] {
  return isAstra63Family(name) ? astra63Efforts : effortLevels;
}

const customSeparator = " · 档位：";
export { MODEL_LABEL_MAX_LENGTH } from "../../shared/ranking";

export function isPresetModelEffort(effort: string, name = ""): boolean {
  const key = effort.trim().toLowerCase().replace(/\s*[,，]\s*/g, ", ");
  return knownEfforts.has(key) || (key === "persistent" && isAstra63Family(name));
}

/** Read an explicit trailing effort while retaining release and edition names verbatim. */
export function splitModelLabel(name: string): { name: string; effort: string } {
  const separator = name.indexOf(customSeparator);
  if (separator > 0) {
    const base = name.slice(0, separator).trimEnd();
    const effort = name.slice(separator + customSeparator.length).trim();
    if (base && effort) return { name: base, effort };
  }
  const match = /(?:\(([^()（）]+)\)|（([^()（）]+)）)\s*$/u.exec(name);
  if (!match) return { name, effort: "" };
  const effort = (match[1] ?? match[2]).trim();
  const base = name.slice(0, match.index).trimEnd();
  if (!base.trim() || !isPresetModelEffort(effort, base)) return { name, effort: "" };
  return { name: base, effort };
}

/** Serialize the two controls to the full model name used by saved boards and exports. */
export function formatModelLabel(name: string, effort: string, original?: string): string {
  const value = effort.trim();
  if (original !== undefined) {
    const saved = splitModelLabel(original);
    // A UI round trip is not a migration. In particular do not respell an
    // explicit legacy/custom separator when the user re-selects the same tier.
    const sameEffort = saved.effort === value || (isAstra63Family(saved.name) &&
      saved.effort.toLowerCase() === "persistent" && value.toLowerCase() === "persistent");
    if (saved.name === name.trim() && sameEffort) return original;
  }
  if (!name.trim() || !value) return name;
  return name.trimEnd() + (isPresetModelEffort(value, name) ? ` (${value})` : customSeparator + value);
}

export function collectCustomEfforts(models: readonly { name: string }[]): string[] {
  const labels = models.map(model => splitModelLabel(model.name));
  return [...new Set(labels.filter(({ name, effort }) => effort && !isPresetModelEffort(effort, name)).map(({ effort }) => effort))];
}
