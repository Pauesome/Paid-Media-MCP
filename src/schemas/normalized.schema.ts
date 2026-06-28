/**
 * schemas/normalized.schema.ts
 *
 * The shared normalized metric schema used across all platforms.
 *
 * DESIGN RATIONALE
 * ────────────────
 * Google Ads and Meta return data in different shapes with different field names,
 * data types, and metric definitions. This schema defines a common language that
 * both adapters must translate into. Downstream tools only ever see
 * NormalizedCampaignMetrics — never raw API shapes.
 *
 * Fields that are platform-specific (e.g. reach from Meta) are optional so that
 * the schema remains valid for both platforms without forcing fake values.
 *
 * All currency values are in the account's native currency (recorded in `currency`).
 * Cross-currency comparison is out of scope for now.
 */

import { z } from "zod";

// ── Enums ────────────────────────────────────────────────────────────────────

export const PlatformSchema = z.enum(["google_ads", "meta_ads", "tiktok_ads"]);
export type Platform = z.infer<typeof PlatformSchema>;

export const CampaignStatusSchema = z.enum(["ACTIVE", "PAUSED", "ENDED", "UNKNOWN"]);
export type CampaignStatus = z.infer<typeof CampaignStatusSchema>;

// ── Core normalized schema ───────────────────────────────────────────────────

export const NormalizedCampaignMetricsSchema = z.object({
  // ── Identity ───────────────────────────────────────────────────────────────
  platform: PlatformSchema,
  account_id: z.string().describe("Platform-specific account identifier"),
  account_name: z.string().describe("Human-readable account name"),
  campaign_id: z.string().describe("Platform-specific campaign identifier"),
  campaign_name: z.string().describe("Human-readable campaign name"),

  // ── Time dimension ─────────────────────────────────────────────────────────
  // `date` is the aggregation date when data is daily, or the start date when rolled up.
  date: z.string().describe("ISO 8601 date (YYYY-MM-DD) for this data point"),
  date_range_start: z.string().describe("Start of the query date range (YYYY-MM-DD)"),
  date_range_end: z.string().describe("End of the query date range (YYYY-MM-DD)"),

  // ── Delivery metrics ───────────────────────────────────────────────────────
  impressions: z.number().int().nonnegative(),
  clicks: z.number().int().nonnegative(),
  // reach is Meta-specific but typed optionally to keep the schema unified
  reach: z.number().int().nonnegative().optional().describe("Unique users reached (Meta only)"),

  // ── Cost metrics ───────────────────────────────────────────────────────────
  spend: z.number().nonnegative().describe("Total spend in account currency"),
  currency: z.string().length(3).describe("ISO 4217 currency code, e.g. USD"),

  // ── Efficiency rates ───────────────────────────────────────────────────────
  // These are derived from the raw counts above, but are pre-computed for convenience.
  // Never trust rates from the API directly — always recompute from raw counts.
  ctr: z.number().nonnegative().describe("Click-through rate: clicks / impressions"),
  cpc: z.number().nonnegative().describe("Cost per click: spend / clicks"),
  cpm: z.number().nonnegative().describe("Cost per mille: (spend / impressions) * 1000"),

  // ── Conversion metrics ────────────────────────────────────────────────────
  conversions: z.number().nonnegative().describe("Number of conversion events"),
  conversion_value: z
    .number()
    .nonnegative()
    .describe("Total value of conversions in account currency"),
  cpa: z.number().nonnegative().describe("Cost per acquisition: spend / conversions"),
  roas: z.number().nonnegative().describe("Return on ad spend: conversion_value / spend"),

  // ── Campaign metadata ─────────────────────────────────────────────────────
  status: CampaignStatusSchema,
  objective: z
    .string()
    .optional()
    .describe("Campaign objective, e.g. CONVERSIONS, BRAND_AWARENESS, TRAFFIC"),
  channel_type: z
    .string()
    .optional()
    .describe("Ad channel sub-type, e.g. SEARCH, DISPLAY, SOCIAL, VIDEO"),
  bidding_strategy_type: z
    .string()
    .optional()
    .describe(
      "Platform bidding strategy, e.g. TARGET_CPA, TARGET_ROAS, MAXIMIZE_CONVERSIONS, MANUAL_CPC, ENHANCED_CPC. Absent for platforms that don't expose this (Meta)."
    ),
});

export type NormalizedCampaignMetrics = z.infer<typeof NormalizedCampaignMetricsSchema>;

// ── Response envelope ─────────────────────────────────────────────────────────

/**
 * All tool responses wrap results in this envelope.
 * This gives us a consistent place to add metadata (query time, warnings, etc.)
 * without changing the shape of the data itself.
 */
export const AnalyticsResponseSchema = z.object({
  platform: PlatformSchema,
  query_date_range: z.object({
    start: z.string(),
    end: z.string(),
  }),
  row_count: z.number().int().nonnegative(),
  data_mode: z.enum(["mock", "live"]),
  campaigns: z.array(NormalizedCampaignMetricsSchema),
  warnings: z.array(z.string()).optional(),
});

export type AnalyticsResponse = z.infer<typeof AnalyticsResponseSchema>;

// ── Meta Ads — ad-level + creative schemas ────────────────────────────────────

/**
 * Ad-level performance row (one row per ad per day).
 * Extends campaign-level metrics by adding ad set and ad identity,
 * plus an optional creative_id linking to the creative layer.
 */
export const NormalizedMetaAdSchema = z.object({
  platform: z.literal("meta_ads"),
  account_id: z.string(),
  account_name: z.string(),
  campaign_id: z.string(),
  campaign_name: z.string(),
  adset_id: z.string(),
  adset_name: z.string(),
  ad_id: z.string(),
  ad_name: z.string(),
  creative_id: z.string().optional().describe("Meta creative ID linked to this ad, if available"),
  date: z.string().describe("ISO 8601 date (YYYY-MM-DD) for this data point"),
  date_range_start: z.string(),
  date_range_end: z.string(),
  status: CampaignStatusSchema,
  impressions: z.number().int().nonnegative(),
  clicks: z.number().int().nonnegative(),
  reach: z.number().int().nonnegative().optional(),
  spend: z.number().nonnegative(),
  currency: z.string().length(3),
  ctr: z.number().nonnegative(),
  cpc: z.number().nonnegative(),
  cpm: z.number().nonnegative(),
  conversions: z.number().nonnegative(),
  conversion_value: z.number().nonnegative(),
  cpa: z.number().nonnegative(),
  roas: z.number().nonnegative(),
});
export type NormalizedMetaAd = z.infer<typeof NormalizedMetaAdSchema>;

export const MetaAdPerformanceResponseSchema = z.object({
  platform: z.literal("meta_ads"),
  query_date_range: z.object({ start: z.string(), end: z.string() }),
  row_count: z.number().int().nonnegative(),
  data_mode: z.enum(["mock", "live"]),
  ads: z.array(NormalizedMetaAdSchema),
  warnings: z.array(z.string()).optional(),
});
export type MetaAdPerformanceResponse = z.infer<typeof MetaAdPerformanceResponseSchema>;

/**
 * Creative metadata only — no asset download.
 * creative_join_status signals whether a creative was found for the ad.
 * Downstream enrichment tools filter on "joined" before downloading assets.
 */
export const CreativeJoinStatusSchema = z.enum([
  "joined",             // creative found; metadata populated
  "creative_not_found", // ad has no linked creative_id in the API response
]);
export type CreativeJoinStatus = z.infer<typeof CreativeJoinStatusSchema>;

export const NormalizedMetaCreativeSchema = z.object({
  ad_id: z.string(),
  ad_name: z.string(),
  adset_id: z.string(),
  campaign_id: z.string(),
  creative_id: z.string().optional(),
  creative_join_status: CreativeJoinStatusSchema,
  object_type: z.enum(["IMAGE", "VIDEO", "CAROUSEL", "TEXT", "SHARE", "UNKNOWN"]),
  title: z.string().optional(),
  body: z.string().optional(),
  call_to_action: z.string().optional(),
  image_url: z.string().url().optional(),
  thumbnail_url: z.string().url().optional(),
  video_id: z.string().optional(),
  image_hash: z.string().optional(),
  link_url: z.string().optional(),
});
export type NormalizedMetaCreative = z.infer<typeof NormalizedMetaCreativeSchema>;

export const MetaCreativeMetadataResponseSchema = z.object({
  platform: z.literal("meta_ads"),
  row_count: z.number().int().nonnegative(),
  data_mode: z.enum(["mock", "live"]),
  creatives: z.array(NormalizedMetaCreativeSchema),
  warnings: z.array(z.string()).optional(),
});
export type MetaCreativeMetadataResponse = z.infer<typeof MetaCreativeMetadataResponseSchema>;

/**
 * A single downloaded + cached visual asset.
 * - asset_type="image"            → one per IMAGE creative
 * - asset_type="video_frame"      → one per extracted frame for VIDEO creatives
 * - asset_type="video_thumbnail"  → native-resolution thumbnail used when video
 *                                    source URL is unavailable (e.g. SHARE / Advantage+
 *                                    creatives where the token is not a Page admin)
 *
 * The actual pixel data travels as MCP image content items alongside this metadata.
 * cached_path lets downstream agents reference the file directly if needed.
 */
export const MetaAnalysisAssetSchema = z.object({
  asset_type: z.enum(["image", "video_frame", "video_thumbnail"]),
  creative_id: z.string(),
  video_id: z.string().optional()
    .describe("Meta video ID; present for video_frame and video_thumbnail assets"),
  thumbnail_id: z.string().optional()
    .describe("Meta thumbnail ID from /{video_id}/thumbnails; present for video_thumbnail assets"),
  is_preferred: z.boolean().optional()
    .describe("Whether this was the Meta-preferred thumbnail (true = may be black frame)"),
  filter: z.string().optional()
    .describe("Rendition filter name from Meta /format API, e.g. 'native'"),
  resolution: z.string().optional()
    .describe("Rendition resolution string, e.g. '1080x1080'"),
  frame_index: z.number().int().nonnegative().optional()
    .describe("0-based frame index; present for video_frame assets only"),
  timestamp_s: z.number().nonnegative().optional()
    .describe("Extraction timestamp in seconds from video start; present for video_frame assets only"),
  mime_type: z.string().describe("MIME type of the cached file, e.g. image/jpeg"),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  image_hash: z.string().optional().describe("Meta image hash or perceptual hash, when available"),
  cached_path: z.string().describe("Absolute path to the cached file on disk"),
});
export type MetaAnalysisAsset = z.infer<typeof MetaAnalysisAssetSchema>;

/**
 * Enriched creative: metadata + downloaded/extracted visual assets.
 *
 * creative_join_status values:
 *   "joined"             — creative found, assets downloaded/extracted
 *   "creative_not_found" — ad has no creative_id in the API response
 *   "download_failed"    — creative found but asset download or frame extraction failed
 *   "unsupported_type"   — object_type is TEXT or UNKNOWN; no visual assets possible
 *
 * analysis_assets length:
 *   0 — whenever join_status != "joined"
 *   1 — IMAGE creatives (the image itself)
 *   N — VIDEO creatives (one entry per extracted frame, N >= frame_count param)
 */
export const EnrichedCreativeJoinStatusSchema = z.enum([
  "joined",
  "creative_not_found",
  "download_failed",
  "unsupported_type",
]);
export type EnrichedCreativeJoinStatus = z.infer<typeof EnrichedCreativeJoinStatusSchema>;

export const MetaEnrichedCreativeSchema = z.object({
  ad_id: z.string(),
  ad_name: z.string(),
  adset_id: z.string(),
  campaign_id: z.string(),
  creative_id: z.string().optional(),
  creative_join_status: EnrichedCreativeJoinStatusSchema,
  object_type: z.enum(["IMAGE", "VIDEO", "CAROUSEL", "TEXT", "SHARE", "UNKNOWN"]),
  title: z.string().optional(),
  body: z.string().optional(),
  call_to_action: z.string().optional(),
  thumbnail_url: z.string().url().optional(),
  video_id: z.string().optional(),
  image_hash: z.string().optional(),
  link_url: z.string().optional(),
  analysis_assets: z.array(MetaAnalysisAssetSchema),
});
export type MetaEnrichedCreative = z.infer<typeof MetaEnrichedCreativeSchema>;

export const MetaEnrichedCreativeAssetsResponseSchema = z.object({
  platform: z.literal("meta_ads"),
  row_count: z.number().int().nonnegative().describe("Number of ads processed"),
  data_mode: z.enum(["mock", "live"]),
  enriched_creatives: z.array(MetaEnrichedCreativeSchema),
  total_assets: z.number().int().nonnegative()
    .describe("Total number of analysis_assets across all enriched creatives"),
  warnings: z.array(z.string()).optional(),
});
export type MetaEnrichedCreativeAssetsResponse = z.infer<typeof MetaEnrichedCreativeAssetsResponseSchema>;

// ── Google Ads — search terms, keywords, impression share ─────────────────────

export const NormalizedGoogleAdsSearchTermSchema = z.object({
  search_term: z.string(),
  status: z.enum(["ADDED", "EXCLUDED", "NONE"]).describe(
    "ADDED = added as keyword; EXCLUDED = added as negative; NONE = not yet actioned"
  ),
  campaign_id: z.string(),
  campaign_name: z.string(),
  ad_group_id: z.string(),
  ad_group_name: z.string(),
  impressions: z.number().int().nonnegative(),
  clicks: z.number().int().nonnegative(),
  spend: z.number().nonnegative(),
  conversions: z.number().nonnegative(),
  ctr: z.number().nonnegative(),
  cpc: z.number().nonnegative(),
  cpa: z.number().nonnegative(),
  currency: z.string().length(3),
});
export type NormalizedGoogleAdsSearchTerm = z.infer<typeof NormalizedGoogleAdsSearchTermSchema>;

export const GoogleAdsSearchTermsResponseSchema = z.object({
  platform: z.literal("google_ads"),
  query_date_range: z.object({ start: z.string(), end: z.string() }),
  row_count: z.number().int().nonnegative(),
  data_mode: z.enum(["mock", "live"]),
  total_spend: z.number().nonnegative(),
  wasted_spend: z.number().nonnegative().describe("Spend on zero-conversion terms"),
  wasted_spend_pct: z.number().nonnegative().describe("wasted_spend / total_spend (0–1)"),
  search_terms: z.array(NormalizedGoogleAdsSearchTermSchema),
});
export type GoogleAdsSearchTermsResponse = z.infer<typeof GoogleAdsSearchTermsResponseSchema>;

export const NormalizedGoogleAdsKeywordSchema = z.object({
  keyword_text: z.string(),
  match_type: z.enum(["BROAD", "PHRASE", "EXACT"]),
  quality_score: z.number().int().min(1).max(10).nullable().describe(
    "QS 1–10, null when insufficient data"
  ),
  creative_quality_score: z.enum(["ABOVE_AVERAGE", "AVERAGE", "BELOW_AVERAGE", "UNKNOWN"]),
  post_click_quality_score: z.enum(["ABOVE_AVERAGE", "AVERAGE", "BELOW_AVERAGE", "UNKNOWN"]),
  search_predicted_ctr: z.enum(["ABOVE_AVERAGE", "AVERAGE", "BELOW_AVERAGE", "UNKNOWN"]),
  campaign_id: z.string(),
  campaign_name: z.string(),
  ad_group_id: z.string(),
  ad_group_name: z.string(),
  status: z.enum(["ENABLED", "PAUSED", "REMOVED"]),
  impressions: z.number().int().nonnegative(),
  clicks: z.number().int().nonnegative(),
  spend: z.number().nonnegative(),
  conversions: z.number().nonnegative(),
  ctr: z.number().nonnegative(),
  cpc: z.number().nonnegative(),
  cpa: z.number().nonnegative(),
  currency: z.string().length(3),
});
export type NormalizedGoogleAdsKeyword = z.infer<typeof NormalizedGoogleAdsKeywordSchema>;

export const GoogleAdsKeywordsResponseSchema = z.object({
  platform: z.literal("google_ads"),
  query_date_range: z.object({ start: z.string(), end: z.string() }),
  row_count: z.number().int().nonnegative(),
  data_mode: z.enum(["mock", "live"]),
  quality_score_distribution: z.object({
    below_5: z.number().int().nonnegative().describe("Keywords with QS 1–4"),
    between_5_and_7: z.number().int().nonnegative().describe("Keywords with QS 5–7"),
    above_7: z.number().int().nonnegative().describe("Keywords with QS 8–10"),
    no_score: z.number().int().nonnegative().describe("Keywords with null QS (insufficient data)"),
  }),
  keywords: z.array(NormalizedGoogleAdsKeywordSchema),
});
export type GoogleAdsKeywordsResponse = z.infer<typeof GoogleAdsKeywordsResponseSchema>;

export const NormalizedGoogleAdsImpressionShareSchema = z.object({
  campaign_id: z.string(),
  campaign_name: z.string(),
  campaign_status: z.enum(["ACTIVE", "PAUSED", "ENDED"]),
  impressions: z.number().int().nonnegative(),
  clicks: z.number().int().nonnegative(),
  spend: z.number().nonnegative(),
  conversions: z.number().nonnegative(),
  search_impression_share: z.number().min(0).max(1).nullable().describe(
    "Fraction 0–1. null when < 10% (API returns '--')"
  ),
  search_budget_lost_impression_share: z.number().min(0).max(1).nullable().describe(
    "Fraction of impressions lost due to insufficient budget"
  ),
  search_rank_lost_impression_share: z.number().min(0).max(1).nullable().describe(
    "Fraction of impressions lost due to low Ad Rank"
  ),
  estimated_missed_impressions: z.number().int().nonnegative().nullable().describe(
    "Derived: impressions × ((1 - IS) / IS). null when IS is null"
  ),
  currency: z.string().length(3),
});
export type NormalizedGoogleAdsImpressionShare = z.infer<typeof NormalizedGoogleAdsImpressionShareSchema>;

export const GoogleAdsImpressionShareResponseSchema = z.object({
  platform: z.literal("google_ads"),
  query_date_range: z.object({ start: z.string(), end: z.string() }),
  row_count: z.number().int().nonnegative(),
  data_mode: z.enum(["mock", "live"]),
  campaigns: z.array(NormalizedGoogleAdsImpressionShareSchema),
});
export type GoogleAdsImpressionShareResponse = z.infer<typeof GoogleAdsImpressionShareResponseSchema>;

// ── Hourly / Dayparting Performance (shared shape for Google + Meta) ─────────

export const DayOfWeekSchema = z.enum([
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
]);
export type DayOfWeek = z.infer<typeof DayOfWeekSchema>;

export const HourlyPerformanceRowSchema = z.object({
  platform: z.enum(["google_ads", "meta_ads", "tiktok_ads"]),
  account_id: z.string(),
  account_name: z.string(),
  campaign_id: z.string(),
  campaign_name: z.string(),
  day_of_week: DayOfWeekSchema,
  hour: z.number().int().min(0).max(23).describe("Hour in advertiser's local time, 0–23"),
  impressions: z.number().int().nonnegative(),
  clicks: z.number().int().nonnegative(),
  spend: z.number().nonnegative(),
  conversions: z.number().nonnegative(),
  conversion_value: z.number().nonnegative(),
  ctr: z.number().nonnegative(),
  cpc: z.number().nonnegative(),
  cpa: z.number().nonnegative(),
  roas: z.number().nonnegative(),
  currency: z.string().length(3),
});
export type HourlyPerformanceRow = z.infer<typeof HourlyPerformanceRowSchema>;

export const HourlyPerformanceResponseSchema = z.object({
  platform: z.enum(["google_ads", "meta_ads", "tiktok_ads"]),
  query_date_range: z.object({ start: z.string(), end: z.string() }),
  row_count: z.number().int().nonnegative(),
  data_mode: z.enum(["mock", "live"]),
  rows: z.array(HourlyPerformanceRowSchema),
});
export type HourlyPerformanceResponse = z.infer<typeof HourlyPerformanceResponseSchema>;

// ── Meta — Opportunity Score + recommendations ───────────────────────────────

export const MetaRecommendationSchema = z.object({
  id: z.string().optional(),
  recommendation_type: z.string().optional().describe("Meta recommendation taxonomy key (e.g. 'BUDGET_CONSOLIDATION')"),
  title: z.string().optional(),
  description: z.string().optional(),
  level: z.enum(["account", "campaign", "ad_set", "ad", "unknown"]).default("unknown"),
  entity_id: z.string().optional().describe("Campaign / ad-set / ad ID the recommendation targets"),
  estimated_lift: z.string().optional().describe("Free-form lift estimate Meta returns (often a range)"),
  status: z.string().optional(),
});
export type MetaRecommendation = z.infer<typeof MetaRecommendationSchema>;

export const MetaOpportunityAccountSchema = z.object({
  account_id: z.string(),
  opportunity_score: z.number().min(0).max(100).optional().describe("0–100 score Meta assigns at the account level"),
  recommendations: z.array(MetaRecommendationSchema),
  warnings: z.array(z.string()).optional(),
});
export type MetaOpportunityAccount = z.infer<typeof MetaOpportunityAccountSchema>;

export const MetaOpportunityScoreResponseSchema = z.object({
  platform: z.literal("meta_ads"),
  data_mode: z.enum(["mock", "live"]),
  accounts: z.array(MetaOpportunityAccountSchema),
});
export type MetaOpportunityScoreResponse = z.infer<typeof MetaOpportunityScoreResponseSchema>;

// ── Meta — Auction Ranking Benchmarks ────────────────────────────────────────

export const MetaRankingLabelSchema = z
  .enum(["ABOVE_AVERAGE", "AVERAGE", "BELOW_AVERAGE_35", "BELOW_AVERAGE_20", "BELOW_AVERAGE_10", "UNKNOWN"])
  .describe("Meta delivery-status quality bucket");
export type MetaRankingLabel = z.infer<typeof MetaRankingLabelSchema>;

export const MetaAuctionRankingRowSchema = z.object({
  account_id: z.string(),
  campaign_id: z.string(),
  campaign_name: z.string(),
  adset_id: z.string(),
  ad_id: z.string(),
  ad_name: z.string(),
  impressions: z.number().int().nonnegative(),
  spend: z.number().nonnegative(),
  currency: z.string().length(3),
  quality_ranking: MetaRankingLabelSchema,
  engagement_rate_ranking: MetaRankingLabelSchema,
  conversion_rate_ranking: MetaRankingLabelSchema,
  below_average_count: z
    .number()
    .int()
    .min(0)
    .max(3)
    .describe("How many of the three rankings are below average (0–3). 2+ → creative refresh priority."),
});
export type MetaAuctionRankingRow = z.infer<typeof MetaAuctionRankingRowSchema>;

export const MetaAuctionRankingsResponseSchema = z.object({
  platform: z.literal("meta_ads"),
  query_date_range: z.object({ start: z.string(), end: z.string() }),
  data_mode: z.enum(["mock", "live"]),
  row_count: z.number().int().nonnegative(),
  excluded_for_low_volume: z.number().int().nonnegative(),
  rows: z.array(MetaAuctionRankingRowSchema),
});
export type MetaAuctionRankingsResponse = z.infer<typeof MetaAuctionRankingsResponseSchema>;

// ── Meta — Anomaly Signal (client-side computed) ─────────────────────────────

export const MetaAnomalyMetricSchema = z.enum(["ctr", "cpm", "cpc", "cpa", "spend", "conversions"]);
export type MetaAnomalyMetric = z.infer<typeof MetaAnomalyMetricSchema>;

export const MetaAnomalyFlagSchema = z.object({
  campaign_id: z.string(),
  campaign_name: z.string(),
  metric: MetaAnomalyMetricSchema,
  date: z.string().describe("Day the anomaly was observed (YYYY-MM-DD)"),
  observed: z.number(),
  baseline_mean: z.number(),
  baseline_std: z.number(),
  z_score: z.number().describe("Signed Z-score: positive = above baseline, negative = below"),
  direction: z.enum(["spike", "drop"]),
  severity: z.enum(["mild", "moderate", "severe"]).describe("|z| ≥ threshold mild, ≥ 1.5× moderate, ≥ 2× severe"),
});
export type MetaAnomalyFlag = z.infer<typeof MetaAnomalyFlagSchema>;

export const MetaAnomalySignalResponseSchema = z.object({
  platform: z.literal("meta_ads"),
  query_date_range: z.object({ start: z.string(), end: z.string() }),
  baseline_days: z.number().int().positive(),
  z_threshold: z.number().positive(),
  data_mode: z.enum(["mock", "live"]),
  flag_count: z.number().int().nonnegative(),
  flags: z.array(MetaAnomalyFlagSchema),
});
export type MetaAnomalySignalResponse = z.infer<typeof MetaAnomalySignalResponseSchema>;

// ── TikTok — ad-level + creative ─────────────────────────────────────────────

export const NormalizedTikTokAdSchema = z.object({
  platform: z.literal("tiktok_ads"),
  account_id: z.string(),
  account_name: z.string(),
  campaign_id: z.string(),
  campaign_name: z.string(),
  adgroup_id: z.string(),
  adgroup_name: z.string(),
  ad_id: z.string(),
  ad_name: z.string(),
  date: z.string(),
  date_range_start: z.string(),
  date_range_end: z.string(),
  status: CampaignStatusSchema,
  impressions: z.number().int().nonnegative(),
  clicks: z.number().int().nonnegative(),
  spend: z.number().nonnegative(),
  currency: z.string().length(3),
  ctr: z.number().nonnegative(),
  cpc: z.number().nonnegative(),
  cpm: z.number().nonnegative(),
  conversions: z.number().nonnegative(),
  conversion_value: z.number().nonnegative(),
  cpa: z.number().nonnegative(),
  roas: z.number().nonnegative(),
  // TikTok-native creative engagement metrics
  video_play_actions: z.number().nonnegative().optional().describe("Video plays — TikTok signal of hook strength"),
  video_watched_2s: z.number().nonnegative().optional(),
  video_watched_6s: z.number().nonnegative().optional(),
  average_video_play_per_user: z.number().nonnegative().optional(),
});
export type NormalizedTikTokAd = z.infer<typeof NormalizedTikTokAdSchema>;

export const TikTokAdPerformanceResponseSchema = z.object({
  platform: z.literal("tiktok_ads"),
  query_date_range: z.object({ start: z.string(), end: z.string() }),
  row_count: z.number().int().nonnegative(),
  data_mode: z.enum(["mock", "live"]),
  ads: z.array(NormalizedTikTokAdSchema),
  warnings: z.array(z.string()).optional(),
});
export type TikTokAdPerformanceResponse = z.infer<typeof TikTokAdPerformanceResponseSchema>;

// ── TikTok — Creative metadata ───────────────────────────────────────────────
//
// Spark Ads model: TikTok creatives can be either uploaded brand assets or
// boosted organic posts ("Spark Ads") that come from a real creator's account.
// `identity_type` distinguishes the two; `identity_id` plus `display_name`
// identify the source account when applicable.

export const TikTokIdentityTypeSchema = z.enum([
  "CUSTOMIZED_USER",
  "AUTH_CODE",
  "TT_USER",
  "BC_AUTH_TT",
  "UNKNOWN",
]);
export type TikTokIdentityType = z.infer<typeof TikTokIdentityTypeSchema>;

export const NormalizedTikTokCreativeSchema = z.object({
  ad_id: z.string(),
  ad_name: z.string(),
  adgroup_id: z.string(),
  campaign_id: z.string(),
  ad_format: z.enum(["SINGLE_VIDEO", "SINGLE_IMAGE", "CAROUSEL", "DPA", "UNKNOWN"]).default("UNKNOWN"),
  ad_text: z.string().optional(),
  call_to_action: z.string().optional(),
  landing_page_url: z.string().optional(),
  video_id: z.string().optional(),
  image_ids: z.array(z.string()).optional(),
  identity_type: TikTokIdentityTypeSchema.default("UNKNOWN"),
  identity_id: z.string().optional(),
  identity_display_name: z.string().optional().describe("Spark Ads source: TikTok handle/username when identity_type is TT_USER / BC_AUTH_TT"),
  is_spark_ad: z.boolean().describe("True when the creative is a boosted organic post (TT_USER / BC_AUTH_TT identity)"),
});
export type NormalizedTikTokCreative = z.infer<typeof NormalizedTikTokCreativeSchema>;

export const TikTokCreativeMetadataResponseSchema = z.object({
  platform: z.literal("tiktok_ads"),
  data_mode: z.enum(["mock", "live"]),
  row_count: z.number().int().nonnegative(),
  creatives: z.array(NormalizedTikTokCreativeSchema),
});
export type TikTokCreativeMetadataResponse = z.infer<typeof TikTokCreativeMetadataResponseSchema>;

// ── TikTok — Auction Rankings (video-quality + engagement scores) ────────────
//
// TikTok's Marketing API exposes a per-ad `video_quality_score` and
// `engagement_rate_ranking` (since 2024 — comparable to Meta's ranking labels).
// We mirror Meta's response shape so the audit-creative skill can read both
// platforms with the same model.

export const TikTokRankingLabelSchema = z
  .enum(["ABOVE_AVERAGE", "AVERAGE", "BELOW_AVERAGE", "UNKNOWN"])
  .describe("TikTok delivery-quality bucket (TikTok exposes coarser buckets than Meta)");
export type TikTokRankingLabel = z.infer<typeof TikTokRankingLabelSchema>;

export const TikTokAuctionRankingRowSchema = z.object({
  account_id: z.string(),
  campaign_id: z.string(),
  campaign_name: z.string(),
  adgroup_id: z.string(),
  ad_id: z.string(),
  ad_name: z.string(),
  impressions: z.number().int().nonnegative(),
  spend: z.number().nonnegative(),
  currency: z.string().length(3),
  video_quality_score: z.number().min(0).max(10).nullable().describe("TikTok 0–10 video-quality score; null when not exposed"),
  engagement_rate_ranking: TikTokRankingLabelSchema,
  conversion_rate_ranking: TikTokRankingLabelSchema,
  below_average_count: z.number().int().min(0).max(2).describe("How many of the two rankings are below average (0–2)"),
});
export type TikTokAuctionRankingRow = z.infer<typeof TikTokAuctionRankingRowSchema>;

export const TikTokAuctionRankingsResponseSchema = z.object({
  platform: z.literal("tiktok_ads"),
  query_date_range: z.object({ start: z.string(), end: z.string() }),
  data_mode: z.enum(["mock", "live"]),
  row_count: z.number().int().nonnegative(),
  excluded_for_low_volume: z.number().int().nonnegative(),
  rows: z.array(TikTokAuctionRankingRowSchema),
});
export type TikTokAuctionRankingsResponse = z.infer<typeof TikTokAuctionRankingsResponseSchema>;

// ── TikTok — Anomaly Signal (client-side, mirrors Meta) ──────────────────────

export const TikTokAnomalyMetricSchema = z.enum(["ctr", "cpm", "cpc", "cpa", "spend", "conversions"]);
export type TikTokAnomalyMetric = z.infer<typeof TikTokAnomalyMetricSchema>;

export const TikTokAnomalyFlagSchema = z.object({
  campaign_id: z.string(),
  campaign_name: z.string(),
  metric: TikTokAnomalyMetricSchema,
  date: z.string(),
  observed: z.number(),
  baseline_mean: z.number(),
  baseline_std: z.number(),
  z_score: z.number(),
  direction: z.enum(["spike", "drop"]),
  severity: z.enum(["mild", "moderate", "severe"]),
});
export type TikTokAnomalyFlag = z.infer<typeof TikTokAnomalyFlagSchema>;

export const TikTokAnomalySignalResponseSchema = z.object({
  platform: z.literal("tiktok_ads"),
  query_date_range: z.object({ start: z.string(), end: z.string() }),
  baseline_days: z.number().int().positive(),
  z_threshold: z.number().positive(),
  data_mode: z.enum(["mock", "live"]),
  flag_count: z.number().int().nonnegative(),
  flags: z.array(TikTokAnomalyFlagSchema),
});
export type TikTokAnomalySignalResponse = z.infer<typeof TikTokAnomalySignalResponseSchema>;
