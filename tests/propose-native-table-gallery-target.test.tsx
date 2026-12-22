import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ChartChoices } from "../src/app/builder/chart-library/chart-preview";
import { MetricView } from "../src/app/builder/chart-library/metric-views";
import { PersonalityView } from "../src/app/builder/chart-library/personality-views";
import { RankView } from "../src/app/builder/chart-library/rank-view";
import { proposeNativeTableGalleryTarget, type NewNativeTableRequest } from "../src/app/builder/studio/_matrix/propose-native-table-gallery-target";
import { readChartDocument } from "../src/shared/charts/chart-document";
import { defaultMatrixAppearance, readMatrixFile, serializeMatrixFile, type MatrixDraft } from "../src/shared/matrix-document";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import { nativeTableCopyFixture, type NativeTableCopyKind } from "./m17-native-table-copy-fixtures";

const colors=["#673abb","#285c53","#1a4282"];
function source(kind:NativeTableCopyKind):MatrixDraft {
  const visual=nativeTableCopyFixture(kind);
  return readMatrixFile(serializeMatrixFile({presetId:"custom-saved",rowIds:visual.rows.map((_,i)=>"stable-private-row-"+i),
    columnIds:visual.measures.map((_,i)=>"stable-private-column-"+i),weights:visual.measures.map(()=>50),sortByWeighted:true,
    appearance:defaultMatrixAppearance,artwork:{logos:[],entries:[]},presentation:defaultMatrixPresentation(kind==="radar"?"radar":"table"),
    spec:{...visual,kind:"matrix"}}));
}
function chosen(matrix:MatrixDraft){
  return {rows:[...matrix.rowIds!].reverse(),columns:[...matrix.columnIds!].reverse()};
}

test("new native category and share are strict old-reader files, not private reconstruction or weighted/fabricated proportions",()=>{
  const a=source("category"), aBefore=serializeMatrixFile(a);
  const category=proposeNativeTableGalleryTarget(a,{kind:"category",...chosen(a)});
  assert.equal(category.status,"prepared-new-native-only");
  assert.equal(category.spec.kind,"category");
  assert.deepEqual(category.spec.rows.map(r=>[r.sourceObservation,r.values[0]]),[[11,0],[12,14],[13,null]]);
  assert.deepEqual(category.spec.measures.map(m=>[m.unit,m.better]),[["ms","lower"]]);
  assert.equal(serializeMatrixFile(a),aBefore);
  assert.ok(!category.document.includes("stable-private-")&&!category.document.includes("weights"));
  assert.match(category.notice,/重新排名.*零值保留/);

  const s=source("share");
  const share=proposeNativeTableGalleryTarget(s,{kind:"share",...chosen(s)});
  assert.deepEqual(share.spec.rows.map(r=>r.values),[[0,0],[null,8],[2,6]]);
  assert.ok(share.spec.measures.every(m=>m.unit==="ms"&&m.componentOf==="总耗时"));
  assert.equal(readChartDocument(share.document).appearance.showRegisteredAxisUnits,true);
  const html=renderToStaticMarkup(<MetricView spec={share.spec} rowColors={colors}/>);
  assert.ok(html.includes("0（无占比）")&&html.includes("成分缺失")&&html.includes("25%")&&html.includes("75%"));
  assert.ok(!share.document.includes("25%")&&!share.document.includes("75%"));
  const invalid=structuredClone(s);invalid.spec.measures[1].componentOf="不同总量";
  assert.throws(()=>proposeNativeTableGalleryTarget(invalid,{kind:"share",...chosen(invalid)}),/相同的总量/);
  invalid.spec.measures[1].componentOf="总耗时";delete invalid.spec.measures[0].unit;
  assert.throws(()=>proposeNativeTableGalleryTarget(invalid,{kind:"share",...chosen(invalid)}),/登记明确的单位/);
});

test("legacy radar remains common raw axis; explicit acknowledgement cannot backdoor mixed units, non-linear values or hidden data",()=>{
  const radar=source("radar");
  assert.throws(()=>proposeNativeTableGalleryTarget(radar,{kind:"radar",...chosen(radar)} as unknown as NewNativeTableRequest),/图库雷达.+不同/);
  const request={kind:"radar",confirmedScale:"original-common-axis",...chosen(radar)} as const;
  const plan=proposeNativeTableGalleryTarget(radar,request);
  assert.deepEqual(readChartDocument(plan.document).spec,plan.spec);
  assert.deepEqual(plan.spec.rows.map(r=>r.values),[[0,8,12],[2,null,9],[1,3,16]]);
  assert.equal(plan.spec.measures[0].better,"lower");
  assert.match(plan.notice,/原值共同尺度.*不沿用 Studio/);
  for(const mutate of [
    (m:MatrixDraft)=>{m.spec.measures[1].unit="ms";},
    (m:MatrixDraft)=>{m.spec.measures[1].reversed=true;},
    (m:MatrixDraft)=>{m.spec.rows[0].values[0]=-1;},
  ]){
    const unsafe=structuredClone(radar);mutate(unsafe);
    assert.throws(()=>proposeNativeTableGalleryTarget(unsafe,request),/正向线性的非负/);
  }
  const restricted=structuredClone(radar);
  restricted.appearance.participation={0:[1,2]};
  assert.throws(()=>proposeNativeTableGalleryTarget(restricted,request),/参评已排除/);
  const hidden=source("group");
  assert.throws(()=>proposeNativeTableGalleryTarget(hidden,{kind:"matrix",...chosen(hidden)}),/隐藏/);
});

test("new heatmap displays only derived color over raw cells; capability ranks obey original directions, tied zero and missing",()=>{
  const h=source("heatmap");
  const heat=proposeNativeTableGalleryTarget(h,{kind:"heatmap",...chosen(h)});
  const preview=renderToStaticMarkup(<PersonalityView spec={heat.spec}/>);
  assert.ok(preview.includes("原值 0")&&preview.includes("缺测")&&preview.includes("归一化"));
  assert.deepEqual(heat.spec.rows.map(row=>row.values),[[0,80],[14,null],[5,55]]);
  assert.match(heat.notice,/不表示优劣/);
  h.spec.rows[1].values[0]=0;h.spec.rows[2].values[1]=80;
  const rank=proposeNativeTableGalleryTarget(h,{kind:"matrix",...chosen(h)});
  assert.deepEqual(rank.sourceRowIds,h.rowIds);
  const board=renderToStaticMarkup(<ChartChoices.Provider value={{mismatch:false,values:{mode:"table"},change:()=>{}}}>
    <RankView spec={rank.spec} rowColors={colors}/>
  </ChartChoices.Provider>);
  assert.equal((board.match(/>#1<\/b>/g)??[]).length,4);
  assert.equal((board.match(/>#3<\/b>/g)??[]).length,1);
  assert.match(board,/>—<\/td>/);
  h.spec.measures[1].role="sample-count";
  assert.throws(()=>proposeNativeTableGalleryTarget(h,{kind:"matrix",...chosen(h)}),/不以样本数或不确定性排行/);
});
