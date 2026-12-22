import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { createProtectedMatrixGalleryCopy } from "../src/app/builder/studio/_matrix/create-matrix-gallery-copy";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { editableChartCopy } from "../src/shared/charts/editable-chart-copy";
import { createProtectedBoxDocument, projectPublicBoxDocument, readProtectedBoxDocument } from "../src/shared/charts/protected-box-document";
import { readMatrixFile, serializeMatrixFile } from "../src/shared/matrix-document";
import { type Item } from "../src/shared/work-items";
import { type WorkSummary } from "../src/shared/work-library";

const origin = { id: "synthetic-source", library: "synthetic-library", version: 3 };
const now = new Date(0).toISOString();

function fixture() {
  const box = readChartSpec(JSON.stringify({
    kind: "box", title: "选择同名来源", description: "合成原文", source: "合成测试", referenceUrl: "#",
    measure: { label: "甲".repeat(50), unit: "ms", format: "number", scale: "linear", reversed: true, better: "lower" },
    whiskerPercentiles: [12.5, 85],
    rows: [0, 1].map(() => ({ name: "同名", provider: "同厂", low: -1, q1: 0, median: 4, q3: 6, high: 6 })),
  }));
  const raw = serializeMatrixFile(editableChartCopy(box, undefined, (kind, i) => kind + "-" + i).draft);
  const draft = readMatrixFile(raw);
  const source: Item = { id: origin.id, version: origin.version, body: { id: origin.id, kind: "matrix", document: raw } };
  const expect = (rows: string[]) => ({ rows, expected: createProtectedBoxDocument(draft, origin, rows) });
  return { draft, source, expect };
}

function fakeServer(source: Item) {
  const saved = new Map<string, Item>(), accepted = new Map<string, string>();
  const writes: { id: string; operationId: string }[] = [];
  let currentLibrary = origin.library, lose = false;
  const entries = () => [source, ...saved.values()];
  const list = async (): Promise<WorkSummary[]> => entries().map(({ id, version, body }) => ({
    id, version, kind: body.kind, title: id, updatedAt: now, count: 2, trashed: false, lastOpened: null,
  }));
  const read = async (id: string) => {
    const item = entries().find(value => value.id === id);
    if (!item) throw new Error("missing mock record");
    return item;
  };
  const digest = async (raw: string | null) => raw === null ? null : createHash("sha256").update(raw).digest("hex");
  return {
    saved, writes, setLibrary: (library: string) => { currentLibrary = library; }, loseNext: () => { lose = true; },
    ports: {
      library: () => currentLibrary, read, list, digest,
      chartReceipt: async (id: string, operationId: string) => accepted.get(id) === operationId,
      submit: async (target: Item, operationId: string, check: () => void) => {
        check();
        writes.push({ id: target.id, operationId });
        if (saved.has(target.id)) throw new Error("duplicate mock PUT");
        assert.equal(target.version, 0);
        saved.set(target.id, { ...target, version: 1 });
        accepted.set(target.id, operationId);
        if (lose) { lose = false; throw new Error("lost mock acknowledgement"); }
      },
    },
  };
}

test("private Gallery create differentiates identical numeric records and canonicalizes selection order", async () => {
  const { source, expect } = fixture();
  const { ports, saved, writes, loseNext } = fakeServer(source);
  const before = source.body.document;
  loseNext();
  const b = await createProtectedMatrixGalleryCopy(origin, expect(["row-1"]), () => true, ports);
  const bAgain = await createProtectedMatrixGalleryCopy(origin, expect(["row-1"]), () => true, ports);
  const a = await createProtectedMatrixGalleryCopy(origin, expect(["row-0"]), () => true, ports);
  const both = await createProtectedMatrixGalleryCopy(origin, expect(["row-1", "row-0"]), () => true, ports);
  const bothAgain = await createProtectedMatrixGalleryCopy(origin, expect(["row-0", "row-1"]), () => true, ports);
  assert.deepEqual(b, bAgain);
  assert.deepEqual(both, bothAgain);
  assert.notEqual(b.id, a.id);
  assert.equal(writes.length, 3);
  assert.ok(writes.every(intent => intent.operationId.startsWith("matrix-box-")));
  const first = readProtectedBoxDocument(saved.get(a.id)!.body.document);
  const second = readProtectedBoxDocument(saved.get(b.id)!.body.document);
  assert.deepEqual(projectPublicBoxDocument(first), projectPublicBoxDocument(second));
  assert.deepEqual(second.privateOrigin.rows.map(row => [row.sourceRowId, row.sourceObservation]), [["row-1", 2]]);
  assert.equal(source.body.document, before);
});

test("private Gallery create rechecks the frozen preview, exact joined source and selected IDs before writing", async () => {
  const { source, expect } = fixture();
  const { ports, writes, setLibrary } = fakeServer(source);
  const b = expect(["row-1"]), a = expect(["row-0"]);
  await assert.rejects(() => createProtectedMatrixGalleryCopy(origin, { ...b, expected: a.expected }, () => true, ports), /预览.*原矩阵不一致/);
  await assert.rejects(() => createProtectedMatrixGalleryCopy(origin, { ...b, rows: ["row-0", "row-0"] }, () => true, ports), /不重复/);
  await assert.rejects(() => createProtectedMatrixGalleryCopy({ ...origin, version: 2 }, b, () => true, ports), /版本已变化/);
  await assert.rejects(() => createProtectedMatrixGalleryCopy(origin, b, () => false, ports), /版本已变化/);
  setLibrary("different-library");
  await assert.rejects(() => createProtectedMatrixGalleryCopy(origin, b, () => true, ports), /版本已变化/);
  assert.equal(writes.length, 0);
});

test("real browser-side protected transport emits just one PUT after losing the acknowledgement", async t => {
  const { source, expect } = fixture();
  const originalFetch = globalThis.fetch;
  bindLibrary(origin.library);
  t.after(() => { globalThis.fetch = originalFetch; bindLibrary(); });
  let copies: Item[] = [], count = 0;
  let acknowledged: string | undefined;
  globalThis.fetch = async (input, init) => {
    const path = new URL(String(input), "http://127.0.0.1").pathname;
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("X-WildBench-Library"), origin.library);
    assert.equal(headers.get("X-WildBench-Sample"), "1");
    if (init?.method === "PUT") {
      count++;
      assert.equal(count, 1);
      const { body, baseVersion, operationId } = JSON.parse(String(init.body));
      assert.equal(baseVersion, 0);
      assert.equal(headers.get("Content-Type"), "application/json");
      assert.equal(path.endsWith("/" + body.id), true);
      assert.equal(readProtectedBoxDocument(body.document).privateOrigin.rows[0].sourceRowId, "row-1");
      assert.match(operationId, /^matrix-box-[a-f0-9]{64}$/);
      copies = [{ id: body.id, version: 1, body }];
      acknowledged = operationId;
      throw new Error("A committed request lost the network acknowledgement");
    }
    if (path.endsWith("/receipt")) {
      assert.equal(headers.get("X-WildBench-Operation"), acknowledged);
      assert.equal(headers.get("X-WildBench-Receipt-Kind"), "chart");
      return Response.json({ version: 1, acceptedVersion: 1 });
    }
    const items = [source, ...copies];
    if (path.endsWith("/work-items")) {
      return Response.json({ items: items.map(({ id, version, body }) => ({ id, version, kind: body.kind, trashed: false })) });
    }
    const item = items.find(({ id }) => path.endsWith("/" + id));
    return item ? Response.json(item) : Response.json({ error: "NOT_FOUND" }, { status: 404 });
  };
  const opened = await createProtectedMatrixGalleryCopy(origin, expect(["row-1"]), () => true);
  assert.equal(copies[0].id, opened.id);
  assert.equal(count, 1);
  const repeated = await createProtectedMatrixGalleryCopy(origin, expect(["row-1"]), () => true);
  assert.deepEqual(repeated, opened);
  assert.equal(count, 1);
});
