import { appendMatrixParticipant, appendRankingParticipant, confirmsRankingParticipant, type ParticipantAdd } from "../../../shared/participant-add";
import {participantRecipeSource,type ParticipantRecipeSource} from "./participant-recipe-source";
import { sameBenchmarkParticipant } from "../../../shared/benchmark-participant";
import { sameDocumentValue } from "../../../shared/document-json";
import { pinWorkDestination } from "../work-session-headers";
import { updateBoardDataset } from "../leaderboard-store";
import type { StudioRankingEditor, ScopedRankingWrite } from "./_ranking/studio-ranking-editor";
import type { MatrixSession } from "./_matrix/studio-matrix-session";

export interface ParticipantAddTarget {
  kind:"ranking"|"matrix"; title:string; metric?:string; columns?:string[]; recipes?:ParticipantRecipeSource;
  save:(step:ParticipantAdd,stillOpen:()=>boolean)=>Promise<string>;
}
/** From this point a write may have reached storage. Reopening or a new click is never an automatic retry. */
export class ParticipantReceiptUnclear extends Error {}
const other="原工作库、作品或保存版本已变化。请保留输入，核对后重新打开。";
function check(ok:boolean) {if(!ok)throw new Error(other);}
export function rankingParticipantTarget(editor:StudioRankingEditor,withRecipes=false):ParticipantAddTarget {
  const board=editor.activeBoard,snapshot=editor.currentDataset(),scope=editor.numberScope(),binding=pinWorkDestination(scope?.library);
  check(binding() && !editor.hasUnsavedData() && !editor.hasPendingWrites());
  if(snapshot.models.some(r=>!r.rowId))throw new TypeError("旧榜单尚无完整稳定行标识，请先保存至工作库再添加；不会自动修改旧行。");
  const action:ScopedRankingWrite<ParticipantAdd>|undefined=scope?{target:scope}:undefined;
  const recipes=withRecipes&&scope&&scope.version>0?participantRecipeSource(scope.library,snapshot.models,()=>{
    const actual=editor.numberScope();check(binding()&&!!actual&&actual.id===scope.id&&actual.version===scope.version&&actual.library===scope.library&&
      !editor.hasPendingWrites()&&!editor.hasUnsavedData()&&sameDocumentValue(editor.currentDataset(),snapshot));
  }):undefined;
  let sent=false;
  return {kind:"ranking",title:snapshot.title,metric:snapshot.metric,...(recipes&&{recipes}),async save(step,stillOpen){
    if(sent)throw new ParticipantReceiptUnclear("这次添加已送出，请按原行标识核对；不会再次提交。");
    check(stillOpen() && binding() && !editor.hasUnsavedData() && !editor.hasPendingWrites() && sameDocumentValue(editor.currentDataset(),snapshot));
    const after=appendRankingParticipant(snapshot,step); // validate before authorizing this one dispatch
    if(action && scope){
      const current=editor.numberScope();
      check(!!current && current.id===scope.id && current.library===scope.library && current.version===scope.version);
      sent=true;
      try {
        const result=await editor.commitParticipantAdd(step,action,()=>stillOpen()&&binding());
        if(result!=="saved"||!confirmsRankingParticipant(action.edit?.after.models.find(r=>r.rowId===step.rowId),step))throw new Error("没有读到匹配的原行回执。");
      }catch(e){throw new ParticipantReceiptUnclear((e instanceof Error?e.message:"保存未核实。")+" 请核对原行；不会重复添加。");}
    }else{
      let failed="";sent=true;
      const result=await editor.write(board.id,state=>{
        const live=state.boards.find(b=>b.id===board.id);
        check(stillOpen() && binding() && state.activeId===board.id && !!live && sameDocumentValue(live.dataset,snapshot));
        return updateBoardDataset(state,board.id,after,new Date().toISOString());
      },m=>{failed=m;});
      const saved=result?.boards.find(b=>b.id===board.id)?.dataset;
      if(!saved||!confirmsRankingParticipant(saved.models.find(r=>r.rowId===step.rowId),step))throw new ParticipantReceiptUnclear(failed||"没有核实原榜单的新增行；请核对，不重复添加。");
      editor.undo.record(board.id,[{before:snapshot,after:saved}]);
    }
    return "已核实新增参评行："+step.participant.displayName+"。";
  }};
}
export function matrixParticipantTarget(session:MatrixSession,withRecipes=false):ParticipantAddTarget {
  const base=session.currentDraft(),j=session.joined,slot=session.slotGeneration.current,id=session.draftId,version=j?.version;
  const binding=pinWorkDestination(j?.library),owner=()=>binding() && session.slotGeneration.current===slot && (!j||j.id===id);
  const pinned=()=>check(owner() && (!j||j.version===version));
  pinned();if(j && (!version || version<1))throw new Error("请先确认并保存这份矩阵，再添加参评配置。");
  check(session.saveStatus.state==="saved" && !session.saved.issue && base===session.saved.draft);
  if(base.spec.kind!=="matrix"||base.boxTransfer||base.intervalTransfer||!base.rowIds||base.rowIds.length!==base.spec.rows.length)throw new TypeError("此入口仅用于已有稳定行标识的普通矩阵；请先将矩阵保存到已加入的工作库。");
  const recipes=withRecipes&&j&&!base.fixedSideOrigin&&!base.gainOrigin?participantRecipeSource(j.library,base.spec.rows.map((r,i)=>({...r,rowId:base.rowIds![i]})),()=>{
    pinned();check(session.currentDraft()===base&&session.saveStatus.state==="saved"&&!session.saved.issue);
  }):undefined;
  let sent=false;
  return {kind:"matrix",title:base.spec.title,...(recipes&&{recipes}),columns:base.spec.measures.map(m=>m.label+(m.unit?"（登记单位："+m.unit+"）":"")),async save(step,stillOpen){
    if(sent)throw new ParticipantReceiptUnclear("这次添加已送出，请先核对原矩阵。");
    pinned();check(stillOpen() && session.currentDraft()===base);const next=appendMatrixParticipant(base,step);sent=true;
    let ok=false;
    try{ok=await session.commitDraft(next,()=>{check(stillOpen());pinned();});}catch(e){throw new ParticipantReceiptUnclear(e instanceof Error?e.message:"原矩阵的保存回执不明。");}
    if(!ok||!owner())throw new ParticipantReceiptUnclear("未核实原矩阵的新增行；请保留输入并核对原矩阵，不重复添加。");
    const saved=session.currentDraft(),i=saved.rowIds?.indexOf(step.rowId)??-1,row=saved.spec.rows[i];
    if(i<0||!row||!sameBenchmarkParticipant(row.participant,step.participant)||row.values.some(v=>v!==null)||
      saved.spec.measures.some((_,k)=>(saved.appearance.participation[k]?.includes(i)??true)!==step.enrolled.includes(k)))
      throw new ParticipantReceiptUnclear("回读的参评配置、原值或名单与本次输入不同，未确认。");
    return "已核实新增参评行："+step.participant.displayName+"；各项原值仍为缺测。";
  }};
}
