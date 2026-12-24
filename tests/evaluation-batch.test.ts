import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { restore, WorkStore, type DatabaseSync } from "../src/backend/work-library/store";
import { evaluationBatchRoute, evaluationRequestText, type EvaluationBatch,
  type EvaluationReceipt, type EvaluationTarget } from "../src/shared/evaluation-batch";
import { HistoryEvaluationChecks, readEvaluationRecord } from "../src/shared/evaluation-record";
import { prepareEvaluationImport } from "../src/shared/evaluation-import";
import { reviewEvaluationQuantities } from "../src/shared/evaluation-quantities";
import { defaultMatrixAppearance, serializeMatrixDraft } from "../src/shared/matrix-document";
import { sampleHeaders, type WorkBoard } from "../src/shared/work-library";

const path = evaluationBatchRoute;
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const sqlite = process.getBuiltinModule("node:sqlite") as { DatabaseSync: new (file: string) => DatabaseSync };
const settings = { scoreDirection: "high", latencyDirection: "low", latencyUnit: "s", scoreState: "status" };
const mapping = { modelId: "id", score: "q", latencyMs: "t", endpoint: "api", effort: "tier", source: "ref" };
const observations = [
  { id: "zero", q: 0, status: "有效", t: null, api: "A", tier: "low", ref: "sample-zero" },
  { id: "skip", q: null, status: "未参评", t: null, api: "B", tier: "low", ref: "sample-skip" },
  { id: "manual", q: 85, status: "有效", t: 0.12, api: "A", tier: "max", ref: "sample-score" },
  { id: "empty", q: null, status: "缺测", t: 0, api: "B", tier: "max", ref: "sample-empty" },
];
function board(id: string) {
  return { id, updatedAt: "2026-01-01T00:00:00Z", customColors: {}, dataset: {
    title: "同名单榜", source: "合成", sourceUrl: "#", metric: "质量", sortDirection: "desc", costLabel: "USD/task",
    models: observations.map(({ id: rowId, api: endpoint, tier: reasoningEffort }) => ({
      rowId, name: "同名", provider: "Lab", score: 82, cost: 3, taskMinutes: 7, publicApi: true, endpoint,
      originalMeasurement: { score: rowId === "manual" ? 81 : 82, cost: 3, source: "原测", sourceUrl: "#",
        evaluation: { dataset: "OCR", datasetVersion: "3", task: "合成", date: "2026-11-10", sampleCount: 10,
          modelVersion: "v2", reasoningEffort } },
    })).reverse(),
  } } satisfies WorkBoard;
}
function scope(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "wb-batch-eval-"));
  const folder = join(dir, "live");
  const store = new WorkStore(folder);
  const library = libraryIdentity(store).id;
  const app = createApi({ version: "test", buildId: "evaluation" }, store);
  const file = join(folder, "workspace.sqlite");
  const db = new sqlite.DatabaseSync(file);
  const headers = { ...sampleHeaders, "X-WildBench-Library": library, "Content-Type": "application/json" };
  const post = (body: unknown, suffix = "", h: Record<string, string> = headers) =>
    app.request(path + suffix, { method: "POST", headers: h, body: JSON.stringify(body) });
  const text = JSON.stringify(observations);
  const table = prepareEvaluationImport("json", text);
  function seed(id: string): EvaluationTarget {
    const body = board(id);
    for (let n = 0; n < 7; n++) store.save({ id, operationId: id + n, baseVersion: n, body });
    const review = reviewEvaluationQuantities(table, mapping, settings, { library, id, version: 7, dataset: body.dataset });
    return { review, settings: { ...settings }, mapping: { ...mapping }, format: "json",
      fileDigest: sha(text), conversionConfirmed: true, accept: [
        { rowId: "manual", field: "score", override: true }, { rowId: "manual", field: "latencyMs" },
        { rowId: "zero", field: "score" }, { rowId: "empty", field: "score" }, { rowId: "skip", field: "score" },
      ] };
  }
  // Deliberately supply targets and records in the opposite order to storage.
  const command: EvaluationBatch = { library, batchId: "abc", targets: [seed("B"), seed("A")] };
  function edit(id: string, modify: (body: WorkBoard) => void) {
    const work = store.get(id)!;
    modify(work.body as unknown as WorkBoard);
    store.save({ id, baseVersion: work.version, body: work.body, operationId: "edit" + id + work.version });
  }
  t.after(() => {
    db.close();
    store.close();
    if (!process.env.WB_KEEP_TEST_DATA) rmSync(dir, { recursive: true, force: true });
  });
  return { store, command, post, app, headers, edit, db, dir, bytes: () => readFileSync(file) };
}

test("explicit decisions protect 82 and untouched rows; another writer reaching 83 invalidates the entire old selection", async t => {
  const { store, command, post, edit, bytes } = scope(t);
  const first = structuredClone(command);
  first.targets[0].accept = [];
  first.targets[1].accept = [{ rowId: "manual", field: "score", override: true }];
  assert.equal((await post(first)).status, 200);
  const a = store.get("A")!, b = store.get("B")!;
  assert.deepEqual([a.version, b.version], [8, 7]);
  const expected = board("A").dataset;
  expected.models.find(r => r.rowId === "manual")!.score = 85;
  assert.deepEqual(a.body.dataset, expected);
  assert.deepEqual(b.body, board("B"));
  const receipt = store.evaluationReceipt("abc")!;
  assert.equal(receipt.targets[1].acceptedVersion, null);
  assert.equal(receipt.targets[1].cells.find(c => c.rowId === "manual" && c.field === "score")?.reason, "conflict");
  edit("B", body => { body.dataset.models.find(r => r.rowId === "manual")!.score = 83; });
  const before = bytes();
  const stale = await post({ ...command, batchId: "stale", targets: [command.targets[0]] });
  assert.equal(stale.status, 409);
  assert.deepEqual(await stale.json(), { error: "VERSION_CONFLICT" });
  assert.deepEqual(bytes(), before);
});

test("server reconstructs matching, units, ranges, source state and per-cell choices before a first write", async t => {
  const { post, command, bytes, headers, app } = scope(t);
  const before = bytes();
  assert.equal((await post(command, "", { ...sampleHeaders, "Content-Type": "application/json" })).status, 403);
  assert.equal((await post(command, "", { ...headers, "X-WildBench-Library": "other" })).status, 409);
  assert.equal((await app.request(path, { headers: sampleHeaders })).status, 403);
  assert.equal((await post({ ...command, targets: [...command.targets, command.targets[0]] })).status, 422);
  const invalid: Array<(target: EvaluationTarget) => void> = [
    m => { m.review.rows[2].latencyMs = { state: "measured", value: 119 }; },
    m => { m.review.rows[1].score = { state: "measured", value: 1e10 }; },
    m => { m.review.rows[0].endpoint = "B"; },
    m => { m.review.rows[1].effort = "max"; },
    m => { m.settings.scoreDirection = "low"; },
    m => { m.settings.costUnit = "USD/1M Tokens"; },
    m => { m.mapping.endpoint = "id"; },
    m => { m.settings.scoreState = ""; },
    m => { m.conversionConfirmed = false; },
    m => { m.accept[0].override = false; },
    m => { m.accept.push(m.accept[0]); },
    m => { m.accept.push({ rowId: "manual", field: "cost" }); },
    m => { Object.assign(m.review.rows[0], { unrelated: "secret" }); },
    m => { m.review.rows[0].source = "file:///private"; },
  ];
  for (const mutate of invalid) {
    const next = structuredClone(command);
    mutate(next.targets[0]);
    assert.equal((await post(next)).status, 422, String(mutate));
  }
  const keep = structuredClone(command);
  for (const target of keep.targets) target.accept = [];
  assert.deepEqual(await (await post(keep)).json(), { error: "NO_CHANGE" });
  assert.deepEqual(bytes(), before);
});

test("a failure inside revision B, only after A and its index exist, rolls back both heads, receipts, schema and edit order", async t => {
  const { store, command, post, db, bytes, app, headers } = scope(t);
  db.exec(`CREATE TRIGGER inject BEFORE INSERT ON revisions
    WHEN NEW.id='B' AND NEW.version=8 AND EXISTS(SELECT 1 FROM revisions WHERE id='A' AND version=8)
    AND EXISTS(SELECT 1 FROM work_catalog WHERE id='A' AND version=8)
    BEGIN SELECT RAISE(ABORT,'second-target-fault'); END`);
  const before = bytes();
  assert.equal((await post(command)).status, 503);
  assert.deepEqual(bytes(), before);
  assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, 5);
  assert.deepEqual(store.evaluationBatches(), []);
  db.exec("DROP TRIGGER inject");
  const ok = await post(command);
  assert.equal(ok.status, 200);
  const { receipt } = await ok.json() as { receipt: EvaluationReceipt };
  assert.equal(receipt.requestDigest, sha(evaluationRequestText(command)));
  assert.deepEqual(receipt.targets.map(r => [r.id, r.acceptedVersion]), [["A", 8], ["B", 8]]);
  const target = receipt.targets[0];
  assert.equal(target.cells.filter(c => c.accepted).length, 5);
  assert.equal(target.cells.filter(c => !c.accepted).length, 3);
  assert.deepEqual(target.cells.filter(c => c.field === "score").map(c => c.incoming), [
    { state: "measured", value: 0 }, { state: "not-evaluated" }, { state: "measured", value: 85 }, { state: "missing" },
  ]);
  const time = target.cells.find(c => c.field === "latencyMs" && c.accepted)!;
  assert.deepEqual([time.original, time.incoming], [{ state: "measured", value: 0.12 }, { state: "measured", value: 120 }]);
  const expected = board("A").dataset;
  expected.models.find(r => r.rowId === "manual")!.score = 85;
  expected.models.find(r => r.rowId === "zero")!.score = 0;
  assert.deepEqual(store.get("A")!.body.dataset, expected);
  assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, 9);
  const committed = bytes();
  const query = await app.request(path + "/abc", { headers: { ...headers, "X-WildBench-Evaluation-Digest": receipt.requestDigest } });
  assert.deepEqual(await query.json(), { library: command.library, receipt });
  for (const next of [command, { ...command, batchId: "retry" }]) {
    assert.deepEqual(await (await post(next)).json(), { library: command.library, receipt, replay: true });
  }
  assert.equal((await post({ ...command, targets: command.targets.slice(1) })).status, 409);
  assert.deepEqual(bytes(), committed);
  assert.throws(() => db.exec("DELETE FROM evaluation_batches"));
  assert.throws(() => db.exec("UPDATE evaluation_targets SET base_version=1"));
  assert.throws(() => db.exec("INSERT OR REPLACE INTO evaluation_batches SELECT * FROM evaluation_batches"));
});

test("undo appends v10 without rolling back a v9 cost edit, keeps v8/v9 and survives replay, ABA and stale head", async t => {
  const { post, command, store, bytes, edit, app, headers } = scope(t);
  assert.equal((await post(command)).status, 200);
  edit("A", body => { body.dataset.models.find(r => r.rowId === "manual")!.cost = 4; body.dataset.models.reverse(); });
  const old = store.history("A");
  const before = bytes();
  const undo = { library: command.library, operationId: "undo-A", baseVersion: 9 };
  const suffix = "/abc/undo/A";
  assert.equal((await app.request(path + suffix, { headers })).status, 200);
  assert.equal((await post({ ...undo, baseVersion: 8 }, suffix)).status, 409);
  assert.deepEqual(bytes(), before);
  assert.equal((await post(undo, suffix)).status, 200);
  const expected = board("A").dataset;
  expected.models.find(r => r.rowId === "manual")!.cost = 4;
  expected.models.reverse();
  assert.deepEqual(store.get("A")!.body.dataset, expected);
  assert.deepEqual(store.history("A").slice(1), old);
  assert.equal(store.previewEvaluationUndo("abc", "A").undone, true);
  const committed = bytes();
  assert.equal((await post(undo, suffix)).status, 200);
  assert.equal((await post(command)).status, 200);
  assert.deepEqual(bytes(), committed);
  for (const score of [83, 85]) edit("B", body => { body.dataset.models.find(r => r.rowId === "manual")!.score = score; });
  const preview = store.previewEvaluationUndo("abc", "B");
  const guarded = preview.cells.find(c => c.rowId === "manual" && c.field === "score")!;
  assert.deepEqual([guarded.reason, guarded.accepted], ["conflict", false]);
  assert.equal((await post({ ...undo, operationId: "undo-B", baseVersion: 10 }, "/abc/undo/B")).status, 200);
  const b = store.get("B")!.body as unknown as WorkBoard;
  assert.equal(b.dataset.models.find(r => r.rowId === "manual")!.score, 85);
  assert.equal(store.get("A")!.version, 10);
  assert.equal(store.get("B")!.version, 11);
});

test("history checks keep exact flat inputs, original errors, independent results and a bounded lifetime", () => {
  const checks = new HistoryEvaluationChecks();
  const key = "models[0].originalMeasurement.evaluation";
  const record = { dataset: " OCR ", datasetVersion: "3", task: "合成", date: "2024-02-29",
    sampleCount: 10, modelVersion: "v2", reasoningEffort: "low", seed: 0 };
  const source = { ...record };
  const first = checks.read(source, key);
  first.task = "changed";
  source.dataset = "changed";
  assert.deepEqual(checks.read({ ...record }, key), readEvaluationRecord(record, key));
  for (const change of [{ seed: -0 }, { task: "同名" }, { datasetVersion: "4" }, { reasoningEffort: "max" },
    { sampleRef: "image-01" }, { sampleCount: 99 }, { tools: [{ id: "tool", version: "v1", mode: "single" }] }]) {
    const value = { ...record, ...change };
    assert.deepEqual(checks.read(value, key), readEvaluationRecord(value, key));
  }
  for (const change of [{ date: "2026-02-29" }, { task: " " }, { sampleCount: 0 }, { unknown: "x" },
    { tools: null }, { tools: [{ id: "tool", version: "v1", mode: "???" }] }]) {
    const value = { ...record, ...change };
    assert.throws(() => checks.read(value, key), /models\[0\]\.originalMeasurement\.evaluation/);
  }
  const nested = { ...record, tools: [{ id: "tool", version: "v1", mode: "single" }] };
  checks.read(nested, "nested");
  nested.tools[0].version = "";
  assert.throws(() => checks.read(nested, "nested"), /nested\.tools\[0\]\.version/);
  assert.equal(checks.size, 1);
  for (let i = 0; i < 600; i++) checks.read(record, "models[" + i + "].originalMeasurement.evaluation");
  assert.equal(checks.size, 500);
  assert.equal(new HistoryEvaluationChecks().size, 0);
});

test("undo scans every intermediate version, even a reverted edit or invalid non-target row", async t => {
  const { store, post, command, db, edit, bytes } = scope(t);
  assert.equal((await post(command)).status, 200);
  const change = (score: number) => edit("A", body => {
    body.dataset.models.find(m => m.rowId === "manual")!.score = score;
  });
  change(85); // v9: populate the scan's metadata checks.
  change(88); // v10: intermediate edit that must not be missed.
  change(85); // v11: return to the imported value.
  edit("A", body => { body.dataset.models.reverse(); });
  const preview = () => store.previewEvaluationUndo("abc", "A");
  const before = bytes();
  const result = preview();
  assert.equal(result.baseVersion, 12);
  assert.equal(result.cells.find(c => c.rowId === "manual" && c.field === "score")!.reason, "conflict");
  assert.equal(result.cells.find(c => c.rowId === "zero" && c.field === "score")!.reason, "reverted");
  assert.deepEqual(bytes(), before);
  const original = String(db.prepare("SELECT body FROM revisions WHERE id='A' AND version=10").get()!.body);
  const replace = db.prepare("UPDATE revisions SET body=? WHERE id='A' AND version=10");
  const invalid: WorkBoard = JSON.parse(original);
  invalid.dataset.models[0].originalMeasurement!.evaluation!.date = "2026-02-29";
  replace.run(JSON.stringify(invalid));
  assert.throws(preview, /models\[0\]\.originalMeasurement\.evaluation\.date/);
  const duplicate: WorkBoard = JSON.parse(original);
  duplicate.dataset.models[1].rowId = duplicate.dataset.models[0].rowId;
  replace.run(JSON.stringify(duplicate));
  assert.throws(preview, /rowId/);
  replace.run(original);
  assert.deepEqual(preview(), result);
  const undo = { library: command.library, operationId: "undo-guard", baseVersion: 12 };
  assert.equal((await post(undo, "/abc/undo/A")).status, 200);
  const final = bytes();
  assert.equal((await post(undo, "/abc/undo/A")).status, 200);
  assert.deepEqual(bytes(), final);
  const work = store.get("A")!;
  const rows = (work.body as unknown as WorkBoard).dataset.models;
  assert.equal(work.version, 13);
  assert.equal(rows.find(m => m.rowId === "manual")!.score, 85);
  assert.equal(rows.find(m => m.rowId === "zero")!.score, 82);
  assert.equal(store.get("B")!.version, 8);
});

test("undo still unpacks and verifies a historical image after a successful preview", async t => {
  const { store, post, command, db, edit, bytes } = scope(t);
  assert.equal((await post(command)).status, 200);
  edit("A", body => { body.dataset.title = "v9"; });
  edit("A", body => { Object.assign(body, { logo: "data:image/png;base64,YWJj" }); });
  edit("A", body => { Reflect.deleteProperty(body, "logo"); });
  const preview = () => store.previewEvaluationUndo("abc", "A");
  assert.equal(preview().baseVersion, 11);
  assert.equal(db.prepare("SELECT count(*) n FROM work_image_refs WHERE version=10 AND id='A'").get()!.n, 1);
  db.exec("UPDATE work_images SET data='ZGVm'");
  const damaged = bytes();
  assert.throws(preview, /INVALID/);
  assert.deepEqual(bytes(), damaged);
});

test("v5→6→7→8→9 retains publication schemas 1/2/3, deep restore and new library identity; reject damaged receipt copies", async t => {
  const { post, command, store, db, dir } = scope(t);
  const publications = [];
  for (const version of [1, 2]) {
    const document = serializeMatrixDraft({
      presetId: "custom-saved", weights: [50], sortByWeighted: true, rowIds: ["r"], columnIds: ["q"],
      appearance: defaultMatrixAppearance, spec: { kind: "matrix", title: "同名", source: "sample", description: "合成样例", referenceUrl: "#",
        measures: [{ label: "质量", unit: "分", format: "number", scale: "linear", reversed: false, better: "higher" }],
        rows: [{ name: "A", provider: "Lab", group: "合成", values: [80] }] },
      ...(version === 2 && { publicMeasurements: [{ rowId: "r", columnId: "q", dataset: "OCR", datasetVersion: "v2",
        sourceUrl: "https://example.org/ocr", handEdited: false }] }),
    });
    store.save({ id: "matrix", operationId: "matrix" + version, baseVersion: version - 1, body: { id: "matrix", kind: "matrix", document } });
    publications.push(store.publishMatrix("matrix", version));
    assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, version + 5);
  }
  publications.push(store.publishRanking("A", 7, false));
  assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, 8);
  assert.equal((await post(command)).status, 200);
  publications.push(store.publishRanking("A", 8, false));
  assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, 9);
  assert.deepEqual(publications.map(p => p?.snapshot.schema), [1, 2, 3, 3]);
  assert.doesNotMatch(JSON.stringify(publications), /sample-score|fileDigest|batchId|latencyMs/);
  const backup = store.backup();
  const destination = join(dir, "restored");
  restore(backup, destination);
  const copy = new WorkStore(destination);
  try {
    assert.notEqual(libraryIdentity(copy).id, command.library);
    assert.deepEqual(copy.evaluationBatches(), store.evaluationBatches());
    assert.deepEqual([copy.publication("matrix", 1), copy.publication("matrix", 2),
      copy.publication("A", 7, "ranking"), copy.publication("A", 8, "ranking")], publications);
    assert.deepEqual(copy.get("A"), store.get("A"));
    const app = createApi({ version: "test", buildId: "second" }, copy);
    const headers = { ...sampleHeaders, "X-WildBench-Library": command.library, "Content-Type": "application/json" };
    assert.equal((await app.request(path, { method: "POST", headers, body: JSON.stringify(command) })).status, 409);
  } finally { copy.close(); }
  const damaged = join(dir, "damaged.sqlite");
  copyFileSync(backup, damaged);
  const change = new sqlite.DatabaseSync(damaged);
  const sql = change.prepare("SELECT sql FROM sqlite_schema WHERE name='evaluation_batches_no_update'").get()!.sql;
  change.exec("DROP TRIGGER evaluation_batches_no_update; UPDATE evaluation_batches SET digest=lower(hex(zeroblob(32)))");
  change.exec(String(sql));
  change.close();
  assert.throws(() => restore(damaged, join(dir, "rejected")));
  assert.equal(store.get("A")!.version, 8);
});

test("undo of a numeric import restores prior missing state and latency source, not a fabricated measurement", async t => {
  const { command, post, store, bytes, dir } = scope(t);
  const { library } = command;
  function batch(batchId: string, version: number, q: number | null, elapsed: number, ref: string) {
    const text = JSON.stringify([{ id: "manual", api: "A", tier: "max", q, t: elapsed, ref,
      status: q === null ? "缺测" : "有效" }]);
    const table = prepareEvaluationImport("json", text);
    const { dataset } = store.get("A")!.body as unknown as WorkBoard;
    const review = reviewEvaluationQuantities(table, mapping, settings, { library, id: "A", version, dataset });
    const target: EvaluationTarget = { review, settings, mapping, format: "json", fileDigest: sha(text),
      conversionConfirmed: true, accept: [{ rowId: "manual", field: "score", override: true },
        { rowId: "manual", field: "latencyMs" }] };
    return { library, batchId, targets: [target] };
  }
  assert.equal((await post(batch("missing", 7, null, 0.12, "older"))).status, 200);
  assert.equal((await post(batch("numeric", 8, 85, 0.15, "newer"))).status, 200);
  assert.equal((await post({ library, operationId: "undo", baseVersion: 9 }, "/numeric/undo/A")).status, 200);
  assert.equal(store.get("A")!.version, 10);
  const before = bytes();
  const repeat = await post(batch("reread", 10, null, 0.12, "older"));
  assert.equal(repeat.status, 422);
  assert.deepEqual(await repeat.json(), { error: "NO_CHANGE" });
  assert.deepEqual(bytes(), before);
  const dest = join(dir, "typed");
  restore(store.backup(), dest);
  const copy = new WorkStore(dest);
  try { assert.deepEqual(copy.evaluationBatches(), store.evaluationBatches()); }
  finally { copy.close(); }
});

test("current combination identity blocks a prior ordinary batch undo, including intermediate identity changes", async t => {
  const {store,post,command,edit,bytes,dir}=scope(t);
  const target=command.targets.find(t=>t.review.id==="A")!;
  target.accept=[{rowId:"zero",field:"score"},{rowId:"manual",field:"score",override:true}];
  assert.equal((await post({...command,targets:[target]})).status,200);
  assert.equal(store.get("A")!.version,8);
  const typed = {schema:1 as const,id:"new-typed",displayName:"同名",mode:"sequence" as const,members:[
    {kind:"harness" as const,catalogId:"synthetic:harness",name:"合成 Harness",provider:"Lab",role:"路由",version:null,endpoint:null,effort:"high",serviceTier:null,configuration:null},
    {kind:"model" as const,catalogId:"synthetic:model",name:"同名",provider:"Lab",role:"生成",version:null,endpoint:null,effort:"max",serviceTier:null,configuration:null},
  ]};
  edit("A",body=>{body.dataset.models.find(r=>r.rowId==="zero")!.participant=typed;});
  const snapshot=store.get("A")!,before=bytes(),oldBody=JSON.stringify(snapshot.body);
  const preview=store.previewEvaluationUndo("abc","A");
  assert.equal(preview.baseVersion,9);
  assert.equal(preview.cells.find(c=>c.rowId==="zero"&&c.field==="score")!.reason,"conflict");
  assert.equal(preview.cells.find(c=>c.rowId==="manual"&&c.field==="score")!.reason,"reverted");
  assert.deepEqual(bytes(),before);
  // Return to the identical original binding, then assign the same new entrant.
  // The scan cannot ignore the intermediate identity changes.
  edit("A",body=>{delete body.dataset.models.find(r=>r.rowId==="zero")!.participant;});
  assert.equal(store.previewEvaluationUndo("abc","A").cells.find(c=>c.rowId==="zero")!.reason,"conflict");
  edit("A",body=>{body.dataset.models.find(r=>r.rowId==="zero")!.participant=typed;});
  const cmd={library:command.library,operationId:"undo-participant-guard",baseVersion:11};
  assert.equal((await post(cmd,"/abc/undo/A")).status,200);
  const receipt=store.evaluationReceipt("undo-participant-guard")!;
  assert.equal(receipt.undoBinding,"participant-v1");
  const latest=store.get("A")!,models=(latest.body as unknown as WorkBoard).dataset.models,row=models.find(r=>r.rowId==="zero")!;
  assert.equal(latest.version,12);assert.equal(row.score,0);assert.equal(row.participant?.id,typed.id);
  assert.equal(models.find(r=>r.rowId==="manual")!.score,82);
  assert.equal(JSON.stringify(store.history("A").find(v=>v.version===9)!.body),oldBody);
  assert.equal(store.get("B")!.version,7);
  const final=bytes();
  assert.equal((await post(cmd,"/abc/undo/A")).status,200);
  assert.deepEqual(bytes(),final);
  const dest=join(dir,"participant-binding-restored");
  restore(store.backup(),dest);
  const cold=new WorkStore(dest);
  try {
    assert.deepEqual(cold.get("A")!.body,latest.body);
    assert.equal(cold.evaluationReceipt("undo-participant-guard")!.undoBinding,"participant-v1");
  } finally{cold.close();}
});
