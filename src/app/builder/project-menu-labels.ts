/** Keep repeated names distinct in menus without changing the titles on the artwork. */
export function projectMenuLabels(titles: readonly string[]): string[] {
  const reserved = new Set(titles.map(title => title.trim().normalize()));
  const occurrences = new Map<string, number>();
  return titles.map(title => {
    const key = title.trim().normalize();
    let number = occurrences.get(key) ?? 0;
    if (!number) {
      occurrences.set(key, 1);
      return title;
    }
    let label: string;
    do {
      label = title + (number === 1 ? "（副本）" : `（副本 ${number}）`);
      number++;
    } while (reserved.has(label.trim().normalize()));
    occurrences.set(key, number);
    reserved.add(label.trim().normalize());
    return label;
  });
}

/** Keep short IDs stable across reordering. Expand only groups whose visible suffix collides. */
export function workMenuCodes(ids: readonly string[]): string[] {
  const codes = ids.map(id => id.slice(-6));
  const counts = new Map<string, number>();
  for (const code of codes) counts.set(code, (counts.get(code) ?? 0) + 1);
  return ids.map((id, index) => counts.get(codes[index]) === 1 ? codes[index] : id);
}
