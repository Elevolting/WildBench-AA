export interface Problem { code: string; message: string }

/** Only messages constructed here or explicitly marked by a tool may cross stdio. */
export function fail(code: string, message: string): never {
  throw Object.assign(new Error(message), { toolError: code });
}

export function systemCode(error: Error) {
  return "code" in error && typeof error.code === "string" && /^[A-Z][A-Z0-9_]{0,63}$/.test(error.code)
    ? error.code : undefined;
}

function sqliteCode(error: Error) {
  return "errcode" in error && typeof error.errcode === "number" ? error.errcode : undefined;
}

export function workProblem(error: Error): Problem | undefined {
  if ("toolError" in error && typeof error.toolError === "string") return { code: error.toolError, message: error.message };
  const code = systemCode(error);
  switch (code) {
    case "VERSION_CONFLICT":
    case "OPERATION_CONFLICT":
      return { code, message: "版本或操作与已保存的记录冲突，请读取最新版本并重新预览。" };
    case "MISSING_LIBRARY":
      return { code, message: "所选目录没有 workspace.sqlite。请指向已创建的工作库，保留原目录。" };
    case "MISSING_LIBRARY_ID":
      return { code, message: "目录缺少 workspace-id。请在工作台核对原工作库，再重新取得只读配置。" };
    case "INVALID_LIBRARY_ID":
      return { code, message: "workspace-id 文件类型或内容无效。请保留原库并核对备份，不要手动替换库 ID。" };
    case "UPGRADE_REQUIRED":
      return { code, message: "当前库版本过旧。请先备份，在工作台确认升级后再连接。" };
    case "INVALID":
      return { code: "INVALID_RECORD", message: "工作库结构或记录校验未通过。请保留原件并在工作台核对目录与历史版本。" };
    case "ERR_SQLITE_ERROR":
      // Extended SQLite result codes retain the primary reason in the low byte.
      switch ((sqliteCode(error) ?? 0) & 255) {
        case 5:
        case 6: return { code: "LIBRARY_BUSY", message: "工作库仍被占用。请等待另一项保存结束，先按操作 ID 核对回执再重试。" };
        case 8: return { code: "LIBRARY_READ_ONLY", message: "工作库无法写入。请检查目录和数据库的写入权限，再核对回执。" };
        case 11:
        case 26: return { code: "INVALID_DATABASE", message: "无法读取 SQLite 数据。请保留原库，使用已核对的备份恢复到新目录。" };
        case 13: return { code: "LIBRARY_FULL", message: "工作库磁盘空间不足。请释放空间后核对回执。" };
        case 14: return { code: "LIBRARY_OPEN", message: "SQLite 无法打开工作库。请核对文件与目录访问权限。" };
      }
  }
}

export function startupProblem(error: Error): Problem {
  const issue = workProblem(error);
  if (issue) return issue;
  switch (systemCode(error)) {
    case "ERR_PARSE_ARGS_UNKNOWN_OPTION":
      return { code: "UNKNOWN_OPTION", message: "启动参数名无法识别。请用 mcp.cjs --help 核对拼写，每个选项和值分别传入。" };
    case "ERR_PARSE_ARGS_INVALID_OPTION_VALUE":
    case "ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL":
      return { code: "ARGUMENT", message: "选项缺少值或存在多余参数。请按 --library 绝对目录 --id 库ID 分别传入。" };
    case "EACCES":
    case "EPERM":
      return { code: "ACCESS_DENIED", message: "无法访问工作库或导出目录，请核对当前用户的目录权限。" };
    case "ERR_MODULE_NOT_FOUND":
    case "MODULE_NOT_FOUND":
      return { code: "PACKAGE_INCOMPLETE", message: "缺少运行依赖。请完整解压程序包，保留原有工作库。" };
    default:
      return { code: "START_FAILED", message: "未能打开本机 MCP。请用包内 Node 24 和 --check 核对同一组参数。" };
  }
}

export function logProblem(event: string, error: Error, issue: Problem) {
  console.error(JSON.stringify({ event, ...issue, system: systemCode(error), sqlite: sqliteCode(error) }));
}
