/**
 * services/google-ads.service.ts
 *
 * SERVICE LAYER — Google Ads
 *
 * Orchestrates the Google Ads adapter, normalizes raw data into
 * NormalizedCampaignMetrics, and returns a typed AnalyticsResponse.
 */

import { logger } from "../utils/logger.js";
import { defaultDateRange } from "../utils/date.js";
import { computeCTR, computeCPC, computeCPM, computeCPA, computeROAS, aggregateMetrics } from "../utils/metrics.js";
import {
  fetchGoogleAdsCampaigns,
  fetchGoogleAdsSearchTerms,
  fetchGoogleAdsKeywords,
  fetchGoogleAdsImpressionShare,
  fetchGoogleAdsHourlyPerformance,
} from "../adapters/google-ads.adapter.js";
import type {
  GoogleAdsCampaignPerformanceInput,
  GoogleAdsSearchTermsInput,
  GoogleAdsKeywordsInput,
  GoogleAdsImpressionShareInput,
  GoogleAdsHourlyPerformanceInput,
} from "../schemas/tool-inputs.schema.js";
import type { ClientConfig } from "../schemas/client.schema.js";
import type {
  AnalyticsResponse,
  NormalizedCampaignMetrics,
  GoogleAdsSearchTermsResponse,
  NormalizedGoogleAdsSearchTerm,
  GoogleAdsKeywordsResponse,
  NormalizedGoogleAdsKeyword,
  GoogleAdsImpressionShareResponse,
  NormalizedGoogleAdsImpressionShare,
  HourlyPerformanceResponse,
  HourlyPerformanceRow,
  DayOfWeek,
} from "../schemas/normalized.schema.js";

function normalizeStatus(
  raw: "ENABLED" | "PAUSED" | "REMOVED"
): NormalizedCampaignMetrics["status"] {
  switch (raw) {
    case "ENABLED":
      return "ACTIVE";
    case "PAUSED":
      return "PAUSED";
    case "REMOVED":
      return "ENDED";
  }
}

function normalizeChannelType(raw: string): string {
  const map: Record<string, string> = {
    SEARCH: "SEARCH",
    DISPLAY: "DISPLAY",
    VIDEO: "VIDEO",
    SHOPPING: "SHOPPING",
    PERFORMANCE_MAX: "PERFORMANCE_MAX",
    SMART: "SMART",
    DISCOVERY: "DISCOVERY",
  };
  return map[raw] ?? raw;
}

export async function getGoogleAdsCampaignPerformance(
  params: GoogleAdsCampaignPerformanceInput,
  client: ClientConfig
): Promise<AnalyticsResponse> {
  if (!client.google_ads) {
    throw new Error(`Client "${client.id}" does not have Google Ads configured.`);
  }

  const range = {
    start: params.date_range_start ?? defaultDateRange(30).start,
    end: params.date_range_end ?? defaultDateRange(30).end,
  };

  logger.info("GoogleAdsService: fetching campaign performance", {
    client: client.id,
    range,
    mode: "live",
  });

  const rawRows = await fetchGoogleAdsCampaigns(params, client.google_ads);

  const normalized: NormalizedCampaignMetrics[] = rawRows.map((row) => {
    const spend = row.metrics_cost_micros / 1_000_000;
    const impressions = row.metrics_impressions;
    const clicks = row.metrics_clicks;
    const conversions = row.metrics_conversions;
    const conversionValue = row.metrics_conversions_value;

    return {
      platform: "google_ads",
      account_id: row.customer_id,
      account_name: row.customer_descriptive_name,
      campaign_id: row.campaign_id,
      campaign_name: row.campaign_name,
      date: row.segments_date,
      date_range_start: range.start,
      date_range_end: range.end,
      impressions,
      clicks,
      reach: undefined,
      spend,
      currency: row.currency_code,
      ctr: computeCTR(clicks, impressions),
      cpc: computeCPC(spend, clicks),
      cpm: computeCPM(spend, impressions),
      conversions,
      conversion_value: conversionValue,
      cpa: computeCPA(spend, conversions),
      roas: computeROAS(conversionValue, spend),
      status: normalizeStatus(row.campaign_status),
      objective: undefined,
      channel_type: normalizeChannelType(row.campaign_advertising_channel_type),
      bidding_strategy_type: row.campaign_bidding_strategy_type,
    };
  });

  let filtered = normalized;

  if (params.customer_ids && params.customer_ids.length > 0) {
    const ids = new Set(params.customer_ids);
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

  const aggregation = params.aggregation ?? "campaign";
  const output = aggregateRows(filtered, aggregation, range);

  logger.info("GoogleAdsService: returning normalized campaigns", {
    aggregation,
    rawRows: filtered.length,
    returnedRows: output.length,
  });

  return {
    platform: "google_ads",
    query_date_range: range,
    row_count: output.length,
    data_mode: "live",
    campaigns: output,
  };
}

/**
 * Roll the raw campaign × day rows into the requested granularity. Sums the
 * raw counts and recomputes CTR/CPC/CPM/CPA/ROAS from the totals so rates are
 * accurate at the output granularity (never average-of-averages).
 */
function aggregateRows(
  rows: NormalizedCampaignMetrics[],
  aggregation: "campaign" | "campaign_day" | "day",
  range: { start: string; end: string }
): NormalizedCampaignMetrics[] {
  if (aggregation === "campaign_day" || rows.length === 0) return rows;

  const keyOf = (r: NormalizedCampaignMetrics): string =>
    aggregation === "campaign" ? r.campaign_id : r.date;

  const groups = new Map<string, NormalizedCampaignMetrics[]>();
  for (const row of rows) {
    const k = keyOf(row);
    const existing = groups.get(k);
    if (existing) existing.push(row);
    else groups.set(k, [row]);
  }

  const output: NormalizedCampaignMetrics[] = [];
  for (const group of groups.values()) {
    const head = group[0]!;
    const totals = aggregateMetrics(group);
    output.push({
      platform: "google_ads",
      account_id: head.account_id,
      account_name: head.account_name,
      campaign_id: aggregation === "campaign" ? head.campaign_id : "_aggregate",
      campaign_name: aggregation === "campaign" ? head.campaign_name : `All campaigns — ${head.date}`,
      date: aggregation === "day" ? head.date : range.start,
      date_range_start: range.start,
      date_range_end: range.end,
      impressions: totals.impressions,
      clicks: totals.clicks,
      reach: undefined,
      spend: totals.spend,
      currency: head.currency,
      ctr: totals.ctr,
      cpc: totals.cpc,
      cpm: totals.cpm,
      conversions: totals.conversions,
      conversion_value: totals.conversion_value,
      cpa: totals.cpa,
      roas: totals.roas,
      status: head.status,
      objective: head.objective,
      channel_type: head.channel_type,
      bidding_strategy_type: head.bidding_strategy_type,
    });
  }

  return output;
}

export async function getGoogleAdsSearchTerms(
  params: GoogleAdsSearchTermsInput,
  client: ClientConfig
): Promise<GoogleAdsSearchTermsResponse> {
  if (!client.google_ads) {
    throw new Error(`Client "${client.id}" does not have Google Ads configured.`);
  }

  const range = {
    start: params.date_range_start ?? defaultDateRange(30).start,
    end: params.date_range_end ?? defaultDateRange(30).end,
  };

  logger.info("GoogleAdsService: fetching search terms", { client: client.id, range, mode: "live" });

  const rawRows = await fetchGoogleAdsSearchTerms(params, client.google_ads);

  const normalized: NormalizedGoogleAdsSearchTerm[] = rawRows.map((row) => {
    const spend = row.metrics_cost_micros / 1_000_000;
    return {
      search_term: row.search_term,
      status: row.search_term_status,
      campaign_id: row.campaign_id,
      campaign_name: row.campaign_name,
      ad_group_id: row.ad_group_id,
      ad_group_name: row.ad_group_name,
      impressions: row.metrics_impressions,
      clicks: row.metrics_clicks,
      spend,
      conversions: row.metrics_conversions,
      ctr: computeCTR(row.metrics_clicks, row.metrics_impressions),
      cpc: computeCPC(spend, row.metrics_clicks),
      cpa: computeCPA(spend, row.metrics_conversions),
      currency: row.currency_code,
    };
  });

  const totalSpend = normalized.reduce((s, r) => s + r.spend, 0);
  const wastedSpend = normalized
    .filter((r) => r.conversions === 0)
    .reduce((s, r) => s + r.spend, 0);

  logger.info("GoogleAdsService: returning search terms", { count: normalized.length });

  return {
    platform: "google_ads",
    query_date_range: range,
    row_count: normalized.length,
    data_mode: "live",
    total_spend: totalSpend,
    wasted_spend: wastedSpend,
    wasted_spend_pct: totalSpend > 0 ? wastedSpend / totalSpend : 0,
    search_terms: normalized,
  };
}

export async function getGoogleAdsKeywords(
  params: GoogleAdsKeywordsInput,
  client: ClientConfig
): Promise<GoogleAdsKeywordsResponse> {
  if (!client.google_ads) {
    throw new Error(`Client "${client.id}" does not have Google Ads configured.`);
  }

  const range = {
    start: params.date_range_start ?? defaultDateRange(30).start,
    end: params.date_range_end ?? defaultDateRange(30).end,
  };

  logger.info("GoogleAdsService: fetching keywords", { client: client.id, range, mode: "live" });

  const rawRows = await fetchGoogleAdsKeywords(params, client.google_ads);

  const normalized: NormalizedGoogleAdsKeyword[] = rawRows.map((row) => {
    const spend = row.metrics_cost_micros / 1_000_000;
    return {
      keyword_text: row.keyword_text,
      match_type: row.match_type,
      quality_score: row.quality_score,
      creative_quality_score: row.creative_quality_score,
      post_click_quality_score: row.post_click_quality_score,
      search_predicted_ctr: row.search_predicted_ctr,
      campaign_id: row.campaign_id,
      campaign_name: row.campaign_name,
      ad_group_id: row.ad_group_id,
      ad_group_name: row.ad_group_name,
      status: row.keyword_status,
      impressions: row.metrics_impressions,
      clicks: row.metrics_clicks,
      spend,
      conversions: row.metrics_conversions,
      ctr: computeCTR(row.metrics_clicks, row.metrics_impressions),
      cpc: computeCPC(spend, row.metrics_clicks),
      cpa: computeCPA(spend, row.metrics_conversions),
      currency: row.currency_code,
    };
  });

  const distribution = normalized.reduce(
    (acc, kw) => {
      if (kw.quality_score === null) return { ...acc, no_score: acc.no_score + 1 };
      if (kw.quality_score <= 4) return { ...acc, below_5: acc.below_5 + 1 };
      if (kw.quality_score <= 7) return { ...acc, between_5_and_7: acc.between_5_and_7 + 1 };
      return { ...acc, above_7: acc.above_7 + 1 };
    },
    { below_5: 0, between_5_and_7: 0, above_7: 0, no_score: 0 }
  );

  logger.info("GoogleAdsService: returning keywords", { count: normalized.length });

  return {
    platform: "google_ads",
    query_date_range: range,
    row_count: normalized.length,
    data_mode: "live",
    quality_score_distribution: distribution,
    keywords: normalized,
  };
}

export async function getGoogleAdsImpressionShare(
  params: GoogleAdsImpressionShareInput,
  client: ClientConfig
): Promise<GoogleAdsImpressionShareResponse> {
  if (!client.google_ads) {
    throw new Error(`Client "${client.id}" does not have Google Ads configured.`);
  }

  const range = {
    start: params.date_range_start ?? defaultDateRange(30).start,
    end: params.date_range_end ?? defaultDateRange(30).end,
  };

  logger.info("GoogleAdsService: fetching impression share", { client: client.id, range, mode: "live" });

  const rawRows = await fetchGoogleAdsImpressionShare(params, client.google_ads);

  const statusMap: Record<string, NormalizedGoogleAdsImpressionShare["campaign_status"]> = {
    ENABLED: "ACTIVE",
    PAUSED: "PAUSED",
    REMOVED: "ENDED",
  };

  const normalized: NormalizedGoogleAdsImpressionShare[] = rawRows.map((row) => {
    const is = row.search_impression_share;
    const estimatedMissed =
      is !== null && row.metrics_impressions > 0
        ? Math.round(row.metrics_impressions * ((1 - is) / is))
        : null;

    return {
      campaign_id: row.campaign_id,
      campaign_name: row.campaign_name,
      campaign_status: statusMap[row.campaign_status] ?? "ENDED",
      impressions: row.metrics_impressions,
      clicks: row.metrics_clicks,
      spend: row.metrics_cost_micros / 1_000_000,
      conversions: row.metrics_conversions,
      search_impression_share: is,
      search_budget_lost_impression_share: row.search_budget_lost_impression_share,
      search_rank_lost_impression_share: row.search_rank_lost_impression_share,
      estimated_missed_impressions: estimatedMissed,
      currency: row.currency_code,
    };
  });

  logger.info("GoogleAdsService: returning impression share", { count: normalized.length });

  return {
    platform: "google_ads",
    query_date_range: range,
    row_count: normalized.length,
    data_mode: "live",
    campaigns: normalized,
  };
}

const DAY_OF_WEEK_VALUES: DayOfWeek[] = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
];

// Google Ads DayOfWeekEnum: UNSPECIFIED=0, UNKNOWN=1, MONDAY=2, ..., SUNDAY=8.
// The google-ads-api library returns the integer value from segments.day_of_week;
// when falling back to live API shapes that emit strings, we also accept those.
const DAY_OF_WEEK_BY_ENUM: Record<number, DayOfWeek> = {
  2: "MONDAY",
  3: "TUESDAY",
  4: "WEDNESDAY",
  5: "THURSDAY",
  6: "FRIDAY",
  7: "SATURDAY",
  8: "SUNDAY",
};

function toDayOfWeek(raw: string | number): DayOfWeek {
  if (typeof raw === "number") {
    return DAY_OF_WEEK_BY_ENUM[raw] ?? "MONDAY";
  }
  if (typeof raw === "string") {
    const upper = raw.toUpperCase();
    if ((DAY_OF_WEEK_VALUES as readonly string[]).includes(upper)) {
      return upper as DayOfWeek;
    }
    const asNumber = Number(raw);
    if (!Number.isNaN(asNumber) && DAY_OF_WEEK_BY_ENUM[asNumber]) {
      return DAY_OF_WEEK_BY_ENUM[asNumber]!;
    }
  }
  return "MONDAY";
}

export async function getGoogleAdsHourlyPerformance(
  params: GoogleAdsHourlyPerformanceInput,
  client: ClientConfig
): Promise<HourlyPerformanceResponse> {
  if (!client.google_ads) {
    throw new Error(`Client "${client.id}" does not have Google Ads configured.`);
  }

  const range = {
    start: params.date_range_start ?? defaultDateRange(30).start,
    end: params.date_range_end ?? defaultDateRange(30).end,
  };

  const rawRows = await fetchGoogleAdsHourlyPerformance(params, client.google_ads);

  const rows: HourlyPerformanceRow[] = rawRows.map((row) => {
    const spend = row.metrics_cost_micros / 1_000_000;
    return {
      platform: "google_ads",
      account_id: row.customer_id,
      account_name: row.customer_descriptive_name,
      campaign_id: row.campaign_id,
      campaign_name: row.campaign_name,
      day_of_week: toDayOfWeek(row.day_of_week),
      hour: row.hour,
      impressions: row.metrics_impressions,
      clicks: row.metrics_clicks,
      spend,
      conversions: row.metrics_conversions,
      conversion_value: row.metrics_conversions_value,
      ctr: computeCTR(row.metrics_clicks, row.metrics_impressions),
      cpc: computeCPC(spend, row.metrics_clicks),
      cpa: computeCPA(spend, row.metrics_conversions),
      roas: computeROAS(row.metrics_conversions_value, spend),
      currency: row.currency_code,
    };
  });

  logger.info("GoogleAdsService: hourly performance", { rowCount: rows.length });

  return {
    platform: "google_ads",
    query_date_range: range,
    row_count: rows.length,
    data_mode: "live",
    rows,
  };
}
