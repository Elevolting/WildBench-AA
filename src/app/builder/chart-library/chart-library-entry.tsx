"use client";

import {useSearchParams} from "next/navigation";
import {validId} from "../../../shared/work-library";
import {useJoinedLibrary} from "../work-session";
import {WorkspaceMain,WorkspaceHeader} from "../workspace-header";
import {ChartLibrary} from "./chart-library";
import {ProtectedNativePairedGalleryWorkspace} from "./protected-paired-chart-workspace";
import {isNativePairedChartId} from "./protected-paired-chart-work";
import {ProtectedLinkedGalleryWorkspace} from "./protected-linked-gallery-workspace";
import {readProtectedLinkedChartItem,prepareProtectedLinkedChartSave,prepareProtectedLinkedChartUndo} from "./protected-linked-chart-work";
import styles from "../builder.module.css";
import gate from "../studio/studio-entry.module.css";

export function ChartLibraryEntry(){
  const params=useSearchParams();
  const library=useJoinedLibrary();
  const modes=params.getAll("protected");
  if(!modes.includes("linked")&&!modes.includes("paired"))return <ChartLibrary/>;
  const ids=params.getAll("open");
  const paired=modes[0]==="paired";
  const valid=modes.length===1&&ids.length===1&&validId(ids[0])&&(!paired||isNativePairedChartId(ids[0]));
  if(valid&&library?.identity.id&&paired)return <ProtectedNativePairedGalleryWorkspace key={library.identity.id+":"+ids[0]} library={library.identity.id} id={ids[0]}/>;
  if(valid&&library?.identity.id){
    return <ProtectedLinkedGalleryWorkspace key={library.identity.id+":"+ids[0]} library={library.identity.id} id={ids[0]}
      read={readProtectedLinkedChartItem} prepare={prepareProtectedLinkedChartSave} prepareUndo={prepareProtectedLinkedChartUndo}/>;
  }
  return <WorkspaceMain className={styles.workspace+" "+gate.page}>
    <WorkspaceHeader current="charts" showWorkVersion={false} actions={null}/>
    <section className={gate.card}>
      <small>WildBench-AA · 受保护原生图表</small><h1>{paired?"原生配对图":"原生档位连线"}</h1>
      {valid?<p role="status">请明确加入原工作库后再核对指定的受保护图表。</p>:
        <p role="alert">受保护图表链接无效。未读取私有正文。</p>}
      <a href="/builder/charts">返回普通图表库</a>
    </section>
  </WorkspaceMain>;
}
