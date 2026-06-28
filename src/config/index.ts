/**
 * config/index.ts
 *
 * Single source of truth for SHARED (app-level) runtime configuration.
 * Everything reads from here — no raw process.env access elsewhere.
 *
 * IMPORTANT: Only APP-LEVEL (shared) credentials live here.
 * ACCOUNT-SPECIFIC credentials (refresh tokens, account IDs, access tokens)
 * live in clients/<client-id>.json and are loaded by config/clients.ts.
 *
 * Shared credentials that belong here:
 *   - GOOGLE_ADS_DEVELOPER_TOKEN  (your Google Ads API developer token)
 *   - GOOGLE_ADS_CLIENT_ID        (your Google Cloud OAuth app)
 *   - GOOGLE_ADS_CLIENT_SECRET    (your Google Cloud OAuth app)
 *   - TIKTOK_APP_ID / TIKTOK_APP_SECRET (your TikTok Marketing API app)
 */

import "dotenv/config";

// ── Helpers ──────────────────────────────────────────────────────────────────

function env(key: string): string | undefined {
  return process.env[key];
}

function intEnv(key: string, fallback: number): number {
  const value = env(key);
  if (!value) return fallback;
  const parsed = parseInt(value, 10);
  return isNaN(parsed) ? fallback : parsed;
}

// ── Types ─────────────────────────────────────────────────────────────────────

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface GoogleAdsSharedConfig {
  /** Your Google Cloud OAuth2 app client ID */
  clientId: string | undefined;
  /** Your Google Cloud OAuth2 app client secret */
  clientSecret: string | undefined;
  /** Your Google Ads API developer token */
  developerToken: string | undefined;
  /** API call timeout in milliseconds */
  timeoutMs: number;
}

export interface TikTokSharedConfig {
  /** TikTok Marketing API app_id — app-level OAuth app */
  appId: string | undefined;
  /** TikTok Marketing API app_secret — app-level OAuth app */
  appSecret: string | undefined;
}

export interface DefaultDates {
  from: string | undefined;
  to: string | undefined;
}

export interface AppConfig {
  logLevel: LogLevel;
  defaultDates: DefaultDates;
  googleAds: GoogleAdsSharedConfig;
  tiktok: TikTokSharedConfig;
}

// ── Config loader ─────────────────────────────────────────────────────────────

function loadConfig(): AppConfig {
  const logLevel = (env("LOG_LEVEL") ?? "info") as LogLevel;

  const googleAds: GoogleAdsSharedConfig = {
    clientId: env("GOOGLE_ADS_CLIENT_ID"),
    clientSecret: env("GOOGLE_ADS_CLIENT_SECRET"),
    developerToken: env("GOOGLE_ADS_DEVELOPER_TOKEN"),
    timeoutMs: intEnv("GOOGLE_ADS_TIMEOUT", 10_000),
  };

  const defaultDates: DefaultDates = {
    from: env("DEFAULT_DATE_FROM"),
    to: env("DEFAULT_DATE_TO"),
  };

  const tiktok: TikTokSharedConfig = {
    appId: env("TIKTOK_APP_ID"),
    appSecret: env("TIKTOK_APP_SECRET"),
  };

  return { logLevel, defaultDates, googleAds, tiktok };
}

export const config = loadConfig();
