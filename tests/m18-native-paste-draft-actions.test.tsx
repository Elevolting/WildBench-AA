import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { NativePasteDraftActions, nativePasteDraftPlan } from "../src/app/builder/chart-library/native-paste-draft-actions";
import { nativePasteRowLimit } from "../src/shared/charts/native-observation-table";

test("the controls and commit use the same capacity/overlap gates; IDs are assigned only when explicitly allowed", t => {
  let sequence = 0;
  const ids = t.mock.method(crypto, "randomUUID", () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`);
  const rows = [{ name: "同名", provider: "甲", values: [0, null], breakBefore: false },
    { name: "同名", provider: "甲", values: [null, 0] }];
  const before = JSON.stringify(rows);
  const none = nativePasteDraftPlan(undefined, 0), exact = nativePasteDraftPlan(rows, nativePasteRowLimit - 2),
    full = nativePasteDraftPlan(rows, nativePasteRowLimit - 1), collision = nativePasteDraftPlan(rows, 0, "X 已存在");
  for (const [plan, disabled, warning] of [[none, 2, false], [exact, 0, false], [full, 1, true], [collision, 1, false]] as const) {
    const html = renderToStaticMarkup(<NativePasteDraftActions plan={plan} consume={() => assert.fail("render must not apply")} />);
    assert.equal((html.match(/\bdisabled=""/g) ?? []).length, disabled);
    assert.equal(html.includes("追加后会超过 500 条；不能追加，仍可明确选择替换。"), warning);
  }
  assert.equal(none.draftRows(true), undefined); assert.equal(none.draftRows(false), undefined);
  assert.equal(full.draftRows(true), undefined); assert.equal(collision.draftRows(true), undefined);
  assert.equal(ids.mock.callCount(), 0);
  for (const accepted of [exact.draftRows(true), full.draftRows(false), collision.draftRows(false)]) {
    assert.ok(accepted); assert.deepEqual(accepted.map(({ id, ...row }) => {
      assert.match(id, /^00000000-0000-4000-8000-/);
      return row;
    }), rows);
    assert.equal(new Set(accepted.map(row => row.id)).size, 2);
    assert.equal(Object.hasOwn(accepted[1], "breakBefore"), false);
  }
  assert.equal(ids.mock.callCount(), 6); assert.equal(JSON.stringify(rows), before);
});
