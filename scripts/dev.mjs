import { fork } from "node:child_process";
import { createRequire } from "node:module";
import { once } from "node:events";
import { startServer } from "../build/api/backend/server.js";

const require = createRequire(import.meta.url);
const api = startServer(process.cwd(), null, 0);
await once(api, "listening");
const frontend = fork(require.resolve("next/dist/bin/next"), ["dev", ...process.argv.slice(2)], {
  env: { ...process.env, WILDBENCH_API_PORT: String(api.address().port) },
});
frontend.once("exit", code => {
  api.close();
  process.exitCode = code ?? 1;
});
