"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import type { RankingDataset } from "../../../shared/ranking";
import { useJoinedLibrary } from "../work-session";
import { StudioWorkspace } from "../studio-workspace";
import { WorkspaceMain } from "../workspace-header";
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

export function StudioEntry({ example }: { example: RankingDataset }) {
  const params = useSearchParams();
  const library = useJoinedLibrary();
  return !library && params.get("work") === "sample" ? <SampleGate example={example} /> : <StudioWorkspace example={example} library={library} />;
}
