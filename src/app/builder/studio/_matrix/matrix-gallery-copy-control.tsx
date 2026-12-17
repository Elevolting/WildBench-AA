"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { MatrixDraft } from "../../../../shared/matrix-document";
import { projectMatrixToGallery, type MatrixChartRequest } from "../../../../shared/charts/matrix-chart-projection";
import { useUnsavedWarning } from "../../use-unsaved-warning";
import { createMatrixGalleryCopy, type MatrixGalleryOrigin } from "./create-matrix-gallery-copy";
import ui from "./matrix-rect-paste-control.module.css";
import styles from "../../builder.module.css";

export function MatrixGalleryCopyControl({ origin, draft, disabled, matches }: {
  origin: MatrixGalleryOrigin; draft: MatrixDraft; disabled: boolean; matches: (origin: MatrixGalleryOrigin) => boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null), trigger=useRef<HTMLButtonElement>(null), running=useRef(false);
  const selectionInstance=useRef(0);
  const activeMatch=useRef(matches);
  const owner=useRef({library:origin.library,id:origin.id});
  const [captured,setCaptured]=useState<{ origin: MatrixGalleryOrigin; draft: MatrixDraft }>();
  const [kind,setKind]=useState<MatrixChartRequest["kind"]>("column");
  const [columns,setColumns]=useState<string[]>([]),[rows,setRows]=useState<string[]>([]);
  const [saving,setSaving]=useState(false),[error,setError]=useState("");
  const [saved,setSaved]=useState<{id:string;version:number}>();
  useUnsavedWarning(saving || Boolean(captured && !saved));
  useLayoutEffect(()=>{
    activeMatch.current=matches;
    if(owner.current.library===origin.library&&owner.current.id===origin.id)return;
    owner.current={library:origin.library,id:origin.id};
    selectionInstance.current+=1;
    dialog.current?.close();
    setCaptured(undefined);setSaved(undefined);setError("");
  },[matches,origin.library,origin.id]);
  let preview: ReturnType<typeof projectMatrixToGallery> | undefined, invalid="";
  if(captured) try { preview=projectMatrixToGallery(captured.draft,{kind,columns,rows}); }
  catch(error){invalid=error instanceof Error ? error.message : String(error);}
  function open(){
    if(disabled||running.current||!matches(origin)||!draft.columnIds||!draft.rowIds||!draft.columnIds.length) return;
    selectionInstance.current+=1;setSaved(undefined);setError("");setKind("column");
    setCaptured({origin,draft});setColumns([draft.columnIds[0]]);
    setRows(draft.rowIds.filter((_,i)=>!draft.spec.rows[i].hidden));
    dialog.current?.showModal();
  }
  function close(){
    if(running.current)return;
    selectionInstance.current+=1;dialog.current?.close();setCaptured(undefined);trigger.current?.focus({preventScroll:true});
  }
  async function confirm(){
    if(!captured||!preview||saved||running.current)return;
    const incarnation=selectionInstance.current;
    const current=()=>Boolean(dialog.current?.open&&activeMatch.current(captured.origin)&&incarnation===selectionInstance.current);
    if(!current()){setError("原矩阵版本已经变化，请在原作品重新预览。");return;}
    running.current=true;setSaving(true);setError("");
    try{
      const receipt=await createMatrixGalleryCopy(captured.origin,{kind,columns,rows},current);
      if(incarnation===selectionInstance.current)setSaved(receipt);
    }
    catch(error){
      if(incarnation===selectionInstance.current)setError(error instanceof Error?error.message:String(error));
    }
    finally{running.current=false;setSaving(false);}
  }
  const columnIds=captured?.draft.columnIds??[], rowIds=captured?.draft.rowIds??[];
  const locked=saving||Boolean(saved);
  return <>
    <button type="button" ref={trigger} id="studio-matrix-copy-gallery" className={styles.chipBtn} disabled={disabled} onClick={open}>复制到图表库…</button>
    <dialog ref={dialog} className={`${ui.dialog} ${ui.unitDialog} ${ui.rectangleDialog}`} aria-labelledby="matrix-gallery-copy-title"
      onCancel={event=>{event.preventDefault();close();}}>
      <header><h2 id="matrix-gallery-copy-title">复制为可编辑图表</h2></header>
      <div className={ui.rectangleBody}>
        {captured&&<>
          <p>原矩阵：<strong>{captured.draft.spec.title}</strong> · {captured.origin.id.slice(-8)} · v{captured.origin.version}</p>
          <p>以原表顺序复制参评项，保留原数值、零值、缺测、单位和整体出处。原矩阵不动，不带入权重和外框。</p>
          {captured.draft.presentation?.viewMode === "radar" &&
            <p>当前雷达按可见模型逐列归一化，图库雷达使用原值共同刻度，不能等价复制。本次可将原值复制为下面的其他图型。</p>}
          <label>目标图型<select value={kind} disabled={locked} onChange={event=>{
            const next=event.target.value as MatrixChartRequest["kind"];setKind(next);
            if(next==="column")setColumns(columns.slice(0,1));
          }}>
            <option value="column">指标柱图（单列）</option>
            <option value="group">并列柱图（至少两列相同单位）</option>
            <option value="stack">原始堆叠（同单位、同总量的组成项）</option>
            <option value="multiples">基准小多图（单位可分别保留）</option>
          </select></label>
          <fieldset className={ui.matrixCopyChoices} disabled={locked}><legend>原值指标列（按这里的原表顺序）</legend>
            {columnIds.map((id,i)=><label key={id}>
              <input type={kind==="column"?"radio":"checkbox"} name={kind==="column"?"matrix-gallery-column":undefined} checked={columns.includes(id)}
                onChange={event=>{
                  const on=event.target.checked;
                  setColumns(before=>kind==="column"?[id]:columnIds.filter(key=>key===id?on:before.includes(key)));
                }}/>{captured.draft.spec.measures[i].label} · {captured.draft.spec.measures[i].unit ?? "单位未注明"}
            </label>)}
          </fieldset>
          <details className={ui.matrixCopyChoices}><summary>参评行（已选 {rows.length} 项，隐藏项不带入）</summary>
            {rowIds.map((id,i)=>{
              const row=captured.draft.spec.rows[i];
              return row.hidden?null:<label key={id}><input type="checkbox" disabled={locked} checked={rows.includes(id)}
                onChange={event=>{const on=event.target.checked;setRows(before=>rowIds.filter(key=>key===id?on:before.includes(key)));}}
              />{row.name} · {row.provider}{row.sourceObservation !== undefined && ` · ${row.group} · 原图第 ${row.sourceObservation} 点`} · {id.slice(-8)}</label>;
            })}
          </details>
          {preview && <p role="status">复制 {preview.rows} 项、{preview.columns} 列。
            {preview.omittedCellSources > 0 && `选中项有 ${preview.omittedCellSources} 个逐格出处；图表库不承载该层，仍保留在原矩阵。`}</p>}
        </>}
        {(error||invalid)&&<p role="alert">{error||invalid}</p>}
        {saved&&<p role="status">独立图表副本已核实 · v{saved.version} · 记录 {saved.id.slice(-8)}</p>}
      </div>
      <footer className={ui.actions}>
        <button type="button" disabled={saving} onClick={close}>{saved?"关闭":"取消复制"}</button>
        {!saved && <button type="button" className={ui.unitCommit} disabled={!preview||saving} onClick={()=>void confirm()}>创建独立图表副本</button>}
        {saved&&captured&&matches(captured.origin)&&<a href={"/builder/charts?open="+encodeURIComponent(saved.id)}>打开图库副本</a>}
      </footer>
    </dialog>
  </>;
}
