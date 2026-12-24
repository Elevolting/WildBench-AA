import assert from "node:assert/strict";
import {test} from "node:test";
import { bindLibrary, joinedHeaders } from "../src/app/builder/work-session-headers";
import { createGalleryReader } from "../src/app/builder/chart-library/gallery-file";
import {joinedCharts} from "../src/app/builder/chart-library/joined-charts";
import {histogramExample} from "../src/app/builder/chart-library/histogram-example";
import {readChartDocument,serializeChartDocument,defaultChartAppearance} from "../src/shared/charts/chart-document";
import {workClient} from "../src/app/builder/studio/work-client";
import type {Item} from "../src/shared/work-items";

const text=serializeChartDocument({spec:histogramExample.spec,appearance:defaultChartAppearance});
const destination=()=>joinedHeaders()["X-WildBench-Library"];
test("portable files follow the original library visit, supersession and dirty editor", async t => {
  t.after(() => bindLibrary());
  const file = new File([text], "合成输入.json");
  for (const initial of ["A", undefined]) {
    bindLibrary(initial);
    const saved: string[] = [], errors: string[] = [];
    const reader = createGalleryReader();
    let dirty = false;
    const read = (input: File) => reader.read(input, {
      library: initial, blocked: () => dirty,
      apply: card => {
        assert.equal(destination(), initial);
        assert.match(card.id, /^custom-/);
        assert.equal(card.source, input.name);
        assert.deepEqual(card.spec, readChartDocument(text).spec);
        saved.push(card.id);
      },
      report: error => errors.push(error),
    });
    for (const input of [file, new File(["{"], "broken.json")]) {
      const pending = read(input);
      bindLibrary("other");
      bindLibrary(initial);
      await pending;
    }
    const stale = read(file);
    reader.cancel();
    await stale;
    const editing = read(file);
    dirty = true;
    await editing;
    dirty = false;
    assert.deepEqual([saved, errors], [[], []]);
    await read(new File([new Uint8Array(2 * 1024 * 1024 + 1)], "large.json"));
    await read(new File([new Uint8Array([0x80])], "invalid.json"));
    await read(new File([text.replace('"title":', '"ti\\u0074le":"earlier","title":')], "duplicate.json"));
    assert.equal(saved.length, 0);
    assert.match(errors[0], /2 MiB/);
    assert.match(errors[1], /invalid.json.*UTF-8/);
    assert.match(errors[2], /duplicate.json.*重复/);
    await read(file);
    assert.equal(saved.length, 1);
    assert.equal(errors.length, 3);
  }
});

test("an ordinary chart save revokes unsent work on binding changes without redirecting or repeating a sent request",async t=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,"window");
  Object.defineProperty(globalThis,"window",{configurable:true,value:Object.assign(new EventTarget(),{location:{href:"https://example.invalid/charts",pathname:"/charts",search:""},history:{replaceState(){}}})});
  t.after(()=>{bindLibrary();if(previous)Object.defineProperty(globalThis,"window",previous);else Reflect.deleteProperty(globalThis,"window");});
  const oldStorage=Object.getOwnPropertyDescriptor(globalThis,"localStorage");
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{length:0,getItem:()=>null}});
  t.after(()=>{if(oldStorage)Object.defineProperty(globalThis,"localStorage",oldStorage);else Reflect.deleteProperty(globalThis,"localStorage");});
  let sent:string[]=[],finish:Promise<void>=Promise.resolve();
  t.mock.method(workClient,"save",async(base:Item,document:string)=>{
    sent.push(destination());await finish;return {...base,version:base.version+1,body:{...base.body,document}};
  });
  t.mock.method(globalThis,"fetch",()=>{throw Error("no HTTP permitted in this test");});
  async function probe(moves:(string|undefined)[],afterDispatch=false){
    bindLibrary("A");sent=[];let release!:()=>void;finish=new Promise<void>(ok=>{release=ok;});
    const model=joinedCharts(()=>{},()=>{}),doc=readChartDocument(text);
    model.save({...doc,id:"custom-synthetic",source:"合成输入.json",needsDownload:false});
    const done=model.pending();if(afterDispatch)await Promise.resolve();
    for(const move of moves)bindLibrary(move);release();await Promise.all(done);
    return {sent:[...sent],status:model.read().status};
  }
  for(const moves of [["B"],["B","A"],[undefined]])assert.deepEqual(await probe(moves),{sent:[],status:"conflict"});
  assert.deepEqual(await probe([]),{sent:["A"],status:"saved"});
  const after=await probe(["B"],true);assert.deepEqual(after,{sent:["A"],status:"conflict"});
});
