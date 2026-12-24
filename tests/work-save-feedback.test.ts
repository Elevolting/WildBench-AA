import assert from "node:assert/strict";
import { test } from "node:test";
import { saveFeedback } from "../src/app/builder/save-feedback";

test("saved head cannot mask live input or a cold review", () => {
  assert.equal(saveFeedback("saved").caption, "已保存");
  for (const state of ["saved", "idle"] as const) {
    assert.equal(saveFeedback(state, { draft: true }).caption, "待提交");
    assert.equal(saveFeedback(state, { review: true }).caption, "待核对");
  }
  assert.equal(saveFeedback("idle").caption, "");
});

test("receipt review and a second edit survive as distinct signals", () => {
  const pending = saveFeedback("failed", { review: true, draft: true });
  assert.equal(pending.caption, "待核对");
  assert.deepEqual(pending.attributes, {
    "data-save-phase": "verification", "data-save-review": true, "data-save-draft": true,
  });
  assert.equal(saveFeedback("failed").caption, "未确认");
  assert.equal(saveFeedback("failed", { draft: true }).phase, "failed");
});

test("reads, readonly, active writes and explicit conflicts take precedence", () => {
  const known = {
    busy: "处理中", loading: "读取中", readonly: "只读", saving: "保存中", conflict: "冲突",
  } as const;
  for (const [state, caption] of Object.entries(known)) {
    for (const draft of [false, true]) for (const review of [false, true]) {
      const result = saveFeedback(state as keyof typeof known, { draft, review });
      assert.equal(result.phase, state);
      assert.equal(result.caption, caption);
      assert.equal(result.attributes["data-save-draft"], draft || undefined);
      assert.equal(result.attributes["data-save-review"], review || undefined);
    }
  }
});

test("review of one target cannot mark another target or a later clean render", () => {
  const a = saveFeedback("saved", { review: true });
  const b = saveFeedback("saved");
  assert.equal(a.phase, "verification");
  assert.equal(b.phase, "saved");
  assert.equal(b.attributes["data-save-review"], undefined);
  assert.equal(b.attributes["data-save-draft"], undefined);
});
