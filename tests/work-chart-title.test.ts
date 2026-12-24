import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServerApp } from "../src/backend/server";
import { WorkStore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { saveChartTheme, saveChartTitle, type ChartOperation } from "../src/app/builder/joined-chart-theme";
import { saveJoinedChange } from "../src/app/builder/joined-item";
import { normalizeDocument, type Item } from "../src/shared/work-items";

const id = "title-original", other = "title-namesake";
const a = "合成 · 日报", b = "调整 “首日” / ±5%", c = "第三方修订";

function doc(title = a, peer = false, kind = "column") {
  return normalizeDocument("chart", JSON.stringify({
    kind, title, source: "合成", referenceUrl: "#", description: "保留原说明",
    measures: ["Score", "Cost"].map((label, i) => ({ label, format: i ? "usd" : "number", scale: "linear",
      reversed: false, better: i ? "lower" : "higher" })),
    rows: [[0, .125], [peer ? 87.625 : 59.125, null]].map((values, i) => ({ name: "M" + i, group: "S", provider: "P" + i, values })),
    libraryAppearance: peer ? { theme: "dark", paletteMode: "distinct", labelPosition: "top", metricLabel: "Cost" } : undefined,
  }));
}

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "chart-title-"));
  const db = new WorkStore(dir);
  const app = createServerApp({ version: "test", buildId: "title" }, null, db);
  const library = libraryIdentity(db).id;
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
    bindLibrary();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  bindLibrary(library);
  const api = async (url: RequestInfo | URL, init?: RequestInit) => app.request(String(url), init);
  globalThis.fetch = api;
  const base: Item = { id, version: 1, body: { id, kind: "chart", document: doc() } };
  const write = (baseVersion: number, document: string, operationId: string = crypto.randomUUID()) =>
    db.save({ id, baseVersion, operationId, body: { ...base.body, document } });
  write(0, base.body.document);
  db.save({ id: other, operationId: crypto.randomUUID(), baseVersion: 0, body: { ...base.body, id: other } });
  const op: ChartOperation = { id, library, operationId: crypto.randomUUID(), baseVersion: 1 };
  const second = { ...op, operationId: crypto.randomUUID(), previous: { operationId: op.operationId, baseVersion: 1 } };
  const submit = () => saveChartTitle(base, doc(b), op);
  return { db, base, api, op, second, write, submit };
}

test("title: two pre-send failures, one explicit retry, and read-only acknowledgement", async t => {
  const { db, api, op, submit } = fixture(t);
  const wire: string[] = [];
  globalThis.fetch = async (url, init) => {
    if (init?.method === "PUT") {
      wire.push(String(init.body));
      if (wire.length <= 2) throw new TypeError("not sent");
    }
    return api(url, init);
  };
  await assert.rejects(submit(), /保存凭据.*v1/);
  assert.equal(db.get(id)?.version, 1);
  const { after } = await submit();
  assert.equal(after.version, 2);
  assert.equal(after.body.document, doc(b));
  assert.equal(JSON.parse(after.body.document).title, b);
  assert.deepEqual((await submit()).after, after);
  assert.equal(wire.length, 3);
  assert.equal(new Set(wire).size, 1);
  assert.equal(JSON.parse(wire[0]).operationId, op.operationId);
  assert.equal(db.get(other)?.version, 1);
  assert.equal(db.get(other)?.body.document, doc());
});

for (const mode of ["ours", "unsent", "peer-same", "peer-different", "peer-data", "missing-receipt"] as const) {
  test("title: cold A → B → A needs exact operation ownership: " + mode, async t => {
    const { db, base, api, op, second, write } = fixture(t);
    if (mode !== "unsent") write(1, doc(b), mode === "peer-same" ? "other-title" : op.operationId);
    if (mode === "peer-different") write(2, doc(c));
    if (mode === "peer-data") write(2, doc(b, true));
    const head = db.get(id)!;
    const puts: string[] = [];
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith("/receipt") && mode === "missing-receipt") return new Response(null, { status: 404 });
      if (init?.method === "PUT") puts.push(JSON.parse(String(init.body)).operationId);
      return api(url, init);
    };
    const correct = () => saveChartTitle({ ...base, version: head.version }, doc(a), second, doc(b));
    if (mode === "peer-same" || mode === "peer-different" || mode === "missing-receipt") {
      await assert.rejects(correct(), /其他页面|核对/);
      assert.deepEqual(db.get(id), head);
      assert.deepEqual(puts, []);
    } else {
      const { after } = await correct();
      assert.equal(after.version, mode === "unsent" ? 1 : head.version + 1);
      assert.equal(after.body.document, doc(a, mode === "peer-data"));
      assert.deepEqual((await correct()).after, after);
      assert.deepEqual(puts, mode === "unsent" ? [] : [second.operationId]);
    }
  });
}

for (const mode of ["peer-data", "peer-title", "trashed", "swap-kind"] as const) {
  test("title: old v2 replay cannot replace newer v3: " + mode, async t => {
    const { db, api, write, submit } = fixture(t);
    let puts = 0;
    globalThis.fetch = async (url, init) => {
      const response = await api(url, init);
      if (init?.method === "PUT" && ++puts === 1) {
        if (mode === "peer-data") write(2, doc(b, true));
        if (mode === "peer-title") write(2, doc(c));
        if (mode === "swap-kind") write(2, doc(b, false, "category"));
        if (mode === "trashed") db.trash(id, 2, true);
        throw new TypeError("lost first ACK");
      }
      return response;
    };
    if (mode === "peer-data") {
      const { before, after } = await submit();
      assert.deepEqual(after, db.get(id));
      assert.equal(after.version, 3);
      assert.equal(after.body.document, doc(b, true));
      globalThis.fetch = api;
      const undo = await saveJoinedChange(after, before.body.document);
      assert.equal(undo.after.version, 4);
      assert.equal(undo.after.body.document, doc(a, true));
    } else {
      await assert.rejects(submit(), /其他页面|回收站|图型/);
      assert.equal(db.get(id)?.version, 3);
    }
    assert.equal(puts, 2);
  });
}

test("title: closed projection rejects mixed changes, invalid bounds, unrelated library and mismatched intent", async t => {
  const { db, base, op, second } = fixture(t);
  let requests = 0;
  globalThis.fetch = async () => { requests++; throw new TypeError("no requests expected"); };
  await assert.rejects(saveChartTitle(base, doc(b, true), op), /只能修改.*标题/);
  await assert.rejects(saveChartTitle(base, doc(a), second, doc(b, true)), /只能修改.*标题/);
  await assert.rejects(saveChartTheme(base, doc(b), op), /只能修改.*皮肤/);
  await assert.rejects(saveChartTitle(base, doc(b), second), /原图表/);
  for (const title of ["   ", "甲".repeat(101)]) {
    const raw = JSON.stringify({ ...JSON.parse(doc(a)), title });
    await assert.rejects(saveChartTitle(base, raw, op), /title/);
  }
  bindLibrary(crypto.randomUUID());
  await assert.rejects(saveChartTitle(base, doc(b), op), /切换/);
  assert.equal(db.get(id)?.version, 1);
  assert.equal(requests, 0);
});

for (const mode of ["control", "peer-data", "peer-title", "trash", "swap-kind", "advanced-again", "malformed"] as const) {
  test("title: verify the active head even for the first successful response: " + mode, async t => {
    const { db, api, write, submit } = fixture(t);
    let puts = 0, receipts = 0, reads = 0;
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith("/receipt")) {
        receipts++;
        if (mode === "malformed") return Response.json({ version: 2.5, acceptedVersion: 2 });
      } else if (init?.method === "GET") reads++;
      const response = await api(url, init);
      if (init?.method === "PUT" && ++puts === 1) {
        assert.equal(response.status, 200);
        if (mode === "peer-data" || mode === "advanced-again") write(2, doc(b, true));
        if (mode === "peer-title") write(2, doc(c));
        if (mode === "swap-kind") write(2, doc(b, false, "category"));
        if (mode === "trash") db.trash(id, 2, true);
      } else if (mode === "advanced-again" && reads === 2 && receipts === 1) {
        // An editor changed the title during the refresh of the newer revision.
        write(3, doc(c, true));
      }
      return response;
    };
    if (mode === "control" || mode === "peer-data") {
      const { before, after } = await submit();
      assert.deepEqual(after, db.get(id));
      assert.equal(after.version, mode === "control" ? 2 : 3);
      assert.equal(reads, mode === "control" ? 1 : 2);
      assert.equal(receipts, mode === "control" ? 1 : 2);
      globalThis.fetch = api;
      const undo = await saveJoinedChange(after, before.body.document);
      assert.equal(undo.after.version, after.version + 1);
      assert.equal(undo.after.body.document, doc(a, mode === "peer-data"));
    } else {
      await assert.rejects(submit(), /其他页面|核对|图型|待稿/);
      assert.equal(db.get(id)?.version, mode === "malformed" ? 2 : mode === "advanced-again" ? 4 : 3);
      if (mode === "advanced-again") assert.equal(db.get(id)?.body.document, doc(c, true));
    }
    assert.equal(puts, 1);
    assert.equal(db.get(other)?.version, 1);
    assert.equal(db.get(other)?.body.document, doc());
  });
}
