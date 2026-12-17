interface LocatedTableRow {
  cells: string[];
  firstLine: number;
  lastLine: number;
}

function splitDelimited(text: string, delimiter: string, retainEmptyRows = false): LocatedTableRow[] {
  const rows: LocatedTableRow[] = [];
  let row: string[] = [];
  let cell = "";
  let state: "start" | "plain" | "quoted" | "closed" = "start";
  let line = 1;
  let firstLine = 1;
  let lineStart = 0;
  let opening = { line: 1, column: 1 };

  function finishCell() {
    row.push(cell.trim());
    cell = "";
    state = "start";
  }

  function finishRow() {
    finishCell();
    if (retainEmptyRows || row.some(value => value !== "")) rows.push({ cells: row, firstLine, lastLine: line });
    row = [];
    firstLine = line + 1;
  }

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (state === "quoted" && char === '"') {
      if (text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else {
        state = "closed";
      }
    } else if (state === "start" && char === '"') {
      opening = { line, column: index - lineStart + 1 };
      state = "quoted";
    } else if (char === delimiter && state !== "quoted") {
      finishCell();
    } else if (char === "\n" || char === "\r") {
      const windowsNewline = char === "\r" && text[index + 1] === "\n";
      if (windowsNewline) index += 1;
      if (state === "quoted") cell += windowsNewline ? "\r\n" : char;
      else finishRow();
      line += 1;
      lineStart = index + 1;
    } else if (state === "closed") {
      if (/\S/.test(char)) throw new SyntaxError(`第 ${line} 行第 ${index - lineStart + 1} 列：外层引号闭合后出现「${char}」，应为分隔符或换行。`);
    } else {
      cell += char;
      if (state === "start" && /\S/.test(char)) state = "plain";
    }
  }
  if (state === "quoted") throw new SyntaxError(`第 ${opening.line} 行第 ${opening.column} 列：外层引号未闭合，请检查粘贴内容。`);
  finishRow();
  return rows;
}

/** Excel clipboard rectangles use tabs and line-breaks, not CSV auto-detection.
 * Preserve blank records so the next row cannot silently move into their place. */
export function readExcelRectangle(raw: string): LocatedTableRow[] {
  if (raw.length > 131072 || new TextEncoder().encode(raw).length > 131072) throw new RangeError("本次粘贴超过 128 KiB，请拆成较小的区域。");
  if (!raw || raw === "\uFEFF") return [];
  const text = raw.replace(/^\uFEFF/, "").replace(/(?:\r\n|\r|\n)$/, "");
  return splitDelimited(text, "\t", true);
}

function inspectRecords(text: string) {
  const records: { value: string; commas: number[]; hasTab: boolean; semicolons: number[]; complete: boolean }[] = [];
  const quotedLines = new Set<number>();
  let quoted = false;
  let atFieldStart = true;
  let hasContent = false;
  let commas: number[] = [];
  let hasTab = false;
  let semicolons: number[] = [];
  let line = 1;
  let start = 0;

  function finish(end: number, complete: boolean) {
    if (hasContent && records.length < 2) records.push({ value: text.slice(start, end), commas, hasTab, semicolons, complete });
    hasContent = false;
    atFieldStart = true;
    commas = [];
    hasTab = false;
    semicolons = [];
  }

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"' && quoted && text[index + 1] === '"') {
      hasContent = true;
      index += 1;
    } else if (char === '"' && (quoted || atFieldStart)) {
      quoted = !quoted;
      atFieldStart = false;
    } else if (char === "\n" || char === "\r") {
      if (!quoted) finish(index, true);
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      line += 1;
      if (quoted) quotedLines.add(line);
      else start = index + 1;
    } else if (!quoted && (char === "," || char === ";" || char === "\t")) {
      if (records.length < 2) {
        if (char === ",") commas.push(index - start);
        else if (char === ";") semicolons.push(index - start);
        else hasTab = true;
      }
      atFieldStart = true;
    } else if (/\S/.test(char)) {
      hasContent = true;
      atFieldStart = false;
    }
  }
  finish(text.length, !quoted);
  return { records, quotedLines };
}

function namedHeader(record: string, separators: readonly number[]): boolean {
  const boundaries = [-1, ...separators, record.length];
  const fields = boundaries.slice(1).map((end, index) => record.slice(boundaries[index] + 1, end)
    .trim().replace(/^"([^"]*)"$/, "$1").toLowerCase().replace(/[\s_-]/g, ""));
  return fields.some(field => /^(?:model|modelname|name|模型|模型名|模型名称|名称)$/.test(field)) &&
    fields.some(field => /^(?:provider|vendor|creator|lab|company|score|rating|厂商|提供商|公司|分数|得分|评分)$/.test(field));
}

function markdownCells(value: string): string[] {
  const row = value.trim();
  const cells: string[] = [];
  let cell = "";
  for (let index = row.startsWith("|") ? 1 : 0; index < row.length; index += 1) {
    const char = row[index];
    if (char === "\\" && index + 1 < row.length) {
      cell += char + row[index + 1];
      index += 1;
    } else if (char === "|") {
      cells.push(cell);
      cell = "";
    } else {
      cell += char;
    }
  }
  if (cell !== "" || !row.endsWith("|")) cells.push(cell);
  return cells.map(part => part.trim().replace(/\\([\\|`*_\[\]~])/g, "$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
}

export function parseRowsWithLocation(rawText: string): LocatedTableRow[] {
  const text = rawText.replace(/^\uFEFF/, "");
  const { records: [first, second], quotedLines } = inspectRecords(text);
  const lines = text.split(/\r\n|\r|\n/)
    .map((value, index) => ({ value, line: index + 1 }))
    .filter(({ value }) => value.trim() !== "");
  const firstLine = lines[0]?.value ?? "";
  const markdownPreamble = /^\s*(?:#{1,6}\s|(?:来源|source)\s*[:：])/i.test(firstLine);
  if (first?.hasTab && !markdownPreamble) return splitDelimited(text, "\t");
  const commaHeader = first && first.commas.length > 0 && namedHeader(first.value, first.commas);
  if (first && !markdownPreamble) {
    if (commaHeader) return splitDelimited(text, ",");
    if (first.semicolons.length >= 2 && namedHeader(first.value, first.semicolons)) return splitDelimited(text, ";");
  }
  const comma = Boolean(first && !markdownPreamble && first.commas.length > 0 &&
    second?.complete && second.commas.length === first.commas.length);
  const insideDelimitedField = (line: number) => comma && quotedLines.has(line);
  const tableStart = lines.findIndex(({ value, line }, index) => {
    const divider = lines[index + 1];
    return divider && !insideDelimitedField(line) && !insideDelimitedField(divider.line) &&
      value.includes("|") && /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(divider.value);
  });
  if (tableStart >= 0) {
    const block = lines.slice(tableStart);
    const end = block.findIndex(({ value, line }, index) => insideDelimitedField(line) || !value.includes("|") ||
      (index > 1 && !value.trim().startsWith("|") && line > block[index - 1].line + 1));
    const table = block.slice(0, end === -1 ? block.length : end).filter((_, index) => index !== 1);
    return table.map(({ value, line }) => ({
      cells: markdownCells(value),
      firstLine: line,
      lastLine: line,
    }));
  }
  if (first?.hasTab) return splitDelimited(text, "\t");
  if (comma) return splitDelimited(text, ",");
  const divider = lines[1]?.value.trim().replace(/^\|/, "").replace(/\|$/, "");
  const markdown = (!firstLine.includes(",") && firstLine.includes("|")) || firstLine.trim().startsWith("|") || (divider?.includes("|") && divider.split("|").every((cell) => /^:?-{3,}:?$/.test(cell.trim())));
  if (!markdown) return splitDelimited(text, ",");
  return lines.map(({ value, line }) => ({
    cells: markdownCells(value),
    firstLine: line,
    lastLine: line,
  })).filter(({ cells }) => !cells.every(cell => /^:?-{3,}:?$/.test(cell)));
}

export function parseRows(rawText: string): string[][] {
  return parseRowsWithLocation(rawText).map(({ cells }) => cells);
}

export function csvCell(value: string): string {
  return /[",\r\n\t]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}
