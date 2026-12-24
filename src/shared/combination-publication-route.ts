import {validId} from "./work-library";
import {publicationDigest} from "./native-chart-publication-route";

export const combinationRankingPublicationRoute="/combination-ranking-publications";
export const combinationMatrixPublicationRoute="/combination-matrix-publications";
export interface CombinationPublishRequest {
  library:string; workId:string; baseVersion:number; expectedSchema:number; expectedDigest:string;
  includePublicSources:boolean; confirmLocal:true; confirmUpgrade:boolean;
}
/** A confirmation is a separate, complete input, never reconstructed from a supplied snapshot. */
export function readCombinationPublishRequest(x:unknown):CombinationPublishRequest {
  const keys=["library","workId","baseVersion","expectedSchema","expectedDigest","includePublicSources","confirmLocal","confirmUpgrade"];
  const bad=():never=>{throw new TypeError("INVALID");};
  if(!x||typeof x!=="object"||Array.isArray(x)||Object.keys(x).length!==keys.length||!keys.every(k=>Object.hasOwn(x,k)))return bad();
  const r=x as Record<string,unknown>;
  if(!validId(r.library)||!validId(r.workId)||typeof r.baseVersion!=="number"||!Number.isSafeInteger(r.baseVersion)||r.baseVersion<1||
    typeof r.expectedSchema!=="number"||!Number.isSafeInteger(r.expectedSchema)||r.expectedSchema<5||r.expectedSchema>13||
    !publicationDigest(r.expectedDigest)||typeof r.includePublicSources!=="boolean"||r.confirmLocal!==true||
    typeof r.confirmUpgrade!=="boolean"||r.confirmUpgrade!==(r.expectedSchema<13))return bad();
  return {library:r.library,workId:r.workId,baseVersion:r.baseVersion,expectedSchema:r.expectedSchema,expectedDigest:r.expectedDigest,
    includePublicSources:r.includePublicSources,confirmLocal:true,confirmUpgrade:r.confirmUpgrade};
}
