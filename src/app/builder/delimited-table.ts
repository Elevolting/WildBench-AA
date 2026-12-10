function splitDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"' && quoted && text[index + 1] === '"') {
      cell += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      row.push(cell.trim());
      cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell.trim());
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  if (quoted) throw new Error("表格中存在未闭合的引号，请检查粘贴内容。");
  row.push(cell.trim());
  if (row.some((value) => value !== "")) rows.push(row);
  return rows;
}

export function parseRows(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, "");
  const firstLine = text.split(/\r?\n/).find((line) => line.trim() !== "") ?? "";
  if (!firstLine.startsWith("模型,厂商,") && firstLine.includes("\t")) return splitDelimited(text, "\t");
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  const tableStart = lines.findIndex((line, index) => line.trim().startsWith("|") &&
    /^\s*\|(?:\s*:?-{3,}:?\s*\|)+\s*$/.test(lines[index + 1] ?? ""));
  if (tableStart >= 0) {
    const block = lines.slice(tableStart);
    const end = block.findIndex(line => !line.trim().startsWith("|"));
    const table = block.slice(0, end === -1 ? block.length : end).filter((_, index) => index !== 1);
    return table.map(line => line.trim().slice(1).replace(/\|$/, "").split(/(?<!\\)\|/)
      .map(cell => cell.trim().replace(/\\([\\|`*_\[\]~])/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")));
  }
  const divider = lines[1]?.trim().replace(/^\|/, "").replace(/\|$/, "");
  const markdown = (!firstLine.includes(",") && firstLine.includes("|")) || firstLine.trim().startsWith("|") || (divider?.includes("|") && divider.split("|").every((cell) => /^:?-{3,}:?$/.test(cell.trim())));
  if (!markdown) return splitDelimited(text, ",");
  return lines.map((line) => {
    const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
    return trimmed.split("|").map((cell) => cell.trim());
  }).filter((row) => !row.every((cell) => /^:?-{3,}:?$/.test(cell)));
}

export function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}
