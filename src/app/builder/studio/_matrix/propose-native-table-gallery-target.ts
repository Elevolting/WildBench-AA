import { derivedMatrixGalleryNotice } from "../../../../shared/charts/matrix-chart-projection";
import { requireIntervalProjection } from "../../../../shared/matrix-interval-transfer";
import { isScoreMeasure, type ChartMeasure, type MetricChartSpec } from "../../../../shared/charts/chart-spec";
import { readChartDocument, serializeChartDocument, defaultChartAppearance } from "../../../../shared/charts/chart-document";
import { compositionAuthoringIssue } from "../../../../shared/charts/matrix-chart-compatibility";
import type { MatrixDraft } from "../../../../shared/matrix-document";
import { readDocumentJson } from "../../../../shared/document-json";
import { validId } from "../../../../shared/work-library";

export type NewNativeTableKind="category"|"share"|"radar"|"heatmap"|"matrix";
type Selection = { rows:readonly string[]; columns:readonly string[] };
export type NewNativeTableRequest = Selection & (
  {kind: Exclude<NewNativeTableKind,"radar">} | {kind:"radar"; confirmedScale:"original-common-axis"});

const kinds:ReadonlySet<string>=new Set(["category","share","radar","heatmap","matrix"]);
const notes:Record<NewNativeTableKind,string>={
  category:"按所选原始单列及已登记优劣方向重新排名；缺测不入榜、零值保留。",
  share:"按所选已登记组成项的本次实测合计重算占比；全零或缺成分无占比，普通 JSON 保存原量。",
  radar:"图库按原值共同尺度绘制，不沿用 Studio 按列和优劣方向归一的雷达。原指标方向只保存在原值数据中。",
  heatmap:"每列按本次实测最小值和最大值重算色阶；极值相同使用中性色，缺测不补零。颜色表示由低到高，不表示优劣。",
  matrix:"各列按登记的优劣方向对本次实测重新排名；并列保持、缺测无排名，不生成加权综合分。",
};
const exact=(axes:readonly ChartMeasure[])=>axes.every(axis=>axis.scale==="linear"&&!axis.reversed);
const nonnegative=(rows:MetricChartSpec["rows"])=>rows.every(row=>row.values.every(value=>value===null||value>=0));

/** A purely prepared ordinary native chart, never a completed operation or
 * original-artwork recovery. Callers must freeze the work/version and verify
 * again before a separate user-confirmed create; there is no I/O here. */
export function proposeNativeTableGalleryTarget(draft:MatrixDraft, request:NewNativeTableRequest){
  const derived=derivedMatrixGalleryNotice(draft);
  if(derived)throw new TypeError(derived);
  if(!kinds.has(request.kind))throw new TypeError("没有对应的新原生图型。");
  if(draft.spec.kind!=="matrix"||draft.boxTransfer!==undefined||draft.intervalTransfer!==undefined) {
    throw new TypeError("此入口仅从普通原值矩阵新建，不替代受保护作品的原生恢复。");
  }
  const {rowIds,columnIds,spec}=draft;
  const identities=[...(rowIds??[]),...(columnIds??[])];
  if(!rowIds||!columnIds||rowIds.length!==spec.rows.length||columnIds.length!==spec.measures.length||
    !identities.every(validId)||new Set(identities).size!==identities.length) {
    throw new TypeError("原作品缺少完整、稳定且不重复的原始行列标识。");
  }
  const wantedRows=new Set(request.rows),wantedCols=new Set(request.columns);
  if(!wantedRows.size||wantedRows.size>200||!wantedCols.size||wantedCols.size>64||
      wantedRows.size!==request.rows.length||wantedCols.size!==request.columns.length){
    throw new TypeError("须明确选 1–200 条不重复原记录与 1–64 列原始指标。");
  }
  const sourceRows=rowIds.flatMap((id,i)=>wantedRows.has(id)?[i]:[]);
  const sourceColumns=columnIds.flatMap((id,i)=>wantedCols.has(id)?[i]:[]);
  if(sourceRows.length!==wantedRows.size||sourceColumns.length!==wantedCols.size||
      sourceRows.some(i=>spec.rows[i].hidden===true||(spec.selection!==undefined&&!spec.selection.includes(i)))){
    throw new TypeError("已选原记录或指标失效、隐藏或不在原表范围；未创建。");
  }
  const participation=draft.appearance.participation;
  if(sourceColumns.some(j=>participation[j]!==undefined&&sourceRows.some(i=>!participation[j]!.includes(i)))){
    throw new TypeError("所选范围含原表逐列参评已排除的格；请改选明确参与的行列，不输出被排除格。");
  }
  const measures=sourceColumns.map(i=>({...spec.measures[i]}));
  const rows=sourceRows.map(i=>{
    const {galleryRowId:_legacyGalleryRow,values,...record}=spec.rows[i];
    void _legacyGalleryRow;
    const selected=sourceColumns.map(j=>values[j]);
    if(selected.some(value=>value!==null&&(typeof value!=="number"||!Number.isFinite(value)||Object.is(value,-0)))) {
      throw new TypeError("所选原值不能静默丢失或转换。");
    }
    return {...record,values:selected};
  });
  if(measures.some(axis=>axis.format==="date"))throw new TypeError("这些新数值图型不把原日期当成普通测量。");
  const chart:MetricChartSpec={kind:request.kind,title:spec.title,description:spec.description,source:spec.source,referenceUrl:spec.referenceUrl,
    measures,rows};
  switch(request.kind){
    case "category":
      if(measures.length!==1||!isScoreMeasure(measures[0])||!exact(measures)) {
        throw new TypeError("分类排名须单选一列计分口径、正向线性原值；不将统计信息当作排名。");
      }
      break;
    case "share": {
      if(!exact(measures))throw new TypeError("百分比堆叠要求正向线性原组成，不会用对数或反向轴计算占比。");
      const issue=compositionAuthoringIssue(undefined,chart);
      if(issue)throw new TypeError(issue);
      break;
    }
    case "radar": {
      if(request.confirmedScale!=="original-common-axis") {
        throw new TypeError("图库雷达的原值共同轴与 Studio 归一坐标不同；须明确确认原值共同轴。");
      }
      const first=measures[0];
      if(measures.length<3||!first.unit?.trim()||!exact(measures)||!nonnegative(rows)||
          measures.some(axis=>axis.unit!==first.unit||axis.format!==first.format)){
        throw new TypeError("原值共同轴雷达须至少三列同登记单位、同格式、正向线性的非负数值；缺测保留。");
      }
      break;
    }
    case "matrix":
      if(measures.length<2||!measures.every(isScoreMeasure)){
        throw new TypeError("能力排名连线须选择至少两列实际计分指标；不以样本数或不确定性排行。");
      }
      break;
  }
  const appearance=request.kind==="share"?{...defaultChartAppearance,showRegisteredAxisUnits:true as const}:defaultChartAppearance;
  const materialized=readChartDocument(serializeChartDocument({spec:chart,appearance}));
  const document=serializeChartDocument(materialized);
  const persisted=readChartDocument(document);
  if(!("measures" in persisted.spec)||persisted.spec.kind!==request.kind){
    throw new TypeError("原生图读回格式与准备图型不符。");
  }
  const disk=readDocumentJson(JSON.stringify(chart));
  const cold=readDocumentJson(JSON.stringify(persisted.spec));
  requireIntervalProjection(disk,cold,"新原生图");
  requireIntervalProjection(cold,disk,"新原生图");
  const omittedCellSources=draft.publicMeasurements?.filter(entry=>wantedRows.has(entry.rowId)&&wantedCols.has(entry.columnId)).length??0;
  return { status:"prepared-new-native-only" as const,kind:request.kind,document, spec:persisted.spec,
    sourceRowIds:sourceRows.map(i=>rowIds[i]),sourceColumnIds:sourceColumns.map(i=>columnIds[i]),
    omittedCellSources, notice:notes[request.kind]+" 新图不还原原图谱系、皮肤、轴框或作者的私有编辑设置。" };
}
