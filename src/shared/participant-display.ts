import { participantSettingView, restrictedMemberSetting, standardAstraMemberBrief } from "./astra-standard-identity";
import type { BenchmarkMember, BenchmarkParticipant, ParticipantMode } from "./benchmark-participant";

const modeText: Record<ParticipantMode, string> = {solo:"单项", sequence:"顺序协作", router:"路由协作", parallel:"并行协作"};
const joiner: Record<ParticipantMode, string> = {solo:"", sequence:" → ", router:" ／ ", parallel:" ＋ "};
// A presentation annotation only: this symbol never appears in JSON or a work's persisted identity.
const ordinal = Symbol("same-public-participant");
const compactOrdinal = Symbol("same-compact-participant");
type DisplayRow = {name:string; rowId?:string; participant?:BenchmarkParticipant; [ordinal]?:number; [compactOrdinal]?:number};

function publicMember(m:BenchmarkMember):string {
  return [m.kind === "harness" ? "Harness " + m.name : "模型 " + m.name, m.role,
    m.version && "版本 " + m.version, participantSettingView(m, "档位").caption, m.serviceTier && "服务层 " + m.serviceTier].filter(Boolean).join(" · ");
}
function publicSignature(row:DisplayRow, p:BenchmarkParticipant):string {
  return JSON.stringify([row.name, p.displayName, p.mode, p.members.map(m=>[m.kind,m.name,m.role,m.version,m.effort,m.serviceTier])]);
}
/** Assign neutral labels once on the whole authored roster, before hiding, sorting or Top N.
 * No endpoint, freeform configuration, source URL, catalog ID or entrant ID is printed.
 * Two observations of the SAME entrant are not two different configurations. */
export function participantLabelScope<T extends DisplayRow>(rows:readonly T[]):readonly T[] {
  if (!rows.some(row=>row.participant)) return rows;
  const groups=new Map<string,Set<string>>();
  for(const row of rows) if(row.participant){
    const key=publicSignature(row,row.participant), ids=groups.get(key)??new Set<string>();
    ids.add(row.participant.id); groups.set(key,ids);
  }
  const ranks=new Map<string,Map<string,number>>();
  for(const [key,ids] of groups) if(ids.size>1) ranks.set(key,new Map([...ids].sort().map((id,i)=>[id,i+1])));
  const publicRows=!ranks.size ? rows : rows.map(row=>{
    const tag=row.participant && ranks.get(publicSignature(row,row.participant))?.get(row.participant.id);
    return row[ordinal]!==undefined || !tag ? row : {...row,[ordinal]:tag};
  });
  // Long labels and role-only differences can coincide on the short plot axis even
  // when their full public captions differ. Bind that additional tag before filtering too.
  const shortGroups=new Map<string,Set<string>>(), shortRanks=new Map<string,Map<string,number>>();
  const stable=(row:DisplayRow)=>row.rowId??row.participant!.id;
  for(const row of publicRows)if(row.participant){
    const brief=compactBase(row), ids=shortGroups.get(brief)??new Set<string>();
    ids.add(stable(row));shortGroups.set(brief,ids);
  }
  for(const [brief,ids] of shortGroups)if(ids.size>1)shortRanks.set(brief,new Map([...ids].sort().map((id,i)=>[id,i+1])));
  if(!shortRanks.size)return publicRows;
  return publicRows.map(row=>{
    const tag=row.participant && shortRanks.get(compactBase(row))?.get(stable(row));
    return row[compactOrdinal]!==undefined || !tag ? row : {...row,[compactOrdinal]:tag};
  });
}
/** Already assigned on the entire authored roster. This number has no cross-version identity. */
export function publicParticipantVariant(row:DisplayRow):number|null{return row[ordinal]??null;}
/** Copy only the explicit participant and optional display tag into a derived chart row. */
export function participantViewFields(row:DisplayRow) {
  return row.participant ? {participant:row.participant,...(row[ordinal]===undefined?{}:{[ordinal]:row[ordinal]}),
    ...(row[compactOrdinal]===undefined?{}:{[compactOrdinal]:row[compactOrdinal]})} : {};
}
export function participantCaption(row:DisplayRow):string|undefined {
  const p=row.participant;
  if(!p)return undefined;
  return [p.displayName!==row.name?p.displayName:"", modeText[p.mode]+"："+p.members.map(publicMember).join(joiner[p.mode]),
    row[ordinal]===undefined?"":"同名方案 "+row[ordinal]].filter(Boolean).join(" · ");
}
const compactMemberLimit=20;
function briefMembers(row:DisplayRow,compact:boolean):string {
  const p=row.participant;
  if(!p)return "";
  const overrides:string[]=[];
  const members=p.members.map((m,i)=>{
    const restricted=restrictedMemberSetting(m);
    if(restricted){
      const parameter=m.effort??"未填";
      const label=restricted==="fixed"?"固定参":"工具未核参";
      overrides.push((p.members.length>1?(i+1)+":":"")+label+parameter);
      return compact?m.name+"〔"+label+parameter+"〕":m.name+"〔"+participantSettingView(m,"档位").caption+"〕";
    }
    const special=standardAstraMemberBrief(m);
    if(!special)return m.name+(m.effort?" ("+m.effort+")":"");
    if(special.changed)overrides.push((p.members.length>1?(i+1)+":":"")+special.compact);
    return compact?special.compact:special.text;
  }).join(joiner[p.mode]);
  // In a crowded group axis, keep the selected card → authored setting legible.
  // The full caption still lists every member, in source order. Preserve the existing neutral roster tags.
  const label=compact&&overrides.length&&Array.from(members).length>compactMemberLimit?overrides.join("／"):members;
  return label+(row[ordinal]===undefined?"":" #"+row[ordinal]);
}
export function participantBrief(row:DisplayRow):string {return briefMembers(row,false);}
const compactLimit=31;
function shortenCompact(text:string,limit:number):string {
  const points=Array.from(text);
  if(points.length<=limit)return text;
  const head=Math.ceil((limit-1)*0.6);
  return points.slice(0,head).join("")+"…"+points.slice(points.length-(limit-head-1)).join("");
}
function compactBase(row:DisplayRow):string {
  const suffix=shortenCompact(briefMembers(row,true),compactMemberLimit);
  return shortenCompact(row.name,compactLimit-3-Array.from(suffix).length)+" · "+suffix;
}
export function participantCompact(row:DisplayRow):string {
  const base=compactBase(row), tag=row[compactOrdinal];
  if(tag===undefined)return base;
  const tail=" · 配置 "+tag;
  return shortenCompact(base,compactLimit-Array.from(tail).length)+tail;
}
export function participantSearch(row:DisplayRow):string {
  const p=row.participant;
  return !p?"":[participantCaption(row),p.mode,...p.members.flatMap(m=>[m.kind,m.provider])].join(" ");
}

/** Bound to a full local roster. A filtered/exported view receives only the safe caption. */
export function participantCaptionFor(scope:readonly DisplayRow[]) {
  const captions=new Map<string,string>(), key=(r:DisplayRow)=>JSON.stringify([r.participant?.id,r.name]);
  for(const row of participantLabelScope(scope))if(row.participant)captions.set(key(row),participantCaption(row)!);
  return (row:DisplayRow)=>row.participant ? captions.get(key(row))??participantCaption(row) : undefined;
}

export function participantNameFor(scope:readonly DisplayRow[]) {
  const caption=participantCaptionFor(scope);
  return (row:DisplayRow)=>{ const detail=caption(row); return detail ? row.name+" · "+detail : row.name; };
}
