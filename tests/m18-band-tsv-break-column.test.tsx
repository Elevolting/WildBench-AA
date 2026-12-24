import assert from "node:assert/strict";
import {test} from "node:test";
import {renderToStaticMarkup} from "react-dom/server";
import {parseBandObservationTable,parseObservationTable,bandColumns,bandPasteAppendIssue,histogramColumns,bulletColumns,bubbleColumns} from "../src/shared/charts/native-observation-table";
import {bandProjection} from "../src/shared/charts/band-line";
import {readChartDocument,serializeChartDocument} from "../src/shared/charts/chart-document";
import {nativeObservationScene} from "../src/shared/charts/native-observation-svg";
import {nativeVectorPrintPages} from "../src/shared/charts/native-vector-pagination";
import {BandLineView} from "../src/app/builder/chart-library/band-line-view";
const header="名称\t厂商\tX 值\t下界\t中值\t上界",h7=header+"\t此前断开";
const lines=["同名\t合成\t2\t0\t1\t2","同名\t合成\t0\t0\t1\t2","同名\t合成\t1\t1\t2\t3","同名\t合成\t3\t\t0\t1"];
const yesNo=lines.map((s,i)=>s+"\t"+(i===2?"是":"否"));
test("only a fully named seventh band-line TSV field expresses an explicit break; legacy six-column shape is unchanged",()=>{
  const old=parseObservationTable([header,...lines].join("\n"),bandColumns);
  for (const text of [lines.join("\n"),[header,...lines].join("\n")])assert.deepEqual(parseBandObservationTable(text,false),old);
  assert.ok(old.every(r=>!Object.hasOwn(r,"breakBefore")));
  const row=parseBandObservationTable("\uFEFF"+[h7,...yesNo].join("\r\n")+"\r\n",false);
  assert.deepEqual(row.map(r=>r.breakBefore),[false,false,true,false]);
  assert.deepEqual(row.map(({name,provider,values})=>({name,provider,values})),old);
  assert.deepEqual(row[3].values,[3,null,0,1]);assert.match(bandPasteAppendIssue(row,[{x:0}])!,/不能追加/);
  assert.equal(bandPasteAppendIssue(row,[{x:5}]),undefined);
  const axis={label:"测量",format:"number",scale:"linear",better:"lower",reversed:false,unit:"ms"};
  const doc=readChartDocument(JSON.stringify({kind:"band-line",title:"合成",description:"重采样",source:"合成",referenceUrl:"#",x:axis,measure:axis,rows:row.map(({values,...r},i)=>({...r,id:"r"+i,x:values[0],low:values[1],value:values[2],high:values[3]}))}));
  const original=serializeChartDocument(doc),spec=readChartDocument(original).spec;
  if(spec.kind!=="band-line")throw Error("band required");
  assert.deepEqual(spec.rows.map(r=>r.breakBefore),[false,false,true,false]);
  assert.deepEqual(spec.rows.map(r=>r.x),[2,0,1,3]);
  const pr=bandProjection(spec.rows,false,false),id=(ss:{id:string}[][])=>ss.map(seg=>seg.map(v=>v.id));
  assert.deepEqual(id(pr.lines),[["r1"],["r2","r0","r3"]]);
  assert.deepEqual(id(pr.bands),[["r1"],["r2","r0"]]);
  const html=renderToStaticMarkup(<BandLineView spec={spec}/>),svg=nativeObservationScene(spec),print=nativeVectorPrintPages(svg).map(p=>p.markup).join("");
  for(const s of [html,svg.markup,print]){const polylines=[...s.matchAll(/<polyline\s+points="([^"]+)"/g)];
    assert.equal(polylines.length,1);assert.equal(polylines[0][1].split(" ").length,3);}
  assert.equal(serializeChartDocument(doc),original);
});
test("extra, missing, malformed and headerless break fields fail as a whole; UTC validation and other native charts stay strict",()=>{
  const ok="同名\t合成\t0\t0\t1\t2";
  for(const text of [[header+"\t断点",ok+"\t是"],[header,ok+"\t是"],[ok+"\t是"],[h7,ok],[h7,ok+"\t是\t多余"],
    ...["","1","true"," 否","不确定","✓"].map(flag=>[h7,ok+"\t否",ok+"\t"+flag])]){
    assert.throws(()=>parseBandObservationTable(text.join("\n"),false));
  }
  const ext=[h7,...yesNo].join("\n");
  for(const cols of [histogramColumns,bulletColumns,bubbleColumns,bandColumns])assert.throws(()=>parseObservationTable(ext,cols));
  const utc=parseBandObservationTable(h7+"\n同名\t合成\t2024-02-29\t0\t\t2\t否",true);
  assert.deepEqual(utc[0].values,[Date.UTC(2024,1,29),0,null,2]);assert.equal(utc[0].breakBefore,false);
  assert.throws(()=>parseBandObservationTable(h7+"\n同名\t合成\t2023-02-29\t0\t\t2\t是",true),/UTC 日期/);
  assert.throws(()=>bandPasteAppendIssue(parseBandObservationTable(h7+"\n"+ok+"\t否\n"+ok+"\t是",false),[]),/X 相同/);
  assert.throws(()=>bandPasteAppendIssue(parseBandObservationTable(h7+"\n同名\t合成\t0\t4\t1\t2\t否",false),[]),/下界.*中值.*上界/);
});
