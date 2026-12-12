import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { compress } from "hono/compress";
import { extname, join } from "node:path";
import { readFileSync } from "node:fs";
import { apiPrefix } from "../shared/import-api";
import { createApi, type BuildInfo } from "./api";

export function createServerApp(build: BuildInfo, webRoot: string | null) {
  const app = new Hono();
  app.route(apiPrefix, createApi(build));
  if (webRoot) {
    app.get("/", context => context.redirect("/builder"));
    app.use("/_next/static/*", async (context, next) => {
      await next();
      if (context.res.ok) context.header("Cache-Control", "public, max-age=31536000, immutable");
    });
    app.use("*", compress());
    app.get("*", serveStatic({
      root: webRoot,
      rewriteRequestPath(path) {
        const clean = path.replace(/\/$/, "");
        return extname(clean) ? clean : clean + ".html";
      },
    }));
  }
  return app;
}

export function startServer(root: string, webRoot: string | null, port: number) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new RangeError("Invalid local server port.");
  const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const buildId = webRoot ? readFileSync(join(root, ".next/BUILD_ID"), "utf8").trim() : "api";
  const app = createServerApp({ version, buildId }, webRoot);
  return serve({ fetch: app.fetch, hostname: "127.0.0.1", port }, address => {
    console.info({ service: "WildBench-AA", version, buildId, port: address.port });
  });
}

if (require.main === module) {
  startServer(process.cwd(), null, Number(process.env.WILDBENCH_API_PORT ?? "31114"));
}
