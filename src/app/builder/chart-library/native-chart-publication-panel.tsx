"use client";
import { useEffect, useRef, useState } from "react";
import { nativeVisibleBody } from "../../../shared/charts/native-visible-publication";
import type { NativeChartPublishRequest } from "../../../shared/native-chart-publication-route";
import {
 NativePublicationHttpError, type NativePublicationOwner, type NativePublicationIndex, type NativePublicationPreview,
 type NativePublicationReceipt, getNativePublicationPending, setNativePublicationPending,
 loadNativePublicationIndex, loadNativePublicationPreview, loadNativePublicationReceipt,
 requestNativePublication, verifyNativePublication, saveNativePublicationFile,
} from "./native-chart-publication-client";
import controls from "../builder.module.css";
import dialogStyles from "../editor-dialog.module.css";
import styles from "./native-chart-publication-panel.module.css";

export function NativeChartPublicationPanel({owner,alive,disabled,canPublish}:{owner:NativePublicationOwner;alive:()=>boolean;disabled:boolean;canPublish:boolean}){
 const dialog=useRef<HTMLDialogElement>(null);
 const generation=useRef(0), lock=useRef(false), controller=useRef<AbortController|undefined>(undefined);
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const [index,setIndex]=useState<NativePublicationIndex>(),[preview,setPreview]=useState<NativePublicationPreview>();
 const [receipt,setReceipt]=useState<NativePublicationReceipt>(),[pending,setPending]=useState<NativeChartPublishRequest>();
 const [localAck,setLocalAck]=useState(false),[upgradeAck,setUpgradeAck]=useState(false),[storageBlocked,setStorageBlocked]=useState(false);
 function stop(){generation.current++;controller.current?.abort();controller.current=undefined;lock.current=false;}
 useEffect(()=>()=>stop(),[]);
 useEffect(()=>{if(open&&dialog.current&&!dialog.current.open)dialog.current.showModal();},[open]);
 function valid(token:number){return token===generation.current&&alive();}
 async function task(action:(signal:AbortSignal,token:number)=>Promise<void>){
   if(lock.current||!alive())return;
   lock.current=true;setBusy(true);setMessage("");const token=++generation.current;const c=new AbortController();controller.current=c;
   try{await action(c.signal,token);}
   catch(e){if(valid(token))setMessage(e instanceof NativePublicationHttpError?e.message:"无法核验本地数据快照。若原提交未确认，请先只读核对，勿重复提交。");}
   finally{if(token===generation.current){controller.current=undefined;lock.current=false;setBusy(false);}}
 }
 async function refresh(signal:AbortSignal,token:number){
   setLocalAck(false);setUpgradeAck(false);setPreview(undefined);setIndex(undefined);
   let saved:NativeChartPublishRequest|undefined;
   try{saved=getNativePublicationPending(owner);if(!valid(token))return;setStorageBlocked(false);}
   catch{if(!valid(token))return;setStorageBlocked(true);setMessage("本地待核记录无法安全读取。仍可只读历史，但本次禁止保存。");}
   if(!valid(token))return;setPending(saved);
   const idx=await loadNativePublicationIndex(owner,signal);
   if(!valid(token))return;setIndex(idx);
   if(!canPublish||idx.publications.some(p=>p.version===owner.version))return;
   const pre=await loadNativePublicationPreview(owner,signal);
   if(!valid(token))return;if(idx.schema!==pre.schema)throw new Error("schema changed");setPreview(pre);
 }
 function begin(){if(disabled||!alive())return;setOpen(true);setReceipt(undefined);setIndex(undefined);setPreview(undefined);void task(refresh);}
 function selectHistory(entry:NativePublicationIndex["publications"][number]){
   void task(async(signal,token)=>{
     // An explicit edition choice replaces the previous download, even if this GET fails.
     setReceipt(undefined);
     try{
       const r=await loadNativePublicationReceipt(owner,entry.version,signal);
       if(!valid(token))return;
       if(r.digest!==entry.digest||r.edition!==entry.edition||r.publishedAt!==entry.publishedAt)throw Error("history mismatch");
       setReceipt(r);
     }catch{if(valid(token))setMessage(`未能核实第 ${entry.edition} 版（源 v${entry.version}），没有提供下载。请重新选择要读取的历史版本。`);}
   });
 }
 function close(){if(lock.current)return;stop();dialog.current?.close();setOpen(false);setLocalAck(false);setUpgradeAck(false);}
 async function verifyPending(signal:AbortSignal,token:number){
   const p=getNativePublicationPending(owner);if(!p)throw new Error("no pending");
   const r=await loadNativePublicationReceipt(owner,p.baseVersion,signal);
   if(!valid(token))return;
   if(r.digest!==p.expectedDigest)throw new Error("digest mismatch");
   setNativePublicationPending(owner);setPending(undefined);setReceipt(r);setPreview(undefined);setIndex(undefined);setLocalAck(false);setUpgradeAck(false);setMessage("已只读核实原版本与原摘要，未再次提交。");
   const idx=await loadNativePublicationIndex(owner,signal);if(valid(token))setIndex(idx);
 }
 function publish(){
   if(!canPublish||storageBlocked||!preview||!index||pending||receipt?.version===owner.version||!localAck||preview.schema!==index.schema||preview.version!==owner.version||
     (preview.schema<12&&!upgradeAck)||index.publications.some(p=>p.version===owner.version))return;
   void task(async(signal,token)=>{
     if(!navigator.locks)throw new Error("无法安全同库锁定");
     await navigator.locks.request("wildbench.native-publication:"+JSON.stringify([owner.library,owner.id,owner.version]),{mode:"exclusive",ifAvailable:true},async lock=>{
     if(!lock||!valid(token))throw new Error("其他标签页正在处理该源版本");
     if(getNativePublicationPending(owner))throw new Error("unconfirmed existing");
     // A second tab must not submit merely because its earlier list was empty.
     // Only a definitely missing version permits the explicit write; other errors stop.
     let existing:NativePublicationReceipt|undefined;
     try{existing=await loadNativePublicationReceipt(owner,owner.version,signal);}
     catch(e){if(!(e instanceof NativePublicationHttpError&&e.status===404))throw e;}
     if(!valid(token))return;
     if(existing){
       if(existing.digest!==preview.digest)throw new Error("existing digest mismatch");
       setPreview(undefined);setIndex(undefined);setReceipt(existing);setLocalAck(false);setUpgradeAck(false);
       setMessage("原源版本已保存，已核对同一摘要；本次没有提交。");
       const idx=await loadNativePublicationIndex(owner,signal);if(valid(token))setIndex(idx);
       return;
     }
     const request:NativeChartPublishRequest={baseVersion:owner.version,expectedSchema:preview.schema,
       expectedDigest:preview.digest,confirmLocal:true,confirmUpgrade:preview.schema<12};
     // Persist the exact intent before the only POST. No automatic retries, even on a lost response.
     if(!valid(token))return;setNativePublicationPending(owner,request);setPending(request);setLocalAck(false);setUpgradeAck(false);
     const returned=await verifyNativePublication(await requestNativePublication(owner,"",request,signal),owner,owner.version,true);
     if(!valid(token))return;
     if(returned.digest!==request.expectedDigest)throw new Error("digest mismatch");
     const checked=await loadNativePublicationReceipt(owner,request.baseVersion,signal);
     if(!valid(token))return;
     if(checked.digest!==request.expectedDigest||checked.publishedAt!==returned.publishedAt||checked.edition!==returned.edition)throw new Error("receipt mismatch");
     setNativePublicationPending(owner);setPending(undefined);setReceipt(checked);setPreview(undefined);setIndex(undefined);
     const idx=await loadNativePublicationIndex(owner,signal);if(valid(token)){setIndex(idx);setMessage("已保存并独立只读核对本地不可变数据快照。");}
    });
   });
 }
 const shownGeneration=generation.current;
 return <>
   <button id="native-chart-local-publication" type="button" aria-haspopup="dialog" aria-controls="native-chart-publication-dialog" className={controls.iconBtn} disabled={disabled} onClick={begin}>{canPublish?"本地数据快照":"本地数据快照历史"}</button>
   {open&&<dialog id="native-chart-publication-dialog" ref={dialog} className={`${dialogStyles.panel} ${controls.formControls} ${styles.dialog}`} aria-label="原生图表本地数据快照" onCancel={e=>{e.preventDefault();if(!busy)close();}}>
    <header><h2>本地数据快照</h2><button type="button" id="native-publication-close" onClick={close} disabled={busy}>关闭</button></header>
    <p>{canPublish ? "快照只保存在当前工作库，记录已确认的图表数据。要保留整图外观，请另存作品 JSON 或导出图片。" : "当前图型仅可查看和下载以前保存的数据快照。"}</p>
    {preview&&<section aria-label="即将保存的精确数据" id="native-publication-preview" data-version={preview.version} data-schema={preview.schema} data-digest={preview.digest}>
     <h4>源版本 v{preview.version} · 库格式 {preview.schema}</h4>
     <p>{preview.snapshot.chart.kind==="histogram"?"只包括分箱边界、频数、上下溢、缺测和总数，不含单条原值、姓名或厂商。":"包括可见的观测名称、厂商、原观测数值和适用的区间/断点；保留作者录入顺序。"} 不包含作品标题、说明、来源链接、私有行 ID 或样式字段。</p>
     <p>预览 SHA-256 <code>{preview.digest}</code></p>
     <pre>{nativeVisibleBody(preview.snapshot)}</pre>
     {preview.schema<12&&<label><input type="checkbox" checked={upgradeAck} disabled={busy||!!pending||storageBlocked} onChange={e=>setUpgradeAck(e.currentTarget.checked)}/>确认首次快照将把工作库格式升级为12，旧版可能不能打开；已保留整库备份。</label>}
     <label><input type="checkbox" checked={localAck} disabled={busy||!!pending||storageBlocked} onChange={e=>setLocalAck(e.currentTarget.checked)}/>我已核对以上可见数据范围，确认仅在当前库保存不可变数据快照。</label>
     <button id="native-publication-confirm" type="button" disabled={busy||!!pending||storageBlocked||receipt?.version===owner.version||!localAck||(preview.schema<12&&!upgradeAck)||index?.publications.some(p=>p.version===owner.version)} onClick={publish}>确认保存本地数据快照</button>
    </section>}
    {pending&&<section aria-label="原操作待核对"><p>待核源 v{pending.baseVersion} · <code>{pending.expectedDigest}</code>。不会再次提交。</p>
      <button type="button" disabled={busy} onClick={()=>void task(verifyPending)}>仅只读核对原发布</button>
      <button type="button" disabled={busy} onClick={()=>{if(!alive()||!window.confirm("仅放弃本浏览器待核记录，不会撤销已经保存的快照。确认？"))return;try{setNativePublicationPending(owner);setPending(undefined);void task(refresh);}catch{setMessage("无法更新待核记录。");}}}>放弃本地待核记录</button>
    </section>}
    <button type="button" id="native-publication-refresh" disabled={busy} onClick={()=>void task(refresh)}>
      {canPublish ? "刷新预览与历史" : "刷新快照历史"}
    </button>
    {index&&<section id="native-publication-history" aria-label="本地快照历史"><h4>快照历史</h4>{index.publications.length===0?<p>尚未保存本地图表数据快照。</p>:<ul>{index.publications.map(p=><li key={p.version}><button type="button" disabled={busy} onClick={()=>selectHistory(p)}>第 {p.edition} 版 · 源 v{p.version} · {p.publishedAt}</button></li>)}</ul>}</section>}
    {receipt&&<section aria-label="已核实快照" id="native-publication-result" data-id={receipt.id} data-version={receipt.version} data-digest={receipt.digest} data-edition={receipt.edition}><h4>第 {receipt.edition} 版 · 源 v{receipt.version}</h4><code>{receipt.digest}</code><pre>{nativeVisibleBody(receipt.snapshot)}</pre>
      <button id="native-publication-download" type="button" disabled={busy} onClick={()=>{if(!lock.current&&valid(shownGeneration))saveNativePublicationFile(receipt);}}>下载固定数据 JSON · 第 {receipt.edition} 版（源 v{receipt.version}）</button></section>}
    <p role="status">{busy?"正在核对，勿重复操作。":message}</p>
   </dialog>}
 </>;
}
