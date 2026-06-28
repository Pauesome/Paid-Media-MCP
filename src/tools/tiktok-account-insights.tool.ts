/**
 * tools/tiktok-account-insights.tool.ts
 *
 * MCP TOOL DEFINITIONS — TikTok account-level insights.
 *
 *   - get_tiktok_auction_rankings  → wraps /report/integrated/get/ ad-level
 *                                    with video_quality_score +
 *                                    engagement_rate_ranking +
 *                                    conversion_rate_ranking
 *   - get_tiktok_anomaly_signal    → client-side rolling-baseline Z-score
 *                                    anomaly detector (mirrors Meta exactly)
 *
 * No `get_tiktok_opportunity_score` — TikTok does not expose an
 * opportunity-score equivalent on the public Marketing API yet.
 */

import type { Tool, CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  TikTokAuctionRankingsInputSchema,
  TikTokAnomalySignalInputSchema,
} from "../schemas/tool-inputs.schema.js";
import {
  getTikTokAuctionRankings,
  getTikTokAnomalySignal,
} from "../services/tiktok-ads.service.js";
import { clientRegistry } from "../config/clients.js";
import { logger } from "../utils/logger.js";

// ── Auction-ranking benchmarks ───────────────────────────────────────────────

export const tikTokAuctionRankingsTool: Tool = {
  name: "get_tiktok_auction_rankings",
  description: [
    "Returns per-ad TikTok ranking signals: video_quality_score (0–10), engagement_rate_ranking, conversion_rate_ranking — each one of ABOVE_AVERAGE / AVERAGE / BELOW_AVERAGE / UNKNOWN.",
    "Computes below_average_count (0–2) and sorts the worst offenders to the top — 1+ below-average rankings is a creative-refresh trigger on TikTok (the platform burns creatives faster than Meta).",
    "Filters out ads under min_impressions (default 1000). When a tier doesn't expose video_quality_score the field is null and the row still surfaces ranking labels.",
  ].join(" "),
  inputSchema: {
    type: "object",
    properties: {
      client_id: { type: "string", description: "Client identifier." },
      date_range_start: { type: "string", description: "YYYY-MM-DD. Defaults to 30 days ago." },
      date_range_end: { type: "string", description: "YYYY-MM-DD. Defaults to today." },
      advertiser_ids: { type: "array", items: { type: "string" }, description: "Override the client's default advertiser ID." },
      campaign_ids: { type: "array", items: { type: "string" }, description: "Filter to specific campaign IDs." },
      ad_ids: { type: "array", items: { type: "string" }, description: "Filter to specific ad IDs." },
      min_impressions: { type: "number", description: "Drop ads below this impression threshold. Default 1000." },
    },
    required: [],
    additionalProperties: false,
  },
};

export async function handleTikTokAuctionRankingsTool(rawInput: unknown): Promise<CallToolResult> {
  const parseResult = TikTokAuctionRankingsInputSchema.safeParse(rawInput);
  if (!parseResult.success) {
    return { content: [{ type: "text", text: `Invalid input: ${parseResult.error.message}` }], isError: true };
  }
  try {
    const client = clientRegistry.resolve(parseResult.data.client_id);
    const result = await getTikTokAuctionRankings(parseResult.data, client);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error("get_tiktok_auction_rankings: handler error", { error: message });
    return { content: [{ type: "text", text: `Error fetching TikTok auction rankings: ${message}` }], isError: true };
  }
}

// ── Anomaly signal ───────────────────────────────────────────────────────────

export const tikTokAnomalySignalTool: Tool = {
  name: "get_tiktok_anomaly_signal",
  description: [
    "Detects daily anomalies in TikTok campaign performance using the same rolling-baseline Z-score model as get_meta_anomaly_signal.",
    "For each campaign × metric (CTR, CPM, CPC, CPA, spend, conversions), evaluates trailing days against a baseline of the prior baseline_days (default 14). Flags any day with |z| ≥ z_threshold (default 2.0).",
    "Severity: |z| ≥ 2× threshold = severe, ≥ 1.5× = moderate, otherwise mild. Sorted severity → most-recent → |z|.",
  ].join(" "),
  inputSchema: {
    type: "object",
    properties: {
      client_id: { type: "string", description: "Client identifier." },
      date_range_start: { type: "string", description: "YYYY-MM-DD. Defaults to baseline_days + 14 days ago." },
      date_range_end: { type: "string", description: "YYYY-MM-DD. Defaults to today." },
      advertiser_ids: { type: "array", items: { type: "string" }, description: "Override the client's default advertiser ID." },
      campaign_ids: { type: "array", items: { type: "string" }, description: "Filter to specific campaign IDs." },
      baseline_days: { type: "number", description: "Rolling baseline window in days. Default 14." },
      z_threshold: { type: "number", description: "Absolute Z-score threshold to flag a daily bucket. Default 2.0." },
      metrics: {
        type: "array",
        items: { type: "string", enum: ["ctr", "cpm", "cpc", "cpa", "spend", "conversions"] },
        description: "Subset of metrics to evaluate.",
      },
    },
    required: [],
    additionalProperties: false,
  },
};

export async function handleTikTokAnomalySignalTool(rawInput: unknown): Promise<CallToolResult> {
  const parseResult = TikTokAnomalySignalInputSchema.safeParse(rawInput);
  if (!parseResult.success) {
    return { content: [{ type: "text", text: `Invalid input: ${parseResult.error.message}` }], isError: true };
  }
  try {
    const client = clientRegistry.resolve(parseResult.data.client_id);
    const result = await getTikTokAnomalySignal(parseResult.data, client);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error("get_tiktok_anomaly_signal: handler error", { error: message });
    return { content: [{ type: "text", text: `Error computing TikTok anomaly signal: ${message}` }], isError: true };
  }
}
