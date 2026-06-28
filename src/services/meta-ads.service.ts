/**
 * services/meta-ads.service.ts
 *
 * SERVICE LAYER — Meta Ads
 *
 * Orchestrates the Meta adapter, normalizes raw Meta API shapes into
 * NormalizedCampaignMetrics, and returns a typed AnalyticsResponse.
 */

import { logger } from "../utils/logger.js";
import { defaultDateRange } from "../utils/date.js";
import { computeCTR, computeCPC, computeCPM, computeCPA, computeROAS } from "../utils/metrics.js";
import {
  fetchMetaCampaigns,
  fetchMetaHourlyPerformance,
  fetchMetaOpportunityScore,
  fetchMetaAuctionRankings,
  extractActionCount,
  extractActionValue,
} from "../adapters/meta-ads.adapter.js";
import type {
  MetaCampaignPerformanceInput,
  MetaHourlyPerformanceInput,
  MetaOpportunityScoreInput,
  MetaAuctionRankingsInput,
  MetaAnomalySignalInput,
} from "../schemas/tool-inputs.schema.js";
import type { ClientConfig } from "../schemas/client.schema.js";
import type {
  AnalyticsResponse,
  NormalizedCampaignMetrics,
  HourlyPerformanceResponse,
  HourlyPerformanceRow,
  DayOfWeek,
  MetaOpportunityScoreResponse,
  MetaRecommendation,
  MetaAuctionRankingsResponse,
  MetaAuctionRankingRow,
  MetaRankingLabel,
  MetaAnomalySignalResponse,
  MetaAnomalyFlag,
  MetaAnomalyMetric,
} from "../schemas/normalized.schema.js";

function normalizeStatus(
  raw: "ACTIVE" | "PAUSED" | "DELETED" | "ARCHIVED"
): NormalizedCampaignMetrics["status"] {
  switch (raw) {
    case "ACTIVE":
      return "ACTIVE";
    case "PAUSED":
      return "PAUSED";
    case "DELETED":
    case "ARCHIVED":
      return "ENDED";
  }
}

function normalizeObjective(raw: string): string {
  const map: Record<string, string> = {
    OUTCOME_SALES: "CONVERSIONS",
    OUTCOME_LEADS: "LEAD_GENERATION",
    OUTCOME_AWARENESS: "BRAND_AWARENESS",
    OUTCOME_TRAFFIC: "TRAFFIC",
    OUTCOME_ENGAGEMENT: "ENGAGEMENT",
    OUTCOME_APP_PROMOTION: "APP_INSTALLS",
    CONVERSIONS: "CONVERSIONS",
    LEAD_GENERATION: "LEAD_GENERATION",
    BRAND_AWARENESS: "BRAND_AWARENESS",
    LINK_CLICKS: "TRAFFIC",
  };
  return map[raw] ?? raw;
}

export async function getMetaCampaignPerformance(
  params: MetaCampaignPerformanceInput,
  client: ClientConfig
): Promise<AnalyticsResponse> {
  if (!client.meta_ads) {
    throw new Error(`Client "${client.id}" does not have Meta Ads configured.`);
  }

  const range = {
    start: params.date_range_start ?? defaultDateRange(30).start,
    end: params.date_range_end ?? defaultDateRange(30).end,
  };

  logger.info("MetaAdsService: fetching campaign performance", {
    client: client.id,
    range,
    mode: "live",
  });

  const rawRows = await fetchMetaCampaigns(params, client.meta_ads);

  // The conversion action to track is configured per-client (default: "lead")
  const conversionAction = client.meta_ads.conversion_action;

  const normalized: NormalizedCampaignMetrics[] = rawRows.map((row) => {
    const impressions = parseInt(row.impressions, 10);
    const clicks = parseInt(row.clicks, 10);
    const reach = parseInt(row.reach, 10);
    const spend = parseFloat(row.spend);
    const conversions = extractActionCount(row.actions, conversionAction);
    const conversionValue = extractActionValue(row.action_values, conversionAction);

    return {
      platform: "meta_ads",
      account_id: row.account_id,
      account_name: row.account_name,
      campaign_id: row.campaign_id,
      campaign_name: row.campaign_name,
      date: row.date_start,
      date_range_start: range.start,
      date_range_end: range.end,
      impressions,
      clicks,
      reach,
      spend,
      currency: row.currency,
      ctr: computeCTR(clicks, impressions),
      cpc: computeCPC(spend, clicks),
      cpm: computeCPM(spend, impressions),
      conversions,
      conversion_value: conversionValue,
      cpa: computeCPA(spend, conversions),
      roas: computeROAS(conversionValue, spend),
      status: normalizeStatus(row.status),
      objective: normalizeObjective(row.objective),
      channel_type: "SOCIAL",
    };
  });

  let filtered = normalized;

  if (params.ad_account_ids && params.ad_account_ids.length > 0) {
    const ids = new Set(params.ad_account_ids.map((id) => id.replace(/^act_/, "")));
    filtered = filtered.filter((c) => ids.has(c.account_id));
  }
  if (params.campaign_ids && params.campaign_ids.length > 0) {
    const ids = new Set(params.campaign_ids);
    filtered = filtered.filter((c) => ids.has(c.campaign_id));
  }
  if (params.statuses && params.statuses.length > 0) {
    const statuses = new Set(params.statuses as string[]);
    filtered = filtered.filter((c) => statuses.has(c.status));
  }

  logger.info("MetaAdsService: returning normalized campaigns", { count: filtered.length });

  return {
    platform: "meta_ads",
    query_date_range: range,
    row_count: filtered.length,
    data_mode: "live",
    campaigns: filtered,
  };
}

const DAY_OF_WEEK_INDEX: DayOfWeek[] = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];

function deriveDayOfWeek(isoDate: string): DayOfWeek {
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  const dayIdx = parsed.getUTCDay();
  return DAY_OF_WEEK_INDEX[dayIdx] ?? "MONDAY";
}

function parseHourBucket(bucket: string): number {
  const match = bucket.match(/^(\d{1,2}):/);
  if (!match) return 0;
  return Number.parseInt(match[1]!, 10);
}

export async function getMetaHourlyPerformance(
  params: MetaHourlyPerformanceInput,
  client: ClientConfig
): Promise<HourlyPerformanceResponse> {
  if (!client.meta_ads) {
    throw new Error(`Client "${client.id}" does not have Meta Ads configured.`);
  }

  const range = {
    start: params.date_range_start ?? defaultDateRange(30).start,
    end: params.date_range_end ?? defaultDateRange(30).end,
  };

  const rawRows = await fetchMetaHourlyPerformance(params, client.meta_ads);

  const conversionAction = client.meta_ads.conversion_action ?? "lead";

  const rows: HourlyPerformanceRow[] = rawRows.map((row) => {
    const impressions = parseInt(row.impressions, 10) || 0;
    const clicks = parseInt(row.clicks, 10) || 0;
    const spend = parseFloat(row.spend) || 0;
    const conversions = extractActionCount(row.actions ?? [], conversionAction);
    const conversionValue = extractActionValue(row.action_values ?? [], conversionAction);

    return {
      platform: "meta_ads",
      account_id: row.account_id,
      account_name: row.account_name,
      campaign_id: row.campaign_id,
      campaign_name: row.campaign_name,
      day_of_week: deriveDayOfWeek(row.date_start),
      hour: parseHourBucket(row.hourly_stats_aggregated_by_audience_time_zone),
      impressions,
      clicks,
      spend,
      conversions,
      conversion_value: conversionValue,
      ctr: computeCTR(clicks, impressions),
      cpc: computeCPC(spend, clicks),
      cpa: computeCPA(spend, conversions),
      roas: computeROAS(conversionValue, spend),
      currency: row.currency,
    };
  });

  logger.info("MetaAdsService: hourly performance", { rowCount: rows.length });

  return {
    platform: "meta_ads",
    query_date_range: range,
    row_count: rows.length,
    data_mode: "live",
    rows,
  };
}

// ── Opportunity score + recommendations ──────────────────────────────────────

function normalizeRecommendationLevel(raw: string | undefined): MetaRecommendation["level"] {
  if (!raw) return "unknown";
  const k = raw.toLowerCase();
  if (k === "account") return "account";
  if (k === "campaign") return "campaign";
  if (k === "ad_set" || k === "adset") return "ad_set";
  if (k === "ad") return "ad";
  return "unknown";
}

export async function getMetaOpportunityScore(
  params: MetaOpportunityScoreInput,
  client: ClientConfig
): Promise<MetaOpportunityScoreResponse> {
  if (!client.meta_ads) {
    throw new Error(`Client "${client.id}" does not have Meta Ads configured.`);
  }

  const raw = await fetchMetaOpportunityScore(params, client.meta_ads);

  const accounts = raw.map((row) => ({
    account_id: row.account_id,
    opportunity_score: row.opportunity_score ?? undefined,
    recommendations: row.recommendations.map((r): MetaRecommendation => {
      const level = normalizeRecommendationLevel(r.level);
      const entityId =
        level === "campaign"
          ? r.campaign_id
          : level === "ad_set"
            ? r.adset_id
            : level === "ad"
              ? r.ad_id
              : undefined;
      return {
        id: r.id,
        recommendation_type: r.recommendation_type,
        title: r.title,
        description: r.description,
        level,
        entity_id: entityId,
        estimated_lift: r.estimated_lift,
        status: r.status,
      };
    }),
    warnings: row.warnings.length > 0 ? row.warnings : undefined,
  }));

  return {
    platform: "meta_ads",
    data_mode: "live",
    accounts,
  };
}

// ── Auction-ranking benchmarks ───────────────────────────────────────────────

const BELOW_AVG_LABELS = new Set(["BELOW_AVERAGE_35", "BELOW_AVERAGE_20", "BELOW_AVERAGE_10"]);

function countBelowAverage(row: { quality_ranking: string; engagement_rate_ranking: string; conversion_rate_ranking: string }): number {
  let n = 0;
  if (BELOW_AVG_LABELS.has(row.quality_ranking)) n += 1;
  if (BELOW_AVG_LABELS.has(row.engagement_rate_ranking)) n += 1;
  if (BELOW_AVG_LABELS.has(row.conversion_rate_ranking)) n += 1;
  return n;
}

export async function getMetaAuctionRankings(
  params: MetaAuctionRankingsInput,
  client: ClientConfig
): Promise<MetaAuctionRankingsResponse> {
  if (!client.meta_ads) {
    throw new Error(`Client "${client.id}" does not have Meta Ads configured.`);
  }

  const range = {
    start: params.date_range_start ?? defaultDateRange(30).start,
    end: params.date_range_end ?? defaultDateRange(30).end,
  };

  const raw = await fetchMetaAuctionRankings(params, client.meta_ads);

  const minImpr = params.min_impressions ?? 1000;
  let excluded = 0;

  const rows: MetaAuctionRankingRow[] = [];
  for (const r of raw) {
    if (r.impressions < minImpr) {
      excluded += 1;
      continue;
    }
    rows.push({
      account_id: r.account_id,
      campaign_id: r.campaign_id,
      campaign_name: r.campaign_name,
      adset_id: r.adset_id,
      ad_id: r.ad_id,
      ad_name: r.ad_name,
      impressions: r.impressions,
      spend: r.spend,
      currency: r.currency,
      quality_ranking: r.quality_ranking as MetaRankingLabel,
      engagement_rate_ranking: r.engagement_rate_ranking as MetaRankingLabel,
      conversion_rate_ranking: r.conversion_rate_ranking as MetaRankingLabel,
      below_average_count: countBelowAverage(r),
    });
  }

  rows.sort((a, b) => b.below_average_count - a.below_average_count || b.spend - a.spend);

  return {
    platform: "meta_ads",
    query_date_range: range,
    data_mode: "live",
    row_count: rows.length,
    excluded_for_low_volume: excluded,
    rows,
  };
}

// ── Anomaly signal — client-side computed from daily campaign data ───────────
//
// We pull daily-resolution campaign metrics for the requested window, build a
// rolling baseline per campaign × metric, and flag the trailing N days where
// the observed value is more than `z_threshold` standard deviations away from
// the baseline mean. Mean and std are computed over the prior `baseline_days`
// (excluding the day itself), so a baseline of 14 with a 30-day window flags
// days 15–30 against the rolling 14-day baseline.

const ANOMALY_DEFAULT_METRICS: MetaAnomalyMetric[] = ["ctr", "cpm", "cpc", "cpa", "spend", "conversions"];

function metricValue(row: NormalizedCampaignMetrics, metric: MetaAnomalyMetric): number {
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

function classifySeverity(absZ: number, threshold: number): MetaAnomalyFlag["severity"] {
  if (absZ >= threshold * 2) return "severe";
  if (absZ >= threshold * 1.5) return "moderate";
  return "mild";
}

export async function getMetaAnomalySignal(
  params: MetaAnomalySignalInput,
  client: ClientConfig
): Promise<MetaAnomalySignalResponse> {
  if (!client.meta_ads) {
    throw new Error(`Client "${client.id}" does not have Meta Ads configured.`);
  }

  const baselineDays = params.baseline_days ?? 14;
  const zThreshold = params.z_threshold ?? 2;
  const metrics = params.metrics && params.metrics.length > 0 ? params.metrics : ANOMALY_DEFAULT_METRICS;

  // Default to a window long enough to leave room for the baseline + a
  // reasonable evaluation tail. Total days = baseline + 14 evaluation days.
  const totalDays = baselineDays + 14;
  const range = {
    start: params.date_range_start ?? defaultDateRange(totalDays).start,
    end: params.date_range_end ?? defaultDateRange(totalDays).end,
  };

  const campaignParams: MetaCampaignPerformanceInput = {
    client_id: params.client_id,
    date_range_start: range.start,
    date_range_end: range.end,
    ad_account_ids: params.ad_account_ids,
    campaign_ids: params.campaign_ids,
  };

  const raw = await fetchMetaCampaigns(campaignParams, client.meta_ads);
  const conversionAction = client.meta_ads.conversion_action;

  // Re-normalize to NormalizedCampaignMetrics shape (subset we need).
  const normalized: NormalizedCampaignMetrics[] = raw.map((row) => {
    const impressions = parseInt(row.impressions, 10) || 0;
    const clicks = parseInt(row.clicks, 10) || 0;
    const reach = parseInt(row.reach, 10) || 0;
    const spend = parseFloat(row.spend) || 0;
    const conversions = extractActionCount(row.actions, conversionAction);
    const conversionValue = extractActionValue(row.action_values, conversionAction);
    return {
      platform: "meta_ads",
      account_id: row.account_id,
      account_name: row.account_name,
      campaign_id: row.campaign_id,
      campaign_name: row.campaign_name,
      date: row.date_start,
      date_range_start: range.start,
      date_range_end: range.end,
      impressions,
      clicks,
      reach,
      spend,
      currency: row.currency,
      ctr: impressions > 0 ? clicks / impressions : 0,
      cpc: clicks > 0 ? spend / clicks : 0,
      cpm: impressions > 0 ? (spend / impressions) * 1000 : 0,
      conversions,
      conversion_value: conversionValue,
      cpa: conversions > 0 ? spend / conversions : 0,
      roas: spend > 0 ? conversionValue / spend : 0,
      status: normalizeStatus(row.status),
      objective: normalizeObjective(row.objective),
      channel_type: "SOCIAL",
    };
  });

  // Group by campaign, sort by date.
  const byCampaign = new Map<string, NormalizedCampaignMetrics[]>();
  for (const row of normalized) {
    const list = byCampaign.get(row.campaign_id) ?? [];
    list.push(row);
    byCampaign.set(row.campaign_id, list);
  }

  const flags: MetaAnomalyFlag[] = [];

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
        if (std < 1e-9) continue; // flat baseline → no signal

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

  // Order: severity → most recent → highest |z|
  const severityRank: Record<MetaAnomalyFlag["severity"], number> = {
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
    platform: "meta_ads",
    query_date_range: range,
    baseline_days: baselineDays,
    z_threshold: zThreshold,
    data_mode: "live",
    flag_count: flags.length,
    flags,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
