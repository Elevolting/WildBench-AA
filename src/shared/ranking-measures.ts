export const defaultTaskCostLabel = "每任务成本（USD）";

const currencyCodes = new Set(Intl.supportedValuesOf("currency"));

function currencyCode(value: string): string | null {
  if (/^(?:USD|US\$|\$|美元)$/i.test(value)) return "USD";
  if (value === "€") return "EUR";
  if (value === "£") return "GBP";
  if (value === "人民币") return "CNY";
  const code = value.toUpperCase();
  return currencyCodes.has(code) ? code : null;
}

/** Distinguish a caption such as "每任务成本" from a rate inside or outside parentheses. */
export function measureParts(label: string) {
  const name = label.trim().normalize("NFKC");
  const qualified = /^(.*?)\(([^()]+)\)$/.exec(name);
  const caption = qualified?.[1].trim();
  const unit = qualified?.[2].trim() ?? "";
  const explicit = unit || name;
  const rate = /^(.+?)(?:\/|\s+per\s+)(.+)$/i.exec(explicit);
  const numerator = (rate?.[1] ?? explicit).trim();
  const denominator = rate?.[2].trim();
  return { name, caption, unit, numerator, denominator };
}

function namedDenominator(caption: string): string {
  const base = caption.replace(/\s*(?:成本|单价|价格|费用|报价|耗时|用时|时长|时间|延迟)\s*$/, "").trim();
  if (/(?:每(?:个|项)?任务|单(?:个)?任务)(?:的)?(?:平均|参考|预估|实际)?$/.test(base) || base === "任务") return "任务";
  return /^每(?:个)?(.+)$/.exec(base)?.[1] ?? /\bper[\s-]+(.+)$/i.exec(base)?.[1] ?? "";
}

export function quoteMeasure(label: string): { currency: string; denominator: string } | null {
  const { numerator, denominator, caption } = measureParts(label);
  const currency = currencyCode(numerator);
  if (!currency) return null;
  return { currency, denominator: denominator ?? namedDenominator(caption ?? "") };
}

export type TaskUnit = "USD" | "min" | "s" | "ms" | "h";

/** Only explicit per-task quantities are comparable to the overview's USD/minute limits. */
export function taskUnit(label: string): TaskUnit | null {
  const { numerator, denominator, caption } = measureParts(label);
  if (!/^(?:任务|task)$/i.test(denominator ?? namedDenominator(caption ?? ""))) return null;
  if (currencyCode(numerator) === "USD") return "USD";
  if (/^(?:分钟|mins?|minutes?)$/i.test(numerator)) return "min";
  if (/^(?:秒|s|secs?|seconds?)$/i.test(numerator)) return "s";
  if (/^(?:毫秒|ms|milliseconds?)$/i.test(numerator)) return "ms";
  if (/^(?:小时|h|hrs?|hours?)$/i.test(numerator)) return "h";
  return null;
}

export function taskDurationMinutes(value: number | null, unit: Exclude<TaskUnit, "USD">): number | null {
  if (value === null || value < 0) return null;
  const minutes = unit === "h" ? value * 60 : unit === "s" ? value / 60 : unit === "ms" ? value / 60000 : value;
  return Number.isFinite(minutes) && (minutes !== 0 || value === 0) ? minutes : null;
}

export function secondaryMeasure(label: string | undefined): { kind: "currency" | "token" | "other"; unit: string } {
  const { name, unit, numerator } = measureParts(label ?? "");
  const currency = name ? currencyCode(numerator) : "USD";
  if (currency) return { kind: "currency", unit: currency };
  const tokenLabel = /\btokens?\b|词元/i.test(name) && !/价格|成本|费用|price|cost/i.test(name);
  if (/^(?:k\s*)?tokens?$|^千?词元$/i.test(unit) || tokenLabel && (!unit || /^k$/i.test(unit))) {
    return { kind: "token", unit: /^k|^千/i.test(unit) || /千词元/.test(name) ? "k Token" : "Token" };
  }
  return { kind: "other", unit };
}
