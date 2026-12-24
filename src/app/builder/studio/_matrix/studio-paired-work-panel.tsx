"use client";

import type { WorkAttempt } from "../../work-attempt";
import { useEffect, useRef, useState, type Ref } from "react";
import { readProtectedPairedMatrix, serializeProtectedPairedMatrix,
  type ProtectedPairedMatrix } from "../../../../shared/charts/paired-matrix-copy";
import type { Item } from "../../../../shared/work-items";
import { ChartView } from "../../chart-library/chart-library-artwork";
import { exportChartPng } from "../../chart-library/export-chart-png";
import { downloadJson } from "../../download-json";
import {WorkspaceHeader,WorkspaceMain} from "../../workspace-header";
import { useUnsavedWarning } from "../../use-unsaved-warning";
import { joinedHeaders } from "../../work-session-headers";
import styles from "../../builder.module.css";
import {StudioPairedNativeCopyControl} from "./studio-paired-native-copy-control";
import {prepareStudioNativePairedCopy,nativePairedGalleryHref} from "../../chart-library/protected-paired-chart-work";
import { StudioPairedProtectedPanel } from "./studio-paired-protected-panel";
import { publicStudioPairedChart, serializePublicStudioPairedChart } from "./studio-paired-public-chart";
import { PairedSaveUnconfirmed, prepareStudioPairedSave, readStudioPairedItem } from "./studio-paired-work";
import paint from "./studio-paired-work-panel.module.css";

type Session = { library: string; item: Item; undo: readonly string[] };
type Operation = { kind: "save" | "undo"; base: Session; next: string; attempt: WorkAttempt<Item> };

export function StudioPairedPublicFigure({ library, item, paper }: { library: string; item: Item; paper?: Ref<HTMLElement> }) {
  const { spec, appearance } = publicStudioPairedChart(library, item);
  return <figure className={paint.paper} ref={paper} aria-label="配对原值公开预览">
    <header><h2>{spec.title}</h2><p>{spec.description}</p><p>比较口径：{spec.measures[0].comparisonGroup}</p></header>
    <ChartView spec={spec} selectionVisible={false} library={{ settings: appearance, update: () => {} }}
      onSelect={() => {}} onWeightsChange={() => {}} />
    <figcaption>来源：{spec.source}</figcaption>
  </figure>;
}

/** Private surface only. Mount it for the exact joined work; never route a
 * portable/public import here, and never save through the ordinary Studio.
 */
export function StudioPairedWorkPanel({ library, id }: { library: string; id: string }) {
  const [session, setSession] = useState<Session>();
  const [pending, setPending] = useState<Operation>();
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(true);
  const [issue, setIssue] = useState("");
  const [report, setReport] = useState("");
  const [reload, setReload] = useState(0);
  const live = useRef<Session | undefined>(undefined);
  const unconfirmed = useRef<Operation | undefined>(undefined);
  const dirtyNow = useRef(false);
  const lease = useRef<symbol | null>(null), active = useRef<symbol | null>(null);
  const figure = useRef<HTMLElement>(null);
  useUnsavedWarning(dirty || busy || !!pending);

  function publishSession(value: Session | undefined) {
    live.current = value;
    setSession(value);
  }

  function remember(value: Operation | undefined) {
    unconfirmed.current = value;
    setPending(value);
  }

  function announceDirty(value: boolean) {
    dirtyNow.current = value;
    setDirty(value);
  }

  useEffect(() => {
    const key = Symbol();
    lease.current = key;
    const current = () => lease.current === key && joinedHeaders()["X-WildBench-Library"] === library;
    void Promise.resolve().then(() => {
      if (!current()) return undefined;
      publishSession(undefined); remember(undefined); announceDirty(false);
      setBusy(true); setIssue(""); setReport("");
      return readStudioPairedItem(library, id, current);
    }).then(item => {
      if (!current() || !item) return;
      publishSession({ library, item, undo: [] });
      setReport("已核对工作库 · v" + item.version);
    }, () => {
      if (lease.current === key) setIssue("未能打开同库受保护配对，请核对工作库再刷新。");
    }).finally(() => {
      if (lease.current === key) setBusy(false);
    });
    return () => {
      if (lease.current === key) {
        lease.current = null; active.current = null; live.current = undefined;
      }
    };
  }, [library, id, reload]);

  function currentScope(base: Session, key: symbol, token: symbol) {
    return live.current === base && active.current === token && lease.current === key &&
      base.library === library && base.item.id === id && joinedHeaders()["X-WildBench-Library"] === library;
  }

  async function operate(action: "save" | "undo" | "verify", next?: ProtectedPairedMatrix): Promise<boolean> {
    const base = live.current, key = lease.current, prior = unconfirmed.current;
    if (!base || !key || active.current || base.library !== library || base.item.id !== id ||
        joinedHeaders()["X-WildBench-Library"] !== library || (action === "verify" ? prior?.base !== base : !!prior) ||
        (action === "undo" && (dirtyNow.current || !base.undo.length)) || (action === "save" && !next)) return false;
    const token = Symbol();
    active.current = token;
    const current = () => currentScope(base, key, token);
    setBusy(true); setIssue(""); setReport("");
    let operation = prior;
    try {
      if (action !== "verify") {
        const document = action === "save" ? serializeProtectedPairedMatrix(next!) : base.undo.at(-1)!;
        const opId = "paired-" + action + "-" + crypto.randomUUID();
        // Keep a modal-independent scope guard for a later read-only check.
        const sameBase = () => lease.current === key && live.current === base && base.item.id === id &&
          joinedHeaders()["X-WildBench-Library"] === library;
        operation = { kind: action, base, next: document,
          attempt: prepareStudioPairedSave(library, base.item, document, opId, sameBase) };
      }
      if (!operation) return false;
      const saved = await (action === "verify" ? operation.attempt.verify() : operation.attempt.commit());
      if (!current()) return false;
      if (saved.id !== base.item.id || saved.body.id !== base.item.id || saved.body.kind !== "matrix" ||
          saved.body.document !== operation.next || (saved.version !== base.item.version && saved.version !== base.item.version + 1)) {
        throw new PairedSaveUnconfirmed("回执正文或版本不符合本次编辑。");
      }
      const written = saved.version > base.item.version;
      const undo = operation.kind === "undo" ? base.undo.slice(0, -1) :
        written ? [...base.undo, base.item.body.document] : base.undo;
      publishSession({ library, item: saved, undo });
      remember(undefined); announceDirty(false);
      setReport(operation.kind === "undo" ? "已撤销上次保存，保留版本历史 · v" + saved.version :
        written ? "已保存配对原值 · v" + saved.version : "原值无变化，未新建版本。");
      return true;
    } catch (error) {
      if (current()) {
        if (operation && (action === "verify" || error instanceof PairedSaveUnconfirmed)) remember(operation);
        setIssue(unconfirmed.current ? "尚未确认本次操作。保留输入，只读核对，不重新提交。" :
          "未确认配对保存，请核对版本；当前输入保留。");
      }
      return false;
    } finally {
      if (active.current === token) {
        active.current = null;
        if (lease.current === key) setBusy(false);
      }
    }
  }

  async function download(which: "public-json" | "private-json" | "png") {
    const base = live.current, key = lease.current;
    if (!base || !key || active.current || dirtyNow.current || unconfirmed.current ||
        base.library !== library || base.item.id !== id || joinedHeaders()["X-WildBench-Library"] !== library) return;
    const token = Symbol();
    active.current = token;
    const current = () => currentScope(base, key, token) && !dirtyNow.current && !unconfirmed.current;
    setBusy(true); setIssue(""); setReport("");
    async function verify() {
      if (!current()) throw new Error("预览已变化。");
      const item = await readStudioPairedItem(library, id, current);
      if (!current() || item.version !== base!.item.version || item.body.document !== base!.item.body.document) {
        throw new Error("作品版本已变化，请重新读取后导出。");
      }
    }
    try {
      await verify();
      if (which === "public-json") downloadJson(serializePublicStudioPairedChart(library, base.item), "paired-public-chart.json");
      else if (which === "private-json") downloadJson(base.item.body.document, "wildbench-paired-private-work-v1.json");
      else if (figure.current) await exportChartPng(figure.current, "paired-public-chart.png", "#ffffff", verify);
      else throw new Error("公开预览尚未就绪。");
      if (current()) setReport(which === "private-json" ? "已下载当前私有配对正文，含原来源。" : "已下载公开图表，不包含私有绑定。");
    } catch (error) {
      if (current()) setIssue(error instanceof Error ? error.message : "尚未导出。");
    } finally {
      if (active.current === token) {
        active.current = null;
        if (lease.current === key) setBusy(false);
      }
    }
  }

  const displayed = session?.library === library && session.item.id === id ? session : undefined;
  const locked = busy || !!pending || dirty;
  return <WorkspaceMain className={styles.workspace}>
    <WorkspaceHeader current="studio" guardStudioExit showWorkVersion={false} actions={null}
      hasUnsavedChangesAction={()=>dirtyNow.current||!!unconfirmed.current} commandBusyAction={()=>Boolean(active.current)}/>
    <section className={paint.page} id="studio-paired-protected" data-id={displayed?.item.id} data-version={displayed?.item.version} aria-label="工作库受保护配对作品" aria-busy={busy}>
    <header data-export-exclude="true">
      <h1>受保护配对原值</h1>
      <p>只编辑两端原数；保留原作者、口径和同名记录绑定。公开 JSON/PNG 不含私有来源。</p>
    </header>
    {issue && <p role="alert" className={styles.error}>{issue}</p>}
    {report && <p role="status">{report}</p>}
    <div className={paint.actions} data-export-exclude="true">
      <button type="button" id="studio-paired-refresh" className={styles.iconBtn} disabled={locked}
        onClick={() => { if (!active.current && !dirtyNow.current && !unconfirmed.current) { setBusy(true); setReload(value => value + 1); } }}>重新读回</button>
      {displayed&&<StudioPairedNativeCopyControl library={library} base={displayed.item} disabled={locked}
        matches={candidate=>Boolean(live.current?.library===library&&live.current.item.id===candidate.id&&live.current.item.version===candidate.version&&live.current.item.body.document===candidate.body.document&&!dirtyNow.current&&!unconfirmed.current)}
        prepare={prepareStudioNativePairedCopy} openTarget={result=>{if(joinedHeaders()["X-WildBench-Library"]===library){window.location.assign(nativePairedGalleryHref(result.id));}}}/> }
      <button type="button" id="studio-paired-undo" className={styles.iconBtn} disabled={locked || !displayed?.undo.length}
        onClick={() => void operate("undo")}>撤销上次保存</button>
      {pending && <button type="button" id="studio-paired-verify" className={styles.presetApplyBtn} disabled={busy}
        onClick={() => void operate("verify")}>只读核对本次操作</button>}
      <button type="button" id="studio-paired-public-json" className={styles.iconBtn} disabled={locked || !displayed}
        onClick={() => void download("public-json")}>下载公开图表 JSON</button>
      <button type="button" id="studio-paired-public-png" className={styles.iconBtn} disabled={locked || !displayed}
        onClick={() => void download("png")}>下载公开图表 PNG</button>
      <button type="button" id="studio-paired-private-json" className={styles.iconBtn} disabled={locked || !displayed}
        onClick={() => void download("private-json")}>下载当前私有正文（含来源）</button>
    </div>
    {displayed && <>
      <p data-export-exclude="true">私有正文不是完整工作库备份，不用于普通图表导入。</p>
      <StudioPairedPublicFigure library={library} item={displayed.item} paper={figure} />
      <div inert={busy || !!pending} data-export-exclude="true">
        <StudioPairedProtectedPanel key={displayed.item.version} initial={readProtectedPairedMatrix(displayed.item.body.document)}
          onDraftChange={announceDirty} onApply={next => operate("save", next)} />
      </div>
    </>}
  </section></WorkspaceMain>;
}
