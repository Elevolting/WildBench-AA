import type { ModelCardDetails, ModelPreset } from "./model-preset-entries";
import { CLAUDE56_FIXED_EFFORTS } from "./model-label";

export function officialModelDetails(version: string, purpose: string, description: string, sourceUrl: string): ModelCardDetails {
  return { version, purpose, description, sourceUrl, sourceKind: "first-party" };
}

const claude56VersionDocs = "https://platform.claude.com/docs/en/about-claude/models/model-ids-and-versions";
const claude56EffortDocs = "https://code.claude.com/docs/en/model-config";

/** Vendor-declared API/CLI capability options, not measured variants.
 * The fixed vendor ID is a reference, never a claimed actual AA execution. */
function claude56CapabilityCards(family: "Opus" | "Sonnet"): ModelPreset[] {
  const modelId = "claude-" + family.toLowerCase() + "-5-6";
  const name = "Claude " + family + " 5.6";
  const url = "https://platform.claude.com/docs/en/models/" + family.toLowerCase() + "-5-6/migration-guide";
  return CLAUDE56_FIXED_EFFORTS.map(effort=>({
    id:"Anthropic:"+name+" ("+effort+")", name:name+" ("+effort+")", provider:"Anthropic",
    note:"原厂支持配置 · 非实测",
    keywords:modelId+" effort "+effort,
    details:{
      sourceKind:"first-party",sourceUrl:url,purpose:"原厂支持的可登记推理档位",
      description:"厂商明确支持的配置选项；实际执行端点、工具构建、回退和测量须单独登记，不能继承组合参考分数。",
      facts:[
        {label:"核验日期",value:"2026-12-23 UTC"},
        {label:"厂商固定模型 ID",value:modelId},
        {label:"原厂支持档位",value:effort},
        {label:"API 配置说明",value:"当前默认 medium；切勿据默认值倒填未披露的执行设置"},
      ],
      relatedSources:[{label:"Claude Code 模型及 effort 配置",url:claude56EffortDocs},{label:"厂商模型 ID 与版本规则",url:claude56VersionDocs}],
    },
  }));
}

export const LANGUAGE_MODEL_CARDS: readonly ModelPreset[] = [
  {
    id:"api-model:meta/muse-wonder",name:"Muse Wonder",provider:"Meta",
    keywords:"Muse Wonder muse-wonder-1.0",
    timelineDate:{value:"2026-10-12",kind:"release"},
    details:{sourceKind:"first-party",sourceUrl:"https://dev.meta.ai/resources/blog/build-with-muse-wonder",purpose:"普通 Muse Wonder 模型",
      description:"10/12 普通 Muse Code 与 Model API 上线；标准API型号 muse-wonder-1.0。Full 仅 Muse Code 订阅渠道，普通 max 不代表 Full。",
      facts:[{label:"核验日期",value:"2026-12-23 UTC"},
        {label:"官方标准模式 API ID",value:"muse-wonder-1.0"},
        {label:"厂商支持推理档",value:"minimal / low / medium / high / xhigh / max（默认 max）；不据默认回填"},
        {label:"原目录渠道",value:"OpenRouter 目录记录保留为关联端点，不等于原厂实际运行"},
      ],
      relatedSources:[{label:"原厂研究发布",url:"https://research.meta.ai/blog/muse-wonder"},{label:"标准模型文档",url:"https://dev.meta.ai/docs/muse-wonder"},{label:"厂商推理配置",url:"https://dev.meta.ai/docs/reasoning"},{label:"原 OpenRouter 目录",url:"https://openrouter.ai/meta/muse-wonder"}]},
  },
  ...(["high","max"] as const).map(effort=>({
    id:"Meta:Muse Wonder ("+effort+")",name:"Muse Wonder ("+effort+")",provider:"Meta",
    details:{sourceKind:"first-party" as const,sourceUrl:"https://dev.meta.ai/docs/reasoning",purpose:"普通 Muse Wonder 原有配置",
      description:"保留原名和 ID；普通 API 的档位选项不能证明评测的实际端点，也不代表 Muse Wonder Full。",
      facts:[{label:"核验日期",value:"2026-12-23 UTC"},{label:"厂商支持档位",value:effort}],
      relatedSources:[{label:"普通模型文档",url:"https://dev.meta.ai/docs/muse-wonder"}]},
  })),
  {
    id:"Google:gemini-4-argon",name:"gemini-4-argon",provider:"Google",
    keywords:"Gemini 4 Argon gemini-4-argon",
    timelineDate:{value:"2026-09-30",kind:"release"},
    details:{sourceKind:"first-party",sourceUrl:"https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-4-argon/",purpose:"Gemini 4 Argon 系列发布公告",
      description:"09/30 系列公告，10/13 正式 API 上线。原厂停用公告记录 12/15 后旧项目同名 ID 自动路由到 Carbon、新项目不可调用；当前路由不等于历史 Argon，保留旧稿实际原值、名称和档位。",
      facts:[{label:"核验日期",value:"2026-12-23 UTC"},
        {label:"历史 API 标识",value:"gemini-4-argon；2026-10-13 上线"},
        {label:"原厂 API 停用与路由",value:"2026-12-15，既有项目路由至 Carbon；新项目不可调用。非历史运行身份"},
      ],
      relatedSources:[{label:"Google 开发者开放公告",url:"https://blog.google/innovation-and-ai/technology/developers-tools/build-with-gemini-4-argon/"},{label:"原厂停用及路由公告",url:"https://aistudio.google.com/docs/deprecations#gemini-4-models"}]},
  },
  {
    id:"Meta:Muse Ember 1.1",name:"Muse Ember 1.1",provider:"Meta",
    keywords:"Muse Ember 1.1 muse-ember-1.1",
    timelineDate:{value:"2026-12-07",kind:"release"},
    details:{sourceKind:"first-party",sourceUrl:"https://dev.meta.ai/resources/blog/build-with-muse-ember-1-1",purpose:"Muse Ember 1.1 模型",
      description:"12/07 Muse Code/Model API 开发者渠道发布，研究文日期12/08；1.1 与 1.0 标准模式 ID 独立，历史原卡不合并。",
      facts:[{label:"核验日期",value:"2026-12-23 UTC"},
        {label:"厂商标准模式 ID",value:"muse-ember-1.1；muse-ember-1.0 是独立版本"},
        {label:"厂商支持推理档",value:"minimal / low / medium / high / xhigh / max（默认 max）；不据默认回填"},
      ],
      relatedSources:[{label:"Meta 研究发布",url:"https://research.meta.ai/blog/muse-ember-1-1"},{label:"厂商模型文档",url:"https://dev.meta.ai/docs/muse-ember"},{label:"厂商推理配置",url:"https://dev.meta.ai/docs/reasoning"}]},
  },
  {
    id:"Meta:Muse Ember 1.1 (max)",name:"Muse Ember 1.1 (max)",provider:"Meta",
    note:"原历史精选名义 Max；不创建新实测",
    details:{sourceKind:"first-party",sourceUrl:"https://dev.meta.ai/docs/reasoning",purpose:"厂商支持的 max 配置",
      description:"保留历史名义 Max 标签，实际运行配置和分数不能据当前能力说明推断。",
      facts:[{label:"核验日期",value:"2026-12-23 UTC"},{label:"原厂支持档位",value:"max"}]},
  },
  {
    id:"Amazon:Amazon Ergo",name:"Amazon Ergo",provider:"Amazon",
    keywords:"Amazon Ergo-1.0 amazon.ergo-1.0",
    timelineDate:{value:"2026-12-01",kind:"release"},
    details:{sourceKind:"first-party",sourceUrl:"https://www.aboutamazon.com/amazon-ergo",purpose:"Amazon Ergo 1.0 开放权重模型",
      description:"12/01 独立开放权重发布。Bedrock模型卡明确固定推理强度；虽接受 low 至 max 参数，实际思考不变，none 返回400。不能当作多个实际推理档或据参数推断实际端点。",
      facts:[{label:"核验日期",value:"2026-12-23 UTC"},
        {label:"Bedrock 模型 ID",value:"amazon.ergo-1.0"},
        {label:"跨区域服务",value:"us.amazon.ergo-1.0 / global.amazon.ergo-1.0；无同区推理"},
        {label:"推理强度",value:"固定；low 至 max 不改变实际思考"},
      ],
      relatedSources:[{label:"Bedrock 原厂模型卡",url:"https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-ergo-1-0.html"},{label:"厂商开放权重原卡",url:"https://huggingface.co/Amazon-FMR/Ergo"},{label:"AWS 发布公告",url:"https://aws.amazon.com/about-aws/whats-new/2026/11/amazon-ergo-open-weight-foundation-model-amazon-bedrock/"}]},
  },
  {
    id:"MiniMax:MiniMax-M4",name:"MiniMax-M4",provider:"MiniMax",
    keywords:"MiniMax M4 MiniMax-M4 稀宇科技",
    timelineDate:{value:"2026-12-03",kind:"release"},
    details:{
      sourceKind:"first-party",sourceUrl:"https://platform.minimax.io/docs/release-notes/models",
      purpose:"MiniMax M4 模型",
      description:"厂商模型发布记录标注12/03，研究文章目录标注12/04，两者分别记录。普通API、Highspeed服务及具体调用配置不能混同；发布文当时称权重随后开放，不据此推定开放日期。",
      facts:[
        {label:"核验日期",value:"2026-12-23 UTC"},
        {label:"厂商 API 服务标识",value:"MiniMax-M4；MiniMax-M4-Highspeed 为独立服务"},
        {label:"厂商原生推理档",value:"low / medium / high / xhigh / max；默认 max，不支持关闭思考，不倒填实际运行"},
        {label:"发布渠道",value:"模型记录 2026-12-03；研究文目录 2026-12-04；API、M Plan、MiniMax Code"},
      ],
      relatedSources:[{label:"原厂研究发布",url:"https://www.minimax.io/blog/m4"},{label:"原厂研究目录",url:"https://www.minimax.io/blog"},{label:"API 模型与配置",url:"https://platform.minimax.io/docs/api-reference/text-openai-api"}],
    },
  },
  {
    id:"MiniMax:MiniMax-M4 (max)",name:"MiniMax-M4 (max)",provider:"MiniMax",
    note:"原历史精选名义 Max；不创建新实测",
    details:{sourceKind:"first-party",sourceUrl:"https://platform.minimax.io/docs/api-reference/text-openai-api",purpose:"厂商支持的 max 配置",
      description:"保留历史选取名称；厂商支持 max 不代表当次实际端点、构建或新测量。",
      facts:[{label:"核验日期",value:"2026-12-23 UTC"},{label:"原厂支持档位",value:"max"}]},
  },
  {
    id:"Z AI:GLM-5.4",name:"GLM-5.4",provider:"Z AI",
    keywords:"GLM 5.4 glm-5.4 智谱",
    timelineDate:{value:"2026-11-23",kind:"release"},
    details:{
      sourceKind:"first-party",sourceUrl:"https://docs.bigmodel.cn/cn/update/new-releases",
      purpose:"GLM-5.4 模型",
      description:"厂商11/23模型上线，12/02标准API上线。官方API标识 glm-5.4，推荐 max；thinking.type 仅 enabled。ZCode 工具低/高/最高档说明不等于各API协议的全部档位。",
      facts:[
        {label:"核验日期",value:"2026-12-23 UTC"},
        {label:"标准 API 标识",value:"glm-5.4；2026-12-02 上线"},
        {label:"厂商 API 配置",value:"推荐 max；thinking.type enabled，不推断未披露的实际执行"},
        {label:"ZCode 工具档位",value:"low / high / max；工具范围内默认最高；其他服务可能不同"},
      ],
      relatedSources:[{label:"原厂研究发布",url:"https://z.ai/blog/glm-5.4?lang=en"},{label:"原厂 API 模型文档",url:"https://docs.z.ai/guides/llm/glm-5.4"},{label:"原厂 ZCode 工具配置",url:"https://zcode.z.ai/en/docs/configuration"}],
    },
  },
  {
    id:"Z AI:GLM-5.4 (max)",name:"GLM-5.4 (max)",provider:"Z AI",
    note:"原历史精选名义 Max；不创建新实测",
    details:{sourceKind:"first-party",sourceUrl:"https://docs.z.ai/guides/llm/glm-5.4",purpose:"厂商文档推荐的 max 配置",
      description:"保留历史选取名称；推荐值不证明当次实际端点、构建、工具或新测量。",
      facts:[{label:"核验日期",value:"2026-12-23 UTC"},{label:"官方 API 推荐配置",value:"max"}]},
  },
  {
    id:"Google:gemini-4-hydrogen",name:"gemini-4-hydrogen",provider:"Google",
    keywords:"Gemini 4 Hydrogen gemini-4-hydrogen Google",
    timelineDate:{value:"2026-11-12",kind:"release"},
    details:{
      sourceKind:"first-party",sourceUrl:"https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-hydrogen/",
      purpose:"Google Gemini 4 Hydrogen 模型",
      description:"2026-11-12 发布并 GA，官方模型ID gemini-4-hydrogen；Helium 是后续型号，不是相同ID。",
      facts:[{label:"核验日期",value:"2026-12-23 UTC"},
        {label:"官方 API 标识",value:"gemini-4-hydrogen"},
        {label:"厂商支持档位",value:"low / medium / high（默认）/ xhigh；不据默认回填实际运行"},
        {label:"生命周期",value:"核验日期未列该型号停用日期；不推断后继即停服"}],
      relatedSources:[
        {label:"官方模型 API 文档",url:"https://aistudio.google.com/docs/models/gemini-4-hydrogen"},
        {label:"API 上线记录",url:"https://aistudio.google.com/docs/changelog#11-12-2026"},
        {label:"官方停用公告",url:"https://aistudio.google.com/docs/deprecations#gemini-4-models"},
      ],
    },
  },
  {
    id:"DeepSeek:DeepSeek V4.1 Flash 1214",name:"DeepSeek V4.1 Flash 1214",provider:"DeepSeek",
    keywords:"DeepSeek-V4.1-Flash-1214 deepseek-flash 1214 深度求索",
    timelineDate:{value:"2026-12-14",kind:"release"},
    details:{
      sourceKind:"first-party",sourceUrl:"https://api-docs.deepseek.com/news/news261214/",
      purpose:"DeepSeek V4.1 Flash 的 1214 独立更新",
      description:"2026-12-14 Web/App/API 更新并发布独立开放权重。deepseek-flash 是当时现行服务标识，可迁移到后继，不是固定1214版本选择器；保留原 V4.1 和1017历史身份。",
      facts:[
        {label:"核验日期",value:"2026-12-23 UTC"},
        {label:"独立权重",value:"deepseek-ai/DeepSeek-V4.1-Flash-1214（MIT）"},
        {label:"当前 API 服务",value:"deepseek-flash 在本次核验对应1214；不是固定快照ID"},
        {label:"现行 API 原生推理档",value:"low / high / max，当前默认high；跨协议映射按原厂，不改历史值"},
      ],
      relatedSources:[
        {label:"原厂更新记录",url:"https://api-docs.deepseek.com/updates/"},
        {label:"厂商权重原卡",url:"https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1214"},
        {label:"官方服务及价格（非个别实测）",url:"https://api-docs.deepseek.com/quick_start/pricing/"},
        {label:"当前 API 思考模式与档位",url:"https://api-docs.deepseek.com/guides/thinking_mode/"},
      ],
    },
  },
  {
    id:"DeepSeek:DeepSeek V4.1 Flash 1214 (max)",name:"DeepSeek V4.1 Flash 1214 (max)",provider:"DeepSeek",
    note:"原历史精选名义 Max；不创建新实测",
    details:{
      sourceKind:"first-party",sourceUrl:"https://api-docs.deepseek.com/guides/thinking_mode/",
      purpose:"厂商现行 API 支持的 Max 设置；保存原有1214名义档配置",
      description:"该原目录选项与12/16历史选取名称一致，厂商现行接口支持max。不证明当次端点、实际运行构建或分数，不把现行API可用性回写原测。",
      facts:[{label:"核验日期",value:"2026-12-23 UTC"},{label:"范围",value:"当前 deepseek-flash 1214 文档；非固定 API 路由"}],
      relatedSources:[{label:"1214独立版本发布",url:"https://api-docs.deepseek.com/news/news261214/"}],
    },
  },
  {
    id:"Alibaba:Qwen4 Max",name:"Qwen4 Max",provider:"Alibaba",
    keywords:"Qwen4-Max qwen4-max 通义千问 Alibaba",
    timelineDate:{value:"2026-11-16",kind:"release"},
    details:{
      sourceKind:"first-party",sourceUrl:"https://qwen.ai/blog/qwen4-max",
      purpose:"Qwen4 Max 模型",
      description:"Max 是模型名称之一，不等于推理档位。当前正式 API 与曾有 preview 的路由关系是当期文档，不将后者的历史稿改名或自动并入当前正式模型。",
      facts:[
        {label:"核验日期",value:"2026-12-23 UTC"},
        {label:"厂商正式 API 标识",value:"qwen4-max；此前 qwen4-max-preview 已退役并当前路由正式版，历史独立记录不改"},
        {label:"厂商文档原生 effort",value:"low / high / xhigh；当前默认 high，不倒填实际运行"},
        {label:"接口映射",value:"OpenAI/DashScope minimal→low、medium→high、max→xhigh；Anthropic 接口映射另按文档。不改变作者记录的原接口值"},
      ],
      relatedSources:[{label:"Alibaba Cloud 原厂发布",url:"https://www.alibabacloud.com/blog/alibaba-unveils-qwen4-max-new-ai-teammate-for-work-creativity-and-discovery_603783"},
        {label:"正式模型 API 及接口映射",url:"https://www.alibabacloud.com/help/en/model-studio/qwen4-max"}],
    },
  },
  {
    id:"StepFun:Step 5",name:"Step 5",provider:"StepFun",
    keywords:"Step 5 step-5 阶跃星辰",
    timelineDate:{value:"2026-12-01",kind:"release"},
    details:{
      sourceKind:"first-party",sourceUrl:"https://www.stepfun.com/news/step-5",
      purpose:"Step 5 正式模型",
      description:"12/01 正式发布；较早的 Step 5 Preview 属独立版本标注，HungerG 早期匿名测试名称不当成正式型号的任意别名。",
      facts:[
        {label:"核验日期",value:"2026-12-23 UTC"},
        {label:"正式 API 标识",value:"step-5；step-5-preview 是独立预览标识"},
        {label:"厂商文档支持档位",value:"low / medium / high / xhigh / max；具体受测端点、档位、版本未核不预填"},
      ],
      relatedSources:[{label:"原厂 Step 5 模型文档",url:"https://platform.stepfun.ai/docs/en/guides/models/step-5"}],
    },
  },
  {
    id:"Meta:Muse Wonder Full (max)",name:"Muse Wonder Full (max)",provider:"Meta",
    note:"订阅渠道 · 具名配置参考，非普通 API 的 max",
    details:{
      sourceKind:"reference",sourceUrl:"https://artificialanalysis.ai/agents/coding-agents/comparisons/antigravity-cli-vs-muse-code",
      purpose:"保留评测方所列的 Muse Wonder Full Max 名义配置",
      description:"Meta 发布的 Muse Wonder Full 仅 Muse Code 订阅渠道；普通 Muse Wonder API 的 max 不代表 Full。具名组合聚合不等于单模型成绩或实际端点。",
      facts:[{label:"核验日期",value:"2026-12-23 UTC"},{label:"厂商服务范围",value:"Muse Code 订阅版 Full；没有核实 Full API ID 或其他档位"},
        {label:"运行构建/端点",value:"未知，按实际填写"}],
      relatedSources:[{label:"Meta Wonder 发布说明",url:"https://dev.meta.ai/resources/blog/build-with-muse-wonder"},
        {label:"普通 Muse Wonder API 文档（不可冒充 Full）",url:"https://dev.meta.ai/docs/muse-wonder"}],
    },
  },
  {
    id:"Mistral:Mistral 5 Flash",name:"Mistral 5 Flash",provider:"Mistral",
    keywords:"Mistral 5 Flash mistral-5-flash mistral-5-0-flash",
    timelineDate:{value:"2026-12-17",kind:"release"},
    details:{
      sourceKind:"first-party",sourceUrl:"https://docs.mistral.ai/resources/release-notes/2026-12-17-mistral-5-nano-and-flash-public-preview/",
      purpose:"Mistral 5 Flash 公开预览",
      description:"厂商 12/17 公开预览资料及开放权重信息。文档中的模型 ID 不代表实际 AA 运行构建、端点或 Max 配置已核。",
      facts:[{label:"核验日期",value:"2026-12-23 UTC"},{label:"厂商模型 ID",value:"mistral-5-flash / mistral-5-0-flash（公布的 API 写法）"},
        {label:"公开状态",value:"托管 API Public Preview；开放权重采用 Mistral Ecosystem Open Weight License"},
        {label:"仅原厂自部署权重示例（vLLM）",value:"low / high / max；不能据此认定 Mistral-hosted API / Vibe 实测支持同档"}],
      relatedSources:[{label:"原厂模型文档",url:"https://docs.mistral.ai/models/mistral-5-flash"},
        {label:"厂商开放权重及 vLLM 示例",url:"https://huggingface.co/mistralai/NemoChonk-Flash-422B-A24B-Preview"}],
    },
  },
  {
    id:"Mistral:Mistral 5 Nano",name:"Mistral 5 Nano",provider:"Mistral",
    keywords:"Mistral 5 Nano mistral-5-nano mistral-5-0-nano",
    timelineDate:{value:"2026-12-17",kind:"release"},
    details:{
      sourceKind:"first-party",sourceUrl:"https://docs.mistral.ai/resources/release-notes/2026-12-17-mistral-5-nano-and-flash-public-preview/",
      purpose:"Mistral 5 Nano 公开预览",
      description:"厂商 12/17 公布托管 API Public Preview 与开放权重，非已核独立跑分或固定执行构建。",
      facts:[{label:"核验日期",value:"2026-12-23 UTC"},{label:"厂商模型 ID",value:"mistral-5-nano / mistral-5-0-nano（公布的 API 写法）"},
        {label:"开放权重许可",value:"Mistral Ecosystem Open Weight License"},
        {label:"仅原厂自部署权重示例（vLLM）",value:"low / high / max；托管 API 具体同型号档位未核"}],
      relatedSources:[{label:"原厂模型文档",url:"https://docs.mistral.ai/models/mistral-5-nano"},
        {label:"厂商开放权重及 vLLM 示例",url:"https://huggingface.co/mistralai/NemoChonk-Nano-95B-A7B-Preview"}],
    },
  },
  {
    id: "Google:Gemini Helium", name: "Gemini Helium", provider: "Google",
    keywords: "Google Gemini Helium",
    timelineDate: { value: "2026-12-18", kind: "release" },
    details: {
      sourceKind: "first-party", sourceUrl: "https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-helium/",
      purpose: "Google Gemini 模型",
      description: "原厂发布及 API 上线记录确认 12/18 在 Gemini API、AI Studio 等渠道 GA；与 Gemini 4 Hydrogen 型号独立，发布事件不等于具体评测。",
      facts: [{ label: "核验日期", value: "2026-12-23 UTC" }, { label: "官方 API 标识", value: "gemini-helium" },
        { label: "厂商支持档位", value: "minimal / low / medium / high（默认）/ xhigh；不据默认回填旧记录" }],
      relatedSources: [{ label: "Google DeepMind 模型卡", url: "https://deepmind.google/models/model-cards/gemini-helium/" },
        { label: "API 上线记录", url: "https://aistudio.google.com/docs/changelog#12-18-2026" }],
    },
  },
  {
    id: "Kimi:Kimi K3.1 Pro", name: "Kimi K3.1 Pro", provider: "Kimi",
    keywords: "Kimi K3.1 Pro kimi-k3.1-pro kimi-k3.1-pro-highspeed Moonshot",
    timelineDate: { value: "2026-10-23", kind: "release" },
    details: {
      sourceKind: "first-party", sourceUrl: "https://www.kimi.com/en/blog/kimi-k3-1-pro",
      purpose: "Kimi Pro 模型",
      description: "2026-10-23 Kimi Code 更新记录该模型上线。普通 API 与 Highspeed 服务标识不同；当前 API 资料不证明原历史评测的模型构建、服务速度或推理档。",
      facts: [
        { label: "来源核验", value: "2026-12-23 UTC" },
        { label: "普通 API 标识", value: "kimi-k3.1-pro" },
        { label: "独立 Highspeed 服务标识", value: "kimi-k3.1-pro-highspeed（不等于 max，不能代替普通端点）" },
        { label: "普通 API 推理档", value: "low / high / max（当前文档默认 max；旧稿不倒填）" },
      ],
      relatedSources: [
        { label: "Kimi Code 上线记录", url: "https://www.kimi.com/code/docs/en/kimi-code/whats-new.html" },
        { label: "Kimi 官方 API 模型目录", url: "https://platform.kimi.ai/docs/models" },
        { label: "Kimi API 推理字段", url: "https://platform.kimi.ai/docs/get-your-api-key" },
      ],
    },
  },
  {
    id: "Kimi:Kimi K3.2 Flash", name: "Kimi K3.2 Flash", provider: "Kimi",
    keywords: "Kimi K3.2 Flash k3.2-flash kimi-k3.2-flash Moonshot",
    timelineDate: { value: "2026-12-21", kind: "release" },
    details: {
      sourceKind: "first-party", sourceUrl: "https://www.kimi.com/en/blog/kimi-k3-2-flash",
      purpose: "Kimi 独立 Flash 模型",
      description: "Kimi Code 在 12/21 明确上线 K3.2 Flash，非 K3.1 Pro 的替代或别名。通用 API 仍待开放，不将文档计划视作实际可用或实测。",
      facts: [
        { label: "核验日期", value: "2026-12-23 UTC" },
        { label: "Kimi Code 模型标识", value: "k3.2-flash（Kimi Code 渠道）" },
        { label: "通用 API 文档标识", value: "kimi-k3.2-flash；核验时尚不可一般使用" },
      ],
      relatedSources: [
        { label: "Kimi Code 正式更新", url: "https://www.kimi.com/code/docs/en/kimi-code/whats-new.html" },
        { label: "Kimi API 文档与可用性说明", url: "https://platform.kimi.ai/docs/guide/kimi-k3-2-flash-quickstart" },
      ],
    },
  },
  {
    id: "Anthropic:Claude Opus 5.6", name: "Claude Opus 5.6", provider: "Anthropic",
    keywords: "Claude Opus 5.6 Anthropic",
    timelineDate: { value: "2026-12-21", kind: "release" },
    details: {
      sourceKind: "first-party", sourceUrl: "https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6",
      purpose: "Anthropic 语言模型",
      description: "原厂于 2026-12-21 发布 Opus 5.6；产品发布不代表具体运行的模型版本、端点、档位或成绩。",
      facts: [{ label: "核验日期", value: "2026-12-23 UTC" }, { label: "发布事件", value: "2026-12-21" },
        { label: "厂商固定模型 ID", value: "claude-opus-5-6（完整无日期后缀 ID 即固定快照）" },
        { label: "原厂支持档位", value: "low / medium / high / xhigh / max（API 默认 medium，不据此倒填）" }],
      relatedSources: [{ label: "厂商模型 API 文档", url: "https://platform.claude.com/docs/en/models/opus-5-6/overview" },
        { label: "厂商模型 ID 与版本规则", url: claude56VersionDocs }, { label: "Claude Code 模型配置", url: claude56EffortDocs }],
    },
  },
  {
    id: "Anthropic:Claude Sonnet 5.6", name: "Claude Sonnet 5.6", provider: "Anthropic",
    keywords: "Claude Sonnet 5.6 claude-sonnet-5-6 Anthropic",
    timelineDate: { value: "2026-12-21", kind: "release" },
    details: {
      sourceKind: "first-party", sourceUrl: "https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6",
      purpose: "Anthropic 语言模型",
      description: "原厂于 2026-12-21 发布 Sonnet 5.6；厂商 API 模型标识不代表实际受测版本或端点。",
      facts: [{ label: "核验日期", value: "2026-12-23 UTC" },
        { label: "厂商固定模型 ID", value: "claude-sonnet-5-6（完整无日期后缀 ID 即固定快照）" },
        { label: "原厂支持档位", value: "low / medium / high / xhigh / max（API 默认 medium，不据此倒填）" }],
      relatedSources: [{ label: "厂商模型 API 文档", url: "https://platform.claude.com/docs/en/models/sonnet-5-6/overview" },
        { label: "厂商模型 ID 与版本规则", url: claude56VersionDocs }, { label: "Claude Code 模型配置", url: claude56EffortDocs }],
    },
  },
  ...claude56CapabilityCards("Opus"),
  ...claude56CapabilityCards("Sonnet"),
  {
    id: "Qwen:Qwen3-8B", name: "Qwen3-8B", provider: "Qwen", keywords: "通义千问 Qwen 3 8B",
    details: officialModelDetails("Qwen3 · 8B", "多语言对话、推理与工具调用", "同一套权重支持思考与非思考模式。", "https://huggingface.co/Qwen/Qwen3-8B"),
  },
  {
    id: "DeepSeek:DeepSeek-R1", name: "DeepSeek-R1", provider: "DeepSeek", keywords: "深度求索 R1 reasoning",
    details: officialModelDetails("R1 · 671B", "数学、代码和通用推理", "基于 DeepSeek-V3-Base 的混合专家模型，共 671B 参数，每个 Token 激活 37B。", "https://huggingface.co/deepseek-ai/DeepSeek-R1"),
  },
  {
    id: "DeepSeek:DeepSeek-R1-0528", name: "DeepSeek-R1-0528", provider: "DeepSeek", keywords: "深度求索 R1 reasoning",
    details: officialModelDetails("R1 · 0528", "数学、代码和复杂推理", "DeepSeek-R1 的 0528 更新，发布方侧重改进复杂推理。", "https://huggingface.co/deepseek-ai/DeepSeek-R1-0528"),
  },
];

export const DOCUMENT_MODEL_CARDS: readonly ModelPreset[] = [
  {
    id: "Baidu:PaddleOCR-VL", name: "PaddleOCR-VL", provider: "Baidu", keywords: "百度 飞桨 OCR 文档解析 0.9B",
    details: officialModelDetails("初版 · 0.9B", "多语言文档解析与 OCR", "轻量视觉语言模型，可识别页面文字、表格、公式和图表。", "https://huggingface.co/PaddlePaddle/PaddleOCR-VL"),
  },
  {
    id: "Baidu:PaddleOCR-VL-1.5", name: "PaddleOCR-VL-1.5", provider: "Baidu", keywords: "百度 飞桨 OCR 文档解析 0.9B",
    details: officialModelDetails("1.5 · 0.9B", "复杂文档解析与文字定位", "支持拍照和变形文档的多边形区域定位，新增印章识别与文本行定位。", "https://huggingface.co/PaddlePaddle/PaddleOCR-VL-1.5"),
  },
];

export const VIDEO_MODEL_CARDS: readonly ModelPreset[] = [
  { id: "Google Flow:Google Flow", name: "Google Flow", provider: "Google Flow", keywords: "Google Flow Veo 视频 电影创作",
    details: officialModelDetails("创作工具", "AI 视频与电影创作", "Google 的 AI 电影创作工具，可使用 Veo 生成视频。", "https://labs.google/fx/tools/flow") },
  { id: "KlingAI:Kling 1.6", name: "Kling 1.6", provider: "KlingAI", keywords: "Kling 1.6 KlingAI 视频生成",
    details: officialModelDetails("Kling 1.6", "视频生成", "KlingAI 发布的视频生成模型。", "https://ir.kuaishou.com/system/files-encrypted/nasdaq_kms/assets/2026/11/19/17-01-24/3Q26%20Kuaishou%20MP_EN_FINAL.pdf") },
  { id: "KlingAI:Kling 2.0", name: "Kling 2.0", provider: "KlingAI", keywords: "Kling 2.0 KlingAI 视频生成",
    details: officialModelDetails("Kling 2.0", "视频生成", "KlingAI 发布的视频生成模型。", "https://ir.kuaishou.com/system/files-encrypted/nasdaq_kms/assets/2026/11/19/17-01-24/3Q26%20Kuaishou%20MP_EN_FINAL.pdf") },
  { id: "KlingAI:Kling 2.1", name: "Kling 2.1", provider: "KlingAI", keywords: "Kling 2.1 KlingAI 视频生成",
    details: officialModelDetails("Kling 2.1", "视频生成", "KlingAI 发布的视频生成模型。", "https://ir.kuaishou.com/system/files-encrypted/nasdaq_kms/assets/2026/11/19/17-01-24/3Q26%20Kuaishou%20MP_EN_FINAL.pdf") },
  { id: "KlingAI:Kling 2.5", name: "Kling 2.5", provider: "KlingAI", keywords: "Kling 2.5 KlingAI 视频生成",
    details: officialModelDetails("Kling 2.5", "视频生成", "KlingAI 发布的视频生成模型。", "https://ir.kuaishou.com/system/files-encrypted/nasdaq_kms/assets/2026/11/19/17-01-24/3Q26%20Kuaishou%20MP_EN_FINAL.pdf") },
  { id: "Vidu:Vidu 2.0", name: "Vidu 2.0", provider: "Vidu", keywords: "Vidu 2.0 Vidu 视频生成",
    details: officialModelDetails("Vidu 2.0", "视频生成", "Vidu 发布的视频生成模型。", "https://platform.vidu.com/docs/pricing") },
  { id: "Vidu:Vidu Q1", name: "Vidu Q1", provider: "Vidu", keywords: "Vidu Q1 Vidu 视频生成",
    details: officialModelDetails("Vidu Q1", "视频生成", "Vidu 发布的视频生成模型。", "https://platform.vidu.com/docs/pricing") },
  { id: "Luma AI:Luma Ray 2", name: "Luma Ray 2", provider: "Luma AI", keywords: "Luma Ray 2 Luma AI 视频生成",
    details: officialModelDetails("Luma Ray 2", "视频生成", "Luma AI 发布的视频生成模型。", "https://lumalabs.ai/ray2") },
  { id: "Pika:Pika 2.1", name: "Pika 2.1", provider: "Pika", keywords: "Pika 2.1 Pika 视频生成",
    details: officialModelDetails("Pika 2.1", "视频生成", "Pika 发布的视频生成模型。", "https://pika.art/faq") },
  { id: "Pika:Pika 2.2", name: "Pika 2.2", provider: "Pika", keywords: "Pika 2.2 Pika 视频生成",
    details: officialModelDetails("Pika 2.2", "视频生成", "Pika 发布的视频生成模型。", "https://pika.art/faq") },
  { id: "PixVerse:PixVerse V4", name: "PixVerse V4", provider: "PixVerse", keywords: "PixVerse V4 PixVerse 视频生成",
    details: officialModelDetails("PixVerse V4", "视频生成", "PixVerse 发布的视频生成模型。", "https://docs.platform.pixverse.ai/pricing-796039m0") },
  { id: "PixVerse:PixVerse V4.5", name: "PixVerse V4.5", provider: "PixVerse", keywords: "PixVerse V4.5 PixVerse 视频生成",
    details: officialModelDetails("PixVerse V4.5", "视频生成", "PixVerse 发布的视频生成模型。", "https://docs.platform.pixverse.ai/pricing-796039m0") },
  { id: "Runway:Gen-3 Alpha", name: "Gen-3 Alpha", provider: "Runway", keywords: "Gen-3 Alpha Runway 视频生成",
    details: officialModelDetails("Gen-3 Alpha", "视频生成", "Runway 发布的视频生成模型。", "https://runwayml.com/assets/runway-education-curriculum-packet-dec-2025.pdf") },
  { id: "Runway:Gen-4 Turbo", name: "Gen-4 Turbo", provider: "Runway", keywords: "Gen-4 Turbo Runway 视频生成",
    details: officialModelDetails("Gen-4 Turbo", "视频生成", "Runway 发布的视频生成模型。", "https://runwayml.com/assets/runway-education-curriculum-packet-dec-2025.pdf") },
  { id: "OpenAI:Sora", name: "Sora", provider: "OpenAI", keywords: "Sora OpenAI 视频生成",
    details: officialModelDetails("Sora", "视频生成", "OpenAI 发布的视频生成模型。", "https://openai.com/index/sora/") },
  { id: "OpenAI:Sora 2", name: "Sora 2", provider: "OpenAI", keywords: "Sora 2 OpenAI 视频生成",
    details: officialModelDetails("Sora 2", "视频生成", "OpenAI 发布的视频生成模型。", "https://openai.com/index/sora-2/") },
  { id: "Google:Veo 2", name: "Veo 2", provider: "Google", keywords: "Veo 2 Google 视频生成",
    details: officialModelDetails("Veo 2", "视频生成", "Google 发布的视频生成模型。", "https://deepmind.google/models/veo/") },
  { id: "Google:Veo 3", name: "Veo 3", provider: "Google", keywords: "Veo 3 Google 视频生成",
    details: officialModelDetails("Veo 3", "视频生成", "Google 发布的视频生成模型。", "https://deepmind.google/models/veo/") },
  { id: "MiniMax:Hailuo 02", name: "Hailuo 02", provider: "MiniMax", keywords: "Hailuo 02 MiniMax 视频生成",
    details: officialModelDetails("Hailuo 02", "视频生成", "MiniMax 发布的视频生成模型。", "https://www.minimax.io/news/minimax-hailuo-02") },
  {
    id: "Wan-AI:Wan2.2-TI2V-5B", name: "Wan2.2-TI2V-5B", provider: "Wan-AI", keywords: "阿里 万相 Wan 2.2 视频 T2V I2V",
    details: officialModelDetails("Wan2.2 · TI2V · 5B", "文生视频与图生视频", "同一模型支持文本与图片两种输入，可生成 720p、24 fps 视频。", "https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B"),
  },
  {
    id: "Lightricks:LTX-Video-0.9.8-dev", name: "LTX-Video 0.9.8 Dev", provider: "Lightricks", keywords: "LTXV 13B 视频 T2V I2V",
    details: {
      ...officialModelDetails("0.9.8 Dev · 13B", "文本或图像条件视频生成", "13B Dev 版本偏重生成质量，发布方同时提供较轻量的蒸馏版本。", "https://huggingface.co/Lightricks/LTX-Video/blob/8984fa25007f376c1a299016d0957a37a2f797bb/ltxv-13b-0.9.8-dev.safetensors"),
      facts: [
        { label: "运行库", value: "Diffusers" },
        { label: "架构 / 管线", value: "LTXPipeline" },
        { label: "权重文件", value: "ltxv-13b-0.9.8-dev.safetensors" },
      ],
    },
  },
];

export const AGENT_PROJECT_CARDS: readonly ModelPreset[] = [
  {
    id: "Anthropic:Claude Code", name: "Claude Code", provider: "Anthropic", keywords: "Anthropic CLI 终端 编程 Agent",
    details: {
      purpose: "代码库理解与编程代理", description: "可从终端、IDE 等入口工作，用于解释代码、修改项目和处理开发任务。",
      sourceKind: "first-party", sourceUrl: "https://github.com/anthropics/claude-code",
      facts: [{ label: "核验日期", value: "2026-12-23 UTC" }, { label: "运行版本", value: "未核具体构建；按实际运行填写" }],
      relatedSources: [{ label: "官方模型选择与回退配置", url: "https://code.claude.com/docs/en/model-config" }],
    },
  },
  {
    id: "OpenAI:Codex", name: "Codex", provider: "OpenAI", keywords: "OpenAI Codex CLI 终端 编程 Agent",
    details: {
      purpose: "终端编程代理", description: "此来源对应 OpenAI 的 Codex CLI 项目，适合查阅终端工具的发布说明。",
      sourceKind: "first-party", sourceUrl: "https://github.com/openai/codex",
      facts: [{ label: "核验日期", value: "2026-12-23 UTC" }, { label: "运行版本", value: "未核具体构建；按实际运行填写" }],
    },
  },
  {
    id: "OpenHands:OpenHands", name: "OpenHands", provider: "OpenHands", keywords: "编程 Agent SDK 软件工程",
    details: officialModelDetails("项目 · 无固定模型版本", "开发代理与软件工程自动化", "项目提供编程代理 SDK 和多种交互入口，可用于仓库级开发任务。", "https://github.com/OpenHands/OpenHands"),
  },
  {
    id: "Aider:Aider", name: "Aider", provider: "Aider", keywords: "终端 配对编程 CLI",
    details: officialModelDetails("项目 · 无固定模型版本", "终端配对编程", "在现有代码库中使用对话修改文件，可连接不同的语言模型。", "https://github.com/Aider-AI/aider"),
  },
];
