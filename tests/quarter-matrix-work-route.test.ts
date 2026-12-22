import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { restore, WorkStore } from "../src/backend/work-library/store";
import { createQuarterSnapshot, projectQuarterSnapshot, readQuarterSnapshot,
  serializeQuarterProjection, serializeQuarterSnapshot } from "../src/shared/charts/quarter-snapshot";
import { quarterSourceUtf8 } from "../src/shared/charts/quarter-snapshot-source";
import { intervalMatrixWorkHeader } from "../src/shared/matrix-interval-work";
import { quarterGalleryTargetInput, quarterGalleryTokens, quarterMatrixWorkMode,
  readQuarterMatrixWorkDocument } from "../src/shared/matrix-quarter-work";
import { itemsRoute, normalizeDocument, readPortable, type Item } from "../src/shared/work-items";
import { sampleHeaders } from "../src/shared/work-library";

const sourceId = "native-private-quarter", build = { version: "test", buildId: "quarter-matrix-work-core" };
const q2 = Date.UTC(2026, 3), q4 = Date.UTC(2026, 9);
const row = { name: "同名", provider: "合成", series: "甲" };
const chart = {
  kind: "quarter", title: "季度合成图", description: "原作者 · UTC 按真实坐标，不是本地自然日。", source: "合成观测", referenceUrl: "#",
  x: { label: "原 UTC 日期", format: "date", scale: "linear", better: "higher", reversed: false },
  y: { label: "原耗时", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true },
  quarterAggregation: "median",
  points: [
    { ...row, x: q2 - .25, y: 0, samples: 0, order: 0 },
    { ...row, x: q2, y: 7, order: -1 },
    { ...row, series: "乙", x: q2 + 1, y: 2, samples: 0 },
    { ...row, x: q4, y: 8, samples: 3 },
  ],
};
const raw = "\uFEFF" + JSON.stringify(chart, null, 2);
const sha = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const wire = serializeQuarterSnapshot;
const tokens = (text: string) => quarterGalleryTokens(sha(quarterGalleryTargetInput(text)));
type Receipt = { snapshot: Item; replayed: boolean };

test("quarter work refuses omission of the raw source proof and is never accepted by ordinary readers", () => {
  const source = { library: "joined", id: sourceId, version: 1 };
  const selection = { mode: "series", firstObservations: [1] } as const;
  const text = wire(createQuarterSnapshot(raw, source, selection));
  assert.equal(new TextDecoder("utf-8", { ignoreBOM: true }).decode(quarterSourceUtf8(raw)), raw);
  assert.notEqual(sha(quarterSourceUtf8(raw)), sha(quarterSourceUtf8(raw.slice(1))));
  assert.throws(() => normalizeDocument("matrix", text, "private-work"), /原始 UTF-8/);
  assert.throws(() => normalizeDocument("matrix", text), /不是 WildBench/);
  assert.throws(() => readPortable(JSON.stringify({ id: "legacy", version: 1, body: { id: "legacy", kind: "matrix", document: text } })),
    /不是 WildBench/);
});

test("real quarter work routes pin same-library native UTC source, isolate summaries, and preserve edit/undo/cold open", async t => {
  const dir = mkdtempSync(join(tmpdir(), "m17-quarter-work-"));
  let store: WorkStore | undefined = new WorkStore(dir);
  t.after(() => { store?.close(); rmSync(dir, { recursive: true, force: true }); });
  let app = createApi(build, store);
  const library = libraryIdentity(store).id;
  const joined = { ...sampleHeaders, "X-WildBench-Library": library };
  const dedicated = { ...joined, [intervalMatrixWorkHeader]: quarterMatrixWorkMode };
  const url = (id: string, suffix = "") => "http://127.0.0.1" + itemsRoute + (id ? "/" + id : "") + suffix;
  const get = (id: string, headers: Record<string, string> = dedicated, suffix = "") => app.request(url(id, suffix), { headers });
  const put = (id: string, document: string, baseVersion: number, operationId: string,
    headers: Record<string, string> = dedicated, kind: Item["body"]["kind"] = "matrix", extra: object = {}) => app.request(url(id), {
    method: "PUT", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ body: { id, kind, document }, baseVersion, operationId, ...extra }),
  });
  const post = (id: string, suffix: string, body: object, headers: Record<string, string> = dedicated) => app.request(url(id, suffix), {
    method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const issue = async (response: Response, status: number, code: string) => {
    const body = await response.json() as { error: string; current?: unknown };
    assert.equal(response.status, status, code + ": " + JSON.stringify(body));
    assert.equal(body.error, code);
    assert.equal(body.current, undefined);
  };
  const conflict = (response: Response) => issue(response, 409, "QUARTER_MATRIX_SOURCE_CONFLICT");
  const source = { library, id: sourceId, version: 1, rawSha256: sha(quarterSourceUtf8(raw)) };
  const choice = { mode: "series", firstObservations: [1] } as const;
  const initial = createQuarterSnapshot(raw, source, choice), text = wire(initial);
  const { id, operationId } = tokens(text);
  const claim = () => put(id, text, 0, operationId);
  const attempt = (body: string) => put(tokens(body).id, body, 0, tokens(body).operationId);
  const list = async (headers: Record<string, string>) => (await get("", headers)).json() as Promise<{ items: { id: string }[] }>;

  assert.equal((await put(sourceId, raw, 0, "native-quarter-v1", joined, "chart")).status, 200);
  assert.equal(store.get(sourceId)?.body.document, raw);
  await issue(await put(id, text, 0, operationId, sampleHeaders), 403, "LIBRARY_REQUIRED");
  await issue(await put(id, text, 0, operationId, { ...joined, [intervalMatrixWorkHeader]: "calibration-v1" }),
    403, "PRIVATE_QUARTER_WORK_REQUIRED");
  await issue(await put(id, text, 0, operationId, { ...dedicated, "X-WildBench-Library": "other" }), 409, "LIBRARY_CHANGED");
  await issue(await put(id, text, 0, operationId, dedicated, "matrix", { unused: 1 }), 422, "INVALID");
  await conflict(await put("wrong-target", text, 0, operationId));
  await conflict(await attempt(wire(createQuarterSnapshot(raw, { ...source, rawSha256: sha(raw.slice(1)) }, choice))));
  const partial = structuredClone(initial);
  partial.observations.pop();
  partial.origin.groups[0].total--;
  await conflict(await attempt(wire(partial)));
  const preedited = structuredClone(initial);
  preedited.observations[0].current.value = 2;
  await conflict(await attempt(wire(preedited)));
  assert.equal(store.get(id), null);
  assert.equal(store.get(tokens(wire(partial)).id), null);
  assert.equal(store.get(tokens(wire(preedited)).id), null);
  assert.equal(store.get("wrong-target"), null);

  assert.equal(normalizeDocument("matrix", text, "private-work"), text);
  assert.deepEqual(readQuarterMatrixWorkDocument(text).origin.source, source);
  const first = await claim();
  assert.equal(first.status, 200);
  const firstSnapshot = { id, version: 1, body: { id, kind: "matrix", document: text } };
  assert.deepEqual(await first.json(), { snapshot: firstSnapshot, replayed: false });
  assert.deepEqual(initial.observations.map(r => [r.rowId, r.utcEpochMs, r.captured]), [
    ["quarter-observation-1", q2 - .25, { value: 0, samples: 0, order: 0 }],
    ["quarter-observation-2", q2, { value: 7, samples: null, order: -1 }],
    ["quarter-observation-4", q4, { value: 8, samples: 3, order: null }],
  ]);
  const summary = store.directory().find(entry => entry.id === id);
  assert.deepEqual([summary?.title, summary?.kind, summary?.count], [chart.title, "matrix", 3]);
  assert.equal((await list(sampleHeaders)).items.some(entry => entry.id === id), false);
  const visible = await list(joined);
  assert.equal(visible.items.some(entry => entry.id === id), true);
  for (const field of ["rawSha256", "captured", "observations", "firstObservations"]) assert.ok(!JSON.stringify(visible).includes(field));
  assert.deepEqual(await (await get(id)).json(), firstSnapshot);
  await issue(await get(id, joined), 403, "PRIVATE_QUARTER_WORK_REQUIRED");
  await issue(await get(id, joined, "/history"), 403, "PRIVATE_QUARTER_WORK_REQUIRED");
  const receipt = { ...dedicated, "X-WildBench-Operation": operationId };
  await issue(await get(id, { ...joined, "X-WildBench-Operation": operationId }, "/receipt"), 403, "PRIVATE_QUARTER_WORK_REQUIRED");
  assert.deepEqual(await (await get(id, receipt, "/receipt")).json(), { version: 1, acceptedVersion: 1 });
  await issue(await get(id, { ...dedicated, "X-WildBench-Head-Version": "1" }, "/history/1/compare/1"),
    409, "PRIVATE_QUARTER_COMPARISON_UNSUPPORTED");
  await issue(await post(id, "/publications", { baseVersion: 1 }), 409, "PRIVATE_QUARTER_PUBLICATION_UNSUPPORTED");
  await issue(await get(id, dedicated, "/publications"), 404, "NOT_FOUND");
  await issue(await get(id, dedicated, "/publications/1"), 404, "NOT_FOUND");
  await issue(await get(id, dedicated, "/publications/1/reviews"), 404, "NOT_FOUND");

  const other = new WorkStore(dir, { create: false });
  const headRaw = JSON.stringify({ ...chart, title: "原图另行修改" });
  try {
    other.save({ id: sourceId, baseVersion: 1, operationId: "native-quarter-v2", body: { id: sourceId, kind: "chart", document: headRaw } });
  } finally { other.close(); }
  const stale = wire(createQuarterSnapshot(raw, source, { mode: "quarters", firstObservations: [2] }));
  await conflict(await attempt(stale));
  assert.deepEqual(await (await claim()).json(), { snapshot: firstSnapshot, replayed: true });

  const edit = structuredClone(initial);
  edit.observations[0].current = { value: 6, samples: null, order: -3 };
  assert.deepEqual(projectQuarterSnapshot(edit).quarters.map(q => [q.values[0], q.observationCounts[0]]),
    [[6, 1], [7, 1], [null, 0], [8, 1]]);
  const publicText = serializeQuarterProjection(edit);
  for (const secret of [source.id, source.library, source.rawSha256, "quarter-observation-", "captured"]) assert.ok(!publicText.includes(secret));
  const saved = await put(id, wire(edit), 1, "quarter-edit");
  assert.equal(saved.status, 200);
  const savedHead = (await saved.json() as Receipt).snapshot;
  assert.equal(savedHead.version, 2);
  assert.deepEqual(readQuarterSnapshot(savedHead.body.document), edit);
  const changedTime = structuredClone(edit);
  changedTime.observations[0].utcEpochMs -= 1000;
  await conflict(await put(id, wire(changedTime), 2, "quarter-wrong-utc"));
  const changedCapture = structuredClone(edit);
  changedCapture.observations[0].captured.samples = null;
  await conflict(await put(id, wire(changedCapture), 2, "quarter-wrong-capture"));
  const changedRule = structuredClone(edit);
  changedRule.chart.quarterAggregation = "sum";
  await conflict(await put(id, wire(changedRule), 2, "quarter-wrong-method"));
  await issue(await put(id, wire(initial), 1, "quarter-stale-edit"), 409, "VERSION_CONFLICT");
  const ordinary = JSON.stringify({ kind: "matrix", title: "普通", description: "普通说明", source: "合成", referenceUrl: "#",
    measures: [{ label: "数值", format: "number", scale: "linear", better: "higher", reversed: false }],
    rows: [{ name: "甲", provider: "合成", group: "甲", values: [0] }] });
  await issue(await put(id, ordinary, 2, "quarter-generic-downgrade", joined), 403, "PRIVATE_QUARTER_WORK_REQUIRED");
  await issue(await put(id, ordinary, 2, "quarter-mode-downgrade"), 422, "INVALID");
  assert.throws(() => store?.save({ id, baseVersion: 2, operationId: "quarter-store-downgrade",
    body: { id, kind: "matrix", document: ordinary } }, undefined, undefined, library), /不能移除/);
  assert.deepEqual(store.history(id).map(entry => entry.version), [2, 1]);

  await issue(await post(id, "/recover", { baseVersion: 2, targetVersion: 1, operationId: "quarter-undo" }, joined),
    403, "PRIVATE_QUARTER_WORK_REQUIRED");
  const reversed = await post(id, "/recover", { baseVersion: 2, targetVersion: 1, operationId: "quarter-undo" });
  assert.equal(reversed.status, 200);
  const restoredHead = (await reversed.json() as Receipt).snapshot;
  assert.equal(restoredHead.version, 3);
  assert.equal(restoredHead.body.document, text);
  assert.equal(store.get(sourceId)?.body.document, headRaw);

  const backup = store.backup();
  const copy = join(dir, "different-library");
  restore(backup, copy);
  const coldCopy = new WorkStore(copy, { create: false });
  try {
    const otherLibrary = libraryIdentity(coldCopy).id;
    assert.notEqual(otherLibrary, library);
    const copiedApi = createApi(build, coldCopy);
    const moved = { ...receipt, "X-WildBench-Library": otherLibrary };
    for (const suffix of ["", "/history", "/receipt"]) {
      await issue(await copiedApi.request(url(id, suffix), { headers: moved }), 403, "PRIVATE_QUARTER_RESTORE_REQUIRED");
    }
    await issue(await copiedApi.request(url(id, "/metadata"), { headers: moved }), 404, "NOT_FOUND");
    const restoredList = (await (await copiedApi.request(url(""), { headers: moved })).json()) as { items: { id: string }[] };
    assert.equal(restoredList.items.some(item => item.id === id), false);
    assert.throws(() => coldCopy.recover(id, 3, 1, "foreign-quarter-recover", otherLibrary));
    assert.throws(() => coldCopy.trash(id, 3, true, otherLibrary));
    assert.deepEqual(coldCopy.history(id).map(entry => entry.version), [3, 2, 1]);
  } finally { coldCopy.close(); }

  store.close();
  store = undefined;
  store = new WorkStore(dir, { create: false });
  app = createApi(build, store);
  assert.deepEqual(await (await get(id)).json(), restoredHead);
  assert.deepEqual(store.history(id).map(entry => entry.version), [3, 2, 1]);
});
