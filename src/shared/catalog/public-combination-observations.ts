// Dated public aggregation references. They are not individual run bindings,
// editable measurements, endpoint declarations, or evidence about a single member.
import type { ModelPreset } from "./model-preset-entries";

interface CombinationObservation {
  id: string;
  name: string;
  provider: string;
  sourceUrl: string;
  checked: string;
  index: string;
  cost: string;
  duration: string;
  componentLabels: readonly string[];
  // Only an exact verified catalog card may receive a reverse association.
  componentIds: readonly string[];
  caveat: string;
}

const observations: readonly CombinationObservation[] = [
  {
    id: "aa-public-combination:20261223:codex-astra63-max",
    name: "Codex + GPT-6.3 Astra (Max)", provider: "OpenAI",
    sourceUrl: "https://artificialanalysis.ai/agents/coding-agents/codex",
    checked: "2026-12-23 UTC", index: "55", cost: "6.20 USD/任务", duration: "22.7 分钟/任务",
    componentLabels: ["Codex（Harness）", "GPT-6.3 Astra（Max）"],
    componentIds: ["OpenAI:Codex", "aa-20261216-gpt-6-3-astra-max"],
    caveat: "聚合成绩归属于所列组合；不能当作 Astra Max 单项成绩。未核单次 run、具体 CLI 构建与端点。",
  },
  {
    id: "aa-public-combination:20261223:claude-code-opus56-max-fallback",
    name: "Claude Code + Claude Opus 5.6 (Max, Default Fallback)", provider: "Anthropic",
    sourceUrl: "https://artificialanalysis.ai/agents/coding-agents/claude-code",
    checked: "2026-12-23 UTC", index: "60", cost: "10.92 USD/任务", duration: "1.1 小时/任务（原页舍入展示）",
    componentLabels: ["Claude Code（Harness）", "Claude Opus 5.6（Max，Default Fallback；未核具体后备模型）"],
    componentIds: ["Anthropic:Claude Code", "Anthropic:Claude Opus 5.6 (max)"],
    caveat: "原厂支持 Max；只关联评测方名义主模型配置，不核实实际回退模型。舍入的 1.1 小时不换成精确分钟；未核单次 run、具体 CLI 构建、端点，不关联其他 Opus 档位。",
  },
  {
    id: "aa-public-combination:20261223:devin-fusion-opus55-luna6",
    name: "Devin Fusion CLI + Claude Opus 5.5 Max + GPT-6 Luna High", provider: "Cognition",
    sourceUrl: "https://artificialanalysis.ai/agents/coding-agents/devin-fusion-cli",
    checked: "2026-12-23 UTC", index: "58（原页整数展示）", cost: "8.75 USD/任务", duration: "54.9 分钟/任务",
    componentLabels: ["Devin Fusion CLI（Harness）", "Claude Opus 5.5 Max", "GPT-6 Luna High"],
    componentIds: ["Cognition:Devin Fusion CLI", "Anthropic:Claude Opus 5.5 (max)"],
    caveat: "未找到对应 Luna High 的独立精确卡；不借 xhigh/max。原始角色、实际构建和端点未核，聚合不能绑定单次 run。",
  },
  {
    id: "aa-public-combination:20261223:antigravity-neon-xhigh",
    name: "Antigravity CLI + Gemini 4 Neon (Xhigh)", provider: "Google",
    sourceUrl: "https://artificialanalysis.ai/agents/coding-agents/antigravity-cli",
    checked: "2026-12-23 UTC", index: "59", cost: "6.86 USD/任务", duration: "30.5 分钟/任务",
    componentLabels: ["Antigravity CLI（Harness）", "Gemini 4 Neon（Xhigh）"],
    componentIds: ["Google:Antigravity CLI", "Google:Gemini 4 Neon (xhigh)"],
    caveat: "公开组合聚合，非 Gemini 单项成绩；CLI 具体构建、端点和单次运行未核实。",
  },
  {
    id: "aa-public-combination:20261223:claude-code-sonnet56-low-fallback",
    name: "Claude Code + Claude Sonnet 5.6 (Low, Default Fallback)", provider: "Anthropic",
    sourceUrl: "https://artificialanalysis.ai/agents/coding-agents/comparisons/claude-code-vs-codex",
    checked: "2026-12-23 UTC", index: "48", cost: "0.51 USD/任务", duration: "12.9 分钟/任务",
    componentLabels: ["Claude Code（Harness）", "Claude Sonnet 5.6（Low，Default Fallback）"],
    componentIds: ["Anthropic:Claude Code", "Anthropic:Claude Sonnet 5.6 (low)"],
    caveat: "原厂支持 Low；仅关联评测方名义模型配置。未核后备模型、单次 run、构建、端点；不将组合分数写入基础 Sonnet 卡或 Low 选项。",
  },
  {
    id: "aa-public-routing:20261223:copilot-fusion-max",
    name: "GitHub Copilot · Copilot Fusion (max，动态路由)", provider: "GitHub Copilot CLI",
    sourceUrl: "https://artificialanalysis.ai/agents/coding-agents/copilot-cli",
    checked: "2026-12-23 UTC", index: "60", cost: "4.13 USD/任务", duration: "29.8 分钟/任务",
    componentLabels: ["GitHub Copilot（评测方名称；目录关联 CLI 工具，运行入口未核）", "Copilot Fusion max（动态运行配置，固定成员未核实）"],
    componentIds: ["GitHub Copilot CLI:GitHub Copilot CLI"],
    caveat: "动态路由参考，不是固定两模型组合；Fusion max 不是任一成员模型档位，实际模型、角色、构建及端点未核。",
  },
  {
    id:"aa-public-combination:20261223:muse-code-wonder-full-max",
    name:"Muse Code + Muse Wonder Full (Max)",provider:"Meta",
    sourceUrl:"https://artificialanalysis.ai/agents/coding-agents/comparisons/antigravity-cli-vs-muse-code",
    checked:"2026-12-23 UTC",index:"54",cost:"本次未列（非 0）",duration:"33.7 分钟/任务",
    componentLabels:["Muse Code（Harness）","Muse Wonder Full Max（订阅版名义配置）"],
    componentIds:["Meta:Muse Code","Meta:Muse Wonder Full (max)"],
    caveat:"未核实际 CLI 构建、Full 端点及单次运行；成本未列不是免费，也不能用订阅价格补。普通 API 的 Max 不等于 Full。",
  },
  {
    id:"aa-public-combination:20261223:mistral-vibe-flash-max",
    name:"Mistral Vibe + Mistral 5 Flash (Max)",provider:"Mistral Vibe",
    sourceUrl:"https://artificialanalysis.ai/agents/coding-agents/mistral-vibe",
    checked:"2026-12-23 UTC",index:"43",cost:"0.67 USD/任务",duration:"30.3 分钟/任务",
    componentLabels:["Mistral Vibe（Harness）","Mistral 5 Flash（Max，评测方名义标签）"],
    componentIds:["Mistral Vibe:Mistral Vibe"],
    caveat:"未核原厂明确的 Max 入参或独立精确档卡，故不绑定 Flash 基础卡或推断档位；实际CLI构建、端点、测次未知。",
  },
];

// Only dated, fixed-configuration references. A dynamic router's directory lead is not a proven member.
export function fixedCombinationObservation(id:string) {
  return id.startsWith("aa-public-combination:") ? observations.find(record=>record.id===id) : undefined;
}

export function combinationObservationsForCard(card: Pick<ModelPreset,"id">): readonly CombinationObservation[] {
  return observations.filter(record => record.componentIds.includes(card.id));
}

export const PUBLIC_COMBINATION_CARDS: readonly ModelPreset[] = observations.map(record => ({
  id: record.id, name: record.name, provider: record.provider,
  note: "AA 公开组合聚合 · 独立记录 · 只读",
  keywords: record.componentLabels.join(" "),
  details: {
    purpose: "查看指定组合的公开聚合参考，不作为单次实测或新工作榜成绩。",
    sourceKind: "reference",
    sourceUrl: record.sourceUrl,
    facts: [
      { label: "核验日期", value: record.checked },
      { label: "评测版本", value: "AA Coding Agent Index v2.1" },
      { label: "成员标签（按原评测）", value: record.componentLabels.join("；") },
      { label: "指数（越高越好）", value: record.index },
      { label: "平均成本（越低越好）", value: record.cost },
      { label: "平均耗时（越低越好）", value: record.duration },
      { label: "适用范围", value: record.caveat },
      { label: "可核目录关联（稳定 ID）", value: record.componentIds.join("；") },
    ],
    relatedSources: [{ label: "AA Coding Agent Index 方法及榜单", url: "https://artificialanalysis.ai/agents/coding-agents" }],
  },
}));
