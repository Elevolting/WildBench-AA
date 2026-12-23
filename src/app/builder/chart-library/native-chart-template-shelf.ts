import { readDocumentJson } from "../../../shared/document-json";
import { readNativeChartTemplate, type NativeChartTemplate } from "../../../shared/charts/native-chart-template";
import { validId } from "../../../shared/work-library";
import { pinWorkCenterView } from "../work-session-headers";

export type NativeTemplateEntry = {id:string; name:string; payload:NativeChartTemplate};
export type NativeTemplateShelf = {library:string; key:string; raw:string|null; items:NativeTemplateEntry[]};
type Store = Pick<Storage,"getItem"|"setItem">;
type LockPort = Pick<LockManager,"request">;
const idPattern=/^tpl-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const nonce=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const cap=32, maxBytes=1024*1024;
const changed=()=>new Error("当前作品、版本或工作库已切换，请在已保存的作品上重新打开模板架。");
const stale=()=>new Error("图型模板架已变化，请刷新后重新选择；没有覆盖。");
function keyFor(library:string) {
  if(!validId(library))throw changed();
  return "wildbench.native-chart-templates.v1:"+JSON.stringify(library);
}
function normalizedName(input:unknown):string {
  if(typeof input!=="string")throw new TypeError("请输入模板名称。");
  const n=input.trim().normalize("NFC");
  if(!n || n.length>48 || !/[^\p{White_Space}\p{Default_Ignorable_Code_Point}]/u.test(n) ||
    /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(n))
    throw new TypeError("模板名须为 1 至 48 个可见字符。");
  return n;
}
const folded=(v:string)=>v.normalize("NFKC").toLowerCase().replace(/[\u200b\u2060\ufeff]/gu,"").trim().replace(/\s+/gu," ");
function corrupt():never {throw new Error("模板架内容无法核对，原记录未动。");}
function decode(raw:string|null):NativeTemplateEntry[] {
  if(raw===null)return [];
  if(raw.length>maxBytes || new TextEncoder().encode(raw).length>maxBytes)return corrupt();
  const shelf=readDocumentJson(raw);
  if(!shelf||typeof shelf!=="object"||Array.isArray(shelf)||Object.keys(shelf).some(k=>!["revision","items"].includes(k))||
    typeof shelf.revision!=="string" || !nonce.test(shelf.revision) || !Array.isArray(shelf.items)||shelf.items.length>cap)return corrupt();
  const ids=new Set<string>(), names=new Set<string>();
  return shelf.items.map(r=>{
    if(!r || typeof r!=="object" || Array.isArray(r)||Object.keys(r).some(k=>!["id","name","payload"].includes(k)) ||
      typeof r.id!=="string" || !idPattern.test(r.id)||ids.has(r.id))return corrupt();
    const name=normalizedName(r.name), key=folded(name);
    if(name!==r.name || names.has(key))return corrupt();
    ids.add(r.id);names.add(key);return {id:r.id,name,payload:readNativeChartTemplate(r.payload)};
  });
}
export function readNativeTemplateShelf(library:string,store:Pick<Storage,"getItem">=localStorage,
  currentLibrary?:()=>string|undefined):NativeTemplateShelf {
  const key=keyFor(library);
  if(currentLibrary&&currentLibrary()!==library)throw changed();
  const raw=store.getItem(key);
  return {library,key,raw,items:decode(raw)};
}
export function selectedNativeTemplate(shelf:NativeTemplateShelf,id:string,currentLibrary:()=>string|undefined,
  store:Pick<Storage,"getItem">=localStorage):NativeTemplateEntry {
  const fresh=readNativeTemplateShelf(shelf.library,store,currentLibrary);
  if(fresh.key!==shelf.key || fresh.raw!==shelf.raw)throw stale();
  const item=fresh.items.find(i=>i.id===id);
  if(!item)throw stale();
  return item;
}
/** A single explicit shelf edit may wait for its Web Lock. Leaving the library
 * revokes that click, even if the same library and source are shown again. */
export function pinNativeTemplateMutation(library:string,current:()=>string|undefined) {
  const bound=pinWorkCenterView(library);
  return ()=>bound()?current():undefined;
}
type Action={type:"add";name:string;payload:NativeChartTemplate}|{type:"delete";id:string};
async function change(shelf:NativeTemplateShelf,action:Action,current:()=>string|undefined,store:Store,locks:LockPort) {
  const key=keyFor(shelf.library);
  if(shelf.key!==key || current()!==shelf.library)throw changed();
  if(!locks)throw new Error("本浏览器不支持安全保存模板；仍可导出纯结构 JSON。");
  const pending=action.type==="add"?{...action,payload:readNativeChartTemplate(action.payload)}:action;
  return locks.request(key,{ifAvailable:true},lock=>{
    if(current()!==shelf.library)throw changed();
    if(!lock || store.getItem(key)!==shelf.raw)throw stale();
    const items=decode(shelf.raw);
    const id=pending.type==="add"?"tpl-"+crypto.randomUUID():pending.id;
    if(pending.type==="add") {
      if(items.length>=cap)throw new RangeError("最多 32 份模板，请先删除不再使用的。");
      const name=normalizedName(pending.name);
      if(items.some(i=>folded(i.name)===folded(name)))throw new Error("已有同名模板，请另起名称；没有覆盖。");
      items.push({id,name,payload:pending.payload});
    } else {
      const ix=items.findIndex(i=>i.id===id);if(ix<0)throw stale();items.splice(ix,1);
    }
    const raw=JSON.stringify({revision:crypto.randomUUID(),items});
    if(new TextEncoder().encode(raw).length>maxBytes)throw new RangeError("模板架已达到 1 MiB 上限。");
    if(current()!==shelf.library)throw changed();
    store.setItem(key,raw);
    return {id,shelf:{library:shelf.library,key,raw,items}};
  });
}
export function addNativeTemplate(shelf:NativeTemplateShelf,name:string,payload:NativeChartTemplate,currentLibrary:()=>string|undefined,
  store:Store=localStorage,locks:LockPort=navigator.locks) {
  return change(shelf,{type:"add",name,payload},currentLibrary,store,locks);
}
export function removeNativeTemplate(shelf:NativeTemplateShelf,id:string,currentLibrary:()=>string|undefined,
  store:Store=localStorage,locks:LockPort=navigator.locks) {
  return change(shelf,{type:"delete",id},currentLibrary,store,locks);
}
