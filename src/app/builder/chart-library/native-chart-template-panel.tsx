"use client";

import { readDocumentFile } from "../../../shared/document-text";
import { useEditRevision } from "../use-edit-revision";
import { nativeAxisSummary } from "../../../shared/charts/native-unit-display";
import { useLayoutEffect, useRef, useState, type ChangeEvent } from "react";
import { chartDefinitions } from "../../../shared/charts/chart-definitions";
import type {ChartDocument} from "../../../shared/charts/chart-document";
import { blankFromNativeChartTemplate, createNativeChartTemplate, maxNativeTemplateBytes, readNativeTemplateText,
  type NativeChartTemplate } from "../../../shared/charts/native-chart-template";
import { isNativeObservationSpec } from "../../../shared/charts/native-observation-order";
import {downloadJson} from "../download-json";
import {addNativeTemplate,pinNativeTemplateMutation,readNativeTemplateShelf,removeNativeTemplate,selectedNativeTemplate,
  type NativeTemplateShelf} from "./native-chart-template-shelf";
import { NativeTemplatePaintDetails } from "./native-template-paint-details";
import controls from "../builder.module.css";
import dialogStyles from "../editor-dialog.module.css";
import styles from "./native-chart-template-panel.module.css";

function Summary({value}:{value:NativeChartTemplate}) {
  const {shape:s,appearance:a}=value;
  const axes=s.kind==="area-bubble"?[s.x,s.y,s.measure]:s.kind==="band-line"?[s.x,s.measure]:[s.measure];
  const frame=a.figureStyle?.frame;
  return <div className={styles.summary}><strong>{chartDefinitions[s.kind].label}</strong>
    <ul>{axes.map((x,i)=><li key={i}>{nativeAxisSummary(x)} · {x.unit ? "" : "未登记单位；"}{x.format==="date"?"UTC 日期":x.format}；{x.better==="lower"?"低值优先":"高值优先"}；{x.reversed?"反向":"正向"}</li>)}</ul>
    {s.kind==="histogram"&&<p>分箱边界：{s.edges.join("、")}</p>}
    {s.kind==="bullet"&&<p>背景区段：{s.bands.map(b=>b.label+" ["+b.low+", "+b.high+"]").join("；")}</p>}
    <p>图卡：{a.theme}；基础配色设置：{a.paletteMode==="distinct"?"高区分度多彩":"按厂商色"}；
      基础标签位置：{{auto:"自动",top:"顶部",inside:"内部"}[a.labelPosition]}（按图型使用）；{a.figureStyle && a.figureStyle.applied?.length!==0?"有可携整图样式":"无整图样式"}；
      {frame?.tableOnly?"仅表格配置，未启用纸面外框":frame?"外框 "+frame.layout+" / "+frame.ratio:"无外框"}。</p>
    <NativeTemplatePaintDetails style={a.figureStyle}/></div>;
}
export function NativeChartTemplatePanel({library,document:doc,currentLibrary,begin,disabled}:{
  library:string; document:ChartDocument; currentLibrary:()=>string|undefined;
  begin:(blank:ChartDocument)=>void; disabled:boolean;
}) {
  const [open,setOpen]=useState(false),[shelf,setShelf]=useState<NativeTemplateShelf>(),[selected,select]=useState("");
  const [candidate,setCandidate]=useState<NativeChartTemplate|"reading">(),[name,setName]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
  const draft=candidate==="reading"?undefined:candidate;
  const trigger=useRef<HTMLButtonElement>(null), dialog=useRef<HTMLDialogElement>(null), file=useRef<HTMLInputElement>(null);
  const mounted=useRef(false), gate=useRef(currentLibrary);
  const { isCurrent, advance } = useEditRevision();
  useLayoutEffect(()=>{gate.current=currentLibrary;});
  useLayoutEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  useLayoutEffect(()=>{if(open && dialog.current && !dialog.current.open)dialog.current.showModal();},[open]);
  const live=()=>mounted.current?gate.current():undefined;
  // A callback from the previous candidate cannot act after a replacement starts, even before React paints.
  const sameCandidate = () => mounted.current && isCurrent();
  const check=()=>{if(live()!==library)throw new Error("作品、版本或工作库已变化，未执行操作。");};
  const error=(e:unknown)=>{if(mounted.current)setMessage(e instanceof Error?e.message:"无法核对模板。");};
  function refresh() {
    try{const next=readNativeTemplateShelf(library,localStorage,live);
      setShelf(next);select(previous=>next.items.some(i=>i.id===previous)?previous:next.items[0]?.id??"");setMessage("");}
    catch(e){setShelf(undefined);select("");error(e);}
  }
  function start(){if(disabled)return;setCandidate(undefined);setName("");setMessage("");refresh();setOpen(true);}
  function close(){advance();dialog.current?.close();setOpen(false);setCandidate(undefined);setName("");trigger.current?.focus();}
  function current(){advance();if(candidate==="reading")setCandidate(undefined);try{check();setCandidate(createNativeChartTemplate(doc));setName("");setMessage("");}catch(e){error(e);}}
  function chosen(){if(!shelf)throw new Error("请刷新模板架。");return selectedNativeTemplate(shelf,selected,live);}
  function saveFile(value:NativeChartTemplate){
    check();downloadJson(JSON.stringify(value,null,2)+"\n","图型模板-"+value.shape.kind+".json");setMessage("已导出纯结构 JSON。");
  }
  async function importFile(e:ChangeEvent<HTMLInputElement>){
    const f=e.currentTarget.files?.[0];e.currentTarget.value="";
    if(!f)return;
    const currentRead = advance();
    setCandidate("reading");setName("");setMessage("");
    try{check();if(f.size>maxNativeTemplateBytes)throw new RangeError("图型模板 JSON 上限为 32 KiB。");
      const raw=await readDocumentFile(f);
      if(!mounted.current||!currentRead())return;
      check();setCandidate(readNativeTemplateText(raw));setName("");setMessage("导入预览。未保存模板，未写作品。");
    }catch(issue){if(mounted.current&&currentRead()){setCandidate(undefined);error(issue);}}
  }
  function mutationOwner(){
    return pinNativeTemplateMutation(library, () => isCurrent() ? live() : undefined);
  }
  async function storeDraft(){
    if(busy||!shelf||!draft||!sameCandidate())return;
    const owns=mutationOwner();setBusy(true);
    try{check();const next=await addNativeTemplate(shelf,name,draft,owns);
      if(owns()!==library)return;
      advance();setShelf(next.shelf);select(next.id);setCandidate(undefined);setName("");setMessage("模板已存在此浏览器的当前库模板架；未写作品。");
    }catch(e){if(sameCandidate())error(e);}finally{if(mounted.current)setBusy(false);}
  }
  async function erase(){
    if(busy||!shelf)return;
    const owns=mutationOwner();
    try{const original=chosen();if(!window.confirm("删除本浏览器的图型模板「"+original.name+"」？已建作品不受影响。"))return;
      setBusy(true);const next=await removeNativeTemplate(shelf,original.id,owns);
      if(owns()!==library)return;
      setShelf(next.shelf);select(next.shelf.items[0]?.id??"");setMessage("模板已删除；未写作品。");
    }catch(e){error(e);}finally{if(mounted.current)setBusy(false);}
  }
  function make(){try{check();const value=chosen();const blank=blankFromNativeChartTemplate(value.payload);
    close();begin(blank);
  }catch(e){error(e);}}
  const chosenItem=shelf?.items.find(i=>i.id===selected);
  return <><button type="button" id="library-native-templates" className={controls.iconBtn} ref={trigger} disabled={disabled} onClick={start}>个人图型模板</button>
    {open&&<dialog ref={dialog} className={`${dialogStyles.panel} ${controls.formControls} ${styles.dialog}`} aria-labelledby="native-template-h" onCancel={e=>{e.preventDefault();if(!busy)close();}}>
      <header><h2 id="native-template-h">个人图型模板</h2>
        <button type="button" id="native-template-close" disabled={busy} onClick={close}>关闭</button>
      </header>
      <p>仅保存在本浏览器、当前已加入的工作库。跨浏览器请显式导出和导入结构 JSON。使用模板只新建空稿，不套用到当前作品。</p>
      <p>保存下方轴标签、登记单位、方向和格式，以及分箱边界或区段名称、全图外观和可携外框；不包含原值、行、作品名、来源和本图专属标记。</p>
      <div className={styles.actions}><button type="button" disabled={busy||!isNativeObservationSpec(doc.spec)} onClick={current}>取当前图型结构</button>
        <button type="button" disabled={busy} onClick={()=>file.current?.click()}>选择结构 JSON</button>
        <input ref={file} id="native-template-file" type="file" accept=".json,application/json" hidden onChange={importFile}/></div>
      {draft&&<fieldset><legend>待保存的图型结构</legend><Summary value={draft}/>
        <label>模板名称<input id="native-template-name" maxLength={48} value={name} onChange={e=>{if(sameCandidate())setName(e.target.value);}} /></label>
        <div className={styles.actions}><button type="button" disabled={busy||!shelf||!name.trim()} onClick={storeDraft}>保存为同库模板</button>
          <button type="button" disabled={busy} onClick={()=>{if(!sameCandidate())return;try{saveFile(draft);}catch(e){error(e);}}}>导出待存结构 JSON</button>
          <button type="button" disabled={busy} onClick={()=>{if(!sameCandidate())return;advance();setCandidate(undefined);setName("");setMessage("");}}>放弃候选</button></div></fieldset>}
      <fieldset><legend>已保存的模板</legend><button type="button" disabled={busy} onClick={refresh}>刷新模板架</button>
        <label>选择个人图型模板<select id="native-template-select" value={selected} disabled={busy||!shelf?.items.length} onChange={e=>select(e.target.value)}>
          {!shelf?.items.length && <option value="">暂无模板</option>}
          {shelf?.items.map(i=><option key={i.id} value={i.id}>{i.name} · {chartDefinitions[i.payload.shape.kind].label}</option>)}</select></label>
        {chosenItem&&<><Summary value={chosenItem.payload}/><div className={styles.actions}>
          <button type="button" disabled={busy} onClick={make}>用所选模板新建空图</button>
          <button type="button" disabled={busy} onClick={()=>{try{saveFile(chosen().payload);}catch(e){error(e);}}}>导出所选模板 JSON</button>
          <button type="button" disabled={busy} onClick={erase}>删除所选模板</button></div></>}
      </fieldset><p role="status">{candidate==="reading"&&"正在读取所选结构 JSON。请核对新预览后，再保存或导出候选。"}{message}</p>
    </dialog>}</>;
}
