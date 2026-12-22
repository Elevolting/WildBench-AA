"use client";
import {readNativeCalibrationSource,type CalibrationChoice} from "../../../shared/charts/calibration-snapshot-source";
import {createCalibrationSnapshot,projectCalibrationSnapshot,calibrationSnapshotLimit} from "../../../shared/charts/calibration-snapshot";
import {createGalleryCalibrationCopy,verifyGalleryCalibrationCopy,GalleryCalibrationUnconfirmed} from "./create-calibration-editable-copy";
import {GroupedGalleryCopyControl,type GroupedGalleryConfig,type GroupedGalleryProps} from "./grouped-gallery-copy-control";

type Read=ReturnType<typeof readNativeCalibrationSource>;
type Group=Read["roster"]["series"][number]|Read["roster"]["cohorts"][number];
const config:GroupedGalleryConfig<CalibrationChoice["mode"],Read,Group>={
  marker:"calibration",title:"复制真实校准原始观测",initialMode:"series",
  modes:[["series","完整模型系列（包括各基准）"],["benchmarks","完整系列内的独立基准队列"]],
  read:readNativeCalibrationSource,
  describe:(read,version)=><><p>原图「{read.chart.title}」 · v{version}。原图有 {read.observations.length} 条答题或拒答记录。</p>
    <p>必须明确选择完整系列或完整基准队列；拒答仍保留原始记录，不参与分箱。不会用已汇总点反推答题。</p></>,
  groups:(read,mode)=>mode==="series"?read.roster.series:read.roster.cohorts,
  groupLabel:group=><>{group.name} · {group.provider} · 系列 {group.series}{"benchmark" in group?" · 基准 "+group.benchmark:""} · 原首条 {group.firstObservation} · {group.total} 条（答题 {group.answered}，拒答 {group.refused}）</>,
  summary:(groups,count)=>{
    const stats=groups.reduce((sum,group)=>({total:sum.total+group.total,answered:sum.answered+group.answered,refused:sum.refused+group.refused}),{total:0,answered:0,refused:0});
    return <><p role="status">已选 {count} 组 · {stats.total} 条原观测（{stats.answered} 答题，{stats.refused} 拒答）。</p>
      {stats.total>calibrationSnapshotLimit&&<p role="alert">完整选择超过 5000 条，整组拒绝，不抽样。</p>}</>;
  },
  preview:({item,library,choice})=>{
    const bins=projectCalibrationSnapshot(createCalibrationSnapshot(item.body.document,{library,id:item.id,version:item.version},choice)).spec.points.length;
    return <p>按原规则重算派生分箱：本次有 {bins} 个有效分箱；每箱至少20个答题，各基准等权，拒答不作错误。
      {!bins&&" 本次没有达到条件的分箱，仍保留真实原始观测。"}</p>;
  },
  create:createGalleryCalibrationCopy,verify:verifyGalleryCalibrationCopy,unconfirmed:error=>error instanceof GalleryCalibrationUnconfirmed,
};
export function CalibrationGalleryCopyControl(props:GroupedGalleryProps){return <GroupedGalleryCopyControl {...props} config={config}/>;}
