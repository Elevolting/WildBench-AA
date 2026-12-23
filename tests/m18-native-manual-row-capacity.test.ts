import assert from "node:assert/strict";
import {test} from "node:test";
import {nativeManualRowCapacity} from "../src/app/builder/chart-library/native-manual-row-capacity";
import {nativePasteRowLimit} from "../src/shared/charts/native-observation-table";

const sample=(n:number)=>Array.from({length:n},(_,i)=>({id:"row-"+i,actual:i%2===0?0:null}));

test("the 500th manual native row takes one slot before any key allocation; repeated/captured clicks cannot take a 501st",()=>{
  const rows=sample(nativePasteRowLimit-1),source=JSON.stringify(rows),gate=nativeManualRowCapacity(rows);
  let viewKeys=0,uuids=0;
  const click=(shown:typeof rows)=>{if(gate.take(shown)){viewKeys++;uuids++;}};
  click(rows);click(rows);gate.commit(rows);click(rows);
  assert.deepEqual([viewKeys,uuids],[1,1]);assert.equal(JSON.stringify(rows),source);
  const full=[...rows,{id:"author-row-500",actual:0}];gate.commit(full);
  click(rows);click(full);assert.deepEqual([viewKeys,uuids],[1,1]);
  gate.changing(full);const shorter=full.slice(1);gate.commit(shorter);
  click(full);click(shorter);click(shorter);assert.deepEqual([viewKeys,uuids],[2,2]);
});

test("a committed paste/reorder/advanced JSON replacement reopens the correct table only; legacy tables remain out of scope",()=>{
  const original=sample(2),gate=nativeManualRowCapacity(original);
  gate.changing(original);assert.equal(gate.take(original),false);
  gate.commit(original);assert.equal(gate.take(original),false);
  const replaced=sample(500);gate.commit(replaced);assert.equal(gate.take(original),false);
  assert.equal(gate.take(replaced),false);
  const one=replaced.slice(0,1);gate.commit(one);gate.changing(original);assert.equal(gate.take(one),true);
  gate.commit(undefined);assert.equal(gate.take(one),false);assert.equal(gate.take(undefined),true);
  gate.changing(undefined);assert.equal(gate.take(undefined),true);
});
