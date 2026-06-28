/**
 * tools/meta-account-insights.tool.ts
 *
 * MCP TOOL DEFINITIONS — Meta account-level insights.
 *
 * Three tools that mirror Meta's official MCP `ads_insights_*` surface but
 * implemented against the Marketing API directly so they reuse the client's
 * existing System User token (no Meta MCP / OAuth flow required).
 *
 *   - get_meta_opportunity_score    → wraps /act_<id>/recommendations
 *   - get_meta_auction_rankings     → wraps /act_<id>/insights with the
 *                                     quality / engagement / conversion
 *                                     ranking fields at level=ad
 *   - get_meta_anomaly_signal       → client-side rolling-baseline Z-score
 *                                     anomaly detector (no new Graph endpoint)
 */

import type { Tool, CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  MetaOpportunityScoreInputSchema,
  MetaAuctionRankingsInputSchema,
  MetaAnomalySignalInputSchema,
} from "../schemas/tool-inputs.schema.js";
import {
  getMetaOpportunityScore,
  getMetaAuctionRankings,
  getMetaAnomalySignal,
} from "../services/meta-ads.service.js";
import { clientRegistry } from "../config/clients.js";
import { logger } from "../utils/logger.js";

// ── Opportunity score ────────────────────────────────────────────────────────

export const metaOpportunityScoreTool: Tool = {
  name: "get_meta_opportunity_score",
  description: [
    "Returns Meta's account-level Opportunity Score (0–100) plus the active recommendations queue (consolidation, Advantage+, audience expansion, creative variants, etc.).",
    "Wraps the /act_<id>/recommendations Marketing API edge — same data Meta's official MCP surfaces, but using the client's stored access token.",
    "Each recommendation is normalized: { recommendation_type, level, entity_id, title, description, estimated_lift, status }.",
    "Use to (a) score an account quickly, (b) feed concrete recommendations into a Meta audit, (c) prioritise the highest-lift fixes.",
  ].join(" "),
  inputSchema: {
    type: "object",
    properties: {
      client_id: {
        type: "string",
        description: "Client identifier. Use list_clients to see available IDs.",
      },
      ad_account_ids: {
        type: "array",
        items: { type: "string" },
        description: "Override the client's default Meta ad account IDs.",
      },
    },
    required: [],
    additionalProperties: false,
  },
};

export async function handleMetaOpportunityScoreTool(rawInput: unknown): Promise<CallToolResult> {
  const parseResult = MetaOpportunityScoreInputSchema.safeParse(rawInput);
  if (!parseResult.success) {
    return {
      content: [{ type: "text", text: `Invalid input: ${parseResult.error.message}` }],
      isError: true,
    };
  }
  try {
    const client = clientRegistry.resolve(parseResult.data.client_id);
    const result = await getMetaOpportunityScore(parseResult.data, client);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error("get_meta_opportunity_score: handler error", { error: message });
    return {
      content: [{ type: "text", text: `Error fetching Meta opportunity score: ${message}` }],
      isError: true,
    };
  }
}

// ── Auction-ranking benchmarks ───────────────────────────────────────────────

export const metaAuctionRankingsTool: Tool = {
  name: "get_meta_auction_rankings",
  description: [
    "Returns Meta's three auction-ranking labels per ad: quality_ranking, engagement_rate_ranking, conversion_rate_ranking — each one of ABOVE_AVERAGE, AVERAGE, BELOW_AVERAGE_35/20/10, or UNKNOWN.",
    "Computes below_average_count (0–3) and sorts the worst offenders to the top — 2+ below-average rankings is a creative-refresh trigger.",
    "Filters out ads under min_impressions (default 1000) since Meta only assigns labels above that volume.",
    "Same data Meta's MCP `ads_insights_auction_ranking_benchmarks` exposes; runs against /act_<id>/insights at level=ad.",
  ].join(" "),
  inputSchema: {
    type: "object",
    properties: {
      client_id: { type: "string", description: "Client identifier." },
      date_range_start: { type: "string", description: "YYYY-MM-DD. Defaults to 30 days ago." },
      date_range_end: { type: "string", description: "YYYY-MM-DD. Defaults to today." },
      ad_account_ids: {
        type: "array",
        items: { type: "string" },
        description: "Override the client's default Meta ad account IDs.",
      },
      campaign_ids: {
        type: "array",
        items: { type: "string" },
        description: "Filter to specific campaign IDs.",
      },
      ad_ids: {
        type: "array",
        items: { type: "string" },
        description: "Filter to specific ad IDs.",
      },
      min_impressions: {
        type: "number",
        description:
          "Drop ads below this impression threshold. Default 1000 — Meta does not assign labels under ~1000 impressions/week.",
      },
    },
    required: [],
    additionalProperties: false,
  },
};

export async function handleMetaAuctionRankingsTool(rawInput: unknown): Promise<CallToolResult> {
  const parseResult = MetaAuctionRankingsInputSchema.safeParse(rawInput);
  if (!parseResult.success) {
    return {
      content: [{ type: "text", text: `Invalid input: ${parseResult.error.message}` }],
      isError: true,
    };
  }
  try {
    const client = clientRegistry.resolve(parseResult.data.client_id);
    const result = await getMetaAuctionRankings(parseResult.data, client);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error("get_meta_auction_rankings: handler error", { error: message });
    return {
      content: [{ type: "text", text: `Error fetching Meta auction rankings: ${message}` }],
      isError: true,
    };
  }
}

// ── Anomaly signal (client-side) ─────────────────────────────────────────────

export const metaAnomalySignalTool: Tool = {
  name: "get_meta_anomaly_signal",
  description: [
    "Detects daily anomalies in Meta campaign performance using a rolling-baseline Z-score model — equivalent in intent to Meta's MCP `ads_insights_anomaly_signal` but computed locally from /insights daily data (no new endpoint).",
    "For each campaign × metric (CTR, CPM, CPC, CPA, spend, conversions), evaluates the trailing days against a baseline of the prior baseline_days (default 14). Flags any day with |z| ≥ z_threshold (default 2.0).",
    "Severity: |z| ≥ 2× threshold = severe, ≥ 1.5× = moderate, otherwise mild. Direction: spike vs drop. Sorted severity → most-recent → |z|.",
    "Use to triage 'something changed yesterday' before doing a full audit.",
  ].join(" "),
  inputSchema: {
    type: "object",
    properties: {
      client_id: { type: "string", description: "Client identifier." },
      date_range_start: { type: "string", description: "YYYY-MM-DD. Defaults to baseline_days + 14 days ago." },
      date_range_end: { type: "string", description: "YYYY-MM-DD. Defaults to today." },
      ad_account_ids: {
        type: "array",
        items: { type: "string" },
        description: "Override the client's default Meta ad account IDs.",
      },
      campaign_ids: {
        type: "array",
        items: { type: "string" },
        description: "Filter to specific campaign IDs.",
      },
      baseline_days: {
        type: "number",
        description: "Rolling baseline window in days. Default 14. Min 7, max 60.",
      },
      z_threshold: {
        type: "number",
        description: "Absolute Z-score threshold to flag a daily bucket. Default 2.0. Min 1, max 5.",
      },
      metrics: {
        type: "array",
        items: { type: "string", enum: ["ctr", "cpm", "cpc", "cpa", "spend", "conversions"] },
        description: "Subset of metrics to evaluate. Defaults to all six when omitted.",
      },
    },
    required: [],
    additionalProperties: false,
  },
};

export async function handleMetaAnomalySignalTool(rawInput: unknown): Promise<CallToolResult> {
  const parseResult = MetaAnomalySignalInputSchema.safeParse(rawInput);
  if (!parseResult.success) {
    return {
      content: [{ type: "text", text: `Invalid input: ${parseResult.error.message}` }],
      isError: true,
    };
  }
  try {
    const client = clientRegistry.resolve(parseResult.data.client_id);
    const result = await getMetaAnomalySignal(parseResult.data, client);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error("get_meta_anomaly_signal: handler error", { error: message });
    return {
      content: [{ type: "text", text: `Error computing Meta anomaly signal: ${message}` }],
      isError: true,
    };
  }
}
