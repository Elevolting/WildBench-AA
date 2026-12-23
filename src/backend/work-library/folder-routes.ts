import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { validId } from "../../shared/work-library";
import { readDocumentJson } from "../../shared/document-json";
import { folderKind, readFolderCreate, readFolderMove, type FolderWorkKind } from "../../shared/work-folders";
import { protect } from "./routes";
import type { WorkStore } from "./store";

function failure(c:Context, issue:unknown) {
  const code=issue instanceof Error && "code" in issue ? issue.code : undefined;
  if(code==="FOLDER_INDEX_LIMIT") return c.json({error:"FOLDER_INDEX_LIMIT"},413);
  if(code==="OPERATION_CONFLICT" || code==="VERSION_CONFLICT") return c.json({error:code},409);
  if(issue instanceof SyntaxError) return c.json({error:"MALFORMED_JSON"},400);
  if(code==="INVALID" || issue instanceof TypeError || issue instanceof RangeError) return c.json({error:"INVALID"},422);
  return c.json({error:"FOLDER_UNAVAILABLE"},500);
}

/** Local sample service only; never list folder membership by unrestricted SQL
 * or trust a client's claim that a selected folder/work is in the directory. */
export function folderRoutes(store:WorkStore, library:string) {
  const r=new Hono();
  r.use("*",protect);
  r.use("*",async(c,next)=>{
    const joined=c.req.header("X-WildBench-Library");
    if(!joined) return c.json({error:"LIBRARY_REQUIRED"},403);
    if(joined!==library) return c.json({error:"LIBRARY_CHANGED"},409);
    if(new URL(c.req.url).search || (c.req.method!=="GET" && c.req.method!=="POST")) return c.json({error:"INVALID"},400);
    return next();
  });
  r.use("*",bodyLimit({maxSize:8192,onError:c=>c.json({error:"INPUT_TOO_LARGE"},413)}));
  // Captured verified instance identity only; id, kind and nontrash head are
  // checked inside the same database snapshot as both the lookup and move.
  const visible=(id:string,kind:FolderWorkKind)=>store.visibleFolderHead(id,kind,library);
  r.get("/",c=>{
    try{return c.json({library,...store.folderDirectory()});}catch(e){return failure(c,e);}
  });
  r.get("/placements",c=>{
    try{return c.json({library,...store.allFolderPlacements(library)});}catch(e){return failure(c,e);}
  });
  r.post("/",async c=>{
    try{const input=readFolderCreate(readDocumentJson(await c.req.text()));
      return c.json({library,folder:store.createFolder(input)});
    }catch(e){return failure(c,e);}
  });
  r.get("/works/:kind/:id",c=>{
    const {kind,id}=c.req.param();
    if(!validId(id)||!folderKind(kind))return c.json({error:"INVALID"},400);
    try{const placement=store.folderForWork(id,kind,visible);
      return placement?c.json({library,placement}):c.json({error:"NOT_FOUND"},404);
    }catch(e){return failure(c,e);}
  });
  r.post("/works/:kind/:id",async c=>{
    const {kind,id}=c.req.param();
    if(!validId(id)||!folderKind(kind))return c.json({error:"INVALID"},400);
    try{const input=readFolderMove(readDocumentJson(await c.req.text()));
      if(input.id!==id||input.kind!==kind)return c.json({error:"INVALID"},422);
      const placement=store.moveWorkToFolder(input,visible);
      return placement?c.json({library,placement}):c.json({error:"NOT_FOUND"},404);
    }catch(e){return failure(c,e);}
  });
  return r;
}
