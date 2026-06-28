/**
 * tools/tiktok-ads.tool.ts
 *
 * MCP TOOL DEFINITIONS — TikTok Ads (campaign + hourly + ad-level performance).
 * Mirrors meta-ads.tool.ts in shape.
 */

import type { Tool, CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  TikTokCampaignPerformanceInputSchema,
  TikTokHourlyPerformanceInputSchema,
  TikTokAdPerformanceInputSchema,
} from "../schemas/tool-inputs.schema.js";
import {
  getTikTokCampaignPerformance,
  getTikTokHourlyPerformance,
  getTikTokAdPerformance,
} from "../services/tiktok-ads.service.js";
import { clientRegistry } from "../config/clients.js";
import { logger } from "../utils/logger.js";

// ── Campaign performance ─────────────────────────────────────────────────────

export const tikTokAdsTool: Tool = {
  name: "get_tiktok_campaign_performance",
  description: [
    "Retrieves TikTok Ads campaign performance metrics for a client.",
    "Returns normalized metrics: spend, impressions, clicks, CTR, CPC, CPM, conversions, CPA, conversion value, ROAS.",
    "Supports filtering by date range, advertiser IDs, campaign IDs, and campaign status.",
    "Data is returned at campaign × day granularity from the TikTok Marketing API /report/integrated/get/ endpoint.",
  ].join(" "),
  inputSchema: {
    type: "object",
    properties: {
      client_id: { type: "string", description: "Client identifier. Use list_clients to see available IDs." },
      date_range_start: { type: "string", description: "YYYY-MM-DD. Defaults to 30 days ago." },
      date_range_end: { type: "string", description: "YYYY-MM-DD. Defaults to today." },
      advertiser_ids: {
        type: "array",
        items: { type: "string" },
        description: "Override the client's default TikTok advertiser ID.",
      },
      campaign_ids: {
        type: "array",
        items: { type: "string" },
        description: "Filter to specific campaign IDs. Returns all campaigns if omitted.",
      },
      statuses: {
        type: "array",
        items: { type: "string", enum: ["ACTIVE", "PAUSED", "ENDED"] },
        description: "Filter by campaign status.",
      },
    },
    required: [],
    additionalProperties: false,
  },
};

export async function handleTikTokAdsTool(rawInput: unknown): Promise<CallToolResult> {
  const parseResult = TikTokCampaignPerformanceInputSchema.safeParse(rawInput);
  if (!parseResult.success) {
    return {
      content: [{ type: "text", text: `Invalid input: ${parseResult.error.message}` }],
      isError: true,
    };
  }
  try {
    const client = clientRegistry.resolve(parseResult.data.client_id);
    const result = await getTikTokCampaignPerformance(parseResult.data, client);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error("get_tiktok_campaign_performance: handler error", { error: message });
    return {
      content: [{ type: "text", text: `Error fetching TikTok Ads data: ${message}` }],
      isError: true,
    };
  }
}

// ── Hourly performance ───────────────────────────────────────────────────────

export const tikTokHourlyPerformanceTool: Tool = {
  name: "get_tiktok_hourly_performance",
  description: [
    "Returns TikTok Ads performance broken down by hour-of-day (0–23) and day-of-week (MONDAY–SUNDAY) per campaign.",
    "Source: /report/integrated/get/ with stat_time_hour dimension. Hours are in the advertiser's account time zone.",
    "Use for dayparting / ad-schedule analysis. TikTok-specific peaks: lunch (12–14) and evening (19–23) in Spain.",
  ].join(" "),
  inputSchema: {
    type: "object",
    properties: {
      client_id: { type: "string", description: "Client identifier." },
      date_range_start: { type: "string", description: "YYYY-MM-DD. Defaults to 30 days ago." },
      date_range_end: { type: "string", description: "YYYY-MM-DD. Defaults to today." },
      advertiser_ids: {
        type: "array",
        items: { type: "string" },
        description: "Override the client's default advertiser ID.",
      },
      campaign_ids: {
        type: "array",
        items: { type: "string" },
        description: "Filter to specific campaign IDs.",
      },
    },
    required: [],
    additionalProperties: false,
  },
};

export async function handleTikTokHourlyPerformanceTool(rawInput: unknown): Promise<CallToolResult> {
  const parseResult = TikTokHourlyPerformanceInputSchema.safeParse(rawInput);
  if (!parseResult.success) {
    return { content: [{ type: "text", text: `Invalid input: ${parseResult.error.message}` }], isError: true };
  }
  try {
    const client = clientRegistry.resolve(parseResult.data.client_id);
    const result = await getTikTokHourlyPerformance(parseResult.data, client);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error("get_tiktok_hourly_performance: handler error", { error: message });
    return { content: [{ type: "text", text: `Error fetching TikTok hourly performance: ${message}` }], isError: true };
  }
}

// ── Ad-level performance ─────────────────────────────────────────────────────

export const tikTokAdPerformanceTool: Tool = {
  name: "get_tiktok_ad_performance",
  description: [
    "Returns TikTok Ads performance at the ad level (campaign → ad group → ad).",
    "Includes the four core video-engagement signals: video_play_actions, video_watched_2s, video_watched_6s, average_video_play_per_user.",
    "video_watched_2s / impressions = hold rate (best proxy for hook strength on TikTok). 2s hold < 30% = creative-refresh signal.",
  ].join(" "),
  inputSchema: {
    type: "object",
    properties: {
      client_id: { type: "string", description: "Client identifier." },
      date_range_start: { type: "string", description: "YYYY-MM-DD. Defaults to 30 days ago." },
      date_range_end: { type: "string", description: "YYYY-MM-DD. Defaults to today." },
      advertiser_ids: {
        type: "array",
        items: { type: "string" },
        description: "Override the client's default advertiser ID.",
      },
      campaign_ids: { type: "array", items: { type: "string" }, description: "Filter to specific campaign IDs." },
      adgroup_ids: { type: "array", items: { type: "string" }, description: "Filter to specific ad-group IDs." },
      ad_ids: { type: "array", items: { type: "string" }, description: "Filter to specific ad IDs." },
      statuses: {
        type: "array",
        items: { type: "string", enum: ["ACTIVE", "PAUSED", "ENDED"] },
        description: "Filter by ad status.",
      },
      limit: { type: "number", description: "Maximum number of ad rows. Default 100, max 500." },
    },
    required: [],
    additionalProperties: false,
  },
};

export async function handleTikTokAdPerformanceTool(rawInput: unknown): Promise<CallToolResult> {
  const parseResult = TikTokAdPerformanceInputSchema.safeParse(rawInput);
  if (!parseResult.success) {
    return { content: [{ type: "text", text: `Invalid input: ${parseResult.error.message}` }], isError: true };
  }
  try {
    const client = clientRegistry.resolve(parseResult.data.client_id);
    const result = await getTikTokAdPerformance(parseResult.data, client);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error("get_tiktok_ad_performance: handler error", { error: message });
    return { content: [{ type: "text", text: `Error fetching TikTok ad performance: ${message}` }], isError: true };
  }
}
