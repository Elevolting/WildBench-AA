import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const output = ".next/standalone";
const manifest = JSON.parse(readFileSync("package.json", "utf8"));
const runtime = ["hono", "@hono/node-server", "@modelcontextprotocol/server", "zod", "playwright-core"];

mkdirSync(join(output, ".next"), { recursive: true });
cpSync(".next/BUILD_ID", join(output, ".next/BUILD_ID"));
cpSync("out", join(output, "web"), { recursive: true });
// TypeScript leaves obsolete files in the output directory after a move.
for (const layer of ["backend", "cli", "shared"]) {
  cpSync(join("build/api", layer), join(output, "api", layer), {
    recursive: true,
    filter: file => existsSync(join("src", relative("build/api", file).replace(/\.js$/, ".ts"))),
  });
}
for (const name of [...runtime, "@modelcontextprotocol/core", "@opentelemetry/api"]) {
  cpSync(join("node_modules", name), join(output, "node_modules", name), { recursive: true });
}
for (const font of ["@fontsource-variable/inter", "@fontsource-variable/newsreader", "@fontsource/noto-sans-sc", "@fontsource-variable/noto-serif-sc"]) {
  cpSync(join("node_modules", font, "LICENSE"), join(output, "web/licenses", font.split("/")[1] + "-OFL.txt"));
}
writeFileSync(join(output, "package.json"), JSON.stringify({
  name: manifest.name,
  version: manifest.version,
  private: true,
  dependencies: Object.fromEntries(runtime.map(name => [name, manifest.dependencies[name]])),
}, null, 2) + "\n");
cpSync("scripts/server.cjs", join(output, "server.js"));
cpSync("scripts/desk.cjs", join(output, "desk.cjs"));
cpSync("scripts/mcp.cjs", join(output, "mcp.cjs"));
