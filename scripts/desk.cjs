"use strict";

// Standalone launcher: no network bootstrap, no profile scanning, no implicit library creation.
async function launch() {
  const { readFileSync, lstatSync, realpathSync, existsSync, linkSync, unlinkSync, writeFileSync } = await import("node:fs");
  const { isAbsolute, join, resolve, relative, dirname, basename, sep } = await import("node:path");
  const { randomUUID, createHash } = await import("node:crypto");
  const { once } = await import("node:events");
  const { readDocumentJson } = await import("./api/shared/document-json.js");
  const { validateBoard, validId, object } = await import("./api/shared/work-library.js");
  const { validateItem } = await import("./api/shared/work-items.js");
  const { WorkStore } = await import("./api/backend/work-library/store.js");
  const { startServer } = await import("./api/backend/server.js");
  const [mode, directory, ...args] = process.argv.slice(2);
  const usage = "Usage: node desk.cjs new|existing /absolute/library [--port 1024..65535] [--copy /absolute/portable.json]";
  if (!["new", "existing"].includes(mode) || !directory || !isAbsolute(directory)) throw new Error(usage);
  let filename;
  let explicit;
  for (let i = 0; i < args.length; i += 2) {
    const value = args[i + 1];
    if (args[i] === "--copy" && !filename && value && isAbsolute(value)) filename = value;
    else if (args[i] === "--port" && !explicit && /^[1-9][0-9]{3,4}$/.test(value) &&
        Number(value) >= 1024 && Number(value) <= 65535) explicit = Number(value);
    else throw new Error(usage);
  }
  const configured = Number(process.env.PORT ?? 0);
  if (!Number.isInteger(configured) || configured < 0 || configured > 65535) throw new Error("Invalid PORT.");
  if (explicit && configured && explicit !== configured) throw new Error("PORT 与 --port 不一致，请核对原端口。");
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

  // Browser drafts belong to one origin. Keep only a local binding, never a draft, path or ID.
  const name = "desk-origin-v1";
  const marker = join(canonical, name);
  const invalid = "启动地址记录损坏或不属于此工作库。请停服、备份并核对原目录和库 ID；勿直接打开旧网址。";
  function record(port) {
    const file = join(canonical, "workspace-id");
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat?.isFile() || stat.size !== 36) throw new Error(invalid);
    const id = readFileSync(file, "utf8");
    const binding = createHash("sha256").update(JSON.stringify([name, canonical, id, port])).digest("hex");
    return JSON.stringify({ port, binding }) + "\n";
  }
  function registeredPort() {
    const stat = lstatSync(marker, { throwIfNoEntry: false });
    if (!stat) return;
    if (!stat.isFile() || stat.size > 256) throw new Error(invalid);
    const text = readFileSync(marker, "utf8");
    let port;
    try { port = JSON.parse(text)?.port; } catch { throw new Error(invalid); }
    if (!Number.isInteger(port) || port < 1 || port > 65535 || text !== record(port)) throw new Error(invalid);
    return port;
  }
  function register(port) {
    // Publish complete bytes once. Concurrent first launches cannot silently replace one another.
    const temp = marker + "." + randomUUID();
    writeFileSync(temp, record(port), { mode: 0o600, flag: "wx" });
    try {
      linkSync(temp, marker);
    } catch (error) {
      if (error.code === "EEXIST") throw new Error("已有进程登记此库地址。本次启动已停止，请核对其他启动窗口。");
      throw new Error("未能登记启动地址。请检查目录写权限及文件系统硬链接支持，备份并核对工作库后重试。");
    } finally { unlinkSync(temp); }
  }
  const prior = registeredPort();
  if (prior && mode === "new") throw new Error("已有启动地址记录。请核对原库或选用全新目录。");
  if (prior && !explicit && configured && configured !== prior) {
    throw new Error("PORT 与此库登记的端口 " + prior + " 不同。请清除 PORT 后重试。");
  }
  const port = explicit || prior || configured;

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
  const server = startServer(root, join(root, "web"), port);
  try {
    await once(server, "listening");
    const actual = server.address().port;
    if (!prior) register(actual);
    else if (registeredPort() !== prior) throw new Error(invalid);
    if (copy) {
      const store = new WorkStore(canonical, { create: false });
      try { store.save(copy); } finally { store.close(); }
    }
    const target = copy?.body.kind === "chart" ? "/builder/charts" : "/builder/studio";
    const url = new URL("http://127.0.0.1:" + server.address().port + target);
    if (copy) url.searchParams.set("open", copy.id);
    if (prior && prior !== actual) {
      console.warn("本次临时换址，不迁移浏览器暂存。下次默认仍使用原端口 " + prior + "。");
    } else {
      console.log("此库重启将复用端口 " + actual + "。找回浏览器暂存需同一地址、浏览器配置、工作库和作品。");
    }
    console.log("Open: " + url.href);
    for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => server.close());
  } catch (error) {
    if (server.listening) server.close();
    if (error.code === "EADDRINUSE") {
      throw new Error("EADDRINUSE：端口 " + port + " 已占用。请核对并释放原端口后重试；勿打开占用服务。");
    }
    throw error;
  }
}
launch().catch(error => { console.error("WildBench-AA: " + error.message); process.exitCode = 1; });
