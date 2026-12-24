"use client";

import { MatrixChartChoices } from "./studio/_matrix/matrix-chart-choices";
import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { useJoinedLibrary } from "./work-session";
import { JoinedMatrices } from "./studio/_matrix/joined-matrices";
import { useMatrixDocuments } from "./studio/_matrix/studio-matrix-documents";
import { MatrixImageNoticeRef } from "./studio/_matrix/matrix-image-notice";
import { matrixColumnActions } from "./studio/_matrix/studio-matrix-columns";
import { useMatrixEditing } from "./studio/_matrix/studio-matrix-editing";
import { MatrixRecordEditor } from "./studio/_matrix/studio-matrix-record-editor";
import { type MatrixWrite, useMatrixSession } from "./studio/_matrix/studio-matrix-session";
import { useStudioDrawer } from "./use-studio-drawer";
import { useModelColors } from "./model-colors";
import { ModelLibraryPicker } from "./model-library-picker";
import { StudioPanes } from "./studio-panes";
import { type useStudioSplitWidth } from "./use-studio-split";
import type { useMatrixPasteDrafts } from "./studio/_matrix/studio-matrix-paste-drafts";
import { EntrantJump } from "./studio/entrant-navigation";
import { useBatchPartials } from "./studio/_matrix/studio-matrix-batch-table";
import { MatrixColumnInspector } from "./studio/_matrix/studio-matrix-inspectors";
import { StudioMatrixPreview } from "./studio/_matrix/studio-matrix-preview";
import { matrixPreviewPropertyScope, type MatrixPreviewPropertiesTarget } from "./studio/_matrix/matrix-preview-context";
import contextStyle from "./studio/_matrix/matrix-preview-properties.module.css";
import { useMatrixVisuals } from "./studio/_matrix/studio-matrix-visuals";
import styles from "./builder.module.css";
import fieldStyles from "./editor-fields.module.css";
import { navigateChartTabs } from "./chart-tab-navigation";
import motion from "./motion.module.css";
import { matrixEditorState } from "./studio/_matrix/matrix-editor-state";
import { MatrixToolbar } from "./studio/_matrix/matrix-toolbar";
import { MatrixNotices } from "./studio/_matrix/matrix-notices";
import { MatrixDataInspector } from "./studio/_matrix/matrix-data-inspector";
import { MatrixStyleTools } from "./studio/_matrix/matrix-style-tools";
import { MatrixRawFields } from "./studio/_matrix/matrix-raw-fields";

const MATRIX_INSPECTOR_TABS = [["data", "数据表"], ["columns", "基准与权重"], ["style", "标题与样式"]] as const;

interface MatrixModeProps {
  modeSwitch: ReactNode;
  split: ReturnType<typeof useStudioSplitWidth>;
  initialView: "poster" | "table";
  initialId?: string;
  writes: RefObject<Map<string | null, MatrixWrite>>;
  pasteDrafts: ReturnType<typeof useMatrixPasteDrafts>;
}

export function StudioMatrixMode(props: MatrixModeProps) {
  const library = useJoinedLibrary();
  if (!library) return <MatrixEditor {...props} />;
  return <JoinedMatrixEditor key={JSON.stringify([library.identity.id, props.initialId])} {...props} library={library.identity.id} />;
}

function JoinedMatrixEditor({ library, ...props }: MatrixModeProps & { library: string }) {
  const [attempt, retry] = useState(0);
  const [directoryId, setDirectoryId] = useState("");
  const [directoryBusy, setDirectoryBusy] = useState(false);
  const directoryAction = useRef(false);
  const directoryLifetime = useRef({ active: false });
  const initialId = props.initialId;
  const [result, setResult] = useState<{ joined?: JoinedMatrices; issue?: string }>({});
  useEffect(() => {
    const lifetime = { active: true };
    directoryLifetime.current = lifetime;
    void JoinedMatrices.open(library, initialId, () => lifetime.active).then(joined => {
      if (lifetime.active) setResult({ joined });
    }, error => {
      if (lifetime.active) setResult({ issue: error instanceof Error ? error.message : String(error) });
    });
    return () => { lifetime.active = false; };
  }, [library, initialId, attempt]);
  const joined = result.joined;
  async function browse(action: (stillCurrent: () => boolean) => Promise<void> | void) {
    if (!joined || directoryAction.current) return;
    directoryAction.current = true;
    setDirectoryBusy(true);
    const lifetime = directoryLifetime.current;
    const stillCurrent = () => lifetime.active && directoryLifetime.current === lifetime;
    try {
      await action(stillCurrent);
      if (stillCurrent()) setResult({ joined });
    } catch (error) {
      if (stillCurrent()) setResult({ joined, issue: error instanceof Error ? error.message : String(error) });
    } finally {
      directoryAction.current = false;
      if (stillCurrent()) setDirectoryBusy(false);
    }
  }
  if (joined?.entryIssue) return <section className={fieldStyles.toolRow} aria-label="工作库矩阵目录" id="studio-matrix-initial-directory">
    {props.modeSwitch}
    <p role="alert" className={styles.error}>{result.issue ?? joined.entryIssue}</p>
    <label>选择工作库矩阵 <select className={styles.boardSelect} value={directoryId}
      disabled={directoryBusy} onChange={event => setDirectoryId(event.target.value)}>
      <option value="">未打开任何矩阵</option>
      {joined.documents.map(item => <option key={item.id} value={item.id}>{item.title} · {item.id.slice(-12)}</option>)}
    </select></label>
    <button type="button" className={styles.chipBtn} disabled={directoryBusy || !joined.documents.some(item => item.id === directoryId)}
      onClick={() => void browse(stillCurrent => joined.select(directoryId, stillCurrent))}>打开所选普通矩阵</button>
    <button type="button" className={styles.chipBtn} disabled={directoryBusy}
      onClick={() => void browse(() => joined.refresh())}>刷新目录</button>
    <button type="button" className={styles.chipBtn} disabled={directoryBusy}
      onClick={() => void browse(() => joined.startOrdinaryDraft())}>准备新普通矩阵</button>
  </section>;
  if (joined) return <MatrixEditor joined={joined} {...props} />;
  return <div className={styles.boardSwitcherRow}>
    {props.modeSwitch}
    {result.issue ? <>
      <span role="alert" className={styles.error}>{result.issue}</span>
      <button type="button" className={styles.chipBtn} onClick={() => { setResult({}); retry(n => n + 1); }}>重新读取</button>
    </> : <span role="status">正在读取工作库矩阵…</span>}
  </div>;
}

function MatrixEditor({ modeSwitch, split, initialView, writes, pasteDrafts, joined }: MatrixModeProps & { joined?: JoinedMatrices }) {
  const [inspectorTab, setInspectorTab] = useState<typeof MATRIX_INSPECTOR_TABS[number][0]>("data");
  const [propertyChoice,setPropertyChoice]=useState<{
    library:string;id:string;session:number;target:MatrixPreviewPropertiesTarget;returnTab:typeof inspectorTab;returnCollapsed:boolean;
  }>();
  const propertyTrigger=useRef<HTMLButtonElement|null>(null);
  const propertyEpoch=useRef(0);
  const { colors: savedModelColors, error: modelColorsError } = useModelColors();
  const session = useMatrixSession(writes, initialView, joined);
  const { draftId, saved, review, cellFiles, saveStatus, currentDraft, commitDraft, presentation, setError } = session;
  const { spec } = saved.draft;
  const [modelLibOpen, setModelLibOpen] = useState(false);
  const [batchTableOpen, setBatchTableOpen] = useState(false);
  const [recordOpen, setRecordOpen] = useState(false);
  const partials = useBatchPartials(session);
  const previewRef = useRef<HTMLElement>(null);
  const originalCellAction = useRef<HTMLButtonElement>(null);
  const [imageUnavailable, setImageUnavailable] = useState(false);
  const reportImageNotice = useCallback((notice: HTMLParagraphElement | null) => setImageUnavailable(notice !== null), []);

  const visuals = useMatrixVisuals(saved.draft, presentation, savedModelColors);
  const editing = useMatrixEditing(session, visuals.publication.visibleIndices);
  const columns = matrixColumnActions(session);
  const docs = useMatrixDocuments(session, pasteDrafts, () => setRecordOpen(false));
  const { creating, missing, removed, paste, directionReview } = docs;
  const view = matrixEditorState(session, docs, partials);
  const { switching, rawOnly, blocked, canDerive } = view;
  const dataOpen = !rawOnly && inspectorTab === "data" && !missing && !removed;
  const drawer = useStudioDrawer(undefined, joined ? {
    library: joined.library, id: joined.id, version: joined.version, sessionKey: session.sessionKey,
    draft: saved.draft, paste, review: directionReview,
    active: dataOpen && joined.id === draftId && paste.open && !switching,
    batchActive: dataOpen && joined.id === draftId && batchTableOpen && !switching && saveStatus.state === "saved" && !review,
  } : undefined);
  const collapsed = drawer.collapsed;
  // A cell may publish a notice on blur between pointer down and click.
  // Keep a stable space for notices so both the toolbar and preview stay put.
  const noticesInTable = dataOpen && !collapsed && batchTableOpen && !(joined && creating);
  const sameProperties = propertyChoice && joined && propertyChoice.library === joined.library && propertyChoice.id === joined.id &&
    joined.id === draftId && propertyChoice.session === session.sessionKey;
  const selectedProperties = sameProperties ? matrixPreviewPropertyScope(saved.draft, presentation, propertyChoice.target) : null;
  const allowProperties = canDerive && !rawOnly && !saved.draft.boxTransfer && presentation.viewMode === "table";

  function chooseProperties(target:MatrixPreviewPropertiesTarget,trigger:HTMLButtonElement){
    if(!joined||!allowProperties||currentDraft()!==saved.draft||!matrixPreviewPropertyScope(saved.draft,presentation,target))return;
    const epoch=++propertyEpoch.current;
    propertyTrigger.current=trigger;
    const prior=sameProperties?propertyChoice:undefined;
    setPropertyChoice({library:joined.library,id:joined.id,session:session.sessionKey,target,
      returnTab:prior?.returnTab??inspectorTab,returnCollapsed:prior?.returnCollapsed??collapsed});
    setInspectorTab("style");
    drawer.expand();
    requestAnimationFrame(()=>{
      if(propertyEpoch.current===epoch)document.getElementById("studio-matrix-context-heading")?.focus({preventScroll:true});
    });
  }
  function closeProperties(){
    if(!selectedProperties||!propertyChoice)return;
    const epoch=++propertyEpoch.current, trigger=propertyTrigger.current;
    propertyTrigger.current=null;
    setPropertyChoice(undefined);
    setInspectorTab(propertyChoice.returnTab);
    if(propertyChoice.returnCollapsed)drawer.collapse();
    requestAnimationFrame(()=>{
      if(propertyEpoch.current!==epoch)return;
      (trigger?.isConnected?trigger:document.getElementById("studio-matrix-toggle-drawer"))?.focus({preventScroll:true});
    });
  }

  function revealTable() {
    drawer.expand();
    setInspectorTab("data");
    setBatchTableOpen(true);
  }

  return (
    <MatrixChartChoices visuals={visuals} library={joined?.library} work={draftId} session={session.sessionKey}>
      {joined && joined.id === draftId && !rawOnly && !selectedProperties && !switching && !missing && !removed &&
        spec.rows.some(row => row.participant) && <EntrantJump key={draftId} prefix="studio-matrix"
          reveal={revealTable} />}
      <MatrixToolbar view={view} visuals={visuals} previewRef={previewRef} colors={savedModelColors}
        modeSwitch={modeSwitch} collapsed={collapsed} imageUnavailable={imageUnavailable}
        toggle={() => selectedProperties ? closeProperties() : drawer.toggle(previewRef)} />
      {partials.shelf(blocked || !!review || !!cellFiles.length, (row, column) => {
        revealTable();
        requestAnimationFrame(() => document.getElementById(`studio-matrix-score-${row}-${column}`)?.focus());
      })}
      {!noticesInTable && partials.notices}
      <MatrixNotices view={view} writes={writes} pasteDrafts={pasteDrafts}
        originalCellAction={originalCellAction} modelColorsError={modelColorsError} />
      <StudioPanes separatorId="studio-matrix-split-resizer" split={split} collapsed={collapsed}
        hidden={missing} inert={Boolean(removed || (joined && creating))} inspector={
          <div data-studio-editor="" className={`${styles.studioEditorPane} ${motion.detailReveal}${selectedProperties?" "+contextStyle.sheet:""}`}
            data-matrix-properties={selectedProperties?.focus.kind} role={selectedProperties?"region":undefined}
            aria-labelledby={selectedProperties?"studio-matrix-context-heading":undefined} onFocusCapture={drawer.remember}
            onKeyDown={event=>{
              if(selectedProperties&&event.key==="Escape"&&!event.defaultPrevented){
                event.stopPropagation();closeProperties();
              }
            }}>
            <h2 className="sr-only">矩阵编辑</h2>
            {rawOnly ? <MatrixRawFields view={view} /> : <>
            {selectedProperties ? <header className={contextStyle.head}>
              <h3 id="studio-matrix-context-heading" tabIndex={-1}>所选属性：{selectedProperties.label}</h3>
              <button type="button" className={styles.chipBtn} onClick={closeProperties}>收起属性</button>
            </header> : <div className={styles.studioInspectorTabs} role="tablist" aria-label="对比表编辑面板" onKeyDown={navigateChartTabs}>
              {MATRIX_INSPECTOR_TABS.map(([id, label]) => (
                <button key={id} id={`studio-matrix-inspector-${id}`} type="button" role="tab" className={motion.interactivePill}
                  aria-selected={inspectorTab === id} tabIndex={inspectorTab === id ? 0 : -1} onClick={() => setInspectorTab(id)}>{label}</button>
              ))}
            </div>}
            {inspectorTab === "data" && <MatrixDataInspector view={view} visuals={visuals} editing={editing}
              columns={columns} pasteDrafts={pasteDrafts} noticesInTable={noticesInTable} originalCellAction={originalCellAction}
              modelLibOpen={modelLibOpen} openLibrary={() => setModelLibOpen(true)} openRecords={() => setRecordOpen(true)}
              batchTableOpen={batchTableOpen} toggleBatch={() => setBatchTableOpen(open => !open)} />}
            {inspectorTab === "columns" && <MatrixColumnInspector key={session.sessionKey} visuals={visuals} draftId={draftId}
              actions={{ ...columns, updatePresentation: editing.updatePresentation, setError,
                updateScoring: patch => commitDraft({ ...currentDraft(), ...patch }) }} />}
            {inspectorTab === "style" && <MatrixStyleTools view={view} visuals={visuals} editing={editing}
              previewRef={previewRef} selectedProperties={selectedProperties} expand={drawer.expand} />}
            </>}
          </div>
        }>
        <MatrixImageNoticeRef.Provider value={reportImageNotice}>
          <StudioMatrixPreview visuals={visuals} previewRef={previewRef} library={joined?.library} work={draftId}
            properties={allowProperties?{open:chooseProperties,selected:selectedProperties?propertyChoice?.target:undefined}:undefined}
            actions={editing} />
        </MatrixImageNoticeRef.Provider>
      </StudioPanes>
      {!rawOnly && modelLibOpen && <ModelLibraryPicker mode="matrix" onAdd={editing.addPresetModel} onClose={() => setModelLibOpen(false)} />}
      {!rawOnly && recordOpen && spec.rows.length > 0 && <MatrixRecordEditor key={session.sessionKey} session={session}
        updateRow={editing.updateRow} onClose={() => setRecordOpen(false)} />}
    </MatrixChartChoices>
  );
}
