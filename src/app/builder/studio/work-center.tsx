import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { joinedHeaders, pinWorkVisit } from "../work-session-headers";
import type { WorkSummary } from "../../../shared/work-library";
import { CreationControls, useCenterCreation, type CreationProps, type SelectCreated } from "./center-creation";
import { CenterDirectory, CenterFolders, useCenterDirectory } from "./center-directory";
import { CenterHistory } from "./center-history";
import { readCenterVersion, writeCenterDocument, exportCenterPortable } from "./center-document-actions";
import {
  centerPrivateActions, matrixOpenRequirement, matchesPrivateOpenChallenge, privateOpenChallenge,
  type CenterPrivateOpenChallenge,
} from "./center-private-open-challenge";
import { workClient, WorkConflict } from "./work-client";
import { WorkMetadataPanel } from "./work-metadata-panel";
import { WorkPublicationPanel } from "./work-publication-panel";
import { CombinationPublicationPanel } from "./combination-publication-panel";
import { PrivateDerivedHandoffControls } from "./private-derived-handoff-controls";
import { WorkMaintenance } from "./work-maintenance";
import { EvaluationImportPanel } from "./evaluation-import-panel";
import { WorkLocalChartBatch } from "./work-local-chart-batch";
import { WorkPublicationBatch } from "./work-publication-batch";
import type { HistoryReceipt } from "./work-history-client";
import styles from "./work-hub.module.css";

type OpenWork = (target: WorkSummary, selected: () => boolean) => Promise<string>;

type Props = CreationProps & {
  afterRecovery: (work: WorkSummary, receipt: HistoryReceipt) => Promise<void>;
  afterBatch: (work: WorkSummary, receipt: HistoryReceipt) => Promise<void>;
  metadataLocked: boolean; changeMetadata: (locked: boolean) => void;
  openItem: (target: WorkSummary, failed?: () => void, purpose?: "phone-share") => Promise<string>;
  openStudioMatrix: OpenWork;
  openProtected: (challenge: CenterPrivateOpenChallenge, target: WorkSummary, selected: () => boolean) => Promise<string>;
  initialId?: string; list: WorkSummary[]; busy: boolean; dirty: boolean;
  refresh: (id?: string) => Promise<void>;
  refreshPrivateHandoff: (id: string, active: () => boolean) => Promise<boolean>;
};

export function WorkCenter(props: Props) {
  const { library, initialId, list, busy, dirty, metadataLocked, changeMetadata, run, refresh,
    refreshPrivateHandoff, afterRecovery, afterBatch, openItem, openStudioMatrix, openProtected } = props;
  const view = useCenterDirectory(library, list, initialId);
  const { target, record, trash, folderFilter, setFolderFilter, setFavoritesOnly, setTrash, setSearch } = view;
  const [verifyLibrary] = useState(() => pinWorkVisit(library || undefined));
  const [protectedChallenge, setProtectedChallenge] = useState<CenterPrivateOpenChallenge>();
  const [name, setName] = useState("");
  const directory = useRef<HTMLSelectElement>(null);
  const returnToList = useRef(false);
  const restoreFocus = useRef<string | null>(null);
  const disabled = busy || dirty;
  const searchInput = useRef<HTMLInputElement>(null);
  const resumeSearch = useRef<(() => void) | null>(null);
  const blocked = disabled || metadataLocked;

  function check() {
    verifyLibrary();
    if (!directory.current?.closest("dialog:modal")) throw new WorkConflict("请回原工作库的作品中心核对。");
  }

  function choose(id: string) {
    restoreFocus.current = null;
    setProtectedChallenge(undefined);
    view.choose(id);
  }

  // A new head can reach the directory before its tags or folder placement.
  // Wait for the filtered selection, but never displace another focused control.
  useLayoutEffect(() => {
    if (busy) return;
    if (restoreFocus.current) {
      const original = restoreFocus.current;
      if (document.hasFocus() && document.activeElement === document.body) {
        if (!target && view.filtering) return;
        const field = directory.current;
        const trigger = target?.id === original && field?.closest("dialog:modal")?.querySelector<HTMLButtonElement>("#center-history:enabled");
        (trigger || field)?.focus();
      }
      restoreFocus.current = null;
    }
    if (returnToList.current) {
      returnToList.current = false;
      if (document.hasFocus() && document.activeElement === document.body) directory.current?.focus();
    }
    const resume = resumeSearch.current;
    resumeSearch.current = null;
    if (!dirty && !trash) resume?.();
  });

  const challenge = protectedChallenge && matchesPrivateOpenChallenge(
    protectedChallenge, target, library, trash, protectedChallenge.kind,
  ) ? protectedChallenge : undefined;

  function offerExplicitOpen(error: unknown, row: WorkSummary): never {
    verifyLibrary();
    const offer = privateOpenChallenge(error, row, library);
    if (!offer) throw error;
    setProtectedChallenge(offer);
    throw matrixOpenRequirement(offer) ?? error;
  }

  function openSelected(row: WorkSummary, action: OpenWork) {
    const field = directory.current;
    const selected = () => Boolean(field?.isConnected && field === directory.current &&
      field.value === row.id && field.closest("dialog:modal"));
    void run(() => action(row, selected));
  }

  const requestStudioMatrix: OpenWork = async (row, selected) => {
    try { return await openStudioMatrix(row, selected); }
    catch (error) { return offerExplicitOpen(error, row); }
  };

  function open(event: MouseEvent<HTMLButtonElement>, purpose?: "phone-share") {
    if (!target) return;
    resumeSearch.current = null;
    const field = searchInput.current;
    const dialog = event.currentTarget.closest("dialog:modal");
    const library = joinedHeaders()["X-WildBench-Library"];
    const ordinaryOpen = async (failed?: () => void) => {
      try { return await openItem(target, failed, purpose); }
      catch (error) {
        // A refusal can offer a dedicated action. Only a second click reads private content.
        if (!purpose) offerExplicitOpen(error, target);
        throw error;
      }
    };
    if ((!purpose && target.kind === "ranking") || event.detail !== 0 || document.activeElement !== event.currentTarget ||
        !document.hasFocus() || !field || !dialog || !library) return run(() => ordinaryOpen());
    const { value, selectionStart, selectionEnd, selectionDirection } = field;
    return run(() => ordinaryOpen(() => {
      resumeSearch.current = () => {
        if (joinedHeaders()["X-WildBench-Library"] !== library || !document.hasFocus() ||
            document.visibilityState !== "visible" || document.activeElement !== document.body ||
            field !== searchInput.current || !field.isConnected || field.closest("dialog:modal") !== dialog ||
            field.matches(":disabled") || field.closest("[inert]") || !field.getClientRects().length || field.value !== value) return;
        field.focus();
        if (selectionStart !== null && selectionEnd !== null) {
          field.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? "none");
        }
      };
    }));
  }

  async function show(id: string) {
    await refresh(id);
    selectResult(id);
  }
  // Call only after the exact creation or its pending receipt was verified.
  // Explicit Center creations get fresh IDs and no folder membership.
  // Keep an already-visible scope; unrelated ranking intents (e.g. pack)
  // are not directory actions and must not switch the user's folder.
  function selectCreated(id: string, action: Parameters<SelectCreated>[1]) {
    setFavoritesOnly(false);
    selectResult(id);
    if (!folderFilter.startsWith("folder:")) return "";
    const result = action === "copy" || action === "center-copy" ? "此副本"
      : action === "create" || action === "center-create" ? "新建作品"
      : action === "import" || action === "center-import" ? "导入的副本" : "";
    if (!result) return "";
    setFolderFilter("all");
    return "已切换至「全部作品」并选中" + result + "。";
  }
  function selectResult(id: string) {
    setTrash(false);
    choose(id);
    returnToList.current = document.activeElement === document.body;
    setSearch("");
    setName("");
  }
  const actions = useCenterCreation(props, { library, check, selectCreated }, show);
  return <><fieldset className={styles.fields} disabled={blocked}>
    <h3>{trash ? "回收站" : "作品目录"} · {view.options.length} 项</h3>
    {library && !trash && <CenterFolders view={view} disabled={blocked} />}
    <CreationControls actions={actions} library={library} run={run} blocked={blocked} name={name} setName={setName} />
    <CenterDirectory library={library} view={view} choose={choose} directory={directory} searchInput={searchInput} />
    {target && <>
      <div className={`${styles.inline} ${styles.directoryActions}`}>
        {!trash && <>
          <button type="button" id="center-open" onClick={open}>打开</button>
          {challenge && <button type="button" id={centerPrivateActions[challenge.kind].id}
            onClick={() => openSelected(target, (row, selected) => openProtected(challenge, row, selected))}>
            {centerPrivateActions[challenge.kind].label}
          </button>}
          {library && target.kind === "matrix" && !challenge && <>
            <button type="button" id="center-open-studio-matrix" onClick={() => openSelected(target, requestStudioMatrix)}>
              在 Studio 打开原值表
            </button>
            <small>私有区间作品请在 Studio 打开原值表。</small>
          </>}
          {library && target.kind === "ranking" && <button type="button" id="center-share-ranking"
            onClick={event => open(event, "phone-share")}>打开手机分享</button>}
          <button type="button" id="center-copy" onClick={() => run(() => actions.copy(target, name))}>复制</button>
          <button type="button" id="center-rename" disabled={!name.trim()} onClick={() => run(async () => {
            const source = await readCenterVersion(target);
            check();
            await writeCenterDocument(source, name.trim());
            await show(target.id);
            return "已重命名。";
          })}>重命名</button>
          <button type="button" id="center-portable" onClick={() => run(async () => {
            const visualOnly = await exportCenterPortable(await readCenterVersion(target));
            return visualOnly ? "已生成仅含图表的便携 JSON，不含私有来源或历史。完整恢复请用整库备份。"
              : "已生成便携 JSON，包含当前版本及内嵌素材，不含历史。";
          })}>便携 JSON</button>
          {library && (target.kind === "matrix" || target.kind === "ranking") && <>
            <WorkPublicationPanel key={JSON.stringify([library, target.id, target.version])} library={library} target={target} />
            <CombinationPublicationPanel key={JSON.stringify(["combination", library, target.id, target.version])}
              library={library} target={target} />
          </>}
          <CenterHistory key={JSON.stringify([library, target.kind, target.id, target.version])}
            library={library} target={target} run={run} check={check} show={show} afterRecovery={afterRecovery}
            onRestore={() => { restoreFocus.current = target.id; }} />
        </>}
        <button type="button" id="center-trash" disabled={target.id === "default-example"} onClick={() => run(async () => {
          await workClient.trash(target);
          await refresh();
          return trash ? "已还原。" : "已移入回收站。";
        })}>{trash ? "还原" : "移入回收站"}</button>
      </div>
    </>}
    {library && <EvaluationImportPanel key={"evaluation-" + library} library={library} list={list}
      locked={blocked} afterRecovery={afterBatch} />}
    {library && <PrivateDerivedHandoffControls key={"private-derived-"+library} library={library} target={target} locked={blocked}
      selected={row=>Boolean(directory.current?.isConnected&&directory.current.value===row.id&&directory.current.closest("dialog:modal"))}
      created={async(id,active)=>{if(!active())return;if(await refreshPrivateHandoff(id,active)&&active())selectCreated(id,"import");}} open={openStudioMatrix}/>}
    {library && <WorkMaintenance key={"usage-" + library} library={library} />}
    {library && <WorkLocalChartBatch key={"private-charts-"+library} library={library} works={list} />}
    {library && <WorkPublicationBatch key={"publication-batch-"+library} library={library} works={list} />}
  </fieldset>
  {library && record && <fieldset className={styles.fields} disabled={disabled}>
    <WorkMetadataPanel key={JSON.stringify([library, record.kind, record.id, record.version, record.metadataVersion])}
      library={library} row={record} change={changeMetadata} saved={next => {
        view.saved(next);
        changeMetadata(false);
        returnToList.current = document.activeElement === document.body;
      }} />
  </fieldset>}</>;
}
