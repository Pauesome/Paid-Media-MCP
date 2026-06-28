/**
 * services/tiktok-ads.service.ts
 *
 * SERVICE LAYER — TikTok Ads
 *
 * Mirrors meta-ads.service.ts: orchestrates the TikTok adapter, normalizes
 * raw TikTok rows into the shared NormalizedCampaignMetrics shape, and
 * provides the same set of analytical primitives the Meta service exposes
 * (campaign / hourly / ad / creative / opportunity-equivalent / anomaly).
 */

import { logger } from "../utils/logger.js";
import { defaultDateRange } from "../utils/date.js";
import { computeCTR, computeCPC, computeCPM, computeCPA, computeROAS } from "../utils/metrics.js";
import {
  fetchTikTokCampaigns,
  fetchTikTokHourly,
  fetchTikTokAds,
  fetchTikTokCreatives,
  fetchTikTokAuctionRankings,
} from "../adapters/tiktok-ads.adapter.js";
import type {
  TikTokCampaignPerformanceInput,
  TikTokHourlyPerformanceInput,
  TikTokAdPerformanceInput,
  TikTokCreativeMetadataInput,
  TikTokAuctionRankingsInput,
  TikTokAnomalySignalInput,
} from "../schemas/tool-inputs.schema.js";
import type { ClientConfig } from "../schemas/client.schema.js";
import type {
  AnalyticsResponse,
  NormalizedCampaignMetrics,
  HourlyPerformanceResponse,
  HourlyPerformanceRow,
  DayOfWeek,
  TikTokAdPerformanceResponse,
  NormalizedTikTokAd,
  TikTokCreativeMetadataResponse,
  NormalizedTikTokCreative,
  TikTokIdentityType,
  TikTokAuctionRankingsResponse,
  TikTokAuctionRankingRow,
  TikTokRankingLabel,
  TikTokAnomalySignalResponse,
  TikTokAnomalyFlag,
  TikTokAnomalyMetric,
} from "../schemas/normalized.schema.js";

// ── Helpers ───────────────────────────────────────────────────────────────────

function normalizeStatus(
  raw: "ACTIVE" | "PAUSED" | "DELETED" | "ENDED"
): NormalizedCampaignMetrics["status"] {
  switch (raw) {
    case "ACTIVE":
      return "ACTIVE";
    case "PAUSED":
      return "PAUSED";
    case "DELETED":
    case "ENDED":
      return "ENDED";
  }
}

function normalizeObjective(raw: string): string {
  const map: Record<string, string> = {
    CONVERSIONS: "CONVERSIONS",
    APP_PROMOTION: "APP_INSTALLS",
    REACH: "BRAND_AWARENESS",
    VIDEO_VIEWS: "BRAND_AWARENESS",
    TRAFFIC: "TRAFFIC",
    LEAD_GENERATION: "LEAD_GENERATION",
    ENGAGEMENT: "ENGAGEMENT",
    SHOP_PURCHASES: "CONVERSIONS",
  };
  return map[raw] ?? raw;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ── Campaign performance ─────────────────────────────────────────────────────

export async function getTikTokCampaignPerformance(
  params: TikTokCampaignPerformanceInput,
  client: ClientConfig
): Promise<AnalyticsResponse> {
  if (!client.tiktok_ads) {
    throw new Error(`Client "${client.id}" does not have TikTok Ads configured.`);
  }

  const range = {
    start: params.date_range_start ?? defaultDateRange(30).start,
    end: params.date_range_end ?? defaultDateRange(30).end,
  };

  logger.info("TikTokAdsService: fetching campaign performance", {
    client: client.id,
    range,
    mode: "live",
  });

  const raw = await fetchTikTokCampaigns(params, client.tiktok_ads);

  const normalized: NormalizedCampaignMetrics[] = raw.map((row) => ({
    platform: "tiktok_ads",
    account_id: row.advertiser_id,
    account_name: row.advertiser_name,
    campaign_id: row.campaign_id,
    campaign_name: row.campaign_name,
    date: row.date,
    date_range_start: range.start,
    date_range_end: range.end,
    impressions: row.impressions,
    clicks: row.clicks,
    spend: row.spend,
    currency: row.currency,
    ctr: computeCTR(row.clicks, row.impressions),
    cpc: computeCPC(row.spend, row.clicks),
    cpm: computeCPM(row.spend, row.impressions),
    conversions: row.conversions,
    conversion_value: row.conversion_value,
    cpa: computeCPA(row.spend, row.conversions),
    roas: computeROAS(row.conversion_value, row.spend),
    status: normalizeStatus(row.status),
    objective: normalizeObjective(row.objective_type),
    channel_type: "SOCIAL_VIDEO",
  }));

  let filtered = normalized;
  if (params.advertiser_ids && params.advertiser_ids.length > 0) {
    const ids = new Set(params.advertiser_ids);
    filtered = filtered.filter((c) => ids.has(c.account_id));
  }
  if (params.campaign_ids && params.campaign_ids.length > 0) {
    const ids = new Set(params.campaign_ids);
    filtered = filtered.filter((c) => ids.has(c.campaign_id));
  }
  if (params.statuses && params.statuses.length > 0) {
    const want = new Set(params.statuses as string[]);
    filtered = filtered.filter((c) => want.has(c.status));
  }

  return {
    platform: "tiktok_ads",
    query_date_range: range,
    row_count: filtered.length,
    data_mode: "live",
    campaigns: filtered,
  };
}

// ── Hourly performance ───────────────────────────────────────────────────────

const DOW: DayOfWeek[] = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];

function deriveDayOfWeek(iso: string): DayOfWeek {
  const d = new Date(`${iso}T00:00:00Z`);
  return DOW[d.getUTCDay()] ?? "MONDAY";
}

export async function getTikTokHourlyPerformance(
  params: TikTokHourlyPerformanceInput,
  client: ClientConfig
): Promise<HourlyPerformanceResponse> {
  if (!client.tiktok_ads) {
    throw new Error(`Client "${client.id}" does not have TikTok Ads configured.`);
  }

  const range = {
    start: params.date_range_start ?? defaultDateRange(30).start,
    end: params.date_range_end ?? defaultDateRange(30).end,
  };
  const raw = await fetchTikTokHourly(params, client.tiktok_ads);

  const rows: HourlyPerformanceRow[] = raw.map((r) => ({
    platform: "tiktok_ads",
    account_id: r.advertiser_id,
    account_name: r.advertiser_name,
    campaign_id: r.campaign_id,
    campaign_name: r.campaign_name,
    day_of_week: deriveDayOfWeek(r.date),
    hour: r.hour,
    impressions: r.impressions,
    clicks: r.clicks,
    spend: r.spend,
    conversions: r.conversions,
    conversion_value: r.conversion_value,
    ctr: computeCTR(r.clicks, r.impressions),
    cpc: computeCPC(r.spend, r.clicks),
    cpa: computeCPA(r.spend, r.conversions),
    roas: computeROAS(r.conversion_value, r.spend),
    currency: r.currency,
  }));

  return {
    platform: "tiktok_ads",
    query_date_range: range,
    row_count: rows.length,
    data_mode: "live",
    rows,
  };
}

// ── Ad-level performance ─────────────────────────────────────────────────────

export async function getTikTokAdPerformance(
  params: TikTokAdPerformanceInput,
  client: ClientConfig
): Promise<TikTokAdPerformanceResponse> {
  if (!client.tiktok_ads) {
    throw new Error(`Client "${client.id}" does not have TikTok Ads configured.`);
  }

  const range = {
    start: params.date_range_start ?? defaultDateRange(30).start,
    end: params.date_range_end ?? defaultDateRange(30).end,
  };
  const raw = await fetchTikTokAds(params, client.tiktok_ads);

  const ads: NormalizedTikTokAd[] = raw.map((r) => ({
    platform: "tiktok_ads",
    account_id: r.advertiser_id,
    account_name: r.advertiser_name,
    campaign_id: r.campaign_id,
    campaign_name: r.campaign_name,
    adgroup_id: r.adgroup_id,
    adgroup_name: r.adgroup_name,
    ad_id: r.ad_id,
    ad_name: r.ad_name,
    date: r.date,
    date_range_start: range.start,
    date_range_end: range.end,
    status: normalizeStatus(r.status),
    impressions: r.impressions,
    clicks: r.clicks,
    spend: r.spend,
    currency: r.currency,
    ctr: computeCTR(r.clicks, r.impressions),
    cpc: computeCPC(r.spend, r.clicks),
    cpm: computeCPM(r.spend, r.impressions),
    conversions: r.conversions,
    conversion_value: r.conversion_value,
    cpa: computeCPA(r.spend, r.conversions),
    roas: computeROAS(r.conversion_value, r.spend),
    video_play_actions: r.video_play_actions,
    video_watched_2s: r.video_watched_2s,
    video_watched_6s: r.video_watched_6s,
    average_video_play_per_user: r.average_video_play_per_user,
  }));

  return {
    platform: "tiktok_ads",
    query_date_range: range,
    row_count: ads.length,
    data_mode: "live",
    ads,
  };
}

// ── Creative metadata ────────────────────────────────────────────────────────

const SPARK_IDENTITY_TYPES = new Set(["TT_USER", "BC_AUTH_TT"]);

function normalizeIdentityType(raw: string): TikTokIdentityType {
  const upper = raw.toUpperCase();
  if (
    upper === "CUSTOMIZED_USER" ||
    upper === "AUTH_CODE" ||
    upper === "TT_USER" ||
    upper === "BC_AUTH_TT"
  ) {
    return upper as TikTokIdentityType;
  }
  return "UNKNOWN";
}

function normalizeAdFormat(raw: string): NormalizedTikTokCreative["ad_format"] {
  const upper = raw.toUpperCase();
  if (
    upper === "SINGLE_VIDEO" ||
    upper === "SINGLE_IMAGE" ||
    upper === "CAROUSEL" ||
    upper === "DPA"
  ) {
    return upper;
  }
  return "UNKNOWN";
}

export async function getTikTokCreativeMetadata(
  params: TikTokCreativeMetadataInput,
  client: ClientConfig
): Promise<TikTokCreativeMetadataResponse> {
  if (!client.tiktok_ads) {
    throw new Error(`Client "${client.id}" does not have TikTok Ads configured.`);
  }

  const raw = await fetchTikTokCreatives(params, client.tiktok_ads);

  const creatives: NormalizedTikTokCreative[] = raw.map((c) => {
    const identityType = normalizeIdentityType(c.identity_type);
    return {
      ad_id: c.ad_id,
      ad_name: c.ad_name,
      adgroup_id: c.adgroup_id,
      campaign_id: c.campaign_id,
      ad_format: normalizeAdFormat(c.ad_format),
      ad_text: c.ad_text,
      call_to_action: c.call_to_action,
      landing_page_url: c.landing_page_url,
      video_id: c.video_id,
      image_ids: c.image_ids,
      identity_type: identityType,
      identity_id: c.identity_id,
      identity_display_name: c.identity_display_name,
      is_spark_ad: SPARK_IDENTITY_TYPES.has(identityType),
    };
  });

  return {
    platform: "tiktok_ads",
    data_mode: "live",
    row_count: creatives.length,
    creatives,
  };
}

// ── Auction rankings ─────────────────────────────────────────────────────────

const BELOW = "BELOW_AVERAGE";

function countBelowAverage(row: { engagement_rate_ranking: string; conversion_rate_ranking: string }): number {
  let n = 0;
  if (row.engagement_rate_ranking === BELOW) n += 1;
  if (row.conversion_rate_ranking === BELOW) n += 1;
  return n;
}

export async function getTikTokAuctionRankings(
  params: TikTokAuctionRankingsInput,
  client: ClientConfig
): Promise<TikTokAuctionRankingsResponse> {
  if (!client.tiktok_ads) {
    throw new Error(`Client "${client.id}" does not have TikTok Ads configured.`);
  }

  const range = {
    start: params.date_range_start ?? defaultDateRange(30).start,
    end: params.date_range_end ?? defaultDateRange(30).end,
  };
  const raw = await fetchTikTokAuctionRankings(params, client.tiktok_ads);

  const minImpr = params.min_impressions ?? 1000;
  let excluded = 0;

  const rows: TikTokAuctionRankingRow[] = [];
  for (const r of raw) {
    if (r.impressions < minImpr) {
      excluded += 1;
      continue;
    }
    rows.push({
      account_id: r.advertiser_id,
      campaign_id: r.campaign_id,
      campaign_name: r.campaign_name,
      adgroup_id: r.adgroup_id,
      ad_id: r.ad_id,
      ad_name: r.ad_name,
      impressions: r.impressions,
      spend: r.spend,
      currency: r.currency,
      video_quality_score: r.video_quality_score,
      engagement_rate_ranking: r.engagement_rate_ranking as TikTokRankingLabel,
      conversion_rate_ranking: r.conversion_rate_ranking as TikTokRankingLabel,
      below_average_count: countBelowAverage(r),
    });
  }

  rows.sort((a, b) => b.below_average_count - a.below_average_count || b.spend - a.spend);

  return {
    platform: "tiktok_ads",
    query_date_range: range,
    data_mode: "live",
    row_count: rows.length,
    excluded_for_low_volume: excluded,
    rows,
  };
}

// ── Anomaly signal — client-side, mirrors Meta ───────────────────────────────

const DEFAULT_ANOMALY_METRICS: TikTokAnomalyMetric[] = ["ctr", "cpm", "cpc", "cpa", "spend", "conversions"];

function metricValue(row: NormalizedCampaignMetrics, metric: TikTokAnomalyMetric): number {
  switch (metric) {
    case "ctr":
      return row.ctr;
    case "cpm":
      return row.cpm;
    case "cpc":
      return row.cpc;
    case "cpa":
      return row.cpa;
    case "spend":
      return row.spend;
    case "conversions":
      return row.conversions;
  }
}

function meanAndStd(values: number[]): { mean: number; std: number } {
  if (values.length === 0) return { mean: 0, std: 0 };
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length;
  return { mean, std: Math.sqrt(variance) };
}

function classifySeverity(absZ: number, threshold: number): TikTokAnomalyFlag["severity"] {
  if (absZ >= threshold * 2) return "severe";
  if (absZ >= threshold * 1.5) return "moderate";
  return "mild";
}

export async function getTikTokAnomalySignal(
  params: TikTokAnomalySignalInput,
  client: ClientConfig
): Promise<TikTokAnomalySignalResponse> {
  if (!client.tiktok_ads) {
    throw new Error(`Client "${client.id}" does not have TikTok Ads configured.`);
  }

  const baselineDays = params.baseline_days ?? 14;
  const zThreshold = params.z_threshold ?? 2;
  const metrics = params.metrics && params.metrics.length > 0 ? params.metrics : DEFAULT_ANOMALY_METRICS;

  const totalDays = baselineDays + 14;
  const range = {
    start: params.date_range_start ?? defaultDateRange(totalDays).start,
    end: params.date_range_end ?? defaultDateRange(totalDays).end,
  };

  const campaignParams: TikTokCampaignPerformanceInput = {
    client_id: params.client_id,
    date_range_start: range.start,
    date_range_end: range.end,
    advertiser_ids: params.advertiser_ids,
    campaign_ids: params.campaign_ids,
  };

  const raw = await fetchTikTokCampaigns(campaignParams, client.tiktok_ads);

  // Reuse the same daily-row shape as the Meta anomaly fn so the rolling baseline
  // model is identical across platforms.
  const normalized: NormalizedCampaignMetrics[] = raw.map((r) => ({
    platform: "tiktok_ads",
    account_id: r.advertiser_id,
    account_name: r.advertiser_name,
    campaign_id: r.campaign_id,
    campaign_name: r.campaign_name,
    date: r.date,
    date_range_start: range.start,
    date_range_end: range.end,
    impressions: r.impressions,
    clicks: r.clicks,
    spend: r.spend,
    currency: r.currency,
    ctr: computeCTR(r.clicks, r.impressions),
    cpc: computeCPC(r.spend, r.clicks),
    cpm: computeCPM(r.spend, r.impressions),
    conversions: r.conversions,
    conversion_value: r.conversion_value,
    cpa: computeCPA(r.spend, r.conversions),
    roas: computeROAS(r.conversion_value, r.spend),
    status: normalizeStatus(r.status),
    objective: normalizeObjective(r.objective_type),
    channel_type: "SOCIAL_VIDEO",
  }));

  const byCampaign = new Map<string, NormalizedCampaignMetrics[]>();
  for (const row of normalized) {
    const list = byCampaign.get(row.campaign_id) ?? [];
    list.push(row);
    byCampaign.set(row.campaign_id, list);
  }

  const flags: TikTokAnomalyFlag[] = [];

  for (const [campaignId, days] of byCampaign.entries()) {
    days.sort((a, b) => a.date.localeCompare(b.date));
    if (days.length < baselineDays + 1) continue;

    const campaignName = days[0]!.campaign_name;

    for (let i = baselineDays; i < days.length; i++) {
      const day = days[i]!;
      const baselineSlice = days.slice(i - baselineDays, i);

      for (const metric of metrics) {
        const baselineValues = baselineSlice.map((d) => metricValue(d, metric));
        const { mean, std } = meanAndStd(baselineValues);
        if (std < 1e-9) continue;

        const observed = metricValue(day, metric);
        const z = (observed - mean) / std;
        const absZ = Math.abs(z);
        if (absZ < zThreshold) continue;

        flags.push({
          campaign_id: campaignId,
          campaign_name: campaignName,
          metric,
          date: day.date,
          observed: round2(observed),
          baseline_mean: round2(mean),
          baseline_std: round2(std),
          z_score: round2(z),
          direction: z > 0 ? "spike" : "drop",
          severity: classifySeverity(absZ, zThreshold),
        });
      }
    }
  }

  const severityRank: Record<TikTokAnomalyFlag["severity"], number> = {
    severe: 0,
    moderate: 1,
    mild: 2,
  };
  flags.sort((a, b) => {
    const sev = severityRank[a.severity] - severityRank[b.severity];
    if (sev !== 0) return sev;
    const dateDiff = b.date.localeCompare(a.date);
    if (dateDiff !== 0) return dateDiff;
    return Math.abs(b.z_score) - Math.abs(a.z_score);
  });

  return {
    platform: "tiktok_ads",
    query_date_range: range,
    baseline_days: baselineDays,
    z_threshold: zThreshold,
    data_mode: "live",
    flag_count: flags.length,
    flags,
  };
}
