"use client";

import { forwardRef } from "react";
import { projectPublicLinkedMatrixWork, type LinkedMatrixWorkDocument } from "../../../../shared/matrix-linked-work";
import { defaultChartAppearance } from "../../../../shared/charts/chart-document";
import { ChartPaper, chartDrawing } from "../../chart-library/chart-library-artwork";
import { XYView } from "../../chart-library/xy-view";
import { linkedEditGroups } from "./studio-linked-edit-draft";
import paint from "./studio-timeline-protected-panel.module.css";

function axisTitle(axis: LinkedMatrixWorkDocument["linkage"]["x"]) {
  return axis.label+" · "+(axis.unit??"单位未登记")+" · "+(axis.better==="lower"?"越低越好":"越高越好")+
    " · "+(axis.scale==="log"?"对数轴":"线性轴")+" · "+(axis.reversed?"反向":"正向");
}

/** The graph is a public native linked projection; the accompanying records
 * expose source order and raw samples, never private stable IDs or source work IDs. */
export const StudioLinkedFigure=forwardRef<HTMLElement,{document:LinkedMatrixWorkDocument}>(function StudioLinkedFigure({document},ref){
  const spec=projectPublicLinkedMatrixWork(document);
  const groups=linkedEditGroups(document);
  const appearance={...defaultChartAppearance,...(spec.x.unit||spec.y.unit?{showRegisteredAxisUnits:true as const}:{})};
  return <div id="studio-linked-preview" aria-label="已保存完整档位连线原值">
    <ChartPaper spec={spec} drawing={chartDrawing(spec,appearance)} frame={undefined} place="studio" cardRef={ref}>
      <XYView spec={spec} registeredUnits={Boolean(appearance.showRegisteredAxisUnits)} authorProof/>
      <div className={paint.figure}>
        <p><strong>完整原系列：</strong>显式顺序按原记录的 order，未登记则按原图原序连接；不按 X 值重排、不合并同坐标。</p>
        <p>X 原轴：{axisTitle(document.linkage.x)}</p>
        <p>Y 原轴：{axisTitle(document.linkage.y)}</p>
        <p>样本数 0 是原值，— 表示缺测。</p>
        <div className={paint.rows}>
          {groups.map(group=><section key={group.name} className={paint.record}>
            <h3>{group.name}</h3>
            <p>{group.explicitOrder?"明示连线顺序":"按原图原序连接"}</p>
            {group.points.map((point,position)=><div key={point.rowId} className={paint.record}>
              <p><strong>{point.name}</strong> · {point.provider} · 来源记录 {point.sourceObservation}</p>
              <p>X：{String(point.x)} · Y：{String(point.y)}</p>
              <p>样本数：{point.samples===null?"—":String(point.samples)} · {group.explicitOrder?"明示顺序 "+String(point.order):"原序 "+(position+1)}</p>
            </div>)}
          </section>)}
        </div>
      </div>
    </ChartPaper>
  </div>;
});
