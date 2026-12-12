import assert from "node:assert/strict";
import test from "node:test";
import { readPortable } from "../src/shared/work-items";

test("portable: validate source version, identity, numeric precision and unambiguous type before copying", () => {
  const body = { id: "icon", kind: "asset", document: JSON.stringify({ name: "素材", color: "#7c3aed", logo: null }) };
  const valid = { id: "icon", version: 1, body };
  assert.deepEqual(readPortable(JSON.stringify(valid)), valid);
  for (const changes of [{ version: 0 }, { version: 2.25 }, { id: "other" }, { body: { ...body, dataset: {} } },
    { body: { ...body, document: "broken" } }]) {
    assert.throws(() => readPortable(JSON.stringify({ ...valid, ...changes })));
  }
  assert.throws(() => readPortable(JSON.stringify(valid).replace('"version":1', '"version":1e-800')), RangeError);
});
