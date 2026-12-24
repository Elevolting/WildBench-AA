import { invalid } from "./errors";
import {rankingProtocol,matrixProtocol,type EditionProtocol} from "./combination-publication-protocol";
import {validId} from "../../shared/work-library";
import {nativeDate,nativeDigest,nativeHash,sourceVersion} from "./native-visible-row";
import type { DatabaseSync } from "./database";
import type { Snapshot } from "./revisions";

// The canonical public bytes stay in the original immutable table. The local confirmation
// is distinct evidence: neither a self-consistent file nor a recomputed hash confers consent.
export const combinationConsentSchema=[
  `CREATE TABLE combination_publication_consents (
    id TEXT NOT NULL, version INTEGER NOT NULL, confirmedLibrary TEXT NOT NULL,
    approvedDigest TEXT NOT NULL CHECK(length(approvedDigest)=64),
    includePublicSources INTEGER NOT NULL CHECK(includePublicSources IN(0,1)),
    expectedSchema INTEGER NOT NULL CHECK(expectedSchema BETWEEN 5 AND 13),
    confirmLocal INTEGER NOT NULL CHECK(confirmLocal=1),
    confirmUpgrade INTEGER NOT NULL CHECK(confirmUpgrade=(expectedSchema<13)),
    PRIMARY KEY(id,version), FOREIGN KEY(id,version) REFERENCES work_publications(id,version)
  ) STRICT, WITHOUT ROWID`,
  `CREATE TRIGGER combination_consent_no_replace BEFORE INSERT ON combination_publication_consents
    WHEN EXISTS (SELECT 1 FROM combination_publication_consents WHERE id=NEW.id AND version=NEW.version)
    BEGIN SELECT RAISE(ABORT,'Publication confirmation exists'); END`,
  `CREATE TRIGGER combination_consent_no_update BEFORE UPDATE ON combination_publication_consents
    BEGIN SELECT RAISE(ABORT,'Publication confirmation is immutable'); END`,
  `CREATE TRIGGER combination_consent_no_delete BEFORE DELETE ON combination_publication_consents
    BEGIN SELECT RAISE(ABORT,'Publication confirmation is immutable'); END`,
];
export function combinationWireSchema(body:unknown):5|6|null{
  if(typeof body!=="string")return null;
  try{const schema=JSON.parse(body)?.schema;return schema===5||schema===6?schema:null;}catch{return null;}
}
export const isCombinationBody=(body:unknown)=>combinationWireSchema(body)!==null;
function decision(raw:Record<string,unknown>|undefined,digest:unknown){
  if(!raw||!validId(raw.confirmedLibrary)||!nativeHash(raw.approvedDigest)||raw.approvedDigest!==digest||
    raw.includePublicSources!==0&&raw.includePublicSources!==1||!sourceVersion(raw.expectedSchema)||raw.expectedSchema<5||raw.expectedSchema>13||
    raw.confirmLocal!==1||raw.confirmUpgrade!==Number(raw.expectedSchema<13))return invalid();
  return {library:raw.confirmedLibrary,expectedDigest:raw.approvedDigest,expectedSchema:raw.expectedSchema,
    includePublicSources:raw.includePublicSources===1,confirmLocal:true as const,confirmUpgrade:raw.confirmUpgrade===1};
}
export function checkedEditionRecord<T>(db:DatabaseSync,row:Record<string,unknown>,source:Snapshot,protocol:EditionProtocol<T>){
  const {id,version,body,digest,publishedAt}=row;
  if(!validId(id)||!sourceVersion(version)||id!==source.id||source.body.id!==id||version!==source.version||
    typeof body!=="string"||!nativeDate(publishedAt)||!nativeHash(digest)||nativeDigest(body)!==digest)return invalid();
  const confirmation=decision(db.prepare("SELECT * FROM combination_publication_consents WHERE id=? AND version=?").get(id,version),digest);
  try{
    const snapshot=protocol.decode(body);
    // Reproject the historical source with the independently stored choice, not the file's choice.
    if(protocol.matches ? !protocol.matches(source,confirmation.includePublicSources,body) : protocol.canonical(protocol.project(source,confirmation.includePublicSources))!==body)return invalid();
    return {id,version,digest,publishedAt,snapshot,confirmation};
  }catch{return invalid();}
}
export const checkedCombinationRecord=(db:DatabaseSync,row:Record<string,unknown>,source:Snapshot)=>checkedEditionRecord(db,row,source,rankingProtocol);
export const checkedCombinationMatrixRecord=(db:DatabaseSync,row:Record<string,unknown>,source:Snapshot)=>checkedEditionRecord(db,row,source,matrixProtocol);
export function verifyCombinationConsents(db:DatabaseSync){
  if(db.prepare("SELECT a.id FROM combination_publication_consents a LEFT JOIN work_publications p ON p.id=a.id AND p.version=a.version "+
    "WHERE p.id IS NULL OR NOT ((json_extract(p.body,'$.schema') IS 5 AND json_extract(p.body,'$.kind') IS 'ranking') "+
    "OR (json_extract(p.body,'$.schema') IS 6 AND json_extract(p.body,'$.kind') IS 'matrix')) LIMIT 1").get())invalid();
}
