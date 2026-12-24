import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { restore, WorkStore } from "../src/backend/work-library/store";
import { makePersonalityRawMatrixWork, personalityRawPrivateView, projectPublicPersonalityRawSpec,
  readPersonalityRawMatrixWork, setPersonalityRawCell, writePersonalityRawMatrixWork, type PersonalityRawMatrixWork }
  from "../src/shared/charts/personality-raw-matrix-work";
import { intervalMatrixWorkHeader } from "../src/shared/matrix-interval-work";
import { personalityGalleryTargetInput, personalityGalleryTokens, personalityMatrixWorkMode } from "../src/shared/matrix-personality-work";
import { itemsRoute, readPortable, type Item } from "../src/shared/work-items";
import { sampleHeaders } from "../src/shared/work-library";

const sourceId = "private-native-personality-synthetic";
const native = {
  kind: "trait-elo", title: "同名两端·合成作者", description: "作者只记录原 Elo。", source: "合成说明", referenceUrl: "#",
  measures: ["已登记 Elo 甲", "已登记 Elo 乙"].map(label => ({ label, format: "number", better: "higher", scale: "linear",
    reversed: false, unit: "Elo" })),
  rows: [[0,null],[0,20],[12,5]].map(values => ({ name:"同名", provider:"合成厂", group:"原池",values })),
};
const raw = "\uFEFF" + JSON.stringify(native, null, 2);
const tokens = (doc: PersonalityRawMatrixWork) => personalityGalleryTokens(createHash("sha256")
  .update(personalityGalleryTargetInput(doc)).digest("hex"));
const wire = writePersonalityRawMatrixWork;
const build = { version: "test", buildId: "personality-m17-route" };
type Receipt = { snapshot: Item; replayed: boolean };

test("real SQLite/Hono personality v1 authenticates full original pool and ordered private view; updates, receipts and exact historical undo", async t => {
  const dir = mkdtempSync(join(tmpdir(), "m17-personality-matrix-"));
  let store: WorkStore | undefined = new WorkStore(dir);
  t.after(() => { store?.close(); rmSync(dir, { recursive: true, force: true }); });
  let app = createApi(build, store);
  const library = libraryIdentity(store).id, joined = { ...sampleHeaders, "X-WildBench-Library": library };
  const mode = { ...joined, [intervalMatrixWorkHeader]: personalityMatrixWorkMode };
  const address = (id: string, suffix = "") => "http://127.0.0.1" + itemsRoute + (id ? "/" + id : "") + suffix;
  const get = (id: string, suffix = "", headers: Record<string,string> = mode, api = app) => api.request(address(id,suffix),{headers});
  const post = (method: "PUT"|"POST", id: string, suffix: string, body: object, headers: Record<string,string> = mode, api = app) =>
    api.request(address(id,suffix),{method,headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify(body)});
  const save = (id: string, doc: string, baseVersion: number, operationId: string, headers: Record<string,string> = mode,
    kind: Item["body"]["kind"] = "matrix", sidecar: object = {}) =>
    post("PUT",id,"",{baseVersion,operationId,body:{id,kind,document:doc,...sidecar}},headers);
  const check = async (response: Response, status: number, error: string) => {
    const result = await response.json() as { error: string; current?: unknown };
    assert.equal(response.status,status,JSON.stringify(result));
    assert.equal(result.error,error);
    assert.equal(result.current ?? undefined,undefined);
    const body = JSON.stringify(result);
    for(const value of [native.title,sourceId,"rawSha256","firstRowId","secondRowId"]) assert.ok(!body.includes(value));
  };
  const conflict = (response: Response) => check(response,409,"PERSONALITY_MATRIX_SOURCE_CONFLICT");
  const original = { library, id:sourceId, version:1, raw };
  const chosen = { kind:"trait-elo", originalFirst:1,originalSecond:0 } as const;
  const first = await makePersonalityRawMatrixWork(original,chosen), originalText = wire(first);
  const { id, operationId } = tokens(first);
  const swapped = await makePersonalityRawMatrixWork(original,{...chosen,originalFirst:0,originalSecond:1});
  const editedText = setPersonalityRawCell(originalText, first.draft.rowIds![1], first.draft.columnIds![0], null);
  const edited = readPersonalityRawMatrixWork(editedText);
  assert.deepEqual(tokens(edited),tokens(first));
  assert.notDeepEqual(tokens(swapped),tokens(first));
  const submit = () => save(id,originalText,0,operationId);
  const anyFirst = (doc: PersonalityRawMatrixWork) => save(tokens(doc).id,wire(doc),0,tokens(doc).operationId);

  assert.equal((await save(sourceId,raw,0,"seed-original-personality",joined,"chart")).status,200);
  assert.equal(store.get(sourceId)?.body.document,raw);
  await check(await get(sourceId),404,"NOT_FOUND");
  await check(await save(id,originalText,0,operationId,sampleHeaders),403,"LIBRARY_REQUIRED");
  await check(await save(id,originalText,0,operationId,joined),403,"PRIVATE_PERSONALITY_WORK_REQUIRED");
  await check(await save(id,originalText,0,"ordinary-op-cannot-seed"),409,"OPERATION_CONFLICT");
  await conflict(await save(id,wire(swapped),0,operationId));
  await conflict(await save(id,editedText,0,operationId));
  await conflict(await save(id,originalText,0,operationId,mode,"matrix",{rawPrivateSidecar:true}));
  await conflict(await anyFirst(await makePersonalityRawMatrixWork({...original,raw:raw+" "},chosen)));
  const forged = structuredClone(first);
  forged.draft.spec.rows = [forged.draft.spec.rows[0],forged.draft.spec.rows[1]]; forged.draft.rowIds!.pop();
  await conflict(await anyFirst(forged));
  assert.equal(store.get(id),null);

  const created = await submit();
  assert.equal(created.status,200);
  const item = (await created.json() as Receipt).snapshot;
  assert.equal(item.version,1);
  assert.deepEqual(await (await get(id)).json(),item);
  assert.throws(()=>readPortable(JSON.stringify(item)),/不是 WildBench/);
  await check(await get(id,"",joined),403,"PRIVATE_PERSONALITY_WORK_REQUIRED");
  await check(await get(id,"/history",joined),403,"PRIVATE_PERSONALITY_WORK_REQUIRED");
  const receipt = { ...mode, "X-WildBench-Operation":operationId };
  await check(await get(id,"/receipt",{...joined,"X-WildBench-Operation":operationId}),403,"PRIVATE_PERSONALITY_WORK_REQUIRED");
  await check(await get(id,"/receipt",{...receipt,"X-WildBench-Receipt-Kind":"chart"}),400,"INVALID");
  assert.deepEqual(await (await get(id,"/receipt",receipt)).json(),{version:1,acceptedVersion:1});
  for(const suffix of ["/publications","/publications/1","/publications/1/reviews"]) await check(await get(id,suffix),404,"NOT_FOUND");
  await check(await post("POST",id,"/publications",{baseVersion:1}),409,"PRIVATE_PERSONALITY_PUBLICATION_UNSUPPORTED");
  await check(await get(id,"/history/1/compare/1",{...mode,"X-WildBench-Head-Version":"1"}),409,"PRIVATE_PERSONALITY_COMPARISON_UNSUPPORTED");
  const summaries = async (headers:Record<string,string>) => (await get("","",headers)).json() as Promise<{items:{id:string;title:string;count:number}[]}>;
  assert.equal((await summaries(sampleHeaders)).items.some(o=>o.id===id),false);
  const visible=(await summaries(joined)).items.find(o=>o.id===id)!;
  assert.deepEqual([visible.title,visible.count],[native.title,3]);
  for(const marker of [sourceId,"rawSha256","firstRowId","secondRowId",first.draft.rowIds![0]]) assert.ok(!JSON.stringify(visible).includes(marker));

  assert.equal((await save(sourceId,JSON.stringify({...native,title:"原图第二版"}),1,"native-head-moved",joined,"chart")).status,200);
  await conflict(await anyFirst(swapped)); // new choice against old head
  const replay = await submit();
  assert.equal(replay.status,200);
  assert.deepEqual(await replay.json(),{snapshot:item,replayed:true});
  assert.deepEqual(store.history(id).map(row=>row.version),[1]);

  const update=await save(id,editedText,1,"edit-picked-stable-row");
  assert.equal(update.status,200);
  const revision=(await update.json() as Receipt).snapshot;
  assert.equal(revision.version,2);
  const saved=readPersonalityRawMatrixWork(revision.body.document);
  assert.deepEqual(saved.draft.spec.rows.map(row=>row.values),[[0,null],[null,20],[12,5]]);
  assert.deepEqual(personalityRawPrivateView(saved),chosen);
  assert.deepEqual(saved.draft.rowIds,first.draft.rowIds);
  assert.equal(saved.locallyEdited,true);
  assert.equal(saved.draft.spec.description,native.description);
  const publicSpec = JSON.stringify(projectPublicPersonalityRawSpec(saved));
  for(const marker of [sourceId,"rawSha256","firstRowId","secondRowId",first.draft.rowIds![0]]) assert.ok(!publicSpec.includes(marker));
  await conflict(await save(id,wire({...saved,view:swapped.view}),2,"no-private-rebind"));
  await conflict(await save(id,originalText,2,"no-marker-clear-by-put"));
  await check(await save(id,originalText,1,"old-head-should-not-leak"),409,"VERSION_CONFLICT");
  await check(await save(id,raw,2,"cannot-downgrade"),422,"INVALID");
  const recovered=await post("POST",id,"/recover",{baseVersion:2,targetVersion:1,operationId:"recover-authentic-revision"});
  assert.equal(recovered.status,200);
  const restored=(await recovered.json() as Receipt).snapshot;
  assert.equal(restored.version,3);
  assert.equal(restored.body.document,originalText);
  assert.equal((await (await get(id,"/receipt",receipt)).json() as {acceptedVersion:number}).acceptedVersion,1);

  const copy=join(dir,"another-library"); restore(store.backup(),copy);
  const other = new WorkStore(copy,{create:false});
  try {
    const another = libraryIdentity(other).id, api = createApi(build,other), foreign = {...mode,"X-WildBench-Library":another};
    assert.notEqual(another,library);
    for(const suffix of ["","/receipt","/history"]) {
      await check(await get(id,suffix,{...foreign,"X-WildBench-Operation":operationId},api),403,"PRIVATE_PERSONALITY_RESTORE_REQUIRED");
    }
    await check(await get(id,"/metadata",foreign,api),404,"NOT_FOUND");
    await check(await post("POST",id,"/recover",{baseVersion:3,targetVersion:1,operationId:"foreign-undo"},foreign,api),403,"PRIVATE_PERSONALITY_RESTORE_REQUIRED");
    assert.deepEqual(other.history(id).map(row=>row.version),[3,2,1]);
  } finally { other.close(); }

  store.close(); store = undefined; store = new WorkStore(dir,{create:false}); app = createApi(build,store);
  assert.deepEqual(await (await get(id)).json(),restored);
  assert.deepEqual(store.history(id).map(row=>row.version),[3,2,1]);
});
