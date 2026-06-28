/**
 * utils/logger.ts
 *
 * ⚠️  CRITICAL: All output MUST go to stderr, never stdout.
 *
 * When Claude (or any MCP client) connects via stdio transport, stdout is the
 * communication channel for the MCP protocol (JSON-RPC messages). Any stray
 * text written to stdout will corrupt the protocol stream and break the
 * connection. This logger routes everything to stderr.
 */

import { config, type LogLevel } from "../config/index.js";

const LEVELS: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

function shouldLog(level: LogLevel): boolean {
  return LEVELS[level] >= LEVELS[config.logLevel];
}

function formatMessage(level: LogLevel, message: string, meta?: unknown): string {
  const ts = new Date().toISOString();
  const metaPart = meta !== undefined ? ` ${JSON.stringify(meta)}` : "";
  return `[${ts}] [${level.toUpperCase()}] ${message}${metaPart}`;
}

function write(level: LogLevel, message: string, meta?: unknown): void {
  if (!shouldLog(level)) return;
  // stderr — safe to write during stdio MCP sessions
  process.stderr.write(formatMessage(level, message, meta) + "\n");
}

export const logger = {
  debug: (message: string, meta?: unknown) => write("debug", message, meta),
  info: (message: string, meta?: unknown) => write("info", message, meta),
  warn: (message: string, meta?: unknown) => write("warn", message, meta),
  error: (message: string, meta?: unknown) => write("error", message, meta),
};
