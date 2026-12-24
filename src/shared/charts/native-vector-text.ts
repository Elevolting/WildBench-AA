/** The vector editions use code-point budgets, not UTF-16 units or measured pixels.
 * Change the line break when necessary, never normalize or rewrite author text. */
const breaker = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
// These ordinary characters form a boundary when adjacent to each other.
// Without a segmenter don't guess a break inside an unfamiliar authored sequence.
const safe = /^[\x20-\x7e\u3400-\u9fff\u3000，。；：！？、（）【】「」《》“”‘’·—−→←…]$/u;

export function nativeVectorTextLines(text: string, cap: number, segmenter: Intl.Segmenter | null = breaker): string[] {
  if (!Number.isSafeInteger(cap) || cap < 1) throw new RangeError("矢量文字行长无效。");
  return text.split(/\r\n|\r|\n/).flatMap(line => {
    const points = Array.from(line);
    if (points.length <= cap) return [line]; // Includes deliberate empty lines.
    const lines: string[] = [];
    if (!segmenter) {
      let start = 0;
      while (start + cap < points.length) {
        let end = start + cap;
        while (end > start && !(safe.test(points[end - 1]) && safe.test(points[end]))) end--;
        if (end === start) throw new RangeError("当前浏览器无法保证组合文字完整换行，作品和原值未改动。可导出原稿 PNG、完整 JSON，或换用支持字素分段的浏览器导出 SVG、PDF。");
        lines.push(points.slice(start, end).join(""));
        start = end;
      }
      lines.push(points.slice(start).join(""));
      return lines;
    }
    let part = "", used = 0;
    for (const { segment } of segmenter.segment(line)) {
      const n = Array.from(segment).length;
      if (part && used + n > cap) { lines.push(part); part = ""; used = 0; }
      part += segment; used += n; // Even an oversized single grapheme is one indivisible line.
    }
    lines.push(part);
    return lines;
  });
}
