/**
 * adapters/tiktok-ads.adapter.ts
 *
 * ADAPTER LAYER — TikTok Marketing API (business-api.tiktok.com)
 *
 * Mirrors src/adapters/meta-ads.adapter.ts in shape so the service layer can
 * normalize TikTok rows the same way Meta rows are normalized.
 *
 * API root: https://business-api.tiktok.com/open_api/v1.3
 * Auth header: Access-Token: <token>     (NOT a query param)
 * Token issuance: scripts/get-tiktok-token.ts
 *
 * Endpoints used:
 *   - /report/integrated/get/      campaign / hourly / ad reporting
 *   - /campaign/get/               campaign metadata (status / objective)
 *   - /ad/get/                     ad metadata + creative IDs + identity
 */

import { logger } from "../utils/logger.js";
import { defaultDateRange } from "../utils/date.js";
import type {
  TikTokCampaignPerformanceInput,
  TikTokHourlyPerformanceInput,
  TikTokAdPerformanceInput,
  TikTokCreativeMetadataInput,
  TikTokAuctionRankingsInput,
} from "../schemas/tool-inputs.schema.js";
import type { ClientTikTokAdsConfig } from "../schemas/client.schema.js";

const API_BASE = "https://business-api.tiktok.com/open_api/v1.3";

// ── Raw shapes ────────────────────────────────────────────────────────────────

export interface TikTokRawCampaign {
  advertiser_id: string;
  advertiser_name: string;
  campaign_id: string;
  campaign_name: string;
  status: "ACTIVE" | "PAUSED" | "DELETED" | "ENDED";
  objective_type: string;
  date: string;
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
  conversion_value: number;
  currency: string;
}

export interface TikTokRawHourlyRow {
  advertiser_id: string;
  advertiser_name: string;
  campaign_id: string;
  campaign_name: string;
  date: string;
  hour: number;
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
  conversion_value: number;
  currency: string;
}

export interface TikTokRawAd {
  advertiser_id: string;
  advertiser_name: string;
  campaign_id: string;
  campaign_name: string;
  adgroup_id: string;
  adgroup_name: string;
  ad_id: string;
  ad_name: string;
  date: string;
  status: "ACTIVE" | "PAUSED" | "DELETED" | "ENDED";
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
  conversion_value: number;
  currency: string;
  video_play_actions: number | undefined;
  video_watched_2s: number | undefined;
  video_watched_6s: number | undefined;
  average_video_play_per_user: number | undefined;
}

export interface TikTokRawCreative {
  ad_id: string;
  ad_name: string;
  adgroup_id: string;
  campaign_id: string;
  ad_format: string;
  ad_text: string | undefined;
  call_to_action: string | undefined;
  landing_page_url: string | undefined;
  video_id: string | undefined;
  image_ids: string[] | undefined;
  identity_type: string;
  identity_id: string | undefined;
  identity_display_name: string | undefined;
}

export interface TikTokRawAuctionRanking {
  advertiser_id: string;
  campaign_id: string;
  campaign_name: string;
  adgroup_id: string;
  ad_id: string;
  ad_name: string;
  impressions: number;
  spend: number;
  currency: string;
  video_quality_score: number | null;
  engagement_rate_ranking: string;
  conversion_rate_ranking: string;
}

// ── HTTP helpers ──────────────────────────────────────────────────────────────

interface TikTokEnvelope<T> {
  code: number;
  message: string;
  request_id: string;
  data: T;
}

async function ttGet<T>(
  path: string,
  params: Record<string, string>,
  token: string
): Promise<T> {
  const url = new URL(`${API_BASE}${path}`);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  const res = await fetch(url.toString(), {
    headers: { "Access-Token": token, "Content-Type": "application/json" },
  });
  const json = (await res.json()) as TikTokEnvelope<T>;
  if (json.code !== 0) {
    throw new Error(`TikTok API error ${json.code}: ${json.message}`);
  }
  return json.data;
}

interface TikTokListResponse<T> {
  list: T[];
  page_info?: { page: number; page_size: number; total_number: number; total_page: number };
}

async function ttGetPaged<T>(
  path: string,
  params: Record<string, string>,
  token: string
): Promise<T[]> {
  const out: T[] = [];
  let page = 1;
  const pageSize = parseInt(params["page_size"] ?? "200", 10);

  while (true) {
    const data = await ttGet<TikTokListResponse<T>>(
      path,
      { ...params, page: String(page), page_size: String(pageSize) },
      token
    );
    out.push(...data.list);
    const totalPages = data.page_info?.total_page ?? 1;
    if (page >= totalPages) break;
    page += 1;
    if (page > 50) {
      logger.warn("TikTokAdsAdapter: pagination cap hit", { path });
      break;
    }
  }
  return out;
}

// ── Status normalization ──────────────────────────────────────────────────────
//
// TikTok uses many granular status enums (DISABLED, AUDIT_DENY, etc.). Map all
// of them to the four buckets the rest of the system expects.

/**
 * Split a date range into windows of at most `maxDays` (inclusive). TikTok's
 * /report/integrated/get/ caps stat_time_day at 30 days per call.
 */
function chunkDateRange(start: string, end: string, maxDays: number): Array<{ start: string; end: string }> {
  const out: Array<{ start: string; end: string }> = [];
  const startMs = new Date(`${start}T00:00:00Z`).getTime();
  const endMs = new Date(`${end}T00:00:00Z`).getTime();
  const dayMs = 86_400_000;
  for (let cursor = startMs; cursor <= endMs; cursor += maxDays * dayMs) {
    const winEndMs = Math.min(cursor + (maxDays - 1) * dayMs, endMs);
    out.push({
      start: new Date(cursor).toISOString().substring(0, 10),
      end: new Date(winEndMs).toISOString().substring(0, 10),
    });
  }
  return out;
}

function normalizeTikTokStatus(raw: string): "ACTIVE" | "PAUSED" | "DELETED" | "ENDED" {
  const upper = raw.toUpperCase();
  if (upper === "ENABLE" || upper === "ACTIVE" || upper === "DELIVERY_OK") return "ACTIVE";
  if (upper === "DISABLE" || upper === "PAUSED" || upper === "MANUAL_PAUSED") return "PAUSED";
  if (upper === "DELETED") return "DELETED";
  return "ENDED";
}

// ── Campaign performance ──────────────────────────────────────────────────────

export async function fetchTikTokCampaigns(
  params: TikTokCampaignPerformanceInput,
  credentials: ClientTikTokAdsConfig
): Promise<TikTokRawCampaign[]> {
  return fetchCampaignsLive(params, credentials);
}

async function fetchCampaignsLive(
  params: TikTokCampaignPerformanceInput,
  credentials: ClientTikTokAdsConfig
): Promise<TikTokRawCampaign[]> {
  const token = credentials.access_token;
  const start = params.date_range_start ?? defaultDateRange(30).start;
  const end = params.date_range_end ?? defaultDateRange(30).end;

  const advertiserIds =
    params.advertiser_ids && params.advertiser_ids.length > 0
      ? params.advertiser_ids
      : [credentials.advertiser_id];

  const out: TikTokRawCampaign[] = [];

  for (const advertiserId of advertiserIds) {
    const campaignMeta = await ttGetPaged<{
      campaign_id: string;
      campaign_name: string;
      operation_status: string;
      objective_type: string;
    }>(
      "/campaign/get/",
      {
        advertiser_id: advertiserId,
        fields: JSON.stringify(["campaign_id", "campaign_name", "operation_status", "objective_type"]),
      },
      token
    );

    const metaById = new Map(campaignMeta.map((c) => [c.campaign_id, c]));

    type ReportRow = {
      dimensions: { campaign_id?: string; stat_time_day?: string; advertiser_id?: string };
      metrics: {
        campaign_name?: string;
        advertiser_name?: string;
        impressions?: string;
        clicks?: string;
        spend?: string;
        conversion?: string;
        total_complete_payment_rate?: string;
        total_conversion_value?: string;
        currency?: string;
      };
    };

    const rows: ReportRow[] = [];
    for (const win of chunkDateRange(start, end, 30)) {
      const reportParams: Record<string, string> = {
        advertiser_id: advertiserId,
        report_type: "BASIC",
        data_level: "AUCTION_CAMPAIGN",
        dimensions: JSON.stringify(["campaign_id", "stat_time_day"]),
        metrics: JSON.stringify([
          "campaign_name",
          "advertiser_name",
          "impressions",
          "clicks",
          "spend",
          "conversion",
          "currency",
        ]),
        start_date: win.start,
        end_date: win.end,
      };
      if (params.campaign_ids && params.campaign_ids.length > 0) {
        reportParams["filtering"] = JSON.stringify([
          { field_name: "campaign_ids", filter_type: "IN", filter_value: JSON.stringify(params.campaign_ids) },
        ]);
      }
      const winRows = await ttGetPaged<ReportRow>("/report/integrated/get/", reportParams, token);
      rows.push(...winRows);
    }

    for (const r of rows) {
      const cid = r.dimensions.campaign_id ?? "";
      const meta = metaById.get(cid);
      const status = normalizeTikTokStatus(meta?.operation_status ?? "ENABLE");

      if (params.statuses && params.statuses.length > 0) {
        const map: Record<string, "ACTIVE" | "PAUSED" | "DELETED" | "ENDED"> = {
          ACTIVE: "ACTIVE",
          PAUSED: "PAUSED",
          ENDED: "ENDED",
        };
        const wantedStatuses = params.statuses.map((s) => map[s] ?? s);
        if (!wantedStatuses.includes(status)) continue;
      }

      out.push({
        advertiser_id: r.dimensions.advertiser_id ?? advertiserId,
        advertiser_name: r.metrics.advertiser_name ?? "",
        campaign_id: cid,
        campaign_name: r.metrics.campaign_name ?? meta?.campaign_name ?? "",
        status,
        objective_type: meta?.objective_type ?? "",
        date: r.dimensions.stat_time_day ?? "",
        impressions: parseInt(r.metrics.impressions ?? "0", 10) || 0,
        clicks: parseInt(r.metrics.clicks ?? "0", 10) || 0,
        spend: parseFloat(r.metrics.spend ?? "0") || 0,
        conversions: parseFloat(r.metrics.conversion ?? "0") || 0,
        conversion_value: parseFloat(r.metrics.total_conversion_value ?? "0") || 0,
        currency: r.metrics.currency ?? credentials.currency,
      });
    }
  }

  logger.info("TikTokAdsAdapter: campaign fetch complete", { rows: out.length });
  return out;
}

// ── Hourly performance (dayparting) ──────────────────────────────────────────

export async function fetchTikTokHourly(
  params: TikTokHourlyPerformanceInput,
  credentials: ClientTikTokAdsConfig
): Promise<TikTokRawHourlyRow[]> {
  return fetchHourlyLive(params, credentials);
}

async function fetchHourlyLive(
  params: TikTokHourlyPerformanceInput,
  credentials: ClientTikTokAdsConfig
): Promise<TikTokRawHourlyRow[]> {
  const token = credentials.access_token;
  const start = params.date_range_start ?? defaultDateRange(30).start;
  const end = params.date_range_end ?? defaultDateRange(30).end;

  const advertiserIds =
    params.advertiser_ids && params.advertiser_ids.length > 0
      ? params.advertiser_ids
      : [credentials.advertiser_id];

  const out: TikTokRawHourlyRow[] = [];

  for (const advertiserId of advertiserIds) {
    type Row = {
      dimensions: { campaign_id?: string; stat_time_hour?: string };
      metrics: {
        campaign_name?: string;
        advertiser_name?: string;
        impressions?: string;
        clicks?: string;
        spend?: string;
        conversion?: string;
        total_conversion_value?: string;
        currency?: string;
      };
    };

    const reportParams: Record<string, string> = {
      advertiser_id: advertiserId,
      report_type: "BASIC",
      data_level: "AUCTION_CAMPAIGN",
      dimensions: JSON.stringify(["campaign_id", "stat_time_hour"]),
      metrics: JSON.stringify([
        "campaign_name",
        "advertiser_name",
        "impressions",
        "clicks",
        "spend",
        "conversion",
        "currency",
      ]),
      start_date: start,
      end_date: end,
    };
    if (params.campaign_ids && params.campaign_ids.length > 0) {
      reportParams["filtering"] = JSON.stringify([
        { field_name: "campaign_ids", filter_type: "IN", filter_value: JSON.stringify(params.campaign_ids) },
      ]);
    }

    const rows = await ttGetPaged<Row>("/report/integrated/get/", reportParams, token);

    for (const r of rows) {
      const stat = r.dimensions.stat_time_hour ?? "";
      // TikTok returns "YYYY-MM-DD HH:00:00" — split into date + hour
      const [datePart, timePart] = stat.split(" ");
      const hour = timePart ? parseInt(timePart.slice(0, 2), 10) : 0;

      out.push({
        advertiser_id: advertiserId,
        advertiser_name: r.metrics.advertiser_name ?? "",
        campaign_id: r.dimensions.campaign_id ?? "",
        campaign_name: r.metrics.campaign_name ?? "",
        date: datePart ?? "",
        hour,
        impressions: parseInt(r.metrics.impressions ?? "0", 10) || 0,
        clicks: parseInt(r.metrics.clicks ?? "0", 10) || 0,
        spend: parseFloat(r.metrics.spend ?? "0") || 0,
        conversions: parseFloat(r.metrics.conversion ?? "0") || 0,
        conversion_value: parseFloat(r.metrics.total_conversion_value ?? "0") || 0,
        currency: r.metrics.currency ?? credentials.currency,
      });
    }
  }

  logger.info("TikTokAdsAdapter: hourly fetch complete", { rows: out.length });
  return out;
}

// ── Ad-level performance ─────────────────────────────────────────────────────

export async function fetchTikTokAds(
  params: TikTokAdPerformanceInput,
  credentials: ClientTikTokAdsConfig
): Promise<TikTokRawAd[]> {
  return fetchAdsLive(params, credentials);
}

async function fetchAdsLive(
  params: TikTokAdPerformanceInput,
  credentials: ClientTikTokAdsConfig
): Promise<TikTokRawAd[]> {
  const token = credentials.access_token;
  const start = params.date_range_start ?? defaultDateRange(30).start;
  const end = params.date_range_end ?? defaultDateRange(30).end;

  const advertiserIds =
    params.advertiser_ids && params.advertiser_ids.length > 0
      ? params.advertiser_ids
      : [credentials.advertiser_id];

  const out: TikTokRawAd[] = [];

  for (const advertiserId of advertiserIds) {
    type Row = {
      dimensions: { ad_id?: string; stat_time_day?: string };
      metrics: {
        ad_name?: string;
        adgroup_id?: string;
        adgroup_name?: string;
        campaign_id?: string;
        campaign_name?: string;
        advertiser_name?: string;
        impressions?: string;
        clicks?: string;
        spend?: string;
        conversion?: string;
        total_conversion_value?: string;
        currency?: string;
        video_play_actions?: string;
        video_watched_2s?: string;
        video_watched_6s?: string;
        average_video_play_per_user?: string;
      };
    };

    const filters: Array<Record<string, unknown>> = [];
    if (params.campaign_ids && params.campaign_ids.length > 0) {
      filters.push({ field_name: "campaign_ids", filter_type: "IN", filter_value: JSON.stringify(params.campaign_ids) });
    }
    if (params.adgroup_ids && params.adgroup_ids.length > 0) {
      filters.push({ field_name: "adgroup_ids", filter_type: "IN", filter_value: JSON.stringify(params.adgroup_ids) });
    }
    if (params.ad_ids && params.ad_ids.length > 0) {
      filters.push({ field_name: "ad_ids", filter_type: "IN", filter_value: JSON.stringify(params.ad_ids) });
    }

    const reportParams: Record<string, string> = {
      advertiser_id: advertiserId,
      report_type: "BASIC",
      data_level: "AUCTION_AD",
      dimensions: JSON.stringify(["ad_id", "stat_time_day"]),
      metrics: JSON.stringify([
        "ad_name",
        "adgroup_id",
        "adgroup_name",
        "campaign_id",
        "campaign_name",
        "advertiser_name",
        "impressions",
        "clicks",
        "spend",
        "conversion",
        "currency",
        "video_play_actions",
        "video_watched_2s",
        "video_watched_6s",
        "average_video_play_per_user",
      ]),
      start_date: start,
      end_date: end,
    };
    if (filters.length > 0) {
      reportParams["filtering"] = JSON.stringify(filters);
    }

    const rows = await ttGetPaged<Row>("/report/integrated/get/", reportParams, token);
    const adIds = Array.from(new Set(rows.map((r) => r.dimensions.ad_id ?? "").filter(Boolean)));

    // Fetch per-ad status in a separate call (report endpoint omits status)
    const statusByAd = new Map<string, "ACTIVE" | "PAUSED" | "DELETED" | "ENDED">();
    if (adIds.length > 0) {
      const adMeta = await ttGetPaged<{ ad_id: string; operation_status: string }>(
        "/ad/get/",
        {
          advertiser_id: advertiserId,
          fields: JSON.stringify(["ad_id", "operation_status"]),
          filtering: JSON.stringify({ ad_ids: adIds }),
        },
        token
      );
      for (const m of adMeta) {
        statusByAd.set(m.ad_id, normalizeTikTokStatus(m.operation_status));
      }
    }

    for (const r of rows) {
      const adId = r.dimensions.ad_id ?? "";
      const status = statusByAd.get(adId) ?? "ACTIVE";

      if (params.statuses && params.statuses.length > 0) {
        const want = new Set(params.statuses as string[]);
        if (!want.has(status)) continue;
      }

      out.push({
        advertiser_id: advertiserId,
        advertiser_name: r.metrics.advertiser_name ?? "",
        campaign_id: r.metrics.campaign_id ?? "",
        campaign_name: r.metrics.campaign_name ?? "",
        adgroup_id: r.metrics.adgroup_id ?? "",
        adgroup_name: r.metrics.adgroup_name ?? "",
        ad_id: adId,
        ad_name: r.metrics.ad_name ?? "",
        date: r.dimensions.stat_time_day ?? "",
        status,
        impressions: parseInt(r.metrics.impressions ?? "0", 10) || 0,
        clicks: parseInt(r.metrics.clicks ?? "0", 10) || 0,
        spend: parseFloat(r.metrics.spend ?? "0") || 0,
        conversions: parseFloat(r.metrics.conversion ?? "0") || 0,
        conversion_value: parseFloat(r.metrics.total_conversion_value ?? "0") || 0,
        currency: r.metrics.currency ?? credentials.currency,
        video_play_actions: r.metrics.video_play_actions
          ? parseFloat(r.metrics.video_play_actions) || 0
          : undefined,
        video_watched_2s: r.metrics.video_watched_2s
          ? parseFloat(r.metrics.video_watched_2s) || 0
          : undefined,
        video_watched_6s: r.metrics.video_watched_6s
          ? parseFloat(r.metrics.video_watched_6s) || 0
          : undefined,
        average_video_play_per_user: r.metrics.average_video_play_per_user
          ? parseFloat(r.metrics.average_video_play_per_user) || 0
          : undefined,
      });
    }
  }

  const limited = typeof params.limit === "number" ? out.slice(0, params.limit) : out;
  logger.info("TikTokAdsAdapter: ad-level fetch complete", { rows: limited.length });
  return limited;
}

// ── Creative metadata ────────────────────────────────────────────────────────

export async function fetchTikTokCreatives(
  params: TikTokCreativeMetadataInput,
  credentials: ClientTikTokAdsConfig
): Promise<TikTokRawCreative[]> {
  return fetchCreativesLive(params, credentials);
}

async function fetchCreativesLive(
  params: TikTokCreativeMetadataInput,
  credentials: ClientTikTokAdsConfig
): Promise<TikTokRawCreative[]> {
  const token = credentials.access_token;
  const advertiserIds =
    params.advertiser_ids && params.advertiser_ids.length > 0
      ? params.advertiser_ids
      : [credentials.advertiser_id];

  const out: TikTokRawCreative[] = [];

  for (const advertiserId of advertiserIds) {
    type Ad = {
      ad_id: string;
      ad_name: string;
      adgroup_id: string;
      campaign_id: string;
      ad_format: string;
      ad_text: string | undefined;
      call_to_action: string | undefined;
      landing_page_url: string | undefined;
      video_id: string | undefined;
      image_ids: string[] | undefined;
      identity_type: string | undefined;
      identity_id: string | undefined;
    };

    const fetchParams: Record<string, string> = {
      advertiser_id: advertiserId,
      fields: JSON.stringify([
        "ad_id",
        "ad_name",
        "adgroup_id",
        "campaign_id",
        "ad_format",
        "ad_text",
        "call_to_action",
        "landing_page_url",
        "video_id",
        "image_ids",
        "identity_type",
        "identity_id",
      ]),
    };

    const filtering: Record<string, unknown> = {};
    if (params.campaign_ids && params.campaign_ids.length > 0) filtering["campaign_ids"] = params.campaign_ids;
    if (params.adgroup_ids && params.adgroup_ids.length > 0) filtering["adgroup_ids"] = params.adgroup_ids;
    if (params.ad_ids && params.ad_ids.length > 0) filtering["ad_ids"] = params.ad_ids;
    if (Object.keys(filtering).length > 0) {
      fetchParams["filtering"] = JSON.stringify(filtering);
    }

    const ads = await ttGetPaged<Ad>("/ad/get/", fetchParams, token);

    // Resolve identity → display_name. TT_USER and BC_AUTH_TT identities expose
    // a display_name on the /identity/get/ edge. We batch unique identity_ids.
    const identityIds = Array.from(
      new Set(
        ads
          .filter((a) => a.identity_id && (a.identity_type === "TT_USER" || a.identity_type === "BC_AUTH_TT"))
          .map((a) => a.identity_id as string)
      )
    );
    const identityName = new Map<string, string>();
    for (const id of identityIds) {
      try {
        const info = await ttGet<{ display_name?: string; identity_id?: string }>(
          "/identity/get/",
          { advertiser_id: advertiserId, identity_id: id },
          token
        );
        if (info.display_name) identityName.set(id, info.display_name);
      } catch (err) {
        logger.warn("TikTokAdsAdapter: identity lookup failed", { id, error: (err as Error).message });
      }
    }

    for (const a of ads.slice(0, params.limit ?? 50)) {
      out.push({
        ad_id: a.ad_id,
        ad_name: a.ad_name,
        adgroup_id: a.adgroup_id,
        campaign_id: a.campaign_id,
        ad_format: a.ad_format ?? "UNKNOWN",
        ad_text: a.ad_text,
        call_to_action: a.call_to_action,
        landing_page_url: a.landing_page_url,
        video_id: a.video_id,
        image_ids: a.image_ids,
        identity_type: a.identity_type ?? "UNKNOWN",
        identity_id: a.identity_id,
        identity_display_name: a.identity_id ? identityName.get(a.identity_id) : undefined,
      });
    }
  }

  return out;
}

// ── Auction Rankings (TikTok video-quality + ranking labels) ─────────────────

export async function fetchTikTokAuctionRankings(
  params: TikTokAuctionRankingsInput,
  credentials: ClientTikTokAdsConfig
): Promise<TikTokRawAuctionRanking[]> {
  return fetchRankingsLive(params, credentials);
}

function normalizeRankingLabel(raw: string | undefined | null): string {
  if (!raw) return "UNKNOWN";
  const upper = raw.toUpperCase();
  if (upper === "ABOVE_AVERAGE" || upper === "AVERAGE" || upper === "BELOW_AVERAGE") return upper;
  return "UNKNOWN";
}

async function fetchRankingsLive(
  params: TikTokAuctionRankingsInput,
  credentials: ClientTikTokAdsConfig
): Promise<TikTokRawAuctionRanking[]> {
  const token = credentials.access_token;
  const start = params.date_range_start ?? defaultDateRange(30).start;
  const end = params.date_range_end ?? defaultDateRange(30).end;

  const advertiserIds =
    params.advertiser_ids && params.advertiser_ids.length > 0
      ? params.advertiser_ids
      : [credentials.advertiser_id];

  const out: TikTokRawAuctionRanking[] = [];

  for (const advertiserId of advertiserIds) {
    type Row = {
      dimensions: { ad_id?: string };
      metrics: {
        campaign_id?: string;
        campaign_name?: string;
        adgroup_id?: string;
        ad_name?: string;
        impressions?: string;
        spend?: string;
        currency?: string;
        video_quality_score?: string;
        engagement_rate_ranking?: string;
        conversion_rate_ranking?: string;
      };
    };

    const filters: Array<Record<string, unknown>> = [];
    if (params.campaign_ids && params.campaign_ids.length > 0) {
      filters.push({ field_name: "campaign_ids", filter_type: "IN", filter_value: JSON.stringify(params.campaign_ids) });
    }
    if (params.ad_ids && params.ad_ids.length > 0) {
      filters.push({ field_name: "ad_ids", filter_type: "IN", filter_value: JSON.stringify(params.ad_ids) });
    }

    const reportParams: Record<string, string> = {
      advertiser_id: advertiserId,
      report_type: "BASIC",
      data_level: "AUCTION_AD",
      dimensions: JSON.stringify(["ad_id"]),
      metrics: JSON.stringify([
        "campaign_id",
        "campaign_name",
        "adgroup_id",
        "ad_name",
        "impressions",
        "spend",
        "currency",
        "video_quality_score",
        "engagement_rate_ranking",
        "conversion_rate_ranking",
      ]),
      start_date: start,
      end_date: end,
    };
    if (filters.length > 0) reportParams["filtering"] = JSON.stringify(filters);

    let rows: Row[] = [];
    try {
      rows = await ttGetPaged<Row>("/report/integrated/get/", reportParams, token);
    } catch (err) {
      logger.warn("TikTokAdsAdapter: auction-ranking fields unavailable, falling back", {
        error: (err as Error).message,
      });
      // Some advertiser tiers don't expose video_quality_score yet — fall back to
      // an empty ranking response rather than failing the whole call.
      return [];
    }

    for (const r of rows) {
      const score = r.metrics.video_quality_score
        ? parseFloat(r.metrics.video_quality_score)
        : null;
      out.push({
        advertiser_id: advertiserId,
        campaign_id: r.metrics.campaign_id ?? "",
        campaign_name: r.metrics.campaign_name ?? "",
        adgroup_id: r.metrics.adgroup_id ?? "",
        ad_id: r.dimensions.ad_id ?? "",
        ad_name: r.metrics.ad_name ?? "",
        impressions: parseInt(r.metrics.impressions ?? "0", 10) || 0,
        spend: parseFloat(r.metrics.spend ?? "0") || 0,
        currency: r.metrics.currency ?? credentials.currency,
        video_quality_score: typeof score === "number" && !isNaN(score) ? score : null,
        engagement_rate_ranking: normalizeRankingLabel(r.metrics.engagement_rate_ranking),
        conversion_rate_ranking: normalizeRankingLabel(r.metrics.conversion_rate_ranking),
      });
    }
  }

  return out;
}
