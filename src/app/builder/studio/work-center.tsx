import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { joinedHeaders } from "../work-session-headers";
import { isProtectedChartWorkText } from "../../../shared/charts/chart-work-document";
import { CenterTimelineRequired } from "./center-timeline-open";
import { CenterProtectedMatrixRequired, matchesPrivateOpenChallenge, privateOpenChallenge, type CenterPrivateOpenChallenge } from "./center-private-open-challenge";
import { ordinaryCenterItem } from "./center-studio-open";
import { readCenterVersion as fetchVersion, requestOrdinaryCenter as ordinaryCenterRequest,
  writeCenterDocument as write, exportCenterPortable as portable } from "./center-document-actions";
import {
  centerAssetInput as newAsset, centerChartInput as chartInput, centerMatrixInput as matrixInput,
  centerTemplate as create, type CenterEntry as Entry,
} from "./center-entry-inputs";
import { itemsRoute, readPortable, type Item } from "../../../shared/work-items";
import type { WorkSnapshot, WorkSummary } from "../../../shared/work-library";
import { RankingCreationNotice } from "../_leaderboards/ranking-board-controls";
import { confirmRankingCreate, verifyRankingCreate, type RankingCreateIntent } from "./ranking-create";
import { workClient, WorkConflict, request } from "./work-client";
import {
  copyCenterChart, dismissCenterChart, pendingCenterChart, type CenterChartInput,
  commitChartCreate, dismissChartCreate, pendingChartCreate, type ChartCreateInput,
} from "./center-chart-copy";
import { commitAsset, dismissAsset, pendingAsset, type AssetInput } from "./asset-intent";
import { readMetadata, type WorkMetadata } from "./work-metadata";
import { commitMatrix, dismissMatrix, pendingMatrix, type MatrixInput } from "./matrix-create-intent";
import { WorkMetadataPanel } from "./work-metadata-panel";
import { WorkPublicationPanel } from "./work-publication-panel";
import { CombinationPublicationPanel } from "./combination-publication-panel";
import { PrivateDerivedHandoffControls } from "./private-derived-handoff-controls";
import { WorkMaintenance } from "./work-maintenance";
import { EvaluationImportPanel } from "./evaluation-import-panel";
import { WorkLocalChartBatch } from "./work-local-chart-batch";
import { WorkFoldersPanel, type FolderFilter } from "./work-folders-panel";
import { useWorkFolders } from "./use-work-folders";
import { WorkPublicationBatch } from "./work-publication-batch";
import { WorkHistoryPanel } from "./work-history-panel";
import type { HistoryReceipt } from "./work-history-client";
import styles from "./work-hub.module.css";

const kindNames = { ranking: "单榜", matrix: "矩阵", chart: "图表", asset: "素材" };
type Kind = keyof typeof kindNames;
type NewRanking = { action: "center-create" | "center-copy" | "center-import"; entry: Entry; title?: string };
type History = Awaited<ReturnType<typeof workClient.history>>["versions"];

export function WorkCenter({ acceptRankings, acceptCenterChart, library, acceptMatrix, initialId, list, busy, dirty, metadataLocked, changeMetadata, run, refresh, refreshPrivateHandoff, afterRecovery, afterBatch, openItem, openStudioMatrix, openGalleryInterval, openGalleryLinked, openGalleryPaired, openStudioTimeline, openStudioLinked, openStudioCalibration, openStudioPaired, openStudioQuarter, openStudioRawMetric, openStudioBenchmarkEdition, openStudioPersonality, acceptAsset }: {
  acceptRankings: (rows: WorkSummary[]) => void;
  acceptCenterChart: (saved: Item, items: WorkSummary[]) => void;
  acceptAsset: (saved: Item) => Promise<void>;
  acceptMatrix: (saved: Item, check: () => void) => Promise<void>;
  afterRecovery: (work: WorkSummary, receipt: HistoryReceipt) => Promise<void>;
  afterBatch: (work: WorkSummary, receipt: HistoryReceipt) => Promise<void>;
  library: string; metadataLocked: boolean; changeMetadata: (locked: boolean) => void;
  openItem: (target: WorkSummary, failed?: () => void, purpose?: "phone-share") => Promise<string>;
  openStudioMatrix: (target: WorkSummary, selected: () => boolean) => Promise<string>;
  openGalleryInterval: (target: WorkSummary, selected: () => boolean) => Promise<string>;
  openGalleryPaired: (target: WorkSummary, selected: () => boolean) => Promise<string>;
  openGalleryLinked: (target: WorkSummary, selected: () => boolean) => Promise<string>;
  openStudioTimeline: (target: WorkSummary, selected: () => boolean) => Promise<string>;
  openStudioLinked: (target: WorkSummary, selected: () => boolean) => Promise<string>;
  openStudioPersonality: (target: WorkSummary, selected: () => boolean) => Promise<string>;
  openStudioBenchmarkEdition: (target: WorkSummary, selected: () => boolean) => Promise<string>;
  openStudioRawMetric: (target: WorkSummary, selected: () => boolean) => Promise<string>;
  openStudioQuarter: (target: WorkSummary, selected: () => boolean) => Promise<string>;
  openStudioPaired: (target: WorkSummary, selected: () => boolean) => Promise<string>;
  openStudioCalibration: (target: WorkSummary, selected: () => boolean) => Promise<string>;
  initialId?: string; list: WorkSummary[]; busy: boolean; dirty: boolean;
  run: (action: () => Promise<string>) => Promise<void>;
  refresh: (id?: string) => Promise<void>;
  refreshPrivateHandoff: (id: string, active: () => boolean) => Promise<boolean>;
}) {
  const [matrix, setMatrix] = useState(() => pendingMatrix(library));
  const [search, setSearch] = useState("");
  const [trash, setTrash] = useState(false);
  const [selected, select] = useState(initialId ?? "");
  const [protectedChallenge, setProtectedChallenge]=useState<CenterPrivateOpenChallenge>();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Kind>("ranking");
  const [history, setHistory] = useState<{ id: string; version: number; values: History }>();
  const [order, setOrder] = useState("opened");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const folders = useWorkFolders(library, list);
  const [folderChoice, chooseFolder] = useState<{ epoch: number; value: FolderFilter }>();
  const folderFilter = folderChoice && folderChoice.epoch === folders.epoch ? folderChoice.value : "all";
  function setFolderFilter(value: FolderFilter) {
    if (folders.epoch !== undefined) chooseFolder({ epoch: folders.epoch, value });
  }
  const [index, setIndex] = useState<{ list: WorkSummary[]; rows?: Map<string, WorkMetadata> }>();
  const [chartCreate, setChartCreate] = useState(() => pendingChartCreate(library));
  const [chart, setChart] = useState(() => pendingCenterChart(library));
  const [asset, setAsset] = useState(() => pendingAsset(library));
  const [receipt, setReceipt] = useState("");
  const directory = useRef<HTMLSelectElement>(null);
  const returnToList = useRef(false);
  const restoreFocus = useRef<string | null>(null);
  useEffect(() => {
    if (!library) return;
    const controller = new AbortController();
    readMetadata(library, controller.signal).then(rows => {
      if (!controller.signal.aborted) setIndex({ list, rows });
    }, () => {
      if (!controller.signal.aborted) setIndex({ list });
    });
    return () => controller.abort();
  }, [library, list]);

  const rows = index?.list === list ? index.rows : undefined;
  function metadata(row: WorkSummary) {
    const record = rows?.get(row.id);
    return !row.trashed && record?.kind === row.kind && record.version === row.version ? record : undefined;
  }
  const edited = !trash && order === "edited";
  const query = search.trim().normalize("NFC").toLowerCase();
  const filtered = list.filter(row => {
    if (row.trashed !== trash) return false;
    if (!trash && folderFilter !== "all") {
      const place=folders.index?.placements.get(row.id);
      if(!place||place.baseVersion!==row.version||place.kind!==row.kind)return false;
      if(folderFilter==="unassigned"?place.folderId!==null:folderFilter!=="folder:"+place.folderId)return false;
    }
    const record = metadata(row);
    if (!trash && favoritesOnly && !record?.favorite) return false;
    return [row.title, kindNames[row.kind], row.id, ...(record?.tags ?? [])].join(" ").normalize("NFC").toLowerCase().includes(query);
  }).sort((a, b) => edited ?
    (metadata(b)?.editOrder ?? 0) - (metadata(a)?.editOrder ?? 0) || a.id.localeCompare(b.id) :
    (b.lastOpened ?? "").localeCompare(a.lastOpened ?? "") || b.updatedAt.localeCompare(a.updatedAt));
  // Never turn a filtered, recycled or stale selection into the next work.
  const matches = filtered.filter(row => row.id === selected);
  const target = matches.length === 1 ? matches[0] : library ? undefined : filtered[0];
  const record = target && metadata(target);
  function choose(id: string) {
    setHistory(undefined);
    setProtectedChallenge(undefined);
    select(id);
    setReceipt("");
  }

  function saved(next: WorkMetadata) {
    if (!record || record.id !== next.id || !rows) return;
    setIndex({ list, rows: new Map(rows).set(next.id, next) });
    setReceipt("已保存收藏和标签：" + next.id);
    changeMetadata(false);
    returnToList.current = document.activeElement === document.body;
  }
  const disabled = busy || dirty;
  const searchInput = useRef<HTMLInputElement>(null);
  const resumeSearch = useRef<(() => void) | null>(null);

  // A failed open can leave the same button pointing to a different work.
  // Consume this failure once, after the fieldset has been enabled again.
  useLayoutEffect(() => {
    if (busy) return;
    if (restoreFocus.current) {
      const original = restoreFocus.current;
      restoreFocus.current = null;
      if (document.hasFocus() && document.activeElement === document.body) {
        const field = directory.current;
        const trigger = target?.id === original && field?.closest("dialog:modal")?.querySelector<HTMLButtonElement>("#center-history:enabled");
        (trigger || field)?.focus();
      }
    }
    if (returnToList.current) {
      returnToList.current = false;
      if (document.hasFocus() && document.activeElement === document.body) directory.current?.focus();
    }
    const resume = resumeSearch.current;
    resumeSearch.current = null;
    if (!dirty && !trash) resume?.();
  });

  const offerProtectedInterval=matchesPrivateOpenChallenge(protectedChallenge,target,library,trash,"interval-chart");
  const offerNativePaired=matchesPrivateOpenChallenge(protectedChallenge,target,library,trash,"paired-chart");
  const offerNativeLinked=matchesPrivateOpenChallenge(protectedChallenge,target,library,trash,"linked-chart");
  const offerTimeline=matchesPrivateOpenChallenge(protectedChallenge,target,library,trash,"timeline");
  const offerLinked=matchesPrivateOpenChallenge(protectedChallenge,target,library,trash,"linked");
  const offerPersonality=matchesPrivateOpenChallenge(protectedChallenge,target,library,trash,"personality");
  const offerBenchmarkEdition=matchesPrivateOpenChallenge(protectedChallenge,target,library,trash,"benchmark-editions");
  const offerRawMetric=matchesPrivateOpenChallenge(protectedChallenge,target,library,trash,"raw-metric");
  const offerQuarter=matchesPrivateOpenChallenge(protectedChallenge,target,library,trash,"quarter");
  const offerPaired=matchesPrivateOpenChallenge(protectedChallenge,target,library,trash,"paired");
  const offerCalibration=matchesPrivateOpenChallenge(protectedChallenge,target,library,trash,"calibration");

  function open(event: MouseEvent<HTMLButtonElement>, purpose?: "phone-share") {
    if (!target) return;
    resumeSearch.current = null;
    const field = searchInput.current;
    const dialog = event.currentTarget.closest("dialog:modal");
    const library = joinedHeaders()["X-WildBench-Library"];
    const ordinaryOpen = async (failed?: () => void) => {
      try { return await openItem(target, failed, purpose); }
      catch (error) {
        const challenge=!purpose ? privateOpenChallenge(error,target,library) : undefined;
        if(challenge){
          // Refusal offers a second explicit action; it never sends a private header itself.
          setProtectedChallenge(challenge);
          if(challenge.kind==="timeline") throw new CenterTimelineRequired();
          if(challenge.kind==="linked"||challenge.kind==="calibration"||challenge.kind==="paired"||challenge.kind==="quarter"||challenge.kind==="raw-metric"||challenge.kind==="benchmark-editions"||challenge.kind==="personality")throw new CenterProtectedMatrixRequired(challenge.kind);
        }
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

  function verifyLibrary() {
    if ((joinedHeaders()["X-WildBench-Library"] ?? "") !== library) {
      throw new WorkConflict("工作库已切换，请回原库重新选择作品。");
    }
  }

  async function saveRanking(input: NewRanking | RankingCreateIntent) {
    function check() {
      verifyLibrary();
      if (!library || !directory.current?.closest("dialog:modal")) throw new WorkConflict("请回作品中心核对单榜。");
    }
    function apply(_saved: WorkSnapshot, rows: WorkSummary[]) {
      check();
      // Creating a ranking selects its directory row, not the first chart or
      // the underlying Studio editor. Opening it is a separate user action.
      acceptRankings(rows);
    }
    check();
    let saved: WorkSnapshot;
    if ("operationId" in input) {
      saved = await verifyRankingCreate(input, apply, check);
    } else {
      const { action, entry: { id, version, body }, title } = input;
      if (!("dataset" in body)) throw new WorkConflict("请重新选择单榜。");
      // Template IDs are provisional. Bind the title and derive its only row
      // from the retained creation ID so a cold retry is byte-for-byte stable.
      const template = action === "center-create";
      const source = template ? { title } : { id, version, title, body };
      saved = await confirmRankingCreate(library, action, source, (id, updatedAt) => {
        const dataset = { ...body.dataset, title: title ?? body.dataset.title };
        if (template) dataset.models = [{ ...dataset.models[0], rowId: "seed-" + id }];
        return { ...body, id, updatedAt, dataset };
      }, apply, check);
    }
    check();
    const scopeNotice = selectCreated(saved.id, input.action);
    return "已核实单榜 " + saved.id + " · v" + saved.version + "。选择「打开」继续编辑。" + scopeNotice;
  }

  function verifyMatrix() {
    verifyLibrary();
    if (!library || !directory.current?.closest("dialog:modal")) {
      throw new WorkConflict("请回原工作库的作品中心核对矩阵。");
    }
  }

  async function saveMatrix(input?: MatrixInput) {
    try {
      const saved = await commitMatrix(library, matrix.intent, input, verifyMatrix, acceptMatrix);
      verifyMatrix();
      const scopeNotice = selectCreated(saved.id, input?.action ?? matrix.intent?.action);
      return "已核实并打开新建矩阵 " + saved.id + " · v" + saved.version + "。" + scopeNotice;
    } finally {
      setMatrix(pendingMatrix(library));
    }
  }

  async function forgetMatrix() {
    const prior = matrix.intent;
    if (!prior || !window.confirm("只放弃本机对矩阵 " + prior.id + " 的核对，不撤销已写入的作品。再次新建可能产生重复项。继续？")) {
      return "已保留矩阵核对记录。";
    }
    try {
      await dismissMatrix(library, prior, verifyMatrix);
      return "已放弃这条核对记录，工作库未改动。";
    } finally {
      setMatrix(pendingMatrix(library));
    }
  }

  async function readHistory(work: WorkSummary) {
    setHistory(undefined);
    verifyLibrary();
    const { versions } = await workClient.history(work);
    if (library) {
      // A held response may describe the old head, even when its first
      // version matches the selection. Recheck the live directory, not a title.
      verifyLibrary();
      const { items } = await request<{ items: WorkSummary[] }>(itemsRoute);
      verifyLibrary();
      const matches = items.filter(row => row.id === work.id);
      if (matches.length !== 1 || matches[0].trashed !== false || matches[0].kind !== work.kind ||
          matches[0].version !== work.version || versions.length !== work.version ||
          versions.some((row, index) => row.version !== work.version - index)) {
        throw new WorkConflict("作品已变化，请刷新工作库后重新查看历史。");
      }
    }
    setHistory({ id: work.id, version: work.version, values: versions });
    return "选择一个历史版本，恢复会另建新版本。";
  }

  async function restoreHistory(work: WorkSummary, from: number) {
    setHistory(undefined);
    verifyLibrary();
    if (!library) {
      await workClient.recover(work, from);
      await show(work.id);
      return "已从 v" + from + " 恢复为新版本。";
    }
    restoreFocus.current = work.id;
    const response = await workClient.recover(work, from) as { snapshot?: Item };
    verifyLibrary();
    const saved = response?.snapshot;
    if (!saved || saved.id !== work.id || saved.body?.id !== work.id || saved.body.kind !== work.kind ||
        saved.version !== work.version + 1 || !Number.isSafeInteger(saved.version)) {
      throw new WorkConflict("未能核实恢复回执，请刷新原工作库核对。");
    }
    const message = "「" + work.id + "」已从 v" + from + " 恢复为 v" + saved.version + "。";
    try {
      await afterRecovery(work, { id: work.id, version: saved.version, head: saved.version, restoredFrom: from });
    } catch {
      return message + "作品已不在活动目录或未能核实，请刷新后重新选择。";
    }
    return message;
  }

  function verifyChart() {
    verifyLibrary();
    if (!library || !directory.current?.closest("dialog:modal")) {
      throw new WorkConflict("请回原工作库的作品中心核对图表。");
    }
  }
  async function saveChart(input?: CenterChartInput) {
    try {
      const saved = await copyCenterChart(library, chart.intent, input, verifyChart, acceptCenterChart);
      verifyChart();
      const scopeNotice = selectCreated(saved.id, "copy");
      return "已核实并打开图表副本 " + saved.id + " · v" + saved.version + "。" + scopeNotice;
    } finally { setChart(pendingCenterChart(library)); }
  }
  async function createChart(input?: ChartCreateInput) {
    try {
      const saved = await commitChartCreate(library, chartCreate.intent, input, verifyChart, acceptCenterChart);
      verifyChart();
      const scopeNotice = selectCreated(saved.id, input?.action ?? chartCreate.intent?.action);
      return "已核实并打开图表 " + saved.id + " · v" + saved.version + "。" + scopeNotice;
    } finally { setChartCreate(pendingChartCreate(library)); }
  }
  async function forgetChartCreate() {
    const prior = chartCreate.intent;
    if (!prior || !window.confirm("只放弃本机对图表 " + prior.id + " 的核对，不撤销已写入的作品。再次新建或导入可能重复，继续？")) {
      return "已保留图表核对记录。";
    }
    try {
      await dismissChartCreate(library, prior, verifyChart);
      return "已放弃这条核对记录，工作库未改动。";
    } finally { setChartCreate(pendingChartCreate(library)); }
  }
  function verifyAsset() {
    verifyLibrary();
    if (!directory.current?.isConnected) throw new WorkConflict("请在原工作库重新核对素材。");
  }
  async function saveAsset(input?: AssetInput) {
    try {
      const saved = await commitAsset(library, asset.intent, input, verifyAsset, acceptAsset);
      const scopeNotice = selectCreated(saved.id, input?.action ?? asset.intent?.action);
      return "已核实并打开素材 " + saved.id + " · v" + saved.version + "。" + scopeNotice;
    } finally { setAsset(pendingAsset(library)); }
  }
  async function show(id: string) {
    await refresh(id);
    selectResult(id);
  }
  // Call only after the exact creation or its pending receipt was verified.
  // Explicit Center creations get fresh IDs and no folder membership.
  // Keep an already-visible scope; unrelated ranking intents (e.g. pack)
  // are not directory actions and must not switch the user's folder.
  function selectCreated(id: string, action: RankingCreateIntent["action"] | MatrixInput["action"] | undefined) {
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
    setSearch("");
    setName("");
  }
  return <><fieldset className={styles.fields} disabled={disabled || metadataLocked}>
    <h3>作品中心 · {edited ? "最近编辑优先" : "最近打开优先"}</h3>
    {library && !trash && <WorkFoldersPanel key={"folder-panel-"+folders.epoch} index={folders.index} filter={folderFilter} choose={setFolderFilter}
      target={target} disabled={disabled||metadataLocked||folders.busy} reason={folders.reason} pending={folders.pending} abandon={folders.abandon}
      verify={()=>void folders.verify()} create={name=>void folders.create(name)}
      move={id=>{if(target)void folders.move(target,id);}}/>}
    {library && <RankingCreationNotice center blocked={disabled || metadataLocked}
      verify={intent => run(() => saveRanking(intent))} />}
    {library && matrix.issue && <p role="alert">{matrix.issue}</p>}
    {library && matrix.intent && <div className={styles.inline} id="center-matrix-status"
      key={matrix.intent.operationId} data-id={matrix.intent.id}>
      <p role="status">矩阵{{ create: "新建", copy: "复制", import: "导入" }[matrix.intent.action]}待核对：{matrix.intent.id}。
        先核对结果；若未写入，请用相同来源和名称重试。</p>
      <button type="button" id="center-matrix-recheck" onClick={() => run(() => saveMatrix())}>核对并打开矩阵</button>
      <button type="button" id="center-matrix-dismiss" onClick={() => run(forgetMatrix)}>放弃本条核对</button>
    </div>}
    {chartCreate.issue && <p role="alert">{chartCreate.issue}</p>}
    {chartCreate.intent && <div key={chartCreate.intent.operationId} id="center-chart-create-status"
      role="status" data-id={chartCreate.intent.id}>
      图表{chartCreate.intent.action === "create" ? "新建" : "导入"}待核对 · {chartCreate.intent.id}
      {chartCreate.intent.action === "import" && <>（来源 {chartCreate.intent.source} · v{chartCreate.intent.version}）</>}
      <p>请先只读核对。若未写入，{chartCreate.intent.action === "create" ?
        "选择图表，用原名称从模板重试。" : "重新选择原便携文件导入。"}</p>
      <div className={styles.inline}>
        <button type="button" id="center-chart-create-recheck" onClick={() => run(() => createChart())}>只读核对并打开图表</button>
        <button type="button" id="center-chart-create-dismiss" onClick={() => run(forgetChartCreate)}>放弃本条核对</button>
      </div>
    </div>}
    {chart.issue && <p role="alert">{chart.issue}</p>}
    {chart.intent && <div key={chart.intent.operationId} id="center-chart-status" role="status">
      图表副本待核对 · {chart.intent.id}（来源 {chart.intent.source} · v{chart.intent.version}）
      <p>先只读核对。若未写入，请选中原图和版本，用相同名称重试复制。</p>
      <div className={styles.inline}>
        <button type="button" id="center-chart-recheck" onClick={() => run(() => saveChart())}>只读核对并打开</button>
        <button type="button" id="center-chart-dismiss" onClick={() => {
          const prior = chart.intent;
          if (!prior || !window.confirm("仅放弃本机对图表副本 " + prior.id + " 的核对，不撤销已写入的作品。再次复制可能重复，继续？")) return;
          void run(async () => {
            try { await dismissCenterChart(library, prior, verifyChart); }
            finally { setChart(pendingCenterChart(library)); }
            return "已放弃本机核对记录，未修改工作库。";
          });
        }}>放弃核对记录</button>
      </div>
    </div>}
    {asset.issue && <p role="alert">{asset.issue}</p>}
    {asset.intent && <div key={asset.intent.operationId} id="center-asset-status" role="status">
      素材{({ create: "新建", import: "导入", copy: "复制" })[asset.intent.action]}待核对 · {asset.intent.id}
      {asset.intent.source && <>（来源 {asset.intent.source} · v{asset.intent.version}）</>}
      <p>先只读核对。若未写入，请用相同来源、名称或文件重试原操作；不要另建。</p>
      <div className={styles.inline}>
        <button type="button" id="center-asset-recheck" onClick={() => run(() => saveAsset())}>只读核对并打开</button>
        <button type="button" id="center-asset-dismiss" onClick={() => {
          const prior = asset.intent;
          if (!prior || !window.confirm("仅放弃本机这条待核对记录，不撤销已写入的素材。之后另建可能产生重复项。继续？")) return;
          void run(async () => {
            try { await dismissAsset(library, prior, verifyAsset); }
            finally { setAsset(pendingAsset(library)); }
            return "已放弃本机待核对记录，未修改工作库。";
          });
        }}>放弃本机记录</button>
      </div>
    </div>}
    <div className={styles.inline}>
      <select aria-label="新建类型" id="center-kind" value={kind} onChange={e => setKind(e.target.value as Kind)}>
        {Object.entries(kindNames).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
      <input id="center-title" aria-label="作品名称" maxLength={120} placeholder="新建、复制或重命名" value={name} onChange={e => setName(e.target.value)} />
      <button id="center-create" type="button" disabled={!name.trim()} onClick={() => run(async () => {
        const entry = create(kind);
        if (library && kind === "ranking") return saveRanking({ action: "center-create", entry, title: name.trim() });
        if (library && kind === "chart") return createChart(chartInput(entry, name.trim()));
        if (library && kind === "matrix") return saveMatrix(matrixInput("create", entry, name.trim()));
        if (library && kind === "asset") return saveAsset(newAsset("create", entry, name.trim()));
        await write(entry, name.trim());
        await show(entry.id);
        return "已从示例模板新建，打开后可以继续编辑。";
      })}>从模板新建</button>
      <label className={styles.upload}>导入为副本<input hidden type="file" id="center-file" accept=".json" onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void run(async () => {
          if (file.size > 32 * 1024 * 1024) throw new Error("请使用 32 MiB 以内的便携作品。");
          const input = readPortable(new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()));
          if (library && "dataset" in input.body) return saveRanking({ action: "center-import", entry: input });
          if (library && "kind" in input.body && input.body.kind === "chart") return createChart(chartInput(input));
          if (library && "kind" in input.body && input.body.kind === "matrix") return saveMatrix(matrixInput("import", input));
          if (library && "kind" in input.body && input.body.kind === "asset") return saveAsset(newAsset("import", input));
          const id = crypto.randomUUID();
          await write({ ...input, id, version: 0 });
          await show(id);
          return "已导入独立副本，未覆盖旧稿。";
        });
      }} /></label>
    </div>
    <div className={styles.inline}>
      <input ref={searchInput} id="center-search" type="search" aria-label="搜索作品" value={search} placeholder={library ? "搜索标题、类型、ID 或标签" : "搜索标题、类型或 ID"}
        onChange={e => { setSearch(e.target.value); choose(""); }} />
      <label><input type="checkbox" id="center-trash-view" checked={trash} onChange={e => { setTrash(e.target.checked); choose(""); }} /> 回收站</label>
      {library && !trash && <>
        <select id="center-order" aria-label="作品排序" value={order} onChange={event => setOrder(event.target.value)}>
          <option value="opened">最近打开</option>
          <option value="edited">最近编辑</option>
        </select>
        <label><input id="center-favorites-only" type="checkbox" checked={favoritesOnly}
          onChange={event => { setFavoritesOnly(event.target.checked); choose(""); }} /> 仅收藏</label>
      </>}
      <span>{filtered.length} 项</span>
    </div>
    <select id="center-list" ref={directory} aria-label="全部作品" value={target?.id ?? ""} onChange={e => choose(e.target.value)}>
      {(library || !target) && <option value="">{filtered.length ? "请选择作品" : "没有匹配的作品"}</option>}
      {filtered.map(row => <option key={row.id} value={row.id}>
        {metadata(row)?.favorite ? "★ " : ""}{kindNames[row.kind]} · {row.title} · v{row.version} · {row.id.slice(-6)}
      </option>)}
    </select>
    {library && !trash && <p role="status">{index?.list !== list ? "正在读取收藏与标签…" :
      !rows ? "未读取到标记和编辑时间，请刷新工作库。" :
      target && target.kind !== "asset" && !record ? "作品已变化，请刷新工作库后重新选择。" :
      receipt || (target ? "当前选择：" + target.id : "请选择作品，搜索和排序不会自动打开。")}</p>}
    {target && <>
      <div className={styles.inline}>
        {!trash && <>
          <button type="button" id="center-open" onClick={open}>打开</button>
          {offerProtectedInterval && <button type="button" id="center-open-protected-interval" onClick={() => {
            const field = directory.current;
            void run(() => openGalleryInterval(target, () => Boolean(field?.isConnected &&
              field === directory.current && field.value === target.id && field.closest("dialog:modal"))));
          }}>在图表库打开受保护区间图</button>}
          {offerNativePaired && <button type="button" id="center-open-protected-paired" onClick={()=>{
            const field=directory.current;void run(()=>openGalleryPaired(target,()=>Boolean(field?.isConnected&&field===directory.current&&field.value===target.id&&field.closest("dialog:modal"))));
          }}>在图表库打开受保护配对图</button>}
          {offerNativeLinked && <button type="button" id="center-open-protected-linked" onClick={()=>{
            const field=directory.current;void run(()=>openGalleryLinked(target,()=>Boolean(field?.isConnected&&field===directory.current&&field.value===target.id&&field.closest("dialog:modal"))));
          }}>在图表库打开受保护档位连线</button>}
          {offerPersonality && <button type="button" id="center-open-studio-personality" onClick={()=>{
            const field=directory.current;void run(()=>openStudioPersonality(target,()=>Boolean(field?.isConnected&&field===directory.current&&field.value===target.id&&field.closest("dialog:modal"))));
          }}>在 Studio 打开人格原值</button>}
          {offerBenchmarkEdition && <button type="button" id="center-open-studio-benchmark-editions" onClick={()=>{
            const field=directory.current;void run(()=>openStudioBenchmarkEdition(target,()=>Boolean(field?.isConnected&&field===directory.current&&field.value===target.id&&field.closest("dialog:modal"))));
          }}>在 Studio 打开版本并排原值</button>}
          {offerRawMetric && <button type="button" id="center-open-studio-raw-metric" onClick={()=>{
            const field=directory.current;void run(()=>openStudioRawMetric(target,()=>Boolean(field?.isConnected&&field===directory.current&&field.value===target.id&&field.closest("dialog:modal"))));
          }}>在 Studio 打开原始指标表</button>}
          {offerQuarter && <button type="button" id="center-open-studio-quarter" onClick={()=>{
            const field=directory.current;void run(()=>openStudioQuarter(target,()=>Boolean(field?.isConnected&&field===directory.current&&field.value===target.id&&field.closest("dialog:modal"))));
          }}>在 Studio 打开季度原始观测</button>}
          {offerPaired && <button type="button" id="center-open-studio-paired" onClick={()=>{
            const field=directory.current;void run(()=>openStudioPaired(target,()=>Boolean(field?.isConnected&&field===directory.current&&field.value===target.id&&field.closest("dialog:modal"))));
          }}>在 Studio 打开配对原值表</button>}
          {offerCalibration && <button type="button" id="center-open-studio-calibration" onClick={()=>{
            const field=directory.current;
            void run(()=>openStudioCalibration(target,()=>Boolean(field?.isConnected&&field===directory.current&&
              field.value===target.id&&field.closest("dialog:modal"))));
          }}>在 Studio 打开校准原始观测</button>}
          {offerLinked && <button type="button" id="center-open-studio-linked" onClick={()=>{
            const field=directory.current;
            void run(()=>openStudioLinked(target,()=>Boolean(field?.isConnected&&field===directory.current&&
              field.value===target.id&&field.closest("dialog:modal"))));
          }}>在 Studio 打开档位连线原值表</button>}
          {offerTimeline && <button type="button" id="center-open-studio-timeline" onClick={()=>{
            const field=directory.current;
            void run(()=>openStudioTimeline(target,()=>Boolean(field?.isConnected&&field===directory.current&&
              field.value===target.id&&field.closest("dialog:modal"))));
          }}>在 Studio 打开时序原值表</button>}
          {library && target.kind === "matrix" && <>
            <button type="button" id="center-open-studio-matrix" onClick={() => {
              const field = directory.current;
              void run(async () => {
                try { return await openStudioMatrix(target, () => Boolean(field?.isConnected &&
                  field === directory.current && field.value === target.id && field.closest("dialog:modal"))); }
                catch(error) {
                  const challenge=privateOpenChallenge(error,target,library);
                  if(challenge?.kind==="timeline"||challenge?.kind==="linked"||challenge?.kind==="calibration"||challenge?.kind==="paired"||challenge?.kind==="quarter"||challenge?.kind==="raw-metric"||challenge?.kind==="benchmark-editions"||challenge?.kind==="personality"){
                    setProtectedChallenge(challenge);
                    if(challenge.kind==="timeline")throw new CenterTimelineRequired();
                    throw new CenterProtectedMatrixRequired(challenge.kind);
                  }
                  throw error;
                }
              });
            }}>在 Studio 打开原值表</button>
            <small>私有区间作品不支持普通便携 JSON 或历史恢复，须用此入口。</small>
          </>}
          {library && target.kind === "ranking" && <button type="button" id="center-share-ranking"
            onClick={event => open(event, "phone-share")}>打开手机分享</button>}
          <button type="button" id="center-copy" onClick={() => run(async () => {
            if (library && target.kind === "matrix") {
              verifyMatrix();
              const result = await ordinaryCenterRequest(workClient.directory(target.id, "exact"));
              const current = ordinaryCenterItem(result.current);
              verifyMatrix();
              if (!current || current.id !== target.id || current.version !== target.version) {
                throw new WorkConflict("原矩阵已变化，请刷新后重新选择，或核对之前的副本。");
              }
              return saveMatrix(matrixInput("copy", current, name.trim() || target.title + " 副本"));
            }
            const source = await fetchVersion(target);
            const title = name.trim() || target.title + " 副本";
            if (library && target.kind === "ranking") return saveRanking({ action: "center-copy", entry: source, title });
            if (library && target.kind === "chart") {
              if (!("kind" in source.body) || source.body.kind !== "chart") throw new WorkConflict("原图标识不一致。");
              if (isProtectedChartWorkText(source.body.document)) {
                throw new WorkConflict("受保护箱线图不能用普通复制；可导出只含图表的便携 JSON，完整私有来源请用整库备份。");
              }
              return saveChart({ item: { ...source, body: source.body }, title });
            }
            if (library && target.kind === "asset") return saveAsset(newAsset("copy", source, title));
            const id = crypto.randomUUID();
            await write({ ...source, id, version: 0 }, title);
            await show(id);
            return "已另存为独立作品。";
          })}>复制</button>
          <button type="button" id="center-rename" disabled={!name.trim()} onClick={() => run(async () => {
            await write(await fetchVersion(target), name.trim());
            await show(target.id);
            return "已重命名。";
          })}>重命名</button>
          <button type="button" id="center-portable" onClick={() => run(async () => {
            const visualOnly = await portable(await fetchVersion(target));
            return visualOnly ? "已生成仅含图表的便携 JSON，不含私有来源或历史。完整恢复请用整库备份。"
              : "已生成便携 JSON，包含当前版本及内嵌素材，不含历史。";
          })}>便携 JSON</button>
          {library && (target.kind === "matrix" || target.kind === "ranking") && <WorkPublicationPanel
            key={JSON.stringify([library, target.id, target.version])} library={library} target={target} />}
          {library && (target.kind === "ranking" || target.kind === "matrix") && <CombinationPublicationPanel
            key={JSON.stringify(["combination",library,target.id,target.version])} library={library} target={target} />}
          {library && (target.kind === "matrix" || target.kind === "ranking") ?
            <WorkHistoryPanel key={JSON.stringify([library, target.kind, target.id, target.version])}
              library={library} target={target} restored={receipt => {
                restoreFocus.current = target.id;
                void run(async () => {
                  const message = "已从 v" + receipt.restoredFrom + " 恢复为 v" + receipt.version + "，保留原版本。";
                  try { await afterRecovery(target, receipt); }
                  catch { return message + "目录未同步，请回原工作库刷新核对。"; }
                  return message;
                });
              }} /> :
          <button type="button" id="center-history" onClick={() => run(() => readHistory(target))}>历史</button>}
        </>}
        <button type="button" id="center-trash" disabled={target.id === "default-example"} onClick={() => run(async () => {
          await workClient.trash(target);
          await refresh();
          return trash ? "已还原。" : "已移入回收站。";
        })}>{trash ? "还原" : "移入回收站"}</button>
      </div>
      {!trash && history?.id === target.id && history.version === target.version && <div className={styles.inline}>
        {history.values.map(v => <button key={v.version} type="button" id={"center-version-" + v.version}
          disabled={target.version === v.version} onClick={() => run(() => restoreHistory(target, v.version))}>
          恢复 v{v.version} · {v.bytes} B</button>)}
      </div>}
    </>}
    {library && <EvaluationImportPanel key={"evaluation-" + library} library={library} list={list}
      locked={busy || dirty || metadataLocked} afterRecovery={afterBatch} />}
    {library && <PrivateDerivedHandoffControls key={"private-derived-"+library} library={library} target={target} locked={disabled||metadataLocked}
      selected={row=>Boolean(directory.current?.isConnected&&directory.current.value===row.id&&directory.current.closest("dialog:modal"))}
      created={async(id,active)=>{if(!active())return;if(await refreshPrivateHandoff(id,active)&&active())selectCreated(id,"import");}} open={openStudioMatrix}/>}
    {library && <WorkMaintenance key={"usage-" + library} library={library} />}
    {library && <WorkLocalChartBatch key={"private-charts-"+library} library={library} works={list} />}
    {library && <WorkPublicationBatch key={"publication-batch-"+library} library={library} works={list} />}
  </fieldset>
  {library && record && <fieldset className={styles.fields} disabled={disabled}>
    <WorkMetadataPanel key={JSON.stringify([library, record.kind, record.id, record.version, record.metadataVersion])}
      library={library} row={record} change={changeMetadata} saved={saved} />
  </fieldset>}</>;
}
