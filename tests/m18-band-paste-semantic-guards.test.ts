import assert from "node:assert/strict";
import {test} from "node:test";
import {bandColumns,bandUtcColumns,parseObservationTable,bandPasteAppendIssue} from "../src/shared/charts/native-observation-table";
const read=(lines:string[])=>parseObservationTable(lines.map(line=>"同名\t同厂\t"+line).join("\n"),bandColumns);
test("invalid band range or duplicate pasted X cannot replace/append; overlap with OLD rows only prevents append",()=>{
 const draft=[{x:-2},{x:0}];const before=JSON.stringify(draft);
 assert.throws(()=>bandPasteAppendIssue(read(["2\t5\t1\t9"]),draft),/下界.*中值.*上界/);
 assert.throws(()=>bandPasteAppendIssue(read(["2\t\t\t1","2\t0\t0\t1"]),draft),/第 2 条.*第 1 条.*X 相同/);
 const safe=read(["1\t0\t0\t1","3\t\t2\t"]);assert.equal(bandPasteAppendIssue(safe,draft),undefined);
 const overlap=read(["0\t\t0\t"]);assert.match(bandPasteAppendIssue(overlap,draft)!,/不能追加/);
 assert.equal(bandPasteAppendIssue(overlap,[]),undefined);assert.deepEqual(overlap[0].values,[0,null,0,null]);assert.equal(JSON.stringify(draft),before);
});
test("invalid UTC input explains date/time/epoch units without disguising errors as decimal-only",()=>{
 assert.throws(()=>parseObservationTable("名称\t厂商\tX 值\t下界\t中值\t上界\n同名\t同厂\t2026-02-30\t0\t1\t2",bandUtcColumns),/粘贴第 2 行.*UTC 日期.*ISO 时间.*毫秒时间戳/);
});
