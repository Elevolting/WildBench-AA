import {validId} from "../../shared/work-library";
import {folderIndexLimit,folderKind,folderName,invalidFolder,readFolderCreate,readFolderMove,type FolderPlacement,type FolderRecord,type FolderWorkKind} from "../../shared/work-folders";
import type {DatabaseSync} from "./store";
import {publicationSchema} from "./publications";
import {evaluationSchema} from "./evaluation-ledger";
import {reviewSchema} from "./reviews";

export const folderSchema = [
  `CREATE TABLE work_folders (
    id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE CHECK(length(name) BETWEEN 1 AND 60)
  ) STRICT`,
  `CREATE TABLE work_folder_members (
    id TEXT PRIMARY KEY, firstVersion INTEGER NOT NULL DEFAULT 1 CHECK(firstVersion=1),
    folderId TEXT REFERENCES work_folders(id) ON DELETE RESTRICT,
    assignmentVersion INTEGER NOT NULL CHECK(assignmentVersion BETWEEN 1 AND 9007199254740991),
    FOREIGN KEY(id,firstVersion) REFERENCES revisions(id,version) ON DELETE CASCADE
  ) STRICT`,
];
const cap=256;
function format(db:DatabaseSync):number {
  const n=db.prepare("PRAGMA user_version").get()?.user_version;
  if(typeof n!=="number" || !Number.isSafeInteger(n) || n<5 || n>13) invalidFolder();
  return n;
}
function decode(r:Record<string,unknown>):FolderRecord {
  if(!validId(r.id) || typeof r.name!=="string" || folderName(r.name)!==r.name) invalidFolder();
  return {id:r.id,name:r.name};
}
export function listFolders(db:DatabaseSync) {
  const schema=format(db);
  if(schema<11) return {schema,folders:[] as FolderRecord[]};
  const rows=db.prepare("SELECT id,name FROM work_folders ORDER BY name,id LIMIT 257").all();
  if(rows.length>cap) invalidFolder();
  return {schema,folders:rows.map(decode)};
}
// Every visible active work has an explicit row, even before folders have been
// enabled. Over the cap we return no index, never a truncated list or count.
export function allPlacements(db:DatabaseSync, beginVisibility:()=>(id:string,kind:FolderWorkKind)=>boolean) {
  db.exec("BEGIN");
  try {
    const {schema,folders}=listFolders(db);
    const visible=beginVisibility(); // pins the same read snapshot as the membership scan
    const cols=schema>=11 ? "m.folderId,m.assignmentVersion,f.id AS known" : "NULL AS folderId,NULL AS assignmentVersion,NULL AS known";
    const joins=schema>=11 ? " LEFT JOIN work_folder_members m ON m.id=c.id LEFT JOIN work_folders f ON f.id=m.folderId" : "";
    const placements:FolderPlacement[]=[];
    for(const r of db.prepare("SELECT c.id,c.kind,c.version,"+cols+" FROM work_catalog c"+joins+
      " WHERE c.trashed=0 ORDER BY c.id COLLATE BINARY").iterate()){
      if(!validId(r.id)||!folderKind(r.kind)||typeof r.version!=="number"||!Number.isSafeInteger(r.version)||r.version<1) invalidFolder();
      if(!visible(r.id,r.kind))continue;
      if(placements.length>=folderIndexLimit)throw Object.assign(new RangeError("FOLDER_INDEX_LIMIT"),{code:"FOLDER_INDEX_LIMIT"});
      const n=r.assignmentVersion;
      if(!(n===null || typeof n==="number" && Number.isSafeInteger(n) && n>=1) ||
        !(r.folderId===null || validId(r.folderId) && r.folderId===r.known && n!==null)) invalidFolder();
      placements.push({id:r.id,kind:r.kind,baseVersion:r.version,assignmentVersion:n??0,folderId:r.folderId});
    }
    db.exec("COMMIT");
    return {protocol:"wildbench-folder-placements-v1" as const,schema,complete:true as const,folders,placements};
  }catch(e){if(db.isTransaction)db.exec("ROLLBACK");throw e;}
}

export function verifyFolders(db:DatabaseSync) {
  listFolders(db);
  for(const r of db.prepare(`SELECT m.id,m.assignmentVersion,m.folderId,c.kind
    FROM work_folder_members m LEFT JOIN work_catalog c ON c.id=m.id`).iterate()){
    if(!validId(r.id)||!folderKind(r.kind)||!(r.folderId===null||validId(r.folderId))||
      typeof r.assignmentVersion!=="number"||!Number.isSafeInteger(r.assignmentVersion)||r.assignmentVersion<1) invalidFolder();
  }
}
function atomic<T>(db:DatabaseSync, fn:()=>T):T {
  db.exec("BEGIN IMMEDIATE");
  try {const out=fn();db.exec("COMMIT");return out;}
  catch(e){if(db.isTransaction)db.exec("ROLLBACK");throw e;}
}
// Caller is the joined WorkStore. verifyDeep is its actual verify(db,true).
export function createFolder(db:DatabaseSync,input:unknown,verifyDeep:()=>void):FolderRecord {
  const c=readFolderCreate(input);
  return atomic(db,()=>{
    const old=format(db);
    if(old!==c.expectedSchema)invalidFolder("VERSION_CONFLICT");
    if(old<11){
      if(!c.confirmUpgrade)invalidFolder();
      verifyDeep();
      if(old<6) for(const sql of publicationSchema) db.exec(sql);
      if(old<9) for(const sql of evaluationSchema) db.exec(sql);
      if(old<10) for(const sql of reviewSchema) db.exec(sql);
      for(const sql of folderSchema)db.exec(sql);
      db.exec("PRAGMA user_version=11");
    }
    const {folders}=listFolders(db);
    const same=folders.find(f=>f.id===c.folderId);
    if(same){if(same.name!==c.name)invalidFolder("OPERATION_CONFLICT");return same;}
    if(folders.length>=cap || folders.some(f=>f.name===c.name))invalidFolder("OPERATION_CONFLICT");
    db.prepare("INSERT INTO work_folders(id,name) VALUES(?,?)").run(c.folderId,c.name);
    if(old<11)verifyDeep();
    return {id:c.folderId,name:c.name};
  });
}
// Access callback must check current joined library and protected-summary policy;
// no unfiltered listing of work IDs, titles or bodies is provided by this module.
export type VisibleHead=(id:string,kind:FolderWorkKind)=>number|undefined;
export function folderPlacement(db:DatabaseSync,id:string,kind:FolderWorkKind,visible:VisibleHead):FolderPlacement|null {
  if(db.isTransaction)return placementInTransaction(db,id,kind,visible);
  db.exec("BEGIN");
  try {const found=placementInTransaction(db,id,kind,visible);db.exec("COMMIT");return found;}
  catch(e){if(db.isTransaction)db.exec("ROLLBACK");throw e;}
}
function placementInTransaction(db:DatabaseSync,id:string,kind:FolderWorkKind,visible:VisibleHead):FolderPlacement|null {
  if(!validId(id)||!folderKind(kind))invalidFolder();
  const version=visible(id,kind);
  if(version===undefined)return null;
  if(!Number.isSafeInteger(version)||version<1)invalidFolder();
  const head=db.prepare("SELECT version FROM work_catalog WHERE id=? AND kind=? AND trashed=0").get(id,kind);
  if(!head || head.version!==version)return null; // stale visibility state or recycled target
  const m=format(db)>=11?db.prepare("SELECT folderId,assignmentVersion FROM work_folder_members WHERE id=?").get(id):undefined;
  if(!m)return {id,kind,baseVersion:version,assignmentVersion:0,folderId:null};
  if(m.folderId!==null&&!validId(m.folderId)||typeof m.assignmentVersion!=="number"||!Number.isSafeInteger(m.assignmentVersion)||m.assignmentVersion<1)invalidFolder();
  return {id,kind,baseVersion:version,assignmentVersion:m.assignmentVersion,folderId:m.folderId};
}
export function moveFolderWork(db:DatabaseSync,input:unknown,visible:VisibleHead):FolderPlacement|null {
  const m=readFolderMove(input);
  return atomic(db,()=>{
    const before=folderPlacement(db,m.id,m.kind,visible);
    if(!before)return null;
    if(before.baseVersion!==m.baseVersion || before.assignmentVersion!==m.expectedAssignmentVersion)invalidFolder("VERSION_CONFLICT");
    if(before.folderId===m.folderId)return before;
    if(format(db)<11 || m.folderId!==null&&!db.prepare("SELECT 1 FROM work_folders WHERE id=?").get(m.folderId))invalidFolder();
    const next=before.assignmentVersion+1;
    if(!Number.isSafeInteger(next))invalidFolder();
    db.prepare(`INSERT INTO work_folder_members(id,folderId,assignmentVersion) VALUES(?,NULLIF(?,''),?)
      ON CONFLICT(id) DO UPDATE SET folderId=excluded.folderId,assignmentVersion=excluded.assignmentVersion`)
      .run(m.id,m.folderId??"",next);
    return {id:m.id,kind:m.kind,baseVersion:m.baseVersion,folderId:m.folderId,assignmentVersion:next};
  });
}
