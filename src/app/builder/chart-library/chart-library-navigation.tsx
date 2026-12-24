import { chartDefinitions, chartFamilies } from "../../../shared/charts/chart-definitions";
import { BandLineThumbnail } from "./band-line-view";
import { AreaBubbleThumbnail } from "./area-bubble-view";
import { BulletThumbnail } from "./bullet-view";
import { HistogramThumbnail } from "./histogram-view";
import motion from "../motion.module.css";
import { projectMenuLabels } from "../project-menu-labels";
import type { ChartExample } from "../../../shared/catalog/charts/chart-examples";
import type { LibraryCard } from "./chart-library-session";
import type { ChartSpec } from "../../../shared/charts/chart-spec";
import { chartExamples } from "./examples";
import { releasePresets } from "../../../shared/catalog/charts/release-presets";
import styles from "./library.module.css";

const collections = chartFamilies.map((family) => ({
  label: family.label,
  examples: chartExamples.filter((item) => family.kinds.includes(item.spec.kind)),
}));

const releaseTopics = [
  { id: "reasoning", label: "推理与综合", ids: ["reasoning-frontier", "pass1-vs-cons", "generation-delta", "china-comparison", "astra-standard-editions-20261223"] },
  { id: "coding", label: "编程与 Agent", ids: ["agentic-work", "coding-agent", "coding-agent-products"] },
  { id: "multimodal", label: "多模态与创作", ids: ["multimodal-understanding", "vision-five", "creative-generation", "anime-nibbles-vs-novelai5", "lmarena-all-arenas", "lmarena-creative-elo", "lmarena-video-elo"] },
  { id: "efficiency", label: "上下文与成本", ids: ["context-retrieval", "thinking-scaling", "api-speed-cost", "inference-cloud-comparison", "aa-output-tokens-202611"] },
  { id: "access", label: "开放权重", ids: ["open-vs-proprietary", "open-value"] },
];

const releaseFamilies = [
  ...releaseTopics.map((family) => ({
    id: family.id,
    label: family.label,
    examples: releasePresets.filter((item) => family.ids.some((id) => item.id === `release-${id}`)),
  })),
  {
    id: "templates",
    label: "自定义矩阵",
    examples: releasePresets.filter((item) => item.separateDraft),
  },
];

type ChartLibraryNavigationProps = {
  cards: ReadonlyMap<string, LibraryCard>;
  current: LibraryCard;
  spec: Pick<ChartSpec, "kind">;
  joined: boolean;
  locked: boolean;
  selectChart: (chart: ChartExample) => void;
};

export function ChartLibraryNavigation({ cards, current, spec, joined, locked, selectChart }: ChartLibraryNavigationProps) {
  const customCards = [...cards.values()].filter(item => item.source !== null).sort((a, b) => a.id.localeCompare(b.id));
  const customLabels = projectMenuLabels(customCards.map(item => item.spec.title));
  const custom = current.source !== null ? current : customCards.at(-1);
  const pendingCustomCount = customCards.filter(item => item.needsDownload).length;
  const isReleaseActive = releasePresets.some((item) => item.id === current.id);
  const activeRelease = releaseFamilies.find((family) => family.examples.some((item) => item.id === current.id));
  const activeCollection =
    current.id === custom?.id
      ? "custom"
      : isReleaseActive
        ? "release"
        : collections.findIndex((family) => family.examples.some((item) => item.spec.kind === spec.kind));

  return (
  <nav inert={locked} id="chart-navigation" className={styles.navigation} aria-label="图表类型">
    <div className={styles.groupPicker} role="group" aria-label="图型分类">
      {collections.map((collection, index) => (
        <button key={collection.label} type="button" data-testid={`chart-collection-${index}`}
          className={motion.interactivePill}
          aria-pressed={activeCollection === index}
          onClick={() => {
            const first = collection.examples[0];
            if (first && activeCollection !== index) selectChart(first);
          }}>{collection.label}</button>
      ))}
      <button
        type="button"
        data-testid="chart-collection-release"
        className={motion.interactivePill}
        aria-pressed={activeCollection === "release"}
        onClick={() => {
          if (activeCollection !== "release") selectChart(releasePresets[0]);
        }}
      >
        发布对比预设 <span>{releasePresets.length}</span>
      </button>
      {!joined && custom && <button type="button" data-testid="chart-collection-custom"
        className={motion.interactivePill}
        aria-pressed={activeCollection === "custom"} onClick={() => selectChart(custom)}>自定义图表
        {pendingCustomCount > 0 && ` · ${pendingCustomCount} 份未下载`}</button>}
    </div>
    {isReleaseActive && <div className={`${styles.releasePicker} ${motion.gridSwitch}`} role="group" aria-label="发布对比预设主题">
      {releaseFamilies.map((family) => (
        <button key={family.id} type="button" data-testid={`chart-release-family-${family.id}`}
          className={motion.interactivePill}
          aria-pressed={family.id === activeRelease?.id}
          onClick={() => {
            const first = family.examples[0];
            if (first && family.id !== activeRelease?.id) selectChart(first);
          }}>{family.label}</button>
      ))}
    </div>}
    {isReleaseActive && <div key={activeRelease?.id} className={`${styles.navGroup} ${motion.gridSwitch}`} role="group" aria-label={activeRelease?.label ?? "模型发布对比预设"}>
      {(activeRelease?.examples ?? releasePresets).map((item) => (
        <button
          key={item.id}
          type="button"
          className={motion.interactivePill}
          data-testid={`library-${item.id}`}
          aria-current={current.id === item.id ? "true" : undefined}
          onClick={() => selectChart(item)}
        >
          {item.shortLabel}
        </button>
      ))}
    </div>}
    {!joined && custom && activeCollection === "custom" && (
      <div className={`${styles.navGroup} ${motion.gridSwitch}`} role="group" aria-label="自定义图表">
        {customCards.map((item, index) => (
          <button type="button" key={item.id} className={motion.interactivePill}
            data-testid={current.id === item.id ? "library-custom" : `library-${item.id}`}
            data-chart-id={item.id} aria-current={current.id === item.id ? "true" : undefined}
            onClick={() => selectChart(item)} title={item.source ?? undefined}>
            {customLabels[index]}{item.needsDownload && " · 未下载"}
          </button>
        ))}
      </div>
    )}
    {typeof activeCollection === "number" && activeCollection >= 0 && (
      <div key={activeCollection} className={`${styles.navGroup} ${motion.gridSwitch}`} role="group" aria-label={collections[activeCollection].label}>
        {collections[activeCollection].examples.map((item) => (
          <button
            key={item.id}
            type="button"
            className={motion.interactivePill}
            data-testid={`library-${item.id}`}
            aria-current={current.id === item.id ? "true" : undefined}
            onClick={() => selectChart(item)}
          >
            {item.spec.kind === "histogram" && <HistogramThumbnail spec={item.spec} />}
            {item.spec.kind === "bullet" && <BulletThumbnail spec={item.spec} />}
            {item.spec.kind === "area-bubble" && <AreaBubbleThumbnail spec={item.spec} />}
            {item.spec.kind === "band-line" && <BandLineThumbnail spec={item.spec} />}
            {chartDefinitions[item.spec.kind].label}{item.id === "capability" ? " · 11-29/30 历史快照" : ""}
          </button>
        ))}
      </div>
    )}
  </nav>
  );
}
