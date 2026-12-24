import { isProtectedChartWorkEnvelope, protectedLinkedChartEnvelope, protectedLinkedChartWorkPrefix, readChartWorkDocument } from "../../shared/charts/chart-work-document";
import { isTimelineSnapshotEnvelope, readTimelineSnapshotCodec } from "../../shared/matrix-timeline-snapshot";
import { isLinkedMatrixWorkEnvelope, readLinkedMatrixWorkDocument } from "../../shared/matrix-linked-work";
import { calibrationSnapshotType, isCalibrationSnapshotEnvelope } from "../../shared/charts/calibration-snapshot";
import { calibrationGalleryWorkPrefix, readCalibrationMatrixWorkDocument } from "../../shared/matrix-calibration-work";
import { isPairedMatrixWorkEnvelope } from "../../shared/matrix-paired-work";
import { isQuarterMatrixWorkEnvelope, quarterGalleryWorkPrefix, readQuarterMatrixWorkDocument } from "../../shared/matrix-quarter-work";
import { quarterSnapshotType } from "../../shared/charts/quarter-snapshot";
import { isPersonalityMatrixEnvelope, personalityGalleryWorkPrefix, personalityMatrixEnvelopeType } from "../../shared/matrix-personality-work";
import { readPersonalityRawMatrixWork } from "../../shared/charts/personality-raw-matrix-work";
import { benchmarkEditionGalleryWorkPrefix, isBenchmarkEditionMatrixWorkEnvelope } from "../../shared/matrix-benchmark-edition-work";
import { benchmarkEditionMatrixType, readBenchmarkEditionMatrixWork } from "../../shared/charts/benchmark-edition-matrix-work";
import { rawMetricMatrixEnvelopeType, rawMetricMatrixWorkPrefix } from "../../shared/matrix-raw-metric-work";
import { isRawMetricMatrixWorkEnvelope, readRawMetricMatrixWorkDocument } from "../../shared/charts/raw-metric-matrix-work";
import { readProtectedPairedMatrix } from "../../shared/charts/paired-matrix-copy";
import { protectedPairedChartEnvelope, protectedPairedChartWorkPrefix } from "../../shared/charts/protected-paired-document";
import { validId } from "../../shared/work-library";
import type { DatabaseSync, Snapshot } from "./store";

export const catalogSchema = `CREATE TABLE work_catalog (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL,
  version INTEGER NOT NULL, updatedAt TEXT NOT NULL, count INTEGER NOT NULL,
  trashed INTEGER NOT NULL DEFAULT 0 CHECK (trashed IN (0,1)), lastOpened TEXT,
  FOREIGN KEY (id,version) REFERENCES revisions(id,version)
) STRICT`;

export interface Summary {
  id: string;
  title: string;
  kind: "ranking" | "matrix" | "chart" | "asset";
  version: number;
  updatedAt: string;
  count: number;
  trashed: boolean;
  lastOpened: string | null;
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function describe({ id, body }: Snapshot) {
  const kind = body.kind === "matrix" || body.kind === "chart" || body.kind === "asset" ? body.kind : "ranking";
  let document: Record<string, unknown> = {};
  if (typeof body.document === "string") {
    try {
      // The private codec also accepts a BOM. Preserve old metadata behavior
      // for ordinary documents, even when they have a noncanonical prefix.
      const candidate = object(JSON.parse(kind === "chart" || kind === "matrix"
        ? body.document.replace(/^\uFEFF/, "") : body.document));
      if (kind === "chart" && isProtectedChartWorkEnvelope(candidate)) {
        try {
          const chart = readChartWorkDocument(body.document);
          if (chart.kind !== "ordinary") {
            return { title: chart.visual.spec.title, kind, count: chart.kind === "protected-linked" ? chart.visual.spec.points.length : chart.visual.spec.rows.length };
          }
        } catch { /* Never fall back to a malformed protected document's fields. */ }
        return { title: id, kind, count: 0 };
      }
      if (kind === "matrix" && isTimelineSnapshotEnvelope(candidate)) {
        try {
          const { draft } = readTimelineSnapshotCodec(body.document);
          return { title: draft.spec.title, kind, count: draft.spec.rows.length };
        } catch { return { title: id, kind, count: 0 }; }
      }
      if (kind === "matrix" && isLinkedMatrixWorkEnvelope(candidate)) {
        try {
          const { draft } = readLinkedMatrixWorkDocument(body.document);
          return { title: draft.spec.title, kind, count: draft.spec.rows.length };
        } catch { return { title: id, kind, count: 0 }; }
      }
      if (kind === "matrix" && isCalibrationSnapshotEnvelope(candidate)) {
        try {
          const { chart, observations } = readCalibrationMatrixWorkDocument(body.document);
          return { title: chart.title, kind, count: observations.length };
        } catch { return { title: id, kind, count: 0 }; }
      }
      if (kind === "matrix" && isPairedMatrixWorkEnvelope(candidate)) {
        try {
          const { draft } = readProtectedPairedMatrix(body.document);
          return { title: draft.spec.title, kind, count: draft.spec.rows.length };
        } catch { return { title: id, kind, count: 0 }; }
      }
      if (kind === "matrix" && isQuarterMatrixWorkEnvelope(candidate)) {
        try {
          const { chart, observations } = readQuarterMatrixWorkDocument(body.document);
          return { title: chart.title, kind, count: observations.length };
        } catch { return { title: id, kind, count: 0 }; }
      }
      if (kind === "matrix" && isRawMetricMatrixWorkEnvelope(candidate)) {
        try {
          const { draft } = readRawMetricMatrixWorkDocument(body.document);
          return { title: draft.spec.title, kind, count: draft.spec.rows.length };
        } catch { return { title: id, kind, count: 0 }; }
      }
      if (kind === "matrix" && isPersonalityMatrixEnvelope(candidate)) {
        try {
          const { draft } = readPersonalityRawMatrixWork(body.document);
          return { title: draft.spec.title, kind, count: draft.spec.rows.length };
        } catch { return { title: id, kind, count: 0 }; }
      }
      if (kind === "matrix" && isBenchmarkEditionMatrixWorkEnvelope(candidate)) {
        try {
          const { native: { spec }, rows } = readBenchmarkEditionMatrixWork(body.document);
          return { title: spec.title, kind, count: rows.length };
        } catch { return { title: id, kind, count: 0 }; }
      }
      if ((kind !== "chart" && kind !== "matrix") || !body.document.startsWith("\uFEFF")) document = candidate;
    } catch { /* Preserve readable legacy metadata. */ }
  }
  const source = kind === "ranking" ? object(body.dataset) : kind === "matrix" ? object(document.spec) : document;
  const title = [body.title, source.title, kind === "asset" ? source.alias : undefined, source.name].find(v => typeof v === "string" && v.trim());
  const rows = [source.models, source.rows, source.entries, source.points, source.values].find(Array.isArray);
  return { title: typeof title === "string" ? title : id, kind, count: rows?.length ?? (kind === "asset" ? 1 : 0) };
}

// Never hydrate a body on directory reads. Only the target summary is changed in the write transaction.
export function indexSnapshot(db: DatabaseSync, item: Snapshot, now = new Date().toISOString()) {
  const { title, kind, count } = describe(item);
  const updated = typeof item.body.updatedAt === "string" && Number.isFinite(Date.parse(item.body.updatedAt))
    ? item.body.updatedAt : now;
  db.prepare(`INSERT INTO work_catalog (id,title,kind,version,updatedAt,count) VALUES (?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET title=excluded.title,kind=excluded.kind,version=excluded.version,
    updatedAt=excluded.updatedAt,count=excluded.count`).run(item.id, title, kind, item.version, updated, count);
}

const matrixSources = [
  { prefix: calibrationGalleryWorkPrefix, type: calibrationSnapshotType, scope: "$.origin.source.library" },
  { prefix: quarterGalleryWorkPrefix, type: quarterSnapshotType, scope: "$.origin.source.library" },
  { prefix: rawMetricMatrixWorkPrefix, type: rawMetricMatrixEnvelopeType, scope: "$.source.library" },
  { prefix: personalityGalleryWorkPrefix, type: personalityMatrixEnvelopeType, scope: "$.source.library" },
  { prefix: benchmarkEditionGalleryWorkPrefix, type: benchmarkEditionMatrixType, scope: "$.source.library" },
] as const;

const chartSources = [
  { prefix: protectedLinkedChartWorkPrefix, type: protectedLinkedChartEnvelope,
    source: "$.privateOrigin.source.library", original: "$.privateOrigin.nativeSource.library" },
  { prefix: protectedPairedChartWorkPrefix, type: protectedPairedChartEnvelope,
    source: "$.privateOrigin.matrix.library", original: "$.privateOrigin.originalGallery.library" },
] as const;

/** Read only the recorded scopes of reserved targets. Never hydrate or expose private observations. */
export function canListSourceCopy(db: DatabaseSync, id: string, library: string | undefined) {
  const matrix = matrixSources.find(item => id.startsWith(item.prefix));
  if (matrix) {
    const row = db.prepare(
      "SELECT json_extract(d,'$.type') AS type,json_extract(d,?) AS scope FROM " +
      "(SELECT CASE WHEN json_valid(r.body->>'$.document') THEN r.body->>'$.document' ELSE '{}' END AS d " +
      "FROM work_catalog c JOIN revisions r ON r.id=c.id AND r.version=c.version WHERE c.id=? AND c.kind='matrix')"
    ).get(matrix.scope, id);
    return row?.type !== matrix.type || (validId(library) && row.scope === library);
  }
  const chart = chartSources.find(item => id.startsWith(item.prefix));
  if (!chart) return true;
  const row = db.prepare(
    "SELECT json_extract(d,'$.type') AS type,json_extract(d,?) AS scope,json_extract(d,?) AS originalScope FROM " +
    "(SELECT CASE WHEN json_valid(r.body->>'$.document') THEN r.body->>'$.document' ELSE '{}' END AS d " +
    "FROM work_catalog c JOIN revisions r ON r.id=c.id AND r.version=c.version WHERE c.id=? AND c.kind='chart')"
  ).get(chart.source, chart.original, id);
  return row?.type !== chart.type || (validId(library) && row.scope === library && row.originalScope === library);
}

export function directory(db: DatabaseSync): Summary[] {
  return db.prepare("SELECT * FROM work_catalog ORDER BY id").all().map(row => ({
    id: String(row.id), title: String(row.title), kind: row.kind as Summary["kind"],
    version: Number(row.version), updatedAt: String(row.updatedAt), count: Number(row.count),
    trashed: row.trashed === 1, lastOpened: typeof row.lastOpened === "string" ? row.lastOpened : null,
  }));
}

export function validateCatalog(db: DatabaseSync) {
  if (db.prepare("PRAGMA foreign_key_check").get() || db.prepare(`SELECT r.id FROM revisions r
      LEFT JOIN work_catalog c ON c.id=r.id GROUP BY r.id HAVING c.version IS NULL OR c.version<>max(r.version)`).get()) {
    throw Object.assign(new Error("INVALID"), { code: "INVALID" });
  }
}
