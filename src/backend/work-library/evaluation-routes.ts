import { Hono, type Context } from "hono";
import { readDocumentJson } from "../../shared/document-json";
import { validId } from "../../shared/work-library";
import { protect } from "./routes";
import type { WorkStore } from "./store";

function failure(c: Context, issue: unknown) {
  const code = issue instanceof Error && "code" in issue ? issue.code : null;
  if (code === "OPERATION_CONFLICT" || code === "VERSION_CONFLICT") return c.json({ error: code }, 409);
  if (issue instanceof SyntaxError) return c.json({ error: "MALFORMED_JSON" }, 400);
  if (code === "NO_CHANGE") return c.json({ error: code }, 422);
  if (code === "INVALID" || issue instanceof RangeError || issue instanceof TypeError) return c.json({ error: "INVALID" }, 422);
  return c.json({ error: "EVALUATION_FAILED" }, 503);
}

export function evaluationRoutes(store: WorkStore, library: string) {
  const routes = new Hono();
  routes.use("*", protect);
  routes.use("*", async (c, next) => {
    if (c.req.header("X-WildBench-Library") !== library) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
    if (new URL(c.req.url).search || !["GET", "POST"].includes(c.req.method)) return c.json({ error: "INVALID" }, 400);
    return next();
  });
  routes.get("/", c => {
    try { return c.json({ library, batches: store.evaluationBatches() }); }
    catch (issue) { return failure(c, issue); }
  });
  routes.get("/:batchId", c => {
    try {
      const receipt = store.evaluationReceipt(c.req.param("batchId"), c.req.header("X-WildBench-Evaluation-Digest"));
      return receipt ? c.json({ library, receipt }) : c.json({ error: "NOT_FOUND" }, 404);
    } catch (issue) { return failure(c, issue); }
  });
  routes.post("/", async c => {
    try { return c.json({ library, ...store.commitEvaluation(library, readDocumentJson(await c.req.text())) }); }
    catch (issue) { return failure(c, issue); }
  });
  routes.get("/:batchId/undo/:id", c => {
    const { batchId, id } = c.req.param();
    if (!validId(batchId) || !validId(id)) return c.json({ error: "INVALID" }, 400);
    try { return c.json({ library, preview: store.previewEvaluationUndo(batchId, id) }); }
    catch (issue) { return failure(c, issue); }
  });
  routes.post("/:batchId/undo/:id", async c => {
    const { batchId, id } = c.req.param();
    try {
      const data = readDocumentJson(await c.req.text());
      return c.json({ library, ...store.commitEvaluation(library, data, { batchId, id }) });
    } catch (issue) { return failure(c, issue); }
  });
  return routes;
}
