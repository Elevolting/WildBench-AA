# M20 · 知识库来源核验与版本界限（开发中）

核验日：2026-12-23 UTC。此处是公开资料目录与历史说明，不是本项目独立跑分、生产验收、或全厂商全量更新。已有用户作品、别名、颜色、原测和版本不会因打开资料面板而改写。

## 本轮目录差异

与进入 M20 时的同一编目程序结果比较：

| 项目 | 原数量 | 当前数量 | 变化 |
|---|---:|---:|---|
| 语言实体主卡 | 3176 | 3187 | 新增十一张（不含家族内部档位） |
| 语言家族内部配置 | 78 | 92 | 两个新 Claude 家族各五个厂商支持选项；另 DeepSeek 1214、MiniMax-M4、GLM-5.4、Muse Ember 1.1 原历史精选名义 Max；不新增测量 |
| CLI / Harness 主卡 | 50 | 50 | 原 ID 不变；未知实际运行版本留空 |
| 模型发布记录 | 114 | 132 | 新增十八条正式发布/渠道事件 |
| 公开组合或动态路由聚合资料 | 0 | 8 | 独立只读目录，不是成员或单次运行 |
| Astra 标准服务有日期资料 | 未有本次 v5.1 参考 | 11 | 五档三项可核值，另六配置未列 |

本轮没有依据名称相同删除或合并实体。原 50 张 Harness 中 49 张曾有项目类别等通用描述作为版本的显示/预填风险；现把这些说明保留为类型说明、来源或简介，不为作者选择的新参评项预填未知运行版本。旧作者保存的版本文字不迁移。固定强度 Ergo 与 ZCode 工具范围 GLM 的组合作者参数在完整本地、公开名称提示与紧凑图标记中区分，原始参数、角色和配置不迁移。上述计数不表示 3187 张语言实体全部在本日逐项复核。

## 原厂实体和事件

| 条目（稳定原名） | 可核时间 / 渠道 | 原始依据与未确认项 |
|---|---|---|
| GPT-6.2 Astra | 2026-11-17 API 与产品发布（已有事件） | [厂商发布](https://openai.com/index/introducing-gpt-6-2-astra-sol/)；[API 模型资料](https://developers.openai.com/api/docs/models/gpt-6.2-astra)，[官方上线时间记录](https://help.openai.com/en/articles/9624314-model-release-notes)。实际受测构建/端点不由家族名推断。 |
| GPT-6.3 Astra | 2026-12-11 厂商发布，补正式事件与现有家族关联 | [厂商发布](https://openai.com/index/introducing-gpt-6-3-astra/)；[API 模型资料](https://developers.openai.com/api/docs/models/gpt-6.3-astra)，[官方上线时间记录](https://help.openai.com/en/articles/9624314-model-release-notes)。API ID 与 AA URL slug 不是同一字段。已有标准五档和 persistent 独立模式共六条；不新增可选的第七个基础配置。 |
| Claude Opus 5.6 / Claude Sonnet 5.6 | 2026-12-21 原厂发布，分别独立实体与事件 | [厂商发布](https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6)，[Opus 文档](https://platform.claude.com/docs/en/models/opus-5-6/overview)，[Sonnet 文档](https://platform.claude.com/docs/en/models/sonnet-5-6/overview)。[模型 ID 与固定快照](https://platform.claude.com/docs/en/about-claude/models/model-ids-and-versions) 与 [Claude Code 档位配置](https://code.claude.com/docs/en/model-config) 说明完整 claude-opus-5-6、claude-sonnet-5-6 为固定快照 ID；两模型各支持 low/medium/high/xhigh/max（API 默认 medium）。不把支持配置与默认值当作某次评测实际调用设置。 |
| Gemini Helium | 2026-12-18 原厂发布，Gemini API / AI Studio 等渠道 | [厂商发布](https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-helium/)，[官方模型卡](https://deepmind.google/models/model-cards/gemini-helium/)。[官方 API 上线记录](https://aistudio.google.com/docs/changelog#12-18-2026) 核实 gemini-helium（12/18 GA），五档 minimal/low/medium/high/xhigh（默认 high）；与 Hydrogen 或 Kyutai 同名片段均不同，不倒填实际运行。 |
| Kimi K3.2 Flash | 2026-12-21 Kimi Code 渠道上线 | [厂商发布](https://www.kimi.com/en/blog/kimi-k3-2-flash)，[Code 更新](https://www.kimi.com/code/docs/en/kimi-code/whats-new.html)，[通用 API 文档](https://platform.kimi.ai/docs/guide/kimi-k3-2-flash-quickstart)。Code ID 为 k3.2-flash；核验时通用 API 文档的 kimi-k3.2-flash 尚不可一般使用。 |
| Kimi K3.1 Pro | 2026-10-23 Kimi Code 渠道上线，已有实体补出处 | [厂商发布](https://www.kimi.com/en/blog/kimi-k3-1-pro)，[Code 更新](https://www.kimi.com/code/docs/en/kimi-code/whats-new.html)，[API 目录](https://platform.kimi.ai/docs/models)。普通 kimi-k3.1-pro 与 Highspeed 服务标识分别登记，不当成同一端点或 max。当前 API 默认推理设置不倒填旧稿。 |
| Muse Wonder Full | 2026-10-12 Muse Code 订阅渠道发布，既有一个 Max 观察配置 | [Meta 发布](https://dev.meta.ai/resources/blog/build-with-muse-wonder)，[普通 Muse API](https://dev.meta.ai/docs/muse-wonder) 不等价于 Full。不得给 Full 借普通 API ID 或未经证实的其他档；原有历史模型记录独立保留。 |
| Mistral 5 Flash / Nano | 2026-12-17 托管 API 公开预览与开放权重 | [厂商发布](https://docs.mistral.ai/resources/release-notes/2026-12-17-mistral-5-nano-and-flash-public-preview/)，[Flash](https://docs.mistral.ai/models/mistral-5-flash)，[Nano](https://docs.mistral.ai/models/mistral-5-nano)。两组官方 API 写法分别 mistral-5-flash / mistral-5-0-flash、mistral-5-nano / mistral-5-0-nano。原厂开放权重 [Flash](https://huggingface.co/mistralai/NemoChonk-Flash-422B-A24B-Preview)/[Nano](https://huggingface.co/mistralai/NemoChonk-Nano-95B-A7B-Preview) 的本地 vLLM 示例支持 low/high/max；该范围不意味着托管 API 或 Vibe 受测支持相同选项。开放权重采用 Mistral Ecosystem Open Weight License，不推断运行端点。 |
| Qwen4 Max（已有实体） | 2026-11-16 厂商正式发布 | [Qwen 发布](https://qwen.ai/blog/qwen4-max)，[Alibaba Cloud API 文档](https://www.alibabacloud.com/help/en/model-studio/qwen4-max)。当前正式 qwen4-max 与历史 preview 区分，原生档 low/high/xhigh；接口别名映射不倒填。Max 是模型名，不是本次推理档。 |
| Step 5（已有实体） | 2026-12-01 厂商正式发布 | [厂商新闻](https://www.stepfun.com/news/step-5)，[原厂正式模型文档](https://platform.stepfun.ai/docs/en/guides/models/step-5) 记载正式 step-5 与预览标识独立、支持 low/medium/high/xhigh/max；实际运行设置留待作者登记。 |
| Gemini 4 Hydrogen（已有实体） | 2026-11-12 发布，API GA | [原厂发布](https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-hydrogen/)，[API 上线记录](https://aistudio.google.com/docs/changelog#11-12-2026)：gemini-4-hydrogen，low/medium/high/xhigh（默认 high）。核验时[原厂停用表](https://aistudio.google.com/docs/deprecations#gemini-4-models)未列此型号停用日期；不据 Helium 后继关系合并。 |
| DeepSeek V4.1 Flash 1214 | 2026-12-14 Web/App/API 更新与独立权重发布 | [原厂更新](https://api-docs.deepseek.com/updates/)，[厂商发布](https://api-docs.deepseek.com/news/news261214/)，[权重](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1214)为 MIT。原 4.1 与1017保持独立。当前 deepseek-flash 服务在核验日对应1214，不是固定1214 API selector；[当前思考模式文档](https://api-docs.deepseek.com/guides/thinking_mode/)原生 low/high/max（默认 high），不据默认或接口映射重填旧实测。 |
| MiniMax-M4 | 2026-12-03 模型发布记录；研究目录 12-04 | [发布记录](https://platform.minimax.io/docs/release-notes/models)、[研究文](https://www.minimax.io/blog/m4)、[研究目录](https://www.minimax.io/blog)、[API 配置](https://platform.minimax.io/docs/api-reference/text-openai-api)。MiniMax-M4 与 MiniMax-M4-Highspeed 分别登记；原生五档 low/medium/high/xhigh/max（默认 max，不关闭思考）。发布文称权重随后开放，不能据该文判定实际开放日期。 |
| GLM-5.4 | 2026-11-23 模型上线，12-02 标准 API 上线 | [厂商更新](https://docs.bigmodel.cn/cn/update/new-releases)、[原厂研究文](https://z.ai/blog/glm-5.4?lang=en)、[API 文档](https://docs.z.ai/guides/llm/glm-5.4)、[ZCode 配置](https://zcode.z.ai/en/docs/configuration)。正式 glm-5.4；API 推荐 max，ZCode low/high/max 是工具范围内设置，不能视为所有协议档位，更不回填历史测次。 |
| Muse Ember 1.1 | 2026-12-07 开发者发布；12-08 研究文 | [厂商发布](https://dev.meta.ai/resources/blog/build-with-muse-ember-1-1)、[研究文](https://research.meta.ai/blog/muse-ember-1-1)、[模型文档](https://dev.meta.ai/docs/muse-ember)、[推理配置](https://dev.meta.ai/docs/reasoning)。独立 muse-ember-1.1，与 muse-ember-1.0 不合并；标准模式六档 minimal/low/medium/high/xhigh/max（默认 max）。历史 Max 只是原选取身份，不导入新测量。 |
| Amazon Ergo | 2026-12-01 开放权重与 Bedrock 发布 | [厂商发布](https://www.aboutamazon.com/amazon-ergo)、[Bedrock 官方模型卡](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-ergo-1-0.html)、[权重原卡](https://huggingface.co/Amazon-FMR/Ergo)。amazon.ergo-1.0，US/Global 跨区域服务分别登记；模型强度固定，low 至 max 参数不改变实际思考，不能虚构五档。 |
| Muse Wonder（原主卡与 high/max 子项） | 2026-10-12 普通 API 与 Muse Code 上线 | [开发者发布](https://dev.meta.ai/resources/blog/build-with-muse-wonder)、[原厂 API 文档](https://dev.meta.ai/docs/muse-wonder)、[推理配置](https://dev.meta.ai/docs/reasoning)。标准 muse-wonder-1.0 六档；普通 max 不是仅订阅渠道 Full，保留原 OpenRouter 端点引用和原注册日。 |
| Gemini 4 Argon（已有实体与旧子项） | 09-30 原公告、10-13 API 上线；12-15 API 停用与路由 | [原厂发布](https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-4-argon/)、[API 生命周期](https://aistudio.google.com/docs/deprecations#gemini-4-models)。旧项目同名 ID 路由到 Carbon，新项目不可调用；保留历史 Argon 实际登记，不能换绑。 |


## 12/16 历史精选覆盖与待核

同一原 31 行，按厂商和原型号名称（不区分字母大小写；不按近似名合并）核对，当前 28 行有唯一精确目录身份；3 行仍不具备确证的完整回退组合：

- Claude Fable 5.2 (max, Default Fallback)
- Claude Opus 5.5 (max, Default Fallback)
- Claude Sonnet 5.5 (max, Default Fallback)

上述原历史行和原始值一律保存；并非模型本身或某个具名 fallback 的官方执行证明，不新增伪造卡或给其他卡继承分数。新增可登记能力选项、发布事件、公开聚合资料按上文独立计数。本轮已更新原稳定实体或家族来源而未删除、合并历史实体；实际 25 张新增/更新模型与 Harness 基/子卡及 8 条公开组合均核对到现有非空品牌图标资产，不另下载、不冒充某次运行身份。

## Astra 标准服务来源观察

源：[AA OpenAI 厂商表](https://artificialanalysis.ai/providers/openai)，[v5.1 口径 12/18 说明](https://artificialanalysis.ai/articles/artificial-analysis-intelligence-index-v5-1)。以下三列取同次核验的同表；任务美元与令牌美元不同。

| 配置 | Intelligence Index v5.1 | USD / task | 分钟 / task |
|---|---:|---:|---:|
| 6.3 max | 61 | 8.06 | 16.6 |
| 6.3 xhigh | 59 | 3.37 | 7.7 |
| 6.3 high | 58 | 2.39 | 5.2 |
| 6.3 medium | 54 | 1.20 | 3.0 |
| 6.3 low | 39 | 0.41 | 1.2 |
| 6.3 persistent（运行模式） | 未列 | 未列 | 未列 |
| 6.2 max / xhigh / high / medium / low（分别五条） | 未列 | 未列 | 未列 |

12/16 有日期精选保留原值，例如 6.3 max 为 64 / 6.13 / 12.2，persistent 为 63 / 18.53 / 23.3；11/29 仍为原历史精选。旧榜未登记精确指标口径，不拿 v5.1 与旧行计算涨跌；未列亦不是零，不代表服务停止。历史区和当前区均只读，独立发布对比预设允许按明示选择另建副本，不覆盖原稿。

## 公开组合／动态路由聚合（非单次实测）

指标为 AA Coding Agent Index v2.1，越高越好；任务成本和耗时越低越好。每条组合是聚合参考而非成员模型分数。具体测次 ID、工具构建、实际端点、未披露成员与回退模型不推断。

| 公开标签 | 指数（原页展示） | 美元/任务 | 平均时间 | 出处 |
|---|---:|---:|---|---|
| Codex + GPT-6.3 Astra Max | 55 | 6.20 | 22.7 分钟 | [原页](https://artificialanalysis.ai/agents/coding-agents/codex) |
| Claude Code + Opus 5.6 Max, Default Fallback | 60 | 10.92 | 1.1 小时（原页舍入） | [原页](https://artificialanalysis.ai/agents/coding-agents/claude-code) |
| Devin Fusion CLI + Opus 5.5 Max + GPT-6 Luna High | 58（整数展示） | 8.75 | 54.9 分钟 | [原页](https://artificialanalysis.ai/agents/coding-agents/devin-fusion-cli) |
| Antigravity CLI + Gemini 4 Neon Xhigh | 59 | 6.86 | 30.5 分钟 | [原页](https://artificialanalysis.ai/agents/coding-agents/antigravity-cli) |
| Claude Code + Sonnet 5.6 Low, Default Fallback | 48 | 0.51 | 12.9 分钟 | [同板原页](https://artificialanalysis.ai/agents/coding-agents/comparisons/claude-code-vs-codex) |
| GitHub Copilot · Fusion max（动态路由） | 60 | 4.13 | 29.8 分钟 | [原页](https://artificialanalysis.ai/agents/coding-agents/copilot-cli) |
| Muse Code + Muse Wonder Full Max | 54 | 未列（非 0） | 33.7 分钟 | [同板原页](https://artificialanalysis.ai/agents/coding-agents/comparisons/antigravity-cli-vs-muse-code) |
| Mistral Vibe + Mistral 5 Flash Max | 43 | 0.67 | 30.3 分钟 | [原页](https://artificialanalysis.ai/agents/coding-agents/mistral-vibe) |

Harness 出处：[OpenAI Codex](https://github.com/openai/codex)、[Claude Code](https://github.com/anthropics/claude-code) 与[模型回退配置](https://code.claude.com/docs/en/model-config)、[Cognition Fusion 09/11 CLI/Desktop 发布](https://cognition.com/blog/local-fusion)、[Antigravity CLI 文档](https://antigravity.google/docs/getting-started/?tab=cli)、[GitHub Copilot Fusion 官方说明](https://docs.github.com/en/copilot/concepts/models/copilot-fusion)、[Muse Code 08/05 CLI early beta](https://dev.meta.ai/resources/blog/build-with-muse-code)、[Mistral Vibe 初代 CLI 2025-12-09](https://docs.mistral.ai/resources/release-notes/2025-12-09-mistral-vibe-release) 及[现行 Vibe Code](https://docs.mistral.ai/vibe/code/overview)。Full 订阅聚合成本未列不是免费或订阅价，历史 54.5 不改；Flash Max 是评测方名义标签，未核托管 API 精确档，不绑定基础卡。动态路由不虚构固定两模型，不把 Fusion max 当成员档位。可精确识别的目录组件才提供内部导航：Opus 5.6 Max / Sonnet 5.6 Low 仅是评测方名义配置，原厂支持该档并不证明实际后备或端点；未核细节保留明示未核。

## 模型参考、端点与用量的区分

OpenRouter 原始目录卡用于路由证据。现有公开榜／矩阵没有可核对到该原始端点的执行身份，因此不将同名模型、代码代理或平台用量记录标成端点实测。相关模型公开参考仍在普通模型 API 端点区可主动展开，原数据及出处保持；非选取真实端点的依据。

另将既有 openrouter-weekly 源的每周 Token 用量放在使用统计：数量不是能力或质量分。这使四张原本只有用量的普通实体不再误进“有评测记录”筛选，并保留原数、单位与出处。具有真实评测的家族仍可查，已有记录中的真实任务耗时、每任务成本及 API 吞吐不一概移除。


## 批次更新与撤销边界

普通单项评测导入没有参评配方签名，不匹配已登记的组合。已有普通批次的撤销也须核当前稳定参评 ID 与成员次序、角色、版本、端点、档位及运行配置：后来改变了参评身份，即便行 ID 和数值相同或中间改动后又改回，也不可用旧批次撤销覆盖该行。其他未冲突字段仍可单独撤回。新撤回记录标明当前判定版本；已封存的旧回执保留原判定与历史内容，读取和深验不会改写用户历史，也不得用旧判定创建新撤回。

本轮开发证据包括原值及来源冷读、受控本地合成库关联/另存/撤销/公示、旧稿保全、独立受控回归。此文不宣称已通过真实浏览器生产端独验，也不包含合成样本库、个人作品、私有端点、运行日志或凭据。
