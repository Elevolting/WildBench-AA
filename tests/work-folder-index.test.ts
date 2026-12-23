import assert from "node:assert/strict";
import {test} from "node:test";
import {readFolderIndex,type FolderCatalogHead} from "../src/shared/work-folders";
const lib="sample-A",folder={id:"canonical-folder",name:"项目"};
const heads:FolderCatalogHead[]=[
 {id:"A",kind:"ranking",version:3,trashed:false},{id:"B",kind:"chart",version:2,trashed:false},{id:"T",kind:"matrix",version:2,trashed:true}];
const a={id:"A",kind:"ranking",baseVersion:3,folderId:folder.id,assignmentVersion:1},
  b={id:"B",kind:"chart",baseVersion:2,folderId:null,assignmentVersion:2};
const index={library:lib,protocol:"wildbench-folder-placements-v1",schema:11,complete:true,folders:[folder],placements:[b,a]};
test("folder filter joins a complete catalog snapshot by id/kind/version, never name or omission",()=>{
 const v=readFolderIndex(index,heads,lib);
 assert.equal(v.schema,11);assert.deepEqual(v.folders,[folder]);assert.equal(v.placements.size,2);
 assert.deepEqual(v.placements.get("A"),a);assert.deepEqual(v.placements.get("B"),b);assert.equal(v.placements.get("T"),undefined);
 const invalid=(next:unknown,works:FolderCatalogHead[]=heads)=>assert.throws(()=>readFolderIndex(next,works,lib),{code:"INVALID"});
 for(const broken of [{...index,complete:false},{...index,library:"other"},{...index,folders:[]},
  {...index,placements:[a]},{...index,placements:[b,b]},{...index,placements:[a,{...b,id:"T"}]},
  {...index,placements:[{...a,kind:"asset"},b]},{...index,placements:[{...a,baseVersion:4},b]},
  {...index,placements:[a,{...b,title:"unexpected"}]},{...index,placements:[{...a,assignmentVersion:0},b]}])invalid(broken);
 invalid(index,[...heads,heads[0]]);invalid(index,[...heads,{...heads[0],id:"later"}]);
 invalid({...index,schema:5,folders:[],placements:[{...a,folderId:null},b]});
});
test("pre-folder library has explicit null and version zero without an upgrade",()=>{
 const placements=[{...a,folderId:null,assignmentVersion:0},{...b,assignmentVersion:0}];
 assert.deepEqual([...readFolderIndex({...index,schema:5,folders:[],placements},heads,lib).placements.values()],placements);
});
