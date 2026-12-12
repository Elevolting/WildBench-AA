import { existsSync, readdirSync, renameSync } from "node:fs";
import { join, sep } from "node:path";

// On Windows the Next exporter can write nested segment paths. The router requests dotted filenames.
const out = "out";
for (const name of readdirSync(out, { recursive: true })) {
  if (!name.endsWith(".txt")) continue;
  const parts = name.split(sep);
  const segment = parts.findIndex(part => part.startsWith("__next."));
  if (segment < 0 || segment === parts.length - 1) continue;
  const target = join(out, ...parts.slice(0, segment), parts.slice(segment).join("."));
  if (existsSync(target)) throw new Error(`Duplicate route segment in static export: ${target}`);
  renameSync(join(out, name), target);
}
