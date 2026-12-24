import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { editableChartCopy } from "../src/shared/charts/editable-chart-copy";
import { createProtectedBoxDocument, serializeProtectedBoxDocument } from "../src/shared/charts/protected-box-document";
import type { Item } from "../src/shared/work-items";
import { saveProtectedBoxEdit } from "../src/app/builder/chart-library/save-protected-box-edit";

function fixture() {
  const source = readChartSpec(JSON.stringify({
    kind: "box", title: "合成箱线", description: "作者原句", source: "合成出处", referenceUrl: "#",
    measure: { label: "时".repeat(50), unit: "ms", better: "lower", scale: "linear", format: "number", reversed: false },
    whiskerPercentiles: [12.5, 85],
    rows: [
      { name: "同名", provider: "同厂", low: -1, q1: 0, median: 4, q3: 6, high: 6 },
      { name: "同名", provider: "同厂", low: -1, q1: 0, median: 4, q3: 6, high: 6 },
    ],
  }));
  const { draft } = editableChartCopy(source, undefined, (kind, i) => `${kind}-synthetic-${i}`);
  const origin = { library: "lib-synthetic", id: "matrix-synthetic", version: 1 };
  const doc = createProtectedBoxDocument(draft, origin, draft.rowIds!);
  const id = "protected-target";
  const base: Item = { id, version: 1, body: { id, kind: "chart", document: serializeProtectedBoxDocument(doc) } };
  return { doc, base, origin };
}

test("protected chart edit keeps stable reordered tags and reconciles a lost acknowledgement without a second write", async () => {
  const { doc, base, origin } = fixture();
  const next = structuredClone(doc);
  next.document.spec.rows.reverse();
  next.document.spec.rows[0].value.median = 5;
  let head = base;
  const calls: string[] = [];
  const transport = {
    library: () => origin.library, read: async () => head,
    digest: async (text: string) => createHash("sha256").update(text).digest("hex"),
    put: async (at: Item, document: string, operationId: string, verify: () => void): Promise<Item> => {
      verify();
      assert.equal(at.version, 1);
      calls.push(operationId);
      head = { ...at, version: 2, body: { ...at.body, document } };
      throw new Error("丢失回执");
    },
  };
  const first = await saveProtectedBoxEdit(base, next, origin.library, () => true, transport);
  assert.equal(first.version, 2);
  assert.equal(first.body.document, serializeProtectedBoxDocument(next));
  assert.deepEqual(await saveProtectedBoxEdit(base, next, origin.library, () => true, transport), first);
  assert.equal(calls.length, 1);
});

test("protected chart edit rejects swapped bindings, a changed head and a different joined library before writing", async () => {
  const { doc, base, origin } = fixture();
  let head = base, library = origin.library;
  let reads = 0, writes = 0;
  const transport = {
    library: () => library, read: async () => { reads++; return head; },
    digest: async (text: string) => createHash("sha256").update(text).digest("hex"),
    put: async () => { writes++; return head; },
  };
  const changed = structuredClone(doc);
  changed.document.spec.title = "我明确修改标题";
  const swapped = structuredClone(doc);
  const [a, b] = swapped.privateOrigin.rows;
  [a.sourceRowId, b.sourceRowId] = [b.sourceRowId, a.sourceRowId];
  await assert.rejects(saveProtectedBoxEdit(base, swapped, origin.library, () => true, transport), /来源行映射/);
  assert.equal(reads, 0);
  head = { ...base, version: 2 };
  await assert.rejects(saveProtectedBoxEdit(base, changed, origin.library, () => true, transport), /版本已变化/);
  library = "other-library";
  await assert.rejects(saveProtectedBoxEdit(base, changed, origin.library, () => true, transport), /版本已变化/);
  assert.equal(writes, 0);
});
