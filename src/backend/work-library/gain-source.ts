import {createHash} from "node:crypto";
import {gainOriginOf,unchangedGainOrigin} from "../../shared/participant-gain-origin";
import {gainWorkSource} from "../../shared/participant-gain-work-source";
import {gainWorkIntent,gainWorkTokens,projectGainWork} from "../../shared/participant-gain-work";
import {benchmarkParticipantKey} from "../../shared/benchmark-participant";
import {normalizeDocument} from "../../shared/work-items";
import {serializeMatrixFile} from "../../shared/matrix-document";
type Row={id:string;version:number;body:Record<string,unknown>};
const sum=(s:string)=>createHash("sha256").update(s).digest("hex");
const bad=()=>new TypeError("须在已加入的原库，以仍匹配的原作品版本和两条具体记录显式新建；不会把作者声明冒作独核。");
export function checkGainAppend(before:unknown,after:unknown,id:string,op:string,library:string|undefined,own:()=>string,head:(id:string)=>{kind:unknown;version:unknown;trashed:unknown}|undefined,read:(id:string)=>Row|null){
  const was=gainOriginOf(before),now=gainOriginOf(after);if(!was&&!now)return;
  if(!library||own()!==library||id!==(now??was)?.copyId||(now??was)?.baseline.record.source.library!==library)throw bad();
  if(before!==undefined){unchangedGainOrigin(was,now);return;}
  if(!now||typeof after!=="string")throw bad();
  const pin=now.baseline.record.source,h=head(pin.id);
  if(!h||h.kind!==pin.kind||h.version!==pin.version||h.trashed!==0||id===pin.id)throw bad();
  const saved=read(pin.id);if(!saved||saved.id!==pin.id||saved.version!==pin.version)throw bad();
  const data=gainWorkSource(pin,saved.body),hashes=new Map(data.source.roster.map(r=>{const k=benchmarkParticipantKey(r.participant);return [k,sum(k)] as const;}));
  const sheet={title:now.originalTitle,baseline:now.baseline,combination:now.combination},seed=sum(gainWorkIntent(data,sheet,hashes).input),tokens=gainWorkTokens(seed);
  if(tokens.id!==id||tokens.operationId!==op||normalizeDocument("matrix",serializeMatrixFile(projectGainWork(data,sheet,seed,hashes)))!==after)throw bad();
}
