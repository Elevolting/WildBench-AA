import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ComponentProps } from "react";
import { ModelLibraryDetails } from "../src/app/builder/_catalog/model-library-details";

test("member selection displays description, variant and source but mounts no shared catalog settings; ordinary picker keeps existing controls",()=>{
  type P=ComponentProps<typeof ModelLibraryDetails>;
  let writes=0,selection:unknown;
  const model={id:"fixture:member-max",name:"合成对象 (max)",provider:"合成厂商",details:{purpose:"合成用途",description:"合成简介",version:"合成v1",sourceUrl:"https://example.invalid/fixture-only"}};
  const parent={...model,id:"fixture:family",family:{base:undefined,variants:[model]}};
  const props={card:{model:parent,category:"language",categoryLabel:"语言模型"},removed:false,variantId:model.id,onVariant:()=>{},onBack:()=>{},onEdit:()=>{writes++;},
    onSelect:(m:unknown,origin:unknown)=>{selection=[m,origin];},settings:{colors:{},descriptions:{},error:""},
    guard:{leave:(fn:()=>void)=>fn(),formRef:{current:null},colorRef:{current:null},leaveForm:(fn:()=>void)=>fn()}} as unknown as P;
  const safe=renderToStaticMarkup(<ModelLibraryDetails {...props} participantOnly />);
  for(const value of ["合成用途","合成简介","合成v1","example.invalid","studio-model-library-detail-use"])assert.ok(safe.includes(value),value);
  for(const control of ["description-edit","description-save","detail-color-save","detail-color-reset","detail-edit"])assert.ok(!safe.includes('id="studio-model-library-'+control+'"'),control);
  const classic=renderToStaticMarkup(<ModelLibraryDetails {...props} />);
  assert.match(classic,/id="studio-model-library-description-edit"/);assert.match(classic,/id="studio-model-library-detail-color-save"/);
  assert.equal(writes,0);assert.equal(selection,undefined);
});
