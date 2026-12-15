import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createServerApp } from "../src/backend/server";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { apiPrefix } from "../src/shared/import-api";
import { customModel, serializeCustomData } from "../src/shared/model-card-records";
import { itemsRoute, normalizeDocument } from "../src/shared/work-items";
import { sampleHeaders } from "../src/shared/work-library";

const id = "workspace-models";
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "model-undo-proof-"));
  const db = new WorkStore(dir);
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const library = libraryIdentity(db).id;
  const app = createServerApp({ version: "test", buildId: "proof" }, null, db);
  const put = (baseVersion: number, description?: string, purpose?: string, absent = false) => {
    const a = customModel({ name: "同名", provider: "甲", details: { description, purpose } });
    const b = customModel({ name: "同名", provider: "乙", details: { description: "保留" } });
    const modelLibrary = serializeCustomData({ models: absent ? [b] : [b, a], colors: {}, descriptions: {} });
    const document = normalizeDocument("asset", JSON.stringify({ modelLibrary, name: "测试", color: "#475569", logo: null }));
    db.save({ id, baseVersion, operationId: "edit-" + (baseVersion + 1), body: { id, kind: "asset", document } });
  };
  put(0, "旧值");
  put(1);
  const headers = { ...sampleHeaders, "X-WildBench-Library": library, "X-WildBench-Operation": "edit-2" };
  const check = (span: string, custom: Record<string, string> = headers) =>
    app.request(apiPrefix + itemsRoute + "/" + id + "/model-undo-proof/" + span, { headers: custom });
  return { db, library, put, headers, check };
}

test("model undo proof: exact selected library, operation and live head, with no body or write", async t => {
  const { db, library, put, headers, check } = fixture(t);
  const exact = await check("2/2");
  assert.equal(exact.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await exact.json(), { library, id, acceptedVersion: 2, version: 2 });
  assert.equal((await check("2/2", sampleHeaders)).status, 403);
  assert.equal((await check("2/2", { ...headers, "X-WildBench-Library": "other" })).status, 409);
  assert.equal((await check("2/2", { ...headers, "X-WildBench-Operation": "edit-1" })).status, 409);
  for (const bad of ["2/1", "0/1", "01/2", "2/2?card=unwanted", "2/9007199254740992"]) {
    assert.equal((await check(bad)).status, 400);
  }
  put(2, undefined, "对端一");
  put(3, undefined, "对端二");
  const before = db.history(id);
  assert.equal((await check("2/2")).status, 409);
  assert.deepEqual(await (await check("2/4")).json(), { library, id, acceptedVersion: 2, version: 4 });
  assert.deepEqual(db.history(id), before);
  assert.equal(db.directory()[0].lastOpened, null);
});

for (const reason of ["recreate", "field-ABA", "trash-restore"] as const) {
  test("model undo proof: equal final bytes cannot bridge " + reason, async t => {
    const { db, put, check } = fixture(t);
    const before = db.get(id)!.body;
    if (reason === "trash-restore") {
      db.trash(id, 2, true);
      db.trash(id, 3, false);
    } else {
      put(2, "对端", undefined, reason === "recreate");
      put(3);
    }
    assert.deepEqual(db.get(id)!.body, before);
    const response = await check("2/4");
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { error: "VERSION_CONFLICT" });
    assert.equal(db.history(id).length, 4);
  });
}

test("model undo proof: bounded scan refuses an incomplete window rather than checking only its tail", t => {
  const { db, put } = fixture(t);
  for (let v = 2; v < 66; v++) put(v, undefined, "其他字段 " + v);
  assert.equal(db.modelUndoProof("edit-2", 2, 66), true);
  put(66, undefined, "继续");
  assert.equal(db.modelUndoProof("edit-2", 2, 67), false);
  assert.equal(db.modelUndoProof("edit-67", 67, 67), true);
});
