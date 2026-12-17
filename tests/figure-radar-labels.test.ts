import { test } from "node:test";
import assert from "node:assert/strict";
import { radarLabels } from "../src/app/builder/chart-library/radar-labels";

const small = ["Expressiveness", "Organization", "Informativeness", "Transparency", "Warmth", "Conviction", "Imagination", "Slop"];
const long = ["篇章整体表达能力", "创意写作", "检索后核实全部评测来源与百万令牌计价分母", "细节保留", "客观事实判断能力", "多步协作",
  "多轮提示中持续保留前文要求和原始限定条件", "数据校验"];

test("short legacy radar labels retain the native axes", () => {
  assert.equal(radarLabels(small.map(label => ({ label }))), undefined);
});

test("radar axes retain both aligned halves and their units in bounds", () => {
  const plan = radarLabels(long.map(label => ({ label })));
  assert.ok(plan && !plan.indexed);
  assert.equal(plan.ticks[2].lines.length, 2);
  assert.equal(plan.ticks[6].lines.length, 2);
  assert.deepEqual(plan.ticks.map(t => t.lines.join("")), long);
  for (const t of plan.ticks) {
    assert.ok(t.left > -plan.minWidth / 2 && t.right < plan.minWidth / 2);
    assert.ok(t.top > -plan.height / 2 && t.bottom < plan.height / 2);
  }
  const units = radarLabels(small.map(label => ({ label, unit: "ms" })));
  assert.ok(units && !units.indexed);
  assert.deepEqual(units.ticks.map(t => t.lines.join("")), small.map(label => label + " · ms"));
});

test("dense 64-axis and 60-character scales retain one unique index per measure", () => {
  for (const count of [8, 64]) {
    const plan = radarLabels(Array.from({ length: count }, (_, i) => ({ label: "维".repeat(58) + String(i), unit: "ms" })));
    assert.ok(plan?.indexed);
    assert.deepEqual(plan.ticks.map(t => t.lines.join("")), Array.from({ length: count }, (_, i) => String(i + 1)));
    plan.ticks.forEach((t, i) => {
      for (const b of plan.ticks.slice(0, i)) {
        assert.ok(t.left >= b.right || b.left >= t.right || t.top >= b.bottom || b.top >= t.bottom);
      }
    });
  }
});

test("Studio keeps wide, readable names and indexes only a crowded scale", () => {
  const labels = long.map(label => ({ label }));
  assert.equal(radarLabels(labels, 108.8), undefined);
  const crowded = Array.from({ length: 32 }, (_, i) => ({ label: "第" + (i + 1) + "期" + long[i % 8] }));
  const plan = radarLabels(crowded, 108.8);
  assert.ok(plan?.indexed);
  assert.equal(plan.ticks.length, 32);
  assert.deepEqual(plan.ticks.map(tick => tick.lines[0]), crowded.map((_, i) => String(i + 1)));
});

test("the complete USD/task unit stays on one radar label line or goes to the key", () => {
  const fixture = [
    { label: "得分", unit: "分" }, { label: "成本", unit: "USD/task" },
    { label: "有效零", unit: "分" }, { label: "缺测对照", unit: "分" },
  ];
  const plan = radarLabels(fixture);
  assert.ok(plan && !plan.indexed);
  assert.equal(plan.ticks[1].lines.filter(line => line.includes("USD/task")).length, 1);
  assert.equal(plan.ticks[1].lines.join(""), "成本 · USD/task");
  assert.ok(radarLabels(fixture.map((axis,i) => i === 1 ? { ...axis, unit: "长单位".repeat(20) } : axis))?.indexed);
});
