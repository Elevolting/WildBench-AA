import assert from "node:assert/strict";
import { test } from "node:test";
import { isRepeatedExportActivation } from "../src/app/builder/chart-library/export-activation";

test("touch click count does not suppress a different export, same-control repeat is blocked", () => {
  const json = {}, pngCard = {}, pngHeader = {}, copy = {};
  assert.equal(isRepeatedExportActivation(null, json, 1), false);
  assert.equal(isRepeatedExportActivation(json, pngCard, 2), false);
  assert.equal(isRepeatedExportActivation(pngCard, pngCard, 3), true);
  assert.equal(isRepeatedExportActivation(pngCard, pngHeader, 3), false);
  assert.equal(isRepeatedExportActivation(pngHeader, copy, 4), false);
  assert.equal(isRepeatedExportActivation(copy, copy, 0), false);
  assert.equal(isRepeatedExportActivation(copy, copy, 1), false);
});
