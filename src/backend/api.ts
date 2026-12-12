import { Hono, type Handler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { importMatrix } from "./matrix-import";
import { importRanking } from "./ranking/import";

export interface BuildInfo {
  version: string;
  buildId: string;
}

function importHandler(parse: typeof importRanking | typeof importMatrix): Handler {
  return async context => {
    if (context.req.header("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return context.json({ error: "请使用 application/json 提交表格。" }, 415);
    }
    let body: unknown;
    try {
      body = await context.req.json();
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      return context.json({ error: "无法读取 JSON 请求，请检查格式。" }, 400);
    }
    try {
      return context.json(parse(body));
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      return context.json({ error: error.message }, 422);
    }
  };
}

export function createApi(build: BuildInfo) {
  const api = new Hono();
  api.use("*", bodyLimit({
    maxSize: 8 * 1024 * 1024,
    onError: context => context.json({ error: "导入请求超过 8 MB，请分批提交。" }, 413),
  }));
  api.get("/health", context => context.json(build));
  api.post("/rankings/import", importHandler(importRanking));
  api.post("/matrices/import", importHandler(importMatrix));
  return api;
}
