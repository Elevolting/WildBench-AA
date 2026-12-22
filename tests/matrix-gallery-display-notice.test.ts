import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultMatrixPresentation, matrixViews } from "../src/shared/matrix-presentation";
import { matrixGalleryDisplayNotice } from "../src/app/builder/studio/_matrix/matrix-gallery-display-notice";
test("derived Studio views explicitly distinguish raw copy from their computed marks",()=>{
  const actual=matrixViews.flatMap(([kind])=>matrixGalleryDisplayNotice(defaultMatrixPresentation(kind))?[kind]:[]);
  assert.deepEqual(actual,["weighted-bar","weight-sensitivity","dumbbell","winrate","stacked","radar","coverage","rank-distribution","slope","delta","waterfall","overlay-gain"]);
  assert.match(matrixGalleryDisplayNotice(defaultMatrixPresentation("waterfall"))!,/不复制贡献、基准配对或权重/);
  assert.match(matrixGalleryDisplayNotice({...defaultMatrixPresentation("bench-group"),benchmarkScale:"normalized"})!,/仅复制原始刻度/);
  assert.equal(matrixGalleryDisplayNotice({...defaultMatrixPresentation("bench-group"),benchmarkScale:"raw"}),undefined);
});
