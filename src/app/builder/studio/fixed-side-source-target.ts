import { fixedMatrixSource,fixedRankingSource } from "../../../shared/participant-fixed-source";
import type {FixedSource} from "../../../shared/participant-fixed-side";
import { pinWorkDestination } from "../work-session-headers";
import type { StudioRankingEditor } from "./_ranking/studio-ranking-editor";
import type { MatrixSession } from "./_matrix/studio-matrix-session";
export interface FixedTarget {source:FixedSource;current:()=>boolean}
const lost="请先加入并保存当前工作库中的这份作品，再打开固定侧对照。";
export function fixedRankingTarget(e:StudioRankingEditor):FixedTarget{
  const scope=e.numberScope(),dataset=e.activeBoard.dataset;
  if(!scope||e.hasPendingWrites()||e.hasUnsavedData()||e.currentDataset()!==dataset)throw new TypeError(lost);
  const binding=pinWorkDestination(scope.library);
  const current=()=>{const now=e.numberScope();return binding()&&!e.hasPendingWrites()&&!e.hasUnsavedData()&&e.currentDataset()===dataset&&
    !!now&&now.library===scope.library&&now.id===scope.id&&now.version===scope.version;};
  if(!current())throw new TypeError(lost);
  return {source:fixedRankingSource(dataset,scope),current};
}
export function fixedMatrixTarget(s:MatrixSession):FixedTarget{
  const j=s.joined,id=s.draftId,version=j?.version,slot=s.slotGeneration.current,draft=s.saved.draft;
  if(!id||!j||j.id!==id||!version||s.saveStatus.state!=="saved"||s.saved.issue||s.currentDraft()!==draft)throw new TypeError(lost);
  const binding=pinWorkDestination(j.library),current=()=>binding()&&s.slotGeneration.current===slot&&s.currentDraft()===draft&&j.id===id&&j.version===version;
  if(!current())throw new TypeError(lost);
  return {source:fixedMatrixSource(draft,{library:j.library,id,kind:"matrix",version}),current};
}
