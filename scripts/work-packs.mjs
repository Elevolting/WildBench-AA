import { readFileSync, statSync, writeFileSync } from "node:fs";
import { PackLibrary } from "../build/api/backend/work-library/pack.js";
import { WorkStore } from "../build/api/backend/work-library/store.js";

const [action, root, arg, output, ...extra] = process.argv.slice(2);
const usage = "list LIB | install LIB FILE | select LIB SHA256 | export LIB SHA256 NEW_FILE | snapshot LIB SHA256 NEW_FILE";
if (!root || extra.length || !["list", "install", "select", "snapshot", "export"].includes(action)) throw new Error(usage);
const store = new WorkStore(root, { create: false });
try {
  const library = new PackLibrary(store);
  try {
    if (action === "list" && !arg) console.log(JSON.stringify(library.list(), null, 2));
    else if (action === "install" && arg && !output) {
      const file = statSync(arg);
      if (!file.isFile() || file.size > 4 * 1024 * 1024) throw new Error("Expected a JSON pack no larger than 4 MiB");
      console.log(JSON.stringify(library.install(readFileSync(arg, "utf8")), null, 2));
    } else if (action === "select" && arg && !output) {
      console.log(JSON.stringify(library.select(arg, library.list().active), null, 2));
    } else if (["snapshot", "export"].includes(action) && arg && output) {
      const result = action === "export" ? library.export(arg) : library.snapshot(arg);
      writeFileSync(output, JSON.stringify(result, null, 2) + "\n", { flag: "wx", mode: 0o600 });
      console.log(output);
    } else throw new Error(usage);
  } finally { library.close(); }
} finally { store.close(); }
