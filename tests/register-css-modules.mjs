import { statSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// Node 24 test-only preloader. TSC preserves CSS requests, but intentionally
// does not emit their assets. Map only real repository CSS Modules requested
// by compiled application files, with no production loader or global mocks.
const root = fileURLToPath(new URL("..", import.meta.url));
const originalSource = resolve(root, "src");
const compiledSource = resolve(process.env.WILDBENCH_TEST_OUT_DIR ?? resolve(root, "build/tests"), "src");
const styleUrls = new Set();
const tokens = `module.exports = new Proxy(Object.create(null), {
  get(_target, key) { return typeof key === "string" && key !== "__esModule" ? key : undefined; }
});`;

function within(rootDir, path) {
  const rel = relative(rootDir, path);
  return rel && rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel) ? rel : null;
}

registerHooks({
  resolve(specifier, context, next) {
    if (!/^\.\.?\//.test(specifier) || !context.parentURL?.startsWith("file:")) return next(specifier, context);
    const parent = fileURLToPath(context.parentURL);
    if (!within(compiledSource, parent)) return next(specifier, context);
    const emitted = resolve(dirname(parent), specifier);
    const rel = within(compiledSource, emitted);
    if (!rel) return next(specifier, context);
    if (specifier.endsWith(".module.css")) {
      const source = resolve(originalSource, rel);
      // A misspelled or deleted stylesheet must still fail resolution.
      if (!statSync(source, { throwIfNoEntry: false })?.isFile()) return next(specifier, context);
      const url = pathToFileURL(source).href;
      styleUrls.add(url);
      return { url, format: "commonjs", shortCircuit: true };
    }
    try {
      return next(specifier, context);
    } catch (error) {
      // Frontend Bundler resolution allows local dynamic import("./module").
      // Node can open the same emitted JS under our compiled test root only.
      if (!extname(specifier) && (error?.code === "ERR_MODULE_NOT_FOUND" || error?.code === "MODULE_NOT_FOUND") &&
          statSync(emitted + ".js", { throwIfNoEntry: false })?.isFile()) {
        return next(specifier + ".js", context);
      }
      throw error;
    }
  },
  load(url, context, next) {
    if (!styleUrls.has(url)) return next(url, context);
    return { format: "commonjs", source: tokens, shortCircuit: true };
  },
});
