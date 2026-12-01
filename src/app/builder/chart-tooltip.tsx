import { modelBrand } from "./model-brand";
import { formatCost, providerBrand, providerMonogram, type RankedModel } from "./model-ranking";
import styles from "./builder.module.css";

export function ProviderMark({ provider, size, modelName }: { provider: string; size: number; modelName?: string }) {
  const { color, logo } = modelName === undefined ? providerBrand(provider) : modelBrand({ name: modelName, provider });
  return (
    <span className={styles.mark} aria-hidden="true" style={{ width: size, height: size }}>
      {logo
        ? <svg width={size * 0.85} height={size * 0.85} viewBox="0 0 22 22">
            <image href={logo} width={22} height={22} preserveAspectRatio="xMidYMid meet" />
          </svg>
        : <span style={{ color }}>{providerMonogram(provider)}</span>}
    </span>
  );
}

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
      <strong>{provider && <ProviderMark provider={provider} modelName={name} size={17} />}{name}</strong>
      <dl>
        {values.map((entry, index) => <div key={index}><dt>{entry.label}</dt><dd>{entry.value}</dd></div>)}
      </dl>
      {note && <span>{note}</span>}
    </div>
  );
}
