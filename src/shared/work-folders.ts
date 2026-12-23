import { validId } from "./work-library";

export const workFoldersRoute = "/work-folders";
export const folderIndexLimit=4096;
export type FolderCatalogHead = { id:string; kind:FolderWorkKind; version:number; trashed:boolean };
export function readFolderDirectory(value:unknown,library:string) {
  if(!validId(library)||!exact(value,["library","schema","folders"])||value.library!==library||
      typeof value.schema!=="number"||!Number.isSafeInteger(value.schema)||value.schema<5||value.schema>13||
      !Array.isArray(value.folders)||value.folders.length>256||(value.schema<11&&value.folders.length)) invalidFolder();
  const seen=new Set<string>(),names=new Set<string>();
  const folders=value.folders.map((row:unknown):FolderRecord=>{
    if(!exact(row,["id","name"])||!validId(row.id)||typeof row.name!=="string"||folderName(row.name)!==row.name||
      seen.has(row.id)||names.has(row.name))invalidFolder();
    seen.add(row.id);names.add(row.name);return {id:row.id,name:row.name};
  });
  return {schema:value.schema,folders};
}
export function readPlacementRow(row:unknown):FolderPlacement {
  if(!exact(row,["id","kind","baseVersion","folderId","assignmentVersion"])||!validId(row.id)||!folderKind(row.kind)||
    typeof row.baseVersion!=="number"||!Number.isSafeInteger(row.baseVersion)||row.baseVersion<1||
    typeof row.assignmentVersion!=="number"||!Number.isSafeInteger(row.assignmentVersion)||row.assignmentVersion<0||
    !(row.folderId===null||validId(row.folderId)&&row.assignmentVersion>0))invalidFolder();
  return {id:row.id,kind:row.kind,baseVersion:row.baseVersion,folderId:row.folderId,assignmentVersion:row.assignmentVersion};
}
// Reject a partial, stale or differently scoped response as a whole. Missing
// members never mean "unfiled"; only an explicit folderId:null means that.
export function readFolderIndex(index:unknown,catalog:readonly FolderCatalogHead[],library:string) {
  if(!exact(index,["library","protocol","complete","schema","folders","placements"])||index.library!==library||
    index.protocol!=="wildbench-folder-placements-v1"||index.complete!==true||
    !Array.isArray(index.placements)||index.placements.length>folderIndexLimit)invalidFolder();
  const {schema,folders}=readFolderDirectory({library:index.library,schema:index.schema,folders:index.folders},library);
  const ids=new Set<string>(),active=new Map<string,FolderCatalogHead>(),known=new Set(folders.map(f=>f.id));
  for(const item of catalog) {
    if(!validId(item.id)||!folderKind(item.kind)||typeof item.trashed!=="boolean"||
      !Number.isSafeInteger(item.version)||item.version<1||ids.has(item.id))invalidFolder();
    ids.add(item.id);if(!item.trashed)active.set(item.id,item);
  }
  if(index.placements.length!==active.size)invalidFolder();
  const placements=new Map<string,FolderPlacement>();
  for(const entry of index.placements){
    const row=readPlacementRow(entry),head=active.get(row.id);
    if(!head||head.kind!==row.kind||head.version!==row.baseVersion||placements.has(row.id)||
      row.folderId!==null&&!known.has(row.folderId)||schema<11&&row.assignmentVersion!==0)invalidFolder();
    placements.set(row.id,row);
  }
  return {schema,folders,placements};
}

export type FolderWorkKind = "ranking" | "matrix" | "chart" | "asset";
export type FolderCreate = { folderId: string; name: string; expectedSchema: number; confirmUpgrade: boolean };
export type FolderMove = { id: string; kind: FolderWorkKind; baseVersion: number; expectedAssignmentVersion: number; folderId: string | null };
export type FolderPlacement = { id: string; kind: FolderWorkKind; baseVersion: number; assignmentVersion: number; folderId: string | null };
export type FolderRecord = { id: string; name: string };

const exact = (v: unknown, keys: string[]): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === keys.length &&
  keys.every(k=>Object.hasOwn(v,k));
export function invalidFolder(code: "INVALID" | "VERSION_CONFLICT" | "OPERATION_CONFLICT" = "INVALID"): never {
  throw Object.assign(new Error(code), { code });
}
export function folderName(v: unknown): string {
  if (typeof v !== "string" || v.length > 256 || /[\u0000-\u001f\u007f-\u009f/\\]/u.test(v) ||
      Array.from(v).some(c => { const x=c.codePointAt(0)!; return x>=0xd800 && x<=0xdfff; })) invalidFolder();
  const n=v.trim().normalize("NFC");
  if (!n || n==="." || n===".." || Array.from(n).length>60) invalidFolder();
  return n;
}
export function folderKind(v:unknown): v is FolderWorkKind {
  return v==="ranking" || v==="matrix" || v==="chart" || v==="asset";
}
export function readFolderCreate(v:unknown):FolderCreate {
  if (!exact(v,["folderId","name","expectedSchema","confirmUpgrade"]) || !validId(v.folderId) ||
      !Number.isSafeInteger(v.expectedSchema) || Number(v.expectedSchema)<5 || Number(v.expectedSchema)>13 ||
      typeof v.confirmUpgrade!=="boolean") invalidFolder();
  return {folderId:v.folderId,name:folderName(v.name),expectedSchema:Number(v.expectedSchema),confirmUpgrade:v.confirmUpgrade};
}
export function readFolderMove(v:unknown):FolderMove {
  if (!exact(v,["id","kind","baseVersion","expectedAssignmentVersion","folderId"]) || !validId(v.id) ||
      !folderKind(v.kind) || !Number.isSafeInteger(v.baseVersion) || Number(v.baseVersion)<1 ||
      !Number.isSafeInteger(v.expectedAssignmentVersion) || Number(v.expectedAssignmentVersion)<0 ||
      (v.folderId!==null && !validId(v.folderId))) invalidFolder();
  return {id:v.id,kind:v.kind,baseVersion:Number(v.baseVersion),expectedAssignmentVersion:Number(v.expectedAssignmentVersion),folderId:v.folderId};
}
