import { connectMcp } from "../backend/mcp/stdio";
import { openSession, type Session } from "../backend/mcp/access";
import type { References } from "../backend/mcp/catalog";
import { logProblem, startupProblem } from "../backend/mcp/diagnostics";
import { launchRenderer } from "../backend/mcp/render";
import { MODEL_CATEGORIES, RECORD_CATEGORIES } from "../app/builder/model-preset-catalog";
import { catalogSearchIndex, recordSectionIds, searchCatalog } from "../app/builder/_catalog/model-library-filter";
import { combinationObservationsForCard, fixedCombinationObservation } from "../app/builder/public-combination-observations";
import { benchmarksForModel } from "../app/builder/model-benchmark-library";
import { rankingQuery, serviceLabel } from "../app/builder/_leaderboards/ranking-filters-data";

/** Bind the same offline catalog and task measures as the UI, without a browser session or storage. */
function references(): References {
  const sections = [...MODEL_CATEGORIES, ...RECORD_CATEGORIES];
  let index: ReturnType<typeof catalogSearchIndex> | null = null;
  return {
    sections, evaluationSections: recordSectionIds, observation: fixedCombinationObservation,
    combinations: combinationObservationsForCard, records: benchmarksForModel,
    ranking(dataset, query) {
      return rankingQuery(dataset, query, row => serviceLabel({ ...row, endpoint: undefined }));
    },
    search(terms) {
      if (!terms.length) return sections;
      index ??= catalogSearchIndex(sections, {}, {});
      return searchCatalog(sections, "all", index, terms);
    },
  };
}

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
      const session = openSession(args.slice(1), references(), version);
      try { console.log(JSON.stringify(await inspect(session))); }
      finally { session.store.close(); }
      return;
    }
    connectMcp(openSession(args, references(), version));
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    logProblem("mcp.start", error, startupProblem(error));
    process.exitCode = 1;
  }
}
