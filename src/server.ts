/**
 * server.ts
 *
 * MCP SERVER CONFIGURATION
 *
 * Creates and configures the MCP Server instance.
 * Registers request handlers for:
 *   - ListTools   → returns all available tool definitions
 *   - CallTool    → dispatches to the correct tool handler
 *
 * Transport is configured in index.ts (entry point), not here.
 * This separation means the server could be tested without stdio transport.
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { allToolDefinitions, dispatchTool } from "./tools/index.js";
import { logger } from "./utils/logger.js";

export function createServer(): Server {
  const server = new Server(
    {
      name: "ads-analytics-mcp",
      version: "0.1.0",
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  // ── List Tools ──────────────────────────────────────────────────────────────
  // Called by the MCP client (e.g. Claude) on startup to discover available tools.

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    logger.debug("Server: handling ListTools request");
    return { tools: allToolDefinitions };
  });

  // ── Call Tool ───────────────────────────────────────────────────────────────
  // Called when Claude decides to invoke a specific tool.

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: toolArgs } = request.params;

    logger.info("Server: handling CallTool request", { tool: name });

    const result = await dispatchTool(name, toolArgs ?? {});

    if (result.isError) {
      logger.warn("Server: tool returned an error", { tool: name });
    }

    return result;
  });

  return server;
}
