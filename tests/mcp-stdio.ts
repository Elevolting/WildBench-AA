import { startMcp } from "../src/cli/mcp";

if (require.main === module) startMcp(process.argv.slice(2), "0.0.0-test");
