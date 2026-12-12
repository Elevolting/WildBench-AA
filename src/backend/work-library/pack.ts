import { createHash, randomUUID } from "node:crypto";
import { chmodSync, lstatSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import { readDocumentJson, type JsonValue } from "../../shared/document-json";
import { readDatasetFields } from "../../shared/ranking";
import { retainMeasurement } from "../../shared/score-measurement";
import { object, validateBoard } from "../../shared/work-library";
import builtin from "./pack-builtin.json";
import { protect } from "./routes";
import type { DatabaseSync, WorkStore } from "./store";

function invalid(message: string): never { throw new TypeError(message); }
function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map(key => [key, v[key]])) : v)).digest("hex");
}

function check(value: JsonValue) {
  if (!object(value)) invalid("资料包必须为 JSON 对象。");
  const { sha256, ...payload } = value;
  if (payload.format !== "wildbench-ranking-pack/1" || typeof payload.version !== "string" ||
      !/^[A-Za-z0-9._-]{1,64}$/.test(payload.version) || typeof payload.date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(payload.date) || !Number.isFinite(Date.parse(payload.date)) ||
      new Date(payload.date).toISOString().slice(0, 10) !== payload.date || !object(payload.dataset) ||
      typeof payload.license !== "string" || !payload.license.trim() || payload.license.length > 500) {
    invalid("资料包缺少格式、版本、有效日期、许可或正文。");
  }
  if (sha256 !== digest(payload)) invalid("SHA-256 不匹配，未安装。");
  const dataset = readDatasetFields(payload.dataset);
  if (!dataset.models.length) invalid("资料包没有测量记录。");
  const identities = new Set<string>();
  const models = dataset.models.map(row => {
    const rowId = "pack-" + digest([row.provider, row.name, row.endpoint ?? null, row.serviceTier ?? null]);
    if (identities.has(rowId)) invalid("资料包包含重复的模型、厂商、端点及档位组合。");
    identities.add(rowId);
    return { ...retainMeasurement(row, dataset.source, dataset.sourceUrl), rowId };
  });
  const info = { sha256, version: payload.version, date: payload.date, license: payload.license,
    source: dataset.source, sourceUrl: dataset.sourceUrl, title: dataset.title, count: models.length,
    bundled: sha256 === builtin.sha256 };
  return { info, dataset: { ...dataset, models } };
}

// A separate database, never a table in workspace.sqlite. Reading old versions is content-addressed.
export class PackLibrary {
  private readonly db: DatabaseSync;
  constructor(store: WorkStore) {
    const folder = join(store.rootDirectory, "catalog-packs");
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    if (!lstatSync(folder).isDirectory()) invalid("资料包目录不可用。");
    const path = join(folder, "catalog.sqlite");
    const file = lstatSync(path, { throwIfNoEntry: false });
    if (file && !file.isFile()) invalid("资料包路径不可用。");
    const sqlite = process.getBuiltinModule("node:sqlite") as { DatabaseSync: new(path: string) => DatabaseSync };
    this.db = new sqlite.DatabaseSync(path);
    try {
      chmodSync(path, 0o600);
      this.db.exec(`PRAGMA busy_timeout=5000; PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL;
        CREATE TABLE IF NOT EXISTS packages(hash TEXT PRIMARY KEY, version TEXT NOT NULL UNIQUE, payload TEXT NOT NULL) STRICT;
        CREATE TABLE IF NOT EXISTS selection(singleton INTEGER PRIMARY KEY CHECK(singleton=1), hash TEXT NOT NULL) STRICT;`);
      this.install(JSON.stringify(builtin));
      this.db.prepare("INSERT OR IGNORE INTO selection VALUES(1,?)").run(builtin.sha256);
    } catch (error) { this.db.close(); throw error; }
  }

  install(text: string) {
    if (Buffer.byteLength(text) > 4 * 1024 * 1024) invalid("单份资料包上限为 4 MiB。");
    const original = readDocumentJson(text);
    const { info } = check(original);
    this.db.prepare("INSERT OR IGNORE INTO packages VALUES(?,?,?)").run(info.sha256, info.version, JSON.stringify(original));
    const stored = this.db.prepare("SELECT hash FROM packages WHERE version=?").get(info.version);
    if (stored?.hash !== info.sha256) invalid("该版本已有不同内容，请更换版本号。");
    return info;
  }

  private read(hash: string) {
    const row = this.db.prepare("SELECT payload FROM packages WHERE hash=?").get(hash);
    if (!row) invalid("找不到指定版本，原有选择未变。");
    const original = readDocumentJson(String(row.payload));
    const pack = check(original);
    if (pack.info.sha256 !== hash) invalid("资料包索引与正文不一致。");
    return { ...pack, original };
  }

  list() {
    const active = String(this.db.prepare("SELECT hash FROM selection WHERE singleton=1").get()?.hash);
    const items = this.db.prepare("SELECT hash FROM packages ORDER BY rowid").all().map(row => this.read(String(row.hash)).info);
    if (!items.some(item => item.sha256 === active)) invalid("已选资料包不可用。");
    return { active, items };
  }

  select(hash: string, expectedActive: string) {
    this.read(hash);
    const success = this.db.prepare("UPDATE selection SET hash=? WHERE singleton=1 AND hash=? RETURNING hash").get(hash, expectedActive);
    if (!success) invalid("其他页面已切换资料包，请刷新再试。");
    return this.list();
  }

  export(hash: string) { return this.read(hash).original; }

  snapshot(hash: string) {
    const { info, dataset } = this.read(hash);
    const id = "pack-" + randomUUID();
    const body = { id, updatedAt: new Date().toISOString(), customColors: {}, dataset, packSource: info };
    validateBoard(body as unknown as JsonValue, id);
    return { id, version: 1, body };
  }

  close() { this.db.close(); }
}

export function packRoutes(store: WorkStore) {
  const routes = new Hono<{ Variables: { packLibrary: PackLibrary } }>();
  routes.use("*", protect);
  routes.use("*", async (c, next) => {
    // Catalog operations are synchronous and short lived; don't leave an open handle on server shutdown.
    const library = new PackLibrary(store);
    c.set("packLibrary", library);
    try { return await next(); } finally { library.close(); }
  });
  routes.onError((error, c) => {
    if (error instanceof TypeError || error instanceof SyntaxError || error instanceof RangeError)
      return c.json({ error: error.message }, 422);
    return c.json({ error: "无法读取本地资料包。" }, 500);
  });
  routes.get("/", c => c.json(c.get("packLibrary").list()));
  routes.get("/:hash/snapshot", c => c.json(c.get("packLibrary").snapshot(c.req.param("hash"))));
  routes.get("/:hash/file", c => c.json(c.get("packLibrary").export(c.req.param("hash"))));
  routes.post("/install", async c => c.json(c.get("packLibrary").install(await c.req.text())));
  routes.post("/select", async c => {
    const value = readDocumentJson(await c.req.text());
    if (!object(value) || typeof value.hash !== "string" || typeof value.active !== "string") invalid("请指定资料包。");
    return c.json(c.get("packLibrary").select(value.hash, value.active));
  });
  return routes;
}
