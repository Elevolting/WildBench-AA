import { Hono } from 'hono'
import { compareWorkRevisions } from '../../shared/work-comparison'
import { context, validHistoricalMetric, validScoreRow } from '../../shared/ranking-score-context'
import { defaultPresentation } from '../../shared/ranking-presentation'
import { readFigureStyle } from '../../shared/figure-style'
import { sameDocumentValue, type JsonObject } from '../../shared/document-json'
import { validId, validateBoard, type WorkBoard } from '../../shared/work-library'
import { type WorkStore } from './store'
import { failure } from './http-errors'
import { privateHeadIssue, exclusiveMatrixMismatch, privateSourceCode, restrictedHistory } from './route-access'
import type { WorkScope } from './routes'

export function historyRoutes(store: WorkStore, scope: WorkScope) {
  const routes = new Hono();
  const items = scope === "items";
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
      if (items) {
        if(!store.canListFixedSideSummary(id,library))return c.json({error:"LIBRARY_REQUIRED"},403);
        const current = store.get(id);
        const code = privateSourceCode(current);
        if (code) {
          const issue = privateHeadIssue(c, current);
          return issue ? c.json({ error: issue }, 403) :
            c.json({ error: `PRIVATE_${code}_COMPARISON_UNSUPPORTED` }, 409);
        }
      }
      const pair = store.revisionPair(id, kind, Number(head), Number(from), Number(to));
      if (!pair) return c.json({ error: "NOT_FOUND" }, 404);
      return c.json(compareWorkRevisions({ library, id, kind, head: Number(head) }, pair));
    } catch (issue) { return failure(c, issue); }
  });
  routes.get("/:id/history", c => {
    const id = c.req.param("id");
    if (!validId(id)) return c.json({ error: "INVALID" }, 400);
    if(items&&!store.canListFixedSideSummary(id,c.req.header("X-WildBench-Library")))return c.json({error:"LIBRARY_REQUIRED"},403);
    const head = store.get(id);
    if (!head || ("kind" in head.body) !== items || exclusiveMatrixMismatch(c, head)) {
      return c.json({ error: "NOT_FOUND" }, 404);
    }
    if (restrictedHistory(head)) {
      const privateIssue = privateHeadIssue(c, head);
      if (privateIssue) return c.json({ error: privateIssue }, 403);
    }
    return c.json({ versions: store.history(id).map(s => ({
      version: s.version, updatedAt: s.body.updatedAt, bytes: Buffer.byteLength(JSON.stringify(s.body)),
    })) });
  });
  return routes;
}
