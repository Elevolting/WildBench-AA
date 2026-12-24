import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { createServerApp } from "../src/backend/server";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { restore, WorkStore } from "../src/backend/work-library/store";
import { createCalibrationSnapshot, readCalibrationSnapshot, serializeCalibrationSnapshot } from "../src/shared/charts/calibration-snapshot";
import { intervalMatrixWorkHeader, intervalMatrixWorkMode } from "../src/shared/matrix-interval-work";
import { calibrationGalleryTargetInput, calibrationGalleryTokens, calibrationMatrixWorkMode, calibrationSourceUtf8,
  readCalibrationMatrixWorkDocument } from "../src/shared/matrix-calibration-work";
import { itemsRoute, normalizeDocument, readPortable, type Item } from "../src/shared/work-items";
import { sampleHeaders } from "../src/shared/work-library";
import { connect } from "./mcp-client";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { readThumbnail, RestrictedThumbnail } from "../src/app/builder/studio/work-thumbnail-data";

const sourceId = "native-utf8-calibration";
const build = { version: "test", buildId: "calibration-matrix-work-core" };
const chart = { kind: "calibration", title: "合成校准图", description: "原作者文字，保留置信度和拒答。", source: "合成观测", referenceUrl: "#",
  x: { label: "原置信度", unit: "%", format: "percent", scale: "linear", better: "higher", reversed: false },
  y: { label: "原实际正确率", unit: "%", format: "percent", scale: "linear", better: "higher", reversed: true },
  calibrationObservations: [
    ...Array.from({ length: 20 }, (_, i) => ({ name: "同名", provider: "同厂", series: "甲", benchmark: "基准甲",
      confidence: 0, correct: i % 2 === 0 })),
    { name: "同名", provider: "同厂", series: "甲", benchmark: "基准甲", confidence: 0, correct: null },
    { name: "同名", provider: "同厂", series: "乙", benchmark: "基准甲", confidence: .5, correct: false },
  ],
};
const nativeBytes = "\uFEFF" + JSON.stringify(chart, null, 2);
const sha = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const wire = serializeCalibrationSnapshot;
type Receipt = { snapshot: Item; replayed: boolean };

test("calibration source proof preserves the exact UTF-8 representation, including a BOM", () => {
  assert.deepEqual(new TextDecoder("utf-8", { ignoreBOM: true }).decode(calibrationSourceUtf8(nativeBytes)), nativeBytes);
  assert.notEqual(sha(calibrationSourceUtf8(nativeBytes)), sha(calibrationSourceUtf8(nativeBytes.slice(1))));
  assert.throws(() => calibrationSourceUtf8("坏字" + String.fromCharCode(0xd800)), /逐字核对/);
});

test("real calibration matrix route pins active UTF-8 source, freezes origin, and protects edit, receipts and history", async t => {
  const dir = mkdtempSync(join(tmpdir(), "m17-calibration-work-"));
  let store: WorkStore | undefined = new WorkStore(dir);
  t.after(() => { store?.close(); rmSync(dir, { recursive: true, force: true }); });
  let app = createApi(build, store);
  const library = libraryIdentity(store).id;
  const joined = { ...sampleHeaders, "X-WildBench-Library": library };
  const dedicated = { ...joined, [intervalMatrixWorkHeader]: calibrationMatrixWorkMode };
  const interval = { ...joined, [intervalMatrixWorkHeader]: intervalMatrixWorkMode };
  const url = (id: string, suffix = "") => "http://127.0.0.1" + itemsRoute + (id ? "/" + id : "") + suffix;
  const get = (id: string, headers: Record<string, string> = dedicated, suffix = "") => app.request(url(id, suffix), { headers });
  const put = (id: string, document: string, baseVersion: number, operationId: string, headers: Record<string, string> = dedicated,
    kind: Item["body"]["kind"] = "matrix") => app.request(url(id), {
    method: "PUT", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ body: { id, kind, document }, baseVersion, operationId }),
  });
  const post = (id: string, action: string, value: object, headers: Record<string, string> = dedicated) => app.request(url(id, action), {
    method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(value),
  });
  const expectIssue = async (r: Response, status: number, error: string) => {
    const body = await r.json() as { error: string; current?: unknown };
    assert.equal(r.status, status, error + " expected; got " + JSON.stringify(body));
    assert.equal(body.error, error);
    assert.equal(body.current ?? undefined, undefined);
  };
  const conflict = (r: Response) => expectIssue(r, 409, "CALIBRATION_MATRIX_SOURCE_CONFLICT");
  const tokens = (text: string) => calibrationGalleryTokens(sha(calibrationGalleryTargetInput(text)));
  const from = { library, id: sourceId, version: 1, rawSha256: sha(calibrationSourceUtf8(nativeBytes)) };
  const choice = { mode: "series", firstObservations: [1] } as const;
  assert.equal((await put(sourceId, nativeBytes, 0, "seed-calibration-chart", joined, "chart")).status, 200);

  const initial = createCalibrationSnapshot(nativeBytes, from, choice);
  const text = wire(initial), claims = tokens(text), { id } = claims;
  const create = () => put(id, text, 0, claims.operationId);
  assert.equal(normalizeDocument("matrix", text, "private-work"), text);
  assert.throws(() => normalizeDocument("matrix", text), /不是 WildBench/);
  assert.throws(() => readPortable(JSON.stringify({ id, version: 1, body: { id, kind: "matrix", document: text } })), /不是 WildBench/);
  await expectIssue(await put(id, text, 0, claims.operationId, sampleHeaders), 403, "LIBRARY_REQUIRED");
  await expectIssue(await put(id, text, 0, claims.operationId, interval), 403, "PRIVATE_CALIBRATION_WORK_REQUIRED");
  await expectIssue(await put(id, text, 0, claims.operationId, { ...dedicated, "X-WildBench-Library": "wrong" }), 409, "LIBRARY_CHANGED");
  const noHash = wire(createCalibrationSnapshot(nativeBytes, { library, id: sourceId, version: 1 }, choice));
  await expectIssue(await put(tokens(noHash).id, noHash, 0, tokens(noHash).operationId), 422, "INVALID");
  const noBomProof = wire(createCalibrationSnapshot(nativeBytes, { ...from, rawSha256: sha(nativeBytes.slice(1)) }, choice));
  await conflict(await put(tokens(noBomProof).id, noBomProof, 0, tokens(noBomProof).operationId));
  const forged = structuredClone(initial);
  forged.observations.pop(); // A refusal; visible point could be identical even though full raw cohort differs.
  forged.origin.cohorts[0].count--;
  const forgery = wire(forged);
  await conflict(await put(tokens(forgery).id, forgery, 0, tokens(forgery).operationId));
  assert.equal(store.get(id), null);
  assert.equal(store.get(tokens(forgery).id), null);

  const created = await create();
  assert.equal(created.status, 200);
  const first = await created.json() as Receipt;
  assert.deepEqual(first, { snapshot: { id, version: 1, body: { id, kind: "matrix", document: text } }, replayed: false });
  assert.deepEqual(readCalibrationMatrixWorkDocument(text).origin.source, from);
  const summary = store.directory().find(row => row.id === id);
  assert.deepEqual([summary?.title, summary?.kind, summary?.count], ["合成校准图", "matrix", 21]);
  const list = async (headers: Record<string, string>) => (await app.request(url(""), { headers })).json() as Promise<{ items: { id: string }[] }>;
  assert.equal((await list(sampleHeaders)).items.some(row => row.id === id), false);
  const visible = await list(joined);
  assert.equal(visible.items.some(row => row.id === id), true);
  for (const blocked of [from.rawSha256, "captured", "observations"]) {
    assert.ok(!JSON.stringify(visible).includes(blocked));
  }
  await expectIssue(await get(id, joined), 403, "PRIVATE_CALIBRATION_WORK_REQUIRED");
  bindLibrary(library);
  try {
    const server = createServerApp(build, null, store);
    await assert.rejects(readThumbnail({ id, library, kind: "matrix", version: 1 }, new AbortController().signal,
      async (input, init) => server.request(String(input), init)), RestrictedThumbnail);
  } finally { bindLibrary(); }
  await expectIssue(await get(id, joined, "/history"), 403, "PRIVATE_CALIBRATION_WORK_REQUIRED");
  const receiptHeaders = { ...dedicated, "X-WildBench-Operation": claims.operationId };
  await expectIssue(await get(id, { ...joined, "X-WildBench-Operation": claims.operationId }, "/receipt"),
    403, "PRIVATE_CALIBRATION_WORK_REQUIRED");
  assert.deepEqual(await (await get(id, receiptHeaders, "/receipt")).json(), { version: 1, acceptedVersion: 1 });
  await expectIssue(await post(id, "/publications", { baseVersion: 1 }), 409, "PRIVATE_CALIBRATION_PUBLICATION_UNSUPPORTED");
  await expectIssue(await get(id, dedicated, "/publications"), 404, "NOT_FOUND");
  await expectIssue(await get(id, { ...dedicated, "X-WildBench-Head-Version": "1" }, "/history/1/compare/1"),
    409, "PRIVATE_CALIBRATION_COMPARISON_UNSUPPORTED");

  const other = new WorkStore(dir, { create: false });
  const newRaw = JSON.stringify({ ...chart, title: "来源已到 v2" });
  try {
    other.save({ id: sourceId, baseVersion: 1, operationId: "other-source-v2", body: { id: sourceId, kind: "chart", document: newRaw } });
  } finally { other.close(); }
  const stale = wire(createCalibrationSnapshot(nativeBytes, from, { mode: "series", firstObservations: [22] }));
  await conflict(await put(tokens(stale).id, stale, 0, tokens(stale).operationId));
  const replay = await create();
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), { snapshot: first.snapshot, replayed: true });

  const edited = structuredClone(initial);
  edited.observations[0].current = { confidence: .08, correct: null };
  const editedText = wire(edited), save = await put(id, editedText, 1, "calibration-edit");
  assert.equal(save.status, 200);
  const saved = (await save.json() as Receipt).snapshot;
  assert.equal(saved.version, 2);
  assert.deepEqual(readCalibrationSnapshot(saved.body.document), edited);
  const rebound = structuredClone(edited);
  rebound.observations[0].captured.correct = null;
  await conflict(await put(id, wire(rebound), 2, "cannot-change-capture"));
  const rewrite = structuredClone(edited);
  rewrite.origin.source.rawSha256 = sha("different-source");
  await conflict(await put(id, wire(rewrite), 2, "cannot-change-proof"));
  const ordinary = JSON.stringify({ kind: "matrix", title: "普通", description: "普通说明", source: "合成", referenceUrl: "#",
    measures: [{ label: "值", format: "number", scale: "linear", better: "higher", reversed: false }],
    rows: [{ name: "甲", provider: "合成", group: "甲", values: [0] }] });
  await conflict(await put(id, ordinary, 2, "cannot-downgrade"));
  const refused = await post(id, "/recover", { baseVersion: 2, targetVersion: 1, operationId: "undo-calibration" }, joined);
  await expectIssue(refused, 403, "PRIVATE_CALIBRATION_WORK_REQUIRED");
  const restored = await post(id, "/recover", { baseVersion: 2, targetVersion: 1, operationId: "undo-calibration" });
  assert.equal(restored.status, 200);
  const restoredHead = (await restored.json() as Receipt).snapshot;
  assert.equal(restoredHead.version, 3);
  assert.equal(restoredHead.body.document, text);
  assert.equal(store.get(sourceId)?.body.document, newRaw);

  const backup = store.backup();
  const copy = join(dir, "different-library");
  restore(backup, copy);
  const coldCopy = new WorkStore(copy, { create: false });
  try {
    const otherLibrary = libraryIdentity(coldCopy).id;
    assert.notEqual(otherLibrary, library);
    const copyApi = createApi(build, coldCopy);
    const switched = { ...dedicated, "X-WildBench-Library": otherLibrary };
    for (const suffix of ["", "/history", "/receipt"]) {
      await expectIssue(await copyApi.request(url(id, suffix),
        { headers: { ...switched, "X-WildBench-Operation": claims.operationId } }), 403, "PRIVATE_CALIBRATION_RESTORE_REQUIRED");
    }
    await expectIssue(await copyApi.request(url(id), { method: "PUT", headers: { ...switched, "Content-Type": "application/json" },
      body: JSON.stringify({ body: saved.body, baseVersion: 1, operationId: "calibration-edit" }) }),
      403, "PRIVATE_CALIBRATION_RESTORE_REQUIRED");
    const others = await (await copyApi.request(url(""), { headers: switched })).json() as { items: { id: string }[] };
    assert.equal(others.items.some(row => row.id === id), false);
    await expectIssue(await copyApi.request(url(id, "/metadata"), { headers: switched }), 404, "NOT_FOUND");
    await expectIssue(await copyApi.request(url(id, "/metadata"), { method: "POST",
      headers: { ...switched, "Content-Type": "application/json" }, body: "{}" }), 404, "NOT_FOUND");
    const { client, call, denied } = await connect(coldCopy, [], "modern", null);
    try {
      const visible = await call("list_works", { library: otherLibrary });
      assert.ok(JSON.stringify(visible.items).includes(sourceId));
      assert.ok(!JSON.stringify(visible.items).includes(id));
      await denied("list_versions", { library: otherLibrary, id }, "WORK_NOT_FOUND");
      await denied("query_matrix", { library: otherLibrary, id, version: 3 }, "WORK_NOT_FOUND");
    } finally { await client.close(); }
    assert.throws(() => coldCopy.trash(id, 3, true, otherLibrary));
    assert.throws(() => coldCopy.recover(id, 3, 1, "foreign-recover", otherLibrary));
    assert.deepEqual(coldCopy.history(id).map(row => row.version), [3, 2, 1]);
  } finally { coldCopy.close(); }

  store.close();
  store = undefined;
  store = new WorkStore(dir, { create: false });
  app = createApi(build, store);
  assert.deepEqual(await (await get(id)).json(), restoredHead);
  assert.deepEqual(store.history(id).map(row => row.version), [3, 2, 1]);
});
