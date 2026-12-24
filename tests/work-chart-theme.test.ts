import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServerApp } from "../src/backend/server";
import { WorkStore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { bindLibrary, joinedHeaders } from "../src/app/builder/work-session-headers";
import { saveChartTheme, type ChartOperation } from "../src/app/builder/joined-chart-theme";
import { saveJoinedChange } from "../src/app/builder/joined-item";
import { apiPrefix } from "../src/shared/import-api";
import { itemsRoute, normalizeDocument, type Item } from "../src/shared/work-items";
import { readChartDocument } from "../src/shared/charts/chart-document";

const id = "theme-primary", path = apiPrefix + itemsRoute + "/" + id;
function document(theme = "aa", peer = false, kind = "column") {
  return normalizeDocument("chart", JSON.stringify({
    kind, title: "原图", source: "合成", referenceUrl: "#", description: "只改皮肤",
    measures: ["Score", "Cost"].map((label, i) => ({ label, format: i ? "usd" : "number", scale: "linear",
      reversed: false, better: i ? "lower" : "higher" })),
    rows: [[0, .125], [peer ? 75.625 : 67.125, null]].map((values, i) => ({ name: "M" + i, group: "S", provider: "P", values })),
    libraryAppearance: { theme, paletteMode: peer ? "distinct" : "provider", labelPosition: "auto" },
  }));
}

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "chart-theme-"));
  const db = new WorkStore(dir);
  const app = createServerApp({ version: "test", buildId: "theme" }, null, db);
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
  const base: Item = { id, version: 1, body: { id, kind: "chart", document: document() } };
  const save = (baseVersion: number, text: string, operationId: string = crypto.randomUUID()) =>
    db.save({ id, baseVersion, operationId, body: { ...base.body, document: text } });
  save(0, base.body.document);
  const op: ChartOperation = { id, library, operationId: crypto.randomUUID(), baseVersion: 1 };
  const second = { ...op, operationId: crypto.randomUUID(), previous: { operationId: op.operationId, baseVersion: 1 } };
  const submit = () => saveChartTheme(base, document("dark"), op);
  return { dir, db, app, api, base, op, second, save, submit };
}

test("theme: interrupted before delivery, explicit retry keeps the exact request and writes one v2", async t => {
  const { api, submit, op, base, db } = fixture(t);
  assert.equal("libraryAppearance" in JSON.parse(base.body.document), false);
  const wires: string[] = [], paths: string[] = [];
  globalThis.fetch = async (url, init) => {
    paths.push(String(url));
    if (init?.method === "PUT") {
      wires.push(String(init.body));
      if (wires.length <= 2) throw new Error("not sent");
    }
    return api(url, init);
  };
  await assert.rejects(submit(), /保存凭据.*v1/);
  assert.equal(db.get(id)?.version, 1);
  paths.length = 0;
  const { after } = await submit();
  assert.deepEqual(paths, [path, path, path + "/receipt"]);
  assert.equal(wires.length, 3);
  assert.equal(new Set(wires).size, 1);
  assert.equal(JSON.parse(wires[0]).operationId, op.operationId);
  assert.equal(after.version, 2);
  assert.equal(after.body.document, document("dark"));
});

for (const mode of ["lost", "peer-data", "peer-theme", "trash"] as const) {
  test("theme: read the active head, not an old receipt: " + mode, async t => {
    const { api, submit, save, db } = fixture(t);
    let puts = 0;
    globalThis.fetch = async (url, init) => {
      const response = await api(url, init);
      if (init?.method !== "PUT") return response;
      if (++puts === 1) {
        if (mode === "peer-data") save(2, document("dark", true));
        if (mode === "peer-theme") save(2, document("warm"));
        if (mode === "trash") db.trash(id, 2, true);
        throw new Error("lost first ACK");
      }
      if (mode === "lost") throw new Error("lost second ACK");
      return response;
    };
    if (mode === "peer-theme" || mode === "trash") {
      await assert.rejects(submit(), /其他页面|回收站/);
      await assert.rejects(submit(), /其他页面|回收站/);
      assert.equal(db.get(id)?.version, 3);
    } else {
      const { before, after } = await submit();
      assert.deepEqual(after, db.get(id));
      assert.deepEqual((await submit()).after, after);
      assert.equal(after.version, mode === "lost" ? 2 : 3);
      if (mode === "peer-data") {
        globalThis.fetch = api;
        const undo = await saveJoinedChange(after, before.body.document);
        assert.equal(undo.after.body.document, document("aa", true));
        assert.equal(undo.after.version, 4);
      }
    }
    assert.equal(puts, 2);
  });
}

for (const mode of ["not-sent", "accepted", "other-same", "newer-data", "other-kind", "missing", "changed-head"] as const) {
  test("theme: cold same-field correction uses only its own receipt: " + mode, async t => {
    const { api, base, db, op, second, save } = fixture(t);
    if (mode !== "not-sent") save(1, document("dark"), mode === "other-same" ? "peer" : op.operationId);
    if (mode === "newer-data") save(2, document("dark", true));
    if (mode === "other-kind") save(2, document("dark", false, "category"));
    const version = db.get(id)!.version;
    let puts = 0;
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith("/receipt")) {
        if (mode === "missing") return new Response(null, { status: 404 });
        if (mode === "changed-head") return Response.json({ version: version + 1, acceptedVersion: 2 });
      }
      if (init?.method === "PUT") puts++;
      return api(url, init);
    };
    const retry = () => saveChartTheme({ ...base, version }, document(), second, document("dark"));
    if (mode === "not-sent" || mode === "accepted" || mode === "newer-data") {
      const { after } = await retry();
      assert.equal(after.body.document, document("aa", mode === "newer-data"));
      assert.equal(after.version, mode === "not-sent" ? 1 : version + 1);
      assert.deepEqual((await retry()).after, after);
      assert.equal(puts, mode === "not-sent" ? 0 : 1);
    } else {
      await assert.rejects(retry(), /其他页面|图型|核对/);
      assert.equal(puts, 0);
      assert.equal(db.get(id)?.version, version);
    }
  });
}

test("theme: after a CAS miss, carry the unrelated edit, then preserve an explicit new theme", async t => {
  const { api, op, submit, second, save, base } = fixture(t);
  const wires: string[] = [];
  globalThis.fetch = async (url, init) => {
    if (init?.method === "PUT") {
      wires.push(JSON.parse(String(init.body)).operationId);
      if (wires.length === 1) save(1, document("aa", true));
    }
    return api(url, init);
  };
  const { after } = await submit();
  assert.deepEqual(wires, [op.operationId, op.operationId]);
  assert.equal(after.version, 3);
  assert.equal(after.body.document, document("dark", true));
  const latest = await saveChartTheme(base, document("academic"), second, document("dark"));
  assert.equal(latest.after.version, 4);
  assert.equal(latest.after.body.document, document("academic", true));
  assert.equal(wires[2], second.operationId);
});

test("theme: opt-in, exact active kind and id, only the chosen enum, no receipt writes", async t => {
  const { api, app, dir, op, save, submit, base, db } = fixture(t);
  save(1, document("dark"), op.operationId);
  db.save({ id: "other", baseVersion: 0, operationId: "elsewhere", body: { ...base.body, id: "other" } });
  const headers = { ...joinedHeaders(), "X-WildBench-Operation": op.operationId };
  const exact = { ...headers, "X-WildBench-Receipt-Kind": "chart" };
  const file = join(dir, "workspace.sqlite");
  const before = readFileSync(file);
  assert.equal((await app.request(path + "/receipt", { headers })).status, 404);
  const receipt = await api(path + "/receipt", { headers: exact });
  assert.equal(receipt.headers.get("cache-control"), "no-store");
  assert.deepEqual(await receipt.json(), { version: 2, acceptedVersion: 2 });
  const other = await api(path + "/receipt", { headers: { ...exact, "X-WildBench-Operation": "elsewhere" } });
  assert.deepEqual(await other.json(), { version: 2, acceptedVersion: null });
  assert.equal((await api(path + "/receipt", { headers: { ...exact, "X-WildBench-Library": "elsewhere" } })).status, 409);
  assert.equal((await api(path + "/receipt", { headers: { ...exact, "X-WildBench-Receipt-Kind": "asset" } })).status, 400);
  await assert.rejects(saveChartTheme(base, document("dark", true), op), /只能修改/);
  await assert.rejects(saveChartTheme(base, document("dark"), { ...op, id: "different" }), /图表或版本/);
  await assert.rejects(saveChartTheme(base, document("dark"), { ...op, operationId: "peer" }), /当前皮肤相同/);
  bindLibrary();
  await assert.rejects(submit(), /已切换/);
  assert.deepEqual(readFileSync(file), before);
  assert.equal(readChartDocument(document()).appearance.theme, "aa");
});

for (const mode of ["peer-data", "peer-theme", "trash", "unavailable", "wrong-operation", "switch"] as const) {
  test("theme: first PUT succeeded but its response arrived late: " + mode, async t => {
    const { api, submit, save, db, op } = fixture(t);
    let puts = 0, receipts = 0;
    globalThis.fetch = async (url, init) => {
      if (String(url) === path + "/receipt") {
        receipts++;
        const headers = new Headers(init?.headers);
        assert.equal(headers.get("X-WildBench-Operation"), op.operationId);
        assert.equal(headers.get("X-WildBench-Receipt-Kind"), "chart");
        assert.equal(headers.get("X-WildBench-Library"), op.library);
        if (mode === "unavailable" && receipts === 1) return new Response(null, { status: 503 });
        if (mode === "wrong-operation") return Response.json({ version: 2, acceptedVersion: null });
        if (mode === "switch") bindLibrary("elsewhere");
      }
      const response = await api(url, init);
      if (init?.method === "PUT" && ++puts === 1) {
        assert.equal(response.status, 200);
        if (mode === "peer-data") save(2, document("dark", true));
        if (mode === "peer-theme") save(2, document("warm"));
        if (mode === "trash") db.trash(id, 2, true);
      }
      return response;
    };
    if (mode === "peer-data") {
      const { before, after } = await submit();
      assert.equal(after.version, 3);
      assert.deepEqual(after, db.get(id));
      assert.equal(before.body.document, document("aa", true));
      assert.equal(receipts, 2);
      globalThis.fetch = api;
      const undo = await saveJoinedChange(after, before.body.document);
      assert.equal(undo.after.version, 4);
      assert.equal(undo.after.body.document, document("aa", true));
    } else {
      await assert.rejects(submit(), mode === "switch"
        ? /工作库已切换，未写入新库。请回原工作库核对待稿/
        : /其他页面|核对|待稿/);
      assert.equal(db.get(id)?.version, mode === "peer-theme" || mode === "trash" ? 3 : 2);
      assert.equal(receipts, mode === "peer-theme" ? 2 : 1);
      if (mode === "unavailable") {
        const verified = await submit();
        assert.equal(verified.after.version, 2);
        assert.equal(verified.before, verified.after);
      }
    }
    assert.equal(puts, 1);
  });
}
