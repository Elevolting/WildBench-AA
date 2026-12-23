import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { validId } from "../../shared/work-library";
import { readDocumentJson } from "../../shared/document-json";
import { sourceVersion, readNativeChartPublishRequest } from "../../shared/native-chart-publication-route";
import type { WorkStore } from "./store";
import { protect } from "./routes";

function failure(c:Context, issue:unknown) {
  const code=issue instanceof Error && "code" in issue ? issue.code : undefined;
  if(code==="NOT_FOUND")return c.json({error:"NOT_FOUND"},404);
  if(code==="OPERATION_CONFLICT"||code==="VERSION_CONFLICT"||code==="SCHEMA_CONFLICT"||code==="DIGEST_MISMATCH")return c.json({error:code},409);
  if(code==="CONFIRM_UPGRADE")return c.json({error:code},409);
  if(issue instanceof SyntaxError)return c.json({error:"MALFORMED_JSON"},400);
  if(code==="INVALID"||issue instanceof TypeError||issue instanceof RangeError)return c.json({error:"INVALID"},422);
  return c.json({error:"NATIVE_PUBLICATION_UNAVAILABLE"},500);
}
/** Ordinary, local joined library only. No migration or publication mutation on any GET. */
export function nativeChartPublicationRoutes(store:WorkStore,library:string) {
  const r=new Hono();
  r.use("*",protect);
  r.use("*",async(c,next)=>{
    c.header("Cache-Control","no-store");
    const joined=c.req.header("X-WildBench-Library");
    if(!joined)return c.json({error:"LIBRARY_REQUIRED"},403);
    if(joined!==library)return c.json({error:"LIBRARY_CHANGED"},409);
    if(new URL(c.req.url).search||!["GET","POST"].includes(c.req.method))return c.json({error:"INVALID"},400);
    await next();
  });
  r.use("*",bodyLimit({maxSize:4096,onError:c=>c.json({error:"INPUT_TOO_LARGE"},413)}));
  const id=(c:Context)=>{const value=c.req.param("id");if(!validId(value))throw new TypeError("INVALID");return value;};
  r.get("/:id/preview/:version",c=>{
    try {const value=store.previewNativeChartPublication(id(c),sourceVersion(c.req.param("version")));return value?c.json({...value,library}):c.json({error:"NOT_FOUND"},404);}
    catch(e){return failure(c,e);}
  });
  r.get("/:id/:version",c=>{
    try {const value=store.nativeChartPublication(id(c),sourceVersion(c.req.param("version")));return value?c.json({...value,library}):c.json({error:"NOT_FOUND"},404);}
    catch(e){return failure(c,e);}
  });
  r.get("/:id",c=>{
    try {const value=store.nativeChartPublications(id(c));return value?c.json({...value,library}):c.json({error:"NOT_FOUND"},404);}
    catch(e){return failure(c,e);}
  });
  r.post("/:id",async c=>{
    try{
      if(c.req.header("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")return c.json({error:"INVALID"},415);
      const input=readNativeChartPublishRequest(readDocumentJson(await c.req.text()));
      const result=store.publishNativeChart(id(c),input);
      return result?c.json({...result,library}):c.json({error:"NOT_FOUND"},404);
    }catch(e){return failure(c,e);}
  });
  return r;
}
