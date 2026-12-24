import assert from "node:assert/strict";
import { test } from "node:test";
import { exactNumberJsonWriter, readDocumentJson, readUniqueDocumentJson } from "../src/shared/document-json";
import { decodeDocumentBytes, exactUtf8 } from "../src/shared/document-text";

test("source bytes retain the BOM and astral characters and reject lossy UTF-8 in both directions", () => {
  const text = "\uFEFF野榜𠮷\uFFFD";
  const bytes = exactUtf8(text);
  assert.deepEqual(bytes, new Uint8Array(Buffer.from(text, "utf8")));
  assert.equal(decodeDocumentBytes(bytes), text.slice(1));
  for (const broken of ["\ud800", "before\udfff", "\ud800\ud800\udfff"]) assert.throws(() => exactUtf8(broken), /UTF-8/);
  assert.throws(() => decodeDocumentBytes(bytes.slice(0, -1)), /UTF-8/);
});

test("duplicate names use decoded object keys, not the first or last appearance in a string", () => {
  const repeated = '{"items":[{"id":1,"\\u0069\\u0064":2}]}';
  const text = JSON.stringify({ first: { id: 1 }, next: [{ id: 2 }], content: repeated });
  assert.deepEqual(readUniqueDocumentJson("\uFEFF" + text, "duplicate"), JSON.parse(text));
  for (const input of [repeated, '{"a \\" b":1,"a \\u0022 b":3}', '{"__proto__":{},"__proto__":null}']) {
    assert.throws(() => readUniqueDocumentJson(input, "duplicate"), { name: "TypeError", message: "duplicate" });
  }
  assert.deepEqual(readDocumentJson(repeated), { items: [{ id: 2 }] });
  assert.throws(() => readUniqueDocumentJson('{"value":1e-999}', "duplicate"), RangeError);
  assert.throws(() => readUniqueDocumentJson('{"a":1,"a":}', "duplicate"), SyntaxError);
});

test("large embedded images do not overflow the scanner or hide a trailing duplicate key", () => {
  const raw = JSON.stringify({ logo: "a".repeat(12 * 1024 * 1024), caption: '"{x}"\\', id: "first" });
  assert.doesNotThrow(() => readUniqueDocumentJson(raw, "duplicate"));
  assert.throws(() => readUniqueDocumentJson(raw.slice(0, -1) + ',"\\u0069d":2}', "duplicate"), {
    name: "TypeError", message: "duplicate",
  });
});

test("numeric JSON writers retain exact wire formatting and reject lossy numbers at any depth", () => {
  const write = exactNumberJsonWriter("lossy");
  const item = { value: 0, missing: null, rows: [Number.MIN_VALUE, 4.875] };
  assert.equal(write(item), JSON.stringify(item));
  assert.equal(write(item, 2), JSON.stringify(item, null, 2));
  for (const value of [-0, Infinity, -Infinity, NaN]) {
    assert.throws(() => write([item, { rows: [value] }]), { name: "TypeError", message: "lossy" });
  }
});
