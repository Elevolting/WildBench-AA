import { Hono, type MiddlewareHandler } from 'hono'
import { readDocumentJson } from '../../shared/document-json'
import { object, validId, workHeadHeader } from '../../shared/work-library'
import { progress, upload, unpack } from './staging'
import { decodeLegacy } from './legacy'
import { type WorkStore } from './store'
import { failure } from './http-errors'
import { publicationRoutes } from './publication-routes'
import { historyRoutes } from './history-routes'
import { receiptRoutes } from './receipt-routes'
import { workWriteRoutes } from './work-write-routes'

const local = /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/i;

export const protect: MiddlewareHandler = async (c, next) => {
  c.header("Cache-Control", "no-store");
  const origin = c.req.header("origin");
  const site = c.req.header("sec-fetch-site");
  if (c.req.header("x-wildbench-sample") !== "1" || !local.test(new URL(c.req.url).origin) ||
      (origin && !local.test(origin)) || (site && site !== "same-origin")) {
    return c.json({ error: "LOCAL_SAMPLE_ONLY" }, 403);
  }
  if (c.req.method !== "GET" &&
      c.req.header("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return c.json({ error: "JSON_REQUIRED" }, 415);
  }
  return next();
};

export type WorkScope = "items" | "rankings";

export function workRoutes(store: WorkStore, scope: WorkScope) {
  const items = scope === "items";
  const routes = new Hono();
  routes.use("*", protect);
  routes.get("/", c => {
    const library = c.req.header("X-WildBench-Library");
    const target = c.req.header(workHeadHeader);
    if (target !== undefined) {
      if (!library) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
      if (!validId(target) || new URL(c.req.url).search) return c.json({ error: "INVALID" }, 400);
      const head = store.visibleWorkHead(target, library);
      const visible = head && head.kind !== "asset" && (head.kind !== "ranking") === items;
      return c.json({ items: visible ? [{ ...head, trashed: false }] : [] });
    }
    const hiddenPaired = items ? store.unscopedPairedSummaries(library) : undefined;
    const visible = (row: { id: string }) => !items || store.canListDirectoryItem(row.id,library,hiddenPaired);
    if (c.req.query("order") === "edited") {
      if (!library) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
      return c.json({ items: store.recentEdits(items).filter(visible) });
    }
    return c.json({ items: store.directory().filter(row => (row.kind !== "ranking") === items && visible(row)) });
  });
  routes.get("/:id/metadata", c => {
    const library = c.req.header("X-WildBench-Library");
    if (!library) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
    const id = c.req.param("id");
    if (!validId(id)) return c.json({ error: "INVALID" }, 400);
    if (items && !store.canListDirectoryItem(id, library)) return c.json({ error: "NOT_FOUND" }, 404);
    const record = store.workMetadata(id, items);
    return record ? c.json(record) : c.json({ error: "NOT_FOUND" }, 404);
  });
  routes.route("/", publicationRoutes(store, scope));
  routes.route("/", receiptRoutes(store, scope));
  routes.route("/", historyRoutes(store, scope));
  routes.route("/", workWriteRoutes(store, scope));
  return routes;
}

export function migrationRoutes(store: WorkStore) {
  const routes = new Hono();
  routes.use("*", protect);
  routes.get("/stage/:digest", c => {
    try { return c.json(progress(store, c.req.param("digest"))); }
    catch (issue) { return failure(c, issue); }
  });
  routes.put("/stage/:digest", async c => {
    try { return c.json(upload(store, c.req.param("digest"), readDocumentJson(await c.req.text()))); }
    catch (issue) { return failure(c, issue); }
  });
  routes.get("/", c => c.json({ batches: store.batches() }));
  routes.get("/:id/raw", c => {
    try { return c.json(store.raw(c.req.param("id"))); }
    catch (issue) { return failure(c, issue); }
  });
  routes.post("/:id/rollback", c => {
    try { return c.json(store.rollback(c.req.param("id"))); }
    catch (issue) { return failure(c, issue); }
  });
  routes.post("/preview", async c => {
    try {
      const input = decodeLegacy(unpack(store, readDocumentJson(await c.req.text())));
      const plan = store.preview(input);
      const titleOf = (body: Record<string, unknown> | null) => {
        if (!body) return "";
        const doc = typeof body.document === "string" ? JSON.parse(body.document) : body.dataset;
        return String(doc?.spec?.title ?? doc?.title ?? (doc?.alias || doc?.name || ""));
      };
      const names = input.records.map(r => titleOf(r.body));
      const existing = new Set(store.directory().map(item => item.title));
      return c.json({ ...plan, rows: plan.rows.map((row, index) => {
        const source = input.records[index];
        const title = names[index];
        return { ...row, reason: source.reason, title, bytes: Buffer.byteLength(source.raw),
          sameTitle: !!title && (existing.has(title) || names.indexOf(title) !== names.lastIndexOf(title)) };
      }) });
    } catch (issue) { return failure(c, issue); }
  });
  routes.post("/commit", async c => {
    try {
      const data = unpack(store, readDocumentJson(await c.req.text()));
      if (!object(data) || !validId(data.planId)) return c.json({ error: "INVALID" }, 422);
      return c.json(store.migrate(decodeLegacy(data), data.planId));
    } catch (issue) { return failure(c, issue); }
  });
  return routes;
}
