/**
 * schemas/tool-inputs.schema.ts
 *
 * Zod schemas for validating MCP tool input arguments.
 *
 * Each tool receives a `params` object from the MCP client (Claude).
 * We validate and type these inputs at the tool layer before passing
 * them to services.
 */

import { z } from "zod";

// ── Shared input fields ───────────────────────────────────────────────────────

const ClientIdField = {
  client_id: z
    .string()
    .optional()
    .describe(
      "Client identifier. Required when multiple clients are configured. Use list_clients to see available IDs."
    ),
};

const DateRangeFields = {
  date_range_start: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Must be YYYY-MM-DD")
    .optional()
    .describe("Start date (YYYY-MM-DD). Defaults to 30 days ago."),
  date_range_end: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Must be YYYY-MM-DD")
    .optional()
    .describe("End date (YYYY-MM-DD). Defaults to today."),
};

// ── Google Ads tool input ─────────────────────────────────────────────────────

export const GoogleAdsCampaignPerformanceInputSchema = z.object({
  ...ClientIdField,
  ...DateRangeFields,
  customer_ids: z
    .array(z.string())
    .optional()
    .describe(
      "Override the client's default Google Ads account IDs. Useful when a client has multiple sub-accounts."
    ),
  campaign_ids: z
    .array(z.string())
    .optional()
    .describe("Filter to specific campaign IDs. Returns all campaigns if omitted."),
  statuses: z
    .array(z.enum(["ACTIVE", "PAUSED", "ENDED"]))
    .optional()
    .describe("Filter by campaign status. Returns all statuses if omitted."),
  aggregation: z
    .enum(["campaign", "campaign_day", "day"])
    .optional()
    .default("campaign")
    .describe(
      "Row granularity. 'campaign' (default): one row per campaign over the full period — ~30× smaller payload, suitable for audits and summaries. 'campaign_day': one row per campaign × day — needed for trend analysis. 'day': one row per day rolled up across campaigns — account-level timeseries."
    ),
});

export type GoogleAdsCampaignPerformanceInput = z.infer<
  typeof GoogleAdsCampaignPerformanceInputSchema
>;

export const GoogleAdsSearchTermsInputSchema = z.object({
  ...ClientIdField,
  ...DateRangeFields,
  customer_ids: z.array(z.string()).optional().describe(
    "Override the client's default Google Ads account IDs."
  ),
  campaign_ids: z.array(z.string()).optional().describe(
    "Filter to specific campaign IDs. Returns all campaigns if omitted."
  ),
  zero_conversions_only: z.boolean().optional().default(false).describe(
    "Return only search terms with zero conversions (wasted spend detection)."
  ),
  min_spend: z.number().nonnegative().optional().describe(
    "Minimum spend in account currency. Filters out low-spend terms below this threshold."
  ),
  limit: z.number().int().min(1).max(1000).optional().default(100).describe(
    "Maximum search terms to return, ranked by spend descending. Max 1000."
  ),
});
export type GoogleAdsSearchTermsInput = z.infer<typeof GoogleAdsSearchTermsInputSchema>;

export const GoogleAdsKeywordsInputSchema = z.object({
  ...ClientIdField,
  ...DateRangeFields,
  customer_ids: z.array(z.string()).optional().describe(
    "Override the client's default Google Ads account IDs."
  ),
  campaign_ids: z.array(z.string()).optional().describe(
    "Filter to specific campaign IDs. Returns all campaigns if omitted."
  ),
  min_impressions: z.number().int().min(0).optional().default(0).describe(
    "Minimum impressions to include a keyword. Use 100 to focus on keywords with enough data for reliable QS."
  ),
  statuses: z.array(z.enum(["ACTIVE", "PAUSED"])).optional().describe(
    "Filter by keyword status. Returns all statuses if omitted."
  ),
  limit: z.number().int().min(1).max(1000).optional().default(100).describe(
    "Maximum keywords to return, ranked by spend descending. Max 1000."
  ),
});
export type GoogleAdsKeywordsInput = z.infer<typeof GoogleAdsKeywordsInputSchema>;

export const GoogleAdsImpressionShareInputSchema = z.object({
  ...ClientIdField,
  ...DateRangeFields,
  customer_ids: z.array(z.string()).optional().describe(
    "Override the client's default Google Ads account IDs."
  ),
  campaign_ids: z.array(z.string()).optional().describe(
    "Filter to specific campaign IDs. Returns all campaigns if omitted."
  ),
  statuses: z.array(z.enum(["ACTIVE", "PAUSED", "ENDED"])).optional().describe(
    "Filter by campaign status. Returns all statuses if omitted."
  ),
});
export type GoogleAdsImpressionShareInput = z.infer<typeof GoogleAdsImpressionShareInputSchema>;

export const GoogleAdsHourlyPerformanceInputSchema = z.object({
  ...ClientIdField,
  ...DateRangeFields,
  customer_ids: z.array(z.string()).optional().describe(
    "Override the client's default Google Ads account IDs."
  ),
  campaign_ids: z.array(z.string()).optional().describe(
    "Filter to specific campaign IDs. Returns all campaigns if omitted."
  ),
});
export type GoogleAdsHourlyPerformanceInput = z.infer<typeof GoogleAdsHourlyPerformanceInputSchema>;

// ── Meta Ads tool input ───────────────────────────────────────────────────────

export const MetaCampaignPerformanceInputSchema = z.object({
  ...ClientIdField,
  ...DateRangeFields,
  ad_account_ids: z
    .array(z.string())
    .optional()
    .describe(
      "Override the client's default Meta ad account IDs (format: act_XXXXXXXXX or plain ID)."
    ),
  campaign_ids: z
    .array(z.string())
    .optional()
    .describe("Filter to specific campaign IDs. Returns all campaigns if omitted."),
  statuses: z
    .array(z.enum(["ACTIVE", "PAUSED", "ENDED"]))
    .optional()
    .describe("Filter by campaign status. Returns all statuses if omitted."),
});

export type MetaCampaignPerformanceInput = z.infer<typeof MetaCampaignPerformanceInputSchema>;

export const MetaHourlyPerformanceInputSchema = z.object({
  ...ClientIdField,
  ...DateRangeFields,
  ad_account_ids: z.array(z.string()).optional().describe(
    "Override the client's default Meta ad account IDs."
  ),
  campaign_ids: z.array(z.string()).optional().describe(
    "Filter to specific campaign IDs. Returns all campaigns if omitted."
  ),
});
export type MetaHourlyPerformanceInput = z.infer<typeof MetaHourlyPerformanceInputSchema>;

// ── Meta — opportunity score / recommendations ───────────────────────────────

export const MetaOpportunityScoreInputSchema = z.object({
  ...ClientIdField,
  ad_account_ids: z
    .array(z.string())
    .optional()
    .describe(
      "Override the client's default Meta ad account IDs. Each ID is queried independently."
    ),
});
export type MetaOpportunityScoreInput = z.infer<typeof MetaOpportunityScoreInputSchema>;

// ── Meta — auction-ranking benchmarks ────────────────────────────────────────

export const MetaAuctionRankingsInputSchema = z.object({
  ...ClientIdField,
  ...DateRangeFields,
  ad_account_ids: z
    .array(z.string())
    .optional()
    .describe("Override the client's default Meta ad account IDs."),
  campaign_ids: z
    .array(z.string())
    .optional()
    .describe("Filter to specific campaign IDs. Returns all campaigns if omitted."),
  ad_ids: z
    .array(z.string())
    .optional()
    .describe("Filter to specific ad IDs. Returns all ads if omitted."),
  min_impressions: z
    .number()
    .int()
    .min(0)
    .optional()
    .default(1000)
    .describe(
      "Drop ads below this impression threshold — Meta only assigns ranking labels above ~1000 impressions/week. Default 1000."
    ),
});
export type MetaAuctionRankingsInput = z.infer<typeof MetaAuctionRankingsInputSchema>;

// ── Meta — anomaly signal (client-side computed) ─────────────────────────────

export const MetaAnomalySignalInputSchema = z.object({
  ...ClientIdField,
  ...DateRangeFields,
  ad_account_ids: z
    .array(z.string())
    .optional()
    .describe("Override the client's default Meta ad account IDs."),
  campaign_ids: z
    .array(z.string())
    .optional()
    .describe("Filter to specific campaign IDs. Returns all campaigns if omitted."),
  baseline_days: z
    .number()
    .int()
    .min(7)
    .max(60)
    .optional()
    .default(14)
    .describe(
      "Length of the rolling baseline window (days) used to compute mean/std per campaign × metric. Default 14."
    ),
  z_threshold: z
    .number()
    .min(1)
    .max(5)
    .optional()
    .default(2)
    .describe(
      "Absolute Z-score threshold above which a daily bucket is flagged as anomalous. Default 2.0."
    ),
  metrics: z
    .array(z.enum(["ctr", "cpm", "cpc", "cpa", "spend", "conversions"]))
    .optional()
    .describe("Subset of metrics to evaluate. Defaults to all six when omitted."),
});
export type MetaAnomalySignalInput = z.infer<typeof MetaAnomalySignalInputSchema>;

// ── TikTok Ads tool input ─────────────────────────────────────────────────────

export const TikTokCampaignPerformanceInputSchema = z.object({
  ...ClientIdField,
  ...DateRangeFields,
  advertiser_ids: z
    .array(z.string())
    .optional()
    .describe(
      "Override the client's default TikTok advertiser ID. Each ID is queried independently."
    ),
  campaign_ids: z
    .array(z.string())
    .optional()
    .describe("Filter to specific campaign IDs. Returns all campaigns if omitted."),
  statuses: z
    .array(z.enum(["ACTIVE", "PAUSED", "ENDED"]))
    .optional()
    .describe("Filter by campaign status. Returns all statuses if omitted."),
});
export type TikTokCampaignPerformanceInput = z.infer<typeof TikTokCampaignPerformanceInputSchema>;

export const TikTokHourlyPerformanceInputSchema = z.object({
  ...ClientIdField,
  ...DateRangeFields,
  advertiser_ids: z
    .array(z.string())
    .optional()
    .describe("Override the client's default TikTok advertiser ID."),
  campaign_ids: z
    .array(z.string())
    .optional()
    .describe("Filter to specific campaign IDs. Returns all campaigns if omitted."),
});
export type TikTokHourlyPerformanceInput = z.infer<typeof TikTokHourlyPerformanceInputSchema>;

export const TikTokAdPerformanceInputSchema = z.object({
  ...ClientIdField,
  ...DateRangeFields,
  advertiser_ids: z.array(z.string()).optional().describe("Override the client's default advertiser ID."),
  campaign_ids: z.array(z.string()).optional().describe("Filter to specific campaign IDs."),
  adgroup_ids: z.array(z.string()).optional().describe("Filter to specific ad-group IDs (TikTok's adset equivalent)."),
  ad_ids: z.array(z.string()).optional().describe("Filter to specific ad IDs."),
  statuses: z
    .array(z.enum(["ACTIVE", "PAUSED", "ENDED"]))
    .optional()
    .describe("Filter by ad status. Returns all statuses if omitted."),
  limit: z
    .number()
    .int()
    .min(1)
    .max(500)
    .optional()
    .default(100)
    .describe("Maximum number of ad rows to return. Defaults to 100."),
});
export type TikTokAdPerformanceInput = z.infer<typeof TikTokAdPerformanceInputSchema>;

export const TikTokCreativeMetadataInputSchema = z.object({
  ...ClientIdField,
  advertiser_ids: z.array(z.string()).optional().describe("Override the client's default advertiser ID."),
  campaign_ids: z.array(z.string()).optional().describe("Filter to ads within these campaigns."),
  adgroup_ids: z.array(z.string()).optional().describe("Filter to ads within these ad groups."),
  ad_ids: z.array(z.string()).optional().describe("Filter to specific ad IDs."),
  limit: z
    .number()
    .int()
    .min(1)
    .max(200)
    .optional()
    .default(50)
    .describe("Maximum number of ads to return. Defaults to 50."),
});
export type TikTokCreativeMetadataInput = z.infer<typeof TikTokCreativeMetadataInputSchema>;

export const TikTokAuctionRankingsInputSchema = z.object({
  ...ClientIdField,
  ...DateRangeFields,
  advertiser_ids: z.array(z.string()).optional().describe("Override the client's default advertiser ID."),
  campaign_ids: z.array(z.string()).optional().describe("Filter to specific campaign IDs."),
  ad_ids: z.array(z.string()).optional().describe("Filter to specific ad IDs."),
  min_impressions: z
    .number()
    .int()
    .min(0)
    .optional()
    .default(1000)
    .describe(
      "Drop ads below this impression threshold — TikTok only assigns reliable video-quality scores above ~1000 impressions/week. Default 1000."
    ),
});
export type TikTokAuctionRankingsInput = z.infer<typeof TikTokAuctionRankingsInputSchema>;

export const TikTokAnomalySignalInputSchema = z.object({
  ...ClientIdField,
  ...DateRangeFields,
  advertiser_ids: z.array(z.string()).optional().describe("Override the client's default advertiser ID."),
  campaign_ids: z.array(z.string()).optional().describe("Filter to specific campaign IDs."),
  baseline_days: z
    .number()
    .int()
    .min(7)
    .max(60)
    .optional()
    .default(14)
    .describe("Length of the rolling baseline window (days). Default 14."),
  z_threshold: z
    .number()
    .min(1)
    .max(5)
    .optional()
    .default(2)
    .describe("Absolute Z-score threshold for flagging a daily bucket. Default 2.0."),
  metrics: z
    .array(z.enum(["ctr", "cpm", "cpc", "cpa", "spend", "conversions"]))
    .optional()
    .describe("Subset of metrics to evaluate. Defaults to all six when omitted."),
});
export type TikTokAnomalySignalInput = z.infer<typeof TikTokAnomalySignalInputSchema>;
