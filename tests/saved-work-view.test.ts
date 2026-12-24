import assert from "node:assert/strict";
import { test } from "node:test";
import { createSavedWorkViews, type SavedView, type ViewOwner } from "../src/app/builder/saved-work-view";
const owner = (work = "A", lib = "isolated-A"): ViewOwner => ({ editor: "gallery-chart", joinedLibrary: lib,
  displayWork: work, source: "saved", confirmed: { library: lib, id: work, version: 1 } });
function fake() {
  let value: string | null = null, puts = 0, gets = 0;
  const store = { getItem() { gets++; return value; }, setItem(_k: string, next: string) { puts++; value = next; } };
  return { store, set: (x: string) => { value = x; }, peek: () => ({ value, puts, gets }) };
}
test("joined saved identity only; mounts and reads never persist or reach a different owner", () => {
  const f = fake(), v = createSavedWorkViews(() => f.store), a = owner();
  for (const o of [undefined, {...a, source:"template"} as ViewOwner, {...a, source:"blank"} as ViewOwner,
    {...a, source:"preview"} as ViewOwner, {...a, joinedLibrary:""}, {...a, confirmed:undefined},
    {...a, confirmed:{...a.confirmed!, library:"old"}}, {...a, displayWork:"B"}, {...a, confirmed:{...a.confirmed!, version:0}}]) {
    assert.equal(v.read(o), undefined); assert.equal(v.recordUserChange(o, {panel:"json"}), false);
  }
  assert.equal(f.peek().gets, 0); assert.equal(f.peek().puts, 0); assert.equal(v.read(a), undefined);
  assert.ok(v.recordUserChange(a, { panel:"json" }));
  assert.ok(v.recordUserChange(a, { canvas:{mode:1.5,left:32,top:84}, panelScrollTop:25 }));
  assert.ok(v.recordUserChange(a, { panel:"json" })); assert.equal(f.peek().puts,2);
  const cold=createSavedWorkViews(() => f.store);
  assert.deepEqual(cold.read({...a,confirmed:{...a.confirmed!,version:2}}),
    {panel:"json",canvas:{mode:1.5,left:32,top:84}, panelScrollTop:25});
  assert.equal(cold.read(owner("B")), undefined); assert.equal(cold.read(owner("A","isolated-B")),undefined);
  assert.equal(cold.read({...a,editor:"matrix"}),undefined); assert.equal(f.peek().puts,2);
});
test("no draft fields or unbounded numerics; corrupt bytes do not write on recovery; storage optional", () => {
  const f=fake(), v=createSavedWorkViews(() => f.store), a=owner();
  for (const bad of [{panel:"admin"}, {panel:"json",json:"private"}, {canvas:{mode:"fit",left:0,top:0}},
    {canvas:{mode:0,left:0,top:0}}, {canvas:{mode:2.51,left:0,top:0}}, {canvas:{mode:"actual",left:NaN,top:0}},
    {canvas:{mode:"actual",left:1,top:Infinity}}, {canvas:{mode:"actual",left:1,top:-1}},
    {canvas:{mode:"actual",left:0,top:0,draft:"private"}}, {panelScrollTop:100001}, {}]) {
    assert.equal(v.recordUserChange(a,bad as SavedView),false);
  }
  assert.equal(f.peek().puts,0);
  for(const raw of ["{","[]",JSON.stringify([["garbage",{panel:"visual"}]])]) {
    f.set(raw); assert.equal(v.read(a),undefined); assert.equal(f.peek().value,raw);
  }
  const broken=createSavedWorkViews(() => { throw new Error("blocked"); });
  assert.equal(broken.read(a),undefined); assert.equal(broken.recordUserChange(a,{panel:"json"}),false);
  const quota=createSavedWorkViews(() => ({getItem:()=>null,setItem:()=>{throw new Error("quota");}}));
  assert.equal(quota.recordUserChange(a,{panel:"json"}),false);
});
test("32 changed owners retained; read does not reshuffle or write; bad stored sibling not copied", () => {
  const f=fake(), v=createSavedWorkViews(() => f.store);
  f.set(JSON.stringify([[JSON.stringify(["gallery-chart","isolated-A","X"]),{panel:"visual",draft:"SECRET"}]]));
  for(let n=0;n<33;n++) assert.ok(v.recordUserChange(owner("w"+n),{panel:"closed"}));
  assert.equal(v.read(owner("w0")),undefined); assert.deepEqual(v.read(owner("w1")),{panel:"closed"});
  assert.equal(JSON.parse(f.peek().value!).length,32); assert.ok(!f.peek().value!.includes("SECRET"));
  assert.equal(f.peek().puts,33);
});
