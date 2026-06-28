/**
 * scripts/get-tiktok-token.ts
 *
 * One-time helper to obtain a TikTok Marketing API access + refresh token for
 * a single advertiser (or a Business Center).
 *
 * Prerequisites:
 *   1. Create a TikTok Marketing API app at https://business-api.tiktok.com/portal
 *   2. Add http://localhost:3000/oauth2callback as an Advertiser Redirect URL
 *   3. Apply for these scopes:
 *        - Ad Account Management
 *        - Reporting
 *        - Creative Management
 *        - Audience Management
 *        - Pixel / Events Management
 *        - Business Center (only if you authorize at the BC level)
 *   4. Set TIKTOK_APP_ID and TIKTOK_APP_SECRET in .env
 *
 * Usage:
 *   npx tsx scripts/get-tiktok-token.ts
 *
 * What it does:
 *   1. Reads TIKTOK_APP_ID / TIKTOK_APP_SECRET from .env
 *   2. Prints an authorization URL — open it in the browser of the person who
 *      manages the TikTok Ads account (they must be an admin)
 *   3. Starts a local server on port 3000 to capture the redirect
 *   4. Exchanges the auth_code for { access_token, refresh_token, advertiser_ids }
 *   5. Prints the values to paste into the client's JSON file
 */

import "dotenv/config";
import http from "http";
import { URL } from "url";

// ── Config ────────────────────────────────────────────────────────────────────

const APP_ID = process.env["TIKTOK_APP_ID"];
const APP_SECRET = process.env["TIKTOK_APP_SECRET"];
const REDIRECT_URI = "http://localhost:3000/oauth2callback";
const PORT = 3000;

if (!APP_ID || !APP_SECRET) {
  console.error("\n❌  TIKTOK_APP_ID and TIKTOK_APP_SECRET must be set in .env\n");
  process.exit(1);
}

// ── Step 1: Build the authorization URL ───────────────────────────────────────

const state = Math.random().toString(36).slice(2);

const authUrl = new URL("https://business-api.tiktok.com/portal/auth");
authUrl.searchParams.set("app_id", APP_ID);
authUrl.searchParams.set("redirect_uri", REDIRECT_URI);
authUrl.searchParams.set("state", state);

console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
console.log("  TikTok Marketing API — OAuth Token Generator");
console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n");
console.log("1. Send this URL to the person who manages the TikTok Ads account.");
console.log("   They must log in as an account admin and pick the advertisers");
console.log("   to share. Permissions are granular — choose carefully:\n");
console.log("  ", authUrl.toString());
console.log("\n2. Waiting for redirect on http://localhost:3000 ...\n");

// ── Step 2: Local callback server ─────────────────────────────────────────────

interface TikTokTokenResponse {
  code: number;
  message: string;
  data?: {
    access_token?: string;
    refresh_token?: string;
    advertiser_ids?: string[];
    scope?: string[];
    refresh_token_expires_in?: number;
    expires_in?: number;
  };
}

const server = http.createServer(async (req, res) => {
  if (!req.url?.startsWith("/oauth2callback")) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }

  const url = new URL(req.url, `http://localhost:${PORT}`);
  const authCode = url.searchParams.get("auth_code") ?? url.searchParams.get("code");
  const returnedState = url.searchParams.get("state");
  const error = url.searchParams.get("error");

  if (error) {
    res.writeHead(400, { "Content-Type": "text/html" });
    res.end(`<h2>❌ Authorization denied: ${error}</h2><p>You can close this tab.</p>`);
    console.error(`\n❌  Authorization denied: ${error}\n`);
    server.close();
    process.exit(1);
  }

  if (!authCode) {
    res.writeHead(400, { "Content-Type": "text/html" });
    res.end("<h2>❌ No auth_code received.</h2>");
    server.close();
    process.exit(1);
  }

  if (returnedState !== state) {
    console.warn("\n⚠️  State mismatch — possible CSRF. Aborting.\n");
    res.writeHead(400, { "Content-Type": "text/html" });
    res.end("<h2>❌ State mismatch</h2>");
    server.close();
    process.exit(1);
  }

  // ── Step 3: Exchange auth_code for tokens ───────────────────────────────────

  try {
    const tokenRes = await fetch(
      "https://business-api.tiktok.com/open_api/v1.3/oauth2/access_token/",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          app_id: APP_ID,
          secret: APP_SECRET,
          auth_code: authCode,
        }),
      }
    );

    const tokens = (await tokenRes.json()) as TikTokTokenResponse;

    if (tokens.code !== 0 || !tokens.data?.access_token) {
      throw new Error(`TikTok API error ${tokens.code}: ${tokens.message}`);
    }

    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(`
      <h2>✅ Authorization successful!</h2>
      <p>You can close this tab and return to your terminal.</p>
    `);

    const advertiserIds = tokens.data.advertiser_ids ?? [];

    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log("✅  Success! Add this to clients/<id>.json under tiktok_ads:\n");
    console.log(JSON.stringify(
      {
        tiktok_ads: {
          advertiser_id: advertiserIds[0] ?? "<paste advertiser ID here>",
          access_token: tokens.data.access_token,
          refresh_token: tokens.data.refresh_token,
          currency: "EUR",
          pixel_id: "<paste Pixel ID from Events Manager>",
        },
      },
      null,
      2
    ));

    if (advertiserIds.length > 1) {
      console.log("\nℹ️  This user authorized multiple advertisers:");
      for (const id of advertiserIds) console.log(`   - ${id}`);
      console.log("    Pick the primary one for advertiser_id; pass the rest inline via tool inputs.");
    }

    if (tokens.data.expires_in) {
      const days = Math.round(tokens.data.expires_in / 86400);
      console.log(`\nℹ️  access_token expires in ~${days} days. Store the refresh_token to refresh it.`);
    }

    console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.writeHead(500, { "Content-Type": "text/html" });
    res.end(`<h2>❌ Token exchange failed</h2><pre>${message}</pre>`);
    console.error("\n❌  Token exchange failed:", message, "\n");
  }

  server.close();
  process.exit(0);
});

server.listen(PORT);

server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") {
    console.error(`\n❌  Port ${PORT} is already in use. Stop whatever is on it and retry.\n`);
  } else {
    console.error("\n❌  Server error:", err.message, "\n");
  }
  process.exit(1);
});
