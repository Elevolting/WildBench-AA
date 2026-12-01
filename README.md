<p align="center"><img src="public/brand/wildbench-logo.svg" width="512" alt="WildBench-AA · 野榜工作台"></p>

[![MIT License](https://img.shields.io/badge/license-MIT-8842fd?style=flat-square)](LICENSE)

把一张模型测评表做成可分享的榜单。粘贴数据，在左栏调整指标、权重和配色，右栏即时预览，再导出图卡或保留可继续编辑的数据。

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
| 预设与数据来源 | 31 个榜单预设和 20 个发布图表预设，含 2026 年 11 月 AA、LMArena、OpenRouter 快照及可替换的演示数据。读图时可查看来源和指标说明。 |
| 离线厂商库 | 220 个厂商、研究机构、模型品牌及工具条目，资源目录含 202 个 SVG 和 1 个 JPG。支持自定义 Logo 与配色。 |
| 导出 | 高分辨率 PNG 用于排版，Markdown 表格用于报告，CSV 用于表格处理，JSON 用于保存和交换榜单。 |

## 生产运行

```sh
npm run build
npm start
```

构建会把服务端入口、静态资源和厂商图标整理到 `.next/standalone/`。将整个目录复制到另一台同平台、装有兼容 Node.js 的机器，在目录内执行 `node server.js` 即可启动。

## 许可证

WildBench-AA 源代码和项目标识采用 MIT 许可证。Copyright © 2026 Elevolting。[查看 LICENSE](LICENSE)

内置开源字体 Inter、Newsreader 和 Noto Sans SC 通过 Fontsource 分发，均采用 SIL Open Font License 1.1。

厂商名称与商标归各自权利人所有。内置的 `lobe-*` 图标来自 LobeHub，采用 MIT 许可证，Copyright (c) 2023 LobeHub；其许可条款与本项目 LICENSE 中的 MIT 条款相同。`si-*` 图标来自 Simple Icons，其图标库采用 CC0。图表中的来源字段标识所用数据。[LobeHub 许可](https://github.com/lobehub/lobe-icons/blob/master/LICENSE) · [Simple Icons 许可](https://github.com/simple-icons/simple-icons/blob/develop/LICENSE.md)

## Trademarks & Non-Affiliation

- **Source Code**: Released under the [MIT License](./LICENSE) (`Copyright (c) 2026 Elevolting`).
- **Non-Affiliation**: `WildBench-AA` is an independent, community-built ("野榜") visualization workbench inspired by public AI leaderboard conventions. It is **not affiliated with, endorsed by, or officially connected to** Artificial Analysis, LMArena, OpenRouter, or any model provider.
- **Third-Party Logos**: Vendor marks under `public/img/builder-providers/` are trademarks of their respective owners and are included solely for nominative identification in comparison charts; they are not covered by the MIT license grant.
