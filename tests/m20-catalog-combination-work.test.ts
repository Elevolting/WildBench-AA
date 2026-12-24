import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {MODEL_CATEGORIES} from "../src/shared/catalog/model-preset-catalog";
import {selectedParticipantMember} from "../src/app/builder/_catalog/participant-member";
import {astraReferenceForCard} from "../src/shared/catalog/astra-standard-observations";
import {combinationObservationsForCard} from "../src/shared/catalog/public-combination-observations";
import {appendRankingParticipant} from "../src/shared/participant-add";
import {benchmarkParticipantKey,readBenchmarkParticipant} from "../src/shared/benchmark-participant";
import {readDataset} from "../src/shared/ranking";
import {manualSource} from "../src/shared/score-measurement";
import {WorkStore} from "../src/backend/work-library/store";
import {libraryIdentity} from "../src/backend/work-library/identity";
import {gainOptions,rankGainInput} from "../src/shared/participant-gain-source";
import {gainBetween,readGainClaim} from "../src/shared/participant-gain";
import {fixedRankingSource} from "../src/shared/participant-fixed-source";
import {projectFixedCopy} from "../src/shared/participant-fixed-copy";
import {readMatrixFile,serializeMatrixFile} from "../src/shared/matrix-document";
import {projectCombinationRanking,combinationRankingBody} from "../src/shared/participant-ranking-publication";
import {applyAppearance,originalAppearance} from "../src/app/builder/studio/_ranking/ranking-appearance";
import {figurePresets,withFigureFrame} from "../src/shared/figure-style";
import {framePresets} from "../src/shared/figure-frame";
import {createApi} from "../src/backend/api";
import {combinationPublicationClient} from "../src/app/builder/studio/combination-publication-client";
import {bindLibrary} from "../src/app/builder/work-session-headers";
import {apiPrefix} from "../src/shared/import-api";
import type {WorkSummary} from "../src/shared/work-library";

test("real catalog evidence -> synthetic authored combinations -> frozen work, comparison and safe publication projection", async t=>{
  const language=MODEL_CATEGORIES.find(c=>c.id==="language")!,
    family=language.models.find(m=>m.id==="effort-family:openai/gpt 6.3 astra")!,
    harness=MODEL_CATEGORIES.find(c=>c.id==="harness")!.models.find(m=>m.id==="OpenAI:Codex")!;
  const max=family.family!.variants.find(m=>m.id.endsWith("-max"))!, mode=family.family!.variants.find(m=>m.id.endsWith("-persistent"))!;
  assert.equal(astraReferenceForCard("language",family,max.id)?.observations[0].index,61);
  assert.equal(astraReferenceForCard("language",family,mode.id)?.observations[0].index,null);
  assert.equal(combinationObservationsForCard(max).length,1);assert.equal(combinationObservationsForCard(mode).length,0);
  const source={...selectedParticipantMember(harness,{category:"harness",effort:null}),role:"执行"};
  const selected=(model:typeof max,effort:string,id:string)=>readBenchmarkParticipant({
    schema:1,id,displayName:"同名合成配置",mode:"sequence",members:[source,{...selectedParticipantMember(model,{category:"language",effort}),role:"生成"}],
  });
  const p=selected(max,"max","synth-entry-max"),q=selected(mode,"persistent","synth-entry-mode");
  const old=readDataset(JSON.stringify({title:"M20 合成组合榜（非公开测量）",metric:"合成得分",source:"合成回归",sourceUrl:"#",
    models:[{rowId:"old",name:"原手改行",provider:"合成机构",score:7,cost:null,publicApi:null}]}));
  const oldText=JSON.stringify(old);
  const once=appendRankingParticipant(old,{rowId:"synth-max",participant:p,score:0,enrolled:[]});
  assert.throws(()=>appendRankingParticipant(once,{rowId:"synth-mode",participant:q,score:null,enrolled:[]}),/缺分/);
  const ds=appendRankingParticipant(once,{rowId:"synth-mode",participant:q,score:2.125,enrolled:[]});
  assert.equal(JSON.stringify(old),oldText);
  assert.notEqual(benchmarkParticipantKey(p),benchmarkParticipantKey(q));
  for(const row of ds.models.slice(1)){
    assert.equal(row.originalMeasurement?.source,manualSource);
    assert.equal(row.originalMeasurement?.sourceUrl,"#");
    assert.equal(row.originalMeasurement?.evaluation,undefined);
    assert.equal(row.cost,null);
  }
  const dir=mkdtempSync(join(tmpdir(),"m20-catalog-work-"));let store=new WorkStore(dir);
  t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
  const library=libraryIdentity(store).id, id="m20-synthetic";
  const board={id,updatedAt:"2026-12-23T16:53:00.000Z",dataset:ds,customColors:{}};
  store.save({id,baseVersion:0,operationId:"m20-seed",body:JSON.parse(JSON.stringify(board))});
  const pin=fixedRankingSource(ds,{id,kind:"ranking",library,version:1});
  const hashes=new Map(pin.roster.map(r=>{const k=benchmarkParticipantKey(r.participant);return [k,createHash("sha256").update(k).digest("hex")];}));
  const fixed=projectFixedCopy(pin,{anchorRowId:"synth-max",slot:0,columnId:"score",picks:[]},"合成固定侧","a".repeat(64),hashes);
  assert.deepEqual(fixed.spec.rows.map(r=>r.values[0]),[0,2.125]);
  const before=serializeMatrixFile(fixed);
  const copy=readMatrixFile(before);
  assert.deepEqual(copy.spec.rows.map(r=>r.participant?.members[1].effort),["max","persistent"]);
  assert.equal(copy.fixedSideOrigin?.source.version,1);
  store.close();store=new WorkStore(dir);
  assert.equal(libraryIdentity(store).id,library);
  const cold=store.get(id)!;
  assert.equal(cold.version,1);
  assert.deepEqual((cold.body as unknown as typeof board).dataset,ds);
  const publicWire=combinationRankingBody(projectCombinationRanking(JSON.parse(JSON.stringify(cold.body)),true));
  assert.doesNotMatch(publicWire,/aa-20261216|synth-entry|synth-max|catalogId|artificialanalysis\.ai|sampleRef/);
  assert.equal(store.history(id).length,1);

  // The very same catalogue-selected manuscript continues through the actual
  // appearance merge, frame, view switch, local durable revision and confirmed
  // local publication client. No live or user library is used.
  const originalBoard=(cold.body as unknown as typeof board);
  const appearance=originalAppearance(originalBoard);
  const figureStyle=withFigureFrame(figurePresets[2].style,framePresets[1].frame);
  const state={activeId:id,boards:[originalBoard]};
  const next=applyAppearance(state,{...appearance,
    presentation:{...appearance.presentation,theme:"warm",orientation:"horizontal",previewWidth:"780",
      figureStyle,watermarkText:"合成私有外观",comparison:{left:"synth-max",right:"synth-mode"}},
    preview:{view:"lollipop",scoreSuffix:" 分"},
  },"2026-12-23T17:12:00.000Z").boards[0];
  assert.deepEqual(next.dataset.models,ds.models);
  assert.equal(next.dataset.studioPreview?.view,"lollipop");
  assert.ok(next.studioPresentation?.figureStyle?.frame);
  store.save({id,baseVersion:1,operationId:"m20-style",body:JSON.parse(JSON.stringify(next))});
  store.close();store=new WorkStore(dir);
  const revision=store.get(id)!;
  assert.equal(revision.version,2);
  assert.deepEqual((revision.body as unknown as typeof next).dataset.models,ds.models);
  assert.deepEqual((revision.body as unknown as typeof next).studioPresentation,next.studioPresentation);
  assert.equal((store.history(id).find(r=>r.version===1)?.body as unknown as typeof board).dataset.studioPreview,undefined);

  const api=createApi({version:"test",buildId:"m20-real-source-style"},store);
  const oldFetch=globalThis.fetch,oldStorage=Object.getOwnPropertyDescriptor(globalThis,"localStorage");
  const markers=new Map<string,string>(),methods:string[]=[];
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{
    getItem:(k:string)=>markers.get(k)??null,setItem:(k:string,v:string)=>markers.set(k,v),removeItem:(k:string)=>markers.delete(k),
  }});
  bindLibrary(library);
  t.after(()=>{bindLibrary();globalThis.fetch=oldFetch;
    if(oldStorage)Object.defineProperty(globalThis,"localStorage",oldStorage);else Reflect.deleteProperty(globalThis,"localStorage");
  });
  let loseOnce=true;
  globalThis.fetch=async(input,init)=>{
    const url=new URL(String(input),"http://127.0.0.1");
    assert.ok(url.pathname.startsWith(apiPrefix));url.pathname=url.pathname.slice(apiPrefix.length);
    const method=init?.method??"GET";methods.push(method);
    assert.equal(new Headers(init?.headers).get("X-WildBench-Library"),library);
    const res=await api.request(url,init);
    assert.equal(res.ok,true, String(res.status)+" "+await res.clone().text());
    if(method==="POST"&&loseOnce){loseOnce=false;assert.equal(res.status,200);throw new Error("合成回执丢失");}
    return res;
  };
  const target:WorkSummary={id,kind:"ranking",title:ds.title,updatedAt:next.updatedAt,version:2,count:3,trashed:false,lastOpened:null};
  const client=combinationPublicationClient(library,target,()=>true);
  const preview=await client.preview(true);
  assert.equal(methods.every(m=>m==="GET"),true);
  assert.deepEqual(preview.snapshot.citations,[]);
  assert.equal(store.history(id).length,2);
  assert.deepEqual(preview.snapshot.pk,{left:"p2",right:"p3"});
  const published=await client.save(preview);
  assert.equal(methods.filter(m=>m==="POST").length,1);
  assert.equal(markers.size,0);
  assert.equal((await client.read(2)).digest,published.digest);
  if(published.snapshot.kind!=="ranking")throw new Error("unexpected publication kind");
  assert.deepEqual(published.snapshot.rows.map(r=>r.value),[7,2.125,0]);
  const projected=JSON.stringify(published.snapshot);
  assert.doesNotMatch(projected,/合成私有外观|figureStyle|frame|catalogId|aa-20261216|artificialanalysis\.ai|synth-entry|sampleRef/);
  assert.equal(store.history(id).length,2);
  assert.deepEqual((store.get(id)!.body as unknown as typeof next).dataset.models,ds.models);
});

test("a current public catalogue reference cannot make an authored solo-to-combination gain independently measured",async()=>{
  const language=MODEL_CATEGORIES.find(c=>c.id==="language")!;
  const family=language.models.find(m=>m.id==="effort-family:openai/gpt 6.3 astra")!;
  const max=family.family!.variants.find(m=>m.id.endsWith("-max"))!;
  const persistent=family.family!.variants.find(m=>m.id.endsWith("-persistent"))!;
  const harness=MODEL_CATEGORIES.find(c=>c.id==="harness")!.models.find(m=>m.id==="OpenAI:Codex")!;
  const m={...selectedParticipantMember(max,{category:"language",effort:"max"}),role:"生成"};
  const alternate={...selectedParticipantMember(persistent,{category:"language",effort:"persistent"}),role:"生成"};
  const h={...selectedParticipantMember(harness,{category:"harness",effort:null}),role:"执行"};
  const participant=(id:string,mode:"solo"|"sequence",members:typeof m[])=>readBenchmarkParticipant({schema:1,id,displayName:"同名合成",mode,members});
  const base=participant("solo-max","solo",[m]),combo=participant("combined-max","sequence",[h,m]),
    other=participant("combined-persistent","sequence",[h,alternate]);
  let ds=readDataset(JSON.stringify({title:"合成增益边界（非实际测量）",metric:"合成分数",source:"合成输入",sourceUrl:"#",models:[{rowId:"ordinary",name:"原稿",provider:"合成",score:7,cost:null,publicApi:null}]}));
  for(const [rowId,p,score] of [["solo",base,0],["combo",combo,2.125],["other",other,5]] as const)
    ds=appendRankingParticipant(ds,{rowId,participant:p,score,enrolled:[]});
  const source=fixedRankingSource(readDataset(JSON.stringify(ds)),{kind:"ranking",library:"synthetic-m20",id:"gain-manual",version:1});
  const options=await gainOptions(rankGainInput(source,ds),async text=>createHash("sha256").update(text).digest("hex"));
  const [a,b,c]=options;
  assert.deepEqual(options.map(o=>[o.value,o.original,o.existingAssay]),[[0,0,undefined],[2.125,2.125,undefined],[5,5,undefined]]);
  assert.deepEqual(gainBetween(a,b),{kind:"blocked",reason:"undeclared"});
  assert.deepEqual(gainBetween(a,c),{kind:"blocked",reason:"member"});
  const claim=(o:typeof a)=>readGainClaim({level:"author",record:{...o.record,value:o.value},measurementRef:"合成作者登记 "+o.record.row,scope:"result",
    assay:{benchmark:"合成基准",version:"synthetic-v1",split:"完整",taskSet:"合成任务",samples:"合成样本",sampleCount:2,metric:"合成分数",unit:"分",better:"higher",aggregation:"逐题合成平均",protocol:"合成同口径",quantity:"score"}});
  const result=gainBetween(a,b,claim(a),claim(b));
  assert.equal(result.kind,"delta");
  if(result.kind!=="delta")throw new Error("expected author difference");
  assert.deepEqual([result.delta,result.relativePercent,result.level],[2.125,null,"author"]);
  assert.equal(gainBetween(a,c,claim(a),claim(c)).kind,"blocked");
});
