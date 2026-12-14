import { test } from "node:test";
import assert from "node:assert/strict";
import { publicationSvgFontPlan, publicationWoff2Bytes, verifyPublicationFontInventory, verifyPublicationFontBytes } from "../src/app/builder/studio/publication-svg-fonts";

const origin = "http://127.0.0.1:4567";
const base = origin + "/_next/static/chunks/theme.css";
const name = "noto-sans-sc-34-400-normal.2per5460bwzer.woff2";
const latin = "noto-sans-sc-latin-400-normal.a8zf_1-r.woff2";
const rule = (unicodeRange: string, path = "../media/" + name) =>
  ({ family: "Noto Sans SC", style: "normal", weight: "400", base, unicodeRange,
    src: 'url("' + path + '") format("woff2"), url("../media/unused.woff") format("woff")' });

test("SVG font plan covers code points, not UTF-16 halves; only the matching regular local subsets survive", () => {
  const rules = [rule("U+4E00-9FFF, U+1F3??"), rule("U+1000"), { ...rule("U+41"), family: "Other" },
    { ...rule("U+0-FF"), weight: "500" }, { ...rule("U+0-7F"), family: "'Noto Sans SC'",
      src: "url(../media/" + latin + ")format('woff2')" }];
  const fonts = publicationSvgFontPlan("测量 A🎯 A\n", rules, origin);
  assert.deepEqual(fonts.map(f => f.url), [name, latin].map(f => origin + "/_next/static/media/" + f));
  assert.equal(publicationSvgFontPlan("A", [rule("U+0-FF"), ...rules], origin).length, 1);
  assert.throws(() => publicationSvgFontPlan("𠀀", rules, origin), /U\+20000/);
  for (const bad of ["U+41-20", "U+110000", "U+4?A", "U+41;}body{", ""]) {
    assert.throws(() => publicationSvgFontPlan("A", [rule(bad)], origin));
  }
});

test("SVG fonts reject unrelated static files, remote sources, credentials, query strings and CSS fallbacks", () => {
  for (const path of ["https://example.invalid/_next/static/media/" + name, "//example.invalid/" + name,
    "http://hidden@127.0.0.1:4567/_next/static/media/" + name, "../media/" + name + "?x",
    "../media/" + name + "#", "../media/" + name.replace("400", "500"), "/api/" + name,
    "../media/file.woff2", "../media/%2e/" + name, "data:font/woff2;base64,YWJj"]) {
    assert.throws(() => publicationSvgFontPlan("A", [rule("U+0041", path)], origin));
  }
  const valid = rule("U+0041");
  assert.throws(() => publicationSvgFontPlan("A", [{ ...valid, src: 'local("Arial"), ' + valid.src }], origin));
  assert.throws(() => publicationSvgFontPlan("A", [{ ...valid, base: "https://example.invalid/evil.css" }], origin));
});

test("font bytes are bounded during streaming, not just by the supplied content length", async () => {
  // Synthetic container header only. The browser also decodes the actual font before use.
  const data = new Uint8Array(120);
  const view = new DataView(data.buffer);
  view.setUint32(0, 0x774f4632);
  view.setUint32(8, data.length);
  view.setUint16(12, 3);
  view.setUint32(16, 256);
  view.setUint32(20, 48);
  assert.deepEqual(await publicationWoff2Bytes(new Response(data), data.length), data);
  await assert.rejects(publicationWoff2Bytes(new Response(data, { headers: { "content-length": "10" } }), 80));
  await assert.rejects(publicationWoff2Bytes(new Response(data, { status: 404 }), data.length));
  await assert.rejects(publicationWoff2Bytes(new Response(data.slice(0, 48)), data.length));
  data[0] = 0;
  await assert.rejects(publicationWoff2Bytes(new Response(data), data.length));
});


test("declared CSS range does not prove a real glyph; reject ☑ and mismatched inventory/bytes, not 龘", async () => {
  const rules = [rule("U+2611,U+9F98")];
  assert.throws(() => publicationSvgFontPlan("☑", rules, origin), /U\+2611/);
  assert.equal(publicationSvgFontPlan("龘", rules, origin).length, 1);
  await assert.rejects(verifyPublicationFontInventory(rules, origin));
  await assert.rejects(verifyPublicationFontBytes(origin + "/_next/static/media/" + name, new Uint8Array(8)));
});
