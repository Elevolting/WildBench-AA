# 工作库存储、载荷与恢复验证

Linux / Node.js 24.24.0 / 原生 SQLite 格式 4。全是合成数据，不代替浏览器、Windows、断电或个人作品验收。先在仓库根目录依次运行：

```sh
npm ci
npm run build:api
npm test
node --test build/tests/tests/work-store.test.js build/tests/tests/work-migration.test.js build/tests/tests/work-directory.test.js build/tests/tests/work-images.test.js
node scripts/work-library-load.mjs
node scripts/work-library-transfer.mjs
```

## 载荷

存储专项 20/20 通过。载荷用例运行 SampleLibrary.join/update 与本机回环 HTTP。每榜一行，其他榜单正文带独立标记。65 → 74.375，检查全体版本。下表为响应 JSON 字节，不含首部、传输压缩或浏览器开销，旧链路指改造前的云端增量而非正式 1.1.2。

| 榜数 | 旧保存合计 | 新保存合计 | 下载其他正文 | 初次目录 |
|---:|---:|---:|---:|---:|
| 1 | 684 | 672 | 0 | 166 |
| 100 | 43,452 | 672 | 0 | 15,511 |
| 1,000 | 432,252 | 672 | 0 | 155,011 |

每次保存仅 GET 目标（回复 319 B）及 PUT 目标（提交 357 B，回复 353 B）。加入时另取目标 319 B。仅目标 v1 → v2，其他版本不变。旧包对照可用 node scripts/work-library-load.mjs /absolute/old-build/tests --baseline。

## 实验

- 8 个同步线程争写同版，1 成功、7 冲突。库中每版和操作回执持续保留，无自动压缩。历史恢复追加版本，移入或移出回收站也推进版本。回退只撤本批未改过的新增项；后改阻止整批回退。原文、批次、回退状态及旧 ID 禁用记录仍保留。
- 迁移按来源、旧 ID、该项正文判重，避免同容器追加 B 使 A 误冲突；坏件按原文判重。原稿中同一图形仍需留原文，不纳入版本图片压缩。
- 非 root 的 Linux chmod 0500 目录拒写；恢复权限再开可重试。以 SQLite max_page_count 触发 SQLITE_FULL，非填满宿主机磁盘。写入和升级分别在 COMMIT 前子进程硬退出，重开验证旧版本、integrity_check 与重试。恢复拒绝截断备份及已有目标；existing 缺库拒绝创建。
- 8,388,829 B 的合成 SVG 作品，首存和仅改分后主库均为 8,462,336 B，1 图片、2 版本引用。该结果不是零增长保证。仅规范内嵌 base64 依据解码字节归一，不按文件名、视觉相似度或内置资源路径合并。
- 8,388,933 B 的独立素材请求，17 块，第 4 块提交前中止，重开从第 4 块续传；同请求重复 PUT 得同版。外部备份 8,462,336 B，恢复后 HTTP 全文相等。使用大注释有效 SVG，未测大光栅渲染。

## 恢复

```sh
node scripts/work-library.mjs backup /absolute/existing-library /absolute/backup-folder
node scripts/work-library.mjs restore /absolute/backup-folder/UUID.sqlite /absolute/not-yet-existing-target
```

备份目标省略则为库内 backups。CLI 在已有数据库打开工作库，旧格式会事务升级；如须保全升级前原件，先停止旧服务并保存整目录副本，再对副本操作。恢复只读打开备份文件，在已有上级目录中新建目标，不替换原库。整库包含已提交作品、历史、回执、迁移批次和引用图像；暂存块、程序配置与独立资料包不是工作库正文。
