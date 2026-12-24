import type { MatrixPresentation } from "../../../../shared/matrix-presentation";

// Gallery copy projects source measurements. These Studio displays calculate
// ranked, normalized, or derived quantities that are not portable as raw marks.
export function matrixGalleryDisplayNotice(presentation: MatrixPresentation | undefined): string | undefined {
  switch (presentation?.viewMode) {
    case "radar": return "当前雷达按可见模型逐列归一化，图库雷达使用原值共同刻度，不能等价复制。";
    case "waterfall": return "当前贡献瀑布图按双方共同测量且正权重的基准计算贡献；本次不复制贡献、基准配对或权重。";
    case "weighted-bar": return "当前综合柱图按权重计算综合分及排名；本次不复制综合分或排名。";
    case "weight-sensitivity": return "当前敏感性图显示权重变化后的结果；本次不复制权重试验或曲线。";
    case "stacked": return "当前能力构成堆叠采用方向归一化和权重；本次不复制归一化贡献或分项占比。";
    case "winrate": return "当前胜率矩阵由共同基准计算；本次不复制胜率或配对结果。";
    case "coverage": return "当前覆盖图统计参评及实测覆盖；本次不复制覆盖统计。";
    case "rank-distribution": case "slope": return "当前图使用各列计算的名次；本次不复制名次或排名变化。";
    case "delta": return "当前差异表按基准和优劣方向计算差值；本次不复制基准配对或差值。";
    case "overlay-gain": return "当前双层增益图计算增强分与基础分之差；本次不复制增益计算或双层结构。";
    case "dumbbell": return "当前哑铃图使用测量上下界或极差；本次仅复制所选原值列，不复制哑铃或区间关系。";
    case "bench-group": return presentation.benchmarkScale === "normalized" ?
      "当前按基准对比使用归一化刻度；本次仅复制原始刻度。" : undefined;
    default: return undefined;
  }
}
