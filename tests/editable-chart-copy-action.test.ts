import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createEditableCopy } from "../src/app/builder/chart-library/create-editable-copy";
import { readMatrixFile } from "../src/shared/matrix-document";
import type { Item } from "../src/shared/work-items";
import type { WorkSummary } from "../src/shared/work-library";

function fixture() {
  const source: Item = {
    id: "chart-original", version: 4, body: { id: "chart-original", kind: "chart", document: JSON.stringify({
      kind: "column", title: "同名模型", description: "测试", source: "合成", referenceUrl: "#",
      measures: [{ label: "分数", format: "number", better: "higher", scale: "linear", reversed: false }],
      rows: [{ name: "同名", provider: "OpenAI", group: "OpenAI", values: [0] },
        { name: "同名", provider: "OpenAI", group: "OpenAI", values: [null] }],
    }) },
  };
  const items = new Map([[source.id, source]]);
  const state = { library: "isolated", writes: 0, loseAck: false, active: true };
  function summaries(): WorkSummary[] {
    return [...items.values()].map(i => ({
      id: i.id, version: i.version, kind: i.body.kind, count: 0, title: "fixture",
      trashed: false, updatedAt: "2026-12-17", lastOpened: null,
    }));
  }
  const transport: NonNullable<Parameters<typeof createEditableCopy>[2]> = {
    library: () => state.library,
    list: async () => summaries(),
    read: async id => {
      const item = items.get(id);
      if (!item) throw new Error("missing");
      return item;
    },
    save: async (item, document) => {
      assert.equal(item.version, 0);
      assert.equal(item.body.kind, "matrix");
      assert(!items.has(item.id));
      state.writes++;
      const saved = { ...item, version: 1, body: { ...item.body, document } };
      items.set(item.id, saved);
      if (state.loseAck) throw new Error("lost after commit");
      return saved;
    },
    digest: async raw => raw === null ? null : createHash("sha256").update(raw).digest("hex"),
  };
  const action = () => createEditableCopy({ library: "isolated", item: source, selection: [1, 0] }, () => state.active, transport);
  return { state, items, source, action, transport };
}

test("lost receipt claims the exact new matrix once; repeating never touches origin or an edited copy", async () => {
  const { state, items, source, action } = fixture();
  state.loseAck = true;
  const input = JSON.stringify(source);
  const created = await action();
  assert.deepEqual(await action(), created);
  assert.equal(state.writes, 1);
  assert.equal(JSON.stringify(items.get(source.id)), input);
  const saved = items.get(created.id)!;
  const draft = readMatrixFile(saved.body.document);
  assert.deepEqual(draft.spec.rows.map(row => row.values), [[null], [0]]);
  assert.deepEqual(draft.rowIds?.map(id => id.replace(/[a-f0-9]{64}/, "namespace")), ["row-namespace-2", "row-namespace-1"]);
  items.set(created.id, { ...saved, version: 2 });
  await assert.rejects(action(), /不再是初始版本/);
  assert.equal(state.writes, 1);
  assert.equal(items.get(created.id)?.version, 2);
});

test("a changed source or switched library aborts before creating any work", async () => {
  const { state, items, source, action } = fixture();
  state.library = "another-isolated";
  await assert.rejects(action(), /已变更/);
  state.library = "isolated";
  items.set(source.id, { ...source, version: 5 });
  await assert.rejects(action(), /已变更/);
  assert.equal(state.writes, 0);
  assert.equal(items.size, 1);
});
