/**
 * index.ts
 *
 * ENTRY POINT
 *
 * Boots the MCP server with stdio transport.
 *
 * ⚠️  STDIO TRANSPORT NOTES:
 *   - StdioServerTransport reads JSON-RPC messages from stdin and writes
 *     responses to stdout.
 *   - Any output written to stdout (console.log, process.stdout.write) will
 *     corrupt the protocol stream. Use logger (stderr) everywhere else.
 *   - This file is intentionally minimal. Server config lives in server.ts.
 *
 * ENV LOADING:
 *   - ./bootstrap-env must be the FIRST import — it loads the project .env
 *     before any other module evaluates. This is required because modules
 *     like ./config/index.ts read process.env at import time (ESM evaluates
 *     all transitive imports before any module-level statement in this file
 *     runs), so a side-effect import is the only way to guarantee ordering.
 */

import "./bootstrap-env.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.js";
import { logger } from "./utils/logger.js";
import { config } from "./config/index.js";
import { clientRegistry } from "./config/clients.js";

async function main(): Promise<void> {
  // Load client credentials from the clients/ directory before starting
  clientRegistry.load();

  logger.info("Starting ads-analytics-mcp server", {
    logLevel: config.logLevel,
    clients: clientRegistry.getAll().map((c) => c.id),
  });

  const server = createServer();
  const transport = new StdioServerTransport();

  await server.connect(transport);

  logger.info("ads-analytics-mcp server connected via stdio — ready for requests");

  process.on("SIGINT", async () => {
    logger.info("Received SIGINT — shutting down");
    await server.close();
    process.exit(0);
  });

  process.on("SIGTERM", async () => {
    logger.info("Received SIGTERM — shutting down");
    await server.close();
    process.exit(0);
  });
}

main().catch((err) => {
  process.stderr.write(`Fatal startup error: ${String(err)}\n`);
  process.exit(1);
});
