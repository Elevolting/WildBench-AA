/** Display only. Bin assignment, the interval title and JSON use the full original precision.
 * Increase precision together for close edges; never print identical bounds for different bins. */
export function figureBounds(values: readonly number[]) {
  const edges = [...new Set(values)].sort((a, b) => a - b);
  function render(n: number, precision: number) {
    const exact = String(n);
    if (exact.length <= 8) return exact;
    const rounded = Number(n.toPrecision(precision));
    return Number.isFinite(rounded) ? String(rounded) : exact;
  }

  for (let precision = 4; precision <= 17; ++precision) {
    const labels = edges.map(n => render(n, precision));
    if (labels.some((label, i) => i > 0 && Number(labels[i - 1]) >= Number(label))) continue;
    const display = new Map(edges.map((value, i) => [value,
      labels[i] === String(value) ? labels[i] : "≈" + labels[i]]));
    return { labels: values.map(n => display.get(n)!), approximate: labels.some((label, i) => label !== String(edges[i])) };
  }
  return { labels: values.map(String), approximate: false };
}

/** Keep signed amounts, grouped digits and units intact. A single column
 * budget for the whole plot keeps bar lengths comparable across rows. */
export function measureFigureValues(labels: readonly string[]) {
  const parts = labels.map(label => label.split(/(\s+)/u));
  let tokenEm = 1;
  for (const pieces of parts) {
    for (let i = 0; i < pieces.length; i += 2) {
      let width = 0;
      for (const c of pieces[i]) width += /[0-9]/.test(c) ? 0.72 : /[.,]/.test(c) ? 0.4 : 1.06;
      tokenEm = Math.max(tokenEm, width);
    }
  }
  const columnEm = Math.max(tokenEm, ...labels.map(label => label.length * 0.82));
  return { parts, tokenEm, columnEm };
}
