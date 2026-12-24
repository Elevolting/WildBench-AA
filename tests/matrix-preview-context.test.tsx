import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { framePresets } from "../src/shared/figure-frame";
import { withFigureFrame } from "../src/shared/figure-style";
import { defaultMatrixAppearance, type MatrixDraft } from "../src/shared/matrix-document";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import { matrixCanvasTapStayed, matrixPreviewPropertyScope, type MatrixPreviewProperties } from "../src/app/builder/studio/_matrix/matrix-preview-context";
import { MatrixCanvasSelect } from "../src/app/builder/studio/_matrix/matrix-canvas-selection";
import { MatrixTablePreview } from "../src/app/builder/studio/_matrix/studio-matrix-table-preview";
import { useMatrixVisuals } from "../src/app/builder/studio/_matrix/studio-matrix-visuals";
import { nativeTableCopyFixture } from "./m17-native-table-copy-fixtures";

const base=defaultMatrixPresentation("table");
function plain():MatrixDraft {
  const source=nativeTableCopyFixture("group");
  return {presetId:"custom-saved",columnIds:["column-first","column-second"],rowIds:["row-one","row-two","row-hidden"],
    weights:[0,0],sortByWeighted:false,appearance:defaultMatrixAppearance,presentation:base,spec:{...source,kind:"matrix"}};
}
function Preview({draft,sample,properties}:{draft:MatrixDraft;sample?:boolean;properties?:MatrixPreviewProperties}){
  return <MatrixTablePreview visuals={useMatrixVisuals(draft,base,{})} sample={sample} properties={properties}/>;
}

test("matrix preview focus derives the requested exact visible column, not a reordering position or an original protected work",()=>{
  const draft=plain(), target={kind:"column",columnId:"column-second"} as const;
  const same=matrixPreviewPropertyScope(draft,base,target)!;
  assert.equal(same.label,"有效时窗");
  if(same.focus.kind!=="column")throw new Error("expected column");
  assert.ok(same.focus.rankKey.includes("column-second"));
  const reordered={...draft,columnIds:[...draft.columnIds!].reverse(),spec:{...draft.spec,measures:[...draft.spec.measures].reverse()}};
  assert.deepEqual(matrixPreviewPropertyScope(reordered,base,target),same);
  const hidden={...base,figureStyle:withFigureFrame(undefined,{...framePresets[0].frame,rankColumns:[{key:same.focus.rankKey,hidden:true}]})};
  assert.equal(matrixPreviewPropertyScope(draft,hidden,target),null);
  assert.equal(matrixPreviewPropertyScope({...draft,columnIds:["column-first","column-first"]},base,target),null);
  assert.equal(matrixPreviewPropertyScope({...draft,spec:{...draft.spec,kind:"baseline"}},base,{kind:"table"}),null);
  assert.equal(matrixPreviewPropertyScope(draft,{...base,viewMode:"radar"},{kind:"table"}),null);
});

test("ordinary matrix preview renders keyboard targets without changing raw labels, and inspector sample remains non-interactive",()=>{
  const draft=plain(),snapshot=JSON.stringify(draft);
  const properties={open:()=>assert.fail("SSR must not activate a property"),selected:{kind:"column",columnId:"column-second"}} as const;
  const live=renderToStaticMarkup(<Preview draft={draft} properties={properties}/>);
  assert.match(live,/aria-label="模型 \/ 配置 · 选择整张数值表属性"/);
  assert.match(live,/id="studio-matrix-table-properties"/);
  assert.match(live,/data-testid="studio-matrix-column-properties-column-second"/);
  assert.match(live,/aria-label="选择指标列属性：有效时窗" aria-pressed="true">有效时窗<\/button>/);
  assert.match(live,/aria-label="选择指标列属性：原始等待" aria-pressed="false">原始等待<\/button>/);
  assert.ok(live.includes(">0<")&&live.includes(">—<"));
  const sample=renderToStaticMarkup(<Preview draft={draft} properties={properties} sample/>);
  assert.doesNotMatch(sample,/studio-matrix-(table|column)-properties/);
  assert.ok(!sample.includes("选择整张数值表属性")&&!sample.includes("选择指标列属性"));
  assert.ok(sample.includes("有效时窗")&&sample.includes(">—<"));
  assert.equal(JSON.stringify(draft),snapshot);
});

test("only ordinary table paper opts into canvas selection and the keyboard control is excluded from export",()=>{
  const draft=plain(),target={kind:"canvas"} as const;
  assert.deepEqual(matrixPreviewPropertyScope(draft,base,target),{label:"成品画布",focus:{kind:"canvas"}});
  assert.equal(matrixPreviewPropertyScope({...draft,spec:{...draft.spec,kind:"baseline"}},base,target),null);
  assert.equal(matrixPreviewPropertyScope(draft,{...base,viewMode:"radar"},target),null);
  const props:MatrixPreviewProperties={open:()=>assert.fail("SSR cannot activate a property"),selected:target};
  const live=renderToStaticMarkup(<MatrixCanvasSelect properties={props} buttonRef={{current:null}}/>);
  assert.match(live,/data-export-exclude="true"><button type="button"[^>]*aria-pressed="true">选择画布属性<\/button>/);
  assert.equal(renderToStaticMarkup(<MatrixCanvasSelect buttonRef={{current:null}}/>),"");
  assert.equal(matrixCanvasTapStayed({id:1,x:0,y:0},{id:1,x:5,y:6}),true);
  assert.equal(matrixCanvasTapStayed({id:1,x:0,y:0},{id:1,x:6,y:6}),false);
  assert.equal(matrixCanvasTapStayed({id:1,x:0,y:0},{id:2,x:0,y:0}),false);
});
