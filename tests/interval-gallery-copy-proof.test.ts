import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { WorkStore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { createGalleryIntervalMatrixCopy } from "../src/app/builder/chart-library/create-interval-editable-copy";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import {
  intervalGalleryAxesInput, intervalGalleryTargetInput, intervalGalleryTokens, intervalGalleryWorkDocument,
  intervalSourceIndices, readIntervalGallerySource, readStrictIntervalGallerySource,
} from "../src/shared/charts/interval-gallery-copy-proof";
import { readIntervalMatrixWorkDocument, writeIntervalMatrixWorkDocument,
  intervalMatrixWorkHeader, intervalMatrixWorkMode } from "../src/shared/matrix-interval-work";
import { apiPrefix } from "../src/shared/import-api";
import { itemsRoute, type Item } from "../src/shared/work-items";
import { sampleHeaders } from "../src/shared/work-library";

const sourceId = "native-interval-source";
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const chart = (title: string) => JSON.stringify({
  kind: "interval", title, description: "作者原文", source: "合成资料", referenceUrl: "#",
  measure: { label: "甲".repeat(60), unit: "ms", format: "number", better: "lower", scale: "linear", reversed: true },
  rows: [
    { name: "同名", provider: "同厂", low: -2, value: 0, high: 8, samples: 0, rankRange: "并列 2–4" },
    { name: "同名", provider: "同厂", low: -2, value: 0, high: 8, samples: null, rankRange: "第5-7（开放）" },
  ],
});

test("interval Gallery copy proof accepts only canonical original indices and dedicated operation namespace", () => {
  assert.deepEqual(intervalSourceIndices(2, [1, 0]), [0, 1]);
  assert.throws(() => intervalSourceIndices(2, [0, 0]), /不重复/);
  assert.throws(() => readIntervalGallerySource({ id: sourceId, version: 1, indices: [1, 0] }), /按原图顺序/);
  assert.throws(() => readIntervalGallerySource({ id: sourceId, version: 1, indices: [100] }), /有效且不重复/);
  assert.throws(() => readIntervalGallerySource({ id: sourceId, version: 1, indices: [1], unchecked: true }), /缺少原图/);
  const from = readIntervalGallerySource({ id: sourceId, version: 1, indices: [1] });
  const axes = hash(intervalGalleryAxesInput("synthetic-lib", from));
  const savedChart = chart("同名区间");
  const spec = readStrictIntervalGallerySource(savedChart);
  const extra = JSON.parse(savedChart);
  extra.rows[1].unknownRankBasis = "原稿附加字段";
  assert.throws(() => readStrictIntervalGallerySource(JSON.stringify(extra)), /unknownRankBasis.*无法无损保留/);
  assert.throws(() => readStrictIntervalGallerySource(savedChart.replace('"samples":0', '"sam\\u0070les":2,"samples":0')), /重复字段/);
  if (spec.kind !== "interval") throw new Error("fixture");
  const document = intervalGalleryWorkDocument(spec, from, axes);
  const tokens = intervalGalleryTokens(hash(intervalGalleryTargetInput("synthetic-lib", from, document)));
  assert.match(tokens.operationId, /^gallery-interval-[a-f0-9]{64}$/);
  const saved = readIntervalMatrixWorkDocument(document);
  assert.equal(saved.draft.spec.rows[0].sourceObservation, 2);
  assert.equal(saved.draft.spec.rows[0].values[3], null);
  assert.equal(saved.intervalTransfer.rankRanges[0].text, "第5-7（开放）");
  assert.equal(document.includes("synthetic-lib"), false);
  assert.equal(document.includes(sourceId), false);
});

test("real Gallery interval action authenticates source in SQLite, refuses stale and forged copies and never resends a lost PUT", async t => {
  const dir = mkdtempSync(join(tmpdir(), "wildbench-gallery-interval-proof-"));
  const store = new WorkStore(dir);
  const api = createApi({ version: "test", buildId: "gallery-interval-proof" }, store);
  const library = libraryIdentity(store).id;
  const initial = chart("同名原生区间");
  const captured: Item = { id: sourceId, version: 1, body: { id: sourceId, kind: "chart", document: initial } };
  store.save({ id: sourceId, baseVersion: 0, operationId: "seed-native-interval", body: { ...captured.body } });
  bindLibrary(library);
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; bindLibrary(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  const writes: { id: string; data: { baseVersion: number; intervalSource: unknown; operationId: string; body: Item["body"] } }[] = [];
  let loseAck = true, advanceSourceBeforePut = false;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), "http://127.0.0.1");
    assert.ok(url.pathname.startsWith(apiPrefix));
    url.pathname = url.pathname.slice(apiPrefix.length);
    assert.equal(new Headers(init?.headers).get("X-WildBench-Library"), library);
    if (init?.method === "PUT") {
      assert.equal(new Headers(init.headers).get(intervalMatrixWorkHeader), intervalMatrixWorkMode);
      const data = JSON.parse(String(init.body)) as (typeof writes)[number]["data"];
      writes.push({ id: data.body.id, data });
      if (advanceSourceBeforePut) {
        advanceSourceBeforePut = false;
        store.save({ id: sourceId, baseVersion: 1, operationId: "source-head-moved",
          body: { ...captured.body, document: chart("在两次读取之后变成 v2") } });
      }
      const result = await api.request(url.href, init);
      if (loseAck) {
        loseAck = false;
        assert.equal(result.status, 200);
        throw new Error("network lost committed acknowledgement");
      }
      return result;
    }
    return api.request(url.href, init);
  };
  const first = await createGalleryIntervalMatrixCopy({ library, item: captured, indices: [0] }, () => true);
  assert.equal(first.version, 1);
  assert.equal(writes.length, 1);
  const firstRaw = store.get(first.id)!.body.document as string;
  const firstDraft = readIntervalMatrixWorkDocument(firstRaw);
  assert.deepEqual([firstDraft.draft.spec.rows[0].sourceObservation, firstDraft.draft.spec.rows[0].values[3],
    firstDraft.intervalTransfer.rankRanges[0].text], [1, 0, "并列 2–4"]);
  for (const privatePart of [library, sourceId, "intervalSource"]) assert.equal(firstRaw.includes(privatePart), false);
  assert.deepEqual(await createGalleryIntervalMatrixCopy({ library, item: captured, indices: [0] }, () => true), first);
  assert.equal(writes.length, 1);
  assert.equal(store.history(first.id).length, 1);

  const native = readChartSpec(initial);
  if (native.kind !== "interval") throw new Error("fixture");
  const proof = { id: sourceId, version: 1, indices: [0, 1] };
  const honest = intervalGalleryWorkDocument(native, proof, hash(intervalGalleryAxesInput(library, proof)));
  const tampered = readIntervalMatrixWorkDocument(honest);
  tampered.intervalTransfer.rankRanges[0].text = "结构合法但不是原图名次";
  const forged = writeIntervalMatrixWorkDocument(tampered);
  const forgedTokens = intervalGalleryTokens(hash(intervalGalleryTargetInput(library, proof, forged)));
  const request = (id: string, body: unknown) => api.request("http://127.0.0.1" + itemsRoute + "/" + id, {
    method: "PUT", headers: { ...sampleHeaders, "X-WildBench-Library": library,
      [intervalMatrixWorkHeader]: intervalMatrixWorkMode, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const forgedBase = { baseVersion: 0, operationId: forgedTokens.operationId,
    body: { id: forgedTokens.id, kind: "matrix", document: forged } };
  const reserved = await request(forgedTokens.id, forgedBase);
  assert.equal(reserved.status, 409);
  assert.equal((await reserved.json() as { error: string }).error, "OPERATION_CONFLICT");
  const mismatch = await request(forgedTokens.id, { ...forgedBase, intervalSource: proof });
  assert.equal(mismatch.status, 409);
  assert.equal((await mismatch.json() as { error: string }).error, "INTERVAL_MATRIX_SOURCE_CONFLICT");
  assert.equal(store.get(forgedTokens.id), null);

  advanceSourceBeforePut = true;
  await assert.rejects(() => createGalleryIntervalMatrixCopy({ library, item: captured, indices: [1] }, () => true), /版本或框选已变化/);
  assert.equal(writes.length, 2);
  assert.equal(store.get(writes[1].id), null);
  assert.equal(store.get(sourceId)?.version, 2);
  assert.equal(store.history(first.id).length, 1);
  // The earlier exact receipt still succeeds; a new write using that retired source cannot.
  const same = await request(first.id, writes[0].data);
  assert.equal(same.status, 200);
  assert.equal((await same.json() as { replayed: boolean }).replayed, true);
  assert.deepEqual(await createGalleryIntervalMatrixCopy({ library, item: captured, indices: [0] }, () => true), first);
  assert.equal(writes.length, 2);

  const live = store.get(sourceId) as unknown as Item;
  const second = await createGalleryIntervalMatrixCopy({ library, item: live, indices: [1] }, () => true);
  assert.notEqual(second.id, first.id);
  assert.equal(writes.length, 3);
  const stored = readIntervalMatrixWorkDocument(store.get(second.id)!.body.document as string);
  assert.deepEqual([stored.draft.spec.rows[0].sourceObservation, stored.draft.spec.rows[0].values[3],
    stored.intervalTransfer.rankRanges[0].text], [2, null, "第5-7（开放）"]);
  assert.equal(store.get(sourceId)?.body.document, chart("在两次读取之后变成 v2"));

  // A historical native chart opened by the old reader can still contain
  // a field it does not project. A raw private request must not bypass the new gate.
  const updated = JSON.parse(chart("旧版原图含附加字段"));
  updated.rows[0].unknownRankBasis = "带附加口径";
  const historical = JSON.stringify(updated);
  store.save({ id: sourceId, baseVersion: 2, operationId: "source-v3-with-extra",
    body: { ...captured.body, document: historical } });
  const omitted = readChartSpec(historical);
  if (omitted.kind !== "interval") throw new Error("fixture");
  const unchecked = { id: sourceId, version: 3, indices: [0] };
  const wouldDrop = intervalGalleryWorkDocument(omitted, unchecked, hash(intervalGalleryAxesInput(library, unchecked)));
  const wouldDropTokens = intervalGalleryTokens(hash(intervalGalleryTargetInput(library, unchecked, wouldDrop)));
  const bypass = await request(wouldDropTokens.id, { baseVersion: 0, operationId: wouldDropTokens.operationId, intervalSource: unchecked,
    body: { id: wouldDropTokens.id, kind: "matrix", document: wouldDrop } });
  assert.equal(bypass.status, 409);
  assert.equal((await bypass.json() as { error: string }).error, "INTERVAL_MATRIX_SOURCE_CONFLICT");
  assert.equal(store.get(wouldDropTokens.id), null);
});
