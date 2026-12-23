import { useState } from "react";
import type { FolderRecord, FolderPlacement } from "../../../shared/work-folders";
import type { WorkSummary } from "../../../shared/work-library";
import styles from "./work-hub.module.css";

export type FolderFilter = "all" | "unassigned" | `folder:${string}`;
export type FolderIndex = {schema:number;folders:FolderRecord[];placements:Map<string,FolderPlacement>};
export function WorkFoldersPanel({index,filter,choose,target,disabled,pending,create,move,verify,abandon,reason}:{
  index?:FolderIndex;filter:FolderFilter;choose:(v:FolderFilter)=>void;target?:WorkSummary;
  disabled:boolean;pending?:{kind:"create";request:{name:string}}|{kind:"move";request:{id:string}}|{kind:"damaged"};create:(name:string)=>void;move:(folderId:string|null)=>void;verify:()=>void;abandon:()=>void;reason:string;
}){
  const [newName,setNewName]=useState("");
  const [destinationState,setDestination]=useState<{key:string;value:string}>();
  const placement=target&&index?.placements.get(target.id);
  const validPlacement=placement&&target&&placement.kind===target.kind&&placement.baseVersion===target.version;
  const validTarget=Boolean(target&&!target.trashed&&validPlacement);
  const destinationKey=validTarget&&target&&placement?JSON.stringify([target.id,target.kind,target.version,placement.assignmentVersion]):"";
  const destination=destinationState?.key===destinationKey?destinationState?.value??"":"";
  const folderName=validTarget&&placement?.folderId?index?.folders.find(f=>f.id===placement.folderId)?.name:"未归档";
  return <section className={styles.folders} aria-label="作品文件夹">
    <div className={styles.inline}>
      <label>文件夹<select id="center-folder-filter" value={filter} disabled={disabled||!index}
        onChange={e=>choose(e.currentTarget.value as FolderFilter)}>
        <option value="all">全部作品</option><option value="unassigned">未归档</option>
        {index?.folders.map(f=><option key={f.id} value={"folder:"+f.id}>{f.name}</option>)}
      </select></label>
      <button type="button" id="center-folder-verify" disabled={disabled} onClick={verify}>只读核对目录</button>
    </div>
    {reason&&<p role="status">{reason}</p>}
    {!index&&<p>目录尚未完成核对；未确认时不会把作品视为未归档。</p>}
    {index&&<><div className={styles.inline}>
      <label>新目录名称<input aria-label="新目录名称" maxLength={60} value={newName} disabled={disabled||!!pending} onChange={e=>setNewName(e.target.value)}/></label>
      <button type="button" id="center-folder-create" disabled={disabled||!!pending||!newName.trim()} onClick={()=>create(newName)}>新建文件夹</button>
    </div>{index.schema<11&&<p>第一次新建文件夹需明确升级工作库格式至11。旧版软件可能不能打开新格式；请先保留整库备份，取消不会升级。</p>}
    {pending&&<div><p role="status">{pending.kind==="damaged"?"待核记录损坏，请先只读核对目录":pending.kind==="create"?"待核目录「"+pending.request.name+"」":"待核作品归属 · "+pending.request.id.slice(-8)}；不会自动重复提交。</p>
      <button type="button" id="center-folder-abandon" disabled={disabled} onClick={abandon}>仅放弃本地核对记录</button></div>}
    {validTarget&&target&&placement&&<div className={styles.inline}>
      <p>所选「{target.title}」 · v{target.version} · {target.id.slice(-8)} · 当前文件夹：{folderName}</p>
      <label>移动到<select aria-label="移动到文件夹" value={destination} disabled={disabled||!!pending} onChange={e=>setDestination({key:destinationKey,value:e.target.value})}>
        <option value="">请选择目标</option><option value="unassigned">未归档</option>
        {index.folders.map(f=><option key={f.id} value={"folder:"+f.id}>{f.name}</option>)}
      </select></label>
      <button type="button" id="center-folder-move" disabled={disabled||!!pending||!destination||
        (destination==="unassigned"?placement.folderId===null:destination==="folder:"+placement.folderId)}
        onClick={()=>move(destination==="unassigned"?null:destination.slice(7))}>移动所选作品</button>
    </div>}</>}
  </section>;
}
