import { openSession, type Session } from "../backend/mcp/access";
import { logProblem, startupProblem } from "../backend/mcp/diagnostics";
import { launchRenderer } from "../backend/mcp/render";

/** Explicit command only. Never write diagnostics to an MCP transport's stdout. */
async function inspect(session: Session) {
  const renderer = session.browser && await launchRenderer(session.browser);
  try {
    session.check(session.library);
    return { status: "ok", version: session.version, node: process.versions.node, libraryMatched: true,
      works: session.list().length, edit: session.edit.size, createFrom: session.create.size,
      exportDirectory: session.output !== null, browser: session.browser, browserVersion: renderer?.version() };
  } finally { await renderer?.close(); }
}

export async function startMcp(args: string[], version: string) {
  try {
    if (args[0] === "--check") {
      const session = openSession(args.slice(1), version);
      try { console.log(JSON.stringify(await inspect(session))); }
      finally { session.store.close(); }
      return;
    }
    const { connectMcp } = await import("../backend/mcp/stdio.js");
    connectMcp(openSession(args, version));
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    logProblem("mcp.start", error, startupProblem(error));
    process.exitCode = 1;
  }
}
