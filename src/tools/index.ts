/**
 * tools/index.ts
 *
 * TOOL REGISTRY
 *
 * Central registry that maps tool names to their definitions and handlers.
 * The MCP server imports from here — it never imports individual tool files directly.
 *
 * To add a new tool:
 *   1. Create a new file in src/tools/ following the existing pattern
 *   2. Export a Tool definition and a handler function
 *   3. Add an entry to TOOL_REGISTRY below
 */

import type { Tool, CallToolResult } from "@modelcontextprotocol/sdk/types.js";

import { listClientsTool, handleListClientsTool } from "./list-clients.tool.js";
import {
  googleAdsTool,
  handleGoogleAdsTool,
  googleAdsSearchTermsTool,
  handleGoogleAdsSearchTermsTool,
  googleAdsKeywordsTool,
  handleGoogleAdsKeywordsTool,
  googleAdsImpressionShareTool,
  handleGoogleAdsImpressionShareTool,
  googleAdsHourlyPerformanceTool,
  handleGoogleAdsHourlyPerformanceTool,
} from "./google-ads.tool.js";
import {
  metaAdsTool,
  handleMetaAdsTool,
  metaAdsHourlyPerformanceTool,
  handleMetaAdsHourlyPerformanceTool,
} from "./meta-ads.tool.js";
import {
  metaOpportunityScoreTool,
  handleMetaOpportunityScoreTool,
  metaAuctionRankingsTool,
  handleMetaAuctionRankingsTool,
  metaAnomalySignalTool,
  handleMetaAnomalySignalTool,
} from "./meta-account-insights.tool.js";
import {
  tikTokAdsTool,
  handleTikTokAdsTool,
  tikTokHourlyPerformanceTool,
  handleTikTokHourlyPerformanceTool,
  tikTokAdPerformanceTool,
  handleTikTokAdPerformanceTool,
} from "./tiktok-ads.tool.js";
import {
  tikTokAuctionRankingsTool,
  handleTikTokAuctionRankingsTool,
  tikTokAnomalySignalTool,
  handleTikTokAnomalySignalTool,
} from "./tiktok-account-insights.tool.js";

interface ToolRegistryEntry {
  definition: Tool;
  handler: (input: unknown) => Promise<CallToolResult>;
}

const TOOL_REGISTRY: ToolRegistryEntry[] = [
  { definition: listClientsTool, handler: handleListClientsTool },
  // Google Ads — campaign + search terms + keywords + impression share + hourly
  { definition: googleAdsTool, handler: handleGoogleAdsTool },
  { definition: googleAdsSearchTermsTool, handler: handleGoogleAdsSearchTermsTool },
  { definition: googleAdsKeywordsTool, handler: handleGoogleAdsKeywordsTool },
  { definition: googleAdsImpressionShareTool, handler: handleGoogleAdsImpressionShareTool },
  { definition: googleAdsHourlyPerformanceTool, handler: handleGoogleAdsHourlyPerformanceTool },
  // Meta Ads — campaign + hourly
  { definition: metaAdsTool, handler: handleMetaAdsTool },
  { definition: metaAdsHourlyPerformanceTool, handler: handleMetaAdsHourlyPerformanceTool },
  // Meta Ads — account-level insights (opportunity score, auction rankings, anomaly signal)
  { definition: metaOpportunityScoreTool, handler: handleMetaOpportunityScoreTool },
  { definition: metaAuctionRankingsTool, handler: handleMetaAuctionRankingsTool },
  { definition: metaAnomalySignalTool, handler: handleMetaAnomalySignalTool },
  // TikTok Ads — campaign + hourly + ad-level
  { definition: tikTokAdsTool, handler: handleTikTokAdsTool },
  { definition: tikTokHourlyPerformanceTool, handler: handleTikTokHourlyPerformanceTool },
  { definition: tikTokAdPerformanceTool, handler: handleTikTokAdPerformanceTool },
  // TikTok Ads — account-level insights (auction rankings, anomaly signal)
  { definition: tikTokAuctionRankingsTool, handler: handleTikTokAuctionRankingsTool },
  { definition: tikTokAnomalySignalTool, handler: handleTikTokAnomalySignalTool },
];

export const allToolDefinitions: Tool[] = TOOL_REGISTRY.map((entry) => entry.definition);

export async function dispatchTool(
  toolName: string,
  input: unknown
): Promise<CallToolResult> {
  const entry = TOOL_REGISTRY.find((e) => e.definition.name === toolName);

  if (!entry) {
    return {
      content: [
        {
          type: "text",
          text: `Unknown tool: "${toolName}". Available tools: ${allToolDefinitions.map((t) => t.name).join(", ")}`,
        },
      ],
      isError: true,
    };
  }

  return entry.handler(input);
}
