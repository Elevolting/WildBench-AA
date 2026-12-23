import { standardAstraGeneration } from "../../shared/astra-standard-identity";
export { standardAstraAliases, standardAstraGeneration } from "../../shared/astra-standard-identity";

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
export function isAstra63Family(name: string): boolean {
  return standardAstraGeneration(name) === "6.3";
}
const astraFixedEfforts = ["low", "medium", "high", "xhigh", "max"] as const;
const astra63Configurations = [...astraFixedEfforts, "persistent"] as const;
// Exact first-party 5.6 capability choices. The parser below intentionally still
// understands legacy/custom minimal or non-thinking spellings; this is only the
// list of documented choices for new author selection.
export const CLAUDE56_FIXED_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
const claude56Names = new Set(["claude opus 5.6","claude sonnet 5.6","claude-opus-5-6","claude-sonnet-5-6"]);
export function isClaude56Family(name:string):boolean {
  return claude56Names.has(name.trim().toLowerCase().replace(/\s+/g," "));
}
export const QWEN4_MAX_NATIVE_EFFORTS = ["low", "high", "xhigh"] as const;
export const STEP5_FIXED_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export function isQwen4MaxFamily(name:string):boolean {
  return /^(?:qwen4 max|qwen4-max)$/.test(name.trim().toLowerCase().replace(/\s+/g," "));
}
export function isStep5Family(name:string):boolean {
  return /^(?:step 5|step-5)$/.test(name.trim().toLowerCase().replace(/\s+/g," "));
}
const hydrogenEfforts = ["low", "medium", "high", "xhigh"] as const;
const heliumEfforts = ["minimal", "low", "medium", "high", "xhigh"] as const;
const deepseekCurrentEfforts = ["low", "high", "max"] as const;
/** Dated vendor guidance for an author's setting, never proof of the actual measured route. */
export function documentedGeminiDeepSeekGroup(name:string): {title:string;choices:readonly string[]} | undefined {
  const exact=name.trim().toLowerCase().replace(/\s+/g," ");
  if(exact==="gemini 4 hydrogen"||exact==="gemini-4-hydrogen") return {title:"厂商支持推理档位（默认 high，不预填）",choices:hydrogenEfforts};
  if(exact==="gemini helium"||exact==="gemini-helium") return {title:"厂商支持推理档位（默认 high，不预填）",choices:heliumEfforts};
  if(exact==="deepseek v4.1 flash 1214"||exact==="deepseek-v4.1-flash-1214")
    return {title:"deepseek-flash 现行服务档（2026-12-23 核验，默认 high，非固定1214路由）",choices:deepseekCurrentEfforts};
  if(exact==="deepseek-flash")
    return {title:"现行滚动服务档（2026-12-23 核验，默认 high，非固定版本）",choices:deepseekCurrentEfforts};
}

/** Exact documented choices; tool-specific modes are not model measurements. */
export function documentedOtherVendorGroup(name:string): {title:string;choices:readonly string[]} | undefined {
  const exact=name.trim().toLowerCase().replace(/\s+/g," ");
  if(exact==="minimax-m4"||exact==="minimax m4") return {title:"厂商原生推理档位（默认 max，不预填）",choices:astraFixedEfforts};
  if(exact==="glm-5.4"||exact==="glm 5.4") return {title:"ZCode 工具档位（非全部 API 协议；不预填）",choices:deepseekCurrentEfforts};
  if(exact==="muse ember 1.1"||exact==="muse-ember-1.1") return {title:"厂商支持推理档位（默认 max，不预填）",choices:effortLevels};
  if(exact==="muse wonder"||exact==="muse-wonder-1.0") return {title:"普通 Muse Wonder 厂商支持档位（默认 max，不代表 Full）",choices:effortLevels};
  if(exact==="muse wonder full") return {title:"Muse Code 订阅版（实际配置未核；不是普通 API max）",choices:[]};
  if(exact==="amazon ergo"||exact==="amazon ergo-1.0"||exact==="amazon.ergo-1.0")
    return {title:"厂商固定推理强度（接受参数不改变实际思考）",choices:[]};
}

export function modelReasoningOptions(name: string): readonly string[] {
  const generation = standardAstraGeneration(name);
  return generation === "6.3" ? astra63Configurations : generation === "6.2" ? astraFixedEfforts :
    isClaude56Family(name) ? CLAUDE56_FIXED_EFFORTS : isQwen4MaxFamily(name) ? QWEN4_MAX_NATIVE_EFFORTS : isStep5Family(name) ? STEP5_FIXED_EFFORTS : documentedGeminiDeepSeekGroup(name)?.choices ?? documentedOtherVendorGroup(name)?.choices ?? effortLevels;
}

/** Keep legacy stored labels; persistent is a separately observed mode, not a fixed reasoning-effort setting. */
export function astraConfigurationGroups(name: string): readonly {title:string; choices:readonly string[]}[] | undefined {
  const generation = standardAstraGeneration(name);
  if (!generation) return;
  const fixed = {title:"推理档位", choices:astraFixedEfforts};
  return generation === "6.3" ? [fixed, {title:"运行模式", choices:["persistent"]}] : [fixed];
}

export function documentedConfigurationGroups(name:string): readonly {title:string; choices:readonly string[]}[] | undefined {
  const astra=astraConfigurationGroups(name);
  if(astra) return astra;
  // These are documented author choices, not migrations of old spellings or interface aliases.
  if(isQwen4MaxFamily(name)) return [{title:"厂商原生推理档位（接口别名不自动换算）",choices:QWEN4_MAX_NATIVE_EFFORTS}];
  if(isStep5Family(name)) return [{title:"厂商支持推理档位",choices:STEP5_FIXED_EFFORTS}];
  if(isClaude56Family(name)) return [{title:"厂商支持推理档位",choices:CLAUDE56_FIXED_EFFORTS}];
  const dated=documentedGeminiDeepSeekGroup(name) ?? documentedOtherVendorGroup(name);
  if(dated) return [dated];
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
