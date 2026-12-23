import { participantSettingView } from "../../../shared/astra-standard-identity";
import { formatExactValue } from "../../../shared/charts/chart-spec";
import { nativeDisplayFormat, nativeFormatNotice } from "../../../shared/charts/native-unit-display";
import type { PublicComposition } from "../../../shared/public-participant";
import type { CombinationMatrixPublication } from "../../../shared/public-combination-matrix";
const formatLabel={number:"数值",usd:"美元样式",percent:"百分比样式",date:"日期"};
const modeLabel={solo:"单项",sequence:"顺序协作",router:"路由协作",parallel:"并行协作"};
const modeJoin={solo:"",sequence:" → ",router:" ／ ",parallel:" ＋ "};
export function publicCompositionCaption(composition:PublicComposition,name:string){
  return modeLabel[composition.mode]+(composition.displayName!==name?" · "+composition.displayName:"")+"："+composition.members.map(m=>
    [m.kind==="harness"?"Harness":"模型",m.name,m.role,m.version&&`版本 ${m.version}`,participantSettingView(m, "档位").caption,m.serviceTier&&`服务层 ${m.serviceTier}`].filter(Boolean).join(" · ")).join(modeJoin[composition.mode]);
}
/** Read-only public raw values: registered unit and participation are separate from
 * display aliases. No weighted score, derived gain, colour emphasis, or private source. */
export function MatrixPublicRoster({snapshot}:{snapshot:CombinationMatrixPublication}){
  const axes=snapshot.columns.map(col=>{const axis={format:col.format,unit:col.unit??undefined};
    const unknown=!col.unit&&(col.format==="usd"||col.format==="percent");
    return {format:unknown?"number" as const:nativeDisplayFormat(axis),notice:unknown?"未登记实际量纲，仅显示原数，不换算。":nativeFormatNotice(axis)};
  });
  return <section aria-label="组合原值矩阵公开快照内容" style={{minWidth:0,maxWidth:"100%",overflowWrap:"anywhere"}}>
    <h3>{snapshot.title}</h3>
    <p>作者登记原值，未经独立测量核验。{snapshot.rowOrder==="frozen-display"?"保留原稿显示顺序，未发布加权综合分。":"保留作者行序。"} 独立列名次按本列参评且有值的可见记录计算。</p>
    <div style={{overflowX:"auto",maxWidth:"100%"}}><table aria-label="公开参评配置原值">
      <thead><tr><th scope="col">参评配置</th>{snapshot.columns.map((col,index)=><th key={col.id} scope="col" style={{minWidth:100,textAlign:"left",verticalAlign:"top"}}>
        {col.label} · {col.id}<br/><small>{col.unit===null?(col.displayUnit?`显示单位：${col.displayUnit}（未登记量纲）`:"未登记单位"):`登记单位：${col.unit}`} · 原格式：{formatLabel[col.format]}</small><br/>
        <small>{col.role==="score"?`原值${col.better==="lower"?"越低越好":"越高越好"}，有效权重 ${col.weight}（不计算综合分）`:"统计信息 · 不计分，有效权重 0"}<br/>
          参评 {col.enteredCount} · 有值 {col.registeredCount}</small>{axes[index].notice&&<p role="note" style={{fontSize:12}}>{axes[index].notice}</p>}
      </th>)}</tr></thead>
      <tbody>{snapshot.rows.map(row=><tr key={row.id} data-combination-matrix-row={row.id}>
        <th scope="row" style={{minWidth:180,textAlign:"left",verticalAlign:"top"}}>{row.id} · {row.name}{row.variant!==null&&` · 方案 ${row.variant}`} · {row.provider}
          {row.composition&&<p>{publicCompositionCaption(row.composition,row.name)}</p>}
        </th>{row.cells.map((cell,i)=><td key={snapshot.columns[i].id} data-cell-state={cell.state} data-raw={cell.state==="registered"?String(cell.value):undefined} style={{verticalAlign:"top",padding:6}}>
          {cell.state==="registered" ? <>{formatExactValue(cell.value!,axes[i].format)}{cell.rank!==null&&<small> · 第{cell.rank}</small>}</>:cell.state==="missing"?"已参评 · 缺测":"未参评"}
        </td>)}
      </tr>)}</tbody>
    </table></div>
    <p>{snapshot.pk?`已选 PK：${snapshot.pk.left} / ${snapshot.pk.right}`:"无完整有效的公开 PK 对。"}</p>
    {snapshot.sourcePolicy==="eligible-public-citations"&&<><h4>可公开出处（请逐项核对）</h4>{snapshot.citations.length?snapshot.citations.map(c=><p key={c.rowId+":"+c.columnId}>{c.rowId}/{c.columnId} · {c.dataset} · {c.datasetVersion} · {c.handEdited?"手改":"未标手改"}<br/>{c.sourceUrl}</p>):<p>未找到合格公开引文。</p>}</>}
  </section>;
}
