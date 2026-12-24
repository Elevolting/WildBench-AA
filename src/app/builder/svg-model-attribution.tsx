import { useContext } from "react";
import { markContrast } from "./chart-library/chart-bar-fill";
import { insideLabelColor, tint } from "./figure-paint";
import { localArtworkBrand, MatrixArtworkContext } from "./matrix-artwork";
import { modelBrand } from "./model-brand";
import { visibleBasePublishers } from "./model-attribution-mark";
import type { ModelIdentity } from "../../shared/catalog/model-preset-entries";
import { providerBrand, providerMonogram } from "./model-ranking";

const upstreamLimit = 1;
const logoGap = 3;

export function svgAttributionWidth(upstreamCount: number, size: number): number {
  const visible = Math.min(upstreamCount, upstreamLimit);
  return size + visible * (size + logoGap) + (upstreamCount > visible ? size + logoGap : 0);
}

export function CenteredSvgModelAttribution({ model, x, y, size }: {
  model: ModelIdentity;
  x: number;
  y: number;
  size: number;
}) {
  const upstreams = visibleBasePublishers(model);
  return <SvgModelAttribution model={model} upstreams={upstreams} x={x - svgAttributionWidth(upstreams.length, size) / 2}
    y={y} size={size} publisherColor={undefined} />;
}

function labelInk(color: string, background: string | undefined) {
  return background && markContrast(color, background) < 4.5 ? insideLabelColor(background) : color;
}

export function SvgModelAttribution({ model, upstreams, x, y, size, publisherColor, textContrastSurface }: {
  model: ModelIdentity;
  upstreams: readonly string[];
  x: number;
  y: number;
  size: number;
  publisherColor: string | undefined;
  textContrastSurface?: string;
}) {
  const artwork = useContext(MatrixArtworkContext);
  const primary = localArtworkBrand(artwork, model, modelBrand(model));
  const display = upstreams.slice(0, upstreamLimit);
  const overflow = upstreams.length - display.length;
  const marks = [
    { ...primary, color: publisherColor ?? primary.color },
    ...display.map(provider => localArtworkBrand(artwork, { name: "", provider }, { ...providerBrand(provider), mark: provider })),
  ];
  const label = [
    `发布方：${model.provider}`,
    ...(primary.sourceOnly ? ["图标：Hugging Face 来源标"] : []),
    ...(upstreams.length ? [`基座发布方：${upstreams.join("、")}`] : []),
  ].join(" · ");
  return <g transform={`translate(${x}, ${y})`} role="img" aria-label={label}
    data-model-attribution={upstreams.length ? "multiple" : "publisher"}>
    <title>{label}</title>
    {marks.map(({ logo, color, mark }, index) => {
      const left = index * (size + logoGap);
      return logo
        ? <g key={index}>
          <rect x={left - 1} y={-1} width={size + 2} height={size + 2} rx={3}
            fill="var(--svg-logo-backplate, transparent)" aria-hidden="true" />
          <image href={logo} x={left} y={0} width={size} height={size} preserveAspectRatio="xMidYMid meet" />
        </g>
        : <g key={index}>
          <rect x={left} y={0} width={size} height={size} rx={3} fill={color} opacity={0.14} />
          <text x={left + size / 2} y={size * 0.72} fill={labelInk(color, textContrastSurface && tint(color, textContrastSurface, 0.14))} textAnchor="middle" fontSize={size * 0.59} fontWeight={700}>
            {providerMonogram(mark)}
          </text>
        </g>;
    })}
    {overflow > 0 && <text x={marks.length * (size + logoGap) + size / 2} y={size * 0.72}
      fill={labelInk(publisherColor ?? primary.color, textContrastSurface)} textAnchor="middle" fontSize={size * 0.57} fontWeight={700}>
      +{overflow}
    </text>}
  </g>;
}
