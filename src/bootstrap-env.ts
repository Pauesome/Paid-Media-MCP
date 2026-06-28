/**
 * bootstrap-env.ts
 *
 * Loads the project's `.env` into process.env BEFORE any other module is
 * evaluated. Imported as the very first statement in src/index.ts so that
 * modules which read `process.env` at import-time (e.g. src/config/index.ts)
 * see the values from the project .env rather than whatever the launcher
 * (Claude Desktop, Claude Code, direct node) passed in.
 *
 * The path is resolved relative to THIS file (not cwd), so the correct
 * .env is loaded regardless of how the server is launched.
 *
 * `override: true` is intentional — the .env file is the single source of
 * truth for OAuth creds and other secrets; launcher env vars (which are
 * often stale, cached from an old `claude mcp add` registration) are
 * ignored.
 */

import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { config as loadDotenv } from "dotenv";

const here = dirname(fileURLToPath(import.meta.url));
// Compiled output lives in dist/; .env sits one level up at the project root.
loadDotenv({ path: resolve(here, "..", ".env"), override: true });
