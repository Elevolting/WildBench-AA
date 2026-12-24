import {readDocumentJson} from "./document-json";
import {readMatrixFile} from "./matrix-document";
import {matrixPublication,type MatrixScoringPolicy} from "./matrix-scoring";
import {defaultMatrixPresentation} from "./matrix-presentation";
import {matrixTableColumns} from "./matrix-paper-columns";
import {figureHeaderUnit,nativeMatrixFigureUnit} from "./figure-frame";
import {assertRegisteredMeasureUnit} from "./matrix-import";
import {participantLabelScope,publicParticipantVariant} from "./participant-display";
import {projectPublicComposition} from "./public-participant";
import {rawCellSummary,matrixValueBasis,recomputeCombinationMatrix,decodeCombinationMatrix,combinationMatrixBody,
  type CombinationMatrixPublication,type CombinationMatrixRow,type CombinationMatrixColumn,type PublicMatrixCell} from "./public-combination-matrix";
import type {PublicMeasurement} from "./matrix-public-sources";
export {recomputeCombinationMatrix,decodeCombinationMatrix,combinationMatrixBody,type CombinationMatrixPublication} from "./public-combination-matrix";

const unsupported=():never=>{throw new TypeError("仅支持有稳定行列和可见参评配置的普通原值矩阵；不会发布私有副本来源，请保留原工作稿。");};
/** Canonical RAW table. Current on-paper order is preserved, not a weighted score, inferred unit or gain.
 * No notes, private identities, hidden columns or non-enrolled values are copied to the public body. */
function project(document:string,includePublicSources:boolean,policy:MatrixScoringPolicy):CombinationMatrixPublication {
  if(typeof document!=="string"||typeof includePublicSources!=="boolean")return unsupported();
  const header=readDocumentJson(document);
  if(!header||typeof header!=="object"||Array.isArray(header)||header.version!==1&&header.version!==2||
    "gainOrigin" in header||"fixedSideOrigin" in header||"intervalTransfer" in header||"boxTransfer" in header)return unsupported();
  const d=readMatrixFile(document),{spec,rowIds,columnIds}=d;
  if(spec.kind!=="matrix"||!rowIds||!columnIds||rowIds.length!==spec.rows.length||columnIds.length!==spec.measures.length)return unsupported();
  const matrix=matrixPublication(d,defaultMatrixPresentation("table"),policy),selection=spec.selection&&new Set(spec.selection);
  // Trace the paper's true full-roster row IDs; sorting never rebases into the wrong cells.
  const order=matrix.weightedRows.map(r=>matrix.visibleIndices[r.originalIndex]).filter(i=>!selection||selection.has(i));
  const scope=participantLabelScope(spec.rows.map((r,i)=>({...r,rowId:rowIds[i]})));
  if(!order.some(i=>scope[i].participant))return unsupported();
  const {visible,options}=matrixTableColumns(spec.measures,columnIds,d.presentation?.figureStyle?.frame);
  // The editing surface rescues an all-hidden layout. Never interpret that convenience as permission to release those columns.
  const cols=visible.filter(j=>!options[j]?.hidden);if(!cols.length)return unsupported();
  const columns:CombinationMatrixColumn[]=cols.map(j=>{
    const m=spec.measures[j],label=options[j]?.alias??m.label;
    assertRegisteredMeasureUnit(m.label,m.unit);assertRegisteredMeasureUnit(label,m.unit);
    const showUnit=Boolean(options[j]?.showUnit||d.presentation?.showObservationMetadata||d.appearance.columnUnitLabels?.[columnIds[j]]);
    // Native headers can show a known literal from the original title. It is NOT a newly registered unit.
    return {id:"c"+(j+1),label,unit:m.unit??null,displayUnit:showUnit?figureHeaderUnit(label,nativeMatrixFigureUnit(m))??null:null,
      format:m.format,better:m.better,role:m.role??"score",weight:matrix.effectiveWeights[j],enteredCount:0,registeredCount:0};
  });
  const rows:CombinationMatrixRow[]=order.map(i=>{
    const r=scope[i];return {id:"p"+(i+1),name:r.name,provider:r.provider,composition:r.participant?projectPublicComposition(r.participant):null,
      variant:publicParticipantVariant(r),cells:cols.map((j):PublicMatrixCell=>{
        if(d.appearance.participation[j]?.includes(i)===false)return {state:"not-entered",value:null,rank:null};
        const x=r.values[j];return x===null?{state:"missing",value:null,rank:null}:{state:"registered",value:x,rank:null};
      })};
  });
  for(const [j,c] of columns.entries()){const s=rawCellSummary(rows,j,c);c.enteredCount=s.entered;c.registeredCount=s.registered;
    for(const row of rows){const x=row.cells[j];if(x.state==="registered")x.rank=s.ranks.get(x.value!)??null;}}
  const lookup=new Map(order.map((i,n)=>[i,rows[n].id]));
  const left=d.appearance.protagonistIndex,right=d.appearance.comparisonIndex;
  const pk=left!==null&&right!==null&&left!==right&&lookup.has(left)&&lookup.has(right)?{left:lookup.get(left)!,right:lookup.get(right)!}:null;
  const citations:PublicMeasurement[]=[];
  if(includePublicSources){
    // The legacy public citation declaration has NO entrant/recipe/run identity. It may be
    // neutralized for eligible pure rows, never copied to a combination with a similar label.
    const src=new Map(d.publicMeasurements?.map(c=>[JSON.stringify([c.rowId,c.columnId]),c]));
    for(const [i,r] of rows.entries())for(const [j,c] of columns.entries()){
      if(r.composition||r.cells[j].state!=="registered"||c.role!=="score"||!c.weight)continue;
      const e=src.get(JSON.stringify([rowIds[order[i]],columnIds[cols[j]]]));
      if(e)citations.push({rowId:r.id,columnId:c.id,dataset:e.dataset,datasetVersion:e.datasetVersion,sourceUrl:e.sourceUrl,handEdited:e.handEdited});
    }
  }
  return recomputeCombinationMatrix({schema:6,kind:"matrix",mode:"raw-cells",title:spec.title,rowOrder:d.sortByWeighted?"frozen-display":"authored",
    valueBasis:matrixValueBasis,columns,rows,pk,sourcePolicy:includePublicSources?"eligible-public-citations":"none",citations});
}
export function projectCombinationMatrix(document:string,includePublicSources=false):CombinationMatrixPublication {
  return project(document,includePublicSources,"current");
}
/** A source match is not proof of a consent. Storage must supply its independently recorded options. */
export function frozenCombinationMatrixMatchesSource(document:string,wire:string,confirmedInclude?:boolean):boolean{
  try {const view=decodeCombinationMatrix(wire),include=view.sourcePolicy==="eligible-public-citations";
    if(confirmedInclude!==undefined&&confirmedInclude!==include)return false;
    // Only frozen readback may use earlier order policies. The source revision,
    // independently stored consent and complete canonical bytes must still match.
    return (["current","roster-v14","historical"] as const).some(policy =>
      combinationMatrixBody(project(document,include,policy))===wire);
  }catch{return false;}
}
