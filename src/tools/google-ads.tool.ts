/**
 * tools/google-ads.tool.ts
 *
 * MCP TOOL DEFINITION — Google Ads Campaign Performance
 */

import type { Tool, CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  GoogleAdsCampaignPerformanceInputSchema,
  GoogleAdsSearchTermsInputSchema,
  GoogleAdsKeywordsInputSchema,
  GoogleAdsImpressionShareInputSchema,
  GoogleAdsHourlyPerformanceInputSchema,
} from "../schemas/tool-inputs.schema.js";
import {
  getGoogleAdsCampaignPerformance,
  getGoogleAdsSearchTerms,
  getGoogleAdsKeywords,
  getGoogleAdsImpressionShare,
  getGoogleAdsHourlyPerformance,
} from "../services/google-ads.service.js";
import { clientRegistry } from "../config/clients.js";
import { logger } from "../utils/logger.js";

export const googleAdsTool: Tool = {
  name: "get_google_ads_campaign_performance",
  description: [
    "Retrieves Google Ads campaign performance metrics for a client.",
    "Returns normalized metrics: spend, impressions, clicks, CTR, CPC, CPM, conversions, CPA, conversion value, ROAS, plus bidding_strategy_type and channel_type.",
    "Default aggregation = 'campaign' (one row per campaign over the full period). Pass aggregation='campaign_day' for trend analysis or 'day' for account-level timeseries.",
    "Supports filtering by date range, campaign IDs, and campaign status.",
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
      customer_ids: {
        type: "array",
        items: { type: "string" },
        description:
          "Override the client's default Google Ads account IDs. Useful for clients with multiple sub-accounts.",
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
      aggregation: {
        type: "string",
        enum: ["campaign", "campaign_day", "day"],
        description:
          "Row granularity. 'campaign' (default) = one row per campaign, totals over the full period. 'campaign_day' = one row per campaign × day (trend analysis). 'day' = one row per day rolled up across campaigns.",
      },
    },
    required: [],
    additionalProperties: false,
  },
};

export const googleAdsSearchTermsTool: Tool = {
  name: "get_google_ads_search_terms",
  description: [
    "Retrieves search term performance data from Google Ads.",
    "Identifies wasted spend: terms with budget consumed but zero conversions.",
    "Returns total_spend, wasted_spend, and wasted_spend_pct at the response level.",
    "Use zero_conversions_only=true to focus exclusively on wasted spend.",
    "Use min_spend to filter out negligible terms.",
    "Use list_clients to see available client IDs.",
  ].join(" "),
  inputSchema: {
    type: "object",
    properties: {
      client_id: { type: "string", description: "Client identifier. Required when multiple clients are configured." },
      date_range_start: { type: "string", description: "Start date (YYYY-MM-DD). Defaults to 30 days ago." },
      date_range_end: { type: "string", description: "End date (YYYY-MM-DD). Defaults to today." },
      customer_ids: { type: "array", items: { type: "string" }, description: "Override the client's default Google Ads account IDs." },
      campaign_ids: { type: "array", items: { type: "string" }, description: "Filter to specific campaign IDs." },
      zero_conversions_only: { type: "boolean", description: "Return only terms with zero conversions (wasted spend). Default false." },
      min_spend: { type: "number", description: "Minimum spend in account currency to include a term." },
      limit: { type: "number", description: "Max search terms to return, ranked by spend desc. Default 100." },
    },
    required: [],
    additionalProperties: false,
  },
};

export const googleAdsKeywordsTool: Tool = {
  name: "get_google_ads_keywords",
  description: [
    "Retrieves keyword performance and Quality Score data from Google Ads.",
    "Returns quality_score_distribution summarising QS spread across the account.",
    "Quality Score 1–4 keywords are flagged for optimization — low QS raises CPC.",
    "Use min_impressions=100 to focus on keywords with enough data for reliable QS.",
    "Use list_clients to see available client IDs.",
  ].join(" "),
  inputSchema: {
    type: "object",
    properties: {
      client_id: { type: "string", description: "Client identifier. Required when multiple clients are configured." },
      date_range_start: { type: "string", description: "Start date (YYYY-MM-DD). Defaults to 30 days ago." },
      date_range_end: { type: "string", description: "End date (YYYY-MM-DD). Defaults to today." },
      customer_ids: { type: "array", items: { type: "string" }, description: "Override the client's default Google Ads account IDs." },
      campaign_ids: { type: "array", items: { type: "string" }, description: "Filter to specific campaign IDs." },
      min_impressions: { type: "number", description: "Minimum impressions to include a keyword. Use 100 for reliable QS data." },
      statuses: { type: "array", items: { type: "string", enum: ["ACTIVE", "PAUSED"] }, description: "Filter by keyword status." },
      limit: { type: "number", description: "Max keywords to return, ranked by spend desc. Default 100." },
    },
    required: [],
    additionalProperties: false,
  },
};

export const googleAdsImpressionShareTool: Tool = {
  name: "get_google_ads_impression_share",
  description: [
    "Retrieves impression share metrics for Search and Performance Max campaigns.",
    "Shows what fraction of eligible impressions each campaign is winning.",
    "Breaks down impression share loss into budget-lost vs rank-lost.",
    "estimated_missed_impressions shows the scale of the opportunity.",
    "Budget-lost IS > 20% = increase budget. Rank-lost IS > 30% = improve bids/QS.",
    "Use list_clients to see available client IDs.",
  ].join(" "),
  inputSchema: {
    type: "object",
    properties: {
      client_id: { type: "string", description: "Client identifier. Required when multiple clients are configured." },
      date_range_start: { type: "string", description: "Start date (YYYY-MM-DD). Defaults to 30 days ago." },
      date_range_end: { type: "string", description: "End date (YYYY-MM-DD). Defaults to today." },
      customer_ids: { type: "array", items: { type: "string" }, description: "Override the client's default Google Ads account IDs." },
      campaign_ids: { type: "array", items: { type: "string" }, description: "Filter to specific campaign IDs." },
      statuses: { type: "array", items: { type: "string", enum: ["ACTIVE", "PAUSED", "ENDED"] }, description: "Filter by campaign status." },
    },
    required: [],
    additionalProperties: false,
  },
};

export async function handleGoogleAdsTool(rawInput: unknown): Promise<CallToolResult> {
  const parseResult = GoogleAdsCampaignPerformanceInputSchema.safeParse(rawInput);

  if (!parseResult.success) {
    logger.warn("get_google_ads_campaign_performance: invalid input", {
      errors: parseResult.error.flatten(),
    });
    return {
      content: [{ type: "text", text: `Invalid input: ${parseResult.error.message}` }],
      isError: true,
    };
  }

  try {
    const client = clientRegistry.resolve(parseResult.data.client_id);
    const result = await getGoogleAdsCampaignPerformance(parseResult.data, client);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error("get_google_ads_campaign_performance: handler error", { error: message });
    return {
      content: [{ type: "text", text: `Error fetching Google Ads data: ${message}` }],
      isError: true,
    };
  }
}

export async function handleGoogleAdsSearchTermsTool(rawInput: unknown): Promise<CallToolResult> {
  const parseResult = GoogleAdsSearchTermsInputSchema.safeParse(rawInput);

  if (!parseResult.success) {
    logger.warn("get_google_ads_search_terms: invalid input", { errors: parseResult.error.flatten() });
    return {
      content: [{ type: "text", text: `Invalid input: ${parseResult.error.message}` }],
      isError: true,
    };
  }

  try {
    const client = clientRegistry.resolve(parseResult.data.client_id);
    const result = await getGoogleAdsSearchTerms(parseResult.data, client);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error("get_google_ads_search_terms: handler error", { error: message });
    return {
      content: [{ type: "text", text: `Error fetching search terms: ${message}` }],
      isError: true,
    };
  }
}

export async function handleGoogleAdsKeywordsTool(rawInput: unknown): Promise<CallToolResult> {
  const parseResult = GoogleAdsKeywordsInputSchema.safeParse(rawInput);

  if (!parseResult.success) {
    logger.warn("get_google_ads_keywords: invalid input", { errors: parseResult.error.flatten() });
    return {
      content: [{ type: "text", text: `Invalid input: ${parseResult.error.message}` }],
      isError: true,
    };
  }

  try {
    const client = clientRegistry.resolve(parseResult.data.client_id);
    const result = await getGoogleAdsKeywords(parseResult.data, client);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error("get_google_ads_keywords: handler error", { error: message });
    return {
      content: [{ type: "text", text: `Error fetching keywords: ${message}` }],
      isError: true,
    };
  }
}

export async function handleGoogleAdsImpressionShareTool(rawInput: unknown): Promise<CallToolResult> {
  const parseResult = GoogleAdsImpressionShareInputSchema.safeParse(rawInput);

  if (!parseResult.success) {
    logger.warn("get_google_ads_impression_share: invalid input", { errors: parseResult.error.flatten() });
    return {
      content: [{ type: "text", text: `Invalid input: ${parseResult.error.message}` }],
      isError: true,
    };
  }

  try {
    const client = clientRegistry.resolve(parseResult.data.client_id);
    const result = await getGoogleAdsImpressionShare(parseResult.data, client);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error("get_google_ads_impression_share: handler error", { error: message });
    return {
      content: [{ type: "text", text: `Error fetching impression share: ${message}` }],
      isError: true,
    };
  }
}

// ── Hourly performance (dayparting) ──────────────────────────────────────────

export const googleAdsHourlyPerformanceTool: Tool = {
  name: "get_google_ads_hourly_performance",
  description: [
    "Returns Google Ads performance broken down by hour-of-day (0–23) and day-of-week (MONDAY–SUNDAY) per campaign.",
    "Use for dayparting / ad-schedule analysis — identify when ads perform best and worst, inform ad_schedule bid adjustments.",
    "Metrics per bucket: impressions, clicks, spend, conversions, conversion_value, ctr, cpc, cpa, roas.",
    "Hours are in the advertiser's time zone as configured in Google Ads.",
  ].join(" "),
  inputSchema: {
    type: "object",
    properties: {
      client_id: { type: "string", description: "Client identifier. Use list_clients to see available IDs." },
      date_range_start: { type: "string", description: "YYYY-MM-DD. Defaults to 30 days ago." },
      date_range_end: { type: "string", description: "YYYY-MM-DD. Defaults to today." },
      customer_ids: {
        type: "array",
        items: { type: "string" },
        description: "Override the client's default Google Ads account IDs.",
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

export async function handleGoogleAdsHourlyPerformanceTool(rawInput: unknown): Promise<CallToolResult> {
  const parseResult = GoogleAdsHourlyPerformanceInputSchema.safeParse(rawInput);
  if (!parseResult.success) {
    return { content: [{ type: "text", text: `Invalid input: ${parseResult.error.message}` }], isError: true };
  }
  try {
    const client = clientRegistry.resolve(parseResult.data.client_id);
    const result = await getGoogleAdsHourlyPerformance(parseResult.data, client);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error("get_google_ads_hourly_performance: handler error", { error: message });
    return { content: [{ type: "text", text: `Error fetching hourly performance: ${message}` }], isError: true };
  }
}
