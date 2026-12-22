import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { prepareGalleryBenchmarkEditionCopy } from "../src/app/builder/chart-library/create-benchmark-edition-editable-copy";
import { benchmarkEditionEditOperation, prepareStudioBenchmarkEditionSave, readStudioBenchmarkEditionItem }
  from "../src/app/builder/studio/_matrix/studio-benchmark-edition-work";
import { ProtectedMatrixSaveUnconfirmed } from "../src/app/builder/studio/_matrix/studio-protected-matrix-transport";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { editBenchmarkEditionMatrixWork, readBenchmarkEditionMatrixWork } from "../src/shared/charts/benchmark-edition-matrix-work";
import { apiPrefix } from "../src/shared/import-api";
import { benchmarkEditionMatrixWorkMode, benchmarkEditionGalleryWorkPrefix } from "../src/shared/matrix-benchmark-edition-work";
import { intervalMatrixWorkHeader } from "../src/shared/matrix-interval-work";
import { itemsRoute, type Item } from "../src/shared/work-items";

test("benchmark creation and edit retain stable operation-only reconciliation, reject a raced source, and never overwrite an edited copy", async t => {
  const dir = mkdtempSync(join(tmpdir(), "m17-gallery-benchmark-editions-"));
  const store = new WorkStore(dir);
  const api = createApi({ version: "test", buildId: "benchmark-edition-gallery-action" }, store);
  const library = libraryIdentity(store).id, id = "native-editions-gallery";
  const row = { name: "合成同名", provider: "合成厂", group: "合成组" };
  const axis = { format: "number", scale: "linear", better: "higher", reversed: false };
  const spec = {
    kind: "benchmark-editions", title: "合成固定版", description: "作者原话：评测版本样本数不同。", source: "合成来源", referenceUrl: "#",
    editions: [{ label: "固定左 A", source: "左源", protocol: "合成协议 · 20 条", referenceUrl: "https://example.test/a" },
      { label: "固定右 B", source: "右源", protocol: "合成协议 · 35 条", referenceUrl: "https://example.test/b" }],
    editionMetrics: [
      { label: "原值对一", unit: "分", maximum: 100, definitions: ["同定义", "同定义"] },
      { label: "原值对二", unit: "分", maximum: 10, definitions: ["左定义", "右定义"] },
    ],
    measures: [
      { ...axis, label: "第一对左", unit: "分/20条" }, { ...axis, label: "第一对右", unit: "分/35条" },
      { ...axis, label: "第二对左" }, { ...axis, label: "第二对右" },
    ],
    rows: [
      { ...row, values: [0, null, 1, 2] },
      { ...row, values: [9, 0, 3, null] },
      { ...row, values: [1, 2, 3, 4], hidden: true },
    ],
  };
  const raw = "\uFEFF" + JSON.stringify(spec, null, 2);
  const chart: Item = { id, version: 1, body: { id, kind: "chart", document: raw } };
  store.save({ id, body: { ...chart.body }, baseVersion: 0, operationId: "seed-bench-native" });
  bindLibrary(library);
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; bindLibrary(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  const packets: { body: Item["body"]; baseVersion: number; operationId: string }[] = [];
  let loseNextPut = true, loseNextExact = false, race = false;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), "http://127.0.0.1");
    assert.ok(url.pathname.startsWith(apiPrefix));
    url.pathname = url.pathname.slice(apiPrefix.length);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("X-WildBench-Library"), library);
    if (init?.method === "PUT") {
      assert.equal(headers.get(intervalMatrixWorkHeader), benchmarkEditionMatrixWorkMode);
      const packet = JSON.parse(String(init.body)) as (typeof packets)[number];
      packets.push(packet);
      if (race) {
        race = false;
        store.save({ id, baseVersion: 1, operationId: "peer-editions-v2", body: { ...chart.body,
          document: JSON.stringify({ ...spec, title: "原图已到 v2" }),
        } });
      }
      const response = await api.request(url, init);
      if (loseNextPut) {
        loseNextPut = false;
        assert.equal(response.status, 200);
        loseNextExact = true;
        throw new Error("synthetic lost PUT acknowledgment");
      }
      return response;
    }
    if (url.pathname.startsWith(itemsRoute + "/" + benchmarkEditionGalleryWorkPrefix)) {
      assert.equal(headers.get(intervalMatrixWorkHeader), benchmarkEditionMatrixWorkMode);
      if (!url.pathname.endsWith("/receipt") && loseNextExact) {
        loseNextExact = false;
        throw new Error("synthetic lost exact protected GET acknowledgment");
      }
    }
    return api.request(url, init);
  };

  const live = () => true;
  const selection = { editionOrdinals: [1, 2], metricOrdinals: [1], rowOrdinals: [2, 1] } as const;
  const captured = { library, item: chart, selection };
  await assert.rejects(prepareGalleryBenchmarkEditionCopy({ ...captured,
    selection: { ...selection, editionOrdinals: [1, 2, 3] as unknown as [1, 2] } }, live), /原定两版/);
  const create = await prepareGalleryBenchmarkEditionCopy(captured, live);
  await assert.rejects(create.verify(), ProtectedMatrixSaveUnconfirmed);
  assert.equal(packets.length, 0);
  await assert.rejects(create.commit(), ProtectedMatrixSaveUnconfirmed);
  await assert.rejects(create.commit(), ProtectedMatrixSaveUnconfirmed);
  assert.equal(packets.length, 1);
  assert.match(packets[0].operationId, /^gallery-benchmark-editions-[a-f0-9]{64}$/);
  const created = await create.verify();
  assert.deepEqual(created, { id: packets[0].body.id, version: 1, preservedEdits: false });

  const base = await readStudioBenchmarkEditionItem(library, created.id);
  const work = readBenchmarkEditionMatrixWork(base.body.document);
  assert.deepEqual(work.native.spec.rows.map(row => row.values), [[0, null], [9, 0]]);
  assert.deepEqual(work.native.spec.editionMetrics, [spec.editionMetrics[0]]);
  assert.deepEqual(work.native.spec.editions.map(e => e.protocol), ["合成协议 · 20 条", "合成协议 · 35 条"]);
  const wire = editBenchmarkEditionMatrixWork(work, [
    { rowId: work.rows[1].rowId, columnId: work.pairs[0].columns[1].columnId, value: 35 },
  ]);
  const operation = await benchmarkEditionEditOperation(library, base, wire);
  const edit = prepareStudioBenchmarkEditionSave(library, base, wire, operation);
  await assert.rejects(edit.verify(), ProtectedMatrixSaveUnconfirmed);
  loseNextPut = true;
  await assert.rejects(edit.commit(), ProtectedMatrixSaveUnconfirmed);
  await assert.rejects(edit.commit(), ProtectedMatrixSaveUnconfirmed);
  assert.equal(packets.length, 2);
  await assert.rejects(prepareStudioBenchmarkEditionSave(library, base, wire, "other-edit").verify(), ProtectedMatrixSaveUnconfirmed);
  const edited = await edit.verify();
  assert.equal(edited.version, 2);
  assert.equal(edited.body.document, wire);
  const same = prepareStudioBenchmarkEditionSave(library, edited, edited.body.document, "checked-no-op");
  assert.deepEqual(await same.commit(), edited);
  assert.equal(packets.length, 2);
  const reused = await (await prepareGalleryBenchmarkEditionCopy(captured, live)).commit();
  assert.deepEqual(reused, { id: created.id, version: 2, preservedEdits: true });
  assert.equal(packets.length, 2);

  race = true;
  const raced = await prepareGalleryBenchmarkEditionCopy({ ...captured, selection: { ...selection, metricOrdinals: [2] } }, live);
  await assert.rejects(raced.commit(), /没有写入/);
  assert.equal(packets.length, 3);
  assert.equal(store.get(raced.id), null);
  assert.equal(store.get(id)?.version, 2);
  assert.equal(store.get(edited.id)?.body.document, wire);
  assert.deepEqual(await create.verify(), reused);
  assert.equal(packets.length, 3);
});
