import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { compress } from "hono/compress";
import { extname, join, isAbsolute, relative, sep } from "node:path";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { apiPrefix } from "../shared/import-api";
import { WorkStore } from "./work-library/store";
import { createApi, type BuildInfo } from "./api";

export function createServerApp(build: BuildInfo, webRoot: string | null, store?: WorkStore) {
  const app = new Hono();
  app.route(apiPrefix, createApi(build, store));
  if (webRoot) {
    app.get("/", context => context.redirect("/builder"));
    app.use("/_next/static/*", async (context, next) => {
      await next();
      if (context.res.ok) context.header("Cache-Control", "public, max-age=31536000, immutable");
    });
    app.use("*", async (context, next) => {
      await next();
      // Recheck route HTML if the installation changes at an existing origin.
      // Fingerprinted JS, CSS and images keep their immutable policy.
      if (context.res.ok && context.res.headers.get("Content-Type")?.split(";")[0] === "text/html") {
        context.header("Cache-Control", "no-cache");
      }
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
  const directory = process.env.WILDBENCH_SAMPLE_DIR;
  if (directory) {
    const rel = relative(root, directory);
    if (!isAbsolute(directory) || !(rel.startsWith(".." + sep) || isAbsolute(rel))) {
      throw new Error("Choose an absolute sample directory outside the installation.");
    }
  }
  const mode = process.env.WILDBENCH_SAMPLE_MODE ?? "existing";
  const profile = process.env.WILDBENCH_PROFILE ?? (webRoot ? "preview" : "development");
  if (directory) {
    if (!["new", "existing"].includes(mode) || !["preview", "development"].includes(profile)) {
      throw new Error("Invalid work library mode or profile.");
    }
    const marker = join(directory, "workspace-profile");
    if (existsSync(marker) && readFileSync(marker, "utf8") !== profile) {
      throw new Error("This library belongs to a different profile. Choose a separate directory.");
    }
    const exists = existsSync(join(directory, "workspace.sqlite"));
    if (mode === "new" && exists) throw new Error("Existing library: use existing mode or a fresh directory.");
    if (mode === "existing" && !exists) throw new Error("MISSING_LIBRARY: check your directory or explicitly initialize with WILDBENCH_SAMPLE_MODE=new.");
  }
  // Bind the real listener first: opening a WorkStore can create or upgrade a database.
  // No close-and-rebind probe, and no application requests before initialization succeeds.
  let store: WorkStore | undefined;
  let app: ReturnType<typeof createServerApp> | undefined;
  const server = serve({
    hostname: "127.0.0.1", port,
    fetch: (request, env) => app ? app.fetch(request, env) : new Response(null, { status: 503 }),
  }, address => {
    try {
      store = directory ? new WorkStore(directory, { create: mode === "new" }) : undefined;
      if (directory && !existsSync(join(directory, "workspace-profile"))) {
        writeFileSync(join(directory, "workspace-profile"), profile, { flag: "wx", mode: 0o600 });
      }
      app = createServerApp({ version, buildId }, webRoot, store);
    } catch (error) {
      // This first, synchronous listening handler must reject once(server, "listening")
      // before any later listener could treat a failed open as ready.
      server.close();
      if (server.listenerCount("error")) server.emit("error", error);
      else {
        console.error(error);
        process.exitCode = 1;
      }
      return;
    }
    console.info({ service: "WildBench-AA", version, buildId, port: address.port });
  });
  server.once("close", () => store?.close());
  return server;
}

if (require.main === module) {
  startServer(process.cwd(), null, Number(process.env.WILDBENCH_API_PORT ?? "31114"));
}
