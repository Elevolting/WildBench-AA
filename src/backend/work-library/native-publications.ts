import { fail, invalid } from "./errors";
import {combinationConsentSchema} from "./combination-publication-record";
import {validId} from "../../shared/work-library";
import {nativeVisibleBody} from "../../shared/charts/native-visible-publication";
import {publicationSchema} from "./publications";
import {evaluationSchema} from "./evaluation-ledger";
import {reviewSchema} from "./reviews";
import {folderSchema} from "./folders";
import {checkedNativeRecord,nativeDate,nativeDigest,nativeHash,sourceVersion,visibleNativeDocumentProjection,nativeKind,ordinaryChartSource} from "./native-visible-row";
import { writeTransaction, readSnapshot, type DatabaseSync } from "./database";
import type { Snapshot } from "./revisions";

type Unpack=(row:Record<string,unknown>)=>Snapshot;
export function localPublicationFormat(db:DatabaseSync):number{
  const v=db.prepare("PRAGMA user_version").get()?.user_version;
  if(typeof v!=="number"||!Number.isSafeInteger(v)||v<5||v>13)invalid();return v;
}
function activeChart(db:DatabaseSync,id:string,unpack:Unpack) {
  if(!validId(id))invalid();
  const row=db.prepare(`SELECT r.id,r.version,r.body FROM work_catalog c JOIN revisions r ON r.id=c.id AND r.version=c.version
    WHERE c.id=? AND c.kind='chart' AND c.trashed=0 AND c.version=(SELECT MAX(version) FROM revisions WHERE id=c.id)`).get(id);
  if(!row)return null;const source=unpack(row);
  const doc=ordinaryChartSource(source);if(!doc)return null;
  return { version: source.version, doc };
}
function publishableChart(db:DatabaseSync,id:string,unpack:Unpack) {
  const chart = activeChart(db,id,unpack);
  return chart && nativeKind(chart.doc.spec.kind) ? chart : null;
}
function history(db:DatabaseSync,id:string,version:number,unpack:Unpack){
  const row=db.prepare("SELECT id,version,body FROM revisions WHERE id=? AND version=?").get(id,version);
  return row?unpack(row):invalid();
}
// The record and its edition always belong to this protocol, never a legacy
// matrix/ranking in the same library. The carrying work may later change to
// another ordinary chart; this must not erase its already-sealed editions.
const ownBody="json_extract(body,'$.schema')=4 AND json_extract(body,'$.kind')='chart'";
function readRecord(db:DatabaseSync,id:string,version:number,unpack:Unpack) {
  const row=db.prepare("SELECT id,version,digest,publishedAt,body FROM work_publications WHERE id=? AND version=? AND "+ownBody).get(id,version);
  if(!row)return null;
  const r=checkedNativeRecord(row,history(db,id,version,unpack));
  const edition=db.prepare("SELECT count(*) AS seq FROM work_publications WHERE id=? AND version<=? AND "+ownBody).get(id,version)?.seq;
  if(!sourceVersion(edition))invalid();return {...r,edition};
}
export function nativeIndex(db:DatabaseSync,id:string,unpack:Unpack) {
  return readSnapshot(db, () => {
    const schema=localPublicationFormat(db);
    if(!activeChart(db,id,unpack))return null;
    const rows=schema<12?[]:db.prepare("SELECT version,digest,publishedAt FROM work_publications WHERE id=? AND "+ownBody+" ORDER BY version").all(id);
    const publications=rows.map(({version,digest,publishedAt},i)=>{
      if(!sourceVersion(version)||!nativeHash(digest)||!nativeDate(publishedAt))invalid();
      return {version,digest,publishedAt,edition:i+1};
    }).reverse();
    return {schema,id,publications};
  });
}
export function nativePreview(db:DatabaseSync,id:string,version:number,unpack:Unpack) {
  if(!sourceVersion(version))invalid();
  return readSnapshot(db, () => {
    const schema=localPublicationFormat(db),source=publishableChart(db,id,unpack);if(!source)return null;
    if(source.version!==version)fail("VERSION_CONFLICT");
    const snapshot=visibleNativeDocumentProjection(source.doc);return {schema,id,version,digest:nativeDigest(nativeVisibleBody(snapshot)),snapshot};
  });
}
export function nativeRead(db:DatabaseSync,id:string,version:number,unpack:Unpack) {
  if(!sourceVersion(version))invalid();
  return readSnapshot(db, () => {
    const schema=localPublicationFormat(db);if(!activeChart(db,id,unpack)||schema<12)return null;
    const record=readRecord(db,id,version,unpack);return record?{schema,...record}:null;
  });
}
type Write={baseVersion:number;expectedSchema:number;expectedDigest:string;confirmLocal:true;confirmUpgrade:boolean};
function writeRequest(raw:unknown):Write{
  if(!raw||typeof raw!=="object"||Array.isArray(raw))return invalid();
  const r=raw as Record<string,unknown>,keys=["baseVersion","expectedSchema","expectedDigest","confirmLocal","confirmUpgrade"];
  if(Object.keys(r).length!==keys.length || keys.some(k=>!Object.hasOwn(r,k))||!sourceVersion(r.baseVersion)||
    !sourceVersion(r.expectedSchema)||r.expectedSchema<5||r.expectedSchema>13||!nativeHash(r.expectedDigest)||
    r.confirmLocal!==true||typeof r.confirmUpgrade!=="boolean"||(r.expectedSchema<12&&!r.confirmUpgrade))return invalid();
  return {baseVersion:r.baseVersion,expectedSchema:r.expectedSchema,expectedDigest:r.expectedDigest,confirmLocal:true,confirmUpgrade:r.confirmUpgrade};
}
export function upgradePublicationFormat(db:DatabaseSync,prior:number,target:12|13){
  if(!db.isTransaction||prior!==localPublicationFormat(db)||prior>=target)invalid();
  if(prior<6)for(const sql of publicationSchema)db.exec(sql);
  // 7/8 introduced projection formats only (no extra SQL objects).
  if(prior<9)for(const sql of evaluationSchema)db.exec(sql);
  if(prior<10)for(const sql of reviewSchema)db.exec(sql);
  if(prior<11)for(const sql of folderSchema)db.exec(sql);
  if(target===13)for(const sql of combinationConsentSchema)db.exec(sql);
  db.exec("PRAGMA user_version="+target);
}
export function saveNative(db:DatabaseSync,id:string,raw:unknown,unpack:Unpack,verifyDeep:()=>void) {
  const req=writeRequest(raw);
  if (db.isTransaction) invalid();
  return writeTransaction(db, () => {
    const before=localPublicationFormat(db),source=publishableChart(db,id,unpack);if(!source)return null;
    if(source.version!==req.baseVersion)fail("VERSION_CONFLICT");
    const old=before>=12?readRecord(db,id,req.baseVersion,unpack):null;
    if(old) {
      if(old.digest!==req.expectedDigest)fail("VERSION_CONFLICT");
      return {schema:before,...old};
    }
    if(before!==req.expectedSchema)fail("VERSION_CONFLICT");
    const snapshot=visibleNativeDocumentProjection(source.doc);
    const body=nativeVisibleBody(snapshot),digest=nativeDigest(body);
    if(digest!==req.expectedDigest)fail("VERSION_CONFLICT");
    if(before<12){if(!req.confirmUpgrade)invalid();verifyDeep();upgradePublicationFormat(db,before,12);}
    db.prepare("INSERT INTO work_publications(id,version,digest,publishedAt,body) VALUES(?,?,?,?,?)")
      .run(id,req.baseVersion,digest,new Date().toISOString(),body);
    const record=readRecord(db,id,req.baseVersion,unpack)??invalid();
    if(before<12)verifyDeep();
    return {schema:Math.max(before,12),...record};
  });
}
