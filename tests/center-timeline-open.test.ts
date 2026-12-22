import assert from "node:assert/strict";
import { test } from "node:test";
import { CenterTimelineRequired,isCenterTimelineDenied,verifyCenterTimeline } from "../src/app/builder/studio/center-timeline-open";
import { planTimelineSnapshotCodec,serializeTimelineSnapshotCodec } from "../src/shared/matrix-timeline-snapshot";
import type { WorkSummary } from "../src/shared/work-library";
const raw=JSON.stringify({kind:"line",title:"合成",description:"作者",source:"合成",referenceUrl:"#",
  x:{label:"时刻",format:"date",scale:"linear",better:"higher",reversed:false},
  y:{label:"原值",format:"number",scale:"linear",better:"lower",reversed:false},
  points:[{name:"甲",provider:"合成",series:"A",x:0,y:0}]});
const wire=serializeTimelineSnapshotCodec(planTimelineSnapshotCodec(raw,0,(axis,i)=>axis+"-"+i));
test("private timeline Work Center only hands off exact active version and explicit marked URL",async()=>{
  const library="synth-library",id="synth-timeline";
  const target:WorkSummary={id,kind:"matrix",version:1,title:"合成",updatedAt:"2026-12-22T00:00:00Z",lastOpened:null,count:1,trashed:false};
  const calls:string[]=[];let version=1,joined=library,selected=true,race=false;
  const api={library:()=>joined,list:async()=>{calls.push("directory");return [{...target,version}];},
    read:async()=>{calls.push("private-read");const item={id,version,body:{id,kind:"matrix" as const,document:wire}};
      if(race)version+=1;return item;}};
  assert.equal(isCenterTimelineDenied(new Error("请求未完成：PRIVATE_TIMELINE_WORK_REQUIRED")),true);
  assert.equal(isCenterTimelineDenied(new CenterTimelineRequired()),true);
  assert.equal(isCenterTimelineDenied(new Error("other")),false);
  joined="other";await assert.rejects(()=>verifyCenterTimeline(library,target,()=>selected,api),/工作库/);
  assert.deepEqual(calls,[]);joined=library;
  selected=false;await assert.rejects(()=>verifyCenterTimeline(library,target,()=>selected,api),/选择/);
  assert.deepEqual(calls,[]);selected=true;
  assert.deepEqual(await verifyCenterTimeline(library,target,()=>selected,api),{id,library,version:1,href:"/builder/studio?open="+id+"&protected=timeline"});
  assert.deepEqual(calls.splice(0),["directory","private-read","directory"]);
  race=true;await assert.rejects(()=>verifyCenterTimeline(library,target,()=>selected,api),/版本/);
  assert.deepEqual(calls,["directory","private-read","directory"]);
});
