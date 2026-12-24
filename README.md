<p align="center">
  <img src="public/brand/wildbench-logo.svg" width="410" alt="WildBench-AA · 野榜工作台">
</p>

<h1 align="center">把模型评测表做成可交互的榜单</h1>

<p align="center">
  按预算筛模型，挑两个档位做 PK，或把多项基准排成一张对比海报。<br>
  在本机浏览器里编辑，导出 PNG 发图，留下 JSON 接着改。
</p>

<p align="center">
  <a href="docs/2.0.0-local-delivery.md"><strong>2.0.1 本机运行与 MCP</strong></a>
  &nbsp; · &nbsp; <a href="https://github.com/Elevolting/WildBench-AA/releases/download/v1.1.2/WildBench-AA-1.1.2-win-x64.zip">历史版本 1.1.2 · Windows x64</a>
  &nbsp; · &nbsp; <a href="docs/guide.md">使用指南</a>
  &nbsp; · &nbsp; <a href="#从源码运行">从源码运行</a>
  &nbsp; · &nbsp; <a href="https://github.com/Elevolting/WildBench-AA/releases">版本记录</a>
</p>

[![Studio 单榜工作台，左侧设置榜单标题与指标，右侧按得分展示前十名](docs/images/studio.png)](docs/images/studio.png)

## WildBench-AA 2.0.1

在浏览器里做一张榜，或把单榜、矩阵、图表和素材保存在同一个本机工作库。加入工作库后，Chrome 和 Firefox 可以接着编辑同一份作品。每次写入保留修订记录。未确认的修改可以先下载，再按原操作核对。

- **已有 Windows x64 便携包**　完整解压，双击 `启动野榜.cmd` 使用浏览器模式。要保存到本机工作库或连接 MCP，按包内的 `使用说明.md` 运行 `desk.cjs`。
- **从源码启动工作库**　使用 Node 24，运行 `npm ci`、`npm run build`，再执行 `node .next/standalone/desk.cjs new "/绝对路径/新作品库"`。目录放在程序外。重开同一库时将 `new` 改为 `existing`。
- **加入工作库**　打开启动窗口本次输出的 `Open` 地址，点击「选择本机工作库」，核对库 ID 后点击「加入此工作库」。每个浏览器都要主动加入。

[编辑与恢复](docs/2.0.0-center-and-charts.md) · [本机运行和备份](docs/2.0.0-local-delivery.md) · [连接本机 MCP](docs/2.0.0-local-delivery.md#本机-mcp) · [复建与验收](tests/ordinary-acceptance.md)

### 让助手查榜、改分和出图

本机 MCP 默认只读。绑定指定工作库后，可以按档位查组合、按每任务预算和耗时筛选、对比两个版本，并核对原值与出处。要改分，先用作品 ID 单独授权，再在客户端核对旧值、新值和版本。遇到他人已保存的新版本，需要重新预览。

在作品中心确认发布快照后，可以据此生成组合榜、对照矩阵、增益图和直方图。新作分别在图表库或 Studio 继续编辑。批量导出支持 PNG、CSV、快照 JSON 与可编辑 JSON。失败项和取消项可逐项重试。若只有结果清单没保存，用 `retry_manifest` 核对成品后补写清单。

连接失败时，在终端以 `node mcp.cjs --check` 加上原启动参数做[只读自检](docs/2.0.0-local-delivery.md#连接和导出排障)。连接成功后，`library_info` 会列出程序版本、授权范围、客户端是否支持逐次确认，以及 PNG 使用的浏览器。

### 编辑与导出

- 窄屏上先点顶部「工具」进入作品中心。榜单和作品列表都把标题放在前面，重名时可用短码区分。选中作品后展开「作品 ID」，可复制完整标识供 MCP 核对。
- 在 Studio 单榜中，点「编辑标题」直接改图名，「图表标注」里有水印、副标题和来源。窄屏上单榜的文件操作在「数据与复制」，矩阵的文件操作在「导入与分享」，图表库的扩展操作在「更多工具」。按 Esc 可收起工具区并回到展开按钮。
- 在图表库的排名数值表中打开「外框与画布」，选择指标列，设置小数点对齐和列线，再点「适合内容」。保存后重新打开作品可继续调整列宽。
- 图表库的「可视化编辑」可以在「数据与坐标轴」和「高级 JSON」之间切换。按 Esc 收起未应用的草稿，再次展开可接着编辑。对工作库中已保存的指标柱图，用 Tab 选中柱子、按 Enter 改显示标签或柱色。保存后焦点回到该柱，原始数据保留。
- 在图表库点「导出前预检」，按「100% 原像素」检查文字与边缘。选「看透明 PNG」可以对照棋盘格、浅底和深底。对照底色只用于预览。需要严格对比成图时，请使用相同的浏览器、字体与导出设置。
- 在 Studio 的组合榜中，可以把同名组合的不同档位分别参评。参评 CSV 按当前发布名单导出，完整作品请保存为 JSON。
- 在单榜或多基准对比表里展开批量表格。也可以用 Tab 选中「跳到参评配置」并按 Enter。用「定位参评配置」选成员与档位，按 Tab 移到「编辑分数」，再按 Enter。单榜会定位到该行分数，矩阵会定位到第一项指标。
- 数值格内按 Tab 横移，Enter 下移。输入完成后离开当前格即可提交。保存后，在参评分数格用 Alt + ↑ / ↓ 移动整行，Alt + U 撤销上一步，Alt + P 导出当前 PNG。Alt + Enter 打开向下填充预览，选好终点后再确认。Esc 可以取消预览。
- 在图表库或 Studio 预览下方展开「查看数据表」，可核对对象、指标、单位、方向和原值。矩阵区分 0、缺测和未参评。手动改分会标记该格的公开出处，撤销时一并还原。
- 预览中的缩放和拖动不改变成图。横向单榜和矩阵数值表支持每页 12 行，手机方图按内容长度分页。ZIP 附带页码、行范围、倍率和每张 PNG 的 SHA-256。导出时切换倍率会停止打包。
- 模型库的分类导航位于筛选控件与模型卡之间。用 ↑ / ↓、Home 或 End 选分类，Enter 跳到分类标题，再按 Tab 进入该组。Esc 从详情返回原卡。图表编辑器内按 Esc 可收起未应用的草稿，点「继续编辑草稿」恢复。关闭页面前仍需应用并保存。
- 作品中心的「管理」可新建文件夹或移动作品。目录操作未收到回执时，先点「核对目录」。受保护作品按提示点对应的专用入口。切换工作库会结束之前发起的操作，返回原库后先核对结果再重试。

## 做第一张榜

1. 解压 Windows 便携包，双击 `启动野榜.cmd`，保持启动窗口打开。浏览器访问 [localhost:3000/builder](http://localhost:3000/builder)。便携包自带 Node.js。
2. 进入「自定义工作台」的「单榜排榜」，先点「复制」保留原榜。展开「批量粘贴」，贴入下面的示例，点「覆盖列表」。
3. 用「排名柱图」看分数，再切到「成本前沿散点」。示例里，晴空的两个档位相差 6 分，每任务成本相差 0.30 美元。回到「榜单总览」，把每任务预算上限设为 0.20 美元，榜上会留下山岚和晴空的 low 档。

```csv
模型,厂商,分数,每任务成本（USD）
晴空 (max),甲实验室,92,0.45
山岚 (standard),乙实验室,89,0.20
晴空 (low),甲实验室,86,0.15
```

上表使用演示数据。也可以从 Excel、飞书或 Markdown 表格直接粘贴。做成本榜或耗时榜时，记得选择「数值越低越好」。

## 四种看榜方式

| [总览 · 比较两种档位](docs/images/compare.png) | [Studio · 看多项能力](docs/images/matrix.png) |
|:---:|:---:|
| [![总览对比两款模型的分数、每任务耗时与成本](docs/images/compare.png)](docs/images/compare.png) | [![矩阵把五项推理与科学计算指标归一化后绘成雷达图](docs/images/matrix.png)](docs/images/matrix.png) |
| 在明细表里选 A、B，同时看分数、价格和耗时。 | 设置权重算总分，切换雷达图查看各自强项。 |
| **[图表库 · 对照原始成绩](docs/images/charts.png)** | **[模型卡库 · 找到参评对象](docs/images/catalog.png)** |
| [![图表库的分组柱图并排展示五款模型的四项基准成绩](docs/images/charts.png)](docs/images/charts.png) | [![深色模式下的中国高校卡片，校名下方显示建设类别](docs/images/catalog.png)](docs/images/catalog.png) |
| 从 32 种图型中选样例，换数据或对调分组。 | 按名称、厂商或别名检索，也能选用 147 所高校的校徽。 |

点击图片可查看原图。截图取自内置评测快照和资料库，分数随数据版本而定。野榜工作台由社区独立开发，与评测平台及模型厂商没有官方隶属关系。

## 发图、交数据，还是留底稿

| 用途 | 选择 | 保留的内容 |
|---|---|---|
| 发到文章或演示文稿 | 导出 PNG | 当前图形，可选 2×、3×、4× 和画布比例 |
| 交给同事核算 | CSV 或 Markdown | 本次发布的名单和数据，含可用的计价分母、方向与覆盖数 |
| 让别人复现筛选结果 | 总览 → 发布与筛选 → 下载发布 JSON | 选中的行、顺序、有效的 PK 组合和视图设置 |
| 以后继续编辑 | 单榜完整 JSON 或「导出可编辑矩阵」 | 整份作品，含隐藏行、未入选项、外观及所需的自定义素材 |

**浏览器模式**把作品保存在当前浏览器。图表库的临时编辑随标签页保存，关页前请下载图表 JSON。**本机工作库**把已提交的作品保存在独立目录。升级前先备份工作库，再单独保留尚未提交的浏览器草稿和自行安装的资料包。内置榜分享链接只带榜单引用和显示选项。

[粘贴与计价单位](docs/guide.md#单榜粘贴与图表) · [多基准海报](docs/guide.md#海报与标注) · [保存与恢复](docs/guide.md#保存与恢复) · [高校名录和图源](docs/university-catalog.md) · [自定义图卡示例](docs/images/anime-image-generation-rankings.png)

## 从源码运行

使用 Node.js 24 和 npm。在仓库根目录执行以下命令，启动后打开 [榜单总览](http://localhost:3000/builder)。

```sh
npm ci
npm run dev
```

前端使用 React、Next.js 与 TypeScript。Hono 在本机解析粘贴的表格，内置字体、图标和数据随应用提供。已下载便携版的用户可以跳过源码安装。

<details>
<summary>开发、检查与打包</summary>

前端和 MCP 使用同一组目录查询、作品校验和计分规则。浏览器模式将草稿留在本地。加入工作库后，工作台和获得授权的 MCP 客户端通过同一套存储逻辑读取作品、保存版本和核对回执。

```mermaid
flowchart LR
  UI["总览、Studio、图表库与模型库"] --> Browser["浏览器草稿"]
  UI --> API["本机 Hono 服务"]
  Client["MCP 客户端"] --> MCP["本机 MCP 服务"]
  API --> Works["作品、历史和回执"]
  MCP --> Works
  Works --> SQLite["SQLite 工作库"]
  UI --> Core["共享目录、计分与文档校验"]
  Works --> Core
  MCP --> Core
  UI --> Paper["图表画布"]
  MCP -->|冻结快照| Paper
```

| 位置 | 维护内容 |
|---|---|
| [src/app](src/app) | React 界面、交互和浏览器存储。总览与 Studio 共享[榜单命令](src/app/builder/_leaderboards/use-ranking-boards.ts)和[发布名单规则](src/app/builder/ranking-publication.ts) |
| [src/backend](src/backend) | [工作库与事务](src/backend/work-library)、[MCP 工具与批量导出](src/backend/mcp)及表格导入 API |
| [src/shared](src/shared) | [目录和内置数据](src/shared/catalog)、[榜单查询](src/shared/ranking-query.ts)、[矩阵改分与出处](src/shared/matrix-value-edit.ts)和[图表定义](src/shared/charts/chart-definitions.ts) |
| [src/cli](src/cli) | 本机 MCP 标准输入输出入口 |

工作台按职责组织代码。总览的页面状态和导出设置在[总览模块](src/app/builder/_overview)，总览与 Studio 共用的文件和选择规则在[单榜公共模块](src/app/builder/_leaderboards)。[Studio 单榜](src/app/builder/studio/_ranking)和[矩阵](src/app/builder/studio/_matrix)各自维护编辑会话、保存队列与预览。[卡库](src/app/builder/_catalog)负责查询、列表定位与卡片详情。

排查编辑问题时，单榜从[编辑会话](src/app/builder/studio/_ranking/studio-ranking-session.ts)、[保存队列](src/app/builder/studio/_ranking/studio-ranking-saves.ts)和[字段合并](src/app/builder/ranking-merge.ts)开始，矩阵从[作品会话](src/app/builder/studio/_matrix/studio-matrix-session.ts)开始。排查预览和导出差异时，先核对[单榜图表使用的记录](src/app/builder/_leaderboards/ranking-chart-data.ts)或[矩阵发布计算](src/app/builder/studio/_matrix/matrix-publication.ts)，再检查绘图组件。

需要分别运行时，在一个终端执行 `npm run build:api` 和 `npm run start:api`，在另一个终端执行 `npm run dev:web`。默认由前端将 `/api/` 转发到 `127.0.0.1:31114`。可在两个终端设置相同的 `WILDBENCH_API_PORT` 来更改后端端口。修改后端后重新构建并重启服务。

`npm run build:web` 独立构建静态页面到 `out/`。单独部署时，需支持无扩展名的页面地址，并将 `/api/` 转发到后端。`npm run lint` 检查代码和模块依赖方向，`npm test` 检查导入、并发编辑、图表定义和数据往返。

### 生产运行

```sh
npm run build
npm start
```

完整构建将静态前端、导入 API、工作库、MCP 和运行依赖整理到 `.next/standalone/`。在同平台的 Node 24 环境中，`node server.js` 启动浏览器模式，`node desk.cjs` 配合目录参数启动工作库模式。

Windows x64 便携版自带 Node.js。解压后运行 `启动野榜.cmd`，在浏览器打开启动窗口显示的地址。使用相同的浏览器配置和端口可继续编辑本地作品。

生成 Windows x64 便携包时，请在安装依赖并完成上述构建后使用 PowerShell 7。Node.js 可执行文件旁需有对应的 LICENSE。

```powershell
./scripts/package-windows.ps1 -OutputPath ./WildBench-AA-win-x64.zip -SourceCommit (git rev-parse HEAD) -NodeExecutable (Get-Command node.exe).Source
```

</details>

[设计说明](docs/design-handoff.md) · [使用指南](docs/guide.md) · [项目许可](LICENSE)

## 许可证

WildBench-AA 源代码和项目标识采用 MIT + NO CLAUDE（MITNC-1.0）许可证。第 2 条列明了对 Anthropic 及相关主体的授权限制，再分发及衍生作品须保留该限制。Copyright © 2026 Elevolting。[查看 LICENSE](LICENSE)

内置开源字体 Inter、Newsreader、Noto Sans SC 和 Noto Serif SC 通过 Fontsource 分发，均采用 SIL Open Font License 1.1。

厂商名称与商标归各自权利人所有。内置的 `lobe-*` 图标来自 LobeHub，采用 MIT 许可证，Copyright (c) 2023 LobeHub，许可全文见下方。`si-*` 图标来自 Simple Icons，其图标库采用 CC0。[游戏原图与取色](public/img/builder-providers/game-icon-sources.txt)、[Meme 梗图](public/img/builder-providers/meme-icon-sources.txt)、[厂商标识与柱色](public/img/builder-providers/brand-icon-sources.txt)、[机构原图](public/img/builder-providers/first-party-icon-sources.txt)和[补充的品牌原图](public/img/builder-providers/provider-icon-sources.txt)可查阅每类素材的出处。图表中的来源字段标识所用数据。[LobeHub 许可](https://github.com/lobehub/lobe-icons/blob/master/LICENSE) · [Simple Icons 许可](https://github.com/simple-icons/simple-icons/blob/develop/LICENSE.md)

### Trademarks & Non-Affiliation

- **Source Code**: Released under the [MIT + NO CLAUDE License (MITNC-1.0)](./LICENSE) (`Copyright (c) 2026 Elevolting`).
- **Non-Affiliation**: `WildBench-AA` is an independent, community-built ("野榜") visualization workbench inspired by public AI leaderboard conventions. It is **not affiliated with, endorsed by, or officially connected to** Artificial Analysis, LMArena, OpenRouter, or any model provider.
- **Third-Party Logos**: Vendor marks under `public/img/builder-providers/` are trademarks of their respective owners and are included solely for nominative identification in comparison charts; they are not covered by the MITNC-1.0 license grant.

<details>
<summary>LobeHub icons · MIT License</summary>

~~~text
MIT License

Copyright (c) 2023 LobeHub

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
~~~

</details>
