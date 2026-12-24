import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readBenchmarkParticipant } from "../src/shared/benchmark-participant";
import { fixture } from "./m19-combination-gain-fixture";
import { readDataset } from "../src/shared/ranking";
import { fixedRankingSource } from "../src/shared/participant-fixed-source";
import { gainOptions, rankGainInput } from "../src/shared/participant-gain-source";
import { readGainClaim, gainBetween, type GainOption } from "../src/shared/participant-gain";
import { writeGainSheet, readGainSheet } from "../src/shared/participant-gain-file";
import { GainFigure } from "../src/app/builder/studio/participant-gain-figure";
async function render(base:number,combination:number){
 const participants=[fixture.entrants.A,fixture.entrants.HA].map(p=>readBenchmarkParticipant(p));
 const rows=participants.map((p,i)=>({rowId:"r"+i,name:"合成",provider:"合成",publicApi:null,score:i?combination:base,cost:null,participant:p}));
 const draft=readDataset(JSON.stringify({title:"差值精度",metric:"得分",source:"合成",sourceUrl:"#",models:rows}));
 const pin={library:"synthetic",id:"proof",kind:"ranking" as const,version:1};
 const options=await gainOptions(rankGainInput(fixedRankingSource(draft,pin),draft),async s=>createHash("sha256").update(s).digest("hex"));
 const [a,b]=options,claim=(o:GainOption)=>readGainClaim({level:"author",record:{...o.record,value:o.value},assay:{benchmark:"合成",version:"v1",split:"test",taskSet:"same",samples:"same",sampleCount:10,metric:"得分",unit:"分",better:"higher",aggregation:"mean",protocol:"same",quantity:"score"},measurementRef:"合成测次"+o.record.run,scope:"result"});
 const l=claim(a),r=claim(b),result=gainBetween(a,b,l,r);assert.equal(result.kind,"delta");if(result.kind!=="delta")throw Error("must compare");
 const before=writeGainSheet({title:"合成",baseline:l,combination:r},options),original=JSON.stringify(result);
 const html=renderToStaticMarkup(createElement(GainFigure,{title:"合成",left:a,right:b,result}));
 assert.equal(JSON.stringify(result),original);assert.equal(writeGainSheet({title:"合成",baseline:l,combination:r},options),before);assert.deepEqual(readGainSheet(before,options).result,result);
 return {html,result};
}
test("same real author-declared gain shows canonical decimal difference and approximate ratio without altering frozen numeric protocol",async()=>{
 const {html,result}=await render(0.2,0.3);assert.equal(result.delta,0.3-0.2);assert.match(html,/\+0\.1 分/);assert.match(html,/约 \+50%/);assert.doesNotMatch(html,/0\.09999999999999998|49\.999999999999986/);
 const adjacent=await render(0.7,0.7000000000000001);assert.match(adjacent.html,/\+1e-16 分/);assert.match(adjacent.html,/约 \+1\.42857142857e-14%/);assert.doesNotMatch(adjacent.html,/1\.58603289232e-14/);
 const tiny=await render(0,1e-12);assert.match(tiny.html,/\+1e-12 分/);assert.match(tiny.html,/基线为 0，不作除法/);
});
