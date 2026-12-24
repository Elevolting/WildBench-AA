import { Hono } from 'hono'
import { validId } from '../../shared/work-library'
import { intervalChartWorkHeader, pairedNativeChartWorkMode } from '../../shared/charts/chart-work-document'
import { protectedPairedChartWorkPrefix } from '../../shared/charts/protected-paired-document'
import { intervalMatrixWorkHeader } from '../../shared/matrix-interval-work'
import { personalityGalleryWorkPrefix } from '../../shared/matrix-personality-work'
import { benchmarkEditionGalleryWorkPrefix } from '../../shared/matrix-benchmark-edition-work'
import { type WorkStore } from './store'
import { matrixAccess, matrixKindOf, scopedMatrix } from './matrix-protection'
import { isProtectedPairedChartSnapshot, isProtectedLinkedChartSnapshot, requiresProtectedIntervalRestore } from './chart-protection'
import { failure } from './http-errors'
import { privateHeadIssue } from './route-access'
import type { WorkScope } from './routes'

export function receiptRoutes(store: WorkStore, scope: WorkScope) {
  const routes = new Hono();
  const items = scope === "items";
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
    if (items && !store.canListFixedSideSummary(id,c.req.header("X-WildBench-Library"))) return c.json({error:"LIBRARY_REQUIRED"},403);
    const kind = c.req.header("X-WildBench-Receipt-Kind");
    const mode = c.req.header(intervalMatrixWorkHeader);
    if (items) {
      for (const [type, prefix] of [
        ["personality", personalityGalleryWorkPrefix],
        ["benchmarkEdition", benchmarkEditionGalleryWorkPrefix],
      ] as const) {
        const explicit = mode === matrixAccess[type].mode;
        if (!explicit && !id.startsWith(prefix)) continue;
        const head = store.get(id);
        if (matrixKindOf(head?.body) !== type) {
          if (explicit) return c.json({ error: "NOT_FOUND" }, 404);
          continue;
        }
        const issue = privateHeadIssue(c, head);
        if (issue) return c.json({ error: issue }, 403);
        if (kind !== undefined || c.req.header(intervalChartWorkHeader) !== undefined || new URL(c.req.url).search) {
          return c.json({ error: "INVALID" }, 400);
        }
        const receipt = store.workReceipt(id, operation, "matrix");
        return receipt ? c.json(receipt) : c.json({ error: "NOT_FOUND" }, 404);
      }
    }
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
    // The explicit native pair must never fall through to a legacy chart receipt.
    if (items && (id.startsWith(protectedPairedChartWorkPrefix) || c.req.header(intervalChartWorkHeader) === pairedNativeChartWorkMode)) {
      const head = store.get(id);
      if (!isProtectedPairedChartSnapshot(head)) return c.json({ error: "NOT_FOUND" }, 404);
      const problem = privateHeadIssue(c, head);
      if (problem) return c.json({ error: problem }, 403);
      if (kind !== "chart" || c.req.method !== "GET" || new URL(c.req.url).search) return c.json({ error: "INVALID" }, 400);
      const receipt = store.workReceipt(id, operation, "chart");
      return receipt ? c.json(receipt) : c.json({ error: "NOT_FOUND" }, 404);
    }
    // Legacy same-library chart receipts remain usable without the Gallery
    // mode. A restored private chart may not disclose even its receipt.
    if (items && (kind === "chart" || kind === undefined)) {
      const head = store.get(id);
      if (kind === "chart" && requiresProtectedIntervalRestore(head, c.req.header("X-WildBench-Library"))) {
        return c.json({ error: "PRIVATE_INTERVAL_RESTORE_REQUIRED" }, 403);
      }
      if (isProtectedLinkedChartSnapshot(head) || (kind === undefined && scopedMatrix(matrixKindOf(head?.body)))) {
        const privateIssue = privateHeadIssue(c, head);
        if (privateIssue) return c.json({ error: privateIssue }, 403);
      }
    }
    const receipt = store.workReceipt(id, operation, kind ?? (items ? "matrix" : "ranking"));
    return receipt ? c.json(receipt) : c.json({ error: "NOT_FOUND" }, 404);
  });
  return routes;
}
