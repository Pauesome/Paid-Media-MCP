/**
 * schemas/client.schema.ts
 *
 * Zod schema for a client (account) configuration file.
 * Each client is a JSON file in the clients/ directory — see clients/_example.json.
 *
 * Shared, app-level credentials (Google OAuth app + developer token, TikTok
 * app id/secret) live in env vars (see .env.example). Only account-specific
 * credentials (account IDs, refresh/access tokens) live here.
 */

import { z } from "zod";

export const ClientGoogleAdsSchema = z.object({
  customer_id: z.string().describe("Google Ads customer/account ID (digits only, no dashes)"),
  login_customer_id: z
    .string()
    .optional()
    .describe("MCC/manager account ID — only needed when accessing via an MCC"),
  refresh_token: z.string().describe("OAuth2 refresh token for this account's Google access"),
  currency: z.string().default("EUR").describe("ISO 4217 currency code for this account"),
});

export const ClientMetaAdsSchema = z.object({
  ad_account_id: z.string().describe("Meta ad account ID without the 'act_' prefix"),
  access_token: z
    .string()
    .describe("Meta Marketing API access token — a System User token is recommended for long-lived access"),
  conversion_action: z
    .string()
    .default("lead")
    .describe("Primary conversion action type to count (e.g. 'lead', 'purchase', 'complete_registration')"),
  currency: z.string().default("EUR").describe("ISO 4217 currency code"),
});

export const ClientTikTokAdsSchema = z.object({
  advertiser_id: z
    .string()
    .describe(
      "TikTok Ads advertiser ID (numeric). The Ads Manager URL shows it as `aadvid=XXXX`. " +
        "If the account runs multiple advertisers under a Business Center, pick the primary — " +
        "additional ones can be passed inline via tool inputs."
    ),
  access_token: z
    .string()
    .describe(
      "TikTok Marketing API long-lived access token. Issued by `npm run auth:tiktok` after the advertiser approves the OAuth consent screen."
    ),
  refresh_token: z
    .string()
    .optional()
    .describe(
      "TikTok refresh token (optional). Required only if you plan to auto-refresh the access token before its 1-year expiry."
    ),
  access_token_expires_at: z
    .number()
    .int()
    .optional()
    .describe("Unix timestamp (seconds) when access_token expires. Set automatically after each token refresh."),
  business_center_id: z
    .string()
    .optional()
    .describe(
      "TikTok Business Center ID — only set when the account runs multiple advertisers under a BC and you authorized at the BC level. Enables BC-wide tools."
    ),
  currency: z.string().default("EUR").describe("ISO 4217 currency code"),
});

export const ClientConfigSchema = z.object({
  id: z
    .string()
    .regex(/^[a-z0-9-]+$/, "Client ID must be lowercase alphanumeric and hyphens only"),
  name: z.string().describe("Human-readable account name shown in list_clients"),
  google_ads: ClientGoogleAdsSchema.optional(),
  meta_ads: ClientMetaAdsSchema.optional(),
  tiktok_ads: ClientTikTokAdsSchema.optional(),
});

export type ClientGoogleAdsConfig = z.infer<typeof ClientGoogleAdsSchema>;
export type ClientMetaAdsConfig = z.infer<typeof ClientMetaAdsSchema>;
export type ClientTikTokAdsConfig = z.infer<typeof ClientTikTokAdsSchema>;
export type ClientConfig = z.infer<typeof ClientConfigSchema>;
