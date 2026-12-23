import assert from "node:assert/strict";
import {test,type TestContext} from "node:test";
import {saveJoinedChange} from "../src/app/builder/joined-item";
import {workClient,WorkConflict} from "../src/app/builder/studio/work-client";
import {bindLibrary,joinedHeaders} from "../src/app/builder/work-session-headers";
import {readChartDocument,serializeChartDocument} from "../src/shared/charts/chart-document";
import type {AreaBubbleChartSpec,BandLineChartSpec,BulletChartSpec,HistogramChartSpec} from "../src/shared/charts/chart-spec";
import type {NativeObservationSpec as Spec} from "../src/shared/charts/native-observation-order";
import type {Item} from "../src/shared/work-items";

type Axis="measure"|"x"|"y";
const info={title:"原稿",description:"合成",source:"合成",referenceUrl:"#"};
const m={label:"量",unit:"ms",format:"number",scale:"linear",better:"lower",reversed:false} as const;
const row=(id:string)=>({id,name:"同名",provider:"合成"});
const hist:HistogramChartSpec={...info,kind:"histogram",measure:{...m},edges:[0,3,10],rows:[
  {...row("a"),value:0},{...row("b"),value:null}]};
const bullet:BulletChartSpec={...info,kind:"bullet",measure:{...m},bands:[{low:0,high:5,label:"目标段"}],
  rows:[{...row("a"),actual:0,target:null},{...row("b"),actual:null,target:2}]};
const bubble:AreaBubbleChartSpec={...info,kind:"area-bubble",x:{...m},y:{...m},measure:{...m},rows:[
  {...row("a"),x:0,y:1,area:0},{...row("b"),x:2,y:null,area:5}]};
const band:BandLineChartSpec={...info,kind:"band-line",x:{...m},measure:{...m},rows:[
  {...row("a"),x:0,low:0,value:1,high:3},{...row("b"),x:2,low:null,value:null,high:null,breakBefore:false}]};
function edit<T extends Spec>(s:T,change:(next:T)=>void):T{const d=structuredClone(s);change(d);return d;}
function registered<T extends Spec>(s:T,axis:Axis,unit:string|null="s"):T{return edit(s,d=>{
  const m=axis==="measure"?d.measure:axis==="x"&&"x" in d?d.x:axis==="y"&&"y" in d?d.y:null;
  if(!m)throw Error("invalid fixture axis");if(unit===null)delete m.unit;else m.unit=unit;
});}
const body=(s:Spec)=>serializeChartDocument(readChartDocument(JSON.stringify(s)));
const id="d89a2361-ec9d-4270-8307-3db91c7e1648";
const item=(s:Spec,version:number):Item=>({id,version,body:{kind:"chart",id,document:body(s)}});
function adapter(t:TestContext){
  const owner=joinedHeaders()["X-WildBench-Library"],read=workClient.read,save=workClient.save;
  bindLibrary("b20984dc-64dc-41e7-9bf8-d6b2b3ad19c5");
  let head=item(hist,1);const calls:string[]=[];
  workClient.read=async k=>{assert.equal(k,id);calls.push("read");return head;};
  workClient.save=async (base,document)=>{assert.equal(base.id,id);assert.equal(base.version,head.version);calls.push("save");
    head={id,version:head.version+1,body:{kind:"chart",id,document}};return head;};
  t.after(()=>{workClient.read=read;workClient.save=save;bindLibrary(owner);});
  return {calls,start:(s:Spec,v=2)=>{head=item(s,v);calls.length=0;},current:()=>head};
}

test("numeric inputs and registered units from different native chart revisions cannot be mixed, in either direction",async t=>{
  const io=adapter(t);
  const variants:readonly [Spec,Axis,Spec][]=[
    [hist,"measure",edit(hist,d=>{d.rows[1].value=0;})],
    [hist,"measure",edit(hist,d=>{d.edges=[0,2,10];})],
    [registered(hist,"measure",null),"measure",edit(registered(hist,"measure",null),d=>{d.rows[0].value=1;})],
    [bullet,"measure",edit(bullet,d=>{d.rows[0].actual=null;})],
    [bullet,"measure",edit(bullet,d=>{d.rows[0].target=125;})],
    [bullet,"measure",edit(bullet,d=>{d.bands[0].high=9;})],
    [bubble,"x",edit(bubble,d=>{d.rows[0].x=125;})],
    [bubble,"y",edit(bubble,d=>{d.rows[1].y=0;})],
    [bubble,"measure",edit(bubble,d=>{d.rows[0].area=125;})],
    [band,"x",edit(band,d=>{d.rows[1].x=3;})],
    [band,"measure",edit(band,d=>{d.rows[0].low=-2;})],
    [band,"measure",edit(band,d=>{d.rows[0].value=2;})],
    [band,"measure",edit(band,d=>{d.rows[0].high=9;})],
  ];
  for(const [s,axis,quantity] of variants){
    const initial=item(s,1),original=initial.body.document,unit=registered(s,axis);
    for(const [mine,theirs] of [[quantity,unit],[unit,quantity]]){
      io.start(theirs);const unchanged=io.current();const myBytes=body(mine);
      await assert.rejects(saveJoinedChange(initial,myBytes),e=>e instanceof WorkConflict&&/登记单位.*不能跨版本合并/.test(e.message));
      assert.deepEqual(io.calls,["read"]);assert.equal(io.current(),unchanged);assert.equal(io.current().version,2);
      assert.equal(initial.body.document,original);assert.equal(body(mine),myBytes);
    }
  }
});

test("intentional same-version units, matching units, unrelated axes, titles, names, row order and absent values retain ordinary merges",async t=>{
  const io=adapter(t);
  const accept=async(s:Spec,mine:Spec,theirs:Spec,want:Spec,headVersion=2)=>{
    io.start(theirs,headVersion);
    const out=await saveJoinedChange(item(s,1),body(mine));
    assert.deepEqual(readChartDocument(out.after.body.document),readChartDocument(body(want)));
    const changed=out.after.version!==headVersion;assert.deepEqual(io.calls,changed?["read","save"]:["read"]);
  };
  for(const s of [hist,bullet,bubble,band]){
    const peer=registered(s,"measure");await accept(s,edit(s,d=>{d.title="标题改了";}),peer,edit(peer,d=>{d.title="标题改了";}));
    await accept(s,peer,s,peer,1);await accept(s,peer,peer,peer);
  }
  const x=registered(bubble,"x");
  await accept(bubble,edit(bubble,d=>{d.rows[1].y=8;}),x,edit(x,d=>{d.rows[1].y=8;}));
  await accept(bubble,edit(bubble,d=>{d.rows.reverse();d.rows[0].name="乙";}),x,edit(x,d=>{d.rows.reverse();d.rows[0].name="乙";}));
  await accept(bubble,edit(x,d=>{d.rows[1].x=125;}),x,edit(x,d=>{d.rows[1].x=125;}));
  const by=registered(band,"measure"),named=registered(bullet,"measure");
  await accept(band,edit(band,d=>{d.rows.push({...row("c"),x:4,low:null,value:null,high:null});}),by,
    edit(by,d=>{d.rows.push({...row("c"),x:4,low:null,value:null,high:null});}));
  await accept(bullet,edit(bullet,d=>{d.bands[0].label="换名称";}),named,edit(named,d=>{d.bands[0].label="换名称";}));
});

test("undo cannot restore stale unit or raw quantity over a newer peer; a genuinely independent channel is preserved",async t=>{
  const io=adapter(t),numeric=edit(hist,d=>{d.rows[0].value=125;}),seconds=registered(hist,"measure");
  for(const [v2,v3] of [[numeric,registered(numeric,"measure")],[seconds,edit(seconds,d=>{d.rows[0].value=125;})]]){
    io.start(v3,3);const before=io.current();
    await assert.rejects(saveJoinedChange(item(v2,2),body(hist)),/不能跨版本合并/);
    assert.deepEqual(io.calls,["read"]);assert.equal(io.current(),before);assert.equal(io.current().body.document,body(v3));
  }
  const v2=edit(bubble,d=>{d.rows[0].y=7;});
  io.start(registered(v2,"x"),3);const safe=await saveJoinedChange(item(v2,2),body(bubble));
  assert.equal(safe.after.version,4);assert.deepEqual(io.calls,["read","save"]);
  assert.deepEqual(readChartDocument(safe.after.body.document),readChartDocument(body(registered(bubble,"x"))));
});

test("the second read after a conflicting first CAS attempt rechecks the peer's actual unit before another write",async t=>{
  const io=adapter(t),local=edit(hist,d=>{d.rows[0].value=125;}),peer=registered(hist,"measure");
  io.start(hist,1);let attempts=0;const calls:string[]=[];
  const read=workClient.read;workClient.read=async(...args)=>{calls.push("read");return read(...args);};
  workClient.save=async()=>{attempts++;calls.push("rejected CAS");io.start(peer,2);throw new WorkConflict("fixture: head changed");};
  await assert.rejects(saveJoinedChange(item(hist,1),body(local)),/不能跨版本合并/);
  assert.equal(attempts,1);assert.deepEqual(calls,["read","rejected CAS","read"]);assert.equal(io.current().body.document,body(peer));
});

test("an in-place native kind replacement cannot inherit another tab's unit edit, on an authored measurement or boundary",async t=>{
  const io=adapter(t);
  const reject=async(base:Spec,retyped:Spec,peer:Spec)=>{
    for(const [mine,theirs] of [[retyped,peer],[peer,retyped]]){
      io.start(theirs);const pinned=io.current(),local=body(mine);
      await assert.rejects(saveJoinedChange(item(base,1),local),e=>e instanceof WorkConflict&&/换型.*登记单位.*不会自动换算/.test(e.message));
      assert.deepEqual(io.calls,["read"]);assert.equal(io.current(),pinned);assert.equal(body(mine),local);
    }
  };
  await reject(hist,bullet,registered(hist,"measure")); // target=2 must not silently switch from ms to s
  await reject(hist,bullet,registered(hist,"measure",null));
  await reject(registered(hist,"measure",null),registered(bullet,"measure",null),hist);
  await reject(band,bubble,registered(band,"measure")); // vertical values vs bubble area
  await reject(band,bubble,registered(band,"x"));
  const noArea=edit(bubble,d=>d.rows.forEach(r=>{r.area=null;}));
  await reject(hist,edit(noArea,d=>{d.rows[0].area=0;}),registered(hist,"measure"));
  await reject(hist,edit(bullet,d=>d.rows.forEach(r=>{r.actual=null;r.target=null;})),registered(hist,"measure")); // bands only
  await reject(bullet,edit(hist,d=>d.rows.forEach(r=>{r.value=null;})),registered(bullet,"measure")); // edges only
  await reject(bubble,edit(band,d=>d.rows.forEach((r,i)=>{r.low=i?null:0;r.value=null;r.high=null;})),registered(bubble,"measure"));
  await reject(hist,bullet,registered(bullet,"measure")); // both retype, disagree on the new unit
  await reject(hist,bubble,registered(bubble,"y","kg")); // both add an axis absent on the original
});

test("explicit new units and independent titles can accompany in-place replacement; existing array and kind conflicts remain",async t=>{
  const io=adapter(t);
  const accept=async(base:Spec,mine:Spec,peer:Spec,want:Spec,v=2)=>{
    io.start(peer,v);const out=await saveJoinedChange(item(base,1),body(mine));
    assert.deepEqual(readChartDocument(out.after.body.document),readChartDocument(body(want)));
    assert.deepEqual(io.calls,body(want)===body(peer)?["read"]:["read","save"]);assert.equal(out.after.id,id);
  };
  await accept(hist,bullet,hist,bullet,1);
  const titled=edit(hist,d=>{d.title="另页标题";}),want=edit(bullet,d=>{d.title=titled.title;});
  await accept(hist,bullet,titled,want);await accept(hist,titled,bullet,want);
  const registeredOnBoth=registered(bullet,"measure");
  await accept(hist,registeredOnBoth,registered(hist,"measure"),registeredOnBoth);
  await accept(hist,registered(hist,"measure"),registeredOnBoth,registeredOnBoth);
  await accept(hist,registeredOnBoth,registeredOnBoth,registeredOnBoth);
  const noArea=edit(bubble,d=>d.rows.forEach(r=>{r.area=null;})),unquantified=registered(noArea,"measure");
  await accept(hist,noArea,registered(hist,"measure"),unquantified);
  await accept(hist,registered(hist,"measure"),noArea,unquantified);
  await accept(hist,noArea,unquantified,unquantified);
  for(const peer of [registered(bubble,"y"),registered(bubble,"y",null)]){
    for(const [mine,theirs] of [[band,peer],[peer,band]]){
      io.start(theirs);const pinned=io.current();await assert.rejects(saveJoinedChange(item(bubble,1),body(mine)),/作品\.y/);
      assert.deepEqual(io.calls,["read"]);assert.equal(io.current(),pinned); // existing delete-vs-change rule
    }
  }
  io.start(registered(bullet,"measure"),3);const pinned=io.current(); // undo a prior hist -> bullet, over peer v3
  await assert.rejects(saveJoinedChange(item(bullet,2),body(hist)),/换型.*不会自动换算/);
  assert.deepEqual(io.calls,["read"]);assert.equal(io.current(),pinned);
  const extra=registered(bubble,"y","kg");
  await accept(hist,extra,titled,edit(extra,d=>{d.title=titled.title;})); // new y isn't a peer edit
  for(const [mine,peer] of [[bullet,bubble],[edit(bullet,d=>{d.rows[0].actual=7;}),edit(bullet,d=>{d.rows[1].target=8;})]]){
    io.start(peer);const pinned=io.current();await assert.rejects(saveJoinedChange(item(hist,1),body(mine)),WorkConflict);
    assert.deepEqual(io.calls,["read"]);assert.equal(io.current(),pinned);
  }
});
