<p align="center"><img src="public/brand/wildbench-logo.svg" width="512" alt="WildBench-AA · 野榜工作台"></p>

[![MIT License](https://img.shields.io/badge/license-MIT-8842fd?style=flat-square)](LICENSE)

把一张模型测评表做成可分享的榜单。粘贴数据，在左栏调整指标、权重和配色，右栏即时预览，再导出图卡或保留可继续编辑的数据。

[![Anime Image Generation Rankings 自定义榜单示例，展示模型图标、柱内分数和分行显示的档位](docs/images/anime-image-generation-rankings.png)](docs/images/anime-image-generation-rankings.png)

*自定义榜单展示示例。图中名称和分数由制图者提供，点击可查看原图。*

## 1.1.1-dev · 从榜单选择到对比

在总览的排名明细中，分别点两行的 **A** 和 **B**。底部会显示已选模型、档位与厂商，点「打开 PK」即可对比。把已选项移到另一侧会交换两项。筛选暂时隐藏其中一项时，选择栏会标出「当前范围外」，放宽筛选后可以继续对比。返回榜表或刷新页面，已选项仍会保留。

手机总览将「发布与筛选」收在摘要下方，收起时显示当前项数和总数。模型卡库的历史评测卡展示 Open LLM Leaderboard v2 快照中的平均分，点击卡片可核对对应版本、评测精度和分项成绩。高校卡只显示校名和建设类别。

## 1.1.1-dev · 单榜粘贴与图表

在总览或 Studio 粘贴单榜时，带表头的数据需要模型名、厂商和分数三列，可以调整列序。数字格式同时用于分数、成本和耗时。默认的「小数点」将 `5,295` 读作 5295，「小数逗号」将 `95,6` 读作 95.6。用逗号分列时，含逗号的数值写成 `"95,6"`。从电子表格粘贴制表符，或使用带表头的分号 CSV 时，可以直接写 `95,6`。

使用非标准指标名时，可在粘贴区选择源分数列。例如从 `model,provider,browser` 导入 LiveBench 的 `browser` 分数，覆盖前先选择新指标的优选方向。界面会列出未导入的额外列，同指标追加仍可直接进行。出错提示按粘贴原文给出行号，带引号的跨行记录会显示行范围。

Studio 导出的单榜 CSV 和 Markdown 在分数表头注明「数值越低越好」或「数值越高越好」。在另一张榜中覆盖粘贴，耗时等指标会恢复源表的排序方向。带方向标记的原生表格使用导出的数字格式，`1.234` 始终表示一点二三四。旧版导出表没有方向标记，跨指标覆盖时请先选择优选方向。同指标旧表及普通 `model,provider,score` 模板沿用当前方向。

| 入口 | 新图 | 适合查看 |
|---|---|---|
| Studio 单榜 | 得分分布、厂商得分点阵、预算覆盖 | 各分数段有多少项、同一厂商的配置各得多少分，以及给定预算能覆盖多少项报价 |
| Studio 多基准对比表 | 评测覆盖、名次分布、双指标权重敏感性 | 各项评测的参评数与已测数、各列名次，以及两项指标的相对权重怎样改变榜首 |
| 图表库 | 经验累计分布、指标秩相关、三元构成图 | 阈值以下（含阈值）的配置占比、两列的排序一致性、输入／推理／回答三类 Token 的构成 |
| 图表库 → 能力与基准 | 评测版本并排 | 同一 OCR 模型在 OmniDocBench v1.5、v1.6_full 的各指标原值、指标定义和来源 |

Studio 的完整单榜 JSON 会保存当前图型、预算上限和分数单位。预算图沿用原表计价分母，可分别取每任务预算或每百万 Token 的报价门槛。厂商点阵使用同一分数刻度，PNG 包含当前发布名单中的全部配置。图表库的四个新图型均可编辑、导出 PNG 和下载 JSON。修改内置样例的原始测量后，图上显示「数据已编辑」及原始出处。[OCR v1.5 原表](https://github.com/opendatalab/OmniDocBench/blob/59b103c4b47d3a01fada83491585d6512a40c0bc/README.md#end-to-end-evaluation) · [OCR v1.6_full 原表](https://github.com/opendatalab/OmniDocBench/blob/3b9b0bb6c778fff2a28c9123e2616443f1888296/README.md#end-to-end-evaluation)

## 1.1.1-dev · 中国高校校徽

在「模型卡库 → 模型库」的类别选择「中国高校」，可以按 985、211 或双一流筛选。模型卡库、厂商与图标库和 Studio 的高校卡片均分两行显示校名和建设类别。中文简称、英文标识和已收录的曾用名可在详情中查看，也可直接用于搜索。Studio 选中高校时可自行录入本榜的数值，预览和导出的图卡都使用本地校徽。

图标库的 147 所高校沿用教育部第二轮“双一流”名单的顺序。点击校徽可在当前屏幕查看大图和图标设置，关闭后可从原来的学校继续浏览。开发版与正式版并排安装，本地开发版启动器默认使用 [localhost:31111/builder/models](http://localhost:31111/builder/models)。[名单、计数和图源说明](docs/university-catalog.md)

## 1.1.0 · 跨榜编辑、发布与作品恢复

- **编辑与撤销**。两个标签页可以各自选榜。Studio 按作品及行保存分数和成本，按 Enter 或 Tab 提交，按 Esc 取消。隐藏行在总览修改成本后仍然隐藏。撤销本人操作时会保留其他标签页写入的字段。
- **排榜与发布**。加权排序使用未舍入的数值，图上同时显示已测指标数和参与计分的指标数。发布前可确定范围、顺序和 Top N。手改数据带有编辑标记，围绕旧测量计算的置信区间保留在原始记录中。
- **筛选与 PK**。总览可按每任务预算、耗时和 API 状态筛选，直接从表格选择两个档位。内置榜的分享链接能在另一个浏览器中恢复筛选和 PK 配置。
- **作品文件**。Studio 的「导出可编辑矩阵」可以带走矩阵、权重、模型配色和海报参评名单。导入作品或 1.0.6 的矩阵冲突恢复文件会打开独立副本。手机上点「预览」可定位图卡，点「编辑」可回到刚才的字段。

## v1.0.6 · 工作台精修、全站暗黑模式与双库全量同步

- **自定义工作台（`/builder/studio`）**：
  - **单模型行内显隐**：单榜排榜与多基准对比表每行新增眼睛开关，可随时隐藏不需要展示的模型（数据保留在表中置灰，预览与 PNG/CSV/Markdown 导出自动跳过），并支持一键「全部显示」。
  - **表头直接行内改名**：单榜的分数/成本列、多基准矩阵的任意基准表头均可直接在表格顶部修改，右侧图表与海报即时联动。
  - **多表合一海报升级**：支持 `w/ Tools`（增强/带工具）双层叠柱、柱内白底 Logo 徽章、圆角药丸基准标题与左上横向色块图例，一键切出发布博客级多基准对比海报。
  - **档位选择器重做 & 柱条拖拽排序**：单行模型名搭配紫色胶囊档位浮层（支持推理档位、思考模式、本榜复用与自定义输入）；单榜支持直接拖动柱子调整顺序并带浮影与紫色落点指示线。
- **全站视觉、切换动效与暗黑模式**：
  - 顶栏新增全局 **`月之暗面` / `阳之亮面`** 主题切换（中性碳黑阶梯层级，白底 Logo 底座清晰可读，且图卡主题与 PNG 导出完全独立——暗黑界面下导出 `AA 经典白` 仍为纯白大图）。
  - 全站切换统一接入克制的 `160–190ms` 平滑过渡动效（支持 `prefers-reduced-motion`，导出阶段自动静音防抖）。
- **模型卡库与厂商图标库（`/builder/models`）**：
  - 精简为 **`模型库` · `厂商与图标库` · `评测记录`** 三大视图，去除冗余标签与空占位；双库实现多分类自动同步（覆盖 361 家厂商、0 缺标、0 重名），支持任意厂商与模型直接修改简介/别名，并可在厂商详情一键「查看旗下模型」。
  - 补齐 Google 视觉生态（Nano Banana / Google Flow / Google AI Studio）、主流音频模型（MOSS-TTS / GPT-SoVITS / F5-TTS / ChatTTS / Kokoro / Suno / Udio 等），并新增 **`订阅与 Coding Plan 渠道`** 分类，完整收录 61 个国内外主流订阅渠道与 95 个 Agent Harness / IDE。

> 设计规范与防回归护栏见 [docs/design-handoff.md](docs/design-handoff.md)。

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
npm ci
npm run dev
```

打开 [localhost:3000](http://localhost:3000)，首页会进入榜单总览。选择「自定义工作台」后，可以从预设开始，也可以粘贴自己的表格。依赖安装完成后，内置数据、图标和字体均可在本机离线使用。

## 工作台里有什么

| 场景 | 可以怎么用 |
| --- | --- |
| 双栏 App-Shell Studio | 左栏改数据，右栏看结果。单指标榜单有 15 种视图，多指标矩阵有 17 种，共 32 种。 |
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

## 开发与检查

React 前端负责编辑、预览、导出和保存作品。粘贴单榜或矩阵时，前端将表格和相关设置发送到本机 Node.js 服务。后端用 Hono 校验输入并返回解析结果，不保存作品。等待期间切榜或改动粘贴内容，过期结果会被丢弃。更换浏览器配置、地址或端口前，请先导出要继续编辑的作品。

```mermaid
flowchart LR
  UI["总览与 Studio"] -->|提交表格| API["本机导入 API"]
  API -->|返回结果或待选列| UI
  UI -->|校验并合并| Store["浏览器作品库"]
  UI -->|读取定义| Shared["共享类型与校验规则"]
  API -->|读取定义| Shared
```

| 位置 | 维护内容 |
|---|---|
| [src/app](src/app) | React 界面、交互和浏览器存储。单榜的编辑合并、跨标签页写入锁和粘贴面板各自独立 |
| [src/backend](src/backend) | 本机 HTTP 服务、单榜和矩阵导入。接口位于 `/api/v1/rankings/import` 与 `/api/v1/matrices/import` |
| [src/shared](src/shared) | 数据结构、校验、[图表类型和分类](src/shared/charts/chart-definitions.ts)。两端共同使用，无需导入界面或服务端模块 |

需要分别运行时，在一个终端执行 `npm run build:api` 和 `npm run start:api`，在另一个终端执行 `npm run dev:web`。默认由前端将 `/api/` 转发到 `127.0.0.1:31114`。可在两个终端设置相同的 `WILDBENCH_API_PORT` 来更改后端端口。修改后端后重新构建并重启服务。

`npm run build:web` 独立构建静态页面到 `out/`。单独部署时，需支持无扩展名的页面地址，并将 `/api/` 转发到后端。`npm run lint` 检查代码和模块依赖方向，`npm test` 检查导入、并发编辑、图表定义和数据往返。

## 生产运行

```sh
npm run build
npm start
```

完整构建将静态前端、导入 API 和运行依赖整理到 `.next/standalone/`。将整个目录复制到另一台同平台、装有兼容 Node.js 的机器，在目录内执行 `node server.js` 即可启动。

Windows x64 便携版自带 Node.js。解压后运行 `启动野榜.cmd`，在浏览器打开启动窗口显示的地址。使用相同的浏览器配置和端口可继续编辑本地作品。

在 Windows x64 上从当前提交构建便携包，先运行 `npm ci` 和 `npm run build`，再用 PowerShell 7 生成 ZIP 文件。

```powershell
./scripts/package-windows.ps1 -OutputPath ./WildBench-AA-win-x64.zip -SourceCommit (git rev-parse HEAD) -NodeExecutable (Get-Command node.exe).Source
```

## 许可证

WildBench-AA 源代码和项目标识采用 MIT 许可证。Copyright © 2026 Elevolting。[查看 LICENSE](LICENSE)

内置开源字体 Inter、Newsreader、Noto Sans SC 和 Noto Serif SC 通过 Fontsource 分发，均采用 SIL Open Font License 1.1。

厂商名称与商标归各自权利人所有。内置的 `lobe-*` 图标来自 LobeHub，采用 MIT 许可证，Copyright (c) 2023 LobeHub；其许可条款与本项目 LICENSE 中的 MIT 条款相同。`si-*` 图标来自 Simple Icons，其图标库采用 CC0。[游戏原图与取色](public/img/builder-providers/game-icon-sources.txt)、[Meme 梗图](public/img/builder-providers/meme-icon-sources.txt)、[厂商标识与柱色](public/img/builder-providers/brand-icon-sources.txt)、[机构原图](public/img/builder-providers/first-party-icon-sources.txt)和[补充的品牌原图](public/img/builder-providers/provider-icon-sources.txt)可查阅每类素材的出处。图表中的来源字段标识所用数据。[LobeHub 许可](https://github.com/lobehub/lobe-icons/blob/master/LICENSE) · [Simple Icons 许可](https://github.com/simple-icons/simple-icons/blob/develop/LICENSE.md)

## Trademarks & Non-Affiliation

- **Source Code**: Released under the [MIT License](./LICENSE) (`Copyright (c) 2026 Elevolting`).
- **Non-Affiliation**: `WildBench-AA` is an independent, community-built ("野榜") visualization workbench inspired by public AI leaderboard conventions. It is **not affiliated with, endorsed by, or officially connected to** Artificial Analysis, LMArena, OpenRouter, or any model provider.
- **Third-Party Logos**: Vendor marks under `public/img/builder-providers/` are trademarks of their respective owners and are included solely for nominative identification in comparison charts; they are not covered by the MIT license grant.
