import { Hono, type Context, type MiddlewareHandler } from "hono";
import { compareWorkRevisions } from "../../shared/work-comparison";
import { context, validHistoricalMetric, validScoreRow } from "../../shared/ranking-score-context";
import { defaultPresentation } from "../../shared/ranking-presentation";
import { readFigureStyle } from "../../shared/figure-style";
import { readDocumentJson, sameDocumentValue, type JsonObject } from "../../shared/document-json";
import { object, validId, validateBoard, type WorkBoard } from "../../shared/work-library";
import { validateItem } from "../../shared/work-items";
import type { WorkStore } from "./store";
import { progress, upload, unpack } from "./staging";
import { decodeLegacy } from "./legacy";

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

function failure(c: Context, issue: unknown, current?: () => unknown) {
  const code = issue instanceof Error && "code" in issue ? issue.code : null;
  if (code === "OPERATION_CONFLICT" || code === "VERSION_CONFLICT") {
    return c.json({ error: code, current: current?.() }, 409);
  }
  if (issue instanceof SyntaxError) return c.json({ error: "MALFORMED_JSON" }, 400);
  if (code === "INVALID" || issue instanceof RangeError || issue instanceof TypeError) {
    return c.json({ error: "INVALID" }, 422);
  }
  throw issue;
}

export function workRoutes(store: WorkStore, items = false) {
  const routes = new Hono();
  routes.use("*", protect);
  routes.get("/", c => {
    if (c.req.query("order") === "edited") {
      if (!c.req.header("X-WildBench-Library")) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
      return c.json({ items: store.recentEdits(items) });
    }
    return c.json({ items: store.directory().filter(item => (item.kind !== "ranking") === items) });
  });
  if (!items) routes.get("/:id/publication-preview/:version", c => {
    const library = c.req.header("X-WildBench-Library");
    if (!library) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
    const { id, version } = c.req.param();
    if (c.req.method !== "GET" || !validId(id) || new URL(c.req.url).search ||
        !/^[1-9]\d{0,15}$/.test(version) || !Number.isSafeInteger(Number(version))) return c.json({ error: "INVALID" }, 400);
    try {
      const result = store.previewRankingPublication(id, Number(version));
      return result ? c.json({ library, ...result }) : c.json({ error: "NOT_FOUND" }, 404);
    } catch (issue) { return failure(c, issue); }
  });
  {
    // Each route binds its own kind. No work body, roster, URL or score
    // comes from the client; ranking publication adds one disclosure choice.
    const kind = items ? "matrix" : "ranking";
    routes.get("/:id/publications", c => {
      const library = c.req.header("X-WildBench-Library");
      if (!library) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
      const id = c.req.param("id");
      if (c.req.method !== "GET" || !validId(id) || new URL(c.req.url).search) return c.json({ error: "INVALID" }, 400);
      try {
        const result = store.publications(id, kind);
        return result ? c.json({ library, ...result }) : c.json({ error: "NOT_FOUND" }, 404);
      } catch (issue) { return failure(c, issue); }
    });
    routes.get("/:id/publications/:version", c => {
      const library = c.req.header("X-WildBench-Library");
      if (!library) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
      const { id, version } = c.req.param();
      if (c.req.method !== "GET" || !validId(id) || new URL(c.req.url).search ||
          !/^[1-9]\d{0,15}$/.test(version) || !Number.isSafeInteger(Number(version))) return c.json({ error: "INVALID" }, 400);
      try {
        const result = store.publication(id, Number(version), kind);
        return result ? c.json({ library, ...result }) : c.json({ error: "NOT_FOUND" }, 404);
      } catch (issue) { return failure(c, issue); }
    });
    routes.on(["GET", "POST"], "/:id/publications/:version/reviews", async c => {
      const library = c.req.header("X-WildBench-Library");
      if (!library) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
      const { id, version } = c.req.param();
      if (!["GET", "POST"].includes(c.req.method) || !validId(id) || new URL(c.req.url).search ||
          !/^[1-9]\d{0,15}$/.test(version) || !Number.isSafeInteger(Number(version))) return c.json({ error: "INVALID" }, 400);
      try {
        const input = c.req.method === "POST" ? readDocumentJson(await c.req.text()) : undefined;
        const result = store.publicationReviews(library, id, Number(version), kind, input);
        return result ? c.json(result) : c.json({ error: "NOT_FOUND" }, 404);
      } catch (issue) { return failure(c, issue); }
    });
    routes.post("/:id/publications", async c => {
      const library = c.req.header("X-WildBench-Library");
      if (!library) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
      const id = c.req.param("id");
      if (!validId(id) || new URL(c.req.url).search) return c.json({ error: "INVALID" }, 400);
      try {
        const data = readDocumentJson(await c.req.text());
        if (!object(data) || Object.keys(data).length !== (items ? 1 : 2) || typeof data.baseVersion !== "number" ||
            (!items && typeof data.includePublicSources !== "boolean")) throw new TypeError();
        const result = items ? store.publishMatrix(id, data.baseVersion) :
          store.publishRanking(id, data.baseVersion, data.includePublicSources === true);
        return result ? c.json({ library, ...result }) : c.json({ error: "NOT_FOUND" }, 404);
      } catch (issue) { return failure(c, issue); }
    });
  }
  routes.get("/:id/metadata", c => {
    if (!c.req.header("X-WildBench-Library")) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
    const id = c.req.param("id");
    if (!validId(id)) return c.json({ error: "INVALID" }, 400);
    const record = store.workMetadata(id, items);
    return record ? c.json(record) : c.json({ error: "NOT_FOUND" }, 404);
  });
  if (items) routes.get("/workspace-models/model-undo-proof/:from/:to", c => {
    const library = c.req.header("X-WildBench-Library");
    if (!library) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
    const operation = c.req.header("X-WildBench-Operation");
    const { from, to } = c.req.param();
    if (c.req.method !== "GET" || new URL(c.req.url).search || !validId(operation) ||
        ![from, to].every(v => /^[1-9]\d{0,15}$/.test(v) && Number.isSafeInteger(Number(v))) ||
        Number(from) > Number(to)) return c.json({ error: "INVALID" }, 400);
    try {
      if (store.modelUndoProof(operation, Number(from), Number(to))) {
        return c.json({ library, id: "workspace-models", acceptedVersion: Number(from), version: Number(to) });
      }
    } catch (issue) { return failure(c, issue); }
    return c.json({ error: "VERSION_CONFLICT" }, 409);
  });
  if (items) routes.get("/:id/provider-proof/:from/:to", c => {
    const library = c.req.header("X-WildBench-Library");
    if (!library) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
    const operation = c.req.header("X-WildBench-Operation");
    const field = c.req.header("X-WildBench-Provider-Field");
    const batch = c.req.header("X-WildBench-Migration-Batch") ?? "";
    const { id, from, to } = c.req.param();
    if (c.req.method !== "GET" || new URL(c.req.url).search || !validId(id) ||
        !field || !["alias", "logo", "color", "create", "remove", "undo"].includes(field) ||
        (field === "undo" ? !validId(operation) : operation !== undefined) ||
        (batch && !/^[0-9a-f]{64}$/.test(batch)) ||
        ![from, to].every(v => /^[1-9]\d{0,15}$/.test(v) && Number.isSafeInteger(Number(v))) ||
        Number(from) > Number(to)) return c.json({ error: "INVALID" }, 400);
    try {
      if (store.providerProof(id, Number(from), Number(to), field, batch, operation)) {
        return c.json({ library, id, from: Number(from), version: Number(to) });
      }
    } catch (issue) { return failure(c, issue); }
    return c.json({ error: "VERSION_CONFLICT" }, 409);
  });
  routes.get("/:id/receipt", c => {
    // The API's library guard verifies the identity. Unlike the old sample endpoints,
    // absence of an explicit selection is not allowed for operation lookups.
    if (!c.req.header("X-WildBench-Library")) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
    const id = c.req.param("id");
    const operation = c.req.header("X-WildBench-Operation");
    if (!validId(id) || !validId(operation)) return c.json({ error: "INVALID" }, 400);
    const kind = c.req.header("X-WildBench-Receipt-Kind");
    if (items && kind === "provider") {
      const batch = c.req.header("X-WildBench-Migration-Batch") ?? "";
      if (c.req.method !== "GET" || new URL(c.req.url).search) return c.json({ error: "INVALID" }, 400);
      try {
        const receipt = store.providerReceipt(id, operation, batch);
        return receipt ? c.json(receipt) : c.json({ error: "NOT_FOUND" }, 404);
      } catch (issue) { return failure(c, issue); }
    }
    if (items && kind === "migrated-model") {
      const batch = c.req.header("X-WildBench-Migration-Batch");
      if (!batch || c.req.method !== "GET" || new URL(c.req.url).search) return c.json({ error: "INVALID" }, 400);
      const receipt = store.migratedModelReceipt(id, operation, batch);
      return receipt ? c.json(receipt) : c.json({ error: "NOT_FOUND" }, 404);
    }
    if (kind !== undefined && (!items || (kind !== "chart" && kind !== "model" && kind !== "studio-asset" && kind !== "studio-asset-edit"))) {
      return c.json({ error: "INVALID" }, 400);
    }
    const receipt = store.workReceipt(id, operation, kind ?? (items ? "matrix" : "ranking"));
    return receipt ? c.json(receipt) : c.json({ error: "NOT_FOUND" }, 404);
  });
  if (!items) routes.get("/:id/history/:version/color-context", c => {
    // Only a browser with the explicitly joined library may verify an old
    // underlay. Never send a historical board, logo, name, source or path.
    const library = c.req.header("X-WildBench-Library");
    if (!library) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
    const { id, version } = c.req.param();
    const head = c.req.header("X-WildBench-Head-Version") ?? "";
    const row = c.req.header("X-WildBench-Color-Row");
    const expected = c.req.header("X-WildBench-Color-Context");
    if (c.req.method !== "GET" || new URL(c.req.url).search || !validId(id) || !validScoreRow(row) ||
        !expected || !/^[0-9a-f]{1,8}$/.test(expected) || Number(version) >= Number(head) ||
        ![version, head].every(v => /^[1-9]\d{0,15}$/.test(v) && Number.isSafeInteger(Number(v)))) {
      return c.json({ error: "INVALID" }, 400);
    }
    const unavailable = () => c.json({ error: "NOT_FOUND" }, 404);
    try {
      const baseVersion = Number(version);
      const pair = store.revisionPair(id, "ranking", Number(head), baseVersion, Number(head));
      if (!pair) return unavailable();
      const original = pair.from.body as JsonObject;
      const current = pair.to.body as JsonObject;
      validateBoard(original, id);
      validateBoard(current, id);
      const previous: WorkBoard = original, latest: WorkBoard = current;
      const withoutFigure = (board: WorkBoard) => ({
        ...board, updatedAt: undefined,
        studioPresentation: { ...(board.studioPresentation ?? defaultPresentation), figureStyle: undefined },
      });
      // The rest of the before-image is already available in the client.
      // Refuse a composite file if *any* of those fields also changed.
      if (!sameDocumentValue(withoutFigure(previous), withoutFigure(latest)) ||
          !previous.dataset.models.some(m => m.rowId === row) ||
          context(previous.dataset, [{ row, field: "customColor" }]) !== expected ||
          previous.studioPresentation?.figureStyle?.rowColors?.some(m => m.id === row) ||
          !latest.studioPresentation?.figureStyle?.rowColors?.some(m => m.id === row)) return unavailable();
      const originalStyle = previous.studioPresentation?.figureStyle;
      c.header("X-WildBench-Head-Version", head);
      c.header("X-WildBench-Library", library);
      return c.json({ id, baseVersion, row, presentation: !!previous.studioPresentation,
        style: originalStyle ? readFigureStyle(originalStyle) : null });
    } catch { return unavailable(); }
  });
  if (!items) routes.get("/:id/history/:version/score-context", c => {
    // createApi verifies the supplied library against the open store. Require
    // an explicit selection even for a read; never put the row/hash in the URL.
    const library = c.req.header("X-WildBench-Library");
    if (!library) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
    const { id, version } = c.req.param();
    const row = c.req.header("X-WildBench-Score-Row");
    const expected = c.req.header("X-WildBench-Score-Context");
    const baseVersion = Number(version);
    if (c.req.method !== "GET" || new URL(c.req.url).search || !validId(id) || !/^[1-9]\d{0,15}$/.test(version) ||
        !Number.isSafeInteger(baseVersion) || !validScoreRow(row) || !expected || !/^[0-9a-f]{1,8}$/.test(expected)) {
      return c.json({ error: "INVALID" }, 400);
    }
    const unavailable = () => c.json({ error: "NOT_FOUND" }, 404);
    try {
      const record = store.activeRankingRevision(id, baseVersion);
      if (!record || "kind" in record.revision.body) return unavailable();
      const body = record.revision.body as JsonObject;
      validateBoard(body, id);
      const { dataset }: WorkBoard = body;
      const model = dataset.models.find(m => m.rowId === row);
      if (!model || !validHistoricalMetric(dataset.metric) ||
          context(dataset, [{ row, field: "score" }]) !== expected) return unavailable();
      c.header("X-WildBench-Head-Version", String(record.head));
      c.header("X-WildBench-Library", library);
      return c.json({ id, baseVersion, row, score: model.score, metric: dataset.metric });
    } catch { return unavailable(); }
  });
  routes.get("/:id/history/:from/compare/:to", c => {
    // createApi checks a supplied library identity against the live store.
    const library = c.req.header("X-WildBench-Library");
    if (!library) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
    const { id, from, to } = c.req.param();
    const head = c.req.header("X-WildBench-Head-Version") ?? "";
    if (c.req.method !== "GET" || new URL(c.req.url).search || !validId(id) ||
        ![head, from, to].every(v => /^[1-9]\d{0,15}$/.test(v) && Number.isSafeInteger(Number(v))) ||
        Number(from) > Number(head) || Number(to) > Number(head)) {
      return c.json({ error: "INVALID" }, 400);
    }
    const kind = items ? "matrix" : "ranking";
    try {
      const pair = store.revisionPair(id, kind, Number(head), Number(from), Number(to));
      if (!pair) return c.json({ error: "NOT_FOUND" }, 404);
      return c.json(compareWorkRevisions({ library, id, kind, head: Number(head) }, pair));
    } catch (issue) { return failure(c, issue); }
  });
  routes.get("/:id/history", c => {
    const id = c.req.param("id");
    if (!validId(id)) return c.json({ error: "INVALID" }, 400);
    const head = store.get(id);
    if (!head || ("kind" in head.body) !== items) return c.json({ error: "NOT_FOUND" }, 404);
    return c.json({ versions: store.history(id).map(s => ({
      version: s.version, updatedAt: s.body.updatedAt, bytes: Buffer.byteLength(JSON.stringify(s.body)),
    })) });
  });
  routes.post("/:id/:action", async c => {
    const { id, action } = c.req.param();
    if (!validId(id)) return c.json({ error: "INVALID" }, 400);
    if (action === "metadata") {
      if (!c.req.header("X-WildBench-Library")) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
      try {
        const data = readDocumentJson(await c.req.text());
        if (!object(data)) throw new TypeError();
        const record = store.changeMetadata(id, items, data);
        return record ? c.json(record) : c.json({ error: "NOT_FOUND" }, 404);
      } catch (issue) { return failure(c, issue, () => store.workMetadata(id, items)); }
    }
    const head = store.get(id);
    if (!head || ("kind" in head.body) !== items) return c.json({ error: "NOT_FOUND" }, 404);
    try {
      const data = unpack(store, readDocumentJson(await c.req.text()));
      if (action === "recent") {
        store.recent(id);
        return c.json({ ok: true });
      }
      if (!object(data) || typeof data.baseVersion !== "number") throw new TypeError();
      if (action === "recover" && typeof data.targetVersion === "number" && validId(data.operationId)) {
        return c.json(store.recover(id, data.baseVersion, data.targetVersion, data.operationId));
      }
      if (action === "trash" && typeof data.trashed === "boolean" && id !== "default-example") {
        return c.json({ snapshot: store.trash(id, data.baseVersion, data.trashed) });
      }
      throw new TypeError();
    } catch (issue) { return failure(c, issue); }
  });
  routes.get("/:id", c => {
    const id = c.req.param("id");
    if (!validId(id)) return c.json({ error: "INVALID" }, 400);
    const record = store.get(id);
    return record && ("kind" in record.body) === items ? c.json(record) : c.json({ error: "NOT_FOUND" }, 404);
  });
  routes.put("/:id", async c => {
    const id = c.req.param("id");
    let modelBatch: string | undefined;
    let providerBatch: string | undefined;
    try {
      const data = unpack(store, readDocumentJson(await c.req.text()));
      if (!object(data) || typeof data.baseVersion !== "number" || !validId(data.operationId) ||
          !validId(id) || !object(data.body) || ("kind" in data.body) !== items) {
        return c.json({ error: "INVALID" }, 422);
      }
      if ("modelBatch" in data) {
        if (!c.req.header("X-WildBench-Library")) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
        if (!items || data.body.kind !== "asset" || typeof data.modelBatch !== "string" ||
            !/^[0-9a-f]{64}$/.test(data.modelBatch)) return c.json({ error: "INVALID" }, 422);
        modelBatch = data.modelBatch;
      }
      if ("providerBatch" in data) {
        if (!c.req.header("X-WildBench-Library")) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
        if (!items || data.body.kind !== "asset" || modelBatch !== undefined || typeof data.providerBatch !== "string" ||
            (data.providerBatch && !/^[0-9a-f]{64}$/.test(data.providerBatch))) return c.json({ error: "INVALID" }, 422);
        providerBatch = data.providerBatch;
      }
      if (items) validateItem(data.body, id);
      else validateBoard(data.body, id);
      const current = store.get(id);
      if (current && current.body.kind !== data.body.kind) return c.json({ error: "TYPE_CONFLICT" }, 409);
      return c.json(store.save({ id, body: data.body, baseVersion: data.baseVersion, operationId: data.operationId }, modelBatch, providerBatch));
    } catch (issue) {
      return failure(c, issue, modelBatch === undefined && providerBatch === undefined ? () => store.get(id) : undefined);
    }
  });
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
