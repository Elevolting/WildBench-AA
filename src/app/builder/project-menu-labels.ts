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
