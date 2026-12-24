import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createMatrixGalleryCopy, LegacyMatrixGalleryCopy } from "../src/app/builder/studio/_matrix/create-matrix-gallery-copy";
import { defaultChartAppearance, readChartDocument, serializeChartDocument } from "../src/shared/charts/chart-document";
import { projectMatrixToGallery, type MatrixChartRequest } from "../src/shared/charts/matrix-chart-projection";
import { defaultMatrixAppearance, serializeMatrixFile, type MatrixDraft } from "../src/shared/matrix-document";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import { normalizeDocument, type Item } from "../src/shared/work-items";
import type { WorkSummary } from "../src/shared/work-library";

const origin = { id: "source", library: "synthetic-library", version: 7 };
const measure = { unit: "ms", componentOf: "同一总量", format: "number", scale: "linear", better: "higher", reversed: false } as const;
const row = { name: "同名", provider: "同厂", group: "同组", values: [0, 2], publicApi: false };
const draft: MatrixDraft = {
  presetId: "synthetic", rowIds: ["row-sentinel-a", "row-sentinel-b"], columnIds: ["col-sentinel-a", "col-sentinel-b"],
  weights: [0, 0], sortByWeighted: false, completeOnly: false, appearance: defaultMatrixAppearance,
  presentation: defaultMatrixPresentation("table"), artwork: { logos: [], entries: [] },
  spec: { kind: "matrix", title: "两个完全同值的条目", description: "作者说明保持原样", source: "合成出处", referenceUrl: "#",
    measures: [{ ...measure, label: "甲列" }, { ...measure, label: "乙列" }],
    rows: [structuredClone(row), structuredClone(row)] },
};
const source: Item = { id: origin.id, version: origin.version, body: { id: origin.id, kind: "matrix", document: serializeMatrixFile(draft) } };
const digest = (bytes: string) => createHash("sha256").update(bytes).digest("hex");
const request = (kind: MatrixChartRequest["kind"] = "column", rows: readonly string[] = [draft.rowIds![0]]) =>
  ({ kind, rows, columns: kind === "column" ? [draft.columnIds![0]] : draft.columnIds! });
const stillCurrent = () => true;

function transport({ loseAck = false } = {}) {
  const entries = new Map([[source.id, source]]);
  const operations = new Map<string, string>();
  const saved: string[] = [];
  const server: NonNullable<Parameters<typeof createMatrixGalleryCopy>[3]> = {
    library: () => origin.library,
    list: async (): Promise<WorkSummary[]> => [...entries.values()].map(item => ({
      id: item.id, version: item.version, title: "合成作品", kind: item.body.kind, updatedAt: "2026-12-22T00:00:00.000Z",
      count: 1, lastOpened: null, trashed: false,
    })),
    read: async id => {
      const item = entries.get(id);
      if (!item) throw new Error("not found");
      return item;
    },
    digest: async raw => raw === null ? null : digest(raw),
    save: async (item, document, options) => {
      options?.verify();
      if (!options?.operationId) throw new Error("missing operation");
      if (entries.has(item.id)) throw new Error("duplicate write");
      const after = { ...item, version: 1, body: { ...item.body, document } };
      entries.set(after.id, after);
      operations.set(after.id, options.operationId);
      saved.push(after.id);
      if (loseAck) throw new Error("lost acknowledgement");
      return after;
    },
    chartReceipt: async (id, operationId) => operations.get(id) === operationId,
  };
  return { server, saved, entries };
}

test("all four ordinary targets distinguish same-name, byte-identical rows without exporting source IDs", async () => {
  const { server, saved, entries } = transport({ loseAck: true });
  for (const kind of ["column", "group", "multiples", "stack"] as const) {
    const a = await createMatrixGalleryCopy(origin, request(kind), stillCurrent, server);
    const b = await createMatrixGalleryCopy(origin, request(kind, [draft.rowIds![1]]), stillCurrent, server);
    assert.notEqual(a.id, b.id, kind);
    assert.deepEqual(await createMatrixGalleryCopy(origin, request(kind), stillCurrent, server), a);
    const publicA = entries.get(a.id)!.body.document;
    assert.equal(publicA, entries.get(b.id)?.body.document);
    assert.doesNotMatch(publicA, /row-sentinel|col-sentinel|synthetic-library/);
    assert.equal(readChartDocument(publicA).spec.kind, kind);
  }
  assert.equal(saved.length, 8);
  assert.deepEqual(entries.get(source.id), source);
});

test("the same source row and column sets use source order, and invalid selections never write", async () => {
  const { server, saved, entries } = transport();
  const normal = request("group", draft.rowIds);
  const reverse = { ...normal, rows: [...normal.rows].reverse(), columns: [...normal.columns].reverse() };
  const canonical = await createMatrixGalleryCopy(origin, normal, stillCurrent, server);
  assert.deepEqual(await createMatrixGalleryCopy(origin, reverse, stillCurrent, server), canonical);
  const chart = readChartDocument(entries.get(canonical.id)!.body.document).spec;
  assert.ok("measures" in chart);
  assert.deepEqual(chart.measures.map(measure => measure.label), ["甲列", "乙列"]);
  assert.deepEqual(chart.rows.map(row => row.values), [[0, 2], [0, 2]]);
  for (const bad of [{ ...normal, rows: [normal.rows[0], normal.rows[0]] }, { ...normal, columns: [normal.columns[0], "stale"] }]) {
    await assert.rejects(createMatrixGalleryCopy(origin, bad, stillCurrent, server));
  }
  assert.equal(saved.length, 1);
});

test("an ambiguous legacy receipt is not rebound; explicit confirmation must match both old and new targets", async () => {
  const { server, saved, entries } = transport();
  const a = request(), b = request("column", [draft.rowIds![1]]);
  const legacyDoc = normalizeDocument("chart", serializeChartDocument({
    spec: projectMatrixToGallery(draft, a).spec, appearance: defaultChartAppearance,
  }));
  const legacyId = "work-" + digest(JSON.stringify(["matrix-gallery-v1", origin.library, origin.id, origin.version, legacyDoc]));
  const legacy: Item = { id: legacyId, version: 1, body: { id: legacyId, kind: "chart", document: legacyDoc } };
  entries.set(legacyId, legacy);
  const failed = await createMatrixGalleryCopy(origin, a, stillCurrent, server).catch(error => error);
  assert.ok(failed instanceof LegacyMatrixGalleryCopy);
  assert.equal(failed.confirmation.legacyId, legacyId);
  assert.equal(saved.length, 0);
  await assert.rejects(createMatrixGalleryCopy(origin, { ...b, confirmLegacyCopy: failed.confirmation }, stillCurrent, server),
    error => error instanceof LegacyMatrixGalleryCopy && error.confirmation.targetId !== failed.confirmation.targetId);
  assert.equal(saved.length, 0);
  const copied = await createMatrixGalleryCopy(origin, { ...a, confirmLegacyCopy: failed.confirmation }, stillCurrent, server);
  assert.equal(copied.id, failed.confirmation.targetId);
  assert.notEqual(copied.id, legacyId);
  assert.deepEqual(entries.get(legacyId), legacy);
  assert.deepEqual(await createMatrixGalleryCopy(origin, a, stillCurrent, server), copied);
  assert.equal(saved.length, 1);
});
