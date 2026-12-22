import assert from "node:assert/strict";
import {test} from "node:test";
import {aggregateNativeQuarterSeries,aggregateQuarterObservations} from "../src/shared/charts/quarter-aggregation";
test("ordinary and guarded private quarter views share UTC values, preserve legacy valid rendering",()=>{
 const points=[{x:Date.parse("2025-01-01T00:00:00Z"),y:0,series:"甲"},{x:Date.parse("2025-03-31T23:59:59Z"),y:8,series:"甲"},{x:Date.parse("2025-07-01T00:00:00Z"),y:3,series:"乙"}];
 for(const method of ["sum","median"] as const)assert.deepEqual(aggregateNativeQuarterSeries(points,method),aggregateQuarterObservations(points,method));
 assert.deepEqual(aggregateNativeQuarterSeries(points,"median").quarters.map(q=>q.values),[[null,4],[null,null],[3,null]]);
 const legacy=[{x:0,y:-0,series:"甲"}];assert.equal(aggregateNativeQuarterSeries(legacy,"sum").quarters[0].values[0],0);
 assert.throws(()=>aggregateQuarterObservations(legacy,"sum"),/超出/);
});
