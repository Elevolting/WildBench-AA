import type { ReactNode } from "react";

export function posterBandSize(columns: 2 | 3 | 4): number {
  return { 2: 12, 3: 10, 4: 8 }[columns];
}

interface PosterBarBandsProps {
  order: readonly number[];
  capacity: number;
  baselineY: number;
  baselineColor: string;
  renderBar: (index: number) => ReactNode;
}

export function PosterBarBands({ order, capacity, baselineY, baselineColor, renderBar }: PosterBarBandsProps) {
  const slots = Math.min(capacity, order.length);
  const bands = Array.from({ length: Math.ceil(order.length / capacity) }, (_, band) => {
    const start = band * capacity;
    return order.slice(start, start + capacity);
  });
  return <div style={{ display: "grid", rowGap: 14 }}>
    {bands.map((indices, band) => (
      <div key={band} data-poster-band={band} style={{ display: "grid", gridTemplateColumns: `repeat(${slots}, minmax(0, 1fr))`, columnGap: 5, position: "relative" }}>
        <span aria-hidden="true" style={{ position: "absolute", left: 0, right: 0, top: baselineY, height: 1, background: baselineColor }} />
        {indices.map(renderBar)}
      </div>
    ))}
  </div>;
}
