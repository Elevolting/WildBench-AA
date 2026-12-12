// After npm run build. The optional baseline points to a second clean, isolated source tree.
import { join, resolve, relative, extname } from "node:path";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { PackLibrary } from "../build/api/backend/work-library/pack.js";
import { WorkStore } from "../build/api/backend/work-library/store.js";

const excluded = new Set([".git", ".next", "build", "out", "node_modules", "next-env.d.ts",
  "src/app/builder/generated/catalog-index.json", "src/app/builder/generated/model-lineage-details.json",
  "src/shared/generated/preset-measures.json"]);
function entries(root, source, current = root) {
  const result = [];
  for (const file of readdirSync(current, { withFileTypes: true })) {
    const path = join(current, file.name);
    const name = relative(root, path).replaceAll("\\", "/");
    if (file.isSymbolicLink() || file.name.startsWith(".env") || file.name.endsWith(".tsbuildinfo") ||
        (source && excluded.has(name))) continue;
    if (file.isDirectory()) result.push(...entries(root, source, path));
    else if (file.isFile()) result.push({ name, bytes: statSync(path).size });
  }
  return result;
}
function total(files, where = () => true) {
  return files.filter(file => where(file.name)).reduce((bytes, file) => bytes + file.bytes, 0);
}
function tree(path) {
  const files = entries(path, true);
  return { files: files.length, bytes: total(files), providerIcons: total(files, n => n.startsWith("public/img/builder-providers/")) };
}

const temporary = mkdtempSync(join(tmpdir(), "wild-storage-size-"));
const store = new WorkStore(temporary);
const main = () => statSync(join(temporary, "workspace.sqlite")).size;
try {
  const empty = main();
  const packs = new PackLibrary(store);
  const ranking = packs.snapshot(packs.list().active);
  const packSize = () => statSync(join(temporary, "catalog-packs", "catalog.sqlite")).size;
  const builtin = packSize();
  packs.install(readFileSync("tests/work-pack-synthetic.json", "utf8"));
  const withFixture = packSize();
  packs.close();
  const { id, body } = ranking;
  store.save({ id, baseVersion: 0, operationId: "first", body });
  const first = main();
  // Alter only one field; retain immutable source measurements in every revision.
  for (let i = 1; i < 100; i++) {
    body.dataset.models[0].score = 65 + i / 1000;
    store.save({ id, baseVersion: i, operationId: "change-" + i, body });
  }
  const hundred = main();
  const icon = readFileSync("public/img/builder-providers/jd-official.png");
  const logo = "data:image/png;base64," + icon.toString("base64");
  for (let n = 0; n < 10; n++) {
    const asset = "copy-" + n;
    store.save({ id: asset, baseVersion: 0, operationId: asset, body: { id: asset, kind: "asset",
      document: JSON.stringify({ name: asset, color: "#45664D", logo }) } });
  }
  const files = entries(resolve(".next/standalone"), false);
  const result = {
    unit: "logical file bytes, no directory allocation, no symlinks", node: process.version,
    build: readFileSync(".next/standalone/.next/BUILD_ID", "utf8").trim(),
    baseline: process.argv[2] ? tree(resolve(process.argv[2])) : null, source: tree(process.cwd()),
    standaloneWithoutNode: {
      files: files.length, bytes: total(files), icons: total(files, n => n.startsWith("web/img/builder-providers/")),
      fonts: total(files, n => [".woff", ".woff2", ".ttf", ".otf"].includes(extname(n))),
      api: total(files, n => n.startsWith("api/")),
    },
    workspace: { empty, first, hundred, tenAssetsAdded: main(), ...store.assetStats(), backup: statSync(store.backup()).size },
    packDatabase: { builtin, withFixture },
  };
  console.log(JSON.stringify(result, null, 2));
} finally { store.close(); rmSync(temporary, { recursive: true, force: true }); }
