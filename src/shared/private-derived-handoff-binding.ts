import { readDocumentJson, sameDocumentValue, type JsonObject } from "./document-json";

/** A destination-local private handoff, not a new identity for the original library.
 * Archive bytes are an author-supplied record of the specific source and derivative revisions.
 * Canonical proof is checked by the dedicated create entry before persistence. */
export const privateDerivedHandoffWorkVersion = 7;
export const privateDerivedHandoffWorkPrefix = "handoff-";
export const privateDerivedHandoffOperationPrefix = "handoff-create-";
export const privateDerivedHandoffMaxArchiveBytes = 8 * 1024 * 1024;
export interface PrivateDerivedHandoffBinding {
  schema: 1;
  library: string;
  workId: string;
  archiveSha256: string;
  archive: string;
}
const invalid = () => new TypeError("私有交接作品需要明确的目标库、新作品标识及完整原来源档案；不能自动重绑原库。");
const record = (v: unknown): v is JsonObject => !!v && typeof v === "object" && !Array.isArray(v);
export function isPrivateDerivedHandoffId(id: unknown): id is string {
  return typeof id === "string" && /^handoff-[0-9a-f]{64}$/.test(id);
}
export function readPrivateDerivedHandoffBinding(value: unknown): PrivateDerivedHandoffBinding {
  const keys = ["schema", "library", "workId", "archiveSha256", "archive"];
  if (!record(value) || Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key)) ||
      value.schema !== 1 || typeof value.library !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value.library) ||
      !isPrivateDerivedHandoffId(value.workId) || typeof value.archiveSha256 !== "string" || !/^[0-9a-f]{64}$/.test(value.archiveSha256) ||
      typeof value.archive !== "string" || !value.archive.length || new TextEncoder().encode(value.archive).byteLength > privateDerivedHandoffMaxArchiveBytes) throw invalid();
  return {schema:1,library:value.library,workId:value.workId,archiveSha256:value.archiveSha256,archive:value.archive};
}
/** Inspect only the outer format/scope. Never use this as evidence verification. */
export function privateDerivedHandoffBindingOf(text: unknown): PrivateDerivedHandoffBinding | undefined {
  if (typeof text !== "string" || (!text.includes("privateHandoff") && !/"version"\s*:\s*7\b/.test(text))) return undefined;
  const doc = readDocumentJson(text);
  if (!record(doc) || (doc.type!==undefined&&doc.type!=="wildbench-matrix"&&!Object.hasOwn(doc,"privateHandoff")) || (!Object.hasOwn(doc,"privateHandoff") && doc.version!==privateDerivedHandoffWorkVersion)) return undefined;
  if (doc.version!==privateDerivedHandoffWorkVersion || !Object.hasOwn(doc,"privateHandoff") ||
      (doc.fixedSideOrigin===undefined)===(doc.gainOrigin===undefined)) throw invalid();
  return readPrivateDerivedHandoffBinding(doc.privateHandoff);
}

export function unchangedPrivateDerivedHandoff(before?:PrivateDerivedHandoffBinding,after?:PrivateDerivedHandoffBinding):void {
  if(!sameDocumentValue(before,after))throw new TypeError("不能覆盖或移除已接收的原始私有交接档案；只编辑新库当前副本。");
}
