import { useState } from "react";
import { isProtectedChartWorkText } from "../../../shared/charts/chart-work-document";
import { ordinaryCenterItem } from "./center-studio-open";
import { readCenterVersion as fetchVersion, requestOrdinaryCenter as ordinaryCenterRequest,
  writeCenterDocument as write } from "./center-document-actions";
import {
  centerAssetInput as newAsset, centerChartInput as chartInput, centerMatrixInput as matrixInput,
  centerTemplate as create, type CenterEntry as Entry,
} from "./center-entry-inputs";
import { checkPortableSize, readPortableBytes, type Item } from "../../../shared/work-items";
import type { WorkSnapshot, WorkSummary } from "../../../shared/work-library";
import { RankingCreationNotice } from "../_leaderboards/ranking-board-controls";
import { confirmRankingCreate, verifyRankingCreate, type RankingCreateIntent } from "./ranking-create";
import { workClient, WorkConflict } from "./work-client";
import {
  copyCenterChart, dismissCenterChart, pendingCenterChart, type CenterChartInput,
  commitChartCreate, dismissChartCreate, pendingChartCreate, type ChartCreateInput,
} from "./center-chart-copy";
import { commitAsset, dismissAsset, pendingAsset, type AssetInput } from "./asset-intent";
import { commitMatrix, dismissMatrix, pendingMatrix, type MatrixInput } from "./matrix-create-intent";
import { kindNames } from "./center-directory";
import styles from "./work-hub.module.css";

type Kind = keyof typeof kindNames;
type NewRanking = { action: "center-create" | "center-copy" | "center-import"; entry: Entry; title?: string };
type Action = MatrixInput["action"];
type Marker = { id: string; operationId: string; source: string; version: number; action?: Action };
export type SelectCreated = (id: string, action: RankingCreateIntent["action"] | Action) => string;
type Run = (operation: () => Promise<string>) => Promise<void>;

export type CreationProps = {
  acceptRankings: (rows: WorkSummary[]) => void;
  acceptCenterChart: (saved: Item, items: WorkSummary[]) => void;
  acceptAsset: (saved: Item) => Promise<void>;
  acceptMatrix: (saved: Item, check: () => void) => Promise<void>;
  library: string;
  run: Run;
};

type Context = { library: string; check: () => void; selectCreated: SelectCreated };
type ItemAction = "matrix" | "chart-create" | "chart" | "asset";
const labels = { matrix: "矩阵", "chart-create": "图表", chart: "图表", asset: "素材" };
const instructions = {
  create: "若未写入，请用原名称从模板新建。",
  copy: "若未写入，请选择原作品及版本，用相同名称重试复制。",
  import: "若未写入，请重新选择原便携文件导入。",
};

// Each creation type keeps its own marker, digest and proof, including separate
// chart create and chart copy operations. Rechecking never supplies write input.
function usePendingItem<I extends Marker, Input>(
  { library, check, selectCreated }: Context, kind: ItemAction,
  read: (library: string) => { intent?: I; issue: string },
  commit: (prior: I | undefined, input: Input | undefined) => Promise<Item>,
  dismiss: (library: string, prior: I, verify: () => void) => Promise<void>,
) {
  const [{ intent, issue }, update] = useState(() => read(library));
  const label = labels[kind];

  async function save(input: Input | undefined, action: Action) {
    try {
      check();
      const saved = await commit(intent, input);
      check();
      return `已核实并打开${label} ${saved.id} · v${saved.version}。` + selectCreated(saved.id, action);
    } finally {
      update(read(library));
    }
  }

  async function forget() {
    check();
    if (!intent || !window.confirm(`仅放弃本机对${label} ${intent.id} 的核对，不撤销已写入的作品。再次操作可能产生重复项。继续？`)) {
      return "已保留核对记录。";
    }
    try {
      await dismiss(library, intent, check);
      return "已放弃本机核对记录，工作库未改动。";
    } finally {
      update(read(library));
    }
  }
  const action = intent?.action ?? "copy";
  return { save, pending: { kind, label, issue, intent, action, verify: () => save(undefined, action), forget } };
}

function PendingWorkNotice({ pending, run }: {
  pending: ReturnType<typeof usePendingItem>["pending"]; run: Run;
}) {
  const { kind, label, issue, intent, action, verify, forget } = pending;
  if (issue) return <p role="alert">{issue}</p>;
  if (!intent) return null;
  const id = "center-" + kind;
  return <section key={intent.operationId} className={styles.pending} id={id + "-status"} role="status" data-id={intent.id}>
    <strong>{label}{{ create: "新建", copy: "复制", import: "导入" }[action]}待核对 · {intent.id}</strong>
    {intent.source && <small>来源 {intent.source} · v{intent.version}</small>}
    <p>请先只读核对。{instructions[action]}</p>
    <div className={styles.inline}>
      <button type="button" id={id + "-recheck"} onClick={() => run(verify)}>只读核对并打开{label}</button>
      <button type="button" id={id + "-dismiss"} onClick={() => run(forget)}>放弃本条核对</button>
    </div>
  </section>;
}

export function useCenterCreation(props: CreationProps, context: Context, show: (id: string) => Promise<void>) {
  const { library, acceptCenterChart, acceptMatrix, acceptAsset, acceptRankings } = props;
  const { check, selectCreated } = context;
  const matrix = usePendingItem(context, "matrix", pendingMatrix,
    (prior, input: MatrixInput | undefined) => commitMatrix(library, prior, input, check, acceptMatrix), dismissMatrix);
  const chart = usePendingItem(context, "chart", pendingCenterChart,
    (prior, input: CenterChartInput | undefined) => copyCenterChart(library, prior, input, check, acceptCenterChart), dismissCenterChart);
  const chartCreate = usePendingItem(context, "chart-create", pendingChartCreate,
    (prior, input: ChartCreateInput | undefined) => commitChartCreate(library, prior, input, check, acceptCenterChart), dismissChartCreate);
  const asset = usePendingItem(context, "asset", pendingAsset,
    (prior, input: AssetInput | undefined) => commitAsset(library, prior, input, check, acceptAsset), dismissAsset);

  async function saveRanking(input: NewRanking | RankingCreateIntent) {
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

  async function fromEntry(action: Action, entry: Entry, title: string | undefined) {
    check();
    if (!library) {
      const id = action === "create" ? entry.id : crypto.randomUUID();
      await write({ ...entry, id, version: 0 }, title);
      await show(id);
      return { create: "已从示例模板新建，打开后可以继续编辑。", copy: "已另存为独立作品。", import: "已导入独立副本，未覆盖旧稿。" }[action];
    }
    const { body } = entry;
    if ("dataset" in body) return saveRanking({ action: `center-${action}`, entry, title });
    if (body.kind === "matrix") return matrix.save(matrixInput(action, entry, title), action);
    if (body.kind === "asset") return asset.save(newAsset(action, entry, title), action);
    if (action !== "copy") return chartCreate.save(chartInput(entry, title), action);
    if (isProtectedChartWorkText(body.document)) {
      throw new WorkConflict("受保护箱线图不能用普通复制；可导出只含图表的便携 JSON，完整私有来源请用整库备份。");
    }
    if (!title) throw new WorkConflict("请填写图表副本名称。");
    return chart.save({ item: { ...entry, body }, title }, action);
  }

  async function copy(target: WorkSummary, name: string) {
    const title = name.trim() || target.title + " 副本";
    if (library && target.kind === "matrix") {
      check();
      const result = await ordinaryCenterRequest(workClient.directory(target.id, "exact"));
      const current = ordinaryCenterItem(result.current);
      if (!current || current.id !== target.id || current.body.kind !== "matrix" || current.version !== target.version) {
        throw new WorkConflict("原矩阵已变化，请刷新后重新选择，或核对之前的副本。");
      }
      return fromEntry("copy", current, title);
    }
    return fromEntry("copy", await fetchVersion(target), title);
  }

  async function importFile(file: File) {
    checkPortableSize(file.size);
    const input = readPortableBytes(await file.arrayBuffer());
    return fromEntry("import", input, undefined);
  }

  return { copy, importFile, saveRanking, fromEntry, pending: [matrix.pending, chartCreate.pending, chart.pending, asset.pending] };
}

export function CreationControls({ actions, library, run, blocked, name, setName }: {
  actions: ReturnType<typeof useCenterCreation>; library: string; run: Run; blocked: boolean;
  name: string; setName: (value: string) => void;
}) {
  const [kind, setKind] = useState<Kind>("ranking");
  return <>
    {library && <RankingCreationNotice center blocked={blocked}
      verify={intent => run(() => actions.saveRanking(intent))} />}
    {library && actions.pending.map(item => <PendingWorkNotice key={item.kind} pending={item} run={run} />)}
    <div className={`${styles.inline} ${styles.centerInputs}`}>
      <select aria-label="新建类型" id="center-kind" value={kind} onChange={e => setKind(e.target.value as Kind)}>
        {Object.entries(kindNames).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
      <input id="center-title" aria-label="作品名称" maxLength={120} placeholder="新建、复制或重命名" value={name} onChange={e => setName(e.target.value)} />
      <button id="center-create" type="button" disabled={!name.trim()}
        onClick={() => run(() => actions.fromEntry("create", create(kind), name.trim()))}>从模板新建</button>
      <label className={styles.upload}>导入为副本<input className="sr-only" type="file" id="center-file" accept=".json" onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void run(() => actions.importFile(file));
      }} /></label>
    </div>
  </>;
}
