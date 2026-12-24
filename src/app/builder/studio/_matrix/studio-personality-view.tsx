"use client";

import { forwardRef } from "react";
import { defaultChartAppearance } from "../../../../shared/charts/chart-document";
import { personalityRawPrivateView, projectPublicPersonalityRawSpec, readPersonalityRawMatrixWork, type PersonalityRawMatrixWork }
  from "../../../../shared/charts/personality-raw-matrix-work";
import { ChartPaper, chartDrawing } from "../../chart-library/chart-library-artwork";
import { ChartChoices, StylePreview, type ChartChoiceValues } from "../../chart-library/chart-preview";
import { PersonalityView } from "../../chart-library/personality-views";
import narrow from "./studio-raw-metric-protected-panel.module.css";

export function personalityStudioDownload(wire: string, savedVersion: number, kind: "private"|"public") {
  const document=readPersonalityRawMatrixWork(wire);
  const fileName="wildbench-"+document.draft.spec.kind+"-v"+savedVersion+(kind==="private"?"-private-raw.json":"-native-chart.json");
  return {fileName,text:kind==="private"?wire:JSON.stringify(projectPublicPersonalityRawSpec(document),null,2)};
}

/** Same native renderer and frozen view. Do not expose work/row keys or
 * controls that could alter the approved role or persisted author weights. */
export const StudioPersonalityFigure=forwardRef<HTMLElement,{document:PersonalityRawMatrixWork}>(
  function StudioPersonalityFigure({document},ref){
    const spec=projectPublicPersonalityRawSpec(document), choice=personalityRawPrivateView(document);
    const values:ChartChoiceValues=choice.kind==="fingerprint"?{fingerprint:choice.originalIndex}:
      choice.kind==="trait-elo"?{first:choice.originalFirst,second:choice.originalSecond}:{};
    const label=(i:number)=>"第 "+(i+1)+" 条 · "+spec.rows[i].name+" · "+spec.rows[i].provider;
    return <div className={narrow.figure} aria-label="已保存人格派生图">
      <ChartPaper spec={spec} drawing={chartDrawing(spec,defaultChartAppearance)} frame={undefined} place="studio" cardRef={ref}>
        {choice.kind==="fingerprint"&&<p>指纹模型：{label(choice.originalIndex)}</p>}
        {choice.kind==="trait-elo"&&<p>Elo 左侧 A：{label(choice.originalFirst)}；右侧 B：{label(choice.originalSecond)}</p>}
        <ChartChoices.Provider value={{mismatch:false,values,change:()=>{}}}>
          <StylePreview.Provider value><PersonalityView spec={spec} weightsDisabled/></StylePreview.Provider>
        </ChartChoices.Provider>
      </ChartPaper>
    </div>;
  },
);
