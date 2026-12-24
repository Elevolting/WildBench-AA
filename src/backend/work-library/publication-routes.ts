import { Hono } from 'hono'
import { readDocumentJson } from '../../shared/document-json'
import { object, validId } from '../../shared/work-library'
import { protectedPairedChartWorkPrefix } from '../../shared/charts/protected-paired-document'
import { calibrationGalleryWorkPrefix } from '../../shared/matrix-calibration-work'
import { rawMetricMatrixWorkPrefix } from '../../shared/matrix-raw-metric-work'
import { type WorkStore } from './store'
import { failure } from './http-errors'
import { privateHeadIssue, publicationIssue, privateSourceCode } from './route-access'
import type { WorkScope } from './routes'

function validVersion(version: string) {
  return /^[1-9]\d{0,15}$/.test(version) && Number.isSafeInteger(Number(version));
}

function isEditionCandidate(id: string) {
  return id.startsWith(calibrationGalleryWorkPrefix) || id.startsWith("work-") ||
    id.startsWith(rawMetricMatrixWorkPrefix) || id.startsWith(protectedPairedChartWorkPrefix);
}

function protectedEdition(store: WorkStore, id: string) {
  if (!isEditionCandidate(id)) return false;
  const code = privateSourceCode(store.get(id));
  return code !== undefined && code !== "LINKED";
}

export function publicationRoutes(store: WorkStore, scope: WorkScope) {
  const routes = new Hono();
  const items = scope === "items";
  if (!items) routes.get("/:id/publication-preview/:version", c => {
    const library = c.req.header("X-WildBench-Library");
    if (!library) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
    const { id, version } = c.req.param();
    if (c.req.method !== "GET" || !validId(id) || new URL(c.req.url).search ||
        !validVersion(version)) return c.json({ error: "INVALID" }, 400);
    try {
      const result = store.previewRankingPublication(id, Number(version));
      return result ? c.json({ library, ...result }) : c.json({ error: "NOT_FOUND" }, 404);
    } catch (issue) { return failure(c, issue); }
  });
  // Each route binds its own kind. No work body, roster, URL or score
  // comes from the client; ranking publication adds one disclosure choice.
  const kind = items ? "matrix" : "ranking";
  routes.get("/:id/publications", c => {
    const library = c.req.header("X-WildBench-Library");
    if (!library) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
    const id = c.req.param("id");
    if (c.req.method !== "GET" || !validId(id) || new URL(c.req.url).search) return c.json({ error: "INVALID" }, 400);
    try {
      if (items && privateSourceCode(store.get(id))) return c.json({ error: "NOT_FOUND" }, 404);
      const result = store.publications(id, kind);
      return result ? c.json({ library, ...result }) : c.json({ error: "NOT_FOUND" }, 404);
    } catch (issue) { return failure(c, issue); }
  });
  routes.get("/:id/publications/:version", c => {
    const library = c.req.header("X-WildBench-Library");
    if (!library) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
    const { id, version } = c.req.param();
    if (c.req.method !== "GET" || !validId(id) || new URL(c.req.url).search ||
        !validVersion(version)) return c.json({ error: "INVALID" }, 400);
    try {
      if (items && protectedEdition(store, id)) return c.json({ error: "NOT_FOUND" }, 404);
      const result = store.publication(id, Number(version), kind);
      return result ? c.json({ library, ...result }) : c.json({ error: "NOT_FOUND" }, 404);
    } catch (issue) { return failure(c, issue); }
  });
  routes.on(["GET", "POST"], "/:id/publications/:version/reviews", async c => {
    const library = c.req.header("X-WildBench-Library");
    if (!library) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
    const { id, version } = c.req.param();
    if (!["GET", "POST"].includes(c.req.method) || !validId(id) || new URL(c.req.url).search ||
        !validVersion(version)) return c.json({ error: "INVALID" }, 400);
    try {
      if (items && protectedEdition(store, id)) return c.json({ error: "NOT_FOUND" }, 404);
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
      const head = items && isEditionCandidate(id) ? store.get(id) : null;
      const code = privateSourceCode(head);
      if (code && code !== "LINKED") {
        const unavailable = privateHeadIssue(c, head);
        return unavailable ? c.json({ error: unavailable }, 403) :
          c.json({ error: `PRIVATE_${code}_PUBLICATION_UNSUPPORTED` }, 409);
      }
      const result = items ? store.publishMatrix(id, data.baseVersion) :
        store.publishRanking(id, data.baseVersion, data.includePublicSources === true);
      return result ? c.json({ library, ...result }) : c.json({ error: "NOT_FOUND" }, 404);
    } catch (issue) {
      const error = publicationIssue(issue);
      return error ? c.json({ error }, 409) : failure(c, issue);
    }
  });
  return routes;
}
