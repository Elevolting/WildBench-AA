import assert from "node:assert/strict";
import test from "node:test";
import { checkPortableSize, readPortable, readPortableBytes } from "../src/shared/work-items";

test("portable: validate source version, identity, numeric precision and unambiguous type before copying", () => {
  const body = { id: "icon", kind: "asset", document: JSON.stringify({ name: "素材", color: "#7c3aed", logo: null }) };
  const valid = { id: "icon", version: 1, body };
  assert.deepEqual(readPortable(JSON.stringify(valid)), valid);
  const bytes = new TextEncoder().encode(JSON.stringify(valid));
  assert.deepEqual(readPortableBytes(bytes), valid);
  assert.deepEqual(readPortableBytes(bytes.buffer), valid);
  assert.throws(() => readPortableBytes(Uint8Array.of(0xff)), TypeError);
  assert.doesNotThrow(() => checkPortableSize(32 * 1024 * 1024));
  assert.throws(() => checkPortableSize(32 * 1024 * 1024 + 1), RangeError);
  assert.throws(() => readPortable(JSON.stringify(valid).replace('"version":1', '"version":3,"\\u0076ersion":1')), /重复/);
  const document = body.document.replace('"name":', '"name":"old","name":');
  assert.throws(() => readPortable(JSON.stringify({ ...valid, body: { ...body, document } })), /重复/);
  for (const changes of [{ version: 0 }, { version: 2.25 }, { id: "other" }, { body: { ...body, dataset: {} } },
    { body: { ...body, document: "broken" } }]) {
    assert.throws(() => readPortable(JSON.stringify({ ...valid, ...changes })));
  }
  assert.throws(() => readPortable(JSON.stringify(valid).replace('"version":1', '"version":1e-800')), RangeError);
});
