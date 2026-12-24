import {gainOriginOf} from "../../shared/participant-gain-origin";
import {createHash} from "node:crypto";
import {fixedOriginOf,unchangedFixedOrigin} from "../../shared/participant-fixed-origin";
import type {FixedSource} from "../../shared/participant-fixed-side";
import {fixedCopyIntent,fixedCopyTokens,projectFixedCopy} from "../../shared/participant-fixed-copy";
import {benchmarkParticipantKey} from "../../shared/benchmark-participant";
import {fixedRankingSource,fixedMatrixSource} from "../../shared/participant-fixed-source";
import {readDataset} from "../../shared/ranking";
import {readMatrixFile,serializeMatrixFile} from "../../shared/matrix-document";
import {normalizeDocument} from "../../shared/work-items";
const hash=(s:string)=>createHash("sha256").update(s).digest("hex");
type Saved={id:string;version:number;body:Record<string,unknown>};
const fail=()=>{throw new TypeError("固定侧原库、来源版本、逐条原值或创建意图不一致；未覆盖来源或写入新作品。");};
/** Caller owns BEGIN IMMEDIATE. A pointer received in a JSON file cannot attest to its own source. */
export function checkFixedSideAppend(before:unknown,after:unknown,targetId:string,op:string,joined:string|undefined,own:()=>string,
    active:(id:string)=>{kind:unknown;version:unknown;trashed:unknown}|undefined,read:(id:string)=>Saved|null){
  const was=fixedOriginOf(before),next=fixedOriginOf(after);
  if(!was&&!next)return;
  if(!joined||joined!==own())fail();
  if(before!==undefined){unchangedFixedOrigin(was,next);return;}
  if(!next||typeof after!=="string")throw new TypeError("固定侧新作缺少来源。");
  const {source:p,choice,originalTitle}=next,h=active(p.id);
  if(p.library!==joined||targetId===p.id||!h||h.kind!==p.kind||h.version!==p.version||h.trashed!==0)fail();
  const source=read(p.id);
  if(!source||source.id!==p.id||source.body.id!==p.id||source.version!==p.version)throw new TypeError("原工作库版本已变。");
  let data:FixedSource;
  if(p.kind==="ranking"){
    if(source.body.kind!==undefined)fail();
    data=fixedRankingSource(readDataset(JSON.stringify(source.body.dataset)),p);
  }else{
    if(source.body.kind!=="matrix"||typeof source.body.document!=="string")throw new TypeError("原工作不是普通矩阵。");
    if(gainOriginOf(source.body.document))throw new TypeError("增益副本不是新的实测来源。");
    data=fixedMatrixSource(readMatrixFile(source.body.document),p);
  }
  const seed=hash(fixedCopyIntent(data,choice,originalTitle).input);
  const tokens=fixedCopyTokens(seed);
  if(tokens.id!==targetId||tokens.operationId!==op)fail();
  const hashes=new Map(data.roster.map(r=>{const k=benchmarkParticipantKey(r.participant);return [k,hash(k)] as const;}));
  const expected=normalizeDocument("matrix",serializeMatrixFile(projectFixedCopy(data,choice,originalTitle,seed,hashes)));
  if(expected!==after)fail();
}
