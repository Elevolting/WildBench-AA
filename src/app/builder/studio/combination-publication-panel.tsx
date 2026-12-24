"use client";
import { useEffect, useRef, useState } from "react";
import type { WorkSummary } from "../../../shared/work-library";
import type { CombinationRankingPublication } from "../../../shared/participant-ranking-publication";
import { MatrixPublicRoster, publicCompositionCaption } from "./matrix-public-combination-roster";
import { hasUnsavedChanges, warnUntilSaved } from "../use-unsaved-warning";
import { downloadJson } from "../download-json";
import { pinWorkDestination } from "../work-session-headers";
import { combinationPublicationClient, combinationPublicBody, type PublicCombinationSnapshot, type CombinationPublicationPreview, type CombinationPublicationRecord, type CombinationPublicationEntry } from "./combination-publication-client";
import styles from "./work-history-panel.module.css";

const stateLabel={"author-value":"作者登记值","edited-value":"曾手改","identity-unmatched":"来源配置已变", "historical-composition-withheld":"历史配置不公开"};
function RankingPublicRoster({snapshot}:{snapshot:CombinationRankingPublication}){
  return <section aria-label="组合公开快照内容">
    <h3>{snapshot.title}</h3><p>{snapshot.metric.label} · {snapshot.metric.better==="lower"?"越低越好":"越高越好"} · 作者登记值，未经独立测量核验。</p>
    {snapshot.rows.map(row=><div key={row.id} data-combination-public-row={row.id}>
      <strong>#{row.rank} · {row.name}{row.variant!==null&&` · 方案 ${row.variant}`} · {row.provider}</strong>
      <p>{row.id} · {row.value}{snapshot.metric.displaySuffix??""} · {stateLabel[row.status]}</p>
      {row.composition&&<p>{publicCompositionCaption(row.composition,row.name)}</p>}
    </div>)}
    <p>{snapshot.pk?`已选 PK：${snapshot.pk.left} / ${snapshot.pk.right}`:"无完整有效的公开 PK 对。"}</p>
    {snapshot.sourcePolicy==="eligible-public-citations"&&<><h4>可公开出处（请逐项核对）</h4>{snapshot.citations.length?snapshot.citations.map(c=><p key={c.rowId+":"+c.columnId}>{c.rowId} · {c.dataset} · {c.datasetVersion} · {c.handEdited?"手改":"未标手改"}<br/>{c.sourceUrl}</p>):<p>未找到合格公开引文。</p>}</>}
  </section>;
}
function PublicRoster({snapshot}:{snapshot:PublicCombinationSnapshot}){return snapshot.kind==="matrix"?<MatrixPublicRoster snapshot={snapshot}/>:<RankingPublicRoster snapshot={snapshot}/>;}
export function CombinationPublicationPanel({library,target}:{library:string;target:WorkSummary}){
  const modal=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null),token=useRef<symbol|null>(null),writing=useRef(false),live=useRef(false),dialogOwner=useRef<()=>boolean>(()=>false);
  const [list,setList]=useState<CombinationPublicationEntry[]>([]),[ready,setReady]=useState(false),[preview,setPreview]=useState<CombinationPublicationPreview>(),[record,setRecord]=useState<CombinationPublicationRecord>();
  const [pending,setPending]=useState(false),[committing,setCommitting]=useState(false),[confirmed,setConfirmed]=useState(false),[confirmedSources,setConfirmedSources]=useState(false),[error,setError]=useState("");
  useEffect(()=>{live.current=true;return()=>{live.current=false;token.current=null;};},[]);
  const head=target.version,current=()=>live.current&&Boolean(modal.current?.open)&&dialogOwner.current();
  function clearReview(){setPreview(undefined);setRecord(undefined);setConfirmed(false);setConfirmedSources(false);}
  async function run(action:"list"|"preview"|"sources"|"save"|number){
    if(!current()||token.current||writing.current)return;
    const approved=preview;
    if(action==="save"&&(!approved||!confirmed||approved.includePublicSources&&!confirmedSources||hasUnsavedChanges()||list.some(e=>e.version===head)))return setError("请先保存待稿，再核对当前版本、公开范围及确认选项。");
    const op=Symbol(),active=()=>current()&&token.current===op;
    token.current=op;writing.current=action==="save";setCommitting(action==="save");setPending(true);setError("");
    const done=action==="save"?warnUntilSaved():undefined;
    const client=combinationPublicationClient(library,target,active);
    if(action!=="save")clearReview();else{setConfirmed(false);setConfirmedSources(false);}
    try{
      if(action==="list"){
        const entries=await client.list();if(!active())return;setList(entries);setReady(true);
        const entry=entries.find(e=>e.version===head);if(entry){setRecord(await client.read(head,entry));}
        else setPreview(await client.preview(false));
      }else if(action==="preview"||action==="sources")setPreview(await client.preview(action==="sources"));
      else if(action==="save"&&approved){const r=await client.save(approved);if(active()){setRecord(r);setPreview(undefined);setList([r,...list.filter(x=>x.version!==r.version)]);}}
      else if(typeof action==="number"){const entry=list.find(e=>e.version===action);if(!entry)throw new Error("发布目录已变化，请只读刷新后选择。");setRecord(await client.read(action,entry));}
    }catch(e){if(active())setError(e instanceof Error?e.message:"无法核实组合公开快照。");}
    finally{done?.();if(token.current===op){token.current=null;writing.current=false;if(live.current){setPending(false);setCommitting(false);}}}
  }
  function close(){if(!modal.current?.open||writing.current)return;token.current=null;setPending(false);clearReview();setList([]);setReady(false);setError("");modal.current?.close();trigger.current?.focus();}
  return <>
    <button id="center-combination-publications" type="button" aria-haspopup="dialog" ref={trigger} onClick={()=>{if(modal.current?.open||token.current)return;dialogOwner.current=pinWorkDestination(library);if(!dialogOwner.current())return;modal.current?.showModal();void run("list");}}>组合公开快照</button>
    <dialog ref={modal} className={styles.panel} aria-labelledby="combination-publication-title" onCancel={e=>{e.preventDefault();e.stopPropagation();close();}}>
      <div className={styles.top}>
        <h2 id="combination-publication-title">组合公开快照 · {record ? "已冻结 v" + record.version : "当前作品 v" + head}</h2>
        <button id="combination-close" type="button" disabled={committing} onClick={close}>关闭</button>
      </div>
      <div className={`${styles.content} ${styles.snapshots}`}>
        <p>仅在当前工作库冻结{target.kind === "matrix" ? "组合矩阵原值，排除加权综合分、私有固定侧和增益副本" : "组合单榜"}。
          快照不含成员私有端点、配置、原行标识或私人来源记录。</p>
        <div className={styles.editions} role="group" aria-label="已冻结版本">
          <button id="combination-refresh" type="button" aria-disabled={pending} onClick={() => void run("list")}>刷新已冻结版本</button>
          {list.map(entry => <button key={entry.version} id={`combination-version-${entry.version}`}
            type="button" aria-disabled={pending} aria-pressed={record?.version === entry.version}
            onClick={() => void run(entry.version)}>核对 v{entry.version}</button>)}
        </div>
        {ready && !list.some(entry => entry.version === head) && <div className={styles.editions} role="group" aria-label="当前作品预览">
          <strong>当前作品 v{head}</strong>
          <button id="combination-preview" type="button" aria-disabled={pending} aria-pressed={preview?.includePublicSources === false}
            onClick={() => void run("preview")}>预览不含出处</button>
          <button id="combination-sources" type="button" aria-disabled={pending} aria-pressed={preview?.includePublicSources === true}
            onClick={() => void run("sources")}>预览合格公开出处</button>
        </div>}
        {preview&&<><PublicRoster snapshot={preview.snapshot}/><p>预检 SHA-256 <code>{preview.digest}</code>{preview.schema<13?`首次明确确认后将本库格式从 v${preview.schema} 原子升级至 v13；旧作品和旧发布不改。`:"本库已为 v13。"}</p>
          {preview.includePublicSources&&<label><input id="combination-approve-sources" type="checkbox" checked={confirmedSources} disabled={pending} onChange={e=>{setConfirmedSources(e.currentTarget.checked);setConfirmed(false);}}/>我已核对本期出处，允许一并冻结</label>}
          <label><input id="combination-approve" type="checkbox" checked={confirmed} disabled={pending} onChange={e=>setConfirmed(e.currentTarget.checked)}/>确认此库、此版本、上方摘要及公开范围，仅冻结一次</label>
          <button id="combination-freeze" type="button" disabled={pending||!confirmed||preview.includePublicSources&&!confirmedSources} onClick={()=>void run("save")}>确认冻结组合快照</button></>}
        {record&&<><p role="status">已读回 v{record.version} · 第 {record.edition} 版 · SHA-256 <code>{record.digest}</code></p>{record.confirmation.library!==library&&<p>这份快照在恢复前的原库已确认；当前库仅读回历史确认，不表示重新授权。</p>}<PublicRoster snapshot={record.snapshot}/>
          <button id="combination-download" type="button" disabled={pending} onClick={()=>{if(current()&&!token.current&&!writing.current)downloadJson(combinationPublicBody(record.snapshot),"combination-"+record.snapshot.kind+"-public-v"+record.version+".json");}}>下载已核公开快照 JSON</button></>}
        {pending&&<p role="status">正在核对原库版本…</p>}{error&&<p role="alert">{error}</p>}
      </div>
    </dialog>
  </>;
}
