import {combinationRankingPublicationRoute,combinationMatrixPublicationRoute} from "../shared/combination-publication-route";
import {combinationRankingPublicationRoutes,combinationMatrixPublicationRoutes} from "./work-library/combination-publication-routes";
import { evaluationBatchRoute } from "../shared/evaluation-batch";
import { workFoldersRoute } from "../shared/work-folders";
import { folderRoutes } from "./work-library/folder-routes";
import { nativeChartPublicationRoute } from "../shared/native-chart-publication-route";
import { nativeChartPublicationRoutes } from "./work-library/native-chart-publication-routes";
import { evaluationRoutes } from "./work-library/evaluation-routes";
import { Hono, type Handler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { importRoutes } from "../shared/import-api";
import { readDocumentJson, type JsonValue } from "../shared/document-json";
import { importMatrix } from "./matrix-import";
import { importRanking } from "./ranking/import";

import { workRoute } from "../shared/work-library";
import { itemsRoute, migrationRoute } from "../shared/work-items";
import { packRoutes } from "./work-library/pack";
import { libraryIdentity } from "./work-library/identity";
import { workRoutes, migrationRoutes, protect } from "./work-library/routes";
import type { WorkStore } from "./work-library/store";

export interface BuildInfo {
  version: string;
  buildId: string;
}

function importHandler(parse: typeof importRanking | typeof importMatrix): Handler {
  return async context => {
    if (context.req.header("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return context.json({ error: "请使用 application/json 提交表格。" }, 415);
    }
    let body: JsonValue;
    try {
      body = readDocumentJson(await context.req.text());
    } catch (error) {
      if (error instanceof RangeError) return context.json({ error: error.message }, 422);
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

export function createApi(build: BuildInfo, store?: WorkStore) {
  const api = new Hono();
  api.use("*", bodyLimit({
    maxSize: 8 * 1024 * 1024,
    onError: context => context.json({ error: "导入请求超过 8 MB，请分批提交。" }, 413),
  }));
  api.get("/health", context => context.json(build));
  api.post(importRoutes.rankings, importHandler(importRanking));
  api.post(importRoutes.matrices, importHandler(importMatrix));
  if (store) {
    const identity = libraryIdentity(store);
    api.use("*", async (context, next) => {
      const chosen = context.req.header("X-WildBench-Library");
      if (chosen !== undefined && chosen !== identity.id) {
        context.header("Cache-Control", "no-store");
        return context.json({ error: "LIBRARY_CHANGED" }, 409);
      }
      return next();
    });
    api.get(workRoute + "/internal/identity", protect, context => context.json(identity));
    api.get(workRoute + "/internal/usage", protect, context => {
      if (context.req.method !== "GET" || new URL(context.req.url).search) return context.json({ error: "INVALID" }, 400);
      if (!context.req.header("X-WildBench-Library")) return context.json({ error: "LIBRARY_REQUIRED" }, 403);
      try { return context.json({ library: identity.id, usage: store.libraryUsage() }); }
      catch { return context.json({ error: "USAGE_UNAVAILABLE" }, 503); }
    });
    api.route(workFoldersRoute, folderRoutes(store, identity.id));
    api.route(combinationRankingPublicationRoute, combinationRankingPublicationRoutes(store,identity.id));
    api.route(combinationMatrixPublicationRoute, combinationMatrixPublicationRoutes(store,identity.id));
    api.route(nativeChartPublicationRoute, nativeChartPublicationRoutes(store, identity.id));
    api.route(evaluationBatchRoute, evaluationRoutes(store, identity.id));
    api.route("/packs", packRoutes(store));
    api.route(workRoute, workRoutes(store, "rankings"));
    api.route(itemsRoute, workRoutes(store, "items"));
    api.route(migrationRoute, migrationRoutes(store));
  }
  return api;
}
