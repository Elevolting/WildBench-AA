import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { BandLineView } from "../src/app/builder/chart-library/band-line-view";
import { bandLineExample } from "../src/app/builder/chart-library/band-line-example";
import { bandXDisplay } from "../src/shared/charts/band-x-display";
import { readChartSpec, type BandLineChartSpec } from "../src/shared/charts/chart-spec";
import { parseBandDateInput, parseChartDateInput } from "../src/shared/charts/chart-date-input";
import { bandUtcColumns, histogramColumns, parseBandObservationTable, parseObservationTable }
  from "../src/shared/charts/native-observation-table";
import { nativeObservationScene } from "../src/shared/charts/native-observation-svg";

const row = (raw: string) => ["同名", "合成", raw, "-1", "0", "4"].join("\t");
const values = [1704157323004.5, -.125, .5, 5e-324, -5e-324];

test("literal UTC milliseconds on a band paper round-trip exactly through its date parser and TSV", () => {
  const initial = bandLineExample.spec;
  assert.equal(initial.kind, "band-line");
  const base = initial as BandLineChartSpec;
  const spec = readChartSpec(JSON.stringify({...base, x:{...base.x, format:"date", unit:"UTC"},
    rows:values.map((x, i) => ({id:"r-"+i, name:"同名", provider:"合成", x, low:-1, value:0, high:4}))}));
  assert.ok(spec.kind === "band-line");
  const html = renderToStaticMarkup(<BandLineView spec={spec}/>), scene = nativeObservationScene(spec);
  for (const n of values) {
    const token = bandXDisplay(n,"date").text;
    assert.equal(token, String(n)+" ms UTC");
    assert.ok(html.includes(">"+token+"<") && scene.markup.includes("X（UTC）："+token));
    assert.ok(Object.is(parseBandDateInput(token), n));
    assert.deepEqual(parseBandObservationTable(row(token), true)[0].values, [n,-1,0,4]);
  }
});

test("literal form is exact, bounded and native-band-only; existing UTC date, zero and blank rules remain", () => {
  for (const n of [0,1,-1,1e15,-1e15]) assert.ok(Object.is(parseBandDateInput(n+" ms UTC"),n));
  for (const raw of ["0.500 ms UTC", "0.50000000000000001 ms UTC", "-0 ms UTC", "1e-400 ms UTC",
    "1000000000000001 ms UTC", "1,000 ms UTC", ".5 s UTC", "0.5 ms local", "0.5 MS utc",
    "0.5  ms UTC", "＋０．５ ms UTC", "NaN ms UTC", "2023-02-29", "02/29/2024"]) {
    assert.ok(Number.isNaN(parseBandDateInput(raw)), raw);
    assert.throws(()=>parseBandObservationTable(row(raw),true));
  }
  for (const raw of ["", "\u3000", " 0 ", "−0.125", "2024-02-29", "2024-02-29T09:00:00.123+08:00"])
    assert.ok(Object.is(parseBandDateInput(raw), parseChartDateInput(raw)),raw);
  assert.throws(()=>parseBandObservationTable(row(""),true));
  assert.ok(Number.isNaN(parseChartDateInput("0.5 ms UTC")));
  assert.throws(()=>parseBandObservationTable(row("0.5 ms UTC"),false));
  assert.throws(()=>parseObservationTable(row("0.5 ms UTC"),bandUtcColumns));
  assert.throws(()=>parseObservationTable("同名\t合成\t0.5 ms UTC",histogramColumns));
});

test("signed extended years on a band paper round-trip through the date field parser and date TSV", () => {
  const entries = [
    [1e15, "+033658-09-27T01:46:40.000Z"], [-1e15, "-029719-04-05T22:13:20.000Z"],
    [999999999999999, "+033658-09-27T01:46:39.999Z"], [-62167219200001, "-000001-12-31T23:59:59.999Z"],
    [253402300800000, "+010000-01-01"], [-62288352000000, "-000004-02-29"],
  ] as const;
  const base = bandLineExample.spec;
  assert.ok(base.kind === "band-line");
  const spec = readChartSpec(JSON.stringify({...base, x:{...base.x, unit:"UTC", format:"date"},
    rows:entries.map(([x],i)=>({id:"e-"+i, name:"同名", provider:"合成", x, low:-1, value:0, high:4}))}));
  assert.ok(spec.kind === "band-line");
  const html = renderToStaticMarkup(<BandLineView spec={spec}/>), scene = nativeObservationScene(spec);
  for (const [n,printed] of entries) {
    const iso = new Date(n).toISOString();
    const shown = bandXDisplay(n, "date");
    assert.equal(shown.text, printed);
    assert.ok(html.includes('dateTime="'+iso+'"') && scene.markup.includes("X（UTC）："+printed));
    for (const raw of [printed, iso]) {
      assert.equal(parseBandDateInput(raw), n);
      assert.deepEqual(parseBandObservationTable(row(raw), true)[0].values, [n,-1,0,4]);
      assert.ok(Number.isNaN(parseChartDateInput(raw)), "the legacy date parser was not broadened");
      assert.throws(()=>parseBandObservationTable(row(raw), false));
    }
  }
});

test("extended UTC syntax rejects noncanonical year, calendar, offset, precision and value outside the bound", () => {
  for (const raw of ["+000000-01-01", "-000000-01-01", "+009999-12-31", "10000-01-01", "+010000-1-1",
    "+010001-02-29", "-000004-02-30", "+010000-00-01", "-000001-04-31T03:04:05.006Z",
    "+010000-01-01T24:00:00.000Z", "+010000-01-01T00:00:60.000Z", "+010000-01-01T00:00:00Z",
    "+010000-01-01T00:00:00.1Z", "+010000-01-01T00:00:00.0000Z", "+010000-01-01T01:00:00.000+01:00",
    "+010000-01-01t00:00:00.000z", "+033658-09-27T01:46:40.001Z", "-029719-04-05T22:13:19.999Z"]) {
    assert.ok(Number.isNaN(parseBandDateInput(raw)), raw);
    assert.throws(()=>parseBandObservationTable(row(raw), true), RangeError, raw);
  }
});
