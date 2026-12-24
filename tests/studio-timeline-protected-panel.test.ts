import assert from "node:assert/strict";
import { test } from "node:test";
import { applyTimelinePanelValues, timelinePanelRows, TimelineInputError } from "../src/app/builder/studio/_matrix/studio-timeline-panel-model";
import { planTimelineSnapshotCodec, readTimelineSnapshotCodec, serializeTimelineSnapshotCodec } from "../src/shared/matrix-timeline-snapshot";

const author = "作者原文也写了原值快照（UTC）：这句不是系统生成";
const original = planTimelineSnapshotCodec(JSON.stringify({
  kind: "line", title: "原UTC图", description: author, source: "合成观测", referenceUrl: "#",
  x: { label: "原日期", format: "date", scale: "linear", better: "higher", reversed: false },
  y: { label: "原延迟", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true },
  points: [
    { name: "同名", provider: "同厂", series: "系列甲", x: 0, y: 0 },
    { name: "同名", provider: "同厂", series: "系列乙", x: 0, y: 4 },
    { name: "同名", provider: "同厂", series: "系列丙", x: 100, y: 6 },
  ],
}), 0, (axis, index) => axis + "-private-key-" + index);

test("protected timeline drafts apply only stable-row current values, leaving original 0/null and authored text alone", () => {
  const rows = timelinePanelRows(original);
  // Simulate a deliberate display reorder. Editing the second source still targets its stable key.
  const swapped = structuredClone(original);
  swapped.draft.rowIds!.reverse();
  swapped.draft.spec.rows.reverse();
  const next = applyTimelinePanelValues(swapped, new Map([[rows[1].id, "5"]]));
  const saved = readTimelineSnapshotCodec(serializeTimelineSnapshotCodec(next));
  assert.deepEqual(timelinePanelRows(saved).map(({ origin, value }) => [origin.firstObservation, origin.originalValue, value]),
    [[3, null, null], [2, 4, 5], [1, 0, 0]]);
  assert.equal(saved.draft.spec.description, author);
  assert.deepEqual(saved.capture, original.capture);
  assert.equal(timelinePanelRows(applyTimelinePanelValues(original, new Map([[rows[1].id, ""]])))[1].value, null);
  assert.throws(() => applyTimelinePanelValues(original, new Map([["nonexistent", "6"]])), /稳定行/);
  assert.throws(() => applyTimelinePanelValues(original, new Map([[rows[1].id, "-0"]])),
    (issue: unknown) => issue instanceof TimelineInputError && issue.rowId === rows[1].id);
});
