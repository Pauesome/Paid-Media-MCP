/**
 * tools/list-clients.tool.ts
 *
 * MCP TOOL DEFINITION — List Clients
 *
 * Discovery tool: returns all configured clients and their platforms.
 * Call this first when you don't know which client_id to use.
 */

import type { Tool, CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { clientRegistry } from "../config/clients.js";

export const listClientsTool: Tool = {
  name: "list_clients",
  description: [
    "Lists all configured accounts available in this MCP server.",
    "For each account, shows the ID (used in other tools), name, and which platforms are configured",
    "(google_ads, meta_ads, tiktok_ads).",
    "Call this first when you need to know which client_id to pass to other tools.",
  ].join(" "),
  inputSchema: {
    type: "object",
    properties: {},
    required: [],
    additionalProperties: false,
  },
};

export async function handleListClientsTool(_rawInput: unknown): Promise<CallToolResult> {
  const clients = clientRegistry.getAll().map((c) => ({
    id: c.id,
    name: c.name,
    platforms: [
      c.google_ads ? "google_ads" : null,
      c.meta_ads ? "meta_ads" : null,
      c.tiktok_ads ? "tiktok_ads" : null,
    ].filter(Boolean),
  }));

  return {
    content: [
      {
        type: "text",
        text: JSON.stringify({ count: clients.length, clients }, null, 2),
      },
    ],
  };
}
