import { createHash } from "node:crypto";
import { readPrivateDerivedHandoffSync } from "../../shared/private-derived-handoff";
import { readMatrixFile, serializeMatrixFile } from "../../shared/matrix-document";
import { normalizeDocument } from "../../shared/work-items";
import { sameDocumentValue } from "../../shared/document-json";
import { isPrivateDerivedHandoffId, privateDerivedHandoffBindingOf, privateDerivedHandoffOperationPrefix, privateDerivedHandoffWorkPrefix, readPrivateDerivedHandoffBinding, unchangedPrivateDerivedHandoff } from "../../shared/private-derived-handoff-binding";

const hash = (value:string) => createHash("sha256").update(value).digest("hex");
const invalid = () => new TypeError("私有交接须使用专用确认入口，在当前加入库创建独立副本；原档案及冻结来源不得重绑或替换。");
const record = (v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
export function handoffTarget(library:string,digest:string,nonce:string) {
  if(!/^[A-Za-z0-9_-]{1,128}$/.test(library)||!/^[a-f0-9]{64}$/.test(digest)||!/^[a-f0-9]{32}$/.test(nonce))throw invalid();
  const seed=hash(JSON.stringify(["private-derived-handoff",library,digest,nonce]));
  return {id:privateDerivedHandoffWorkPrefix+seed,operationId:privateDerivedHandoffOperationPrefix+seed};
}
export function buildPrivateHandoffDocument(archive:string,digest:string,library:string,workId:string):string {
  const verified=readPrivateDerivedHandoffSync(archive,hash);
  if(verified.canonical!==archive||hash(archive)!==digest)throw invalid();
  const binding=readPrivateDerivedHandoffBinding({schema:1,library,workId,archiveSha256:digest,archive});
  const draft=readMatrixFile(verified.file.current.document);
  if(draft.privateHandoff||Boolean(draft.fixedSideOrigin)===Boolean(draft.gainOrigin))throw invalid();
  const document=normalizeDocument("matrix",serializeMatrixFile({...draft,privateHandoff:binding}));
  // The shared staging transport has a 32 MiB bound. Account for the final
  // serialized work envelope, not only the downloaded bundle's raw length.
  if(Buffer.byteLength(JSON.stringify({body:{id:workId,kind:"matrix",document},baseVersion:0,operationId:privateDerivedHandoffOperationPrefix+workId.slice(8)}))>30*1024*1024)throw new RangeError("交接档案加可编辑副本超过工作库安全上限，未截断或写入。");
  return document;
}
export function preparePrivateHandoffCreate(input:unknown,library:string) {
  const keys=["archive","archiveSha256","nonce","confirmPrivate"];
  if(!record(input)||Object.keys(input).length!==keys.length||keys.some(k=>!Object.hasOwn(input,k))||input.confirmPrivate!==true||
      typeof input.archive!=="string"||typeof input.archiveSha256!=="string"||typeof input.nonce!=="string")throw invalid();
  const tokens=handoffTarget(library,input.archiveSha256,input.nonce);
  const document=buildPrivateHandoffDocument(input.archive,input.archiveSha256,library,tokens.id);
  return {...tokens,baseVersion:0,body:{id:tokens.id,kind:"matrix",document}};
}
/** Invoked within the normal append transaction. Returning true replaces the
 * OLD origin-creation gates for this explicit archived copy only. */
export function checkPrivateHandoffAppend(before:unknown,after:unknown,id:string,operationId:string,joined:string|undefined,own:()=>string,approved=false):boolean {
  const was=privateDerivedHandoffBindingOf(before),next=privateDerivedHandoffBindingOf(after);
  if(!was&&!next&&!isPrivateDerivedHandoffId(id))return false;
  if(!next||typeof after!=="string"||!joined||own()!==joined||next.library!==joined||next.workId!==id||!isPrivateDerivedHandoffId(id))throw invalid();
  if(before===undefined){
    if(!approved||operationId!==privateDerivedHandoffOperationPrefix+id.slice(8)||buildPrivateHandoffDocument(next.archive,next.archiveSha256,joined,id)!==after)throw invalid();
  }else{
    if(!was||typeof before!=="string")throw invalid();
    unchangedPrivateDerivedHandoff(was,next);
    const old=readMatrixFile(before),current=readMatrixFile(after);
    if(!sameDocumentValue(old.fixedSideOrigin,current.fixedSideOrigin)||!sameDocumentValue(old.gainOrigin,current.gainOrigin)||
        normalizeDocument("matrix",after)!==after)throw invalid();
  }
  return true;
}
