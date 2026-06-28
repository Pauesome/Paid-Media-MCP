/**
 * adapters/meta-ads.adapter.ts
 *
 * ADAPTER LAYER — Meta Marketing API
 *
 * Responsibility: retrieve raw campaign data from the live Meta API.
 * Client-specific credentials (access_token, ad_account_id) are passed
 * in via ClientMetaAdsConfig rather than read from global config.
 */

import { logger } from "../utils/logger.js";
import { defaultDateRange } from "../utils/date.js";
import type {
  MetaCampaignPerformanceInput,
  MetaHourlyPerformanceInput,
  MetaOpportunityScoreInput,
  MetaAuctionRankingsInput,
} from "../schemas/tool-inputs.schema.js";
import type { ClientMetaAdsConfig } from "../schemas/client.schema.js";

// ── Raw API shape ─────────────────────────────────────────────────────────────

export interface MetaRawCampaign {
  account_id: string;
  account_name: string;
  campaign_id: string;
  campaign_name: string;
  status: "ACTIVE" | "PAUSED" | "DELETED" | "ARCHIVED";
  objective: string;
  date_start: string;
  date_stop: string;
  impressions: string;
  clicks: string;
  reach: string;
  spend: string;
  actions: MetaAction[];
  action_values: MetaActionValue[];
  currency: string;
}

export interface MetaAction {
  action_type: string;
  value: string;
}

export interface MetaActionValue {
  action_type: string;
  value: string;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

export function extractActionCount(actions: MetaAction[], type: string): number {
  const match = actions.find((a) => a.action_type === type);
  return match ? parseFloat(match.value) : 0;
}

export function extractActionValue(values: MetaActionValue[], type: string): number {
  const match = values.find((v) => v.action_type === type);
  return match ? parseFloat(match.value) : 0;
}

// ── Fetch function ────────────────────────────────────────────────────────────

export async function fetchMetaCampaigns(
  params: MetaCampaignPerformanceInput,
  credentials: ClientMetaAdsConfig
): Promise<MetaRawCampaign[]> {
  return fetchLive(params, credentials);
}

// ── Live implementation ───────────────────────────────────────────────────────

const GRAPH_API_VERSION = "v21.0";
const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_API_VERSION}`;

type MetaCampaignMeta = {
  id: string;
  name: string;
  status: MetaRawCampaign["status"];
  objective: string;
};

type MetaInsightRow = {
  campaign_id: string;
  campaign_name: string;
  account_id: string;
  account_name: string;
  impressions: string;
  clicks: string;
  reach: string;
  spend: string;
  date_start: string;
  date_stop: string;
  actions?: MetaAction[];
  action_values?: MetaActionValue[];
};

async function graphGet<T>(
  path: string,
  params: Record<string, string>,
  token: string
): Promise<T> {
  const url = new URL(`${GRAPH_BASE}/${path}`);
  url.searchParams.set("access_token", token);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  const res = await fetch(url.toString());
  const json = (await res.json()) as { error?: { message: string } } & T;
  if (json.error) throw new Error(`Meta API error: ${json.error.message}`);
  return json;
}

async function fetchAllPages<T>(
  path: string,
  params: Record<string, string>,
  token: string
): Promise<T[]> {
  const results: T[] = [];
  let after: string | undefined;

  do {
    const p = after ? { ...params, after } : params;
    const page = await graphGet<{
      data: T[];
      paging?: { cursors?: { after?: string }; next?: string };
    }>(path, p, token);
    results.push(...page.data);
    after = page.paging?.next ? page.paging.cursors?.after : undefined;
  } while (after);

  return results;
}

async function fetchLive(
  params: MetaCampaignPerformanceInput,
  credentials: ClientMetaAdsConfig
): Promise<MetaRawCampaign[]> {
  const token = credentials.access_token;
  const start = params.date_range_start ?? defaultDateRange(30).start;
  const end = params.date_range_end ?? defaultDateRange(30).end;

  const accountIds =
    params.ad_account_ids && params.ad_account_ids.length > 0
      ? params.ad_account_ids.map((id) => id.replace(/^act_/, ""))
      : [credentials.ad_account_id];

  logger.debug("MetaAdsAdapter: querying live API", { accountIds, start, end });

  const allRows: MetaRawCampaign[] = [];

  for (const accountId of accountIds) {
    const actId = `act_${accountId}`;

    const campaignsMeta = await fetchAllPages<MetaCampaignMeta>(
      `${actId}/campaigns`,
      { fields: "id,name,status,objective", limit: "200" },
      token
    );
    const metaByIds = new Map(campaignsMeta.map((c) => [c.id, c]));

    const insightParams: Record<string, string> = {
      level: "campaign",
      fields:
        "campaign_id,campaign_name,account_id,account_name,impressions,clicks,reach,spend,actions,action_values",
      time_range: JSON.stringify({ since: start, until: end }),
      time_increment: "1",
      limit: "500",
    };

    if (params.campaign_ids && params.campaign_ids.length > 0) {
      insightParams["filtering"] = JSON.stringify([
        { field: "campaign.id", operator: "IN", value: params.campaign_ids },
      ]);
    }

    const insights = await fetchAllPages<MetaInsightRow>(
      `${actId}/insights`,
      insightParams,
      token
    );

    for (const row of insights) {
      const meta = metaByIds.get(row.campaign_id);

      if (params.statuses && params.statuses.length > 0 && meta) {
        const statusMap: Record<string, string> = {
          ACTIVE: "ACTIVE",
          PAUSED: "PAUSED",
          ENDED: "DELETED",
        };
        const mapped = params.statuses.map((s) => statusMap[s] ?? s);
        if (!mapped.includes(meta.status)) continue;
      }

      allRows.push({
        account_id: row.account_id,
        account_name: row.account_name,
        campaign_id: row.campaign_id,
        campaign_name: row.campaign_name,
        status: meta?.status ?? "ACTIVE",
        objective: meta?.objective ?? "",
        date_start: row.date_start,
        date_stop: row.date_stop,
        impressions: row.impressions,
        clicks: row.clicks,
        reach: row.reach,
        spend: row.spend,
        currency: credentials.currency,
        actions: row.actions ?? [],
        action_values: row.action_values ?? [],
      });
    }
  }

  logger.info("MetaAdsAdapter: live fetch complete", { rows: allRows.length });
  return allRows;
}

// ── Hourly performance (dayparting) ──────────────────────────────────────────
//
// Meta returns one row per (date × hour bucket) via the
// `hourly_stats_aggregated_by_audience_time_zone` breakdown combined with
// `time_increment=1`. Day-of-week is derived client-side from `date_start`.

export interface MetaRawHourlyRow {
  account_id: string;
  account_name: string;
  campaign_id: string;
  campaign_name: string;
  date_start: string; // YYYY-MM-DD (for day-of-week derivation)
  hourly_stats_aggregated_by_audience_time_zone: string; // "HH:MM:SS - HH:MM:59"
  impressions: string;
  clicks: string;
  spend: string;
  actions?: MetaAction[];
  action_values?: MetaActionValue[];
  currency: string;
}

export async function fetchMetaHourlyPerformance(
  params: MetaHourlyPerformanceInput,
  credentials: ClientMetaAdsConfig
): Promise<MetaRawHourlyRow[]> {
  return fetchHourlyLive(params, credentials);
}

async function fetchHourlyLive(
  params: MetaHourlyPerformanceInput,
  credentials: ClientMetaAdsConfig
): Promise<MetaRawHourlyRow[]> {
  const token = credentials.access_token;
  const start = params.date_range_start ?? defaultDateRange(30).start;
  const end = params.date_range_end ?? defaultDateRange(30).end;

  const accountIds =
    params.ad_account_ids && params.ad_account_ids.length > 0
      ? params.ad_account_ids.map((id) => id.replace(/^act_/, ""))
      : [credentials.ad_account_id];

  logger.debug("MetaAdsAdapter: querying hourly performance", { accountIds, start, end });

  const allRows: MetaRawHourlyRow[] = [];

  for (const accountId of accountIds) {
    const actId = `act_${accountId}`;

    const insightParams: Record<string, string> = {
      level: "campaign",
      fields: "campaign_id,campaign_name,account_id,account_name,impressions,clicks,spend,actions,action_values",
      time_range: JSON.stringify({ since: start, until: end }),
      time_increment: "1",
      breakdowns: "hourly_stats_aggregated_by_audience_time_zone",
      limit: "500",
    };

    if (params.campaign_ids && params.campaign_ids.length > 0) {
      insightParams["filtering"] = JSON.stringify([
        { field: "campaign.id", operator: "IN", value: params.campaign_ids },
      ]);
    }

    type HourlyInsightRow = {
      campaign_id: string;
      campaign_name: string;
      account_id: string;
      account_name: string;
      date_start: string;
      date_stop: string;
      hourly_stats_aggregated_by_audience_time_zone: string;
      impressions: string;
      clicks: string;
      spend: string;
      actions?: MetaAction[];
      action_values?: MetaActionValue[];
    };

    const insights = await fetchAllPages<HourlyInsightRow>(
      `${actId}/insights`,
      insightParams,
      token
    );

    for (const row of insights) {
      allRows.push({
        account_id: row.account_id,
        account_name: row.account_name,
        campaign_id: row.campaign_id,
        campaign_name: row.campaign_name,
        date_start: row.date_start,
        hourly_stats_aggregated_by_audience_time_zone: row.hourly_stats_aggregated_by_audience_time_zone,
        impressions: row.impressions,
        clicks: row.clicks,
        spend: row.spend,
        actions: row.actions ?? [],
        action_values: row.action_values ?? [],
        currency: credentials.currency,
      });
    }
  }

  logger.info("MetaAdsAdapter: hourly fetch complete", { rows: allRows.length });
  return allRows;
}

// ── Account-level: opportunity score + recommendations ───────────────────────
//
// Meta's account-level opportunity score and per-entity recommendations are
// exposed through the `/act_<id>/recommendations` Marketing API edge.
// Documented in the Nov 2025 dev blog ("Unlock peak performance with new
// opportunity score features"). Field shape varies and is still rolling out —
// we project the most stable subset and surface the rest as warnings.

export interface MetaRawRecommendation {
  id?: string;
  recommendation_type?: string;
  title?: string;
  description?: string;
  level?: string;
  campaign_id?: string;
  adset_id?: string;
  ad_id?: string;
  estimated_lift?: string;
  status?: string;
}

export interface MetaRawOpportunityAccount {
  account_id: string;
  opportunity_score: number | null;
  recommendations: MetaRawRecommendation[];
  warnings: string[];
}

export async function fetchMetaOpportunityScore(
  params: MetaOpportunityScoreInput,
  credentials: ClientMetaAdsConfig
): Promise<MetaRawOpportunityAccount[]> {
  return fetchOpportunityLive(params, credentials);
}

async function fetchOpportunityLive(
  params: MetaOpportunityScoreInput,
  credentials: ClientMetaAdsConfig
): Promise<MetaRawOpportunityAccount[]> {
  const token = credentials.access_token;

  const accountIds =
    params.ad_account_ids && params.ad_account_ids.length > 0
      ? params.ad_account_ids.map((id) => id.replace(/^act_/, ""))
      : [credentials.ad_account_id];

  const out: MetaRawOpportunityAccount[] = [];

  for (const accountId of accountIds) {
    const actId = `act_${accountId}`;
    const warnings: string[] = [];

    let score: number | null = null;
    try {
      const accountInfo = await graphGet<{ opportunity_score?: number }>(
        actId,
        { fields: "opportunity_score" },
        token
      );
      score = typeof accountInfo.opportunity_score === "number" ? accountInfo.opportunity_score : null;
    } catch (err) {
      warnings.push(
        `opportunity_score field not available for ${actId}: ${(err as Error).message}`
      );
    }

    let recs: MetaRawRecommendation[] = [];
    try {
      recs = await fetchAllPages<MetaRawRecommendation>(
        `${actId}/recommendations`,
        {
          fields:
            "id,recommendation_type,title,description,level,campaign_id,adset_id,ad_id,estimated_lift,status",
          limit: "100",
        },
        token
      );
    } catch (err) {
      warnings.push(`recommendations edge unavailable for ${actId}: ${(err as Error).message}`);
    }

    out.push({ account_id: accountId, opportunity_score: score, recommendations: recs, warnings });
  }

  logger.info("MetaAdsAdapter: opportunity-score fetch complete", {
    accounts: out.length,
    totalRecs: out.reduce((s, a) => s + a.recommendations.length, 0),
  });
  return out;
}

// ── Auction Ranking Benchmarks (existing /insights fields, ad-level) ─────────

export interface MetaRawAuctionRanking {
  account_id: string;
  campaign_id: string;
  campaign_name: string;
  adset_id: string;
  ad_id: string;
  ad_name: string;
  impressions: number;
  spend: number;
  currency: string;
  quality_ranking: string;
  engagement_rate_ranking: string;
  conversion_rate_ranking: string;
}

const RANKING_FALLBACK = "UNKNOWN";

function normalizeRanking(raw: string | undefined | null): string {
  if (!raw) return RANKING_FALLBACK;
  const upper = raw.toUpperCase().replace(/-/g, "_");
  if (
    upper === "ABOVE_AVERAGE" ||
    upper === "AVERAGE" ||
    upper === "BELOW_AVERAGE_35" ||
    upper === "BELOW_AVERAGE_20" ||
    upper === "BELOW_AVERAGE_10"
  ) {
    return upper;
  }
  // Some accounts return generic "BELOW_AVERAGE" without bucket; treat as 35
  if (upper === "BELOW_AVERAGE") return "BELOW_AVERAGE_35";
  return RANKING_FALLBACK;
}

export async function fetchMetaAuctionRankings(
  params: MetaAuctionRankingsInput,
  credentials: ClientMetaAdsConfig
): Promise<MetaRawAuctionRanking[]> {
  return fetchRankingsLive(params, credentials);
}

async function fetchRankingsLive(
  params: MetaAuctionRankingsInput,
  credentials: ClientMetaAdsConfig
): Promise<MetaRawAuctionRanking[]> {
  const token = credentials.access_token;
  const start = params.date_range_start ?? defaultDateRange(30).start;
  const end = params.date_range_end ?? defaultDateRange(30).end;

  const accountIds =
    params.ad_account_ids && params.ad_account_ids.length > 0
      ? params.ad_account_ids.map((id) => id.replace(/^act_/, ""))
      : [credentials.ad_account_id];

  const out: MetaRawAuctionRanking[] = [];

  for (const accountId of accountIds) {
    const actId = `act_${accountId}`;

    const insightParams: Record<string, string> = {
      level: "ad",
      fields:
        "account_id,campaign_id,campaign_name,adset_id,ad_id,ad_name,impressions,spend,quality_ranking,engagement_rate_ranking,conversion_rate_ranking",
      time_range: JSON.stringify({ since: start, until: end }),
      limit: "500",
    };

    const filters: Array<Record<string, unknown>> = [];
    if (params.campaign_ids && params.campaign_ids.length > 0) {
      filters.push({ field: "campaign.id", operator: "IN", value: params.campaign_ids });
    }
    if (params.ad_ids && params.ad_ids.length > 0) {
      filters.push({ field: "ad.id", operator: "IN", value: params.ad_ids });
    }
    if (filters.length > 0) {
      insightParams["filtering"] = JSON.stringify(filters);
    }

    type RankingRow = {
      account_id: string;
      campaign_id: string;
      campaign_name?: string;
      adset_id: string;
      ad_id: string;
      ad_name?: string;
      impressions?: string;
      spend?: string;
      quality_ranking?: string;
      engagement_rate_ranking?: string;
      conversion_rate_ranking?: string;
    };

    const rows = await fetchAllPages<RankingRow>(`${actId}/insights`, insightParams, token);

    for (const r of rows) {
      out.push({
        account_id: r.account_id,
        campaign_id: r.campaign_id,
        campaign_name: r.campaign_name ?? "",
        adset_id: r.adset_id,
        ad_id: r.ad_id,
        ad_name: r.ad_name ?? "",
        impressions: parseInt(r.impressions ?? "0", 10) || 0,
        spend: parseFloat(r.spend ?? "0") || 0,
        currency: credentials.currency,
        quality_ranking: normalizeRanking(r.quality_ranking),
        engagement_rate_ranking: normalizeRanking(r.engagement_rate_ranking),
        conversion_rate_ranking: normalizeRanking(r.conversion_rate_ranking),
      });
    }
  }

  logger.info("MetaAdsAdapter: auction-rankings fetch complete", { rows: out.length });
  return out;
}
