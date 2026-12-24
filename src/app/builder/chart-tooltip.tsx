import { defaultTaskCostLabel } from "../../shared/ranking-measures";
import { formatSecondaryValue, type RankedModel } from "./model-ranking";
import { ModelAttributionMark } from "./model-attribution-mark";
import scoreStyles from "./score-chart.module.css";

export { ProviderMark } from "./provider-mark";

export function ChartTooltip({ model, metric, costLabel, formatLabel, displayName }: {
  model: RankedModel;
  metric: string;
  costLabel?: string;
  formatLabel: (value: number) => string;
  displayName?: string;
}) {
  const values = [{ label: metric, value: formatLabel(model.score) }];
  if (model.cost !== null) values.push({ label: costLabel?.trim() || defaultTaskCostLabel, value: formatSecondaryValue(model.cost, costLabel) });
  return (
    <ChartReadout name={model.name} displayName={displayName} provider={model.provider} values={values} note={model.publicApi === false ? "无公开 API" : null} />
  );
}

export function ChartReadout({ name, provider, values, note, displayName }: {
  name: string;
  displayName?: string;
  provider: string;
  values: { label: string; value: string }[];
  note: string | null;
}) {
  return (
    <div className={scoreStyles.tooltip} data-testid="builder-chart-tooltip">
      <strong>{provider && <ModelAttributionMark model={{ name, provider }} size={17} />}{displayName ?? name}</strong>
      <dl>
        {values.map((entry, index) => <div key={index}><dt>{entry.label}</dt><dd>{entry.value}</dd></div>)}
      </dl>
      {note && <span>{note}</span>}
    </div>
  );
}
