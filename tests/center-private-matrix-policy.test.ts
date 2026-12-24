import assert from "node:assert/strict";
import {test} from "node:test";
import type {Item} from "../src/shared/work-items";
import {ordinaryCenterItem} from "../src/app/builder/studio/center-studio-open";
import {projectWorkPortableEntry} from "../src/app/builder/studio/work-portable-export";
import {isCenterPrivateMatrixText} from "../src/app/builder/studio/center-private-matrix-policy";
test("ordinary work center and portable export fail closed on all dedicated private matrix markers",()=>{
 for(const [type,version] of [["matrix",3],["wildbench-timeline-snapshot",1],["wildbench-linked-matrix-work",1],["wildbench-calibration-snapshot",1],["wildbench-protected-paired-matrix",1],["wildbench-quarter-snapshot",1],["wildbench-raw-metric-matrix-work",1],["wildbench-benchmark-edition-matrix-work",1],["wildbench-personality-matrix-work",1]]){
  const item:Item={id:"synth",version:1,body:{id:"synth",kind:"matrix",document:JSON.stringify({type,version,privateOrigin:{sensitive:true}})}};
  assert.equal(isCenterPrivateMatrixText(item.body.document),true);
  assert.equal(ordinaryCenterItem(item),null);
  assert.throws(()=>projectWorkPortableEntry(item),/受保护原值作品/);
 }
 const ordinary:Item={id:"synth",version:1,body:{id:"synth",kind:"matrix",document:'{"type":"wildbench-matrix","version":1}'}};
 assert.equal(ordinaryCenterItem(ordinary),ordinary);
 assert.equal(projectWorkPortableEntry(ordinary).entry,ordinary);
});
