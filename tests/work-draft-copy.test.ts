import assert from "node:assert/strict";
import { test } from "node:test";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { ItemListUnavailable, request, workClient } from "../src/app/builder/studio/work-client";
import { prepareCopyVersion, verifyCopyDirectory } from "../src/app/builder/studio/work-draft-copy";
import { normalizeDocument, type Item } from "../src/shared/work-items";
import { legacyFixtures } from "../src/shared/work-fixtures";

const library = "synthetic-library";
const id = "copy-beta";
const raw = legacyFixtures()[2].raw;
const document = normalizeDocument("matrix", raw);
const base: Item = { id, version: 0, body: { id, kind: "matrix", document } };
const saved: Item = { ...base, version: 1 };
const work = { id, version: 1, kind: "matrix" as const, title: "同名", updatedAt: "2026-01-01T00:00:00Z",
  count: 3, trashed: false, lastOpened: null };

test("copy draft: receipt must match both IDs, kind, version, exact normalized body and library", async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; bindLibrary(); });
  bindLibrary(library);
  let calls = 0;
  assert.throws(() => prepareCopyVersion(library, base, "{not-json"));
  for (const snapshot of [saved, null, { ...saved, id: "source-alpha" }, { ...saved, version: 2 },
    { ...saved, body: { ...saved.body, id: "source-alpha" } }, { ...saved, body: { ...saved.body, kind: "chart" } },
    { ...saved, body: { ...saved.body, document: document.replace("91.2", "91.3") } }]) {
    globalThis.fetch = async (url, init) => {
      calls++;
      assert.equal(url, "/api/v1/work-items/" + id);
      assert.equal(init?.method, "PUT");
      assert.equal(new Headers(init?.headers).get("X-WildBench-Library"), library);
      const payload = JSON.parse(String(init?.body));
      assert.equal(payload.baseVersion, 0);
      assert.equal(payload.body.id, id);
      assert.equal(payload.body.document, document);
      return Response.json({ snapshot, replayed: false });
    };
    const result = prepareCopyVersion(library, base, raw)();
    if (snapshot === saved) assert.deepEqual(await result, saved);
    else await assert.rejects(result, /回执/);
  }
  assert.equal(calls, 7);
  const prepared = prepareCopyVersion(library, base, raw);
  bindLibrary();
  bindLibrary(library);
  await assert.rejects(prepared(), /切换/);
  assert.equal(calls, 7);
  await assert.rejects(prepareCopyVersion("other", base, raw)(), /切换/);
  await assert.rejects(prepareCopyVersion(library, { ...base, id: "source-alpha" }, raw)(), /标识/);
  assert.equal(calls, 7);
  globalThis.fetch = async () => {
    bindLibrary("other");
    return Response.json({ snapshot: saved });
  };
  await assert.rejects(prepareCopyVersion(library, base, raw)(), /切换/);
});

test("copy draft: never adopt fallback, trash, stale, duplicate, or a mismatched directory snapshot", t => {
  bindLibrary(library);
  t.after(() => bindLibrary());
  const newer = { ...saved, version: 2, body: { ...saved.body, document: document.replace("91.2", "91.3") } };
  const latest = { ...work, version: 2 };
  verifyCopyDirectory(library, saved, { items: [work], current: saved });
  verifyCopyDirectory(library, saved, { items: [latest], current: newer });
  for (const entry of [
    { items: [], current: null }, { items: [{ ...work, id: "source-alpha" }], current: { ...saved, id: "source-alpha" } },
    { items: [work], current: { ...saved, id: "source-alpha" } }, { items: [work, work], current: saved },
    { items: [{ ...work, trashed: true }], current: saved }, { items: [work], current: newer },
    { items: [latest], current: saved }, { items: [work], current: { ...newer, version: 1 } },
    { items: [work], current: { ...saved, body: { ...saved.body, id: "source-alpha" } } },
  ]) assert.throws(() => verifyCopyDirectory(library, saved, entry), /不在活动目录/);
  assert.throws(() => verifyCopyDirectory(library, newer, { items: [work], current: saved }), /不在活动目录/);
  assert.throws(() => verifyCopyDirectory("other", saved, { items: [work], current: saved }), /切换/);
});

test("copy draft: allow degraded mode only for exact GET /work-items 503, never a PUT or item failure", async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  let status = 503;
  globalThis.fetch = async () => Response.json({ error: "simulated" }, { status });
  await assert.rejects(request("/work-items"), ItemListUnavailable);
  const ordinary = (e: unknown) => e instanceof Error && !(e instanceof ItemListUnavailable) && /simulated/.test(e.message);
  await assert.rejects(workClient.read(id), ordinary);
  await assert.rejects(request("/work-items", {}, "PUT"), ordinary);
  await assert.rejects(request("/work-library"), ordinary);
  status = 500;
  await assert.rejects(request("/work-items"), ordinary);
});
