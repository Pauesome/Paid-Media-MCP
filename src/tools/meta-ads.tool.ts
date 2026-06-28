/**
 * tools/meta-ads.tool.ts
 *
 * MCP TOOL DEFINITION — Meta Ads Campaign Performance
 */

import type { Tool, CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  MetaCampaignPerformanceInputSchema,
  MetaHourlyPerformanceInputSchema,
} from "../schemas/tool-inputs.schema.js";
import {
  getMetaCampaignPerformance,
  getMetaHourlyPerformance,
} from "../services/meta-ads.service.js";
import { clientRegistry } from "../config/clients.js";
import { logger } from "../utils/logger.js";

export const metaAdsTool: Tool = {
  name: "get_meta_campaign_performance",
  description: [
    "Retrieves Meta (Facebook/Instagram) campaign performance metrics for a client.",
    "Returns normalized metrics: spend, impressions, clicks, reach, CTR, CPC, CPM, conversions, CPA, conversion value, ROAS.",
    "Supports filtering by date range, ad account IDs, campaign IDs, and campaign status.",
    "Data is returned at campaign × day granularity.",
    "Use list_clients to see available client IDs.",
  ].join(" "),
  inputSchema: {
    type: "object",
    properties: {
      client_id: {
        type: "string",
        description:
          "Client identifier. Required when multiple clients are configured. Use list_clients to see available IDs.",
      },
      date_range_start: {
        type: "string",
        description: "Start date in YYYY-MM-DD format. Defaults to 30 days ago.",
      },
      date_range_end: {
        type: "string",
        description: "End date in YYYY-MM-DD format. Defaults to today.",
      },
      ad_account_ids: {
        type: "array",
        items: { type: "string" },
        description:
          "Override the client's default Meta ad account IDs (format: act_XXXXXXXXX or plain ID).",
      },
      campaign_ids: {
        type: "array",
        items: { type: "string" },
        description: "Filter to specific campaign IDs. Returns all campaigns if omitted.",
      },
      statuses: {
        type: "array",
        items: { type: "string", enum: ["ACTIVE", "PAUSED", "ENDED"] },
        description: "Filter by campaign status. Returns all statuses if omitted.",
      },
    },
    required: [],
    additionalProperties: false,
  },
};

export async function handleMetaAdsTool(rawInput: unknown): Promise<CallToolResult> {
  const parseResult = MetaCampaignPerformanceInputSchema.safeParse(rawInput);

  if (!parseResult.success) {
    logger.warn("get_meta_campaign_performance: invalid input", {
      errors: parseResult.error.flatten(),
    });
    return {
      content: [{ type: "text", text: `Invalid input: ${parseResult.error.message}` }],
      isError: true,
    };
  }

  try {
    const client = clientRegistry.resolve(parseResult.data.client_id);
    const result = await getMetaCampaignPerformance(parseResult.data, client);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error("get_meta_campaign_performance: handler error", { error: message });
    return {
      content: [{ type: "text", text: `Error fetching Meta Ads data: ${message}` }],
      isError: true,
    };
  }
}

// ── Hourly performance (dayparting) ──────────────────────────────────────────

export const metaAdsHourlyPerformanceTool: Tool = {
  name: "get_meta_hourly_performance",
  description: [
    "Returns Meta Ads performance broken down by hour-of-day (0–23) and day-of-week (MONDAY–SUNDAY) per campaign.",
    "Use for dayparting / ad-set scheduling analysis — identify when ads perform best and worst in the advertiser's audience time zone.",
    "Metrics per bucket: impressions, clicks, spend, conversions (from client.meta_ads.conversion_action), conversion_value, ctr, cpc, cpa, roas.",
    "Day-of-week is derived client-side from the Meta insights date; hours are buckets from Meta's hourly_stats_aggregated_by_audience_time_zone breakdown.",
  ].join(" "),
  inputSchema: {
    type: "object",
    properties: {
      client_id: { type: "string", description: "Client identifier. Use list_clients to see available IDs." },
      date_range_start: { type: "string", description: "YYYY-MM-DD. Defaults to 30 days ago." },
      date_range_end: { type: "string", description: "YYYY-MM-DD. Defaults to today." },
      ad_account_ids: {
        type: "array",
        items: { type: "string" },
        description: "Override the client's default Meta ad account IDs.",
      },
      campaign_ids: {
        type: "array",
        items: { type: "string" },
        description: "Filter to specific campaign IDs. Returns all campaigns if omitted.",
      },
    },
    required: [],
    additionalProperties: false,
  },
};

export async function handleMetaAdsHourlyPerformanceTool(rawInput: unknown): Promise<CallToolResult> {
  const parseResult = MetaHourlyPerformanceInputSchema.safeParse(rawInput);
  if (!parseResult.success) {
    return { content: [{ type: "text", text: `Invalid input: ${parseResult.error.message}` }], isError: true };
  }
  try {
    const client = clientRegistry.resolve(parseResult.data.client_id);
    const result = await getMetaHourlyPerformance(parseResult.data, client);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error("get_meta_hourly_performance: handler error", { error: message });
    return { content: [{ type: "text", text: `Error fetching Meta hourly performance: ${message}` }], isError: true };
  }
}
