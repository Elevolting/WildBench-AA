"use strict";

async function launch() {
  if (process.argv.length === 3 && process.argv[2] === "--help") {
    console.error([
      'node mcp.cjs --library "工作库绝对路径" --id "workspace-id 中的库 ID"',
      'node mcp.cjs --check --library "工作库绝对路径" --id "库 ID"  只读检查后退出',
      '默认只读。按需追加以下选项，作品 ID 可以多次指定。',
      '  --edit <作品ID>         允许预览编辑、撤销与历史恢复',
      '  --create-from <作品ID>  允许从该作品的已发布快照创建新图',
      '  --export-dir "绝对目录" 允许批量写出到独立的已有目录',
      '  --browser msedge       为 PNG 指定 msedge、chrome 或 chromium',
      '  --approval-seconds 300 预览有效期，1 到 900 秒',
      '写库需客户端逐次表单确认。关闭客户端连接即可退出。'
    ].join("\n"));
    return;
  }
  const { startMcp } = await import("./api/cli/mcp.js");
  const { default: { version } } = await import("./package.json", { with: { type: "json" } });
  await startMcp(process.argv.slice(2), version);
}

launch().catch(error => {
  const missing = error?.code === "ERR_MODULE_NOT_FOUND" || error?.code === "MODULE_NOT_FOUND";
  console.error(JSON.stringify({ event: "mcp.start", node: process.versions.node,
    code: missing ? "PACKAGE_INCOMPLETE" : "PACKAGE_LOAD",
    message: missing ? "程序缺少文件或运行依赖。请完整解压程序包并保留原库。" :
      "无法载入 MCP 程序。请使用包内 Node 24，检查程序目录里的 package.json。" }));
  process.exitCode = 1;
});
