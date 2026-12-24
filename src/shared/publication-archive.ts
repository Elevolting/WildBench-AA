const encoder = new TextEncoder();
const date = 33; // DOS 1980-01-01: deterministic, not a publication timestamp.
const crcTable = Uint32Array.from({ length: 256 }, (_, initial) => {
  let value = initial;
  for (let i = 0; i < 8; i++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value >>> 0;
});

function crc32(bytes: Uint8Array) {
  let c = 0xffffffff;
  for (const byte of bytes) c = (c >>> 8) ^ crcTable[(c ^ byte) & 255];
  return (c ^ 0xffffffff) >>> 0;
}

/** Fixed-path stored ZIP, no dependency, compression, file metadata, or filesystem access. */
export function publicationArchive(files: ReadonlyArray<readonly [string, string | Uint8Array]>, maxBytes: number) {
  const names = new Set<string>();
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 || maxBytes > 64 * 1024 * 1024 || !files.length || files.length > 256) {
    throw new RangeError("导出清单或体积上限无效。");
  }
  for (const [name] of files) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,125}[A-Za-z0-9]$/.test(name) || names.has(name.toLowerCase())) {
      throw new Error("压缩包内的文件名无效或重复。");
    }
    names.add(name.toLowerCase());
  }
  const entries = files.map(([name, text]) => ({ name: encoder.encode(name), data: typeof text === "string" ? encoder.encode(text) : text }));
  const size = entries.reduce((n, e) => n + 76 + e.name.length * 2 + e.data.length, 22);
  if (size > maxBytes) throw new RangeError("发布包超出大小限制。");
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  const u16 = (i: number, n: number) => view.setUint16(i, n, true);
  const u32 = (i: number, n: number) => view.setUint32(i, n, true);
  const offsets: { offset: number; crc: number }[] = [];
  let pos = 0;
  for (const { name, data } of entries) {
    const crc = crc32(data);
    offsets.push({ offset: pos, crc });
    u32(pos, 0x04034b50);
    u16(pos + 4, 20); u16(pos + 6, 0x800); u16(pos + 12, date);
    u32(pos + 14, crc); u32(pos + 18, data.length); u32(pos + 22, data.length); u16(pos + 26, name.length);
    bytes.set(name, pos + 30);
    bytes.set(data, pos + 30 + name.length);
    pos += 30 + name.length + data.length;
  }
  const central = pos;
  entries.forEach(({ name, data }, i) => {
    u32(pos, 0x02014b50); u16(pos + 4, 20); u16(pos + 6, 20);
    u16(pos + 8, 0x800); u16(pos + 14, date); u32(pos + 16, offsets[i].crc);
    u32(pos + 20, data.length); u32(pos + 24, data.length); u16(pos + 28, name.length);
    u32(pos + 42, offsets[i].offset);
    bytes.set(name, pos + 46);
    pos += 46 + name.length;
  });
  u32(pos, 0x06054b50);
  u16(pos + 8, entries.length); u16(pos + 10, entries.length);
  u32(pos + 12, pos - central); u32(pos + 16, central);
  return bytes;
}
