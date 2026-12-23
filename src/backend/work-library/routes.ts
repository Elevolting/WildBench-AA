import { createHash } from "node:crypto";
import { writePrivateDerivedHandoff } from "../../shared/private-derived-handoff";
import { privateDerivedHandoffBindingOf } from "../../shared/private-derived-handoff-binding";
import {gainOriginOf} from "../../shared/participant-gain-origin";
import {fixedOriginOf} from "../../shared/participant-fixed-origin";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { compareWorkRevisions } from "../../shared/work-comparison";
import { context, validHistoricalMetric, validScoreRow } from "../../shared/ranking-score-context";
import { defaultPresentation } from "../../shared/ranking-presentation";
import { readFigureStyle } from "../../shared/figure-style";
import { readDocumentJson, sameDocumentValue, type JsonObject } from "../../shared/document-json";
import { object, validId, validateBoard, type WorkBoard } from "../../shared/work-library";
import { validateItem } from "../../shared/work-items";
import { readIntervalGallerySource, type IntervalGallerySource } from "../../shared/charts/interval-gallery-copy-proof";
import { intervalChartWorkHeader, intervalChartWorkMode, linkedChartWorkMode, pairedNativeChartWorkMode, protectedChartWorkKind,
  ProtectedChartWorkConflict, ProtectedIntervalChartWorkConflict, ProtectedLinkedChartWorkConflict, ProtectedPairedChartWorkConflict } from "../../shared/charts/chart-work-document";
import { protectedPairedChartWorkPrefix } from "../../shared/charts/protected-paired-document";
import { assertBoxMatrixWriteUnchanged, MatrixDraftConflict } from "../../shared/matrix-document";
import { intervalMatrixWorkHeader, intervalMatrixWorkMode, IntervalMatrixWorkConflict,
  isIntervalMatrixWorkText } from "../../shared/matrix-interval-work";
import { isTimelineMatrixWorkText, readTimelineGallerySource, timelineMatrixWorkMode,
  TimelineMatrixWorkConflict, type TimelineGallerySource } from "../../shared/matrix-timeline-work";
import { isLinkedMatrixWorkText, linkedMatrixWorkMode, LinkedMatrixWorkConflict } from "../../shared/matrix-linked-work";
import { calibrationGalleryWorkPrefix, calibrationMatrixWorkMode, isCalibrationMatrixWorkText } from "../../shared/matrix-calibration-work";
import { CalibrationSourceConflict } from "../../shared/charts/calibration-snapshot";
import { isPairedMatrixWorkText, pairedMatrixWorkMode, PairedMatrixWorkConflict } from "../../shared/matrix-paired-work";
import { isQuarterMatrixWorkText, quarterMatrixWorkMode } from "../../shared/matrix-quarter-work";
import { isPersonalityMatrixWorkText, personalityGalleryWorkPrefix, personalityMatrixWorkMode, PersonalityMatrixSourceConflict }
  from "../../shared/matrix-personality-work";
import { benchmarkEditionGalleryWorkPrefix, benchmarkEditionMatrixWorkMode, isBenchmarkEditionMatrixWorkText }
  from "../../shared/matrix-benchmark-edition-work";
import { BenchmarkEditionSourceConflict } from "../../shared/charts/benchmark-edition-matrix-work";
import { isRawMetricMatrixWorkText, rawMetricMatrixWorkMode, rawMetricMatrixWorkPrefix, RawMetricMatrixSourceConflict }
  from "../../shared/matrix-raw-metric-work";
import { QuarterSourceConflict } from "../../shared/charts/quarter-snapshot";
import { readPairedGallerySource, type PairedGallerySource } from "../../shared/charts/paired-gallery-copy-proof";
import { CalibrationMatrixPublicationUnsupported, CalibrationMatrixRestoreRequired, isCalibrationMatrixSnapshot,
  isLinkedMatrixSnapshot, isProtectedLinkedChartSnapshot, LinkedMatrixPublicationUnsupported, LinkedMatrixRestoreRequired,
  isProtectedPairedChartSnapshot, ProtectedPairedChartPublicationUnsupported, ProtectedPairedChartRestoreRequired, requiresProtectedPairedChartRestore,
  isPairedMatrixSnapshot, PairedMatrixPublicationUnsupported, PairedMatrixRestoreRequired, requiresPairedMatrixRestore,
  isQuarterMatrixSnapshot, QuarterMatrixPublicationUnsupported, QuarterMatrixRestoreRequired, requiresQuarterMatrixRestore,
  isBenchmarkEditionMatrixSnapshot, BenchmarkEditionMatrixPublicationUnsupported, BenchmarkEditionMatrixRestoreRequired, requiresBenchmarkEditionMatrixRestore,
  isPersonalityMatrixSnapshot, PersonalityMatrixPublicationUnsupported, PersonalityMatrixRestoreRequired, requiresPersonalityMatrixRestore,
  isRawMetricMatrixSnapshot, RawMetricMatrixPublicationUnsupported, RawMetricMatrixRestoreRequired, requiresRawMetricMatrixRestore,
  ProtectedIntervalRestoreRequired, ProtectedLinkedChartRestoreRequired, requiresCalibrationMatrixRestore, requiresLinkedMatrixRestore,
  requiresProtectedIntervalRestore, requiresProtectedLinkedChartRestore, type Snapshot, type WorkStore } from "./store";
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

function privateWorkIssue(c: Context, body?: Record<string, unknown>) {
  if(body?.kind==="matrix"){
    const handoff=privateDerivedHandoffBindingOf(body.document);
    if(handoff){if(c.req.header("X-WildBench-Library")!==handoff.library||body.id!==handoff.workId)return "LIBRARY_REQUIRED";}
    else {
    const gain=gainOriginOf(body.document);
    if(gain&&c.req.header("X-WildBench-Library")!==gain.baseline.record.source.library)return "LIBRARY_REQUIRED";
    const origin=fixedOriginOf(body.document);
    if(origin && c.req.header("X-WildBench-Library")!==origin.source.library)return "LIBRARY_REQUIRED";
    }
  }
  const interval = body?.kind === "matrix" && isIntervalMatrixWorkText(body.document);
  const timeline = body?.kind === "matrix" && isTimelineMatrixWorkText(body.document);
  const linked = body?.kind === "matrix" && isLinkedMatrixWorkText(body.document);
  const calibration = body?.kind === "matrix" && isCalibrationMatrixWorkText(body.document);
  const paired = body?.kind === "matrix" && isPairedMatrixWorkText(body.document);
  const quarter = body?.kind === "matrix" && isQuarterMatrixWorkText(body.document);
  const rawMetric = body?.kind === "matrix" && isRawMetricMatrixWorkText(body.document);
  const personality = body?.kind === "matrix" && isPersonalityMatrixWorkText(body.document);
  const benchmarkEdition = body?.kind === "matrix" && isBenchmarkEditionMatrixWorkText(body.document);
  const chart = body?.kind === "chart" ? protectedChartWorkKind(body.document) : undefined;
  if ((interval || timeline || linked || calibration || paired || quarter || rawMetric || benchmarkEdition || personality || chart) && !validId(c.req.header("X-WildBench-Library"))) return "LIBRARY_REQUIRED";
  if (interval && c.req.header(intervalMatrixWorkHeader) !== intervalMatrixWorkMode) return "PRIVATE_INTERVAL_WORK_REQUIRED";
  if (timeline && c.req.header(intervalMatrixWorkHeader) !== timelineMatrixWorkMode) return "PRIVATE_TIMELINE_WORK_REQUIRED";
  if (linked && c.req.header(intervalMatrixWorkHeader) !== linkedMatrixWorkMode) return "PRIVATE_LINKED_WORK_REQUIRED";
  if (calibration && c.req.header(intervalMatrixWorkHeader) !== calibrationMatrixWorkMode) return "PRIVATE_CALIBRATION_WORK_REQUIRED";
  if (paired && c.req.header(intervalMatrixWorkHeader) !== pairedMatrixWorkMode) return "PRIVATE_PAIRED_WORK_REQUIRED";
  if (quarter && c.req.header(intervalMatrixWorkHeader) !== quarterMatrixWorkMode) return "PRIVATE_QUARTER_WORK_REQUIRED";
  if (rawMetric && c.req.header(intervalMatrixWorkHeader) !== rawMetricMatrixWorkMode) return "PRIVATE_RAW_METRIC_WORK_REQUIRED";
  if (personality && c.req.header(intervalMatrixWorkHeader) !== personalityMatrixWorkMode) return "PRIVATE_PERSONALITY_WORK_REQUIRED";
  if (benchmarkEdition && c.req.header(intervalMatrixWorkHeader) !== benchmarkEditionMatrixWorkMode) return "PRIVATE_BENCHMARK_EDITION_WORK_REQUIRED";
  if (chart === "protected-interval" && c.req.header(intervalChartWorkHeader) !== intervalChartWorkMode) return "PRIVATE_INTERVAL_CHART_REQUIRED";
  if (chart === "protected-linked" && c.req.header(intervalChartWorkHeader) !== linkedChartWorkMode) return "PRIVATE_LINKED_CHART_REQUIRED";
  if (chart === "protected-paired" && c.req.header(intervalChartWorkHeader) !== pairedNativeChartWorkMode) return "PRIVATE_PAIRED_CHART_REQUIRED";
}

function privateHeadIssue(c: Context, head: Snapshot | null) {
  return privateWorkIssue(c, head?.body) ??
    (requiresPersonalityMatrixRestore(head, c.req.header("X-WildBench-Library")) ? "PRIVATE_PERSONALITY_RESTORE_REQUIRED" : undefined) ??
    (requiresBenchmarkEditionMatrixRestore(head, c.req.header("X-WildBench-Library")) ? "PRIVATE_BENCHMARK_EDITION_RESTORE_REQUIRED" : undefined) ??
    (requiresQuarterMatrixRestore(head, c.req.header("X-WildBench-Library")) ? "PRIVATE_QUARTER_RESTORE_REQUIRED" : undefined) ??
    (requiresRawMetricMatrixRestore(head, c.req.header("X-WildBench-Library")) ? "PRIVATE_RAW_METRIC_RESTORE_REQUIRED" : undefined) ??
    (requiresPairedMatrixRestore(head, c.req.header("X-WildBench-Library")) ? "PRIVATE_PAIRED_RESTORE_REQUIRED" : undefined) ??
    (requiresCalibrationMatrixRestore(head, c.req.header("X-WildBench-Library")) ? "PRIVATE_CALIBRATION_RESTORE_REQUIRED" : undefined) ??
    (requiresLinkedMatrixRestore(head, c.req.header("X-WildBench-Library")) ? "PRIVATE_LINKED_RESTORE_REQUIRED" : undefined) ??
    (requiresProtectedIntervalRestore(head, c.req.header("X-WildBench-Library")) ? "PRIVATE_INTERVAL_RESTORE_REQUIRED" : undefined) ??
    (requiresProtectedPairedChartRestore(head, c.req.header("X-WildBench-Library")) ? "PRIVATE_PAIRED_CHART_RESTORE_REQUIRED" : undefined) ??
    (requiresProtectedLinkedChartRestore(head, c.req.header("X-WildBench-Library")) ? "PRIVATE_LINKED_CHART_RESTORE_REQUIRED" : undefined);
}

export function workRoutes(store: WorkStore, items = false) {
  const routes = new Hono();
  routes.use("*", protect);
  routes.get("/", c => {
    const library = c.req.header("X-WildBench-Library");
    const hiddenPaired = items ? store.unscopedPairedSummaries(library) : undefined;
    const visible = (row: { id: string }) => !items || store.canListDirectoryItem(row.id,library,hiddenPaired);
    if (c.req.query("order") === "edited") {
      if (!library) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
      return c.json({ items: store.recentEdits(items).filter(visible) });
    }
    return c.json({ items: store.directory().filter(row => (row.kind !== "ranking") === items && visible(row)) });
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
        if (items) {
          const head = store.get(id);
          if (isLinkedMatrixSnapshot(head) || isCalibrationMatrixSnapshot(head) || isPairedMatrixSnapshot(head) || isQuarterMatrixSnapshot(head) ||
              isRawMetricMatrixSnapshot(head) || isBenchmarkEditionMatrixSnapshot(head) || isPersonalityMatrixSnapshot(head) || isProtectedPairedChartSnapshot(head)) {
            return c.json({ error: "NOT_FOUND" }, 404);
          }
        }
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
        if (items && (id.startsWith(calibrationGalleryWorkPrefix) || id.startsWith("work-") || id.startsWith(rawMetricMatrixWorkPrefix) ||
            id.startsWith(protectedPairedChartWorkPrefix))) {
          const head = store.get(id);
          if (isCalibrationMatrixSnapshot(head) || isPairedMatrixSnapshot(head) || isQuarterMatrixSnapshot(head) ||
              isRawMetricMatrixSnapshot(head) || isBenchmarkEditionMatrixSnapshot(head) || isPersonalityMatrixSnapshot(head) || isProtectedPairedChartSnapshot(head)) return c.json({ error: "NOT_FOUND" }, 404);
        }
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
        if (items && (id.startsWith(calibrationGalleryWorkPrefix) || id.startsWith("work-") || id.startsWith(rawMetricMatrixWorkPrefix) ||
            id.startsWith(protectedPairedChartWorkPrefix))) {
          const head = store.get(id);
          if (isCalibrationMatrixSnapshot(head) || isPairedMatrixSnapshot(head) || isQuarterMatrixSnapshot(head) ||
              isRawMetricMatrixSnapshot(head) || isBenchmarkEditionMatrixSnapshot(head) || isPersonalityMatrixSnapshot(head) || isProtectedPairedChartSnapshot(head)) return c.json({ error: "NOT_FOUND" }, 404);
        }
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
        const head = items && (id.startsWith(calibrationGalleryWorkPrefix) || id.startsWith("work-") || id.startsWith(rawMetricMatrixWorkPrefix) ||
            id.startsWith(protectedPairedChartWorkPrefix)) ? store.get(id) : null;
        if (isProtectedPairedChartSnapshot(head)) {
          const unavailable = privateHeadIssue(c, head);
          return unavailable ? c.json({ error: unavailable }, 403) :
            c.json({ error: "PRIVATE_PAIRED_CHART_PUBLICATION_UNSUPPORTED" }, 409);
        }
        if (isRawMetricMatrixSnapshot(head)) {
          const unavailable = privateHeadIssue(c, head);
          return unavailable ? c.json({ error: unavailable }, 403) :
            c.json({ error: "PRIVATE_RAW_METRIC_PUBLICATION_UNSUPPORTED" }, 409);
        }
        if (isPersonalityMatrixSnapshot(head)) {
          const unavailable = privateHeadIssue(c, head);
          return unavailable ? c.json({ error: unavailable }, 403) :
            c.json({ error: "PRIVATE_PERSONALITY_PUBLICATION_UNSUPPORTED" }, 409);
        }
        if (isBenchmarkEditionMatrixSnapshot(head)) {
          const unavailable = privateHeadIssue(c, head);
          return unavailable ? c.json({ error: unavailable }, 403) :
            c.json({ error: "PRIVATE_BENCHMARK_EDITION_PUBLICATION_UNSUPPORTED" }, 409);
        }
        if (isQuarterMatrixSnapshot(head)) {
          const unavailable = privateHeadIssue(c, head);
          return unavailable ? c.json({ error: unavailable }, 403) :
            c.json({ error: "PRIVATE_QUARTER_PUBLICATION_UNSUPPORTED" }, 409);
        }
        if (isPairedMatrixSnapshot(head)) {
          const unavailable = privateHeadIssue(c, head);
          return unavailable ? c.json({ error: unavailable }, 403) :
            c.json({ error: "PRIVATE_PAIRED_PUBLICATION_UNSUPPORTED" }, 409);
        }
        if (isCalibrationMatrixSnapshot(head)) {
          const unavailable = privateHeadIssue(c, head);
          return unavailable ? c.json({ error: unavailable }, 403) :
            c.json({ error: "PRIVATE_CALIBRATION_PUBLICATION_UNSUPPORTED" }, 409);
        }
        const result = items ? store.publishMatrix(id, data.baseVersion) :
          store.publishRanking(id, data.baseVersion, data.includePublicSources === true);
        return result ? c.json({ library, ...result }) : c.json({ error: "NOT_FOUND" }, 404);
      } catch (issue) {
        if (issue instanceof ProtectedPairedChartPublicationUnsupported) return c.json({ error: "PRIVATE_PAIRED_CHART_PUBLICATION_UNSUPPORTED" }, 409);
        if (issue instanceof PersonalityMatrixPublicationUnsupported) return c.json({ error: "PRIVATE_PERSONALITY_PUBLICATION_UNSUPPORTED" }, 409);
        if (issue instanceof BenchmarkEditionMatrixPublicationUnsupported) return c.json({ error: "PRIVATE_BENCHMARK_EDITION_PUBLICATION_UNSUPPORTED" }, 409);
        if (issue instanceof RawMetricMatrixPublicationUnsupported) return c.json({ error: "PRIVATE_RAW_METRIC_PUBLICATION_UNSUPPORTED" }, 409);
        if (issue instanceof QuarterMatrixPublicationUnsupported) return c.json({ error: "PRIVATE_QUARTER_PUBLICATION_UNSUPPORTED" }, 409);
        if (issue instanceof PairedMatrixPublicationUnsupported) return c.json({ error: "PRIVATE_PAIRED_PUBLICATION_UNSUPPORTED" }, 409);
        if (issue instanceof LinkedMatrixPublicationUnsupported) return c.json({ error: "PRIVATE_LINKED_PUBLICATION_UNSUPPORTED" }, 409);
        if (issue instanceof CalibrationMatrixPublicationUnsupported) return c.json({ error: "PRIVATE_CALIBRATION_PUBLICATION_UNSUPPORTED" }, 409);
        return failure(c, issue);
      }
    });
  }
  routes.get("/:id/metadata", c => {
    if (!c.req.header("X-WildBench-Library")) return c.json({ error: "LIBRARY_REQUIRED" }, 403);
    const id = c.req.param("id");
    if (!validId(id)) return c.json({ error: "INVALID" }, 400);
    if (items && (!store.canListFixedSideSummary(id, c.req.header("X-WildBench-Library")) ||
        !store.canListCalibrationSummary(id, c.req.header("X-WildBench-Library")) ||
        !store.canListProtectedLinkedChartSummary(id, c.req.header("X-WildBench-Library")) ||
        !store.canListProtectedPairedChartSummary(id, c.req.header("X-WildBench-Library")) ||
        !store.canListQuarterSummary(id, c.req.header("X-WildBench-Library")) ||
        !store.canListRawMetricSummary(id, c.req.header("X-WildBench-Library")) ||
        !store.canListBenchmarkEditionSummary(id, c.req.header("X-WildBench-Library")) ||
        !store.canListPersonalitySummary(id, c.req.header("X-WildBench-Library")) ||
        store.unscopedPairedSummaries(c.req.header("X-WildBench-Library"), id).has(id))) return c.json({ error: "NOT_FOUND" }, 404);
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
    if (items && !store.canListFixedSideSummary(id,c.req.header("X-WildBench-Library"))) return c.json({error:"LIBRARY_REQUIRED"},403);
    const kind = c.req.header("X-WildBench-Receipt-Kind");
    const personalityMode = c.req.header(intervalMatrixWorkHeader) === personalityMatrixWorkMode;
    if (items && (personalityMode || id.startsWith(personalityGalleryWorkPrefix))) {
      const head = store.get(id);
      if (isPersonalityMatrixSnapshot(head)) {
        const issue = privateHeadIssue(c, head);
        if (issue) return c.json({ error: issue }, 403);
        if (kind !== undefined || c.req.header(intervalChartWorkHeader) !== undefined || new URL(c.req.url).search) {
          return c.json({ error: "INVALID" }, 400);
        }
        const receipt = store.workReceipt(id, operation, "matrix");
        return receipt ? c.json(receipt) : c.json({ error: "NOT_FOUND" }, 404);
      }
      if (personalityMode) return c.json({ error: "NOT_FOUND" }, 404);
    }
    const editionMode = c.req.header(intervalMatrixWorkHeader) === benchmarkEditionMatrixWorkMode;
    if (items && (editionMode || id.startsWith(benchmarkEditionGalleryWorkPrefix))) {
      const head = store.get(id);
      if (isBenchmarkEditionMatrixSnapshot(head)) {
        const issue = privateHeadIssue(c, head);
        if (issue) return c.json({ error: issue }, 403);
        if (kind !== undefined || c.req.header(intervalChartWorkHeader) !== undefined || new URL(c.req.url).search) {
          return c.json({ error: "INVALID" }, 400);
        }
        const receipt = store.workReceipt(id, operation, "matrix");
        return receipt ? c.json(receipt) : c.json({ error: "NOT_FOUND" }, 404);
      }
      if (editionMode) return c.json({ error: "NOT_FOUND" }, 404);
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
      if (isProtectedLinkedChartSnapshot(head) || (kind === undefined &&
          (isLinkedMatrixSnapshot(head) || isCalibrationMatrixSnapshot(head) || isPairedMatrixSnapshot(head) || isQuarterMatrixSnapshot(head) || isRawMetricMatrixSnapshot(head)))) {
        const privateIssue = privateHeadIssue(c, head);
        if (privateIssue) return c.json({ error: privateIssue }, 403);
      }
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
      if (items) {
        if(!store.canListFixedSideSummary(id,library))return c.json({error:"LIBRARY_REQUIRED"},403);
        const current = store.get(id);
        if (isProtectedPairedChartSnapshot(current)) {
          const problem = privateHeadIssue(c, current);
          return problem ? c.json({ error: problem }, 403) : c.json({ error: "PRIVATE_PAIRED_CHART_COMPARISON_UNSUPPORTED" }, 409);
        }
        if (isPairedMatrixSnapshot(current)) {
          const privateIssue = privateHeadIssue(c, current);
          return privateIssue ? c.json({ error: privateIssue }, 403) :
            c.json({ error: "PRIVATE_PAIRED_COMPARISON_UNSUPPORTED" }, 409);
        }
        if (isRawMetricMatrixSnapshot(current)) {
          const privateIssue = privateHeadIssue(c, current);
          return privateIssue ? c.json({ error: privateIssue }, 403) :
            c.json({ error: "PRIVATE_RAW_METRIC_COMPARISON_UNSUPPORTED" }, 409);
        }
        if (isPersonalityMatrixSnapshot(current)) {
          const privateIssue = privateHeadIssue(c, current);
          return privateIssue ? c.json({ error: privateIssue }, 403) :
            c.json({ error: "PRIVATE_PERSONALITY_COMPARISON_UNSUPPORTED" }, 409);
        }
        if (isBenchmarkEditionMatrixSnapshot(current)) {
          const privateIssue = privateHeadIssue(c, current);
          return privateIssue ? c.json({ error: privateIssue }, 403) :
            c.json({ error: "PRIVATE_BENCHMARK_EDITION_COMPARISON_UNSUPPORTED" }, 409);
        }
        if (isQuarterMatrixSnapshot(current)) {
          const privateIssue = privateHeadIssue(c, current);
          return privateIssue ? c.json({ error: privateIssue }, 403) :
            c.json({ error: "PRIVATE_QUARTER_COMPARISON_UNSUPPORTED" }, 409);
        }
        if (isCalibrationMatrixSnapshot(current)) {
          const privateIssue = privateHeadIssue(c, current);
          return privateIssue ? c.json({ error: privateIssue }, 403) :
            c.json({ error: "PRIVATE_CALIBRATION_COMPARISON_UNSUPPORTED" }, 409);
        }
        if (isLinkedMatrixSnapshot(current)) {
          const privateIssue = privateHeadIssue(c, current);
          return privateIssue ? c.json({ error: privateIssue }, 403) :
            c.json({ error: "PRIVATE_LINKED_COMPARISON_UNSUPPORTED" }, 409);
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
    if (!head || ("kind" in head.body) !== items ||
        (c.req.header(intervalMatrixWorkHeader) === personalityMatrixWorkMode && !isPersonalityMatrixSnapshot(head)) ||
        (c.req.header(intervalMatrixWorkHeader) === benchmarkEditionMatrixWorkMode && !isBenchmarkEditionMatrixSnapshot(head))) {
      return c.json({ error: "NOT_FOUND" }, 404);
    }
    if (isProtectedLinkedChartSnapshot(head) || isProtectedPairedChartSnapshot(head) || isPairedMatrixSnapshot(head) ||
        isQuarterMatrixSnapshot(head) || isRawMetricMatrixSnapshot(head) || isBenchmarkEditionMatrixSnapshot(head) || isPersonalityMatrixSnapshot(head) ||
        (head.body.kind === "chart" && protectedChartWorkKind(head.body.document) === "protected-interval") ||
        (head.body.kind === "matrix" && (isTimelineMatrixWorkText(head.body.document) || isLinkedMatrixWorkText(head.body.document) ||
          isCalibrationMatrixWorkText(head.body.document)))) {
      const privateIssue = privateHeadIssue(c, head);
      if (privateIssue) return c.json({ error: privateIssue }, 403);
    }
    return c.json({ versions: store.history(id).map(s => ({
      version: s.version, updatedAt: s.body.updatedAt, bytes: Buffer.byteLength(JSON.stringify(s.body)),
    })) });
  });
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
      if (items && (!store.canListFixedSideSummary(id,library) || !store.canListCalibrationSummary(id, library) || !store.canListQuarterSummary(id, library) ||
          !store.canListRawMetricSummary(id, library) || !store.canListBenchmarkEditionSummary(id, library) || !store.canListPersonalitySummary(id, library) ||
          !store.canListProtectedLinkedChartSummary(id, library) || !store.canListProtectedPairedChartSummary(id, library) ||
          store.unscopedPairedSummaries(library, id).has(id))) {
        return c.json({ error: "NOT_FOUND" }, 404);
      }
      try {
        const data = readDocumentJson(await c.req.text());
        if (!object(data)) throw new TypeError();
        const record = store.changeMetadata(id, items, data);
        return record ? c.json(record) : c.json({ error: "NOT_FOUND" }, 404);
      } catch (issue) { return failure(c, issue, () => store.workMetadata(id, items)); }
    }
    const head = store.get(id);
    if (!head || ("kind" in head.body) !== items ||
        (c.req.header(intervalMatrixWorkHeader) === personalityMatrixWorkMode && !isPersonalityMatrixSnapshot(head)) ||
        (c.req.header(intervalMatrixWorkHeader) === benchmarkEditionMatrixWorkMode && !isBenchmarkEditionMatrixSnapshot(head))) {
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
      if (issue instanceof PersonalityMatrixRestoreRequired) return c.json({ error: "PRIVATE_PERSONALITY_RESTORE_REQUIRED" }, 403);
      if (issue instanceof PersonalityMatrixSourceConflict) return c.json({ error: "PERSONALITY_MATRIX_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof BenchmarkEditionMatrixRestoreRequired) return c.json({ error: "PRIVATE_BENCHMARK_EDITION_RESTORE_REQUIRED" }, 403);
      if (issue instanceof BenchmarkEditionSourceConflict) return c.json({ error: "BENCHMARK_EDITION_MATRIX_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof RawMetricMatrixRestoreRequired) return c.json({ error: "PRIVATE_RAW_METRIC_RESTORE_REQUIRED" }, 403);
      if (issue instanceof RawMetricMatrixSourceConflict) return c.json({ error: "RAW_METRIC_MATRIX_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof QuarterMatrixRestoreRequired) return c.json({ error: "PRIVATE_QUARTER_RESTORE_REQUIRED" }, 403);
      if (issue instanceof QuarterSourceConflict) return c.json({ error: "QUARTER_MATRIX_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof PairedMatrixRestoreRequired) return c.json({ error: "PRIVATE_PAIRED_RESTORE_REQUIRED" }, 403);
      if (issue instanceof PairedMatrixWorkConflict) return c.json({ error: "PAIRED_MATRIX_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof CalibrationMatrixRestoreRequired) return c.json({ error: "PRIVATE_CALIBRATION_RESTORE_REQUIRED" }, 403);
      if (issue instanceof CalibrationSourceConflict) return c.json({ error: "CALIBRATION_MATRIX_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof LinkedMatrixRestoreRequired) return c.json({ error: "PRIVATE_LINKED_RESTORE_REQUIRED" }, 403);
      if (issue instanceof LinkedMatrixWorkConflict) return c.json({ error: "LINKED_MATRIX_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof ProtectedLinkedChartRestoreRequired) return c.json({ error: "PRIVATE_LINKED_CHART_RESTORE_REQUIRED" }, 403);
      if (issue instanceof ProtectedLinkedChartWorkConflict) return c.json({ error: "LINKED_CHART_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof ProtectedPairedChartRestoreRequired) return c.json({ error: "PRIVATE_PAIRED_CHART_RESTORE_REQUIRED" }, 403);
      if (issue instanceof ProtectedPairedChartWorkConflict) return c.json({ error: "PAIRED_CHART_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof ProtectedIntervalRestoreRequired) return c.json({ error: "PRIVATE_INTERVAL_RESTORE_REQUIRED" }, 403);
      if (issue instanceof ProtectedIntervalChartWorkConflict) return c.json({ error: "INTERVAL_CHART_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof ProtectedChartWorkConflict) return c.json({ error: "BOX_CHART_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof TimelineMatrixWorkConflict) return c.json({ error: "TIMELINE_MATRIX_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof IntervalMatrixWorkConflict) return c.json({ error: "INTERVAL_MATRIX_SOURCE_CONFLICT", message: issue.message }, 409);
      return failure(c, issue);
    }
  });
  routes.get("/:id", c => {
    const id = c.req.param("id");
    if (!validId(id)) return c.json({ error: "INVALID" }, 400);
    const record = store.get(id);
    if (!record || ("kind" in record.body) !== items ||
        (c.req.header(intervalMatrixWorkHeader) === personalityMatrixWorkMode && !isPersonalityMatrixSnapshot(record)) ||
        (c.req.header(intervalMatrixWorkHeader) === benchmarkEditionMatrixWorkMode && !isBenchmarkEditionMatrixSnapshot(record))) {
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
      const privateIssue = privateWorkIssue(c, data.body);
      if (privateIssue) return c.json({ error: privateIssue }, 403);
      if ("intervalSource" in data) {
        if (!items || data.baseVersion !== 0 || data.body.kind !== "matrix" || !isIntervalMatrixWorkText(data.body.document)) {
          return c.json({ error: "INVALID" }, 422);
        }
        intervalSource = readIntervalGallerySource(data.intervalSource);
      }
      if ("timelineSource" in data) {
        if (!items || data.baseVersion !== 0 || data.body.kind !== "matrix" || !isTimelineMatrixWorkText(data.body.document)) {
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
            data.body.kind !== "matrix" || !isPairedMatrixWorkText(data.body.document)) {
          return c.json({ error: "INVALID" }, 422);
        }
        pairedSource = readPairedGallerySource(data.pairedSource);
      }
      if (matrixMode === pairedMatrixWorkMode &&
          (!items || data.body.kind !== "matrix" || !isPairedMatrixWorkText(data.body.document) ||
            Object.keys(data).some(key => !["body", "baseVersion", "operationId", "pairedSource"].includes(key)))) {
        return c.json({ error: "INVALID" }, 422);
      }
      if (matrixMode === quarterMatrixWorkMode &&
          (!items || data.body.kind !== "matrix" || !isQuarterMatrixWorkText(data.body.document) ||
            Object.keys(data).some(key => !["body", "baseVersion", "operationId"].includes(key)))) {
        return c.json({ error: "INVALID" }, 422);
      }
      if (matrixMode === rawMetricMatrixWorkMode &&
          (!items || data.body.kind !== "matrix" || !isRawMetricMatrixWorkText(data.body.document) ||
            Object.keys(data).some(key => !["body", "baseVersion", "operationId"].includes(key)))) {
        return c.json({ error: "INVALID" }, 422);
      }
      if (matrixMode === personalityMatrixWorkMode &&
          (!items || c.req.header(intervalChartWorkHeader) !== undefined || data.body.kind !== "matrix" ||
            !isPersonalityMatrixWorkText(data.body.document) ||
            Object.keys(data).some(key => !["body", "baseVersion", "operationId"].includes(key)))) {
        return c.json({ error: "INVALID" }, 422);
      }
      if (matrixMode === benchmarkEditionMatrixWorkMode &&
          (!items || c.req.header(intervalChartWorkHeader) !== undefined || data.body.kind !== "matrix" ||
            !isBenchmarkEditionMatrixWorkText(data.body.document) ||
            Object.keys(data).some(key => !["body", "baseVersion", "operationId"].includes(key)))) {
        return c.json({ error: "INVALID" }, 422);
      }
      if (items) validateItem(data.body, id, data.body.kind === "matrix" &&
        matrixMode !== intervalMatrixWorkMode && matrixMode !== timelineMatrixWorkMode &&
        matrixMode !== linkedMatrixWorkMode && matrixMode !== calibrationMatrixWorkMode &&
        matrixMode !== pairedMatrixWorkMode && matrixMode !== quarterMatrixWorkMode &&
        matrixMode !== rawMetricMatrixWorkMode && matrixMode !== benchmarkEditionMatrixWorkMode &&
        matrixMode !== personalityMatrixWorkMode ? "ordinary" : "private-work");
      else validateBoard(data.body, id);
      if (current && current.body.kind !== data.body.kind) return c.json({ error: "TYPE_CONFLICT" }, 409);
      if (current?.body.kind === "matrix" && data.body.kind === "matrix" &&
          typeof current.body.document === "string" && typeof data.body.document === "string") {
        assertBoxMatrixWriteUnchanged(current.body.document, data.body.document);
      }
      return c.json(store.save({ id, body: data.body, baseVersion: data.baseVersion, operationId: data.operationId },
        modelBatch, providerBatch, library, intervalSource, timelineSource, pairedSource));
    } catch (issue) {
      if (issue instanceof MatrixDraftConflict) return c.json({ error: "BOX_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof PersonalityMatrixRestoreRequired) return c.json({ error: "PRIVATE_PERSONALITY_RESTORE_REQUIRED" }, 403);
      if (issue instanceof PersonalityMatrixSourceConflict) return c.json({ error: "PERSONALITY_MATRIX_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof BenchmarkEditionMatrixRestoreRequired) return c.json({ error: "PRIVATE_BENCHMARK_EDITION_RESTORE_REQUIRED" }, 403);
      if (issue instanceof BenchmarkEditionSourceConflict) return c.json({ error: "BENCHMARK_EDITION_MATRIX_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof RawMetricMatrixRestoreRequired) return c.json({ error: "PRIVATE_RAW_METRIC_RESTORE_REQUIRED" }, 403);
      if (issue instanceof RawMetricMatrixSourceConflict) return c.json({ error: "RAW_METRIC_MATRIX_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof QuarterMatrixRestoreRequired) return c.json({ error: "PRIVATE_QUARTER_RESTORE_REQUIRED" }, 403);
      if (issue instanceof QuarterSourceConflict) return c.json({ error: "QUARTER_MATRIX_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof PairedMatrixRestoreRequired) return c.json({ error: "PRIVATE_PAIRED_RESTORE_REQUIRED" }, 403);
      if (issue instanceof PairedMatrixWorkConflict) return c.json({ error: "PAIRED_MATRIX_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof CalibrationMatrixRestoreRequired) return c.json({ error: "PRIVATE_CALIBRATION_RESTORE_REQUIRED" }, 403);
      if (issue instanceof CalibrationSourceConflict) return c.json({ error: "CALIBRATION_MATRIX_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof LinkedMatrixRestoreRequired) return c.json({ error: "PRIVATE_LINKED_RESTORE_REQUIRED" }, 403);
      if (issue instanceof LinkedMatrixWorkConflict) return c.json({ error: "LINKED_MATRIX_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof ProtectedLinkedChartRestoreRequired) return c.json({ error: "PRIVATE_LINKED_CHART_RESTORE_REQUIRED" }, 403);
      if (issue instanceof ProtectedLinkedChartWorkConflict) return c.json({ error: "LINKED_CHART_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof ProtectedPairedChartRestoreRequired) return c.json({ error: "PRIVATE_PAIRED_CHART_RESTORE_REQUIRED" }, 403);
      if (issue instanceof ProtectedPairedChartWorkConflict) return c.json({ error: "PAIRED_CHART_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof ProtectedIntervalRestoreRequired) return c.json({ error: "PRIVATE_INTERVAL_RESTORE_REQUIRED" }, 403);
      if (issue instanceof ProtectedIntervalChartWorkConflict) return c.json({ error: "INTERVAL_CHART_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof ProtectedChartWorkConflict) return c.json({ error: "BOX_CHART_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof TimelineMatrixWorkConflict) return c.json({ error: "TIMELINE_MATRIX_SOURCE_CONFLICT", message: issue.message }, 409);
      if (issue instanceof IntervalMatrixWorkConflict) return c.json({ error: "INTERVAL_MATRIX_SOURCE_CONFLICT", message: issue.message }, 409);
      return failure(c, issue, modelBatch === undefined && providerBatch === undefined ? () => {
        const latest = store.get(id);
        // A generic conflict reply is not the dedicated private read endpoint.
        if (isProtectedLinkedChartSnapshot(latest) || isProtectedPairedChartSnapshot(latest) || isPairedMatrixSnapshot(latest) ||
            isQuarterMatrixSnapshot(latest) ||
            isRawMetricMatrixSnapshot(latest) || isBenchmarkEditionMatrixSnapshot(latest) || isPersonalityMatrixSnapshot(latest) ||
            (latest?.body.kind === "chart" && protectedChartWorkKind(latest.body.document) === "protected-interval") ||
            (latest?.body.kind === "matrix" && (isTimelineMatrixWorkText(latest.body.document) ||
              isLinkedMatrixWorkText(latest.body.document) || isCalibrationMatrixWorkText(latest.body.document)))) return;
        return privateHeadIssue(c, latest) ? undefined : latest;
      } : undefined);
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
