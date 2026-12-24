import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultMatrixAppearance, serializeMatrixDraft, type MatrixDraft } from "../src/shared/matrix-document";
import { normalizeDocument, type Item } from "../src/shared/work-items";
import { validId } from "../src/shared/work-library";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { createSchemeWork } from "../src/app/builder/studio/_matrix/create-scheme-work";

const source: MatrixDraft = {
  presetId: "custom-saved", weights: [50, 50], sortByWeighted: true, appearance: defaultMatrixAppearance,
  rowIds: ["a", "b"], columnIds: ["quality", "time"],
  spec: {
    kind: "matrix", title: "原表", description: "双指标", source: "合成", referenceUrl: "#",
    measures: [
      { label: "质量", better: "higher", format: "number", scale: "linear", reversed: false },
      { label: "耗时", better: "lower", format: "number", scale: "linear", reversed: false },
    ],
    rows: [{ name: "A", group: "QA", provider: "Lab", values: [0, 100] },
      { name: "B", group: "QA", provider: "Lab", values: [80, null] }],
  },
};
const next = { ...source, spec: { ...source.spec, title: "对照" }, weights: [50, 20] };
const original = { library: "test-library", id: "source", version: 7, raw: normalizeDocument("matrix", serializeMatrixDraft(source)) };
const base: Item = { id: original.id, version: original.version,
  body: { kind: "matrix", id: original.id, document: original.raw } };

async function scenario(run: (state: {
  items: Map<string, Item>; writes: string[]; mode: string; trashed: Set<string>; live: boolean;
}, create: () => Promise<{ id: string; version: number; sourceChanged: boolean }>) => Promise<void>) {
  const state = { items: new Map([[base.id, structuredClone(base)]]), writes: [] as string[],
    mode: "", trashed: new Set<string>(), live: true };
  const prior = globalThis.fetch;
  bindLibrary(original.library);
  globalThis.fetch = async (url, init) => {
    assert.equal(new Headers(init?.headers).get("X-WildBench-Library"), original.library);
    const route = "/api/v1/work-items";
    assert.ok(String(url).startsWith(route));
    const id = String(url).slice(route.length + 1);
    if (init?.method === "PUT") {
      state.writes.push(String(init.body));
      const data = JSON.parse(String(init.body));
      assert.ok(id !== base.id && validId(id) && validId(data.operationId));
      assert.equal(data.body.id, id);
      assert.equal(data.baseVersion, 0);
      if (state.mode === "offline") throw new Error("Not delivered");
      const snapshot = { id, version: 1, body: data.body };
      state.items.set(id, snapshot);
      if (state.mode === "peer") state.items.get(base.id)!.version++;
      if (state.mode === "late") state.live = false;
      if (state.mode === "lost" || state.mode === "unreadable") throw new Error("Lost ACK");
      return Response.json({ snapshot });
    }
    if (!id) return Response.json({ items: [...state.items.values()].map(item => ({
      id: item.id, version: item.version, kind: "matrix", trashed: state.trashed.has(item.id),
    })) });
    if (id === base.id && state.mode === "switched") bindLibrary("other");
    if (id === base.id && state.mode === "trash") state.trashed.add(id);
    if (id !== base.id && state.mode === "unreadable") return Response.json({}, { status: 503 });
    return state.items.has(id) ? Response.json(state.items.get(id)) : Response.json({}, { status: 404 });
  };
  try {
    await run(state, () => createSchemeWork(original, next, () => state.live));
    assert.ok(state.writes.every(raw => JSON.parse(raw).body.id !== base.id));
  } finally {
    globalThis.fetch = prior;
    bindLibrary(undefined);
  }
}

test("scheme copy: lose ACK and recover by exact read, no second PUT, original remains unchanged", async () => {
  await scenario(async (state, create) => {
    state.mode = "lost";
    const saved = await create();
    assert.equal(saved.version, 1);
    assert.notEqual(saved.id, base.id);
    assert.deepEqual(await create(), saved);
    assert.equal(state.writes.length, 1);
    assert.deepEqual(state.items.get(base.id), base);
    assert.deepEqual(JSON.parse(state.items.get(saved.id)!.body.document), JSON.parse(normalizeDocument("matrix", serializeMatrixDraft(next))));
    state.trashed.add(saved.id);
    await assert.rejects(create);
    state.trashed.clear();
    state.items.get(saved.id)!.version++;
    await assert.rejects(create);
    assert.equal(state.writes.length, 1);
  });
});

test("scheme copy: explicit retry after no delivery reuses body and operation; no write on late receipt check", async () => {
  await scenario(async (state, create) => {
    state.mode = "offline";
    await assert.rejects(create);
    assert.equal(state.writes.length, 1);
    state.mode = "unreadable";
    await assert.rejects(create);
    assert.equal(state.writes.length, 2);
    assert.equal(state.writes[0], state.writes[1]);
    state.mode = "";
    const saved = await create();
    assert.equal(state.writes.length, 2);
    assert.equal(state.items.size, 2);
    assert.equal(saved.id, JSON.parse(state.writes[0]).body.id);
  });
});

test("scheme copy: changed version, recycled source, wrong library and stale session cannot authorize a write", async () => {
  for (const mode of ["version", "trash", "switched", "closed", "body"]) {
    await scenario(async (state, create) => {
      state.mode = mode;
      if (mode === "version") state.items.get(base.id)!.version++;
      if (mode === "closed") state.live = false;
      if (mode === "body") state.items.get(base.id)!.body.document = normalizeDocument("matrix", serializeMatrixDraft(next));
      await assert.rejects(create);
      assert.equal(state.writes.length, 0, mode);
    });
  }
});

test("scheme copy: a late write may have landed; do not claim an active result in a different scope", async () => {
  await scenario(async (state, create) => {
    state.mode = "late";
    await assert.rejects(create, error => error instanceof Error &&
      error.message.includes("可能已在原库建立") && error.message.includes(JSON.parse(state.writes[0]).body.id));
    assert.equal(state.writes.length, 1);
    assert.equal(state.items.size, 2);
    assert.deepEqual(state.items.get(base.id), base);
  });
});

test("scheme copy: a changed source after PUT does not erase a verified target receipt", async () => {
  await scenario(async (state, create) => {
    state.mode = "peer";
    const result = await create();
    assert.equal(result.sourceChanged, true);
    assert.equal(result.version, 1);
    assert.equal(result.id, JSON.parse(state.writes[0]).body.id);
    assert.equal(state.writes.length, 1);
    assert.equal(state.items.get(base.id)!.version, base.version + 1);
  });
});
