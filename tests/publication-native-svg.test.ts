import { test } from "node:test";
import assert from "node:assert/strict";
import { publicationNativeSvg } from "../src/shared/publication-native-svg";
import type { PublicationRecord } from "../src/shared/matrix-publication-snapshot";

const record = {
  library: "private-loc", id:"no-envelope", publishedAt:"now", version:17, digest:"f".repeat(64),
  snapshot: { schema:1, kind:"matrix", title:"质量与耗时 · 龘桥", mode:"raw", completeOnly:false,
    columns: [{ id:"metric", label:"耗时", unit:"ms", format:"number", better:"lower", role:"score", weight:50, range:null }],
    rows: [
      { id:"m106-max", name:"同模型 <max>", provider:"东", values:[0], weightedScore:0, measured:1, possible:1, participants:[true] },
      { id:"m106-low", name:"同模型 low", provider:"西", values:[null], weightedScore:0, measured:0, possible:1, participants:[true] },
    ] },
} satisfies PublicationRecord;

test("native publication SVG has stable ordered rows, concrete zero, missing and public-only mark", () => {
  const svg = publicationNativeSvg(record, [{ unicodeRange:"U+00-FF,U+9F98", base64:"d09GMg==" }]);
  assert.ok(svg.includes("质量与耗时 · 龘桥"));
  assert.deepEqual([...svg.matchAll(/data-row-id="([^"]+)"/g)].map(m=>m[1]), ["m106-max","m106-low"]);
  assert.match(svg, /耗时: 0 ms/);
  assert.match(svg, /耗时: —/);
  assert.match(svg, /data-public-icon="wildbench-public-mark"/);
  assert.match(svg, /SIL OPEN FONT LICENSE/);
  assert.doesNotMatch(svg, /private-loc|no-envelope|foreignObject|<max>/); 
  assert.throws(() => publicationNativeSvg(record, [{ unicodeRange:"U+00;}<script>", base64:"d09GMg==" }]));
});

test("all four publication looks share the original tie positions, identity, values, font data and digest", () => {
  const fonts = [{ unicodeRange: "U+00-FF,U+9F98", base64: "d09GMg==" }];
  const before = JSON.stringify(record);
  const original = publicationNativeSvg(record, fonts);
  const semantic = (svg: string) => Array.from(svg.matchAll(
    /data-row-id="[^"]+" data-rank="[^"]+"|<text [^>]*>([^<]*)<\/text>|<style>[^<]*<\/style>/g),
    match => match[1] ?? match[0]);
  const height = (svg: string) => Number(/<svg [^>]*height="([0-9]+)"/.exec(svg)?.[1]);
  const variants = new Set<string>();
  for (const theme of ["light", "night"] as const) {
    for (const template of ["standard", "compact"] as const) {
      const svg = publicationNativeSvg(record, fonts, { theme, template });
      assert.deepEqual(semantic(svg), semantic(original));
      assert.ok(svg.includes('data-theme="' + theme + '" data-template="' + template + '" data-digest="' + record.digest + '"'));
      assert.ok(svg.includes(theme === "light" ? 'fill="#fff"' : 'fill="#101c31"'));
      assert.equal(height(svg) < height(original), template === "compact");
      assert.doesNotMatch(svg, /private-loc|no-envelope|<max>/);
      assert.equal(JSON.stringify(record), before);
      variants.add(svg);
    }
  }
  assert.equal(variants.size, 4);
  assert.equal(publicationNativeSvg(record, fonts, { theme: "light", template: "standard" }), original);
  assert.throws(() => publicationNativeSvg(record, fonts, { theme: "light", template: "fake" as "compact" }));
});
