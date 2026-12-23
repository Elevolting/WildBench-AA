import { exactDecimalDifference, type DecimalDifference } from "../../../shared/charts/decimal-difference";
import type {GainOption,GainResult} from "../../../shared/participant-gain";
/** Display-only approximation from the same canonical decimal operands as
 * the absolute difference. Work in normalized significant digits so subnormal
 * ratios cannot silently become zero; do not alter the persisted numeric result. */
function relativeLabel(delta: DecimalDifference, baseline: number): string {
  if(delta.coefficient===BigInt(0))return "0%";
  const denominator=exactDecimalDifference(0,baseline);
  const a=(delta.coefficient<BigInt(0)?-delta.coefficient:delta.coefficient).toString();
  const b=denominator.coefficient.toString();
  const leading=(digits:string)=>Number(digits[0]+"."+digits.slice(1,16));
  let exponent=a.length-b.length-delta.scale+denominator.scale+2;
  let mantissa=leading(a)/leading(b);
  if(mantissa<1){mantissa*=10;exponent--;}
  if(mantissa>=10){mantissa/=10;exponent++;}
  let rounded=Number(mantissa.toPrecision(12));
  if(rounded>=10){rounded/=10;exponent++;}
  const magnitude=exponent < -6 || exponent >= 21 ? `${rounded}e${exponent>=0?"+":""}${exponent}` : String(Number(`${rounded}e${exponent}`));
  return "约 "+(delta.coefficient>BigInt(0)?"+":"-")+magnitude+"%";
}
export function GainFigure({title,left,right,result}:{title:string;left:GainOption;right:GainOption;result:GainResult}){
  // Display canonical authored endpoint subtraction without changing the legacy
  // numeric result, immutable source binding or stored author declarations.
  const exact=exactDecimalDifference(result.baseline,result.combination);
  const delta=(exact.coefficient>BigInt(0)?"+":"")+exact.text;
  const relative=result.relativePercent===null ? (result.baseline===0?"基线为 0，不作除法，只给绝对差。":"不报告相对变化。")
    : relativeLabel(exact,result.baseline);
  const lo=Math.min(0,result.baseline,result.combination),hi=Math.max(0,result.baseline,result.combination);
  const scale=(n:number)=>lo===hi?190:12+(n-lo)/(hi-lo)*356,x0=scale(0);
  return <figure aria-label="单项与组合增益图" style={{margin:"1rem 0",overflowWrap:"anywhere"}}>
    <figcaption><strong>{title}</strong> · {left.metric}{result.unit?" · "+(result.unit==="百分点"?"%":result.unit):""}</figcaption>
    <svg role="img" viewBox="0 0 380 88" style={{width:"100%",maxWidth:"44rem",height:"auto"}}><title>{title+"：单项 "+result.baseline+"，组合 "+result.combination+"，差 "+delta+" "+result.unit+"。"}</title>
      <line x1={x0} x2={x0} y1="6" y2="82" stroke="currentColor" strokeWidth="1"/>
      {[result.baseline,result.combination].map((n,i)=>{const x=scale(n),y=12+i*36;return <g key={i} data-gain-side={i?"combination":"baseline"}>
        <rect x={Math.min(x0,x)} y={y} width={Math.abs(x-x0)} height="24" fill={i?"#39775d":"#52769a"}/>
        {n===0&&<circle cx={x0} cy={y+12} r="4" fill="none" stroke="currentColor" strokeWidth="2"/>}</g>;})}
    </svg>
    <dl><dt>上 · 单项</dt><dd>{left.name} · {left.caption}：{result.baseline}</dd><dt>下 · 组合</dt><dd>{right.name} · {right.caption}：{result.combination}</dd>
      <dt>组合减单项</dt><dd>{delta} {result.unit}（{result.judgement==="better"?"改善":result.judgement==="worse"?"变差":"持平"}；{result.better==="higher"?"越高越好":"越低越好"}）</dd>
      <dt>相对变化</dt><dd>{relative}</dd></dl>
    <p>这是两条作者逐项登记同口径的实际记录之差，未经独立测量核验；只比较整体配置，不把差值归因于某一成员。</p>
  </figure>;
}
