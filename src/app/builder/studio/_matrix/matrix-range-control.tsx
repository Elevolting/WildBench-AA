"use client";

import {createContext,useContext,useRef,useState,type ReactNode} from "react";
import type {MatrixDraft} from "../../../../shared/matrix-document";
import {applyCellDisplay,matrixCellKey,matrixCellRect,type CellDisplayChange,type CellId} from "../../../../shared/matrix-cell-appearance";
import {approvedTimeUnits} from "../../../../shared/matrix-column-unit";
import {planMatrixRangeTimeConversion,wholeMatrixRangeUnitColumns} from "../../../../shared/matrix-range-unit";
import {useUnsavedWarning} from "../../use-unsaved-warning";
import dialogs from "../../editor-dialog.module.css";
import ui from "./matrix-rect-paste-control.module.css";

type Scope={library?:string;work?:string|null;version?:number};
type Rect={ first?: CellId; last?: CellId; scope: Scope };
const empty:CellId={row:"",column:""};
const Picked=createContext<ReadonlySet<string>|undefined>(undefined);
export function useMatrixRangeCells(){return useContext(Picked);}
function locate(node:EventTarget|null):CellId|undefined{
  if(!(node instanceof HTMLElement))return;
  const cell=node.closest<HTMLElement>("[data-paste-row][data-paste-column]");
  const row=cell?.dataset.pasteRow,column=cell?.dataset.pasteColumn;
  if(row&&column)return {row,column};
}
export function MatrixRangeControl({draft,scope,disabled,commit,children}:{
  draft:MatrixDraft;scope:Scope;disabled:boolean;
  commit:(next:MatrixDraft,expected:Scope)=>Promise<boolean>;children:ReactNode;
}){
  const [cursor,setCursor]=useState<CellId>();
  const [range,setRange]=useState<Rect>();
  const [picking,setPicking]=useState(false);
  const [colorMode,setColorMode]=useState<"keep"|"apply"|"clear">("keep");
  const [color,setColor]=useState("#ceeadf");
  const [digits,setDigits]=useState("keep");
  const [timeUnit,setTimeUnit]=useState("");
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const busyRef=useRef(false),dialog=useRef<HTMLDialogElement>(null),focus=useRef<HTMLElement|null>(null);
  const pointer=useRef<{id:number;from:CellId}|null>(null);
  const rows=draft.rowIds??[],columns=draft.columnIds??[];
  const ready=Boolean(!disabled&&scope.library&&scope.work&&scope.version&&rows.length&&columns.length);
  const stale=Boolean(range&&(scope.library!==range.scope.library||scope.work!==range.scope.work||scope.version!==range.scope.version));
  useUnsavedWarning(Boolean(range&&(picking||busy||colorMode!=="keep"||digits!=="keep"||timeUnit)));
  let chosen:CellId[]|undefined,invalid="";
  if(range?.first?.row&&range.first.column&&range?.last?.row&&range.last.column&&!stale){
    try{chosen=matrixCellRect(rows,columns,range.first,range.last);}
    catch(issue){invalid=issue instanceof Error?issue.message:String(issue);}
  }
  let wholeColumns: string[] = [], unitIssue = "";
  let unitPlan: ReturnType<typeof planMatrixRangeTimeConversion> | undefined;
  if(chosen){
    try{
      wholeColumns=wholeMatrixRangeUnitColumns(draft,chosen);
      if(timeUnit)unitPlan=planMatrixRangeTimeConversion(draft,chosen,timeUnit);
    }catch(issue){unitIssue=issue instanceof Error?issue.message:String(issue);}
  }
  const stylePending=colorMode!=="keep"||digits!=="keep";
  const setEnd=(key:"first"|"last",part:keyof CellId,value:string)=>{
    setRange(old=>old?{...old,[key]:{...(old[key]??empty),[part]:value}}:old);
  };
  const enter=(onGrid:boolean)=>{
    if(!ready||busyRef.current||!dialog.current||dialog.current.open)return;
    focus.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
    setRange({first:onGrid?undefined:cursor,last:onGrid?undefined:cursor,scope});
    setError("");setNotice("");setColorMode("keep");setDigits("keep");setTimeUnit("");setPicking(onGrid);
    if(!onGrid)dialog.current.showModal();
  };
  function close(){
    if(busyRef.current)return;
    pointer.current=null;dialog.current?.close();setRange(undefined);setPicking(false);setError("");
    focus.current?.focus({preventScroll:true});
  }
  function review(next:Rect){
    if(!dialog.current||dialog.current.open)return;
    setRange(next);setPicking(false);dialog.current.showModal();
  }
  async function apply(){
    if(!range||!chosen||stale||!ready||busyRef.current)return;
    busyRef.current=true;setBusy(true);setError("");let closed=false;
    try{
      if(timeUnit){
        if(!unitPlan||stylePending)return;
        if(await commit(unitPlan.next,range.scope)){
          closed=true;
          setNotice(`已将 ${unitPlan.plans.length} 个完整指标列换算为 ${timeUnit}，可整次撤销；原来源不变。`);
        }else setError("未确认保存，已保留换算预览。请核对当前作品版本。");
        return;
      }
      const patch:CellDisplayChange={
        ...(colorMode!=="keep"?{color:colorMode==="clear"?null:color}:{}),
        ...(digits!=="keep"?{decimals:digits==="clear"?null:Number(digits)}:{}),
      };
      const cells=draft.appearance.cellDisplay??[];
      const numeric=digits==="keep"?[]:chosen.filter(id=>draft.spec.measures[columns.indexOf(id.column)]?.format!=="date");
      if(patch.color===undefined&&!numeric.length)throw new TypeError("日期列不支持小数位，未应用。");
      // Colour still covers date cells when only their number formatting is skipped.
      const painted=patch.color===undefined?cells:applyCellDisplay(cells,chosen,{color:patch.color});
      const next=patch.decimals===undefined||!numeric.length?painted:applyCellDisplay(painted,numeric,{decimals:patch.decimals});
      const targets=patch.color===undefined?numeric:chosen;
      if(JSON.stringify(cells)===JSON.stringify(next)){closed=true;setNotice("样式没有变化，没有写入。");return;}
      const appearance={...draft.appearance,cellDisplay:next.length?next:undefined};
      if(await commit({...draft,appearance},range.scope)){closed=true;setNotice(`已设置 ${targets.length} 格的显示样式，可整次撤销。`);}
      else setError("未确认保存，已保留预览。请核对作品状态。");
    }catch(issue){setError(issue instanceof Error?issue.message:"范围外观保存失败。");}
    finally{busyRef.current=false;setBusy(false);if(closed)close();}
  }
  const rowLabel=(row:string)=>{
    const i=rows.indexOf(row);
    if(i<0)return "已失效的行";
    const item=draft.spec.rows[i];
    return `第 ${i+1} 行 · ${item.name} · ${item.provider} · ${row.slice(-10)}${item.hidden?"（已隐藏）":""}`;
  };
  const dateCount=chosen?.filter(id=>draft.spec.measures[columns.indexOf(id.column)]?.format==="date").length??0;
  const field=(end:"first"|"last",kind:keyof CellId,label:string)=><label>{label} <select value={range?.[end]?.[kind]??""}
    disabled={busy||stale} onChange={e=>setEnd(end,kind,e.target.value)}>
    <option value="">请选择</option>
    {(kind==="row"?rows:columns).map((value,i)=><option key={value} value={value}>{kind==="row"
      ?rowLabel(value):draft.spec.measures[i].label}</option>)}
  </select></label>;
  return <Picked.Provider value={chosen?new Set(chosen.map(matrixCellKey)):undefined}>
    <section
      onFocusCapture={e=>{const at=locate(e.target);if(at&&!picking)setCursor(at);}}
      onPointerDownCapture={e=>{
        const at=locate(e.target);if(!at)return;
        if(!picking){setCursor(at);return;}
        if(!range||!e.isPrimary||e.button!==0)return;
        e.preventDefault();e.stopPropagation();
        pointer.current={id:e.pointerId,from:at};
        if(!range.first)setRange({...range,first:at});
      }}
      onPointerCancelCapture={()=>{pointer.current=null;}}
      onPointerUpCapture={e=>{
        if(!picking||!range||!pointer.current||pointer.current.id!==e.pointerId)return;
        const at=locate(e.currentTarget.ownerDocument.elementFromPoint(e.clientX,e.clientY));
        const from=pointer.current.from;pointer.current=null;if(!at)return;
        e.preventDefault();e.stopPropagation();
        const start=range.first??from;
        if(matrixCellKey(from)!==matrixCellKey(at)||matrixCellKey(start)!==matrixCellKey(at))review({...range,first:start,last:at});
      }}>
      <button type="button" disabled={!ready||picking} onClick={()=>enter(true)}>框选格子</button>
      <button type="button" disabled={!ready||picking} onClick={()=>enter(false)}>批量显示样式…</button>
      {picking&&<p role="status">从起点拖到终点，也可分别点两个格子。<button type="button" onClick={close}>取消框选</button></p>}
      {notice&&<p role="status">{notice}</p>}
      {children}
      <dialog ref={dialog} className={`${dialogs.panel} ${ui.dialog} ${ui.unitDialog} ${ui.rectangleDialog} ${ui.scopeDialog}`} aria-labelledby="matrix-range-title" onCancel={e=>{e.preventDefault();close();}}>
        <header><h2 id="matrix-range-title">批量显示样式</h2></header>
        <div className={ui.rectangleBody}>
        {chosen&&<div className={ui.rangeScope} role="status">
          <strong>选中 {chosen.length} 格</strong>
          <span>第 {rows.indexOf(range?.first?.row??"")+1} 行 · {draft.spec.measures[columns.indexOf(range?.first?.column??"")]?.label} →
            第 {rows.indexOf(range?.last?.row??"")+1} 行 · {draft.spec.measures[columns.indexOf(range?.last?.column??"")]?.label}</span>
          <small>其中 {chosen.filter(id=>draft.spec.rows[rows.indexOf(id.row)].hidden).length} 个隐藏格。选择显示样式时不改原值或单位；单位换算需单独确认。</small>
          {digits!=="keep"&&dateCount>0&&<small>{dateCount} 个日期格不改小数位{colorMode!=="keep"?"，仍应用底色":""}。</small>}
        </div>}
        {field("first","row","起点行")}{field("first","column","起点列")}
        {field("last","row","终点行")}{field("last","column","终点列")}
        <label>格底色 <select disabled={busy||stale||Boolean(timeUnit)} value={colorMode} onChange={e=>setColorMode(e.target.value as typeof colorMode)}>
          <option value="keep">保持原样</option><option value="apply">指定底色</option><option value="clear">恢复默认</option>
        </select></label>
        {colorMode==="apply"&&<label>底色色值 <input type="color" value={color} onChange={e=>setColor(e.target.value)} disabled={busy||stale}/></label>}
        <label>小数位 <select disabled={busy||stale||Boolean(timeUnit)} value={digits} onChange={e=>setDigits(e.target.value)}>
          <option value="keep">保持原样</option><option value="clear">跟随列设置</option>
          {Array.from({length:9},(_,n)=><option key={n} value={n}>{n} 位</option>)}
        </select></label>
        {chosen&&<section aria-label="所选整列单位换算">
          <label>另选操作：所选整列时间单位 <select value={timeUnit}
            disabled={busy||stale||stylePending||(!wholeColumns.length&&!timeUnit)} onChange={e=>{setTimeUnit(e.target.value);setError("");}}>
            <option value="">不换算</option>
            {approvedTimeUnits.map(unit=><option key={unit} value={unit}>{unit}</option>)}
          </select></label>
          <small>只支持已登记的 ms、s、min；要调整单位，请框选指标列的全部原始行（含隐藏行）。不会一起改显示样式。</small>
          {unitIssue&&(timeUnit?<p role="alert">{unitIssue}</p>:!wholeColumns.length?<p>{unitIssue}</p>:null)}
          {unitPlan&&<>
            <p>确认将 {unitPlan.plans.length} 列共 {chosen.length} 格换算；每列 {rows.length} 行，
              其中 {draft.spec.rows.filter(row=>row.hidden).length} 行已隐藏。0 与缺测保持区别；已有加权视图请重新核对。</p>
            <ul aria-label="各完整指标列换算预览">{unitPlan.plans.map(plan=><li key={plan.id}>
              <strong>第 {plan.index+1} 列 · {plan.label}：{plan.from} → {plan.to}</strong>
              <ul>{plan.previous.slice(0,4).map((value,index)=><li key={rows[index]}>
                第 {index+1} 行 · {draft.spec.rows[index].name}{draft.spec.rows[index].hidden&&"（隐藏）"}：
                {value??"缺测"} → {plan.values[index]??"缺测"}
              </li>)}</ul>
            </li>)}</ul>
            {rows.length>4&&<small>每列显示前 4 行，确认后换算整列。</small>}
          </>}
        </section>}
        {stale&&<p role="alert">作品版本已变化，请重新框选。</p>}
        {(error||invalid)&&<p role="alert">{error||invalid}</p>}
        </div>
        <footer className={dialogs.actions}>
          <button type="button" disabled={busy} onClick={close}>取消样式设置</button>
          <button type="button" className={ui.unitCommit} disabled={busy||stale||!chosen||(timeUnit?(!unitPlan||stylePending):(colorMode==="keep"&&(digits==="keep"||dateCount===chosen.length)))} onClick={()=>void apply()}>{timeUnit?"确认换算所选整列":"确认设置范围"}</button>
        </footer>
      </dialog>
    </section>
  </Picked.Provider>;
}
