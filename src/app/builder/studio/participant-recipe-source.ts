import {readBenchmarkParticipant,type BenchmarkParticipant} from "../../../shared/benchmark-participant";
import {participantCaption,participantLabelScope} from "../../../shared/participant-display";

type SourceRow={rowId?:string;name:string;hidden?:boolean;participant?:BenchmarkParticipant};
export type ParticipantRecipeSeed=Pick<BenchmarkParticipant,"displayName"|"mode"|"members">;
export interface ParticipantRecipeSource {
  library:string;choices:readonly {rowId:string;label:string}[];read:(rowId:string)=>ParticipantRecipeSeed;
}
/** Choices contain only local row keys and public descriptions. A deliberate read, against
 * the same pinned work, copies precisely the recipe fields. No observation or entrant ID. */
export function participantRecipeSource(library:string,rows:readonly SourceRow[],check:()=>void):ParticipantRecipeSource|undefined {
  if(!library||rows.some(r=>!r.rowId)||new Set(rows.map(r=>r.rowId)).size!==rows.length)return;
  const available=participantLabelScope(rows).filter(r=>!r.hidden&&r.participant);
  if(!available.length)return;
  const options=available.map(r=>({rowId:r.rowId!,label:r.name+" · "+participantCaption(r)}));
  const counts=new Map<string,number>();for(const q of options)counts.set(q.label,(counts.get(q.label)??0)+1);
  return {library,choices:options.map(q=>counts.get(q.label)!>1?{...q,label:q.label+" · 原行 "+q.rowId}:q),read(rowId){
    check();const p=available.find(r=>r.rowId===rowId)?.participant;
    if(!p)throw new TypeError("没有找到所选原行的当前配置；不会从旧测量或同名行补取。");
    const {displayName,mode,members}=readBenchmarkParticipant(p);
    return {displayName,mode,members}; // readBenchmarkParticipant copied each member into a new object.
  }};
}
