import { formatCost, type RankedModel } from "./model-ranking";
import { ModelAttributionMark } from "./model-attribution-mark";
import styles from "./builder.module.css";

export { ProviderMark } from "./provider-mark";

export function ChartTooltip({ model, metric, formatLabel }: { model: RankedModel; metric: string; formatLabel: (value: number) => string }) {
  const values = [{ label: metric, value: formatLabel(model.score) }];
  if (model.cost !== null) values.push({ label: "每任务成本", value: formatCost(model.cost) });
  return (
    <ChartReadout name={model.name} provider={model.provider} values={values} note={model.publicApi === false ? "无公开 API" : null} />
  );
}

export function ChartReadout({ name, provider, values, note }: {
  name: string;
  provider: string;
  values: { label: string; value: string }[];
  note: string | null;
}) {
  return (
    <div className={styles.tooltip} data-testid="builder-chart-tooltip">
      <strong>{provider && <ModelAttributionMark model={{ name, provider }} size={17} />}{name}</strong>
      <dl>
        {values.map((entry, index) => <div key={index}><dt>{entry.label}</dt><dd>{entry.value}</dd></div>)}
      </dl>
      {note && <span>{note}</span>}
    </div>
  );
}
