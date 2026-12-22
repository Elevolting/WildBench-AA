import { protectedChartWorkKind } from "../../../shared/charts/chart-work-document";
import {decodeNativePairedChart,readProtectedNativePairedChart} from "../chart-library/protected-paired-chart-work";
import { readProtectedLinkedDocument } from "../../../shared/charts/protected-linked-document";
import { readProtectedLinkedChartItem } from "../chart-library/protected-linked-chart-work";
import { readProtectedIntervalDocument } from "../../../shared/charts/protected-interval-document";
import { validId, type WorkSummary } from "../../../shared/work-library";
import { readGalleryChartItem } from "../chart-library/protected-interval-chart-work";
import { joinedDirectory } from "../joined-item";
import { joinedHeaders } from "../work-session-headers";
import { WorkConflict } from "./work-client";

export class CenterGalleryIntervalRequired extends WorkConflict {
  constructor() {
    super("这是受保护区间图。请明确选择「在图表库打开受保护区间图」；普通路径不读取其私有数据。");
  }
}

export function isCenterGalleryIntervalDenied(issue: unknown): boolean {
  return issue instanceof CenterGalleryIntervalRequired ||
    issue instanceof Error && issue.message === "请求未完成：PRIVATE_INTERVAL_CHART_REQUIRED";
}

export class CenterGalleryLinkedRequired extends WorkConflict {
  constructor(){super("这是受保护原生档位连线。请明确选择「在图表库打开受保护档位连线」；普通路径不读取私有数据。");}
}
export function isCenterGalleryLinkedDenied(issue:unknown){
  return issue instanceof CenterGalleryLinkedRequired || issue instanceof Error && issue.message==="请求未完成：PRIVATE_LINKED_CHART_REQUIRED";
}

export class CenterGalleryPairedRequired extends WorkConflict {
 constructor(){super("这是受保护原生配对。请明确选择「在图表库打开受保护配对图」；普通路径不读取私有数据。");}
}
export function isCenterGalleryPairedDenied(issue:unknown){return issue instanceof CenterGalleryPairedRequired||issue instanceof Error&&issue.message==="请求未完成：PRIVATE_PAIRED_CHART_REQUIRED";}

const transport = {
  library: () => joinedHeaders()["X-WildBench-Library"],
  list: joinedDirectory,
  read: readGalleryChartItem,
};

type SelectedChart = Pick<WorkSummary, "id" | "kind" | "version" | "trashed">;

/** Only an explicit Work Center action may call this. Return the identity
 * handoff, never the private work body and never write a recent marker. */
async function verifyCenterGalleryPrivate(library: string, target: SelectedChart, stillSelected: () => boolean,
  mode:"interval"|"linked"|"paired",api: typeof transport): Promise<{ library: string; id: string; version: number; href: string }> {
  const { id, version } = target;
  const label=mode==="interval"?"受保护区间图":mode==="linked"?"受保护档位连线":"受保护配对图";
  const changed = "工作库或当前图表选择已变化，请刷新后重新选择"+label+"。";
  function current() { return api.library() === library && stillSelected(); }
  function check() {
    if (!validId(library) || !current()) throw new WorkConflict(changed);
  }
  async function checkDirectory() {
    const matching = (await api.list()).filter(row => row.id === id);
    check();
    if (matching.length !== 1 || matching[0].kind !== "chart" || matching[0].version !== version ||
        matching[0].trashed !== false) throw new WorkConflict(changed);
  }
  check();
  if (!validId(id) || target.kind !== "chart" || target.trashed !== false ||
      !Number.isSafeInteger(version) || version < 1) throw new WorkConflict(changed);
  await checkDirectory();
  const item = await api.read(library, id, current);
  check();
  if (item?.id !== id || item.body?.id !== id || item.body.kind !== "chart" || item.version !== version) {
    throw new WorkConflict(changed);
  }
  if (protectedChartWorkKind(item.body.document) !== (mode==="interval"?"protected-interval":mode==="linked"?"protected-linked":"protected-paired")) {
    throw new WorkConflict("所选图表不是"+label+"；普通图表请用「打开」。");
  }
  try {
    if(mode==="paired")decodeNativePairedChart(item,library,id);
    else{
      const document = mode==="interval"?readProtectedIntervalDocument(item.body.document):readProtectedLinkedDocument(item.body.document);
      if (document.privateOrigin.source.library !== library || ("nativeSource" in document.privateOrigin && document.privateOrigin.nativeSource.library!==library)) {
        throw new WorkConflict(label+"的来源工作库不一致，请先核实恢复映射。");
      }
    }
  } catch (error) {
    if (error instanceof WorkConflict) throw error;
    throw new WorkConflict("这份"+label+"未通过完整格式核对，未打开。");
  }
  await checkDirectory();
  return { library, id, version, href: "/builder/charts?open=" + encodeURIComponent(id) + "&protected="+mode };
}

export function verifyCenterGalleryInterval(library:string,target:SelectedChart,stillSelected:()=>boolean,api:typeof transport=transport){
  return verifyCenterGalleryPrivate(library,target,stillSelected,"interval",api);
}
export function verifyCenterGalleryLinked(library:string,target:SelectedChart,stillSelected:()=>boolean,api:typeof transport={...transport,read:readProtectedLinkedChartItem}){
  return verifyCenterGalleryPrivate(library,target,stillSelected,"linked",api);
}

export function verifyCenterGalleryPaired(library:string,target:SelectedChart,stillSelected:()=>boolean,api:typeof transport={...transport,read:readProtectedNativePairedChart}){return verifyCenterGalleryPrivate(library,target,stillSelected,"paired",api);}
