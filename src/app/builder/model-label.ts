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
const customSeparator = " · 档位：";
export { MODEL_LABEL_MAX_LENGTH } from "../../shared/ranking";

export function isPresetModelEffort(effort: string): boolean {
  return knownEfforts.has(effort.trim().toLowerCase().replace(/\s*[,，]\s*/g, ", "));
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
  if (!base.trim() || !isPresetModelEffort(effort)) return { name, effort: "" };
  return { name: base, effort };
}

/** Serialize the two controls to the full model name used by saved boards and exports. */
export function formatModelLabel(name: string, effort: string): string {
  const value = effort.trim();
  if (!name.trim() || !value) return name;
  return name.trimEnd() + (isPresetModelEffort(value) ? ` (${value})` : customSeparator + value);
}

export function collectCustomEfforts(models: readonly { name: string }[]): string[] {
  const efforts = models.map(model => splitModelLabel(model.name).effort);
  return [...new Set(efforts.filter(effort => effort && !isPresetModelEffort(effort)))];
}
