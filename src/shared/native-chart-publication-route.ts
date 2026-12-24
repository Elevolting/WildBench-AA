/** Transport is separate from the published data-only schema. No client-supplied snapshot body. */
export const nativeChartPublicationRoute="/chart-publications";
export interface NativeChartPublishRequest {
  baseVersion:number; expectedSchema:number; expectedDigest:string; confirmLocal:true; confirmUpgrade:boolean;
}
const version=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>0;
export const publicationDigest=(s:unknown):s is string=>typeof s==="string"&&/^[0-9a-f]{64}$/.test(s);
export function sourceVersion(raw:string):number {
  if(!/^[1-9][0-9]{0,15}$/.test(raw)||!version(Number(raw)))throw new TypeError("INVALID");
  return Number(raw);
}
export function readNativeChartPublishRequest(raw:unknown):NativeChartPublishRequest {
  const keys=["baseVersion","expectedSchema","expectedDigest","confirmLocal","confirmUpgrade"];
  if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.keys(raw).length!==keys.length||
    !keys.every(k=>Object.hasOwn(raw,k)))throw new TypeError("INVALID");
  const r=raw as Record<string,unknown>;
  if(!version(r.baseVersion)||!version(r.expectedSchema)||r.expectedSchema<5||r.expectedSchema>13||
    !publicationDigest(r.expectedDigest)||r.confirmLocal!==true||typeof r.confirmUpgrade!=="boolean"||
    r.confirmUpgrade!==(r.expectedSchema<12))throw new TypeError("INVALID");
  return {baseVersion:r.baseVersion,expectedSchema:r.expectedSchema,expectedDigest:r.expectedDigest,confirmLocal:true,confirmUpgrade:r.confirmUpgrade};
}
