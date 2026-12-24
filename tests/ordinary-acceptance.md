# 2.0.1 普通入口独立复建与验收

## 当前源码

在独立开发目录使用 Node 24 和 npm，按锁文件执行 `npm ci`、`npm run build`。准备 Python、Playwright、Pillow、Chromium 和 Firefox 后，按[定向复测](#已构建时定向复测)选择与改动相关的入口。需要指定浏览器时使用 `QA_CHROMIUM` 和 `PLAYWRIGHT_BROWSERS_PATH`。测试使用独立临时库和合成样例，普通模式须从浏览器主动加入。真实交付包另按[启动说明](../docs/2.0.0-local-delivery.md)核对入口和版本。

## 历史累计补丁包的 Linux 复建

以下步骤仅用于保留的 Linux 候选源码包。请在隔离环境中运行，避免使用日常浏览器配置和个人工作库。

需要固定基线的本地 Git 对象（`79f8e676f1d12a1fa62de95cc6cb19f2106ee710`）、一份**最新累计源码 ZIP**、Linux Bash、GNU coreutils、git、tar、patch、unzip、Node.js 24、npm、Python（Playwright、Pillow）、Playwright Chromium 和 Firefox 及其系统依赖。应保留锁文件，npm 需要可用网络或校验过的缓存。先核对收到的 ZIP 外层 SHA-256，勿把多个累计补丁依次叠加。

在一个新的空目录中，使用归档自带的驱动（下面示例允许 ZIP 有一个顶层目录）；输出目录不可已存在。换一组正整数种子即可改变标题、名称、行列 ID、素材、评测值和图表配色。读写与还原均在新目录，基线仅只读执行 `git archive`，不依赖开发树。

```bash
unzip -q /path/cumulative.zip -d input
driver=$(find input -path '*/overlay/scripts/work-ordinary-rebuild.sh' -print -quit)
bash "$driver" /path/cumulative.zip /path/baseline-repo "$PWD/run-9834" 9834
(cd run-9834/evidence && sha256sum -c SHA256SUMS)
```

如果需指定测试用浏览器，直接设置 `QA_CHROMIUM` 和 `PLAYWRIGHT_BROWSERS_PATH`。也可使用 `QA_ENV` 指定自己可信的本地 Bash 配置文件（只在浏览器验收前加载）；无需在源码包提供私有配置。不要用 Python -O 或 PYTHONOPTIMIZE，验收需要断言。复建驱动只使用 ZIP、基线和系统工具；校验 ZIP 内 SHA256SUMS、固定基线、无模糊容错的补丁、逐文件 overlay 比对和驱动字节一致性，再装依赖、lint、单测、旧文件转换、构建、普通四路、图表巡检、迁移与队列保护、真实启动入口、发布和兼容回归。若分组排障设置 `QA_VISUALS=0` 或 `QA_REGRESSION=0`，被跳过项目不算通过。

## 已构建时定向复测

```bash
python -u scripts/work-ordinary-acceptance.py --seed 9835 --evidence ../ordinary-9835
python -u scripts/work-ordinary-acceptance.py --seed 9836 --evidence ../gallery-9836 --only visuals
```

- 第一条默认跑 ranking、charts、models、matrix 四组。先生成独立样例，通过普通 /builder、/builder/studio、/builder/charts、/builder/models 各自明示加入。既要没有预先工作库请求，又要有实际版本写入，核对浏览器旧值回归、跨标签选择、操作 ID、行列 ID、版本、异字段合并、冲突下载和撤销。启动服务用随机端口，主动停止后用同一端口重新启动；在新目录恢复后拒绝旧库标识，必须重新加入。换库验证结束后另外退出并重新启动 Chromium 与 Firefox 两个引擎，使用全新配置回读作品。显式保留三次进程停止的实际返回码（Linux SIGTERM 通常为 -15），不与验收脚本最终退出码混同。
- 第二条按源代码图型定义集合对照 UI 实际可选条目，每类写入一个独立作品、截取卡片原图，Firefox 选择、导出并对比 JSON；每个分类首项同时检查应用导出 PNG。含 thresholdHistory 的 step 内置模板读入后会按 chart-spec.ts 显式补 seriesRole=metric；仅对这一缺省值做规范化，其他正文完整对照。索引图只供快速查阅，未替代原始 PNG。检查的是可渲染、存储、基本布局和数据一致性，不是人工审美签收、像素级对照或遍历所有发布模板/皮肤/设备。
- `--only ranking charts`、`--only matrix` 等仅用于定向复测。每次给全新证据目录。主验收不使用样例查询串、直接注入工作库或打开个人配置。额外兼容专项仍会测试历史入口，其通过情况与普通入口严格区分。

## 看证据

先看 evidence/run.log、build-id.log 和 ordinary/result.json，发生问题查最后一个成功步骤、具体失败栈与截图。network.csv 和 requests.jsonl 是 UI 请求（测试独立 API 对照不混入 UI）；sqlite-original.json 和 sqlite-restored.json 记录只读对照，含图片哈希与修订引用，不分发真实数据库。前后版本请比对 before-restart.json、after-restart.json、after-restore.json；CSV、JSON、PNG 需配合使用，尤其空白测量与数值 0、同名异厂商素材。仅归档 evidence/，不要上传依赖、缓存、数据库、临时浏览器目录或本地配置。
