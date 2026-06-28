/**
 * config/clients.ts
 *
 * CLIENT REGISTRY
 *
 * Loads account configurations from the clients/ directory.
 * Each client is a JSON file named <client-id>.json — see clients/_example.json
 * for the format.
 *
 * Files prefixed with "_" (e.g. _example.json) are ignored.
 *
 * Directory resolution order:
 *   1. CLIENTS_DIR environment variable (absolute path)
 *   2. <project-root>/clients/ (relative to this compiled file)
 */

import { readFileSync, readdirSync, existsSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join, resolve } from "path";
import { ClientConfigSchema, type ClientConfig } from "../schemas/client.schema.js";
import { logger } from "../utils/logger.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
// dist/config/clients.js → ../../clients = <project-root>/clients/
const DEFAULT_CLIENTS_DIR = resolve(__dirname, "../../clients");

// ── Registry ──────────────────────────────────────────────────────────────────

class ClientRegistry {
  private clients = new Map<string, ClientConfig>();
  private loaded = false;

  /** Call once at server startup to scan the clients directory. */
  load(): void {
    if (this.loaded) return;
    this.loaded = true;

    const dir = process.env.CLIENTS_DIR ?? DEFAULT_CLIENTS_DIR;

    if (!existsSync(dir)) {
      logger.warn("ClientRegistry: clients directory not found — add account JSON files to enable the server", { dir });
      return;
    }

    let files: string[];
    try {
      files = readdirSync(dir).filter((f) => f.endsWith(".json") && !f.startsWith("_"));
    } catch (err) {
      logger.warn("ClientRegistry: failed to read clients directory", { dir, error: String(err) });
      return;
    }

    for (const file of files) {
      try {
        const raw = JSON.parse(readFileSync(join(dir, file), "utf8")) as unknown;
        const parsed = ClientConfigSchema.parse(raw);
        this.clients.set(parsed.id, parsed);
        logger.debug("ClientRegistry: loaded account", { id: parsed.id, name: parsed.name });
      } catch (err) {
        logger.warn("ClientRegistry: skipping invalid account file", { file, error: String(err) });
      }
    }

    logger.info("ClientRegistry: ready", { count: this.clients.size, dir });
  }

  getAll(): ClientConfig[] {
    return Array.from(this.clients.values());
  }

  get(id: string): ClientConfig | undefined {
    return this.clients.get(id);
  }

  /**
   * Resolves an account by ID.
   * - If id is provided: returns that account or throws.
   * - If only one account exists: returns it (no need to specify id).
   * - Otherwise throws a helpful error listing available account IDs.
   */
  resolve(id?: string): ClientConfig {
    const all = this.getAll();

    if (id) {
      const client = this.get(id);
      if (!client) {
        const available = all.map((c) => c.id).join(", ") || "none";
        throw new Error(`Account "${id}" not found. Available accounts: ${available}`);
      }
      return client;
    }

    if (all.length === 1) return all[0]!;

    if (all.length === 0) {
      throw new Error(
        "No accounts configured. Add a JSON file to the clients/ directory. See clients/_example.json for the format."
      );
    }

    const list = all.map((c) => `${c.id} (${c.name})`).join(", ");
    throw new Error(
      `Multiple accounts are configured — please specify client_id. Available: ${list}`
    );
  }
}

export const clientRegistry = new ClientRegistry();
