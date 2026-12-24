import { fail, invalid } from "./errors";
import {validId} from "../../shared/work-library";
import {readCombinationPublishRequest} from "../../shared/combination-publication-route";
import {rankingProtocol,matrixProtocol,type EditionProtocol} from "./combination-publication-protocol";
import {checkedEditionRecord} from "./combination-publication-record";
import {localPublicationFormat,upgradePublicationFormat} from "./native-publications";
import {sourceVersion,nativeDigest,nativeHash,nativeDate} from "./native-visible-row";
import { writeTransaction, readSnapshot, type DatabaseSync } from "./database";
import type { Snapshot } from "./revisions";

type Unpack=(row:Record<string,unknown>)=>Snapshot;
function active(db:DatabaseSync,id:string,kind:"ranking"|"matrix"){
  if(!validId(id))return invalid();
  const head="SELECT r.id,r.version,r.body FROM work_catalog c JOIN revisions r ON r.id=c.id AND r.version=c.version "+
    "WHERE c.id=? AND c.kind=? AND c.trashed=0 AND c.version=(SELECT MAX(version) FROM revisions WHERE id=c.id)";
  if(kind==="ranking")return db.prepare(head).get(id,kind);
  // Read only ordinary matrix heads. A version in the private document namespace
  // (including fixed-side v5 and gain-work v6) is never a public body version.
  // Image-packed revisions carry the outer item JSON in array slot 2.
  return db.prepare("WITH h AS ("+head+"), entries AS (SELECT *,CASE json_type(body) WHEN 'array' THEN body->>'$[2]' ELSE body END AS item FROM h), "+
    "docs AS (SELECT id,version,body,CASE WHEN json_valid(item->>'$.document') THEN item->>'$.document' ELSE '{}' END AS d FROM entries WHERE item->>'$.kind'='matrix') "+
    "SELECT id,version,body FROM docs WHERE json_type(d,'$.version')='integer' AND d->>'$.version' IN (1,2) "+
    "AND (json_type(d,'$.type') IS NULL OR d->>'$.type'='wildbench-matrix') AND json_type(d,'$.fixedSideOrigin') IS NULL "+
    "AND json_type(d,'$.gainOrigin') IS NULL AND json_type(d,'$.privateOrigin') IS NULL AND json_type(d,'$.boxTransfer') IS NULL AND json_type(d,'$.intervalTransfer') IS NULL").get(id,kind);
}
function editionStore<T>(protocol:EditionProtocol<T>){
  const {where,kind}=protocol;
  function record(db:DatabaseSync,id:string,version:number,unpack:Unpack){
    const row=db.prepare("SELECT * FROM work_publications WHERE id=? AND version=? AND "+where).get(id,version);
    if(!row)return null;
    const source=db.prepare("SELECT id,version,body FROM revisions WHERE id=? AND version=?").get(id,version)??invalid();
    const result=checkedEditionRecord(db,row,unpack(source),protocol);
    const edition=db.prepare("SELECT COUNT(*) AS n FROM work_publications WHERE id=? AND version<=? AND "+where).get(id,version)?.n;
    if(!sourceVersion(edition))return invalid();
    return {...result,edition};
  }
  function index(db:DatabaseSync,id:string){
    return readSnapshot(db, () => {
      const schema=localPublicationFormat(db);if(!active(db,id,kind))return null;
      const rows=schema<13?[]:db.prepare("SELECT version,digest,publishedAt FROM work_publications WHERE id=? AND "+where+" ORDER BY version").all(id);
      const publications=rows.map(({version,digest,publishedAt},i)=>{
        if(!sourceVersion(version)||!nativeHash(digest)||!nativeDate(publishedAt))return invalid();
        return {version,digest,publishedAt,edition:i+1};
      }).reverse();return {schema,id,publications};
    });
  }
  function preview(db:DatabaseSync,id:string,version:number,includePublicSources:boolean,unpack:Unpack){
    if(!sourceVersion(version)||typeof includePublicSources!=="boolean")return invalid();
    return readSnapshot(db, () => {
      const schema=localPublicationFormat(db),row=active(db,id,kind);if(!row)return null;
      const source=unpack(row);if(source.version!==version)return fail("VERSION_CONFLICT");
      const snapshot=protocol.project(source,includePublicSources);
      return {schema,id,version,digest:nativeDigest(protocol.canonical(snapshot)),includePublicSources,snapshot};
    });
  }
  function read(db:DatabaseSync,id:string,version:number,unpack:Unpack){
    if(!sourceVersion(version))return invalid();
    return readSnapshot(db, () => {
      const schema=localPublicationFormat(db);if(schema<13||!active(db,id,kind))return null;
      const value=record(db,id,version,unpack);return value?{schema,...value}:null;
    });
  }
  function save(db:DatabaseSync,library:string,id:string,raw:unknown,unpack:Unpack,verifyDeep:()=>void){
    const req=readCombinationPublishRequest(raw);
    if(req.library!==library||req.workId!==id)return fail("VERSION_CONFLICT");
    if (db.isTransaction) invalid();
    return writeTransaction(db, () => {
      const before=localPublicationFormat(db),row=active(db,id,kind);if(!row)return null;
      if(row.version!==req.baseVersion)return fail("VERSION_CONFLICT");
      const old=before<6?null:db.prepare("SELECT id FROM work_publications WHERE id=? AND version=?").get(id,req.baseVersion);
      if(old){
        const prior=before>=13?record(db,id,req.baseVersion,unpack):null;
        if(!prior||prior.confirmation.library!==library||prior.digest!==req.expectedDigest||
          prior.confirmation.expectedSchema!==req.expectedSchema||prior.confirmation.includePublicSources!==req.includePublicSources)return fail("VERSION_CONFLICT");
        return {schema:before,...prior};
      }
      if(before!==req.expectedSchema)return fail("VERSION_CONFLICT");
      const snapshot=protocol.project(unpack(row),req.includePublicSources);
      const body=protocol.canonical(snapshot),digest=nativeDigest(body);
      if(digest!==req.expectedDigest)return fail("VERSION_CONFLICT");
      if(before<13){verifyDeep();upgradePublicationFormat(db,before,13);}
      db.prepare("INSERT INTO work_publications(id,version,digest,publishedAt,body) VALUES(?,?,?,?,?)")
        .run(id,req.baseVersion,digest,new Date().toISOString(),body);
      db.prepare("INSERT INTO combination_publication_consents(id,version,confirmedLibrary,approvedDigest,includePublicSources,expectedSchema,confirmLocal,confirmUpgrade) VALUES(?,?,?,?,?,?,1,?)")
        .run(id,req.baseVersion,req.library,req.expectedDigest,Number(req.includePublicSources),before,Number(req.confirmUpgrade));
      const verified=record(db,id,req.baseVersion,unpack)??invalid();
      if(before<13)verifyDeep();
      return {schema:13,...verified};
    });
  }
  return {index,preview,read,save};
}
export const {index:combinationIndex,preview:combinationPreview,read:combinationRead,save:saveCombination}=editionStore(rankingProtocol);
export const combinationMatrixEditions=editionStore(matrixProtocol);
