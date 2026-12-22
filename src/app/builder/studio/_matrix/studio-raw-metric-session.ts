import { defaultChartAppearance, serializeChartDocument } from "../../../../shared/charts/chart-document";
import { projectPublicRawMetricMatrixWork, readRawMetricMatrixWorkDocument, writeRawMetricMatrixWorkDocument,
  type RawMetricMatrixWorkDocument } from "../../../../shared/charts/raw-metric-matrix-work";
import type { Item } from "../../../../shared/work-items";

export interface RawMetricStudioSession {
  item: Item;
  document: RawMetricMatrixWorkDocument;
  undo: string[];
}

export function rawMetricStudioSession(item: Item, library: string, id: string, undo: string[] = []): RawMetricStudioSession {
  if (item.id !== id || item.body.id !== id || item.body.kind !== "matrix" || !Number.isSafeInteger(item.version) || item.version < 1) {
    throw new TypeError("原值作品的已保存标识或版本无法核实。");
  }
  const document = readRawMetricMatrixWorkDocument(item.body.document);
  if (document.source.library !== library) throw new TypeError("原值副本不在当前已加入的原库。");
  return { item, document, undo };
}

export function acceptRawMetricRevision(base: RawMetricStudioSession, result: Item, nextWire: string, mode: "edit" | "undo") {
  const wire = writeRawMetricMatrixWorkDocument(readRawMetricMatrixWorkDocument(nextWire));
  const changed = wire !== base.item.body.document;
  if (result.body.document !== wire || result.version !== base.item.version + (changed ? 1 : 0)) {
    throw new TypeError("回读与请求的原值、版本不一致；保留草稿。");
  }
  const undo = mode === "undo" ? base.undo.slice(0, -1) : changed ? [...base.undo, base.item.body.document] : base.undo;
  return rawMetricStudioSession(result, base.document.source.library, base.item.id, undo);
}

export function verifyRawMetricExportHead(saved: RawMetricStudioSession, active: Item) {
  rawMetricStudioSession(active, saved.document.source.library, saved.item.id);
  if (active.version !== saved.item.version || active.body.document !== saved.item.body.document) {
    throw new Error("已保存的原值版本已变化，先重新读回再导出。");
  }
}

export function rawMetricDownload(session: RawMetricStudioSession, kind: "private" | "public") {
  const stem = "wildbench-" + session.document.kind + "-v" + session.item.version;
  if (kind === "private") return { fileName: stem + "-private.json", document: session.item.body.document };
  return { fileName: stem + "-chart.json", document: serializeChartDocument({
    spec: projectPublicRawMetricMatrixWork(session.document), appearance: defaultChartAppearance,
  }) };
}
