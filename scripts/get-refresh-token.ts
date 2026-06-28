/**
 * scripts/get-refresh-token.ts
 *
 * One-time helper to obtain a Google OAuth2 refresh token for ALL Google APIs
 * used by this MCP server: Google Ads, Search Console, and Tag Manager.
 *
 * Prerequisites:
 *   1. http://localhost:3000/oauth2callback must be added as an
 *      Authorized Redirect URI in your Google Cloud OAuth client.
 *      (console.cloud.google.com → APIs & Services → Credentials → your client)
 *   2. The following APIs must be enabled in your Google Cloud project:
 *      - Google Ads API
 *      - Google Search Console API (webmasters)
 *      - Tag Manager API
 *
 * Usage:
 *   npx tsx scripts/get-refresh-token.ts
 *
 * What it does:
 *   1. Reads CLIENT_ID and CLIENT_SECRET from .env
 *   2. Prints an authorization URL — open it in your browser
 *   3. Starts a local server on port 3000 to capture the redirect
 *   4. Exchanges the auth code for tokens
 *   5. Prints your REFRESH_TOKEN — paste it into the client's JSON file
 *
 * The resulting refresh token covers all three APIs. It can be reused as
 * google_ads.refresh_token and omitted from gsc/gtm sections (they fall back to it).
 */

import "dotenv/config";
import http from "http";
import { URL } from "url";

// ── Config ────────────────────────────────────────────────────────────────────

const CLIENT_ID = process.env["GOOGLE_ADS_CLIENT_ID"];
const CLIENT_SECRET = process.env["GOOGLE_ADS_CLIENT_SECRET"];
const REDIRECT_URI = "http://localhost:3000/oauth2callback";
// All scopes needed by this MCP server: Google Ads + Search Console + Tag Manager + Analytics + Sheets + Drive
const SCOPE = [
  "https://www.googleapis.com/auth/adwords",
  "https://www.googleapis.com/auth/webmasters.readonly",
  "https://www.googleapis.com/auth/tagmanager.readonly",
  "https://www.googleapis.com/auth/analytics.readonly",
  "https://www.googleapis.com/auth/spreadsheets.readonly",
  // drive.file = files created or opened by this OAuth client only.
  // Switch to "https://www.googleapis.com/auth/drive" if you need read/write of
  // pre-existing files in shared client folders (e.g. gdrive3-uploaded reports).
  "https://www.googleapis.com/auth/drive",
].join(" ");
const PORT = 3000;

if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error(
    "\n❌  GOOGLE_ADS_CLIENT_ID and GOOGLE_ADS_CLIENT_SECRET must be set in .env\n"
  );
  process.exit(1);
}

// ── Step 1: Build the authorization URL ───────────────────────────────────────

const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
authUrl.searchParams.set("client_id", CLIENT_ID);
authUrl.searchParams.set("redirect_uri", REDIRECT_URI);
authUrl.searchParams.set("response_type", "code");
authUrl.searchParams.set("scope", SCOPE);
authUrl.searchParams.set("access_type", "offline");   // essential — this is what grants a refresh token
authUrl.searchParams.set("prompt", "consent");         // essential — forces Google to return refresh token even if previously authorized

console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
console.log("  Google APIs — OAuth2 Refresh Token Generator");
console.log("  Scopes: Google Ads + Search Console + Tag Manager + Analytics + Sheets + Drive");
console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n");
console.log("1. Open this URL in your browser and authorize access:\n");
console.log("  ", authUrl.toString());
console.log("\n2. Waiting for redirect on http://localhost:3000 ...\n");

// ── Step 2: Local callback server ─────────────────────────────────────────────

const server = http.createServer(async (req, res) => {
  if (!req.url?.startsWith("/oauth2callback")) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }

  const url = new URL(req.url, `http://localhost:${PORT}`);
  const code = url.searchParams.get("code");
  const error = url.searchParams.get("error");

  if (error) {
    res.writeHead(400, { "Content-Type": "text/html" });
    res.end(`<h2>❌ Authorization denied: ${error}</h2><p>You can close this tab.</p>`);
    console.error(`\n❌  Authorization denied: ${error}\n`);
    server.close();
    process.exit(1);
  }

  if (!code) {
    res.writeHead(400, { "Content-Type": "text/html" });
    res.end("<h2>❌ No authorization code received.</h2><p>You can close this tab.</p>");
    server.close();
    process.exit(1);
  }

  // ── Step 3: Exchange code for tokens ────────────────────────────────────────

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: CLIENT_ID!,
        client_secret: CLIENT_SECRET!,
        redirect_uri: REDIRECT_URI,
        grant_type: "authorization_code",
      }),
    });

    const tokens = await tokenRes.json() as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (tokens.error) {
      throw new Error(`${tokens.error}: ${tokens.error_description}`);
    }

    if (!tokens.refresh_token) {
      throw new Error(
        "No refresh_token in response. Make sure prompt=consent is set and you are" +
        " authorizing a Google account that has access to the Google Ads account."
      );
    }

    // ── Success ──────────────────────────────────────────────────────────────

    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(`
      <h2>✅ Authorization successful!</h2>
      <p>You can close this tab and return to your terminal.</p>
    `);

    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log("✅  Success! Add this to the client JSON file:\n");
    console.log(`"refresh_token": "${tokens.refresh_token}"`);
    console.log("\nThis single token covers Google Ads, Search Console, Tag Manager, and Analytics.");
    console.log("Place it in google_ads.refresh_token — gsc, gtm, and ga sections will inherit it.");
    console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log("\nNote: the access_token expires — only the refresh_token matters.");

  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.writeHead(500, { "Content-Type": "text/html" });
    res.end(`<h2>❌ Token exchange failed</h2><pre>${message}</pre>`);
    console.error("\n❌  Token exchange failed:", message, "\n");
  }

  server.close();
  process.exit(0);
});

server.listen(PORT, () => {
  // Port is open — nothing to log here, URL was already printed above
});

server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") {
    console.error(
      `\n❌  Port ${PORT} is already in use. Stop whatever is running on it and try again.\n`
    );
  } else {
    console.error("\n❌  Server error:", err.message, "\n");
  }
  process.exit(1);
});
