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

test("long metric labels keep the full latency, zero and missing values on distinct publication rows", () => {
  const label = "多轮解码首个令牌响应耗时（毫秒）";
  const rows = [80, 0, null, 100].map((value, i) => ({
    ...record.snapshot.rows[0], id: "time-" + i, values: [value], measured: value === null ? 0 : 1,
  }));
  const snapshot = { ...record.snapshot, rows, columns: [{ ...record.snapshot.columns[0], label, unit: null }] };
  const original = JSON.stringify(snapshot);
  for (const template of ["standard", "compact"] as const) {
    const svg = publicationNativeSvg({ ...record, snapshot }, [], { theme: "light", template });
    const values = [...svg.matchAll(/<text x="536" [^>]*>([^<]*)<\/text>/g)].map(m => m[1]);
    assert.deepEqual(values, ["80", "0", "—", "100"].map(raw => label + ": " + raw));
    assert.equal(JSON.stringify(snapshot), original);
  }
});

test("signed, decimal and scientific tokens stay intact; trailing units and last metric survive wrapping", () => {
  const unit = "长单位".repeat(10) + "毫秒";
  const values = [-1e15, 1e15, 1.2345678901234567e-7, -0.0000012345678901234567, 0.15];
  const columns = values.map((_, i) => ({
    ...record.snapshot.columns[0], id: "metric-" + i,
    label: i === 4 ? "成本" : "长名".repeat(9), unit: i === 3 ? unit : i === 4 ? "USD" : "ms",
  }));
  const row = { ...record.snapshot.rows[0], values, measured: 5, possible: 5, participants: values.map(() => true) };
  const snapshot = { ...record.snapshot, columns, rows: [row] };
  for (const theme of ["light", "night"] as const) {
    const svg = publicationNativeSvg({ ...record, snapshot }, [], { theme, template: "compact" });
    const content = [...svg.matchAll(/<text x="536" y="(\d+)" [^>]*>([^<]*)<\/text>/g)];
    const text = content.map(m => m[2]);
    for (const v of values.slice(0, 3)) assert.ok(text.includes(String(v) + " ms"));
    const n = text.indexOf(String(values[3]));
    assert.ok(n >= 0);
    assert.equal(text.slice(n + 1, -1).join(""), unit);
    assert.equal(text.at(-1), "成本: 0.15 USD");
    assert.match(svg, /<text x="934" [^>]*>覆盖 5\/5<\/text>/);
    const box = /<rect x="28" y="(\d+)" width="1084" height="(\d+)"/.exec(svg)!;
    assert.ok(Number(content.at(-1)![1]) + 5 < Number(box[1]) + Number(box[2]));
  }
});

test("a legacy empty label cannot swallow a value or shift the existing 19-character label break", () => {
  const columns = ["", "LongNameUnitPerTaskCost（USD）"].map((label, i) => ({
    ...record.snapshot.columns[0], id: "metric-" + i, label, unit: null,
  }));
  const row = { ...record.snapshot.rows[0], values: [100, 0.2], measured: 2, possible: 2, participants: [true, true] };
  const svg = publicationNativeSvg({ ...record, snapshot: { ...record.snapshot, rows: [row], columns } });
  assert.deepEqual([...svg.matchAll(/<text x="536" [^>]*>([^<]*)<\/text>/g)].map(m => m[1]),
    [": 100", "LongNameUnitPerTask", "Cost（USD）: 0.2"]);
});
