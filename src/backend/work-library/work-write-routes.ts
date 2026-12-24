import { createHash } from 'node:crypto'
import { writePrivateDerivedHandoff } from '../../shared/private-derived-handoff'
import { Hono } from 'hono'
import { readDocumentJson } from '../../shared/document-json'
import { object, validId, validateBoard } from '../../shared/work-library'
import { validateItem } from '../../shared/work-items'
import { readIntervalGallerySource, type IntervalGallerySource } from '../../shared/charts/interval-gallery-copy-proof'
import { intervalChartWorkHeader, pairedNativeChartWorkMode, protectedChartWorkKind } from '../../shared/charts/chart-work-document'
import { assertBoxMatrixWriteUnchanged, MatrixDraftConflict } from '../../shared/matrix-document'
import { intervalMatrixWorkHeader } from '../../shared/matrix-interval-work'
import { readTimelineGallerySource, type TimelineGallerySource } from '../../shared/matrix-timeline-work'
import { pairedMatrixWorkMode } from '../../shared/matrix-paired-work'
import { readPairedGallerySource, type PairedGallerySource } from '../../shared/charts/paired-gallery-copy-proof'
import { unpack } from './staging'
import { type WorkStore } from './store'
import { matrixAccess, matrixKindOf } from './matrix-protection'
import { isProtectedPairedChartSnapshot } from './chart-protection'
import { failure } from './http-errors'
import { privateHeadIssue, privateWriteFailure, privateWorkIssue, exclusiveMatrixMismatch, restrictedHistory } from './route-access'
import type { WorkScope } from './routes'

const restrictedMatrixModes = ["paired", "quarter", "rawMetric", "personality", "benchmarkEdition"] as const;
const writeFields = new Set(["body", "baseVersion", "operationId"]);

export function workWriteRoutes(store: WorkStore, scope: WorkScope) {
  const routes = new Hono();
  const items = scope === "items";
  if(items) routes.post("/:id/private-handoff-preview", async c=>{
    const library=c.req.header("X-WildBench-Library"),id=c.req.param("id");
    if(!library||!validId(id)||new URL(c.req.url).search)return c.json({error:"INVALID"},400);
    try{
      const input=readDocumentJson(await c.req.text());
      if(!object(input)||Object.keys(input).length!==2||!Number.isSafeInteger(input.head)||!Number.isSafeInteger(input.version))throw new TypeError("须选明确作品版本。");
      const data=store.privateDerivedHandoffRevisions(library,id,Number(input.head),Number(input.version));
      const archive=await writePrivateDerivedHandoff(data.sourceRevision,data.created,data.current,value=>createHash("sha256").update(value).digest("hex"));
      return c.json({library,id,head:input.head,version:input.version,source:{library:data.sourceRevision.library,id:data.sourceRevision.id,kind:data.sourceRevision.kind,version:data.sourceRevision.version},bytes:Buffer.byteLength(archive),archiveSha256:createHash("sha256").update(archive).digest("hex"),privateScope:"仅指定源作品修订、派生创建版及选定编辑版；包含隐藏行、原测次和私有成员端点／配置，接收者可读。不是公开快照。"});
    }catch(issue){return failure(c,issue);}
  });
  if(items) routes.post("/:id/private-handoff-export",async c=>{
    const library=c.req.header("X-WildBench-Library"),id=c.req.param("id");
    if(!library||!validId(id)||new URL(c.req.url).search)return c.json({error:"INVALID"},400);
    try{
      const input=readDocumentJson(await c.req.text());
      if(!object(input)||Object.keys(input).length!==4||!Number.isSafeInteger(input.head)||!Number.isSafeInteger(input.version)||input.confirmPrivate!==true||typeof input.archiveSha256!=="string")throw new TypeError("须明确允许这两件作品的私有内容交接。");
      const data=store.privateDerivedHandoffRevisions(library,id,Number(input.head),Number(input.version));
      const archive=await writePrivateDerivedHandoff(data.sourceRevision,data.created,data.current,value=>createHash("sha256").update(value).digest("hex"));
      if(createHash("sha256").update(archive).digest("hex")!==input.archiveSha256)return c.json({error:"VERSION_CONFLICT"},409);
      return c.json({library,id,version:input.version,archive});
    }catch(issue){return failure(c,issue);}
  });
  if(items) routes.post("/private-handoff/import",async c=>{
    const library=c.req.header("X-WildBench-Library");
    if(!library||new URL(c.req.url).search)return c.json({error:"LIBRARY_REQUIRED"},403);
    try{
      const input=unpack(store,readDocumentJson(await c.req.text()));
      return c.json(store.createPrivateDerivedHandoff(library,input));
    }catch(issue){return failure(c,issue);}
  });
  routes.post("/:id/:action", async c => {
    const { id, action } = c.req.param();
    if (!validId(id)) return c.json({ error: "INVALID" }, 400);
    if (action === "metadata") {
      const library = c.req.header("X-WildBench-Library");
      if (!library) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
      if (items && !store.canListDirectoryItem(id, library)) return c.json({ error: "NOT_FOUND" }, 404);
      try {
        const data = readDocumentJson(await c.req.text());
        if (!object(data)) throw new TypeError();
        const record = store.changeMetadata(id, items, data);
        return record ? c.json(record) : c.json({ error: "NOT_FOUND" }, 404);
      } catch (issue) { return failure(c, issue, () => store.workMetadata(id, items)); }
    }
    const head = store.get(id);
    if (!head || ("kind" in head.body) !== items || exclusiveMatrixMismatch(c, head)) {
      return c.json({ error: "NOT_FOUND" }, 404);
    }
    const privateIssue = privateHeadIssue(c, head);
    if (privateIssue) return c.json({ error: privateIssue }, 403);
    try {
      const data = unpack(store, readDocumentJson(await c.req.text()));
      if (action === "recent") {
        store.recent(id);
        return c.json({ ok: true });
      }
      if (!object(data) || typeof data.baseVersion !== "number") throw new TypeError();
      if (action === "recover" && typeof data.targetVersion === "number" && validId(data.operationId)) {
        return c.json(store.recover(id, data.baseVersion, data.targetVersion, data.operationId, c.req.header("X-WildBench-Library")));
      }
      if (action === "trash" && typeof data.trashed === "boolean" && id !== "default-example") {
        return c.json({ snapshot: store.trash(id, data.baseVersion, data.trashed, c.req.header("X-WildBench-Library")) });
      }
      throw new TypeError();
    } catch (issue) {
      const refusal = issue instanceof Error && privateWriteFailure(c, issue);
      if (refusal) return refusal;
      return failure(c, issue);
    }
  });
  routes.get("/:id", c => {
    const id = c.req.param("id");
    if (!validId(id)) return c.json({ error: "INVALID" }, 400);
    const record = store.get(id);
    if (!record || ("kind" in record.body) !== items || exclusiveMatrixMismatch(c, record)) {
      return c.json({ error: "NOT_FOUND" }, 404);
    }
    const privateIssue = privateHeadIssue(c, record);
    if (privateIssue) return c.json({ error: privateIssue }, 403);
    if (c.req.header(intervalChartWorkHeader) === pairedNativeChartWorkMode && !isProtectedPairedChartSnapshot(record)) {
      return c.json({ error: "NOT_FOUND" }, 404);
    }
    return c.json(record);
  });
  routes.put("/:id", async c => {
    const id = c.req.param("id");
    const library = c.req.header("X-WildBench-Library");
    let modelBatch: string | undefined;
    let providerBatch: string | undefined;
    let intervalSource: IntervalGallerySource | undefined;
    let timelineSource: TimelineGallerySource | undefined;
    let pairedSource: PairedGallerySource | undefined;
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
      const current = store.get(id);
      const existingPrivateIssue = privateHeadIssue(c, current);
      if (existingPrivateIssue) return c.json({ error: existingPrivateIssue }, 403);
      const matrixKind = matrixKindOf(data.body);
      const privateIssue = privateWorkIssue(c, data.body, matrixKind);
      if (privateIssue) return c.json({ error: privateIssue }, 403);
      if ("intervalSource" in data) {
        if (!items || data.baseVersion !== 0 || matrixKind !== "interval") {
          return c.json({ error: "INVALID" }, 422);
        }
        intervalSource = readIntervalGallerySource(data.intervalSource);
      }
      if ("timelineSource" in data) {
        if (!items || data.baseVersion !== 0 || matrixKind !== "timeline") {
          return c.json({ error: "INVALID" }, 422);
        }
        timelineSource = readTimelineGallerySource(data.timelineSource);
      }
      const matrixMode = c.req.header(intervalMatrixWorkHeader);
      if (c.req.header(intervalChartWorkHeader) === pairedNativeChartWorkMode &&
          (!items || matrixMode !== undefined || data.body.kind !== "chart" || protectedChartWorkKind(data.body.document) !== "protected-paired" ||
            Object.keys(data).some(key => !["body", "baseVersion", "operationId"].includes(key)))) {
        return c.json({ error: "INVALID" }, 422);
      }
      if ("pairedSource" in data) {
        if (!items || matrixMode !== pairedMatrixWorkMode || data.baseVersion !== 0 ||
            matrixKind !== "paired") {
          return c.json({ error: "INVALID" }, 422);
        }
        pairedSource = readPairedGallerySource(data.pairedSource);
      }
      const restricted = restrictedMatrixModes.find(kind => matrixMode === matrixAccess[kind].mode);
      if (restricted) {
        const exclusive = restricted === "personality" || restricted === "benchmarkEdition";
        if (!items || matrixKind !== restricted || (exclusive && c.req.header(intervalChartWorkHeader) !== undefined) ||
            Object.keys(data).some(key => !writeFields.has(key) && !(restricted === "paired" && key === "pairedSource"))) {
          return c.json({ error: "INVALID" }, 422);
        }
      }
      if (items) validateItem(data.body, id, data.body.kind === "matrix" &&
        !Object.values(matrixAccess).some(rule => rule.mode === matrixMode) ? "ordinary" : "private-work");
      else validateBoard(data.body, id);
      if (current && current.body.kind !== data.body.kind) return c.json({ error: "TYPE_CONFLICT" }, 409);
      if (current?.body.kind === "matrix" && data.body.kind === "matrix" &&
          typeof current.body.document === "string" && typeof data.body.document === "string") {
        assertBoxMatrixWriteUnchanged(current.body.document, data.body.document);
      }
      return c.json(store.save({ id, body: data.body, baseVersion: data.baseVersion, operationId: data.operationId },
        { modelBatch, providerBatch, library, intervalSource, timelineSource, pairedSource }));
    } catch (issue) {
      if (issue instanceof MatrixDraftConflict) return c.json({ error: "BOX_SOURCE_CONFLICT", message: issue.message }, 409);
      const refusal = issue instanceof Error && privateWriteFailure(c, issue);
      if (refusal) return refusal;
      return failure(c, issue, modelBatch === undefined && providerBatch === undefined ? () => {
        const latest = store.get(id);
        // A generic conflict reply is not the dedicated private read endpoint.
        if (restrictedHistory(latest)) return;
        return privateHeadIssue(c, latest) ? undefined : latest;
      } : undefined);
    }
  });
  return routes;
}
