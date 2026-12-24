"use client";

import {useRef} from "react";
import type {Item} from "../../../shared/work-items";
import {readProtectedLinkedDocument,projectPublicLinkedDocument,type ProtectedLinkedDocument} from "../../../shared/charts/protected-linked-document";
import {defaultChartAppearance,serializeChartDocument} from "../../../shared/charts/chart-document";
import {WorkspaceMain,WorkspaceHeader} from "../workspace-header";
import {useVerifiedPrivateWork,type PrivateWorkRead,type PrivateWorkPrepare,type PrivateWorkUndoPrepare} from "../verified-private-work-session";
import {downloadJson} from "../download-json";
import {exportChartPng} from "./export-chart-png";
import {ChartPaper,chartDrawing} from "./chart-library-artwork";
import {XYView} from "./xy-view";
import {ProtectedLinkedEditor} from "./protected-linked-editor";
import {protectedLinkedEditGroups} from "./protected-linked-editor-draft";
import paint from "../studio/_matrix/studio-timeline-protected-panel.module.css";
import narrow from "../studio/_matrix/studio-linked-protected-panel.module.css";
import styles from "../builder.module.css";

type Props={library:string;id:string;read:PrivateWorkRead;prepare:PrivateWorkPrepare;prepareUndo?:PrivateWorkUndoPrepare};
function decode(item:Item,library:string,id:string){
  const document=readProtectedLinkedDocument(item.body.document);
  if(item.id!==id||item.body.id!==id||item.body.kind!=="chart"||document.privateOrigin.source.library!==library||
     document.privateOrigin.nativeSource.library!==library)throw new Error("原生档位连线来源不属于当前工作库，未打开。");
  return document;
}
function axisText(axis:ProtectedLinkedDocument["document"]["x"]){
  return axis.label+" · "+(axis.unit??"单位未登记")+" · "+(axis.better==="lower"?"越低越好":"越高越好")+
    " · "+(axis.scale==="log"?"对数轴":"线性轴")+" · "+(axis.reversed?"反向":"正向");
}

export function ProtectedLinkedGalleryWorkspace({library,id,read,prepare,prepareUndo}:Props){
  const state=useVerifiedPrivateWork({library,id,read,prepare,prepareUndo,decode,operationPrefix:"native-linked"});
  const {session,editing,dirty,busy,pending,issue,report}=state;
  const card=useRef<HTMLElement>(null);
  const spec=session?projectPublicLinkedDocument(session.document):undefined;
  const appearance={...defaultChartAppearance,...(spec?.x.unit||spec?.y.unit?{showRegisteredAxisUnits:true as const}:{})};
  const groups=session?protectedLinkedEditGroups(session.document):[];
  const blocked=busy||dirty||Boolean(pending)||!session;
  return <WorkspaceMain className={styles.workspace+" "+paint.workspace}>
    <WorkspaceHeader current="charts" guardStudioExit showWorkVersion={false} actions={null}
      hasUnsavedChangesAction={state.hasUnsaved} commandBusyAction={state.isBusy}/>
    <div className={paint.page+" "+narrow.page} id="gallery-protected-linked" data-id={session?.item.id} data-version={session?.item.version} aria-busy={busy}>
      <header className={paint.panelHead}>
        <div><h1>受保护原生档位连线</h1><p>已保存 {session?"v"+session.item.version:"待核对"} · 独立图表，双重来源绑定不随编辑改变。</p></div>
        <button type="button" className={styles.iconBtn} disabled={blocked} onClick={state.discardAndRead}>重新读回</button>
      </header>
      {issue&&<p role="alert" className={styles.error}>{issue}</p>}
      <p role="status">{busy?"核对中…":report||(!session&&!issue?"正在核对原工作库…":"")}</p>
      {pending&&<section aria-label="待核对的原生图表保存"><p>尚未确认本次写入。只读核对原操作，不再次提交。</p>
        <div className={paint.actions}>
          <button type="button" id="protected-linked-gallery-verify" disabled={busy} className={styles.presetApplyBtn} onClick={()=>void state.verify()}>核对本次保存</button>
          <button type="button" disabled={busy} className={styles.iconBtn} onClick={state.discardAndRead}>放弃待核草稿并重新读回</button>
        </div>
      </section>}
      {session&&spec&&<>
        <div className={paint.actions}>
          <button type="button" id="protected-linked-gallery-edit" className={styles.presetApplyBtn} disabled={busy||editing||Boolean(pending)} onClick={()=>state.setEditing(true)}>编辑原生连线</button>
          <button type="button" id="protected-linked-gallery-undo" className={styles.iconBtn} disabled={blocked||!session.undo.length} onClick={()=>void state.save(session.undo.at(-1)!.body.document,"undo")}>撤销上次保存</button>
        </div>
        {editing&&<ProtectedLinkedEditor key={session.item.version} initial={session.document} revision={session.item.version}
          onSave={wire=>state.save(wire)} onClose={()=>{state.setEditing(false);state.setDirty(false);}}
          onDraftChange={state.setDirty} pendingVerification={Boolean(pending)}/>}
        <section aria-label="原生图表已保存预览与导出">
          <div className={paint.actions}>
            <button type="button" id="protected-linked-gallery-export-json" className={styles.iconBtn} disabled={blocked}
              onClick={()=>void state.withSavedExport(base=>{
                const visual=projectPublicLinkedDocument(base.document);
                downloadJson(serializeChartDocument({spec:visual,appearance}),"native-linked-visual.json");
              })}>普通原生连线 JSON</button>
            <button type="button" id="protected-linked-gallery-export-private" className={styles.iconBtn} disabled={blocked}
              onClick={()=>void state.withSavedExport(base=>downloadJson(base.item.body.document,"wildbench-protected-linked.json"))}>完整私有保护 JSON</button>
            <button type="button" id="protected-linked-gallery-export-png" className={styles.iconBtn} disabled={blocked}
              onClick={()=>void state.withSavedExport(async(_,verify)=>{
                if(!card.current)throw new Error("无法读取已保存预览。");
                await exportChartPng(card.current,"native-linked.png","#ffffff",verify);
              })}>导出 PNG</button>
          </div>
          <p>普通 JSON 不附私有稳定绑定，不能恢复私有作品。</p>
          <div id="studio-linked-preview">
            <ChartPaper spec={spec} drawing={chartDrawing(spec,appearance)} frame={undefined} place="studio" cardRef={card}>
              <XYView spec={spec} registeredUnits={Boolean(appearance.showRegisteredAxisUnits)} authorProof/>
              <div className={paint.figure}>
                <p>X 原轴：{axisText(spec.x)}</p><p>Y 原轴：{axisText(spec.y)}</p>
                <p>保留整组明示顺序或原序，同坐标不合并；样本 0 是原值，— 为缺测。</p>
                {groups.map(group=><section className={paint.record} key={group.name}>
                  <h3>{group.name}</h3><p>{group.explicitOrder?"明示连线顺序":"按原图原序连接"}</p>
                  {group.points.map((point,index)=><p key={point.targetPointId}>{point.name} · {point.provider} · 来源记录 {point.sourceObservation}
                    {" · X "+point.x+" · Y "+point.y+" · 样本 "+(point.samples===null?"—":point.samples)+" · "}
                    {group.explicitOrder?"明示顺序 "+point.order:"原序 "+(index+1)}</p>)}
                </section>)}
              </div>
            </ChartPaper>
          </div>
        </section>
      </>}
      <a href="/builder/charts">返回普通图表库</a>
    </div>
  </WorkspaceMain>;
}
