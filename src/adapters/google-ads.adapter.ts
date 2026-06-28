/**
 * adapters/google-ads.adapter.ts
 *
 * ADAPTER LAYER — Google Ads
 *
 * Responsibility: retrieve raw campaign data from Google Ads.
 * This is the ONLY file that knows about Google Ads API shapes, endpoints,
 * authentication, and query language (GAQL).
 *
 * Shared OAuth app credentials (client_id, client_secret, developer_token)
 * come from config. Client-specific credentials (refresh_token, customer_id,
 * login_customer_id) are passed in via ClientGoogleAdsConfig.
 */

import { GoogleAdsApi } from "google-ads-api";
import { config } from "../config/index.js";
import { logger } from "../utils/logger.js";
import { defaultDateRange } from "../utils/date.js";
import type {
  GoogleAdsCampaignPerformanceInput,
  GoogleAdsSearchTermsInput,
  GoogleAdsKeywordsInput,
  GoogleAdsImpressionShareInput,
  GoogleAdsHourlyPerformanceInput,
} from "../schemas/tool-inputs.schema.js";
import type { ClientGoogleAdsConfig } from "../schemas/client.schema.js";

// ── Empty-result-tolerant query ───────────────────────────────────────────────

/**
 * The google-ads-api library streams search results (`searchStream`) through
 * the `stream-json` parser. When a query matches ZERO rows, Google returns an
 * empty HTTP body and stream-json throws
 *   "Parser cannot parse input: expected a value"
 * instead of yielding an empty array. This is routine on PMax-heavy accounts
 * where `search_term_view` / `keyword_view` legitimately have no rows.
 *
 * `queryAllowEmpty` treats that one specific parser error as "no rows" and
 * returns []. Any other error is re-thrown untouched.
 */
type QueryableCustomer = { query: <T>(gaql: string) => Promise<T> };

const EMPTY_STREAM_ERROR = "Parser cannot parse input: expected a value";

async function queryAllowEmpty<TRow>(
  customer: QueryableCustomer,
  gaql: string
): Promise<TRow[]> {
  try {
    return await customer.query<TRow[]>(gaql);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes(EMPTY_STREAM_ERROR)) {
      logger.info("GoogleAdsAdapter: empty searchStream result, returning []", {
        gaql: gaql.replace(/\s+/g, " ").trim().slice(0, 80),
      });
      return [];
    }
    throw error;
  }
}

// ── Raw API shape ─────────────────────────────────────────────────────────────

export interface GoogleAdsRawCampaign {
  customer_id: string;
  customer_descriptive_name: string;
  campaign_id: string;
  campaign_name: string;
  campaign_status: "ENABLED" | "PAUSED" | "REMOVED";
  campaign_advertising_channel_type: string;
  campaign_bidding_strategy_type: string;
  segments_date: string; // YYYY-MM-DD
  metrics_impressions: number;
  metrics_clicks: number;
  metrics_cost_micros: number;
  metrics_conversions: number;
  metrics_conversions_value: number;
  metrics_all_conversions: number;
  currency_code: string;
}

// ── Fetch function ────────────────────────────────────────────────────────────

export async function fetchGoogleAdsCampaigns(
  params: GoogleAdsCampaignPerformanceInput,
  credentials: ClientGoogleAdsConfig
): Promise<GoogleAdsRawCampaign[]> {
  return fetchLive(params, credentials);
}

// ── Live implementation ───────────────────────────────────────────────────────

async function fetchLive(
  params: GoogleAdsCampaignPerformanceInput,
  credentials: ClientGoogleAdsConfig
): Promise<GoogleAdsRawCampaign[]> {
  const client = new GoogleAdsApi({
    client_id: config.googleAds.clientId!,
    client_secret: config.googleAds.clientSecret!,
    developer_token: config.googleAds.developerToken!,
  });

  const range = {
    start: params.date_range_start ?? config.defaultDates.from ?? defaultDateRange(30).start,
    end: params.date_range_end ?? config.defaultDates.to ?? defaultDateRange(30).end,
  };

  const customerIds =
    params.customer_ids && params.customer_ids.length > 0
      ? params.customer_ids
      : [credentials.customer_id];

  logger.debug("GoogleAdsAdapter: querying live API", { customerIds, range });

  const allRows: GoogleAdsRawCampaign[] = [];

  for (const customerId of customerIds) {
    const customer = client.Customer({
      customer_id: customerId,
      refresh_token: credentials.refresh_token,
      ...(credentials.login_customer_id
        ? { login_customer_id: credentials.login_customer_id }
        : {}),
    });

    let gaql = `
      SELECT
        customer.id,
        customer.descriptive_name,
        campaign.id,
        campaign.name,
        campaign.status,
        campaign.advertising_channel_type,
        campaign.bidding_strategy_type,
        segments.date,
        metrics.impressions,
        metrics.clicks,
        metrics.cost_micros,
        metrics.conversions,
        metrics.conversions_value,
        metrics.all_conversions
      FROM campaign
      WHERE segments.date BETWEEN '${range.start}' AND '${range.end}'
        AND campaign.status != 'REMOVED'
    `;

    if (params.campaign_ids && params.campaign_ids.length > 0) {
      const ids = params.campaign_ids.map((id) => `'${id}'`).join(", ");
      gaql += `  AND campaign.id IN (${ids})\n`;
    }

    if (params.statuses && params.statuses.length > 0) {
      const statusMap: Record<string, string> = {
        ACTIVE: "ENABLED",
        PAUSED: "PAUSED",
        ENDED: "REMOVED",
      };
      const mapped = params.statuses.map((s) => `'${statusMap[s] ?? s}'`).join(", ");
      gaql += `  AND campaign.status IN (${mapped})\n`;
    }

    type GaqlRow = {
      customer: { id: string; descriptive_name: string };
      campaign: {
        id: string;
        name: string;
        status: string;
        advertising_channel_type: string;
        bidding_strategy_type: string;
      };
      segments: { date: string };
      metrics: {
        impressions: number;
        clicks: number;
        cost_micros: number;
        conversions: number;
        conversions_value: number;
        all_conversions: number;
      };
    };

    const rows = await queryAllowEmpty<GaqlRow>(customer, gaql);

    for (const row of rows) {
      allRows.push({
        customer_id: String(row.customer.id),
        customer_descriptive_name: row.customer.descriptive_name,
        campaign_id: String(row.campaign.id),
        campaign_name: row.campaign.name,
        campaign_status: row.campaign.status as GoogleAdsRawCampaign["campaign_status"],
        campaign_advertising_channel_type: row.campaign.advertising_channel_type,
        campaign_bidding_strategy_type: row.campaign.bidding_strategy_type,
        segments_date: row.segments.date,
        metrics_impressions: row.metrics.impressions,
        metrics_clicks: row.metrics.clicks,
        metrics_cost_micros: row.metrics.cost_micros,
        metrics_conversions: row.metrics.conversions,
        metrics_conversions_value: row.metrics.conversions_value,
        metrics_all_conversions: row.metrics.all_conversions,
        currency_code: credentials.currency,
      });
    }
  }

  logger.info("GoogleAdsAdapter: live fetch complete", { rows: allRows.length });
  return allRows;
}

// ── Raw API shapes — search terms, keywords, impression share ─────────────────

export interface GoogleAdsRawSearchTerm {
  search_term: string;
  search_term_status: "ADDED" | "EXCLUDED" | "NONE";
  campaign_id: string;
  campaign_name: string;
  ad_group_id: string;
  ad_group_name: string;
  metrics_impressions: number;
  metrics_clicks: number;
  metrics_cost_micros: number;
  metrics_conversions: number;
  currency_code: string;
}

export interface GoogleAdsRawKeyword {
  keyword_text: string;
  match_type: "BROAD" | "PHRASE" | "EXACT";
  quality_score: number | null;
  creative_quality_score: "ABOVE_AVERAGE" | "AVERAGE" | "BELOW_AVERAGE" | "UNKNOWN";
  post_click_quality_score: "ABOVE_AVERAGE" | "AVERAGE" | "BELOW_AVERAGE" | "UNKNOWN";
  search_predicted_ctr: "ABOVE_AVERAGE" | "AVERAGE" | "BELOW_AVERAGE" | "UNKNOWN";
  campaign_id: string;
  campaign_name: string;
  ad_group_id: string;
  ad_group_name: string;
  keyword_status: "ENABLED" | "PAUSED" | "REMOVED";
  metrics_impressions: number;
  metrics_clicks: number;
  metrics_cost_micros: number;
  metrics_conversions: number;
  currency_code: string;
}

export interface GoogleAdsRawImpressionShare {
  campaign_id: string;
  campaign_name: string;
  campaign_status: "ENABLED" | "PAUSED" | "REMOVED";
  metrics_impressions: number;
  metrics_clicks: number;
  metrics_cost_micros: number;
  metrics_conversions: number;
  search_impression_share: number | null;
  search_budget_lost_impression_share: number | null;
  search_rank_lost_impression_share: number | null;
  currency_code: string;
}

// ── Fetch functions ───────────────────────────────────────────────────────────

export async function fetchGoogleAdsSearchTerms(
  params: GoogleAdsSearchTermsInput,
  credentials: ClientGoogleAdsConfig
): Promise<GoogleAdsRawSearchTerm[]> {
  return fetchSearchTermsLive(params, credentials);
}

export async function fetchGoogleAdsKeywords(
  params: GoogleAdsKeywordsInput,
  credentials: ClientGoogleAdsConfig
): Promise<GoogleAdsRawKeyword[]> {
  return fetchKeywordsLive(params, credentials);
}

export async function fetchGoogleAdsImpressionShare(
  params: GoogleAdsImpressionShareInput,
  credentials: ClientGoogleAdsConfig
): Promise<GoogleAdsRawImpressionShare[]> {
  return fetchImpressionShareLive(params, credentials);
}

// ── Hourly performance (dayparting) ──────────────────────────────────────────

export interface GoogleAdsRawHourlyRow {
  customer_id: string;
  customer_descriptive_name: string;
  campaign_id: string;
  campaign_name: string;
  // The google-ads-api library returns `segments.day_of_week` as the integer
  // DayOfWeekEnum (MONDAY=2..SUNDAY=8). Typed as `string | number` so the
  // service layer can normalise either form.
  day_of_week: string | number;
  hour: number; // 0–23
  metrics_impressions: number;
  metrics_clicks: number;
  metrics_cost_micros: number;
  metrics_conversions: number;
  metrics_conversions_value: number;
  currency_code: string;
}

export async function fetchGoogleAdsHourlyPerformance(
  params: GoogleAdsHourlyPerformanceInput,
  credentials: ClientGoogleAdsConfig
): Promise<GoogleAdsRawHourlyRow[]> {
  return fetchHourlyPerformanceLive(params, credentials);
}

async function fetchHourlyPerformanceLive(
  params: GoogleAdsHourlyPerformanceInput,
  credentials: ClientGoogleAdsConfig
): Promise<GoogleAdsRawHourlyRow[]> {
  const client = new GoogleAdsApi({
    client_id: config.googleAds.clientId!,
    client_secret: config.googleAds.clientSecret!,
    developer_token: config.googleAds.developerToken!,
  });

  const range = {
    start: params.date_range_start ?? config.defaultDates.from ?? defaultDateRange(30).start,
    end: params.date_range_end ?? config.defaultDates.to ?? defaultDateRange(30).end,
  };

  const customerIds =
    params.customer_ids && params.customer_ids.length > 0
      ? params.customer_ids
      : [credentials.customer_id];

  logger.debug("GoogleAdsAdapter: querying hourly performance", { customerIds, range });

  const allRows: GoogleAdsRawHourlyRow[] = [];

  for (const customerId of customerIds) {
    const customer = client.Customer({
      customer_id: customerId,
      refresh_token: credentials.refresh_token,
      ...(credentials.login_customer_id
        ? { login_customer_id: credentials.login_customer_id }
        : {}),
    });

    let gaql = `
      SELECT
        customer.id,
        customer.descriptive_name,
        campaign.id,
        campaign.name,
        segments.day_of_week,
        segments.hour,
        metrics.impressions,
        metrics.clicks,
        metrics.cost_micros,
        metrics.conversions,
        metrics.conversions_value
      FROM campaign
      WHERE segments.date BETWEEN '${range.start}' AND '${range.end}'
        AND campaign.status != 'REMOVED'
    `;

    if (params.campaign_ids && params.campaign_ids.length > 0) {
      const ids = params.campaign_ids.map((id) => `'${id}'`).join(", ");
      gaql += `  AND campaign.id IN (${ids})\n`;
    }

    type GaqlRow = {
      customer: { id: string; descriptive_name: string };
      campaign: { id: string; name: string };
      segments: { day_of_week: string | number; hour: number };
      metrics: {
        impressions: number;
        clicks: number;
        cost_micros: number;
        conversions: number;
        conversions_value: number;
      };
    };

    const rows = await queryAllowEmpty<GaqlRow>(customer, gaql);

    for (const row of rows) {
      allRows.push({
        customer_id: String(row.customer.id),
        customer_descriptive_name: row.customer.descriptive_name,
        campaign_id: String(row.campaign.id),
        campaign_name: row.campaign.name,
        day_of_week: row.segments.day_of_week,
        hour: row.segments.hour,
        metrics_impressions: row.metrics.impressions,
        metrics_clicks: row.metrics.clicks,
        metrics_cost_micros: row.metrics.cost_micros,
        metrics_conversions: row.metrics.conversions,
        metrics_conversions_value: row.metrics.conversions_value,
        currency_code: credentials.currency,
      });
    }
  }

  logger.info("GoogleAdsAdapter: hourly fetch complete", { rows: allRows.length });
  return allRows;
}

// ── Search terms — live ───────────────────────────────────────────────────────

async function fetchSearchTermsLive(
  params: GoogleAdsSearchTermsInput,
  credentials: ClientGoogleAdsConfig
): Promise<GoogleAdsRawSearchTerm[]> {
  const client = new GoogleAdsApi({
    client_id: config.googleAds.clientId!,
    client_secret: config.googleAds.clientSecret!,
    developer_token: config.googleAds.developerToken!,
  });

  const range = {
    start: params.date_range_start ?? config.defaultDates.from ?? defaultDateRange(30).start,
    end: params.date_range_end ?? config.defaultDates.to ?? defaultDateRange(30).end,
  };

  const customerIds =
    params.customer_ids && params.customer_ids.length > 0
      ? params.customer_ids
      : [credentials.customer_id];

  logger.debug("GoogleAdsAdapter: querying search terms live", { customerIds, range });

  const allRows: GoogleAdsRawSearchTerm[] = [];

  for (const customerId of customerIds) {
    const customer = client.Customer({
      customer_id: customerId,
      refresh_token: credentials.refresh_token,
      ...(credentials.login_customer_id ? { login_customer_id: credentials.login_customer_id } : {}),
    });

    let gaql = `
      SELECT
        search_term_view.search_term,
        search_term_view.status,
        campaign.id,
        campaign.name,
        ad_group.id,
        ad_group.name,
        metrics.impressions,
        metrics.clicks,
        metrics.cost_micros,
        metrics.conversions
      FROM search_term_view
      WHERE segments.date BETWEEN '${range.start}' AND '${range.end}'
        AND campaign.status != 'REMOVED'
    `;

    if (params.campaign_ids && params.campaign_ids.length > 0) {
      const ids = params.campaign_ids.map((id) => `'${id}'`).join(", ");
      gaql += `  AND campaign.id IN (${ids})\n`;
    }
    if (params.zero_conversions_only) {
      gaql += `  AND metrics.conversions = 0\n`;
    }

    gaql += `  ORDER BY metrics.cost_micros DESC\n`;
    gaql += `  LIMIT ${params.limit ?? 100}\n`;

    type GaqlRow = {
      search_term_view: { search_term: string; status: string };
      campaign: { id: string; name: string };
      ad_group: { id: string; name: string };
      metrics: { impressions: number; clicks: number; cost_micros: number; conversions: number };
    };

    const rows = await queryAllowEmpty<GaqlRow>(customer, gaql);

    for (const row of rows) {
      allRows.push({
        search_term: row.search_term_view.search_term,
        search_term_status: row.search_term_view.status as GoogleAdsRawSearchTerm["search_term_status"],
        campaign_id: String(row.campaign.id),
        campaign_name: row.campaign.name,
        ad_group_id: String(row.ad_group.id),
        ad_group_name: row.ad_group.name,
        metrics_impressions: row.metrics.impressions,
        metrics_clicks: row.metrics.clicks,
        metrics_cost_micros: row.metrics.cost_micros,
        metrics_conversions: row.metrics.conversions,
        currency_code: credentials.currency,
      });
    }
  }

  logger.info("GoogleAdsAdapter: search terms live fetch complete", { rows: allRows.length });
  return allRows;
}

// ── Keywords — live ───────────────────────────────────────────────────────────

async function fetchKeywordsLive(
  params: GoogleAdsKeywordsInput,
  credentials: ClientGoogleAdsConfig
): Promise<GoogleAdsRawKeyword[]> {
  const client = new GoogleAdsApi({
    client_id: config.googleAds.clientId!,
    client_secret: config.googleAds.clientSecret!,
    developer_token: config.googleAds.developerToken!,
  });

  const range = {
    start: params.date_range_start ?? config.defaultDates.from ?? defaultDateRange(30).start,
    end: params.date_range_end ?? config.defaultDates.to ?? defaultDateRange(30).end,
  };

  const customerIds =
    params.customer_ids && params.customer_ids.length > 0
      ? params.customer_ids
      : [credentials.customer_id];

  logger.debug("GoogleAdsAdapter: querying keywords live", { customerIds, range });

  const allRows: GoogleAdsRawKeyword[] = [];

  for (const customerId of customerIds) {
    const customer = client.Customer({
      customer_id: customerId,
      refresh_token: credentials.refresh_token,
      ...(credentials.login_customer_id ? { login_customer_id: credentials.login_customer_id } : {}),
    });

    let gaql = `
      SELECT
        ad_group_criterion.keyword.text,
        ad_group_criterion.keyword.match_type,
        ad_group_criterion.quality_info.quality_score,
        ad_group_criterion.quality_info.creative_quality_score,
        ad_group_criterion.quality_info.post_click_quality_score,
        ad_group_criterion.quality_info.search_predicted_ctr,
        ad_group_criterion.status,
        campaign.id,
        campaign.name,
        ad_group.id,
        ad_group.name,
        metrics.impressions,
        metrics.clicks,
        metrics.cost_micros,
        metrics.conversions
      FROM keyword_view
      WHERE segments.date BETWEEN '${range.start}' AND '${range.end}'
        AND campaign.status != 'REMOVED'
        AND ad_group_criterion.status != 'REMOVED'
    `;

    if (params.campaign_ids && params.campaign_ids.length > 0) {
      const ids = params.campaign_ids.map((id) => `'${id}'`).join(", ");
      gaql += `  AND campaign.id IN (${ids})\n`;
    }
    if (params.statuses && params.statuses.length > 0) {
      const statusMap: Record<string, string> = { ACTIVE: "ENABLED", PAUSED: "PAUSED" };
      const mapped = params.statuses.map((s) => `'${statusMap[s] ?? s}'`).join(", ");
      gaql += `  AND ad_group_criterion.status IN (${mapped})\n`;
    }
    if (params.min_impressions && params.min_impressions > 0) {
      gaql += `  AND metrics.impressions >= ${params.min_impressions}\n`;
    }

    gaql += `  ORDER BY metrics.cost_micros DESC\n`;
    gaql += `  LIMIT ${params.limit ?? 100}\n`;

    type GaqlRow = {
      ad_group_criterion: {
        keyword: { text: string; match_type: string };
        // quality_info is absent on keywords that have no QS yet (low
        // impressions, new, or paused-without-history). The google-ads-api
        // library returns undefined for the whole object in that case.
        quality_info?: {
          quality_score?: number | null;
          creative_quality_score?: string;
          post_click_quality_score?: string;
          search_predicted_ctr?: string;
        };
        status: string;
      };
      campaign: { id: string; name: string };
      ad_group: { id: string; name: string };
      metrics: { impressions: number; clicks: number; cost_micros: number; conversions: number };
    };

    const rows = await queryAllowEmpty<GaqlRow>(customer, gaql);

    for (const row of rows) {
      const qi = row.ad_group_criterion.quality_info;
      allRows.push({
        keyword_text: row.ad_group_criterion.keyword.text,
        match_type: row.ad_group_criterion.keyword.match_type as GoogleAdsRawKeyword["match_type"],
        quality_score: qi?.quality_score ?? null,
        creative_quality_score: (qi?.creative_quality_score ?? "UNKNOWN") as GoogleAdsRawKeyword["creative_quality_score"],
        post_click_quality_score: (qi?.post_click_quality_score ?? "UNKNOWN") as GoogleAdsRawKeyword["post_click_quality_score"],
        search_predicted_ctr: (qi?.search_predicted_ctr ?? "UNKNOWN") as GoogleAdsRawKeyword["search_predicted_ctr"],
        campaign_id: String(row.campaign.id),
        campaign_name: row.campaign.name,
        ad_group_id: String(row.ad_group.id),
        ad_group_name: row.ad_group.name,
        keyword_status: row.ad_group_criterion.status as GoogleAdsRawKeyword["keyword_status"],
        metrics_impressions: row.metrics.impressions,
        metrics_clicks: row.metrics.clicks,
        metrics_cost_micros: row.metrics.cost_micros,
        metrics_conversions: row.metrics.conversions,
        currency_code: credentials.currency,
      });
    }
  }

  logger.info("GoogleAdsAdapter: keywords live fetch complete", { rows: allRows.length });
  return allRows;
}

// ── Impression share — live ───────────────────────────────────────────────────

async function fetchImpressionShareLive(
  params: GoogleAdsImpressionShareInput,
  credentials: ClientGoogleAdsConfig
): Promise<GoogleAdsRawImpressionShare[]> {
  const client = new GoogleAdsApi({
    client_id: config.googleAds.clientId!,
    client_secret: config.googleAds.clientSecret!,
    developer_token: config.googleAds.developerToken!,
  });

  const range = {
    start: params.date_range_start ?? config.defaultDates.from ?? defaultDateRange(30).start,
    end: params.date_range_end ?? config.defaultDates.to ?? defaultDateRange(30).end,
  };

  const customerIds =
    params.customer_ids && params.customer_ids.length > 0
      ? params.customer_ids
      : [credentials.customer_id];

  logger.debug("GoogleAdsAdapter: querying impression share live", { customerIds, range });

  const allRows: GoogleAdsRawImpressionShare[] = [];

  for (const customerId of customerIds) {
    const customer = client.Customer({
      customer_id: customerId,
      refresh_token: credentials.refresh_token,
      ...(credentials.login_customer_id ? { login_customer_id: credentials.login_customer_id } : {}),
    });

    let gaql = `
      SELECT
        campaign.id,
        campaign.name,
        campaign.status,
        metrics.impressions,
        metrics.clicks,
        metrics.cost_micros,
        metrics.conversions,
        metrics.search_impression_share,
        metrics.search_budget_lost_impression_share,
        metrics.search_rank_lost_impression_share
      FROM campaign
      WHERE segments.date BETWEEN '${range.start}' AND '${range.end}'
        AND campaign.status != 'REMOVED'
        AND campaign.advertising_channel_type IN ('SEARCH', 'PERFORMANCE_MAX')
    `;

    if (params.campaign_ids && params.campaign_ids.length > 0) {
      const ids = params.campaign_ids.map((id) => `'${id}'`).join(", ");
      gaql += `  AND campaign.id IN (${ids})\n`;
    }
    if (params.statuses && params.statuses.length > 0) {
      const statusMap: Record<string, string> = { ACTIVE: "ENABLED", PAUSED: "PAUSED", ENDED: "REMOVED" };
      const mapped = params.statuses.map((s) => `'${statusMap[s] ?? s}'`).join(", ");
      gaql += `  AND campaign.status IN (${mapped})\n`;
    }

    gaql += `  ORDER BY metrics.cost_micros DESC\n`;

    type GaqlRow = {
      campaign: { id: string; name: string; status: string };
      metrics: {
        impressions: number;
        clicks: number;
        cost_micros: number;
        conversions: number;
        search_impression_share: number | null;
        search_budget_lost_impression_share: number | null;
        search_rank_lost_impression_share: number | null;
      };
    };

    const rows = await queryAllowEmpty<GaqlRow>(customer, gaql);

    for (const row of rows) {
      allRows.push({
        campaign_id: String(row.campaign.id),
        campaign_name: row.campaign.name,
        campaign_status: row.campaign.status as GoogleAdsRawImpressionShare["campaign_status"],
        metrics_impressions: row.metrics.impressions,
        metrics_clicks: row.metrics.clicks,
        metrics_cost_micros: row.metrics.cost_micros,
        metrics_conversions: row.metrics.conversions,
        search_impression_share: row.metrics.search_impression_share,
        search_budget_lost_impression_share: row.metrics.search_budget_lost_impression_share,
        search_rank_lost_impression_share: row.metrics.search_rank_lost_impression_share,
        currency_code: credentials.currency,
      });
    }
  }

  logger.info("GoogleAdsAdapter: impression share live fetch complete", { rows: allRows.length });
  return allRows;
}

