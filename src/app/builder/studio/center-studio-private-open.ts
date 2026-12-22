import type {Item} from "../../../shared/work-items";
import {validId,type WorkSummary} from "../../../shared/work-library";
import {joinedHeaders} from "../work-session-headers";
import {joinedDirectory} from "../joined-item";
import {WorkConflict} from "./work-client";
import {readStudioLinkedItem} from "./_matrix/studio-linked-work";
import {readStudioPersonalityItem} from "./_matrix/studio-personality-matrix-work";
import {readStudioBenchmarkEditionItem} from "./_matrix/studio-benchmark-edition-work";
import {readStudioRawMetricItem} from "./_matrix/studio-raw-metric-work";
import {readStudioQuarterItem} from "./_matrix/studio-quarter-work";
import {readStudioPairedItem} from "./_matrix/studio-paired-work";
import {readStudioCalibrationItem} from "./_matrix/studio-calibration-work";

export type PrivateMatrixOpenMode="linked"|"calibration"|"paired"|"quarter"|"raw-metric"|"benchmark-editions"|"personality";
type Selection=Pick<WorkSummary,"id"|"kind"|"version"|"trashed">;
type PrivateReader=(library:string,id:string,current?:()=>boolean)=>Promise<Item>;

/** The dedicated reader validates the private codec and source scope. This
 * shared handoff validates active version and returns only a navigable ID. */
export async function verifyCenterProtectedMatrix(library:string,target:Selection,stillSelected:()=>boolean,
  mode:PrivateMatrixOpenMode,read:PrivateReader,
  api={library:()=>joinedHeaders()["X-WildBench-Library"],list:joinedDirectory}){
  const {id,version}=target;
  const current=()=>api.library()===library&&stillSelected();
  function check(){if(!validId(library)||!current())throw new WorkConflict("工作库或所选受保护原值作品已变化。");}
  async function active(){
    const matches=(await api.list()).filter(row=>row.id===id);check();
    if(matches.length!==1||matches[0].kind!=="matrix"||matches[0].version!==version||matches[0].trashed!==false)
      throw new WorkConflict("原值作品版本已变化，请重新选择。");
  }
  check();
  if(!validId(id)||target.kind!=="matrix"||target.trashed!==false||!Number.isSafeInteger(version)||version<1)
    throw new WorkConflict("请选择有效的受保护原值作品。");
  await active();const item=await read(library,id,current);check();
  if(item.id!==id||item.body.id!==id||item.body.kind!=="matrix"||item.version!==version)
    throw new WorkConflict("当前受保护原值版本未能核实。");
  await active();
  return {library,id,version,href:"/builder/studio?open="+encodeURIComponent(id)+"&protected="+mode};
}

export function verifyCenterLinked(library:string,target:Selection,stillSelected:()=>boolean){
  return verifyCenterProtectedMatrix(library,target,stillSelected,"linked",readStudioLinkedItem);
}

export function verifyCenterCalibration(library:string,target:Selection,stillSelected:()=>boolean){
  return verifyCenterProtectedMatrix(library,target,stillSelected,"calibration",readStudioCalibrationItem);
}

export function verifyCenterPaired(library:string,target:Selection,stillSelected:()=>boolean){
  return verifyCenterProtectedMatrix(library,target,stillSelected,"paired",readStudioPairedItem);
}

export function verifyCenterQuarter(library:string,target:Selection,stillSelected:()=>boolean){
  return verifyCenterProtectedMatrix(library,target,stillSelected,"quarter",readStudioQuarterItem);
}

export function verifyCenterRawMetric(library:string,target:Selection,stillSelected:()=>boolean){
  return verifyCenterProtectedMatrix(library,target,stillSelected,"raw-metric",readStudioRawMetricItem);
}

export function verifyCenterBenchmarkEdition(library:string,target:Selection,stillSelected:()=>boolean){
 return verifyCenterProtectedMatrix(library,target,stillSelected,"benchmark-editions",readStudioBenchmarkEditionItem);
}

export function verifyCenterPersonality(library:string,target:Selection,stillSelected:()=>boolean){return verifyCenterProtectedMatrix(library,target,stillSelected,"personality",readStudioPersonalityItem);}
