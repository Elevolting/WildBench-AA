<p align="center"><img src="public/brand/wildbench-logo.svg" width="512" alt="WildBench-AA · 野榜工作台"></p>

[![MIT License](https://img.shields.io/badge/license-MIT-8842fd?style=flat-square)](LICENSE)

把一张模型测评表做成可分享的榜单。粘贴数据，在左栏调整指标、权重和配色，右栏即时预览，再导出图卡或保留可继续编辑的数据。

[![Anime Image Generation Rankings 自定义榜单示例，展示模型图标、柱内分数和分行显示的档位](docs/images/anime-image-generation-rankings.png)](docs/images/anime-image-generation-rankings.png)

*自定义榜单展示示例。图中名称和分数由制图者提供，点击可查看原图。*

## dev · 1.0.5-dev-202612012354

- 模型卡库默认打开「对象目录」。模型按主要用途归类，Agent、Harness、SDK 与平台分别列出。默认模型范围为厂商发布和公司后训练；切到「全部模型（含社区微调）」可查完整对象库。「发布史」从 GPT-3.5 的 ChatGPT 研究预览开始。「评测记录」保存原始成绩和配置。「API 端点」保留服务费率和路由别名。同一个模型的普通、批处理和免费端点可在模型卡内展开。
- 支持按厂商、按日期浏览和侧栏快跳。推理档位作为子卡；不同规模和正式版本各自成卡，可分别选择 Qwen3.5-9B、Qwen3.5-9B-Base 和 Qwen3.8-27B。模型卡统一展示厂商的产品名称，并保留实际仓库和 API 标识用于搜索。[Qwen3.5-9B 官方模型卡](https://huggingface.co/Qwen/Qwen3.5-9B) · [Qwen3.8-27B 官方模型卡](https://huggingface.co/Qwen/Qwen3.8-27B)
- 有可追溯派生关系的模型可同时显示发布方与基座发布方标识。历史库中有 1,509 个仓库查到基座依据，详情列出基座、已核实的中间仓库及来源链接。缺独立标识的历史仓库会显示 Hugging Face 来源标并保留作者名。Cognition 的 SWE-2、SWE-2.1 和 SWE-2 Flash 可在「只看已核实的公司后训练」找到。[SWE-2 训练说明](https://cognition.com/blog/swe-2) · [SWE-2 Flash 训练说明](https://cognition.com/blog/swe-2-flash)
- 历史库收录 2,824 个不同的 Hugging Face 模型仓库。固定快照中的 4,576 条原记录按可用性、标记状态、完整成绩和修订号筛选，同一仓库留一条评测。每张卡列出精度、修订、六个基准及榜单平均分。另有发行方模型卡和实测表、323 条 SWE-bench 提交记录，以及 2026-12-01 OpenRouter 全输出模态目录中的 730 个不同端点；卡内按来源展示上下文、模态、登记日期与对应计价单位。[历史评测数据](https://huggingface.co/datasets/open-llm-leaderboard/contents/tree/9c09a7cae43334062a82cb164f2ef255013dafa2) · [SWE-bench 官方榜单](https://www.swebench.com/) · [OpenRouter 模型目录](https://openrouter.ai/api/v1/models?output_modalities=all)
- 文档区分别收录 OCR 模型与解析工具。「评测记录」中可查看 OmniDocBench 的 41 个参评系统及其综合分，以及文本、公式、表格和阅读顺序分项，保留原指标方向。[OmniDocBench 官方成绩表](https://github.com/opendatalab/OmniDocBench/blob/3b9b0bb6c778fff2a28c9123e2616443f1888296/README.md#end-to-end-evaluation)
- 模型展示采用指定的系列标识：Anima、WAI 和 Illustrious 使用 Civitai，Z-Image 与 Wan 使用 Qwen，NovelAI 使用笔尖标识，LTX 使用产品标识。卡内保留发布方和资料来源。娱乐库可选 29 款二游，也能搜到《我的世界》、滚木、奶蛙。
- 单榜可直接拖动柱条、标签或排序列表调整展示顺序。手动顺序随榜单保存并写入 JSON，可随时恢复按分排序。矩阵数据表的操作按钮随面板宽度换行。

在「自定义工作台 → 榜单预设 → 图像生成」选择 **Anime Image Generation Rankings**，即可从制图者的 29 项二次元生图榜开始编辑。预设保留各模型的分数、厂商和档位，Z-Image-Turbo（Anime）为 48 分。原有的 11 项占位模板也可单独选用。

榜单总览的「全部」和「精选配置」现在会画出所有符合条件的模型。总览、图表库和工作台的页面导航与工具分行显示，手机上点「工具」即可展开操作。导出榜单 JSON 时会带上本榜的厂商自定义色，重新导入后仍可单独修改厂商色或某一行的颜色。

在单榜或多基准矩阵中点「编辑模型」，可搜索当前榜单中的模型或 Agent。胶囊左侧是带 4 px 模型色边框的 Logo，右侧是全名。点选后即可在卡内修改分数、档位等字段。

厂商字段也做成了一枚胶囊。点右侧箭头，按分类、名称或别名选厂商、Agent 工具和品牌，也可以在名称处直接输入。模型和厂商选择器每页显示 12 项，搜索覆盖全部候选。图标库中选定品牌后可以修改简介或别名，也能更换 Logo 或代表色。批量录入仍可使用原有表格和粘贴入口。[下一版开发方向与验收用例](docs/next-dev.md)

| 想做的图 | 在工作台中怎么设置 |
| --- | --- |
| 在完整榜单里标出两代模型的变化 | 从「单榜排榜 → 样式与画布 → 代际箭头」选择旧版和新版。手绘紫色箭头从旧版划向新版，起收笔渐细，预览和 PNG 使用同一条弧线。支持竖向和横向排名；Top N 同时包含两端时才显示。 |
| 一张总览搭配四张分项图 | 进入「多基准对比表 → 多表合一海报」，点「总览＋分项」，选择总览指标和分项列数。总览占据整行，其余指标各显示一次。 |
| 两代主推模型与其他模型跨领域对比 | 在同一海报点「四列领域对比」，再到「标题与样式」选择「配色：主模型蓝 / 对照版本绿」并指定两个模型。每个领域独立成图。可以分别开关柱顶 Logo、柱底 Logo 与柱底模型名。 |
| 每个领域由不同的模型或 Agent 参评 | 点领域卡上的「参评对象」，从已有行中勾选、从库中选 Agent 或新建自定义条目。可以只给该领域添加对象和分数；从名单移除会保留原始数据。「默认全部」恢复全表参与。 |
| 查找具体版本的模型卡 | 顶部「模型卡库」对应 `/builder/models`。可按类别、名称、版本或评测搜索。详情内可查看原始资料、切换思考档位、编辑用途和简介。简介编辑保存在当前浏览器，内置卡可恢复默认。 |
| 按厂商或模型自定义配色 | 卡片详情显示色样、Hex 和颜色来源。厂商目录有代表色时直接使用，缺少已知代表色的条目标为「通用色」。可给同厂商的不同模型分别设色，在各榜的「按厂商色」模式下复用。也能单独覆盖本榜某一行；重置后恢复当前方案。海报支持仅保留两个主角各自的颜色，其余淡灰。 |

四列决定一行放几张领域卡。每张矩阵支持最多 200 个参评对象、64 个指标；单个领域的名单较长时，竖柱在卡内分行，沿用该领域的同一数值尺度。隐藏模型名后，短编号可和图例对照。PNG 导出包含每一行柱子。名单里可直接编辑本领域的分数，空白表示未测，0 是有效分数。

启动后可直接访问 `/builder/studio/progression` 或 `/builder/studio/poster`。箭头选择、领域名单与海报样式都随对应草稿保存在当前浏览器。

## 1.0.4 更新要点

- 模型库和图标库可以分别搜索。新增二次元游戏与 Meme 分类，收录《少女前线》初代、原神、奶蛙等图标，滚木提供两种图案。
- 模型名称和思考档位分行排版，支持自定义档位。副标题两段都能单独编辑，支持英文和自动计数。
- PNG 可独立选择长宽比和 2×、3×、4× 清晰度，默认高清 3×。首次导出会等待字体就绪，长榜水印跟随完整绘图区。
- JSON 备份保留所有模型和录入顺序。即使预览选了 Top 5，仍能导出并恢复整榜。两个标签页同时编辑时，单榜会合并互不冲突的字段，遇到冲突或存储空间不足时可下载未保存稿。矩阵草稿也支持冲突恢复。
- 总览、领奖台和 Markdown 采用相同的并列名次。旧版 Arena 草稿升级后保留手改数据，投票数、置信区间不参与综合评分。PK 按副轴单位显示毫秒、Token 或对应货币。
- 在总览或 Studio 用粘贴数据覆盖榜单时，来源会切换为自定义。图标库遇到损坏记录会保留原文，提供下载；新增同名图标时会提示编辑现有条目。

## 快速开始

在项目根目录运行以下命令。本项目使用 Node.js 24 和 npm 完成构建验证。

```sh
npm install && npm run dev
```

打开 [localhost:3000](http://localhost:3000)，首页会进入榜单总览。选择「自定义工作台」后，可以从预设开始，也可以粘贴自己的表格。依赖安装完成后，内置数据、图标和字体均可在本机离线使用。

## 工作台里有什么

| 场景 | 可以怎么用 |
| --- | --- |
| 双栏 App-Shell Studio | 左栏改数据，右栏看结果。单指标榜单有 12 种视图，多指标矩阵有 14 种，共 26 种。 |
| AA 模型效率 | 在 29 个模型中选定对比对象，在同一张卡上切换每任务成本、耗时和输出 Token，观察同等智能指数下的效率差异。 |
| OpenRouter 周流量 | 在周流量和份额之间切换。2026-11-29 当周为实测快照，前六周为趋势插值。 |
| Pass@1 vs Cons@N | 双层增益柱图将单次作答分数与多数投票或工具辅助后的分数画在一起，读出同一模型的增量。 |
| 预设与数据来源 | 32 个榜单预设和 23 个发布／自定义矩阵预设，含 2026 年 11 月 AA、LMArena、OpenRouter 快照及可替换的演示数据。读图时可查看来源和指标说明。 |
| 模型与图标 | 模型库按类别搜索名称，自定义模型可跨榜复用。图标库单独收录厂商、工具、29 款二次元游戏和独立的 Meme 分区。奶蛙使用梗图头像，滚木可在棍母和皇室战争卡图之间切换。自选图标随浏览器保存，用于预览与 PNG。 |
| 二次元与娱乐 | WAI v1–v17 使用独立的待填分矩阵，娱乐命名有单独模板。选中模型后填入自己的观测或评分。 |
| 字体 | 工具栏可切换「AA 榜单」「编辑衬线」「现代无衬线」。字体随软件离线提供，切换结果也用于 PNG。 |
| 名称与档位 | 点模型名右侧的档位按钮，选择推理档位、思考模式或本榜常用档位，也可以输入自定义档位。图表会将档位放在独立次行。 |
| 图卡副标题 | 两段分别设置，可填中英文自由文本、调用指标或来源、选择自动数量，也可以留空。自定义文字中的 `{n}` 随展示数量更新。 |
| 水印 | 在「样式与画布」里设置水印文字与顶部左、中、右位置。水印跟随完整绘图区，长榜滚动和 PNG 导出使用相同的对齐方式。 |
| 导出 | PNG 默认使用图卡原比例和高清 3×。工具栏可独立设置 2×、3×、4× 清晰度，以及 16:9、4:3、1:1、3:4、9:16 或自定义比例。指定比例时用背景色补边，保留完整图卡。下载和复制图片共用设置。Markdown、CSV 和 JSON 也可单独导出。 |

## 生产运行

```sh
npm run build
npm start
```

构建会把服务端入口、静态资源和厂商图标整理到 `.next/standalone/`。将整个目录复制到另一台同平台、装有兼容 Node.js 的机器，在目录内执行 `node server.js` 即可启动。

## 许可证

WildBench-AA 源代码和项目标识采用 MIT 许可证。Copyright © 2026 Elevolting。[查看 LICENSE](LICENSE)

内置开源字体 Inter、Newsreader、Noto Sans SC 和 Noto Serif SC 通过 Fontsource 分发，均采用 SIL Open Font License 1.1。

厂商名称与商标归各自权利人所有。内置的 `lobe-*` 图标来自 LobeHub，采用 MIT 许可证，Copyright (c) 2023 LobeHub；其许可条款与本项目 LICENSE 中的 MIT 条款相同。`si-*` 图标来自 Simple Icons，其图标库采用 CC0。[游戏原图与取色](public/img/builder-providers/game-icon-sources.txt)、[Meme 梗图](public/img/builder-providers/meme-icon-sources.txt)、[厂商标识与柱色](public/img/builder-providers/brand-icon-sources.txt)、[机构原图](public/img/builder-providers/first-party-icon-sources.txt)和[补充的品牌原图](public/img/builder-providers/provider-icon-sources.txt)可查阅每类素材的出处。图表中的来源字段标识所用数据。[LobeHub 许可](https://github.com/lobehub/lobe-icons/blob/master/LICENSE) · [Simple Icons 许可](https://github.com/simple-icons/simple-icons/blob/develop/LICENSE.md)

## Trademarks & Non-Affiliation

- **Source Code**: Released under the [MIT License](./LICENSE) (`Copyright (c) 2026 Elevolting`).
- **Non-Affiliation**: `WildBench-AA` is an independent, community-built ("野榜") visualization workbench inspired by public AI leaderboard conventions. It is **not affiliated with, endorsed by, or officially connected to** Artificial Analysis, LMArena, OpenRouter, or any model provider.
- **Third-Party Logos**: Vendor marks under `public/img/builder-providers/` are trademarks of their respective owners and are included solely for nominative identification in comparison charts; they are not covered by the MIT license grant.
