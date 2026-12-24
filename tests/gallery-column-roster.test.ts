import assert from "node:assert/strict";
import test from "node:test";
import { galleryColumnRosterLabels } from "../src/app/builder/chart-library/gallery-column-roster";
import type { MetricRow } from "../src/shared/charts/chart-spec";

test("gallery columns keep duplicate display identities across opposite metric sorts and null filtering", () => {
  const rows: MetricRow[] = [
    {name:"同名",provider:"合成",group:"测试",values:[60,0,null]},
    {name:"同名",provider:"合成",group:"测试",values:[20,80,5]},
    {name:"另一项",provider:"合成",group:"测试",values:[null,40,4]},
  ];
  const labels = galleryColumnRosterLabels(rows);
  for (const [column, expected] of [[0,["配置 1","配置 2"]],[1,["配置 2","","配置 1"]],[2,["配置 2",""]]] as const) {
    const sorted = rows.map((row,i)=>({ v:row.values[column], label:labels[i].detail }))
      .filter(({v})=>v!==null).sort((a,b)=>b.v!-a.v!);
    assert.deepEqual(sorted.map(x=>x.label),expected);
  }
  const reversed = galleryColumnRosterLabels([rows[1],rows[0],rows[2]],[1,0,2]);
  assert.deepEqual(reversed.slice(0,2).map(l=>l.detail),["配置 2","配置 1"]);
});
