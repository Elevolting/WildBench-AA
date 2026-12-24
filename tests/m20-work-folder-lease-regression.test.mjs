// Actual hook and panel event callbacks under a controlled React commit boundary.
 // This test uses a synthetic fetch registry only; no browser or user's data.
import fs from "node:fs";
import p from "node:path";
import a from "node:assert/strict";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import {test} from "node:test";
import ts from "typescript";
const load=createRequire(import.meta.url),root=fileURLToPath(new URL("../",import.meta.url));
for(const ext of [".tsx",".ts"])load.extensions[ext]=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,resolveJsonModule:true,esModuleInterop:true,jsx:ts.JsxEmit.ReactJSX}}).outputText,f);
const pre=p.join(root,"src/app/builder/");
load.extensions['.css']=(m)=>m.exports=new Proxy({}, {get:(_,name)=>name==='__esModule'?false:String(name)});
const React=load('react');let ctx=null;const eq=(a,b)=>a&&b&&a.length===b.length&&a.every((v,i)=>Object.is(v,b[i]));
const context=()=>({slots:[],i:0,effects:[],layouts:[]});function renderIn(c,fn){ctx=c;c.i=0;c.effects=[];c.layouts=[];return fn()}
React.useState=initial=>{const c=ctx,i=c.i++;if(!(i in c.slots))c.slots[i]=typeof initial==='function'?initial():initial;return [c.slots[i],v=>c.slots[i]=typeof v==='function'?v(c.slots[i]):v]};
React.useRef=initial=>{const c=ctx,i=c.i++;if(!(i in c.slots))c.slots[i]={current:initial};return c.slots[i]};
React.useCallback=(fn,deps)=>{const c=ctx,i=c.i++,prev=c.slots[i];if(prev&&eq(prev.deps,deps))return prev.fn;c.slots[i]={fn,deps};return fn};
function queueEffect(queue,fn,deps){const c=ctx,i=c.i++,prev=c.slots[i];if(prev&&eq(prev.deps,deps))return;c[queue].push(()=>{prev?.cleanup?.();const cleanup=fn();c.slots[i]={deps,cleanup}})}
React.useEffect=(fn,deps)=>queueEffect('effects',fn,deps);
React.useLayoutEffect=(fn,deps)=>queueEffect('layouts',fn,deps);
React.useMemo=(fn,deps)=>{const c=ctx,i=c.i++,prev=c.slots[i];if(prev&&eq(prev.deps,deps))return prev.value;const value=fn();c.slots[i]={deps,value};return value};
function commit(c){const layouts=c.layouts,effects=c.effects;c.layouts=[];c.effects=[];layouts.forEach(fn=>fn());effects.forEach(fn=>fn())}
const {useWorkFolders:runFolders}=load(pre+'studio/use-work-folders.ts'),{WorkFoldersPanel:renderPanel}=load(pre+'studio/work-folders-panel.tsx'),{bindLibrary}=load(pre+'work-session-headers.ts'),{readFolderMove}=load(p.join(root,'src/shared/work-folders.ts'));
const store=new Map();globalThis.sessionStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};globalThis.window={confirm:()=>true};const delay=()=>new Promise(resolve=>setImmediate(resolve));
const entries=new Map(),calls=[];for(const library of ['lib-A','lib-B','late-A','late-B','aba-A','aba-B'])entries.set(library,{folder:null,assignmentVersion:0});
const target=l=>({id:'shared-work-id',version:1,title:l+' combination',kind:'ranking',updatedAt:'2026-12-24T00:00:00Z',count:2,trashed:false,lastOpened:null});
function rawFolder(lib){const e=entries.get(lib);return {library:lib,protocol:'wildbench-folder-placements-v1',complete:true,schema:11,folders:[{id:'shared-folder',name:'same cloned folder'}],placements:[{id:'shared-work-id',kind:'ranking',baseVersion:1,folderId:e.folder,assignmentVersion:e.assignmentVersion}]}}
let releaseLate;
globalThis.fetch=async(url,init)=>{const lib=init.headers['X-WildBench-Library'],method=init.method,body=init.body?JSON.parse(init.body):null;calls.push({lib,method,url,body});
 if(method==='GET')return new Response(JSON.stringify(rawFolder(lib)),{status:200});
 const r=readFolderMove(body),e=entries.get(lib);a.equal(r.id,'shared-work-id');a.equal(r.folderId,'shared-folder');a.equal(r.expectedAssignmentVersion,e.assignmentVersion);a.equal(r.baseVersion,1);
 if(lib==='late-A'){return new Promise(resolve=>{releaseLate=()=>{e.folder=r.folderId;e.assignmentVersion++;resolve(new Response(JSON.stringify({library:lib}),{status:200}))}})}
 e.folder=r.folderId;e.assignmentVersion++;return new Response(JSON.stringify({library:lib}),{status:200});
};
function flatten(el,out=[]){if(!el)return out;if(Array.isArray(el)){el.forEach(x=>flatten(x,out));return out}if(typeof el==='object'&&el.props){out.push(el);flatten(el.props.children,out)}return out};
const hk=context(),pk=context();const worksA=[target('lib-A')],worksB=[target('lib-B')];const hook=(c,l,w)=>renderIn(c,()=>runFolders(l,w));
function panel(c,folders,work){return flatten(renderIn(c,()=>renderPanel({index:folders.index,filter:'all',choose:()=>{},target:work,disabled:folders.busy,pending:folders.pending,create:n=>void folders.create(n),move:id=>{if(work)void folders.move(work,id)},verify:()=>void folders.verify(),abandon:folders.abandon,reason:folders.reason})))}
function text(x){return typeof x==='string'?x:Array.isArray(x)?x.map(text).join(''):x?.props?text(x.props.children):''}
function captureMove(folders,work,c){let view=panel(c,folders,work);view.find(n=>n.props['aria-label']==='移动到文件夹').props.onChange({target:{value:'folder:shared-folder'}});view=panel(c,folders,work);const button=view.find(n=>n.type==='button'&&text(n)==='移动所选作品');a.ok(button&&!button.props.disabled);return button.props.onClick}
test("a committed folder button cannot move a cloned stable ID into another library or visit", async()=>{
bindLibrary('lib-A');let fa=hook(hk,'lib-A',worksA);commit(hk);await delay();fa=hook(hk,'lib-A',worksA);commit(hk);a.ok(fa.index);const oldClick=captureMove(fa,worksA[0],pk);
bindLibrary('lib-B');const pendingB=hook(hk,'lib-B',worksB);a.equal(pendingB.index,undefined); // render has run, old UI not committed
a.equal(entries.get('lib-B').assignmentVersion,0);const preStale=calls.filter(c=>c.method==='POST').length;oldClick();await delay();a.equal(calls.filter(c=>c.method==='POST').length,preStale,'old committed A button must not dispatch to new uncommitted B');a.equal(entries.get('lib-B').folder,null);a.equal(entries.get('lib-A').folder,null);
commit(hk);await delay();let fb=hook(hk,'lib-B',worksB);commit(hk);a.ok(fb.index,'B commit/read must enable ordinary B operation');const bClick=captureMove(fb,worksB[0],context());bClick();await delay();await delay();const bWrites=calls.filter(c=>c.method==='POST');a.equal(bWrites.length,preStale+1);a.equal(bWrites.at(-1).lib,'lib-B');a.equal(entries.get('lib-B').folder,'shared-folder');a.equal(entries.get('lib-A').folder,null);
const abaHook=context(),abaPanel=context(),aw=[target('aba-A')];bindLibrary('aba-A');let av=hook(abaHook,'aba-A',aw);commit(abaHook);await delay();av=hook(abaHook,'aba-A',aw);commit(abaHook);a.ok(av.index);const oldVisit=captureMove(av,aw[0],abaPanel);bindLibrary('aba-B');bindLibrary('aba-A');const beforeABA=calls.filter(c=>c.method==='POST').length;oldVisit();await delay();a.equal(calls.filter(c=>c.method==='POST').length,beforeABA,'unpainted A-B-A must invalidate the old A lease');a.equal(entries.get('aba-A').folder,null);
const lateHook=context(),latePanel=context(),wa=[target('late-A')],wb=[target('late-B')];bindLibrary('late-A');let h=hook(lateHook,'late-A',wa);commit(lateHook);await delay();h=hook(lateHook,'late-A',wa);commit(lateHook);a.ok(h.index);const lateClick=captureMove(h,wa[0],latePanel);lateClick();await delay();a.ok(releaseLate);
bindLibrary('late-B');let b=hook(lateHook,'late-B',wb);commit(lateHook);await delay();b=hook(lateHook,'late-B',wb);commit(lateHook);a.ok(b.index);const callsBefore=calls.length,reasonBefore=b.reason;releaseLate();await delay();b=hook(lateHook,'late-B',wb);commit(lateHook);a.equal(calls.length,callsBefore);a.equal(b.reason,reasonBefore);a.equal(b.busy,false);a.equal(b.pending,undefined);a.equal(b.index.placements.get('shared-work-id').folderId,null);a.ok(store.has('wildbench.folder-intent.v1:late-A'));a.equal(entries.get('late-A').folder,'shared-folder');a.equal(entries.get('late-B').folder,null);
});
