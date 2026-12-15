import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createServerApp } from "../src/backend/server";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { decodeLegacy } from "../src/backend/work-library/legacy";
import { WorkStore } from "../src/backend/work-library/store";
import { apiPrefix } from "../src/shared/import-api";
import { itemsRoute } from "../src/shared/work-items";
import { sampleHeaders } from "../src/shared/work-library";

const name = "合成厂商甲";
const id = "workspace-provider-" + createHash("sha256").update(name).digest("hex");
const asset = { name, color: "#139aac", alias: "初始", logo: "data:image/png;base64,AQID", logoVariant: "blue" };
const base = { id, kind: "asset", document: JSON.stringify(asset), catalogRemoved: false };
const token = (batch = "") => "provider-" + (batch ? batch + "-" : "") + randomUUID();

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "provider-proof-"));
  const db = new WorkStore(dir);
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const library = libraryIdentity(db).id;
  const app = createServerApp({ version: "test", buildId: "proof" }, null, db);
  const headers = { ...sampleHeaders, "X-WildBench-Library": library, "Content-Type": "application/json" };
  const path = apiPrefix + itemsRoute + "/";
  const save = (baseVersion: number, body = base, operationId = token(), providerBatch = "") =>
    app.request(path + body.id, { method: "PUT", headers,
      body: JSON.stringify({ baseVersion, body, operationId, providerBatch }) });
  const proof = (span: string, field = "color", operation?: string) =>
    app.request(path + id + "/provider-proof/" + span, { headers: { ...headers, "X-WildBench-Provider-Field": field,
      ...(operation ? { "X-WildBench-Operation": operation } : {}) } });
  const receipt = (operation: string, item = id, batch = "") =>
    app.request(path + item + "/receipt", { headers: { ...headers, "X-WildBench-Operation": operation,
      "X-WildBench-Receipt-Kind": "provider", ...(batch ? { "X-WildBench-Migration-Batch": batch } : {}) } });
  return { db, library, save, proof, receipt };
}

test("provider: exact operation, disjoint peer edit, pinned CAS and no history disclosure", async t => {
  const { db, library, save, proof, receipt } = fixture(t);
  const operation = token();
  assert.equal((await save(0)).status, 200);
  const color = { ...asset, color: "#113355" };
  const own = { ...base, document: JSON.stringify(color) };
  assert.equal((await save(1, own, operation)).status, 200);
  assert.equal((await save(2, { ...base, document: JSON.stringify({ ...color, alias: "他端" }) })).status, 200);
  const exact = await proof("2/3", "undo", operation);
  assert.equal(exact.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await exact.json(), { library, id, from: 2, version: 3 });
  assert.deepEqual(await (await receipt(operation)).json(), { version: 3, acceptedVersion: 2 });
  assert.deepEqual(await (await receipt(token())).json(), { version: 3, acceptedVersion: null });
  assert.equal((await proof("2/3", "undo", token())).status, 409);
  assert.equal((await proof("2/3")).status, 200);
  assert.equal((await proof("2/3", "alias")).status, 409);
  assert.equal((await proof("2/3", "remove")).status, 409);
  assert.equal((await proof("2/2")).status, 409);
  assert.equal((await proof("2/3?x=1")).status, 400);
  assert.equal((await proof("2/3", "undo")).status, 400);
  assert.equal((await save(3, { ...base, catalogRemoved: true })).status, 200);
  assert.deepEqual(await (await save(3, base)).json(), { error: "VERSION_CONFLICT" });
  assert.equal((await (await save(1, own, operation)).json()).replayed, true);
  assert.equal(db.history(id).length, 4);
});

for (const mode of ["rebuild", "trash", "alias-ABA", "variant-ABA"]) {
  test("provider: equal bytes cannot bridge " + mode, async t => {
    const { db, save, proof, receipt } = fixture(t);
    const field = mode === "variant-ABA" ? "logo" : "alias";
    const op = token();
    const before = { ...base, document: JSON.stringify({ ...asset, alias: "曾用", logoVariant: "gray" }) };
    assert.equal((await save(0, before)).status, 200);
    assert.equal((await save(1, base, op)).status, 200);
    if (mode === "trash") {
      db.trash(id, 2, true);
      assert.equal((await receipt(op)).status, 404);
      db.trash(id, 3, false);
    } else {
      const mid = { ...asset, [field === "logo" ? "logoVariant" : "alias"]: "不同" };
      const other = mode === "rebuild" ? { ...base, catalogRemoved: true } : { ...base, document: JSON.stringify(mid) };
      const peer = token();
      assert.equal((await save(2, other, peer)).status, 200);
      assert.deepEqual(await (await receipt(peer)).json(), { version: 3, acceptedVersion: 3 });
      assert.equal((await proof("3/3", "undo", peer)).status, 200);
      assert.equal((await save(3)).status, 200);
    }
    assert.deepEqual(db.get(id)?.body, base);
    assert.equal((await proof("2/4", field)).status, 409);
    assert.equal((await proof("2/4", "undo", op)).status, 409);
    assert.equal(db.history(id).length, 4);
  });
}

test("provider: migrated duplicate owner and selection both live at CAS; no cross-source receipt", async t => {
  const { db, save, receipt } = fixture(t);
  const record = { key: "aa-builder-custom-providers-v1", raw: JSON.stringify({ [name]: asset }) };
  const migrate = (entries: typeof record[]) => {
    const input = decodeLegacy({ source: "合成", entries });
    return db.migrate(input, db.preview(input).planId);
  };
  const first = migrate([record]);
  const alias = migrate([record, { key: "wildbench-custom-models-v1", raw: "[]" }]);
  const item = first.rows[0].id;
  assert.equal(alias.rows[0].status, "duplicate");
  const op = token(alias.batchId);
  const body = { ...base, id: item };
  assert.equal((await receipt(op, item, alias.batchId)).status, 200);
  assert.equal((await receipt(op, item, first.batchId)).status, 404);
  assert.equal((await save(1, body, op, first.batchId)).status, 409);
  db.rollback(alias.batchId);
  assert.equal((await receipt(op, item, alias.batchId)).status, 404);
  assert.equal((await save(1, body, op, alias.batchId)).status, 409);
  assert.equal(db.get(item)?.version, 1);
  const own = token(first.batchId);
  assert.equal((await save(1, body, own, first.batchId)).status, 200);
  assert.deepEqual(await (await receipt(own, item, first.batchId)).json(), { version: 2, acceptedVersion: 2 });
  assert.equal((await save(0, { ...base, id: "workspace-models" })).status, 409);
  assert.equal((await save(0, { ...base, document: JSON.stringify({ ...asset, name: "乙" }) })).status, 409);
});

test("provider: bounded proof refuses partial history instead of comparing only endpoints", t => {
  const { db } = fixture(t);
  for (let v = 0; v < 66; v++) db.save({ id, body: base, baseVersion: v, operationId: randomUUID() });
  assert.equal(db.providerProof(id, 2, 66, "color", ""), true);
  assert.equal(db.providerProof(id, 1, 66, "color", ""), false);
});
