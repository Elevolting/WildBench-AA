# WildBench-AA 2.0.0 设计与交互规范

本文维护工作台的页面职责、视觉系统、动效和目录一致性规则。修改组件前先核对共用样式和图卡的独立主题。

---

## 1. 产品信息架构（IA）与页面职责

| 路由 | 页面名称 | 核心职责 |
|---|---|---|
| `/builder` | 榜单总览 | 浏览与切换预设榜单、排序/柱状图交互、快速导出 PNG |
| `/builder/charts` | 图表库 | 浏览 AA / 基准多维图表（按模型 / 按测评榜单切换、每柱顶部带品牌 Logo 与底部斜排模型名）、可视化编辑与 JSON 导入导出 |
| `/builder/studio` | 自定义工作台 | 单榜排榜 / 多基准对比表编辑、行内单行模型名 + 浮层档位选择、实时拖拽排序、多视图切换与高分 PNG 导出 |
| `/builder/models` | 模型卡预设库 | 3 个清晰顶层视图：**`模型库`** · **`厂商与图标库`** · **`评测记录`** |

### 1.1 模型库与厂商库对齐分类
两库通过 `src/app/builder/provider-capsule-picker.tsx` 中的 `providerCategoryByModelCategory` 自动双向同步：

- **模型库大类（`objectTypes`）**：
  1. **模型**：语言与多模态模型、编程模型、图像生成模型、二次元图像模型、视频生成模型、音频与语音模型、文档与 OCR 模型、向量与重排模型、结构化决策模型
  2. **Agent 与软件工具**：Agent 产品、CLI 与 Harness、Agent SDK、Agent IDE 与平台、文档解析工具
  3. **订阅与套餐**：订阅与 Coding Plan 渠道（`coding-plans`，覆盖 Magpie 社区注册表主流国内外订阅与渠道）
  4. **娱乐与自建**：娱乐整活、自建模型
- **厂商与图标库分类（`PROVIDER_CATEGORIES`）**：
  `基础大模型` · `图像与视频` · `音频与语音` · `编码与 Agent` · **`订阅与套餐`** · `推理与云平台` · `硬件与消费电子` · `二次元游戏` · `其他游戏` · `Meme 梗图` · `自定义与已修改`
  - 规则：**多模态大厂自动同步到其拥有模型的全部对应分类**（如 `OpenMOSS` 同时出现在基础大模型、图像与视频、音频与语音），专精厂商排前、同步派生厂商排后；`全部` 视图严格去重只显示一次。
  - 交互打通：在「厂商与图标库」选中任意厂商，编辑器顶部直接提供 **`查看旗下模型`** 一键跳转回「模型库」并按该厂商筛选。

---

## 2. 防 GPT 乱来铁律（Hard Guardrails）

任何后续改动**严禁**踩以下红线：

### 2.1 严禁防御性垃圾文案与冗余 Tab
- **禁止**显示或加回 `一手资料卡`、`参考资料卡`、`名称预设`、`自定义版本位`、`娱乐预设` 等内部来源分级标签。
- **禁止**显示空字段占位（`版本：未记录`、`用途：未记录`、`来源：未提供来源链接`）——无值直接不渲染。
- **禁止**在 UI 中暴露原始 `.txt` 版权/归属免责声明链接（如 `entertainment-attributions.txt`）。
- **禁止**将「模型卡预设库」拆回 `对象目录 / 发布史 / 评测记录 / API 端点` 等意义不明的四分栏。

### 2.2 严禁交互退化
- **档位选择器（`model-label-editor.tsx`）**：
  - 必须保持**单行水平布局**（左侧单行模型名输入框 + 右侧紧凑胶囊触发器 + 一键 `×` 清除），禁止退回上下堆叠 `<textarea>` + 原生 OS `<select>`。
  - 浮层必须使用 Top-Layer `popover` + 视口自适应定位，避免被表格滚动容器裁切。
  - 主选单禁止塞回 `low, Default Fallback` 等冗余后缀（仅保留 `model-label.ts` 的向后解析兼容）。
- **图标库与厂商选择器（`provider-library-modal.tsx`、`provider-capsule-picker.tsx`）**：
  - 禁止退回 `12 项/页` 的翻页器，保持单区流畅滚动网格（`pageSize={null}`）。
  - 点击图标后，在当前视口打开图标预览与编辑对话框。关闭或按 Esc 后，焦点返回触发卡片并保留列表位置。从 Studio 的图标库进入时，Esc 只关闭最上层对话框。切换分类时清理过期提示与跨分类残留选中态。
  - 支持直接编辑任意厂商的「简介 / 别名」及任意模型卡的「用途 / 简介」（`custom-logos.ts`、`custom-models.ts`），并即时同步全站。
- **弹窗溢出防线**：所有 `<dialog>` 内部的 CSS Grid 容器（如 `.presetModal`、`.modal`）必须显式声明 `grid-template-columns: minmax(0, 1fr)` 且直系子项带 `min-width: 0; max-width: 100%`，防止右上角按钮被裁切。
- **拖拽排序（`ranking-reorder.tsx`、`score-chart.tsx`）**：保持整柱透明热区、最近中心点命中判定、拖拽中半透明浮影与紫色落点指示线。

### 2.3 严禁破坏数据与品牌一致性
- `provider-catalog.ts` 保持以下不变量（发布前必须校验为 0）：
  - `logoFile: null` 数量 = **0**
  - 缺失磁盘图标文件（含 `logoVariants`）= **0**
  - 重复厂商名称 = **0**
  - 重复卡片 ID（模型 / Agent / 订阅渠道）= **0**
  - 纯黑 `#000000` 品牌色 = **0**
- 禁止编造评测分数；新增模型或渠道须核实真实产品与官方链接。

---

## 3. 视觉系统与暗黑模式规范（`阳之亮面` / `月之暗面`）

顶栏全局开关 `#workspace-theme-toggle`（`workspace-header.tsx` + `ui-theme.ts`）在全站 4 大路由可用，文案固定为 **`月之暗面`**（暗黑）/ **`阳之亮面`**（明亮），持久化于 `localStorage["wildbench-ui-theme"]` 并在 `src/app/layout.tsx` 注入水合前防闪烁脚本。

[工作台主题](../src/app/workspace-theme.css)提供 `--ui-*` 变量。页面和弹窗沿用同一组前景、面板、分隔线、选中、危险操作和焦点颜色。图内排版使用纸张自己的主题。控件用 `--ui-control-font`，输入区用 `--ui-field-font`，弹窗标题用 `--ui-title`。常规圆角依次为控件 8、面板 12、弹窗 18 像素。

- 工具按钮在桌面上至少 36 像素高，宽度不超过 760 像素或使用粗指针时提高到 44 像素。窄屏允许分组换行，保留工作库、当前版本和主要操作。大表横向滚动留在表内。
- 键盘焦点使用 `--ui-focus`。按 Esc 只退出最上层操作，返回发起控件。迟到的保存回执保留用户已经移到其他位置的焦点。清除待稿要确认具体范围，连续按键或双击只处理原条目。
- 画布缩放、平移和编辑工具与成品隔离。临时放大至宽屏后回到窄屏，按当前作品恢复视图。切换工作库时重新核对作品与版本。预检、PNG 和 MCP 复用同一份图纸及数据，导出分页时固定输出倍率。

### 3.1 亮色模式（`阳之亮面`）
- 摒弃生硬 `#000000` 纯黑块与死白 1px 线框：
  - 主字/深色按钮：`#111318` / `#141720`；次级字：`#333845`；弱化字：`#646b7a`
  - 边框：`#e2e5ec` / `#eff1f5`；控件底：`#f5f6fa`；浅灰带：`#fafbfe`
  - 主高亮紫：`#7c3aed`；选中浅紫底：`#f4efff` / `#f3ecff`（字 `#5b21b6`）
  - 卡片圆角 `12–14px`，弹窗圆角 `18px` + `backdrop-filter: blur(6px)` + 多层柔影。

### 3.2 暗黑模式（`月之暗面`）
- **核心原则：中性碳黑阶梯明度差，绝不用发闷蓝黑底、绝不整片糊满紫光**：
  - 画布 `--surface`：`#0b0b0e`
  - 卡片/浮层 `--surface-subtle`：`#141418`（配 `rgba(255,255,255,0.08)` 描边与顶缘 `rgba(255,255,255,0.03)` 内高光）
  - 控件 `--control`：`#1b1b21`；悬停 `--control-hover`：`#25252e`
  - 主字 `--ink`：`#f4f4f6`；次级字 `--ink-secondary`：`#d4d4dc`；弱化字 `--muted`：`#9b9ba8`
  - 顶栏激活导航与分段 Tab 使用中性深灰浮起白字（`#22222b` / `#25252e`），紫色 `#a78bfa` 仅用于小面积焦点与激活点缀。
- **暗底可读性铁律**：
  - 圆形品牌 Logo 底座（`.mark`）始终保留 `#ffffff` 白底，保证黑底 SVG（OpenAI、GitHub、Anthropic、xAI 等）清晰可读。
  - 模型卡片中的厂商名文字在暗黑模式下强制使用 `#d4d4dc`，仅保留 `.swatch` 圆点使用品牌色，避免暗红/暗绿字沉底。
- **图卡与 PNG 导出隔离铁律**：
  - UI 暗黑模式**绝不覆盖**图表自身的 `data-theme`（如 `AA 经典白`）；在 `月之暗面` 下导出 `AA 经典白` 图卡必须保持纯白背景 PNG。
  - 工作台外壳、系统提示和编辑弹窗的前景与背景在同一帧完成明暗切换，避免分别渐变时失读。另一个标签页切换外观也不得压掉本页的焦点、草稿或滚动。
  - 禁用或限制浏览器存储时，外观可以临时切换，但明确提示「外观仅本页有效」。不为记住主题而写入工作库。

---

## 4. 动效规范（`src/app/builder/motion.module.css`）

- 统一缓动：`cubic-bezier(0.22, 1, 0.36, 1)`，时长 `150–190ms`，禁止弹性/过冲动画。
- 内容切换（`.panelSwitch` / `.gridSwitch` / `.detailReveal`）采用高起步不透明度（`0.84–0.92`）配合 `3–6px` 微幅上移，消除白底闪烁。
- 弹窗（`.dialogEnter`）采用 `190ms` 淡入 + `8px` 上移 + `0.985 → 1` 微缩，遮罩 `180ms` 淡入。
- 同一次打开的弹窗或菜单，系统改为减少动效后直接落到终态；改回标准也不重播。下一次真正打开仍可正常播放。搜索内的输入、删除或清空应即时更新数据，不重播分类动效；主动切分类、排序方式仍有轻反馈。
- 导航等待分阶段处理：原页等待真实链接时只在目标上提示，新页准备时用同主题静态状态。反馈不延后真正导航，不覆盖未保存确认或连接错误，也不出现不可用的假控件。
- **安全边界**：
  - 强制保留 `@media (prefers-reduced-motion: reduce)` 关闭所有动画与位移。
  - 强制保留 `[data-png-capture]` 禁用动画/过渡/变换，保证切换中途导出 PNG 仍为 100% 不透明完整画面。
  - 禁止给承载用户打字焦点的输入框挂载会触发卸载重建的动态 `key`。

---

## 5. 核心文件索引

- **样式与主题**：`src/app/workspace-theme.css`、`src/app/globals.css`、`src/app/layout.tsx`、`src/app/builder/ui-theme.ts`、`src/app/builder/workspace-header.tsx`、`src/app/builder/motion.module.css`、`src/app/builder/builder.module.css`、`src/app/builder/icon-library.module.css`、`src/app/builder/provider-capsule-picker.module.css`、`src/app/builder/model-library.module.css`、`src/app/builder/model-label-editor.module.css`、`src/app/builder/chart-library/library.module.css`
- **目录与数据主源**：`src/shared/catalog/provider-catalog.ts`、`src/shared/catalog/model-preset-catalog.ts`、`src/shared/catalog/model-preset-entries.ts`、`src/shared/catalog/official-model-library.ts`、`src/shared/catalog/published-model-details.ts`、`src/shared/catalog/agent-library-entries.ts`、`src/shared/catalog/coding-plan-entries.ts`、`src/shared/catalog/model-publisher-scope.ts`、`src/shared/catalog/company-posttrained-models.ts`
- **身份归并与持久化**：`src/shared/catalog/catalog-entities.ts`、`src/shared/catalog/catalog-display-name.ts`、`src/shared/catalog/catalog-browse-groups.ts`、`src/app/builder/model-brand.ts`、`src/app/builder/custom-logos.ts`、`src/app/builder/custom-models.ts`
- **核心交互组件**：`src/app/builder/model-label-editor.tsx`、`src/app/builder/provider-library-modal.tsx`、`src/app/builder/provider-capsule-picker.tsx`、`src/app/builder/model-library-browser.tsx`、`src/app/builder/ranking-reorder.tsx`、`src/app/builder/score-chart.tsx`、`src/app/builder/chart-library/metric-views.tsx`
- [图表绘制](../src/app/builder/chart-library/chart-library-artwork.tsx)、[画布交互](../src/app/builder/figure-canvas-viewport.tsx)、[图表工具](../src/app/builder/chart-library/gallery-toolbar.tsx)和[分页导出](../src/app/builder/studio/paged-png.ts)分别处理成品、视口、编辑和交付。
- [模型卡详情](../src/app/builder/_catalog/model-library-details.tsx)、[简介与用途编辑](../src/app/builder/_catalog/model-description-settings.tsx)和[待稿核对](../src/app/builder/_catalog/description-drafts.tsx)共用原卡身份与操作 ID。

---

## 6. 后续可选演进（未纳入本轮）

1. **自定义工作台（`/builder/studio`）顶栏与左侧信息区精简折叠**：默认折叠标题/副标题/来源元数据区让模型表格首屏可见，右侧视图 Tab 精简为单行 + `更多视图 ▾`，将 PNG 4×/比例控件并入 `导出 PNG` 旁。
2. **清理遗留孤儿图标**：`public/img/builder-providers/` 下有 37 个早期未被引用的旧文件，如需瘦身须单独确认后清理。
