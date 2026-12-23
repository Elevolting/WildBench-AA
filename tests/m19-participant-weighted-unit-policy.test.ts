import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { readMatrixFile, serializeMatrixFile, type MatrixDraft } from "../src/shared/matrix-document";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import { matrixPublication } from "../src/shared/matrix-scoring";
import { combinationMatrixBody, frozenCombinationMatrixMatchesSource, projectCombinationMatrix } from "../src/shared/participant-matrix-publication";
import { matrixScoreBreakdown } from "../src/app/builder/studio/_matrix/matrix-score-breakdown";
import { matrixWeightTrial } from "../src/app/builder/studio/_matrix/matrix-weight-trial";
import { fixture } from "./m19-combination-gain-fixture";

const view=defaultMatrixPresentation("table");
const H=(s:string)=>createHash("sha256").update(s).digest("hex");
function body(units:(string|undefined)[],values:number[][],opts:{typed?:boolean;three?:boolean}={}):MatrixDraft {
  const actors=opts.three?[fixture.entrants.A,fixture.entrants.HA,fixture.entrants.HB]:[fixture.entrants.HA,fixture.entrants.HB];
  const d=readMatrixFile(JSON.stringify({kind:"matrix",title:"合成三代顺序",description:"单位计分与参评名单",source:"合成",referenceUrl:"#",
    measures:units.map((unit,i)=>({label:i?"吞吐":"质量",unit,format:"number",scale:"linear",better:"higher",reversed:false})),
    rows:actors.map((p,i)=>({name:"同名",provider:"合成",group:"组",...(opts.typed===false?{}:{participant:p}),values:values[i]}))}));
  return readMatrixFile(serializeMatrixFile({...d,rowIds:opts.three?["r-A","r-HA","r-HB"]:["r-HA","r-HB"],columnIds:["quality","rate"],
    weights:[50,50],sortByWeighted:true,presentation:view,appearance:{...d.appearance,...(opts.three?{participation:{1:[1,2]}}:{})},artwork:{logos:[],entries:[]}}));
}
const scores=(d:MatrixDraft)=>matrixPublication(d,view).rankedRows.map(r=>[d.rowIds![r.originalIndex],r.weightedScore]);

test("typed scores do not average unlike or undeclared units; changing the scale of an equivalent input does not change the index",()=>{
  const values=[[90,1],[80,2]],typed=body(["分","token/s"],values);
  for(const d of [typed,body(["分","token/min"],[[90,60],[80,120]]),body(["分",undefined],values),body([undefined,undefined],values)]) {
    const before=serializeMatrixFile(d),p=matrixPublication(d,view);
    assert.equal(p.isNormalizedWeighted,true);assert.match(p.weightedUnitNote!,/不做单位换算/);
    assert.deepEqual(scores(d),[["r-HA",50],["r-HB",50]]);
    assert.equal(serializeMatrixFile(d),before);
  }
  // Matching explicit units: raw same-format aggregation survives. Zero weight and
  // metadata columns must not force normalization or relabel the remaining metric.
  assert.deepEqual(scores(body(["分","分"],values)),[["r-HA",45.5],["r-HB",41]]);
  for(const d of [{...typed,weights:[100,0]},
    {...typed,spec:{...typed.spec,measures:typed.spec.measures.map((m,i)=>i?{...m,role:"sample-count" as const}:m)}}]){
    const p=matrixPublication(d,view);assert.equal(p.isNormalizedWeighted,false);assert.equal(p.weightedUnitNote,undefined);
    assert.deepEqual(scores(d),[["r-HA",90],["r-HB",80]]);
  }
  assert.deepEqual(scores(body(["分","token/s"],values,{typed:false})),[["r-HA",45.5],["r-HB",41]]);
  assert.equal(matrixPublication(typed,view,"historical").isNormalizedWeighted,false);
});

test("weight trial and contribution breakdown explain that same current index without converting the saved raw inputs",()=>{
  const d=body(["分","token/s"],[[90,1],[80,2]]),before=serializeMatrixFile(d),p=matrixPublication(d,view),target=p.rankedRows[0];
  assert.deepEqual(matrixScoreBreakdown(p,target)?.columns.map(c=>[c.raw,c.normalized,c.contribution]),[[90,100,50],[1,0,0]]);
  const trial=matrixWeightTrial({draft:d,presentation:view,publication:p},1,0,[target]);
  assert.ok(trial);assert.deepEqual([trial.normalizedBefore,trial.normalizedAfter,trial.items[0].before.score,trial.items[0].after.score],[true,false,50,90]);
  assert.equal(serializeMatrixFile(d),before);
});

test("schema6 only creates today's order; exact consent/revision may read either real older frozen order, never another permutation",()=>{
  const d=body(["分","token/s"],[[0,1000],[90,1],[70,2]],{three:true}),wire=serializeMatrixFile(d),current=projectCombinationMatrix(wire,false);
  assert.deepEqual(current.rows.map(r=>r.id),["p3","p2","p1"]);
  assert.deepEqual(current.rows[2].cells[1],{state:"not-entered",value:null,rank:null});
  assert.equal(d.spec.rows[0].values[1],1000);
  const frozen=(ids:readonly string[])=>combinationMatrixBody({...current,rows:ids.map(id=>current.rows.find(r=>r.id===id)!)});
  const anchors=[
    [["p1","p2","p3"],"a995f94bbcaec1c0cd87f02f40e9f226076a0b74ed0e51226abee3cc032c74e4"],
    [["p2","p3","p1"],"5e609db520d82e04436c546c72b7096aeaf9d604eabbd536eaa8571574524de9"],
    [["p3","p2","p1"],"a030d48a0898481ac8a8c77e716d8db61c9339ab57452ae9f7eadcc14566206f"],
  ] as const;
  for(const [ids,sha] of anchors){
    const artifact=frozen(ids);assert.equal(H(artifact),sha);
    assert.equal(frozenCombinationMatrixMatchesSource(wire,artifact,false),true);
    assert.equal(frozenCombinationMatrixMatchesSource(wire,artifact,true),false);
    assert.equal(frozenCombinationMatrixMatchesSource(serializeMatrixFile({...d,spec:{...d.spec,title:"不同原修订"}}),artifact,false),false);
  }
  assert.equal(frozenCombinationMatrixMatchesSource(wire,frozen(["p2","p1","p3"]),false),false);
});
