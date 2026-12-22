import { validId, type WorkSummary } from "../../../shared/work-library";
import { readTimelineSnapshotCodec } from "../../../shared/matrix-timeline-snapshot";
import { readStudioTimelineItem } from "./_matrix/studio-timeline-work";
import { joinedDirectory } from "../joined-item";
import { joinedHeaders } from "../work-session-headers";
import { WorkConflict } from "./work-client";

export class CenterTimelineRequired extends WorkConflict {
  constructor() { super("这是受保护时序快照。请明确选择「在 Studio 打开时序原值表」；普通矩阵入口不读取其私有资料。"); }
}
export function isCenterTimelineDenied(issue: unknown): boolean {
  return issue instanceof CenterTimelineRequired || issue instanceof Error && issue.message === "请求未完成：PRIVATE_TIMELINE_WORK_REQUIRED";
}
const transport = { library: () => joinedHeaders()["X-WildBench-Library"], list: joinedDirectory, read: readStudioTimelineItem };
type Selection = Pick<WorkSummary, "id" | "kind" | "version" | "trashed">;

export async function verifyCenterTimeline(library: string, target: Selection, stillSelected: () => boolean,
  api: typeof transport = transport): Promise<{ id: string; library: string; version: number; href: string }> {
  const {id,version}=target;
  const current=()=>api.library()===library&&stillSelected();
  const check=()=>{if(!validId(library)||!current())throw new WorkConflict("工作库或时序选择已变化。");};
  async function verifyDirectory(){
    const matches=(await api.list()).filter(row=>row.id===id);check();
    if(matches.length!==1||matches[0].kind!=="matrix"||matches[0].version!==version||matches[0].trashed!==false)
      throw new WorkConflict("原时序作品或版本已变化。");
  }
  check();
  if(!validId(id)||target.kind!=="matrix"||target.trashed!==false||!Number.isSafeInteger(version)||version<1)
    throw new WorkConflict("需要明确选择有效的时序工作版本。");
  await verifyDirectory();const item=await api.read(library,id,current);check();
  if(item.id!==id||item.body.id!==id||item.body.kind!=="matrix"||item.version!==version)
    throw new WorkConflict("无法核对所选时序版本。");
  readTimelineSnapshotCodec(item.body.document);
  await verifyDirectory();
  return {id,library,version,href:"/builder/studio?open="+encodeURIComponent(id)+"&protected=timeline"};
}
