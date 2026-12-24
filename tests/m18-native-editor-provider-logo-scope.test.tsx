import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ChartVisualEditor } from "../src/app/builder/chart-library/chart-visual-editor";
import { chartExamples } from "../src/app/builder/chart-library/examples";
import type { ProviderLogoWrites } from "../src/app/builder/use-provider-logo-writes";
import { isNativeObservationSpec } from "../src/shared/charts/native-observation-order";

const noAction=():never=>{throw new Error("opening this editor must not edit works or shared branding");};
const writes:ProviderLogoWrites={pending:false,status:null,upload:noAction,remove:noAction,dismiss:noAction,pendingSaves:()=>[]};

test("raw-data paper edits keep the row provider picker but not an immediate shared logo write",()=>{
  const native=chartExamples.filter(e=>isNativeObservationSpec(e.spec));assert.equal(native.length,4);
  for(const {spec} of native){
    const html=renderToStaticMarkup(<ChartVisualEditor spec={spec} active onApply={noAction}
      onClose={noAction} onDraftChange={noAction} logoWrites={writes}/>);
    assert.match(html,/本图成品不嵌入厂商 Logo/);
    assert.match(html,/id="chart-editor-provider-0"/);assert.match(html,/id="chart-editor-provider-0-picker"/);
    assert.doesNotMatch(html,/aria-label="(?:上传|重置) [^"]+ Logo"/);
    assert.match(html,/id="library-visual-cancel"/);assert.match(html,/id="library-visual-apply"/);
  }
});
test("legacy chart editors retain their existing explicit logo controls",()=>{
  for(const kind of ["column","scatter"] as const){const spec=chartExamples.find(e=>e.spec.kind===kind)!.spec;
    const html=renderToStaticMarkup(<ChartVisualEditor spec={spec} active onApply={noAction}
      onClose={noAction} onDraftChange={noAction} logoWrites={writes}/>);
    assert.match(html,/自定义厂商 Logo/);assert.match(html,/aria-label="上传 [^"]+ Logo"/);
    assert.doesNotMatch(html,/native-chart-provider-logo-scope/);
  }
});
