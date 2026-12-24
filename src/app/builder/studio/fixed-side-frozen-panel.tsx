"use client";
import {useEffect,useState} from "react";
import type {MatrixDraft} from "../../../shared/matrix-document";
import {benchmarkParticipantKey} from "../../../shared/benchmark-participant";
import {storageDigest} from "../storage-receipts";
const statuses={registered:"有登记值",missing:"缺测","not-entered":"名单未参评","no-source":"无来源记录"};
export function FixedSideFrozenPanel({draft,library}:{draft:MatrixDraft;library?:string}){
  const origin=draft.fixedSideOrigin,j=origin?draft.columnIds?.indexOf(origin.copyColumn)??-1:-1;
  const [checked,setChecked]=useState<{draft:MatrixDraft;byId:Map<string,string|undefined>}>();
  useEffect(()=>{
    if(!origin)return;let live=true;
    const rows=new Map(draft.rowIds?.map((id,i)=>[id,draft.spec.rows[i]]));
    void Promise.all(origin.rows.map(async r=>{const row=rows.get(r.copyRow),p=row?.participant;return [r.copyRow,p?(await storageDigest(benchmarkParticipantKey(p))??undefined):undefined] as const;}))
      .then(pairs=>{if(live)setChecked({draft,byId:new Map(pairs)});}).catch(()=>{if(live)setChecked(undefined);});
    return()=>{live=false;};
  },[draft,origin]);
  if(!origin)return null;
  const archived=!!draft.privateHandoff && library===draft.privateHandoff.library;
  const inScope=library===origin.source.library||archived,m=draft.spec.measures[j],b=origin.basis;
  const sameAxis=!!m&&m.label===b.label&&(m.unit??null)===b.unit&&m.format===b.format&&m.better===b.better&&m.scale===b.scale&&m.reversed===b.reversed;
  return <section aria-label="固定侧矩阵的冻结来源" data-export-exclude="true" style={{overflowWrap:"anywhere"}}>
    <p><strong>固定侧独立矩阵。</strong>现在编辑的是副本；其数值、名单和配置不会回写源作品，改稿不是重新实测。</p>
    <details><summary>核对冻结原值与当前副本（本地，不联网）</summary>
      <p>{archived?"私有交接包内的原作者来源档案（未连接原库）":inScope?"原库来源引用":"来源属于另一库或当前未加入；仅显示文件内自述，不自动连接或验证"} · 源 v{origin.source.version} · 固定第{origin.choice.slot+1}位 · {b.label}{b.unit?" · "+b.unit:""}{b.displaySuffix?" · 原显示后缀 "+b.displaySuffix:""}。</p>
      {inScope&&<p>来源作品 {origin.source.id}；原指标 {origin.choice.columnId} → 副本指标 {origin.copyColumn}</p>}
      {!sameAxis&&<p>副本原指标已移除或其定义已改；下列冻结数仍按原指标解释。</p>}
      <ul>{origin.rows.map(r=>{const i=draft.rowIds?.indexOf(r.copyRow)??-1,row=draft.spec.rows[i],p=row?.participant;
        const digest=checked?.draft===draft?checked.byId.get(r.copyRow):undefined;
        const changed=!p||p.id!==r.participantId||digest!==undefined&&digest!==r.recipeDigest;
        return <li key={r.copyRow}>{row?.name??"副本原行已移除"}：冻结时{statuses[r.state]}{r.originalValue!==null?"，原始数 "+r.originalValue:""}；
          {row&&j!==-1?"副本当前："+(row.values[j]??"缺测")+(draft.appearance.participation[j]?.includes(i)===false?"（此列名单未参评）":""):"副本原行列已移除"}；
          {changed?"配置已改／原行不在":digest?"配置仍同原签名":"配置签名待核，不宣称同原测"}。
          {inScope&&<small>来源行 {r.sourceRow??r.rosterRow}{r.run?" · 原测次／行记录 "+r.run:"（无测次）"} → 副本行 {r.copyRow}</small>}</li>;
      })}</ul>
    </details></section>;
}
