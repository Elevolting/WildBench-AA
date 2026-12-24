/* eslint-disable @typescript-eslint/no-require-imports -- This standalone CommonJS test uses require.extensions to load the real TypeScript transport. */
// Run from the repository root: node --test tests/m19-participant-add-matrix-cas.test.cjs
// Real session persistence/transport through the app; synthetic transport responses only. No files, network or real library.
const {test}=require("node:test"), assert=require("node:assert/strict"), path=require("node:path"), fs=require("node:fs"), ts=require("typescript");
if(!require.extensions[".tsx"]){
  require.extensions[".ts"]=require.extensions[".tsx"]=(mod,file)=>mod._compile(ts.transpileModule(fs.readFileSync(file,"utf8"),{fileName:file,
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText,file);
  require.extensions[".css"]=mod=>{mod.exports={};};
}
const root=process.cwd(),get=p=>require(path.resolve(root,p));
const {JoinedMatrices}=get("src/app/builder/studio/_matrix/joined-matrices.ts"),
  {matrixParticipantTarget,ParticipantReceiptUnclear}=get("src/app/builder/studio/participant-add-target.ts"),
  {bindLibrary}=get("src/app/builder/work-session-headers.ts"),{normalizeDocument}=get("src/shared/work-items.ts"),
  {readMatrixFile,serializeMatrixFile}=get("src/shared/matrix-document.ts"),{defaultMatrixPresentation}=get("src/shared/matrix-presentation.ts");
const id="synthetic-matrix",A="synthetic-library-A",B="synthetic-library-B";
const m={kind:"model",catalogId:"fixture:a",name:"同名",provider:"合成",role:"主答",version:null,endpoint:null,effort:"low",serviceTier:null,configuration:null};
const step={rowId:"new-entry",participant:{schema:1,id:"synthetic-participant",displayName:"同名",mode:"solo",members:[m]},enrolled:[0],score:null};
function savedItem(){
  const spec={kind:"matrix",title:"合成表",description:"合成",source:"合成",referenceUrl:"#",
    measures:[{label:"得分",format:"number",better:"higher",scale:"linear",reversed:false}],rows:[{name:"同名",provider:"合成",group:"合成",values:[0]}]};
  const base={...readMatrixFile(JSON.stringify(spec)),rowIds:["s-a"],columnIds:["q"],presentation:defaultMatrixPresentation("table"),artwork:{entries:[],logos:[]}};
  return {id,version:1,body:{id,kind:"matrix",document:normalizeDocument("matrix",serializeMatrixFile(base))}};
}
test("one pinned participant: send the original v1 once, or do not mutate a new head, owner or late staging result",async()=>{
  const normalFetch=global.fetch;const stage=get("src/app/builder/studio/stage-upload.ts"),normalStage=stage.stagePayload;
  try{
    for(const mode of ["ok","aba-on-read","new-v-same-document","changed-body-same-v","aba-after-stage","lost-response","wrong-receipt","http-conflict"]){
      bindLibrary(A);const item=savedItem();let head=structuredClone(item),puts=[],reads=0,stages=0;
      const j=new JoinedMatrices(A,[],item),initial=j.saved;let displayed=initial.draft;
      const state={joined:j,draftId:id,slotGeneration:{current:0},saved:initial,currentDraft:()=>displayed,saveStatus:{state:"saved"},
        commitDraft:async(next,guard)=>{guard();displayed=(await j.save(id,displayed,j.prepare(next),undefined,undefined,guard)).draft;return true;}};
      const turn=()=>{bindLibrary(B);bindLibrary(A);},res=(o,status=200)=>({ok:status>=200&&status<300,status,json:async()=>o});
      stage.stagePayload=async(...args)=>{stages++;const v=await normalStage(...args);if(mode==="aba-after-stage")turn();return v;};
      global.fetch=async(_url,opts)=>{
        assert.equal(opts.headers["X-WildBench-Library"],A);
        if(opts.method==="GET"){reads++;if(mode==="aba-on-read")turn();
          if(mode==="new-v-same-document")head={...head,version:2};
          if(mode==="changed-body-same-v")head={...head,body:{...head.body,document:head.body.document.replace("合成表","并发合成表")}};
          return res(head);
        }
        assert.equal(opts.method,"PUT");const b=JSON.parse(opts.body);puts.push(b.baseVersion);
        assert.equal(b.baseVersion,1);assert.ok(b.operationId);if(mode==="http-conflict")return res({error:"VERSION_CONFLICT"},409);
        head={id,version:2,body:b.body};if(mode==="lost-response")throw new Error("synthetic lost acknowledgement");
        return res({snapshot:mode==="wrong-receipt"?{...head,version:3}:head});
      };
      const target=matrixParticipantTarget(state);
      if(mode==="ok"){
        assert.match(await target.save(step,()=>true),/已核实/);assert.deepEqual(puts,[1]);assert.equal(j.version,2);assert.equal(j.canUndo,true);
        assert.deepEqual(j.saved.draft.rowIds,["s-a","new-entry"]);assert.deepEqual(j.saved.draft.spec.rows.map(r=>r.values),[[0],[null]]);
      }else{
        await assert.rejects(target.save(step,()=>true),ParticipantReceiptUnclear);
        await assert.rejects(target.save(step,()=>true),ParticipantReceiptUnclear);
        assert.equal(j.version,1);assert.equal(j.canUndo,false);
        assert.deepEqual(puts,["lost-response","wrong-receipt","http-conflict"].includes(mode)?[1]:[],mode);
        if(mode==="aba-after-stage")assert.equal(stages,1);
      }
      assert.equal(reads,1,mode);
    }
  }finally{global.fetch=normalFetch;stage.stagePayload=normalStage;bindLibrary();}
});
