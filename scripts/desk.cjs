"use strict";

// Standalone launcher: no network bootstrap, no profile scanning, no implicit library creation.
async function launch() {
  const { readFileSync, lstatSync, realpathSync, existsSync } = await import("node:fs");
  const { isAbsolute, join, resolve, relative, dirname, basename, sep } = await import("node:path");
  const { randomUUID } = await import("node:crypto");
  const { once } = await import("node:events");
  const { readDocumentJson } = await import("./api/shared/document-json.js");
  const { validateBoard, validId, object } = await import("./api/shared/work-library.js");
  const { validateItem } = await import("./api/shared/work-items.js");
  const { WorkStore } = await import("./api/backend/work-library/store.js");
  const { startServer } = await import("./api/backend/server.js");
  const [mode, directory, option, filename, ...extra] = process.argv.slice(2);
  if (!["new", "existing"].includes(mode) || !directory || !isAbsolute(directory) ||
      extra.length || (option !== undefined && (option !== "--copy" || !filename || !isAbsolute(filename)))) {
    throw new Error("Usage: node desk.cjs new|existing /absolute/library [--copy /absolute/portable.json]");
  }
  const root = realpathSync(__dirname);
  const target = resolve(directory);
  // Check existing parents too, so a symlink cannot place a library under the program.
  let parent = target;
  const missing = [];
  while (!existsSync(parent)) {
    if (dirname(parent) === parent) throw new Error("Cannot locate the library drive.");
    missing.unshift(basename(parent));
    parent = dirname(parent);
  }
  const canonical = join(realpathSync(parent), ...missing);
  const rel = relative(root, canonical);
  if (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep)) {
    throw new Error("Choose a library directory outside the installation.");
  }
  if (lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error("Use the actual library directory.");

  let copy;
  if (filename) {
    const file = lstatSync(filename);
    if (!file.isFile() || file.size > 32 * 1024 * 1024) throw new Error("Choose a portable JSON file up to 32 MiB.");
    const input = readDocumentJson(new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(filename)));
    if (!object(input) || !validId(input.id) || !Number.isSafeInteger(input.version) || input.version < 1 ||
        !object(input.body) || input.body.id !== input.id) throw new Error("Expected an intact, versioned work snapshot.");
    if ("kind" in input.body) {
      if ("dataset" in input.body) throw new Error("Ambiguous work type.");
      validateItem(input.body, input.id);
    } else {
      if ("document" in input.body) throw new Error("Ambiguous work type.");
      validateBoard(input.body, input.id);
    }
    const id = randomUUID();
    copy = { id, body: { ...input.body, id }, baseVersion: 0, operationId: randomUUID() };
  }
  process.env.WILDBENCH_SAMPLE_DIR = canonical;
  process.env.WILDBENCH_SAMPLE_MODE = mode;
  const server = startServer(root, join(root, "web"), Number(process.env.PORT ?? "0"));
  try {
    await once(server, "listening");
    if (copy) {
      const store = new WorkStore(canonical, { create: false });
      try { store.save(copy); } finally { store.close(); }
    }
    const target = copy?.body.kind === "chart" ? "/builder/charts" : "/builder/studio";
    const url = new URL("http://127.0.0.1:" + server.address().port + target);
    if (copy) url.searchParams.set("open", copy.id);
    console.log("Open: " + url.href);
    for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => server.close());
  } catch (error) {
    server.close();
    throw error;
  }
}
launch().catch(error => { console.error("WildBench-AA: " + error.message); process.exitCode = 1; });
