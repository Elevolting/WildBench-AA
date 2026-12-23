import {Hono,type Context} from "hono";
import {bodyLimit} from "hono/body-limit";
import {validId} from "../../shared/work-library";
import {readDocumentJson} from "../../shared/document-json";
import {sourceVersion} from "../../shared/native-chart-publication-route";
import {readCombinationPublishRequest} from "../../shared/combination-publication-route";
import type {WorkStore} from "./store";
import {protect} from "./routes";

function failure(c:Context,e:unknown){
  const code=e instanceof Error&&"code" in e?e.code:undefined;
  if(code==="VERSION_CONFLICT")return c.json({error:code},409);
  if(e instanceof SyntaxError)return c.json({error:"MALFORMED_JSON"},400);
  if(code==="INVALID"||e instanceof TypeError||e instanceof RangeError)return c.json({error:"INVALID"},422);
  return c.json({error:"COMBINATION_PUBLICATION_UNAVAILABLE"},500);
}
function editionRoutes(store:WorkStore,library:string,kind:"ranking"|"matrix"){
  const matrix=kind==="matrix";
  const operations={
    index:(id:string)=>matrix?store.combinationMatrixPublications(id):store.combinationRankingPublications(id),
    preview:(id:string,v:number,s:boolean)=>matrix?store.previewCombinationMatrixPublication(id,v,s):store.previewCombinationRankingPublication(id,v,s),
    read:(id:string,v:number)=>matrix?store.combinationMatrixPublication(id,v):store.combinationRankingPublication(id,v),
    save:(id:string,input:unknown)=>matrix?store.publishCombinationMatrix(id,input):store.publishCombinationRanking(id,input),
  };
  const r=new Hono();r.use("*",protect);
  r.use("*",async(c,next)=>{
    c.header("Cache-Control","no-store");
    const joined=c.req.header("X-WildBench-Library");
    if(!joined)return c.json({error:"LIBRARY_REQUIRED"},403);
    if(joined!==library)return c.json({error:"LIBRARY_CHANGED"},409);
    const url=new URL(c.req.url),preview=c.req.method==="GET"&&/\/preview\/[1-9][0-9]*$/.test(url.pathname);
    if(!["GET","POST"].includes(c.req.method)||url.search&&!(preview&&url.search==="?sources=eligible"))return c.json({error:"INVALID"},400);
    await next();
  });
  r.use("*",bodyLimit({maxSize:4096,onError:c=>c.json({error:"INPUT_TOO_LARGE"},413)}));
  const id=(c:Context)=>{const value=c.req.param("id");if(!validId(value))throw new TypeError("INVALID");return value;};
  const result=(c:Context,v:object|null)=>v?c.json({...v,library}):c.json({error:"NOT_FOUND"},404);
  r.get("/:id/preview/:version",c=>{
    try{return result(c,operations.preview(id(c),sourceVersion(c.req.param("version")),c.req.query("sources")==="eligible"));}
    catch(e){return failure(c,e);}
  });
  r.get("/:id/:version",c=>{
    try{return result(c,operations.read(id(c),sourceVersion(c.req.param("version"))));}catch(e){return failure(c,e);}
  });
  r.get("/:id",c=>{try{return result(c,operations.index(id(c)));}catch(e){return failure(c,e);}});
  r.post("/:id",async c=>{
    try{
      if(c.req.header("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")return c.json({error:"INVALID"},415);
      const input=readCombinationPublishRequest(readDocumentJson(await c.req.text()));
      if(input.library!==library||input.workId!==id(c))return c.json({error:"VERSION_CONFLICT"},409);
      return result(c,operations.save(id(c),input));
    }catch(e){return failure(c,e);}
  });return r;
}
export const combinationRankingPublicationRoutes=(store:WorkStore,library:string)=>editionRoutes(store,library,"ranking");
export const combinationMatrixPublicationRoutes=(store:WorkStore,library:string)=>editionRoutes(store,library,"matrix");
