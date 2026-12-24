export const observationPageSize = 20;

export function observationPage<T>(rows: readonly T[], requested: number, size: number) {
  const total = rows.length, pages = Math.max(1, Math.ceil(total / size));
  const page = Number.isSafeInteger(requested) ? Math.max(0, Math.min(pages - 1, requested)) : 0;
  const start = page * size, end = Math.min(total, start + size);
  return { rows: rows.slice(start, end), total, pages, page, start, end };
}
