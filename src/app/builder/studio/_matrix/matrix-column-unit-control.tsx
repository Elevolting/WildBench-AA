"use client";
import {useRef,useState} from "react";
import {approvedTimeUnits,convertTimeDraftValues,migrateTimeColumnLayout,readMatrixUnitLabels,registerMatrixTimeColumnUnit} from "../../../../shared/matrix-column-unit";
import type {MatrixDraft} from "../../../../shared/matrix-document";
import {useUnsavedWarning} from "../../use-unsaved-warning";
import dialogs from "../../editor-dialog.module.css";
import ui from "./matrix-rect-paste-control.module.css";
type Scope={library?:string;work?:string|null;version?:number};
type UnitOperation="label"|"register"|"convert";
export function MatrixColumnUnitControl({draft,scope,disabled,commit}:{
  draft:MatrixDraft;scope:Scope;disabled:boolean;
  commit:(next:MatrixDraft,expected:Scope)=>Promise<boolean>;
}){
  const dialog=useRef<HTMLDialogElement>(null),writing=useRef(false),trigger=useRef<HTMLButtonElement>(null);
  const [captured,setCaptured]=useState<Scope>();
  const [column,setColumn]=useState("");
  const [kind,setKind]=useState<UnitOperation>("label");
  const [unit,setUnit]=useState("");
  const [label,setLabel]=useState("");
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const ids=draft.columnIds??[];
  const at=ids.indexOf(column), measure=draft.spec.measures[at];
  const allowed=Boolean(!disabled&&scope.library&&scope.work&&scope.version&&ids.length);
  const stale=Boolean(captured&&(captured.library!==scope.library||captured.work!==scope.work||captured.version!==scope.version));
  useUnsavedWarning(Boolean(captured&&(unit||label||busy)));
  let conversion:ReturnType<typeof convertTimeDraftValues>|undefined,registration:MatrixDraft|undefined,issue="";
  let migratedPresentation=draft.presentation;
  if(kind==="register"&&measure&&unit&&!stale){
    try{registration=registerMatrixTimeColumnUnit(draft,column,unit);}
    catch(e){issue=e instanceof Error?e.message:String(e);}
  }else if(kind==="convert"&&measure&&unit&&!stale){
    try{
      if(measure.format!=="number"||measure.scale!=="linear") throw new TypeError("只支持线性时间数值列，日期、比例、对数列不做转换。");
      if(/[（(][^）)]{1,15}(?:）|\))$/.test(measure.label))
        throw new TypeError("指标名末尾带括号说明。换算前请在「基准与权重」自行核对并移除末尾说明，避免列名与换算值矛盾；系统不会改写列名。");
      const allowedConversion=convertTimeDraftValues(draft.spec.rows.map(row=>row.values[at]??null),measure.unit,unit);
      migratedPresentation=migrateTimeColumnLayout(draft.presentation,column,measure,{...measure,unit:allowedConversion.to});
      conversion=allowedConversion;
    }catch(e){issue=e instanceof Error?e.message:String(e);}
  }
  const valid=kind==="label"||(kind==="register"?Boolean(registration):Boolean(conversion));
  const choose=(id:string)=>{
    setColumn(id);setLabel(draft.appearance.columnUnitLabels?.[id]??"");setUnit("");setError("");
  };
  const show=()=>{
    if(!allowed||!dialog.current||dialog.current.open)return;
    setCaptured(scope);setKind("label");choose("");setNotice("");dialog.current.showModal();
  };
  const close=()=>{
    if(writing.current)return;
    setCaptured(undefined);setError("");dialog.current?.close();
    trigger.current?.focus({preventScroll:true});
  };
  async function apply(){
    if(!allowed||!captured||stale||!measure||writing.current||!valid)return;
    writing.current=true;setBusy(true);setError("");let saved=false;
    try{
      const names={...draft.appearance.columnUnitLabels};
      let next:MatrixDraft;
      if(kind==="label"){
        const labelText=label.trim();
        if(labelText) names[column]=labelText;
        else delete names[column];
        const columnUnitLabels=readMatrixUnitLabels(names);
        if(JSON.stringify(columnUnitLabels)===JSON.stringify(draft.appearance.columnUnitLabels??{})){
          setNotice("展示注记未改变，没有写入。");saved=true;return;
        }
        next={...draft,appearance:{...draft.appearance,columnUnitLabels:Object.keys(columnUnitLabels).length?columnUnitLabels:undefined}};
      }else if(kind==="register"){
        if(!registration)return;
        next=registration;
      }else{
        if(!conversion)return;
        names[column]="整列已换算"; // Replace the old note and keep the new registered unit visible on the output.
        const rows=draft.spec.rows.map((row,index)=>({...row,values:row.values.map((v,c)=>c===at?conversion!.values[index]:v)}));
        const measures=draft.spec.measures.map((m,index)=>index===at?{...m,unit:conversion!.to}:m);
        next={...draft,spec:{...draft.spec,rows,measures},presentation:migratedPresentation,appearance:{...draft.appearance,columnUnitLabels:Object.keys(names).length?names:undefined},
          ...(draft.publicMeasurements&&{publicMeasurements:draft.publicMeasurements.map(entry=>entry.columnId===column?{...entry,handEdited:true}:entry)})};
      }
      if(await commit(next,captured)){
        saved=true;
        setNotice(kind==="label"?"已保存展示注记，数值和登记单位未变。":
          kind==="register"?`已登记原时间单位 ${unit}。现有数值和来源未变，可撤销。`:"已换算整列，可撤销；来源未换。");
      }
      else setError("保存未确认。本次选择保留，请核对作品版本。");
    }catch(e){setError(e instanceof Error?e.message:"单位设置失败。");}
    finally{writing.current=false;setBusy(false);if(saved)close();}
  }
  return <>
    <button ref={trigger} type="button" disabled={!allowed} onClick={show}>指标列单位…</button>
    {notice&&<p role="status">{notice}</p>}
    <dialog className={`${dialogs.panel} ${ui.dialog} ${ui.unitDialog} ${ui.rectangleDialog} ${ui.scopeDialog}`} ref={dialog} aria-labelledby="matrix-unit-dialog-title" onCancel={e=>{e.preventDefault();close();}}>
      <header><h2 id="matrix-unit-dialog-title">指标列单位</h2></header>
      <div className={ui.rectangleBody}>
      <label>指标列 <select value={column} disabled={busy||stale} onChange={e=>choose(e.target.value)}>
        <option value="">请选择</option>
        {ids.map((id,i)=><option key={id} value={id}>{draft.spec.measures[i].label}{draft.spec.measures[i].unit?`（${draft.spec.measures[i].unit}）`:""}</option>)}
      </select></label>
      <label>单位操作 <select value={kind} disabled={busy||stale} onChange={e=>{
        const next=e.target.value;
        setKind(next==="register"||next==="convert"?next:"label");setUnit("");setError("");
      }}>
        <option value="label">只添加展示注记</option>
        {draft.spec.kind==="matrix"&&!draft.boxTransfer&&!draft.intervalTransfer&&
          <option value="register">登记原时间单位（不换算）</option>}
        <option value="convert">换算整列数值和登记单位</option>
      </select></label>
      {measure&&kind==="label"&&<>
        <label>单位展示注记 <input value={label} maxLength={32} disabled={busy||stale} onChange={e=>setLabel(e.target.value)}/></label>
        <p>这是注记，输出保留登记单位：{measure.unit??"未注明"}。留空清除原注记，不改原值。</p>
      </>}
      {measure&&kind==="register"&&<>
        <p>当前登记单位：{measure.unit??"未登记"}。请依据原记录选择这列数值原本就使用的单位；不会从指标名或展示注记推断。</p>
        {measure.unit===undefined ? <>
          <label>现有数值原单位 <select value={unit} disabled={busy||stale} onChange={e=>{setUnit(e.target.value);setError("");}}>
            <option value="">请选择</option>
            {approvedTimeUnits.map(id=><option key={id} value={id}>{id}</option>)}
          </select></label>
          {registration&&<div className={ui.rangeScope}>
            <strong>登记「{measure.label}」的原时间单位：{unit}</strong>
            <small>整列 {draft.spec.rows.length} 格（含隐藏行）。原值、0、缺测和逐格出处全部保留；若要改变数值，请另选换算。</small>
          </div>}
        </> : <p>已有登记单位，不能直接替换。请选换算，或点取消。</p>}
      </>}
      {measure&&kind==="convert"&&<>
        {measure.unit===undefined&&<p>这列尚未登记原单位。知道原数的实际时间单位时，请先选择「登记原时间单位（不换算）」。</p>}
        <label>目标时间单位 <select value={unit} disabled={busy||stale} onChange={e=>setUnit(e.target.value)}>
          <option value="">请选择</option>
          {approvedTimeUnits.map(id=><option key={id} value={id}>{id}</option>)}
        </select></label>
        {conversion&&<>
          <div className={ui.rangeScope}>
            <strong>整列 {draft.spec.rows.length} 格：{conversion.from} → {conversion.to}</strong>
            <small>其中 {draft.spec.rows.filter(row=>row.hidden).length} 个隐藏格。0 和缺测保留；涉及原值，跨列加权图请重新核对权重。</small>
          </div>
          <ul className={ui.unitSamples} aria-label="整列换算预览">{conversion.values.slice(0,4).map((value,i)=>{
            const row=draft.spec.rows[i];
            return <li key={draft.rowIds?.[i]??i}>
              <span>第 {i+1} 行 · {row.name}{row.sourceObservation !== undefined && ` · 原点 ${row.sourceObservation}`}{row.hidden&&"（隐藏）"}</span>
              <strong>{row.values[at]??"缺测"} → {value??"缺测"}</strong>
            </li>;
          })}</ul>
          {conversion.values.length>4&&<small>显示前 4 格，确认后换算整列（含其余 {conversion.values.length - 4} 格）。</small>}
        </>}
      </>}
      {stale&&<p role="alert">作品版本已变化，请重新选择指标列。</p>}
      {(issue||error)&&<p role="alert">{issue||error}</p>}
      </div>
      <footer className={dialogs.actions}>
        <button type="button" onClick={close} disabled={busy}>取消单位设置</button>
        <button className={ui.unitCommit} type="button" onClick={()=>void apply()} disabled={busy||stale||!measure||!valid}>
          {kind==="convert"?"确认换算整列":kind==="register"?"确认登记原单位":"保存展示注记"}
        </button>
      </footer>
    </dialog>
  </>;
}
