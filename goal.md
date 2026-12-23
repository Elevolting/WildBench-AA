# WildBench-AA 本机重构与界面优化

**本轮目标**　让用户能在窄屏和桌面上编辑同一份榜单，改列宽、换主题、重开和出图时，文字、格线和数值保持一致。让开发者只需在一个地方维护同一条恢复规则，同时保住跨库隔离、撤销和旧稿兼容。先补验与重构，完成本轮交付检查后再进入 M21。

## 开工与交接

2026 年 12 月 24 日北京时间 04:00 从本机新对话开始。先读 [项目约定](AGENTS.md)、[设计交接](docs/design-handoff.md)、[本地运行](docs/2.0.0-local-delivery.md)、[知识库核验](docs/m20-source-audit.md) 和受影响的源码。原 Vic 已停工。历史文档中的云端安排、开发时长和旧版安装状态不作为本次启动条件。

| 用途 | 版本与位置 | 已知状态 |
|---|---|---|
| 唯一开发树 | 当前目录，分支 `m20-local-rc3`，基于 [M20 R44](https://github.com/Elevolting/WildBench-AA/commit/a9834989067ab18885688ada1aad1409420e8e42) | 已拉取。包内版本仍为 `2.0.0-rc.2`，M20 待补验 |
| M18 对照 | 同级目录 `WildBench-AA-m18-check`，[R71b](https://github.com/Elevolting/WildBench-AA/commit/08e9e7f600600a1c2a7485da2920c0db64b8d921) | 原源码保持不变，单独验收 |
| M19 对照 | 同级目录 `WildBench-AA-m19-check`，[R25c](https://github.com/Elevolting/WildBench-AA/commit/fab4e657c035e112026bc1054ed4efbb71cc0291) | 原源码保持不变，单独验收 |

Vic 回报 R44 在云端通过 1,516 项测试、目录跨库专项、严格类型检查和生产构建。全仓 lint 仍有 42 个错误、8 个警告，涉及 21 个路径。桌面和手机操作、重启回读、真实导出均待本机验证。把本机实测结果与这组记录分开。

按项目锁文件使用 Node 24。各树独立安装依赖、构建、使用不同端口和空白测试库，保留原安装和个人作品。先检查各树自己的启动脚本，正常路径为 `npm ci`、`npm run build`、`node .next/standalone/desk.cjs new "<独立库绝对路径>"`，重启改用 `existing` 并指定同一库。先查 `scripts/desk.cjs` 和生成目录再启动。包管理器生成的目录与源码分开。禁止把生成的目录索引变动误当人工改动。已有工作树无需重新拉取。新的 Git 操作按用户规则另行批准。

## 选型结论与依据

本轮保留 TypeScript、React、Next 静态导出和本机 Hono、SQLite。已有 [前端构建配置](next.config.ts)、[本机服务](src/backend/server.ts) 和 [作品存储](src/backend/work-library/store.ts)。目前没有本机性能数据证明换语言能解决排版问题。下表是本轮决策和重新评估的条件。

| 方案 | 能解决的问题 | 决策条件 |
|---|---|---|
| 现有 React 界面 | 在原交互上直接比较列宽、字形、布局和导出，保留历史作品 | 先测量。类型注解运行时会被擦除，重点看实际计算、渲染次数和布局读取。参见 [TypeScript 类型擦除](https://www.typescriptlang.org/docs/handbook/2/basic-types.html#erased-types) 与 [React 对 Effect 的建议](https://react.dev/learn/you-might-not-need-an-effect) |
| Rust 独立模块或 Tauri + React | 前者适合隔离已测出的重计算，后者可提供桌面窗口和本地能力 | 只有性能剖析指向具体热点或确有桌面集成需求时再做小样。比较同一输入的端到端耗时、内存、结果一致性和安装维护成本。Windows 下 Tauri 使用 WebView2，仍需处理 CSS 与字体。[Tauri 架构](https://v2.tauri.app/concept/architecture/) · [Windows WebView](https://v2.tauri.app/reference/webview-versions/) |
| Flutter + Rust | 自有控件和绘制体系，适合评估独立跨平台客户端 | 需重做现有 DOM 编辑、图表、键盘语义与导出。若以后评估，先以一张带长标题和小数列的可编辑榜单做等价原型，计入 Dart 与原生接口维护成本。[Flutter 架构](https://docs.flutter.dev/resources/architectural-overview) · [原生接口](https://docs.flutter.dev/interop/bind-native-code) |

本轮不新增桌面框架、不迁移数据库、不改作品格式。文件行数和异常捕获数量只用来定位审查点。没有可复现的问题或明确重复规则，保留现有实现。

## 执行顺序

### 1. 先记录未改的基线

在改源码前保留 M20 基线运行包、样例与关键截图。用同一组数据跑三条路径。每条记录动作、预期、实际、首个出现偏差的步骤和对应文件。每个冻结版本各做至少 7 分钟独立真实操作，排除构建、等待和重复计时。记录浏览器、视口、缩放、设备像素比和版本。手机尺寸模拟与真机分列。

- **M18 图表。** 分别修改直方图分箱、子弹图目标、气泡面积与区间带缺口。改样式后保存、重启、重开和真实导出。检查落在边界的值只计一次、缺测不连线。验证高清复制到隔离草稿、透明 PNG、SVG/PDF、批量命名与失败重试。M18 原版曾有 7 项标题夹具问题，单列原版结果。
- **M19 组合。** 同榜加入纯模型 A、工具 H、H＋A 的 max 和 low、H＋B、A→B、B→A。换序、隐藏、筛选和选行分享，检查固定侧对照与增益。再到新库重开副本，核对原稿、角色、档位、真零、缺测和不同口径的拒绝原因。
- **M20 知识库。** 从资料卡查出处，选组合、改值、换图、套外框、保存，在另一浏览器回读并发布到隔离库。对比 11 月 29 日和 12 月 16 日旧稿。检查 Astra 6.3 两种常见拼写、persistent 独立模式、三条未核 Fallback、手改值和清空值。打开历史作品不应改写源分数或借用其他档位数据。

用样例重现后比较预览、PNG、JSON 和适用的 CSV。文件必须打开核对。原版缺陷保留证据，修复只落在开发树。单项受阻时继续其他独立工作，记录待复现项。

### 2. 先做一张表的排版闭环

从图表库排名数值表开始。复现组用短标题和约 50 字符的中英混排标题，单位 ms，列内含 123456、74.375、0 和缺测。把整数位最长与小数位最长的值分在不同行。开关小数对齐，切换无格线、1 px 与 4 px 列线，分别自动适配和手动调整。记录草稿列宽、最终列宽、数值与边框间距、换行和导出尺寸。

**待验证的差异。** [自动适配](src/app/builder/figure-frame-editor.tsx#L366) 取 Canvas 文字宽度、字距、左右内边距再加 1 px。[排名表](src/app/builder/chart-library/rank-view.tsx#L92) 同时取自定义宽度和估算下限，[数字绘制](src/app/builder/figure-frame-render.ts#L50) 还为小数尾部预留空间，[列线](src/app/builder/figure-frame-layout.module.css#L130) 可变。现有下限可能已覆盖偏差。先确认是哪一步发生变化，再决定是否改动。

- 区分字形、内容区、边框盒、原始画布和最终像素。核对 [字体完成时机](https://developer.mozilla.org/en-US/docs/Web/API/FontFaceSet/ready)、[Canvas 文字测量](https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/measureText) 和 [DOM 边框盒](https://developer.mozilla.org/en-US/docs/Web/API/Element/getBoundingClientRect)。复用 [预览观察器](src/app/builder/figure-frame-content.tsx#L91) 和 [PNG 稳定尺寸检查](src/app/builder/chart-library/png-capture-layout.ts#L19)，避免多次取整或随意加像素。
- 桌面 1440 宽检查 100% 和 125% 缩放，390 × 844 检查触控，320 CSS px 检查工具栏重排。每次只改变一个变量。冷字体、热字体各留关键样例。表格需要横向浏览时限制在表内，保住列名和操作入口。参考 [W3C 回流要求及表格例外](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html)。
- **通过条件**　自动适配连续点两次不再改变宽度。保存重开后列宽和小数对齐不漂移。相同纸张和输出倍率下，导出尺寸、内容及边界不随编辑窗口变化。没有文字压线、裁字、无关页面横滚或导出控件残影。超长标题按约定换行。

### 3. 收拢重复规则，再修真实交互

| 审查点 | 第一项改动与验证 |
|---|---|
| [恢复判定](src/backend/work-library/store.ts#L104) 与 [路由反馈](src/backend/work-library/routes.ts#L115) | 先列出 10 种恢复判定用到的来源、库、版本证明及错误码。挑两种确实同义的分支试合并，保留错误优先级。双来源图和区间图的证明逻辑各自保留。覆盖同库、异库、无效文档、历史还原。解析失败不得放行写入 |
| [目录会话](src/app/builder/studio/use-work-folders.ts#L47) | 把可直接计算的展示值与网络同步分开。保留提交后绑定的访问身份和过期回执检查。复测 A→B→A 旧按钮零写、新按钮仅写一次、迟到回执不改新库。检查缓存不可用和内容损坏能否区分。复跑 `node --test tests/m20-work-folder-lease-regression.test.mjs` |
| [身份绑定](src/backend/work-library/evaluation-changes.ts#L160) 与 [批次撤销](src/backend/work-library/evaluation-ledger.ts#L118) | 旧批次撤销只让未冲突行 85 回到 82，后来登记的新组合保持 0。身份改去再改回仍要拒绝旧撤销。重复递交不增版本，丢回执先只读查证 |
| [界面样式](src/app/builder/builder.module.css) | 以数值表、模型选择器和工作目录为首批。统一字重、行高、控件高度、间距和焦点边框。按功能迁出实际重复的规则。保留 AA 风格、双库联动、图表独立主题和减少动效。暗色工作台导出“AA 经典白”仍是白底 |

每次只改一条行为链。用相同输入回放，确认确实减少维护点，避免用统一大函数遮蔽差异。举例来说，新增一种恢复来源时，开发者应该能指出哪一处决定准入、哪一处只负责呈现错误，测试能在遗漏错误映射时失败。

性能复测固定浏览器、库、筛选词和视口。清空模型搜索、切组和图表重排各先预热一次，再在改动前后各测五次从输入到第二个动画帧的耗时，保留原始值和中位数。另记录正确结果首次出现的时刻、焦点和选中档位，避免把提早显示空列表计为提速。若同条件结果变慢，结合浏览器性能记录区分脚本、布局和绘制后再改。

### 4. 交付判断和 M21 入口

- 每个实证问题留一组修前、修后材料，注明入口、原值、断言、文件名及尚未覆盖的情况。复用未改变的验证结果。执行本轮适用的类型、测试与 lint，比较新增诊断和历史遗留。生产交付按项目规则运行 `npm run lint`、`npm run build` 并检查构建产物。记录未通过的命令和影响。
- 先完成表格闭环、恢复和撤销保护、真实入口补验与样式回归，再推进 M21。若有未解决的跨库写入、旧稿损坏或导出错误，优先修复。只读打开、导出和取消均不增加作品版本。
- M21 的第一条路径是只用键盘和可访问名称找到 H＋A 的指定档位，重排后选中原对象、编辑、撤销、导出并回到原焦点。沿用稳定实体 ID，后续再扩展到其余入口。M22–M24 保留原规划。
