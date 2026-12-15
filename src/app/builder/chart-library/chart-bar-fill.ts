type Rgb = readonly [number, number, number];

function rgb(hex: string): Rgb {
  const channel = (index: number) => Number.parseInt(hex.slice(index, index + 2), 16);
  return [channel(1), channel(3), channel(5)];
}

function mix(a: Rgb, b: Rgb, ratio: number): Rgb {
  const channel = (index: number) => Math.round(a[index] * (1 - ratio) + b[index] * ratio);
  return [channel(0), channel(1), channel(2)];
}

function luminance(color: Rgb): number {
  const linear = (channel: number) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(color[0]) + 0.7152 * linear(color[1]) + 0.0722 * linear(color[2]);
}

/** Non-text marks need a contrasting outline when their own swatch blends into the canvas. */
export function markContrast(mark: string, background: string) {
  const first = luminance(rgb(mark)) + 0.05;
  const second = luminance(rgb(background)) + 0.05;
  return Math.max(first, second) / Math.min(first, second);
}

export function chartBarFill(brand: string, tonalOpacity: number, surface: string, ink: string): string {
  const background = rgb(surface);
  const foreground = rgb(ink);
  const initial = mix(background, rgb(brand), tonalOpacity);
  const backgroundLuminance = luminance(background) + 0.05;
  // Keep different series distinguishable when more than one shade needs adjustment.
  const minimum = 3.05 + 0.65 * Math.max(0, tonalOpacity - 0.5);
  const contrast = (color: Rgb) => {
    const amount = luminance(color) + 0.05;
    return Math.max(amount, backgroundLuminance) / Math.min(amount, backgroundLuminance);
  };
  let fill = initial;
  for (let step = 1; contrast(fill) < minimum && step <= 20; step++) {
    fill = mix(initial, foreground, step / 20);
  }
  return `rgb(${fill.join(", ")})`;
}
