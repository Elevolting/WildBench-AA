"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { RankingDataset } from "../../../shared/ranking";
import { useJoinedLibrary } from "../work-session";
import { StudioWorkspace } from "../studio-workspace";
import { WorkspaceMain, WorkspaceHeader } from "../workspace-header";
import { StudioTimelineProtectedPanel } from "./_matrix/studio-timeline-protected-panel";
import { readProtectedStudioLink, type ProtectedStudioLink } from "./studio-timeline-open-link";
import { StudioLinkedProtectedPanel } from "./_matrix/studio-linked-protected-panel";
import {StudioPersonalityProtectedPanel} from "./_matrix/studio-personality-protected-panel";
import {StudioBenchmarkEditionProtectedPanel} from "./_matrix/studio-benchmark-edition-protected-panel";
import {StudioRawMetricProtectedPanel} from "./_matrix/studio-raw-metric-protected-panel";
import {StudioQuarterProtectedPanel} from "./_matrix/studio-quarter-protected-panel";
import {StudioPairedWorkPanel} from "./_matrix/studio-paired-work-panel";
import { StudioCalibrationProtectedPanel } from "./_matrix/studio-calibration-protected-panel";
import { prepareLinkedGalleryReverseCopy } from "./_matrix/create-protected-linked-gallery-copy";
import { readStudioLinkedItem, prepareStudioLinkedSave } from "./_matrix/studio-linked-work";
import { SampleLibrary } from "./sample-library";
import styles from "../builder.module.css";
import gate from "./studio-entry.module.css";

function SampleGate({ example }: { example: RankingDataset }) {
  const [library, setLibrary] = useState<SampleLibrary | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function join() {
    setBusy(true);
    setError("");
    try { setLibrary(await SampleLibrary.join(example, new URLSearchParams(window.location.search).get("open"))); }
    catch (issue) { setError(issue instanceof Error ? issue.message : String(issue)); }
    finally { setBusy(false); }
  }
  if (library) return <StudioWorkspace example={example} library={library} />;
  return <WorkspaceMain className={styles.workspace + " " + gate.page}>
    <section className={gate.card}>
      <small>WildBench-AA · SQLite</small>
      <h1>共享样例工作库</h1>
      <p>加入后，本页的单榜修改将写入本机样例目录，连接同一工作库的浏览器都能查看和编辑。仅使用示例数据，不会导入浏览器里的榜单。</p>
      {error && <p role="alert">{error}</p>}
      <button type="button" className={styles.presetApplyBtn} id="join-sample" disabled={busy} onClick={join}>
        {busy ? "连接中…" : "加入本机样例库"}
      </button>
      <a href="/builder/studio">使用浏览器工作台</a>
    </section>
  </WorkspaceMain>;
}

function ProtectedStudioGate({ link, library }: {
  link: Exclude<ProtectedStudioLink, {kind:"none"}>; library?: SampleLibrary;
}) {
  useEffect(()=>{library?.finishOpening();},[library]);
  if(link.kind==="timeline"&&library?.identity.id){
    return <StudioTimelineProtectedPanel key={library.identity.id+":"+link.id} library={library.identity.id} id={link.id}/>;
  }
  if(link.kind==="linked"&&library?.identity.id){
    return <StudioLinkedProtectedPanel key={library.identity.id+":"+link.id} library={library.identity.id} id={link.id}
      read={readStudioLinkedItem} prepareSave={prepareStudioLinkedSave} prepareReverse={prepareLinkedGalleryReverseCopy}/>;
  }
  if(link.kind==="calibration"&&library?.identity.id){
    return <StudioCalibrationProtectedPanel key={library.identity.id+":"+link.id} library={library.identity.id} id={link.id}/>;
  }
  if(link.kind==="personality"&&library?.identity.id){
    return <StudioPersonalityProtectedPanel key={library.identity.id+":"+link.id} library={library.identity.id} id={link.id}/>;
  }
  if(link.kind==="benchmark-editions"&&library?.identity.id){
    return <StudioBenchmarkEditionProtectedPanel key={library.identity.id+":"+link.id} library={library.identity.id} id={link.id}/>;
  }
  if(link.kind==="raw-metric"&&library?.identity.id){
    return <StudioRawMetricProtectedPanel key={library.identity.id+":"+link.id} library={library.identity.id} id={link.id}/>;
  }
  if(link.kind==="quarter"&&library?.identity.id){
    return <StudioQuarterProtectedPanel key={library.identity.id+":"+link.id} library={library.identity.id} id={link.id}/>;
  }
  if(link.kind==="paired"&&library?.identity.id){
    return <StudioPairedWorkPanel key={library.identity.id+":"+link.id} library={library.identity.id} id={link.id}/>;
  }
  return <WorkspaceMain className={styles.workspace+" "+gate.page}>
    <WorkspaceHeader current="studio" showWorkVersion={false} actions={null}/>
    <section className={gate.card}>
      <small>WildBench-AA · 受保护原值</small>
      <h1>{link.kind==="linked"?"受保护档位连线原值表":link.kind==="calibration"?"受保护校准原始观测":link.kind==="paired"?"受保护配对原值表":link.kind==="quarter"?"受保护季度原始观测":link.kind==="raw-metric"?"受保护原始指标表":link.kind==="benchmark-editions"?"受保护版本并排原值":link.kind==="personality"?"受保护人格原值":"受保护时序原值表"}</h1>
      {link.kind==="invalid"?<p role="alert">受保护作品链接无效。未读取私有作品，请重新从原工作库选择。</p>
        :<p role="status">请先通过工作库按钮加入原工作库，方可核对这个明确指定的受保护原值作品。</p>}
      <a href="/builder/studio">返回普通工作台</a>
    </section>
  </WorkspaceMain>;
}

export function StudioEntry({ example }: { example: RankingDataset }) {
  const params = useSearchParams();
  const library = useJoinedLibrary();
  const link=readProtectedStudioLink(params);
  if(link.kind!=="none")return <ProtectedStudioGate link={link} library={library}/>;
  return !library && params.get("work") === "sample" ? <SampleGate example={example} /> : <StudioWorkspace example={example} library={library} />;
}
