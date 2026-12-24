"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { MatrixDraft } from "../../../../shared/matrix-document";
import { originalRelationshipRestoreNotice, type MatrixChartRequest } from "../../../../shared/charts/matrix-chart-projection";
import { projectMatrixGalleryTarget } from "./project-matrix-gallery-target";
import { matrixGalleryDisplayNotice } from "./matrix-gallery-display-notice";
import { boxStatisticColumns } from "../../../../shared/charts/box-columns";
import { createProtectedBoxDocument, type ProtectedBoxDocument } from "../../../../shared/charts/protected-box-document";
import { useUnsavedWarning } from "../../use-unsaved-warning";
import { createMatrixGalleryCopy, createProtectedMatrixGalleryCopy, LegacyMatrixGalleryCopy,
  type LegacyMatrixGalleryCopyConfirmation, type MatrixGalleryOrigin } from "./create-matrix-gallery-copy";
import dialogs from "../../editor-dialog.module.css";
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
  const [legacy,setLegacy]=useState<LegacyMatrixGalleryCopyConfirmation>();
  useUnsavedWarning(saving || Boolean(captured && !saved));
  useLayoutEffect(()=>{
    activeMatch.current=matches;
    if(owner.current.library===origin.library&&owner.current.id===origin.id)return;
    owner.current={library:origin.library,id:origin.id};
    selectionInstance.current+=1;
    dialog.current?.close();
    setCaptured(undefined);setSaved(undefined);setError("");setLegacy(undefined);
  },[matches,origin.library,origin.id]);
  let preview: ReturnType<typeof projectMatrixGalleryTarget> | undefined, invalid="";
  let protectedPreview: ProtectedBoxDocument | undefined;
  const protectedSource = captured?.draft.boxTransfer;
  const native = captured?.draft.spec.kind === "baseline" || captured?.draft.spec.kind === "cumulative" ? captured.draft.spec : undefined;
  if(captured) try {
    if(protectedSource) protectedPreview=createProtectedBoxDocument(captured.draft,captured.origin,rows);
    else preview=projectMatrixGalleryTarget(captured.draft,{kind,columns,rows});
  }
  catch(error){invalid=error instanceof Error ? error.message : String(error);}
  function resetLegacy() {
    if (!legacy) return;
    setLegacy(undefined);
    setError("");
  }
  function open(){
    if(disabled||running.current||!matches(origin)||!draft.columnIds||!draft.rowIds||!draft.columnIds.length) return;
    selectionInstance.current+=1;setSaved(undefined);setError("");setKind(draft.spec.kind === "baseline" || draft.spec.kind === "cumulative" ? draft.spec.kind : "column");setLegacy(undefined);
    setCaptured({origin,draft});setColumns([draft.columnIds[0]]);
    setRows(draft.rowIds.filter((_,i)=>!draft.spec.rows[i].hidden));
    dialog.current?.showModal();
  }
  function close(){
    if(running.current)return;
    selectionInstance.current+=1;dialog.current?.close();setCaptured(undefined);trigger.current?.focus({preventScroll:true});
  }
  async function confirm(){
    if(!captured||(!preview&&!protectedPreview)||saved||running.current)return;
    const incarnation=selectionInstance.current;
    const current=()=>Boolean(dialog.current?.open&&activeMatch.current(captured.origin)&&incarnation===selectionInstance.current);
    if(!current()){setError("原矩阵版本已经变化，请在原作品重新预览。");return;}
    running.current=true;setSaving(true);setError("");
    try{
      const receipt=protectedPreview
        ? await createProtectedMatrixGalleryCopy(captured.origin,{rows,expected:protectedPreview},current)
        : await createMatrixGalleryCopy(captured.origin,{kind,columns,rows,confirmLegacyCopy:legacy},current);
      if(incarnation===selectionInstance.current){setSaved(receipt);setLegacy(undefined);}
    }
    catch(error){
      if(incarnation===selectionInstance.current){
        setLegacy(error instanceof LegacyMatrixGalleryCopy ? error.confirmation : undefined);
        setError(error instanceof Error?error.message:String(error));
      }
    }
    finally{running.current=false;setSaving(false);}
  }
  const columnIds=captured?.draft.columnIds??[], rowIds=captured?.draft.rowIds??[];
  const locked=saving||Boolean(saved);
  const displayNotice=matrixGalleryDisplayNotice(captured?.draft.presentation);
  return <>
    <button type="button" ref={trigger} id="studio-matrix-copy-gallery" className={styles.chipBtn} disabled={disabled} onClick={open}>复制到图表库…</button>
    <dialog ref={dialog} className={`${dialogs.panel} ${ui.dialog} ${ui.unitDialog} ${ui.rectangleDialog}`} aria-labelledby="matrix-gallery-copy-title"
      onCancel={event=>{event.preventDefault();close();}}>
      <header><h2 id="matrix-gallery-copy-title">复制为可编辑图表</h2></header>
      <div className={ui.rectangleBody}>
        {captured&&<>
          <p>原矩阵：<strong>{captured.draft.spec.title}</strong>{!protectedSource && " · " + captured.origin.id.slice(-8)} · v{captured.origin.version}</p>
          {protectedSource ? <>
            <p>目标图型：<strong>原生分位箱线图</strong>。原矩阵不动，五数列必须一起复制，不带入权重和外框。</p>

          </> : native ? <>
            <p>目标图型：<strong>{native.kind === "baseline" ? "原生参考线对照榜" : "原生经验累计分布"}</strong>。原矩阵不动，保留唯一原始指标和所选原值。</p>
            {native.kind === "baseline" && native.reference && <p>作者参考线：{native.reference.label} · {String(native.reference.value)}{native.measures[0].unit ? " " + native.measures[0].unit : ""}。不会用选中模型重算参考线。</p>}
            {native.kind === "cumulative" && <p>经验累计比例按本次选中的有效观测重新计算，缺测不计入分母，零值和并列保留，不从综合分推算。</p>}
          </> : <>
          <p>以原表顺序复制参评项，保留原数值、零值、缺测、单位和整体出处。原矩阵不动，不带入权重和外框。</p>
          {displayNotice &&
            <p role="note">{displayNotice}本次可将原值复制为下面的其他图型。</p>}
          <label>目标图型<select value={kind} disabled={locked} onChange={event=>{
            const next=event.target.value as MatrixChartRequest["kind"];resetLegacy();setKind(next);
            if(next==="column")setColumns(columns.slice(0,1));
          }}>
            <option value="column">指标柱图（单列）</option>
            <option value="group">并列柱图（至少两列相同单位）</option>
            <option value="stack">原始堆叠（同单位、同总量的组成项）</option>
            <option value="multiples">基准小多图（单位可分别保留）</option>
          </select></label>
          {kind === "group" && <p role="note">并列图共用正向线性数值轴；仅选择明确登记的同单位列。各列优劣方向保存在原值元数据中，不用于翻转柱轴。</p>}
          <details><summary>为何没有原生散点图或帕累托图？</summary>
            <p role="note">{originalRelationshipRestoreNotice}</p>
          </details>
          <fieldset className={ui.matrixCopyChoices} disabled={locked}><legend>原值指标列（按这里的原表顺序）</legend>
            {columnIds.map((id,i)=><label key={id}>
              <input type={kind==="column"?"radio":"checkbox"} name={kind==="column"?"matrix-gallery-column":undefined} checked={columns.includes(id)}
                onChange={event=>{
                  const on=event.target.checked;resetLegacy();
                  setColumns(before=>kind==="column"?[id]:columnIds.filter(key=>key===id?on:before.includes(key)));
                }}/>{captured.draft.spec.measures[i].label} · {captured.draft.spec.measures[i].unit ?? "单位未注明"}
            </label>)}
          </fieldset>
          </>}
          <details className={ui.matrixCopyChoices} open={protectedSource || native ? true : undefined}>
            <summary>参评行（已选 {rows.length} 项，隐藏项不带入）</summary>
            {rowIds.map((id,i)=>{
              const row=captured.draft.spec.rows[i];
              return row.hidden?null:<label key={id}><input type="checkbox" disabled={locked} checked={rows.includes(id)}
                onChange={event=>{const on=event.target.checked;resetLegacy();setRows(before=>rowIds.filter(key=>key===id?on:before.includes(key)));}}
              />{row.name} · {row.provider}{protectedSource
                ? ` · 当前第 ${i+1} 行${row.sourceObservation === undefined ? "" : ` · 来源记录第 ${row.sourceObservation} 条`}`
                : `${row.sourceObservation === undefined ? "" : ` · ${row.group} · 原图第 ${row.sourceObservation} 点`} · ${id.slice(-8)}`}</label>;
            })}
          </details>
          {protectedSource && <>
            <p>原指标：<strong>{protectedSource.sourceMeasure.label}</strong> · {protectedSource.sourceMeasure.unit ?? "单位未注明"}
              {" · "}{protectedSource.sourceMeasure.better === "lower" ? "越低越好" : "越高越好"}
              {" · "}{protectedSource.sourceMeasure.scale === "log" ? "对数轴" : "线性轴"}
              {" · "}{protectedSource.sourceMeasure.reversed ? "反向" : "正向"}</p>
            <p>固定五列：{boxStatisticColumns(protectedSource.whiskerPercentiles).map(item=>item.label).join("、")}。</p>
            <p>原行绑定只留在工作库副本中，不随普通图表 JSON、PNG 或公开输出分享。</p>
          </>}
          {protectedPreview && <p role="status">复制 {protectedPreview.document.spec.rows.length} 项原始五数记录，保留名称、零值和精确尾须。</p>}
          {preview && <p role="status">复制 {preview.rows} 项、{preview.columns} 列。
            {preview.omittedCellSources > 0 && `选中项有 ${preview.omittedCellSources} 个逐格出处；图表库不承载该层，仍保留在原矩阵。`}</p>}
        </>}
        {(error||invalid)&&<p role="alert">{error||invalid}</p>}
        {saved&&<p role="status">独立图表副本已核实 · v{saved.version} · 记录 {saved.id.slice(-8)}</p>}
      </div>
      <footer className={dialogs.actions}>
        <button type="button" disabled={saving} onClick={close}>{saved?"关闭":"取消复制"}</button>
        {!saved && <button type="button" className={ui.unitCommit} disabled={(!preview&&!protectedPreview)||saving} onClick={()=>void confirm()}>{legacy ? "保留旧副本并另建" : "创建独立图表副本"}</button>}
        {saved&&captured&&matches(captured.origin)&&<a href={"/builder/charts?open="+encodeURIComponent(saved.id)}>打开图库副本</a>}
      </footer>
    </dialog>
  </>;
}
