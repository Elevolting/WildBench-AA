import type { WorkSummary } from "../../../shared/work-library";
import { readMatrixFile } from "../../../shared/matrix-document";
import { joinedHeaders } from "../work-session-headers";
import { verifyCenterStudioMatrix } from "../studio/center-studio-open";
import { workClient, WorkConflict } from "../studio/work-client";

// Directory metadata is only a discovery hint. A normal matrix could carry a
// look-alike ID; opening must verify the exact saved same-library document.
export function galleryCombinationKind(id:string) {
  return /^fixed-[a-f0-9]{64}$/.test(id) ? "固定侧对照" : /^gain-[a-f0-9]{64}$/.test(id) ? "组合增益" : /^handoff-[a-f0-9]{64}$/.test(id) ? "私有交接副本" : undefined;
}
export function galleryCombinationWorks(rows: readonly WorkSummary[]) {
  return rows.filter(row=>row.kind==="matrix"&&row.trashed===false&&Boolean(galleryCombinationKind(row.id)));
}
const transport={library:()=>joinedHeaders()["X-WildBench-Library"],exact:(id:string)=>workClient.directory(id,"studio-exact")};
export async function verifyGalleryCombination(library:string,target:WorkSummary,stillSelected:()=>boolean,api=transport){
  const kind=galleryCombinationKind(target.id),changed=()=>new WorkConflict("所选组合图或原工作库已变化，请刷新目录。未打开、复制或修改作品。");
  if(!kind||api.library()!==library||!stillSelected())throw changed();
  return verifyCenterStudioMatrix(library,target,stillSelected,{library:api.library,exact:async id=>{
    const result=await api.exact(id);
    if(api.library()!==library||!stillSelected()||result.current?.body.kind!=="matrix")throw changed();
    const draft=readMatrixFile(result.current.body.document);
    const valid=kind==="私有交接副本"?draft.privateHandoff?.library===library&&draft.privateHandoff.workId===id&&Boolean(draft.fixedSideOrigin||draft.gainOrigin):kind==="组合增益"?draft.gainOrigin?.copyId===id&&draft.gainOrigin.baseline.record.source.library===library:
      draft.fixedSideOrigin?.source.library===library&&draft.fixedSideOrigin.copyColumn===`fc-${id.slice(6,30)}-c`;
    if(!valid)throw changed();
    return result;
  }});
}
