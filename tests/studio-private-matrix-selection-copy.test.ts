import assert from "node:assert/strict";
import { test } from "node:test";
import { StudioPrivateMatrixSelection } from "../src/app/builder/studio/_matrix/studio-interval-work";

test("protected directory denial uses ordinary listing title, version and a short stable same-name identifier", () => {
  const id = "raw-metric-work-1554319addd3a126ff02493f0e1c58dbe3a9f28ed701b7d258e752ccaa40032d";
  const other = "raw-metric-work-3fdd2a899692b6b8709d40a78592470e06587875f8bc5500cd676f49b2fb79bc";
  const title = "秩相关原测 · 合成", code = "PRIVATE_RAW_METRIC_WORK_REQUIRED";
  const error = new StudioPrivateMatrixSelection(id, code);
  const labeled = error.withDirectorySummary({ id, title, version: 3 });
  assert.match(labeled.message, /「秩相关原测 · 合成」v3 · #[a-f0-9]{12}/);
  assert.ok(labeled.message.includes("#" + id.slice(-12)));
  assert.ok(!labeled.message.includes(id));
  assert.match(labeled.message, /作品中心.*其他普通矩阵.*未切换/);
  assert.equal(labeled.code, code);
  assert.equal(labeled.id, id);
  const sameName = new StudioPrivateMatrixSelection(other, code).withDirectorySummary({ id: other, title, version: 3 });
  assert.notEqual(sameName.message, labeled.message);
  assert.ok(sameName.message.includes("#" + other.slice(-12)));
  const mismatched = error.withDirectorySummary({ id: other, title: "不相关标题", version: 22 });
  assert.doesNotMatch(mismatched.message, /不相关标题|v22/);
});
