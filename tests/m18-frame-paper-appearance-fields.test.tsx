import assert from "node:assert/strict";
import {test} from "node:test";
import {isValidElement, type ComponentProps} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {FramePaperAppearanceFields,hasInvalidFrameNumber} from "../src/app/builder/frame-paper-appearance-fields";
import {frameLimits,framePresets,type FigureFrame} from "../src/shared/figure-frame";
import {updateFrameField} from "../src/app/builder/figure-frame-draft";

type Props=ComponentProps<typeof FramePaperAppearanceFields>;
const noEdit=()=>{throw new Error("render must not edit");};
const base:Props={id:"paper-proof",draft:framePresets[0].frame,numberText:{},recordNumberText:noEdit,change:noEdit};
type Control={children?:unknown;name?:string;"aria-label"?:string;onChange?:(input:unknown)=>void;onClick?:()=>void;disabled?:boolean};
function controls(node:unknown):Control[] {
  if(Array.isArray(node))return node.flatMap(controls);
  return isValidElement<Control>(node)?[node.props,...controls(node.props.children)]:[];
}

test("four authored frame presets retain explicit control ids; invalid original text stays visible and linked, while zero is valid",()=>{
  for(const {frame} of framePresets){
    const markup=renderToStaticMarkup(<FramePaperAppearanceFields {...base} draft={frame} numberText={{padding:"",gap:"0",borderWidth:"13"}}/>);
    assert.deepEqual([...markup.matchAll(/id="paper-proof-([^"]+)"[^>]*role="combobox"|role="combobox"[^>]*id="paper-proof-([^"]+)"/g)].map(m=>m[1]??m[2]),["title","subtitle","watermark","source","legend"]);
    const inputs=[...markup.matchAll(/<input\b[^>]*>/g)].map(m=>m[0]);
    assert.deepEqual(inputs.map(s=>s.match(/name="([^"]+)"/)?.[1]).filter(Boolean),["padding","gap","plotHeight","borderWidth","radius"]);
    for(const [k,v] of [["padding",""],["borderWidth","13"]]){
      const input=inputs.find(s=>s.includes('name="'+k+'"'))!;
      assert.ok(input.includes('aria-invalid="true"')&&input.includes('aria-describedby="paper-proof-'+k+'-range"')&&input.includes('value="'+v+'"'));
      assert.ok(markup.includes('<small id="paper-proof-'+k+'-range">'));
    }
    assert.ok(!inputs.find(s=>s.includes('name="gap"'))!.includes("aria-invalid"));
    assert.ok(!hasInvalidFrameNumber({gap:"0"})&&hasInvalidFrameNumber({padding:""}));
  }
});

test("thirteen paper controls route only explicit edits; numeric keyboard input records raw first and changes only valid values",()=>{
  let draft:FigureFrame={...framePresets[0].frame,tableOnly:true,rowEmphasis:[{key:"synthetic",bold:true}],rankOrder:["乙","甲"]};
  const original=draft,bytes=JSON.stringify(original),events:unknown[][]=[];
  const nodes=controls(FramePaperAppearanceFields({...base,draft,recordNumberText:(k,v)=>events.push(["raw",k,v]),
    change:(k,v)=>{events.push(["change",k,v]);draft=updateFrameField(draft,k,v);}}));
  const hit=(key:string)=>{const matches=nodes.filter(p=>p["aria-label"]===key||p.name===key||p.children===key);assert.equal(matches.length,1,key);return matches[0];};
  const expected:unknown[][]=[];
  for(const [label,key,value] of [["标题层级","title","large"],["副标题层级","subtitle","hidden"],["水印位置","watermark","bottom"],["来源位置","source","hidden"],["图例位置","legend","auto"]]){
    hit(label).onChange!(value);expected.push(["change",key,value]);
  }
  for(const key of Object.keys(frameLimits) as (keyof typeof frameLimits)[]){
    const max=frameLimits[key][1];
    for(const raw of ["","0",String(max),String(max+1),"1.5"]){
      hit(key).onChange!({currentTarget:{value:raw}});expected.push(["raw",key,raw]);
      if(raw==="0"||raw===String(max))expected.push(["change",key,Number(raw)]);
    }
  }
  hit("边框颜色").onChange!({currentTarget:{value:"#116688"}});expected.push(["change","borderColor","#116688"]);
  hit("纸张颜色").onChange!({currentTarget:{value:"#eeeeee"}});expected.push(["change","background","#eeeeee"]);
  assert.equal(hit("沿用作品底色").disabled,true);
  const reset=controls(FramePaperAppearanceFields({...base,draft,change:(k,v)=>events.push(["change",k,v])})).find(p=>p.children==="沿用作品底色")!;
  assert.equal(reset.disabled,false);reset.onClick!();expected.push(["change","background","auto"]);
  assert.deepEqual(events,expected);assert.equal(JSON.stringify(original),bytes);assert.equal(draft.tableOnly,undefined);
  assert.deepEqual(draft.rowEmphasis,original.rowEmphasis);assert.deepEqual(draft.rankOrder,["乙","甲"]);
});
